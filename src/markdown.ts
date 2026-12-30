/**
 * Swimlane diagrams inside Markdown (DD-032).
 *
 * A diagram is written as a fenced code block whose info string starts with
 * "swimlane", optionally followed by a name:
 *
 *     ```swimlane order-flow
 *     A = Customer
 *     ...
 *     ```
 *
 * Two ways to show it:
 * - {@link renderMarkdown} replaces each block with inline SVG, for static
 *   site generators and previews that accept HTML.
 * - {@link syncMarkdownImages} renders each block to an SVG file and keeps
 *   an image link right after the block, for places that cannot run code,
 *   such as GitHub. Files are returned, not written, so this module stays
 *   free of file system access; the CLI writes them.
 */

import { locate, parse } from "./parser.js";
import { markdownWording } from "./markdownwords.js";
import type { MarkdownWording, RegionReason, TextReason } from "./markdownwords.js";
import type { ParseOptions } from "./parser.js";
import type { Locale, RendererOptions, LayoutResult } from "./types.js";
import { increasingAnchors, lineAnchors, stepPlaces } from "./anchors.js";
import { layout } from "./layout.js";
import type { LayoutOptions } from "./forms.js";
import { render as renderLayout } from "./renderer.js";
import { SwimlaneProcessingError } from "./types.js";
import { escapeXml, sourceLines } from "./helpers.js";
import { scrollableHtml } from "./scroll.js";
import { checkPageOptions, checkSource, stated } from "./options.js";
import type { ScrollableOptions } from "./scroll.js";

/** A swimlane code block found in a Markdown document. */
export interface SwimlaneBlock {
  /** Name from the info string (`swimlane NAME`), or null */
  readonly name: string | null;
  /** Diagram source (the block's content) */
  readonly source: string;
  /** 1-indexed line of the opening fence */
  readonly startLine: number;
  /** 1-indexed line of the closing fence (the last line if the block is unclosed) */
  readonly endLine: number;
  /**
   * For each line of `source`, and then for the closing fence, how many
   * characters of the document's line stand before it: the marks of a
   * quote or a list item and the indentation (DD-107). A column of the
   * source plus its line's offset is the column of the document.
   */
  readonly offsets: readonly number[];
  /**
   * Set where a line looks like a swimlane block and Markdown does not read
   * it as one, or not surely (DD-107): why, and where in the document. The
   * block's `source` is then empty; it is told as an error, not drawn.
   */
  readonly problem?: { readonly message: string; readonly line: number; readonly column: number };
}

/** A problem in one block, with its position in the Markdown document. */
export interface MarkdownDiagramError {
  /** Block name, or the generated name for unnamed blocks */
  readonly name: string;
  readonly message: string;
  /** 1-indexed line in the Markdown document */
  readonly line: number;
  /**
   * 1-indexed column in the Markdown document, also in an indented block
   * or one in a list item or a quote; from {@link renderSwimlaneHtml}, which
   * sees only the block's source, and from a plugin that is not given the
   * document (a remark file without its text), the column in that source
   */
  readonly column?: number;
}

/** Options for {@link renderMarkdown} and {@link syncMarkdownImages}. */
export interface MarkdownOptions extends LayoutOptions, RendererOptions, Pick<ScrollableOptions, "maxHeight"> {
  /**
   * Name for unnamed blocks: `PREFIX-1`, `PREFIX-2`, ... in document order
   * (default "diagram"). Naming blocks (`swimlane NAME`) keeps file names
   * stable when blocks are added or moved.
   */
  readonly namePrefix?: string;
  /**
   * For editor previews that keep the text and the picture in step by
   * `data-line` (DD-055), as VS Code's Markdown preview does: the diagram is
   * drawn at full height (the box no longer scrolls up and down), with an
   * anchor element per source line that writes a step, at the row of the
   * first step written on it (lines whose rows would run back up are left
   * out), and the steps of every line in `data-suiren-lines`. Lines count
   * from 0 in the Markdown document, as in VS Code.
   */
  readonly lineAnchors?: boolean;
}

/** Options for the markdown-it and remark plugins (DD-050). */
export interface MarkdownPluginOptions extends MarkdownOptions {
  /**
   * Called for every block that cannot be rendered (the page then shows the
   * error and the source); a build can collect these and fail
   */
  readonly onError?: (error: MarkdownDiagramError) => void;
}

/** Options for {@link syncMarkdownImages}. */
export interface MarkdownImageOptions extends MarkdownOptions {
  /** Folder for the SVG files, relative to the Markdown file (default "diagrams") */
  readonly imageDir?: string;
}

/** An SVG file to write for {@link syncMarkdownImages}. */
export interface MarkdownImage {
  /** Path relative to the Markdown file, with "/" separators */
  readonly path: string;
  readonly svg: string;
  readonly block: SwimlaneBlock;
}

/** The image of a block that {@link syncMarkdownImages} could not render: not written. */
export interface MarkdownKeptImage {
  /** Path relative to the Markdown file, with "/" separators, as a {@link MarkdownImage} would have */
  readonly path: string;
  readonly block: SwimlaneBlock;
}

/** Result of {@link syncMarkdownImages}. */
export interface MarkdownSyncResult {
  /** The document with an image link after every diagram block */
  readonly markdown: string;
  /** SVG files to write */
  readonly images: readonly MarkdownImage[];
  /** Images of blocks that could not be rendered: not written, their files and links left as they were; a block keeps its image's name while it has an error */
  readonly kept: readonly MarkdownKeptImage[];
  /** Blocks that could not be rendered; their image links are left as they were */
  readonly errors: readonly MarkdownDiagramError[];
}

/**
 * An error of a block as a plugin tells it to its host (remark's
 * `file.message`): the heading and the message, in the language given.
 * Internal: not exported by the package.
 *
 * @internal
 */
export function diagramErrorText(error: MarkdownDiagramError, locale?: Locale): string {
  const w = markdownWording(locale);
  return `${w.heading}${w.then}${error.message}`;
}

/**
 * What the name of a diagram may be: the word after `swimlane` on its fence,
 * also for the plugins. A name that Windows keeps for a device (`CON`, `NUL`,
 * `COM1`, in any case) is none (DD-162): no image file can have it there.
 * Internal: not exported by the package.
 *
 * @internal
 */
export const NAME_PATTERN = /^(?!(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$)[A-Za-z0-9][A-Za-z0-9_-]*$/i;
const MARKER_BEGIN = /^<!-- suiren:begin (\S+) -->$/;
const MARKER_END = "<!-- suiren:end -->";
/** A line that is one link to an SVG alone, as the sync writes it between its markers */
const IMAGE_LINK = /^!\[(?:[^\]\\]|\\.)*\]\([^)]*\.svg\)$/;
/** Whether a line, or what is left of it, is blank to Markdown: spaces and tabs alone; any other space (U+3000, U+00A0) is text (DD-107) */
const isBlank = (text: string): boolean => !/[^ \t]/.test(text);
/** A line's content without its indentation, which is spaces and tabs alone */
const unindented = (text: string): string => text.replace(/^[ \t]+/, "");
/** A line's content as one of the sync's markers is compared: any space after one is harmless, since the line is HTML with it or without */
const markerText = (content: string): string => unindented(content).trimEnd();
/** Whether a line's content is one of the sync's markers */
const isMarker = (content: string): boolean => markerText(content) === MARKER_END || MARKER_BEGIN.test(markerText(content));
/** The byte order mark that some editors put at the start of a file */
const BOM = "﻿";
/** A line that opens a swimlane block, as an author writes it (DD-107) */
const SWIMLANE_FENCE = /^[ \t]*(?:(?:[-+*]|\d{1,9}[.)])[ \t]+|>[ \t]*)*(`{3,}|~{3,})[ \t]*swimlane(?:\s|$)/;
const THEMATIC_BREAK = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const ATX_HEADING = /^ {0,3}#{1,6}(?:[ \t]|$)/;
const SETEXT_UNDERLINE = /^(?:=+|-+)[ \t]*$/;
/** Link targets that markdown-it makes no link of, so that a definition with one is text to it */
const UNSAFE_TARGET = /^(?:(?:vbscript|javascript|file):|data:(?!image\/(?:gif|png|jpeg|webp);))/i;
/** Whether a line may be the one below a table's head: what follows, up to a blank line, is rows, not headings */
const tableRule = (rest: string): boolean => /^[ \t|:-]+$/.test(rest) && rest.includes("|") && rest.includes("-");
/** The cells of a line of a table */
const cells = (line: string): number => line.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).length;
const LIST_MARKER = /^([-+*]|(\d{1,9})[.)])/;
/** The block-level tags of CommonMark's HTML blocks of type 6 */
const BLOCK_TAGS = "address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul";
const OPEN_TAG = "<[A-Za-z][A-Za-z0-9-]*(?:\\s+[a-zA-Z_:][a-zA-Z0-9:._-]*(?:\\s*=\\s*(?:[^\"'=<>`\\x00-\\x20]+|'[^']*'|\"[^\"]*\"))?)*\\s*\\/?>";
/**
 * The HTML blocks of CommonMark (DD-107), in its order: how one starts, how it
 * ends (null: at a blank line), whether it may interrupt a paragraph, and
 * whether a reader sees its text (a comment, a script, or a declaration shows
 * nothing, so a fence inside it is hidden without a word)
 */
const HTML_BLOCKS: readonly { readonly start: RegExp; readonly end: RegExp | null; readonly interrupts: boolean; readonly shown: boolean }[] = [
  { start: /^<(?:script|style)(?=\s|>|$)/i, end: /<\/(?:script|pre|style|textarea)>/i, interrupts: true, shown: false },
  { start: /^<(?:pre|textarea)(?=\s|>|$)/i, end: /<\/(?:script|pre|style|textarea)>/i, interrupts: true, shown: true },
  { start: /^<!--/, end: /-->/, interrupts: true, shown: false },
  { start: /^<\?/, end: /\?>/, interrupts: true, shown: false },
  { start: /^<![A-Za-z]/, end: />/, interrupts: true, shown: false },
  { start: /^<!\[CDATA\[/, end: /\]\]>/, interrupts: true, shown: false },
  { start: new RegExp(`^</?(?:${BLOCK_TAGS})(?=\\s|/?>|$)`, "i"), end: null, interrupts: true, shown: true },
  { start: new RegExp(`^(?:${OPEN_TAG}|<\\/[A-Za-z][A-Za-z0-9-]*\\s*>)\\s*$`), end: null, interrupts: false, shown: true },
];

/** The HTML block that a line (from its indentation of at most 3 on) starts, if any */
function htmlStart(rest: string, afterParagraph: boolean): (typeof HTML_BLOCKS)[number] | undefined {
  const text = rest.replace(/^[ \t]*/, "");
  if (!text.startsWith("<")) return undefined;
  const found = HTML_BLOCKS.find((b) => b.start.test(text));
  return found && (!afterParagraph || found.interrupts) ? found : undefined;
}

/**
 * Finds the swimlane code blocks of a Markdown document as a CommonMark
 * reader sees them (DD-107): also in block quotes, in list items at any
 * depth, and in their mixes. Other code blocks, fenced or indented, are
 * skipped as a whole, so a swimlane example inside a longer fence is left
 * alone. A line that an author would take for a swimlane block and that
 * Markdown shows as text is a block with a `problem` and no source, so that
 * it is told, never skipped; one that a reader does not see (in an HTML
 * comment) is no block. Tabs count to the next stop of 4, a tab across a
 * container's column in part, as in CommonMark.
 *
 * @param markdown - Markdown text
 * @param options - Language of the problems (DD-106)
 * @returns Blocks in document order
 * @throws RangeError for invalid option values, or a text that is none
 */
export function findSwimlaneBlocks(markdown: string, options: ParseOptions = {}): SwimlaneBlock[] {
  checkSource("markdown", markdown);
  options = stated(options);
  return scanDocument(sourceLines(markdown), markdownWording(options.locale)).blocks.map(publicBlock);
}

/** A container that holds a line: a block quote, or a list item whose content starts `width` columns in */
interface Container {
  readonly kind: "quote" | "item";
  readonly width: number;
  /** For an item whose marker stands alone on its line: that line, 0-indexed (such an item ends at a blank line right after it) */
  readonly bare?: number;
}

/** A block as the scan finds it, with what writing next to it needs */
interface FoundBlock extends SwimlaneBlock {
  /** What stands before the content of a line inside its containers, written anew ("> ", spaces for a list item) */
  readonly prefix: string;
  /** What stands before the fence on its own line: the marks of its containers as written there */
  readonly lead: string;
  /**
   * The fence's line from where its containers end, its indentation written as spaces: a tab's width depends on the
   * column it starts at, which is not the same behind `prefix` as in the document
   */
  readonly opened: string;
  /** The containers it stands in, outermost first */
  readonly containers: readonly Container[];
  /** Whether a closing fence ends it (else the end of its container or of the document does) */
  readonly closed: boolean;
  /** Set on a line that only looks like a block: Markdown shows it as text, and a drawing writes it so (DD-107) */
  readonly text?: true;
}

/** What {@link scanMarkdown} reads */
interface MarkdownScan {
  readonly blocks: FoundBlock[];
  readonly code: readonly boolean[];
  readonly hidden: readonly boolean[];
  readonly inner: readonly string[];
  /** The containers that each marker of the sync stands in, by its line (0-indexed) */
  readonly open: ReadonlyMap<number, readonly Container[]>;
  /** For each line that starts text, a heading, code, HTML, or a break: how many quotes and list items it stands in ("1 2"); "table" on the line under a table's head; "" on the others */
  readonly held: readonly string[];
  /** For each line that starts a piece of the document, also one that ends a paragraph: what it is, and how many quotes and list items it stands in ("heading 1 2"); "" on the others */
  readonly pieces: readonly string[];
  /** What the reading of the lines after the last depends on, in one text */
  readonly state: string;
  /** Whether it has link reference definitions, which readers take out of their paragraphs at different times */
  readonly defines: boolean;
  /** The lines of the definitions that a reading apart has taken away (none in the other reading) */
  readonly defined: readonly boolean[];
  /** What stands on the lines read otherwise by a reader that takes a ">" for a quote's behind any indentation (or a block's start, below a quote in a quote) */
  readonly loose: readonly Cause[];
}

/** What leaves it unsure which lines are a block's: its place (1-indexed), and whether a tab is in it */
interface Cause {
  readonly line: number;
  readonly column: number;
  readonly tab: boolean;
}

/** The open fence of a scan: its character and length, its indentation, its depth of containers, and the swimlane block it holds */
interface OpenFence {
  readonly char: string;
  readonly length: number;
  readonly indent: number;
  readonly depth: number;
  readonly block: { name: string | null; startLine: number; content: string[]; offsets: number[]; prefix: string; lead: string; opened: string; containers: readonly Container[]; unsure?: Cause; tabbed?: true; fence?: Cause } | null;
}

/** Where a line is read: a character and its column (tabs stop every 4) */
interface Cursor {
  pos: number;
  col: number;
}

/**
 * Columns of spaces and tabs from the cursor on; with a limit, read no further than it needs, so that a line's
 * whitespace is not read anew for each of its containers
 */
function indentAt(text: string, at: Cursor, limit = Infinity): number {
  let col = at.col;
  for (let k = at.pos; k < text.length && col - at.col < limit; k++) {
    if (text[k] === " ") col++;
    else if (text[k] === "\t") col += 4 - (col % 4);
    else break;
  }
  return col - at.col;
}

/**
 * Moves the cursor over `n` columns of spaces and tabs (fewer where the
 * text ends or has something else). A tab that stands across the last
 * column is taken in part, as CommonMark takes it (DD-107): the cursor
 * stays on it, at the column where the part ends, and what is left of it is
 * the content's (whitespace, as CommonMark's spaces for it are).
 */
function skip(text: string, at: Cursor, n: number): void {
  const end = at.col + n;
  while (at.col < end && at.pos < text.length) {
    const c = text[at.pos];
    if (c === " ") at.col++;
    else if (c === "\t") {
      const stop = at.col + 4 - (at.col % 4);
      if (stop > end) {
        at.col = end;
        return;
      }
      at.col = stop;
    } else break;
    at.pos++;
  }
}
/** A block quote's marker at the cursor: up to 3 spaces, ">", and one space or one column of a tab if there is one */
function quoteMarker(text: string, at: Cursor): Cursor | null {
  const indent = indentAt(text, at);
  if (indent > 3) return null;
  const next = { ...at };
  skip(text, next, indent);
  if (text[next.pos] !== ">") return null;
  next.pos++;
  next.col++;
  // One space after ">", or one column of a tab (the rest of the tab is the content's)
  if (text[next.pos] === " " || text[next.pos] === "\t") skip(text, next, 1);
  return next;
}

/**
 * Where the end of a line begins that holds one mark of a thematic break and blanks alone (its length, if none): no
 * break starts before it. A line of many list marks asks at each of them, and the pattern alone would read on to the
 * line's end each time
 */
function breakStart(text: string): number {
  let mark = "";
  let start = text.length;
  for (; start > 0; start--) {
    const c = text[start - 1];
    if (c === " " || c === "\t" || c === mark) continue;
    if (mark !== "" || (c !== "-" && c !== "*" && c !== "_")) break;
    mark = c;
  }
  return start;
}

/**
 * A list item's marker at the cursor, with the column its content starts at;
 * after a paragraph only an item that may interrupt it (not empty; an
 * ordered one that starts at 1)
 */
function listMarker(text: string, at: Cursor, afterParagraph: boolean, breaks = breakStart(text)): { at: Cursor; width: number } | null {
  const indent = indentAt(text, at);
  if (indent > 3) return null;
  const next = { ...at };
  skip(text, next, indent);
  const rest = text.slice(next.pos);
  if (next.pos >= breaks && THEMATIC_BREAK.test(rest)) return null;
  const marker = LIST_MARKER.exec(rest);
  if (!marker) return null;
  const after = rest[marker[0].length];
  if (after !== undefined && after !== " " && after !== "\t") return null;
  next.pos += marker[0].length;
  next.col += marker[0].length;
  const empty = isBlank(rest.slice(marker[0].length));
  if (afterParagraph && (empty || (marker[2] !== undefined && Number(marker[2]) !== 1))) return null;
  if (empty) return { at: { pos: text.length, col: next.col + 1 }, width: indent + marker[0].length + 1 };
  const spaces = indentAt(text, next);
  if (spaces >= 5) {
    // Content that is indented code: the item's content starts one column after the marker
    skip(text, next, 1);
    return { at: next, width: indent + marker[0].length + 1 };
  }
  skip(text, next, spaces);
  return { at: next, width: indent + marker[0].length + spaces };
}

/**
 * What stands before the content of a fence's line, as a drawing's first
 * line takes it: the line's own marks, with a tab among them written as
 * spaces up to the content's column (a tab taken in part would else be
 * dropped with the fence, and the drawing would leave its container)
 */
function leadOf(text: string, at: Cursor): string {
  const marks = text.slice(0, at.pos);
  if (!marks.includes("\t") && text[at.pos] !== "\t") return marks;
  let written = "";
  for (const c of marks) written += c === "\t" ? " ".repeat(4 - (written.length % 4)) : c;
  return written + " ".repeat(Math.max(0, at.col - written.length));
}

/**
 * Whether a tab right after the ">" of a quote that does not open its line
 * stands before the content: readers count such a tab's columns from
 * different places (CommonMark from the line's start, markdown-it otherwise
 * in places), so what is indentation there is not certain (DD-107). A tab
 * after a ">" that opens its line, and one before nothing, are certain.
 */
function unsureTab(text: string, at: Cursor): boolean {
  return /.>\t/.test(text.slice(0, at.pos + 1)) && !isBlank(text.slice(at.pos));
}

/** The column that a place of a line stands at (0-indexed), its tabs counted to the next stop of 4 */
function columnAt(text: string, pos: number): number {
  let col = 0;
  for (let k = 0; k < pos; k++) col += text[k] === "\t" ? 4 - (col % 4) : 1;
  return col;
}

/** What the tabs of a line of a block leave of it */
interface TabReading {
  /** Why it is unsure which lines or which text are the block's */
  readonly unsure?: Cause;
  /** Its text begins with a tab, after the containers' marks and indentation */
  readonly tabbed?: true;
  /** A fence behind spaces and a tab, inside a container: where its block has a line of the kind above, unsure too */
  readonly fence?: Cause;
}

/**
 * Reads the tabs of a line of a block (DD-107). Unsure is a tab right after a ">" that does not open its line, and one
 * in the marks and indentation that the line goes on with, which readers count from different places (a list item's
 * continuation). A tab after those is the diagram's text, as in a file; but inside a container, whether a fence behind
 * a tab closes the block depends on where the tab's columns are counted from.
 *
 * @param i - The line, 0-indexed
 * @param at - Past the containers that the line goes on with
 */
function tabsOf(text: string, i: number, at: Cursor): TabReading {
  const found = (pos: number): Cause => ({ line: i + 1, column: pos + 1, tab: true });
  if (unsureTab(text, at)) return { unsure: found(text.search(/.>\t/) + 2) };
  const rest = text.slice(at.pos);
  if (isBlank(rest)) return {};
  // (a tab right after a ">" that opens the line is certain)
  const marks = text.slice(0, at.pos).replace(/^>\t/, ">");
  if (marks.includes("\t")) return { unsure: found(text.indexOf("\t")) };
  if (marks === ">") return {};
  // A tab taken in part is in the indentation; one that is whole stands after it
  if (rest[0] === "\t" && at.col > columnAt(text, at.pos)) return { unsure: found(at.pos) };
  // (outside every container a tab is the diagram's text, wherever it stands)
  if (marks === "" || !/^ *\t/.test(rest)) return {};
  const tab = found(text.indexOf("\t", at.pos));
  const fence = /^[ \t]*(?:```|~~~)/.test(rest);
  if (rest[0] !== "\t") return fence ? { fence: tab } : {};
  return fence ? { unsure: tab } : { tabbed: true };
}

/**
 * Whether the line (from the cursor) is a heading or a thematic break, its
 * indentation counted in columns: what is left of a tab taken in part after
 * a ">" is spaces to CommonMark, so `>`, a tab, and `#` is a heading (DD-107)
 */
function headingOrBreak(text: string, at: Cursor): boolean {
  const rest = " ".repeat(Math.min(indentAt(text, at), 4)) + text.slice(at.pos).replace(/^[ \t]*/, "");
  return THEMATIC_BREAK.test(rest) || ATX_HEADING.test(rest);
}

/** Whether a line (from the cursor) starts a block that ends a paragraph, so it is no lazy line of it */
function startsBlock(text: string, at: Cursor): boolean {
  const rest = text.slice(at.pos);
  if (indentAt(text, at) > 3) return false;
  // Below a container that the line does not go on with, any list item starts (the rule for one after a paragraph is the paragraph's own)
  return quoteMarker(text, at) !== null || listMarker(text, at, false) !== null || /^[ \t]*(?:`{3,}|~{3,})/.test(rest) || headingOrBreak(text, at) || htmlStart(rest, true) !== undefined;
}

/**
 * Whether a line outside its containers ends their paragraph for markdown-it
 * though it is indented by four columns or more: below a quote in a quote,
 * where that no longer counts for the start of a block (DD-107)
 */
function endsNested(text: string, at: Cursor, quotes: readonly number[], matched: number): boolean {
  return (quotes.at(-2) ?? -1) >= matched && startsBlock(unindented(text.slice(at.pos)), { pos: 0, col: 0 });
}

/**
 * Whether a line that a list item does not hold ends the item's paragraph for
 * markdown-it though it is indented by four columns or more, where CommonMark
 * reads a lazy line (DD-107). markdown-it measures the indentation from the
 * item's text, which the line does not reach, so a quote's mark, a fence, a
 * heading, a break, or HTML ends the paragraph and the item there, and the
 * line is indented code. An item's mark does so only in an item of an item
 * that does not hold the line either: four columns past what is around its
 * own list, it is the paragraph's for every reader.
 *
 * @param stack - The open containers, of which the line goes on with the first `matched`
 */
function endsItem(text: string, at: Cursor, stack: readonly Container[], matched: number): boolean {
  if (stack[matched].kind !== "item") return false;
  const rest = unindented(text.slice(at.pos));
  const start: Cursor = { pos: 0, col: 0 };
  return listMarker(rest, start, false) === null ? startsBlock(rest, start) : stack[matched + 1]?.kind === "item";
}

/**
 * Whether the line (from the cursor) goes on with a container, and if so
 * moves the cursor past the container's marks or indentation
 *
 * @param i - The line, 0-indexed
 * @param loose - Whether a ">" goes on with a quote behind any indentation, as in markdown-it
 */
function goesOn(text: string, at: Cursor, container: Container, i: number, loose: boolean): boolean {
  if (container.kind === "quote") {
    if (loose) {
      const next = { ...at };
      skip(text, next, indentAt(text, next));
      if (text[next.pos] === ">") Object.assign(at, next);
    }
    const next = quoteMarker(text, at);
    if (next) Object.assign(at, next);
    return next !== null;
  }
  // A blank line goes on with a list item, and loses what of its spaces the item takes; not right after a bare marker.
  // (Each test reads no more than the item's width: a line is read once, however many items it goes through)
  const short = indentAt(text, at, container.width) < container.width;
  const blank = (): boolean => isBlank(text.slice(at.pos));
  if (container.bare === i - 1 ? short || blank() : short && !blank()) return false;
  skip(text, at, container.width);
  return true;
}

/**
 * Reads a link reference definition (`[label]: target "title"`) at the
 * start of a paragraph, as markdown-it does (DD-107): the label, the target,
 * and the title may each stand on the next line, and the label and the title
 * go over several. A title that is not one, on a line below the target, is
 * the text after the definition.
 *
 * @param first - The paragraph's first line, without its indentation
 * @param next - The paragraph's line this many lines on, without its indentation, or null after its last
 * @returns How many lines the definition takes, and whether markdown-it takes it for one too; null if it is none
 */
function readDefinition(first: string, next: (k: number) => string | null): { readonly count: number; readonly taken: boolean } | null {
  if (!first.startsWith("[")) return null;
  let line = first;
  let pos = 1;
  let count = 1;
  const more = (): boolean => {
    const read = next(count);
    if (read === null) return false;
    line = read;
    pos = 0;
    count++;
    return true;
  };
  /** Moves over spaces, and to the next line where nothing else is left */
  const space = (): void => {
    do {
      while (line[pos] === " " || line[pos] === "\t") pos++;
    } while (pos >= line.length && more());
  };
  let named = false;
  for (let length = 0; ; pos++, length++) {
    while (pos >= line.length) if (!more()) return null;
    if (line[pos] === "]") break;
    if (line[pos] === "[" || length > 999) return null;
    named ||= line[pos].trim() !== "";
    if (line[pos] === "\\" && pos + 1 < line.length) pos++;
  }
  if (!named || line[pos + 1] !== ":") return null;
  pos += 2;
  space();
  const from = pos;
  if (line[pos] === "<") {
    for (pos++; line[pos] !== ">"; pos++) {
      if (pos >= line.length || line[pos] === "<") return null;
      if (line[pos] === "\\") pos++;
    }
    pos++;
  } else {
    let depth = 0;
    for (; pos < line.length && line[pos] > " " && line[pos] !== "\x7F"; pos++) {
      if (line[pos] === "\\" && pos + 1 < line.length && line[pos + 1] !== " ") pos++;
      else if (line[pos] === "(") depth++;
      else if (line[pos] === ")" && --depth < 0) break;
    }
    if (pos === from || depth !== 0) return null;
  }
  const target = line.slice(from, pos).replace(/^<|>$/g, "").replace(/\\([!-/:-@[-`{-~])/g, "$1").trim();
  let taken = !UNSAFE_TARGET.test(target);
  // Without a title the definition ends here, if nothing else stands on the line
  const bare = isBlank(line.slice(pos)) ? count : null;
  const [end, ending] = [pos, count];
  space();
  const quote = line[pos];
  if ((pos > end || count > ending) && (quote === '"' || quote === "'" || quote === "(")) {
    const close = quote === "(" ? ")" : quote;
    let empty = true;
    for (pos++; ; pos++, empty = false) {
      if (pos >= line.length) {
        if (!more()) break;
        pos = -1;
      } else if (line[pos] === close) {
        if (isBlank(line.slice(pos + 1))) return { count, taken };
        // (an empty title with text after it is no definition to markdown-it)
        if (empty) taken = false;
        break;
      } else if (line[pos] === "(" && close === ")") break;
      else if (line[pos] === "\\") pos++;
    }
  }
  return bare === null ? null : { count: bare, taken };
}

/**
 * Reads a Markdown document as {@link readLines} does, and a second time as
 * markdown-it does where that may differ (DD-107): a link reference
 * definition is no paragraph there, so the line after it starts anew (a line
 * that is one HTML tag alone starts an HTML block), and a ">" goes on with a
 * quote behind any indentation. A block that only one of the two readings
 * has is told, not drawn.
 */
function scanMarkdown(lines: readonly string[], w: MarkdownWording, within: readonly Container[] = []): MarkdownScan {
  const scan = readLines(lines, w, within, false);
  if (!scan.defines && scan.loose.length === 0) return scan;
  const other = readLines(lines, w, within, true);
  const theirs = new Map(other.blocks.map((b) => [b.startLine, b]));
  const ours = new Set(scan.blocks.map((b) => b.startLine));
  const plain = (b: FoundBlock): string => b.source.replace(/^[ \t]+/gm, "").trimEnd();
  const told = (b: FoundBlock): FoundBlock => {
    const column = lines[b.startLine - 1].search(/(?:`{3,}|~{3,})[ \t]*swimlane/) + 1;
    if (scan.defines) return textBlock(w, b.startLine - 1, column, "definition");
    // The line that the readers take differently: the nearest one down to the block's own, or else the first among the
    // block's lines (without a definition, the second reading is made for such a line alone)
    return unread(b, w, scan.loose.filter((cause) => cause.line <= b.startLine).at(-1) ?? scan.loose[0]);
  };
  const blocks = scan.blocks.map((b) => {
    const their = theirs.get(b.startLine);
    if (b.problem || (their && !their.problem && plain(their) === plain(b))) return b;
    return their?.problem && scan.defines ? their : told(b);
  });
  for (const b of other.blocks) if (!ours.has(b.startLine)) blocks.push(b.problem ? b : told(b));
  blocks.sort((a, b) => a.startLine - b.startLine);
  const either = (a: readonly boolean[], b: readonly boolean[]): boolean[] => a.map((x, k) => x || b[k]);
  /**
   * What each line is to the two readings, in one text where they differ, so that a line counts as the same only if
   * it is to both. A definition itself shows nothing, wherever it stands: its line has nothing, and the place that
   * the first reading has there (the start of its paragraph) is that of the text that goes on with the paragraph
   */
  const each = (ours: readonly string[], theirs: readonly string[]): string[] => {
    let begun = "";
    return ours.map((mine, k) => {
      if (other.defined[k]) {
        begun = mine || begun;
        return "";
      }
      const own = mine === "" && !isBlank(scan.inner[k]) ? begun : mine;
      begun = "";
      return own === theirs[k] ? own : `${own}|${theirs[k]}`;
    });
  };
  // A marker that one of them has in code or HTML is none
  return { ...scan, blocks, code: either(scan.code, other.code), hidden: either(scan.hidden, other.hidden), held: each(scan.held, other.held), pieces: each(scan.pieces, other.pieces), state: scan.state + other.state };
}

/**
 * The cause on a line that readers take differently: the first tab of its indentation, or else what stands behind it
 *
 * @param i - The line, 0-indexed
 * @param at - Past the containers that the line goes on with, whose marks and indentation leave nothing unsure
 */
function causeAt(text: string, i: number, at: Cursor): Cause {
  const indentation = /^[ \t]*/.exec(text.slice(at.pos))![0];
  const tab = indentation.indexOf("\t");
  return { line: i + 1, column: at.pos + (tab < 0 ? indentation.length : tab) + 1, tab: tab >= 0 };
}

/** A block that is not read because its lines are unsure: told at what makes them so */
function unread(block: Pick<FoundBlock, "name" | "startLine" | "endLine" | "prefix" | "lead" | "opened" | "containers" | "closed">, w: MarkdownWording, { line, column, tab }: Cause): FoundBlock {
  return { ...block, source: "", offsets: [0], problem: { message: tab ? w.tabInIndent : w.spacesBeforeMark, line, column } };
}

/**
 * How many lines of YAML front matter a document begins with (0 for none):
 * from a first line `---`, after a byte order mark or not, to the first later
 * line `---` or `...`, each at column 1 with only spaces and tabs after it.
 * Front matter is no Markdown, so its lines hold no block. Internal: not
 * exported by the package.
 */
export function frontMatterLines(lines: readonly string[]): number {
  if (!/^\uFEFF?---[ \t]*$/.test(lines[0] ?? "")) return 0;
  for (let k = 1; k < lines.length; k++) {
    if (/^(?:---|\.\.\.)[ \t]*$/.test(lines[k])) return k + 1;
  }
  return 0;
}

/**
 * {@link scanMarkdown} of a whole document, whose front matter is read as
 * blank lines: they leave nothing open, and every line keeps its number. (A
 * piece of a document has no front matter, whatever it begins with.)
 */
function scanDocument(lines: readonly string[], w: MarkdownWording): MarkdownScan {
  const front = frontMatterLines(lines);
  return scanMarkdown(front === 0 ? lines : lines.map((line, k) => (k < front ? "" : line)), w);
}

/** A line that looks like a swimlane block and that Markdown reads as text, or that readers take for different things */
function textBlock(w: MarkdownWording, i: number, column: number, why: TextReason): FoundBlock {
  return {
    name: null,
    source: "",
    startLine: i + 1,
    endLine: i + 1,
    offsets: [0],
    prefix: "",
    lead: "",
    opened: "",
    containers: [],
    closed: true,
    text: true,
    problem: { message: w.text(why), line: i + 1, column },
  };
}

/** What {@link readLines} remembers from one line to the next */
interface Reading {
  /** The block quotes and list items that are open, outermost first */
  readonly stack: Container[];
  /** Where in the stack its block quotes are, in rising order */
  readonly quotes: number[];
  /** A copy of the stack as it is, for the lines that leave it as it is; unset once it changes */
  copy?: readonly Container[];
  /** What the last line left open inside them */
  leaf: "none" | "paragraph" | "code" | "html";
  /** The last lazy line of a paragraph, which is no line of a table (-1: none) */
  lazy: number;
  /** Whether the open paragraph is a table's rows (while `leaf` is "paragraph") */
  table: boolean;
  /**
   * Whether an underline makes the open paragraph a heading: not a table, nor
   * one that begins with a link reference definition (unless read apart)
   */
  titled: boolean;
  /** The line after the last definition read apart */
  past: number;
  /** Whether there is any definition in the document */
  defines: boolean;
  /** What stands on the lines on which the reading apart may go on with other containers than this one */
  readonly loose: Cause[];
  /** The open HTML block, while `leaf` is "html" */
  html: (typeof HTML_BLOCKS)[number];
  /** The open fenced code block, of any language */
  fence: OpenFence | null;
}

/**
 * Reads a Markdown document line by line as CommonMark does for what
 * matters here (DD-107): block quotes and list items as containers, a
 * paragraph's lazy lines, fenced and indented code, and HTML blocks: a
 * fence inside one is no block (hidden in a comment; told where a reader sees
 * it as text, as in `<details>` before a blank line). A fence after a blank
 * line inside `<details>` is a block, as Markdown reads it.
 *
 * @param within - The containers open before the first line (none at a document's start)
 * @param apart - Whether to read as markdown-it does: a link reference definition is taken out of its paragraph as
 *   soon as it is read, so that the next line follows no paragraph (CommonMark takes it out when the paragraph ends),
 *   and a ">" goes on with a quote behind any indentation
 * @returns The swimlane blocks, which lines are code, which lines an HTML block holds after its first, each line's content inside its containers, the containers open at the sync's markers, and how the lines after the last are read
 */
function readLines(lines: readonly string[], w: MarkdownWording, within: readonly Container[], apart: boolean): MarkdownScan {
  const blocks: FoundBlock[] = [];
  const code = lines.map(() => false);
  const hidden = lines.map(() => false);
  const inner = [...lines];
  const open = new Map<number, readonly Container[]>();
  const held = lines.map(() => "");
  const pieces = lines.map(() => "");
  const defined = lines.map(() => false);
  const reading: Reading = {
    // A bare marker among them is not right before the first line: no blank line ends its item any more
    stack: within.map((c) => ({ ...c, bare: undefined })),
    quotes: within.flatMap((c, k) => (c.kind === "quote" ? [k] : [])),
    leaf: "none",
    lazy: -1,
    table: false,
    titled: false,
    past: 0,
    defines: false,
    loose: [],
    html: HTML_BLOCKS[0],
    fence: null,
  };
  const standing = (): string => `${reading.quotes.length} ${reading.stack.length - reading.quotes.length}`;
  const copied = (): readonly Container[] => (reading.copy ??= [...reading.stack]);
  const enter = (container: Container): void => {
    if (container.kind === "quote") reading.quotes.push(reading.stack.length);
    reading.stack.push(container);
    reading.copy = undefined;
  };
  const isTable = (i: number): boolean => reading.lazy < i - 1 && tableRule(inner[i]) && cells(inner[i]) === cells(inner[i - 1]);
  /** The paragraph's line `j` if it goes on there (perhaps as a lazy line), without its marks and indentation, else null */
  const paragraphLine = (j: number): string | null => {
    if (j >= lines.length) return null;
    const at: Cursor = { pos: 0, col: 0 };
    reading.stack.every((container) => goesOn(lines[j], at, container, j, apart));
    const rest = unindented(lines[j].slice(at.pos));
    return rest === "" || startsBlock(lines[j], at) ? null : rest;
  };
  const prefixOf = (containers: readonly Container[]): string => containers.map((c) => (c.kind === "quote" ? "> " : " ".repeat(c.width))).join("");
  const close = (endLine: number, closer: number | null): void => {
    const b = reading.fence?.block;
    reading.fence = null;
    if (!b) return;
    const offsets = [...b.offsets, closer ?? b.offsets[b.offsets.length - 1] ?? 0];
    const found = { name: b.name, startLine: b.startLine, endLine, prefix: b.prefix, lead: b.lead, opened: b.opened, containers: b.containers, closed: closer !== null };
    const unsure = b.unsure ?? (b.tabbed ? b.fence : undefined);
    blocks.push(unsure ? unread(found, w, unsure) : { ...found, source: b.content.join("\n"), offsets });
  };
  for (let i = 0; i < lines.length; i++) {
    const text = lines[i];
    const breaks = breakStart(text);
    const at: Cursor = { pos: i === 0 && text.startsWith(BOM) ? 1 : 0, col: 0 };
    // The containers that the line goes on with
    let matched = 0;
    for (const container of reading.stack) {
      if (at.pos >= text.length) {
        // Nothing is left of the line: every item goes on, up to the next quote, but a bare one right after its marker
        matched = blankEnd(matched, i);
        break;
      }
      // A ">" behind a tab or 4 spaces, in a block of a quote: no quote mark to CommonMark, while markdown-it reads the
      // quote on; which lines are the block's is not certain (DD-107). The indentation of the list items around the
      // quote is theirs, and counts for neither reader
      if (reading.fence?.block && matched === reading.quotes[0] && indentAt(text, at, 4) >= 4 && /^[ \t]*>/.test(text.slice(at.pos))) reading.fence.block.unsure ??= causeAt(text, i, at);
      if (!goesOn(text, at, container, i, apart)) {
        if (!apart && goesOn(text, { ...at }, container, i, true)) reading.loose.push(causeAt(text, i, at));
        break;
      }
      matched++;
    }
    if (apart && i < reading.past) {
      // A line of a definition, after its first
      inner[i] = text.slice(at.pos);
      defined[i] = true;
      continue;
    }
    if (reading.fence !== null) {
      const f: OpenFence = reading.fence;
      if (matched >= f.depth) {
        code[i] = true;
        if (f.block) {
          const tabs = tabsOf(text, i, at);
          f.block.unsure ??= tabs.unsure;
          f.block.tabbed ||= tabs.tabbed;
          f.block.fence ??= tabs.fence;
        }
        const rest = text.slice(at.pos);
        if (indentAt(text, at) <= 3 && new RegExp(`^[ \\t]*\\${f.char}{${f.length},}[ \\t]*$`).test(rest)) {
          // The closing fence's offset: past what its line loses of the fence's indentation (characters, not columns)
          const closer = { ...at };
          skip(text, closer, Math.min(indentAt(text, at), f.indent));
          close(i + 1, closer.pos);
          continue;
        }
        if (f.block) {
          skip(text, at, f.indent);
          f.block.content.push(text.slice(at.pos));
          f.block.offsets.push(at.pos);
        }
        continue;
      }
      // Its container ended: so did the fence, unclosed
      close(i, null);
      reading.leaf = "none";
    }
    if (reading.leaf === "code") {
      if (matched === reading.stack.length && (isBlank(text.slice(at.pos)) || indentAt(text, at) >= 4)) {
        code[i] = true;
        continue;
      }
      reading.leaf = "none";
    }
    if (reading.leaf === "html") {
      const rest = text.slice(at.pos);
      if (matched === reading.stack.length && !(reading.html.end === null && isBlank(rest))) {
        // A line of the HTML block: raw text for the browser
        hidden[i] = true;
        inner[i] = rest;
        if (reading.html.shown && SWIMLANE_FENCE.test(rest)) blocks.push(textBlock(w, i, columnOf(i, at.pos), "html"));
        if (reading.html.end?.test(rest)) reading.leaf = "none";
        continue;
      }
      reading.leaf = "none";
    }
    if (matched < reading.stack.length) {
      // (a table has no lazy lines: one ends it, and its list item or quote with it)
      // (for markdown-it a block's start behind four columns ends the paragraph below a quote in a quote, and below a list item)
      const ends = (): boolean => endsNested(text, at, reading.quotes, matched) || endsItem(text, at, reading.stack, matched);
      if (reading.leaf === "paragraph" && !reading.table && !isBlank(text.slice(at.pos)) && !startsBlock(text, at) && !(apart && ends())) {
        // A lazy line of the paragraph: the containers stay open
        if (!apart && ends()) reading.loose.push(causeAt(text, i, at));
        inner[i] = text.slice(at.pos);
        reading.lazy = i;
        if (isMarker(inner[i])) open.set(i, copied());
        if (SWIMLANE_FENCE.test(inner[i])) blocks.push(textBlock(w, i, columnOf(i, at.pos), "lazy"));
        continue;
      }
      reading.stack.length = matched;
      while ((reading.quotes.at(-1) ?? -1) >= matched) reading.quotes.pop();
      reading.copy = undefined;
      reading.leaf = "none";
    }
    // A line of spaces that are no blanks ends a table, and is text after it
    if (reading.table && reading.leaf === "paragraph" && text.slice(at.pos).trim() === "") reading.leaf = "none";
    // New containers
    for (;;) {
      const quote = quoteMarker(text, at);
      if (quote) {
        Object.assign(at, quote);
        enter({ kind: "quote", width: 0 });
        reading.leaf = "none";
        continue;
      }
      // (any item ends a table, also one that may not interrupt a paragraph)
      const item = listMarker(text, at, reading.leaf === "paragraph" && !reading.table, breaks);
      if (!item) break;
      Object.assign(at, item.at);
      enter({ kind: "item", width: item.width, ...(item.at.pos >= text.length ? { bare: i } : {}) });
      reading.leaf = "none";
    }
    const rest = text.slice(at.pos);
    inner[i] = rest;
    if (isMarker(rest)) open.set(i, copied());
    if (isBlank(rest)) {
      reading.leaf = "none";
      continue;
    }
    if (reading.leaf !== "paragraph") held[i] = standing();
    const indent = indentAt(text, at);
    if (indent >= 4 && (reading.leaf !== "paragraph" || reading.table)) {
      reading.leaf = "code";
      code[i] = true;
      pieces[i] = `code ${standing()}`;
      continue;
    }
    const opening = indent <= 3 ? /^[ \t]*(`{3,}|~{3,})(.*)$/.exec(rest) : null;
    if (opening && !(opening[1][0] === "`" && opening[2].includes("`"))) {
      code[i] = true;
      pieces[i] = `fence ${standing()}`;
      reading.leaf = "none";
      const words = opening[2].trim().split(/\s+/);
      reading.fence = {
        char: opening[1][0],
        length: opening[1].length,
        indent,
        depth: reading.stack.length,
        block: words[0] === "swimlane" ? { name: words[1] !== undefined && NAME_PATTERN.test(words[1]) ? words[1] : null, startLine: i + 1, content: [], offsets: [], prefix: prefixOf(reading.stack), lead: leadOf(text, at), opened: " ".repeat(indent) + rest.replace(/^[ \t]*/, ""), containers: copied(), unsure: unsureTab(text, at) ? { line: i + 1, column: text.search(/.>\t/) + 3, tab: true } : undefined } : null,
      };
      continue;
    }
    const started: (typeof HTML_BLOCKS)[number] | undefined = indent <= 3 ? htmlStart(rest, reading.leaf === "paragraph") : undefined;
    if (started) {
      // An HTML block (DD-107): what follows on its lines is the browser's, up to its end
      reading.html = started;
      pieces[i] = `html ${standing()}`;
      reading.leaf = started.end?.test(rest) ? "none" : "html";
      continue;
    }
    if (SWIMLANE_FENCE.test(rest)) {
      // After a paragraph, an item numbered other than 1 is no item, and its fence is text (CommonMark)
      const numbered = /^[ \t]*(\d{1,9})[.)][ \t]/.exec(rest);
      blocks.push(textBlock(w, i, columnOf(i, at.pos), opening ? "backtick" : numbered && Number(numbered[1]) !== 1 && reading.leaf === "paragraph" ? "number" : "indent"));
    }
    // An underline of "=" or "-" makes the paragraph a heading, which ends it (DD-107); as a lazy line it is text (above)
    const below: boolean = reading.leaf === "paragraph";
    const underline: boolean = below && reading.titled && indent <= 3 && SETEXT_UNDERLINE.test(unindented(rest));
    if (!below) reading.table = false;
    else if (isTable(i)) {
      reading.table = true;
      pieces[i] = held[i] = "table";
      // Its head starts it, also right after a line of text
      pieces[i - 1] ||= `text ${standing()}`;
    }
    reading.leaf = underline || headingOrBreak(text, at) ? "none" : "paragraph";
    if (reading.leaf === "none") {
      pieces[i] = `${underline ? "underline" : "heading"} ${standing()}`;
      continue;
    }
    if (below) {
      reading.titled = reading.titled && !reading.table;
      continue;
    }
    pieces[i] = `text ${standing()}`;
    const read = readDefinition(unindented(rest), (k) => paragraphLine(i + k));
    if (read) reading.defines = true;
    reading.titled = !read || apart;
    if (read?.taken && apart) {
      // Its lines are gone, and the next starts anew
      reading.past = i + read.count;
      reading.leaf = "none";
      pieces[i] = held[i] = "";
      defined[i] = true;
    }
  }
  const state = JSON.stringify([reading.stack.map((c) => [c.kind, c.width, c.bare === lines.length - 1]), reading.leaf, reading.titled, reading.table, reading.lazy === lines.length - 1, reading.leaf === "html" && HTML_BLOCKS.indexOf(reading.html), reading.fence && { ...reading.fence, block: null }]);
  // A fence open at the end runs to the last line
  if (reading.fence !== null) close(lines.length, null);
  blocks.sort((a, b) => a.startLine - b.startLine);
  return { blocks, code, hidden, inner, open, held, pieces, state, defines: reading.defines, defined, loose: reading.loose };

  /** How many containers a line goes on with whose text is used up after the first `from` of them */
  function blankEnd(from: number, i: number): number {
    let low = 0;
    let high = reading.quotes.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (reading.quotes[middle] < from) low = middle + 1;
      else high = middle;
    }
    const quote = reading.quotes[low];
    if (quote !== undefined) return quote;
    const last = reading.stack.length - 1;
    return reading.stack[last].bare === i - 1 ? Math.max(from, last) : reading.stack.length;
  }

  /** The column of the fence on a line that looks like a swimlane block, from the content of its line on */
  function columnOf(i: number, pos: number): number {
    return pos + SWIMLANE_FENCE.exec(lines[i].slice(pos))![0].search(/[`~]/) + 1;
  }
}

/** What each line of a scan is, in one text: the blocks as they are found or told, code, lines inside HTML, and the sync's markers */
function kinds({ blocks, code, hidden, open }: MarkdownScan): string {
  return JSON.stringify([blocks.map(publicBlock), code, hidden, [...open.keys()]]);
}

/**
 * Takes the text of the first comment line of a diagram (`# Title`), used
 * as its accessible title and image alt text when it has no `title` line
 * (DD-081). The first line and an `ids` line (DD-130) may stand before it.
 */
function firstComment(source: string): string | null {
  for (const line of sourceLines(source)) {
    const trimmed = line.trim();
    if (trimmed === "" || trimmed.toLowerCase() === "swimlane" || /^ids(?:\s+[0-9]+)?(?:\s+[#＃].*)?$/.test(trimmed)) continue;
    if (trimmed.startsWith("#")) return trimmed.replace(/^#+\s*/, "") || null;
    return null;
  }
  return null;
}

/**
 * A column of a block's source as a column of the document (DD-086): a line
 * of an indented block lost what stands before it in the document (up to
 * its fence's indentation; in the plugins also the marks of a list item or a
 * quote, DD-093), which the column gets back. A line that is not the end of
 * its line in the document (a tab read as spaces) has no column there.
 *
 * @param lines - The document's lines
 * @param line - 1-indexed line of the block's source
 */
function documentColumn(lines: readonly string[], block: SwimlaneBlock, line: number, column: number): number | undefined {
  // The finder knows what stands before each line (DD-107); a plugin's block, read by another parser, does not
  if (line <= block.offsets.length - 1) return column + block.offsets[line - 1];
  const written = lines[block.startLine + line - 1];
  const read = sourceLines(block.source)[line - 1];
  if (written === undefined || !written.endsWith(read)) return undefined;
  return column + written.length - read.length;
}

/**
 * Names every block: its own name, or the prefix and its position. A block
 * with a problem takes no number from the others: it is named by its line.
 */
function blockNames(blocks: readonly SwimlaneBlock[], prefix: string): string[] {
  let unnamed = 0;
  return blocks.map((b) => b.name ?? (b.problem ? `${prefix}-line-${b.startLine}` : `${prefix}-${++unnamed}`));
}

/** What the diagrams of a page so far have taken: the names that their ids are made from, and the ids */
export interface PageIds {
  readonly names: Set<string>;
  readonly ids: Set<string>;
}

/**
 * Draws a block under its own name, or, where an earlier block has that name
 * or an id that the drawing would have, under the first free of `NAME-2`,
 * `NAME-3`, ...: the id of one diagram can be that of a part of another
 * (`a-title` is also the title's of `a`). Internal: not exported by the
 * package.
 *
 * @param used - What earlier blocks have taken; what this one takes is added
 * @param draw - Draws the block with ids made from the name given
 * @param htmlOf - The HTML of a drawing, whose ids are read
 */
export function drawFree<T>(name: string, used: PageIds, draw: (idName: string) => T, htmlOf: (drawn: T) => string): T {
  for (let n = 1; ; n++) {
    const idName = n === 1 ? name : `${name}-${n}`;
    if (used.names.has(idName)) continue;
    const drawn = draw(idName);
    // (a text of a diagram is escaped, so only an attribute reads so)
    const ids = Array.from(htmlOf(drawn).matchAll(/ id="([^"]*)"/g), (m) => m[1]);
    if (ids.some((id) => used.ids.has(id))) continue;
    used.names.add(idName);
    for (const id of ids) used.ids.add(id);
    return drawn;
  }
}

/** A block as the public API gives it, without what the scan keeps for writing */
function publicBlock({ name, source, startLine, endLine, offsets, problem }: SwimlaneBlock): SwimlaneBlock {
  return { name, source, startLine, endLine, offsets, ...(problem ? { problem } : {}) };
}

/**
 * Renders one block, translating error positions to the document.
 *
 * @param lines - The document's lines, which give an error in an indented
 *   block the column of the document (DD-086, DD-093); without them the
 *   column is the block's ({@link renderSwimlaneHtml}, given only the source)
 * @param idName - The name the diagram's ids are made from, where it is not the block's (a page with two blocks of one name)
 */
function renderBlock(
  block: SwimlaneBlock,
  name: string,
  options: MarkdownOptions,
  scrollable = false,
  anchorClass = "",
  lines?: readonly string[],
  idName = name
): { svg: string; title: string } | MarkdownDiagramError {
  if (block.problem) return { name, ...block.problem };
  try {
    // A parse error in the language of the generated text (DD-106)
    const parsed = parse(block.source, { locale: options.locale });
    // A title line names the diagram (DD-081); without one, the first comment line or the block's name
    const title = parsed.title ?? firstComment(block.source) ?? name;
    const result = layout(parsed, options);
    const renderOptions = {
      ...options,
      title: options.title ?? title,
      idPrefix: options.idPrefix ? `${options.idPrefix}-${idName}` : `suiren-${idName}`,
      ...(scrollable && options.lineAnchors ? { maxHeight: "none" } : {}),
    };
    // Inline diagrams scroll in a box with sticky lane names (DD-037)
    const svg = scrollable ? scrollableHtml(result, renderOptions) : renderLayout(result, renderOptions);
    if (!scrollable) return { svg, title };
    return { svg: blockHtml(svg, options.lineAnchors ? anchorsHtml(block, result, anchorClass) : null), title };
  } catch (e) {
    if (!(e instanceof SwimlaneProcessingError)) throw e;
    const column = e.column === undefined ? undefined : lines ? documentColumn(lines, block, e.line ?? 1, e.column) : e.column;
    return { name, message: e.message, line: block.startLine + (e.line ?? 1), ...(column === undefined ? {} : { column }) };
  }
}

/**
 * Replaces every swimlane code block with the rendered diagram, wrapped in
 * `<div class="suiren-diagram-block">`: a scroll box whose lane names stay
 * in view (see renderScrollable, DD-037), so a wide or tall diagram is shown
 * at full size instead of being shrunk. A block that cannot be rendered
 * stays visible as code, preceded by an error message, so a document never
 * loses content. Use it in static site generators or Markdown previews that
 * accept HTML; the default theme here is "auto". Every diagram has ids of
 * its own: a block whose name or ids an earlier one has gets `NAME-2`, ... in them.
 *
 * @param markdown - Markdown text
 * @param options - Layout and render options for every diagram
 * @returns Markdown with inline SVG
 * @throws RangeError for invalid option values, also without a diagram, or a text that is none
 */
export function renderMarkdown(markdown: string, options: MarkdownOptions = {}): string {
  checkSource("markdown", markdown);
  options = stated(options);
  checkPageOptions(options);
  const lines = sourceLines(markdown);
  const w = markdownWording(options.locale);
  // A line that only looks like a block stays as it is: an error written next to it would change what Markdown
  // reads around it (DD-107); the command, the check, and the sync tell it
  const blocks = scanDocument(lines, w).blocks.filter((b) => !b.text);
  if (blocks.length === 0) return markdown;
  const names = blockNames(blocks, options.namePrefix ?? "diagram");
  // Runs of lines joined at the end, never spread into arguments: a long document overflowed the stack
  const out: (readonly string[])[] = [];
  let next = 0;
  const used: PageIds = { names: new Set(), ids: new Set() };
  blocks.forEach((block, k) => {
    out.push(lines.slice(next, block.startLine - 1));
    const draw = (idName: string) => renderBlock(block, names[k], { theme: "auto", ...options }, true, "", lines, idName);
    const result = drawFree(names[k], used, draw, (drawn) => ("svg" in drawn ? drawn.svg : ""));
    // In a quote or a list item, every line keeps the marks of its containers (DD-107)
    const within = (html: string): string[] => html.split("\n").map((line, i) => (i === 0 ? block.lead : block.prefix) + line);
    if ("svg" in result) {
      // Wide or tall diagrams scroll at full size with their lane names in view (DD-035, DD-037);
      // a blank line ends the HTML before a line that follows it at once, which would be read as part of it (DD-107)
      out.push(within(result.svg.trimEnd()));
      if (!isBlank(lines[block.endLine] ?? "")) out.push([block.prefix.trimEnd()]);
    } else {
      out.push(within(errorHtml(result, w)), [block.prefix.trimEnd()], [block.prefix + block.opened], lines.slice(block.startLine, block.endLine));
    }
    next = block.endLine;
  });
  out.push(lines.slice(next));
  return out.flat().join("\n");
}

/** Options for {@link renderSwimlaneHtml}. */
export interface SwimlaneHtmlOptions extends MarkdownOptions {
  /**
   * Name of the block (`swimlane NAME`), or the generated name of an
   * unnamed one; diagram IDs are made from it (default "diagram")
   */
  readonly name?: string;
  /** 1-indexed line of the opening fence in the document, for error positions (default 1) */
  readonly startLine?: number;
  /** Classes for the line anchors besides `suiren-line-anchor` (`lineAnchors`; VS Code: "code-line") */
  readonly anchorClass?: string;
}

/**
 * Renders the source of one swimlane code block to HTML, as
 * {@link renderMarkdown} does for each block: the diagram in a
 * `<div class="suiren-diagram-block">` scroll box, or, if the source has an
 * error, a `<p class="suiren-error">` message followed by the source as a
 * code block. Used by the markdown-it and remark plugins.
 *
 * @param source - Diagram source (the block's content)
 * @param options - Block name, fence line, and layout and render options
 * @returns HTML and, for a source with an error, the error
 * @throws RangeError for invalid option values, or a text that is none
 */
export function renderSwimlaneHtml(
  source: string,
  options: SwimlaneHtmlOptions = {}
): { readonly html: string; readonly error?: MarkdownDiagramError } {
  checkSource("source", source);
  return swimlaneHtml(source, options);
}

/**
 * {@link renderSwimlaneHtml} for the plugins, which may know the whole
 * document (markdown-it's source, the text of remark's file): with its
 * text, an error in an indented block has the column of the document (DD-093).
 * Internal: not exported by the package.
 *
 * @param markdown - The Markdown document that holds the block, if known
 * @param idName - The name the diagram's ids are made from, if not the block's ({@link drawFree})
 */
export function swimlaneHtml(
  source: string,
  options: SwimlaneHtmlOptions,
  markdown?: string,
  idName?: string
): { readonly html: string; readonly error?: MarkdownDiagramError } {
  options = stated(options);
  checkPageOptions(options);
  const { name = "diagram", startLine = 1, anchorClass = "", ...rest } = options;
  const lineCount = sourceLines(source).length;
  const block: SwimlaneBlock = { name, source, startLine, endLine: startLine + lineCount + 1, offsets: [] };
  const lines = markdown === undefined ? undefined : sourceLines(markdown);
  const result = renderBlock(block, name, { theme: "auto", ...rest }, true, anchorClass, lines, idName);
  if ("svg" in result) return { html: result.svg };
  return { html: `${errorHtml(result, markdownWording(rest.locale))}\n<pre><code class="language-swimlane">${escapeXml(source)}</code></pre>\n`, error: result };
}

/** The wrapper of an inline diagram, with its line anchors (DD-055) */
function blockHtml(svg: string, anchors: { html: string; lines: string } | null): string {
  if (!anchors) return `<div class="suiren-diagram-block">\n${svg}\n</div>\n`;
  return `<div class="suiren-diagram-block" style="position: relative" data-suiren-lines="${anchors.lines}">\n${svg}\n${anchors.html}</div>\n`;
}

/** Space above an anchored step when an editor aligns its anchor at the top */
const ANCHOR_MARGIN = 8;

/**
 * Anchor elements for editor scroll sync (DD-055): one per line that writes a
 * step, at the row of the first step written on it, for the longest run of
 * them that keeps going down; and the steps written on every line, for
 * marking the line under the cursor.
 */
function anchorsHtml(block: SwimlaneBlock, result: LayoutResult, anchorClass: string): { html: string; lines: string } {
  const places = locate(block.source);
  const top = result.offsetY ?? 0;
  // The lane names stay above the diagram while it scrolls; steps are aligned below them
  const align = (result.orientation === "horizontal" ? 0 : result.headerHeight) + ANCHOR_MARGIN;
  const docLine = (line: number): number => block.startLine - 1 + line;
  const className = escapeXml(["suiren-line-anchor", anchorClass].filter((c) => c !== "").join(" "));
  const span = (line: number, at: number): string =>
    `<span class="${className}" data-line="${docLine(line)}" aria-hidden="true" style="position: absolute; left: 0; top: ${at}px; width: 1px; height: 1px; pointer-events: none"></span>\n`;
  const anchors = increasingAnchors(lineAnchors(places, result), (a) => a.rowTop);
  // A title line above every step is where the drawing begins: its band is at the top (DD-081)
  const title = places.title && (anchors.length === 0 || places.title.line < anchors[0].line) ? span(places.title.line, 0) : "";
  const html = title + anchors.map((a) => span(a.line, Math.max(0, Math.round(a.rowTop - top - align)))).join("");
  const lines: Record<string, string[]> = {};
  for (const m of stepPlaces(places)) {
    const key = String(docLine(m.line));
    if (!(lines[key] ?? []).includes(m.id)) lines[key] = [...(lines[key] ?? []), m.id];
  }
  return { html, lines: escapeXml(JSON.stringify(lines)) };
}

/** The message shown above a block that could not be rendered, in the words given */
function errorHtml(error: MarkdownDiagramError, w: MarkdownWording): string {
  return `<p class="suiren-error"><strong>${w.heading}</strong>${w.where(error.line, error.column)}${escapeXml(error.message)}</p>`;
}

/** The column of a block's opening fence in the document (1-indexed) */
const fenceColumn = (lines: readonly string[], block: SwimlaneBlock): number => lines[block.startLine - 1].search(/[`~]/) + 1;

/** Why the sync writes no image of a block, apart from errors of its diagram */
interface Refusal {
  /** Another block's image would be the same file */
  readonly twin?: MarkdownDiagramError;
  /** The block has no closing fence */
  readonly unclosed?: MarkdownDiagramError;
}

/**
 * The refusals of every block of a scan, in its order; a block that is not
 * read (`problem`) has none.
 *
 * @param names - The blocks' names ({@link blockNames})
 */
function refusalsOf(lines: readonly string[], blocks: readonly FoundBlock[], names: readonly string[], w: MarkdownWording): readonly Refusal[] {
  // Two blocks of one name would write one image, the second silently over the first (DD-107): neither is written.
  // Names that differ only in case are one name to a file system that ignores it
  const twins = new Map<string, { readonly name: string; readonly line: number }[]>();
  blocks.forEach((b, k) => {
    const key = names[k].toLowerCase();
    if (!b.problem) twins.set(key, [...(twins.get(key) ?? []), { name: names[k], line: b.startLine }]);
  });
  return blocks.map((block, k): Refusal => {
    if (block.problem) return {};
    const name = names[k];
    const error = (message: string): MarkdownDiagramError => ({ name, message, line: block.startLine, column: fenceColumn(lines, block) });
    const others = twins.get(name.toLowerCase())!.filter((o) => o.line !== block.startLine);
    // A block of the very same name is named first
    const same = others.find((o) => o.name === name);
    const twin = same ? error(w.twice(name, same.line)) : others.length > 0 ? error(w.twiceCase(others[0].name, others[0].line)) : undefined;
    // Every line after an unclosed block, up to the end of its quote, list item, or document, is the block's: so would an image be
    return { twin, unclosed: block.closed ? undefined : error(w.unclosed) };
  });
}

/**
 * The blocks of a document that {@link syncMarkdownImages} refuses whatever
 * their diagrams say: one image for two blocks, or no closing fence; in the
 * order of the blocks, for `suiren check`. Internal: not exported by the
 * package.
 *
 * @param options - The name prefix of unnamed blocks, and the language
 * @throws RangeError for a language other than "en" and "ja", or a text that is none
 */
export function refusedBlocks(markdown: string, options: Pick<MarkdownImageOptions, "namePrefix" | "locale"> = {}): MarkdownDiagramError[] {
  checkSource("markdown", markdown);
  const lines = sourceLines(markdown);
  const w = markdownWording(options.locale);
  const { blocks } = scanDocument(lines, w);
  const refusals = refusalsOf(lines, blocks, blockNames(blocks, options.namePrefix ?? "diagram"), w);
  return refusals.flatMap(({ twin, unclosed }) => [twin, unclosed].filter((e) => e !== undefined));
}

/** The image region that a block is to have: the name of its image, and its three lines without marks */
interface WantedRegion {
  readonly name: string;
  readonly lines: readonly string[];
}

/** An image region of a document: the name in its begin marker, and its first and last line (0-indexed) */
interface ImageRegion {
  readonly name: string;
  readonly start: number;
  readonly end: number;
}

/** A replacement of the lines [start, end) by new ones, for the image of one block; `region` is the region it replaces, if any */
interface RegionEdit {
  readonly block: number;
  readonly start: number;
  readonly end: number;
  readonly lines: readonly string[];
  readonly region?: ImageRegion;
}

/** Why the image of a block was left alone: its region and what is wrong with it, or null for a block without a region */
type LeftRegion = (ImageRegion & { readonly why: RegionReason }) | null;

/**
 * Puts the image region of every block into a document so that nothing else
 * of it changes (DD-107, item 23). The edits are planned, applied, and the
 * result is read again: a line outside them that is something else then, or
 * stands in other lists or quotes, or a second run that would write
 * something else, takes the edit before it back, until all is in order. The
 * blocks whose edit was taken back are in `left`: their lines stay as they are.
 *
 * @param wanted - For each block of the scan its region, or null for one that gets none
 * @param names - The names of the blocks that are drawn, whose regions no other block takes
 */
function writeRegions(lines: readonly string[], scan: MarkdownScan, w: MarkdownWording, wanted: readonly (WantedRegion | null)[], names: ReadonlySet<string>): { readonly lines: readonly string[]; readonly left: ReadonlyMap<number, LeftRegion> } {
  const settle = (from: readonly string[], read: MarkdownScan, without: ReadonlyMap<number, LeftRegion>) => {
    const plan = planRegions(from, read, w, wanted, names);
    const left = new Map([...plan.left, ...without]);
    for (let tries = 0; ; tries++) {
      const edits = plan.edits.filter((e) => !left.has(e.block));
      const out = applied(from, edits);
      if (sameLines(out, from)) return { lines: from, read, left, edits };
      const then = scanDocument(out, w);
      const changed = firstChange(read, then, edits, plan.regionLines);
      if (changed === null) return { lines: out, read: then, left, edits };
      // The edit before the line that changed; after many of them all, so that no document takes long
      const cause = edits.filter((e) => e.start <= changed).at(-1) ?? edits[0];
      for (const edit of tries < MOST_TRIES ? [cause] : edits) left.set(edit.block, leftBecause(edit, read));
    }
  };
  let without: ReadonlyMap<number, LeftRegion> = new Map();
  for (let tries = 0; ; tries++) {
    const first = settle(lines, scan, without);
    if (first.lines === lines) return first;
    const second = settle(first.lines, first.read, new Map());
    if (second.lines === first.lines) return first;
    const again = second.edits.filter((e) => !sameLines(e.lines, first.lines.slice(e.start, e.end))).map((e) => e.block);
    const causes = first.edits.filter((e) => tries >= MOST_TRIES || again.includes(e.block));
    const left = new Map(first.left);
    for (const edit of causes.length > 0 ? causes : first.edits) left.set(edit.block, leftBecause(edit, scan));
    without = left;
  }
}

/** After how many edits taken back one by one the others are taken back at once */
const MOST_TRIES = 16;

const sameLines = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((line, k) => line === b[k]);

/** The region that an edit would have replaced, and why it is left alone; null for an edit that adds one */
function leftBecause({ region }: RegionEdit, { open, inner }: MarkdownScan): LeftRegion {
  if (!region) return null;
  const at = (k: number): string => JSON.stringify((open.get(k) ?? []).map((c) => [c.kind, c.width]));
  const link = inner.slice(region.start + 1, region.end).some((line) => IMAGE_LINK.test(line.trim()));
  return { ...region, why: at(region.start) === at(region.end) && link ? "after" : "apart" };
}

/** The lines with the edits in them. From the end; of two edits at one line, the one that replaces a region first, so that a region written before it (a block's new one, right after the block) is not taken away with it (DD-107) */
function applied(lines: readonly string[], edits: readonly RegionEdit[]): readonly string[] {
  // Runs of lines joined at the end: a splice for each edit takes the square of a long document
  const out: (readonly string[])[] = [];
  let next = 0;
  for (const edit of [...edits].sort((a, b) => a.start - b.start || a.end - b.end)) {
    out.push(lines.slice(next, edit.start), edit.lines);
    next = edit.end;
  }
  out.push(lines.slice(next));
  return out.flat();
}

/**
 * The first line (0-indexed, of the document before) outside the edits that
 * is something else after them, or stands in other lists or quotes: a block,
 * code, a line inside HTML, a marker, or the start of a text, heading, code,
 * HTML, table, or break; null if every line is what it was. How deep the
 * lines of image regions stand does not count: they are the sync's.
 */
function firstChange(before: MarkdownScan, after: MarkdownScan, edits: readonly RegionEdit[], regionLines: readonly boolean[]): number | null {
  const place: (number | undefined)[] = [];
  let moved = 0;
  let line = 0;
  for (const edit of [...edits].sort((a, b) => a.start - b.start || a.end - b.end)) {
    for (; line < edit.start; line++) place[line] = line + moved;
    line = Math.max(line, edit.end);
    moved += edit.lines.length - (edit.end - edit.start);
  }
  for (; line < before.inner.length; line++) place[line] = line + moved;
  const blocksOf = (scan: MarkdownScan, at: (k: number) => number | undefined): Map<number | undefined, string> => {
    const found = new Map<number | undefined, string>();
    for (const b of scan.blocks) found.set(at(b.startLine - 1), JSON.stringify([b.name, b.source, b.offsets, at(b.endLine - 1), b.problem?.message, b.problem?.column]));
    return found;
  };
  const [was, is] = [blocksOf(before, (k) => place[k]), blocksOf(after, (k) => k)];
  for (let k = 0; k < before.inner.length; k++) {
    const at = place[k];
    if (at === undefined) continue;
    const same = before.code[k] === after.code[at] && before.hidden[k] === after.hidden[at] && before.open.has(k) === after.open.has(at) && (regionLines[k] || before.pieces[k] === after.pieces[at]);
    // Indented code and HTML keep the spaces that their containers leave them
    const spaced = before.hidden[k] || /^(?:code|html) /.test(before.pieces[k]);
    if (!same || (spaced && !regionLines[k] && before.inner[k] !== after.inner[at]) || was.get(at) !== is.get(at)) return k;
  }
  return null;
}

/**
 * Where the image region of each block goes: into the document's region of
 * its name, or the one right after it, or a new one (see
 * {@link syncMarkdownImages}); a region that holds more than one image link
 * is left alone.
 */
function planRegions(
  lines: readonly string[],
  scan: MarkdownScan,
  w: MarkdownWording,
  wanted: readonly (WantedRegion | null)[],
  names: ReadonlySet<string>
): { readonly edits: readonly RegionEdit[]; readonly left: ReadonlyMap<number, LeftRegion>; readonly regionLines: readonly boolean[] } {
  const { blocks, code, hidden, inner, open } = scan;
  // Existing regions (0-indexed, inclusive), outside code blocks; each line read once, however many
  // begin markers lack an end (reading on from each one took the square of their number)
  // Inside a quote or a list item, a marker is read without the marks before it (DD-107)
  const trimmed = inner.map(markerText);
  /** Whether a line is a marker: not inside code, nor inside an HTML block that began before it (a comment) */
  const marker = (k: number): boolean => !code[k] && !hidden[k];
  /** The first end marker, and the first begin marker, at or after each line, or the number of lines */
  const nextEnd: number[] = [];
  const nextBegin: number[] = [];
  /** The first line of code at or after each line: a region holds none, or replacing it would take a block away */
  const nextCode: number[] = [];
  for (let k = lines.length, end = lines.length, begin = lines.length, inCode = lines.length; k >= 0; k--) {
    if (k < lines.length && marker(k) && trimmed[k] === MARKER_END) end = k;
    if (k < lines.length && marker(k) && MARKER_BEGIN.test(trimmed[k])) begin = k;
    if (k < lines.length && code[k]) inCode = k;
    nextEnd[k] = end;
    nextBegin[k] = begin;
    nextCode[k] = inCode;
  }
  const regions: ImageRegion[] = [];
  for (let k = 0; k < lines.length; k++) {
    const begin = MARKER_BEGIN.exec(trimmed[k]);
    if (!begin || !marker(k)) continue;
    // A begin marker with another one before the next end has no end: the next end is the other's
    const end = nextEnd[k + 1];
    if (end < lines.length && end < nextBegin[k + 1] && end < nextCode[k + 1]) {
      regions.push({ name: begin[1], start: k, end });
      k = end;
    }
  }
  /** The lines of the regions, which the sync writes anew */
  const written = lines.map(() => false);
  for (const { start, end } of regions) written.fill(true, start, end + 1);

  /**
   * What the lines after a region keep with these containers open before
   * them, instead of those that the region leaves open (DD-107): 0 if one is
   * something else then (blocks, code, HTML, markers), 1 if one stands in
   * more or fewer quotes or list items (outside the sync's regions), 2 if all
   * stay as they are. Read up to where both readings are in one state, from
   * which on they are the same: a few lines, then twice as many each time.
   */
  const keeps = (region: { readonly end: number }, containers: readonly Container[]): 0 | 1 | 2 => {
    const from = region.end + 1;
    const left = open.get(region.end) ?? [];
    for (let count = 4; ; count *= 2) {
      const after = lines.slice(from, from + count);
      const [now, then] = [left, containers].map((within) => scanMarkdown(after, w, within));
      if (kinds(now) !== kinds(then)) return 0;
      // The image of a block among them is written with the marks of its containers now: they are to be the marks of its line then
      if (now.blocks.some((b, k) => b.closed && !b.problem && scanMarkdown([b.prefix + MARKER_END], w, then.blocks[k].containers).inner[0] !== MARKER_END)) return 0;
      if (now.state === then.state || from + count >= lines.length) return now.held.some((h, k) => h !== then.held[k] && !written[from + k]) ? 1 : 2;
    }
  };

  const edits: RegionEdit[] = [];
  const left = new Map<number, LeftRegion>();
  const prefixAt = (k: number): string => lines[k].slice(0, lines[k].length - inner[k].length);
  /** Whether a region holds more than the image link that is written anew: a line of a person's, or a second link (DD-107) */
  const holdsMore = ({ start, end }: ImageRegion): boolean => {
    // (a line of spaces of any kind shows nothing, so nothing is lost with it)
    const held = inner.slice(start + 1, end).filter((line) => line.trim() !== "");
    return held.length > 1 || held.some((line) => !IMAGE_LINK.test(line.trim()));
  };
  /** The regions taken so far, by their first line: one region is one block's */
  const taken = new Set<number>();
  blocks.forEach((block, k) => {
    const want = wanted[k];
    if (!want) return;
    /** The region's lines inside the containers of the line it replaces, or of the block: a list item's mark once, a quote's on each line (DD-107) */
    const within = (prefix: string): string[] => {
      const goOn = prefix.replace(/[-+*]|\d+[.)]/g, (mark) => " ".repeat(mark.length));
      return want.lines.map((line, j) => (j === 0 ? prefix : goOn) + line);
    };
    let probe = block.endLine;
    while (probe < lines.length && isBlank(inner[probe])) probe++;
    // Its own region right after it first (of two regions of its name, the one beside it), else one elsewhere
    const named = regions.find((r) => r.start === probe && r.name === want.name && !taken.has(r.start)) ?? regions.find((r) => r.name === want.name && !taken.has(r.start));
    // The region right after the block, unless it is another block's by its name, or taken (DD-107)
    const following = named ? undefined : regions.find((r) => r.start === probe && !taken.has(r.start) && (r.name === want.name || !names.has(r.name)));
    const region = named ?? following;
    if (region) taken.add(region.start);
    if (region && holdsMore(region)) {
      left.set(k, { ...region, why: "holds" });
      return;
    }
    // One in other containers is taken into the block's, unless what follows keeps more with it where it is
    const stays = following && keeps(following, block.containers) < keeps(following, open.get(following.start) ?? []);
    const own = named ?? (stays ? following : undefined);
    if (own) {
      // In the marks of its first line; a byte order mark before them stays at the document's start alone
      const anew = within(prefixAt(own.start).replace(/^\uFEFF/, ""));
      if (lines[own.start].startsWith(BOM)) anew[0] = BOM + anew[0];
      edits.push({ block: k, start: own.start, end: own.end + 1, lines: anew, region: own });
      return;
    }
    const end = following ? following.end + 1 : block.endLine;
    // At the top a blank line stands between; in a quote it would end the quote, in a list item loosen the list
    edits.push({ block: k, start: block.endLine, end, lines: block.prefix === "" ? ["", ...want.lines] : within(block.prefix), ...(following ? { region: following } : {}) });
  });
  return { edits: edits.sort((a, b) => a.start - b.start || a.end - b.end), left, regionLines: written };
}

/**
 * A title as the alt text of an image link, so that a reader of the Markdown
 * sees it as written: a backslash before every mark that would be read as
 * Markdown, but none before a "_" inside a word or a "&" that begins no
 * character reference.
 */
function altText(title: string): string {
  return title.replace(/[[\]\\*`~<]|(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])|&(?=(?:[A-Za-z][A-Za-z0-9]*|#[0-9]+|#[xX][0-9A-Fa-f]+);)/gu, "\\$&");
}

/**
 * Renders every swimlane code block to an SVG file and keeps an image link
 * for it, between `<!-- suiren:begin NAME -->` and `<!-- suiren:end -->`
 * markers. Where the link goes:
 *
 * 1. If the document already has a region for this name, it is updated
 *    where it is, so a region may be moved, for example above a block that
 *    is folded away in `<details>`.
 * 2. Otherwise a region directly after the block (blank lines allowed) is
 *    replaced, which follows a renamed block; one outside the quote or the
 *    list item of its block is written into it, or stays where it is if the
 *    lines after it would be read otherwise or stand deeper there.
 * 3. Otherwise a new region is added after the block.
 *
 * Nothing outside the regions changes: where a region taken apart by hand
 * (its lines in different lists or quotes, or something else than its link
 * between its markers) could not be written without that, it stays as it is,
 * its block's image goes to `kept`, and an error says what to do (DD-107).
 *
 * Running it again changes nothing unless a diagram changed, so it is safe
 * to run on every commit. The code block itself stays as the editable
 * source. Files are named after the block (`swimlane NAME`) or numbered
 * with the name prefix. The default theme here is "auto", so one file
 * follows the reader's light or dark preference.
 *
 * @param markdown - Markdown text
 * @param options - Image folder, name prefix, and layout and render options
 * @returns Updated Markdown, SVG files to write, and errors
 * @throws RangeError for invalid option values, also without a diagram, or a text that is none
 */
export function syncMarkdownImages(
  markdown: string,
  options: MarkdownImageOptions = {}
): MarkdownSyncResult {
  checkSource("markdown", markdown);
  options = stated(options);
  checkPageOptions(options);
  const lines = sourceLines(markdown);
  const w = markdownWording(options.locale);
  const scan = scanDocument(lines, w);
  const { blocks } = scan;
  const names = blockNames(blocks, options.namePrefix ?? "diagram");
  const dir = (options.imageDir ?? "diagrams").replace(/\\/g, "/").replace(/\/+$/, "");
  // The document's line end: what it has, with a line feed where it has several kinds
  const eol = markdown.includes("\r\n") ? "\r\n" : markdown.includes("\n") || !markdown.includes("\r") ? "\n" : "\r";
  const refusals = refusalsOf(lines, blocks, names, w);
  /** Each block's image, or why it has none */
  const drawings = blocks.map((block, k): { readonly path: string; readonly svg: string; readonly wanted: WantedRegion } | MarkdownDiagramError => {
    const name = names[k];
    const { twin, unclosed } = refusals[k];
    if (twin) return twin;
    const result = renderBlock(block, name, { theme: "auto", ...options }, false, "", lines);
    if (!("svg" in result)) return result; // Any existing image stays as it is
    if (unclosed) return unclosed;
    const path = `${dir === "" ? "" : `${dir}/`}${name}.svg`;
    const alt = altText(result.title);
    // Parentheses would end a Markdown link's target early: encoded as well as spaces and angle brackets
    const target = encodeURI(path).replace(/[()]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
    return { path, svg: result.svg, wanted: { name, lines: [`<!-- suiren:begin ${name} -->`, `![${alt}](${target})`, MARKER_END] } };
  });
  const written = writeRegions(lines, scan, w, drawings.map((d) => ("svg" in d ? d.wanted : null)), new Set(names.filter((_, k) => !blocks[k].problem)));

  const images: MarkdownImage[] = [];
  const kept: MarkdownKeptImage[] = [];
  const errors: MarkdownDiagramError[] = [];
  blocks.forEach((block, k) => {
    const drawing = drawings[k];
    const left = written.left.get(k);
    if ("svg" in drawing && left === undefined) {
      images.push({ path: drawing.path, svg: drawing.svg, block: publicBlock(block) });
      return;
    }
    if (!("svg" in drawing)) errors.push(drawing);
    else if (left) {
      const { start, end, why } = left;
      errors.push({ name: names[k], message: w.region(why, start + 1, end + 1), line: start + 1, column: lines[start].indexOf("<!--") + 1 });
    } else errors.push({ name: names[k], message: w.beside, line: block.startLine, column: fenceColumn(lines, block) });
    // A block that is not drawn keeps its image's name, so that a run over several documents sees it (DD-107)
    if (!block.problem) kept.push({ path: `${dir === "" ? "" : `${dir}/`}${names[k]}.svg`, block: publicBlock(block) });
  });
  return { markdown: written.lines.join(eol), images, kept, errors };
}
