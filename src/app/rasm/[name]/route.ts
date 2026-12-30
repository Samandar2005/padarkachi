import { HttpError, route } from "@/server/http";
import { readUpload } from "@/server/uploads";

/** Uploaded photos. `next/image` reads them from here too. */
export const GET = route(
  async (_request, { params }: RouteContext<"/rasm/[name]">) => {
    const data = await readUpload((await params).name);
    if (!data) throw new HttpError(404, "image_not_found");
    return new Response(data, {
      headers: {
        "Content-Type": "image/webp",
        "Content-Length": String(data.byteLength),
        // The name comes from the content, so what it stands for never changes.
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      },
    });
  },
);
