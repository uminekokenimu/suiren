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
import { layout } from "./layout.js";
import type { LayoutOptions } from "./layout.js";
import { render as renderLayout } from "./renderer.js";
import type { RendererOptions } from "./types.js";
import { checkRendererOptions, stated } from "./options.js";

// Re-export for advanced usage
export { parse, locate } from "./parser.js";
export type { ParseOptions } from "./parser.js";
export { lineAnchors } from "./anchors.js";
export type { LineAnchor } from "./anchors.js";
export { layout } from "./layout.js";
export { suggestLaneOrder } from "./laneorder.js";
export { suggestLaneSwap } from "./laneswap.js";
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
export { renderScrollable, scrollableHtml } from "./scroll.js";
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
export type { LayoutOptions, LayoutLimits } from "./layout.js";
export {
  render as renderLayout,
  DEFAULT_COLORS,
  DARK_COLORS,
  MONOCHROME_COLORS,
} from "./renderer.js";
export type { ColorTheme, Locale, RendererOptions } from "./types.js";

export { applyEdits } from "./utils.js";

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
  const positioned = layout(parsed, options);
  return renderLayout(positioned, options);
}
