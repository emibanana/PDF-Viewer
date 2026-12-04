import type { ToolId } from "@editor/types/toolId";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

export interface QuickNavViewData {
  readerMode: boolean;
  /** The library is a view of the editor app, and the rail marks it as its own place. */
  fileLibrary: boolean;
  activeTool: ToolId | null;
}

export interface QuickNavHostActions {
  /** The editor reads its tool from the URL only on mount. */
  selectTool?: (toolId: ToolId) => void;
  setReaderMode?: (on: boolean) => void;
  showFileLibrary?: () => void;
  goToDefaultState?: () => void;
  /** The view the user chose to launch into, where that differs from the default state. */
  goToStartupView?: () => void;
  requestNavigation?: (go: () => void) => void;
}

interface QuickNavHostValue extends QuickNavViewData {
  /** Sticky: one view unmounts before the next one registers. */
  appMounted: boolean;
  /** Screens without app chrome suppress the rail only while mounted. */
  chromeless: boolean;
  setChromeless: (chromeless: boolean) => void;
  /** A ref, so a click reaches the app currently mounted. */
  actions: React.RefObject<QuickNavHostActions>;
  setViewData: (data: Partial<QuickNavViewData>) => void;
  setActions: (actions: QuickNavHostActions) => void;
}

const EMPTY_VIEW: QuickNavViewData = {
  readerMode: false,
  fileLibrary: false,
  activeTool: null,
};

const QuickNavHostContext = createContext<QuickNavHostValue | null>(null);

/** Outside both apps' providers, so each app registers what only it knows. */
export function QuickNavHostProvider({ children }: { children: ReactNode }) {
  const [view, setViewState] = useState({ ...EMPTY_VIEW, appMounted: false });
  const [chromeless, setChromelessState] = useState(false);
  const actions = useRef<QuickNavHostActions>({});

  const setViewData = useCallback((next: Partial<QuickNavViewData>) => {
    setViewState((prev) => {
      const merged = {
        appMounted: true,
        readerMode: next.readerMode ?? false,
        fileLibrary: next.fileLibrary ?? false,
        activeTool: next.activeTool ?? null,
      };
      const unchanged =
        merged.appMounted === prev.appMounted &&
        merged.readerMode === prev.readerMode &&
        merged.fileLibrary === prev.fileLibrary &&
        merged.activeTool === prev.activeTool;
      return unchanged ? prev : merged;
    });
  }, []);

  const setActions = useCallback((next: QuickNavHostActions) => {
    actions.current = next;
  }, []);

  const setChromeless = useCallback((next: boolean) => {
    setChromelessState(next);
  }, []);

  const value = useMemo<QuickNavHostValue>(
    () => ({
      ...view,
      chromeless,
      actions,
      setViewData,
      setActions,
      setChromeless,
    }),
    [
      view,
      chromeless,
      setViewData,
      setActions,
      setChromeless,
    ],
  );

  return (
    <QuickNavHostContext.Provider value={value}>
      {children}
    </QuickNavHostContext.Provider>
  );
}

export function useQuickNavHost(): QuickNavHostValue | null {
  return useContext(QuickNavHostContext);
}

/** Registers the mounted view's controls; handlers are released on unmount. No-ops without a host. */
export function useRegisterQuickNavView(
  data: Partial<QuickNavViewData>,
  actions: QuickNavHostActions,
): void {
  const host = useQuickNavHost();
  const setViewData = host?.setViewData;
  const { readerMode, fileLibrary, activeTool } = data;
  useEffect(() => {
    setViewData?.({
      readerMode,
      fileLibrary,
      activeTool,
    });
  }, [setViewData, readerMode, fileLibrary, activeTool]);

  const setActions = host?.setActions;

  // No deps: a click has to reach the current closure.
  useEffect(() => {
    setActions?.(actions);
  });

  // Handlers only: clearing the data too would blink the controls mid-switch.
  useEffect(
    () => () => {
      setActions?.({});
    },
    [setActions],
  );
}

/** `appMounted` is sticky, so a screen that isn't the app has to say so itself. */
export function useSuppressQuickNavRail(active = true): void {
  const host = useQuickNavHost();
  const setChromeless = host?.setChromeless;
  useEffect(() => {
    if (!active) return;
    setChromeless?.(true);
    return () => setChromeless?.(false);
  }, [active, setChromeless]);
}
