import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SavedSignature } from "@editor/types/signature";
import { signatureStorageService } from "./signatureStorageService";

function signature(id: string, label = "Signature"): SavedSignature {
  return {
    id,
    label,
    type: "canvas",
    dataUrl: "data:image/png;base64,AAAA",
    scope: "personal",
    createdAt: 1,
    updatedAt: 1,
  };
}

describe("signatureStorageService (local only)", () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
    });
  });

  it("always reports browser storage", async () => {
    expect(await signatureStorageService.getStorageType()).toBe("localStorage");
  });

  it("keeps a saved signature for the next load", async () => {
    await signatureStorageService.saveSignature(signature("a"));
    const loaded = await signatureStorageService.loadSignatures();
    expect(loaded.map((s) => s.id)).toEqual(["a"]);
    expect(loaded[0].scope).toBe("localStorage");
  });

  it("replaces a signature saved twice and puts new ones first", async () => {
    await signatureStorageService.saveSignature(signature("a", "One"));
    await signatureStorageService.saveSignature(signature("b"));
    await signatureStorageService.saveSignature(signature("a", "Renamed"));
    const loaded = await signatureStorageService.loadSignatures();
    expect(loaded.map((s) => [s.id, s.label])).toEqual([
      ["b", "Signature"],
      ["a", "Renamed"],
    ]);
  });

  it("deletes and renames", async () => {
    await signatureStorageService.saveSignature(signature("a"));
    await signatureStorageService.saveSignature(signature("b"));
    await signatureStorageService.updateSignatureLabel("a", "Mine");
    await signatureStorageService.deleteSignature("b");
    const loaded = await signatureStorageService.loadSignatures();
    expect(loaded.map((s) => [s.id, s.label])).toEqual([["a", "Mine"]]);
  });

  it("treats corrupt storage as empty", async () => {
    localStorage.setItem("stirling:saved-signatures:v1", "{not json");
    expect(await signatureStorageService.loadSignatures()).toEqual([]);
  });
});
