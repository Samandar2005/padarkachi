import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { getEnv } from "@/env";
import { getSessionAdmin, logOut, type Admin, type Session } from "./auth";
import { HttpError } from "./http";

// Connects admin sessions with the browser cookie, for pages and routes alike.

/** Who opened the session: the password form, or Telegram. */
type Entrance = "browser" | "telegram";

const COOKIES: Record<Entrance, string> = {
  browser: "padarka_admin",
  telegram: "padarka_admin_telegram",
};

const cookieOptions = (entrance: Entrance) =>
  entrance === "browser"
    ? ({
        httpOnly: true,
        sameSite: "lax",
        secure: getEnv().NODE_ENV === "production",
        path: "/",
      } as const)
    : // Telegram Web shows the panel in a frame, where a lax cookie is not sent.
      // Partitioned: it exists only there, and not in frames of other sites.
      // Writing is guarded by the check of the origin in `route()`.
      ({
        httpOnly: true,
        sameSite: "none",
        secure: true,
        partitioned: true,
        path: "/",
      } as const);

export async function startAdminSession(
  session: Session,
  entrance: Entrance = "browser",
): Promise<void> {
  (await cookies()).set(COOKIES[entrance], session.token, {
    ...cookieOptions(entrance),
    expires: session.expiresAt,
  });
}

export async function endAdminSession(): Promise<void> {
  const jar = await cookies();
  for (const entrance of ["browser", "telegram"] as const) {
    const token = jar.get(COOKIES[entrance])?.value;
    if (token) await logOut(getDb(), token);
    jar.set(COOKIES[entrance], "", { ...cookieOptions(entrance), maxAge: 0 });
  }
}

/**
 * Returns the signed-in admin or does not return at all. Call it first in every
 * admin page and route: a page passes the login page to send the visitor to, a
 * route inside `route()` passes nothing and answers 401.
 */
export async function requireAdmin(loginPath?: string): Promise<Admin> {
  const jar = await cookies();
  for (const name of Object.values(COOKIES)) {
    const token = jar.get(name)?.value;
    const admin = token ? await getSessionAdmin(getDb(), token) : null;
    if (admin) return admin;
  }
  if (loginPath !== undefined) redirect(loginPath);
  throw new HttpError(401, "unauthorized");
}
