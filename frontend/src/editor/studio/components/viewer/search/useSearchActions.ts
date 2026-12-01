import { useCallback, useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useAllFiles, useFileActions } from "@editor/contexts/FileContext";
import { useViewer } from "@editor/contexts/ViewerContext";
import { useNavigationActions } from "@editor/contexts/NavigationContext";
import { useFileHandler } from "@editor/hooks/useFileHandler";
import { pendingFilePathMappings } from "@editor/services/pendingFilePathMappings";
import { isTauriRuntime, readPathAsFile } from "@editor/services/tauriFiles";
import { createQuickKey } from "@editor/types/fileContext";
import { addTextMarkups, scrollToPageRect, type TextMarkupKind } from "@editor/services/markups/markupController";
import type { SearchSource } from "@editor/services/search/searchRunner";
import { allHits, getSearchState, setActiveHit, startSearch, type SearchScope } from "@editor/services/search/searchStore";

interface SiblingPdf {
  name: string;
  path: string;
}

const PATH_KEY_PREFIX = "path:";
const SCROLL_RETRY_MS = 150;
const SCROLL_GIVE_UP_MS = 4000;
/** The viewer needs a moment after a file switch before its plugins belong to the new file. */
const FILE_SWITCH_SETTLE_MS = 400;

const samePath = (a?: string | null, b?: string | null) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

/**
 * Everything the search panel does that touches the open files or the viewer: building the
 * sources for a scope, jumping to a hit (opening its file first when needed), and marking hits.
 */
export function useSearchActions() {
  const { files, fileStubs } = useAllFiles();
  const { actions } = useFileActions();
  const { addFiles } = useFileHandler();
  const navActions = useNavigationActions().actions;
  const { activeFileId, setActiveFileId } = useViewer();
  const activeFileIdRef = useRef(activeFileId);
  useEffect(() => {
    activeFileIdRef.current = activeFileId;
  }, [activeFileId]);

  const activeStub = fileStubs.find((stub) => (stub.id as string) === activeFileId);
  const activePath = activeStub?.localFilePath ?? null;
  const canSearchFolder = isTauriRuntime() && !!activePath;

  const openSources = useCallback((): SearchSource[] => {
    return files.map((file, index) => {
      const stub = fileStubs[index];
      const id = stub.id as string;
      return {
        key: id,
        name: stub.name,
        fingerprint: `${id}|${file.size}|${file.lastModified}`,
        readBytes: () => file.arrayBuffer(),
      };
    });
  }, [files, fileStubs]);

  const sourcesFor = useCallback(
    async (scope: SearchScope): Promise<SearchSource[]> => {
      const open = openSources();
      if (scope === "open") return open;
      const active = open.filter((source) => source.key === activeFileId);
      if (scope === "file" || !activePath) return active;
      const siblings = await invoke<SiblingPdf[]>("list_sibling_pdfs", { path: activePath }).catch(() => []);
      const sources: SearchSource[] = [];
      for (const sibling of siblings) {
        const index = fileStubs.findIndex((stub) => samePath(stub.localFilePath, sibling.path));
        if (index >= 0) {
          sources.push(open[index]);
          continue;
        }
        sources.push({
          key: `${PATH_KEY_PREFIX}${sibling.path}`,
          name: sibling.name,
          fingerprint: `${sibling.path}|${Date.now()}`,
          readBytes: async () => (await readPathAsFile(sibling.path)).arrayBuffer(),
        });
      }
      return sources;
    },
    [openSources, activeFileId, activePath, fileStubs],
  );

  const search = useCallback(async () => {
    await startSearch(await sourcesFor(getSearchState().scope));
  }, [sourcesFor]);

  const openFileFromPath = useCallback(
    async (path: string): Promise<string | null> => {
      try {
        const file = await readPathAsFile(path);
        pendingFilePathMappings.set(file, path);
        const added = await addFiles([file], { selectFiles: true });
        const key = createQuickKey(file);
        for (const stirlingFile of added) {
          if (stirlingFile.quickKey === key) {
            actions.updateStirlingFileStub(stirlingFile.fileId, { localFilePath: path, isDirty: false });
            return stirlingFile.fileId;
          }
        }
      } catch (error) {
        console.error("Could not open", path, error);
      }
      return null;
    },
    [addFiles, actions],
  );

  const jumpToHit = useCallback(
    async (hitId: string) => {
      const hit = allHits(getSearchState().results).find((candidate) => candidate.id === hitId);
      if (!hit) return;
      setActiveHit(hit.id);
      let fileId = hit.sourceKey;
      if (fileId.startsWith(PATH_KEY_PREFIX)) {
        const opened = await openFileFromPath(fileId.slice(PATH_KEY_PREFIX.length));
        if (!opened) return;
        fileId = opened;
      }
      const switching = activeFileIdRef.current !== fileId;
      if (switching) setActiveFileId(fileId);
      navActions.setWorkbench("viewer");
      const target = hit.rects[0] ?? { x: 0, y: 0, width: 0, height: 0 };
      const startedAt = Date.now();
      const attempt = () => {
        const ready = activeFileIdRef.current === fileId;
        if (ready && scrollToPageRect(hit.pageIndex, target)) return;
        if (Date.now() - startedAt < SCROLL_GIVE_UP_MS) setTimeout(attempt, SCROLL_RETRY_MS);
      };
      setTimeout(attempt, switching ? FILE_SWITCH_SETTLE_MS : 0);
    },
    [openFileFromPath, setActiveFileId, navActions],
  );

  /** Marks the ticked hits that are in the open file; hits in other files are counted as skipped. */
  const markChecked = useCallback(
    (kind: TextMarkupKind): { added: number; skipped: number } => {
      const { results, checked } = getSearchState();
      const byPage = new Map<number, { x: number; y: number; width: number; height: number }[][]>();
      let skipped = 0;
      for (const hit of allHits(results)) {
        if (!checked.has(hit.id)) continue;
        if (hit.sourceKey !== activeFileIdRef.current) {
          skipped++;
          continue;
        }
        const onPage = byPage.get(hit.pageIndex) ?? [];
        onPage.push(hit.rects);
        byPage.set(hit.pageIndex, onPage);
      }
      const targets = [...byPage].flatMap(([pageIndex, hits]) => hits.map((rects) => ({ pageIndex, rects })));
      return { added: addTextMarkups(kind, targets), skipped };
    },
    [],
  );

  return { search, jumpToHit, markChecked, canSearchFolder, activeFileId };
}
