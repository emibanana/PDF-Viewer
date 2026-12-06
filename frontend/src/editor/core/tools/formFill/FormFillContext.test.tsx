/**
 * Staged edits are keyed to the file they were made against; typed values survive a
 * re-fetch of the same document and nothing else.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import React from "react";
import {
  FormFillProvider,
  useFormFill,
  useAllFormValues,
} from "@editor/tools/formFill/FormFillContext";

const fetchFields = vi.fn();
const fillForm = vi.fn();
const applyFieldEdits = vi.fn();

vi.mock("@editor/services/pdfForms/fieldEdits", () => ({
  applyFieldEdits: (...args: unknown[]) => applyFieldEdits(...args),
}));

// Defined inside the factory: vi.mock is hoisted above any module-level binding.
vi.mock("@editor/tools/formFill/providers/PdfiumFormProvider", () => ({
  PdfiumFormProvider: class {
    fetchFields(...args: unknown[]) {
      return fetchFields(...args);
    }
    fillForm(...args: unknown[]) {
      return fillForm(...args);
    }
  },
}));

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <FormFillProvider>{children}</FormFillProvider>
);

const blob = () => new Blob(["%PDF-1.4"], { type: "application/pdf" });

describe("FormFillContext staged-edit ownership", () => {
  beforeEach(() => {
    fetchFields.mockReset();
    fetchFields.mockResolvedValue([]);
  });

  it("drops edits staged against a different file", async () => {
    const { result: hook } = renderHook(() => useFormFill(), { wrapper });

    await act(async () => {
      await hook.current.fetchFields(blob(), "file-A");
    });
    act(() => hook.current.stageModification("f", { x: 1 }));
    expect(hook.current.hasUncommittedChanges).toBe(true);

    await act(async () => {
      await hook.current.fetchFields(blob(), "file-B");
    });

    await waitFor(() => expect(hook.current.hasUncommittedChanges).toBe(false));
  });

  it("drops them even when the new file's fetch fails", async () => {
    const { result: hook } = renderHook(() => useFormFill(), { wrapper });

    await act(async () => {
      await hook.current.fetchFields(blob(), "file-A");
    });
    act(() => hook.current.stageModification("f", { x: 1 }));

    fetchFields.mockRejectedValueOnce(new Error("corrupt PDF"));
    await act(async () => {
      await hook.current.fetchFields(blob(), "file-B");
    });

    await waitFor(() => expect(hook.current.hasUncommittedChanges).toBe(false));
    expect(hook.current.state.error).toBe("corrupt PDF");
  });

  it("keeps edits across a re-fetch of the same file", async () => {
    const { result: hook } = renderHook(() => useFormFill(), { wrapper });

    await act(async () => {
      await hook.current.fetchFields(blob(), "file-A");
    });
    act(() => hook.current.stageModification("f", { x: 1 }));

    await act(async () => {
      await hook.current.fetchFields(blob(), "file-A");
    });

    expect(hook.current.hasUncommittedChanges).toBe(true);
  });
});

describe("FormFillContext value retention", () => {
  it("does not mark filled values clean before the PDF is persisted", async () => {
    fillForm.mockResolvedValue(new Blob());
    const { result: hook } = renderHook(() => useFormFill(), { wrapper });
    await act(async () => {
      await hook.current.fetchFields(blob(), "file-A");
    });
    act(() => hook.current.setValue("who", "Ada"));
    await act(async () => {
      await hook.current.submitForm(blob());
    });
    expect(hook.current.state.isDirty).toBe(true);
    act(() => hook.current.discardValues());
    expect(hook.current.getValue("who")).toBe("");
    expect(hook.current.state.isDirty).toBe(false);
  });

  it("hands the fetched fields to the provider so fill can map values back", async () => {
    fillForm.mockResolvedValue(new Blob());
    fetchFields.mockResolvedValue([
      { name: "who", type: "text", value: "", widgets: [{ pageIndex: 0 }] },
    ]);
    const { result: hook } = renderHook(() => useFormFill(), { wrapper });
    await act(async () => {
      await hook.current.fetchFields(blob(), "file-A");
    });
    act(() => hook.current.setValue("who", "Ada"));
    await act(async () => {
      await hook.current.submitForm(blob(), true);
    });
    const [, values, flatten, fields] = fillForm.mock.calls[0];
    expect(values).toEqual({ who: "Ada" });
    expect(flatten).toBe(true);
    expect(fields).toEqual([expect.objectContaining({ name: "who" })]);
  });

  it("updates value subscribers on every edit", () => {
    const { result: hook } = renderHook(
      () => ({ form: useFormFill(), values: useAllFormValues() }),
      { wrapper },
    );
    act(() => hook.current.form.setValue("who", "Ada"));
    act(() => hook.current.form.setValue("who", "Grace"));
    expect(hook.current.values.who).toBe("Grace");
  });

  beforeEach(() => {
    fetchFields.mockReset();
    fillForm.mockReset();
    fetchFields.mockResolvedValue([
      { name: "who", type: "text", value: "", widgets: [{ pageIndex: 0 }] },
    ]);
  });

  it("keeps what the user typed when the same file is re-fetched", async () => {
    const { result: hook } = renderHook(() => useFormFill(), { wrapper });
    await act(async () => {
      await hook.current.fetchFields(blob(), "file-A");
    });
    act(() => hook.current.setValue("who", "Ada"));
    expect(hook.current.getValue("who")).toBe("Ada");

    await act(async () => {
      await hook.current.fetchFields(blob(), "file-A");
    });

    expect(hook.current.getValue("who")).toBe("Ada");
  });

  it("drops retained values when a different document is opened", async () => {
    const { result: hook } = renderHook(() => useFormFill(), { wrapper });
    await act(async () => {
      await hook.current.fetchFields(blob(), "file-A");
    });
    act(() => hook.current.setValue("who", "Ada"));

    await act(async () => {
      await hook.current.fetchFields(blob(), "file-B");
    });

    expect(hook.current.getValue("who")).toBe("");
  });

  it("does not report unsaved changes when nothing was typed", async () => {
    const { result: hook } = renderHook(() => useFormFill(), { wrapper });
    await act(async () => {
      await hook.current.fetchFields(blob(), "file-A");
    });

    await act(async () => {
      await hook.current.fetchFields(blob(), "file-A");
    });

    // A sticky dirty flag makes the leave-page warning fire on every navigation.
    expect(hook.current.state.isDirty).toBe(false);
  });

  it("still reports unsaved changes when something was typed", async () => {
    const { result: hook } = renderHook(() => useFormFill(), { wrapper });
    await act(async () => {
      await hook.current.fetchFields(blob(), "file-A");
    });
    act(() => hook.current.setValue("who", "Ada"));

    await act(async () => {
      await hook.current.fetchFields(blob(), "file-A");
    });

    expect(hook.current.state.isDirty).toBe(true);
  });
});

describe("FormFillContext commitDesign", () => {
  const skipped = [{ name: "f", reason: "unsupported" }];

  beforeEach(() => {
    fetchFields.mockReset();
    fetchFields.mockResolvedValue([]);
    applyFieldEdits.mockReset();
    applyFieldEdits.mockResolvedValue({
      blob: blob(),
      skipped,
      skippedTotal: 1,
    });
  });

  it("keeps the skip report across the re-fetch of the saved file", async () => {
    const { result: hook } = renderHook(() => useFormFill(), { wrapper });
    await act(async () => {
      await hook.current.fetchFields(blob(), "file-A");
    });
    act(() => hook.current.stageModification("f", { x: 1 }));

    await act(async () => {
      await hook.current.commitDesign(blob(), async () => {
        await hook.current.fetchFields(blob(), "file-A2");
      });
    });

    expect(hook.current.skippedEdits).toEqual(skipped);
    expect(hook.current.hasUncommittedChanges).toBe(false);
  });

  it("drops the skip report when an unrelated document opens", async () => {
    const { result: hook } = renderHook(() => useFormFill(), { wrapper });
    await act(async () => {
      await hook.current.fetchFields(blob(), "file-A");
    });
    act(() => hook.current.stageModification("f", { x: 1 }));
    await act(async () => {
      await hook.current.commitDesign(blob(), async () => {
        await hook.current.fetchFields(blob(), "file-A2");
      });
    });
    await act(async () => {
      await hook.current.fetchFields(blob(), "file-B");
    });

    await waitFor(() => expect(hook.current.skippedEdits).toEqual([]));
  });

  it("keeps the draft when persisting the result fails", async () => {
    const { result: hook } = renderHook(() => useFormFill(), { wrapper });
    await act(async () => {
      await hook.current.fetchFields(blob(), "file-A");
    });
    act(() => hook.current.stageModification("f", { x: 1 }));

    await act(async () => {
      await expect(
        hook.current.commitDesign(blob(), async () => {
          throw new Error("disk full");
        }),
      ).rejects.toThrow("disk full");
    });

    expect(hook.current.hasUncommittedChanges).toBe(true);
    expect(hook.current.skippedEdits).toEqual([]);
  });
});

describe("FormFillContext undo and redo", () => {
  beforeEach(() => {
    fetchFields.mockReset();
    fetchFields.mockResolvedValue([]);
  });

  const stagedWidth = (hook: { current: ReturnType<typeof useFormFill> }) =>
    hook.current.modifiedFields.f?.width;

  it("redoes an undone edit and clears the redo branch on a new edit", async () => {
    const { result: hook } = renderHook(() => useFormFill(), { wrapper });
    await act(async () => {
      await hook.current.fetchFields(blob(), "file-A");
    });

    act(() => hook.current.stageModification("f", { width: 10 }));
    act(() => hook.current.stageModification("f", { width: 20 }));
    expect(hook.current.canRedo).toBe(false);

    act(() => void hook.current.undo());
    expect(stagedWidth(hook)).toBe(10);
    expect(hook.current.canRedo).toBe(true);

    act(() => void hook.current.redo());
    expect(stagedWidth(hook)).toBe(20);
    expect(hook.current.canRedo).toBe(false);

    act(() => void hook.current.undo());
    act(() => hook.current.stageModification("f", { width: 30 }));
    expect(hook.current.canRedo).toBe(false);
    let redone = true;
    act(() => {
      redone = hook.current.redo();
    });
    expect(redone).toBe(false);
  });
});

describe("FormFillContext applyGeometry", () => {
  beforeEach(() => {
    fetchFields.mockReset();
    fetchFields.mockResolvedValue([]);
  });

  it("moves several fields as one undoable step", async () => {
    const { result: hook } = renderHook(() => useFormFill(), { wrapper });
    await act(async () => {
      await hook.current.fetchFields(blob(), "file-A");
    });
    const base = { type: "text" as const, pageIndex: 0, width: 50, height: 20 };
    let first = "";
    let second = "";
    act(() => {
      first = hook.current.addPendingField({ ...base, x: 10, y: 10 });
      second = hook.current.addPendingField({ ...base, x: 90, y: 40 });
    });
    act(() =>
      hook.current.applyGeometry({
        pending: {
          [first]: { x: 10, y: 10, width: 50, height: 20 },
          [second]: { x: 10, y: 40, width: 50, height: 20 },
        },
        modified: {
          existing: { x: 5, y: 5, width: 30, height: 12, pageIndex: 0 },
        },
      }),
    );
    expect(hook.current.pendingFields.map((f) => f.x)).toEqual([10, 10]);
    expect(hook.current.modifiedFields.existing).toMatchObject({
      targetName: "existing",
      x: 5,
      pageIndex: 0,
    });

    act(() => void hook.current.undo());
    expect(hook.current.pendingFields.map((f) => f.x)).toEqual([10, 90]);
    expect(hook.current.modifiedFields.existing).toBeUndefined();
  });

  it("tracks marked fields and forgets them when editing state is cleared", async () => {
    const { result: hook } = renderHook(() => useFormFill(), { wrapper });
    act(() => hook.current.toggleArrangeSelection("a"));
    act(() => hook.current.toggleArrangeSelection("b"));
    act(() => hook.current.toggleArrangeSelection("a"));
    expect(hook.current.arrangeSelection).toEqual(["b"]);
    act(() => hook.current.clearArrangeSelection());
    expect(hook.current.arrangeSelection).toEqual([]);
  });
});
