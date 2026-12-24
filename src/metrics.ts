/**
 * The sizes of one layout pass: the options that set them, the lengths
 * derived from the font size, how names wrap into lines, and the size of
 * each step by its shape. Every stage of the layout works with them
 * (layout.ts runs the stages).
 */

import type { ParseResult, Node, Orientation, Mode, PositionedTitle } from "./types.js";
import { evenCeil, getTextEm } from "./utils.js";
import { wrapText } from "./wrap.js";
import type { TextMeasureOptions } from "./utils.js";
import { LABEL_FONT_SIZE_DELTA, LABEL_PADDING_Y } from "./labels.js";

// Defaults (all sizes are for the default font size and scale with it)
export const DEFAULT_FONT_SIZE = 14;

const DEFAULT_LANE_PADDING = 50;

const DEFAULT_ROW_HEIGHT = 100;

const NODE_PADDING = 20;

const MIN_NODE_WIDTH = 100;

const NODE_HEIGHT = 40;

const HEADER_HEIGHT = 50;

/** Default maximum width of a line of node text, in em (DD-034) */
export const WRAP_EM = 12;

/**
 * Line widths tried for decisions, relative to the wrap width: a taller
 * diamond can be much narrower than a wide one
 */
const DECISION_WRAP_RATIOS = [1, 0.85, 0.7, 0.55] as const;

/** A diamond should stay at least this much wider than tall */
const DECISION_MIN_ASPECT = 1.6;

/** Lane titles may run a little wider than node text before they wrap */
const TITLE_WRAP_RATIO = 1.25;

/** Distance between lines of wrapped text, relative to the font size */
const LINE_HEIGHT_RATIO = 1.3;

/** Fonts recognized as monospace by name, for {@link LayoutOptions.textMetrics} */
const MONOSPACE_FONT_PATTERN = /mono|courier|consolas|menlo|monaco/i;

/**
 * Wide humanist sans-serif fonts recognized by name when they come first in
 * `fontFamily` (DD-046): their letters, narrow ones above all, run far
 * wider than Helvetica's
 */
const WIDE_FONT_PATTERN = /^\s*["']?(verdana|dejavu sans|bitstream vera sans|geneva)\b/i;

/**
 * Vertical room a line of text needs inside a decision diamond, relative to
 * the font size (the line plus a small gap to the slanted sides)
 */
const DIAMOND_TEXT_HEIGHT_RATIO = 1.5;

/** Extra width and height of a decision diamond over the box of its text */
const DIAMOND_EXTRA_WIDTH = 20;

const DIAMOND_EXTRA_HEIGHT = 10;

/** Size of a fork/join bar */
const BAR_WIDTH = 140;

const BAR_HEIGHT = 8;

/** Width of each inner side band of a subprocess box */
const SUBPROCESS_SIDE = 8;

/** Extra height of a data store for its elliptical caps */
const DATASTORE_CAP = 10;

// Routing constants
/** Distance between parallel routing tracks */
export const TRACK_PITCH = 12;

/** Minimum distance between a routing track and a node outline */
export const TRACK_MARGIN = 12;

/**
 * Room above and below the hairline between a step's name and its note
 * (DD-078), at the default font size
 */
const NOTE_GAP = 5;

/** Width a timer's clock or a message's envelope adds to its box (DD-048) */
const EVENT_ICON_ROOM = 24;

/**
 * Room between the last row of a phase and the first row of the next one
 * (DD-075), on top of what the rows have: the line between the two bands
 * runs through its middle, and arrows keep a track's distance from it
 */
export const PHASE_GAP = 2 * TRACK_PITCH;

/** Free space around a phase's title, on each side, at the default font size (the renderer puts the title this far in) */
const PHASE_PADDING = 12;

/** Thickness of the rule beside the phase titles, at every font size like the rule under a lane's name */
const PHASE_RULE = 4;

/**
 * Phase titles of vertical lanes stand in a column at the left, whose
 * width every drawing pays: they wrap at this part of the width of node text
 */
const PHASE_WRAP_RATIO = 2 / 3;

/**
 * Height of the part of the lane header that holds the names of groups of
 * lanes (DD-076), for names of one line at the default font size: lower
 * than the lanes' own part (50), which it stands above
 */
const GROUP_HEADER = 36;

/** Free space beside the name of a group of horizontal lanes, on each side, at the default font size */
const GROUP_PADDING = 12;

/**
 * The visible title (DD-081) is bold and this much larger than the names of
 * steps (rounded to whole pixels: 19 px at the default 14)
 */
export const TITLE_SIZE_RATIO = 4 / 3;

/** Free space around the visible title, at the default font size: above, below, and before its lines */
const TITLE_PADDING = 12;

/**
 * Limits for drawing text that nobody has checked, such as what visitors of
 * a site send (DD-073). A diagram with more lanes, steps (`nodes`), or
 * arrows (`edges`) is refused with a LayoutError before any work is done.
 * `work` bounds the routing, counted in steps of the router's search, so
 * that the same text is refused or drawn on every machine: a diagram that
 * takes more before its first drawing exists is refused; once one exists,
 * the search for a better one (more room, a narrower fit) ends when the
 * work is used up, and the best so far is returned. A diagram of thirty
 * steps takes ten to twenty thousand steps, the 1000-part sample five
 * million; a million steps take about a second.
 */
export interface LayoutLimits {
  /** Most lanes */
  readonly lanes?: number;
  /** Most steps */
  readonly nodes?: number;
  /** Most arrows */
  readonly edges?: number;
  /** Most routing work, in steps of the router's search (about a million a second) */
  readonly work?: number;
}

/**
 * Options that change the size of the layout.
 */
export interface LayoutOptions {
  /** Font size of node and lane text in px (default 14; labels use 2 px less) */
  readonly fontSize?: number;
  /** Minimum free space on each side of the widest node of a lane in px (default 50) */
  readonly lanePadding?: number;
  /** Vertical distance between rows in px (default 100 at font size 14; scales with it) */
  readonly rowHeight?: number;
  /**
   * Put every step one row below its predecessor, also when it moves to
   * another lane (default false: handoffs to another lane stay on the same
   * row and are drawn as straight horizontal arrows).
   */
  readonly staircase?: boolean;
  /**
   * Where the diagram is read (DD-049): "document" (PDF, print, images; the
   * default), "screen" (one step per row, even rows, close rows, the width
   * fitted to a screen, and connectors for arrows whose ends are more than a
   * screen apart), or "overview" (packed groups side by side and narrower
   * text, for very large diagrams). Options given explicitly override the
   * mode. Default: the mode on the first line (`swimlane screen`), else
   * "document".
   */
  readonly mode?: Mode;
  /**
   * Mode for diagrams whose first line names none, when `mode` is not given
   * (DD-052): for tools whose setting should not override what a file says,
   * such as an editor preview. Default: "document".
   */
  readonly defaultMode?: Mode;
  /** Every row as tall as the tallest, so steps follow at equal distances (DD-049) */
  readonly evenRows?: boolean;
  /**
   * Lane order: "source" keeps the order of the lane definitions (default);
   * "auto" reorders lanes so that lanes with many handoffs sit close together
   * (see suggestLaneOrder, DD-022).
   */
  readonly laneOrder?: "source" | "auto";
  /**
   * How text widths are estimated (DD-029, DD-046): "proportional"
   * (per-character widths of Helvetica-like sans-serif fonts), "wide"
   * (per-character widths of Verdana-like fonts), or "monospace" (0.6 em
   * per half-width character). Default: "monospace" when `fontFamily` names
   * a monospace font, "wide" when it starts with Verdana, DejaVu Sans,
   * Bitstream Vera Sans, or Geneva, otherwise "proportional".
   */
  readonly textMetrics?: "proportional" | "wide" | "monospace";
  /**
   * Multiplies the estimated width of half-width characters (Latin letters,
   * digits, punctuation) for fonts wider or narrower than the text metrics
   * assume, such as 1.25 for Arial Black (DD-046). Full-width characters
   * (CJK) are not affected. Default 1.
   */
  readonly textWidthScale?: number;
  /** Font family of the SVG; only used to choose the default text metrics */
  readonly fontFamily?: string;
  /**
   * Maximum width of a line of node text in px before it wraps (DD-034);
   * default 12 em (168 px at font size 14). Decisions wrap at about two
   * thirds of it. 0 turns wrapping off.
   */
  readonly wrapWidth?: number;
  /**
   * Uniform grid (DD-035): every node of a shape family (boxes, decisions,
   * start/end) gets the same size, every lane the same width, and every row
   * the same height, so the diagram reads like a table. Default false.
   */
  readonly uniform?: boolean;
  /**
   * Target width of the drawing in px (DD-035). When the diagram is wider,
   * the layout tries narrower text wrapping and tighter lane padding and
   * keeps the first result that fits (or the narrowest one). Useful where
   * diagrams are shrunk to the page width, such as GitHub's Markdown.
   */
  readonly maxWidth?: number;
  /**
   * Where packed groups of one lane go when they would take the same rows
   * (DD-038): "stack" puts them one below the other (default); "side" puts
   * them side by side, which makes very large diagrams wider and much
   * shorter.
   */
  readonly packedGroups?: "stack" | "side";
  /**
   * Direction of the flow (DD-043): "vertical" (lanes are columns, the flow
   * runs down) or "horizontal" (lanes are rows with their names on the left,
   * the flow runs from left to right). Default: the `swimlane horizontal`
   * header of the source, otherwise "vertical".
   */
  readonly orientation?: Orientation;
  /** Largest diagram and most routing work to accept (DD-073); default: no limits */
  readonly limits?: LayoutLimits;
  /**
   * Number the steps (DD-079): every step of the work (not starts, ends,
   * bars, data stores, and documents) gets "N." before its name, counted
   * in the order in which the steps are first written. Default: the word
   * `numbered` on the first line (`swimlane numbered`), else false.
   */
  readonly numbered?: boolean;
}

/** A group of lanes in a layout (DD-076). */
export interface GroupLanes {
  readonly name: string;
  /** Aliases of its lanes */
  readonly lanes: readonly string[];
  /** The lines of its name */
  readonly lines: readonly string[];
}

/** The rows of one phase in a layout (DD-075). */
export interface PhaseRows {
  /** The phase's name; null for the steps that belong to no phase, which come first */
  readonly name: string | null;
  /** Its last row; its first row is the one after the last row of the rows before it */
  readonly last: number;
  /** The lines of its title */
  readonly lines: readonly string[];
}

/** Resolved sizes used throughout one layout pass. */
export interface Metrics {
  readonly fontSize: number;
  readonly labelFontSize: number;
  /** How text is measured (see LayoutOptions.textMetrics and textWidthScale) */
  readonly text: TextMeasureOptions;
  readonly nodePadding: number;
  readonly minNodeWidth: number;
  readonly nodeHeight: number;
  readonly diamondExtraWidth: number;
  readonly diamondExtraHeight: number;
  readonly headerHeight: number;
  readonly labelHeight: number;
  readonly lanePadding: number;
  readonly rowHeight: number;
  /** Maximum line width of node text in em (Infinity: no wrapping) */
  readonly wrapEm: number;
  /** Distance between lines of wrapped text in px */
  readonly lineHeight: number;
  /**
   * Vertical lanes: the width in em at which the name of each step across
   * lanes wraps, the width of its box (DD-124); absent before the lanes are
   * placed, and for horizontal lanes, where the box is no wider than a step
   */
  readonly spanWrapEm?: ReadonlyMap<string, number>;
  /** Wrapped lines per text, shared by all passes of one layout */
  readonly lineCache: Map<string, string[]>;
  /** Height of the tallest node in each row (rows with taller nodes grow) */
  readonly rowTallest: readonly number[];
  /** Top of each row, computed from the row sizes for one pass */
  readonly rowTops: readonly number[];
  /**
   * Room added below a row and to a lane's width for the label of a straight
   * arrow between neighbors (DD-063); see {@link withLabelRoom}
   */
  readonly rowGapAfter: readonly number[];
  readonly laneExtra: ReadonlyMap<string, number>;
  /** The groups of lanes (DD-076); empty without groups */
  readonly laneGroups: readonly GroupLanes[];
  /** Thickness of the part of `headerHeight` that holds the names of the groups; 0 without groups */
  readonly groupHeader: number;
  /** The rows of each phase, in order (DD-075); empty without phases */
  readonly phaseRows: readonly PhaseRows[];
  /**
   * By row: where the line to the next phase is, below a row that a phase
   * ends with. Computed with the tops of the rows for one pass
   */
  readonly phaseLineAfter: readonly (number | undefined)[];
  /** The number of each numbered step (DD-079); empty when the steps are not numbered */
  readonly numbers: ReadonlyMap<string, number>;
  /** Uniform mode: one size per shape family (DD-035) */
  readonly uniformSizes: ReadonlyMap<string, { width: number; height: number }> | null;
  /**
   * Horizontal lanes (DD-043): the layout works in flow space, where the
   * flow always runs down, with every node's width and height swapped; the
   * result is transposed at the end
   */
  readonly transposed: boolean;
}

/**
 * Derives all sizes from the options, which the layout has checked
 * (checkLayoutOptions, DD-108). Too small spacing values are raised to the
 * minimum that still leaves room for routing.
 *
 * @param options - Layout options
 * @returns Resolved metrics
 */
export function resolveMetrics(options: LayoutOptions): Metrics {
  const fontSize = options.fontSize ?? DEFAULT_FONT_SIZE;
  const scale = fontSize / DEFAULT_FONT_SIZE;
  const labelFontSize = Math.max(1, fontSize - LABEL_FONT_SIZE_DELTA);
  const nodeHeight = Math.round(NODE_HEIGHT * scale);
  const diamondExtraHeight = Math.round(DIAMOND_EXTRA_HEIGHT * scale);
  const minRowHeight = nodeHeight + diamondExtraHeight + 2 * TRACK_MARGIN + TRACK_PITCH;
  const minLanePadding = 2 * TRACK_MARGIN;
  const lanePadding = options.lanePadding ?? DEFAULT_LANE_PADDING;
  const rowHeight = options.rowHeight ?? Math.round(DEFAULT_ROW_HEIGHT * scale);
  const wrapWidth = options.wrapWidth;
  return {
    fontSize,
    labelFontSize,
    text: textMeasure(options),
    // Scaled lengths are whole pixels, so that every coordinate derived from
    // them is one too (the router works on a grid rounded to 0.01 px)
    nodePadding: Math.round(NODE_PADDING * scale),
    minNodeWidth: Math.round(MIN_NODE_WIDTH * scale),
    nodeHeight,
    diamondExtraWidth: Math.round(DIAMOND_EXTRA_WIDTH * scale),
    diamondExtraHeight,
    headerHeight: Math.round(HEADER_HEIGHT * scale),
    labelHeight: labelFontSize + 2 * LABEL_PADDING_Y,
    lanePadding: Math.max(minLanePadding, lanePadding),
    rowHeight: Math.max(minRowHeight, rowHeight),
    wrapEm: wrapWidth === undefined ? WRAP_EM : wrapWidth === 0 ? Infinity : wrapWidth / fontSize,
    lineHeight: Math.round(fontSize * LINE_HEIGHT_RATIO),
    lineCache: new Map(),
    rowTallest: [],
    rowTops: [],
    rowGapAfter: [],
    laneExtra: new Map(),
    laneGroups: [],
    groupHeader: 0,
    phaseRows: [],
    phaseLineAfter: [],
    numbers: new Map(),
    uniformSizes: null,
    transposed: false,
  };
}

/** Chooses how text is measured from the options (DD-029, DD-046). */
function textMeasure(options: LayoutOptions): TextMeasureOptions {
  const metrics = options.textMetrics;
  const family = options.fontFamily ?? "";
  const chosen = metrics ?? (MONOSPACE_FONT_PATTERN.test(family) ? "monospace" : WIDE_FONT_PATTERN.test(family) ? "wide" : "proportional");
  const scale = options.textWidthScale;
  return {
    ...(chosen === "monospace" ? { monospace: true } : {}),
    ...(chosen === "wide" ? { wide: true } : {}),
    ...(scale !== undefined && scale !== 1 ? { scale } : {}),
  };
}

/** Shape family whose members share a size in uniform mode. */
function sizeFamily(type: Node["type"]): string {
  if (type === "decision" || type === "parallel") return type;
  if (type === "start" || type === "end") return "terminal";
  return "box";
}

/**
 * Computes the uniform size of every shape family: the largest member.
 *
 * @param nodes - All nodes
 * @param m - Layout metrics (without uniform sizes)
 * @returns Size per family
 */
export function uniformSizes(nodes: readonly Node[], m: Metrics): Map<string, { width: number; height: number }> {
  const sizes = new Map<string, { width: number; height: number }>();
  for (const node of nodes) {
    if (node.type === "parallel") continue;
    const family = sizeFamily(node.type);
    const size = nodeSize(node, m);
    const current = sizes.get(family);
    sizes.set(family, {
      width: Math.max(current?.width ?? 0, size.width),
      height: Math.max(current?.height ?? 0, size.height),
    });
  }
  return sizes;
}

/** The kinds of steps that get a number (DD-079): the steps of the work */
const NUMBERED_TYPES: ReadonlySet<Node["type"]> = new Set(["normal", "decision", "subprocess", "timer", "message"]);

/**
 * Numbers the steps of the work (DD-079) from 1, in the order in which
 * they are first written (the order of the parsed nodes): rectangles,
 * decisions, subprocesses, timers, and messages. Starts, ends, bars, data
 * stores, and documents get none.
 *
 * @param nodes - The parsed nodes, in source order
 * @returns The number of each numbered step
 */
export function stepNumbers(nodes: readonly Node[]): Map<string, number> {
  const numbers = new Map<string, number>();
  // A removed step of a difference (DD-090) has no number, so the others keep those of the new version
  for (const node of nodes) if (NUMBERED_TYPES.has(node.type) && node.change !== "removed") numbers.set(node.id, numbers.size + 1);
  return numbers;
}

/** How a node's name is measured: bold when the step is marked (DD-080) */
function nameText(node: Node, m: Metrics): TextMeasureOptions {
  return node.marked ? { ...m.text, bold: true } : m.text;
}

/**
 * Width of a step's number and the space after it (DD-079), in em: "N."
 * in bold, then a space in the weight of the name.
 *
 * @param number - The step's number
 * @param bold - Whether the name is bold
 * @param text - How text is measured
 */
function numberPrefixEm(number: number, bold: boolean, text: TextMeasureOptions): number {
  return getTextEm(`${number}.`, { ...text, bold: true }) + getTextEm(" ", bold ? { ...text, bold: true } : text);
}

/**
 * Wraps a node's label into lines (DD-034). Decisions wrap narrower; bars
 * show no text. A numbered step's name wraps in the width left beside its
 * number, which stands before the first line (DD-079); a marked step's
 * name is measured bold (DD-080).
 *
 * @param node - Node to wrap
 * @param m - Layout metrics
 * @returns Lines of the label, without the number
 */
export function nodeLines(node: Node, m: Metrics): string[] {
  if (node.type === "parallel") return [node.label];
  const number = m.numbers.get(node.id);
  const wrapEm = (node.lanes && m.spanWrapEm?.get(node.id)) || m.wrapEm;
  const key = `${node.type === "decision" ? "d" : "n"}|${wrapEm}|${node.marked ? "b" : ""}|${number ?? ""}|${node.label}`;
  let lines = m.lineCache.get(key);
  if (!lines) {
    const options = nameText(node, m);
    const prefix = number === undefined ? 0 : numberPrefixEm(number, node.marked === true, m.text);
    // The number takes room from every line, so that it never stands alone on
    // one; at a tiny wrap width half of it is left, or nothing would wrap at all
    const em = Math.max(wrapEm / 2, wrapEm - prefix);
    lines = node.type === "decision" ? decisionLines(node.label, em, prefix, options, m) : wrapText(node.label, em, options);
    m.lineCache.set(key, lines);
  }
  return lines;
}

/**
 * Wraps the paragraphs of a node's note (DD-078), each in the size of
 * arrow labels and about as wide in px as names wrap.
 *
 * @param node - Node to wrap
 * @param m - Layout metrics
 * @returns The lines of each paragraph, in order; empty without a note
 */
export function noteLines(node: Node, m: Metrics): string[][] {
  if (!node.notes || node.type === "parallel") return [];
  const em = (m.wrapEm * m.fontSize) / m.labelFontSize;
  return node.notes.map((paragraph) => {
    const key = `note|${paragraph}`;
    let lines = m.lineCache.get(key);
    if (!lines) {
      lines = wrapText(paragraph, em, m.text);
      m.lineCache.set(key, lines);
    }
    return lines;
  });
}

/** Distance between the lines of a note (DD-078), in px. */
function noteLineHeight(m: Metrics): number {
  return Math.round(m.labelFontSize * LINE_HEIGHT_RATIO);
}

/**
 * Height a note adds below a step's name (DD-078): a gap, the hairline, a
 * gap, and its lines, with a gap between two paragraphs. The renderer draws
 * them with the same sizes, which it derives from the font sizes of the
 * layout in the same way.
 *
 * @param paragraphs - The lines of each paragraph of the note
 * @param m - Layout metrics
 * @returns The height in px; 0 without a note
 */
export function noteHeight(paragraphs: readonly (readonly string[])[], m: Metrics): number {
  if (paragraphs.length === 0) return 0;
  const gap = Math.round(NOTE_GAP * (m.fontSize / DEFAULT_FONT_SIZE));
  return (paragraphs.length + 1) * gap + paragraphs.flat().length * noteLineHeight(m);
}

/**
 * Width of the text of a node in px, before it is rounded: the widest line
 * of its name (the first with its number, DD-079) or its note (DD-078).
 *
 * @param node - Node to measure
 * @param m - Layout metrics
 * @returns The width of the widest line
 */
export function nodeTextWidth(node: Node, m: Metrics): number {
  const lines = nodeLines(node, m);
  const options = nameText(node, m);
  const number = m.numbers.get(node.id);
  const name = Math.max(...lines.map((line) => getTextEm(line, options))) * m.fontSize;
  const first = number === undefined ? 0 : (getTextEm(lines[0], options) + numberPrefixEm(number, node.marked === true, m.text)) * m.fontSize;
  const note = Math.max(0, ...noteLines(node, m).flat().map((line) => getTextEm(line, m.text))) * m.labelFontSize;
  return Math.max(name, first, note);
}

/**
 * Wraps a decision's text: tries a few line widths and keeps the one that
 * gives the smallest diamond that is still clearly wider than tall.
 *
 * @param label - The decision's name
 * @param wrapEm - Width to wrap at, in em
 * @param prefix - Width of its number before the first line, in em (DD-079)
 * @param options - How the name is measured
 * @param m - Layout metrics
 */
function decisionLines(label: string, wrapEm: number, prefix: number, options: TextMeasureOptions, m: Metrics): string[] {
  let best: { lines: string[]; area: number } | null = null;
  for (const ratio of DECISION_WRAP_RATIOS) {
    const lines = wrapText(label, wrapEm * ratio, options);
    const textWidth = Math.max(...lines.map((line, k) => getTextEm(line, options) + (k === 0 ? prefix : 0))) * m.fontSize;
    const extra = (lines.length - 1) * m.lineHeight;
    const height = m.nodeHeight + m.diamondExtraHeight + 2 * extra;
    const free = 1 - (m.fontSize * DIAMOND_TEXT_HEIGHT_RATIO + extra) / height;
    const width = Math.max(m.minNodeWidth + m.diamondExtraWidth, (textWidth + m.nodePadding) / free);
    if (width < DECISION_MIN_ASPECT * height) continue;
    const area = width * height;
    if (!best || area < best.area) best = { lines, area };
  }
  return best ? best.lines : wrapText(label, wrapEm, options);
}

/**
 * Wraps a lane title into lines (DD-034).
 *
 * @param title - Lane display name
 * @param m - Layout metrics
 * @returns Lines of the title
 */
export function titleLines(title: string, m: Metrics): string[] {
  return wrapText(title, m.wrapEm * TITLE_WRAP_RATIO, { ...m.text, bold: true });
}

/**
 * Adds the groups of lanes to the metrics (DD-076): their names in lines
 * and the room for them in the header band. Vertical lanes: a strip above
 * the lanes' names, as high as the name with the most lines; a name wraps
 * as wide as the names of its lanes together. Horizontal lanes: a column
 * at the left of the lanes' names, as wide as the widest line; a name
 * wraps like the name of a lane.
 *
 * @param groups - The groups of the diagram
 * @param m - Layout metrics with the header of the lanes' names
 * @returns Metrics with the groups and a header that holds their names too
 */
export function withLaneGroups(groups: ParseResult["groups"], m: Metrics): Metrics {
  if (!groups || groups.length === 0) return m;
  const laneGroups = groups.map((g) => ({
    name: g.name,
    lanes: g.lanes,
    lines: wrapText(g.name, m.wrapEm * TITLE_WRAP_RATIO * (m.transposed ? 1 : g.lanes.length), { ...m.text, bold: true }),
  }));
  const scale = m.fontSize / DEFAULT_FONT_SIZE;
  const widest = Math.max(...laneGroups.flatMap((g) => g.lines.map((line) => getTextEm(line, { ...m.text, bold: true }))));
  const groupHeader = m.transposed
    ? evenCeil(widest * m.fontSize) + 2 * Math.round(GROUP_PADDING * scale) + PHASE_RULE
    : Math.round(GROUP_HEADER * scale) + (Math.max(...laneGroups.map((g) => g.lines.length)) - 1) * m.lineHeight;
  return { ...m, laneGroups, groupHeader, headerHeight: m.headerHeight + groupHeader };
}

/**
 * Wraps a phase's title into lines (DD-075): narrower than a lane's title
 * for vertical lanes, where the titles stand in a column at the left; like
 * a lane's title for horizontal lanes, where they stand above their bands.
 *
 * @param name - The phase's name
 * @param m - Layout metrics
 * @returns Lines of the title
 */
export function phaseLines(name: string, m: Metrics): string[] {
  return m.transposed ? titleLines(name, m) : wrapText(name, m.wrapEm * PHASE_WRAP_RATIO, { ...m.text, bold: true });
}

/** Width of a phase title's widest line, in px. */
function phaseTitleWidth(lines: readonly string[], m: Metrics): number {
  return evenCeil(Math.max(0, ...lines.map((line) => getTextEm(line, { ...m.text, bold: true }))) * m.fontSize);
}

/**
 * Thickness of the band that holds the phase titles (DD-075), across the
 * flow: for vertical lanes a column as wide as the widest title line, for
 * horizontal lanes a strip as high as the title with the most lines; each
 * with free space around the text and a rule on the side of the lanes.
 *
 * @param m - Layout metrics with the phases' rows
 * @returns The thickness in px; 0 without phases
 */
export function phaseHeaderSize(m: Metrics): number {
  const titles = m.phaseRows.filter((rows) => rows.name !== null).map((rows) => rows.lines);
  if (titles.length === 0) return 0;
  const scale = m.fontSize / DEFAULT_FONT_SIZE;
  const text = m.transposed ? Math.max(...titles.map((lines) => lines.length)) * m.lineHeight : Math.max(...titles.map((lines) => phaseTitleWidth(lines, m)));
  return text + 2 * Math.round(PHASE_PADDING * scale) + PHASE_RULE;
}

/**
 * How long a phase's band must be along the flow for its title (DD-075):
 * the height of its lines for vertical lanes, the width of its widest line
 * for horizontal ones, with free space before and after.
 *
 * @param lines - Lines of the title
 * @param m - Layout metrics
 * @returns The length in px
 */
export function phaseTitleExtent(lines: readonly string[], m: Metrics): number {
  const text = m.transposed ? phaseTitleWidth(lines, m) : lines.length * m.lineHeight;
  return text + 2 * Math.round(PHASE_PADDING * (m.fontSize / DEFAULT_FONT_SIZE));
}

/**
 * The visible title in its band (DD-081): bold, {@link TITLE_SIZE_RATIO}
 * times the size of the names of steps, wrapped to the width of the
 * drawing (Japanese between phrases, as names), with free space above,
 * below, and before the lines. A word wider than a line keeps a line of its
 * own, and then the drawing must grow to the right.
 *
 * @param text - The title, as written after `title`
 * @param width - Width of the drawing in px
 * @param m - Layout metrics (font size and how text is measured)
 * @returns The title with its lines and its band's height, and the width of the drawing it needs (at least `width`)
 */
export function titleBand(text: string, width: number, m: Metrics): { title: PositionedTitle; width: number } {
  const fontSize = Math.round(m.fontSize * TITLE_SIZE_RATIO);
  const padding = Math.round(TITLE_PADDING * (m.fontSize / DEFAULT_FONT_SIZE));
  const lineHeight = Math.round(fontSize * LINE_HEIGHT_RATIO);
  const bold = { ...m.text, bold: true };
  const lines = wrapText(text, (width - 2 * padding) / fontSize, bold);
  const widest = evenCeil(Math.max(...lines.map((line) => getTextEm(line, bold))) * fontSize);
  return {
    title: { text, lines, fontSize, lineHeight, padding, size: lines.length * lineHeight + 2 * padding },
    width: Math.max(width, widest + 2 * padding),
  };
}

/**
 * Height of the lane header: one line of title fits the default height;
 * every further line adds a line height.
 *
 * @param lanes - Lane definitions
 * @param m - Layout metrics
 * @returns Header height in px
 */
export function headerHeightFor(lanes: ParseResult["lanes"], m: Metrics): number {
  if (m.transposed) {
    // Horizontal lanes: a column as wide as the widest title line
    const widest = Math.max(
      0,
      ...lanes.flatMap((l) => titleLines(l.displayName, m).map((line) => getTextEm(line, { ...m.text, bold: true })))
    );
    return evenCeil(widest * m.fontSize) + m.nodePadding * 4;
  }
  const lines = Math.max(1, ...lanes.map((l) => titleLines(l.displayName, m).length));
  return m.headerHeight + (lines - 1) * m.lineHeight;
}

/**
 * Calculates the drawn size of a node from its label.
 * Decision nodes get extra room because the diamond is narrower than its
 * bounding box away from the center line.
 *
 * @param node - Node to measure
 * @param m - Layout metrics
 * @returns Width and height of the node's shape
 */
export function nodeSize(node: Node, m: Metrics): { width: number; height: number } {
  const uniform = m.uniformSizes?.get(sizeFamily(node.type));
  if (uniform) return uniform;
  // A step across lanes wrapped at its box's width keeps the width of a
  // step wrapped as usual: that is what it adds beside its outer lanes' lines (DD-124)
  if (node.lanes && m.spanWrapEm?.has(node.id)) return { width: shapeSize(node, { ...m, spanWrapEm: undefined }).width, height: shapeSize(node, m).height };
  const size = shapeSize(node, m);
  // Flow space of horizontal lanes (DD-043): across the flow is down the
  // page. A bar lies across the flow in either orientation, so it keeps its
  // flow-space shape
  return m.transposed && node.type !== "parallel" ? { width: size.height, height: size.width } : size;
}

/**
 * The width in em at which the name of a step across lanes wraps in its
 * box (DD-124): the box's width less the padding and the sides of a
 * subprocess; never narrower than a step's names wrap.
 *
 * @param node - A step across lanes
 * @param boxWidth - The width of its box, across the flow, in px
 * @param m - Layout metrics
 * @returns The width to wrap its name at, in em
 */
export function spanWrapWidth(node: Node, boxWidth: number, m: Metrics): number {
  const sides = node.type === "subprocess" ? 2 * Math.round(SUBPROCESS_SIDE * (m.fontSize / DEFAULT_FONT_SIZE)) : 0;
  return Math.max(m.wrapEm, (boxWidth - 2 * m.nodePadding - sides) / m.fontSize);
}

/**
 * The drawn size of a node's shape (see {@link nodeSize}, which gives it in
 * flow space).
 */
function shapeSize(node: Node, m: Metrics): { width: number; height: number } {
  const scale = m.fontSize / DEFAULT_FONT_SIZE;
  const lines = nodeLines(node, m);
  const textWidth = evenCeil(nodeTextWidth(node, m));
  const boxWidth = Math.max(m.minNodeWidth, textWidth + m.nodePadding * 2);
  // Every line after the first adds one line height, and a note its own height (DD-078)
  const extra = (lines.length - 1) * m.lineHeight + noteHeight(noteLines(node, m), m);
  switch (node.type) {
    case "decision": {
      // The text box (w x h) fits inside a diamond (W x H) when
      // w / W + h / H <= 1, so the diamond widens faster than the text;
      // extra lines make it taller by twice their height to keep it wide enough
      const height = m.nodeHeight + m.diamondExtraHeight + 2 * extra;
      const free = 1 - (m.fontSize * DIAMOND_TEXT_HEIGHT_RATIO + extra) / height;
      const fitted = (textWidth + m.nodePadding) / free;
      return { width: Math.max(boxWidth + m.diamondExtraWidth, evenCeil(fitted)), height };
    }
    case "start":
    case "end": {
      // Pill: the round ends need room beyond the text box. A tall pill
      // (a note, DD-078) also needs the corners of its text, with a margin,
      // inside the round ends
      const height = m.nodeHeight + extra;
      const r = height / 2;
      const half = (m.lineHeight + extra) / 2;
      const fit = textWidth + m.nodePadding + 2 * (r - Math.sqrt(r * r - half * half));
      return { width: Math.max(boxWidth + height / 2, evenCeil(fit)), height };
    }
    case "parallel":
      // A bar; its name only identifies it and is not drawn
      return { width: Math.round(BAR_WIDTH * scale), height: Math.max(4, Math.round(BAR_HEIGHT * scale)) };
    case "subprocess":
      return { width: boxWidth + 2 * Math.round(SUBPROCESS_SIDE * scale), height: m.nodeHeight + extra };
    case "datastore":
      return { width: boxWidth, height: m.nodeHeight + Math.round(DATASTORE_CAP * scale) + extra };
    case "timer":
    case "message":
      // Room for the clock or envelope at the left (DD-048)
      return { width: boxWidth + Math.round(EVENT_ICON_ROOM * scale), height: m.nodeHeight + extra };
    default:
      return { width: boxWidth, height: m.nodeHeight + extra };
  }
}
