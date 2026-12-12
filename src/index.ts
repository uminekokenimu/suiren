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
  NodeMention,
  SourceEdit,
  Change,
} from "./types.js";

export { SwimlaneProcessingError } from "./types.js";

import { parse as parseSource } from "./parser.js";
import { layout } from "./layout.js";
import type { LayoutOptions } from "./layout.js";
import { render as renderLayout } from "./renderer.js";
import type { RendererOptions } from "./renderer.js";
import { checkRendererOptions, optionsArgument, stated } from "./options.js";
import { getTextEm as measureTextEm } from "./utils.js";
import type { TextMeasureOptions } from "./utils.js";
import { wrapText as wrapTextLines } from "./wrap.js";

// Re-export for advanced usage
export { parse, locate } from "./parser.js";
export type { ParseOptions } from "./parser.js";
export { lineAnchors, rowStarts, increasingAnchors, lineMap, positionOfLine, lineOfPosition } from "./anchors.js";
export type { LineAnchor, Extent, LinePoint, LineMap } from "./anchors.js";
export { layout } from "./layout.js";
export { suggestLaneOrder } from "./laneorder.js";
export { checkDiagram, checkFixes } from "./check.js";
export type { CheckFinding, CheckFix, CheckKind, CheckOptions } from "./check.js";
export { listScenarios, scenarioText } from "./scenarios.js";
export type { Scenario, ScenarioAnswer, ScenarioListing, ScenarioOptions, ScenarioStep, ScenarioTextOptions } from "./scenarios.js";
export { checkPolicy, policyText, readPolicy, PolicyError } from "./policy.js";
export type { BranchToRule, MustPassRule, Policy, PolicyKind, PolicyOptions, PolicyReadOptions, PolicyResult, PolicyRule, PolicyStep, PolicySteps, PolicyTextOptions } from "./policy.js";
export { diffDiagrams, diffText, renderDiff, unitedDiagram } from "./diff.js";
export type { ArrowDiff, DiagramDiff, DiffPlace, DiffRenderOptions, DiffTextOptions, DiffTopic, DiffVersion, LaneDiff, OtherDiff, StepAspect, StepDiff } from "./diff.js";
export { findSwimlaneBlocks, renderMarkdown, renderSwimlaneHtml, syncMarkdownImages } from "./markdown.js";
export { markdownItSuiren } from "./markdown-it.js";
export { remarkSuiren } from "./remark.js";
export { renderScrollable, scrollableHtml } from "./scroll.js";
export type { ScrollableOptions } from "./scroll.js";
export type { Locale } from "./accessibility.js";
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
  CLASSIC_COLORS,
  CLASSIC_DARK_COLORS,
} from "./renderer.js";
export type { RendererOptions, ColorTheme } from "./renderer.js";

// Re-export utilities
export { isFullWidth, getTextWidth, getTextUnits, escapeXml, applyEdits } from "./utils.js";
export type { TextMeasureOptions } from "./utils.js";

/**
 * Estimates the width of text in em (multiply by the font size for pixels),
 * as the layout measures the names of steps and lanes: CJK characters are
 * 1 em, Latin and other letters use per-character widths of common fonts
 * with a safety margin (DD-029, DD-067). The options argument is read under
 * the rule of every public function (DD-108, item 11): `undefined`, `null`,
 * and a number (the index that `Array.prototype.map` passes) are no
 * options; the values inside the options are not checked.
 *
 * @param text - Text to measure
 * @param options - Bold, monospace, wide, and width scale
 * @returns Width in em
 * @throws RangeError for an options argument that is neither an object nor a number
 */
export function getTextEm(text: string, options: TextMeasureOptions = {}): number {
  return measureTextEm(text, optionsArgument(options));
}

/**
 * Wraps text into lines no wider than `maxEm`, as the layout wraps the
 * names of steps (DD-034, DD-064): Latin text breaks between words,
 * Japanese text between phrases or words, and the lines are balanced. The
 * options argument is read under the rule of every public function
 * (DD-108, item 11), as for {@link getTextEm}.
 *
 * @param text - Text to wrap
 * @param maxEm - Maximum line width in em
 * @param options - Measuring options, as for {@link getTextEm}
 * @returns Lines (one line when the text fits)
 * @throws RangeError for an options argument that is neither an object nor a number
 */
export function wrapText(text: string, maxEm: number, options: TextMeasureOptions = {}): string[] {
  return wrapTextLines(text, maxEm, optionsArgument(options));
}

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
