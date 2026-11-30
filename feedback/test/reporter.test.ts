import { describe, expect, it } from "vitest";
import { reporterHash } from "../src/reporter";

describe("reporterHash", () => {
  it("is 16 hex characters, stable for one address", async () => {
    const hash = await reporterHash("203.0.113.7", "salt");
    expect(hash).toMatch(/^[0-9a-f]{16}$/);
    expect(await reporterHash("203.0.113.7", "salt")).toBe(hash);
  });

  it("differs between addresses and between salts", async () => {
    const hash = await reporterHash("203.0.113.7", "salt");
    expect(await reporterHash("203.0.113.8", "salt")).not.toBe(hash);
    expect(await reporterHash("203.0.113.7", "other salt")).not.toBe(hash);
  });

  it("doesn't contain the address", async () => {
    expect(await reporterHash("203.0.113.7", "salt")).not.toContain("203");
  });

  it("gives one hash for a whole IPv6 /64", async () => {
    const hash = await reporterHash("2001:db8:85a3:42::1", "salt");
    expect(await reporterHash("2001:db8:85a3:42:ffff:1:2:3", "salt")).toBe(hash);
    expect(await reporterHash("2001:0DB8:85a3:0042::99", "salt")).toBe(hash); // case and leading zeros
    expect(await reporterHash("2001:db8:85a3:43::1", "salt")).not.toBe(hash);
    expect(await reporterHash("2001:db8::1", "salt")).toBe(await reporterHash("2001:db8:0:0:1::", "salt"));
  });
});
