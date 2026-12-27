/**
 * One test for the escaping of every output (found by a review).
 *
 * Markup and script are put into every text a diagram has (lane, group, phase,
 * every shape of step, label, note, mark, title, comment, legend, the targets of
 * links) and into the texts that come from elsewhere (the options `title`,
 * `description`, `idPrefix`, `imageDir`, the info
 * string of a block, the names of files in a difference, the fields of the VS
 * Code pages), and every output is read the way a browser reads markup:
 *
 * - the SVG of `render`, `renderScrollable`, `renderMarkdown`, the SVG files and
 *   the image links of `syncMarkdownImages` (the Markdown rendered again), the
 *   markdown-it and remark plugins, `renderDiff`, and the HTML of the VS Code
 *   extension (its preview page, the drawing of a preview, the page of changes,
 *   the Markdown preview in the extension's own engine, with the fake `vscode`).
 *
 * What the check sees: a small HTML tokenizer (below) reads each output as a
 * browser reads markup that has no raw-text trick left to play: tags, attributes
 * (quoted either way or not), comments, CDATA, the raw text of `style` and
 * `script`, entities. It then asks, for each output, that
 *
 * 1. no element, no `(element, attribute)` pair and no comment appears that the
 *    same output of a harmless source does not have (so a payload that changes
 *    the markup, breaks out of an attribute value or ends a comment, a title or
 *    a style early is found, also when its words are changed on the way), that the
 *    elements which can run or load something (`script`, `style`, `a`, `img`,
 *    `iframe`, ...) are as many as in the harmless output, and that no `on*`
 *    attribute or `srcdoc` exists at all;
 * 2. every `&` is a complete entity and no `<` is raw in text or in a value, no
 *    character is one that XML forbids, and every value of `href`, `src` and the
 *    like has a scheme that is allowed (`http`, `https`, `mailto`) or none, after
 *    the stripping of control characters, spaces, tabs and line breaks that a
 *    browser does;
 * 3. the text that the drawing is written with is still there, as the payload
 *    wrote it, once the entities are decoded once (so "changed on the way" and
 *    "decoded twice" are found, and a payload is shown as text, not lost).
 *
 * What it cannot see: how a real browser, a real Markdown renderer other than
 * markdown-it, or a real VS Code treats the output (that is for the visual
 * check); a script that a browser would run from a text node by a feature that
 * needs no element (none exists for HTML or SVG); a link target that a browser
 * opens although its scheme is not one the check names (such as `//host/path`,
 * which the language accepts as a relative path); the plain texts (the text of a
 * difference, error messages in a terminal), which are
 * not markup and which their readers must escape themselves (the VS Code preview
 * puts an error into `textContent`; a test below reads that line of the script).
 * Where an output differs from a harmless one only in a way that is no markup (a
 * different text, a wider box), the check passes, as it should.
 */

import { describe, it, before, after } from "node:test";
import assert from "node:assert";
import { readFileSync } from "node:fs";
import MarkdownIt from "markdown-it";
import {
  render,
  renderScrollable,
  renderMarkdown,
  syncMarkdownImages,
  renderDiff,
  diffDiagrams,
  diffText,
  layout,
  parse,
  renderLayout,
  markdownItSuiren,
  remarkSuiren,
} from "../dist/index.js";
import { prepareExtension } from "../vscode/prepare.mjs";
import { createFakeVscode, loadExtension } from "./fake-vscode.js";

// --- The tokenizer ------------------------------------------------------------

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
/** Characters that XML 1.0 allows (and so every parser of SVG) */
const XML_CHAR = /^[\t\n\r -퟿-�\u{10000}-\u{10FFFF}]*$/u;
/** Attributes that hold a URL */
const URL_ATTRIBUTES = new Set(["href", "xlink:href", "src", "action", "formaction", "data", "srcset", "poster", "background", "ping"]);
/** The schemes a link may have; none means a relative path */
const ALLOWED_SCHEMES = new Set(["http", "https", "mailto"]);
/** Elements of which a payload must not make more than the harmless output has */
const COUNTED = ["script", "style", "a", "svg", "div", "p", "pre", "code", "img", "span", "image", "use", "foreignObject", "iframe", "object", "embed", "link", "meta", "base", "form", "x-pwn"];

/** Decodes the entities of a text once, as a parser does; anything else with an `&` is a problem */
function decode(text, problems, where) {
  return text.replace(/&(?:#x([0-9a-f]+)|#([0-9]+)|([a-z]+));|&/gi, (m, hex, dec, name) => {
    if (m === "&") {
      problems.push(`a bare "&" in ${where}`);
      return m;
    }
    if (name !== undefined) {
      if (!(name in ENTITIES)) problems.push(`entity ${m} in ${where}`);
      return ENTITIES[name] ?? m;
    }
    return String.fromCodePoint(hex !== undefined ? parseInt(hex, 16) : parseInt(dec, 10));
  });
}

/**
 * Reads markup as a browser would: what elements and attributes it holds, its
 * comments, its links, its text, and what is wrong with it.
 *
 * @param {string} html
 * @param {{ xml?: boolean }} [options] - `xml: false` where markdown-it copies the document's own code blocks
 * @returns {{ elements: Map<string, number>, attrs: Set<string>, comments: string[], links: { element: string, name: string, value: string }[], text: string, problems: string[] }}
 */
function scan(html, { xml = true } = {}) {
  const out = { elements: new Map(), attrs: new Set(), comments: [], links: [], text: "", problems: [] };
  const problem = (message) => out.problems.push(message);
  if (xml && !XML_CHAR.test(html)) problem("a character that XML forbids");
  let i = 0;
  let textStart = 0;
  const flushText = (end) => {
    const raw = html.slice(textStart, end);
    if (raw.includes("<")) problem(`a raw "<" in text: ${JSON.stringify(raw.slice(raw.indexOf("<"), raw.indexOf("<") + 30))}`);
    out.text += decode(raw, out.problems, "text");
  };
  while (i < html.length) {
    if (html[i] !== "<") {
      i++;
      continue;
    }
    flushText(i);
    if (html.startsWith("<!--", i)) {
      const end = html.indexOf("-->", i + 4);
      if (end < 0) {
        problem("a comment that does not end");
        return out;
      }
      out.comments.push(html.slice(i + 4, end));
      i = textStart = end + 3;
    } else if (html.startsWith("<![CDATA[", i)) {
      // Foreign content reads this as text, HTML as a comment: both must see the same, so none is allowed
      problem("a CDATA section");
      const end = html.indexOf("]]>", i);
      i = textStart = end < 0 ? html.length : end + 3;
    } else if (html.startsWith("<!", i) || html.startsWith("<?", i)) {
      const end = html.indexOf(">", i);
      i = textStart = end < 0 ? html.length : end + 1;
    } else if (html.startsWith("</", i)) {
      const end = html.indexOf(">", i);
      if (end < 0 || !/^<\/[A-Za-z][^\s/>]*\s*$/.test(html.slice(i, end))) problem(`an end tag that is no end tag: ${JSON.stringify(html.slice(i, i + 30))}`);
      i = textStart = end < 0 ? html.length : end + 1;
    } else {
      const open = /^<([A-Za-z][^\s/>]*)/.exec(html.slice(i, i + 200));
      if (!open) {
        problem(`a "<" that starts no tag: ${JSON.stringify(html.slice(i, i + 30))}`);
        i++;
        textStart = i;
        continue;
      }
      const name = open[1];
      out.elements.set(name, (out.elements.get(name) ?? 0) + 1);
      i += open[0].length;
      // The attributes
      for (;;) {
        while (/\s/.test(html[i] ?? "")) i++;
        if (i >= html.length) {
          problem(`a tag that does not end: ${name}`);
          return out;
        }
        if (html[i] === ">") {
          i++;
          break;
        }
        if (html[i] === "/") {
          i++;
          continue;
        }
        const attr = /^[^\s=>/]+/.exec(html.slice(i, i + 200))?.[0];
        if (attr === undefined || !/^[A-Za-z_:][-A-Za-z0-9_:.]*$/.test(attr)) {
          problem(`an attribute name that is no name: ${JSON.stringify(html.slice(i, i + 30))}`);
          return out;
        }
        i += attr.length;
        while (/\s/.test(html[i] ?? "")) i++;
        let value = "";
        if (html[i] === "=") {
          i++;
          while (/\s/.test(html[i] ?? "")) i++;
          const quote = html[i];
          if (quote === '"' || quote === "'") {
            const end = html.indexOf(quote, i + 1);
            if (end < 0) {
              problem(`a value that does not end: ${name} ${attr}`);
              return out;
            }
            value = html.slice(i + 1, end);
            i = end + 1;
          } else {
            const unquoted = /^[^\s>]*/.exec(html.slice(i))[0];
            problem(`an unquoted value: ${name} ${attr}=${unquoted}`);
            value = unquoted;
            i += unquoted.length;
          }
        }
        if (xml && value.includes("<")) problem(`a raw "<" in the value of ${name} ${attr}`);
        const decoded = decode(value, out.problems, `${name} ${attr}`);
        out.attrs.add(`${name}@${attr}`);
        if (/^on/i.test(attr) || attr.toLowerCase() === "srcdoc") problem(`the attribute ${attr} on ${name}`);
        if (URL_ATTRIBUTES.has(attr.toLowerCase())) out.links.push({ element: name, name: attr, value: decoded });
      }
      // The raw text of style and script runs to the first end tag, in HTML and as an element in XML alike,
      // so a "<" inside must not exist
      if (/^(style|script)$/i.test(name)) {
        const found = html.slice(i).search(new RegExp(`</${name}`, "i"));
        const close = found < 0 ? -1 : i + found;
        if (close < 0) {
          problem(`a ${name} that does not end`);
          return out;
        }
        if (html.slice(i, close).includes("<")) problem(`a "<" inside ${name}`);
        out.text += html.slice(i, close);
        i = close;
      }
      textStart = i;
    }
  }
  flushText(html.length);
  return out;
}

/** The scheme a browser finds in a URL, or "" for a relative one: it removes what it ignores first */
function schemeOf(url) {
  const cleaned = url.replace(/^[\u0000- ]+/, "").replace(/[\t\n\r]/g, "");
  return /^([A-Za-z][A-Za-z0-9+.-]*):/.exec(cleaned)?.[1].toLowerCase() ?? "";
}

/** The comments and the elements that are counted, as `name=count` pairs */
function counts(scanned) {
  return `comments=${scanned.comments.length} ` + COUNTED.map((name) => `${name}=${scanned.elements.get(name) ?? 0}`).join(" ");
}

/** No white space: names wrap, and the text of a name may be cut in two lines */
const squeeze = (text) => text.replace(/\s+/g, "");
/** What the drawing keeps of a text: a character that XML forbids is written as a space */
const written = (text) => squeeze(text.replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, " "));

// --- The payloads -------------------------------------------------------------

/** Payloads for every text of a diagram */
const NORMAL = [
  "<script>alert(1)</script>",
  "<img src=x onerror=alert(1)>",
  "<svg onload=alert(1)>",
  '"><x-pwn a="1">',
  "'><x-pwn a='1'>",
  '" onmouseover="alert(1)',
  "' onfocus='alert(1)",
  "x\"y'z",
  "]]><x-pwn>",
  "</title><x-pwn>",
  "</desc><x-pwn>",
  "</style><x-pwn>",
  "</text></g></svg><x-pwn>",
  "</div></p><x-pwn>",
  "&lt;x-pwn&gt;",
  "&#x3c;x-pwn&#x3e;",
  "&#60;x-pwn>",
  "&amp",
  "&amp;lt;",
  "a&b",
  "<![CDATA[x]]>",
  '<?xml version="1.0"?>',
  "[x](javascript:alert(1))",
  "](javascript:alert(1))",
  '![x](https://e.example/x.png "t" onerror=1)',
  // Text that ends the alt text of an image and starts another image or a link, in the Markdown of the image sync
  "](https://e.example/x.png) ![y",
  "](https://e.example/) [y",
  "`x` *y* _z_ \\",
  "x\u0001y\u0008z\ufffe",
];

/** Payloads that the language reads as syntax in some places (an arrow, a comment, an equals sign, a brace, a bracket) */
const SYNTAX = ["--!><x-pwn>", "<!-- x -->", "--><x-pwn>", "<!-- suiren:end -->", "x --> y", "x # y", "x = y", "x } y", "x ))] y", "x ..> y", "x ]] y"];

/** Targets of links that must be refused (or, being no scheme to a browser, be harmless) */
const BAD_TARGETS = [
  "javascript:alert(1)",
  "JaVaScRiPt:alert(1)",
  " javascript:alert(1)",
  "\tjavascript:alert(1)",
  "\u0001javascript:alert(1)",
  "java\tscript:alert(1)",
  "java\u0000script:alert(1)",
  "​javascript:alert(1)",
  "java&#x3A;script:alert(1)",
  "&#106;avascript:alert(1)",
  "javascript&colon;alert(1)",
  "javascript:alert(1)//https://example.com",
  "data:text/html,<script>alert(1)</script>",
  "DATA:text/html;base64,PHNjcmlwdD4=",
  "vbscript:msgbox(1)",
  "file:///etc/passwd",
  "ftp://example.com/x",
  "blob:https://example.com/x",
  "about:blank",
  "tel:+15551234",
  "x:y/z.svg#a",
];
/** Targets that must keep working, some with payloads of their own */
const GOOD_TARGETS = [
  "https://example.com/a?b=1&c=2",
  "HTTPS://EXAMPLE.COM/",
  "http://example.com/",
  "mailto:a@example.com",
  "mailto:a@example.com?subject=<x-pwn>",
  "detail.svg",
  "../other/detail.svg#top",
  "sub/dir/x.html",
  "#anchor",
  "#top",
  'x"onerror="alert(1).svg',
  "x'onerror='alert(1).svg",
  "<x-pwn>.svg",
  "x&amp;y.svg",
  "x&.svg",
  "https://example.com/\"><x-pwn>",
  "javascript.svg",
  "javascript/x.svg",
];

// --- The sources --------------------------------------------------------------

/** The texts of a diagram: each key is one place a text can stand */
const KEYS = ["title", "comment", "lane", "lane2", "group", "phase", "start", "decision", "end", "sub", "fork", "doc", "store", "timer", "msg", "task", "label", "label2", "note", "legend"];
/** The words in front of a payload, for finding it again in the drawing */
const WORDS = { title: "T", lane: "Lane", lane2: "Other", group: "G", phase: "Ph", start: "Start", decision: "Dec", end: "End", sub: "Sub", doc: "Doc", store: "Store", timer: "Timer", msg: "Msg", task: "Task", label: "L", label2: "M", note: "N", legend: "Leg" };

/** A source with `values` in the places they name and a harmless word in the others */
function build(values = {}, target = "detail.svg") {
  const v = (key) => (values[key] === undefined ? "Ok" : values[key]);
  return [
    "swimlane",
    `title ${WORDS.title}${v("title")}`,
    `# C${v("comment")}`,
    `A = Lane${v("lane")}`,
    `B = Other${v("lane2")}`,
    "C = Third",
    `group A, B = G${v("group")}`,
    `phase Ph${v("phase")}`,
    `A: (Start${v("start")}) --L${v("label")}--> B: <Dec${v("decision")}?>`,
    `B: <Dec${v("decision")}?> --y--> C: ((End${v("end")}))`,
    `B: <Dec${v("decision")}?> ..M${v("label2")}..> A: [[Sub${v("sub")}]]`,
    `A: [=F${v("fork")}=] --> B: [/Doc${v("doc")}/]`,
    `B: [(Store${v("store")})] ==> B: [@Timer${v("timer")}@]`,
    `B: [>Msg${v("msg")}>] --> A: Task${v("task")}`,
    `note A: ((End${v("end")})) = N${v("note")}`,
    `mark A: [[Sub${v("sub")}]]`,
    `link A: [[Sub${v("sub")}]] = ${target}`,
    `legend --> = Leg${v("legend")}`,
    "",
  ].join("\n");
}

/** The same with every text the payload */
const all = (p) => Object.fromEntries(KEYS.map((key) => [key, p]));

/** True when the source is drawn */
function draws(source) {
  try {
    render(source);
    return true;
  } catch {
    return false;
  }
}

/** A source of a smaller kind with a target in a link (for the targets) */
const withTarget = (target) => `swimlane\nA = Lane\nB = Other\nA: (Start) --> B: Task\nlink B: Task = ${target}\n`;
/** A source that is refused with the payload in its message: a link target that is no target */
const refusedWith = (p) => `swimlane\nA = Lane\nA: X --> A: Y\nlink A: X = javascript:${p.replace(/\s+/g, "_")}\n`;

// --- The outputs --------------------------------------------------------------

/** A Markdown document around a block, with the payload in the info string */
// (the info string of a fence made of backticks holds no backtick)
const around = (source, info) => ({
  prefix: "Intro\n\n",
  suffix: "\n\nOutro\n",
  document: `Intro\n\n\`\`\`swimlane ${info.replace(/`/g, "'")}\n${source.replace(/^swimlane\n/, "")}\`\`\`\n\nOutro\n`,
});

/** markdown-it as VS Code's Markdown preview sets it up (the same as test/vscode.test.js) */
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

/** What the tests' extensions registered: disposed after each test, with their worker threads */
const running = [];
let extensionApi;
let swim;

/** The part of the document before the source of the block that stayed (the error and the fence): cut at the fence */
function beforeFence(markup) {
  const lines = markup.split("\n");
  const at = lines.findIndex((line) => line.startsWith("```"));
  return (at < 0 ? lines : lines.slice(0, at)).join("\n");
}

/** A name prefix made of a payload as the command line makes one of a file name: only what a name may hold (DD-108) */
const prefixOf = (payload) => payload.replace(/[^A-Za-z0-9_-]+/g, "-");

/**
 * The outputs. Each takes the source and the payload (a harmless word for the
 * baseline) and returns the markup it makes, as `{ html, drawn }`: `drawn`
 * says that the texts of the diagram must be found in it. A call that throws
 * for a refused source gives nothing.
 */
const OUTPUTS = [
  { core: true, name: "render", run: (s) => [{ html: render(s), drawn: true }] },
  {
    name: "render (horizontal, interactive, screen, numbered, ja)",
    run: (s) => [{ html: render(s, { orientation: "horizontal", interactive: true, theme: "auto", mode: "screen", numbered: true, locale: "ja" }), drawn: true }],
  },
  { name: "render (options with the payload)", run: (s, p) => [{ html: render(s, { title: p, description: p, idPrefix: `id-${p}`, fontFamily: `${p}, sans-serif` }) }] },
  { core: true, name: "renderScrollable", run: (s) => [{ html: renderScrollable(s), drawn: true }] },
  {
    // The height is a CSS length and nothing else (DD-108; refused otherwise, below): the payload goes into the title
    name: "renderScrollable (horizontal, payload in the title)",
    run: (s, p) => [{ html: renderScrollable(s, { orientation: "horizontal", maxHeight: "60vh", title: p }), drawn: true }],
  },
  {
    core: true,
    name: "renderMarkdown",
    run: (s, p) => {
      const { prefix, suffix, document } = around(s, p);
      const out = renderMarkdown(document, { namePrefix: prefixOf(p) });
      assert.ok(out.startsWith(prefix) && out.endsWith(suffix), "the Markdown around the block stays as it was");
      return [{ html: beforeFence(out.slice(prefix.length, out.length - suffix.length)), drawn: true }];
    },
  },
  {
    name: "renderMarkdown, rendered again by markdown-it",
    run: (s, p) => [{ html: new MarkdownIt({ html: true }).render(renderMarkdown(around(s, p).document, { namePrefix: prefixOf(p) })), drawn: true, xml: false }],
  },
  {
    core: true,
    name: "markdown-it plugin",
    run: (s, p) => {
      const md = new MarkdownIt({ html: true }).use(markdownItSuiren, { namePrefix: prefixOf(p) });
      // The payload is in the info string and in a block of another language, which markdown-it escapes itself
      // (its own output keeps a character that XML forbids, so those are left out of that block)
      return [{ html: md.render(`${around(s, p).document}\n\`\`\`js\n${p.replace(/[^\t\n\u0020-\uD7FF\uE000-\uFFFD]/g, "")}\n\`\`\`\n`), drawn: true }];
    },
  },
  {
    name: "markdown-it plugin (block in a list item)",
    run: (s, p) => {
      const md = new MarkdownIt({ html: true }).use(markdownItSuiren, { idPrefix: p });
      const indented = around(s, p).document.split("\n").map((line) => (line === "" ? line : `  ${line}`)).join("\n");
      return [{ html: md.render(`- item\n\n${indented}`), drawn: true }];
    },
  },
  {
    name: "remark plugin",
    run: (s, p) => {
      const document = around(s, p).document;
      const tree = { type: "root", children: [{ type: "code", lang: "swimlane", meta: p, value: s.replace(/^swimlane\n/, ""), position: { start: { line: 3, column: 1 }, end: { line: 100, column: 4 } } }] };
      remarkSuiren({ namePrefix: prefixOf(p) })(tree, { value: document, message() {} });
      return [{ html: tree.children[0].value, drawn: true }];
    },
  },
  {
    core: true,
    name: "syncMarkdownImages: the SVG files",
    run: (s, p) => syncMarkdownImages(around(s, p).document, { namePrefix: prefixOf(p) }).images.map((image) => ({ html: image.svg, drawn: true })),
  },
  {
    core: true,
    name: "syncMarkdownImages: the document, rendered by markdown-it",
    run: (s, p) => {
      const first = syncMarkdownImages(around(s, p).document, { namePrefix: prefixOf(p), imageDir: `dir-${p}` });
      return [{ html: new MarkdownIt({ html: true }).render(first.markdown), xml: false }];
    },
  },
  {
    name: "syncMarkdownImages: a plain info string",
    run: (s, p) => {
      const options = { imageDir: p.replace(/\s+/g, "_") };
      const first = syncMarkdownImages(around(s, "named").document, options);
      // A second run changes nothing (a name with a space in its marker would not be read again, so it has none here)
      const second = syncMarkdownImages(first.markdown, options);
      const at = [...first.markdown].findIndex((c, k) => c !== second.markdown[k]);
      assert.ok(second.markdown === first.markdown, `the sync is stable: ${JSON.stringify(first.markdown.slice(at - 60, at + 60))} became ${JSON.stringify(second.markdown.slice(at - 60, at + 60))}`);
      return [{ html: new MarkdownIt({ html: true }).render(first.markdown), xml: false }];
    },
  },
  {
    core: true,
    name: "renderDiff",
    run: (s) => [{ html: renderDiff(s.replaceAll("Other", "Gone").replaceAll("Task", "Job"), s), drawn: true }],
  },
  {
    name: "renderDiff (horizontal, interactive)",
    run: (s) => [{ html: renderDiff(s.replaceAll("Other", "Gone").replaceAll("Task", "Job"), s, { orientation: "horizontal", interactive: true, theme: "dark" }), drawn: true }],
  },
  {
    name: "VS Code: the preview page",
    run: (s, p) => {
      // The page does not hold the diagram: its fields get the payload of the round and every payload together
      const page = (text) => ({ html: swim.previewPage({ cspSource: text, nonce: text, scriptUri: text, uri: text, lang: text, sync: { fromEditor: true, toEditor: true, mark: text } }), urls: false, xml: false });
      return [page(p), page(p === "ok" ? p : NORMAL.join(" "))];
    },
  },
  {
    name: "VS Code: the drawing of a preview",
    run: (s) => {
      const rendered = swim.renderDiagram(s);
      return "html" in rendered ? [{ html: rendered.html, drawn: true }] : [];
    },
  },
  {
    core: true,
    name: "VS Code: the page of changes",
    run: (s, p) => {
      const changes = swim.changesOf(s.replaceAll("Other", "Gone").replaceAll("Task", "Job"), s, { oldName: p, newName: p });
      if (!("svg" in changes)) return [];
      // The words of the changes and the names of the files are plain text in a `pre`
      assert.ok(typeof diffText(diffDiagrams(s.replaceAll("Other", "Gone"), s), { oldName: p, newName: p }) === "string");
      return [{ html: swim.changesPage({ svg: changes.svg, text: changes.text, background: changes.background, lang: "en" }), drawn: true, pre: [changes.text], xml: false }];
    },
  },
  {
    name: "VS Code: the Markdown preview",
    run: (s, p) => [{ html: extensionApi.extendMarkdownIt(previewEngine()).render(around(s, p).document), drawn: true }],
  },
];

/** What a harmless source makes in each output, kept: the baseline of the check */
const baselines = new Map();

/** The baseline of an output: the elements, attributes and comments that harmless sources make there */
function baselineOf(output) {
  let baseline = baselines.get(output.name);
  if (!baseline) {
    baseline = { elements: new Set(), attrs: new Set(), comments: new Set(), counts: [] };
    // A drawn diagram, a block that is refused with a message (also at its link), and one that fails at its lane
    for (const source of [build(), refusedWith("ok"), "swimlane\nA = L\nA: x --> Q: y\n"]) {
      let made;
      try {
        made = output.run(source, "ok");
      } catch (e) {
        if (e?.name !== "SwimlaneProcessingError") throw e;
        continue;
      }
      made.forEach(({ html }, k) => {
        const scanned = scan(html);
        assert.deepStrictEqual(scanned.problems, [], `${output.name}: a harmless source gives clean markup`);
        for (const name of scanned.elements.keys()) baseline.elements.add(name);
        for (const attr of scanned.attrs) baseline.attrs.add(attr);
        for (const comment of scanned.comments) baseline.comments.add(comment);
        if (source.includes("Third")) baseline.counts[k] = counts(scanned);
      });
    }
    baselines.set(output.name, baseline);
  }
  return baseline;
}

/** Counts how often each check was made, so that the test cannot pass by checking nothing */
const tally = { places: new Set(), payloads: new Set(), outputs: new Set(), pages: 0, refused: 0, links: 0 };

/**
 * Checks one output of one source against the baseline.
 *
 * @param {object} output
 * @param {string} source
 * @param {string} payload - What the outputs that take an option are given
 * @param {{ label: string, texts?: Record<string, string>, counted?: boolean, mustDraw?: boolean }} how
 */
function check(output, source, payload, how) {
  const where = `${output.name} / ${how.label}`;
  let made;
  try {
    made = output.run(source, payload);
  } catch (e) {
    if (e?.name !== "SwimlaneProcessingError" || how.mustDraw) throw e;
    tally.refused++;
    return;
  }
  const baseline = baselineOf(output);
  made.forEach(({ html, drawn, urls, pre, xml }, k) => {
    const scanned = scan(html, { xml });
    assert.deepStrictEqual(scanned.problems, [], `${where}: the markup is clean`);
    for (const name of scanned.elements.keys()) assert.ok(baseline.elements.has(name), `${where}: the element <${name}> is new`);
    for (const attr of scanned.attrs) assert.ok(baseline.attrs.has(attr), `${where}: the attribute ${attr} is new`);
    // What a comment holds is inert, but it must end where the harmless one does: the same number of them, and none ends in the way HTML also ends one
    for (const comment of scanned.comments) assert.ok(!/--!$|^>|^->/.test(comment), `${where}: a comment that ends in an odd way: ${JSON.stringify(comment.slice(0, 40))}`);
    if (how.counted) assert.strictEqual(counts(scanned), baseline.counts[k], `${where}: the elements that matter are as many as ever`);
    if (urls !== false) {
      for (const link of scanned.links) {
        const scheme = schemeOf(link.value);
        assert.ok(scheme === "" || ALLOWED_SCHEMES.has(scheme), `${where}: the ${link.name} of <${link.element}> has the scheme ${scheme}: ${JSON.stringify(link.value.slice(0, 50))}`);
        tally.links++;
      }
    }
    if (how.texts && drawn) {
      const seen = squeeze(scanned.text);
      // A long name is cut after some lines, so what is looked for is its beginning
      for (const [key, text] of Object.entries(how.texts)) assert.ok(seen.includes(written(text).slice(0, 80)), `${where}: the text of ${key} is drawn as written: ${JSON.stringify(text.slice(0, 60))}`);
    }
    for (const text of pre ?? []) assert.ok(squeeze(scanned.text).includes(squeeze(text)), `${where}: the changes are shown as written`);
    tally.pages++;
  });
  tally.outputs.add(output.name);
}

/** Runs the outputs on a source whose places hold `values` */
function round(label, values, outputs, exact = true) {
  const source = build(values);
  const texts = {};
  for (const [key, value] of Object.entries(values)) {
    tally.places.add(key);
    if (WORDS[key] && exact) texts[key] = `${WORDS[key]}${value}`;
  }
  for (const output of outputs) check(output, source, values.title ?? "ok", { label, texts, counted: exact, mustDraw: true });
}

const CORE = OUTPUTS.filter((output) => output.core);

before(async () => {
  prepareExtension();
  swim = await import("../vscode/swim.mjs");
  const fake = createFakeVscode();
  const extension = loadExtension(fake);
  const subscriptions = [];
  running.push(subscriptions);
  extensionApi = await extension.activate({ subscriptions, extensionUri: fake.vscode.Uri.file("/ext") });
});
after(() => {
  for (const subscriptions of running.splice(0)) for (const s of subscriptions) s.dispose?.();
});

describe("escaping in every output", () => {
  it("keeps the payloads in every text of a diagram out of the markup of every output", () => {
    // Rounds 1 and 2: each payload alone in a place, every output; the places are shifted from one round to the next,
    // so every payload is put in two kinds of place (a long name wraps and costs the layout, so the payloads are not joined)
    for (const shift of [0, KEYS.length]) {
      const alone = Object.fromEntries(KEYS.map((key, j) => [key, NORMAL[(j + shift) % NORMAL.length]]));
      for (const p of Object.values(alone)) tally.payloads.add(p);
      round(`one payload in each place from ${shift}`, alone, OUTPUTS);
    }
    assert.strictEqual(tally.payloads.size, NORMAL.length, "every payload was put into a place alone");
    // Round 3: every payload in every place at once, through the outputs that draw the diagram in the plainest way
    // (the SVG, the plugin of markdown-it, the drawing of a difference, the Markdown of the sync, whose alt text is the title), where a place has the text of another
    round("all payloads in every place", all(NORMAL.join(" ")), OUTPUTS.filter((o) => ["render", "markdown-it plugin", "renderDiff", "syncMarkdownImages: the document, rendered by markdown-it"].includes(o.name)));

    // Syntax: a text the language reads as syntax is refused in some places and goes in at others; each place
    // gets those it accepts (together, then through the core outputs), and the refusals carry the text
    const accepted = {};
    let refused = 0;
    for (const key of KEYS) {
      accepted[key] = SYNTAX.filter((text) => {
        try {
          parse(build({ [key]: text }));
          return true;
        } catch (e) {
          assert.strictEqual(e.name, "SwimlaneProcessingError");
          refused++;
          return false;
        }
      });
    }
    assert.ok(refused >= SYNTAX.length && refused < SYNTAX.length * KEYS.length, `some syntax is refused and some is not: ${refused}`);
    const syntax = Object.fromEntries(KEYS.map((key) => [key, accepted[key].join(" ") || "Ok"]));
    // Where the accepted ones together are refused, the first of them goes in
    if (!draws(build(syntax))) for (const key of KEYS) syntax[key] = accepted[key][0] ?? "Ok";
    // (what the language reads as syntax makes other steps and arrows, so the text and the count are not asked)
    round("the syntax that each place accepts", syntax, CORE, false);
    for (const p of NORMAL.concat(SYNTAX)) tally.payloads.add(p);

    // The refusals: the message of an error holds the text that was written, and the Markdown outputs show it
    for (const p of NORMAL.concat(SYNTAX)) {
      const source = refusedWith(p);
      assert.ok(!draws(source));
      for (const output of OUTPUTS.filter((o) => /^(renderMarkdown|markdown-it plugin$|remark)/.test(o.name))) check(output, source, p, { label: `a refusal with ${JSON.stringify(p)}` });
    }
    assert.ok(tally.places.size === KEYS.length, "every place was used");
    assert.ok(tally.outputs.size === OUTPUTS.length, `every output was used: ${tally.outputs.size} of ${OUTPUTS.length}`);
    assert.ok(tally.payloads.size >= 36, `payloads: ${tally.payloads.size}`);
  });

  it("lets no link target run script or leave the page, and keeps the good ones", () => {
    // The language refuses a scheme that is not allowed, whatever the letters; what it lets through as a
    // relative path is no scheme to a browser, which the check of each output (the cleaning a browser does, then
    // the scheme) sees in every link
    for (const target of BAD_TARGETS) {
      const source = withTarget(target);
      if (draws(source)) {
        assert.ok(["", ...ALLOWED_SCHEMES].includes(schemeOf(target)), `${JSON.stringify(target)} is accepted: it must be no scheme for a browser`);
      } else {
        for (const output of CORE) check(output, source, "ok", { label: `target ${JSON.stringify(target)}` });
      }
    }
    for (const target of ["javascript:alert(1)", "JaVaScRiPt:alert(1)", " javascript:alert(1)", "\u0001javascript:alert(1)", "data:text/html,x", "DATA:text/html;base64,AA==", "vbscript:x", "file:///etc/passwd", "ftp://x/y", "blob:x", "about:blank", "tel:+1"]) {
      assert.throws(() => render(withTarget(target)), /Unsupported link target/, JSON.stringify(target));
    }
    // The ones that must work, in one diagram: each on a step of its own
    const steps = GOOD_TARGETS.map((target, k) => ({ target, name: `Step${k}` }));
    const source = ["swimlane", "A = Lane", "B = Other", ...steps.map((step, k) => `${k % 2 ? "B" : "A"}: ${step.name} --> ${k % 2 ? "A" : "B"}: ${k + 1 < steps.length ? steps[k + 1].name : "Last"}`), ...steps.map((step, k) => `link ${k % 2 ? "B" : "A"}: ${step.name} = ${step.target}`), ""].join("\n");
    for (const output of CORE) check(output, source, "ok", { label: "the good targets", mustDraw: true });
    const links = scan(render(source)).links.filter((link) => link.element === "a").map((link) => link.value);
    assert.deepStrictEqual(links, GOOD_TARGETS, "the links work as written, once the entities are decoded");
    assert.deepStrictEqual(scan(renderScrollable(source)).links.filter((link) => link.element === "a").map((link) => link.value), GOOD_TARGETS);
    assert.ok(tally.links > 100, `many links were read: ${tally.links}`);
  });

  it("holds a link in content or in a drawing made by hand to the rule of the language", () => {
    const bare = parse("swimlane\nA = Lane\nA: X --> A: Y\n");
    const linked = (data, link) => ({ ...data, nodes: data.nodes.map((node, i) => (i === 0 ? { ...node, link } : node)) });
    const read = (target) => {
      try {
        return parse(withTarget(target)).nodes.find((n) => n.link !== undefined)?.link;
      } catch {
        return undefined;
      }
    };
    for (const target of [...BAD_TARGETS, ...GOOD_TARGETS]) {
      const [content, drawing] = [() => renderLayout(layout(linked(bare, target))), () => renderLayout(linked(layout(bare), target))].map((draw) => {
        try {
          return draw();
        } catch (e) {
          assert.match(e.message, /nodes\[0\]\.link' must be a relative path or an http\(s\) or mailto address/, JSON.stringify(target));
          return null;
        }
      });
      assert.strictEqual(content === null, drawing === null, JSON.stringify(target));
      // What the language reads as this very link is drawn from content too
      if (read(target) === target) assert.ok(content !== null, JSON.stringify(target));
      for (const drawn of [content, drawing].filter((svg) => svg !== null)) {
        for (const link of scan(drawn).links.filter((l) => l.element === "a")) assert.ok(["", ...ALLOWED_SCHEMES].includes(schemeOf(link.value)), `${JSON.stringify(target)} becomes a link`);
      }
    }
  });

  it("shows the error messages of broken blocks as text", () => {
    const main = readFileSync(new URL("../vscode/webview-main.js", import.meta.url), "utf8");
    // The banner of the VS Code preview takes the message as text, and only the drawing as markup
    assert.match(main, /banner\.textContent = message\.error \? message\.errorText : ""/);
    assert.deepStrictEqual([...main.matchAll(/(\w+)\.innerHTML = ([^;]+);/g)].map((m) => `${m[1]} = ${m[2]}`), ["diagram = message.html"]);
    assert.strictEqual(swim.errorText({ message: "<x-pwn>", line: 1, column: 2 }), "Line 1, column 2: <x-pwn>", "plain text, for textContent");
    // In Markdown the message is markup: a paragraph with a `strong` and its text, nothing else
    const html = renderMarkdown("```swimlane\nA = L\nlink A: X = javascript:<x-pwn>\n```\n");
    const scanned = scan(beforeFence(html));
    assert.deepStrictEqual([scanned.problems, [...scanned.elements.keys()].sort()], [[], ["p", "strong"]]);
    assert.ok(scanned.text.includes("<x-pwn>"));
  });

  // Found by this test: `syncMarkdownImages` writes the names it makes of the option `namePrefix` as they are into
  // `<!-- suiren:begin NAME -->` and into the alt text, so a prefix with `-->` ended the comment and what followed was
  // markup in a Markdown that allows HTML. The prefix may now hold only what a name may (DD-108): letters, digits,
  // `_` and `-`, as the command line makes it from the name of the file; anything else is refused.
  it("keeps a name prefix with an arrow out of the markers of the image sync", () => {
    const markdown = "```swimlane\nA = L\nA: X --> A: Y\n```\n";
    for (const namePrefix of ["a--><x-pwn>", "a--!><x-pwn>", "a b", ""]) {
      assert.throws(() => syncMarkdownImages(markdown, { namePrefix }), (e) => e instanceof RangeError && e.message.startsWith("Option 'namePrefix' must be"), namePrefix);
    }
    // What the command line makes of file names, a leading "-" of a letter it drops included
    for (const namePrefix of ["notes", "my-doc_2", "-ber", "a--"]) {
      const synced = syncMarkdownImages(markdown, { namePrefix }).markdown;
      assert.ok(synced.includes(`<!-- suiren:begin ${namePrefix}-1 -->`), namePrefix);
      const html = new MarkdownIt({ html: true }).render(synced);
      assert.ok(!scan(html, { xml: false }).elements.has("x-pwn"), `an element made of the prefix ${namePrefix}`);
    }
  });

  // The height of the scroll box went escaped into its `style` attribute, where a value could add rules of its own
  // to the box (`1px; position: fixed`). It is a CSS length now and nothing else: a number with a unit of 1 to 5
  // letters or `%`, "0", or "none" (DD-108, items 7 and 9)
  it("takes only a CSS length as the height of the scroll box", () => {
    const source = "A = L\nA: X --> A: Y";
    const refused = ["1px; position: fixed; inset: 0", "1px\"><x-pwn>", "calc(100vh - 1px)", "url(x)", "80 vh", ""];
    refused.push("1px'><x-pwn>", "1px/2", "1px)", "var(--h)", "min(80vh, 600px)", "auto", "300", "-5px", "12abcdef", "1px\n", "1px;");
    for (const maxHeight of refused) {
      assert.throws(() => renderScrollable(source, { maxHeight }), (e) => e instanceof RangeError && e.message.startsWith("Option 'maxHeight' must be"), maxHeight);
    }
    for (const maxHeight of ["80vh", "600px", "40em", "2.5rem", "100%", "none", "0", "80VH", "600pt", "10cm", "40ch", ".5in", "3Q", "1abcde"]) {
      assert.ok(renderScrollable(source, { maxHeight }).includes(`max-height: ${maxHeight}"`), maxHeight);
    }
  });

  // `encodeURI` keeps parentheses, so a folder with a `)` ended the target of the image link early (DD-108)
  it("links the images of a folder with parentheses, spaces, and angle brackets, and finds them again", () => {
    const markdown = "```swimlane\nA = L\nA: X --> A: Y\n```\n";
    for (const imageDir of ["my (old) dir", "a)b", "pics/(draft", "two  spaces/<x>", "docs/img"]) {
      const first = syncMarkdownImages(markdown, { imageDir });
      const html = new MarkdownIt({ html: true }).render(first.markdown);
      const src = /<img src="([^"]*)"/.exec(html)?.[1];
      assert.strictEqual(src === undefined ? undefined : decodeURI(src).replaceAll("%28", "(").replaceAll("%29", ")"), first.images[0].path, imageDir);
      assert.strictEqual(syncMarkdownImages(first.markdown, { imageDir }).markdown, first.markdown, `a second run with ${imageDir}`);
    }
    // An ordinary folder is linked as before
    assert.ok(syncMarkdownImages(markdown, { imageDir: "docs/img" }).markdown.includes("![diagram-1](docs/img/diagram-1.svg)"));
  });

  it("has a tokenizer that finds what it is there for", () => {
    // The check must be able to fail: these are what the escaping must keep out, and each is found
    const bad = (html) => {
      const scanned = scan(html);
      return scanned.problems.length > 0 || scanned.elements.has("x-pwn") || [...scanned.attrs].some((a) => /@(on|x-pwn)/.test(a));
    };
    for (const html of [
      "<p>a <x-pwn></p>",
      '<p title="a"x-pwn="1">x</p>',
      '<p title="a" onclick="x">x</p>',
      "<p>a &amp b</p>",
      "<p>a & b</p>",
      "<p>a < b</p>",
      "<!-- a ",
      "<p title='a>x</p>",
      "<style>a</style><x-pwn></style>",
      "<p>a<![CDATA[b]]></p>",
      "<p>a\u0001b</p>",
      "<p a=b>x</p>",
    ]) {
      assert.ok(bad(html), html);
    }
    // And what is fine is not found
    assert.deepStrictEqual(scan('<svg a="1"><title>x &lt;y&gt; &#39;z&#39; &quot;</title><!-- c --></svg>').problems, []);
    assert.strictEqual(scan("<p>&lt;x-pwn&gt;</p>").text, "<x-pwn>");
    assert.strictEqual(schemeOf(" \tJaVa\nScript:x"), "javascript");
    assert.strictEqual(schemeOf("a/b:c"), "");
    assert.strictEqual(schemeOf("#a:b"), "");
  });
});
