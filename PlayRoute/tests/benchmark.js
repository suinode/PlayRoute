/* Compare the two searches after their common route table is ready. */
const Planner = require("../src/planner.js");
const data = require("../data/hongdae/places.json");
const graph = require("../data/hongdae/graph.json");
const router = Planner.makeRouter(graph);
const req = {
  date: "2026-12-11",
  start: 720,
  end: 1200,
  budget: 100000,
  types: ["food", "cafe", "culture"],
  goal: "walk",
  originNode: data.station.node,
};
for (let i = 0; i < 10; i++) Planner.solve(req, data, router);
const samples = { greedy: [], backtracking: [] };
let out;
for (let i = 0; i < 31; i++) {
  out = Planner.solve(req, data, router);
  samples.greedy.push(out.greedy.elapsed);
  samples.backtracking.push(out.elapsed);
}
function median(rows) {
  return rows
    .slice()
    .sort((a, b) => a - b)
    [Math.floor(rows.length / 2)].toFixed(3);
}
console.log("홍대입구역 · 12:00~20:00 · 도보 최소 · 워밍업 10회, 측정 31회");
console.table([
  {
    전략: "그리디",
    후보검토: out.greedy.stats.checks,
    도보분: out.greedy.plan.walk,
    중앙값ms: median(samples.greedy),
  },
  {
    전략: "백트래킹",
    후보검토: out.stats.checks,
    도보분: out.best.walk,
    중앙값ms: median(samples.backtracking),
  },
]);
