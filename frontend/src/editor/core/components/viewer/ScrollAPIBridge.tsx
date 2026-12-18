import { useLayoutEffect, useRef } from "react";
import { useScroll } from "@embedpdf/plugin-scroll/react";
import { useDocumentState } from "@embedpdf/core/react";
import type { PdfDestinationObject } from "@embedpdf/models";
import { destinationTop } from "@editor/components/viewer/destinationScroll";
import type { ScrollAPIWrapper } from "@editor/contexts/viewer/viewerBridges";
import { useViewer } from "@editor/contexts/ViewerContext";
import { useActiveDocumentId } from "@editor/components/viewer/useActiveDocumentId";
import { useDocumentReady } from "@editor/components/viewer/hooks/useDocumentReady";

/**
 * Connects the PDF scroll plugin to the shared ViewerContext.
 */
export function ScrollAPIBridge() {
  const activeDocumentId = useActiveDocumentId();
  const documentReady = useDocumentReady();

  // Don't render the inner component until we have a valid document ID and document is ready
  if (!activeDocumentId || !documentReady) {
    return null;
  }

  return (
    <ScrollAPIBridgeInner
      key={activeDocumentId}
      documentId={activeDocumentId}
    />
  );
}

function ScrollAPIBridgeInner({ documentId }: { documentId: string }) {
  const { provides: scroll, state: scrollState } = useScroll(documentId);
  const { registerBridge, triggerImmediateScrollUpdate } = useViewer();

  // Keep scroll ref updated to avoid re-running effect when object reference changes
  const scrollRef = useRef(scroll);
  useLayoutEffect(() => {
    scrollRef.current = scroll;
  }, [scroll]);

  const documentState = useDocumentState(documentId);
  const pagesRef = useRef(documentState?.document?.pages);
  pagesRef.current = documentState?.document?.pages;

  // Extract primitive values to avoid dependency on object references
  const currentPage = scrollState?.currentPage;
  const totalPages = scrollState?.totalPages;

  // Publish state without unregistering; cleanup runs on unmount only.
  useLayoutEffect(() => {
    const currentScroll = scrollRef.current;
    if (
      currentScroll &&
      currentPage !== undefined &&
      totalPages !== undefined
    ) {
      // Trigger immediate update for responsive UI
      triggerImmediateScrollUpdate(currentPage, totalPages);

      const api: ScrollAPIWrapper = {
        scrollToPage: (options) => currentScroll.scrollToPage(options),
        scrollToPreviousPage: () => currentScroll.scrollToPreviousPage(),
        scrollToNextPage: () => currentScroll.scrollToNextPage(),
        scrollToDestination: (destination: PdfDestinationObject) => {
          const pageHeight =
            pagesRef.current?.[destination.pageIndex]?.size.height;
          const top = pageHeight
            ? destinationTop(destination, pageHeight)
            : undefined;
          currentScroll.scrollToPage({
            pageNumber: destination.pageIndex + 1,
            pageCoordinates: top === undefined ? undefined : { x: 0, y: top },
            behavior: "instant",
          });
        },
      };
      registerBridge("scroll", { state: { currentPage, totalPages }, api });
    }
  }, [currentPage, totalPages, registerBridge, triggerImmediateScrollUpdate]);

  useLayoutEffect(() => {
    return () => {
      registerBridge("scroll", null);
    };
  }, [registerBridge]);

  return null;
}
