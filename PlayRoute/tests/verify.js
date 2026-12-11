/* Independent exhaustive oracle. Node 18+; no external npm dependencies. */
const assert = require("node:assert/strict");
const P = require("../src/planner.js"),
  data = require("../data/seongsu/places.json"),
  graph = require("../data/seongsu/graph.json");
const router = P.makeRouter(graph);
const groups = ["food", "cafe", "culture"];
const dist = new Map();
for (const [a, b, w, dir] of graph.edges) {
  const add = (i, j) =>
    dist.set(i + "," + j, Math.min(dist.get(i + "," + j) ?? Infinity, w));
  add(a, b);
  if (dir === 2) add(b, a);
}
function compare(a, b) {
  for (let i = 0; i < a.length; i++) {
    if (a[i] < b[i]) return -1;
    if (a[i] > b[i]) return 1;
  }
  return 0;
}
function* routes(types, path = []) {
  if (!types.length) {
    yield path;
    return;
  }
  for (const type of types) {
    for (const place of data.places.filter((p) => p.cat === type)) {
      yield* routes(
        types.filter((x) => x !== type),
        path.concat(place),
      );
    }
  }
}
function score(request, seq, day = P.dayInfo(request.date)) {
  let time = request.start,
    node = data.station.node,
    walk = 0,
    cost = 0;
  for (const p of seq) {
    const leg = router.leg(node, p.node);
    if (!leg) return null;
    walk += leg.minutes;
    time += leg.minutes;
    cost += p.price;
    let validEnd = Infinity;
    for (const [open, close, last = close] of P.windows(p, day)) {
      const begin = Math.max(time, open);
      if (begin <= last && begin + p.duration <= close)
        validEnd = Math.min(validEnd, begin + p.duration);
    }
    if (!Number.isFinite(validEnd)) return null;
    time = validEnd;
    node = p.node;
  }
  if (cost > request.budget || time > request.end) return null;
  const pair = request.goal === "walk" ? [walk, cost] : [cost, walk];
  return [...pair, time - request.start, ...seq.map((p) => p.id)];
}
function verifySteps(req, best) {
  let prev = data.station.node,
    clock = req.start,
    sum = 0,
    walk = 0;
  for (const s of best.steps) {
    const p = data.places.find((p) => p.id === s.id);
    assert.equal(s.path[0], prev);
    assert.equal(s.path.at(-1), p.node);
    const length = s.path
      .slice(1)
      .reduce((n, node, i) => n + dist.get(s.path[i] + "," + node), 0);
    assert.ok(Math.abs(length - s.meters) < 0.00001);
    assert.equal(s.minutes, Math.ceil(length / (4000 / 60)));
    assert.equal(clock + s.minutes, s.arrival);
    assert.ok(s.begin >= s.arrival);
    assert.equal(s.end - s.begin, p.duration);
    clock = s.end;
    prev = p.node;
    sum += p.price;
    walk += s.minutes;
  }
  assert.equal(walk, best.walk);
  assert.equal(sum, best.cost);
  assert.equal(clock, best.end);
}
const testGraph = [
  [
    [1, 5],
    [2, 3],
  ],
  [
    [2, 4],
    [3, 7],
  ],
  [[4, 4]],
  [[5, 5]],
  [
    [3, 3],
    [5, 2],
  ],
  [],
  [],
];
assert.equal(P.dijkstra(testGraph, 0).distances[5], 9);
assert.equal(P.dijkstra(testGraph, 0).distances[6], Infinity);
assert.deepEqual(P.slot(600, 60, [[600, 660]]), [600, 660]);
assert.deepEqual(
  P.slot(601, 60, [
    [600, 660],
    [690, 760],
  ]),
  [690, 750],
);
assert.equal(P.slot(601, 60, [[600, 660]]), null);
assert.deepEqual(
  P.mergeSort(
    [
      { a: 1, b: 2 },
      { a: 1, b: 1 },
    ],
    (p) => [p.a],
  ).map((p) => p.b),
  [2, 1],
);
assert.equal(P.dayInfo("2026-02-17").holiday, true);
assert.equal(P.dayInfo("2026-09-25").holiday, true);
assert.equal(P.dayInfo("2026-12-11").holidayBreak, false);
const base = {
  date: "2026-12-11",
  start: 780,
  end: 1020,
  budget: 30000,
  goal: "walk",
  types: groups,
};
for (const change of [
  { budget: -1 },
  { types: [] },
  { end: 501 },
  { date: "2026-02-31" },
])
  assert.throws(() => P.solve({ ...base, ...change }, data, router));
const emptyRouter = { leg: () => null };
assert.equal(P.solve(base, data, emptyRouter).best, null);
// Schedule every next prefix independently and check the greedy decision.
function greedyOracle(request, day) {
  const path = [];
  while (path.length < request.types.length) {
    const options = data.places
      .filter(
        (p) =>
          request.types.includes(p.cat) &&
          !path.some((prev) => prev.cat === p.cat),
      )
      .map((p) => ({ p, score: score(request, path.concat(p), day) }))
      .filter((v) => v.score !== null);
    options.sort((a, b) => compare(a.score, b.score));
    if (!options.length) return null;
    path.push(options[0].p);
  }
  return score(request, path, day);
}

// Test B from the implementation specification.
const walking = [
  [0, 2, 4, 5],
  [2, 0, 6, 7],
  [4, 6, 0, 1],
  [5, 7, 1, 0],
];
const smallRouter = {
  leg: (a, b) => ({
    minutes: walking[a][b],
    meters: walking[a][b] * 60,
    path: [a, b],
  }),
};
const fixture = {
  station: { node: 0 },
  places: [
    ["A1", 1, "food", 10000],
    ["A2", 2, "food", 12000],
    ["B1", 3, "cafe", 5000],
  ].map(([id, node, cat, price]) => ({
    id,
    name: id,
    node,
    cat,
    price,
    duration: 30,
    weekday: [[540, 1080]],
    weekend: [[540, 1080]],
  })),
};
const sample = {
  ...base,
  start: 600,
  end: 720,
  budget: 20000,
  types: ["food", "cafe"],
};
const { best, greedy } = P.solve(sample, fixture, smallRouter);
assert.deepEqual(greedy.plan.score, [9, 15000, 69, "A1", "B1"]);
assert.deepEqual(best.score, [5, 17000, 65, "A2", "B1"]);
const finishesEarly = P.solve({ ...sample, end: 665 }, fixture, smallRouter);
assert.equal(finishesEarly.greedy.plan, null);
assert.equal(finishesEarly.best.end, 665);
const onBudget = P.solve(
  { ...sample, budget: 15000, goal: "cost" },
  fixture,
  smallRouter,
);
assert.deepEqual(
  onBudget.greedy.plan.steps.map((step) => step.id),
  ["B1", "A1"],
);
assert.deepEqual(
  onBudget.best.steps.map((step) => step.id),
  ["A1", "B1"],
);
assert.equal(P.solve(base, data, emptyRouter).greedy.plan, null);
let greedySuccess = 0,
  greedyBest = 0;
let cases = 0,
  success = 0;
for (let mask = 1; mask < 8; mask++) {
  const types = groups.filter((_, i) => mask & (1 << i));
  const possible = [...routes(types)];
  for (const date of ["2026-12-11", "2026-12-12", "2026-12-14", "2026-09-25"])
    for (const goal of ["walk", "cost"])
      for (const budget of [0, 4800, 16799, 16800, 23500, 30000, 80000])
        for (const [start, end] of [
          [570, 700],
          [780, 1020],
          [1070, 1280],
        ]) {
          const request = { date, types, goal, budget, start, end };
          const day = P.dayInfo(date);
          const scores = possible
            .map((seq) => score(request, seq, day))
            .filter(Boolean)
            .sort(compare);
          const out = P.solve(request, data, router);
          assert.deepEqual(out.best?.score ?? null, scores[0] ?? null);
          if (out.best) {
            verifySteps(request, out.best);
            success++;
          }
          const greedyPlan = out.greedy.plan;
          assert.deepEqual(
            greedyPlan?.score ?? null,
            greedyOracle(request, day),
          );
          if (greedyPlan) {
            verifySteps(request, greedyPlan);
            assert.ok(
              out.best && compare(out.best.score, greedyPlan.score) <= 0,
            );
            greedySuccess++;
            if (compare(out.best.score, greedyPlan.score) === 0) greedyBest++;
          }
          cases++;
        }
}
console.log(
  cases +
    " inputs match exhaustive enumeration; " +
    success +
    " valid schedules; " +
    (cases - success) +
    " infeasible.",
);

console.log({
  greedySuccess,
  greedyBest,
  onlyBacktracking: success - greedySuccess,
});
