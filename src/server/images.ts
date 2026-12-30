import { createHash } from "node:crypto";
import sharp from "sharp";
import type { UploadedImage } from "./admin-types";
import { fail, ok, type Result } from "./result";
import { saveUpload } from "./uploads";

/** Enough for a 108-megapixel phone camera. A small file can claim far more. */
const MAX_IMAGE_PIXELS = 120_000_000;

const MAX_WIDTH = 1600;
const MAX_HEIGHT = 2000;

export type ImageError =
  | { code: "image_too_large" }
  | { code: "image_not_supported" };

/**
 * Looks at the first bytes only, so that nothing but these three formats ever
 * reaches the decoder: libvips would also open SVG, PDF and others.
 */
function hasKnownSignature(data: Buffer): boolean {
  const text = (from: number, to: number) => data.toString("latin1", from, to);
  return (
    text(0, 3) === "\xff\xd8\xff" ||
    text(0, 8) === "\x89PNG\r\n\x1a\n" ||
    (text(0, 4) === "RIFF" && text(8, 12) === "WEBP")
  );
}

/** Upright, not larger than the site needs, and without metadata such as GPS. */
async function toWebp(data: Buffer): Promise<Buffer | ImageError> {
  try {
    // Reads the header only; the size is checked before anything is decoded.
    const { width, height } = await sharp(data, {
      limitInputPixels: false,
    }).metadata();
    if (width * height > MAX_IMAGE_PIXELS) return { code: "image_too_large" };

    // "error" forgives odd metadata, but not a file that is cut off.
    return await sharp(data, {
      limitInputPixels: MAX_IMAGE_PIXELS,
      failOn: "error",
    })
      .autoOrient()
      .resize({
        width: MAX_WIDTH,
        height: MAX_HEIGHT,
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: 82 })
      .toBuffer();
  } catch {
    // sharp has no error codes. The input is all that varies here.
    return { code: "image_not_supported" };
  }
}

/**
 * Checks, converts and stores an uploaded photo. The name comes from the result,
 * so uploading the same photo twice keeps one file.
 */
export async function storeImage(
  data: Buffer,
): Promise<Result<UploadedImage, ImageError>> {
  if (!hasKnownSignature(data)) return fail({ code: "image_not_supported" });
  const webp = await toWebp(data);
  if ("code" in webp) return fail(webp);

  // Screenshots have an alpha channel without using it, so pixels decide.
  const { isOpaque } = await sharp(webp).stats();
  const hash = createHash("sha256").update(webp).digest("hex").slice(0, 32);
  const name = `${hash}${isOpaque ? "-foto" : ""}.webp`;
  return ok({ path: await saveUpload(name, webp) });
}
