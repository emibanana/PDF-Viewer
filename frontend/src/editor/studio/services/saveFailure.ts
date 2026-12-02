import { baseName } from "@editor/services/tauriFiles";

/** What the Rust writer (`write_file_atomic`) says went wrong; `other` covers everything it could not place. */
export type SaveFailureKind =
  | "inUse"
  | "readOnly"
  | "permissionDenied"
  | "folderMissing"
  | "diskFull"
  | "pathTooLong"
  | "networkUnavailable"
  | "other";

const KINDS: ReadonlySet<string> = new Set<SaveFailureKind>([
  "inUse",
  "readOnly",
  "permissionDenied",
  "folderMissing",
  "diskFull",
  "pathTooLong",
  "networkUnavailable",
  "other",
]);

/** A failed write to disk, with the reason as the operating system gave it. */
export class SaveFileError extends Error {
  readonly kind: SaveFailureKind;
  readonly osCode: number | null;
  readonly path: string;

  constructor(kind: SaveFailureKind, path: string, detail: string, osCode: number | null = null) {
    super(detail);
    this.name = "SaveFileError";
    this.kind = kind;
    this.path = path;
    this.osCode = osCode;
  }
}

/** Turns what `invoke` rejected with into a `SaveFileError`; anything not shaped like the writer's error becomes kind `other`. */
export function toSaveFileError(rejection: unknown, path: string): SaveFileError {
  if (rejection instanceof SaveFileError) return rejection;
  if (rejection && typeof rejection === "object") {
    const { kind, osCode, detail } = rejection as { kind?: unknown; osCode?: unknown; detail?: unknown };
    if (typeof kind === "string" && KINDS.has(kind)) {
      return new SaveFileError(
        kind as SaveFailureKind,
        path,
        typeof detail === "string" ? detail : "",
        typeof osCode === "number" ? osCode : null,
      );
    }
  }
  if (rejection instanceof Error) return new SaveFileError("other", path, rejection.message);
  return new SaveFileError("other", path, typeof rejection === "string" ? rejection : "Unknown error");
}

/** Everything the failure dialog shows, as translation keys with their English text, so it stays testable without i18n. */
export interface SaveFailureDescription {
  kind: SaveFailureKind;
  /** The error type, as a short label. */
  name: Translated;
  /** What went wrong, in a few words. */
  title: Translated;
  /** What happened and what to do about it. */
  reason: Translated & { vars: Record<string, string> };
  /** The file's name. */
  fileName: string;
  /** The folder it was being written to, when known. */
  folder: string | null;
  /** The operating system's own words, for the details line. */
  system: string | null;
  osCode: number | null;
}

interface KindText {
  name: Translated;
  title: Translated;
  reason: Translated;
}

interface Translated {
  key: string;
  fallback: string;
}

/** Keys are spelled out, not built from the kind, so the unused-translation check can see each one. */
const TEXT: Record<SaveFailureKind, KindText> = {
  inUse: {
    name: { key: "saveError.inUse.name", fallback: "File in use" },
    title: { key: "saveError.inUse.title", fallback: "The file is open in another program" },
    reason: {
      key: "saveError.inUse.reason",
      fallback:
        "{{name}} can't be replaced while another program has it open, such as another PDF viewer, Word or a sync app. Close it there, then try again.",
    },
  },
  readOnly: {
    name: { key: "saveError.readOnly.name", fallback: "Read-only file" },
    title: { key: "saveError.readOnly.title", fallback: "The file is read-only" },
    reason: {
      key: "saveError.readOnly.reason",
      fallback:
        "{{name}} is marked read-only, or its location is write-protected. Clear the Read-only box in the file's properties, or save a copy under another name.",
    },
  },
  permissionDenied: {
    name: { key: "saveError.permissionDenied.name", fallback: "Permission denied" },
    title: { key: "saveError.permissionDenied.title", fallback: "No permission to save in this folder" },
    reason: {
      key: "saveError.permissionDenied.reason",
      fallback:
        "Windows does not let this account create files in {{folder}}. The folder's permissions or Controlled folder access may be blocking it. Save a copy somewhere else, or ask for write access.",
    },
  },
  folderMissing: {
    name: { key: "saveError.folderMissing.name", fallback: "Folder not found" },
    title: { key: "saveError.folderMissing.title", fallback: "The folder no longer exists" },
    reason: {
      key: "saveError.folderMissing.reason",
      fallback:
        "{{folder}} cannot be found. It may have been moved, renamed or deleted, or its drive disconnected. Save a copy somewhere else.",
    },
  },
  diskFull: {
    name: { key: "saveError.diskFull.name", fallback: "Disk full" },
    title: { key: "saveError.diskFull.title", fallback: "The disk is full" },
    reason: {
      key: "saveError.diskFull.reason",
      fallback: "There is not enough free space to write {{name}}. Free some space, or save a copy on another drive.",
    },
  },
  pathTooLong: {
    name: { key: "saveError.pathTooLong.name", fallback: "Path too long" },
    title: { key: "saveError.pathTooLong.title", fallback: "The file path is too long" },
    reason: {
      key: "saveError.pathTooLong.reason",
      fallback: "The full path of {{name}} is longer than Windows allows. Save a copy in a folder with a shorter path.",
    },
  },
  networkUnavailable: {
    name: { key: "saveError.networkUnavailable.name", fallback: "Network location unavailable" },
    title: { key: "saveError.networkUnavailable.title", fallback: "The network location is not available" },
    reason: {
      key: "saveError.networkUnavailable.reason",
      fallback: "{{folder}} is on a network drive or server that did not respond. Check the connection, then try again.",
    },
  },
  other: {
    name: { key: "saveError.other.name", fallback: "Write failed" },
    title: { key: "saveError.other.title", fallback: "The file could not be saved" },
    reason: {
      key: "saveError.other.reason",
      fallback: "{{name}} could not be written. Your changes are still open here: try again, or save a copy somewhere else.",
    },
  },
};

function folderOf(path: string): string | null {
  const cut = Math.max(path.lastIndexOf("\\"), path.lastIndexOf("/"));
  return cut > 0 ? path.slice(0, cut) : null;
}

/** Describes `error` for the user. `fallbackName` names the file when the error does not carry a path. */
export function describeSaveFailure(error: unknown, fallbackName: string): SaveFailureDescription {
  const failure = error instanceof SaveFileError ? error : null;
  const kind = failure?.kind ?? "other";
  const path = failure?.path ?? "";
  const fileName = path ? baseName(path) : fallbackName;
  const folder = folderOf(path);
  const system = failure ? failure.message : error instanceof Error ? error.message : typeof error === "string" ? error : null;
  return {
    kind,
    name: TEXT[kind].name,
    title: TEXT[kind].title,
    reason: { ...TEXT[kind].reason, vars: { name: fileName, folder: folder ?? "the folder" } },
    fileName,
    folder,
    system: system || null,
    osCode: failure?.osCode ?? null,
  };
}
