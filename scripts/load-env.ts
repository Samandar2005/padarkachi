import { existsSync } from "node:fs";

// Next.js loads `.env` by itself; scripts and tests import this module instead.
// Variables that are already set in the shell keep their value.
if (existsSync(".env")) process.loadEnvFile(".env");
