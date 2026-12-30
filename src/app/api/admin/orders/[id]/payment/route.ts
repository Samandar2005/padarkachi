import { getDb } from "@/db/client";
import { requireAdmin } from "@/server/admin-session";
import {
  errorResponse,
  idParam,
  json,
  readJson,
  route,
} from "@/server/http";
import { decidePayment } from "@/server/payments";
import { wakeSender } from "@/server/telegram";

const STATUS = {
  invalid_input: 400,
  invalid_reject_reason: 400,
  order_not_found: 404,
  payment_already_decided: 409,
  receipt_changed: 409,
} as const;

export const POST = route(
  async (
    request,
    { params }: RouteContext<"/api/admin/orders/[id]/payment">,
  ) => {
    const admin = await requireAdmin();
    const orderId = await idParam(params, "order_not_found");
    const result = await decidePayment(
      getDb(),
      { orderId, adminId: admin.id },
      await readJson(request),
    );
    if (!result.ok) {
      return errorResponse(STATUS[result.error.code], result.error);
    }
    wakeSender();
    return json(result.value);
  },
);
