import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";
import { runMigrations } from "@/db/migrate";
import * as schema from "@/db/schema";
import { connectTestClient, getTestDatabaseUrl } from "./test-db";

// The other tests start from an empty database. A real one has orders in it.

const NAME = "padarka_test_migration";
const FOLDER = path.join("src", "db", "migrations");

const url = new URL(getTestDatabaseUrl());
url.pathname = `/${NAME}`;

async function admin(statement: string) {
  const client = await connectTestClient();
  try {
    await client.query(statement);
  } finally {
    await client.end();
  }
}

/** Only the migrations up to and including this number. */
async function migrateUpTo(last: number) {
  const folder = await mkdtemp(path.join(tmpdir(), "padarka-migrations-"));
  try {
    await cp(FOLDER, folder, { recursive: true });
    const journalFile = path.join(folder, "meta", "_journal.json");
    const journal = JSON.parse(await readFile(journalFile, "utf8")) as {
      entries: { idx: number }[];
    };
    journal.entries = journal.entries.filter(({ idx }) => idx <= last);
    await writeFile(journalFile, JSON.stringify(journal));
    await withClient((client) =>
      migrate(drizzle(client), { migrationsFolder: folder }),
    );
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

async function withClient(run: (client: Client) => Promise<void>) {
  const client = new Client({ connectionString: url.href });
  await client.connect();
  try {
    await run(client);
  } finally {
    await client.end();
  }
}

beforeAll(async () => {
  await admin(`drop database if exists ${NAME}`);
  await admin(`create database ${NAME}`);
});
afterAll(() => admin(`drop database if exists ${NAME}`));

it("0005 keeps the orders of the time before card payments", async () => {
  await migrateUpTo(4);
  await withClient(async (client) => {
    await client.query(`
      insert into admins (login, name, password_hash) values ('egasi', 'Egasi', 'x')`);
    await client.query(`
      insert into orders (idempotency_key, request_hash, source, status,
        customer_name, phone, pickup_at, total, cancel_reason)
      select gen_random_uuid(), 'x', 'web', status::order_status, status,
        '+998901234567', now(), 100000,
        case when status = 'cancelled' then 'Sabab' end
      from unnest(array['new', 'confirmed', 'ready', 'picked_up', 'cancelled'])
        with ordinality as s(status, n) order by n`);
    await client.query(`
      insert into order_status_history (order_id, from_status, to_status)
      select id, 'confirmed', 'ready' from orders where status = 'ready'`);
    await client.query(`
      insert into payments (order_id, provider, status, amount, paid_at)
      select id, 'in_store', 'paid', total, '2026-12-01T10:00:00Z'
      from orders where status = 'picked_up'`);
    await client.query(`
      insert into telegram_messages (order_id, kind, status)
      select id, unnest(array['order_created', 'admin_new_order', 'order_ready'])::telegram_message_kind, 'sent'
      from orders where status = 'ready'`);
  });

  await runMigrations(url.href);
  // Nothing is left to do.
  await runMigrations(url.href);

  await withClient(async (client) => {
    const db = drizzle(client, { schema });
    const rows = await db
      .select({
        name: schema.orders.customerName,
        status: schema.orders.status,
        address: schema.orders.deliveryAddress,
        deliveryPrice: schema.orders.deliveryPrice,
        code: schema.orders.orderCode,
        provider: schema.payments.provider,
        payment: schema.payments.status,
        amount: schema.payments.amount,
        paid: schema.payments.paidAt,
        payBefore: schema.payments.payBefore,
      })
      .from(schema.orders)
      .innerJoin(
        schema.payments,
        eq(schema.payments.orderId, schema.orders.id),
      )
      .orderBy(schema.orders.id);
    const same = {
      address: "Do'kondan olib ketish",
      deliveryPrice: null,
      code: expect.stringMatching(/^[0-9a-f]{32}$/),
      amount: 100_000,
      payBefore: null,
    };
    const open = { ...same, provider: "card_p2p", payment: "pending", paid: null };
    expect(rows).toEqual([
      { ...open, name: "new", status: "new" },
      { ...open, name: "confirmed", status: "confirmed" },
      { ...open, name: "ready", status: "on_the_way" },
      {
        ...same,
        name: "picked_up",
        status: "delivered",
        provider: "in_store",
        payment: "paid",
        paid: new Date("2026-12-01T10:00:00Z"),
      },
      { ...open, name: "cancelled", status: "cancelled" },
    ]);
    expect(new Set(rows.map(({ code }) => code)).size).toBe(5);

    const history = await db.select().from(schema.orderStatusHistory);
    expect(history).toMatchObject([
      { fromStatus: "confirmed", toStatus: "on_the_way" },
    ]);
    const messages = await db.select().from(schema.telegramMessages);
    expect(messages.map(({ kind }) => kind)).toEqual([
      "order_created",
      "admin_new_order",
      "order_on_the_way",
    ]);

    // The index on new orders has survived the renaming.
    const { rows: indexes } = await client.query(
      "select 1 from pg_indexes where indexname = 'orders_new_phone_idx'",
    );
    expect(indexes).toHaveLength(1);
    // The values that were added can be used now.
    await client.query(`
      insert into telegram_messages (order_id, kind)
      select id, 'admin_receipt' from orders limit 1`);
  });
}, 60_000);
