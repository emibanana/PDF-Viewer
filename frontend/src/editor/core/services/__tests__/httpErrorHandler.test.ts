import { describe, it, expect, vi, beforeEach } from "vitest";
import { alert } from "@editor/components/toast";
import { handleHttpError } from "@editor/services/httpErrorHandler";

// Only the toast surface matters here; the rest of the handler's graph is
// heavy UI that these cases never reach.
vi.mock("@editor/components/toast", () => ({ alert: vi.fn() }));
vi.mock("@editor/services/specialErrorToasts", () => ({
  showSpecialErrorToast: vi.fn().mockReturnValue(false),
}));

function axiosError(config: Record<string, unknown>, status = 500) {
  return {
    // The interceptor only ever sees real AxiosErrors; handleHttpError gates on
    // axios.isAxiosError, so the fixture must carry the marker.
    isAxiosError: true,
    config: { url: "/api/v1/general/thing", ...config },
    response: { status, data: { error: "boom" } },
    message: "Request failed",
  };
}

// Pins the half of the `suppressErrorToast` contract that a request-side
// assertion cannot see: that the interceptor reads the flag off the.
describe("handleHttpError - suppressErrorToast", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("suppresses the toast when config.suppressErrorToast is true", async () => {
    const suppressed = await handleHttpError(
      axiosError({ suppressErrorToast: true }),
    );
    expect(suppressed).toBe(false);
    expect(alert).not.toHaveBeenCalled();
  });

  it("shows the toast when the flag is absent", async () => {
    await handleHttpError(axiosError({}));
    expect(alert).toHaveBeenCalled();
  });

  it("ignores the flag when it is spelled as a request HEADER", async () => {
    // The header form is inert - it ships a junk header to the backend and the
    // interceptor never looks at it.
    await handleHttpError(
      axiosError({ headers: { suppressErrorToast: "true" } }),
    );
    expect(alert).toHaveBeenCalled();
  });
});
