// Saved user settings are loaded into localStorage first: i18n, preferences and the
// feature modules read them while their modules evaluate, so the app is imported
// only once they are in place.
import { hydrateUserData } from "@editor/services/userData";

void hydrateUserData()
  .catch((error) => console.error("[userData] Startup load failed", error))
  // oxlint-disable-next-line no-restricted-imports -- Outside app paths
  .then(() => import("./bootstrap"));
