import { getDb } from "@/db/client";
import { orderCategories } from "@/server/admin-categories";
import { requireAdmin } from "@/server/admin-session";
import { errorResponse, json, readJson, route } from "@/server/http";

const STATUS = { invalid_input: 400, categories_changed: 409 } as const;

export const PUT = route(async (request) => {
  await requireAdmin();
  const result = await orderCategories(getDb(), await readJson(request));
  return result.ok
    ? json(result.value)
    : errorResponse(STATUS[result.error.code], result.error);
});
