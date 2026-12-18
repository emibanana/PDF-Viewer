import { useEffect } from "react";
import { useViewer } from "@editor/contexts/ViewerContext";
import {
  useNavigationActions,
  useNavigationGuard,
} from "@editor/contexts/NavigationContext";
import {
  setAlreadyOpenPrompt,
  useAlreadyOpenPrompt,
} from "@editor/services/alreadyOpen";

/**
 * Opening a file that is already open just shows the open copy, with no question. Renders
 * nothing; it acts on the prompt store that `withoutAlreadyOpen` and the desktop host raise.
 */
export function AlreadyOpenDialog() {
  const fileId = useAlreadyOpenPrompt();
  const { activeFileId, setActiveFileId } = useViewer();
  const { actions: navigation } = useNavigationActions();
  const { requestNavigation } = useNavigationGuard();

  useEffect(() => {
    if (!fileId) return;
    const show = () => {
      setActiveFileId(fileId);
      navigation.setWorkbench("viewer");
    };
    // Switching away from a file with uncommitted edits commits them first.
    if (activeFileId && activeFileId !== fileId) requestNavigation(show);
    else show();
    setAlreadyOpenPrompt(null);
    // Once per prompt: following later switches would drag the viewer back.
  }, [fileId]);

  return null;
}
