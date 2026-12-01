import { useEffect, useState } from "react";
import { Group, Stack, Switch, Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { Button } from "@editor/ui/Button";
import { Icon } from "@editor/ui/Icon";
import { openExternal } from "@editor/platform/openExternal";
import type { SoftwareUpdatesCardProps } from "@editor/components/shared/config/configSections/preferences/preferencesCardProps";
import { getAppVersion } from "@editor/services/appUpdate";
import {
  checkForUpdateNow,
  isAutoCheckEnabled,
  setAutoCheckEnabled,
  useAppUpdateState,
} from "@editor/services/appUpdateStore";

/** The running version, a manual "Check for updates" and the switch for the startup check. */
export function SoftwareUpdatesCard(_props: SoftwareUpdatesCardProps) {
  const { t } = useTranslation();
  const update = useAppUpdateState();
  const [version, setVersion] = useState<string | null>(null);
  const [autoCheck, setAutoCheck] = useState(isAutoCheckEnabled);

  useEffect(() => {
    void getAppVersion().then(setVersion);
  }, []);

  return (
    <Stack gap="md">
      <Group justify="space-between" align="center">
        <div>
          <Text size="sm" c="dimmed">
            {t("appUpdate.currentVersion", "Installed version")}:{" "}
            <Text component="span" fw={500}>
              {version ?? t("common.loading", "Loading...")}
            </Text>
          </Text>
          <UpdateStatusLine />
        </div>
        <Group gap="sm">
          <Button
            size="sm"
            variant="secondary"
            loading={update.status === "checking"}
            disabled={!version}
            leftSection={<Icon name="refresh-cw" size="1rem" />}
            onClick={() => void checkForUpdateNow()}
          >
            {t("settings.general.updates.checkForUpdates", "Check for Updates")}
          </Button>
          {update.status === "available" && (
            <Button
              size="sm"
              leftSection={<Icon name="square-arrow-down" size="1rem" />}
              onClick={() => void openExternal(update.update.url)}
            >
              {t("appUpdate.download", "Download")}
            </Button>
          )}
        </Group>
      </Group>
      <Switch
        checked={autoCheck}
        label={t("appUpdate.autoCheck", "Check for updates when the app starts")}
        onChange={(event) => {
          setAutoCheck(event.currentTarget.checked);
          setAutoCheckEnabled(event.currentTarget.checked);
        }}
      />
    </Stack>
  );
}

function UpdateStatusLine() {
  const { t } = useTranslation();
  const update = useAppUpdateState();
  if (update.status === "available") {
    return (
      <Text size="sm" mt={4} fw={500} c="var(--c-accent-text)">
        {t("appUpdate.availableTitle", "PDF Viewer {{version}} is available", { version: update.update.version })}
      </Text>
    );
  }
  if (update.status === "upToDate") {
    return (
      <Text size="sm" mt={4} c="dimmed">
        {t("appUpdate.upToDate", "You have the latest version.")}
      </Text>
    );
  }
  if (update.status === "error") {
    return (
      <Text size="sm" mt={4} c="var(--color-red-dark)">
        {t("appUpdate.checkFailed", "Could not reach GitHub. Check your connection and try again.")}
      </Text>
    );
  }
  return null;
}
