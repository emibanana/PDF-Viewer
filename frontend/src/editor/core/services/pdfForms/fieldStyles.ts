/**
 * Reads the look of existing form fields (colours, border, alignment) so the property editor
 * can show what is there instead of blanks. Reader only: nothing here writes the document.
 */
import type { FormFieldStyle } from "@editor/tools/formFill/types";

/** Files above this are not parsed again just to fill the property editor. */
export const STYLE_READ_MAX_BYTES = 30 * 1024 * 1024;

function toHex(components: number[]): string | undefined {
  const [a, b, c, d] = components;
  let rgb: [number, number, number];
  if (components.length === 1) rgb = [a, a, a];
  else if (components.length === 3) rgb = [a, b, c];
  else if (components.length === 4) {
    rgb = [(1 - a) * (1 - d), (1 - b) * (1 - d), (1 - c) * (1 - d)];
  } else return undefined;
  const byte = (v: number) =>
    Math.round(Math.min(1, Math.max(0, v)) * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${byte(rgb[0])}${byte(rgb[1])}${byte(rgb[2])}`;
}

/** The colour operator of a /DA string, as "#rrggbb"; black when it sets none. */
export function textColorFromDefaultAppearance(da: string): string | undefined {
  const match = /((?:[\d.]+\s+){1,4})(g|rg|k)(?![A-Za-z])/.exec(da);
  if (!match) return undefined;
  return toHex(match[1].trim().split(/\s+/).map(Number));
}

const ALIGNMENTS = ["left", "center", "right"] as const;

export async function readFieldStyles(
  file: File | Blob,
): Promise<Record<string, FormFieldStyle>> {
  if (file.size > STYLE_READ_MAX_BYTES) return {};
  const lib = await import("@cantoo/pdf-lib");
  const doc = await lib.PDFDocument.load(await file.arrayBuffer(), {
    ignoreEncryption: true,
    updateMetadata: false,
  });
  const styles: Record<string, FormFieldStyle> = {};
  for (const field of doc.getForm().getFields()) {
    const widget = field.acroField.getWidgets()[0];
    if (!widget) continue;
    const mk = widget.getAppearanceCharacteristics();
    const style: FormFieldStyle = {
      fillColor: mk?.getBackgroundColor() && toHex(mk.getBackgroundColor()!),
      borderColor: mk?.getBorderColor() && toHex(mk.getBorderColor()!),
      borderWidth: widget.getBorderStyle()?.getWidth(),
      textColor: textColorFromDefaultAppearance(
        field.acroField.getDefaultAppearance() ?? "",
      ),
    };
    if (field instanceof lib.PDFTextField) {
      style.textAlign = ALIGNMENTS[field.getAlignment()] ?? "left";
    }
    styles[field.getName()] = style;
  }
  return styles;
}
