import { isTauriRuntime } from "@editor/services/tauriFiles";
import type { ListCommand, ListSnapshot } from "@editor/services/markups/listSource";

export type PopoutSide = "main" | "popup";

/** `hello`, `command` and `closed` go from the pop-out to the window that holds the document; `snapshot` and `bye` come back. */
export type PopoutMessage =
  | { kind: "hello" }
  | { kind: "closed" }
  | { kind: "command"; command: ListCommand }
  | { kind: "snapshot"; snapshot: ListSnapshot }
  | { kind: "bye" };

export interface PopoutTransport {
  post: (message: PopoutMessage) => void;
  /** Receives only what the other side posted. Returns the unsubscribe. */
  subscribe: (listener: (message: PopoutMessage) => void) => () => void;
  close: () => void;
}

const EVENT_NAME = "markups-popout";

interface Envelope {
  from: PopoutSide;
  message: PopoutMessage;
}

/**
 * The link between the main window and the pop-out. Inside the desktop app it is a Tauri event,
 * the documented way for webviews to talk; in a browser it is a BroadcastChannel, which is also
 * how the pop-out is tried without the desktop shell. Each side ignores its own posts.
 */
export async function openPopoutTransport(side: PopoutSide): Promise<PopoutTransport> {
  if (isTauriRuntime()) {
    const { emit, listen } = await import("@tauri-apps/api/event");
    const stops = new Set<() => void>();
    return {
      post: (message) => void emit(EVENT_NAME, { from: side, message } satisfies Envelope),
      subscribe: (listener) => {
        const pending = listen<Envelope>(EVENT_NAME, ({ payload }) => {
          if (payload.from !== side) listener(payload.message);
        });
        const stop = () => void pending.then((unlisten) => unlisten());
        stops.add(stop);
        return () => {
          stops.delete(stop);
          stop();
        };
      },
      close: () => {
        for (const stop of [...stops]) stop();
        stops.clear();
      },
    };
  }
  const channel = new BroadcastChannel(EVENT_NAME);
  return {
    post: (message) => channel.postMessage({ from: side, message } satisfies Envelope),
    subscribe: (listener) => {
      const handle = (event: MessageEvent<Envelope>) => {
        if (event.data.from !== side) listener(event.data.message);
      };
      channel.addEventListener("message", handle);
      return () => channel.removeEventListener("message", handle);
    },
    close: () => channel.close(),
  };
}
