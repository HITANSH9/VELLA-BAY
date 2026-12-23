/**
 * GPS routing over the road network (Dijkstra on road centre-lines).
 * Produces a polyline from the player, onto the nearest road, through the
 * junction graph, and off the road again to the chosen waypoint.
 */

export interface RouteNode {
  x: number;
  z: number;
}

export interface RouteEdge {
  a: number;
  b: number;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  len: number;
}

export interface RouteResult {
  points: Array<[number, number]>;
  length: number;
}

interface Projection {
  edge: number;
  s: number;
  px: number;
  pz: number;
  dist: number;
}

function projectToRoads(edges: readonly RouteEdge[], x: number, z: number): Projection | null {
  let best: Projection | null = null;
  for (let i = 0; i < edges.length; i++) {
    const e = edges[i];
    const dx = e.x1 - e.x0;
    const dz = e.z1 - e.z0;
    const len2 = dx * dx + dz * dz;
    if (len2 < 1e-6) continue;
    let t = ((x - e.x0) * dx + (z - e.z0) * dz) / len2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const px = e.x0 + dx * t;
    const pz = e.z0 + dz * t;
    const d = Math.hypot(px - x, pz - z);
    if (!best || d < best.dist) best = { edge: i, s: t * e.len, px, pz, dist: d };
  }
  return best;
}

function sameRoad(a: RouteEdge, b: RouteEdge): boolean {
  return (a.a === b.a && a.b === b.b) || (a.a === b.b && a.b === b.a);
}

export function findRoute(
  nodes: readonly RouteNode[],
  edges: readonly RouteEdge[],
  sx: number,
  sz: number,
  ex: number,
  ez: number,
): RouteResult | null {
  const start = projectToRoads(edges, sx, sz);
  const end = projectToRoads(edges, ex, ez);
  if (!start || !end) return null;
  const es = edges[start.edge];
  const ee = edges[end.edge];

  const finish = (points: Array<[number, number]>): RouteResult => {
    let length = 0;
    for (let i = 1; i < points.length; i++) {
      length += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
    }
    return { points, length };
  };

  // Both ends on the same stretch of road: drive straight along it.
  if (sameRoad(es, ee)) {
    return finish([
      [sx, sz],
      [start.px, start.pz],
      [end.px, end.pz],
      [ex, ez],
    ]);
  }

  const n = nodes.length;
  const dist = new Float64Array(n).fill(Infinity);
  const prev = new Int32Array(n).fill(-1);
  const done = new Uint8Array(n);

  // Virtual start: the projection point can reach either end of its road.
  dist[es.a] = start.s;
  dist[es.b] = es.len - start.s;

  // Adjacency on the fly (graph is small: ~100 nodes).
  const adj: number[][] = new Array(n);
  for (let i = 0; i < n; i++) adj[i] = [];
  for (let i = 0; i < edges.length; i++) adj[edges[i].a].push(i);

  for (let iter = 0; iter < n; iter++) {
    let u = -1;
    let best = Infinity;
    for (let i = 0; i < n; i++) {
      if (!done[i] && dist[i] < best) {
        best = dist[i];
        u = i;
      }
    }
    if (u < 0) break;
    done[u] = 1;
    const list = adj[u];
    for (let k = 0; k < list.length; k++) {
      const e = edges[list[k]];
      const v = e.b;
      const nd = dist[u] + e.len;
      if (nd < dist[v]) {
        dist[v] = nd;
        prev[v] = u;
      }
    }
  }

  // Virtual end: arrive via either end of the destination road.
  const viaA = dist[ee.a] + end.s;
  const viaB = dist[ee.b] + (ee.len - end.s);
  if (!Number.isFinite(viaA) && !Number.isFinite(viaB)) return null;
  const last = viaA <= viaB ? ee.a : ee.b;

  const chain: number[] = [];
  let cur = last;
  let guard = 0;
  while (cur >= 0 && guard++ < n + 2) {
    chain.push(cur);
    cur = prev[cur];
  }
  chain.reverse();

  const points: Array<[number, number]> = [[sx, sz], [start.px, start.pz]];
  for (const id of chain) points.push([nodes[id].x, nodes[id].z]);
  points.push([end.px, end.pz]);
  points.push([ex, ez]);
  return finish(points);
}
