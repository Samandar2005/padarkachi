import { DrizzleQueryError } from "drizzle-orm";
import { getDb } from "@/db/client";
import { cancelUnpaidOrders } from "./payments";
import { wakeSender } from "./telegram";

const MINUTE = 60 * 1000;
/**
 * While the server was down, Telegram has kept the receipts that customers
 * sent. They get in first.
 */
const FIRST_AFTER = 5 * MINUTE;

const globalForSweep = globalThis as typeof globalThis & {
  __padarkaSweep?: boolean;
};

/** Called once when the server starts. Works without Telegram as well. */
export function startUnpaidSweep(): void {
  if (globalForSweep.__padarkaSweep) return;
  globalForSweep.__padarkaSweep = true;
  setTimeout(() => {
    void sweep();
    setInterval(() => void sweep(), MINUTE).unref();
  }, FIRST_AFTER).unref();
}

async function sweep(): Promise<void> {
  try {
    if ((await cancelUnpaidOrders(getDb())) > 0) wakeSender();
  } catch (error) {
    // Drizzle puts query parameters into its messages.
    console.error(
      "Unpaid orders were not looked at:",
      error instanceof DrizzleQueryError ? error.cause?.message : error,
    );
  }
}
