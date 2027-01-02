// Her face, drawn from the front as an illustration and carried onto the mesh of the VRoid sample. A character gives a style: the
// shape of the eyes and the jaw, and the colours. Lengths are millimetres; heights count from 1.3 m.
import { add, clamp, curve, lerp, mul, rgb, smooth, sub, svg, unit } from "./pano.mjs";
import { INK, drawMouth, mouthOn, shutLips } from "./boca.mjs";
import { smoothFace } from "./lisura.mjs";
import { ADDED, surface, toonPaint, toons } from "./toon.mjs";
import { encode, linearGradient, partOf, pieces, png, radialGradient, sharp } from "./vroid.mjs";

const { PI, sin, cos, hypot, min, max, floor, ceil, round, abs, sign } = Math;
const EYE = [40.5, 68.9];
const IRIS = [38.05, 69.75];
const mm = ([x, y]) => [x * 1000, (y - 1.3) * 1000];

const near = (v, at, wide) => Math.exp(-(((v - at) / wide) ** 2));
const fullness = (x, y) => near(y, 30, 15) * near(abs(x), 40, 17);
/**
 * How far forward a point goes, in mm, for the depth of a drawn face: one nearly flat plane with the eyes on it, no hollow between them, a small
 * nose, lips that stay behind the line from it to the chin, and a cheek that is fullest beside the nose. The sample has a muzzle that shows when she looks up.
 */
const depth = (x, y) => 6 * near(y, 70, 15) * near(x, 0, 17) + 6 * near(y, 72, 19) * near(abs(x), 38, 15) - 3 * near(y, 36, 8) * near(x, 0, 8) + (smooth(12, -1, y) - 3 * near(y, 20, 9)) * near(x, 0, 20) + 3 * fullness(x, y);

/** Where a point of the sample goes: eyes of another size and slant, a small low mouth, and the line of the cheeks and chin. */
const reshape = ({ eye, mouth, cheeks, short = 0 }) => ([px, py, pz]) => {
  let [x, y] = mm([px, py]);
  const side = sign(x) || 1;
  if (pz > 0.03) {
    const [dx, dy] = [abs(x) - EYE[0], y - EYE[1]];
    const w = 1 - smooth(1.0, 1.95, hypot(dx / 24, dy / 16));
    x = side * (abs(x) + w * (dx * (eye.wide - 1) + eye.apart));
    y += w * (dy * (eye.high - 1) + eye.slant * dx) + eye.brow * smooth(86, 91, y) * smooth(116, 108, y);
    const m = (1 - smooth(7, 15, abs(y - 19))) * (1 - smooth(23, 40, abs(x)));
    x *= 1 - m * (1 - mouth.narrow);
    y -= mouth.down * smooth(38, 26, y) * smooth(-13, 9, y) * (1 - smooth(17, 32, abs(x)));
  }
  const front = smooth(0, 0.03, pz);
  const deep = depth(x, y) * front;
  x += side * 3 * fullness(x, y) * front;
  y += short * max(0, 44 - y) * smooth(-0.012, 0.03, pz);
  x *= lerp(1, curve(cheeks, (y + 14) / 60)[0], smooth(-0.012, 0.012, pz));
  return [x / 1000, y / 1000 + 1.3, pz + deep / 1000];
};

/**
 * What the sample leaves out of its shapes: next to nothing moves in its sad eye.
 * Gives how far a point of her calm face goes, in mm; `brow`: how far along her brow it is, from the nose, or nothing.
 */
function acting(name, [x, y], brow) {
  const [side, out] = [sign(x) || 1, abs(x) - EYE[0]];
  // Doubt and mischief are one brow up and the other down.
  if (brow !== undefined && name === "BRW_One") return [0, x > 0 ? lerp(3.4, 7.4, brow) : lerp(-2.6, -0.6, brow)];
  if (brow !== undefined) return [0, { EYE_Wide: 5.0, BRW_Sorrow: lerp(5.0, -2.2, brow), BRW_Angry: lerp(-2.6, 2.6, brow) }[name] ?? 0];
  const eye = 1 - smooth(1.0, 1.7, hypot(out / 24, (y - EYE[1]) / 16));
  const lid = smooth(-10, 4, y - EYE[1]);
  if (name === "EYE_Sorrow") return [0, eye * (-0.24 * out * lerp(0.35, 1, lid) + 3.2 * lid)];
  if (name === "EYE_Angry") return [0, 0.11 * out * eye * lid];
  if (name === "EYE_Wide") { const all = 1 - smooth(1.0, 2.1, hypot(out / 26, (y - EYE[1]) / 21)); return [0.07 * side * out * all * smooth(2, 18, abs(x)), all * (0.36 * clamp(y - EYE[1], -14, 14) + 0.4)]; }
  // One eye squeezes while the other stays wide.
  if (name === "EYE_Odd") { const all = 1 - smooth(1.0, 2.1, hypot(out / 26, (y - EYE[1]) / 21)); return [0, all * clamp(y - EYE[1], -14, 14) * (side > 0 ? 0.10 : -0.42)]; }
  if (name === "EYE_Under") return [0, 4.6 * (1 - lid) * eye * max(0, 1 - (out / 25) ** 2)];
  return [0, 0];
}

/** Shapes that no VRoid face has: her iris shrinks or goes, her eye opens past what an eye can, her lower lid rises. The mouths are in `boca.mjs`. */
const MORE = ["EYE_Small", "EYE_Blank", "EYE_Wide", "EYE_Under", "MTH_Yell", "MTH_Wave", "MTH_Cat", "MTH_Teeth", "MTH_Huge", "MTH_Skew", "BRW_One", "EYE_Odd", "MTH_Cry", "MTH_Gape"].map((n) => `Fcl_${n}`);

/** The parts of her face in the shape of her style. `blend`: the expressions of the sample that are her calm face. */
export function shapeFace(B, style, extra = () => {}) {
  const iris = partOf(B, /EyeIris/);
  const copy = (p) => ({ ...p, pos: [...p.pos], nor: [...p.nor], uv: [...p.uv], skin: [...p.skin], idx: [...p.idx], targets: p.targets.map((t) => ({ pos: [...t.pos], nor: [...t.nor] })) });
  const face = { parts: copy(partOf(B, /FaceMouth/)), iris: copy(iris), shine: copy(iris), skin: copy(partOf(B, /Face_00_SKIN/)) };
  pieces(partOf(B, /EyeHighlight/)).filter((p) => p.u[0] > 0.5).forEach((p, i) => { face[`lid${i}`] = copy(p); });
  const names = face.skin.targetNames;
  names.push(...MORE, ...ADDED);
  for (const p of Object.values(face)) { while (p.targets.length < names.length) p.targets.push({ pos: p.pos.map(() => [0, 0, 0]), nor: p.pos.map(() => [0, 0, 0]) }); p.targetNames = names; }
  /** The middle of her iris. */
  const heart = (s, z) => [(s * (IRIS[0] + style.eye.apart)) / 1000, 1.3 + (IRIS[1] + style.iris.up) / 1000, z];
  const calm = style.blend.map(([name, w]) => [names.indexOf(name), w]);
  const moved = reshape(style);
  // The iris is larger than the one of the sample: her lids cut it above and nearly touch it below.
  const grown = ([x, y, z]) => { const s = sign(x); const [px, py] = mm([x, y]); return [(s * (IRIS[0] + style.eye.apart + (abs(px) - IRIS[0]) * style.iris.wide)) / 1000, 1.3 + (IRIS[1] + style.iris.up + (py - IRIS[1]) * style.iris.high) / 1000, z + (depth(px, py) - 1.2) / 1000]; };
  for (const [name, p] of Object.entries(face)) {
    const to = p.pos.length === iris.pos.length && (name === "iris" || name === "shine") ? grown : moved;
    const rest = p.pos.map((q, i) => calm.reduce((s, [t, w]) => add(s, mul(p.targets[t].pos[i], w)), q));
    p.pos = rest.map(to);
    const high = name.startsWith("lid") && rest.every((q) => mm(q)[1] > 82);
    const far = rest.map((q) => abs(mm(q)[0]));
    const along = high ? far.map((x) => (x - min(...far)) / (max(...far) - min(...far))) : [];
    p.targets.forEach((t, k) => {
      const shape = names[k].replace("Fcl_", "");
      const less = to === grown && { EYE_Small: 0.55, EYE_Blank: 1 }[shape];
      if (less) { t.pos = p.pos.map((q) => mul(sub(heart(sign(q[0]), q[2]), q), less)); return; }
      t.pos = t.pos.map((d, i) => {
        const [x, y] = to === grown ? [0, 0] : acting(shape, mm(rest[i]), along[i]);
        return hypot(...d, x, y) > 1e-7 ? sub(to(add(rest[i], add(d, [x / 1000, y / 1000, 0]))), p.pos[i]) : d;
      });
    });
  }
  face.shine.pos = face.shine.pos.map((p) => add(p, [0, 0, 0.0006]));
  extra(face, style);
  smoothFace(face.skin, style);
  // Light falls on her face as on an egg: no socket, nose or lip makes a stain. The neck, the ears and what is under the jaw keep their own.
  const { skin } = face;
  skin.nor = skin.nor.map((n, i) => {
    const [x, y, z] = skin.pos[i];
    const w = smooth(-0.005, 0.02, z) * smooth(0.97, 0.80, -n[1]) * (1 - smooth(0.078, 0.086, abs(x)));
    const egg = unit([x / 0.0062, (y - 1.385) / 0.0165, (z + 0.012) / 0.0045]);
    for (const t of skin.targets) t.nor[i] = mul(t.nor[i], 1 - w);
    return unit(add(mul(n, 1 - w), mul(egg, w)));
  });
  // The strips that carry her brows are as thin as those of the sample and lie half in her skin: wider and in front of it, or they would
  // cut the line that is drawn.
  for (const [name, p] of Object.entries(face)) if (name.startsWith("lid") && p.pos.every((q) => mm(q)[1] > 80)) {
    const middle = (x) => { let [sum, weight] = [0, 0]; for (const q of p.pos) { const w = Math.exp(-(((q[0] - x) / 0.004) ** 2)); sum += w * q[1]; weight += w; } return sum / weight; };
    p.pos = p.pos.map((q) => [q[0], q[1] + 0.4 * (q[1] - middle(q[0])), q[2] + 0.0035]);
  }
  // What is drawn on her takes its place in the drawing from its place on her face.
  for (const [name, p] of Object.entries(face)) if (name.startsWith("lid")) p.uv = p.pos.map((q) => onSheet(mm(q)));
  const whites = pieces(face.parts).filter((p) => p.v[0] > 0.29 && p.v[1] < 0.48).flatMap((p) => p.pos.map((q) => q.join()));
  const white = new Set(whites);
  face.white = { ...face.parts, idx: [], uv: face.parts.pos.map((q) => { const [u, v] = onSheet(mm(q)); return [u, v + 0.5]; }) };
  // Behind her lids all around, or it would swell out of the corner by her nose.
  face.white.pos = face.white.pos.map((p) => sub(p, [0, 0, 0.0009]));
  const inside = [];
  for (let i = 0; i < face.parts.idx.length; i += 3) { const tri = face.parts.idx.slice(i, i + 3); (tri.every((v) => white.has(face.parts.pos[v].join())) ? face.white.idx : inside).push(...tri); }
  // Her mouth is drawn, as her eyes are: what the sample has in it goes.
  face.parts.idx = inside.filter((_, i, all) => { const t = i - (i % 3); return [0, 1, 2].some((k) => face.parts.pos[all[t + k]][1] > 1.345); });
  const [lips, key] = lipsOf(skin);
  shutLips(skin, lips, key);
  const grounds = new Map();
  const ahead = (name) => {
    const t = skin.targets[names.indexOf(name)], opens = t?.pos.some((d) => hypot(...d) > 1e-5), key = opens ? name : "";
    if (!grounds.has(key)) grounds.set(key, surface(opens ? { ...skin, pos: skin.pos.map((p, i) => add(p, t.pos[i])) } : skin, 96, 72, 3).on);
    return grounds.get(key);
  };
  face.mouth = mouthOn(names, ahead, style.mouthLine, skin.skin[lips[0][0]]);
  face.teeth = mouthOn(names, ahead, style.mouthLine, skin.skin[lips[0][0]], true);
  const eyeUv = (cell) => (q) => { const [x, y] = mm(q); return [cell + 0.25 + (x - sign(x) * (IRIS[0] + style.eye.apart)) / (2 * IRIS_BOX), 0.5 - (y - IRIS[1] - style.iris.up) / IRIS_BOX]; };
  face.iris.uv = face.iris.pos.map(eyeUv(0));
  face.shine.uv = face.shine.pos.map(eyeUv(0.5));
  // The middle of her left brow, from the nose outwards: the line is drawn where the mesh is.
  const strip = Object.entries(face).filter(([name]) => name.startsWith("lid")).map(([, p]) => p.pos.map(mm)).find((list) => list.every(([x, y]) => x > 0 && y > 82));
  const [x0, x1] = [min(...strip.map((p) => p[0])), max(...strip.map((p) => p[0]))];
  const third = (k) => { const near = strip.filter(([x]) => abs((x - x0) / (x1 - x0) - k) < 0.18); return near.reduce((s, [, y]) => s + y, 0) / near.length; };
  const [a, b, c] = [third(0.15), third(0.5), third(0.85)];
  const spine = Array.from({ length: 9 }, (_, i) => { const t = i / 8; const s = (t - 0.5) / 0.35; return [lerp(x0 + 6.4, x1 - 0.4, t), b + ((c - a) / 2) * s + ((a + c) / 2 - b) * s * s]; });
  const rim = openings(skin);
  shutEyes([skin, ...Object.entries(face).filter(([name]) => name.startsWith("lid")).map(([, p]) => p)], names, rim);
  oneCurve(face, names, rim);
  expressionArcs(face, style.acting);
  face.under = underLine(skin, names, rim);
  return { face, targetNames: names, rim: { ...rim, spine }, toon: toons(face, names, "J_Bip_C_Head", heart) };
}

/**
 * A shut eye is one line, and which way it bends says why it is shut: over the top for joy, under it for sleep or a blink. The sample draws both as
 * slopes that fall towards the nose, which reads as anger. The lower lid ends under the upper one, or a lid that is nearly shut would leave a slit.
 */
const SHUT = [[/^Fcl_(ALL|EYE)_Joy(_[LR])?$/, (u) => lerp(63.0, 64.5, u) + 6.6 * sin(PI * u) ** 0.8], [/^Fcl_EYE_Close(_[LR])?$/, (u) => lerp(61.0, 63.5, u) - 5.6 * sin(PI * u)]];
function shutEyes(parts, names, { upper, lower }) {
  const [skin] = parts, [from, to] = [upper[0][0], upper.at(-1)[0]];
  const height = (line, x) => { const i = clamp(line.findIndex((p) => p[0] >= x), 1, line.length - 1), [a, b] = [line[i - 1], line[i]]; return lerp(a[1], b[1], clamp((x - a[0]) / (b[0] - a[0] || 1))); };
  const vertex = ([x, y], side) => skin.pos.reduce((best, p, i) => { const [px, py] = mm(p), d = p[2] > 0.02 ? hypot(px * side - x, py - y) : 99; return d < best[1] ? [i, d] : best; }, [0, 99])[0];
  for (const side of [1, -1]) {
    const rims = [upper, lower].map((line) => line.map((p) => [p, vertex(p, side)]));
    names.forEach((name, k) => {
      const line = SHUT.find(([which]) => which.test(name))?.[1];
      // How much further each lid has to go than in the sample, along the eye.
      const more = line && rims.map((rim, low) => rim.map(([[x, y], v]) => [x, line(clamp((x - from) / (to - from))) + low * 5.0 * sin(PI * clamp((x - from) / (to - from))) ** 0.6 - y - 1000 * skin.targets[k].pos[v][1]]));
      if (!line || rims[0].every(([, v]) => hypot(...skin.targets[k].pos[v]) < 0.002)) return;
      for (const part of parts) part.targets[k].pos = part.targets[k].pos.map((d, i) => {
        const [px, y] = mm(part.pos[i]), x = px * side;
        if (x < from - 9 || x > to + 11 || part.pos[i][2] < 0.02) return d;
        const [top, bottom] = [height(upper, x), height(lower, x)], low = y < (top + bottom) / 2, off = low ? bottom - y : y - top;
        const w = (1 - smooth(3, 13, off)) * smooth(from - 9, from, x) * smooth(to + 11, to, x);
        return w ? [d[0], d[1] + (w * height(more[+low], x)) / 1000, d[2]] : d;
      });
    });
  }
}

/** Her skin in two: the face, which is drawn in one tone whatever way she turns, and the ears, which are round. */
export function faceAndEars(skin) {
  // The ears have corners of the picture for themselves.
  const ear = (i) => { const [u, v] = skin.uv[i]; return (v < 0.076 || v > 0.44) && (u < 0.12 || u > 0.38) && abs(skin.pos[i][0]) > 0.055 && skin.pos[i][1] < 1.44; };
  const ears = [], front = [];
  for (let i = 0; i < skin.idx.length; i += 3) { const tri = skin.idx.slice(i, i + 3); (tri.every(ear) ? ears : front).push(...tri); }
  return [{ ...skin, idx: front }, { ...skin, idx: ears }];
}

/** The part of the drawing with her eyes and brows: 160 by 80 mm; the same again below it for the whites. */
const SHEET = { x: -80, y: 124, w: 160, h: 80 };
const onSheet = ([x, y]) => [(x - SHEET.x) / SHEET.w, (SHEET.y - y) / SHEET.h / 2];
const IRIS_BOX = 44;

/** The edges of her skin where there is a hole in it: loops of points by their key, the one that begins at `start(points)`. */
function rimOf(skin, start) {
  // Without the sign of a zero: it would cut the loop in the middle of her face.
  const key = (v) => skin.pos[v].map((x) => (+x.toFixed(6) + 0).toFixed(6)).join();
  const count = new Map();
  for (let i = 0; i < skin.idx.length; i += 3) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) { const k = [key(skin.idx[i + a]), key(skin.idx[i + b])].sort().join("|"); count.set(k, (count.get(k) ?? 0) + 1); }
  const next = new Map();
  for (const [k, n] of count) if (n === 1) { const [a, b] = k.split("|"); next.set(a, [...(next.get(a) ?? []), b]); next.set(b, [...(next.get(b) ?? []), a]); }
  const first = start([...next.keys()].map((k) => [k, k.split(",").map(Number)]));
  const loop = [first];
  for (let at = first; ;) { const to = next.get(at).find((k) => !loop.includes(k)); if (!to) break; loop.push(to); at = to; }
  return { loop, key };
}

/** The line below her eye. A calm eye has none, only a few points; without it the white of a wide or an empty one would run into her skin. */
function underLine(skin, names, { lower }) {
  const part = { pos: [], nor: [], uv: [], skin: [], idx: [], targetNames: names, targets: names.map(() => ({ pos: [], nor: [] })) }, last = lower.length - 1;
  for (const s of [1, -1]) {
    const from = part.pos.length;
    lower.forEach(([x, y], i) => {
      const v = skin.pos.reduce((best, p, k) => { const [px, py] = mm(p), d = p[2] > 0.02 ? hypot(px * s - x, py - y) : 99; return d < best[1] ? [k, d] : best; }, [0, 99])[0];
      const [a, b] = [lower[max(0, i - 1)], lower[min(last, i + 1)]], l = hypot(b[0] - a[0], b[1] - a[1]) || 1, wide = 2.3 * sin(PI * clamp(i / last, 0.12, 0.88)) ** 0.5;
      const out = [(s * (b[1] - a[1])) / l, -(b[0] - a[0]) / l].map((q) => (q * wide) / 1000);
      for (const k of [0, 1]) {
        part.pos.push(add(skin.pos[v], [0, 0, 0.0012])); part.nor.push([0, 0, 1]); part.uv.push(INK); part.skin.push(skin.skin[v]);
        names.forEach((name, n) => { const d = skin.targets[n].pos[v], full = { Fcl_EYE_Blank: 1, Fcl_EYE_Small: 0.6 }[name]; part.targets[n].pos.push(full && k ? add(d, [out[0] * full, out[1] * full, 0]) : d); part.targets[n].nor.push([0, 0, 0]); });
      }
      if (i < last) { const q = from + i * 2; part.idx.push(...(s > 0 ? [q, q + 1, q + 2, q + 2, q + 1, q + 3] : [q, q + 2, q + 1, q + 1, q + 2, q + 3])); }
    });
  }
  return part;
}
/** The sample moves her brows and the strips over her eyes a piece at a time, and a line drawn on them comes out crooked: a brow bends as one curve, and
 * the fold of her lid goes where her lashes go. */
function oneCurve(face, names, { upper }) {
  const [from, to] = [upper[0][0], upper.at(-1)[0]];
  const edge = (side) => upper.map(([x, y]) => face.skin.pos.reduce((best, p, i) => { const [px, py] = mm(p), d = p[2] > 0.02 ? hypot(px * side - x, py - y) : 99; return d < best[1] ? [i, d] : best; }, [0, 99])[0]);
  const edges = { 1: edge(1), [-1]: edge(-1) };
  const height = (x) => { const i = clamp(upper.findIndex((p) => p[0] >= x), 1, upper.length - 1), [a, b] = [upper[i - 1], upper[i]]; return [i, clamp((x - a[0]) / (b[0] - a[0] || 1))]; };
  for (const [name, p] of Object.entries(face)) if (name.startsWith("lid")) {
    const brow = p.pos.every((q) => mm(q)[1] > 80), far = p.pos.map((q) => abs(q[0]) * 1000), [lo, hi] = [min(...far), max(...far)];
    names.forEach((shape, k) => {
      const t = p.targets[k];
      if (brow) {
        if (!/_(BRW|EYE|ALL)_/.test(shape) || t.pos.every((d) => hypot(...d) < 1e-6)) return;
        // The parabola nearest to where the points go, for each way they go.
        const u = far.map((x) => (2 * (x - lo)) / (hi - lo) - 1), side = p.pos.map((q) => sign(q[0]));
        for (const s of [1, -1]) for (let a = 0; a < 3; a++) {
          const at = u.map((_, i) => i).filter((i) => side[i] === s); if (at.length < 4) continue;
          const m = [0, 1, 2].map((r) => [0, 1, 2].map((q) => at.reduce((t, i) => t + u[i] ** (r + q), 0))), v = [0, 1, 2].map((r) => at.reduce((sum, i) => sum + t.pos[i][a] * u[i] ** r, 0));
          for (let r = 0; r < 3; r++) for (let q = r + 1; q < 3; q++) { const f0 = m[q][r] / m[r][r]; for (let w = r; w < 3; w++) m[q][w] -= f0 * m[r][w]; v[q] -= f0 * v[r]; }
          const x = [0, 0, 0]; for (let r = 2; r >= 0; r--) x[r] = (v[r] - [0, 1, 2].reduce((sum, w) => sum + (w > r ? m[r][w] * x[w] : 0), 0)) / m[r][r];
          for (const i of at) t.pos[i] = t.pos[i].map((d, w) => (w === a ? x[0] + x[1] * u[i] + x[2] * u[i] ** 2 : d));
        }
      } else if (/_EYE_(Angry|Fun|Sorrow|Surprised|Spread|Wide|Odd)/.test(shape)) t.pos = t.pos.map((d, i) => {
        const [px, y] = mm(p.pos[i]), side = sign(px), x = clamp(px * side, from, to), [n, f0] = height(x), over = y - lerp(upper[n - 1][1], upper[n][1], f0);
        if (over < 0) return d;
        const [a, b] = [n - 1, n].map((q) => face.skin.targets[k].pos[edges[side][q]]);
        return d.map((q, w) => lerp(q, lerp(a[w], b[w], f0), smooth(0, 2.5, over)));
      });
    });
  }
}
function expressionArcs(face, { gaspDrop, sadLift, level }) {
  // A high brow disappears behind the fringe. Keep the arch below it when she gasps,
  // and let the inner end lead when she is sad. Excitement uses the wide eye too,
  // so only the gasp releases the upward pull at the outer corners.
  for (const [name, part] of Object.entries(face)) {
    const lid = name.startsWith("lid");
    if (!lid && name !== "skin" && name !== "parts" && name !== "white") continue;
    const brow = lid && part.pos.every((p) => p[1] > 1.38);
    const gasp = part.targets[part.targetNames.indexOf("Fcl_MTH_Surprised")];
    const sorrow = part.targets[part.targetNames.indexOf("Fcl_BRW_Sorrow")];
    part.pos.forEach(([x, y, z], i) => {
      const out = abs(x) - 0.04;
      if (brow) {
        gasp.pos[i] = add(gasp.pos[i], [0, gaspDrop - 0.18 * out, 0]);
        sorrow.pos[i] = [0, sadLift - 0.19 * out, 0.0006];
      } else if (z > 0.03) {
        const eye = smooth(1.7, 1, hypot(out / 0.026, (y - 1.369) / 0.017));
        gasp.pos[i] = add(gasp.pos[i], [0, eye * (0.22 * (y - 1.369) - level * out), 0]);
      }
    });
  }
}

/** The edges of her upper and her lower lip, from her right to her left. */
function lipsOf(skin) {
  const { loop, key } = rimOf(skin, (points) => points.filter(([, [x, y, z]]) => abs(x) < 0.03 && y > 1.295 && y < 1.335 && z > 0.03).sort((a, b) => a[1][0] - b[1][0])[0][0]);
  const vertex = new Map(skin.pos.map((_, v) => [key(v), v]));
  const rim = loop.map((k) => vertex.get(k));
  const end = rim.reduce((best, v, i) => (skin.pos[v][0] > skin.pos[rim[best]][0] ? i : best), 0);
  const ways = [rim.slice(0, end + 1), [rim[0], ...rim.slice(end).reverse()]];
  // Which of the two is the upper lip shows when she opens her mouth.
  const open = skin.targets[skin.targetNames.indexOf("Fcl_MTH_A")];
  const falls = (way) => way.reduce((s, v) => s + skin.pos[v][1] + open.pos[v][1], 0) / way.length;
  return [falls(ways[0]) > falls(ways[1]) ? ways : [ways[1], ways[0]], key];
}

/** The edge of her left eye, from the inner corner over the top to the outer one, and back below. */
function openings(skin) {
  const { loop } = rimOf(skin, (all) => all.filter(([, [x, y]]) => x > 0.02 && x < 0.066 && y > 1.348 && y < 1.392).sort((a, b) => a[1][0] - b[1][0])[0][0]);
  const points = loop.map((k) => mm(k.split(",").map(Number)));
  const outer = points.reduce((best, p, i) => (p[0] > points[best][0] ? i : best), 0);
  const [one, two] = [points.slice(0, outer + 1), [points[0], ...points.slice(outer).reverse()]];
  const height = (list) => list.reduce((s, p) => s + p[1], 0) / list.length;
  return height(one) > height(two) ? { upper: one, lower: two } : { upper: two, lower: one };
}

// ---------------------------------------------------------------- drawing
const f = (x) => +x.toFixed(2);
const at = ([x, y]) => `${f(x)} ${f(-y)}`;
/** A smooth line through points. */
const flow = (points) => points.map((p, i) => {
  if (!i) return `M${at(p)}`;
  const [a, b, c, d] = [points[max(0, i - 2)], points[i - 1], p, points[min(points.length - 1, i + 1)]];
  return `C${at([b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6])} ${at([c[0] - (d[0] - b[0]) / 6, c[1] - (d[1] - b[1]) / 6])} ${at(c)}`;
}).join("");
const joined = (one, two) => `${flow(one)}L${flow(two).slice(1)}Z`;
/** A stroke as a pen makes it: `wide(t)` along the points. */
export function ink(points, wide, colour, opacity = 1) {
  const n = 24;
  const line = Array.from({ length: n + 1 }, (_, i) => walk(points, i / n));
  const edge = (s) => line.map((p, i) => { const [a, b] = [line[max(0, i - 1)], line[min(n, i + 1)]]; const d = hypot(b[0] - a[0], b[1] - a[1]) || 1; const k = (s * wide(i / n)) / 2 / d; return [p[0] - (b[1] - a[1]) * k, p[1] + (b[0] - a[0]) * k]; });
  return `<path d="${joined(edge(1), edge(-1).reverse())}" fill="${colour}" fill-opacity="${opacity}"/>`;
}
/** A point along a line, by length. */
function walk(points, t) {
  const steps = points.slice(1).map((p, i) => hypot(p[0] - points[i][0], p[1] - points[i][1]));
  let left = clamp(t) * steps.reduce((s, x) => s + x, 0);
  for (let i = 0; i < steps.length; i++) { if (left <= steps[i] || i === steps.length - 1) { const k = steps[i] ? left / steps[i] : 0; return [lerp(points[i][0], points[i + 1][0], k), lerp(points[i][1], points[i + 1][1], k)]; } left -= steps[i]; }
}
const taper = (wide, a = 0.25, b = 0.6) => (t) => wide * smooth(0, a, t) * (1 - smooth(b, 1, t)) + 0.02;
const mirrored = (content) => `${content}<g transform="scale(-1 1)">${content}</g>`;
const blurred = (id, d) => `<filter id="${id}" filterUnits="userSpaceOnUse" x="-90" y="-150" width="180" height="180"><feGaussianBlur stdDeviation="${d}"/></filter>`;

/** Her lashes and brows: one heavy line over the eye, tufts where it bends, and nothing under it but a few points. */
function drawLines({ upper, lower, spine }, { lash, brow }) {
  const n = 40;
  const top = Array.from({ length: n + 1 }, (_, i) => walk(upper, i / n));
  const up = (t) => { const [a, b] = [walk(upper, max(0, t - 0.03)), walk(upper, min(1, t + 0.03))]; const d = hypot(b[0] - a[0], b[1] - a[1]); return [-(b[1] - a[1]) / d, (b[0] - a[0]) / d]; };
  const off = (t, far) => { const [p, u] = [walk(upper, t), up(t)]; return [p[0] + u[0] * far, p[1] + u[1] * far]; };
  const thick = (t) => lash.thick * smooth(-0.04, 0.20, t) * (1 - 0.45 * smooth(0.70, 1, t)) + 0.35;
  const end = walk(upper, 1);
  const wing = [end[0] + lash.wing[0], end[1] + lash.wing[1]];
  const over = top.map((_, i) => off(i / n, thick(i / n)));
  const under = top.map((_, i) => off(i / n, -0.5 - lash.lid * sin((PI * i) / n) ** 0.7));
  const mass = `<path d="${flow([...over.slice(0, n - 1), [lerp(over[n - 2][0], wing[0], 0.5), lerp(over[n - 2][1], wing[1], 0.40)], wing])}L${flow([wing, [lerp(end[0], wing[0], 0.4), lerp(end[1], wing[1], 0.3) - 0.8], ...under.reverse()]).slice(1)}Z" fill="${lash.colour}"/>`;
  // Light hair has lashes that pale towards their upper edge.
  const pale = lash.pale ? ink(Array.from({ length: 13 }, (_, i) => { const t = lerp(0.10, 0.93, i / 12); return off(t, thick(t) * 0.80); }), (t) => lash.thick * 0.42 * sin(PI * clamp(0.06 + 0.88 * t)), lash.pale) : "";
  /** One lash, [where, how long, how far it leans, how thick, how far it droops]: a curved stroke that leaves the line. */
  const hair = ([t, long, lean, wide, droop = 0]) => { const [p, u] = [off(t, thick(t) * 0.4), up(t)]; const far = [p[0] + u[0] * long + lean, p[1] + u[1] * long - droop]; return ink([p, [lerp(p[0], far[0], 0.42) - lean * 0.10, lerp(p[1], far[1], 0.58)], far], (k) => wide * (1 - k) ** 0.8 + 0.06, lash.colour); };
  const point = (t) => { const p = walk(lower, t); return ink([[p[0], p[1] - 0.2], [p[0] + 0.15, p[1] - 1.5]], (k) => 0.95 * (1 - k) + 0.1, lash.colour); };
  const outer = Array.from({ length: 9 }, (_, i) => walk(lower, lerp(1, lash.outer, i / 8)));
  const line = spine.map(([x, y], i) => [x, y + brow.arch * sin((PI * i) / 8) + brow.tilt * (i / 8 - 0.5)]);
  return mirrored(`${mass}${pale}${lash.hairs.map(hair).join("")}${ink(Array.from({ length: 9 }, (_, i) => off(lerp(lash.fold[0], lash.fold[1], i / 8), lash.fold[2] + 0.8 * sin((PI * i) / 8))), taper(0.75, 0.3, 0.6), lash.colour, 0.55)}
    ${ink(outer, (t) => 0.95 * (1 - 0.7 * t) + 0.05, lash.colour)}${lash.points.map(point).join("")}
    ${ink(Array.from({ length: 7 }, (_, i) => walk(lower, i / 30)), (t) => 0.8 * (1 - t) ** 0.7 + 0.05, lash.colour)}
    ${ink(line, (t) => brow.thick * smooth(-0.05, 0.22, t) * (1 - 0.8 * smooth(0.55, 1, t)) + 0.1, brow.colour)}`);
}

/** The whites of her eyes, in the shade of the lid. */
function drawWhites({ upper }, { white }) {
  const shade = (deep) => `<path d="${flow([[upper[0][0] - 6, upper[0][1] + 6], ...upper.map(([x, y], i) => [x, y - deep * sin(PI * clamp(0.10 + (0.80 * i) / (upper.length - 1)))]), [upper.at(-1)[0] + 6, upper.at(-1)[1] + 2]])}L90 -124L0 -124Z" fill="${white.shade}"/>`;
  return `<rect x="-80" y="-124" width="160" height="80" fill="${white.colour}"/>${mirrored(`<clipPath id="half"><rect x="0" y="-124" width="80" height="80"/></clipPath><g clip-path="url(#half)">${shade(2.6)}</g>`)}`;
}

/** Her iris, in a box of 44 mm around its middle; the light on it goes on a sheet of its own, which an expression can hide. */
function drawIris({ iris }) {
  const [rx, ry] = iris.size;
  const { colours: c } = iris;
  /** The outline, but for a gap below a little to the side of her nose. */
  const rim = (k) => { const at = (deg) => [rx * k * sin((deg * PI) / 180), ry * k * cos((deg * PI) / 180)]; const [a, b] = [at(iris.gap), at(-iris.gap)]; return `M${f(a[0])} ${f(a[1])}A${f(rx * k)} ${f(ry * k)} 0 1 0 ${f(b[0])} ${f(b[1])}`; };
  const oval = (k) => `cx="0" cy="0" rx="${f(rx * k)}" ry="${f(ry * k)}"`;
  const lens = (w, h, y = 0) => `<ellipse cx="0" cy="${f(ry * y)}" rx="${f(rx * w)}" ry="${f(ry * h)}"`;
  // Dark above, where the lid shades it, and open below: there the rim stops and the light that went in comes out. Around the pupil two lines
  // of light follow it, and what is in the middle of it is the colour of her magic.
  const body = `<defs>${linearGradient("ir", [[0, c.dark], [0.34, c.dark], [0.56, c.body], [0.84, c.light], [1, c.light]])}${radialGradient("ig", [[0, c.glow, 1], [0.62, c.glow, 0.95], [1, c.glow, 0]])}<clipPath id="ic"><ellipse ${oval(1)}/></clipPath></defs>
    <ellipse ${oval(1)} fill="url(#ir)"/><g clip-path="url(#ic)">
      <path d="M${f(-rx * 1.1)} ${f(-ry * 1.1)}H${f(rx * 1.1)}V${f(-ry * iris.shade)}Q0 ${f(-ry * (iris.shade + 0.26))} ${f(-rx * 1.1)} ${f(-ry * iris.shade)}Z" fill="${c.rim}" fill-opacity=".80"/>
      ${lens(0.69, 0.37, 0.72)} fill="url(#ig)"/>
      ${lens(iris.pupil + 0.24, 0.56, 0.02)} fill="${c.light}" fill-opacity=".85"/>${lens(iris.pupil + 0.13, 0.52, 0)} fill="${c.dark}"/>
      ${lens(iris.pupil, 0.42, -0.02)} fill="${c.rim}"/>${lens(iris.pupil * 0.38, 0.27, 0)} fill="${c.heart ?? c.glow}"/>
      <path d="M-8 2Q-6 6 -3 6L-5 7Q-8 6 -8 2ZM8 1Q7 5 4 6L6 6Q8 5 8 1Z" fill="${c.glow}" fill-opacity=".85"/>
      <path d="${rim(1)}" fill="none" stroke="${c.rim}" stroke-width="${iris.line}" stroke-linecap="round"/></g>`;
  return { body, light: iris.light(rx * 0.86, ry * 0.92) };
}

/** Cel shadows stay on the face; only the wash on her cheeks follows her mood. */
function drawSkin({ skin }) {
  return `<g fill="#d78280" fill-opacity=".39">
    <path d="${skin.fringe}"/>
    <path d="M-2 -${skin.nose + 3}l5 3 -4 2 -2 -1Z"/>
    <path d="M-38 10Q-12 31 0 29Q17 29 38 9L25 36H-25Z"/>
    </g>
    <path d="M-1 -${skin.nose + 6}l1.7 -1 .2 2.4 -1.4 .2Z" fill="#fff"/>
    ${ink([[-0.35, skin.nose + 0.7], [0.35, skin.nose - 1.0]], (t) => 1.15 * sin(PI * (0.15 + 0.75 * t)), skin.ink)}
    ${skin.more ?? ""}`;
}

/** Red carries the wash, green the shadow across her eyes, blue the strokes on her cheeks. */
function drawMoods({ skin }) {
  const [bx, by] = skin.blush.at;
  const strokes = [-7.5, -4, -0.5, 3].map((d) => ink([[bx + d + 1.3, by + 3.6], [bx + d - 1.3, by - 3.2]], taper(0.95, 0.25, 0.55), "#0000ff")).join("");
  return `<defs><filter id="wash" x="-30%" y="-70%" width="160%" height="240%"><feGaussianBlur stdDeviation="4.5 3.5"/></filter>${linearGradient("mg", [[0, "#0f0", 1], [0.42, "#0f0", 1], [1, "#0f0", 0]])}</defs>
    <g style="mix-blend-mode:screen"><rect x="-80" y="-124" width="160" height="72" fill="url(#mg)"/></g>
    <g style="mix-blend-mode:screen" filter="url(#wash)" transform="translate(0 ${-by})" fill="#f00">
      <path d="M-71 -7Q-62 -11 -48 -7L-35 -5L-19 3Q-40 2 -49 8L-64 4Z M20 1Q34 -4 44 -4Q61 -10 68 -8L64 2L48 6L36 3Z" fill-opacity=".75"/>
      <path d="M-30 1Q-5 -9 25 0Q6 4 -30 1Z" fill-opacity=".48"/>
    </g>
    <g style="mix-blend-mode:screen">${mirrored(strokes)}</g>`;
}

/** Lays the drawing, seen from the front, on the picture of her skin: `base` is that picture, `box` the part of the texture it is. */
async function lay(base, part, drawing, box) {
  const S = 4096;
  const [view, size] = [[-80, -124, 160, 160], base.w];
  const { data: d } = await sharp(svg(S, S, drawing, view.join(" "))).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const read = (x, y) => {
    const [px, py] = [clamp(((x - view[0]) / view[2]) * S - 0.5, 0, S - 1.001), clamp(((-y - view[1]) / view[3]) * S - 0.5, 0, S - 1.001)];
    const [ix, iy, fx, fy] = [floor(px), floor(py), px % 1, py % 1];
    const out = [0, 0, 0, 0];
    for (const [a, b, w] of [[0, 0, (1 - fx) * (1 - fy)], [1, 0, fx * (1 - fy)], [0, 1, (1 - fx) * fy], [1, 1, fx * fy]]) { const i = ((iy + b) * S + ix + a) * 4; const k = w * d[i + 3]; out[3] += k; for (let c = 0; c < 3; c++) out[c] += k * d[i + c]; }
    return out[3] ? [out[0] / out[3], out[1] / out[3], out[2] / out[3], out[3] / 255] : null;
  };
  const uv = part.uv.map(([u, v]) => [((u - box[0]) / (box[2] - box[0])) * size, ((v - box[1]) / (box[3] - box[1])) * size]);
  const done = new Uint8Array(size * size);
  for (let i = 0; i < part.idx.length; i += 3) {
    const tri = part.idx.slice(i, i + 3);
    if (tri.some((v) => part.pos[v][2] < 0.02)) continue;
    const [a, b, c] = tri.map((v) => uv[v]);
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
    if (abs(area) < 1e-9) continue;
    const e = 1.2 / Math.sqrt(abs(area));
    const [x0, x1, y0, y1] = [0, 1].flatMap((k) => [max(0, floor(min(a[k], b[k], c[k]) - 1)), min(size - 1, ceil(max(a[k], b[k], c[k]) + 1))]);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const [px, py] = [x + 0.5, y + 0.5];
      const w1 = ((px - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (py - a[1])) / area;
      const w2 = ((b[0] - a[0]) * (py - a[1]) - (px - a[0]) * (b[1] - a[1])) / area;
      const w0 = 1 - w1 - w2;
      const within = w0 >= 0 && w1 >= 0 && w2 >= 0;
      if (min(w0, w1, w2) < -e || (done[y * size + x] && !within)) continue;
      if (done[y * size + x]) continue;
      const p = [0, 1].map((k) => part.pos[tri[0]][k] * w0 + part.pos[tri[1]][k] * w1 + part.pos[tri[2]][k] * w2);
      const ink = read(...mm(p));
      if (within) done[y * size + x] = 1;
      if (!ink || !within) continue;
      const o = (y * size + x) * 4;
      for (let k = 0; k < 3; k++) base.data[o + k] = round(lerp(base.data[o + k], ink[k], ink[3]));
    }
  }
  return base;
}

/** The pictures of her face: `face` for her skin over `base`, `lines` for lashes, brows and whites, `eyes` for the iris and its light. */
export async function paintFace({ face, rim }, style, base, box) {
  const W = 2048;
  const half = `${SHEET.x} ${-SHEET.y} ${SHEET.w} ${SHEET.h}`;
  const sheet = (content, h = W / 2) => sharp(svg(W, h, content, half)).png().toBuffer();
  const [lines, whites] = await Promise.all([sheet(drawLines(rim, style)), sheet(drawWhites(rim, style))]);
  const { body, light } = drawIris(style);
  const eye = (content) => sharp(svg(1024, 1024, content, `${-IRIS_BOX / 2} ${-IRIS_BOX / 2} ${IRIS_BOX} ${IRIS_BOX}`)).png().toBuffer();
  const [one, two] = await Promise.all([eye(body), eye(light)]);
  const blank = (w, h) => sharp({ create: { width: w, height: h, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } });
  const S = 1024;
  const mouth = await png(sharp(drawMouth(style)).removeAlpha());
  const moods = await lay({ data: Buffer.alloc(S * S * 4, 0).map((_, i) => (i % 4 === 3 ? 255 : 0)), w: S, h: S }, face.skin, drawMoods(style), box);
  return {
    mouth,
    toon: await toonPaint({ ink: style.skin.ink, blush: style.skin.blush.colour }, rim, IRIS_BOX),
    moods: await png(sharp(await encode(moods)).removeAlpha()),
    face: await png(sharp(await encode(await lay(base, face.skin, drawSkin(style), box)))),
    lines: await png(blank(W, W).composite([{ input: lines, left: 0, top: 0 }, { input: whites, left: 0, top: W / 2 }])),
    eyes: await png(blank(W, 1024).composite([{ input: one, left: 0, top: 0 }, { input: two, left: 1024, top: 0 }])),
  };
}
