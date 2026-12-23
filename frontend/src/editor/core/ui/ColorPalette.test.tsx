import { fireEvent, render, screen } from "@testing-library/react";
import { MantineProvider } from "@mantine/core";
import { describe, expect, it, vi } from "vitest";
import { ColorPalette, PALETTE_COLORS } from "@editor/ui/ColorPalette";
import { PaletteColorInput } from "@editor/ui/PaletteColorInput";

describe("ColorPalette", () => {
  it("offers distinct, well-formed colours in full rows", () => {
    expect(new Set(PALETTE_COLORS).size).toBe(PALETTE_COLORS.length);
    expect(PALETTE_COLORS.length % 10).toBe(0);
    for (const color of PALETTE_COLORS) expect(color).toMatch(/^#[0-9a-f]{6}$/);
  });

  it("picks from the matrix and keeps the free picker folded until asked", () => {
    const onPick = vi.fn();
    render(
      <MantineProvider>
        <ColorPalette value="#E53935" onPick={onPick} />
      </MantineProvider>,
    );
    expect(
      screen.getByRole("button", { name: "#e53935" }).ariaPressed ??
        screen
          .getByRole("button", { name: "#e53935" })
          .getAttribute("aria-pressed"),
    ).toBe("true");
    expect(screen.queryAllByRole("slider")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "#1e88e5" }));
    expect(onPick).toHaveBeenCalledExactlyOnceWith("#1e88e5");
    fireEvent.click(screen.getByRole("button", { expanded: false }));
    expect(screen.queryAllByRole("slider").length).toBeGreaterThan(0);
  });

  it("opens from the colour input and reports a pick as change and change end", () => {
    const onChange = vi.fn();
    const onChangeEnd = vi.fn();
    render(
      <MantineProvider>
        <PaletteColorInput
          aria-label="Fill"
          value="#000000"
          onChange={onChange}
          onChangeEnd={onChangeEnd}
        />
      </MantineProvider>,
    );
    expect(screen.queryByRole("button", { name: "#1e88e5" })).toBeNull();
    fireEvent.focus(screen.getByLabelText("Fill"));
    fireEvent.click(screen.getByRole("button", { name: "#1e88e5" }));
    expect(onChange).toHaveBeenCalledWith("#1e88e5");
    expect(onChangeEnd).toHaveBeenCalledWith("#1e88e5");
  });
});
