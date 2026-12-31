// Her face, drawn from the front as an illustration and carried onto the mesh of the VRoid sample. A character gives a style: the
// shape of the eyes and the jaw, and the colours. Lengths are millimetres; heights count from 1.3 m.
import { add, clamp, curve, lerp, mul, rgb, smooth, sub, svg, unit } from "./pano.mjs";
import { smoothFace } from "./lisura.mjs";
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

/** How wide half her face is at a height of the sample, in mm: the outermost skin in front of her ears. */
function edgeOf(skin) {
  const widest = Array.from({ length: 16 }, (_, k) => max(10, ...skin.pos.filter((p) => p[2] > 0.0 && abs(mm(p)[1] - (k * 4 - 16)) < 3.5).map((p) => abs(p[0] * 1000))));
  return (y) => { const at = clamp((y + 16) / 4, 0, 14.999), k = floor(at); return lerp(widest[k], widest[k + 1], at - k); };
}
/**
 * What the sample leaves out of its shapes: next to nothing moves in its sad eye, and an open mouth stays as narrow as a calm one.
 * Gives how far a point of her calm face goes, in mm; `brow`: how far along her brow it is, from the nose, or nothing.
 */
function acting(name, [x, y], brow, edge) {
  const [side, out] = [sign(x) || 1, abs(x) - EYE[0]];
  if (brow !== undefined) return [0, { BRW_Sorrow: lerp(5.0, -2.2, brow), BRW_Angry: lerp(-2.6, 2.6, brow) }[name] ?? 0];
  const eye = 1 - smooth(1.0, 1.7, hypot(out / 24, (y - EYE[1]) / 16));
  const lid = smooth(-10, 4, y - EYE[1]);
  if (name === "EYE_Sorrow") return [0, eye * (-0.24 * out * lerp(0.35, 1, lid) + 3.2 * lid)];
  if (name === "EYE_Angry") return [0, 0.11 * out * eye * lid];
  // Her cheek takes it in little by little, down to nothing at the edge of her face: over a shorter way the skin would fold over itself, and the fold
  // shows as cracks beside her mouth; past the edge it would square her jaw.
  const wide = { MTH_Joy: 0.75, MTH_Surprised: 0.40, MTH_A: 0.36, MTH_E: 0.28, MTH_I: 0.22, MTH_O: 0.22 }[name];
  return wide ? [x * 1.6 * wide * (1 - smooth(7, 27, abs(y - 19))) * max(0, 1 - abs(x) / edge(y)) ** 2, 0] : [side * 0, 0];
}

const OPENS = { MTH_Joy: 0.8, MTH_Surprised: 0.7, MTH_A: 0.45, MTH_O: 0.4, MTH_E: 0.3 };

/** The parts of her face in the shape of her style. `blend`: the expressions of the sample that are her calm face. */
export function shapeFace(B, style, extra = () => {}) {
  const iris = partOf(B, /EyeIris/);
  const copy = (p) => ({ ...p, pos: [...p.pos], nor: [...p.nor], uv: [...p.uv], skin: [...p.skin], idx: [...p.idx], targets: p.targets.map((t) => ({ pos: [...t.pos], nor: [...t.nor] })) });
  const face = { parts: copy(partOf(B, /FaceMouth/)), iris: copy(iris), shine: copy(iris), skin: copy(partOf(B, /Face_00_SKIN/)) };
  pieces(partOf(B, /EyeHighlight/)).filter((p) => p.u[0] > 0.5).forEach((p, i) => { face[`lid${i}`] = copy(p); });
  const names = face.skin.targetNames;
  const calm = style.blend.map(([name, w]) => [names.indexOf(name), w]);
  const moved = reshape(style);
  const edge = edgeOf(face.skin);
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
      t.pos = t.pos.map((d, i) => {
        const [x, y] = to === grown ? [0, 0] : acting(shape, mm(rest[i]), along[i], edge);
        // An open mouth of the sample is a slit: hers drops further, and her chin with it only a little.
        const [far, high] = [abs(mm(rest[i])[0]), mm(rest[i])[1]];
        const falls = d[1] < 0 ? smooth(-16, 13, high) * (1 - smooth(22, 40, far)) : 0;
        const drop = (OPENS[shape] ?? 0) * falls * (1 - 0.45 * smooth(3, 13, far)) * d[1];
        const round = OPENS[shape] ? -0.2 * falls * smooth(0, 0.006, -d[1]) * rest[i][0] : 0;
        return hypot(...d, x, y) > 1e-7 ? sub(to(add(rest[i], add(d, [x / 1000 + round, y / 1000 + drop, 0]))), p.pos[i]) : d;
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
  face.mouth = mouthOf(skin, style.mouthLine.strokes);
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
  return { face, targetNames: names, rim: { ...rim, spine } };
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

/** Her mouth: a sheet hung from her upper lip to her lower one, that opens as they do. `strokes`: the line of her calm lips, from end to end. */
function mouthOf(skin, strokes) {
  const { loop, key } = rimOf(skin, (points) => points.filter(([, [x, y, z]]) => abs(x) < 0.03 && y > 1.295 && y < 1.335 && z > 0.03).sort((a, b) => a[1][0] - b[1][0])[0][0]);
  const vertex = new Map(skin.pos.map((_, v) => [key(v), v]));
  const rim = loop.map((k) => vertex.get(k));
  const end = rim.reduce((best, v, i) => (skin.pos[v][0] > skin.pos[rim[best]][0] ? i : best), 0);
  const ways = [rim.slice(0, end + 1), [rim[0], ...rim.slice(end).reverse()]];
  // Which of the two is the upper lip shows when she opens her mouth.
  const open = skin.targets[skin.targetNames.indexOf("Fcl_MTH_A")];
  const falls = (way) => way.reduce((s, v) => s + skin.pos[v][1] + open.pos[v][1], 0) / way.length;
  const [upper, lower] = falls(ways[0]) > falls(ways[1]) ? ways : [ways[1], ways[0]];
  // Shut lips stay shut, whatever way they bend: the sample leaves a slot between them.
  const twins = new Map();
  skin.pos.forEach((_, v) => { const k = key(v); twins.set(k, [...(twins.get(k) ?? []), v]); });
  for (const name of ["Neutral", "Close", "Up", "Down", "Angry", "Small", "Large", "Fun"]) {
    const { pos } = skin.targets[skin.targetNames.indexOf(`Fcl_MTH_${name}`)];
    const high = (way, x) => { const i = clamp(way.findIndex((v) => skin.pos[v][0] >= x), 1, way.length - 1); const [a, b] = [way[i - 1], way[i]]; const t = clamp((x - skin.pos[a][0]) / (skin.pos[b][0] - skin.pos[a][0] || 1)); return lerp(skin.pos[a][1] + pos[a][1], skin.pos[b][1] + pos[b][1], t); };
    const shut = [[upper, lower], [lower, upper]].flatMap(([way, other]) => way.map((v) => [v, (high(other, skin.pos[v][0]) + skin.pos[v][1] + pos[v][1]) / 2 - skin.pos[v][1]]));
    for (const [v, y] of shut) for (const twin of twins.get(key(v))) pos[twin] = [pos[twin][0], y, pos[twin][2]];
  }
  const [COLUMNS, ROWS] = [24, 8];
  const from = (way, u) => { const x = u * (way.length - 1); const i = min(floor(x), way.length - 2); return [[way[i], 1 - (x - i)], [way[i + 1], x - i]]; };
  const at = [];
  for (let r = 0; r <= ROWS; r++) for (let c = 0; c <= COLUMNS; c++) at.push([...from(upper, c / COLUMNS).map(([v, w]) => [v, w * (1 - r / ROWS)]), ...from(lower, c / COLUMNS).map(([v, w]) => [v, w * (r / ROWS)])]);
  // A thread of ink along her upper lip: what is painted on her skin there folds away when she shuts her mouth hard.
  const sheet = at.length;
  for (let c = 0; c <= COLUMNS; c++) for (let k = 0; k < 2; k++) at.push(from(upper, c / COLUMNS));
  // It goes on past both corners, as the ends of a calm smile. An open mouth has none: they draw back into it as it opens, or she would have whiskers.
  const ENDS = 4, ends = [];
  for (const [side, stroke] of [[0, [...strokes[0]].reverse()], [1, strokes[1]]]) for (let c = 1; c <= ENDS; c++) {
    const corner = skin.pos[upper[side ? upper.length - 1 : 0]], last = [stroke.at(-1)[0] * 1.14 / 1000, 1.3 + (stroke.at(-1)[1] + 1.1) / 1000], bend = 0.0008 * sin(PI * c / ENDS);
    const [x, y] = [lerp(corner[0], last[0], c / ENDS), lerp(corner[1], last[1], c / ENDS) - bend];
    // On her skin there, and with it.
    const near = skin.pos.map((p, v) => [hypot(p[0] - x, p[1] - y), v]).filter(([d, v]) => d < 0.012 && skin.pos[v][2] > 0.03).sort((a, b) => a[0] - b[0]).slice(0, 4), all = near.reduce((t, [d]) => t + 1 / (d + 1e-4), 0);
    const four = near.map(([d, v]) => [v, 1 / (d + 1e-4) / all]);
    for (let k = 0; k < 2; k++) { at.push(four); ends.push({ x, y, back: [corner[0] - x, corner[1] - y, 0], thick: (1 - c / ENDS) ** 0.55 }); }
  }
  const tail = sheet + 2 * (COLUMNS + 1);
  const thread = (i) => ((i - sheet) % 2 ? -1 : 1) * 0.00046 * (i < tail ? 1 : ends[i - tail].thick);
  const mixed = (list) => at.map((four) => four.reduce((s, [v, w]) => add(s, mul(list[v], w)), [0, 0, 0]));
  const idx = [];
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLUMNS; c++) { const i = r * (COLUMNS + 1) + c; idx.push(i, i + COLUMNS + 1, i + 1, i + 1, i + COLUMNS + 1, i + COLUMNS + 2); }
  for (let c = 0; c < COLUMNS; c++) { const i = sheet + c * 2; idx.push(i, i + 1, i + 2, i + 2, i + 1, i + 3); }
  for (let side = 0; side < 2; side++) for (let c = 0; c < ENDS; c++) { const j = tail + (side * ENDS + c) * 2, i = c ? j - 2 : sheet + side * COLUMNS * 2; idx.push(...(side ? [i, i + 1, j, j, i + 1, j + 1] : [j, j + 1, i, i, j + 1, i + 1])); }
  const placed = mixed(skin.pos).map((p, i) => (i < tail ? p : [ends[i - tail].x, ends[i - tail].y, p[2]]));
  const drawn = (t, k) => { const opens = OPENS[skin.targetNames[k].replace("Fcl_", "")] ? 0.95 : 0; return mixed(t.pos).map((d, i) => (i < tail || !opens ? d : add(skin.targets[k].pos[upper[i - tail < 2 * ENDS ? 0 : upper.length - 1]], mul(ends[i - tail].back, opens)))); };
  return {
    ...skin, idx, pos: placed.map((p, i) => add(p, [0, i < sheet ? 0 : thread(i), i < sheet ? 0.0004 : 0.0024])), nor: at.map(() => [0, 0, 1]), skin: at.map((four) => skin.skin[four[0][0]]),
    uv: at.map((_, i) => (i < sheet ? [(i % (COLUMNS + 1)) / COLUMNS, floor(i / (COLUMNS + 1)) / ROWS] : [0.5, 0.012])), targets: skin.targets.map((t, k) => ({ pos: drawn(t, k), nor: at.map(() => [0, 0, 0]) })),
  };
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
      ${lens(0.56, 0.34, 0.80)} fill="url(#ig)"/>
      ${lens(iris.pupil + 0.24, 0.56, 0.02)} fill="${c.light}" fill-opacity=".85"/>${lens(iris.pupil + 0.13, 0.52, 0)} fill="${c.dark}"/>
      ${lens(iris.pupil, 0.42, -0.02)} fill="${c.rim}"/>${lens(iris.pupil * 0.38, 0.27, 0)} fill="${c.heart ?? c.glow}"/>
      <path d="${rim(1)}" fill="none" stroke="${c.rim}" stroke-width="${iris.line}" stroke-linecap="round"/></g>`;
  return { body, light: iris.light(rx * 0.86, ry * 0.92) };
}

/** What is on her skin: the fold of the lid, a point for the nose, the mouth, and soft colour with a grain of light on the cheeks. */
function drawSkin(_, { skin, mouthLine: m }) {
  const { blush } = skin;
  const [bx, by] = blush.at;
  return `<defs>${radialGradient("bl", [[0, blush.colour, blush.much], [0.40, blush.colour, blush.much * 0.72], [1, blush.colour, 0]])}</defs>
    ${mirrored(`<ellipse cx="${bx}" cy="${-by}" rx="${blush.size[0]}" ry="${blush.size[1]}" fill="url(#bl)"/><ellipse cx="${blush.spark[0]}" cy="${-blush.spark[1]}" rx="1.7" ry="1.55" fill="#fff" fill-opacity=".92"/>`)}
    <circle cx="0" cy="${-(skin.nose + 5.6)}" r="6.4" fill="url(#bl)"/><ellipse cx="0" cy="${-(skin.nose + 5.8)}" rx="0.95" ry="1.35" fill="#fff" fill-opacity=".92"/>
    ${ink([[-0.35, skin.nose + 0.7], [0.35, skin.nose - 1.0]], (t) => 1.15 * sin(PI * (0.15 + 0.75 * t)), skin.ink)}
    ${m.lip ? `<path d="${m.lip.shape}" fill="${m.lip.colour}"/><ellipse cx="0" cy="${-m.lip.spark}" rx="2" ry=".7" fill="#fff" fill-opacity=".65"/>` : ""}${skin.more ?? ""}`;
}

/** The inside of her mouth, from lip to lip: a dark hollow, a row of teeth above, her tongue below, and the line around it. */
const drawMouth = ({ fangs }) => svg(512, 256, `<rect width="512" height="256" fill="#6d2230"/><ellipse cx="256" cy="262" rx="176" ry="128" fill="#ee8e90"/><ellipse cx="256" cy="286" rx="120" ry="112" fill="#f6a6a4"/>
    <path d="M60 0H452Q410 50 256 54Q102 50 60 0Z" fill="#fffdfb"/>${fangs.map((x) => `<path d="M${x - 24} 30L${x} 104L${x + 24} 30Z" fill="#fffdfb"/>`).join("")}
    <path d="M0 0H512V256H0Z" fill="none" stroke="#3a1a20" stroke-width="22"/><path d="M0 0H512V13H0Z" fill="#3a1a20"/>`);

/** Where her face changes with what she feels: red for a blush over cheeks and nose, green for the shade that falls from her brow, blue for strokes. */
function drawMoods({ skin }) {
  const [bx, by] = skin.blush.at;
  const strokes = [-7.5, -4, -0.5, 3].map((d) => ink([[bx + d + 1.3, by + 3.6], [bx + d - 1.3, by - 3.2]], taper(0.95, 0.25, 0.55), "#0000ff")).join("");
  return `<defs>${radialGradient("mb", [[0, "#f00", 1], [0.5, "#f00", 0.7], [1, "#f00", 0]])}${linearGradient("mg", [[0, "#0f0", 1], [0.42, "#0f0", 1], [1, "#0f0", 0]])}</defs>
    <g style="mix-blend-mode:screen"><rect x="-80" y="-124" width="160" height="72" fill="url(#mg)"/></g>
    <g style="mix-blend-mode:screen">${mirrored(`<ellipse cx="${bx - 6}" cy="${-by}" rx="30" ry="14" fill="url(#mb)"/>`)}<ellipse cx="0" cy="${-by - 1}" rx="24" ry="5" fill="url(#mb)" fill-opacity=".5"/></g>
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
    moods: await png(sharp(await encode(moods)).removeAlpha()),
    face: await png(sharp(await encode(await lay(base, face.skin, drawSkin(rim, style), box)))),
    lines: await png(blank(W, W).composite([{ input: lines, left: 0, top: 0 }, { input: whites, left: 0, top: W / 2 }])),
    eyes: await png(blank(W, 1024).composite([{ input: one, left: 0, top: 0 }, { input: two, left: 1024, top: 0 }])),
  };
}
