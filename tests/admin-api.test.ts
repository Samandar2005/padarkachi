import { randomBytes } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import { isPhoto } from "@/lib/photo";
import { logIn, saveAdmin } from "@/server/auth";
import { LoginThrottle } from "@/server/login-throttle";
import { getShopInfo } from "@/server/shop";
import { productInput, tempUploadDir, variantInput } from "./admin-fixtures";
import {
  addAdmin,
  addProduct,
  addVariant,
  approve,
  only,
  orderInput,
  placeOrder,
  stockOf,
} from "./fixtures";
import { withCommits, type TestDb } from "./test-db";

// The real route handlers, as in api.test.ts.

const jar = vi.hoisted(() => ({ cookies: new Map<string, { value: string }>() }));

vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => jar.cookies.get(name) }),
}));

const uploadDir = await tempUploadDir();

const orderStatus = await import("@/app/api/admin/orders/[id]/status/route");
const payment = await import("@/app/api/admin/orders/[id]/payment/route");
const receiptFile = await import("@/app/api/admin/receipts/[id]/file/route");
const telegramLink = await import("@/app/api/admin/telegram/link/route");
const products = await import("@/app/api/admin/products/route");
const product = await import("@/app/api/admin/products/[id]/route");
const images = await import("@/app/api/admin/images/route");
const categories = await import("@/app/api/admin/categories/route");
const category = await import("@/app/api/admin/categories/[id]/route");
const categoryOrder = await import("@/app/api/admin/categories/order/route");
const settings = await import("@/app/api/admin/settings/route");
const photo = await import("@/app/rasm/[name]/route");

type Handler = (
  request: Request,
  context: { params: Promise<never> },
) => Promise<Response>;

const ROUTES: [string, string, Handler][] = [
  ["order status", "POST", orderStatus.POST as Handler],
  ["payment", "POST", payment.POST as Handler],
  ["Telegram link", "POST", telegramLink.POST as Handler],
  ["Telegram link", "DELETE", telegramLink.DELETE as Handler],
  ["new product", "POST", products.POST as Handler],
  ["product", "PUT", product.PUT as Handler],
  ["product", "DELETE", product.DELETE as Handler],
  ["image", "POST", images.POST as Handler],
  ["new category", "POST", categories.POST as Handler],
  ["category", "PUT", category.PUT as Handler],
  ["category", "DELETE", category.DELETE as Handler],
  ["category order", "PUT", categoryOrder.PUT as Handler],
  ["settings", "PUT", settings.PUT as Handler],
];

beforeEach(() => jar.cookies.clear());
afterAll(() => getDb().$client.end());

const HEADERS = {
  host: "shop.test",
  origin: "https://shop.test",
  "content-type": "application/json",
};

async function call(
  handler: Handler,
  method: string,
  {
    id = "1",
    body,
    headers = {},
  }: { id?: string | number; body?: unknown; headers?: object } = {},
) {
  const raw = body instanceof Uint8Array || body instanceof ReadableStream;
  const request = new Request("https://shop.test/api", {
    method,
    headers: { ...HEADERS, ...headers },
    body: body === undefined ? null : raw ? body : JSON.stringify(body),
    duplex: "half",
  } as RequestInit);
  const params = Promise.resolve({ id: String(id) } as never);
  const response = await handler(request, { params });
  expect(response.headers.get("cache-control")).toBe("no-store");
  return { code: response.status, body: await response.json() };
}

async function signIn(db: TestDb) {
  const credentials = {
    login: "egasi",
    password: randomBytes(12).toString("base64url"),
  };
  await saveAdmin(db, { ...credentials, name: "Egasi" });
  const session = await logIn(db, credentials, {
    ip: "test",
    throttle: new LoginThrottle(),
  });
  if (!session.ok) throw new Error("Not signed in");
  jar.cookies.set("padarka_admin", { value: session.value.token });
}

const error = (code: string, details = {}) => ({
  error: { code, message: expect.any(String), ...details },
});

/** A body that counts how much of it is read, and never ends. */
function endlessBody(chunkSize: number) {
  const read = { chunks: 0 };
  const body = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        read.chunks++;
        controller.enqueue(new Uint8Array(chunkSize));
      },
    },
    { highWaterMark: 0 },
  );
  return { body, read };
}

describe("every admin route", () => {
  it.each(ROUTES)("%s %s answers 401 to a stranger, reading nothing", (
    _name,
    method,
    handler,
  ) =>
    withCommits(async () => {
      for (const id of ["1", "abc"]) {
        const { body, read } = endlessBody(1024);
        expect(
          await call(handler, method, {
            id,
            body: method === "DELETE" ? undefined : body,
          }),
        ).toEqual({ code: 401, body: error("unauthorized") });
        expect(read.chunks).toBe(0);
      }
      jar.cookies.set("padarka_admin", { value: "made-up" });
      expect((await call(handler, method)).code).toBe(401);
    }),
  );

  it.each(ROUTES)("%s %s refuses another site", (_name, method, handler) =>
    withCommits(async (db) => {
      await signIn(db);
      for (const origin of ["https://evil.test", "null", ""]) {
        expect(await call(handler, method, { headers: { origin } })).toEqual({
          code: 403,
          body: error("forbidden_origin"),
        });
      }
    }),
  );

  it("receipts answer 401 to a stranger", () =>
    withCommits(async () => {
      const show = () =>
        receiptFile.GET(new Request("https://shop.test/api"), {
          params: Promise.resolve({ id: "1" }),
        });
      expect((await show()).status).toBe(401);
      jar.cookies.set("padarka_admin_telegram", { value: "made-up" });
      expect((await show()).status).toBe(401);
    }));

  it("answers 404 to an id that cannot be one", () =>
    withCommits(async (db) => {
      await signIn(db);
      const expected: [Handler, string, string][] = [
        [orderStatus.POST as Handler, "POST", "order_not_found"],
        [payment.POST as Handler, "POST", "order_not_found"],
        [receiptFile.GET as Handler, "GET", "receipt_not_found"],
        [product.PUT as Handler, "PUT", "product_not_found"],
        [product.DELETE as Handler, "DELETE", "product_not_found"],
        [category.PUT as Handler, "PUT", "category_not_found"],
        [category.DELETE as Handler, "DELETE", "category_not_found"],
      ];
      const ids = ["abc", "", "0", "-1", "1.5", "1e3", " 1", "01", "2147483648",
        "99999999999999999999", "1\u0000"];
      for (const [handler, method, code] of expected) {
        for (const id of ids) {
          expect(await call(handler, method, { id })).toEqual({
            code: 404,
            body: error(code),
          });
        }
      }
    }));
});

describe("admin API", () => {
  it("adds, changes and deletes a product", () =>
    withCommits(async (db) => {
      await signIn(db);
      const { category: place } = await addProduct(db);
      const input = productInput(place.id);
      const created = await call(products.POST as Handler, "POST", {
        body: input,
      });
      expect(created).toEqual({ code: 201, body: { id: expect.any(Number) } });
      const { id } = created.body;

      expect(
        await call(products.POST as Handler, "POST", {
          body: { ...input, variants: [variantInput({ price: 0 })] },
        }),
      ).toEqual({
        code: 400,
        body: error("invalid_input", { fields: ["variants.0.price"] }),
      });
      expect(
        await call(product.PUT as Handler, "PUT", { id, body: input }),
      ).toEqual({ code: 409, body: error("product_changed") });
      expect(await call(product.DELETE as Handler, "DELETE", { id })).toEqual({
        code: 200,
        body: { id },
      });
      expect(
        await call(product.PUT as Handler, "PUT", { id, body: input }),
      ).toEqual({ code: 404, body: error("product_not_found") });
    }));

  it("tells the new stock when it has changed", () =>
    withCommits(async (db) => {
      await signIn(db);
      const { category: place, product: row, variants } = await addProduct(db);
      const { id } = only(variants);
      expect(
        await call(product.PUT as Handler, "PUT", {
          id: row.id,
          body: productInput(place.id, {
            variants: [variantInput({ id, stock: 9, stockWas: 7 })],
          }),
        }),
      ).toEqual({
        code: 409,
        body: error("stock_changed", { variants: [{ id, stock: 5 }] }),
      });
    }));

  it("takes the largest form the limits allow", () =>
    withCommits(async (db) => {
      await signIn(db);
      const { category: place } = await addProduct(db);
      const body = productInput(place.id, {
        name: "ў".repeat(120),
        description: "ў".repeat(3000),
        variants: Array.from({ length: 20 }, () =>
          variantInput({ label: "ў".repeat(60), oldPrice: 999_999_999 }),
        ),
      });
      expect((await call(products.POST as Handler, "POST", { body })).code).toBe(
        201,
      );
      expect(
        await call(products.POST as Handler, "POST", {
          body: { ...body, description: "x".repeat(70_000) },
        }),
      ).toEqual({ code: 413, body: error("payload_too_large") });
    }));

  it("moves an order on", () =>
    withCommits(async (db) => {
      await signIn(db);
      const variant = await addVariant(db);
      const { id } = await placeOrder(db, orderInput(variant.id));
      const send = (body: unknown) =>
        call(orderStatus.POST as Handler, "POST", { id, body });
      expect(await send({ to: "confirmed" })).toEqual({
        code: 409,
        body: error("payment_required"),
      });
      expect(await send({ to: "delivered" })).toEqual({
        code: 409,
        body: error("invalid_transition", { from: "new" }),
      });
      await approve(db, id, (await addAdmin(db)).id);
      expect(await send({ to: "on_the_way" })).toEqual({
        code: 200,
        body: { status: "on_the_way" },
      });
      expect(await send({ to: "cancelled" })).toEqual({
        code: 400,
        body: error("invalid_cancel_reason"),
      });
      expect((await send({ to: "cancelled", reason: "Sabab" })).code).toBe(200);
      expect(await stockOf(db, variant.id)).toBe(5);
    }));

  it("manages categories and settings", () =>
    withCommits(async (db) => {
      await signIn(db);
      const body = { name: "Gullar", isActive: true };
      const created = await call(categories.POST as Handler, "POST", { body });
      expect(created.code).toBe(201);
      const { id } = created.body;
      expect(
        await call(category.PUT as Handler, "PUT", {
          id,
          body: { ...body, name: "Guldasta" },
        }),
      ).toEqual({ code: 200, body: { id } });
      expect(
        await call(categoryOrder.PUT as Handler, "PUT", { body: { ids: [id] } }),
      ).toEqual({ code: 200, body: { status: "ok" } });
      expect(
        await call(categoryOrder.PUT as Handler, "PUT", { body: { ids: [] } }),
      ).toEqual({ code: 409, body: error("categories_changed") });
      const { category: full } = await addProduct(db);
      expect(
        await call(category.DELETE as Handler, "DELETE", { id: full.id }),
      ).toEqual({ code: 409, body: error("category_not_empty") });
      expect((await call(category.DELETE as Handler, "DELETE", { id })).code)
        .toBe(200);

      const days = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
      const workingHours = Object.fromEntries(days.map((day) => [day, null]));
      const put = (input: object) =>
        call(settings.PUT as Handler, "PUT", { body: input });
      const form = {
        phone: "901234567",
        workingHours,
        deliveryPrice: 25_000,
        cardNumber: null,
        cardHolder: null,
      };
      expect(await put(form)).toEqual({ code: 200, body: { status: "ok" } });
      expect(await getShopInfo(db)).toMatchObject({ deliveryPrice: 25_000 });
      for (const deliveryPrice of [0, null]) {
        expect((await put({ ...form, deliveryPrice })).code).toBe(200);
        expect(await getShopInfo(db)).toMatchObject({ deliveryPrice });
      }
      expect(await put({ ...form, phone: "" })).toEqual({
        code: 400,
        body: error("invalid_input", { fields: ["phone"] }),
      });
      for (const deliveryPrice of [undefined, -1, 0.5, "5", 1e12]) {
        expect(await put({ ...form, deliveryPrice })).toEqual({
          code: 400,
          body: error("invalid_input", { fields: ["deliveryPrice"] }),
        });
      }
      for (const cardNumber of [undefined, "", "8600 1234", "8600-1234-1234-1234"]) {
        expect(await put({ ...form, cardNumber })).toEqual({
          code: 400,
          body: error("invalid_input", { fields: ["cardNumber"] }),
        });
      }
    }));
});

describe("photos", () => {
  const RED = { r: 200, g: 20, b: 40 };
  const picture = (width: number, height: number, alpha = 1) =>
    sharp({
      create: { width, height, channels: 4, background: { ...RED, alpha } },
    });
  const send = (body: unknown, headers = {}) =>
    call(images.POST as Handler, "POST", {
      body,
      headers: { "content-type": "image/jpeg", ...headers },
    });
  const load = (name: string) =>
    photo.GET(new Request("https://shop.test/rasm/x"), {
      params: Promise.resolve({ name }),
    });
  const nameOf = (urlPath: string) => urlPath.replace("/rasm/", "");
  const stored = async (urlPath: string) =>
    readFile(path.join(uploadDir, nameOf(urlPath)));

  /** Uploads and has to succeed; returns the URL path. */
  async function upload(body: Uint8Array, headers = {}): Promise<string> {
    const answer = await send(body, headers);
    expect(answer.code).toBe(201);
    return answer.body.path;
  }

  it("turns a photo upright, makes it smaller and drops its metadata", () =>
    withCommits(async (db) => {
      await signIn(db);
      // Lying on its side: the left half is red, the right one is blue.
      const blue = await sharp({
        create: { width: 2000, height: 3000, channels: 3, background: "blue" },
      })
        .png()
        .toBuffer();
      const file = await sharp({
        create: { width: 4000, height: 3000, channels: 3, background: "red" },
      })
        .composite([{ input: blue, left: 2000, top: 0 }])
        .withExif({
          IFD0: { Make: "Telefon" },
          IFD3: { GPSLatitudeRef: "N", GPSLatitude: "41/1 18/1 0/1" },
        })
        .withMetadata({ orientation: 6 })
        .jpeg()
        .toBuffer();
      expect(await sharp(file).metadata()).toMatchObject({ orientation: 6 });

      const urlPath = await upload(file);
      expect(urlPath).toMatch(/^\/rasm\/[0-9a-f]{32}-foto\.webp$/);
      expect(isPhoto(urlPath)).toBe(true);

      const data = await stored(urlPath);
      const metadata = await sharp(data).metadata();
      expect(metadata).toMatchObject({
        format: "webp",
        width: 1500,
        height: 2000,
      });
      expect(metadata.orientation).toBeUndefined();
      expect(metadata.exif).toBeUndefined();
      const { data: pixels, info } = await sharp(data)
        .raw()
        .toBuffer({ resolveWithObject: true });
      const at = (y: number) => [
        ...pixels.subarray(
          (y * info.width + 700) * info.channels,
          (y * info.width + 700) * info.channels + 3,
        ),
      ];
      const [topRed = 0, , topBlue = 0] = at(100);
      const [bottomRed = 0, , bottomBlue = 0] = at(1900);
      expect(topRed).toBeGreaterThan(200);
      expect(topBlue).toBeLessThan(60);
      expect(bottomRed).toBeLessThan(60);
      expect(bottomBlue).toBeGreaterThan(200);
    }));

  it("does not enlarge, and the same photo has one name and one file", () =>
    withCommits(async (db) => {
      await signIn(db);
      const file = await picture(320, 200).webp().toBuffer();
      const before = (await readdir(uploadDir)).length;
      const paths = await Promise.all(
        Array.from({ length: 5 }, () => upload(file)),
      );
      paths.push(await upload(file));
      expect(new Set(paths).size).toBe(1);
      expect(await sharp(await stored(paths[0] ?? "")).metadata()).toMatchObject(
        { width: 320, height: 200 },
      );
      const files = await readdir(uploadDir);
      expect(files).toHaveLength(before + 1);
      expect(files.filter((name) => name.endsWith(".tmp"))).toEqual([]);
    }));

  it("tells a transparent background from an unused alpha channel", () =>
    withCommits(async (db) => {
      await signIn(db);
      const cutOut = await upload(
        await sharp({
          create: {
            width: 200,
            height: 200,
            channels: 4,
            background: { r: 0, g: 0, b: 0, alpha: 0 },
          },
        })
          .composite([{ input: await picture(80, 80).png().toBuffer() }])
          .png()
          .toBuffer(),
      );
      expect(cutOut).toMatch(/^\/rasm\/[0-9a-f]{32}\.webp$/);
      expect(isPhoto(cutOut)).toBe(false);
      expect((await sharp(await stored(cutOut)).stats()).isOpaque).toBe(false);

      const screenshot = await picture(200, 200).png().toBuffer();
      expect((await sharp(screenshot).metadata()).hasAlpha).toBe(true);
      expect(isPhoto(await upload(screenshot))).toBe(true);
    }));

  it("looks at the content and not at the declared type", () =>
    withCommits(async (db) => {
      await signIn(db);
      const png = await picture(20, 20).png().toBuffer();
      await upload(png, { "content-type": "text/plain" });

      const jpeg = await sharp(await sharp({
        create: { width: 900, height: 900, channels: 3, background: "red" },
      }).png().toBuffer()).jpeg().toBuffer();
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>';
      const before = await readdir(uploadDir);
      for (const [name, body] of Object.entries({
        text: Buffer.from("Bu surat emas"),
        empty: Buffer.alloc(0),
        svg: Buffer.from(svg),
        "svg with a prolog": Buffer.from(`<?xml version="1.0"?>${svg}`),
        gif: await picture(20, 20).gif().toBuffer(),
        tiff: await picture(20, 20).tiff().toBuffer(),
        avif: await picture(20, 20).avif().toBuffer(),
        "only the first bytes": jpeg.subarray(0, 20),
        "cut off": jpeg.subarray(0, jpeg.length / 2),
        "a JPEG start on an SVG": Buffer.concat([
          Buffer.from([0xff, 0xd8, 0xff]),
          Buffer.from(svg),
        ]),
      })) {
        expect({ name, ...(await send(body)) }).toEqual({
          name,
          code: 415,
          body: error("image_not_supported"),
        });
      }
      expect(await readdir(uploadDir)).toEqual(before);
    }));

  it("refuses too many bytes and too many pixels", () =>
    withCommits(async (db) => {
      await signIn(db);
      const tooLarge = { code: 413, body: error("image_too_large") };
      // Without Content-Length the reading stops at the limit.
      const megabyte = endlessBody(1024 * 1024);
      expect(await send(megabyte.body)).toEqual(tooLarge);
      expect(megabyte.read.chunks).toBe(21);
      const declared = endlessBody(1024);
      expect(
        await send(declared.body, { "content-length": String(21 * 1024 ** 2) }),
      ).toEqual(tooLarge);
      expect(declared.read.chunks).toBe(0);

      // A PNG header that promises 60 000 x 60 000 pixels.
      const bomb = await picture(8, 8).png().toBuffer();
      bomb.writeUInt32BE(60_000, 16);
      bomb.writeUInt32BE(60_000, 20);
      const { crc32 } = await import("node:zlib");
      bomb.writeUInt32BE(crc32(bomb.subarray(12, 29)), 29);
      expect(await send(bomb)).toEqual(tooLarge);
    }));

  it("are served for good, and only under names the server made", () =>
    withCommits(async (db) => {
      await signIn(db);
      const urlPath = await upload(await picture(30, 30).png().toBuffer());
      jar.cookies.clear();

      const response = await load(nameOf(urlPath));
      expect(response.status).toBe(200);
      expect(Object.fromEntries(response.headers)).toMatchObject({
        "content-type": "image/webp",
        "cache-control": "public, max-age=31536000, immutable",
        "x-content-type-options": "nosniff",
      });
      const data = Buffer.from(await response.arrayBuffer());
      expect(data.equals(await stored(urlPath))).toBe(true);

      await writeFile(path.join(uploadDir, "maxfiy.webp"), "x");
      const name = nameOf(urlPath);
      for (const wrong of [
        "maxfiy.webp",
        `${"0".repeat(32)}.webp`,
        "../package.json",
        "..\\package.json",
        "..%2fpackage.json",
        `../${path.basename(uploadDir)}/${name}`,
        `./${name}`,
        `${name}\u0000`,
        `${name}\n`,
        name.toUpperCase(),
        "",
      ]) {
        const refused = await load(wrong);
        expect(refused.status).toBe(404);
        expect(refused.headers.get("cache-control")).toBe("no-store");
      }
    }));
});
