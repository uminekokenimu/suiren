/**
 * A fake of the parts of the `vscode` API that vscode/extension.cjs uses, so
 * the extension can run in Node tests and in the visual check (DD-052,
 * DD-053). It records what the extension does: diagnostics, webview panels
 * and their messages, registered commands and providers, executed commands,
 * selections, save dialogs, and written files. Content providers give the
 * documents of their schemes, and `state.extensions` holds the extensions
 * that `vscode.extensions.getExtension` finds (such as a fake of VS Code's
 * Git, DD-100).
 */

import Module, { createRequire } from "node:module";
import { posix } from "node:path";

/** The real timers, also in tests that mock setTimeout */
const realSetTimeout = globalThis.setTimeout;
const realClearTimeout = globalThis.clearTimeout;
/** How long a test waits for a message to a panel before it fails */
const WAIT_MS = 15000;

/** Creates a fresh fake; `state` is what tests read and change. */
export function createFakeVscode({ files = {}, config = {}, themeKind = 1, language = "en" } = {}) {
  const listeners = { config: [], open: [], change: [], close: [], theme: [], visibleRanges: [], selection: [] };
  const state = {
    config,
    themeKind,
    language,
    files,
    commands: new Map(),
    executed: [],
    external: [],
    diagnostics: new Map(),
    symbolProviders: [],
    completionProviders: [],
    renameProviders: [],
    definitionProviders: [],
    referenceProviders: [],
    codeActionProviders: [],
    /** What showSaveDialog answers: a Uri, or undefined for a cancelled dialog */
    saveTo: undefined,
    saveDialogs: [],
    written: new Map(),
    statusMessages: [],
    serializers: new Map(),
    panels: [],
    documents: [],
    visibleTextEditors: [],
    activeTextEditor: undefined,
    messages: [],
    /** Text document content providers by scheme */
    contentProviders: new Map(),
    /** Other extensions by id: `{ isActive, exports, activate() }` */
    extensions: {},
    listeners,
  };

  class Uri {
    constructor(scheme, path, fragment = "", query = "") {
      this.scheme = scheme;
      this.path = path;
      this.fragment = fragment;
      this.query = query;
    }
    static from({ scheme, path = "", query = "", fragment = "" }) {
      return new Uri(scheme, path, fragment, query);
    }
    static parse(text) {
      const m = /^([a-z][a-z0-9+.-]*):(?:\/\/)?([^#]*)(?:#(.*))?$/i.exec(text);
      if (!m) return new Uri("file", text);
      const uri = new Uri(m[1].toLowerCase(), m[2].startsWith("/") || m[1].toLowerCase() !== "file" ? m[2] : `/${m[2]}`, m[3] ?? "");
      if (uri.scheme !== "file") uri.raw = text;
      return uri;
    }
    static file(path) {
      return new Uri("file", path);
    }
    static joinPath(base, ...segments) {
      return new Uri(base.scheme, posix.normalize(posix.join(base.path, ...segments)));
    }
    get fsPath() {
      return this.path;
    }
    toString() {
      if (this.raw) return this.raw;
      return this.scheme === "file" ? `file://${this.path}` : `${this.scheme}:${this.path}${this.query ? `?${encodeURIComponent(this.query)}` : ""}${this.fragment ? `#${this.fragment}` : ""}`;
    }
  }
  class Position {
    constructor(line, character) {
      this.line = line;
      this.character = character;
    }
  }
  class Range {
    constructor(startLine, startCharacter, endLine, endCharacter) {
      this.start = new Position(startLine, startCharacter);
      this.end = new Position(endLine, endCharacter);
    }
  }
  class Selection extends Range {
    constructor(anchor, active) {
      super(anchor.line, anchor.character, active.line, active.character);
      this.anchor = anchor;
      this.active = active;
    }
  }
  class Diagnostic {
    constructor(range, message, severity) {
      this.range = range;
      this.message = message;
      this.severity = severity;
    }
  }
  class DocumentSymbol {
    constructor(name, detail, kind, range, selectionRange) {
      Object.assign(this, { name, detail, kind, range, selectionRange, children: [] });
    }
  }
  class CompletionItem {
    constructor(label, kind) {
      this.label = label;
      this.kind = kind;
    }
  }
  class Location {
    constructor(uri, range) {
      this.uri = uri;
      this.range = range;
    }
  }
  class CodeAction {
    constructor(title, kind) {
      this.title = title;
      this.kind = kind;
    }
  }
  /** Records the replacements; `applied(text)` gives the text after them */
  class WorkspaceEdit {
    constructor() {
      this.edits = [];
    }
    replace(uri, range, text) {
      this.edits.push({ uri, range, text });
    }
    applied(source) {
      const lines = source.split("\n");
      const offset = (p) => lines.slice(0, p.line).reduce((sum, l) => sum + l.length + 1, 0) + p.character;
      let text = source;
      for (const e of [...this.edits].sort((a, b) => offset(b.range.start) - offset(a.range.start))) text = text.slice(0, offset(e.range.start)) + e.text + text.slice(offset(e.range.end));
      return text;
    }
  }
  class EventEmitter {
    constructor() {
      this.listeners = [];
      this.event = (listener) => {
        this.listeners.push(listener);
        return { dispose: () => this.listeners.splice(this.listeners.indexOf(listener) >>> 0, 1) };
      };
    }
    fire(value) {
      for (const l of [...this.listeners]) l(value);
    }
    dispose() {
      this.listeners = [];
    }
  }
  const event = (list) => (listener) => {
    list.push(listener);
    return { dispose() {} };
  };

  /** A text document whose text the test can change */
  const document = (path, text, languageId = path.endsWith(".swim") ? "swimlane" : path.endsWith(".md") ? "markdown" : "plaintext") => {
    const doc = {
      uri: Uri.file(path),
      languageId,
      text,
      getText: () => doc.text,
      get lineCount() {
        return doc.text.split(/\r?\n/).length;
      },
    };
    state.documents.push(doc);
    return doc;
  };
  const editorFor = (doc, viewColumn = 1) => {
    const editor = {
      document: doc,
      viewColumn,
      selection: new Selection(new Position(0, 0), new Position(0, 0)),
      visibleRanges: [new Range(0, 0, 29, 0)],
      revealed: null,
      revealType: null,
      revealRange(range, type) {
        editor.revealed = range;
        editor.revealType = type;
      },
    };
    return editor;
  };

  const vscode = {
    Uri,
    Position,
    Range,
    Selection,
    Diagnostic,
    DocumentSymbol,
    CompletionItem,
    CodeAction,
    Location,
    WorkspaceEdit,
    EventEmitter,
    CompletionItemKind: { Class: 6, Module: 8, Keyword: 13, Event: 22, Operator: 23 },
    CodeActionKind: { QuickFix: { value: "quickfix" } },
    DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2, Hint: 3 },
    SymbolKind: { Class: 4, Event: 23, Boolean: 16 },
    ViewColumn: { Active: -1, Beside: -2, One: 1, Two: 2 },
    TextEditorRevealType: { InCenterIfOutsideViewport: 2, AtTop: 3 },
    ColorThemeKind: { Light: 1, Dark: 2, HighContrast: 3, HighContrastLight: 4 },
    env: {
      get language() {
        return state.language;
      },
      async openExternal(uri) {
        state.external.push(uri.toString());
        return true;
      },
    },
    workspace: {
      getConfiguration: (section) => ({
        get: (key, fallback) => (section === "suiren" && key in state.config ? state.config[key] : fallback),
      }),
      onDidChangeConfiguration: event(listeners.config),
      onDidOpenTextDocument: event(listeners.open),
      onDidChangeTextDocument: event(listeners.change),
      onDidCloseTextDocument: event(listeners.close),
      get textDocuments() {
        return state.documents;
      },
      async openTextDocument(uri) {
        const found = state.documents.find((d) => d.uri.toString() === uri.toString());
        if (found) return found;
        const provider = state.contentProviders.get(uri.scheme);
        if (provider) {
          // A provided document: read-only, plain text, read again when its provider says it changed
          const doc = document(uri.path, await provider.provideTextDocumentContent(uri), "plaintext");
          doc.uri = uri;
          doc.reads = 1;
          return doc;
        }
        if (!(uri.path in state.files)) throw new Error(`no file ${uri.path}`);
        return document(uri.path, state.files[uri.path]);
      },
      registerTextDocumentContentProvider(scheme, provider) {
        state.contentProviders.set(scheme, provider);
        const listening = provider.onDidChange?.(async (uri) => {
          const doc = state.documents.find((d) => d.uri.toString() === uri.toString());
          if (!doc) return;
          doc.text = await provider.provideTextDocumentContent(uri);
          doc.reads++;
          for (const l of listeners.change) l({ document: doc, contentChanges: [] });
        });
        return {
          dispose() {
            listening?.dispose();
            if (state.contentProviders.get(scheme) === provider) state.contentProviders.delete(scheme);
          },
        };
      },
      fs: {
        async stat(uri) {
          if (!(uri.path in state.files) && !state.documents.some((d) => d.uri.path === uri.path)) throw new Error("FileNotFound");
          return { type: 1 };
        },
        async writeFile(uri, bytes) {
          state.written.set(uri.path, bytes);
        },
      },
    },
    window: {
      get activeColorTheme() {
        return { kind: state.themeKind };
      },
      onDidChangeActiveColorTheme: event(listeners.theme),
      onDidChangeTextEditorVisibleRanges: event(listeners.visibleRanges),
      onDidChangeTextEditorSelection: event(listeners.selection),
      get activeTextEditor() {
        return state.activeTextEditor;
      },
      get visibleTextEditors() {
        return state.visibleTextEditors;
      },
      async showTextDocument(doc, options) {
        const editor = editorFor(doc, options?.viewColumn ?? 1);
        state.visibleTextEditors.push(editor);
        return editor;
      },
      showInformationMessage: async (text) => void state.messages.push(text),
      showWarningMessage: async (text) => void state.messages.push(text),
      showErrorMessage: async (text) => void state.messages.push(text),
      setStatusBarMessage: (text, hideAfter) => {
        state.statusMessages.push({ text, hideAfter });
        return { dispose() {} };
      },
      async showSaveDialog(options) {
        state.saveDialogs.push(options);
        return state.saveTo;
      },
      createWebviewPanel(viewType, title, showOptions, options) {
        const panel = {
          viewType,
          title,
          showOptions,
          options,
          viewColumn: typeof showOptions === "object" ? showOptions.viewColumn : showOptions,
          revealed: [],
          disposed: false,
          receive: [],
          disposeListeners: [],
          webview: {
            html: "",
            options: {},
            cspSource: "vscode-webview://fake",
            posted: [],
            asWebviewUri: (uri) => new Uri("vscode-webview-resource", uri.path),
            postMessage: async (message) => {
              panel.webview.posted.push(message);
              for (const check of [...panel.waiters]) check();
            },
            onDidReceiveMessage: (listener) => {
              panel.receive.push(listener);
              return { dispose() {} };
            },
          },
          reveal(column, preserveFocus) {
            panel.revealed.push({ column, preserveFocus });
          },
          onDidDispose: (listener) => {
            panel.disposeListeners.push(listener);
            return { dispose() {} };
          },
          viewStateListeners: [],
          visible: true,
          active: false,
          onDidChangeViewState: (listener) => {
            panel.viewStateListeners.push(listener);
            return { dispose() {} };
          },
          /** Hides or shows the panel, as switching tabs does */
          setVisible(visible) {
            panel.visible = visible;
            for (const l of panel.viewStateListeners) l({ webviewPanel: panel });
          },
          dispose() {
            panel.disposed = true;
            for (const l of panel.disposeListeners) l();
          },
          /** Sends a message as the webview's script would */
          async send(message) {
            for (const l of panel.receive) await l(message);
          },
          waiters: [],
          /**
           * Waits for a message to the webview that `accepts` it, among those
           * from index `from` on (drawings come from a worker thread, later).
           * Resolves with the message and its index.
           */
          sent(accepts, from = 0) {
            return new Promise((resolve, reject) => {
              const timer = realSetTimeout(() => reject(new Error("no such message was sent to the panel")), WAIT_MS);
              const check = () => {
                const index = panel.webview.posted.findIndex((m, i) => i >= from && accepts(m));
                if (index < 0) return;
                realClearTimeout(timer);
                panel.waiters.splice(panel.waiters.indexOf(check), 1);
                resolve({ message: panel.webview.posted[index], index });
              };
              panel.waiters.push(check);
              check();
            });
          },
        };
        state.panels.push(panel);
        return panel;
      },
      registerWebviewPanelSerializer(viewType, serializer) {
        state.serializers.set(viewType, serializer);
        return { dispose() {} };
      },
    },
    languages: {
      createDiagnosticCollection: (name) => ({
        name,
        set: (uri, items) => void state.diagnostics.set(uri.toString(), items),
        delete: (uri) => void state.diagnostics.delete(uri.toString()),
        get: (uri) => state.diagnostics.get(uri.toString()),
        dispose() {},
      }),
      registerDocumentSymbolProvider(selector, provider) {
        state.symbolProviders.push({ selector, provider });
        return { dispose() {} };
      },
      registerCompletionItemProvider(selector, provider, ...triggerCharacters) {
        state.completionProviders.push({ selector, provider, triggerCharacters });
        return { dispose() {} };
      },
      registerRenameProvider(selector, provider) {
        state.renameProviders.push({ selector, provider });
        return { dispose() {} };
      },
      registerDefinitionProvider(selector, provider) {
        state.definitionProviders.push({ selector, provider });
        return { dispose() {} };
      },
      registerReferenceProvider(selector, provider) {
        state.referenceProviders.push({ selector, provider });
        return { dispose() {} };
      },
      registerCodeActionsProvider(selector, provider, metadata) {
        state.codeActionProviders.push({ selector, provider, metadata });
        return { dispose() {} };
      },
    },
    extensions: {
      getExtension: (id) => state.extensions[id],
    },
    commands: {
      registerCommand(id, handler) {
        state.commands.set(id, handler);
        return { dispose() {} };
      },
      async executeCommand(id, ...args) {
        state.executed.push([id, ...args]);
        if (state.commands.has(id)) return state.commands.get(id)(...args);
        return undefined;
      },
    },
  };

  return {
    vscode,
    state,
    /** Adds a document; with `active`, shows it in the active editor */
    open(path, text, { active = false } = {}) {
      const doc = document(path, text);
      for (const l of listeners.open) l(doc);
      if (active) {
        const editor = editorFor(doc);
        state.visibleTextEditors.push(editor);
        state.activeTextEditor = editor;
      }
      return doc;
    },
    /** Changes a document's text and fires the change event */
    edit(doc, text) {
      doc.text = text;
      for (const l of listeners.change) l({ document: doc, contentChanges: [] });
    },
    close(doc) {
      state.documents.splice(state.documents.indexOf(doc), 1);
      for (const l of listeners.close) l(doc);
    },
    changeConfig(values) {
      Object.assign(state.config, values);
      for (const l of listeners.config) l({ affectsConfiguration: (section) => section === "suiren" || section.startsWith("suiren.") });
    },
    changeTheme(kind) {
      state.themeKind = kind;
      for (const l of listeners.theme) l({ kind });
    },
    /** Scrolls an editor so the given line is at its top */
    scrollEditor(editor, top, lines = 30) {
      editor.visibleRanges = [new Range(top, 0, top + lines - 1, 0)];
      for (const l of listeners.visibleRanges) l({ textEditor: editor, visibleRanges: editor.visibleRanges });
    },
    /** Waits until something is true that the extension does later (after a drawing, after a dialog) */
    until(holds) {
      return new Promise((resolve, reject) => {
        const timer = realSetTimeout(() => reject(new Error("the wait was not over in time")), WAIT_MS);
        const look = () => {
          if (!holds()) return void setImmediate(look);
          realClearTimeout(timer);
          resolve();
        };
        look();
      });
    },
    /** Moves an editor's cursor */
    moveCursor(editor, line, character = 0) {
      editor.selection = new Selection(new Position(line, character), new Position(line, character));
      for (const l of listeners.selection) l({ textEditor: editor, selections: [editor.selection] });
    },
  };
}

/**
 * Loads vscode/extension.cjs with the fake in place of `vscode`, fresh each
 * time, so every test gets its own settings.
 *
 * @returns The extension module
 */
export function loadExtension(fake) {
  const require = createRequire(import.meta.url);
  const resolve = Module._resolveFilename;
  require.cache.vscode = { id: "vscode", filename: "vscode", loaded: true, exports: fake.vscode };
  Module._resolveFilename = function (request, ...rest) {
    return request === "vscode" ? "vscode" : resolve.call(this, request, ...rest);
  };
  const path = require.resolve("../vscode/extension.cjs");
  delete require.cache[path];
  try {
    return require(path);
  } finally {
    Module._resolveFilename = resolve;
    delete require.cache.vscode;
    delete require.cache[path];
  }
}
