import { getEnv } from "@/env";

/** Runs once when the server starts: stop early if the environment is invalid. */
export async function register() {
  getEnv();
  if (
    process.env.NEXT_RUNTIME === "nodejs" &&
    process.env.NEXT_PHASE !== "phase-production-build"
  ) {
    const { startTelegram } = await import("@/server/telegram");
    startTelegram();
    const { startUnpaidSweep } = await import("@/server/unpaid-sweep");
    startUnpaidSweep();
  }
}
