import { getDb } from "@/db/client";
import { saveCategory } from "@/server/admin-categories";
import { requireAdmin } from "@/server/admin-session";
import { errorResponse, json, readJson, route } from "@/server/http";

export const POST = route(async (request) => {
  await requireAdmin();
  const result = await saveCategory(getDb(), null, await readJson(request));
  return result.ok
    ? json(result.value, 201)
    : errorResponse(400, result.error);
});
