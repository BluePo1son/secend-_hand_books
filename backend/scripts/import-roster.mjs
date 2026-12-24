// Imports an in-register student roster into `student_roster_entries`.
// Usage: node scripts/import-roster.mjs --file prisma/roster/students.sample.csv --version 2026-fall [--replace]
// The CSV contains `studentId,eligible` lines; raw student IDs are never written to the database,
// only their HMAC-SHA256 digest with ROSTER_HASH_SECRET.
import { existsSync, readFileSync } from 'node:fs';
import { createHmac } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

if (existsSync('.env')) {
  process.loadEnvFile('.env');
}
const secret = process.env.ROSTER_HASH_SECRET;
if (!secret) {
  throw new Error('ROSTER_HASH_SECRET is required');
}
const args = process.argv.slice(2);
function argValue(name, fallback) {
  const index = args.indexOf(name);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
}
const file = argValue('--file', 'prisma/roster/students.sample.csv');
const version = argValue('--version', `import-${new Date().toISOString().slice(0, 10)}`);
const replace = args.includes('--replace');
const normalizedPattern = /^[A-Za-z0-9]{4,20}$/;

const rows = readFileSync(file, 'utf8')
  .split(/\r?\n/)
  .map((line) => line.trim())
  .filter((line) => line && !line.startsWith('#'));
const entries = new Map();
for (const [index, line] of rows.entries()) {
  const [rawId, rawEligible] = line.split(',').map((part) => part?.trim());
  if (index === 0 && /^studentid$/i.test(rawId ?? '')) continue;
  const normalized = (rawId ?? '').replace(/\s+/g, '').toUpperCase();
  if (!normalizedPattern.test(normalized)) {
    throw new Error(`Invalid student ID at line ${index + 1}`);
  }
  if (entries.has(normalized)) {
    throw new Error(`Duplicate student ID at line ${index + 1}`);
  }
  entries.set(normalized, rawEligible === undefined || rawEligible === '' ? true : rawEligible === 'true' || rawEligible === '1');
}
const prisma = new PrismaClient();
let upserted = 0;
const hashes = [];
try {
  for (const [studentId, eligible] of entries) {
    const studentIdHash = createHmac('sha256', secret).update(studentId, 'utf8').digest('hex');
    hashes.push(studentIdHash);
    await prisma.studentRosterEntry.upsert({
      where: { studentIdHash },
      update: { eligible, source: 'csv_import', rosterVersion: version, syncedAt: new Date() },
      create: { studentIdHash, eligible, source: 'csv_import', rosterVersion: version },
    });
    upserted += 1;
  }
  if (replace) {
    await prisma.studentRosterEntry.deleteMany({ where: { studentIdHash: { notIn: hashes } } });
  }
  console.log(`roster import complete: ${upserted} entries, version=${version}${replace ? ', replaced' : ''}`);
} finally {
  await prisma.$disconnect();
}
