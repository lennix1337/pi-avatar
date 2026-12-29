// Builds her outfits, models/roupas/<name>.glb, from models/neve.vrm and what each scripts/roupas/<name>.mjs sews and paints.
//
//   npm i --prefix <temp dir> sharp
//   SHARP_FROM=<temp dir> node scripts/build-roupas.mjs [name ...]
//
// An outfit is a whole VRM whose face, hair and skin stay in neve.vrm: a second glTF buffer points at that file, so any
// loader reads it and nothing is stored twice. Run it again whenever neve.vrm is rebuilt: the offsets change with it.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { add, along, clamp, cross, dot, lerp, mixSkins, mul, nearest, rgb, sheet, skinFrom, smooth, sub, svg, unit } from "./pano.mjs";

const { PI, sin, cos, exp, hypot, min, max, floor, round, abs, sign } = Math;
const sharp = createRequire(path.resolve(process.env.SHARP_FROM ?? ".", "x.js"))("sharp");
const here = path.dirname(fileURLToPath(import.meta.url));
const models = path.join(here, "../models");
const BASE = "neve.vrm";

// ---------------------------------------------------------------- the body she already has
const file = fs.readFileSync(path.join(models, BASE));
const jsonLength = file.readUInt32LE(12);
const base = JSON.parse(file.toString("utf8", 20, 20 + jsonLength));
const START = 28 + jsonLength;
const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
function rows(index) {
  const a = base.accessors[index];
  const width = WIDTH[a.type];
  const [size, read] = { 5126: [4, "readFloatLE"], 5123: [2, "readUInt16LE"] }[a.componentType];
  const from = START + base.bufferViews[a.bufferView].byteOffset + (a.byteOffset ?? 0);
  return Array.from({ length: a.count }, (_, i) => Array.from({ length: width }, (_, k) => file[read](from + (i * width + k) * size)));
}
const parentOf = [];
base.nodes.forEach((node, i) => node.children?.forEach((c) => { parentOf[c] = i; }));
const world = (i) => (i === undefined ? [0, 0, 0] : add(world(parentOf[i]), base.nodes[i].translation ?? [0, 0, 0]));
const baseBones = new Map(base.nodes.flatMap((n, i) => (n.mesh === undefined ? [[n.name, world(i)]] : [])));
/** Every piece of her by the name of its material, in the order of the file. */
const pieces = {};
for (const [m, mesh] of base.meshes.entries()) {
  const joints = base.skins[base.nodes.find((n) => n.mesh === m).skin].joints.map((j) => base.nodes[j].name);
  for (const primitive of mesh.primitives) {
    const [pos, nor, uv, js, ws] = ["POSITION", "NORMAL", "TEXCOORD_0", "JOINTS_0", "WEIGHTS_0"].map((name) => rows(primitive.attributes[name]));
    pieces[base.materials[primitive.material].name] = {
      pos, nor, uv, idx: rows(primitive.indices).flat(), skin: js.map((j, v) => j.map((x, k) => [joints[x], ws[v][k]]).filter(([, w]) => w > 0)), primitive, mesh: mesh.name,
    };
  }
}
const join = (...parts) => ({ pos: parts.flatMap((p) => p.pos), nor: parts.flatMap((p) => p.nor), skin: parts.flatMap((p) => p.skin) });
const pick = (part, keep) => { const all = part.pos.map((_, v) => v).filter((v) => keep(part.pos[v])); return { pos: all.map((v) => part.pos[v]), nor: all.map((v) => part.nor[v]), skin: all.map((v) => part.skin[v]) }; };
/** The vertices of a piece, in its separate islands. */
function islands(part) {
  const root = part.pos.map((_, i) => i);
  const find = (x) => { while (root[x] !== x) { root[x] = root[root[x]]; x = root[x]; } return x; };
  for (let i = 0; i < part.idx.length; i += 3) { root[find(part.idx[i])] = find(part.idx[i + 1]); root[find(part.idx[i + 1])] = find(part.idx[i + 2]); }
  return part.pos.map((_, v) => find(v));
}
// The bodice is her chest pushed out a little: pulled back, it is her chest.
const bodice = pieces.Bodice;
const chest = { ...bodice, pos: bodice.pos.map((p, i) => sub(p, mul(bodice.nor[i], 0.0035 + 0.0025 * (1 - smooth(1.04, 1.1, p[1]))))) };
const skin = pieces.Body;
const trunk = join(chest, pick(skin, ([x, y]) => abs(x) < 0.17 && y > 0.7 && y < 1.02));
// The wall of the boot turns in at the top: only its outside follows her leg.
const shaft = (() => {
  const part = pieces.BootShaft;
  const middle = [1, -1].map((s) => { const own = part.pos.filter((p) => p[0] * s > 0); return own.reduce((m, p) => add(m, p), [0, 0, 0]).map((x) => x / own.length); });
  const out = part.pos.map((p, i) => { const m = middle[p[0] > 0 ? 0 : 1]; return dot(part.nor[i], [p[0] - m[0], 0, p[2] - m[2]]) > 0; });
  return { ...part, idx: part.idx.filter((_, i, all) => { const t = i - (i % 3); return [0, 1, 2].every((k) => out[all[t + k]]); }) };
})();
/** Her leg under the boots, `room` away from the skin. */
const calf = (room) => ({ ...shaft, pos: shaft.pos.map((p, i) => sub(p, mul(shaft.nor[i], 0.007 + 0.007 * smooth(0.24, 0.35, p[1]) + 0.012 * (1 - smooth(0.14, 0.19, p[1])) - room))) });
const legs = join(pick(skin, ([x, y]) => abs(x) < 0.2 && y < 0.98), calf(0));
const arms = pick(skin, ([x, y]) => abs(x) > 0.085 && y > 1.1);
const upper = join(chest, arms);

// ---------------------------------------------------------------- measuring her
/** theta = 0 looks to the front (+Z) and grows towards her left (+X). */
const direction = (theta) => [sin(theta), 0, cos(theta)];
const RING = 96;
const smoothRing = (values, passes) => {
  for (let k = 0; k < passes; k++) values = values.map((v, i) => (values.at(i - 1) + 2 * v + values[(i + 1) % values.length]) / 4);
  return values;
};
const ringAt = (ring, theta) => {
  const x = ((((theta / (2 * PI)) % 1) + 1) % 1) * RING;
  return lerp(ring[floor(x) % RING], ring[(floor(x) + 1) % RING], x % 1);
};
const clearance = (source, p) => min(...nearest(source, p, 3).map(([, v]) => dot(sub(p, source.pos[v]), source.nor[v])));
/** How far cloth `gap` away from the body is from a point inside it, all around. */
const measure = (source, centre, gap, far = 0.19, passes = 3) => smoothRing(Array.from({ length: RING }, (_, i) => {
  // From the inside out, or a shoulder below would count as the neck above it.
  const d = direction((i / RING) * 2 * PI);
  let r = 0.02;
  while (r < far && clearance(source, add(centre, mul(d, r))) < gap) r += 0.004;
  r -= 0.004;
  while (r < far && clearance(source, add(centre, mul(d, r))) < gap) r += 0.0008;
  return r;
}), passes);

// ---- what hangs from the waist: the same bones as the skirt she already wears
const HIPS = "J_Bip_C_Hips";
const WAIST_Y = 0.992;
const waistRing = measure(trunk, [0, WAIST_Y, 0.034], 0.007);
/** A point of cloth `d` below the waist; `flare` 1 is the skirt she already wears. */
const skirtPoint = (theta, d, extra = 0, flare = 1) => {
  const dir = direction(theta);
  const free = max(0, d - 0.019);
  const r = ringAt(waistRing, theta) + 0.05 * d + flare * (0.046 * (1 - exp(-free / 0.06)) + 0.29 * free) + extra;
  return [dir[0] * r, WAIST_Y - d, 0.034 * (1 - smooth(0.02, 0.3, d)) + dir[2] * r];
};
const CHAINS = 8;
const chainDrops = (c) => (cos(((c + 0.5) / CHAINS) * 2 * PI) < 0 ? [0.05, 0.2, 0.38, 0.58, 0.78] : [0.05, 0.2, 0.4]);
function skirtSkin(theta, d) {
  const x = ((((theta / (2 * PI)) * CHAINS - 0.5) % CHAINS) + CHAINS) % CHAINS;
  const f = smooth(0, 1, x % 1);
  const strand = (c) => {
    const drops = chainDrops(c);
    if (d < drops[0]) return [[HIPS, 1 - max(0, d) / drops[0]], [`Skirt_${c}_0`, max(0, d) / drops[0]]];
    const last = drops.length - 2;
    const k = min(last, drops.findLastIndex((x0) => d >= x0));
    const s = (d - drops[k]) / (drops[k + 1] - drops[k]);
    const next = k < last ? smooth(0.5, 1, s) * 0.5 : 0;
    const prev = k > 0 ? (1 - smooth(0, 0.5, s)) * 0.5 : 0;
    return [[`Skirt_${c}_${k}`, 1 - next - prev], ...(next ? [[`Skirt_${c}_${k + 1}`, next]] : []), ...(prev ? [[`Skirt_${c}_${k - 1}`, prev]] : [])];
  };
  return mixSkins([[strand(floor(x) % CHAINS), 1 - f], [strand((floor(x) + 1) % CHAINS), f]]);
}

// ---- around the chest
const spineZ = (y) => along([[0.84, 0.004], [0.99, 0.034], [1.13, 0.02], [1.22, -0.004], [1.3, -0.022]], y);
/** Cloth over her chest and shoulders, one ring at each height of `heights`, top to bottom. `gap(y)`: its room; `fall(theta, y, r)`: how it hangs; `swing`: how much of it goes with the skirt bones at the hem, the rest with her hips. */
function top({ heights, gap, fall = (_, __, r) => r, columns = 96, hang = 0.12, swing = 1, smoothing = 2 }) {
  const rings = heights.map((y) => (y < 0.83 ? Array(RING).fill(0) : measure(trunk, [0, y, spineZ(y)], gap(y))).map((r, i) => fall((i / RING) * 2 * PI, y, r)));
  for (let pass = 0; pass < smoothing; pass++) for (let i = 1; i < rings.length - 1; i++) rings[i] = rings[i].map((r, k) => (rings[i - 1][k] + 2 * r + rings[i + 1][k]) / 4);
  const at = (theta, y) => {
    const i = clamp(heights.findLastIndex((h) => y <= h), 0, heights.length - 2);
    const r = lerp(ringAt(rings[i], theta), ringAt(rings[i + 1], theta), clamp((heights[i] - y) / (heights[i] - heights[i + 1])));
    const d = direction(theta);
    return [d[0] * r, y, spineZ(y) + d[2] * r];
  };
  // How far down the cloth each ring is, as she wears it: the paint is measured with it.
  const long = [0];
  for (let i = 1; i < heights.length; i++) long.push(long[i - 1] + rings[i].reduce((s, r, k) => s + hypot(r - rings[i - 1][k], heights[i] - heights[i - 1]), 0) / RING);
  const v = (y) => { const i = clamp(heights.findLastIndex((h) => y <= h), 0, heights.length - 2); return lerp(long[i], long[i + 1], (heights[i] - y) / (heights[i] - heights[i + 1])) / long.at(-1); };
  const skinAt = (p, theta) => mixSkins([[skinFrom(trunk, p, 8), 1 - smooth(0.985, 0.985 - hang, p[1]) + 1e-6], [mixSkins([[skirtSkin(theta, WAIST_Y - p[1]), swing], [[[HIPS, 1]], 1 - swing + 1e-6]]), smooth(0.985, 0.985 - hang, p[1])]]);
  const part = sheet(columns, heights.length - 1, (u, _, __, r) => {
    const theta = (u + 0.5) * 2 * PI;
    const pos = at(theta, heights[r]);
    return { pos, uv: [u, 0.002 + 0.996 * v(heights[r])], skin: skinAt(pos, theta) };
  }, (p) => [p[0], 0.02, p[2] - spineZ(p[1])]);
  return { part, at, v, long: long.at(-1), skinAt };
}

// ---- arms and legs
const slices = (source, axis, others, side, count) => (out) => {
  const near = source.pos.map((p, i) => [abs(p[axis] * (axis ? 1 : side) - out), i]).filter(([, i]) => source.pos[i][0] * side > 0).sort((a, b) => a[0] - b[0]).slice(0, count);
  const middle = others.map((k) => (min(...near.map(([, i]) => source.pos[i][k])) + max(...near.map(([, i]) => source.pos[i][k]))) / 2);
  return { middle, radius: max(...near.map(([, i]) => hypot(source.pos[i][others[0]] - middle[0], source.pos[i][others[1]] - middle[1]))) };
};
/** Her arm at `out` metres from the middle of her body. Under the sleeves it is not in the file: there it is drawn between its two ends. */
const armAt = (out) => {
  const at = slices(arms, 0, [1, 2], 1, 24);
  if (out > 0.178 && out < 0.336) { const [a, b] = [at(0.17), at(0.345)]; const t = (out - 0.17) / 0.175; return { middle: a.middle.map((x, k) => lerp(x, b.middle[k], t)), radius: lerp(a.radius, b.radius, t) }; }
  return at(out);
};
const armSkin = (s, out) => { const t = smooth(0.326 - 0.05, 0.326 + 0.05, out); return [[`J_Bip_${s}_UpperArm`, 1 - t], [`J_Bip_${s}_LowerArm`, t]].filter(([, w]) => w); };
/** A sleeve: `radius(out, bare)` with `bare` the arm's own; `ripple(a, out)`: folds. */
function sleeve(s, { from, to, rows, columns = 40, radius, ripple = () => 0, sag = () => 0, loose = () => 0 }) {
  const x0 = s === "L" ? 1 : -1;
  return sheet(columns, rows, (u, v) => {
    const out = lerp(from, to, v);
    const { middle, radius: bare } = armAt(out);
    // The seam runs under the arm.
    const a = u * 2 * PI + PI;
    const r = radius(out, bare) + ripple(a, out);
    const p = [x0 * out, middle[0] + cos(a) * r - sag(out) * (0.5 - 0.5 * cos(a)), middle[1] + sin(a) * r];
    const near = 1 - smooth(0.125, 0.2, out);
    const free = loose(out) * (0.5 - 0.5 * cos(a));
    const own = near ? mixSkins([[skinFrom(upper, p, 10), near], [armSkin(s, out), 1 - near + 1e-6]]) : armSkin(s, out);
    return { pos: p, uv: [x0 > 0 ? u : 1 - u, 0.003 + 0.994 * v], skin: free ? mixSkins([[own, 1 - free], [[[`Sleeve_${s}_0`, 1]], free]]) : own };
  }, (p) => { const { middle } = armAt(abs(p[0])); return [0, p[1] - middle[0], p[2] - middle[1]]; });
}
const legAt = (y) => slices(legs, 1, [0, 2], 1, 26)(min(y, 0.72));
const legSkin = (s, y) => {
  const [hip, knee, foot] = [smooth(0.78, 0.92, y), smooth(0.501 + 0.065, 0.501 - 0.065, y), smooth(0.125, 0.08, y)];
  return mixSkins([[[[HIPS, 1]], hip], [[[`J_Bip_${s}_UpperLeg`, 1]], (1 - hip) * (1 - knee)], [[[`J_Bip_${s}_LowerLeg`, 1]], knee * (1 - foot)], [[[`J_Bip_${s}_Foot`, 1]], knee * foot]].filter(([, w]) => w > 0));
};
/** One leg of a pair of trousers, from the waist to `to`; both meet in the middle plane. `radius(y, bare)`, `gap`: room over the hips. */
function trouser(s, { from, to, rows, columns = 40, radius, gap = 0.01, ripple = () => 0 }) {
  const x0 = s === "L" ? 1 : -1;
  const ankle = [0.066, -0.027];
  const centre = (y) => { const { middle: leg } = legAt(max(y, 0.4)); const middle = leg.map((x, k) => lerp(ankle[k], x, smooth(0.08, 0.4, y))); return [lerp(middle[0], 0.062, smooth(0.6, 0.74, y)), y, lerp(middle[1], 0.004, smooth(0.66, 0.8, y))]; };
  const levels = Array.from({ length: rows + 1 }, (_, i) => lerp(from, to, i / rows));
  const rings = levels.map((y) => {
    const bare = y < 0.4 ? 0 : legAt(y).radius;
    if (y < 0.72) return Array(RING).fill(radius(y, bare));
    return measure(trunk, centre(y), gap, 0.16).map((r) => max(r, radius(y, bare) * (1 - smooth(0.76, 0.84, y))));
  });
  for (let pass = 0; pass < 4; pass++) for (let i = 1; i < rings.length - 1; i++) rings[i] = rings[i].map((r, k) => (rings[i - 1][k] + 2 * r + rings[i + 1][k]) / 4);
  return sheet(columns, rows, (u, _, __, i) => {
    const y = levels[i];
    // The seam runs inside the leg.
    const theta = u * 2 * PI - PI / 2;
    const d = direction(theta);
    const r = ringAt(rings[i], theta) + ripple(theta, y);
    const c = centre(y);
    const p = [max(0.0012 - 0.004 * smooth(0.7, 0.8, y), c[0] + d[0] * r), y, c[2] + d[2] * r];
    return { pos: [x0 * p[0], p[1], p[2]], uv: [x0 > 0 ? u : 1 - u, 0.003 + (0.994 * i) / rows], skin: legSkin(s, y) };
  }, (p) => [p[0] - x0 * 0.07, 0, p[2]]);
}

// ---- hair
const hairPoints = [...pieces.HairFront.pos, ...pieces.HairLilac.pos, ...pieces.HairBack.pos];
/** How far the hair reaches from a point along a direction. */
const reachOf = (from, normal, width = 0.02) => hairPoints.reduce((far, p) => {
  const q = sub(p, from);
  const out = dot(q, normal);
  return out > far && hypot(...sub(q, mul(normal, out))) < width ? out : far;
}, 0);

const HEAD = "J_Bip_C_Head";
const AROUND = 48;
/** What sits on her hair: rings at each of `lifts`, radians above the band; `room(up)` over the hair. Ring and column give a point, angle 0 is the front. */
function crown(axis, lifts, room) {
  const centre = add(baseBones.get(HEAD), [0, 0.108, -0.012]);
  const front = unit(cross([1, 0, 0], axis));
  const left = cross(axis, front);
  const way = (a, up) => add(add(mul(front, cos(a) * cos(up)), mul(left, sin(a) * cos(up))), mul(axis, sin(up)));
  const rings = lifts.map((up) => {
    let r = Array.from({ length: AROUND }, (_, i) => max(0.09, reachOf(centre, way((i / AROUND) * 2 * PI, up), 0.022)));
    for (let k = 0; k < 5; k++) r = r.map((x, i) => max(x, (r.at(i - 1) + 2 * x + r[(i + 1) % AROUND]) / 4));
    for (let k = 0; k < 3; k++) r = r.map((x, i) => (r.at(i - 1) + 2 * x + r[(i + 1) % AROUND]) / 4);
    return r.map((x) => x + room(up));
  });
  return { AROUND, centre, axis, front, left, way, rings, at: (r, c, extra = 0) => add(centre, mul(way((c / AROUND) * 2 * PI, lifts[r]), rings[r][((c % AROUND) + AROUND) % AROUND] + extra)) };
}

/** The skin of her chest and shoulders, where a neckline shows more of it than the dress of neve.vrm does. */
const neckline = (keep) => {
  const [u0, v0, u1, v1] = [0.115, 0.5, 0.385, 0.82];
  return { ...chest, uv: chest.uv.map(([u, v]) => [lerp(u0, u1, u) * 2, lerp(v0, v1, v) * 2 - 1]), idx: chest.idx.filter((_, i, all) => { const t = i - (i % 3); return [0, 1, 2].every((k) => keep(chest.pos[all[t + k]])); }), material: "Body" };
};

/** The ribbons and flowers she already has, by where they are. */
const RIBBONS = (() => {
  const own = pieces.RibbonAndFlower;
  const group = islands(own);
  const middle = new Map();
  own.pos.forEach((p, v) => { const m = middle.get(group[v]) ?? [0, 0, 0, 0]; middle.set(group[v], [m[0] + p[0], m[1] + p[1], m[2] + p[2], m[3] + 1]); });
  const name = ([x, y, z, n]) => { const [cx, cy, cz] = [x / n, y / n, z / n]; return cy < 1.05 && cy > 0.8 && cz > -0.13 ? "belt" : cy < 1.3 && cz > 0 ? "chest" : cy < 1.2 && cz < -0.13 ? "plait" : cz < -0.1 ? "back" : "flower"; };
  return own.pos.map((_, v) => name(middle.get(group[v])));
})();

/** A picture of neve.vrm, by its name. */
const picture = (name) => { const v = base.bufferViews[base.images.find((i) => i.name === name).bufferView]; return file.subarray(START + v.byteOffset, START + v.byteOffset + v.byteLength); };

const linear = (hex) => rgb(hex).map((c) => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
const kit = { sharp, base, pieces, bones: baseBones, chest, trunk, upper, direction, ringAt, measure, waistRing, WAIST_Y, HIPS, skirtPoint, skirtSkin, top, sleeve, trouser, armAt, legAt, armSkin, legSkin, reachOf, crown, HEAD, spineZ, clearance, ribbons: RIBBONS, neckline, calf, skinNear: (p) => skinFrom(trunk, p), picture };

/** The holes of a picture take the mean colour around them: from afar the edges mix with them, and black would darken fur and lace. */
async function unseen(drawn) {
  const { data, info } = await sharp(drawn).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const CELLS = 8; // of the picture's own neighbourhood: it can hold a pink ear next to white fur
  const cell = (i) => floor(((i / 4) % info.width) * CELLS / info.width) + CELLS * floor(floor(i / 4 / info.width) * CELLS / info.height);
  const sums = Array.from({ length: CELLS * CELLS + 1 }, () => [0, 0, 0, 0]);
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 250) for (const sum of [sums[cell(i)], sums.at(-1)]) { for (let k = 0; k < 3; k++) sum[k] += data[i + k]; sum[3]++; }
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] === 0) { const sum = sums[cell(i)][3] ? sums[cell(i)] : sums.at(-1); for (let k = 0; k < 3; k++) data[i + k] = round(sum[k] / sum[3]); }
  return sharp(data, { raw: info });
}

// ---------------------------------------------------------------- writing
async function build(name) {
  const outfit = await (await import(`./roupas/${name}.mjs`)).default(kit);
  const paint = {};
  for (const [key, picture] of Object.entries(outfit.paint)) {
    const drawn = await (await picture).png().toBuffer();
    // What has no holes goes as JPEG: the grain of wool and glitter would make a PNG ten times larger.
    const solid = (await sharp(drawn).stats()).isOpaque;
    paint[key] = { type: solid ? "image/jpeg" : "image/png", bytes: await (solid ? sharp(drawn).jpeg({ quality: 90, chromaSubsampling: "4:4:4", mozjpeg: true }) : (await unseen(drawn)).png({ compressionLevel: 9, adaptiveFiltering: true })).toBuffer() };
  }

  const views = [];
  const chunks = [];
  let own = 0;
  const addView = (bytes, target) => {
    const padded = Buffer.alloc(Math.ceil(bytes.byteLength / 4) * 4);
    Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).copy(padded);
    views.push({ buffer: 0, byteOffset: own, byteLength: bytes.byteLength, ...(target && { target }) });
    chunks.push(padded);
    own += padded.length;
    return views.length - 1;
  };
  // What stays as it is in neve.vrm is pointed at, not copied.
  const once = (copy) => { const done = new Map(); return (i) => { if (!done.has(i)) done.set(i, copy(i)); return done.get(i); }; };
  const oldView = once((i) => { const v = base.bufferViews[i]; return views.push({ ...v, buffer: 1, byteOffset: START + v.byteOffset }) - 1; });
  const accessors = [];
  const oldAccessor = once((i) => {
    const a = structuredClone(base.accessors[i]);
    if (a.bufferView !== undefined) a.bufferView = oldView(a.bufferView);
    if (a.sparse) for (const part of [a.sparse.indices, a.sparse.values]) part.bufferView = oldView(part.bufferView);
    return accessors.push(a) - 1;
  });
  const images = [];
  const oldImage = once((i) => { const { bufferView, ...rest } = base.images[i]; return images.push({ ...rest, bufferView: oldView(bufferView) }) - 1; });
  const newImage = once((key) => images.push({ name: key, mimeType: paint[key].type, bufferView: addView(paint[key].bytes) }) - 1);
  const materials = [];
  const swapTextures = (node, change) => { for (const [k, v] of Object.entries(node ?? {})) if (/texture$/i.test(k) && v?.index !== undefined) v.index = change(v.index); else if (typeof v === "object") swapTextures(v, change); return node; };
  const oldMaterial = once((i) => materials.push(swapTextures(structuredClone(base.materials[i]), oldImage)) - 1);
  const newMaterial = once((key) => {
    if (!outfit.materials[key]) return oldMaterial(base.materials.findIndex((m) => m.name === key));
    const { map, alpha = "MASK", tint = "#ffffff", shade = "#cfc6e8", twoSided = true, outline = 0.0007, outlineColour = "#1d1645", shift = 0.05, toony = 0.7 } = outfit.materials[key];
    const texture = { index: newImage(map) };
    return materials.push({
      name: key, alphaMode: alpha, ...(alpha === "MASK" && { alphaCutoff: 0.5 }), doubleSided: twoSided,
      pbrMetallicRoughness: { baseColorFactor: [...linear(tint), 1], baseColorTexture: texture, metallicFactor: 0, roughnessFactor: 0.9 },
      emissiveFactor: [0, 0, 0],
      extensions: {
        KHR_materials_unlit: {},
        VRMC_materials_mtoon: {
          specVersion: "1.0", transparentWithZWrite: false, renderQueueOffsetNumber: 0, shadeColorFactor: linear(shade), shadeMultiplyTexture: { ...texture },
          shadingShiftFactor: shift, shadingToonyFactor: toony, giEqualizationFactor: 0.9, outlineWidthMode: outline ? "worldCoordinates" : "none",
          ...(outline && { outlineWidthFactor: outline, outlineColorFactor: linear(outlineColour), outlineLightingMixFactor: 1 }),
        },
      },
    }) - 1;
  });

  // New bones come after hers, so that every number of hers stays.
  const nodes = structuredClone(base.nodes);
  const bones = new Map(baseBones);
  for (const { name: bone, parent, at } of outfit.bones ?? []) {
    (nodes.find((n) => n.name === parent).children ??= []).push(nodes.length);
    nodes.push({ name: bone, translation: sub(at, bones.get(parent)) });
    bones.set(bone, at);
  }
  const nodeOf = (bone) => { const i = nodes.findIndex((n) => n.name === bone); if (i < 0) throw new Error(`no bone ${bone}`); return i; };
  const bounds = (list) => ({ min: [0, 1, 2].map((k) => list.reduce((m, r) => min(m, Math.fround(r[k])), Infinity)), max: [0, 1, 2].map((k) => list.reduce((m, r) => max(m, Math.fround(r[k])), -Infinity)) });
  const floats = (list, type, limits) => accessors.push({ bufferView: addView(Float32Array.from(list.flat()), 34962), componentType: 5126, count: list.length, type, ...(limits && bounds(list)) }) - 1;
  const shorts = (flat, count, type, target) => accessors.push({ bufferView: addView(Uint16Array.from(flat), target), componentType: 5123, count, type }) - 1;

  const meshes = [];
  const skins = [];
  for (const [m, mesh] of base.meshes.entries()) {
    const joints = base.skins[base.nodes.find((n) => n.mesh === m).skin].joints.map((j) => base.nodes[j].name);
    const primitives = [];
    for (const primitive of mesh.primitives) {
      const was = base.materials[primitive.material].name;
      // `wear` of an old piece: true, false, or which of its vertices she still shows and in which material.
      const how = mesh.name === "Face" ? true : outfit.wear[was] ?? (mesh.name === "Hair");
      if (!how) continue;
      const copied = () => structuredClone({ ...primitive, indices: oldAccessor(primitive.indices), attributes: Object.fromEntries(Object.entries(primitive.attributes).map(([k, i]) => [k, oldAccessor(i)])), ...(primitive.targets && { targets: primitive.targets.map((t) => Object.fromEntries(Object.entries(t).map(([k, i]) => [k, oldAccessor(i)]))) }) });
      for (const { keep, as } of how === true ? [{}] : [how].flat()) {
        const made = copied();
        if (keep) {
          const part = pieces[was];
          const idx = part.idx.filter((_, i, all) => { const t = i - (i % 3); return [0, 1, 2].some((k) => keep(part.pos[all[t + k]], all[t + k], part)); });
          if (!idx.length) continue;
          made.indices = shorts(idx, idx.length, "SCALAR", 34963);
        }
        // Locks that would run through thicker cloth lie on it, all of them moved by the same smooth amount.
        if (mesh.name === "Hair" && outfit.under && /Front|Lilac/.test(was)) {
          const pos = pieces[was].pos.map((p) => {
            if (p[1] > 1.275 || p[1] < 0.99 || p[2] < spineZ(p[1])) return p;
            const [x, z] = [p[0], p[2] - spineZ(p[1])];
            const [r, wall] = [hypot(x, z), outfit.under(Math.atan2(x, z), p[1]) + 0.007];
            const to = lerp(r, r < wall ? wall + 0.25 * (r - wall) : r, smooth(1.275, 1.25, p[1]));
            return [(x * to) / r, p[1], spineZ(p[1]) + (z * to) / r];
          });
          made.attributes.POSITION = floats(pos, "VEC3", true);
        }
        made.material = as ? newMaterial(as) : oldMaterial(primitive.material);
        primitives.push(made);
      }
    }
    if (mesh.name === (outfit.on ?? "Body")) {
      const groups = new Map();
      for (const part of outfit.parts) {
        const g = groups.get(part.material) ?? { pos: [], nor: [], uv: [], skin: [], idx: [] };
        groups.set(part.material, g);
        const from = g.pos.length;
        for (const k of ["pos", "nor", "uv", "skin"]) for (const x of part[k]) g[k].push(x);
        for (const v of part.idx) g.idx.push(v + from);
      }
      for (const [key, g] of groups) {
        if (g.pos.length > 65535) throw new Error(`${name}: ${key} has too many vertices`);
        for (const [joint] of g.skin.flat()) if (!joints.includes(joint)) joints.push(joint);
        primitives.push({
          mode: 4, material: newMaterial(key), indices: shorts(g.idx, g.idx.length, "SCALAR", 34963),
          attributes: {
            POSITION: floats(g.pos, "VEC3", true), NORMAL: floats(g.nor.map(unit), "VEC3"), TEXCOORD_0: floats(g.uv, "VEC2"),
            JOINTS_0: shorts(g.skin.flatMap((s) => [0, 1, 2, 3].map((k) => (s[k] ? joints.indexOf(s[k][0]) : 0))), g.pos.length, "VEC4", 34962),
            WEIGHTS_0: floats(g.skin.map((s) => { const sum = s.reduce((t, [, w]) => t + w, 0); return [0, 1, 2, 3].map((k) => (s[k]?.[1] ?? 0) / sum); }), "VEC4"),
          },
        });
        console.log(`  ${key}: ${g.pos.length} vertices`);
      }
    }
    meshes.push({ ...structuredClone(mesh), primitives });
    skins.push({ joints: joints.map(nodeOf), skeleton: nodeOf("Root"), inverseBindMatrices: accessors.push({ bufferView: addView(Float32Array.from(joints.flatMap((j) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ...mul(bones.get(j), -1).map((x) => x + 0), 1]))), componentType: 5126, count: joints.length, type: "MAT4" }) - 1 });
  }
  // Only what still hangs swings: a skirt that nobody wears would be work for nothing.
  const worn = new Set(outfit.parts.flatMap((p) => p.skin.flat().map(([joint]) => joint)));
  const physics = structuredClone(base.extensions.VRMC_springBone);
  physics.springs = physics.springs.filter((s) => !/^(Skirt|Sleeve)/.test(s.name) || s.joints.some((j) => worn.has(base.nodes[j.node].name)));
  for (const s of outfit.springs ?? []) physics.springs.push({ name: s.name, joints: s.joints.map((j) => ({ ...j, node: nodeOf(j.node) })), ...(s.colliderGroups && { colliderGroups: s.colliderGroups }), center: nodeOf("Root") });

  const json = Buffer.from(JSON.stringify({
    asset: { version: "2.0", generator: "pi-avatar build-roupas" },
    extensionsUsed: base.extensionsUsed, scene: 0, scenes: base.scenes, nodes, meshes, skins, materials, images,
    textures: images.map((_, i) => ({ sampler: 0, source: i })), samplers: base.samplers, accessors, bufferViews: views,
    buffers: [{ byteLength: own }, { uri: `../${BASE}`, byteLength: file.length }],
    extensions: { VRMC_vrm: base.extensions.VRMC_vrm, VRMC_springBone: physics },
  }));
  const text = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, " ")]);
  const word = (...n) => { const b = Buffer.alloc(n.length * 4); n.forEach((x, i) => b.writeUInt32LE(x, i * 4)); return b; };
  const out = path.join(models, "roupas", `${name}.glb`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, Buffer.concat([word(0x46546c67, 2, 28 + text.length + own, text.length, 0x4e4f534a), text, word(own, 0x004e4942), ...chunks]));
  console.log(`${name}: ${(fs.statSync(out).size / 1e6).toFixed(2)} MB, pictures ${(Object.values(paint).reduce((s, p) => s + p.bytes.length, 0) / 1e6).toFixed(2)} MB, ${physics.springs.length} springs`);
}
const all = Object.keys(JSON.parse(fs.readFileSync(path.join(models, "roupas/index.json"), "utf8"))).filter((n) => fs.existsSync(path.join(here, "roupas", `${n}.mjs`)));
for (const name of process.argv.length > 2 ? process.argv.slice(2) : all) await build(name);
