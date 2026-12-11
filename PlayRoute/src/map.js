function createMap(canvas, data, graph, origin, options = {}) {
  const events = new AbortController();
  const { bbox, onPick } = options;
  let preview = null;
  const picker = Boolean(onPick);
  const ctx = canvas.getContext("2d");
  const overview = canvas.hasAttribute("data-overview");
  const ref = origin,
    scaleX = Origin.lonMeters(ref.lat),
    project = ([lat, lon]) => [
      (lon - ref.lon) * scaleX,
      (lat - ref.lat) * 111195,
    ];
  const points = graph.nodes.map(project);
  const buildings = graph.buildings.map((ring) => ring.map(project));
  let zoom = 1,
    center = [0, 0],
    factor = 1,
    width = 0,
    height = 0;
  let steps = [],
    focus = -1,
    settled = null,
    drag = null;
  const pos = (p) => [
    (p[0] - center[0]) * factor + width / 2,
    height / 2 - (p[1] - center[1]) * factor,
  ];
  const byId = new Map(data.places.map((p) => [p.id, p]));
  function fit() {
    const ids = [ref.node, ...steps.flatMap((s) => s.path)];
    const p = ids.map((id) => points[id]);
    if (ids.length === 1)
      data.places.forEach((item) => p.push(points[item.node]));
    if (picker) {
      p.length = 0;
      p.push(project([bbox[1], bbox[0]]), project([bbox[3], bbox[2]]));
    }
    const xs = p.map((q) => q[0]),
      ys = p.map((q) => q[1]),
      x0 = Math.min(...xs),
      x1 = Math.max(...xs),
      y0 = Math.min(...ys),
      y1 = Math.max(...ys);
    center = [(x0 + x1) / 2, (y0 + y1) / 2];
    zoom = Math.max(
      0.02,
      Math.min(
        (width - (picker ? 24 : overview ? 33 : 115)) / Math.max(85, x1 - x0),
        (height - (picker ? 22 : overview ? 35 : 85)) / Math.max(90, y1 - y0),
        2,
      ),
    );
    draw();
  }
  function line(p) {
    p.forEach((q, i) => {
      const [x, y] = pos(q);
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    });
  }
  function draw() {
    const rect = canvas.getBoundingClientRect();
    width = rect.width;
    height = rect.height;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (
      canvas.width !== Math.round(width * dpr) ||
      canvas.height !== Math.round(height * dpr)
    ) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#e9eee2";
    ctx.fillRect(0, 0, width, height);
    factor = zoom;
    ctx.fillStyle = "#d9e1d3";
    ctx.strokeStyle = "#d2dacb";
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    for (const ring of buildings) {
      line(ring);
      ctx.closePath();
    }
    ctx.fill();
    ctx.stroke();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    for (const [a, b] of graph.edges) line([points[a], points[b]]);
    ctx.strokeStyle = "#d5dccc";
    ctx.lineWidth = 8;
    ctx.stroke();
    ctx.strokeStyle = "#fdfdf7";
    ctx.lineWidth = 5.8;
    ctx.stroke();
    if (picker) {
      ctx.beginPath();
      for (const index of graph.startEdges) {
        const [a, b] = graph.edges[index];
        line([points[a], points[b]]);
      }
      ctx.strokeStyle = "#638a78";
      ctx.lineWidth = 1.05;
      ctx.stroke();
      const nw = pos(project([bbox[3], bbox[0]]));
      const se = pos(project([bbox[1], bbox[2]]));
      ctx.save();
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = "#526c56";
      ctx.strokeRect(nw[0], nw[1], se[0] - nw[0], se[1] - nw[1]);
      ctx.restore();
    }
    const labels = [];
    for (const [name, segments] of Object.entries(graph.streets).sort(
      (a, b) => b[1].length - a[1].length,
    )) {
      if (overview) break;
      if (segments.length < 2 || labels.length >= 10) continue;
      let segment = null,
        closest = Infinity;
      for (const [a, b] of segments) {
        const u = pos(points[a]),
          v = pos(points[b]),
          x = (u[0] + v[0]) / 2,
          y = (u[1] + v[1]) / 2;
        if (
          x < 42 ||
          x > width - 48 ||
          y < 22 ||
          y > height - 26 ||
          labels.some((p) => Math.hypot(x - p[0], y - p[1]) < 65)
        )
          continue;
        const dst = Math.hypot(x - width / 2, y - height / 2);
        if (dst < closest) {
          closest = dst;
          segment = [x, y, u, v];
        }
      }
      if (!segment) continue;
      const [x, y, u, v] = segment;
      labels.push([x, y]);
      let angle = Math.atan2(v[1] - u[1], v[0] - u[0]);
      if (angle > Math.PI / 2) angle -= Math.PI;
      if (angle < -Math.PI / 2) angle += Math.PI;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);
      ctx.fillStyle = "#71806f";
      ctx.font = "10px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(name, 0, -2);
      ctx.restore();
    }
    for (const p of data.places) {
      const [x, y] = pos(points[p.node]);
      ctx.beginPath();
      ctx.arc(x, y, 3.4, 0, 2 * Math.PI);
      ctx.fillStyle = "#a2ae94";
      ctx.fill();
    }
    if (picker && preview) {
      const [x, y] = pos(project([preview.lat, preview.lon]));
      ctx.beginPath();
      ctx.arc(x, y, 10, 0, 2 * Math.PI);
      ctx.fillStyle = "#b65221";
      ctx.fill();
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, 2.5, 0, 2 * Math.PI);
      ctx.fillStyle = "#fff";
      ctx.fill();
    }
    if (steps.length) {
      ctx.beginPath();
      for (const s of steps) line(s.path.map((i) => points[i]));
      ctx.strokeStyle = "#faffef";
      ctx.lineWidth = 8;
      ctx.stroke();
      ctx.strokeStyle = "#168054";
      ctx.lineWidth = 4.5;
      ctx.stroke();
    }
    if (settled !== null) {
      const [x, y] = pos(points[settled]);
      ctx.beginPath();
      ctx.arc(x, y, 9, 0, 2 * Math.PI);
      ctx.fillStyle = "#c35d30";
      ctx.fill();
    }
    const pins = picker
      ? []
      : [
          { node: ref.node, label: "S" },
          ...steps.map((s, i) => ({
            node: byId.get(s.id).node,
            label: String(i + 1),
          })),
        ];
    const occupied = [];
    // Keep the actual route fixed and separate only the labels of neighbouring venues.
    const offsets = [
      [0, 0],
      [-23, -17],
      [23, -17],
      [0, 28],
      [-38, 14],
      [38, 14],
      [0, -40],
    ];
    for (let i = 0; i < pins.length; i++) {
      const [anchorX, anchorY] = pos(points[pins[i].node]);
      const displacement =
        offsets.find(([dx, dy]) =>
          occupied.every(
            ([ox, oy]) => Math.hypot(anchorX + dx - ox, anchorY + dy - oy) > 26,
          ),
        ) || offsets[0];
      const x = anchorX + displacement[0],
        y = anchorY + displacement[1];
      occupied.push([x, y]);
      if (displacement[0] || displacement[1]) {
        ctx.beginPath();
        ctx.moveTo(anchorX, anchorY);
        ctx.lineTo(x, y);
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = "#355f49";
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(anchorX, anchorY, 2.5, 0, Math.PI * 2);
        ctx.fillStyle = "#166446";
        ctx.fill();
      }
      const radius = overview ? 8 : focus === i ? 15 : 11;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fillStyle = i ? "#166446" : "#ae542c";
      ctx.fill();
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.font = overview ? "bold 10px monospace" : "bold 12px monospace";
      ctx.textAlign = "center";
      ctx.fillStyle = "white";
      ctx.fillText(pins[i].label, x, y + 4);
    }
    if (picker || (!overview && focus < 0)) {
      ctx.font = '600 12px "Malgun Gothic",sans-serif';
      ctx.textAlign = "left";
      const taken = occupied.map(([x, y]) => [x - 12, y - 12, x + 12, y + 12]);
      if (picker && preview) {
        const [x, y] = pos(project([preview.lat, preview.lon]));
        taken.push([x - 12, y - 12, x + 12, y + 12]);
      }
      const markers = picker
        ? [data.station, ...data.places]
        : [origin, ...steps.map((step) => byId.get(step.id))];
      for (const place of markers) {
        const [x, y] = pos(points[place.node]);
        const w = ctx.measureText(place.name).width;
        const positions = [
          [x + 19, y + 3],
          [x - w - 19, y + 3],
          [x - w / 2, y + 32],
          [x - w / 2, y - 20],
        ];
        const spot = positions.find(
          ([px, py]) =>
            px > 3 &&
            px + w < width - 3 &&
            py > 14 &&
            py < height - 28 &&
            taken.every(
              ([l, t, r, b]) =>
                px + w + 4 < l || r + 4 < px || py + 4 < t || b + 4 < py - 12,
            ),
        );
        if (!spot) continue;
        const [px, py] = spot;
        taken.push([px, py - 12, px + w, py + 3]);
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = "#fbfcf3";
        ctx.strokeText(place.name, px, py);
        ctx.fillStyle = "#30473a";
        ctx.fillText(place.name, px, py);
      }
    }
    if (focus >= 0 && occupied[focus]) {
      const title = focus === 0 ? ref.name : byId.get(steps[focus - 1].id).name;
      ctx.font = "bold 12px sans-serif";
      const w = ctx.measureText(title).width + 14;
      const x = Math.max(
        4,
        Math.min(width - w - 4, occupied[focus][0] - w / 2),
      );
      const y = Math.max(3, occupied[focus][1] - 43);
      ctx.fillStyle = "#fffef8";
      ctx.fillRect(x, y, w, 21);
      ctx.strokeStyle = "#7c9983";
      ctx.lineWidth = 1;
      ctx.strokeRect(x, y, w, 21);
      ctx.fillStyle = "#183b2c";
      ctx.textAlign = "left";
      ctx.fillText(title, x + 7, y + 15);
    }
    let meters = 100;
    if (meters * factor > 100) meters = 50;
    if (meters * factor < 28) meters = 200;
    ctx.fillStyle = "#fafff4e8";
    ctx.fillRect(7, height - 26, meters * factor + 14, 22);
    ctx.strokeStyle = "#435b48";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(13, height - 10);
    ctx.lineTo(13, height - 7);
    ctx.lineTo(13 + meters * factor, height - 7);
    ctx.lineTo(13 + meters * factor, height - 10);
    ctx.stroke();
    ctx.fillStyle = "#435b48";
    ctx.textAlign = "left";
    ctx.font = "10px monospace";
    ctx.fillText(meters + " m", 13, height - 13);
  }
  function listen(target, type, handler) {
    target.addEventListener(type, handler, { signal: events.signal });
  }
  listen(canvas, "pointerdown", (e) => {
    if (!e.isPrimary || e.button !== 0) return;
    drag = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      center: [...center],
      moved: false,
    };
    canvas.setPointerCapture(e.pointerId);
  });
  listen(canvas, "pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x,
      dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 5) return;
    drag.moved = true;
    center = [drag.center[0] - dx / factor, drag.center[1] + dy / factor];
    draw();
  });
  listen(canvas, "pointerup", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (picker && !drag.moved) {
      const rect = canvas.getBoundingClientRect();
      const east = center[0] + (e.clientX - rect.left - width / 2) / factor;
      const north = center[1] - (e.clientY - rect.top - height / 2) / factor;
      onPick([ref.lat + north / 111195, ref.lon + east / scaleX]);
    }
    drag = null;
  });
  listen(canvas, "lostpointercapture", () => {
    drag = null;
  });
  function rescale(mult) {
    zoom = Math.max(0.02, Math.min(8, zoom * mult));
    draw();
  }
  const controls = canvas.parentElement.querySelector(".maptools");
  if (controls) {
    listen(controls.querySelector('[data-map-action="in"]'), "click", () =>
      rescale(1.4),
    );
    listen(controls.querySelector('[data-map-action="out"]'), "click", () =>
      rescale(1 / 1.4),
    );
    listen(controls.querySelector('[data-map-action="fit"]'), "click", fit);
  }
  const observer = new ResizeObserver(() => {
    const rect = canvas.getBoundingClientRect();
    if (
      rect.width &&
      rect.height &&
      (width !== rect.width || height !== rect.height)
    ) {
      width = rect.width;
      height = rect.height;
      fit();
    }
  });
  observer.observe(canvas);
  const initialRect = canvas.getBoundingClientRect();
  width = initialRect.width;
  height = initialRect.height;
  fit();
  return {
    destroy() {
      observer.disconnect();
      events.abort();
    },
    preview(pin) {
      preview = pin;
      draw();
    },
    setSteps(s) {
      steps = s;
      focus = -1;
      settled = null;
      fit();
    },
    focus(i) {
      focus = i;
      const point =
        points[i === 0 ? origin.node : byId.get(steps[i - 1].id).node];
      const [x, y] = pos(point);
      if (x < 40 || x > width - 40 || y < 40 || y > height - 35)
        center = [...point];
      draw();
    },
    settled(node) {
      settled = node;
      draw();
    },
  };
}
