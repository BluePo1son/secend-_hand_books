// Imports an in-register student roster into `student_roster_entries`.
// Usage: node scripts/import-roster.mjs --file prisma/roster/students.sample.csv --version 2026-fall [--replace]
// The CSV contains `studentId,eligible` lines; raw student IDs are never written to the database,
// only their HMAC-SHA256 digest with ROSTER_HASH_SECRET.
import { existsSync, readFileSync } from 'node:fs';
import { createHmac } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { parseRosterCsv } from './roster-csv.mjs';

for (const envFile of ['.env.local', '.env']) {
  if (existsSync(envFile)) {
    process.loadEnvFile(envFile);
  }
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
const entries = parseRosterCsv(readFileSync(file, 'utf8'));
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
