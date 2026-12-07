import { useLayoutEffect, useRef } from "react";
import { usePrintCapability } from "@embedpdf/plugin-print/react";
import { useViewer } from "@editor/contexts/ViewerContext";
import { useDocumentReady } from "@editor/components/viewer/hooks/useDocumentReady";
import { printPdfExternally, printsExternally } from "@editor/services/printExternal";

export interface PrintAPIBridgeProps {
  file?: File | Blob;
  url?: string | null;
  fileName?: string;
  canPrint?: boolean;
}

/**
 * Connects the PDF print plugin to the shared ViewerContext.
 */
export function PrintAPIBridge({ canPrint = false }: PrintAPIBridgeProps) {
  const { provides: print } = usePrintCapability();
  const { registerBridge, exportActions } = useViewer();
  const exportRef = useRef(exportActions);
  exportRef.current = exportActions;
  const documentReady = useDocumentReady();

  const allowed = useRef(canPrint);
  allowed.current = canPrint;

  useLayoutEffect(() => {
    if (print && documentReady && canPrint) {
      registerBridge("print", {
        state: {},
        api: {
          print: () => {
            if (!allowed.current) return;
            if (printsExternally() && exportRef.current?.saveAsCopy) {
              void exportRef.current
                .saveAsCopy()
                .then((bytes) => bytes && printPdfExternally(bytes))
                .catch((error: unknown) => console.error("Print failed:", error));
              return;
            }
            print.print();
          },
        },
      });
    }

    return () => {
      registerBridge("print", null);
    };
  }, [print, documentReady, registerBridge, canPrint]);

  return null;
}
