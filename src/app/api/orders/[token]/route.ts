import { getDb } from "@/db/client";
import { HttpError, json, route } from "@/server/http";
import { getPublicOrder } from "@/server/orders";

export const GET = route(
  async (_request, { params }: RouteContext<"/api/orders/[token]">) => {
    const { token } = await params;
    const order = await getPublicOrder(getDb(), token);
    if (!order) throw new HttpError(404, "order_not_found");
    // Only the page needs the code, to make the link to the bot.
    return json({ ...order, orderCode: undefined });
  },
);
