import {
  useRegisterQuickNavView,
} from "@editor/contexts/QuickNavHostContext";
import type { ToolId } from "@editor/types/toolId";

export interface QuickNavHostBridgeProps {
  readerMode?: boolean;
  fileLibrary?: boolean;
  onSetReaderMode?: (on: boolean) => void;
  requestNavigation?: (go: () => void) => void;
  onGoToDefaultState?: () => void;
  onGoToStartupView?: () => void;
  onSelectTool?: (toolId: ToolId) => void;
  activeTool?: ToolId | null;
  onShowFileLibrary?: () => void;
}

/** Registers with the rail what only the app can see. */
export function QuickNavHostBridge({
  readerMode = false,
  fileLibrary = false,
  onSetReaderMode,
  requestNavigation,
  onSelectTool,
  activeTool = null,
  onShowFileLibrary,
  onGoToDefaultState,
  onGoToStartupView,
}: QuickNavHostBridgeProps) {
  useRegisterQuickNavView(
    { readerMode, fileLibrary, activeTool },
    {
      requestNavigation,
      selectTool: onSelectTool,
      setReaderMode: onSetReaderMode,
      showFileLibrary: onShowFileLibrary,
      goToDefaultState: onGoToDefaultState,
      goToStartupView: onGoToStartupView,
    },
  );
  return null;
}
