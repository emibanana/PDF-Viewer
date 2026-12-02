// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { TOOL_SHORTCUTS, isToolLockKey, shortcutFor, shortcutText } from "./toolShortcuts";

const press = (key: string, extra: Partial<Parameters<typeof shortcutFor>[0]> = {}) => ({
  key,
  shiftKey: false,
  ctrlKey: false,
  altKey: false,
  metaKey: false,
  target: null,
  ...extra,
});

describe("tool shortcuts", () => {
  it("maps a bare letter to a markup tool and Shift+letter to a measurement tool", () => {
    expect(shortcutFor(press("r"))?.toolId).toBe("square");
    expect(shortcutFor(press("L", { shiftKey: true }))?.toolId).toBe("measureLength");
    expect(shortcutFor(press("v"))?.toolId).toBe("select");
  });

  it("leaves Ctrl, Alt and the Windows key combinations and held-down repeats alone", () => {
    expect(shortcutFor(press("c", { ctrlKey: true }))).toBeNull();
    expect(shortcutFor(press("r", { altKey: true }))).toBeNull();
    expect(shortcutFor(press("r", { metaKey: true }))).toBeNull();
    expect(shortcutFor(press("r", { repeat: true }))).toBeNull();
  });

  it("gives letters to a field or editor that has focus", () => {
    const input = document.createElement("input");
    expect(shortcutFor(press("r", { target: input }))).toBeNull();
    const menu = document.createElement("div");
    menu.setAttribute("role", "menu");
    const item = document.createElement("span");
    menu.appendChild(item);
    expect(shortcutFor(press("r", { target: item }))).toBeNull();
  });

  it("has one meaning per key", () => {
    const keys = TOOL_SHORTCUTS.map((shortcut) => shortcutText(shortcut));
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).not.toContain("Shift+K");
  });

  it("toggles tool lock with Shift+K only", () => {
    expect(isToolLockKey(press("K", { shiftKey: true }))).toBe(true);
    expect(isToolLockKey(press("k"))).toBe(false);
  });
});
