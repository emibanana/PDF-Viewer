/**
 * What FormFillContext needs from a form engine. PdfiumFormProvider is the only
 * implementation; the interface stays so the context can be tested with a stub.
 */
import type { FormField } from "@editor/tools/formFill/types";

export interface IFormDataProvider {
  /** Identifier for debugging and logging. */
  readonly name: string;

  /** Extract form fields with their widget coordinates from a PDF. */
  fetchFields(file: File | Blob): Promise<FormField[]>;

  /**
   * Apply filled values to a PDF and return the resulting PDF blob.
   * @param values - field name → value, in the encoding of FormField.value
   * @param flatten - burn the values into the pages and drop the form
   * @param fields - the fields as fetchFields returned them; fill needs their option
   *   export values and radio widget values to translate a value back to a widget
   */
  fillForm(
    file: File | Blob,
    values: Record<string, string>,
    flatten: boolean,
    fields?: readonly FormField[],
  ): Promise<Blob>;
}
