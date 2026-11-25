/**
 * The preview semantics boundary: what gets decoded/formatted vs what stays byte-faithful.
 *
 * These tests pin the exact distinction the critic's B3 required:
 * - a **generated projection** (no `digest`) is entity-decoded and lightly formatted;
 * - **original artifact bytes** (a `digest` is present) are never decoded, so a literal
 *   `&#45;` the user wrote stays `&#45;` and the download remains the original bytes;
 * - the safe Markdown subset produces only text/bold/heading/list nodes, never HTML, image,
 *   link, fenced-code or block-quote semantics.
 */
import { describe, expect, test } from "bun:test";
import { decodeEntities, isGeneratedProjection, previewInline, previewLines, renderPreview } from "./preview.ts";
import type { Fields } from "./protocol.ts";

describe("isGeneratedProjection", () => {
  test("a page without a digest is the Host's generated Markdown", () => {
    expect(isGeneratedProjection({ media_type: "text/markdown", text: "x" } as unknown as Fields)).toBe(true);
  });
  test("an original artifact page carries a digest and is never treated as generated", () => {
    expect(isGeneratedProjection({ digest: "a".repeat(64), text: "x" } as unknown as Fields)).toBe(false);
  });
});

describe("decodeEntities", () => {
  test("numeric decimal and hex entities decode; malformed/out-of-range stay literal", () => {
    expect(decodeEntities("a&#45;b&#95;c&#91;d")).toBe("a-b_c[d");
    expect(decodeEntities("&#x5f;")).toBe("_");
    expect(decodeEntities("&#99999999;")).toBe("&#99999999;");
    expect(decodeEntities("&#xZZ;")).toBe("&#xZZ;");
  });
  test("named entities are never decoded", () => {
    expect(decodeEntities("&amp;")).toBe("&amp;");
  });
});

describe("previewInline / previewLines", () => {
  test("bold is the only produced inline semantic; markdown syntax otherwise stays text", () => {
    expect(previewInline("**bold** and *not-italic* and [link](x) and ![img](y)")).toEqual([
      { kind: "bold", text: "bold" },
      { kind: "text", text: " and *not-italic* and [link](x) and ![img](y)" },
    ]);
  });
  test("headings, bullets and numbered items are classified; html/fence/quote are plain text", () => {
    const lines = previewLines("# Title\n- one\n1. two\n> quote\n```\ncode\n```\n<img src=x onerror=alert(1)>");
    expect(lines[0]).toEqual({ kind: "heading", level: 1, children: [{ kind: "text", text: "Title" }] });
    expect(lines[1]).toEqual({ kind: "bullet", children: [{ kind: "text", text: "one" }] });
    expect(lines[2]).toEqual({ kind: "numbered", children: [{ kind: "text", text: "two" }] });
    expect(lines[3]).toEqual({ kind: "text", children: [{ kind: "text", text: "> quote" }] });
    expect(lines[4]).toEqual({ kind: "text", children: [{ kind: "text", text: "```" }] });
    expect(lines[5]).toEqual({ kind: "text", children: [{ kind: "text", text: "code" }] });
    expect(lines[7]).toEqual({ kind: "text", children: [{ kind: "text", text: "<img src=x onerror=alert(1)>" }] });
  });
});

describe("renderPreview", () => {
  test("generated projections decode entities before formatting", () => {
    const lines = renderPreview("## Title&#45;one\n- a&#95;b", true);
    expect(lines[0]).toEqual({ kind: "heading", level: 2, children: [{ kind: "text", text: "Title-one" }] });
    expect(lines[1]).toEqual({ kind: "bullet", children: [{ kind: "text", text: "a_b" }] });
  });
  test("original artifact bytes are never entity-decoded", () => {
    const lines = renderPreview("literal &#45; stays", false);
    expect(lines[0]).toEqual({ kind: "text", children: [{ kind: "text", text: "literal &#45; stays" }] });
  });
});
