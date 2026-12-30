-- The check in 0000 allows at most one settings row. This makes it exactly one:
-- the row always exists and cannot be deleted.
INSERT INTO "store_settings" ("shop_name") VALUES ('PADARKA UZ');--> statement-breakpoint
CREATE FUNCTION "forbid_store_settings_delete"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	RAISE EXCEPTION 'store_settings must keep its single row';
END;
$$;--> statement-breakpoint
CREATE TRIGGER "store_settings_forbid_delete" BEFORE DELETE ON "store_settings"
FOR EACH ROW EXECUTE FUNCTION "forbid_store_settings_delete"();
