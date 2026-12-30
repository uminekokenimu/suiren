/**
 * Text that nobody has checked (DD-073): the parser and the check read a
 * line in time that grows with its length, not with its square; a layout
 * can be given limits; and a diagram follows a reader who has forced colors
 * or reduced motion on.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { readFileSync } from "node:fs";
import { applyEdits, checkDiagram, renderDiff, checkFixes, findSwimlaneBlocks, locate, parse, render, renderMarkdown, renderScrollable, renderSwimlaneHtml, syncMarkdownImages, SwimlaneProcessingError } from "../dist/index.js";
import { layout, layoutWithEffort } from "../dist/layout.js";
import { arrowsIn, laneLike, linkParts, noteParts } from "../dist/statements.js";
import { richDiagram, rng } from "./generators.js";
import { segments } from "./invariants.js";
import { FAST, lineEndCase } from "./tiers.js";

/** A random text of pieces */
const mix = (random, pieces, length) => Array.from({ length }, () => pieces[Math.floor(random() * pieces.length)]).join("");

describe("long lines are read in time that grows with their length (DD-073)", () => {
  /**
   * Lines that took the square of their length: at this size, between ten
   * seconds and ten minutes each. They now take a few milliseconds; the
   * bound leaves a slow machine a thousand times that.
   */
  const SIZE = 300_000;
  const BOUND_MS = 4000;
  const head = "A = One\n";
  const lines = {
    "arrows that begin and never end": () => `A: x ${"--a ".repeat(SIZE / 4)}`,
    "dotted and thick ones": () => `A: x ${"..a ==b ".repeat(SIZE / 8)}`,
    "the same before one arrow of another kind": () => `A: x ${"==a ".repeat(SIZE / 4)} --> A: y`,
    "full-width arrows that begin and never end": () => `A: x ${"ーーa ＝＝b 。。c ".repeat(SIZE / 12)}`,
    "a link line with a long run of spaces": () => `link A: x${" ".repeat(SIZE)}y`,
    "a note line with a long run of spaces before its equals sign": () => `note A: x${" ".repeat(SIZE)}= y`,
    "a note line with a long run of equals signs and spaces": () => `note A: x${"= ".repeat(SIZE / 2)}`,
    "a note line with a long run of equals signs": () => `note A: x ${"=".repeat(SIZE)}`,
    "a note line without an equals sign": () => `note A: x${" ".repeat(SIZE)}y`,
    "a note line with arrows that begin and never end": () => `note A: x ${"--a ".repeat(SIZE / 4)}= y`,
    "a note or mark line whose word is followed by a long run of spaces": () => `note${" ".repeat(SIZE)}= x\nmark${" ".repeat(SIZE)}: y`,
    "a mark line with a long run of spaces": () => `mark A: x${" ".repeat(SIZE)}y`,
    "a title line with a long run of spaces": () => `title${" ".repeat(SIZE)}x${" ".repeat(SIZE)}`,
    "a title line whose word is followed by a long run of spaces and an equals sign": () => `title${" ".repeat(SIZE)}= x`,
    "a long title line, and a second one": () => `title ${"ーー＞ x # ".repeat(SIZE / 10)}\ntitle ${"y ".repeat(SIZE / 2)}`,
    "an unknown line with a long run of spaces": () => `x${" ".repeat(SIZE)}y`,
    "a legend with a long arrow": () => `A: x\nlegend ${"--a".repeat(SIZE / 3)} = Flow`,
    "the end of a list": () => `A: x --> {\n  y\n} ${"--a ".repeat(SIZE / 4)}`,
  };

  for (const [name, line] of Object.entries(lines)) {
    it(name, () => {
      const source = head + line();
      const start = performance.now();
      try {
        parse(source);
      } catch (e) {
        // Most of these are no diagrams; what counts is that the answer comes
        assert.ok(e instanceof SwimlaneProcessingError);
      }
      assert.ok(performance.now() - start < BOUND_MS, `${name}: ${Math.round(performance.now() - start)} ms for ${source.length} characters`);
    });
  }

  it("the check: a long name in katakana", () => {
    const source = `${head}A: (S) --> A: ${"サーバ".repeat(SIZE / 3)} --> A: ((E))`;
    const start = performance.now();
    assert.deepStrictEqual(checkDiagram(source), []);
    assert.ok(performance.now() - start < BOUND_MS, `${Math.round(performance.now() - start)} ms`);
  });

  /**
   * Names on which a pattern of the check took the square of their length:
   * the one for a comma at the end of a name began at every space, the one
   * for an arrow of another notation at every dash. At this size each took
   * from half a minute up; the findings are those of the short name.
   */
  const names = {
    "the check: a name with a long run of spaces": (n) => `x${" ".repeat(n)}y`,
    "the check: the same in full width": (n) => `x${"\u3000".repeat(n)}y`,
    "the check: a long run of spaces before a comma that ends the name": (n) => `x${" ".repeat(n)}y${" ".repeat(n)},`,
    "the check: a long run of long vowel marks": (n) => `x ${"ー".repeat(n)}`,
    "the check: a long run of dashes and equals signs": (n) => `x ${"-=".repeat(n / 2)} y`,
  };

  for (const [name, text] of Object.entries(names)) {
    it(name, () => {
      const start = performance.now();
      const found = checkDiagram(`${head}A: ${text(SIZE / 2)}`);
      assert.ok(performance.now() - start < BOUND_MS, `${Math.round(performance.now() - start)} ms`);
      assert.deepStrictEqual(found.map((f) => f.kind), checkDiagram(`${head}A: ${text(4)}`).map((f) => f.kind));
    });
  }
});

describe("the faster scans read what the patterns read (DD-073)", () => {
  /** The patterns as they define the syntax; the parser searches with them, but no longer from every beginning */
  const ARROW = /(<)?(?:(-->)|(---)|(\.\.>)|(==>)|--(?![->])(.+?)(-->|---)|\.\.(?![.>])(.+?)\.\.>|==(?![=>])(.+?)==>)/g;
  const arrowsOf = (text) =>
    [...text.matchAll(ARROW)].map((m) => ({ start: m.index, end: m.index + m[0].length, label: (m[6] ?? m[8] ?? m[9])?.trim() || null }));

  it("arrows, for random lines of dashes, dots, and equals signs", () => {
    const random = rng(73);
    let arrows = 0;
    for (let i = 0; i < 4000; i++) {
      const line = mix(random, ["-", "-", "--", ".", "..", "=", "==", ">", "<", "a", " ", "b:", "-->", "..>", "==>", "---"], 1 + Math.floor(random() * 24));
      const found = arrowsIn(line);
      assert.deepStrictEqual(found, arrowsOf(line), JSON.stringify(line));
      arrows += found.length;
    }
    assert.ok(arrows > 3000, `${arrows} arrows`);
  });

  it("arrows typed in full width, for random lines", () => {
    const WIDE = [
      /(?<![^\s])([<＜]?ーー)(?![-ー－>＞])(.+?)(ーー[>＞]|ーーー(?![-ー－>＞]))/g,
      /(?<![^\s])([<＜]?－－)(?![-ー－>＞])(.+?)(－－[>＞]|－－－(?![-ー－>＞]))/g,
      /(?<![^\s])([<＜]?--)(?![-ー－>＞])(.+?)((?:ーー|－－)[>＞])/g,
      /(?<![^\s])([<＜]?[=＝]{2})(?![=＝>＞])(.+?)([=＝]{2}[>＞])/g,
      /(?<![^\s])([<＜]?[.．。]{2})(?![.．。>＞])(.+?)([.．。]{2}[>＞])/g,
    ];
    const HALF = { "＝": "=", "．": ".", "。": ".", "＞": ">", "＜": "<", "ー": "-", "－": "-" };
    const narrow = (token) => (/^[\u0000-\u007f]*$/.test(token) ? token : Array.from(token, (c) => HALF[c] ?? c).join(""));
    /** A line with its full-width arrows read as half-width ones, pattern by pattern over the whole line */
    const read = (content) => {
      let line = content;
      for (const pattern of WIDE) line = line.replace(pattern, (_, opening, label, closing) => `${narrow(opening)}${label}${narrow(closing)}`);
      return line
        .replace(/[<＜]?(?:--|(?<![ぁ-ヿ])ーー|－－|[=＝]{2}|[.．。]{2})[>＞]/g, narrow)
        .replace(/(?<=\s)[-ー－]{3}(?=\s)/g, narrow);
    };
    const random = rng(74);
    let arrows = 0;
    for (let i = 0; i < 4000; i++) {
      const line = mix(random, ["ー", "ーー", "－－", "＝＝", "。。", "＞", ">", "＜", "-", "--", "は", "a", " ", " ", "ーー＞", "ーーー"], 1 + Math.floor(random() * 20));
      const found = arrowsIn(line);
      assert.deepStrictEqual(found, arrowsOf(read(line)), JSON.stringify(line));
      arrows += found.length;
    }
    assert.ok(arrows > 2000, `${arrows} arrows`);
  });

  it("link lines, for random lines", () => {
    const LINK = /^link\s+(.+?)\s*[=＝]\s*(\S+)$/;
    const random = rng(75);
    let links = 0;
    for (let i = 0; i < 6000; i++) {
      const line = `link ${mix(random, ["A:", " ", " ", "=", "＝", "x", "y=", "=z", "\t"], 1 + Math.floor(random() * 9))}`.trim();
      // The pattern can give a reference of spaces alone ("link  =x"), which names no step: no link line
      const m = LINK.exec(line);
      const link = m && m[1].trim() !== "" ? { ref: m[1], target: m[2] } : null;
      assert.deepStrictEqual(linkParts(line), link, JSON.stringify(line));
      if (link) links++;
    }
    assert.ok(links > 1500, `${links} link lines`);
    assert.strictEqual(linkParts("A: link = x"), null);
    assert.deepStrictEqual(linkParts("link S: a = b = https://example.com/?q=1"), { ref: "S: a = b", target: "https://example.com/?q=1" });
  });

  it("note lines, for random lines (DD-078)", () => {
    /** The text begins at the first equals sign between spaces, else at the first one */
    const between = /^(.*?)(?<=\s)[=＝](?=\s)(.*)$/s;
    const first = /^(.*?)[=＝](.*)$/s;
    const random = rng(78);
    let spaced = 0;
    for (let i = 0; i < 6000; i++) {
      const rest = mix(random, ["A:", " ", " ", "=", "＝", "x", "y=", "=z", "\t", "\u3000"], 1 + Math.floor(random() * 10));
      const m = between.exec(rest) ?? first.exec(rest);
      const expected = m ? { ref: m[1].trimEnd(), text: m[2].trim(), at: m[1].length } : null;
      assert.deepStrictEqual(noteParts(rest), expected, JSON.stringify(rest));
      if (between.test(rest)) spaced++;
    }
    assert.ok(spaced > 500, `${spaced} lines with an equals sign between spaces`);
  });

  it("lines that look like a lane with an alias that is none", () => {
    const LANE = /^([^=＝:：]+?)\s*[=＝]\s*(\S.*)$/;
    const random = rng(76);
    let lanes = 0;
    for (let i = 0; i < 6000; i++) {
      const line = mix(random, ["受付", " ", " ", "=", "＝", "x", ":", "：", "\t"], 1 + Math.floor(random() * 8)).trim();
      if (line === "") continue;
      const m = LANE.exec(line);
      assert.deepStrictEqual(laneLike(line), m ? { alias: m[1], name: m[2] } : null, JSON.stringify(line));
      if (m) lanes++;
    }
    assert.ok(lanes > 300, `${lanes} such lines`);
  });

  it("the long vowel mark that ends a katakana word, for random names", () => {
    // What the check took for one spelling before, and takes now: the same marks
    const before = (name) => name.replace(/([ァ-ヺー]{3,})ー(?![ァ-ヺー])/g, "$1");
    const now = (name) => name.replace(/(?<=[ァ-ヺー]{3})ー(?![ァ-ヺー])/g, "");
    const random = rng(77);
    for (let i = 0; i < 4000; i++) {
      const name = mix(random, ["サ", "ー", "ー", "バ", "キ", "a", " ", "漢"], 1 + Math.floor(random() * 12));
      assert.strictEqual(now(name), before(name), JSON.stringify(name));
    }
    // and the check itself still tells one name spelled two ways
    const two = "A = One\nA: (S) --> A: サーバー --> A: ((E))\nA: (S) --> A: サーバ --> A: ((E))";
    assert.deepStrictEqual(checkDiagram(two).map((f) => f.kind), ["variant-names"]);
  });

});

describe("a carriage return alone ends a line (DD-073)", () => {
  /** A source with the line ends of Unix, of Windows, and of the classic Mac OS */
  const ends = (source) => {
    const lines = source.split(/\r?\n/);
    return { lf: lines.join("\n"), crlf: lines.join("\r\n"), cr: lines.join("\r") };
  };

  it("reads a diagram the same with every kind of line end: what it holds and where everything is written", () => {
    // A few seeds; the heavy tier runs the others of the 60 (DD-110)
    for (const seed of FAST.lineEnds) lineEndCase(seed);
  });

  it("reads a text with line ends of several kinds, line by line", () => {
    const parsed = parse("A = Sales\rB = Stock\r\nA: Order --> B: Pick\n\rB: Pick --> A: Ship\r");
    assert.deepStrictEqual(parsed.lanes.map((l) => l.displayName), ["Sales", "Stock"]);
    assert.deepStrictEqual(parsed.nodes.map((n) => n.id), ["A:Order", "B:Pick", "A:Ship"]);
    assert.deepStrictEqual(locate("A = Sales\rB = Stock\r\nA: Order --> B: Pick\n\rB: Pick --> A: Ship\r").mentions.map((m) => m.line), [3, 3, 5, 5]);
  });

  it("tells the line of an error and of a finding, and fixes it in place", () => {
    assert.throws(() => parse("A = One\rA: x --> Q: y\r"), (e) => e instanceof SwimlaneProcessingError && e.line === 2 && /Undefined lane alias 'Q'/.test(e.message));
    const source = "A = One\rB = Unused\rA: (S) --> A: ((E))\r";
    const [finding] = checkDiagram(source);
    assert.deepStrictEqual([finding.kind, finding.line], ["empty-lane", 2]);
    const [fix] = checkFixes(source, finding);
    assert.strictEqual(applyEdits(source, fix.edits), "A = One\rA: (S) --> A: ((E))\r");
  });

  it("finds the diagrams of a Markdown document, and keeps its line ends", () => {
    const { lf, crlf, cr } = ends("# Doc\n\n```swimlane flow\n# Title\nA = One\nA: (S) --> A: ((E))\n```\n\nText\n");
    const blocks = findSwimlaneBlocks(lf);
    assert.deepStrictEqual(blocks.map((b) => [b.name, b.startLine, b.endLine]), [["flow", 3, 7]]);
    assert.deepStrictEqual(findSwimlaneBlocks(cr), blocks);
    assert.deepStrictEqual(findSwimlaneBlocks(crlf), blocks);
    assert.strictEqual(renderMarkdown(cr), renderMarkdown(lf));
    const synced = { lf: syncMarkdownImages(lf), crlf: syncMarkdownImages(crlf), cr: syncMarkdownImages(cr) };
    assert.match(synced.lf.markdown, /```\n\n<!-- suiren:begin flow -->\n!\[Title\]\(diagrams\/flow\.svg\)\n/);
    assert.strictEqual(synced.cr.markdown, synced.lf.markdown.replaceAll("\n", "\r"));
    assert.strictEqual(synced.crlf.markdown, synced.lf.markdown.replaceAll("\n", "\r\n"));
    assert.strictEqual(synced.cr.images[0].svg, synced.lf.images[0].svg);
    // Line ends of several kinds become line feeds, or the Windows kind where there is one
    assert.strictEqual(syncMarkdownImages(lf.replace("# Title\n", "# Title\r")).markdown, synced.lf.markdown);
    assert.strictEqual(syncMarkdownImages(crlf.replace("# Title\r\n", "# Title\r")).markdown, synced.crlf.markdown);
  });

  it("reads a diagram given to a Markdown plugin's renderer the same", () => {
    const { lf, cr } = ends("# Title\nA = One\nA: (S) --> A: ((E))");
    assert.strictEqual(renderSwimlaneHtml(cr).html, renderSwimlaneHtml(lf).html);
    assert.match(renderSwimlaneHtml(cr).html, /<title[^>]*>Title<\/title>/);
    // with the lines of the document it stands in, for an editor's preview (DD-055)
    const anchored = (source) => renderSwimlaneHtml(source, { lineAnchors: true, startLine: 10 }).html;
    assert.strictEqual(anchored(cr), anchored(lf));
    assert.match(anchored(cr), /data-line="12"/);
  });
});

describe("limits for a layout (DD-073)", () => {
  it("the limits of the guide's example refuse the arrows with texts that took seconds under wider ones", () => {
    const guide = readFileSync(new URL("../docs/GUIDE.md", import.meta.url), "utf8");
    const written = /render\(source, \{ limits: \{([^}]*)\} \}\)/.exec(guide);
    assert.ok(written, "the example of 'Text nobody has checked'");
    const limits = Object.fromEntries(Array.from(written[1].matchAll(/(\w+): ([\d_]+)/g), (m) => [m[1], Number(m[2].replaceAll("_", ""))]));
    assert.deepStrictEqual(Object.keys(limits), ["lanes", "nodes", "edges", "work"]);
    // Placing the texts of 390 arrows between two steps is not counted in `work`: only `edges` bounds it
    const source = `${Array.from({ length: 19 }, (_, i) => `L${i} = Lane ${i}`).join("\n")}\n${Array.from({ length: 390 }, (_, i) => `L0: a <--x${i}--> L1: b`).join("\n")}`;
    const start = performance.now();
    assert.throws(() => render(source, { mode: "screen", limits }), (e) => e instanceof SwimlaneProcessingError && e.details.limit === "edges");
    assert.ok(performance.now() - start < 1000, `${Math.round(performance.now() - start)} ms`);
  });

  const source = "A = One\nB = Two\nA: (S) --> B: x --> A: y --> B: ((E))";
  const refused = (options, limit, value, max) => {
    assert.throws(
      () => render(source, options),
      (e) => e instanceof SwimlaneProcessingError && e.type === "LayoutError" && e.details.limit === limit && e.details.value === value && e.details.max === max
    );
  };

  it("refuses a diagram with more lanes, steps, or arrows than allowed, and draws one at the limit", () => {
    refused({ limits: { lanes: 1 } }, "lanes", 2, 1);
    refused({ limits: { nodes: 3 } }, "nodes", 4, 3);
    refused({ limits: { edges: 2 } }, "edges", 3, 2);
    assert.throws(() => render(source, { limits: { nodes: 3 } }), /The diagram has 4 steps; the limit is 3/);
    assert.throws(() => render(source, { limits: { edges: 2 } }), /The diagram has 3 arrows; the limit is 2/);
    const drawn = render(source);
    assert.strictEqual(render(source, { limits: { lanes: 2, nodes: 4, edges: 3, work: 1_000_000 } }), drawn);
    assert.strictEqual(render(source, { limits: {} }), drawn);
  });

  it("says so in English whatever the locale (DD-106); the details are for a text in another language", () => {
    const messages = [
      [{ lanes: 1 }, "The diagram has 2 lanes; the limit is 1"],
      [{ nodes: 3 }, "The diagram has 4 steps; the limit is 3"],
      [{ edges: 2 }, "The diagram has 3 arrows; the limit is 2"],
      [{ work: 1 }, "The diagram takes more routing work than the limit allows (1 steps of the search)"],
    ];
    for (const [limits, message] of messages) {
      const [limit, max] = Object.entries(limits)[0];
      assert.throws(() => render(source, { limits, locale: "ja" }), (e) => e.message === message && e.details.limit === limit && e.details.max === max);
      assert.throws(() => layout(parse(source), { limits, locale: "ja" }), { message });
    }
  });

  it("refuses a limit that is no positive number", () => {
    for (const limits of [{ nodes: 0 }, { edges: -1 }, { lanes: "2" }, { work: NaN }]) {
      assert.throws(() => render(source, { limits }), RangeError, JSON.stringify(limits));
    }
  });

  it("refuses a diagram whose first drawing takes more routing than allowed", () => {
    const input = parse(richDiagram(45).source);
    // A diagram that takes several passes (the numbers move with the router: 4 passes, 250,517 steps)
    const { effort } = layoutWithEffort(input);
    assert.ok(effort.passes >= 3 && effort.work > 100_000, JSON.stringify(effort));
    assert.throws(
      () => layoutWithEffort(input, { limits: { work: 1000 } }),
      (e) => e instanceof SwimlaneProcessingError && e.type === "LayoutError" && e.details.limit === "work" && /more routing work than the limit allows \(1000 steps/.test(e.message)
    );
  });

  describe("refuses a diagram while no drawing of it exists, and draws the first routing when the second runs over the limit", () => {
    // The first routing ends with conflicts after 5306 steps, so it is done again with what is left (DD-095)
    const redone = "A = Lane A\nA: s1 --> A: s2\nA: s1 --> A: s3\nA: s1 --> A: s4\nA: s2 --> A: s5\nA: s2 --> A: s6\nA: s2 --> A: s7\nA: s7 --> A: s1\nA: s6 --> A: s2\nA: s7 --> A: s2";
    const FIRST = 5306;

    it("refuses it in the first routing, and names the limit as given", () => {
      const work = FIRST - 1;
      assert.throws(
        () => render(redone, { limits: { work } }),
        (e) => {
          assert.ok(e instanceof SwimlaneProcessingError);
          assert.deepStrictEqual(e.details, { limit: "work", max: work });
          assert.strictEqual(e.message, `The diagram takes more routing work than the limit allows (${work} steps of the search)`);
          return true;
        }
      );
    });

    // Once a drawing exists, it is returned when the work runs out (DD-073, point 3): the
    // second routing leaves the first one standing
    const first = (options) => render(redone, { ...options, limits: { work: FIRST } });
    const cases = [
      ["with nothing left for the second", FIRST, {}],
      ["in the second", 6000, {}],
      ["in the second, in overview mode", 6000, { mode: "overview" }],
    ];
    for (const [name, work, options] of cases) {
      it(`draws the first routing ${name}`, () => {
        const input = parse(redone);
        const { result, effort } = layoutWithEffort(input, { ...options, limits: { work } });
        assert.deepStrictEqual(effort, { passes: 1, work });
        // Every arrow of the source has its line, straight down or across from bend to bend
        assert.deepStrictEqual(result.edges.map((e) => [e.source, e.target]), input.edges.map((e) => [e.from, e.to]));
        for (const e of result.edges) assert.ok(segments(e).every(([p, q]) => (p.x === q.x) !== (p.y === q.y)), `${e.source} to ${e.target}`);
        assert.strictEqual(render(redone, { ...options, limits: { work } }), first(options));
      });
    }

    it("and draws the diagram with enough", () => {
      assert.strictEqual(render(redone, { limits: { work: 100_000 } }), render(redone));
    });
  });

  it("returns the best drawing so far when the work is used up later, and the same drawing with enough", () => {
    const input = parse(richDiagram(45).source);
    const full = layoutWithEffort(input);
    // Enough for everything: the limit changes nothing
    assert.deepStrictEqual(layoutWithEffort(input, { limits: { work: full.effort.work } }), full);
    // One step less: the last routing is cut short, and what
    // was found before is drawn
    const less = layoutWithEffort(input, { limits: { work: full.effort.work - 1 } });
    assert.deepStrictEqual(less.effort, { passes: full.effort.passes - 1, work: full.effort.work - 1 });
    assert.strictEqual(less.result.nodes.length, input.nodes.length);
    // Each pass counts: with the work of the first pass alone there is one pass, and a drawing
    let first = null;
    for (const work of [40000, 60000, 80000, 120000]) {
      try {
        first ??= layoutWithEffort(input, { limits: { work } });
      } catch (e) {
        assert.strictEqual(e.details.limit, "work");
      }
    }
    assert.ok(first && first.effort.passes < full.effort.passes && first.effort.passes >= 1, JSON.stringify(first?.effort));
    assert.ok(first.effort.work <= 120000);
  });

  it("ends the fitting to a width when the work is used up, with the narrowest drawing so far", () => {
    const wide = `A = One\nB = Two\nC = Three\nA: (Start of a long process) --> B: A step with a rather long name --> C: Another step with a long name --> A: ((The end of it all))`;
    const input = parse(wide);
    const fitted = layoutWithEffort(input, { maxWidth: 300 });
    assert.ok(fitted.effort.passes >= 3, JSON.stringify(fitted.effort));
    const unfitted = layoutWithEffort(input);
    const cut = layoutWithEffort(input, { maxWidth: 300, limits: { work: unfitted.effort.work + 1 } });
    assert.ok(cut.effort.passes < fitted.effort.passes);
    assert.deepStrictEqual(cut.result, unfitted.result);
  });

  it("holds for every way to draw: the scroll box, Markdown, and its plugins", () => {
    const limits = { nodes: 3 };
    assert.throws(() => renderScrollable(source, { limits }), /the limit is 3/);
    const page = renderMarkdown(`# Doc\n\n\`\`\`swimlane\n${source}\n\`\`\`\n`, { limits });
    assert.match(page, /suiren-error/);
    assert.match(page, /The diagram has 4 steps; the limit is 3/);
  });
});

/**
 * Every element of an SVG that is drawn in a color (a fill or a stroke that
 * can be seen), with the elements it is in, outermost first.
 */
function coloredElements(svg) {
  const found = [];
  const open = [];
  for (const [, closing, tag, attrs, alone] of svg.matchAll(/<(\/?)([a-zA-Z]+)((?:"[^"]*"|[^>"])*?)(\/?)>/g)) {
    if (closing) {
      open.pop();
      continue;
    }
    const element = { tag, classes: (/\sclass="([^"]*)"/.exec(attrs)?.[1] ?? "").split(" ").filter(Boolean) };
    for (const [, property, value] of attrs.matchAll(/\s(fill|stroke)="([^"]*)"/g)) {
      if (value !== "none" && value !== "transparent") found.push({ ...element, property, value, around: [...open] });
    }
    if (!alone) open.push(element);
  }
  return found;
}

/** The rules of a block of the reader's style: their selectors and the properties they set */
const rulesOf = (block) =>
  [...block.matchAll(/([^{}]+)\{([^}]*)\}/g)].map((m) => ({
    selectors: m[1].split(",").map((selector) => selector.trim()),
    properties: [...m[2].matchAll(/([a-z-]+):/g)].map((p) => p[1]),
  }));

/** Whether a selector of the reader's style (the diagram's ID, then classes and tags, one inside another) holds for an element */
function selects(selector, element) {
  const steps = selector.split(/\s+/).slice(1);
  // A step of classes holds for an element that has all of them (".suiren-node.suiren-removed")
  const holds = (step, e) => (step.startsWith(".") ? step.slice(1).split(".").every((c) => e.classes.includes(c)) : e.tag === step);
  if (!holds(steps.pop(), element)) return false;
  let from = 0;
  for (const step of steps) {
    const at = element.around.findIndex((e, i) => i >= from && holds(step, e));
    if (at < 0) return false;
    from = at + 1;
  }
  return true;
}

describe("a diagram follows its reader (DD-073)", () => {
  const source = "A = One\nA: (S) --> A: [[ Sub ]] --> A: ((E))\nlink A: [[ Sub ]] = sub.svg";

  it("takes the system's colors under forced colors, with the automatic theme only", () => {
    const auto = render(source, { theme: "auto" });
    const forced = /@media \(forced-colors: active\) \{([\s\S]*?)\n    \}/.exec(auto)?.[1];
    assert.ok(forced, "a block for forced colors");
    assert.match(forced, /\.suiren-lane \{ fill: Canvas; \}/);
    assert.match(forced, /\.suiren-node \{ fill: Canvas; stroke: CanvasText; \}/);
    assert.match(forced, /\.suiren-start, #[\w-]+ \.suiren-end \{ fill: CanvasText; \}/);
    assert.match(forced, /\.suiren-link \.suiren-node-label \{ fill: LinkText; \}/);
    assert.match(forced, /\.suiren-node-shadow \{ fill: none; \}/);
    assert.match(forced, /\.suiren-edge \{ stroke: CanvasText; \}/);
    // Only the system's colors: none of the theme's own in that block
    assert.doesNotMatch(forced, /#[0-9a-f]{6}/i);
    // After the dark colors, so that it wins where both hold
    assert.ok(auto.indexOf("forced-colors") > auto.indexOf("prefers-color-scheme: dark"));
    for (const theme of ["light", "dark"]) assert.doesNotMatch(render(source, { theme }), /forced-colors/);
  });

  it("has a rule for everything that is drawn in a color, in the dark and under forced colors", () => {
    const seen = new Set();
    // Twelve diagrams, and four of them once more with phases (DD-075), groups of lanes (DD-076), notes, marks, and numbers (DD-078 to DD-080), and a title (DD-081)
    for (let k = 1; k <= 16; k++) {
      const seed = k <= 12 ? k : k - 12;
      const more = k > 12;
      const svg = render(richDiagram(seed, { phases: more, groups: more, notes: more, marks: more, numbered: more, title: more }).source, { theme: "auto", interactive: seed % 2 === 0 });
      const blocks = [...svg.matchAll(/@media \((?:prefers-color-scheme: dark|forced-colors: active)\) \{([\s\S]*?)\n    \}/g)].map((m) => rulesOf(m[1]));
      assert.strictEqual(blocks.length, 2);
      for (const element of coloredElements(svg)) {
        const name = `${element.around.at(-1)?.classes[0] ?? ""} ${element.tag}.${element.classes.at(-1) ?? ""}`;
        seen.add(name);
        for (const rules of blocks) {
          const ruled = rules.some((rule) => rule.properties.includes(element.property) && rule.selectors.some((selector) => selects(selector, element)));
          assert.ok(ruled, `seed ${seed}: ${name} keeps ${element.property}="${element.value}"`);
        }
      }
    }
    // The drawings of differences (DD-090): their marks, in the dark and under forced colors too
    for (let seed = 1; seed <= 6; seed++) {
      const { source } = richDiagram(seed, { notes: true });
      const lines = source.split("\n");
      const older = [...lines.filter((line, k) => !(k % 3 === 0 && /-->/.test(line))), "ZZ = Gone", "ZZ: (Was) --> ZZ: Old step --> ZZ: ((Done))", "ZZ: [= Bar =] --> ZZ: Old step", "ZZ: Old step --> ZZ: [(Old store)]"].join("\n");
      const newer = [...lines.map((line) => line.replace(/^(\w+) = (.*)$/, (m, alias, name) => (alias === lines.find((l) => / = /.test(l))?.split(" = ")[0] ? `${alias} = ${name} renamed` : m))), `${/^(\w+) = /m.exec(source)[1]}: Brand new`].join("\n");
      let svg;
      try {
        svg = renderDiff(older, newer, { theme: "auto", interactive: seed % 2 === 0 });
      } catch {
        continue;
      }
      const blocks = [...svg.matchAll(/@media \((?:prefers-color-scheme: dark|forced-colors: active)\) \{([\s\S]*?)\n    \}/g)].map((m) => rulesOf(m[1]));
      for (const element of coloredElements(svg)) {
        const name = `${element.around.at(-1)?.classes[0] ?? ""} ${element.tag}.${element.classes.at(-1) ?? ""}`;
        seen.add(name);
        for (const rules of blocks) {
          const ruled = rules.some((rule) => rule.properties.includes(element.property) && rule.selectors.some((selector) => selects(selector, element)));
          assert.ok(ruled, `difference ${seed}: ${name} keeps ${element.property}="${element.value}"`);
        }
      }
    }
    // Badges, removed steps and their rings and bars, the rule of a removed lane
    for (const name of ["suiren-change circle.", "suiren-change path.", "suiren-node-group rect.suiren-removed", "suiren-node-group path.suiren-removed", "suiren-diagram rect.suiren-removed"]) {
      assert.ok(seen.has(name), `no difference had ${name}: ${[...seen].sort().join(", ")}`);
    }
    // The diagrams had the parts that only some have, and those that have no class of their own
    const phases = ["rect.suiren-phase-header", "text.suiren-phase-title", "rect.suiren-phase-rule", "line.suiren-phase-line"].map((part) => `suiren-phases ${part}`);
    const groups = ["text.suiren-group-title", "rect.suiren-group-rule"].map((part) => `suiren-groups ${part}`);
    const notes = ["text.suiren-node-note", "line.suiren-note-rule", "text.suiren-terminal-note", "line.suiren-terminal-note"].map((part) => `suiren-node-group ${part}`);
    for (const name of ["suiren-title text.suiren-title-text", "suiren-legend text.suiren-legend-text", "suiren-connector rect.suiren-connector-tag", "suiren-junctions circle.", "suiren-junctions line.", ...phases, ...groups, ...notes, "suiren-node-group rect.suiren-marked"]) {
      assert.ok(seen.has(name), `no diagram had ${name}: ${[...seen].sort().join(", ")}`);
    }
  });

  it("does not fade in and out for a reader who asked for less motion", () => {
    const interactive = render(source, { interactive: true });
    assert.match(interactive, /@media \(prefers-reduced-motion: reduce\) \{ #[\w-]+ \.suiren-node-group, #[\w-]+ \.suiren-edge-group \{ transition: none; \} \}/);
    assert.ok(interactive.indexOf("prefers-reduced-motion") > interactive.indexOf("transition: opacity"));
    assert.doesNotMatch(render(source), /prefers-reduced-motion/);
  });
});
