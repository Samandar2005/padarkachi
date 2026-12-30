import "../scripts/load-env";
import { drizzle, type NodePgQueryResultHKT } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import { PgTable, type PgDatabase } from "drizzle-orm/pg-core";
import { Client, Pool } from "pg";
import * as schema from "@/db/schema";

const TEST_DATABASE = "padarka_test";

// A developer's `.env` can hold a real bot and a real card. No test may reach
// them: Telegram is off unless a test turns it on with a local stand-in.
for (const name of Object.keys(process.env)) {
  if (name === "APP_URL" || /^(?:TELEGRAM|PAYMENT)_/.test(name)) {
    delete process.env[name];
  }
}

export type TestDb = PgDatabase<NodePgQueryResultHKT, typeof schema>;

/** Tests drop and rebuild their database, so any other target is refused. */
export function assertTestDatabase(databaseName: string | undefined): void {
  if (databaseName !== TEST_DATABASE) {
    throw new Error(
      `Tests run only against "${TEST_DATABASE}", got "${databaseName ?? ""}"`,
    );
  }
}

export function getTestDatabaseUrl(): string {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error("TEST_DATABASE_URL is not set");
  assertTestDatabase(new URL(url).pathname.slice(1));
  return url;
}

/** Connects, then asks the server itself which database this is. */
export async function connectTestClient(): Promise<Client> {
  const client = new Client({ connectionString: getTestDatabaseUrl() });
  await client.connect();
  try {
    const { rows } = await client.query<{ name: string }>(
      "select current_database() as name",
    );
    assertTestDatabase(rows[0]?.name);
  } catch (error) {
    await client.end();
    throw error;
  }
  return client;
}

class Rollback extends Error {}

/**
 * Runs a test inside a transaction that is always rolled back.
 *
 * The transaction must be Drizzle's own: code under test that calls
 * `db.transaction` then gets a savepoint. After a hand-written `begin` it would
 * commit the outer transaction and leak rows into the next test.
 */
export async function withRollback(
  run: (db: TestDb) => Promise<void>,
): Promise<void> {
  const client = await connectTestClient();
  try {
    await drizzle(client, { schema }).transaction(async (tx) => {
      await run(tx);
      throw new Rollback();
    });
  } catch (error) {
    if (!(error instanceof Rollback)) throw error;
  } finally {
    await client.end();
  }
}

const { storeSettings, ...schemaExports } = schema;
const emptiedTables = Object.values(schemaExports).filter(
  (value) => value instanceof PgTable,
);

/** The shop of the tests takes card payments; see `global-setup.ts`. */
export const TEST_CARD = {
  cardNumber: "8600123412341234",
  cardHolder: "NAMUNA EGASI",
};

/** Back to the state at the start of the run. */
async function resetTestDatabase(db: TestDb): Promise<void> {
  // Much faster than TRUNCATE, which makes new files for every table and index.
  await db.transaction(async (tx) => {
    // Without the foreign keys, so that the order does not matter.
    await tx.execute(sql`set local session_replication_role = 'replica'`);
    for (const table of emptiedTables) await tx.delete(table);
  });
  await db.update(storeSettings).set({
    address: null,
    phone: null,
    workingHours: null,
    timezone: "Asia/Tashkent",
    deliveryPrice: null,
    ...TEST_CARD,
    botPhoto: null,
  });
}

/**
 * Runs a test with a connection pool, so parallel calls are real parallel
 * transactions that commit. The data is removed before and after the test;
 * test files run one after another, so nobody else sees it.
 */
export async function withCommits(
  run: (db: TestDb) => Promise<void>,
): Promise<void> {
  // Asks the server which database this is, before anything is deleted.
  await (await connectTestClient()).end();
  const pool = new Pool({ connectionString: getTestDatabaseUrl(), max: 20 });
  const db = drizzle(pool, { schema });
  try {
    await resetTestDatabase(db);
    await run(db);
  } finally {
    try {
      await resetTestDatabase(db);
    } finally {
      await pool.end();
    }
  }
}
