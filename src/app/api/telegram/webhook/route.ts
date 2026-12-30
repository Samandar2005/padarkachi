import { connection } from "next/server";
import { readBytes } from "@/server/http";
import { handleUpdate, isFromTelegram } from "@/server/telegram";
import { getTelegram } from "@/server/telegram-config";

/** A long text in Cyrillic takes six bytes a letter; real updates are smaller. */
const MAX_UPDATE_BYTES = 128 * 1024;

const answer = (status: number) => new Response(null, { status });

/**
 * What people write to the bot. Not wrapped in `route()`: Telegram sends no
 * `Origin`, it proves itself with the secret that `setWebhook` gave it.
 */
export async function POST(request: Request): Promise<Response> {
  await connection();
  const telegram = getTelegram();
  if (!telegram) return answer(404);
  if (!isFromTelegram(request, telegram)) return answer(401);

  // From here on always 200: anything else makes Telegram send the same update
  // again and again, and hold back the ones after it.
  let update: unknown;
  try {
    const body = await readBytes(
      request,
      MAX_UPDATE_BYTES,
      "payload_too_large",
    );
    update = JSON.parse(body.toString("utf8"));
  } catch {
    return answer(200);
  }
  void handleUpdate(telegram, update);
  return answer(200);
}
