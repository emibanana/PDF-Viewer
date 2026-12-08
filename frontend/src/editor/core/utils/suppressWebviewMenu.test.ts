import { afterEach, describe, expect, it } from "vitest";
import { suppressWebviewMenu } from "@editor/utils/suppressWebviewMenu";

/** Whether the webview menu would be hidden for a right-click on the `[data-hit]` element. */
function hidden(html: string): boolean {
  document.body.innerHTML = html;
  const target = document.querySelector("[data-hit]")!;
  target.addEventListener("contextmenu", (event) => event.stopPropagation());
  const event = new MouseEvent("contextmenu", {
    bubbles: true,
    cancelable: true,
  });
  target.dispatchEvent(event);
  return event.defaultPrevented;
}

describe("webview right-click menu", () => {
  const restore = suppressWebviewMenu();
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("is hidden over the app", () => {
    expect(hidden("<div data-hit></div>")).toBe(true);
    expect(hidden('<input type="checkbox" data-hit>')).toBe(true);
    expect(hidden('<div contenteditable="false" data-hit></div>')).toBe(true);
  });

  it("stays in text fields, to paste", () => {
    expect(hidden("<input data-hit>")).toBe(false);
    expect(hidden("<textarea data-hit></textarea>")).toBe(false);
    expect(hidden('<div contenteditable="true"><b data-hit></b></div>')).toBe(
      false,
    );
  });

  it("comes back after cleanup", () => {
    restore();
    expect(hidden("<div data-hit></div>")).toBe(false);
  });
});
