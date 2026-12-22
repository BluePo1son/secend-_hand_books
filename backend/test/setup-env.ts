process.env.NODE_ENV = 'test';
process.env.DATABASE_URL ??=
  'postgresql://book_app:book_dev_password@localhost:5432/book_dev?schema=public';
process.env.WECHAT_LOGIN_DRIVER = 'fake';
process.env.SESSION_TTL_HOURS ??= '168';
process.env.IDEMPOTENCY_TTL_HOURS ??= '24';
process.env.APP_TIMEZONE ??= 'Asia/Shanghai';

