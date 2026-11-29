-- OpenRouter-only provider: the built-in daily quota is 230,000 tokens.
ALTER TABLE "user_settings" ALTER COLUMN "quota_tokens" SET DEFAULT 230000;
UPDATE "user_settings" SET "quota_tokens" = 230000 WHERE "quota_tokens" = 200000;
