import { useState } from "react";

/**
 * The detached element the one Workbench is rendered into (see `PersistentWorkbench`). Its own
 * file because a component file that also exports a hook cannot hot-reload.
 */
export function usePersistentWorkbenchHost(): HTMLElement {
  const [host] = useState(() => {
    const element = document.createElement("div");
    element.style.display = "contents";
    return element;
  });
  return host;
}
