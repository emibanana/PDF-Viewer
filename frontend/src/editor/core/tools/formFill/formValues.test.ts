import { describe, it, expect } from "vitest";
import {
  decodeMultiValue,
  encodeMultiValue,
  exportCellText,
  resolveRadioValues,
} from "@editor/tools/formFill/formValues";

describe("multi-select values", () => {
  it("round-trips an option that contains a comma", () => {
    const picked = ["Smith, John", "Doe"];
    expect(decodeMultiValue(encodeMultiValue(picked))).toEqual(picked);
  });

  it("encodes no selection as empty", () => {
    expect(encodeMultiValue([])).toBe("");
    expect(decodeMultiValue("")).toEqual([]);
  });

  it("reads a plain string as a single selection", () => {
    expect(decodeMultiValue("Red")).toEqual(["Red"]);
    expect(decodeMultiValue("[not json")).toEqual(["[not json"]);
  });

  it("exports selections joined by a semicolon", () => {
    const field = { type: "listbox", multiSelect: true };
    expect(exportCellText(field, encodeMultiValue(["a, b", "c"]))).toBe(
      "a, b; c",
    );
    expect(exportCellText({ type: "text", multiSelect: false }, "x")).toBe("x");
  });
});

describe("resolveRadioValues", () => {
  it("uses distinct export values as they are", () => {
    expect(resolveRadioValues(["Red", "Green", "Blue"])).toEqual([
      "Red",
      "Green",
      "Blue",
    ]);
  });

  it("falls back to the index for missing or duplicated export values", () => {
    expect(resolveRadioValues([undefined, "Yes", "Yes", "No"])).toEqual([
      "0",
      "1",
      "2",
      "No",
    ]);
  });
});
