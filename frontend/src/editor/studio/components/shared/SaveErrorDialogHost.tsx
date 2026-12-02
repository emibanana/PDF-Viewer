import { Group, Modal, Stack, Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { Button } from "@editor/ui/Button";
import { PrivateContent } from "@editor/components/shared/PrivateContent";
import { dismissSaveError, useSaveError } from "@editor/services/saveErrorStore";
import { describeSaveFailure } from "@editor/services/saveFailure";

/**
 * Names why a save failed (the error type, what it means, what to do) in a dialog the user has to
 * dismiss, instead of a toast that disappears. Offers to try the same save again once the cause
 * is fixed, and to save a copy elsewhere.
 */
export function SaveErrorDialogHost() {
  const { t } = useTranslation();
  const failure = useSaveError();
  const description = failure ? describeSaveFailure(failure.error, failure.context.fileName) : null;
  const { retry, saveCopy } = failure?.context ?? {};

  return (
    <Modal
      opened={failure !== null}
      onClose={dismissSaveError}
      title={t("saveError.heading", "Couldn't save {{name}}", { name: description?.fileName ?? "" })}
      centered
      size="md"
      zIndex={1000}
      data-testid="save-error-dialog"
    >
      {description && (
        <Stack gap="md">
          <Text fw={600} data-testid="save-error-title">
            {t(description.title.key, description.title.fallback)}
          </Text>
          <Text size="sm">
            <PrivateContent>{t(description.reason.key, description.reason.fallback, description.reason.vars)}</PrivateContent>
          </Text>
          <Stack gap={2}>
            <Text size="xs" c="dimmed">
              {t("saveError.type", "Error type")}: {t(description.name.key, description.name.fallback)}
              {description.osCode !== null && ` (${t("saveError.osCode", "Windows error {{code}}", { code: description.osCode })})`}
            </Text>
            {description.system && (
              <Text size="xs" c="dimmed">
                <PrivateContent>{description.system}</PrivateContent>
              </Text>
            )}
            {description.folder && (
              <Text size="xs" c="dimmed">
                {t("saveError.location", "Location")}: <PrivateContent>{description.folder}</PrivateContent>
              </Text>
            )}
          </Stack>
          <Text size="xs" c="dimmed">
            {t("saveError.unchanged", "Your changes are still open here and nothing on disk was altered.")}
          </Text>
          <Group justify="flex-end" gap="sm">
            <Button variant="secondary" onClick={dismissSaveError}>
              {t("common.close", "Close")}
            </Button>
            {saveCopy && (
              <Button
                variant="secondary"
                onClick={() => {
                  dismissSaveError();
                  saveCopy();
                }}
              >
                {t("saveError.saveCopy", "Save a copy...")}
              </Button>
            )}
            {retry && (
              <Button
                onClick={() => {
                  dismissSaveError();
                  retry();
                }}
              >
                {t("saveError.retry", "Try again")}
              </Button>
            )}
          </Group>
        </Stack>
      )}
    </Modal>
  );
}
