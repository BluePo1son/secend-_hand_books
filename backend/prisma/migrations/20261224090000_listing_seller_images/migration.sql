-- 发布旧书必须上传卖家实拍图：封面/图片字段落库使用 seller 来源；
-- 作者不再是填写项：放宽文本长度约束，保留历史列并默认空字符串。
ALTER TABLE "listings" DROP CONSTRAINT "listings_text_lengths_check";
ALTER TABLE "listings"
    ADD CONSTRAINT "listings_text_lengths_check"
        CHECK (char_length(btrim("title")) BETWEEN 1 AND 40
            AND char_length(btrim("condition_note")) BETWEEN 10 AND 300);

ALTER TABLE "listings" ALTER COLUMN "author" SET DEFAULT '';

UPDATE "listings"
SET "cover_source" = 'SELLER',
    "cover_image_key" = COALESCE("cover_image_key", NULLIF("image_keys"->>0, ''))
WHERE jsonb_array_length(COALESCE("image_keys", '[]'::jsonb)) > 0
  AND "cover_image_key" IS NULL;
