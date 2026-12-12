/**
 * Tests for modes per medium (DD-049): document, screen, and overview;
 * even rows; and connectors for arrows whose ends are a screen apart.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { readFileSync } from "node:fs";
import { parse, layout, render, renderLayout } from "../dist/index.js";
import { connectorTagCase, FAST } from "./tiers.js";

const IOT = readFileSync(new URL("../examples/technical/iot-firmware-rollout.swim", import.meta.url), "utf8");
const SMALL = "swimlane\nA = One\nB = Two\nA: Start --> B: A step with a rather long name that wraps onto several lines of text --> A: Next --> B: End\n";
/** The layout without the mode it records, to compare with explicit options */
const plain = (result) => {
  const { mode, ...rest } = result;
  return { ...rest, edges: rest.edges.map(({ connector, ...e }) => e) };
};

describe("modes on the first line (DD-049)", () => {
  it("reads the mode and the orientation in any order and any case", () => {
    assert.strictEqual(parse("swimlane screen\nA = One\nA: x\n").mode, "screen");
    const both = parse("swimlane Overview vertical\nA = One\nA: x\n");
    assert.strictEqual(both.mode, "overview");
    assert.strictEqual(both.orientation, "vertical");
    assert.strictEqual(parse("swimlane horizontal document\nA = One\nA: x\n").orientation, "horizontal");
    assert.strictEqual(parse("swimlane\nA = One\nA: x\n").mode, undefined);
  });

  it("rejects a mode or an orientation named twice, and unknown words", () => {
    assert.throws(() => parse("swimlane screen overview\nA = One\nA: x\n"), /names the mode twice/);
    assert.throws(() => parse("swimlane vertical horizontal\nA = One\nA: x\n"), /names the orientation twice/);
    assert.throws(() => parse("swimlane diagonal\nA = One\nA: x\n"));
  });
});

describe("mode defaults (DD-049)", () => {
  it("lays out the document mode as before, without recording it", () => {
    const parsed = parse(IOT);
    const result = layout(parsed, { mode: "document" });
    assert.deepStrictEqual(result, layout(parsed));
    assert.strictEqual(result.mode, undefined);
    assert.ok(result.edges.every((e) => !e.connector));
  });

  it("uses staircase, even rows, close rows, and the screen width in the screen mode", () => {
    const parsed = parse(IOT);
    const screen = layout(parsed, { mode: "screen" });
    assert.strictEqual(screen.mode, "screen");
    const explicit = layout(parsed, { staircase: true, evenRows: true, rowHeight: 70, maxWidth: 1240 });
    assert.deepStrictEqual(plain(screen), explicit);
  });

  it("packs groups side by side and wraps narrower in the overview mode", () => {
    const parsed = parse(IOT);
    const overview = layout(parsed, { mode: "overview" });
    assert.strictEqual(overview.mode, "overview");
    assert.deepStrictEqual(plain(overview), layout(parsed, { packedGroups: "side", wrapWidth: 120 }));
  });

  it("lets explicit options win over the mode, and options over the file", () => {
    const parsed = parse(IOT.replace(/^swimlane/m, "swimlane screen"));
    assert.strictEqual(layout(parsed).mode, "screen");
    assert.strictEqual(layout(parsed, { mode: "document" }).mode, undefined);
    const loose = layout(parsed, { rowHeight: 100 });
    assert.deepStrictEqual(plain(loose), layout(parse(IOT), { staircase: true, evenRows: true, rowHeight: 100, maxWidth: 1240 }));
  });

  it("does not fit horizontal lanes to the screen width", () => {
    const parsed = parse(IOT);
    const screen = layout(parsed, { mode: "screen", orientation: "horizontal" });
    assert.deepStrictEqual(plain(screen), layout(parsed, { orientation: "horizontal", staircase: true, evenRows: true, rowHeight: 70 }));
  });

  it("rejects an unknown mode", () => {
    assert.throws(() => layout(parse(SMALL), { mode: "poster" }), RangeError);
    assert.throws(() => layout(parse(SMALL), { defaultMode: "poster" }), /'defaultMode'/);
  });

  it("uses the default mode only where neither the options nor the file name one (DD-052)", () => {
    assert.strictEqual(layout(parse(SMALL), { defaultMode: "overview" }).mode, "overview");
    const screenFile = parse(SMALL.replace(/^swimlane/m, "swimlane screen"));
    assert.strictEqual(layout(screenFile, { defaultMode: "overview" }).mode, "screen");
    assert.strictEqual(layout(screenFile, { defaultMode: "overview", mode: "document" }).mode, undefined);
  });
});

describe("even rows (DD-049)", () => {
  it("puts all rows the same distance apart", () => {
    const pitches = (result) => {
      const ys = [...new Set(result.nodes.map((n) => n.y))].sort((a, b) => a - b);
      return ys.slice(1).map((y, i) => y - ys[i]);
    };
    const uneven = pitches(layout(parse(SMALL), { staircase: true }));
    assert.ok(new Set(uneven).size > 1, `${uneven}`);
    const even = pitches(layout(parse(SMALL), { staircase: true, evenRows: true }));
    assert.strictEqual(new Set(even).size, 1, `${even}`);
  });
});

describe("connectors (DD-049)", () => {
  const screen = layout(parse(IOT), { mode: "screen" });

  it("marks exactly the arrows whose ends are more than a screen apart", () => {
    const far = (e) => Math.abs(e.to.x - e.from.x) > 1180 || Math.abs(e.to.y - e.from.y) > 640;
    assert.ok(screen.edges.some((e) => e.connector));
    for (const e of screen.edges) assert.strictEqual(Boolean(e.connector), far(e), `${e.source} -> ${e.target}`);
  });

  it("draws stubs and tags that name the other end", () => {
    const svg = renderLayout(screen);
    const edge = screen.edges.find((e) => e.connector);
    const name = (id) => screen.nodes.find((n) => n.id === id).label;
    const count = screen.edges.filter((e) => e.connector).length;
    assert.strictEqual((svg.match(/class="suiren-edge[^"]* suiren-connector-stub"/g) ?? []).length, 2 * count);
    assert.strictEqual((svg.match(/<g class="suiren-connector" data-to="n\d+">/g) ?? []).length, 2 * count);
    assert.ok(svg.includes(`→ ${name(edge.target)}`));
    assert.ok(svg.includes(`${name(edge.source)} →`));
    assert.ok(!svg.includes("tabindex=\"0\" role=\"link\""));
  });

  it("makes tags focusable links in interactive diagrams", () => {
    const svg = render(IOT.replace(/^swimlane/m, "swimlane screen"), { interactive: true });
    assert.match(svg, /<g class="suiren-connector" data-to="n\d+" tabindex="0" role="link" aria-label="[^"]+">/);
    assert.match(svg, /\.suiren-connector:focus/);
  });

  it("gives tags the dark colors in the auto theme", () => {
    const svg = renderLayout(screen, { theme: "auto" });
    assert.match(svg, /<rect class="suiren-connector-tag"/);
    assert.match(svg, /@media \(prefers-color-scheme: dark\)[^}]*\{[\s\S]*\.suiren-connector-tag \{ fill: [^;]+; stroke: [^;]+; \}/);
    assert.match(svg, /\.suiren-connector-text \{ fill: /);
  });

  it("keeps tags off the steps and the lines drawn in full", () => {
    const svg = renderLayout(screen);
    const tags = [...svg.matchAll(/<g class="suiren-connector"[^>]*>\s*<rect class="suiren-connector-tag" x="([\d.-]+)" y="([\d.-]+)" width="([\d.]+)" height="([\d.]+)"/g)]
      .map((m) => ({ x: +m[1], y: +m[2], w: +m[3], h: +m[4] }));
    assert.ok(tags.length > 0);
    for (const t of tags) {
      for (const n of screen.nodes) {
        const apart = t.x >= n.x + n.width / 2 || n.x - n.width / 2 >= t.x + t.w || t.y >= n.y + n.height / 2 || n.y - n.height / 2 >= t.y + t.h;
        assert.ok(apart, `tag at ${t.x},${t.y} covers ${n.id}`);
      }
    }
  });
});

describe("connector tags stay inside the drawing (DD-049)", () => {
  it("in samples drawn in the screen mode, both orientations", () => {
    // A few samples; the heavy tier draws the others (DD-110)
    const tags = FAST.connectorTags.reduce((n, sample) => n + connectorTagCase(sample), 0);
    assert.ok(tags > 20, `${tags} tags`);
  });
});
