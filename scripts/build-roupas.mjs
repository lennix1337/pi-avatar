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
import { add, along, cross, dot, lerp, mixSkins, mul, rgb, sheet, skinFrom, smooth, sub, unit } from "./pano.mjs";
import { LOWERED, jointed, sampled, sampledBone, proportioned, proportionedBone } from "./juntas.mjs";
import { RING, HIPS, WAIST_Y, armSkin, axisZ, clearance, direction, legSkin, measure, measuring, ringAt, skirtSkin, spineZ } from "./medidas.mjs";

const { PI, sin, cos, exp, hypot, min, max, floor, round, abs } = Math;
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
const baseBones = new Map(base.nodes.flatMap((n, i) => (n.mesh === undefined ? [[n.name, sampledBone(n.name, world(i))]] : [])));
/** Every piece of her by the name of its material, in the order of the file; and her chest under the clothes, which no node shows. */
const pieces = {};
for (const [m, mesh] of base.meshes.entries()) {
  const joints = mesh.extras?.joints ?? base.skins[base.nodes.find((n) => n.mesh === m).skin].joints.map((j) => base.nodes[j].name);
  for (const primitive of mesh.primitives) {
    const [pos, nor, uv, js, ws] = ["POSITION", "NORMAL", "TEXCOORD_0", "JOINTS_0", "WEIGHTS_0"].map((name) => rows(primitive.attributes[name]));
    const skin = js.map((j, v) => j.map((x, k) => [joints[x], ws[v][k]]).filter(([, w]) => w > 0));
    pieces[mesh.name === "Chest" ? "Chest" : base.materials[primitive.material].name] = { pos: pos.map((p, v) => sampled(skin[v], p)), nor, uv, idx: rows(primitive.indices).flat(), skin, primitive, mesh: mesh.name };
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
const chest = pieces.Chest;
const skin = join(pieces.Body, pieces.Tights);
const trunk = join(chest, pick(skin, ([x, y]) => abs(x) < 0.17 && y > 0.7 && y < 1.02));
// The wall of the boot turns in at the top: only its outside follows her leg.
const shaft = (() => {
  const part = pieces.BootShaft;
  const middle = [1, -1].map((s) => { const own = part.pos.filter((p) => p[0] * s > 0); return own.reduce((m, p) => add(m, p), [0, 0, 0]).map((x) => x / own.length); });
  const out = part.pos.map((p, i) => { const m = middle[p[0] > 0 ? 0 : 1]; return dot(part.nor[i], [p[0] - m[0], 0, p[2] - m[2]]) > 0; });
  return { ...part, idx: part.idx.filter((_, i, all) => { const t = i - (i % 3); return [0, 1, 2].every((k) => out[all[t + k]]); }) };
})();
/** Her leg under the boots, `room` away from the skin. */
const calf = (room) => ({ ...shaft, pos: shaft.pos.map((p, i) => sub(p, mul(shaft.nor[i], 0.0045 + 0.0085 * smooth(0.22, 0.35, p[1]) + 0.008 * (1 - smooth(0.12, 0.17, p[1])) - room))) });
const legs = join(pick(skin, ([x, y]) => abs(x) < 0.2 && y < 0.98), calf(0));
const arms = pick(skin, ([x, y]) => abs(x) > 0.085 && y > 1.1);
const upper = join(chest, arms);

const { waistRing, skirtPoint, top, sleeve, armAt, legAt } = measuring({ trunk, arms, legs, upper, hug: true });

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
const hairPoints = [...pieces.HairFront.pos, ...pieces.Fringe.pos, ...pieces.HairLilac.pos, ...pieces.HairBack.pos];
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
  const centre = add(baseBones.get(HEAD), [0, 0.096, -0.012]);
  const front = unit(cross([1, 0, 0], axis));
  const left = cross(axis, front);
  const way = (a, up) => add(add(mul(front, cos(a) * cos(up)), mul(left, sin(a) * cos(up))), mul(axis, sin(up)));
  const rings = lifts.map((up) => {
    let r = Array.from({ length: AROUND }, (_, i) => max(0.08, reachOf(centre, way((i / AROUND) * 2 * PI, up), 0.022)));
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

/** Her ribbons, flower, gold and gems, by where they are. */
const placeOf = (own) => {
  const group = islands(own);
  const middle = new Map();
  own.pos.forEach((p, v) => { const m = middle.get(group[v]) ?? [0, 0, 0, 0]; middle.set(group[v], [m[0] + p[0], m[1] + p[1], m[2] + p[2], m[3] + 1]); });
  const name = ([x, y, z, n]) => { const [cx, cy, cz] = [x / n, y / n, z / n]; return cz < -0.13 && cy > 0.95 && cy < 1.2 && abs(cx) < 0.06 && cz < -0.17 ? "plait" : cy < 1.3 ? "dress" : cz < -0.1 ? "back" : "flower"; };
  return own.pos.map((_, v) => name(middle.get(group[v])));
};
const RIBBONS = Object.fromEntries(["RibbonAndFlower", "Petals", "Gold", "Gems", "HairPins", "HairPinGems"].map((name) => [name, placeOf(pieces[name])]));
/** What stays of her ribbons, petals, gold and gems when only those at `places` do: for `wear`. */
const keepAt = (...places) => Object.fromEntries(Object.entries(RIBBONS).map(([name, at]) => [name, { keep: (_, v) => places.includes(at[v]) }]));

/** A picture of neve.vrm, by its name. */
const picture = (name) => { const v = base.bufferViews[base.images.find((i) => i.name === name).bufferView]; return file.subarray(START + v.byteOffset, START + v.byteOffset + v.byteLength); };

const linear = (hex) => rgb(hex).map((c) => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
const kit = { sharp, base, pieces, bones: baseBones, chest, trunk, upper, direction, ringAt, measure, waistRing, WAIST_Y, HIPS, skirtPoint, skirtSkin, top, sleeve, trouser, armAt, legAt, armSkin, legSkin, reachOf, crown, HEAD, spineZ, clearance, ribbons: RIBBONS, keepAt, neckline, calf, skinNear: (p) => skinFrom(trunk, p), picture };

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

// ---------------------------------------------------------------- her lap
const FRONT = /^Skirt_([0167])_(\d)/;
const hangs = (skin) => skin.some(([joint]) => FRONT.test(joint));
/**
 * Seated, a skirt covers her thighs and hangs over her knees, as the dress of neve.vrm does (`OVER_KNEE` in build-neve.mjs). For each leg a bone
 * turns with the thigh, and one inside it, which the pet turns by its name, turns back by as much: what is left moves the cloth and does not turn it. `outfit.lap`: `way`, how far
 * up and forward the hem goes when she sits, in metres; `from` and `to`, how far below her waist the cloth begins to go, and goes all the way.
 * Behind her the cloth folds on the seat: her outfits have the bones for it, which the pet turns by less than a quarter of the thigh each.
 */
function coverLap(outfit) {
  const { way: [up, reach], from, to } = outfit.lap, forward = reach + LOWERED;
  const between = [0, -(up + forward) / 2, (up - forward) / 2];
  outfit.bones ??= [];
  for (const [s, x] of [["L", 0.068], ["R", -0.068]]) {
    const crease = [x, 0.925, 0.075];
    outfit.bones.push({ name: `LapTurn_${s}`, parent: HIPS, at: crease, follows: [`J_Bip_${s}_UpperLeg`, 1] }, { name: `LapWay_${s}`, parent: `LapTurn_${s}`, at: add(crease, between) });
  }
  outfit.follows = { Skirt_0_0: ["LapWay_L", 0.78], Skirt_7_0: ["LapWay_R", 0.78] };
  for (const part of outfit.parts) part.skin = part.skin.map((skin, i) => {
    const [x, y, z] = part.pos[i];
    const d = WAIST_Y - y;
    const theta = Math.atan2(x, z - axisZ(d));
    const front = smooth(-0.80, 0, cos(theta));
    const gone = min(1, max(0, d - from) / (to - from));
    if (!front || !skin.some(([joint]) => /^Skirt_/.test(joint))) return skin;
    const left = smooth(-0.55, 0.55, sin(theta));
    const sway = 0.15 * smooth(0.5, 1, gone);
    const still = skin.map(([joint, w]) => [joint.startsWith("Skirt_") ? HIPS : joint, w]);
    return mixSkins([[skin, 1 - front + front * gone * sway + 1e-6], [still, front * (1 - gone)], [[["LapWay_L", left], ["LapWay_R", 1 - left]], front * gone * (1 - sway) + 1e-6]]);
  });
}

// ---------------------------------------------------------------- writing
async function build(name) {
  const outfit = await (await import(`./roupas/${name}.mjs`)).default(kit);
  if (outfit.lap) coverLap(outfit);
  // In front a hem hangs from the bones that turn at the crease of the hip, and over her thighs most of the cloth goes with them.
  for (const part of outfit.parts) if (part.skin.some(hangs)) part.skin = part.skin.map((skin) => mixSkins(skin.flatMap(([joint, w]) => {
    const [, chain, k] = FRONT.exec(joint) ?? [];
    if (!chain) return [[[[joint, 1]], w]];
    const lap = k === "1" ? (/[07]/.test(chain) ? 0.70 : 0.62) : 0;
    return [[[[`SkirtFront_${chain}_${k}`, 1]], w * (1 - lap)], [[[chain < 2 ? "Lap_L" : "Lap_R", 1]], w * lap + 1e-6]];
  })));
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
    const { map, alpha = "MASK", tint = "#ffffff", shade = "#cdc5e4", twoSided = true, outline = 0.0008, outlineColour = "#4b4368", shift = 0.1, toony = 0.92, made = "cloth", behind } = outfit.materials[key];
    const texture = { index: newImage(map) };
    return materials.push({
      name: key, extras: { made, ...(behind && { behind }) }, alphaMode: alpha, ...(alpha === "MASK" && { alphaCutoff: 0.5 }), doubleSided: twoSided,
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
  const turnsWith = ([source, weight]) => ({ extensions: { VRMC_node_constraint: { specVersion: "1.0", constraint: { rotation: { source: nodes.findIndex((n) => n.name === source), weight } } } } });
  for (const [bone, follows] of Object.entries(outfit.follows ?? {})) Object.assign(nodes.find((n) => n.name === bone), turnsWith(follows));
  for (const { name: bone, parent, at, follows } of outfit.bones ?? []) {
    (nodes.find((n) => n.name === parent).children ??= []).push(nodes.length);
    nodes.push({ name: bone, translation: sub(proportionedBone(bone, at), proportionedBone(parent, bones.get(parent))), ...(follows && turnsWith(follows)) });
    bones.set(bone, at);
  }
  const skeleton = new Map([...bones].map(([bone, at]) => [bone, { at }]));
  const nodeOf = (bone) => { const i = nodes.findIndex((n) => n.name === bone); if (i < 0) throw new Error(`no bone ${bone}`); return i; };
  const bounds = (list) => ({ min: [0, 1, 2].map((k) => list.reduce((m, r) => min(m, Math.fround(r[k])), Infinity)), max: [0, 1, 2].map((k) => list.reduce((m, r) => max(m, Math.fround(r[k])), -Infinity)) });
  const floats = (list, type, limits) => accessors.push({ bufferView: addView(Float32Array.from(list.flat()), 34962), componentType: 5126, count: list.length, type, ...(limits && bounds(list)) }) - 1;
  const shorts = (flat, count, type, target) => accessors.push({ bufferView: addView(Uint16Array.from(flat), target), componentType: 5123, count, type }) - 1;

  const meshes = [];
  const skins = [];
  // The bones that something she still shows hangs from.
  const worn = new Set(outfit.parts.flatMap((p) => p.skin.flat().map(([joint]) => joint)));
  for (const [m, mesh] of base.meshes.entries()) {
    if (mesh.name === "Chest") continue;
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
          for (const v of idx) for (const [joint] of part.skin[v]) worn.add(joint);
        } else for (const v of pieces[was]?.idx ?? []) for (const [joint] of pieces[was].skin[v]) worn.add(joint);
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
        for (const k of ["nor", "uv"]) for (const x of part[k]) g[k].push(x);
        part.skin.forEach((skin, i) => { const own = jointed(skeleton, skin, part.pos[i]); g.skin.push(own); g.pos.push(proportioned(own, part.pos[i])); });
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
    skins.push({ joints: joints.map(nodeOf), skeleton: nodeOf("Root"), inverseBindMatrices: accessors.push({ bufferView: addView(Float32Array.from(joints.flatMap((j) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ...mul(proportionedBone(j, bones.get(j)), -1).map((x) => x + 0), 1]))), componentType: 5126, count: joints.length, type: "MAT4" }) - 1 });
  }
  // Only what still hangs swings: a skirt that nobody wears would be work for nothing.
  const physics = structuredClone(base.extensions.VRMC_springBone);
  physics.springs = physics.springs.filter((s) => !/^(Skirt|Sleeve|Ribbon|Trim|Charm)/.test(s.name) || s.joints.some((j) => worn.has(base.nodes[j.node].name)));
  for (const s of outfit.springs ?? []) {
    let { colliderGroups } = s;
    if (s.walls?.length) {
      const place = (bone, at) => proportionedBone(bone, at);
      const walls = s.walls.map((w) => { const on = w.bone ?? outfit.bones.find((b) => b.name === s.joints[0].node).parent; return physics.colliders.push({ node: nodeOf(on), shape: { sphere: { offset: sub(place(on, w.at), place(on, bones.get(on))), radius: w.radius } } }) - 1; });
      colliderGroups = [physics.colliderGroups.push({ name: `wall_${s.joints[0].node}`, colliders: walls }) - 1];
    }
    physics.springs.push({ name: s.name, joints: s.joints.map((j) => ({ ...j, node: nodeOf(j.node) })), ...(colliderGroups && { colliderGroups }), center: nodeOf("Root") });
  }

  // The body it was cut on: `fit.blood` makes it to the measure of another.
  const form = oldAccessor(base.asset.extras.form);
  const json = Buffer.from(JSON.stringify({
    asset: { version: "2.0", generator: "pi-avatar build-roupas", extras: { form } },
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
