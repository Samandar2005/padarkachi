import { afterEach, describe, expect, it, vi } from "vitest";
import { parseEnv } from "@/env";
import { formatPrice } from "@/lib/format";
import { getTestDatabaseUrl } from "./test-db";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("test database guard", () => {
  it.each([
    "postgresql://u:p@127.0.0.1:5433/padarka_dev",
    "postgresql://u:p@127.0.0.1:5433/padarka_test_copy",
    "postgresql://u:p@127.0.0.1:5433",
    "",
  ])("refuses %j", (url) => {
    vi.stubEnv("TEST_DATABASE_URL", url);
    expect(() => getTestDatabaseUrl()).toThrow();
  });
});

describe("parseEnv", () => {
  it("names the bad variable without showing its value", () => {
    const parse = () => parseEnv({ DATABASE_URL: "mysql://u:secret@host/db" });
    expect(parse).toThrow("DATABASE_URL");
    expect(parse).not.toThrow("secret");
  });
});

describe("formatPrice", () => {
  it("groups thousands", () => {
    expect(formatPrice(1_250_000).replace(/\s/g, " ")).toBe("1 250 000 so‘m");
  });
});
