/**
 * Values typed into form fields reach the document only when applied, so every
 * export of the viewer's live document has to fill them in. The form context
 * registers the filler while it holds unapplied values.
 */
type Fill = (pdf: Blob) => Promise<Blob>;

let pending: Fill | null = null;

export function setPendingFormFill(fill: Fill | null): void {
  pending = fill;
}

export async function withPendingFormValues(
  bytes: ArrayBuffer,
): Promise<ArrayBuffer> {
  if (!pending) return bytes;
  const filled = await pending(new Blob([bytes], { type: "application/pdf" }));
  return filled.arrayBuffer();
}
