/**
 * Checks a diagram source for likely mistakes that still parse (DD-047):
 * the same name written two ways (which makes two steps), lanes and phases
 * without steps, and loose ends. In a large diagram a misspelled name quietly
 * becomes a new step that nobody finds in the drawing. So does syntax that
 * is not this DSL's and ends up inside a name (DD-065, DD-083): "->", "<--",
 * a bare "--", a label between pipes, shape brackets typed in full width,
 * Mermaid's braces and nodes with an id. A decision's arrow without a label
 * is noted, and so are a decision with one way out and a loop that nothing
 * leaves (DD-085). Three lines of other notations are read as something else
 * entirely (DD-084): "C => S: Order" defines a lane, a step between two
 * arrows becomes the label of one, and a lane's alias after an arrow is the
 * name of a step. An arrow in a comment after content is noted as well: the
 * "#" of "Ticket # 42 --> B: Fix" hides the rest of the statement.
 */

import type { Locale, NodeMention, ParseResult, SourceEdit } from "./types.js";
import { parse, readSource } from "./parser.js";
import { arrowBetween, drawnArrow, factsOf, repeatedAnswers, standsBetween } from "./checkfacts.js";
import type { Facts, Place, Step } from "./checkfacts.js";
import {
  ARROW_IN_NAME,
  ARROW_LANE,
  BACK_ARROW,
  LABEL_IN_PIPES,
  SHAPE_FORMS,
  STEP_LABEL,
  TRAILING_MARK,
  WIDE_ALIAS,
  WIDE_ARROW_AFTER_KANA,
  lookAlikeKey,
  meantAsSyntax,
  nearestArrow,
  otherShape,
  resolves,
  sameNameKey,
  shapeMeant,
  swapped,
  trailingMark,
  variantKey,
  withoutBlanks,
} from "./checknames.js";
import { checkWording } from "./checkwords.js";
import type { ArrowOr, CheckWording } from "./checkwords.js";
import { idEdits } from "./ids.js";
import { suggestLaneSwap, swappedLanes } from "./laneswap.js";
import type { LayoutOptions } from "./forms.js";
import { checkSource, laneSwapOptions, stated } from "./options.js";
import { arrowBehind } from "./statements.js";
import type { WrittenArrow } from "./statements.js";
import { applyEdits, coveredLanes, lanesOf, sourceLines, unseenAsCodes } from "./helpers.js";

/** Kind of a finding. */
export type CheckKind =
  | "similar-names"
  | "variant-names"
  | "empty-lane"
  | "empty-phase"
  | "similar-phases"
  | "no-way-in"
  | "no-way-out"
  | "looks-like-arrow"
  | "looks-like-label"
  | "looks-like-shape"
  | "looks-like-lane"
  | "looks-like-step"
  | "unindented-line"
  | "arrow-in-comment"
  | "unlabeled-branch"
  | "single-branch"
  | "closed-loop"
  | "repeated-answer"
  | "missing-id"
  | "low-ids-line"
  | "lane-swap";

/** One finding of {@link checkDiagram}. */
export interface CheckFinding {
  /** "warning": very likely a mistake; "note": worth a look, often intended */
  readonly severity: "warning" | "note";
  readonly kind: CheckKind;
  readonly message: string;
  /** 1-indexed source line where the finding shows, when known */
  readonly line?: number;
  /** 1-indexed column on that line (DD-053) */
  readonly column?: number;
  /** IDs ("ALIAS:Name") of the steps concerned */
  readonly nodes: readonly string[];
}

/**
 * One way to resolve a finding (DD-070), from {@link checkFixes}: the edits
 * give a source that still parses.
 */
export interface CheckFix {
  /** What the fix does, for a menu */
  readonly title: string;
  readonly edits: readonly SourceEdit[];
  /** Set on a fix that is very likely what was meant: an editor may apply it without asking */
  readonly preferred?: true;
}
/** Options of {@link checkDiagram} and {@link checkFixes}. */
export interface CheckOptions {
  /**
   * Language of the findings, the titles of their fixes, and the parse
   * errors (default "en", DD-106); names and code from the source stay as
   * written, and the kinds are the same in every language
   */
  readonly locale?: Locale;
  /**
   * Also look for the swap of two neighbouring lanes that leaves the fewest
   * crossings of arrows (`lane-swap`, DD-132; default false): `true`, or the
   * layout options that the diagram is drawn with. It takes trial drawings,
   * at most one less than there are lanes; without it the check draws nothing
   */
  readonly laneSwap?: boolean | LayoutOptions;
}

/** The arrow of this DSL with a head, for each line style */
const ARROW_OF: Readonly<Record<string, string>> = { solid: "-->", dotted: "..>", thick: "==>" };

/** Shapes that may end a flow without an arrow out */
const MAY_END = new Set(["end", "datastore", "document", "subprocess", "message"]);
/** Shapes that may start a flow without an arrow in */
const MAY_START = new Set(["start", "datastore", "document", "timer", "message"]);

/** A line of the source for a message, at most 40 characters of it: its end or its beginning */
function shortened(line: string, end: boolean): string {
  const chars = Array.from(line.trim());
  if (chars.length <= 40) return chars.join("");
  return end ? `…${chars.slice(-39).join("")}` : `${chars.slice(0, 39).join("")}…`;
}

/**
 * The "#" of a comment that holds an arrow, written against the word after
 * it (DD-084), or against the arrow where no word stands before that.
 */
function joinedHash(line: string, hash: number, arrow: number): string {
  const rest = line.slice(hash + 1, arrow).trim() || line.slice(arrow);
  return shortened(line[hash] + rest.split(/\s/)[0], false);
}

/**
 * Loops that nothing leaves (DD-085): groups of two steps or more that lead
 * to each other in a circle and from which no arrow leads to a step outside
 * the group. The groups are found as by Tarjan's algorithm for strongly
 * connected components, without recursion; only those that nothing leaves
 * are exact, and only those are kept.
 *
 * @param ids - IDs of the steps, in source order
 * @param arrows - The arrows, each from its first step to its second
 * @returns The loops in the order of their first steps, each in source order
 */
function closedLoops(ids: readonly string[], arrows: readonly { readonly from: string; readonly to: string }[]): string[][] {
  const next = new Map<string, string[]>(ids.map((id) => [id, []]));
  for (const a of arrows) next.get(a.from)!.push(a.to);
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const stack: string[] = [];
  const component = new Map<string, number>();
  const groups: string[][] = [];
  for (const root of ids) {
    if (index.has(root)) continue;
    const work: { id: string; edge: number }[] = [{ id: root, edge: 0 }];
    index.set(root, index.size);
    low.set(root, index.get(root)!);
    stack.push(root);
    while (work.length > 0) {
      const top = work[work.length - 1];
      const out = next.get(top.id)!;
      if (top.edge < out.length) {
        const to = out[top.edge++];
        if (!index.has(to)) {
          index.set(to, index.size);
          low.set(to, index.get(to)!);
          stack.push(to);
          work.push({ id: to, edge: 0 });
        } else {
          // Also into a group found already (Tarjan asks for steps still on the stack): that may join groups
          // that have an arrow out anyway, through this one, and never takes a step into a loop that nothing leaves
          low.set(top.id, Math.min(low.get(top.id)!, index.get(to)!));
        }
        continue;
      }
      work.pop();
      if (work.length > 0) {
        const parent = work[work.length - 1].id;
        low.set(parent, Math.min(low.get(parent)!, low.get(top.id)!));
      }
      if (low.get(top.id) !== index.get(top.id)) continue;
      const group: string[] = [];
      let id: string;
      do {
        id = stack.pop()!;
        component.set(id, groups.length);
        group.push(id);
      } while (id !== top.id);
      groups.push(group);
    }
  }
  const order = new Map(ids.map((id, i) => [id, i]));
  return groups
    .filter((group, k) => group.length > 1 && group.every((id) => next.get(id)!.every((to) => component.get(to) === k)))
    .map((group) => group.sort((a, b) => order.get(a)! - order.get(b)!))
    .sort((a, b) => order.get(a[0])! - order.get(b[0])!);
}

/** A step's name turned round at an arrow that points back (DD-083): what stands before the arrow, and the statement that says the rest */
function turnedRound(node: Step, arrow: RegExpExecArray): { before: string; turned: string } {
  const before = node.label.slice(0, arrow.index).trim();
  return { before, turned: `${node.label.slice(arrow.index + arrow[1].length).trim()} ${nearestArrow(arrow[1])} ${lanesOf(node)}: ${before}` };
}

/**
 * A fix as its maker proposes it (DD-144): the title in the words of a
 * language, the edits, and what must be true after them for the fix to be
 * offered. {@link offered} asks that; no maker tries its own edits.
 */
interface Proposal {
  readonly title: (w: CheckWording["fix"]) => string;
  readonly edits: readonly SourceEdit[];
  readonly preferred?: true;
  /** Asked of the diagram after the edits; without it, a source that still parses is enough */
  readonly holds?: (after: ParseResult, warned: Warned) => boolean;
}

/** What a proposal may ask of the warnings: how many there are now and after its edits, for which the check runs again */
interface Warned {
  readonly before: number;
  readonly after: () => number;
  /** Whether the finding of the fix is still told after the edits */
  readonly stillTold: () => boolean;
}

/**
 * The one place that decides whether a fix is offered: the source with its
 * edits still parses, and what the proposal asks is true of it.
 *
 * @param source - The text the finding is found in
 * @param proposals - The fixes proposed for the finding
 * @param finding - The finding itself
 * @param before - How many warnings the source has
 * @param locale - Language of the titles
 */
function offered(source: string, proposals: readonly Proposal[], finding: CheckFinding, before: number, locale: Locale | undefined): CheckFix[] {
  const w = checkWording(locale).fix;
  const stands = ({ edits, holds }: Proposal): boolean => {
    const edited = applyEdits(source, edits);
    let after: ParseResult;
    try {
      after = parse(edited);
    } catch {
      return false;
    }
    let checked: CheckFinding[] | undefined;
    const again = (): CheckFinding[] => (checked ??= checkDiagram(edited, { locale }));
    return holds === undefined || holds(after, { before, after: () => warnings(again()), stillTold: () => again().some((f) => f.kind === finding.kind && f.message === finding.message) });
  };
  return proposals.filter(stands).map(({ title, edits, preferred }) => ({ title: unseenAsCodes(title(w)), edits, ...(preferred && { preferred }) }));
}

/** Every step is written somewhere: its mentions in the order written */
function mentionsOf({ locations }: Facts, { id }: Step): NodeMention[] {
  return locations.mentions.filter((m) => m.id === id);
}

/** At how many places a step is written, by name or id */
function placesOf({ refs }: Facts, id: string): number {
  return refs.filter((ref) => ref.id === id).length;
}

/** Whether some place writes a step by the id alone (DD-130): it goes with the name, and an edit that makes more of the name than a name would miss it */
function byId({ refs }: Facts, { id }: Step): boolean {
  return refs.some((ref) => ref.nameless && ref.id === id);
}

/** The name as written at a mention */
function writtenName({ lines }: Facts, m: NodeMention): string {
  return (lines[m.line - 1] ?? "").slice(m.nameColumn - 1, m.nameEndColumn - 1);
}

/** An edit on one line, from a column up to another */
function onLine(line: number, column: number, endColumn: number, text: string): SourceEdit {
  return { line, column, endLine: line, endColumn, text };
}

/** An edit of a part of the name at a mention, by its place in the name */
function inName(m: NodeMention, from: number, to: number, text: string): SourceEdit {
  return onLine(m.line, m.nameColumn + from, m.nameColumn + to, text);
}

/** An edit of the whole name at a mention */
function wholeName(m: NodeMention, text: string): SourceEdit {
  return inName(m, 0, m.nameEndColumn - m.nameColumn, text);
}

/** An edit that takes a whole line out, with its line end when one follows */
function withoutLine({ lines }: Facts, line: number): SourceEdit {
  return line < lines.length ? { line, column: 1, endLine: line + 1, endColumn: 1, text: "" } : onLine(line, 1, lines[line - 1].length + 1, "");
}

/** What begins a new line after a mention: the source's line end, and the blanks its line begins with */
function newLine({ source, lines }: Facts, m: NodeMention): string {
  return (source.includes("\r\n") ? "\r\n" : "\n") + /^\s*/.exec(lines[m.line - 1])![0];
}

/** Whether every phase that has steps has some in the diagram after an edit (DD-101) */
function keepsPhases({ result }: Facts, after: ParseResult): boolean {
  const held = new Set(after.nodes.map((n) => n.phase));
  return result.nodes.every((n) => n.phase === undefined || held.has(n.phase));
}

/** One fix per spelling of steps whose names look the same: every other spelling becomes this one */
function oneName(facts: Facts, nodes: readonly Step[], sameToTheEye: boolean): Proposal[] {
  const counts = nodes.map((n) => placesOf(facts, n.id));
  const most = counts.reduce((a, b) => Math.max(a, b), -Infinity);
  const phases = new Set(nodes.map((n) => n.phase)).size;
  return nodes
    .map((kept, i): Proposal => {
      const edits = nodes.filter((other) => other !== kept).flatMap((other) => mentionsOf(facts, other).map((m) => wholeName(m, kept.label)));
      // The spelling written most often is very likely the one meant
      const preferred = sameToTheEye && counts[i] === most && counts.filter((c) => c === most).length === 1;
      return {
        title: (w) => w.spelling(kept.label, mentionsOf(facts, kept)[0].line),
        edits,
        ...(preferred && { preferred }),
        // Steps of several phases become one, of the phase where it is written first: not where that empties a phase
        ...(phases > 1 && { holds: (after) => keepsPhases(facts, after) }),
      };
    })
    .sort((a, b) => Number(b.preferred ?? false) - Number(a.preferred ?? false));
}

/** The lane out, with its place in the line of its group (DD-076): the alias and a comma, or the line of a group of this lane alone */
function withoutLane(facts: Facts, index: number): Proposal[] {
  const { result, locations } = facts;
  const { alias, displayName } = result.lanes[index];
  const edits = [withoutLine(facts, locations.lanes[index].line)];
  for (const group of locations.groups) {
    const k = group.lanes.findIndex((l) => l.alias === alias);
    if (k < 0) continue;
    if (group.lanes.length === 1) {
      edits.push(withoutLine(facts, group.line));
      continue;
    }
    const end = (at: number): number => group.lanes[at].column + group.lanes[at].alias.length;
    const [column, endColumn] = k + 1 < group.lanes.length ? [group.lanes[k].column, group.lanes[k + 1].column] : [end(k - 1), end(k)];
    edits.push(onLine(group.line, column, endColumn, ""));
  }
  return [{ title: (w) => w.removeLane(alias, displayName), edits }];
}

/** Every line of a phase out: it may be written several times */
function withoutPhase(facts: Facts, name: string): Proposal[] {
  return [{ title: (w) => w.removePhase(name), edits: facts.locations.phases.filter((p) => p.name === name).map((p) => withoutLine(facts, p.line)) }];
}

/**
 * The name of a phase as it stands in its line: the text after "phase" up
 * to an inline comment or the end of the line, without the spaces after it.
 * Next to a control character, which the reader takes for a space, it is not
 * the name of the statement.
 */
function writtenPhase(rest: string): string {
  const comment = /\s[#＃](\s|$)/.exec(rest);
  return (comment ? rest.slice(0, comment.index) : rest).trimEnd();
}

/** One fix per spelling of phases whose names look the same: the lines of the others take it */
function onePhaseName({ lines, locations, phaseAt }: Facts, names: readonly string[]): Proposal[] {
  return names.map((kept) => ({
    title: (w) => w.spelling(kept, phaseAt.get(kept)!.line),
    edits: locations.phases
      .filter((p) => p.name !== kept && names.includes(p.name))
      .map((p) => {
        // The name as written: from the first character after "phase" to the end of the line's content
        const text = lines[p.line - 1];
        const start = p.column - 1 + "phase".length + (/^\s*/.exec(text.slice(p.column - 1 + "phase".length))?.[0].length ?? 0);
        return onLine(p.line, start + 1, start + 1 + writtenPhase(text.slice(start)).length, kept);
      }),
  }));
}

/** The nearest arrows of this DSL for those in a name, or the one that points back turned round */
function nearestArrows(facts: Facts, node: Step, arrows: readonly RegExpExecArray[]): Proposal[] {
  if (arrows.some((a) => BACK_ARROW.test(a[1]))) return turnedArrow(facts, node, arrows);
  if (byId(facts, node)) return [];
  const other = arrows.find((a) => !WIDE_ARROW_AFTER_KANA.test(a[1]))?.[1];
  const edits = mentionsOf(facts, node).flatMap((m) =>
    arrows.map((arrow) => {
      const end = arrow.index + arrow[1].length;
      // The parser reads the arrow after kana once a space stands before it
      if (WIDE_ARROW_AFTER_KANA.test(arrow[1])) return inName(m, end - 3, end - 3, " ");
      const before = arrow.index > 0 && !/\s/.test(node.label[arrow.index - 1]) ? " " : "";
      const after = /\s/.test(node.label[end]) ? "" : " ";
      return inName(m, arrow.index, end, `${before}${nearestArrow(arrow[1])}${after}`);
    })
  );
  return [{ title: (w) => (other ? w.nearestArrow(nearestArrow(other), other) : w.spaceBeforeArrow), edits, preferred: true }];
}

/**
 * The arrow of a name that points back turned round (DD-083), only where
 * that is certainly right: the one arrow of a step written once, last on
 * its line, whose rest is one step; the arrow goes on a line of its own below
 */
function turnedArrow(facts: Facts, node: Step, arrows: readonly RegExpExecArray[]): Proposal[] {
  const [m] = mentionsOf(facts, node);
  if (arrows.length !== 1 || placesOf(facts, node.id) !== 1 || !/^\s*(?:[#＃](?:\s.*)?)?$/.test(facts.lines[m.line - 1].slice(m.nameEndColumn - 1))) return [];
  const { before, turned } = turnedRound(node, arrows[0]);
  // At most the one turned round is new (it may be there already); inside a list, the members' arrows would be too.
  // The arrows as they were have the step under its own name
  const renamed = (id: string): string => (id === node.id ? `${node.lane}:${before}` : id);
  const known = new Set(facts.result.edges.map((e) => `${renamed(e.from)}>${renamed(e.to)}`));
  return [
    {
      title: (w) => w.turnArrow(turned),
      edits: [wholeName(m, `${before}${newLine(facts, m)}${turned}`)],
      preferred: true,
      holds: (after) => after.edges.filter((e) => !known.has(`${e.from}>${e.to}`)).length <= 1,
    },
  ];
}

/** The label between pipes at the start of a name inside the arrow before it, at every place the step is written, or not at all */
function labelInArrow(facts: Facts, node: Step, pipes: RegExpExecArray): Proposal[] {
  if (byId(facts, node)) return [];
  const { lines, broken, arrowsOn } = facts;
  const label = pipes[1].trim();
  const length = pipes[0].length + /^\s*/.exec(node.label.slice(pipes[0].length))![0].length;
  const edits: SourceEdit[] = [];
  for (const m of mentionsOf(facts, node)) {
    const own = lines[m.line - 1] ?? "";
    // The arrow that ends right before the reference, when it has no label yet: at the end of the
    // line that goes on with it, when the reference begins its own (DD-128)
    const above = own.slice(0, m.column - 1).trim() === "" ? broken.find((b) => b.next === m.line) : undefined;
    const beside = (a: WrittenArrow): boolean => a.endColumn <= m.column && own.slice(a.endColumn - 1, m.column - 1).trim() === "";
    const arrow = above ? arrowsOn.get(above.line)?.at(-1) : arrowsOn.get(m.line)?.find(beside);
    if (!arrow || arrow.label !== null) return [];
    const { line: at, endColumn: end } = arrow;
    // "--" and ">" take the label and one more "--" between them: -->, ..>, ==>, and --- alike
    const dashes = lines[at - 1].slice(end - 4, end - 2);
    // The pipes go; a space stays between the arrow and the step
    const gap = !above && end === m.column ? " " : "";
    edits.push(onLine(at, end - 1, end - 1, `${label}${dashes}`), inName(m, 0, length, gap));
  }
  return [{ title: (w) => w.labelInArrow(label), edits, preferred: true }];
}

/** A lane's alias in half width, only where the name is all there is: after a lane or inside a shape it would stay a name */
function halfWidthAlias(facts: Facts, node: Step, wide: RegExpExecArray): Proposal[] {
  const alias = wide[1].normalize("NFKC");
  const mentions = mentionsOf(facts, node);
  if (mentions.some((m) => m.nameColumn !== m.column)) return [];
  return [{ title: (w) => w.halfWidthAlias(alias), edits: mentions.map((m) => inName(m, 0, wide[0].length, `${alias}:`)), preferred: true }];
}

/** A shape in half-width brackets, `text`, for one in full width */
function halfWidthBrackets(facts: Facts, node: Step, text: string): Proposal[] {
  return [{ title: (w) => w.halfWidthBrackets(text), edits: mentionsOf(facts, node).map((m) => wholeName(m, text)), preferred: true }];
}

/** The shape or the list of this DSL for one of another notation */
function shapeOfThisNotation(facts: Facts, node: Step, { found, text }: NonNullable<ReturnType<typeof otherShape>>): Proposal[] {
  const mentions = mentionsOf(facts, node);
  if (found.form !== "list") {
    if (!resolves(text, node.type)) return [];
    return [{ title: (w) => w.writeShape(node.type === "normal" ? text : SHAPE_FORMS[node.type](text)), edits: mentions.map((m) => wholeName(m, text)), preferred: true }];
  }
  // A list where it is written (DD-116): { ends its line, a member on each line, } begins the next.
  // Written twice, the other place stays a step in braces between commas, and the list is not offered
  const [m] = mentions;
  const line = newLine(facts, m);
  return [
    {
      title: (w) => w.writeList(found.members.length),
      edits: [wholeName(m, `{${found.members.map((member) => `${line}  ${member}`).join("")}${line}}`)],
      preferred: true,
      holds: (after) => after.nodes.every((n) => otherShape(n.label, n.type, facts.aliases)?.found.form !== "list"),
    },
  ];
}

/** The mark goes wherever the step is written (DD-116): the name without it is the one meant */
function withoutMark(facts: Facts, node: Step, mark: string): Proposal[] {
  const edits = mentionsOf(facts, node).flatMap((m) => {
    const name = writtenName(facts, m);
    const at = TRAILING_MARK.exec(name);
    return at ? [inName(m, at.index, name.length, "")] : [];
  });
  return edits.length > 0 ? [{ title: (w) => w.removeMark(mark), edits, preferred: true }] : [];
}

/** A step between two arrows for one read as a label: the beginning of the arrow takes the head of its kind, "-- W: Pick -->" becomes "--> W: Pick -->" */
function stepBetween({ line, column }: Place, drawn: string): Proposal[] {
  // One way and with a head
  if (drawn.startsWith("<") || drawn.endsWith("---")) return [];
  return [
    {
      title: (w) => w.stepBetween(`${drawn.slice(0, 2)}>`, drawn.slice(2, -3).trim()),
      edits: [onLine(line, column + 2, column + 2, ">")],
      preferred: true,
      // Certainly right only where the finding goes and nothing new is warned about (a step written twice, a name like another)
      holds: (_after, warned) => warned.after() < warned.before && !warned.stillTold(),
    },
  ];
}

/** One fix per spelling of an answer, that every arrow from the decision to the step takes (DD-109) */
function oneAnswer(facts: Facts, decision: string, to: string, answers: readonly string[]): Proposal[] {
  const { refs, broken, arrowsOn } = facts;
  return [...new Set(answers)].flatMap((kept): Proposal[] => {
    const edits: SourceEdit[] = [];
    refs.forEach((m, k) => {
      const next = refs[k + 1];
      if (m.id !== decision || next?.id !== to) return;
      for (const a of arrowsOn.get(m.line) ?? []) {
        if (!standsBetween(a, m, next, broken) || a.label === null || a.label === kept || !answers.includes(a.label)) continue;
        // From the arrow as drawn: behind "＜" in full width this is one character before the label's own place
        const written = drawnArrow(facts, a);
        const open = (written.startsWith("<") ? 1 : 0) + 2;
        const inner = written.slice(open, -3);
        const column = a.column + open + inner.length - inner.trimStart().length;
        edits.push(onLine(a.line, column, column + inner.trim().length, kept));
      }
    });
    if (edits.length === 0) return [];
    // Only where the edits leave every arrow of the group with that answer
    const holds = (after: ParseResult): boolean => !repeatedAnswers(after).some((g) => g.decision === decision && g.ways.some((way) => way.label === kept));
    return [{ title: (w) => w.oneAnswer(kept), edits, holds }];
  });
}

/** Not a preferred fix: the line may as well be a statement of its own, below one that was cut */
function indented(line: number): Proposal[] {
  return [{ title: (w) => w.indent, edits: [onLine(line, 1, 1, "  ")] }];
}

/**
 * The step before the "#" takes the text into its name: only where it is written nowhere else, and its line does not
 * go on with the next one. Not a preferred fix: the comment may be one
 */
function hashJoined(facts: Facts, step: string, { line, column }: Place, joined: string): Proposal[] {
  const { lines, broken, result } = facts;
  if (placesOf(facts, step) !== 1 || broken.some((b) => b.line === line)) return [];
  const blanks = /^\s*/.exec(lines[line - 1].slice(column))![0].length;
  return [
    {
      title: (w) => w.joinHash(joined),
      edits: [onLine(line, column + 1, column + blanks + 1, "")],
      // Only where it gives an arrow back and nothing new is warned about
      holds: (after, warned) => after.edges.length > result.edges.length && warned.after() <= warned.before,
    },
  ];
}

/** Ids as `suiren ids --add` writes them, but for the steps with an id, whose places stay as they are */
function nextIds({ source, refs }: Facts, without: readonly Step[]): Proposal[] {
  const ids = new Set(without.map((n) => n.id));
  const kept = new Set(refs.flatMap((ref) => (ids.has(ref.id) ? [] : [`${ref.line}:${ref.column}`])));
  try {
    return [{ title: (w) => w.giveIds(without.length), edits: idEdits(source, "add").edits.filter((e) => !kept.has(`${e.line}:${e.column}`)) }];
  } catch {
    // No number is left
    return [];
  }
}

/** The highest id of the text on its `ids` line */
function raisedIds({ line, column }: Place, endColumn: number, highest: number): Proposal[] {
  return [{ title: (w) => w.raiseIds(highest), edits: [onLine(line, column, endColumn, `ids ${highest}`)] }];
}

/** Two neighbouring definitions change places from the alias to the end of the line, comments on it included (DD-132) */
function lanesSwapped({ lines, result, locations }: Facts, at: number): Proposal[] {
  const [first, second] = [locations.lanes[at], locations.lanes[at + 1]];
  if (at <= 0 || !second) return [];
  const rest = (place: Place): string => lines[place.line - 1].slice(place.column - 1);
  const inPlaceOf = (place: Place, text: string): SourceEdit => onLine(place.line, place.column, lines[place.line - 1].length + 1, text);
  // A comment on a line above either, below the lane before, may tell of one lane and would then stand at the other
  if (lines.slice(locations.lanes[at - 1].line, second.line - 1).some((line) => /^\s*[#＃]/.test(line))) return [];
  return [
    {
      title: (w) => w.swapLanes(result.lanes[at].displayName, result.lanes[at + 1].displayName),
      edits: [inPlaceOf(first, rest(second)), inPlaceOf(second, rest(first))],
      // Only where the diagram is as it is but for the two lanes: a step or a group written between the two
      // definitions may be an error then, or read as something else
      holds: (after) => JSON.stringify(after) === JSON.stringify(swappedLanes(result, at)),
    },
  ];
}

/** A step with a loose end as a start or an end. A shape written once applies everywhere: the first mention takes it */
function marked(facts: Facts, node: Step, end: boolean): Proposal[] {
  const [first] = mentionsOf(facts, node);
  const [open, close] = end ? ["((", "))"] : ["(", ")"];
  return [{ title: (w) => w.mark(node.label, end, `${open}${node.label}${close}`), edits: [wholeName(first, `${open}${writtenName(facts, first)}${close}`)] }];
}

/** What a rule found: its place in the text, its steps, and the ways to resolve it, made when they are asked for */
interface Found {
  readonly severity: CheckFinding["severity"];
  readonly kind: CheckKind;
  /** The sentence of the finding, in the words of a language */
  readonly say: (w: CheckWording) => string;
  readonly at: Partial<Place> | undefined;
  readonly nodes: readonly string[];
  readonly fixes?: () => readonly Proposal[];
}

/** One rule of the check: it gets the facts and nothing else, and hands out what it found in source order. */
interface Rule {
  readonly name: string;
  /** The kinds of finding it tells */
  readonly kinds: readonly CheckKind[];
  readonly find: (facts: Facts) => readonly Found[];
}

/** A step as a finding names it */
function named(w: CheckWording, node: Step): string {
  return w.step(node.label, lanesOf(node));
}

/** The first three steps of a finding about many, each named, and how many more there are */
function firstNamed(w: CheckWording, nodes: readonly Step[]): [steps: string[], more: number] {
  const steps = nodes.slice(0, 3).map((n) => named(w, n));
  return [steps, nodes.length - steps.length];
}

/** Steps of one lane, in source order */
interface NameGroup {
  readonly lane: string;
  readonly nodes: readonly Step[];
}

/**
 * Steps of one lane under one key, two or more, in source order; a step
 * across lanes (DD-124) is a step of each lane it covers, and the same steps
 * found in two of its lanes are one group
 */
function grouped({ result }: Facts, key: (label: string) => string): NameGroup[] {
  const groups = new Map<string, NameGroup>();
  for (const node of result.nodes) {
    for (const lane of coveredLanes(node)) {
      const k = `${lane}:${key(node.label)}`;
      groups.set(k, { lane, nodes: [...(groups.get(k)?.nodes ?? []), node] });
    }
  }
  const seen = new Set<string>();
  return [...groups.values()].filter((g) => {
    const ids = g.nodes.map((n) => n.id).join("\n");
    if (g.nodes.length < 2 || seen.has(ids)) return false;
    seen.add(ids);
    return true;
  });
}

/** The key under which the names of steps are one to {@link similarNames}: they look the same, or do so without their blanks */
const similarKey = (label: string): string => withoutBlanks(lookAlikeKey(label));

/** Names of one lane that look the same and are not (DD-047, DD-068) */
function similarNames(facts: Facts): Found[] {
  return grouped(facts, similarKey).map(({ lane, nodes }) => {
    const width = new Set(nodes.map((n) => withoutBlanks(sameNameKey(n.label)))).size === 1;
    return {
      severity: "warning",
      kind: "similar-names",
      say: (w) => w.similarNames(w.names(nodes.map((n) => n.label)), lane, width, nodes.length),
      at: facts.nodeAt.get(nodes[1].id),
      nodes: nodes.map((n) => n.id),
      fixes: () => oneName(facts, nodes, true),
    };
  });
}

/** One name spelled two ways (DD-068): of names that look the same, which are for {@link similarNames}, only the first counts */
function variantNames(facts: Facts): Found[] {
  const variants = grouped(facts, variantKey).map(
    ({ lane, nodes }): NameGroup => ({ lane, nodes: nodes.filter((n, i) => nodes.findIndex((o) => similarKey(o.label) === similarKey(n.label)) === i) })
  );
  // and names in which two neighbors changed places
  const letters = (label: string): string => Array.from(lookAlikeKey(label)).sort().join("");
  const pairs = grouped(facts, letters).flatMap(({ lane, nodes }) =>
    nodes.flatMap((a, i) => nodes.slice(i + 1).flatMap((b): NameGroup[] => (similarKey(a.label) !== similarKey(b.label) && swapped(lookAlikeKey(a.label), lookAlikeKey(b.label)) ? [{ lane, nodes: [a, b] }] : [])))
  );
  return [...variants, ...pairs]
    .filter(({ nodes }) => nodes.length > 1)
    .map(({ lane, nodes }) => ({
      severity: "note",
      kind: "variant-names",
      say: (w) => w.variantNames(w.names(nodes.map((n) => n.label)), lane, nodes.length),
      at: facts.nodeAt.get(nodes[1].id),
      nodes: nodes.map((n) => n.id),
      fixes: () => oneName(facts, nodes, false),
    }));
}

/** A line with "=>" read as a lane (DD-084) */
function arrowLanes({ result, aliases, laneAt }: Facts): Found[] {
  return result.lanes.flatMap((lane): Found[] => {
    const arrow = ARROW_LANE.exec(lane.displayName);
    if (!arrow || !aliases.has(arrow[2])) return [];
    const [, written, to, rest] = arrow;
    return [{ severity: "warning", kind: "looks-like-arrow", say: (w) => w.arrowLane(lane.alias, lane.displayName, written, to, rest), at: laneAt.get(lane.alias), nodes: [] }];
  });
}

/** Lanes without steps (DD-047): a step across lanes is in every lane it covers */
function emptyLanes(facts: Facts): Found[] {
  const { result, laneAt } = facts;
  return result.lanes.flatMap((lane, index): Found[] => {
    if (result.nodes.some((n) => n.lane === lane.alias || n.lanes?.includes(lane.alias))) return [];
    return [{ severity: "warning", kind: "empty-lane", say: (w) => w.emptyLane(lane.alias, lane.displayName), at: laneAt.get(lane.alias), nodes: [], fixes: () => withoutLane(facts, index) }];
  });
}

/** Phases without steps (DD-075), with the steps written under their lines, which belong to where they are written first */
function emptyPhases(facts: Facts): Found[] {
  const { result, locations, refs, phaseAt } = facts;
  return (result.phases ?? []).flatMap(({ name }): Found[] => {
    if (result.nodes.some((n) => n.phase === name)) return [];
    const lines = locations.phases.map((p, i) => ({ ...p, end: locations.phases[i + 1]?.line ?? Infinity })).filter((p) => p.name === name);
    const below = new Set(refs.filter((m) => lines.some((p) => m.line > p.line && m.line < p.end)).map((m) => m.id));
    return [{ severity: "warning", kind: "empty-phase", say: (w) => w.emptyPhase(name, below.size > 0), at: phaseAt.get(name), nodes: [...below], fixes: () => withoutPhase(facts, name) }];
  });
}

/** Phases whose names look the same and are not (DD-075), as the names of steps do (see {@link lookAlikeKey}) */
function similarPhases(facts: Facts): Found[] {
  const { result, phaseAt } = facts;
  const groups = new Map<string, string[]>();
  for (const { name } of result.phases ?? []) groups.set(lookAlikeKey(name), [...(groups.get(lookAlikeKey(name)) ?? []), name]);
  return [...groups.values()]
    .filter((names) => names.length > 1)
    .map((names) => {
      const width = new Set(names.map(sameNameKey)).size === 1;
      return { severity: "warning", kind: "similar-phases", say: (w) => w.similarPhases(w.names(names), width, names.length), at: phaseAt.get(names[1]), nodes: [], fixes: () => onePhaseName(facts, names) };
    });
}

/** One thing meant as syntax in the name of a step */
interface Meant extends Pick<Found, "fixes"> {
  readonly kind: "looks-like-arrow" | "looks-like-label" | "looks-like-lane" | "looks-like-shape";
  /** `step` names the step */
  readonly say: (w: CheckWording, step: string) => string;
}

/** An arrow of another notation before the alias of a lane (DD-065, DD-083) */
function arrowInName(facts: Facts, node: Step): Meant[] {
  const { aliases } = facts;
  const arrows = [...node.label.matchAll(new RegExp(ARROW_IN_NAME.source, "g"))].filter((m) => aliases.has(m[2]));
  if (arrows.length === 0) return [];
  const [arrow] = arrows;
  const nearest = nearestArrow(arrow[1]);
  const or: ArrowOr = nearest === "---" ? "arrow" : /^(?:={2,}|\.{2,})$/.test(arrow[1]) ? "line" : null;
  const say: Meant["say"] = (w, step) => {
    // "ーー＞" is read as an arrow (the parser, DD-065), but not right after kana
    if (WIDE_ARROW_AFTER_KANA.test(arrow[1])) return w.arrowAfterKana(step);
    return BACK_ARROW.test(arrow[1]) ? w.backArrow(step, arrow[1], turnedRound(node, arrow).turned) : w.otherArrow(step, arrow[1], nearest, or);
  };
  return [{ kind: "looks-like-arrow", say, fixes: () => nearestArrows(facts, node, arrows) }];
}

/** A label between pipes (DD-065), an alias in full width (DD-065), and a name that is a lane's alias (DD-084) */
function labelOrLaneInName(facts: Facts, node: Step): Meant[] {
  const { aliases, namedLikeLane } = facts;
  const meant: Meant[] = [];
  const label = LABEL_IN_PIPES.exec(node.label);
  if (label) meant.push({ kind: "looks-like-label", say: (w, step) => w.pipeLabel(step, label[1].trim()), fixes: () => labelInArrow(facts, node, label) });
  const wide = WIDE_ALIAS.exec(node.label);
  const alias = wide?.[1].normalize("NFKC") ?? "";
  if (wide && aliases.has(alias)) meant.push({ kind: "looks-like-lane", say: (w, step) => w.wideAlias(step, alias), fixes: () => halfWidthAlias(facts, node, wide) });
  if (namedLikeLane.has(node.id)) meant.push({ kind: "looks-like-lane", say: (w, step) => w.laneNamed(step, node.lane, node.label) });
  return meant;
}

/** A shape in full-width brackets (DD-065), else one of another notation (DD-083); and a mark at the end (DD-116) */
function shapeInName(facts: Facts, node: Step): Meant[] {
  const { aliases } = facts;
  const kind = "looks-like-shape";
  const meant: Meant[] = [];
  const wide = node.type === "normal" ? shapeMeant(node.label) : null;
  if (wide) meant.push({ kind, say: (w, step) => w.wideShape(step, w.shape[wide.shape], wide.written), fixes: () => halfWidthBrackets(facts, node, wide.written) });
  const other = wide ? null : otherShape(node.label, node.type, aliases);
  if (other) meant.push({ kind, say: (w, step) => w.otherShape(step, other.found), fixes: () => shapeOfThisNotation(facts, node, other) });
  const mark = trailingMark(node.label);
  if (mark) meant.push({ kind, say: (w, step) => w.trailingMark(step, mark.mark, mark.name), fixes: () => withoutMark(facts, node, mark.mark) });
  return meant;
}

/** Names of steps that hold what was meant as syntax: one rule, so that what one name holds is told together */
function syntaxInNames(facts: Facts): Found[] {
  return facts.result.nodes.flatMap((node) =>
    [...arrowInName(facts, node), ...labelOrLaneInName(facts, node), ...shapeInName(facts, node)].map(
      ({ kind, say, fixes }): Found => ({ severity: "warning", kind, say: (w) => say(w, named(w, node)), at: facts.nodeAt.get(node.id), nodes: [node.id], fixes })
    )
  );
}

/** A label that reads like a step (DD-084): "S: Ship <-- W: Pick --> C: Done", "S: Receive -- W: Pick --> C: Done" */
function stepLabels(facts: Facts): Found[] {
  return facts.result.edges.flatMap((edge): Found[] => {
    const { label, heads } = edge;
    if (label === null || !facts.aliases.has(STEP_LABEL.exec(label)?.[1] ?? "")) return [];
    const [from, to] = [facts.nodeById.get(edge.from)!, facts.nodeById.get(edge.to)!];
    const arrow = ARROW_OF[edge.line ?? "solid"];
    const [first, last] = [`${lanesOf(from)}: ${from.label}`, `${lanesOf(to)}: ${to.label}`];
    const say = (w: CheckWording): string =>
      heads === "both"
        ? w.stepLabelBoth(named(w, from), named(w, to), label, `${label} ${arrow} ${first}`, `${label} ${arrow} ${last}`)
        : w.stepLabelOne(named(w, from), named(w, to), label, arrow.slice(0, 2), `${first} ${arrow} ${label} ${heads === "none" ? "---" : arrow} ${last}`);
    const place = arrowBetween(facts, edge.from, edge.to, (a) => a.label === label);
    const at = place ?? facts.nodeAt.get(edge.from)!;
    return [{ severity: "warning", kind: "looks-like-step", say, at, nodes: [edge.from, edge.to], fixes: () => stepBetween(at, place ? drawnArrow(facts, place) : "") }];
  });
}

/** Decisions with one arrow out (DD-085) */
function singleBranches({ single, nodeById, nodeAt }: Facts): Found[] {
  return [...single].map((id) => {
    const { label, lane } = nodeById.get(id)!;
    return { severity: "note", kind: "single-branch", say: (w) => w.singleBranch(label, lane), at: nodeAt.get(id), nodes: [id] };
  });
}

/** A decision's arrow without a label (DD-083): at the line where it is written, when one line holds both steps */
function unlabeledBranches(facts: Facts): Found[] {
  return facts.arrows.flatMap((edge): Found[] => {
    const [from, to] = [facts.nodeById.get(edge.from)!, facts.nodeById.get(edge.to)!];
    if (from.type !== "decision" || edge.label !== null || facts.single.has(from.id)) return [];
    const place = arrowBetween(facts, edge.from, edge.to, (a) => a.label === null && !drawnArrow(facts, a).endsWith("---"));
    return [{ severity: "note", kind: "unlabeled-branch", say: (w) => w.unlabeledBranch(from.label, from.lane, named(w, to)), at: place ?? facts.nodeAt.get(edge.from), nodes: [edge.from, edge.to] }];
  });
}

/** One answer on several arrows of a decision (DD-109): at the second arrow */
function answersTwice(facts: Facts): Found[] {
  return repeatedAnswers(facts.result).map(({ decision: id, ways }) => {
    const { label, lane } = facts.nodeById.get(id)!;
    const to = [...new Set(ways.map((way) => way.to))];
    const answers = ways.map((way) => way.label);
    const steps = to.map((step) => facts.nodeById.get(step)!);
    return {
      severity: "note",
      kind: "repeated-answer",
      say: (w) => w.repeatedAnswer(label, lane, [...new Set(answers)], ways.length, steps.map((step) => named(w, step)), to.length === 1),
      at: arrowBetween(facts, id, ways[1].to, (a) => a.label === ways[1].label) ?? facts.nodeAt.get(id),
      nodes: [id, ...to],
      // Only answers written two ways to one step
      fixes: () => (to.length === 1 ? oneAnswer(facts, id, to[0], answers) : []),
    };
  });
}

/**
 * A line in the first column that goes on with the statement above (DD-128).
 * Asked of the line itself: for the statement a control character is a
 * space, and its step would not stand in the first column
 */
function unindentedLines({ broken, lines, refs }: Facts): Found[] {
  return broken.flatMap((b): Found[] => {
    const line = lines[b.next - 1];
    if (/^\s/.test(line)) return [];
    const after = refs.findIndex((m) => m.line >= b.next);
    return [
      {
        severity: "warning",
        kind: "unindented-line",
        say: (w) => w.unindented(shortened(lines[b.line - 1].slice(0, b.end), true), shortened(line, false)),
        at: { line: b.next, column: 1 },
        nodes: [...new Set([refs[after - 1].id, refs[after].id])],
        fixes: () => indented(b.next),
      },
    ];
  });
}

/** An arrow behind a "#" (DD-084): at the "#", with the step before it */
function arrowsInComments(facts: Facts): Found[] {
  const { comments, lines, refs } = facts;
  const lastOnLine = new Map(refs.map((m) => [m.line, m.id]));
  return comments.flatMap((at): Found[] => {
    const line = lines[at.line - 1];
    const arrow = arrowBehind(line, at.column - 1);
    if (arrow === null) return [];
    const step = lastOnLine.get(at.line);
    const joined = joinedHash(line, at.column - 1, arrow);
    return [
      {
        severity: "note",
        kind: "arrow-in-comment",
        say: (w) => w.arrowInComment(shortened(line.slice(at.column - 1), false), joined),
        at,
        nodes: step === undefined ? [] : [step],
        fixes: () => (step === undefined ? [] : hashJoined(facts, step, at, joined)),
      },
    ];
  });
}

/** A loop that nothing leaves (DD-085): at the step of the loop written first */
function loopsWithoutExit({ result, arrows, nodeById, nodeAt }: Facts): Found[] {
  return closedLoops(result.nodes.map((n) => n.id), arrows).map((loop) => {
    const steps = loop.map((id) => nodeById.get(id)!);
    return { severity: "note", kind: "closed-loop", say: (w) => w.closedLoop(...firstNamed(w, steps)), at: nodeAt.get(loop[0]), nodes: loop };
  });
}

/** Loose ends (DD-047): one rule for both, so that they are told step by step */
function looseEnds(facts: Facts): Found[] {
  const { arrowsOut, hasIn, hasOut, laneName, namedLikeLane, nodeAt } = facts;
  return facts.result.nodes.flatMap((node) => {
    const where = (w: CheckWording): string => w.where(node.label, lanesOf(node), coveredLanes(node).map((l) => laneName.get(l)!).join("+"));
    // A name that holds what was meant as syntax, or is a lane's alias, gets the fix of that finding alone
    const mark = (end: boolean) => (): Proposal[] => (node.type === "normal" && !meantAsSyntax(node.label, node.type) && !namedLikeLane.has(node.id) ? marked(facts, node, end) : []);
    const loose = (kind: CheckKind, say: Found["say"], fixes?: Found["fixes"]): Found => ({ severity: "note", kind, say, at: nodeAt.get(node.id), nodes: [node.id], fixes });
    const found: Found[] = [];
    if (!hasIn.has(node.id) && !MAY_START.has(node.type)) found.push(loose("no-way-in", (w) => w.noWayIn(where(w)), mark(false)));
    if (!hasOut.has(node.id) && !MAY_END.has(node.type)) found.push(loose("no-way-out", (w) => w.noWayOut(where(w)), mark(true)));
    // A decision whose lines out all lack a head (DD-092): no answer
    else if (node.type === "decision" && !arrowsOut.has(node.id)) found.push(loose("no-way-out", (w) => w.decisionNoWayOut(node.label, node.lane)));
    return found;
  });
}

/** In a text with ids (DD-130), the steps without one, together at the first of them */
function missingIds(facts: Facts): Found[] {
  const { locations, result, nodeAt } = facts;
  const without = locations.ids ? result.nodes.filter((n) => n.idNumber === undefined) : [];
  if (without.length === 0) return [];
  return [{ severity: "note", kind: "missing-id", say: (w) => w.missingId(...firstNamed(w, without)), at: nodeAt.get(without[0].id), nodes: without.map((n) => n.id), fixes: () => nextIds(facts, without) }];
}

/** A number on the `ids` line that is behind the ids of the text (DD-130) */
function lowIdsLine({ locations, result }: Facts): Found[] {
  if (!locations.ids) return [];
  const { line, column, endColumn, highest = Infinity } = locations.ids;
  const last = result.nodes.reduce((max, n) => Math.max(max, n.idNumber ?? 0), 0);
  if (last <= highest) return [];
  return [{ severity: "note", kind: "low-ids-line", say: (w) => w.lowIdsLine(highest, last), at: { line, column }, nodes: [], fixes: () => raisedIds({ line, column }, endColumn, last) }];
}

/**
 * The rules of the check in the order in which they tell their findings
 * (DD-144). It shows where two findings of one severity stand on one line:
 * the names that look the same come before what one of them holds, and what
 * is certainly wrong with a step before its loose ends. No rule asks what
 * another found; where one is silent because another speaks, both ask one
 * fact: an arrow without a label out of a decision with one way out (`single`),
 * and the fix of a loose end for a step named like a lane (`namedLikeLane`).
 * The swap of two lanes is no rule: it draws the diagram ({@link laneSwapFound}).
 *
 * @internal
 */
export const RULES: readonly Rule[] = [
  { name: "similar-names", kinds: ["similar-names"], find: similarNames },
  { name: "variant-names", kinds: ["variant-names"], find: variantNames },
  // Before the empty lanes, to which such a line often belongs as well
  { name: "arrow-lanes", kinds: ["looks-like-arrow"], find: arrowLanes },
  { name: "empty-lanes", kinds: ["empty-lane"], find: emptyLanes },
  { name: "empty-phases", kinds: ["empty-phase"], find: emptyPhases },
  { name: "similar-phases", kinds: ["similar-phases"], find: similarPhases },
  { name: "syntax-in-names", kinds: ["looks-like-arrow", "looks-like-label", "looks-like-lane", "looks-like-shape"], find: syntaxInNames },
  { name: "step-labels", kinds: ["looks-like-step"], find: stepLabels },
  { name: "single-branches", kinds: ["single-branch"], find: singleBranches },
  { name: "unlabeled-branches", kinds: ["unlabeled-branch"], find: unlabeledBranches },
  { name: "repeated-answers", kinds: ["repeated-answer"], find: answersTwice },
  { name: "unindented-lines", kinds: ["unindented-line"], find: unindentedLines },
  { name: "arrows-in-comments", kinds: ["arrow-in-comment"], find: arrowsInComments },
  { name: "closed-loops", kinds: ["closed-loop"], find: loopsWithoutExit },
  { name: "loose-ends", kinds: ["no-way-in", "no-way-out"], find: looseEnds },
  { name: "missing-ids", kinds: ["missing-id"], find: missingIds },
  { name: "low-ids-line", kinds: ["low-ids-line"], find: lowIdsLine },
];

/**
 * The one swap of neighbouring lanes with the fewest crossings (DD-132). It
 * draws the diagram, so it is asked for by itself, after the rules.
 *
 * @param options - The layout options to draw with, or nothing to look for
 * @param asked - The one finding whose fixes are wanted: then nothing is drawn, and the swap is the one at its place
 */
function laneSwapFound(facts: Facts, options: LayoutOptions | null, asked: CheckFinding | undefined): Found[] {
  const { result, locations, laneName, laneAt } = facts;
  const found = (say: Found["say"], at: Found["at"], index: () => number): Found[] => [{ severity: "note", kind: "lane-swap", say, at, nodes: [], fixes: () => lanesSwapped(facts, index()) }];
  if (asked) {
    const { kind, message, line, column } = asked;
    return kind === "lane-swap" ? found(() => message, { line, column }, () => locations.lanes.findIndex((l) => l.line === line && l.column === column)) : [];
  }
  const swap = options && suggestLaneSwap(result, options);
  if (!swap) return [];
  const [first, second] = swap.lanes;
  return found((w) => w.laneSwap(laneName.get(first)!, laneName.get(second)!, swap), laneAt.get(first), () => result.lanes.findIndex((l) => l.alias === first));
}

/**
 * Checks a diagram for likely mistakes. Parse errors are thrown as by
 * `parse`; everything here parses but probably does not mean what was
 * meant.
 *
 * - warning `similar-names`: names in one lane that differ only in
 *   character width, spaces, or case ("DR1 部品揃い" and "DR1　部品揃い"), or
 *   only in characters that look the same: an invisible character, another
 *   dash, a letter of another script (DD-068)
 * - note `variant-names`: names in one lane that look like one name spelled
 *   two ways: サーバー and サーバ, 受け付け and 受付, バックアップ and
 *   パックアップ, Shipping and Shiping, Recieve and Receive (DD-068)
 * - warning `empty-lane`: a lane without steps
 * - warning `empty-phase`: a phase without steps (DD-075), which is not
 *   drawn: every step written below its line is written first under
 *   another phase, and belongs there
 * - warning `similar-phases`: phases whose names look the same and are not,
 *   so the second does not go on with the first
 * - warning `looks-like-arrow`, `looks-like-label`, `looks-like-shape`,
 *   `looks-like-lane`: a name that holds what was meant as syntax (DD-065):
 *   "受付 -> B: 出荷" is one step, "|yes| Next" is a step and no label,
 *   "（開始）" is a plain step, "Ａ: 受付" names no lane; and the forms of
 *   other notations (DD-083): "<--" and a bare "--",
 *   "==", or "..." before a lane, "{Paid?}", "[Start]", and Mermaid's node
 *   with its id, "Check[Check stock]"; a lane named like the rest of an arrow
 *   ("C => S: Order" defines lane C named "> S: Order") and a step named like a
 *   lane, written without one ("--> S") (DD-084); a name that ends in a comma
 *   or a semicolon ("B: Pick," in a list, as JSON writes it) and steps in
 *   braces between commas on one line ("{ B: Pick, B: Pack }"), which are one
 *   step and no list (DD-116)
 * - warning `looks-like-step`: an arrow labeled like a step of a defined lane,
 *   "S: Ship <-- W: Pick --> C: Done" or "S: Receive -- W: Pick --> C: Done"
 *   (DD-084)
 * - warning `unindented-line`: a line that begins in the first column and goes
 *   on with a statement whose line ends with an arrow (DD-128): it reads like a
 *   statement of its own, below one that was cut after its arrow
 * - note `arrow-in-comment`: a comment after content on its line that holds an
 *   arrow, "A: Ticket # 42 --> B: Fix" (DD-084); never a line that is a comment
 *   from its start
 * - note `no-way-in` / `no-way-out`: a step that nothing leads to (not a
 *   start, data store, or document) or that leads nowhere (not an end,
 *   data store, document, or subprocess); a decision whose only lines out
 *   are lines without a head leads nowhere as well (DD-092)
 * - note `unlabeled-branch`: an arrow out of a decision without a label,
 *   other than a line without a head (DD-083)
 * - note `single-branch`: a decision with one arrow out, other than lines
 *   without a head (DD-085); it gets no `unlabeled-branch` as well
 * - note `closed-loop`: steps that lead to each other in a circle that no
 *   arrow leaves (DD-085)
 * - note `repeated-answer`: arrows out of a decision with one answer, or
 *   answers that differ only in case, width, or spaces, to different steps
 *   or written two ways (DD-109); arrows that differ only in their line are one
 * - note `missing-id`: steps without an id in a text with an `ids` line, all in
 *   one finding, and note `low-ids-line`: a number on that line below the
 *   highest id of the text (DD-130). Two steps whose names look the same and
 *   that have two ids are `similar-names`, as they are without ids
 * - note `lane-swap`, only with the option `laneSwap` (DD-132): two
 *   neighbouring lanes whose swap leaves fewer crossings of arrows
 *
 * @param source - DSL source text
 * @param options - Language of the findings and the parse errors (DD-106), and whether to look for a swap of lanes
 * @returns Findings, warnings first, then in source order
 * @throws SwimlaneProcessingError for parse errors, and for a diagram over the `limits` in `laneSwap`
 * @throws RangeError for a locale other than "en" and "ja", or a wrong `laneSwap`
 */
export function checkDiagram(source: string, options: CheckOptions = {}): CheckFinding[] {
  checkSource("source", source);
  return findingsWithFixes(source, options).map(({ finding }) => finding);
}

/** A finding with the ways to resolve it, made and tried when they are asked for */
interface FoundWithFixes {
  readonly finding: CheckFinding;
  readonly fixes: () => CheckFix[];
}

/**
 * {@link checkDiagram}, each finding with its fixes (DD-070, DD-086): the rule
 * that finds a mistake hands what it found to the maker of the fix,
 * which proposes it ({@link Proposal}), so that nothing is looked for twice, and a finding
 * whose fixes nobody asks for costs nothing more. Internal: the command
 * line's `check --json` uses it; the public API is `checkFixes`.
 *
 * @internal
 * @param source - DSL source text
 * @param options - As for `checkDiagram`
 * @param asked - The one finding whose fixes are wanted ({@link checkFixes}): then nothing is drawn, and a
 *   swap of lanes is the one of that finding, by its place
 * @returns The findings of `checkDiagram(source, options)`, in the same order
 * @throws SwimlaneProcessingError for parse errors, and for a diagram over the `limits` in `laneSwap`
 * @throws RangeError for a locale other than "en" and "ja", or a wrong `laneSwap`
 */
export function findingsWithFixes(source: string, options: CheckOptions = {}, asked?: CheckFinding): FoundWithFixes[] {
  options = stated(options);
  const { locale } = options;
  const w = checkWording(locale);
  const swapOptions = laneSwapOptions(options.laneSwap);
  const facts = factsOf(source, sourceLines(source), readSource(source, options));
  const all = [...RULES.flatMap(({ find }) => find(facts)), ...laneSwapFound(facts, swapOptions, asked)].map(({ severity, kind, say, at, nodes, fixes = () => [] }) => ({
    // Many findings quote a name, each in its own words: a character of it that shows nothing is written as its code here, for all of them.
    // Of the place only what a finding declares: a rule may give one that holds more
    finding: { severity, kind, message: unseenAsCodes(say(w)), ...(at && { line: at.line, column: at.column }), nodes },
    fixes,
  }));
  const before = warnings(all.map(({ finding }) => finding));
  const rank = (f: CheckFinding): number => (f.severity === "warning" ? 0 : 1);
  return all
    .sort(({ finding: a }, { finding: b }) => rank(a) - rank(b) || (a.line ?? 0) - (b.line ?? 0))
    .map(({ finding, fixes }) => ({
      finding,
      fixes: () => offered(source, fixes(), finding, before, locale),
    }));
}

/** How many findings of a source are warnings: an edit may be offered only where it leaves no new one */
function warnings(list: readonly CheckFinding[]): number {
  return list.filter((f) => f.severity === "warning").length;
}

/**
 * Ways to resolve one finding of {@link checkDiagram} (DD-070), as edits of
 * the source: the other spelling for names written two ways, the nearest
 * arrow for one of another notation (an arrow that points back turned
 * round, DD-083), the label inside the arrow, half-width brackets and
 * aliases, the shape of this DSL for one of another notation, the head of an
 * arrow whose label reads like a step (DD-084), a start or
 * end shape for a loose end, two blanks before a line that goes on with the
 * one above (DD-128), a "#" written against the next word where that gives an
 * arrow back (DD-084), the removal
 * of a lane or a phase without steps, one spelling for phases whose
 * names look the same, and two lanes that change places (DD-132). A fix is offered only when the edited
 * source still parses; a finding may have several fixes (one per
 * spelling), or none. A spelling that makes steps of several phases one
 * is not offered where that leaves a phase without steps (DD-101).
 *
 * @param source - The source the finding was found in
 * @param finding - One finding of `checkDiagram(source)`, in the same language as `options`
 * @param options - Language of the titles of the fixes and the parse errors (DD-106)
 * @returns The fixes, the likeliest first
 * @throws SwimlaneProcessingError for parse errors
 * @throws RangeError for a locale other than "en" and "ja", or a wrong `laneSwap`
 */
export function checkFixes(source: string, finding: CheckFinding, options: CheckOptions = {}): CheckFix[] {
  checkSource("source", source);
  const { kind, line, column, message } = finding;
  const nodes = JSON.stringify(finding.nodes);
  // The finding may be a copy (from JSON): the rules run again, and the same one is found by its kind, place, and steps
  const same = findingsWithFixes(source, options, finding).filter(({ finding: f }) => f.kind === kind && f.line === line && f.column === column && JSON.stringify(f.nodes) === nodes);
  return (same.find(({ finding: f }) => f.message === message) ?? same[0])?.fixes() ?? [];
}
