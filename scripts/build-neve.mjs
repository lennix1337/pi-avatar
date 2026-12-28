// Builds models/neve.vrm from two CC0 VRoid Studio samples plus geometry and paint made here.
//
//   npm i --prefix <temp dir> sharp
//   SHARP_FROM=<temp dir> node scripts/build-neve.mjs <HairSample_Female.vrm> <Sendagaya_Shino.vrm> <out.vrm>
//
// HairSample_Female gives the skeleton, face and dress top; Sendagaya_Shino gives the hair and the bow.
// The skirts, cape, sash, flower and brooch are generated, and every visible texture is repainted.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const [baseFile, hairFile, output] = process.argv.slice(2);
if (!output) {
  console.error("usage: SHARP_FROM=<dir with sharp> node scripts/build-neve.mjs <HairSample_Female.vrm> <Sendagaya_Shino.vrm> <out.vrm>");
  process.exit(2);
}
const sharp = createRequire(path.resolve(process.env.SHARP_FROM ?? ".", "x.js"))("sharp");

// ---------------------------------------------------------------- small maths
const { PI, sin, cos, exp, hypot, min, max, floor, abs } = Math;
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

function loadSource(file) {
  const converted = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "neve-")), "source.vrm");
  const converter = path.join(path.dirname(fileURLToPath(import.meta.url)), "vrm0-to-vrm1.mjs");
  execFileSync(process.execPath, [converter, file, converted, "source"]);
  const glb = fs.readFileSync(converted);
  fs.rmSync(path.dirname(converted), { recursive: true });
  const length = glb.readUInt32LE(12);
  const json = JSON.parse(glb.toString("utf8", 20, 20 + length));
  if (json.extensions.VRMC_vrm.meta.otherLicenseUrl !== "https://creativecommons.org/publicdomain/zero/1.0/") {
    throw new Error(`${file} is not CC0`);
  }
  const bin = glb.subarray(28 + length);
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
      const at = raw(a.sparse.indices.bufferView, 0, a.sparse.count, a.sparse.indices.componentType);
      const values = raw(a.sparse.values.bufferView, 0, a.sparse.count * width, 5126);
      at.forEach((v, i) => { for (let k = 0; k < width; k++) out[v * width + k] = values[i * width + k]; });
    }
    return out;
  };
  const parent = [];
  json.nodes.forEach((node, i) => node.children?.forEach((child) => { parent[child] = i; }));
  const world = (i) => (i === undefined ? [0, 0, 0] : add(world(parent[i]), json.nodes[i].translation ?? [0, 0, 0]));
  const image = (texture) => {
    const view = json.bufferViews[json.images[json.textures[texture].source].bufferView];
    return bin.subarray(view.byteOffset, view.byteOffset + view.byteLength);
  };
  const triples = (flat, width) => Array.from({ length: flat.length / width }, (_, i) => flat.slice(i * width, i * width + width));

  // One part per material, holding only the vertices it uses, with joints as bone names.
  const parts = {};
  for (const [meshIndex, mesh] of json.meshes.entries()) {
    const { skin } = json.nodes.find((node) => node.mesh === meshIndex);
    mesh.primitives.forEach((primitive, primitiveIndex) => {
      const read = (name) => triples(accessor(primitive.attributes[name]), name === "TEXCOORD_0" ? 2 : name === "NORMAL" || name === "POSITION" ? 3 : 4);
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
        material: json.materials[primitive.material],
        strand: primitiveIndex,
      };
      if (primitive.targets) {
        part.targets = primitive.targets.map((target) => {
          const [p, n] = [target.POSITION, target.NORMAL].map((a) => triples(accessor(a), 3));
          return { pos: used.map((v) => p[v]), nor: used.map((v) => n[v]) };
        });
        part.targetNames = mesh.extras.targetNames;
      }
      (parts[json.materials[primitive.material].name] ??= []).push(part);
    });
  }
  return { json, parts, world, image, parent };
}

const base = loadSource(baseFile);
const donor = loadSource(hairFile);
const part = (source, pattern) => Object.entries(source.parts).filter(([name]) => pattern.test(name)).flatMap(([, list]) => list);

// ---------------------------------------------------------------- skeleton
const bones = new Map(); // name -> { parent, at }
for (const [i, node] of base.json.nodes.entries()) {
  if (node.mesh !== undefined || /^(Hair|secondary|J_Sec_._Skirt)/.test(node.name)) continue;
  bones.set(node.name, { parent: base.json.nodes[base.parent[i]]?.name, at: base.world(i) });
}
const bone = (name, parent, at) => { bones.set(name, { parent, at }); return name; };
const at = (name) => bones.get(name).at;
const HIPS = "J_Bip_C_Hips";
const CHEST = "J_Bip_C_UpperChest";
const HEAD = "J_Bip_C_Head";

const springs = base.json.extensions.VRMC_springBone.springs
  .map((s) => ({ ...s, joints: s.joints.map((j) => ({ ...j, node: base.json.nodes[j.node].name })) }))
  .filter((s) => s.joints.every((j) => bones.has(j.node)));

// ---------------------------------------------------------------- generated geometry
function finish(part, outward) {
  const n = part.pos.length;
  const nor = Array.from({ length: n }, () => [0, 0, 0]);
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
  let sign = 0;
  part.pos.forEach((p, i) => { sign += dot(nor[i], outward(p, i)) > 0 ? 1 : -1; });
  if (sign < 0) {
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

// ---- dress: keep the top of the one-piece, drop its short skirt and tiny bow
const dressSource = part(base, /Tops/)[0];
const SKIRT_V = 0.5225;
const dressIdx = [];
for (let i = 0; i < dressSource.idx.length; i += 3) {
  const tri = dressSource.idx.slice(i, i + 3);
  const uv = tri.map((v) => dressSource.uv[v]);
  const tinyBow = uv.every(([u, v]) => u > 0.32 && u < 0.68 && v < 0.247);
  if (!tinyBow && uv.some(([, v]) => v < SKIRT_V)) dressIdx.push(...tri);
}
const dress = { ...dressSource, idx: dressIdx };
const dressVertices = [...new Set(dressIdx)];

function nearest(p, count) {
  const best = [];
  for (const v of dressVertices) {
    const d = hypot(...sub(p, dress.pos[v]));
    if (best.length < count || d < best.at(-1)[0]) {
      best.push([d, v]);
      best.sort((a, b) => a[0] - b[0]);
      best.length = min(best.length, count);
    }
  }
  return best;
}
const clearance = (p) => min(...nearest(p, 3).map(([, v]) => dot(sub(p, dress.pos[v]), dress.nor[v])));

function mixSkins(list) {
  const total = new Map();
  for (const [skin, weight] of list) for (const [name, w] of skin) total.set(name, (total.get(name) ?? 0) + w * weight);
  const top = [...total].sort((a, b) => b[1] - a[1]).slice(0, 4);
  const sum = top.reduce((s, [, w]) => s + w, 0);
  return top.map(([name, w]) => [name, w / sum]);
}
const dressSkin = (p, count = 6) => mixSkins(nearest(p, count).map(([d, v]) => [dress.skin[v], 1 / (d + 0.01)]));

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
const measure = (centre, gap) => smoothRing(Array.from({ length: RING }, (_, i) => {
  const d = direction((i / RING) * 2 * PI);
  let r = 0.17;
  while (r > 0.02 && clearance(add(centre, mul(d, r))) > gap) r -= 0.001;
  return r;
}), 3);

// ---- skirts
const WAIST_Y = 1.092;
const WAIST = [0, WAIST_Y, 0.036];
const waistRing = measure(WAIST, 0.002);
const HEM_Y = 0.085;
const CHAIN_T = [0.12, 0.42, 0.72, 1];
const skirtRadius = (t) => 0.115 * (1 - exp(-t * 7)) + 0.135 * t;
const skirtPoint = (theta, t, extra) => {
  const d = direction(theta);
  const r = ringAt(waistRing, theta) + skirtRadius(t) + extra;
  const drift = 0.036 * (1 - smooth(0, 0.35, t));
  return [d[0] * r, lerp(WAIST_Y, HEM_Y, t), drift + d[2] * r];
};
const CHAINS = 8;
const chainTheta = (c) => ((c + 0.5) / CHAINS) * 2 * PI;
const chainName = (c, k) => `Skirt_${c}_${k}`;
for (let c = 0; c < CHAINS; c++) {
  const leg = chainTheta(c) < PI ? "J_Bip_L_UpperLeg" : "J_Bip_R_UpperLeg";
  CHAIN_T.forEach((t, k) => bone(chainName(c, k), k ? chainName(c, k - 1) : leg, skirtPoint(chainTheta(c), t, 0.01)));
  springs.push({
    name: "Skirt",
    center: springs[0].center,
    colliderGroups: ["legs"],
    joints: CHAIN_T.map((_, k) => (k === 3 ? { node: chainName(c, k) } : {
      node: chainName(c, k), hitRadius: 0.02 + 0.01 * k, stiffness: 1.6, gravityPower: 0.15, gravityDir: [0, -1, 0], dragForce: 0.45,
    })),
  });
}
function skirtSkin(theta, t) {
  const x = (((theta / (2 * PI)) * CHAINS - 0.5) % CHAINS + CHAINS) % CHAINS;
  const f = smooth(0, 1, x % 1);
  const along = t < CHAIN_T[0] ? [[HIPS, 1 - t / CHAIN_T[0]], [0, t / CHAIN_T[0]]] : (() => {
    const k = t < CHAIN_T[1] ? 0 : t < CHAIN_T[2] ? 1 : 2;
    const next = k < 2 ? smooth(0.55, 1, (t - CHAIN_T[k]) / (CHAIN_T[k + 1] - CHAIN_T[k])) * 0.5 : 0;
    const prev = k > 0 ? (1 - smooth(0, 0.45, (t - CHAIN_T[k]) / (CHAIN_T[k + 1] - CHAIN_T[k]))) * 0.5 : 0;
    return [[k, 1 - next - prev], ...(next ? [[k + 1, next]] : []), ...(prev ? [[k - 1, prev]] : [])];
  })();
  const chains = [[floor(x) % CHAINS, 1 - f], [(floor(x) + 1) % CHAINS, f]];
  return mixSkins(chains.map(([c, w]) => [along.map(([k, a]) => [k === HIPS ? HIPS : chainName(c, k), a]), w]));
}
const fromAxis = (p) => [p[0], 0, p[2]];
const underFold = (theta) => cos(theta * 22) * 0.6 + cos(theta * 9 + 1) * 0.4;
const underSkirt = sheet(176, 22, (u, v) => {
  const theta = (u + 0.5) * 2 * PI;
  return { pos: skirtPoint(theta, v, v * 0.012 * underFold(theta)), skin: skirtSkin(theta, v) };
}, fromAxis);

const OPEN = (t) => lerp(0.1, 0.95, t ** 0.8);
const overFold = (theta) => cos(theta * 13);
const overSkirt = sheet(150, 22, (u, v) => {
  const side = min(u, 1 - u) * 2;
  const t = v * lerp(0.8, 0.9, smooth(0, 0.5, side));
  const theta = lerp(OPEN(t), 2 * PI - OPEN(t), u);
  const edge = (1 - smooth(0, 0.09, side)) * 0.02 * t * sin(t * 34); // soft ruffle along the opening
  return { pos: skirtPoint(theta, t, 0.007 + 0.034 * t + t * 0.016 * overFold(theta) + edge), skin: skirtSkin(theta, t) };
}, fromAxis);

// ---- sash
const sashRing = measure([0, WAIST_Y + 0.006, 0.036], 0.004);
const sash = sheet(96, 6, (u, v) => {
  const theta = (u + 0.5) * 2 * PI;
  const y = WAIST_Y + lerp(0.026, -0.03, v);
  const r = max(ringAt(sashRing, theta), ringAt(waistRing, theta) + skirtRadius(max(0, -(y - WAIST_Y)) / (WAIST_Y - HEM_Y)) + 0.008) + 0.004 * sin(v * PI);
  const p = add([0, y, 0.036], mul(direction(theta), r));
  return { pos: p, skin: mixSkins([[dressSkin(p), 0.6], [[[HIPS, 1]], 0.4]]) };
}, (p) => [p[0], 0, p[2] - 0.036]);

// ---- cape: a cloth strip marched outwards over the shoulders for every direction
const NECK = [0, 1.379, -0.016];
const CAPE_STEPS = 26;
const capeLength = (theta) => 0.135 + 0.02 * cos(theta * 2 + PI) + 0.025 * smooth(0.3, 1, -cos(theta));
const capeColumns = Array.from({ length: RING }, (_, i) => {
  const theta = (i / RING) * 2 * PI;
  const d = direction(theta);
  let r = 0.12;
  while (r > 0.03 && clearance(add(NECK, mul(d, r))) > 0.005) r -= 0.001;
  const step = capeLength(theta) / CAPE_STEPS;
  const line = [[r, NECK[1]]];
  let angle = -0.9;
  for (let s = 0; s < CAPE_STEPS; s++) {
    let a = max(-1.5, angle - 0.3);
    let next;
    for (; a < 0.6; a += 0.05) {
      next = [line.at(-1)[0] + cos(a) * step, line.at(-1)[1] + sin(a) * step];
      if (clearance([NECK[0] + d[0] * next[0], next[1], NECK[2] + d[2] * next[0]]) > 0.007 + 0.006 * (s / CAPE_STEPS)) break;
    }
    angle = a;
    line.push(next);
  }
  return line;
});
const capeRings = Array.from({ length: CAPE_STEPS + 1 }, (_, s) => [0, 1].map((k) => smoothRing(capeColumns.map((line) => line[s][k]), 4)));
const capeSheet = (columns, theta0, theta1) => sheet(columns, CAPE_STEPS, (u, v) => {
  const theta = lerp(theta0, theta1, u);
  const s = Math.round(v * CAPE_STEPS);
  const wave = 0.004 * v * v * cos(theta * 16);
  const r = ringAt(capeRings[s][0], theta) + wave;
  const p = [direction(theta)[0] * r, ringAt(capeRings[s][1], theta), NECK[2] + direction(theta)[2] * r];
  return { pos: p, skin: dressSkin(p, 10) };
}, (p) => [p[0], 0.12, p[2] - NECK[2]]);
const cape = capeSheet(160, 0.05, 2 * PI - 0.05);

// ---- bows (CC0 ribbon of the donor)
const bowSource = part(donor, /AccessoryNeck/)[0];
const bowCentre = [0, 1.312, 0.05];
function bow(place, scale, turn, joint) {
  const spin = (p) => (turn ? [-p[0], p[1], -p[2]] : p);
  return {
    ...bowSource,
    pos: bowSource.pos.map((p) => add(place, mul(spin(sub(p, bowCentre)), scale))),
    nor: bowSource.nor.map(spin),
    skin: bowSource.pos.map(() => [[joint, 1]]),
  };
}
const capeFront = (y) => {
  const rows = capeRings.map(([r, h]) => [abs(h[0] - y), r[0]]).sort((a, b) => a[0] - b[0]);
  return NECK[2] + rows[0][1];
};
const collarBow = bow([0, 1.325, capeFront(1.325) - 0.002], 0.92, false, CHEST);
const backBow = bow([0, WAIST_Y - 0.01, 0.036 - ringAt(sashRing, PI) - 0.004], 2.1, true, HIPS);

function dome(centre, normal, up, rx, ry, height, joint, uvBox = [0, 0, 1, 1]) {
  const side = unit(cross(up, normal));
  const top = cross(normal, side);
  return sheet(16, 5, (u, v) => {
    const a = u * 2 * PI;
    const s = sin((v * PI) / 2);
    const local = [cos(a) * rx * s, sin(a) * ry * s, height * cos((v * PI) / 2)];
    return {
      pos: add(centre, add(add(mul(side, local[0]), mul(top, local[1])), mul(normal, local[2]))),
      uv: [lerp(uvBox[0], uvBox[2], 0.5 + 0.5 * cos(a) * s), lerp(uvBox[1], uvBox[3], 0.5 - 0.5 * sin(a) * s)],
      skin: [[joint, 1]],
    };
  }, () => normal);
}
const bowFront = max(...collarBow.pos.filter((p) => abs(p[0]) < 0.012).map((p) => p[2]));
const brooch = dome([0, 1.327, bowFront - 0.002], [0, 0, 1], [0, 1, 0], 0.0105, 0.0125, 0.008, CHEST, [0, 0, 0.5, 1]);
const broochRim = dome([0, 1.327, bowFront - 0.003], [0, 0, 1], [0, 1, 0], 0.0135, 0.0155, 0.0055, CHEST, [0.5, 0, 1, 1]);

// ---------------------------------------------------------------- hair
const headShift = sub(at(HEAD), donor.world(donor.json.nodes.findIndex((n) => n.name === HEAD)));
const SHOULDER_Y = 1.37;
const hairWarp = (p, phase = 0, bang = false) => {
  let [x, y, z] = add(p, headShift);
  if (bang) return [x, y, z];
  const below = max(0, SHOULDER_Y - y);
  const wave = smooth(0, 0.16, below);
  y -= below * 0.62;
  x += wave * 0.010 * sin(y * 24 + phase);
  z += wave * 0.007 * cos(y * 21 + phase * 1.7);
  x *= 1 + 0.10 * smooth(0, 0.3, below);
  if (z > -0.02) z += smooth(0, 0.05, SHOULDER_Y + 0.02 - y) * 0.022; // front locks rest on the cape
  else z -= smooth(0, 0.1, SHOULDER_Y + 0.02 - y) * 0.02;
  return [x, y, z];
};
const hairName = (name) => name.replace(/^HairJoint-(\w+)-[\w-]*?(_end)?$/, "Hair_$1$2");
donor.json.nodes.forEach((node, i) => {
  if (!node.name.startsWith("HairJoint-")) return;
  const parent = donor.json.nodes[donor.parent[i]].name;
  bone(hairName(node.name), parent === HEAD ? HEAD : hairName(parent), hairWarp(donor.world(i)));
});
for (const s of donor.json.extensions.VRMC_springBone.springs) {
  const names = s.joints.map((j) => donor.json.nodes[j.node].name);
  if (!names[0].startsWith("HairJoint-")) continue;
  springs.push({
    name: "Hair",
    center: springs[0].center,
    colliderGroups: ["upper"],
    joints: s.joints.map((j, i) => ({
      ...j,
      ...(j.hitRadius !== undefined && { hitRadius: min(j.hitRadius, 0.02) }),
      node: hairName(names[i]),
    })),
  });
}

const PART_X = 0.022; // the fringe parts here and sweeps to both sides
const hair = part(donor, /_HAIR_01$/).map((strand) => {
  const bang = strand.strand <= 11;
  const rows = new Map();
  strand.uv.forEach(([, v], i) => {
    const key = Math.round(v * 40);
    rows.set(key, [...(rows.get(key) ?? []), i]);
  });
  const pos = strand.pos.map((p) => p);
  const taperFrom = bang ? 0.6 : 0.68;
  for (const row of rows.values()) {
    const v = strand.uv[row[0]][1];
    const centre = mul(row.reduce((s, i) => add(s, strand.pos[i]), [0, 0, 0]), 1 / row.length);
    const keep = Math.sqrt(1 - 0.985 * clamp((v - taperFrom) / (1 - taperFrom)) ** 2);
    for (const i of row) pos[i] = add(centre, mul(sub(pos[i], centre), keep));
  }
  if (bang) {
    pos.forEach((p, i) => {
      const v = strand.uv[i][1];
      const side = p[0] > PART_X ? 1 : -1;
      const away = abs(p[0] - PART_X);
      const sweep = smooth(0.25, 1, v);
      pos[i] = [p[0] + side * sweep * 0.007, p[1] - sweep * (0.006 + away * (side > 0 ? 0.22 : 0.06)), p[2] - sweep * away * 0.10];
    });
  }
  return {
    ...strand,
    pos: pos.map((p) => hairWarp(p, strand.strand * 1.9, bang)),
    skin: strand.skin.map((s) => s.map(([name, w]) => [name.startsWith("HairJoint-") ? hairName(name) : name, w])),
  };
});
const cap = part(donor, /HairBack/)[0];
const hairCap = { ...cap, pos: cap.pos.map((p) => add(p, headShift)) };

// ---- flower ornament on her right temple
const flower = [];
{
  const centre = add(at(HEAD), [0, 0.105, 0.012]);
  const normal = unit([-0.80, 0.28, 0.53]);
  const hairPoints = [...hair, hairCap].flatMap((h) => h.pos);
  const reach = max(...hairPoints.filter((p) => {
    const q = sub(p, centre);
    const along = dot(q, normal);
    return along > 0 && hypot(...sub(q, mul(normal, along))) < 0.022;
  }).map((p) => dot(sub(p, centre), normal)));
  const origin = add(centre, mul(normal, reach - 0.001));
  const side = unit(cross([0, 1, 0], normal));
  const up = cross(normal, side);
  const petal = (angle, length, width, lift, curl, box, from = 0.003, where = origin) => sheet(6, 9, (u, v) => {
    const across = (u - 0.5) * 2;
    const half = width * sin(PI * v ** 0.72 * 0.97 + 0.02) ** 0.85;
    const out = from + v * length;
    const height = lift * v - curl * v * v + 0.12 * half * across * across * 6 * v;
    const local = [across * half, out];
    const x = local[1] * cos(angle) - local[0] * sin(angle);
    const y = local[1] * sin(angle) + local[0] * cos(angle);
    return {
      pos: add(where, add(add(mul(side, x), mul(up, y)), mul(normal, height + 0.002))),
      uv: [lerp(box[0], box[2], 0.5 + (across * half) / (width * 2.1)), lerp(box[1], box[3], v)],
      skin: [[HEAD, 1]],
    };
  }, () => normal);
  const PETAL = [0, 0, 0.5, 0.5];
  const INNER = [0.5, 0, 1, 0.5];
  const LEAF = [0, 0.5, 0.5, 1];
  const DISC = [0.5, 0.5, 1, 1];
  for (const a of [3.5, 4.3, 0.6]) flower.push(petal(a, 0.050, 0.010, 0.002, 0.012, LEAF, 0.008));
  for (let i = 0; i < 6; i++) flower.push(petal((i / 6) * 2 * PI + 0.2, 0.034, 0.0135, 0.012, 0.010, PETAL));
  for (let i = 0; i < 6; i++) flower.push(petal(((i + 0.5) / 6) * 2 * PI + 0.2, 0.023, 0.009, 0.014, 0.004, INNER, 0.002));
  flower.push(dome(add(origin, mul(normal, 0.005)), normal, up, 0.0058, 0.0058, 0.0055, HEAD, DISC));
  const bud = add(origin, add(mul(up, -0.036), mul(side, 0.020)));
  for (let i = 0; i < 5; i++) flower.push(petal((i / 5) * 2 * PI, 0.013, 0.0062, 0.009, 0.003, PETAL, 0.001, bud));
  flower.push(dome(add(bud, mul(normal, 0.004)), normal, up, 0.0028, 0.0028, 0.003, HEAD, DISC));
}

// ---------------------------------------------------------------- face: longer ears, softer brows
const face = part(base, /_(FACE|EYE|SKIN)$/).filter((p) => p.targets && !/EyeExtra/.test(p.material.name));
for (const p of face) {
  if (/Face_00_SKIN/.test(p.material.name)) {
    p.pos = p.pos.map((q, i) => {
      const [u, v] = p.uv[i];
      const ear = abs(q[0]) > 0.07 && q[2] < 0.004 && (v < 0.17 || v > 0.86) && (u < 0.28 || u > 0.72) && q[1] < 1.51;
      if (!ear) return q;
      const out = clamp((abs(q[0]) - 0.084) / 0.025);
      const top = smooth(1.468, 1.504, q[1]);
      const pull = 0.88 * clamp(out * 1.5) * top ** 1.3;
      const tip = [Math.sign(q[0]) * 0.158, 1.522, -0.050];
      return q.map((x, k) => lerp(x, tip[k], pull));
    });
  }
  const brow = p.targetNames.findIndex((name) => name.endsWith("BRW_Fun"));
  p.pos = p.pos.map((q, i) => add(q, mul(p.targets[brow].pos[i], 0.35)));
  p.targets.push({ pos: p.pos.map(() => [0, 0, 0]), nor: p.pos.map(() => [0, 0, 0]) });
}
const targetNames = [...face[0].targetNames.map((name) => name.replace(/^Face\.M_F00_000_00_/, "")), "Fcl_ALL_Neutral"];

const body = part(base, /Body_00_SKIN/);
const shoes = part(base, /Shoes/);

// ---------------------------------------------------------------- paint
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const svg = (w, h, content) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${content}</svg>`);
const png = (image) => image.png({ compressionLevel: 9, adaptiveFiltering: true }).toBuffer();

async function repaint(buffer, size, colour, overlay) {
  const { data, info } = await sharp(buffer).resize(size[0], size[1], { fit: "fill" }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  for (let i = 0; i < data.length; i += 4) {
    const x = ((i / 4) % info.width) / info.width;
    const y = floor(i / 4 / info.width) / info.height;
    const out = colour([data[i], data[i + 1], data[i + 2], data[i + 3]], x, y);
    for (let k = 0; k < out.length; k++) data[i + k] = clamp(Math.round(out[k]), 0, 255);
  }
  let image = sharp(data, { raw: info });
  if (overlay) image = sharp(await image.png().toBuffer()).composite([{ input: svg(info.width, info.height, overlay) }]);
  return png(image);
}
const mix = (a, b, t) => a.map((x, k) => lerp(x, b[k], clamp(t)));
const light = (p) => (0.3 * p[0] + 0.59 * p[1] + 0.11 * p[2]) / 255;

// Lit surfaces reach about 1.15x their colour in both renderers, so whites stay below pure white.
const WHITE = "#efeaf9";
const PALE = "#e7ddfa";
const LILAC = "#bfa8ea";
const VIOLET = "#7f66bd";
const SILVER = "#aeb0d2";

// A scrolling vine with leaves and small star flowers, drawn along x.
function vine(x0, x1, y, size, colour, bloom) {
  const step = size * 4;
  const count = Math.round((x1 - x0) / step);
  const w = (x1 - x0) / count;
  let out = "";
  for (let i = 0; i < count; i++) {
    const x = x0 + i * w;
    const s = i % 2 ? 1 : -1;
    out += `<path d="M${x} ${y} C${x + w * 0.3} ${y + s * size * 1.5} ${x + w * 0.7} ${y + s * size * 1.5} ${x + w} ${y}" fill="none" stroke="${colour}" stroke-width="${size * 0.2}"/>`;
    out += `<path d="M${x + w * 0.5} ${y + s * size * 1.1} c${size * 0.2} ${-s * size * 1.2} ${size * 1.2} ${-s * size * 1.3} ${size * 0.9} ${-s * size * 0.4}" fill="none" stroke="${colour}" stroke-width="${size * 0.15}"/>`;
    for (const [dx, r] of [[0.22, 40], [0.78, -40]]) {
      out += `<ellipse cx="${x + w * dx}" cy="${y + s * size * 1.35}" rx="${size * 0.52}" ry="${size * 0.22}" fill="${colour}" transform="rotate(${r * s} ${x + w * dx} ${y + s * size * 1.35})"/>`;
    }
    for (let k = 0; k < 5; k++) {
      out += `<ellipse cx="${x}" cy="${y - size * 0.42}" rx="${size * 0.2}" ry="${size * 0.4}" fill="${bloom}" transform="rotate(${k * 72} ${x} ${y})"/>`;
    }
    out += `<circle cx="${x}" cy="${y}" r="${size * 0.16}" fill="${WHITE}"/>`;
  }
  return out;
}
const pearls = (x0, x1, y, r, gap, fill = WHITE, stroke = SILVER) => Array.from({ length: Math.round((x1 - x0) / gap) }, (_, i) =>
  `<circle cx="${x0 + (i + 0.5) * ((x1 - x0) / Math.round((x1 - x0) / gap))}" cy="${y}" r="${r}" fill="${fill}" stroke="${stroke}" stroke-width="${r * 0.3}"/>`).join("");
const scallop = (x0, x1, y, count, depth, bottom, fill) => {
  const w = (x1 - x0) / count;
  let d = `M${x0} ${bottom} L${x0} ${y}`;
  for (let i = 0; i < count; i++) d += ` q${w / 2} ${depth} ${w} 0`;
  return `<path d="${d} L${x1} ${bottom} Z" fill="${fill}"/>`;
};
const vertical = (id, stops) => `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">${stops.map(([o, c, a = 1]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${a}"/>`).join("")}</linearGradient>`;
const folds = (id, width, count, colour, strength) => `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="${width / count}" y2="0" spreadMethod="repeat">`
  + [[0, 0], [0.28, 0.15], [0.47, 1], [0.56, 0.9], [0.72, 0.1], [1, 0]].map(([o, a]) => `<stop offset="${o}" stop-color="${colour}" stop-opacity="${a * strength}"/>`).join("") + "</linearGradient>";
const fadeDown = (id, from) => `<linearGradient id="${id}g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="${from}"/><stop offset="1" stop-color="#fff"/></linearGradient>`;

// Fabric with alpha holes: everything below the scalloped edge is erased.
async function fabric(w, h, content, erase) {
  let image = sharp(svg(w, h, content));
  if (erase) image = sharp(await image.png().toBuffer()).composite([{ input: svg(w, h, erase), blend: "dest-out" }]);
  return png(image);
}

const skinTone = (p) => [...mix(p.slice(0, 3), [250, 228, 219], 0.5), 255];
const paint = {};

paint.face = await repaint(base.image(9), [1024, 1024], skinTone, `
  <defs><radialGradient id="b"><stop offset="0" stop-color="#ff8fa6" stop-opacity=".42"/><stop offset=".55" stop-color="#ff9db0" stop-opacity=".2"/><stop offset="1" stop-color="#ff9db0" stop-opacity="0"/></radialGradient>
  <radialGradient id="l"><stop offset="0" stop-color="#ef7f93" stop-opacity=".6"/><stop offset="1" stop-color="#ef8f9f" stop-opacity="0"/></radialGradient></defs>
  <ellipse cx="318" cy="668" rx="82" ry="44" fill="url(#b)"/><ellipse cx="706" cy="668" rx="82" ry="44" fill="url(#b)"/>
  <ellipse cx="512" cy="776" rx="46" ry="15" fill="url(#l)"/>`);

paint.body = await repaint(base.image(13), [2048, 2048], (p, x, y) => {
  const legs = (x < 0.24 || x > 0.76) && y > 0.492 && y < 0.7;
  const calves = (x < 0.238 || x > 0.762) && y >= 0.7;
  const pelvis = x >= 0.235 && x <= 0.765 && y > 0.46 && y < 0.725;
  const feet = x > 0.36 && x < 0.64 && y >= 0.725 && y < 0.785;
  if (!(legs || calves || pelvis || feet)) return skinTone(p);
  return [...mix(rgb("#cdc2ea"), rgb(WHITE), smooth(0.62, 0.86, light(p))), 255];
});

paint.eyeWhite = await repaint(donor.image(2), [512, 256], (p) => [...mix(p.slice(0, 3), [250, 246, 255], 0.45), 255]);
paint.mouth = await png(sharp(base.image(0)));
paint.eyeline = await png(sharp(base.image(3)));
paint.eyelash = await png(sharp(base.image(5)));
paint.brow = await png(sharp(base.image(6)));

{
  const iris = (cx, cy, flip) => {
    const rays = Array.from({ length: 44 }, (_, i) => {
      const a = (i / 44) * 2 * PI + 0.05;
      const inner = 44 + (i % 3) * 7;
      const outer = 86 + ((i * 7) % 5) * 5;
      return `<line x1="${cx + cos(a) * inner}" y1="${cy + sin(a) * inner * 1.12}" x2="${cx + cos(a) * outer}" y2="${cy + sin(a) * outer * 1.12}" stroke="${i % 2 ? "#dcc4ff" : "#7a55cf"}" stroke-opacity=".42" stroke-width="3.4"/>`;
    }).join("");
    return `<clipPath id="c${cx}"><ellipse cx="${cx}" cy="${cy}" rx="117" ry="131"/></clipPath>
    <g clip-path="url(#c${cx})">
      <rect x="${cx - 130}" y="${cy - 140}" width="260" height="280" fill="url(#iris)"/>${rays}
      <ellipse cx="${cx}" cy="${cy + 74}" rx="78" ry="46" fill="url(#glow)"/>
      <ellipse cx="${cx}" cy="${cy}" rx="112" ry="126" fill="none" stroke="#35205f" stroke-width="13"/>
      <ellipse cx="${cx}" cy="${cy - 2}" rx="35" ry="43" fill="#23123f"/>
      <ellipse cx="${cx}" cy="${cy - 2}" rx="45" ry="54" fill="none" stroke="#5a37a6" stroke-opacity=".7" stroke-width="8"/>
      <rect x="${cx - 130}" y="${cy - 140}" width="260" height="140" fill="url(#lid)"/>
      <path d="M${cx - flip * 66} ${cy + 62} a88 92 0 0 ${flip > 0 ? 0 : 1} ${flip * 50} 38" stroke="#fff" stroke-opacity=".75" stroke-width="9" stroke-linecap="round" fill="none"/>
      <circle cx="${cx + flip * 50}" cy="${cy + 48}" r="10" fill="#fff" fill-opacity=".85"/>
    </g>`;
  };
  paint.iris = await fabric(1024, 512, `<defs>${vertical("iris", [[0, "#2f1b5c"], [0.35, "#5b3bb0"], [0.62, "#8f66e6"], [0.85, "#c79bff"], [1, "#e8c9ff"]])}
    ${vertical("lid", [[0, "#1c0f38", 0.85], [0.55, "#1c0f38", 0.45], [1, "#1c0f38", 0]])}
    <radialGradient id="glow"><stop offset="0" stop-color="#ffe3ff" stop-opacity=".95"/><stop offset="1" stop-color="#d9a8ff" stop-opacity="0"/></radialGradient></defs>
    ${iris(255.5, 256, 1)}${iris(767.5, 256, 1)}`);
  const shine = (cx) => `<ellipse cx="${cx - 48}" cy="204" rx="35" ry="30" fill="#fff" transform="rotate(-24 ${cx - 48} 204)"/><circle cx="${cx + 44}" cy="300" r="13" fill="#fff" fill-opacity=".9"/><circle cx="${cx - 6}" cy="178" r="8" fill="#fff" fill-opacity=".8"/>`;
  paint.shine = await fabric(1024, 512, shine(255.5) + shine(767.5));
}

// Dress top. The front of the bodice is u 865..1185, v 530..1060 of the 2048 atlas.
paint.dress = await repaint(base.image(15), [2048, 2048], (p) => [...mix(rgb("#a996d6"), rgb(WHITE), smooth(0.42, 0.93, light(p)) ** 0.8), p[3]], (() => {
  const sleeve = (x0, x1) => `
    <rect x="${x0}" y="600" width="${x1 - x0}" height="330" fill="url(#sl)"/>
    <rect x="${x0}" y="898" width="${x1 - x0}" height="50" fill="${LILAC}"/><rect x="${x0}" y="898" width="${x1 - x0}" height="5" fill="${WHITE}"/><rect x="${x0}" y="943" width="${x1 - x0}" height="5" fill="${WHITE}"/>
    ${pearls(x0, x1, 923, 7, 40)}
    <rect x="${x0}" y="948" width="${x1 - x0}" height="118" fill="url(#cuff)"/>
    ${vine(x0, x1, 1006, 13, LILAC, VIOLET)}
    <rect x="${x0}" y="1040" width="${x1 - x0}" height="30" fill="${LILAC}"/>
    ${vine(x0, x1, 560, 13, "#cfbff0", LILAC)}`;
  return `<defs>${vertical("sl", [[0, LILAC, 0], [1, LILAC, 0.62]])}${vertical("cuff", [[0, PALE, 0.9], [1, WHITE, 0.6]])}
    ${vertical("panel", [[0, PALE, 0.95], [0.6, LILAC, 0.85], [1, "#a78fdc", 0.95]])}</defs>
    ${sleeve(0, 534)}${sleeve(1514, 2048)}
    <rect x="534" y="522" width="980" height="34" fill="${LILAC}"/><rect x="534" y="552" width="980" height="6" fill="${WHITE}"/><rect x="534" y="558" width="980" height="3" fill="${SILVER}"/>
    <path d="M984 560 C960 700 938 800 966 1066 L1082 1066 C1110 800 1088 700 1064 560 Z" fill="url(#panel)" stroke="${WHITE}" stroke-width="9"/>
    <path d="M976 560 C952 700 930 800 958 1066 M1072 560 C1096 700 1118 800 1090 1066" fill="none" stroke="${SILVER}" stroke-width="4"/>
    ${[640, 700, 760, 820, 880, 940, 1000].map((y) => `<circle cx="1024" cy="${y}" r="9" fill="${WHITE}" stroke="${VIOLET}" stroke-width="3"/>`).join("")}
    ${[670, 730, 790, 850, 910, 970].map((y) => `<path d="M1024 ${y} q-20 -22 -34 -4 q12 14 34 4 q20 -22 34 -4 q-12 14 -34 4" fill="none" stroke="${VIOLET}" stroke-opacity=".6" stroke-width="3.5"/>`).join("")}`;
})());

paint.shoes = await repaint(base.image(16), [512, 512], (p, x, y) => {
  const shade = smooth(0.4, 0.93, light(p));
  return [...mix(rgb("#8d78c4"), rgb(y > 0.84 ? LILAC : WHITE), shade), p[3]];
}, `<path d="M205 330 q51 -46 102 0" fill="none" stroke="${LILAC}" stroke-width="12"/><circle cx="256" cy="306" r="11" fill="${VIOLET}" stroke="${WHITE}" stroke-width="4"/>`);

paint.underSkirt = await fabric(2048, 1024, `<defs>${vertical("g", [[0, "#cdbcf0"], [0.45, "#d9ccf6"], [0.8, "#cbb8f0"], [1, "#b39be4"]])}${folds("f", 2048, 22, "#8f78cc", 0.5)}</defs>
  <rect width="2048" height="1024" fill="url(#g)"/><rect width="2048" height="1024" fill="url(#f)"/>
  ${vine(0, 2048, 800, 20, WHITE, "#f4edff")}
  <rect y="868" width="2048" height="6" fill="${WHITE}"/>${pearls(0, 2048, 888, 6, 32)}<rect y="902" width="2048" height="6" fill="${WHITE}"/>
  <rect y="930" width="2048" height="94" fill="${WHITE}" fill-opacity=".92"/>
  ${pearls(0, 2048, 960, 9, 46.5, "#cbb8f0", "#cbb8f0")}`, scallop(0, 2048, 990, 44, 34, 1030, "#000"));

{
  const W = 2048;
  const H = 1024;
  const sideTrim = `<g transform="translate(0 ${H}) rotate(-90)">${vine(0, H, 46, 11, LILAC, VIOLET)}<rect y="80" width="${H}" height="5" fill="${SILVER}"/><rect y="0" width="${H}" height="14" fill="${LILAC}"/></g>`;
  paint.overSkirt = await fabric(W, H, `<defs>${vertical("g", [[0, WHITE], [0.5, WHITE], [0.86, "#eee6fd"], [1, "#d7c8f6"]])}${folds("f", W, 11.05, "#a693dc", 0.42)}</defs>
    <rect width="${W}" height="${H}" fill="url(#g)"/><rect width="${W}" height="${H}" fill="url(#f)"/>
    ${sideTrim}<g transform="translate(${W} 0) scale(-1 1)">${sideTrim}</g>
    ${vine(96, W - 96, 872, 24, LILAC, VIOLET)}
    <rect y="926" width="${W}" height="6" fill="${SILVER}"/><rect y="950" width="${W}" height="80" fill="${LILAC}"/>${pearls(0, W, 966, 6, 30)}`, scallop(0, W, 996, 52, 28, 1030, "#000"));
}

paint.sash = await fabric(1024, 128, `<defs>${vertical("g", [[0, "#a78fdc"], [0.3, "#cdbaf2"], [0.55, "#b9a2e8"], [1, "#9479d0"]])}</defs><rect width="1024" height="128" fill="url(#g)"/>
  ${[30, 58, 88].map((y, i) => `<path d="M0 ${y} ${Array.from({ length: 16 }, (_, k) => `q32 ${(k + i) % 2 ? 7 : -7} 64 0`).join(" ")}" fill="none" stroke="#7f66bd" stroke-opacity=".5" stroke-width="4"/>`).join("")}
  <rect width="1024" height="8" fill="${WHITE}"/><rect y="120" width="1024" height="8" fill="${WHITE}"/>`);

paint.cape = await fabric(2048, 512, `<defs>${vertical("g", [[0, "#efe8fd"], [0.2, WHITE], [0.6, WHITE], [1, "#e6dbfb"]])}${folds("f", 2048, 16, "#a693dc", 0.34)}</defs>
  <rect width="2048" height="512" fill="url(#g)"/><rect width="2048" height="512" fill="url(#f)"/>
  <rect width="2048" height="34" fill="${LILAC}"/><rect y="34" width="2048" height="6" fill="${WHITE}"/><rect y="42" width="2048" height="4" fill="${SILVER}"/>
  ${vine(0, 2048, 330, 25, LILAC, VIOLET)}
  <rect y="392" width="2048" height="6" fill="${SILVER}"/><rect y="408" width="2048" height="110" fill="${LILAC}"/>${pearls(0, 2048, 428, 8, 42)}
  <rect x="0" width="12" height="512" fill="${LILAC}"/><rect x="2036" width="12" height="512" fill="${LILAC}"/>
  ${Array.from({ length: 40 }, (_, i) => `<circle cx="${(i + 0.5) * 51.2}" cy="466" r="10" fill="${WHITE}" fill-opacity=".9"/>`).join("")}`, scallop(0, 2048, 474, 40, 48, 520, "#000"));

paint.bow = await repaint(donor.image(17), [512, 512], (p) => [...mix(rgb("#5f489c"), rgb("#cdb9f6"), smooth(0.16, 0.6, light(p))), p[3]]);

paint.flower = await fabric(512, 512, `<defs><linearGradient id="p" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8a6fd6"/><stop offset=".35" stop-color="#cdbcff"/><stop offset="1" stop-color="#f6f1ff"/></linearGradient>
  <linearGradient id="q" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7a5fd0"/><stop offset=".5" stop-color="#ffffff"/><stop offset="1" stop-color="#ffffff"/></linearGradient>
  <linearGradient id="l" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5f8f86"/><stop offset="1" stop-color="#b5d8cb"/></linearGradient>
  <radialGradient id="d"><stop offset="0" stop-color="#fff6cf"/><stop offset=".7" stop-color="#f1d27a"/><stop offset="1" stop-color="#cfa648"/></radialGradient></defs>
  <rect width="256" height="256" fill="url(#p)"/><rect x="256" width="256" height="256" fill="url(#q)"/><rect y="256" width="256" height="256" fill="url(#l)"/><rect x="256" y="256" width="256" height="256" fill="url(#d)"/>
  ${[-3, -2, -1, 1, 2, 3].map((k) => `<path d="M${128 + k * 6} 0 Q${128 + k * 26} 120 ${128 + k * 14} 236" stroke="#9a80dc" stroke-opacity=".45" stroke-width="4" fill="none"/>`).join("")}
  <path d="M128 0 V250" stroke="#8367cf" stroke-opacity=".6" stroke-width="5"/><path d="M384 0 V200" stroke="#9a80dc" stroke-opacity=".5" stroke-width="4"/>
  <path d="M128 256 V500" stroke="#e5f5ee" stroke-width="5"/>`);

paint.gem = await fabric(256, 128, `<defs><radialGradient id="g" cx=".4" cy=".3" r=".8"><stop offset="0" stop-color="#e9d6ff"/><stop offset=".35" stop-color="#9a6cf0"/><stop offset="1" stop-color="#3f2396"/></radialGradient>
  <radialGradient id="s" cx=".4" cy=".3" r=".8"><stop offset="0" stop-color="#ffffff"/><stop offset=".7" stop-color="#cfd0e8"/><stop offset="1" stop-color="#8d8fb8"/></radialGradient></defs>
  <rect width="128" height="128" fill="url(#g)"/><rect x="128" width="128" height="128" fill="url(#s)"/>
  <ellipse cx="46" cy="40" rx="15" ry="9" fill="#fff" fill-opacity=".9" transform="rotate(-30 46 40)"/><path d="M36 92 Q64 112 94 90" stroke="#d9b8ff" stroke-width="7" fill="none" stroke-linecap="round"/>`);

const SILVER_HAIR = (l, v) => {
  const tone = mix(rgb("#8f89b8"), rgb("#ebe8f6"), smooth(0.3, 0.98, l));
  return mix(tone, rgb("#c3aeee"), 0.5 * smooth(0.7, 1, v));
};
{
  const shine = await sharp(donor.image(25)).resize(512, 1024, { fit: "fill" }).greyscale().raw().toBuffer();
  let i = 0;
  paint.hair = await repaint(donor.image(23), [512, 1024], (p, x, y) => {
    const l = light(p) + 0.32 * smooth(0.55, 1, y) + 0.2 * (1 - smooth(0, 0.3, y));
    return [...mix(SILVER_HAIR(l, y), [255, 255, 255], (shine[i++] / 255) * 0.8), p[3]];
  });
}
paint.hairNormal = await png(sharp(donor.image(24)));
paint.hairCap = await repaint(donor.image(20), [1024, 1024], (p) => [...SILVER_HAIR(light(p) + 0.18, 0), p[3]]);
paint.faceNormal = await png(sharp(base.image(10)).resize(512));
paint.bodyNormal = await png(sharp(base.image(14)));
paint.faceOutline = await png(sharp(base.image(11)));

// ---------------------------------------------------------------- materials
const linear = (hex) => rgb(hex).map((c) => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
const textures = Object.keys(paint);
const texture = (name) => ({ index: textures.indexOf(name) });
function material(name, map, { alpha = "OPAQUE", tint = "#ffffff", shade = "#d3c6ee", twoSided = true, outline = 0, outlineColour = "#5d4a86", outlineMap, normal, queue = 0, shift = -0.12, toony = 0.55 } = {}) {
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
        shadeColorFactor: linear(shade).map((c, k) => c * linear(tint)[k]),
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
const SKIN = { shift: 0.2, toony: 0.6, shade: "#f3cbd3", outlineColour: "#8a5560" };
const LASH = { alpha: "BLEND", tint: "#4b3560", shade: "#e8e0f0" };
const cloth = { outline: 0.0007 };
const faceMaterials = {
  FaceMouth: material("Mouth", "mouth", { twoSided: false, shade: "#f0b9c4" }),
  EyeWhite: material("EyeWhite", "eyeWhite", { twoSided: false, shade: "#e9e2f5" }),
  EyeIris: material("Iris", "iris", { alpha: "MASK", twoSided: false, shade: "#f2ecff" }),
  FaceEyeline: material("Eyeline", "eyeline", { ...LASH, queue: -2 }),
  FaceEyelash: material("Eyelash", "eyelash", { ...LASH, queue: -1 }),
  FaceBrow: material("Brow", "brow", { ...LASH, tint: "#8d84ad", queue: -2 }),
  EyeHighlight: material("EyeHighlight", "shine", { alpha: "BLEND", shade: "#ffffff", queue: 0 }),
  Face_00: material("Face", "face", { ...SKIN, twoSided: false, normal: "faceNormal", outline: 0.0006, outlineMap: "faceOutline" }),
};
const meshes = [
  { name: "Face", parts: face.map((p) => ({ ...p, material: Object.entries(faceMaterials).find(([key]) => p.material.name.includes(key))[1] })) },
  {
    name: "Body",
    parts: [
      ...body.map((p) => ({ ...p, material: "body" })),
      { ...dress, material: "dress" },
      ...shoes.map((p) => ({ ...p, material: "shoes" })),
      { ...underSkirt, material: "underSkirt" },
      { ...overSkirt, material: "overSkirt" },
      { ...sash, material: "sash" },
      { ...cape, material: "cape" },
      { ...collarBow, material: "bow" },
      { ...backBow, material: "bow" },
      { ...broochRim, material: "gem" },
      { ...brooch, material: "gem" },
    ],
  },
  { name: "Hair", parts: [{ ...hairCap, material: "hairCap" }, ...hair.map((p) => ({ ...p, material: "hair" })), ...flower.map((p) => ({ ...p, material: "flower" }))] },
];
const shared = {
  body: material("Body", "body", { ...SKIN, twoSided: false, normal: "bodyNormal", outline: 0.0007 }),
  dress: material("DressTop", "dress", cloth),
  shoes: material("Shoes", "shoes", cloth),
  underSkirt: material("UnderSkirt", "underSkirt", { ...cloth, alpha: "MASK" }),
  overSkirt: material("OverSkirt", "overSkirt", { ...cloth, alpha: "MASK" }),
  sash: material("Sash", "sash", cloth),
  cape: material("Cape", "cape", { alpha: "MASK", outline: 0.0004 }),
  bow: material("Bow", "bow", { ...cloth, alpha: "MASK" }),
  gem: material("Brooch", "gem", { outline: 0.0004 }),
  hairCap: material("HairCap", "hairCap", { alpha: "MASK", twoSided: false, shade: "#d3cdea" }),
  hair: material("Hair", "hair", { alpha: "MASK", shade: "#d3cdea", normal: "hairNormal", outline: 0.0004, outlineColour: "#6c6394" }),
  flower: material("Flower", "flower", { shade: "#d8ccf2", outline: 0.0003 }),
};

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

const source = base.json.extensions.VRMC_vrm;
const nodeOf = (index) => names.indexOf(base.json.nodes[index].name);
const colliders = base.json.extensions.VRMC_springBone.colliders.map((c) => ({ ...c, node: nodeOf(c.node) }));
const groupsSource = base.json.extensions.VRMC_springBone.colliderGroups;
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
    version: "1.0",
    authors: ["pi-avatar", "VRoid Project (CC0 base parts)"],
    references: ["HairSample_Female", "Sendagaya_Shino"],
  },
  humanoid: { humanBones: Object.fromEntries(Object.entries(source.humanoid.humanBones).map(([name, { node }]) => [name, { node: nodeOf(node) }])) },
  firstPerson: { meshAnnotations: meshNodes.map((node) => ({ node, type: "auto" })) },
  lookAt: source.lookAt,
  expressions: { preset: Object.fromEntries(Object.entries(source.expressions.preset).map(([name, e]) => [name, {
    ...e,
    morphTargetBinds: e.morphTargetBinds.length
      ? e.morphTargetBinds.map((bind) => ({ ...bind, node: meshNodes[0] }))
      : [{ node: meshNodes[0], index: targetNames.length - 1, weight: 1 }],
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
