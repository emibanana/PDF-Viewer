/**
 * FormFieldOverlay — Renders interactive HTML form widgets on top of a PDF page.
 *
 * This layer is placed inside the renderPage callback of the EmbedPDF Scroller,
 * similar to how AnnotationLayer, RedactionLayer, and LinkLayer work.
 *
 * It reads the form field coordinates (in un-rotated CSS space, top-left origin)
 * and scales them using the document scale from EmbedPDF.
 *
 * Each widget renders an appropriate HTML input (text, checkbox, dropdown, etc.)
 * that synchronises bidirectionally with FormFillContext values.
 *
 * Coordinate handling:
 * The provider outputs widget coordinates in un-rotated PDF space (y-flipped to CSS
 * upper-left origin).
 * The <Rotate> component (which wraps this overlay along with page tiles)
 * handles visual rotation via CSS transforms — same as TilingLayer,
 * AnnotationLayer, and LinkLayer.
 */
import React, { useCallback, useMemo, memo } from "react";
import { useTranslation } from "react-i18next";
import { useDocumentState } from "@embedpdf/core/react";
import {
  useFormFill,
  useFieldValue,
} from "@editor/tools/formFill/FormFillContext";
import { useViewer } from "@editor/contexts/ViewerContext";
import { openExternalTab } from "@editor/platform/openExternalTab";
import {
  decodeMultiValue,
  encodeMultiValue,
} from "@editor/tools/formFill/formValues";
import type {
  FormField,
  WidgetCoordinates,
  ButtonAction,
} from "@editor/tools/formFill/types";

interface WidgetInputProps {
  field: FormField;
  widget: WidgetCoordinates;
  isActive: boolean;
  error?: string;
  scaleX: number;
  scaleY: number;
  onFocus: (fieldName: string) => void;
  onChange: (fieldName: string, value: string) => void;
  onButtonClick: (field: FormField, action?: ButtonAction | null) => void;
  /** True while the structural editor owns the page, so widgets show but do not respond. */
  editing: boolean;
}

/**
 * WidgetInput subscribes to its own field value via useSyncExternalStore,
 * so it only re-renders when its specific value changes — not when ANY
 * form value in the entire document changes.
 */
function WidgetInputInner({
  field,
  widget,
  isActive,
  error,
  scaleX,
  scaleY,
  onFocus,
  onChange,
  onButtonClick,
  editing,
}: WidgetInputProps) {
  const { t } = useTranslation();
  // Per-field value subscription — only this widget re-renders when its value changes
  const value = useFieldValue(field.name);

  // Coordinates are in visual CSS space (top-left origin).
  // Multiply by per-axis scale to get rendered pixel coordinates.
  const left = widget.x * scaleX;
  const top = widget.y * scaleY;
  const width = widget.width * scaleX;
  const height = widget.height * scaleY;

  const borderColor = error
    ? "#f44336"
    : isActive
      ? "#2196F3"
      : "rgba(33, 150, 243, 0.4)";
  const bgColor = error
    ? "#FFEBEE" // Red 50 (Opaque)
    : isActive
      ? "#E3F2FD"
      : "#FFFFFF"; // Blue 50 (Opaque) : White (Opaque)

  const commonStyle: React.CSSProperties = {
    position: "absolute",
    left,
    top,
    width,
    height,
    zIndex: 10,
    boxSizing: "border-box",
    border: `1px solid ${borderColor}`,
    borderRadius: 1,
    background: isActive ? bgColor : "transparent",
    transition: "border-color 0.15s, background 0.15s, box-shadow 0.15s",
    boxShadow:
      isActive && field.type !== "radio" && field.type !== "checkbox"
        ? `0 0 0 2px ${error ? "rgba(244, 67, 54, 0.25)" : "rgba(33, 150, 243, 0.25)"}`
        : "none",
    cursor: field.readOnly ? "default" : "text",
    pointerEvents: editing ? "none" : "auto",
    display: "flex",
    alignItems: field.multiline ? "stretch" : "center",
  };

  const stopPropagation = (e: React.SyntheticEvent) => {
    e.stopPropagation();
    // Also stop immediate propagation to native listeners to block non-React subscribers
    if (e.nativeEvent) {
      e.nativeEvent.stopImmediatePropagation?.();
    }
  };

  const commonProps = {
    style: commonStyle,
    onPointerDown: stopPropagation,
    onPointerUp: stopPropagation,
    onMouseDown: stopPropagation,
    onMouseUp: stopPropagation,
    onClick: stopPropagation,
    onDoubleClick: stopPropagation,
    onKeyDown: stopPropagation,
    onKeyUp: stopPropagation,
    onKeyPress: stopPropagation,
    onDragStart: stopPropagation,
    onSelect: stopPropagation,
    onContextMenu: stopPropagation,
  };

  const captureStopProps = {
    onPointerDownCapture: stopPropagation,
    onPointerUpCapture: stopPropagation,
    onMouseDownCapture: stopPropagation,
    onMouseUpCapture: stopPropagation,
    onClickCapture: stopPropagation,
    onKeyDownCapture: stopPropagation,
    onKeyUpCapture: stopPropagation,
    onKeyPressCapture: stopPropagation,
  };

  const isChoice = field.type === "combobox" || field.type === "listbox";
  const fontSize = widget.fontSize
    ? widget.fontSize * scaleY
    : field.multiline
      ? Math.max(6, Math.min(height * 0.6, 14))
      : isChoice
        ? Math.max(6, Math.min(height * 0.65, 12 * scaleY))
        : Math.max(6, height * 0.65);
  const listRows =
    field.type === "listbox"
      ? Math.max(2, Math.floor(height / (fontSize * 1.4)))
      : undefined;

  const inputBaseStyle: React.CSSProperties = {
    width: "100%",
    height: "100%",
    border: "none",
    outline: "none",
    background: "transparent",
    padding: 0,
    paddingLeft: `${Math.max(2, 4 * scaleX)}px`,
    paddingRight: `${Math.max(2, 4 * scaleX)}px`,
    fontSize: `${fontSize}px`,
    fontFamily: "Helvetica, Arial, sans-serif",
    color: "#000",
    boxSizing: "border-box",
    lineHeight: "normal",
  };

  const handleFocus = () => onFocus(field.name);

  switch (field.type) {
    case "text":
      return (
        <div {...commonProps} title={error || field.tooltip || field.label}>
          {field.multiline ? (
            <textarea
              value={value}
              maxLength={field.maxLength ?? undefined}
              onChange={(e) => onChange(field.name, e.target.value)}
              onFocus={handleFocus}
              disabled={field.readOnly}
              placeholder={field.label}
              style={{
                ...inputBaseStyle,
                resize: "none",
                overflow: "auto",
                paddingTop: `${Math.max(1, 2 * scaleY)}px`,
              }}
              {...captureStopProps}
            />
          ) : (
            <input
              type={field.password ? "password" : "text"}
              value={value}
              maxLength={field.maxLength ?? undefined}
              onChange={(e) => onChange(field.name, e.target.value)}
              onFocus={handleFocus}
              disabled={field.readOnly}
              placeholder={field.label}
              style={inputBaseStyle}
              aria-label={field.label || field.name}
              aria-required={field.required}
              aria-invalid={!!error}
              aria-describedby={error ? `${field.name}-error` : undefined}
              {...captureStopProps}
            />
          )}
        </div>
      );

    case "checkbox": {
      // Checkbox is checked when value matches exportValue if present, or is non-empty and not 'Off'
      const isChecked = widget.exportValue
        ? value === widget.exportValue || value === "Yes"
        : !!value && value !== "Off";
      // When toggling on, use the widget's exportValue (e.g. 'Red', 'Blue', 'Pass') or fall back to 'Yes'
      const onValue = widget.exportValue || "Yes";
      return (
        <div
          {...commonProps}
          style={{
            ...commonStyle,
            border: isActive
              ? commonStyle.border
              : "1px solid rgba(0,0,0,0.15)",
            background: isActive ? bgColor : "transparent",
            display: "flex",
            alignItems: "center",
            justifyContent: "center", // Keep center for checkboxes as they are usually square hitboxes
            cursor: field.readOnly ? "default" : "pointer",
          }}
          title={error || field.tooltip || field.label}
          onClick={(e) => {
            if (field.readOnly) return;
            handleFocus();
            onChange(field.name, isChecked ? "Off" : onValue);
            stopPropagation(e);
          }}
        >
          <span
            style={{
              width: "85%",
              height: "85%",
              // Keep the tick square in a rectangular box; these were transposed, so a wide
              // short box clamped the wrong axis and let the mark spill out.
              maxWidth: width * 0.9,
              maxHeight: height * 0.9,
              fontSize: `${Math.max(10, height * 0.75)}px`,
              lineHeight: 1,
              color: isChecked ? "#2196F3" : "transparent",
              background: "#FFF",
              border:
                isChecked || isActive
                  ? "1px solid #2196F3"
                  : "1.5px solid #666",
              borderRadius: 2,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontWeight: 700,
              userSelect: "none",
              boxShadow: isActive
                ? "0 0 0 2px rgba(33, 150, 243, 0.2)"
                : "none",
            }}
          >
            ✓
          </span>
        </div>
      );
    }

    case "combobox":
    case "listbox": {
      const selectValue = field.multiSelect ? decodeMultiValue(value) : value;
      const listId = `${field.name}-options-${widget.pageIndex}-${Math.round(widget.x)}-${Math.round(widget.y)}`;

      const handleSelectChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
        if (field.multiSelect) {
          onChange(
            field.name,
            encodeMultiValue(
              Array.from(e.target.selectedOptions, (opt) => opt.value),
            ),
          );
        } else {
          onChange(field.name, e.target.value);
        }
      };

      if (field.editable) {
        // An editable combo takes free text; the datalist offers the listed options.
        return (
          <div {...commonProps} title={error || field.tooltip || field.label}>
            <input
              type="text"
              list={listId}
              value={value}
              onChange={(e) => onChange(field.name, e.target.value)}
              onFocus={handleFocus}
              disabled={field.readOnly}
              style={inputBaseStyle}
              aria-label={field.label || field.name}
              aria-required={field.required}
              {...captureStopProps}
            />
            <datalist id={listId}>
              {(field.options || []).map((opt, idx) => (
                <option key={opt} value={opt}>
                  {(field.displayOptions && field.displayOptions[idx]) || opt}
                </option>
              ))}
            </datalist>
          </div>
        );
      }

      return (
        <div {...commonProps} title={error || field.tooltip || field.label}>
          <select
            value={selectValue}
            onChange={handleSelectChange}
            onFocus={handleFocus}
            disabled={field.readOnly}
            multiple={field.multiSelect}
            size={listRows}
            style={{
              ...inputBaseStyle,
              minWidth: "100%",
              padding: 0,
              paddingLeft: 2,
              appearance: "auto",
              WebkitAppearance:
                "auto" as React.CSSProperties["WebkitAppearance"],
            }}
            aria-label={field.label || field.name}
            aria-required={field.required}
            aria-invalid={!!error}
            {...captureStopProps}
          >
            {!field.multiSelect && field.type === "combobox" && (
              <option value="">
                {t("formFill.selectOptionPlaceholder", "— select —")}
              </option>
            )}
            {(field.options || []).map((opt, idx) => (
              <option key={opt} value={opt}>
                {(field.displayOptions && field.displayOptions[idx]) || opt}
              </option>
            ))}
          </select>
        </div>
      );
    }

    case "radio": {
      // The provider guarantees every radio widget a distinct exportValue.
      const widgetIndex = field.widgets?.indexOf(widget) ?? -1;
      if (widgetIndex < 0 || widget.exportValue === undefined) return null;
      const widgetValue = widget.exportValue;
      const isSelected = value === widgetValue;
      const optionLabel = field.options?.[widgetIndex] ?? widgetValue;
      return (
        <div
          {...commonProps}
          style={{
            ...commonStyle,
            border: isActive ? commonStyle.border : "none",
            background: "transparent",
            display: "flex",
            alignItems: "center",
            justifyContent: "flex-start", // Align to start (left) instead of center for radio buttons
            paddingLeft: Math.max(
              1,
              (height - Math.min(width, height) * 0.8) / 2,
            ), // Slight offset
            cursor: field.readOnly ? "default" : "pointer",
          }}
          title={error || field.tooltip || `${field.label}: ${widgetValue}`}
          onClick={(e) => {
            if (field.readOnly || value === widgetValue) return; // Don't deselect radio buttons
            handleFocus();
            onChange(field.name, widgetValue);
            stopPropagation(e);
          }}
        >
          <span
            style={{
              width: Math.min(width, height) * 0.8,
              height: Math.min(width, height) * 0.8,
              borderRadius: "50%",
              border: `1.5px solid ${isSelected ? "#2196F3" : isActive ? "#2196F3" : "#999"}`,
              // The border must sit inside the width, or the dot outgrows its widget.
              boxSizing: "border-box",
              background: isSelected ? "#2196F3" : "transparent",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              boxShadow: isSelected ? "inset 0 0 0 2px white" : "none",
              transition: "background 0.15s, border-color 0.15s",
              flex: "0 0 auto",
            }}
          />
          {optionLabel && (
            // A PDF radio widget carries no caption of its own, so without this the options are
            // indistinguishable circles. Drawn outside the rect so the hit area stays the widget.
            <span
              style={{
                position: "absolute",
                left: "100%",
                marginLeft: 4,
                whiteSpace: "nowrap",
                fontSize: Math.max(9, Math.min(12, height * 0.9)),
                lineHeight: `${height}px`,
                color: "#333",
                pointerEvents: "none",
              }}
            >
              {optionLabel}
            </span>
          )}
        </div>
      );
    }

    case "signature":
      // Signature fields are handled entirely by SignatureFieldOverlay (bitmap canvas).
      // Rendering a placeholder here creates a visible grey overlay on top of the
      // signature appearance, so we skip it entirely.
      return null;

    case "button": {
      // Transparent hit-target only — visual appearance is rendered by ButtonAppearanceOverlay
      // (which paints the PDF's native /AP bitmap onto a canvas behind this div).
      const buttonLabel =
        field.buttonLabel || field.value || field.label || "Button";
      const isClickable = !field.readOnly;

      let actionHint = "";
      if (field.buttonAction) {
        switch (field.buttonAction.type) {
          case "named":
            actionHint = field.buttonAction.namedAction ?? "";
            break;
          case "resetForm":
            actionHint = "Reset Form";
            break;
          case "uri":
            actionHint = field.buttonAction.url ?? "";
            break;
          case "unsupported":
            actionHint = t(
              "formFill.buttonActionUnsupported",
              "Script actions are not run",
            );
            break;
        }
      }
      const titleText =
        field.tooltip ||
        (actionHint ? `${buttonLabel} (${actionHint})` : buttonLabel);

      return (
        <div
          {...commonProps}
          style={{
            ...commonStyle,
            background: "transparent",
            border: "none",
            boxShadow: "none",
            cursor: isClickable ? "pointer" : "default",
          }}
          title={titleText}
          role="button"
          tabIndex={isClickable ? 0 : -1}
          aria-label={buttonLabel}
          onClick={(e) => {
            handleFocus();
            if (isClickable) onButtonClick(field, field.buttonAction);
            stopPropagation(e);
          }}
          onKeyDown={(e) => {
            if (isClickable && (e.key === "Enter" || e.key === " ")) {
              e.preventDefault();
              onButtonClick(field, field.buttonAction);
            }
            stopPropagation(e);
          }}
        />
      );
    }

    default:
      return (
        <div {...commonProps} title={field.tooltip || field.label}>
          <input
            type="text"
            value={value}
            onChange={(e) => onChange(field.name, e.target.value)}
            onFocus={handleFocus}
            disabled={field.readOnly}
            style={inputBaseStyle}
            {...captureStopProps}
          />
        </div>
      );
  }
}

const WidgetInput = memo(WidgetInputInner);

interface FormFieldOverlayProps {
  documentId: string;
  pageIndex: number;
  pageWidth: number; // rendered CSS pixel width (from renderPage callback)
  pageHeight: number; // rendered CSS pixel height
  /** File identity — if provided, overlay only renders when context fields match this file */
  fileId?: string | null;
  /** CSS filter matching the page render mode (dark, sepia). */
  renderFilter?: string;
}

export function FormFieldOverlay({
  documentId,
  pageIndex,
  pageWidth,
  pageHeight,
  fileId,
  renderFilter,
}: FormFieldOverlayProps) {
  const {
    setValue,
    setActiveField,
    effectiveFieldsByPage,
    state,
    forFileId,
    mode,
    saving,
  } = useFormFill();
  const { t } = useTranslation();
  // While the editor owns the page the outlines and handles do the interacting; these widgets
  // are here to show what the field looks like, not to be typed into.
  const editing = mode !== "fill";
  const { activeFieldName, validationErrors } = state;
  const { printActions, scrollActions, exportActions } = useViewer();

  // Get scale from EmbedPDF document state — same pattern as LinkLayer
  // NOTE: All hooks must be called unconditionally (before any early returns)
  const documentState = useDocumentState(documentId);

  const { scaleX, scaleY } = useMemo(() => {
    const pdfPage = documentState?.document?.pages?.[pageIndex];
    if (!pdfPage || !pdfPage.size || !pageWidth || !pageHeight) {
      const s = documentState?.scale ?? 1;
      if (pageIndex === 0) {
        console.debug(
          "[FormFieldOverlay] page 0 using fallback scale=%f (missing pdfPage.size)",
          s,
        );
      }
      return { scaleX: s, scaleY: s };
    }

    const sx = pageWidth / pdfPage.size.width;
    const sy = pageHeight / pdfPage.size.height;
    if (pageIndex === 0) {
      console.debug(
        "[FormFieldOverlay] page 0 scale: pageW=%f pageH=%f pdfW=%f pdfH=%f → scaleX=%f scaleY=%f docScale=%f",
        pageWidth,
        pageHeight,
        pdfPage.size.width,
        pdfPage.size.height,
        sx,
        sy,
        documentState?.scale,
      );
    }
    // pdfPage.size contains un-rotated dimensions from the engine;
    // pageWidth/pageHeight from Scroller = pdfPage.size * documentScale
    return { scaleX: sx, scaleY: sy };
  }, [documentState, pageIndex, pageWidth, pageHeight]);

  const pageFields = useMemo(
    () => effectiveFieldsByPage.get(pageIndex) || [],
    [effectiveFieldsByPage, pageIndex],
  );

  const handleFocus = useCallback(
    (fieldName: string) => setActiveField(fieldName),
    [setActiveField],
  );

  const handleChange = useCallback(
    (fieldName: string, value: string) => setValue(fieldName, value),
    [setValue],
  );

  const handleButtonClick = useCallback(
    (field: FormField, action?: ButtonAction | null) => {
      const doOpenUrl = (url: string) => {
        if (
          window.confirm(
            t("formFill.openLinkConfirm", "Open this link?\n\n{{url}}", {
              url,
            }),
          )
        ) {
          void openExternalTab(url);
        }
      };
      const doResetForm = () => {
        for (const f of state.fields) setValue(f.name, f.value ?? "");
      };
      const doSave = () => {
        exportActions.saveAsCopy();
      };

      if (!action) {
        // Action extraction failed — fall back to label matching as a last resort
        const label = (field.buttonLabel || field.label || "").toLowerCase();
        if (/print/.test(label)) printActions.print();
        else if (/save|download/.test(label)) doSave();
        else if (/reset|clear/.test(label)) doResetForm();
        return;
      }

      switch (action.type) {
        case "named":
          switch (action.namedAction) {
            case "Print":
              printActions.print();
              break;
            case "Save":
              doSave();
              break;
            case "NextPage":
              scrollActions.scrollToNextPage();
              break;
            case "PrevPage":
              scrollActions.scrollToPreviousPage();
              break;
            case "FirstPage":
              scrollActions.scrollToFirstPage();
              break;
            case "LastPage":
              scrollActions.scrollToLastPage();
              break;
          }
          break;
        case "resetForm":
          doResetForm();
          break;
        case "uri":
          if (action.url) doOpenUrl(action.url);
          break;
        case "unsupported":
          break;
      }
    },
    [printActions, scrollActions, exportActions, state.fields, setValue, t],
  );

  // Guard: don't render fields from a previous document.
  // If fileId is provided and doesn't match what the context fetched for, render nothing.
  if (fileId != null && forFileId != null && fileId !== forFileId) {
    return null;
  }
  // Also guard: if fields exist but no forFileId is set (reset happened), don't render stale fields
  if (fileId != null && forFileId == null && state.fields.length > 0) {
    return null;
  }

  if (pageFields.length === 0) return null;

  return (
    <div
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        width: "100%",
        height: "100%",
        pointerEvents: "none", // allow click-through except on widgets
        zIndex: 5, // above TilingLayer, below LinkLayer
        filter: renderFilter,
      }}
      inert={saving}
      data-form-overlay-page={pageIndex}
    >
      {pageFields.map((field: FormField) =>
        (field.widgets || [])
          .filter((w: WidgetCoordinates) => w.pageIndex === pageIndex)
          .map((widget: WidgetCoordinates, widgetIdx: number) => {
            // Coordinates are in un-rotated PDF space (y-flipped to CSS TL origin).
            // The <Rotate> CSS wrapper handles visual rotation for us,
            // just like it does for TilingLayer, LinkLayer, etc.
            return (
              <WidgetInput
                key={`${field.name}-${widgetIdx}`}
                field={field}
                widget={widget}
                isActive={activeFieldName === field.name}
                error={validationErrors[field.name]}
                scaleX={scaleX}
                scaleY={scaleY}
                onFocus={handleFocus}
                onChange={handleChange}
                onButtonClick={handleButtonClick}
                editing={editing}
              />
            );
          }),
      )}
    </div>
  );
}

export default FormFieldOverlay;
