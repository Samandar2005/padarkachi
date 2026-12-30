import "./load-env";
import { getDb } from "@/db/client";
import { seed } from "@/db/seed";
import { getEnv } from "@/env";

const localHosts = ["127.0.0.1", "localhost"];

async function main() {
  // NODE_ENV is often unset in a server shell, so check the target as well.
  const { hostname } = new URL(getEnv().DATABASE_URL);
  if (!localHosts.includes(hostname)) {
    throw new Error("Refusing to seed sample data into a non-local database");
  }

  const db = getDb();
  try {
    await seed(db);
    console.log("Namunaviy ma'lumot tayyor.");
  } finally {
    await db.$client.end();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
