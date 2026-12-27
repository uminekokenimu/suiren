/**
 * The check of data that a caller made or changed by hand (DD-152), called
 * once, where the data comes in (index.ts): the content of a diagram as
 * `parse` gives it, and a drawing as the layout gives it. Wrong data is a `RangeError` that names the field, what
 * is allowed, and the value given: `Argument 'content.nodes[2].lane' must be
 * the alias of a lane of the content, got "Z"`.
 *
 * It refuses what would end in an error of the language further in, or be
 * drawn wrongly, and nothing else: a field it does not know is let through,
 * and so is one that is left out where the types allow it, or `null` where
 * that means the same. Everything that `parse` and the layout give passes,
 * also after a round through JSON.
 */

import { isSafeLink } from "./helpers.js";
import { LAYOUT_CHOICES, MODES, argumentError, choiceWords } from "./options.js";
import type { ArrowHeads, Change, LayoutResult, LineStyle, NodeType, ParseResult } from "./types.js";

/** What a field may be: in words, and as a test of its value */
interface Rule {
  readonly allowed: string;
  readonly holds: (value: unknown) => boolean;
}

/** The rules of the fields of a part, such as a step; a field without one is let through */
type Rules = Readonly<Record<string, Rule>>;

const isText = (value: unknown): value is string => typeof value === "string";
const TEXT: Rule = { allowed: "a text", holds: isText };
const TEXT_OR_NULL: Rule = { allowed: "a text or null", holds: (value) => value == null || isText(value) };
const TEXTS: Rule = { allowed: "a list of texts", holds: (value) => Array.isArray(value) && value.every(isText) };

const NUMBER: Rule = { allowed: "a finite number", holds: Number.isFinite };

/** One of a few words */
function wordOf(words: readonly string[]): Rule {
  return { allowed: choiceWords(words), holds: (value) => words.includes(value as string) };
}

/** A field that may be left out, but not `null`, which the parts would take for a value */
function ifGiven({ allowed, holds }: Rule): Rule {
  return { allowed, holds: (value) => value === undefined || holds(value) };
}

/** A field that may be left out or `null`, which the parts read alike */
function ifAny({ allowed, holds }: Rule): Rule {
  return { allowed, holds: (value) => value == null || holds(value) };
}

/** The words of a type, each named once: one that is missing or too many is a compile error */
const wordsOf = <Word extends string>(words: Readonly<Record<Word, true>>): readonly string[] => Object.keys(words);
const TYPE = wordOf(wordsOf<NodeType>({
  normal: true, decision: true, start: true, end: true, parallel: true, subprocess: true, datastore: true, document: true, timer: true, message: true,
}));
const CHANGE = ifAny(wordOf(wordsOf<Change>({ added: true, removed: true, changed: true })));
const LINE = ifAny(wordOf(wordsOf<LineStyle>({ solid: true, dotted: true, thick: true })));
const HEADS = ifAny(wordOf(wordsOf<ArrowHeads>({ end: true, both: true, none: true })));
const LINK: Rule = { allowed: "a relative path or an http(s) or mailto address", holds: (value) => isText(value) && isSafeLink(value) };

const WHOLE: Rules = { mode: ifAny(wordOf(MODES)), orientation: ifAny(wordOf(LAYOUT_CHOICES.orientation)), title: ifGiven(TEXT) };
const LANE: Rules = { alias: TEXT, displayName: TEXT, change: CHANGE };
const STEP: Rules = { id: TEXT, label: TEXT, type: TYPE, phase: ifAny(TEXT), notes: ifAny(TEXTS), link: ifGiven(LINK), change: CHANGE };
const ARROW: Rules = { label: TEXT_OR_NULL, line: LINE, heads: HEADS, change: CHANGE };
const NAMED: Rules = { name: TEXT };
const LEGEND_ENTRY: Rules = { line: LINE, heads: HEADS, text: TEXT };

const POINT: Rules = { x: NUMBER, y: NUMBER };
const BOX: Rules = { ...POINT, width: NUMBER, height: NUMBER };
const LINES = ifAny(TEXTS);
const SIZE = ifAny(NUMBER);
const DRAWN_WHOLE: Rules = {
  width: NUMBER, height: NUMBER, offsetX: NUMBER, offsetY: SIZE, headerHeight: NUMBER, fontSize: NUMBER, labelFontSize: NUMBER, lineHeight: SIZE,
  phaseHeaderSize: SIZE, laneGroupHeaderSize: SIZE, mode: WHOLE.mode, orientation: WHOLE.orientation,
};
const DRAWN_LANE: Rules = { displayName: TEXT, x: NUMBER, width: NUMBER, y: SIZE, height: SIZE, titleLines: LINES, change: CHANGE };
const DRAWN_PART: Rules = { ...BOX, lines: LINES };
const DRAWN_STEP: Rules = { id: TEXT, ...BOX, type: TYPE, label: TEXT, link: ifGiven(LINK), lines: LINES, textWidth: SIZE, number: ifGiven(NUMBER), change: CHANGE };
/** A phase or a group of lanes: its name, and the stretch it takes */
const DRAWN_STRETCH: Rules = { name: TEXT, start: NUMBER, size: NUMBER, titleLines: LINES };
const DRAWN_TITLE: Rules = { text: TEXT, lines: TEXTS, fontSize: NUMBER, lineHeight: NUMBER, padding: NUMBER, size: NUMBER };

/** Any part of the data, before its fields are known to be right */
type Part = Readonly<Record<string, unknown>>;

/**
 * Checks that a part is an object and that its fields keep their rules.
 *
 * @param at - The way to the part, such as `content.nodes[2]`
 * @param kind - What the part must be, in words, such as "a step"
 */
function checkPart(at: string, kind: string, value: unknown, rules: Rules): Part {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw argumentError(at, kind, value);
  const part = value as Part;
  for (const field in rules) {
    if (!rules[field].holds(part[field])) throw argumentError(`${at}.${field}`, rules[field].allowed, part[field]);
  }
  return part;
}

/** Checks a list, and hands each entry on with the way to it */
function checkList(at: string, value: unknown, check: (at: string, entry: unknown) => void): void {
  if (!Array.isArray(value)) throw argumentError(at, "a list", value);
  // By index: forEach would pass over the gaps of a list
  for (let i = 0; i < value.length; i++) check(`${at}[${i}]`, value[i]);
}

/** The places of the lanes that a step or a group names, in the order of the lanes; `undefined` for an alias of none, nothing for what is no list */
function placesOf(aliases: unknown, order: ReadonlyMap<unknown, number>): (number | undefined)[] {
  return Array.isArray(aliases) ? aliases.map((alias) => order.get(alias)) : [];
}

/** Checks the lanes of a step across lanes (DD-124): the drawing walks along them from the first to the last */
function checkCovered(at: string, step: Part, order: ReadonlyMap<unknown, number>): void {
  const { lanes, type } = step;
  if (lanes === undefined) return;
  const places = placesOf(lanes, order);
  if (places.length === 0 || !places.every((place, i) => place !== undefined && (i === 0 || place > places[i - 1]!))) {
    throw argumentError(`${at}.lanes`, "a list of aliases of lanes of the content, each once, in the order of the lanes", lanes);
  }
  if (type === "parallel" && places.length > 1) throw argumentError(`${at}.type`, "another shape than a fork or join bar for a step across lanes", type);
}

/**
 * Checks the lanes of a group (DD-076). An alias of no lane changes nothing
 * of the drawing, and in the united diagram of a difference the lanes of a
 * group may stand apart: both are let through.
 */
function checkGrouped(at: string, lanes: unknown, order: ReadonlyMap<unknown, number>, grouped: Set<number>): void {
  const places = new Set(placesOf(lanes, order).filter((place) => place !== undefined));
  if (places.size === 0) throw argumentError(at, "a list with the alias of at least one lane of the content", lanes);
  for (const place of places) {
    if (grouped.has(place)) throw argumentError(at, "a list of aliases of lanes that are in no other group", lanes);
    grouped.add(place);
  }
}

/**
 * Checks the content of a diagram that comes in from outside: its fields,
 * that every id and alias is there once, and that what an arrow, a step, or
 * a group names is there. One walk over the content.
 *
 * @param content - The content, as `parse` gives it
 * @throws RangeError for content that could not be drawn, or only wrongly
 */
export function checkContent(content: ParseResult): void {
  const whole = checkPart("content", "the content of a diagram, as parse gives it", content, WHOLE);
  const order = new Map<unknown, number>();
  checkList("content.lanes", whole.lanes, (at, entry) => {
    const { alias } = checkPart(at, "a lane", entry, LANE);
    if (order.has(alias)) throw argumentError(`${at}.alias`, "an alias that no other lane has", alias);
    order.set(alias, order.size);
  });
  const ids = new Set<unknown>();
  checkList("content.nodes", whole.nodes, (at, entry) => {
    const step = checkPart(at, "a step", entry, STEP);
    if (ids.has(step.id)) throw argumentError(`${at}.id`, "an id that no other step has", step.id);
    ids.add(step.id);
    if (!order.has(step.lane)) throw argumentError(`${at}.lane`, "the alias of a lane of the content", step.lane);
    checkCovered(at, step, order);
  });
  checkList("content.edges", whole.edges, (at, entry) => {
    const arrow = checkPart(at, "an arrow", entry, ARROW);
    for (const end of ["from", "to"]) if (!ids.has(arrow[end])) throw argumentError(`${at}.${end}`, "the id of a step of the content", arrow[end]);
  });
  const grouped = new Set<number>();
  checkList("content.groups", whole.groups ?? [], (at, entry) => checkGrouped(`${at}.lanes`, checkPart(at, "a group of lanes", entry, NAMED).lanes, order, grouped));
  checkList("content.phases", whole.phases ?? [], (at, entry) => checkPart(at, "a phase", entry, NAMED));
  checkList("content.legend", whole.legend ?? [], (at, entry) => checkPart(at, "an entry of the legend", entry, LEGEND_ENTRY));
}

/** Checks what a step's box leaves to be checked: the lines of its note (DD-078), and the parts of a step across lanes with what joins them (DD-124) */
function checkDrawnStep(at: string, step: Part): void {
  checkList(`${at}.noteLines`, step.noteLines ?? [], (paragraph, lines) => {
    if (!TEXTS.holds(lines)) throw argumentError(paragraph, TEXTS.allowed, lines);
  });
  if (step.parts == null) return;
  checkList(`${at}.parts`, step.parts, (part, box) => checkPart(part, "a box", box, DRAWN_PART));
  if ((step.parts as readonly unknown[]).length < 2) throw argumentError(`${at}.parts`, "a list of two boxes or more", step.parts);
  checkList(`${at}.joins`, step.joins, (join, box) => checkPart(join, "a box", box, BOX));
}

/** Checks the line of an arrow, from its first point to its last, and the box of its label */
function checkDrawnArrow(at: string, arrow: Part): void {
  checkPart(`${at}.from`, "a point", arrow.from, POINT);
  checkList(`${at}.waypoints`, arrow.waypoints, (bend, point) => checkPart(bend, "a point", point, POINT));
  checkPart(`${at}.to`, "a point", arrow.to, POINT);
  if (arrow.labelBox != null) checkPart(`${at}.labelBox`, "a box", arrow.labelBox, BOX);
}

/**
 * Checks the steps that an arrow names, where the drawing looks them up: the
 * arrows of an interactive drawing are followed from step to step, and the tag
 * of a connector shows a step's name. Elsewhere an arrow is its line alone.
 */
function checkNamed(at: string, arrow: Part, ids: ReadonlySet<unknown>, interactive: boolean): void {
  if (!interactive && !arrow.connector) return;
  const why = arrow.connector ? "whose name the tag of a connector shows" : "by which an interactive drawing follows its arrows";
  for (const end of ["source", "target"]) if (!ids.has(arrow[end])) throw argumentError(`${at}.${end}`, `the id of a step of the drawing, ${why}`, arrow[end]);
}

const A_DRAWING = "the drawing of a diagram, as layout gives it";

/** Checks the steps of a drawing, and gives their ids */
function checkDrawnSteps(nodes: unknown): ReadonlySet<unknown> {
  const ids = new Set<unknown>();
  checkList("drawing.nodes", nodes, (at, entry) => {
    const step = checkPart(at, "a step", entry, DRAWN_STEP);
    checkDrawnStep(at, step);
    ids.add(step.id);
  });
  return ids;
}

/**
 * Checks a drawing of which the steps alone are read: that it is an object,
 * and its steps as {@link checkDrawing} checks them.
 *
 * @param drawing - The drawing, as the layout gives it, or its steps alone
 * @throws RangeError for steps that could not be read
 */
export function checkSteps(drawing: Pick<LayoutResult, "nodes">): void {
  checkDrawnSteps(checkPart("drawing", A_DRAWING, drawing, {}).nodes);
}

/**
 * Checks a drawing that comes in from outside: that every place and size
 * that is written into the SVG is a finite number, every list is there, and
 * every word one that the drawing has. One walk over the drawing.
 *
 * @param drawing - The drawing, as the layout gives it
 * @param interactive - Whether it is to be drawn interactive, which needs the steps that the arrows name
 * @throws RangeError for a drawing that could not be written, or only as a broken SVG
 */
export function checkDrawing(drawing: LayoutResult, interactive = false): void {
  const whole = checkPart("drawing", A_DRAWING, drawing, DRAWN_WHOLE);
  checkList("drawing.lanes", whole.lanes, (at, entry) => checkPart(at, "a lane", entry, DRAWN_LANE));
  const ids = checkDrawnSteps(whole.nodes);
  checkList("drawing.edges", whole.edges, (at, entry) => {
    const arrow = checkPart(at, "an arrow", entry, ARROW);
    checkDrawnArrow(at, arrow);
    checkNamed(at, arrow, ids, interactive);
  });
  checkList("drawing.laneGroups", whole.laneGroups ?? [], (at, entry) => checkPart(at, "a group of lanes", entry, DRAWN_STRETCH));
  checkList("drawing.phases", whole.phases ?? [], (at, entry) => checkPart(at, "a phase", entry, DRAWN_STRETCH));
  checkList("drawing.legend", whole.legend ?? [], (at, entry) => checkPart(at, "an entry of the legend", entry, LEGEND_ENTRY));
  if (whole.title != null) checkPart("drawing.title", "a title", whole.title, DRAWN_TITLE);
}
