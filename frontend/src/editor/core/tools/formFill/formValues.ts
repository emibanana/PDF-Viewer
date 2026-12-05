/**
 * How form values are held in the string-valued FormValuesStore.
 *
 * Multi-select values are a JSON array rather than a comma list: an option such as
 * "Smith, John" would otherwise split into two selections.
 */

export function encodeMultiValue(values: readonly string[]): string {
  return values.length === 0 ? "" : JSON.stringify(values);
}

/** Inverse of encodeMultiValue. Anything that is not a JSON string array is one selection. */
export function decodeMultiValue(value: string): string[] {
  if (!value) return [];
  if (value.startsWith("[")) {
    try {
      const parsed: unknown = JSON.parse(value);
      if (Array.isArray(parsed) && parsed.every((v) => typeof v === "string")) {
        return parsed;
      }
    } catch {
      /* not an encoded list */
    }
  }
  return [value];
}

/**
 * The value each radio widget stands for, in widget order.
 *
 * A widget's export value is used when it is present and unique within the field; the
 * widget's index (as a string) otherwise, so widgets that cannot be told apart by their
 * export value still can by position. Extraction and filling must both go through this.
 */
export function resolveRadioValues(
  exportValues: ReadonlyArray<string | undefined>,
): string[] {
  const counts = new Map<string, number>();
  for (const v of exportValues) {
    if (v) counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  return exportValues.map((v, i) => (v && counts.get(v) === 1 ? v : String(i)));
}

/** Text shown for a field's value in an export: selections of a multi-select joined by "; ". */
export function exportCellText(
  field: { type: string; multiSelect: boolean },
  value: string,
): string {
  if (field.type === "listbox" && field.multiSelect) {
    return decodeMultiValue(value).join("; ");
  }
  return value;
}
