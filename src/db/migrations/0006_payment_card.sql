ALTER TABLE "store_settings" ADD COLUMN "card_number" text;--> statement-breakpoint
ALTER TABLE "store_settings" ADD COLUMN "card_holder" text;--> statement-breakpoint
ALTER TABLE "store_settings" ADD CONSTRAINT "store_settings_card_number_format" CHECK ("store_settings"."card_number" ~ '^[0-9]{16}$');