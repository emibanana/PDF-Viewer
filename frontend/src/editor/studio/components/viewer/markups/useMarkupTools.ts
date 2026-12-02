import { useEffect, useMemo } from "react";
import { useAnnotationCapability } from "@embedpdf/plugin-annotation/react";
import { useScrollCapability } from "@embedpdf/plugin-scroll/react";
import { useAllFiles } from "@editor/contexts/FileContext";
import { getFormFillFileId, isStirlingFile } from "@editor/types/fileContext";
import { registerCalloutAppearanceTool } from "@editor/components/viewer/markups/calloutTool";
import { registerCloudTools } from "@editor/components/viewer/markups/cloudTools";
import { registerMeasureTools } from "@editor/components/viewer/markups/measureTools";
import { bindAnnotationBridge } from "@editor/services/markups/annotationBridge";
import {
  copySelectedMarkups,
  cutSelectedMarkups,
  hasMarkupClipboard,
  pasteMarkups,
} from "@editor/services/markups/markupClipboard";
import {
  bindMarkupController,
  disarmTool,
  getMarkupSelection,
  isMeasureToolArmed,
} from "@editor/services/markups/markupController";
import { attachMarkupSync, attachMarkupUiSync } from "@editor/services/markups/markupSync";
import { getMarkupsUiState } from "@editor/services/markups/markupsUiStore";
import { cancelMeasureDraft } from "@editor/services/markups/measureDraft";
import { setSnapSource } from "@editor/services/markups/snapStore";
import { applyStoredToolDefaults } from "@editor/services/markups/toolDefaults";
import {
  aliasFileKey,
  getActiveFileKey,
  getPageScale,
  seedPageScalesFromFile,
  setActiveFileKey,
} from "@editor/services/markups/pageScaleStore";

/** Same shape as core's seam hook takes. */
export interface MarkupToolsSource {
  enabled: boolean;
  file: File | Blob | null | undefined;
}

/**
 * The key the open file's page scales are kept under: its lineage root, which stays the same
 * across saved versions, so a scale set before a save is still there after it.
 */
function useScaleFileKey(file: MarkupToolsSource["file"]): string | null {
  const { fileStubs } = useAllFiles();
  return useMemo(() => {
    if (!file) return null;
    if (!isStirlingFile(file)) return getFormFillFileId(file);
    const stub = fileStubs.find(({ id }) => id === file.fileId);
    return stub?.originalFileId ?? file.fileId;
  }, [file, fileStubs]);
}

function isTypingTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
}

/**
 * Registers the measurement tools, keeps `/Contents` in step with the geometry and page
 * scale, mirrors selection and the armed tool into the markups UI store, and binds the
 * controller the panels use. Esc abandons the measurement being drawn; with none in progress it
 * disarms the tool.
 */
export function useMarkupTools({ enabled, file }: MarkupToolsSource): void {
  const { provides: annotation } = useAnnotationCapability();
  const { provides: scroll } = useScrollCapability();
  const fileKey = useScaleFileKey(file);

  useEffect(() => {
    if (!enabled || !fileKey) return undefined;
    setActiveFileKey(fileKey);
    if (file && isStirlingFile(file)) aliasFileKey(file.fileId, fileKey);
    if (file) void seedPageScalesFromFile(fileKey, file);
    setSnapSource(file ?? null);
    return () => {
      setActiveFileKey(null);
      setSnapSource(null);
    };
  }, [enabled, fileKey, file]);

  useEffect(() => {
    if (!enabled || !annotation) return undefined;
    registerMeasureTools(annotation, (pageIndex) => getPageScale(getActiveFileKey(), pageIndex));
    registerCloudTools(annotation);
    registerCalloutAppearanceTool(annotation);
    bindAnnotationBridge(annotation);
    applyStoredToolDefaults();
    const stopSync = attachMarkupSync(annotation);
    const stopUiSync = attachMarkupUiSync(annotation);
    bindMarkupController({ annotation, scroll: scroll ?? null });
    const onKeyDown = (event: KeyboardEvent) => {
      if (isTypingTarget(event.target)) return;
      if (event.key === "Escape") {
        if (cancelMeasureDraft()) return;
        if (isMeasureToolArmed(getMarkupsUiState().armedToolId)) disarmTool();
        return;
      }
      if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return;
      const key = event.key.toLowerCase();
      if ((key === "c" || key === "x") && getMarkupSelection().length > 0) {
        event.preventDefault();
        void (key === "c" ? copySelectedMarkups() : cutSelectedMarkups());
      } else if (key === "v" && hasMarkupClipboard()) {
        event.preventDefault();
        pasteMarkups();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      bindMarkupController(null);
      bindAnnotationBridge(null);
      stopUiSync();
      stopSync();
    };
  }, [enabled, annotation, scroll, fileKey]);
}
