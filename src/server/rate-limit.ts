/**
 * Counts events per key in fixed windows. It lives in this process's memory:
 * enough while the app runs as one process, and a restart clears it.
 */
export class WindowCounter {
  readonly #windowMs: number;
  readonly #maxKeys: number;
  readonly #entries = new Map<string, { count: number; endsAt: number }>();

  constructor(windowMs: number, maxKeys = 20_000) {
    this.#windowMs = windowMs;
    this.#maxKeys = maxKeys;
  }

  get size(): number {
    return this.#entries.size;
  }

  /** Counts one event and returns the total in the current window. */
  add(key: string, now: number): number {
    const entry = this.#entries.get(key);
    if (entry && entry.endsAt > now) return ++entry.count;

    // Deleting first moves the key to the end: the Map stays ordered by age.
    this.#entries.delete(key);
    this.#makeRoom(now);
    this.#entries.set(key, { count: 1, endsAt: now + this.#windowMs });
    return 1;
  }

  /** Takes back one event that turned out not to count. */
  undo(key: string): void {
    const entry = this.#entries.get(key);
    if (entry && entry.count > 0) entry.count--;
  }

  retryAfterSeconds(key: string, now: number): number {
    const entry = this.#entries.get(key);
    return entry ? Math.max(1, Math.ceil((entry.endsAt - now) / 1000)) : 1;
  }

  /** Windows are equally long, so the oldest entry is also the first to end. */
  #makeRoom(now: number): void {
    for (const [key, entry] of this.#entries) {
      if (entry.endsAt > now && this.#entries.size < this.#maxKeys) return;
      this.#entries.delete(key);
    }
  }
}

export type RateLimited = { code: "rate_limited"; retryAfterSeconds: number };
