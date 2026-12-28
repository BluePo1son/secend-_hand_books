const STUDENT_ID_PATTERN = /^[A-Za-z0-9]{4,20}$/;
const TRUE_VALUES = new Set(['', 'true', '1', 'yes', 'y', '是']);
const FALSE_VALUES = new Set(['false', '0', 'no', 'n', '否']);

/** Parse a studentId,eligible CSV file. Unknown eligibility values fail the whole import. */
export function parseRosterCsv(text) {
  const rows = String(text ?? '')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));
  const entries = new Map();
  let headerSkipped = false;
  for (const [index, line] of rows.entries()) {
    const lineNumber = index + 1;
    const [rawId, rawEligible, ...extra] = line.split(',');
    if (extra.length > 0) {
      throw new Error(`Invalid roster CSV at line ${lineNumber}: too many columns`);
    }
    const trimmedId = rawId?.trim() ?? '';
    if (!headerSkipped && /^studentid$/i.test(trimmedId)) {
      headerSkipped = true;
      continue;
    }
    headerSkipped = true;
    const normalized = trimmedId.replace(/\s+/g, '').toUpperCase();
    if (!STUDENT_ID_PATTERN.test(normalized)) {
      throw new Error(`Invalid student ID at line ${lineNumber}`);
    }
    if (entries.has(normalized)) {
      throw new Error(`Duplicate student ID at line ${lineNumber}`);
    }
    const eligibleText = (rawEligible ?? '').trim().toLowerCase();
    if (!TRUE_VALUES.has(eligibleText) && !FALSE_VALUES.has(eligibleText)) {
      throw new Error(`Invalid eligible value at line ${lineNumber}: ${rawEligible}`);
    }
    entries.set(normalized, TRUE_VALUES.has(eligibleText));
  }
  if (entries.size === 0) {
    throw new Error('Roster CSV contains no student rows');
  }
  return entries;
}
