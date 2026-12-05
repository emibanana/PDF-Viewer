import { decryptPdfs } from "@editor/services/pdfEdit/security";

/** Client-side replacement for the core `decryptPdf`; throws when no password opens the file. */
export async function decryptPdf(passwords: (string | undefined)[], file: File): Promise<File> {
  const [decrypted] = await decryptPdfs(passwords, [file]);
  return decrypted;
}
