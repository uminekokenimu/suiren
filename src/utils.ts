/**
 * The width of a text, estimated for each character by its script (DD-029, DD-067).
 */

import {
  ASCII_WIDTHS,
  CYRILLIC_START,
  CYRILLIC_WIDTHS,
  GREEK_START,
  GREEK_WIDTHS,
  LATIN1_START,
  LATIN1_WIDTHS,
  WIDE_ASCII_WIDTHS,
  WIDE_BOLD_ASCII_WIDTHS,
  WIDE_BOLD_CYRILLIC_WIDTHS,
  WIDE_BOLD_GREEK_WIDTHS,
  WIDE_BOLD_LATIN1_WIDTHS,
  WIDE_CYRILLIC_WIDTHS,
  WIDE_GREEK_WIDTHS,
  WIDE_LATIN1_WIDTHS,
} from "./glyphwidths.js";

/**
 * Checks if a character is full-width (CJK, etc.).
 * Uses Unicode East Asian Width detection.
 *
 * @param char - Single character to check
 * @returns true if the character is full-width
 */
export function isFullWidth(char: string): boolean {
  const code = char.codePointAt(0);
  if (code === undefined) return false;

  // East Asian Width: Full-width and Wide characters
  return (
    (code >= 0x1100 && code <= 0x115f) || // Hangul Jamo
    (code >= 0x2e80 && code <= 0x9fff) || // CJK Radicals through CJK Unified Ideographs
    (code >= 0xac00 && code <= 0xd7af) || // Hangul Syllables
    (code >= 0xf900 && code <= 0xfaff) || // CJK Compatibility Ideographs
    (code >= 0xfe10 && code <= 0xfe1f) || // Vertical Forms
    (code >= 0xfe30 && code <= 0xfe6f) || // CJK Compatibility Forms, Small Form Variants
    (code >= 0xff00 && code <= 0xff60) || // Fullwidth ASCII variants
    (code >= 0xffe0 && code <= 0xffe6) || // Fullwidth symbol variants
    (code >= 0x20000 && code <= 0x2ffff) // CJK Extension B and beyond
  );
}

/** Margin for proportional fonts that run wider than Helvetica */
const PROPORTIONAL_SAFETY = 1.1;
/** Margin for wide fonts that differ a little from Verdana and DejaVu Sans */
const WIDE_SAFETY = 1.05;
/** Width of other half-width characters in wide fonts */
const WIDE_OTHER_HALF_WIDTH_EM = 0.75;
/**
 * Bold Latin text is about 8% wider; this leaves a little room on top. CJK
 * characters keep their width in bold (DD-118)
 */
const BOLD_FACTOR = 1.1;
/** Width of other half-width characters (Thai, Arabic, Hebrew, Devanagari, ...) */
const OTHER_HALF_WIDTH_EM = 0.65;
/** Width of half-width characters in monospace fonts */
const MONOSPACE_HALF_WIDTH_EM = 0.6;
/** Half-width katakana: half an em in every Japanese font, and a margin */
const HALF_KANA_EM = 0.55;
/**
 * An emoji drawn in color: 1.25 em in Noto Color Emoji, about as much in
 * the emoji fonts of Apple and Microsoft, and a margin (DD-067)
 */
const EMOJI_EM = 1.35;
/**
 * Characters that take no room of their own (DD-067): marks that sit on the
 * letter before them (accents, the vowel signs of Thai and Devanagari, the
 * points of Arabic and Hebrew) and format characters (joiners, direction
 * marks, the soft hyphen)
 */
const NO_WIDTH = /[\p{Mn}\p{Me}\p{Cf}]/u;
/** Characters that fonts draw as a color emoji unless told otherwise */
const EMOJI = /\p{Emoji_Presentation}/u;

/**
 * Letters beyond Latin-1 that are no letter with a mark, and the ASCII
 * letters that are at least as wide: "đ" of Vietnamese and Croatian, "ł" of
 * Polish, "œ" of French, "ı" of Turkish
 */
const LETTER_LIKE: Readonly<Record<string, string>> = { Œ: "OE", œ: "oe", Ł: "L", ł: "l", Đ: "D", đ: "d", Ħ: "H", ħ: "h", ı: "i", Ŋ: "N", ŋ: "n", Ŧ: "T", ŧ: "t" };

/** Letters with per-character widths beyond ASCII: default, wide, and wide bold tables */
const LETTER_BLOCKS = [
  { start: LATIN1_START, widths: LATIN1_WIDTHS, wide: WIDE_LATIN1_WIDTHS, wideBold: WIDE_BOLD_LATIN1_WIDTHS },
  { start: GREEK_START, widths: GREEK_WIDTHS, wide: WIDE_GREEK_WIDTHS, wideBold: WIDE_BOLD_GREEK_WIDTHS },
  { start: CYRILLIC_START, widths: CYRILLIC_WIDTHS, wide: WIDE_CYRILLIC_WIDTHS, wideBold: WIDE_BOLD_CYRILLIC_WIDTHS },
] as const;

/**
 * Checks whether a character is drawn one em wide by Japanese fonts although
 * it is not a full-width character: East Asian "ambiguous" characters such
 * as arrows, circled numbers, "※", "○", and box drawing. Latin fonts draw
 * them narrower, so counting them wide is safe. Greek and Cyrillic letters
 * are ambiguous too, but the fonts of the default stack draw them as
 * letters, and so they are measured (DD-067).
 */
export function isWideSymbol(code: number): boolean {
  return (
    (code >= 0x2010 && code <= 0x2027 && code !== 0x2011) || // dashes, quotes, bullets, ellipsis
    (code >= 0x2030 && code <= 0x203e) || // per mille, primes, reference mark
    (code >= 0x2100 && code <= 0x2bff) || // letterlike symbols, arrows, math, shapes
    code === 0x00a7 || // section sign
    code === 0x00b0 || // degree sign
    code === 0x00d7 || // multiplication sign
    code === 0x00f7 // division sign
  );
}

/** Options for {@link getTextEm}. */
export interface TextMeasureOptions {
  /** Bold text (lane titles) */
  readonly bold?: boolean;
  /** Monospace font: every half-width character is 0.6 em */
  readonly monospace?: boolean;
  /** Wide humanist sans-serif font such as Verdana or DejaVu Sans (DD-046) */
  readonly wide?: boolean;
  /**
   * Multiplies the width of half-width characters (Latin letters, digits,
   * punctuation), for fonts wider or narrower than the chosen metrics
   * (DD-046; default 1). Full-width characters stay 1 em.
   */
  readonly scale?: number;
}

/**
 * The width of a text that is still being put together, in em. Its two parts
 * stay apart until {@link emOf} adds them, so that a text measured in pieces
 * is exactly as wide as the same text measured at once.
 */
export interface TextSum {
  /** Width that bold text multiplies */
  readonly em: number;
  /**
   * Width that takes no bold factor: letters measured in bold already, and
   * CJK characters, whose fonts keep one advance for every weight (DD-118)
   */
  readonly bolded: number;
}

/** The width of no text at all */
export const NO_TEXT: TextSum = { em: 0, bolded: 0 };

/**
 * The width in em of a text measured with {@link addText}.
 *
 * @param sum - What the pieces of the text add up to
 * @param options - The options they were measured with
 * @returns Width in em, as {@link getTextEm} gives it for the whole text
 */
export function emOf(sum: TextSum, options: TextMeasureOptions): number {
  return (options.bold ? sum.em * BOLD_FACTOR : sum.em) + sum.bolded;
}

/**
 * Estimates the width of text in em (multiply by the font size for pixels).
 *
 * Full-width characters (CJK) and Japanese-width symbols are 1 em, CJK in bold too (DD-118). ASCII,
 * Latin-1, Greek, and Cyrillic letters use per-character widths of
 * proportional sans-serif fonts with a safety margin, so "W" counts more
 * than "i" and "Ш" more than "г"; a letter with a mark from further on
 * (Latin Extended, Vietnamese) counts as the letter under it. Marks that
 * sit on another character and format characters take no room; an emoji
 * takes more than an em; other characters use an average (DD-067). In
 * monospace mode every half-width character is 0.6 em; in wide mode the
 * widths are those of Verdana-class fonts (DD-046). The estimate is meant
 * to be at least as wide as common fonts draw the text.
 *
 * @param text - Text to measure
 * @param options - Bold, monospace, wide, and width scale
 * @returns Width in em
 */
export function getTextEm(text: string, options: TextMeasureOptions = {}): number {
  return emOf(addText(NO_TEXT, text, options), options);
}

/**
 * Measures a text that follows another one, without measuring that one again.
 *
 * @param before - The sum of the text before it ({@link NO_TEXT} at the start)
 * @param text - Text to measure
 * @param options - The same for every piece of one text
 * @returns The sum of both
 */
export function addText(before: TextSum, text: string, options: TextMeasureOptions): TextSum {
  const wide = options.wide === true && options.monospace !== true;
  // Wide fonts have measured bold widths; the others are scaled up
  const boldTable = wide && options.bold === true;
  const scale = options.scale ?? 1;
  let { em, bolded } = before;
  /** Adds a letter's width in thousandths of an em from the default, wide, or wide bold table */
  const letter = (index: number, widths: readonly number[], wideWidths: readonly number[], wideBold: readonly number[]): void => {
    if (boldTable) bolded += (wideBold[index] / 1000) * WIDE_SAFETY * scale;
    else if (wide) em += (wideWidths[index] / 1000) * WIDE_SAFETY * scale;
    else em += (widths[index] / 1000) * PROPORTIONAL_SAFETY * scale;
  };
  for (const char of text) {
    const code = char.codePointAt(0)!;
    if (code >= 0x20 && code <= 0x7e) {
      if (options.monospace) em += MONOSPACE_HALF_WIDTH_EM * scale;
      else letter(code - 0x20, ASCII_WIDTHS, WIDE_ASCII_WIDTHS, WIDE_BOLD_ASCII_WIDTHS);
      continue;
    }
    if (code === 0xfe0f) {
      // Asks for the emoji form of the symbol before it
      em += EMOJI_EM - 1;
    } else if (NO_WIDTH.test(char) || (code >= 0x1f3fb && code <= 0x1f3ff)) {
      // On or in the character before it (the last range: skin tones of an emoji)
    } else if (code >= 0x1f1e6 && code <= 0x1f1ff) {
      // Two regional indicators make one flag
      em += EMOJI_EM / 2;
    } else if (EMOJI.test(char)) {
      em += EMOJI_EM;
    } else if (isFullWidth(char)) {
      // CJK fonts keep the advance of their characters in bold (DD-118)
      bolded += 1;
    } else if (isWideSymbol(code) || (code >= 0x1f000 && code <= 0x1faff)) {
      em += 1;
    } else if (code >= 0xff61 && code <= 0xff9f) {
      bolded += HALF_KANA_EM;
    } else if (options.monospace) {
      em += MONOSPACE_HALF_WIDTH_EM * scale;
    } else {
      const block = LETTER_BLOCKS.find((b) => code >= b.start && code < b.start + b.widths.length);
      if (block) {
        letter(code - block.start, block.widths, block.wide, block.wideBold);
        continue;
      }
      // A letter with a mark that has no table of its own is as wide as the letter
      const base = LETTER_LIKE[char] ?? char.normalize("NFD")[0];
      if (/^[A-Za-z]+$/.test(base)) for (const c of base) letter(c.charCodeAt(0) - 0x20, ASCII_WIDTHS, WIDE_ASCII_WIDTHS, WIDE_BOLD_ASCII_WIDTHS);
      else em += (wide ? WIDE_OTHER_HALF_WIDTH_EM : OTHER_HALF_WIDTH_EM) * scale;
    }
  }
  return { em, bolded };
}

/**
 * The width of the widest of some texts. They are gone through one by one: a
 * long text has more lines and words than a call can take as arguments.
 *
 * @param texts - Texts to measure
 * @param options - As for {@link getTextEm}
 * @returns Width in em; -Infinity where there is no text, as `Math.max` has it
 */
export function widestEm(texts: readonly string[], options: TextMeasureOptions): number {
  return texts.reduce((widest, text) => Math.max(widest, getTextEm(text, options)), -Infinity);
}
