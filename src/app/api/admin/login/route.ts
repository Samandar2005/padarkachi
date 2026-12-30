import { getDb } from "@/db/client";
import { startAdminSession } from "@/server/admin-session";
import { logIn } from "@/server/auth";
import {
  clientIp,
  errorResponse,
  json,
  readJson,
  route,
} from "@/server/http";
import { LoginThrottle } from "@/server/login-throttle";

const throttle = new LoginThrottle();

const STATUS = {
  invalid_input: 400,
  invalid_credentials: 401,
  rate_limited: 429,
} as const;

export const POST = route(async (request) => {
  const result = await logIn(getDb(), await readJson(request), {
    ip: clientIp(request),
    throttle,
  });
  if (!result.ok) return errorResponse(STATUS[result.error.code], result.error);

  await startAdminSession(result.value);
  const { login, name } = result.value.admin;
  return json({ login, name });
});
