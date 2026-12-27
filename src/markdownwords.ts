/**
 * The messages of the Markdown paths (markdown.ts) in English and in
 * Japanese (DD-106, DD-149).
 */

import type { Locale } from "./types.js";

/** Why a line that looks like a swimlane block is text to Markdown (DD-107) */
export type TextReason = "lazy" | "backtick" | "indent" | "html" | "number" | "definition";

/** Why the sync leaves an image region alone (DD-107): its lines stand in different list items or quotes, it holds more than an image link, or the lines after it need it */
export type RegionReason = "apart" | "holds" | "after";

/**
 * The messages of the Markdown paths in one language (DD-106): the problems
 * of a block, the heading of an error shown in a page, and the place of an
 * error, so that none is added in one language alone
 */
const EN = {
  text: (why: TextReason) =>
    `This swimlane block is text to Markdown, so it is not drawn: ${
      {
        lazy: "it goes on with the paragraph above it (a line without the marks of the quote or the list item it would be in)",
        backtick: "the words after a fence of backticks may hold no backtick",
        indent: "it goes on with the paragraph above it: a fence stands at most 3 spaces past the marks of its list item or quote",
        html: "it stands in an HTML block, which ends at a blank line; put a blank line before it",
        number: "a list item numbered other than 1 cannot interrupt the paragraph above it, so it goes on with that paragraph; put a blank line before it",
        definition: "readers differ on what the lines after a link reference definition above it are, and to some it stands inside other code or HTML; put a blank line after the definition",
      }[why]
    }`,
  unclosed: "This swimlane block has no closing fence, so an image link after it would be part of it; close it with the fence it opens with",
  /** A block left unread because a tab among its lines leaves its columns unsure (DD-107) */
  tabInIndent: "A tab in the indentation of this swimlane block's lines leaves its columns unsure, so it is not read; indent with spaces",
  /** A block left unread because of spaces before a mark of Markdown, on the line that is told (DD-107) */
  spacesBeforeMark: "A mark of Markdown stands behind 4 spaces or more on this line, which readers read differently, so the swimlane block here is not read; put 3 spaces at most before the mark (in a list item, count from the item's text)",
  /** Two blocks of one name, which would be written to one image (DD-107) */
  twice: (name: string, line: number) => `The swimlane block on line ${line} has the name '${name}' too, and both would be written to one image; give one of them another name`,
  /** Two blocks whose names differ only in case: one image where a file system ignores it */
  twiceCase: (other: string, line: number) => `The swimlane block on line ${line} has the name '${other}', which differs from this block's only in the case of its letters, and both would be written to one image where a file system ignores case; give one of them another name`,
  /** An image region that is left alone (DD-107, item 23): why, and its first and last line (1-indexed) */
  region: (why: RegionReason, from: number, to: number) =>
    `The image link of this swimlane block is left as it is, and no image is written: ${
      {
        apart: `the begin marker, the link, and the end marker (lines ${from} to ${to}) stand in different list items or quotes, and writing them anew would change how the lines after them are read; put the three lines together, in one list item or quote or at the top, or delete all three`,
        holds: `something other than one image link stands between its begin marker and its end marker (lines ${from} to ${to}), and writing them anew would delete it; move it out from between them, or delete the two markers`,
        after: `writing its three lines (${from} to ${to}) anew would change how the lines after them are read; put a blank line after the end marker, or delete the three lines`,
      }[why]
    }`,
  /** A block whose new image link would change how the line after it is read */
  beside: "This swimlane block gets no image link, and no image is written: the link would change how the lines after the block are read; put a blank line after the block",
  /** The heading of an error shown in a page or told by a plugin */
  heading: "Swimlane diagram error",
  /** Where an error is, after the heading in a page, up to its message */
  where: (line: number, column: number | undefined) => ` (line ${line}${column ? `, column ${column}` : ""}): `,
  /** Between the heading and the message of an error told by a plugin */
  then: ": ",
};

export type MarkdownWording = typeof EN;

const JA: MarkdownWording = {
  text: (why) =>
    `このスイムレーンのブロックは Markdown では文として読まれるため、描かれません。${
      {
        lazy: "上の段落の続きとして読まれます（入るはずの引用やリスト項目の記号がない行です）",
        backtick: "バッククォートのフェンスの後に続く語には、バッククォートを含められません",
        indent: "上の段落の続きとして読まれます。フェンスは、リスト項目や引用の記号から 3 文字以内の空白の後に置きます",
        html: "HTML ブロックの中にあります。HTML ブロックは空行で終わるので、前に空行を入れてください",
        number: "1 以外の番号で始まるリスト項目は段落を中断できないため、上の段落の続きとして読まれます。前に空行を入れてください",
        definition: "上にあるリンク参照定義の後の行は読み手によって解釈が異なり、別のコードや HTML の中にあるものとして読まれることがあります。定義の後に空行を入れてください",
      }[why]
    }`,
  unclosed: "このスイムレーンのブロックには閉じるフェンスがないため、後ろに置く画像リンクもブロックの一部になります。開いたときと同じフェンスで閉じてください",
  tabInIndent: "このスイムレーンのブロックは、行の字下げにタブがあって列が定まらないため、読み込みません。字下げには空白を使ってください",
  spacesBeforeMark: "この行では Markdown の記号の前に 4 文字以上の空白があり、読み手によって解釈が異なるため、スイムレーンのブロックは読み込みません。記号の前の空白は 3 文字以内にしてください（リスト項目の中では、項目の本文の位置から数えます）",
  twice: (name, line) => `${line} 行目のスイムレーンのブロックにも名前「${name}」があり、両方が同じ画像に書き出されます。どちらかの名前を変えてください`,
  twiceCase: (other, line) => `${line} 行目のスイムレーンのブロックの名前「${other}」は、このブロックの名前と大文字・小文字が違うだけです。大文字と小文字を区別しないファイルシステムでは、両方が同じ画像に書き出されます。どちらかの名前を変えてください`,
  region: (why, from, to) =>
    `このスイムレーンのブロックの画像リンクはそのまま残し、画像も書き出しません。${
      {
        apart: `開始の印、リンク、終了の印（${from}～${to} 行目）が別々のリスト項目や引用の中にあり、書き直すと後の行の読まれ方が変わります。3 行を同じリスト項目や引用の中（または外）にまとめるか、3 行とも削除してください`,
        holds: `開始の印と終了の印の間（${from}～${to} 行目）に画像リンク 1 つのほかにも内容があり、書き直すと消えてしまいます。その内容を印の外に移すか、2 つの印を削除してください`,
        after: `3 行（${from}～${to} 行目）を書き直すと、後の行の読まれ方が変わります。終了の印の後に空行を入れるか、3 行とも削除してください`,
      }[why]
    }`,
  beside: "このスイムレーンのブロックには画像リンクを付けず、画像も書き出しません。リンクを入れると後の行の読まれ方が変わります。ブロックの後に空行を入れてください",
  heading: "スイムレーン図のエラー",
  where: (line, column) => `（${line} 行${column ? ` ${column} 列` : ""}）：`,
  then: "：",
};

/**
 * The messages for a language. Not by `inLanguage` of `options.ts`, whose
 * error shows the value it was given in quotes.
 *
 * @throws RangeError for a language other than "en" and "ja"
 */
export function markdownWording(locale: Locale = "en"): MarkdownWording {
  if (locale === "en") return EN;
  if (locale === "ja") return JA;
  throw new RangeError(`Option 'locale' must be "en" or "ja", got ${String(locale)}`);
}
