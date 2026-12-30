CREATE TYPE "public"."receipt_kind" AS ENUM('photo', 'pdf');--> statement-breakpoint
CREATE TYPE "public"."receipt_state" AS ENUM('waiting', 'approved', 'rejected', 'replaced', 'order_cancelled');--> statement-breakpoint
-- Edited by hand from here on. Renaming keeps the data, and the index on new
-- orders as well. Where a value is added that this migration uses itself, the
-- type is made anew: all migrations run in one transaction, and PostgreSQL does
-- not let a transaction use a value that it has added to an older type.
ALTER TYPE "public"."order_status" RENAME VALUE 'ready' TO 'on_the_way';--> statement-breakpoint
ALTER TYPE "public"."order_status" RENAME VALUE 'picked_up' TO 'delivered';--> statement-breakpoint
ALTER TYPE "public"."telegram_message_kind" RENAME VALUE 'order_ready' TO 'order_on_the_way';--> statement-breakpoint
ALTER TYPE "public"."telegram_message_kind" ADD VALUE 'order_delivered' BEFORE 'order_cancelled';--> statement-breakpoint
ALTER TYPE "public"."telegram_message_kind" ADD VALUE 'receipt_rejected' BEFORE 'admin_new_order';--> statement-breakpoint
ALTER TYPE "public"."telegram_message_kind" ADD VALUE 'admin_receipt';--> statement-breakpoint
ALTER TABLE "payments" ALTER COLUMN "provider" SET DATA TYPE text;--> statement-breakpoint
DROP TYPE "public"."payment_provider";--> statement-breakpoint
CREATE TYPE "public"."payment_provider" AS ENUM('in_store', 'click', 'payme', 'card_p2p');--> statement-breakpoint
ALTER TABLE "payments" ALTER COLUMN "provider" SET DATA TYPE "public"."payment_provider" USING "provider"::"public"."payment_provider";--> statement-breakpoint
CREATE TABLE "admin_link_codes" (
	"admin_id" integer PRIMARY KEY NOT NULL,
	"code_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "admin_link_codes_code_hash_unique" UNIQUE("code_hash")
);--> statement-breakpoint
CREATE TABLE "receipts" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "receipts_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"order_id" integer NOT NULL,
	"kind" "receipt_kind" NOT NULL,
	"is_document" boolean NOT NULL,
	"file_id" text NOT NULL,
	"file_unique_id" text NOT NULL,
	"file_size" integer,
	"state" "receipt_state" DEFAULT 'waiting' NOT NULL,
	"reject_reason" text,
	"decided_at" timestamp with time zone,
	"decided_by_admin_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE "telegram_reason_questions" (
	"chat_id" bigint NOT NULL,
	"message_id" integer NOT NULL,
	"receipt_id" integer NOT NULL,
	CONSTRAINT "telegram_reason_questions_chat_id_message_id_pk" PRIMARY KEY("chat_id","message_id")
);--> statement-breakpoint
CREATE TABLE "telegram_receipt_copies" (
	"chat_id" bigint NOT NULL,
	"message_id" integer NOT NULL,
	"receipt_id" integer NOT NULL,
	"is_caption" boolean NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "telegram_receipt_copies_chat_id_message_id_pk" PRIMARY KEY("chat_id","message_id")
);--> statement-breakpoint
ALTER TABLE "telegram_messages" DROP CONSTRAINT "telegram_messages_order_id_kind_unique";--> statement-breakpoint
ALTER TABLE "payments" ALTER COLUMN "status" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "payments" ALTER COLUMN "status" SET DEFAULT 'pending'::text;--> statement-breakpoint
DROP TYPE "public"."payment_status";--> statement-breakpoint
-- Nothing has ever written "failed".
UPDATE "payments" SET "status" = 'pending' WHERE "status" = 'failed';--> statement-breakpoint
CREATE TYPE "public"."payment_status" AS ENUM('pending', 'waiting_approval', 'paid', 'refund_due', 'refunded');--> statement-breakpoint
ALTER TABLE "payments" ALTER COLUMN "status" SET DEFAULT 'pending'::"public"."payment_status";--> statement-breakpoint
ALTER TABLE "payments" ALTER COLUMN "status" SET DATA TYPE "public"."payment_status" USING "status"::"public"."payment_status";--> statement-breakpoint
DROP INDEX "payments_order_id_idx";--> statement-breakpoint
ALTER TABLE "admin_sessions" ADD COLUMN "telegram_id" bigint;--> statement-breakpoint
ALTER TABLE "admins" ADD COLUMN "telegram_id" bigint;--> statement-breakpoint
ALTER TABLE "admins" ADD COLUMN "telegram_username" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "order_code" text DEFAULT replace(gen_random_uuid()::text, '-', '') NOT NULL;--> statement-breakpoint
-- Orders from before the courier were to be picked up in the shop.
ALTER TABLE "orders" ADD COLUMN "delivery_address" text DEFAULT 'Do''kondan olib ketish' NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ALTER COLUMN "delivery_address" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "delivery_price" bigint;--> statement-breakpoint
-- From now on every order has its payment. What was handed over had been paid
-- for in the shop. The others get no time limit: nobody told those customers
-- about one.
INSERT INTO "payments" ("order_id", "provider", "status", "amount", "paid_at", "created_at")
SELECT o."id",
	CASE WHEN o."status" = 'delivered' THEN 'in_store' ELSE 'card_p2p' END::"public"."payment_provider",
	CASE WHEN o."status" = 'delivered' THEN 'paid' ELSE 'pending' END::"public"."payment_status",
	o."total",
	CASE WHEN o."status" = 'delivered' THEN o."updated_at" END,
	o."created_at"
FROM "orders" o
WHERE o."total" > 0 AND NOT EXISTS (SELECT 1 FROM "payments" p WHERE p."order_id" = o."id")
ORDER BY o."id";--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "pay_before" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "refunded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "refunded_by_admin_id" integer;--> statement-breakpoint
ALTER TABLE "store_settings" ADD COLUMN "delivery_price" bigint;--> statement-breakpoint
ALTER TABLE "store_settings" ADD COLUMN "bot_photo" text;--> statement-breakpoint
ALTER TABLE "telegram_messages" ADD COLUMN "admin_id" integer;--> statement-breakpoint
ALTER TABLE "telegram_messages" ADD COLUMN "receipt_id" integer;--> statement-breakpoint
ALTER TABLE "admin_link_codes" ADD CONSTRAINT "admin_link_codes_admin_id_admins_id_fk" FOREIGN KEY ("admin_id") REFERENCES "public"."admins"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_decided_by_admin_id_admins_id_fk" FOREIGN KEY ("decided_by_admin_id") REFERENCES "public"."admins"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "telegram_reason_questions" ADD CONSTRAINT "telegram_reason_questions_receipt_id_receipts_id_fk" FOREIGN KEY ("receipt_id") REFERENCES "public"."receipts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "telegram_receipt_copies" ADD CONSTRAINT "telegram_receipt_copies_receipt_id_receipts_id_fk" FOREIGN KEY ("receipt_id") REFERENCES "public"."receipts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "receipts_order_id_idx" ON "receipts" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "receipts_file_unique_id_idx" ON "receipts" USING btree ("file_unique_id");--> statement-breakpoint
CREATE UNIQUE INDEX "receipts_single_waiting" ON "receipts" USING btree ("order_id") WHERE "receipts"."state" = 'waiting';--> statement-breakpoint
CREATE INDEX "telegram_receipt_copies_open_idx" ON "telegram_receipt_copies" USING btree ("receipt_id") WHERE "telegram_receipt_copies"."finished_at" is null;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_refunded_by_admin_id_admins_id_fk" FOREIGN KEY ("refunded_by_admin_id") REFERENCES "public"."admins"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "telegram_messages" ADD CONSTRAINT "telegram_messages_admin_id_admins_id_fk" FOREIGN KEY ("admin_id") REFERENCES "public"."admins"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "telegram_messages" ADD CONSTRAINT "telegram_messages_receipt_id_receipts_id_fk" FOREIGN KEY ("receipt_id") REFERENCES "public"."receipts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "payments_status_idx" ON "payments" USING btree ("status");--> statement-breakpoint
ALTER TABLE "admins" ADD CONSTRAINT "admins_telegram_id_unique" UNIQUE("telegram_id");--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_order_code_unique" UNIQUE("order_code");--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_order_id_unique" UNIQUE("order_id");--> statement-breakpoint
ALTER TABLE "telegram_messages" ADD CONSTRAINT "telegram_messages_once" UNIQUE NULLS NOT DISTINCT("order_id","kind","receipt_id","admin_id");--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_delivery_price_not_negative" CHECK ("orders"."delivery_price" >= 0);--> statement-breakpoint
ALTER TABLE "store_settings" ADD CONSTRAINT "store_settings_delivery_price_not_negative" CHECK ("store_settings"."delivery_price" >= 0);