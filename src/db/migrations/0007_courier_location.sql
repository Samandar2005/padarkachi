ALTER TYPE "public"."telegram_message_kind" ADD VALUE 'admin_paid';--> statement-breakpoint
ALTER TYPE "public"."telegram_message_kind" ADD VALUE 'admin_location';--> statement-breakpoint
CREATE TABLE "telegram_order_copies" (
	"chat_id" bigint NOT NULL,
	"message_id" integer NOT NULL,
	"order_id" integer NOT NULL,
	"is_caption" boolean NOT NULL,
	"shown_status" "order_status",
	"shown_location" integer,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "telegram_order_copies_chat_id_message_id_pk" PRIMARY KEY("chat_id","message_id")
);
--> statement-breakpoint
ALTER TABLE "telegram_messages" DROP CONSTRAINT "telegram_messages_once";--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "asks_location" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "delivery_lat" double precision;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "delivery_lng" double precision;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "location_version" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "telegram_messages" ADD COLUMN "location_version" integer;--> statement-breakpoint
ALTER TABLE "telegram_order_copies" ADD CONSTRAINT "telegram_order_copies_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "telegram_order_copies_open_idx" ON "telegram_order_copies" USING btree ("order_id") WHERE "telegram_order_copies"."finished_at" is null;--> statement-breakpoint
ALTER TABLE "telegram_messages" ADD CONSTRAINT "telegram_messages_once" UNIQUE NULLS NOT DISTINCT("order_id","kind","receipt_id","admin_id","location_version");--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_location_complete" CHECK (("orders"."delivery_lat" is null) = ("orders"."delivery_lng" is null));--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_delivery_lat_range" CHECK ("orders"."delivery_lat" between -90 and 90);--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_delivery_lng_range" CHECK ("orders"."delivery_lng" between -180 and 180);