import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { getEnv } from "@/env";
import { getSessionAdmin, logOut, type Admin, type Session } from "./auth";
import { HttpError } from "./http";

// Connects admin sessions with the browser cookie, for pages and routes alike.

const COOKIE = "padarka_admin";

const cookieOptions = () =>
  ({
    httpOnly: true,
    sameSite: "lax",
    secure: getEnv().NODE_ENV === "production",
    path: "/",
  }) as const;

export async function startAdminSession(session: Session): Promise<void> {
  (await cookies()).set(COOKIE, session.token, {
    ...cookieOptions(),
    expires: session.expiresAt,
  });
}

export async function endAdminSession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await logOut(getDb(), token);
  jar.set(COOKIE, "", { ...cookieOptions(), maxAge: 0 });
}

/**
 * Returns the signed-in admin or does not return at all. Call it first in every
 * admin page and route: a page passes the login page to send the visitor to, a
 * route inside `route()` passes nothing and answers 401.
 */
export async function requireAdmin(loginPath?: string): Promise<Admin> {
  const token = (await cookies()).get(COOKIE)?.value;
  const admin = token ? await getSessionAdmin(getDb(), token) : null;
  if (admin) return admin;
  if (loginPath !== undefined) redirect(loginPath);
  throw new HttpError(401, "unauthorized");
}
