import { getDb } from "@/db/client";
import { requireAdmin } from "@/server/admin-session";
import { errorResponse, idParam, route } from "@/server/http";
import { openReceipt } from "@/server/receipt-file";

const STATUS = { receipt_not_found: 404, receipt_unavailable: 502 } as const;

/** A file from a stranger, so the browser may only show it and nothing more. */
export const GET = route(
  async (
    _request,
    { params }: RouteContext<"/api/admin/receipts/[id]/file">,
  ) => {
    await requireAdmin();
    const id = await idParam(params, "receipt_not_found");
    const result = await openReceipt(getDb(), id);
    if (!result.ok) {
      return errorResponse(STATUS[result.error.code], result.error);
    }
    const { type, name, body } = result.value;
    return new Response(body, {
      headers: {
        "Content-Type": type,
        "Content-Disposition": `inline; filename="${name}"`,
        "Cache-Control": "private, no-store",
        "Content-Security-Policy": [
          "default-src 'none'",
          "frame-ancestors 'none'",
          // Browsers do not run their PDF viewer in a sandbox.
          ...(type === "application/pdf" ? [] : ["sandbox"]),
        ].join("; "),
        "Cross-Origin-Resource-Policy": "same-origin",
        "X-Content-Type-Options": "nosniff",
      },
    });
  },
);
