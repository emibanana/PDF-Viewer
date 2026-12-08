import { useEffect, useState } from "react";
import { Group, NativeSelect, Progress, Stack, Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { Button } from "@editor/ui/Button";
import type { EditorStore } from "@editor/tools/pdfTextEditor/store/EditorStore";
import { ocrLanguages } from "@editor/tools/pdfTextEditor/util/ocrEngine";
import {
  cancelOcr,
  runOcr,
  useOcrJob,
} from "@editor/tools/pdfTextEditor/util/ocrJob";

function useOcrLanguages(): string[] {
  const [languages, setLanguages] = useState<string[]>([]);
  useEffect(() => {
    let live = true;
    ocrLanguages().then(
      (tags) => live && setLanguages(tags),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, []);
  return languages;
}

const languageName = (tag: string, locale: string) => {
  try {
    return new Intl.DisplayNames([locale], { type: "language" }).of(tag) ?? tag;
  } catch {
    return tag;
  }
};

/** Starts text recognition and follows it; renders nothing where recognition is unavailable. */
export function OcrAction({
  store,
  label,
  pages,
}: {
  store: EditorStore;
  label: string;
  /** Read only these pages, even if they already have a text layer. */
  pages?: number[];
}) {
  const { t, i18n } = useTranslation();
  const languages = useOcrLanguages();
  const job = useOcrJob();
  const [language, setLanguage] = useState("");

  if (job.running)
    return (
      <Stack gap={6} w="100%" data-testid="pdf-editor-ocr-progress">
        <Text size="xs" ta="center" role="status">
          {t("pdfTextEditor.ocr.progress", {
            current: job.done + 1,
            total: Math.max(1, job.total),
            defaultValue: "Recognising page {{current}} of {{total}}…",
          })}
        </Text>
        <Progress
          value={((job.done + 0.5) / Math.max(1, job.total)) * 100}
          animated
        />
        <Button variant="tertiary" size="sm" onClick={cancelOcr}>
          {t("cancel", "Cancel")}
        </Button>
      </Stack>
    );

  if (languages.length === 0) return null;
  return (
    <Stack gap={6} align="center">
      <Group gap={6} justify="center">
        <Button
          size="sm"
          data-testid="pdf-editor-run-ocr"
          onClick={() => void runOcr(store, language || undefined, pages)}
        >
          {label}
        </Button>
        {languages.length > 1 && (
          <NativeSelect
            size="xs"
            aria-label={t("pdfTextEditor.ocr.language", "Language")}
            value={language}
            onChange={(e) => setLanguage(e.currentTarget.value)}
            data={[
              { value: "", label: t("pdfTextEditor.ocr.automatic", "Auto") },
              ...languages.map((tag) => ({
                value: tag,
                label: languageName(tag, i18n.language),
              })),
            ]}
          />
        )}
      </Group>
      {job.message && (
        <Text size="xs" c="red" ta="center" role="alert">
          {job.message}
        </Text>
      )}
    </Stack>
  );
}
