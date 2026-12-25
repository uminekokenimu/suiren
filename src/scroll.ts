/**
 * Scrollable HTML for diagrams embedded in pages (DD-037; horizontal lanes:
 * DD-043).
 *
 * A wide or tall diagram scrolls inside a box instead of being shrunk, and
 * its lane names stay in view: the header band is drawn as its own SVG in a
 * `position: sticky` row above the rest. A visible title (DD-081) is a part
 * of its own above them, which scrolls away. Plain HTML and CSS, no script, so
 * it works in static pages and Markdown renderers that accept HTML. Where
 * only images are allowed (GitHub Markdown), use the SVG instead.
 */

import { parse } from "./parser.js";
import { layout } from "./layout.js";
import type { LayoutOptions } from "./layout.js";
import { render as renderLayout } from "./renderer.js";
import type { RendererOptions } from "./renderer.js";
import type { LayoutResult } from "./types.js";
import { escapeXml } from "./utils.js";
import { checkPageOptions, stated } from "./options.js";

/** Options for {@link renderScrollable}. */
export interface ScrollableOptions extends LayoutOptions, RendererOptions {
  /**
   * Largest height of the box before it scrolls vertically, as a CSS length
   * (default "80vh"). The lane names stick to its top while scrolling.
   */
  readonly maxHeight?: string;
}

/**
 * Wraps a laid-out diagram in a scroll box with sticky lane names.
 *
 * @param layoutResult - Output of the layout
 * @param options - Render options and the box's maximum height
 * @returns HTML: a `<div class="suiren-scroll">` with the header and body SVGs, and the title's above them
 * @throws RangeError for invalid option values
 */
export function scrollableHtml(layoutResult: LayoutResult, options: ScrollableOptions = {}): string {
  options = stated(options);
  checkPageOptions(options);
  const body = renderLayout(layoutResult, { ...options, part: "body" });
  // The header gets its own ID next to the body's (a hash of the diagram by default)
  const bodyId = /\bid="([^"]+)"/.exec(body)![1];
  const header = renderLayout(layoutResult, { ...options, idPrefix: `${bodyId}-header`, part: "header" });
  const maxHeight = escapeXml(options.maxHeight ?? "80vh");
  // The visible title (DD-081) stands above the lane names and scrolls away with the content.
  // Not "-title": that is the ID of the body's <title>, which names the drawing
  const title = layoutResult.title
    ? `<div class="suiren-scroll-title" style="width: max-content; line-height: 0">${renderLayout(layoutResult, { ...options, idPrefix: `${bodyId}-heading`, part: "title" })}</div>`
    : null;
  const print = printStyle(bodyId, layoutResult.orientation === "horizontal" ? [svgWidth(header), svgWidth(body)] : null);
  if (layoutResult.orientation === "horizontal") {
    // Horizontal lanes (DD-043): the names are a column at the left that
    // sticks while scrolling sideways and moves with the rows up and down
    const row = [
      `<div class="suiren-scroll-header" style="position: sticky; left: 0; z-index: 1; flex: none; line-height: 0">${header}</div>`,
      `<div class="suiren-scroll-body" style="flex: none; line-height: 0">${body}</div>`,
    ];
    if (title) {
      // The title above the row; the row as wide as the diagram, so the names stick all the way
      return [
        `<div class="suiren-scroll" id="${bodyId}-box" style="overflow: auto; max-height: ${maxHeight}">`,
        print,
        title,
        `<div class="suiren-scroll-row" style="display: flex; align-items: flex-start; width: max-content">`,
        ...row,
        `</div>`,
        `</div>`,
      ].join("\n");
    }
    return [`<div class="suiren-scroll" id="${bodyId}-box" style="overflow: auto; max-height: ${maxHeight}; display: flex; align-items: flex-start">`, print, ...row, `</div>`].join("\n");
  }
  // max-content keeps the sticky row as wide as the diagram, so it scrolls
  // sideways together with the body
  return [
    `<div class="suiren-scroll" id="${bodyId}-box" style="overflow: auto; max-height: ${maxHeight}">`,
    print,
    ...(title ? [title] : []),
    `<div class="suiren-scroll-header" style="position: sticky; top: 0; z-index: 1; width: max-content; line-height: 0">${header}</div>`,
    `<div class="suiren-scroll-body" style="width: max-content; line-height: 0">${body}</div>`,
    `</div>`,
  ].join("\n");
}

/** The width of the outer SVG of a part, in px */
function svgWidth(svg: string): number {
  return Number(/^<svg[^>]*?\swidth="([\d.]+)"/.exec(svg)?.[1] ?? 0);
}

/**
 * The box's rules for print (DD-114), in a `<style>` that travels with it
 * and reaches only this box (by its ID): the whole diagram, not the part in
 * view; the lane names once, above (or beside) the drawing, not stuck over
 * it; and a diagram wider than the page scaled down to its width. With
 * horizontal lanes the column of names and the drawing share the width in
 * the proportion of their own widths, so they scale alike and their rows
 * stay level; a diagram narrower than the page keeps its size.
 *
 * @param id - The ID of the body's SVG (made of safe characters only)
 * @param columns - With horizontal lanes, the widths of the names and of the drawing
 */
function printStyle(id: string, columns: readonly [number, number] | null): string {
  const box = `[id="${id}-box"]`;
  const rules = [
    `${box} { overflow: visible !important; max-height: none !important; }`,
    // The title, the names, the drawing, and the row of horizontal lanes, which are as wide as their content on screen
    `${box} > div { width: auto !important; }`,
    `${box} .suiren-scroll-header { position: static !important; }`,
    `${box} svg { max-width: 100%; height: auto; }`,
  ];
  if (columns) {
    const [names, drawing] = columns;
    const share = (w: number): string => `${Math.floor((w / (names + drawing)) * 1e6) / 1e4}%`;
    rules.push(`${box} .suiren-scroll-header { width: ${share(names)} !important; }`, `${box} .suiren-scroll-body { width: ${share(drawing)} !important; }`);
  }
  return `<style>@media print { ${rules.join(" ")} }</style>`;
}

/**
 * Renders DSL source to scrollable HTML with sticky lane names (DD-037).
 *
 * @param source - DSL source text
 * @param options - Layout and render options and the box's maximum height; `locale` also of the parse errors (DD-106)
 * @returns HTML string
 * @throws SwimlaneProcessingError for parse or layout errors
 * @throws RangeError for invalid option values
 *
 * @example
 * ```typescript
 * container.innerHTML = renderScrollable(source, { interactive: true, maxHeight: "60vh" });
 * ```
 */
export function renderScrollable(source: string, options: ScrollableOptions = {}): string {
  options = stated(options);
  checkPageOptions(options);
  return scrollableHtml(layout(parse(source, { locale: options.locale }), options), options);
}
