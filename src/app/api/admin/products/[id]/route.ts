import { getDb } from "@/db/client";
import {
  deleteProduct,
  MAX_PRODUCT_BYTES,
  saveProduct,
} from "@/server/admin-products";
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
  product_not_found: 404,
  product_changed: 409,
  stock_changed: 409,
  product_has_orders: 409,
  gift_box_required: 409,
} as const;

type Context = RouteContext<"/api/admin/products/[id]">;

export const PUT = route(async (request, { params }: Context) => {
  await requireAdmin();
  const id = await idParam(params, "product_not_found");
  const body = await readJson(request, MAX_PRODUCT_BYTES);
  const result = await saveProduct(getDb(), id, body);
  return result.ok
    ? json(result.value)
    : errorResponse(STATUS[result.error.code], result.error);
});

export const DELETE = route(async (_request, { params }: Context) => {
  await requireAdmin();
  const id = await idParam(params, "product_not_found");
  const result = await deleteProduct(getDb(), id);
  return result.ok
    ? json(result.value)
    : errorResponse(STATUS[result.error.code], result.error);
});
