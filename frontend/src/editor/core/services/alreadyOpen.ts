// Opening a file that is already open asks what the user meant instead of loading
// a second copy. The prompt is a store a host dialog subscribes to.
import { useSyncExternalStore } from "react";
import { pendingFilePathMappings } from "@editor/services/pendingFilePathMappings";
import type { FileId } from "@editor/types/file";
import { createQuickKey } from "@editor/types/fileContext";
import type { StirlingFileStub } from "@editor/types/fileContext";

let prompted: FileId | null = null;
const listeners = new Set<() => void>();

export function setAlreadyOpenPrompt(fileId: FileId | null): void {
  prompted = fileId;
  for (const listener of [...listeners]) listener();
}

export function useAlreadyOpenPrompt(): FileId | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => prompted,
  );
}

type RevealElsewhere = (path: string) => Promise<boolean>;

let revealElsewhere: RevealElsewhere = async () => false;

/** The desktop host's way to bring forward another window that has a path open. */
export function setRevealElsewhere(reveal: RevealElsewhere): void {
  revealElsewhere = reveal;
}

const spelled = (path: string) => path.replace(/\\/g, "/").toLowerCase();

export function findOpenByPath(
  stubs: StirlingFileStub[],
  path: string,
): StirlingFileStub | undefined {
  return stubs.find(
    (stub) =>
      !!stub.localFilePath && spelled(stub.localFilePath) === spelled(path),
  );
}

/**
 * The files the user picked or dropped that are not open yet. One open in
 * another window brings that window forward. When nothing new is left and one
 * is open here, the prompt is raised for it.
 */
export async function withoutAlreadyOpen(
  files: File[],
  openStubs: StirlingFileStub[],
): Promise<File[]> {
  const fresh: File[] = [];
  let repeated: FileId | null = null;
  for (const file of files) {
    const path = await pendingFilePathMappings.get(file);
    // The path outlives edits, which change the quick key; bytes without a path
    // can only be matched by it.
    const open = path
      ? findOpenByPath(openStubs, path)
      : openStubs.find((stub) => stub.quickKey === createQuickKey(file));
    if (open) repeated ??= open.id;
    else if (!path || !(await revealElsewhere(path))) fresh.push(file);
  }
  if (fresh.length === 0 && repeated) setAlreadyOpenPrompt(repeated);
  return fresh;
}
