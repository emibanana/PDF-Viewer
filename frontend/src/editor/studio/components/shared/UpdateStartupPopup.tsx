import { useEffect } from "react";
import { UpdateDialog } from "@editor/components/shared/UpdateDialog";
import {
  checkForUpdateNow,
  claimUpdateNotice,
  isAutoCheckEnabled,
  openUpdateDialog,
  useUpdateInstallState,
} from "@editor/services/appUpdateStore";

/** Lets the window and the first document finish opening before the network is touched. */
const STARTUP_DELAY_MS = 10_000;

/** Shows the update dialog once per release when GitHub has a newer version, unless the user opted out. */
export function UpdateStartupPopup() {
  const install = useUpdateInstallState();

  useEffect(() => {
    if (!isAutoCheckEnabled()) return;
    const timer = setTimeout(async () => {
      const result = await checkForUpdateNow();
      if (result.status === "available" && claimUpdateNotice(result.update.version)) openUpdateDialog();
    }, STARTUP_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);

  // A download the user dismissed with "Later" still ends in the install prompt.
  useEffect(() => {
    if (install.phase === "ready") openUpdateDialog();
  }, [install.phase]);

  return <UpdateDialog />;
}

export default UpdateStartupPopup;
