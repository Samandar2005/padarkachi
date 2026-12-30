import {
  drizzle,
  type NodePgDatabase,
  type NodePgQueryResultHKT,
} from "drizzle-orm/node-postgres";
import type { PgDatabase } from "drizzle-orm/pg-core";
import { Pool } from "pg";
import { getEnv } from "@/env";
import * as schema from "./schema";

/** What business logic accepts: the pool or a transaction. */
export type Db = PgDatabase<NodePgQueryResultHKT, typeof schema>;

export type Database = NodePgDatabase<typeof schema> & { $client: Pool };

// Next dev re-evaluates this module on hot reload. Keeping the instance on
// globalThis reuses one pool instead of leaking a new one on every edit.
const globalForDb = globalThis as typeof globalThis & {
  __padarkaDb?: Database;
};

function createDb(): Database {
  const pool = new Pool({
    connectionString: getEnv().DATABASE_URL,
    max: 10,
    connectionTimeoutMillis: 5_000,
  });
  // Without a listener, a dropped idle connection would crash the process.
  pool.on("error", (error) => {
    console.error("Idle database connection failed:", error.message);
  });
  return drizzle(pool, { schema });
}

/** Connects on first use, so importing this module needs no database. */
export function getDb(): Database {
  globalForDb.__padarkaDb ??= createDb();
  return globalForDb.__padarkaDb;
}
