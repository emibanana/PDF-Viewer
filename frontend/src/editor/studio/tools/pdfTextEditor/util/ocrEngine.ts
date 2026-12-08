// Studio build of core's ocrEngine: the Rust host runs Windows' built-in OCR.

import { invoke } from "@tauri-apps/api/core";
import { isTauriRuntime } from "@editor/services/tauriFiles";
import type {
  GrayImage,
  OcrReading,
} from "@editor-core/tools/pdfTextEditor/util/ocrEngine";

export type {
  GrayImage,
  OcrReading,
  OcrWord,
} from "@editor-core/tools/pdfTextEditor/util/ocrEngine";

export async function ocrLanguages(): Promise<string[]> {
  return isTauriRuntime() ? invoke<string[]>("ocr_languages") : [];
}

export async function ocrImage(
  image: GrayImage,
  language?: string,
): Promise<OcrReading> {
  return invoke<OcrReading>("ocr_image", image.data, {
    headers: {
      width: String(image.width),
      height: String(image.height),
      ...(language ? { language } : {}),
    },
  });
}
