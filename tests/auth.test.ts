import { randomBytes } from "node:crypto";
import { PassThrough } from "node:stream";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import * as schema from "@/db/schema";
import { getSessionAdmin, logIn, logOut, saveAdmin } from "@/server/auth";
import { LoginThrottle } from "@/server/login-throttle";
import { hashPassword, verifyPassword } from "@/server/password";
import { WindowCounter } from "@/server/rate-limit";
import { createPrompt } from "../scripts/prompt";
import { NOW, only } from "./fixtures";
import { withCommits, withRollback, type TestDb } from "./test-db";

const newPassword = () => randomBytes(12).toString("base64url");

const DAY = 24 * 60 * 60 * 1000;
const after = (ms: number) => new Date(NOW.getTime() + ms);

async function addOwner(db: TestDb) {
  const password = newPassword();
  await saveAdmin(db, { login: "egasi", name: "Do'kon egasi", password });
  return { login: "egasi", password };
}

const signIn = (db: TestDb, input: unknown, now = NOW) =>
  logIn(db, input, { ip: "192.0.2.1", throttle: new LoginThrottle() }, now);

async function openSession(db: TestDb, input: unknown) {
  const result = await signIn(db, input);
  if (!result.ok) throw new Error(`Login refused: ${result.error.code}`);
  return result.value;
}

const invalidCredentials = { ok: false, error: { code: "invalid_credentials" } };

describe("password hashes", () => {
  it("are salted, carry their parameters and verify", async () => {
    const password = newPassword();
    const [first, second] = await Promise.all([
      hashPassword(password),
      hashPassword(password),
    ]);
    expect(first).toMatch(/^scrypt\$32768\$8\$3\$[^$]{24}\$[^$]{44}$/);
    expect(second).not.toBe(first);
    expect(await verifyPassword(password, first)).toBe(true);
    expect(await verifyPassword(`${password}x`, first)).toBe(false);
  });

  it("keep verifying after the default parameters change", async () => {
    // Test vector from RFC 7914: "password", salt "NaCl", N=1024, r=8, p=16.
    const key = Buffer.from(
      "fdbabe1c9d3472007856e7190d01e9fe7c6ad7cbc8237830e77376634b373162" +
        "2eaf30d92e22a3886ff109279d9830dac727afb94a83ee6d8360cbdfa2cc0640",
      "hex",
    ).toString("base64");
    const salt = Buffer.from("NaCl").toString("base64");
    const stored = `scrypt$1024$8$16$${salt}$${key}`;
    expect(await verifyPassword("password", stored)).toBe(true);
    expect(await verifyPassword("Password", stored)).toBe(false);
  });
});

describe("login", () => {
  it("opens a session and stores only the token's hash", () =>
    withRollback(async (db) => {
      const owner = await addOwner(db);
      const session = await openSession(db, { ...owner, login: " Egasi " });
      expect(session.admin).toMatchObject({
        login: "egasi",
        name: "Do'kon egasi",
      });
      expect(Buffer.from(session.token, "base64url")).toHaveLength(32);
      expect(session.expiresAt).toEqual(after(7 * DAY));
      const row = only(await db.select().from(schema.adminSessions));
      expect(JSON.stringify(row)).not.toContain(session.token);
      expect(await getSessionAdmin(db, session.token, NOW)).toEqual(
        session.admin,
      );
    }));

  it("answers alike for a wrong password, unknown login and disabled admin", () =>
    withRollback(async (db) => {
      const owner = await addOwner(db);
      const wrong = { ...owner, password: newPassword() };
      expect(await signIn(db, wrong)).toEqual(invalidCredentials);
      for (const login of ["yoq", "egasi\0"]) {
        expect(await signIn(db, { ...owner, login })).toEqual(
          invalidCredentials,
        );
      }
      await db.update(schema.admins).set({ isActive: false });
      expect(await signIn(db, owner)).toEqual(invalidCredentials);
      expect(await db.$count(schema.adminSessions)).toBe(0);
    }));

  it("refuses malformed input", () =>
    withRollback(async (db) => {
      expect(await signIn(db, { login: ["egasi"] })).toEqual({
        ok: false,
        error: { code: "invalid_input", fields: ["login", "password"] },
      });
    }));
});

describe("sessions", () => {
  it("end after seven days, however much they are used", () =>
    withRollback(async (db) => {
      const owner = await addOwner(db);
      const { token } = await openSession(db, owner);
      const last = after(7 * DAY - 1);
      expect(await getSessionAdmin(db, token, last)).not.toBeNull();
      expect(await getSessionAdmin(db, token, after(7 * DAY))).toBeNull();

      // The next login clears expired sessions away.
      await signIn(db, owner, after(8 * DAY));
      expect(await db.$count(schema.adminSessions)).toBe(1);
    }));

  it("end on logout, but only that one", () =>
    withRollback(async (db) => {
      const owner = await addOwner(db);
      const phone = await openSession(db, owner);
      const laptop = await openSession(db, owner);
      await logOut(db, phone.token);
      expect(await getSessionAdmin(db, phone.token, NOW)).toBeNull();
      expect(await getSessionAdmin(db, laptop.token, NOW)).not.toBeNull();
    }));

  it("stop working at once when the admin is disabled", () =>
    withRollback(async (db) => {
      const { token } = await openSession(db, await addOwner(db));
      await db.update(schema.admins).set({ isActive: false });
      expect(await getSessionAdmin(db, token, NOW)).toBeNull();
    }));

  it("are not found by a made-up token", () =>
    withRollback(async (db) => {
      const { token } = await openSession(db, await addOwner(db));
      const { tokenHash } = only(await db.select().from(schema.adminSessions));
      for (const wrong of ["", "\0", tokenHash, token.slice(1)]) {
        expect(await getSessionAdmin(db, wrong, NOW)).toBeNull();
      }
    }));
});

describe("saveAdmin", () => {
  it("resets the password and ends that admin's sessions only", () =>
    withRollback(async (db) => {
      const owner = await addOwner(db);
      const other = { login: "yordamchi", password: newPassword() };
      await saveAdmin(db, { ...other, name: "Yordamchi" });
      const ownerSession = await openSession(db, owner);
      const otherSession = await openSession(db, other);

      const password = newPassword();
      expect(
        await saveAdmin(db, { login: "EGASI", name: "Yangi ism", password }),
      ).toEqual({
        ok: true,
        value: { login: "egasi", created: false, isActive: true },
      });
      expect(await db.$count(schema.admins)).toBe(2);
      expect(await getSessionAdmin(db, ownerSession.token, NOW)).toBeNull();
      expect(await getSessionAdmin(db, otherSession.token, NOW)).not.toBeNull();
      expect(await signIn(db, owner)).toEqual(invalidCredentials);
      expect(await signIn(db, { ...owner, password })).toMatchObject({
        ok: true,
      });
    }));

  it("does not bring a disabled admin back", () =>
    withRollback(async (db) => {
      const owner = await addOwner(db);
      await db.update(schema.admins).set({ isActive: false });
      expect(await saveAdmin(db, { ...owner, name: "Egasi" })).toMatchObject({
        value: { isActive: false },
      });
      expect(await signIn(db, owner)).toEqual(invalidCredentials);
    }));

  it("refuses a short password and a bad login", () =>
    withRollback(async (db) => {
      expect(
        await saveAdmin(db, { login: "a b", name: "Ism", password: "123456789" }),
      ).toEqual({
        ok: false,
        error: { code: "invalid_input", fields: ["login", "password"] },
      });
      expect(await db.$count(schema.admins)).toBe(0);
    }));

  it("leaves no session of the old password when both happen together", () =>
    withCommits(async (db) => {
      for (let round = 0; round < 5; round++) {
        const owner = await addOwner(db);
        const [session] = await Promise.all([
          signIn(db, owner),
          saveAdmin(db, { ...owner, name: "Egasi", password: newPassword() }),
        ]);
        if (session.ok) {
          const { token } = session.value;
          expect(await getSessionAdmin(db, token, NOW)).toBeNull();
        }
        expect(await db.$count(schema.adminSessions)).toBe(0);
      }
    }),
    // Hashes 15 passwords, which is slow on a busy computer.
    30_000,
  );
});

describe("login throttling", () => {
  const blockedFor = (
    throttle: LoginThrottle,
    ip: string,
    login: string,
    now = NOW,
  ) => throttle.attempt(ip, login, now).blocked !== null;

  it("stops guessing, then lets the right password in after the window", () =>
    withRollback(async (db) => {
      const owner = await addOwner(db);
      const context = { ip: "192.0.2.1", throttle: new LoginThrottle() };
      const wrong = { ...owner, password: newPassword() };
      // All at once: attempts count before the password is checked.
      const results = await Promise.all(
        Array.from({ length: 7 }, () => logIn(db, wrong, context, NOW)),
      );
      expect(
        results.map((result) => (result.ok ? "ok" : result.error.code)),
      ).toEqual([
        ...Array(5).fill("invalid_credentials"),
        "rate_limited",
        "rate_limited",
      ]);
      expect(await logIn(db, owner, context, NOW)).toEqual({
        ok: false,
        error: { code: "rate_limited", retryAfterSeconds: 900 },
      });
      // The blocked attempts in between did not extend the wait.
      expect(await logIn(db, owner, context, after(15 * 60_000))).toMatchObject({
        ok: true,
      });
    }));

  it("does not count successful logins", () => {
    const throttle = new LoginThrottle();
    for (let i = 0; i < 100; i++) {
      const attempt = throttle.attempt("192.0.2.1", "egasi", NOW);
      if (attempt.blocked) throw new Error(`Blocked at login ${i}`);
      attempt.succeeded();
    }
  });

  it("limits one address that tries many logins", () => {
    const throttle = new LoginThrottle();
    const blocked = Array.from({ length: 25 }, (_, index) =>
      blockedFor(throttle, "192.0.2.1", `login-${index}`),
    );
    expect(blocked.indexOf(true)).toBe(20);
    expect(blockedFor(throttle, "192.0.2.2", "login-0")).toBe(false);
  });

  it("slows an attack from many addresses without locking the owner out", () => {
    const throttle = new LoginThrottle();
    let checked = 0;
    for (let address = 0; address < 200; address++) {
      for (let i = 0; i < 5; i++) {
        if (!blockedFor(throttle, `attacker-${address}`, "egasi")) checked++;
      }
    }
    // Five each for the first addresses, then two.
    expect(checked).toBe(6 * 5 + 194 * 2);
    // The attack is still going on, and the owner gets a try or two.
    expect(blockedFor(throttle, "192.0.2.1", "egasi")).toBe(false);
    expect(blockedFor(throttle, "192.0.2.1", "egasi")).toBe(false);
    expect(blockedFor(throttle, "192.0.2.1", "egasi")).toBe(true);
    // Other logins are not affected.
    expect(blockedFor(throttle, "192.0.2.3", "yordamchi")).toBe(false);
  });
});

describe("WindowCounter", () => {
  it("counts per key and starts again after the window", () => {
    const counter = new WindowCounter(1_000);
    expect([counter.add("a", 0), counter.add("a", 999)]).toEqual([1, 2]);
    expect(counter.retryAfterSeconds("a", 1)).toBe(1);
    expect(counter.add("b", 999)).toBe(1);
    expect(counter.add("a", 1_000)).toBe(1);
  });

  it("never holds more than its maximum", () => {
    const counter = new WindowCounter(1_000, 100);
    for (let i = 0; i < 1_000; i++) counter.add(`key-${i}`, 0);
    expect(counter.size).toBe(100);
    // The oldest went first.
    expect(counter.add("key-999", 1)).toBe(2);
    expect(counter.add("key-0", 1)).toBe(1);
    // Once the windows are over, a new key clears all of them.
    counter.add("late", 2_000);
    expect(counter.size).toBe(1);
  });
});

describe("password prompt", () => {
  it("shows nothing of a hidden answer, also with the arrow keys", async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    let shown = "";
    output.on("data", (chunk: Buffer) => (shown += chunk.toString()));
    const prompt = createPrompt(input, output);

    const login = prompt.ask("Login: ");
    input.write("egasi\r");
    expect(await login).toBe("egasi");

    const hidden = prompt.askHidden("Parol: ");
    input.write("maxfiyx\u007f-soz\r");
    expect(await hidden).toBe("maxfiy-soz");

    const visible = prompt.ask("Ism: ");
    input.write("\u001b[AAli\r");
    expect(await visible).toBe("Ali");
    prompt.close();

    expect(shown).toContain("egasi");
    expect(shown).toContain("Parol: \n");
    expect(shown).not.toMatch(/maxfiy|soz|\*/);
  });
});

describe("no default admin", () => {
  it("exists after the migrations", () =>
    withRollback(async (db) => {
      expect(
        await db
          .select()
          .from(schema.admins)
          .where(eq(schema.admins.isActive, true)),
      ).toEqual([]);
    }));
});
