-- Drop the application-level daily token quota. Usage is now reported, not capped.
ALTER TABLE "user_settings" DROP COLUMN IF EXISTS "quota_tokens";

-- Per-request usage ledger for the admin dashboard.
CREATE TABLE "llm_usage_events" (
    "id" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "project_id" TEXT,
    "request_id" TEXT,
    "provider" TEXT NOT NULL DEFAULT 'openrouter',
    "requested_model" TEXT,
    "actual_model" TEXT,
    "input_tokens" INTEGER NOT NULL DEFAULT 0,
    "output_tokens" INTEGER NOT NULL DEFAULT 0,
    "total_tokens" INTEGER NOT NULL DEFAULT 0,
    "cost_usd" DECIMAL(14,8),
    "cost_source" TEXT NOT NULL DEFAULT 'unknown',
    "status" TEXT NOT NULL DEFAULT 'succeeded',
    "error_code" TEXT,
    "duration_ms" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "llm_usage_events_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "llm_usage_events_created_at_idx" ON "llm_usage_events"("created_at");
CREATE INDEX "llm_usage_events_user_id_created_at_idx" ON "llm_usage_events"("user_id", "created_at");
CREATE INDEX "llm_usage_events_actual_model_created_at_idx" ON "llm_usage_events"("actual_model", "created_at");

ALTER TABLE "llm_usage_events" ADD CONSTRAINT "llm_usage_events_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "app_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
