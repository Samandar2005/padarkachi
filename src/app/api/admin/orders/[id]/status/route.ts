import { getDb } from "@/db/client";
import { submitOrderStatus } from "@/server/admin-orders";
import { requireAdmin } from "@/server/admin-session";
import {
  errorResponse,
  idParam,
  json,
  readJson,
  route,
} from "@/server/http";
import { wakeSender } from "@/server/telegram";

const STATUS = {
  invalid_input: 400,
  invalid_cancel_reason: 400,
  order_not_found: 404,
  payment_required: 409,
  invalid_transition: 409,
} as const;

export const POST = route(
  async (
    request,
    { params }: RouteContext<"/api/admin/orders/[id]/status">,
  ) => {
    const admin = await requireAdmin();
    const orderId = await idParam(params, "order_not_found");
    const result = await submitOrderStatus(
      getDb(),
      { orderId, adminId: admin.id },
      await readJson(request),
    );
    if (result.ok) wakeSender();
    return result.ok
      ? json(result.value)
      : errorResponse(STATUS[result.error.code], result.error);
  },
);
