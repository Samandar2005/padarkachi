import { getDb } from "@/db/client";
import { startAdminSession } from "@/server/admin-session";
import { logInWithTelegram } from "@/server/auth";
import { clientIp, errorResponse, json, route } from "@/server/http";
import { WindowCounter } from "@/server/rate-limit";
import { readTelegramAdmin, takeAdminMenuAway } from "@/server/telegram";

const MAX_ATTEMPTS = 20;
const attempts = new WindowCounter(15 * 60 * 1000);

/** The panel inside Telegram. The proof is the signed data in the header. */
export const POST = route(async (request) => {
  const ip = clientIp(request);
  const now = Date.now();
  if (attempts.add(ip, now) > MAX_ATTEMPTS) {
    return errorResponse(429, {
      code: "rate_limited",
      retryAfterSeconds: attempts.retryAfterSeconds(ip, now),
    });
  }

  const user = readTelegramAdmin(request);
  if (!user.ok) return errorResponse(401, user.error);
  const result = await logInWithTelegram(getDb(), user.value);
  if (!result.ok) {
    // The button of the panel is still there from when they were an admin.
    takeAdminMenuAway(user.value.id);
    return errorResponse(403, result.error);
  }
  attempts.undo(ip);
  await startAdminSession(result.value, "telegram");
  return json({ name: result.value.admin.name });
});
