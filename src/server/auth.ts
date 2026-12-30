import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull, lte, or } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { adminLinkCodes, admins, adminSessions } from "@/db/schema";
import { invalidInput, singleLine, type InvalidInput } from "./input";
import type { LoginThrottle } from "./login-throttle";
import { hashPassword, UNUSABLE_HASH, verifyPassword } from "./password";
import type { RateLimited } from "./rate-limit";
import { fail, ok, type Result } from "./result";
import type { TelegramUser } from "./telegram-init-data";

const SESSION_LIFETIME = 7 * 24 * 60 * 60 * 1000;
export const MIN_PASSWORD_LENGTH = 10;
const MAX_PASSWORD_LENGTH = 200;

export type Admin = { id: number; login: string; name: string };

const publicColumns = { id: admins.id, login: admins.login, name: admins.name };

const hashToken = (token: string) =>
  createHash("sha256").update(token).digest("hex");

const normalizeLogin = (value: string) => value.trim().toLowerCase();

const credentials = z.object({
  login: z.string().max(100).transform(normalizeLogin),
  password: z.string().min(1).max(MAX_PASSWORD_LENGTH),
});

export type Session = { admin: Admin; token: string; expiresAt: Date };

/** The same answer for an unknown login, a wrong password and a disabled admin. */
export async function logIn(
  db: Db,
  input: unknown,
  { ip, throttle }: { ip: string; throttle: LoginThrottle },
  now = new Date(),
): Promise<
  Result<Session, InvalidInput | RateLimited | { code: "invalid_credentials" }>
> {
  const parsed = credentials.safeParse(input);
  if (!parsed.success) return fail(invalidInput(parsed.error));
  const { login, password } = parsed.data;

  const attempt = throttle.attempt(ip, login, now);
  if (attempt.blocked) return fail(attempt.blocked);

  // PostgreSQL refuses a NUL, and no login has one.
  const [found] = login.includes("\0")
    ? []
    : await db
        .select({ id: admins.id, passwordHash: admins.passwordHash })
        .from(admins)
        .where(eq(admins.login, login));
  const matches = await verifyPassword(
    password,
    found?.passwordHash ?? UNUSABLE_HASH,
  );
  if (!found || !matches) return fail({ code: "invalid_credentials" });

  const session = await db.transaction(async (tx) => {
    // Checking the password took a while. The lock and the repeated condition
    // keep a password reset in that time from leaving a session behind.
    const [current] = await tx
      .select(publicColumns)
      .from(admins)
      .where(
        and(
          eq(admins.id, found.id),
          eq(admins.passwordHash, found.passwordHash),
          eq(admins.isActive, true),
        ),
      )
      .for("share");
    return current ? openSession(tx, current, null, now) : null;
  });
  if (!session) return fail({ code: "invalid_credentials" });

  attempt.succeeded();
  return ok(session);
}

/** The caller holds a lock on the admin and has checked who is asking. */
async function openSession(
  tx: Db,
  admin: Admin,
  telegramId: number | null,
  now: Date,
): Promise<Session> {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(now.getTime() + SESSION_LIFETIME);
  await tx.delete(adminSessions).where(lte(adminSessions.expiresAt, now));
  await tx.insert(adminSessions).values({
    adminId: admin.id,
    tokenHash: hashToken(token),
    telegramId,
    expiresAt,
  });
  return { admin, token, expiresAt };
}

/** For an account that Telegram has vouched for, see `verifyInitData`. */
export async function logInWithTelegram(
  db: Db,
  user: TelegramUser,
  now = new Date(),
): Promise<Result<Session, { code: "not_an_admin" }>> {
  return db.transaction(async (tx) => {
    const [admin] = await tx
      .select(publicColumns)
      .from(admins)
      .where(and(eq(admins.telegramId, user.id), eq(admins.isActive, true)))
      .for("share");
    return admin
      ? ok(await openSession(tx, admin, user.id, now))
      : fail({ code: "not_an_admin" });
  });
}

/** Looks the admin up every time, so disabling one takes effect at once. */
export async function getSessionAdmin(
  db: Db,
  token: string,
  now = new Date(),
): Promise<Admin | null> {
  const [admin] = await db
    .select(publicColumns)
    .from(adminSessions)
    .innerJoin(admins, eq(admins.id, adminSessions.adminId))
    .where(
      and(
        eq(adminSessions.tokenHash, hashToken(token)),
        gt(adminSessions.expiresAt, now),
        eq(admins.isActive, true),
        // One from Telegram ends when the account is disconnected.
        or(
          isNull(adminSessions.telegramId),
          eq(adminSessions.telegramId, admins.telegramId),
        ),
      ),
    );
  return admin ?? null;
}

export async function logOut(db: Db, token: string): Promise<void> {
  await db
    .delete(adminSessions)
    .where(eq(adminSessions.tokenHash, hashToken(token)));
}

const adminInput = z.object({
  login: z
    .string()
    .transform(normalizeLogin)
    .pipe(z.string().regex(/^[a-z0-9._-]{3,32}$/)),
  name: singleLine(2, 60),
  password: z.string().min(MIN_PASSWORD_LENGTH).max(MAX_PASSWORD_LENGTH),
});

export type SavedAdmin = { login: string; created: boolean; isActive: boolean };

/**
 * Creates an admin. If the login is taken, sets its name and password instead
 * and shuts out whoever got in before: all sessions end and the Telegram
 * account is disconnected. A disabled admin stays disabled.
 */
export async function saveAdmin(
  db: Db,
  input: unknown,
): Promise<Result<SavedAdmin, InvalidInput>> {
  const parsed = adminInput.safeParse(input);
  if (!parsed.success) return fail(invalidInput(parsed.error));
  const { login, name, password } = parsed.data;
  const passwordHash = await hashPassword(password);

  return db.transaction(async (tx) => {
    const [created] = await tx
      .insert(admins)
      .values({ login, name, passwordHash })
      .onConflictDoNothing({ target: admins.login })
      .returning({ id: admins.id });
    if (created) return ok({ login, created: true, isActive: true });

    const [updated] = await tx
      .update(admins)
      .set({ name, passwordHash, telegramId: null, telegramUsername: null })
      .where(eq(admins.login, login))
      .returning({ id: admins.id, isActive: admins.isActive });
    if (!updated) throw new Error("The admin was not saved");
    await tx
      .delete(adminSessions)
      .where(eq(adminSessions.adminId, updated.id));
    await tx
      .delete(adminLinkCodes)
      .where(eq(adminLinkCodes.adminId, updated.id));
    return ok({ login, created: false, isActive: updated.isActive });
  });
}
