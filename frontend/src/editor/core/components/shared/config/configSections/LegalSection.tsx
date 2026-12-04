import React from "react";
import { Anchor, Group, Paper, Stack, Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { Icon } from "@editor/ui/Icon";

interface LegalLink {
  key: string;
  label: string;
  href: string;
}

const LegalSection: React.FC = () => {
  const { t } = useTranslation();
  const legalLinks: LegalLink[] = [
    {
      key: "privacy",
      label: t("legal.privacy", "Privacy Policy"),
      href: "https://www.stirling.com/privacy",
    },
    {
      key: "terms",
      label: t("legal.terms", "Terms and Conditions"),
      href: "https://www.stirling.com/terms",
    },
  ];

  const renderLink = (link: LegalLink) => (
    <Anchor
      key={link.key}
      href={link.href}
      target="_blank"
      rel="noopener noreferrer"
      size="sm"
    >
      <Group gap={6} wrap="nowrap">
        {link.label}
        <Icon name="external-link" size="0.9rem" />
      </Group>
    </Anchor>
  );

  return (
    <Stack gap="lg">
      <Paper withBorder p="md" radius="md">
        <Stack gap="md">
          <div>
            <Text fw={600} size="sm">
              {t("settings.legal.documents.title", "Legal Documents")}
            </Text>
            <Text size="xs" c="dimmed" mt={4}>
              {t(
                "settings.legal.documents.description",
                "Policies and legal information for this service.",
              )}
            </Text>
          </div>
          <Stack gap="sm">{legalLinks.map(renderLink)}</Stack>
        </Stack>
      </Paper>
    </Stack>
  );
};

export default LegalSection;
