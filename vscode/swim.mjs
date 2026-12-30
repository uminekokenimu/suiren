// The parts of the VS Code extension that do not need VS Code (DD-053): the
// preview page of a .swim file, its problems (parse errors and the check's
// findings, also for ```swimlane blocks in Markdown), its outline, and where
// a step is written, by its name or its id (DD-130); and what helps while writing (DD-070): completion of
// lanes and step names, renaming a step or a lane everywhere, quick fixes
// for the check's findings, the files to save, and the queue that draws
// previews on another thread; and the page of the difference from the last
// commit (DD-100). extension.cjs turns the results into VS Code objects;
// the tests call these functions directly.

import {
  DARK_COLORS,
  DEFAULT_COLORS,
  SwimlaneProcessingError,
  applyEdits,
  checkDiagram,
  checkFixes,
  diffDiagrams,
  diffText,
  findSwimlaneBlocks,
  layout,
  locate,
  parse,
  renderDiff,
  renderLayout,
  scrollableHtml,
} from "./dist/index.js";
import { stepPlaces } from "./dist/anchors.js";

/** VS Code's ColorThemeKind values that are dark: Dark (2) and HighContrast (3) */
const DARK_KINDS = new Set([2, 3]);

/**
 * Light or dark diagrams for the editor's color theme. The theme of a
 * webview's `prefers-color-scheme` follows the operating system, not VS
 * Code's color theme (window.systemColorTheme "default"), so "auto" is
 * resolved here.
 *
 * @param {string} setting - "auto", "light", or "dark"
 * @param {number} kind - vscode.window.activeColorTheme.kind
 * @returns {"light" | "dark"}
 */
export function themeFor(setting, kind) {
  if (setting === "light" || setting === "dark") return setting;
  return DARK_KINDS.has(kind) ? "dark" : "light";
}

/**
 * Renders a diagram for the preview: a scroll box with sticky lane names, or
 * the error with its position.
 *
 * @param {import("../dist/index.js").RenderOptions} options - Layout and render options; `locale` also of the error (DD-106)
 * @param {object} options - Layout and render options
 * @returns {{ html: string, title: string } | { error: { message: string, line: number, column: number } }}
 */
export function renderDiagram(source, options = {}) {
  try {
    // A parse error in the language of the generated text (DD-106)
    const result = layout(parse(source, { locale: options.locale }), options);
    // The title line names the diagram, else its first comment line (DD-081)
    return { html: scrollableHtml(result, { idPrefix: "suiren-preview", ...options }), title: result.title?.text ?? firstComment(source) };
  } catch (e) {
    if (!(e instanceof SwimlaneProcessingError)) throw e;
    return { error: { message: e.message, line: e.line ?? 1, column: e.column ?? 1 } };
  }
}

/** The first comment line of a diagram, its title (as in Markdown, DD-032) */
function firstComment(source) {
  for (const line of source.split(/\r?\n/)) {
    const t = line.trim();
    if (t === "" || /^swimlane(\s|$)/i.test(t)) continue;
    return t.startsWith("#") ? t.replace(/^#+\s*/, "") : "";
  }
  return "";
}

const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/**
 * The preview's page. Its content security policy allows only the
 * extension's script (with a nonce) and inline styles, as VS Code's own
 * previews do. The page comes without a diagram: the drawing arrives as a
 * message once it is made, off the extension host's thread (DD-070), and
 * later edits replace it in place.
 *
 * @param {object} page
 * @param {string} page.cspSource - webview.cspSource
 * @param {string} page.nonce - A fresh random nonce
 * @param {string} page.scriptUri - URI of dist/webview.js for the webview
 * @param {string} page.uri - The document's URI, kept so the preview can be restored
 * @param {string} [page.lang] - Language of the page ("en" or "ja")
 * @param {{ fromEditor: boolean, toEditor: boolean, mark: boolean }} [page.sync] - Which ways the preview follows
 * @returns {string} HTML
 */
export function previewPage({ cspSource, nonce, scriptUri, uri, lang = "en", sync = null }) {
  const csp = `default-src 'none'; img-src ${cspSource} https: data:; style-src ${cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';`;
  return `<!DOCTYPE html>
<html lang="${escapeHtml(lang)}">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  html, body { height: 100%; }
  body { margin: 0; padding: 0; display: flex; flex-direction: column; background: var(--vscode-editor-background); color: var(--vscode-editor-foreground); font-family: var(--vscode-font-family); }
  #error { flex: none; margin: 8px 12px 0; padding: 6px 10px; cursor: pointer; background: var(--vscode-inputValidation-errorBackground); border: 1px solid var(--vscode-inputValidation-errorBorder, #be1100); }
  #error[hidden] { display: none; }
  #diagram { flex: 1; min-height: 0; padding: 8px 12px; box-sizing: border-box; }
  #diagram.stale { opacity: 0.45; }
  #diagram > .suiren-scroll { max-height: 100% !important; height: 100%; }
  .suiren-cursor .suiren-node { stroke: var(--vscode-focusBorder, #0078d4) !important; stroke-width: 3px !important; }
  #busy { flex: none; height: 2px; overflow: hidden; visibility: hidden; }
  body.busy #busy { visibility: visible; }
  #busy::before { content: ""; display: block; width: 30%; height: 100%; background: var(--vscode-progressBar-background, #0078d4); animation: suiren-busy 1.2s linear infinite; }
  @keyframes suiren-busy { from { margin-left: -30%; } to { margin-left: 100%; } }
  @media (prefers-reduced-motion: reduce) { #busy::before { width: 100%; animation: none; } }
  #bar { flex: none; display: flex; justify-content: space-between; gap: 8px; padding: 4px 12px 0; }
  #save, #zoom { display: flex; gap: 2px; }
  #bar button { font: inherit; font-size: 12px; min-width: 28px; padding: 2px 6px; color: var(--vscode-button-secondaryForeground, inherit); background: var(--vscode-button-secondaryBackground, rgba(128, 128, 128, 0.2)); border: none; border-radius: 2px; cursor: pointer; }
  #bar button:hover { background: var(--vscode-button-secondaryHoverBackground, rgba(128, 128, 128, 0.35)); }
  #bar button[aria-pressed="true"] { outline: 1px solid var(--vscode-focusBorder, #0078d4); }
</style>
</head>
<body data-uri="${escapeHtml(uri)}"${data("sync", sync)}>
<div id="busy" aria-hidden="true"></div>
${toolBar(lang)}
<div id="error" role="alert" title="${escapeHtml(wordsOf(lang).goToError)}" hidden></div>
<div id="diagram"></div>
<script nonce="${escapeHtml(nonce)}" src="${escapeHtml(scriptUri)}"></script>
</body>
</html>
`;
}

/**
 * The extension's own words in English (DD-111): its notices, the titles of
 * its panels and dialogs, the errors of a rename, and the details of
 * completion. The Japanese table has the same shape (its type is this
 * one's), so that no text exists in one language alone.
 */
const EN_WORDS = {
  /** The title of a .swim file's preview; without a name, before the file is known */
  preview: (/** @type {string} */ name) => (name === "" ? "Preview" : `Preview ${name}`),
  changes: (/** @type {string} */ name) => `Changes in ${name}`,
  saveTitle: (/** @type {string} */ name, /** @type {string} */ format) => `Save ${name} as ${format}`,
  image: (/** @type {string} */ format) => `${format} image`,
  saved: (/** @type {string} */ file) => `Suiren: saved ${file}`,
  notFound: (/** @type {string} */ path) => `Suiren: cannot find ${path}`,
  /** A link to a file that is not opened (DD-164) */
  outside: (/** @type {string} */ path) => `Suiren: ${path} was not opened: a link opens only files inside the folders that are open in VS Code`,
  /** In the place of a drawing that was stopped (DD-164) */
  tooLong: (/** @type {number} */ seconds) => `Suiren stopped drawing this diagram after ${seconds} ${seconds === 1 ? "second" : "seconds"}: it takes too long to draw`,
  /** A command that needs a .swim file, run without one */
  openFirst: {
    preview: "Suiren: open a .swim file to preview it",
    save: "Suiren: open a .swim file to save its diagram",
    compare: "Suiren: open a .swim file to compare it with the last commit",
  },
  cannotSave: (/** @type {string} */ name, /** @type {number} */ line, /** @type {number} */ column, /** @type {string} */ message) => `Suiren: cannot save ${name}: line ${line}, column ${column}: ${message}`,
  noPng: (/** @type {string} */ name) => `Suiren: the preview could not draw ${name} as a PNG`,
  gitMissing: "Suiren: VS Code's Git extension is missing or disabled, so there is no last commit to compare with",
  gitOff: "Suiren: Git is turned off in VS Code (git.enabled), so there is no last commit to compare with",
  gitError: (/** @type {string} */ message) => `Suiren: VS Code's Git cannot be used: ${message}`,
  notFile: (/** @type {string} */ name) => `Suiren: ${name} is not a file in a Git repository: save it in one to compare it with the last commit`,
  notInRepo: (/** @type {string} */ name) => `Suiren: ${name} is not in a Git repository that VS Code has open`,
  notInHead: (/** @type {string} */ name) => `Suiren: ${name} is not in the last commit (HEAD): a new file, or a repository without commits`,
  inHead: (/** @type {string} */ name) => `${name} in the last commit (HEAD)`,
  cannotCompare: (/** @type {string} */ name, /** @type {string} */ where, /** @type {number} */ line, /** @type {number} */ column, /** @type {string} */ message) =>
    `Suiren: cannot compare ${name}: ${where}, line ${line}, column ${column}: ${message}`,
  /** The error banner of the preview: the place, then the message */
  errorAt: (/** @type {number} */ line, /** @type {number} */ column, /** @type {string} */ message) => `Line ${line}, column ${column}: ${message}`,
  goToError: "Go to the error",
  nothingToRename: "Put the cursor on a step's name or on a lane's alias to rename it",
  fixFirst: (/** @type {number} */ line, /** @type {string} */ message) => `Fix the error on line ${line} first: ${message}`,
  emptyName: "A name cannot be empty",
  aliasForm: "A lane's alias takes half-width letters, digits, and '_' and starts with no digit",
  aliasUsed: (/** @type {string} */ name) => `Lane alias '${name}' is already used`,
  stepUsed: (/** @type {string} */ lane, /** @type {string} */ name) => `Lane ${lane} already has a step named '${name}'`,
  notAlias: (/** @type {string} */ name) => `'${name}' cannot be a lane's alias here`,
  notOneName: (/** @type {string} */ name) => `'${name}' would not be read as one name: it holds an arrow, a comment, a shape, or a lane's alias`,
  /** Completion: the lines that begin with a word */
  keyword: {
    swimlane: "First line; may name the orientation and the mode",
    title: "title Text: drawn above the diagram, and its accessible name",
    link: "link LANE: Step = target",
    legend: "legend ARROW = Meaning",
    phase: "phase Name: the steps first written below belong to it",
    group: "group LANE, LANE = Name",
    note: "note LANE: Step = Text: a note under the step's name",
    mark: "mark LANE: Step: emphasis with a thick outline",
  },
  /** Completion: the words of the first line */
  header: {
    horizontal: "Lanes as rows, the flow from left to right",
    vertical: "Lanes as columns, the flow downward (the default)",
    document: "For print, PDF, and images (the default)",
    screen: "For scrolling: one step per row, connectors for long arrows",
    overview: "For very large diagrams: packed groups side by side",
    numbered: "Number the steps: 1., 2., … in the order written",
  },
  /** Completion: the arrows of a legend */
  arrow: {
    "-->": "Solid line",
    "..>": "Dotted line",
    "==>": "Thick line",
    "---": "Line without a head",
    "<-->": "Solid line, heads at both ends",
    "<..>": "Dotted line, heads at both ends",
    "<==>": "Thick line, heads at both ends",
  },
  /** Completion and the outline: a phase, and the shape of a step that is not plain */
  phase: "phase",
  shape: {
    decision: "decision",
    start: "start",
    end: "end",
    parallel: "parallel",
    subprocess: "subprocess",
    datastore: "datastore",
    document: "document",
    timer: "timer",
    message: "message",
  },
  /** What an id stands for: its lanes, and its shape when it is not plain (DD-130) */
  stepIn: (/** @type {string} */ lanes, /** @type {string} */ shape) => `lane ${lanes}${shape && `, ${shape}`}`,
};

/** @type {typeof EN_WORDS} */
const JA_WORDS = {
  preview: (name) => (name === "" ? "プレビュー" : `プレビュー ${name}`),
  changes: (name) => `${name} の変更点`,
  saveTitle: (name, format) => `${name} を ${format} として保存`,
  image: (format) => `${format} 画像`,
  saved: (file) => `Suiren: ${file} を保存しました`,
  notFound: (path) => `Suiren: ${path} が見つかりません`,
  outside: (path) => `Suiren: ${path} は開きませんでした。リンクから開けるのは、VS Code で開いているフォルダーの中のファイルだけです`,
  tooLong: (seconds) => `Suiren は ${seconds} 秒でこの図の描画を止めました。描画に時間がかかりすぎます`,
  openFirst: {
    preview: "Suiren: プレビューする .swim ファイルを開いてください",
    save: "Suiren: 図を保存する .swim ファイルを開いてください",
    compare: "Suiren: 前回のコミットと比べる .swim ファイルを開いてください",
  },
  cannotSave: (name, line, column, message) => `Suiren: ${name} を保存できません：${line} 行 ${column} 列：${message}`,
  noPng: (name) => `Suiren: プレビューで ${name} を PNG に描けませんでした`,
  gitMissing: "Suiren: VS Code の Git 拡張機能がないか無効になっているため、前回のコミットと比べられません",
  gitOff: "Suiren: VS Code で Git がオフ（git.enabled）になっているため、前回のコミットと比べられません",
  gitError: (message) => `Suiren: VS Code の Git を使えません：${message}`,
  notFile: (name) => `Suiren: ${name} は Git リポジトリ内のファイルではありません。リポジトリ内に保存すると、前回のコミットと比べられます`,
  notInRepo: (name) => `Suiren: ${name} は、VS Code で開いている Git リポジトリにありません`,
  notInHead: (name) => `Suiren: ${name} は前回のコミット（HEAD）にありません。新しいファイルか、コミットのないリポジトリです`,
  inHead: (name) => `前回のコミット（HEAD）の ${name}`,
  cannotCompare: (name, where, line, column, message) => `Suiren: ${name} を比べられません：${where}、${line} 行 ${column} 列：${message}`,
  errorAt: (line, column, message) => `${line} 行 ${column} 列：${message}`,
  goToError: "エラーの場所へ移動",
  nothingToRename: "名前を変更するには、ステップの名前かレーンの別名にカーソルを置いてください",
  fixFirst: (line, message) => `先に ${line} 行目のエラーを直してください：${message}`,
  emptyName: "名前を空にはできません",
  aliasForm: "レーンの別名には半角の英字・数字・「_」を使い、数字では始めません",
  aliasUsed: (name) => `レーンの別名「${name}」はすでに使われています`,
  stepUsed: (lane, name) => `レーン ${lane} には、すでに「${name}」という名前のステップがあります`,
  notAlias: (name) => `「${name}」は、ここではレーンの別名にできません`,
  notOneName: (name) => `「${name}」は 1 つの名前として読まれません。矢印、コメント、形、レーンの別名のどれかを含んでいます`,
  keyword: {
    swimlane: "1 行目。向きとモードを指定できます",
    title: "title タイトル：図の上に描かれ、図のアクセシブルな名前になります",
    link: "link 別名: ステップ = リンク先",
    legend: "legend 矢印 = 意味",
    phase: "phase 名前：この下で最初に書いたステップが、このフェーズに入ります",
    group: "group 別名, 別名 = 名前",
    note: "note 別名: ステップ = 文：ステップ名の下に注記を書きます",
    mark: "mark 別名: ステップ：太い枠で強調します",
  },
  header: {
    horizontal: "レーンを行にして、左から右へ流します",
    vertical: "レーンを列にして、上から下へ流します（既定）",
    document: "印刷、PDF、画像向け（既定）",
    screen: "スクロール向け：1 行に 1 ステップ、長い矢印はコネクタ",
    overview: "とても大きな図向け：まとめたグループを横に並べます",
    numbered: "ステップに番号を付けます：書いた順に 1.、2.、…",
  },
  arrow: {
    "-->": "実線",
    "..>": "点線",
    "==>": "太線",
    "---": "矢じりのない線",
    "<-->": "実線（両端に矢じり）",
    "<..>": "点線（両端に矢じり）",
    "<==>": "太線（両端に矢じり）",
  },
  phase: "フェーズ",
  shape: {
    decision: "分岐",
    start: "開始",
    end: "終了",
    parallel: "並列の開始・合流",
    subprocess: "サブプロセス",
    datastore: "データストア",
    document: "帳票",
    timer: "タイマー",
    message: "メッセージ",
  },
  stepIn: (lanes, shape) => `レーン ${lanes}${shape && `、${shape}`}`,
};

/**
 * The extension's own words in a language: Japanese for "ja", else English
 * (DD-111).
 *
 * @param {string | undefined} locale - "en" or "ja", as `settings().locale` gives it
 * @returns {typeof EN_WORDS}
 */
export function wordsOf(locale) {
  return locale === "ja" ? JA_WORDS : EN_WORDS;
}

/** Words of the buttons above the diagram: saving (DD-070) and zoom (DD-056) */
const BAR_WORDS = {
  en: { save: "Save", svg: "Save as SVG…", png: "Save as PNG…", bar: "Zoom", out: "Zoom out", in: "Zoom in", reset: "Actual size", fit: "Fit", fitTitle: "Show the whole diagram", width: "Width", widthTitle: "Fit the width" },
  ja: { save: "保存", svg: "SVG で保存…", png: "PNG で保存…", bar: "拡大縮小", out: "縮小", in: "拡大", reset: "実寸", fit: "全体", fitTitle: "図全体を表示", width: "幅", widthTitle: "幅に合わせる" },
};

/** The buttons above the diagram; webview-main.js makes them work */
function toolBar(lang) {
  const w = BAR_WORDS[lang] ?? BAR_WORDS.en;
  const button = (attribute, text, title) => `<button type="button" ${attribute} title="${escapeHtml(title)}" aria-label="${escapeHtml(title)}">${escapeHtml(text)}</button>`;
  const zoom = (action, text, title) => button(`data-zoom="${action}"`, text, title);
  const save = `<div id="save" role="toolbar" aria-label="${escapeHtml(w.save)}">${button('data-save="svg"', "SVG", w.svg)}${button('data-save="png"', "PNG", w.png)}</div>`;
  return `<div id="bar">${save}<div id="zoom" role="toolbar" aria-label="${escapeHtml(w.bar)}">${zoom("out", "−", w.out)}${zoom("reset", "100%", w.reset)}${zoom("in", "+", w.in)}${zoom("fit", w.fit, w.fitTitle)}${zoom("width", w.width, w.widthTitle)}</div></div>`;
}

/** A data attribute holding JSON, or nothing */
const data = (name, value) => (value === null || value === undefined ? "" : ` data-${name}="${escapeHtml(JSON.stringify(value))}"`);

/**
 * The steps of a .swim file by line, for keeping the preview in step with
 * the editor (DD-055): the steps written on each line with the column where
 * each is written (so the step under the cursor can be found), and the
 * first step written on each line (the anchors). Lines and columns count
 * from 0, as in VS Code. Null while the file does not parse.
 *
 * @param {string} text
 * @returns {{ lines: Record<string, { id: string, column: number }[]>, anchors: { line: number, id: string }[], lineCount: number } | null}
 */
export function previewSteps(text) {
  let places;
  try {
    places = locate(text);
  } catch (e) {
    if (e instanceof SwimlaneProcessingError) return null;
    throw e;
  }
  const lines = {};
  const written = stepPlaces(places);
  for (const m of written) {
    const key = String(m.line - 1);
    lines[key] = [...(lines[key] ?? []), { id: m.id, column: m.column - 1 }];
  }
  // The first step written on each line, also when it was written before (as lineAnchors)
  const anchors = [];
  for (const m of written) {
    if (anchors.length === 0 || anchors[anchors.length - 1].line !== m.line - 1) anchors.push({ line: m.line - 1, id: m.id });
  }
  return { lines, anchors, lineCount: text.split(/\r?\n/).length };
}

/**
 * The text of an error banner.
 *
 * @param {{ message: string, line: number, column: number }} error
 * @param {"en" | "ja"} [locale] - Language of the place (the message has its own, DD-106)
 * @returns {string}
 */
export function errorText(error, locale = "en") {
  return wordsOf(locale).errorAt(error.line, error.column, error.message);
}

/**
 * Problems in a .swim file or in the ```swimlane blocks of a Markdown file:
 * parse errors, and the check's warnings and notes (DD-047). Positions are
 * 1-indexed and count from the start of the document.
 *
 * @param {string} text - Document text
 * @param {"swimlane" | "markdown"} languageId
 * @param {"all" | "warnings" | "off"} [level] - Which findings to report
 * @param {"en" | "ja"} [locale] - Language of the messages (DD-106); the codes are the same in every language
 * @returns {{ line: number, column: number, endColumn: number, severity: "error" | "warning" | "information", message: string, code: string }[]}
 */
export function diagnosticsFor(text, languageId, level = "all", locale = "en") {
  if (level === "off") return [];
  const found = [];
  for (const diagram of diagramsOf(text, languageId, locale)) {
    const at = (line, column) => {
      const place = toDocument(diagram, line, column);
      return { ...place, endColumn: Math.max(place.column + 1, (diagram.lines[place.line - 1] ?? "").trimEnd().length + 1) };
    };
    try {
      if (diagram.problem) throw diagram.problem;
      for (const f of checkDiagram(diagram.source, { locale })) {
        if (f.severity === "note" && level === "warnings") continue;
        found.push({
          ...at(f.line ?? 1, f.column ?? 1),
          severity: f.severity === "warning" ? "warning" : "information",
          message: f.message,
          code: f.kind,
        });
      }
    } catch (e) {
      if (!(e instanceof SwimlaneProcessingError)) throw e;
      found.push({ ...at(e.line ?? 1, e.column ?? 1), severity: "error", message: e.message, code: e.type });
    }
  }
  return found;
}

/**
 * The diagrams of a document: the .swim file itself, or each ```swimlane
 * block of a Markdown file with where it is, also in a quote or a list
 * item. A block's lines lose what stands before them in the document (its
 * fence's indentation, the marks of its quotes and list items; DD-107), so
 * its columns are shifted by its `offsets`. A block that Markdown reads
 * otherwise has its problem, thrown where its source is checked.
 *
 * @param {string} text - Document text
 * @param {string} languageId - "markdown", or anything else for a .swim file
 * @param {"en" | "ja"} [locale] - Language of the problems (DD-106)
 * @returns {{ source: string, offset: number, offsets: number[], count: number, lines: string[], problem?: SwimlaneProcessingError }[]}
 */
function diagramsOf(text, languageId, locale = "en") {
  const lines = text.split(/\r?\n/);
  if (languageId !== "markdown") return [{ source: text, offset: 0, offsets: [], count: lines.length, lines, problem: undefined }];
  return findSwimlaneBlocks(text, { locale }).map((b) => ({
    source: b.source,
    offset: b.startLine,
    offsets: b.offsets,
    // The lines between the fences (the last offset is the closing fence's)
    count: b.offsets.length - 1,
    lines,
    // Line 0 is the fence's line, where no offset applies
    ...(b.problem ? { problem: new SwimlaneProcessingError({ type: "ParseError", message: b.problem.message, line: b.problem.line - b.startLine, column: b.problem.column }) } : {}),
  }));
}

/** How many columns a document line lost inside its block */
const shiftOf = (diagram, docLine) => diagram.offsets[docLine - diagram.offset - 1] ?? 0;

/** A place of a diagram (1-indexed) as a place of its document */
const toDocument = (diagram, line, column) => ({ line: line + diagram.offset, column: column + shiftOf(diagram, line + diagram.offset) });

/** An edit of a diagram as an edit of its document */
const editInDocument = (diagram, edit) => {
  const from = toDocument(diagram, edit.line, edit.column);
  const to = toDocument(diagram, edit.endLine, edit.endColumn);
  return { line: from.line, column: from.column, endLine: to.line, endColumn: to.column, text: edit.text };
};

/**
 * The diagram that a place of the document is in, and the place in it.
 *
 * @returns {{ diagram: ReturnType<typeof diagramsOf>[number], line: number, column: number } | null}
 */
function diagramAt(text, languageId, line, column, locale = "en") {
  for (const diagram of diagramsOf(text, languageId, locale)) {
    if (line > diagram.offset && line <= diagram.offset + diagram.count) {
      return { diagram, line: line - diagram.offset, column: Math.max(1, column - shiftOf(diagram, line)) };
    }
  }
  return null;
}

/**
 * The outline of a .swim file: its lanes, each with its steps, where they
 * are written. While a line is unfinished (or wrong), the lines that stop
 * the parse are left out and the rest is listed (DD-112), so the outline
 * does not go empty while someone types; lines keep their numbers. Each
 * entry has the range of its statement (`column`..`endColumn`, the line
 * without its comment) and of its name (`nameColumn`..`nameEndColumn`):
 * a lane's alias where it is defined, a step's name where it is first
 * written.
 *
 * @param {string} text
 * @param {"en" | "ja"} [locale] - Language of the shapes in the details (DD-111)
 * @returns {{ name: string, detail: string, line: number, column: number, endColumn: number, nameColumn: number, nameEndColumn: number, steps: { name: string, detail: string, type: string, line: number, column: number, endColumn: number, nameColumn: number, nameEndColumn: number }[] }[]}
 */
export function outline(text, locale = "en") {
  const lines = text.split(/\r?\n/);
  const known = readable(lines);
  if (!known) return [];
  const { parsed, places } = known;
  /** The written part of a line: from its first character to the end of what is not comment */
  const statement = (line) => {
    const written = withoutComment(lines[line - 1] ?? "").trimEnd();
    return { column: written.length - written.trimStart().length + 1, endColumn: written.length + 1 };
  };
  const firstMention = (id, at) => places.mentions.find((m) => m.id === id && m.line === at.line && m.column === at.column) ?? places.mentions.find((m) => m.id === id);
  return parsed.lanes.map((lane, i) => {
    const defined = places.lanes[i];
    return {
      name: lane.displayName,
      detail: lane.alias,
      line: defined.line,
      ...statement(defined.line),
      nameColumn: defined.column,
      nameEndColumn: defined.column + lane.alias.length,
      steps: parsed.nodes.flatMap((n, k) => {
        // A step across lanes is listed in each of its lanes (DD-124)
        if (!(n.lanes ?? [n.lane]).includes(lane.alias)) return [];
        const m = firstMention(n.id, places.nodes[k]);
        return [{ name: n.label, detail: n.type === "normal" ? "" : wordsOf(locale).shape[n.type], type: n.type, line: m.line, ...statement(m.line), nameColumn: m.nameColumn, nameEndColumn: m.nameEndColumn }];
      }),
    };
  });
}

/**
 * Where a step is first written, for jumping from the preview to the text:
 * the step's name on that line (after its lane and shape markers).
 *
 * @param {string} text
 * @param {string} id - Node ID, "ALIAS:Name"
 * @returns {{ line: number, column: number, endColumn: number } | null}
 */
export function nodeLocation(text, id) {
  let mention;
  try {
    mention = locate(text).mentions.find((m) => m.id === id);
  } catch (e) {
    if (e instanceof SwimlaneProcessingError) return null;
    throw e;
  }
  return mention ? { line: mention.line, column: mention.nameColumn, endColumn: mention.nameEndColumn } : null;
}

/**
 * What a link in a diagram opens (DD-024): a web page, or a file next to
 * the diagram. A link to a rendered `.svg` opens its `.swim` source when
 * that exists, so linked diagrams can be followed in the editor.
 *
 * @param {string} href - The link's target as written
 * @returns {{ kind: "external", url: string } | { kind: "file", path: string, fragment: string, sources: string[] }}
 */
export function linkTarget(href) {
  if (/^[a-z][a-z0-9+.-]*:/i.test(href)) return { kind: "external", url: href };
  const hash = href.indexOf("#");
  const path = hash < 0 ? href : href.slice(0, hash);
  const fragment = hash < 0 ? "" : href.slice(hash + 1);
  const sources = /\.svg$/i.test(path) ? [path.replace(/\.svg$/i, ".swim"), path] : [path];
  return { kind: "file", path, fragment, sources };
}

// --- Writing help (DD-070) ---------------------------------------------------

/** The end of an arrow, also typed in full width (DD-065): a step is written after it */
const ARROW_END = /(?:--|\.\.|==)>|---|(?:ーー|－－|＝＝|。。)[>＞]|ーーー|－－－/g;
/** An arrow or its label has begun */
const ARROW_BEGUN = /(?:^|\s)[<＜]?(?:--|\.\.|==|ーー|－－|＝＝|。。)/;
/** The opening marker of a shape, with the spaces after it */
const SHAPE_OPENING = /^(?:\(\(|\(|<|\[=|\[\[|\[\(|\[\/|\[@|\[>)\s*/;
/** A step's lanes at the start of a reference: one alias, or several joined by "+" (DD-124); an id may stand before the colon (DD-130) */
const LANES_AT_START = /^([A-Za-z_][A-Za-z0-9_]*(?:\s*[+＋]\s*[A-Za-z_][A-Za-z0-9_]*)*)((?:[@＠][0-9]+)?\s*[:：])(\s*)(.*)$/;
/** The `ids` line of a diagram (DD-130) */
const IDS_LINE = /^\s*ids(?:\s+[0-9]+)?\s*$/;
/** An id at the start of a reference: alone, or with a name in the lane carried over */
const ID_AT_START = /^[@＠]([0-9]+)(?:(\s*[:：])(\s*)(.*))?(?=\s|$)/;
/** A reference with its lanes, its id, and its name */
const NAMED_ID = /^[A-Za-z_][A-Za-z0-9_]*(?:\s*[+＋]\s*[A-Za-z_][A-Za-z0-9_]*)*[@＠][0-9]+\s*[:：]\s*(?=\S)/;
/** What ends a step's name: an arrow behind a blank, or the "{" of a list */
const NAME_END = /\s+[<＜]?(?:--|\.\.|==|ーー|－－|＝＝|。。)|\s*[{｛]\s*$/;
/** The lanes of a step across lanes while they are written: what ends with a "+", and the alias begun after it */
const LANES_BEGUN = /^((?:[A-Za-z_][A-Za-z0-9_]*\s*[+＋]\s*)+)([A-Za-z_][A-Za-z0-9_]*)?$/;
/** The aliases in a list of them, whatever joins them */
const aliasesIn = (written) => [...written.matchAll(/[A-Za-z_][A-Za-z0-9_]*/g)].map((m) => m[0]);
/** The arrows a legend line can explain (DSL.md, Kinds of Lines) */
const LEGEND_ARROWS = ["-->", "..>", "==>", "---", "<-->", "<..>", "<==>"];
/** The words of the first line, each with what it names (one of each) */
const HEADER_WORDS = [
  ["horizontal", "orientation"],
  ["vertical", "orientation"],
  ["document", "mode"],
  ["screen", "mode"],
  ["overview", "mode"],
  ["numbered", "numbered"],
];

/** A line without its comment (as the parser strips it) */
const withoutComment = (line) => (/^\s*[#＃]/.test(line) ? "" : line.replace(/\s[#＃](\s.*)?$/, ""));

/**
 * The steps of a line that have an id and a name, without the rest of the
 * line (DD-130): other lines may name them by their ids alone, and none of
 * those could be read without this one. Each stays in its column.
 *
 * @param {string} line
 * @returns {string} Empty without such a step
 */
function namedIds(line) {
  const content = withoutComment(line);
  let kept = "";
  for (const from of [0, ...[...content.matchAll(ARROW_END)].map((arrow) => arrow.index + arrow[0].length)]) {
    const start = from + (/^\s*(?:[}｝]\s*)?/.exec(content.slice(from))?.[0].length ?? 0);
    const before = NAMED_ID.exec(content.slice(start))?.[0].length;
    if (before === undefined) continue;
    const name = content.slice(start + before);
    const end = NAME_END.exec(name)?.index ?? name.trimEnd().length;
    if (end === 0) continue;
    // Between two of them stands an arrow at least: here one of the same width
    kept += (kept === "" ? "" : " ---").padEnd(start - kept.length) + content.slice(start, start + before + end);
  }
  return kept;
}

/**
 * What can be read of a diagram whose lines do not all parse: lines with
 * errors of their own are left out (made empty, so the others keep their
 * numbers; at most a dozen; of a text with ids their named steps stay,
 * DD-130), and a list that is still being written is closed for the moment.
 *
 * @param {string[]} lines - The diagram's lines
 * @returns {{ source: string, parsed: ReturnType<typeof parse>, places: ReturnType<typeof locate> } | null} Null when too much is wrong
 */
function readable(lines) {
  const rest = [...lines];
  const withIds = lines.some((line) => IDS_LINE.test(withoutComment(line)));
  for (let attempt = 0; attempt < 12; attempt++) {
    const source = rest.join("\n");
    try {
      return { source, parsed: parse(source), places: locate(source) };
    } catch (e) {
      if (!(e instanceof SwimlaneProcessingError)) throw e;
      if (/^List is not closed/.test(e.message)) rest.push("}");
      // An arrow at the end of a line without the next step (DD-128): the steps before it are read
      else if (e.line && e.column && typeof e.details?.arrow === "string" && /^Missing node after/.test(e.message)) rest[e.line - 1] = rest[e.line - 1].slice(0, e.column - 1);
      else if (e.line && rest[e.line - 1] !== undefined && rest[e.line - 1] !== "") {
        const kept = withIds ? namedIds(lines[e.line - 1] ?? "") : "";
        rest[e.line - 1] = kept === rest[e.line - 1] ? "" : kept;
      }
      else return null;
    }
  }
  return null;
}

/**
 * What is known of a diagram while one of its lines is being typed: the
 * line is left out, and the rest is read as {@link readable} reads it, so
 * the lanes and steps of the rest can be offered. In a text with ids the
 * steps that the line names stay, as other lines may need them (DD-130).
 *
 * @param {string[]} lines - The diagram's lines
 * @param {number} typing - 1-indexed line that is being typed
 * @returns {{ parsed: ReturnType<typeof parse>, places: ReturnType<typeof locate> } | null}
 */
function knownAround(lines, typing) {
  const rest = [...lines];
  rest[typing - 1] = lines.some((line) => IDS_LINE.test(withoutComment(line))) ? namedIds(lines[typing - 1]) : "";
  return readable(rest);
}

/** The lane that the last reference of a line's text names, among the references that name a known one or stand for a step by its id (DD-130) */
function lastLaneIn(text, isLane, laneOfId) {
  let lane = null;
  const starts = [0, ...[...text.matchAll(ARROW_END)].map((arrow) => arrow.index + arrow[0].length)];
  for (const from of starts) {
    const reference = text.slice(from).replace(/^\s*(?:[}｝]\s*)?/, "");
    const id = ID_AT_START.exec(reference);
    if (id && id[2] === undefined) lane = laneOfId(Number(id[1])) ?? lane;
    const written = LANES_AT_START.exec(reference)?.[1];
    // After a step across lanes, the first lane written is carried over (DD-124)
    const aliases = aliasesIn(written ?? "");
    if (aliases.length > 0 && aliases.every(isLane)) lane = aliases[0];
  }
  return lane;
}

/**
 * Where a line stands in a list (DD-047), read from the lines above it, so
 * that it holds while the list is still being written: whether the line is
 * between "{" and "}", and the lane a member without "ALIAS:" would be in
 * (the lane written last above it, in the list or before its "{").
 *
 * @returns {{ inList: boolean, lane: string | null }}
 */
function listAround(lines, typing, isLane, laneOfId = () => null) {
  let opening = -1;
  for (let i = typing - 2; i >= 0 && opening < 0; i--) {
    const line = withoutComment(lines[i]).trim();
    if (line.startsWith("}") || line.startsWith("｝")) break;
    if (line.endsWith("{") || line.endsWith("｛")) opening = i;
  }
  if (opening < 0) return { inList: false, lane: null };
  for (let i = typing - 2; i >= opening; i--) {
    const lane = lastLaneIn(withoutComment(lines[i]), isLane, laneOfId);
    if (lane) return { inList: true, lane };
  }
  return { inList: true, lane: null };
}

/** An arrow at the end of a line, which then goes on with the next (DD-128); "ーーー" there is part of a name */
const ENDS_WITH_ARROW = /(?:(?:--|\.\.|==)>|---|(?:ーー|－－|＝＝|。。)[>＞])$/;
/** A line whose text may end like an arrow without being one: a lane, or a line that begins with a word of its own */
const NO_FLOW = /^\s*(?:[A-Za-z_][A-Za-z0-9_]*\s*(?!==|＝＝)[=＝]|(?:title|phase|group|note|mark|link|legend)\s+(?![\s=＝:：]))/;

/**
 * Whether a line goes on with the statement above it (DD-128): the line
 * before it, past lines that are only a comment, ends with an arrow. With
 * the lane that a step without "ALIAS:" would be in there.
 *
 * @returns {{ lane: string | null } | null}
 */
function continuedAt(lines, typing, isLane, laneOfId = () => null) {
  const above = (index) => {
    let i = index - 1;
    while (i >= 0 && /^\s*[#＃]/.test(lines[i])) i--;
    if (i < 0) return -1;
    return ENDS_WITH_ARROW.test(withoutComment(lines[i]).trimEnd()) && !NO_FLOW.test(lines[i]) ? i : -1;
  };
  const first = above(typing - 1);
  if (first < 0) return null;
  for (let i = first; i >= 0; i = above(i)) {
    const lane = lastLaneIn(withoutComment(lines[i]), isLane, laneOfId);
    if (lane) return { lane };
  }
  return { lane: null };
}

/**
 * What can be written at a place of a .swim file or of a swimlane block in
 * Markdown (DD-070): after an arrow (also one that ends the line above,
 * DD-128) or at the start of a line, the lanes
 * (inserted as "ALIAS: ") and the steps of the lane that is carried over;
 * after "ALIAS:", the steps of that lane, so a step is named again as it
 * was written and not as a new one; after "ALIAS+", the other lanes, and
 * after "A+B:", the steps across exactly those lanes (DD-124); the words
 * of the first line; "link" and
 * "legend" with the kinds of arrows; "phase", and after it the phases that
 * exist, so that one is gone on with as it was written (DD-075); "group",
 * and after it the lanes that are in no group yet (DD-076); after "@", in a
 * text with ids, the ids with their names (DD-130); "note" and
 * "mark", and after them the lanes and steps as after "link" (DD-078,
 * DD-080); "title" where the diagram has none (DD-081). Nothing
 * inside comments, labels, and link targets. Lines and columns are 1-indexed.
 *
 * @param {string} text - Document text
 * @param {string} languageId - "swimlane" or "markdown"
 * @param {number} line - The cursor's line
 * @param {number} column - The cursor's column
 * @param {"en" | "ja"} [locale] - Language of the details (DD-111)
 * @returns {{ label: string, kind: "lane" | "step" | "phase" | "keyword" | "arrow", insertText: string, detail: string, column: number, filterText: string, sortText: string, more: boolean }[]}
 *   What to offer: `insertText` replaces the text from `column` to the cursor; with `more`, completion is asked again after it
 */
export function completions(text, languageId, line, column, locale = "en") {
  const w = wordsOf(locale);
  const at = diagramAt(text, languageId, line, column);
  if (!at) return [];
  const lines = at.diagram.source.split(/\r?\n/);
  const before = (lines[at.line - 1] ?? "").slice(0, at.column - 1);
  if (/^\s*[#＃]/.test(before) || /\s[#＃](\s|$)/.test(before)) return [];
  const shift = column - at.column;
  const items = [];
  const order = { lane: 0, step: 1, phase: 1, keyword: 2, arrow: 3 };
  const add = (kind, label, detail, start, insertText = label, extra = {}) =>
    void items.push({ label, kind, insertText, detail, column: start + shift, filterText: label, sortText: `${order[kind]}${String(items.length).padStart(4, "0")}`, more: false, ...extra });
  const firstContent = lines.slice(0, at.line - 1).every((l) => withoutComment(l).trim() === "");

  // The first line: "swimlane" and the words after it
  const header = firstContent ? /^\s*swimlane((?:\s+\S+)*)\s+(\S*)$/i.exec(before) : null;
  if (header) {
    const used = new Set(header[1].toLowerCase().split(/\s+/).map((typed) => HEADER_WORDS.find(([word]) => word === typed)?.[1]));
    for (const [word, group] of HEADER_WORDS) if (!used.has(group)) add("keyword", word, w.header[word], at.column - header[2].length);
    return items;
  }
  // A line that goes on with the one above begins with a step, whatever its first word is (DD-128)
  const goesOn = !listAround(lines, at.line, () => true).inList && continuedAt(lines, at.line, () => true) !== null;
  const legend = goesOn ? null : /^\s*legend\s+(\S*)$/.exec(before);
  if (legend) {
    for (const arrow of LEGEND_ARROWS) add("arrow", arrow, w.arrow[arrow], at.column - legend[1].length, `${arrow} = `);
    return items;
  }
  if (!goesOn && /^\s*legend\s/.test(before)) return [];

  const known = knownAround(lines, at.line);
  const lanes = known
    ? known.parsed.lanes
    : lines.flatMap((l) => {
        const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*[=＝]\s*(\S.*?)\s*$/.exec(withoutComment(l));
        return m ? [{ alias: m[1], displayName: m[2] }] : [];
      });
  const isLane = (alias) => lanes.some((l) => l.alias === alias);
  /** The lane that a step without "ALIAS:" is in behind an id (DD-130) */
  const laneOfId = (number) => known?.parsed.nodes.find((n) => n.idNumber === number)?.lane ?? null;
  // A step across lanes is written with all its lanes, in any order (DD-124): one lane alone never names it
  const lanesOf = (n) => n.lanes ?? [n.lane];
  /** A member of a list or a line that goes on: words such as "phase" begin a step's name there, not a line of their own */
  const isStep = goesOn || listAround(lines, at.line, isLane).inList;
  // The step whose name is being typed is not offered as one that exists: its line is read for its id (DD-130)
  const places = known?.places;
  const typedNow = places?.mentions.find((m) => m.line === at.line && m.nameColumn <= at.column && at.column <= m.nameEndColumn);
  const isTyped = (n) => typedNow?.id === n.id && !places.mentions.some((m) => m.id === n.id && m !== typedNow);
  const steps = known ? known.parsed.nodes.filter((n) => !isTyped(n)) : [];
  const stepsOf = (aliases) => steps.filter((n) => lanesOf(n).length === aliases.length && lanesOf(n).every((l) => aliases.includes(l)));

  // The number of the ids line is the writer's (DD-130)
  if (!isStep && /^\s*ids\s+[0-9]*$/.test(before)) return [];

  // After "group" and after each comma: the lanes that are in no group yet and not on the line (DD-076);
  // after the "=", the group's name, which is the writer's
  const group = /^\s*group\s+((?:[A-Za-z_][A-Za-z0-9_]*\s*[,，、]\s*)*)([A-Za-z_][A-Za-z0-9_]*)?$/.exec(before);
  if (group && !isStep) {
    const taken = new Set([...group[1].matchAll(/[A-Za-z_][A-Za-z0-9_]*/g)].map((m) => m[0]));
    for (const g of known?.parsed.groups ?? []) for (const alias of g.lanes) taken.add(alias);
    for (const lane of lanes) if (!taken.has(lane.alias)) add("lane", lane.alias, lane.displayName, at.column - (group[2] ?? "").length, lane.alias, { filterText: `${lane.alias} ${lane.displayName}` });
    return items;
  }
  if (/^\s*group\s+[A-Za-z_][^:：]*[=＝]/.test(before) && !isStep) return [];

  // After "phase": the phases that exist. Inside a list such a line is a member like any other
  const phase = /^\s*phase\s+(?![=＝:：])(.*)$/.exec(before);
  if (phase && !isStep) {
    for (const { name } of known?.parsed.phases ?? []) add("phase", name, w.phase, at.column - phase[1].length);
    return items;
  }

  // The reference being typed: after "link", "note", or "mark" (DD-078, DD-080), after the last arrow, or the whole line.
  // Inside a list a line that begins with "note" or "mark" is a member like any other
  const stepWord = /^\s*(?:note|mark)\s+(?![\s=＝:：])/.exec(before);
  const link = (goesOn ? null : /^\s*link\s+/.exec(before)) ?? (stepWord && !isStep ? stepWord : null);
  // A link's target and a note's text are not completed
  if (link && /\S\s*[=＝]\s*\S*$/.test(before.slice(link[0].length)) && !/[:：]\s*$/.test(before)) return [];
  if (stepWord && link === stepWord && /^\s*note\s/.test(before) && /[:：].*[=＝]/.test(before.slice(link[0].length))) return [];
  let segmentStart = link ? link[0].length : 0;
  const refStarts = [segmentStart];
  if (!link) {
    for (const arrow of before.matchAll(ARROW_END)) refStarts.push(arrow.index + arrow[0].length);
    segmentStart = refStarts.at(-1);
  }
  const segment = before.slice(segmentStart);
  // Nothing after a list's "{", and after its "}" only an arrow
  if (ARROW_BEGUN.test(segment) || /^\s*[{｛]/.test(segment) || /^\s*[}｝]\s*$/.test(segment)) return [];
  const typed = segment.trimStart();
  const start = at.column - typed.length;

  const stepItems = (aliases, prefix, from, glue = "", id = undefined) => {
    const opening = SHAPE_OPENING.exec(prefix)?.[0].length ?? 0;
    // Behind an id: the step that has it, else those without one (DD-130)
    const named = stepsOf(aliases).filter((node) => id === undefined || node.idNumber === undefined || node.idNumber === id);
    if (id !== undefined) named.sort((a, b) => Number(b.idNumber === id) - Number(a.idNumber === id));
    for (const node of named) add("step", node.label, node.type === "normal" ? "" : w.shape[node.type], from + opening, (opening ? "" : glue) + node.label);
  };

  const withLane = LANES_AT_START.exec(typed);
  if (withLane && aliasesIn(withLane[1]).every(isLane)) {
    // After "ALIAS:": the steps of that lane, or of exactly those lanes; a space follows the colon
    const [, written, colon, space, prefix] = withLane;
    const id = places?.ids && /[0-9]+/.exec(colon);
    stepItems(aliasesIn(written), prefix, start + written.length + colon.length + space.length, space === "" ? " " : "", id ? Number(id[0]) : undefined);
    return items;
  }

  // After "ALIAS+": the lanes that are not in this list yet, the alias alone (DD-124)
  const begun = LANES_BEGUN.exec(typed);
  if (begun && aliasesIn(begun[1]).every(isLane)) {
    const taken = aliasesIn(begun[1]);
    for (const lane of lanes) if (!taken.includes(lane.alias)) add("lane", lane.alias, lane.displayName, at.column - (begun[2] ?? "").length, lane.alias, { filterText: `${lane.alias} ${lane.displayName}` });
    return items;
  }

  const list = refStarts.length === 1 && !link ? listAround(lines, at.line, isLane, laneOfId) : null;
  const above = goesOn ? continuedAt(lines, at.line, isLane, laneOfId)?.lane : null;
  // A step without a lane is in the lane of the step before it: on its line, or above it in a list or in a
  // statement that goes on
  const carried = list && !goesOn ? list.lane : (lastLaneIn(before.slice(0, segmentStart), isLane, laneOfId) ?? above);

  // After "@" in a text with ids: the ids with their names (DD-130); between a lane and its colon an id is the
  // writer's, and behind "@5:" stands a name in the lane carried over
  if (known && places?.ids) {
    const behind = ID_AT_START.exec(typed);
    if (behind?.[2] !== undefined) {
      if (carried) stepItems([carried], behind[4], start + 1 + behind[1].length + behind[2].length + behind[3].length, behind[3] === "" ? " " : "", Number(behind[1]));
      return items;
    }
    if (/^[@＠]/.test(typed)) {
      const withId = steps.filter((n) => n.idNumber !== undefined).sort((a, b) => a.idNumber - b.idNumber);
      for (const n of withId) add("step", `@${n.idNumber} ${n.label}`, stepDetail(known.parsed, n, w), start, `@${n.idNumber}`, { filterText: `${typed[0]}${n.idNumber} ${n.label}` });
      return items;
    }
    if (/^[A-Za-z_][A-Za-z0-9_+＋\s]*[@＠][0-9]*$/.test(typed)) return items;
  }

  for (const lane of lanes) add("lane", lane.alias, lane.displayName, start, `${lane.alias}: `, { filterText: `${lane.alias} ${lane.displayName}`, more: true });
  if (link) return items;
  if (carried) stepItems([carried], typed, start);
  if (list && !isStep && /^\w*$/.test(typed)) {
    if (firstContent) add("keyword", "swimlane", w.keyword.swimlane, start, "swimlane ");
    // A diagram has one title (DD-081)
    if (!known?.parsed.title) add("keyword", "title", w.keyword.title, start, "title ");
    add("keyword", "link", w.keyword.link, start, "link ", { more: true });
    add("keyword", "legend", w.keyword.legend, start, "legend ", { more: true });
    add("keyword", "phase", w.keyword.phase, start, "phase ");
    add("keyword", "group", w.keyword.group, start, "group ", { more: true });
    add("keyword", "note", w.keyword.note, start, "note ", { more: true });
    add("keyword", "mark", w.keyword.mark, start, "mark ", { more: true });
  }
  return items;
}

/** A step's lanes, and its shape when it is not plain, for the editor's details (DD-130) */
const stepDetail = (parsed, node, w) =>
  w.stepIn((node.lanes ?? [node.lane]).map((alias) => `${alias} (${parsed.lanes.find((l) => l.alias === alias)?.displayName ?? alias})`).join(" + "), node.type === "normal" ? "" : w.shape[node.type]);

/**
 * The step whose id is at a place (DD-130): "@5" alone, or the id before a
 * name ("S@5: Receive").
 *
 * @param {ReturnType<typeof locate>} places
 * @param {string[]} lines - The diagram's lines
 * @param {number} line - 1-indexed
 * @param {number} column - 1-indexed
 * @returns {{ id: string, column: number, endColumn: number } | null} The step's node ID, and where the "@" and its number stand
 */
function idAt(places, lines, line, column) {
  const inside = (found) => column >= found.column && column <= found.endColumn;
  const alone = places.idMentions?.find((m) => m.line === line && inside(m));
  if (alone) return { id: alone.id, column: alone.column, endColumn: alone.endColumn };
  for (const m of places.mentions) {
    if (m.line !== line || m.idNumber === undefined) continue;
    // Only the lanes stand before the "@"
    const start = lines[line - 1].slice(m.column - 1).search(/[@＠]/) + m.column;
    const found = { id: m.id, column: start, endColumn: start + 1 + String(m.idNumber).length };
    if (inside(found)) return found;
  }
  return null;
}

/**
 * What the id at a place stands for (DD-130), for a hover: the step's name,
 * its lanes, and its shape when it is not plain. A diagram that does not
 * parse is read as the outline reads it.
 *
 * @param {string} text - Document text
 * @param {string} languageId - "swimlane" or "markdown"
 * @param {number} line - 1-indexed
 * @param {number} column - 1-indexed
 * @param {"en" | "ja"} [locale] - VS Code's display language (DD-111)
 * @returns {{ name: string, detail: string, line: number, column: number, endLine: number, endColumn: number } | null} With the place of the id; null where none is
 */
export function hoverAt(text, languageId, line, column, locale = "en") {
  const at = diagramAt(text, languageId, line, column, locale);
  const lines = at?.diagram.source.split(/\r?\n/);
  const known = lines ? readable(lines) : null;
  const id = known ? idAt(known.places, lines, at.line, at.column) : null;
  if (!id) return null;
  const node = known.parsed.nodes.find((n) => n.id === id.id);
  const place = spanInDocument(at.diagram, { line: at.line, column: id.column, endLine: at.line, endColumn: id.endColumn });
  return { name: node.label, detail: stepDetail(known.parsed, node, wordsOf(locale)), ...place };
}

/**
 * The step or lane whose name is at a place, with every place it is
 * written. Throws SwimlaneProcessingError while the diagram has an error.
 *
 * @param {string} source - A diagram's source
 * @param {number} line - 1-indexed, in the diagram
 * @param {number} column
 * @param {"en" | "ja"} [locale] - Language of an error
 * @param {boolean} [byId] - Also the step whose id is there (DD-130)
 * @returns {{ kind: "step" | "lane", name: string, node?: { id: string, lane: string, label: string }, spans: Span[], ids?: Span[], first: Span, at: Span, parsed: ReturnType<typeof parse> } | null}
 *   `first` is where it is defined: a lane's alias on its definition, a step's name where the step is first written (DD-112); `ids` are the places that have only the step's id
 *
 * @typedef {{ line: number, column: number, endLine: number, endColumn: number }} Span
 */
function namedAt(source, line, column, locale = "en", byId = false) {
  // Parsed first, so that an error is in the language given
  const parsed = parse(source, { locale });
  const places = locate(source);
  const span = (l, from, to) => ({ line: l, column: from, endLine: l, endColumn: to });
  const lines = source.split(/\r?\n/);
  /** The aliases written before a step's name: one, or all of a step across lanes (DD-124) */
  const aliasesAt = (m) => {
    if (!m.laneWritten) return [];
    const written = lines[m.line - 1].slice(m.column - 1, m.nameColumn - 1).split(/[:：]/)[0];
    return [...written.matchAll(/[A-Za-z_][A-Za-z0-9_]*/g)].map((a) => ({ alias: a[0], line: m.line, column: m.column + a.index }));
  };
  const lane = (alias) => ({
    kind: /** @type {"lane"} */ ("lane"),
    name: alias,
    first: places.lanes.filter((l) => l.alias === alias).map((l) => span(l.line, l.column, l.column + alias.length))[0],
    spans: [
      ...places.lanes.filter((l) => l.alias === alias).map((l) => span(l.line, l.column, l.column + alias.length)),
      ...places.mentions.flatMap(aliasesAt).filter((a) => a.alias === alias).map((a) => span(a.line, a.column, a.column + alias.length)),
      // and on the line of its group (DD-076)
      ...places.groups.flatMap((g) => g.lanes.filter((l) => l.alias === alias).map((l) => span(g.line, l.column, l.column + alias.length))),
    ],
    parsed,
  });
  const step = (id, from, to) => {
    const index = parsed.nodes.findIndex((n) => n.id === id);
    const node = parsed.nodes[index];
    const mentions = places.mentions.filter((o) => o.id === id);
    const written = places.nodes[index];
    const first = mentions.find((o) => o.line === written.line && o.column === written.column) ?? mentions[0];
    return {
      kind: /** @type {"step"} */ ("step"),
      name: node.label,
      node,
      spans: mentions.map((o) => span(o.line, o.nameColumn, o.nameEndColumn)),
      ids: (places.idMentions ?? []).filter((o) => o.id === id).map((o) => span(o.line, o.column, o.endColumn)),
      first: span(first.line, first.nameColumn, first.nameEndColumn),
      at: span(line, from, to),
      parsed,
    };
  };
  for (const m of places.mentions) {
    if (m.line !== line) continue;
    if (m.nameColumn <= column && column <= m.nameEndColumn) return step(m.id, m.nameColumn, m.nameEndColumn);
    const here = aliasesAt(m).find((a) => a.column <= column && column <= a.column + a.alias.length);
    if (here) return { ...lane(here.alias), at: span(here.line, here.column, here.column + here.alias.length) };
  }
  const id = byId ? idAt(places, lines, line, column) : null;
  if (id) return step(id.id, id.column, id.endColumn);
  const defined = places.lanes.find((l) => l.line === line && l.column <= column && column <= l.column + l.alias.length);
  if (defined) return { ...lane(defined.alias), at: span(defined.line, defined.column, defined.column + defined.alias.length) };
  for (const g of places.groups) {
    const here = g.line === line ? g.lanes.find((l) => l.column <= column && column <= l.column + l.alias.length) : undefined;
    if (here) return { ...lane(here.alias), at: span(g.line, here.column, here.column + here.alias.length) };
  }
  return null;
}

/** What a failed rename says about an error in the file, in the words given */
const fixFirst = (w, e, diagram) => w.fixFirst((e.line ?? 1) + diagram.offset, e.message);

/**
 * What a rename at a place would rename (DD-070): the step whose name the
 * cursor is in or next to, or the lane whose alias it is in. Lines and
 * columns are 1-indexed.
 *
 * @param {string} text - Document text
 * @param {string} languageId - "swimlane" or "markdown"
 * @param {number} line
 * @param {number} column
 * @param {"en" | "ja"} [locale] - Language of the error (DD-111)
 * @returns {{ kind: "step" | "lane", name: string, line: number, column: number, endColumn: number } | { error: string } | null}
 *   The name and where it is written at the cursor; an error where the diagram has nothing to rename; null outside diagrams (Markdown text)
 */
export function renameTarget(text, languageId, line, column, locale = "en") {
  const w = wordsOf(locale);
  const at = diagramAt(text, languageId, line, column, locale);
  if (!at) return null;
  try {
    const named = namedAt(at.diagram.source, at.line, at.column, locale);
    if (!named) return { error: w.nothingToRename };
    const place = editInDocument(at.diagram, { ...named.at, text: "" });
    return { kind: named.kind, name: named.name, line: place.line, column: place.column, endColumn: place.endColumn };
  } catch (e) {
    if (!(e instanceof SwimlaneProcessingError)) throw e;
    return { error: fixFirst(w, e, at.diagram) };
  }
}

/**
 * The name at a place of a document for going to its definition and
 * finding its references (DD-112), as a rename finds it: a step by its lane
 * and name or by its id (DD-130), a lane by its alias. A diagram that does not parse is read as
 * the outline reads it, without the lines that stop the parse.
 *
 * @param {string} text - Document text
 * @param {string} languageId - "swimlane" or "markdown"
 * @param {number} line - 1-indexed
 * @param {number} column - 1-indexed
 * @param {"en" | "ja"} [locale] - VS Code's display language (DD-111)
 * @returns {{ named: NonNullable<ReturnType<typeof namedAt>>, diagram: ReturnType<typeof diagramsOf>[number] } | null}
 */
function nameAt(text, languageId, line, column, locale = "en") {
  const at = diagramAt(text, languageId, line, column, locale);
  if (!at) return null;
  let source = at.diagram.source;
  try {
    parse(source);
  } catch (e) {
    if (!(e instanceof SwimlaneProcessingError)) throw e;
    source = readable(source.split(/\r?\n/))?.source ?? null;
  }
  const named = source === null ? null : namedAt(source, at.line, at.column, locale, true);
  return named ? { named, diagram: at.diagram } : null;
}

/** A span of a diagram as a span of its document */
const spanInDocument = (diagram, span) => {
  const { text: _text, ...place } = editInDocument(diagram, { ...span, text: "" });
  return place;
};

/**
 * Where the step or lane at a place is defined (DD-112): a lane's alias in
 * its definition, a step's name where the step is first written.
 *
 * @param {string} text - Document text
 * @param {string} languageId - "swimlane" or "markdown"
 * @param {number} line - 1-indexed
 * @param {number} column - 1-indexed
 * @param {"en" | "ja"} [locale] - VS Code's display language (DD-111)
 * @returns {{ line: number, column: number, endLine: number, endColumn: number } | null} Null where no step or lane is named
 */
export function definitionAt(text, languageId, line, column, locale = "en") {
  const found = nameAt(text, languageId, line, column, locale);
  return found ? spanInDocument(found.diagram, found.named.first) : null;
}

/**
 * Every place the step or lane at a place is written (DD-112), in the
 * order of the text: the places a rename changes, and those that have only
 * the step's id (DD-130). A lane is written in its
 * definition, before its steps, and on the line of its group.
 *
 * @param {string} text - Document text
 * @param {string} languageId - "swimlane" or "markdown"
 * @param {number} line - 1-indexed
 * @param {number} column - 1-indexed
 * @param {boolean} [withDefinition] - Also where it is defined (VS Code's `includeDeclaration`)
 * @param {"en" | "ja"} [locale] - VS Code's display language (DD-111)
 * @returns {{ line: number, column: number, endLine: number, endColumn: number }[] | null} Null where no step or lane is named
 */
export function referencesAt(text, languageId, line, column, withDefinition = true, locale = "en") {
  const found = nameAt(text, languageId, line, column, locale);
  if (!found) return null;
  const { spans, ids = [], first } = found.named;
  const same = (a, b) => a.line === b.line && a.column === b.column;
  return [...spans, ...ids]
    .filter((s) => withDefinition || !same(s, first))
    .sort((a, b) => a.line - b.line || a.column - b.column)
    .map((s) => spanInDocument(found.diagram, s));
}

/**
 * The edits that rename a step, or a lane's alias, everywhere it is written
 * in its diagram (DD-070). The rename is refused unless the diagram stays
 * what it was with only that name changed: a name that another step in one
 * of its lanes has, or that would be read as an arrow, a comment, or a
 * shape, gives an error instead.
 *
 * @param {string} text - Document text
 * @param {string} languageId - "swimlane" or "markdown"
 * @param {number} line
 * @param {number} column
 * @param {string} newName
 * @param {"en" | "ja"} [locale] - Language of the error (DD-111)
 * @returns {{ edits: { line: number, column: number, endLine: number, endColumn: number, text: string }[] } | { error: string }}
 */
export function renameEdits(text, languageId, line, column, newName, locale = "en") {
  const w = wordsOf(locale);
  const at = diagramAt(text, languageId, line, column, locale);
  const name = newName.trim();
  let named = null;
  try {
    named = at ? namedAt(at.diagram.source, at.line, at.column, locale) : null;
  } catch (e) {
    if (!(e instanceof SwimlaneProcessingError)) throw e;
    return { error: fixFirst(w, e, at.diagram) };
  }
  if (!named) return { error: w.nothingToRename };
  if (name === "") return { error: w.emptyName };
  if (name === named.name) return { edits: [] };
  const { parsed } = named;
  let expected;
  if (named.kind === "lane") {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) return { error: w.aliasForm };
    if (parsed.lanes.some((l) => l.alias === name)) return { error: w.aliasUsed(name) };
    const id = (old) => (old.startsWith(`${named.name}:`) ? `${name}${old.slice(named.name.length)}` : old);
    expected = {
      ...parsed,
      lanes: parsed.lanes.map((l) => (l.alias === named.name ? { ...l, alias: name } : l)),
      nodes: parsed.nodes.map((n) => {
        const own = n.lane === named.name ? { ...n, id: id(n.id), lane: name } : n;
        return n.lanes?.includes(named.name) ? { ...own, lanes: n.lanes.map((alias) => (alias === named.name ? name : alias)) } : own;
      }),
      edges: parsed.edges.map((e) => ({ ...e, from: id(e.from), to: id(e.to) })),
      ...(parsed.groups ? { groups: parsed.groups.map((g) => ({ ...g, lanes: g.lanes.map((alias) => (alias === named.name ? name : alias)) })) } : {}),
    };
  } else {
    const renamed = `${named.node.lane}:${name}`;
    // A name is one step's in each of its lanes, also where one of the two lies across lanes (DD-124)
    const lanesOf = (n) => n.lanes ?? [n.lane];
    const own = lanesOf(named.node);
    for (const n of parsed.nodes) {
      const shared = n.id !== named.node.id && n.label === name ? own.find((alias) => lanesOf(n).includes(alias)) : undefined;
      if (shared !== undefined) return { error: w.stepUsed(shared, name) };
    }
    const id = (old) => (old === named.node.id ? renamed : old);
    expected = {
      ...parsed,
      nodes: parsed.nodes.map((n) => (n.id === named.node.id ? { ...n, id: renamed, label: name } : n)),
      edges: parsed.edges.map((e) => ({ ...e, from: id(e.from), to: id(e.to) })),
    };
  }
  const edits = named.spans.map((span) => ({ ...span, text: name }));
  let after = null;
  try {
    after = parse(applyEdits(at.diagram.source, edits));
  } catch (e) {
    if (!(e instanceof SwimlaneProcessingError)) throw e;
  }
  if (JSON.stringify(after) !== JSON.stringify(expected)) {
    return { error: named.kind === "lane" ? w.notAlias(name) : w.notOneName(name) };
  }
  return { edits: edits.map((edit) => editInDocument(at.diagram, edit)) };
}

/**
 * Quick fixes for problems that {@link diagnosticsFor} reported (DD-070):
 * the fixes of the check's findings (`checkFixes`), as edits of the
 * document. Parse errors have none.
 *
 * @param {string} text - Document text
 * @param {string} languageId - "swimlane" or "markdown"
 * @param {{ line: number, column: number, code: string }[]} problems - Problems as reported, 1-indexed
 * @param {"en" | "ja"} [locale] - Language of the titles (DD-106)
 * @returns {{ line: number, column: number, code: string, title: string, preferred: boolean, edits: { line: number, column: number, endLine: number, endColumn: number, text: string }[] }[]}
 */
export function quickFixes(text, languageId, problems, locale = "en") {
  const fixes = [];
  for (const diagram of diagramsOf(text, languageId)) {
    let findings;
    try {
      findings = checkDiagram(diagram.source, { locale });
    } catch (e) {
      if (e instanceof SwimlaneProcessingError) continue;
      throw e;
    }
    for (const finding of findings) {
      const place = toDocument(diagram, finding.line ?? 1, finding.column ?? 1);
      if (!problems.some((p) => p.line === place.line && p.column === place.column && p.code === finding.kind)) continue;
      for (const fix of checkFixes(diagram.source, finding, { locale })) {
        fixes.push({ ...place, code: finding.kind, title: fix.title, preferred: fix.preferred === true, edits: fix.edits.map((edit) => editInDocument(diagram, edit)) });
      }
    }
  }
  return fixes;
}

// --- Files to save (DD-070) ----------------------------------------------------

/** The largest side and area of a canvas that every Chromium draws */
const PNG_MAX_SIDE = 16384;
const PNG_MAX_AREA = 8192 * 8192;

/**
 * The name of the file a diagram is saved as: the document's name with
 * another extension.
 *
 * @param {string} path - The document's path or name
 * @param {"svg" | "png"} format
 * @returns {string}
 */
export function exportName(path, format) {
  const name = path.split(/[\\/]/).pop() || "diagram";
  return `${name.replace(/\.[^.]+$/, "") || "diagram"}.${format}`;
}

/**
 * The file to save for a diagram (DD-070). The SVG is what `suiren
 * file.swim --locale en` writes (`--locale ja` where VS Code is in Japanese):
 * the title is the file's name, and the theme "auto" follows the reader's
 * light or dark mode. A PNG has one look (light,
 * unless the theme is dark) and is drawn by the preview from the SVG given
 * here, at the pixel density asked for or the largest that a canvas takes.
 *
 * @param {string} source - The .swim file's text
 * @param {"svg" | "png"} format
 * @param {import("../dist/index.js").RenderOptions & { pngScale?: number, lineAnchors?: boolean }} [options] - Layout and render options; `title`, `theme`, and `pngScale` matter here
 * @returns {{ svg: string, width: number, height: number, scale: number, background: string } | { error: { message: string, line: number, column: number } }}
 */
export function exportFile(source, format, options = {}) {
  const { pngScale = 2, interactive: _interactive, lineAnchors: _anchors, ...rest } = options;
  const theme = format === "png" && rest.theme !== "dark" ? "light" : rest.theme ?? "auto";
  try {
    const result = layout(parse(source, { locale: rest.locale }), rest);
    const svg = renderLayout(result, { ...rest, theme });
    // The size of the whole drawing, as the file says: with what lies left of or above the lanes (phases, a title, DD-081) and the legend
    const [width, height] = /\bwidth="([\d.]+)" height="([\d.]+)"/.exec(svg).slice(1).map(Number);
    const scale = Math.max(0.1, Math.min(pngScale, PNG_MAX_SIDE / width, PNG_MAX_SIDE / height, Math.sqrt(PNG_MAX_AREA / (width * height))));
    return { svg, width, height, scale, background: (theme === "dark" ? DARK_COLORS : DEFAULT_COLORS).laneFill };
  } catch (e) {
    if (!(e instanceof SwimlaneProcessingError)) throw e;
    return { error: { message: e.message, line: e.line ?? 1, column: e.column ?? 1 } };
  }
}

/**
 * The bytes of a PNG that a canvas gave as a data URL.
 *
 * @param {unknown} url - canvas.toDataURL("image/png")
 * @returns {Uint8Array | null} The file's bytes; null when this is no PNG (a canvas too large gives "data:,")
 */
export function pngBytes(url) {
  const match = typeof url === "string" ? /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/.exec(url) : null;
  if (!match) return null;
  const bytes = Uint8Array.from(atob(match[1]), (c) => c.charCodeAt(0));
  // Every PNG starts with these eight bytes
  return [137, 80, 78, 71, 13, 10, 26, 10].every((b, i) => bytes[i] === b) ? bytes : null;
}

// --- The difference from the last commit (DD-100) ----------------------------

/**
 * The difference between two versions of a diagram as `suiren diff` gives
 * it (DD-090): the drawing of their union, and the changes in words.
 *
 * @param {string} oldSource - The earlier version (the last commit's)
 * @param {string} newSource - The version in the editor
 * @param {import("../dist/index.js").DiffRenderOptions & { oldName?: string, newName?: string, lineAnchors?: boolean }} [options] - Layout and render options (`theme`, `locale`, `defaultMode`, `title`), and how the two versions are named in places (`oldName`, `newName`)
 * @returns {{ svg: string, text: string, background: string } | { error: { message: string, line: number, column: number, version: "old" | "new" } }}
 */
export function changesOf(oldSource, newSource, options = {}) {
  const { oldName = "old", newName = "new", interactive: _interactive, lineAnchors: _anchors, ...rest } = options;
  try {
    const diff = diffDiagrams(oldSource, newSource, { locale: rest.locale });
    // No script runs in the page of the difference: a drawing without one
    const svg = renderDiff(oldSource, newSource, { ...rest, interactive: false });
    // The colors behind the drawing, so its title and legend stay legible whatever VS Code's own colors are
    const background = (rest.theme === "dark" ? DARK_COLORS : DEFAULT_COLORS).laneFill;
    return { svg, text: diffText(diff, { locale: rest.locale, oldName, newName }), background };
  } catch (e) {
    if (!(e instanceof SwimlaneProcessingError)) throw e;
    return { error: { message: e.message, line: e.line ?? 1, column: e.column ?? 1, version: e.details?.version === "old" ? "old" : "new" } };
  }
}

/**
 * The page of the difference from the last commit: the changes in words
 * above the drawing. It runs no script, so its content security policy
 * allows inline styles alone (the drawing's own style sheet).
 *
 * @param {object} page
 * @param {string} page.svg - The drawing, from {@link changesOf}
 * @param {string} page.text - The changes in words, from {@link changesOf}
 * @param {string} [page.background] - The color behind the drawing, from {@link changesOf}
 * @param {string} [page.lang] - Language of the page ("en" or "ja")
 * @returns {string} HTML
 */
export function changesPage({ svg, text, background = "transparent", lang = "en" }) {
  return `<!DOCTYPE html>
<html lang="${escapeHtml(lang)}">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline';">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  body { margin: 0; padding: 8px 12px; background: var(--vscode-editor-background); color: var(--vscode-editor-foreground); font-family: var(--vscode-font-family); }
  #changes { margin: 0 0 12px; font-family: var(--vscode-editor-font-family, monospace); font-size: var(--vscode-editor-font-size, 13px); white-space: pre-wrap; overflow-wrap: anywhere; }
  #diagram { overflow: auto; padding: 8px; background: ${escapeHtml(background)}; }
  #diagram > svg { display: block; max-width: none; }
</style>
</head>
<body>
<pre id="changes">${escapeHtml(text)}</pre>
<div id="diagram">${svg}</div>
</body>
</html>
`;
}

// --- Drawing in the extension host (DD-163) ------------------------------------

/**
 * The largest diagram, and the most routing work, of a ```swimlane block in
 * VS Code's Markdown preview (DD-163): the `limits` of the library. Those
 * blocks are drawn in the extension host, which every extension of the
 * window shares and where a drawing cannot be stopped; without limits 4 kB
 * of text keep it busy for a quarter of a minute. A block over them shows
 * an error and its source. Every example of the repository but the
 * 1000-part machine is drawn within them, unchanged, and a text over the
 * routing work is refused after about a quarter of a second. The playground
 * has the same limits for a diagram that comes by a link
 * (examples/browser-share.js); test/vscode.test.js keeps the two alike.
 */
export const MARKDOWN_LIMITS = Object.freeze({ lanes: 40, nodes: 300, edges: 300, work: 400_000 });

// --- Drawing off the thread (DD-070) -------------------------------------------

/**
 * Draws what a preview or a saved file needs. This is the work of the
 * render worker (render-worker.cjs); an error that is no mistake in the
 * diagram is reported like one, so the preview can show it.
 *
 * @param {{ kind?: "preview" | "svg" | "png" | "diff", text: string, old?: string, options: object }} job
 * @returns {object} For a preview: `{ rendered, steps }`; for a file: what {@link exportFile} returns;
 *   for a difference: what {@link changesOf} returns
 */
export function draw(job) {
  try {
    if (job.kind === "diff") return changesOf(job.old, job.text, job.options);
    if (job.kind === "svg" || job.kind === "png") return exportFile(job.text, job.kind, job.options);
    return { rendered: renderDiagram(job.text, job.options), steps: previewSteps(job.text) };
  } catch (e) {
    const error = { message: `Suiren could not draw this: ${e instanceof Error ? e.message : String(e)}`, line: 1, column: 1 };
    return job.kind === "preview" || job.kind === undefined ? { rendered: { error }, steps: null } : { error };
  }
}

/**
 * What stands in the place of a drawing that was stopped because it took
 * longer than its time (DD-164): an error as {@link draw} reports one, in
 * the language of the job.
 *
 * @param {{ kind?: "preview" | "svg" | "png" | "diff", options?: { locale?: string } }} job
 * @param {number} timeLimit - The time the drawing had, in milliseconds
 * @returns {object} For a preview: `{ rendered: { error }, steps: null }`; for a file or a difference: `{ error }`
 */
export function drawStopped(job, timeLimit) {
  const error = { message: wordsOf(job.options?.locale).tooLong(timeLimit / 1000), line: 1, column: 1 };
  return job.kind === "preview" || job.kind === undefined ? { rendered: { error }, steps: null } : { error };
}

/**
 * A queue that draws on another thread, one job at a time (DD-070), so
 * the extension host stays free while a large diagram is laid out.
 * - The latest request under a key wins: one that waits is replaced, and
 *   one that is being drawn is stopped with its worker, since the text it
 *   draws is out of date. Their `done` is never called.
 * - A request that is cancelled while it is drawn is stopped with its
 *   worker as well, and the next one starts (DD-164).
 * - With a `timeLimit`, a drawing that takes longer is stopped the same
 *   way, and its `done` gets what {@link drawStopped} says. What is drawn
 *   here, without a worker, cannot be stopped.
 * - Without a worker (it cannot start, or it failed), jobs are drawn here,
 *   and `failed` is told why, once.
 * `done` is always called later, never inside `request`.
 *
 * @param {object} host
 * @param {() => { postMessage(message: unknown): void, terminate(): unknown, on(event: string, listener: (value: any) => void): unknown }} host.start
 *   Starts a worker (a worker_threads Worker running render-worker.cjs) that answers `{ id, job }` with `{ id, result }`
 * @param {(job: any) => any} host.draw - Draws here: {@link draw}
 * @param {(reason: string) => void} [host.failed] - Told when the worker is given up
 * @param {number} [host.timeLimit] - The longest that one drawing on the worker may take, in milliseconds; without it, as long as it needs
 * @returns {{ request(key: string, job: unknown, done: (result: any) => void): void, cancel(key: string): void, dispose(): void, readonly threaded: boolean }}
 */
export function createRenderQueue({ start, draw: drawHere, failed = () => {}, timeLimit = Infinity }) {
  let worker = null;
  let broken = false;
  let disposed = false;
  let running = null;
  let ids = 0;
  /** The request that counts under each key: only its `done` is called */
  const latest = new Map();
  /** Jobs that wait for the worker, by key, in the order they were first asked for */
  const waiting = new Map();

  const finish = (entry, result) => {
    if (disposed || latest.get(entry.key) !== entry) return;
    latest.delete(entry.key);
    entry.done(result);
  };
  const stop = () => {
    const old = worker;
    clearTimeout(running?.timer);
    worker = null;
    running = null;
    // A stopped worker's last words are not for the queue (its listeners check who is asking)
    if (old) void old.terminate();
  };
  /** The worker failed: what it was drawing, and everything after, is drawn here */
  const fail = (from, reason) => {
    if (from !== worker) return;
    const lost = running?.entry;
    broken = true;
    stop();
    failed(reason);
    if (lost && latest.get(lost.key) === lost && !waiting.has(lost.key)) {
      // It keeps its turn, before the jobs that wait
      const rest = [...waiting];
      waiting.clear();
      waiting.set(lost.key, lost);
      for (const [key, entry] of rest) waiting.set(key, entry);
    }
    next();
  };
  const next = () => {
    while (!disposed && !running && waiting.size > 0) {
      const [key, entry] = waiting.entries().next().value;
      waiting.delete(key);
      if (!broken && !worker) {
        try {
          const started = start();
          worker = started;
          started.on("message", (message) => {
            if (started !== worker || !running || message?.id !== running.id) return;
            const finished = running.entry;
            clearTimeout(running.timer);
            running = null;
            finish(finished, message.result);
            next();
          });
          started.on("error", (e) => fail(started, `it failed: ${e instanceof Error ? e.message : String(e)}`));
          started.on("exit", (code) => fail(started, `it ended (code ${code})`));
        } catch (e) {
          broken = true;
          worker = null;
          failed(`it did not start: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
      if (broken) {
        queueMicrotask(() => finish(entry, drawHere(entry.job)));
        continue;
      }
      const turn = { key, entry, id: ++ids, timer: undefined };
      running = turn;
      if (timeLimit < Infinity) {
        // Over its time: stopped with its worker, and answered so; the next job gets a new worker
        turn.timer = setTimeout(() => {
          if (running !== turn) return;
          stop();
          finish(entry, drawStopped(entry.job, timeLimit));
          next();
        }, timeLimit);
        turn.timer.unref?.();
      }
      worker.postMessage({ id: turn.id, job: entry.job });
    }
  };

  return {
    request(key, job, done) {
      if (disposed) return;
      const entry = { key, job, done };
      latest.set(key, entry);
      // What is being drawn under this key is out of date: stop it
      if (running?.key === key) stop();
      waiting.set(key, entry);
      next();
    },
    cancel(key) {
      latest.delete(key);
      waiting.delete(key);
      // Nobody waits for what is being drawn under this key: stop it, and go on with the next
      if (running?.key === key) {
        stop();
        next();
      }
    },
    dispose() {
      disposed = true;
      latest.clear();
      waiting.clear();
      stop();
    },
    get threaded() {
      return !broken;
    },
  };
}
