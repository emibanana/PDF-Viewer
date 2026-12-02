import { isPageImage } from "@editor/components/pageTracks/trackFileKind";

const EXTENSION_BY_TYPE: Readonly<Record<string, string>> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/bmp": "bmp",
  "image/webp": "webp",
};

/**
 * The images among `blobs`, as uniquely named Files the page editor opens as
 * one-page tracks. Clipboard images arrive named "image.png"; the file store
 * treats equal name, size and date as the same file, so a second paste of the
 * same picture would otherwise be refused as already open.
 */
export function clipboardImageFiles(
  blobs: readonly Blob[],
  now: number = Date.now(),
): File[] {
  return blobs.flatMap((blob, index) => {
    const extension = EXTENSION_BY_TYPE[blob.type];
    if (!extension) return [];
    const file = new File(
      [blob],
      `Pasted image ${now}-${index + 1}.${extension}`,
      {
        type: blob.type,
        lastModified: now + index,
      },
    );
    return isPageImage(file) ? [file] : [];
  });
}

/** Reads the system clipboard; empty when it holds no image or access is refused. */
export async function readClipboardImages(): Promise<File[]> {
  try {
    const blobs: Blob[] = [];
    for (const item of await navigator.clipboard.read()) {
      const type = item.types.find(
        (candidate) => candidate in EXTENSION_BY_TYPE,
      );
      if (type) blobs.push(await item.getType(type));
    }
    return clipboardImageFiles(blobs);
  } catch {
    return [];
  }
}
