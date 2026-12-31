-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('OWNER', 'STORE', 'JOB_WORKER', 'ACCOUNTANT');

-- CreateEnum
CREATE TYPE "Language" AS ENUM ('en', 'ta');

-- CreateEnum
CREATE TYPE "GoodsClass" AS ENUM ('INPUT', 'CAPITAL_GOODS', 'EXEMPT_TOOLING');

-- CreateEnum
CREATE TYPE "ChallanStatus" AS ENUM ('DRAFT', 'ISSUED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "Outcome" AS ENUM ('GOOD', 'SCRAP', 'REJECTED', 'PROCESS_LOSS', 'SHORT');

-- CreateEnum
CREATE TYPE "HolderType" AS ENUM ('STORE', 'JOB_WORKER', 'SUPPLIER', 'OPENING', 'LOST', 'PROCESS_LOSS');

-- CreateEnum
CREATE TYPE "StockCondition" AS ENUM ('GOOD', 'SCRAP', 'REJECTED');

-- CreateEnum
CREATE TYPE "MovementKind" AS ENUM ('DISPATCH', 'RECEIPT', 'LOSS');

-- CreateEnum
CREATE TYPE "DispatchSource" AS ENUM ('STORE', 'SUPPLIER', 'OPENING');

-- CreateEnum
CREATE TYPE "ConversionMethod" AS ENUM ('SAME_UNIT', 'STANDARD', 'WEIGHED');

-- CreateEnum
CREATE TYPE "ConfirmationSource" AS ENUM ('JOB_WORKER', 'STAFF');

-- CreateEnum
CREATE TYPE "DisputeStatus" AS ENUM ('NONE', 'DISPUTED', 'RESOLVED');

-- CreateEnum
CREATE TYPE "AttachmentKind" AS ENUM ('PHOTO', 'SIGNED_CHALLAN');

-- CreateEnum
CREATE TYPE "MatchMethod" AS ENUM ('FIFO', 'RULE_SCORE', 'MIN_COST_FLOW');

-- CreateEnum
CREATE TYPE "DecisionType" AS ENUM ('ACCEPTED', 'CHANGED', 'MANUAL', 'LEFT_UNMATCHED', 'EXCESS_KEPT');

-- CreateTable
CREATE TABLE "company" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "state_code" VARCHAR(2),
    "gstin" VARCHAR(15),
    "suggestion_method" "MatchMethod" NOT NULL DEFAULT 'FIFO',
    "research_consent_at" TIMESTAMPTZ(3),
    "research_consent_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "company_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app_user" (
    "id" UUID NOT NULL,
    "phone" VARCHAR(16) NOT NULL,
    "name" TEXT NOT NULL,
    "password_hash" TEXT,
    "language" "Language" NOT NULL DEFAULT 'en',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "app_user_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "membership" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role" "Role" NOT NULL,
    "job_worker_id" UUID,
    "disabled_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "membership_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "session" (
    "id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "active_membership_id" UUID,
    "device_label" TEXT,
    "last_seen_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "login_throttle" (
    "key" TEXT NOT NULL,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "window_start" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "login_throttle_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "invite" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "phone" VARCHAR(16) NOT NULL,
    "role" "Role" NOT NULL,
    "job_worker_id" UUID,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "used_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),
    "created_by" UUID NOT NULL,

    CONSTRAINT "invite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "unit" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "code" VARCHAR(10) NOT NULL,
    "name" TEXT NOT NULL,
    "decimals" SMALLINT NOT NULL DEFAULT 0,

    CONSTRAINT "unit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "process" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "name_ta" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "process_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "item" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "name" TEXT NOT NULL,
    "name_ta" TEXT,
    "unit_id" UUID NOT NULL,
    "goods_class" "GoodsClass" NOT NULL DEFAULT 'INPUT',
    "hsn" VARCHAR(8),
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "item_conversion" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "source_item_id" UUID NOT NULL,
    "received_item_id" UUID NOT NULL,
    "received_unit_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "factor" DECIMAL(18,9) NOT NULL,
    "reason" TEXT,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "item_conversion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_worker" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "name" TEXT NOT NULL,
    "phone" VARCHAR(16),
    "address" TEXT,
    "state_code" VARCHAR(2),
    "gstin" VARCHAR(15),
    "language" "Language" NOT NULL DEFAULT 'ta',
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "job_worker_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "deadline_rule" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "goods_class" "GoodsClass" NOT NULL,
    "months" SMALLINT,
    "alert_days_before" INTEGER[] DEFAULT ARRAY[60, 30, 7]::INTEGER[],
    "effective_from" DATE NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "deadline_rule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "challan_series" (
    "company_id" UUID NOT NULL,
    "financial_year" VARCHAR(5) NOT NULL,
    "prefix" VARCHAR(4) NOT NULL,
    "next_number" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "challan_series_pkey" PRIMARY KEY ("company_id","financial_year","prefix")
);

-- CreateTable
CREATE TABLE "challan" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "job_worker_id" UUID NOT NULL,
    "status" "ChallanStatus" NOT NULL DEFAULT 'DRAFT',
    "number" VARCHAR(16),
    "challan_date" DATE NOT NULL,
    "expected_return_date" DATE,
    "source" "DispatchSource" NOT NULL DEFAULT 'STORE',
    "dispute_status" "DisputeStatus" NOT NULL DEFAULT 'NONE',
    "qr_token" TEXT NOT NULL,
    "vehicle_number" VARCHAR(20),
    "notes" TEXT,
    "client_request_id" UUID NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "issued_at" TIMESTAMPTZ(3),

    CONSTRAINT "challan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "challan_line" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "challan_id" UUID NOT NULL,
    "line_no" SMALLINT NOT NULL,
    "item_id" UUID NOT NULL,
    "unit_id" UUID NOT NULL,
    "process_id" UUID NOT NULL,
    "quantity" DECIMAL(18,3) NOT NULL,
    "goods_class" "GoodsClass" NOT NULL,
    "hsn" VARCHAR(8),
    "taxable_value" DECIMAL(18,2),

    CONSTRAINT "challan_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "challan_line_balance" (
    "challan_line_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "sent" DECIMAL(18,3) NOT NULL,
    "good" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "scrap" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "rejected" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "process_loss" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "short" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "pending" DECIMAL(18,3) NOT NULL,

    CONSTRAINT "challan_line_balance_pkey" PRIMARY KEY ("challan_line_id")
);

-- CreateTable
CREATE TABLE "challan_confirmation" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "challan_id" UUID NOT NULL,
    "source" "ConfirmationSource" NOT NULL,
    "signed_attachment_id" UUID,
    "received_date" DATE NOT NULL,
    "note" TEXT,
    "recorded_by" UUID NOT NULL,
    "recorded_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "challan_confirmation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "challan_confirmation_line" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "confirmation_id" UUID NOT NULL,
    "challan_line_id" UUID NOT NULL,
    "sent_quantity" DECIMAL(18,3) NOT NULL,
    "received_quantity" DECIMAL(18,3) NOT NULL,

    CONSTRAINT "challan_confirmation_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dispute_resolution" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "challan_id" UUID NOT NULL,
    "note" TEXT NOT NULL,
    "resolved_by" UUID NOT NULL,
    "resolved_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "dispute_resolution_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "receipt" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "job_worker_id" UUID NOT NULL,
    "received_date" DATE NOT NULL,
    "worker_doc_number" TEXT,
    "notes" TEXT,
    "client_request_id" UUID NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "receipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "receipt_line" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "receipt_id" UUID NOT NULL,
    "line_no" SMALLINT NOT NULL,
    "outcome" "Outcome" NOT NULL,
    "stated_challan_number" TEXT,
    "received_item_id" UUID NOT NULL,
    "quantity" DECIMAL(18,3) NOT NULL,
    "received_unit_id" UUID NOT NULL,
    "source_item_id" UUID NOT NULL,
    "equivalent_quantity" DECIMAL(18,3) NOT NULL,
    "conversion_method" "ConversionMethod" NOT NULL,
    "conversion_id" UUID,
    "conversion_factor" DECIMAL(18,9) NOT NULL,
    "stock_quantity" DECIMAL(18,3) NOT NULL,
    "replaces_line_id" UUID,

    CONSTRAINT "receipt_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "receipt_line_balance" (
    "receipt_line_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "equivalent" DECIMAL(18,3) NOT NULL,
    "matched" DECIMAL(18,3) NOT NULL DEFAULT 0,

    CONSTRAINT "receipt_line_balance_pkey" PRIMARY KEY ("receipt_line_id")
);

-- CreateTable
CREATE TABLE "holder" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "company_id" UUID NOT NULL,
    "type" "HolderType" NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "job_worker_id" UUID,
    "allow_negative" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "holder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "holder_balance" (
    "company_id" UUID NOT NULL,
    "holder_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "condition" "StockCondition" NOT NULL,
    "quantity" DECIMAL(18,3) NOT NULL,

    CONSTRAINT "holder_balance_pkey" PRIMARY KEY ("holder_id","item_id","condition")
);

-- CreateTable
CREATE TABLE "stock_movement" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "kind" "MovementKind" NOT NULL,
    "challan_line_id" UUID,
    "receipt_line_id" UUID,
    "from_holder_id" UUID NOT NULL,
    "from_item_id" UUID NOT NULL,
    "from_condition" "StockCondition" NOT NULL,
    "from_quantity" DECIMAL(18,3) NOT NULL,
    "to_holder_id" UUID NOT NULL,
    "to_item_id" UUID NOT NULL,
    "to_condition" "StockCondition" NOT NULL,
    "to_quantity" DECIMAL(18,3) NOT NULL,
    "reverses_id" UUID,
    "reason" TEXT,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_movement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "match_run" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "job_worker_id" UUID NOT NULL,
    "shown_method" "MatchMethod" NOT NULL,
    "engine_version" TEXT NOT NULL,
    "config" JSONB NOT NULL,
    "input" JSONB NOT NULL,
    "timings" JSONB NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "match_run_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "match_suggestion" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "match_run_id" UUID NOT NULL,
    "method" "MatchMethod" NOT NULL,
    "receipt_line_id" UUID NOT NULL,
    "challan_line_id" UUID,
    "quantity" DECIMAL(18,3) NOT NULL,
    "score" DECIMAL(9,4),
    "reasons" JSONB NOT NULL,

    CONSTRAINT "match_suggestion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "match_decision" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "match_run_id" UUID,
    "receipt_line_id" UUID NOT NULL,
    "type" "DecisionType" NOT NULL,
    "note" TEXT,
    "client_request_id" UUID NOT NULL,
    "decided_by" UUID NOT NULL,
    "decided_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "match_decision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "match_allocation" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "match_decision_id" UUID NOT NULL,
    "receipt_line_id" UUID NOT NULL,
    "challan_line_id" UUID NOT NULL,
    "quantity" DECIMAL(18,3) NOT NULL,
    "reverses_id" UUID,
    "reason" TEXT,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "match_allocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attachment" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "kind" "AttachmentKind" NOT NULL DEFAULT 'PHOTO',
    "challan_id" UUID,
    "receipt_id" UUID,
    "storage_key" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attachment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reminder_log" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "job_worker_id" UUID NOT NULL,
    "message" TEXT NOT NULL,
    "opened_by" UUID NOT NULL,
    "opened_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reminder_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "import_batch" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "file_sha256" TEXT NOT NULL,
    "row_count" INTEGER NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "import_batch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_event" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "actor_id" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" UUID,
    "before" JSONB,
    "after" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_event_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "app_user_phone_key" ON "app_user"("phone");

-- CreateIndex
CREATE UNIQUE INDEX "membership_company_id_id_key" ON "membership"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "membership_company_id_user_id_key" ON "membership"("company_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "session_token_hash_key" ON "session"("token_hash");

-- CreateIndex
CREATE INDEX "session_user_id_idx" ON "session"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "invite_token_hash_key" ON "invite"("token_hash");

-- CreateIndex
CREATE UNIQUE INDEX "unit_company_id_id_key" ON "unit"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "unit_company_id_code_key" ON "unit"("company_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "process_company_id_id_key" ON "process"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "process_company_id_name_key" ON "process"("company_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "item_company_id_id_key" ON "item"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "item_company_id_code_key" ON "item"("company_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "item_conversion_company_id_id_key" ON "item_conversion"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "item_conversion_company_id_source_item_id_received_item_id__key" ON "item_conversion"("company_id", "source_item_id", "received_item_id", "received_unit_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "job_worker_company_id_id_key" ON "job_worker"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "job_worker_company_id_code_key" ON "job_worker"("company_id", "code");

-- CreateIndex
CREATE INDEX "deadline_rule_company_id_goods_class_effective_from_idx" ON "deadline_rule"("company_id", "goods_class", "effective_from");

-- CreateIndex
CREATE UNIQUE INDEX "challan_qr_token_key" ON "challan"("qr_token");

-- CreateIndex
CREATE INDEX "challan_company_id_job_worker_id_challan_date_idx" ON "challan"("company_id", "job_worker_id", "challan_date");

-- CreateIndex
CREATE UNIQUE INDEX "challan_company_id_id_key" ON "challan"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "challan_company_id_number_key" ON "challan"("company_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "challan_company_id_client_request_id_key" ON "challan"("company_id", "client_request_id");

-- CreateIndex
CREATE INDEX "challan_line_company_id_item_id_idx" ON "challan_line"("company_id", "item_id");

-- CreateIndex
CREATE UNIQUE INDEX "challan_line_company_id_id_key" ON "challan_line"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "challan_line_challan_id_line_no_key" ON "challan_line"("challan_id", "line_no");

-- CreateIndex
CREATE INDEX "challan_line_balance_company_id_pending_idx" ON "challan_line_balance"("company_id", "pending");

-- CreateIndex
CREATE UNIQUE INDEX "challan_line_balance_company_id_challan_line_id_key" ON "challan_line_balance"("company_id", "challan_line_id");

-- CreateIndex
CREATE INDEX "challan_confirmation_company_id_challan_id_idx" ON "challan_confirmation"("company_id", "challan_id");

-- CreateIndex
CREATE UNIQUE INDEX "challan_confirmation_company_id_id_key" ON "challan_confirmation"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "challan_confirmation_line_confirmation_id_challan_line_id_key" ON "challan_confirmation_line"("confirmation_id", "challan_line_id");

-- CreateIndex
CREATE INDEX "dispute_resolution_company_id_challan_id_idx" ON "dispute_resolution"("company_id", "challan_id");

-- CreateIndex
CREATE INDEX "receipt_company_id_job_worker_id_received_date_idx" ON "receipt"("company_id", "job_worker_id", "received_date");

-- CreateIndex
CREATE UNIQUE INDEX "receipt_company_id_id_key" ON "receipt"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "receipt_company_id_client_request_id_key" ON "receipt"("company_id", "client_request_id");

-- CreateIndex
CREATE UNIQUE INDEX "receipt_line_replaces_line_id_key" ON "receipt_line"("replaces_line_id");

-- CreateIndex
CREATE INDEX "receipt_line_company_id_source_item_id_idx" ON "receipt_line"("company_id", "source_item_id");

-- CreateIndex
CREATE UNIQUE INDEX "receipt_line_company_id_id_key" ON "receipt_line"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "receipt_line_company_id_replaces_line_id_key" ON "receipt_line"("company_id", "replaces_line_id");

-- CreateIndex
CREATE UNIQUE INDEX "receipt_line_receipt_id_line_no_key" ON "receipt_line"("receipt_id", "line_no");

-- CreateIndex
CREATE UNIQUE INDEX "receipt_line_balance_company_id_receipt_line_id_key" ON "receipt_line_balance"("company_id", "receipt_line_id");

-- CreateIndex
CREATE UNIQUE INDEX "holder_company_id_id_key" ON "holder"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "holder_company_id_code_key" ON "holder"("company_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "holder_company_id_job_worker_id_key" ON "holder"("company_id", "job_worker_id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_movement_reverses_id_key" ON "stock_movement"("reverses_id");

-- CreateIndex
CREATE INDEX "stock_movement_company_id_challan_line_id_idx" ON "stock_movement"("company_id", "challan_line_id");

-- CreateIndex
CREATE INDEX "stock_movement_company_id_receipt_line_id_idx" ON "stock_movement"("company_id", "receipt_line_id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_movement_company_id_id_key" ON "stock_movement"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_movement_company_id_reverses_id_key" ON "stock_movement"("company_id", "reverses_id");

-- CreateIndex
CREATE INDEX "match_run_company_id_job_worker_id_created_at_idx" ON "match_run"("company_id", "job_worker_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "match_run_company_id_id_key" ON "match_run"("company_id", "id");

-- CreateIndex
CREATE INDEX "match_suggestion_company_id_match_run_id_idx" ON "match_suggestion"("company_id", "match_run_id");

-- CreateIndex
CREATE UNIQUE INDEX "match_decision_company_id_id_key" ON "match_decision"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "match_decision_company_id_client_request_id_receipt_line_id_key" ON "match_decision"("company_id", "client_request_id", "receipt_line_id");

-- CreateIndex
CREATE UNIQUE INDEX "match_allocation_reverses_id_key" ON "match_allocation"("reverses_id");

-- CreateIndex
CREATE INDEX "match_allocation_company_id_challan_line_id_idx" ON "match_allocation"("company_id", "challan_line_id");

-- CreateIndex
CREATE INDEX "match_allocation_company_id_receipt_line_id_idx" ON "match_allocation"("company_id", "receipt_line_id");

-- CreateIndex
CREATE UNIQUE INDEX "match_allocation_company_id_id_key" ON "match_allocation"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "match_allocation_company_id_reverses_id_key" ON "match_allocation"("company_id", "reverses_id");

-- CreateIndex
CREATE UNIQUE INDEX "attachment_storage_key_key" ON "attachment"("storage_key");

-- CreateIndex
CREATE UNIQUE INDEX "attachment_company_id_id_key" ON "attachment"("company_id", "id");

-- CreateIndex
CREATE INDEX "reminder_log_company_id_job_worker_id_opened_at_idx" ON "reminder_log"("company_id", "job_worker_id", "opened_at");

-- CreateIndex
CREATE UNIQUE INDEX "import_batch_company_id_kind_file_sha256_key" ON "import_batch"("company_id", "kind", "file_sha256");

-- CreateIndex
CREATE INDEX "audit_event_company_id_created_at_idx" ON "audit_event"("company_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_event_company_id_entity_type_entity_id_idx" ON "audit_event"("company_id", "entity_type", "entity_id");

-- AddForeignKey
ALTER TABLE "membership" ADD CONSTRAINT "membership_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "membership" ADD CONSTRAINT "membership_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "membership" ADD CONSTRAINT "membership_company_id_job_worker_id_fkey" FOREIGN KEY ("company_id", "job_worker_id") REFERENCES "job_worker"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "session" ADD CONSTRAINT "session_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "app_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "session" ADD CONSTRAINT "session_active_membership_id_fkey" FOREIGN KEY ("active_membership_id") REFERENCES "membership"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invite" ADD CONSTRAINT "invite_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invite" ADD CONSTRAINT "invite_company_id_job_worker_id_fkey" FOREIGN KEY ("company_id", "job_worker_id") REFERENCES "job_worker"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "unit" ADD CONSTRAINT "unit_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "process" ADD CONSTRAINT "process_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item" ADD CONSTRAINT "item_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item" ADD CONSTRAINT "item_company_id_unit_id_fkey" FOREIGN KEY ("company_id", "unit_id") REFERENCES "unit"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item_conversion" ADD CONSTRAINT "item_conversion_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item_conversion" ADD CONSTRAINT "item_conversion_company_id_source_item_id_fkey" FOREIGN KEY ("company_id", "source_item_id") REFERENCES "item"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item_conversion" ADD CONSTRAINT "item_conversion_company_id_received_item_id_fkey" FOREIGN KEY ("company_id", "received_item_id") REFERENCES "item"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item_conversion" ADD CONSTRAINT "item_conversion_company_id_received_unit_id_fkey" FOREIGN KEY ("company_id", "received_unit_id") REFERENCES "unit"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_worker" ADD CONSTRAINT "job_worker_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deadline_rule" ADD CONSTRAINT "deadline_rule_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "challan_series" ADD CONSTRAINT "challan_series_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "challan" ADD CONSTRAINT "challan_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "challan" ADD CONSTRAINT "challan_company_id_job_worker_id_fkey" FOREIGN KEY ("company_id", "job_worker_id") REFERENCES "job_worker"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "challan_line" ADD CONSTRAINT "challan_line_company_id_challan_id_fkey" FOREIGN KEY ("company_id", "challan_id") REFERENCES "challan"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "challan_line" ADD CONSTRAINT "challan_line_company_id_item_id_fkey" FOREIGN KEY ("company_id", "item_id") REFERENCES "item"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "challan_line" ADD CONSTRAINT "challan_line_company_id_unit_id_fkey" FOREIGN KEY ("company_id", "unit_id") REFERENCES "unit"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "challan_line" ADD CONSTRAINT "challan_line_company_id_process_id_fkey" FOREIGN KEY ("company_id", "process_id") REFERENCES "process"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "challan_line_balance" ADD CONSTRAINT "challan_line_balance_company_id_challan_line_id_fkey" FOREIGN KEY ("company_id", "challan_line_id") REFERENCES "challan_line"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "challan_confirmation" ADD CONSTRAINT "challan_confirmation_company_id_challan_id_fkey" FOREIGN KEY ("company_id", "challan_id") REFERENCES "challan"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "challan_confirmation" ADD CONSTRAINT "challan_confirmation_company_id_signed_attachment_id_fkey" FOREIGN KEY ("company_id", "signed_attachment_id") REFERENCES "attachment"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "challan_confirmation" ADD CONSTRAINT "challan_confirmation_company_id_recorded_by_fkey" FOREIGN KEY ("company_id", "recorded_by") REFERENCES "membership"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "challan_confirmation_line" ADD CONSTRAINT "challan_confirmation_line_company_id_confirmation_id_fkey" FOREIGN KEY ("company_id", "confirmation_id") REFERENCES "challan_confirmation"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "challan_confirmation_line" ADD CONSTRAINT "challan_confirmation_line_company_id_challan_line_id_fkey" FOREIGN KEY ("company_id", "challan_line_id") REFERENCES "challan_line"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dispute_resolution" ADD CONSTRAINT "dispute_resolution_company_id_challan_id_fkey" FOREIGN KEY ("company_id", "challan_id") REFERENCES "challan"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receipt" ADD CONSTRAINT "receipt_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receipt" ADD CONSTRAINT "receipt_company_id_job_worker_id_fkey" FOREIGN KEY ("company_id", "job_worker_id") REFERENCES "job_worker"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receipt_line" ADD CONSTRAINT "receipt_line_company_id_receipt_id_fkey" FOREIGN KEY ("company_id", "receipt_id") REFERENCES "receipt"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receipt_line" ADD CONSTRAINT "receipt_line_company_id_received_item_id_fkey" FOREIGN KEY ("company_id", "received_item_id") REFERENCES "item"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receipt_line" ADD CONSTRAINT "receipt_line_company_id_received_unit_id_fkey" FOREIGN KEY ("company_id", "received_unit_id") REFERENCES "unit"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receipt_line" ADD CONSTRAINT "receipt_line_company_id_source_item_id_fkey" FOREIGN KEY ("company_id", "source_item_id") REFERENCES "item"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receipt_line" ADD CONSTRAINT "receipt_line_company_id_conversion_id_fkey" FOREIGN KEY ("company_id", "conversion_id") REFERENCES "item_conversion"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receipt_line" ADD CONSTRAINT "receipt_line_company_id_replaces_line_id_fkey" FOREIGN KEY ("company_id", "replaces_line_id") REFERENCES "receipt_line"("company_id", "id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "receipt_line_balance" ADD CONSTRAINT "receipt_line_balance_company_id_receipt_line_id_fkey" FOREIGN KEY ("company_id", "receipt_line_id") REFERENCES "receipt_line"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "holder" ADD CONSTRAINT "holder_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "holder" ADD CONSTRAINT "holder_company_id_job_worker_id_fkey" FOREIGN KEY ("company_id", "job_worker_id") REFERENCES "job_worker"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "holder_balance" ADD CONSTRAINT "holder_balance_company_id_holder_id_fkey" FOREIGN KEY ("company_id", "holder_id") REFERENCES "holder"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "holder_balance" ADD CONSTRAINT "holder_balance_company_id_item_id_fkey" FOREIGN KEY ("company_id", "item_id") REFERENCES "item"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movement" ADD CONSTRAINT "stock_movement_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movement" ADD CONSTRAINT "stock_movement_company_id_challan_line_id_fkey" FOREIGN KEY ("company_id", "challan_line_id") REFERENCES "challan_line"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movement" ADD CONSTRAINT "stock_movement_company_id_receipt_line_id_fkey" FOREIGN KEY ("company_id", "receipt_line_id") REFERENCES "receipt_line"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movement" ADD CONSTRAINT "stock_movement_company_id_from_holder_id_fkey" FOREIGN KEY ("company_id", "from_holder_id") REFERENCES "holder"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movement" ADD CONSTRAINT "stock_movement_company_id_from_item_id_fkey" FOREIGN KEY ("company_id", "from_item_id") REFERENCES "item"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movement" ADD CONSTRAINT "stock_movement_company_id_to_holder_id_fkey" FOREIGN KEY ("company_id", "to_holder_id") REFERENCES "holder"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movement" ADD CONSTRAINT "stock_movement_company_id_to_item_id_fkey" FOREIGN KEY ("company_id", "to_item_id") REFERENCES "item"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movement" ADD CONSTRAINT "stock_movement_company_id_reverses_id_fkey" FOREIGN KEY ("company_id", "reverses_id") REFERENCES "stock_movement"("company_id", "id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "match_run" ADD CONSTRAINT "match_run_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match_run" ADD CONSTRAINT "match_run_company_id_job_worker_id_fkey" FOREIGN KEY ("company_id", "job_worker_id") REFERENCES "job_worker"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match_suggestion" ADD CONSTRAINT "match_suggestion_company_id_match_run_id_fkey" FOREIGN KEY ("company_id", "match_run_id") REFERENCES "match_run"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match_suggestion" ADD CONSTRAINT "match_suggestion_company_id_receipt_line_id_fkey" FOREIGN KEY ("company_id", "receipt_line_id") REFERENCES "receipt_line"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match_suggestion" ADD CONSTRAINT "match_suggestion_company_id_challan_line_id_fkey" FOREIGN KEY ("company_id", "challan_line_id") REFERENCES "challan_line"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match_decision" ADD CONSTRAINT "match_decision_company_id_match_run_id_fkey" FOREIGN KEY ("company_id", "match_run_id") REFERENCES "match_run"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match_decision" ADD CONSTRAINT "match_decision_company_id_receipt_line_id_fkey" FOREIGN KEY ("company_id", "receipt_line_id") REFERENCES "receipt_line"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match_allocation" ADD CONSTRAINT "match_allocation_company_id_match_decision_id_fkey" FOREIGN KEY ("company_id", "match_decision_id") REFERENCES "match_decision"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match_allocation" ADD CONSTRAINT "match_allocation_company_id_receipt_line_id_fkey" FOREIGN KEY ("company_id", "receipt_line_id") REFERENCES "receipt_line"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match_allocation" ADD CONSTRAINT "match_allocation_company_id_challan_line_id_fkey" FOREIGN KEY ("company_id", "challan_line_id") REFERENCES "challan_line"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match_allocation" ADD CONSTRAINT "match_allocation_company_id_reverses_id_fkey" FOREIGN KEY ("company_id", "reverses_id") REFERENCES "match_allocation"("company_id", "id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "attachment" ADD CONSTRAINT "attachment_company_id_challan_id_fkey" FOREIGN KEY ("company_id", "challan_id") REFERENCES "challan"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attachment" ADD CONSTRAINT "attachment_company_id_receipt_id_fkey" FOREIGN KEY ("company_id", "receipt_id") REFERENCES "receipt"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reminder_log" ADD CONSTRAINT "reminder_log_company_id_job_worker_id_fkey" FOREIGN KEY ("company_id", "job_worker_id") REFERENCES "job_worker"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_batch" ADD CONSTRAINT "import_batch_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_event" ADD CONSTRAINT "audit_event_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

