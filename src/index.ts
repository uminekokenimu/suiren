/**
 * Swimlane Diagram Generator
 *
 * A text-based DSL to SVG swimlane diagram generator.
 * Runs on Node.js and browser with zero dependencies.
 *
 * @example
 * ```typescript
 * import { render } from 'suiren';
 *
 * const svg = render(`
 *   swimlane
 *   A = Customer
 *   S = Sales
 *   A: Order --> S: Receive
 * `);
 *
 * // Browser
 * document.getElementById('diagram').innerHTML = svg;
 *
 * // Node.js
 * import { writeFileSync } from 'fs';
 * writeFileSync('diagram.svg', svg);
 * ```
 */

// Re-export types for library consumers
export type {
  Lane,
  Node,
  Edge,
  ParseResult,
  Point,
  Rect,
  PositionedLane,
  PositionedNode,
  PositionedEdge,
  Phase,
  PositionedPhase,
  LaneGroup,
  PositionedLaneGroup,
  PositionedTitle,
  LayoutResult,
  SwimlaneError,
  SwimlaneErrorType,
  NodeType,
  Orientation,
  Mode,
  SourceLocation,
  SourceLocations,
  IdMention,
  NodeMention,
  SourceEdit,
  Change,
} from "./types.js";

export { SwimlaneProcessingError } from "./types.js";

import { parse as parseSource } from "./parser.js";
import { layout as layOut } from "./layout.js";
import { suggestLaneOrder as orderOf } from "./laneorder.js";
import { suggestLaneSwap as swapOf } from "./laneswap.js";
import type { LaneSwap } from "./laneswap.js";
import type { LayoutOptions } from "./forms.js";
import { lineAnchors as anchorsOf } from "./anchors.js";
import type { LineAnchor } from "./anchors.js";
import { render as draw } from "./renderer.js";
import { scrollableHtml as scrollable } from "./scroll.js";
import type { ScrollableOptions } from "./scroll.js";
import type { LayoutResult, ParseResult, RendererOptions, SourceLocations } from "./types.js";
import { checkContent, checkDrawing, checkSteps } from "./entrance.js";
import { checkRendererOptions, stated } from "./options.js";

// Re-export for advanced usage
export { parse, locate } from "./parser.js";
export type { ParseOptions } from "./parser.js";
export type { LineAnchor } from "./anchors.js";
export type { LaneSwap } from "./laneswap.js";
export { checkDiagram, checkFixes } from "./check.js";
export type { CheckFinding, CheckFix, CheckKind, CheckOptions } from "./check.js";
export { writeIds } from "./ids.js";
export type { IdForm } from "./ids.js";
export { diffDiagrams, diffText, renderDiff, unitedDiagram } from "./diff.js";
export type { ArrowDiff, DiagramDiff, DiffPlace, DiffRenderOptions, DiffTextOptions, DiffTopic, DiffVersion, LaneDiff, OtherDiff, StepAspect, StepDiff } from "./diff.js";
export { findSwimlaneBlocks, renderMarkdown, renderSwimlaneHtml, syncMarkdownImages } from "./markdown.js";
export { markdownItSuiren } from "./markdown-it.js";
export { remarkSuiren } from "./remark.js";
export { renderScrollable } from "./scroll.js";
export type { ScrollableOptions } from "./scroll.js";
export type {
  SwimlaneBlock,
  MarkdownOptions,
  MarkdownImageOptions,
  MarkdownImage,
  MarkdownKeptImage,
  MarkdownSyncResult,
  MarkdownDiagramError,
  MarkdownPluginOptions,
  SwimlaneHtmlOptions,
} from "./markdown.js";
export type { MarkdownItLike, MarkdownItRule, MarkdownItToken } from "./markdown-it.js";
export type { MdastNode, VFileLike } from "./remark.js";
export type { LayoutOptions, LayoutLimits } from "./forms.js";
export {
  DEFAULT_COLORS,
  DARK_COLORS,
  MONOCHROME_COLORS,
} from "./renderer.js";
export type { ColorTheme, Locale, RendererOptions } from "./types.js";

export { applyEdits } from "./helpers.js";

/**
 * Options for {@link render}: layout sizes plus SVG output settings.
 */
export interface RenderOptions extends LayoutOptions, RendererOptions {}

/**
 * Renders a swimlane diagram from DSL source to SVG string.
 *
 * @param source - DSL source text
 * @param options - Optional font size, spacing, font family, theme, colors, title, description, and ID prefix
 * @returns SVG string
 * @throws SwimlaneProcessingError for parse or layout errors (parse errors in the language of `locale`)
 * @throws RangeError for invalid option values
 *
 * @example
 * ```typescript
 * const svg = render(`
 *   swimlane
 *   A = Customer
 *   S = Sales
 *   A: Order --> S: Receive
 * `, { fontSize: 16, title: "Order flow" });
 * ```
 */
export function render(source: string, options: RenderOptions = {}): string {
  options = stated(options);
  // Every option is checked before any work (DD-108); parse errors in the language of the generated text (DD-106)
  checkRendererOptions(options);
  const parsed = parseSource(source, { locale: options.locale });
  return draw(layOut(parsed, options), options);
}

// Content and drawings that a caller hands in may be made or changed by hand:
// they are checked here, once (DD-152). What the package's own functions hand each
// other comes from `parse` and the layout, and is not checked again

/**
 * Calculates layout positions for all diagram elements.
 *
 * Nodes are placed in a grid of lanes (columns) and ranks (rows). Edges are
 * routed orthogonally through the free space between lanes and rows. If the
 * router cannot avoid shared segments, the spacing is increased and the
 * layout is recomputed (a few times at most).
 *
 * The mode (DD-049) sets the defaults of the other options; options given
 * explicitly win.
 *
 * @param content - The content of a diagram, as `parse` gives it
 * @param options - Optional mode, font size, spacing, staircase, lane order, and more
 * @returns Positioned lanes, nodes, edges, and dimensions
 * @throws SwimlaneProcessingError (LayoutError) for a diagram over the `limits`
 * @throws RangeError for content that could not be drawn (naming the field), and for invalid option values
 */
export function layout(content: ParseResult, options: LayoutOptions = {}): LayoutResult {
  checkContent(content);
  return layOut(content, options);
}

/**
 * Suggests an order of lanes that keeps lanes with many handoffs close
 * together, so arrows between them stay short. A diagram that is already
 * well ordered keeps its order; the lanes of a group stay next to each
 * other (DD-076), and so do those of a step across lanes (DD-124).
 *
 * @param content - The content of a diagram, as `parse` gives it
 * @returns Lane aliases from left to right
 * @throws RangeError for content that could not be drawn (naming the field)
 */
export function suggestLaneOrder(content: ParseResult): string[] {
  checkContent(content);
  return orderOf(content);
}

/**
 * Suggests the one swap of two neighbouring lanes that leaves the fewest
 * crossings of arrows, when that is fewer than now (DD-132), found by trial
 * drawings: at most as many as there are lanes. The first lane stays first,
 * and what lies together stays together. Nothing is applied.
 *
 * @param content - The content of a diagram, as `parse` gives it
 * @param options - The options the diagram is drawn with, as for {@link layout}; with `laneOrder: "auto"` there is nothing to suggest
 * @returns The swap, or `null` when none leaves fewer crossings
 * @throws SwimlaneProcessingError for a diagram over the `limits`, which hold for each drawing
 * @throws RangeError for content that could not be drawn (naming the field), and for invalid option values
 */
export function suggestLaneSwap(content: ParseResult, options: LayoutOptions = {}): LaneSwap | null {
  checkContent(content);
  return swapOf(content, options);
}

/**
 * Renders a positioned diagram to an SVG string.
 *
 * @param drawing - Positioned diagram from {@link layout}
 * @param options - Font family, theme, colors, accessible title and description, ID prefix, and interactivity
 * @returns SVG string
 * @throws RangeError for a drawing that could not be written (naming the field), and for invalid option values
 */
export function renderLayout(drawing: LayoutResult, options: RendererOptions = {}): string {
  checkDrawing(drawing, options?.interactive === true);
  return draw(drawing, options);
}

/**
 * Wraps a laid-out diagram in a scroll box with sticky lane names.
 *
 * @param drawing - Positioned diagram from {@link layout}
 * @param options - Render options and the box's maximum height
 * @returns HTML: a `<div class="suiren-scroll">` with the header and body SVGs, and the title's above them
 * @throws RangeError for a drawing that could not be written (naming the field), and for invalid option values
 */
export function scrollableHtml(drawing: LayoutResult, options: ScrollableOptions = {}): string {
  checkDrawing(drawing, options?.interactive === true);
  return scrollable(drawing, options);
}

/**
 * The anchors of a laid-out diagram: one per line that writes a step, at
 * the first step written on it (also when it was written before: a line
 * that only connects earlier steps is still where the reader is), in
 * source order.
 *
 * @param places - Where the diagram's lanes and steps are written (`locate(source)`)
 * @param drawing - Positioned diagram from {@link layout}; its steps alone are read
 * @returns Anchors in source order
 * @throws RangeError for steps that could not be read (naming the field)
 */
export function lineAnchors(places: SourceLocations, drawing: LayoutResult): LineAnchor[] {
  checkSteps(drawing);
  return anchorsOf(places, drawing);
}
