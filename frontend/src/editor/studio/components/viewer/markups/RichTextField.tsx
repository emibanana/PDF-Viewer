import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { PdfAnnotationSubtype, PdfStandardFont, type PdfAnnotationObject, type PdfFreeTextAnnoObject } from "@embedpdf/models";
import { ActionIcon } from "@editor/ui/ActionIcon";
import { FormField } from "@editor/ui/FormField";
import { Icon, type IconName } from "@editor/ui/Icon";
import { Tooltip } from "@editor/ui/Tooltip";
import { richTextPatch } from "@editor/services/markups/propertyPatches";
import {
  isStyled,
  normaliseColour,
  parseRichHtml,
  plainOf,
  readRichText,
  type RichBase,
  type RichParagraph,
} from "@editor/services/markups/richText";

const SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 24, 36, 48];
const COMMIT_DELAY_MS = 400;
/** The size the browser maps `fontSize` 7 to; every run of it is rewritten to the point size picked. */
const MARKER_SIZE = "xxx-large";

const escapeHtml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function toHtml(paragraphs: readonly RichParagraph[]): string {
  return paragraphs
    .map((paragraph) => {
      const spans = paragraph
        .map((run) => {
          const css = [
            run.bold && "font-weight:bold",
            run.italic && "font-style:italic",
            (run.underline || run.strike) && `text-decoration:${[run.underline && "underline", run.strike && "line-through"].filter(Boolean).join(" ")}`,
            run.size !== undefined && `font-size:${run.size}pt`,
            run.colour && `color:${run.colour}`,
          ].filter(Boolean);
          return css.length > 0 ? `<span style="${css.join(";")}">${escapeHtml(run.text)}</span>` : escapeHtml(run.text);
        })
        .join("");
      return `<div>${spans || "<br>"}</div>`;
    })
    .join("");
}

function familyOf(font: PdfStandardFont | undefined): string {
  if (font !== undefined && font >= PdfStandardFont.Courier && font <= PdfStandardFont.Courier_Oblique) return "Courier";
  if (font !== undefined && font >= PdfStandardFont.Times_Roman && font <= PdfStandardFont.Times_Italic) return "Times-Roman";
  return "Helvetica";
}

const COMMANDS: { command: string; icon: IconName; label: string; fallback: string }[] = [
  { command: "bold", icon: "bold", label: "markups.rich.bold", fallback: "Bold" },
  { command: "italic", icon: "italic", label: "markups.rich.italic", fallback: "Italic" },
  { command: "underline", icon: "underline", label: "markups.rich.underline", fallback: "Underline" },
  { command: "strikeThrough", icon: "strikethrough", label: "markups.rich.strike", fallback: "Strike through" },
];

/** Turns the font-size markers the browser leaves for size 7 into the point size the user picked. */
function applySize(root: HTMLElement, points: number): void {
  for (const node of root.querySelectorAll<HTMLElement>(`font[size="7"], span[style*="${MARKER_SIZE}"]`)) {
    const span = node.tagName === "FONT" ? document.createElement("span") : node;
    if (span !== node) {
      span.append(...node.childNodes);
      node.replaceWith(span);
    }
    span.removeAttribute("size");
    span.style.fontSize = `${points}pt`;
  }
}

/**
 * Formats the text of a text box run by run: bold, italic, underline, strike, size and colour
 * on the selected words. Every change is stored with the markup (`custom.richText`, plus the
 * plain text in `/Contents`) and written into the saved appearance and `/RC`. The page shows the
 * box's plain text while editing; the formatting appears in the saved file.
 */
export function RichTextField({
  annotation,
  onPatch,
}: {
  annotation: PdfFreeTextAnnoObject;
  onPatch: (patch: Record<string, unknown>) => void;
}) {
  const { t } = useTranslation();
  const bodyRef = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const base: RichBase = {
    size: annotation.fontSize ?? 12,
    colour: normaliseColour(annotation.fontColor ?? "") ?? "#000000",
    family: familyOf(annotation.fontFamily),
  };
  const latest = useRef({ annotation, onPatch, base });
  latest.current = { annotation, onPatch, base };

  const commit = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const body = bodyRef.current;
    if (!body) return;
    const { annotation: current, onPatch: patch, base: defaults } = latest.current;
    const paragraphs = parseRichHtml(body.innerHTML, defaults);
    const stored = readRichText(current.custom);
    const same = JSON.stringify(stored ?? [[{ text: current.contents ?? "" }]]) === JSON.stringify(paragraphs);
    if (!same && (isStyled(paragraphs) || stored)) patch(richTextPatch(current, paragraphs));
    else if (!same) patch({ contents: plainOf(paragraphs) });
  };

  const schedule = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(commit, COMMIT_DELAY_MS);
  };

  // The editor shows the committed text; an undo or another panel's edit replaces it, but never while the user is typing.
  const shown = readRichText(annotation.custom) ?? (annotation.contents ?? "").split("\n").map((text) => (text ? [{ text }] : []));
  const html = toHtml(shown);
  useEffect(() => {
    const body = bodyRef.current;
    if (body && document.activeElement !== body && body.innerHTML !== html) body.innerHTML = html;
  }, [html]);
  useEffect(
    () => () => {
      if (timer.current) commit();
    },
    // commit reads everything through refs, so the cleanup only needs to run on unmount.
    [],
  );

  const run = (command: string, value?: string) => {
    const body = bodyRef.current;
    if (!body) return;
    body.focus();
    document.execCommand("styleWithCSS", false, "true");
    document.execCommand(command, false, value);
  };

  return (
    <FormField label={t("markups.rich.title", "Text formatting")}>
      <div className="markups-rich" data-testid="markups-rich">
        <div className="markups-rich__bar">
          {COMMANDS.map(({ command, icon, label, fallback }) => (
            <Tooltip key={command} content={t(label, fallback)}>
              <ActionIcon
                variant="tertiary"
                accent="neutral"
                size="sm"
                aria-label={t(label, fallback)}
                // Keep the selection in the editor while the button is pressed.
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  run(command);
                  schedule();
                }}
                data-testid={`markups-rich-${command}`}
              >
                <Icon name={icon} size="1rem" />
              </ActionIcon>
            </Tooltip>
          ))}
          <select
            className="markups-select markups-rich__size"
            aria-label={t("markups.rich.size", "Size")}
            value=""
            onChange={(event) => {
              const points = Number(event.target.value);
              if (!points) return;
              run("fontSize", "7");
              if (bodyRef.current) applySize(bodyRef.current, points);
              schedule();
            }}
            data-testid="markups-rich-size"
          >
            <option value="">{t("markups.rich.size", "Size")}</option>
            {SIZES.map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>
          <input
            type="color"
            className="markups-rich__colour"
            aria-label={t("markups.rich.colour", "Colour")}
            defaultValue={base.colour}
            onChange={(event) => {
              run("foreColor", event.target.value);
              schedule();
            }}
            data-testid="markups-rich-colour"
          />
        </div>
        <div
          ref={bodyRef}
          className="markups-rich__body"
          contentEditable
          suppressContentEditableWarning
          role="textbox"
          aria-multiline="true"
          aria-label={t("markups.rich.title", "Text formatting")}
          onInput={schedule}
          onBlur={commit}
          data-testid="markups-rich-body"
        />
      </div>
    </FormField>
  );
}

/** Whether the Properties panel should offer styled text: plain text boxes, not callouts, whose leader line has its own appearance. */
export function supportsRichText(annotation: PdfAnnotationObject): annotation is PdfFreeTextAnnoObject {
  return annotation.type === PdfAnnotationSubtype.FREETEXT && !annotation.calloutLine?.length;
}
