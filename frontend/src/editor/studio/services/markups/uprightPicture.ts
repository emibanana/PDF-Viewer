import { normalizeTurns } from "@editor/services/markups/pageGeometry";

interface PageRect {
  origin: { x: number; y: number };
  size: { width: number; height: number };
}

/** Quarter turns clockwise that make a picture read upright on a page shown `pageTurns` turns clockwise. */
export function turnsToUpright(pageTurns: number): number {
  return (4 - normalizeTurns(pageTurns)) % 4;
}

/**
 * `rect` turned about its centre by `turns` quarter turns, then moved back onto the page if that
 * left it sticking out (a page smaller than the rectangle is only aligned to its top left).
 */
export function turnedRect(rect: PageRect, turns: number, page: { width: number; height: number }): PageRect {
  const odd = Math.abs(turns) % 2 === 1;
  const width = odd ? rect.size.height : rect.size.width;
  const height = odd ? rect.size.width : rect.size.height;
  const x = rect.origin.x + (rect.size.width - width) / 2;
  const y = rect.origin.y + (rect.size.height - height) / 2;
  return {
    origin: {
      x: Math.max(0, Math.min(x, page.width - width)),
      y: Math.max(0, Math.min(y, page.height - height)),
    },
    size: { width, height },
  };
}

const JPEG_MAGIC = [0xff, 0xd8];

/**
 * The picture turned `turns` quarter turns clockwise, as a JPEG when it was one and a PNG
 * otherwise (so transparency survives). Null when the browser cannot decode it, which leaves the
 * caller to use the picture as it was.
 */
export async function turnPicture(data: ArrayBuffer, turns: number): Promise<{ data: ArrayBuffer; mimeType: "image/png" | "image/jpeg" } | null> {
  try {
    const bitmap = await createImageBitmap(new Blob([data]));
    try {
      const odd = turns % 2 === 1;
      const canvas = document.createElement("canvas");
      canvas.width = odd ? bitmap.height : bitmap.width;
      canvas.height = odd ? bitmap.width : bitmap.height;
      const context = canvas.getContext("2d");
      if (!context) return null;
      context.translate(canvas.width / 2, canvas.height / 2);
      context.rotate((turns * Math.PI) / 2);
      context.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2);
      const head = new Uint8Array(data, 0, Math.min(2, data.byteLength));
      const mimeType = head.length === 2 && head[0] === JPEG_MAGIC[0] && head[1] === JPEG_MAGIC[1] ? "image/jpeg" : "image/png";
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mimeType, 0.95));
      return blob ? { data: await blob.arrayBuffer(), mimeType } : null;
    } finally {
      bitmap.close();
    }
  } catch {
    return null;
  }
}
