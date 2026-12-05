import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import type { IconName } from "@editor/ui/Icon";
import { useCreatePdf, type CreatePdfStage } from "@editor/hooks/useCreatePdf";

export interface CreatePdfMenuItem {
  id: "blank";
  icon: IconName;
  label: string;
  description: string;
  onClick: () => void;
  testId: string;
}

export function useCreatePdfMenu(): {
  items: CreatePdfMenuItem[];
  stage: CreatePdfStage;
  busyLabel: string | null;
} {
  const { t } = useTranslation();
  const { stage, createBlank } = useCreatePdf();
  const items = useMemo<CreatePdfMenuItem[]>(
    () => [
      {
        id: "blank",
        icon: "file-plus",
        label: t("createPdf.blank", "Blank page"),
        description: t("createPdf.blankDesc", "Start writing on an empty page"),
        onClick: () => void createBlank(),
        testId: "create-pdf-blank",
      },
    ],
    [t, createBlank],
  );

  return { items, stage, busyLabel: busyLabelFor(stage, t) };
}

function busyLabelFor(stage: CreatePdfStage, t: TFunction): string | null {
  switch (stage) {
    case "creating":
      return t("createPdf.creating", "Creating...");
    case "idle":
      return null;
  }
}
