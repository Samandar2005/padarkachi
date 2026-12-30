import { getDb } from "@/db/client";
import { requireAdmin } from "@/server/admin-session";
import { createLinkCode, disconnectAdmin } from "@/server/admin-telegram";
import { errorResponse, json, route } from "@/server/http";
import { adminLink, botLink, takeAdminMenuAway } from "@/server/telegram";

/** A link that connects the Telegram account of the signed-in admin. */
export const POST = route(async () => {
  const admin = await requireAdmin();
  const url = botLink() && adminLink(await createLinkCode(getDb(), admin.id));
  return url ? json({ url }) : errorResponse(409, { code: "telegram_off" });
});

/** Works without the bot too: the access has to end in any case. */
export const DELETE = route(async () => {
  const admin = await requireAdmin();
  const chatId = await disconnectAdmin(getDb(), admin.id);
  if (chatId !== null) takeAdminMenuAway(chatId);
  return json({ status: "ok" });
});
