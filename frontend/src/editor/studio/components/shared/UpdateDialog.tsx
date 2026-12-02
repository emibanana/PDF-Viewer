import { useState } from "react";
import { Checkbox, Group, Modal, Progress, Stack, Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { Button } from "@editor/ui/Button";
import { openExternal } from "@editor/platform/openExternal";
import {
  closeUpdateDialog,
  installDownloadedUpdate,
  isAutoCheckEnabled,
  setAutoCheckEnabled,
  startUpdateDownload,
  useAppUpdateState,
  useUpdateDialogOpen,
  useUpdateInstallState,
} from "@editor/services/appUpdateStore";

const BYTES_PER_MB = 1024 * 1024;

const megabytes = (bytes: number): string => (bytes / BYTES_PER_MB).toFixed(1);

/**
 * The update prompt: download the installer, then confirm before it runs. The checkbox is the same
 * switch as "Check for updates when the app starts" in Settings, so opting out here is undone there.
 */
export function UpdateDialog() {
  const { t } = useTranslation();
  const update = useAppUpdateState();
  const install = useUpdateInstallState();
  const open = useUpdateDialogOpen();
  const [optOut, setOptOut] = useState(() => !isAutoCheckEnabled());

  if (update.status !== "available") return null;
  const { version } = update.update;
  const busy = install.phase === "downloading" || install.phase === "installing";

  return (
    <Modal
      opened={open}
      onClose={closeUpdateDialog}
      closeOnClickOutside={!busy}
      title={t("appUpdate.availableTitle", "PDF Viewer {{version}} is available", { version })}
      centered
      size="md"
    >
      <Stack gap="md">
        {install.phase === "idle" && (
          <Text size="sm">
            {t("appUpdate.availableBody", "You have {{current}}. Download the update and install it now?", {
              current: update.current,
            })}
          </Text>
        )}
        {install.phase === "downloading" && (
          <Stack gap="xs">
            <Text size="sm">{t("appUpdate.downloading", "Downloading the installer...")}</Text>
            <Progress
              value={install.total ? Math.min(100, (install.received / install.total) * 100) : 100}
              animated={!install.total}
            />
            <Text size="xs" c="dimmed">
              {install.total
                ? t("appUpdate.progressOf", "{{received}} of {{total}} MB", {
                    received: megabytes(install.received),
                    total: megabytes(install.total),
                  })
                : t("appUpdate.progress", "{{received}} MB", { received: megabytes(install.received) })}
            </Text>
          </Stack>
        )}
        {install.phase === "ready" && (
          <Text size="sm">
            {t(
              "appUpdate.readyBody",
              "The update is downloaded and ready to install. PDF Viewer will close and the installer will open. Save your work first; you will be asked about unsaved changes.",
            )}
          </Text>
        )}
        {install.phase === "installing" && (
          <Text size="sm">{t("appUpdate.installing", "Starting the installer...")}</Text>
        )}
        {install.phase === "error" && (
          <Text size="sm" c="var(--color-red-dark)">
            {t("appUpdate.failed", "The update failed: {{message}}", { message: install.message })}
          </Text>
        )}

        <Checkbox
          checked={optOut}
          label={t("appUpdate.dontAskAgain", "Do not remind me about updates")}
          description={t("appUpdate.dontAskAgainHint", "You can turn this back on in Settings.")}
          onChange={(event) => {
            setOptOut(event.currentTarget.checked);
            setAutoCheckEnabled(!event.currentTarget.checked);
          }}
        />

        <Group justify="flex-end" gap="sm">
          <Button variant="secondary" disabled={install.phase === "installing"} onClick={closeUpdateDialog}>
            {t("appUpdate.later", "Later")}
          </Button>
          {install.phase === "idle" && (
            <Button onClick={() => void startUpdateDownload(update.update)}>
              {update.update.installer
                ? t("appUpdate.downloadAndInstall", "Download and install")
                : t("appUpdate.download", "Download")}
            </Button>
          )}
          {install.phase === "downloading" && <Button loading>{t("appUpdate.download", "Download")}</Button>}
          {install.phase === "ready" && (
            <Button onClick={() => void installDownloadedUpdate()}>{t("appUpdate.installNow", "Install now")}</Button>
          )}
          {install.phase === "error" && (
            <>
              <Button variant="secondary" onClick={() => void openExternal(update.update.url)}>
                {t("appUpdate.openReleasePage", "Open release page")}
              </Button>
              <Button onClick={() => void startUpdateDownload(update.update)}>
                {t("appUpdate.retry", "Try again")}
              </Button>
            </>
          )}
        </Group>
      </Stack>
    </Modal>
  );
}
