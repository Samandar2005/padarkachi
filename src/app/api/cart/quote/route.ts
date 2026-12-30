import { getDb } from "@/db/client";
import { quoteCart } from "@/server/cart";
import { errorResponse, json, readJson, route } from "@/server/http";

export const POST = route(async (request) => {
  const result = await quoteCart(getDb(), await readJson(request));
  return result.ok ? json(result.value) : errorResponse(400, result.error);
});
