import { describe, expect, it } from "vitest";
import { applyEntries, isPersistedKey, parseUserData, serializeUserData, snapshotEntries } from "./userData";

function fakeStorage(initial: Record<string, string> = {}): Storage {
  const map = new Map(Object.entries(initial));
  return {
    get length() {
      return map.size;
    },
    key: (index: number) => [...map.keys()][index] ?? null,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
    clear: () => map.clear(),
  };
}

describe("isPersistedKey", () => {
  it("keeps settings and signatures", () => {
    expect(isPersistedKey("stirlingpdf_preferences")).toBe(true);
    expect(isPersistedKey("stirling:saved-signatures:v1")).toBe(true);
    expect(isPersistedKey("stirlingpdf.hotkeys")).toBe(true);
  });

  it("leaves device and session keys out", () => {
    expect(isPersistedKey("stirling_jwt")).toBe(false);
    expect(isPersistedKey("stirling.workbench.session")).toBe(false);
    expect(isPersistedKey("stirling.navFooter.credits")).toBe(false);
  });
});

describe("user data file", () => {
  it("round-trips the persisted keys only", () => {
    const storage = fakeStorage({
      a: "1",
      stirling_jwt: "secret",
      "stirling:saved-signatures:v1": "[]",
    });
    const entries = snapshotEntries(storage);
    expect(entries).toEqual({ a: "1", "stirling:saved-signatures:v1": "[]" });
    expect(parseUserData(serializeUserData(entries))).toEqual(entries);
  });

  it("rejects text that is not a user data file", () => {
    expect(parseUserData("{broken")).toBeNull();
    expect(parseUserData("[]")).toBeNull();
    expect(parseUserData('{"version":1}')).toBeNull();
  });

  it("ignores non-string values and device keys in a file", () => {
    const text = JSON.stringify({
      version: 1,
      localStorage: { a: "1", b: 2, stirling_jwt: "x" },
    });
    expect(parseUserData(text)).toEqual({ a: "1" });
  });

  it("makes the disk the truth on load without touching device keys", () => {
    const storage = fakeStorage({ stale: "x", keep: "old", stirling_jwt: "t" });
    applyEntries(storage, { keep: "new", added: "y" });
    expect(snapshotEntries(storage)).toEqual({ keep: "new", added: "y" });
    expect(storage.getItem("stirling_jwt")).toBe("t");
  });
});
