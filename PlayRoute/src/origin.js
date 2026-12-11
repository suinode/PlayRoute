// 지도 핀을 실제 보행 구간에 투영한다. 좌표 순서는 [위도, 경도]다.
const Origin = (() => {
  const latMeters = 111195;
  const lonMeters = (lat) => latMeters * Math.cos((lat * Math.PI) / 180);

  function nearest(graph, bbox, point, limit) {
    const [lat, lon] = point,
      [west, south, east, north] = bbox;
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lon) ||
      lon < west ||
      lon > east ||
      lat < south ||
      lat > north
    )
      return null;
    const scaleX = lonMeters(lat);
    let best = null;
    for (const index of graph.startEdges) {
      const [u, v] = graph.edges[index];
      const a = graph.nodes[u],
        b = graph.nodes[v];
      const dx = (b[1] - a[1]) * scaleX,
        dy = (b[0] - a[0]) * latMeters;
      const px = (lon - a[1]) * scaleX,
        py = (lat - a[0]) * latMeters;
      const squared = dx * dx + dy * dy;
      if (squared === 0) continue;
      const t = Math.max(0, Math.min(1, (px * dx + py * dy) / squared));
      const distance = Math.hypot(px - t * dx, py - t * dy);
      if (distance > limit + 1e-8) continue;
      if (
        best &&
        (distance > best.distance + 1e-8 ||
          (Math.abs(distance - best.distance) <= 1e-8 && index >= best.index))
      )
        continue;
      best = {
        index,
        t,
        distance,
        lat: a[0] + t * (b[0] - a[0]),
        lon: a[1] + t * (b[1] - a[1]),
      };
    }
    return best;
  }

  function connect(graph, pin) {
    const [u, v, meters, direction] = graph.edges[pin.index];
    if (pin.t <= 1e-10) return { graph, node: u };
    if (pin.t >= 1 - 1e-10) return { graph, node: v };
    const node = graph.nodes.length;
    const edges = graph.edges.slice();
    edges[pin.index] = [u, node, meters * pin.t, direction];
    edges.push([node, v, meters * (1 - pin.t), direction]);
    return {
      node,
      graph: {
        ...graph,
        nodes: [...graph.nodes, [pin.lat, pin.lon]],
        edges,
        startEdges: [...graph.startEdges, edges.length - 1],
      },
    };
  }
  return { nearest, connect, lonMeters };
})();
if (typeof module !== "undefined" && module.exports) module.exports = Origin;
