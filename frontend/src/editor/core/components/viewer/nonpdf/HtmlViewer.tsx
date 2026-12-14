import { useEffect, useState } from "react";
import { Box, Group, Paper, Text } from "@mantine/core";
import { useTranslation } from "react-i18next";

import { formatFileSize } from "@editor/utils/fileUtils";

interface HtmlViewerProps {
  file: File;
}

export function HtmlViewer({ file }: HtmlViewerProps) {
  const { t } = useTranslation();
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  useEffect(() => {
    const url = URL.createObjectURL(file);
    setObjectUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  return (
    <Box style={{ flex: 1, display: "flex", flexDirection: "column" }}>
      <Paper
        radius={0}
        style={{
          borderBottom: "1px solid var(--mantine-color-gray-2)",
          flexShrink: 0,
          // Padding set here rather than via `p`, whose shorthand would reset
          // the right inset below. NonPdfViewer floats its "Convert to PDF"
          // button over this row, so keep the notice clear of it instead of
          // running underneath.
          padding: "0.5rem",
          paddingRight: "max(0.5rem, var(--nonpdf-action-inset, 0rem))",
        }}
      >
        <Group gap="xs" wrap="nowrap" align="center">
          <Text size="xs" c="dimmed" style={{ minWidth: 0, flex: 1 }}>
            {t("viewer.nonPdf.htmlPreviewWarning", {
              size: formatFileSize(file.size),
            })}
          </Text>
        </Group>
      </Paper>
      {objectUrl && (
        <iframe
          src={objectUrl}
          title={t("viewer.nonPdf.htmlPreview")}
          sandbox="allow-scripts"
          style={{ flex: 1, border: "none", background: "#fff" }}
        />
      )}
    </Box>
  );
}
