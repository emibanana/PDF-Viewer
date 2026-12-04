import { useTranslation } from "react-i18next";
import { useAuth } from "@editor/auth/UseSession";
import {
  useProfilePictureLoading,
  useProfilePictureUrl,
} from "@editor/hooks/useProfilePictureUrl";
import { useAppConfig } from "@editor/contexts/AppConfigContext";

export interface AccountIdentity {
  /** Never empty — falls back to a generic "User" so a row is never blank. */
  displayName: string;
  profilePictureUrl: string | null;
  isAnonymous: boolean;
  /** Display values may be placeholders until the session, name and picture resolve. */
  loading: boolean;
}

/**
 * The signed-in identity as the UI should draw it: one name and one picture,
 * resolved the same way everywhere. Every surface that shows "who am I" (the
 * editor and processor sidebar footers, the account settings page) reads this,
 * so a user can't see one initial in the sidebar and a different one in
 * settings.
 *
 * The name is the auth layer's own displayName, else a generic "User".
 */
export function useAccountIdentity(): AccountIdentity {
  const { t } = useTranslation();
  const { loading: configLoading } = useAppConfig();
  const {
    displayName: authDisplayName,
    isAnonymous,
    loading: authLoading,
  } = useAuth();
  const profilePictureUrl = useProfilePictureUrl();
  const profilePictureLoading = useProfilePictureLoading();
  return {
    displayName: authDisplayName ?? t("auth.displayName.user", "User"),
    profilePictureUrl,
    isAnonymous,
    loading:
      authLoading ||
      profilePictureLoading ||
      (!authDisplayName && configLoading),
  };
}
