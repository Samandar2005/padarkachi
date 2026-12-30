import "./load-env";
import { runMigrations } from "@/db/migrate";
import { getEnv } from "@/env";

async function main() {
  await runMigrations(getEnv().DATABASE_URL);
  console.log("Migratsiyalar qo'llandi.");
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
