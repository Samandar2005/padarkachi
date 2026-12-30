/**
 * Runs a private PostgreSQL cluster for local development.
 *
 *   tsx scripts/pg.ts start   create the cluster and databases if missing, start
 *   tsx scripts/pg.ts stop    stop the cluster
 *
 * The cluster lives in the home folder, not in the project: the project is
 * synced by OneDrive, and syncing live database files corrupts them.
 */
import { spawnSync, type StdioOptions } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { Client } from "pg";

const DATA_DIR = path.join(homedir(), "padarka-pgdata");
const LOG_FILE = path.join(DATA_DIR, "server.log");
const DATABASES = ["padarka_dev", "padarka_test"];
const PASSWORD_PLACEHOLDER = "CHANGE_ME";

const clusterExists = () => existsSync(path.join(DATA_DIR, "PG_VERSION"));

function run(program: string, args: string[], stdio: StdioOptions) {
  const binDir = process.env.PG_BIN || "C:\\src\\pgsql\\bin";
  const result = spawnSync(path.join(binDir, program), args, {
    stdio,
    encoding: "utf8",
    windowsHide: true,
  });
  if (result.error) {
    throw new Error(
      `${program} ishga tushmadi (${binDir}). PG_BIN qiymatini tekshiring.`,
      { cause: result.error },
    );
  }
  return result;
}

const isRunning = () =>
  run("pg_ctl", ["status", "-D", DATA_DIR], "ignore").status === 0;

/** Creates `.env` with a random password when it is missing or still a template. */
function ensureEnvFile() {
  const source = existsSync(".env") ? ".env" : ".env.example";
  const template = readFileSync(source, "utf8");

  if (source === ".env" && !template.includes(PASSWORD_PLACEHOLDER)) return;
  if (clusterExists()) {
    throw new Error(
      `Baza klasteri bor (${DATA_DIR}), lekin .env faylida uning paroli yo'q. ` +
        "Eski .env faylini tiklang.",
    );
  }
  const password = randomBytes(24).toString("hex");
  writeFileSync(".env", template.replaceAll(PASSWORD_PLACEHOLDER, password));
  console.log(".env yaratildi, tasodifiy parol yozildi.");
}

function readConnection() {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL .env faylida ko'rsatilmagan.");
  }
  const url = new URL(process.env.DATABASE_URL);
  if (url.hostname !== "127.0.0.1" || !url.port) {
    throw new Error(
      "db:start faqat 127.0.0.1 va aniq port bilan ishlaydi. DATABASE_URL ni tekshiring.",
    );
  }
  return {
    host: url.hostname,
    port: Number(url.port),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
  };
}

type Connection = ReturnType<typeof readConnection>;

function initCluster({ user, password, host, port }: Connection) {
  const tempDir = mkdtempSync(path.join(tmpdir(), "padarka-"));
  try {
    const passwordFile = path.join(tempDir, "pw");
    writeFileSync(passwordFile, password, { mode: 0o600 });
    const { status } = run(
      "initdb",
      [
        `--pgdata=${DATA_DIR}`,
        `--username=${user}`,
        `--pwfile=${passwordFile}`,
        "--auth=scram-sha-256",
        "--encoding=UTF8",
        // ICU makes sorting and upper/lower case work for Latin and Cyrillic
        // alike, whatever the Windows locale is.
        "--locale=C",
        "--locale-provider=icu",
        "--icu-locale=und",
        "--no-instructions",
        "--set",
        `listen_addresses=${host}`,
        "--set",
        `port=${port}`,
      ],
      "inherit",
    );
    if (status !== 0) throw new Error("initdb xato bilan tugadi.");
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}

async function ensureDatabases(connection: Connection) {
  const client = new Client({ ...connection, database: "postgres" });
  await client.connect();
  try {
    const { rows } = await client.query<{ datname: string }>(
      "select datname from pg_database",
    );
    const existing = new Set(rows.map((row) => row.datname));
    for (const name of DATABASES) {
      if (existing.has(name)) continue;
      await client.query(`create database ${client.escapeIdentifier(name)}`);
      console.log(`Baza yaratildi: ${name}`);
    }
  } finally {
    await client.end();
  }
}

async function start() {
  ensureEnvFile();
  await import("./load-env");
  const connection = readConnection();

  if (!clusterExists()) initCluster(connection);

  if (isRunning()) {
    console.log("PostgreSQL allaqachon ishlayapti.");
  } else {
    const { status } = run(
      "pg_ctl",
      ["start", "-D", DATA_DIR, "-l", LOG_FILE, "-w"],
      "ignore",
    );
    if (status !== 0) {
      throw new Error(`PostgreSQL ishga tushmadi. Jurnal: ${LOG_FILE}`);
    }
  }
  await ensureDatabases(connection);
  console.log(`PostgreSQL tayyor: ${connection.host}:${connection.port}`);
}

async function stop() {
  await import("./load-env");
  if (!clusterExists() || !isRunning()) {
    console.log("PostgreSQL ishlamayapti.");
    return;
  }
  const { status } = run(
    "pg_ctl",
    ["stop", "-D", DATA_DIR, "-m", "fast", "-w"],
    "ignore",
  );
  if (status !== 0) throw new Error("PostgreSQL to'xtamadi.");
  console.log("PostgreSQL to'xtatildi.");
}

async function main() {
  const command = process.argv[2];
  if (command === "start") return start();
  if (command === "stop") return stop();
  throw new Error("Foydalanish: tsx scripts/pg.ts start|stop");
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
