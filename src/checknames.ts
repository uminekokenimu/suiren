/**
 * What a name of the text holds, for the check: syntax that is not this
 * DSL's and ended up inside it (DD-065, DD-083, DD-084, DD-116), and the keys
 * under which two names count as one (DD-047, DD-068). Everything here looks
 * at one name, or at two, and at nothing around them.
 */

import type { NodeType } from "./types.js";
import type { ShapeSaid } from "./checkwords.js";
import { withoutUnseen } from "./helpers.js";
import { parse } from "./parser.js";
import { ALIAS } from "./statements.js";

/**
 * Something that looks like an arrow and is none, before a lane's alias and
 * a colon: "->" and "=>" of other notations, an arrow character, or a
 * full-width arrow right after kana, which is read as part of the name;
 * Mermaid's dotted "-.->"; an arrow that points back ("<--", "<-", "<==",
 * "<..", "←"); and, between spaces, a line without a head or of another
 * length ("--", "-.-", "==", "===", "..", "...") (DD-083). A run of dashes
 * is tried at its first dash only, so that a long run without a head is read
 * once and not once from each of its dashes.
 */
export const ARROW_IN_NAME = new RegExp(
  String.raw`(-\.+->|<(?:-+|=+|\.+)|←|(?<![-=ー－−―—–‐])[-=ー－−―—–‐]+[>＞]|[→⇒➡➔⟶]|(?<=\s)(?:-\.+-|--|={2,}|\.{2,})(?=\s))\s*(${ALIAS})\s*[:：]`,
);
/** An arrow that points back, from {@link ARROW_IN_NAME} */
export const BACK_ARROW = /^(?:<|←)/;

/**
 * The arrow of this DSL nearest to one of another notation (DD-083): the
 * same line style, and "---" for a line without a head.
 */
export function nearestArrow(token: string): string {
  if (/^(?:-\.+-|--)$/.test(token)) return "---";
  if (/^-\.+->$|^<\.|^\.+$/.test(token)) return "..>";
  return /[=⇒]/.test(token) ? "==>" : "-->";
}
/**
 * Such an arrow is the full-width one that the parser reads elsewhere
 * (DD-065): it stayed in the name because it follows kana or one more "ー"
 */
export const WIDE_ARROW_AFTER_KANA = /ーー[>＞]$/;
/**
 * The name of a lane that was a line with "=>" (DD-084): "C => S: Order"
 * defines lane C named "> S: Order" ("C ==> …" one named "=> …"). Only where
 * a lane's alias and a colon follow, checked by the caller.
 */
export const ARROW_LANE = new RegExp(String.raw`^(=*>)\s*(${ALIAS})\s*[:：]\s*(.*)$`);
/**
 * A step as written: a lane's alias, a colon, and a name. A label that reads
 * so (DD-084), and a member of a list written on one line (DD-116)
 */
export const STEP_LABEL = new RegExp(String.raw`^(${ALIAS})\s*[:：]\s*\S`);
/** A label between pipes, as Mermaid writes it after an arrow */
export const LABEL_IN_PIPES = /^\|([^|]+)\|/;
/** A lane's alias typed in full width at the start of a name */
export const WIDE_ALIAS = /^([Ａ-Ｚａ-ｚ＿][Ａ-Ｚａ-ｚ０-９＿]*)\s*[:：]/;
/** Brackets of shapes as a Japanese input method gives them, and their half-width forms */
const WIDE_BRACKETS: Readonly<Record<string, string>> = { "＜": "<", "＞": ">", "（": "(", "）": ")", "［": "[", "］": "]", "「": "[", "」": "]", "＝": "=", "／": "/", "・": "/", "＠": "@" };

/**
 * The half-width form of a name wrapped in full-width shape brackets, when
 * the parser would read that form as a shape: "（開始）" gives "(開始)".
 *
 * @param label - Name of a plain step
 * @returns The half-width form and its shape, or null
 */
export function shapeMeant(label: string): { written: string; shape: NodeType } | null {
  const chars = Array.from(label);
  if (chars.length < 3) return null;
  const narrow = (part: string[]): string => part.map((c) => WIDE_BRACKETS[c] ?? c).join("");
  const edge = Math.min(2, Math.floor((chars.length - 1) / 2));
  const written = narrow(chars.slice(0, edge)) + chars.slice(edge, chars.length - edge).join("") + narrow(chars.slice(chars.length - edge));
  if (written === label || !"<([".includes(written[0]) || !">)]".includes(written[written.length - 1])) return null;
  try {
    // The parser decides what is a shape
    const probe = parse(`X = x\nX: ${written}`);
    return probe.nodes.length === 1 && probe.nodes[0].type !== "normal" ? { written, shape: probe.nodes[0].type } : null;
  } catch {
    return null;
  }
}

/** How this DSL writes each shape, from its name */
export const SHAPE_FORMS: Readonly<Record<string, (name: string) => string>> = {
  normal: (name) => name,
  decision: (name) => `<${name}>`,
  start: (name) => `(${name})`,
  end: (name) => `((${name}))`,
  datastore: (name) => `[(${name})]`,
  subprocess: (name) => `[[${name}]]`,
  document: (name) => `[/${name}/]`,
};
/**
 * Mermaid's shapes after a node's id (DD-083), longest opening first: "[x]"
 * a box, "{x}" and "{{x}}" a decision, "([x])" a start, "((x))" an end,
 * "[(x)]" a data store, "[[x]]" a subprocess, "[/x/]" a document. A single
 * round bracket is not among them: "f(x)" and "検品(全数)" are names.
 */
const MERMAID_SHAPES: readonly { readonly open: string; readonly close: string; readonly shape: NodeType }[] = [
  { open: "([", close: "])", shape: "start" },
  { open: "((", close: "))", shape: "end" },
  { open: "[(", close: ")]", shape: "datastore" },
  { open: "[[", close: "]]", shape: "subprocess" },
  { open: "[/", close: "/]", shape: "document" },
  { open: "{{", close: "}}", shape: "decision" },
  { open: "[", close: "]", shape: "normal" },
  { open: "{", close: "}", shape: "decision" },
];
/** A Mermaid node's id: ASCII, right before its opening bracket */
const MERMAID_ID = new RegExp(String.raw`^(${ALIAS})([[{(].*)$`);

/**
 * A shape of another notation in a step's name (DD-083): a whole name in
 * braces, a whole name in square brackets (also inside a start or an end,
 * as Mermaid's "([Start])" gives), or Mermaid's node with its id. Braces
 * are a list written on one line (DD-116) only where every part between
 * their commas is a step with the alias of a lane, "{ B: Pick, B: Pack }";
 * anything else in braces is a decision written as Mermaid writes it,
 * "{Paid, shipped?}" and "{1,000 yen or more?}" among them.
 *
 * @param label - The step's name
 * @param type - The step's shape
 * @param aliases - The lanes' aliases (without them, braces are never a list)
 * @returns What was found, and the name to write in its place (inside the shape for a start or an end), or null
 */
export function otherShape(label: string, type: string, aliases: ReadonlySet<string> = new Set()): { found: ShapeSaid; text: string } | null {
  const square = /^\[([^[\]]+)\]$/.exec(label);
  if (square && square[1].trim() !== "" && (type === "start" || type === "end")) {
    const name = square[1].trim();
    return { found: { form: "bracketed", shape: type as NodeType, written: SHAPE_FORMS[type](name) }, text: name };
  }
  if (type !== "normal") return null;
  if (square && square[1].trim() !== "") {
    const name = square[1].trim();
    return { found: { form: "square", name }, text: name };
  }
  const braces = /^\{\{([^{}]+)\}\}$|^\{([^{}]+)\}$/.exec(label);
  const members = braces ? (braces[1] ?? braces[2]).split(LIST_COMMA).map((m) => m.trim()).filter((m) => m !== "") : [];
  if (members.length > 1 && members.every((m) => aliases.has(STEP_LABEL.exec(m)?.[1] ?? ""))) return { found: { form: "list", members }, text: label };
  if (braces) {
    const name = (braces[1] ?? braces[2]).trim();
    if (name !== "") return { found: { form: "braces", name }, text: `<${name}>` };
  }
  const node = MERMAID_ID.exec(label);
  if (!node) return null;
  const [, id, rest] = node;
  for (const { open, close, shape } of MERMAID_SHAPES) {
    if (!rest.startsWith(open) || !rest.endsWith(close)) continue;
    const name = rest.slice(open.length, rest.length - close.length).trim();
    // Brackets of its own kind inside are something else: "a[0] and b[1]"
    if (name === "" || Array.from(open + close).some((c) => name.includes(c))) return null;
    const written = SHAPE_FORMS[shape](name);
    return { found: { form: "mermaid", id, shape, written }, text: written };
  }
  return null;
}

/**
 * Whether a name written in place of a step's name (inside its shape for a
 * start or an end) parses as one step and no longer holds a shape of another
 * notation: the condition of a fix for {@link otherShape}
 */
export function resolves(text: string, type: string): boolean {
  // One step alone on its line always parses
  const probe = parse(`X = x\nX: ${type === "normal" ? text : SHAPE_FORMS[type](text)}`);
  return shapeMeant(probe.nodes[0].label) === null && otherShape(probe.nodes[0].label, probe.nodes[0].type) === null;
}

/** The commas that JSON, YAML, and Mermaid put between the members of a list, in half and full width (DD-116) */
const LIST_COMMA = /[,，、]/;
/** A comma or a semicolon that ends a name by mistake, in half and full width (DD-116) */
const END_MARKS = ",，、;；";

/**
 * A comma or a semicolon at the end of a name, with the spaces before it
 * (DD-116). Read from the end of the name: a pattern for it began at every
 * space of the name, and took the square of a long run of them.
 *
 * @returns The mark, and where it or the spaces before it begin, or null
 */
export function markAtEnd(name: string): { mark: string; index: number } | null {
  const mark = name.slice(-1);
  if (mark === "" || !END_MARKS.includes(mark)) return null;
  let index = name.length - 1;
  while (index > 0 && /\s/.test(name[index - 1])) index--;
  return { mark, index };
}

/**
 * A comma or a semicolon at the end of a step's name (DD-116): a member of a
 * list written as JSON writes it, `B: Pick,`, or a step ended as a statement
 * of Mermaid, `B;`.
 *
 * @returns The mark, and the name without it, or null
 */
export function trailingMark(label: string): { mark: string; name: string } | null {
  const found = markAtEnd(label);
  // The end of a character reference, "&amp;", is no mark
  if (!found || (found.mark === ";" && /&#?\w+;$/.test(label))) return null;
  const name = label.slice(0, found.index);
  return name.trim() === "" ? null : { mark: found.mark, name };
}

/** Whether a name holds what was meant as syntax (the looks-like findings): its own fix comes first */
export function meantAsSyntax(label: string, type: string): boolean {
  return trailingMark(label) !== null || ARROW_IN_NAME.test(label) || LABEL_IN_PIPES.test(label) || WIDE_ALIAS.test(label) || shapeMeant(label) !== null || otherShape(label, type) !== null;
}

/**
 * The key under which names count as the same: Unicode compatibility
 * form (full-width and half-width letters, digits, and spaces become one),
 * runs of spaces as one, and no case.
 */
export function sameNameKey(label: string): string {
  return label.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
}

/**
 * Letters of one script that look like letters of another (DD-068): Cyrillic
 * and Greek capitals and a few small letters like Latin ones, the katakana
 * "he" like the hiragana, and kanji like katakana (入力 typed as 入カ)
 */
const LOOK_ALIKES: Readonly<Record<string, string>> = Object.fromEntries(
  [
    ["АВЕКМНОРСТХУІЈЅ", "ABEKMHOPCTXYIJS"],
    ["аеорсухіјѕ", "aeopcyxijs"],
    ["ΑΒΕΖΗΙΚΜΝΟΡΤΥΧο", "ABEZHIKMNOPTYXo"],
    ["ヘベペ", "へべぺ"],
    ["力口二八工夕卜", "カロニハエタト"],
  ].flatMap(([from, to]) => Array.from(from, (c, i) => [c, Array.from(to)[i]]))
);
/** Dashes that look like a hyphen; the long vowel mark too where it follows no kana (typed for "-" with the input method on) */
const DASH_LIKE = /[\u2010-\u2015\u2212]|(?<![\u3041-\u30ff])ー/g;

/**
 * The key under which names look the same (DD-068): as {@link sameNameKey},
 * and without invisible characters, with one kind of dash, and with
 * look-alike letters as one.
 */
export function lookAlikeKey(label: string): string {
  const plain = withoutUnseen(label.normalize("NFKC")).replace(DASH_LIKE, "-");
  return sameNameKey(Array.from(plain, (c) => LOOK_ALIKES[c] ?? c).join(""));
}

/**
 * A key without its blanks: 部品 揃い and 部品揃い, or Check order and
 * Checkorder, are one name to a reader (DD-047). A blank between two digits
 * stays, since it parts two numbers: "Lot 1 2" is not "Lot 12".
 *
 * @param key - A key of a name, whose blanks are single ones: {@link sameNameKey} or {@link lookAlikeKey}
 */
export function withoutBlanks(key: string): string {
  return key.replace(/ (?!\d)|(?<!\d) /g, "");
}

/** Names of at least this many characters count as one when they differ only in voicing marks */
const VOICING_MIN = 5;
/** Particles of one hiragana (as in wrap.ts): after a kanji they are no okurigana */
const PARTICLES = "はがをにへとでものやか";

/**
 * The key under which names are one name spelled two ways (DD-068):
 * - the long vowel mark at the end of a katakana word of four characters or
 *   more (サーバー and サーバ, as JIS Z 8301 leaves it out);
 * - okurigana, one or two hiragana after a kanji that are not a particle
 *   (受け付け, 受付け, and 受付);
 * - voicing marks in a name of five characters or more (バックアップ and
 *   パックアップ: the marks are easy to miss on a screen);
 * - a doubled letter (Shipping and Shiping).
 */
export function variantKey(label: string): string {
  const spelled = lookAlikeKey(label)
    // The long vowel mark that ends a katakana word of four characters or more
    // (looking three back from each mark: reading every run to its end took the square of its length, DD-073)
    .replace(/(?<=[ァ-ヺー]{3})ー(?![ァ-ヺー])/g, "")
    .replace(/(?<=[\u4e00-\u9fff々])[ぁ-ゖ]{1,2}(?![ぁ-ゖ])/g, (kana) => (kana.length === 1 && PARTICLES.includes(kana) ? kana : ""))
    .replace(/([a-z])\1+/g, "$1");
  // Short words differ in a voicing mark and are two words (パス and バス)
  if (Array.from(spelled).length < VOICING_MIN) return spelled;
  return spelled.normalize("NFD").replace(/[\u3099\u309A]/g, "").normalize("NFC");
}

/** Names of at least this many characters count as one when two neighbors changed places (not "form" and "from") */
const SWAP_MIN = 6;

/** Whether two names differ only in two neighbors that have changed places (Recieve and Receive). */
export function swapped(a: string, b: string): boolean {
  if (a.length !== b.length || a === b) return false;
  const [x, y] = [Array.from(a), Array.from(b)];
  if (x.length < SWAP_MIN) return false;
  const i = x.findIndex((c, k) => c !== y[k]);
  return i + 1 < x.length && x[i] === y[i + 1] && x[i + 1] === y[i] && x.slice(i + 2).join("") === y.slice(i + 2).join("");
}
