import { useEffect, useMemo } from "react";
import { useAnnotationCapability } from "@embedpdf/plugin-annotation/react";
import { useScrollCapability } from "@embedpdf/plugin-scroll/react";
import { useRedactionCapability } from "@embedpdf/plugin-redaction/react";
import { useAllFiles } from "@editor/contexts/FileContext";
import { getFormFillFileId, isStirlingFile } from "@editor/types/fileContext";
import { registerCloudTools } from "@editor/components/viewer/markups/cloudTools";
import { registerMeasureTools } from "@editor/components/viewer/markups/measureTools";
import { registerUprightStampTools } from "@editor/components/viewer/markups/uprightStampTools";
import { bindAnnotationBridge } from "@editor/services/markups/annotationBridge";
import {
  copySelectedMarkups,
  cutSelectedMarkups,
  hasMarkupClipboard,
  pasteMarkups,
} from "@editor/services/markups/markupClipboard";
import {
  activeToolId,
  applyToolLock,
  armAnyTool,
  bindMarkupController,
  deleteMarkups,
  disarmTool,
  getMarkupSelection,
  getSelectedMarkups,
  isMeasureToolArmed,
} from "@editor/services/markups/markupController";
import { registerCalloutTool } from "@editor/components/viewer/markups/calloutCreateTool";
import { isCloudToolId } from "@editor/services/markups/cloudModel";
import { isMeasureToolId } from "@editor/services/markups/markupModel";
import { isToolLockKey, shortcutFor } from "@editor/services/markups/toolShortcuts";
import { showReaderNavTab } from "@editor/utils/readerNavStore";
import { attachMarkupSync, attachMarkupUiSync } from "@editor/services/markups/markupSync";
import { getMarkupsUiState, subscribeMarkupsUi, toggleToolLock } from "@editor/services/markups/markupsUiStore";
import { cancelMeasureDraft } from "@editor/services/markups/measureDraft";
import { getCutoutTarget, stopCutouts } from "@editor/services/markups/cutoutStore";
import { setSnapSource } from "@editor/services/markups/snapStore";
import { editNewTextBoxes } from "@editor/services/markups/textEditStore";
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

/** Arms the tool a shortcut names; measurement and cloud tools also bring up the Measure panel, where their properties are. */
function armFromShortcut(toolId: string): void {
  if (toolId === "select") {
    cancelMeasureDraft();
    armAnyTool(null);
    return;
  }
  if (activeToolId() === toolId) return;
  cancelMeasureDraft();
  if (armAnyTool(toolId) && (isMeasureToolId(toolId) || isCloudToolId(toolId))) showReaderNavTab("measure");
}

/**
 * Registers the measurement tools, keeps `/Contents` in step with the geometry and page
 * scale, mirrors selection and the armed tool into the markups UI store, and binds the
 * controller the panels use. Single-key shortcuts arm tools (see `toolShortcuts.ts`) and
 * Shift+K toggles tool lock. Esc abandons the measurement being drawn; with none in progress it
 * disarms the tool.
 */
export function useMarkupTools({ enabled, file }: MarkupToolsSource): void {
  const { provides: annotation } = useAnnotationCapability();
  const { provides: scroll } = useScrollCapability();
  const { provides: redaction } = useRedactionCapability();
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
    registerUprightStampTools(annotation);
    registerCalloutTool(annotation);
    (window as any).__annot = annotation;
    const stopTextEditing = editNewTextBoxes(annotation);
    bindAnnotationBridge(annotation);
    applyStoredToolDefaults();
    const stopSync = attachMarkupSync(annotation);
    const stopUiSync = attachMarkupUiSync(annotation);
    bindMarkupController({ annotation, scroll: scroll ?? null, redaction: redaction ?? null });
    let locked = getMarkupsUiState().toolLock;
    applyToolLock(locked);
    const stopLockSync = subscribeMarkupsUi(() => {
      const { armedToolId } = getMarkupsUiState();
      if (getCutoutTarget() && armedToolId !== "measureArea" && armedToolId !== "measureVolume") stopCutouts();
      const next = getMarkupsUiState().toolLock;
      if (next === locked) return;
      locked = next;
      applyToolLock(next);
    });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isTypingTarget(event.target)) return;
      if (event.key === "Escape") {
        if (cancelMeasureDraft()) return;
        if (getCutoutTarget()) {
          stopCutouts();
          return;
        }
        if (isMeasureToolArmed(getMarkupsUiState().armedToolId)) disarmTool();
        else if (activeToolId()) armAnyTool(null);
        return;
      }
      if (isToolLockKey(event)) {
        event.preventDefault();
        toggleToolLock();
        return;
      }
      const shortcut = shortcutFor(event);
      if (shortcut) {
        event.preventDefault();
        armFromShortcut(shortcut.toolId);
        return;
      }
      if ((event.key === "Delete" || event.key === "Backspace") && !(event.ctrlKey || event.metaKey || event.altKey)) {
        const selected = getSelectedMarkups();
        if (selected.length === 0) return;
        event.preventDefault();
        deleteMarkups(selected.map(({ pageIndex, id }) => ({ pageIndex, id })));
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
      stopLockSync();
      bindMarkupController(null);
      bindAnnotationBridge(null);
      stopUiSync();
      stopSync();
      stopTextEditing();
    };
  }, [enabled, annotation, scroll, redaction, fileKey]);
}
