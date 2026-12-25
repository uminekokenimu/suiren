/**
 * Tests for scenarios.ts (DD-088): the scenarios of a diagram, listed by
 * hand for small diagrams; their properties on random diagrams; the
 * covering set; the limits; the text.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import * as api from "../dist/index.js";
import { listScenarios, parse, scenarioText } from "../dist/index.js";
import { richDiagram } from "./generators.js";

const name = (id) => id.slice(id.indexOf(":") + 1);
/** Each scenario in one line: its answers, then its steps, a step in parallel work after its part */
const brief = (list) =>
  list.map((s) => `${s.answers.map((a) => `${name(a.decision)}=${a.label ?? `→${name(a.to)}`}`).join(" ")} | ${s.steps.map((st) => (st.branch ? `${st.branch}:` : "") + name(st.id)).join(" ")}`);
const listed = (source, options) => listScenarios(parse(source), options);
const answersOf = (list) => new Set(list.flatMap((s) => s.answers.map((a) => JSON.stringify([a.decision, a.label, a.to]))));

/** A row of decisions, each with two answers to the next */
function decisionsInARow(count) {
  const lines = ["A = L", "A: (S) --> A: <D0?>"];
  for (let i = 0; i < count; i++) {
    const next = i === count - 1 ? "((E))" : `<D${i + 1}?>`;
    lines.push(`A: <D${i}?> --yes--> A: ${next}`, `A: <D${i}?> --no--> A: ${next}`);
  }
  return lines.join("\n");
}

const CLAIM = "C = Customer\nM = Manager\nF = Finance\nC: (Submit) --> M: Review --> M: <OK?>\nM: <OK?> --no--> C: Revise --> M: Review\nM: <OK?> --yes--> F: Pay --> F: ((Paid))";
const ORDER = [
  "swimlane numbered",
  "C = Customer",
  "S = Sales",
  "W = Warehouse",
  "F = Finance",
  "C: (Order) --> S: <In stock?>",
  "S: <In stock?> --no--> C: ((Backordered))",
  "S: <In stock?> --yes--> S: [= Fork =]",
  "S: [= Fork =] --> W: Pick --> S: [= Join =]",
  "S: [= Fork =] --> F: Invoice --> F: <Paid?>",
  "F: <Paid?> --yes--> S: [= Join =]",
  "F: <Paid?> --no--> F: Remind --> F: <Paid?>",
  "S: [= Join =] --> C: ((Delivered))",
].join("\n");

describe("listScenarios: diagrams whose scenarios are listed by hand (DD-088)", () => {
  it("a line: one scenario, without answers", () => {
    const l = listed("A = L\nA: (S) --> A: Do --> A: ((E))");
    assert.deepStrictEqual(brief(l.scenarios), [" | S Do E"]);
    assert.deepStrictEqual(brief(l.cover), [" | S Do E"]);
    assert.strictEqual(l.complete && l.coverComplete, true);
  });

  it("one decision: one scenario for each answer, in the order written", () => {
    const l = listed("A = L\nA: (S) --> A: <Ok?>\nA: <Ok?> --yes--> A: ((Done))\nA: <Ok?> --no--> A: ((Stop))");
    assert.deepStrictEqual(brief(l.scenarios), ["Ok?=yes | S Ok? Done", "Ok?=no | S Ok? Stop"]);
    assert.deepStrictEqual(l.scenarios[0].answers, [{ decision: "A:Ok?", label: "yes", to: "A:Done", step: 1 }]);
    assert.deepStrictEqual(l.scenarios[0].steps[0], { id: "A:S", branch: "" });
    assert.strictEqual(l.scenarios[0].start, "A:S");
  });

  it("decisions in a row multiply, and two scenarios cover them", () => {
    const l = listed(decisionsInARow(2).replace("A: <D1?> --yes--> A: ((E))\nA: <D1?> --no--> A: ((E))", "A: <D1?> --yes--> A: ((E1))\nA: <D1?> --no--> A: ((E2))"));
    assert.deepStrictEqual(brief(l.scenarios), [
      "D0?=yes D1?=yes | S D0? D1? E1",
      "D0?=yes D1?=no | S D0? D1? E2",
      "D0?=no D1?=yes | S D0? D1? E1",
      "D0?=no D1?=no | S D0? D1? E2",
    ]);
    assert.deepStrictEqual(brief(l.cover), ["D0?=yes D1?=yes | S D0? D1? E1", "D0?=no D1?=no | S D0? D1? E2"]);
  });

  it("nested decisions: the inner one only after its answer", () => {
    const l = listed("A = L\nA: (S) --> A: <P?>\nA: <P?> --yes--> A: <Q?>\nA: <P?> --no--> A: ((X))\nA: <Q?> --yes--> A: ((Y))\nA: <Q?> --no--> A: ((Z))");
    assert.deepStrictEqual(brief(l.scenarios), ["P?=yes Q?=yes | S P? Q? Y", "P?=yes Q?=no | S P? Q? Z", "P?=no | S P? X"]);
    assert.strictEqual(l.cover.length, 3);
  });

  it("a fork and a join with a decision in one part: the parts one after the other, the join after the parts that reach it", () => {
    const l = listed(
      "A = Sales\nW = Warehouse\nF = Finance\nA: (Order) --> A: [= Fork =]\nA: [= Fork =] --> W: Pick --> A: [= Join =]\nA: [= Fork =] --> F: <Paid?>\nF: <Paid?> --yes--> A: [= Join =]\nF: <Paid?> --no--> F: ((Cancelled))\nA: [= Join =] --> A: ((Shipped))"
    );
    assert.deepStrictEqual(brief(l.scenarios), ["Paid?=yes | Order Fork a:Pick b:Paid? Join Shipped", "Paid?=no | Order Fork a:Pick a:Join a:Shipped b:Paid? b:Cancelled"]);
  });

  it("parallel work inside parallel work, and a step with two arrows to one step is no fork", () => {
    const l = listed("A = L\nA: (S) --> A: Split\nA: Split --> A: One --> A: Two\nA: One --> A: Three\nA: Split --> A: Four\nA: Four --x--> A: ((E))\nA: Four --y--> A: ((E))");
    assert.deepStrictEqual(brief(l.scenarios), [" | S Split a:One a.a:Two a.b:Three b:Four b:E"]);
  });

  it("a decision reached by two parts of parallel work answers once", () => {
    const l = listed("A = L\nA: (S) --> A: [= Fork =]\nA: [= Fork =] --> A: Left --> A: <Ok?>\nA: [= Fork =] --> A: Right --> A: <Ok?>\nA: <Ok?> --yes--> A: ((Y))\nA: <Ok?> --no--> A: ((N))");
    assert.deepStrictEqual(brief(l.scenarios), ["Ok?=yes | S Fork a:Left b:Right Ok? Y", "Ok?=no | S Fork a:Left b:Right Ok? N"]);
  });

  it("a loop taken once: the second time, the decision does not go around again", () => {
    const l = listed(CLAIM);
    assert.deepStrictEqual(brief(l.scenarios), ["OK?=no OK?=yes | Submit Review OK? Revise Review OK? Pay Paid", "OK?=yes | Submit Review OK? Pay Paid"]);
    // The way back is the arrow from Revise; "no" the second time would stop at Revise, short of an end
    assert.deepStrictEqual(l.scenarios[0].answers.map((a) => a.step), [2, 5]);
    assert.deepStrictEqual(brief(l.cover), [brief(l.scenarios)[0]]);
  });

  it("a decision that asks again (an arrow to itself) asks twice at most", () => {
    const l = listed("A = L\nA: (S) --> A: <Ready?>\nA: <Ready?> --no--> A: <Ready?>\nA: <Ready?> --yes--> A: ((Go))");
    assert.deepStrictEqual(brief(l.scenarios), ["Ready?=no Ready?=yes | S Ready? Ready? Go", "Ready?=yes | S Ready? Go"]);
  });

  it("a loop inside a loop: the inner one once in each pass of the outer one", () => {
    const l = listed("A = L\nA: (S) --> A: Plan --> A: Do --> A: <Done?>\nA: <Done?> --no--> A: Do\nA: <Done?> --yes--> A: <Again?>\nA: <Again?> --yes--> A: Plan\nA: <Again?> --no--> A: ((E))");
    assert.deepStrictEqual(brief(l.scenarios), [
      "Done?=no Done?=yes Again?=yes Done?=no Done?=yes Again?=no | S Plan Do Done? Do Done? Again? Plan Do Done? Do Done? Again? E",
      "Done?=no Done?=yes Again?=yes Done?=yes Again?=no | S Plan Do Done? Do Done? Again? Plan Do Done? Again? E",
      "Done?=no Done?=yes Again?=no | S Plan Do Done? Do Done? Again? E",
      "Done?=yes Again?=yes Done?=no Done?=yes Again?=no | S Plan Do Done? Again? Plan Do Done? Do Done? Again? E",
      "Done?=yes Again?=yes Done?=yes Again?=no | S Plan Do Done? Again? Plan Do Done? Again? E",
      "Done?=yes Again?=no | S Plan Do Done? Again? E",
    ]);
    // One scenario goes around both loops and takes every answer
    assert.deepStrictEqual(brief(l.cover), [brief(l.scenarios)[3]]);
  });

  it("the ways back are the same whatever the order of the lines, for loops with one way in", () => {
    const lines = CLAIM.split("\n");
    const reordered = [...lines.slice(0, 3), lines[5], lines[4], lines[3]].join("\n");
    assert.deepStrictEqual(new Set(brief(listed(reordered).scenarios)), new Set(brief(listed(CLAIM).scenarios)));
  });

  it("two starts: the scenarios of each, in the order written", () => {
    const l = listed("A = L\nA: (First) --> A: <Ok?>\nA: <Ok?> --yes--> A: ((Done))\nA: <Ok?> --no--> A: ((Stop))\nA: (Second) --> A: Work --> A: ((Done))");
    assert.deepStrictEqual(brief(l.scenarios), ["Ok?=yes | First Ok? Done", "Ok?=no | First Ok? Stop", " | Second Work Done"]);
    assert.deepStrictEqual(l.scenarios.map((s) => s.start), ["A:First", "A:First", "A:Second"]);
  });

  it("a loose step is in no scenario where the diagram has a start; without one, each step nothing leads to starts one", () => {
    assert.deepStrictEqual(brief(listed("A = L\nA: (S) --> A: ((E))\nA: Lonely").scenarios), [" | S E"]);
    assert.deepStrictEqual(brief(listed("A = L\nA: x --> A: y\nA: z").scenarios), [" | x y", " | z"]);
    // Where every step is led to, the first one written
    assert.deepStrictEqual(brief(listed("A = L\nA: P --> A: Q --> A: P").scenarios), [" | P Q P Q"]);
    assert.deepStrictEqual(listed("A = L"), { scenarios: [], cover: [], complete: true, coverComplete: true });
  });

  it("lines without a head are no ways, and a two-way arrow runs from its first step to its second", () => {
    const l = listed("A = L\nA: (S) --> A: <Ok?>\nA: <Ok?> --yes--> A: X <--> A: Y --> A: ((E))\nA: <Ok?> --- A: [(Log)]");
    assert.deepStrictEqual(brief(l.scenarios), ["Ok?=yes | S Ok? X Y E"]);
  });

  it("answers without a label name the step they lead to", () => {
    const l = listed("A = L\nA: (S) --> A: <Ok?>\nA: <Ok?> --> A: ((Done))\nA: <Ok?> --> A: ((Stop))");
    assert.deepStrictEqual(brief(l.scenarios), ["Ok?=→Done | S Ok? Done", "Ok?=→Stop | S Ok? Stop"]);
  });

  it("an answer into a loop that nothing leaves is taken: only an answer that could end and no longer does is left out", () => {
    const l = listed("A = L\nA: (S) --> A: <D?>\nA: <D?> --a--> A: ((E))\nA: <D?> --b--> A: X --> A: Y --> A: X");
    assert.deepStrictEqual(brief(l.scenarios), ["D?=a | S D? E", "D?=b | S D? X Y X Y"]);
  });

  it("where every answer of the second pass could end and no longer does, a decision takes each of them", () => {
    const l = listed("A = L\nA: (S) --> A: R\nA: R --> A: <D?>\nA: R --> A: ((E))\nA: <D?> --a--> A: X\nA: <D?> --b--> A: X\nA: X --> A: R");
    assert.deepStrictEqual(brief(l.scenarios).map((s) => s.split(" | ")[0]), ["D?=a D?=a", "D?=a D?=b", "D?=b D?=a", "D?=b D?=b"]);
  });

  it("a decision whose answers can lead to no end takes them all: a loop that nothing leaves still ends", () => {
    const l = listed("A = L\nA: (S) --> A: <D?>\nA: <D?> --a--> A: X --> A: <D?>\nA: <D?> --b--> A: Y --> A: <D?>");
    assert.strictEqual(l.complete, true);
    assert.ok(brief(l.scenarios).includes("D?=a D?=a | S D? X D? X"), brief(l.scenarios).join("\n"));
    assert.strictEqual(l.scenarios.length, 6);
  });

  it("two ways back into one step: each at most once, in either order", () => {
    const l = listed(
      "A = L\nA: (S) --> A: Do --> A: <Check?>\nA: <Check?> --bad--> A: Fix --> A: Do\nA: <Check?> --good--> A: <Apply?>\nA: <Apply?> --no--> A: Do\nA: <Apply?> --yes--> A: ((E))"
    );
    assert.deepStrictEqual(brief(l.scenarios), [
      "Check?=bad Check?=good Apply?=no Check?=good Apply?=yes | S Do Check? Fix Do Check? Apply? Do Check? Apply? E",
      "Check?=bad Check?=good Apply?=yes | S Do Check? Fix Do Check? Apply? E",
      "Check?=good Apply?=no Check?=bad Check?=good Apply?=yes | S Do Check? Apply? Do Check? Fix Do Check? Apply? E",
      "Check?=good Apply?=no Check?=good Apply?=yes | S Do Check? Apply? Do Check? Apply? E",
      "Check?=good Apply?=yes | S Do Check? Apply? E",
    ]);
    assert.deepStrictEqual(brief(l.cover), [brief(l.scenarios)[2]]);
  });

  it("an incident reopened (examples/business/incident.swim, smaller): the vendor asked and the ticket reopened, in either order, and a fix refused once in each pass", () => {
    const l = listed(
      [
        "A = L",
        "A: (S) --> A: Look --> A: <Cause?>",
        "A: <Cause?> --unknown--> A: Ask --> A: Look",
        "A: <Cause?> --bug--> A: Fix --> A: <Approve?>",
        "A: <Approve?> --no--> A: Fix",
        "A: <Approve?> --yes--> A: <Solved?>",
        "A: <Solved?> --no--> A: Reopen --> A: Look",
        "A: <Solved?> --yes--> A: ((E))",
      ].join("\n")
    );
    // From Look to Solved?, the fix approved at once or refused once; and before it, the vendor asked
    const once = ["Cause?=bug Approve?=no Approve?=yes", "Cause?=bug Approve?=yes"];
    const asked = once.map((w) => `Cause?=unknown ${w}`);
    const again = (first, second) => first.flatMap((a) => [...second.map((b) => `${a} Solved?=no ${b} Solved?=yes`), `${a} Solved?=yes`]);
    assert.deepStrictEqual(brief(l.scenarios).map((s) => s.split(" | ")[0]), [...again(asked, once), ...again(once, [...asked, ...once])]);
    assert.strictEqual(l.scenarios.length, 16);
    assert.strictEqual(brief(l.scenarios)[3].split(" | ")[1], "S Look Cause? Ask Look Cause? Fix Approve? Solved? Reopen Look Cause? Fix Approve? Fix Approve? Solved? E");
    assert.strictEqual(l.cover.length, 1);
    assert.strictEqual(answersOf(l.cover).size, 6);
  });

  it("two loops that cross inside a third: in any order in each pass of the outer one", () => {
    const l = listed(
      "A = L\nA: (S) --> A: Plan --> A: <Do?>\nA: <Do?> --a--> A: X --> A: <Do?>\nA: <Do?> --b--> A: Y --> A: <Do?>\nA: <Do?> --go--> A: <Again?>\nA: <Again?> --yes--> A: Plan\nA: <Again?> --no--> A: ((E))"
    );
    const pass = [["a", "b"], ["a"], ["b", "a"], ["b"], []].map((ways) => [...ways, "go"].map((w) => `Do?=${w}`).join(" "));
    assert.deepStrictEqual(
      brief(l.scenarios).map((s) => s.split(" | ")[0]),
      pass.flatMap((first) => [...pass.map((second) => `${first} Again?=yes ${second} Again?=no`), `${first} Again?=no`])
    );
    assert.strictEqual(brief(l.scenarios)[2].split(" | ")[1], "S Plan Do? X Do? Y Do? Again? Plan Do? Y Do? X Do? Again? E");
    assert.deepStrictEqual(brief(l.cover), ["Do?=go Again?=yes Do?=a Do?=b Do?=go Again?=no | S Plan Do? Again? Plan Do? X Do? Y Do? Again? E"]);
  });

  it("a loop whose way back passes a step of its own is inside the loop around it, not across it", () => {
    // Rework is on no way from Look to Solved? without a way back, and still in the outer loop's pass
    const l = listed("A = L\nA: (S) --> A: Look --> A: Mend --> A: <Good?>\nA: <Good?> --no--> A: Rework --> A: Mend\nA: <Good?> --yes--> A: <Solved?>\nA: <Solved?> --no--> A: Look\nA: <Solved?> --yes--> A: ((E))");
    const pass = ["Good?=no Good?=yes", "Good?=yes"];
    assert.deepStrictEqual(
      brief(l.scenarios).map((s) => s.split(" | ")[0]),
      pass.flatMap((first) => [...pass.map((second) => `${first} Solved?=no ${second} Solved?=yes`), `${first} Solved?=yes`])
    );
  });

  it("an outer way back frees the ways back inside it, also where the loops inside cross and one begins with it", () => {
    const l = listed("A = L\nA: (S) --> A: P --> A: Q --> A: <Good?>\nA: <Good?> --no--> A: P\nA: <Good?> --yes--> A: <Done?>\nA: <Done?> --redo--> A: P\nA: <Done?> --more--> A: Q\nA: <Done?> --yes--> A: ((E))");
    // One pass of "redo": six ways to Done? with "no" once and "more" once in each pass of "no"; then done, or redo and six ways again
    const pass = ["yes", "no yes", "no yes more yes", "yes more yes", "yes more no yes", "yes more no yes more yes"];
    const course = (first, second) => `${first}${second ? ` redo ${second}` : ""} yes`;
    const expected = pass.flatMap((first) => [course(first), ...pass.map((second) => course(first, second))]);
    assert.deepStrictEqual(new Set(l.scenarios.map((s) => s.answers.map((a) => a.label).join(" "))), new Set(expected));
    assert.strictEqual(l.scenarios.length, 42);
  });
});

describe("listScenarios: properties on random diagrams (DD-088)", () => {
  const options = [{}, { hostile: true }, { phases: true, records: true }, { notes: true, marks: true, numbered: true }, { groups: true }];
  for (let seed = 1; seed <= 40; seed++) {
    const opts = options[seed % options.length];
    it(`richDiagram(${seed}, ${JSON.stringify(opts)})`, () => {
      const { source } = richDiagram(seed, opts);
      const diagram = parse(source);
      const l = listScenarios(diagram, { maxScenarios: 300 });
      const nodes = new Map(diagram.nodes.map((n) => [n.id, n]));
      const arrows = diagram.edges.filter((e) => e.heads !== "none");
      const starts = diagram.nodes.filter((n) => n.type === "start");
      const into = Map.groupBy(arrows, (e) => e.to);
      const outOf = Map.groupBy(arrows, (e) => e.from);
      for (const s of [...l.scenarios, ...l.cover]) {
        assert.strictEqual(s.steps[0].id, s.start);
        if (starts.length > 0) assert.strictEqual(nodes.get(s.start).type, "start");
        const ids = new Set(s.steps.map((st) => st.id));
        // Every step after the first is reached by an arrow from a step before it
        const before = new Set();
        s.steps.forEach((st, i) => {
          assert.ok(nodes.has(st.id));
          if (i > 0) assert.ok((into.get(st.id) ?? []).some((e) => before.has(e.from)), `${st.id} follows no arrow`);
          before.add(st.id);
        });
        // Each decision answers once, with an arrow of the diagram; a decision without an answer has no way left
        const at = s.answers.map((a) => a.step);
        assert.deepStrictEqual(at, [...new Set(at)].sort((x, y) => x - y));
        for (const a of s.answers) {
          assert.strictEqual(s.steps[a.step].id, a.decision);
          assert.strictEqual(nodes.get(a.decision).type, "decision");
          assert.ok((outOf.get(a.decision) ?? []).some((e) => e.to === a.to && e.label === a.label));
          // The course goes on: the answer's step stands after the decision
          assert.ok(s.steps.some((st, i) => i > a.step && st.id === a.to), `${a.decision}: ${a.label} leads to no later ${a.to}`);
        }
        const answered = new Set(at);
        s.steps.forEach((st, i) => {
          const out = outOf.get(st.id) ?? [];
          if (nodes.get(st.id).type === "decision" && answered.has(i)) return;
          // Every other step goes on along all its arrows; a way back left out was taken, so its step is in the scenario
          for (const e of out) assert.ok(ids.has(e.to), `${st.id} leaves out ${e.to}`);
        });
      }
      // The same source gives the same result
      assert.deepStrictEqual(listScenarios(parse(source), { maxScenarios: 300 }), l);
      // The covering set covers what the full list covers, with scenarios of the list
      if (l.complete) {
        assert.deepStrictEqual(answersOf(l.cover), answersOf(l.scenarios));
        const all = new Set(l.scenarios.map((s) => JSON.stringify(s)));
        for (const s of l.cover) assert.ok(all.has(JSON.stringify(s)));
      }
      // A smaller limit cuts the list where it was and leaves the covering set as it was
      const cut = listScenarios(diagram, { maxScenarios: 2 });
      assert.deepStrictEqual(cut.scenarios, l.scenarios.slice(0, 2));
      assert.strictEqual(cut.complete, l.complete && l.scenarios.length <= 2);
      assert.deepStrictEqual(cut.cover, l.cover);
    });
  }
});

describe("listScenarios: limits (DD-088, DD-073)", () => {
  it("40 decisions in a row: the list stops at its limit and says so; two scenarios still cover all 80 answers", () => {
    const l = listed(decisionsInARow(40));
    assert.strictEqual(l.scenarios.length, 1000);
    assert.strictEqual(l.complete, false);
    assert.strictEqual(l.coverComplete, true);
    assert.strictEqual(l.cover.length, 2);
    assert.strictEqual(answersOf(l.cover).size, 80);
    const few = listed(decisionsInARow(40), { maxScenarios: 5 });
    assert.deepStrictEqual(few.scenarios, l.scenarios.slice(0, 5));
    assert.deepStrictEqual(few.cover, l.cover);
    // within a small amount of work
    assert.strictEqual(listed(decisionsInARow(40), { maxScenarios: 5, maxWork: 20000 }).coverComplete, true);
  });

  it("a list that ends at its limit is complete, and one cut before its last start is not", () => {
    assert.strictEqual(listed(CLAIM, { maxScenarios: 2 }).complete, true);
    assert.strictEqual(listed(CLAIM, { maxScenarios: 1 }).complete, false);
    const two = "A = L\nA: (First) --> A: ((Done))\nA: (Second) --> A: ((Done))";
    assert.strictEqual(listed(two, { maxScenarios: 1 }).complete, false);
  });

  it("stops the work of each part at its limit and says so, however the loops nest", () => {
    // 20 loops, one inside the other: a pass of each is a set of the ways back around a step
    const lines = ["A = L", "A: (S) --> A: H0"];
    for (let i = 0; i < 20; i++) lines.push(`A: H${i} --> A: ${i === 19 ? "Body" : `H${i + 1}`}`);
    lines.push("A: Body --> A: <Q19?>");
    for (let i = 19; i >= 0; i--) lines.push(`A: <Q${i}?> --again--> A: H${i}`, `A: <Q${i}?> --done--> A: ${i === 0 ? "((E))" : `<Q${i - 1}?>`}`);
    const nested = listed(lines.join("\n"), { maxWork: 50000 });
    assert.deepStrictEqual([nested.complete, nested.coverComplete], [false, false]);
    // A list cut by work, and a covering set cut in its first walks
    const row = decisionsInARow(12);
    const little = listed(row, { maxWork: 3000 });
    assert.ok(little.scenarios.length > 0 && !little.complete && little.coverComplete, `${little.scenarios.length}`);
    const less = listed(row, { maxWork: 120 });
    assert.deepStrictEqual([less.complete, less.coverComplete], [false, false]);
    // Many ways back: reading the flow alone is cut
    const loops = ["A = L", "A: (S) --> A: X0"];
    for (let i = 0; i < 300; i++) loops.push(`A: X${i} --> A: X${i + 1}`, `A: X${i + 1} --> A: X0`);
    assert.deepStrictEqual(listed(loops.join("\n"), { maxWork: 20000 }), { scenarios: [], cover: [], complete: false, coverComplete: false });
  });

  it("a menu that thirty items return to: too many orders to read them all, and still a list and a covering set", () => {
    const items = Array.from({ length: 30 }, (_, i) => `A: <Menu?> --${i}--> A: Item ${i} --> A: <Menu?>`);
    const l = listed(["A = L", "A: (S) --> A: <Menu?>", "A: <Menu?> --leave--> A: ((E))", ...items].join("\n"));
    assert.ok(l.scenarios.length > 100 && !l.complete, `${l.scenarios.length}`);
    for (const s of [...l.scenarios, ...l.cover]) assert.strictEqual(s.steps.at(-1).id, "A:E");
    assert.deepStrictEqual([l.cover.length, l.coverComplete, answersOf(l.cover).size], [2, true, 31]);
    const one = listed(["A = L", "A: (S) --> A: <Menu?>", "A: <Menu?> --leave--> A: ((E))", ...items].join("\n"), { maxWork: 1000 });
    assert.strictEqual(one.coverComplete, false);
  });

  it("counts the work of the covering set over all its visits for each of its scenarios", () => {
    // 300 starts, each with a decision of its own: 600 scenarios in the covering set, each walk short
    const lines = ["A = L"];
    for (let i = 0; i < 300; i++) lines.push(`A: (S${i}) --> A: <D${i}?>`, `A: <D${i}?> --yes--> A: ((E))`, `A: <D${i}?> --no--> A: ((E))`);
    const l = listed(lines.join("\n"), { maxScenarios: 1, maxWork: 500000 });
    assert.strictEqual(l.coverComplete, false);
    assert.strictEqual(listed(lines.slice(0, 31).join("\n"), { maxScenarios: 1, maxWork: 200000 }).coverComplete, true);
  });

  it("takes limits that are whole numbers of 1 or more", () => {
    for (const bad of [0, -1, 1.5, NaN, Infinity]) {
      assert.throws(() => listed(CLAIM, { maxScenarios: bad }), RangeError);
      assert.throws(() => listed(CLAIM, { maxWork: bad }), RangeError);
    }
  });

  it("lists every sample completely, within budgets of scenarios and of work (counted, no clock)", () => {
    // The pairs of versions of a difference (DD-090) are left out: the numbers are those of DD-088's samples
    const files = readdirSync(new URL("../examples/", import.meta.url), { recursive: true }).filter((f) => f.endsWith(".swim") && !f.startsWith("diff"));
    assert.ok(files.length >= 40);
    const counts = [];
    for (const file of files) {
      const l = listed(readFileSync(new URL(`../examples/${file}`, import.meta.url), "utf8"), { maxWork: 40000 });
      assert.ok(l.complete && l.coverComplete, file);
      assert.ok(l.scenarios.length <= 200, `${file}: ${l.scenarios.length} scenarios`);
      assert.ok(l.cover.length <= 8, `${file}: a covering set of ${l.cover.length}`);
      counts.push(l.scenarios.length);
    }
    counts.sort((a, b) => a - b);
    // The numbers of DD-088; the 21st was 7 until the service billing and the
    // subcontracting samples lost their warranty, dealer, and paid-supply branches
    assert.deepStrictEqual([counts[19], counts[20], counts.at(-1)], [6, 6, 165]);
  });
});

describe("scenarioText (DD-088)", () => {
  it("writes each scenario with its answers, its steps by lane, parallel parts, numbers, and steps reached again", () => {
    const diagram = parse(ORDER);
    const text = scenarioText(diagram, listScenarios(diagram));
    assert.strictEqual(
      text,
      [
        "3 scenarios",
        "",
        "Scenario 1: In stock?: no",
        "  Customer: Order",
        "  1. Sales: In stock? → no",
        "  Customer: Backordered",
        "",
        "Scenario 2: In stock?: yes, Paid?: yes",
        "  Customer: Order",
        "  1. Sales: In stock? → yes",
        "  Sales: Fork",
        "  [a] 2. Warehouse: Pick",
        "  [b] 3. Finance: Invoice",
        "  [b] 4. Finance: Paid? → yes",
        "  Sales: Join",
        "  Customer: Delivered",
        "",
        "Scenario 3: In stock?: yes, Paid?: no, Paid?: yes",
        "  Customer: Order",
        "  1. Sales: In stock? → yes",
        "  Sales: Fork",
        "  [a] 2. Warehouse: Pick",
        "  [b] 3. Finance: Invoice",
        "  [b] 4. Finance: Paid? → no",
        "  [b] 5. Finance: Remind",
        "  [b] 4. Finance: Paid? (2nd time) → yes",
        "  Sales: Join",
        "  Customer: Delivered",
        "",
        "Scenarios 1 and 3 take every answer of every decision.",
      ].join("\n")
    );
  });

  it("writes Japanese, the covering set alone, and numbers on request", () => {
    const diagram = parse(CLAIM);
    const listing = listScenarios(diagram);
    assert.strictEqual(
      scenarioText(diagram, listing, { locale: "ja", cover: true, numbered: true }),
      [
        "すべての分岐のすべての答えを通るシナリオ 1 件：",
        "",
        "シナリオ 1：「OK?」→「no」、「OK?」→「yes」",
        "  Customer：Submit",
        "  1. Manager：Review",
        "  2. Manager：OK? → 「no」",
        "  3. Customer：Revise",
        "  1. Manager：Review（2 回目）",
        "  2. Manager：OK?（2 回目） → 「yes」",
        "  4. Finance：Pay",
        "  Finance：Paid",
      ].join("\n")
    );
    assert.match(scenarioText(diagram, listing, { locale: "ja" }), /^シナリオ 2 件\n[^]*\nシナリオ 1 で、すべての分岐のすべての答えを通ります。$/);
    assert.match(scenarioText(diagram, listing, { cover: true }), /^One scenario takes every answer of every decision:\n\nScenario 1: OK\?: no, OK\?: yes\n/);
    assert.match(scenarioText(diagram, listing), /\n\nScenario 1 takes every answer\.$/);
  });

  it("names the step an answer leads to where another arrow of its decision has the same answer (DD-109)", () => {
    const diagram = parse("A = 受付\nH = 人\nA: (Start) --> A: <Ok?>\nA: <Ok?> --yes--> A: Do it --> A: ((End))\nA: <Ok?> --no--> A: ((Stop))\nA: <Ok?> --yes--> H: Notify --> A: ((End))");
    const titles = (locale) => scenarioText(diagram, listScenarios(diagram), { locale }).split("\n").filter((line) => /^(Scenario \d+:|シナリオ \d+：)/.test(line));
    assert.deepStrictEqual(titles("en"), ["Scenario 1: Ok?: yes (to Do it)", "Scenario 2: Ok?: no", "Scenario 3: Ok?: yes (to Notify)"]);
    assert.deepStrictEqual(titles("ja"), ["シナリオ 1：「Ok?」→「yes」（「Do it」へ）", "シナリオ 2：「Ok?」→「no」", "シナリオ 3：「Ok?」→「yes」（「Notify」へ）"]);
    // Arrows of one answer to one step are one way, and its title stays as it was
    const one = parse("A = L\nA: (S) --> A: <Ok?> --yes--> A: ((End))\nA: <Ok?> ..yes..> A: ((End))\nA: <Ok?> --no--> A: ((Stop))");
    assert.match(scenarioText(one, listScenarios(one)), /\nScenario 1: Ok\?: yes\n/);
  });

  it("says when a limit cut the list or the covering set, and gives a covering set that the list does not hold in full", () => {
    const diagram = parse(decisionsInARow(3));
    const cut = listScenarios(diagram, { maxScenarios: 1 });
    const text = scenarioText(diagram, cut);
    assert.match(text, /^1 scenario\nThe first 1; the limit stopped the list, and there are more\.\n\nScenario 1: D0\?: yes, D1\?: yes, D2\?: yes\n/);
    assert.match(text, /\n\n2 scenarios take every answer of every decision:\n\nScenario C1: D0\?: yes[^]*\n\nScenario C2: D0\?: no, D1\?: no, D2\?: no\n/);
    assert.match(scenarioText(diagram, cut, { locale: "ja" }), /^シナリオ 1 件\n最初の 1 件です。上限で一覧を打ち切りました（ほかにもあります）。\n/);
    const none = listScenarios(diagram, { maxWork: 30 });
    assert.strictEqual(scenarioText(diagram, none), "0 scenarios\nThe limit on work stopped the list before its first scenario.\n\nThe limit on work stopped the covering set: some answers may be in none of its scenarios.");
    assert.strictEqual(scenarioText(diagram, none, { locale: "ja" }).split("\n")[1], "作業量の上限で、最初のシナリオの前に一覧を打ち切りました。");
    assert.match(scenarioText(diagram, none, { locale: "ja" }), /作業量の上限で、答えをすべて通る組を最後まで求められませんでした。/);
    assert.strictEqual(scenarioText(parse("A = L"), listScenarios(parse("A = L"))), "No steps, so no scenarios.");
    assert.strictEqual(scenarioText(parse("A = L"), listScenarios(parse("A = L")), { locale: "ja" }), "ステップがないので、シナリオもありません。");
  });

  it("names a step without decisions, an answer without a label, and the third time", () => {
    const line = parse("A = L\nA: (S) --> A: ((E))");
    assert.match(scenarioText(line, listScenarios(line)), /^1 scenario\n\nScenario 1: no decisions\n  L: S\n  L: E\n/);
    assert.match(scenarioText(line, listScenarios(line), { locale: "ja" }), /\nシナリオ 1：分岐なし\n/);
    const unlabeled = parse("A = L\nA: (S) --> A: <Ok?>\nA: <Ok?> --> A: ((Done))\nA: <Ok?> --> A: ((Stop))");
    assert.match(scenarioText(unlabeled, listScenarios(unlabeled)), /\nScenario 1: Ok\?: to Done\n[^]*\n  L: Ok\? → to Done\n/);
    assert.match(scenarioText(unlabeled, listScenarios(unlabeled), { locale: "ja" }), /\nシナリオ 1：「Ok\?」→「Done」へ\n[^]*\n  L：Ok\? → 「Done」へ\n/);
    assert.match(scenarioText(unlabeled, listScenarios(unlabeled)), /\n\nScenarios 1 and 2 take every answer of every decision\.$/);
    // A third and a fourth time: the inner loop in the second pass of the outer one
    const thrice = parse("A = L\nA: (S) --> A: Plan --> A: Do --> A: <Done?>\nA: <Done?> --no--> A: Do\nA: <Done?> --yes--> A: <Again?>\nA: <Again?> --yes--> A: Plan\nA: <Again?> --no--> A: ((E))");
    assert.match(scenarioText(thrice, listScenarios(thrice)), /\n  L: Do \(3rd time\)\n  L: Done\? \(3rd time\) → no\n  L: Do \(4th time\)\n/);
  });
});

describe("the package exports the scenarios (DD-088)", () => {
  it("exports listScenarios and scenarioText", () => {
    assert.strictEqual(typeof api.listScenarios, "function");
    assert.strictEqual(typeof api.scenarioText, "function");
  });
});

describe("a step across lanes in the scenarios (DD-124)", () => {
  const SOURCE = "swimlane\nS = Sales\nL = 法務\nS: (Go) --> S: <Ok?>\nS: <Ok?> --yes--> S+L: Review --> S: ((End))\nS: <Ok?> --no--> S: ((End))\n";

  it("is one step of each scenario that passes it, as in a diagram without it", () => {
    const wide = listScenarios(parse(SOURCE));
    const narrow = listScenarios(parse(SOURCE.replace("S+L: Review", "S: Review")));
    assert.deepStrictEqual(wide, narrow);
  });

  it("is named with the names of all its lanes, in English and in Japanese", () => {
    const d = parse(SOURCE);
    assert.match(scenarioText(d, listScenarios(d)), /^ {2}Sales \+ 法務: Review$/m);
    assert.match(scenarioText(d, listScenarios(d), { locale: "ja" }), /^ {2}Sales＋法務：Review$/m);
  });
});
