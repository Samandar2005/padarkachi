import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  /** Uploaded photos. A relative path starts at the project root. */
  UPLOAD_DIR: z
    .string()
    .optional()
    .transform((value) => value?.trim() || "uploads"),
});

export type Env = z.infer<typeof envSchema>;

export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    // prettifyError names the variable and the problem, never its value.
    throw new Error(
      `Invalid environment variables:\n${z.prettifyError(result.error)}`,
    );
  }
  return result.data;
}

let cached: Env | undefined;

/**
 * Read lazily, so `next build` works without a database URL. A running server
 * still fails at startup when a value is missing: see `instrumentation.ts`.
 */
export function getEnv(): Env {
  cached ??= parseEnv(process.env);
  return cached;
}
