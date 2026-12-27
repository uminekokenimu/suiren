/**
 * The checks of option values (DD-108): every public function takes its
 * options under one rule. A value of the wrong kind, or outside its set or
 * its bounds, is a RangeError that names the option, the value, and what is
 * allowed; a name suiren does not know is ignored at the top level and an
 * error inside `limits`, `colors`, and `darkColors`.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  checkDiagram,
  suggestLaneSwap,
  checkFixes,
  locate,
  unitedDiagram,
  diffDiagrams,
  diffText,
  writeIds,
  findSwimlaneBlocks,
  layout,
  parse,
  render,
  renderDiff,
  renderLayout,
  renderMarkdown,
  renderScrollable,
  renderSwimlaneHtml,
  scrollableHtml,
  syncMarkdownImages,
} from "../dist/index.js";
import * as index from "../dist/index.js";
import { markdownItSuiren } from "../dist/markdown-it.js";
import { remarkSuiren } from "../dist/remark.js";
import { run } from "../dist/cli.js";
import { NUMBER_BOUNDS, boundsWords } from "../dist/options.js";

const SOURCE = "A = Customer\nS = Sales\nA: Order --> S: <Ok?> --yes--> S: Ship\nS: Ok? --no--> A: Order\n";
const PAGE = "# Doc\n\n```swimlane\nA = One\nA: (S) --> A: ((E))\n```\n";

/** Asserts that a call throws a RangeError whose message is exactly the one given */
const refuses = (call, message) => assert.throws(call, (e) => e instanceof RangeError && e.message === message, message);

/** A markdown-it stand-in: enough for the plugin to install its rule and draw one block */
const fakeMarkdownIt = () => ({ renderer: { rules: {} } });
const fence = (md) => md.renderer.rules.fence([{ info: "swimlane", content: "A = One\nA: X\n", map: null }], 0, {}, {}, {});

describe("one rule for every option (DD-108)", () => {
  it("refuses the values that were taken without a word, naming the option, the value, and what is allowed", () => {
    const cases = [
      [{ theme: "drak" }, `Option 'theme' must be "light", "dark", or "auto", got "drak"`],
      [{ theme: "Dark" }, `Option 'theme' must be "light", "dark", or "auto", got "Dark"`],
      [{ laneOrder: "Auto" }, `Option 'laneOrder' must be "source" or "auto", got "Auto"`],
      [{ part: "heder" }, `Option 'part' must be "all", "header", "body", or "title", got "heder"`],
      [{ uniform: "no" }, "Option 'uniform' must be true or false, got \"no\""],
      [{ staircase: "false" }, "Option 'staircase' must be true or false, got \"false\""],
      [{ evenRows: 1 }, "Option 'evenRows' must be true or false, got 1"],
      [{ interactive: "yes" }, "Option 'interactive' must be true or false, got \"yes\""],
      [{ limits: { steps: -1 } }, "Option 'limits' takes lanes, nodes, edges, work, got \"steps\""],
      [{ limits: { nodes: 2.5 } }, "Option 'limits.nodes' must be a whole number of 1 or more, got 2.5"],
      [{ limits: 5 }, "Option 'limits' must be an object of lanes, nodes, edges, work, got 5"],
      [{ colors: { text: 5 } }, "Option 'colors.text' must be a text that is not blank, got 5"],
      [{ darkColors: { txt: "red" } }, `Option 'darkColors' takes laneFill, laneAltFill, headerFill, headerText, separator, nodeFill, decisionFill, terminalFill, terminalText, nodeStroke, edgeStroke, text, labelFill, link, shadow, spanTie, got "txt"`],
      [{ fontFamily: " " }, `Option 'fontFamily' must be a text that is not blank, got " "`],
      [{ title: 7 }, "Option 'title' must be a text, got 7"],
      [{ idPrefix: ["a"] }, "Option 'idPrefix' must be a text, got [\"a\"]"],
      [{ locale: "fr" }, `Option 'locale' must be "en" or "ja", got "fr"`],
      [{ mode: "poster" }, `Option 'mode' must be "document", "screen", or "overview", got "poster"`],
      [{ fontSize: "big" }, `Option 'fontSize' must be ${boundsWords(NUMBER_BOUNDS.fontSize)}, got "big"`],
    ];
    for (const [options, message] of cases) {
      refuses(() => render(SOURCE, options), message);
      refuses(() => renderScrollable(SOURCE, options), message);
    }
    // null and a number are no options (below); a value of another kind is refused
    refuses(() => render(SOURCE, "5"), "Option 'options' must be an object, got \"5\"");
  });

  it("checks every option before any work: the layout's alone, the drawing's alone", () => {
    const parsed = parse(SOURCE);
    refuses(() => layout(parsed, { packedGroups: "grid" }), `Option 'packedGroups' must be "stack" or "side", got "grid"`);
    refuses(() => layout(parsed, { defaultMode: 3 }), `Option 'defaultMode' must be "document", "screen", or "overview", got 3`);
    const laid = layout(parsed);
    refuses(() => renderLayout(laid, { description: {} }), "Option 'description' must be a text, got {}");
    refuses(() => scrollableHtml(laid, { maxHeight: "" }), `Option 'maxHeight' must be a number with a CSS unit such as "80vh", "600px", "40em", or "100%", or "0", or "none", got ""`);
    // A bad drawing option is found before the source is read
    refuses(() => render("not a diagram", { theme: "drak" }), `Option 'theme' must be "light", "dark", or "auto", got "drak"`);
  });

  it("holds in Markdown, also in a document without a diagram, and in both plugins", () => {
    const message = `Option 'theme' must be "light", "dark", or "auto", got "drak"`;
    for (const markdown of [PAGE, "# No diagram\n"]) {
      refuses(() => renderMarkdown(markdown, { theme: "drak" }), message);
      refuses(() => syncMarkdownImages(markdown, { theme: "drak" }), message);
    }
    refuses(() => renderSwimlaneHtml("A = One\nA: X", { theme: "drak" }), message);
    refuses(() => renderMarkdown(PAGE, { lineAnchors: "yes" }), "Option 'lineAnchors' must be true or false, got \"yes\"");
    refuses(() => renderMarkdown(PAGE, { namePrefix: 1 }), `Option 'namePrefix' must be one or more of letters, digits, "_", and "-", as in a block's name, got 1`);
    refuses(() => syncMarkdownImages(PAGE, { namePrefix: "" }), `Option 'namePrefix' must be one or more of letters, digits, "_", and "-", as in a block's name, got ""`);
    refuses(() => syncMarkdownImages(PAGE, { imageDir: false }), "Option 'imageDir' must be a text, got false");
    refuses(() => renderSwimlaneHtml("A = One\nA: X", { startLine: 0 }), "Option 'startLine' must be a whole number of 1 or more, got 0");
    refuses(() => remarkSuiren({ theme: "drak" }), message);
    refuses(() => remarkSuiren({ onError: "log" }), `Option 'onError' must be a function, got "log"`);
    refuses(() => markdownItSuiren(fakeMarkdownIt(), { theme: "drak" }), message);
    // Settings read for every block are checked for every block
    const md = fakeMarkdownIt();
    markdownItSuiren(md, () => ({ theme: "drak" }));
    refuses(() => fence(md), message);
    const good = fakeMarkdownIt();
    markdownItSuiren(good, () => ({ theme: "dark" }));
    assert.match(fence(good), /suiren-theme-dark/);
  });

  it("holds for the difference", () => {
    const old = "A = One\nA: X\n";
    refuses(() => renderDiff(old, SOURCE, { staircase: "yes" }), "Option 'staircase' must be true or false, got \"yes\"");
    refuses(() => renderDiff(old, SOURCE, { theme: "drak" }), `Option 'theme' must be "light", "dark", or "auto", got "drak"`);
    const diff = diffDiagrams(old, SOURCE);
    refuses(() => diffText(diff, { locale: "fr" }), `Option 'locale' must be "en" or "ja", got "fr"`);
    refuses(() => diffText(diff, { oldName: 1 }), "Option 'oldName' must be a text, got 1");
    // The locales of the parses (DD-106, DD-109) follow the same rule
    const fr = `Option 'locale' must be "en" or "ja", got "fr"`;
    refuses(() => diffDiagrams(old, SOURCE, { locale: "fr" }), fr);
    refuses(() => unitedDiagram(old, SOURCE, { locale: "fr" }), fr);
    refuses(() => parse(SOURCE, { locale: "fr" }), fr);
    refuses(() => locate(SOURCE, { locale: "fr" }), fr);
    refuses(() => checkDiagram(SOURCE, { locale: "fr" }), fr);
    // The swap of two lanes (DD-132): a switch, or the options of its trial drawings
    for (const call of [(o) => checkDiagram(SOURCE, o), (o) => checkFixes(SOURCE, { nodes: [] }, o)]) {
      for (const [value, words] of [["yes", '"yes"'], [1, "1"], [["a"], '["a"]']]) refuses(() => call({ laneSwap: value }), `Option 'laneSwap' must be true, false, or an object of layout options, got ${words}`);
      refuses(() => call({ laneSwap: { mode: "Screen" } }), `Option 'mode' must be "document", "screen", or "overview", got "Screen"`);
    }
    refuses(() => suggestLaneSwap(parse(SOURCE), { staircase: "yes" }), "Option 'staircase' must be true or false, got \"yes\"");
  });

  it("ignores a name it does not know at the top level, where one object carries other settings too", () => {
    const drawn = render(SOURCE);
    // A misspelt option, the plugins' own, and an editor's (VS Code passes pngScale and lineAnchors)
    assert.strictEqual(render(SOURCE, { direction: "horizontal", onError: "x", namePrefix: "x y", pngScale: 2, lineAnchors: true }), drawn);
    assert.strictEqual(renderMarkdown(PAGE, { imageDir: "x", anchorClass: "y" }), renderMarkdown(PAGE));
  });

  it("takes every value of every choice, and both answers of every switch", () => {
    const choices = {
      mode: ["document", "screen", "overview"],
      laneOrder: ["source", "auto"],
      textMetrics: ["proportional", "wide", "monospace"],
      packedGroups: ["stack", "side"],
      orientation: ["vertical", "horizontal"],
      theme: ["light", "dark", "auto"],
      locale: ["en", "ja"],
      part: ["all", "header", "body", "title"],
    };
    for (const [name, values] of Object.entries(choices)) for (const value of values) assert.ok(render(SOURCE, { [name]: value }).startsWith("<svg"), `${name}: ${value}`);
    for (const name of ["staircase", "evenRows", "uniform", "numbered", "interactive"]) for (const value of [true, false]) render(SOURCE, { [name]: value });
    assert.ok(render(SOURCE, { colors: { text: "#333", shadow: undefined }, limits: { lanes: 2, work: 1_000_000 } }).includes("#333"));
  });
});

describe("the dark colors, which are written into a style sheet (DD-108, DD-152)", () => {
  const COLORS = [
    "red", "RebeccaPurple", "#f00", "#ff000080", "rgb(0 0 0 / 50%)", "rgba(0, 0, 0, .5)", "hsl(210deg 40% 98%)", "oklch(0.7 0.1 200)", "color-mix(in srgb, red 40%, white)",
    "light-dark(white, black)", "var(--name)", "var(--name, #fff)", "url(#gradient)", "url(#gradient) red", "currentColor", "transparent", "none", "Canvas",
  ];
  const ENDS_A_VALUE = [
    "red } body { display: none", "red; fill: blue", "red}", "{red", "red</style><script>", "a > b", 'url("#gradient")', "url('#gradient')", "red\\3b ", "red /* the rest", "red\nblue", "red\r", "red\u0000", "red\u007f",
    "rgb(", "var(--a, rgb(0 0 0)", ")red(",
    "[", "red [a", "][", "var(--a, [)", "([)]", "{", "red {a",
  ];

  it("takes every form of a CSS color, under every theme", () => {
    for (const theme of ["light", "dark", "auto"]) {
      for (const color of COLORS) assert.doesNotThrow(() => render(SOURCE, { theme, colors: { nodeFill: color }, darkColors: { nodeFill: color } }), `${theme}: ${color}`);
    }
    for (const color of COLORS) assert.ok(render(SOURCE, { theme: "auto", darkColors: { nodeFill: color } }).includes(` { fill: ${color}; `), color);
  });

  it("takes brackets that are closed", () => {
    for (const color of ["red [a]", "var(--a, [b])", "var(--a, ([1]))"]) assert.ok(render(SOURCE, { theme: "auto", darkColors: { nodeFill: color } }).includes(` { fill: ${color}; `), color);
  });

  it("refuses a value that could end the declaration, the rule, or the style sheet", () => {
    for (const theme of ["dark", "auto"]) {
      for (const color of ENDS_A_VALUE) {
        for (const call of [(o) => render(SOURCE, o), (o) => renderLayout(layout(parse(SOURCE)), o), (o) => renderScrollable(SOURCE, o), (o) => renderMarkdown(PAGE, o)]) {
          refuses(() => call({ theme, darkColors: { laneFill: color } }), `Option 'darkColors.laneFill' must be a CSS color without quotes, a backslash, ";", "{", "}", "<", ">", "/*", an unclosed "(" or "[", or a line break, got ${JSON.stringify(color)}`);
        }
      }
    }
  });
});

describe("the light colors, which are written into attributes alone (DD-152)", () => {
  // Every part that takes a color: a title, a group, phases, a note, a record, a link, a decision, both ends
  const EVERYTHING = `swimlane numbered
title T
A = One
B = Two
C = Three
group A, B = G
phase P
A: (Start) --> A: <OK?>
A: <OK?> --yes--> B: [= Join =]
phase Q
A: <OK?> --no--> C: [(Record)]
B: [= Join =] --> C: [(Record)] --> C: ((End))
note C: [(Record)] = kept
link C: ((End)) = https://example.com/`;
  const KEYS = Object.keys(index.DEFAULT_COLORS);
  const colors = Object.fromEntries(KEYS.map((key) => [key, `q"}{(${key}`]));

  it("never reach the style sheet, under any theme", () => {
    for (const theme of ["light", "dark", "auto"]) {
      for (const more of [{}, { interactive: true }, { orientation: "horizontal" }]) {
        const svg = render(EVERYTHING, { ...more, theme, colors });
        // (the theme "dark" draws with the dark colors alone)
        assert.strictEqual(svg.includes("q&quot;}{("), theme !== "dark", theme);
        for (const [sheet] of svg.matchAll(/<style>[\s\S]*?<\/style>/g)) assert.doesNotMatch(sheet, /q(&quot;|")\}/, `${theme}: a style sheet`);
        const outside = svg.replace(/ [\w:-]+="[^"]*"/g, "");
        assert.doesNotMatch(outside, /q(&quot;|")\}/, `${theme}: outside an attribute`);
      }
    }
  });
});

describe("the bounds of the numeric options (DD-108)", () => {
  it("draws at every bound and refuses a value just outside it", () => {
    for (const [name, bounds] of Object.entries(NUMBER_BOUNDS)) {
      const words = boundsWords(bounds);
      if (bounds.min !== undefined) {
        render(SOURCE, { [name]: bounds.min });
        refuses(() => render(SOURCE, { [name]: bounds.min - 0.01 }), `Option '${name}' must be ${words}, got ${bounds.min - 0.01}`);
      }
      if (bounds.above !== undefined) refuses(() => render(SOURCE, { [name]: bounds.above }), `Option '${name}' must be ${words}, got ${bounds.above}`);
      if (bounds.max !== undefined) {
        render(SOURCE, { [name]: bounds.max });
        refuses(() => render(SOURCE, { [name]: bounds.max + 0.01 }), `Option '${name}' must be ${words}, got ${bounds.max + 0.01}`);
      }
      for (const wrong of [Number.NaN, Infinity, "14", false]) assert.throws(() => render(SOURCE, { [name]: wrong }), RangeError, `${name}: ${wrong}`);
    }
  });

  it("refuses the sizes that crashed or took seconds, at once", () => {
    for (const name of ["fontSize", "lanePadding", "rowHeight", "textWidthScale"]) {
      for (const value of [1e6, 1e9]) {
        assert.throws(() => render(SOURCE, { [name]: value }), (e) => e instanceof RangeError && e.message.startsWith(`Option '${name}' must be a number`), `${name}: ${value}`);
      }
    }
  });

  it("gives a corridor more tracks than a call takes arguments without overflowing the stack", () => {
    // A tall note in even rows makes the corridors of the other rows as tall;
    // a small stack lets a diagram of 2000 words show what 20,000 do with the usual one
    const dist = fileURLToPath(new URL("../dist/index.js", import.meta.url));
    const script = `
      const { render } = await import(${JSON.stringify(dist)});
      const words = Array.from({ length: 2000 }, (_, i) => "w" + i).join(" ");
      const source = "A = L\\nB = M\\nA: X --> B: Y --> A: Z --> B: W\\nnote A: X = " + words;
      console.log(render(source, { evenRows: true, wrapWidth: 1, fontSize: 72 }).length > 0);`;
    const out = execFileSync(process.execPath, ["--stack-size=150", "--input-type=module", "-e", script], { encoding: "utf8" });
    assert.strictEqual(out.trim(), "true");
  });

  it("gives the command line its own message and exit code for a value outside the bounds", () => {
    for (const [flag, value, words] of [
      ["--font-size", "1e6", boundsWords(NUMBER_BOUNDS.fontSize)],
      ["--font-size", "5", boundsWords(NUMBER_BOUNDS.fontSize)],
      ["--text-width-scale", "1e6", boundsWords(NUMBER_BOUNDS.textWidthScale)],
      ["--wrap-width", "-1", boundsWords(NUMBER_BOUNDS.wrapWidth)],
      ["--max-width", "x", boundsWords(NUMBER_BOUNDS.maxWidth)],
    ]) {
      const err = [];
      const status = run([`${flag}=${value}`, "a.swim"], { out: () => {}, err: (line) => err.push(line), write: () => {} }, "0.0.0");
      assert.strictEqual(status, 2, `${flag} ${value}`);
      assert.strictEqual(err.join("\n").split("\n")[0], `${flag} must be ${words}`);
    }
  });
});

describe("null and undefined mean an option not given (DD-108)", () => {
  const source = "A = One\nB = Two\nA: Ask --> B: <Ok?> --yes--> A: Done\nB: Ok? --no--> A: Ask\n";
  const old = "A = One\nA: Ask\n";
  const page = "# Doc\n\n```swimlane\nA = One\nA: (S) --> A: ((E))\n```\n";
  const parsed = parse(source);
  /** Its second and third lanes change places with fewer crossings (DD-132) */
  const crossed = parse("C = C\nW = W\nS = S\nC: O --> S: K --> W: P --> W: Q --> W: R --> C: E\nS: K --> C: Y --> S: B");
  const finding = checkDiagram("A = One\nA: X\nA: Y")[0];
  const LAYOUT = ["fontSize", "lanePadding", "rowHeight", "staircase", "mode", "defaultMode", "evenRows", "laneOrder", "textMetrics", "textWidthScale", "fontFamily", "wrapWidth", "uniform", "maxWidth", "packedGroups", "orientation", "limits", "numbered"];
  const DRAWING = ["fontFamily", "title", "locale", "description", "idPrefix", "theme", "colors", "darkColors", "interactive", "part"];
  const PAGE = [...LAYOUT, ...DRAWING, "maxHeight", "namePrefix", "lineAnchors", "imageDir", "onError", "name", "startLine", "anchorClass"];
  /** Every public function that takes options, as a call of its options, with the names it takes */
  const FUNCTIONS = {
    render: [(o) => render(source, o), [...LAYOUT, ...DRAWING]],
    layout: [(o) => layout(parsed, o), LAYOUT],
    renderLayout: [(o) => renderLayout(layout(parsed), o), DRAWING],
    renderScrollable: [(o) => renderScrollable(source, o), [...LAYOUT, ...DRAWING, "maxHeight"]],
    scrollableHtml: [(o) => scrollableHtml(layout(parsed), o), [...DRAWING, "maxHeight"]],
    renderMarkdown: [(o) => renderMarkdown(page, o), PAGE],
    renderSwimlaneHtml: [(o) => renderSwimlaneHtml("A = One\nA: X", o), PAGE],
    syncMarkdownImages: [(o) => syncMarkdownImages(page, o), PAGE],
    markdownItSuiren: [(o) => {
      const md = fakeMarkdownIt();
      markdownItSuiren(md, o);
      return md.renderer.rules.fence([{ info: "swimlane", content: "A = One\nA: X\n", map: null }], 0, {}, {}, {});
    }, PAGE],
    "markdownItSuiren (settings as a function)": [(o) => {
      const md = fakeMarkdownIt();
      markdownItSuiren(md, () => o);
      return md.renderer.rules.fence([{ info: "swimlane", content: "A = One\nA: X\n", map: null }], 0, {}, {}, {});
    }, PAGE],
    remarkSuiren: [(o) => {
      const tree = { type: "root", children: [{ type: "code", lang: "swimlane", value: "A = One\nA: X" }] };
      remarkSuiren(o)(tree);
      return tree;
    }, PAGE],
    renderDiff: [(o) => renderDiff(old, source, o), [...LAYOUT, ...DRAWING]],
    diffDiagrams: [(o) => diffDiagrams(old, source, o), ["locale"]],
    unitedDiagram: [(o) => unitedDiagram(old, source, o), ["locale"]],
    diffText: [(o) => diffText(diffDiagrams(old, source), o), ["locale", "oldName", "newName"]],
    writeIds: [(o) => writeIds(source, "short", o), ["locale"]],
    parse: [(o) => parse(source, o), ["locale"]],
    locate: [(o) => locate(source, o), ["locale"]],
    checkDiagram: [(o) => checkDiagram("A = One\nA: X\nA: Y", o), ["locale", "laneSwap"]],
    checkFixes: [(o) => checkFixes("A = One\nA: X\nA: Y", finding, o), ["locale", "laneSwap"]],
    suggestLaneSwap: [(o) => suggestLaneSwap(crossed, o), LAYOUT],
    findSwimlaneBlocks: [(o) => findSwimlaneBlocks(page, o), ["locale"]],
  };
  /**
   * The exports that take no options, each with why: every other function
   * that the package exports must be in FUNCTIONS, so that a new one is
   * held to the rule of the options argument too
   */
  const WITHOUT_OPTIONS = {
    SwimlaneProcessingError: "a class of errors",
    suggestLaneOrder: "takes a parsed diagram alone",
    lineAnchors: "takes places and a layout",
    applyEdits: "takes a source and edits",
  };
  /** What a call gives, as text to compare; an error by its kind and message */
  const outcome = (call, options) => {
    try {
      return JSON.stringify(call(options), (_, v) => (v instanceof Map ? [...v] : v instanceof Set ? [...v] : v));
    } catch (e) {
      return `${e.name}: ${e.message}`;
    }
  };

  it("takes null and undefined as the options object, as no options", () => {
    assert.ok(finding, "the source for the fixes has a finding");
    for (const [name, [call]] of Object.entries(FUNCTIONS)) {
      const none = outcome(call, {});
      assert.ok(!/^\w*Error/.test(none), `${name} works without options: ${none.slice(0, 120)}`);
      for (const options of [null, undefined]) assert.strictEqual(outcome(call, options), none, `${name}(${options})`);
    }
  });

  it("holds every function that the package exports to the rule of the options argument", () => {
    const exported = Object.entries(index).filter(([, value]) => typeof value === "function").map(([name]) => name);
    for (const name of exported) {
      assert.ok(name in FUNCTIONS || name in WITHOUT_OPTIONS, `${name} is in the table of FUNCTIONS, or among those without options`);
    }
    for (const name of Object.keys(WITHOUT_OPTIONS)) assert.ok(exported.includes(name), `${name} is still exported`);
  });

  it("takes a number as the options argument as no options, and refuses any other value that is no object (DD-108, item 8)", () => {
    const none = (call) => outcome(call, {});
    for (const [name, [call]] of Object.entries(FUNCTIONS)) {
      // The index that Array.prototype.map passes
      for (const position of [0, 3]) assert.strictEqual(outcome(call, position), none(call), `${name}(${position})`);
      const refused = [["x", '"x"'], [true, "true"], [1n, "1n"], [Symbol("s"), "Symbol(s)"], [["a"], '["a"]']];
      // The markdown-it plugin takes its settings as a function too: one that gives a function is refused
      refused.push(name === "markdownItSuiren" ? [() => () => ({}), "a function"] : [() => ({}), "a function"]);
      for (const [value, words] of refused) {
        const given = name === "markdownItSuiren" && typeof value === "function" ? value() : value;
        assert.strictEqual(outcome(call, name === "markdownItSuiren" && typeof value === "function" ? () => given : given), `RangeError: Option 'options' must be an object, got ${words}`, `${name}(${words})`);
      }
    }
  });

  it("works as the callback of map, for every function that takes a source, a document, or a result first", () => {
    const sources = [source, old];
    const pages = [page, page];
    const each = (list, f, one) => assert.deepStrictEqual(JSON.stringify(list.map(f)), JSON.stringify(list.map((x) => one(x))), f.name);
    for (const f of [parse, locate, render, renderScrollable, checkDiagram]) each(sources, f, f);
    for (const f of [findSwimlaneBlocks, renderMarkdown, syncMarkdownImages]) each(pages, f, f);
    each(["A = One\nA: X"], renderSwimlaneHtml, renderSwimlaneHtml);
    each([parsed], layout, layout);
    each([crossed], suggestLaneSwap, suggestLaneSwap);
    each([layout(parsed)], renderLayout, renderLayout);
    each([layout(parsed)], scrollableHtml, scrollableHtml);
  });

  it("takes null and undefined as the value of every option, as that option not given", () => {
    for (const [name, [call, options]] of Object.entries(FUNCTIONS)) {
      const none = outcome(call, {});
      for (const option of options) {
        for (const value of [null, undefined]) assert.strictEqual(outcome(call, { [option]: value }), none, `${name}({ ${option}: ${value} })`);
      }
    }
    // Inside suiren's own objects as well
    assert.strictEqual(render(source, { limits: { nodes: null, work: undefined }, colors: { text: null }, darkColors: { text: undefined } }), render(source));
  });

  it("reads an option inherited, from a getter, from a frozen object, or not enumerable, as a plain one (DD-108)", () => {
    const SAMPLES = {
      fontSize: 18, lanePadding: 60, rowHeight: 120, staircase: true, mode: "screen", defaultMode: "screen", evenRows: true,
      laneOrder: "auto", textMetrics: "monospace", textWidthScale: 1.2, fontFamily: "Verdana", wrapWidth: 100, uniform: true,
      maxWidth: 300, packedGroups: "side", orientation: "horizontal", limits: { lanes: 1 }, numbered: true, title: "T",
      locale: "ja", description: "D", idPrefix: "p", theme: "dark", colors: { text: "#123456" }, darkColors: { text: "#654321" },
      interactive: true, part: "header", maxHeight: "50vh", namePrefix: "np", lineAnchors: true, onError: () => {},
      imageDir: "img", name: "nm", startLine: 3, anchorClass: "ac", oldName: "o", newName: "n", laneSwap: true,
      bold: true, monospace: true, wide: true, scale: 1.5,
    };
    /** The same option, given in the ways an options object can hold it */
    const ways = (key, value) => {
      const Getter = class {};
      Object.defineProperty(Getter.prototype, key, { get: () => value });
      return {
        inherited: Object.create({ [key]: value }),
        getter: new Getter(),
        frozen: Object.freeze({ [key]: value }),
        "not enumerable": Object.defineProperty({}, key, { value, enumerable: false }),
      };
    };
    let differs = 0;
    for (const [name, [call, options]] of Object.entries(FUNCTIONS)) {
      for (const option of options) {
        assert.ok(option in SAMPLES, `a sample value of ${option}`);
        const plain = outcome(call, { [option]: SAMPLES[option] });
        if (plain !== outcome(call, {})) differs++;
        for (const [way, given] of Object.entries(ways(option, SAMPLES[option]))) assert.strictEqual(outcome(call, given), plain, `${name}: ${option} ${way}`);
      }
    }
    // The samples matter: most of them change what a call gives
    assert.ok(differs > 150, `${differs} options changed their call`);
    // Inside suiren's own objects too, where a misspelt name is still refused
    const plain = render(source, { colors: { text: "#123456" }, limits: { work: 1_000_000 } });
    assert.strictEqual(render(source, { colors: Object.create({ text: "#123456" }), limits: ways("work", 1_000_000).getter }), plain);
    assert.throws(() => render(source, { limits: Object.assign(Object.create({ work: 1_000_000 }), { steps: 1 }) }), /Option 'limits' takes/);
  });

  it("keeps the defaults of a mode and of Markdown where an option is null", () => {
    assert.strictEqual(render(source, { mode: "screen", staircase: null, evenRows: null }), render(source, { mode: "screen" }));
    assert.strictEqual(renderMarkdown(page, { theme: null }), renderMarkdown(page));
  });
});

