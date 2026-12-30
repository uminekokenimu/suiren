/**
 * Tests for the VS Code extension (DD-052, DD-053): vscode/extension.cjs
 * with a fake `vscode` module (test/fake-vscode.js). The Markdown part runs
 * in markdown-it set up as VS Code's Markdown preview sets it up (HTML on,
 * `data-line` on every block). The webviews themselves, with their content
 * security policies and scripts, are checked in Chromium by the visual check.
 */

import { describe, it, before, afterEach } from "node:test";
import assert from "node:assert";
import { readFileSync } from "node:fs";
import MarkdownIt from "markdown-it";
import { prepareExtension } from "../vscode/prepare.mjs";
import { createFakeVscode, loadExtension } from "./fake-vscode.js";

/** markdown-it as VS Code's preview makes it (markdownEngine.ts, pluginSourceMap) */
function previewEngine() {
  const md = new MarkdownIt({ html: true });
  md.core.ruler.push("source_map_data_attribute", (state) => {
    for (const token of state.tokens) {
      if (token.map && token.type !== "inline") {
        token.attrSet("data-line", String(token.map[0]));
        token.attrJoin("class", "code-line");
        token.attrJoin("dir", "auto");
      }
    }
  });
  return md;
}

const DOC = "# Flow\n\n```swimlane order\n# Order\nC = Customer\nS = Sales\nC: (Order) --> S: Ship\n```\n\n```js\nlet x;\n```\n";
const SWIM = "swimlane\n# Order flow\nC = Customer\nS = Sales\nC: (Order) --> S: <In stock?> --yes--> S: Ship --> C: ((Received))\nS: <In stock?> --no--> C: ((Backorder))\nlink S: Ship = shipping.svg\n";

/**
 * A short text that takes long to draw: arrows between some hundred steps of
 * eight lanes, in no order. 200 of them are 4 kB and take many seconds.
 */
const fan = (arrows) => [...Array.from({ length: 8 }, (_, i) => `L${i} = L`), ...Array.from({ length: arrows }, (_, i) => `L${i % 8}: ${(i * 31) % 400} --> L${(i * 5) % 8}: ${(i * 17) % 400}`)].join("\n");

/** What the tests' extensions registered: disposed after each test, with their worker threads */
const running = [];

/** Starts the extension with a fresh fake */
async function start(options) {
  const fake = createFakeVscode(options);
  const extension = loadExtension(fake);
  const subscriptions = [];
  running.push(subscriptions);
  const api = await extension.activate({ subscriptions, extensionUri: fake.vscode.Uri.file("/ext") });
  return { fake, extension, api, subscriptions };
}

/** A drawing sent to a preview (they are made on a worker thread and arrive later, DD-070) */
const isUpdate = (message) => message.type === "update";
/** The drawings a preview has been sent so far */
const updates = (panel) => panel.webview.posted.filter(isUpdate);

before(() => prepareExtension());
afterEach(() => {
  for (const subscriptions of running.splice(0)) for (const s of subscriptions) s.dispose?.();
});

describe("VS Code extension: manifest (DD-052, DD-053)", () => {
  const manifest = JSON.parse(readFileSync(new URL("../vscode/package.json", import.meta.url), "utf8"));

  it("contributes the language, its grammars, and the Markdown preview plugin", () => {
    const c = manifest.contributes;
    assert.deepStrictEqual(c.languages, [{ id: "swimlane", aliases: ["Swimlane", "swimlane"], extensions: [".swim"], configuration: "./language-configuration.json" }]);
    assert.deepStrictEqual(c.grammars.map((g) => g.scopeName), ["source.swimlane", "markdown.swimlane.codeblock"]);
    assert.deepStrictEqual(c.grammars[1].injectTo, ["text.html.markdown"]);
    for (const g of c.grammars) assert.ok(readFileSync(new URL(`../vscode/${g.path}`, import.meta.url)).length > 0, g.path);
    assert.strictEqual(c["markdown.markdownItPlugins"], true);
    assert.deepStrictEqual(c["markdown.previewScripts"], ["./dist/preview.js"]);
  });

  it("contributes preview commands with a button, keys, and settings", () => {
    const c = manifest.contributes;
    const zoom = ["suiren.preview.zoomIn", "suiren.preview.zoomOut", "suiren.preview.resetZoom", "suiren.preview.zoomToFit", "suiren.preview.zoomToWidth"];
    assert.deepStrictEqual(c.commands.map((x) => x.command), ["suiren.showPreview", "suiren.showPreviewToSide", "suiren.saveAsSvg", "suiren.saveAsPng", "suiren.compareWithHead", ...zoom]);
    // Saving from a .swim editor or from its preview (DD-070)
    const saving = "editorLangId == swimlane || activeWebviewPanelId == 'suiren.preview'";
    assert.deepStrictEqual(c.menus["editor/title"], [
      { command: "suiren.showPreviewToSide", when: "editorLangId == swimlane", group: "navigation" },
      { command: "suiren.saveAsSvg", when: saving, group: "suiren@1" },
      { command: "suiren.saveAsPng", when: saving, group: "suiren@2" },
      // The changes since the last commit, from the same places (DD-100)
      { command: "suiren.compareWithHead", when: saving, group: "suiren@3" },
    ]);
    assert.ok(["suiren.saveAsSvg", "suiren.saveAsPng", "suiren.compareWithHead"].every((command) => c.menus.commandPalette.some((m) => m.command === command && m.when === saving)));
    // Zoom keys only while the preview has focus, so VS Code's own zoom keeps them elsewhere (DD-056)
    const previewFocused = "activeWebviewPanelId == 'suiren.preview'";
    for (const k of c.keybindings) assert.strictEqual(k.when, k.command.startsWith("suiren.preview.") ? previewFocused : "editorLangId == swimlane", k.command);
    assert.deepStrictEqual(c.keybindings.filter((k) => k.when === previewFocused).map((k) => k.key), ["ctrl+=", "ctrl+-", "ctrl+0"]);
    assert.ok(zoom.every((command) => c.menus.commandPalette.some((m) => m.command === command && m.when === previewFocused)));
    assert.deepStrictEqual(Object.keys(c.configuration.properties), [
      "suiren.mode",
      "suiren.theme",
      "suiren.interactive",
      "suiren.problems",
      "suiren.preview.scrollPreviewWithEditor",
      "suiren.preview.scrollEditorWithPreview",
      "suiren.preview.markEditorSelection",
      "suiren.export.pngScale",
    ]);
    // Enter starts a new line while completion offers names: most names typed are new (DD-070)
    assert.deepStrictEqual(c.configurationDefaults, { "[swimlane]": { "editor.acceptSuggestionOnEnter": "off" } });
    assert.deepStrictEqual(manifest.activationEvents, ["onLanguage:swimlane", "onLanguage:markdown", "onWebviewPanel:suiren.preview"]);
    const root = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
    assert.strictEqual(manifest.version, root.version);
  });

  it("keeps the build helpers out of the package", () => {
    const ignored = readFileSync(new URL("../vscode/.vscodeignore", import.meta.url), "utf8").split("\n");
    assert.ok(ignored.includes("prepare.mjs") && ignored.includes("webview-main.js") && ignored.includes("preview-main.js") && ignored.includes("zoom.js"));
    assert.ok(!ignored.includes("swim.mjs") && !ignored.includes("render-worker.cjs"));
  });
});

describe("VS Code extension: Markdown preview (DD-052)", () => {
  it("draws swimlane blocks and keeps the line for scroll sync", async () => {
    const { api } = await start();
    const html = api.extendMarkdownIt(previewEngine()).render(DOC);
    assert.match(html, /<div class="suiren-diagram-block code-line" data-line="2" dir="auto" style="position: relative" data-suiren-lines="\{&quot;6&quot;:\[&quot;C:Order&quot;,&quot;S:Ship&quot;\]\}">/);
    // Full height, with an anchor at the step line that VS Code's scroll sync finds (DD-055)
    assert.match(html, /<div class="suiren-scroll" id="[\w-]+-box" style="overflow: auto; max-height: none">/);
    assert.match(html, /<span class="suiren-line-anchor code-line" data-line="6" aria-hidden="true" style="position: absolute; left: 0; top: 22px; width: 1px; height: 1px; pointer-events: none"><\/span>/);
    assert.match(html, /<title id="suiren-order-title">Order<\/title>/);
    assert.match(html, /tabindex="0"/);
    assert.match(html, /<pre><code data-line="9" class="code-line language-js" dir="auto">/);
    assert.doesNotMatch(html, /data-mode=/);
  });

  it("puts the line on the error message of a broken block", async () => {
    const { api } = await start();
    const html = api.extendMarkdownIt(previewEngine()).render("text\n\n```swimlane\nC = Customer\nC: x --> Q: y\n```\n");
    assert.match(html, /<p class="suiren-error code-line" data-line="2" dir="auto"><strong>Swimlane diagram error<\/strong> \(line 5, column 10\)/);
  });

  it("draws a block within limits, since the blocks are drawn in the extension host (DD-163)", async () => {
    const { api, extension } = await start();
    const swim = await import("../vscode/swim.mjs");
    const md = api.extendMarkdownIt(previewEngine());
    // Short texts that would take many seconds: over the routing work, and over the number of arrows
    for (const arrows of [200, 2200]) {
      const began = performance.now();
      const html = md.render(`\`\`\`swimlane\n${fan(arrows)}\n\`\`\`\n\n${DOC}`);
      const took = performance.now() - began;
      assert.match(html, /<p class="suiren-error[^>]*><strong>Swimlane diagram error<\/strong>[^<]*limit/, `${arrows} arrows: the error`);
      assert.match(html, /<pre><code class="language-swimlane">L0 = L\n/, `${arrows} arrows: the source`);
      assert.match(html, /<title id="suiren-order-title">Order<\/title>/, "the block after it is drawn");
      assert.ok(took < 3000, `${arrows} arrows: refused after ${Math.round(took)} ms`);
    }
    // The same limits as for a diagram that comes to the playground by a link
    assert.deepStrictEqual(swim.MARKDOWN_LIMITS, (await import("../examples/browser-share.js")).LINK_LIMITS);
    // The preview of a .swim file is drawn on a worker thread, and takes a diagram of any size
    assert.strictEqual(extension.settings().limits, undefined);
  });

  it("follows VS Code's color theme, not the operating system's (DD-053)", async () => {
    const { api, extension, fake } = await start({ themeKind: 2 });
    const md = api.extendMarkdownIt(previewEngine());
    assert.match(md.render(DOC), /suiren-theme-dark/);
    for (const [kind, theme] of [[1, "light"], [2, "dark"], [3, "dark"], [4, "light"]]) {
      fake.state.themeKind = kind;
      assert.strictEqual(extension.settings().theme, theme, `kind ${kind}`);
    }
    fake.state.config.theme = "dark";
    assert.strictEqual(extension.settings().theme, "dark");
    // A theme change refreshes open previews
    fake.state.executed.length = 0;
    fake.changeTheme(1);
    assert.deepStrictEqual(fake.state.executed, [["markdown.preview.refresh"]]);
  });

  it("applies changed settings on the next render, and refreshes the preview", async () => {
    const { api, fake } = await start();
    const md = api.extendMarkdownIt(previewEngine());
    fake.changeConfig({ mode: "screen", theme: "dark", interactive: false });
    const html = md.render(DOC);
    assert.match(html, /data-mode="screen"/);
    assert.match(html, /suiren-theme-dark/);
    assert.doesNotMatch(html, /tabindex/);
    assert.ok(fake.state.executed.some(([c]) => c === "markdown.preview.refresh"));
    // A mode in the block's first line wins over the setting
    fake.state.config.mode = "overview";
    assert.match(md.render("```swimlane\nswimlane screen\nC = Customer\nC: x\n```\n"), /data-mode="screen"/);
  });

  it("writes screen reader text in the editor's language", async () => {
    const { api, extension, fake } = await start({ language: "ja" });
    assert.strictEqual(extension.settings().locale, "ja");
    assert.match(api.extendMarkdownIt(previewEngine()).render(DOC), /lang="ja"/);
    // and the errors of the Markdown preview (DD-106)
    assert.match(api.extendMarkdownIt(previewEngine()).render("```swimlane\nA = One\nA: x --> Q: y\n```\n"), /<strong>スイムレーン図のエラー<\/strong>（3 行 10 列）：ステップ/);
    fake.state.language = "en";
    assert.strictEqual(extension.settings().locale, "en");
  });

  it("builds the preview scripts as classic scripts from suiren/interactive", () => {
    for (const name of ["preview.js", "webview.js"]) {
      const script = readFileSync(new URL(`../vscode/dist/${name}`, import.meta.url), "utf8");
      assert.doesNotMatch(script, /^\s*(export|import)\s/m, name);
      assert.match(script, /\n\}\)\(\);\n$/, name);
      assert.doesNotThrow(() => new Function(script), name);
    }
    const preview = readFileSync(new URL("../vscode/dist/preview.js", import.meta.url), "utf8");
    const webview = readFileSync(new URL("../vscode/dist/webview.js", import.meta.url), "utf8");
    assert.match(preview, /attachInteractions\(document\.body, \{\}\);/);
    assert.match(preview, /onDidChangeTextEditorSelection/);
    assert.match(webview, /acquireVsCodeApi\(\)/);
    // suiren's anchors are included in both (DD-055)
    for (const script of [preview, webview]) assert.match(script, /function increasingAnchors\(anchors, position\)/);
    // and the zoom both previews share (DD-094); the Markdown preview places its anchors again
    for (const script of [preview, webview]) assert.ok(script.includes(readFileSync(new URL("../vscode/zoom.js", import.meta.url), "utf8").trimEnd()));
    assert.match(preview, /function placeAnchors\(block, scale\)/);
  });
});

describe("VS Code extension: zoom of the Markdown preview (DD-094)", () => {
  const zoom = new Function(`${readFileSync(new URL("../vscode/zoom.js", import.meta.url), "utf8")}\nreturn { ZOOM_MIN, ZOOM_MAX, ZOOM_STEP, ZOOM_WORDS };`)();

  it("has the limits and the step of the .swim preview, from one place", () => {
    assert.deepStrictEqual([zoom.ZOOM_MIN, zoom.ZOOM_MAX, zoom.ZOOM_STEP], [0.1, 4, 1.25]);
    for (const name of ["webview-main.js", "preview-main.js"]) {
      assert.doesNotMatch(readFileSync(new URL(`../vscode/${name}`, import.meta.url), "utf8"), /const ZOOM_(MIN|MAX|STEP)\b/, name);
    }
  });

  it("names its buttons with the words of the .swim preview's buttons, in both languages", async () => {
    const swim = await import("../vscode/swim.mjs");
    for (const lang of ["en", "ja"]) {
      const w = zoom.ZOOM_WORDS[lang];
      const page = swim.previewPage({ cspSource: "x", nonce: "n", scriptUri: "x/webview.js", uri: "file:///a.swim", lang });
      assert.ok(page.includes(`<div id="zoom" role="toolbar" aria-label="${w.bar}">`), lang);
      for (const [action, text, title] of [["out", "−", w.out], ["reset", "100%", w.reset], ["in", "+", w.in], ["fit", w.fit, w.fitTitle], ["width", w.width, w.widthTitle]]) {
        assert.ok(page.includes(`data-zoom="${action}" title="${title}" aria-label="${title}">${text}</button>`), `${lang} ${action}`);
      }
    }
  });

  it("places the anchors again with the margin markdown.ts leaves above a row", () => {
    const margin = (file) => /const ANCHOR_MARGIN = (\d+);/.exec(readFileSync(new URL(file, import.meta.url), "utf8"))?.[1];
    assert.ok(margin("../src/markdown.ts"));
    assert.strictEqual(margin("../vscode/preview-main.js"), margin("../src/markdown.ts"));
  });
});

describe("VS Code extension: problems (DD-053)", () => {
  it("shows parse errors and the check's findings for .swim files as they change", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const { fake } = await start();
    const doc = fake.open("/w/flow.swim", "A = One\nB = Unused\nA: (Start) --> A: Kit --> A: ((Done))\nA: (Start) --> A: Ｋit\n");
    const items = fake.state.diagnostics.get(doc.uri.toString());
    assert.deepStrictEqual(
      items.map((d) => [d.severity, d.code, d.range.start.line, d.range.start.character]),
      [[1, "empty-lane", 1, 0], [1, "similar-names", 3, 15], [2, "no-way-out", 3, 15]]
    );
    assert.ok(items.every((d) => d.source === "suiren"));
    // An edit updates the problems after a short pause
    fake.edit(doc, "A = One\nA: x --> Q: y\n");
    assert.strictEqual(fake.state.diagnostics.get(doc.uri.toString()).length, 3);
    t.mock.timers.tick(300);
    const [error] = fake.state.diagnostics.get(doc.uri.toString());
    assert.deepStrictEqual([error.severity, error.code, error.range.start.line, error.range.start.character, error.range.end.character], [0, "ParseError", 1, 9, 13]);
    assert.match(error.message, /Undefined lane alias 'Q'/);
    fake.close(doc);
    assert.strictEqual(fake.state.diagnostics.get(doc.uri.toString()), undefined);
  });

  it("points into the swimlane blocks of Markdown files, indented ones too", async () => {
    const { fake } = await start();
    const doc = fake.open("/w/README.md", "# Doc\n\n- item\n\n  ```swimlane\n  A = One\n  A: x --> Q: y\n  ```\n");
    const [error] = fake.state.diagnostics.get(doc.uri.toString());
    assert.deepStrictEqual([error.range.start.line, error.range.start.character], [6, 11]);
    const plain = fake.open("/w/other.md", "# No diagrams\n");
    assert.deepStrictEqual(fake.state.diagnostics.get(plain.uri.toString()), []);
    const text = fake.open("/w/notes.txt", "A = One\nQ: x\n");
    assert.strictEqual(fake.state.diagnostics.get(text.uri.toString()), undefined);
  });

  it("shows the problems and the titles of their fixes in the editor's language (DD-106)", async () => {
    const { fake } = await start({ language: "ja" });
    const text = "A = One\nB = Unused\nA: (Start) --> A: Kit --> A: ((Done))\n";
    const doc = fake.open("/w/flow.swim", text);
    const [problem] = fake.state.diagnostics.get(doc.uri.toString());
    assert.deepStrictEqual([problem.code, problem.message], ["empty-lane", "レーン B（「Unused」）にステップがありません"]);
    const [{ provider }] = fake.state.codeActionProviders;
    assert.deepStrictEqual(provider.provideCodeActions(doc, problem.range, { diagnostics: [problem] }).map((a) => a.title), ["レーン B（「Unused」）を削除する"]);
    const broken = fake.open("/w/broken.swim", "A = One\nA: x --> Q: y\n");
    assert.strictEqual(fake.state.diagnostics.get(broken.uri.toString())[0].message, "ステップ「Q: y」のレーンの別名「Q」は定義されていません");
  });

  it("leaves out notes, or everything, as the setting says", async () => {
    const { fake } = await start({ config: { problems: "warnings" } });
    const doc = fake.open("/w/flow.swim", "A = One\nA: Begin --> A: End\n");
    assert.deepStrictEqual(fake.state.diagnostics.get(doc.uri.toString()), []);
    fake.changeConfig({ problems: "all" });
    assert.strictEqual(fake.state.diagnostics.get(doc.uri.toString()).length, 2);
    fake.changeConfig({ problems: "off" });
    assert.deepStrictEqual(fake.state.diagnostics.get(doc.uri.toString()), []);
  });
});

describe("VS Code extension: outline (DD-053)", () => {
  it("lists the lanes with their steps where they are written", async () => {
    const { fake } = await start();
    const doc = fake.open("/w/flow.swim", SWIM);
    const [{ selector, provider }] = fake.state.symbolProviders;
    assert.deepStrictEqual(selector, { language: "swimlane" });
    const symbols = provider.provideDocumentSymbols(doc);
    assert.deepStrictEqual(symbols.map((s) => [s.name, s.detail, s.range.start.line]), [["Customer", "C", 2], ["Sales", "S", 3]]);
    // The range is the statement; the selection is the name, not its lane (DD-112)
    const span = (r) => [r.start.line, r.start.character, r.end.line, r.end.character];
    assert.deepStrictEqual(
      symbols[1].children.map((s) => [s.name, s.detail, s.kind, span(s.range), span(s.selectionRange)]),
      [["In stock?", "decision", 16, [4, 0, 4, 66], [4, 19, 4, 28]], ["Ship", "", 23, [4, 0, 4, 66], [4, 42, 4, 46]]]
    );
    assert.deepStrictEqual([span(symbols[1].range), span(symbols[1].selectionRange)], [[3, 0, 3, 9], [3, 0, 3, 1]]);
    // While a line is unfinished the rest stays
    assert.deepStrictEqual(provider.provideDocumentSymbols({ getText: () => `${SWIM}S: Ship --> ` }).map((s) => s.children.length), [3, 2]);
    assert.deepStrictEqual(provider.provideDocumentSymbols({ getText: () => "Q: x" }), []);
  });

  it("names shapes in the display language and keeps a decision's kind (DD-111, DD-112)", async () => {
    const { fake } = await start({ language: "ja" });
    const [{ provider }] = fake.state.symbolProviders;
    const symbols = provider.provideDocumentSymbols(fake.open("/w/flow.swim", `${SWIM}S: Ship --> `));
    assert.deepStrictEqual(symbols[1].children.map((s) => [s.name, s.detail, s.kind]), [["In stock?", "分岐", 16], ["Ship", "", 23]]);
  });
});

describe("VS Code extension: preview of .swim files (DD-053)", () => {
  it("opens beside the editor with a strict content security policy", async () => {
    const { fake } = await start({ themeKind: 2 });
    fake.open("/w/flow.swim", SWIM, { active: true });
    await fake.vscode.commands.executeCommand("suiren.showPreviewToSide");
    const [panel] = fake.state.panels;
    assert.strictEqual(panel.viewType, "suiren.preview");
    assert.deepStrictEqual(panel.showOptions, { viewColumn: -2, preserveFocus: true });
    assert.strictEqual(panel.title, "Preview flow.swim");
    assert.deepStrictEqual(panel.webview.options.localResourceRoots.map((u) => u.path), ["/ext/dist"]);
    const html = panel.webview.html;
    const nonce = /script-src 'nonce-([A-Za-z0-9]{32})'/.exec(html)?.[1];
    assert.ok(nonce, "a nonce in the policy");
    assert.match(html, new RegExp(`<script nonce="${nonce}" src="vscode-webview-resource:/ext/dist/webview\\.js"></script>`));
    assert.match(html, /default-src 'none'/);
    assert.match(html, /<body data-uri="file:\/\/\/w\/flow\.swim" data-sync="\{&quot;fromEditor&quot;:true,&quot;toEditor&quot;:true,&quot;mark&quot;:true\}">/);
    // The page comes without the drawing; it is told that one is on its way, and gets it with the editor's place
    assert.doesNotMatch(html, /class="suiren-scroll"/);
    assert.deepStrictEqual(panel.webview.posted[0], { type: "drawing" });
    const { message } = await panel.sent(isUpdate);
    assert.match(message.html, /^<div class="suiren-scroll"/);
    assert.match(message.html, /suiren-theme-dark/);
    assert.deepStrictEqual([message.seq, message.error, message.top, message.cursor, message.column], [1, null, 0, 0, 0]);
    // The same document's preview is shown again instead of a second one
    await fake.vscode.commands.executeCommand("suiren.showPreviewToSide");
    assert.strictEqual(fake.state.panels.length, 1);
    assert.deepStrictEqual(panel.revealed, [{ column: -2, preserveFocus: true }]);
  });

  it("only previews .swim files", async () => {
    const { fake } = await start();
    fake.open("/w/README.md", "# x\n", { active: true });
    await fake.vscode.commands.executeCommand("suiren.showPreview");
    assert.strictEqual(fake.state.panels.length, 0);
    assert.match(fake.state.messages[0], /open a \.swim file/);
  });

  it("reports an error in the editor's language (DD-106)", async () => {
    const { fake } = await start({ language: "ja" });
    const doc = fake.open("/w/flow.swim", "A = One\nA: x --> Q: y\n", { active: true });
    await fake.vscode.commands.executeCommand("suiren.showPreview", doc.uri);
    const { message } = await fake.state.panels[0].sent(isUpdate);
    assert.strictEqual(message.errorText, "2 行 10 列：ステップ「Q: y」のレーンの別名「Q」は定義されていません");
  });

  it("updates in place as the file changes, and reports errors", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const { fake } = await start();
    const doc = fake.open("/w/flow.swim", SWIM, { active: true });
    await fake.vscode.commands.executeCommand("suiren.showPreview", doc.uri);
    const [panel] = fake.state.panels;
    await panel.sent(isUpdate);
    fake.edit(doc, SWIM.replace("Ship", "Ship goods"));
    fake.edit(doc, SWIM.replace("Ship", "Ship goods now"));
    t.mock.timers.tick(300);
    const { message: update, index } = await panel.sent(isUpdate, 2);
    assert.strictEqual(updates(panel).length, 2, "edits close together update once");
    assert.match(update.html, /Ship goods now/);
    assert.strictEqual(update.error, null);
    fake.edit(doc, "A = One\nA: x --> Q: y\n");
    t.mock.timers.tick(300);
    const { message: broken } = await panel.sent(isUpdate, index + 1);
    assert.strictEqual(broken.html, null);
    assert.deepStrictEqual(broken.error, { message: "Undefined lane alias 'Q' in node 'Q: y'", line: 2, column: 10 });
    assert.strictEqual(broken.errorText, "Line 2, column 10: Undefined lane alias 'Q' in node 'Q: y'");
    // Hidden, its page is thrown away; shown again, the new page gets the drawing the extension has
    panel.setVisible(false);
    const sent = panel.webview.posted.length;
    panel.setVisible(true);
    assert.strictEqual(panel.webview.posted.length, sent + 1);
    assert.deepStrictEqual(panel.webview.posted.at(-1), { ...broken });
    // and once more when the new page says that it runs: one of the two reaches it
    await panel.send({ type: "ready" });
    assert.strictEqual(panel.webview.posted.length, sent + 2);
    assert.deepStrictEqual(panel.webview.posted.at(-1), { ...broken });
    // Theme and settings changes redraw it
    fake.changeTheme(2);
    fake.edit(doc, SWIM);
    t.mock.timers.tick(300);
    assert.match((await panel.sent((m) => isUpdate(m) && m.html !== null, sent + 2)).message.html, /suiren-theme-dark/);
  });

  it("asks for one drawing after changes within the wait, which each change starts again", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const { fake } = await start();
    const doc = fake.open("/w/flow.swim", SWIM, { active: true });
    await fake.vscode.commands.executeCommand("suiren.showPreview", doc.uri);
    const [panel] = fake.state.panels;
    await panel.sent(isUpdate);
    // Every request to draw is told to the page at once
    const requests = () => panel.webview.posted.filter((m) => m.type === "drawing").length;
    const before = requests();
    fake.edit(doc, SWIM.replace("Ship", "Ship goods"));
    t.mock.timers.tick(100);
    fake.edit(doc, SWIM.replace("Ship", "Ship goods now"));
    t.mock.timers.tick(200);
    assert.strictEqual(requests(), before, "the wait runs from the last change");
    t.mock.timers.tick(100);
    assert.strictEqual(requests(), before + 1);
    assert.match((await panel.sent(isUpdate, 2)).message.html, /Ship goods now/);
  });

  it("draws on another thread, and never shows a drawing of a text that has changed", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const { fake } = await start();
    const doc = fake.open("/w/flow.swim", SWIM, { active: true });
    await fake.vscode.commands.executeCommand("suiren.showPreview", doc.uri);
    const [panel] = fake.state.panels;
    // The worker draws: without it the extension would draw here, and say so in the log
    const warn = t.mock.method(console, "warn", () => {});
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepStrictEqual(updates(panel), [], "the drawing is not made in this turn");
    await panel.sent(isUpdate);
    assert.deepStrictEqual(warn.mock.calls.map((c) => c.arguments[0]), []);
    // Three versions in a row: the drawings of the first two are stopped
    for (const name of ["One", "Two", "Three"]) {
      fake.edit(doc, SWIM.replace("Ship", `Ship ${name}`));
      t.mock.timers.tick(300);
    }
    await panel.sent((m) => isUpdate(m) && /Ship Three/.test(m.html));
    // A drawing told in advance, each time; then only the last one arrives
    assert.strictEqual(panel.webview.posted.filter((m) => m.type === "drawing").length, 4);
    assert.deepStrictEqual(updates(panel).map((m) => /Ship (One|Two|Three)/.exec(m.html)?.[1]), [undefined, "Three"]);
    assert.deepStrictEqual(updates(panel).map((m) => m.seq), [1, 2]);
  });

  it("forgets a drawing whose preview was closed", async () => {
    const { fake } = await start({ files: { "/w/other.swim": "A = One\nA: (S) --> A: ((E))\n" } });
    const doc = fake.open("/w/flow.swim", SWIM, { active: true });
    await fake.vscode.commands.executeCommand("suiren.showPreview", doc.uri);
    const [panel] = fake.state.panels;
    panel.dispose();
    // Drawings are made in turn: when another file's has arrived, this one's would have
    await fake.vscode.commands.executeCommand("suiren.showPreview", fake.vscode.Uri.file("/w/other.swim"));
    await fake.state.panels[1].sent(isUpdate);
    assert.deepStrictEqual(updates(panel), []);
    // A second preview of the file gets its own drawing
    await fake.vscode.commands.executeCommand("suiren.showPreview", doc.uri);
    assert.match((await fake.state.panels[2].sent(isUpdate)).message.html, /Received/);
    assert.deepStrictEqual(updates(panel), []);
  });

  it("selects a clicked step, or a clicked error, in the editor", async () => {
    const { fake } = await start();
    const doc = fake.open("/w/flow.swim", SWIM, { active: true });
    await fake.vscode.commands.executeCommand("suiren.showPreview");
    const [panel] = fake.state.panels;
    await panel.send({ type: "reveal", id: "S:In stock?" });
    const editor = fake.state.activeTextEditor;
    assert.deepStrictEqual([{ ...editor.selection.start }, { ...editor.selection.end }], [{ line: 4, character: 19 }, { line: 4, character: 28 }]);
    assert.ok(editor.revealed);
    await panel.send({ type: "revealPosition", line: 2, column: 3 });
    assert.deepStrictEqual({ ...editor.selection.start }, { line: 1, character: 2 });
    // A preview whose file is not shown opens it in the first column
    fake.state.visibleTextEditors.length = 0;
    await panel.send({ type: "reveal", id: "C:Received" });
    assert.strictEqual(fake.state.visibleTextEditors.length, 1);
    assert.strictEqual(fake.state.visibleTextEditors[0].document, doc);
  });

  it("follows links: a linked diagram's .swim source, other files, and web pages", async () => {
    const { fake } = await start({ files: { "/w/shipping.swim": "A = One\nA: x\n", "/w/notes.md": "# n\n" } });
    fake.open("/w/flow.swim", SWIM, { active: true });
    await fake.vscode.commands.executeCommand("suiren.showPreview");
    const [panel] = fake.state.panels;
    await panel.send({ type: "open", href: "shipping.svg" });
    assert.strictEqual(fake.state.panels.length, 2);
    assert.match(fake.state.panels[1].webview.html, /data-uri="file:\/\/\/w\/shipping\.swim"/);
    await panel.send({ type: "open", href: "notes.md#top" });
    assert.deepStrictEqual(fake.state.executed.at(-1).slice(0, 1), ["vscode.open"]);
    assert.strictEqual(fake.state.executed.at(-1)[1].path, "/w/notes.md");
    await panel.send({ type: "open", href: "https://example.com/x" });
    await panel.send({ type: "open", href: "javascript:alert(1)" });
    assert.deepStrictEqual(fake.state.external, ["https://example.com/x"]);
    await panel.send({ type: "open", href: "missing.svg" });
    assert.match(fake.state.messages.at(-1), /cannot find missing\.svg/);
  });

  it("opens no file outside the folders of the workspace, and says which one (DD-164)", async () => {
    const files = { "/w/repo/notes.md": "# n\n", "/w2/other.swim": "A = One\nA: x\n", "/w/secret.txt": "s", "/w/repo-private/x.md": "x", "/etc/passwd": "root" };
    const { fake } = await start({ files, folders: ["/w/repo", "/w2"] });
    fake.open("/w/repo/docs/flow.swim", SWIM, { active: true });
    await fake.vscode.commands.executeCommand("suiren.showPreview");
    const [panel] = fake.state.panels;
    const opened = () => fake.state.executed.filter((e) => e[0] === "vscode.open").map((e) => e[1].path);
    // Inside a folder, also through ".." and in another folder than the diagram's: as before
    await panel.send({ type: "open", href: "../notes.md" });
    await panel.send({ type: "open", href: "../../../w2/other.svg" });
    assert.deepStrictEqual(opened(), ["/w/repo/notes.md"]);
    assert.match(fake.state.panels[1].webview.html, /data-uri="file:\/\/\/w2\/other\.swim"/);
    assert.deepStrictEqual(fake.state.messages, []);
    // Outside every folder: not looked for, not opened, and the reader is told which path and why
    for (const href of ["../../secret.txt", "../../repo-private/x.md", "../../../etc/passwd", "../../../../../../etc/passwd#top", "../../other.svg"]) {
      await panel.send({ type: "open", href });
      assert.strictEqual(fake.state.messages.at(-1), `Suiren: ${href.replace(/#.*/, "")} was not opened: a link opens only files inside the folders that are open in VS Code`);
    }
    assert.deepStrictEqual(opened(), ["/w/repo/notes.md"]);
    assert.strictEqual(fake.state.panels.length, 2);
    assert.deepStrictEqual(fake.state.looked.filter((path) => !/^\/(w\/repo|w2)\//.test(path)), []);
    // Web pages and mail are no files
    await panel.send({ type: "open", href: "mailto:someone@example.com" });
    assert.deepStrictEqual(fake.state.external, ["mailto:someone@example.com"]);
  });

  it("opens no file from a diagram that was opened without a folder", async () => {
    const { fake } = await start({ files: { "/w/notes.md": "# n\n" }, folders: [] });
    fake.open("/w/flow.swim", SWIM, { active: true });
    await fake.vscode.commands.executeCommand("suiren.showPreview");
    await fake.state.panels[0].send({ type: "open", href: "notes.md" });
    assert.deepStrictEqual(fake.state.executed.filter((e) => e[0] === "vscode.open"), []);
    assert.match(fake.state.messages.at(-1), /^Suiren: notes\.md was not opened: /);
  });

  it("takes the nonce of its page from the cryptographic source of the platform", async (t) => {
    const { fake } = await start();
    const random = t.mock.method(Math, "random");
    const nonces = [];
    for (const name of ["a", "b"]) {
      fake.open(`/w/${name}.swim`, SWIM, { active: true });
      await fake.vscode.commands.executeCommand("suiren.showPreview");
      nonces.push(/script-src 'nonce-([0-9a-f]{32})'/.exec(fake.state.panels.at(-1).webview.html)?.[1]);
    }
    assert.strictEqual(random.mock.callCount(), 0, "Math.random() is no source for a nonce");
    assert.ok(nonces[0] && nonces[1] && nonces[0] !== nonces[1], `two pages, two nonces of 128 bits: ${nonces}`);
  });

  it("is restored after a reload from the state its page keeps", async () => {
    const { fake } = await start({ files: { "/w/flow.swim": SWIM } });
    const serializer = fake.state.serializers.get("suiren.preview");
    const panel = fake.vscode.window.createWebviewPanel("suiren.preview", "", 1, {});
    await serializer.deserializeWebviewPanel(panel, { uri: "file:///w/flow.swim" });
    assert.match(panel.webview.html, /<body data-uri="file:\/\/\/w\/flow\.swim"/);
    assert.match((await panel.sent(isUpdate)).message.html, /class="suiren-scroll"/);
    const lost = fake.vscode.window.createWebviewPanel("suiren.preview", "", 1, {});
    await serializer.deserializeWebviewPanel(lost, { uri: "file:///w/gone.swim" });
    assert.ok(lost.disposed);
    const empty = fake.vscode.window.createWebviewPanel("suiren.preview", "", 1, {});
    await serializer.deserializeWebviewPanel(empty, undefined);
    assert.ok(empty.disposed);
  });
});

describe("VS Code extension: zoom of the .swim preview (DD-056)", () => {
  it("sends the zoom commands to the preview in view, and nothing without one", async () => {
    const { fake } = await start();
    await fake.vscode.commands.executeCommand("suiren.preview.zoomIn");
    fake.open("/w/flow.swim", SWIM, { active: true });
    await fake.vscode.commands.executeCommand("suiren.showPreviewToSide");
    const [panel] = fake.state.panels;
    await panel.sent(isUpdate);
    for (const [command, action] of [["zoomIn", "in"], ["zoomOut", "out"], ["resetZoom", "reset"], ["zoomToFit", "fit"], ["zoomToWidth", "width"]]) {
      await fake.vscode.commands.executeCommand(`suiren.preview.${command}`);
      assert.deepStrictEqual(panel.webview.posted.at(-1), { type: "zoom", action });
    }
    panel.setVisible(false);
    const sent = panel.webview.posted.length;
    await fake.vscode.commands.executeCommand("suiren.preview.zoomIn");
    assert.strictEqual(panel.webview.posted.length, sent);
  });
});

describe("VS Code extension: the .swim preview follows the editor (DD-055)", () => {
  async function opened(config = {}) {
    const started = await start({ config });
    const { fake } = started;
    const doc = fake.open("/w/flow.swim", SWIM, { active: true });
    const editor = fake.state.activeTextEditor;
    await fake.vscode.commands.executeCommand("suiren.showPreviewToSide");
    const [panel] = fake.state.panels;
    await panel.sent(isUpdate);
    return { ...started, doc, editor, panel };
  }

  it("sends the editor's top line, with the cursor's line when it is on screen", async () => {
    const { fake, editor, panel } = await opened();
    fake.moveCursor(editor, 4, 20);
    assert.deepStrictEqual(panel.webview.posted.at(-1), { type: "cursor", line: 4, column: 20 });
    fake.scrollEditor(editor, 2);
    assert.deepStrictEqual(panel.webview.posted.at(-1), { type: "scrollToLine", line: 2, cursor: 4, column: 20 });
    fake.scrollEditor(editor, 10);
    assert.deepStrictEqual(panel.webview.posted.at(-1), { type: "scrollToLine", line: 10, cursor: null, column: 20 });
  });

  it("moves the editor when the preview is scrolled, without echoing it back", async () => {
    const { fake, editor, panel } = await opened();
    await panel.send({ type: "revealLine", line: 4.6 });
    assert.deepStrictEqual({ ...editor.revealed.start }, { line: 4, character: 0 });
    assert.strictEqual(editor.revealType, fake.vscode.TextEditorRevealType.AtTop);
    const sent = panel.webview.posted.length;
    fake.scrollEditor(editor, 4);
    assert.strictEqual(panel.webview.posted.length, sent, "the editor's scrolling caused by the preview is not sent back");
    await panel.send({ type: "revealLine", line: 999 });
    assert.strictEqual(editor.revealed.start.line, 7, "kept inside the document (8 lines, the last one empty)");
  });

  it("does neither when the settings say so", async () => {
    const { fake, editor, panel } = await opened({ "preview.scrollPreviewWithEditor": false, "preview.scrollEditorWithPreview": false });
    const sent = panel.webview.posted.length;
    fake.scrollEditor(editor, 3);
    assert.strictEqual(panel.webview.posted.length, sent);
    await panel.send({ type: "revealLine", line: 3 });
    assert.strictEqual(editor.revealed, null);
    assert.match(panel.webview.html, /data-sync="\{&quot;fromEditor&quot;:false,&quot;toEditor&quot;:false,&quot;mark&quot;:true\}"/);
    assert.deepStrictEqual(updates(panel)[0].sync, { fromEditor: false, toEditor: false, mark: true });
  });

  it("sends the steps by line and the cursor with every update", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const { fake, doc, editor, panel } = await opened();
    fake.moveCursor(editor, 5, 3);
    fake.scrollEditor(editor, 2);
    fake.edit(doc, SWIM.replaceAll("Ship", "Ship now"));
    t.mock.timers.tick(300);
    const { message: update, index } = await panel.sent(isUpdate, panel.webview.posted.length);
    // The editor's top line too: a page that draws for the first time goes there
    assert.deepStrictEqual([update.top, update.cursor, update.column], [2, 5, 3]);
    // One anchor per line that writes a step; the link line names Ship
    assert.deepStrictEqual(update.steps.anchors.map((a) => [a.line, a.id]), [[4, "C:Order"], [5, "S:In stock?"], [6, "S:Ship now"]]);
    assert.deepStrictEqual(update.steps.lines["4"].map((m) => m.id), ["C:Order", "S:In stock?", "S:Ship now", "C:Received"]);
    assert.strictEqual(update.steps.lineCount, 8);
    // A file that does not parse keeps the steps the preview has
    fake.edit(doc, "A = One\nA: x --> Q: y");
    t.mock.timers.tick(300);
    assert.strictEqual((await panel.sent(isUpdate, index + 1)).message.steps, null);
  });
});

describe("VS Code extension: its own texts in English and Japanese (DD-111)", () => {
  const read = (name) => JSON.parse(readFileSync(new URL(`../vscode/${name}`, import.meta.url), "utf8"));
  const manifest = read("package.json");
  const english = read("package.nls.json");
  const japanese = read("package.nls.ja.json");
  /** Every "%key%" the manifest names, wherever it stands */
  const used = [...JSON.stringify(manifest).matchAll(/"%([^"%]+)%"/g)].map((m) => m[1]);

  it("names every text of the manifest by a key that both files of words have, and no other", () => {
    assert.ok(used.length >= 27, `${used.length} keys`);
    assert.deepStrictEqual(Object.keys(english).sort(), [...new Set(used)].sort());
    assert.deepStrictEqual(Object.keys(japanese).sort(), Object.keys(english).sort());
    // What a person reads is a key: the titles of commands and settings, their descriptions, and the extension's
    const c = manifest.contributes;
    const texts = [manifest.displayName, manifest.description, c.configuration.title, ...c.commands.map((x) => x.title), ...Object.values(c.configuration.properties).flatMap((p) => [p.description, ...(p.enumDescriptions ?? [])])];
    assert.deepStrictEqual(texts.filter((t) => !/^%[^%]+%$/.test(t)), []);
    for (const key of Object.keys(english)) {
      assert.notStrictEqual(japanese[key], english[key], key);
      assert.match(japanese[key], /[぀-ヿ一-鿿]/, key);
    }
    // Packed with the extension: nothing leaves the files of words out
    const ignored = readFileSync(new URL("../vscode/.vscodeignore", import.meta.url), "utf8").split("\n").filter((l) => l.trim() !== "" && !l.startsWith("#"));
    assert.ok(ignored.every((pattern) => !"package.nls.json package.nls.ja.json".includes(pattern.replace(/\*/g, ""))), ignored.join(", "));
  });

  it("says what it says itself in VS Code's display language", async () => {
    const { fake } = await start({ language: "ja" });
    await fake.vscode.commands.executeCommand("suiren.showPreview");
    assert.deepStrictEqual(fake.state.messages, ["Suiren: プレビューする .swim ファイルを開いてください"]);
    const doc = fake.open("/w/flow.swim", SWIM, { active: true });
    await fake.vscode.commands.executeCommand("suiren.showPreview", doc.uri);
    assert.strictEqual(fake.state.panels[0].title, "プレビュー flow.swim");
    const [{ provider: rename }] = fake.state.renameProviders;
    assert.throws(() => rename.prepareRename(doc, new fake.vscode.Position(0, 2)), /^Error: 名前を変更するには、ステップの名前かレーンの別名にカーソルを置いてください$/);
    const [swimlane] = fake.state.completionProviders;
    const items = swimlane.provider.provideCompletionItems(fake.open("/w/b.swim", "C = Customer\nC: <Ok?>\nC: "), new fake.vscode.Position(2, 3));
    assert.deepStrictEqual(items.map((i) => [i.label, i.detail]), [["Ok?", "分岐"]]);
    const [{ provider: symbols }] = fake.state.symbolProviders;
    assert.deepStrictEqual(symbols.provideDocumentSymbols(doc)[1].children.map((s) => s.detail), ["分岐", ""]);
    // and in English otherwise
    fake.state.language = "en";
    const other = fake.open("/w/other.swim", SWIM, { active: true });
    await fake.vscode.commands.executeCommand("suiren.showPreview", other.uri);
    assert.strictEqual(fake.state.panels[1].title, "Preview other.swim");
    assert.throws(() => rename.prepareRename(doc, new fake.vscode.Position(0, 2)), /^Error: Put the cursor on a step's name/);
  });
});

describe("VS Code extension: completion, rename, and quick fixes (DD-070)", () => {
  const FLOW = "C = Customer\nS = Sales\nC: (Order) --> S: <In stock?> --yes--> S: Ship --> C: ((Received))\n";
  const at = (fake, line, character) => new fake.vscode.Position(line, character);

  it("offers lanes and steps with the text they replace, and asks again after a lane", async () => {
    const { fake } = await start();
    const [swimlane, markdown] = fake.state.completionProviders;
    // While typing and after a lane's colon in .swim files; in Markdown on request
    assert.deepStrictEqual([swimlane.selector, swimlane.triggerCharacters], [{ language: "swimlane" }, [":", "：", "+", "＋", "@", "＠"]]);
    assert.deepStrictEqual([markdown.selector, markdown.triggerCharacters], [{ language: "markdown" }, []]);
    const doc = fake.open("/w/flow.swim", `${FLOW}S: Ship --> C`);
    const items = swimlane.provider.provideCompletionItems(doc, at(fake, 3, 13));
    assert.deepStrictEqual(
      items.map((i) => [i.label, i.kind, i.insertText, i.detail, i.range.start.character, i.range.end.character, i.command?.command]),
      [
        ["C", 6, "C: ", "Customer", 12, 13, "editor.action.triggerSuggest"],
        ["S", 6, "S: ", "Sales", 12, 13, "editor.action.triggerSuggest"],
        ["In stock?", 22, "In stock?", "decision", 12, 13, undefined],
        ["Ship", 22, "Ship", "", 12, 13, undefined],
      ]
    );
    assert.deepStrictEqual([items[0].filterText, items[0].sortText, items[2].sortText], ["C Customer", "00000", "10002"]);
    const block = fake.open("/w/README.md", "# Doc\n\n```swimlane\nC = Customer\nC: Pay\nC: \n```\n");
    assert.deepStrictEqual(markdown.provider.provideCompletionItems(block, at(fake, 5, 3)).map((i) => i.label), ["Pay"]);
    assert.deepStrictEqual(markdown.provider.provideCompletionItems(block, at(fake, 0, 3)), []);
    // The phases that exist, after the word (DD-075): a kind of their own, and the name typed so far is replaced
    const phased = fake.open("/w/phased.swim", `${FLOW}phase Day 1\nS: Ship --> S: Pack\nphase Da`);
    assert.deepStrictEqual(
      swimlane.provider.provideCompletionItems(phased, at(fake, 5, 8)).map((i) => [i.label, i.kind, i.insertText, i.range.start.character, i.range.end.character]),
      [["Day 1", 8, "Day 1", 6, 8]]
    );
  });

  it("completes and renames the lanes of a step across lanes, in files and in blocks (DD-124)", async () => {
    const { fake } = await start();
    const [{ provider: completion }] = fake.state.completionProviders;
    const [{ provider: rename }] = fake.state.renameProviders;
    const text = "S = Sales\nL = Legal\nF = Finance\nS+F: Joint review --> L: Draft\n";
    const md = `\`\`\`swimlane\n${text}\`\`\`\n`;
    for (const [path, whole, shift] of [["/w/joint.swim", text, 0], ["/w/README.md", md, 1]]) {
      const typing = fake.open(path, whole.replace("Draft\n", "Draft\nS+\n"));
      const items = completion.provideCompletionItems(typing, at(fake, 4 + shift, 2));
      assert.deepStrictEqual(items.map((i) => [i.label, i.insertText, i.range.start.character, i.range.end.character, i.command]), [["L", "L", 2, 2, undefined], ["F", "F", 2, 2, undefined]], path);
      const doc = fake.open(path, whole);
      const prepared = rename.prepareRename(doc, at(fake, 3 + shift, 2));
      assert.deepStrictEqual([prepared.placeholder, prepared.range.start.character, prepared.range.end.character], ["F", 2, 3], path);
      assert.strictEqual(rename.provideRenameEdits(doc, at(fake, 3 + shift, 2), "Fin").applied(whole), whole.replace("F = ", "Fin = ").replace("S+F:", "S+Fin:"), path);
    }
  });

  it("renames a step or a lane everywhere, and says why it cannot", async () => {
    const { fake } = await start();
    const [{ selector, provider }] = fake.state.renameProviders;
    assert.deepStrictEqual(selector, [{ language: "swimlane" }, { language: "markdown" }]);
    const text = `${FLOW}S: <In stock?> --no--> C: ((Backorder))\n`;
    const doc = fake.open("/w/flow.swim", text);
    const prepared = provider.prepareRename(doc, at(fake, 2, 20));
    assert.deepStrictEqual([prepared.placeholder, prepared.range.start.character, prepared.range.end.character], ["In stock?", 19, 28]);
    assert.strictEqual(provider.provideRenameEdits(doc, at(fake, 2, 20), "Stock?").applied(text), text.replaceAll("In stock?", "Stock?"));
    assert.strictEqual(provider.provideRenameEdits(doc, at(fake, 1, 0), "Sales_team").applied(text), text.replace("S = ", "Sales_team = ").replaceAll("S: ", "Sales_team: "));
    assert.throws(() => provider.provideRenameEdits(doc, at(fake, 2, 20), "Ship"), /Lane S already has a step named 'Ship'/);
    assert.throws(() => provider.prepareRename(doc, at(fake, 2, 12)), /Put the cursor on a step's name or on a lane's alias/);
    // In a Markdown file: inside a block as in a .swim file, outside it another provider's turn
    const md = "# Doc\n\n```swimlane\nC = Customer\nC: Pay --> C: Pay\n```\n";
    const block = fake.open("/w/README.md", md);
    assert.strictEqual(provider.prepareRename(block, at(fake, 0, 3)), undefined);
    assert.strictEqual(provider.provideRenameEdits(block, at(fake, 0, 3), "Title"), undefined);
    assert.strictEqual(provider.provideRenameEdits(block, at(fake, 4, 4), "Pay now").applied(md), md.replaceAll("Pay", "Pay now"));
  });

  it("goes to where a step or a lane is defined, and finds every place it is written (DD-112)", async () => {
    const { fake } = await start();
    const [{ selector, provider: definitions }] = fake.state.definitionProviders;
    const [{ selector: referenceSelector, provider: references }] = fake.state.referenceProviders;
    assert.deepStrictEqual([selector, referenceSelector], [[{ language: "swimlane" }, { language: "markdown" }], [{ language: "swimlane" }, { language: "markdown" }]]);
    const where = (location) => [location.uri.path, location.range.start.line, location.range.start.character, location.range.end.line, location.range.end.character];
    const text = "C = Customer\nS = Sales\nC: (Order) --> S: Ship --> C: ((Done))\nS: Ship --> S: Bill\nnote S: Ship = Fast\n";
    const doc = fake.open("/w/flow.swim", text);
    // From a later mention of Ship to its name where it is first written
    assert.deepStrictEqual(where(definitions.provideDefinition(doc, at(fake, 3, 5))), ["/w/flow.swim", 2, 18, 2, 22]);
    // From a lane's alias in an arrow to its definition
    assert.deepStrictEqual(where(definitions.provideDefinition(doc, at(fake, 3, 12))), ["/w/flow.swim", 1, 0, 1, 1]);
    assert.strictEqual(definitions.provideDefinition(doc, at(fake, 2, 11)), undefined, "an arrow names nothing");
    const all = (position, includeDeclaration) => references.provideReferences(doc, position, { includeDeclaration })?.map(where);
    assert.deepStrictEqual(all(at(fake, 3, 5), true), [["/w/flow.swim", 2, 18, 2, 22], ["/w/flow.swim", 3, 3, 3, 7], ["/w/flow.swim", 4, 8, 4, 12]]);
    assert.deepStrictEqual(all(at(fake, 3, 5), false), [["/w/flow.swim", 3, 3, 3, 7], ["/w/flow.swim", 4, 8, 4, 12]]);
    assert.deepStrictEqual(all(at(fake, 0, 0), true).map((w) => w.slice(1, 3)), [[0, 0], [2, 0], [2, 27]]);
    // While a line is unfinished the others still lead somewhere
    fake.edit(doc, `${text}S: Bill --> `);
    assert.deepStrictEqual(where(definitions.provideDefinition(doc, at(fake, 3, 16))), ["/w/flow.swim", 3, 15, 3, 19]);
    assert.deepStrictEqual(where(definitions.provideDefinition(doc, at(fake, 5, 4))), ["/w/flow.swim", 3, 15, 3, 19], "the line is read up to its arrow (DD-128)");
    fake.edit(doc, `${text}S: Bill --> Q: x`);
    assert.strictEqual(definitions.provideDefinition(doc, at(fake, 5, 4)), undefined);
    // In a Markdown file, in a quoted block, with the columns of the document; outside the blocks nothing
    const md = "# Doc\n\n> ```swimlane\n> C = Customer\n> C: Pay --> C: Paid\n> C: Pay --> C: Done\n> ```\n";
    const block = fake.open("/w/README.md", md);
    assert.deepStrictEqual(where(definitions.provideDefinition(block, at(fake, 5, 5))), ["/w/README.md", 4, 5, 4, 8]);
    assert.deepStrictEqual(references.provideReferences(block, at(fake, 5, 5), { includeDeclaration: true }).map((l) => l.range.start.line), [4, 5]);
    assert.strictEqual(definitions.provideDefinition(block, at(fake, 0, 2)), undefined);
    assert.strictEqual(references.provideReferences(block, at(fake, 0, 2), { includeDeclaration: true }), undefined);
  });

  it("reads the ids of steps: a hover, the way to the name and back, completion, and the preview (DD-130)", async () => {
    const { fake } = await start({ language: "en" });
    const text = "ids 2\nS = Sales\nS@1: (Take *it*) --> S@2: Ship\n@2 --> @1\n";
    const doc = fake.open("/w/ids.swim", text, { active: true });
    const [{ selector, provider: hovers }] = fake.state.hoverProviders;
    assert.deepStrictEqual(selector, [{ language: "swimlane" }, { language: "markdown" }]);
    const hover = hovers.provideHover(doc, at(fake, 3, 8));
    assert.strictEqual(hover.contents.value, "Take \\*it\\*\n\nlane S \\(Sales\\), start", "a name is text, not Markdown");
    assert.deepStrictEqual([hover.range.start.line, hover.range.start.character, hover.range.end.character], [3, 7, 9]);
    assert.strictEqual(hovers.provideHover(doc, at(fake, 3, 4)), undefined);
    const [{ provider: definitions }] = fake.state.definitionProviders;
    const [{ provider: references }] = fake.state.referenceProviders;
    assert.deepStrictEqual({ ...definitions.provideDefinition(doc, at(fake, 3, 1)).range.start }, { line: 2, character: 26 });
    assert.deepStrictEqual(references.provideReferences(doc, at(fake, 2, 27), { includeDeclaration: true }).map((l) => [l.range.start.line, l.range.start.character]), [[2, 26], [3, 0]]);
    const typing = fake.open("/w/typing.swim", `${text}@1 --> @`);
    const [item] = fake.state.completionProviders[0].provider.provideCompletionItems(typing, at(fake, 4, 8));
    assert.deepStrictEqual([item.label, item.insertText, item.range.start.character, item.range.end.character], ["@1 Take *it*", "@1", 7, 8]);
    await fake.vscode.commands.executeCommand("suiren.showPreviewToSide", doc.uri);
    const { message: update } = await fake.state.panels[0].sent(isUpdate);
    assert.deepStrictEqual(update.steps.lines[3], [{ id: "S:Ship", column: 0 }, { id: "S:Take *it*", column: 7 }]);
  });

  it("offers the check's fixes for this extension's problems, the likely one as preferred", async () => {
    const { fake } = await start();
    const [{ selector, provider, metadata }] = fake.state.codeActionProviders;
    assert.deepStrictEqual(selector, [{ language: "swimlane" }, { language: "markdown" }]);
    assert.deepStrictEqual(metadata, { providedCodeActionKinds: [fake.vscode.CodeActionKind.QuickFix] });
    const text = "A = One\nB = Unused\nA: (Start) --> A: Kit --> A: ((Done))\nA: (Start) --> A: Ｋit --> A: Kit\n";
    const doc = fake.open("/w/flow.swim", text);
    const diagnostics = fake.state.diagnostics.get(doc.uri.toString());
    const actions = provider.provideCodeActions(doc, diagnostics[1].range, { diagnostics });
    assert.deepStrictEqual(
      actions.map((a) => [a.title, a.kind.value, a.isPreferred, a.diagnostics.map((d) => d.code)]),
      [
        ["Remove lane B (Unused)", "quickfix", false, ["empty-lane"]],
        ["Write 'Kit' everywhere (as on line 3)", "quickfix", true, ["similar-names"]],
        ["Write 'Ｋit' everywhere (as on line 4)", "quickfix", false, ["similar-names"]],
      ]
    );
    assert.strictEqual(actions[0].edit.applied(text), text.replace("B = Unused\n", ""));
    assert.strictEqual(actions[1].edit.applied(text), text.replace("Ｋit", "Kit"));
    // Only what was asked about, and nothing for the problems of others
    assert.deepStrictEqual(provider.provideCodeActions(doc, diagnostics[0].range, { diagnostics: [diagnostics[0]] }).map((a) => a.title), ["Remove lane B (Unused)"]);
    assert.deepStrictEqual(provider.provideCodeActions(doc, diagnostics[0].range, { diagnostics: [{ ...diagnostics[0], source: "spell" }] }), []);
    // In a block of a Markdown file the edits are placed in the file
    const md = "- item\n\n  ```swimlane\n  A = One\n  A: Begin --> A: ((End))\n  ```\n";
    const block = fake.open("/w/README.md", md);
    const [note] = fake.state.diagnostics.get(block.uri.toString());
    const [mark] = provider.provideCodeActions(block, note.range, { diagnostics: [note] });
    assert.deepStrictEqual([mark.title, mark.isPreferred, mark.edit.applied(md)], ["Mark 'Begin' as a start: (Begin)", false, md.replace("A: Begin", "A: (Begin)")]);
  });
});

describe("VS Code extension: saving a diagram (DD-070)", () => {
  const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
  const text = (bytes) => Buffer.from(bytes).toString("utf8");

  it("saves the SVG that the command line writes, next to the file by default", async () => {
    const { render } = await import("../dist/index.js");
    const { fake } = await start({ themeKind: 2, config: { mode: "screen" }, language: "ja" });
    const doc = fake.open("/w/flows/order.v2.swim", SWIM, { active: true });
    fake.state.saveTo = fake.vscode.Uri.file("/out/order.svg");
    await fake.vscode.commands.executeCommand("suiren.saveAsSvg");
    const [dialog] = fake.state.saveDialogs;
    // In VS Code's language (DD-111)
    assert.deepStrictEqual([dialog.defaultUri.path, dialog.filters, dialog.title], ["/w/flows/order.v2.svg", { "SVG 画像": ["svg"] }, "order.v2.swim を SVG として保存"]);
    // Not the preview's look: colors that follow the reader, no interaction, the file's name as the title
    assert.strictEqual(text(fake.state.written.get("/out/order.svg")), render(SWIM, { title: "order.v2", theme: "auto", defaultMode: "screen", locale: "ja" }));
    assert.deepStrictEqual(fake.state.statusMessages, [{ text: "Suiren: order.svg を保存しました", hideAfter: 5000 }]);
    assert.strictEqual(fake.state.panels.length, 0, "no preview is needed for an SVG");
    // The theme setting, when it names one
    fake.state.config.theme = "dark";
    await fake.vscode.commands.executeCommand("suiren.saveAsSvg", doc.uri);
    assert.match(text(fake.state.written.get("/out/order.svg")), /suiren-theme-dark/);
  });

  it("writes nothing when the dialog is closed, the file has an error, or no diagram is open", async () => {
    const { fake } = await start();
    await fake.vscode.commands.executeCommand("suiren.saveAsSvg");
    assert.match(fake.state.messages.at(-1), /open a \.swim file to save its diagram/);
    const doc = fake.open("/w/flow.swim", SWIM, { active: true });
    await fake.vscode.commands.executeCommand("suiren.saveAsSvg");
    assert.strictEqual(fake.state.saveDialogs.length, 1);
    fake.edit(doc, "A = One\nA: x --> Q: y\n");
    await fake.vscode.commands.executeCommand("suiren.saveAsPng");
    assert.strictEqual(fake.state.messages.at(-1), "Suiren: cannot save flow.swim: line 2, column 10: Undefined lane alias 'Q' in node 'Q: y'");
    assert.strictEqual(fake.state.saveDialogs.length, 1, "no dialog for a file with an error");
    assert.strictEqual(fake.state.written.size, 0);
    // A file that was never saved has no folder to propose
    const untitled = fake.open("/Untitled-1", SWIM);
    untitled.languageId = "swimlane";
    untitled.uri = fake.vscode.Uri.parse("untitled:Untitled-1");
    await fake.vscode.commands.executeCommand("suiren.saveAsSvg", untitled);
    assert.deepStrictEqual(Object.keys(fake.state.saveDialogs.at(-1)), ["filters", "title"]);
  });

  it("has the preview draw the PNG, opening one when there is none", async () => {
    const { fake } = await start({ config: { "export.pngScale": 3 } });
    fake.open("/w/flow.swim", SWIM, { active: true });
    fake.state.saveTo = fake.vscode.Uri.file("/out/flow.png");
    const saving = fake.vscode.commands.executeCommand("suiren.saveAsPng");
    // A preview opens beside the editor; the extension waits until its page runs
    await fake.until(() => fake.state.panels.length > 0);
    const [panel] = fake.state.panels;
    assert.deepStrictEqual(panel.showOptions, { viewColumn: -2, preserveFocus: true });
    await panel.sent(isUpdate);
    assert.ok(!panel.webview.posted.some((m) => m.type === "png"), "not before the page is ready");
    await panel.send({ type: "ready" });
    const { message: request } = await panel.sent((m) => m.type === "png");
    assert.match(request.svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"[^>]* class="suiren-diagram suiren-theme-light"/);
    assert.deepStrictEqual([request.scale, request.background, request.width > 100, request.height > 100], [3, "#ffffff", true, true]);
    // The page answers with the canvas's data
    await panel.send({ type: "png", id: request.id, data: PNG });
    await saving;
    assert.deepStrictEqual([...fake.state.written.get("/out/flow.png").slice(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
    assert.deepStrictEqual(fake.state.statusMessages.map((m) => m.text), ["Suiren: saved flow.png"]);
    assert.deepStrictEqual(fake.state.saveDialogs[0].filters, { "PNG image": ["png"] });
  });

  it("saves from the preview's buttons, and reports a PNG that could not be drawn", async () => {
    const { fake } = await start();
    const doc = fake.open("/w/flow.swim", SWIM, { active: true });
    await fake.vscode.commands.executeCommand("suiren.showPreviewToSide");
    const [panel] = fake.state.panels;
    await panel.send({ type: "ready" });
    fake.state.saveTo = fake.vscode.Uri.file("/out/flow.svg");
    await panel.send({ type: "save", format: "svg" });
    await fake.until(() => fake.state.written.has("/out/flow.svg"));
    assert.match(text(fake.state.written.get("/out/flow.svg")), /^<svg /);
    // From the preview's menu VS Code gives the panel's URI: the preview in front is meant
    panel.active = true;
    fake.state.visibleTextEditors.length = 0;
    fake.state.activeTextEditor = undefined;
    fake.state.saveTo = fake.vscode.Uri.file("/out/menu.svg");
    await fake.vscode.commands.executeCommand("suiren.saveAsSvg", fake.vscode.Uri.parse("webview-panel:webview-panel/webview-1"));
    assert.ok(fake.state.written.has("/out/menu.svg"));
    // A canvas that is too large gives no PNG
    fake.state.saveTo = fake.vscode.Uri.file("/out/flow.png");
    await panel.send({ type: "save", format: "png" });
    const { message: request } = await panel.sent((m) => m.type === "png");
    await panel.send({ type: "png", id: request.id, data: "data:," });
    await fake.until(() => fake.state.messages.length > 0);
    assert.strictEqual(fake.state.messages.at(-1), "Suiren: the preview could not draw flow.swim as a PNG");
    assert.ok(!fake.state.written.has("/out/flow.png"));
    // A preview that was hidden has a new page: the PNG is asked for once that page runs
    panel.setVisible(false);
    panel.setVisible(true);
    const asked = panel.webview.posted.length;
    const afterHiding = fake.vscode.commands.executeCommand("suiren.saveAsPng", doc.uri);
    await fake.until(() => fake.state.saveDialogs.length === 4);
    await new Promise((resolve) => setImmediate(resolve));
    assert.ok(!panel.webview.posted.slice(asked).some((m) => m.type === "png"), "not while the new page loads");
    await panel.send({ type: "ready" });
    const { message: second } = await panel.sent((m) => m.type === "png", asked);
    await panel.send({ type: "png", id: second.id, data: PNG });
    await afterHiding;
    assert.ok(fake.state.written.has("/out/flow.png"));
    fake.state.written.delete("/out/flow.png");
    // A preview that is closed while it is asked draws nothing, and nobody waits for it
    const again = fake.vscode.commands.executeCommand("suiren.saveAsPng", doc.uri);
    await panel.sent((m) => m.type === "png", panel.webview.posted.length);
    const closed = Date.now();
    panel.dispose();
    await again;
    assert.ok(Date.now() - closed < 5000, "the save ends when the preview closes");
    assert.ok(!fake.state.written.has("/out/flow.png"));
    assert.strictEqual(fake.state.messages.at(-1), "Suiren: the preview could not draw flow.swim as a PNG");
  });
});

describe("VS Code extension: the render worker (DD-070)", () => {
  it("answers each job with its drawing", async () => {
    const { Worker } = await import("node:worker_threads");
    const swim = await import("../vscode/swim.mjs");
    const worker = new Worker(new URL("../vscode/render-worker.cjs", import.meta.url));
    try {
      const jobs = [{ text: SWIM, options: { theme: "dark" } }, { kind: "svg", text: SWIM, options: { title: "flow" } }, { text: "A = One\nQ: x", options: {} }];
      for (const [index, job] of jobs.entries()) {
        const answer = await new Promise((resolve, reject) => {
          worker.once("message", resolve);
          worker.once("error", reject);
          worker.postMessage({ id: index + 7, job });
        });
        assert.deepStrictEqual(answer, { id: index + 7, result: swim.draw(job) });
      }
    } finally {
      await worker.terminate();
    }
  });

  /** A queue on real worker threads, and the answer to a request of it */
  const threads = async (timeLimit) => {
    const { Worker } = await import("node:worker_threads");
    const swim = await import("../vscode/swim.mjs");
    const queue = swim.createRenderQueue({ start: () => new Worker(new URL("../vscode/render-worker.cjs", import.meta.url)), draw: () => assert.fail("drawn here"), failed: (reason) => assert.fail(reason), ...(timeLimit && { timeLimit }) });
    return { queue, answer: (key, job) => new Promise((resolve) => queue.request(key, job, resolve)) };
  };
  const small = { text: "A = One\nA: x", options: { locale: "en" } };
  const long = { text: fan(2200), options: { locale: "en" } };

  it("stops a drawing whose preview was closed, and draws the next (DD-164)", async () => {
    const { queue, answer } = await threads();
    try {
      assert.match((await answer("first", small)).rendered.html, /suiren-scroll/);
      queue.request("closed", long, () => assert.fail("a cancelled drawing was answered"));
      await new Promise((resolve) => setTimeout(resolve, 300));
      queue.cancel("closed");
      const next = await Promise.race([answer("next", small), new Promise((resolve) => setTimeout(() => resolve("still waits after 5 s"), 5000))]);
      assert.match(next.rendered?.html ?? next, /suiren-scroll/);
    } finally {
      queue.dispose();
    }
  });

  it("stops a drawing that takes longer than its time, says so in its place, and draws the next (DD-164)", async () => {
    const { queue, answer } = await threads(1000);
    try {
      const began = performance.now();
      const [stopped, next, save] = await Promise.all([answer("long", long), answer("next", small), answer("save", { ...long, kind: "svg", options: { locale: "ja" } })]);
      assert.deepStrictEqual(stopped, { rendered: { error: { message: "Suiren stopped drawing this diagram after 1 second: it takes too long to draw", line: 1, column: 1 } }, steps: null });
      assert.match(next.rendered.html, /suiren-scroll/);
      assert.deepStrictEqual(save, { error: { message: "Suiren は 1 秒でこの図の描画を止めました。描画に時間がかかりすぎます", line: 1, column: 1 } });
      const took = performance.now() - began;
      assert.ok(took >= 2000 && took < 6000, `two drawings of one second each, stopped: ${Math.round(took)} ms`);
      assert.ok(queue.threaded, "a stopped worker is no failed one");
    } finally {
      queue.dispose();
    }
  });
});

describe("VS Code extension: the changes since the last commit (DD-100)", () => {
  const read = (file) => readFileSync(new URL(`../examples/diff/purchase-approval.${file}.swim`, import.meta.url), "utf8");
  const OLD = read("old");
  const NEW = read("new");

  /**
   * A fake of VS Code's Git extension (its API version 1): one repository
   * at `root` whose HEAD holds `head` (file path → text).
   */
  function fakeGit({ root = "/w", head = {}, state = "initialized", enabled = true } = {}) {
    const listeners = [];
    const shown = [];
    const repository = {
      rootUri: { path: root },
      async show(ref, path) {
        shown.push([ref, path]);
        if (ref !== "HEAD" || !(path in head)) throw new Error(`fatal: path '${path}' exists on disk, but not in '${ref}'`);
        return head[path];
      },
    };
    const api = {
      state,
      onDidChangeState(listener) {
        listeners.push(listener);
        return { dispose: () => listeners.splice(listeners.indexOf(listener), 1) };
      },
      getRepository: (uri) => (uri.scheme === "file" && uri.path.startsWith(`${root}/`) ? repository : null),
    };
    return {
      shown,
      listeners,
      /** The repositories are found: the API is ready */
      initialize() {
        api.state = "initialized";
        for (const l of [...listeners]) l("initialized");
      },
      extension: {
        isActive: false,
        exports: undefined,
        async activate() {
          this.isActive = true;
          this.exports = {
            enabled,
            getAPI(version) {
              assert.strictEqual(version, 1);
              return api;
            },
          };
          return this.exports;
        },
      },
    };
  }

  it("draws the changes since the last commit as `suiren diff` does, with the changes in words above", async () => {
    const { diffDiagrams, diffText, renderDiff } = await import("../dist/index.js");
    const swim = await import("../vscode/swim.mjs");
    const { fake } = await start({ themeKind: 2, config: { mode: "screen" } });
    const git = fakeGit({ head: { "/w/flows/purchase.swim": OLD } });
    fake.state.extensions["vscode.git"] = git.extension;
    const doc = fake.open("/w/flows/purchase.swim", NEW, { active: true });
    await fake.vscode.commands.executeCommand("suiren.compareWithHead");
    assert.deepStrictEqual(git.shown, [["HEAD", "/w/flows/purchase.swim"]]);
    assert.strictEqual(fake.state.panels.length, 1);
    const [panel] = fake.state.panels;
    assert.deepStrictEqual([panel.viewType, panel.title, panel.showOptions, panel.options], ["suiren.changes", "Changes in purchase.swim", { viewColumn: -2, preserveFocus: true }, { enableScripts: false, localResourceRoots: [] }]);
    // The text in the editor, unsaved edits and all, against HEAD; named as the command line names them
    const text = diffText(diffDiagrams(OLD, NEW), { oldName: "HEAD", newName: "purchase.swim" });
    const svg = renderDiff(OLD, NEW, { title: "purchase", theme: "dark", defaultMode: "screen", locale: "en", interactive: false });
    assert.strictEqual(panel.webview.html, swim.changesPage({ svg, text, background: "#0d1117", lang: "en" }));
    assert.match(panel.webview.html, /<pre id="changes">9 changes: 1 lane added, [^]*HEAD:10:24: removed step P: Check the budget\n/);
    assert.ok(!/<script/.test(panel.webview.html), "no script in the page");
    // Again after an edit: the same panel, drawn again
    doc.text = NEW.replace("Attach a quote", "Attach two quotes");
    await fake.vscode.commands.executeCommand("suiren.compareWithHead", doc.uri);
    assert.strictEqual(fake.state.panels.length, 1);
    assert.deepStrictEqual(panel.revealed, [{ column: undefined, preserveFocus: true }]);
    assert.match(panel.webview.html, /Attach two quotes/);
    // Closed, it opens anew
    panel.dispose();
    await fake.vscode.commands.executeCommand("suiren.compareWithHead");
    assert.strictEqual(fake.state.panels.length, 2);
    assert.deepStrictEqual(fake.state.messages, []);
  });

  it("waits for VS Code's Git to find the repositories, and says when a version cannot be read", async () => {
    const { fake } = await start({ language: "ja" });
    const git = fakeGit({ state: "uninitialized", head: { "/w/purchase.swim": "A = One\nQ: x\n", "/w/same.swim": NEW } });
    fake.state.extensions["vscode.git"] = git.extension;
    fake.open("/w/purchase.swim", NEW, { active: true });
    const comparing = fake.vscode.commands.executeCommand("suiren.compareWithHead");
    await fake.until(() => git.listeners.length === 1);
    assert.deepStrictEqual(git.shown, [], "not before the repositories are known");
    git.initialize();
    await comparing;
    assert.strictEqual(git.listeners.length, 0, "the wait is over");
    // A version in HEAD that does not parse: where, and in which version
    assert.strictEqual(fake.state.messages.at(-1), "Suiren: purchase.swim を比べられません：前回のコミット（HEAD）の purchase.swim、2 行 1 列：ステップ「Q: x」のレーンの別名「Q」は定義されていません");
    assert.strictEqual(fake.state.panels.length, 0);
    // No change: the new drawing, and the words in VS Code's language
    fake.open("/w/same.swim", NEW, { active: true });
    await fake.vscode.commands.executeCommand("suiren.compareWithHead");
    assert.match(fake.state.panels[0].webview.html, /^<!DOCTYPE html>\n<html lang="ja">[^]*<pre id="changes">変更はありません。/);
  });

  it("gives a plain message for a file without a last commit", async () => {
    const { fake } = await start();
    const compare = async (target) => {
      await fake.vscode.commands.executeCommand("suiren.compareWithHead", target);
      return fake.state.messages.at(-1);
    };
    const doc = fake.open("/w/new.swim", NEW, { active: true });
    // No Git extension, or Git turned off
    assert.strictEqual(await compare(), "Suiren: VS Code's Git extension is missing or disabled, so there is no last commit to compare with");
    fake.state.extensions["vscode.git"] = fakeGit({ enabled: false }).extension;
    assert.strictEqual(await compare(), "Suiren: Git is turned off in VS Code (git.enabled), so there is no last commit to compare with");
    fake.state.extensions["vscode.git"] = { isActive: false, activate: async () => Promise.reject(new Error("Git not found")) };
    assert.strictEqual(await compare(), "Suiren: VS Code's Git cannot be used: Git not found");
    // A new file, a file outside the repositories, a file never saved
    fake.state.extensions["vscode.git"] = fakeGit({ head: {} }).extension;
    assert.strictEqual(await compare(), "Suiren: new.swim is not in the last commit (HEAD): a new file, or a repository without commits");
    assert.strictEqual(await compare(fake.open("/elsewhere/flow.swim", NEW)), "Suiren: flow.swim is not in a Git repository that VS Code has open");
    const untitled = fake.open("/Untitled-1", NEW);
    untitled.languageId = "swimlane";
    untitled.uri = fake.vscode.Uri.parse("untitled:Untitled-1");
    assert.strictEqual(await compare(untitled), "Suiren: Untitled-1 is not a file in a Git repository: save it in one to compare it with the last commit");
    // Not a diagram
    fake.open("/w/notes.md", DOC, { active: true });
    assert.strictEqual(await compare(), "Suiren: open a .swim file to compare it with the last commit");
    assert.strictEqual(fake.state.panels.length, 0);
    assert.ok(doc);
  });
});
