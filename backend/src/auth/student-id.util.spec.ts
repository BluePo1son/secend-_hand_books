import {
  defaultNickname,
  hashStudentId,
  isValidAvatarKey,
  isValidNickname,
  isValidStudentId,
  maskStudentId,
  normalizeStudentId,
  validatePassword,
} from './student-id.util';

describe('student-id utilities', () => {
  it('normalizes whitespace and letter case while preserving leading zeros', () => {
    expect(normalizeStudentId(' 20230 001 ')).toBe('20230001');
    expect(normalizeStudentId(' 00ab 12c ')).toBe('00AB12C');
    expect(normalizeStudentId('\t2024000012\n')).toBe('2024000012');
  });

  it('validates length and character set without assuming one digit count', () => {
    expect(isValidStudentId('20230001')).toBe(true);
    expect(isValidStudentId('S2024A01')).toBe(true);
    expect(isValidStudentId('123')).toBe(false);
    expect(isValidStudentId('A'.repeat(21))).toBe(false);
    expect(isValidStudentId('2023-0001')).toBe(false);
    expect(isValidStudentId('2023 0001')).toBe(false);
  });

  it('masks student IDs without exposing the middle digits', () => {
    expect(maskStudentId('20230001')).toBe('2023****01');
    expect(maskStudentId('A12345')).toBe('A1****');
  });

  it('hashes deterministically with the configured secret', () => {
    const a = hashStudentId('20230001', 'secret-a');
    const b = hashStudentId('20230001', 'secret-a');
    const c = hashStudentId('20230001', 'secret-b');
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });

  it.each([
    ['Abcdef12', '20230001', null],
    ['Shuxiang2026', '20230001', null],
    ['abcdefgh', '20230001', '密码为 8–20 位字母与数字组合'],
    ['12345678', '20230001', '密码为 8–20 位字母与数字组合'],
    ['Abc1234', '20230001', '密码为 8–20 位字母与数字组合'],
    ['A1'.repeat(11), '20230001', '密码为 8–20 位字母与数字组合'],
    ['Abc12345', 'abc12345', '密码不能与学号相同'],
  ])('validates password %s against student %s', (password, studentId, expected) => {
    expect(validatePassword(password, studentId)).toBe(expected);
  });

  it('generates default nicknames with four digits and validates 2–12 characters', () => {
    expect(defaultNickname(() => 0.1234)).toBe('同学1234');
    expect(defaultNickname(() => 0)).toBe('同学0000');
    expect(isValidNickname('同学')).toBe(true);
    expect(isValidNickname('书')).toBe(false);
    expect(isValidNickname('书'.repeat(13))).toBe(false);
  });

  it('only accepts preset avatar keys', () => {
    expect(isValidAvatarKey('avatar_leaf')).toBe(true);
    expect(isValidAvatarKey('https://example.com/a.png')).toBe(false);
  });
});
