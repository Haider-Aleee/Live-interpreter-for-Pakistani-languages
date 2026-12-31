import { describe, expect, it } from "vitest";
import { getLanguageByCode, NATIVE_OPTION } from "@/lib/languages";

// Smoke test for the web test setup. Phase 2 reduces the list to ur, pa, en
// and replaces these cases.
describe("getLanguageByCode", () => {
  it("finds a supported language", () => {
    expect(getLanguageByCode("en")?.name).toBe("English");
  });

  it("returns the native option for its sentinel code", () => {
    expect(getLanguageByCode(NATIVE_OPTION.code)).toBe(NATIVE_OPTION);
  });

  it("returns undefined for an unknown code", () => {
    expect(getLanguageByCode("xx")).toBeUndefined();
  });
});
