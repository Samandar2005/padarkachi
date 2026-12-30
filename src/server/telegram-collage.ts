import { readFile } from "node:fs/promises";
import path from "node:path";
import { createElement } from "react";
import sharp, { type OverlayOptions } from "sharp";
import { logTelegramError } from "./telegram-api";
import { readUpload } from "./uploads";

export type CollageProduct = {
  name: string;
  /** Its path on the site; null without a photo. */
  image: string | null;
  quantity: number;
};

/** More would be too small on a phone. The text lists everything. */
const MAX_TILES = 9;
const GAP = 20;
const RADIUS = 28;
const NIGHT = "#1d1826";
const CREAM = "#f8f3f1";
const DUSK = "#3a3049";

/** Only plain paths into `public/`, so that none can lead elsewhere. */
const PUBLIC_IMAGE = /^\/(?:[\w-]+\/)*[\w-]+\.(?:webp|png|jpe?g)$/;
/** What the font of the pictures has; for more it would ask the internet. */
const UNKNOWN_LETTERS = /[^\x20-\x7e\u00a0-\u017f‘’“”×]/g;

async function readImage(image: string): Promise<Buffer | null> {
  const upload = /^\/rasm\/(.+)$/.exec(image)?.[1];
  if (upload) {
    const data = await readUpload(upload);
    return data && Buffer.from(data);
  }
  if (!PUBLIC_IMAGE.test(image)) return null;
  // Without the comment the build would copy the whole project.
  return readFile(
    path.join(/* turbopackIgnore: true */ process.cwd(), "public", image),
  );
}

const svg = (width: number, height: number, content: string) =>
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${content}</svg>`,
  );

const box = (size: number, color: string) =>
  svg(
    size,
    size,
    `<rect width="${size}" height="${size}" rx="${RADIUS}" fill="${color}"/>`,
  );

/**
 * Text as a picture. It is drawn with the font that comes with Next, because a
 * server often has none, and sharp would then draw empty boxes.
 */
async function drawText(
  text: string,
  { width, height, fontSize }: Record<"width" | "height" | "fontSize", number>,
  style: object = {},
): Promise<Buffer> {
  const { ImageResponse } = await import("next/og");
  const element = createElement(
    "div",
    {
      style: {
        display: "flex",
        width: "100%",
        height: "100%",
        alignItems: "center",
        justifyContent: "center",
        textAlign: "center",
        color: CREAM,
        fontSize,
        ...style,
      },
    },
    text,
  );
  const response = new ImageResponse(element, { width, height });
  return Buffer.from(await response.arrayBuffer());
}

async function photoTile(image: string, size: number): Promise<Buffer | null> {
  try {
    const data = await readImage(image);
    if (!data) return null;
    // Photos with a background fill the tile; cut-out ones stand on it.
    const { isOpaque } = await sharp(data).stats();
    const inner = isOpaque ? size : Math.round(size * 0.9);
    const photo = await sharp(data)
      .resize(inner, inner, { fit: isOpaque ? "cover" : "inside" })
      .toBuffer();
    const filled = await sharp(box(size, CREAM))
      .composite([{ input: photo, gravity: "centre" }])
      .png()
      .toBuffer();
    // The corners of a photo are cut as well.
    return await sharp(filled)
      .composite([{ input: box(size, "#fff"), blend: "dest-in" }])
      .png()
      .toBuffer();
  } catch (error) {
    logTelegramError("photo of a product", error);
    return null;
  }
}

async function nameTile(name: string, size: number): Promise<Buffer> {
  const tile = sharp(box(size, DUSK));
  const known = name.replace(UNKNOWN_LETTERS, "").replace(/\s+/g, " ").trim();
  const text = known.length > 60 ? `${known.slice(0, 59)}…` : known;
  if (/[\p{L}\d]/u.test(text)) {
    const inner = size - 2 * RADIUS;
    const input = await drawText(text, {
      width: inner,
      height: inner,
      fontSize: Math.round(size / 11),
    });
    tile.composite([{ input, gravity: "centre" }]);
  }
  return tile.png().toBuffer();
}

async function drawTile(
  { name, image, quantity }: CollageProduct,
  size: number,
): Promise<Buffer> {
  const tile =
    (image && (await photoTile(image, size))) || (await nameTile(name, size));
  if (quantity < 2) return tile;
  const height = Math.min(Math.round(size / 6), 110);
  const width = Math.round(height * 1.7);
  const badge = await drawText(
    `×${quantity}`,
    { width, height, fontSize: Math.round(height * 0.6) },
    { backgroundColor: NIGHT, borderRadius: height / 2 },
  );
  const margin = Math.round(size / 25);
  return sharp(tile)
    .composite([{ input: badge, left: size - width - margin, top: margin }])
    .png()
    .toBuffer();
}

/**
 * One picture of everything that was ordered, as JPEG. Null when it could not
 * be made: the message then goes out without it.
 */
export async function makeCollage(
  products: CollageProduct[],
): Promise<Buffer | null> {
  try {
    const shown = products.slice(0, MAX_TILES);
    const count = shown.length;
    if (count === 0) return null;
    const columns = count === 1 ? 1 : count <= 4 ? 2 : 3;
    const size = { 1: 1000, 2: 560, 3: 400 }[columns] ?? 400;
    const rows = Math.ceil(count / columns);
    const width = columns * size + (columns + 1) * GAP;
    const height = rows * size + (rows + 1) * GAP;
    const tiles: OverlayOptions[] = [];
    // One after another: the server is small, and nobody waits for it.
    for (const [index, product] of shown.entries()) {
      const row = Math.floor(index / columns);
      const inRow = Math.min(columns, count - row * columns);
      const start = (width - inRow * size - (inRow - 1) * GAP) / 2;
      tiles.push({
        input: await drawTile(product, size),
        left: Math.round(start + (index % columns) * (size + GAP)),
        top: GAP + row * (size + GAP),
      });
    }
    return await sharp({
      create: { width, height, channels: 3, background: NIGHT },
    })
      .composite(tiles)
      .jpeg({ quality: 85 })
      .toBuffer();
  } catch (error) {
    logTelegramError("collage", error);
    return null;
  }
}
