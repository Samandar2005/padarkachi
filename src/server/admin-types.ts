import type { WorkingHours } from "@/db/schema";
import type { OrderStatus } from "./orders";

// What the admin pages read and send. Only types, so client components may
// import this file. Unlike the public catalog, hidden things are included.

// Orders

export type AdminOrderRow = {
  id: number;
  orderNumber: number;
  status: OrderStatus;
  customerName: string;
  phone: string;
  pickupAt: Date;
  createdAt: Date;
  total: number;
  /** Pieces, not lines. */
  itemCount: number;
};

export type AdminOrderPage = {
  items: AdminOrderRow[];
  total: number;
  page: number;
  pageCount: number;
  /** Of all orders, whatever the filter is. */
  counts: Record<OrderStatus, number>;
};

export type AdminOrder = Omit<AdminOrderRow, "itemCount"> & {
  note: string | null;
  cardText: string | null;
  cancelReason: string | null;
  items: {
    productName: string;
    variantLabel: string;
    unitPrice: number;
    quantity: number;
    /** Null when the product has been deleted since. */
    productId: number | null;
  }[];
  /** Oldest first. `by` is null for the customer or the system. */
  history: { status: OrderStatus; at: Date; by: string | null }[];
  /** What the order can become now, in the order the buttons are shown. */
  nextStatuses: OrderStatus[];
};

/** `POST /api/admin/orders/[id]/status` */
export type OrderStatusInput =
  | { to: "confirmed" | "ready" | "picked_up" }
  | { to: "cancelled"; reason: string };

// Products

export type AdminProductRow = {
  id: number;
  name: string;
  categoryName: string;
  isActive: boolean;
  isGiftBox: boolean;
  /** Of the active variants; null when there is none, and the shop hides it. */
  minPrice: number | null;
  maxPrice: number | null;
  /** Sum over the active variants. */
  stock: number;
  image: { path: string } | null;
};

export type AdminProductPage = {
  items: AdminProductRow[];
  total: number;
  page: number;
  pageCount: number;
};

export type AdminVariant = {
  id: number;
  label: string;
  price: number;
  oldPrice: number | null;
  stock: number;
  isActive: boolean;
};

export type AdminProduct = {
  id: number;
  slug: string;
  categoryId: number;
  name: string;
  description: string;
  isActive: boolean;
  isFeatured: boolean;
  inSetBuilder: boolean;
  isGiftBox: boolean;
  variants: AdminVariant[];
  images: { path: string }[];
};

/**
 * `POST /api/admin/products` creates, `PUT /api/admin/products/[id]` replaces.
 * Both answer `{ id }`. The order of variants and images is the shown order.
 */
export type ProductInput = {
  categoryId: number;
  name: string;
  description: string;
  isActive: boolean;
  isFeatured: boolean;
  inSetBuilder: boolean;
  variants: VariantInput[];
  /** Paths that the upload answered with, or that the product already has. */
  images: { path: string }[];
};

export type VariantInput = {
  /** Null for a new variant. A saved one is never left out, only made inactive. */
  id: number | null;
  label: string;
  price: number;
  oldPrice: number | null;
  stock: number;
  /**
   * The stock the form was opened with; null for a new variant. An order can
   * take pieces while the form is open: an untouched stock is then left alone,
   * and an edited one is refused with `stock_changed`.
   */
  stockWas: number | null;
  isActive: boolean;
};

/** `POST /api/admin/images`, the file itself as the body. */
export type UploadedImage = { path: string };

// Categories

export type AdminCategory = {
  id: number;
  name: string;
  sortOrder: number;
  isActive: boolean;
  /** Hidden products count too. */
  productCount: number;
};

/**
 * `POST /api/admin/categories` creates (last in the list) and answers `{ id }`;
 * `PUT /api/admin/categories/[id]` changes.
 */
export type CategoryInput = { name: string; isActive: boolean };

/** `PUT /api/admin/categories/order`: every category id, first to last. */
export type CategoryOrderInput = { ids: number[] };

// Settings

/** `PUT /api/admin/settings` */
export type SettingsInput = {
  phone: string;
  /** Null for a day off. */
  workingHours: WorkingHours;
};
