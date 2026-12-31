// The smoothest skin between what is drawn on her face. The cheeks of the sample are nearly flat and fold at one edge from the ear to the chin: in
// every view but the front that edge is her outline, a straight line with a corner at each end.
import { add, clamp, cross, dot, mixSkins, mul, smooth, sub, unit } from "./pano.mjs";

const { exp, hypot, max, min, sqrt, abs } = Math;
const mm = ([x, y, z]) => [abs(x) * 1000, (y - 1.3) * 1000, z * 1000];
const near = (v, at, wide) => exp(-(((v - at) / wide) ** 2));

/** How much a point stays where it is, 0 to 1: her eyes, nose and mouth, her forehead, and what is behind her jaw. */
function stays(p) {
  const [x, y, z] = mm(p);
  const beside = smooth(56, 68, x);
  return max(smooth(50, 66, y) * (1 - beside) + smooth(78, 104, y) * beside, 1 - smooth(0.92, 1.2, hypot((x - 41.5) / 27, (y - 69) / 21)), (1 - smooth(5, 16, x)) * smooth(18, 28, y), 1 - smooth(0.8, 1.35, hypot(x / 20, (y - 11) / 9)), 1 - smooth(-46, -24, z));
}

/** Four triangles for one wherever she may move, and whatever closes the seam around them. */
function finer(skin) {
  const loose = skin.pos.map((p) => stays(p) < 0.97), made = new Map(), cut = new Set(), idx = [];
  const name = (a, b) => (a < b ? `${a},${b}` : `${b},${a}`);
  const middle = (a, b) => {
    const key = name(a, b);
    if (!made.has(key)) {
      const half = (list) => mul(add(list[a], list[b]), 0.5);
      made.set(key, skin.pos.length);
      const [pos, nor, uv, bones] = [half(skin.pos), unit(add(skin.nor[a], skin.nor[b])), skin.uv[a].map((u, k) => (u + skin.uv[b][k]) / 2), mixSkins([[skin.skin[a], 0.5], [skin.skin[b], 0.5]])];
      for (const t of skin.targets) { t.pos.push(half(t.pos)); t.nor.push(half(t.nor)); }
      skin.pos.push(pos); skin.nor.push(nor); skin.uv.push(uv); skin.skin.push(bones);
    }
    return made.get(key);
  };
  const tris = Array.from({ length: skin.idx.length / 3 }, (_, i) => skin.idx.slice(i * 3, i * 3 + 3));
  // Two points of a seam lie in one place: a cut on one side of it is a cut on the other.
  const place = (v) => skin.pos[v].map((x) => (+x.toFixed(6) + 0).toFixed(6)).join();
  const places = skin.pos.map((_, v) => place(v)), edge = (a, b) => [places[a], places[b]].sort().join("|");
  for (const [a, b, c] of tris) if (loose[a] && loose[b] && loose[c]) for (const e of [edge(a, b), edge(b, c), edge(c, a)]) cut.add(e);
  for (let [a, b, c] of tris) {
    let is = [cut.has(edge(a, b)), cut.has(edge(b, c)), cut.has(edge(c, a))];
    const count = is.filter(Boolean).length;
    if (!count) { idx.push(a, b, c); continue; }
    if (count === 3) { const [m, p, q] = [middle(a, b), middle(b, c), middle(c, a)]; idx.push(a, m, q, m, b, p, q, p, c, m, p, q); continue; }
    while (!is[0] || (count === 2 && is[2])) { [a, b, c] = [b, c, a]; is = [is[1], is[2], is[0]]; }
    const m = middle(a, b);
    if (count === 1) { idx.push(a, m, c, m, b, c); continue; }
    const p = middle(b, c);
    idx.push(m, b, p, a, m, p, a, p, c);
  }
  skin.idx = idx;
}

/** The surface that bends least and still keeps to `goal` as much as `hold` says; what stays does not move. */
function relax(pos, tris, keep, edge, goal, hold) {
  const n = pos.length, area = new Float64Array(n), links = Array.from({ length: n }, () => new Map());
  for (const [a, b, c] of tris) for (const [i, j, o] of [[a, b, c], [b, c, a], [c, a, b]]) {
    const [u, v] = [sub(pos[i], pos[o]), sub(pos[j], pos[o])], twice = hypot(...cross(u, v)), w = clamp(dot(u, v) / max(twice, 1e-12), 0.05, 4) / 2;
    links[i].set(j, (links[i].get(j) ?? 0) + w); links[j].set(i, (links[j].get(i) ?? 0) + w); area[i] += twice / 6;
  }
  const row = links.map((l, i) => [[i, [...l.values()].reduce((s, w) => s + w, 0)], ...[...l].map(([j, w]) => [j, -w])]);
  const free = pos.map((_, i) => i).filter((i) => keep[i] < 0.999 && !edge[i]), at = new Int32Array(n).fill(-1);
  free.forEach((v, i) => { at[v] = i; });
  const m = free.length, H = new Float64Array(m * m), B = [0, 1, 2].map(() => new Float64Array(m));
  for (let k = 0; k < n; k++) for (const [i, a] of row[k]) {
    if (at[i] < 0) continue;
    for (const [j, b] of row[k]) {
      const w = (a * b * 1e-6) / max(area[k], 1e-9);
      if (at[j] >= 0) H[at[i] * m + at[j]] += w; else for (let c = 0; c < 3; c++) B[c][at[i]] -= w * pos[j][c];
    }
  }
  free.forEach((v, i) => { const w = (hold + (keep[v] / (1 - min(keep[v], 0.999))) * 0.3) * area[v] * 1e6; H[i * m + i] += w; for (let c = 0; c < 3; c++) B[c][i] += w * goal[v][c]; });
  // Cholesky: H = L Lt.
  for (let i = 0; i < m; i++) for (let j = 0; j <= i; j++) {
    let s = H[i * m + j];
    const [p, q] = [i * m, j * m];
    for (let k = 0; k < j; k++) s -= H[p + k] * H[q + k];
    H[p + j] = i === j ? sqrt(s) : s / H[q + j];
  }
  for (const b of B) {
    for (let i = 0; i < m; i++) { let s = b[i]; for (let k = 0; k < i; k++) s -= H[i * m + k] * b[k]; b[i] = s / H[i * m + i]; }
    for (let i = m - 1; i >= 0; i--) { let s = b[i]; for (let k = i + 1; k < m; k++) s -= H[k * m + i] * b[k]; b[i] = s / H[i * m + i]; }
  }
  return pos.map((p, v) => (at[v] < 0 ? p : B.map((b) => b[at[v]])));
}

const outwards = (pos, tris) => {
  const nor = pos.map(() => [0, 0, 0]);
  for (const [a, b, c] of tris) { const f = cross(sub(pos[b], pos[a]), sub(pos[c], pos[a])); for (const v of [a, b, c]) nor[v] = add(nor[v], f); }
  return nor.map(unit);
};

/** Her cheeks and jaw as one smooth skin. `full`: how much fuller her lower cheek is, in mm: seen from above it is what keeps her face
 * round. `chin`: how far down its small point is drawn. */
export function smoothFace(skin, { full = 0, chin = 0 }) {
  finer(skin);
  // Points of a seam move as one.
  const spots = new Map(), of = skin.pos.map((p) => { const key = p.map((x) => (+x.toFixed(6) + 0).toFixed(6)).join(); if (!spots.has(key)) spots.set(key, spots.size); return spots.get(key); });
  const pos = []; skin.pos.forEach((p, v) => { pos[of[v]] ??= p; });
  const tris = Array.from({ length: skin.idx.length / 3 }, (_, i) => skin.idx.slice(i * 3, i * 3 + 3).map((v) => of[v])).filter(([a, b, c]) => a !== b && b !== c && c !== a);
  const sides = new Map(), edge = pos.map(() => false), keep = pos.map(stays);
  for (const t of tris) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) { const k = [t[a], t[b]].sort((x, y) => x - y).join(); sides.set(k, (sides.get(k) ?? 0) + 1); }
  for (const [k, n] of sides) if (n === 1) for (const v of k.split(",")) edge[v] = true;
  const calm = relax(pos, tris, keep, edge, pos, 2e-4), out = outwards(calm, tris);
  const goal = calm.map((p, v) => { const [x, y, z] = mm(p); return add(add(p, mul(out[v], z > -10 ? (full * near(x, 42, 22) * near(y, 10, 22)) / 1000 : 0)), [0, z > 0 ? (-chin * near(x, 0, 13) * near(y, -15, 12)) / 1000 : 0, 0]); });
  const done = full || chin ? relax(calm, tris, keep, edge, goal, 2e-3) : calm, nor = outwards(done, tris);
  skin.pos = skin.pos.map((_, v) => done[of[v]]);
  skin.nor = skin.nor.map((n, v) => (edge[of[v]] ? n : unit(add(mul(n, keep[of[v]]), mul(nor[of[v]], 1 - keep[of[v]])))));
}
