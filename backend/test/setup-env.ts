import { tmpdir } from 'node:os';
import { join } from 'node:path';
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL ??=
  'postgresql://book_app:book_dev_password@localhost:5432/book_dev?schema=public';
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
