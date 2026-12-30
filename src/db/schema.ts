import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgSequence,
  pgTable,
  primaryKey,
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
  "on_the_way",
  "delivered",
  "cancelled",
]);

export const paymentProvider = pgEnum("payment_provider", [
  /** Only orders from before the courier have these. */
  "in_store",
  "click",
  "payme",
  /** A transfer to the shop's card, checked by an admin. */
  "card_p2p",
]);

/** What each one means is told at `PaymentState` in `admin-types.ts`. */
export const paymentStatus = pgEnum("payment_status", [
  "pending",
  "waiting_approval",
  "paid",
  "refund_due",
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
  /** The admin's own account, connected with a one-time link. */
  telegramId: bigint("telegram_id", { mode: "number" }).unique(),
  /** Only shown. A username can pass on to somebody else. */
  telegramUsername: text("telegram_username"),
  createdAt: createdAt(),
});

/** At most one unused link per admin; a new one replaces it. */
export const adminLinkCodes = pgTable("admin_link_codes", {
  adminId: integer("admin_id")
    .primaryKey()
    .references(() => admins.id, { onDelete: "cascade" }),
  codeHash: text("code_hash").notNull().unique(),
  expiresAt: timestamptz("expires_at").notNull(),
});

export const adminSessions = pgTable(
  "admin_sessions",
  {
    id: id(),
    adminId: integer("admin_id")
      .notNull()
      .references(() => admins.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    /**
     * Set when it was opened inside Telegram: it then lasts only as long as the
     * admin stays connected to this account.
     */
    telegramId: bigint("telegram_id", { mode: "number" }),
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
  /** The bot's button for the location is on their screen, see the bot. */
  asksLocation: boolean("asks_location").notNull().default(false),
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
    /**
     * For `t.me/<bot>?start=pay_<code>`, where only `A-Za-z0-9_-` may be used.
     * As hard to guess as the token (122 random bits).
     */
    orderCode: text("order_code")
      .notNull()
      .unique()
      .default(sql`replace(gen_random_uuid()::text, '-', '')`),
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
    deliveryAddress: text("delivery_address").notNull(),
    /** Only for the shop: it never leaves for the public page or the log. */
    deliveryLat: doublePrecision("delivery_lat"),
    deliveryLng: doublePrecision("delivery_lng"),
    /** Counts the locations of this order, so that each one is sent once. */
    locationVersion: integer("location_version").notNull().default(0),
    /** Part of `total`. Null: agreed by phone and paid to the courier. */
    deliveryPrice: money("delivery_price"),
    /** When the customer wants the delivery. */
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
    // Serves the limit on unpaid orders per phone.
    index("orders_new_phone_idx")
      .on(t.phone)
      .where(sql`${t.status} = 'new'`),
    check("orders_total_not_negative", sql`${t.total} >= 0`),
    check("orders_delivery_price_not_negative", sql`${t.deliveryPrice} >= 0`),
    check(
      "orders_location_complete",
      sql`(${t.deliveryLat} is null) = (${t.deliveryLng} is null)`,
    ),
    check("orders_delivery_lat_range", sql`${t.deliveryLat} between -90 and 90`),
    check(
      "orders_delivery_lng_range",
      sql`${t.deliveryLng} between -180 and 180`,
    ),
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

/** Exactly one per order, made together with it. */
export const payments = pgTable(
  "payments",
  {
    id: id(),
    /** An order with payment records cannot be deleted. */
    orderId: integer("order_id")
      .notNull()
      .unique()
      .references(() => orders.id, { onDelete: "restrict" }),
    provider: paymentProvider("provider").notNull(),
    status: paymentStatus("status").notNull().default("pending"),
    amount: money("amount").notNull(),
    /** The provider's transaction id; null when there is no such thing. */
    externalId: text("external_id"),
    /**
     * While the payment is pending, its order is cancelled after this time.
     * Null: the customer cannot pay without the shop's help, so nobody hurries.
     */
    payBefore: timestamptz("pay_before"),
    paidAt: timestamptz("paid_at"),
    refundedAt: timestamptz("refunded_at"),
    refundedByAdminId: integer("refunded_by_admin_id").references(
      () => admins.id,
      { onDelete: "restrict" },
    ),
    createdAt: createdAt(),
  },
  (t) => [
    index("payments_status_idx").on(t.status),
    unique("payments_provider_external_id_unique").on(t.provider, t.externalId),
    check("payments_amount_positive", sql`${t.amount} > 0`),
  ],
);

export const receiptKind = pgEnum("receipt_kind", ["photo", "pdf"]);

export const receiptState = pgEnum("receipt_state", [
  "waiting",
  "approved",
  "rejected",
  /** The customer sent another one before anybody looked. */
  "replaced",
  /** The order was cancelled before anybody looked. */
  "order_cancelled",
]);

/** Proofs of payment. The files stay with Telegram, only their ids are here. */
export const receipts = pgTable(
  "receipts",
  {
    id: id(),
    orderId: integer("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "restrict" }),
    /** How it is shown. */
    kind: receiptKind("kind").notNull(),
    /** How it came: Telegram sends a file on only as what it was. */
    isDocument: boolean("is_document").notNull(),
    fileId: text("file_id").notNull(),
    /** The same for the same file, whoever sends it on. */
    fileUniqueId: text("file_unique_id").notNull(),
    fileSize: integer("file_size"),
    state: receiptState("state").notNull().default("waiting"),
    /** The customer reads it. */
    rejectReason: text("reject_reason"),
    decidedAt: timestamptz("decided_at"),
    decidedByAdminId: integer("decided_by_admin_id").references(
      () => admins.id,
      { onDelete: "restrict" },
    ),
    createdAt: createdAt(),
  },
  (t) => [
    index("receipts_order_id_idx").on(t.orderId),
    index("receipts_file_unique_id_idx").on(t.fileUniqueId),
    uniqueIndex("receipts_single_waiting")
      .on(t.orderId)
      .where(sql`${t.state} = 'waiting'`),
  ],
);

// Telegram

/** `admin_...` goes to an admin, the rest to the customer. */
export const telegramMessageKind = pgEnum("telegram_message_kind", [
  "order_created",
  "order_confirmed",
  "order_on_the_way",
  "order_delivered",
  "order_cancelled",
  "receipt_rejected",
  "admin_new_order",
  "admin_receipt",
  /** Paid: ready to be passed on to the shops. */
  "admin_paid",
  /** The pin on the map that goes with it. */
  "admin_location",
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
    /**
     * Whom an `admin_...` message goes to. Null only in rows from the time of
     * the admin group, which are not sent any more.
     */
    adminId: integer("admin_id").references(() => admins.id, {
      onDelete: "cascade",
    }),
    /** The receipt that the message is about, if it is about one. */
    receiptId: integer("receipt_id").references(() => receipts.id, {
      onDelete: "cascade",
    }),
    /** Which `orders.location_version` an `admin_location` is about. */
    locationVersion: integer("location_version"),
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
    // Nobody is told the same thing twice.
    unique("telegram_messages_once")
      .on(t.orderId, t.kind, t.receiptId, t.adminId, t.locationVersion)
      .nullsNotDistinct(),
    index("telegram_messages_pending_idx")
      .on(t.nextAttemptAt)
      .where(sql`${t.status} = 'pending'`),
  ],
);

/**
 * Every message in which a receipt can be decided on. As soon as it has been,
 * wherever that was, the buttons come off all of them. What is left to do
 * follows from the state of the receipt, so no copy can be forgotten.
 */
export const telegramReceiptCopies = pgTable(
  "telegram_receipt_copies",
  {
    chatId: bigint("chat_id", { mode: "number" }).notNull(),
    messageId: integer("message_id").notNull(),
    receiptId: integer("receipt_id")
      .notNull()
      .references(() => receipts.id, { onDelete: "cascade" }),
    /** The text belongs to the file. Otherwise it is a message of its own. */
    isCaption: boolean("is_caption").notNull(),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamptz("next_attempt_at").notNull().defaultNow(),
    /** The buttons are off, or could not be taken off. */
    finishedAt: timestamptz("finished_at"),
  },
  (t) => [
    primaryKey({ columns: [t.chatId, t.messageId] }),
    index("telegram_receipt_copies_open_idx")
      .on(t.receiptId)
      .where(sql`${t.finishedAt} is null`),
  ],
);

/**
 * Every message about a paid order, with the button for its next step. What it
 * shows is compared with the order, so a change made anywhere reaches them all.
 */
export const telegramOrderCopies = pgTable(
  "telegram_order_copies",
  {
    chatId: bigint("chat_id", { mode: "number" }).notNull(),
    messageId: integer("message_id").notNull(),
    orderId: integer("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    isCaption: boolean("is_caption").notNull(),
    /** Null when nobody knows, and it has to be written anew. */
    shownStatus: orderStatus("shown_status"),
    shownLocation: integer("shown_location"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamptz("next_attempt_at").notNull().defaultNow(),
    /** Nothing will change any more, or it could not be changed. */
    finishedAt: timestamptz("finished_at"),
  },
  (t) => [
    primaryKey({ columns: [t.chatId, t.messageId] }),
    index("telegram_order_copies_open_idx")
      .on(t.orderId)
      .where(sql`${t.finishedAt} is null`),
  ],
);

/** Questions for a reason of their own. The admin answers by replying. */
export const telegramReasonQuestions = pgTable(
  "telegram_reason_questions",
  {
    chatId: bigint("chat_id", { mode: "number" }).notNull(),
    messageId: integer("message_id").notNull(),
    receiptId: integer("receipt_id")
      .notNull()
      .references(() => receipts.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.chatId, t.messageId] })],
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
    /** 0 is free. Null: agreed by phone and paid to the courier. */
    deliveryPrice: money("delivery_price"),
    /** Customers pay to it: 16 digits. Null: the payment is agreed by phone. */
    cardNumber: text("card_number"),
    cardHolder: text("card_holder"),
    /** Which bot has which picture as its profile photo, see `telegram.ts`. */
    botPhoto: text("bot_photo"),
  },
  (t) => [
    check("store_settings_single_row", sql`${t.id} = 1`),
    check(
      "store_settings_delivery_price_not_negative",
      sql`${t.deliveryPrice} >= 0`,
    ),
    check(
      "store_settings_card_number_format",
      sql`${t.cardNumber} ~ '^[0-9]{16}$'`,
    ),
  ],
);
