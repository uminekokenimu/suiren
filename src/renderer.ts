/**
 * SVG renderer for swimlane diagrams.
 * Converts positioned layout data to SVG string.
 */

import type {
  LayoutResult,
  PositionedLane,
  PositionedNode,
  PositionedEdge,
  Point,
  LineStyle,
  ArrowHeads,
  Change,
  SpanPart,
  Rect,
} from "./types.js";
import { commentText, escapeXml, getTextEm } from "./utils.js";
import { CROSSING_GAP, lineMarks, tiePieces } from "./linemarks.js";
import { accessibleTitle, changeWord, defaultTitle, describeDiagram, describeSteps, hasChanges } from "./accessibility.js";
import type { Locale } from "./accessibility.js";
import { checkRendererOptions, stated } from "./options.js";

// Rendering constants
/**
 * Default fonts: the system font stack GitHub uses for Markdown, with
 * Japanese fonts added, so diagrams match the surrounding document (DD-021):
 * Noto Sans CJK JP is the Japanese font of Android, ChromeOS, and most Linux
 * systems (DD-117).
 */
const DEFAULT_FONT_FAMILY =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'Noto Sans', 'Hiragino Sans', " +
  "'Noto Sans JP', 'Noto Sans CJK JP', 'Yu Gothic UI', Meiryo, Helvetica, Arial, sans-serif";

/** Hiragana and katakana, also in half width: only Japanese writes them */
const KANA = /[\u3041-\u309f\u30a1-\u30ff\u31f0-\u31ff\uff66-\uff9f]/;

/**
 * The language of the diagram's own text, for the glyphs of its Han
 * characters (DD-117): Japanese when the locale is Japanese or when kana
 * appear anywhere in the diagram. Han text without kana may be Chinese and
 * is left to the reader's system.
 *
 * @param layoutResult - Laid-out diagram
 * @param locale - The locale option, when given
 * @returns "ja", or undefined when the texts need no language of their own
 */
function textLanguage(layoutResult: LayoutResult, locale: Locale | undefined): "ja" | undefined {
  // The root says so already (DD-045)
  if (locale === "ja") return undefined;
  return KANA.test(JSON.stringify(layoutResult)) ? "ja" : undefined;
}

/**
 * Colors used in the SVG. Any CSS color value is accepted.
 */
export interface ColorTheme {
  /** Background of odd lanes (1st, 3rd, ...) */
  readonly laneFill: string;
  /** Background of even lanes (2nd, 4th, ...) */
  readonly laneAltFill: string;
  /** Background of the lane header band */
  readonly headerFill: string;
  /** Lane titles in the header band (defaults to `text` when only `text` is given) */
  readonly headerText: string;
  /** Lane separator lines */
  readonly separator: string;
  /** Fill of normal nodes */
  readonly nodeFill: string;
  /** Fill of decision nodes */
  readonly decisionFill: string;
  /** Fill of start and end nodes */
  readonly terminalFill: string;
  /** Label text and inner ring of start and end nodes (drawn on `terminalFill`) */
  readonly terminalText: string;
  /** Outline of all nodes */
  readonly nodeStroke: string;
  /** Edge lines and arrowheads */
  readonly edgeStroke: string;
  /** Node and edge label text */
  readonly text: string;
  /** Background behind edge labels */
  readonly labelFill: string;
  /** Labels of nodes that link to another diagram or page */
  readonly link: string;
  /** Hard shadow below nodes; "none" draws no shadow */
  readonly shadow: string;
  /** The tie between the boxes of a step across lanes that are not neighbours: the weakest line of the drawing (DD-124) */
  readonly spanTie: string;
}

/**
 * Light colors (default): ink on paper, using the grays GitHub uses for
 * Markdown in light mode (DD-026). Nothing depends on hue: shapes, line
 * weights, and light-on-dark start and end nodes carry the meaning, so the
 * diagram reads the same in grayscale and for color-blind readers. Text has
 * a contrast ratio of at least 4.5:1 and node and edge strokes at least 3:1
 * against every background they appear on (WCAG 2.1).
 */
export const DEFAULT_COLORS: ColorTheme = {
  laneFill: "#ffffff",
  laneAltFill: "#ffffff",
  headerFill: "#ffffff",
  headerText: "#1f2328",
  separator: "#d1d9e0",
  nodeFill: "#ffffff",
  decisionFill: "#ffffff",
  terminalFill: "#1f2328",
  terminalText: "#ffffff",
  nodeStroke: "#1f2328",
  edgeStroke: "#59636e",
  text: "#1f2328",
  labelFill: "#ffffff",
  link: "#0969da",
  shadow: "#d1d9e0",
  spanTie: "#a8b1bb",
};

/**
 * Dark colors: light ink on GitHub's dark Markdown background. Meets the
 * same contrast ratios as {@link DEFAULT_COLORS}.
 */
export const DARK_COLORS: ColorTheme = {
  laneFill: "#0d1117",
  laneAltFill: "#0d1117",
  headerFill: "#0d1117",
  headerText: "#f0f6fc",
  separator: "#3d444d",
  nodeFill: "#151b23",
  decisionFill: "#151b23",
  terminalFill: "#d1d9e0",
  terminalText: "#0d1117",
  nodeStroke: "#d1d9e0",
  edgeStroke: "#9198a1",
  text: "#f0f6fc",
  labelFill: "#0d1117",
  link: "#4493f8",
  shadow: "#3d444d",
  spanTie: "#454d57",
};

/**
 * The colored look of earlier versions: alternating lane backgrounds, yellow
 * decisions, green start and end nodes, no shadows. Pair it with
 * {@link CLASSIC_DARK_COLORS} for the dark and auto themes.
 */
export const CLASSIC_COLORS: ColorTheme = {
  laneFill: "#ffffff",
  laneAltFill: "#f6f8fa",
  headerFill: "#eff2f5",
  headerText: "#1f2328",
  separator: "#d1d9e0",
  nodeFill: "#ffffff",
  decisionFill: "#fff8c5",
  terminalFill: "#dafbe1",
  terminalText: "#1f2328",
  nodeStroke: "#59636e",
  edgeStroke: "#59636e",
  text: "#1f2328",
  labelFill: "#ffffff",
  link: "#0969da",
  shadow: "none",
  spanTie: "#a8b1bb",
};

/** Dark counterpart of {@link CLASSIC_COLORS}. */
export const CLASSIC_DARK_COLORS: ColorTheme = {
  laneFill: "#0d1117",
  laneAltFill: "#151b23",
  headerFill: "#212830",
  headerText: "#f0f6fc",
  separator: "#3d444d",
  nodeFill: "#1b222c",
  decisionFill: "#2e2715",
  terminalFill: "#13291f",
  terminalText: "#f0f6fc",
  nodeStroke: "#9198a1",
  edgeStroke: "#9198a1",
  text: "#f0f6fc",
  labelFill: "#0d1117",
  link: "#4493f8",
  shadow: "none",
  spanTie: "#454d57",
};

/**
 * Black-and-white colors for printing and photocopies.
 */
export const MONOCHROME_COLORS: ColorTheme = {
  laneFill: "#ffffff",
  laneAltFill: "#ffffff",
  headerFill: "#ffffff",
  headerText: "#000000",
  separator: "#000000",
  nodeFill: "#ffffff",
  decisionFill: "#ffffff",
  terminalFill: "#000000",
  terminalText: "#ffffff",
  nodeStroke: "#000000",
  edgeStroke: "#000000",
  text: "#000000",
  labelFill: "#ffffff",
  link: "#000000",
  shadow: "#000000",
  spanTie: "#000000",
};

/**
 * Options that change how the SVG is written (not its geometry).
 */
export interface RendererOptions {
  /** CSS font-family list for all text (default: GitHub's Markdown font stack plus Japanese fonts) */
  readonly fontFamily?: string;
  /** Accessible name of the diagram, written as `<title>` (default "Swimlane diagram") */
  readonly title?: string;
  /**
   * Language of the generated text (default title and description, and the
   * descriptions of steps in interactive diagrams): "en" (default) or "ja".
   * When given, it is also written as the diagram's `lang` (DD-045).
   */
  readonly locale?: Locale;
  /** Accessible description, written as `<desc>` (default: generated summary) */
  readonly description?: string;
  /**
   * Prefix for element IDs, so several diagrams can be inlined in one page.
   * Defaults to a hash of the diagram content.
   */
  readonly idPrefix?: string;
  /**
   * Color scheme: "light" (default), "dark", or "auto". "auto" follows the
   * reader: it draws the light colors and embeds a style that switches to
   * the dark colors when the viewer prefers a dark color scheme, and to the
   * system's colors when the viewer has forced colors on (DD-073). The
   * style is scoped to this diagram's ID, so it never affects the rest of
   * the page.
   */
  readonly theme?: "light" | "dark" | "auto";
  /** Light (or only) colors; missing entries come from the theme's palette */
  readonly colors?: Partial<ColorTheme>;
  /** Dark colors for theme "dark" or "auto"; missing entries come from {@link DARK_COLORS} */
  readonly darkColors?: Partial<ColorTheme>;
  /**
   * Adds highlighting with CSS only, also in a standalone SVG file
   * (DD-027, DD-031): pointing at a step thickens its own arrows and fades
   * the others; focusing a step (Tab, click, or tap) traces its whole path,
   * every step before and after it, and fades the rest; pointing at an
   * arrow thickens it. Nodes become focusable (`tabindex="0"`). For screen
   * readers (DD-045) the diagram becomes a figure whose steps each have a
   * name, a kind, and a description of the steps before and after them and
   * of their traced path. Default false.
   */
  readonly interactive?: boolean;
  /**
   * Which part to draw (DD-037): "all" (default); "header", only the lane
   * header band; "body", everything below it; "title", only the band of the
   * visible title (DD-081), which "header" and "body" leave out. Used by
   * renderScrollable to keep the lane names in view while scrolling, and
   * to let the title scroll away.
   */
  readonly part?: "all" | "header" | "body" | "title";
}

/**
 * The font-family attribute of a text, and its `lang` when the language of
 * the diagram's text is known (DD-117). The language goes on the texts, not
 * on the root, so that the generated words for screen readers keep the
 * locale's language.
 *
 * @param font - CSS font-family list
 * @param lang - Language of the diagram's text, if known
 * @returns Attributes for a `<text>` element
 */
function fontAttributes(font: string, lang: string | undefined): string {
  return `font-family="${escapeXml(font)}"${lang ? ` lang="${lang}"` : ""}`;
}

/** Settings shared by the element renderers. */
interface Context {
  readonly font: string;
  /**
   * The font-family attribute of every text, with its language when the
   * diagram's text is Japanese, so that browsers choose Japanese forms of
   * Han characters where no font of the list is installed (DD-117)
   */
  readonly fontAttrs: string;
  readonly fontSize: number;
  readonly labelFontSize: number;
  readonly headerHeight: number;
  /** Distance between lines of wrapped text */
  readonly lineHeight: number;
  readonly markerId: string;
  /** Resolved colors, already escaped for use in attributes */
  readonly colors: ColorTheme;
  /** Whether hover and click targets are added (DD-027) */
  readonly interactive: boolean;
  /** Positions along each fork/join bar where other arrows cross it (DD-036) */
  readonly barCrossings: ReadonlyMap<string, readonly number[]>;
  /** Lanes are rows with their names at the left (DD-043) */
  readonly horizontal: boolean;
  /** Names and group keys ("n3") of the nodes, for connector tags (DD-049) */
  readonly nodeNames: ReadonlyMap<string, { readonly label: string; readonly key: string }>;
  /** Where connector tags may go, and what they avoid (DD-049) */
  readonly tagRoom: TagRoom;
  /** Dashed and dotted arrows drawn from their head, so that their dashes agree where they share a line (see dashedFromHead) */
  readonly fromHead: ReadonlySet<PositionedEdge>;
  /** Thickness of the part of the header band that holds the names of groups of lanes (DD-076); 0 without groups */
  readonly groupHeader: number;
  /** Positions across the flow where a group of lanes begins or ends: the line between two lanes there is solid */
  readonly groupEdges: ReadonlySet<number>;
  /** Language of the generated words: the legend of a difference (DD-090) */
  readonly locale: Locale;
  /** What the badge of an added or removed arrow keeps clear of (DD-090) */
  readonly badges: BadgeRoom;
}

/** What the badges of a difference (DD-090) keep clear of on the lines */
interface BadgeRoom {
  /** Boxes of the steps and of the arrows' labels */
  readonly boxes: readonly Box[];
  /** Every piece of every arrow's line, with its arrow */
  readonly pieces: readonly { readonly edge: PositionedEdge; readonly a: Point; readonly b: Point }[];
}

interface Box {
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
interface TagRoom {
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
function tagRoom(r: LayoutResult): TagRoom {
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
function connectorStubs(edge: PositionedEdge): { sourceEnd: Point; out: Point; targetStart: Point; back: Point } {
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
function tagPlace(at: Point, d: Point, w: number, h: number, room: TagRoom): { readonly place: Point; readonly link?: readonly Point[] } {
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
function linkBoxes(link: readonly Point[]): Box[] {
  return link.slice(1).flatMap((b, i) => {
    const a = link[i];
    const n = a.x === b.x || a.y === b.y ? 1 : Math.ceil(length(a, b) / TAG_GRID);
    const point = (k: number): Point => ({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
    return Array.from({ length: n }, (_, k) => pieceBox(point(k), point(k + 1)));
  });
}

/**
 * What the badges of added and removed arrows (DD-090) keep clear of: the
 * steps, the labels, and every piece of every line. Empty when no arrow
 * has a change, which is the case of every drawing but a difference's.
 */
function badgeRoom(nodes: readonly PositionedNode[], edges: readonly PositionedEdge[]): BadgeRoom {
  if (!edges.some((e) => e.change)) return { boxes: [], pieces: [] };
  const boxes: Box[] = nodes.map((n) => ({ x: n.x - n.width / 2, y: n.y - n.height / 2, width: n.width, height: n.height }));
  for (const e of edges) if (e.labelBox) boxes.push(e.labelBox);
  const pieces = edges.filter((e) => !e.connector).flatMap((edge) => {
    const points = [edge.from, ...edge.waypoints, edge.to];
    return points.slice(1).map((b, i) => ({ edge, a: points[i], b }));
  });
  return { boxes, pieces };
}

/**
 * Computes a short, stable hash of a string (FNV-1a, 32 bit, base 36).
 *
 * @param text - Text to hash
 * @returns Hash string
 */
function hash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

/** Attributes whose values are pure geometry */
const GEOMETRY_ATTRIBUTE =
  /\b(x|y|x1|y1|x2|y2|width|height|points|d|viewBox)="([^"]*)"/g;

/**
 * Rounds the numbers inside geometric attributes to two decimals, so the SVG
 * has no floating-point noise and diffs stay readable. Text content and other
 * attributes are left untouched.
 *
 * @param svg - SVG markup
 * @returns SVG markup with rounded geometry
 */
function roundGeometry(svg: string): string {
  return svg.replace(GEOMETRY_ATTRIBUTE, (_, name: string, value: string) => {
    const rounded = value.replace(/-?\d+\.\d+/g, (n) => String(Math.round(Number(n) * 100) / 100));
    return `${name}="${rounded}"`;
  });
}

/**
 * Merges user colors over the defaults and escapes them for attributes.
 *
 * @param colors - Partial color theme from the options
 * @param base - Palette that supplies missing entries
 * @returns Complete, attribute-safe color theme
 */
function resolveColors(
  colors: Partial<ColorTheme> = {},
  base: ColorTheme = DEFAULT_COLORS
): ColorTheme {
  const merged: Record<string, string> = { ...base };
  // Lane titles follow a custom text color unless they get their own
  if (typeof colors.text === "string" && colors.headerText === undefined) {
    merged.headerText = colors.text;
  }
  for (const [key, value] of Object.entries(colors)) {
    if (key in DEFAULT_COLORS && typeof value === "string" && value.trim() !== "") {
      merged[key] = value;
    }
  }
  const escaped = Object.fromEntries(
    Object.entries(merged).map(([key, value]) => [key, escapeXml(value)])
  );
  return escaped as unknown as ColorTheme;
}

/**
 * The colors of a reader who has forced colors on (a contrast theme of
 * Windows; DD-073): the system's own, so the diagram is drawn in the two
 * colors the reader chose, with links in theirs. No shadows: they are a
 * third tone.
 */
const FORCED_COLORS: ColorTheme = {
  laneFill: "Canvas",
  laneAltFill: "Canvas",
  headerFill: "Canvas",
  headerText: "CanvasText",
  separator: "CanvasText",
  nodeFill: "Canvas",
  decisionFill: "Canvas",
  terminalFill: "CanvasText",
  terminalText: "Canvas",
  nodeStroke: "CanvasText",
  edgeStroke: "CanvasText",
  text: "CanvasText",
  labelFill: "Canvas",
  link: "LinkText",
  shadow: "none",
  spanTie: "GrayText",
};

/** The parts only some diagrams have, which get rules only when they are there */
interface StyledParts {
  /** Connector tags (DD-049) */
  readonly connectors: boolean;
  /** A legend (DD-048) */
  readonly legend: boolean;
  /** Phases (DD-075) */
  readonly phases: boolean;
  /** Groups of lanes (DD-076) */
  readonly groups: boolean;
  /** Notes on steps (DD-078) */
  readonly notes: boolean;
  /** A visible title (DD-081) */
  readonly title: boolean;
  /** The marks of a difference (DD-090) */
  readonly changes: boolean;
  /** Steps across lanes that are not neighbours (DD-124) */
  readonly spans: boolean;
}

/**
 * Builds the style with which a diagram follows its reader (theme "auto"):
 * the dark colors when the viewer prefers a dark color scheme, and the
 * system's colors when the viewer has forced colors on (DD-073). CSS rules
 * override the presentation attributes, which carry the light colors.
 * Every rule is scoped to the diagram's ID so the style cannot affect
 * anything else on the page.
 *
 * @param id - ID of the diagram's root element (letters, digits, "-", "_" only)
 * @param dark - Dark colors (already escaped)
 * @param has - The optional parts the diagram has
 * @returns A `<style>` element
 */
function readerStyle(id: string, dark: ColorTheme, has: StyledParts): string {
  return `  <style>
    @media (prefers-color-scheme: dark) {
      ${colorRules(id, dark, has).join("\n      ")}
    }
    @media (forced-colors: active) {
      ${colorRules(id, FORCED_COLORS, has).join("\n      ")}
    }
  </style>`;
}

/**
 * The rules that give a diagram a set of colors: one for every element
 * that is drawn with a color, or it would keep the light one.
 *
 * @param id - ID of the diagram's root element
 * @param c - Colors (already escaped)
 * @param has - The optional parts the diagram has
 * @returns CSS rules, scoped to the diagram
 */
function colorRules(id: string, c: ColorTheme, has: StyledParts): string[] {
  const s = `#${id}`;
  const rules = [
    `${s} .suiren-lane { fill: ${c.laneFill}; }`,
    `${s} .suiren-lane-alt { fill: ${c.laneAltFill}; }`,
    `${s} .suiren-lane-header { fill: ${c.headerFill}; }`,
    `${s} .suiren-lane-title { fill: ${c.headerText}; }`,
    `${s} .suiren-separator { stroke: ${c.separator}; }`,
    `${s} .suiren-node { fill: ${c.nodeFill}; stroke: ${c.nodeStroke}; }`,
    `${s} .suiren-decision { fill: ${c.decisionFill}; }`,
    `${s} .suiren-start, ${s} .suiren-end { fill: ${c.terminalFill}; }`,
    `${s} .suiren-node-shadow { fill: ${c.shadow}; }`,
    `${s} .suiren-lane-tab { fill: ${c.nodeStroke}; }`,
    `${s} .suiren-parallel { fill: ${c.nodeStroke}; }`,
    `${s} .suiren-node-detail { stroke: ${c.nodeStroke}; }`,
    `${s} .suiren-node-cap { fill: ${c.nodeFill}; }`,
    `${s} .suiren-node-label, ${s} .suiren-edge-label { fill: ${c.text}; }`,
    `${s} .suiren-link .suiren-node-label { fill: ${c.link}; }`,
    `${s} .suiren-terminal-label, ${s} .suiren-link .suiren-terminal-label { fill: ${c.terminalText}; }`,
    `${s} .suiren-terminal-ring { stroke: ${c.terminalText}; }`,
    `${s} .suiren-link-icon { fill: ${c.nodeFill}; stroke: ${c.nodeStroke}; }`,
    `${s} .suiren-edge { stroke: ${c.edgeStroke}; }`,
    `${s} .suiren-arrowhead { fill: ${c.edgeStroke}; }`,
    // The marks on the lines (DD-048): patches over crossings, dots at joints
    `${s} .suiren-junctions line { stroke: ${c.edgeStroke}; }`,
    `${s} .suiren-junctions circle { fill: ${c.edgeStroke}; }`,
    `${s} .suiren-edge-label-bg { fill: ${c.labelFill}; stroke: ${c.separator}; }`,
  ];
  if (has.connectors) {
    rules.push(`${s} .suiren-connector-tag { fill: ${c.labelFill}; stroke: ${c.edgeStroke}; }`, `${s} .suiren-connector-text { fill: ${c.text}; }`);
  }
  // The legend is under the lanes, outside them
  if (has.legend) rules.push(`${s} .suiren-legend-text { fill: ${c.text}; }`);
  // So is the title, above the lanes (DD-081)
  if (has.title) rules.push(`${s} .suiren-title-text { fill: ${c.text}; }`);
  // Both stand on the diagram's own fill
  if (has.title || has.legend) rules.push(`${s} .suiren-title-band, ${s} .suiren-legend-band { fill: ${c.laneFill}; }`);
  if (has.phases) {
    rules.push(
      `${s} .suiren-phase-header { fill: ${c.headerFill}; }`,
      `${s} .suiren-phase-title { fill: ${c.headerText}; }`,
      `${s} .suiren-phase-rule { fill: ${c.nodeStroke}; }`,
      `${s} .suiren-phase-line { stroke: ${c.separator}; }`
    );
  }
  if (has.notes) {
    rules.push(
      `${s} .suiren-node-note { fill: ${c.text}; }`,
      `${s} .suiren-note-rule { stroke: ${c.text}; }`,
      `${s} .suiren-node-note.suiren-terminal-note { fill: ${c.terminalText}; }`,
      `${s} .suiren-note-rule.suiren-terminal-note { stroke: ${c.terminalText}; }`
    );
  }
  if (has.groups) rules.push(`${s} .suiren-group-title { fill: ${c.headerText}; }`, `${s} .suiren-group-rule { fill: ${c.nodeStroke}; }`);
  if (has.spans) {
    rules.push(`${s} .suiren-span-tie { stroke: ${c.spanTie}; }`);
  }
  if (has.changes) {
    // The marks of a difference (DD-090): badges in the ink of outlines, removed steps hollow
    rules.push(
      `${s} .suiren-change circle { fill: ${c.nodeStroke}; }`,
      `${s} .suiren-change path { stroke: ${c.nodeFill}; }`,
      `${s} .suiren-node.suiren-removed { fill: ${c.nodeFill}; }`,
      `${s} .suiren-terminal-ring.suiren-removed { stroke: ${c.nodeStroke}; }`,
      `${s} .suiren-lane-tab.suiren-removed { fill: ${c.headerFill}; stroke: ${c.nodeStroke}; }`
    );
  }
  return rules;
}

/** Width of the invisible stroke that catches the pointer near an arrow */
const EDGE_HIT_WIDTH = 12;
/** Stroke width of highlighted arrows */
const HIGHLIGHT_STROKE_WIDTH = 3;
/** Opacity of arrows that are not highlighted while a node is highlighted */
const FADED_OPACITY = 0.2;

/** Opacity of steps outside a traced path */
const FADED_NODE_OPACITY = 0.35;

/**
 * Builds the style for hover and focus highlighting (DD-027, DD-031).
 * Emphasis uses line weight and fading only, never color, so it works with
 * every palette.
 *
 * - Pointing at a step thickens its own arrows and fades the others.
 * - Focusing a step (Tab, a click, or a tap) traces its whole path: every
 *   step before and after it, with the arrows between them; everything
 *   else fades. Elements list the steps whose path includes them in
 *   `data-path`, so each step needs only one pair of rules.
 *
 * @param id - ID of the diagram's root element
 * @param nodeCount - Number of nodes
 * @param connectors - Whether the diagram has connector tags (DD-049)
 * @param marks - Whether the diagram has marked steps (DD-080)
 * @returns A `<style>` element
 */
function interactionStyle(id: string, nodeCount: number, connectors: boolean, marks: boolean): string {
  const s = `#${id}`;
  const hovered = (key: string): string => `${s}:has([data-key="${key}"]:hover)`;
  const focused = (key: string): string => `${s}:has([data-key="${key}"]:focus-within)`;
  const anyHover = `${s}:has(.suiren-node-group:hover)`;
  const anyFocus = `${s}:has(.suiren-node-group:focus-within)`;
  const rules = [
    `${s} .suiren-node-group, ${s} .suiren-edge-group { cursor: pointer; }`,
    `${s} .suiren-node-group:focus { outline: none; }`,
    `${s} .suiren-node-group, ${s} .suiren-edge-group { transition: opacity 0.15s; }`,
    `${anyHover} .suiren-edge-group, ${anyFocus} .suiren-edge-group { opacity: ${FADED_OPACITY}; }`,
    `${anyFocus} .suiren-node-group { opacity: ${FADED_NODE_OPACITY}; }`,
    `${s} .suiren-node-group:is(:hover, :focus-within) { opacity: 1; }`,
    `${s} .suiren-node-group:is(:hover, :focus-within) .suiren-node { stroke-width: ${HIGHLIGHT_STROKE_WIDTH}; }`,
    // A marked step (DD-080) stays thicker than the others when it is highlighted
    ...(marks ? [`${s} .suiren-node-group:is(:hover, :focus-within) .suiren-node.suiren-marked { stroke-width: ${MARKED_HIGHLIGHT_STROKE_WIDTH}; }`] : []),
    `${s} .suiren-edge-group:hover { opacity: 1; }`,
    `${s} .suiren-edge-group:hover .suiren-edge { stroke-width: ${HIGHLIGHT_STROKE_WIDTH}; }`,
  ];
  if (connectors) {
    // Connector tags (DD-049) lead to the arrow's other end
    rules.push(
      `${s} .suiren-connector:focus { outline: none; }`,
      `${s} .suiren-connector:is(:hover, :focus) rect { stroke-width: ${HIGHLIGHT_STROKE_WIDTH}; }`
    );
  }
  for (let i = 0; i < nodeCount; i++) {
    const key = `n${i}`;
    const own = `:is([data-from="${key}"], [data-to="${key}"])`;
    rules.push(
      `${hovered(key)} ${own} { opacity: 1; }`,
      `${hovered(key)} ${own} .suiren-edge { stroke-width: ${HIGHLIGHT_STROKE_WIDTH}; }`,
      `${focused(key)} [data-path~="${key}"] { opacity: 1; }`,
      `${focused(key)} .suiren-edge-group[data-path~="${key}"] .suiren-edge { stroke-width: ${HIGHLIGHT_STROKE_WIDTH}; }`
    );
  }
  // Fading in and out is motion: not for a reader who asked for less of it (DD-073)
  rules.push(`@media (prefers-reduced-motion: reduce) { ${s} .suiren-node-group, ${s} .suiren-edge-group { transition: none; } }`);
  return `  <style>
    ${rules.join("\n    ")}
  </style>`;
}

/**
 * Finds, for every node and edge, the nodes whose path includes it. The
 * path of a node is everything that leads to it and everything that follows
 * from it; arrows that loop back to an earlier step are left out, so a
 * rework loop does not light up the whole diagram.
 *
 * @param nodes - Positioned nodes
 * @param edges - Positioned edges
 * @returns Node keys per node and per edge (in the given orders), and the
 *   number of steps before and after each node on its path
 */
function pathMembership(
  nodes: readonly PositionedNode[],
  edges: readonly PositionedEdge[]
): { nodePaths: string[][]; edgePaths: string[][]; traced: { before: number; after: number }[] } {
  const index = new Map(nodes.map((n, i) => [n.id, i]));
  const forward = nodes.map((): number[] => []);
  const backward = nodes.map((): number[] => []);
  for (const edge of edges) {
    if (edge.loop) continue;
    const from = index.get(edge.source)!;
    const to = index.get(edge.target)!;
    if (from === to) continue;
    forward[from].push(to);
    backward[to].push(from);
  }
  const reach = (start: number, next: number[][]): Set<number> => {
    const seen = new Set<number>();
    const stack = [...next[start]];
    while (stack.length > 0) {
      const k = stack.pop()!;
      if (seen.has(k)) continue;
      seen.add(k);
      stack.push(...next[k]);
    }
    return seen;
  };
  const nodePaths = nodes.map((): string[] => []);
  const edgePaths = edges.map((): string[] => []);
  const traced: { before: number; after: number }[] = [];
  nodes.forEach((_, x) => {
    const key = `n${x}`;
    const before = reach(x, backward);
    const after = reach(x, forward);
    traced.push({ before: before.size, after: after.size });
    nodes.forEach((__, k) => {
      if (k === x || before.has(k) || after.has(k)) nodePaths[k].push(key);
    });
    edges.forEach((edge, e) => {
      if (edge.loop) return;
      const u = index.get(edge.source)!;
      const v = index.get(edge.target)!;
      const upstream = before.has(u) && (v === x || before.has(v));
      const downstream = (u === x || after.has(u)) && after.has(v);
      if (upstream || downstream) edgePaths[e].push(key);
    });
  });
  return { nodePaths, edgePaths, traced };
}

/**
 * Renders SVG defs: the arrowhead markers. Heads at the start of a line
 * (both directions) and heads of thick lines (DD-048) are defined only when
 * some arrow (or the legend) uses them.
 *
 * @param ctx - Rendering context
 * @param used - Line kinds in use: "start", "thick", "thick-start"
 */
function renderDefs(ctx: Context, used: ReadonlySet<string>): string {
  const fill = ctx.colors.edgeStroke;
  const marker = (suffix: string, w: number, h: number, refX: number, d: string): string =>
    `    <marker id="${ctx.markerId}${suffix}" markerUnits="userSpaceOnUse" markerWidth="${w}" markerHeight="${h}" refX="${refX}" refY="${h / 2}" orient="auto">
      <path class="suiren-arrowhead" d="${d}" fill="${fill}" />
    </marker>`;
  const markers = [marker("", 10, 8, 10, "M 0 0 L 10 4 L 0 8 z")];
  if (used.has("start")) markers.push(marker("-start", 10, 8, 0, "M 10 0 L 0 4 L 10 8 z"));
  // A thick line ends THICK_TRIM before the tip, under the head
  if (used.has("thick")) markers.push(marker("-thick", 13, 10, 13 - THICK_TRIM, "M 0 0 L 13 5 L 0 10 z"));
  if (used.has("thick-start")) markers.push(marker("-thick-start", 13, 10, THICK_TRIM, "M 13 0 L 0 5 L 13 10 z"));
  return `  <defs>\n${markers.join("\n")}\n  </defs>`;
}

/**
 * Lays out the legend (DD-048) under the drawing: one entry per kind of
 * arrow, a short sample line and its meaning, in rows as wide as the drawing.
 *
 * @returns Its SVG, its background (drawn before the lanes) and the height it adds to the drawing
 */
function legendLayout(layoutResult: LayoutResult, ctx: Context): { svg: string; band: string; height: number } {
  const entries = layoutResult.legend ?? [];
  // The marks of a difference that occur (DD-090), after the kinds of arrows
  const changes = CHANGES.filter((change) => [...layoutResult.lanes, ...layoutResult.nodes, ...layoutResult.edges].some((part) => part.change === change));
  if (entries.length === 0 && changes.length === 0) return { svg: "", band: "", height: 0 };
  const left = layoutResult.offsetX + LEGEND_MARGIN;
  const right = layoutResult.width - LEGEND_MARGIN;
  const top = layoutResult.height + LEGEND_MARGIN;
  const items: string[] = [];
  let x = left;
  let row = 0;
  /** The middle of the row of an entry as wide as given, which moves to the next row when this one is full */
  const place = (itemWidth: number): number => {
    if (x > left && x + itemWidth > right) {
      x = left;
      row++;
    }
    return top + row * LEGEND_ROW + LEGEND_ROW / 2;
  };
  const text = (at: number, y: number, words: string): string =>
    `    <text class="suiren-legend-text" x="${at}" y="${y + ctx.labelFontSize / 3}" ${ctx.fontAttrs} font-size="${ctx.labelFontSize}" fill="${ctx.colors.text}">${escapeXml(words)}</text>`;
  for (const entry of entries) {
    const textWidth = Math.ceil(getTextEm(entry.text) * ctx.labelFontSize);
    const itemWidth = LEGEND_SAMPLE + 8 + textWidth;
    const y = place(itemWidth);
    const style = lineStyle(entry.line, false);
    const suffix = entry.line === "thick" ? "-thick" : "";
    const markers =
      (entry.heads === "none" ? "" : ` marker-end="url(#${ctx.markerId}${suffix})"`) +
      (entry.heads === "both" ? ` marker-start="url(#${ctx.markerId}${suffix}-start)"` : "");
    let from: Point = { x, y };
    let to: Point = { x: x + LEGEND_SAMPLE, y };
    if (entry.line === "thick" && entry.heads !== "none") to = { x: to.x - THICK_TRIM, y };
    if (entry.line === "thick" && entry.heads === "both") from = { x: from.x + THICK_TRIM, y };
    items.push(
      `    <path class="suiren-edge${style.cls}" d="M ${from.x} ${y} L ${to.x} ${y}" fill="none" stroke="${ctx.colors.edgeStroke}" stroke-width="${style.width}"${style.attrs}${markers} />`,
      text(x + LEGEND_SAMPLE + 8, y, entry.text)
    );
    x += itemWidth + LEGEND_SPACING;
  }
  for (const change of changes) {
    const words = changeWord(change, ctx.locale);
    const itemWidth = 2 * BADGE_RADIUS + 8 + Math.ceil(getTextEm(words) * ctx.labelFontSize);
    const y = place(itemWidth);
    items.push(renderBadge(change, { x: x + BADGE_RADIUS, y }, ctx).replace(/^/gm, "  "), text(x + 2 * BADGE_RADIUS + 8, y, words));
    x += itemWidth + LEGEND_SPACING;
  }
  const height = LEGEND_MARGIN + (row + 1) * LEGEND_ROW + LEGEND_MARGIN / 2;
  // On the diagram's own fill, not on the page, whatever colour the page has (DD-081)
  const band = pageBand("legend", { x: layoutResult.offsetX, y: layoutResult.height - BAND_REACH, width: layoutResult.width - layoutResult.offsetX, height: height + BAND_REACH }, ctx);
  return { svg: `  <g class="suiren-legend">\n${items.join("\n")}\n  </g>`, band: band.slice(2), height };
}

/**
 * Renders the visible title (DD-081) in its band above the drawing: bold,
 * from the left edge of the drawing, in the color of text. Hidden from
 * assistive technology, since the diagram's `<title>` says the same.
 *
 * @returns SVG, or "" for a diagram without a title
 */
function renderTitle(layoutResult: LayoutResult, ctx: Context, reach = BAND_REACH): string {
  const title = layoutResult.title;
  if (!title) return "";
  const x = layoutResult.offsetX + title.padding;
  // The baseline of a line in the middle of its line's height
  const first = (layoutResult.offsetY ?? 0) + title.padding + title.lineHeight / 2 + title.fontSize * 0.35;
  const attrs = `${ctx.fontAttrs} font-size="${title.fontSize}" font-weight="bold" fill="${ctx.colors.text}"`;
  const content =
    title.lines.length < 2
      ? `x="${x}" y="${first}" ${attrs}>${escapeXml(title.text)}`
      : `${attrs}>${title.lines.map((line, k) => `<tspan x="${x}" y="${first + k * title.lineHeight}">${escapeXml(line)}</tspan>`).join("")}`;
  const band = pageBand("title", { x: layoutResult.offsetX, y: layoutResult.offsetY ?? 0, width: layoutResult.width - layoutResult.offsetX, height: title.size + reach }, ctx);
  return `  <g class="suiren-title" aria-hidden="true">
${band}
    <text class="suiren-title-text" ${content}</text>
  </g>`;
}

/**
 * The background of the title band or the legend strip (DD-081): they stand
 * outside the lanes, so without it a page of the other colour shows through.
 * It reaches {@link BAND_REACH} under the lanes, which cover that part, so no
 * edge is shared where a scaled picture would let the page through
 */
function pageBand(kind: "title" | "legend", r: Rect, ctx: Context): string {
  return `    <rect class="suiren-${kind}-band" x="${r.x}" y="${r.y}" width="${r.width}" height="${r.height}" fill="${ctx.colors.laneFill}" />`;
}

/** How far the title band and the legend strip reach under the lanes (DD-081) */
const BAND_REACH = 2;

/** Marker kinds an arrow needs (see {@link renderDefs}). */
function markersOf(line: LineStyle, heads: ArrowHeads, fromHead = false): string[] {
  if (heads === "none") return [];
  const end = line === "thick" ? "thick" : "";
  const start = line === "thick" ? "thick-start" : "start";
  // A line drawn from its head (see dashedFromHead) has the head at its start
  return heads === "both" ? [end, start] : [fromHead ? start : end];
}

/**
 * The dashed and dotted arrows that are drawn from their head back to
 * their start: those that join other arrows of their look on the way into
 * their step. From the joint on their lines lie over each other, and
 * dashes that each line counts from its own start fill each other's gaps
 * there, so that the shared stretch reads as a solid line (several returns
 * into one step, as an approval has them). Counted from the head, the
 * dashes of all of them fall on the same places.
 *
 * @param edges - The arrows that are drawn as lines
 * @returns The arrows to draw from their head
 */
function dashedFromHead(edges: readonly PositionedEdge[]): Set<PositionedEdge> {
  const groups = new Map<string, PositionedEdge[]>();
  for (const e of edges) {
    if (lineStyle(e.line ?? "solid", e.loop, e.heads ?? "end").attrs === "") continue;
    // Arrows that end in one point come in on one line, and are of one kind (DD-048)
    const key = `${e.to.x} ${e.to.y}`;
    groups.set(key, [...(groups.get(key) ?? []), e]);
  }
  return new Set([...groups.values()].filter((group) => group.length > 1).flat());
}

/**
 * Stroke attributes and classes of an arrow's line (DD-048): solid (dashed
 * when a plain arrow loops back, DD-014), dotted, or thick; loops written
 * with another kind, or with heads at both ends or none, keep their look.
 */
function lineStyle(line: LineStyle, loop: boolean, heads: ArrowHeads = "end"): { cls: string; attrs: string; width: number } {
  if (line === "dotted") return { cls: " suiren-edge-dotted", attrs: ` stroke-dasharray="${DOTTED_DASH}" stroke-linecap="round"`, width: EDGE_STROKE_WIDTH };
  if (line === "thick") return { cls: " suiren-edge-thick", attrs: "", width: THICK_STROKE_WIDTH };
  // Only a plain arrow (-->) that loops back is dashed; other kinds keep their look
  return loop && heads === "end" ? { cls: " suiren-edge-loop", attrs: ` stroke-dasharray="${LOOP_DASH}"`, width: EDGE_STROKE_WIDTH } : { cls: "", attrs: "", width: EDGE_STROKE_WIDTH };
}

/**
 * The style of an arrow's line in the drawing of a difference (DD-090): a
 * removed arrow is drawn at half the width (a dotted one keeps its width,
 * whose dots would vanish), with the class `suiren-edge-removed`.
 */
function changedStyle(style: { cls: string; attrs: string; width: number }, edge: PositionedEdge): { cls: string; attrs: string; width: number } {
  if (edge.change !== "removed") return style;
  return { ...style, cls: `${style.cls} suiren-edge-removed`, width: edge.line === "dotted" ? style.width : style.width * REMOVED_EDGE_RATIO };
}

/**
 * Where the badge of an added or a removed arrow sits (DD-090): on its
 * line, at the middle of a piece or a third of the way along it, the
 * longest piece first, clear of steps, labels, and other arrows' lines
 * where it can be, else in the middle of the longest piece; on a connector
 * (DD-049), on the stub out of its source.
 */
function edgeBadgeCenter(edge: PositionedEdge, ctx: Context): Point {
  const r = BADGE_RADIUS;
  const all = [edge.from, ...edge.waypoints, edge.to];
  const points = edge.connector ? [all[0], toward(all[0], all[1], Math.min(CONNECTOR_STUB, length(all[0], all[1])))] : all;
  const pieces = points.slice(1).map((b, i) => ({ a: points[i], b, length: length(points[i], b) })).sort((p, q) => q.length - p.length);
  const candidates = pieces.flatMap((p) => [0.5, 0.3, 0.7].map((t) => toward(p.a, p.b, p.length * t)));
  const room = ctx.badges;
  const clear = (p: Point): boolean => room.boxes.every((b) => p.x + r <= b.x || p.x - r >= b.x + b.width || p.y + r <= b.y || p.y - r >= b.y + b.height);
  const offLines = (p: Point): boolean => room.pieces.every((piece) => piece.edge === edge || distanceToPiece(p, piece.a, piece.b) > r + 1);
  // Where no place is free of all of them, the middle of the longest piece
  return candidates.find((p) => clear(p) && offLines(p)) ?? candidates[0];
}

/** The length of an axis-parallel piece of a line */
function length(a: Point, b: Point): number {
  return Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
}

/** The point `d` along an axis-parallel piece from `a` toward `b` */
function toward(a: Point, b: Point, d: number): Point {
  const len = length(a, b) || 1;
  return { x: a.x + ((b.x - a.x) / len) * d, y: a.y + ((b.y - a.y) / len) * d };
}

/** The distance of a point from an axis-parallel piece of a line */
function distanceToPiece(p: Point, a: Point, b: Point): number {
  const dx = Math.max(Math.min(a.x, b.x) - p.x, 0, p.x - Math.max(a.x, b.x));
  const dy = Math.max(Math.min(a.y, b.y) - p.y, 0, p.y - Math.max(a.y, b.y));
  return Math.hypot(dx, dy);
}

/** Moves a line's end back by `d` along its last piece (so a thick line ends under its head). */
function trimEnd(points: readonly Point[], d: number): Point[] {
  const result = [...points];
  const n = result.length;
  const a = result[n - 2];
  const b = result[n - 1];
  const len = Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
  const t = Math.min(d, len / 2) / (len || 1);
  result[n - 1] = { x: b.x - (b.x - a.x) * t, y: b.y - (b.y - a.y) * t };
  return result;
}

/**
 * Renders a lane background and header.
 *
 * @param lane - Positioned lane data
 * @param height - Total diagram height
 * @param index - Lane index for alternating colors
 * @param ctx - Rendering context
 */
function renderLane(lane: PositionedLane, height: number, index: number, ctx: Context): string {
  if (ctx.horizontal) return renderRowLane(lane, index, ctx);
  const bgColor = index % 2 === 0 ? ctx.colors.laneFill : ctx.colors.laneAltFill;
  const textX = lane.x + lane.width / 2;
  // The title sits on its rule, like a column heading
  const textY = ctx.headerHeight - LANE_TAB_HEIGHT - ctx.fontSize * 0.7;

  // A thick rule under each lane title, with a gap between lanes
  const tabInset = Math.min(LANE_TAB_INSET, lane.width / 4);
  return `  <!-- Lane: ${commentText(lane.displayName)} -->
  <rect class="suiren-lane${index % 2 === 0 ? "" : " suiren-lane-alt"}" x="${lane.x}" y="0" width="${lane.width}" height="${height}" fill="${bgColor}" />
  <rect class="suiren-lane-header" x="${lane.x}" y="0" width="${lane.width}" height="${ctx.headerHeight}" fill="${ctx.colors.headerFill}" />
  <rect class="suiren-lane-tab${laneRemoved(lane)}" x="${lane.x + tabInset}" y="${ctx.headerHeight - LANE_TAB_HEIGHT}" width="${lane.width - 2 * tabInset}" height="${LANE_TAB_HEIGHT}" ${tabPaint(lane, ctx)} />
${index === 0 ? "" : `  <line class="suiren-separator" x1="${lane.x}" y1="${ctx.headerHeight}" x2="${lane.x}" y2="${height}" stroke="${ctx.colors.separator}" stroke-width="1"${separatorDash(lane.x, ctx)} />\n`}  <text class="suiren-lane-title" ${titleContent(lane, textX, textY, ctx)}</text>${laneBadge(lane, { x: textX, y: ctx.headerHeight }, ctx)}`;
}

/** The class of a removed lane's rule (DD-090), with its leading space; empty for the others */
function laneRemoved(lane: PositionedLane): string {
  return lane.change === "removed" ? " suiren-removed" : "";
}

/** The paint of the rule under a lane's name: solid, or hollow and dashed like a removed step's outline (DD-090) */
function tabPaint(lane: PositionedLane, ctx: Context): string {
  return lane.change === "removed"
    ? `fill="${ctx.colors.headerFill}" stroke="${ctx.colors.nodeStroke}" stroke-width="1" stroke-dasharray="${REMOVED_DASH}"`
    : `fill="${ctx.colors.nodeStroke}"`;
}

/**
 * The badge of a lane of a difference (DD-090), with its line break; empty
 * for a lane without a change. It sits on the lower edge of the rule under
 * the lane's name, below the name (beside it, with horizontal lanes).
 */
function laneBadge(lane: PositionedLane, at: Point, ctx: Context): string {
  return lane.change ? `\n${renderBadge(lane.change, at, ctx)}` : "";
}

/**
 * The dashes of the line between two lanes: none where a group of lanes
 * begins or ends (DD-076), so that the line reads as the group's edge.
 */
function separatorDash(at: number, ctx: Context): string {
  return ctx.groupEdges.has(at) ? "" : ` stroke-dasharray="${SEPARATOR_DASH}"`;
}

/**
 * Renders a horizontal lane (DD-043): a row with its title in the header
 * column at the left, a thick rule beside the title, and a dashed line
 * between rows.
 *
 * @param lane - Positioned lane data (with y and height)
 * @param index - Position of the lane
 * @param ctx - Rendering context
 */
function renderRowLane(lane: PositionedLane, index: number, ctx: Context): string {
  const bgColor = index % 2 === 0 ? ctx.colors.laneFill : ctx.colors.laneAltFill;
  const y = lane.y ?? 0;
  const height = lane.height ?? 0;
  const right = lane.x + lane.width;
  const header = ctx.headerHeight;
  const tabInset = Math.min(LANE_TAB_INSET, height / 4);
  const lines = lane.titleLines?.length ?? 1;
  // In the middle of the lanes' part of the column, beside the names of the groups if there are any
  const textX = ctx.groupHeader + (header - ctx.groupHeader - LANE_TAB_HEIGHT) / 2;
  // The last line's baseline, so that the lines sit in the middle of the row
  const textY = y + height / 2 + ((lines - 1) * ctx.lineHeight) / 2 + ctx.fontSize * 0.35;
  return `  <!-- Lane: ${commentText(lane.displayName)} -->
  <rect class="suiren-lane${index % 2 === 0 ? "" : " suiren-lane-alt"}" x="${lane.x}" y="${y}" width="${lane.width}" height="${height}" fill="${bgColor}" />
  <rect class="suiren-lane-header" x="0" y="${y}" width="${header}" height="${height}" fill="${ctx.colors.headerFill}" />
  <rect class="suiren-lane-tab${laneRemoved(lane)}" x="${header - LANE_TAB_HEIGHT}" y="${y + tabInset}" width="${LANE_TAB_HEIGHT}" height="${height - 2 * tabInset}" ${tabPaint(lane, ctx)} />
${index === 0 ? "" : `  <line class="suiren-separator" x1="${header}" y1="${y}" x2="${right}" y2="${y}" stroke="${ctx.colors.separator}" stroke-width="1"${separatorDash(y, ctx)} />
`}  <text class="suiren-lane-title" ${titleContent(lane, textX, textY, ctx)}</text>${laneBadge(lane, { x: header, y: y + height / 2 }, ctx)}`;
}

/**
 * Renders the names of the groups of lanes (DD-076) in their part of the
 * header band: above the names of their lanes, or at the left of them with
 * horizontal lanes, each with a thick rule as long as the group, like the
 * rule of a lane's name one step further out.
 *
 * @param layoutResult - Positioned diagram
 * @param ctx - Rendering context
 * @returns SVG, or "" for a diagram without groups
 */
function renderLaneGroups(layoutResult: LayoutResult, ctx: Context): string {
  const groups = layoutResult.laneGroups ?? [];
  if (groups.length === 0) return "";
  const band = ctx.groupHeader;
  const h = ctx.horizontal;
  const parts = [`  <g class="suiren-groups">`];
  for (const group of groups) {
    const lines = group.titleLines ?? [group.name];
    // A group is as wide as a lane at least, so its rule has the insets of a lane's in full
    const [along, length] = [group.start + LANE_TAB_INSET, group.size - 2 * LANE_TAB_INSET];
    parts.push(`    <!-- Group: ${commentText(group.name)} -->`);
    parts.push(
      h
        ? `    <rect class="suiren-group-rule" x="${band - LANE_TAB_HEIGHT}" y="${along}" width="${LANE_TAB_HEIGHT}" height="${length}" fill="${ctx.colors.nodeStroke}" />`
        : `    <rect class="suiren-group-rule" x="${along}" y="${band - LANE_TAB_HEIGHT}" width="${length}" height="${LANE_TAB_HEIGHT}" fill="${ctx.colors.nodeStroke}" />`
    );
    // Like a lane's name: on its rule above the lanes, in the middle of its rows beside them
    const x = h ? (band - LANE_TAB_HEIGHT) / 2 : group.start + group.size / 2;
    const last = h ? group.start + group.size / 2 + ((lines.length - 1) * ctx.lineHeight) / 2 + ctx.fontSize * 0.35 : band - LANE_TAB_HEIGHT - ctx.fontSize * 0.7;
    const first = last - (lines.length - 1) * ctx.lineHeight;
    const attrs = `${ctx.fontAttrs} font-size="${ctx.fontSize}" font-weight="bold" fill="${ctx.colors.headerText}" text-anchor="middle"`;
    const content =
      lines.length < 2
        ? `x="${x}" y="${first}" ${attrs}>${escapeXml(group.name)}`
        : `${attrs}><title>${escapeXml(group.name)}</title>${lines.map((line, k) => `<tspan x="${x}" y="${first + k * ctx.lineHeight}">${escapeXml(line)}</tspan>`).join("")}`;
    parts.push(`    <text class="suiren-group-title" ${content}</text>`);
  }
  parts.push("  </g>");
  return parts.join("\n");
}

/**
 * Renders the phases (DD-075): the band of their titles (a column at the
 * left for vertical lanes, a strip at the top for horizontal ones), a line
 * across the lanes where a phase begins, and each title at the beginning of
 * its band, beside a thick rule as long as the band. They look like the
 * lane names of the other orientation, since phases are to the flow what
 * lanes are across it.
 *
 * @param layoutResult - Positioned diagram
 * @param ctx - Rendering context
 * @param bandOnly - Only the band's background (the header part shows no more of it)
 * @returns SVG, or "" for a diagram without phases
 */
function renderPhases(layoutResult: LayoutResult, ctx: Context, bandOnly: boolean): string {
  const phases = layoutResult.phases ?? [];
  const band = layoutResult.phaseHeaderSize ?? 0;
  if (phases.length === 0) return "";
  const { width, height, offsetX } = layoutResult;
  // The band of the title stands above the phases' (DD-081)
  const offsetY = (layoutResult.offsetY ?? 0) + (layoutResult.title?.size ?? 0);
  const h = ctx.horizontal;
  // Along the flow and across it: x and y swap with horizontal lanes
  const rect = (cls: string, along: number, across: number, length: number, thickness: number, fill: string): string =>
    `<rect class="${cls}" x="${h ? along : across}" y="${h ? across : along}" width="${h ? length : thickness}" height="${h ? thickness : length}" fill="${fill}" />`;
  // The band starts at the edge of the drawing, and its rule is on the side of the lanes
  const edge = h ? offsetY : offsetX;
  const parts = [`  <g class="suiren-phases">`, `    ${rect("suiren-phase-header", 0, edge, h ? width : height, band, ctx.colors.headerFill)}`];
  const inset = Math.round((PHASE_TITLE_INSET * ctx.fontSize) / 14);
  const far = h ? height : width;
  for (const phase of bandOnly ? [] : phases) {
    const lines = phase.titleLines ?? [phase.name];
    const ruleInset = Math.min(LANE_TAB_INSET, phase.size / 4);
    parts.push(`    <!-- Phase: ${commentText(phase.name)} -->`);
    // No line where the first phase begins right at the lane header
    if (phase.start > ctx.headerHeight) {
      const [x1, y1, x2, y2] = h ? [phase.start, edge, phase.start, far] : [edge, phase.start, far, phase.start];
      parts.push(`    <line class="suiren-phase-line" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${ctx.colors.separator}" stroke-width="1" />`);
    }
    parts.push(`    ${rect("suiren-phase-rule", phase.start + ruleInset, edge + band - LANE_TAB_HEIGHT, phase.size - 2 * ruleInset, LANE_TAB_HEIGHT, ctx.colors.nodeStroke)}`);
    // The baseline of a line of text in the middle of its line's height
    const baseline = ctx.lineHeight / 2 + ctx.fontSize * 0.35;
    const [x, first] = h
      ? // Above the band: from its beginning, the last line on the rule
        [phase.start + inset, edge + band - LANE_TAB_HEIGHT - inset - lines.length * ctx.lineHeight + baseline]
      : // Beside the band: in the middle of the column, from the band's beginning down
        [edge + (band - LANE_TAB_HEIGHT) / 2, phase.start + inset + baseline];
    const attrs = `${ctx.fontAttrs} font-size="${ctx.fontSize}" font-weight="bold" fill="${ctx.colors.headerText}" text-anchor="${h ? "start" : "middle"}"`;
    const content =
      lines.length < 2
        ? `x="${x}" y="${first}" ${attrs}>${escapeXml(phase.name)}`
        : `${attrs}><title>${escapeXml(phase.name)}</title>${lines.map((line, k) => `<tspan x="${x}" y="${first + k * ctx.lineHeight}">${escapeXml(line)}</tspan>`).join("")}`;
    parts.push(`    <text class="suiren-phase-title" ${content}</text>`);
  }
  parts.push("  </g>");
  return parts.join("\n");
}

/**
 * Builds the attributes and content of a lane title. A wrapped title keeps
 * its last line on the rule and stacks the others above it.
 */
function titleContent(lane: PositionedLane, x: number, y: number, ctx: Context): string {
  // A removed lane's name is struck through (DD-090)
  const struck = lane.change === "removed" ? ` text-decoration="line-through"` : "";
  const attrs = `${ctx.fontAttrs} font-size="${ctx.fontSize}" font-weight="bold" fill="${ctx.colors.headerText}"${struck} text-anchor="middle"`;
  const lines = lane.titleLines;
  if (!lines || lines.length < 2) return `x="${x}" y="${y}" ${attrs}>${escapeXml(lane.displayName)}`;
  const first = y - (lines.length - 1) * ctx.lineHeight;
  const spans = lines
    .map((line, k) => `<tspan x="${x}" y="${first + k * ctx.lineHeight}">${escapeXml(line)}</tspan>`)
    .join("");
  return `${attrs}><title>${escapeXml(lane.displayName)}</title>${spans}`;
}

/**
 * The content of one line of a node's name: escaped text, and before the
 * first line of a numbered step its number in bold (DD-079).
 */
function nameLine(node: PositionedNode, line: string, first: boolean): string {
  const number = first && node.number !== undefined ? `<tspan font-weight="bold">${node.number}.</tspan> ` : "";
  return `${number}${escapeXml(line)}`;
}

/**
 * Renders the text of a node: its name (bold when marked, DD-080; with its
 * number, DD-079) and, below a hairline, its note in the size of arrow
 * labels (DD-078). Name and note are centered as one block around the
 * node's middle, moved by `dy`.
 */
function renderNodeText(node: PositionedNode, ctx: Context, dy = 0): string {
  const notes = node.noteLines ?? [];
  // The note's sizes, derived from the font sizes as the layout derives them:
  // a gap above and below the hairline and between two paragraphs
  const noteLineHeight = Math.round(ctx.labelFontSize * NOTE_LINE_HEIGHT_RATIO);
  const gap = Math.round(NOTE_GAP * (ctx.fontSize / 14));
  const noteBlock = notes.length === 0 ? 0 : (notes.length + 1) * gap + notes.flat().length * noteLineHeight;
  const textY = node.y + dy - noteBlock / 2 + ctx.fontSize / 3;
  const linked = node.link !== undefined;
  // A removed step is hollow, so its text is in the ink of other steps, and struck through (DD-090)
  const removed = node.change === "removed";
  const terminal = (node.type === "start" || node.type === "end") && !removed;
  const fill = terminal ? ctx.colors.terminalText : linked ? ctx.colors.link : ctx.colors.text;
  const cls = terminal ? "suiren-node-label suiren-terminal-label" : "suiren-node-label";
  const decorations = [...(linked ? ["underline"] : []), ...(removed ? ["line-through"] : [])];
  const decoration = decorations.length > 0 ? ` text-decoration="${decorations.join(" ")}"` : "";
  const weight = node.marked ? ` font-weight="bold"` : "";
  const attrs = `${ctx.fontAttrs} font-size="${ctx.fontSize}"${weight} fill="${fill}"${decoration} text-anchor="middle"`;
  const lines = node.lines && node.lines.length >= 2 ? node.lines : [node.label];
  let name: string;
  if (lines.length < 2) {
    name = `  <text class="${cls}" x="${node.x}" y="${textY}" ${attrs}>${nameLine(node, node.label, true)}</text>`;
  } else {
    // Wrapped label (DD-034): lines centered as a block around the node's middle
    const first = textY - ((lines.length - 1) * ctx.lineHeight) / 2;
    const spans = lines
      .map((line, k) => `<tspan x="${node.x}" y="${first + k * ctx.lineHeight}">${nameLine(node, line, k === 0)}</tspan>`)
      .join("");
    name = `  <text class="${cls}" ${attrs}><title>${escapeXml(node.label)}</title>${spans}</text>`;
  }
  if (notes.length === 0) return name;
  // The note (DD-078): a hairline as wide as the text, then the lines
  const ruleY = node.y + dy - noteBlock / 2 + (lines.length * ctx.lineHeight) / 2 + gap;
  const half = (node.textWidth ?? 0) / 2;
  const ink = terminal ? ctx.colors.terminalText : ctx.colors.text;
  const rule = `  <line class="suiren-note-rule${terminal ? " suiren-terminal-note" : ""}" x1="${node.x - half}" y1="${ruleY}" x2="${node.x + half}" y2="${ruleY}" stroke="${ink}" stroke-width="${NOTE_RULE_WIDTH}" />`;
  let y = ruleY;
  const spans = notes
    .flatMap((paragraph) => {
      y += gap;
      return paragraph.map((line) => {
        y += noteLineHeight;
        return `<tspan x="${node.x}" y="${y - noteLineHeight / 2 + ctx.labelFontSize / 3}">${escapeXml(line)}</tspan>`;
      });
    })
    .join("");
  const note = `  <text class="suiren-node-note${terminal ? " suiren-terminal-note" : ""}" ${ctx.fontAttrs} font-size="${ctx.labelFontSize}" fill="${ink}"${removed ? ` text-decoration="line-through"` : ""} text-anchor="middle">${spans}</text>`;
  return `${name}
${rule}
${note}`;
}

/** The classes of a step's outline, each with its leading space: marked (DD-080), removed (DD-090); empty for the others */
function marked(node: PositionedNode): string {
  return (node.marked ? " suiren-marked" : "") + (node.change === "removed" ? " suiren-removed" : "");
}

/** The width of a step's outline: thicker when the step is marked (DD-080); dashed when it was removed (DD-090) */
function outline(node: PositionedNode): string {
  return `stroke-width="${node.marked ? MARKED_STROKE_WIDTH : NODE_STROKE_WIDTH}"${node.change === "removed" ? ` stroke-dasharray="${REMOVED_DASH}"` : ""}`;
}

/**
 * Renders the hard shadow of a shape: the same geometry, offset down and to
 * the right and filled flat. Returns an empty string when shadows are off.
 *
 * @param tag - SVG element name of the shape
 * @param geometry - Geometry attributes of the shape
 * @param ctx - Rendering context
 * @param node - The step: a removed one (DD-090) casts no shadow
 */
function renderShadow(tag: string, geometry: string, ctx: Context, node: PositionedNode): string {
  if (ctx.colors.shadow === "none" || node.change === "removed") return "";
  return `  <${tag} class="suiren-node-shadow" ${geometry} transform="translate(${SHADOW_OFFSET} ${SHADOW_OFFSET})" fill="${ctx.colors.shadow}" />\n`;
}

/**
 * Renders a normal node (rectangle).
 *
 * @param node - Positioned node data
 * @param ctx - Rendering context
 */
function renderNormalNode(node: PositionedNode, ctx: Context): string {
  const x = node.x - node.width / 2;
  const y = node.y - node.height / 2;
  const geometry = `x="${x}" y="${y}" width="${node.width}" height="${node.height}" rx="${NODE_CORNER_RADIUS}"`;

  return `  <!-- Node: ${commentText(node.label)} -->
${renderShadow("rect", geometry, ctx, node)}  <rect class="suiren-node${marked(node)}" ${geometry} fill="${ctx.colors.nodeFill}" stroke="${ctx.colors.nodeStroke}" ${outline(node)} />
${renderNodeText(node, ctx)}`;
}

/**
 * Renders a decision node (diamond/rhombus).
 *
 * @param node - Positioned node data
 * @param ctx - Rendering context
 */
function renderDecisionNode(node: PositionedNode, ctx: Context): string {
  // The layout already sizes decision nodes to the full diamond
  const hw = node.width / 2; // Half width
  const hh = node.height / 2; // Half height
  const points = [
    `${node.x},${node.y - hh}`, // Top
    `${node.x + hw},${node.y}`, // Right
    `${node.x},${node.y + hh}`, // Bottom
    `${node.x - hw},${node.y}`, // Left
  ].join(" ");

  return `  <!-- Decision: ${commentText(node.label)} -->
${renderShadow("polygon", `points="${points}"`, ctx, node)}  <polygon class="suiren-node suiren-decision${marked(node)}" points="${points}" fill="${ctx.colors.decisionFill}" stroke="${ctx.colors.nodeStroke}" ${outline(node)} stroke-linejoin="round" />
${renderNodeText(node, ctx)}`;
}

/**
 * Renders a start node (pill) or an end node (pill with a double outline).
 *
 * @param node - Positioned node data
 * @param ctx - Rendering context
 */
function renderTerminalNode(node: PositionedNode, ctx: Context): string {
  const x = node.x - node.width / 2;
  const y = node.y - node.height / 2;
  const r = node.height / 2;
  const stroke = `stroke="${ctx.colors.nodeStroke}" ${outline(node)}`;
  const geometry = `x="${x}" y="${y}" width="${node.width}" height="${node.height}" rx="${r}"`;
  // A removed one is hollow (DD-090), its ring in the ink of outlines and dashed like them
  const removed = node.change === "removed";
  const outer = `  <rect class="suiren-node suiren-${node.type}${marked(node)}" ${geometry} fill="${removed ? ctx.colors.nodeFill : ctx.colors.terminalFill}" ${stroke} />`;
  // The end node has a light ring inside its dark fill, like a target
  const inset = 3.5;
  const inner =
    node.type === "end"
      ? `\n  <rect class="suiren-terminal-ring${removed ? " suiren-removed" : ""}" x="${x + inset}" y="${y + inset}" width="${node.width - 2 * inset}" height="${node.height - 2 * inset}" rx="${r - inset}" fill="none" stroke="${removed ? ctx.colors.nodeStroke : ctx.colors.terminalText}" stroke-width="${NODE_STROKE_WIDTH}"${removed ? ` stroke-dasharray="${REMOVED_DASH}"` : ""} />`
      : "";
  return `  <!-- ${node.type === "end" ? "End" : "Start"}: ${commentText(node.label)} -->
${renderShadow("rect", geometry, ctx, node)}${outer}${inner}
${renderNodeText(node, ctx)}`;
}

/**
 * Renders a fork/join bar. Its name identifies it and is shown only as a
 * tooltip.
 *
 * @param node - Positioned node data
 * @param ctx - Rendering context
 */
function renderParallelNode(node: PositionedNode, ctx: Context): string {
  const x = node.x - node.width / 2;
  const y = node.y - node.height / 2;
  // A bar lies across the flow: wide with vertical lanes, tall with
  // horizontal ones (DD-043)
  const along = node.height > node.width;
  const first = along ? y : x;
  const last = along ? y + node.height : x + node.width;
  // Arrows of other steps pass through the bar (DD-036): the bar is split
  // into pieces with a gap where each one crosses, so the line shows through
  const pieces: { from: number; to: number }[] = [];
  let start = first;
  for (const cx of ctx.barCrossings.get(node.id) ?? []) {
    if (cx - CROSSING_GAP > start) pieces.push({ from: start, to: cx - CROSSING_GAP });
    start = Math.max(start, cx + CROSSING_GAP);
  }
  if (last > start) pieces.push({ from: start, to: last });
  const title = `<title>${escapeXml(node.label)}</title>`;
  // A removed bar is hollow, with a dashed outline (DD-090)
  const removed = node.change === "removed" ? " suiren-removed" : "";
  const paint = removed
    ? `fill="${ctx.colors.nodeFill}" stroke="${ctx.colors.nodeStroke}" ${outline(node)}`
    : `fill="${ctx.colors.nodeStroke}"`;
  const rects = pieces
    .map((p, k) => {
      const geometry = along
        ? `x="${x}" y="${p.from}" width="${node.width}" height="${p.to - p.from}"`
        : `x="${p.from}" y="${y}" width="${p.to - p.from}" height="${node.height}"`;
      return `  <rect class="suiren-node suiren-parallel${removed}" ${geometry} rx="2" ${paint}>${k === 0 ? title : ""}</rect>`;
    })
    .join("\n");
  return `  <!-- Parallel: ${commentText(node.label)} -->
${rects}`;
}

/**
 * Renders a subprocess (rectangle with double vertical sides).
 *
 * @param node - Positioned node data
 * @param ctx - Rendering context
 */
function renderSubprocessNode(node: PositionedNode, ctx: Context): string {
  const x = node.x - node.width / 2;
  const y = node.y - node.height / 2;
  const side = Math.min(8 * (ctx.fontSize / 14), node.width / 4);
  const stroke = `stroke="${ctx.colors.nodeStroke}" stroke-width="${NODE_STROKE_WIDTH}"`;
  const geometry = `x="${x}" y="${y}" width="${node.width}" height="${node.height}" rx="2"`;
  return `  <!-- Subprocess: ${commentText(node.label)} -->
${renderShadow("rect", geometry, ctx, node)}  <rect class="suiren-node suiren-subprocess${marked(node)}" ${geometry} fill="${ctx.colors.nodeFill}" stroke="${ctx.colors.nodeStroke}" ${outline(node)} />
  <line class="suiren-node-detail" x1="${x + side}" y1="${y}" x2="${x + side}" y2="${y + node.height}" ${stroke} />
  <line class="suiren-node-detail" x1="${x + node.width - side}" y1="${y}" x2="${x + node.width - side}" y2="${y + node.height}" ${stroke} />
${renderNodeText(node, ctx)}`;
}

/**
 * Renders a timer or a message (DD-048): a box with round corners and, at
 * its left, a clock or an envelope; the text moves right to make room.
 *
 * @param node - Positioned node data
 * @param ctx - Rendering context
 */
function renderEventNode(node: PositionedNode, ctx: Context): string {
  const scale = ctx.fontSize / 14;
  const x = node.x - node.width / 2;
  const y = node.y - node.height / 2;
  const stroke = `stroke="${ctx.colors.nodeStroke}" ${outline(node)}`;
  const geometry = `x="${x}" y="${y}" width="${node.width}" height="${node.height}" rx="${Math.round(10 * scale)}"`;
  const room = Math.round(24 * scale);
  const cx = x + room / 2 + 6 * scale;
  const cy = node.y;
  const detail = `fill="none" stroke="${ctx.colors.nodeStroke}" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"`;
  const icon =
    node.type === "timer"
      ? `  <circle class="suiren-node-detail" cx="${cx}" cy="${cy}" r="${7 * scale}" ${detail} />
  <path class="suiren-node-detail" d="M ${cx} ${cy - 4.5 * scale} L ${cx} ${cy} L ${cx + 3.5 * scale} ${cy + 2 * scale}" ${detail} />`
      : `  <rect class="suiren-node-detail" x="${cx - 7 * scale}" y="${cy - 5 * scale}" width="${14 * scale}" height="${10 * scale}" rx="1" ${detail} />
  <path class="suiren-node-detail" d="M ${cx - 7 * scale} ${cy - 5 * scale} L ${cx} ${cy + 1 * scale} L ${cx + 7 * scale} ${cy - 5 * scale}" ${detail} />`;
  const text = renderNodeText({ ...node, x: node.x + room / 2 }, ctx);
  return `  <!-- ${node.type === "timer" ? "Timer" : "Message"}: ${commentText(node.label)} -->
${renderShadow("rect", geometry, ctx, node)}  <rect class="suiren-node suiren-${node.type}${marked(node)}" ${geometry} fill="${ctx.colors.nodeFill}" ${stroke} />
${icon}
${text}`;
}

/**
 * Renders a data store (cylinder).
 *
 * @param node - Positioned node data
 * @param ctx - Rendering context
 */
function renderDatastoreNode(node: PositionedNode, ctx: Context): string {
  const x = node.x - node.width / 2;
  const y = node.y - node.height / 2;
  const w = node.width;
  const h = node.height;
  const rx = w / 2;
  const ry = Math.min(6 * (ctx.fontSize / 14), h / 4);
  const stroke = `stroke="${ctx.colors.nodeStroke}" stroke-width="${NODE_STROKE_WIDTH}"`;
  const body = `M ${x} ${y + ry} L ${x} ${y + h - ry} A ${rx} ${ry} 0 0 0 ${x + w} ${y + h - ry} L ${x + w} ${y + ry}`;
  const d = `${body} A ${rx} ${ry} 0 0 0 ${x} ${y + ry} Z`;
  return `  <!-- Data store: ${commentText(node.label)} -->
${renderShadow("path", `d="${d}"`, ctx, node)}  <path class="suiren-node suiren-datastore${marked(node)}" d="${d}" fill="${ctx.colors.nodeFill}" stroke="${ctx.colors.nodeStroke}" ${outline(node)} />
  <ellipse class="suiren-node-detail suiren-node-cap" cx="${node.x}" cy="${y + ry}" rx="${rx}" ry="${ry}" fill="${ctx.colors.nodeFill}" ${stroke} />
${renderNodeText(node, ctx, ry / 2)}`;
}

/**
 * Renders a document (rectangle with a wavy bottom edge).
 *
 * @param node - Positioned node data
 * @param ctx - Rendering context
 */
function renderDocumentNode(node: PositionedNode, ctx: Context): string {
  const x = node.x - node.width / 2;
  const y = node.y - node.height / 2;
  const w = node.width;
  const h = node.height;
  const a = Math.min(5 * (ctx.fontSize / 14), h / 6);
  const bottom = y + h - a;
  const d =
    `M ${x} ${y} L ${x + w} ${y} L ${x + w} ${bottom} ` +
    `C ${x + w * 0.75} ${bottom - 2 * a} ${x + w * 0.25} ${bottom + 2 * a} ${x} ${bottom} Z`;
  return `  <!-- Document: ${commentText(node.label)} -->
${renderShadow("path", `d="${d}"`, ctx, node)}  <path class="suiren-node suiren-document${marked(node)}" d="${d}" fill="${ctx.colors.nodeFill}" stroke="${ctx.colors.nodeStroke}" ${outline(node)} stroke-linejoin="round" />
${renderNodeText(node, ctx, -a / 2)}`;
}

/**
 * Renders a node; a node with a link is wrapped in an `<a>` element.
 *
 * @param node - Positioned node data
 * @param ctx - Rendering context
 */
function renderNode(node: PositionedNode, ctx: Context, describedBy?: string): string {
  // Every box of a tied step across lanes is whole, with its own badge and link sign (DD-124)
  const boxes = node.parts ? node.parts.map((p) => ({ ...node, x: p.x + p.width / 2, y: p.y + p.height / 2, width: p.width, height: p.height })) : [node];
  // The badge of a difference (DD-090) at the step's upper left
  const badges = node.change ? boxes.map((b) => `\n${renderBadge(node.change!, nodeBadgeCenter(b, ctx), ctx)}`).join("") : "";
  const shape = (node.parts ? renderSpanParts(node, node.parts, ctx) : renderShape(node, ctx)) + badges;
  if (node.link === undefined) return shape;
  // The whole shape is clickable; the tooltip shows where it leads
  const href = escapeXml(node.link);
  const described = describedBy ? ` aria-describedby="${describedBy}"` : "";
  return `  <a class="suiren-link" href="${href}"${described}>
  <title>${escapeXml(node.label)} → ${href}</title>
${shape}
${boxes.map((b) => renderLinkIcon(b, ctx)).join("\n")}
  </a>`;
}

/**
 * The tie of a step across lanes that are not neighbours (DD-124): two thin
 * lines from one box to the next, under the arrows, with a gap where an
 * arrow crosses them ({@link tiePieces}).
 *
 * @param node - The step
 * @param ctx - Rendering context
 * @param edges - Positioned edges, which the tie yields to
 */
function renderSpanTie(node: PositionedNode, ctx: Context, edges: readonly PositionedEdge[]): string {
  const across = node.parts![1].x > node.parts![0].x;
  const d = node.joins!.flatMap((j) => tiePieces(j, across, edges)).map(([a, b]) => `M ${a.x} ${a.y} L ${b.x} ${b.y}`);
  return `  <path class="suiren-span-tie" d="${d.join(" ")}" fill="none" stroke="${ctx.colors.spanTie}" stroke-width="1" />`;
}

/**
 * Renders the boxes of a step across lanes that are not neighbours (DD-124):
 * a whole box over each run of its lanes, with the name, the number and the
 * note, wrapped at its width.
 *
 * @param node - The step
 * @param parts - Its boxes
 * @param ctx - Rendering context
 */
function renderSpanParts(node: PositionedNode, parts: readonly SpanPart[], ctx: Context): string {
  return parts.map((p) => renderShape({ ...node, x: p.x + p.width / 2, y: p.y + p.height / 2, width: p.width, height: p.height, lines: p.lines ?? node.lines }, ctx)).join("\n");
}

/**
 * Where the badge of a step of a difference (DD-090) sits: on its outline
 * at the upper left, across from the badge of a link (upper right).
 */
function nodeBadgeCenter(node: PositionedNode, ctx: Context): Point {
  const hw = node.width / 2;
  const hh = node.height / 2;
  switch (node.type) {
    case "decision":
      // On the upper left side, nearer the top tip than the middle, where the text is
      return { x: node.x - 0.3 * hw, y: node.y - 0.7 * hh };
    case "start":
    case "end":
      // On the round end, 45 degrees up
      return { x: node.x - hw + hh - hh * Math.SQRT1_2, y: node.y - hh * Math.SQRT1_2 };
    case "parallel":
      // At the bar's first end
      return node.height > node.width ? { x: node.x, y: node.y - hh } : { x: node.x - hw, y: node.y };
    case "datastore":
      // Where the side meets the cap
      return { x: node.x - hw, y: node.y - hh + Math.min(6 * (ctx.fontSize / 14), node.height / 4) };
    default:
      return { x: node.x - hw, y: node.y - hh };
  }
}

/**
 * Renders the badge of a change (DD-090): a disc in the ink of outlines
 * with a sign cut out of it, "+" for added, "−" for removed, "~" for
 * changed. Weight and shape alone, so it reads in every theme, in print,
 * and under forced colors; it is not the thick outline of a mark (DD-080).
 *
 * @param change - The kind of change
 * @param at - The badge's center
 * @param ctx - Rendering context
 */
function renderBadge(change: Change, at: Point, ctx: Context): string {
  // Rounded here: the attributes of circles are not rounded with the geometry
  const cx = Math.round(at.x * 100) / 100;
  const cy = Math.round(at.y * 100) / 100;
  const a = BADGE_RADIUS / 2;
  const d =
    change === "added"
      ? `M ${cx - a} ${cy} L ${cx + a} ${cy} M ${cx} ${cy - a} L ${cx} ${cy + a}`
      : change === "removed"
        ? `M ${cx - a} ${cy} L ${cx + a} ${cy}`
        : `M ${cx - a} ${cy + a * 0.4} Q ${cx - a / 2} ${cy - a * 0.8} ${cx} ${cy} T ${cx + a} ${cy - a * 0.4}`;
  return `  <g class="suiren-change suiren-change-${change}" aria-hidden="true">
    <circle cx="${cx}" cy="${cy}" r="${BADGE_RADIUS}" fill="${ctx.colors.nodeStroke}" />
    <path d="${d}" fill="none" stroke="${ctx.colors.nodeFill}" stroke-width="${BADGE_SIGN_WIDTH}" stroke-linecap="round" />
  </g>`;
}

/**
 * Renders the badge that marks a linked node: a small circle with an arrow
 * pointing up and out, pinned to the node's upper right outline. It marks
 * links by shape, so they stay recognizable without color.
 *
 * @param node - Positioned node data
 * @param ctx - Rendering context
 */
function renderLinkIcon(node: PositionedNode, ctx: Context): string {
  const hw = node.width / 2;
  const hh = node.height / 2;
  let cx = node.x + hw;
  let cy = node.y - hh;
  if (node.type === "decision") {
    // Middle of the upper right side
    cx = node.x + hw / 2;
    cy = node.y - hh / 2;
  } else if (node.type === "start" || node.type === "end") {
    // On the round end, 45 degrees up
    cx = node.x + hw - hh + hh * Math.SQRT1_2;
    cy = node.y - hh * Math.SQRT1_2;
  }
  const r = LINK_ICON_RADIUS;
  const a = r * 0.45;
  const stroke = `stroke="${ctx.colors.nodeStroke}" stroke-width="1.25"`;
  return `  <circle class="suiren-link-icon" cx="${cx}" cy="${cy}" r="${r}" fill="${ctx.colors.nodeFill}" ${stroke} />
  <path class="suiren-node-detail" d="M ${cx - a} ${cy + a} L ${cx + a} ${cy - a} M ${cx - a * 0.2} ${cy - a} L ${cx + a} ${cy - a} L ${cx + a} ${cy + a * 0.2}" fill="none" ${stroke} stroke-linecap="round" stroke-linejoin="round" />`;
}

/**
 * Renders the shape and text of a node based on its type.
 *
 * @param node - Positioned node data
 * @param ctx - Rendering context
 */
function renderShape(node: PositionedNode, ctx: Context): string {
  switch (node.type) {
    case "decision":
      return renderDecisionNode(node, ctx);
    case "start":
    case "end":
      return renderTerminalNode(node, ctx);
    case "parallel":
      return renderParallelNode(node, ctx);
    case "subprocess":
      return renderSubprocessNode(node, ctx);
    case "datastore":
      return renderDatastoreNode(node, ctx);
    case "document":
      return renderDocumentNode(node, ctx);
    case "timer":
    case "message":
      return renderEventNode(node, ctx);
    default:
      return renderNormalNode(node, ctx);
  }
}

/** Dash pattern of edges that loop back to an earlier step */
const LOOP_DASH = "6 4";
/** Dash pattern of dotted lines (DD-048), drawn with round caps */
const DOTTED_DASH = "1 3.5";
/** Width of thick lines (DD-048) */
const THICK_STROKE_WIDTH = 3;
/** How far a thick line ends before its arrow tip, under the head */
const THICK_TRIM = 4;
/** Length of a connector's stubs (DD-049) */
const CONNECTOR_STUB = 18;
/** How far from the stub's end a tag is looked a place for first, when the usual places are taken (DD-049) */
const TAG_REACH = 120;
/** What such a place keeps clear of all else, as the places beside a stub do */
const TAG_MARGIN = 4;
/** Distance between the places tried */
const TAG_GRID = 6;
/** What a tag's link keeps clear of steps and other tags */
const TAG_LINK_MARGIN = 2;
/** Width and opacity of a tag's link: less than an arrow's, which it is not */
const TAG_LINK_WIDTH = 1;
const TAG_LINK_OPACITY = 0.6;
/** Legend (DD-048): margin around it, height of a row, length of a sample line, space between entries */
const LEGEND_MARGIN = 16;
const LEGEND_ROW = 24;
const LEGEND_SAMPLE = 40;
const LEGEND_SPACING = 24;
/** Radius of the dot where one arrow's line joins or leaves another one's (DD-048) */
const JUNCTION_RADIUS = 3;
/** Radius of rounded bends */
const CORNER_RADIUS = 6;
const EDGE_STROKE_WIDTH = 1.5;
const NODE_STROKE_WIDTH = 1.5;
/** Outline of a marked step (DD-080): two and a half times the usual */
const MARKED_STROKE_WIDTH = 2.5 * NODE_STROKE_WIDTH;
/** Outline of a marked step while it is pointed at or focused: thicker than the highlight of the others */
const MARKED_HIGHLIGHT_STROKE_WIDTH = 4.5;
/** Hairline between a step's name and its note (DD-078) */
const NOTE_RULE_WIDTH = 0.75;
/** Room above and below that hairline at font size 14, as the layout gives it (metrics.ts) */
const NOTE_GAP = 5;
/** Distance between the lines of a note, relative to its font size, as the layout gives it */
const NOTE_LINE_HEIGHT_RATIO = 1.3;
/** Corner radius of normal nodes */
const NODE_CORNER_RADIUS = 3;
/** Offset of the hard shadow below nodes */
const SHADOW_OFFSET = 3;
/** Height of the rule under each lane title */
const LANE_TAB_HEIGHT = 4;
/** Gap between a lane's title rule and the lane's sides */
const LANE_TAB_INSET = 8;

/** Free space between the edge of a phase's band and its title, at font size 14 (the layout makes room for it, DD-075) */
const PHASE_TITLE_INSET = 12;
/** Dash pattern of the lines between lanes */
const SEPARATOR_DASH = "2 4";
/** Radius of the badge that marks a linked node */
const LINK_ICON_RADIUS = 7;
/** Radius of the badge of a change (DD-090), and the width of its sign */
const BADGE_RADIUS = 7;
const BADGE_SIGN_WIDTH = 1.75;
/** Dashes of the outline of a removed step (DD-090) */
const REMOVED_DASH = "5 3";
/** Width of a removed arrow's line, relative to its kind's (DD-090) */
const REMOVED_EDGE_RATIO = 0.5;
/** The kinds of change in the order of the legend (DD-090) */
const CHANGES: readonly Change[] = ["added", "removed", "changed"];

/** A vertical segment of some edge, used to find crossings. */
interface VerticalSegment {
  readonly x: number;
  readonly top: number;
  readonly bottom: number;
}

/**
 * Finds where arrows cross fork/join bars they do not belong to (DD-036):
 * vertical segments that pass through a bar from above to below.
 *
 * @param nodes - Positioned nodes
 * @param edges - Positioned edges
 * @returns X positions of crossings per bar ID
 */
function barCrossings(
  nodes: readonly PositionedNode[],
  edges: readonly PositionedEdge[]
): Map<string, number[]> {
  const result = new Map<string, number[]>();
  const verticals = verticalSegments(edges);
  // Tall bars (horizontal lanes, DD-043) are crossed by horizontal lines:
  // the same check with x and y swapped
  const swap = (p: Point): Point => ({ x: p.y, y: p.x });
  const horizontals = verticalSegments(
    edges.map((e) => ({ ...e, from: swap(e.from), to: swap(e.to), waypoints: e.waypoints.map(swap) }))
  );
  for (const bar of nodes.filter((n) => n.type === "parallel")) {
    const tall = bar.height > bar.width;
    const across = tall ? bar.x : bar.y;
    const half = (tall ? bar.width : bar.height) / 2;
    const center = tall ? bar.y : bar.x;
    const reach = (tall ? bar.height : bar.width) / 2;
    const xs = new Set<number>();
    edges.forEach((edge, i) => {
      if (edge.source === bar.id || edge.target === bar.id) return;
      for (const v of (tall ? horizontals : verticals)[i]) {
        if (v.top < across - half && v.bottom > across + half && Math.abs(v.x - center) < reach) xs.add(v.x);
      }
    });
    if (xs.size > 0) result.set(bar.id, [...xs].sort((a, b) => a - b));
  }
  return result;
}

/**
 * Collects the vertical segments of all edges.
 *
 * @param edges - Positioned edges
 * @returns Vertical segments per edge, in edge order
 */
function verticalSegments(edges: readonly PositionedEdge[]): VerticalSegment[][] {
  return edges.map((edge) => {
    const points = [edge.from, ...edge.waypoints, edge.to];
    const result: VerticalSegment[] = [];
    for (let i = 1; i < points.length; i++) {
      const p = points[i - 1];
      const q = points[i];
      if (p.x === q.x && p.y !== q.y) {
        result.push({ x: p.x, top: Math.min(p.y, q.y), bottom: Math.max(p.y, q.y) });
      }
    }
    return result;
  });
}

/**
 * Builds an SVG path from connection points and waypoints.
 *
 * Bends are rounded. Where another line crosses and this line yields
 * (DD-018, DD-048), the line is interrupted by a small gap, so the other
 * line visibly passes over it and the crossing cannot be mistaken for a
 * junction.
 *
 * @param from - Start point
 * @param to - End point
 * @param waypoints - Intermediate points
 * @param gaps - Per segment, the centers of its gaps along the segment
 */
function buildPath(
  from: Point,
  to: Point,
  waypoints: readonly Point[],
  gaps: readonly (readonly number[])[] = []
): string {
  const points = [from, ...waypoints, to];
  const n = points.length;
  const length = (a: Point, b: Point): number => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  // Corner radius at each point (0 at both ends)
  const radius = points.map((p, i) =>
    i === 0 || i === n - 1
      ? 0
      : Math.min(CORNER_RADIUS, length(points[i - 1], p) / 2, length(p, points[i + 1]) / 2)
  );
  const toward = (a: Point, b: Point, d: number): Point => {
    const len = length(a, b) || 1;
    return { x: a.x + ((b.x - a.x) / len) * d, y: a.y + ((b.y - a.y) / len) * d };
  };

  const commands = [`M ${points[0].x} ${points[0].y}`];
  const g = CROSSING_GAP;
  for (let i = 1; i < n; i++) {
    const p = points[i - 1];
    const q = points[i];
    const start = toward(p, q, radius[i - 1]);
    const end = toward(q, p, radius[i]);
    const horizontal = p.y === q.y && p.x !== q.x;
    const vertical = p.x === q.x && p.y !== q.y;
    if ((horizontal || vertical) && (gaps[i - 1]?.length ?? 0) > 0) {
      const along = (pt: Point): number => (horizontal ? pt.x : pt.y);
      const at = (c: number): string => (horizontal ? `${c} ${p.y}` : `${p.x} ${c}`);
      const dir = Math.sign(along(q) - along(p));
      const lo = Math.min(along(start), along(end));
      const hi = Math.max(along(start), along(end));
      const crossings = gaps[i - 1].filter((c) => c - g > lo + 1 && c + g < hi - 1).sort((a, b) => (a - b) * dir);
      let last = Number.NaN;
      for (const c of crossings) {
        if (Math.abs(c - last) < 2 * g + 2) continue; // merge gaps that would overlap
        commands.push(`L ${at(c - dir * g)}`, `M ${at(c + dir * g)}`);
        last = c;
      }
    }
    commands.push(`L ${end.x} ${end.y}`);
    if (i < n - 1 && radius[i] > 0) {
      const next = toward(q, points[i + 1], radius[i]);
      commands.push(`Q ${q.x} ${q.y} ${next.x} ${next.y}`);
    }
  }
  return commands.join(" ");
}

/**
 * Renders an edge with optional label.
 *
 * @param edge - Positioned edge data
 * @param ctx - Rendering context
 * @param gaps - Per segment, where crossing lines pass over it (DD-048)
 */
function renderEdge(
  edge: PositionedEdge,
  ctx: Context,
  gaps: readonly (readonly number[])[]
): string {
  const line = edge.line ?? "solid";
  const heads = edge.heads ?? "end";
  if (edge.connector) return renderConnector(edge, ctx);
  let points: Point[] = [edge.from, ...edge.waypoints, edge.to];
  if (line === "thick" && heads !== "none") points = trimEnd(points, THICK_TRIM);
  if (line === "thick" && heads === "both") points = trimEnd([...points].reverse(), THICK_TRIM).reverse();
  // Drawn from its head, a line has its points, and the gaps of its segments, the other way round
  const fromHead = ctx.fromHead.has(edge);
  if (fromHead) points = [...points].reverse();
  const along = fromHead ? points.slice(1).map((_, k) => gaps[points.length - 2 - k] ?? []) : gaps;
  const pathD = buildPath(points[0], points[points.length - 1], points.slice(1, -1), along);
  const style = changedStyle(lineStyle(line, edge.loop, heads), edge);
  const cls = `suiren-edge${style.cls}${heads === "both" ? " suiren-edge-both" : heads === "none" ? " suiren-edge-headless" : ""}`;
  const suffix = line === "thick" ? "-thick" : "";
  const markers =
    (heads === "none" || (fromHead && heads === "end") ? "" : ` marker-end="url(#${ctx.markerId}${suffix})"`) +
    (heads === "both" || (fromHead && heads === "end") ? ` marker-start="url(#${ctx.markerId}${suffix}-start)"` : "");
  // An invisible wide stroke makes thin arrows easy to point at
  const hit = ctx.interactive
    ? `  <path class="suiren-edge-hit" d="${pathD}" fill="none" stroke="transparent" stroke-width="${EDGE_HIT_WIDTH}" pointer-events="stroke" />\n`
    : "";
  let svg = `${hit}  <path class="${cls}" d="${pathD}" fill="none" stroke="${ctx.colors.edgeStroke}" stroke-width="${style.width}"${style.attrs}${markers} />`;

  if (edge.label && edge.labelBox) {
    const box = edge.labelBox;
    const centerX = box.x + box.width / 2;
    const centerY = box.y + box.height / 2;
    svg += `
  <rect class="suiren-edge-label-bg" x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}" rx="${box.height / 2}" fill="${ctx.colors.labelFill}" stroke="${ctx.colors.separator}" stroke-width="1" />
  <text class="suiren-edge-label" x="${centerX}" y="${centerY + ctx.labelFontSize / 3}" ${ctx.fontAttrs} font-size="${ctx.labelFontSize}" fill="${ctx.colors.text}"${edge.change === "removed" ? ` text-decoration="line-through"` : ""} text-anchor="middle">${escapeXml(edge.label)}</text>`;
  }

  return svg;
}

/**
 * Renders an arrow whose ends are more than a screen apart as a connector
 * (DD-049): a short stub out of its source with a tag naming the target
 * ("→ Target"), and a short stub with the arrowhead into its target with a
 * tag naming the source ("Source →"), like off-page connectors. A tag that
 * had to move away from its stub is joined to it by a thin link. In an
 * interactive diagram each tag is focusable and `suiren/interactive` moves
 * to the other end.
 */
function renderConnector(edge: PositionedEdge, ctx: Context): string {
  const line = edge.line ?? "solid";
  const heads = edge.heads ?? "end";
  const { sourceEnd, out, targetStart, back } = connectorStubs(edge);
  const style = changedStyle(lineStyle(line, edge.loop, heads), edge);
  const suffix = line === "thick" ? "-thick" : "";
  const stroke = `fill="none" stroke="${ctx.colors.edgeStroke}" stroke-width="${style.width}"${style.attrs}`;
  const startMarker = heads === "both" ? ` marker-start="url(#${ctx.markerId}${suffix}-start)"` : "";
  const endMarker = heads === "none" ? "" : ` marker-end="url(#${ctx.markerId}${suffix})"`;
  const target = ctx.nodeNames.get(edge.target)!;
  const source = ctx.nodeNames.get(edge.source)!;
  const tag = (at: Point, d: Point, text: string, other: string): string => {
    const h = ctx.labelFontSize + 6;
    const w = Math.ceil(getTextEm(text) * ctx.labelFontSize) + 14;
    const { place: { x, y }, link = [] } = tagPlace(at, d, w, h, ctx.tagRoom);
    const box = { x, y, width: w, height: h };
    ctx.tagRoom.tags.push(box);
    ctx.tagRoom.others.push(box, ...linkBoxes(link));
    // With the class of an arrow's line, so that it takes its colors and is highlighted with it
    const joined = link.length > 1
      ? `\n    <path class="suiren-edge${style.cls} suiren-connector-link" d="${link.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x} ${p.y}`).join(" ")}" fill="none" stroke="${ctx.colors.edgeStroke}" stroke-width="${TAG_LINK_WIDTH}"${style.attrs} stroke-opacity="${TAG_LINK_OPACITY}" />`
      : "";
    const focus = ctx.interactive ? ` tabindex="0" role="link" aria-label="${escapeXml(text)}"` : "";
    return `  <g class="suiren-connector" data-to="${other}"${focus}>${joined}
    <rect class="suiren-connector-tag" x="${x}" y="${y}" width="${w}" height="${h}" rx="${h / 2}" fill="${ctx.colors.labelFill}" stroke="${ctx.colors.edgeStroke}" stroke-width="1" />
    <text class="suiren-connector-text" x="${x + w / 2}" y="${y + h / 2 + ctx.labelFontSize / 3}" ${ctx.fontAttrs} font-size="${ctx.labelFontSize}" fill="${ctx.colors.text}" text-anchor="middle">${escapeXml(text)}</text>
  </g>`;
  };
  const toward = `→ ${target.label}${edge.label ? ` (${edge.label})` : ""}`;
  const from = `${source.label} →`;
  return `  <path class="suiren-edge${style.cls} suiren-connector-stub" d="M ${edge.from.x} ${edge.from.y} L ${sourceEnd.x} ${sourceEnd.y}" ${stroke}${startMarker} />
  <path class="suiren-edge${style.cls} suiren-connector-stub" d="M ${targetStart.x} ${targetStart.y} L ${edge.to.x} ${edge.to.y}" ${stroke}${endMarker} />
${tag(sourceEnd, out, toward, target.key)}
${tag(targetStart, back, from, source.key)}`;
}

/**
 * Renders a complete SVG diagram from layout data.
 *
 * The SVG carries `<title>` and `<desc>` for assistive technology, uses IDs
 * prefixed per diagram, and puts `suiren-*` classes on its elements so that
 * pages can restyle it with CSS.
 *
 * @param layoutResult - Output from layout engine
 * @param options - Optional font family, colors, title, description, and ID prefix
 * @returns Complete SVG string
 */
export function render(layoutResult: LayoutResult, options: RendererOptions = {}): string {
  options = stated(options);
  checkRendererOptions(options);
  const { lanes, nodes, edges, width, height, offsetX } = layoutResult;
  // IDs may only contain characters that are safe in IDREF lists and CSS selectors
  const prefix = (options.idPrefix ?? `suiren-${hash(JSON.stringify(layoutResult))}`).replace(
    /[^A-Za-z0-9_-]/g,
    "-"
  );
  const theme = options.theme ?? "light";
  const ctx: Context = {
    font: options.fontFamily ?? DEFAULT_FONT_FAMILY,
    fontAttrs: fontAttributes(options.fontFamily ?? DEFAULT_FONT_FAMILY, textLanguage(layoutResult, options.locale)),
    fontSize: layoutResult.fontSize,
    labelFontSize: layoutResult.labelFontSize,
    headerHeight: layoutResult.headerHeight,
    lineHeight: layoutResult.lineHeight ?? Math.round(layoutResult.fontSize * 1.3),
    markerId: `${prefix}-arrowhead`,
    interactive: options.interactive ?? false,
    barCrossings: barCrossings(nodes, edges.filter((e) => !e.connector)),
    tagRoom: tagRoom(layoutResult),
    fromHead: dashedFromHead(edges.filter((e) => !e.connector)),
    groupHeader: layoutResult.laneGroupHeaderSize ?? 0,
    groupEdges: new Set((layoutResult.laneGroups ?? []).flatMap((g) => [g.start, g.start + g.size])),
    horizontal: layoutResult.orientation === "horizontal",
    locale: options.locale ?? "en",
    badges: badgeRoom(nodes, edges),
    // A numbered step is named with its number (DD-079)
    nodeNames: new Map(nodes.map((n, i) => [n.id, { label: n.number === undefined ? n.label : `${n.number}. ${n.label}`, key: `n${i}` }])),
    colors:
      theme === "dark"
        ? resolveColors(options.darkColors, DARK_COLORS)
        : resolveColors(options.colors, DEFAULT_COLORS),
  };
  const titleId = `${prefix}-title`;
  const descId = `${prefix}-desc`;

  // The drawing area may start left of (or, with horizontal lanes, above)
  // the first lane
  const offsetY = layoutResult.offsetY ?? 0;
  const parts: string[] = [];
  const part = options.part ?? "all";
  // A part shows a band of the drawing: the header, or the rest. The header
  // is at the top, or at the left with horizontal lanes (DD-043)
  const header = layoutResult.headerHeight;
  const legend = legendLayout(layoutResult, ctx);
  const band = { x: offsetX, y: offsetY, width: width - offsetX, height: height - offsetY + legend.height };
  // The band of the visible title (DD-081) is a part of its own, above the others
  const titleSize = layoutResult.title?.size ?? 0;
  if (part === "title") band.height = titleSize;
  if (part === "header" || part === "body") Object.assign(band, { y: offsetY + titleSize, height: band.height - titleSize });
  if (ctx.horizontal) {
    if (part === "header") band.width = header;
    if (part === "body") Object.assign(band, { x: header, width: width - header });
  } else {
    if (part === "header") band.height = header;
    if (part === "body") Object.assign(band, { y: header, height: height - header + legend.height });
  }
  const box = `width="${band.width}" height="${band.height}" viewBox="${band.x} ${band.y} ${band.width} ${band.height}"`;
  const locale = options.locale ?? "en";
  // The language of generated text, and the flow direction for the
  // keyboard navigation of suiren/interactive (DD-045), and the mode (DD-049)
  const extra =
    (options.locale ? ` lang="${locale}"` : "") + (ctx.horizontal ? ` data-orientation="horizontal"` : "") +
    (layoutResult.mode ? ` data-mode="${layoutResult.mode}"` : "");

  if (part === "header" || part === "title") {
    // The header and the title repeat what the body already says: hidden from assistive technology
    parts.push(
      `<svg xmlns="http://www.w3.org/2000/svg" id="${prefix}" class="suiren-diagram suiren-diagram-${part} suiren-theme-${theme}" ${box} aria-hidden="true">`
    );
  } else {
    // A static diagram is one image; an interactive one is a figure whose
    // steps can be focused and read one by one (DD-045)
    const role = ctx.interactive
      ? `role="figure" aria-labelledby="${titleId}" aria-describedby="${descId}"`
      : `role="img" aria-labelledby="${titleId} ${descId}"`;
    parts.push(
      `<svg xmlns="http://www.w3.org/2000/svg" id="${prefix}" class="suiren-diagram${part === "body" ? " suiren-diagram-body" : ""} suiren-theme-${theme}" ${box} ${role}${extra}>`
    );
    // A title written in the source names the diagram; the option names one without (DD-081)
    // The drawing of a difference says so in its name (DD-090)
    parts.push(`  <title id="${titleId}">${escapeXml(accessibleTitle(layoutResult, layoutResult.title?.text ?? options.title ?? defaultTitle(locale), locale))}</title>`);
    parts.push(`  <desc id="${descId}">${escapeXml(options.description ?? describeDiagram(layoutResult, locale))}</desc>`);
  }
  if (theme === "auto") {
    parts.push(
      readerStyle(prefix, resolveColors(options.darkColors, DARK_COLORS), {
        connectors: edges.some((e) => e.connector),
        legend: legend.svg !== "",
        phases: (layoutResult.phases ?? []).length > 0,
        groups: (layoutResult.laneGroups ?? []).length > 0,
        notes: nodes.some((n) => n.noteLines !== undefined),
        // Only where the title is drawn
        title: layoutResult.title !== undefined && (part === "all" || part === "title"),
        changes: hasChanges(layoutResult),
        spans: nodes.some((n) => n.parts),
      })
    );
  }
  if (part === "title") {
    parts.push(renderTitle(layoutResult, ctx, 0), "</svg>");
    return roundGeometry(parts.join("\n"));
  }

  // Defs (arrowhead marker)
  const usedMarkers = new Set([
    ...edges.flatMap((e) => markersOf(e.line ?? "solid", e.heads ?? "end", ctx.fromHead.has(e))),
    ...(layoutResult.legend ?? []).flatMap((l) => markersOf(l.line, l.heads)),
  ]);
  parts.push(renderDefs(ctx, usedMarkers));
  // The title only where its band is shown (DD-081)
  if (part === "all" && layoutResult.title) parts.push(renderTitle(layoutResult, ctx));

  // The legend's background, before the lanes that cover its top (DD-081)
  if (legend.band && part !== "header") parts.push(legend.band);
  // Lane backgrounds and headers
  for (let i = 0; i < lanes.length; i++) {
    parts.push(renderLane(lanes[i], height, i, ctx));
  }
  const groups = renderLaneGroups(layoutResult, ctx);
  if (groups) parts.push(groups);
  const phases = renderPhases(layoutResult, ctx, part === "header");
  if (phases) parts.push(phases);
  if (part === "header") {
    parts.push("</svg>");
    return roundGeometry(parts.join("\n"));
  }


  // Every node and edge sits in a group that carries its identity, so pages
  // can find them (data-id, data-from, data-to) and the hover style can
  // address them by a short key
  const keyOf = new Map(nodes.map((n, i) => [n.id, `n${i}`]));
  const interactive = ctx.interactive;
  if (interactive) parts.push(interactionStyle(prefix, nodes.length, edges.some((e) => e.connector), nodes.some((n) => n.marked)));
  const paths = interactive ? pathMembership(nodes, edges) : null;
  const steps = paths ? describeSteps(layoutResult, paths.traced, locale) : null;
  const pathAttr = (keys: readonly string[] | undefined): string =>
    keys && keys.length > 0 ? ` data-path="${keys.join(" ")}"` : "";

  // What lies under the arrows of a step across lanes that are not neighbours (DD-124)
  nodes.forEach((node, i) => node.parts && parts.push(`  <g class="suiren-span-under" data-key="n${i}" aria-hidden="true">\n${renderSpanTie(node, ctx, edges)}\n  </g>`));
  // Edges (render before nodes so nodes appear on top)
  // Connectors (DD-049) draw only stubs, so their lines neither cross nor join
  const drawn = edges.filter((e) => !e.connector);
  const drawnMarks = lineMarks(drawn, ctx.horizontal);
  const drawnIndex = new Map(drawn.map((e, i) => [e, i]));
  const marks = { ...drawnMarks, gaps: edges.map((e) => drawnMarks.gaps[drawnIndex.get(e) ?? -1] ?? []) };
  edges.forEach((edge, i) => {
    // The steps' descriptions name the arrows, so screen readers skip them
    // except connectors, whose tags are links to the other end (DD-049)
    const hidden = interactive && !edge.connector ? ` aria-hidden="true"` : "";
    parts.push(
      `  <g class="suiren-edge-group" data-from="${keyOf.get(edge.source)}" data-to="${keyOf.get(edge.target)}"${pathAttr(paths?.edgePaths[i])}${hidden}>\n${renderEdge(edge, ctx, marks.gaps[i])}\n  </g>`
    );
  });
  // Solid patches where a dashed line passes over a crossing, and dots where
  // one arrow's line joins or leaves another one's (DD-048)
  if (marks.patches.length > 0 || marks.junctions.length > 0) {
    const stroke = ctx.colors.edgeStroke;
    const patches = marks.patches.map(([a, b]) => `    <line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="${stroke}" stroke-width="${EDGE_STROKE_WIDTH}" />`);
    const dots = marks.junctions.map((p) => `    <circle cx="${p.x}" cy="${p.y}" r="${JUNCTION_RADIUS}" fill="${stroke}" />`);
    parts.push(`  <g class="suiren-junctions" aria-hidden="true">\n${[...patches, ...dots].join("\n")}\n  </g>`);
  }
  // The badges of added and removed arrows (DD-090), over every line
  const changed = edges.filter((e) => e.change);
  if (changed.length > 0) {
    parts.push(`  <g class="suiren-changes">\n${changed.map((e) => renderBadge(e.change!, edgeBadgeCenter(e, ctx), ctx).replace(/^/gm, "  ")).join("\n")}\n  </g>`);
  }

  // Nodes
  nodes.forEach((node, i) => {
    // A linked node is focusable through its link already
    const focus = interactive && node.link === undefined ? ` tabindex="0"` : "";
    // Interactive steps are named and described for screen readers (DD-045):
    // the focusable element is the step itself, or its link
    const describedBy = steps ? `${prefix}-step${i}` : undefined;
    const access =
      steps && node.link === undefined
        ? ` role="img" aria-roledescription="${escapeXml(steps[i].kind)}" aria-label="${escapeXml(steps[i].name)}" aria-describedby="${describedBy}"`
        : "";
    const desc = steps ? `\n  <desc id="${describedBy}">${escapeXml(steps[i].description)}</desc>` : "";
    // A step across lanes has a class of its own and names its lanes
    const span = node.lanes ? ` suiren-span" data-lanes="${escapeXml(node.lanes.join(" "))}` : "";
    parts.push(
      `  <g class="suiren-node-group${span}" data-key="n${i}" data-id="${escapeXml(node.id)}"${pathAttr(paths?.nodePaths[i])}${focus}${access}>${desc}\n${renderNode(node, ctx, describedBy)}\n  </g>`
    );
  });

  if (legend.svg) parts.push(legend.svg);
  parts.push("</svg>");

  return roundGeometry(parts.join("\n"));
}
