import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { AppRoot } from "@editor/components/layout/AppRoot";

vi.mock("@editor/pages/HomePage", () => ({ default: () => <div>Editor</div> }));
vi.mock("@editor/hooks/usePdfEngineWarmUp", () => ({
  usePdfEngineWarmUp: () => {},
}));

function renderRoot() {
  render(
    <MemoryRouter>
      <AppRoot />
    </MemoryRouter>,
  );
}

describe("AppRoot", () => {
  it("shows the editor", () => {
    renderRoot();
    expect(screen.getByText("Editor")).toBeInTheDocument();
  });
});
