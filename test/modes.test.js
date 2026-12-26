/**
 * Tests for modes per medium (DD-049): document, screen, and overview;
 * the size of the overview mode (DD-126); even rows; and connectors for arrows whose ends are a screen apart.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { readFileSync } from "node:fs";
import { parse, layout, render, renderLayout } from "../dist/index.js";
import { layoutWithEffort } from "../dist/layout.js";
import { richDiagram } from "./generators.js";
import { connectorTagCase, drawsTheSmaller, FAST, overviewSizeCase, tagLinks } from "./tiers.js";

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

describe("the overview mode draws the smaller of two layouts (DD-126)", () => {
  it("in samples, both orientations", () => {
    // A few samples; the heavy tier draws the others (DD-110)
    FAST.overviewSize.forEach(overviewSizeCase);
  });

  it("under every kind of option, and with a title", () => {
    let document = 0;
    for (const seed of [2, 4, 6, 9]) {
      const { source } = richDiagram(seed, { nodes: 12, lanes: 3 });
      const titled = /^swimlane/m.test(source) ? source : `title Orders and returns of the whole year in every shop\n${source}`;
      for (const options of [{}, { orientation: "horizontal" }, { maxWidth: 600 }, { laneOrder: "auto" }, { uniform: true }, { wrapWidth: 0 }]) if (drawsTheSmaller(titled, options, `seed ${seed}`)) document++;
    }
    assert.ok(document > 0 && document < 24, `${document} of 24 drawn as in document mode`);
    assert.strictEqual(layout(parse("swimlane overview\nA = One\n")).mode, "overview");
  });

  it("routes the smaller one alone where the sizes of the placed steps tell", () => {
    const own = { packedGroups: "side", wrapWidth: 120 };
    for (const [sample, options] of [["business/incident.swim", own], ["manufacturing/assembly.swim", {}]]) {
      const parsed = parse(readFileSync(new URL(`../examples/${sample}`, import.meta.url), "utf8"));
      assert.deepStrictEqual(layoutWithEffort(parsed, { mode: "overview" }).effort, layoutWithEffort(parsed, options).effort, sample);
    }
  });

  it("keeps the drawing it has when the work allowed ends before the other one is made (DD-073)", () => {
    const parsed = parse(readFileSync(new URL("../examples/business/procure-to-pay.swim", import.meta.url), "utf8"));
    const options = { mode: "overview", orientation: "horizontal" };
    const { result, effort } = layoutWithEffort(parsed, options);
    const first = layoutWithEffort(parsed, { ...options, packedGroups: "side", wrapWidth: 120, mode: "document" });
    const other = layoutWithEffort(parsed, { ...options, mode: "document" });
    assert.strictEqual(effort.work, first.effort.work + other.effort.work);
    assert.deepStrictEqual(layout(parsed, { ...options, limits: { work: effort.work } }), result);
    const { edges, ...cut } = layout(parsed, { ...options, limits: { work: effort.work - 1 } });
    const { edges: whole, ...alone } = first.result;
    assert.strictEqual(edges.length, whole.length);
    assert.deepStrictEqual(cut, { ...alone, mode: "overview" });
    assert.notDeepStrictEqual(cut.nodes, result.nodes);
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

describe("connector tags where every place at the stub is taken (DD-049)", () => {
  const tagsOf = (source) => [...renderLayout(layout(parse(source), { mode: "screen" }))
    .matchAll(/<rect class="suiren-connector-tag" x="([\d.-]+)" y="([\d.-]+)" width="([\d.]+)" height="([\d.]+)"[^>]*>\s*<text[^>]*>([^<]*)</g)]
    .map(([, x, y, w, h, text]) => ({ x: +x, y: +y, w: +w, h: +h, text }));
  const overlap = (t, b) => t.x < b.x + b.w && b.x < t.x + t.w && t.y < b.y + b.h && b.y < t.y + t.h;

  it("take a place clear of steps, lines, labels, and each other nearby", () => {
    const source = readFileSync(new URL("../examples/business/moving-in.swim", import.meta.url), "utf8");
    const result = layout(parse(source), { mode: "screen" });
    const taken = [
      ...result.nodes.map((n) => ({ x: n.x - n.width / 2, y: n.y - n.height / 2, w: n.width, h: n.height })),
      ...result.edges.filter((e) => !e.connector).flatMap((e) => {
        const p = [e.from, ...e.waypoints, e.to];
        const lines = p.slice(1).map((b, i) => ({ x: Math.min(p[i].x, b.x), y: Math.min(p[i].y, b.y), w: Math.abs(b.x - p[i].x), h: Math.abs(b.y - p[i].y) }));
        return e.labelBox ? [...lines, { x: e.labelBox.x, y: e.labelBox.y, w: e.labelBox.width, h: e.labelBox.height }] : lines;
      }),
    ];
    const tags = tagsOf(source);
    assert.strictEqual(tags.length, 8);
    tags.forEach((t, i) => assert.ok(![...taken, ...tags.slice(0, i)].some((b) => overlap(t, b)), `the tag "${t.text}" at ${t.x},${t.y} covers something`));
  });

  it("are joined to their stubs by a thin link that crosses no step and no other tag", () => {
    const source = readFileSync(new URL("../examples/business/moving-in.swim", import.meta.url), "utf8");
    const result = layout(parse(source), { mode: "screen" });
    const tags = tagLinks(result, renderLayout(result), "moving-in");
    for (const text of ["→ 不足書類を用意 (不備)", "→ 受け取り (なし)", "該当する手続きは? →"]) {
      const tag = tags.find((t) => t.text === text);
      assert.ok(tag.gap > 2 && tag.link, `"${text}", ${tag.gap} px from its stub, has a link`);
    }
    // A tag that touches the end of its stub, or is beside it, needs none
    assert.ok(tags.some((t) => !t.link));
    for (const t of tags) if (!t.link) assert.ok(t.gap < 25, `"${t.text}" is ${t.gap} px from its stub without a link`);
  });

  it("have links dashed as their arrows and colored with them, but thinner", () => {
    const source = readFileSync(new URL("../examples/business/moving-in.swim", import.meta.url), "utf8");
    const svg = renderLayout(layout(parse(source), { mode: "screen" }), { theme: "auto" });
    const links = [...svg.matchAll(/<path class="suiren-edge([^"]*) suiren-connector-link"[^>]*>/g)];
    assert.ok(links.length > 0);
    for (const [link, kind] of links) {
      assert.match(link, /stroke-width="1"/);
      assert.ok(!link.includes("marker"));
      assert.strictEqual(link.includes("stroke-dasharray"), /loop|dotted/.test(kind));
    }
  });
});

describe("connector tags stay inside the drawing and off the steps (DD-049)", () => {
  it("in samples drawn in the screen mode, both orientations", () => {
    // A few samples; the heavy tier draws the others (DD-110)
    const tags = FAST.connectorTags.reduce((n, sample) => n + connectorTagCase(sample), 0);
    assert.ok(tags > 20, `${tags} tags`);
  });
});
