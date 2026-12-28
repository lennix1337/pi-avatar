// Builds models/neve.vrm from two official VRoid Studio sample models plus geometry and paint made here.
//
//   npm i --prefix <temp dir> sharp
//   SHARP_FROM=<temp dir> node scripts/build-neve.mjs <AvatarSample_A.vrm> <AvatarSample_B.vrm> <out.vrm>
//
// AvatarSample_B gives the skeleton, face, body, back hair, sleeves and shoes; AvatarSample_A gives the
// front hair and the fair skin. The outfit, flower and ears are made here, and every texture is repainted.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const [fileA, fileB, output] = process.argv.slice(2);
if (!output) {
  console.error("usage: SHARP_FROM=<dir with sharp> node scripts/build-neve.mjs <AvatarSample_A.vrm> <AvatarSample_B.vrm> <out.vrm>");
  process.exit(2);
}
const sharp = createRequire(path.resolve(process.env.SHARP_FROM ?? ".", "x.js"))("sharp");

// ---------------------------------------------------------------- small maths
const { PI, sin, cos, exp, hypot, min, max, floor, round, abs, sign } = Math;
const clamp = (x, a = 0, b = 1) => min(b, max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => mul(a, 1 / (hypot(...a) || 1));

// ---------------------------------------------------------------- reading
const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const READ = { 5126: [4, "readFloatLE"], 5125: [4, "readUInt32LE"], 5123: [2, "readUInt16LE"] };

function readGlb(file) {
  const glb = fs.readFileSync(file);
  const length = glb.readUInt32LE(12);
  return { json: JSON.parse(glb.toString("utf8", 20, 20 + length)), bin: glb.subarray(28 + length) };
}

function loadSource(file) {
  const original = readGlb(file);
  const permission = original.json.extensions.VRM.meta.otherLicenseUrl;
  if (!/modification=allow(&|$)/.test(permission) || !/redistribution=allow/.test(permission)) throw new Error(`${file}: the licence does not allow this`);
  const converted = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "neve-")), "source.vrm");
  execFileSync(process.execPath, [path.join(path.dirname(fileURLToPath(import.meta.url)), "vrm0-to-vrm1.mjs"), file, converted, "source"]);
  const { json, bin } = readGlb(converted);
  fs.rmSync(path.dirname(converted), { recursive: true });

  const raw = (view, offset, count, type) => {
    const [size, read] = READ[type];
    return Array.from({ length: count }, (_, i) => bin[read](json.bufferViews[view].byteOffset + (offset ?? 0) + i * size));
  };
  const accessor = (index) => {
    const a = json.accessors[index];
    const width = WIDTH[a.type];
    if (a.bufferView !== undefined) return raw(a.bufferView, a.byteOffset, a.count * width, a.componentType);
    const out = new Array(a.count * width).fill(0);
    if (a.sparse) {
      const where = raw(a.sparse.indices.bufferView, 0, a.sparse.count, a.sparse.indices.componentType);
      const values = raw(a.sparse.values.bufferView, 0, a.sparse.count * width, 5126);
      where.forEach((v, i) => { for (let k = 0; k < width; k++) out[v * width + k] = values[i * width + k]; });
    }
    return out;
  };
  const parent = [];
  json.nodes.forEach((node, i) => node.children?.forEach((child) => { parent[child] = i; }));
  const world = (i) => (i === undefined ? [0, 0, 0] : add(world(parent[i]), json.nodes[i].translation ?? [0, 0, 0]));
  const rows = (flat, width) => Array.from({ length: flat.length / width }, (_, i) => flat.slice(i * width, i * width + width));

  // The conversion shrinks textures, so paint starts from the original 4096 px atlases.
  const image = (material, slot) => {
    const index = original.json.extensions.VRM.materialProperties.find((m) => m.name.includes(material)).textureProperties[slot];
    const view = original.json.bufferViews[original.json.images[original.json.textures[index].source].bufferView];
    return original.bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength);
  };

  const parts = {};
  for (const [meshIndex, mesh] of json.meshes.entries()) {
    const { skin } = json.nodes.find((node) => node.mesh === meshIndex);
    for (const primitive of mesh.primitives) {
      const read = (name) => rows(accessor(primitive.attributes[name]), WIDTH[json.accessors[primitive.attributes[name]].type]);
      const indices = accessor(primitive.indices);
      const used = [...new Set(indices)];
      const remap = new Map(used.map((v, i) => [v, i]));
      const [pos, nor, uv, joints, weights] = ["POSITION", "NORMAL", "TEXCOORD_0", "JOINTS_0", "WEIGHTS_0"].map(read);
      const part = {
        pos: used.map((v) => pos[v]),
        nor: used.map((v) => nor[v]),
        uv: used.map((v) => uv[v]),
        skin: used.map((v) => joints[v].map((j, k) => [json.nodes[json.skins[skin].joints[j]].name, weights[v][k]]).filter(([, w]) => w > 0)),
        idx: indices.map((v) => remap.get(v)),
      };
      if (primitive.targets) {
        part.targets = primitive.targets.map((target) => {
          const [p, n] = [target.POSITION, target.NORMAL].map((a) => rows(accessor(a), 3));
          return { pos: used.map((v) => p[v]), nor: used.map((v) => n[v]) };
        });
        part.targetNames = mesh.extras.targetNames;
      }
      parts[json.materials[primitive.material].name.replace(/^N00_\d+_\d+_/, "")] = part;
    }
  }
  return { json, parts, world, image, parent };
}

const A = loadSource(fileA);
const B = loadSource(fileB);
const partOf = (source, pattern) => source.parts[Object.keys(source.parts).find((name) => pattern.test(name))];

function subset(part, keep) {
  const idx = [];
  for (let i = 0; i < part.idx.length; i += 3) if (keep(part.idx.slice(i, i + 3))) idx.push(...part.idx.slice(i, i + 3));
  const used = [...new Set(idx)];
  const remap = new Map(used.map((v, i) => [v, i]));
  const pick = (list) => used.map((v) => list[v]);
  return {
    ...part, pos: pick(part.pos), nor: pick(part.nor), uv: pick(part.uv), skin: pick(part.skin), idx: idx.map((v) => remap.get(v)),
    ...(part.targets && { targets: part.targets.map((t) => ({ pos: pick(t.pos), nor: pick(t.nor) })) }),
  };
}

// The official meshes are merged; this splits them back into their connected pieces.
function pieces(part) {
  const root = part.pos.map((_, i) => i);
  const find = (x) => { while (root[x] !== x) { root[x] = root[root[x]]; x = root[x]; } return x; };
  const seen = new Map();
  part.pos.forEach((p, i) => {
    const key = [...p.map((x) => x.toFixed(5)), ...part.uv[i].map((x) => x.toFixed(4))].join();
    if (seen.has(key)) root[find(i)] = find(seen.get(key)); else seen.set(key, i);
  });
  for (let i = 0; i < part.idx.length; i += 3) {
    root[find(part.idx[i])] = find(part.idx[i + 1]);
    root[find(part.idx[i + 1])] = find(part.idx[i + 2]);
  }
  return [...new Set(part.idx.map(find))].map((id) => {
    const piece = subset(part, ([a]) => find(a) === id);
    const range = (rows, k) => [min(...rows.map((r) => r[k])), max(...rows.map((r) => r[k]))];
    return { ...piece, x: range(piece.pos, 0), y: range(piece.pos, 1), z: range(piece.pos, 2), u: range(piece.uv, 0), v: range(piece.uv, 1) };
  });
}
const crop = (part, [u0, v0, u1, v1]) => ({ ...part, uv: part.uv.map(([u, v]) => [(u - u0) / (u1 - u0), (v - v0) / (v1 - v0)]) });

// ---------------------------------------------------------------- skeleton
const HEAD = "J_Bip_C_Head";
const HIPS = "J_Bip_C_Hips";
const CHEST = "J_Bip_C_UpperChest";
const bones = new Map(); // name -> { parent, at }
const bone = (name, parent, at) => { bones.set(name, { parent, at }); return name; };
const at = (name) => bones.get(name).at;
const backJoint = /^J_Sec_Hair\d_05/;
for (const [i, node] of B.json.nodes.entries()) {
  if (node.mesh !== undefined || node.name === "secondary" || /Skirt/.test(node.name)) continue;
  if (/^J_Sec_Hair/.test(node.name) && !backJoint.test(node.name)) continue;
  bone(node.name, B.json.nodes[B.parent[i]]?.name, B.world(i));
}
const springsOf = (source) => source.json.extensions.VRMC_springBone.springs
  .map((s) => ({ ...s, joints: s.joints.map((j) => ({ ...j, node: source.json.nodes[j.node].name })) }));
const springs = springsOf(B).filter((s) => s.joints.every((j) => bones.has(j.node)))
  .map((s) => ({ ...s, colliderGroups: s.name === "Hair" ? ["upper"] : [] }));

// ---------------------------------------------------------------- generated geometry
function finish(part, outward) {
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

// A sheet of (columns + 1) x (rows + 1) vertices; make(u, v) returns { pos, skin, uv? }.
function sheet(columns, rows, make, outward) {
  const part = { pos: [], uv: [], skin: [], idx: [] };
  for (let r = 0; r <= rows; r++) {
    for (let c = 0; c <= columns; c++) {
      const u = c / columns;
      const v = r / rows;
      const made = make(u, v);
      part.pos.push(made.pos);
      part.uv.push(made.uv ?? [u, 0.004 + v * 0.992]); // the last row must not blend with the first
      part.skin.push(made.skin);
      if (r < rows && c < columns) {
        const i = r * (columns + 1) + c;
        part.idx.push(i, i + columns + 1, i + 1, i + 1, i + columns + 1, i + columns + 2);
      }
    }
  }
  return finish(part, outward);
}
function mixSkins(list) {
  const total = new Map();
  for (const [skin, weight] of list) for (const [name, w] of skin) total.set(name, (total.get(name) ?? 0) + w * weight);
  const top = [...total].sort((a, b) => b[1] - a[1]).slice(0, 4);
  const sum = top.reduce((s, [, w]) => s + w, 0);
  return top.map(([name, w]) => [name, w / sum]);
}

const body = partOf(B, /Body_00_SKIN/);
const bodyPieces = pieces(body).sort((a, b) => b.pos.length - a.pos.length);
const torso = bodyPieces[0];

function nearest(source, p, count) {
  const best = [];
  source.pos.forEach((q, v) => {
    const d = hypot(...sub(p, q));
    if (best.length < count || d < best.at(-1)[0]) {
      best.push([d, v]);
      best.sort((a, b) => a[0] - b[0]);
      best.length = min(best.length, count);
    }
  });
  return best;
}
const skinFrom = (source, p, count = 6) => mixSkins(nearest(source, p, count).map(([d, v]) => [source.skin[v], 1 / (d + 0.01)]));

// ---------------------------------------------------------------- hair
const headShift = sub(at(HEAD), A.world(A.json.nodes.findIndex((n) => n.name === HEAD)));
const random = (() => { let s = 7; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; })();

// How each chain of the short cut is restyled: front locks fall to the chest, the rest layers the long hair.
const LAYERS = { "01": [0, 0], "02": [2.7, 0.006], "06": [2.7, 0.006], "03": [2.3, 0.010], "05": [2.3, 0.010], "04": [2.9, 0.012], "07": [3.1, 0.012] };
const isFront = (chain) => chain === "02" || chain === "06";
const frontWarp = (p, chain, factor = 1) => {
  const flare = LAYERS[chain][1];
  const length = 1 + (LAYERS[chain][0] - 1) * factor;
  let [x, y, z] = add(p, headShift);
  const below = max(0, 1.345 - y);
  const fall = smooth(0, 0.06, below);
  if (chain !== "01") {
    y -= below * (length - 1);
    const out = hypot(x, z + 0.02) || 1;
    const push = fall * flare + (isFront(chain) ? 0.007 * sin(below * length * 13) * smooth(0, 0.05, below) : 0);
    x += (x / out) * push;
    z += ((z + 0.02) / out) * push + (isFront(chain) ? fall * 0.016 : 0);
  }
  return [x, y, z];
};
const chainOf = (name) => /^J_Sec_Hair\d_(\d\d)/.exec(name)?.[1];
A.json.nodes.forEach((node, i) => {
  const chain = chainOf(node.name);
  if (!chain) return;
  const parent = A.json.nodes[A.parent[i]].name;
  bone(`A_${node.name}`, parent === HEAD ? HEAD : `A_${parent}`, frontWarp(A.world(i), chain));
});
for (const s of springsOf(A)) {
  if (s.name !== "Hair") continue;
  springs.push({ name: "Hair", colliderGroups: ["upper"], joints: s.joints.map((j) => ({ ...j, node: `A_${j.node}`, ...(j.hitRadius && { hitRadius: min(j.hitRadius, 0.02) }) })) });
}

const frontPieces = pieces(partOf(A, /Hair_00/)).map((piece) => {
  const chains = {};
  for (const [name, w] of piece.skin.flat()) if (chainOf(name)) chains[chainOf(name)] = (chains[chainOf(name)] ?? 0) + w;
  const chain = Object.entries(chains).sort((a, b) => b[1] - a[1])[0]?.[0] ?? "01";
  return { ...piece, chain };
});
// Locks taper towards the tip around their own centre line.
const taper = (piece, from) => {
  const [top, bottom] = piece.v;
  const rows = new Map();
  piece.uv.forEach(([, v], i) => { const key = round(((v - top) / (bottom - top)) * 24); rows.set(key, [...(rows.get(key) ?? []), i]); });
  const pos = [...piece.pos];
  for (const [key, row] of rows) {
    const keep = Math.sqrt(1 - 0.97 * clamp((key / 24 - from) / (1 - from)) ** 2);
    const centre = mul(row.reduce((s, i) => add(s, piece.pos[i]), [0, 0, 0]), 1 / row.length);
    for (const i of row) pos[i] = add(centre, mul(sub(piece.pos[i], centre), keep));
  }
  return pos;
};
// Only some front locks reach the chest; the others stop at the jaw, so that they do not form a curtain.
let fronts = 0;
const frontHair = frontPieces.map((piece) => ({ ...piece, factor: isFront(piece.chain) ? [1, 0.12, 0.5, 0.05][fronts++ % 4] : 1 })).map((piece) => ({
  ...piece,
  pos: taper(piece, piece.chain === "01" ? 0.86 : 0.6).map((p) => frontWarp(p, piece.chain, piece.factor)),
  skin: piece.skin.map((s) => s.map(([name, w]) => [chainOf(name) ? `A_${name}` : name, w])),
}));

// The long panels of the official back hair, with a little more body and curled ends.
const backPieces = pieces(partOf(B, /Hair_00/)).filter((p) => p.pos.length > 380);
const backWarp = (p) => {
  const below = max(0, 1.2 - p[1]);
  const curl = smooth(0, 0.3, below);
  return [p[0] * (1 + 0.05 * curl) + 0.012 * curl * sin(p[1] * 19 + p[0] * 14), p[1] - below * 0.06, p[2] + 0.012 * curl * sin(p[1] * 17 + 1)];
};
const backHair = backPieces.map((piece) => ({ ...piece, pos: piece.pos.map(backWarp) }));
for (const [name, b] of bones) if (backJoint.test(name)) b.at = backWarp(b.at);

// ---------------------------------------------------------------- face
const FACE_PARTS = [0.5, 0, 1, 1];
const EYES = [0, 0.5, 0.5, 1];
const SKIN_CROP = [0, 0, 0.5, 0.5];
const lids = pieces(partOf(B, /EyeHighlight/)); // lashes and brows share this material with the highlights
const iris = partOf(B, /EyeIris/);
// The official highlights are trimmed to Rika's sparkles, so Neve's sit on a copy of the iris, just above it.
const SHINE_SHIFT = 0.21;
const shine = { ...iris, pos: iris.pos.map((p) => add(p, [0, 0, 0.0012])), uv: iris.uv.map(([u, v]) => [u, v - SHINE_SHIFT]) };
const face = {
  parts: partOf(B, /FaceMouth/), iris, shine,
  skin: partOf(B, /Face_00_SKIN/),
};
lids.filter((p) => p.u[0] > 0.5).forEach((p, i) => { face[`lid${i}`] = p; });
const targetNames = face.skin.targetNames;
{
  const blend = [["Fcl_MTH_Fun", 0.38], ["Fcl_BRW_Fun", 0.3]].map(([name, w]) => [targetNames.indexOf(name), w]);
  for (const p of Object.values(face)) p.pos = p.pos.map((q, i) => blend.reduce((s, [t, w]) => add(s, mul(p.targets[t].pos[i], w)), q));
  // Pointed ears: the ear islands sit in the corners of the face texture.
  const ear = (i) => { const [u, v] = face.skin.uv[i]; return (v < 0.076 || v > 0.44) && (u < 0.12 || u > 0.38) && abs(face.skin.pos[i][0]) > 0.055 && face.skin.pos[i][1] < 1.41; };
  const ears = face.skin.pos.filter((_, i) => ear(i));
  const reach = max(...ears.map((p) => abs(p[0])));
  const [low, high] = [min(...ears.map((p) => p[1])), max(...ears.map((p) => p[1]))];
  face.skin.pos = face.skin.pos.map((q, i) => {
    if (!ear(i)) return q;
    const pull = 0.82 * clamp((abs(q[0]) - reach + 0.030) / 0.018) * smooth(lerp(low, high, 0.3), lerp(low, high, 1.02), q[1]) ** 1.6;
    const tip = [sign(q[0]) * (reach + 0.046), high + 0.016, -0.040];
    return q.map((x, k) => lerp(x, tip[k], pull));
  });
}

// ---------------------------------------------------------------- outfit
// theta = 0 looks to the front (+Z) and grows towards her left (+X).
const direction = (theta) => [sin(theta), 0, cos(theta)];
const smoothRing = (values, passes) => {
  for (let k = 0; k < passes; k++) values = values.map((v, i) => (values.at(i - 1) + 2 * v + values[(i + 1) % values.length]) / 4);
  return values;
};
const RING = 96;
const ringAt = (ring, theta) => {
  const x = (((theta / (2 * PI)) % 1) + 1) % 1 * RING;
  return lerp(ring[floor(x) % RING], ring[(floor(x) + 1) % RING], x % 1);
};
const clearance = (p) => min(...nearest(torso, p, 3).map(([, v]) => dot(sub(p, torso.pos[v]), torso.nor[v])));
const measure = (centre, gap) => smoothRing(Array.from({ length: RING }, (_, i) => {
  const d = direction((i / RING) * 2 * PI);
  let r = 0.17;
  while (r > 0.02 && clearance(add(centre, mul(d, r))) > gap) r -= 0.001;
  return r;
}), 3);
const push = (part, amount) => ({ ...part, pos: part.pos.map((p, i) => add(p, mul(part.nor[i], amount(p)))) });

// ---- bodice: the torso itself, slightly larger; the texture cuts out its shape
const TORSO = [0.115, 0.5, 0.385, 0.82];
const bodice = crop(push(subset(torso, (tri) => tri.every((v) => torso.pos[v][1] > 0.93)), (p) => 0.0035 + 0.0025 * (1 - smooth(1.04, 1.1, p[1]))), TORSO);

// ---- skirts
const WAIST_Y = 0.992;
const WAIST = [0, WAIST_Y, 0.034];
const waistRing = measure(WAIST, 0.006);
const skirtPoint = (theta, d, extra) => {
  const dir = direction(theta);
  const r = ringAt(waistRing, theta) + 0.062 * (1 - exp(-d / 0.05)) + 0.30 * d + extra;
  return [dir[0] * r, WAIST_Y - d, 0.034 * (1 - smooth(0.02, 0.3, d)) + dir[2] * r];
};
const CHAINS = 8;
const chainTheta = (c) => ((c + 0.5) / CHAINS) * 2 * PI;
const isBack = (c) => cos(chainTheta(c)) < 0;
const chainDrops = (c) => (isBack(c) ? [0.05, 0.2, 0.38, 0.58, 0.78] : [0.05, 0.2, 0.4]);
const chainName = (c, k) => `Skirt_${c}_${k}`;
for (let c = 0; c < CHAINS; c++) {
  const leg = chainTheta(c) < PI ? "J_Bip_L_UpperLeg" : "J_Bip_R_UpperLeg";
  chainDrops(c).forEach((d, k) => bone(chainName(c, k), k ? chainName(c, k - 1) : leg, skirtPoint(chainTheta(c), d, 0.01)));
  springs.push({
    name: "Skirt",
    colliderGroups: ["legs"],
    joints: chainDrops(c).map((_, k, all) => (k === all.length - 1 ? { node: chainName(c, k) } : {
      node: chainName(c, k), hitRadius: 0.02, stiffness: 1.8, gravityPower: 0.12, gravityDir: [0, -1, 0], dragForce: 0.45,
    })),
  });
}
function skirtSkin(theta, d) {
  const x = (((theta / (2 * PI)) * CHAINS - 0.5) % CHAINS + CHAINS) % CHAINS;
  const f = smooth(0, 1, x % 1);
  const along = (c) => {
    const drops = chainDrops(c);
    if (d < drops[0]) return [[HIPS, 1 - d / drops[0]], [chainName(c, 0), d / drops[0]]];
    const last = drops.length - 2;
    const k = min(last, drops.findLastIndex((x0) => d >= x0));
    const s = (d - drops[k]) / (drops[k + 1] - drops[k]);
    const next = k < last ? smooth(0.5, 1, s) * 0.5 : 0;
    const prev = k > 0 ? (1 - smooth(0, 0.5, s)) * 0.5 : 0;
    return [[chainName(c, k), 1 - next - prev], ...(next ? [[chainName(c, k + 1), next]] : []), ...(prev ? [[chainName(c, k - 1), prev]] : [])];
  };
  return mixSkins([[along(floor(x) % CHAINS), 1 - f], [along((floor(x) + 1) % CHAINS), f]]);
}
const fromAxis = (p) => [p[0], 0, p[2]];
const PLEATS = 28;
const pleat = (u) => { const f = (u * PLEATS) % 1; return f < 0.78 ? f / 0.78 : 1 - (f - 0.78) / 0.22; };
const ring = (columns, rows, length, extra, wave) => sheet(columns, rows, (u, v) => {
  const theta = (u + 0.5) * 2 * PI;
  const d = v * length(theta);
  return { pos: skirtPoint(theta, d, extra + d * wave(u, v)), skin: skirtSkin(theta, d) };
}, fromAxis);
const skirtLength = (theta) => 0.315 + 0.065 * sin(theta - 0.25) - 0.02 * cos(theta);
const frillSkirt = ring(224, 16, (theta) => skirtLength(theta) + 0.052, 0, (u, v) => 0.02 * sin(u * 2 * PI * 34) * v);
const whiteSkirt = ring(PLEATS * 8, 14, skirtLength, 0.007, (u) => 0.02 + 0.055 * pleat(u));

// The long back panel, open at the front: white outside, indigo lining.
const TAIL = 1.02;
const tailPoint = (u, v, extra) => {
  const side = min(u, 1 - u) * 2;
  const theta = PI + (u - 0.5) * 2 * lerp(TAIL, TAIL * 0.86, v);
  const d = 0.012 + v * (0.46 + 0.30 * smooth(0, 0.8, side));
  return { theta, d, pos: skirtPoint(theta, d, 0.017 + extra + d * (0.075 + 0.03 * cos((u - 0.5) * 2 * PI * 6))) };
};
const tailSheet = (extra, outward) => sheet(84, 22, (u, v) => {
  const { theta, d, pos } = tailPoint(u, v, extra);
  return { pos, skin: skirtSkin(theta, d) };
}, outward);
const tailOuter = tailSheet(0.0015, fromAxis);
const tailInner = tailSheet(-0.0015, (p) => mul(fromAxis(p), -1));

const beltRing = measure([0, WAIST_Y, 0.034], 0.010);
const belt = sheet(96, 5, (u, v) => {
  const theta = (u + 0.5) * 2 * PI;
  const y = WAIST_Y + lerp(0.022, -0.020, v);
  const r = ringAt(beltRing, theta) + 0.004 + 0.018 * smooth(0.5, 1, v) + 0.003 * sin(v * PI);
  const p = [direction(theta)[0] * r, y, 0.034 + direction(theta)[2] * r];
  return { pos: p, skin: mixSkins([[skinFrom(torso, p), 0.5], [[[HIPS, 1]], 0.5]]) };
}, (p) => [p[0], 0, p[2] - 0.034]);

// ---- detached sleeves: the official satin sleeves, cut at the upper arm and opened into bells
const cloth = pieces(partOf(B, /Shoes/));
const SLEEVES = [0, 0, 0.5, 0.11];
const ARM = [1.216, -0.021];
const SLEEVE_TOP = 0.165;
for (const s of ["L", "R"]) {
  const x = s === "L" ? 1 : -1;
  bone(`Sleeve_${s}_0`, `J_Bip_${s}_LowerArm`, [x * 0.40, ...ARM]);
  bone(`Sleeve_${s}_1`, `Sleeve_${s}_0`, [x * 0.58, ...ARM]);
  springs.push({ name: "Sleeve", colliderGroups: [], joints: [
    { node: `Sleeve_${s}_0`, hitRadius: 0.02, stiffness: 1.6, gravityPower: 0.25, gravityDir: [0, -1, 0], dragForce: 0.5 }, { node: `Sleeve_${s}_1` },
  ] });
}
const sleeves = cloth.filter((p) => p.v[1] < 0.11 && p.u[1] < 0.5).map((piece) => {
  const side = piece.x[1] > 0 ? "L" : "R";
  return crop({
    ...piece,
    pos: piece.pos.map(([x, y, z]) => {
      const out = abs(x);
      const from = [y - ARM[0], z - ARM[1]];
      const r = hypot(...from) || 1e-6;
      const open = lerp(r, 0.056, smooth(0.50, 0.55, out)); // the official cuff closes around the wrist
      const bell = 0.86 + 0.62 * smooth(0.36, 0.62, out) ** 1.2;
      const radius = lerp(0.0365, open * bell, smooth(SLEEVE_TOP + 0.02, 0.27, out));
      return [sign(x) * (SLEEVE_TOP + (out - SLEEVE_TOP) * 0.84 + 0.010 * smooth(0.6, 0.62, out)), ARM[0] + (from[0] / r) * radius, ARM[1] + (from[1] / r) * radius];
    }),
    skin: piece.skin.map((s, i) => {
      const loose = smooth(0.38, 0.50, abs(piece.pos[i][0]));
      return mixSkins([[s, 1 - loose], [[[`Sleeve_${side}_0`, 1]], loose]]);
    }),
  }, SLEEVES);
});
for (const s of sleeves) finish(s, (p) => [0, p[1] - ARM[0], p[2] - ARM[1]]);

// ---- boots: official shoes plus a shaft taken from the lower leg
const SHOES = [0.49, 0, 0.64, 0.13];
const shoes = cloth.filter((p) => p.u[0] >= 0.5 && p.v[1] < 0.125).map((p) => crop(p, SHOES));
const SHAFT_TOP = 0.36;
const shafts = bodyPieces.filter((p) => p.y[1] > 0.7 && p.y[0] < 0.2 && p.y[0] > 0.1).map((leg) => {
  const cutLeg = subset(leg, (tri) => tri.every((v) => leg.pos[v][1] < SHAFT_TOP));
  const [u0, u1] = leg.x[1] > 0.05 ? [leg.u[1], leg.u[0]] : leg.u;
  return crop(push(cutLeg, (p) => 0.007 + 0.012 * smooth(0.24, 0.35, p[1]) + 0.012 * (1 - smooth(0.14, 0.19, p[1]))), [u0, 0.905, u1, 1]);
});

// ---- bows, brooch, flower
function dome(centre, normal, up, rx, ry, height, joint, box = [0, 0, 1, 1]) {
  const side = unit(cross(up, normal));
  const top = cross(normal, side);
  return sheet(20, 6, (u, v) => {
    const a = u * 2 * PI;
    const s = sin((v * PI) / 2);
    const local = [cos(a) * rx * s, sin(a) * ry * s, height * cos((v * PI) / 2)];
    return {
      pos: add(centre, add(add(mul(side, local[0]), mul(top, local[1])), mul(normal, local[2]))),
      uv: [lerp(box[0], box[2], 0.5 + 0.5 * cos(a) * s), lerp(box[1], box[3], 0.5 - 0.5 * sin(a) * s)],
      skin: [[joint, 1]],
    };
  }, () => normal);
}
// Atlas of the small parts: loop, tail, knot, gem, petals, leaf, stamens.
const SMALL = { loop: [0, 0, 0.5, 0.5], tail: [0.5, 0, 0.75, 0.5], knot: [0.75, 0, 1, 0.25], gem: [0.75, 0.25, 1, 0.5], petal: [0, 0.5, 0.25, 1], inner: [0.25, 0.5, 0.5, 1], leaf: [0.5, 0.5, 0.75, 1], disc: [0.75, 0.5, 1, 0.75], gold: [0.75, 0.75, 1, 1] };
const inBox = ([u0, v0, u1, v1], u, v) => [lerp(u0, u1, 0.02 + u * 0.96), lerp(v0, v1, 0.02 + v * 0.96)];
function bow({ centre, normal, up, size, joint, tails, lift = 0.16 }) {
  const side = unit(cross(up, normal));
  const top = cross(normal, side);
  const place = (x, y, z) => add(centre, add(add(mul(side, x * size), mul(top, y * size)), mul(normal, z * size)));
  const parts = [];
  for (const s of [-1, 1]) {
    for (const back of [0, 1]) {
      parts.push(sheet(8, 12, (u, v) => {
        const open = 0.16 + 0.34 * sin(min(1, v * 1.15) * PI * 0.62) ** 1.1;
        const y = (u - 0.5) * 2 * open * (1 - 0.18 * smooth(0.8, 1, v));
        const puff = lift * sin(PI * v ** 0.8) * (1 - 0.5 * (2 * u - 1) ** 2);
        return { pos: place(s * (0.06 + 0.94 * v), y + 0.10 * v - 0.06 * v * v, 0.05 + (back ? -0.35 : 1) * puff), uv: inBox(SMALL.loop, v, u), skin: [[joint, 1]] };
      }, () => (back ? mul(normal, -1) : normal)));
    }
    parts.push(sheet(4, 12, (u, v) => {
      const w = 0.10 + 0.13 * v;
      return { pos: place(s * (0.05 + 0.34 * v + 0.05 * sin(v * 5)) + (u - 0.5) * 2 * w, -v * tails + (u - 0.5) * s * 0.18 * v, 0.03 + 0.05 * sin(v * 6)), uv: inBox(SMALL.tail, u, v), skin: [[joint, 1]] };
    }, () => normal));
  }
  parts.push(dome(place(0, 0, 0.06), normal, up, size * 0.15, size * 0.17, size * 0.13, joint, SMALL.knot));
  return parts;
}
const frontZ = (y) => max(...bodice.pos.filter((p) => abs(p[0]) < 0.03 && abs(p[1] - y) < 0.012).map((p) => p[2]));
const small = [];
{
  const y = 1.213;
  const normal = unit([0, 0.42, 1]);
  const centre = [0, y, frontZ(y) + 0.004];
  small.push(...bow({ centre, normal, up: [0, 1, 0], size: 0.062, joint: CHEST, tails: 0.85 }));
  const gem = add(centre, mul(normal, 0.0105));
  small.push(dome(gem, normal, [0, 1, 0], 0.0145, 0.0165, 0.004, CHEST, SMALL.gold));
  small.push(dome(add(gem, mul(normal, 0.0012)), normal, [0, 1, 0], 0.0105, 0.0125, 0.0075, CHEST, SMALL.gem));
  const back = [0, WAIST_Y + 0.004, 0.034 - ringAt(beltRing, PI) - 0.012];
  small.push(...bow({ centre: back, normal: [0, 0, -1], up: [0, 1, 0], size: 0.115, joint: HIPS, tails: 2.1 }));
  const buckle = [0, WAIST_Y + 0.002, 0.034 + ringAt(beltRing, 0) + 0.008];
  small.push(dome(buckle, [0, 0, 1], [0, 1, 0], 0.017, 0.019, 0.004, HIPS, SMALL.gold));
  small.push(dome(add(buckle, [0, 0, 0.001]), [0, 0, 1], [0, 1, 0], 0.0115, 0.0135, 0.007, HIPS, SMALL.gem));
}
{
  const centre = add(at(HEAD), [0, 0.095, 0.01]);
  const normal = unit([-0.76, 0.30, 0.58]);
  const reach = max(...frontHair.flatMap((h) => h.pos).filter((p) => {
    const q = sub(p, centre);
    const along = dot(q, normal);
    return along > 0 && hypot(...sub(q, mul(normal, along))) < 0.022;
  }).map((p) => dot(sub(p, centre), normal)));
  const origin = add(centre, mul(normal, reach));
  const side = unit(cross([0, 1, 0], normal));
  const up = cross(normal, side);
  const petal = (angle, length, width, lift, curl, box, from, where = origin) => sheet(6, 9, (u, v) => {
    const across = (u - 0.5) * 2;
    const half = width * sin(PI * v ** 0.72 * 0.97 + 0.02) ** 0.85;
    const out = from + v * length;
    const x = out * cos(angle) - across * half * sin(angle);
    const y = out * sin(angle) + across * half * cos(angle);
    const height = lift * v - curl * v * v + 0.7 * half * across * across * v;
    return {
      pos: add(where, add(add(mul(side, x), mul(up, y)), mul(normal, height + 0.002))),
      uv: inBox(box, 0.5 + (across * half) / (width * 2.1), v),
      skin: [[HEAD, 1]],
    };
  }, () => normal);
  small.push(...bow({ centre: add(origin, mul(normal, -0.001)), normal, up: [0, 1, 0.1], size: 0.046, joint: HEAD, tails: 1.9, lift: 0.1 }));
  for (const a of [2.5, 0.7]) small.push(petal(a, 0.036, 0.009, 0.004, 0.010, SMALL.leaf, 0.008));
  for (let i = 0; i < 6; i++) small.push(petal((i / 6) * 2 * PI + 0.2, 0.027, 0.0118, 0.013, 0.008, SMALL.petal, 0.003, add(origin, mul(normal, 0.005))));
  for (let i = 0; i < 6; i++) small.push(petal(((i + 0.5) / 6) * 2 * PI + 0.2, 0.018, 0.008, 0.014, 0.003, SMALL.inner, 0.002, add(origin, mul(normal, 0.006))));
  small.push(dome(add(origin, mul(normal, 0.011)), normal, up, 0.0045, 0.0045, 0.0045, HEAD, SMALL.disc));
}

// ---------------------------------------------------------------- paint
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const mix = (a, b, t) => a.map((x, k) => lerp(x, b[k], clamp(t)));
const luma = (p) => (0.3 * p[0] + 0.59 * p[1] + 0.11 * p[2]) / 255;
const ramp = (...stops) => {
  const list = stops.map(([x, hex]) => [x, rgb(hex)]);
  return (l) => {
    const i = list.findIndex(([x]) => l < x);
    if (i === 0) return list[0][1];
    if (i < 0) return list.at(-1)[1];
    return mix(list[i - 1][1], list[i][1], (l - list[i - 1][0]) / (list[i][0] - list[i - 1][0]));
  };
};
const svg = (w, h, content, box = `0 0 ${w} ${h}`) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${box}" preserveAspectRatio="none">${content}</svg>`);
const png = (image) => image.png({ compressionLevel: 9, adaptiveFiltering: true }).toBuffer();

async function cut(buffer, [u0, v0, u1, v1], width, height) {
  const { width: w, height: h } = await sharp(buffer).metadata();
  const { data, info } = await sharp(buffer)
    .extract({ left: round(u0 * w), top: round(v0 * h), width: round((u1 - u0) * w), height: round((v1 - v0) * h) })
    .resize(width, height, { fit: "fill" }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, w: info.width, h: info.height };
}
function recolour(image, colour) {
  for (let i = 0; i < image.data.length; i += 4) {
    const out = colour([image.data[i], image.data[i + 1], image.data[i + 2], image.data[i + 3]], ((i / 4) % image.w) / image.w, floor(i / 4 / image.w) / image.h);
    for (let k = 0; k < out.length; k++) image.data[i + k] = clamp(round(out[k]), 0, 255);
  }
  return image;
}
const encode = (image) => sharp(image.data, { raw: { width: image.w, height: image.h, channels: 4 } }).png().toBuffer();
// Layers are [svg content, blend mode, optional viewBox].
async function paintOver(input, w, h, ...layers) {
  let out = input;
  for (const [content, blend = "over", box] of layers) out = await sharp(out).composite([{ input: svg(w, h, content, box), blend }]).png().toBuffer();
  return png(sharp(out));
}

// Replaces unwanted pixels by the blurred colour of the wanted ones around them.
async function inpaint(image, unwanted, sigma) {
  const { data, w, h } = image;
  const keep = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const p = [data[i * 4], data[i * 4 + 1], data[i * 4 + 2]];
    if (data[i * 4 + 3] > 200 && !unwanted(p, (i % w) / w, floor(i / w) / h)) { keep.set(p, i * 4); keep[i * 4 + 3] = 255; }
  }
  const raw = { width: w, height: h, channels: 4 };
  const small = await sharp(keep, { raw }).resize(round(w / 4), round(h / 4), { fit: "fill" }).png().toBuffer();
  const blurred = [];
  for (const s of [sigma, sigma * 3, sigma * 9]) blurred.push(await sharp(small).blur(s).resize(w, h, { fit: "fill" }).ensureAlpha().raw().toBuffer());
  for (let i = 0; i < w * h; i++) {
    if (keep[i * 4 + 3]) continue;
    const from = blurred.find((b) => b[i * 4 + 3] > 24) ?? blurred[2];
    data.set(from.subarray(i * 4, i * 4 + 3), i * 4);
    data[i * 4 + 3] = 255;
  }
  return image;
}

const WHITE = "#efecf5";
const INDIGO = "#2f2768";
const GOLD = "#e3b75c";
const GOLD_DARK = "#8a6125";
const linearGradient = (id, stops, dir = 'x1="0" y1="0" x2="0" y2="1"') => `<linearGradient id="${id}" ${dir}>${stops.map(([o, c, a = 1]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${a}"/>`).join("")}</linearGradient>`;
const radialGradient = (id, stops, rest = "") => `<radialGradient id="${id}" ${rest}>${stops.map(([o, c, a = 1]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${a}"/>`).join("")}</radialGradient>`;
// Braided gold trim: dark edge, body, light upper line.
const goldLine = (d, width) => `<path d="${d}" fill="none" stroke="${GOLD_DARK}" stroke-width="${width}" stroke-linecap="round"/><path d="${d}" fill="none" stroke="${GOLD}" stroke-width="${width * 0.66}" stroke-linecap="round"/><path d="${d}" fill="none" stroke="#fff0bd" stroke-width="${width * 0.2}" stroke-linecap="round" stroke-dasharray="${width * 1.6} ${width * 0.9}"/>`;
const snowflake = (x, y, r, colour, width = r * 0.12) => `<g transform="translate(${x} ${y})" stroke="${colour}" stroke-width="${width}" stroke-linecap="round" fill="none">${[0, 60, 120, 180, 240, 300].map((a) => `<path transform="rotate(${a})" d="M0 0V${-r}M0 ${-r * 0.5}L${r * 0.26} ${-r * 0.76}M0 ${-r * 0.5}L${-r * 0.26} ${-r * 0.76}"/>`).join("")}</g>`;

const paint = {};
const SILVER = ramp([0, "#8d88b3"], [0.13, "#a7a3cb"], [0.24, "#c8c5e1"], [0.36, "#e3e1f0"], [0.5, "#f0eef7"], [0.7, "#f8f6fb"], [0.85, "#ffffff"]);
const LILAC = ramp([0, "#7f6cb4"], [0.3, "#a78fd8"], [0.55, "#c7b2ee"], [0.8, "#e6daf9"]);

// Fine strands: thin tapered strokes along the hair.
function strands(w, h, count, colour, opacity, top = 0, bottom = h) {
  let out = "";
  for (let i = 0; i < count; i++) {
    const x = random() * w;
    const y = top + random() * (bottom - top) * 0.6;
    const length = (bottom - top) * (0.25 + random() * 0.45);
    const half = (0.6 + random() * 1.9) * (w / 2048);
    const bend = (random() - 0.5) * 14;
    out += `<path d="M${x} ${y}q${half + bend} ${length / 2} ${bend} ${length}q${-half} ${-length / 2} ${-bend} ${-length}Z" fill="${colour}" fill-opacity="${(opacity * (0.4 + random() * 0.6)).toFixed(2)}"/>`;
  }
  return out;
}

// The jagged glossy band of the official front hair, for the strands that lack it.
function gloss(w, y, height, step, opacity) {
  let top = `M0 ${y}`;
  let bottom = "";
  for (let x = 0; x <= w; x += step) {
    top += `L${x} ${(y + (random() - 0.5) * height * 0.35).toFixed(1)}`;
    bottom = `L${x} ${(y + height * (0.55 + random() * 0.75)).toFixed(1)}L${x + step / 2} ${(y + height * 0.5).toFixed(1)}${bottom}`;
  }
  return `<path d="${top}${bottom}Z" fill="#ffffff" fill-opacity="${opacity}"/>`;
}
const HAIR_A = [0.5, 0, 1, 0.5];
const HAIR_B = [0.5, 0.125, 1, 0.375];
{
  const front = recolour(await cut(A.image("Hair_00", "_MainTex"), HAIR_A, 2048, 2048), (p, x, y) => {
    const v = (y * 2) % 1;
    return [...mix(SILVER(luma(p) * 1.12 + 0.05 + 0.1 * smooth(0.25, 0.6, v)), rgb("#c9b6ee"), 0.5 * smooth(0.74, 1, v)), 255];
  });
  const row = (y) => strands(2048, 1024, 230, "#8d87b8", 0.5, 60, 1000).replaceAll('<path d="M', `<path transform="translate(0 ${y})" d="M`)
    + strands(2048, 1024, 150, "#ffffff", 0.7, 220, 900).replaceAll('<path d="M', `<path transform="translate(0 ${y})" d="M`);
  paint.hairFront = await paintOver(await encode(front), 2048, 2048, [`${row(0)}${row(1024)}<g transform="translate(1024 1024)">${gloss(1024, 170, 120, 26, 0.85)}</g>`]);
  const back = recolour(await cut(B.image("Hair_00", "_MainTex"), HAIR_B, 2048, 1024), (p, x, y) => {
    const violet = (x > 0.689 && x < 0.752) || x > 0.94;
    const l = luma(p) * 1.5 + 0.04;
    return [...(violet ? LILAC(l * 0.9 + 0.1 * y) : mix(SILVER(l + 0.12 * smooth(0.3, 0.7, y)), rgb("#c3aeea"), 0.55 * smooth(0.72, 1, y))), p[3]];
  });
  paint.hairBack = await paintOver(await encode(back), 2048, 1024, [strands(2048, 1024, 260, "#8d87b8", 0.45), "atop"], [strands(2048, 1024, 130, "#ffffff", 0.6, 150, 900) + gloss(2048, 520, 110, 22, 0.5), "atop"]);
  paint.hairFrontNormal = await png(sharp(await encode(await cut(A.image("Hair_00", "_BumpMap"), HAIR_A, 1024, 1024))).removeAlpha());
  paint.hairBackNormal = await png(sharp(await encode(await cut(B.image("Hair_00", "_BumpMap"), HAIR_B, 1024, 512))).removeAlpha());
}

const fair = (p) => mix(p, [244, 206, 197], 0.5);
const SCALP = rgb("#a39ec8");
{
  const skin = recolour(await cut(A.image("Face_00", "_MainTex"), SKIN_CROP, 2048, 2048), (p, x, y) => {
    const dark = y < 0.63 && abs(x - 0.5) > 0 ? 1 - smooth(0.42, 0.66, luma(p)) : 0;
    return [...mix(fair(p.slice(0, 3)), SCALP, dark), p[3]];
  });
  paint.face = await paintOver(await encode(skin), 2048, 2048, [`<defs>
    ${radialGradient("b", [[0, "#ff8596", 0.36], [0.5, "#ff93a0", 0.2], [1, "#ff9da8", 0]])}${radialGradient("l", [[0, "#e8606f", 0.75], [1, "#f0808c", 0]])}
    <filter id="f"><feGaussianBlur stdDeviation="22"/></filter></defs>
    <ellipse cx="348" cy="668" rx="104" ry="58" fill="url(#b)"/><ellipse cx="676" cy="668" rx="104" ry="58" fill="url(#b)"/>
    <path d="M190 300 Q512 210 834 300 L800 450 Q700 392 512 410 Q324 392 224 450Z" fill="#e9998a" fill-opacity=".34" filter="url(#f)"/><ellipse cx="512" cy="782" rx="62" ry="19" fill="url(#l)"/>
    ${[-26, -8, 10].map((d) => `<path d="M${352 + d} 690l14 -26M${672 + d} 690l14 -26" stroke="#f0707f" stroke-opacity=".4" stroke-width="2.6" stroke-linecap="round"/>`).join("")}`, "atop", "0 0 1024 1024"]);
  paint.faceNormal = await png(sharp(await encode(await cut(B.image("Face_00", "_BumpMap"), SKIN_CROP, 512, 512))).removeAlpha());
  paint.faceOutline = await png(sharp(await encode(await cut(B.image("Face_00", "_OutlineWidthTexture"), SKIN_CROP, 128, 128))).removeAlpha());
}
{
  const LASH = ramp([0, "#150c2c"], [0.25, "#2a1a4e"], [0.5, "#4b3177"], [0.8, "#9a74b4"]);
  const BROW = ramp([0.3, "#6d6592"], [0.6, "#8f88b4"], [0.9, "#a9a3c8"]);
  const parts = await cut(A.image("FaceMouth", "_MainTex"), FACE_PARTS, 1024, 2048);
  const lashes = await cut(B.image("FaceMouth", "_MainTex"), FACE_PARTS, 1024, 2048);
  lashes.data.copy(parts.data, 1024 * 1024 * 4, 1024 * 1024 * 4, 1024 * 1536 * 4);
  recolour(parts, (p, x, y) => {
    if (y < 0.25) return [...BROW(luma(p)), p[3]];
    if (y > 0.5 && y < 0.75) return [...LASH(luma(p) * 0.8), p[3]];
    if (y < 0.5) return [...mix(p.slice(0, 3), rgb("#f4f1ff"), 0.35), p[3]];
    return p;
  });
  paint.faceParts = await png(sharp(await encode(parts)));
}
{
  // The official iris keeps its drawing; only its light is remapped to violet.
  const VIOLET = ramp([0.1, "#170b36"], [0.22, "#2c1767"], [0.36, "#5a35bd"], [0.52, "#8d5cf2"], [0.68, "#c08bff"], [0.84, "#eac4ff"], [1, "#fff3ff"]);
  const eyes = recolour(await cut(B.image("EyeIris", "_MainTex"), EYES, 2048, 2048), (p, x, y) => (y < 0.45 ? [0, 0, 0, 0] : [...VIOLET(luma(p) * 0.98), p[3]]));
  paint.eyes = await paintOver(await encode(eyes), 2048, 2048, [[519, 1529].map((x) => `
    <ellipse cx="${x - 76}" cy="608" rx="66" ry="54" fill="#fff" transform="rotate(-24 ${x - 76} 608)"/><circle cx="${x + 82}" cy="762" r="30" fill="#fff" fill-opacity=".95"/><circle cx="${x + 6}" cy="556" r="16" fill="#fff" fill-opacity=".9"/>
    <path d="M${x - 88} 776q88 78 176 0q-88 44 -176 0Z" fill="#f6dcff" fill-opacity=".55"/>`).join("")]);
}

// Body skin, stockings and shorts, from the official fair body texture (2048 px for u 0..0.5, v 0.5..1).
const BODY_CROP = [0, 0.5, 0.5, 1];
{
  const image = await cut(A.image("Body_00", "_MainTex"), BODY_CROP, 2048, 2048);
  const legs = (x) => x < 0.241 || x > 0.759;
  const garment = (p, x, y) => (y < 0.44 && luma(p) < 0.8) || (legs(x) && y >= 0.485);
  const shade = recolour({ ...image, data: Buffer.from(image.data) }, (p) => [luma(p) * 255, 0, 0, 255]).data;
  await inpaint(image, garment, 6);
  const STOCKING = ramp([0.1, "#1d1748"], [0.2, "#2f2768"], [0.32, "#4c4192"], [0.48, "#8278c4"], [0.7, "#b9b2e6"]);
  const NAIL = ramp([0.2, "#8d75cf"], [0.6, "#c5b1f2"], [0.9, "#f3ecff"]);
  let i = 0;
  recolour(image, (p, x, y) => {
    const l = shade[i++ * 4] / 255;
    if (legs(x) && y >= 0.485) {
      const u = x < 0.5 ? x / 0.24 : (1 - x) / 0.24;
      if (y < 0.553) return [...rgb("#2a2160"), 255];
      if (y > 0.592) return [...STOCKING(l), 255];
      return [...mix(rgb("#fdeee4"), rgb("#f1c4b2"), 0.75 * abs(u - 0.62) ** 1.3 * 1.6), 255];
    }
    if (y > 0.775 && x > 0.355 && x < 0.645 && !(p[2] > p[0] && luma(p) > 0.3)) return [...(luma(p) < 0.6 ? SCALP : fair(p.slice(0, 3))), 255];
    if (y > 0.44 && y < 0.79 && x > 0.241 && x < 0.759 && !(y > 0.715 && (x < 0.32 || x > 0.68))) return [...STOCKING(l * 0.8), 255];
    if (y > 0.79 && p[2] > p[0]) return [...NAIL(l), 255];
    return [...fair(p.slice(0, 3)), 255];
  });
  const garter = (x0) => `<rect x="${x0}" y="1206" width="494" height="62" fill="#251d58"/>${goldLine(`M${x0} 1212H${x0 + 494}`, 9)}${goldLine(`M${x0} 1262H${x0 + 494}`, 6)}
    ${Array.from({ length: 9 }, (_, k) => snowflake(x0 + 30 + k * 54, 1238, 14, "#e9e4fb", 2.6)).join("")}`;
  paint.body = await paintOver(await encode(image), 2048, 2048, [`<defs>${linearGradient("c", [[0, "#e58f7c", 0.62], [0.55, "#ee9f8c", 0.34], [1, "#f3b09f", 0]])}<filter id="s"><feGaussianBlur stdDeviation="13"/></filter></defs>
    <path d="M860 0H1190V170Q1110 250 1024 262Q940 250 860 170Z" fill="url(#c)" filter="url(#s)"/>
    <path d="M936 300q44 26 70 24M1112 300q-44 26 -70 24" stroke="#e8a592" stroke-opacity=".7" stroke-width="7" fill="none" stroke-linecap="round"/>
    ${garter(0)}${garter(1554)}
    ${[0, 1554].map((x0) => `<path d="M${x0} 1128 ${"q13 24 26 0 ".repeat(19)}V1120H${x0}Z" fill="#2a2160"/>${goldLine(`M${x0} 1122H${x0 + 494}`, 6)}`).join("")}`]);
}

// ---- bodice, in a 1500 x 1778 space over the torso
{
  const top = "M606 250 C606 380 566 470 470 536 L345 596 L250 640 L20 655 V870 H1480 V655 L1250 640 L1155 596 L1030 536 C934 470 894 380 894 250 Q750 300 606 250Z";
  const corsetTop = "M20 742 L330 742 C440 742 480 812 592 824 C680 830 722 800 750 776 C778 800 820 830 908 824 C1020 812 1060 742 1170 742 L1480 742";
  const seams = [[590, 822, 640], [470, 780, 560], [910, 822, 860], [1030, 780, 940], [340, 744, 380], [1160, 744, 1120], [180, 744, 200], [1320, 744, 1300]];
  paint.bodice = await png(sharp(svg(1500, 1778, `<defs>
    <filter id="s8"><feGaussianBlur stdDeviation="9"/></filter><filter id="s20"><feGaussianBlur stdDeviation="22"/></filter>
    <clipPath id="top"><path d="${top}"/></clipPath><clipPath id="corset"><path d="${corsetTop} V1330 H20Z"/></clipPath>
    ${linearGradient("satin", [[0, "#191241"], [0.1, "#2a2163"], [0.21, "#4a3f98"], [0.27, "#2c2366"], [0.38, "#352b78"], [0.44, "#6a5fc0"], [0.5, "#40358a"], [0.56, "#6a5fc0"], [0.62, "#352b78"], [0.73, "#2c2366"], [0.79, "#4a3f98"], [0.9, "#2a2163"], [1, "#191241"]], 'x1="0" y1="0" x2="1" y2="0"')}
    ${linearGradient("down", [[0, "#0f0a30", 0.0], [0.5, "#0f0a30", 0.0], [1, "#0f0a30", 0.6]])}</defs>
    <path d="${top}" fill="${WHITE}"/>
    <g clip-path="url(#top)">
      <path d="M560 480 Q600 640 560 830 L340 830 L340 560Z M940 480 Q900 640 940 830 L1160 830 L1160 560Z" fill="#b8aed8" fill-opacity=".42" filter="url(#s20)"/>
      <path d="M600 800 Q750 700 900 800 L900 860 H600Z" fill="#8f83c0" fill-opacity=".6" filter="url(#s20)"/>
      <path d="M420 760 Q590 860 730 770 L730 850 H400Z M1080 760 Q910 860 770 770 L770 850 H1100Z" fill="#8f83c0" fill-opacity=".62" filter="url(#s8)"/>
      <path d="M735 300 L700 560 M765 300 L800 560 M690 320 Q640 470 560 600 M810 320 Q860 470 940 600 M720 620 Q650 690 560 700 M780 620 Q850 690 940 700" stroke="#a79bcd" stroke-opacity=".5" stroke-width="13" fill="none" filter="url(#s8)" stroke-linecap="round"/>
      <path d="M660 330 Q610 520 610 700 M840 330 Q890 520 890 700" stroke="#ffffff" stroke-width="26" stroke-opacity=".95" fill="none" filter="url(#s8)"/>
      <path d="M690 262 L716 800 H784 L810 262Z" fill="#e4dcf4"/>
      <path d="M690 262 L716 800 M810 262 L784 800" stroke="${INDIGO}" stroke-width="9" fill="none"/>${goldLine("M682 262 L707 800", 6)}${goldLine("M818 262 L793 800", 6)}
      ${[470, 540, 610, 680, 745].map((y) => `<circle cx="750" cy="${y}" r="12" fill="${GOLD_DARK}"/><circle cx="750" cy="${y}" r="9.5" fill="${GOLD}"/><circle cx="747" cy="${y - 3}" r="3.4" fill="#fff3cf"/>`).join("")}
      <path d="M606 250 C606 380 566 470 470 536 L345 596 L250 640 L20 655 M894 250 C894 380 934 470 1030 536 L1155 596 L1250 640 L1480 655" fill="none" stroke="${INDIGO}" stroke-width="58"/>
    </g>
    ${goldLine("M577 250 C577 366 545 446 456 507", 0.01)}
    <g clip-path="url(#top)">${goldLine("M636 268 C634 396 590 494 486 562 L357 624 L256 670 L20 686", 8)}${goldLine("M864 268 C866 396 910 494 1014 562 L1143 624 L1244 670 L1480 686", 8)}</g>
    <g clip-path="url(#corset)"><rect x="0" y="700" width="1500" height="640" fill="url(#satin)"/><rect x="0" y="700" width="1500" height="640" fill="url(#down)"/>
      ${seams.map(([x, y, b]) => `<path d="M${x} ${y} Q${(x + b) / 2 + (x < 750 ? 26 : -26)} 960 ${b} 1330" stroke="#120c38" stroke-width="9" fill="none"/><path d="M${x + 9} ${y} Q${(x + b) / 2 + (x < 750 ? 35 : -17)} 960 ${b + 9} 1330" stroke="#8a80d8" stroke-opacity=".7" stroke-width="4" fill="none"/>`).join("")}
      <path d="M700 780 L712 1330 H788 L800 780 L750 760Z" fill="#efeaf8"/><path d="M700 790 L712 1330 M800 790 L788 1330" stroke="#0f0a30" stroke-width="8"/>
      ${Array.from({ length: 6 }, (_, k) => { const y = 838 + k * 62; return `<path d="M700 ${y} L798 ${y + 58} M800 ${y} L702 ${y + 58}" stroke="#4a3f98" stroke-width="13" stroke-linecap="round"/><path d="M700 ${y} L798 ${y + 58} M800 ${y} L702 ${y + 58}" stroke="#d8cdf6" stroke-width="7" stroke-linecap="round"/><circle cx="696" cy="${y}" r="9" fill="${GOLD}" stroke="${GOLD_DARK}" stroke-width="3"/><circle cx="804" cy="${y}" r="9" fill="${GOLD}" stroke="${GOLD_DARK}" stroke-width="3"/>`; }).join("")}
      ${[[560, 940], [940, 940], [250, 930], [1250, 930]].map(([x, y]) => snowflake(x, y, 34, GOLD, 4.5)).join("")}
    </g>
    ${goldLine(corsetTop, 13)}
    ${[["M592 186 Q750 250 908 186 L904 262 Q750 318 596 262Z", "M594 192 Q750 256 906 192", "M597 256 Q750 312 903 256"], ["M0 238 L176 250 L172 326 L0 326Z", "M0 245 L175 257", "M0 319 L172 319"], ["M1500 238 L1324 250 L1328 326 L1500 326Z", "M1500 245 L1325 257", "M1500 319 L1328 319"]]
      .map(([shape, a, b]) => `<path d="${shape}" fill="${INDIGO}"/>${goldLine(a, 9)}${goldLine(b, 9)}`).join("")}`)));
}

// ---- cloth taken from the official folds
const WHITE_CLOTH = ramp([0.3, "#7f75b0"], [0.5, "#aaa1d0"], [0.64, "#d2cce7"], [0.76, "#e4e0f0"], [0.9, "#f1eef7"]);
const INDIGO_CLOTH = ramp([0.35, "#120c38"], [0.55, "#231b59"], [0.72, "#3a3083"], [0.84, "#5c51ad"], [0.95, "#8077cf"]);
{
  // The pleats left of the belt strap, tiled around the waist.
  const piece = await cut(B.image("Shoes_01", "_MainTex"), [0.501, 0.4255, 0.6105, 0.4975], 576, 640);
  const tile = async (colour) => {
    const wide = recolour({ ...piece, data: Buffer.from(piece.data) }, (p) => [...colour(p[3] < 128 ? 0.6 : luma(p)), 255]);
    const seamless = { w: 512, h: 640, data: Buffer.alloc(512 * 640 * 4, 255) };
    for (let y = 0; y < 640; y++) for (let x = 0; x < 512; x++) for (let k = 0; k < 3; k++) {
      const here = wide.data[(y * 576 + x) * 4 + k];
      seamless.data[(y * 512 + x) * 4 + k] = x < 64 ? lerp(wide.data[(y * 576 + x + 512) * 4 + k], here, x / 64) : here;
    }
    const tinted = await encode(seamless);
    return sharp({ create: { width: 2048, height: 640, channels: 4, background: "#000" } }).composite([0, 1, 2, 3].map((k) => ({ input: tinted, left: k * 512, top: 0 }))).png().toBuffer();
  };
  const W = 2048;
  const scallop = (y, count, depth, bottom) => `<path d="M0 ${bottom} V${y} ${`q${W / count / 2} ${depth} ${W / count} 0 `.repeat(count)} V${bottom}Z"/>`;
  const flakes = (y, r, count, colour) => Array.from({ length: count }, (_, k) => snowflake((k + 0.5) * (W / count), y, k % 2 ? r * 0.6 : r, colour)).join("");
  const shadow = `<defs>${linearGradient("w", [[0, "#2b2160", 0.7], [0.12, "#4a3f98", 0.28], [0.3, "#4a3f98", 0]])}</defs><rect width="${W}" height="640" fill="url(#w)"/>`;
  paint.whiteSkirt = await paintOver(await tile((l) => WHITE_CLOTH(l * 1.02)), W, 640, [`${shadow}
    <rect y="548" width="${W}" height="92" fill="${INDIGO}"/><rect y="548" width="${W}" height="92" fill="#6a5fc0" fill-opacity=".25"/>${goldLine(`M0 548H${W}`, 9)}${goldLine(`M0 524H${W}`, 4)}${flakes(594, 30, 40, "#efe9ff")}${goldLine(`M0 631H${W}`, 7)}`]);
  const frill = await paintOver(await tile((l) => INDIGO_CLOTH(l)), W, 640, [`${shadow}<rect y="566" width="${W}" height="8" fill="#b7a5ea"/>
    ${Array.from({ length: 68 }, (_, k) => `<circle cx="${(k + 0.5) * (W / 68)}" cy="598" r="6.5" fill="#d9cdf7"/>`).join("")}`]);
  paint.frillSkirt = await paintOver(frill, W, 640, [scallop(612, 68, 38, 645), "dest-out"]);

  const long = await sharp(await tile((l) => WHITE_CLOTH(l * 1.02))).extract({ left: 0, top: 60, width: 1024, height: 540 }).resize(1024, 1024, { fit: "fill" }).png().toBuffer();
  const edge = "M14 0 V842 Q30 900 150 936 Q512 1040 874 936 Q994 900 1010 842 V0";
  const border = (d, width) => `<path d="${d}" fill="none" stroke="${INDIGO}" stroke-width="${width}"/>`;
  const outside = `M0 0V1024H1024V0H1010V842Q994 900 874 936Q512 1040 150 936Q30 900 14 842V0Z`;
  const trail = Array.from({ length: 13 }, (_, k) => { const t = (k + 0.5) / 13; return snowflake(60 + t * 904, 818 + 82 * sin(t * PI), k % 2 ? 17 : 30, GOLD, 3.4); }).join("");
  paint.tail = await paintOver(await paintOver(long, 1024, 1024, [`<defs>${linearGradient("v", [[0, "#3b3180", 0.55], [0.1, "#5b4fa5", 0.15], [0.35, "#5b4fa5", 0], [0.6, "#8f7bd0", 0], [1, "#8f7bd0", 0.42]])}</defs><rect width="1024" height="1024" fill="url(#v)"/>
    ${border(edge, 74)}${goldLine("M56 0 V824 Q72 868 176 896 Q512 990 848 896 Q952 868 968 824 V0", 8)}${trail}`]), 1024, 1024, [`<path d="${outside}"/>`, "dest-out"]);
  const lining = await sharp(await tile((l) => INDIGO_CLOTH(l * 0.95))).extract({ left: 0, top: 60, width: 1024, height: 540 }).resize(512, 512, { fit: "fill" }).png().toBuffer();
  paint.lining = await paintOver(lining, 512, 512, [`<path d="${outside}"/>`, "dest-out", "0 0 1024 1024"]);
}
{
  const SATIN = ramp([0, "#130d3a"], [0.12, "#221a58"], [0.26, "#4a3f98"], [0.42, "#7d72bd"], [0.58, "#b3abd8"], [0.72, "#dcd7ed"], [0.84, "#eae6f4"], [0.95, "#f6f4fb"]);
  const image = recolour(await cut(B.image("Shoes_01", "_MainTex"), SLEEVES, 2048, 450), (p) => [...SATIN(luma(p)), p[3]]);
  const half = `<rect x="0" y="-10" width="162" height="440" fill="${INDIGO}"/><rect x="0" y="-10" width="162" height="440" fill="#6a5fc0" fill-opacity=".22"/>${goldLine("M162 -10V430", 8)}${goldLine("M176 -10V430", 3.5)}${goldLine("M99 -10V430", 7)}
    ${Array.from({ length: 9 }, (_, k) => snowflake(131, 26 + k * 46, k % 2 ? 11 : 18, "#efe9ff", 2.6)).join("")}
    <rect x="566" y="-10" width="60" height="440" fill="${INDIGO}"/>${goldLine("M566 -10V430", 7)}${goldLine("M622 -10V430", 7)}`;
  paint.sleeves = await paintOver(await paintOver(await encode(image), 2048, 450, [`${half}<g transform="translate(1900 0) scale(-1 1)">${half}</g>`, "over", "0 0 1900 418"]), 2048, 450, [`<rect x="626" y="-5" width="648" height="430"/>`, "dest-out", "0 0 1900 418"]);
}
paint.belt = await png(sharp(svg(1024, 128, `<defs>${linearGradient("g", [[0, "#1a1348"], [0.35, "#4a3f98"], [0.6, "#30276e"], [1, "#150f3e"]])}</defs><rect width="1024" height="128" fill="url(#g)"/>
  ${goldLine("M0 12H1024", 13)}${goldLine("M0 114H1024", 13)}${Array.from({ length: 24 }, (_, k) => `<path d="M${k * 42.7 + 21} 42l14 21l-14 21l-14 -21Z" fill="${GOLD}" stroke="${GOLD_DARK}" stroke-width="3"/>`).join("")}`)));

// ---- boots
{
  const image = recolour(await cut(B.image("Shoes_01", "_MainTex"), SHOES, 1024, 888), (p) => {
    const l = luma(p);
    return [...ramp([0, "#8d84bb"], [0.3, "#cfc8e6"], [0.6, "#e9e5f4"], [1, "#fbf9ff"])(l), 255];
  });
  const upper = "M262 250 L392 372 L572 372 L702 250 L860 345 L640 720 Q484 860 322 720 L110 345Z";
  paint.shoes = await paintOver(await encode(image), 1024, 888, [`<defs>${linearGradient("u", [[0, "#dcd6ee"], [0.4, "#f8f6fc"], [0.75, "#efebf7"], [1, "#c9c1e2"]])}<filter id="s"><feGaussianBlur stdDeviation="9"/></filter></defs>
    <rect width="1000" height="82" fill="${INDIGO}"/><path d="M240 82H760V320H240Z" fill="${INDIGO}" fill-opacity=".9"/>
    <path d="M0 330 L130 262 L484 700 L840 262 L1000 330 V867 H0Z" fill="${INDIGO}"/><path d="M92 420 L470 838 M876 420 L498 838" stroke="#6a5fc0" stroke-width="16"/>
    <path d="${upper}" fill="url(#u)"/>
    <path d="M330 440 Q400 620 484 680 Q568 620 640 440" stroke="#a79bcd" stroke-width="20" stroke-opacity=".6" fill="none" filter="url(#s)"/>
    <path d="M362 700 Q484 560 606 700 Q484 820 362 700Z" fill="${INDIGO}"/>${goldLine("M352 706 Q484 552 616 706", 9)}
    <path d="M392 372 L420 610 M572 372 L546 610" stroke="#8f83c0" stroke-width="5" fill="none"/>
    ${goldLine("M150 350 L352 716 Q484 822 616 716 L820 350", 9)}
    ${[420, 480, 540].map((y) => `<path d="M${392 + (y - 372) * 0.1} ${y} Q484 ${y + 26} ${574 - (y - 372) * 0.1} ${y}" stroke="${INDIGO}" stroke-width="20" fill="none"/><circle cx="484" cy="${y + 13}" r="10" fill="${GOLD}" stroke="${GOLD_DARK}" stroke-width="3"/>`).join("")}`, "over", "0 0 1000 867"]);
  paint.shaft = await png(sharp(svg(512, 512, `<defs>${linearGradient("b", [[0, "#b1a7d3"], [0.2, "#e6e1f2"], [0.42, "#f7f5fb"], [0.6, "#ece8f6"], [0.74, "#fdfcff"], [0.9, "#e2dcf0"], [1, "#b1a7d3"]], 'x1="0" y1="0" x2="1" y2="0"')}
    <clipPath id="c"><path d="M0 84 Q250 84 330 60 L384 120 L438 60 Q480 84 512 84 V512 H0Z"/></clipPath><filter id="s"><feGaussianBlur stdDeviation="7"/></filter></defs>
    <g clip-path="url(#c)"><rect width="512" height="512" fill="url(#b)"/>
    <path d="M60 330 Q200 372 340 318 M80 400 Q220 440 350 386 M430 330 Q470 350 512 340" stroke="#9c90c8" stroke-width="12" stroke-opacity=".6" fill="none" filter="url(#s)"/>
    <path d="M0 84 Q250 84 330 60 L384 120 L438 60 Q480 84 512 84" fill="none" stroke="${INDIGO}" stroke-width="96"/>${goldLine("M0 134 Q250 134 322 114 L384 180 L446 114 Q480 134 512 134", 9)}${goldLine("M0 90 Q250 90 330 66 L384 126 L438 66 Q480 90 512 90", 9)}
    ${[230, 285, 340, 395].map((y) => `<path d="M352 ${y} L416 ${y + 40} M416 ${y} L352 ${y + 40}" stroke="${INDIGO}" stroke-width="8"/><circle cx="350" cy="${y}" r="7" fill="${GOLD}"/><circle cx="418" cy="${y}" r="7" fill="${GOLD}"/>`).join("")}
    <rect y="440" width="512" height="80" fill="${INDIGO}"/>${goldLine("M0 440H512", 9)}</g>`)));
}
{
  const box = (x, y, w, h, content) => `<svg x="${x}" y="${y}" width="${w}" height="${h}" viewBox="0 0 100 100" preserveAspectRatio="none">${content}</svg>`;
  paint.small = await png(sharp(svg(1024, 1024, `<defs>
    ${linearGradient("loop", [[0, "#120c38"], [0.22, "#33297a"], [0.55, "#6458b8"], [0.8, "#3f3489"], [1, "#2a2164"]], 'x1="0" y1="0" x2="1" y2="0"')}
    ${linearGradient("tail", [[0, "#1d1550"], [0.4, "#4e43a0"], [1, "#2f2670"]])}
    ${radialGradient("gem", [[0, "#f3dcff"], [0.3, "#a56bff"], [0.7, "#5a27c4"], [1, "#2a0f72"]], 'cx=".4" cy=".32" r=".75"')}
    ${radialGradient("gold", [[0, "#fff4c9"], [0.4, "#e8bf66"], [0.8, "#a8742c"], [1, "#6f4a18"]], 'cx=".4" cy=".32" r=".75"')}
    ${linearGradient("petal", [[0, "#7a5fd0"], [0.28, "#c9b6fb"], [0.6, "#ffffff"], [1, "#fbf8ff"]])}${linearGradient("inner", [[0, "#5b3fb8"], [0.45, "#b69df5"], [1, "#efe6ff"]])}
    ${linearGradient("leaf", [[0, "#2f5f63"], [1, "#a5d3c6"]])}${radialGradient("disc", [[0, "#fff8d8"], [0.6, "#f4cf6e"], [1, "#b57f2b"]])}</defs>
    ${box(0, 0, 512, 512, `<rect width="100" height="100" fill="url(#loop)"/><path d="M0 50 Q30 40 62 26 M0 52 Q34 58 70 74 M0 48 Q24 30 44 12 M0 54 Q24 70 44 90" stroke="#0f0a30" stroke-opacity=".6" stroke-width="2.4" fill="none"/><path d="M4 46 Q34 38 72 40" stroke="#a79df0" stroke-opacity=".7" stroke-width="3" fill="none"/>`)}
    <path d="M10 10H504V502H10" fill="none" stroke="${GOLD_DARK}" stroke-width="18"/><path d="M10 10H504V502H10" fill="none" stroke="${GOLD}" stroke-width="11"/>
    <rect x="512" width="256" height="512" fill="url(#tail)"/><path d="M590 0 Q570 260 600 512 M690 0 Q710 260 680 512" stroke="#120c38" stroke-opacity=".5" stroke-width="9" fill="none"/><path d="M526 0V500H754V0" fill="none" stroke="${GOLD_DARK}" stroke-width="18"/><path d="M526 0V500H754V0" fill="none" stroke="${GOLD}" stroke-width="11"/>
    ${box(768, 0, 256, 256, `<rect width="100" height="100" fill="url(#loop)"/><path d="M30 0Q44 50 30 100M66 0Q54 50 66 100" stroke="#120c38" stroke-width="4" fill="none"/>`)}
    ${box(768, 256, 256, 256, `<rect width="100" height="100" fill="url(#gem)"/><path d="M50 12L74 34L68 72L50 88L32 72L26 34Z M26 34H74 M32 72L50 34L68 72" fill="none" stroke="#e7cfff" stroke-opacity=".55" stroke-width="2.4"/><ellipse cx="38" cy="30" rx="11" ry="7" fill="#fff" transform="rotate(-30 38 30)"/>`)}
    ${box(0, 512, 256, 512, `<rect width="100" height="100" fill="url(#petal)"/><path d="M50 0V88M50 8Q24 40 26 84M50 8Q76 40 74 84" stroke="#9a83dd" stroke-opacity=".5" stroke-width="1.8" fill="none"/>`)}
    ${box(256, 512, 256, 512, `<rect width="100" height="100" fill="url(#inner)"/><path d="M50 0V84" stroke="#6b50c4" stroke-opacity=".6" stroke-width="2.4"/>`)}
    ${box(512, 512, 256, 512, `<rect width="100" height="100" fill="url(#leaf)"/><path d="M50 0V96" stroke="#dff3ec" stroke-width="2.4"/>`)}
    ${box(768, 512, 256, 256, `<rect width="100" height="100" fill="url(#disc)"/>`)}
    ${box(768, 768, 256, 256, `<rect width="100" height="100" fill="url(#gold)"/>${Array.from({ length: 16 }, (_, k) => `<circle cx="${50 + 43 * cos(k * PI / 8)}" cy="${50 + 43 * sin(k * PI / 8)}" r="4.6" fill="#fff0bd" stroke="#7a5220" stroke-width="1.4"/>`).join("")}`)}`)));
}

// ---------------------------------------------------------------- materials
const linear = (hex) => rgb(hex).map((c) => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
const textures = Object.keys(paint);
const texture = (name) => ({ index: textures.indexOf(name) });
function material(name, map, { alpha = "MASK", shade = "#d9d0ea", twoSided = true, outline = 0, outlineColour = "#3d2f63", outlineMap, normal, queue = 0, shift = -0.05, toony = 0.6 } = {}) {
  return {
    name,
    alphaMode: alpha,
    ...(alpha === "MASK" && { alphaCutoff: 0.5 }),
    doubleSided: twoSided,
    pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], baseColorTexture: texture(map), metallicFactor: 0, roughnessFactor: 0.9 },
    ...(normal && { normalTexture: { ...texture(normal), scale: 1 } }),
    emissiveFactor: [0, 0, 0],
    extensions: {
      KHR_materials_unlit: {},
      VRMC_materials_mtoon: {
        specVersion: "1.0",
        transparentWithZWrite: false,
        renderQueueOffsetNumber: queue,
        shadeColorFactor: linear(shade),
        shadeMultiplyTexture: texture(map),
        shadingShiftFactor: shift,
        shadingToonyFactor: toony,
        giEqualizationFactor: 0.9,
        outlineWidthMode: outline ? "worldCoordinates" : "none",
        ...(outline && { outlineWidthFactor: outline, outlineColorFactor: linear(outlineColour), outlineLightingMixFactor: 1, ...(outlineMap && { outlineWidthMultiplyTexture: texture(outlineMap) }) }),
      },
    },
  };
}
const SKIN = { shade: "#f6cfc8", outlineColour: "#7a4034", shift: 0.15, twoSided: false };
const CLOTH = { outline: 0.0009, outlineColour: "#1d1645", shift: 0.05, toony: 0.7, shade: "#cfc6e8" };
const HAIR = { shade: "#cbc4e6", outline: 0.0007, outlineColour: "#4a4378", shift: -0.05, toony: 0.5 };
const shared = {
  faceParts: material("FaceParts", "faceParts", { twoSided: false, shade: "#f3e6ee" }),
  iris: material("Iris", "eyes", { alpha: "BLEND", twoSided: false, shade: "#ffffff", queue: -2 }),
  shine: material("EyeHighlight", "eyes", { alpha: "BLEND", shade: "#ffffff", queue: -1 }),
  lids: material("LashAndBrow", "faceParts", { alpha: "BLEND", shade: "#ffffff" }),
  face: material("Face", "face", { ...SKIN, normal: "faceNormal", outline: 0.0008, outlineMap: "faceOutline" }),
  body: material("Body", "body", { ...SKIN, outline: 0.0009 }),
  bodice: material("Bodice", "bodice", CLOTH),
  frillSkirt: material("FrillSkirt", "frillSkirt", CLOTH),
  whiteSkirt: material("WhiteSkirt", "whiteSkirt", CLOTH),
  tail: material("BackPanel", "tail", { ...CLOTH, twoSided: false }),
  lining: material("BackPanelLining", "lining", { ...CLOTH, twoSided: false, outline: 0 }),
  belt: material("Belt", "belt", CLOTH),
  sleeves: material("Sleeves", "sleeves", CLOTH),
  shoes: material("Shoes", "shoes", CLOTH),
  shaft: material("BootShaft", "shaft", CLOTH),
  small: material("RibbonAndFlower", "small", { ...CLOTH, outline: 0.0005 }),
  hairFront: material("HairFront", "hairFront", { ...HAIR, normal: "hairFrontNormal" }),
  hairBack: material("HairBack", "hairBack", { ...HAIR, normal: "hairBackNormal" }),
};
const wear = (parts, name) => [parts].flat().map((p) => ({ ...p, material: name }));
const meshes = [
  { name: "Face", parts: [
    ...wear(crop(face.parts, FACE_PARTS), "faceParts"), ...wear(crop(face.skin, SKIN_CROP), "face"), ...wear(crop(face.iris, EYES), "iris"),
    ...wear(crop(face.shine, EYES), "shine"),
    ...wear(Object.entries(face).filter(([key]) => key.startsWith("lid")).map(([, p]) => crop(p, FACE_PARTS)), "lids"),
  ] },
  { name: "Body", parts: [
    ...wear(crop(body, BODY_CROP), "body"), ...wear(bodice, "bodice"), ...wear(frillSkirt, "frillSkirt"), ...wear(whiteSkirt, "whiteSkirt"),
    ...wear(tailOuter, "tail"), ...wear(tailInner, "lining"), ...wear(belt, "belt"), ...wear(sleeves, "sleeves"), ...wear(shoes, "shoes"),
    ...wear(shafts, "shaft"), ...wear(small, "small"),
  ] },
  { name: "Hair", parts: [...wear(frontHair.map((p) => crop(p, HAIR_A)), "hairFront"), ...wear(backHair.map((p) => crop(p, HAIR_B)), "hairBack")] },
];

// ---------------------------------------------------------------- writing
const materials = [];
const materialIndex = (m) => {
  const found = typeof m === "string" ? shared[m] : m;
  if (!materials.includes(found)) materials.push(found);
  return materials.indexOf(found);
};
const views = [];
const chunks = [];
const accessors = [];
let binLength = 0;
const addView = (typed, target) => {
  const bytes = Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength);
  const padded = Buffer.alloc(Math.ceil(bytes.length / 4) * 4);
  bytes.copy(padded);
  views.push({ buffer: 0, byteOffset: binLength, byteLength: bytes.length, ...(target && { target }) });
  chunks.push(padded);
  binLength += padded.length;
  return views.length - 1;
};
const range = (rows) => ({ min: [0, 1, 2].map((k) => rows.reduce((m, r) => min(m, Math.fround(r[k])), Infinity)), max: [0, 1, 2].map((k) => rows.reduce((m, r) => max(m, Math.fround(r[k])), -Infinity)) });
const floats = (rows, type, bounds) => accessors.push({
  bufferView: addView(Float32Array.from(rows.flat()), 34962), componentType: 5126, count: rows.length, type, ...(bounds && range(rows)),
}) - 1;
const sparse = (rows, bounds) => {
  const moved = rows.flatMap((r, i) => (hypot(...r) > 1e-6 ? [i] : []));
  const kept = rows.map((r) => (hypot(...r) > 1e-6 ? r : [0, 0, 0]));
  return accessors.push({
    componentType: 5126, count: rows.length, type: "VEC3", ...(bounds && range(kept)),
    ...(moved.length && { sparse: {
      count: moved.length,
      indices: { bufferView: addView(Uint16Array.from(moved)), componentType: 5123 },
      values: { bufferView: addView(Float32Array.from(moved.flatMap((i) => rows[i]))) },
    } }),
  }) - 1;
};

// Parts with the same material become one primitive.
function merge(parts) {
  const groups = new Map();
  for (const p of parts) {
    const key = materialIndex(p.material);
    const g = groups.get(key) ?? { pos: [], nor: [], uv: [], skin: [], idx: [], targets: p.targets?.map(() => ({ pos: [], nor: [] })) };
    groups.set(key, g);
    // Drop vertices no triangle uses, so that hidden leftovers do not widen the bounds.
    const used = [...new Set(p.idx)];
    const remap = new Map(used.map((v, i) => [v, g.pos.length + i]));
    for (const v of used) {
      g.pos.push(p.pos[v]); g.nor.push(p.nor[v]); g.uv.push(p.uv[v]); g.skin.push(p.skin[v]);
      g.targets?.forEach((t, k) => { t.pos.push(p.targets[k].pos[v]); t.nor.push(p.targets[k].nor[v]); });
    }
    for (const v of p.idx) g.idx.push(remap.get(v));
  }
  return groups;
}

const names = [...bones.keys()];
const nodes = names.map((name) => {
  const { parent, at: where } = bones.get(name);
  const children = names.flatMap((other, i) => (bones.get(other).parent === name ? [i] : []));
  return { name, translation: parent ? sub(where, bones.get(parent).at) : where, ...(children.length && { children }) };
});
const roots = names.flatMap((name, i) => (bones.get(name).parent ? [] : [i]));
const skins = [];
const outMeshes = [];
const meshNodes = [];
for (const { name, parts } of meshes) {
  const groups = merge(parts);
  const joints = [...new Set([...groups.values()].flatMap((g) => g.skin.flat().map(([joint]) => joint)))];
  const slot = new Map(joints.map((joint, i) => [joint, i]));
  const primitives = [...groups].map(([materialSlot, g]) => ({
    mode: 4,
    material: materialSlot,
    indices: accessors.push({ bufferView: addView(Uint16Array.from(g.idx), 34963), componentType: 5123, count: g.idx.length, type: "SCALAR" }) - 1,
    attributes: {
      POSITION: floats(g.pos, "VEC3", true),
      NORMAL: floats(g.nor.map(unit), "VEC3"),
      TEXCOORD_0: floats(g.uv, "VEC2"),
      JOINTS_0: accessors.push({ bufferView: addView(Uint16Array.from(g.skin.flatMap((s) => [0, 1, 2, 3].map((k) => (s[k] ? slot.get(s[k][0]) : 0)))), 34962), componentType: 5123, count: g.pos.length, type: "VEC4" }) - 1,
      WEIGHTS_0: floats(g.skin.map((s) => { const sum = s.reduce((t, [, w]) => t + w, 0); return [0, 1, 2, 3].map((k) => (s[k]?.[1] ?? 0) / sum); }), "VEC4"),
    },
    ...(g.targets && { targets: g.targets.map((t) => ({ POSITION: sparse(t.pos, true), NORMAL: sparse(t.nor) })) }),
  }));
  if ([...groups.values()].some((g) => g.pos.length > 65535)) throw new Error(`${name}: too many vertices for 16-bit indices`);
  outMeshes.push({ name, primitives, ...(name === "Face" && { extras: { targetNames } }) });
  skins.push({
    joints: joints.map((joint) => names.indexOf(joint)),
    skeleton: names.indexOf("Root"),
    inverseBindMatrices: accessors.push({ bufferView: addView(Float32Array.from(joints.flatMap((joint) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ...mul(at(joint), -1).map((x) => x + 0), 1]))), componentType: 5126, count: joints.length, type: "MAT4" }) - 1,
  });
  meshNodes.push(nodes.push({ name: `${name}Mesh`, mesh: outMeshes.length - 1, skin: skins.length - 1 }) - 1);
  console.log(`${name}: ${[...groups.values()].reduce((s, g) => s + g.pos.length, 0)} vertices, ${[...groups.values()].reduce((s, g) => s + g.idx.length / 3, 0)} triangles, ${joints.length} joints`);
}

const source = B.json.extensions.VRMC_vrm;
const nodeOf = (index) => names.indexOf(B.json.nodes[index].name);
const colliders = B.json.extensions.VRMC_springBone.colliders.map((c) => ({ ...c, node: nodeOf(c.node) }));
const groupsSource = B.json.extensions.VRMC_springBone.colliderGroups;
const colliderGroups = [
  { name: "upper", colliders: groupsSource.filter((g) => !/Leg/.test(g.name)).flatMap((g) => g.colliders) },
  { name: "legs", colliders: groupsSource.filter((g) => /Leg/.test(g.name)).flatMap((g) => g.colliders) },
];
for (const s of ["L", "R"]) {
  const [knee, foot] = [`J_Bip_${s}_LowerLeg`, `J_Bip_${s}_Foot`];
  colliderGroups[1].colliders.push(colliders.push({ node: names.indexOf(knee), shape: { capsule: { offset: [0, 0, 0], radius: 0.055, tail: sub(at(foot), at(knee)) } } }) - 1);
}
const groupIndex = { upper: 0, legs: 1 };

const vrm = {
  specVersion: "1.0",
  meta: {
    ...source.meta,
    name: "Neve",
    version: "2.0",
    authors: ["pi-avatar", "VRoid Project"],
    references: ["AvatarSample_A", "AvatarSample_B"],
  },
  humanoid: { humanBones: Object.fromEntries(Object.entries(source.humanoid.humanBones).map(([name, { node }]) => [name, { node: nodeOf(node) }])) },
  firstPerson: { meshAnnotations: meshNodes.map((node) => ({ node, type: "auto" })) },
  lookAt: source.lookAt,
  expressions: { preset: Object.fromEntries(Object.entries(source.expressions.preset).map(([name, e]) => [name, {
    ...e,
    morphTargetBinds: e.morphTargetBinds.map((bind) => ({ ...bind, node: meshNodes[0] })),
  }])) },
};

const images = textures.map((name) => ({ name, mimeType: "image/png", bufferView: addView(paint[name]) }));
const json = Buffer.from(JSON.stringify({
  asset: { version: "2.0", generator: "pi-avatar build-neve" },
  extensionsUsed: ["VRMC_vrm", "VRMC_springBone", "VRMC_materials_mtoon", "KHR_materials_unlit"],
  scene: 0,
  scenes: [{ nodes: [...roots, ...meshNodes] }],
  nodes, meshes: outMeshes, skins, materials, images,
  textures: images.map((_, i) => ({ sampler: 0, source: i })),
  samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }],
  accessors, bufferViews: views, buffers: [{ byteLength: binLength }],
  extensions: {
    VRMC_vrm: vrm,
    VRMC_springBone: {
      specVersion: "1.0", colliders, colliderGroups,
      springs: springs.map((s) => ({
        name: s.name,
        joints: s.joints.map((j) => ({ ...j, node: names.indexOf(j.node) })),
        ...(s.colliderGroups?.length && { colliderGroups: s.colliderGroups.map((g) => groupIndex[g]) }),
        center: names.indexOf("Root"),
      })),
    },
  },
}));
const jsonChunk = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, " ")]);
const header = Buffer.alloc(20);
header.write("glTF", 0, "latin1");
header.writeUInt32LE(2, 4);
header.writeUInt32LE(28 + jsonChunk.length + binLength, 8);
header.writeUInt32LE(jsonChunk.length, 12);
header.write("JSON", 16, "latin1");
const binHeader = Buffer.alloc(8);
binHeader.writeUInt32LE(binLength, 0);
binHeader.write("BIN\0", 4, "latin1");
fs.writeFileSync(output, Buffer.concat([header, jsonChunk, binHeader, ...chunks]));
console.log(`${output}: ${(fs.statSync(output).size / 1e6).toFixed(2)} MB, ${materials.length} materials, ${springs.length} springs`);
