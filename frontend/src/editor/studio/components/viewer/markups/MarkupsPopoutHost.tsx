import { useEffect, useRef } from "react";
import { runListCommand, type ListSnapshot } from "@editor/services/markups/listSource";
import { openPopoutTransport, type PopoutTransport } from "@editor/services/markups/popoutBridge";
import { setPopoutOpen, usePopoutOpen } from "@editor/services/markups/popoutStore";
import { useLocalListSource } from "@editor/services/markups/useLocalListSource";

/**
 * Feeds the open Markups List pop-out and carries out what it asks. Builds nothing until a
 * pop-out is open: the rows are rebuilt on every annotation change, which a closed list should not pay for.
 */
function PopoutFeed() {
  const { snapshot } = useLocalListSource();
  const latest = useRef<ListSnapshot>(snapshot);
  const transport = useRef<PopoutTransport | null>(null);
  latest.current = snapshot;

  useEffect(() => {
    let cancelled = false;
    let stop: (() => void) | null = null;
    void openPopoutTransport("main").then((link) => {
      if (cancelled) {
        link.close();
        return;
      }
      transport.current = link;
      stop = link.subscribe((message) => {
        if (message.kind === "hello") link.post({ kind: "snapshot", snapshot: latest.current });
        else if (message.kind === "command") runListCommand(message.command);
        else if (message.kind === "closed") setPopoutOpen(false);
      });
      link.post({ kind: "snapshot", snapshot: latest.current });
    });
    const sayBye = () => transport.current?.post({ kind: "bye" });
    window.addEventListener("pagehide", sayBye);
    return () => {
      cancelled = true;
      window.removeEventListener("pagehide", sayBye);
      stop?.();
      transport.current?.close();
      transport.current = null;
    };
  }, []);

  useEffect(() => {
    transport.current?.post({ kind: "snapshot", snapshot });
  }, [snapshot]);

  return null;
}

export function MarkupsPopoutHost() {
  return usePopoutOpen() ? <PopoutFeed /> : null;
}
