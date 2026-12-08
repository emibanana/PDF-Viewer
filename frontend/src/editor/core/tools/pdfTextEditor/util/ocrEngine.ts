// The recognition engine seam. This build has none; the studio file at the same path provides the desktop one.

export interface GrayImage {
  data: Uint8Array;
  width: number;
  height: number;
}

export interface OcrWord {
  text: string;
  /** Pixel box, origin at the image's top-left. */
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface OcrReading {
  lines: OcrWord[][];
  /** Clockwise turn of the text in degrees. */
  angle: number;
}

/** Tags of the languages that can be recognised; empty when recognition is unavailable. */
export async function ocrLanguages(): Promise<string[]> {
  return [];
}

export async function ocrImage(
  _image: GrayImage,
  _language?: string,
): Promise<OcrReading> {
  throw new Error("Text recognition is not available in this build");
}
