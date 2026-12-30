import { createHash, randomBytes } from "node:crypto";
import { and, asc, eq, gt, isNotNull, or } from "drizzle-orm";
import type { Db } from "@/db/client";
import { adminLinkCodes, admins, adminSessions } from "@/db/schema";
import type { AdminTelegram } from "./admin-types";
import type { Admin } from "./auth";
import type { TelegramUser } from "./telegram-init-data";

// Which Telegram account belongs to which admin. Only the numeric id counts: a
// username can be given up and taken by somebody else.

const CODE_LIFETIME = 10 * 60 * 1000;

const hashCode = (code: string) =>
  createHash("sha256").update(code).digest("hex");

/** For the signed-in admin's own link. An older link stops working. */
export async function createLinkCode(
  db: Db,
  adminId: number,
  now = new Date(),
): Promise<string> {
  const code = randomBytes(24).toString("base64url");
  const values = {
    codeHash: hashCode(code),
    expiresAt: new Date(now.getTime() + CODE_LIFETIME),
  };
  await db
    .insert(adminLinkCodes)
    .values({ adminId, ...values })
    .onConflictDoUpdate({ target: adminLinkCodes.adminId, set: values });
  return code;
}

export type Connected = {
  admin: Admin;
  /** The account that this admin used before, if it was another one. */
  previous: number | null;
};

/**
 * Uses the code up. An account belongs to one admin at a time, so it leaves the
 * one it was connected to. Null for a code that is wrong, used or too old.
 */
export async function connectAdmin(
  db: Db,
  user: TelegramUser,
  code: string,
  now = new Date(),
): Promise<Connected | null> {
  return db.transaction(async (tx) => {
    // Of two attempts with one code only the first finds it.
    const [used] = await tx
      .delete(adminLinkCodes)
      .where(
        and(
          eq(adminLinkCodes.codeHash, hashCode(code)),
          gt(adminLinkCodes.expiresAt, now),
        ),
      )
      .returning({ adminId: adminLinkCodes.adminId });
    if (!used) return null;

    const rows = await tx
      .select()
      .from(admins)
      .where(or(eq(admins.id, used.adminId), eq(admins.telegramId, user.id)))
      .orderBy(asc(admins.id))
      .for("update");
    const admin = rows.find(({ id }) => id === used.adminId);
    if (!admin?.isActive) return null;
    for (const { id } of rows) {
      if (id !== admin.id) await forget(tx, id);
    }
    const { telegramId: previous } = admin;
    if (previous !== null && previous !== user.id) await forget(tx, admin.id);
    await tx
      .update(admins)
      .set({ telegramId: user.id, telegramUsername: user.username ?? null })
      .where(eq(admins.id, admin.id));
    return {
      admin: { id: admin.id, login: admin.login, name: admin.name },
      previous: previous === user.id ? null : previous,
    };
  });
}

/** Ends what the account could do, sessions opened inside Telegram included. */
async function forget(tx: Db, adminId: number) {
  await tx
    .update(admins)
    .set({ telegramId: null, telegramUsername: null })
    .where(eq(admins.id, adminId));
  await tx
    .delete(adminSessions)
    .where(
      and(
        eq(adminSessions.adminId, adminId),
        isNotNull(adminSessions.telegramId),
      ),
    );
}

/** Returns the account that was connected, if there was one. */
export async function disconnectAdmin(
  db: Db,
  adminId: number,
): Promise<number | null> {
  return db.transaction(async (tx) => {
    const [admin] = await tx
      .select({ telegramId: admins.telegramId })
      .from(admins)
      .where(eq(admins.id, adminId))
      .for("update");
    await forget(tx, adminId);
    await tx.delete(adminLinkCodes).where(eq(adminLinkCodes.adminId, adminId));
    return admin?.telegramId ?? null;
  });
}

/** Asked every time, so disconnecting and disabling take effect at once. */
export async function findConnectedAdmin(
  db: Db,
  telegramId: number,
): Promise<Admin | null> {
  const [admin] = await db
    .select({ id: admins.id, login: admins.login, name: admins.name })
    .from(admins)
    .where(and(eq(admins.telegramId, telegramId), eq(admins.isActive, true)));
  return admin ?? null;
}

/** The private chats of all connected admins. */
export async function listAdminChats(db: Db): Promise<number[]> {
  const rows = await db
    .select({ telegramId: admins.telegramId })
    .from(admins)
    .where(and(eq(admins.isActive, true), isNotNull(admins.telegramId)))
    .orderBy(asc(admins.id));
  return rows.flatMap(({ telegramId }) => telegramId ?? []);
}

/** For the settings page. */
export async function getAdminTelegram(
  db: Db,
  adminId: number,
): Promise<AdminTelegram> {
  const [admin] = await db
    .select({ id: admins.telegramId, username: admins.telegramUsername })
    .from(admins)
    .where(eq(admins.id, adminId));
  return {
    connected: admin?.id != null,
    username: admin?.username ?? null,
  };
}
