import { test as base, expect } from "@playwright/test";
import {
  bypassOnboarding,
  fulfillUnstubbedApis,
  mockAppApis,
  type MockAppApiOptions,
} from "@editor/tests/helpers/api-stubs";
import { suppressNativeFilePicker } from "@editor/tests/helpers/ui-helpers";

/**
 * Custom Playwright fixture for backend-free specs.
 *
 * Every test gets a `page` that:
 *   1. Has onboarding flags set in localStorage (modal never renders)
 *   2. Has all bootstrap API endpoints stubbed via `mockAppApis()`
 *   3. Gets an empty 500 for any other `/api/v1` call, never the dev proxy
 *   4. Has already navigated to `/` by default (set `autoGoto: false` to skip)
 *
 * Usage:
 *   import { test, expect } from "@editor/tests/helpers/stub-test-base";
 *
 *   test("something", async ({ page }) => {
 *     // page is already at `/` with stubs installed
 *     await page.getByRole("button", { name: "Merge" }).click();
 *   });
 *
 * To start somewhere other than `/`, navigate inside the test — Playwright
 * replaces the prior navigation, so the auto-goto is effectively free.
 *
 * To skip the auto-goto entirely (e.g. inspecting cold mount):
 *   test.use({ autoGoto: false });
 *
 * To override the stub options (languages, endpoint availability, …):
 *   test.use({ stubOptions: { languages: ["en-US", "ar-AR"] } });
 *
 * To register a narrower stub for a tool endpoint, just call `page.route(...)`
 * after the fixture runs — Playwright uses last-registered-wins.
 */
type StubFixtures = {
  stubOptions: MockAppApiOptions;
  autoGoto: false | string;
  /** The library's view. Set it where a test reads cards or rows by shape. */
  filesViewMode: "grid" | "list" | null;
};

export const test = base.extend<StubFixtures>({
  stubOptions: [{}, { option: true }],
  // The editor's own URL, not "/". "/" is a landing router that redirects,
  // and /editor renders the editor in every flavour, so tests land straight on
  // the app instead of racing a redirect on every single test.
  autoGoto: ["/editor", { option: true }],
  filesViewMode: [null, { option: true }],

  // Set up with the context, before any hook adds its own context routes, so
  // the fallback stays the last handler tried.
  context: async ({ context }, use) => {
    await fulfillUnstubbedApis(context);
    await use(context);
  },

  page: async (
    { page, stubOptions, autoGoto, filesViewMode },
    use,
  ) => {
    suppressNativeFilePicker(page);
    await bypassOnboarding(page);
    if (filesViewMode) {
      await page.addInitScript((mode) => {
        localStorage.setItem("stirling.filesPageViewMode", mode);
      }, filesViewMode);
    }
    if (filesViewMode) {
      await page.addInitScript((mode) => {
        localStorage.setItem("stirling.filesPageViewMode", mode);
      }, filesViewMode);
    }
    await mockAppApis(page, stubOptions);
    if (autoGoto !== false) {
      // waitUntil: 'domcontentloaded' avoids hanging on third-party CDN
      // resources the stub doesn't mock — the
      // default 'load' event waits for ALL subresources, which can time out
      // on slow runners and is rarely what tests actually need.
      await page.goto(autoGoto, { waitUntil: "domcontentloaded" });
    }
    await use(page);
  },
});

export { expect };
