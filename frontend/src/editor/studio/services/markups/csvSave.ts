import { showSaveDialog } from "@editor/services/localFileSaveService";
import { isTauriRuntime, writeBlobToPath } from "@editor/services/tauriFiles";

export type CsvSaveResult = { status: "saved"; path?: string } | { status: "cancelled" };

/** What the save dialog filters on and how the browser names the download. */
export interface ExportFileType {
  name: string;
  extension: string;
}

export const CSV_FILE: ExportFileType = { name: "CSV", extension: "csv" };
export const XLSX_FILE: ExportFileType = { name: "Excel workbook", extension: "xlsx" };

/**
 * Writes `blob` through the native save dialog in the desktop app, or as a browser download in a
 * plain browser tab. Rejects when the file cannot be written; cancelling the dialog is a result.
 */
export async function saveExportFile(blob: Blob, fileName: string, type: ExportFileType): Promise<CsvSaveResult> {
  if (!isTauriRuntime()) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    return { status: "saved" };
  }
  const path = await showSaveDialog(fileName, undefined, { name: type.name, extensions: [type.extension] });
  if (!path) return { status: "cancelled" };
  await writeBlobToPath(blob, path);
  return { status: "saved", path };
}

export function saveCsvFile(csv: string, fileName: string): Promise<CsvSaveResult> {
  return saveExportFile(new Blob([csv], { type: "text/csv;charset=utf-8" }), fileName, CSV_FILE);
}
