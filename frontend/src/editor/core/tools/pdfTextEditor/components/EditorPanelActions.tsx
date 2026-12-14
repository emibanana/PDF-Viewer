import { memo } from "react";
import { Box, Group, Tooltip } from "@mantine/core";
import { Icon } from "@editor/ui/Icon";
import { useTranslation } from "react-i18next";
import { Button } from "@editor/ui/Button";
import { modShortcut } from "@editor/utils/hotkeys";

interface Props {
  onSave: () => void;
  onDownload: () => void;
}

export const EditorPanelActions = memo(function EditorPanelActions({
  onSave,
  onDownload,
}: Props) {
  const { t } = useTranslation();
  return (
    <Box
      px="md"
      py="sm"
      style={{
        position: "sticky",
        bottom: 0,
        zIndex: 2,
        borderTop: "1px solid var(--mantine-color-default-border)",
        background: "var(--c-bg-raised)",
      }}
      data-testid="pdf-editor-panel-actions"
    >
      <Group gap="xs" wrap="nowrap">
        <Tooltip
          label={t("pdfTextEditor.saveTooltip", {
            defaultValue: "Save changes to the file ({{shortcut}})",
            shortcut: modShortcut("S"),
          })}
        >
          <Button
            size="sm"
            onClick={onSave}
            data-testid="pdf-editor-save"
            style={{ flex: 1, minWidth: 0 }}
          >
            {t("pdfTextEditor.save", "Save PDF")}
          </Button>
        </Tooltip>
        <Tooltip
          label={t(
            "pdfTextEditor.downloadTooltip",
            "Save and download the edited PDF",
          )}
        >
          <Button
            size="sm"
            variant="secondary"
            accent="neutral"
            onClick={onDownload}
            data-testid="pdf-editor-download"
            aria-label={t("pdfTextEditor.download", "Download")}
            leftSection={<Icon name="download" size={20} />}
          />
        </Tooltip>
      </Group>
    </Box>
  );
});
