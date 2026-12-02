import { normalizeTurns } from "@editor/services/markups/pageGeometry";

let turns: number[] = [];

/**
 * The `/Rotate` of each page of the document the viewer opened last, in quarter turns clockwise.
 * Revu lays a Length's caption out upright for the page as it is displayed, so where the caption
 * reads depends on it.
 */
export function rememberPageTurns(angles: Iterable<number>): void {
  turns = [...angles].map((angle) => normalizeTurns(angle / 90));
}

export function pageTurnsOf(pageIndex: number): number {
  return turns[pageIndex] ?? 0;
}

export function resetPageTurnsForTests(): void {
  turns = [];
}
