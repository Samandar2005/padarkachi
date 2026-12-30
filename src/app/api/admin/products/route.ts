import { getDb } from "@/db/client";
import { MAX_PRODUCT_BYTES, saveProduct } from "@/server/admin-products";
import { requireAdmin } from "@/server/admin-session";
import { errorResponse, json, readJson, route } from "@/server/http";

export const POST = route(async (request) => {
  await requireAdmin();
  const body = await readJson(request, MAX_PRODUCT_BYTES);
  const result = await saveProduct(getDb(), null, body);
  if (result.ok) return json(result.value, 201);
  // Only a form that names saved variants can fail in another way.
  const status = result.error.code === "invalid_input" ? 400 : 409;
  return errorResponse(status, result.error);
});
