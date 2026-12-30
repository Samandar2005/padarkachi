import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { sql } from "drizzle-orm";
import { afterAll, vi } from "vitest";
import type { ProductInput, VariantInput } from "@/server/admin-types";
import { getAdminProduct } from "@/server/admin-products";
import { getTestDatabaseUrl, type TestDb } from "./test-db";

/**
 * Sends uploads of this test file to a new directory and removes it at the end.
 * Call it at the top level, before anything reads the environment.
 */
export async function tempUploadDir(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "padarka-test-"));
  vi.stubEnv("UPLOAD_DIR", dir);
  // Reading the environment checks this one as well.
  vi.stubEnv("DATABASE_URL", getTestDatabaseUrl());
  afterAll(async () => {
    vi.unstubAllEnvs();
    await rm(dir, { recursive: true, force: true });
  });
  return dir;
}

export function variantInput(overrides: Partial<VariantInput> = {}) {
  return {
    id: null,
    label: "Standart",
    price: 100_000,
    oldPrice: null,
    stock: 5,
    stockWas: null,
    isActive: true,
    ...overrides,
  };
}

export function productInput(
  categoryId: number,
  overrides: Partial<ProductInput> = {},
): ProductInput {
  return {
    categoryId,
    name: "Qizil atirgul",
    description: "",
    isActive: true,
    isFeatured: false,
    inSetBuilder: true,
    variants: [variantInput()],
    images: [],
    ...overrides,
  };
}

/** What the edit form sends when it is opened now and nothing is touched. */
export async function formOf(db: TestDb, id: number): Promise<ProductInput> {
  const product = await getAdminProduct(db, id);
  if (!product) throw new Error("No such product");
  return {
    categoryId: product.categoryId,
    name: product.name,
    description: product.description,
    isActive: product.isActive,
    isFeatured: product.isFeatured,
    inSetBuilder: product.inSetBuilder,
    variants: product.variants.map((variant) => ({
      ...variant,
      stockWas: variant.stock,
    })),
    images: product.images,
  };
}

/** Resolves when some query in the test database waits for a lock. */
export async function untilBlocked(db: TestDb): Promise<void> {
  for (let attempt = 0; attempt < 200; attempt++) {
    const { rows } = await db.execute<{ waiting: number }>(sql`
      select count(*)::int as waiting from pg_stat_activity
      where datname = current_database() and wait_event_type = 'Lock'`);
    if (rows[0]?.waiting) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("Nothing waits for a lock");
}
