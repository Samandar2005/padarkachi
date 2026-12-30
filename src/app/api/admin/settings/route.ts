import { getDb } from "@/db/client";
import { requireAdmin } from "@/server/admin-session";
import { errorResponse, json, readJson, route } from "@/server/http";
import { saveSettings } from "@/server/shop";

export const PUT = route(async (request) => {
  await requireAdmin();
  const result = await saveSettings(getDb(), await readJson(request));
  return result.ok ? json(result.value) : errorResponse(400, result.error);
});
