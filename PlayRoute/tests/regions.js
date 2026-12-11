// Run with Node.js. Exhaustive enumeration is intentionally independent of pruning.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const P = require("../src/planner.js");
const Origin = require("../src/origin.js");
const manifest = require("../data/manifest.json");
const input = {
  date: "2026-12-11",
  start: 720,
  end: 1200,
  budget: 100000,
  types: ["food", "cafe", "culture"],
  goal: "walk",
};
const read = (name) =>
  JSON.parse(fs.readFileSync(path.join(__dirname, "../data", name), "utf8"));
function compare(left, right) {
  for (let i = 0; i < left.length; i++) {
    if (left[i] < right[i]) return -1;
    if (left[i] > right[i]) return 1;
  }
  return 0;
}
function exhaustive(data, req, router) {
  const day = P.dayInfo(req.date);
  let best = null;
  function visit(node, time, walk, cost, ids, types) {
    if (ids.length === req.types.length) {
      const score = [
        ...(req.goal === "walk" ? [walk, cost] : [cost, walk]),
        time - req.start,
        ...ids,
      ];
      if (!best || compare(score, best) < 0) best = score;
      return;
    }
    for (const p of data.places) {
      if (!req.types.includes(p.cat) || types.includes(p.cat)) continue;
      const leg = router.leg(node, p.node);
      if (!leg || cost + p.price > req.budget) continue;
      const stay = P.slot(time + leg.minutes, p.duration, P.windows(p, day));
      if (stay && stay[1] <= req.end)
        visit(
          p.node,
          stay[1],
          walk + leg.minutes,
          cost + p.price,
          [...ids, p.id],
          [...types, p.cat],
        );
    }
  }
  visit(req.originNode, req.start, 0, 0, [], []);
  return best;
}

// One-way edge, forbidden connector, metric threshold, tied edges, original graph immutability.
const toy = {
  nodes: [
    [0, 0],
    [0, 0.001],
    [0.0001, 0.0005],
  ],
  edges: [
    [0, 1, 100, 1],
    [0, 2, 55, 2],
  ],
  startEdges: [0],
};
const box = [-0.01, -0.01, 0.01, 0.01];
const pin = Origin.nearest(toy, box, [0.0001, 0.0005], 75);
assert(pin && pin.index === 0 && pin.t === 0.5);
const joined = Origin.connect(toy, pin),
  router = P.makeRouter(joined.graph);
assert.equal(router.leg(joined.node, 0), null);
assert.equal(router.leg(joined.node, 1).meters, 50);
assert.equal(router.leg(0, joined.node).meters, 50);
assert.equal(router.leg(1, joined.node), null);
assert.deepEqual(toy.edges, [
  [0, 1, 100, 1],
  [0, 2, 55, 2],
]);
assert.equal(
  Origin.connect(toy, Origin.nearest(toy, box, [0, 0.001], 75)).node,
  1,
);
assert.equal(Origin.nearest(toy, box, [75.001 / 111195, 0.0005], 75), null);
assert.ok(Origin.nearest(toy, box, [75 / 111195, 0.0005], 75));
assert.equal(Origin.nearest(toy, box, [0, 0.02], 75), null);
assert.equal(Origin.nearest({ ...toy, startEdges: [] }, box, [0, 0], 75), null);
const tied = {
  ...toy,
  edges: [toy.edges[0], toy.edges[0]],
  startEdges: [1, 0],
};
assert.equal(Origin.nearest(tied, box, [0, 0.0005], 75).index, 0);
const fixtures = {
  station: [21, 15000, 921],
  place: [17, 18500, 917],
  map: [18, 18500, 918],
};
let checked = 0;
for (const r of manifest.regions) {
  const data = read(r.files.places),
    g = read(r.files.graph);
  const before = JSON.stringify(g);
  const cafe = data.places.find((p) => p.cat === "cafe");
  const target =
    r.id === "hongdae" ? [37.5548848, 126.92915935] : [cafe.lat, cafe.lon];
  const snap = Origin.nearest(g, r.bbox, target, manifest.snapLimitMeters);
  const road = Origin.connect(g, snap);
  for (const [mode, node, graph] of [
    ["station", data.station.node, g],
    ["place", cafe.node, g],
    ["map", road.node, road.graph],
  ]) {
    const router = P.makeRouter(graph);
    for (const date of ["2026-12-11", "2026-12-12"])
      for (const goal of ["walk", "cost"]) {
        const req = { ...input, date, goal, originNode: node };
        const out = P.solve(req, data, router);
        assert.deepEqual(out.best.score, exhaustive(data, req, router));
        for (const plan of [out.best, out.greedy.plan]) {
          assert.equal(plan.steps[0].path[0], node);
          assert.equal(
            new Set(
              plan.steps.map(
                (step) => data.places.find((p) => p.id === step.id).cat,
              ),
            ).size,
            3,
          );
        }
        if (r.id === "hongdae" && date === input.date && goal === "walk") {
          assert.deepEqual(
            [out.best.walk, out.best.cost, out.best.end],
            fixtures[mode],
          );
          if (mode === "station") assert.equal(out.greedy.plan.walk, 25);
          if (mode === "place") assert.equal(out.best.steps[0].minutes, 0);
        }
        checked++;
      }
  }
  assert.equal(before, JSON.stringify(g));
  if (r.id === "seochon") {
    assert.equal(
      P.solve(
        { ...input, date: "2026-12-14", types: ["culture"] },
        data,
        P.makeRouter(g),
      ).best,
      null,
    );
    const museum = data.places.find((p) => p.name === "이상의집");
    assert.deepEqual(
      P.slot(700, 60, P.windows(museum, P.dayInfo(input.date))),
      [780, 840],
    );
  }
  if (r.id === "hongdae") {
    assert.equal(P.windows(cafe, P.dayInfo("2026-12-12"))[0][0], 480);
    assert.equal(P.windows(cafe, P.dayInfo("2026-12-13"))[0][0], 540);
  }
  if (r.id === "yeonnam") {
    const thai = data.places.find((p) => p.name === "툭툭누들타이");
    assert.deepEqual(P.windows(thai, P.dayInfo("2026-12-16")), []);
  }
}
console.log(
  checked +
    " regional inputs matched exhaustive enumeration; map, direction and schedule checks passed.",
);
