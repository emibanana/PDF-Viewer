import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { alert } from "@editor/components/toast";
import { openExternal } from "@editor/platform/openExternal";
import { checkForUpdateNow, claimUpdateNotice, isAutoCheckEnabled } from "@editor/services/appUpdateStore";

/** Lets the window and the first document finish opening before the network is touched. */
const STARTUP_DELAY_MS = 10_000;

/** Tells the user once per release when GitHub has a newer version than the one running. */
export function UpdateStartupPopup() {
  const { t } = useTranslation();

  useEffect(() => {
    if (!isAutoCheckEnabled()) return;
    const timer = setTimeout(async () => {
      const result = await checkForUpdateNow();
      if (result.status !== "available" || !claimUpdateNotice(result.update.version)) return;
      alert({
        alertType: "neutral",
        title: t("appUpdate.availableTitle", "PDF Viewer {{version}} is available", {
          version: result.update.version,
        }),
        body: t("appUpdate.availableBody", "You have {{current}}. Download the new installer and run it to update.", {
          current: result.current,
        }),
        buttonText: t("appUpdate.download", "Download"),
        buttonCallback: () => void openExternal(result.update.url),
        isPersistentPopup: true,
        location: "bottom-right",
      });
    }, STARTUP_DELAY_MS);
    return () => clearTimeout(timer);
  }, [t]);

  return null;
}

export default UpdateStartupPopup;
