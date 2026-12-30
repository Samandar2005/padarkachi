import type { Launch } from "@/components/telegram/launch";
import { INIT_DATA_HEADER } from "@/lib/telegram";
import { messages } from "@/messages";
import { callApi, type ApiError } from "./api";

/** Starts a session with the data Telegram gave; null when it worked. */
export async function signInWithTelegram(
  launch: Launch,
): Promise<ApiError | null> {
  const answer = await callApi("POST", "/api/admin/telegram/login", undefined, {
    [INIT_DATA_HEADER]: launch.initData,
  });
  if (!answer.ok) return answer.error;
  // Some browsers drop the cookie in the frame of Telegram Web. Without this
  // check the panel and the login would send each other in circles.
  const me = await fetch("/api/admin/me", { cache: "no-store" }).catch(
    () => null,
  );
  return me?.status === 401
    ? {
        status: 401,
        code: "cookie_refused",
        message: messages.telegram.panel.noCookie,
      }
    : null;
}
