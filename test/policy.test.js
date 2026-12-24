/**
 * Tests for policy.ts (DD-089): rules beside a diagram, checked on small
 * diagrams with their witnesses given by hand; every error of a rule that
 * names what is not there; the rules of the samples (and the hotfix arrow
 * of DD-054 that breaks the first); properties on random diagrams against
 * a brute-force search; the limits; the text.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { readFileSync } from "node:fs";
import * as api from "../dist/index.js";
import { checkPolicy, parse, policyText, PolicyError, readPolicy } from "../dist/index.js";
import { richDiagram, rng } from "./generators.js";

const sample = (name) => readFileSync(new URL(`../examples/ai/${name}.swim`, import.meta.url), "utf8");
const rulesOf = (name) => JSON.parse(readFileSync(new URL(`../examples/ai/${name}.policy.json`, import.meta.url), "utf8"));
const check = (source, ...rules) => checkPolicy(parse(source), { rules });
/** A must-pass rule: `pass` a step, a step with its answer, a list of them, or a set */
const mustPass = (to, pass, from) => ({ kind: "must-pass", to: { steps: [to].flat() }, pass: pass.steps || pass.lanes ? pass : { steps: [pass].flat() }, ...(from ? { from } : {}) });
/** The problems of rules on a diagram, or of rules alone */
const problems = (source, ...rules) => {
  try {
    source === null ? readPolicy(rules[0]) : checkPolicy(parse(source), { rules });
  } catch (e) {
    assert.ok(e instanceof PolicyError, String(e));
    assert.strictEqual(e.message, e.problems.join("\n"));
    return e.problems;
  }
  return assert.fail("no error");
};

const RELEASE = [
  "D = Dev",
  "R = Release manager",
  "D: (Change) --> D: Build --> R: <Approve?>",
  "R: <Approve?> --yes--> D: Deploy --> D: ((Live))",
  "R: <Approve?> --no--> D: ((Held))",
].join("\n");

describe("checkPolicy: must-pass on diagrams checked by hand (DD-089)", () => {
  it("holds when every way passes the answer, and gives a shortest way that skips it", () => {
    const gate = mustPass("D: Deploy", { step: "R: Approve?", answer: "yes" });
    assert.deepStrictEqual(check(RELEASE, gate), [{ rule: 1, name: null, kind: "must-pass", status: "holds" }]);
    const [r] = check(`${RELEASE}\nD: Build --hotfix--> D: Deploy`, gate);
    assert.deepStrictEqual(r, { rule: 1, name: null, kind: "must-pass", status: "violated", way: ["D:Change", "D:Build", "D:Deploy"], labels: [null, "hotfix"] });
  });

  it("passes a step itself, without an answer, through any of its arrows; an answer only along that arrow", () => {
    const source = `${RELEASE}\nR: <Approve?> --later--> D: Deploy`;
    assert.strictEqual(check(source, mustPass("D: Deploy", "R: <Approve?>"))[0].status, "holds");
    const [r] = check(source, mustPass("D: Deploy", { step: "R: Approve?", answer: "yes" }));
    assert.deepStrictEqual([r.way, r.labels], [["D:Change", "D:Build", "R:Approve?", "D:Deploy"], [null, null, "later"]]);
  });

  it("finds a way that goes around a loop and leaves it past the gate", () => {
    const source = [
      "D = Dev",
      "R = Review",
      "D: (Start) --> D: Work --> R: <Approve?>",
      "R: <Approve?> --yes--> D: Deploy",
      "R: <Approve?> --no--> D: Rework --> D: <Urgent?>",
      "D: <Urgent?> --no--> D: Work",
      "D: <Urgent?> --yes--> D: Deploy",
    ].join("\n");
    const [r] = check(source, mustPass("D: Deploy", { step: "R: Approve?", answer: "yes" }));
    assert.deepStrictEqual(r.way, ["D:Start", "D:Work", "R:Approve?", "D:Rework", "D:Urgent?", "D:Deploy"]);
    assert.deepStrictEqual(r.labels, [null, null, "no", null, "yes"]);
  });

  it("reads parallel parts as ways of their own: a gate in one part does not cover the other; after the join it does", () => {
    const fork = [
      "D = Dev",
      "R = Review",
      "D: (Start) --> D: [= Fork =]",
      "D: [= Fork =] --> D: Docs --> D: [= Join =]",
      "D: [= Fork =] --> R: <Approve?>",
      "R: <Approve?> --yes--> D: [= Join =]",
      "R: <Approve?> --no--> D: ((Stop))",
      "D: [= Join =] --> D: Deploy",
    ].join("\n");
    const gate = mustPass("D: Deploy", { step: "R: Approve?", answer: "yes" });
    const [r] = check(fork, gate);
    assert.deepStrictEqual(r.way, ["D:Start", "D:Fork", "D:Docs", "D:Join", "D:Deploy"]);
    const after = fork.replace("D: [= Join =] --> D: Deploy", "D: [= Join =] --> D: <Ready?>\nD: <Ready?> --yes--> D: Deploy\nD: <Ready?> --no--> D: ((Stop))");
    assert.strictEqual(check(after, mustPass("D: Deploy", { step: "D: Ready?", answer: "yes" }))[0].status, "holds");
  });

  it("begins ways at every start and at every step that nothing leads to, also where the diagram has a start", () => {
    const two = `${RELEASE}\nD: (Incident) --> D: Deploy`;
    assert.deepStrictEqual(check(two, mustPass("D: Deploy", "R: Approve?"))[0].way, ["D:Incident", "D:Deploy"]);
    // A step that nothing leads to is where a way can begin, though the scenarios start at the start (DD-088)
    const loose = `${RELEASE}\nD: Hotfix --> D: Deploy`;
    assert.deepStrictEqual(check(loose, mustPass("D: Deploy", "R: Approve?"))[0].way, ["D:Hotfix", "D:Deploy"]);
    // Without either (a circle), the first step written; an arrow to itself does not lead to a step
    const circle = "A = L\nA: One --> A: Two --> A: Three --> A: One\nA: One --> A: One";
    assert.deepStrictEqual(check(circle, mustPass("A: Three", "A: Two"))[0].status, "holds");
    assert.deepStrictEqual(check(circle, mustPass("A: Two", "A: Three"))[0].way, ["A:One", "A:Two"]);
    const self = "A = L\nA: X --> A: Out\nA: Me --> A: Me\nA: Me --> A: Out";
    assert.deepStrictEqual(check(self, mustPass("A: Out", "A: X"))[0].way, ["A:Me", "A:Out"]);
  });

  it("takes sets of several steps, all steps of lanes, and both; a way ends at the first step of `to` it meets", () => {
    const source = `${RELEASE}\nD: Deploy --> D: Announce\nD: Build --> D: Announce`;
    const rule = { kind: "must-pass", to: { steps: ["D: Announce", "D: ((Live))"] }, pass: { lanes: ["R"] } };
    assert.deepStrictEqual(check(source, rule)[0].way, ["D:Change", "D:Build", "D:Announce"]);
    assert.strictEqual(check(source, { ...rule, pass: { lanes: ["R"], steps: ["D: Announce"] } })[0].status, "holds");
    // A step of `to` that is itself passed holds; a start in `to` is a way of one step
    assert.strictEqual(check(source, { kind: "must-pass", to: { lanes: ["R"] }, pass: { steps: ["R: Approve?"] } })[0].status, "holds");
    assert.deepStrictEqual(check(source, { kind: "must-pass", to: { lanes: ["D"] }, pass: { lanes: ["R"] } })[0], { rule: 1, name: null, kind: "must-pass", status: "violated", way: ["D:Change"], labels: [] });
  });

  it("begins at the steps of `from`, along an answer where one is given, and ends a way that comes back to them", () => {
    const guard = [
      "AG = Agent",
      "GW = Gateway",
      "HA = Approver",
      "AG: (Task) --> AG: Choose --> GW: <Risk?>",
      "GW: <Risk?> --low--> GW: Run",
      "GW: <Risk?> --high--> HA: <Approve?>",
      "HA: <Approve?> --yes--> GW: Run",
      "HA: <Approve?> --no--> AG: Replan --> AG: Choose",
      "GW: Run --> AG: Check --> AG: ((Done))",
    ].join("\n");
    const rule = mustPass("GW: Run", { step: "HA: Approve?", answer: "yes" }, { steps: [{ step: "GW: Risk?", answer: "high" }] });
    // After a refusal the agent chooses again: a low risk then is another operation, not this one
    assert.strictEqual(check(guard, rule)[0].status, "holds");
    const [r] = check(`${guard}\nAG: Replan --> GW: Run`, rule);
    assert.deepStrictEqual([r.way, r.labels], [["GW:Risk?", "HA:Approve?", "AG:Replan", "GW:Run"], ["high", "no", null]]);
    // Without the answer, ways begin at the decision and take the low way
    assert.deepStrictEqual(check(guard, { ...rule, from: { steps: ["GW: Risk?"] } })[0].way, ["GW:Risk?", "GW:Run"]);
    // From a plain step, coming back changes nothing: the way from there is a way too
    assert.deepStrictEqual(check(`${guard}\nAG: Replan --> GW: Run`, { ...rule, from: { steps: ["AG: Choose"] } })[0].way, ["AG:Choose", "GW:Risk?", "GW:Run"]);
    // A way that leaves along the answer may end at its own decision
    assert.deepStrictEqual(check(guard, mustPass("GW: Risk?", "AG: Check", { steps: [{ step: "GW: Risk?", answer: "high" }] }))[0].way, ["GW:Risk?", "HA:Approve?", "AG:Replan", "AG:Choose", "GW:Risk?"]);
  });

  it("follows arrows with a head only, a two-way arrow from its first step to its second", () => {
    const source = "A = L\nA: (S) --> A: Gate --> A: X\nA: S --- A: X\nA: X <--> A: Y";
    assert.strictEqual(check(source, mustPass("A: X", "A: Gate"))[0].status, "holds");
    assert.strictEqual(check(source, mustPass("A: Y", "A: Gate"))[0].status, "holds");
    assert.deepStrictEqual(check("A = L\nA: (S) --> A: Gate --> A: X\nA: Y <--> A: X", mustPass("A: X", "A: Gate"))[0].way, ["A:Y", "A:X"]);
  });
});

describe("checkPolicy: branch-to (DD-089)", () => {
  const AGENT = [
    "U = User",
    "AG = Agent",
    "HA = Approver",
    "U: (Ask) --> AG: <Clear?>",
    "AG: <Clear?> --no--> U: Explain --> AG: <Clear?>",
    "AG: <Clear?> --yes--> AG: <Risky?>",
    "AG: <Risky?> --yes--> HA: Approve --> AG: Act",
    "AG: <Risky?> --no--> AG: Act --> AG: <Done?>",
    "AG: <Done?> --yes--> U: ((Answer))",
    "AG: <Done?> --no--> AG: Act",
  ].join("\n");

  it("holds when every decision of the lanes has an arrow to a step of `to`, and names those without one", () => {
    const rule = { kind: "branch-to", name: "the agent can hand over", decisions: { lanes: ["AG"] }, to: { lanes: ["U", "HA"] } };
    assert.deepStrictEqual(check(AGENT, rule), [{ rule: 1, name: "the agent can hand over", kind: "branch-to", status: "holds" }]);
    assert.deepStrictEqual(check(AGENT, { ...rule, to: { lanes: ["HA"] } })[0], { rule: 1, name: "the agent can hand over", kind: "branch-to", status: "violated", decisions: ["AG:Clear?", "AG:Done?"] });
    // The decisions among steps given one by one; plain steps of a lane are no decisions
    assert.deepStrictEqual(check(AGENT, { kind: "branch-to", decisions: { steps: ["AG: <Done?>"], lanes: ["U"] }, to: { steps: ["HA: Approve"] } })[0].decisions, ["AG:Done?"]);
    // An arrow, not a way: a step two arrows away is not enough; a line without a head is no arrow
    assert.strictEqual(check(`${AGENT}\nAG: <Done?> --- HA: Approve`, { ...rule, to: { steps: ["HA: Approve"] }, decisions: { steps: ["AG: Done?"] } })[0].status, "violated");
  });
});

describe("checkPolicy: a rule that names what is not there is an error (DD-089)", () => {
  it("names the rule and the thing: lanes and steps that are not there, a step without its lane, a lane without steps", () => {
    const source = `${RELEASE}\nE = Empty`;
    assert.deepStrictEqual(problems(source, mustPass("D: Deploy to production", "X: Gate"), { name: "lanes", kind: "must-pass", to: { lanes: ["Dev", "E"] }, pass: { steps: ["Approve?"] } }), [
      'rule 1, to: no step "Deploy to production" in lane D (Dev)',
      'rule 1, pass: the step "X: Gate": no lane "X"',
      'rule "lanes", to: no lane "Dev"; lanes are named by their aliases (D = Dev)',
      'rule "lanes", to: lane E (Empty) has no steps',
      'rule "lanes", pass: the step "Approve?" names no lane; write it as "ALIAS: Name"',
    ]);
    assert.deepStrictEqual(problems(source, mustPass("D: deploy", "R: Approve?")), ['rule 1, to: no step "deploy" in lane D (Dev); did you mean "Deploy"?']);
    // A lane named twice is one problem; decisions in a lane that is not there are not also "no decision"
    assert.deepStrictEqual(problems(source, { kind: "branch-to", decisions: { lanes: ["Q", "Q"] }, to: { lanes: ["E", "E"] } }), ['rule 1, decisions: no lane "Q"', "rule 1, to: lane E (Empty) has no steps"]);
  });

  it("refuses an answer the decision does not have, an answer of a step that is no decision, and decisions without a decision", () => {
    assert.deepStrictEqual(problems(RELEASE, mustPass("D: Deploy", { step: "R: Approve?", answer: "Yes" }), mustPass("D: Deploy", { step: "D: Build", answer: "yes" }), { kind: "branch-to", decisions: { steps: ["D: Build"] }, to: { lanes: ["R"] } }, { kind: "branch-to", decisions: { lanes: ["D"] }, to: { lanes: ["R"] } }), [
      'rule 1, pass: the decision "R: Approve?" has no answer "Yes" (its answers: "yes", "no")',
      'rule 2, pass: "D: Build" is not a decision, so it has no answer "yes"',
      'rule 3, decisions: "D: Build" is not a decision',
      "rule 4, decisions: names no decision",
    ]);
  });

  it("refuses rules that are not well formed: an unknown kind, a missing field, an unknown field, an answer out of place, an empty set", () => {
    const rules = [
      { kind: "must-pas", to: { steps: ["D: Deploy"] } },
      { name: "gate", to: { steps: ["D: Deploy"] } },
      { kind: "must-pass", to: { steps: ["D: Deploy"] } },
      { kind: "must-pass", to: { steps: [{ step: "R: Approve?", answer: "yes" }] }, pass: { lanes: [] }, pas: {} },
      { kind: "branch-to", name: "", decisions: { step: ["R: Approve?"] }, to: "R" },
      7,
    ];
    assert.deepStrictEqual(problems(null, { rules }), [
      'rule 1: unknown kind "must-pas" (the kinds are must-pass and branch-to)',
      'rule "gate": no "kind" (must-pass or branch-to)',
      'rule 3: no "pass"',
      'rule 4: unknown field "pas" (a rule of kind must-pass has "to", "pass", "from")',
      'rule 4, to.steps[0]: an answer belongs in "pass" or "from", not in "to"',
      "rule 4, pass: names no steps and no lanes",
      'rule 5: "name" must be a text',
      'rule 5, decisions: unknown field "step" (a set has "steps" and "lanes")',
      'rule 5, to: must be an object with "steps", "lanes", or both',
      "rule 6: must be an object",
    ]);
    assert.deepStrictEqual(problems(null, { rules: [], more: 1 }), ['unknown field "more" (the rules are an object with "rules")', '"rules" is empty: a rules file holds one rule at least']);
    assert.deepStrictEqual(problems(null, [{ kind: "must-pass" }]), ['the rules must be an object: { "rules": [ ... ] }']);
    assert.deepStrictEqual(problems(null, {}), ['no list "rules"']);
    assert.deepStrictEqual(problems(null, { rules: [{ kind: "must-pass", to: { steps: "D: Deploy", lanes: [1] }, pass: { steps: [{ step: "D: X", answer: 1, at: 2 }, 3] } }] }), [
      "rule 1, to.steps: must be a list",
      "rule 1, to.lanes[0]: must be a lane's alias",
      'rule 1, pass.steps[0]: unknown field "at" (a step has "step" and "answer")',
      "rule 1, pass.steps[0].answer: must be the label of an arrow",
      'rule 1, pass.steps[1]: must be "ALIAS: Name" or { "step": "ALIAS: Name", "answer": "label" }',
    ]);
    // checkPolicy reads the rules too, before it looks at the diagram
    assert.throws(() => checkPolicy(parse(RELEASE), { rules: [{ kind: "nope" }] }), PolicyError);
  });

  it("finds a step with or without its shape markers, also after a colon in full width", () => {
    for (const step of ["R: <Approve?>", "R: Approve?", "R：Approve?", " R :  <Approve?> "]) assert.strictEqual(check(RELEASE, mustPass("D: Deploy", step))[0].status, "holds", step);
    assert.strictEqual(check(RELEASE, mustPass("D: ((Live))", "R: Approve?"))[0].status, "holds");
  });

  it("does not let a renamed step switch a gate off", () => {
    const rules = rulesOf("ai-assisted-development");
    const renamed = sample("ai-assisted-development").replaceAll("CI: Deploy", "CI: Deploy to production");
    assert.throws(() => checkPolicy(parse(renamed), rules), (e) => e instanceof PolicyError && /no step "Deploy" in lane CI \(CI\)/.test(e.message));
  });
});

describe("the rules of the samples (DD-054, DD-089)", () => {
  it("hold on both samples, as they are", () => {
    for (const name of ["ai-assisted-development", "agent-guardrails"]) {
      const results = checkPolicy(parse(sample(name)), rulesOf(name));
      assert.ok(results.length >= 2);
      assert.deepStrictEqual(results.map((r) => r.status), results.map(() => "holds"), name);
    }
    assert.deepStrictEqual(rulesOf("agent-guardrails").rules.map((r) => r.kind), ["must-pass", "branch-to"]);
  });

  it("the hotfix arrow of DD-054 breaks the first rule, and the way it gives skips the approval", () => {
    const source = `${sample("ai-assisted-development")}\nAI: Implement with tests --hotfix--> CI: Deploy\n`;
    const [deploy, plan] = checkPolicy(parse(source), rulesOf("ai-assisted-development"));
    assert.strictEqual(deploy.status, "violated");
    assert.deepStrictEqual(deploy.way, ["PO:Issue written", "AI:Draft the plan as a swimlane", "AI:Check the diagram", "PO:Plan approved?", "AI:Implement with tests", "CI:Deploy"]);
    assert.deepStrictEqual(deploy.labels, [null, null, null, "yes", "hotfix"]);
    assert.ok(!deploy.way.includes("RM:Approve the release?"));
    assert.strictEqual(plan.status, "holds");
  });

  it("an operation that skips the person's approval breaks the rule of the Japanese sample, and an agent's decision without a way to a person the other", () => {
    const rules = rulesOf("agent-guardrails");
    const skip = `${sample("agent-guardrails")}\nHA: [@ 承認待ち 24時間 @] --期限切れ--> GW: 操作を実行\n`;
    assert.deepStrictEqual(checkPolicy(parse(skip), rules)[0].way, ["GW:操作のリスク?", "HA:承認待ち 24時間", "GW:操作を実行"]);
    const alone = sample("agent-guardrails").replace("AG: <手数の上限内?> --いいえ--> HA: 人が引き継ぐ", "AG: <手数の上限内?> --いいえ--> AG: 打ち切る --> HA: 人が引き継ぐ");
    assert.deepStrictEqual(checkPolicy(parse(alone), rules)[1].decisions, ["AG:手数の上限内?"]);
  });
});

/** A small random diagram: a few steps in two lanes, decisions with labels, arrows of every kind of head */
function smallDiagram(seed) {
  const r = rng(seed);
  const n = 3 + Math.floor(r() * 6);
  const steps = Array.from({ length: n }, (_, i) => {
    const lane = r() < 0.5 ? "A" : "B";
    const kind = r();
    return { lane, name: `s${i}`, written: kind < 0.3 ? `<s${i}>` : kind < 0.4 ? `(s${i})` : `s${i}` };
  });
  const lines = ["A = One", "B = Two"];
  const arrows = 2 + Math.floor(r() * n * 1.6);
  for (let k = 0; k < arrows; k++) {
    const a = steps[Math.floor(r() * n)];
    const b = steps[Math.floor(r() * n)];
    const head = r();
    const arrow = head < 0.1 ? "---" : head < 0.2 ? "<-->" : a.written.startsWith("<") ? `--${r() < 0.5 ? "yes" : "no"}-->` : r() < 0.15 ? "--x-->" : "-->";
    lines.push(`${a.lane}: ${a.written} ${arrow} ${b.lane}: ${b.written}`);
  }
  for (const s of steps) lines.push(`${s.lane}: ${s.written}`);
  return lines.join("\n");
}

/** The starts by their definition: type start, or nothing leads there (not counting an arrow to itself); else the first step */
function beginsOf(diagram) {
  const ledTo = new Set(diagram.edges.filter((e) => e.heads !== "none" && e.from !== e.to).map((e) => e.to));
  const begins = diagram.nodes.filter((n) => n.type === "start" || !ledTo.has(n.id)).map((n) => n.id);
  return begins.length > 0 ? begins : [diagram.nodes[0].id];
}

/** Every simple path of arrows with a head, by brute force: [steps, labels] */
function simplePaths(diagram, begins, budget = 200_000) {
  const arrows = diagram.edges.filter((e) => e.heads !== "none");
  const paths = [];
  const walk = (path, labels) => {
    if (paths.length > budget) throw new Error("too many paths");
    paths.push([path, labels]);
    for (const e of arrows) if (e.from === path[path.length - 1] && !path.slice(1).includes(e.to)) walk([...path, e.to], [...labels, e.label]);
  };
  for (const b of begins) walk([b], []);
  return paths;
}

describe("checkPolicy: properties on random diagrams (DD-089)", () => {
  it("a rule holds exactly when a brute-force search finds no way that skips it, and a witness is one of the shortest", () => {
    let violated = 0;
    let held = 0;
    for (let seed = 1; seed <= 150; seed++) {
      const source = smallDiagram(seed);
      const diagram = parse(source);
      const r = rng(seed * 7 + 1);
      const ids = diagram.nodes.map((n) => n.id);
      const pick = () => ids[Math.floor(r() * ids.length)];
      const ref = (id) => id.replace(":", ": ");
      const to = [pick()];
      const gate = pick();
      const node = diagram.nodes.find((n) => n.id === gate);
      const answers = [...new Set(diagram.edges.filter((e) => e.from === gate && e.heads !== "none" && e.label !== null).map((e) => e.label))];
      const answer = node.type === "decision" && answers.length > 0 && r() < 0.6 ? answers[0] : null;
      const rule = { kind: "must-pass", to: { steps: to.map(ref) }, pass: { steps: [answer === null ? ref(gate) : { step: ref(gate), answer }] } };
      const [result] = checkPolicy(diagram, { rules: [rule] });
      const begins = beginsOf(diagram);
      // A path passes the gate at the step, or, with an answer, along an arrow with that label out of it
      const passes = ([path, labels]) => (answer === null ? path.includes(gate) : path.some((s, i) => s === gate && labels[i] === answer));
      const skipping = simplePaths(diagram, begins).filter((p) => to.includes(p[0][p[0].length - 1]) && !passes(p));
      if (skipping.length === 0) {
        held++;
        assert.deepStrictEqual(result, { rule: 1, name: null, kind: "must-pass", status: "holds" }, source);
        continue;
      }
      violated++;
      assert.strictEqual(result.status, "violated", source);
      const shortest = Math.min(...skipping.map((p) => p[0].length));
      assert.strictEqual(result.way.length, shortest, source);
      assert.ok(skipping.some(([path, labels]) => JSON.stringify([path, labels]) === JSON.stringify([result.way, result.labels])), `${source}\n${JSON.stringify(result)}`);
    }
    assert.ok(violated >= 30 && held >= 30, `${violated} violated, ${held} held`);
  });

  const options = [{}, { hostile: true }, { phases: true, records: true }, { notes: true, marks: true, numbered: true }, { groups: true }];
  for (let seed = 1; seed <= 30; seed++) {
    const opts = options[seed % options.length];
    it(`a witness is a real way that avoids what it should pass: richDiagram(${seed}, ${JSON.stringify(opts)})`, () => {
      const { source } = richDiagram(seed, opts);
      const diagram = parse(source);
      const r = rng(seed);
      const lanes = [...new Set(diagram.nodes.map((n) => n.lane))];
      const pass = lanes[Math.floor(r() * lanes.length)];
      const to = diagram.nodes[Math.floor(r() * diagram.nodes.length)];
      const rules = [
        { kind: "must-pass", to: { steps: [`${to.lane}: ${to.label}`] }, pass: { lanes: [pass] } },
        ...(diagram.nodes.some((n) => n.type === "decision") ? [{ kind: "branch-to", decisions: { lanes }, to: { lanes: [pass] } }] : []),
      ];
      const results = checkPolicy(diagram, { rules });
      assert.deepStrictEqual(checkPolicy(parse(source), { rules }), results, "the same source gives the same results");
      const nodes = new Map(diagram.nodes.map((n) => [n.id, n]));
      const arrows = diagram.edges.filter((e) => e.heads !== "none");
      const [way] = results;
      if (way.status === "violated") {
        assert.strictEqual(way.way[way.way.length - 1], to.id);
        assert.strictEqual(way.labels.length, way.way.length - 1);
        for (const id of way.way) assert.notStrictEqual(nodes.get(id).lane, pass, `${id} is in lane ${pass}`);
        way.labels.forEach((label, i) => assert.ok(arrows.some((e) => e.from === way.way[i] && e.to === way.way[i + 1] && e.label === label), `no arrow ${way.way[i]} → ${way.way[i + 1]}`));
        assert.ok(beginsOf(diagram).includes(way.way[0]), `${way.way[0]} is no start`);
      } else {
        assert.strictEqual(way.status, "holds");
      }
      if (results[1]?.status === "violated") {
        for (const id of results[1].decisions) {
          assert.strictEqual(nodes.get(id).type, "decision");
          assert.ok(!arrows.some((e) => e.from === id && nodes.get(e.to).lane === pass));
        }
        const others = diagram.nodes.filter((n) => n.type === "decision" && !results[1].decisions.includes(n.id));
        for (const d of others) assert.ok(arrows.some((e) => e.from === d.id && nodes.get(e.to).lane === pass));
      }
    });
  }
});

describe("checkPolicy: limits (DD-089, DD-073)", () => {
  /** A line of steps, every one a start's way to the last */
  const line = (n) => ["A = L", ...Array.from({ length: n - 1 }, (_, i) => `A: s${i} --> A: s${i + 1}`)].join("\n");

  it("counts the work of all rules together, and leaves the rules after the limit unchecked, never holding", () => {
    const diagram = parse(line(1000));
    const rule = mustPass("A: s999", "A: s500");
    assert.strictEqual(checkPolicy(diagram, { rules: [rule] })[0].status, "holds");
    const cut = checkPolicy(diagram, { rules: [rule, rule, mustPass("A: s3", "A: s2")] }, { maxWork: 9000 });
    assert.deepStrictEqual(cut.map((r) => r.status), ["holds", "unchecked", "unchecked"]);
    assert.deepStrictEqual(checkPolicy(diagram, { rules: [rule] }, { maxWork: 100 }).map((r) => r.status), ["unchecked"]);
    // Many rules over whole lanes: the work stops them
    const many = Array.from({ length: 2000 }, () => ({ kind: "must-pass", to: { lanes: ["A"] }, pass: { steps: ["A: s0"] } }));
    const results = checkPolicy(diagram, { rules: many });
    assert.ok(results[0].status === "holds" && results.at(-1).status === "unchecked");
    const done = results.filter((r) => r.status === "holds").length;
    assert.ok(done > 100 && done < 2000, `${done} rules checked`);
  });

  it("checks the 1000-part machine within a small part of the default work", () => {
    const diagram = parse(readFileSync(new URL("../examples/large/machine.swim", import.meta.url), "utf8"));
    const last = diagram.nodes.at(-1);
    const rules = [{ kind: "must-pass", to: { steps: [`${last.lane}: ${last.label}`] }, pass: { lanes: [diagram.nodes[0].lane] } }];
    const status = checkPolicy(diagram, { rules }, { maxWork: 50_000 })[0].status;
    assert.notStrictEqual(status, "unchecked");
  });

  it("takes a limit that is a whole number of 1 or more", () => {
    for (const maxWork of [0, -1, 1.5, Number.NaN]) assert.throws(() => checkPolicy(parse(RELEASE), { rules: [mustPass("D: Deploy", "R: Approve?")] }, { maxWork }), RangeError);
    assert.strictEqual(checkPolicy(parse(RELEASE), { rules: [mustPass("D: Deploy", "R: Approve?")] }, { maxWork: 1 })[0].status, "unchecked");
  });
});

describe("policyText (DD-089)", () => {
  it("writes whether each rule holds, a way step by step with its lanes and labels, and the decisions without an arrow", () => {
    const source = `${RELEASE}\nD: Build --hotfix--> D: Deploy`;
    const diagram = parse(source);
    const rules = [{ name: "approved", ...mustPass("D: Deploy", { step: "R: Approve?", answer: "yes" }) }, { kind: "branch-to", decisions: { lanes: ["R"] }, to: { steps: ["D: Held"] } }, { kind: "branch-to", decisions: { lanes: ["R"] }, to: { steps: ["D: Build"] } }];
    assert.strictEqual(
      policyText(diagram, checkPolicy(diagram, { rules })),
      ["2 violated of 3 rules", "  violated: approved", "    a way that does not pass:", "      Dev: Change", "      Dev: Build → hotfix", "      Dev: Deploy", "  holds: rule 2", "  violated: rule 3", "    decisions without such an arrow:", "      Release manager: Approve?"].join("\n")
    );
    assert.strictEqual(
      policyText(diagram, checkPolicy(diagram, { rules }), { locale: "ja" }),
      ["ルール 3 件のうち 2 件が成り立ちません", "  違反：ルール「approved」", "    通らない道筋：", "      Dev：Change", "      Dev：Build → 「hotfix」", "      Dev：Deploy", "  成立：ルール 2", "  違反：ルール 3", "    その矢印がない分岐：", "      Release manager：Approve?"].join("\n")
    );
  });

  it("counts rules that hold and rules the limit left unchecked, in both languages", () => {
    const diagram = parse(RELEASE);
    const one = [mustPass("D: Deploy", "R: Approve?")];
    assert.strictEqual(policyText(diagram, checkPolicy(diagram, { rules: one })), "the rule holds\n  holds: rule 1");
    assert.strictEqual(policyText(diagram, checkPolicy(diagram, { rules: [...one, ...one] })).split("\n")[0], "all 2 rules hold");
    assert.strictEqual(policyText(diagram, checkPolicy(diagram, { rules: one }), { locale: "ja" }), "ルール 1 件はすべて成り立ちます\n  成立：ルール 1");
    const unchecked = [{ rule: 1, name: "a", kind: "must-pass", status: "violated", way: ["D:Change"], labels: [] }, { rule: 2, name: "b", kind: "must-pass", status: "unchecked" }];
    assert.strictEqual(policyText(diagram, unchecked).split("\n").filter((l) => !l.startsWith("    ")).join("\n"), "1 violated and 1 unchecked of 2 rules\n  violated: a\n  unchecked: b (the limit on work stopped the check before it)");
    assert.strictEqual(policyText(diagram, unchecked, { locale: "ja" }).split("\n").filter((l) => !l.startsWith("    ")).join("\n"), "ルール 2 件のうち 1 件が成り立たず、1 件は未確認です\n  違反：ルール「a」\n  未確認：ルール「b」（作業量の上限で、このルールの前に確認を打ち切りました）");
    assert.strictEqual(policyText(diagram, [unchecked[1]]).split("\n")[0], "1 unchecked of 1 rule");
  });
});

describe("rules over several diagrams (DD-103)", () => {
  it("checks only the rules asked for, under their own numbers, and says when none applies", () => {
    const diagram = parse(RELEASE);
    const rules = [mustPass("D: Deploy", "R: Approve?"), mustPass("Q: Ship", "R: Approve?"), { name: "again", ...mustPass("D: Deploy", "R: Approve?") }, mustPass("D: Deploy", "R: Approve?")];
    const results = checkPolicy(diagram, { rules }, { rules: [4, 3] });
    assert.deepStrictEqual(results.map((r) => [r.rule, r.name, r.status]), [[3, "again", "holds"], [4, null, "holds"]]);
    assert.strictEqual(policyText(diagram, results), "all 2 rules hold\n  holds: again\n  holds: rule 4");
    // Rule 2 names a lane the diagram does not have: left out, it is not looked at; asked for, it is an error under its number
    assert.throws(() => checkPolicy(diagram, { rules }), (e) => e.problems.length === 1 && e.problems[0].startsWith("rule 2, to: "));
    assert.throws(() => checkPolicy(diagram, { rules }, { rules: [4, 2] }), (e) => e.problems.length === 1 && e.problems[0].startsWith("rule 2, to: "));
    assert.deepStrictEqual(checkPolicy(diagram, { rules }, { rules: [] }), []);
    assert.strictEqual(policyText(diagram, []), "no rule applies");
    assert.strictEqual(policyText(diagram, [], { locale: "ja" }), "当てはまるルールはありません");
    for (const wrong of [[0], [5], [1.5]]) assert.throws(() => checkPolicy(diagram, { rules }, { rules: wrong }), RangeError);
  });

  it("knows the lanes a rule names, in its sets and in its steps", async () => {
    const { policyLanes } = await import("../dist/policy.js");
    const rule = { kind: "must-pass", from: { lanes: ["A"] }, to: { steps: ["B: x", "A: y", "no lane", ": none"] }, pass: { steps: [{ step: "C：z", answer: "ok" }], lanes: ["B", "D"] } };
    assert.deepStrictEqual(policyLanes(rule), ["A", "B", "C", "D"]);
    assert.deepStrictEqual(policyLanes({ kind: "branch-to", decisions: { steps: [" E : <Ok?>"] }, to: { lanes: ["F"] } }), ["E", "F"]);
  });
});

describe("the guide's section on policy checks (DD-089, DD-072)", () => {
  const guide = readFileSync(new URL("../docs/GUIDE.md", import.meta.url), "utf8");
  const section = guide.slice(guide.indexOf("## Policy checks"), guide.indexOf("## Command line"));
  /** Runs the command line in a folder of its own, the diagram named flow.swim as in the guide */
  const policy = async (source) => {
    const { run } = await import("../dist/cli.js");
    const { mkdtempSync, writeFileSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const dir = mkdtempSync(join(tmpdir(), "suiren-policy-"));
    writeFileSync(join(dir, "flow.swim"), source);
    const out = [];
    const err = [];
    const cwd = process.cwd();
    process.chdir(dir);
    try {
      run(["policy", fileURLToPathOf("../examples/ai/ai-assisted-development.policy.json"), "flow.swim"], { out: (l) => out.push(l), err: (l) => err.push(l) }, "9.9.9");
    } finally {
      process.chdir(cwd);
    }
    return { out: out.join("\n"), err: err.join("\n") };
  };
  const fileURLToPathOf = (path) => decodeURIComponent(new URL(path, import.meta.url).pathname);

  it("shows the rules of the first sample as they are, the hotfix's output as the command prints it, and an error of a renamed step", async () => {
    assert.strictEqual(section.match(/```json\n([\s\S]*?)```/)[1], readFileSync(new URL("../examples/ai/ai-assisted-development.policy.json", import.meta.url), "utf8"));
    const arrow = section.match(/`(AI: Implement with tests --hotfix--> CI: Deploy)`/)[1];
    // The blocks without a language, fence by fence
    const blocks = [...section.matchAll(/^```(\w*)\n([\s\S]*?)\n```$/gm)].filter((m) => m[1] === "").map((m) => m[2]);
    assert.strictEqual((await policy(`${sample("ai-assisted-development")}${arrow}\n`)).out, blocks[0]);
    assert.strictEqual((await policy(sample("ai-assisted-development").replaceAll("CI: Deploy", "CI: Ship"))).err, blocks[1]);
  });
});

describe("the package exports the policy checks (DD-089)", () => {
  it("exports checkPolicy, readPolicy, policyText, and PolicyError", () => {
    for (const name of ["checkPolicy", "readPolicy", "policyText", "PolicyError"]) assert.strictEqual(typeof api[name], "function", name);
    assert.ok(new PolicyError(["a", "b"]) instanceof Error);
    assert.strictEqual(new PolicyError(["a", "b"]).name, "PolicyError");
  });
});

describe("checkPolicy: a step across lanes belongs to every lane it covers (DD-124)", () => {
  const SOURCE = `swimlane
AG = Agent
HA = Human
OP = Operator
AG: (Ask) --> AG: <Clear?>
AG: <Clear?> --yes--> AG: Answer --> AG: ((End))
AG: <Clear?> --no--> HA+OP: Joint review --> AG: ((End))
`;

  it("lets an arrow to it reach each of its lanes", () => {
    for (const lane of ["HA", "OP"]) {
      const [result] = check(SOURCE, { kind: "branch-to", decisions: { lanes: ["AG"] }, to: { lanes: [lane] } });
      assert.strictEqual(result.status, "holds", lane);
    }
  });

  it("is named with all its lanes, in any order, and passed as any of them", () => {
    for (const name of ["HA+OP: Joint review", "OP ＋ HA: Joint review"]) {
      const [result] = check(SOURCE, mustPass("AG: ((End))", name));
      assert.strictEqual(result.status, "violated", name);
      assert.deepStrictEqual(result.way.slice(-2), ["AG:Answer", "AG:End"]);
    }
    const [lanes] = check(SOURCE, mustPass("AG: ((End))", { lanes: ["OP"] }));
    assert.strictEqual(lanes.status, "violated");
  });

  it("refuses it named with one of its lanes alone, as the parser does", () => {
    for (const name of ["HA: Joint review", "OP: Joint review"]) {
      assert.throws(
        () => check(SOURCE, mustPass("AG: ((End))", name)),
        (error) =>
          error instanceof PolicyError &&
          error.message.includes(`the step "${name}" does not name all the lanes of the step across lanes "HA+OP: Joint review"; write it as "HA+OP: Joint review"`),
        name
      );
    }
    assert.throws(() => check(SOURCE, mustPass("AG: ((End))", "AG+HA: Joint review")), PolicyError);
  });

  it("names it with all its lanes in its text, in English and in Japanese", () => {
    const diagram = parse(SOURCE);
    const results = checkPolicy(diagram, { rules: [mustPass("AG: ((End))", "AG: Answer")] });
    assert.match(policyText(diagram, results), /Human \+ Operator: Joint review/);
    assert.match(policyText(diagram, results, { locale: "ja" }), /Human＋Operator：Joint review/);
  });

  it("still finds no step of that name in a lane it does not cover", () => {
    assert.throws(() => check(SOURCE, mustPass("AG: ((End))", "AG: Joint review")), PolicyError);
  });
});
