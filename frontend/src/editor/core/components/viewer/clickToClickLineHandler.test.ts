import { describe, expect, it, vi } from "vitest";
import type { HandlerFactory } from "@embedpdf/plugin-annotation";
import type { PdfAnnotationObject } from "@embedpdf/models";
import { clickToClickLineHandler } from "@editor/components/viewer/clickToClickLineHandler";

type Factory = HandlerFactory<PdfAnnotationObject>;
type Handlers = ReturnType<Factory["create"]>;
type PointerArgs = Parameters<NonNullable<Handlers["onPointerDown"]>>;

const at = (x: number, y: number): PointerArgs => [
  { x, y },
  { clientX: x, clientY: y } as PointerArgs[1],
  "measureLength",
];

function setUp() {
  const inner = {
    onPointerDown: vi.fn(),
    onPointerUp: vi.fn(),
    onPointerLeave: vi.fn(),
  };
  const base = { annotationType: 4, create: () => inner } as unknown as Factory;
  const line = clickToClickLineHandler(base).create(
    {} as Parameters<Factory["create"]>[0],
  );
  return { inner, line };
}

describe("clickToClickLineHandler", () => {
  it("commits on the second click", () => {
    const { inner, line } = setUp();
    line.onPointerDown?.(...at(10, 10));
    line.onPointerUp?.(...at(10, 10));
    expect(inner.onPointerUp).not.toHaveBeenCalled();
    line.onPointerDown?.(...at(90, 10));
    line.onPointerUp?.(...at(90, 10));
    expect(inner.onPointerDown).toHaveBeenCalledTimes(1);
    expect(inner.onPointerUp).toHaveBeenCalledTimes(1);
  });

  it("keeps the line when WebKit reports a leave as the first click's capture ends", () => {
    const { inner, line } = setUp();
    line.onPointerDown?.(...at(10, 10));
    line.onPointerUp?.(...at(10, 10));
    line.onPointerLeave?.(...at(10, 10));
    expect(inner.onPointerLeave).not.toHaveBeenCalled();
    line.onPointerDown?.(...at(90, 10));
    line.onPointerUp?.(...at(90, 10));
    expect(inner.onPointerUp).toHaveBeenCalledTimes(1);
  });

  it("drops the line when the pointer really leaves, and the next click starts a new one", () => {
    const { inner, line } = setUp();
    line.onPointerDown?.(...at(10, 10));
    line.onPointerUp?.(...at(10, 10));
    line.onPointerLeave?.(...at(0, 40));
    expect(inner.onPointerLeave).toHaveBeenCalledTimes(1);
    line.onPointerDown?.(...at(50, 50));
    expect(inner.onPointerDown).toHaveBeenCalledTimes(2);
  });
});
