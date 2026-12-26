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
 *   suiren diff <old.swim|-> <new.swim|->    Draw the difference (DD-090)
 *   suiren guide                             Print the guide for writing
 *                                            diagrams (docs/llms.txt)
 */

import { accessSync, chmodSync, closeSync, constants, existsSync, lstatSync, mkdirSync, openSync, readFileSync, realpathSync, renameSync, rmdirSync, statSync, unlinkSync, watch, writeFileSync } from "node:fs";
import { basename, dirname, extname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { render } from "./index.js";
import type { RenderOptions } from "./index.js";
import { findSwimlaneBlocks, refusedBlocks, syncMarkdownImages } from "./markdown.js";
import { checkDiagram, findingsWithFixes } from "./check.js";
import { ID_FORMS, idEdits } from "./ids.js";
import type { IdForm } from "./ids.js";
import type { CheckFix } from "./check.js";
import { parse } from "./parser.js";
import { diffDiagrams, diffText, renderDiff } from "./diff.js";
import { SwimlaneProcessingError } from "./types.js";
import { applyEdits, sourceLines } from "./utils.js";
import { NUMBER_BOUNDS, boundsWords, checkNumber } from "./options.js";
import type { NumberBounds } from "./options.js";
import type { Locale, Mode, SourceEdit } from "./types.js";

/**
 * The command line's own words around the findings, errors, and results in
 * one language (DD-106). Help, usage errors, and the lines about files
 * (wrote, unchanged, out of date, watching) stay English: they describe the
 * command, not the diagram, and scripts and the guide quote them. What is
 * wrong with a file that the command reads or would write follows the
 * language, as the errors in a diagram do (DD-123).
 */
const CLI_EN = {
  /** Before a finding: its severity */
  severity: { warning: "warning: ", note: "note: " },
  /** The last line of a check of one file, after its name */
  summary: (errors: number, warnings: number, notes: number) => {
    const count = (n: number, what: string): string => `${n} ${what}${n === 1 ? "" : "s"}`;
    return `${errors > 0 ? `${count(errors, "error")}, ` : ""}${count(warnings, "warning")}, ${count(notes, "note")}`;
  },
  /** Two blocks of `suiren markdown` whose images would be one file (DD-107): the places, the file */
  clash: (first: string, second: string, image: string) =>
    `${first} and ${second} would both be written to ${image}; give one of the blocks a name of its own, or render the documents into different folders`,
  /** The same for two images whose names differ only in case: the places, both files */
  clashCase: (first: string, second: string, firstImage: string, secondImage: string) =>
    `${first} and ${second} would be written to ${firstImage} and ${secondImage}, which are one file where a file system ignores case; give one of the blocks another name, or render the documents into different folders`,
  /** After a refusal of `suiren markdown`: no document and no image was written */
  nothingWritten: "Nothing was written.",
  /** After a failed run of a render or a diff that had files to write: none was written (DD-123) */
  noFileWritten: "Nothing was written.",
  /** Why a file cannot be read or written, from the system's code; undefined for a code without words */
  reason: (code: string | undefined) => (code === undefined ? undefined : {
    ENOENT: "no such file",
    EISDIR: "a folder, not a file",
    ENOTDIR: "a part of the path is a file, not a folder",
    EACCES: "permission denied",
    EPERM: "permission denied",
    ENAMETOOLONG: "the name is too long for the file system",
    ENOSPC: "no space left on the device",
    EROFS: "a file system that is read only",
    ELOOP: "too many symbolic links",
  }[code]),
  /** An input whose bytes are not UTF-8 text, at the line of the first byte that is not (DD-123) */
  notUtf8: "not UTF-8 text (Shift_JIS or another encoding?); save the file in UTF-8",
  /** After a missing input without a folder or an extension: it is no command either, and the commands */
  notCommand: (commands: readonly string[]) => `, and no command has this name (the commands are ${commands.join(", ")}; a render takes its .swim files without a command)`,
  notMarkdown: "not a Markdown file (.md, .markdown); a .swim file is drawn without a command, as in suiren flow.swim",
  /** An output that is the same file as an input of the run, which it would destroy */
  outputIsInput: (input: string) => `the same file as the input ${input}, which writing it would destroy; name another output`,
  /** A file where the option names a folder: --out with several inputs, or --dir */
  notFolder: (flag: string) => `a file, not a folder; ${flag} names the folder of the drawings`,
  cannotWrite: (reason: string) => `cannot be written: ${reason}`,
};

type CliWording = typeof CLI_EN;

const CLI_JA: CliWording = {
  severity: { warning: "警告：", note: "備考：" },
  summary: (errors, warnings, notes) => `${errors > 0 ? `エラー ${errors} 件、` : ""}警告 ${warnings} 件、備考 ${notes} 件`,
  clash: (first, second, image) => `${first} と ${second} が同じ画像 ${image} に書かれます。どちらかのブロックに別の名前を付けるか、文書を別のフォルダーに描いてください`,
  clashCase: (first, second, firstImage, secondImage) => `${first} と ${second} の画像 ${firstImage} と ${secondImage} は、大文字と小文字を区別しないファイルシステムでは同じファイルになります。どちらかのブロックに別の名前を付けるか、文書を別のフォルダーに描いてください`,
  nothingWritten: "どの文書も書いていません。",
  noFileWritten: "どのファイルも書いていません。",
  reason: (code) => (code === undefined ? undefined : {
    ENOENT: "ファイルがありません",
    EISDIR: "ファイルではなくフォルダーです",
    ENOTDIR: "パスの途中にフォルダーではなくファイルがあります",
    EACCES: "権限がありません",
    EPERM: "権限がありません",
    ENAMETOOLONG: "名前がファイルシステムには長すぎます",
    ENOSPC: "ディスクに空きがありません",
    EROFS: "読み取り専用のファイルシステムです",
    ELOOP: "シンボリックリンクが多すぎます",
  }[code]),
  notUtf8: "UTF-8 のテキストではありません（Shift_JIS などの別の文字コードでは？）。UTF-8 で保存してください",
  notCommand: (commands) => `。この名前のコマンドもありません（コマンドは ${commands.join("、")}。描画にはコマンドを付けず .swim ファイルだけを渡します）`,
  notMarkdown: "Markdown ファイル（.md、.markdown）ではありません。.swim ファイルはコマンドを付けずに描きます（例：suiren flow.swim）",
  outputIsInput: (input) => `入力 ${input} と同じファイルです。書くと入力が失われます。別の出力を指定してください`,
  notFolder: (flag) => `フォルダーではなくファイルです。${flag} には図を書くフォルダーを指定します`,
  cannotWrite: (reason) => `書き込めません：${reason}`,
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
  "lane-swap": { type: "boolean" },
  add: { type: "boolean" },
  short: { type: "boolean" },
  long: { type: "boolean" },
  remove: { type: "boolean" },
  write: { type: "boolean" },
  watch: { type: "boolean", short: "w" },
  theme: { type: "string" },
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
  json: ["    --json", "check: print the findings and their fixes as JSON on standard output;\ndiff: the changes as JSON instead of the drawing"],
  "lane-swap": ["    --lane-swap", "check: also note the swap of two neighbouring lanes that leaves the fewest\ncrossings of arrows (it makes trial drawings)"],
  add: ["    --add", "ids: an id at every step, beside its name (what ids does without a form)"],
  short: ["    --short", "ids: the name at a step's first place, its id alone at the others"],
  long: ["    --long", "ids: the id and the name at every place"],
  remove: ["    --remove", "ids: names only, and no 'ids' line"],
  write: ["    --write", "ids: write the text back to its file instead of printing it"],
  watch: ["-w, --watch", "Run again whenever an input file changes (Ctrl+C to stop)"],
  theme: ["    --theme <name>", "light, dark, or auto (default auto)"],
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
  locale: ["    --locale ja", "Generated text (default title, description, step descriptions, findings,\nerrors, the changes of diff) in Japanese"],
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
const DRAWING: readonly Flag[] = ["theme", "mode", "horizontal", "numbered", "locale", "font-size", "font-family", "text-width-scale", "wrap-width", "max-width", "staircase", "even-rows", "uniform", "lane-order", "packed-groups", "interactive"];

/** The commands: a render has no word of its own, its files come first */
type Command = "render" | "markdown" | "check" | "diff" | "ids" | "guide";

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
      'arrows, a loop that nothing leaves, an arrow behind a "#" ("A: Ticket # 42 --> B: Fix").',
      'Exit 1 on an error or a warning. "-" reads standard input.',
    ].join("\n"),
    flags: [
      ["strict", "Exit 1 on notes too, not only on warnings"],
      ["json", "Print the findings and their fixes as JSON on standard output"],
      ["lane-swap", "Also note the swap of two neighbouring lanes that leaves the fewest\ncrossings of arrows (it makes trial drawings)"],
      ["locale", "The findings, their fixes, and the errors in Japanese"],
      "watch",
    ],
    inputs: 'check takes diagrams: .swim or .md files, or "-" for standard input',
    example: "suiren check --json flow.swim",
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
  ids: {
    usage: "ids <file.swim|file.md|->... [--add | --short | --long | --remove] [--write | --check]",
    about:
      "Turn the names of the steps into ids and back, and change nothing else: a line\n'ids' and a number for each step ('S@5: Receive'), so that a step stays the same\none when its name changes. In a Markdown file, in every swimlane block. Prints\nthe text of one file; --write for several. \"-\" reads standard input.",
    flags: ["add", "short", "long", "remove", "write", ["check", "Write nothing; exit 1 if a file is not in that form"], ["locale", "The errors in Japanese"]],
    inputs: 'ids takes diagrams: .swim or .md files, or "-" for standard input',
    example: "suiren ids --short --write flow.swim",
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
  suiren diff <old.swim> <new.swim>        Draw what changed between two versions as one SVG
  suiren ids <file.swim|file.md>...        Give the steps ids, in the text only, and take them away

Run 'suiren <command> --help' for the options of one command and an example.

Options:
${(Object.keys(OPTION_HELP) as Flag[]).map((f) => optionLines(f)).join("\n")}`;

/**
 * Exit codes (DD-123): success; a problem found in what was read (an error in
 * a diagram, a finding of a check, an output out of date);
 * the command could not do what it was asked (wrong usage, an input that does
 * not exist or is not UTF-8 text, an output that cannot be written).
 */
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

/** A file that the command line names, read as UTF-8 text, or why it cannot be (DD-123) */
type Read = { readonly text: string } | { readonly problem: string; readonly line?: number };

/**
 * The text of a file's bytes as UTF-8, or the line of the first byte that is
 * not UTF-8. A byte order mark is kept in the text, as it always was.
 */
function decodeUtf8(bytes: Uint8Array): { text: string } | { line: number } {
  const decoder = (): TextDecoder => new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  try {
    return { text: decoder().decode(bytes) };
  } catch {
    // The shortest start of the bytes that fails, a sequence cut at its end allowed: there is the first byte that is not UTF-8
    let low = 0;
    let high = bytes.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      try {
        decoder().decode(bytes.subarray(0, middle + 1), { stream: true });
        low = middle + 1;
      } catch {
        high = middle;
      }
    }
    let line = 1;
    for (let k = 0; k < low; k++) if (bytes[k] === 0x0a) line++;
    return { line };
  }
}

/** The system's code of an error of the file system, if it has one */
function codeOf(e: unknown): string | undefined {
  const code = (e as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : undefined;
}

/** Why a file cannot be read or written, in words: the system's code in the language's words, or its own message */
function reasonOf(e: unknown, words: CliWording): string {
  return words.reason(codeOf(e)) ?? codeOf(e) ?? (e as Error).message;
}

/** Reads an input file, or standard input for "-", as UTF-8 text (DD-123). */
function readInput(file: string, io: Io, words: CliWording): Read {
  if (file === STDIN && io.stdin) return { text: io.stdin() };
  let bytes: Uint8Array;
  try {
    bytes = readFileSync(file === STDIN ? 0 : file);
  } catch (e) {
    return { problem: reasonOf(e, words) };
  }
  const decoded = decodeUtf8(bytes);
  return "text" in decoded ? decoded : { problem: words.notUtf8, line: decoded.line };
}

/**
 * Reads every input of a run before it does anything (DD-123); a file that
 * is not there, is a folder, cannot be read, or is not UTF-8 text is
 * reported, each by its name, and the run stops.
 *
 * @returns The text of each input by its name, or null when one cannot be read
 */
function readInputs(command: Command, inputs: readonly string[], io: Io, words: CliWording): Map<string, string> | null {
  const texts = new Map<string, string>();
  let failed = false;
  for (const file of inputs) {
    if (texts.has(file)) continue;
    const read = readInput(file, io, words);
    if ("text" in read) {
      texts.set(file, read.text);
      continue;
    }
    failed = true;
    // A word without a folder or an extension that is not there may be a command misspelt
    const word = command === "render" && read.line === undefined && extname(file) === "" && !/[\\/]/.test(file) && !existsSync(file);
    const commands = (Object.keys(COMMANDS) as Command[]).filter((c) => c !== "render");
    io.err(`${located(inputName(file), read.problem, read.line)}${word ? words.notCommand(commands) : ""}`);
  }
  return failed ? null : texts;
}

/** Whether a file is Markdown by its name: its swimlane blocks are its diagrams */
function isMarkdown(file: string): boolean {
  return [".md", ".markdown"].includes(extname(file).toLowerCase());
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
  };
}

/** A file that a run writes */
interface Output {
  readonly path: string;
  readonly content: string;
  /** The input that it replaces on purpose: a Markdown document whose links are kept */
  readonly rewrites?: string;
}

/** Which file a path is, whatever its spelling: links and case followed; undefined when there is none */
function identity(path: string): string | undefined {
  try {
    const stats = statSync(path);
    return stats.ino ? `${stats.dev}:${stats.ino}` : `path:${realpathSync.native(path)}`;
  } catch {
    return undefined;
  }
}

/**
 * The file that writing a path replaces: where a link leads for a file that
 * is there (writing through it, as before), else the path with its "." and
 * ".." taken away, as the folders for it are made.
 */
function placeOf(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
}

/** Whether a file would change: it is not there, or has other bytes */
function differs(path: string, content: string): boolean {
  try {
    return !readFileSync(placeOf(path)).equals(Buffer.from(content));
  } catch {
    return true;
  }
}

/**
 * What is wrong with an output before anything is written (DD-123): the
 * same file as an input, a folder, a path that the system refuses, or a
 * place that cannot be written (not asked under --check, which writes
 * nothing).
 *
 * @param inputs - The identity of each input file, and its name
 * @returns The problem, or null
 */
function outputProblem(output: Output, inputs: ReadonlyMap<string, string>, check: boolean, words: CliWording): string | null {
  const place = placeOf(output.path);
  let stats;
  try {
    stats = statSync(place);
  } catch (e) {
    if (codeOf(e) !== "ENOENT") return words.cannotWrite(reasonOf(e, words));
    if (check) return null;
    // A new file: the nearest folder there is must take it
    let folder = dirname(place);
    while (!existsSync(folder) && dirname(folder) !== folder) folder = dirname(folder);
    try {
      accessSync(folder, constants.W_OK);
    } catch (e) {
      return words.cannotWrite(reasonOf(e, words));
    }
    return null;
  }
  if (stats.isDirectory()) return words.cannotWrite(reasonOf({ code: "EISDIR" }, words));
  const input = inputs.get(identity(place) ?? "");
  if (input !== undefined && (output.rewrites === undefined || identity(output.rewrites) !== identity(place))) return words.outputIsInput(input);
  if (check) return null;
  try {
    accessSync(place, constants.W_OK);
    accessSync(dirname(place), constants.W_OK);
  } catch (e) {
    return words.cannotWrite(reasonOf(e, words));
  }
  return null;
}

/**
 * Writes the files of a run, all or none as far as files alone allow
 * (DD-123). Every output is judged first; then each changed file is written
 * beside its place under a temporary name, and only when all are written are
 * they renamed into place, in the order given (images before the documents
 * that link to them). A rename replaces a file whole, so no file is ever left
 * half written; a failure before the renames leaves every file as it was and
 * removes the temporary files and the folders made for them, and nothing
 * that was there before the run. A failure
 * between two renames, which only the system can cause, leaves the files
 * renamed so far, each told by its "wrote" line, and the others as they
 * were. A file that already has the content is not touched; under --check
 * nothing is written.
 *
 * @param inputs - The inputs of the run: none of them may be written, but the document an output rewrites
 * @returns The status, and the paths that changed (or would change, under check)
 */
function writeOutputs(outputs: readonly Output[], inputs: readonly string[], check: boolean, words: CliWording, io: Io): { status: number; changed: ReadonlySet<string> } {
  const ids = new Map<string, string>();
  for (const file of inputs) {
    const id = file === STDIN ? undefined : identity(file);
    if (id !== undefined && !ids.has(id)) ids.set(id, file);
  }
  let refused = false;
  for (const output of outputs) {
    const problem = outputProblem(output, ids, check, words);
    if (problem === null) continue;
    io.err(located(output.path, problem));
    refused = true;
  }
  if (refused) {
    if (!check) io.err(words.noFileWritten);
    return { status: EXIT_USAGE, changed: new Set() };
  }
  const changed = outputs.filter((o) => differs(o.path, o.content));
  if (check) return { status: EXIT_OK, changed: new Set(changed.map((o) => o.path)) };
  /** Temporary files, each with the file it becomes */
  const staged: { temp: string; real: string; path: string }[] = [];
  /** Folders made for the files: the deepest, and the first one made above it */
  const made: { deepest: string; first: string }[] = [];
  const places = new Set<string>();
  /** The number in the next temporary name: one whose name is taken is passed over for the whole run */
  let next = 0;
  let current: { output: Output; temp?: string } | undefined;
  try {
    for (const output of changed) {
      current = { output };
      // A link is followed, as writing through it did: the file it points to gets the content
      const real = placeOf(output.path);
      // The same file named twice with the same content (a document given twice) is written once
      if (places.has(real)) continue;
      places.add(real);
      const folder = dirname(real);
      const first = mkdirSync(folder, { recursive: true });
      if (first !== undefined) made.push({ deepest: folder, first });
      // A name that the system refuses is known only where its folder is: before any file is put in place
      try {
        lstatSync(real);
      } catch (e) {
        if (codeOf(e) !== "ENOENT") throw e;
      }
      const mode = existsSync(real) ? statSync(real).mode & 0o7777 : undefined;
      const { temp, file, number } = newTemporary(folder, next);
      next = number + 1;
      // From here on the file is this run's own, to be removed when the run fails
      current.temp = temp;
      try {
        writeFileSync(file, output.content);
      } finally {
        closeSync(file);
      }
      if (mode !== undefined) chmodSync(temp, mode);
      staged.push({ temp, real, path: output.path });
      current = undefined;
    }
  } catch (e) {
    const temps = [...staged.map((s) => s.temp), ...(current?.temp === undefined ? [] : [current.temp])];
    for (const temp of temps) removeQuietly(() => unlinkSync(temp));
    for (const { deepest, first } of made.reverse()) {
      for (let folder = deepest; ; folder = dirname(folder)) {
        removeQuietly(() => rmdirSync(folder));
        if (folder === first || dirname(folder) === folder) break;
      }
    }
    io.err(located(current?.output.path ?? "", words.cannotWrite(reasonOf(e, words))));
    io.err(words.noFileWritten);
    return { status: EXIT_USAGE, changed: new Set() };
  }
  for (const [k, { temp, real, path }] of staged.entries()) {
    try {
      renameSync(temp, real);
    } catch (e) {
      for (const rest of staged.slice(k)) removeQuietly(() => unlinkSync(rest.temp));
      // What is in place already is told as a run tells its files; the rest is as it was
      for (const before of staged.slice(0, k)) io.out(`wrote ${before.path}`);
      io.err(located(path, words.cannotWrite(reasonOf(e, words))));
      if (k === 0) io.err(words.noFileWritten);
      return { status: EXIT_USAGE, changed: new Set() };
    }
  }
  return { status: EXIT_OK, changed: new Set(changed.map((o) => o.path)) };
}

/** How many temporary names are tried for one file */
const TEMPORARY_NAMES = 1000;

/**
 * Makes a new, empty temporary file in a folder. A name that is taken (by a
 * file that a killed run left, when its process number comes again) is
 * passed over and what has it is left alone (DD-123).
 *
 * @param from - The first number to try
 * @returns The path, the open file, and the number in its name
 * @throws The system's error when no file can be made, also when every name tried is taken
 */
function newTemporary(folder: string, from: number): { temp: string; file: number; number: number } {
  for (let number = from; ; number++) {
    const temp = join(folder, `.suiren-${process.pid}-${number}.tmp`);
    try {
      return { temp, file: openSync(temp, "wx"), number };
    } catch (e) {
      if (codeOf(e) !== "EEXIST" || number + 1 >= from + TEMPORARY_NAMES) throw e;
    }
  }
}

/** Removes a temporary file or an empty folder, if it can: what is left is told by the error before it */
function removeQuietly(remove: () => void): void {
  try {
    remove();
  } catch {
    // Left behind: a folder that is not empty, or a file already gone
  }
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
 * Renders .swim files to SVG: every drawing is made before any is written,
 * and a run with an error in one of them writes none (DD-123); under check,
 * the others are still compared.
 *
 * @param texts - The text of each input ({@link readInputs})
 * @param targets - Where each drawing goes ({@link renderTargets}): a file, or null for standard output
 */
function renderFiles(files: readonly string[], texts: ReadonlyMap<string, string>, targets: readonly (string | null)[], check: boolean, options: RenderOptions, io: Io): number {
  let status = EXIT_OK;
  const words = cliWords(options.locale);
  const drawings: (string | null)[] = [];
  for (const file of files) {
    const piped = file === STDIN;
    try {
      const source = texts.get(file)!;
      drawings.push(render(source, { ...(piped ? {} : { title: basename(file, extname(file)) }), ...options }));
      printWarnings(inputName(file), { source, offset: 0, offsets: [] }, sourceLines(source), options.locale, io);
    } catch (e) {
      status = EXIT_PROBLEM;
      drawings.push(null);
      if (e instanceof SwimlaneProcessingError) io.err(located(inputName(file), e.message, e.line, e.column));
      else io.err(located(inputName(file), (e as Error).message));
    }
  }
  const outputs: Output[] = files.flatMap((_, k) => {
    const target = targets[k];
    const svg = drawings[k];
    return target === null || svg === null ? [] : [{ path: target, content: svg }];
  });
  if (status !== EXIT_OK && !check) {
    if (outputs.some((o) => differs(o.path, o.content))) io.err(words.noFileWritten);
    return status;
  }
  const written = writeOutputs(outputs, files, check, words, io);
  if (written.status !== EXIT_OK) return written.status;
  for (const [k, target] of targets.entries()) {
    const svg = drawings[k];
    if (svg === null) continue;
    if (target === null) {
      // Standard output: the drawing is the output, and nothing else is
      io.out(svg.trimEnd());
      continue;
    }
    const changed = written.changed.has(target);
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
 * The name prefix of a document's unnamed blocks: its file name in letters,
 * digits, "_" and "-", without a dash at its start (an image named "--1.svg"
 * reads as an option to other commands), or "diagram".
 */
function namePrefixOf(file: string): string {
  return basename(file, extname(file)).toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+/, "") || "diagram";
}

/**
 * Renders the swimlane code blocks of Markdown files to SVG files and
 * updates the image links in the documents: every document is read and
 * drawn first, and a run with an error in one of them writes nothing
 * (DD-123); the images are put in place before the documents that link to
 * them.
 *
 * @param texts - The text of each document ({@link readInputs})
 */
function syncMarkdownFiles(files: readonly string[], texts: ReadonlyMap<string, string>, dir: string, check: boolean, options: RenderOptions, io: Io): number {
  let status = EXIT_OK;
  // Every document first: two of them whose blocks would write one image are refused before anything is written (DD-107)
  const synced: { file: string; markdown: string; result: ReturnType<typeof syncMarkdownImages> }[] = [];
  for (const file of files) {
    const markdown = texts.get(file)!;
    synced.push({ file, markdown, result: syncMarkdownImages(markdown, { ...options, imageDir: dir, namePrefix: namePrefixOf(file) }) });
  }
  /** Where an image is written: its path beside its document; the clash check and the writing both use it (DD-107) */
  const imageFile = (file: string, path: string): string => join(dirname(file), path);
  /** Each image's first block, and its document (the same document given twice is no clash) */
  const written = new Map<string, { place: string; file: string }>();
  /** The same by the image's name in lower case, in its folder: one file to a file system that ignores case */
  const folded = new Map<string, { place: string; file: string; image: string }>();
  for (const { file, result } of synced) {
    // A block that cannot be drawn keeps its image's name: another document's block of that name would overwrite the image it links to
    for (const image of [...result.images, ...result.kept]) {
      const target = resolve(imageFile(file, image.path));
      const place = `${file}:${image.block.startLine}`;
      const first = written.get(target);
      const key = join(dirname(target), basename(target).toLowerCase());
      const cased = folded.get(key);
      const same = first !== undefined && resolve(first.file) !== resolve(file);
      if (same || (cased !== undefined && resolve(cased.file) !== resolve(file))) {
        // A problem of the documents, not of the options (DD-107): exit 1, as for a document that is not in order
        const words = cliWords(options.locale);
        io.err(same ? words.clash(first.place, place, imageFile(file, image.path)) : words.clashCase(cased!.place, place, cased!.image, imageFile(file, image.path)));
        io.err(words.nothingWritten);
        return EXIT_PROBLEM;
      }
      written.set(target, first ?? { place, file });
      folded.set(key, cased ?? { place, file, image: imageFile(file, image.path) });
    }
  }
  for (const { file, markdown, result } of synced) {
    const fileLines = sourceLines(markdown);
    for (const error of result.errors) {
      io.err(located(file, `${error.name}: ${error.message}`, error.line, error.column));
      status = EXIT_PROBLEM;
    }
    for (const diagram of markdownDiagrams(markdown, options.locale)) printWarnings(file, diagram, fileLines, options.locale, io);
  }
  // The images of every document, then the documents: a document never links to an image that is not there yet
  const outputs: Output[] = [
    ...synced.flatMap(({ file, result }) => result.images.map((image) => ({ path: imageFile(file, image.path), content: image.svg }))),
    ...synced.map(({ file, result }) => ({ path: file, content: result.markdown, rewrites: file })),
  ];
  if (status !== EXIT_OK && !check) {
    if (outputs.some((o) => differs(o.path, o.content))) io.err(cliWords(options.locale).nothingWritten);
    return status;
  }
  const writing = writeOutputs(outputs, files, check, cliWords(options.locale), io);
  if (writing.status !== EXIT_OK) return writing.status;
  const reported = new Set<string>();
  for (const { file, result } of synced) {
    // A document given twice is told of once
    if (reported.has(resolve(file))) continue;
    reported.add(resolve(file));
    const stale = [...result.images.filter((image) => writing.changed.has(imageFile(file, image.path))).map((image) => image.path), ...(writing.changed.has(file) ? [basename(file)] : [])];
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
 * @param laneSwap - Also look for a swap of two lanes that leaves fewer crossings (DD-132)
 * @returns EXIT_PROBLEM on a parse error or a warning (with strict, also a note)
 */
function checkFiles(files: readonly string[], texts: ReadonlyMap<string, string>, strict: boolean, json: boolean, laneSwap: boolean, locale: Locale | undefined, io: Io): number {
  const words = cliWords(locale);
  let status = EXIT_OK;
  /** Every finding and error, for --json */
  const report: Record<string, unknown>[] = [];
  for (const file of files) {
    const name = inputName(file);
    const text = texts.get(file)!;
    // A Markdown file holds several diagrams; lines count from the file's start
    const fileLines = sourceLines(text);
    const diagrams: Diagram[] = isMarkdown(file)
      ? markdownDiagrams(text, locale)
      : [{ source: text, offset: 0, offsets: [] }];
    // What `suiren markdown` refuses of a block whatever its diagram says, told before the block's findings
    const refused = isMarkdown(file) ? refusedBlocks(text, { namePrefix: namePrefixOf(file), locale }) : [];
    let errors = 0;
    let warnings = 0;
    let notes = 0;
    for (const diagram of diagrams) {
      for (const { line, column, message } of refused.filter((r) => r.line === diagram.offset)) {
        status = EXIT_PROBLEM;
        errors++;
        if (json) report.push({ file: name, line, column, severity: "error", kind: "parse-error", message });
        else io.err(located(name, message, line, column));
      }
      try {
        for (const { finding: f, fixes } of findingsWithFixes(sourceOf(diagram), { locale, laneSwap })) {
          if (f.severity === "warning") warnings++;
          else notes++;
          const { line, column } = whereInFile(diagram, fileLines, f.line, f.column);
          if (json) report.push({ file: name, ...(line === undefined ? {} : { line, column }), severity: f.severity, kind: f.kind, message: f.message, nodes: f.nodes, fixes: fixes().map((fix) => fixInFile(fix, diagram, fileLines)) });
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
 * Draws the difference between two versions of a diagram (DD-090): the SVG
 * on standard output (or in `out`) and the changes in words on standard
 * error; with `json`, the changes as JSON on standard output instead.
 *
 * @param oldFile - The earlier version, a .swim file or "-"
 * @param newFile - The new version, a .swim file or "-"
 * @returns EXIT_OK with or without changes; EXIT_PROBLEM when a version does not parse; EXIT_USAGE when --out cannot be written
 */
function diffFiles(oldFile: string, newFile: string, texts: ReadonlyMap<string, string>, out: string | undefined, json: boolean, options: RenderOptions, io: Io): number {
  const names = { old: inputName(oldFile), new: inputName(newFile) };
  const fail = (file: string, message: string, line?: number, column?: number): number => {
    if (json) io.out(JSON.stringify({ file, ...(line === undefined ? {} : { line, column }), error: message }, null, 2));
    else io.err(located(file, message, line, column));
    return EXIT_PROBLEM;
  };
  const [oldSource, newSource] = [texts.get(oldFile)!, texts.get(newFile)!];
  try {
    const diff = diffDiagrams(oldSource, newSource, { locale: options.locale });
    if (json) {
      io.out(JSON.stringify({ old: names.old, new: names.new, ...diff }, null, 2));
      return EXIT_OK;
    }
    // Named as a render names a file: after the new version, else the old one
    const named = [newFile, oldFile].find((f) => f !== STDIN);
    const svg = renderDiff(oldSource, newSource, { ...(named === undefined ? {} : { title: basename(named, extname(named)) }), ...options });
    if (out === undefined || out === STDOUT) {
      io.err(diffText(diff, { locale: options.locale, oldName: names.old, newName: names.new }));
      io.out(svg.trimEnd());
      return EXIT_OK;
    }
    // The file is judged and written before the changes are told: a run that fails says only why
    const written = writeOutputs([{ path: out, content: svg }], [oldFile, newFile], false, cliWords(options.locale), io);
    if (written.status !== EXIT_OK) return written.status;
    io.err(diffText(diff, { locale: options.locale, oldName: names.old, newName: names.new }));
    io.out(`wrote ${out}`);
    return EXIT_OK;
  } catch (e) {
    const error = e instanceof SwimlaneProcessingError ? e : null;
    const file = error?.details?.version === "old" ? names.old : names.new;
    return fail(file, (e as Error).message, error?.line, error?.column);
  }
}


/**
 * An edit of a diagram's text as an edit of its file, for `suiren ids`
 * (DD-130). A new line gets what stands before the diagram's lines in a
 * list item or a quote of Markdown, and the line end of the file; a line that
 * goes away goes with both.
 *
 * @param text - The file's text
 */
function editInFile(edit: SourceEdit, diagram: Diagram, text: string, fileLines: readonly string[]): SourceEdit {
  const [line, column] = placeInFile(diagram, fileLines, edit.line, edit.column);
  if (diagram.offsets.length === 0) return edit;
  if (edit.endLine > edit.line) return { line, column: 1, endLine: line + 1, endColumn: 1, text: "" };
  const end = /\r\n|\r|\n/.exec(text)?.[0] ?? "\n";
  const before = fileLines[line - 1].slice(0, diagram.offsets[edit.line - 1]);
  return { line, column, endLine: line, endColumn: column + edit.endColumn - edit.column, text: edit.text.replace(/\r\n|\r|\n/, `${end}${before}`) };
}

/**
 * Writes diagrams in a form of ids (DD-130): .swim files, or every swimlane
 * block of Markdown files. Every file is turned before any is written, and a
 * run with an error in one of them writes none (DD-123); under check, the
 * others are still compared.
 *
 * @param texts - The text of each input ({@link readInputs})
 * @param write - Write each file back; else print its text
 * @param check - Write and print nothing, and tell which files are not in the form
 * @returns EXIT_PROBLEM when an input does not parse, and for a check of a file in another form; EXIT_USAGE when a file cannot be written
 */
function idFiles(files: readonly string[], texts: ReadonlyMap<string, string>, form: IdForm, write: boolean, check: boolean, locale: Locale | undefined, io: Io): number {
  let status = EXIT_OK;
  const words = cliWords(locale);
  /** Each file in the form asked for, and what became of its ids; a file given twice is told of once */
  const turned: { file: string; text: string; changed: boolean; dropped: string | null }[] = [];
  for (const file of files.filter((f, k) => files.findIndex((g) => resolve(g) === resolve(f)) === k)) {
    const text = texts.get(file)!;
    const fileLines = sourceLines(text);
    const diagrams: Diagram[] = isMarkdown(file) ? markdownDiagrams(text, locale) : [{ source: text, offset: 0, offsets: [] }];
    const edits: SourceEdit[] = [];
    let ids = 0;
    let failed = false;
    for (const diagram of diagrams) {
      try {
        const written = idEdits(sourceOf(diagram), form, { locale });
        edits.push(...written.edits.map((edit) => editInFile(edit, diagram, text, fileLines)));
        ids += written.ids;
      } catch (e) {
        if (!(e instanceof SwimlaneProcessingError)) throw e;
        const { line, column } = whereInFile(diagram, fileLines, e.line, e.column);
        io.err(located(inputName(file), e.message, line, column));
        failed = true;
      }
    }
    if (failed) {
      status = EXIT_PROBLEM;
      continue;
    }
    const result = applyEdits(text, edits);
    turned.push({ file, text: result, changed: result !== text, dropped: form === "remove" && ids > 0 ? `${ids} id${ids === 1 ? "" : "s"} dropped` : null });
  }
  if (check) {
    for (const { file, changed } of turned) {
      if (!changed) continue;
      io.err(`${inputName(file)}: not in the form of --${form} (run with --write to update)`);
      status = EXIT_PROBLEM;
    }
    return status;
  }
  if (status !== EXIT_OK) {
    if (write && turned.some((t) => t.changed)) io.err(words.noFileWritten);
    return status;
  }
  if (write) {
    // Only the files that change: one in the form already may be a file that cannot be written
    const outputs: Output[] = turned.flatMap(({ file, text, changed }) => (changed ? [{ path: file, content: text, rewrites: file }] : []));
    const written = writeOutputs(outputs, files, false, words, io);
    if (written.status !== EXIT_OK) return written.status;
  }
  for (const { file, text, changed, dropped } of turned) {
    if (write) {
      io.out(`${file}: ${changed ? (dropped ?? "updated") : "unchanged"}`);
      continue;
    }
    if (dropped) io.err(`${inputName(file)}: ${dropped}`);
    io.write(text);
  }
  return status;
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
 * Every input is read and judged before anything is written, and a run
 * that fails writes nothing (DD-123).
 *
 * @param args - Arguments after the program name
 * @param io - Where to print results and errors
 * @param version - Version to print for --version
 * @returns Exit code: 0 success; 1 a problem found (an error in a diagram, a finding, a broken rule, an output out of date); 2 the command could not do what it was asked (wrong usage, an input that is not there or not UTF-8 text, an output that cannot be written)
 */
export function run(args: readonly string[], io: Io, version: string): number {
  let parsed;
  try {
    parsed = parseArgs({ args: [...args], allowPositionals: true, options: OPTIONS, tokens: true });
  } catch (e) {
    const { positionals } = parseArgs({ args: [...args], allowPositionals: true, options: OPTIONS, strict: false });
    const error = e as Error & { code?: string };
    // Node's own words for an unknown option end in a quote that is not closed
    const unknown = error.code === "ERR_PARSE_ARGS_UNKNOWN_OPTION" ? /'([^']*)'/.exec(error.message)?.[1] : undefined;
    return usageError(commandOf(positionals), unknown === undefined ? error.message : `unknown option ${unknown}`, io);
  }
  const { values, positionals, tokens } = parsed;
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
  const files = command === "render" ? positionals : positionals.slice(1);
  if (command === "guide") return files.length > 0 ? usageError(command, "guide takes no files and no options", io) : printGuide(io);
  let options: RenderOptions;
  try {
    options = renderOptions(values);
  } catch (e) {
    return usageError(command, (e as Error).message, io);
  }
  if (files.length === 0) return usageError(command, COMMANDS[command].inputs, io);
  const forms = ID_FORMS.filter((form) => values[form]);
  if (command === "ids") {
    if (forms.length > 1) return usageError(command, `ids writes one form: --${forms.slice(0, -1).join(", --")} or --${forms.at(-1)}`, io);
    if (values.write && values.check) return usageError(command, "--check writes nothing; leave out --write or --check", io);
    if (values.write && files.includes(STDIN)) return usageError(command, "--write writes back to a file, and standard input is none", io);
    if (files.length > 1 && !values.write && !values.check) return usageError(command, `ids prints the text of one file, and ${files.length} are given; use --write or --check`, io);
  }
  if (command === "diff") {
    if (files.length !== 2) return usageError(command, COMMANDS.diff.inputs, io);
    if (values.json && values.out !== undefined && values.out !== STDOUT) return usageError(command, "--out does not apply to diff --json", io);
  }
  if (files.filter((f) => f === STDIN).length > 1 || (files.includes(STDIN) && (command === "markdown" || values.watch))) {
    return usageError(command, `"-" (standard input) is read once, by a render, a check, a diff, or ids, and cannot be watched`, io);
  }
  // Where the outputs go is said once: a second --out or --dir would silently win over the first
  const repeated = (["out", "dir"] as const).find((flag) => tokens.filter((t) => t.kind === "option" && t.name === flag).length > 1);
  if (repeated !== undefined) return usageError(command, `--${repeated} is given more than once; a run has one ${repeated === "out" ? "output" : "image folder"}`, io);
  // A check runs once and tells by its exit status; a watch never ends
  if (values.check && values.watch) return usageError(command, "--check runs once and exits with its result, and --watch runs until it is stopped; give one of them", io);
  const check = values.check ?? false;
  // "-" as an output is standard output, which holds one drawing (DD-115)
  if (values.dir === STDOUT) return usageError(command, "--dir - would put the drawings of every block on standard output; name a folder", io);
  // The image folder is beside each document, and the link in it is that path (DD-107); absolute on any system, so a document is refused alike everywhere
  if (values.dir !== undefined && (isAbsolute(values.dir) || /^(?:[/\\]|[A-Za-z]:)/.test(values.dir))) {
    return usageError(command, `--dir ${values.dir} is absolute or begins with a drive letter; the image folder is next to each document, so that the link in the document leads to it from where the document is: write a relative folder such as diagrams or ../img`, io);
  }
  const words = cliWords(options.locale);
  let targets: (string | null)[] = [];
  if (command === "render") {
    if (values.out === STDOUT && files.length > 1) return usageError(command, `--out - (standard output) holds one drawing, and ${files.length} inputs are given; name a folder`, io);
    // Several drawings go into a folder: a file there would be taken for one
    if (values.out !== undefined && values.out !== STDOUT && files.length > 1 && existsSync(values.out) && !statSync(values.out).isDirectory()) {
      io.err(located(values.out, words.notFolder("--out")));
      return EXIT_USAGE;
    }
    targets = renderTargets(files, values.out);
    if (check && targets.includes(null)) return usageError(command, "--check compares files, and standard output is none; name the file with --out", io);
    const clash = targetClash(files, targets);
    if (clash !== null) return usageError(command, clash, io);
  }
  if (command === "markdown") {
    const notMarkdown = files.filter((file) => !isMarkdown(file));
    for (const file of notMarkdown) io.err(located(file, words.notMarkdown));
    const folders = [...new Set(files.map((file) => join(dirname(file), values.dir ?? "diagrams")))].filter((folder) => existsSync(folder) && !statSync(folder).isDirectory());
    for (const folder of folders) io.err(located(folder, words.notFolder("--dir")));
    if (notMarkdown.length > 0 || folders.length > 0) return EXIT_USAGE;
  }
  // Every input is read before anything is done with any (DD-123)
  const texts = readInputs(command, files, io, words);
  if (texts === null) return EXIT_USAGE;
  switch (command) {
    case "diff":
      return diffFiles(files[0], files[1], texts, values.out, values.json ?? false, options, io);
    case "check":
      return checkFiles(files, texts, values.strict ?? false, values.json ?? false, values["lane-swap"] ?? false, options.locale, io);
    case "ids":
      return idFiles(files, texts, forms[0] ?? "add", values.write ?? false, check, options.locale, io);
    case "markdown":
      return syncMarkdownFiles(files, texts, values.dir ?? "diagrams", check, options, io);
    default:
      return renderFiles(files, texts, targets, check, options, io);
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
  const command = ["markdown", "check"].includes(positionals[0]?.value ?? "") ? positionals[0] : null;
  const files = positionals.filter((t) => t !== command);
  if (files.length === 0) return null;
  // The image sync runs on all its documents together, since two may not write one image (DD-107): a change is checked against all of them
  const whole = command?.value === "markdown";
  /** The command for one file: the arguments without the other files */
  const argsFor = (file: number): string[] => (whole ? [...args] : args.filter((_, i) => !files.some((t) => t.index === i && t.index !== file)));
  const pending = new Map<number, ReturnType<typeof setTimeout>>();
  const watchers = [...new Set(files.map((t) => dirname(resolve(t.value))))].map((folder) =>
    watch(folder, (_event, changed) => {
      for (const t of files) {
        if (dirname(resolve(t.value)) !== folder || (changed !== null && changed !== basename(t.value))) continue;
        // One run for the documents of an image sync that change together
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
  try {
    process.exitCode = run(args, io, pkg.version);
    // The watchers keep the process alive until it is stopped
    if (process.exitCode !== EXIT_USAGE && (args.includes("--watch") || args.includes("-w"))) watchFiles(args, io, pkg.version);
  } catch (e) {
    // What the system refuses is told in a line, not as a stack trace (DD-123); a fault of the program keeps its trace
    if (codeOf(e) === undefined) throw e;
    io.err(`suiren: ${(e as Error).message}`);
    process.exitCode = EXIT_USAGE;
  }
}
