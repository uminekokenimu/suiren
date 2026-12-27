/**
 * The checks of option values (DD-108): one rule for every public function.
 * A value of the wrong kind, or outside its set or its bounds, is a
 * `RangeError` that names the option, the value, and what is allowed:
 * `Option 'theme' must be "light", "dark", or "auto", got "drak"`.
 *
 * A name that suiren does not know is ignored at the top level, where one
 * object often carries other settings too (the plugins' own, an editor's);
 * inside `limits`, `colors`, and `darkColors`, which belong to suiren alone,
 * it is an error, since a misspelt limit would quietly lift a bound.
 */

import type { LayoutLimits, LayoutOptions } from "./forms.js";
import type { ColorTheme, Locale, RendererOptions } from "./types.js";

/** The bounds of a numeric option: from `min` (or above `above`) to `max` */
export interface NumberBounds {
  /** Smallest value allowed */
  readonly min?: number;
  /** Values must be greater than this */
  readonly above?: number;
  /** Largest value allowed (default: any finite number) */
  readonly max?: number;
  /** Whole numbers only */
  readonly whole?: boolean;
}

/**
 * The bounds of the numeric options of a layout (DD-108), found by trying:
 * inside them every sample is drawn with every invariant holding, and the
 * 1000-part sample takes at most three times the routing work of the
 * default. Below 6 px the text of steps runs over their outlines; the
 * routing work grows with the room between rows and lanes, since every
 * 12 px of it is one more track, and the larger sizes took minutes, then
 * overflowed the stack. Lane padding and row height below the room the
 * arrows need are raised to it, so they have no lower bound but 0.
 */
export const NUMBER_BOUNDS = {
  fontSize: { min: 6, max: 72 },
  lanePadding: { above: 0, max: 400 },
  rowHeight: { above: 0, max: 600 },
  textWidthScale: { min: 0.1, max: 5 },
  // Wrapping and fitting only make the drawing narrower: any width works
  wrapWidth: { min: 0 },
  maxWidth: { above: 0 },
} as const satisfies Readonly<Record<string, NumberBounds>>;

/** The bounds of every limit of `limits` (DD-073) */
const LIMIT_BOUNDS: NumberBounds = { min: 1, whole: true };

/** The modes (DD-049), as an option and as a word of the diagram's first line */
export const MODES = ["document", "screen", "overview"] as const;
/** The words that each option of the layout with a set of values takes */
export const LAYOUT_CHOICES = {
  mode: MODES,
  defaultMode: MODES,
  laneOrder: ["source", "auto"],
  textMetrics: ["proportional", "wide", "monospace"],
  packedGroups: ["stack", "side"],
  orientation: ["vertical", "horizontal"],
} as const;
const LAYOUT_SWITCHES = ["staircase", "evenRows", "uniform", "numbered"] as const;
const LIMIT_KEYS: readonly (keyof LayoutLimits)[] = ["lanes", "nodes", "edges", "work"];

/**
 * What the height of the scroll box may be (DD-108, item 9): "none", "0", or
 * a number with a unit, which is 1 to 5 ASCII letters in either case or `%`,
 * so that every CSS unit is taken, also one that CSS gains later. Nothing
 * else: no space, bracket, semicolon, quote, or slash, so a value adds no
 * declaration to the box's `style` attribute, and no expression (`calc()`,
 * `var()`) or keyword (`auto`), which are no lengths.
 */
const CSS_LENGTH = /^(?:none|0|(?:\d+(?:\.\d+)?|\.\d+)(?:[A-Za-z]{1,5}|%))$/;

/** What a name prefix of the Markdown functions may hold (DD-108) */
const NAME_PREFIX = /^[A-Za-z0-9_-]+$/;

/**
 * What a color that goes into a style sheet may not hold (DD-152): whatever
 * could end its declaration, its rule or the sheet, or begin a text, an
 * escape or a comment that swallows what follows. Everything that is a color
 * in CSS does without: functions, variables, and `url(#id)` too.
 */
const ENDS_COLOR = /[;{}<>"'\\\p{Cc}]|\/\*/u;

/** The brackets that open a block of CSS in a value, with their closing marks; "{" is refused by itself */
const CLOSED_BY: Readonly<Record<string, string>> = { "(": ")", "[": "]" };

/**
 * Whether a "(" or a "[" is left open: in a style sheet its block swallows the
 * rules behind it. Inside a block only its own closing mark ends it.
 */
function leavesOpen(value: string): boolean {
  const awaited: string[] = [];
  for (const char of value) {
    if (Object.hasOwn(CLOSED_BY, char)) awaited.push(CLOSED_BY[char]);
    else if (char === awaited.at(-1)) awaited.pop();
  }
  return awaited.length > 0;
}

/** The languages of generated words (DD-045) */
export const LOCALES = ["en", "ja"] as const;

/** The words that each option of the drawing with a set of values takes */
export const RENDER_CHOICES = {
  theme: ["light", "dark", "auto"],
  locale: LOCALES,
  part: ["all", "header", "body", "title"],
} as const;

/** The color keys of a theme, in the order of {@link ColorTheme} */
const COLOR_KEYS: readonly (keyof ColorTheme)[] = [
  "laneFill", "laneAltFill", "headerFill", "headerText", "separator", "nodeFill", "decisionFill",
  "terminalFill", "terminalText", "nodeStroke", "edgeStroke", "text", "labelFill", "link", "shadow", "spanTie",
];

/** A value as an error message shows it: texts in quotes, lists and objects as JSON while short */
export function shown(value: unknown): string {
  if (typeof value === "string") return JSON.stringify(value.length > 40 ? `${value.slice(0, 40)}…` : value);
  if (typeof value === "function") return "a function";
  if (typeof value === "bigint") return `${value}n`;
  if (typeof value === "object" && value !== null) {
    let json: string | undefined;
    try {
      json = JSON.stringify(value);
    } catch {
      // A cycle: named by its kind below
    }
    return json !== undefined && json.length <= 40 ? json : Array.isArray(value) ? "a list" : "an object";
  }
  return String(value);
}

/** The options of suiren's own objects inside the options, whose `null` entries are left out too */
/**
 * The name of every option of every public function: options are read by
 * these names, so an inherited value, a getter, or an entry that is not
 * enumerable counts as it did before the checks (DD-108)
 */
const OPTION_NAMES: readonly string[] = [
  // Layout
  "fontSize", "lanePadding", "rowHeight", "staircase", "mode", "defaultMode", "evenRows", "laneOrder", "textMetrics",
  "textWidthScale", "fontFamily", "wrapWidth", "uniform", "maxWidth", "packedGroups", "orientation", "limits", "numbered",
  // Drawing
  "title", "locale", "description", "idPrefix", "theme", "colors", "darkColors", "interactive", "part",
  // Scroll box, Markdown, plugins
  "maxHeight", "namePrefix", "lineAnchors", "onError", "imageDir", "name", "startLine", "anchorClass",
  // Difference
  "oldName", "newName",
  // Check
  "laneSwap",
];

/** suiren's own objects inside the options, and the names of their entries */
const NESTED: Readonly<Record<string, readonly string[]>> = { limits: LIMIT_KEYS, colors: COLOR_KEYS, darkColors: COLOR_KEYS };

/**
 * An object of suiren's own inside the options, without its `null` entries:
 * its known entries read by name, and its other own entries kept, so that a
 * misspelt name is still found and refused.
 */
function statedInner(value: object, names: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of [...Object.keys(value), ...names]) {
    const entry = (value as Record<string, unknown>)[key];
    if (entry != null) out[key] = entry;
  }
  return out;
}

/**
 * The options argument of a public function under one rule (DD-108, item
 * 8): `undefined`, `null`, and a number are no options, and give
 * `undefined`. A number is the index that `Array.prototype.map` passes, so
 * that `sources.map(render)` draws every source, as it did before the
 * checks. Any other value that is not an options object (a text, a switch,
 * a bigint, a symbol, a function, a list) is refused. An object is given
 * back as it is: its entries are the caller's to read.
 *
 * @param options - The options argument as given
 * @returns The options object, or `undefined` for no options
 * @throws RangeError for an options argument that is neither an object nor a number
 */
function optionsArgument<T extends object>(options: T | null | undefined): T | undefined {
  const given: unknown = options;
  if (given == null || typeof given === "number") return undefined;
  if (typeof given !== "object" || Array.isArray(given)) throw optionError("options", "an object", given);
  return given as T;
}

/**
 * The options as given, with `null` read as "not given" (DD-108): `{}` for
 * no options object or `null`, and without the entries that are `null` or
 * `undefined`, at the top and inside `limits`, `colors`, and `darkColors`.
 * Callers pass `null` from JSON and from forms; every public function reads
 * its options through this, so that `null` is never an option's value. Each
 * option is read by its name, as the functions read them before: inherited
 * values, getters, and entries that are not enumerable count; names that
 * no function knows are left out, since they are ignored.
 *
 * The options argument itself is one rule for every public function,
 * read by {@link optionsArgument} (DD-108, item 8).
 *
 * @param options - The options object as given
 * @returns The options that are given
 * @throws RangeError for an options argument that is neither an object nor a number
 */
export function stated<T extends object>(options: T | null | undefined): T {
  const given = optionsArgument(options);
  if (given === undefined) return {} as T;
  const out: Record<string, unknown> = {};
  for (const key of OPTION_NAMES) {
    const value = (given as Record<string, unknown>)[key];
    if (value == null) continue;
    const inner = NESTED[key];
    out[key] = inner && typeof value === "object" && !Array.isArray(value) ? statedInner(value, inner) : value;
  }
  return out as T;
}

/**
 * The error of an option: its name, what is allowed, and the value given.
 *
 * @param name - The option, such as "theme" or "limits.nodes"
 * @param allowed - What it may be, such as `"light" or "dark"`
 * @param value - What it was given
 */
export function optionError(name: string, allowed: string, value: unknown): RangeError {
  return new RangeError(`Option '${name}' must be ${allowed}, got ${shown(value)}`);
}

/**
 * The error of an argument that is no option: its name, what is allowed, and
 * the value given.
 *
 * @param name - The argument, such as "source"; for a part of it the way to that part, such as "content.nodes[2].lane"
 * @param allowed - What it may be, such as "a text"
 * @param value - What it was given
 */
export function argumentError(name: string, allowed: string, value: unknown): RangeError {
  return new RangeError(`Argument '${name}' must be ${allowed}, got ${shown(value)}`);
}

/**
 * The words of a module in a language (DD-106). In each module the English
 * table is written with the types of its parameters, and the Japanese one
 * is declared as `typeof` it: a derived type instead of an interface, so
 * that a text stands twice and not a third time, and an entry that is
 * missing or wrong in Japanese is still a compile error. An English entry
 * that names its own table, or gives one of two literal texts, states its
 * return type `: string`.
 *
 * Words chosen after the locale has been checked do not come through here:
 * they take English for anything but "ja".
 *
 * @throws RangeError for a language other than "en" and "ja"
 */
export function inLanguage<Words>(en: Words, ja: Words, locale: Locale): Words {
  if (locale === "en") return en;
  if (locale === "ja") return ja;
  throw optionError("locale", choiceWords(LOCALES), locale);
}

/** A list of choices in words: `"a", "b", or "c"` */
export function choiceWords(choices: readonly string[]): string {
  const quoted = choices.map((c) => JSON.stringify(c));
  if (quoted.length <= 2) return quoted.join(" or ");
  return `${quoted.slice(0, -1).join(", ")}, or ${quoted.at(-1)}`;
}

/**
 * What a numeric option may be, in words, as the error messages and the
 * guide's tables say it: "a number from 6 to 100".
 *
 * @param bounds - The bounds
 */
export function boundsWords(bounds: NumberBounds): string {
  const kind = bounds.whole ? "a whole number" : "a number";
  const { min, above, max } = bounds;
  if (min !== undefined && max !== undefined) return `${kind} from ${min} to ${max}`;
  if (above !== undefined && max !== undefined) return `${kind} above ${above}, at most ${max}`;
  if (min !== undefined) return `${kind} of ${min} or more`;
  if (above !== undefined) return `${kind} above ${above}`;
  return kind;
}

/**
 * Checks a numeric option.
 *
 * @throws RangeError for a value that is not a finite number inside the bounds
 */
export function checkNumber(name: string, value: unknown, bounds: NumberBounds): void {
  if (value == null) return;
  const ok =
    typeof value === "number" &&
    Number.isFinite(value) &&
    (!bounds.whole || Number.isInteger(value)) &&
    (bounds.min === undefined || value >= bounds.min) &&
    (bounds.above === undefined || value > bounds.above) &&
    (bounds.max === undefined || value <= bounds.max);
  if (!ok) throw optionError(name, boundsWords(bounds), value);
}

/**
 * Checks an option that takes one of a few words.
 *
 * @throws RangeError for any other value
 */
export function checkChoice(name: string, value: unknown, choices: readonly string[]): void {
  if (value != null && !choices.includes(value as string)) throw optionError(name, choiceWords(choices), value);
}

/**
 * Checks an option that is true or false.
 *
 * @throws RangeError for any other value
 */
export function checkSwitch(name: string, value: unknown): void {
  if (value != null && typeof value !== "boolean") throw optionError(name, "true or false", value);
}

/**
 * Checks an option that is a text; `filled` asks for one that is not blank.
 *
 * @throws RangeError for any other value
 */
export function checkText(name: string, value: unknown, filled = false): void {
  if (value == null) return;
  if (typeof value !== "string") throw optionError(name, filled ? "a text that is not blank" : "a text", value);
  if (filled && value.trim() === "") throw optionError(name, "a text that is not blank", value);
}

/**
 * Checks a text that a function must be given, such as the source of a
 * diagram or a Markdown document: unlike an option, it may not be left out.
 *
 * @throws RangeError for anything that is no text
 */
export function checkSource(name: string, value: unknown): asserts value is string {
  if (typeof value !== "string") throw argumentError(name, "a text", value);
}

/**
 * Checks an option that is an object of suiren's own, whose keys are known.
 *
 * @throws RangeError for a value that is no object, or a key that is not one of `keys`
 */
function checkObject(name: string, value: unknown, keys: readonly string[]): value is Readonly<Record<string, unknown>> {
  if (value == null) return false;
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw optionError(name, `an object of ${keys.join(", ")}`, value);
  }
  for (const key of Object.keys(value)) {
    if (!keys.includes(key)) throw new RangeError(`Option '${name}' takes ${keys.join(", ")}, got ${shown(key)}`);
  }
  return true;
}

/**
 * Checks every option of a layout (DD-108).
 *
 * @param options - The options as given
 * @throws RangeError for a value of the wrong kind or outside its set or bounds
 */
export function checkLayoutOptions(options: LayoutOptions): void {
  if (options == null) return;
  const given = options as Readonly<Record<string, unknown>>;
  for (const [name, bounds] of Object.entries(NUMBER_BOUNDS)) checkNumber(name, given[name], bounds);
  for (const [name, choices] of Object.entries(LAYOUT_CHOICES)) checkChoice(name, given[name], choices);
  for (const name of LAYOUT_SWITCHES) checkSwitch(name, given[name]);
  checkText("fontFamily", given.fontFamily, true);
  if (checkObject("limits", given.limits, LIMIT_KEYS)) {
    for (const key of LIMIT_KEYS) checkNumber(`limits.${key}`, given.limits[key], LIMIT_BOUNDS);
  }
}

/**
 * Reads the option `laneSwap` of the check (DD-132): `true` for trial
 * drawings with the defaults, or the layout options to draw them with.
 *
 * @param value - The option as given
 * @returns The layout options of the trials, or `null` when no swap is asked for
 * @throws RangeError for any other value, and for a wrong layout option
 */
export function laneSwapOptions(value: unknown): LayoutOptions | null {
  if (value == null || value === false) return null;
  if (value === true) return {};
  if (typeof value !== "object" || Array.isArray(value)) throw optionError("laneSwap", "true, false, or an object of layout options", value);
  const options = stated<LayoutOptions>(value);
  checkLayoutOptions(options);
  return options;
}

/**
 * Checks every option of a drawing (DD-108).
 *
 * @param options - The options as given
 * @throws RangeError for a value of the wrong kind or outside its set
 */
export function checkRendererOptions(options: RendererOptions): void {
  if (options == null) return;
  const given = options as Readonly<Record<string, unknown>>;
  for (const [name, choices] of Object.entries(RENDER_CHOICES)) checkChoice(name, given[name], choices);
  checkSwitch("interactive", given.interactive);
  checkText("fontFamily", given.fontFamily, true);
  for (const name of ["title", "description", "idPrefix"]) checkText(name, given[name]);
  for (const name of ["colors", "darkColors"]) {
    const colors = given[name];
    if (checkObject(name, colors, COLOR_KEYS)) {
      for (const key of COLOR_KEYS) checkText(`${name}.${key}`, colors[key], true);
    }
  }
  // Under the theme "auto" the dark colors are written into a style sheet, where escaping for XML does not
  // hold a value back; `colors` are written into attributes alone, which escaping keeps whole
  for (const [key, value] of Object.entries(given.darkColors ?? {})) {
    if (typeof value === "string" && (ENDS_COLOR.test(value) || leavesOpen(value))) {
      throw optionError(`darkColors.${key}`, 'a CSS color without quotes, a backslash, ";", "{", "}", "<", ">", "/*", an unclosed "(" or "[", or a line break', value);
    }
  }
}

/**
 * Checks the options of a scroll box, a Markdown function, or a plugin:
 * those of a layout and a drawing, and their own (DD-108).
 *
 * @param options - The options as given
 * @throws RangeError for a value of the wrong kind or outside its set or bounds
 */
export function checkPageOptions(options: object | null | undefined): void {
  if (options == null) return;
  checkLayoutOptions(options as LayoutOptions);
  checkRendererOptions(options as RendererOptions);
  const given = options as Readonly<Record<string, unknown>>;
  // Written into the box's `style` attribute: a length and nothing else, so it adds no other rule
  if (given.maxHeight != null && !(typeof given.maxHeight === "string" && CSS_LENGTH.test(given.maxHeight))) {
    throw optionError("maxHeight", 'a number with a CSS unit such as "80vh", "600px", "40em", or "100%", or "0", or "none"', given.maxHeight);
  }
  for (const name of ["imageDir", "name", "anchorClass"]) checkText(name, given[name]);
  // The names made of the prefix are written as they are into the region markers of the image sync
  // (`<!-- suiren:begin NAME -->`) and its alt text: only what a name may hold, as the command line makes it
  if (given.namePrefix != null && !(typeof given.namePrefix === "string" && NAME_PREFIX.test(given.namePrefix))) {
    throw optionError("namePrefix", 'one or more of letters, digits, "_", and "-", as in a block\'s name', given.namePrefix);
  }
  checkSwitch("lineAnchors", given.lineAnchors);
  checkNumber("startLine", given.startLine, { min: 1, whole: true });
  if (given.onError != null && typeof given.onError !== "function") throw optionError("onError", "a function", given.onError);
}
