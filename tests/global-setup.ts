import { runMigrations } from "@/db/migrate";
import { connectTestClient, getTestDatabaseUrl, TEST_CARD } from "./test-db";

/**
 * Rebuilds the test database from the committed migrations before each run.
 * The returned function ends the run.
 */
export default async function setup() {
  const client = await connectTestClient();
  try {
    // Two runs at the same time would delete each other's data. The lock
    // belongs to this connection and goes away with it, even after a crash.
    const { rows } = await client.query<{ locked: boolean }>(
      "select pg_try_advisory_lock(hashtext('padarka-test-run')) as locked",
    );
    if (!rows[0]?.locked) {
      throw new Error("Another test run is using padarka_test");
    }
    await client.query("drop schema if exists drizzle cascade");
    await client.query("drop schema public cascade");
    await client.query("create schema public");
    await runMigrations(getTestDatabaseUrl());
    await client.query(
      "update store_settings set card_number = $1, card_holder = $2",
      [TEST_CARD.cardNumber, TEST_CARD.cardHolder],
    );
  } catch (error) {
    await client.end();
    throw error;
  }
  return () => client.end();
}
