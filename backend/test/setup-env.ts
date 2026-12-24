import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL ??=
  'postgresql://book_app:book_dev_password@localhost:5432/book_test?schema=public';
process.env.WECHAT_LOGIN_DRIVER = 'fake';
process.env.CONTENT_SECURITY_DRIVER = 'fake';
process.env.CAMPUS_VERIFIER_DRIVER = 'invite';
process.env.SESSION_TTL_HOURS ??= '168';
process.env.ADMIN_SESSION_TTL_MINUTES ??= '120';
process.env.IDEMPOTENCY_TTL_HOURS ??= '24';
process.env.APP_TIMEZONE ??= 'Asia/Shanghai';
process.env.ROSTER_HASH_SECRET = 'test-roster-hash-secret';
process.env.PRISMA_LOG_QUERIES = 'true';
process.env.UPLOAD_DIR = join(tmpdir(), 'shuxiang-upload-e2e');

// E2E fixtures are never removed from the database (they stay for audit/replay assertions).
// Refuse to run against anything other than an isolated `*_test` database so local e2e runs
// can never pollute the demo/development database again.
const databaseUrl = process.env.DATABASE_URL;
const databaseName = new URL(databaseUrl).pathname.replace(/^\/+/, '');
if (!databaseName.endsWith('_test') && process.env.ALLOW_NON_TEST_DATABASE !== '1') {
  throw new Error(
    `Refusing to run backend e2e against non-test database "${databaseName}". ` +
      'Point DATABASE_URL at a dedicated *_test database (default: book_test). ' +
      'Set ALLOW_NON_TEST_DATABASE=1 only if you really intend to write throwaway fixtures there.',
  );
}
