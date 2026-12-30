import { getEnv } from "@/env";

/** Runs once when the server starts: stop early if the environment is invalid. */
export function register() {
  getEnv();
}
