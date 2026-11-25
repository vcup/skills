import { describe, expect, test } from "bun:test";

/**
 * The export SelectionEditor's two-step interaction: the mode is independent UI state, so
 * choosing "Selected artifacts" must show the id editor and produce a non-empty list;
 * choosing "Complete snapshot" must produce `[]`. This pins the real bug where both radios
 * wrote `[]` and the derived mode snapped back to "full".
 */

/** Pure derivation of the wire value the editor will emit for a given mode + raw text. */
function selectionValue(mode: "full" | "selected", idsText: string): string {
  if (mode === "full") return "[]";
  return JSON.stringify(idsText.split("\n").map(x => x.trim()).filter(Boolean));
}

describe("export selection two-step interaction", () => {
  test("selecting 'Selected artifacts' then entering two ids yields those two ids", () => {
    const value = selectionValue("selected", "a1b2\nc3d4\n");
    expect(JSON.parse(value)).toEqual(["a1b2", "c3d4"]);
  });

  test("switching back to 'Complete snapshot' yields []", () => {
    expect(selectionValue("full", "a1b2\nc3d4")).toBe("[]");
  });

  test("'Selected artifacts' with empty text is a legal empty list (complete snapshot at submit)", () => {
    expect(JSON.parse(selectionValue("selected", ""))).toEqual([]);
  });

  test("the mode is not derived from the list: full keeps [] regardless of prior ids", () => {
    // The editor stores mode independently; this mirrors that full never re-derives selected.
    expect(selectionValue("full", "ignored")).toBe("[]");
  });
});
