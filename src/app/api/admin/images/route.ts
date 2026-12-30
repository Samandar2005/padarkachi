import { MAX_IMAGE_BYTES } from "@/lib/photo";
import { requireAdmin } from "@/server/admin-session";
import { errorResponse, json, readBytes, route } from "@/server/http";
import { storeImage } from "@/server/images";

const STATUS = { image_too_large: 413, image_not_supported: 415 } as const;

/** The body is the file itself. Its declared type is not looked at. */
export const POST = route(async (request) => {
  await requireAdmin();
  const data = await readBytes(request, MAX_IMAGE_BYTES, "image_too_large");
  const result = await storeImage(data);
  return result.ok
    ? json(result.value, 201)
    : errorResponse(STATUS[result.error.code], result.error);
});
