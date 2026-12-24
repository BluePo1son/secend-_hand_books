-- 作者字段已停止读写；彻底删除历史列，保持数据库、Prisma schema 与接口一致。
ALTER TABLE "listings" DROP COLUMN IF EXISTS "author";
