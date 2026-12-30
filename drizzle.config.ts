import { defineConfig } from "drizzle-kit";

// Only used by `db:generate`, which compares the schema with the committed
// migrations and needs no database connection.
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  out: "./src/db/migrations",
});
