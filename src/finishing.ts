/**
 * Finishing: the finished diagram from the placed one, what was drawn on it,
 * and the content (DD-140). It gives every arrow its line and its looks,
 * finds the size of the whole, turns it for horizontal lanes (DD-043), and
 * adds what stands around it: the legend, the title, connectors, old names.
 * It moves nothing and knows nothing of how the places were found.
 */

import type { LayoutResult, Mode, ParseResult, Point, PositionedEdge, Rect } from "./types.js";
import type { Drawn, LayoutOptions, Placed } from "./forms.js";
import { loopArrows } from "./loops.js";
import { resolveMetrics, titleBand } from "./metrics.js";

/** Margin around what extends beyond the lanes and the rows */
const CONTENT_MARGIN = 10;

/** Screen mode (DD-049): the distances beyond which an arrow becomes a connector */
const SCREEN_SPAN_X = 1180;

const SCREEN_SPAN_Y = 640;

/**
 * Makes the finished diagram.
 *
 * @param placed - Where everything stands
 * @param drawn - The lines of the arrows and the boxes of their labels, or null for a picture of the boxes alone
 * @param content - The content that was placed: what the arrows say, and the legend
 * @returns The finished diagram, without its title (see {@link withTitle})
 */
export function finish(placed: Placed, drawn: Drawn | null, content: ParseResult): LayoutResult {
  // The drawing area: the ground, and any lines or labels that extend beyond it
  let minX = 0;
  let maxX = placed.width;
  let maxY = placed.height;
  const include = (left: number, right: number, bottom: number): void => {
    if (left < 0) minX = Math.min(minX, left - CONTENT_MARGIN);
    if (right > placed.width) maxX = Math.max(maxX, right + CONTENT_MARGIN);
    maxY = Math.max(maxY, bottom + CONTENT_MARGIN);
  };
  for (const line of drawn?.lines ?? []) {
    for (const p of line) include(p.x, p.x, p.y);
  }
  for (const box of drawn?.boxes ?? []) {
    if (box) include(box.x, box.x + box.width, box.y + box.height);
  }
  // The last phase reaches to the bottom of the drawing, and the phases' titles stand beside everything else (DD-075)
  const phases = placed.phases?.map((p, k, all) => (k === all.length - 1 ? { ...p, size: maxY - p.start } : p));
  const phaseHeaderSize = placed.phaseHeaderSize ?? 0;
  const result: LayoutResult = {
    lanes: placed.lanes,
    nodes: placed.steps,
    edges: drawn ? finishedArrows(drawn, content) : [],
    width: maxX,
    height: maxY,
    offsetX: minX - phaseHeaderSize,
    headerHeight: placed.headerHeight,
    fontSize: placed.fontSize,
    labelFontSize: placed.labelFontSize,
    lineHeight: placed.lineHeight,
    ...(phases ? { phases, phaseHeaderSize } : {}),
    ...(placed.laneGroups ? { laneGroups: placed.laneGroups, laneGroupHeaderSize: placed.laneGroupHeaderSize } : {}),
    ...(content.legend && content.legend.length > 0 ? { legend: content.legend } : {}),
  };
  return placed.turned ? turned(result) : result;
}

/** The arrows of the content with their lines and labels. */
function finishedArrows({ lines, boxes }: Drawn, content: ParseResult): PositionedEdge[] {
  const loops = loopArrows(content);
  return content.edges.map((edge, i) => {
    const line = lines[i];
    return {
      source: edge.from,
      target: edge.to,
      from: line[0],
      to: line[line.length - 1],
      waypoints: line.slice(1, -1),
      label: edge.label,
      labelBox: boxes[i],
      loop: loops.has(i),
      ...(edge.line ? { line: edge.line } : {}),
      ...(edge.heads ? { heads: edge.heads } : {}),
      ...(edge.change ? { change: edge.change } : {}),
    };
  });
}

/**
 * Turns a diagram whose flow runs down into horizontal lanes (DD-043): x and
 * y swap, so the flow runs from left to right, lanes become rows, and the
 * header band becomes a column at the left.
 */
function turned(r: LayoutResult): LayoutResult {
  const point = (p: Point): Point => ({ x: p.y, y: p.x });
  const turn = <T extends Rect>(p: T): T => ({ ...p, x: p.y, y: p.x, width: p.height, height: p.width });
  return {
    ...r,
    lanes: r.lanes.map((l) => ({ ...l, x: 0, width: r.height, y: l.x, height: l.width })),
    nodes: r.nodes.map((n) => ({
      ...n,
      x: n.y,
      y: n.x,
      width: n.height,
      height: n.width,
      ...(n.parts ? { parts: n.parts.map(turn), joins: n.joins!.map(turn) } : {}),
    })),
    edges: r.edges.map((e) => ({
      ...e,
      from: point(e.from),
      to: point(e.to),
      waypoints: e.waypoints.map(point),
      labelBox: e.labelBox && { x: e.labelBox.y, y: e.labelBox.x, width: e.labelBox.height, height: e.labelBox.width },
    })),
    width: r.height,
    height: r.width,
    offsetX: 0,
    offsetY: r.offsetX,
    orientation: "horizontal",
  };
}

/**
 * Adds the visible title (DD-081) in a band of its own above everything
 * that is drawn: the drawing area reaches further up by the band's height,
 * so nothing else moves, and further right only where one word of the
 * title is wider than the drawing.
 *
 * @param r - The finished diagram, in its orientation
 * @param text - The title
 * @param settings - The options (font size and how text is measured)
 */
export function withTitle(r: LayoutResult, text: string, settings: LayoutOptions): LayoutResult {
  const { title, width } = titleBand(text, r.width - r.offsetX, resolveMetrics(settings));
  return { ...r, width: r.offsetX + width, offsetY: (r.offsetY ?? 0) - title.size, title };
}

/**
 * Adds what a finished diagram says beyond its places: in the screen mode
 * the arrows whose ends are more than a screen apart as connectors, two
 * stubs with tags naming the other end (DD-049); the names that steps had
 * before (DD-130), which the accessible text says; and the mode.
 *
 * @param r - The finished diagram
 * @param content - The content it was made from
 * @param mode - The mode it was made for
 */
export function withMarks(r: LayoutResult, content: ParseResult, mode: Mode): LayoutResult {
  const far = (e: PositionedEdge): boolean => mode === "screen" && (Math.abs(e.to.x - e.from.x) > SCREEN_SPAN_X || Math.abs(e.to.y - e.from.y) > SCREEN_SPAN_Y);
  const names = new Map(content.nodes.flatMap((n) => (n.oldName === undefined ? [] : [[n.id, n.oldName] as const])));
  return {
    ...r,
    ...(names.size === 0 ? {} : { nodes: r.nodes.map((n) => (names.has(n.id) ? { ...n, oldName: names.get(n.id)! } : n)) }),
    ...(r.edges.some(far) ? { edges: r.edges.map((e) => (far(e) ? { ...e, connector: true } : e)) } : {}),
    ...(mode === "document" ? {} : { mode }),
  };
}

/**
 * The least area that a placed diagram can have when it is finished: its
 * ground, and the least band of the title. Arrows and labels beyond the
 * ground, and rounds with more room, only add to it.
 *
 * @param placed - Where everything stands
 * @param content - The content that was placed (its title)
 * @param settings - The options (font size and how text is measured)
 */
export function leastArea(placed: Placed, content: ParseResult, settings: LayoutOptions): number {
  const [width, height] = [placed.width + (placed.phaseHeaderSize ?? 0), placed.height];
  const [across, down] = placed.turned ? [height, width] : [width, height];
  return across * (down + (content.title === undefined ? 0 : titleBand(content.title, Infinity, resolveMetrics(settings)).title.size));
}
