import { Stack, Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import type { PageSnapshot } from "@editor/tools/pdfTextEditor/types";

// A page that is one big picture with no text on it: a scan nobody has OCR'd.
function isUnreadScan(page: PageSnapshot): boolean {
  if (page.runs.length > 0) return false;
  const area = page.width * page.height;
  return page.images.some(
    (img) => img.bounds.width * img.bounds.height > area * 0.5,
  );
}

// "Print to PDF" and some exporters draw every letter as an outline and write no text at all.
const LETTER_SHAPES_MIN = 80;
const LETTER_MAX_HEIGHT_PT = 30;

function isOutlinedText(page: PageSnapshot): boolean {
  if (page.runs.length > 0) return false;
  const letters = (page.shapes ?? []).filter(
    (shape) =>
      shape.bounds.height > 0 &&
      shape.bounds.height <= LETTER_MAX_HEIGHT_PT &&
      shape.bounds.width <= LETTER_MAX_HEIGHT_PT * 2,
  );
  return letters.length >= LETTER_SHAPES_MIN;
}

export interface ScanHintProps {
  pages: PageSnapshot[];
}

/** Says why a page has no text to edit when it is a scan or draws its text as shapes. */
export function ScanHint({ pages }: ScanHintProps) {
  const { t } = useTranslation();
  const scans = pages.filter(isUnreadScan).length;
  const outlined = pages.filter(
    (page) => !isUnreadScan(page) && isOutlinedText(page),
  ).length;
  if (scans + outlined === 0) return null;
  return (
    <Stack gap={6} align="center" data-testid="pdf-editor-scan-hint">
      <Text size="xs" c="dimmed" ta="center">
        {scans === 0
          ? t("pdfTextEditor.inspector.outlinedTextHint", {
              count: outlined,
              defaultValue_one:
                "This page's text is drawn as shapes, so there is no text to edit.",
              defaultValue_other:
                "{{count}} pages have their text drawn as shapes, so there is no text to edit.",
            })
          : outlined > 0
            ? t("pdfTextEditor.inspector.unreadPagesHint", {
                count: scans + outlined,
                defaultValue:
                  "{{count}} pages have no text to edit: some are scanned images and some draw their text as shapes.",
              })
            : t("pdfTextEditor.inspector.scanHint", {
                count: scans,
                defaultValue_one:
                  "This page is a scanned image with no text to edit.",
                defaultValue_other:
                  "{{count}} pages are scanned images with no text to edit.",
              })}
      </Text>
    </Stack>
  );
}
