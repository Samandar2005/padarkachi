import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgSequence,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const id = () => integer("id").primaryKey().generatedAlwaysAsIdentity();

/** Whole so'm. Values stay far below Number.MAX_SAFE_INTEGER. */
const money = (name: string) => bigint(name, { mode: "number" });

const timestamptz = (name: string) => timestamp(name, { withTimezone: true });

const createdAt = () => timestamptz("created_at").notNull().defaultNow();

const updatedAt = () =>
  timestamptz("updated_at")
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

export const orderSource = pgEnum("order_source", ["web", "mini_app"]);

export const orderStatus = pgEnum("order_status", [
  "new",
  "confirmed",
  "ready",
  "picked_up",
  "cancelled",
]);

export const paymentProvider = pgEnum("payment_provider", [
  "in_store",
  "click",
  "payme",
]);

export const paymentStatus = pgEnum("payment_status", [
  "pending",
  "paid",
  "failed",
  "refunded",
]);

// Catalog

export const categories = pgTable("categories", {
  id: id(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  isActive: boolean("is_active").notNull().default(true),
});

export const products = pgTable(
  "products",
  {
    id: id(),
    slug: text("slug").notNull().unique(),
    categoryId: integer("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    isActive: boolean("is_active").notNull().default(true),
    isFeatured: boolean("is_featured").notNull().default(false),
    /** Offered in the set builder. Off for what already comes in its own box. */
    inSetBuilder: boolean("in_set_builder").notNull().default(true),
    /** The box of the set builder. Sold only as part of a set, never listed. */
    isGiftBox: boolean("is_gift_box").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("products_category_id_idx").on(t.categoryId),
    uniqueIndex("products_single_gift_box")
      .on(t.isGiftBox)
      .where(sql`${t.isGiftBox}`),
  ],
);

/** Price and stock live only here; a simple product has a single variant. */
export const productVariants = pgTable(
  "product_variants",
  {
    id: id(),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    price: money("price").notNull(),
    oldPrice: money("old_price"),
    stock: integer("stock").notNull().default(0),
    sortOrder: integer("sort_order").notNull().default(0),
    isActive: boolean("is_active").notNull().default(true),
  },
  (t) => [
    index("product_variants_product_id_idx").on(t.productId),
    check("product_variants_price_positive", sql`${t.price} > 0`),
    check(
      "product_variants_old_price_above_price",
      sql`${t.oldPrice} is null or ${t.oldPrice} > ${t.price}`,
    ),
    check("product_variants_stock_not_negative", sql`${t.stock} >= 0`),
  ],
);

export const productImages = pgTable(
  "product_images",
  {
    id: id(),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    path: text("path").notNull(),
    alt: text("alt").notNull().default(""),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [index("product_images_product_id_idx").on(t.productId)],
);

// Admins

export const admins = pgTable("admins", {
  id: id(),
  login: text("login").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  name: text("name").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: createdAt(),
});

export const adminSessions = pgTable(
  "admin_sessions",
  {
    id: id(),
    adminId: integer("admin_id")
      .notNull()
      .references(() => admins.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamptz("expires_at").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index("admin_sessions_admin_id_idx").on(t.adminId),
    index("admin_sessions_expires_at_idx").on(t.expiresAt),
  ],
);

// Customers and orders

export const customers = pgTable("customers", {
  id: id(),
  /** Telegram ids have at most 52 significant bits, so a JS number is safe. */
  telegramId: bigint("telegram_id", { mode: "number" }).unique(),
  telegramUsername: text("telegram_username"),
  name: text("name").notNull(),
  /** Telegram does not share the phone number until the customer types it. */
  phone: text("phone"),
  createdAt: createdAt(),
});

export const orderNumberSeq = pgSequence("order_number_seq", {
  startWith: 1001,
});

export const orders = pgTable(
  "orders",
  {
    id: id(),
    orderNumber: integer("order_number")
      .notNull()
      .unique()
      .default(sql`nextval('order_number_seq')`),
    /** Random (v4) uuid: the only key to the public order status page. */
    publicToken: uuid("public_token").notNull().unique().defaultRandom(),
    /** Chosen by the client once per checkout, so a repeated submit is found. */
    idempotencyKey: uuid("idempotency_key").notNull().unique(),
    /** Hash of the submitted content: the same key must mean the same order. */
    requestHash: text("request_hash").notNull(),
    customerId: integer("customer_id").references(() => customers.id, {
      onDelete: "set null",
    }),
    source: orderSource("source").notNull(),
    status: orderStatus("status").notNull().default("new"),
    customerName: text("customer_name").notNull(),
    phone: text("phone").notNull(),
    pickupAt: timestamptz("pickup_at").notNull(),
    note: text("note"),
    /** Greeting card message. */
    cardText: text("card_text"),
    total: money("total").notNull(),
    cancelReason: text("cancel_reason"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("orders_customer_id_idx").on(t.customerId),
    index("orders_status_created_at_idx").on(t.status, t.createdAt),
    index("orders_created_at_idx").on(t.createdAt),
    // Serves the limit on unconfirmed orders per phone.
    index("orders_new_phone_idx")
      .on(t.phone)
      .where(sql`${t.status} = 'new'`),
    check("orders_total_not_negative", sql`${t.total} >= 0`),
  ],
);

/**
 * Name, label and price are copied at order time, so an old order stays
 * readable after the product changes or disappears.
 */
export const orderItems = pgTable(
  "order_items",
  {
    id: id(),
    orderId: integer("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    variantId: integer("variant_id").references(() => productVariants.id, {
      onDelete: "set null",
    }),
    productName: text("product_name").notNull(),
    variantLabel: text("variant_label").notNull(),
    unitPrice: money("unit_price").notNull(),
    quantity: integer("quantity").notNull(),
  },
  (t) => [
    index("order_items_order_id_idx").on(t.orderId),
    index("order_items_variant_id_idx").on(t.variantId),
    check("order_items_unit_price_not_negative", sql`${t.unitPrice} >= 0`),
    check("order_items_quantity_positive", sql`${t.quantity} > 0`),
  ],
);

export const orderStatusHistory = pgTable(
  "order_status_history",
  {
    id: id(),
    orderId: integer("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    fromStatus: orderStatus("from_status"),
    toStatus: orderStatus("to_status").notNull(),
    /**
     * Null means the system or the customer made the change. Deleting an admin
     * with history is refused, because it would blur that: deactivate instead.
     */
    changedByAdminId: integer("changed_by_admin_id").references(
      () => admins.id,
      { onDelete: "restrict" },
    ),
    createdAt: createdAt(),
  },
  (t) => [index("order_status_history_order_id_idx").on(t.orderId)],
);

export const payments = pgTable(
  "payments",
  {
    id: id(),
    /** An order with payment records cannot be deleted. */
    orderId: integer("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "restrict" }),
    provider: paymentProvider("provider").notNull(),
    status: paymentStatus("status").notNull().default("pending"),
    amount: money("amount").notNull(),
    /** The provider's transaction id; null for in-store payments. */
    externalId: text("external_id"),
    paidAt: timestamptz("paid_at"),
    createdAt: createdAt(),
  },
  (t) => [
    index("payments_order_id_idx").on(t.orderId),
    unique("payments_provider_external_id_unique").on(t.provider, t.externalId),
    check("payments_amount_positive", sql`${t.amount} > 0`),
  ],
);

// Telegram

/**
 * Who gets the message follows from its kind: the customer of the order, or the
 * admin group.
 */
export const telegramMessageKind = pgEnum("telegram_message_kind", [
  "order_created",
  "order_confirmed",
  "order_ready",
  "order_cancelled",
  "admin_new_order",
]);

export const telegramMessageStatus = pgEnum("telegram_message_status", [
  "pending",
  "sent",
  /** Given up; `error` says why. */
  "failed",
  /** Not needed any more, for example after a newer status. */
  "skipped",
]);

/**
 * Messages to send. A row is written in the transaction of the change it tells
 * about. The text is made when it is sent, so no customer data is copied here.
 */
export const telegramMessages = pgTable(
  "telegram_messages",
  {
    id: id(),
    orderId: integer("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    kind: telegramMessageKind("kind").notNull(),
    status: telegramMessageStatus("status").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    /** While a sender works on the row, the time another one may take over. */
    nextAttemptAt: timestamptz("next_attempt_at").notNull().defaultNow(),
    /** A `TelegramFailure` of the last attempt. */
    error: text("error"),
    finishedAt: timestamptz("finished_at"),
    createdAt: createdAt(),
  },
  (t) => [
    // One recipient per kind, so this also means once per recipient.
    unique("telegram_messages_order_id_kind_unique").on(t.orderId, t.kind),
    index("telegram_messages_pending_idx")
      .on(t.nextAttemptAt)
      .where(sql`${t.status} = 'pending'`),
  ],
);

// Store settings

export type Weekday = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";

/** Local shop time as "HH:MM"; null means closed that day. */
export type WorkingHours = Record<
  Weekday,
  { open: string; close: string } | null
>;

/**
 * Exactly one row: the check allows only id 1, and the migration
 * `0001_store_settings_row` inserts that row and blocks deleting it.
 * Null means the owner has not filled the value in yet.
 */
export const storeSettings = pgTable(
  "store_settings",
  {
    id: integer("id").primaryKey().default(1),
    shopName: text("shop_name").notNull(),
    /** Not shown anywhere: the owner asked to keep it off the site. */
    address: text("address"),
    phone: text("phone"),
    workingHours: jsonb("working_hours").$type<WorkingHours>(),
    timezone: text("timezone").notNull().default("Asia/Tashkent"),
  },
  (t) => [check("store_settings_single_row", sql`${t.id} = 1`)],
);
