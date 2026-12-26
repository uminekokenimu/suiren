/**
 * Placement of edge labels on their routes (DD-015, DD-048).
 * Works on routed polylines in flow space; called by the layout.
 */

import type { ParseResult, Point, PositionedEdge, PositionedNode, Rect } from "./types.js";
import type { LabeledLines, Slid } from "./routeslide.js";
import { evenCeil, getTextEm } from "./utils.js";
import type { TextMeasureOptions } from "./utils.js";

/** Edge labels are drawn this much smaller than node text */
export const LABEL_FONT_SIZE_DELTA = 2;
/** Space left and right of a label's text inside its tag */
const LABEL_PADDING_X = 4;
/** Space above and below a label's text inside its tag */
export const LABEL_PADDING_Y = 2;
/** Minimum gap between a label box and lines of other edges */
const LABEL_LINE_MARGIN = 3;
/** Minimum gap between two edge labels, so they read as separate tags */
const LABEL_GAP = 8;
/** Distance between further label positions tried along a segment */
const LABEL_SLIDE_STEP = 8;
/**
 * What a spot beside the line costs against a spot on it, in px along the
 * route (DD-062): a label beside its line near the step it belongs to reads
 * better than one on the line this much further away
 */
const LABEL_BESIDE_COST = 48;
/** Gap kept between a label and a step's box, and a diamond's slanted sides */
const LABEL_NODE_MARGIN = 2;
const LABEL_DIAMOND_MARGIN = 4;
/**
 * Penalties that make the layout retry with more room (DD-029): a label that
 * had to cover a node, and one that had to cover another edge's line
 */
const LABEL_ON_NODE_PENALTY = 10;
const LABEL_ON_LINE_PENALTY = 1;

/** Gap between a label and its own line when beside it, and to the ends of the stretch it sits on */
const GAP = 4;
/** Bare line before a label and after it, where placement makes the room (DD-063): together 20 px, enough to see that there is a line */
const BARE_LINE = 10;
/** Length of an arrowhead, which hides the line under it */
const HEAD_LENGTH = 10;
/** How far around its line a label that fits nowhere on or beside it looks for a free spot */
const LABEL_SEARCH_RADIUS = 160;
/** A free spot this near to the line is better than lying across another arrow */
const LABEL_NEAR = 40;

/** Farther than this from its step, a reader does not find a label there (as tools/readability.mjs counts `farLabels`) */
const FAR = 60;

/** The sizes label placement needs from the layout's metrics. */
export interface LabelMetrics {
  readonly labelFontSize: number;
  readonly labelHeight: number;
  /** How text is measured */
  readonly text: TextMeasureOptions;
  /** Horizontal lanes: the layout works in flow space (DD-043) */
  readonly transposed: boolean;
  /** Height of the band with the lane names, which labels keep out of */
  readonly headerHeight: number;
}

/** A rectangle grown by a margin on every side. */
function grownBy(r: Rect, margin: number): Rect {
  return { x: r.x - margin, y: r.y - margin, width: r.width + 2 * margin, height: r.height + 2 * margin };
}

/**
 * Checks whether two axis-aligned segments lie on the same line and overlap
 * by more than a point.
 */
function collinearOverlap(a1: Point, a2: Point, b1: Point, b2: Point): boolean {
  if (a1.x === a2.x && b1.x === b2.x && a1.x === b1.x) {
    return Math.min(Math.max(a1.y, a2.y), Math.max(b1.y, b2.y)) - Math.max(Math.min(a1.y, a2.y), Math.min(b1.y, b2.y)) > 1;
  }
  if (a1.y === a2.y && b1.y === b2.y && a1.y === b1.y) {
    return Math.min(Math.max(a1.x, a2.x), Math.max(b1.x, b2.x)) - Math.max(Math.min(a1.x, a2.x), Math.min(b1.x, b2.x)) > 1;
  }
  return false;
}

/**
 * Checks whether two rectangles overlap (touching edges do not count).
 */
function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

/**
 * Checks whether an axis-aligned segment passes through a rectangle.
 */
function segmentHitsRect(p: Point, q: Point, r: Rect): boolean {
  return rectsOverlap(
    {
      x: Math.min(p.x, q.x),
      y: Math.min(p.y, q.y),
      width: Math.abs(p.x - q.x) || 0.001,
      height: Math.abs(p.y - q.y) || 0.001,
    },
    r
  );
}

/**
 * Distance between a rectangle and the nearest segment of a route (0 when
 * a segment touches or crosses it).
 */
function distanceToRoute(box: Rect, route: readonly Point[]): number {
  let nearest = Infinity;
  for (let i = 1; i < route.length; i++) {
    const [p, q] = [route[i - 1], route[i]];
    const dx = Math.max(0, box.x - Math.max(p.x, q.x), Math.min(p.x, q.x) - (box.x + box.width));
    const dy = Math.max(0, box.y - Math.max(p.y, q.y), Math.min(p.y, q.y) - (box.y + box.height));
    nearest = Math.min(nearest, Math.hypot(dx, dy));
  }
  return nearest;
}

/**
 * Whether a label box comes too close to a step. A decision is tested as
 * the diamond it is drawn as (DD-062): the corners of its bounding box are
 * empty, and the spot beside a tip is where a branch's label belongs.
 */
function hitsNode(box: Rect, n: PositionedNode): boolean {
  const margin = n.type === "decision" ? LABEL_DIAMOND_MARGIN : LABEL_NODE_MARGIN;
  const rect = { x: n.x - n.width / 2 - margin, y: n.y - n.height / 2 - margin, width: n.width + 2 * margin, height: n.height + 2 * margin };
  if (!rectsOverlap(box, rect)) return false;
  if (n.type !== "decision") return true;
  // The point of the box nearest to the diamond's center, in the diamond's norm
  const px = Math.min(Math.max(n.x, box.x), box.x + box.width);
  const py = Math.min(Math.max(n.y, box.y), box.y + box.height);
  return Math.abs(px - n.x) / (n.width / 2 + margin) + Math.abs(py - n.y) / (n.height / 2 + margin) < 1;
}

/**
 * Size of a label's box in flow space, where the flow runs down: with
 * horizontal lanes the label lies on its side there (DD-043).
 *
 * @param label - Label text
 * @param m - Layout metrics
 * @returns Width (across the flow) and height (along it)
 */
export function labelSize(label: string, m: LabelMetrics): { width: number; height: number } {
  const textWidth = evenCeil(getTextEm(label, m.text) * m.labelFontSize) + LABEL_PADDING_X * 2;
  return m.transposed ? { width: m.labelHeight, height: textWidth } : { width: textWidth, height: m.labelHeight };
}

/**
 * Length of straight line a label needs to sit on it (DD-063): its own
 * extent along the line and the gaps to both ends.
 *
 * @param extent - The label's size along the line
 * @returns Length in px
 */
export function labelRun(extent: number): number {
  return extent + 2 * GAP + 8;
}

/**
 * Straight line that placement leaves for a label between two steps
 * (DD-063): its own extent, bare line before it and after it, and the
 * arrowhead. That is more than {@link labelRun}, the least on which a label
 * is put at all: there it may hide the line it stands on.
 *
 * @param extent - The label's size along the line
 * @returns Length in px
 */
export function labelRoom(extent: number): number {
  return extent + 2 * BARE_LINE + HEAD_LENGTH;
}

/** A place a label could go. */
interface Candidate {
  readonly box: Rect;
  /** The segment the label sits on, or -1 when it sits beside its line */
  readonly onSegment: number;
  /** Distance along the route from its start to the label, in px */
  readonly at: number;
}

/**
 * Places edge labels on their routes.
 *
 * Candidate positions lie on every segment and beside it, every few px
 * along the route. They are tried nearest to the source first, where a
 * reader looks for a branch's label (DD-062), a spot beside the line
 * counting as one further along; spots on the arrow's own stretches come
 * before spots where it runs with others. A position must not overlap any
 * node or already placed label, and must not cover another edge (a label
 * "on" its own segment hides only that segment). If nothing qualifies, the
 * position covering the fewest other edges is used; as a last resort the
 * label goes to the middle of the longest segment.
 *
 * @param edges - Parsed edges (for labels)
 * @param routes - Routed polylines in the same order
 * @param nodes - Positioned nodes
 * @param m - Layout metrics
 * @param kept - Labels that stay where they are, by edge; the others are placed around them
 * @returns Label box per edge (null for unlabeled edges), and a penalty for
 *   labels that had to cover other lines or nodes
 */
export function placeLabels(
  edges: ParseResult["edges"],
  routes: readonly (readonly Point[])[],
  nodes: readonly PositionedNode[],
  m: LabelMetrics,
  kept: readonly (Rect | null)[] = []
): { boxes: (Rect | null)[]; penalty: number } {
  let penalty = 0;
  const placed: Rect[] = kept.filter((box) => box !== null);

  const hitsRoute = (box: Rect, route: readonly Point[], skipSegment = -1): boolean =>
    route.some((p, i) => i > 0 && i - 1 !== skipSegment && segmentHitsRect(route[i - 1], p, box));

  const boxes = edges.map((edge, index) => {
    if (!edge.label) return null;
    if (kept[index]) return kept[index];
    const { width, height } = labelSize(edge.label, m);
    const route = routes[index];

    const candidates: Candidate[] = [];
    // A stretch shared with other arrows (a merge or a bundle) would make the
    // label ambiguous; use the arrow's own stretches when it has any. Only
    // the part of a segment that others run on counts: before a merge joins
    // or after the last branch has left, the line is the arrow's own
    const sharedParts: [Point, Point][] = [];
    for (let i = 1; i < route.length; i++) {
      const p = route[i - 1];
      const q = route[i];
      routes.forEach((other, k) => {
        if (k === index) return;
        for (let j = 1; j < other.length; j++) {
          const a = other[j - 1];
          const b = other[j];
          if (!collinearOverlap(p, q, a, b)) continue;
          sharedParts.push(
            p.y === q.y
              ? [{ x: Math.max(Math.min(p.x, q.x), Math.min(a.x, b.x)), y: p.y }, { x: Math.min(Math.max(p.x, q.x), Math.max(a.x, b.x)), y: p.y }]
              : [{ x: p.x, y: Math.max(Math.min(p.y, q.y), Math.min(a.y, b.y)) }, { x: p.x, y: Math.min(Math.max(p.y, q.y), Math.max(a.y, b.y)) }]
          );
        }
      });
    }
    /** Length of the route before each segment */
    const before: number[] = [0];
    for (let i = 1; i < route.length; i++) before.push(before[i - 1] + Math.abs(route[i].x - route[i - 1].x) + Math.abs(route[i].y - route[i - 1].y));
    for (let i = 1; i < route.length; i++) {
      const p = route[i - 1];
      const q = route[i];
      const horizontal = p.y === q.y;
      const length = horizontal ? Math.abs(q.x - p.x) : Math.abs(q.y - p.y);
      const sign = horizontal ? Math.sign(q.x - p.x) : Math.sign(q.y - p.y);
      const along = horizontal ? width : height;
      // On the segment, near its start
      if (length >= labelRun(along)) {
        const offset = along / 2 + GAP + 6;
        const cx = horizontal ? p.x + sign * offset : p.x;
        const cy = horizontal ? p.y : p.y + sign * offset;
        candidates.push({
          box: { x: cx - width / 2, y: cy - height / 2, width, height },
          onSegment: i - 1,
          at: before[i - 1] + offset,
        });
      }
      // Beside the segment, near its start (or along its middle when short)
      const offset = Math.min(length / 2, along / 2 + GAP + 6);
      if (horizontal) {
        const cx = p.x + sign * offset;
        for (const y of [p.y - GAP - height, p.y + GAP]) {
          candidates.push({ box: { x: cx - width / 2, y, width, height }, onSegment: -1, at: before[i - 1] + offset });
        }
      } else {
        const cy = p.y + sign * offset;
        for (const x of [p.x + GAP, p.x - GAP - width]) {
          candidates.push({ box: { x, y: cy - height / 2, width, height }, onSegment: -1, at: before[i - 1] + offset });
        }
      }
    }
    // Further along each segment, so that a label can slide past lines that
    // cross near the start
    for (let i = 1; i < route.length; i++) {
      const p = route[i - 1];
      const q = route[i];
      const horizontal = p.y === q.y;
      const length = horizontal ? Math.abs(q.x - p.x) : Math.abs(q.y - p.y);
      const sign = horizontal ? Math.sign(q.x - p.x) : Math.sign(q.y - p.y);
      const along = horizontal ? width : height;
      const first = along / 2 + GAP + 6;
      for (let offset = first + LABEL_SLIDE_STEP; offset <= length - first; offset += LABEL_SLIDE_STEP) {
        const cx = horizontal ? p.x + sign * offset : p.x;
        const cy = horizontal ? p.y : p.y + sign * offset;
        candidates.push({
          box: { x: cx - width / 2, y: cy - height / 2, width, height },
          onSegment: i - 1,
          at: before[i - 1] + offset,
        });
        if (horizontal) {
          for (const y of [p.y - GAP - height, p.y + GAP]) {
            candidates.push({ box: { x: cx - width / 2, y, width, height }, onSegment: -1, at: before[i - 1] + offset });
          }
        } else {
          for (const x of [p.x + GAP, p.x - GAP - width]) {
            candidates.push({ box: { x, y: cy - height / 2, width, height }, onSegment: -1, at: before[i - 1] + offset });
          }
        }
      }
    }

    // Spots on or beside the arrow's own stretches come first; among them the
    // one nearest to the source, a spot beside the line counting as one
    // further along (DD-048: a label beside a line can read as another
    // line's; DD-062: one far from its decision reads as nobody's)
    const own = (c: Candidate): boolean => !sharedParts.some(([a, b]) => segmentHitsRect(a, b, grownBy(c.box, GAP + 1)));
    const cost = (c: Candidate): number => c.at + (c.onSegment >= 0 ? 0 : LABEL_BESIDE_COST);
    const rank = new Map(candidates.map((c) => [c, (own(c) ? 0 : 1e9) + cost(c)]));
    candidates.sort((a, b) => rank.get(a)! - rank.get(b)!);

    // Lines of other edges keep a small margin from the label box
    const grown = (box: Rect, margin = LABEL_LINE_MARGIN): Rect => ({
      x: box.x - margin,
      y: box.y - margin,
      width: box.width + 2 * margin,
      height: box.height + 2 * margin,
    });
    const fits = (c: Candidate, coverEdges: boolean, strict = false): boolean =>
      // Below the lane names (DD-063): a loop at the first row has room beside it
      c.box.y >= m.headerHeight + LABEL_NODE_MARGIN &&
      !nodes.some((n) => hitsNode(c.box, n)) &&
      !placed.some((r) => rectsOverlap(grown(c.box, LABEL_GAP / 2), grown(r, LABEL_GAP / 2))) &&
      !hitsRoute(c.box, route, c.onSegment) &&
      // Preferably, beside its line no other line comes as close as its own
      (coverEdges || !routes.some((other, k) => k !== index && hitsRoute(grown(c.box, strict && c.onSegment < 0 ? GAP + 2 : LABEL_LINE_MARGIN), other)));

    // Segments of other edges a candidate would cover
    const coveredCount = (box: Rect): number =>
      routes.reduce(
        (sum, other, k) =>
          k === index
            ? sum
            : sum + other.filter((p, i) => i > 0 && segmentHitsRect(other[i - 1], p, grown(box))).length,
        0
      );
    /**
     * The free spot nearest to the line, around the place the label would
     * have had: clear of steps, labels, the lane names and its own line, and
     * of other lines when such a spot exists. With a limit, only a spot that
     * near to the line, and nearer to it than to any other line.
     */
    const freeSpot = (wanted: Rect | null, limit = Infinity): Rect | null => {
      if (wanted === null) return null;
      const spots: { box: Rect; away: number; moved: number }[] = [];
      for (let dx = -LABEL_SEARCH_RADIUS; dx <= LABEL_SEARCH_RADIUS; dx += LABEL_SLIDE_STEP) {
        for (let dy = -LABEL_SEARCH_RADIUS; dy <= LABEL_SEARCH_RADIUS; dy += LABEL_SLIDE_STEP) {
          const box = { x: wanted.x + dx, y: wanted.y + dy, width, height };
          const away = distanceToRoute(box, route);
          if (away >= GAP) spots.push({ box, away, moved: Math.abs(dx) + Math.abs(dy) });
        }
      }
      spots.sort((a, b) => a.away - b.away || a.moved - b.moved);
      const free = (box: Rect): boolean =>
        box.y >= m.headerHeight + LABEL_NODE_MARGIN &&
        !nodes.some((n) => hitsNode(box, n)) &&
        !placed.some((r) => rectsOverlap(grown(box, LABEL_GAP / 2), grown(r, LABEL_GAP / 2)));
      const clear = (box: Rect): boolean => !routes.some((other, k) => k !== index && hitsRoute(grown(box), other));
      if (limit < Infinity) {
        const own = (s: { box: Rect; away: number }): boolean => routes.every((other, k) => k === index || distanceToRoute(s.box, other) >= s.away + GAP);
        return spots.find((s) => s.away <= limit && free(s.box) && own(s))?.box ?? null;
      }
      return (spots.find((s) => free(s.box) && clear(s.box)) ?? spots.find((s) => free(s.box)))?.box ?? null;
    };
    let chosen: Rect | null = (candidates.find((c) => fits(c, false, true)) ?? candidates.find((c) => fits(c, false)))?.box ?? null;
    if (!chosen) {
      penalty += LABEL_ON_LINE_PENALTY;
      // A label lying across another arrow reads as that arrow's: rather a
      // free spot close by that is plainly its own (DD-063)
      chosen = freeSpot(candidates[0]?.box ?? null, LABEL_NEAR);
    }
    if (!chosen) {
      // Cover as few other edges as possible
      let best = Infinity;
      for (const c of candidates) {
        if (!fits(c, true)) continue;
        const count = coveredCount(c.box);
        if (count < best) {
          best = count;
          chosen = c.box;
        }
      }
    }
    if (!chosen) {
      penalty += LABEL_ON_NODE_PENALTY;
      // No spot on or beside the line (DD-063): the nearest free one around
      // it, since a label a little away from its line still reads, and one
      // over a step hides the step's name
      chosen = freeSpot(candidates[0]?.box ?? null);
    }
    if (!chosen) {
      let bestLength = -1;
      for (let i = 1; i < route.length; i++) {
        const p = route[i - 1];
        const q = route[i];
        const length = Math.abs(q.x - p.x) + Math.abs(q.y - p.y);
        if (length > bestLength) {
          bestLength = length;
          chosen = {
            x: (p.x + q.x) / 2 - width / 2,
            y: Math.max(m.headerHeight + LABEL_NODE_MARGIN, (p.y + q.y) / 2 - height / 2),
            width,
            height,
          };
        }
      }
    }
    if (chosen) placed.push(chosen);
    return chosen;
  });
  return { boxes, penalty };
}

/** Another line this near to a label beside its own line may as well be the one it belongs to */
const LABEL_RIVAL = GAP + 2;
/** How much farther from its step a label may come that stood far from it already */
const LABEL_FARTHER = 24;

/**
 * The labels after a stretch of some lines moved across the flow (DD-136).
 * A label that stands as well as before stays; one on or beside the stretch
 * moves with it, a little along it if need be; one that then has no place is placed again, the others
 * where they are. Each stands as near to its own line as before, not far
 * from its step where it was near, and over no step, no other label, and no
 * line that it did not lie over.
 *
 * @param edges - Parsed edges (for labels)
 * @param move - The lines and the labels before, and the lines after
 * @param nodes - Positioned nodes
 * @param m - Layout metrics
 * @returns The labels' boxes, or null when one of them has no place
 */
export function labelsAfterSlide(
  edges: ParseResult["edges"],
  move: Slid,
  nodes: readonly PositionedNode[],
  m: LabelMetrics
): readonly (Rect | null)[] | null {
  const { was, lines, members, from, to, lo, hi } = move;
  // Only labels beside the way of the stretch can have lost their place
  const strip = grownBy({ x: Math.min(from, to), y: lo, width: Math.abs(to - from), height: hi - lo }, LABEL_RIVAL);
  const near = was.boxes.flatMap((box, k) => (box && rectsOverlap(box, strip) ? [k] : []));
  if (near.length === 0) return was.boxes;
  const boxes = [...was.boxes];
  const hits = (route: readonly Point[], r: Rect): number => route.filter((p, i) => i > 0 && segmentHitsRect(route[i - 1], p, r)).length;
  const others = (box: Rect, k: number, routes: LabeledLines["lines"], margin: number): number =>
    routes.reduce((sum, route, i) => (i === k ? sum : sum + hits(route, grownBy(box, margin))), 0);
  /** How far a label is from the step that its arrow leaves */
  const fromStep = (box: Rect, k: number): number => {
    const n = nodes.find((node) => node.id === edges[k].from)!;
    const dx = Math.abs(box.x + box.width / 2 - n.x) - (box.width + n.width) / 2;
    const dy = Math.abs(box.y + box.height / 2 - n.y) - (box.height + n.height) / 2;
    return Math.hypot(Math.max(0, dx), Math.max(0, dy));
  };
  /** Whether label `k` in this place is as near to its line and as clear of the others as it was */
  const reads = (box: Rect, k: number): boolean => {
    const before = was.boxes[k]!;
    return (
      // Beside its line instead of on it only for a line that changes sides, and nearer to its step, where labels are looked for (DD-062)
      distanceToRoute(box, lines[k]) <= Math.max(distanceToRoute(before, was.lines[k]), move.over && fromStep(box, k) < fromStep(before, k) ? GAP : 0) + 0.01 &&
      hits(lines[k], box) <= Math.max(1, hits(was.lines[k], before)) &&
      others(box, k, lines, LABEL_LINE_MARGIN) <= others(before, k, was.lines, LABEL_LINE_MARGIN)
    );
  };
  /** The same for a label that is not placed again, which would choose a spot beside its line with care */
  const holds = (box: Rect, k: number): boolean =>
    reads(box, k) &&
    hits(lines[k], box) <= hits(was.lines[k], was.boxes[k]!) &&
    (hits(lines[k], box) > 0 || others(box, k, lines, LABEL_RIVAL) <= others(was.boxes[k]!, k, was.lines, LABEL_RIVAL));
  const noFarther = (box: Rect, k: number): boolean => {
    const before = fromStep(was.boxes[k]!, k);
    return fromStep(box, k) <= (before > FAR ? before + LABEL_FARTHER : FAR);
  };
  const clear = (box: Rect, k: number): boolean =>
    box.y >= m.headerHeight + LABEL_NODE_MARGIN &&
    !nodes.some((n) => hitsNode(box, n)) &&
    !boxes.some((r, i) => r && i !== k && rectsOverlap(grownBy(box, LABEL_GAP / 2), grownBy(r, LABEL_GAP / 2)));
  const alongSteps = Array.from({ length: 2 * (LABEL_SEARCH_RADIUS / LABEL_SLIDE_STEP) + 1 }, (_, i) => (i % 2 === 0 ? -1 : 1) * Math.ceil(i / 2) * LABEL_SLIDE_STEP);
  const open: number[] = [];
  for (const k of near) {
    const box = was.boxes[k]!;
    // On or beside the stretch: else the line would run through the label's edge
    const along = members.includes(k) && segmentHitsRect({ x: from, y: lo }, { x: from, y: hi }, grownBy(box, GAP + 1));
    if (!along && holds(box, k)) continue;
    // With the stretch, and where something is in the way there a little along it
    const [least, most] = [lo + GAP - box.y, hi - GAP - box.y - box.height];
    const shifts = along ? alongSteps.filter((by) => by === 0 || (by >= least && by <= most)) : [];
    const moved = shifts.map((by) => ({ ...box, x: box.x + to - from, y: box.y + by })).find((b) => holds(b, k) && noFarther(b, k) && clear(b, k));
    if (moved) boxes[k] = moved;
    else open.push(k);
  }
  if (open.length === 0) return boxes;
  for (const k of open) boxes[k] = null;
  const again = placeLabels(edges, lines, nodes, m, boxes);
  if (again.penalty > 0) return null;
  return open.every((k) => reads(again.boxes[k]!, k) && noFarther(again.boxes[k]!, k)) ? again.boxes : null;
}
