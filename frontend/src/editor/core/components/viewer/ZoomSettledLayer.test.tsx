import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render } from "@testing-library/react";

const documentState = { scale: 1 };
vi.mock("@embedpdf/core/react", () => ({
  useDocumentState: () => ({ ...documentState }),
}));

const { ZoomSettledLayer, ZOOM_SETTLE_MS } =
  await import("@editor/components/viewer/ZoomSettledLayer");

function renderLayer() {
  const scales: number[] = [];
  const view = render(
    <ZoomSettledLayer documentId="doc" data-annotation-layer="">
      {(scale) => {
        scales.push(scale);
        return <span data-scale={scale} />;
      }}
    </ZoomSettledLayer>,
  );
  const zoomTo = (scale: number) => {
    documentState.scale = scale;
    view.rerender(
      <ZoomSettledLayer documentId="doc" data-annotation-layer="">
        {(s) => {
          scales.push(s);
          return <span data-scale={s} />;
        }}
      </ZoomSettledLayer>,
    );
  };
  const layer = () =>
    view.container.querySelector<HTMLElement>("[data-annotation-layer]")!;
  return { scales, zoomTo, layer };
}

describe("ZoomSettledLayer", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    documentState.scale = 1;
  });
  afterEach(() => vi.useRealTimers());

  it("keeps the overlay at the settled scale and stretches it while the zoom moves", () => {
    const { scales, zoomTo, layer } = renderLayer();
    for (const scale of [1.1, 1.3, 1.6, 2]) {
      zoomTo(scale);
      act(() => vi.advanceTimersByTime(16));
    }
    expect(new Set(scales)).toEqual(new Set([1]));
    expect(layer().style.transform).toBe("scale(2)");
    expect(layer().style.width).toBe("50%");
    expect(layer().style.transformOrigin).toBe("0 0");

    act(() => vi.advanceTimersByTime(ZOOM_SETTLE_MS));
    expect(scales.at(-1)).toBe(2);
    expect(layer().style.transform).toBe("");
    expect(layer().style.width).toBe("100%");
  });

  it("lets pointer events through its own box", () => {
    const { layer } = renderLayer();
    expect(layer().style.pointerEvents).toBe("none");
  });
});
