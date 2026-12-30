import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  like,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import {
  admins,
  orderItems,
  orders,
  orderStatus,
  orderStatusHistory,
  payments,
  productVariants,
} from "@/db/schema";
import type { AdminOrder, AdminOrderPage } from "./admin-types";
import {
  invalidPaths,
  isId,
  normalizePhone,
  type InvalidInput,
} from "./input";
import {
  changeOrderStatus,
  NEXT_STATUSES,
  type OrderStatus,
  type StatusChangeError,
} from "./orders";
import { receiptsByOrder } from "./receipts";
import { fail, type Result } from "./result";
import { anywhere, containsWords, pageNumber, searchWords } from "./search";

const PAGE_SIZE = 30;

/** Work to do, so what is wanted first comes first. */
const WAITING: OrderStatus[] = ["new", "confirmed", "on_the_way"];

/** An order number, a part of a phone number, or a part of a name. */
function orderMatches(search: string): SQL | undefined {
  const words = searchWords(search);
  if (words.length === 0) return undefined;

  const text = words.join(" ");
  const ways = [and(...containsWords(sql`${orders.customerName}`, search))];
  const number = /^[#№]?\s?(\d{1,9})$/.exec(text)?.[1];
  if (number) ways.push(eq(orders.orderNumber, Number(number)));
  // Numbers are stored as +998901234567, whatever way they are typed here.
  if (/^\+?[\d\s().-]+$/.test(text)) {
    const digits = normalizePhone(text) ?? text.replace(/\D/g, "");
    if (digits) ways.push(like(orders.phone, anywhere(digits)));
  }
  return or(...ways);
}

export async function listAdminOrders(
  db: Db,
  query: { status?: OrderStatus; search?: string; page?: number } = {},
): Promise<AdminOrderPage> {
  const { status } = query;
  const where = and(
    status && eq(orders.status, status),
    orderMatches(query.search ?? ""),
  );

  const counts = Object.fromEntries(
    orderStatus.enumValues.map((value) => [value, 0]),
  ) as Record<OrderStatus, number>;
  const countRows = await db
    .select({ status: orders.status, orders: count() })
    .from(orders)
    .groupBy(orders.status);
  for (const row of countRows) counts[row.status] = row.orders;

  const total = await db.$count(orders, where);
  const pageCount = Math.ceil(total / PAGE_SIZE);
  // The last order of the last page may just have moved to another status.
  const page = Math.min(pageNumber(query.page), Math.max(pageCount, 1));

  const rows = await db
    .select({
      id: orders.id,
      orderNumber: orders.orderNumber,
      status: orders.status,
      customerName: orders.customerName,
      phone: orders.phone,
      pickupAt: orders.pickupAt,
      createdAt: orders.createdAt,
      total: orders.total,
      payment: payments.status,
    })
    .from(orders)
    .innerJoin(payments, eq(payments.orderId, orders.id))
    .where(where)
    .orderBy(
      ...(status && WAITING.includes(status)
        ? [asc(orders.pickupAt), asc(orders.id)]
        : [desc(orders.createdAt), desc(orders.id)]),
    )
    .limit(PAGE_SIZE)
    .offset((page - 1) * PAGE_SIZE);

  const pieces = await piecesByOrder(
    db,
    rows.map((row) => row.id),
  );
  return {
    items: rows.map((row) => ({ ...row, itemCount: pieces.get(row.id) ?? 0 })),
    total,
    page,
    pageCount,
    counts,
  };
}

async function piecesByOrder(db: Db, orderIds: number[]) {
  if (orderIds.length === 0) return new Map<number, number>();
  const rows = await db
    .select({
      orderId: orderItems.orderId,
      pieces: sql<number>`sum(${orderItems.quantity})::int`,
    })
    .from(orderItems)
    .where(inArray(orderItems.orderId, orderIds))
    .groupBy(orderItems.orderId);
  return new Map(rows.map((row) => [row.orderId, row.pieces]));
}

export async function getAdminOrder(
  db: Db,
  id: number,
): Promise<AdminOrder | null> {
  if (!isId(id)) return null;
  const [row] = await db
    .select({
      id: orders.id,
      orderNumber: orders.orderNumber,
      status: orders.status,
      customerName: orders.customerName,
      phone: orders.phone,
      pickupAt: orders.pickupAt,
      createdAt: orders.createdAt,
      total: orders.total,
      note: orders.note,
      cardText: orders.cardText,
      cancelReason: orders.cancelReason,
      deliveryAddress: orders.deliveryAddress,
      lat: orders.deliveryLat,
      lng: orders.deliveryLng,
      deliveryPrice: orders.deliveryPrice,
      payment: payments.status,
    })
    .from(orders)
    .innerJoin(payments, eq(payments.orderId, orders.id))
    .where(eq(orders.id, id));
  if (!row) return null;
  const { lat, lng, ...order } = row;

  const items = await db
    .select({
      productName: orderItems.productName,
      variantLabel: orderItems.variantLabel,
      unitPrice: orderItems.unitPrice,
      quantity: orderItems.quantity,
      productId: productVariants.productId,
    })
    .from(orderItems)
    .leftJoin(productVariants, eq(productVariants.id, orderItems.variantId))
    .where(eq(orderItems.orderId, id))
    .orderBy(asc(orderItems.id));
  const history = await db
    .select({
      status: orderStatusHistory.toStatus,
      at: orderStatusHistory.createdAt,
      by: admins.name,
    })
    .from(orderStatusHistory)
    .leftJoin(admins, eq(admins.id, orderStatusHistory.changedByAdminId))
    .where(eq(orderStatusHistory.orderId, id))
    .orderBy(asc(orderStatusHistory.id));
  const sent = await receiptsByOrder(db, [id]);
  return {
    ...order,
    location: lat !== null && lng !== null ? { lat, lng } : null,
    items,
    receipts: sent.get(id) ?? [],
    history,
    nextStatuses: NEXT_STATUSES[order.status],
  };
}

const statusInput = z.discriminatedUnion("to", [
  z.object({ to: z.enum(["confirmed", "on_the_way", "delivered"]) }),
  // A missing reason is a bad reason, which `changeOrderStatus` refuses.
  z.object({ to: z.literal("cancelled"), reason: z.string().catch("") }),
]);

/** `changeOrderStatus` for a request body. */
export async function submitOrderStatus(
  db: Db,
  ids: { orderId: number; adminId: number },
  input: unknown,
): Promise<Result<{ status: OrderStatus }, StatusChangeError | InvalidInput>> {
  const parsed = statusInput.safeParse(input);
  if (!parsed.success) return fail(invalidPaths(parsed.error));
  return changeOrderStatus(db, { ...ids, ...parsed.data });
}
