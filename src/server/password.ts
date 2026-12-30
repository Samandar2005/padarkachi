import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

type Parameters = { N: number; r: number; p: number };

// An OWASP-recommended set: 32 MiB of memory per hash, which a small server can
// afford. Stored hashes keep their own parameters, so these can be raised later.
const CURRENT: Parameters = { N: 2 ** 15, r: 8, p: 3 };
const KEY_LENGTH = 32;

function derive(
  password: string,
  salt: Buffer,
  { N, r, p }: Parameters,
  length: number,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(
      // The same letter can be typed as one code point or as two.
      password.normalize("NFKC"),
      salt,
      length,
      { N, r, p, maxmem: 256 * N * r },
      (error, key) => (error ? reject(error) : resolve(key)),
    );
  });
}

const encode = (
  { N, r, p }: Parameters,
  salt: Buffer,
  key: Buffer,
): string =>
  ["scrypt", N, r, p, salt.toString("base64"), key.toString("base64")].join(
    "$",
  );

/** Returns `scrypt$N$r$p$salt$key`. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return encode(
    CURRENT,
    salt,
    await derive(password, salt, CURRENT, KEY_LENGTH),
  );
}

export async function verifyPassword(
  password: string,
  stored: string,
): Promise<boolean> {
  const [scheme, N, r, p, salt, key] = stored.split("$");
  if (scheme !== "scrypt" || !salt || !key) {
    throw new Error("Unknown password hash format");
  }
  const expected = Buffer.from(key, "base64");
  const actual = await derive(
    password,
    Buffer.from(salt, "base64"),
    { N: Number(N), r: Number(r), p: Number(p) },
    expected.length,
  );
  return timingSafeEqual(actual, expected);
}

/**
 * Matches no password. Checking against it makes an unknown login take as long
 * as a wrong password.
 */
export const UNUSABLE_HASH = encode(
  CURRENT,
  randomBytes(16),
  randomBytes(KEY_LENGTH),
);
