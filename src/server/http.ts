import { isIPv4, isIPv6 } from "node:net";
import { DrizzleQueryError } from "drizzle-orm";
import { connection } from "next/server";
import { messages } from "@/messages";
import { parseId } from "./input";

// Shared by the route handlers: they parse, call business logic and answer.

const MAX_BODY_BYTES = 16 * 1024;

export type ErrorCode = keyof typeof messages.errors;

/** Answers are personal or change often, so nothing may store them. */
export function json(body: unknown, status = 200, headers = {}): Response {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store", ...headers },
  });
}

/** `{ error: { code, message, ...details } }` */
export function errorResponse(
  status: number,
  error: { code: ErrorCode; retryAfterSeconds?: number },
): Response {
  const { code, ...details } = error;
  return json(
    { error: { code, message: messages.errors[code], ...details } },
    status,
    error.retryAfterSeconds === undefined
      ? {}
      : { "Retry-After": String(error.retryAfterSeconds) },
  );
}

/** Thrown where a request cannot go on; `route` turns it into the answer. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode,
  ) {
    super(code);
  }
}

/** Drizzle puts query parameters, so customer data, into its messages. */
function logError(error: unknown): void {
  console.error(
    "Request failed:",
    error instanceof DrizzleQueryError
      ? `${error.query}\n${error.cause?.stack ?? ""}`
      : error,
  );
}

/**
 * Wraps a handler: state-changing methods must come from our own pages, and an
 * unexpected error is logged here while the client only learns that it happened.
 */
export function route<Context>(
  handler: (request: Request, context: Context) => Promise<Response>,
) {
  return async (request: Request, context: Context): Promise<Response> => {
    // Outside the try: during the build this call stops prerendering.
    await connection();
    try {
      // Next.js answers HEAD with the GET handler.
      const reads = request.method === "GET" || request.method === "HEAD";
      if (!reads && !isSameOrigin(request)) {
        throw new HttpError(403, "forbidden_origin");
      }
      return await handler(request, context);
    } catch (error) {
      if (error instanceof HttpError) {
        return errorResponse(error.status, { code: error.code });
      }
      logError(error);
      return errorResponse(500, { code: "internal_error" });
    }
  };
}

/**
 * Browsers send `Origin` with every POST and scripts cannot change it. The
 * proxy must pass the public `Host` on. `X-Forwarded-Host` is not consulted.
 */
export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (!origin || !host || !URL.canParse(origin)) return false;
  return new URL(origin).host === host.toLowerCase();
}

/** Reads a body, stopping as soon as it turns out too large. */
export async function readBytes(
  request: Request,
  maxBytes: number,
  tooLarge: ErrorCode,
): Promise<Buffer> {
  if (Number(request.headers.get("content-length")) > maxBytes) {
    throw new HttpError(413, tooLarge);
  }

  const chunks: Uint8Array[] = [];
  let size = 0;
  // The header can be missing, so the bytes are counted as well.
  for await (const chunk of request.body ?? []) {
    size += chunk.byteLength;
    if (size > maxBytes) throw new HttpError(413, tooLarge);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** Reads a small JSON body. */
export async function readJson(
  request: Request,
  maxBytes = MAX_BODY_BYTES,
): Promise<unknown> {
  const type = request.headers.get("content-type")?.split(";")[0]?.trim();
  if (type?.toLowerCase() !== "application/json") {
    throw new HttpError(415, "unsupported_media_type");
  }
  const body = await readBytes(request, maxBytes, "payload_too_large");
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body));
  } catch {
    throw new HttpError(400, "invalid_json");
  }
}

/** The `[id]` of a URL; anything that cannot be an id answers 404. */
export async function idParam(
  params: Promise<{ id: string }>,
  notFound: ErrorCode,
): Promise<number> {
  const id = parseId((await params).id);
  if (id === null) throw new HttpError(404, notFound);
  return id;
}

/**
 * The address to count limits by, from the last `X-Forwarded-For` entry. Our
 * proxy writes that one; everything before it may be made up by the client.
 * Without a proxy, Next.js fills the header with the socket address, but only
 * if the client sent none. The app port must therefore never be public.
 */
export function clientIp(request: Request): string {
  const last = request.headers.get("x-forwarded-for")?.split(",").at(-1);
  const address = last?.trim().replace(/^::ffff:(?=\d+\.)/i, "") ?? "";
  if (isIPv4(address)) return address;
  // Without a usable address all such clients share one, stricter, limit.
  if (!isIPv6(address) || address.includes("%")) return "unknown";
  return ipv6Network(address);
}

/** One IPv6 customer usually has a whole /64, so that is what is counted. */
function ipv6Network(address: string): string {
  // URL brings every spelling to the same one, with at most one "::".
  const canonical = new URL(`http://[${address}]`).hostname.slice(1, -1);
  const [head = "", tail] = canonical.split("::");
  const groups = head ? head.split(":") : [];
  if (tail !== undefined) {
    const rest = tail ? tail.split(":") : [];
    while (groups.length + rest.length < 8) groups.push("0");
    groups.push(...rest);
  }
  return `${groups.slice(0, 4).join(":")}::/64`;
}
