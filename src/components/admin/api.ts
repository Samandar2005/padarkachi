import { messages } from "@/messages";

const TIMEOUT = 30_000;

export type ApiError = {
  status: number;
  code: string;
  message: string;
  fields?: string[];
  retryAfterSeconds?: number;
  variants?: { id: number; stock: number }[];
};

export type Answer<T> = { ok: true; data: T } | { ok: false; error: ApiError };

export const noAnswer = (status = 0): { ok: false; error: ApiError } => ({
  ok: false,
  error: { status, code: "no_answer", message: messages.admin.noAnswer },
});

export function readAnswer<T>(status: number, body: unknown): Answer<T> {
  if (status >= 200 && status < 300) return { ok: true, data: body as T };
  const error = (body as { error?: Partial<ApiError> } | null)?.error;
  if (!error?.code || !error.message) return noAnswer(status);
  return { ok: false, error: { ...(error as ApiError), status } };
}

export async function callApi<T = unknown>(
  method: "POST" | "PUT" | "DELETE",
  url: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<Answer<T>> {
  try {
    const response = await fetch(url, {
      method,
      headers:
        body === undefined
          ? headers
          : { "Content-Type": "application/json", ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT),
    });
    return readAnswer<T>(response.status, await response.json());
  } catch {
    return noAnswer();
  }
}
