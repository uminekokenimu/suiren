/**
 * The places of connector tags (DD-049): where a tag may go, what it keeps
 * clear of, and where each one goes, with the stubs and the link that the
 * places are measured from. Apart from renderer.ts because placing is not
 * drawing: the renderer writes the SVG and asks here for the places.
 */

import type { LayoutResult, PositionedEdge, Point } from "./types.js";

/** Length of a connector's stubs (DD-049) */
export const CONNECTOR_STUB = 18;
/** How far from the stub's end a tag is looked a place for first, when the usual places are taken (DD-049) */
const TAG_REACH = 120;
/** What such a place keeps clear of all else, as the places beside a stub do */
const TAG_MARGIN = 4;
/** Distance between the places tried */
const TAG_GRID = 6;
/** What a tag's link keeps clear of steps and other tags */
const TAG_LINK_MARGIN = 2;
/** Width and opacity of a tag's link: less than an arrow's, which it is not */
export const TAG_LINK_WIDTH = 1;
export const TAG_LINK_OPACITY = 0.6;

/** A rectangle by its top left corner */
export interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** The box of a step; a decision fills only the diamond in it, and stubs of its sides can end beside that */
interface StepBox extends Box {
  readonly diamond: boolean;
}

/** What the places of connector tags are chosen by (DD-049) */
export interface TagRoom {
  /** The drawing below (or beside) the lane names */
  readonly area: Box;
  /** The steps, which are drawn over the tags: a tag never lies on one */
  readonly steps: readonly StepBox[];
  /** The lines drawn in full, the labels, and the tags placed so far with their links */
  readonly others: Box[];
  /** The tags placed so far: a link crosses none */
  readonly tags: Box[];
  /** The labels of the lines drawn in full: a link avoids them */
  readonly labels: readonly Box[];
  /** The stubs of all connectors */
  readonly stubs: readonly Box[];
}

/** The length of an axis-parallel piece of a line */
export function length(a: Point, b: Point): number {
  return Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
}

/**
 * Where connector tags may go (DD-049): the drawing without the lane names,
 * the band of the phase titles (DD-075), and the band of the title (DD-081).
 */
function tagArea(r: LayoutResult): Box {
  const phases = r.phaseHeaderSize ?? 0;
  if (r.orientation === "horizontal") {
    // Below the band of the title (DD-081) and that of the phase titles
    const top = (r.offsetY ?? 0) + (r.title?.size ?? 0) + phases;
    return { x: r.headerHeight, y: top, width: r.width - r.headerHeight, height: r.height - top };
  }
  const left = r.offsetX + phases;
  return { x: left, y: r.headerHeight, width: r.width - left, height: r.height - r.headerHeight };
}

/** A piece of a line as a thin box */
function pieceBox(a: Point, b: Point): Box {
  return { x: Math.min(a.x, b.x) - 1, y: Math.min(a.y, b.y) - 1, width: Math.abs(b.x - a.x) + 2, height: Math.abs(b.y - a.y) + 2 };
}

/** Collects what connector tags must not cover (DD-049), and where they may go */
export function tagRoom(r: LayoutResult): TagRoom {
  const others: Box[] = [];
  for (const e of r.edges) {
    if (e.connector) continue;
    const points = [e.from, ...e.waypoints, e.to];
    for (let i = 1; i < points.length; i++) others.push(pieceBox(points[i - 1], points[i]));
    if (e.labelBox) others.push(e.labelBox);
  }
  return {
    area: tagArea(r),
    steps: r.nodes.map((n) => ({ x: n.x - n.width / 2, y: n.y - n.height / 2, width: n.width, height: n.height, diamond: n.type === "decision" })),
    others,
    tags: [],
    labels: r.edges.flatMap((e) => (e.connector || !e.labelBox ? [] : [e.labelBox])),
    stubs: r.edges.filter((e) => e.connector).flatMap((e) => {
      const { sourceEnd, targetStart } = connectorStubs(e);
      return [pieceBox(e.from, sourceEnd), pieceBox(targetStart, e.to)];
    }),
  };
}

/** The ends of a connector's two stubs (DD-049), and the ways from the steps out to them */
export function connectorStubs(edge: PositionedEdge): { sourceEnd: Point; out: Point; targetStart: Point; back: Point } {
  const points = [edge.from, ...edge.waypoints, edge.to];
  const stub = (a: Point, b: Point): { end: Point; d: Point } => {
    const length = Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
    const d = { x: (b.x - a.x) / (length || 1), y: (b.y - a.y) / (length || 1) };
    const drawn = Math.min(CONNECTOR_STUB, length);
    return { end: { x: a.x + d.x * drawn, y: a.y + d.y * drawn }, d };
  };
  const source = stub(points[0], points[1]);
  const target = stub(points[points.length - 1], points[points.length - 2]);
  return { sourceEnd: source.end, out: source.d, targetStart: target.end, back: target.d };
}

/**
 * Chooses the place of a connector's tag (DD-049), always inside the area:
 *
 * 1. ahead of the stub, else at one of four places beside it: the first that
 *    is free of steps, lines, labels, and other tags;
 * 2. the same five, each moved into the area, with a link where that took it
 *    away from the stub and there is a way for one;
 * 3. the places of a grid around the stub's end, up to `TAG_REACH` from it,
 *    that keep `TAG_MARGIN` to every step: those with a way for a link from
 *    the stub's end (`tagLink`) before those without; of them the one that
 *    covers the least of lines, labels, stubs, and other tags (nothing, where
 *    there is such a place), of those the nearest to the stub's end, then to
 *    the place ahead;
 * 4. the same with twice the reach, and so on over the whole area.
 *
 * So a tag lies on a step only where no place of its size in the whole area
 * is clear of the steps. A tag at one of the usual places has no link.
 *
 * @param at - End of the stub, away from its step
 * @param d - Unit vector from the step to that end
 */
export function tagPlace(at: Point, d: Point, w: number, h: number, room: TagRoom): { readonly place: Point; readonly link?: readonly Point[] } {
  const { area } = room;
  const ahead = { x: d.x > 0 ? at.x + 2 : d.x < 0 ? at.x - 2 - w : at.x - w / 2, y: d.y > 0 ? at.y + 2 : d.y < 0 ? at.y - 2 - h : at.y - h / 2 };
  const mid = { x: at.x - (d.x * CONNECTOR_STUB) / 2, y: at.y - (d.y * CONNECTOR_STUB) / 2 };
  const beside =
    d.x !== 0
      ? [{ x: mid.x - w / 2, y: mid.y - 4 - h }, { x: mid.x - w / 2, y: mid.y + 4 }, { x: ahead.x, y: at.y - 4 - h }, { x: ahead.x, y: at.y + 4 }]
      : [{ x: mid.x - 4 - w, y: mid.y - h / 2 }, { x: mid.x + 4, y: mid.y - h / 2 }, { x: at.x - 4 - w, y: ahead.y }, { x: at.x + 4, y: ahead.y }];
  /** How much of a box, grown by a margin, a tag at a place covers */
  const covered = (p: Point, b: Box, margin = 0): number =>
    Math.max(0, Math.min(p.x + w, b.x + b.width + margin) - Math.max(p.x, b.x - margin)) *
    Math.max(0, Math.min(p.y + h, b.y + b.height + margin) - Math.max(p.y, b.y - margin));
  const free = (p: Point): boolean => ![room.steps, room.others].some((boxes) => boxes.some((b) => covered(p, b) > 0));
  // Inside the drawing, or the tag is cut off at its edge
  const inside = (p: Point): boolean => p.x >= area.x && p.x + w <= area.x + area.width && p.y >= area.y && p.y + h <= area.y + area.height;
  const clamp = (p: Point): Point => ({
    x: Math.max(area.x, Math.min(p.x, area.x + area.width - w)),
    y: Math.max(area.y, Math.min(p.y, area.y + area.height - h)),
  });
  const usual = [ahead, ...beside];
  const near = usual.find((p) => inside(p) && free(p));
  if (near) return { place: near };
  const moved = usual.map(clamp).find(free);
  if (moved) {
    // As near to the stub as the usual places are, it needs no link
    const stub = pieceBox(at, { x: at.x - d.x * CONNECTOR_STUB, y: at.y - d.y * CONNECTOR_STUB });
    return { place: moved, link: covered(moved, stub, TAG_MARGIN) > 0 ? undefined : tagLink(at, d, { ...moved, width: w, height: h }, room.steps, room.tags, room.labels) };
  }

  for (let reach = TAG_REACH; ; reach *= 2) {
    const from = clamp({ x: at.x - reach - w, y: at.y - reach - h });
    const to = clamp({ x: at.x + reach, y: at.y + reach });
    // Only what a place within this reach can meet
    const met = (b: Box): boolean =>
      b.x < to.x + w + TAG_MARGIN && b.x + b.width > from.x - TAG_MARGIN && b.y < to.y + h + TAG_MARGIN && b.y + b.height > from.y - TAG_MARGIN;
    const steps = room.steps.filter(met);
    const others = [...room.others, ...room.stubs].filter(met);
    const tags = room.tags.filter(met);
    const labels = room.labels.filter(met);
    /** The best place with a way for the link, and the best of all until there is one */
    let linked: { p: Point; over: number; gap: number; move: number; link: readonly Point[] } | undefined;
    let plain: { p: Point; over: number; gap: number; move: number } | undefined;
    for (let y = from.y; y <= to.y; y += TAG_GRID) {
      const level = (b: Box): boolean => y < b.y + b.height + TAG_MARGIN && b.y - TAG_MARGIN < y + h;
      const rowSteps = steps.filter(level);
      const rowOthers = others.filter(level);
      for (let x = from.x; x <= to.x; x += TAG_GRID) {
        const p = { x, y };
        const gap = Math.hypot(Math.max(x - at.x, 0, at.x - x - w), Math.max(y - at.y, 0, at.y - y - h));
        const move = Math.hypot(x - ahead.x, y - ahead.y);
        const nearer = !linked || gap < linked.gap || (gap === linked.gap && move < linked.move);
        // No better than a place that has its link and covers nothing
        if (linked?.over === 0 && !nearer) continue;
        if (rowSteps.some((b) => covered(p, b, TAG_MARGIN) > 0)) continue;
        const most = linked ? linked.over : Infinity;
        let over = 0;
        for (let i = 0; i < rowOthers.length && over <= most; i++) over += covered(p, rowOthers[i], TAG_MARGIN);
        if (over > most || (over === most && !nearer)) continue;
        const link = tagLink(at, d, { x, y, width: w, height: h }, steps, tags, labels);
        // What the link covers of labels counts as covered by the tag
        if (link) over += TAG_LINK_WIDTH * h * labels.filter((b) => crosses(link, b, 0)).length;
        if (link && (over > most || (over === most && !nearer))) continue;
        if (link) linked = { p, over, gap, move, link };
        else if (!linked && (!plain || over < plain.over || (over === plain.over && (gap < plain.gap || (gap === plain.gap && move < plain.move))))) plain = { p, over, gap, move };
      }
    }
    if (linked) return { place: linked.p, link: linked.link };
    if (plain) return { place: plain.p };
    if (reach > area.width + area.height) return { place: clamp(ahead) };
  }
}

/**
 * The way of the thin line that joins a stub's end to a tag away from it
 * (DD-049): straight to the nearest point of the tag's outline, else with one
 * bend, first the way the stub goes on, and clear of labels where one of these
 * is. A way that turns back along the stub is none.
 *
 * @param at - End of the stub, away from its step
 * @param d - Unit vector from the step to that end
 * @returns The points of the way, just `at` where the tag touches the stub's
 *   end, or undefined where every way crosses a step or another tag
 */
function tagLink(at: Point, d: Point, tag: Box, steps: readonly StepBox[], tags: readonly Box[], labels: readonly Box[]): readonly Point[] | undefined {
  const r = tag.height / 2;
  // The nearest point of the line between the centers of the tag's round ends
  const core = { x: Math.max(tag.x + r, Math.min(at.x, tag.x + tag.width - r)), y: tag.y + r };
  const apart = Math.hypot(at.x - core.x, at.y - core.y);
  if (apart <= r) return [at];
  const ways: Point[][] = [[at, { x: core.x + ((at.x - core.x) * r) / apart, y: core.y + ((at.y - core.y) * r) / apart }]];
  const across = [at, { x: core.x, y: at.y }, { x: core.x, y: core.y + (at.y < core.y ? -r : r) }];
  const along = [at, { x: at.x, y: core.y }, { x: core.x + (at.x < core.x ? -r : r), y: core.y }];
  if (at.x !== core.x) {
    if (Math.abs(at.y - core.y) > r && (core.x - at.x) * d.x >= 0) ways.push(across);
    if (Math.abs(at.x - core.x) > r && (core.y - at.y) * d.y >= 0) ways.splice(d.y === 0 ? ways.length : 1, 0, along);
  }
  const open = ways.filter((way) => !steps.some((s) => crosses(way, s, TAG_LINK_MARGIN, s.diamond)) && !tags.some((t) => crosses(way, t, TAG_LINK_MARGIN)));
  return open.find((way) => !labels.some((l) => crosses(way, l, 0))) ?? open[0];
}

/** Whether a way passes through a box grown by a margin, or through the diamond in that box */
function crosses(way: readonly Point[], box: Box, margin: number, diamond = false): boolean {
  return way.slice(1).some((b, i) => crossesBox(way[i], b, box, margin, diamond));
}

/** Whether a straight line passes through a box grown by a margin, or through the diamond in that box */
function crossesBox(a: Point, b: Point, box: Box, margin: number, diamond: boolean): boolean {
  const rx = box.width / 2 + margin;
  const ry = box.height / 2 + margin;
  /** A point from the middle of the box, whose half sides are 1 */
  const scaled = (p: Point): Point => ({ x: (p.x - box.x - box.width / 2) / rx, y: (p.y - box.y - box.height / 2) / ry });
  const p = scaled(a);
  const q = scaled(b);
  // The sides of the box, or of the diamond, are where these reach -1 and 1
  const ranges = diamond ? [[p.x + p.y, q.x + q.y], [p.x - p.y, q.x - q.y]] : [[p.x, q.x], [p.y, q.y]];
  let from = 0;
  let to = 1;
  for (const [start, end] of ranges) {
    if (start === end) {
      if (Math.abs(start) >= 1) return false;
      continue;
    }
    from = Math.max(from, Math.min((-1 - start) / (end - start), (1 - start) / (end - start)));
    to = Math.min(to, Math.max((-1 - start) / (end - start), (1 - start) / (end - start)));
  }
  return from < to;
}

/** A tag's link as thin boxes, a slanted line in short pieces, for the tags placed after it */
export function linkBoxes(link: readonly Point[]): Box[] {
  return link.slice(1).flatMap((b, i) => {
    const a = link[i];
    const n = a.x === b.x || a.y === b.y ? 1 : Math.ceil(length(a, b) / TAG_GRID);
    const point = (k: number): Point => ({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
    return Array.from({ length: n }, (_, k) => pieceBox(point(k), point(k + 1)));
  });
}
