import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { MarkupsList } from "@editor/components/viewer/markups/MarkupsList";
import { EMPTY_SNAPSHOT, type ListCommand, type ListSnapshot } from "@editor/services/markups/listSource";
import { openPopoutTransport, type PopoutTransport } from "@editor/services/markups/popoutBridge";
import { isTauriRuntime } from "@editor/services/tauriFiles";
import "@editor/components/viewer/markups/MarkupsDocks.css";

const HELLO_RETRY_MS = 1000;

async function closeThisWindow(): Promise<void> {
  if (isTauriRuntime()) {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    await getCurrentWindow().close();
  } else {
    window.close();
  }
}

/**
 * The Markups List in its own window. It holds no document: it shows the snapshot the main window
 * sends and sends back what the reader does, so selection, status and delete act on the real
 * annotations. It closes itself when the main window goes away.
 */
export default function MarkupsPopoutPage() {
  const { t } = useTranslation();
  const [snapshot, setSnapshot] = useState<ListSnapshot | null>(null);
  const [transport, setTransport] = useState<PopoutTransport | null>(null);

  useEffect(() => {
    let cancelled = false;
    let link: PopoutTransport | null = null;
    let stop: (() => void) | null = null;
    let retry = 0;
    void openPopoutTransport("popup").then((opened) => {
      if (cancelled) {
        opened.close();
        return;
      }
      link = opened;
      setTransport(opened);
      stop = opened.subscribe((message) => {
        if (message.kind === "snapshot") setSnapshot(message.snapshot);
        else if (message.kind === "bye") void closeThisWindow();
      });
      const hello = () => opened.post({ kind: "hello" });
      hello();
      retry = window.setInterval(hello, HELLO_RETRY_MS);
    });
    const sayClosed = () => link?.post({ kind: "closed" });
    window.addEventListener("pagehide", sayClosed);
    return () => {
      cancelled = true;
      window.clearInterval(retry);
      window.removeEventListener("pagehide", sayClosed);
      sayClosed();
      stop?.();
      link?.close();
    };
  }, []);

  useEffect(() => {
    if (snapshot) document.title = `${t("markups.bar.list", "Markups List")}${snapshot.fileName ? ` - ${snapshot.fileName}` : ""}`;
  }, [snapshot, t]);

  const source = useMemo(
    () => ({
      snapshot: snapshot ?? EMPTY_SNAPSHOT,
      send: (command: ListCommand) => transport?.post({ kind: "command", command }),
    }),
    [snapshot, transport],
  );

  if (!snapshot) {
    return <p style={{ padding: "1rem" }}>{t("markups.popout.waiting", "Waiting for the main window…")}</p>;
  }
  return (
    <div style={{ height: "100vh", display: "flex", flexDirection: "column" }} data-testid="markups-popout">
      <MarkupsList source={source} onClose={() => void closeThisWindow()} />
    </div>
  );
}
