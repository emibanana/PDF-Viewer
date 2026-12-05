import { describe, expect, it } from "vitest";
import { getFontBaseUrl } from "@editor/services/fontBaseUrl";
import { BASE_PATH } from "@editor/constants/app";

describe("getFontBaseUrl", () => {
  it("is an absolute URL under the app origin", () => {
    expect(getFontBaseUrl()).toBe(
      `${window.location.origin}${BASE_PATH}/fonts`,
    );
  });
});
