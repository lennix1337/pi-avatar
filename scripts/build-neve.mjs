// Builds models/neve.vrm from two official VRoid Studio sample models plus geometry and paint made here.
//
//   npm i --prefix <temp dir> sharp
//   SHARP_FROM=<temp dir> node scripts/build-neve.mjs <AvatarSample_A.vrm> <AvatarSample_B.vrm> <out.vrm>
//
// AvatarSample_B gives the skeleton, face, body, back hair and shoes; AvatarSample_A gives the
// front hair and the fair skin. The outfit, plait, hair ornaments and ears are made here, and every texture is repainted.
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
// Only the fringe and the front locks keep their own bones; the layers behind follow the long hair under them.
const swings = (chain) => chain === "01" || isFront(chain);
const chainOf = (name) => /^J_Sec_Hair\d_(\d\d)/.exec(name)?.[1];
A.json.nodes.forEach((node, i) => {
  const chain = chainOf(node.name);
  if (!chain || !swings(chain)) return;
  const parent = A.json.nodes[A.parent[i]].name;
  bone(`A_${node.name}`, parent === HEAD ? HEAD : `A_${parent}`, frontWarp(A.world(i), chain));
});
for (const s of springsOf(A)) {
  if (s.name !== "Hair" || !swings(chainOf(s.joints[0].node))) continue;
  springs.push({ name: "Hair", colliderGroups: ["upper"], joints: s.joints.map((j) => ({ ...j, node: `A_${j.node}`, ...(j.hitRadius && { hitRadius: min(j.hitRadius, 0.02) }) })) });
}

const frontPieces = pieces(partOf(A, /Hair_00/)).map((piece) => {
  const chains = {};
  for (const [name, w] of piece.skin.flat()) if (chainOf(name)) chains[chainOf(name)] = (chains[chainOf(name)] ?? 0) + w;
  const chain = Object.entries(chains).sort((a, b) => b[1] - a[1])[0]?.[0] ?? "01";
  return { ...piece, chain };
});
// The vertices of a lock, root to tip, in rows across it.
const rowsOf = (piece) => {
  const [top, bottom] = piece.v;
  const rows = new Map();
  piece.uv.forEach(([, v], i) => { const key = round(((v - top) / (bottom - top)) * 24); rows.set(key, [...(rows.get(key) ?? []), i]); });
  return [...rows].sort((a, b) => a[0] - b[0]).map(([, row]) => row);
};
// Locks taper towards the tip around their own centre line.
const taper = (piece, from) => {
  const pos = [...piece.pos];
  for (const row of rowsOf(piece)) {
    const [top, bottom] = piece.v;
    const keep = Math.sqrt(1 - 0.93 * clamp(((piece.uv[row[0]][1] - top) / (bottom - top) - from) / (1 - from)) ** 2);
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
  skin: piece.skin.map((s) => s.map(([name, w]) => [chainOf(name) ? (swings(chainOf(name)) ? `A_${name}` : HEAD) : name, w])),
}));
// Locks that reach the shoulders rest on them instead of passing through; whole rows move, so they keep their shape.
for (const lock of frontHair.filter((p) => isFront(p.chain))) {
  const rows = rowsOf(lock);
  const pushes = rows.map((row) => {
    const start = mul(row.reduce((s, i) => add(s, lock.pos[i]), [0, 0, 0]), 1 / row.length);
    let p = start;
    for (let k = 0; k < 5 && p[1] < 1.29; k++) {
      const [[d, v]] = nearest(torso, p, 1);
      const inside = 0.018 - dot(sub(p, torso.pos[v]), torso.nor[v]);
      if (d > 0.07 || inside <= 0) break;
      p = add(p, mul(torso.nor[v], inside));
    }
    return sub(p, start);
  });
  for (let pass = 0; pass < 6; pass++) for (let i = 1; i < pushes.length - 1; i++) pushes[i] = mul(add(add(pushes[i - 1], pushes[i + 1]), mul(pushes[i], 2)), 0.25);
  rows.forEach((row, i) => { for (const v of row) lock.pos[v] = add(lock.pos[v], pushes[i]); });
}

// The long panels of the official back hair, with a little more body and curled ends.
const backPieces = pieces(partOf(B, /Hair_00/)).filter((p) => p.pos.length > 380);
const backWarp = (p) => {
  const below = max(0, 1.2 - p[1]);
  const curl = smooth(0, 0.3, below);
  return [p[0] * (1 + 0.05 * curl) + 0.012 * curl * sin(p[1] * 19 + p[0] * 14), p[1] - below * 0.06, p[2] + 0.012 * curl * sin(p[1] * 17 + 1)];
};
const backHair = backPieces.map((piece) => ({ ...piece, pos: piece.pos.map(backWarp) }));
for (const [name, b] of bones) if (backJoint.test(name)) b.at = backWarp(b.at);

const longHair = { pos: backHair.flatMap((h) => h.pos), skin: backHair.flatMap((h) => h.skin) };
for (const lock of frontHair) if (!swings(lock.chain)) lock.skin = lock.pos.map((p) => skinFrom(longHair, p, 6));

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
  const pointed = new Set();
  face.skin.pos = face.skin.pos.map((q, i) => {
    if (!ear(i)) return q;
    const pull = 0.82 * clamp((abs(q[0]) - reach + 0.030) / 0.018) * smooth(lerp(low, high, 0.3), lerp(low, high, 1.02), q[1]) ** 1.6;
    if (pull > 0.12) pointed.add(i);
    const tip = [sign(q[0]) * (reach + 0.046), high + 0.016, -0.040];
    return q.map((x, k) => lerp(x, tip[k], pull));
  });
  // The official ear is a shell without a back: the pointed part gets one, just inside it.
  const { skin } = face;
  const shell = [];
  for (let i = 0; i < skin.idx.length; i += 3) if (skin.idx.slice(i, i + 3).every((v) => pointed.has(v))) shell.push(skin.idx.slice(i, i + 3));
  const twin = new Map([...new Set(shell.flat())].map((v, i) => [v, skin.pos.length + i]));
  for (const v of twin.keys()) {
    skin.pos.push(sub(skin.pos[v], mul(skin.nor[v], 0.0006))); skin.nor.push(mul(skin.nor[v], -1)); skin.uv.push(skin.uv[v]); skin.skin.push(skin.skin[v]);
    for (const t of skin.targets) { t.pos.push(t.pos[v]); t.nor.push(mul(t.nor[v], -1)); }
  }
  for (const [a, b, c] of shell) skin.idx.push(twin.get(a), twin.get(c), twin.get(b));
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
const bodice = crop(push(subset(torso, (tri) => tri.every((v) => torso.pos[v][1] > 0.965)), (p) => 0.0035 + 0.0025 * (1 - smooth(1.04, 1.1, p[1]))), TORSO);

// ---- skirts
const WAIST_Y = 0.992;
const WAIST = [0, WAIST_Y, 0.034];
const waistRing = measure(WAIST, 0.007);
const BELT_COVER = 0.019;
const skirtPoint = (theta, d, extra) => {
  const dir = direction(theta);
  const free = max(0, d - BELT_COVER); // under the belt the cloth follows the waist
  const r = ringAt(waistRing, theta) + 0.05 * d + 0.046 * (1 - exp(-free / 0.06)) + 0.29 * free + extra;
  return [dir[0] * r, WAIST_Y - d, 0.034 * (1 - smooth(0.02, 0.3, d)) + dir[2] * r];
};
const CHAINS = 8;
const chainTheta = (c) => ((c + 0.5) / CHAINS) * 2 * PI;
const isBack = (c) => cos(chainTheta(c)) < 0;
const chainDrops = (c) => (isBack(c) ? [0.05, 0.2, 0.38, 0.58, 0.78] : [0.05, 0.2, 0.4]);
const chainName = (c, k) => `Skirt_${c}_${k}`;
for (let c = 0; c < CHAINS; c++) {
  // The front lifts with the thigh; the back hangs from the hips, so it stays behind her when she sits.
  const root = isBack(c) ? HIPS : chainTheta(c) < PI ? "J_Bip_L_UpperLeg" : "J_Bip_R_UpperLeg";
  chainDrops(c).forEach((d, k) => bone(chainName(c, k), k ? chainName(c, k - 1) : root, skirtPoint(chainTheta(c), d, 0.01)));
  springs.push({
    name: "Skirt",
    colliderGroups: ["legs"],
    joints: chainDrops(c).map((_, k, all) => (k === all.length - 1 ? { node: chainName(c, k) } : {
      node: chainName(c, k), hitRadius: isBack(c) && k > 1 ? 0.055 : 0.02, stiffness: 1.8, gravityPower: 0.12, gravityDir: [0, -1, 0], dragForce: 0.45,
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
// Knife pleats of uneven width: each one rises slowly and drops sharply behind the next.
const PLEATS = 24;
const pleatEdges = (() => {
  const widths = Array.from({ length: PLEATS }, () => 0.75 + random() * 0.5);
  const total = widths.reduce((a, b) => a + b, 0);
  return widths.reduce((edges, w) => [...edges, edges.at(-1) + w / total], [0]);
})();
const pleatDrop = Array.from({ length: PLEATS }, () => (random() - 0.5) * 0.003);
const pleatAt = (u) => {
  const x = ((u % 1) + 1) % 1;
  const k = max(0, pleatEdges.findLastIndex((e) => x >= e));
  return [min(k, PLEATS - 1), (x - pleatEdges[k]) / (pleatEdges[k + 1] - pleatEdges[k])];
};
const pleat = (u) => { const [, f] = pleatAt(u); return f < 0.8 ? f / 0.8 : 1 - (f - 0.8) / 0.2; };
const ring = (columns, rows, length, extra, wave) => sheet(columns, rows, (u, v) => {
  const theta = (u + 0.5) * 2 * PI;
  const d = v * length(theta, u);
  return { pos: skirtPoint(theta, d, extra(d) + wave(u, v, d)), skin: skirtSkin(theta, d) };
}, fromAxis);
const skirtLength = (theta) => 0.335 + 0.012 * sin(theta - 0.25) - 0.02 * cos(theta);
const pleatedLength = (theta, u) => {
  const [k, f] = pleatAt(u);
  return skirtLength(theta) + lerp(pleatDrop[k], pleatDrop[(k + 1) % PLEATS], smooth(0.75, 1, f));
};
const frillSkirt = ring(240, 10, (theta) => skirtLength(theta) + 0.052, (d) => -0.003 * smooth(BELT_COVER, 0.05, d), (u, v, d) => 0.022 * d * sin(u * 2 * PI * 34) * v);
// The hem turns inwards and goes up again, so the cloth has an inside where the pleats open.
const HEM = [[1, 0.0004], [0.94, 0.0004], [0.84, 0.0004]];
const WHITE_ROWS = 10;
const whiteSkirt = sheet(PLEATS * 10, WHITE_ROWS + HEM.length - 1, (u, x) => {
  const row = round(x * (WHITE_ROWS + HEM.length - 1));
  const [v, inside] = row < WHITE_ROWS ? [row / WHITE_ROWS, 0] : HEM[row - WHITE_ROWS];
  const theta = (u + 0.5) * 2 * PI;
  const d = v * pleatedLength(theta, u);
  const fold = (0.0055 * smooth(BELT_COVER, 0.032, d) + 0.044 * max(0, d - BELT_COVER)) * pleat(u);
  return { pos: skirtPoint(theta, d, 0.001 + 0.013 * smooth(BELT_COVER, 0.09, d) + fold - inside), uv: [u, 0.004 + v * 0.992], skin: skirtSkin(theta, d) };
}, fromAxis);

// The long back panel, open at the front: white outside, indigo lining. The two share one surface, each seen from its own side,
// so no gap shows along the cut edge.
const TAIL = 1.02;
const TAIL_GAP = 0.024;
const tailPoint = (u, v, extra) => {
  const side = min(u, 1 - u) * 2;
  const theta = PI + (u - 0.5) * 2 * lerp(TAIL, TAIL * 0.86, v);
  const d = 0.012 + v * (0.46 + 0.30 * smooth(0, 0.8, side));
  return { theta, d, pos: skirtPoint(theta, d, 0.0022 + TAIL_GAP * smooth(BELT_COVER, 0.06, d) + extra + max(0, d - BELT_COVER) * (0.075 + 0.09 * smooth(0.3, 0.75, d) + 0.03 * cos((u - 0.5) * 2 * PI * 6))) };
};
const tailSheet = (extra, outward) => sheet(60, 18, (u, v) => {
  const { theta, d, pos } = tailPoint(u, v, extra);
  return { pos, skin: skirtSkin(theta, d) };
}, outward);
const tailOuter = tailSheet(0.0002, fromAxis);
const tailInner = tailSheet(-0.0002, (p) => mul(fromAxis(p), -1));

// The belt is a closed band: both edges roll back into the corset, and it covers the seam of the skirts.
const beltAt = (y) => (y < WAIST_Y ? waistRing : measure([0, y, 0.034], 0.0075));
const BELT = [[1.016, -0.004], [1.016, 0.0025], [1.012, 0.0042], [0.998, 0.0055], [0.984, 0.0075], [0.977, 0.0095], [0.974, 0.0095], [0.974, 0.001]].map(([y, out]) => ({ y, out, ring: beltAt(y) }));
const belt = sheet(96, BELT.length - 1, (u, v) => {
  const row = BELT[round(v * (BELT.length - 1))];
  const theta = (u + 0.5) * 2 * PI;
  const r = ringAt(row.ring, theta) + row.out;
  const p = [direction(theta)[0] * r, row.y, 0.034 + direction(theta)[2] * r];
  return { pos: p, uv: [u, [0.02, 0.05, 0.12, 0.4, 0.75, 0.9, 0.96, 0.98][round(v * (BELT.length - 1))]], skin: mixSkins([[skinFrom(torso, p), 0.6], [[[HIPS, 1]], 0.4]]) };
}, (p) => [p[0], 0, p[2] - 0.034]);

// ---- detached sleeves: closed tubes around the arm that open into bells
const cloth = pieces(partOf(B, /Shoes/));
const SLEEVE = { top: 0.158, cuff: 0.208, hem: 0.532 };
const arms = Object.fromEntries(["L", "R"].map((s) => [s, bodyPieces.find((p) => p.y[0] > 1.1 && p.pos.length > 400 && (s === "L" ? p.x[0] > 0 : p.x[1] < 0))]));
function sleeve(s) {
  const x0 = s === "L" ? 1 : -1;
  const arm = arms[s];
  bone(`Sleeve_${s}_0`, `J_Bip_${s}_LowerArm`, [x0 * 0.40, 1.216, -0.021]);
  bone(`Sleeve_${s}_1`, `Sleeve_${s}_0`, [x0 * 0.56, 1.216, -0.021]);
  springs.push({ name: "Sleeve", colliderGroups: [], joints: [
    { node: `Sleeve_${s}_0`, hitRadius: 0.02, stiffness: 3, gravityPower: 0.25, gravityDir: [0, -1, 0], dragForce: 0.5 }, { node: `Sleeve_${s}_1` },
  ] });
  // Centre, radius and mean skin of the arm at each distance from the body.
  const slice = (out) => {
    const near = arm.pos.map((p, i) => [abs(abs(p[0]) - out), i]).sort((a, b) => a[0] - b[0]).slice(0, 26).map(([, i]) => i);
    const middle = [1, 2].map((k) => (min(...near.map((i) => arm.pos[i][k])) + max(...near.map((i) => arm.pos[i][k]))) / 2);
    return { middle, radius: max(...near.map((i) => hypot(arm.pos[i][1] - middle[0], arm.pos[i][2] - middle[1]))), skin: mixSkins(near.map((i) => [arm.skin[i], 1])) };
  };
  const row = (v) => {
    const out = SLEEVE.top + (SLEEVE.hem - SLEEVE.top) * v;
    const { middle, radius, skin } = slice(out);
    const fitted = radius + 0.0065;
    const loose = 0.047 + 0.006 * sin(clamp((out - 0.21) / 0.1) * PI) + 0.040 * smooth(0.34, SLEEVE.hem, out) ** 1.15;
    // Loose cloth bends over a wider stretch than the elbow, so it does not crease into itself.
    const loosely = smooth(0.25, 0.29, out);
    const around = [-0.055, -0.03, 0.03, 0.055].map((x) => [slice(out + x).skin, loosely]);
    return { out, middle, loosely, skin: mixSkins([[skin, 1], ...around.filter(([, w]) => w)]), r: lerp(fitted, max(loose, fitted), smooth(SLEEVE.cuff, 0.25, out)), open: smooth(0.25, SLEEVE.hem, out) };
  };
  const ROWS = 30;
  const profile = Array.from({ length: ROWS + 1 }, (_, i) => row(i / ROWS));
  const tube = (from, inset, inward) => sheet(48, ROWS - from + (from ? 0 : 1), (u, v) => {
    // The first ring of the outer tube is the rolled edge, tucked against the arm.
    const index = from ? from + round(v * (ROWS - from)) : max(0, round(v * (ROWS + 1)) - 1);
    const lip = !from && v === 0;
    const { out, middle, skin, loosely, r, open } = profile[index];
    const a = u * 2 * PI;
    const flute = 0.0065 * open ** 2 * cos(a * 6) + 0.0018 * smooth(SLEEVE.cuff, 0.26, out) * (1 - open) * cos(a * 9 + 1);
    const radius = (lip ? r - 0.0075 : r + flute) - inset * lerp(1, 0.4, smooth(ROWS * 0.6, ROWS * 0.8, index)) * (1 - smooth(ROWS - 2, ROWS, index)); // wide at the elbow, where it bends; both layers meet at the hem
    const p = [x0 * out, middle[0] + cos(a) * radius, middle[1] + sin(a) * radius];
    const free = 0.8 * smooth(0.38, 0.47, out);
    const own = mixSkins([[skinFrom(arm, p, 8), lerp(0.4, 0.1, loosely)], [skin, lerp(0.6, 0.9, loosely)]]);
    return { pos: p, uv: [u, 0.002 + 0.996 * (index / ROWS)], skin: mixSkins([[own, 1 - free], [[[`Sleeve_${s}_0`, 1]], free]]) };
  }, (p) => mul([0, p[1] - profile[ROWS / 2].middle[0], p[2] - profile[ROWS / 2].middle[1]], inward ? -1 : 1));
  return { outer: tube(0, 0, false), lining: tube(4, 0.0055, true) };
}
const sleeves = ["L", "R"].map(sleeve);

// ---- boots: official shoes plus a shaft taken from the lower leg
const SHOES = [0.49, 0, 0.64, 0.13];
const shoes = cloth.filter((p) => p.u[0] >= 0.5 && p.v[1] < 0.125).map((p) => crop(p, SHOES));
const SHAFT_TOP = 0.36;
const shafts = bodyPieces.filter((p) => p.y[1] > 0.7 && p.y[0] < 0.2 && p.y[0] > 0.1).flatMap((leg) => {
  const cutLeg = subset(leg, (tri) => tri.every((v) => leg.pos[v][1] < SHAFT_TOP));
  const [u0, u1] = leg.x[1] > 0.05 ? [leg.u[1], leg.u[0]] : leg.u;
  const foot = min(...cutLeg.pos.map((p) => p[1]));
  const wall = (part, inset) => {
    const pushed = push(part, (p) => 0.007 - inset + 0.007 * smooth(0.24, 0.35, p[1]) + 0.012 * (1 - smooth(0.14, 0.19, p[1])));
    // The cuff comes down over the opening of the shoe.
    return crop({ ...pushed, pos: pushed.pos.map(([x, y, z]) => [x, y - 0.012 * (1 - smooth(foot, foot + 0.03, y)), z]) }, [u0, 0.905, u1, 1]);
  };
  const inner = wall(subset(cutLeg, (tri) => tri.some((v) => cutLeg.pos[v][1] > SHAFT_TOP - 0.06)), 0.0003);
  return [wall(cutLeg, 0), { ...inner, nor: inner.nor.map((n) => mul(n, -1)), idx: inner.idx.flatMap((_, i, all) => (i % 3 ? [] : [all[i], all[i + 2], all[i + 1]])) }];
});

// ---- bows, brooch, flower
function dome(centre, normal, up, rx, ry, height, joint, box = [0, 0, 1, 1]) {
  const side = unit(cross(up, normal));
  const top = cross(normal, side);
  return sheet(16, 4, (u, v) => {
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
      parts.push(sheet(6, 8, (u, v) => {
        const open = 0.16 + 0.34 * sin(min(1, v * 1.15) * PI * 0.62) ** 1.1;
        const y = (u - 0.5) * 2 * open * (1 - 0.18 * smooth(0.8, 1, v));
        const puff = lift * sin(PI * v ** 0.8) * (1 - 0.5 * (2 * u - 1) ** 2);
        return { pos: place(s * (0.06 + 0.94 * v), y + 0.10 * v - 0.06 * v * v, 0.05 + (back ? -0.35 : 1) * puff), uv: inBox(SMALL.loop, v, u), skin: [[joint, 1]] };
      }, () => (back ? mul(normal, -1) : normal)));
    }
    parts.push(sheet(3, 8, (u, v) => {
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
  small.push(...bow({ centre: [0, 0.996, 0.034 - ringAt(BELT[3].ring, PI) - 0.012], normal: [0, 0, -1], up: [0, 1, 0], size: 0.115, joint: HIPS, tails: 2.1 }));
  const buckle = [0, 0.995, 0.034 + ringAt(BELT[3].ring, 0) + 0.0065];
  small.push(dome(buckle, [0, 0, 1], [0, 1, 0], 0.017, 0.019, 0.004, HIPS, SMALL.gold));
  small.push(dome(add(buckle, [0, 0, 0.001]), [0, 0, 1], [0, 1, 0], 0.0115, 0.0135, 0.007, HIPS, SMALL.gem));
}
// How far the hair reaches from a point along a direction, so that ornaments sit on top of it.
const hairPoints = [...frontHair, ...backHair].flatMap((h) => h.pos);
const reachOf = (from, normal, width = 0.02) => max(...hairPoints.map((p) => {
  const q = sub(p, from);
  const along = dot(q, normal);
  return along > 0 && hypot(...sub(q, mul(normal, along))) < width ? along : 0;
}));

// A three-strand plait along a list of { at, out, width } points.
function plait(path, turns, skinOf) {
  const point = (t) => {
    const x = clamp(t) * (path.length - 1);
    const i = min(floor(x), path.length - 2);
    const f = x - i;
    const [a, b, c, d] = [path[max(0, i - 1)], path[i], path[i + 1], path[min(path.length - 1, i + 2)]];
    const curve = (p0, p1, p2, p3) => 0.5 * (2 * p1 + (p2 - p0) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f + (3 * p1 - p0 - 3 * p2 + p3) * f ** 3);
    return { at: [0, 1, 2].map((k) => curve(a.at[k], b.at[k], c.at[k], d.at[k])), out: unit([0, 1, 2].map((k) => lerp(b.out[k], c.out[k], f))), width: lerp(b.width, c.width, f) };
  };
  return [0, 1, 2].map((strand) => {
    const centre = (t) => {
      const p = point(t);
      const along = unit(sub(point(min(1, t + 0.01)).at, point(max(0, t - 0.01)).at));
      const side = unit(cross(p.out, along));
      const a = (t * turns + strand / 3) * 2 * PI;
      return { ...p, side, spot: add(p.at, add(mul(side, sin(a) * p.width * 0.52), mul(p.out, sin(2 * a) * p.width * 0.26))) };
    };
    const middle = [];
    return sheet(6, round(turns * 11), (u, v) => {
      const c = centre(v);
      const along = unit(sub(centre(min(1, v + 0.004)).spot, centre(max(0, v - 0.004)).spot));
      const side = unit(cross(c.out, along));
      const up = cross(along, side);
      const a = u * 2 * PI;
      middle.push(c.spot);
      const thick = c.width * 0.42;
      return { pos: add(c.spot, add(mul(side, cos(a) * thick), mul(up, sin(a) * thick * 0.72))), uv: [u, (v * turns * 0.5 + strand / 3) % 1], skin: skinOf(c.at) };
    }, (p, i) => sub(p, middle[i]));
  });
}
const plaits = [];
const back = [];
{
  const crown = add(at(HEAD), [0, 0.075, -0.015]);
  const knot = (() => { const out = unit([0, 0.05, -1]); return { out, at: add(crown, mul(out, reachOf(crown, out, 0.03) + 0.006)), width: 0.011 }; })();
  // One thin plait hangs from the bow over the long hair.
  const hang = [knot, ...[0.05, 0.11, 0.17, 0.23, 0.29, 0.34].map((drop, i) => {
    const y = knot.at[1] - drop;
    const from = [0, y, -0.06];
    const out = [0, 0.05, -1];
    return { out: unit(out), at: [0, y, -0.06 - max(reachOf(from, [0, 0, -1], 0.022), 0.05) - 0.004], width: 0.0125 - 0.0009 * i };
  })];
  plaits.push(...plait(hang, 8, (p) => skinFrom(longHair, p, 10)));
  const end = hang.at(-1);
  back.push({ centre: add(knot.at, mul(knot.out, 0.010)), size: 0.075, tails: 1.9, skin: null }, { centre: add(end.at, [0, 0, -0.013]), size: 0.030, tails: 1.6, skin: skinFrom(longHair, end.at, 10) });
  const tip = Array.from({ length: 4 }, (_, i) => ({ out: end.out, at: add(end.at, [0, -0.016 * i, -0.001 * i]), width: 0.011 - 0.0025 * i }));
  plaits.push(...plait(tip, 0.6, (p) => skinFrom(longHair, p, 10)));
  for (const { centre, size, tails, skin } of back) {
    small.push(...bow({ centre, normal: [0, 0.05, -1], up: [0, 1, 0], size, joint: HEAD, tails, lift: 0.14 }).map((p) => (skin ? { ...p, skin: p.skin.map(() => skin) } : p)));
  }
}
// Gold snowflake pins on her left temple, opposite the flower.
const pins = [[0.80, 0.100, 0.0125], [0.98, 0.072, 0.0088], [0.74, 0.066, 0.0064]].map(([theta, y, size]) => {
  const from = add(at(HEAD), [0, y, 0]);
  const normal = unit([sin(theta), 0.22, cos(theta)]);
  const centre = add(from, mul(normal, reachOf(from, normal, 0.014) + 0.0015));
  const side = unit(cross([0, 1, 0], normal));
  const up = cross(normal, side);
  return sheet(2, 2, (u, v) => ({ pos: add(centre, add(mul(side, (u - 0.5) * 2 * size), mul(up, (0.5 - v) * 2 * size))), uv: [u, v], skin: [[HEAD, 1]] }), () => normal);
});
{
  const centre = add(at(HEAD), [0, 0.095, 0.01]);
  const normal = unit([-0.76, 0.30, 0.58]);
  const origin = add(centre, mul(normal, reachOf(centre, normal, 0.022)));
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
  const parting = strands(1024, 1024, 34, "#6f69a0", 0.5, 120, 1000).replaceAll(/q([\d.-]+) /g, (_, w) => `q${(w * 3).toFixed(1)} `);
  const row = (y) => strands(2048, 1024, 230, "#8d87b8", 0.5, 60, 1000).replaceAll('<path d="M', `<path transform="translate(0 ${y})" d="M`)
    + strands(2048, 1024, 150, "#ffffff", 0.7, 220, 900).replaceAll('<path d="M', `<path transform="translate(0 ${y})" d="M`);
  paint.hairFront = await paintOver(await encode(front), 2048, 2048, [`${row(0)}${row(1024)}<g transform="translate(1024 1024)">${parting}${gloss(1024, 170, 120, 26, 0.85)}</g>`]);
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
    // Only the eye openings stay transparent; a transparent border would leak through the seams.
    const eye = abs(abs(x - 0.5) - 0.158) < 0.08 && y > 0.45 && y < 0.62;
    return p[3] < 128 && !eye ? [...fair([250, 226, 205]), 255] : [...mix(fair(p.slice(0, 3)), SCALP, dark), p[3]];
  });
  paint.face = await paintOver(await encode(skin), 2048, 2048, [`<defs>
    ${radialGradient("b", [[0, "#ff8596", 0.36], [0.5, "#ff93a0", 0.2], [1, "#ff9da8", 0]])}${radialGradient("l", [[0, "#ee7f8b", 0.42], [1, "#f0909a", 0]])}
    <filter id="f"><feGaussianBlur stdDeviation="22"/></filter></defs>
    <ellipse cx="348" cy="668" rx="104" ry="58" fill="url(#b)"/><ellipse cx="676" cy="668" rx="104" ry="58" fill="url(#b)"/>
    <path d="M190 300 Q512 210 834 300 L800 450 Q700 392 512 410 Q324 392 224 450Z" fill="#e9998a" fill-opacity=".34" filter="url(#f)"/><ellipse cx="512" cy="777" rx="58" ry="13" fill="url(#l)"/><path d="M452 774 Q482 777 512 775 Q542 777 572 774" fill="none" stroke="#8e3b45" stroke-width="2.6" stroke-linecap="round"/>
    ${[-26, -8, 10].map((d) => `<path d="M${352 + d} 690l14 -26M${672 + d} 690l14 -26" stroke="#f0707f" stroke-opacity=".4" stroke-width="2.6" stroke-linecap="round"/>`).join("")}`, "atop", "0 0 1024 1024"]);
  paint.hairTips = await png(sharp(svg(64, 1024, `<defs>${linearGradient("t", [[0, "#fff"], [0.5, "#fff"], [0.82, "#222"], [1, "#000"]])}</defs><rect width="64" height="512" fill="url(#t)"/><rect y="512" width="64" height="512" fill="url(#t)"/>`)).removeAlpha());
  paint.faceNormal = await png(sharp(await encode(await cut(B.image("Face_00", "_BumpMap"), SKIN_CROP, 512, 512))).removeAlpha());
  paint.faceOutline = await png(sharp(await encode(await cut(B.image("Face_00", "_OutlineWidthTexture"), SKIN_CROP, 128, 128))).removeAlpha());
}
{
  const LASH = ramp([0, "#150c2c"], [0.25, "#2a1a4e"], [0.5, "#4b3177"], [0.8, "#9a74b4"]);
  const BROW = ramp([0.3, "#6d6592"], [0.6, "#8f88b4"], [0.9, "#a9a3c8"]);
  const parts = await cut(A.image("FaceMouth", "_MainTex"), FACE_PARTS, 1024, 2048);
  const lashes = await cut(B.image("FaceMouth", "_MainTex"), FACE_PARTS, 1024, 2048);
  lashes.data.copy(parts.data, 1024 * 1024 * 4, 1024 * 1024 * 4); // lashes and the inside of the mouth
  recolour(parts, (p, x, y) => {
    if (y < 0.25) return [...BROW(luma(p)), p[3]];
    if (y > 0.5 && y < 0.75) return [...LASH(luma(p) * 0.8), p[3]];
    if (y < 0.5) return [...mix(p.slice(0, 3), rgb("#f4f1ff"), 0.35), p[3]];
    return p;
  });
  // Inside of the mouth: dark at the throat, a tongue that lightens to its tip with a centre line.
  paint.faceParts = await paintOver(await encode(parts), 1024, 2048, [`<defs>${linearGradient("t", [[0, "#5a1826", 0.92], [0.45, "#8e3040", 0.55], [1, "#f2909a", 0.15]], 'x1="0" y1="0" x2="1" y2="0"')}${linearGradient("k", [[0, "#4a1220", 0.9], [0.6, "#7a2838", 0.7], [1, "#a84654", 0.4]])}</defs>
    <rect x="256" y="1628" width="160" height="164" fill="url(#t)"/><path d="M262 1710H384" stroke="#8a2c3a" stroke-opacity=".35" stroke-width="4" stroke-linecap="round"/><path d="M340 1672Q392 1676 400 1700" stroke="#ffd3d3" stroke-opacity=".8" stroke-width="7" fill="none" stroke-linecap="round"/>
    <rect y="1792" width="512" height="256" fill="url(#k)"/>`, "atop"]);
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
  const shadow = `<defs>${linearGradient("w", [[0, "#2b2160", 0.7], [0.12, "#4a3f98", 0.28], [0.3, "#4a3f98", 0]])}</defs><rect width="${W}" height="640" fill="url(#w)"/>`;
  // Each pleat gets its own shadow under the fold, soft body tone and lit edge, on top of the official cloth grain.
  const pleats = pleatEdges.slice(0, -1).map((e, k) => {
    const x = e * W;
    const w = (pleatEdges[k + 1] - e) * W;
    const deep = 0.75 + random() * 0.25;
    return `<rect x="${x}" width="${w * 0.42}" height="640" fill="url(#pa)" fill-opacity="${deep}"/><rect x="${x + w * 0.46}" width="${w * 0.36}" height="640" fill="url(#pb)"/><rect x="${x + w * 0.80}" width="${w * 0.21}" height="640" fill="#7f75b3" fill-opacity="${0.55 * deep}"/>
      <path d="M${x + w * 0.80} 0V640" stroke="#5a4f98" stroke-opacity=".75" stroke-width="2.6"/><path d="M${x + w * 0.775} 20V640" stroke="#ffffff" stroke-opacity=".8" stroke-width="4"/>
      <path d="M${x + w * 0.2} ${90 + random() * 60}q${w * 0.1} ${120 + random() * 80} ${w * (random() * 0.2)} ${240 + random() * 90}" stroke="#a49acb" stroke-opacity=".45" stroke-width="${5 + random() * 5}" fill="none" stroke-linecap="round" filter="url(#soft)"/>`;
  }).join("");
  paint.whiteSkirt = await paintOver(await png(sharp(svg(W, 640, `<rect width="${W}" height="640" fill="#f0edf6"/>`))), W, 640, [`<defs>
    ${linearGradient("pa", [[0, "#6f64a8", 0.75], [0.25, "#8f85bf", 0.45], [1, "#b7afd8", 0]], 'x1="0" y1="0" x2="1" y2="0"')}${linearGradient("pb", [[0, "#ffffff", 0], [0.7, "#ffffff", 0.85], [1, "#ffffff", 0.3]], 'x1="0" y1="0" x2="1" y2="0"')}
    ${linearGradient("w", [[0, "#2b2160", 0.55], [0.07, "#4a3f98", 0.24], [0.22, "#4a3f98", 0]])}<filter id="soft"><feGaussianBlur stdDeviation="4"/></filter></defs>${pleats}<rect width="${W}" height="640" fill="url(#w)"/>
    <rect y="548" width="${W}" height="92" fill="${INDIGO}"/><rect y="548" width="${W}" height="92" fill="#6a5fc0" fill-opacity=".25"/>
    ${pleatEdges.slice(0, -1).map((e, k) => { const w = (pleatEdges[k + 1] - e) * W; return `<rect x="${e * W}" y="548" width="${w * 0.4}" height="92" fill="#120c38" fill-opacity=".4"/><rect x="${e * W + w * 0.80}" y="548" width="${w * 0.2}" height="92" fill="#120c38" fill-opacity=".5"/>${snowflake(e * W + w * 0.56, 594, k % 2 ? 19 : 29, "#efe9ff")}`; }).join("")}
    ${goldLine(`M0 548H${W}`, 9)}${goldLine(`M0 524H${W}`, 4)}${goldLine(`M0 631H${W}`, 7)}`]);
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
  // Sleeve: 1024 around, 1024 along the arm. The flutes match the six folds of the bell.
  const Y = (out) => ((out - SLEEVE.top) / (SLEEVE.hem - SLEEVE.top)) * 1024;
  const cuffEnd = Y(SLEEVE.cuff);
  const hem = Y(0.492);
  const gathers = Array.from({ length: 30 }, (_, k) => { const x = (k + random() * 0.6) * (1024 / 30); const l = 60 + random() * 130; return `<path d="M${x} ${cuffEnd}q${(random() - 0.5) * 24} ${l / 2} ${(random() - 0.5) * 40} ${l}" stroke="#8f85bf" stroke-opacity="${0.3 + random() * 0.35}" stroke-width="${4 + random() * 7}" fill="none" stroke-linecap="round"/>`; }).join("");
  const creases = Array.from({ length: 7 }, () => { const x = random() * 1024; const y = Y(0.29) + random() * (Y(0.37) - Y(0.29)); const l = 90 + random() * 170; return [0, 1024, -1024].map((d) => `<path d="M${x + d} ${y}q${l / 2} ${20 + random() * 26} ${l} ${(random() - 0.5) * 110}" stroke="#9a90c8" stroke-opacity=".3" stroke-width="${8 + random() * 12}" fill="none" stroke-linecap="round"/><path d="M${x + d} ${y + 16}q${l / 2} 24 ${l} 0" stroke="#ffffff" stroke-opacity=".8" stroke-width="8" fill="none" stroke-linecap="round"/>`).join(""); }).join("");
  const flutes = [0, 1, 2, 3, 4, 5].map((k) => `<rect x="${(k + 0.5) * (1024 / 6) - 62}" y="${Y(0.36)}" width="124" height="1024" fill="url(#fl)"/>`).join("");
  paint.sleeves = await png(sharp(svg(1024, 1024, `<defs><filter id="s"><feGaussianBlur stdDeviation="6"/></filter>
    ${linearGradient("fa", [[0, "#8f85bf", 0], [0.5, "#8f85bf", 0.5], [1, "#8f85bf", 0]], 'x1="0" y1="0" x2="1" y2="0"')}${linearGradient("fm", [[0, "#000"], [0.6, "#fff"]])}
    <mask id="m"><rect y="${Y(0.36)}" width="1024" height="${1024 - Y(0.36)}" fill="url(#fm)"/></mask>${linearGradient("fl", [[0, "#8f85bf", 0], [0.5, "#8f85bf", 0.55], [1, "#8f85bf", 0]], 'x1="0" y1="0" x2="1" y2="0"')}
    ${linearGradient("tone", [[0, "#cfc7e6"], [0.22, "#eeebf5"], [0.5, "#f3f1f8"], [1, "#e6e1f1"]])}</defs>
    <rect width="1024" height="1024" fill="url(#tone)"/><g filter="url(#s)">${gathers}${creases}</g><g mask="url(#m)">${flutes}</g>
    <rect width="1024" height="${cuffEnd}" fill="${INDIGO}"/><rect y="${cuffEnd * 0.3}" width="1024" height="${cuffEnd * 0.3}" fill="#6a5fc0" fill-opacity=".35" filter="url(#s)"/>
    ${goldLine("M0 9H1024", 17)}${goldLine(`M0 ${cuffEnd}H1024`, 15)}${Array.from({ length: 8 }, (_, k) => `<path d="M${k * 128 + 64} ${cuffEnd * 0.32}l17 ${cuffEnd * 0.2}l-17 ${cuffEnd * 0.2}l-17 ${-cuffEnd * 0.2}Z" fill="${GOLD}" stroke="${GOLD_DARK}" stroke-width="3"/>`).join("")}
    <rect y="${hem}" width="1024" height="${1024 - hem}" fill="${INDIGO}"/><rect y="${hem}" width="1024" height="${1024 - hem}" fill="#6a5fc0" fill-opacity=".22"/>
    ${[0, 1, 2, 3, 4, 5].map((k) => `<rect x="${(k + 0.5) * (1024 / 6) - 40}" y="${hem}" width="80" height="140" fill="url(#fl)" fill-opacity=".9"/>`).join("")}
    ${goldLine(`M0 ${hem}H1024`, 11)}${goldLine(`M0 ${hem - 20}H1024`, 5)}${goldLine("M0 1013H1024", 13)}${Array.from({ length: 12 }, (_, k) => snowflake((k + 0.5) * (1024 / 12), (hem + 1008) / 2, k % 2 ? 19 : 32, "#efe9ff", k % 2 ? 3 : 4)).join("")}`)));
  paint.sleeveLining = await png(sharp(svg(64, 256, `<defs>${linearGradient("i", [[0, "#5b519f"], [0.55, "#8d84c4"], [0.9, "#b7afdd"], [1, "#d5cfec"]])}</defs><rect width="64" height="256" fill="url(#i)"/>`)));
}
{
  // Hair of the plaits: strands along the tube, dark in the creases where the strands cross.
  paint.plait = await paintOver(await png(sharp(svg(256, 512, `<defs>${linearGradient("p", [[0, "#9d98c6"], [0.2, "#d6d3ea"], [0.42, "#fdfcff"], [0.6, "#eceaf6"], [0.8, "#c3bfe0"], [1, "#9d98c6"]])}</defs><rect width="256" height="512" fill="url(#p)"/>`))), 256, 512,
    [strands(256, 512, 46, "#8d87b8", 0.55).replaceAll('fill="#8d87b8"', 'fill="#7f79ad"') + strands(256, 512, 26, "#ffffff", 0.8)]);
  paint.pins = await png(sharp(svg(256, 256, `<circle cx="128" cy="128" r="122" fill="${GOLD_DARK}" fill-opacity="0"/>${snowflake(128, 128, 112, GOLD_DARK, 27)}${snowflake(128, 128, 110, GOLD, 17)}${snowflake(126, 125, 104, "#fff0bd", 5)}<circle cx="128" cy="128" r="30" fill="${GOLD_DARK}"/><circle cx="128" cy="128" r="24" fill="#8b52ea"/><circle cx="119" cy="118" r="8" fill="#fff"/>`)));
}
paint.belt = await png(sharp(svg(1024, 128, `<defs>${linearGradient("g", [[0, "#1a1348"], [0.35, "#4a3f98"], [0.6, "#30276e"], [1, "#150f3e"]])}</defs><rect width="1024" height="128" fill="url(#g)"/>
  ${goldLine("M0 12H1024", 13)}${goldLine("M0 114H1024", 13)}${Array.from({ length: 24 }, (_, k) => `<path d="M${k * 42.7 + 21} 42l14 21l-14 21l-14 -21Z" fill="${GOLD}" stroke="${GOLD_DARK}" stroke-width="3"/>`).join("")}`)));

// ---- boots
{
  const image = recolour(await cut(B.image("Shoes_01", "_MainTex"), SHOES, 1024, 888), (p) => {
    const l = luma(p);
    return [...ramp([0, "#8d84bb"], [0.3, "#cfc8e6"], [0.6, "#e9e5f4"], [1, "#fbf9ff"])(l), 255];
  });
  // The welt follows the row of vertices where the sole of the official shoe begins.
  const half = [[133, 380], [182, 446], [210, 487], [239, 543], [288, 612], [352, 712], [400, 742], [445, 780], [484, 774]];
  const welt = `M${[...half, ...half.slice(0, -1).reverse().map(([x, y]) => [968 - x, y])].map((p) => p.join(" ")).join("L")}`;
  const sole = "M0 200 H1000 V867 H0Z";
  paint.shoes = await paintOver(await encode(image), 1024, 888, [`<defs>${linearGradient("u", [[0, "#d6cfea"], [0.35, "#f1eef8"], [0.7, "#eae6f4"], [1, "#c9c1e2"]])}<filter id="s"><feGaussianBlur stdDeviation="9"/></filter>
    <clipPath id="up"><path d="${welt} L720 250 H250Z"/></clipPath></defs>
    <rect width="1000" height="82" fill="${INDIGO}"/><rect y="82" width="1000" height="170" fill="#241c57"/>
    <path d="${sole}" fill="#2a2162"/>
    <g clip-path="url(#up)"><rect width="1000" height="867" fill="url(#u)"/>
      <path d="M330 430 Q400 600 484 660 Q568 600 640 430 M190 400 Q260 480 300 580 M778 400 Q708 480 668 580" stroke="#a79bcd" stroke-width="20" stroke-opacity=".6" fill="none" filter="url(#s)"/>
      <path d="M340 690 Q484 540 628 690 L484 860Z" fill="${INDIGO}"/><path d="M372 700 Q484 590 596 700" stroke="#6a5fc0" stroke-width="16" stroke-opacity=".8" fill="none" filter="url(#s)"/>${goldLine("M334 694 Q484 536 634 694", 9)}
      <path d="M200 330 Q300 420 316 600 M768 330 Q668 420 652 600" stroke="#8f83c0" stroke-width="5" fill="none"/>
      <path d="M392 372 L420 610 M572 372 L546 610" stroke="#8f83c0" stroke-width="5" fill="none"/>
      ${[420, 480, 540].map((y) => `<path d="M${392 + (y - 372) * 0.1} ${y} Q484 ${y + 26} ${574 - (y - 372) * 0.1} ${y}" stroke="${INDIGO}" stroke-width="20" fill="none"/><circle cx="484" cy="${y + 13}" r="10" fill="${GOLD}" stroke="${GOLD_DARK}" stroke-width="3"/>`).join("")}</g>
    ${goldLine(welt, 10)}`, "over", "0 0 1000 867"]);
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
    <rect x="512" width="256" height="512" fill="url(#tail)"/><path d="M590 0 Q570 260 600 512 M690 0 Q710 260 680 512" stroke="#120c38" stroke-opacity=".5" stroke-width="9" fill="none"/><path d="M526 0V484H754V0" fill="none" stroke="${GOLD_DARK}" stroke-width="18"/><path d="M526 0V484H754V0" fill="none" stroke="${GOLD}" stroke-width="11"/>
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
function material(name, map, { alpha = "MASK", tint = "#ffffff", shade = "#d9d0ea", twoSided = true, outline = 0, outlineColour = "#3d2f63", outlineMap, normal, queue = 0, shift = -0.05, toony = 0.6 } = {}) {
  return {
    name,
    alphaMode: alpha,
    ...(alpha === "MASK" && { alphaCutoff: 0.5 }),
    doubleSided: twoSided,
    pbrMetallicRoughness: { baseColorFactor: [...linear(tint), 1], baseColorTexture: texture(map), metallicFactor: 0, roughnessFactor: 0.9 },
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
const CLOTH = { outline: 0.0007, outlineColour: "#1d1645", shift: 0.05, toony: 0.7, shade: "#cfc6e8" };
const HAIR = { shade: "#cbc4e6", outline: 0.0005, outlineColour: "#4a4378", shift: -0.05, toony: 0.5 };
const shared = {
  faceParts: material("FaceParts", "faceParts", { twoSided: false, shade: "#f3e6ee" }),
  iris: material("Iris", "eyes", { alpha: "BLEND", twoSided: false, shade: "#ffffff", queue: -2 }),
  shine: material("EyeHighlight", "eyes", { alpha: "BLEND", shade: "#ffffff", queue: -1 }),
  lids: material("LashAndBrow", "faceParts", { alpha: "BLEND", shade: "#ffffff" }),
  face: material("Face", "face", { ...SKIN, normal: "faceNormal", outline: 0.0008, outlineMap: "faceOutline" }),
  body: material("Body", "body", { ...SKIN, alpha: "OPAQUE", outline: 0.0009 }),
  bodice: material("Bodice", "bodice", CLOTH),
  frillSkirt: material("FrillSkirt", "frillSkirt", CLOTH),
  whiteSkirt: material("WhiteSkirt", "whiteSkirt", { ...CLOTH, twoSided: false }),
  tail: material("BackPanel", "tail", { ...CLOTH, twoSided: false }),
  lining: material("BackPanelLining", "lining", { ...CLOTH, twoSided: false, outline: 0 }),
  belt: material("Belt", "belt", { ...CLOTH, alpha: "OPAQUE" }),
  sleeves: material("Sleeves", "sleeves", { ...CLOTH, alpha: "OPAQUE", twoSided: false, outline: 0.0005 }),
  sleeveLining: material("SleeveLining", "sleeveLining", { ...CLOTH, alpha: "OPAQUE", twoSided: false, outline: 0 }),
  shoes: material("Shoes", "shoes", { ...CLOTH, alpha: "OPAQUE" }),
  shaft: material("BootShaft", "shaft", { ...CLOTH, twoSided: false }),
  small: material("RibbonAndFlower", "small", { ...CLOTH, outline: 0.0005 }),
  hairFront: material("HairFront", "hairFront", { ...HAIR, normal: "hairFrontNormal", outlineMap: "hairTips" }),
  hairLilac: material("HairLilac", "hairFront", { ...HAIR, tint: "#e0d2fb", normal: "hairFrontNormal", outlineMap: "hairTips" }),
  plait: material("Plait", "plait", { ...HAIR, outline: 0.0005 }),
  pins: material("HairPins", "pins", { ...CLOTH, outline: 0 }),
  hairBack: material("HairBack", "hairBack", { ...HAIR, normal: "hairBackNormal" }),
};
// Skin that clothes always cover is left out, with a margin at the edges, so that it can never show through.
const covers = await (async () => {
  const [w, h] = [500, 593];
  const alpha = await sharp(paint.bodice).resize(w, h, { fit: "fill" }).ensureAlpha().extractChannel(3).blur(4).raw().toBuffer();
  return ([u, v]) => { const x = round(((u - TORSO[0]) / (TORSO[2] - TORSO[0])) * w); const y = round(((v - TORSO[1]) / (TORSO[3] - TORSO[1])) * h); return x < 9 || x > w - 10 ? alpha[clamp(y, 0, h - 1) * w + clamp(x, 14, w - 15)] > 250 : alpha[clamp(y, 0, h - 1) * w + x] > 250; };
})();
const torsoTop = new Set(torso.pos.map((p) => p.join()));
const hidden = (v) => {
  const [x, y] = body.pos[v];
  if (abs(x) > SLEEVE.top && y > 1.1) return abs(x) > SLEEVE.top + 0.022 && abs(x) < 0.33;
  if (y < SHAFT_TOP - 0.05) return true;
  return y > 0.955 && torsoTop.has(body.pos[v].join()) && (y < 0.985 || covers(body.uv[v]));
};
const visibleBody = subset(body, (tri) => !tri.every(hidden));
// A few inner locks carry the lilac accent.
const LILAC_LOCKS = new Set(frontHair.filter((p) => isFront(p.chain) && p.pos.length < 110).filter((_, i) => i % 3 === 1));
const wear = (parts, name) => [parts].flat().map((p) => ({ ...p, material: name }));
const meshes = [
  { name: "Face", parts: [
    ...wear(crop(face.parts, FACE_PARTS), "faceParts"), ...wear(crop(face.skin, SKIN_CROP), "face"), ...wear(crop(face.iris, EYES), "iris"),
    ...wear(crop(face.shine, EYES), "shine"),
    ...wear(Object.entries(face).filter(([key]) => key.startsWith("lid")).map(([, p]) => crop(p, FACE_PARTS)), "lids"),
  ] },
  { name: "Body", parts: [
    ...wear(crop(visibleBody, BODY_CROP), "body"), ...wear(bodice, "bodice"), ...wear(frillSkirt, "frillSkirt"), ...wear(whiteSkirt, "whiteSkirt"),
    ...wear(tailOuter, "tail"), ...wear(tailInner, "lining"), ...wear(belt, "belt"), ...wear(sleeves.map((s) => s.outer), "sleeves"), ...wear(sleeves.map((s) => s.lining), "sleeveLining"), ...wear(shoes, "shoes"),
    ...wear(shafts, "shaft"), ...wear(small, "small"),
  ] },
  { name: "Hair", parts: [...frontHair.map((p) => ({ ...crop(p, HAIR_A), material: LILAC_LOCKS.has(p) ? "hairLilac" : "hairFront" })), ...wear(plaits, "plait"), ...wear(pins, "pins"), ...wear(backHair.map((p) => crop(p, HAIR_B)), "hairBack")] },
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
