import { Group, Text } from "@mantine/core";
import { invoke } from "@tauri-apps/api/core";
import { useTranslation } from "react-i18next";
import { SettingsCard } from "@editor/components/shared/config/SettingsCard";
import { alert } from "@editor/components/toast";
import { isTauriRuntime } from "@editor/services/tauriFiles";
import { Button } from "@editor/ui/Button";
import { Icon } from "@editor/ui/Icon";
import { isLinuxDesktop, isMacLike } from "@editor/utils/hotkeys";

/**
 * Windows lets only the user choose a default app, so the button sends them to Settings'
 * Default apps page instead of writing the association (which needs no admin rights either way).
 */
export function DefaultAppCard() {
  const { t } = useTranslation();
  // macOS and Linux have no such page to open: the file manager's "Open with" sets the default.
  if (!isTauriRuntime() || isMacLike() || isLinuxDesktop()) return null;

  const openSettings = () => {
    invoke("open_default_apps_settings").catch((error: unknown) => {
      alert({
        alertType: "error",
        title: t("settings.preferences.defaultApp.error", "Could not open Windows Settings"),
        body: error instanceof Error ? error.message : String(error),
        privateBody: true,
        durationMs: 8000,
      });
    });
  };

  return (
    <SettingsCard id="defaultApp" title={t("settings.preferences.defaultApp.title", "Default PDF app")}>
      <Group justify="space-between" align="center" wrap="nowrap">
        <Text size="sm" c="dimmed">
          {t(
            "settings.preferences.defaultApp.hint",
            "Windows Settings opens on Default apps. Search for .pdf and choose PDF Viewer to open PDFs here when you double-click them.",
          )}
        </Text>
        <Button
          size="sm"
          variant="secondary"
          leftSection={<Icon name="external-link" size="1rem" />}
          onClick={openSettings}
        >
          {t("settings.preferences.defaultApp.button", "Set as default")}
        </Button>
      </Group>
    </SettingsCard>
  );
}
