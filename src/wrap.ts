/**
 * Line breaking of names (DD-034, DD-064): Latin text between words,
 * Japanese text between phrases and between words, which are found from the
 * classes of the characters, without a dictionary.
 */

import { NO_TEXT, addText, emOf, getTextEm, isFullWidth, isWideSymbol, widestEm } from "./utils.js";
import type { TextMeasureOptions, TextSum } from "./utils.js";

/**
 * Characters that must not start a line in Japanese text (kinsoku): closing
 * brackets and quotes, punctuation, small kana, and the long vowel mark, also
 * in half width (DD-119).
 */
const NO_LINE_START = new Set(
  "、。，．,.）〕］｝〉》」』】)]}”’〟！？!?：；:;ーぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ々〜…‥・ｰｧｨｩｪｫｬｭｮｯﾞﾟ｡､｣･"
);
/** Characters that must not end a line: opening brackets and quotes (DD-119). */
const NO_LINE_END = new Set("（〔［｛〈《「『【([{“‘〝｢");

/** The ideographic space (U+3000) */
const WIDE_SPACE = 0x3000;

/*
 * How good the place between two pieces is for a line break (DD-064),
 * from the classes of the characters on both sides.
 */
/** Inside a word: in a run of katakana, or of letters without a space */
const NEVER = -1;
/** Before hiragana: a particle or the ending of a word would start the line */
const LAST = 0;
/** Elsewhere inside a word: only kinsoku allows a break here */
const WORST = 1;
/** Inside a run of kanji, after an even number of them (most kanji words have two) */
const POOR = 2;
/** Between words: where the script changes */
const GOOD = 3;
/** Between phrases: after a particle, punctuation, or a space */
const BEST = 4;

/**
 * Particles of one hiragana. Between two kanji such a character ends a
 * phrase (部品の検査); any other single hiragana there belongs to a word
 * (受け付け, 取り消し, 差し戻し).
 */
const PARTICLES = new Set("はがをにへとでものやか");
/** Honorific prefixes: before a kanji they begin a word (お知らせ, ご確認) */
const HONORIFICS = new Set("おご");

/** Closing brackets: what follows one may be the particle of what they enclose */
const CLOSING_BRACKETS = new Set("）〕］｝〉》」』】)]}”’〟｣");

/**
 * Classes of characters that decide where Japanese text may break ("stop"
 * is punctuation that ends a phrase).
 */
type Script = "space" | "open" | "close" | "stop" | "hiragana" | "katakana" | "kanji" | "digit" | "letter" | "other";

/**
 * The class of a character for line breaking.
 */
function scriptOf(char: string): Script {
  const code = char.codePointAt(0)!;
  if (char === " " || code === WIDE_SPACE) return "space";
  if (NO_LINE_END.has(char)) return "open";
  if (code >= 0x3041 && code <= 0x309f) return "hiragana";
  // The small "ke" and "ka" count things (3ヶ月), as a kanji does
  if (code === 0x30f5 || code === 0x30f6) return "kanji";
  if ((code >= 0x30a1 && code <= 0x30fa) || (code >= 0x30fc && code <= 0x30ff) || (code >= 0x31f0 && code <= 0x31ff) || (code >= 0xff66 && code <= 0xff9f)) return "katakana";
  if ((code >= 0x4e00 && code <= 0x9fff) || (code >= 0x3400 && code <= 0x4dbf) || (code >= 0xf900 && code <= 0xfaff) || (code >= 0x20000 && code <= 0x2fa1f) || (code >= 0x3005 && code <= 0x3007)) return "kanji";
  if (CLOSING_BRACKETS.has(char)) return "close";
  if (NO_LINE_START.has(char)) return "stop";
  if ((code >= 0x30 && code <= 0x39) || (code >= 0xff10 && code <= 0xff19)) return "digit";
  if ((code >= 0x21 && code <= 0x7e) || (code >= 0xa1 && code <= 0x24f) || (code >= 0x0370 && code <= 0x04ff) || (code >= 0xff21 && code <= 0xff3a) || (code >= 0xff41 && code <= 0xff5a)) return "letter";
  return "other";
}

/** A Latin letter or digit, also Greek and Cyrillic, in half width */
function isLatin(char: string | undefined): boolean {
  if (char === undefined) return false;
  const code = char.codePointAt(0)!;
  return /[0-9A-Za-z]/.test(char) || (code >= 0xc0 && code <= 0x24f && code !== 0xd7 && code !== 0xf7) || (code >= 0x0370 && code <= 0x04ff);
}

/** Half-width katakana and their punctuation (U+FF61 to U+FF9F) */
function isHalfWidthKana(code: number): boolean {
  return code >= 0xff61 && code <= 0xff9f;
}

/**
 * Whether the curly quote at `i` is an apostrophe, part of a Latin word
 * (DD-119): "’" after a Latin letter or digit (don’t, customer’s,
 * customers’) or between a space or the start and one (’80s), and "‘"
 * before a Latin letter or digit after a space or the start (‘90s). Word
 * processors type these for the apostrophe; next to Japanese they are quotes.
 */
function apostrophe(chars: readonly string[], i: number): boolean {
  const before = chars[i - 1];
  const after = chars[i + 1];
  const edge = before === undefined || before === " ";
  if (chars[i] === "’") return isLatin(before) || (edge && isLatin(after));
  if (chars[i] === "‘") return edge && isLatin(after);
  return false;
}

/**
 * Splits text into pieces that are never broken inside: Latin words (with
 * any following spaces) and single full-width characters. A line may break
 * between two pieces, except where kinsoku rules forbid it.
 */
function wrapPieces(text: string): string[] {
  const pieces: string[] = [];
  let word = "";
  const chars = Array.from(text);
  for (let i = 0; i < chars.length; i++) {
    const char = chars[i];
    const code = char.codePointAt(0)!;
    // Greek and Cyrillic are measured wide but wrap between words like Latin
    const letter = code >= 0x0370 && code <= 0x04ff;
    // Half-width kana break like full-width text, kinsoku included (DD-119)
    const wide = (isFullWidth(char) || (isWideSymbol(code) && !letter) || isHalfWidthKana(code)) && !apostrophe(chars, i);
    if (char === " ") {
      word += char;
      pieces.push(word);
      word = "";
    } else if (wide) {
      if (word !== "") pieces.push(word);
      word = "";
      pieces.push(char);
    } else {
      // A space has already closed the previous word
      word += char;
    }
  }
  if (word !== "") pieces.push(word);
  // Kinsoku: glue forbidden line starts to the previous piece and forbidden
  // line ends to the next one
  const glued: string[] = [];
  for (const piece of pieces) {
    const last = glued.length - 1;
    // An apostrophe that begins a word (’80s) is no closing quote
    const elision = piece[0] === "’" && isLatin(Array.from(piece)[1]);
    if (last >= 0 && ((NO_LINE_START.has(piece[0]) && !elision) || NO_LINE_END.has(glued[last][glued[last].length - 1]))) {
      glued[last] += piece;
    } else {
      glued.push(piece);
    }
  }
  return glued;
}

/**
 * Rates every place between two pieces as a place for a line break
 * (DD-064). Japanese is written without spaces; where its words and phrases
 * end shows in the classes of the characters: a phrase ends with its
 * particle or with the hiragana ending of a verb, so the best place is after
 * hiragana and before anything else; a word ends where kanji meet katakana
 * or Latin letters; inside a run of kanji most words have two characters.
 *
 * @param pieces - Pieces from {@link wrapPieces}
 * @returns For each piece the quality of a break before it (the first entry is unused)
 */
function breakQualities(pieces: readonly string[]): number[] {
  const chars = pieces.map((p) => Array.from(p.trimEnd()));
  const first = chars.map((c) => (c.length > 0 ? scriptOf(c[0]) : "space"));
  const last = pieces.map((p, i) => (p !== p.trimEnd() || chars[i].length === 0 ? "space" : scriptOf(chars[i][chars[i].length - 1])));
  // Kanji in a row up to the end of each piece, and from the start of each piece on
  const kanjiBefore: number[] = [];
  const kanjiAfter: number[] = new Array<number>(pieces.length).fill(0);
  const count = (list: readonly string[]): number => {
    let n = 0;
    while (n < list.length && scriptOf(list[n]) === "kanji") n++;
    return n;
  };
  chars.forEach((c, i) => {
    const trailing = count([...c].reverse());
    kanjiBefore.push(trailing + (trailing === c.length && last[i] === "kanji" && i > 0 ? kanjiBefore[i - 1] : 0));
  });
  for (let i = pieces.length - 1; i >= 0; i--) {
    const leading = count(chars[i]);
    kanjiAfter[i] = leading + (leading === chars[i].length && last[i] === "kanji" && i + 1 < pieces.length ? kanjiAfter[i + 1] : 0);
  }
  /** One hiragana that is an honorific prefix of the kanji word after it */
  const honorific = (i: number): boolean => chars[i].length === 1 && HONORIFICS.has(chars[i][0]) && last[i] !== "space" && first[i + 1] === "kanji";
  // The okurigana inside a compound: one hiragana between two kanji that is
  // no particle. In a chain the second one ends the word: in 差し戻し理由
  // the first し is inside the word, and after the second a new word begins
  const inside: boolean[] = new Array<boolean>(pieces.length).fill(false);
  for (let i = 2; i < pieces.length; i++) {
    const single = chars[i - 1].length === 1 && first[i - 1] === "hiragana" && last[i - 1] === "hiragana" && last[i - 2] === "kanji" && first[i] === "kanji";
    inside[i] = single && !PARTICLES.has(chars[i - 1][0]) && !inside[i - 2];
  }
  /** A piece that ends with a full stop after a letter, as an abbreviation does (No., Ｎｏ．) */
  const abbreviation = (i: number): boolean => {
    const c = chars[i];
    const n = c.length;
    if (n >= 2) return (c[n - 1] === "." || c[n - 1] === "．") && scriptOf(c[n - 2]) === "letter";
    return false;
  };
  /** The character after the first one of a piece (a space at the end of the text) */
  const after = (i: number): string => {
    if (chars[i].length > 1) return chars[i][1];
    // A piece of spaces alone (after a full-width character) has no character of its own
    return last[i] === "space" || i + 1 >= pieces.length || chars[i + 1].length === 0 ? " " : chars[i + 1][0];
  };
  return pieces.map((_, i) => {
    if (i === 0) return NEVER;
    const [a, b] = [last[i - 1], first[i]];
    // "No." and "Ｎｏ．" stay with the number after them (DD-119)
    if (a === "stop" && b === "digit" && abbreviation(i - 1)) return WORST;
    if (a === "space" || a === "stop" || b === "open") return BEST;
    // No line starts with a space; the rest is kinsoku, and glued already
    if (a === "open" || b === "space" || b === "close" || b === "stop") return NEVER;
    // A particle stays with its phrase, also after a closing bracket
    if (b === "hiragana") return honorific(i) ? BEST : LAST;
    if (a === "close") return BEST;
    if (a === "hiragana") {
      if (b !== "kanji") return BEST;
      if (honorific(i - 1) || inside[i]) return WORST;
      if (kanjiAfter[i] !== 1) return BEST;
      // One kanji with nothing of its own after it is a suffix or a short
      // noun, and stays with what it follows (見直し案, 確認の上). So does
      // one that only a particle follows, after the ending of a word
      // (申し込み書を, 立ち上げ時の); after a particle or a て it is a noun
      // of its own (部品の数を, まとめて箱に)
      const next = after(i);
      const script = scriptOf(next);
      if (script === "space" || script === "close" || script === "stop" || script === "open") return WORST;
      const ending = chars[i - 1][chars[i - 1].length - 1];
      return PARTICLES.has(next) && !PARTICLES.has(ending) && ending !== "て" ? WORST : BEST;
    }
    // A number stays with what it counts and with what it numbers (3日,
    // 第2倉庫); after a word of two kanji or more it may begin a line as a
    // run of kanji may divide (請求金額|1,234,567円を, DD-119)
    if (b === "digit" && a === "kanji" && kanjiBefore[i - 1] >= 2) return POOR;
    if (a === "digit" || b === "digit") return WORST;
    if (a === b) {
      if (a === "kanji") return kanjiBefore[i - 1] % 2 === 0 && kanjiAfter[i] >= 2 ? POOR : WORST;
      return a === "other" ? GOOD : NEVER;
    }
    // One kanji beside another script is a prefix or a suffix (新システム, データ量)
    if (a === "kanji") return kanjiBefore[i - 1] >= 2 ? GOOD : WORST;
    if (b === "kanji") return kanjiAfter[i] >= 2 ? GOOD : WORST;
    return GOOD;
  });
}

/** A word up to this many line widths long is not broken where its box can grow (DD-034) */
const WHOLE_WORD_RATIO = 2;

/**
 * Fills lines greedily with pieces up to a width in em. A piece wider than
 * `wordEm` is split by characters; a narrower one keeps a line of its own. The width of the line is carried along, never measured
 * again from its start: a name may have thousands of pieces on one line, as
 * one with that many spaces has.
 */
function fillLines(pieces: readonly string[], maxEm: number, wordEm: number, options: TextMeasureOptions): string[] {
  const lines: string[] = [];
  let line = "";
  /** The width of the line with the spaces at its end, and without them */
  let whole = NO_TEXT;
  let solid = NO_TEXT;
  /** Adds a text to the line; `upTo` is the width of the line with it, without the spaces at its end */
  const add = (text: string, trimmed: string, upTo: TextSum): void => {
    line += text;
    whole = addText(trimmed === "" ? whole : upTo, text.slice(trimmed.length), options);
    solid = upTo;
  };
  const push = (): void => {
    if (line.trim() !== "") lines.push(line.trimEnd());
    line = "";
    whole = solid = NO_TEXT;
  };
  for (const next of pieces) {
    // No line starts with a space: one at a break is dropped, as at a line's end
    const piece = line === "" ? next.replace(/^[ \u3000]+/, "") : next;
    if (piece === "") continue;
    const trimmed = piece.trimEnd();
    // Spaces alone make the line no wider
    const longer = trimmed === "" ? solid : addText(whole, trimmed, options);
    if (emOf(longer, options) <= maxEm) {
      add(piece, trimmed, longer);
      continue;
    }
    push();
    const rest = piece.replace(/^[ \u3000]+/, "");
    if (rest === "") continue;
    // A word somewhat wider than a line keeps its own line whole where the box
    // grows to fit it: that reads better than a word cut in two
    const word = rest.trimEnd();
    const alone = addText(NO_TEXT, word, options);
    if (emOf(alone, options) <= wordEm) {
      add(rest, word, alone);
      continue;
    }
    // Far too long for any line (a URL, say): break it by characters, at the
    // last place in the line that kinsoku allows; where it allows none,
    // kinsoku yields and the line breaks where it is full (DD-119)
    const chars: string[] = [];
    let width = NO_TEXT;
    for (const char of rest) {
      if (chars.length > 0 && emOf(addText(width, char, options), options) > maxEm) {
        let at = chars.length;
        const allowed = (k: number): boolean => !NO_LINE_START.has(k < chars.length ? chars[k] : char) && !NO_LINE_END.has(chars[k - 1]);
        while (at > 0 && !allowed(at)) at--;
        if (at === 0) at = chars.length;
        line = chars.slice(0, at).join("");
        push();
        chars.splice(0, at);
        // The space at the break goes with it
        while (chars.length > 0 && (chars[0] === " " || chars[0] === "\u3000")) chars.shift();
        width = addText(NO_TEXT, chars.join(""), options);
      }
      if (chars.length === 0 && (char === " " || char === "\u3000")) continue;
      chars.push(char);
      width = addText(width, char, options);
    }
    const end = chars.join("");
    const shown = end.trimEnd();
    add(end, shown, addText(NO_TEXT, shown, options));
  }
  push();
  return lines;
}

/** How many times balancing halves the range of widths that it tries */
const BALANCE_STEPS = 12;

/**
 * How far a width added up in another order can be off, for each character
 * and each em of the text: some times the 2^-53 that one addition is off by
 */
const ROUNDING_PER_CHARACTER = 1e-15;

/** Nearer to the limit than this, in em, no sum decides whether a line fits */
const LEAST_SLACK = 1e-6;

/** The pieces of a text, measured once for lines of any width. */
interface Measured {
  /** The width of the widest piece, without the spaces at its end */
  readonly widest: number;
  /** The first piece of each line at a width that every piece fits, as {@link fillLines} breaks the lines */
  readonly startsAt: (maxEm: number) => number[];
}

/**
 * Measures each piece once, so that the lines can be filled at many widths
 * without measuring the text again for each (balancing tries
 * {@link BALANCE_STEPS} widths and the full one).
 *
 * The lines are those of {@link fillLines}. Where every piece fits a line,
 * and none begins with a space or is spaces alone, fillLines drops nothing
 * and cuts nothing: a line ends before the first piece that would make it
 * wider than the limit, the spaces at its end not counted. That is all that
 * is done here, and a caller asks only at such widths.
 *
 * The width of a line is told from sums that run from the start of the text.
 * A difference of two such sums can differ in its last digits from the width
 * that fillLines adds up from the start of the line. So where it comes
 * nearer to the limit than rounding could be off, the line is measured as
 * fillLines measures it, and that decides; farther from the limit the two
 * cannot disagree. A line that some pieces fill exactly is decided so.
 *
 * Nothing outlives the call: the sums are of these pieces and these options.
 *
 * @returns null where a piece begins with a space or is spaces alone: those fillLines drops at the start of a line
 */
function measuredOnce(pieces: readonly string[], options: TextMeasureOptions): Measured | null {
  const n = pieces.length;
  /** The width of the text before each piece, with the spaces between; and of each piece without the spaces at its end */
  const [before, solid] = [new Float64Array(n + 1), new Float64Array(n)];
  const trimmed: string[] = [];
  let widest = -Infinity;
  let characters = 0;
  for (let i = 0; i < n; i++) {
    const text = pieces[i].trimEnd();
    if (text === "" || /^[ \u3000]/.test(text)) return null;
    trimmed.push(text);
    const sum = addText(NO_TEXT, text, options);
    solid[i] = emOf(sum, options);
    before[i + 1] = before[i] + (text.length === pieces[i].length ? solid[i] : emOf(addText(sum, pieces[i].slice(text.length), options), options));
    widest = Math.max(widest, solid[i]);
    characters += pieces[i].length;
  }
  const slack = Math.max(LEAST_SLACK, (before[n] + 1) * characters * ROUNDING_PER_CHARACTER);
  /** Whether the pieces from `first` up to and with `last` fit one line */
  const fits = (first: number, last: number, maxEm: number): boolean => {
    const about = before[last] - before[first] + solid[last];
    if (Math.abs(about - maxEm) > slack) return about < maxEm;
    let whole = NO_TEXT;
    for (let i = first; i < last; i++) whole = addText(addText(whole, trimmed[i], options), pieces[i].slice(trimmed[i].length), options);
    return emOf(addText(whole, trimmed[last], options), options) <= maxEm;
  };
  const startsAt = (maxEm: number): number[] => {
    const starts: number[] = [];
    let from = 0;
    while (from < n) {
      starts.push(from);
      let next = from + 1;
      while (next < n && fits(from, next, maxEm)) next++;
      from = next;
    }
    return starts;
  };
  return { widest, startsAt };
}

/**
 * The lines at the narrowest width, of those tried, that takes no more lines
 * than the full width does.
 *
 * @param fill - The lines at a width
 * @param least - The width below which none is tried; asked for only where the text has two lines or more
 * @param maxEm - The full width
 */
function narrowest<L extends readonly unknown[]>(fill: (em: number) => L, least: () => number, maxEm: number): L {
  const greedy = fill(maxEm);
  if (greedy.length <= 1) return greedy;
  let lo = least();
  let hi = maxEm;
  let best = greedy;
  for (let step = 0; step < BALANCE_STEPS; step++) {
    const mid = (lo + hi) / 2;
    const lines = fill(Math.max(mid, lo));
    if (lines.length <= greedy.length) {
      best = lines;
      hi = mid;
    } else {
      lo = mid;
    }
  }
  return best;
}

/**
 * Fills lines with pieces and makes them as even as possible: the width is
 * narrowed as long as the number of lines stays the same. `wordEm` is the
 * width up to which words stay whole; without it, it goes with the lines.
 */
function balancedLines(pieces: readonly string[], maxEm: number, wordEm: number | undefined, options: TextMeasureOptions): string[] {
  // No width below the widest word that fits is tried: balancing must not break words. So where
  // every word fits the full width, it fits each width tried, and the pieces are measured once
  const once = measuredOnce(pieces, options);
  if (once !== null && once.widest <= maxEm) {
    const starts = narrowest(once.startsAt, () => once.widest, maxEm);
    return starts.map((from, k) => pieces.slice(from, starts[k + 1]).join("").trimEnd());
  }
  const filled = (em: number): string[] => fillLines(pieces, em, wordEm ?? em * WHOLE_WORD_RATIO, options);
  const least = (): number => {
    const widest = widestEm(pieces.map((p) => p.trimEnd()), options);
    return widest <= maxEm ? widest : 0;
  };
  return narrowest(filled, least, maxEm);
}

/**
 * Wraps text into lines no wider than `maxEm` (DD-034). Latin text breaks
 * between words. Japanese text breaks between phrases where that takes no
 * more lines than breaking between words does, else between words (DD-064).
 * A word wider than a line keeps a line of its own, and the box grows; only
 * a run of kanji wider than a line is cut, after an even number of them,
 * and anything wider than two lines, or than `wordEm` where that is given, wherever the basic line-breaking rules
 * allow (no line starts with "、", "。", "）", "ー", small kana, and so on,
 * and none ends with an opening bracket). Lines are balanced: the text
 * takes the fewest lines its words allow, made as even as possible, so a
 * label does not end with a lone word.
 *
 * @param text - Text to wrap
 * @param maxEm - Maximum line width in em
 * @param options - Measuring options, as for {@link getTextEm}
 * @param wordEm - Width in em up to which a word stays whole, for a box that does not grow with its words (DD-155); twice `maxEm` when left out
 * @returns Lines (one line when the text fits)
 */
export function wrapText(text: string, maxEm: number, options: TextMeasureOptions = {}, wordEm?: number): string[] {
  if (!(maxEm > 0) || getTextEm(text, options) <= maxEm) return [text];
  const pieces = wrapPieces(text);
  const qualities = breakQualities(pieces);
  // Text with spaces between all its words has nothing to weigh
  if (qualities.every((q, i) => i === 0 || q === BEST)) return balancedLines(pieces, maxEm, wordEm, options);
  const wholeEm = wordEm ?? maxEm * WHOLE_WORD_RATIO;
  /**
   * The pieces from..to joined wherever a break is worse than the level,
   * added to `out`.
   * A phrase wider than a line is split into its words, a word into the
   * pairs of a run of kanji. What is left then is a word: it keeps a line of
   * its own up to `wholeEm`, like a Latin word (DD-034), and is cut
   * only beyond that, before hiragana last of all.
   */
  const joined = (from: number, to: number, level: number, out: string[] = []): string[] => {
    let start = from;
    for (let i = from + 1; i <= to; i++) {
      if (i < to && qualities[i] < level) continue;
      const part = pieces.slice(start, i).join("");
      const width = getTextEm(part.trimEnd(), options);
      const lower = level - 1;
      const splits = i - start > 1 && width > maxEm && (lower >= POOR || (lower >= NEVER && width > wholeEm));
      if (splits) joined(start, i, lower, out);
      else out.push(part);
      start = i;
    }
    return out;
  };
  // Words stay whole, as Latin words do: the fewest lines are those the
  // words need, and phrases stay whole too where that takes no more
  const words = joined(0, pieces.length, GOOD);
  const fewest = fillLines(words, maxEm, wholeEm, options).length;
  const phrases = balancedLines(joined(0, pieces.length, BEST), maxEm, wordEm, options);
  return phrases.length <= fewest ? phrases : balancedLines(words, maxEm, wordEm, options);
}
