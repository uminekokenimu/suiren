#!/usr/bin/env node
/**
 * Command-line interface (DD-032). Node-only: this is the one module that
 * reads and writes files; the core modules stay environment-agnostic.
 *
 *   suiren <file.swim>... [options]          Render each file to SVG
 *   suiren - [options]                       Render standard input to standard output
 *   suiren markdown <file.md>... [options]   Render swimlane code blocks in
 *                                            Markdown to SVG files and keep
 *                                            image links after the blocks
 *   suiren check <file.swim|file.md|->...    Look for likely mistakes
 *   suiren scenarios <file.swim|file.md|->... List the scenarios (DD-088)
 *   suiren policy <rules.json> <file.swim|file.md|->... Check rules (DD-089)
 *   suiren diff <old.swim|-> <new.swim|->    Draw the difference (DD-090)
 *   suiren guide                             Print the guide for writing
 *                                            diagrams (docs/llms.txt)
 */

import { existsSync, mkdirSync, readFileSync, realpathSync, statSync, watch, writeFileSync } from "node:fs";
import { basename, dirname, extname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { render } from "./index.js";
import type { RenderOptions } from "./index.js";
import { findSwimlaneBlocks, syncMarkdownImages } from "./markdown.js";
import { checkDiagram, fixesOf } from "./check.js";
import type { CheckFix } from "./check.js";
import { parse } from "./parser.js";
import { listScenarios, scenarioText } from "./scenarios.js";
import { checkPolicy, policyLanes, policyText, PolicyError, readPolicy } from "./policy.js";
import { diffDiagrams, diffText, renderDiff } from "./diff.js";
import type { Policy } from "./policy.js";
import { CLASSIC_COLORS, CLASSIC_DARK_COLORS } from "./renderer.js";
import { SwimlaneProcessingError } from "./types.js";
import { sourceLines } from "./utils.js";
import { NUMBER_BOUNDS, boundsWords, checkNumber } from "./options.js";
import type { NumberBounds } from "./options.js";
import type { Mode, ParseResult } from "./types.js";
import type { Locale } from "./accessibility.js";

/**
 * The command line's own words around the findings, errors, and results in
 * one language (DD-106). Help, usage errors, and the lines about files
 * (wrote, unchanged, out of date, watching) stay English: they describe the
 * command, not the diagram, and scripts and the guide quote them.
 */
interface CliWording {
  /** Before a finding: its severity */
  readonly severity: Readonly<Record<"warning" | "note", string>>;
  /** The last line of a check of one file, after its name */
  readonly summary: (errors: number, warnings: number, notes: number) => string;
  /** A rules file that is not JSON, with the parser's own words */
  readonly notJson: (message: string) => string;
  /** Two blocks of `suiren markdown` whose images would be one file (DD-107): the places, the file */
  readonly clash: (first: string, second: string, image: string) => string;
  /** After a refusal of `suiren markdown`: no document and no image was written */
  readonly nothingWritten: string;
}

const CLI_EN: CliWording = {
  severity: { warning: "warning: ", note: "note: " },
  summary: (errors, warnings, notes) => {
    const count = (n: number, what: string): string => `${n} ${what}${n === 1 ? "" : "s"}`;
    return `${errors > 0 ? `${count(errors, "error")}, ` : ""}${count(warnings, "warning")}, ${count(notes, "note")}`;
  },
  notJson: (message) => `not JSON: ${message}`,
  clash: (first, second, image) => `${first} and ${second} would both be written to ${image}; give one of the blocks a name of its own, or render the documents into different folders`,
  nothingWritten: "Nothing was written.",
};

const CLI_JA: CliWording = {
  severity: { warning: "警告：", note: "備考：" },
  summary: (errors, warnings, notes) => `${errors > 0 ? `エラー ${errors} 件、` : ""}警告 ${warnings} 件、備考 ${notes} 件`,
  notJson: (message) => `JSON ではありません：${message}`,
  clash: (first, second, image) => `${first} と ${second} が同じ画像 ${image} に書かれます。どちらかのブロックに別の名前を付けるか、文書を別のフォルダーに描いてください`,
  nothingWritten: "どの文書も書いていません。",
};

/** The command line's words for a language that `renderOptions` has checked */
const cliWords = (locale: Locale | undefined): CliWording => (locale === "ja" ? CLI_JA : CLI_EN);

/** The options of every command (see USAGE and COMMANDS) */
const OPTIONS = {
  out: { type: "string", short: "o" },
  dir: { type: "string" },
  check: { type: "boolean" },
  strict: { type: "boolean" },
  json: { type: "boolean" },
  cover: { type: "boolean" },
  watch: { type: "boolean", short: "w" },
  theme: { type: "string" },
  classic: { type: "boolean" },
  "lane-order": { type: "string" },
  interactive: { type: "boolean" },
  "font-size": { type: "string" },
  "font-family": { type: "string" },
  "text-width-scale": { type: "string" },
  staircase: { type: "boolean" },
  mode: { type: "string" },
  "even-rows": { type: "boolean" },
  uniform: { type: "boolean" },
  "max-width": { type: "string" },
  "packed-groups": { type: "string" },
  horizontal: { type: "boolean" },
  numbered: { type: "boolean" },
  locale: { type: "string" },
  "wrap-width": { type: "string" },
  help: { type: "boolean", short: "h" },
  version: { type: "boolean", short: "v" },
} as const;

/** An option's name without its dashes */
type Flag = keyof typeof OPTIONS;

/** Each option in a help: how it is written, and what it does in general (a command may say it more narrowly) */
const OPTION_HELP: Readonly<Record<Flag, readonly [string, string]>> = {
  out: ["-o, --out <path>", "Output file (one input; - for standard output) or folder (several inputs)"],
  dir: ["    --dir <folder>", 'Markdown: image folder next to the Markdown file (default "diagrams")'],
  check: ["    --check", "Write nothing; exit 1 if any output is missing or out of date"],
  strict: ["    --strict", "check: exit 1 on notes too, not only on warnings"],
  json: ["    --json", "check: print the findings and their fixes as JSON on standard output;\nscenarios: print the scenarios as JSON; policy: the results as JSON;\ndiff: the changes as JSON instead of the drawing"],
  cover: ["    --cover", "scenarios: only the small set of scenarios that takes every answer"],
  watch: ["-w, --watch", "Run again whenever an input file changes (Ctrl+C to stop)"],
  theme: ["    --theme <name>", "light, dark, or auto (default auto)"],
  classic: ["    --classic", "The earlier colored look instead of the ink style"],
  "lane-order": ["    --lane-order auto", "Reorder lanes to shorten handoffs"],
  interactive: ["    --interactive", "Hover highlighting and path tracing in the SVG"],
  "font-size": ["    --font-size <px>", "Text size (default 14)"],
  "font-family": ["    --font-family <css>", "Font of the SVG; Verdana or DejaVu Sans first chooses wide text metrics"],
  "text-width-scale": ["    --text-width-scale <n>", "Widen (or narrow) the width estimate of Latin text for unusual fonts"],
  mode: ["    --mode <name>", 'document (default), screen, or overview (or "swimlane screen" in the file)'],
  "even-rows": ["    --even-rows", "Same distance between all rows"],
  uniform: ["    --uniform", "Same size for every box, lane, and row"],
  "max-width": ["    --max-width <px>", "Wrap text narrower until the diagram fits (where it is shrunk to fit)"],
  "wrap-width": ["    --wrap-width <px>", "Width at which node text wraps (default 168; 0 = never)"],
  staircase: ["    --staircase", "Every step one row lower, also across lanes"],
  "packed-groups": ["    --packed-groups side", "Packed groups of one lane side by side: wider, much shorter"],
  horizontal: ["    --horizontal", 'Lanes as rows, flow from left to right (or "swimlane horizontal" in the file)'],
  numbered: ["    --numbered", 'Number the steps (or "swimlane numbered" in the file)'],
  locale: ["    --locale ja", "Generated text (default title, description, step descriptions, findings,\nerrors, scenarios, policy results, the changes of diff) in Japanese"],
  help: ["-h, --help", "Show this help"],
  version: ["-v, --version", "Show the version"],
};

/** One option's lines in a help, its text after the column of the others */
function optionLines(flag: Flag, text = OPTION_HELP[flag][1]): string {
  const label = OPTION_HELP[flag][0];
  const [first, ...rest] = text.split("\n");
  const head = `  ${label}`;
  // A label too wide for the column puts its text two spaces after it, as the long ones always did
  return [`${head}${" ".repeat(Math.max(2, 25 - head.length))}${first}`, ...rest.map((line) => `${" ".repeat(25)}${line}`)].join("\n");
}

/** The options that shape a drawing: a render has them, and so have markdown and diff */
const DRAWING: readonly Flag[] = ["theme", "classic", "mode", "horizontal", "numbered", "locale", "font-size", "font-family", "text-width-scale", "wrap-width", "max-width", "staircase", "even-rows", "uniform", "lane-order", "packed-groups", "interactive"];

/** The commands: a render has no word of its own, its files come first */
type Command = "render" | "markdown" | "check" | "scenarios" | "policy" | "diff" | "guide";

/** What a command takes and what its own help says (DD-102) */
interface CommandSpec {
  /** How it is written, after "suiren " */
  readonly usage: string;
  /** What it does, in a few lines */
  readonly about: string;
  /** The options that apply to it (--help and --version apply to every command), each with what it does here where that is narrower than in general */
  readonly flags: readonly (Flag | readonly [Flag, string])[];
  /** Whether it draws, and so takes every drawing option */
  readonly draws?: boolean;
  /** What it is missing without inputs */
  readonly inputs: string;
  /** One way to use it */
  readonly example: string;
}

const COMMANDS: Readonly<Record<Command, CommandSpec>> = {
  render: {
    usage: "<file.swim|->... [options]",
    about: 'Render each file to SVG, next to it or into --out; "-" reads standard input\nand writes the SVG to standard output.',
    flags: ["out", "check", "watch"],
    draws: true,
    inputs: 'no diagram to render: name .swim files, or "-" for standard input',
    example: "suiren flow.swim --theme dark -o out/",
  },
  markdown: {
    usage: "markdown <file.md>... [options]",
    about: "Render the ```swimlane code blocks of Markdown files to SVG files and keep an\nimage link after each block.",
    flags: ["dir", "check", "watch"],
    draws: true,
    inputs: "markdown takes Markdown files",
    example: "suiren markdown --check README.md",
  },
  check: {
    usage: "check <file.swim|file.md|->... [options]",
    about: [
      "Look for likely mistakes that still draw. Warnings (a render prints them too):",
      "names that look the same, empty lanes, arrows and shapes of other notations",
      'inside a name ("->", "<--", "{Ok?}", shape brackets in full width), lines of other',
      'notations read as something else ("C => S: Order" a lane, "--W: Pick-->" a label,',
      '"--> S" a step named S). Notes: one name spelled two ways, loose ends, a',
      "decision's arrow without a label, a decision with one way out or one answer on two",
      'arrows, a loop that nothing leaves. Exit 1 on an error or a warning. "-" reads',
      "standard input.",
    ].join("\n"),
    flags: [
      ["strict", "Exit 1 on notes too, not only on warnings"],
      ["json", "Print the findings and their fixes as JSON on standard output"],
      ["locale", "The findings, their fixes, and the errors in Japanese"],
      "watch",
    ],
    inputs: 'check takes diagrams: .swim or .md files, or "-" for standard input',
    example: "suiren check --json flow.swim",
  },
  scenarios: {
    usage: "scenarios <file.swim|file.md|->... [options]",
    about: "List the scenarios: the courses of events, one answer at every decision, parallel\nwork side by side, a loop gone around once; and a small set of them that takes\nevery answer. \"-\" reads standard input.",
    flags: [
      ["cover", "Only the small set of scenarios that takes every answer"],
      ["json", "Print the scenarios as JSON"],
      ["numbered", "Give the steps their numbers"],
      ["locale", "The generated words and the errors in Japanese"],
      "watch",
    ],
    inputs: 'scenarios takes diagrams: .swim or .md files, or "-" for standard input',
    example: "suiren scenarios --cover flow.swim",
  },
  policy: {
    usage: "policy <rules.json> <file.swim|file.md|->... [options]",
    about: 'Check rules kept beside diagrams ("every way to Deploy passes the approval\'s yes"):\nwhether each holds, and a way that breaks it; exit 1 when one is violated. A rule\napplies to the diagrams that have the lanes it names. "-" reads standard input.',
    flags: [
      ["json", "Print the results as JSON"],
      ["locale", "The generated words and the errors in Japanese"],
      "watch",
    ],
    inputs: "policy takes diagrams after the rules file",
    example: "suiren policy flow.policy.json flow.swim",
  },
  diff: {
    usage: "diff <old.swim|-> <new.swim|-> [options]",
    about: "Draw what changed between two versions as one SVG (standard output, or --out):\nadded parts marked +, removed ones still there, dashed and struck through, marked -,\nchanged ones marked ~; the changes in words on standard error. Exit 0 with or\nwithout changes.",
    flags: [
      ["out", "The SVG file (- for standard output, as without it)"],
      ["json", "Print the changes as JSON instead of the drawing"],
    ],
    draws: true,
    inputs: "diff takes two diagrams: the old version, then the new one",
    example: "git show HEAD~1:flow.swim | suiren diff - flow.swim > changes.svg",
  },
  guide: {
    usage: "guide",
    about: "Print the guide to writing diagrams, for language models and people: the grammar,\nthe rules, the common mistakes, and how to check and fix a diagram.",
    flags: [],
    inputs: "",
    example: "suiren guide > llms.txt",
  },
};

/** The options a command takes */
function flagsOf(command: Command): Flag[] {
  const spec = COMMANDS[command];
  return [...spec.flags.map((f) => (typeof f === "string" ? f : f[0])), ...(spec.draws ? DRAWING : [])];
}

/** Wraps words into lines no wider than the help's, each after an indent */
function wrapped(words: readonly string[], indent: string, width = 88): string {
  const lines: string[] = [];
  let line = indent;
  for (const word of words) {
    if (line.length > indent.length && line.length + word.length + 1 > width) {
      lines.push(line);
      line = indent;
    }
    line += line.length > indent.length ? ` ${word}` : word;
  }
  return [...lines, line].join("\n");
}

/** The short help of one command (DD-102): how it is written, what it does, its options, an example */
function commandHelp(command: Command): string {
  const spec = COMMANDS[command];
  const options = spec.flags.map((f) => (typeof f === "string" ? optionLines(f) : optionLines(f[0], f[1])));
  if (spec.draws) {
    const drawing = DRAWING.filter((f) => !spec.flags.includes(f)).map((f) => `--${f},`);
    drawing[drawing.length - 1] = drawing[drawing.length - 1].slice(0, -1);
    options.push(`  The options of a drawing (suiren --help):\n${wrapped(drawing, "    ")}`);
  }
  options.push(optionLines("help"));
  return `Usage: suiren ${spec.usage}\n\n${spec.about}\n\nOptions:\n${options.join("\n")}\n\nExample:\n  ${spec.example}`;
}

const USAGE = `Usage:
  suiren guide                             Print the guide to writing diagrams, for language models
                                           and people (start here)
  suiren <file.swim>... [options]          Render each file to SVG (next to it, or --out)
  suiren - [options]                       Render standard input to standard output (or --out)
  suiren markdown <file.md>... [options]   Render \`\`\`swimlane code blocks to SVG files and image links
  suiren check <file.swim|file.md>...      Look for likely mistakes that still draw
  suiren scenarios <file.swim|file.md>...  List the scenarios and a set that takes every answer
  suiren policy <rules.json> <file.swim|file.md>...  Check rules kept beside the diagrams
  suiren diff <old.swim> <new.swim>        Draw what changed between two versions as one SVG

Run 'suiren <command> --help' for the options of one command and an example.

Options:
${(Object.keys(OPTION_HELP) as Flag[]).map((f) => optionLines(f)).join("\n")}`;

/** Exit codes: success, a problem with the input or outputs, wrong usage */
const EXIT_OK = 0;
const EXIT_PROBLEM = 1;
const EXIT_USAGE = 2;

/** Output of one CLI run, collected so the run can be tested. */
interface Io {
  readonly out: (line: string) => void;
  readonly err: (line: string) => void;
  /** Writes text to standard output as it is, without a line end of its own (`suiren guide`) */
  readonly write: (text: string) => void;
  /** Reads standard input to its end (for the file "-") */
  readonly stdin?: () => string;
}

/** The guide for writing diagrams (DD-082), beside the code: dist/cli.js → docs/llms.txt (DD-087) */
const GUIDE_FILE = new URL("../docs/llms.txt", import.meta.url);

/** Where the guide can be read when the package lacks it */
const GUIDE_URL = "https://github.com/uminekokenimu/suiren/blob/main/docs/llms.txt";

/** The name that stands for standard input, and for standard output with it */
const STDIN = "-";

/** The name of an output that stands for standard output (DD-115) */
const STDOUT = "-";

/** Reads an input file, or standard input for "-". */
function readInput(file: string, io: Io): string {
  return file === STDIN ? (io.stdin ?? (() => readFileSync(0, "utf8")))() : readFileSync(file, "utf8");
}

/** How errors name an input: the file, or "<stdin>". */
function inputName(file: string): string {
  return file === STDIN ? "<stdin>" : file;
}

/**
 * Reads a numeric flag inside the bounds of its option (DD-108).
 *
 * @throws Error with a usage message for a value outside them
 */
function numberFlag(values: Record<string, string | boolean | undefined>, flag: string, bounds: NumberBounds): number | undefined {
  const given = values[flag];
  if (given === undefined) return undefined;
  const value = typeof given === "string" && given.trim() !== "" ? Number(given) : Number.NaN;
  try {
    checkNumber(flag, value, bounds);
  } catch {
    throw new Error(`--${flag} must be ${boundsWords(bounds)}`);
  }
  return value;
}

/**
 * Builds render options from the parsed flags.
 *
 * @throws Error with a usage message for invalid values
 */
function renderOptions(values: Record<string, string | boolean | undefined>): RenderOptions {
  const theme = (values.theme as string | undefined) ?? "auto";
  if (!["light", "dark", "auto"].includes(theme)) throw new Error(`--theme must be light, dark, or auto`);
  const laneOrder = values["lane-order"] as string | undefined;
  if (laneOrder !== undefined && laneOrder !== "auto" && laneOrder !== "source") {
    throw new Error(`--lane-order must be auto or source`);
  }
  const fontSize = numberFlag(values, "font-size", NUMBER_BOUNDS.fontSize);
  const maxWidth = numberFlag(values, "max-width", NUMBER_BOUNDS.maxWidth);
  const wrapWidth = numberFlag(values, "wrap-width", NUMBER_BOUNDS.wrapWidth);
  const textWidthScale = numberFlag(values, "text-width-scale", NUMBER_BOUNDS.textWidthScale);
  const fontFamily = values["font-family"] as string | undefined;
  if (fontFamily !== undefined && fontFamily.trim() === "") throw new Error(`--font-family must name a font`);
  const locale = values.locale as string | undefined;
  if (locale !== undefined && locale !== "en" && locale !== "ja") throw new Error(`--locale must be en or ja`);
  const packedGroups = values["packed-groups"] as string | undefined;
  if (packedGroups !== undefined && packedGroups !== "side" && packedGroups !== "stack") {
    throw new Error(`--packed-groups must be side or stack`);
  }
  const mode = values.mode as string | undefined;
  if (mode !== undefined && mode !== "document" && mode !== "screen" && mode !== "overview") {
    throw new Error(`--mode must be document, screen, or overview`);
  }
  return {
    theme: theme as "light" | "dark" | "auto",
    ...(mode ? { mode: mode as Mode } : {}),
    ...(values["even-rows"] ? { evenRows: true } : {}),
    ...(laneOrder ? { laneOrder: laneOrder as "auto" | "source" } : {}),
    ...(fontSize ? { fontSize } : {}),
    ...(fontFamily ? { fontFamily } : {}),
    ...(textWidthScale ? { textWidthScale } : {}),
    ...(values.interactive ? { interactive: true } : {}),
    ...(values.staircase ? { staircase: true } : {}),
    ...(values.uniform ? { uniform: true } : {}),
    ...(maxWidth ? { maxWidth } : {}),
    ...(packedGroups ? { packedGroups: packedGroups as "side" | "stack" } : {}),
    ...(values.horizontal ? { orientation: "horizontal" as const } : {}),
    ...(values.numbered ? { numbered: true } : {}),
    ...(locale ? { locale: locale as "en" | "ja" } : {}),
    ...(wrapWidth !== undefined ? { wrapWidth } : {}),
    ...(values.classic ? { colors: CLASSIC_COLORS, darkColors: CLASSIC_DARK_COLORS } : {}),
  };
}

/**
 * Writes a file unless it already has this content; in check mode, reports
 * whether it would change instead.
 *
 * @returns true when the file is (or would be) changed
 */
function writeIfChanged(path: string, content: string, check: boolean): boolean {
  const same = existsSync(path) && readFileSync(path, "utf8") === content;
  if (same) return false;
  if (!check) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  }
  return true;
}

/** Formats an error with its position, like a compiler: "file:line:column: message". */
function located(file: string, message: string, line?: number, column?: number): string {
  return `${file}${line ? `:${line}${column ? `:${column}` : ""}` : ""}: ${message}`;
}

/** One diagram of a file that is checked or drawn: a .swim file, or a block of a Markdown file */
interface Diagram {
  readonly source: string;
  /** Lines before the diagram in its file */
  readonly offset: number;
  /** Characters before each of its lines in the file, and before its closing fence (none for a .swim file; DD-107) */
  readonly offsets: readonly number[];
  /** Why a block of Markdown is not read (DD-107), at its place in the file */
  readonly problem?: SwimlaneProcessingError;
}

/** The swimlane blocks of a Markdown file as diagrams of the file, those that Markdown reads otherwise among them */
function markdownDiagrams(markdown: string, locale: Locale | undefined): Diagram[] {
  return findSwimlaneBlocks(markdown, { locale }).map((b) => ({
    source: b.source,
    offset: b.startLine,
    offsets: b.offsets,
    // Line 0 of the diagram is the line of its fence; no offset applies to it
    ...(b.problem ? { problem: new SwimlaneProcessingError({ type: "ParseError", message: b.problem.message, line: b.problem.line - b.startLine, column: b.problem.column }) } : {}),
  }));
}

/** A diagram's source; for a block that is not read, its problem is thrown as a parse error is */
function sourceOf(diagram: Diagram): string {
  if (diagram.problem) throw diagram.problem;
  return diagram.source;
}

/**
 * A place of a diagram (1-indexed) as a place of its file (DD-086): the lines
 * of a Markdown block count from the file's start, and a block's lines lost
 * up to its fence's indentation (DD-032), which the columns get back.
 *
 * @param fileLines - The file's lines
 */
function placeInFile(diagram: Diagram, fileLines: readonly string[], line: number, column: number): [number, number] {
  return [line + diagram.offset, column + (diagram.offsets[line - 1] ?? 0)];
}

/** Where a finding or an error shows in its file, for the check's output: nothing when its line is unknown */
function whereInFile(diagram: Diagram, fileLines: readonly string[], line: number | undefined, column: number | undefined): { line?: number; column?: number } {
  if (line === undefined) return {};
  const [fileLine, fileColumn] = placeInFile(diagram, fileLines, line, column ?? 1);
  return { line: fileLine, column: column === undefined ? undefined : fileColumn };
}

/**
 * Prints the warnings of the check for a diagram that was just drawn
 * (DD-065): a mistake that still draws is seen where the drawing is made.
 * Notes are left to `suiren check`.
 *
 * Their places are those of the file, also in an indented block of Markdown (DD-086).
 *
 * @param fileLines - The lines of the diagram's file
 * @param locale - Language of the warnings
 */
function printWarnings(file: string, diagram: Diagram, fileLines: readonly string[], locale: Locale | undefined, io: Io): void {
  let findings;
  try {
    findings = checkDiagram(diagram.source, { locale });
  } catch {
    // A parse error is reported by the rendering
    return;
  }
  for (const f of findings) {
    if (f.severity !== "warning") continue;
    const { line, column } = whereInFile(diagram, fileLines, f.line, f.column);
    io.err(located(file, `${cliWords(locale).severity.warning}${f.message}`, line, column));
  }
}

/**
 * Where a render writes each input's drawing: next to it, into the folder
 * `out`, or the file `out`; null for standard output (DD-115): "-" as the
 * input without `--out`, or `--out -`.
 */
function renderTargets(files: readonly string[], out: string | undefined): (string | null)[] {
  const outIsDir = out !== undefined && out !== STDOUT && (files.length > 1 || (existsSync(out) && statSync(out).isDirectory()));
  return files.map((file) => {
    const piped = file === STDIN;
    if (out === STDOUT || (piped && out === undefined)) return null;
    if (out === undefined) return join(dirname(file), basename(file, extname(file)) + ".svg");
    return outIsDir ? join(out, (piped ? "stdin" : basename(file, extname(file))) + ".svg") : out;
  });
}

/**
 * Two inputs whose drawings would land in one file (DD-115), as the reason
 * of a usage error: the second would replace the first without a word.
 * The same file given twice is no clash.
 */
function targetClash(files: readonly string[], targets: readonly (string | null)[]): string | null {
  const seen = new Map<string, string>();
  for (const [k, target] of targets.entries()) {
    if (target === null) continue;
    const key = resolve(target);
    const first = seen.get(key);
    const file = files[k];
    if (first !== undefined && (first === STDIN || file === STDIN || resolve(first) !== resolve(file))) {
      return `${inputName(first)} and ${inputName(file)} would both be written to ${target}; render them into different folders, or one at a time`;
    }
    if (first === undefined) seen.set(key, file);
  }
  return null;
}

/**
 * Renders .swim files to SVG.
 *
 * @param targets - Where each drawing goes ({@link renderTargets}): a file, or null for standard output
 */
function renderFiles(files: readonly string[], targets: readonly (string | null)[], check: boolean, options: RenderOptions, io: Io): number {
  let status = EXIT_OK;
  for (const [k, file] of files.entries()) {
    const piped = file === STDIN;
    const target = targets[k];
    let svg: string;
    try {
      const source = readInput(file, io);
      svg = render(source, { ...(piped ? {} : { title: basename(file, extname(file)) }), ...options });
      printWarnings(inputName(file), { source, offset: 0, offsets: [] }, sourceLines(source), options.locale, io);
    } catch (e) {
      status = EXIT_PROBLEM;
      if (e instanceof SwimlaneProcessingError) io.err(located(inputName(file), e.message, e.line, e.column));
      else io.err(located(inputName(file), (e as Error).message));
      continue;
    }
    if (target === null) {
      // Standard output: the drawing is the output, and nothing else is
      io.out(svg.trimEnd());
      continue;
    }
    const changed = writeIfChanged(target, svg, check);
    if (check && changed) {
      status = EXIT_PROBLEM;
      io.err(`${target}: out of date (run without --check to update)`);
    } else if (!check) {
      io.out(`${changed ? "wrote" : "unchanged"} ${target}`);
    }
  }
  return status;
}

/**
 * Renders the swimlane code blocks of Markdown files to SVG files and
 * updates the image links in the documents.
 */
function syncMarkdownFiles(files: readonly string[], dir: string, check: boolean, options: RenderOptions, io: Io): number {
  let status = EXIT_OK;
  // Every document first: two of them whose blocks would write one image are refused before anything is written (DD-107)
  const synced: { file: string; markdown: string; result: ReturnType<typeof syncMarkdownImages> }[] = [];
  for (const file of files) {
    let markdown: string;
    try {
      markdown = readFileSync(file, "utf8");
    } catch (e) {
      io.err(located(file, (e as Error).message));
      status = EXIT_PROBLEM;
      continue;
    }
    const prefix = basename(file, extname(file)).toLowerCase().replace(/[^a-z0-9_-]+/g, "-") || "diagram";
    synced.push({ file, markdown, result: syncMarkdownImages(markdown, { ...options, imageDir: dir, namePrefix: prefix }) });
  }
  /** Where an image is written: its path beside its document; the clash check and the writing both use it (DD-107) */
  const imageFile = (file: string, path: string): string => join(dirname(file), path);
  /** Each image's first block, and its document (the same document given twice is no clash) */
  const written = new Map<string, { place: string; file: string }>();
  for (const { file, result } of synced) {
    // A block that cannot be drawn keeps its image's name: another document's block of that name would overwrite the image it links to
    for (const image of [...result.images, ...result.kept]) {
      const target = resolve(imageFile(file, image.path));
      const place = `${file}:${image.block.startLine}`;
      const first = written.get(target);
      if (first !== undefined && resolve(first.file) !== resolve(file)) {
        // A problem of the documents, not of the options (DD-107): exit 1, as for a document that is not in order
        const words = cliWords(options.locale);
        io.err(words.clash(first.place, place, imageFile(file, image.path)));
        io.err(words.nothingWritten);
        return EXIT_PROBLEM;
      }
      written.set(target, first ?? { place, file });
    }
  }
  for (const { file, markdown, result } of synced) {
    const fileLines = sourceLines(markdown);
    for (const error of result.errors) {
      io.err(located(file, `${error.name}: ${error.message}`, error.line, error.column));
      status = EXIT_PROBLEM;
    }
    for (const diagram of markdownDiagrams(markdown, options.locale)) printWarnings(file, diagram, fileLines, options.locale, io);
    const stale: string[] = [];
    for (const image of result.images) {
      if (writeIfChanged(imageFile(file, image.path), image.svg, check)) stale.push(image.path);
    }
    if (writeIfChanged(file, result.markdown, check)) stale.push(basename(file));
    if (check && stale.length > 0) {
      io.err(`${file}: out of date: ${stale.join(", ")} (run without --check to update)`);
      status = EXIT_PROBLEM;
    } else if (!check) {
      io.out(`${file}: ${result.images.length} diagram${result.images.length === 1 ? "" : "s"}, ${stale.length === 0 ? "unchanged" : `updated ${stale.join(", ")}`}`);
    }
  }
  return status;
}

/** A fix of a diagram as a fix of its file, for `check --json` (DD-086) */
function fixInFile(fix: CheckFix, diagram: Diagram, fileLines: readonly string[]): Record<string, unknown> {
  const place = (line: number, column: number): [number, number] => placeInFile(diagram, fileLines, line, column);
  return {
    title: fix.title,
    preferred: fix.preferred === true,
    edits: fix.edits.map((edit) => {
      const [line, column] = place(edit.line, edit.column);
      const [endLine, endColumn] = place(edit.endLine, edit.endColumn);
      return { line, column, endLine, endColumn, text: edit.text };
    }),
  };
}

/**
 * The last line of a check of one file: what stopped it, then the findings
 * (DD-102). A file that is clean, or holds findings alone, says nothing of
 * errors, as before.
 */
function summary(name: string, errors: number, warnings: number, notes: number, words: CliWording): string {
  return `${name}: ${words.summary(errors, warnings, notes)}`;
}

/**
 * Checks diagrams for likely mistakes (DD-047): .swim files, or every
 * swimlane block of Markdown files.
 *
 * The findings, their fixes, the parse errors, and the summaries are in the
 * language of `locale` (DD-106), also the `message` and `title` of --json;
 * kinds, severities, and the keys are the same in every language.
 *
 * @returns EXIT_PROBLEM on a parse error or a warning (with strict, also a note)
 */
function checkFiles(files: readonly string[], strict: boolean, json: boolean, locale: Locale | undefined, io: Io): number {
  const words = cliWords(locale);
  let status = EXIT_OK;
  /** Every finding and error, for --json */
  const report: Record<string, unknown>[] = [];
  for (const file of files) {
    const name = inputName(file);
    let text: string;
    try {
      text = readInput(file, io);
    } catch (e) {
      if (json) report.push({ file: name, severity: "error", kind: "unreadable", message: (e as Error).message });
      else {
        io.err(located(name, (e as Error).message));
        io.out(summary(name, 1, 0, 0, words));
      }
      status = EXIT_PROBLEM;
      continue;
    }
    // A Markdown file holds several diagrams; lines count from the file's start
    const fileLines = sourceLines(text);
    const diagrams: Diagram[] = extname(file).toLowerCase() === ".md"
      ? markdownDiagrams(text, locale)
      : [{ source: text, offset: 0, offsets: [] }];
    let errors = 0;
    let warnings = 0;
    let notes = 0;
    for (const diagram of diagrams) {
      const { source } = diagram;
      try {
        // The fixes of every finding from one parse of the source (DD-086), made when the first is asked for
        let fixes: ReturnType<typeof fixesOf> | undefined;
        for (const f of checkDiagram(sourceOf(diagram), { locale })) {
          if (f.severity === "warning") warnings++;
          else notes++;
          const { line, column } = whereInFile(diagram, fileLines, f.line, f.column);
          if (json) report.push({ file: name, ...(line === undefined ? {} : { line, column }), severity: f.severity, kind: f.kind, message: f.message, nodes: f.nodes, fixes: (fixes ??= fixesOf(source, { locale }))(f).map((fix) => fixInFile(fix, diagram, fileLines)) });
          else io.err(located(name, `${words.severity[f.severity]}${f.message}`, line, column));
        }
      } catch (e) {
        status = EXIT_PROBLEM;
        errors++;
        const error = e instanceof SwimlaneProcessingError ? e : null;
        const { line, column } = whereInFile(diagram, fileLines, error?.line, error?.column);
        if (json) report.push({ file: name, ...(line === undefined ? {} : { line, column }), severity: "error", kind: "parse-error", message: (e as Error).message });
        else io.err(located(name, (e as Error).message, line, column));
      }
    }
    if (warnings > 0 || (strict && notes > 0)) status = EXIT_PROBLEM;
    if (!json) io.out(summary(name, errors, warnings, notes, words));
  }
  if (json) io.out(JSON.stringify(report, null, 2));
  return status;
}

/**
 * Lists the scenarios of diagrams (DD-088): .swim files, or every swimlane
 * block of Markdown files; as text in the given language, or as JSON.
 *
 * @param cover - The covering set alone
 * @returns EXIT_PROBLEM when an input cannot be read or does not parse
 */
function scenarioFiles(files: readonly string[], cover: boolean, json: boolean, options: RenderOptions, io: Io): number {
  let status = EXIT_OK;
  const report: Record<string, unknown>[] = [];
  /** Text of the diagrams so far, for the blank line between two */
  let printed = false;
  for (const file of files) {
    const name = inputName(file);
    let text: string;
    try {
      text = readInput(file, io);
    } catch (e) {
      if (json) report.push({ file: name, error: (e as Error).message });
      else io.err(located(name, (e as Error).message));
      status = EXIT_PROBLEM;
      continue;
    }
    const fileLines = sourceLines(text);
    const markdown = extname(file).toLowerCase() === ".md";
    const diagrams: Diagram[] = markdown ? markdownDiagrams(text, options.locale) : [{ source: text, offset: 0, offsets: [] }];
    for (const diagram of diagrams) {
      // A block of Markdown is named by its first line in the file
      const at = markdown ? { line: diagram.offset + 1 } : {};
      try {
        const parsed = parse(sourceOf(diagram), { locale: options.locale });
        const listing = listScenarios(parsed);
        if (json) {
          report.push({ file: name, ...at, ...(cover ? { cover: listing.cover, coverComplete: listing.coverComplete } : listing) });
          continue;
        }
        if (printed) io.out("");
        printed = true;
        io.out(`${name}${markdown ? `:${diagram.offset + 1}` : ""}: ${scenarioText(parsed, listing, { cover, locale: options.locale, numbered: options.numbered })}`);
      } catch (e) {
        status = EXIT_PROBLEM;
        const error = e instanceof SwimlaneProcessingError ? e : null;
        const { line, column } = whereInFile(diagram, fileLines, error?.line, error?.column);
        if (json) report.push({ file: name, ...(line === undefined ? {} : { line, column }), error: (e as Error).message });
        else io.err(located(name, (e as Error).message, line, column));
      }
    }
  }
  if (json) io.out(JSON.stringify(report, null, 2));
  return status;
}

/**
 * Which rules apply to which diagrams (DD-103): a rule to every diagram that
 * has each lane it names; a rule that no diagram has all of them for, to the
 * diagrams that have the most, where its names are then errors, so that a
 * misspelt alias is still caught.
 *
 * @param diagrams - Every diagram of the command, of all its files
 * @returns For each diagram, the numbers of its rules (from 1)
 */
function rulesOfDiagrams(policy: Policy, diagrams: readonly ParseResult[]): number[][] {
  const lanes = diagrams.map((d) => new Set(d.lanes.map((l) => l.alias)));
  const scope: number[][] = diagrams.map(() => []);
  policy.rules.forEach((rule, i) => {
    const named = policyLanes(rule);
    const held = lanes.map((has) => named.filter((alias) => has.has(alias)).length);
    const most = Math.max(...held);
    for (let k = 0; k < diagrams.length; k++) if (held[k] === most) scope[k].push(i + 1);
  });
  return scope;
}

/** An input of a policy check: a file that cannot be read, or its diagrams, each parsed or with its error */
interface PolicyInput {
  readonly name: string;
  readonly error?: string;
  readonly markdown?: boolean;
  readonly fileLines?: readonly string[];
  readonly diagrams?: readonly { readonly diagram: Diagram; readonly parsed?: ParseResult; readonly error?: unknown }[];
}

/**
 * Checks rules on diagrams (DD-089): the rules file once, then .swim files,
 * or every swimlane block of Markdown files; as text in the given language,
 * or as JSON. Each rule applies to the diagrams that have the lanes it
 * names, among all the diagrams of the command (DD-103).
 *
 * @param rulesFile - The rules, a JSON file
 * @returns EXIT_PROBLEM when a rule is violated or unchecked, or an input cannot be read, does not parse, or names what is not there
 */
function policyFiles(rulesFile: string, files: readonly string[], json: boolean, options: RenderOptions, io: Io): number {
  const report: Record<string, unknown>[] = [];
  const rulesName = inputName(rulesFile);
  let policy: Policy;
  try {
    let value: unknown;
    try {
      value = JSON.parse(readInput(rulesFile, io));
    } catch (e) {
      throw new PolicyError([e instanceof SyntaxError ? cliWords(options.locale).notJson(e.message) : (e as Error).message]);
    }
    policy = readPolicy(value, { locale: options.locale });
  } catch (e) {
    const problems = (e as PolicyError).problems;
    if (json) io.out(JSON.stringify([{ file: rulesName, error: problems.join("\n") }], null, 2));
    else for (const problem of problems) io.err(located(rulesName, problem));
    return EXIT_PROBLEM;
  }
  // Every diagram is read first: which rules apply to one depends on the others
  const inputs: PolicyInput[] = [];
  for (const file of files) {
    const name = inputName(file);
    let text: string;
    try {
      text = readInput(file, io);
    } catch (e) {
      inputs.push({ name, error: (e as Error).message });
      continue;
    }
    const fileLines = sourceLines(text);
    const markdown = extname(file).toLowerCase() === ".md";
    const diagrams: Diagram[] = markdown ? markdownDiagrams(text, options.locale) : [{ source: text, offset: 0, offsets: [] }];
    inputs.push({
      name,
      markdown,
      fileLines,
      diagrams: diagrams.map((diagram) => {
        try {
          return { diagram, parsed: parse(sourceOf(diagram), { locale: options.locale }) };
        } catch (e) {
          return { diagram, error: e };
        }
      }),
    });
  }
  const parsed = inputs.flatMap((input) => (input.diagrams ?? []).flatMap((d) => (d.parsed ? [d.parsed] : [])));
  const scope = new Map(rulesOfDiagrams(policy, parsed).map((rules, k) => [parsed[k], rules]));
  let status = EXIT_OK;
  let printed = false;
  for (const { name, error, markdown, fileLines, diagrams } of inputs) {
    if (error !== undefined) {
      if (json) report.push({ file: name, error });
      else io.err(located(name, error));
      status = EXIT_PROBLEM;
      continue;
    }
    for (const { diagram, parsed, error } of diagrams!) {
      const at = markdown ? { line: diagram.offset + 1 } : {};
      const where = `${name}${markdown ? `:${diagram.offset + 1}` : ""}`;
      try {
        if (parsed === undefined) throw error;
        const results = checkPolicy(parsed, policy, { rules: scope.get(parsed), locale: options.locale });
        if (results.some((r) => r.status !== "holds")) status = EXIT_PROBLEM;
        if (json) {
          report.push({ file: name, ...at, results });
          continue;
        }
        if (printed) io.out("");
        printed = true;
        io.out(`${where}: ${policyText(parsed, results, { locale: options.locale })}`);
      } catch (e) {
        status = EXIT_PROBLEM;
        if (e instanceof PolicyError) {
          if (json) report.push({ file: name, ...at, error: e.message });
          else for (const problem of e.problems) io.err(located(where, problem));
          continue;
        }
        const failure = e instanceof SwimlaneProcessingError ? e : null;
        const { line, column } = whereInFile(diagram, fileLines!, failure?.line, failure?.column);
        if (json) report.push({ file: name, ...(line === undefined ? {} : { line, column }), error: (e as Error).message });
        else io.err(located(name, (e as Error).message, line, column));
      }
    }
  }
  if (json) io.out(JSON.stringify(report, null, 2));
  return status;
}

/**
 * Draws the difference between two versions of a diagram (DD-090): the SVG
 * on standard output (or in `out`) and the changes in words on standard
 * error; with `json`, the changes as JSON on standard output instead.
 *
 * @param oldFile - The earlier version, a .swim file or "-"
 * @param newFile - The new version, a .swim file or "-"
 * @returns EXIT_OK with or without changes; EXIT_PROBLEM when an input cannot be read or does not parse
 */
function diffFiles(oldFile: string, newFile: string, out: string | undefined, json: boolean, options: RenderOptions, io: Io): number {
  const names = { old: inputName(oldFile), new: inputName(newFile) };
  const fail = (file: string, message: string, line?: number, column?: number): number => {
    if (json) io.out(JSON.stringify({ file, ...(line === undefined ? {} : { line, column }), error: message }, null, 2));
    else io.err(located(file, message, line, column));
    return EXIT_PROBLEM;
  };
  const sources: string[] = [];
  for (const file of [oldFile, newFile]) {
    try {
      sources.push(readInput(file, io));
    } catch (e) {
      return fail(inputName(file), (e as Error).message);
    }
  }
  const [oldSource, newSource] = sources;
  try {
    const diff = diffDiagrams(oldSource, newSource, { locale: options.locale });
    if (json) {
      io.out(JSON.stringify({ old: names.old, new: names.new, ...diff }, null, 2));
      return EXIT_OK;
    }
    // Named as a render names a file: after the new version, else the old one
    const named = [newFile, oldFile].find((f) => f !== STDIN);
    const svg = renderDiff(oldSource, newSource, { ...(named === undefined ? {} : { title: basename(named, extname(named)) }), ...options });
    io.err(diffText(diff, { locale: options.locale, oldName: names.old, newName: names.new }));
    if (out === undefined || out === STDOUT) {
      io.out(svg.trimEnd());
    } else {
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out, svg);
      io.out(`wrote ${out}`);
    }
    return EXIT_OK;
  } catch (e) {
    const error = e instanceof SwimlaneProcessingError ? e : null;
    const file = error?.details?.version === "old" ? names.old : names.new;
    return fail(file, (e as Error).message, error?.line, error?.column);
  }
}


/**
 * Prints the guide for writing diagrams, byte for byte (DD-087): what an
 * agent that runs suiren through `npx` cannot read from an installed package.
 *
 * @returns EXIT_OK, or EXIT_PROBLEM when the file is missing
 */
function printGuide(io: Io): number {
  let text: string;
  try {
    text = readFileSync(GUIDE_FILE, "utf8");
  } catch {
    io.err(`${fileURLToPath(GUIDE_FILE)}: the guide is missing from this installation; read it at ${GUIDE_URL}`);
    return EXIT_PROBLEM;
  }
  io.write(text);
  return EXIT_OK;
}

/** The command that the first word names: a render when it is none of theirs */
function commandOf(positionals: readonly string[]): Command {
  const word = positionals[0];
  return word !== undefined && word !== "render" && Object.hasOwn(COMMANDS, word) ? (word as Command) : "render";
}

/** How a message names a command */
function commandName(command: Command): string {
  return command === "render" ? "a render" : command;
}

/**
 * Tells what is wrong with the command line in a line or two (DD-102), and
 * where its help is, on standard error.
 *
 * @returns EXIT_USAGE
 */
function usageError(command: Command, reason: string, io: Io): number {
  io.err(`${reason}\n${command === "render" ? "Run 'suiren --help' for the commands and their options." : `Run 'suiren ${command} --help' for its options and an example.`}`);
  return EXIT_USAGE;
}

/**
 * Runs the command line.
 *
 * @param args - Arguments after the program name
 * @param io - Where to print results and errors
 * @param version - Version to print for --version
 * @returns Exit code: 0 success, 1 a diagram error or out-of-date output, 2 wrong usage
 */
export function run(args: readonly string[], io: Io, version: string): number {
  let parsed;
  try {
    parsed = parseArgs({ args: [...args], allowPositionals: true, options: OPTIONS });
  } catch (e) {
    const { positionals } = parseArgs({ args: [...args], allowPositionals: true, options: OPTIONS, strict: false });
    const error = e as Error & { code?: string };
    // Node's own words for an unknown option end in a quote that is not closed
    const unknown = error.code === "ERR_PARSE_ARGS_UNKNOWN_OPTION" ? /'([^']*)'/.exec(error.message)?.[1] : undefined;
    return usageError(commandOf(positionals), unknown === undefined ? error.message : `unknown option ${unknown}`, io);
  }
  const { values, positionals } = parsed;
  const command = commandOf(positionals);
  if (values.help) {
    io.out(command === "render" ? USAGE : commandHelp(command));
    return EXIT_OK;
  }
  if (values.version) {
    io.out(version);
    return EXIT_OK;
  }
  // One rule for every command (DD-102): an option that does not apply to it is refused
  const takes = flagsOf(command);
  for (const flag of Object.keys(values) as Flag[]) {
    if (takes.includes(flag)) continue;
    if (command === "guide") return usageError(command, "guide takes no files and no options", io);
    const others = (Object.keys(COMMANDS) as Command[]).filter((c) => flagsOf(c).includes(flag)).map(commandName);
    const hint = command === "markdown" && flag === "out" ? "; use --dir for the image folder" : `; it applies to ${others.length === 1 ? others[0] : `${others.slice(0, -1).join(", ")}${others.length > 2 ? "," : ""} and ${others.at(-1)}`}`;
    return usageError(command, `--${flag} does not apply to ${commandName(command)}${hint}`, io);
  }
  const files = command === "policy" ? positionals.slice(2) : command === "render" ? positionals : positionals.slice(1);
  if (command === "guide") return files.length > 0 ? usageError(command, "guide takes no files and no options", io) : printGuide(io);
  let options: RenderOptions;
  try {
    options = renderOptions(values);
  } catch (e) {
    return usageError(command, (e as Error).message, io);
  }
  if (files.length === 0) return usageError(command, command === "policy" && positionals.length < 2 ? "policy takes a rules file, then diagrams" : COMMANDS[command].inputs, io);
  if (command === "diff") {
    if (files.length !== 2) return usageError(command, COMMANDS.diff.inputs, io);
    if (values.json && values.out !== undefined && values.out !== STDOUT) return usageError(command, "--out does not apply to diff --json", io);
  }
  const inputs = command === "policy" ? [positionals[1], ...files] : files;
  if (inputs.filter((f) => f === STDIN).length > 1 || (inputs.includes(STDIN) && (command === "markdown" || values.watch))) {
    return usageError(command, `"-" (standard input) is read once, by a render, a check, a list of scenarios, a policy check, or a diff, and cannot be watched`, io);
  }
  const check = values.check ?? false;
  // "-" as an output is standard output, which holds one drawing (DD-115)
  if (values.dir === STDOUT) return usageError(command, "--dir - would put the drawings of every block on standard output; name a folder", io);
  // The image folder is beside each document, and the link in it is that path (DD-107); absolute on any system, so a document is refused alike everywhere
  if (values.dir !== undefined && (isAbsolute(values.dir) || /^(?:[/\\]|[A-Za-z]:)/.test(values.dir))) {
    return usageError(command, `--dir ${values.dir} is absolute or begins with a drive letter; the image folder is next to each document, so that the link in the document leads to it from where the document is: write a relative folder such as diagrams or ../img`, io);
  }
  let targets: (string | null)[] = [];
  if (command === "render") {
    if (values.out === STDOUT && files.length > 1) return usageError(command, `--out - (standard output) holds one drawing, and ${files.length} inputs are given; name a folder`, io);
    targets = renderTargets(files, values.out);
    if (check && targets.includes(null)) return usageError(command, "--check compares files, and standard output is none; name the file with --out", io);
    const clash = targetClash(files, targets);
    if (clash !== null) return usageError(command, clash, io);
  }
  switch (command) {
    case "diff":
      return diffFiles(files[0], files[1], values.out, values.json ?? false, options, io);
    case "check":
      return checkFiles(files, values.strict ?? false, values.json ?? false, options.locale, io);
    case "scenarios":
      return scenarioFiles(files, values.cover ?? false, values.json ?? false, options, io);
    case "policy":
      return policyFiles(positionals[1], files, values.json ?? false, options, io);
    case "markdown":
      return syncMarkdownFiles(files, values.dir ?? "diagrams", check, options, io);
    default:
      return renderFiles(files, targets, check, options, io);
  }
}

/**
 * Runs a command again for an input file whenever that file changes
 * (--watch). The folder is watched, not the file: editors save by writing a
 * new file over the old one, and a watch on the old file would end there.
 *
 * @param args - The arguments of the command, as for {@link run}
 * @param io - Where to print results and errors
 * @param version - Version, as for {@link run}
 * @param delay - How long a file must have been quiet before the run, in ms
 * @returns A handle that stops the watching, or null when the arguments name nothing to watch
 */
export function watchFiles(args: readonly string[], io: Io, version: string, delay = 100): { close(): void } | null {
  let tokens;
  try {
    ({ tokens } = parseArgs({ args: [...args], allowPositionals: true, options: OPTIONS, tokens: true }));
  } catch {
    return null;
  }
  const positionals = tokens.filter((t) => t.kind === "positional");
  const command = ["markdown", "check", "scenarios", "policy"].includes(positionals[0]?.value ?? "") ? positionals[0] : null;
  // The rules file of a policy check goes with every run; the diagrams are watched
  const fixed = command?.value === "policy" ? positionals.slice(0, 2) : command ? [command] : [];
  const files = positionals.filter((t) => !fixed.includes(t));
  if (files.length === 0) return null;
  // A policy check runs on all its diagrams together, since which rules apply to one depends on the others (DD-103);
  // so does the image sync, whose documents may not write one image (DD-107): a change is checked against all of them
  const whole = command?.value === "policy" || command?.value === "markdown";
  /** The command for one file: the arguments without the other files */
  const argsFor = (file: number): string[] => (whole ? [...args] : args.filter((_, i) => !files.some((t) => t.index === i && t.index !== file)));
  const pending = new Map<number, ReturnType<typeof setTimeout>>();
  const watchers = [...new Set(files.map((t) => dirname(resolve(t.value))))].map((folder) =>
    watch(folder, (_event, changed) => {
      for (const t of files) {
        if (dirname(resolve(t.value)) !== folder || (changed !== null && changed !== basename(t.value))) continue;
        // One run for the files of a policy check that change together
        const key = whole ? -1 : t.index;
        clearTimeout(pending.get(key));
        pending.set(
          key,
          setTimeout(() => {
            pending.delete(key);
            if (existsSync(t.value)) run(argsFor(t.index), io, version);
          }, delay)
        );
      }
    })
  );
  io.err(`watching ${files.length} file${files.length === 1 ? "" : "s"} (Ctrl+C to stop)`);
  return {
    close: () => {
      for (const timer of pending.values()) clearTimeout(timer);
      for (const watcher of watchers) watcher.close();
    },
  };
}

// Run when executed directly or through the "suiren" bin link, not when imported by tests
const invoked = process.argv[1] ? realpathSync(process.argv[1]) : "";
if (invoked === realpathSync(fileURLToPath(import.meta.url))) {
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string };
  const args = process.argv.slice(2);
  const io: Io = { out: (l) => console.log(l), err: (l) => console.error(l), write: (t) => process.stdout.write(t) };
  process.exitCode = run(args, io, pkg.version);
  // The watchers keep the process alive until it is stopped
  if (process.exitCode !== EXIT_USAGE && (args.includes("--watch") || args.includes("-w"))) watchFiles(args, io, pkg.version);
}
