/**
 * The integrating part of the layout (DD-143): runs the parts, decides
 * whether another round is tried and with which hints, and chooses among
 * the drawings that came out. It computes no place and no line itself.
 *
 * One round places the diagram, makes the request to the routing, draws its
 * lines, places their labels, and finishes it. It is repeated with more
 * room while arrows conflict or a label has no place (DD-029, DD-066), with
 * narrower text to fit a width (DD-035), and for overview mode under two
 * settings, of which the smaller drawing is kept (DD-126). What differs
 * from round to round is said to placement in hints (DD-140). The lines of
 * the round that is drawn are evened with their labels in the end (DD-142).
 */

import type { LayoutResult, Mode, ParseResult } from "./types.js";
import type { Hint, Labels, LayoutOptions, Lines, Measured, Placed, Request, Whole } from "./forms.js";
import { ask } from "./asking.js";
import { PLAIN_SUMS, better, plainSums } from "./evaluation.js";
import { isWorkLimitError, linesMissing, route, workLimitError } from "./routing.js";
import { even, label, labelOnOneLine } from "./labelling.js";
import { keepPlans, place, roomier } from "./placement.js";
import type { KeptPlans } from "./placement.js";
import { finish, leastArea, withMarks, withTitle } from "./finishing.js";

/** Rounds tried, each with more room, while the drawing has a fault */
const MAX_ROUTING_ATTEMPTS = 6;

/**
 * Passes tried while arrows still run over each other: a dense single lane
 * can need a seventh (DD-113: about two thousand conflicts in the first
 * pass, a few in the sixth, none in the seventh)
 */
const MAX_CONFLICT_ATTEMPTS = 7;

/**
 * From this many rounds on that are certain to end with conflicts, they are
 * passed over (DD-154): fewer are the smallest ones, and cost little beside
 * the round that comes after them
 */
const MIN_ROUNDS_PASSED_OVER = 3;

/** Lines for each arrow that has to pass the narrowest place, tried in turn when room is added where it is missing (DD-154) */
const LINES_PER_ARROW = [1.1, 1.25, 1.5] as const;

/** The most room added where it is missing, in times of a round's (DD-154): about a thousand px on each side of a lane */
const MOST_ROOM = 64;

/** Wrap widths tried, relative to the normal one, to fit maxWidth (DD-035) */
const FIT_WRAP_RATIOS = [1, 0.8, 0.65, 0.5] as const;

/**
 * The orders by which one drawing is preferred to another (DD-143), each for
 * one choice. The better one of two is asked of the evaluation (DD-137);
 * where they are the same in it, the drawing that was there first stays.
 * A round is measured only as far as these orders read ({@link measuring}).
 */
export const ORDERS = {
  /** Of the rounds with more and more room: what the makers of the lines and the labels report, no measure of what is seen */
  room: ["reportedFaults"],
  /** Whether a narrower drawing may be taken at all: not for more arrows in conflict (DD-113) */
  sound: ["conflicts"],
  /** Of the drawings tried to fit a width */
  narrow: ["width"],
  /** Of overview mode's drawing and document mode's (DD-126) */
  small: ["area"],
} as const satisfies Readonly<Record<string, readonly (keyof Whole)[]>>;

/** An order for each choice. */
export type Orders = Readonly<Record<keyof typeof ORDERS, readonly (keyof Whole)[]>>;

/**
 * How much routing a drawing may have taken, in steps of the router's
 * search over all its passes, for another pass to be tried for the sake of
 * a label (DD-066). Counted in work, not in time, so the drawing is the
 * same on every machine. A diagram of thirty steps takes ten to a hundred
 * thousand steps a pass and never gets here; a dense one of a hundred takes
 * millions, and five more passes of those for one label are not worth a
 * minute. Arrows that share a stretch are always worth another pass.
 */
const LABEL_RETRY_WORK = 2_000_000;

/** Gives the sums of a drawing, with what its makers reported of it */
type Measure = (drawing: LayoutResult, said?: Pick<Whole, "conflicts" | "labelPenalty">) => Measured;

/** The parts of the tool that every layout is made with */
const NEEDED = { place, ask, route, label, even, finish, withTitle, withMarks, leastArea, plainSums };

/** What tells which room a drawing lacks, and gives it (DD-154) */
const FORESIGHT = { linesMissing, roomier };

/** What tells how the labels of a round would do with one line each (DD-156) */
const SECOND_LOOK = { labelOnOneLine };

/** The parts of the tool */
const PARTS = { ...NEEDED, ...FORESIGHT, ...SECOND_LOOK };

/** The parts that a layout is made with. They take and give plain data, so a test can put others in their place. */
export interface Parts extends Readonly<typeof NEEDED>, Readonly<Partial<typeof FORESIGHT>>, Readonly<Partial<typeof SECOND_LOOK>> {
  /**
   * The door for a full evaluation, which looks at the lines too. The tool has
   * none: a round is measured by the plain sums, since the orders read no
   * others. The full evaluation stands beside the tool, with its tests
   * (`evaluate` in test/evaluation.js, DD-147). An order that names a measure
   * outside the plain sums, such as the corners, needs it handed in here
   */
  readonly evaluate?: Measure;
}

/** What is to be drawn, as the entrance of the layout has made it out. */
export interface Task {
  /** The content, its lanes in their order */
  readonly content: ParseResult;
  readonly mode: Mode;
  /** The options, with the defaults of the mode */
  readonly settings: LayoutOptions;
  /** Other options, under which the diagram is drawn too where that may come out smaller: document mode's, for overview mode (DD-126) */
  readonly rival?: LayoutOptions;
  /** The most work that the routing may take (DD-073) */
  readonly maxWork: number;
  /** Work up to which a round is tried again for a label (default 2,000,000, DD-066) */
  readonly labelRetryWork?: number;
}

/** The routing one drawing took, over all its passes (DD-066). */
export interface LayoutEffort {
  /** Passes of the router: the first, the retries with more room, the width fits */
  passes: number;
  /** Steps of the router's search in all of them */
  work: number;
}

/** An effort being counted, with the work up to which labels are retried, and the most it may come to (DD-073). */
interface Effort extends LayoutEffort {
  readonly labelRetryWork: number;
  readonly maxWork: number;
}

/**
 * How the rounds are measured: in full where an order reads a sum that needs
 * a look at the lines, else by the sums that need none, since the look takes
 * up to a few hundredths of the time of a layout.
 *
 * @throws RangeError when an order reads such a sum and no full evaluation is handed in
 */
function measuring(parts: Parts, orders: Orders): Measure {
  const { evaluate, plainSums } = parts;
  const plain: readonly (keyof Whole)[] = PLAIN_SUMS;
  for (const [name, order] of Object.entries(orders)) {
    const beyond = order.find((sum) => !plain.includes(sum));
    if (beyond === undefined) continue;
    // Without it every round would be the same in this sum, and the order would choose nothing without a word
    if (!evaluate) throw new RangeError(`The order '${name}' reads '${beyond}', which is none of the plain sums (${plain.join(", ")}): it needs a full evaluation, handed in as 'evaluate' with the parts`);
    return evaluate;
  }
  return (drawing, said) => ({ whole: plainSums(drawing, said) });
}

/** What all rounds of one drawing share */
interface Run {
  readonly content: ParseResult;
  readonly parts: Parts;
  readonly orders: Orders;
  /** Measures a drawing as far as the orders read */
  readonly measure: Measure;
  readonly effort: Effort;
  /** What placement keeps from round to round, handed to every call of it and never looked into (DD-150) */
  readonly kept: KeptPlans;
}

/**
 * Draws a diagram: runs the parts as often as needed, and gives the drawing
 * that was chosen.
 *
 * @param task - The content, the settings, and the work allowed
 * @param parts - The parts to run (default: those of the tool)
 * @param orders - The orders to choose by (default: {@link ORDERS})
 * @returns The finished diagram, and the routing that it took
 * @throws SwimlaneProcessingError (LayoutError) when the work allowed does not give one drawing
 * @throws RangeError when an order names a measure outside the plain sums and the parts have no full evaluation
 */
export function integrate(task: Task, parts: Parts = PARTS, orders: Orders = ORDERS): { result: LayoutResult; effort: LayoutEffort } {
  const { content, mode, settings, rival, maxWork, labelRetryWork = LABEL_RETRY_WORK } = task;
  const effort: Effort = { passes: 0, work: 0, labelRetryWork, maxWork };
  const run: Run = { content, parts, orders, measure: measuring(parts, orders), effort, kept: keepPlans(content) };
  try {
    const chosen = rival ? smallerOfTwo(run, settings, rival) : fittedToWidth(run, settings);
    // The chosen round alone is evened, and gets its title and its marks after that
    const drawing = titled(run, evened(run, chosen), chosen.settings);
    return { result: parts.withMarks(drawing, content, mode), effort: { passes: effort.passes, work: effort.work } };
  } catch (e) {
    // A search knows only what the ones before it left of the work; the error names the limit as given (DD-073)
    if (isWorkLimitError(e)) throw workLimitError(maxWork);
    throw e;
  }
}

/** One round of the layout: what the parts gave, as plain data, and the sums of its drawing that the orders read. */
interface Round {
  readonly settings: LayoutOptions;
  readonly placed: Placed;
  /** What was drawn between the steps; null for a diagram without steps, of which nothing is asked */
  readonly drawn: { readonly request: Request; readonly lines: Lines; readonly labels: Labels } | null;
  /** The finished diagram, without its title and its lines not evened yet */
  readonly result: LayoutResult;
  readonly measures: Measured;
}

/** Runs the parts once: places the diagram, draws its arrows with the work that is left, places their labels, finishes, and measures. */
function oneRound({ content, parts, measure, effort, kept }: Run, settings: LayoutOptions, hints: readonly Hint[]): Round {
  const placed = parts.place(content, settings, hints, kept);
  if (content.nodes.length === 0) {
    const result = parts.finish(placed, null, content);
    return { settings, placed, drawn: null, result, measures: measure(result, { conflicts: 0, labelPenalty: 0 }) };
  }
  const request = parts.ask(placed, content);
  const lines = routed(request, parts, effort);
  const labels = parts.label(request, lines, content, placed, settings);
  const result = parts.finish(placed, { lines: lines.lines, boxes: labels.boxes }, content);
  const measures = measure(result, { conflicts: lines.conflicts, labelPenalty: labels.penalty });
  return { settings, placed, drawn: { request, lines, labels }, result, measures };
}

/** The lines, within the work that is left. A search that is cut short took all of it. */
function routed(request: Request, parts: Parts, effort: Effort): Lines {
  const left = effort.maxWork - effort.work;
  try {
    const lines = parts.route(left === Infinity ? request : { ...request, limit: left });
    effort.passes++;
    effort.work += lines.work;
    return lines;
  } catch (e) {
    if (isWorkLimitError(e)) effort.work += left;
    throw e;
  }
}

/**
 * The drawing of a round with its lines evened about the boundaries of the
 * lanes (DD-129, DD-142). It has the same size and boxes, so only the round
 * that is drawn in the end needs it.
 */
function evened({ content, parts }: Run, { settings, placed, drawn, result }: Round): LayoutResult {
  // Lines that share a stretch against the rules stay as they are
  if (drawn === null || drawn.lines.conflicts > 0) return result;
  const { request, lines, labels } = drawn;
  const moved = parts.finish(placed, parts.even(request, lines, labels, content, placed, settings), content);
  // A label at the very edge that would need a larger drawing is not worth one
  const same = moved.width === result.width && moved.height === result.height && moved.offsetX === result.offsetX && moved.offsetY === result.offsetY;
  return same ? moved : result;
}

/** A finished diagram with the visible title of the content above it. */
function titled({ content: { title }, parts }: Run, result: LayoutResult, settings: LayoutOptions): LayoutResult {
  return title === undefined ? result : parts.withTitle(result, title, settings);
}

/**
 * The layout of overview mode, never larger in area than document mode's
 * (DD-126): where its own comes out larger, document mode's is drawn.
 *
 * Both are placed, and the smaller one is routed. Arrows, labels, and
 * passes with more room only add to the size a layout has when its steps
 * are placed, so the other one is routed too only where that size lies
 * below what was drawn first.
 *
 * @param run - The content, the parts, and the routing done: that of both where both are routed
 * @param own - The options with the defaults of overview mode
 * @param asked - The options as given: document mode sets no defaults
 */
function smallerOfTwo(run: Run, own: LayoutOptions, asked: LayoutOptions): Round {
  const { content, parts, orders, effort, kept } = run;
  const [mine, other] = [own, asked].map((settings) => {
    const placed = parts.place(content, settings, [], kept);
    // A width to fit wraps the text narrower than placed here: such a layout is known when it is made
    return { settings, placed, least: settings.maxWidth === undefined ? parts.leastArea(placed, content, settings) : 0 };
  });
  // Nothing to pack or to wrap otherwise: the two are one drawing
  if (own.maxWidth === undefined && content.nodes.length > 0 && asData([mine.placed]) === asData([other.placed])) return fittedToWidth(run, own);
  const [first, second] = mine.least <= other.least ? [mine, other] : [other, mine];
  // The title is a part of what is compared: above a narrow drawing it takes more lines
  const withItsTitle = (round: Round): Round => {
    const result = titled(run, round.result, round.settings);
    return result === round.result ? round : { ...round, measures: run.measure(result) };
  };
  const drawn = withItsTitle(fittedToWidth(run, first.settings));
  // Of two as large as each other, overview mode's own is drawn
  const area = drawn.measures.whole.area ?? Infinity;
  if (first === mine ? area <= second.least : area < second.least) return drawn;
  // Counted by itself, so that it is tried again for its labels (DD-066) as if it were made alone
  const more: Effort = { ...effort, passes: 0, work: 0, maxWork: effort.maxWork - effort.work };
  let rival: Round;
  try {
    rival = withItsTitle(fittedToWidth({ ...run, effort: more }, second.settings));
  } catch (e) {
    // The work allowed is used up (DD-073): the drawing that is there is the one
    if (isWorkLimitError(e)) return drawn;
    throw e;
  } finally {
    effort.passes += more.passes;
    effort.work += more.work;
  }
  const [ours, documents] = first === mine ? [drawn, rival] : [rival, drawn];
  // A drawing that fits the width asked for is not given up for one that does not
  if (fits(ours, own.maxWidth) !== fits(documents, own.maxWidth)) return fits(ours, own.maxWidth) ? ours : documents;
  return prefers(documents, ours, orders.small) ? documents : ours;
}

/** Placed diagrams as text: two that read the same are the same places. */
function asData(placed: readonly Placed[]): string {
  return JSON.stringify(placed);
}

/** Whether the first drawing is better than the second in an order. */
function prefers(a: Round, b: Round, order: readonly (keyof Whole)[]): boolean {
  return better(a.measures, b.measures, order).verdict === "better";
}

/** Whether a drawing, with anything left of the first lane, is as narrow as asked; any is when nothing is asked. */
function fits({ measures }: Round, maxWidth: number | undefined): boolean {
  return maxWidth === undefined || (measures.whole.width ?? 0) <= maxWidth;
}

/**
 * Lays out with resolved options, wrapping narrower until the drawing fits
 * `maxWidth` (DD-035).
 */
function fittedToWidth(run: Run, settings: LayoutOptions): Round {
  const { content, parts, orders, kept } = run;
  const { maxWidth } = settings;
  const first = bestOfRounds(run, settings, []);
  if (fits(first, maxWidth)) return first;
  // Too wide: wrap text narrower and tighten the lanes, step by step
  let best = first;
  // A step that places everything as before draws what is drawn already. The
  // lanes' padding can hide behind a wide title until there is more room, so
  // the places with the most room count too
  const ground = (hints: readonly Hint[]): string => asData([parts.place(content, settings, hints, kept), parts.place(content, settings, [...hints, { ask: "room", times: MAX_CONFLICT_ATTEMPTS - 1 }], kept)]);
  const tried = new Set([ground([])]);
  for (const share of FIT_WRAP_RATIOS) {
    const hints: readonly Hint[] = [{ ask: "narrow", share }];
    const places = ground(hints);
    if (tried.has(places)) continue;
    tried.add(places);
    let tighter: Round;
    try {
      tighter = bestOfRounds(run, settings, hints);
    } catch (e) {
      // The work allowed is used up (DD-073): the narrowest drawing so far that is as free of conflicts as the first is the one
      if (isWorkLimitError(e)) break;
      throw e;
    }
    // A drawing that fits but has arrows over each other where the first had
    // fewer is not the one: narrower ones may still come out clean (DD-113)
    if (prefers(first, tighter, orders.sound)) continue;
    if (prefers(tighter, best, orders.narrow)) best = tighter;
    if (fits(best, maxWidth)) return best;
  }
  return best;
}

const conflicts = ({ drawn }: Round): number => drawn?.lines.conflicts ?? 0;

const penalty = ({ drawn }: Round): number => drawn?.labels.penalty ?? 0;

/**
 * Draws a diagram, again with more room while arrows conflict or a label
 * has no place.
 *
 * Where a drawing has fewer lines than arrows that must pass each other, the
 * rounds that still lack some are known to end with conflicts (DD-154). They
 * are passed over as long as a later one comes out clean, and where none
 * does, room is added in the one direction that lacks it. Every drawing that
 * the rounds one by one give without a conflict stays the same.
 *
 * Where the second lines of long labels cost a label its place in the first
 * round, the diagram is drawn with one line for every label instead
 * ({@link firstOnOneLine}), its rounds as they always were (DD-156).
 *
 * @param begun - The first round, where it is made already
 */
function bestOfRounds(run: Run, settings: LayoutOptions, hints: readonly Hint[], begun?: Round): Round {
  const { orders, effort } = run;
  const done = new Map<number, Round>(begun ? [[0, begun]] : []);
  const round = (times: number): Round => {
    const made = done.get(times) ?? oneRound(run, settings, times === 0 ? hints : [...hints, { ask: "room", times }]);
    done.set(times, made);
    return made;
  };
  const measured = new Map<Round, Measured>();
  /** The sums of a round with one line for every long label (DD-156): the rounds with more room are tried and chosen by these */
  const onOneLine = (made: Round): Measured => {
    const sums = measured.get(made) ?? withOneLine(run, made);
    measured.set(made, sums);
    return sums;
  };
  const betterOnOneLine = (a: Round, b: Round): boolean => better(onOneLine(a), onOneLine(b), orders.room).verdict === "better";
  /**
   * The best round made so far; of two as good, the one with less room. It
   * is chosen as if every long label had one line, and then the first round is
   * taken that is as good with two lines as the chosen one is with one: two
   * lines may save rounds, and buy none that one line would not be given
   */
  const bestMade = (): Round => {
    const rounds = [...done].sort(([a], [b]) => a - b).map(([, made]) => made);
    const chosen = rounds.reduce((best, wider) => (betterOnOneLine(wider, best) ? wider : best));
    const sooner = rounds.slice(0, rounds.indexOf(chosen)).find((made) => better(onOneLine(chosen), made.measures, orders.room).verdict !== "better");
    return sooner ?? chosen;
  };
  const first = round(0);
  let aimed: Round | null = null;
  try {
    const plain = firstOnOneLine(run, first, settings, hints);
    if (plain) return bestOfRounds(run, settings, [...hints, ONE_LINE], plain);
    const passed = conflicts(first) > 0 ? roundsInVain(run, first, settings, hints) : 0;
    if (passed >= MIN_ROUNDS_PASSED_OVER) {
      let times = passed + 1;
      while (times < MAX_CONFLICT_ATTEMPTS && conflicts(round(times)) > 0) times++;
      if (times < MAX_CONFLICT_ATTEMPTS && penalty(round(times)) === 0) return round(times);
      if (times === MAX_CONFLICT_ATTEMPTS) aimed = roomWhereMissing(run, first, settings, hints);
      if (aimed && conflicts(aimed) === 0) return aimed;
    }
    let best = first;
    // A first round without a fault is the drawing, whatever one line would report of it
    const faulty = conflicts(first) > 0 || penalty(first) > 0;
    for (let times = 1; faulty && times < (conflicts(best) > 0 ? MAX_CONFLICT_ATTEMPTS : MAX_ROUTING_ATTEMPTS) && (conflicts(best) > 0 || (onOneLine(best).whole.labelPenalty ?? 0) > 0); times++) {
      // For a label, more room is tried only while the drawing has cost little (DD-066)
      if (conflicts(best) === 0 && effort.work >= effort.labelRetryWork) break;
      const wider = round(times);
      // Keep the best attempt; more room may only help after a few steps
      if (betterOnOneLine(wider, best)) best = wider;
    }
    if (conflicts(best) > 0) aimed ??= roomWhereMissing(run, first, settings, hints);
  } catch (e) {
    // The work allowed is used up (DD-073): the best drawing so far is the one
    if (!isWorkLimitError(e)) throw e;
  }
  const best = bestMade();
  return aimed && prefers(aimed, best, orders.sound) ? aimed : best;
}

/** The hint for one line for every label */
const ONE_LINE: Hint = { ask: "oneLine" };

/**
 * The first round of a drawing again with one line for every label, where
 * that is the round to go on from (DD-156). Two lines are there to save
 * room: where the first round leaves a label without a clear place and the
 * same round with one line for every label reports less, the second lines
 * have cost a place, and the rounds with more room would pay for them.
 *
 * It is asked once, of a first round without a conflict, and like every
 * other pass for the sake of a label only while the drawing has cost little
 * (DD-066). Parts without the second look at labels write them one way. A
 * drawing that is made narrower to fit a width keeps its second lines: one
 * line for every label moves lanes apart, and this rule does not read the
 * width.
 *
 * @returns That round, or null where the drawing goes on as it is
 */
function firstOnOneLine(run: Run, first: Round, settings: LayoutOptions, hints: readonly Hint[]): Round | null {
  const { content, parts, orders, effort, kept } = run;
  if (!parts.labelOnOneLine || hints.some((hint) => hint.ask === "oneLine" || hint.ask === "narrow")) return null;
  if (conflicts(first) > 0 || penalty(first) === 0 || effort.work >= effort.labelRetryWork) return null;
  const plain = [...hints, ONE_LINE];
  // Where no label is long, or the room for the labels moves no step, it is the same placement: the second look at its labels says the rest
  const { oneLineLabels, ...placed } = parts.place(content, settings, plain, kept);
  if (asData([placed]) === asData([first.placed])) return null;
  const made = oneRound(run, settings, plain);
  return prefers(made, first, orders.room) ? made : null;
}

/** The sums of a round as they would be with one line for every long label; its own where no label is long or the parts have no second look. */
function withOneLine({ content, parts, measure }: Run, { settings, placed, drawn, result, measures }: Round): Measured {
  if (!drawn || !parts.labelOnOneLine) return measures;
  const labels = parts.labelOnOneLine(drawn.request, drawn.lines, content, placed, settings, drawn.labels);
  return labels === drawn.labels ? measures : measure(result, { conflicts: drawn.lines.conflicts, labelPenalty: labels.penalty });
}

/** How many of the rounds after the first are certain to end with conflicts, one after the other, for want of lines. */
function roundsInVain({ content, parts, kept }: Run, first: Round, settings: LayoutOptions, hints: readonly Hint[]): number {
  const { linesMissing } = parts;
  if (!linesMissing || !first.drawn) return 0;
  const lacks = (request: Request): boolean => {
    const { down, across } = linesMissing(request);
    return down > 0 || across > 0;
  };
  if (!lacks(first.drawn.request)) return 0;
  let times = 1;
  while (times < MAX_CONFLICT_ATTEMPTS && lacks(parts.ask(parts.place(content, settings, [...hints, { ask: "room", times }], kept), content))) times++;
  return times - 1;
}

/**
 * Draws a diagram with as much room between its lanes, or its rows, as the
 * arrows that must pass each other there need, and with no more in the
 * direction that has enough: that would only make the drawing and every
 * search larger (DD-154).
 *
 * @returns The first such drawing without a conflict, else the one with the fewest; null where no line is missing
 */
function roomWhereMissing(run: Run, first: Round, settings: LayoutOptions, hints: readonly Hint[]): Round | null {
  const { content, parts, orders, kept } = run;
  const { linesMissing, roomier } = parts;
  // A drawing made narrower to fit a width is not widened again
  if (!linesMissing || !roomier || !first.drawn || hints.some((hint) => hint.ask === "narrow")) return null;
  const lacking = linesMissing(first.drawn.request);
  let best: Round | null = null;
  let tried = "";
  for (const share of LINES_PER_ARROW) {
    const missing = (between: { lanes: number; rows: number }): ReturnType<typeof linesMissing> =>
      linesMissing(parts.ask(parts.place(content, roomier(settings, between), hints, kept), content), share);
    const lanes = lacking.down > 0 ? leastTimes((times) => missing({ lanes: times, rows: 0 }).down <= 0) : 0;
    const rows = lacking.across > 0 ? leastTimes((times) => missing({ lanes: 0, rows: times }).across <= 0) : 0;
    if (lanes === null || rows === null || lanes + rows === 0) return best;
    if (tried === `${lanes} ${rows}`) continue;
    tried = `${lanes} ${rows}`;
    let made: Round;
    try {
      made = oneRound(run, roomier(settings, { lanes, rows }), hints);
    } catch (e) {
      // The work allowed is used up (DD-073)
      if (isWorkLimitError(e)) return best;
      throw e;
    }
    if (best === null || prefers(made, best, orders.sound)) best = made;
    if (conflicts(best) === 0) break;
  }
  return best;
}

/** The least number from 1 to {@link MOST_ROOM} that is enough, when more is never less so; null where none is. */
function leastTimes(isEnough: (times: number) => boolean): number | null {
  let enough = 1;
  while (!isEnough(enough)) {
    enough *= 2;
    if (enough > MOST_ROOM) return null;
  }
  let short = enough / 2;
  while (enough - short > 1) {
    const middle = Math.floor((enough + short) / 2);
    if (isEnough(middle)) enough = middle;
    else short = middle;
  }
  return enough;
}
