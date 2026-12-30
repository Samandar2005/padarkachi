// Runs the Next.js CLI with telemetry off, on any OS and without global config.
// (`node --env-file` does not work here: `next dev` passes Node flags on to its
// child process through NODE_OPTIONS, which rejects that flag.)
import { createRequire } from "node:module";

process.env.NEXT_TELEMETRY_DISABLED = "1";
createRequire(import.meta.url)("next/dist/bin/next");
