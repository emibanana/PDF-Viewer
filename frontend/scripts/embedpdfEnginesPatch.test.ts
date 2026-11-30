// @vitest-environment node
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
// oxlint-disable-next-line no-restricted-imports -- scripts have no alias for this local patch
import { patchEmbedpdfEngines } from "./embedpdfEnginesPatch.mts";

const enginesDist = new URL(
  "../node_modules/@embedpdf/engines/dist/",
  import.meta.url,
);

const patch = (relativePath: string) => {
  const file = fileURLToPath(new URL(relativePath, enginesDist));
  return patchEmbedpdfEngines(readFileSync(file, "utf8"), file);
};

describe("embedpdfEnginesPatch raster transfer", () => {
  it("transfers the page raster out of the PDFium worker", () => {
    const worker = patch("lib/pdfium/web/worker-engine.js");
    expect(worker).not.toBeNull();
    expect(worker).toContain("self.postMessage(response, transfer)");
    expect(worker).toContain(
      "pixels instanceof Uint8ClampedArray && pixels.buffer instanceof ArrayBuffer",
    );
  });

  it("hands the pixels back when the encoder worker fails", () => {
    const worker = patch("lib/pdfium/web/worker-engine.js");
    expect(worker).toContain("imageData: request.data.imageData");
    expect(worker).toContain(
      "self.postMessage(response, [request.data.imageData.data.buffer])",
    );
    expect(worker).toContain(
      "Object.assign(new Error(errorData.message), { imageData: errorData.imageData })",
    );
    expect(worker).toContain(
      "const imgData = new ImageData(data, width, height)",
    );
  });

  it("passes the received pixels through PdfEngine without copying", () => {
    const engine = patch("pdf-engine-D9v0RfKe.js");
    expect(engine).not.toBeNull();
    expect(engine).toContain("data: rawImageData.data");
    expect(
      engine?.match(/data: new Uint8ClampedArray\(rawImageData\.data\)/g),
    ).toHaveLength(1);
  });

  it("passes the pixels to the encoder pool without copying", () => {
    const converter = patch("browser-BKLM0ThC.js");
    expect(converter).not.toBeNull();
    expect(converter).toContain("data: pdfImage.data");
    expect(
      converter?.match(/new Uint8ClampedArray\(pdfImage\.data\)/g),
    ).toHaveLength(1);
    // Failed encode: use returned pixels, or the originals if none transferred.
    expect(converter).toContain(
      "const returned = error?.imageData ?? (pdfImage.data.byteLength > 0 ? pdfImage : void 0)",
    );
    expect(converter).toContain("if (!returned) throw error;");
    expect(converter).toContain(
      "browserImageDataToBlobConverter(() => returned, imageType, quality)",
    );
  });

  it("reads /IT for every annotation subtype, in the worker and the direct engine", () => {
    for (const file of ["lib/pdfium/web/worker-engine.js", "direct-engine-C8xTbxym.js"]) {
      const engine = patch(file);
      expect(engine).toContain("const intent = this.getAnnotIntent(annotationPtr);");
      expect(engine).toContain("...intent && { intent },");
    }
  });

  it("leaves an unrelated engines file alone", () => {
    expect(patch("index.js")).toBeNull();
  });
});

describe("embedpdfEnginesPatch annotation appearance image", () => {
  const annotationDist = new URL(
    "../node_modules/@embedpdf/plugin-annotation/dist/",
    import.meta.url,
  );
  const patchAnnotation = (relativePath: string) => {
    const file = fileURLToPath(new URL(relativePath, annotationDist));
    return patchEmbedpdfEngines(readFileSync(file, "utf8"), file);
  };

  it("keeps the blob URL alive until the effect has replaced it, in the React and Preact builds", () => {
    for (const file of ["react/index.js", "preact/index.js"]) {
      const code = patchAnnotation(file);
      expect(code).not.toBeNull();
      expect(code).toContain("setTimeout(() => URL.revokeObjectURL(retired), 10000)");
      expect(code).toContain("const handleImageLoad = void 0;");
    }
  });

  it("anchors a click-placed text box's left edge on the click", () => {
    const code = patchAnnotation("index.js");
    expect(code).not.toBeNull();
    expect(code).toContain("origin: { x: pos.x, y: pos.y - defaults.fontSize * 0.6 },");
    expect(code).toContain("origin: { x: pos.x - width / 2, y: pos.y - height / 2 },");
  });
});
