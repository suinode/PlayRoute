(() => {
  const $ = (id) => document.getElementById(id),
    form = $("conditions");
  const { manifest, regions } = PLAYROUTE;
  let region, data, baseGraph, graph, route, origin, map, places;
  let pickMap = null,
    pendingPin = null;
  const cats = { food: "맛집", cafe: "카페", culture: "놀거리" };
  const money = (n) => n.toLocaleString("ko-KR") + "원";
  const time = (n) =>
    String(Math.floor(n / 60)).padStart(2, "0") +
    ":" +
    String(n % 60).padStart(2, "0");
  const escape = (s) =>
    String(s).replace(
      /[&<>"]/g,
      (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
    );
  const link = (url, title) =>
    '<a href="' +
    escape(url) +
    '" target="_blank" rel="noopener">' +
    escape(title) +
    "</a>";
  const minutes = (s) =>
    s && /^\d\d:\d\d$/.test(s)
      ? Number(s.slice(0, 2)) * 60 + Number(s.slice(3))
      : NaN;
  let current = null,
    pathTrace = [],
    evidence = [],
    mode = "search";
  const today = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  $("date").value = today;
  function read() {
    return {
      originNode: origin.node,
      date: $("date").value,
      start: minutes($("start").value),
      end: minutes($("end").value),
      budget: $("budget").value === "" ? NaN : Number($("budget").value),
      types: [...form.querySelectorAll("[name=type]:checked")].map(
        (el) => el.value,
      ),
      goal: form.querySelector("[name=goal]:checked").value,
    };
  }
  function result(req, out) {
    const best = out.best;
    $("goal-tag").textContent =
      req.goal === "walk" ? "이동시간 최소" : "방문 비용 최소";
    map.setSteps(best?.steps || []);
    const metrics = [
      ["예상 도보", best ? best.walk + "분" : "—"],
      ["1인 예상 비용", best ? money(best.cost) : "—"],
      ["방문 장소", best ? best.steps.length + "곳" : "—"],
    ];
    $("metrics").innerHTML = metrics
      .map(
        ([label, value]) =>
          '<div class="metric"><small>' +
          label +
          "</small><strong>" +
          value +
          "</strong></div>",
      )
      .join("");
    if (!best) {
      let reason = out.missing.length
        ? "가능한 후보가 없는 유형 · " +
          out.missing.map((t) => cats[t]).join(", ")
        : "선택한 유형을 모두 방문할 수 있는 일정이 없어.";
      const causes = [
        ...new Set([
          ...Object.values(out.rejected),
          ...Object.keys(out.stats.reasons),
        ]),
      ]
        .filter((x) => x !== "현재 최적값 초과")
        .join(" · ");
      $("schedule").innerHTML =
        '<div class="empty"><strong>조건에 맞는 코스가 없어</strong><p>' +
        escape(reason) +
        "</p><small>" +
        escape(causes) +
        " · 모임 시간이나 예산, 방문 유형을 조정해 줘.</small></div>";
      return;
    }
    let body =
      '<div class="schedHead"><h2>방문 일정</h2><span>' +
      time(req.start) +
      " — " +
      time(best.end) +
      "</span></div>";
    body +=
      '<div class="stop"><button class="pin start" data-pin="0" aria-label="지도에서 출발점 강조">S</button><span class="time">' +
      time(req.start) +
      "</span><div><strong>" +
      escape(origin.name) +
      " 출발</strong>" +
      (origin.kind === "map"
        ? "<small>보행로 핀 · " +
          origin.lat.toFixed(5) +
          ", " +
          origin.lon.toFixed(5) +
          "</small>"
        : "") +
      "</div></div>";
    best.steps.forEach((s, i) => {
      const p = places.get(s.id),
        wait = s.begin - s.arrival;
      body +=
        '<div class="stop"><button class="pin" data-pin="' +
        (i + 1) +
        '" aria-label="지도에서 ' +
        escape(p.name) +
        ' 강조">' +
        (i + 1) +
        '</button><span class="time">' +
        time(s.arrival) +
        "</span><div><strong>" +
        escape(p.name) +
        "</strong><small>" +
        cats[p.cat] +
        " · 도보 " +
        s.minutes +
        "분 (" +
        Math.round(s.meters) +
        "m)" +
        (wait ? " · 대기 " + wait + "분" : "") +
        "</small><small>" +
        time(s.begin) +
        "–" +
        time(s.end) +
        " 체류 · " +
        escape(p.unit) +
        '</small></div><span class="price">' +
        money(p.price) +
        "</span></div>";
    });
    const wait = best.steps.reduce((n, s) => n + s.begin - s.arrival, 0);
    body +=
      '<p class="subtle">총 ' +
      (best.end - req.start) +
      "분 · 이동 " +
      best.walk +
      "분 · 대기 " +
      wait +
      "분 · 체류 " +
      (best.end - req.start - best.walk - wait) +
      "분</p>";
    $("schedule").innerHTML = body;
    $("schedule")
      .querySelectorAll("[data-pin]")
      .forEach((b) => (b.onclick = () => map.focus(Number(b.dataset.pin))));
  }
  let compareMaps = null;
  function drawComparisonMaps() {
    if (!$("comparison").open || !current?.best) return;
    if (!compareMaps) {
      compareMaps = {
        greedy: createMap($("greedyMap"), data, graph, origin),
        optimal: createMap($("optimalMap"), data, graph, origin),
      };
    }
    compareMaps.optimal.setSteps(current.best.steps);
    if (current.greedy.plan)
      compareMaps.greedy.setSteps(current.greedy.plan.steps);
  }
  function comparison(req, out) {
    const g = out.greedy.plan,
      b = out.best;
    const stops = (plan) =>
      '<ol class="compare-stops">' +
      plan.steps
        .map(
          (s) =>
            "<li><strong>" +
            escape(places.get(s.id).name) +
            "</strong><small>" +
            time(s.arrival) +
            " 도착 · " +
            time(s.end) +
            " 출발</small></li>",
        )
        .join("") +
      "</ol>";
    const failedTypes = out.greedy.remaining.map((t) => cats[t]).join(", ");
    const reasons = out.greedy.reasons.join(" · ");
    const greedyFailure =
      "<strong>코스 미완성</strong><small>남은 유형 · " +
      escape(failedTypes) +
      (reasons ? "<br>" + escape(reasons) : "") +
      "</small>";
    $("greedyStops").innerHTML = g ? stops(g) : greedyFailure;
    $("optimalStops").innerHTML = b
      ? stops(b)
      : "<strong>가능한 코스 없음</strong><small>모든 방문 조건을 만족하는 조합이 없어.</small>";
    $("comparisonInput").textContent = [
      region.label + " · " + origin.name + " 출발",
      req.date,
      time(req.start) + "–" + time(req.end),
      money(req.budget),
      req.types.map((t) => cats[t]).join("·"),
      req.goal === "walk" ? "이동시간 최소" : "방문 비용 최소",
    ].join("  ·  ");
    let finding;
    if (!b) finding = "선택한 조건을 모두 충족하는 코스가 없어.";
    else if (!g)
      finding =
        "그리디는 남은 유형을 방문하지 못했어. 백트래킹은 앞선 선택을 되짚어 완성 코스를 찾았어.";
    else if (g.steps.every((s, i) => s.id === b.steps[i].id))
      finding = "두 전략이 같은 장소를 같은 순서로 골랐어.";
    else if (req.goal === "walk" && g.walk > b.walk)
      finding =
        "백트래킹 코스는 그리디보다 " + (g.walk - b.walk) + "분 덜 걸어.";
    else if (req.goal === "cost" && g.cost > b.cost)
      finding =
        "백트래킹 코스의 1인 예상 비용이 " +
        money(g.cost - b.cost) +
        " 더 적어.";
    else if (g.walk > b.walk)
      finding =
        "예상 비용은 같고, 백트래킹 코스는 " +
        (g.walk - b.walk) +
        "분 덜 걸어.";
    else if (g.cost > b.cost)
      finding =
        "도보시간은 같고, 백트래킹 코스의 예상 비용이 " +
        money(g.cost - b.cost) +
        " 더 적어.";
    else finding = "도보시간과 예상 비용은 같고, 선택한 코스는 달라.";
    $("comparisonFinding").textContent = finding;
    const measure = (label, fmt) => [label, g ? fmt(g) : "—", b ? fmt(b) : "—"];
    const ms = (n) => (n < 0.1 ? "0.1 ms 미만" : n.toFixed(1) + " ms");
    const rows = [
      measure("총 도보", (p) => p.walk + "분"),
      measure("1인 비용", (p) => money(p.cost)),
      measure("총 소요", (p) => p.end - req.start + "분"),
      measure("종료 시각", (p) => time(p.end)),
      ["후보 검토", out.greedy.stats.checks + "회", out.stats.checks + "회"],
      ["탐색 시간", ms(out.greedy.elapsed), ms(out.elapsed)],
    ];
    $("comparisonMetrics").innerHTML = rows
      .map(
        ([key, a, c]) =>
          '<tr><th scope="row">' +
          key +
          "</th><td>" +
          a +
          "</td><td>" +
          c +
          "</td></tr>",
      )
      .join("");
    $("comparisonMaps").hidden = !b;
    $("greedyMap").hidden = !g;
    drawComparisonMaps();
  }
  $("comparison").addEventListener("toggle", drawComparisonMaps);
  let playTimer = null;
  function pauseTrace() {
    clearInterval(playTimer);
    playTimer = null;
    if ($("playTrace")) $("playTrace").textContent = "재생";
  }
  function updateTrace(index) {
    const slider = $("step");
    if (!slider) return;
    if (!evidence.length) {
      map.settled(null);
      $("traceOut").textContent = "표시할 탐색 단계가 없어.";
      return;
    }
    index = Math.max(0, Math.min(index, evidence.length - 1));
    slider.value = index;
    const e = evidence[index];
    let label = "";
    if (mode !== "road") {
      const branch = e.route.map((id) => places.get(id).name).join(" → ");
      label = e.kind + " · " + (branch ? branch + " ｜ " : "") + e.message;
      map.settled(null);
    } else {
      label =
        "노드 " +
        e.node +
        " 최단거리 확정 · 출발점부터 " +
        Math.round(e.distance) +
        "m · 이웃 " +
        e.changes.length +
        "곳 거리 갱신";
      map.settled(e.node);
    }
    $("traceOut").textContent =
      index + 1 + " / " + evidence.length + "　" + label;
    $("prev").disabled = index === 0;
    $("next").disabled = index === evidence.length - 1;
    if ($("next").disabled) pauseTrace();
  }
  function traces(out) {
    pauseTrace();
    const st = out.stats;
    $("analysisBody").innerHTML =
      '<p class="summaryline">백트래킹이 ' +
      st.states +
      "개 상태를 방문하고 " +
      st.checks +
      "개 후보를 검토했어. 예산·시간 조건과 현재 최적값으로 " +
      st.cut +
      "개 분기를 제외했어.</p>" +
      '<div class="tracebox"><select class="modepick" id="traceMode" aria-label="확인할 탐색"><option value="search">백트래킹 · 코스 선택</option><option value="greedy">그리디 · 후보 검토와 선택</option>' +
      (out.best ? '<option value="road">다익스트라 · 첫 구간</option>' : "") +
      '</select><div class="tracebuttons"><button id="playTrace" type="button">재생</button><button id="prev" aria-label="이전 단계">‹</button><input type="range" min="0" id="step" aria-label="탐색 단계"><button id="next" aria-label="다음 단계">›</button></div><output id="traceOut"></output><small id="traceLimit"></small></div>';
    pathTrace = null;
    function choose() {
      pauseTrace();
      mode = $("traceMode").value;
      if (mode === "road" && !pathTrace)
        pathTrace = route.trace(
          origin.node,
          places.get(out.best.steps[0].id).node,
        );
      evidence =
        mode === "road"
          ? pathTrace
          : mode === "greedy"
            ? out.greedy.events
            : out.events;
      const eventCount =
        mode === "greedy" ? out.greedy.stats.eventCount : st.eventCount;
      $("step").max = Math.max(0, evidence.length - 1);
      $("step").disabled = evidence.length < 2;
      $("playTrace").disabled = evidence.length < 2;
      $("prev").disabled = true;
      $("next").disabled = evidence.length < 2;
      $("traceLimit").textContent =
        mode !== "road" && eventCount > evidence.length
          ? "화면에는 전체 " +
            eventCount +
            "단계 중 처음 " +
            evidence.length +
            "단계를 표시해. 전체 후보 탐색은 완료했어."
          : "";
      updateTrace(0);
    }
    $("playTrace").onclick = () => {
      if (playTimer !== null) return pauseTrace();
      if (Number($("step").value) === evidence.length - 1) updateTrace(0);
      $("playTrace").textContent = "정지";
      playTimer = setInterval(
        () => updateTrace(Number($("step").value) + 1),
        650,
      );
    };
    $("traceMode").onchange = choose;
    $("step").oninput = () => updateTrace(Number($("step").value));
    $("prev").onclick = () => updateTrace(Number($("step").value) - 1);
    $("next").onclick = () => updateTrace(Number($("step").value) + 1);
    choose();
  }
  function openingLabel(place, day) {
    if (!day) return "운영 안내";
    const periods = Planner.windows(place, day);
    if (!periods.length) return "방문일 휴무";
    return periods
      .map(
        ([open, close, last]) =>
          time(open) +
          "–" +
          time(close) +
          (last !== undefined && last < close
            ? " (접수 " + time(last) + "까지)"
            : ""),
      )
      .join(" / ");
  }
  function sources(req, out) {
    const day = req ? Planner.dayInfo(req.date) : null;
    const ids = out?.candidates || [],
      position = new Map(ids.map((id, i) => [id, i]));
    const ordered = Planner.mergeSort(data.places, (p) => [
      position.has(p.id) ? position.get(p.id) : Infinity,
      p.id,
    ]);
    $("dataBody").innerHTML =
      '<p class="summaryline"><strong>' +
      escape(region.label) +
      "</strong> · 음식업 상가 " +
      region.shops.toLocaleString("ko-KR") +
      "건 · 방문 후보 " +
      region.places +
      "곳 · 보행 노드 " +
      region.nodes.toLocaleString("ko-KR") +
      "개 · 전체 구간 " +
      region.edges.toLocaleString("ko-KR") +
      "개 · 출발 선택 구간 " +
      region.startEdges.toLocaleString("ko-KR") +
      "개</p>" +
      '<p class="subtle">' +
      escape(region.shopFilter) +
      " 기준. 상가 ID 연결 " +
      region.shopLinked +
      "곳, 관광 콘텐츠 ID 연결 " +
      region.tourLinked +
      "곳. 장소 확인일 " +
      data.checked +
      ".</p>" +
      '<div class="data-table"><table><thead><tr><th>장소 / 유형</th><th>방문 비용</th><th>영업시간 / 휴무</th><th>이번 입력</th></tr></thead><tbody>' +
      ordered
        .map(
          (p) =>
            "<tr><td>" +
            escape(p.name) +
            "<br><small>" +
            cats[p.cat] +
            " · " +
            (p.coordinateUrl
              ? link(p.coordinateUrl, "보행 지점")
              : p.shopId
                ? "상가 좌표"
                : "관광 좌표") +
            "</small></td><td>" +
            link(p.priceUrl, money(p.price)) +
            "<br><small>" +
            escape(p.unit) +
            "</small></td><td>" +
            link(p.hoursUrl, openingLabel(p, day)) +
            "<br><small>" +
            escape(p.rest) +
            "</small></td><td>" +
            escape(
              !req
                ? "계산 전"
                : !req.types.includes(p.cat)
                  ? "유형 미선택"
                  : out.rejected[p.id] || "탐색 후보",
            ) +
            "</td></tr>",
        )
        .join("") +
      '</tbody></table></div><p class="subtle">후보표는 출발점 기준 병합 정렬 순서야. 코스에는 유형별 한 곳씩 들어가. 체류시간은 리얼월드 30분, 그 외 60분으로 설정했어. 비용은 표의 메뉴·입장 기준이며 현장 대기열, 추가 구매와 임시 휴무는 반영하지 않아.</p>' +
      '<p class="subtle">도보시간은 보행 가능 도로와 장소의 연결 거리를 포함해 시속 4km로 추정하고 구간마다 분 단위로 올려. 역은 역사 중심점, 지도 핀은 보정된 길 위에서 출발해. 출구·층별 실내 동선은 생략했어.</p>' +
      '<p class="summaryline">관광정보는 한국관광공사 TourAPI 자료를 재게시한 페이지에서 콘텐츠 ID별로 확보했어. 영업·가격 링크에서 장소별 근거를 확인할 수 있어.</p>' +
      '<p class="source-links">' +
      link(
        "https://www.data.go.kr/data/15083033/fileData.do",
        "소상공인시장진흥공단 상가정보",
      ) +
      link(
        "https://www.data.go.kr/data/15101578/openapi.do",
        "한국관광공사 TourAPI",
      ) +
      link(
        "https://www.data.go.kr/data/15099316/fileData.do",
        "서울교통공사 역사 좌표",
      ) +
      link(
        "https://www.openstreetmap.org/copyright",
        "© OpenStreetMap contributors",
      ) +
      link("https://opendatacommons.org/licenses/odbl/1-0/", "ODbL 1.0") +
      "</p>";
  }
  function calculate(e) {
    if (e) e.preventDefault();
    try {
      const req = read();
      current = Planner.solve(req, data, route);
      $("msg").textContent = "";
      $("comparison").hidden = $("analysis").hidden = false;
      result(req, current);
      comparison(req, current);
      traces(current);
      sources(req, current);
    } catch (err) {
      pauseTrace();
      current = null;
      evidence = [];
      pathTrace = null;
      map.setSteps([]);
      $("schedule").textContent = "모임 조건을 확인하고 다시 계산해 줘.";
      $("metrics").replaceChildren();
      $("goal-tag").textContent = "계산 전";
      $("comparison").hidden = $("analysis").hidden = true;
      $("analysisBody").replaceChildren();
      sources(null, null);
      $("msg").textContent = err.message;
    }
  }
  form.addEventListener("submit", calculate);
  form.addEventListener("input", () => {
    $("msg").textContent = "조건이 바뀌었어. 계산하면 새 일정이 표시돼.";
  });
  $("analysis").addEventListener("toggle", () => {
    if (!$("analysis").open) {
      pauseTrace();
      map.settled(null);
    }
  });
  function useOrigin(next, workingGraph = baseGraph) {
    origin = next;
    graph = workingGraph;
    map?.destroy();
    compareMaps?.greedy.destroy();
    compareMaps?.optimal.destroy();
    compareMaps = null;
    current = null;
    route = Planner.makeRouter(graph);
    map = createMap($("map"), data, graph, origin);
    $("originName").textContent =
      origin.name +
      (origin.kind === "station" ? " · " + data.station.line + "호선" : "");
    for (const kind of ["station", "place", "map"]) {
      $(kind + "Mode").setAttribute(
        "aria-pressed",
        String(kind === origin.kind),
      );
    }
    $("map").setAttribute(
      "aria-label",
      region.label + " · " + origin.name + " 출발 추천 코스 지도",
    );
    calculate();
  }

  function switchRegion(next) {
    region = next;
    data = regions[region.id].places;
    baseGraph = regions[region.id].graph;
    places = new Map(data.places.map((p) => [p.id, p]));
    $("regionName").textContent = region.label;
    $("comparison").open = false;
    $("analysis").open = false;
    for (const btn of $("regionBar").children) {
      btn.setAttribute(
        "aria-pressed",
        String(btn.dataset.region === region.id),
      );
    }
    useOrigin({ ...data.station, kind: "station" });
  }

  function fillList() {
    const text = $("placeQuery").value.trim().replace(/\s+/g, "").toLowerCase();
    const matches = data.places.filter((p) =>
      (p.name + p.address).replace(/\s+/g, "").toLowerCase().includes(text),
    );
    $("placeList").innerHTML = matches.length
      ? matches
          .map(
            (p) =>
              '<button type="button" class="place-row" data-place="' +
              escape(p.id) +
              '"><span><strong>' +
              escape(p.name) +
              "</strong><small>" +
              escape(p.address) +
              '</small></span><span class="place-type">' +
              cats[p.cat] +
              " ↗</span></button>",
          )
          .join("")
      : '<p class="subtle">일치하는 장소가 없어. 이름이나 도로명으로 다시 검색해 줘.</p>';
  }

  function updatePreview(point) {
    pendingPin = Origin.nearest(
      baseGraph,
      region.bbox,
      point,
      manifest.snapLimitMeters,
    );
    pickMap.preview(pendingPin);
    $("confirmPin").disabled = !pendingPin;
    if (!pendingPin) {
      $("snapInfo").textContent =
        "가까운 길 위를 다시 선택해 줘. 동네 안에서 75m 이내인 길을 선택할 수 있어.";
      return;
    }
    $("snapInfo").textContent =
      "보정 거리 " +
      Math.round(pendingPin.distance) +
      "m · 길 위의 핀 " +
      pendingPin.lat.toFixed(5) +
      ", " +
      pendingPin.lon.toFixed(5);
  }

  function openPicker(kind) {
    pickMap?.destroy();
    pickMap = null;
    const isMap = kind === "map";
    $("dialogTitle").textContent = isMap
      ? "지도에서 출발점 지정"
      : "출발 장소 검색";
    $("dialogRegion").textContent = region.label;
    $("listPicker").hidden = isMap;
    $("roadPicker").hidden = !isMap;
    $("originDialog").showModal();
    if (isMap) {
      pendingPin = null;
      $("confirmPin").disabled = true;
      $("snapInfo").textContent = "출발할 길을 선택해 줘.";
      pickMap = createMap($("pickMap"), data, baseGraph, data.station, {
        bbox: region.bbox,
        onPick: updatePreview,
      });
    } else {
      $("placeQuery").value = "";
      fillList();
      $("placeQuery").focus();
    }
  }
  $("closeDialog").onclick = () => $("originDialog").close();
  $("originDialog").addEventListener("close", () => {
    if ($("originDialog").open) return;
    pickMap?.destroy();
    pickMap = null;
    pendingPin = null;
  });
  $("placeQuery").addEventListener("input", fillList);
  $("placeList").addEventListener("click", (e) => {
    const button = e.target.closest("[data-place]");
    if (!button) return;
    const place = places.get(button.dataset.place);
    $("originDialog").close();
    useOrigin({ ...place, name: place.name + " 앞", kind: "place" });
  });
  $("confirmPin").onclick = () => {
    if (!pendingPin) return;
    const pin = pendingPin;
    const { node, graph: workingGraph } = Origin.connect(baseGraph, pin);
    $("originDialog").close();
    useOrigin(
      {
        kind: "map",
        node,
        lat: pin.lat,
        lon: pin.lon,
        name: "지도에서 선택한 길",
      },
      workingGraph,
    );
    $("originName").textContent += " · 보정 " + Math.round(pin.distance) + "m";
  };
  $("mapMode").onclick = () => openPicker("map");
  $("placeMode").onclick = () => openPicker("place");
  $("stationMode").onclick = () =>
    useOrigin({ ...data.station, kind: "station" });
  for (const r of manifest.regions) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.region = r.id;
    button.textContent = r.label;
    button.onclick = () => switchRegion(r);
    $("regionBar").append(button);
  }
  $("catalog").addEventListener("toggle", () => {
    if ($("catalog").open) $("catalog").scrollIntoView({ block: "nearest" });
  });
  document.querySelector(".navlink").onclick = () => ($("catalog").open = true);
  switchRegion(manifest.regions[0]);
})();
