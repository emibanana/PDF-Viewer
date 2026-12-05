/**
 * An unprotected copy of an encrypted PDF: opens it with the first of `passwords` (then the
 * empty password) that works and rewrites it without encryption.
 *
 * Core has no PDF writer, so this version always throws; studio replaces it with the
 * client-side one.
 */
export async function decryptPdf(
  _passwords: (string | undefined)[],
  _file: File,
): Promise<File> {
  throw new Error("Removing a password is not available in this build.");
}
