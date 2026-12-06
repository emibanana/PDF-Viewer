const byName = new Map<string, string>();

/**
 * Text boxes (FreeText) whose file draws no background although they carry a colour (`/C`), keyed
 * by `/NM` to that colour as `#rrggbb`. Viewers that draw the appearance stream show the text
 * alone; the annotation plugin would fill the box with `/C`, which Foxit-style typewriter text
 * writes as black and so hides its own text.
 */
export function rememberUnfilledTextBoxes(entries: Iterable<[string, string]>): void {
  for (const [name, colour] of entries) byName.set(name, colour);
}

/** True while the box still has the colour the file gave it, so nothing should be painted behind its text. */
export function isFileColourUnpainted(name: string, colour: string | undefined): boolean {
  const loaded = byName.get(name);
  return loaded !== undefined && (colour ?? "").toLowerCase() === loaded;
}

export function resetUnfilledTextBoxesForTests(): void {
  byName.clear();
}
