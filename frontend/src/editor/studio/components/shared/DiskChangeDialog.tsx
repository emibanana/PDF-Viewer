import { Modal, Stack, Text, rem } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { Button } from "@editor/ui/Button";
import { Icon } from "@editor/ui/Icon";
import { IconBadge } from "@editor/ui/IconBadge";
import { Z_INDEX_TOAST } from "@editor/styles/zIndex";
import { answerDiskChange, useDiskChangeName } from "@editor/services/diskChangePrompt";

/** The dialog behind `askDiskChange`: another program changed a file that has unsaved edits here. */
export function DiskChangeDialog() {
  const { t } = useTranslation();
  const name = useDiskChangeName();
  const heading = t("diskChange.title", "File changed on disk");

  return (
    <Modal
      opened={name !== null}
      onClose={() => answerDiskChange("keep")}
      centered
      size={rem(400)}
      radius="lg"
      padding="xl"
      withCloseButton={false}
      overlayProps={{ blur: 4, opacity: 0.4 }}
      transitionProps={{ transition: "pop", duration: 140 }}
      zIndex={Z_INDEX_TOAST}
    >
      <Modal.Title className="sr-only">{heading}</Modal.Title>
      <Stack align="center" gap="md">
        <IconBadge accent="amber" size="md">
          <Icon name="triangle-alert" size={22} />
        </IconBadge>
        <Stack gap={4} ta="center">
          <Text fw={600} size="lg">
            {heading}
          </Text>
          <Text size="sm" c="var(--c-text-muted)" lh={1.5}>
            {t(
              "diskChange.body",
              "{{name}} was changed by another program, and you have unsaved changes to it here. Reloading discards your changes.",
              { name },
            )}
          </Text>
        </Stack>
        <Stack gap="sm" w="100%" mt="xs">
          <Button
            fullWidth
            variant="secondary"
            accent="neutral"
            data-autofocus
            data-testid="disk-change-keep"
            onClick={() => answerDiskChange("keep")}
          >
            {t("diskChange.keep", "Keep my changes")}
          </Button>
          <Button
            fullWidth
            variant="secondary"
            accent="danger"
            data-testid="disk-change-reload"
            onClick={() => answerDiskChange("reload")}
          >
            {t("diskChange.reload", "Reload from disk")}
          </Button>
        </Stack>
      </Stack>
    </Modal>
  );
}
