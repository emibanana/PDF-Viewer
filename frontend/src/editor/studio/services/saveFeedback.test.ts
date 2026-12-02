import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const toast = vi.hoisted(() => ({ alert: vi.fn(), dismissToast: vi.fn() }));
vi.mock("../../core/components/toast/index", () => toast);
vi.mock("i18next", () => ({ default: { t: (_key: string, fallback: string) => fallback } }));

import { dismissSaveError, getSaveError } from "./saveErrorStore";
import { markSaveFailed, noteSaveCancelled, reportSaveFailure, resetSaveFeedbackForTests, trackSave } from "./saveFeedback";

const titles = () => toast.alert.mock.calls.map(([options]) => options.title);

beforeEach(() => {
  vi.useFakeTimers();
  toast.alert.mockClear();
  toast.dismissToast.mockClear();
});

afterEach(() => {
  resetSaveFeedbackForTests();
  dismissSaveError();
  vi.useRealTimers();
});

describe("trackSave", () => {
  it("shows a persistent spinner toast bottom right while saving, then Saved", async () => {
    const work = trackSave("plan.pdf", () => new Promise<void>((resolve) => setTimeout(resolve, 1000)));
    expect(toast.alert).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Saving...", body: "plan.pdf", isPersistentPopup: true, location: "bottom-right", icon: expect.anything() }),
    );
    await vi.advanceTimersByTimeAsync(1000);
    await work;
    expect(titles()).toEqual(["Saving...", "Saved"]);
    expect(toast.alert.mock.calls[1][0]).toMatchObject({ alertType: "success" });
    expect(toast.alert.mock.calls[1][0].isPersistentPopup).toBeUndefined();
  });

  it("keeps the spinner up long enough to be seen when the save is instant", async () => {
    await trackSave("plan.pdf", async () => {});
    expect(titles()).toEqual(["Saving..."]);
    await vi.advanceTimersByTimeAsync(700);
    expect(titles()).toEqual(["Saving...", "Saved"]);
  });

  it("shares one toast between a command and the writes inside it, and shows no Saved after a failure", async () => {
    await trackSave("plan.pdf", async () => {
      await trackSave("plan.pdf", async () => markSaveFailed());
    });
    await vi.advanceTimersByTimeAsync(700);
    expect(titles()).toEqual(["Saving..."]);
    expect(toast.dismissToast).toHaveBeenCalledWith("save-progress");
  });

  it("takes the toast down without Saved when the user cancelled", async () => {
    await trackSave("plan.pdf", async () => noteSaveCancelled());
    await vi.advanceTimersByTimeAsync(700);
    expect(titles()).toEqual(["Saving..."]);
    expect(toast.dismissToast).toHaveBeenCalled();
  });

  it("counts a rejected save as a failure and rethrows it", async () => {
    await expect(trackSave("plan.pdf", () => Promise.reject(new Error("no")))).rejects.toThrow("no");
    await vi.advanceTimersByTimeAsync(700);
    expect(titles()).toEqual(["Saving..."]);
  });

  it("a save that starts while the last one is finishing reuses the toast and still ends in Saved", async () => {
    await trackSave("plan.pdf", async () => {});
    await trackSave("plan.pdf", async () => {});
    await vi.advanceTimersByTimeAsync(1500);
    expect(titles().filter((title) => title === "Saved")).toHaveLength(1);
    expect(titles().filter((title) => title === "Saving...")).toHaveLength(1);
  });
});

describe("reportSaveFailure", () => {
  it("replaces the progress toast with the dialog", () => {
    const retry = vi.fn();
    const error = new Error("denied");
    reportSaveFailure(error, { fileName: "plan.pdf", retry });
    expect(toast.dismissToast).toHaveBeenCalledWith("save-progress");
    expect(getSaveError()).toEqual({ error, context: { fileName: "plan.pdf", retry } });
  });
});
