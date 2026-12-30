import { getDb } from "@/db/client";
import {
  clientIp,
  errorResponse,
  json,
  readJson,
  route,
} from "@/server/http";
import { createOrder, type CreateOrderError } from "@/server/orders";
import { WindowCounter } from "@/server/rate-limit";
import { readTelegramUser, wakeSender } from "@/server/telegram";
import { saveCustomer } from "@/server/telegram-customers";

// Generous, because many mobile customers share one address.
const WINDOW = 10 * 60 * 1000;
const MAX_SUBMITS_PER_IP = 10;
const submits = new WindowCounter(WINDOW);

const STATUS: Record<CreateOrderError["code"], number> = {
  invalid_input: 400,
  pickup_too_soon: 422,
  pickup_too_late: 422,
  shop_closed: 422,
  items_unavailable: 409,
  total_changed: 409,
  idempotency_key_reused: 409,
  too_many_new_orders: 409,
};

export const POST = route(async (request) => {
  const body = await readJson(request);

  const ip = clientIp(request);
  const now = Date.now();
  if (submits.add(ip, now) > MAX_SUBMITS_PER_IP) {
    return errorResponse(429, {
      code: "rate_limited",
      retryAfterSeconds: submits.retryAfterSeconds(ip, now),
    });
  }

  const user = readTelegramUser(request);
  if (!user.ok) return errorResponse(401, user.error);
  const result = await createOrder(
    getDb(),
    body,
    user.value
      ? {
          source: "mini_app",
          customerId: await saveCustomer(getDb(), user.value),
        }
      : { source: "web", customerId: null },
  );
  if (!result.ok) return errorResponse(STATUS[result.error.code], result.error);
  wakeSender();
  const { repeated, ...order } = result.value;
  return json(order, repeated ? 200 : 201);
});
