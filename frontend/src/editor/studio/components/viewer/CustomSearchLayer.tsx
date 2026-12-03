import { useMemo } from "react";
import { useDocumentState } from "@embedpdf/core/react";
import { useViewer } from "@editor/contexts/ViewerContext";
import { SEARCH_CONSTANTS } from "@editor/components/viewer/constants/search";
import { useReaderNav } from "@editor/utils/readerNavStore";
import { useSearchState } from "@editor/services/search/searchStore";

interface SearchLayerProps {
  documentId?: string;
  pageIndex: number;
  scale?: number;
  highlightColor?: string;
  activeHighlightColor?: string;
  opacity?: number;
  padding?: number;
  borderRadius?: number;
}

const { BACKGROUND, ACTIVE_BACKGROUND, OPACITY } = SEARCH_CONSTANTS.HIGHLIGHT_COLORS;

/**
 * Shadows core's layer, which drew the results of the embedded search plugin; the Search panel
 * runs its own search (`searchStore`), so this draws that one's hits. Marks every hit of the
 * viewer's file on the page while the Search panel is open, the one jumped to in the active colour.
 */
export function CustomSearchLayer({
  documentId = "",
  pageIndex,
  scale: scaleProp,
  highlightColor = BACKGROUND,
  activeHighlightColor = ACTIVE_BACKGROUND,
  opacity = OPACITY,
  padding = SEARCH_CONSTANTS.UI.HIGHLIGHT_PADDING,
  borderRadius = 4,
}: SearchLayerProps) {
  const scale = useDocumentState(documentId)?.scale ?? scaleProp ?? 1;
  const { activeFileId } = useViewer();
  const { open, tab } = useReaderNav();
  const results = useSearchState((state) => state.results);
  const activeHitId = useSearchState((state) => state.activeHitId);
  const showing = open && tab === "search";

  const hits = useMemo(
    () =>
      showing
        ? results
            .filter((result) => result.key === activeFileId)
            .flatMap((result) => result.hits)
            .filter((hit) => hit.pageIndex === pageIndex)
        : [],
    [showing, results, activeFileId, pageIndex],
  );

  if (!hits.length) return null;

  return (
    <div
      style={{ position: "absolute", top: 0, left: 0, width: "100%", height: "100%", pointerEvents: "none", zIndex: 10 }}
      data-testid="search-highlights"
    >
      {hits.map((hit) =>
        hit.rects.map((rect, index) => (
          <div
            key={`${hit.id}:${index}`}
            style={{
              position: "absolute",
              top: rect.y * scale - padding,
              left: rect.x * scale - padding,
              width: rect.width * scale + padding * 2,
              height: rect.height * scale + padding * 2,
              backgroundColor: hit.id === activeHitId ? activeHighlightColor : highlightColor,
              opacity,
              borderRadius,
              pointerEvents: "none",
            }}
          />
        )),
      )}
    </div>
  );
}
