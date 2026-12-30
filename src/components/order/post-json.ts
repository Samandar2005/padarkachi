const TIMEOUT = 30_000;

/** Null when no JSON answer came: no network, a timeout, or `signal` fired. */
export async function postJson(
  url: string,
  body: string,
  { signal, headers }: { signal?: AbortSignal; headers?: HeadersInit } = {},
): Promise<{ ok: boolean; body: unknown } | null> {
  const controller = new AbortController();
  const stop = () => controller.abort();
  const timer = setTimeout(stop, TIMEOUT);
  signal?.addEventListener("abort", stop);
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body,
      signal: controller.signal,
    });
    return { ok: response.ok, body: await response.json() };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
