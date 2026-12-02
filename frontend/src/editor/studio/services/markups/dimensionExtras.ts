import type { CaptionPlacement } from "@editor/services/markups/markupModel";

/** What a `LineDimension` from another program says about how it is drawn, which the annotation plugin does not expose. */
export interface DimensionExtras {
  leader: number;
  extension: number;
  caption: CaptionPlacement;
}

const byName = new Map<string, DimensionExtras>();

/**
 * Leader length, extension and caption of the dimensions in a file, read from the PDF when it is
 * opened and keyed by `/NM`. Names are random per annotation, so entries of several open files
 * can share the map.
 */
export function rememberDimensionExtras(entries: Iterable<[string, DimensionExtras]>): void {
  for (const [name, extras] of entries) byName.set(name, extras);
}

export function dimensionExtrasFor(name: string): DimensionExtras | undefined {
  return byName.get(name);
}

export function resetDimensionExtrasForTests(): void {
  byName.clear();
}
