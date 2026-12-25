/**
 * The scenarios of a diagram (DD-088): the courses of events it describes,
 * one answer at every decision they meet. A scenario takes one arrow out of
 * each decision it reaches; every other step sends the work on along all
 * its arrows (parallel work), and so does a fork bar; a way back (an arrow
 * that returns to a step on the way to it) is taken at most once in each
 * pass of the loops around it, and loops that cross count as one, so every
 * scenario is finite. Lines without a head (`---`) are no ways.
 *
 * Besides the list, a small set of scenarios that takes every answer of
 * every decision that some scenario takes (a covering set: a test plan),
 * found greedily without the list. Both are bounded (DD-073): the list by a
 * number of scenarios, and the reading of the flow, the list, and the
 * covering set each by an amount of work.
 */

import type { Locale } from "./accessibility.js";
import { stepNumbers } from "./metrics.js";
import type { ParseResult } from "./types.js";
import { checkChoice, checkNumber, checkSwitch, LOCALES, stated } from "./options.js";

/** Options of {@link listScenarios}. */
export interface ScenarioOptions {
  /** Most scenarios listed (default 1000); the covering set is found beyond it */
  readonly maxScenarios?: number;
  /**
   * Most work for each of three parts: reading the flow, the list, and the
   * covering set; counted in arrows followed and steps copied (default
   * 1,000,000, a fraction of a second)
   */
  readonly maxWork?: number;
}

/** One answer of a scenario: the arrow it takes out of a decision. */
export interface ScenarioAnswer {
  /** The decision's ID, "ALIAS:Name" */
  readonly decision: string;
  /** The arrow's label; null for an arrow without one */
  readonly label: string | null;
  /** The ID of the step the arrow leads to */
  readonly to: string;
  /** Where the decision stands in the scenario's `steps` (a decision met twice answers twice) */
  readonly step: number;
}

/** One step of a scenario, each time it is reached. */
export interface ScenarioStep {
  /** The step's ID, "ALIAS:Name" */
  readonly id: string;
  /**
   * The parallel part the step is in: "" outside parallel work; "a", "b",
   * ... for the arrows out of a step that sends the work on along several,
   * in the order written; "a.b" for parallel work inside part "a"
   */
  readonly branch: string;
}

/** One course of events: one answer at every decision it meets. */
export interface Scenario {
  /** The ID of the step it starts at */
  readonly start: string;
  /** The answers, in the order of the steps */
  readonly answers: readonly ScenarioAnswer[];
  /** The steps in the order of the flow: a part after a fork in full before the next one, a join after all its parts */
  readonly steps: readonly ScenarioStep[];
}

/** Result of {@link listScenarios}. */
export interface ScenarioListing {
  /** The scenarios, start by start in the order written, the first answers written first */
  readonly scenarios: readonly Scenario[];
  /** A small set of scenarios that takes every answer that some scenario takes (at least one scenario where any exists) */
  readonly cover: readonly Scenario[];
  /** False when a limit cut the list: there are more scenarios than `scenarios` holds */
  readonly complete: boolean;
  /** False when the limit on work cut the covering set: some answers may be in none of its scenarios */
  readonly coverComplete: boolean;
}

const DEFAULT_MAX_SCENARIOS = 1000;
const DEFAULT_MAX_WORK = 1_000_000;

/** An arrow of the flow, out of its first step */
interface Arrow {
  readonly to: number;
  readonly label: string | null;
  /** Index of the way back this arrow is, or -1 for an arrow forward */
  back: number;
}

/** The diagram as the scenarios read it */
interface Flow {
  readonly ids: readonly string[];
  readonly decision: readonly boolean[];
  /** The arrows out of each step, in the order written */
  readonly out: readonly (readonly Arrow[])[];
  /** For each step, the ways back that stay taken there ({@link roundsOf}), ascending */
  readonly rounds: readonly (readonly number[])[];
  /** For each way back, how many knots hold its own ({@link roundsOf}) */
  readonly depth: readonly number[];
  /** Whether several outermost loops of some knot share it */
  readonly cross: boolean;
  /** Whether arrows lead from the step to an end: a step without arrows out */
  readonly ending: ReadonlySet<number>;
  readonly starts: readonly number[];
}

/** Work left; spending past it throws {@link CUT} */
interface Budget {
  left: number;
}

/** Thrown when a budget is spent */
const CUT: unique symbol = Symbol("work limit");

function spend(budget: Budget, amount: number): void {
  budget.left -= amount;
  if (budget.left < 0) throw CUT;
}

/**
 * The steps reached from some steps along the given ways, the seeds among
 * them: the work is that of the steps reached, not of all steps.
 *
 * @param next - The steps a step leads to
 */
function reached(seeds: readonly number[], next: (step: number) => readonly number[], budget: Budget): Set<number> {
  const seen = new Set(seeds);
  for (const step of seen) {
    const following = next(step);
    spend(budget, 1 + following.length);
    for (const s of following) seen.add(s);
  }
  return seen;
}

/**
 * The ways of a diagram: for each step (in the order of `diagram.nodes`),
 * the arrows out of it in the order written, each with the index of the
 * step it leads to and its label. Lines without a head (`---`) are no ways;
 * a two-way arrow runs from its first step to its second, as in DD-085;
 * arrows with one label to one step (in other lines) are one way.
 * Internal: shared with the policy checks (DD-089), which read a way as the
 * scenarios do.
 *
 * @internal
 * @param diagram - A parsed diagram
 * @returns The arrows out of each step
 */
export function waysOut(diagram: ParseResult): { readonly to: number; readonly label: string | null }[][] {
  const index = new Map(diagram.nodes.map((n, i) => [n.id, i]));
  const out: { to: number; label: string | null }[][] = diagram.nodes.map(() => []);
  for (const edge of diagram.edges) {
    if (edge.heads === "none") continue;
    const ways = out[index.get(edge.from)!];
    const to = index.get(edge.to)!;
    // Arrows that differ only in their line ("-->" and "..>") are one way: a decision's one answer, not two alike scenarios
    if (ways.some((w) => w.to === to && w.label === edge.label)) continue;
    ways.push({ to, label: edge.label });
  }
  return out;
}

/**
 * The flow of a diagram: its arrows (as {@link waysOut} gives them), its
 * starts, its ways back, and the loop of each.
 *
 * Starts: the steps of type start; without one, the steps nothing leads
 * to; without those, the first step written. Ways back: the arrows that a
 * depth-first walk from the starts (then from every other step), arrows in
 * the order written, finds returning to a step on its way; for a loop with
 * one way in these are the arrows into a step that lies on every way to
 * their first step, whatever the order. The loop of a way back from X to Y:
 * the steps on a way from Y to X without ways back.
 */
function flowOf(diagram: ParseResult, budget: Budget): Flow {
  const ids = diagram.nodes.map((n) => n.id);
  const out: Arrow[][] = waysOut(diagram).map((arrows) => arrows.map((a) => ({ ...a, back: -1 })));
  const ledTo = ids.map(() => false);
  out.forEach((arrows, from) => {
    for (const a of arrows) if (a.to !== from) ledTo[a.to] = true;
  });
  spend(budget, diagram.edges.length + ids.length);
  const typed = ids.flatMap((_, i) => (diagram.nodes[i].type === "start" ? [i] : []));
  const loose = ids.flatMap((_, i) => (ledTo[i] ? [] : [i]));
  const starts = typed.length > 0 ? typed : loose.length > 0 ? loose : ids.length > 0 ? [0] : [];

  // Ways back: arrows to a step still on the walk's way
  const state = ids.map(() => 0);
  const backs: { from: number; to: number }[] = [];
  for (const root of [...starts, ...ids.keys()]) {
    if (state[root] !== 0) continue;
    const work: { step: number; arrow: number }[] = [{ step: root, arrow: 0 }];
    state[root] = 1;
    while (work.length > 0) {
      const top = work[work.length - 1];
      const arrow = out[top.step][top.arrow++];
      if (arrow === undefined) {
        state[top.step] = 2;
        work.pop();
        continue;
      }
      spend(budget, 1);
      if (state[arrow.to] === 1) {
        arrow.back = backs.length;
        backs.push({ from: top.step, to: arrow.to });
      } else if (state[arrow.to] === 0) {
        state[arrow.to] = 1;
        work.push({ step: arrow.to, arrow: 0 });
      }
    }
  }

  const before: number[][] = ids.map(() => []);
  out.forEach((arrows, from) => {
    for (const a of arrows) before[a.to].push(from);
  });
  const { rounds, depth, cross } = roundsOf(out, backs, budget);
  const ending = reached([...ids.keys()].filter((s) => out[s].length === 0), (s) => before[s], budget);
  return { ids, decision: diagram.nodes.map((n) => n.type === "decision"), out, rounds, depth, cross, ending, starts };
}

/**
 * For each step, the ways back that stay taken there, ascending: its round.
 *
 * The loop of a way back from X to Y: the steps on a way from Y to X without
 * ways back. A loop is inside another that Y is a later step of, or that
 * begins at Y too and holds all its steps and more. A knot: steps that lead
 * around to each other. The ways back of its outermost loops (inside no other
 * loop of the knot: one, or several that cross) stay taken in the whole knot.
 * Without these arrows the knot falls apart into smaller ones, which are read
 * in the same way.
 *
 * So no course comes back to a step with the same ways back taken. The steps
 * between lie in a smallest knot, and one of its outermost ways back is among
 * the arrows between: without them they would lie in a smaller knot. That way
 * back stays taken in all of the knot, so it was not free to be taken.
 */
function roundsOf(out: readonly (readonly Arrow[])[], backs: readonly { readonly from: number; readonly to: number }[], budget: Budget): { rounds: number[][]; depth: number[]; cross: boolean } {
  const into: { readonly from: number; readonly back: number }[][] = out.map(() => []);
  out.forEach((arrows, from) => {
    for (const a of arrows) into[a.to].push({ from, back: a.back });
  });
  /** The steps on a way from Y to X along the arrows that are free, inside `within` */
  const between = (back: { readonly from: number; readonly to: number }, free: (way: number) => boolean, within?: ReadonlySet<number>): Set<number> => {
    const after = reached([back.to], (s) => out[s].flatMap((a) => ((a.back < 0 || free(a.back)) && within?.has(a.to) !== false ? [a.to] : [])), budget);
    const leading = reached([back.from], (s) => into[s].flatMap((a) => ((a.back < 0 || free(a.back)) && within?.has(a.from) !== false ? [a.from] : [])), budget);
    return new Set([...after].filter((s) => leading.has(s)));
  };
  // Each loop is found in the first knot that has several, so that the steps outside cost nothing
  const loops: ReadonlySet<number>[] = [];
  const isInside = (v: number, w: number): boolean => {
    spend(budget, 1);
    if (backs[v].to !== backs[w].to) return loops[w].has(backs[v].to);
    return loops[v].size < loops[w].size && [...loops[v]].every((s) => loops[w].has(s));
  };

  const rounds: number[][] = out.map(() => []);
  // The outermost ways back of the knots read so far: no arrows of the knots inside
  const outer = backs.map(() => false);
  const depths = backs.map(() => 0);
  let cross = false;
  const work: { readonly within?: ReadonlySet<number>; readonly ways: readonly number[]; readonly depth: number }[] = [{ ways: [...backs.keys()], depth: 0 }];
  while (work.length > 0) {
    const { within, ways, depth } = work.pop()!;
    if (ways.length === 0) continue;
    // The knot of the first way back, and the others in it
    const knot = between(backs[ways[0]], (w) => !outer[w], within);
    const inKnot = ways.filter((w) => knot.has(backs[w].from) && knot.has(backs[w].to));
    if (inKnot.length > 1) for (const w of inKnot) loops[w] ??= between(backs[w], () => false, knot);
    const outermost = inKnot.filter((v) => !inKnot.some((w) => w !== v && isInside(v, w)));
    spend(budget, outermost.length * knot.size);
    cross ||= outermost.length > 1;
    for (const w of outermost) {
      outer[w] = true;
      depths[w] = depth;
      for (const s of knot) rounds[s].push(w);
    }
    work.push({ within, ways: ways.filter((w) => !inKnot.includes(w)), depth }, { within: knot, ways: inKnot.filter((w) => !outer[w]), depth: depth + 1 });
  }
  for (const ways of rounds) ways.sort((a, b) => a - b);
  return { rounds, depth: depths, cross };
}

/** One way on from a visit: the arrow's index and the visit it leads to */
interface Way {
  readonly arrow: number;
  readonly step: number;
  readonly ways: readonly number[];
}

/** A visit's key: its step, and the ways back that stay taken there: its pass */
function keyOf(step: number, ways: readonly number[]): string {
  return `${step}:${ways.join(",")}`;
}

/**
 * The ways on from a visit: every arrow out of its step but a way back
 * already taken in this pass. The visit an arrow leads to keeps the ways
 * back taken that stay taken there, and the arrow itself when it is one.
 */
function waysOn(flow: Flow, step: number, ways: readonly number[], budget: Budget): Way[] {
  const result: Way[] = [];
  flow.out[step].forEach((arrow, i) => {
    if (arrow.back >= 0 && ways.includes(arrow.back)) return;
    // A way back starts the loops inside its own anew: their ways back, deeper than it, are free again
    const taken = arrow.back >= 0 ? [...ways.filter((w) => flow.depth[w] <= flow.depth[arrow.back]), arrow.back] : ways;
    const rounds = flow.rounds[arrow.to];
    spend(budget, 1 + rounds.length);
    result.push({ arrow: i, step: arrow.to, ways: rounds.filter((w) => taken.includes(w)) });
  });
  return result;
}

/**
 * Every visit that a scenario could reach, with every way on, and whether
 * a visit leads on to an end. The visits are finite: a step, and a set of
 * the ways back that stay taken there; none leads around to itself.
 */
interface Visits {
  readonly index: Map<string, number>;
  readonly all: readonly { readonly step: number; readonly ways: readonly number[]; readonly on: readonly Way[] }[];
  readonly alive: ReadonlySet<number>;
}

function visitsOf(flow: Flow, budget: Budget): Visits {
  const index = new Map<string, number>();
  const all: { step: number; ways: readonly number[]; on: Way[] }[] = [];
  const add = (step: number, ways: readonly number[]): number => {
    const key = keyOf(step, ways);
    let at = index.get(key);
    if (at === undefined) {
      at = all.length;
      index.set(key, at);
      all.push({ step, ways, on: [] });
    }
    return at;
  };
  for (const start of flow.starts) add(start, []);
  const before: number[][] = [];
  for (let k = 0; k < all.length; k++) {
    all[k].on = waysOn(flow, all[k].step, all[k].ways, budget);
    for (const way of all[k].on) {
      const to = add(way.step, way.ways);
      (before[to] ??= []).push(k);
    }
  }
  const ends = [...all.keys()].filter((k) => flow.out[all[k].step].length === 0);
  return { index, all, alive: reached(ends, (k) => before[k] ?? [], budget) };
}

/** Whether a way on leads to an end of the diagram, in the pass it leads to */
type LeadsToEnd = (way: Way, budget: Budget) => boolean;

/** {@link LeadsToEnd} from all the visits, read once */
function readAhead(visits: Visits): LeadsToEnd {
  return (way) => visits.alive.has(visits.index.get(keyOf(way.step, way.ways))!);
}

/**
 * {@link LeadsToEnd} for a flow with too many visits to read them all (each
 * order of a dozen loops that begin at one step has visits of its own): the
 * visits after a way, nearest first, until an end; what it finds is kept.
 */
function searchAhead(flow: Flow): LeadsToEnd {
  const known = new Map<string, boolean>();
  return (way, budget) => {
    const found = [{ step: way.step, ways: way.ways, from: -1 }];
    const seen = new Set([keyOf(way.step, way.ways)]);
    for (let k = 0; k < found.length; k++) {
      const { step, ways } = found[k];
      const before = known.get(keyOf(step, ways));
      if (before === false) continue;
      if (before || flow.out[step].length === 0) {
        for (let at = k; at >= 0; at = found[at].from) known.set(keyOf(found[at].step, found[at].ways), true);
        return true;
      }
      for (const on of waysOn(flow, step, ways, budget)) {
        const key = keyOf(on.step, on.ways);
        if (seen.has(key)) continue;
        seen.add(key);
        found.push({ step: on.step, ways: on.ways, from: k });
      }
    }
    for (const key of seen) known.set(key, false);
    return false;
  };
}

/**
 * The answers a decision may take in a visit: each way on, but one that
 * could lead to an end of the diagram and in this pass leads to none (the
 * only way on from it is around a loop already gone around), unless every
 * answer is such a one.
 */
function answersOf(flow: Flow, leads: LeadsToEnd, step: number, ways: readonly number[], budget: Budget): Way[] {
  const all = waysOn(flow, step, ways, budget);
  const open = all.filter((w) => !flow.ending.has(w.step) || leads(w, budget));
  return open.length > 0 ? open : all;
}

/** A step each time it is reached */
interface Visit {
  readonly step: number;
  readonly ways: readonly number[];
  /** Visits it leads on to, in the order of their arrows */
  readonly next: number[];
  /** At a decision: the index of the arrow taken, or -1 before the answer */
  answer: number;
}

/** A scenario as it is built: its visits, in the order reached, are also its queue */
interface Run {
  readonly visits: Visit[];
  readonly index: Map<string, number>;
  head: number;
}

function newRun(start: number): Run {
  return { visits: [{ step: start, ways: [], next: [], answer: -1 }], index: new Map([[keyOf(start, []), 0]]), head: 0 };
}

function copyRun(run: Run, budget: Budget): Run {
  spend(budget, run.visits.length);
  return { visits: run.visits.map((v) => ({ ...v, next: [...v.next] })), index: new Map(run.index), head: run.head };
}

/** Takes a way on from the visit at `from`: to a visit already in the run, or to a new one at the end of its queue */
function follow(run: Run, from: number, way: Way): void {
  const key = keyOf(way.step, way.ways);
  let to = run.index.get(key);
  if (to === undefined) {
    to = run.visits.length;
    run.index.set(key, to);
    run.visits.push({ step: way.step, ways: way.ways, next: [], answer: -1 });
  }
  if (!run.visits[from].next.includes(to)) run.visits[from].next.push(to);
}

/**
 * Goes on with a run, visit by visit in the order reached, until a decision
 * with a choice (two answers or more) has no answer yet.
 *
 * @returns The index of that decision's visit, or -1 when the run has ended
 */
function proceed(flow: Flow, leads: LeadsToEnd, run: Run, budget: Budget): number {
  for (; run.head < run.visits.length; run.head++) {
    const at = run.head;
    const visit = run.visits[at];
    if (!flow.decision[visit.step]) {
      for (const way of waysOn(flow, visit.step, visit.ways, budget)) follow(run, at, way);
      continue;
    }
    const answers = answersOf(flow, leads, visit.step, visit.ways, budget);
    if (visit.answer < 0 && answers.length > 1) return at;
    if (visit.answer < 0 && answers.length === 1) visit.answer = answers[0].arrow;
    const taken = answers.find((w) => w.arrow === visit.answer);
    if (taken) follow(run, at, taken);
  }
  return -1;
}

/** "a" to "z", then "aa", "ab", ...: the name of a parallel part */
function partName(n: number): string {
  return n < 26 ? String.fromCharCode(97 + n) : partName(Math.floor(n / 26) - 1) + partName(n % 26);
}

/** The branch two parts of a flow share: the parts they have in common, from the first */
function sharedBranch(a: string, b: string): string {
  const x = a === "" ? [] : a.split(".");
  const y = b === "" ? [] : b.split(".");
  let n = 0;
  while (n < x.length && n < y.length && x[n] === y[n]) n++;
  return x.slice(0, n).join(".");
}

/**
 * A finished run as a scenario: its visits in the order of the flow (a
 * step after every visit that leads to it, the parts after a fork one
 * after the other, the first arrow's first), each in its parallel part.
 */
function scenarioOf(flow: Flow, run: Run): Scenario {
  const { visits } = run;
  const waiting = visits.map(() => 0);
  for (const v of visits) for (const n of v.next) waiting[n]++;
  const order: number[] = [];
  const branches: string[] = visits.map(() => "");
  const arriving: (string | null)[] = visits.map(() => null);
  const stack = [0];
  // No visit leads around to itself ({@link roundsOf}), so each is placed once all that lead to it are
  while (stack.length > 0) {
    const at = stack.pop()!;
    order.push(at);
    const branch = arriving[at] ?? "";
    branches[at] = branch;
    const next = visits[at].next;
    next.forEach((n, i) => {
      const part = next.length > 1 ? (branch === "" ? partName(i) : `${branch}.${partName(i)}`) : branch;
      arriving[n] = arriving[n] === null ? part : sharedBranch(arriving[n]!, part);
      waiting[n]--;
    });
    for (let i = next.length - 1; i >= 0; i--) if (waiting[next[i]] === 0) stack.push(next[i]);
  }
  const position = new Map(order.map((v, i) => [v, i]));
  const steps = order.map((v) => ({ id: flow.ids[visits[v].step], branch: branches[v] }));
  const answers = order.flatMap((v) => {
    const visit = visits[v];
    if (visit.answer < 0) return [];
    const arrow = flow.out[visit.step][visit.answer];
    return [{ decision: flow.ids[visit.step], label: arrow.label, to: flow.ids[arrow.to], step: position.get(v)! }];
  });
  return { start: flow.ids[visits[0].step], answers, steps };
}

/** Every scenario, start by start, the first answers first, up to the limits */
function enumerate(flow: Flow, leads: LeadsToEnd, max: number, budget: Budget): { scenarios: Scenario[]; complete: boolean } {
  const scenarios: Scenario[] = [];
  try {
    for (const [s, start] of flow.starts.entries()) {
      const stack = [newRun(start)];
      while (stack.length > 0) {
        const run = stack.pop()!;
        const at = proceed(flow, leads, run, budget);
        if (at < 0) {
          scenarios.push(scenarioOf(flow, run));
          if (scenarios.length >= max) return { scenarios, complete: stack.length === 0 && s === flow.starts.length - 1 };
          continue;
        }
        const answers = answersOf(flow, leads, run.visits[at].step, run.visits[at].ways, budget);
        for (let i = answers.length - 1; i >= 0; i--) {
          const branch = i === 0 ? run : copyRun(run, budget);
          branch.visits[at].answer = answers[i].arrow;
          stack.push(branch);
        }
      }
    }
  } catch (e) {
    if (e !== CUT) throw e;
    return { scenarios, complete: false };
  }
  return { scenarios, complete: true };
}

/** Goes through a flow from a start, with an answer chosen at each decision that has several */
function walk(flow: Flow, leads: LeadsToEnd, start: number, choose: (step: number, answers: readonly Way[]) => Way, budget: Budget): Run {
  const run = newRun(start);
  for (let at = proceed(flow, leads, run, budget); at >= 0; at = proceed(flow, leads, run, budget)) {
    const visit = run.visits[at];
    visit.answer = choose(visit.step, answersOf(flow, leads, visit.step, visit.ways, budget)).arrow;
  }
  return run;
}

/** An answer: a decision and its arrow */
const answerKey = (step: number, arrow: number): string => `${step}/${arrow}`;

/**
 * A covering set, greedily: scenario after scenario, each taking at every
 * decision an answer that no scenario so far took, else the one nearest to
 * such an answer, until every answer that a scenario can take is taken.
 * Each scenario takes one new answer at least: from its start on it can
 * always go nearer to one.
 */
function coverOf(flow: Flow, visits: Visits, budget: Budget): { cover: Scenario[]; complete: boolean } {
  const cover: Scenario[] = [];
  try {
    // The visits a scenario reaches, with the ways it may take from each
    const { all, index } = visits;
    const leads = readAhead(visits);
    const taken = all.map(() => false);
    const before: number[][] = all.map(() => []);
    const on: (readonly Way[])[] = all.map(() => []);
    const queue = flow.starts.map((s) => index.get(keyOf(s, []))!);
    for (const k of queue) taken[k] = true;
    for (let q = 0; q < queue.length; q++) {
      const k = queue[q];
      const ways = flow.decision[all[k].step] ? answersOf(flow, leads, all[k].step, all[k].ways, budget) : all[k].on;
      on[k] = ways;
      for (const way of ways) {
        const to = index.get(keyOf(way.step, way.ways))!;
        before[to].push(k);
        if (!taken[to]) {
          taken[to] = true;
          queue.push(to);
        }
      }
    }
    const open = new Set(queue.flatMap((k) => (flow.decision[all[k].step] ? on[k].map((w) => answerKey(all[k].step, w.arrow)) : [])));

    if (open.size === 0 && flow.starts.length > 0) cover.push(scenarioOf(flow, walk(flow, leads, flow.starts[0], (_, answers) => answers[0], budget)));
    while (open.size > 0) {
      // How far each visit is from an answer not taken yet
      const distance = all.map(() => Infinity);
      spend(budget, all.length + open.size);
      const near = queue.filter((k) => flow.decision[all[k].step] && on[k].some((w) => open.has(answerKey(all[k].step, w.arrow))));
      for (const k of near) distance[k] = 0;
      for (let q = 0; q < near.length; q++) {
        spend(budget, 1 + before[near[q]].length);
        for (const k of before[near[q]]) {
          if (distance[k] === Infinity) {
            distance[k] = distance[near[q]] + 1;
            near.push(k);
          }
        }
      }
      const start = flow.starts.find((s) => distance[index.get(keyOf(s, []))!] < Infinity)!;
      // Answers not taken yet, also by this scenario: of those, the one nearest to the next
      const pending = new Set(open);
      const far = (w: Way): number => distance[index.get(keyOf(w.step, w.ways))!];
      const nearest = (ways: readonly Way[]): Way => ways.reduce((best, w) => (far(w) < far(best) ? w : best));
      const choose = (step: number, answers: readonly Way[]): Way => {
        const fresh = answers.filter((w) => pending.has(answerKey(step, w.arrow)));
        const chosen = nearest(fresh.length > 0 ? fresh : answers);
        pending.delete(answerKey(step, chosen.arrow));
        return chosen;
      };
      const run = walk(flow, leads, start, choose, budget);
      for (const visit of run.visits) open.delete(answerKey(visit.step, visit.answer));
      cover.push(scenarioOf(flow, run));
    }
  } catch (e) {
    if (e !== CUT) throw e;
    return { cover, complete: false };
  }
  return { cover, complete: true };
}

/**
 * A covering set for a flow with too many visits to read them all: from each
 * start, scenario after scenario as long as each takes a new answer. At a
 * decision an answer not taken yet comes first, else the one whose step is
 * the fewest arrows from a decision with such an answer, else the first.
 * Complete when every answer of the decisions the starts lead to is taken.
 */
function coverBySteps(flow: Flow, leads: LeadsToEnd, budget: Budget): { cover: Scenario[]; complete: boolean } {
  const cover: Scenario[] = [];
  try {
    const before: number[][] = flow.ids.map(() => []);
    flow.out.forEach((arrows, from) => arrows.forEach((a) => before[a.to].push(from)));
    const met = [...reached(flow.starts, (s) => flow.out[s].map((a) => a.to), budget)];
    const open = new Set(met.flatMap((s) => (flow.decision[s] ? flow.out[s].map((_, i) => answerKey(s, i)) : [])));
    /** The way whose step is the fewest arrows from one of the targets */
    const nearest = (ways: readonly Way[], targets: readonly number[]): Way | undefined => {
      for (const s of reached(targets, (s) => before[s], budget)) {
        const way = ways.find((w) => w.step === s);
        if (way) return way;
      }
      return undefined;
    };
    for (const start of flow.starts) {
      for (let more = true; more; ) {
        const pending = new Set(open);
        const run = walk(
          flow,
          leads,
          start,
          (step, answers) => {
            const targets = met.filter((s) => flow.decision[s] && flow.out[s].some((_, i) => pending.has(answerKey(s, i))));
            const fresh = answers.find((w) => pending.has(answerKey(step, w.arrow)));
            const chosen = fresh ?? nearest(answers, targets) ?? answers[0];
            pending.delete(answerKey(step, chosen.arrow));
            return chosen;
          },
          budget
        );
        const left = open.size;
        for (const visit of run.visits) open.delete(answerKey(visit.step, visit.answer));
        more = open.size < left;
        if (more || cover.length === 0) cover.push(scenarioOf(flow, run));
      }
    }
    return { cover, complete: open.size === 0 };
  } catch (e) {
    if (e !== CUT) throw e;
    return { cover, complete: false };
  }
}

/** A limit given as an option: a whole number of 1 or more */
function limit(value: number | undefined, fallback: number, name: string): number {
  checkNumber(name, value, { min: 1, whole: true });
  return value ?? fallback;
}

/**
 * Lists the scenarios of a diagram and a small set of them that takes every
 * answer of every decision (DD-088).
 *
 * A scenario starts at one start (a step of type start; without one, each
 * step nothing leads to; without those, the first step written) and takes
 * one arrow out of every decision it reaches; every other step, a fork bar
 * among them, sends the work on along all its arrows. A way back, an arrow
 * that returns to a step on the way to it, is taken at most once in each
 * pass of the loops around it: a loop is gone around once, a loop inside it
 * once in each pass of the outer one. Loops that cross (two ways back into
 * one step from two branches) are passed as one: each way back is taken at
 * most once, in any order, until the work leaves them all. A decision does
 * not take an answer that could lead to an end but in this pass leads only
 * around a loop already gone around. A step is reached once in each pass,
 * however many parts of parallel work lead to it, and a decision reached by
 * two of them answers once. A scenario ends when no part has a way on. Lines
 * without a head are no ways; a two-way arrow runs from its first step to its
 * second.
 *
 * @param diagram - A parsed diagram (`parse(source)`)
 * @param options - Limits on the scenarios listed and on the work
 * @returns The scenarios, the covering set, and whether a limit cut either
 * @throws RangeError for a limit that is not a whole number of 1 or more
 *
 * @example
 * ```typescript
 * const { scenarios, cover } = listScenarios(parse(source));
 * for (const s of cover) console.log(s.answers.map((a) => `${a.decision}: ${a.label}`).join(", "));
 * ```
 */
export function listScenarios(diagram: ParseResult, options: ScenarioOptions = {}): ScenarioListing {
  options = stated(options);
  const max = limit(options.maxScenarios, DEFAULT_MAX_SCENARIOS, "maxScenarios");
  const work = limit(options.maxWork, DEFAULT_MAX_WORK, "maxWork");
  const budget = { left: work };
  let flow: Flow;
  try {
    flow = flowOf(diagram, budget);
  } catch (e) {
    if (e !== CUT) throw e;
    return { scenarios: [], cover: [], complete: false, coverComplete: false };
  }
  let visits: Visits | undefined;
  try {
    visits = visitsOf(flow, budget);
  } catch (e) {
    if (e !== CUT) throw e;
    // Too many visits. A dozen loops that cross (a menu that every item returns to) have so many: the list and the covering set go without them
    if (!flow.cross) return { scenarios: [], cover: [], complete: false, coverComplete: false };
  }
  const { scenarios, complete } = enumerate(flow, visits ? readAhead(visits) : searchAhead(flow), max, { left: work });
  const { cover, complete: coverComplete } = visits ? coverOf(flow, visits, { left: work }) : coverBySteps(flow, searchAhead(flow), { left: work });
  return { scenarios, cover, complete, coverComplete };
}

/** Options of {@link scenarioText}. */
export interface ScenarioTextOptions {
  /** Language of the generated words (default "en"); names are the diagram's */
  readonly locale?: Locale;
  /** The covering set alone, not the whole list */
  readonly cover?: boolean;
  /** Number the steps as a numbered diagram does (DD-079); also set by `swimlane numbered` */
  readonly numbered?: boolean;
}

/** Generated words in one language */
interface ScenarioWording {
  readonly count: (n: number) => string;
  readonly more: (n: number) => string;
  readonly coveredBy: (numbers: readonly number[]) => string;
  readonly coverHeading: (n: number) => string;
  readonly coverCut: string;
  readonly none: string;
  readonly nothing: string;
  readonly scenario: (name: string, answers: readonly string[]) => string;
  readonly noDecision: string;
  /** An answer in a scenario's title; `shared` when another arrow of the decision has the same answer, so the step it leads to tells them apart (DD-109) */
  readonly answer: (decision: string, label: string | null, to: string, shared: boolean) => string;
  readonly arrow: (label: string | null, to: string) => string;
  /** A step of a scenario: the names of its lane, or of all the lanes it lies across (DD-124), and its own */
  readonly step: (lanes: readonly string[], name: string) => string;
  readonly again: (n: number) => string;
  readonly list: (items: readonly string[]) => string;
}

const ordinal = (n: number): string => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;

const EN: ScenarioWording = {
  count: (n) => `${n} scenario${n === 1 ? "" : "s"}`,
  more: (n) => `The first ${n}; the limit stopped the list, and there are more.`,
  coveredBy: (numbers) =>
    numbers.length === 1 ? `Scenario ${numbers[0]} takes every answer.` : `Scenarios ${EN.list(numbers.map(String))} take every answer of every decision.`,
  coverHeading: (n) => `${n === 1 ? "One scenario takes" : `${n} scenarios take`} every answer of every decision:`,
  coverCut: "The limit on work stopped the covering set: some answers may be in none of its scenarios.",
  none: "No steps, so no scenarios.",
  nothing: "The limit on work stopped the list before its first scenario.",
  scenario: (name, answers) => `Scenario ${name}: ${answers.join(", ")}`,
  noDecision: "no decisions",
  answer: (decision, label, to, shared) => `${decision}: ${label === null ? `to ${to}` : shared ? `${label} (to ${to})` : label}`,
  arrow: (label, to) => ` → ${label ?? `to ${to}`}`,
  step: (lanes, name) => `${lanes.join(" + ")}: ${name}`,
  again: (n) => ` (${ordinal(n)} time)`,
  list: (items) => (items.length <= 2 ? items.join(" and ") : `${items.slice(0, -1).join(", ")}, and ${items[items.length - 1]}`),
};

const JA: ScenarioWording = {
  count: (n) => `シナリオ ${n} 件`,
  more: (n) => `最初の ${n} 件です。上限で一覧を打ち切りました（ほかにもあります）。`,
  coveredBy: (numbers) => `シナリオ ${JA.list(numbers.map(String))} で、すべての分岐のすべての答えを通ります。`,
  coverHeading: (n) => `すべての分岐のすべての答えを通るシナリオ ${n} 件：`,
  coverCut: "作業量の上限で、答えをすべて通る組を最後まで求められませんでした。通らない答えがあるかもしれません。",
  none: "ステップがないので、シナリオもありません。",
  nothing: "作業量の上限で、最初のシナリオの前に一覧を打ち切りました。",
  scenario: (name, answers) => `シナリオ ${name}：${answers.join("、")}`,
  noDecision: "分岐なし",
  answer: (decision, label, to, shared) => `「${decision}」→${label === null ? `「${to}」へ` : shared ? `「${label}」（「${to}」へ）` : `「${label}」`}`,
  arrow: (label, to) => ` → ${label === null ? `「${to}」へ` : `「${label}」`}`,
  step: (lanes, name) => `${lanes.join("＋")}：${name}`,
  again: (n) => `（${n} 回目）`,
  list: (items) => items.join("、"),
};

/**
 * The scenarios of {@link listScenarios} as text a person reads (DD-088):
 * a line that counts them, then each scenario with its answers and its
 * steps in the order of the flow, each with its lane's name, a step in
 * parallel work with its part (`[a]`), a step reached again with how many
 * times, a decision with the answer it takes, and step numbers where the
 * diagram is numbered. Last, which scenarios make the covering set (or the
 * set itself, when the list does not hold it).
 *
 * @param diagram - The parsed diagram the listing was made from
 * @param listing - The result of {@link listScenarios}
 * @param options - Language, the covering set alone, numbers
 * @returns Lines of text, separated by "\n", without a last line end
 * @throws RangeError for invalid option values
 */
export function scenarioText(diagram: ParseResult, listing: ScenarioListing, options: ScenarioTextOptions = {}): string {
  options = stated(options);
  checkChoice("locale", options.locale, LOCALES);
  checkSwitch("cover", options.cover);
  checkSwitch("numbered", options.numbered);
  const w = options.locale === "ja" ? JA : EN;
  const nodes = new Map(diagram.nodes.map((n) => [n.id, n]));
  const lanes = new Map(diagram.lanes.map((l) => [l.alias, l.displayName]));
  const numbers = options.numbered || diagram.numbered ? stepNumbers(diagram.nodes) : new Map<string, number>();
  const label = (id: string): string => nodes.get(id)!.label;
  const keyOf = (s: Scenario): string => JSON.stringify([s.start, s.answers]);
  // Answers that several ways of one decision have (DD-109): their titles name the step each leads to
  const shared = new Set<string>();
  waysOut(diagram).forEach((ways, i) => {
    const seen = new Set<string | null>();
    for (const way of ways) {
      if (seen.has(way.label)) shared.add(JSON.stringify([diagram.nodes[i].id, way.label]));
      seen.add(way.label);
    }
  });

  const write = (s: Scenario, name: string): string[] => {
    const head =
      s.answers.length === 0 ? [w.noDecision] : s.answers.map((a) => w.answer(label(a.decision), a.label, label(a.to), shared.has(JSON.stringify([a.decision, a.label]))));
    const seen = new Map<string, number>();
    const answerAt = new Map(s.answers.map((a) => [a.step, a]));
    const lines = s.steps.map((step, i) => {
      const node = nodes.get(step.id)!;
      const times = (seen.get(step.id) ?? 0) + 1;
      seen.set(step.id, times);
      const answer = answerAt.get(i);
      const number = numbers.get(step.id);
      return `  ${step.branch === "" ? "" : `[${step.branch}] `}${number === undefined ? "" : `${number}. `}${w.step((node.lanes ?? [node.lane]).map((lane) => lanes.get(lane)!), node.label)}${times > 1 ? w.again(times) : ""}${answer ? w.arrow(answer.label, label(answer.to)) : ""}`;
    });
    return [w.scenario(name, head), ...lines];
  };
  const block = (list: readonly Scenario[], prefix: string): string[] => list.flatMap((s, i) => ["", ...write(s, `${prefix}${i + 1}`)]);

  if (diagram.nodes.length === 0) return w.none;
  // Parts joined without spreading them into arguments: a full list has hundreds of thousands of lines
  const parts: string[][] = [];
  const listed = new Map(listing.scenarios.map((s, i) => [keyOf(s), i + 1]));
  const inList = listing.cover.map((s) => listed.get(keyOf(s)));
  if (options.cover) {
    parts.push([w.coverHeading(listing.cover.length)], block(listing.cover, ""));
  } else {
    parts.push([w.count(listing.scenarios.length)]);
    if (!listing.complete) parts.push([listing.scenarios.length === 0 ? w.nothing : w.more(listing.scenarios.length)]);
    parts.push(block(listing.scenarios, ""));
    if (listing.cover.length > 0 && inList.every((n) => n !== undefined)) parts.push(["", w.coveredBy((inList as number[]).sort((a, b) => a - b))]);
    else if (listing.cover.length > 0) parts.push(["", w.coverHeading(listing.cover.length)], block(listing.cover, "C"));
  }
  if (!listing.coverComplete) parts.push(["", w.coverCut]);
  return parts
    .filter((lines) => lines.length > 0)
    .map((lines) => lines.join("\n"))
    .join("\n");
}
