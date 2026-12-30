import { getDb } from "@/db/client";
import { errorResponse, json, route } from "@/server/http";
import { readTelegramUser } from "@/server/telegram";
import { getOrderDefaults } from "@/server/telegram-customers";

/** The Mini App customer's own name and phone, to fill in the order form. */
export const GET = route(async (request) => {
  const user = readTelegramUser(request);
  if (!user.ok || !user.value) {
    return errorResponse(401, { code: "telegram_login_failed" });
  }
  return json(await getOrderDefaults(getDb(), user.value));
});
