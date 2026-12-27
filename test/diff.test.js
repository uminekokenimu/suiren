/**
 * The difference between two versions of a diagram (DD-090): the data, the
 * united diagram and its layout, the marks of the drawing, the accessible
 * text, and the text of the changes.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { diffDiagrams, diffText, layout, parse, render, renderDiff, renderLayout, unitedDiagram, writeIds, SwimlaneProcessingError } from "../dist/index.js";
import { checkLayout, svgProblems } from "./invariants.js";
import { richDiagram } from "./generators.js";
import { damaged, NEW, OLD, renameProblems, samples } from "./diffpairs.js";

/** The parts of a difference as short words, to compare at a glance */
const brief = (d) => ({
  lanes: d.lanes.map((l) => `${l.change} ${l.alias}`),
  steps: d.steps.map((s) => `${s.change} ${s.id}${s.aspects ? ` (${s.aspects.join(", ")})` : ""}`),
  arrows: d.arrows.map((a) => `${a.change} ${a.from} ${a.label ?? ""}${a.line}/${a.heads} ${a.to}`),
});

describe("the difference as data (DD-090)", () => {
  it("finds each kind of change, with its place in the source it is in", () => {
    const d = diffDiagrams(OLD, NEW);
    assert.strictEqual(d.same, false);
    assert.deepStrictEqual(brief(d), {
      lanes: ["added F"],
      steps: ["changed R:Write (note)", "removed P:Check budget", "added F:Second?"],
      arrows: [
        "removed M:Approve? yessolid/end P:Check budget",
        "removed P:Check budget solid/end P:Order",
        "added M:Approve? yessolid/end F:Second?",
        "added F:Second? nosolid/end R:Closed",
        "added F:Second? yessolid/end P:Order",
      ],
    });
    assert.deepStrictEqual(d.lanes[0].place, { version: "new", line: 5, column: 1 });
    assert.deepStrictEqual(d.steps.find((s) => s.change === "removed").place, { version: "old", line: 8, column: 24 });
    assert.deepStrictEqual(d.arrows[0].place, { version: "old", line: 8, column: 1 });
    assert.deepStrictEqual(d.arrows.at(-1).place, { version: "new", line: 11, column: 1 });
    assert.deepStrictEqual(d.other, []);
  });

  it("tells every aspect of a changed step and a renamed lane; a relabeled arrow and a renamed step are one removed and one added", () => {
    const a = "A = One\nB = Two\nA: S --> A: T\nA: T --x--> B: U\nlink A: S = a.svg\nA: V --> A: S";
    const b = "A = Uno\nB = Two\nA: [[S]] --> A: T\nA: T --y--> B: U\nnote A: S = Why\nmark A: S\nA: W --> A: S";
    const d = diffDiagrams(a, b);
    assert.deepStrictEqual(brief(d), {
      lanes: ["changed A"],
      steps: ["changed A:S (shape, note, link, mark)", "removed A:V", "added A:W"],
      arrows: ["removed A:T xsolid/end B:U", "removed A:V solid/end A:S", "added A:T ysolid/end B:U", "added A:W solid/end A:S"],
    });
    assert.strictEqual(d.lanes[0].oldName, "One");
    assert.strictEqual(d.steps[0].oldType, "normal");
    assert.strictEqual(d.steps[0].type, "subprocess");
    // An arrow of another kind between the same steps is another arrow
    assert.strictEqual(diffDiagrams("A = L\nA: X --> A: Y", "A = L\nA: X ==> A: Y").same, false);
    assert.deepStrictEqual(brief(diffDiagrams("A = L\nA: X --> A: Y", "A = L\nA: X ==> A: Y")).arrows, ["removed A:X solid/end A:Y", "added A:X thick/end A:Y"]);
    assert.deepStrictEqual(brief(diffDiagrams("A = L\nA: X --> A: Y", "A = L\nA: X <--> A: Y")).arrows, ["removed A:X solid/end A:Y", "added A:X solid/both A:Y"]);
  });

  it("finds nothing between a diagram and itself, nor in comments, spacing, and the order of lines", () => {
    for (const { now } of samples()) assert.deepStrictEqual(diffDiagrams(now, now), { same: true, lanes: [], steps: [], arrows: [], other: [] });
    const moved = diffDiagrams("A = L\nA: X --> A: Y\nA: Y --> A: Z", "# comment\nA = L\n\nA: Y --> A: Z\nA:X-->A:Y");
    assert.strictEqual(moved.same, true);
    assert.deepStrictEqual(moved.other, []);
  });

  it("finds everything changed between two diagrams that share nothing", () => {
    const d = diffDiagrams("A = One\nA: X --> A: Y", "B = Two\nB: P --> B: Q");
    assert.deepStrictEqual(brief(d), {
      lanes: ["removed A", "added B"],
      steps: ["removed A:X", "removed A:Y", "added B:P", "added B:Q"],
      arrows: ["removed A:X solid/end A:Y", "added B:P solid/end B:Q"],
    });
  });

  it("gives mirrored results for the same pair in both directions", () => {
    const pairs = [[OLD, NEW], ...samples().map((s) => [s.old, s.now])];
    for (let seed = 1; seed <= 20; seed++) {
      const { source } = richDiagram(seed, { phases: seed % 2 === 0, notes: true, marks: true, groups: seed % 3 === 0 });
      pairs.push([source, damaged(source, seed)]);
    }
    const flip = { added: "removed", removed: "added", changed: "changed" };
    const key = (x) => `${x.alias ?? x.id ?? `${x.from}>${x.to}>${x.label}>${x.line}>${x.heads}`}`;
    let compared = 0;
    for (const [a, b] of pairs) {
      let forth;
      try {
        forth = diffDiagrams(a, b);
      } catch {
        continue;
      }
      compared++;
      const back = diffDiagrams(b, a);
      assert.strictEqual(back.same, forth.same);
      for (const part of ["lanes", "steps", "arrows"]) {
        const mirrored = new Map(back[part].map((x) => [key(x), x.change]));
        assert.strictEqual(back[part].length, forth[part].length, part);
        for (const x of forth[part]) assert.strictEqual(mirrored.get(key(x)), flip[x.change], `${part} ${key(x)}`);
      }
      // A changed lane's names and a changed step's shapes swap
      for (const l of forth.lanes.filter((l) => l.change === "changed")) assert.strictEqual(back.lanes.find((x) => x.alias === l.alias).oldName, l.name);
      for (const s of forth.steps.filter((s) => s.oldType)) assert.strictEqual(back.steps.find((x) => x.id === s.id).oldType, s.type);
    }
    assert.ok(compared >= 18, `${compared} pairs compared`);
  });

  it("tells what is not drawn: the title, phases, steps that moved between them, groups, the legend, and the first line", () => {
    const a = "swimlane\ntitle Old\nA = One\nB = Two\ngroup A, B = Both\nlegend ..> = Info\nphase First\nA: X --> A: Y\nphase Gone\nB: Z";
    const b = "swimlane horizontal screen numbered\ntitle New\nA = One\nB = Two\ngroup A = Both\nlegend ==> = Main\nphase First\nA: X --> A: Y\nphase Then\nB: Z";
    const d = diffDiagrams(a, b);
    assert.strictEqual(d.same, true);
    assert.deepStrictEqual(d.other, [
      { topic: "title", change: "changed", old: "Old", new: "New" },
      { topic: "phase", change: "added", name: "Then" },
      { topic: "phase", change: "removed", name: "Gone" },
      { topic: "step-phase", change: "changed", name: "B:Z", old: "Gone", new: "Then" },
      { topic: "group", change: "changed", name: "Both", old: "A, B", new: "A" },
      { topic: "legend", change: "added", name: "==> Main" },
      { topic: "legend", change: "removed", name: "..> Info" },
      { topic: "orientation", change: "changed", old: "vertical", new: "horizontal" },
      { topic: "mode", change: "changed", old: "document", new: "screen" },
      { topic: "numbered", change: "added" },
    ]);
    const back = diffDiagrams(b, a).other;
    assert.deepStrictEqual(back.find((o) => o.topic === "numbered"), { topic: "numbered", change: "removed" });
    assert.deepStrictEqual(diffDiagrams("A = L\nA: X", "title T\nA = L\nA: X").other, [{ topic: "title", change: "added", new: "T" }]);
    assert.deepStrictEqual(diffDiagrams("group A = G\nA = L\nA: X".replace(/^(group.*)\n(.*)\n/, "$2\n$1\n"), "A = L\nA: X").other, [{ topic: "group", change: "removed", name: "G", old: "A" }]);
  });

  it("matches a lane whose alias alone changed by its name, and tells the alias (DD-104)", () => {
    const old = "C = Customer\nS = Sales\ngroup C, S = Us\nC: (Order) --> S: Receive --> S: ((Done))";
    const now = "C = Customer\nSA = Sales\ngroup C, SA = Us\nC: (Order) --> SA: Receive --> SA: ((Done))";
    const d = diffDiagrams(old, now);
    assert.deepStrictEqual(d, { same: true, lanes: [], steps: [], arrows: [], other: [{ topic: "alias", change: "changed", name: "Sales", old: "S", new: "SA" }] });
    assert.strictEqual(diffText(d), "No changes to lanes, steps, or arrows.\nlane alias changed: Sales (S → SA)");
    assert.strictEqual(diffText(d, { locale: "ja" }), "レーン、ステップ、矢印に変更はありません。\nレーンの別名変更：Sales（S → SA）");
    assert.ok(renderDiff(old, now) === render(now), "the drawing is the new version's");
    assert.deepStrictEqual(unitedDiagram(old, now), parse(now));
    // With other changes in that lane: each part named as the version it is in writes it
    const more = now.replace("SA: ((Done))", "SA: Check --> SA: ((Done))");
    assert.deepStrictEqual(brief(diffDiagrams(old, more)), { lanes: [], steps: ["added SA:Check"], arrows: ["removed S:Receive solid/end S:Done", "added SA:Receive solid/end SA:Check", "added SA:Check solid/end SA:Done"] });
    assert.deepStrictEqual(brief(diffDiagrams(more, old)), { lanes: [], steps: ["removed SA:Check"], arrows: ["removed SA:Receive solid/end SA:Check", "removed SA:Check solid/end SA:Done", "added S:Receive solid/end S:Done"] });
    assert.deepStrictEqual(diffDiagrams(old, more).steps[0].lane, "SA");
    assert.deepStrictEqual(diffDiagrams(more, old).steps[0].lane, "SA");
  });

  it("does not guess where the alias and the name both changed, two lanes share the name, or the alias stands for another lane now (DD-104)", () => {
    const lanesOf = (a, b) => brief(diffDiagrams(a, b)).lanes;
    // Both changed: one removed, one added
    assert.deepStrictEqual(lanesOf("S = Sales\nS: X", "SA = Selling\nSA: X"), ["removed S", "added SA"]);
    // Two lanes of one name among those without their alias on the other side
    assert.deepStrictEqual(lanesOf("S = Sales\nS: X", "SA = Sales\nSB = Sales\nSA: X\nSB: Y"), ["removed S", "added SA", "added SB"]);
    assert.deepStrictEqual(lanesOf("S = Sales\nT = Sales\nS: X\nT: Y", "SA = Sales\nSB = Sales\nSA: X\nSB: Y"), ["removed S", "removed T", "added SA", "added SB"]);
    // A lane of that name that keeps its alias is matched by it, and leaves the name to one lane on each side
    assert.deepStrictEqual(diffDiagrams("S = Sales\nT = Sales\nS: X\nT: Y", "SA = Sales\nT = Sales\nSA: X\nT: Y").other.map((o) => `${o.old} → ${o.new}`), ["S → SA"]);
    // The alias now stands for another lane: lanes are matched by alias first
    assert.deepStrictEqual(lanesOf("S = Sales\nS: X", "S = Support\nSA = Sales\nS: X\nSA: Y"), ["changed S", "added SA"]);
    // Two aliases swapped: by alias first, each lane's name changed
    assert.deepStrictEqual(lanesOf("A = One\nB = Two\nA: X\nB: Y", "A = Two\nB = One\nA: Y\nB: X"), ["changed A", "changed B"]);
  });

  it("says which version does not parse", () => {
    for (const [a, b, version] of [["A = L\nA: X -->", NEW, "old"], [OLD, "Q: X", "new"]]) {
      assert.throws(() => diffDiagrams(a, b), (e) => e instanceof SwimlaneProcessingError && e.type === "ParseError" && e.details.version === version && e.line > 0);
      assert.throws(() => renderDiff(a, b), (e) => e.details.version === version);
    }
  });
});

describe("the united diagram and its layout (DD-090)", () => {
  it("is the new version with the removed parts where they stood", () => {
    const u = unitedDiagram(OLD, NEW);
    assert.deepStrictEqual(u.lanes.map((l) => `${l.alias}${l.change ? ` ${l.change}` : ""}`), ["R", "M", "F added", "P"]);
    assert.deepStrictEqual(u.nodes.filter((n) => n.change).map((n) => `${n.id} ${n.change}`), ["R:Write changed", "P:Check budget removed", "F:Second? added"]);
    // The removed step right after the step before it in the old version
    assert.deepStrictEqual(u.nodes.map((n) => n.id), ["R:Need", "R:Write", "M:Approve?", "R:Closed", "P:Check budget", "F:Second?", "P:Order", "R:Received"]);
    assert.strictEqual(u.title, "Purchase");
    // A removed lane stands where it stood, but never inside a group of lanes
    const grouped = unitedDiagram("A = 1\nX = x\nB = 2\nA: P --> X: Q --> B: R", "A = 1\nB = 2\ngroup A, B = G\nA: P --> B: R");
    assert.deepStrictEqual(grouped.lanes.map((l) => l.alias), ["A", "B", "X"]);
    assert.deepStrictEqual(unitedDiagram("A = 1\nX = x\nB = 2\nA: P --> X: Q --> B: R", "A = 1\nB = 2\nA: P --> B: R").lanes.map((l) => l.alias), ["A", "X", "B"]);
    // A removed step keeps a phase that the new version dropped
    const phased = unitedDiagram("A = L\nphase One\nA: X --> A: Y\nphase Two\nA: Z", "A = L\nphase One\nA: X --> A: Y");
    assert.deepStrictEqual(phased.phases.map((p) => p.name), ["One", "Two"]);
    assert.deepStrictEqual(unitedDiagram("A = L\nphase One\nA: X\nphase Two", "A = L\nphase One\nA: X --> A: Y").phases.map((p) => p.name), ["One"]);
  });

  it("is the new version itself without a difference", () => {
    assert.deepStrictEqual(unitedDiagram(OLD, OLD), parse(OLD));
    assert.deepStrictEqual(unitedDiagram("title A\nA = L\nA: X", "title B\nA = L\nA: X"), parse("title B\nA = L\nA: X"));
  });

  it("holds every layout invariant for the samples and for random pairs, in both directions and orientations", () => {
    const pairs = samples().map((s) => [s.old, s.now, s.name]);
    // Seeds 7 to 24 in test/heavy/diff.test.js
    for (let seed = 1; seed <= 6; seed++) {
      const { source } = richDiagram(seed, { phases: seed % 2 === 0, records: seed % 4 === 0, notes: seed % 3 === 0, marks: seed % 3 === 0, numbered: seed % 5 === 0, groups: seed % 6 === 0, title: seed % 7 === 0 });
      pairs.push([source, damaged(source, seed), `seed ${seed}`], [damaged(source, seed), source, `seed ${seed} back`]);
    }
    let checked = 0;
    for (const [a, b, name] of pairs) {
      let united;
      try {
        united = unitedDiagram(a, b);
      } catch {
        continue;
      }
      for (const options of [{}, { orientation: "horizontal" }]) {
        const result = layout(united, options);
        assert.deepStrictEqual(checkLayout(result, {}, united), [], `${name} ${JSON.stringify(options)}:\n--- old\n${a}\n--- new\n${b}`);
        assert.deepStrictEqual(svgProblems(renderLayout(result, options)), [], name);
        checked++;
      }
    }
    assert.ok(checked >= 20, `${checked} layouts checked`);
  });

  it("keeps the lanes of a group together where a step across lanes would have a removed lane among them", () => {
    const a = "A = Alpha\nX = Extra\nB = Beta\nC = Gamma\nD = Delta\ngroup C, D = Team\nA: (Start) --> X: Check --> B: Work --> C: Pack --> D: ((End))";
    const b = "A = Alpha\nB = Beta\nC = Gamma\nD = Delta\ngroup C, D = Team\nA+B+C: Agree\nA: (Start) --> A+B+C: Agree --> B: Work --> C: Pack --> D: ((End))";
    const { lanes, laneGroups: [band] } = layout(unitedDiagram(a, b));
    // The step's lanes stay neighbours too: the removed lane stands behind the group
    assert.deepStrictEqual(lanes.map((l) => l.alias), ["A", "B", "C", "D", "X"]);
    const under = lanes.filter((l) => l.x >= band.start && l.x < band.start + band.size);
    assert.deepStrictEqual([under.map((l) => l.alias), under.reduce((sum, l) => sum + l.width, 0)], [["C", "D"], band.size]);
  });

  it("numbers only the steps of the new version, with their numbers in it", () => {
    const a = "swimlane numbered\nA = L\nA: X --> A: Gone --> A: Y";
    const b = "swimlane numbered\nA = L\nA: X --> A: Y --> A: New";
    const numbers = Object.fromEntries(layout(unitedDiagram(a, b)).nodes.map((n) => [n.id, n.number]));
    assert.deepStrictEqual(numbers, { "A:X": 1, "A:Gone": undefined, "A:Y": 2, "A:New": 3 });
  });
});

/** The badges of an SVG, by kind */
const badges = (svg, change) => (svg.match(new RegExp(`<g class="suiren-change suiren-change-${change}"`, "g")) ?? []).length;

describe("the drawing of a difference (DD-090)", () => {
  it("is the new version's drawing, byte for byte, without a difference", () => {
    const sources = [NEW, ...samples().map((s) => s.now), ...[1, 2, 3, 4, 5, 6].map((seed) => richDiagram(seed, { phases: true, notes: true, marks: true, title: true }).source)];
    const optionSets = [{}, { theme: "auto", interactive: true }, { theme: "dark", orientation: "horizontal", locale: "ja" }, { mode: "screen" }];
    // The united diagram is the parse itself, which the drawing is made from under any options; each source is
    // drawn under one option set here, under all of them in test/heavy/diff.test.js
    sources.forEach((source, i) => {
      assert.deepStrictEqual(unitedDiagram(source, source), parse(source));
      const options = optionSets[i % optionSets.length];
      assert.ok(renderDiff(source, source, options) === render(source, options), JSON.stringify(options));
    });
    // Changes that are not drawn leave the drawing as it is
    assert.ok(renderDiff("title Old\nA = L\nphase P\nA: X", "title New\nA = L\nA: X") === render("title New\nA = L\nA: X"));
  });

  it("draws a badge where the data has a change, and none where it has not", () => {
    const pairs = [[OLD, NEW], ...samples().map((s) => [s.old, s.now])];
    for (let seed = 1; seed <= 12; seed++) {
      const { source } = richDiagram(seed, { notes: true, marks: true });
      pairs.push([source, damaged(source, seed)], [damaged(source, seed), source]);
    }
    for (const [a, b] of pairs) {
      let d;
      try {
        d = diffDiagrams(a, b);
      } catch {
        continue;
      }
      const svg = renderDiff(a, b);
      const parts = [...d.lanes, ...d.steps, ...d.arrows];
      const kinds = ["added", "removed", "changed"].filter((c) => parts.some((p) => p.change === c));
      // One badge for each part, and one in the legend for each kind that occurs
      for (const change of ["added", "removed", "changed"]) {
        assert.strictEqual(badges(svg, change), parts.filter((p) => p.change === change).length + (kinds.includes(change) ? 1 : 0), `${change}:\n--- old\n${a}\n--- new\n${b}`);
      }
      // Removed steps hollow and dashed, their names struck through; removed arrows thin
      const removedSteps = d.steps.filter((s) => s.change === "removed");
      for (const s of removedSteps) {
        const group = new RegExp(`data-id="${s.id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;")}"[^>]*>([\\s\\S]*?)\\n  </g>`).exec(svg);
        if (!group) continue;
        assert.match(group[1], /suiren-removed/);
        if (s.type !== "parallel") assert.match(group[1], /text-decoration="(underline )?line-through"/);
      }
      // A connector (DD-049) is two stubs, and the links of tags away from these
      const thin = (svg.match(/class="suiren-edge[^"]* suiren-edge-removed[^"]*"/g) ?? []).filter((c) => !c.includes("suiren-connector-link"));
      assert.strictEqual(thin.filter((c) => !c.includes("stub")).length + thin.filter((c) => c.includes("stub")).length / 2, d.arrows.filter((x) => x.change === "removed").length);
      assert.strictEqual(svg.includes("suiren-removed"), d.steps.some((s) => s.change === "removed") || d.lanes.some((l) => l.change === "removed"));
      assert.deepStrictEqual(svgProblems(svg), []);
    }
    // None of it in a drawing of one version
    const plain = render(NEW, { theme: "auto", interactive: true });
    assert.doesNotMatch(plain, /suiren-change|suiren-removed|suiren-edge-removed|line-through/);
  });

  it("marks each part as the decision says: the sample's parts, one by one", () => {
    const svg = renderDiff(OLD, NEW, { idPrefix: "d" });
    const group = (id) => new RegExp(`data-id="${id.replace("?", "\\?")}"[^>]*>([\\s\\S]*?)\\n  </g>`).exec(svg)[1];
    // A removed step: hollow (no shadow), dashed, struck through, with "−"
    const removed = group("P:Check budget");
    assert.match(removed, /class="suiren-node suiren-removed"[^>]*stroke-dasharray="5 3"/);
    assert.doesNotMatch(removed, /suiren-node-shadow/);
    assert.match(removed, /text-decoration="line-through"/);
    assert.match(removed, /suiren-change-removed/);
    // An added decision and a changed step: their badge, nothing else of a removed one
    assert.match(group("F:Second?"), /suiren-change-added/);
    assert.match(group("R:Write"), /suiren-change-changed/);
    for (const id of ["F:Second?", "R:Write"]) assert.doesNotMatch(group(id), /suiren-removed|line-through|stroke-dasharray/);
    // A step that did not change has no badge, and keeps its shadow
    assert.doesNotMatch(group("P:Order"), /suiren-change/);
    assert.match(group("P:Order"), /suiren-node-shadow/);
    // A removed arrow: half as wide, its label struck through; the badges of arrows over the lines
    assert.match(svg, /class="suiren-edge suiren-edge-removed" d="[^"]*" fill="none" stroke="#59636e" stroke-width="0.75"/);
    assert.match(svg, /class="suiren-edge-label"[^>]*text-decoration="line-through"[^>]*>yes</);
    assert.match(svg, /<g class="suiren-changes">/);
    // The added lane: a badge on its rule
    assert.match(svg, /<text class="suiren-lane-title"[^>]*>Finance<\/text>\n  <g class="suiren-change suiren-change-added"/);
    // The legend names the three marks
    assert.match(svg, /<text class="suiren-legend-text"[^>]*>added<\/text>[\s\S]*>removed<\/text>[\s\S]*>changed<\/text>/);
  });

  it("draws a removed lane, start, end, and bar hollow and dashed", () => {
    const svg = renderDiff("A = One\nB = Gone\nA: (S) --> A: [= Fork =] --> B: X --> A: ((E))\nA: [= Fork =] --> A: Y --> A: ((E))", "A = One\nA: Y");
    assert.match(svg, /<rect class="suiren-lane-tab suiren-removed"[^>]*stroke-dasharray="5 3"/);
    assert.match(svg, /<text class="suiren-lane-title"[^>]*text-decoration="line-through"[^>]*>Gone</);
    assert.match(svg, /<rect class="suiren-node suiren-start suiren-removed"[^>]*fill="#ffffff"/);
    assert.match(svg, /<rect class="suiren-terminal-ring suiren-removed"[^>]*stroke="#1f2328"[^>]*stroke-dasharray/);
    assert.match(svg, /<rect class="suiren-node suiren-parallel suiren-removed"[^>]*fill="#ffffff" stroke="#1f2328"/);
    // The text of a removed start is in the ink of other steps, not on a dark fill
    assert.match(svg, /<text class="suiren-node-label" [^>]*fill="#1f2328" text-decoration="line-through"[^>]*>S</);
    assert.doesNotMatch(svg, /suiren-node-shadow[^>]*\/>\n {2}<rect class="suiren-node suiren-start suiren-removed"/);
    // Horizontal lanes: the badge beside the name, on its rule
    const across = renderDiff("A = One\nB = Gone\nA: X --> B: Y", "A = One\nA: X", { orientation: "horizontal" });
    assert.match(across, /<rect class="suiren-lane-tab suiren-removed" x="[\d.]+" y="[\d.]+" width="4"/);
  });

  it("puts a step's badge on its outline at the upper left, by shape, with the sign of its change", () => {
    const older = "A = L\nB = M\nA: Keep";
    const newer = "A = L\nB = M\nA: (Go) --> A: [= Fork =] --> A: <Ok?> --> A: Step --> A: [(Store)] \nA: [= Fork =] --> B: Other --> A: ((End))\nA: Step --> A: ((End))\nA: Keep";
    const result = layout(unitedDiagram(older, newer));
    const svg = renderDiff(older, newer);
    const badgeOf = (id) => {
      const group = new RegExp(`data-id="${id.replace(/[?()[\]]/g, "\\$&")}"[^>]*>([\\s\\S]*?)\\n  </g>`).exec(svg)[1];
      const m = /<g class="suiren-change suiren-change-(\w+)" aria-hidden="true">\n\s*<circle cx="([\d.-]+)" cy="([\d.-]+)" r="7"[^>]*\/>\n\s*<path d="([^"]*)"/.exec(group);
      return { change: m[1], x: Number(m[2]), y: Number(m[3]), d: m[4] };
    };
    const node = (id) => result.nodes.find((n) => n.id === id);
    const near = (b, x, y) => assert.ok(Math.abs(b.x - x) < 0.01 && Math.abs(b.y - y) < 0.01, `${b.x},${b.y} is not ${x},${y}`);
    for (const id of ["A:Step", "B:Other"]) near(badgeOf(id), node(id).x - node(id).width / 2, node(id).y - node(id).height / 2);
    const d = node("A:Ok?");
    near(badgeOf("A:Ok?"), d.x - 0.3 * (d.width / 2), d.y - 0.7 * (d.height / 2));
    for (const id of ["A:Go", "A:End"]) {
      const n = node(id);
      near(badgeOf(id), n.x - n.width / 2 + n.height / 2 - (n.height / 2) * Math.SQRT1_2, n.y - (n.height / 2) * Math.SQRT1_2);
    }
    const bar = node("A:Fork");
    near(badgeOf("A:Fork"), bar.x - bar.width / 2, bar.y);
    const store = node("A:Store");
    near(badgeOf("A:Store"), store.x - store.width / 2, store.y - store.height / 2 + Math.min(6, store.height / 4));
    // "+" is two strokes, "−" one, "~" a curve
    assert.match(badgeOf("A:Step").d, /^M [\d.-]+ [\d.-]+ L [\d.-]+ [\d.-]+ M [\d.-]+ [\d.-]+ L [\d.-]+ [\d.-]+$/);
    const removed = renderDiff("A = L\nA: X --> A: Y", "A = L\nA: X");
    assert.match(removed, /suiren-change-removed" aria-hidden="true">\n\s*<circle[^>]*\/>\n\s*<path d="M [\d.-]+ [\d.-]+ L [\d.-]+ [\d.-]+"/);
    const changed = renderDiff("A = L\nA: X", "A = L\nA: <X>");
    assert.match(changed, /suiren-change-changed" aria-hidden="true">\n\s*<circle[^>]*\/>\n\s*<path d="M [\d.-]+ [\d.-]+ Q [\d.-]+ [\d.-]+ [\d.-]+ [\d.-]+ T [\d.-]+ [\d.-]+"/);
  });

  it("puts the badge of a connector (DD-049) on the stub out of its source", () => {
    const chain = `swimlane screen\nA = L\n${Array.from({ length: 12 }, (_, i) => `A: S${i + 1}`).join(" --> ")}`;
    const edge = layout(unitedDiagram(chain, `${chain}\nA: S1 --> A: S12`)).edges.find((e) => e.change);
    assert.strictEqual(edge.connector, true);
    const svg = renderDiff(chain, `${chain}\nA: S1 --> A: S12`);
    const [x, y] = /<g class="suiren-changes">\n\s*<g[^>]*>\n\s*<circle cx="([\d.]+)" cy="([\d.]+)"/.exec(svg).slice(1).map(Number);
    assert.ok(Math.abs(x - edge.from.x) + Math.abs(y - edge.from.y) <= 18, `${x},${y} from ${edge.from.x},${edge.from.y}`);
    assert.match(svg, /suiren-connector-stub/);
  });

  it("keeps a diagram's own marks (DD-080) apart from its badges", () => {
    const svg = renderDiff("A = L\nA: X --> A: Y\nmark A: Y", "A = L\nA: X --> A: Y --> A: Z\nmark A: Y\nmark A: Z");
    assert.match(svg, /data-id="A:Y"[^>]*>\n[\s\S]*?suiren-marked/);
    assert.doesNotMatch(/data-id="A:Y"[^>]*>([\s\S]*?)\n {2}<\/g>/.exec(svg)[1], /suiren-change/);
    assert.match(/data-id="A:Z"[^>]*>([\s\S]*?)\n {2}<\/g>/.exec(svg)[1], /suiren-marked[\s\S]*suiren-change-added/);
  });

  it("follows the reader: a rule for each mark in the dark and under forced colors", () => {
    const svg = renderDiff("A = One\nB = Gone\nA: (S) --> B: X --> A: ((E))", "A = Uno\nA: (S) --> A: W --> A: ((E))", { theme: "auto" });
    const forced = /@media \(forced-colors: active\) \{([\s\S]*?)\n {4}\}/.exec(svg)[1];
    assert.match(forced, /\.suiren-change circle \{ fill: CanvasText; \}/);
    assert.match(forced, /\.suiren-change path \{ stroke: Canvas; \}/);
    assert.match(forced, /\.suiren-node\.suiren-removed \{ fill: Canvas; \}/);
    assert.match(forced, /\.suiren-terminal-ring\.suiren-removed \{ stroke: CanvasText; \}/);
    assert.match(forced, /\.suiren-lane-tab\.suiren-removed \{ fill: Canvas; stroke: CanvasText; \}/);
    const dark = /@media \(prefers-color-scheme: dark\) \{([\s\S]*?)\n {4}\}/.exec(svg)[1];
    assert.match(dark, /\.suiren-change circle \{ fill: #d1d9e0; \}/);
    // The dark theme draws the marks in its own colors
    assert.match(renderDiff("A = L\nA: X", "A = L\nA: X --> A: Y", { theme: "dark" }), /<circle cx="[\d.]+" cy="[\d.]+" r="7" fill="#d1d9e0" \/>/);
    // No rules for marks in a drawing without them
    assert.doesNotMatch(render("A = L\nA: X", { theme: "auto" }), /suiren-change|suiren-removed/);
  });

  it("keeps the badges of arrows off the steps and the labels, and apart", () => {
    for (const { old, now } of [{ old: OLD, now: NEW }, ...samples()]) {
      const svg = renderDiff(old, now);
      const result = layout(unitedDiagram(old, now));
      const centers = [...svg.matchAll(/<g class="suiren-changes">([\s\S]*?)\n {2}<\/g>\n/g)].flatMap((m) => [...m[1].matchAll(/<circle cx="([\d.-]+)" cy="([\d.-]+)"/g)].map((c) => ({ x: Number(c[1]), y: Number(c[2]) })));
      assert.strictEqual(centers.length, result.edges.filter((e) => e.change).length);
      for (const p of centers) {
        for (const n of result.nodes) assert.ok(Math.abs(p.x - n.x) >= n.width / 2 + 7 || Math.abs(p.y - n.y) >= n.height / 2 + 7, `badge at ${p.x},${p.y} on ${n.id}`);
        for (const e of result.edges.filter((e) => e.labelBox)) {
          const b = e.labelBox;
          assert.ok(p.x + 7 <= b.x || p.x - 7 >= b.x + b.width || p.y + 7 <= b.y || p.y - 7 >= b.y + b.height, `badge at ${p.x},${p.y} on a label`);
        }
      }
      for (let i = 0; i < centers.length; i++) for (let j = i + 1; j < centers.length; j++) assert.ok(Math.hypot(centers[i].x - centers[j].x, centers[i].y - centers[j].y) >= 16);
      // and off the lines of other arrows: on the purchase approval, the added "no" of the second approval beside the "no" it joins
      const pieces = result.edges.map((e) => [e.from, ...e.waypoints, e.to]);
      const near = (p, pts) => pts.slice(1).some((b, k) => {
        const a = pts[k];
        const dx = Math.max(Math.min(a.x, b.x) - p.x, 0, p.x - Math.max(a.x, b.x));
        const dy = Math.max(Math.min(a.y, b.y) - p.y, 0, p.y - Math.max(a.y, b.y));
        return Math.hypot(dx, dy) <= 8;
      });
      for (const p of centers) assert.ok(pieces.filter((pts) => near(p, pts)).length <= 1, `badge at ${p.x},${p.y} on two lines`);
    }
  });
});

describe("the badges of arrows on random pairs (DD-090)", () => {
  it("stand off steps and labels, and off the lines of other arrows where a place is free: within a budget of those that cannot", () => {
    let onTwo = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const { source } = richDiagram(seed, { notes: true, marks: true });
      for (const [a, b] of [[source, damaged(source, seed)], [damaged(source, seed), source]]) {
        let svg;
        try {
          svg = renderDiff(a, b);
        } catch {
          continue;
        }
        const result = layout(unitedDiagram(a, b));
        const centers = [...svg.matchAll(/<g class="suiren-changes">([\s\S]*?)\n {2}<\/g>\n/g)].flatMap((m) => [...m[1].matchAll(/<circle cx="([\d.-]+)" cy="([\d.-]+)"/g)].map((c) => ({ x: Number(c[1]), y: Number(c[2]) })));
        const pieces = result.edges.filter((e) => !e.connector).map((e) => [e.from, ...e.waypoints, e.to]);
        const near = (p, pts) =>
          pts.slice(1).some((q, k) => {
            const r = pts[k];
            return Math.hypot(Math.max(Math.min(r.x, q.x) - p.x, 0, p.x - Math.max(r.x, q.x)), Math.max(Math.min(r.y, q.y) - p.y, 0, p.y - Math.max(r.y, q.y))) <= 8;
          });
        onTwo += centers.filter((p) => pieces.filter((pts) => near(p, pts)).length > 1).length;
        // and never over a step or a label there
        const over = (p, b) => !(p.x + 7 <= b.x || p.x - 7 >= b.x + b.width || p.y + 7 <= b.y || p.y - 7 >= b.y + b.height);
        const boxes = [...result.nodes.map((n) => ({ x: n.x - n.width / 2, y: n.y - n.height / 2, width: n.width, height: n.height })), ...result.edges.flatMap((e) => (e.labelBox ? [e.labelBox] : []))];
        for (const p of centers) assert.ok(!boxes.some((box) => over(p, box)), `seed ${seed}: a badge at ${p.x},${p.y} over a step or a label`);
      }
    }
    // Five of them have no free place on their own line (crossings and shared trunks all along); without the search, eight
    assert.ok(onTwo <= 5, `${onTwo} badges on two lines`);
  });
});

describe("the accessible text of a difference (DD-090)", () => {
  it("says what was added, removed, and changed, in English and Japanese", () => {
    const en = renderDiff(OLD, NEW, { interactive: true });
    assert.match(en, /<title id="[^"]+">Changes to Purchase<\/title>/);
    assert.match(en, /Added 1 lane: Finance\. Added 1 step: Second\? Added 3 arrows\. Removed 1 step: Check budget\. Removed 2 arrows\. Changed 1 step: Write\.<\/desc>/);
    assert.match(en, /<desc id="[^"]+">Removed\. Lane: Purchasing\. /);
    assert.match(en, /<desc id="[^"]+">Added\. Lane: Finance\. /);
    assert.match(en, /<desc id="[^"]+">Changed\. Lane: Requester\. /);
    assert.match(en, /Goes to: R: Closed|Goes to: [^.]*Second\? if yes, by an added arrow/);
    assert.match(en, /Check budget if yes, by a removed arrow/);
    const ja = renderDiff(OLD, NEW, { interactive: true, locale: "ja" });
    assert.match(ja, /<title id="[^"]+">「Purchase」の変更点<\/title>/);
    assert.match(ja, /追加：1 レーン（「Finance」）、1 ステップ（「Second\?」）、矢印 3 本。削除：1 ステップ（「Check budget」）、矢印 2 本。変更：1 ステップ（「Write」）。<\/desc>/);
    assert.match(ja, /<desc id="[^"]+">削除。レーン「Purchasing」。/);
    assert.match(ja, /「yes」の場合は「Second\?」（追加された矢印）/);
    assert.match(ja, /「yes」の場合は「Check budget」（削除された矢印）/);
    assert.match(ja, /<text class="suiren-legend-text"[^>]*>追加<\/text>[\s\S]*>削除<\/text>[\s\S]*>変更<\/text>/);
    // Without a title line: the default name, or the option
    assert.match(renderDiff("A = L\nA: X", "A = L\nA: Y"), /<title id="[^"]+">Changes to Swimlane diagram<\/title>/);
    assert.match(renderDiff("A = L\nA: X", "A = L\nA: Y", { title: "flow" }), /<title id="[^"]+">Changes to flow<\/title>/);
  });
});

describe("the text of the changes (DD-090)", () => {
  it("counts the changes, then gives each with its place, then what is not drawn", () => {
    const d = diffDiagrams(OLD, NEW.replace("title Purchase", "title Purchase 2"));
    assert.strictEqual(
      diffText(d, { oldName: "a.swim", newName: "b.swim" }),
      [
        "9 changes: 1 lane added, 1 step added, 1 step removed, 1 step changed, 3 arrows added, 2 arrows removed.",
        "b.swim:5:1: added lane F (Finance)",
        "b.swim:7:15: changed step R: Write (note)",
        "a.swim:8:24: removed step P: Check budget",
        "b.swim:9:24: added step F: Second?",
        "a.swim:8:1: removed arrow M: Approve? --yes--> P: Check budget",
        "a.swim:8:24: removed arrow P: Check budget --> P: Order",
        "b.swim:9:1: added arrow M: Approve? --yes--> F: Second?",
        "b.swim:10:1: added arrow F: Second? --no--> R: Closed",
        "b.swim:11:1: added arrow F: Second? --yes--> P: Order",
        'title changed: "Purchase" → "Purchase 2"',
      ].join("\n")
    );
    assert.strictEqual(diffText(diffDiagrams(OLD, OLD)), "No changes.");
    assert.strictEqual(diffText(diffDiagrams(OLD, OLD), { locale: "ja" }), "変更はありません。");
    assert.strictEqual(diffText(diffDiagrams("A = L\nA: X", "swimlane horizontal\nA = L\nA: X")), "No changes to lanes, steps, or arrows.\norientation changed: vertical → horizontal");
    assert.throws(() => diffText(d, { locale: "fr" }), RangeError);
  });

  it("writes each kind of change in both languages", () => {
    const a = "swimlane\ntitle T\nA = One\nB = Two\ngroup A, B = G\nlegend ..> = Info\nphase P\nA: X --> A: Y\nA: Y ..> B: Z\nlink A: X = x.svg";
    const b = "swimlane screen numbered\nA = Uno\nB = Two\nC = Three\ngroup A, B, C = G\nphase Q\nA: <X> <--> A: Y\nA: Y --- B: Z\nmark A: X\nnote A: Y = Why";
    const text = (locale) => diffText(diffDiagrams(a, b), { locale }).split("\n").map((line) => line.replace(/^(old|new):\d+:\d+: /, ""));
    assert.deepStrictEqual(text("en"), [
      "8 changes: 1 lane added, 1 lane changed, 2 steps changed, 2 arrows added, 2 arrows removed.",
      "changed lane A (One → Uno)",
      "added lane C (Three)",
      "changed step A: X (shape: normal → decision; link; mark)",
      "changed step A: Y (note)",
      "removed arrow A: X --> A: Y",
      "removed arrow A: Y ..> B: Z",
      "added arrow A: X <--> A: Y",
      "added arrow A: Y --- B: Z",
      'title removed: "T"',
      "phase added: Q",
      "phase removed: P",
      "step A: X moved from phase P to phase Q",
      "step A: Y moved from phase P to phase Q",
      "step B: Z moved from phase P to phase Q",
      "group changed: G (A, B → A, B, C)",
      "legend removed: ..> Info",
      "mode changed: document → screen",
      "steps numbered now",
    ]);
    assert.deepStrictEqual(text("ja"), [
      "変更 8 件：レーン追加 1、レーン変更 1、ステップ変更 2、矢印追加 2、矢印削除 2。",
      "レーン変更：A（One → Uno）",
      "レーン追加：C（Three）",
      "ステップ変更：A: X（形 normal → decision、リンク、強調）",
      "ステップ変更：A: Y（注記）",
      "矢印削除：A: X --> A: Y",
      "矢印削除：A: Y ..> B: Z",
      "矢印追加：A: X <--> A: Y",
      "矢印追加：A: Y --- B: Z",
      "タイトル削除：「T」",
      "フェーズ追加：Q",
      "フェーズ削除：P",
      "ステップ「A: X」のフェーズ：P → Q",
      "ステップ「A: Y」のフェーズ：P → Q",
      "ステップ「B: Z」のフェーズ：P → Q",
      "グループ変更：G（A, B → A, B, C）",
      "凡例削除：..> Info",
      "モード変更：document → screen",
      "番号付けを追加",
    ]);
    const back = (locale) => diffText(diffDiagrams(b, a), { locale }).split("\n").map((line) => line.replace(/^(old|new):\d+:\d+: /, ""));
    assert.ok(back("en").includes('title added: "T"') && back("en").includes("steps no longer numbered") && back("en").includes("removed lane C (Three)") && back("en").includes("legend added: ..> Info"));
    assert.ok(back("ja").includes("タイトル追加：「T」") && back("ja").includes("番号付けを削除") && back("ja").includes("凡例追加：..> Info"));
    assert.ok(text("en").includes("step A: X moved from phase P to phase Q"));
    assert.deepStrictEqual(diffText(diffDiagrams("A = L\nA: X", "A = L\nphase P\nA: X")).split("\n").slice(1), ["phase added: P", "step A: X moved from no phase to phase P"]);
    assert.deepStrictEqual(diffText(diffDiagrams("A = L\nphase P\nA: X", "A = L\nA: X"), { locale: "ja" }).split("\n").slice(1), ["フェーズ削除：P", "ステップ「A: X」のフェーズ：P → なし"]);
    assert.ok(diffText(diffDiagrams("A = L\nA: X", "swimlane horizontal\nA = L\nA: X"), { locale: "ja" }).endsWith("向き変更：vertical → horizontal"));
    assert.ok(diffText(diffDiagrams("A = L\nA: X", "A = L\nB = M\nA: X ==x==> B: Y\nA: X <..> B: Y"), { locale: "en" }).includes("added arrow A: X ==x==> B: Y"));
  });
});

describe("a step across lanes (DD-124)", () => {
  const OLD = "swimlane\nS = Sales\nL = Legal\nC = Customer\nS: Draft --> S+L: Review --> C: Sign\n";
  const WIDER = OLD.replace("S+L: Review", "S+L+C: Review");
  const ONE = OLD.replace("S+L: Review", "S: Review");

  it("is one changed step when it gains or loses a lane, with its lanes before and now", () => {
    for (const [a, b, before, now] of [[OLD, WIDER, ["S", "L"], ["S", "L", "C"]], [OLD, ONE, ["S", "L"], ["S"]], [ONE, OLD, ["S"], ["S", "L"]]]) {
      const diff = diffDiagrams(a, b);
      assert.strictEqual(diff.steps.length, 1);
      assert.deepStrictEqual(diff.arrows, []);
      const [step] = diff.steps;
      assert.strictEqual(step.change, "changed");
      assert.deepStrictEqual(step.aspects, ["lanes"]);
      assert.deepStrictEqual([step.oldLanes, step.lanes], [before, now]);
    }
  });

  it("says so in English and in Japanese", () => {
    const diff = diffDiagrams(OLD, WIDER);
    assert.match(diffText(diff), /changed step S\+L\+C: Review \(lanes: S\+L → S\+L\+C\)/);
    assert.match(diffText(diff, { locale: "ja" }), /ステップ変更：S\+L\+C: Review（レーン S\+L → S\+L\+C）/);
  });

  it("names it with all its lanes in an arrow, a removed step and a move to another phase", () => {
    const arrow = diffDiagrams(OLD, OLD + "S+L: Review --> S: Draft\n");
    assert.deepStrictEqual([arrow.arrows[0].fromLanes, arrow.arrows[0].toLanes], [["S", "L"], undefined]);
    assert.match(diffText(arrow), /added arrow S\+L: Review --> S: Draft/);
    const removed = diffDiagrams(OLD, "swimlane\nS = Sales\nL = Legal\nC = Customer\nS: Draft --> C: Sign\n");
    assert.deepStrictEqual(removed.steps.map((d) => [d.change, d.lanes]), [["removed", ["S", "L"]]]);
    assert.match(diffText(removed), /removed step S\+L: Review/);
    assert.match(diffText(removed), /removed arrow S: Draft --> S\+L: Review/);
    const phased = diffDiagrams(OLD, OLD.replace("S: Draft --> S+L: Review", "S: Draft\nphase Check\nS: Draft --> S+L: Review"));
    assert.match(diffText(phased), /step S\+L: Review moved from no phase to phase Check/);
  });

  it("is no change when only the order of its written lanes or an alias changes", () => {
    assert.ok(diffDiagrams(OLD, OLD.replace("S+L: Review", "S+ L: Review")).same);
    const renamed = OLD.replaceAll("L = Legal", "J = Legal").replace("S+L:", "S+J:");
    assert.deepStrictEqual(diffDiagrams(OLD, renamed).steps, []);
  });

  it("is no change when its lanes are only defined in another order, with ids and without, also when the alias of one changes (DD-104)", () => {
    const exchanged = (text) => text.replace("S = Sales\nL = Legal\n", "L = Legal\nS = Sales\n");
    const ids = OLD.replace("swimlane\n", "swimlane\nids 3\n").replace("S: Draft", "S@1: Draft").replace("S+L: Review", "S+L@2: Review").replace("C: Sign", "C@3: Sign");
    for (const old of [OLD, ids]) {
      const diff = diffDiagrams(old, exchanged(old));
      assert.deepStrictEqual([diff.same, diff.steps, diff.arrows, diff.other], [true, [], [], []]);
      assert.strictEqual(renderDiff(old, exchanged(old)), renderDiff(exchanged(old), exchanged(old)));
      const aliased = exchanged(old).replace("L = Legal", "J = Legal").replace("S+L", "S+J");
      assert.deepStrictEqual(diffDiagrams(old, aliased).steps, []);
    }
    // What did change is told alone: a name, a lane more, each version's lanes in its own order
    const renamed = diffDiagrams(ids, exchanged(ids).replace("Review", "Read"));
    assert.deepStrictEqual(renamed.steps.map((d) => [d.aspects, d.lanes, d.oldLanes]), [[["name"], ["L", "S"], undefined]]);
    const wider = diffDiagrams(OLD, exchanged(WIDER));
    assert.deepStrictEqual(wider.steps.map((d) => [d.aspects, d.oldLanes, d.lanes]), [[["lanes"], ["S", "L"], ["L", "S", "C"]]]);
  });

  it("names a removed one with all its lanes as the old version writes them, also when the alias of one of them changes, with ids and without", () => {
    const withIds = (text) => `${text.replace("swimlane\n", "swimlane\nids 3\n").replace("S: Draft", "S@1: Draft").replace("S+L: Review", "S+L@2: Review").replace("C: Sign", "C@3: Sign")}`;
    const gone = (text) => text.replace(/ --> S\+L(@2)?: Review/, "");
    for (const [old, column] of [[OLD, 14], [withIds(OLD), 16]]) {
      const line = old === OLD ? 5 : 6;
      for (const [now, alias] of [
        [gone(old).replace("S = Sales", "T = Sales").replace(/^S(@1)?: Draft/m, "T$1: Draft"), "lane alias changed: Sales (S → T)"],
        [gone(old).replace("L = Legal", "J = Legal"), "lane alias changed: Legal (L → J)"],
      ]) {
        const diff = diffDiagrams(old, now);
        const own = now.includes("T = Sales") ? "T" : "S";
        assert.deepStrictEqual(diff.steps.map((d) => [d.change, d.id, d.lane, d.lanes]), [["removed", "S:Review", "S", ["S", "L"]]]);
        assert.deepStrictEqual(diffText(diff).split("\n").slice(1), [
          `old:${line}:${column}: removed step S+L: Review`,
          `old:${line}:1: removed arrow S: Draft --> S+L: Review`,
          `old:${line}:${column}: removed arrow S+L: Review --> C: Sign`,
          `new:${line}:1: added arrow ${own}: Draft --> C: Sign`,
          alias,
        ]);
      }
    }
  });

  it("draws a removed one whose lanes are defined in another order now as one box over them, clear of the steps that stay", () => {
    for (const first of ["swimlane", "swimlane horizontal"]) {
      const old = `${first}\nS = Sales\nL = Legal\nS: Draft\nS+L: Meet\n`;
      const now = `${first}\nL = Legal\nS = Sales\nS: Draft\n`;
      const drawn = layout(unitedDiagram(old, now));
      const [meet, draft] = ["S:Meet", "S:Draft"].map((id) => drawn.nodes.find((n) => n.id === id));
      assert.deepStrictEqual([meet.change, meet.lanes, meet.parts], ["removed", ["L", "S"], undefined]);
      const [along, across, reach, depth] = first === "swimlane" ? ["x", "y", "width", "height"] : ["y", "x", "height", "width"];
      for (const lane of drawn.lanes) assert.ok(Math.abs(lane[along] + lane[reach] / 2 - meet[along]) < meet[reach] / 2, `over ${lane.alias}`);
      assert.ok(Math.abs(meet[across] - draft[across]) >= (meet[depth] + draft[depth]) / 2, "clear of the step that stays");
      assert.strictEqual(renderDiff(old, now).match(/class="suiren-node-group suiren-span"/g).length, 1);
      // The data and the text name it as the old version writes it
      assert.deepStrictEqual(diffDiagrams(old, now).steps.map((d) => d.lanes), [["S", "L"]]);
      // With a lane between them now, a box over each and the tie, as for any step across lanes that are not neighbours
      const apart = layout(unitedDiagram(old, now.replace("S = Sales\n", "C = Customer\nS = Sales\n") + "C: Ask\n")).nodes.find((n) => n.id === "S:Meet");
      assert.deepStrictEqual([apart.lanes, apart.parts.length, apart.joins.length], [["L", "S"], 2, 1]);
      assert.ok(apart.joins[0][reach] > 0, "the tie has a length");
    }
  });

  it("puts the lanes of a removed one in the drawing's order also among removed and renamed lanes", () => {
    const old = "S = Sales\nL = Legal\nC = Customer\nS: Draft\nS+L+C: Meet\n";
    const lanes = (now) => {
      const union = unitedDiagram(old, now);
      const step = union.nodes.find((n) => n.change === "removed");
      assert.deepStrictEqual(step.lanes, union.lanes.map((l) => l.alias).filter((alias) => step.lanes.includes(alias)));
      return step.lanes;
    };
    assert.deepStrictEqual(lanes("C = Customer\nS = Sales\nS: Draft\n"), ["C", "S", "L"]);
    assert.deepStrictEqual(lanes("J = Legal\nC = Customer\nS = Sales\nS: Draft\n"), ["J", "C", "S"]);
  });

  it("draws the changed step over its new lanes in the union, marked changed", () => {
    const svg = renderDiff(OLD, WIDER);
    const group = /<g class="suiren-node-group suiren-span"[^>]*data-lanes="S L C"[^>]*>([\s\S]*?)\n  <\/g>/.exec(svg);
    assert.ok(group, "the box covers the three lanes");
    assert.match(group[1], /suiren-change-changed/);
  });

  it("keeps a removed lane out of the lanes of a step across lanes in the union", () => {
    const old = "swimlane\nS = Sales\nX = Gone\nL = Legal\nS: Draft --> X: Wait --> L: Review\n";
    const now = "swimlane\nS = Sales\nL = Legal\nS: Draft --> S+L: Review\n";
    const union = unitedDiagram(old, now);
    const order = union.lanes.map((l) => l.alias);
    assert.strictEqual(Math.abs(order.indexOf("S") - order.indexOf("L")), 1, order.join(" "));
    assert.ok(order.includes("X"));
  });
});

describe("the difference of two versions with ids (DD-130)", () => {
  const LANES = "ids 5\nS = Sales\nW = Warehouse\n";
  const FLOW = `${LANES}S@1: Receive --> S@2: Check --ok--> W@3: Ship\nS@2: Check --no--> S@1: Receive\n`;
  const words = (a, b, options) => diffText(diffDiagrams(a, b), options).split("\n");

  it("takes a renamed step for the same step: one change with both names, and none of its arrows", () => {
    const now = FLOW.replaceAll("Check", "Check stock");
    const d = diffDiagrams(FLOW, now);
    assert.deepStrictEqual(d, {
      same: false,
      lanes: [],
      steps: [{ change: "changed", id: "S:Check stock", lane: "S", name: "Check stock", type: "normal", oldName: "Check", aspects: ["name"], place: { version: "new", line: 4, column: 18 } }],
      arrows: [],
      other: [],
    });
    assert.deepStrictEqual(words(FLOW, now), ["1 change: 1 step changed.", "new:4:18: changed step S: Check stock (name: Check → Check stock)"]);
    assert.deepStrictEqual(words(FLOW, now, { locale: "ja" }), ["変更 1 件：ステップ変更 1。", "new:4:18: ステップ変更：S: Check stock（名前 Check → Check stock）"]);
  });

  it("tells another lane, both at once, and what else changed as one change; an arrow that changed beside them stays one", () => {
    assert.deepStrictEqual(words(FLOW, FLOW.replaceAll("S@2:", "W@2:")).slice(1), ["new:4:18: changed step W: Check (lane: S → W)"]);
    const both = FLOW.replaceAll("S@2: Check", "W@2: <Stock?>").replace("--ok-->", "--yes-->");
    assert.deepStrictEqual(words(FLOW, both), [
      "3 changes: 1 step changed, 1 arrow added, 1 arrow removed.",
      "new:4:18: changed step W: Stock? (name: Check → Stock?; shape: normal → decision; lane: S → W)",
      "old:4:18: removed arrow S: Check --ok--> W: Ship",
      "new:4:18: added arrow W: Stock? --yes--> W: Ship",
    ]);
    assert.ok(words(FLOW, both, { locale: "ja" })[1].endsWith("ステップ変更：W: Stock?（名前 Check → Stock?、形 normal → decision、レーン S → W）"));
    const [step] = diffDiagrams(FLOW, both).steps;
    assert.deepStrictEqual([step.oldName, step.oldLanes, step.lanes], ["Check", ["S"], ["W"]]);
    assert.deepStrictEqual(words(FLOW, FLOW.replaceAll("S@2: Check", "S+W@2: Check")).slice(1), ["new:4:18: changed step S+W: Check (lanes: S → S+W)"]);
  });

  it("follows a step whose lane is gone or has another alias, and a renamed step into another phase", () => {
    assert.deepStrictEqual(words(FLOW, FLOW.replaceAll("W = W", "V = W").replaceAll("W@", "V@")), ["No changes to lanes, steps, or arrows.", "lane alias changed: Warehouse (W → V)"]);
    assert.deepStrictEqual(words(FLOW, FLOW.replace("W = Warehouse", "X = Store").replaceAll("W@", "X@")), [
      "3 changes: 1 lane added, 1 lane removed, 1 step changed.",
      "old:3:1: removed lane W (Warehouse)",
      "new:3:1: added lane X (Store)",
      "new:4:37: changed step X: Ship (lane: W → X)",
    ]);
    assert.ok(words(FLOW, `${FLOW.replace("Ship", "Send")}phase Out\n@3\n`).includes("step W: Send moved from no phase to phase Out"));
  });

  it("matches by the id alone, also when names are exchanged or an id is given to another step", () => {
    const old = `${LANES}S@1: A --> S@2: B`;
    assert.deepStrictEqual(brief(diffDiagrams(old, `${LANES}S@1: B --> S@2: A`)), { lanes: [], steps: ["changed S:B (name)", "changed S:A (name)"], arrows: [] });
    assert.deepStrictEqual(brief(diffDiagrams(old, `${LANES}S@1: A --> S@2: Something else`)), { lanes: [], steps: ["changed S:Something else (name)"], arrows: [] });
  });

  it("keeps two steps apart when a step takes the name of one that is gone", () => {
    const old = `${LANES}S@1: A --> S@2: B --> W@3: C`;
    const now = `${LANES}S@1: B --> W@3: C`;
    assert.deepStrictEqual(words(old, now), [
      "5 changes: 1 step removed, 1 step changed, 1 arrow added, 2 arrows removed.",
      "new:4:1: changed step S: B (name: A → B)",
      "old:4:12: removed step S: B",
      "old:4:1: removed arrow S: A --> S: B",
      "old:4:12: removed arrow S: B --> W: C",
      "new:4:1: added arrow S: B --> W: C",
    ]);
    const united = unitedDiagram(old, now);
    assert.strictEqual(new Set(united.nodes.map((n) => n.id)).size, 3);
    assert.deepStrictEqual(checkLayout(layout(united), {}, united), []);
    assert.deepStrictEqual(svgProblems(renderDiff(old, now, { interactive: true })), []);
  });

  it("matches a step without an id, or with an id that the other text does not have, by its lane and name", () => {
    assert.ok(diffDiagrams(FLOW, FLOW.replaceAll("S@2:", "S:")).same);
    assert.ok(diffDiagrams(FLOW, FLOW.replaceAll("S@2:", "S@4:")).same);
    assert.deepStrictEqual(brief(diffDiagrams(FLOW, FLOW.replaceAll("S@1: Receive", "S: Take"))).steps, ["removed S:Receive", "added S:Take"]);
  });

  it("says the same as before where a text has no ids", () => {
    const bare = (d) => JSON.parse(JSON.stringify(d, (key, value) => (key === "place" ? undefined : value)));
    for (const { name, old, now } of [{ name: "own", old: OLD, now: NEW }, ...samples()]) {
      const names = bare(diffDiagrams(old, now));
      for (const [a, b] of [[writeIds(old, "add"), now], [old, writeIds(now, "short")]]) {
        assert.deepStrictEqual(bare(diffDiagrams(a, b)), names, name);
        assert.ok(renderDiff(a, b) === renderDiff(old, now), name);
      }
    }
  });

  it("draws the renamed step once, marked as changed, with its old name in the accessible text", () => {
    const now = FLOW.replaceAll("Check", "Check stock");
    const svg = renderDiff(FLOW, now, { interactive: true });
    // One on the step, one in the legend
    assert.strictEqual(badges(svg, "changed"), 2);
    assert.strictEqual(badges(svg, "added") + badges(svg, "removed"), 0);
    assert.match(svg, /Changed 1 step: Check stock, before: Check\.<\/desc>/);
    assert.match(svg, /<desc id="[^"]+">Changed\. Name before: Check\. Lane: Sales\. /);
    const ja = renderDiff(FLOW, now, { interactive: true, locale: "ja" });
    assert.match(ja, /変更：1 ステップ（「Check stock」、変更前は「Check」）。<\/desc>/);
    assert.match(ja, /<desc id="[^"]+">変更。変更前の名前「Check」。レーン「Sales」。/);
    // Nothing else tells it from the new version's drawing with one mark
    assert.deepStrictEqual(layout(unitedDiagram(FLOW, now)).nodes.map((n) => [n.x, n.y, n.width]), layout(parse(now)).nodes.map((n) => [n.x, n.y, n.width]));
  });

  it("finds one change for any one step renamed in a random diagram with ids, two or more without (seeds 1 to 8)", () => {
    for (let seed = 1; seed <= 8; seed++) assert.deepStrictEqual(renameProblems(richDiagram(seed, { phases: true, notes: true, groups: seed % 2 === 0 }).source, seed), [], `seed ${seed}`);
  });
});
