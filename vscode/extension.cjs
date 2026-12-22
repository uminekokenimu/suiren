// VS Code extension (DD-052, DD-053).
// - Markdown: ```swimlane code blocks are drawn in the built-in Markdown
//   preview. The preview's markdown-it engine activates the extension and
//   calls the extendMarkdownIt it returns; the diagrams are drawn by the
//   suiren markdown-it plugin (DD-050), copied into dist/ by prepare.mjs.
// - .swim files: highlighting (syntaxes/), a live preview beside the editor,
//   problems (parse errors and the check's findings, also for the blocks in
//   Markdown files), and an outline. swim.mjs holds the parts that do not
//   need VS Code.
// - Writing help (DD-070): completion of lanes and step names, renaming a
//   step or a lane everywhere, quick fixes for the check's findings (in
//   .swim files and in the blocks of Markdown files), and saving a diagram
//   as SVG or PNG. Previews and saved files are drawn on a worker thread
//   (render-worker.cjs), so a large diagram does not hold up the editor.
// - The scenarios and the difference from the last commit (DD-100): the
//   text of `suiren scenarios` in a read-only document beside the editor
//   (it follows the edits), and the drawing of `suiren diff` against the
//   version in git HEAD, read through VS Code's own Git extension, in a
//   webview panel without scripts.
"use strict";

const vscode = require("vscode");
const path = require("node:path");
const { Worker } = require("node:worker_threads");

/** View type of the .swim preview, also used to restore it after a reload */
const PREVIEW_TYPE = "suiren.preview";
/** Delay after the last edit before the preview and the problems update */
const UPDATE_DELAY_MS = 250;
/** How long the editor's scrolling is not sent back after the preview moved it (as VS Code's Markdown preview) */
const ECHO_MS = 200;
/** How long a preview may take to load its page, and to draw a PNG, before saving gives up */
const PREVIEW_ANSWER_MS = 30000;
/** Scheme of the read-only documents that list the scenarios of a .swim file (DD-100) */
const SCENARIOS_SCHEME = "suiren-scenarios";
/** View type of the panel that shows the difference from the last commit (DD-100) */
const CHANGES_TYPE = "suiren.changes";
/** How long a comparison waits for VS Code's Git to find the open repositories */
const GIT_WAIT_MS = 10000;

/**
 * Reads the settings, for every diagram, so a change shows on the next
 * render. "auto" colors follow VS Code's color theme: a webview's
 * prefers-color-scheme follows the operating system instead (DD-053).
 *
 * @returns {import("../dist/markdown.js").MarkdownPluginOptions}
 */
function settings() {
  const config = vscode.workspace.getConfiguration("suiren");
  /** @type {string} */
  const theme = config.get("theme", "auto");
  const dark = [vscode.ColorThemeKind?.Dark ?? 2, vscode.ColorThemeKind?.HighContrast ?? 3];
  return {
    // A mode named in a diagram's first line wins over the setting
    defaultMode: config.get("mode", "document"),
    theme: theme === "light" || theme === "dark" ? theme : dark.includes(vscode.window.activeColorTheme?.kind) ? "dark" : "light",
    interactive: config.get("interactive", true),
    // Generated text for screen readers, problems, and errors in the language of the editor (DD-106)
    locale: vscode.env.language.toLowerCase().startsWith("ja") ? "ja" : "en",
    // Full-height diagrams with an anchor per step line, so the Markdown
    // preview's scroll sync can follow the editor inside them (DD-055)
    lineAnchors: true,
  };
}

/**
 * Which ways the .swim preview follows (DD-055), named as VS Code's Markdown
 * preview settings are.
 *
 * @returns {{ fromEditor: boolean, toEditor: boolean, mark: boolean }}
 */
function syncSettings() {
  const config = vscode.workspace.getConfiguration("suiren");
  return {
    fromEditor: config.get("preview.scrollPreviewWithEditor", true),
    toEditor: config.get("preview.scrollEditorWithPreview", true),
    mark: config.get("preview.markEditorSelection", true),
  };
}

/** A fresh nonce for a webview's content security policy */
function nonce() {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  let text = "";
  for (let i = 0; i < 32; i++) text += chars[Math.floor(Math.random() * chars.length)];
  return text;
}

/**
 * @param {import("vscode").ExtensionContext} context
 * @returns {Promise<{ extendMarkdownIt: (md: { use: (...args: unknown[]) => unknown }) => unknown }>}
 */
async function activate(context) {
  const { markdownItSuiren } = await import("./dist/markdown-it.js");
  const swim = await import("./swim.mjs");
  const diagnostics = vscode.languages.createDiagnosticCollection("suiren");
  /** Open previews by document URI */
  const previews = new Map();
  /** Pending updates by document URI */
  const timers = new Map();
  const distUri = vscode.Uri.joinPath(context.extensionUri, "dist");

  const isSwim = (document) => document.languageId === "swimlane";
  const isChecked = (document) => isSwim(document) || document.languageId === "markdown";
  /** What swim.mjs takes for a document: a .swim file, or the blocks of a Markdown file */
  /** The extension's own words in VS Code's display language (DD-111) */
  const words = () => swim.wordsOf(settings().locale);
  const kindOf = (document) => (isSwim(document) ? "swimlane" : "markdown");
  const rangeOf = (place) => new vscode.Range(place.line - 1, place.column - 1, (place.endLine ?? place.line) - 1, place.endColumn - 1);

  /** Draws previews and files on a worker thread, or here when none can start (DD-070) */
  const queue = swim.createRenderQueue({
    start: () => new Worker(path.join(__dirname, "render-worker.cjs")),
    draw: swim.draw,
    // Everything still works, but a large diagram holds up the editor while it is drawn: worth a line in the log
    failed: (reason) => console.warn(`Suiren: diagrams are drawn in the extension host, without the render worker: ${reason}`),
  });
  let drawings = 0;

  /** Shows the problems of a .swim file or of the swimlane blocks in a Markdown file */
  const updateDiagnostics = (document) => {
    if (!isChecked(document)) return;
    const level = vscode.workspace.getConfiguration("suiren").get("problems", "all");
    const severity = {
      error: vscode.DiagnosticSeverity.Error,
      warning: vscode.DiagnosticSeverity.Warning,
      information: vscode.DiagnosticSeverity.Information,
    };
    // In the language of the editor, as the generated text (DD-106)
    const found = swim.diagnosticsFor(document.getText(), isSwim(document) ? "swimlane" : "markdown", level, settings().locale);
    diagnostics.set(
      document.uri,
      found.map((d) => {
        const item = new vscode.Diagnostic(rangeOf(d), d.message, severity[d.severity]);
        item.source = "suiren";
        item.code = d.code;
        return item;
      })
    );
  };

  /** The editor that shows a document, if any */
  const editorOf = (document) => vscode.window.visibleTextEditors.find((e) => e.document.uri.toString() === document.uri.toString());

  /** Sends a preview the drawing it has, with the editor's place */
  const show = (entry) => {
    if (!entry.drawn) return;
    const { rendered, steps } = entry.drawn;
    const editor = editorOf(entry.document);
    void entry.panel.webview.postMessage({
      type: "update",
      seq: entry.seq,
      html: "html" in rendered ? rendered.html : null,
      error: "error" in rendered ? rendered.error : null,
      errorText: "error" in rendered ? swim.errorText(rendered.error, settings().locale) : "",
      steps: "html" in rendered ? steps : null,
      sync: syncSettings(),
      top: editor?.visibleRanges[0]?.start.line ?? null,
      cursor: editor?.selection.active.line ?? null,
      column: editor?.selection.active.character ?? 0,
    });
  };

  /** Draws a preview's document, off this thread, and sends it to the webview */
  const updatePreview = (entry) => {
    const key = entry.document.uri.toString();
    entry.panel.title = words().preview(entry.name);
    void entry.panel.webview.postMessage({ type: "drawing" });
    queue.request(key, { text: entry.document.getText(), options: settings() }, (drawn) => {
      entry.drawn = drawn;
      entry.seq = ++drawings;
      show(entry);
    });
  };

  /** Connects a webview panel to a .swim document */
  const attach = (panel, document) => {
    const key = document.uri.toString();
    const name = document.uri.path.split("/").pop();
    /** `ready`: the page's script runs and takes messages; `waiting`: who waits for that, or for a PNG, by id */
    const entry = { panel, document, name, drawn: null, seq: 0, ready: false, waiting: new Map() };
    previews.set(key, entry);
    panel.title = words().preview(name);
    panel.iconPath = vscode.Uri.joinPath(context.extensionUri, "media", "preview.svg");
    panel.webview.options = { enableScripts: true, localResourceRoots: [distUri] };
    panel.webview.html = swim.previewPage({
      cspSource: panel.webview.cspSource,
      nonce: nonce(),
      scriptUri: panel.webview.asWebviewUri(vscode.Uri.joinPath(distUri, "webview.js")).toString(),
      uri: key,
      lang: settings().locale,
      sync: syncSettings(),
    });
    panel.webview.onDidReceiveMessage((message) => void handleMessage(entry, message));
    // A hidden webview is rebuilt from its page when shown again, without
    // the drawing: it gets the one the extension has
    panel.onDidChangeViewState((event) => {
      if (event.webviewPanel.visible) show(entry);
      else entry.ready = false;
    });
    panel.onDidDispose(() => {
      if (previews.get(key) === entry) previews.delete(key);
      queue.cancel(key);
      for (const waiter of entry.waiting.values()) waiter(null);
      entry.waiting.clear();
    });
    updatePreview(entry);
    return entry;
  };

  /** Selects a place in the document, in the editor that shows it (or a new one) */
  const reveal = async (document, place) => {
    const editor =
      vscode.window.visibleTextEditors.find((e) => e.document.uri.toString() === document.uri.toString()) ??
      (await vscode.window.showTextDocument(document, { viewColumn: vscode.ViewColumn.One, preserveFocus: true }));
    const range = new vscode.Range(place.line - 1, place.column - 1, place.line - 1, (place.endColumn ?? place.column) - 1);
    editor.selection = new vscode.Selection(range.start, range.end);
    editor.revealRange(range, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
  };

  /** Messages from a preview: a clicked step, a clicked error, a link, its scrolling, or what it was asked for */
  const handleMessage = async (entry, message) => {
    if (message.type === "ready") {
      // The page's script runs: it takes the drawing now, and what waited for it goes on
      entry.ready = true;
      show(entry);
      entry.waiting.get("ready")?.(true);
    } else if (message.type === "png") {
      entry.waiting.get(message.id)?.(message);
    } else if (message.type === "save") {
      await saveDiagram(entry.document, message.format === "png" ? "png" : "svg");
    } else if (message.type === "revealLine") {
      // The preview was scrolled: move the editor, and do not echo its scrolling back
      const editor = editorOf(entry.document);
      if (!editor || !syncSettings().toEditor || typeof message.line !== "number") return;
      const line = Math.max(0, Math.min(entry.document.lineCount - 1, Math.floor(message.line)));
      entry.quietUntil = Date.now() + ECHO_MS;
      editor.revealRange(new vscode.Range(line, 0, line, 0), vscode.TextEditorRevealType.AtTop);
    } else if (message.type === "reveal") {
      const place = swim.nodeLocation(entry.document.getText(), message.id);
      if (place) await reveal(entry.document, place);
    } else if (message.type === "revealPosition") {
      await reveal(entry.document, { line: message.line, column: message.column });
    } else if (message.type === "open") {
      const target = swim.linkTarget(String(message.href));
      if (target.kind === "external") {
        if (/^(https?|mailto):/i.test(target.url)) await vscode.env.openExternal(vscode.Uri.parse(target.url));
        return;
      }
      const base = vscode.Uri.joinPath(entry.document.uri, "..");
      for (const path of target.sources) {
        const uri = vscode.Uri.joinPath(base, path);
        try {
          await vscode.workspace.fs.stat(uri);
        } catch {
          continue;
        }
        if (uri.path.endsWith(".swim")) await showPreview(uri, false, entry.panel.viewColumn);
        else await vscode.commands.executeCommand("vscode.open", uri);
        return;
      }
      void vscode.window.showWarningMessage(words().notFound(target.path));
    }
  };

  /** Opens the preview of a .swim file (the active editor's, or the given one) */
  const showPreview = async (uri, toSide, column) => {
    const document =
      uri instanceof vscode.Uri ? await vscode.workspace.openTextDocument(uri) : vscode.window.activeTextEditor?.document;
    if (!document || !isSwim(document)) {
      void vscode.window.showInformationMessage(words().openFirst.preview);
      return;
    }
    const viewColumn = column ?? (toSide ? vscode.ViewColumn.Beside : vscode.window.activeTextEditor?.viewColumn ?? vscode.ViewColumn.Active);
    const existing = previews.get(document.uri.toString());
    if (existing) {
      existing.panel.reveal(viewColumn, toSide);
      return;
    }
    const panel = vscode.window.createWebviewPanel(PREVIEW_TYPE, words().preview(""), { viewColumn, preserveFocus: toSide }, { enableScripts: true, localResourceRoots: [distUri] });
    attach(panel, document);
  };

  /** Waits for an answer of a preview's page (its "ready", or the PNG with an id); null when none comes */
  const answerOf = (entry, id, ask) =>
    new Promise((resolve) => {
      const timer = setTimeout(() => done(null), PREVIEW_ANSWER_MS);
      timer.unref?.();
      const done = (answer) => {
        clearTimeout(timer);
        if (entry.waiting.get(id) === done) entry.waiting.delete(id);
        resolve(answer);
      };
      // One waiter per id: an earlier one gives up
      entry.waiting.get(id)?.(null);
      entry.waiting.set(id, done);
      ask?.();
    });

  /** The PNG of a drawing: the preview's page draws it on a canvas, since this host has none */
  const pngOf = async (document, file) => {
    const key = document.uri.toString();
    if (!previews.has(key)) await showPreview(document.uri, true);
    const entry = previews.get(key);
    if (!entry) return null;
    if (!entry.panel.visible) entry.panel.reveal(undefined, true);
    if (!entry.ready && !(await answerOf(entry, "ready"))) return null;
    const id = `png-${++drawings}`;
    const answer = await answerOf(entry, id, () => void entry.panel.webview.postMessage({ type: "png", id, svg: file.svg, width: file.width, height: file.height, scale: file.scale, background: file.background }));
    return answer ? swim.pngBytes(answer.data) : null;
  };

  /**
   * The document a command is about: the one given (a document, or a file
   * from the explorer), else the active preview's, else the active
   * editor's.
   */
  const documentOf = async (target) => {
    if (target && typeof target.getText === "function") return target;
    if (target instanceof vscode.Uri) {
      try {
        return await vscode.workspace.openTextDocument(target);
      } catch {
        // No file that can be read (from a preview's title menu VS Code gives the panel's own URI): the active one, then
      }
    }
    return [...previews.values()].find((e) => e.panel.active)?.document ?? vscode.window.activeTextEditor?.document;
  };

  /** Saves a diagram as an SVG or a PNG file (DD-070) */
  const saveDiagram = async (target, format) => {
    const document = await documentOf(target);
    if (!document || !isSwim(document)) {
      void vscode.window.showInformationMessage(words().openFirst.save);
      return;
    }
    const name = document.uri.path.split("/").pop();
    const config = vscode.workspace.getConfiguration("suiren");
    const { defaultMode, locale } = settings();
    // As the command line writes it: the file's name as the title, and "auto" colors that follow the reader
    const options = { defaultMode, locale, theme: config.get("theme", "auto"), title: name.replace(/\.[^.]+$/, ""), pngScale: config.get("export.pngScale", 2) };
    const file = await new Promise((resolve) => queue.request(`save:${++drawings}`, { kind: format, text: document.getText(), options }, resolve));
    if ("error" in file) {
      void vscode.window.showErrorMessage(words().cannotSave(name, file.error.line, file.error.column, file.error.message));
      return;
    }
    const uri = await vscode.window.showSaveDialog({
      // An unsaved file has no folder yet
      ...(document.uri.scheme === "untitled" ? {} : { defaultUri: vscode.Uri.joinPath(document.uri, "..", swim.exportName(name, format)) }),
      filters: { [words().image(format.toUpperCase())]: [format] },
      title: words().saveTitle(name, format.toUpperCase()),
    });
    if (!uri) return;
    const bytes = format === "svg" ? Buffer.from(file.svg, "utf8") : await pngOf(document, file);
    if (!bytes) {
      void vscode.window.showErrorMessage(words().noPng(name));
      return;
    }
    await vscode.workspace.fs.writeFile(uri, bytes);
    vscode.window.setStatusBarMessage(words().saved(uri.path.split("/").pop()), 5000);
  };

  // --- The scenarios and the difference from the last commit (DD-100) ---

  /** Tells VS Code that an open list of scenarios is out of date */
  const scenariosChanged = new vscode.EventEmitter();
  /** The read-only document of a .swim file's scenarios: named after the file, which its query names */
  const scenariosUri = (document) => vscode.Uri.from({ scheme: SCENARIOS_SCHEME, path: `${document.uri.path} (scenarios)`, query: document.uri.toString() });
  /** The text of `suiren scenarios` for the document its URI names, made on the render worker */
  const scenariosProvider = {
    onDidChange: scenariosChanged.event,
    async provideTextDocumentContent(uri) {
      let source;
      try {
        source = await vscode.workspace.openTextDocument(vscode.Uri.parse(uri.query));
      } catch {
        return `${words().cannotRead(uri.query)}\n`;
      }
      const name = source.uri.path.split("/").pop();
      const result = await new Promise((resolve) => queue.request(`scenarios:${++drawings}`, { kind: "scenarios", text: source.getText(), options: { name, locale: settings().locale } }, resolve));
      return result.text;
    },
  };
  /** The list of a .swim file's scenarios follows its edits, while it is open */
  const updateScenarios = (document) => {
    const uri = scenariosUri(document).toString();
    if (vscode.workspace.textDocuments.some((d) => d.uri.toString() === uri)) scenariosChanged.fire(scenariosUri(document));
  };
  /** Shows the scenarios of a .swim file beside it, as `suiren scenarios` prints them */
  const showScenarios = async (target) => {
    const document = await documentOf(target);
    if (!document || !isSwim(document)) {
      void vscode.window.showInformationMessage(words().openFirst.scenarios);
      return;
    }
    const uri = scenariosUri(document);
    // An open list is read again
    scenariosChanged.fire(uri);
    await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(uri), { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true, preview: false });
  };

  /** VS Code's Git, once it has found the open repositories; a message when it cannot be used */
  const gitApi = async () => {
    const extension = vscode.extensions?.getExtension("vscode.git");
    if (!extension) return { message: words().gitMissing };
    let api;
    try {
      const git = extension.isActive ? extension.exports : await extension.activate();
      if (!git?.enabled) return { message: words().gitOff };
      api = git.getAPI(1);
    } catch (e) {
      return { message: words().gitError(e instanceof Error ? e.message : String(e)) };
    }
    if (api.state !== "initialized") {
      await /** @type {Promise<void>} */ (
        new Promise((resolve) => {
          const timer = setTimeout(done, GIT_WAIT_MS);
          timer.unref?.();
          const listener = api.onDidChangeState((state) => state === "initialized" && done());
          function done() {
            clearTimeout(timer);
            listener.dispose();
            resolve();
          }
        })
      );
    }
    return { api };
  };

  /** The text of a document's file in git HEAD; a message when there is none */
  const headVersion = async (document, name) => {
    if (document.uri.scheme !== "file") return { message: words().notFile(name) };
    const git = await gitApi();
    if ("message" in git) return git;
    const repository = git.api.getRepository(document.uri);
    if (!repository) return { message: words().notInRepo(name) };
    try {
      return { text: await repository.show("HEAD", document.uri.fsPath) };
    } catch {
      return { message: words().notInHead(name) };
    }
  };

  /** Open panels of the difference from the last commit, by document URI */
  const changesPanels = new Map();
  /** Shows what changed in a .swim file since the last commit: the drawing of `suiren diff` with the changes in words */
  const showChanges = async (target) => {
    const document = await documentOf(target);
    if (!document || !isSwim(document)) {
      void vscode.window.showInformationMessage(words().openFirst.compare);
      return;
    }
    const name = document.uri.path.split("/").pop();
    const head = await headVersion(document, name);
    if ("message" in head) {
      void vscode.window.showInformationMessage(head.message);
      return;
    }
    const { defaultMode, theme, locale } = settings();
    // Named as `suiren diff HEAD-version file.swim` names it: the title after the file, places after HEAD and the file
    const options = { defaultMode, theme, locale, title: name.replace(/\.[^.]+$/, ""), oldName: "HEAD", newName: name };
    const result = await new Promise((resolve) => queue.request(`diff:${++drawings}`, { kind: "diff", old: head.text, text: document.getText(), options }, resolve));
    if ("error" in result) {
      const where = result.error.version === "old" ? words().inHead(name) : name;
      void vscode.window.showErrorMessage(words().cannotCompare(name, where, result.error.line, result.error.column, result.error.message));
      return;
    }
    const key = document.uri.toString();
    let panel = changesPanels.get(key);
    if (panel) panel.reveal(undefined, true);
    else {
      panel = vscode.window.createWebviewPanel(CHANGES_TYPE, words().changes(name), { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true }, { enableScripts: false, localResourceRoots: [] });
      panel.iconPath = vscode.Uri.joinPath(context.extensionUri, "media", "preview.svg");
      changesPanels.set(key, panel);
      panel.onDidDispose(() => changesPanels.get(key) === panel && changesPanels.delete(key));
    }
    panel.webview.html = swim.changesPage({ svg: result.svg, text: result.text, background: result.background, lang: locale });
  };

  /** Updates the preview and problems of a document after edits stop */
  const schedule = (document) => {
    const key = document.uri.toString();
    clearTimeout(timers.get(key));
    timers.set(
      key,
      setTimeout(() => {
        timers.delete(key);
        updateDiagnostics(document);
        if (isSwim(document)) updateScenarios(document);
        const entry = previews.get(key);
        if (entry) updatePreview(entry);
      }, UPDATE_DELAY_MS)
    );
  };

  const refreshAll = () => {
    for (const entry of previews.values()) updatePreview(entry);
    for (const document of vscode.workspace.textDocuments) updateDiagnostics(document);
    void vscode.commands.executeCommand("markdown.preview.refresh");
  };

  /** Lanes, steps, and keywords at the cursor (DD-070) */
  const completionProvider = {
    provideCompletionItems(document, position) {
      const kinds = { lane: vscode.CompletionItemKind.Class, step: vscode.CompletionItemKind.Event, phase: vscode.CompletionItemKind.Module, keyword: vscode.CompletionItemKind.Keyword, arrow: vscode.CompletionItemKind.Operator };
      return swim.completions(document.getText(), kindOf(document), position.line + 1, position.character + 1, settings().locale).map((found) => {
        const item = new vscode.CompletionItem(found.label, kinds[found.kind]);
        item.detail = found.detail;
        item.insertText = found.insertText;
        item.filterText = found.filterText;
        item.sortText = found.sortText;
        item.range = new vscode.Range(position.line, found.column - 1, position.line, position.character);
        // After a lane, its steps
        if (found.more) item.command = { command: "editor.action.triggerSuggest", title: "Suggest" };
        return item;
      });
    },
  };
  const edited = (document, edits) => {
    const edit = new vscode.WorkspaceEdit();
    for (const e of edits) edit.replace(document.uri, rangeOf(e), e.text);
    return edit;
  };
  const diagrams = [{ language: "swimlane" }, { language: "markdown" }];

  context.subscriptions.push(
    diagnostics,
    { dispose: () => queue.dispose() },
    vscode.commands.registerCommand("suiren.showPreview", (uri) => showPreview(uri, false)),
    vscode.commands.registerCommand("suiren.showPreviewToSide", (uri) => showPreview(uri, true)),
    vscode.commands.registerCommand("suiren.saveAsSvg", (uri) => saveDiagram(uri, "svg")),
    vscode.commands.registerCommand("suiren.saveAsPng", (uri) => saveDiagram(uri, "png")),
    scenariosChanged,
    vscode.workspace.registerTextDocumentContentProvider(SCENARIOS_SCHEME, scenariosProvider),
    vscode.commands.registerCommand("suiren.showScenarios", (uri) => showScenarios(uri)),
    vscode.commands.registerCommand("suiren.compareWithHead", (uri) => showChanges(uri)),
    // In .swim files completion comes while typing and after a lane's colon; in Markdown on request
    vscode.languages.registerCompletionItemProvider({ language: "swimlane" }, completionProvider, ":", "：", "+", "＋"),
    vscode.languages.registerCompletionItemProvider({ language: "markdown" }, completionProvider),
    vscode.languages.registerRenameProvider(diagrams, {
      prepareRename(document, position) {
        const target = swim.renameTarget(document.getText(), kindOf(document), position.line + 1, position.character + 1, settings().locale);
        // Outside the diagrams of a Markdown file the rename is another provider's
        if (!target) return undefined;
        if ("error" in target) throw new Error(target.error);
        return { range: rangeOf(target), placeholder: target.name };
      },
      provideRenameEdits(document, position, newName) {
        const [text, kind, line, column] = [document.getText(), kindOf(document), position.line + 1, position.character + 1];
        // VS Code asks the first provider when none prepared the rename: no result hands it on
        if (!swim.renameTarget(text, kind, line, column)) return undefined;
        const result = swim.renameEdits(text, kind, line, column, newName, settings().locale);
        if ("error" in result) throw new Error(result.error);
        return edited(document, result.edits);
      },
    }),
    // Where a step or a lane is defined, and every place it is written: what a rename changes (DD-112)
    vscode.languages.registerDefinitionProvider(diagrams, {
      provideDefinition(document, position) {
        const found = swim.definitionAt(document.getText(), kindOf(document), position.line + 1, position.character + 1, settings().locale);
        return found ? new vscode.Location(document.uri, rangeOf(found)) : undefined;
      },
    }),
    vscode.languages.registerReferenceProvider(diagrams, {
      provideReferences(document, position, referenceContext) {
        const found = swim.referencesAt(document.getText(), kindOf(document), position.line + 1, position.character + 1, referenceContext.includeDeclaration, settings().locale);
        return found ? found.map((place) => new vscode.Location(document.uri, rangeOf(place))) : undefined;
      },
    }),
    vscode.languages.registerCodeActionsProvider(
      diagrams,
      {
        provideCodeActions(document, _range, actionContext) {
          const ours = actionContext.diagnostics.filter((d) => d.source === "suiren");
          if (ours.length === 0) return [];
          const at = (d) => ({ line: d.range.start.line + 1, column: d.range.start.character + 1, code: String(d.code) });
          return swim.quickFixes(document.getText(), kindOf(document), ours.map(at), settings().locale).map((fix) => {
            const action = new vscode.CodeAction(fix.title, vscode.CodeActionKind.QuickFix);
            action.edit = edited(document, fix.edits);
            action.diagnostics = ours.filter((d) => at(d).line === fix.line && at(d).column === fix.column && at(d).code === fix.code);
            action.isPreferred = fix.preferred;
            return action;
          });
        },
      },
      { providedCodeActionKinds: [vscode.CodeActionKind.QuickFix] }
    ),
    // Zoom of the active .swim preview (DD-056); keys bound while it has focus
    ...[
      ["zoomIn", "in"],
      ["zoomOut", "out"],
      ["resetZoom", "reset"],
      ["zoomToFit", "fit"],
      ["zoomToWidth", "width"],
    ].map(([name, action]) =>
      vscode.commands.registerCommand(`suiren.preview.${name}`, () => {
        const entry = [...previews.values()].find((e) => e.panel.active) ?? [...previews.values()].find((e) => e.panel.visible);
        if (entry) void entry.panel.webview.postMessage({ type: "zoom", action });
      })
    ),
    vscode.window.registerWebviewPanelSerializer(PREVIEW_TYPE, {
      async deserializeWebviewPanel(panel, state) {
        // What the page kept with setState (webview-main.js)
        const kept = /** @type {{ uri?: unknown } | undefined} */ (state);
        if (!kept || typeof kept.uri !== "string") {
          panel.dispose();
          return;
        }
        try {
          attach(panel, await vscode.workspace.openTextDocument(vscode.Uri.parse(kept.uri)));
        } catch {
          panel.dispose();
        }
      },
    }),
    vscode.languages.registerDocumentSymbolProvider(
      { language: "swimlane" },
      {
        provideDocumentSymbols(document) {
          // The statement, and its name for the selection (DD-112)
          const whole = (p) => new vscode.Range(p.line - 1, p.column - 1, p.line - 1, p.endColumn - 1);
          const name = (p) => new vscode.Range(p.line - 1, p.nameColumn - 1, p.line - 1, p.nameEndColumn - 1);
          return swim.outline(document.getText(), settings().locale).map((lane) => {
            const symbol = new vscode.DocumentSymbol(lane.name, lane.detail, vscode.SymbolKind.Class, whole(lane), name(lane));
            symbol.children = lane.steps.map((step) => {
              return new vscode.DocumentSymbol(step.name, step.detail, step.type === "decision" ? vscode.SymbolKind.Boolean : vscode.SymbolKind.Event, whole(step), name(step));
            });
            return symbol;
          });
        },
      }
    ),
    vscode.workspace.onDidOpenTextDocument(updateDiagnostics),
    vscode.workspace.onDidChangeTextDocument((event) => {
      if (isChecked(event.document)) schedule(event.document);
    }),
    vscode.workspace.onDidCloseTextDocument((document) => diagnostics.delete(document.uri)),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration("suiren")) refreshAll();
    }),
    vscode.window.onDidChangeActiveColorTheme(() => refreshAll()),
    // The preview follows the editor's scrolling and its cursor (DD-055)
    vscode.window.onDidChangeTextEditorVisibleRanges((event) => {
      const entry = previews.get(event.textEditor.document.uri.toString());
      if (!entry || !event.visibleRanges.length || Date.now() < (entry.quietUntil ?? 0) || !syncSettings().fromEditor) return;
      const { line: cursor, character: column } = event.textEditor.selection.active;
      const shown = event.visibleRanges.some((r) => r.start.line <= cursor && cursor <= r.end.line);
      void entry.panel.webview.postMessage({ type: "scrollToLine", line: event.visibleRanges[0].start.line, cursor: shown ? cursor : null, column });
    }),
    vscode.window.onDidChangeTextEditorSelection((event) => {
      const entry = previews.get(event.textEditor.document.uri.toString());
      if (entry) void entry.panel.webview.postMessage({ type: "cursor", line: event.selections[0].active.line, column: event.selections[0].active.character });
    })
  );
  for (const document of vscode.workspace.textDocuments) updateDiagnostics(document);

  return {
    extendMarkdownIt(md) {
      return md.use(markdownItSuiren, settings);
    },
  };
}

function deactivate() {}

module.exports = { activate, deactivate, settings };
