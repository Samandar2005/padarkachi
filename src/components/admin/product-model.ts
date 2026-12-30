import { messages } from "@/messages";
import type { AdminProduct, ProductInput } from "@/server/admin-types";

const text = messages.admin.product;

export const MAX_PHOTOS = 8;
export const MAX_VARIANTS = 20;

export type VariantForm = {
  key: string;
  id: number | null;
  label: string;
  price: string;
  oldPrice: string;
  stock: string;
  stockWas: number | null;
  isActive: boolean;
};

export type PhotoForm = {
  key: string;
  /** Null until the upload has answered. */
  path: string | null;
  preview: string;
  /** Kept for a retry. */
  file?: File;
  status: "uploading" | "done" | "failed";
  progress: number;
  error?: string;
};

export type ProductForm = {
  categoryId: string;
  name: string;
  description: string;
  isActive: boolean;
  isFeatured: boolean;
  inSetBuilder: boolean;
  variants: VariantForm[];
  photos: PhotoForm[];
};

/** Keyed by the dotted paths the API uses. */
export type Errors = Record<string, string>;

export function newVariant(key: string, label = ""): VariantForm {
  return {
    key,
    id: null,
    label,
    price: "",
    oldPrice: "",
    stock: "",
    stockWas: null,
    isActive: true,
  };
}

export function toForm(product: AdminProduct | null): ProductForm {
  if (!product) {
    return {
      categoryId: "",
      name: "",
      description: "",
      isActive: true,
      isFeatured: false,
      inSetBuilder: true,
      variants: [newVariant("first", text.defaultLabel)],
      photos: [],
    };
  }
  return {
    categoryId: String(product.categoryId),
    name: product.name,
    description: product.description,
    isActive: product.isActive,
    isFeatured: product.isFeatured,
    inSetBuilder: product.inSetBuilder,
    variants: product.variants.map((variant) => ({
      key: String(variant.id),
      id: variant.id,
      label: variant.label,
      price: String(variant.price),
      oldPrice: variant.oldPrice === null ? "" : String(variant.oldPrice),
      stock: String(variant.stock),
      stockWas: variant.stock,
      isActive: variant.isActive,
    })),
    photos: product.images.map(({ path }) => ({
      key: path,
      path,
      preview: path,
      status: "done",
      progress: 100,
    })),
  };
}

export function toInput(form: ProductForm): ProductInput {
  return {
    categoryId: Number(form.categoryId),
    name: form.name,
    description: form.description,
    isActive: form.isActive,
    isFeatured: form.isFeatured,
    inSetBuilder: form.inSetBuilder,
    variants: form.variants.map((variant) => ({
      id: variant.id,
      label: variant.label,
      price: Number(variant.price),
      oldPrice: variant.oldPrice === "" ? null : Number(variant.oldPrice),
      stock: Number(variant.stock),
      stockWas: variant.stockWas,
      isActive: variant.isActive,
    })),
    images: form.photos.flatMap(({ path }) => (path ? [{ path }] : [])),
  };
}

/** The message for a field the form or the API found wrong. */
export function fieldMessage(path: string): string {
  const [first = "", , name] = path.split(".");
  if (first === "variants" && name) {
    const messages: Record<string, string> = {
      label: text.labelWrong,
      price: text.priceWrong,
      oldPrice: text.oldPriceWrong,
      stock: text.stockWrong,
    };
    return messages[name] ?? text.variantsWrong;
  }
  const messages: Record<string, string> = {
    name: text.nameWrong,
    categoryId: text.categoryWrong,
    description: text.descriptionWrong,
    variants: text.variantsWrong,
    images: text.imagesWrong,
  };
  return messages[first] ?? text.variantsWrong;
}

export function validate(form: ProductForm): Errors {
  const wrong: string[] = [];
  const name = form.name.trim().length;
  if (name < 2 || name > 120) wrong.push("name");
  if (form.categoryId === "") wrong.push("categoryId");
  if (form.description.length > 3000) wrong.push("description");
  form.variants.forEach((variant, index) => {
    const label = variant.label.trim().length;
    const price = Number(variant.price);
    const stock = Number(variant.stock);
    if (label < 1 || label > 60) wrong.push(`variants.${index}.label`);
    if (price < 1 || price > 1_000_000_000) {
      wrong.push(`variants.${index}.price`);
    }
    const old = Number(variant.oldPrice);
    if (variant.oldPrice !== "" && (old <= price || old > 1_000_000_000)) {
      wrong.push(`variants.${index}.oldPrice`);
    }
    if (variant.stock === "" || stock > 100_000) {
      wrong.push(`variants.${index}.stock`);
    }
  });
  if (form.isActive && !form.variants.some(({ isActive }) => isActive)) {
    wrong.push("variants");
  }
  return Object.fromEntries(wrong.map((path) => [path, fieldMessage(path)]));
}
