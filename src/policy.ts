/**
 * Policy checks on a diagram (DD-089): rules, written as data beside the
 * diagram, that a program checks at design time. "Every way to Deploy
 * passes the release approval's yes" is a rule of the kind `must-pass`;
 * "every decision of the agent has an arrow to a person" one of the kind
 * `branch-to`. Which lane is a person and which steps are high-risk is said
 * in the rules, by the lanes' aliases and the steps' IDs as written in the
 * diagram; the diagram stays a picture for people (DD-054).
 *
 * A way is what it is for the scenarios (DD-088): arrows with a head, from
 * their first step to their second ({@link waysOut}). A rule that names
 * something the diagram does not have is an error, never a rule that holds,
 * so a renamed step cannot switch a gate off. The work is counted and
 * bounded (DD-073).
 */

import type { Locale } from "./accessibility.js";
import { parseNodeLabel } from "./parser.js";
import { waysOut } from "./scenarios.js";
import type { ParseResult } from "./types.js";
import { checkChoice, checkNumber, checkNumbers, localeError, LOCALES, stated } from "./options.js";

/** A step a rule names: "ALIAS: Name" as written in the diagram, or with an answer of a decision. */
export interface PolicyStep {
  /** "ALIAS: Name" as written in the diagram; the shape markers may be left out */
  readonly step: string;
  /** In `pass` and `from` only: the label of one of the decision's arrows, the answer the way takes */
  readonly answer?: string;
}

/** Steps a rule names: steps, all steps of lanes, or both (one entry at least). */
export interface PolicySteps {
  /** Steps, each "ALIAS: Name" or a {@link PolicyStep} with an answer */
  readonly steps?: readonly (string | PolicyStep)[];
  /** Aliases of lanes: every step of each */
  readonly lanes?: readonly string[];
}

/**
 * Every way from a start (or from `from`) to a step of `to` passes a step
 * of `pass`, or takes an answer of `pass`.
 */
export interface MustPassRule {
  readonly kind: "must-pass";
  /** Named in the results and the errors; without a name, "rule 1", "rule 2", ... */
  readonly name?: string;
  /**
   * Where the ways begin (default: the starts, every step nothing leads to,
   * and, where there are none, the first step written). A way from here
   * ends where it comes back to one of these steps: that begins a new way
   */
  readonly from?: PolicySteps;
  /** Where the ways end */
  readonly to: PolicySteps;
  /** What every way passes: a step, or a decision's answer */
  readonly pass: PolicySteps;
}

/** Every decision among `decisions` has an arrow to a step of `to`. */
export interface BranchToRule {
  readonly kind: "branch-to";
  /** Named in the results and the errors; without a name, "rule 1", "rule 2", ... */
  readonly name?: string;
  /** The decisions among these steps (one at least) */
  readonly decisions: PolicySteps;
  /** The steps one of each decision's arrows must lead to */
  readonly to: PolicySteps;
}

/** One rule of a {@link Policy}. */
export type PolicyRule = MustPassRule | BranchToRule;

/** The kinds of rules. */
export type PolicyKind = PolicyRule["kind"];

/** Rules for a diagram (DD-089): JSON-serializable data, kept beside the diagram. */
export interface Policy {
  /** One rule at least */
  readonly rules: readonly PolicyRule[];
}

/** Options of {@link readPolicy}. */
export interface PolicyReadOptions {
  /** Language of the problems that a {@link PolicyError} lists (default "en", DD-106); names and JSON fields stay as written */
  readonly locale?: Locale;
}

/** Options of {@link checkPolicy}. */
export interface PolicyOptions extends PolicyReadOptions {
  /**
   * Most work for all rules together, counted in steps and arrows looked at
   * (default 1,000,000, a fraction of a second); the rules it leaves are
   * "unchecked"
   */
  readonly maxWork?: number;
  /**
   * The rules to check, by their numbers from 1 (default all): the others
   * are not looked at and have no result (DD-103)
   */
  readonly rules?: readonly number[];
}

/** What a check found for one rule. */
export interface PolicyResult {
  /** The rule's number among the rules, from 1 (DD-103) */
  readonly rule: number;
  /** The rule's name, or null without one */
  readonly name: string | null;
  readonly kind: PolicyKind;
  /** "unchecked" when the limit on work stopped the check before this rule was done */
  readonly status: "holds" | "violated" | "unchecked";
  /** A violated `must-pass`: one shortest way that does not pass, as step IDs ("ALIAS:Name") */
  readonly way?: readonly string[];
  /** With `way`: the label of each arrow it takes (null without one), one fewer than its steps */
  readonly labels?: readonly (string | null)[];
  /** A violated `branch-to`: the decisions without an arrow to a step of `to`, as step IDs */
  readonly decisions?: readonly string[];
}

/** Rules that are not well formed, or that name what the diagram does not have (DD-089). */
export class PolicyError extends Error {
  /** Each problem in a sentence that names the rule and the thing */
  readonly problems: readonly string[];

  constructor(problems: readonly string[]) {
    super(problems.join("\n"));
    this.name = "PolicyError";
    this.problems = problems;
  }
}

/** The fields of each kind: those it needs, those it may have, and all in the order problems are told */
const KINDS: Readonly<Record<PolicyKind, { readonly required: readonly string[]; readonly optional: readonly string[]; readonly order: readonly string[] }>> = {
  "must-pass": { required: ["to", "pass"], optional: ["from"], order: ["from", "to", "pass"] },
  "branch-to": { required: ["decisions", "to"], optional: [], order: ["decisions", "to"] },
};

/** The fields of a rule whose steps may carry an answer */
const ANSWERS = new Set(["pass", "from"]);

const DEFAULT_MAX_WORK = 1_000_000;

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const quoted = (text: string): string => JSON.stringify(text);

/** How a problem names its rule: by its name, else by its place */
function ruleName(rule: unknown, i: number, p: ProblemWording): string {
  return p.rule(isObject(rule) && typeof rule.name === "string" && rule.name !== "" ? rule.name : null, i + 1);
}

/** The problems of one set of steps of a rule (its form, not its names) */
function setProblems(value: unknown, field: string, where: string, p: ProblemWording): string[] {
  const at = p.field(where, field);
  if (!isObject(value)) return [p.at(at, p.set)];
  const problems: string[] = [];
  for (const key of Object.keys(value)) if (key !== "steps" && key !== "lanes") problems.push(p.at(at, p.setField(key)));
  const { steps, lanes } = value;
  if (steps !== undefined && !Array.isArray(steps)) problems.push(p.at(`${at}.steps`, p.list));
  if (lanes !== undefined && !Array.isArray(lanes)) problems.push(p.at(`${at}.lanes`, p.list));
  if (Array.isArray(lanes)) lanes.forEach((l, k) => typeof l !== "string" && problems.push(p.at(`${at}.lanes[${k}]`, p.alias)));
  if (Array.isArray(steps)) {
    steps.forEach((s, k) => {
      const here = `${at}.steps[${k}]`;
      if (typeof s === "string") return;
      if (!isObject(s) || typeof s.step !== "string") {
        problems.push(p.at(here, p.stepForm));
        return;
      }
      for (const key of Object.keys(s)) if (key !== "step" && key !== "answer") problems.push(p.at(here, p.stepField(key)));
      if (s.answer !== undefined && typeof s.answer !== "string") problems.push(p.at(`${here}.answer`, p.answerLabel));
      else if (s.answer !== undefined && !ANSWERS.has(field)) problems.push(p.at(here, p.answerPlace(field)));
    });
  }
  if ((Array.isArray(steps) ? steps.length : 0) + (Array.isArray(lanes) ? lanes.length : 0) === 0 && problems.length === 0) {
    problems.push(p.at(at, p.emptySet));
  }
  return problems;
}

/**
 * Reads rules (DD-089): checks that a value, such as the content of a
 * rules file after `JSON.parse`, is a {@link Policy}: an object with a list
 * `rules`, one rule at least, each of a known kind with its fields and no
 * others. The names in the rules are checked against a diagram by
 * {@link checkPolicy}.
 *
 * @param value - The rules as data
 * @param options - Language of the problems (DD-106)
 * @returns The same value, as a Policy
 * @throws PolicyError listing every problem, each naming its rule
 * @throws RangeError for a locale other than "en" and "ja"
 */
export function readPolicy(value: unknown, options: PolicyReadOptions = {}): Policy {
  options = stated(options);
  const p = policyWording(options.locale).problem;
  if (!isObject(value)) throw new PolicyError([p.rulesObject]);
  const problems: string[] = [];
  for (const key of Object.keys(value)) if (key !== "rules") problems.push(p.rulesField(key));
  const { rules } = value;
  if (!Array.isArray(rules)) problems.push(p.noRules);
  else if (rules.length === 0) problems.push(p.emptyRules);
  else {
    rules.forEach((rule, i) => {
      const where = ruleName(rule, i, p);
      if (!isObject(rule)) {
        problems.push(p.at(where, p.ruleObject));
        return;
      }
      if (rule.name !== undefined && (typeof rule.name !== "string" || rule.name === "")) problems.push(p.at(where, p.name));
      if (rule.kind === undefined) {
        problems.push(p.at(where, p.noKind(Object.keys(KINDS))));
        return;
      }
      const kind = typeof rule.kind === "string" && Object.hasOwn(KINDS, rule.kind) ? KINDS[rule.kind as PolicyKind] : undefined;
      if (!kind) {
        problems.push(p.at(where, p.unknownKind(String(rule.kind), Object.keys(KINDS))));
        return;
      }
      const fields = new Set(["kind", "name", ...kind.required, ...kind.optional]);
      for (const key of Object.keys(rule)) if (!fields.has(key)) problems.push(p.at(where, p.ruleField(key, rule.kind as PolicyKind, [...fields].filter((f) => f !== "kind" && f !== "name"))));
      for (const field of kind.order) {
        if (rule[field] !== undefined) problems.push(...setProblems(rule[field], field, where, p));
        else if (kind.required.includes(field)) problems.push(p.at(where, p.missing(field)));
      }
    });
  }
  if (problems.length > 0) throw new PolicyError(problems);
  return value as unknown as Policy;
}

/**
 * The lanes a rule names, each once: those of its sets and those of their
 * steps ("ALIAS: Name"). Over several diagrams, a rule applies to the ones
 * that have every lane it names (DD-103).
 *
 * @param rule - A rule of a policy that {@link readPolicy} accepts
 * @returns The lanes' aliases, in the order the rule names them
 */
export function policyLanes(rule: PolicyRule): string[] {
  const lanes = new Set<string>();
  for (const field of KINDS[rule.kind].order) {
    const set = (rule as unknown as Record<string, PolicySteps | undefined>)[field];
    for (const entry of set?.steps ?? []) {
      const text = typeof entry === "string" ? entry : entry.step;
      const colon = text.search(/[:：]/);
      if (colon > 0 && text.slice(0, colon).trim() !== "") for (const alias of text.slice(0, colon).split(/[+＋]/)) lanes.add(alias.trim());
    }
    for (const alias of set?.lanes ?? []) lanes.add(alias);
  }
  return [...lanes];
}

/** The diagram as the rules read it */
interface Graph {
  readonly diagram: ParseResult;
  readonly out: readonly (readonly { readonly to: number; readonly label: string | null }[])[];
  readonly index: ReadonlyMap<string, number>;
  /** The steps of each lane, in the order written */
  readonly lanes: ReadonlyMap<string, readonly number[]>;
  /** The name of each lane, by its alias */
  readonly laneNames: ReadonlyMap<string, string>;
  /** The names of the steps in lower case, "ALIAS:name", for a hint at a step written in other letters */
  readonly lower: ReadonlyMap<string, string>;
}

/** A set of steps of a rule, its names found in the diagram */
interface Resolved {
  /** The steps given one by one, each with the answers given for it (empty: the step itself) */
  readonly steps: readonly { readonly step: number; readonly answer: string | null }[];
  /** The lanes, each once */
  readonly lanes: readonly string[];
}

/**
 * Finds the names of one set in the diagram: every lane and step there,
 * every answer one of its decision's labels. Its work grows with the
 * entries of the set, not with the diagram.
 */
function resolve(set: PolicySteps, field: string, where: string, graph: Graph, problems: string[], p: ProblemWording): Resolved {
  const { diagram, index, lanes, laneNames: laneName } = graph;
  const at = p.field(where, field);
  const unknownLane = (alias: string): string => p.unknownLane(alias, diagram.lanes.find((l) => l.displayName === alias));
  const steps: { step: number; answer: string | null }[] = [];
  for (const entry of set.steps ?? []) {
    const { step: text, answer } = typeof entry === "string" ? { step: entry, answer: undefined } : entry;
    const colon = text.search(/[:：]/);
    if (colon < 0 || text.slice(0, colon).trim() === "") {
      problems.push(p.at(at, p.stepNoLane(text)));
      continue;
    }
    // "S+L: Name" names a step across lanes (DD-124), with all its lanes
    const written = text.slice(0, colon).split(/[+＋]/).map((a) => a.trim());
    const label = parseNodeLabel(text.slice(colon + 1)).label;
    const unknown = written.find((a) => !laneName.has(a));
    if (unknown !== undefined) {
      problems.push(p.at(at, p.stepLane(text, unknownLane(unknown))));
      continue;
    }
    const [alias] = written;
    const step = index.get(`${alias}:${label}`);
    const node = step === undefined ? undefined : diagram.nodes[step];
    if (step === undefined || node === undefined || (written.length > 1 && node.lanes === undefined)) {
      const like = graph.lower.get(`${alias}:${label.toLowerCase()}`);
      problems.push(p.at(at, p.noStep(label, written.join("+"), written.map((a) => laneName.get(a)!).join("+"), like)));
      continue;
    }
    // A step across lanes is named with all of them, in any order; never by some
    if (node.lanes !== undefined && (written.length !== node.lanes.length || !node.lanes.every((l) => written.includes(l)))) {
      problems.push(p.at(at, p.spanLanes(text, `${node.lanes.join("+")}: ${node.label}`)));
      continue;
    }
    if (answer !== undefined) {
      if (node.type !== "decision") {
        problems.push(p.at(at, p.notDecisionAnswer(text, answer)));
        continue;
      }
      const labels = [...new Set(graph.out[step].map((a) => a.label).filter((l) => l !== null))];
      if (!labels.includes(answer)) {
        problems.push(p.at(at, p.noAnswer(text, answer, labels)));
        continue;
      }
    }
    steps.push({ step, answer: answer ?? null });
  }
  const seen = new Set<string>();
  for (const alias of set.lanes ?? []) {
    if (seen.has(alias)) continue;
    seen.add(alias);
    if (!laneName.has(alias)) problems.push(p.at(at, unknownLane(alias)));
    else if (!lanes.has(alias)) problems.push(p.at(at, p.laneNoSteps(alias, laneName.get(alias)!)));
  }
  return { steps, lanes: [...seen] };
}

/** Work left; spending past it throws {@link CUT} */
interface Budget {
  left: number;
}

/** Thrown when the budget is spent */
const CUT: unique symbol = Symbol("work limit");

function spend(budget: Budget, amount: number): void {
  budget.left -= amount;
  if (budget.left < 0) throw CUT;
}

/** The steps of a set, and the answers of its decisions, as flags over the steps */
function expand(set: Resolved, graph: Graph, budget: Budget): { readonly all: boolean[]; readonly answers: Map<number, Set<string>> } {
  const all = graph.diagram.nodes.map(() => false);
  spend(budget, all.length);
  const answers = new Map<number, Set<string>>();
  for (const { step, answer } of set.steps) {
    if (answer === null) all[step] = true;
    else (answers.get(step) ?? answers.set(step, new Set()).get(step)!).add(answer);
  }
  for (const alias of set.lanes) {
    const steps = graph.lanes.get(alias)!;
    spend(budget, steps.length);
    for (const s of steps) all[s] = true;
  }
  spend(budget, set.steps.length);
  return { all, answers };
}

/**
 * The starts of the ways of a rule without `from`: every step of type
 * start and every step that nothing leads to (an arrow to itself does not
 * count), in the order written; without any, the first step.
 */
function startsOf(graph: Graph): number[] {
  const { diagram, out } = graph;
  const ledTo = diagram.nodes.map(() => false);
  out.forEach((arrows, from) => {
    for (const a of arrows) if (a.to !== from) ledTo[a.to] = true;
  });
  const starts = diagram.nodes.flatMap((n, i) => (n.type === "start" || !ledTo[i] ? [i] : []));
  return starts.length > 0 ? starts : diagram.nodes.length > 0 ? [0] : [];
}

/**
 * A way that does not pass: breadth first from the starts of the ways,
 * never through a step of `pass` nor along an answer of `pass`, never on
 * from a step where ways begin; the first step of `to` found ends one of
 * the shortest such ways.
 *
 * @returns The way and its arrows' labels, or null when every way passes
 */
function skipping(rule: MustPassRule, resolved: Record<string, Resolved>, graph: Graph, budget: Budget): { way: string[]; labels: (string | null)[] } | null {
  const { diagram, out } = graph;
  const to = expand(resolved.to, graph, budget).all;
  const pass = expand(resolved.pass, graph, budget);
  const from = rule.from ? expand(resolved.from, graph, budget) : { all: diagram.nodes.map(() => false), answers: new Map<number, Set<string>>() };
  if (!rule.from) for (const s of startsOf(graph)) from.all[s] = true;
  spend(budget, diagram.nodes.length + diagram.edges.length);
  const begins = from.all.map((plain, s) => plain || from.answers.has(s));
  const passes = (step: number, label: string | null): boolean => label !== null && (pass.answers.get(step)?.has(label) ?? false);

  // Each step found: the step and the arrow it was found along (-1: where a way begins)
  const parent = diagram.nodes.map(() => -1);
  const label = diagram.nodes.map((): string | null => null);
  const found = diagram.nodes.map(() => false);
  const queue: number[] = [];
  const wayTo = (end: number, before: number, last: string | null): { way: string[]; labels: (string | null)[] } => {
    const way = [end];
    const labels: (string | null)[] = [];
    if (before >= 0) {
      labels.unshift(last);
      for (let s = before; s >= 0; s = parent[s]) {
        way.unshift(s);
        if (parent[s] >= 0) labels.unshift(label[s]);
      }
    }
    return { way: way.map((s) => diagram.nodes[s].id), labels };
  };
  /** Takes the arrow from `step` to `next`; returns the way when `next` ends one */
  const reach = (step: number, next: number, arrowLabel: string | null): { way: string[]; labels: (string | null)[] } | null => {
    if (pass.all[next]) return null;
    if (to[next]) return wayTo(next, step, arrowLabel);
    if (found[next]) return null;
    found[next] = true;
    parent[next] = step;
    label[next] = arrowLabel;
    queue.push(next);
    return null;
  };
  // Where ways begin, also along an answer: found from the outset, so that coming back to one ends a way (a new one begins there)
  for (let s = 0; s < diagram.nodes.length; s++) {
    if (!begins[s] || pass.all[s]) continue;
    if (from.all[s] && to[s]) return wayTo(s, -1, null);
    found[s] = true;
    if (from.all[s]) queue.push(s);
  }
  for (const [s, answers] of from.answers) {
    if (pass.all[s] || from.all[s]) continue;
    for (const arrow of out[s]) {
      spend(budget, 1);
      if (arrow.label === null || !answers.has(arrow.label) || passes(s, arrow.label)) continue;
      const way = reach(s, arrow.to, arrow.label);
      if (way) return way;
    }
  }
  for (let q = 0; q < queue.length; q++) {
    const step = queue[q];
    spend(budget, 1);
    for (const arrow of out[step]) {
      spend(budget, 1);
      if (passes(step, arrow.label)) continue;
      const way = reach(step, arrow.to, arrow.label);
      if (way) return way;
    }
  }
  return null;
}

/** The decisions of a `branch-to` rule without an arrow to a step of `to` */
function stranded(resolved: Record<string, Resolved>, graph: Graph, budget: Budget): string[] {
  const { diagram, out } = graph;
  const to = expand(resolved.to, graph, budget).all;
  const decisions = expand(resolved.decisions, graph, budget).all;
  const result: string[] = [];
  decisions.forEach((is, d) => {
    if (!is || diagram.nodes[d].type !== "decision") return;
    spend(budget, 1 + out[d].length);
    if (!out[d].some((a) => to[a.to])) result.push(diagram.nodes[d].id);
  });
  return result;
}

/**
 * Checks rules on a diagram (DD-089).
 *
 * - `must-pass`: every way from a start to a step of `to` passes a step of
 *   `pass`, or takes an answer of `pass` (an arrow of the decision with
 *   that label). The starts are every step of type start and every step
 *   that nothing leads to (without any, the first step), or the steps of
 *   `from`; a step of `from` with an answer begins its ways along that
 *   answer, and a way that comes back to a step of `from` ends there (it
 *   begins a new one). A violation gives one shortest way that does not
 *   pass, as step IDs, and the labels of its arrows.
 * - `branch-to`: every decision among `decisions` has an arrow to a step of
 *   `to`. A violation gives the decisions without one.
 *
 * A way follows arrows with a head, from their first step to their second,
 * as the scenarios do (DD-088). Every name is checked first: an unknown
 * lane or step, a step without its lane, a lane without steps, an answer
 * that the decision does not have, an answer of a step that is no
 * decision, and `decisions` without a decision are errors, so that a
 * renamed step does not silently switch a rule off.
 *
 * @param diagram - A parsed diagram (`parse(source)`)
 * @param policy - The rules, as data (see {@link readPolicy})
 * @param options - The limit on work, the rules to check, and the language of the problems
 * @returns One result for each rule, in the order of the rules
 * @throws PolicyError listing every rule that is not well formed or names what the diagram does not have
 * @throws RangeError for a limit that is not a whole number of 1 or more
 *
 * @example
 * ```typescript
 * const results = checkPolicy(parse(source), {
 *   rules: [{ kind: "must-pass", to: { steps: ["CI: Deploy"] }, pass: { steps: [{ step: "RM: Approve?", answer: "yes" }] } }],
 * });
 * if (results.some((r) => r.status !== "holds")) console.log(policyText(parse(source), results));
 * ```
 */
export function checkPolicy(diagram: ParseResult, policy: Policy, options: PolicyOptions = {}): PolicyResult[] {
  options = stated(options);
  checkNumber("maxWork", options.maxWork, { min: 1, whole: true });
  const max = options.maxWork ?? DEFAULT_MAX_WORK;
  const { rules } = readPolicy(policy, options);
  const p = policyWording(options.locale).problem;
  const chosen = options.rules ?? rules.map((_, i) => i + 1);
  checkNumbers("rules", chosen, { min: 1, max: rules.length, whole: true });
  const checked = new Set(chosen);
  // A step across lanes (DD-124) belongs to every lane it covers: a set of
  // lanes holds it through each; a step names it by all of them ("S+L: Name"),
  // found here by any one of them and checked against all in resolve()
  const lanesOf = (n: ParseResult["nodes"][number]): readonly string[] => n.lanes ?? [n.lane];
  const lanes = new Map<string, number[]>();
  diagram.nodes.forEach((n, i) => lanesOf(n).forEach((lane) => (lanes.get(lane) ?? lanes.set(lane, []).get(lane)!).push(i)));
  const graph: Graph = {
    diagram,
    out: waysOut(diagram),
    index: new Map([...diagram.nodes.map((n, i) => [n.id, i] as const), ...diagram.nodes.flatMap((n, i) => (n.lanes ?? []).map((lane) => [`${lane}:${n.label}`, i] as const))].reverse()),
    lanes,
    laneNames: new Map(diagram.lanes.map((l) => [l.alias, l.displayName])),
    lower: new Map(diagram.nodes.flatMap((n) => lanesOf(n).map((lane) => [`${lane}:${n.label.toLowerCase()}`, n.label] as const))),
  };

  // Every name of every rule first: the work of each grows with its entries
  const decisionLanes = new Set(diagram.nodes.flatMap((n) => (n.type === "decision" ? [n.lane] : [])));
  const problems: string[] = [];
  const resolved = rules.map((rule, i) => {
    if (!checked.has(i + 1)) return {};
    const where = ruleName(rule, i, p);
    const sets: Record<string, Resolved> = {};
    /** Whether the decisions were found: without them, "names no decision" would say too much */
    let decisionsFound = true;
    for (const field of KINDS[rule.kind].order) {
      const set = (rule as unknown as Record<string, PolicySteps | undefined>)[field];
      const before = problems.length;
      if (set !== undefined) sets[field] = resolve(set, field, where, graph, problems, p);
      if (field === "decisions") decisionsFound = problems.length === before;
    }
    if (rule.kind === "branch-to") {
      for (const { step } of sets.decisions.steps) {
        const node = diagram.nodes[step];
        if (node.type !== "decision") problems.push(p.at(p.field(where, "decisions"), p.notDecision(`${lanesOf(node).join("+")}: ${node.label}`)));
      }
      const some = sets.decisions.steps.length > 0 || sets.decisions.lanes.some((l) => decisionLanes.has(l));
      if (!some && decisionsFound) problems.push(p.at(p.field(where, "decisions"), p.noDecision));
    }
    return sets;
  });
  if (problems.length > 0) throw new PolicyError(problems);

  // Once spent, the budget stops every rule after it at its first step
  const budget: Budget = { left: max };
  return rules.flatMap((rule, i): PolicyResult[] => {
    if (!checked.has(i + 1)) return [];
    const head = { rule: i + 1, name: rule.name ?? null, kind: rule.kind };
    try {
      if (rule.kind === "must-pass") {
        const found = skipping(rule, resolved[i], graph, budget);
        return [found ? { ...head, status: "violated", way: found.way, labels: found.labels } : { ...head, status: "holds" }];
      }
      const decisions = stranded(resolved[i], graph, budget);
      return [decisions.length > 0 ? { ...head, status: "violated", decisions } : { ...head, status: "holds" }];
    } catch (e) {
      if (e !== CUT) throw e;
      return [{ ...head, status: "unchecked" }];
    }
  });
}

/** Options of {@link policyText}. */
export interface PolicyTextOptions {
  /** Language of the generated words (default "en"); the names are the diagram's and the rules' */
  readonly locale?: Locale;
}

/**
 * The problems of rules in one language (DD-106): how they name a rule and
 * its field, and each problem, so that none is added in one language alone
 */
interface ProblemWording {
  /** A rule, by its name or else by its number */
  readonly rule: (name: string | null, n: number) => string;
  /** A field of a rule */
  readonly field: (where: string, field: string) => string;
  /** A problem at a rule, a field, or a part of one */
  readonly at: (where: string, problem: string) => string;
  readonly set: string;
  readonly setField: (key: string) => string;
  readonly list: string;
  readonly alias: string;
  readonly stepForm: string;
  readonly stepField: (key: string) => string;
  readonly answerLabel: string;
  readonly answerPlace: (field: string) => string;
  readonly emptySet: string;
  readonly rulesObject: string;
  readonly rulesField: (key: string) => string;
  readonly noRules: string;
  readonly emptyRules: string;
  readonly ruleObject: string;
  readonly name: string;
  readonly noKind: (kinds: readonly string[]) => string;
  readonly unknownKind: (kind: string, kinds: readonly string[]) => string;
  readonly ruleField: (key: string, kind: PolicyKind, fields: readonly string[]) => string;
  readonly missing: (field: string) => string;
  /** A lane the diagram does not have; `named` is the lane with that name, when the alias was its name */
  readonly unknownLane: (alias: string, named: { readonly alias: string; readonly displayName: string } | undefined) => string;
  readonly stepNoLane: (step: string) => string;
  /** A step whose lane is not there: `problem` is {@link ProblemWording.unknownLane} */
  readonly stepLane: (step: string, problem: string) => string;
  readonly noStep: (label: string, alias: string, laneName: string, like: string | undefined) => string;
  /** A step across lanes named with only some of its lanes, or with others too (DD-124): `full` is it with all of them */
  readonly spanLanes: (step: string, full: string) => string;
  readonly notDecisionAnswer: (step: string, answer: string) => string;
  readonly noAnswer: (step: string, answer: string, answers: readonly string[]) => string;
  readonly laneNoSteps: (alias: string, name: string) => string;
  readonly notDecision: (step: string) => string;
  readonly noDecision: string;
}

/** Generated words in one language */
interface PolicyWording {
  readonly summary: (rules: number, violated: number, unchecked: number) => string;
  readonly rule: (n: number) => string;
  readonly line: (status: PolicyResult["status"], name: string) => string;
  readonly way: string;
  readonly decisions: string;
  /** A rule by its own name (DD-120) */
  readonly name: (name: string) => string;
  /** A step of a way: its lane's name and its own */
  readonly step: (lane: string, name: string) => string;
  /** Between the names of the lanes of a step across lanes (DD-124) */
  readonly plus: string;
  /** The answer a way takes at a decision */
  readonly answer: (answer: string) => string;
  readonly problem: ProblemWording;
}

const EN: PolicyWording = {
  summary: (rules, violated, unchecked) => {
    if (rules === 0) return "no rule applies";
    if (violated + unchecked === 0) return rules === 1 ? "the rule holds" : `all ${rules} rules hold`;
    const parts = [violated > 0 ? `${violated} violated` : "", unchecked > 0 ? `${unchecked} unchecked` : ""].filter(Boolean);
    return `${parts.join(" and ")} of ${rules} rule${rules === 1 ? "" : "s"}`;
  },
  rule: (n) => `rule ${n}`,
  line: (status, name) => (status === "unchecked" ? `unchecked: ${name} (the limit on work stopped the check before it)` : `${status}: ${name}`),
  way: "a way that does not pass:",
  decisions: "decisions without such an arrow:",
  name: (name) => name,
  step: (lane, name) => `${lane}: ${name}`,
  plus: " + ",
  answer: (answer) => ` → ${answer}`,
  problem: {
    rule: (name, n) => (name === null ? `rule ${n}` : `rule ${quoted(name)}`),
    field: (where, field) => `${where}, ${field}`,
    at: (where, problem) => `${where}: ${problem}`,
    set: 'must be an object with "steps", "lanes", or both',
    setField: (key) => `unknown field ${quoted(key)} (a set has "steps" and "lanes")`,
    list: "must be a list",
    alias: "must be a lane's alias",
    stepForm: 'must be "ALIAS: Name" or { "step": "ALIAS: Name", "answer": "label" }',
    stepField: (key) => `unknown field ${quoted(key)} (a step has "step" and "answer")`,
    answerLabel: "must be the label of an arrow",
    answerPlace: (field) => `an answer belongs in "pass" or "from", not in ${quoted(field)}`,
    emptySet: "names no steps and no lanes",
    rulesObject: 'the rules must be an object: { "rules": [ ... ] }',
    rulesField: (key) => `unknown field ${quoted(key)} (the rules are an object with "rules")`,
    noRules: 'no list "rules"',
    emptyRules: '"rules" is empty: a rules file holds one rule at least',
    ruleObject: "must be an object",
    name: '"name" must be a text',
    noKind: (kinds) => `no "kind" (${kinds.join(" or ")})`,
    unknownKind: (kind, kinds) => `unknown kind ${quoted(kind)} (the kinds are ${kinds.join(" and ")})`,
    ruleField: (key, kind, fields) => `unknown field ${quoted(key)} (a rule of kind ${kind} has ${fields.map(quoted).join(", ")})`,
    missing: (field) => `no ${quoted(field)}`,
    unknownLane: (alias, named) => `no lane ${quoted(alias)}${named ? `; lanes are named by their aliases (${named.alias} = ${named.displayName})` : ""}`,
    stepNoLane: (step) => `the step ${quoted(step)} names no lane; write it as "ALIAS: Name"`,
    stepLane: (step, problem) => `the step ${quoted(step)}: ${problem}`,
    noStep: (label, alias, laneName, like) => `no step ${quoted(label)} in lane ${alias} (${laneName})${like === undefined ? "" : `; did you mean ${quoted(like)}?`}`,
    spanLanes: (step, full) => `the step ${quoted(step)} does not name all the lanes of the step across lanes ${quoted(full)}; write it as ${quoted(full)}`,
    notDecisionAnswer: (step, answer) => `${quoted(step)} is not a decision, so it has no answer ${quoted(answer)}`,
    noAnswer: (step, answer, answers) => `the decision ${quoted(step)} has no answer ${quoted(answer)} (its answers: ${answers.length === 0 ? "none" : answers.map(quoted).join(", ")})`,
    laneNoSteps: (alias, name) => `lane ${alias} (${name}) has no steps`,
    notDecision: (step) => `${quoted(step)} is not a decision`,
    noDecision: "names no decision",
  },
};

const JA: PolicyWording = {
  summary: (rules, violated, unchecked) => {
    if (rules === 0) return "当てはまるルールはありません";
    if (violated + unchecked === 0) return `ルール ${rules} 件はすべて成り立ちます`;
    const parts = [violated > 0 ? `${violated} 件が成り立たず` : "", unchecked > 0 ? `${unchecked} 件は未確認` : ""].filter(Boolean);
    return `ルール ${rules} 件のうち ${parts.join("、")}${unchecked > 0 ? "です" : ""}`.replace(/成り立たず$/, "成り立ちません");
  },
  rule: (n) => `ルール ${n}`,
  line: (status, name) => ({ holds: `成立：${name}`, violated: `違反：${name}`, unchecked: `未確認：${name}（作業量の上限で、このルールの前に確認を打ち切りました）` })[status],
  way: "通らない道筋：",
  decisions: "その矢印がない分岐：",
  name: (name) => `ルール「${name}」`,
  step: (lane, name) => `${lane}：${name}`,
  plus: "＋",
  answer: (answer) => ` → 「${answer}」`,
  problem: {
    rule: (name, n) => (name === null ? `ルール ${n}` : `ルール「${name}」`),
    field: (where, field) => `${where}${where.endsWith("」") ? "" : " "}の ${field}`,
    at: (where, problem) => `${where}：${problem}`,
    set: '"steps" か "lanes"、またはその両方を持つオブジェクトにしてください',
    setField: (key) => `未知のフィールド ${quoted(key)} です（集合が持てるのは "steps" と "lanes" です）`,
    list: "リストにしてください",
    alias: "レーンの別名にしてください",
    stepForm: '"別名: 名前" か { "step": "別名: 名前", "answer": "ラベル" } にしてください',
    stepField: (key) => `未知のフィールド ${quoted(key)} です（ステップが持てるのは "step" と "answer" です）`,
    answerLabel: "矢印のラベルにしてください",
    answerPlace: (field) => `答えを書けるのは "pass" と "from" だけです（${quoted(field)} には書けません）`,
    emptySet: "ステップもレーンも指定していません",
    rulesObject: 'ルールはオブジェクトにしてください：{ "rules": [ ... ] }',
    rulesField: (key) => `未知のフィールド ${quoted(key)} です（ルールは "rules" を持つオブジェクトです）`,
    noRules: '"rules" のリストがありません',
    emptyRules: '"rules" が空です。ルールファイルには 1 つ以上のルールを書きます',
    ruleObject: "オブジェクトにしてください",
    name: '"name" は空でない文字列にしてください',
    noKind: (kinds) => `"kind" がありません（${kinds.map(quoted).join(" か ")}）`,
    unknownKind: (kind, kinds) => `未知の種類 ${quoted(kind)} です（種類は ${kinds.map(quoted).join(" と ")} です）`,
    ruleField: (key, kind, fields) => `未知のフィールド ${quoted(key)} です（種類 ${quoted(kind)} のルールが持てるのは ${fields.map(quoted).join("、")} です）`,
    missing: (field) => `${quoted(field)} がありません`,
    unknownLane: (alias, named) => `レーン「${alias}」がありません${named ? `。レーンは別名で指定します（${named.alias} = ${named.displayName}）` : ""}`,
    stepNoLane: (step) => `ステップ「${step}」にレーンがありません。"別名: 名前" と書いてください`,
    stepLane: (step, problem) => `ステップ「${step}」の${problem}`,
    noStep: (label, alias, laneName, like) => `レーン ${alias}（「${laneName}」）にステップ「${label}」がありません${like === undefined ? "" : `。「${like}」のことですか？`}`,
    spanLanes: (step, full) => `ステップ「${step}」には、複数のレーンにまたがるステップ「${full}」のレーンがすべては書かれていません。「${full}」と書いてください`,
    notDecisionAnswer: (step, answer) => `「${step}」は分岐ではないので、答え「${answer}」はありません`,
    noAnswer: (step, answer, answers) => `分岐「${step}」に答え「${answer}」はありません（答え：${answers.length === 0 ? "なし" : answers.map((a) => `「${a}」`).join("、")}）`,
    laneNoSteps: (alias, name) => `レーン ${alias}（「${name}」）にステップがありません`,
    notDecision: (step) => `「${step}」は分岐ではありません`,
    noDecision: "分岐を指定していません",
  },
};

/**
 * The words for a language.
 *
 * @throws RangeError for a language other than "en" and "ja"
 */
function policyWording(locale: Locale = "en"): PolicyWording {
  if (locale === "en") return EN;
  if (locale === "ja") return JA;
  throw localeError(locale);
}

/**
 * The results of {@link checkPolicy} as text a person reads (DD-089): a
 * line that counts the rules violated, then each rule with whether it
 * holds; a violated `must-pass` with its way, step by step, each with its
 * lane's name and the label of the arrow it takes ("→ hotfix"); a violated
 * `branch-to` with its decisions.
 *
 * @param diagram - The parsed diagram the rules were checked on
 * @param results - The result of {@link checkPolicy}
 * @param options - Language
 * @returns Lines of text, separated by "\n", without a last line end
 * @throws RangeError for invalid option values
 */
export function policyText(diagram: ParseResult, results: readonly PolicyResult[], options: PolicyTextOptions = {}): string {
  options = stated(options);
  checkChoice("locale", options.locale, LOCALES);
  const w = options.locale === "ja" ? JA : EN;
  const nodes = new Map(diagram.nodes.map((n) => [n.id, n]));
  const lanes = new Map(diagram.lanes.map((l) => [l.alias, l.displayName]));
  // A step across lanes is named with all its lanes (DD-124)
  const step = (id: string): string => w.step((nodes.get(id)!.lanes ?? [nodes.get(id)!.lane]).map((lane) => lanes.get(lane)!).join(w.plus), nodes.get(id)!.label);
  const violated = results.filter((r) => r.status === "violated").length;
  const unchecked = results.filter((r) => r.status === "unchecked").length;
  const lines = [w.summary(results.length, violated, unchecked)];
  for (const r of results) {
    lines.push(`  ${w.line(r.status, r.name == null ? w.rule(r.rule) : w.name(r.name))}`);
    if (r.way) {
      lines.push(`    ${w.way}`);
      r.way.forEach((id, k) => {
        const answer = r.labels?.[k];
        lines.push(`      ${step(id)}${typeof answer === "string" ? w.answer(answer) : ""}`);
      });
    }
    if (r.decisions) lines.push(`    ${w.decisions}`, ...r.decisions.map((id) => `      ${step(id)}`));
  }
  return lines.join("\n");
}
