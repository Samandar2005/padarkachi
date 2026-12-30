ALTER TABLE "orders" ADD COLUMN "idempotency_key" uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "request_hash" text NOT NULL;--> statement-breakpoint
CREATE INDEX "orders_new_phone_idx" ON "orders" USING btree ("phone") WHERE "orders"."status" = 'new';--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_idempotency_key_unique" UNIQUE("idempotency_key");