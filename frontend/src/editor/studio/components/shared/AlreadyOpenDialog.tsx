import { useEffect } from "react";
import { Modal, Stack, Text, rem } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { invoke } from "@tauri-apps/api/core";
import { Button } from "@editor/ui/Button";
import { Icon } from "@editor/ui/Icon";
import { IconBadge } from "@editor/ui/IconBadge";
import { Z_INDEX_TOAST } from "@editor/styles/zIndex";
import { useAllFiles } from "@editor/contexts/FileContext";
import { useViewer } from "@editor/contexts/ViewerContext";
import {
  useNavigationActions,
  useNavigationGuard,
} from "@editor/contexts/NavigationContext";
import {
  setAlreadyOpenPrompt,
  useAlreadyOpenPrompt,
} from "@editor/services/alreadyOpen";
import {
  openSplitView,
  setSplitFile,
  setSplitSync,
} from "@editor/services/splitView/splitViewStore";
import { isTauriRuntime } from "@editor/services/tauriFiles";

/**
 * Asked when a file that is already open is opened again. The open copy is put
 * in front first, so dismissing the dialog is "just show it to me".
 */
export function AlreadyOpenDialog() {
  const { t } = useTranslation();
  const fileId = useAlreadyOpenPrompt();
  const { fileStubs } = useAllFiles();
  const { activeFileId, setActiveFileId } = useViewer();
  const { actions: navigation } = useNavigationActions();
  const { requestNavigation } = useNavigationGuard();
  const stub = fileStubs.find((candidate) => candidate.id === fileId) ?? null;

  useEffect(() => {
    if (!fileId) return;
    const show = () => {
      setActiveFileId(fileId);
      navigation.setWorkbench("viewer");
    };
    // Switching away from a file with uncommitted edits commits them first.
    if (activeFileId && activeFileId !== fileId) requestNavigation(show);
    else show();
    // Once per prompt: following later switches would drag the viewer back.
  }, [fileId]);

  const close = () => setAlreadyOpenPrompt(null);
  const openInSplit = () => {
    if (!stub) return;
    // Linked panes would show the same page twice.
    setSplitSync(false);
    setSplitFile(stub.id);
    openSplitView();
    close();
  };
  const openInNewWindow = () => {
    if (stub?.localFilePath)
      void invoke("open_in_new_window", { paths: [stub.localFilePath] });
    close();
  };
  const heading = t("alreadyOpen.title", "Already open");

  return (
    <Modal
      opened={stub !== null}
      onClose={close}
      centered
      size={rem(400)}
      radius="lg"
      padding="xl"
      withCloseButton={false}
      overlayProps={{ blur: 4, opacity: 0.4 }}
      transitionProps={{ transition: "pop", duration: 140 }}
      zIndex={Z_INDEX_TOAST}
    >
      <Modal.Title className="sr-only">{heading}</Modal.Title>
      <Stack align="center" gap="md">
        <IconBadge accent="blue" size="md">
          <Icon name="file-text" size={22} />
        </IconBadge>
        <Stack gap={4} ta="center">
          <Text fw={600} size="lg">
            {heading}
          </Text>
          <Text size="sm" c="var(--c-text-muted)" lh={1.5}>
            {t(
              "alreadyOpen.body",
              "You already have {{name}} open. Would you like to open it in split view, or in a new window?",
              { name: stub?.name },
            )}
          </Text>
          {stub?.isDirty && stub.localFilePath && (
            <Text size="xs" c="var(--c-text-muted)">
              {t(
                "alreadyOpen.unsaved",
                "A new window shows the saved file, without your unsaved changes.",
              )}
            </Text>
          )}
        </Stack>
        <Stack gap="sm" w="100%" mt="xs">
          <Button
            fullWidth
            data-autofocus
            data-testid="already-open-split"
            onClick={openInSplit}
          >
            {t("alreadyOpen.split", "Open in split view")}
          </Button>
          {isTauriRuntime() && stub?.localFilePath && (
            <Button
              fullWidth
              variant="secondary"
              accent="neutral"
              data-testid="already-open-window"
              onClick={openInNewWindow}
            >
              {t("alreadyOpen.newWindow", "Open in new window")}
            </Button>
          )}
          <Button
            fullWidth
            variant="tertiary"
            accent="neutral"
            data-testid="already-open-stay"
            onClick={close}
          >
            {t("alreadyOpen.stay", "Just show it")}
          </Button>
        </Stack>
      </Stack>
    </Modal>
  );
}
