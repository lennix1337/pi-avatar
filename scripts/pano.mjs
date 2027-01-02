// The needle and thread of build-roupas.mjs: small maths, sheets of cloth skinned to her bones, and paint.
const { PI, sin, cos, hypot, min, max, floor } = Math;
export const clamp = (x, a = 0, b = 1) => min(b, max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const unit = (a) => mul(a, 1 / (hypot(...a) || 1));
/** The same numbers in every run, so that a rebuild changes only what was changed. */
export const dice = (seed) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
/** A value along [[x, y], ...], smooth between the points. */
export const along = (points, x) => {
  const i = clamp(points.findLastIndex(([at]) => x >= at), 0, points.length - 2);
  const [[a, p], [b, q]] = [points[i], points[i + 1]];
  return lerp(p, q, smooth(a, b, x));
};
/** A smooth curve through points, at 0..1. */
export const curve = (points, t) => {
  const x = clamp(t) * (points.length - 1);
  const i = min(floor(x), points.length - 2);
  const f = x - i;
  const [a, b, c, d] = [points[max(0, i - 1)], points[i], points[i + 1], points[min(points.length - 1, i + 2)]];
  return a.map((_, k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * f + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * f * f + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * f ** 3));
};

// ---------------------------------------------------------------- cloth
export function finish(part, outward) {
  const nor = part.pos.map(() => [0, 0, 0]);
  for (let i = 0; i < part.idx.length; i += 3) {
    const [a, b, c] = part.idx.slice(i, i + 3);
    const face = cross(sub(part.pos[b], part.pos[a]), sub(part.pos[c], part.pos[a]));
    for (const v of [a, b, c]) nor[v] = add(nor[v], face);
  }
  // Vertices split only by the texture seam share one normal.
  const groups = new Map();
  part.pos.forEach((p, i) => {
    const key = p.map((x) => x.toFixed(5)).join();
    groups.set(key, [...(groups.get(key) ?? []), i]);
  });
  for (const group of groups.values()) {
    const sum = unit(group.reduce((s, i) => add(s, nor[i]), [0, 0, 0]));
    for (const i of group) nor[i] = sum;
  }
  let vote = 0;
  part.pos.forEach((p, i) => { vote += dot(nor[i], outward(p, i)) > 0 ? 1 : -1; });
  if (vote < 0) {
    for (let i = 0; i < part.idx.length; i += 3) [part.idx[i + 1], part.idx[i + 2]] = [part.idx[i + 2], part.idx[i + 1]];
    part.nor = nor.map((v) => mul(v, -1));
  } else part.nor = nor;
  return part;
}
/** A sheet of (columns + 1) x (rows + 1) vertices; make(u, v, column, row) returns { pos, skin, uv? }. */
export function sheet(columns, rows, make, outward) {
  const part = { pos: [], uv: [], skin: [], idx: [] };
  for (let r = 0; r <= rows; r++) {
    for (let c = 0; c <= columns; c++) {
      const made = make(c / columns, r / rows, c, r);
      part.pos.push(made.pos);
      part.uv.push(made.uv ?? [c / columns, 0.004 + (r / rows) * 0.992]);
      part.skin.push(made.skin);
      if (r < rows && c < columns) {
        const i = r * (columns + 1) + c;
        part.idx.push(i, i + columns + 1, i + 1, i + 1, i + columns + 1, i + columns + 2);
      }
    }
  }
  return finish(part, outward);
}
/** The other side of a sheet, a little inside it. */
export const inside = (part, gap = 0.0005) => ({
  ...part, pos: part.pos.map((p, i) => sub(p, mul(part.nor[i], gap))), nor: part.nor.map((n) => mul(n, -1)),
  idx: part.idx.flatMap((_, i, all) => (i % 3 ? [] : [all[i], all[i + 2], all[i + 1]])),
});
export function mixSkins(list) {
  const total = new Map();
  for (const [skin, weight] of list) for (const [name, w] of skin) total.set(name, (total.get(name) ?? 0) + w * weight);
  const all = [...total].sort((a, b) => b[1] - a[1]);
  // A point has room for four bones. What the fifth has is taken from each, so that a bone is at nothing when it leaves: cut off, it would leave a corner.
  const least = all[4]?.[1] ?? 0;
  const top = all.slice(0, 4).map(([name, w]) => [name, w - least]).filter(([, w]) => w > 0);
  if (!top.length) top.push(all[0]);
  const sum = top.reduce((s, [, w]) => s + w, 0);
  return top.map(([name, w]) => [name, w / sum]);
}
/**
 * Weights along a chain of bones, by height: `heights` of its joints from the root, `above` what holds the root. Each point has some of the bone before its
 * own and of the one after, so much that the way the chain points changes evenly from joint to joint: it bends in one curve, and in no place it folds.
 */
export function strand(names, heights, y, above) {
  const last = names.length - 2;
  if (y >= heights[0]) {
    const f = 1 - (y - heights[0]) / (heights[0] - heights[1]);
    return f <= 0 ? [[above, 1]] : [[above, 1 - 0.5 * f * f], [names[0], 0.5 * f * f]];
  }
  const k = min(last, heights.findLastIndex((h) => y <= h)), f = clamp((heights[k] - y) / (heights[k] - heights[k + 1]));
  const before = 0.5 * (1 - f) ** 2, after = k < last ? 0.5 * f * f : 0;
  return [[names[k], 1 - before - after], [k ? names[k - 1] : above, before], ...(after ? [[names[k + 1], after]] : [])].filter(([, w]) => w > 0);
}
/**
 * A free end of cloth that swings by itself: bones along `points`, from `parent`. Gives the skin at a place from 0 to 1 along it. The engine knows it
 * by the name of its group, and holds it to the curve it was drawn with, as a lock of hair.
 */
export function looseEnd({ bone, springs }, name, parent, points, { stiffness = 1.1, radius = 0.012, colliders } = {}) {
  const names = points.map((at, k) => bone(`${name}_${k}`, k ? `${name}_${k - 1}` : parent, at));
  const last = names.length - 1;
  springs.push({ name: "Ribbon", ...(colliders && { colliderGroups: colliders }), joints: names.map((node, k) => (k === last ? { node } : { node, hitRadius: radius, stiffness, gravityPower: 0.12, gravityDir: [0, -1, 0], dragForce: 0.4 })) });
  return (v) => {
    const x = clamp(v) * last;
    const k = min(floor(x), last - 1);
    const f = x - k;
    const before = 0.5 * (1 - smooth(0, 0.5, f));
    const after = k < last - 1 ? 0.5 * smooth(0.5, 1, f) : 0;
    return mixSkins([[[[names[k], 1]], 1 - before - after], [[[k ? names[k - 1] : parent, 1]], before + 1e-6], ...(after ? [[[[names[k + 1], 1]], after]] : [])]);
  };
}
/**
 * A collar that stands: `count` pieces around her neck, each a bone from its foot to its edge, that her head pushes aside and that come back.
 * `at(u, v)`: a place of it, around and up. Gives the skin there. `closed`: it goes all around.
 */
export function standing({ bone, springs }, chest, neck, count, at, closed) {
  const last = closed ? count : count - 1;
  const names = Array.from({ length: count }, (_, k) => {
    const foot = bone(`Collar_${k}`, neck, at(k / last, 0));
    const edge = bone(`Collar_${k}_1`, foot, at(k / last, 1));
    springs.push({ name: "Collar", colliderGroups: ["head"], joints: [{ node: foot, hitRadius: 0.003, stiffness: 4, gravityPower: 0, gravityDir: [0, -1, 0], dragForce: 0.5 }, { node: edge }] });
    return foot;
  });
  return (u, v) => {
    const x = clamp(u) * last, k = min(floor(x), last - 1), up = smooth(0.02, 0.45, v) * lerp(0.8, 1, v);
    return mixSkins([[[[chest, 1]], 1 - up], [[[names[k], 1]], up * (1 - x + k)], [[[names[(k + 1) % count], 1]], up * (x - k)]]);
  };
}
/**
 * What hangs from her or stands free of her, by what it is made of: `stiffness` brings it back to how it was drawn, `gravityPower` is its weight
 * (0.163 is the real one) and `dragForce` how soon it stops.
 */
export const MADE = {
  loop: { stiffness: 0.15, gravityPower: 0.012, dragForce: 0.07 }, // a ribbon loop: it keeps its shape and bounces as she steps
  tie: { stiffness: 0.05, gravityPower: 0.14, dragForce: 0.09 }, // a ribbon end: it hangs and lags
  charm: { stiffness: 0.02, gravityPower: 0.163, dragForce: 0.06 }, // metal and glass: a pendulum, that rings and settles
  chain: { stiffness: 0.06, gravityPower: 0.163, dragForce: 0.2 }, // its links rub on each other
  lace: { stiffness: 0.55, gravityPower: 0.07, dragForce: 0.25 },
  feather: { stiffness: 0.6, gravityPower: 0.05, dragForce: 0.18 },
  soft: { stiffness: 0.75, gravityPower: 0.04, dragForce: 0.14 }, // fur and stuffing: it bounces
  hem: { stiffness: 0.3, gravityPower: 0.12, dragForce: 0.3 }, // heavy cloth
};
/** How far a swinging bone stays from what is behind it: its own size, and the room it has at rest. */
const [SIZE, ROOM] = [0.004, 0.002];
/**
 * One piece that swings, on bones along `points`, the first on `parent`. `made`: one of `MADE`. `walls`: [where a bone of it ends at rest, the way out
 * of what is behind there, and the bone of that when it is not the one it hangs from]; it goes anywhere but in there. `hung`: the height of the jewel it is (`figure`).
 * Gives the skin of a place that goes `much` of the way with bone `k` of it, and the rest of the way with `skin`.
 */
export function swing({ bone, springs }, name, parent, points, made, { walls = [], hung } = {}) {
  const names = points.map((at, k) => bone(`${name}_${k}`, k ? `${name}_${k - 1}` : parent, at));
  springs.push({
    name: made === "charm" ? "Charm" : "Trim",
    hung,
    walls: walls.map(([tip, out, radius = 0.05, on]) => ({ bone: on, tip, at: sub(tip, mul(unit(out), radius + SIZE + ROOM)), radius })),
    joints: names.map((node, k) => (k === names.length - 1 ? { node } : { node, hitRadius: SIZE, gravityDir: [0, -1, 0], ...MADE[made] })),
  });
  return (skin, much = 1, k = 0) => mixSkins([[skin, 1 - much + 1e-6], [[[names[k], 1]], much + 1e-6]]);
}
/** The bones and walls of what swings go where `move` takes the mesh that they move. `bones`: name -> { at }. */
export function carry(springs, bones, move) {
  for (const s of springs) {
    if (!s.walls) continue;
    const to = (at) => move(at, s.hung, s.joints[0].node);
    for (const { node } of s.joints) bones.get(node).at = to(bones.get(node).at);
    for (const w of s.walls) w.at = add(w.at, sub(to(w.tip), w.tip));
  }
}
/** The bone that comes after another one: the engine lets it lag, so that a lock which has part of both arrives later than the rest. */
export const lateOf = (name) => `${name}_late`;
/** The same skin, `much` of it (0 to 1) on the bones that come later. `has`: the bones there are. */
export const late = (skin, much, has) => mixSkins([[skin, 1 - much + 1e-6], [skin.map(([name, w]) => [has.has(lateOf(name)) ? lateOf(name) : name, w]), much]]);
export function nearest(source, p, count) {
  const best = [];
  source.pos.forEach((q, v) => {
    const d = hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
    if (best.length < count || d < best.at(-1)[0]) {
      best.push([d, v]);
      best.sort((a, b) => a[0] - b[0]);
      best.length = min(best.length, count);
    }
  });
  return best;
}
export const skinFrom = (source, p, count = 6) => mixSkins(nearest(source, p, count).map(([d, v]) => [source.skin[v], 1 / (d + 0.01)]));
/** A tube along a line of { at, out, skin, wide, high }; `shape` bends its round section. */
export function tube(path, around, { shape = () => 1, box = [0, 0, 1, 1], turns = 1 } = {}) {
  const middle = [];
  return sheet(around, path.length - 1, (u, v, _, r) => {
    const p = path[r];
    const way = unit(sub(path[min(r + 1, path.length - 1)].at, path[max(r - 1, 0)].at));
    const side = unit(cross(p.out, way));
    const up = cross(way, side);
    const a = u * 2 * PI;
    const k = shape(u, v, r);
    middle.push(p.at);
    return { pos: add(p.at, add(mul(side, cos(a) * p.wide * k), mul(up, sin(a) * p.high * k))), uv: [lerp(box[0], box[2], (u * turns) % 1.0001), lerp(box[1], box[3], p.v ?? v)], skin: p.skin };
  }, (p, i) => sub(p, middle[i]));
}
export function dome(centre, normal, up, rx, ry, height, skin, box = [0, 0, 1, 1]) {
  const side = unit(cross(up, normal));
  const top = cross(normal, side);
  return sheet(16, 4, (u, v) => {
    const a = u * 2 * PI;
    const s = sin((v * PI) / 2);
    return {
      pos: add(centre, add(add(mul(side, cos(a) * rx * s), mul(top, sin(a) * ry * s)), mul(normal, height * cos((v * PI) / 2)))),
      uv: [lerp(box[0], box[2], 0.5 + 0.49 * cos(a) * s), lerp(box[1], box[3], 0.5 - 0.49 * sin(a) * s)],
      skin,
    };
  }, () => normal);
}
export const inBox = ([u0, v0, u1, v1], u, v) => [lerp(u0, u1, 0.02 + u * 0.96), lerp(v0, v1, 0.02 + v * 0.96)];

// ---------------------------------------------------------------- paint
export const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
export const mix = (a, b, t) => a.map((x, k) => lerp(x, b[k], clamp(t)));
export const svg = (w, h, content, box = `0 0 ${w} ${h}`) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${box}" preserveAspectRatio="none">${content}</svg>`);
export const star = (x, y, r, colour, turn = 0, inner = 0.48) => `<path transform="translate(${x} ${y}) rotate(${turn})" d="M${Array.from({ length: 10 }, (_, k) => { const [a, q] = [(k * PI) / 5, k % 2 ? r * inner : r]; return `${(sin(a) * q).toFixed(2)} ${(-cos(a) * q).toFixed(2)}`; }).join("L")}Z" fill="${colour}" stroke="${colour}" stroke-width="${r * 0.22}" stroke-linejoin="round"/>`;
export const moon = (x, y, r, colour, turn = 0) => `<path transform="translate(${x} ${y}) rotate(${turn})" d="M${r * 0.35} ${-r * 0.94}A${r} ${r} 0 1 0 ${r * 0.35} ${r * 0.94}A${r * 0.8} ${r * 0.8} 0 1 1 ${r * 0.35} ${-r * 0.94}Z" fill="${colour}"/>`;
