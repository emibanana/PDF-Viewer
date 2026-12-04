import { useTranslation } from "react-i18next";
import { SettingsCard } from "@editor/components/shared/config/SettingsCard";
import HelpSection from "@editor/components/shared/config/configSections/HelpSection";
import LegalSection from "@editor/components/shared/config/configSections/LegalSection";
import { FrontendThirdPartyLicensesSection } from "@editor/components/shared/config/configSections/ThirdPartyLicensesSection";
import "@editor/components/shared/config/configSections/AboutSection.css";

export interface AboutSectionProps {
  /** Tours need the settings page out of the way before they can run. */
  onRequestClose: () => void;
}

/**
 * The reference material: tours, legal links and bundled licences. Each card's
 * id is the `#slug` that deep links and search results address.
 */
export default function AboutSection({ onRequestClose }: AboutSectionProps) {
  const { t } = useTranslation();
  return (
    <div className="settings-section-container">
      <div className="about-section">
        <SettingsCard
          id="help"
          title={t("settings.help.label", "Tours")}
          description={t(
            "settings.help.description",
            "Guided walkthroughs of the editor.",
          )}
        >
          <HelpSection onRequestClose={onRequestClose} />
        </SettingsCard>

        <SettingsCard
          id="legal"
          title={t("settings.legal.label", "Legal")}
          description={t(
            "settings.legal.description",
            "Terms, privacy policy and your cookie preferences.",
          )}
        >
          <LegalSection />
        </SettingsCard>

        <SettingsCard
          id="frontendThirdPartyLicenses"
          title={t("settings.licenses.frontendLabel", "Frontend Licenses")}
          description={t(
            "settings.licenses.frontendDescription",
            "Licenses for frontend dependencies bundled into the release build.",
          )}
          defaultCollapsed
          lazy
        >
          <FrontendThirdPartyLicensesSection />
        </SettingsCard>
      </div>
    </div>
  );
}
