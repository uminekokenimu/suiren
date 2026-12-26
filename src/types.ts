/**
 * Shared type definitions for the swimlane diagram generator.
 */

// ============================================================================
// Parser Output Types
// ============================================================================

/**
 * Represents a swimlane definition.
 */
export interface Lane {
  /** Short identifier used in DSL (e.g., "A", "S") */
  readonly alias: string;
  /** Display name shown in diagram (e.g., "Customer", "Sales") */
  readonly displayName: string;
  /** How the lane differs from an earlier version; set only in the united diagram of a difference (DD-090) */
  readonly change?: Change;
}

/**
 * How a lane, a step, or an arrow differs from an earlier version of the
 * diagram (DD-090): "added" (only in the new version), "removed" (only in
 * the old one, drawn where it stood), or "changed" (in both, with another
 * shape, note, link, or emphasis; a lane with another name). Parsing a
 * source never sets it; the united diagram of a difference does.
 */
export type Change = "added" | "removed" | "changed";

/**
 * A group of lanes (DD-076): lanes that belong together, such as the
 * departments of one company among its customers and suppliers. Written
 * as a line `group ALIAS, ALIAS = Name`; drawn as a name above the names
 * of its lanes (beside them, with horizontal lanes).
 */
export interface LaneGroup {
  /** The name, as written after `=` */
  readonly name: string;
  /** Aliases of the group's lanes, in the order of the lanes */
  readonly lanes: readonly string[];
}

/**
 * Node type determining its visual representation.
 */
export type NodeType =
  | "normal"
  | "decision"
  | "start"
  | "end"
  | "parallel"
  | "subprocess"
  | "datastore"
  | "document"
  /** A wait or a deadline: `[@ Name @]` (DD-048) */
  | "timer"
  /** A message sent or received: `[> Name >]` (DD-048) */
  | "message";

/**
 * Represents a node in the diagram.
 */
export interface Node {
  /** Unique identifier in format "ALIAS:NodeName" */
  readonly id: string;
  /** Lane alias this node belongs to; for a step across lanes, the first lane written (its home) */
  readonly lane: string;
  /**
   * The lanes a step written across lanes ("S+L+C: Name") covers, in the
   * order of the lanes; they need not stand next to each other: a lane
   * between two of them is no lane of the step (DD-124). Absent for a step
   * in one lane
   */
  readonly lanes?: readonly string[];
  /** Text label displayed in the node */
  readonly label: string;
  /**
   * Shape: normal (rectangle), decision (diamond), start (pill), end (pill
   * with double outline), parallel (fork/join bar), subprocess (rectangle
   * with double sides), datastore (cylinder), document (wavy bottom)
   */
  readonly type: NodeType;
  /** Link target (URL or relative path), set with a `link` line */
  readonly link?: string;
  /**
   * Name of the phase the node belongs to (DD-075): the one under which it
   * stands alone on a line, or else the one under which it is first
   * written. Absent for a node written above the first `phase` line
   */
  readonly phase?: string;
  /**
   * The node's note (DD-078): one paragraph per `note` line, in the order
   * written, the same text kept once. Drawn under the name, smaller
   */
  readonly notes?: readonly string[];
  /** Set by a `mark` line (DD-080): drawn with a thick outline and a bold name */
  readonly marked?: true;
  /**
   * The step's id (DD-130), where the text writes one ("SM@5: Name" below
   * an `ids` line). Never drawn, and not the number of `swimlane numbered`
   */
  readonly idNumber?: number;
  /** How the node differs from an earlier version; set only in the united diagram of a difference (DD-090) */
  readonly change?: Change;
  /** The name before, of a step that its id shows to be the same one (DD-130); set only in the united diagram of a difference */
  readonly oldName?: string;
}

/**
 * A phase (DD-075): a titled band across all lanes that holds the steps of
 * one stage of the flow, such as the days of a close or the stages of an
 * approval. Written as a line `phase Name`; the steps first written below
 * it belong to it, and so does a step written alone on a line below it.
 */
export interface Phase {
  /** The title, as written after `phase` */
  readonly name: string;
}

/**
 * How an arrow's line is drawn (DD-048): "solid" (`-->`, the default),
 * "dotted" (`..>`, information and signals), "thick" (`==>`, main or
 * material flow).
 */
export type LineStyle = "solid" | "dotted" | "thick";

/**
 * Where an arrow has heads (DD-048): at its end (the default), at both ends
 * (`<-->`), or none (`---`).
 */
export type ArrowHeads = "end" | "both" | "none";

/** A legend entry: what one kind of arrow means (DD-048). */
export interface LegendEntry {
  readonly line: LineStyle;
  readonly heads: ArrowHeads;
  readonly text: string;
}

/**
 * Represents a directed edge between nodes.
 */
export interface Edge {
  /** Source node ID */
  readonly from: string;
  /** Target node ID */
  readonly to: string;
  /** Optional label displayed on the edge */
  readonly label: string | null;
  /** Line style; absent means "solid" */
  readonly line?: LineStyle;
  /** Arrowheads; absent means "end" */
  readonly heads?: ArrowHeads;
  /** "added" or "removed"; set only in the united diagram of a difference (DD-090) */
  readonly change?: Change;
}

/**
 * Result of parsing the DSL input.
 */
export interface ParseResult {
  readonly lanes: readonly Lane[];
  readonly nodes: readonly Node[];
  readonly edges: readonly Edge[];
  /** Set by a `swimlane horizontal` (or `swimlane vertical`) first line (DD-043) */
  readonly orientation?: Orientation;
  /** `legend` lines: what each kind of arrow means (DD-048) */
  readonly legend?: readonly LegendEntry[];
  /** Set by a mode word on the first line, such as `swimlane screen` (DD-049) */
  readonly mode?: Mode;
  /** `phase` lines, in the order in which their names first appear (DD-075) */
  readonly phases?: readonly Phase[];
  /** `group` lines: lanes that belong together (DD-076) */
  readonly groups?: readonly LaneGroup[];
  /** Set by the word `numbered` on the first line (DD-079): the steps are drawn with numbers */
  readonly numbered?: boolean;
  /** The `title` line's text (DD-081): drawn above the diagram, and its accessible name */
  readonly title?: string;
}

/** A place in the source text: 1-indexed line and column. */
export interface SourceLocation {
  readonly line: number;
  readonly column: number;
}

/**
 * A change to a source text (DD-070): the text from (`line`, `column`) up
 * to (`endLine`, `endColumn`) is replaced by `text`. Lines and columns are
 * 1-indexed, columns count UTF-16 code units as editors do, and the end is
 * not included.
 */
export interface SourceEdit {
  readonly line: number;
  readonly column: number;
  readonly endLine: number;
  readonly endColumn: number;
  readonly text: string;
}

/**
 * One place where a node is written (DD-055): the reference starts at
 * `column`, with the lane's alias when `laneWritten`; the name itself, past
 * the alias and the shape markers, is the text from `nameColumn` up to
 * `nameEndColumn` (DD-070), which is what an editor replaces to rename the
 * step.
 */
export interface NodeMention extends SourceLocation {
  /** The node's ID, "ALIAS:Name" */
  readonly id: string;
  /** 1-indexed column where the name starts */
  readonly nameColumn: number;
  /** 1-indexed column after the name's last character */
  readonly nameEndColumn: number;
  /** Whether the reference names its lane ("ALIAS: Name"); false where the lane is carried over (DD-047) */
  readonly laneWritten: boolean;
  /** The step's id, where this reference has it before the name (DD-130) */
  readonly idNumber?: number;
}

/** A place where a step is written by its id alone, "@5" (DD-130): from `column` up to `endColumn`. */
export interface IdMention extends SourceLocation {
  /** The node's ID, "ALIAS:Name" */
  readonly id: string;
  readonly idNumber: number;
  /** 1-indexed column after the number */
  readonly endColumn: number;
}

/**
 * Where the lanes and nodes of a diagram are written (DD-053), for editors
 * and tools that point from the drawing back to the text.
 */
export interface SourceLocations {
  /** Each lane's definition, in the order of `ParseResult.lanes` */
  readonly lanes: readonly (SourceLocation & { readonly alias: string })[];
  /** Each node's first mention, in the order of `ParseResult.nodes` */
  readonly nodes: readonly (SourceLocation & { readonly id: string })[];
  /**
   * Where each edge is first written (DD-090), in the order of
   * `ParseResult.edges`: the place of the reference to its source step on
   * the line of the arrow
   */
  readonly edges: readonly SourceLocation[];
  /** Every place a node is written with its name, in source order (DD-055) */
  readonly mentions: readonly NodeMention[];
  /** Every place a node is written by its id alone, in source order (DD-130); absent without an `ids` line */
  readonly idMentions?: readonly IdMention[];
  /** The `ids` line (DD-130) and the number on it, the highest id given so far; absent without the line */
  readonly ids?: SourceLocation & { readonly endColumn: number; readonly highest?: number };
  /** Every `phase` line, in source order, with the phase's name (DD-075): a phase may be written on several lines */
  readonly phases: readonly (SourceLocation & { readonly name: string })[];
  /**
   * Every `group` line, in the order of `ParseResult.groups` (DD-076), with
   * the column of each lane's alias on it, in the order written
   */
  readonly groups: readonly (SourceLocation & { readonly name: string; readonly lanes: readonly { readonly alias: string; readonly column: number }[] })[];
  /** The `title` line (DD-081), where the word stands; absent without one */
  readonly title?: SourceLocation;
}

/**
 * Direction of the flow (DD-043): "vertical" (lanes are columns, the flow
 * runs down; the default) or "horizontal" (lanes are rows, the flow runs
 * from left to right).
 */
export type Orientation = "vertical" | "horizontal";

/**
 * Where a diagram is read (DD-049): "document" (PDF, print, images; the
 * default), "screen" (pages read by scrolling), or "overview" (very large
 * diagrams seen as a whole). A mode sets the defaults of the layout options.
 */
export type Mode = "document" | "screen" | "overview";

// ============================================================================
// Layout Output Types
// ============================================================================

/**
 * A point in 2D space.
 */
export interface Point {
  readonly x: number;
  readonly y: number;
}

/**
 * A solid part of a step across lanes that are not neighbours (DD-124): its
 * box, and its name's lines when they wrap at its own width.
 */
export interface SpanPart extends Rect {
  /** The lines of the name in this part (absent: the step's own lines) */
  readonly lines?: readonly string[];
}

/**
 * An axis-aligned rectangle given by its top-left corner and size.
 */
export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * A lane with calculated position and dimensions.
 */
export interface PositionedLane {
  readonly alias: string;
  readonly displayName: string;
  /** X coordinate of the lane's left edge (horizontal lanes: 0) */
  readonly x: number;
  /** Width of the lane (horizontal lanes: the whole drawing) */
  readonly width: number;
  /** Horizontal lanes: Y coordinate of the lane's top edge */
  readonly y?: number;
  /** Horizontal lanes: height of the lane */
  readonly height?: number;
  /** Lines of the title when it wraps (DD-034) */
  readonly titleLines?: readonly string[];
  /** Name of the lane's group, if it is in one (DD-076) */
  readonly group?: string;
  /** How the lane differs from an earlier version (DD-090): a badge on its rule; a removed lane's name struck through */
  readonly change?: Change;
}

/**
 * A node with calculated position and dimensions.
 */
export interface PositionedNode {
  readonly id: string;
  /** X coordinate of the node's center */
  readonly x: number;
  /** Y coordinate of the node's center */
  readonly y: number;
  /** Full width of the drawn shape (for decision nodes: the diamond's width) */
  readonly width: number;
  /** Full height of the drawn shape (for decision nodes: the diamond's height) */
  readonly height: number;
  readonly type: NodeType;
  readonly label: string;
  /** The lanes a step across lanes covers, in order (absent for a step in one lane) */
  readonly lanes?: readonly string[];
  /**
   * The solid parts of a step across lanes that are not neighbours (DD-124),
   * in the order of the lanes; a thin part joins each to the next at the
   * middle of the row. Absent when its lanes stand next to each other
   */
  readonly parts?: readonly SpanPart[];
  /**
   * What joins each part to the next (DD-124): the stretch at the middle of
   * the row over the lanes in between, where the tie is drawn
   */
  readonly joins?: readonly Rect[];
  /** Link target (URL or relative path), if any */
  readonly link?: string;
  /** Lines of the label when it wraps (DD-034) */
  readonly lines?: readonly string[];
  /** Name of the node's phase, if it has one (DD-075) */
  readonly phase?: string;
  /** The paragraphs of the node's note, as written (DD-078) */
  readonly notes?: readonly string[];
  /**
   * The note as drawn (DD-078): the lines of each paragraph, in order, in
   * the size of arrow labels under the name and a hairline
   */
  readonly noteLines?: readonly (readonly string[])[];
  /** Width of the text block, name and note (DD-078): the hairline between them is as wide */
  readonly textWidth?: number;
  /**
   * The step's number in a numbered diagram (DD-079), drawn as "N." in bold
   * before the first line of the name
   */
  readonly number?: number;
  /** Emphasized (DD-080): a thick outline and the name in bold */
  readonly marked?: true;
  /**
   * How the node differs from an earlier version (DD-090): a badge at its
   * upper left; a removed node is hollow, with a dashed outline, no
   * shadow, and its text struck through. Removed nodes have no number
   */
  readonly change?: Change;
  /** The name before, of a renamed node of a difference (DD-130): told in the accessible text, not drawn */
  readonly oldName?: string;
}

/**
 * A phase with its place (DD-075): a band across all lanes. Along the flow
 * it reaches from `start` over `size` px: from top to bottom with vertical
 * lanes, from left to right with horizontal ones. Bands follow each other
 * without gaps; the first one starts below (or beside) the lane header, or
 * after the steps that belong to no phase.
 */
export interface PositionedPhase {
  readonly name: string;
  /** Where the band begins along the flow: y with vertical lanes, x with horizontal ones */
  readonly start: number;
  /** Length of the band along the flow */
  readonly size: number;
  /** Lines of the title when it wraps */
  readonly titleLines?: readonly string[];
}

/**
 * A group of lanes with its place (DD-076). Across the flow it reaches from
 * `start` over `size` px, the lanes it holds: from left to right with
 * vertical lanes, from top to bottom with horizontal ones.
 */
export interface PositionedLaneGroup {
  readonly name: string;
  /** Where the group begins across the flow: x with vertical lanes, y with horizontal ones */
  readonly start: number;
  /** Width of the group across the flow: the sum of its lanes */
  readonly size: number;
  /** Lines of the name when it wraps */
  readonly titleLines?: readonly string[];
}

/**
 * The visible title with its place (DD-081): a band of its own at the top
 * of the drawing area, above everything else, from `offsetY` down over
 * `size` px; the lines start at the left edge of the drawing (`offsetX`).
 */
export interface PositionedTitle {
  /** The text, as written after `title` */
  readonly text: string;
  /** The lines it wraps to, as wide as the drawing */
  readonly lines: readonly string[];
  /** Font size of the title (bold), larger than the names of steps */
  readonly fontSize: number;
  /** Distance between its lines */
  readonly lineHeight: number;
  /** Free space around the text: above and below the lines, and before them */
  readonly padding: number;
  /** Height of the band: the lines and the free space above and below them */
  readonly size: number;
}

/**
 * An edge with an orthogonal route.
 */
export interface PositionedEdge {
  /** Source node ID */
  readonly source: string;
  /** Target node ID */
  readonly target: string;
  /** Connection point on the outline of the source node */
  readonly from: Point;
  /** Connection point on the outline of the target node (arrow tip) */
  readonly to: Point;
  /** Bend points between `from` and `to`; consecutive points differ in x or y only */
  readonly waypoints: readonly Point[];
  readonly label: string | null;
  /** Background box of the label, or null when the edge has no label */
  readonly labelBox: Rect | null;
  /** True when the edge closes a loop back to an earlier step (DD-014) */
  readonly loop: boolean;
  /** Line style; absent means "solid" (DD-048) */
  readonly line?: LineStyle;
  /** Arrowheads; absent means "end" (DD-048) */
  readonly heads?: ArrowHeads;
  /**
   * True when the arrow's ends are more than a screen apart in the screen
   * mode: it is drawn as two short stubs with tags naming the other end (DD-049)
   */
  readonly connector?: boolean;
  /** "added" or "removed" (DD-090): a badge on the line; a removed arrow is drawn thin, its label struck through */
  readonly change?: Change;
}

/**
 * Result of the layout calculation.
 */
export interface LayoutResult {
  readonly lanes: readonly PositionedLane[];
  readonly nodes: readonly PositionedNode[];
  readonly edges: readonly PositionedEdge[];
  /** Right edge of the drawing area (at least the total lane width) */
  readonly width: number;
  /** Bottom edge of the drawing area */
  readonly height: number;
  /** Left edge of the drawing area (zero, or negative when content, or the band of the phase titles, extends left of the first lane) */
  readonly offsetX: number;
  /**
   * Top edge of the drawing area: absent (zero) for vertical lanes, or
   * negative when content, the band of the phase titles (horizontal lanes),
   * or the band of the visible title (DD-081) extends above the first lane
   */
  readonly offsetY?: number;
  /**
   * Thickness of the lane header band: its height at the top for vertical
   * lanes, its width at the left for horizontal lanes
   */
  readonly headerHeight: number;
  /** Direction of the flow (default "vertical", DD-043) */
  readonly orientation?: Orientation;
  /** Font size of lane and node text the layout was sized for */
  readonly fontSize: number;
  /** Font size of edge labels the layout was sized for */
  readonly labelFontSize: number;
  /** Distance between lines of wrapped text */
  readonly lineHeight?: number;
  /** What each kind of arrow means, drawn as a key under the diagram (DD-048) */
  readonly legend?: readonly LegendEntry[];
  /** The mode the layout was made for (DD-049); absent means "document" */
  readonly mode?: Mode;
  /** The phases that have steps, in order (DD-075) */
  readonly phases?: readonly PositionedPhase[];
  /**
   * Thickness of the band that holds the phase titles: its width at the
   * left edge of the drawing (from `offsetX`) for vertical lanes, its
   * height at the top edge (from `offsetY`) for horizontal lanes
   */
  readonly phaseHeaderSize?: number;
  /** The groups of lanes, in the order of the lanes (DD-076) */
  readonly laneGroups?: readonly PositionedLaneGroup[];
  /**
   * Thickness of the part of the lane header band that holds the names of
   * the groups: the first `laneGroupHeaderSize` px of `headerHeight`, which
   * includes it
   */
  readonly laneGroupHeaderSize?: number;
  /** The visible title (DD-081), in its band at the top of the drawing area */
  readonly title?: PositionedTitle;
}

// ============================================================================
// Error Types
// ============================================================================

/**
 * Types of errors that can occur during processing.
 */
export type SwimlaneErrorType = "ParseError" | "LayoutError";

/**
 * Structured error object with context information.
 */
export interface SwimlaneError {
  readonly type: SwimlaneErrorType;
  readonly message: string;
  /** Line number where error occurred (1-indexed, ParseError only) */
  readonly line?: number;
  /** Column number where error occurred (1-indexed, ParseError only) */
  readonly column?: number;
  /** Additional context about the error */
  readonly details?: Record<string, unknown>;
}

/**
 * Custom error class for swimlane processing errors.
 */
export class SwimlaneProcessingError extends Error {
  readonly type: SwimlaneErrorType;
  readonly line?: number;
  readonly column?: number;
  readonly details?: Record<string, unknown>;

  constructor(error: SwimlaneError) {
    super(error.message);
    this.name = "SwimlaneProcessingError";
    this.type = error.type;
    this.line = error.line;
    this.column = error.column;
    this.details = error.details;
  }

  toJSON(): SwimlaneError {
    return {
      type: this.type,
      message: this.message,
      line: this.line,
      column: this.column,
      details: this.details,
    };
  }
}

// ============================================================================
// Options of the SVG and its text
// ============================================================================

/** Language of the generated text. */
export type Locale = "en" | "ja";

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
  /** Dark colors for theme "dark" or "auto"; missing entries come from `DARK_COLORS` */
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
