/**
 * A plain reference for the scenarios of a diagram, written from their
 * definition (DD-088) and not from `src/scenarios.ts`: no limits, nothing
 * fast, meant to be believed by reading. It finds every set by trying all
 * steps, and a scenario by following the arrows anew after each answer.
 */

/** The steps reached from some steps (they too) along arrows `[from, to]` */
function reach(from, arrows) {
  const seen = new Set(from);
  for (const s of seen) for (const a of arrows) if (a.from === s) seen.add(a.to);
  return seen;
}

/** The arrows that a depth-first walk from the starts, then from every other step, finds leading to a step still on its way */
function waysBack(steps, arrows, starts) {
  const met = new Set();
  const back = new Set();
  const walk = (step, way) => {
    met.add(step);
    for (const a of arrows.filter((x) => x.from === step)) {
      if ([...way, step].includes(a.to)) back.add(a);
      else if (!met.has(a.to)) walk(a.to, [...way, step]);
    }
  };
  for (const s of [...starts, ...steps]) if (!met.has(s)) walk(s, []);
  return back;
}

/** For each step, the ways back that stay taken there: those of the outermost loops of every knot that holds it. And how deep the knot of each way back lies in others */
function roundsOf(steps, arrows, back) {
  const forward = arrows.filter((a) => !back.has(a));
  // The loop of a way back from X to Y: the steps on a way from Y to X without ways back
  const loop = new Map([...back].map((b) => [b, new Set([...reach([b.to], forward)].filter((s) => reach([s], forward).has(b.from)))]));
  const inside = (a, b) => loop.get(b).has(a.to) && (a.to !== b.to || (loop.get(a).size < loop.get(b).size && [...loop.get(a)].every((s) => loop.get(b).has(s))));
  const rounds = new Map(steps.map((s) => [s, new Set()]));
  const depth = new Map();
  const untie = (left, deep) => {
    const from = new Map(steps.map((s) => [s, reach([s], left)]));
    const outermost = new Set();
    for (const step of steps) {
      const knot = steps.filter((s) => from.get(step).has(s) && from.get(s).has(step));
      const own = left.filter((a) => back.has(a) && knot.includes(a.from) && knot.includes(a.to));
      for (const b of own.filter((x) => !own.some((y) => inside(x, y)))) {
        outermost.add(b);
        rounds.get(step).add(b);
        depth.set(b, deep);
      }
    }
    if (outermost.size > 0) untie(left.filter((a) => !outermost.has(a)), deep + 1);
  };
  untie(arrows, 0);
  return { rounds, depth };
}

/** a, b, ..., z, aa, ab, ... */
const letter = (i) => (i < 26 ? "" : letter(Math.floor(i / 26) - 1)) + String.fromCharCode(97 + (i % 26));

/**
 * Every scenario of a parsed diagram, one after the other, in the form of
 * `listScenarios`. The definition leaves two orders open, so nothing should
 * be read from them here where there is parallel work: which of two parallel
 * decisions is asked first (the order of the list), and which of two steps
 * comes first that do not lead to each other (the order of the steps).
 */
export function* referenceScenarios(diagram) {
  const steps = diagram.nodes.map((n) => n.id);
  const isDecision = new Set(diagram.nodes.filter((n) => n.type === "decision").map((n) => n.id));
  // Lines without a head are no ways; two arrows alike in ends and label are one
  const headed = diagram.edges.filter((e) => e.heads !== "none");
  const arrows = headed.filter((e, i) => headed.findIndex((x) => x.from === e.from && x.to === e.to && x.label === e.label) === i);
  const typed = diagram.nodes.filter((n) => n.type === "start").map((n) => n.id);
  const loose = steps.filter((s) => !arrows.some((a) => a.to === s && a.from !== s));
  const starts = typed.length > 0 ? typed : loose.length > 0 ? loose : steps.slice(0, 1);
  const back = waysBack(steps, arrows, starts);
  const { rounds, depth } = roundsOf(steps, arrows, back);
  const isEnd = (step) => !arrows.some((a) => a.from === step);

  // A visit: a step in a pass, the ways back already taken that stay taken there
  const visits = new Map();
  const visit = (step, taken) => {
    const pass = [...rounds.get(step)].filter((b) => taken.includes(b));
    const key = JSON.stringify([step, pass.map((b) => arrows.indexOf(b)).sort()]);
    if (!visits.has(key)) visits.set(key, { step, pass });
    return visits.get(key);
  };
  // The ways on from a visit. A way back taken starts everything inside its knot anew: what is taken there and not in the knots around it is forgotten
  const waysOn = (v) =>
    (v.on ??= arrows
      .filter((a) => a.from === v.step && !v.pass.includes(a))
      .map((a) => ({ arrow: a, to: visit(a.to, back.has(a) ? [...v.pass.filter((b) => depth.get(b) <= depth.get(a)), a] : v.pass) })));
  const search = (v) => {
    const seen = new Set([v]);
    for (const x of seen) for (const w of waysOn(x)) seen.add(w.to);
    return [...seen].some((x) => isEnd(x.step));
  };
  const canEnd = (v) => (v.ends ??= search(v));
  const couldEnd = (step) => [...reach([step], arrows)].some(isEnd);
  // The answers of a decision: not one that could lead to an end and no longer does, unless all are such
  const answers = (v) => {
    const good = waysOn(v).filter((w) => canEnd(w.to) || !couldEnd(w.to.step));
    return good.length > 0 ? good : waysOn(v);
  };

  /** The visits of the course so far, each after all that lead to it: a visit is put before everything that follows it */
  const course = (start, chosen) => {
    const order = [];
    const met = new Set();
    const put = (v) => {
      if (met.has(v)) return;
      met.add(v);
      for (const w of taken(v, chosen).reverse()) put(w.to);
      order.unshift(v);
    };
    put(start);
    return order;
  };
  const taken = (v, chosen) => (!isDecision.has(v.step) ? [...waysOn(v)] : chosen.has(v) ? [chosen.get(v)] : []);

  function* complete(start, chosen) {
    const order = course(start, chosen);
    const open = order.find((v) => isDecision.has(v.step) && !chosen.has(v) && answers(v).length > 0);
    if (open === undefined) yield written(start, order, chosen);
    else for (const answer of answers(open)) yield* complete(start, new Map(chosen).set(open, answer));
  }

  const written = (start, order, chosen) => {
    // The parts of parallel work: a letter for each step that a fork leads to; where parts meet, what they share
    const part = new Map([[start, []]]);
    for (const v of order) {
      const next = [...new Set(taken(v, chosen).map((w) => w.to))];
      next.forEach((to, i) => {
        const mine = next.length > 1 ? [...part.get(v), letter(i)] : part.get(v);
        const other = part.get(to) ?? mine;
        const differ = mine.findIndex((p, k) => p !== other[k]);
        part.set(to, differ < 0 ? mine : mine.slice(0, differ));
      });
    }
    return {
      start: start.step,
      answers: order.flatMap((v, step) => (chosen.has(v) ? [{ decision: v.step, label: chosen.get(v).arrow.label, to: chosen.get(v).to.step, step }] : [])),
      steps: order.map((v) => ({ id: v.step, branch: part.get(v).join(".") })),
    };
  };

  for (const s of starts) yield* complete(visit(s, []), new Map());
}
