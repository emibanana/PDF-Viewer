import { Stack, Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import type { PageSnapshot } from "@editor/tools/pdfTextEditor/types";
import type { EditorStore } from "@editor/tools/pdfTextEditor/store/EditorStore";
import { OcrAction } from "@editor/tools/pdfTextEditor/components/OcrAction";
import {
  isOutlinedText,
  isUnreadScan,
} from "@editor/tools/pdfTextEditor/util/ocrPage";
import { useOcrJob } from "@editor/tools/pdfTextEditor/util/ocrJob";

export interface ScanHintProps {
  pages: PageSnapshot[];
  /** Offers to recognise the text when given. */
  store?: EditorStore;
}

/** Says why a page has no text to edit when it is a scan or draws its text as shapes, and offers to read it. */
export function ScanHint({ pages, store }: ScanHintProps) {
  const { t } = useTranslation();
  const scans = pages.filter(isUnreadScan).length;
  const outlined = pages.filter(
    (page) => !isUnreadScan(page) && isOutlinedText(page),
  ).length;
  const job = useOcrJob();
  // Pages are read as they are scrolled to, so until all are read a count would be too low.
  const partial = pages.some(
    (page) => store?.document?.page(page.pageIndex).loaded === false,
  );
  if (scans + outlined === 0 && !job.running && !job.message) return null;
  return (
    <Stack gap={6} align="center" data-testid="pdf-editor-scan-hint">
      {scans + outlined > 0 && (
        <Text size="xs" c="dimmed" ta="center">
          {partial
            ? t(
                "pdfTextEditor.inspector.someUnreadHint",
                "This document has pages with no text to edit, such as scans.",
              )
            : scans === 0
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
      )}
      {store && (
        <OcrAction
          store={store}
          label={t("pdfTextEditor.ocr.makeEditable", "Make text editable")}
        />
      )}
    </Stack>
  );
}
