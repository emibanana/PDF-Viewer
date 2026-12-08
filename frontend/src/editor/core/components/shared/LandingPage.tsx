import React from "react";
import { Container } from "@mantine/core";
import { useFileHandler } from "@editor/hooks/useFileHandler";
import { openFilesFromDisk } from "@editor/services/openFilesFromDisk";
import { withoutAlreadyOpen } from "@editor/services/alreadyOpen";
import { Logo } from "@editor/ui/Logo";
import { LandingActions } from "@editor/components/shared/LandingActions";
import "@editor/components/shared/LandingPage.css";

const LandingPage = () => {
  const { addFiles } = useFileHandler();
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  const handleNativeUploadClick = async () => {
    const files = await openFilesFromDisk({
      multiple: true,
      onFallbackOpen: () => fileInputRef.current?.click(),
    });
    const fresh = await withoutAlreadyOpen(files, []);
    if (fresh.length > 0) {
      await addFiles(fresh);
    }
  };

  const handleFileSelect = async (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const files = Array.from(event.target.files || []);
    if (files.length > 0) {
      await addFiles(files);
    }
    event.target.value = "";
  };

  return (
    <Container
      size="70rem"
      p={0}
      h="100%"
      className="flex min-h-0 flex-col"
      style={{ position: "relative" }}
    >
      <div className="flex min-h-0 w-full flex-1 flex-col items-center justify-center overflow-visible px-4 py-8">
        <Logo
          variant="iconAndText"
          orientation="vertical"
          iconHeight="5rem"
          textHeight="2.5rem"
          gap="1rem"
          className="landing-logo-enter"
          style={{ marginBottom: "2.5rem" }}
        />

        <div className="landing-actions-enter">
          <LandingActions
            fileInputRef={fileInputRef}
            onUploadClick={() => void handleNativeUploadClick()}
            onFileSelect={handleFileSelect}
          />
        </div>
      </div>
    </Container>
  );
};

export default LandingPage;
