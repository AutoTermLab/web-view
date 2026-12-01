import { describe, expect, it } from "vitest";
import { CONTACT_NAME, contactEmail } from "./contact";

// Scrapers look for addresses (name, at sign, domain) in pages and in the public repo, so it is never written out whole.
const EMAIL = /[\w.%+-]+@[\w-]+\.[\w.]{2,}/;

describe("contact", () => {
  it("puts the address together when the page runs", () => {
    expect(CONTACT_NAME).toBe("Cameron Cummins");
    expect(contactEmail()).toBe(["cameron.cummins", "utexas.edu"].join("@"));
  });

  it("leaves no email address written out in the app's source", () => {
    const sources = import.meta.glob(["./**/*.ts", "../index.html"], { query: "?raw", import: "default", eager: true });
    expect(Object.keys(sources).length).toBeGreaterThan(20);
    for (const [path, text] of Object.entries(sources)) expect(EMAIL.exec(text as string)?.[0], path).toBeUndefined();
  });
});
