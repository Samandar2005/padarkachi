ALTER TABLE "products" ADD COLUMN "in_set_builder" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "is_gift_box" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "products_single_gift_box" ON "products" USING btree ("is_gift_box") WHERE "products"."is_gift_box";