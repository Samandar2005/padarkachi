import { getDb } from "@/db/client";
import { deleteCategory, saveCategory } from "@/server/admin-categories";
import { requireAdmin } from "@/server/admin-session";
import {
  errorResponse,
  idParam,
  json,
  readJson,
  route,
} from "@/server/http";

const STATUS = {
  invalid_input: 400,
  category_not_found: 404,
  category_not_empty: 409,
} as const;

type Context = RouteContext<"/api/admin/categories/[id]">;

export const PUT = route(async (request, { params }: Context) => {
  await requireAdmin();
  const id = await idParam(params, "category_not_found");
  const result = await saveCategory(getDb(), id, await readJson(request));
  return result.ok
    ? json(result.value)
    : errorResponse(STATUS[result.error.code], result.error);
});

export const DELETE = route(async (_request, { params }: Context) => {
  await requireAdmin();
  const id = await idParam(params, "category_not_found");
  const result = await deleteCategory(getDb(), id);
  return result.ok
    ? json(result.value)
    : errorResponse(STATUS[result.error.code], result.error);
});
