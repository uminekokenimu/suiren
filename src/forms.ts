/**
 * The forms of the data that pass between the parts of the tool (DD-138).
 * What the tool takes and gives as a whole is in types.ts; the options of
 * the layout are here, since several parts read them. Every form is
 * plain data that a person could write by hand and that JSON carries
 * unchanged. Types only: nothing of this file runs.
 */

import type { LayoutResult, Mode, Orientation, Point, PositionedLane, PositionedLaneGroup, PositionedNode, PositionedPhase, Rect } from "./types.js";

// ============================================================================
// The options of the layout
// ============================================================================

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
   * text, for very large diagrams; the layout of "document" where that is
   * smaller, DD-126). Options given explicitly override the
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

// ============================================================================
// The placed diagram (DD-140)
// ============================================================================

/**
 * One thing asked of placement beyond the content and the settings. A list
 * of them says all that differs from one round of a drawing to the next.
 */
export type Hint =
  /** This many times more room between the lanes and between the rows: for arrows in conflict, or a label without a place */
  | { readonly ask: "room"; readonly times: number }
  /** Names wrapped at this share of the usual width, the lanes at their least padding: for a drawing wider than asked */
  | { readonly ask: "narrow"; readonly share: number }
  /** One line for every label of an arrow, also a long one: for a drawing in which the second lines cost a label its place (DD-156) */
  | { readonly ask: "oneLine" };

/**
 * The placed diagram: everything that stands somewhere before any arrow is
 * drawn. It says what a person could see in a picture of the boxes alone,
 * and nothing of how the places were found or of arrows. The lanes stand
 * side by side and the flow runs down, also where the finished diagram is
 * turned; `x` and `y` of a step are its middle.
 */
export interface Placed {
  /** Width of the lanes together: what is drawn beside them adds to it */
  readonly width: number;
  /** Height of the ground, from the top of the header to below the last row and the title of the last phase: arrows may only add to it */
  readonly height: number;
  /** The finished diagram is turned, its lanes as rows: the places do not tell, and finishing has to know */
  readonly turned: boolean;
  /** Thickness of the band with the names of the lanes, above the first row: labels keep out of it */
  readonly headerHeight: number;
  /** Font size of the names: the boxes hold them only at this one */
  readonly fontSize: number;
  /** Font size of the labels of arrows, for which there is room */
  readonly labelFontSize: number;
  /** The room is made for labels of one line, and each is written so, also a long one (DD-156); absent where a long label may have two lines */
  readonly oneLineLabels?: true;
  /** Distance between the lines of a wrapped name: the boxes are as high as their lines need */
  readonly lineHeight: number;
  /** The lanes from left to right, with the lines of their names */
  readonly lanes: readonly PositionedLane[];
  /** The groups of lanes in the order of the lanes; absent without groups */
  readonly laneGroups?: readonly PositionedLaneGroup[];
  /** The part of `headerHeight` that holds the names of the groups; absent without groups */
  readonly laneGroupHeaderSize?: number;
  /** The phases that have steps, as bands along the flow; the last one ends at `height`. Absent without phases */
  readonly phases?: readonly PositionedPhase[];
  /** Width of the band with the titles of the phases, left of the first lane; absent without phases */
  readonly phaseHeaderSize?: number;
  /** The rows from the header down, each beginning where the one before it ends; none in a diagram without steps */
  readonly rows: readonly Row[];
  /** The steps with their boxes and the lines of their names, in the order of the content */
  readonly steps: readonly PositionedNode[];
  /** The steps that stand together as a block; absent when there is none */
  readonly blocks?: readonly Block[];
}

/** A row: a band across all lanes. A step is in the row in which its middle lies. */
export interface Row {
  /** Where the band begins along the flow */
  readonly y: number;
  /** Its length along the flow, with the free room below its steps */
  readonly height: number;
  /** The line on which the middles of its steps stand: a row without a step has one too */
  readonly middle: number;
}

/** Steps of one lane that stand together in columns, such as the parts of a kit, or a step and the record beside it. */
export interface Block {
  /** Its arrows run as a comb, in on the left and out on the right: the free stretches beside its columns are for them */
  readonly comb: boolean;
  /** Alias of its lane */
  readonly lane: string;
  /** Its place among the blocks that stand side by side in the lane, from 0; absent where none do */
  readonly side?: number;
  /** Its steps, each with the left and right edge of the column it stands in, which can be wider than the step */
  readonly slots: readonly { readonly step: string; readonly left: number; readonly right: number }[];
}

// ============================================================================
// The request to the routing, and the lines it gives (DD-141)
// ============================================================================

/**
 * What the routing is asked: to draw links between boxes. It speaks of
 * rectangles, points, and lines only, so that it can be written for a picture
 * that is no swimlane. The flow runs down: links prefer to go that way, and
 * whoever wants another direction turns the picture before and after.
 */
export interface Request {
  /** The boxes: no line passes through one */
  readonly boxes: readonly RouteBox[];
  /** The links to draw, in the order in which their lines come back */
  readonly links: readonly RouteLink[];
  /**
   * Where lines may run, besides straight on from the ends at the boxes: down
   * the flow (each at an x) and across it (each at a y). Whoever asks knows
   * which places look right
   */
  readonly lines: { readonly down: readonly RouteLine[]; readonly across: readonly RouteLine[] };
  /** The bands side by side across the flow: a box that lies across several is met over one of them. Left out where no box does */
  readonly bands?: readonly { readonly x: number; readonly width: number }[];
  /** Steps of the search after which the routing gives up with an error; left out: no limit */
  readonly limit?: number;
}

/** A box of a request. */
export interface RouteBox {
  /** What the links call it by */
  readonly id: string;
  /** Its middle; the whole box lies on the ground, which begins at 0 both ways */
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** The outline on which the ends of links lie, for all but plain boxes; a diamond is left and entered at its tips first */
  readonly outline?: "diamond" | "pill";
  /** A thin bar, which has no other outline: lines down the flow may cross it, and a link meets it straight above or below the box at its other end */
  readonly thin?: true;
  /** It lies across several bands, and a link to a box in one of them meets it there */
  readonly across?: true;
  /** Its solid parts, where it is not solid from end to end: links end on these only */
  readonly parts?: readonly Rect[];
  /** What joins each part to the next: lines may cross it, best near its middle */
  readonly ties?: readonly Rect[];
  /** The group it belongs to, by any name: a box that is linked to three or more other groups sends its links out on one trunk. Boxes without a name are one group */
  readonly group?: string;
  /** Number of its comb: links enter it on the left and leave on the right, and those of one comb into one box join */
  readonly comb?: number;
}

/** A link of a request. */
export interface RouteLink {
  /** Ids of the boxes it leaves and enters */
  readonly from: string;
  readonly to: string;
  /** Look of its line, by any name: only links that look the same may share a line. Left out: "solid" */
  readonly kind?: string;
  /** Where it has arrowheads, which tells looks apart too. Left out: "end" */
  readonly heads?: "end" | "both" | "none";
  /** It goes against the flow: it may leave upward and enter from below without that counting as a fault */
  readonly back?: true;
  /** It carries a label: other links keep off its first stretch, where the label goes */
  readonly labelled?: true;
}

/** A line on which links may run. */
export interface RouteLine {
  /** Its x when it runs down the flow, its y when it runs across; 0 or more, where the ground begins */
  readonly at: number;
  /** 0 for the first choice in its gap, growing outward: links take the better one where nothing speaks against it. Left out: 0 */
  readonly choice?: number;
  /** The boundary in its gap, about which the lines stand evenly: finished lines are evened about it (DD-129) */
  readonly about?: number;
}

/** What the routing gives back. */
export interface Lines {
  /** One line per link, in the order of the links, from end to end; each piece runs straight across or straight down */
  readonly lines: readonly (readonly Point[])[];
  /** What the routing reports of its own work: the places where it found no way that keeps links apart. 0 is a clean result */
  readonly conflicts: number;
  /** The steps its search took: the same on every machine, unlike time (DD-066) */
  readonly work: number;
}

// ============================================================================
// The labels, and the lines evened with them (DD-142)
// ============================================================================

/** What the labelling gives for the lines of a request. */
export interface Labels {
  /** The box of the label of each arrow, in the order of the arrows; null for an arrow without a text */
  readonly boxes: readonly (Rect | null)[];
  /** What the labelling reports of its own work: 1 for a label with no clear place at its line, 10 more where only one over a step or away from its line was left. 0 is a clean result */
  readonly penalty: number;
}

/** What is drawn on a placed diagram, both by arrow in the order of the content: the line, and the box of the label or null. */
export interface Drawn {
  readonly lines: readonly (readonly Point[])[];
  readonly boxes: readonly (Rect | null)[];
}

// ============================================================================
// The measures of a drawing (DD-137)
// ============================================================================

/** The size of a drawing as far as it is said, with the place of its top left corner: what the plain sums are taken from. */
export type DrawingSize = Partial<Pick<LayoutResult, "width" | "height" | "offsetX" | "offsetY">>;

/**
 * The sums of a drawing. Of every one, less is better. The size and the
 * reports at the end are the plain sums, which the tool chooses by; the
 * others need a look at the lines, which the full evaluation takes: it stands
 * beside the tool (DD-147), in test/evaluation.js.
 */
export interface Whole {
  /** Arrows drawn as lines: two drawings of one diagram differ here when one of them cuts long arrows into stubs */
  readonly arrows: number;
  /** Fault: pairs of arrows that lie on each other without being joined */
  readonly overlaps: number;
  /** Fault: labels that lie on a step */
  readonly labelsOnStep: number;
  /** Fault: labels that lie on another arrow's line */
  readonly labelsOnLine: number;
  /** Fault: texts that cover so much of their own arrow's line that no line is left to see */
  readonly textsHideLine: number;
  /** Corners of all arrows */
  readonly corners: number;
  /** Ends that are not in the middle of their side, without the forced ones */
  readonly endsOffMiddle: number;
  /** Pairs of arrowheads right beside each other on one side of a step */
  readonly headsBeside: number;
  /** Points at which lines cross: arrows that share a line are one line there */
  readonly crossings: number;
  /** Gaps between lanes in which more lines run than have room */
  readonly crowdedGaps: number;
  /** Length of all arrows in px */
  readonly length: number;
  /** Size of the drawing, when the drawing says it: a drawing can buy its other measures with size */
  readonly width?: number;
  readonly height?: number;
  /** Width times height, when both are said */
  readonly area?: number;
  /** What the makers of the drawing reported of their own work, when it was passed on: arrows without a free way */
  readonly conflicts?: number;
  /** The same for labels: the penalty of the places they were given */
  readonly labelPenalty?: number;
  /** Both reports weighed into one number, when both were passed on: above zero a part of the layout did not come out as it should */
  readonly reportedFaults?: number;
}

/** What two drawings are compared by: their sums, all of them or some. */
export interface Measured {
  readonly whole: Partial<Whole>;
}

/** Which of two drawings is better, and by what. */
export interface Verdict {
  /** The first drawing against the second */
  readonly verdict: "better" | "worse" | "same";
  /** The first criterion in which the two differ; absent when they are the same */
  readonly in?: keyof Whole;
}
