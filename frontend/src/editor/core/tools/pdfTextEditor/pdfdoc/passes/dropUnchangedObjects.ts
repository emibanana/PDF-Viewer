/**
 * PDFium's incremental save writes again every object it loaded, so a signed
 * scan gains a second copy of each page picture it showed. This drops the
 * streams of the new revision that say what the original already says.
 */
import { RawPdf } from "@editor/tools/pdfTextEditor/pdfdoc/raw";
import {
  appendRevision,
  type RevisionObject,
} from "@editor/tools/pdfTextEditor/pdfdoc/revision";

const TOKEN =
  /<<|>>|\[|\]|\((?:\\[^]|[^\\()])*\)|<[0-9A-Fa-f\s]*>|\/[^\s/<>[\]()]*|[^\s/<>[\]()]+/g;

// A dictionary as text that ignores spacing and key order, which PDFium changes.
function canonical(source: string): string {
  const tokens = source.match(TOKEN) ?? [];
  let at = 0;
  const value = (): string => {
    const token = tokens[at++];
    if (token !== "<<" && token !== "[") return token;
    const close = token === "<<" ? ">>" : "]";
    const items: string[] = [];
    while (at < tokens.length && tokens[at] !== close)
      items.push(token === "<<" ? `${value()} ${value()}` : value());
    at++;
    if (token === "<<") items.sort();
    return `${token}${items.join(" ")}${close}`;
  };
  return value();
}

function sameStream(before: RawPdf, after: RawPdf, num: number): boolean {
  const a = before.objectExtent(num);
  const b = after.objectExtent(num);
  if (!a?.stream || !b?.stream) return false;
  const length = a.stream.end - a.stream.start;
  if (length !== b.stream.end - b.stream.start) return false;
  if (
    before.src.slice(a.stream.start, a.stream.end) !==
    after.src.slice(b.stream.start, b.stream.end)
  )
    return false;
  return (
    canonical(before.src.slice(a.start, a.dictEnd)) ===
    canonical(after.src.slice(b.start, b.dictEnd))
  );
}

/** `saved` must be `original` with one or more revisions appended; returns it as is when nothing can be dropped. */
export async function dropUnchangedObjects(
  saved: Uint8Array,
  original: Uint8Array,
): Promise<Uint8Array> {
  const before = await RawPdf.parse(original);
  const after = await RawPdf.parse(saved);
  if (!before || !after || after.encrypted) return saved;
  // Cross-reference streams stay behind: the revision written below brings its own.
  const xrefs = [...after.src.matchAll(/startxref\s+(\d+)/g)].map((m) => +m[1]);
  const objects: RevisionObject[] = [];
  let dropped = 0;
  for (const num of after.objectNumbers()) {
    const start = after.bodyOffset(num);
    if (start < original.length) continue;
    if (xrefs.some((at) => start > at && start - at < 24)) continue;
    if (sameStream(before, after, num)) {
      dropped++;
      continue;
    }
    const end = after.objectExtent(num)?.end ?? -1;
    if (end < 0) return saved;
    objects.push({ num, body: saved.subarray(start, end) });
  }
  if (dropped === 0) return saved;
  return appendRevision(before, objects) ?? saved;
}
