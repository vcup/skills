/**
 * Pure preview logic for record text, shared by the renderer and its tests.
 *
 * This module has no React, DOM, or `@deepseek-ai/*` imports so the semantics can be
 * verified without a Host. It exists because "readable" and "byte-faithful" are two
 * different contracts and they must not be conflated:
 *
 * - **Original artifact bytes** are the user's own content. They carry a `digest` and are
 *   never transformed: a literal `&#45;` in the user's document stays `&#45;`, and the
 *   downloaded bytes remain exactly what the archive stored.
 * - **Generated projections** (the archive's `renderObject`/`renderViews` Markdown) are a
 *   rendering layer the Host builds with `safeMarkdown`, which encodes `&`, `-`, `_`, `[`,
 *   `]` etc. as numeric entities so record text can never become markup. Only that layer
 *   may be entity-decoded for display, and only back to plain text — never HTML.
 *
 * The discriminator is the `digest` field: generated views never carry one, original
 * artifacts always do. This keeps the download path and the display path independent.
 */
import type { Fields } from "./protocol.ts";

/** True when this content page is the Host's generated Markdown, not original bytes. */
export function isGeneratedProjection(content: Fields): boolean {
  return content.digest === undefined;
}

/**
 * Decode only numeric HTML entities (`&#45;`, `&#x5f;`, `&#91;` …) back to code points.
 *
 * This is deliberately narrow: it never parses named entities (`&amp;`), never evaluates
 * HTML, and never touches an original byte page. A malformed or out-of-range sequence is
 * left untouched rather than replaced with a substitute character.
 */
export function decodeEntities(value: string): string {
  return value.replace(/&#(x[0-9a-f]+|\d+);/giu, (match, code) => {
    const text = String(code);
    const point = text.toLowerCase().startsWith("x")
      ? Number.parseInt(text.slice(1), 16)
      : Number.parseInt(text, 10);
    if (!Number.isFinite(point) || point < 0 || point > 0x10ffff) return match;
    try { return String.fromCodePoint(point); } catch { return match; }
  });
}

/** One preview line, already classified and safe to render as React text/heading nodes. */
export type PreviewLine =
  | { readonly kind: "heading"; readonly level: 1 | 2 | 3; readonly children: readonly PreviewInline[] }
  | { readonly kind: "bullet" | "numbered"; readonly children: readonly PreviewInline[] }
  | { readonly kind: "text"; readonly children: readonly PreviewInline[] };

/** Inline content is plain text or bold text; nothing else is produced. */
export type PreviewInline =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "bold"; readonly text: string };

/** Split a line into inline text/bold, never producing HTML, links, images or handlers. */
export function previewInline(line: string): readonly PreviewInline[] {
  const parts = line.split(/(\*\*[^*]+\*\*)/u);
  const out: PreviewInline[] = [];
  for (const part of parts) {
    if (part === "") continue;
    const bold = /^\*\*([^*]+)\*\*$/u.exec(part);
    if (bold !== null) out.push({ kind: "bold", text: bold[1]! });
    else out.push({ kind: "text", text: part });
  }
  return out;
}

/**
 * Classify a decoded preview body into lines.
 *
 * Supported subset: `#`–`###` headings, `-`/`*` bullets, `1.` numbered items, and plain
 * paragraphs. Everything else — HTML tags, image syntax, link syntax, fenced code, block
 * quotes — stays as plain text, so it can never load a resource or change the page.
 */
export function previewLines(content: string): readonly PreviewLine[] {
  return content.split(/\r?\n/u).map((raw) => {
    const line = raw === "" ? "\u00a0" : raw;
    const heading = /^(#{1,3})\s+(.+)$/u.exec(line);
    if (heading) return { kind: "heading", level: heading[1]!.length as 1 | 2 | 3, children: previewInline(heading[2]!) } satisfies PreviewLine;
    const bullet = /^[-*]\s+(.+)$/u.exec(line);
    if (bullet) return { kind: "bullet", children: previewInline(bullet[1]!) } satisfies PreviewLine;
    const numbered = /^\d+\.\s+(.+)$/u.exec(line);
    if (numbered) return { kind: "numbered", children: previewInline(numbered[1]!) } satisfies PreviewLine;
    return { kind: "text", children: previewInline(line) } satisfies PreviewLine;
  });
}

/** The full display pipeline: decode only a generated projection, then classify lines. */
export function renderPreview(content: string, generated: boolean): readonly PreviewLine[] {
  return previewLines(generated ? decodeEntities(content) : content);
}
