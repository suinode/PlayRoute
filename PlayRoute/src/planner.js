/* PlayRoute — route calculation has no network or UI dependencies. */
const Planner = (() => {
  const speed = 4000 / 60;
  const order = (a, b) => {
    for (let i = 0; i < Math.min(a.length, b.length); i++) {
      if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
    }
    return a.length - b.length;
  };
  // 분할 정복 · 병합 정렬: 출발점 기준으로 후보 배열을 안정 정렬한다.
  function mergeSort(items, key) {
    if (items.length < 2) return items.slice();
    const mid = Math.floor(items.length / 2);
    const left = mergeSort(items.slice(0, mid), key);
    const right = mergeSort(items.slice(mid), key);
    const out = [];
    let i = 0,
      j = 0;
    while (i < left.length && j < right.length) {
      if (order(key(left[i]), key(right[j])) <= 0) out.push(left[i++]);
      else out.push(right[j++]);
    }
    return out.concat(left.slice(i), right.slice(j));
  }
  // 자료구조 · 이진 최소 힙: 누적 거리가 가장 짧은 노드를 꺼낸다.
  class MinHeap {
    constructor() {
      this.items = [];
    }
    push(item) {
      const a = this.items;
      let index = a.length;
      a.push(item);
      while (index > 0) {
        const parent = (index - 1) >> 1;
        if (a[parent][0] <= item[0]) break;
        a[index] = a[parent];
        index = parent;
      }
      a[index] = item;
    }
    pop() {
      const a = this.items,
        result = a[0],
        last = a.pop();
      if (!a.length) return result;
      let i = 0;
      while (2 * i + 1 < a.length) {
        let child = 2 * i + 1;
        if (child + 1 < a.length && a[child + 1][0] < a[child][0]) child++;
        if (a[child][0] >= last[0]) break;
        a[i] = a[child];
        i = child;
      }
      a[i] = last;
      return result;
    }
  }
  // 자료구조 · 인접 리스트: 방향과 구간 길이를 저장한다.
  function adjacency(graph) {
    const adj = graph.nodes.map(() => []);
    for (const [a, b, m, dir] of graph.edges) {
      adj[a].push([b, m]);
      if (dir === 2) adj[b].push([a, m]);
    }
    return adj;
  }
  // 다익스트라: 출발 노드에서 각 노드까지의 거리와 부모를 기록한다.
  function dijkstra(adj, from, traceTo = -1) {
    const distances = Array(adj.length).fill(Infinity);
    const parents = Array(adj.length).fill(-1),
      trace = [],
      heap = new MinHeap();
    distances[from] = 0;
    heap.push([0, from]);
    while (heap.items.length) {
      const [d, u] = heap.pop();
      if (d !== distances[u]) continue;
      const changes = traceTo >= 0 ? [] : null;
      if (changes) trace.push({ node: u, distance: d, changes });
      if (u === traceTo) break;
      for (const [v, w] of adj[u]) {
        if (d + w < distances[v]) {
          distances[v] = d + w;
          parents[v] = u;
          if (changes) changes.push({ node: v, distance: d + w });
          heap.push([d + w, v]);
        }
      }
    }
    return { distances, parents, trace };
  }
  function makeRouter(graph) {
    const adj = adjacency(graph),
      cache = new Map();
    function leg(a, b) {
      if (!cache.has(a)) cache.set(a, dijkstra(adj, a));
      const { distances, parents } = cache.get(a),
        meters = distances[b];
      if (!Number.isFinite(meters)) return null;
      const path = [];
      for (let node = b; node !== -1; node = parents[node]) path.push(node);
      return {
        meters,
        minutes: Math.ceil(meters / speed),
        path: path.reverse(),
      };
    }
    return { leg, trace: (a, b) => dijkstra(adj, a, b).trace };
  }
  const holidayCalendar = new Intl.DateTimeFormat("en-u-ca-dangi", {
    timeZone: "Asia/Seoul",
    month: "numeric",
    day: "numeric",
  });
  function majorHoliday(date, offset) {
    const d = new Date(date + "T03:00:00Z");
    d.setUTCDate(d.getUTCDate() + offset);
    const parts = Object.fromEntries(
      holidayCalendar.formatToParts(d).map((p) => [p.type, p.value]),
    );
    return (
      (parts.month === "1" && parts.day === "1") ||
      (parts.month === "8" && parts.day === "15")
    );
  }
  function dayInfo(date) {
    const weekday = new Date(date + "T03:00:00Z").getUTCDay();
    return {
      weekday,
      holiday: majorHoliday(date, 0),
      holidayBreak: [-1, 0, 1].some((offset) => majorHoliday(date, offset)),
      newYear: date.endsWith("-01-01"),
    };
  }
  function windows(place, day) {
    if (
      (place.closedDays || []).includes(day.weekday) ||
      (place.holiday === "day" && day.holiday) ||
      (place.holiday === "break" && day.holidayBreak) ||
      (place.closedJan1 && day.newYear)
    )
      return [];
    if (place.weekly) return place.weekly[day.weekday];
    return [0, 6].includes(day.weekday) ? place.weekend : place.weekday;
  }
  function slot(arrival, duration, intervals) {
    for (const [open, close, lastAdmission = close] of intervals) {
      const start = Math.max(open, arrival);
      if (start <= lastAdmission && start + duration <= close)
        return [start, start + duration];
    }
    return null;
  }
  function validate(req) {
    const validDate =
      /^\d{4}-\d{2}-\d{2}$/.test(req.date) &&
      !isNaN(Date.parse(req.date + "T03:00:00Z")) &&
      new Date(req.date + "T03:00:00Z").toISOString().slice(0, 10) === req.date;
    if (
      !validDate ||
      !Number.isInteger(req.start) ||
      !Number.isInteger(req.end) ||
      req.start < 0 ||
      req.end > 1440 ||
      req.start >= req.end
    )
      throw Error("날짜와 모임 시간을 확인해 줘. 종료는 시작보다 늦어야 해.");
    if (!Number.isSafeInteger(req.budget) || req.budget < 0)
      throw Error("예산은 0원 이상의 정수로 입력해 줘.");
    if (
      !req.types?.length ||
      new Set(req.types).size !== req.types.length ||
      req.types.some((t) => !["food", "cafe", "culture"].includes(t))
    )
      throw Error("방문할 장소 유형을 하나 이상 선택해 줘.");
    if (!["walk", "cost"].includes(req.goal))
      throw Error("최적화 기준을 선택해 줘.");
  }

  function rank(goal, walk, cost, ...tie) {
    return goal === "walk" ? [walk, cost, ...tie] : [cost, walk, ...tie];
  }

  function prepare(req, data, router) {
    const origin = req.originNode ?? data.station.node,
      day = dayInfo(req.date);
    const rejected = {},
      usable = [],
      hours = new Map();
    for (const p of data.places) {
      if (!req.types.includes(p.cat)) continue;
      const intervals = windows(p, day);
      if (!intervals.length) rejected[p.id] = "휴무";
      else if (p.price > req.budget) rejected[p.id] = "예산 초과";
      else if (!router.leg(origin, p.node)) rejected[p.id] = "연결 경로 없음";
      else {
        usable.push(p);
        hours.set(p.id, intervals);
      }
    }
    // 자료구조 · Map: 두 전략이 동일한 방향별 구간 비용과 실제 경로를 조회한다.
    const legs = new Map();
    const nodes = new Set([origin, ...usable.map((p) => p.node)]);
    for (const from of nodes) {
      const row = new Map();
      for (const p of usable) row.set(p.node, router.leg(from, p.node));
      legs.set(from, row);
    }
    const candidates = mergeSort(usable, (p) =>
      rank(req.goal, legs.get(origin).get(p.node).minutes, p.price, p.id),
    );
    return { req, origin, hours, legs, candidates, rejected };
  }

  function nextVisit(ctx, state, p) {
    const leg = ctx.legs.get(state.node).get(p.node);
    if (!leg) return { reason: "연결 경로 없음" };
    const cost = state.cost + p.price;
    if (cost > ctx.req.budget) return { reason: "예산 초과" };
    const arrival = state.time + leg.minutes;
    const stay = slot(arrival, p.duration, ctx.hours.get(p.id));
    if (!stay) return { reason: "영업시간 부족" };
    if (stay[1] > ctx.req.end) return { reason: "종료 시각 초과" };
    return {
      state: {
        node: p.node,
        time: stay[1],
        cost,
        walk: state.walk + leg.minutes,
      },
      step: {
        id: p.id,
        arrival,
        begin: stay[0],
        end: stay[1],
        minutes: leg.minutes,
        meters: leg.meters,
        path: leg.path,
      },
    };
  }

  const initial = (ctx) => ({
    node: ctx.origin,
    time: ctx.req.start,
    cost: 0,
    walk: 0,
  });
  function complete(req, state, steps) {
    const ids = steps.map((s) => s.id);
    return {
      score: rank(
        req.goal,
        state.walk,
        state.cost,
        state.time - req.start,
        ...ids,
      ),
      cost: state.cost,
      walk: state.walk,
      end: state.time,
      steps: steps.slice(),
    };
  }
  function trace(kind, route, message, events, stats) {
    stats.eventCount++;
    if (events.length < 240)
      events.push({ kind, route: route.slice(), message });
  }

  // 알고리즘: 백트래킹 유형·장소를 선택하고 되돌아가며 최선의 완성 코스를 찾는다.
  function backtracking(ctx) {
    const clock = performance.now(),
      events = [];
    const stats = {
      states: 0,
      checks: 0,
      complete: 0,
      cut: 0,
      eventCount: 0,
      reasons: {},
    };
    let best = null;
    // 자료구조 : 스택
    const steps = [],
      ids = [],
       // 자료구조 : 집합(Set)
      used = new Set();
    function cut(reason, name) {
      stats.cut++;
      stats.reasons[reason] = (stats.reasons[reason] || 0) + 1;
      trace("제외", ids, name + " · " + reason, events, stats);
    }
    function visit(state) {
      stats.states++;
      if (used.size === ctx.req.types.length) {
        stats.complete++;
        const plan = complete(ctx.req, state, steps);
        if (!best || order(plan.score, best.score) < 0) {
          best = plan;
          trace(
            "최적 갱신",
            ids,
            "도보 " +
              best.walk +
              "분 · " +
              best.cost.toLocaleString("ko-KR") +
              "원",
            events,
            stats,
          );
        }
        return;
      }
      for (const p of ctx.candidates) {
        if (used.has(p.cat)) continue;
        stats.checks++;
        const next = nextVisit(ctx, state, p);
        if (next.reason) {
          cut(next.reason, p.name);
          continue;
        }
        const lowerBound = rank(ctx.req.goal, next.state.walk, next.state.cost);
        if (best && order(lowerBound, best.score.slice(0, 2)) > 0) {
          cut("현재 최적값 초과", p.name);
          continue;
        }
        used.add(p.cat);
        ids.push(p.id);
        steps.push(next.step);
        trace("방문", ids, p.name + " 방문 검토", events, stats);
        visit(next.state);
        steps.pop();
        ids.pop();
        used.delete(p.cat);
        trace("되돌림", ids, p.name + " 검토 완료", events, stats);
      }
    }
    visit(initial(ctx));
    return { best, stats, events, elapsed: performance.now() - clock };
  }

  // 그리디: 지금 방문 가능한 후보를 한 번씩 검사하고 가장 유리한 한 곳을 확정한다.
  function greedy(ctx) {
    const clock = performance.now(),
      events = [],
      steps = [],
      ids = [],
      //자료구조 · 집합(Set)
      used = new Set();
    const stats = { checks: 0, eventCount: 0 };
    let state = initial(ctx);
    while (used.size < ctx.req.types.length) {
      let choice = null;
      const reasons = new Set();
      for (const p of ctx.candidates) {
        if (used.has(p.cat)) continue;
        stats.checks++;
        const next = nextVisit(ctx, state, p);
        if (next.reason) {
          reasons.add(next.reason);
          trace("제외", ids, p.name + " · " + next.reason, events, stats);
          continue;
        }
        const key = rank(
          ctx.req.goal,
          next.step.minutes,
          p.price,
          next.state.time,
          p.id,
        );
        trace(
          "후보 검토",
          ids,
          p.name +
            " · 도보 " +
            next.step.minutes +
            "분 · " +
            p.price.toLocaleString("ko-KR") +
            "원",
          events,
          stats,
        );
        if (!choice || order(key, choice.key) < 0) choice = { p, next, key };
      }
      if (!choice) {
        const remaining = ctx.req.types.filter((t) => !used.has(t));
        trace(
          "선택 중단",
          ids,
          "남은 유형에서 방문 가능한 다음 장소가 없어.",
          events,
          stats,
        );
        return {
          plan: null,
          remaining,
          reasons: [...reasons],
          events,
          stats,
          elapsed: performance.now() - clock,
        };
      }
      used.add(choice.p.cat);
      ids.push(choice.p.id);
      steps.push(choice.next.step);
      state = choice.next.state;
      trace(
        "선택 확정",
        ids,
        choice.p.name +
          " · 남은 예산 " +
          (ctx.req.budget - state.cost).toLocaleString("ko-KR") +
          "원 · 남은 시간 " +
          (ctx.req.end - state.time) +
          "분",
        events,
        stats,
      );
    }
    return {
      plan: complete(ctx.req, state, steps),
      remaining: [],
      reasons: [],
      events,
      stats,
      elapsed: performance.now() - clock,
    };
  }

  function solve(req, data, router) {
    validate(req);
    const ctx = prepare(req, data, router);
    const optimal = backtracking(ctx);
    return {
      ...optimal,
      greedy: greedy(ctx),
      candidates: ctx.candidates.map((p) => p.id),
      rejected: ctx.rejected,
      missing: req.types.filter(
        (t) => !ctx.candidates.some((p) => p.cat === t),
      ),
    };
  }
  return { solve, makeRouter, mergeSort, dijkstra, dayInfo, windows, slot };
})();
if (typeof module !== "undefined" && module.exports) module.exports = Planner;
