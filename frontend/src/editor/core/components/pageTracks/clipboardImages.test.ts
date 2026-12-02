import { describe, expect, it } from "vitest";

import { clipboardImageFiles } from "@editor/components/pageTracks/clipboardImages";

describe("clipboardImageFiles", () => {
  it("keeps decodable images, names each uniquely and drops everything else", () => {
    const files = clipboardImageFiles(
      [
        new Blob(["a"], { type: "image/png" }),
        new Blob(["b"], { type: "text/plain" }),
        new Blob(["c"], { type: "image/jpeg" }),
      ],
      1000,
    );
    expect(files.map((file) => file.name)).toEqual([
      "Pasted image 1000-1.png",
      "Pasted image 1000-3.jpg",
    ]);
    expect(files.map((file) => file.type)).toEqual(["image/png", "image/jpeg"]);
  });
});
