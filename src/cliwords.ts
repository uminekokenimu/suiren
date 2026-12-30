/**
 * The command line's own words (cli.ts) in English and in Japanese
 * (DD-106, DD-149).
 */

import type { Locale } from "./types.js";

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
  /** After the error of a Markdown file that the drawing command cannot read: the command that draws it */
  markdownHasItsCommand: "; diagrams in a Markdown file are drawn by suiren markdown",
  /** A file given to "suiren markdown" that is no Markdown file */
  notMarkdown: "not a Markdown file (.md, .markdown); a .swim file is drawn without a command, as in suiren flow.swim",
  /** An output that is the same file as an input of the run, which it would destroy */
  outputIsInput: (input: string) => `the same file as the input ${input}, which writing it would destroy; name another output`,
  /** A file where the option names a folder: --out with several inputs, or --dir */
  notFolder: (flag: string) => `a file, not a folder; ${flag} names the folder of the drawings`,
  cannotWrite: (reason: string) => `cannot be written: ${reason}`,
  /** An output that a link on disk leads out of the folder where it is named (DD-161): where it would really be written, and that folder */
  outsideFolder: (target: string, folder: string) => `a link on disk leads to ${target}, outside ${folder}; an output is written only inside the folder where it is named`,
  /** An output's place that holds a device, a pipe, or a socket (DD-161) */
  notRegularFile: "not a regular file (a device, a pipe, a socket); it is neither read nor replaced",
};

export type CliWording = typeof CLI_EN;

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
  markdownHasItsCommand: "。Markdown ファイルの中の図は suiren markdown で描きます",
  notMarkdown: "Markdown ファイル（.md、.markdown）ではありません。.swim ファイルはコマンドを付けずに描きます（例：suiren flow.swim）",
  outputIsInput: (input) => `入力 ${input} と同じファイルです。書くと入力が失われます。別の出力を指定してください`,
  notFolder: (flag) => `フォルダーではなくファイルです。${flag} には図を書くフォルダーを指定します`,
  cannotWrite: (reason) => `書き込めません：${reason}`,
  outsideFolder: (target, folder) => `ディスク上のリンクが ${folder} の外の ${target} に通じています。出力は、指定されたフォルダーの中にだけ書きます`,
  notRegularFile: "通常のファイルではありません（デバイス、パイプ、ソケット）。読み込みも置き換えもしません",
};

/** The command line's words for a language that `renderOptions` has checked */
export const cliWords = (locale: Locale | undefined): CliWording => (locale === "ja" ? CLI_JA : CLI_EN);
