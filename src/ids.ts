/**
 * The forms of a text with ids of steps (DD-130), there and back as text:
 * ids added at every step, names left out where the id says it, names
 * written out everywhere, and no ids at all. Only the characters of the
 * references and the `ids` line change; comments, blank lines, line ends,
 * spacing, and the order of the lines stay as they are.
 */

import type { ParseOptions, SourceReading, WrittenRef } from "./parser.js";
import type { Locale, SourceEdit } from "./types.js";
import { readSource } from "./parser.js";
import { checkChoice, stated } from "./options.js";
import { SwimlaneProcessingError } from "./types.js";
import { applyEdits, sourceLines } from "./utils.js";

/** The forms of a text with ids */
export const ID_FORMS = ["add", "short", "long", "remove"] as const;

/**
 * A form of a text (DD-130):
 * - `"add"`: an id at every place that has a name; ids alone stay alone
 * - `"short"`: the name at the first place of each step, its id alone at the others
 * - `"long"`: the id and the name at every place
 * - `"remove"`: names only, and no `ids` line
 */
export type IdForm = (typeof ID_FORMS)[number];

/** The highest number that an id can be */
const HIGHEST_ID = 999999;

/** The messages in one language */
const EN = {
  noIdLeft: `No id is left: the highest one is ${HIGHEST_ID}`,
  /** A step whose name means something else at a place that has only its id */
  noNameHere: (reference: string, name: string) => `The step '${reference}' cannot be written as '${name}' here: the text would mean something else`,
};

type IdWording = typeof EN;

const JA: IdWording = {
  noIdLeft: `これ以上 id を付けられません。最大の id は ${HIGHEST_ID} です`,
  noNameHere: (reference, name) => `ステップ「${reference}」は、ここでは「${name}」と書けません。文の意味が変わってしまいます`,
};

const wording = (locale: Locale | undefined): IdWording => (locale === "ja" ? JA : EN);

/**
 * What stands between "@5" and a name put behind it. A name that begins
 * like an arrow typed in full width ("ーー補足") would be read as one after
 * a space, and gets none.
 */
function colonBefore(name: string): string {
  return /^[<＜]?[-ー－=＝.．。]{2}/.test(name) ? ":" : ": ";
}

/** What of a reading does not change with the form: the diagram without its ids, and which step is written where */
function meaning({ result, refs }: SourceReading): { diagram: string; steps: readonly string[] } {
  return { diagram: JSON.stringify(result, (key, value: unknown) => (key === "idNumber" ? undefined : value)), steps: refs.map((ref) => ref.id) };
}

/**
 * The edits that bring a text into a form, for the command, which makes them
 * in a block of a Markdown file as well. Internal.
 *
 * An edit that takes the `ids` line away ends at the start of the next
 * line; the text of one that writes the line ends or begins with a line end.
 *
 * @internal
 * @returns The edits, and how many steps have an id in the source
 */
export function idEdits(source: string, form: IdForm, options: ParseOptions = {}): { readonly edits: readonly SourceEdit[]; readonly ids: number } {
  const reading = readSource(source, options);
  const { refs, locations, result } = reading;
  const w = wording(options.locale);
  const lines = sourceLines(source);
  const slice = (ref: WrittenRef, from: number, to: number): string => lines[ref.line - 1].slice(from - 1, to - 1);
  const written = (ref: WrittenRef): string => slice(ref, ref.column, ref.endColumn);
  const raw = (ref: WrittenRef): string => slice(ref, ref.rawColumn, ref.endColumn);
  const lanes = (ref: WrittenRef): string => slice(ref, ref.column, ref.laneEndColumn);

  /** The number of every step, those without one numbered on in the order of the text */
  const numberOf = new Map(result.nodes.flatMap((n) => (n.idNumber === undefined ? [] : [[n.id, n.idNumber] as const])));
  const ids = numberOf.size;
  let highest = locations.ids?.highest ?? 0;
  for (const number of numberOf.values()) highest = Math.max(highest, number);
  if (form !== "remove") {
    for (const ref of refs) {
      if (numberOf.has(ref.id)) continue;
      if (highest === HIGHEST_ID) throw new SwimlaneProcessingError({ type: "ParseError", message: w.noIdLeft, line: ref.line, column: ref.column, details: {} });
      numberOf.set(ref.id, ++highest);
    }
  }

  /** The first place of each step with its name: what its id stands for */
  const names = new Map<string, WrittenRef>();
  for (const ref of refs) if (!ref.nameless && !names.has(ref.id)) names.set(ref.id, ref);
  /** A step as every place with its id alone means it: with its lanes, its id, and its name */
  const inFull = (id: string, withId: boolean): string => {
    const first = names.get(id)!;
    const name = raw(first);
    return `${lanes(first) || first.lane}${withId ? `@${numberOf.get(id)}` : ""}${colonBefore(name)}${name}`;
  };

  const seen = new Set<string>();
  const textOf = (ref: WrittenRef): string => {
    if (form === "remove") {
      if (ref.idNumber === undefined) return written(ref);
      if (ref.nameless) return inFull(ref.id, false);
      const colon = slice(ref, ref.laneEndColumn, ref.rawColumn).replace(/^[@＠][0-9]+/, "");
      return ref.laneEndColumn === ref.column ? raw(ref) : `${lanes(ref)}${colon}${raw(ref)}`;
    }
    const first = !seen.has(ref.id);
    seen.add(ref.id);
    const alone = `@${numberOf.get(ref.id)}`;
    if (ref.nameless) return form === "add" ? written(ref) : form === "short" && !first ? alone : inFull(ref.id, true);
    const named =
      ref.idNumber !== undefined ? written(ref) : ref.laneEndColumn === ref.column ? `${alone}${colonBefore(raw(ref))}${raw(ref)}` : `${lanes(ref)}${alone}${slice(ref, ref.laneEndColumn, ref.endColumn)}`;
    // The name goes only where the long form writes the very same characters again
    return form === "short" && !first && named === inFull(ref.id, true) ? alone : named;
  };
  const edits: SourceEdit[] = [];
  for (const ref of refs) {
    const text = textOf(ref);
    if (text !== written(ref)) edits.push({ line: ref.line, column: ref.column, endLine: ref.line, endColumn: ref.endColumn, text });
  }
  edits.push(...lineEdits(source, lines, reading, form, highest));

  // A name may mean something else where only the id stood ("@5 = Text" of a note, with a "=" in the name)
  const changed = applyEdits(source, edits);
  const before = meaning(reading);
  let wrong: number | null = null;
  try {
    const after = meaning(readSource(changed, options));
    const at = before.steps.findIndex((id, k) => after.steps[k] !== id);
    if (at >= 0 || after.steps.length !== before.steps.length || after.diagram !== before.diagram) wrong = at >= 0 ? refs[at].line : 0;
  } catch (e) {
    if (!(e instanceof SwimlaneProcessingError)) throw e;
    const shift = (form === "remove" ? 1 : 0) * (locations.ids && (e.line ?? 0) >= locations.ids.line ? 1 : 0);
    wrong = (e.line ?? 0) + shift;
  }
  if (wrong !== null) {
    const turned = refs.filter((ref) => ref.idNumber !== undefined && edits.some((e) => e.line === ref.line && e.column === ref.column));
    const ref = turned.find((r) => r.line === wrong) ?? turned[0] ?? refs[0];
    throw new SwimlaneProcessingError({ type: "ParseError", message: w.noNameHere(written(ref), inFull(ref.id, form !== "remove")), line: ref.line, column: ref.column, details: { node: ref.id } });
  }
  return { edits, ids };
}

/** The edits of the `ids` line: written below the first line, or above the first statement of a text without one; its number raised; or taken away */
function lineEdits(source: string, lines: readonly string[], { locations, result }: SourceReading, form: IdForm, highest: number): SourceEdit[] {
  const at = locations.ids;
  const text = highest === 0 ? "ids" : `ids ${highest}`;
  /** A byte order mark stays the first character of the file */
  const start = (line: number): number => (line === 1 && lines[0].startsWith("\uFEFF") ? 2 : 1);
  if (at) {
    if (form !== "remove") return lines[at.line - 1].slice(at.column - 1, at.endColumn - 1) === text ? [] : [{ line: at.line, column: at.column, endLine: at.line, endColumn: at.endColumn, text }];
    // A comment behind it stays, on the line it is on
    const comment = lines[at.line - 1].slice(at.endColumn - 1);
    if (comment.trim() !== "") return [{ line: at.line, column: at.column, endLine: at.line, endColumn: at.endColumn + (comment.length - comment.trimStart().length), text: "" }];
    return [{ line: at.line, column: start(at.line), endLine: at.line + 1, endColumn: 1, text: "" }];
  }
  if (form === "remove") return [];
  const k = lines.findIndex((line) => line.trim() !== "" && !/^\s*[#＃]/.test(line));
  const ends = source.match(/\r\n|\r|\n/g) ?? [];
  const header = /^\s*swimlane\b/i.test(lines[k]) && !result.lanes.some((_, i) => locations.lanes[i].line === k + 1);
  if (header) return [{ line: k + 1, column: lines[k].length + 1, endLine: k + 1, endColumn: lines[k].length + 1, text: `${ends[k] ?? "\n"}${text}` }];
  return [{ line: k + 1, column: start(k + 1), endLine: k + 1, endColumn: start(k + 1), text: `${text}${ends[k - 1] ?? ends[k] ?? "\n"}` }];
}

/**
 * Writes a text in one of the forms of ids (DD-130), and changes nothing but
 * the references of the steps and the `ids` line: `"add"` gives every step a
 * number that has none, `"short"` leaves the id alone wherever the name is
 * known, `"long"` writes id and name everywhere, `"remove"` takes the ids
 * away. The diagram, and its drawing, are the same in every form.
 *
 * There and back gives the same characters: `"remove"` after `"add"` or
 * `"short"` is the text without ids again, and `"long"` and `"short"` undo
 * each other. A name goes only where the way back writes it with the very
 * same characters; a place that writes the step in another way (without its
 * lane, or without its shape) keeps its name.
 *
 * @param source - DSL source text
 * @param form - The form to write
 * @param options - Language of the errors
 * @returns The text in that form
 * @throws SwimlaneProcessingError for parse errors, for an id beyond 999999, and for a place where a name would mean something else than its id
 * @throws RangeError for another form or a locale other than "en" and "ja"
 *
 * @example
 * ```typescript
 * writeIds("S = Sales\nS: A --> S: B\nS: B --> S: A", "short");
 * // ids 2
 * // S = Sales
 * // S@1: A --> S@2: B
 * // @2 --> @1
 * ```
 */
export function writeIds(source: string, form: IdForm, options: ParseOptions = {}): string {
  options = stated(options);
  checkChoice("form", form ?? "", ID_FORMS);
  return applyEdits(source, idEdits(source, form, options).edits);
}
