import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterAll, describe, expect, it, vi } from "vitest";
import { getOrderProducts } from "@/server/telegram-texts";
import * as schema from "@/db/schema";
import { addProduct, only, orderInput, placeOrder } from "./fixtures";
import { getTestDatabaseUrl, withRollback } from "./test-db";

// The pictures under which paid orders are sent.

const uploads = await mkdtemp(path.join(tmpdir(), "padarka-collage-"));
vi.stubEnv("DATABASE_URL", getTestDatabaseUrl());
vi.stubEnv("UPLOAD_DIR", uploads);
const { makeCollage } = await import("@/server/telegram-collage");
const { storeImage } = await import("@/server/images");
afterAll(async () => {
  vi.unstubAllEnvs();
  await rm(uploads, { recursive: true, force: true });
});

const product = (image: string | null, quantity = 1, name = "Gul") => ({
  name,
  image,
  quantity,
});

/** The colour at a place that is given in parts of the whole. */
async function colorAt(picture: Buffer | null, x: number, y: number) {
  if (!picture) throw new Error("No picture");
  const { data, info } = await sharp(picture)
    .raw()
    .toBuffer({ resolveWithObject: true });
  const at =
    (Math.floor(y * info.height) * info.width + Math.floor(x * info.width)) *
    info.channels;
  return [...data.subarray(at, at + 3)];
}
const near = (color: number[], wanted: number[]) =>
  color.every((value, i) => Math.abs(value - (wanted[i] ?? 0)) < 12);

async function upload(background: object) {
  const data = await sharp({
    create: { width: 300, height: 400, channels: 4, background: background as never },
  })
    .png()
    .toBuffer();
  const stored = await storeImage(data);
  if (!stored.ok) throw new Error(stored.error.code);
  return stored.value.path;
}

describe("the picture of an order", () => {
  it("shows uploaded photos and puts transparent ones on a background", async () => {
    const red = await makeCollage([product(await upload({ r: 200, g: 0, b: 0, alpha: 1 }))]);
    expect(near(await colorAt(red, 0.5, 0.5), [200, 0, 0])).toBe(true);
    const clear = await makeCollage([product(await upload({ r: 0, g: 0, b: 0, alpha: 0 }))]);
    expect(near(await colorAt(clear, 0.5, 0.5), [0xf8, 0xf3, 0xf1])).toBe(true);
    const { format, width = 0, height = 0 } = await sharp(clear ?? undefined).metadata();
    expect(format).toBe("jpeg");
    expect([width, height]).toEqual([1040, 1040]);
  });

  it.each([1, 2, 4, 5, 9, 20])("holds %i products", async (count) => {
    const picture = await makeCollage(
      Array.from({ length: count }, () => product("/logo.webp", 20)),
    );
    const { width = 0, height = 0 } = await sharp(picture ?? undefined).metadata();
    expect(Math.max(width, height)).toBeLessThanOrEqual(1280);
    expect(picture?.length).toBeLessThan(1024 * 1024);
  });

  it("does without a photo that is missing or leads elsewhere", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    for (const image of [
      null,
      "/namuna/yoq.webp",
      `/rasm/${"0".repeat(32)}.webp`,
      "/../package.json",
      "/rasm/../../.env",
      "https://evil.example/x.png",
    ]) {
      const picture = await makeCollage([product(image, 1, "Гул 🌸")]);
      // The neutral tile.
      expect(near(await colorAt(picture, 0.2, 0.2), [0x3a, 0x30, 0x49])).toBe(true);
    }
    log.mockRestore();
    expect(await makeCollage([])).toBeNull();
  });

  it("marks how many there are, and writes the name on a neutral tile", async () => {
    const plain = await makeCollage([product(null, 1, "🌸")]);
    expect(await makeCollage([product(null, 1, "Qo‘l kremi")])).not.toEqual(plain);
    expect(await makeCollage([product(null, 2, "🌸")])).not.toEqual(plain);
  });

  it("counts a product once, with the first of its photos", () =>
    withRollback(async (db) => {
      const { product: row, variants } = await addProduct(db, {
        name: "Qo'l kremi",
        variants: [{ label: "Kichik" }, { label: "Katta" }],
      });
      await db.insert(schema.productImages).values([
        { productId: row.id, path: "/b.webp", sortOrder: 1 },
        { productId: row.id, path: "/a.webp", sortOrder: 0 },
      ]);
      const bare = await addProduct(db);
      const { id } = await placeOrder(
        db,
        orderInput(only(bare.variants).id, {
          items: [...variants, ...bare.variants].map((variant) => ({
            variantId: variant.id,
            quantity: 2,
          })),
          total: 600_000,
        }),
      );
      expect(await getOrderProducts(db, id)).toEqual([
        { name: "Qo‘l kremi", image: "/a.webp", quantity: 4 },
        { name: "Test gul", image: null, quantity: 2 },
      ]);
    }));
});
