import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (_key: string, fallback: string) => fallback }),
}));
vi.mock("@editor/hooks/useCreatePdf", () => ({
  useCreatePdf: () => ({ stage: "idle", createBlank: vi.fn() }),
}));

import { useCreatePdfMenu } from "@editor/components/createPdf/useCreatePdfMenu";

describe("useCreatePdfMenu", () => {
  it("offers a blank page", () => {
    const { result } = renderHook(() => useCreatePdfMenu());
    expect(result.current.items.map((item) => item.id)).toEqual(["blank"]);
  });
});
