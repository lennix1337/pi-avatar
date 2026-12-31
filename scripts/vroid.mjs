// What the builders of her characters share: reading the official VRoid Studio samples, taking their meshes and pictures apart,
// paint made of pixels, and writing the VRM 1.0 file. Cloth, small maths and drawing are in pano.mjs.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { add, clamp, mix, mul, rgb, sub, svg, unit } from "./pano.mjs";
import { jointed, joints, proportioned, proportionedBone } from "./juntas.mjs";

const { hypot, min, max, floor, round } = Math;
export const sharp = createRequire(path.resolve(process.env.SHARP_FROM ?? ".", "x.js"))("sharp");

// ---------------------------------------------------------------- reading
const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const READ = { 5126: [4, "readFloatLE"], 5125: [4, "readUInt32LE"], 5123: [2, "readUInt16LE"] };

function readGlb(file) {
  const glb = fs.readFileSync(file);
  const length = glb.readUInt32LE(12);
  return { json: JSON.parse(glb.toString("utf8", 20, 20 + length)), bin: glb.subarray(28 + length) };
}


export function loadSource(file) {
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

export const partOf = (source, pattern) => source.parts[Object.keys(source.parts).find((name) => pattern.test(name))];

export function subset(part, keep) {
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
export function pieces(part) {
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
export const crop = (part, [u0, v0, u1, v1]) => ({ ...part, uv: part.uv.map(([u, v]) => [(u - u0) / (u1 - u0), (v - v0) / (v1 - v0)]) });

// ---------------------------------------------------------------- paint
export const luma = (p) => (0.3 * p[0] + 0.59 * p[1] + 0.11 * p[2]) / 255;
export const ramp = (...stops) => {
  const list = stops.map(([x, hex]) => [x, rgb(hex)]);
  return (l) => {
    const i = list.findIndex(([x]) => l < x);
    if (i === 0) return list[0][1];
    if (i < 0) return list.at(-1)[1];
    return mix(list[i - 1][1], list[i][1], (l - list[i - 1][0]) / (list[i][0] - list[i - 1][0]));
  };
};
export const png = (image) => image.png({ compressionLevel: 9, adaptiveFiltering: true }).toBuffer();

export async function cut(buffer, [u0, v0, u1, v1], width, height) {
  const { width: w, height: h } = await sharp(buffer).metadata();
  const { data, info } = await sharp(buffer)
    .extract({ left: round(u0 * w), top: round(v0 * h), width: round((u1 - u0) * w), height: round((v1 - v0) * h) })
    .resize(width, height, { fit: "fill" }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, w: info.width, h: info.height };
}
export function recolour(image, colour) {
  for (let i = 0; i < image.data.length; i += 4) {
    const out = colour([image.data[i], image.data[i + 1], image.data[i + 2], image.data[i + 3]], ((i / 4) % image.w) / image.w, floor(i / 4 / image.w) / image.h);
    for (let k = 0; k < out.length; k++) image.data[i + k] = clamp(round(out[k]), 0, 255);
  }
  return image;
}
export const encode = (image) => sharp(image.data, { raw: { width: image.w, height: image.h, channels: 4 } }).png().toBuffer();
// Layers are [svg content, blend mode, optional viewBox].
export async function paintOver(input, w, h, ...layers) {
  let out = input;
  for (const [content, blend = "over", box] of layers) out = await sharp(out).composite([{ input: svg(w, h, content, box), blend }]).png().toBuffer();
  return png(sharp(out));
}

// Replaces unwanted pixels by the blurred colour of the wanted ones around them.
export async function inpaint(image, unwanted, sigma) {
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

export const linearGradient = (id, stops, dir = 'x1="0" y1="0" x2="0" y2="1"') => `<linearGradient id="${id}" ${dir}>${stops.map(([o, c, a = 1]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${a}"/>`).join("")}</linearGradient>`;
export const radialGradient = (id, stops, rest = "") => `<radialGradient id="${id}" ${rest}>${stops.map(([o, c, a = 1]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${a}"/>`).join("")}</radialGradient>`;

// ---------------------------------------------------------------- materials
export const linear = (hex) => rgb(hex).map((c) => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
/**
 * `texture` gives the place of a picture in the file by its name. `made`: cloth, skin, face, hair, eye, lash or metal, for the light of the pet.
 * `moods`: a picture that shows nothing by itself: where she blushes, where the shade of her brow falls, and the strokes of a blush.
 * `airy`: lace, that throws no shade: its edge would tear the shade of the hem it hangs from.
 * `soft`: over how many millimetres the edge of a shade on it is smoothed.
 * `clear`: for hair, that its see-through tips show her face and nothing else.
 * `behind`: for the lining of hair, how many metres further from us it is taken to be, so that it never comes through what covers it.
 * `light`: a picture, black where there is nothing, of the light on hair; it shows where the key light reaches and fades to the sides.
 */
export const materials = (texture) => function material(name, map, { alpha = "MASK", tint = "#ffffff", shade = "#d9d0ea", twoSided = true, outline = 0, outlineColour = "#3d2f63", outlineMap, normal, made, clear, behind, airy, soft, light, moods, queue = 0, shift = -0.05, toony = 0.6 } = {}) {
  return {
    name,
    ...((made || airy || soft) && { extras: { ...(made && { made }), ...(soft && { soft }), ...(clear && { clear }), ...(behind && { behind }), ...(airy && { airy: 1 }) } }),
    ...((light ?? moods) && { emissiveTexture: texture(light ?? moods) }),
    alphaMode: alpha,
    ...(alpha === "MASK" && { alphaCutoff: 0.5 }),
    doubleSided: twoSided,
    pbrMetallicRoughness: { baseColorFactor: [...linear(tint), 1], baseColorTexture: texture(map), metallicFactor: 0, roughnessFactor: 0.9 },
    ...(normal && { normalTexture: { ...texture(normal), scale: 1 } }),
    emissiveFactor: light ? [1, 1, 1] : [0, 0, 0],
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
;

// ---------------------------------------------------------------- writing
/**
 * Writes the file. `from`: the sample whose skeleton, expressions and colliders she has; `bones`: name -> { parent, at };
 * `shared`: the materials by name; `paint`: the pictures by name, in order; `extras`: what the pet reads about her;
 * `follows`: name -> [bone whose turn it copies, how much of it]. A mesh that stands `apart` is in the file and in no scene.
 */
export function writeVrm(output, { name: title, version, generator, from, bones: long, springs, meshes, shared, paint, targetNames, extras, form, follows = {} }) {
  const does = { ...Object.fromEntries(Object.entries(follows).map(([name, [source, weight]]) => [name, { rotation: { source, weight } }])), ...joints(long) };
  const bones = new Map([...long].map(([name, bone]) => [name, { ...bone, at: proportionedBone(name, bone.at) }]));
  const at = (name) => bones.get(name).at;
  const textures = Object.keys(paint);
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
        const skin = jointed(long, p.skin[v], p.pos[v]);
        g.pos.push(proportioned(skin, p.pos[v])); g.nor.push(p.nor[v]); g.uv.push(p.uv[v]); g.skin.push(skin);
        g.targets?.forEach((t, k) => { t.pos.push(p.targets[k].pos[v]); t.nor.push(p.targets[k].nor[v]); });
      }
      for (const v of p.idx) g.idx.push(remap.get(v));
    }
    return groups;
  }

  const names = [...bones.keys()];
  const copies = (name) => { const [[kind, how]] = Object.entries(does[name]); return { VRMC_node_constraint: { specVersion: "1.0", constraint: { [kind]: { ...how, source: names.indexOf(how.source) } } } }; };
  // A bone may rest turned: `turn` is its rotation in the world, a quaternion.
  const still = [0, 0, 0, 1];
  const turnOf = (name) => bones.get(name)?.turn ?? still;
  const back = ([x, y, z, w]) => [-x, -y, -z, w];
  const times = ([a, b, c, d], [x, y, z, w]) => [d * x + a * w + b * z - c * y, d * y - a * z + b * w + c * x, d * z + a * y - b * x + c * w, d * w - a * x - b * y - c * z];
  const turned = (q, p) => times(times(q, [...p, 0]), back(q)).slice(0, 3).map((x) => x + 0);
  const nodes = names.map((name) => {
    const { parent, at: where } = bones.get(name);
    const over = back(turnOf(parent));
    const children = names.flatMap((other, i) => (bones.get(other).parent === name ? [i] : []));
    return { name, translation: parent ? turned(over, sub(where, bones.get(parent).at)) : where, ...((turnOf(name) !== still || turnOf(parent) !== still) && { rotation: times(over, turnOf(name)) }), ...(children.length && { children }), ...(does[name] && { extensions: copies(name) }) };
  });
  const roots = names.flatMap((name, i) => (bones.get(name).parent ? [] : [i]));
  const skins = [];
  const outMeshes = [];
  const meshNodes = [];
  for (const { name, parts, apart } of meshes) {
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
    outMeshes.push({ name, primitives, ...(name === "Face" && { extras: { targetNames } }), ...(apart && { extras: { joints } }) });
    if (apart) continue;
    skins.push({
      joints: joints.map((joint) => names.indexOf(joint)),
      skeleton: names.indexOf("Root"),
      inverseBindMatrices: accessors.push({ bufferView: addView(Float32Array.from(joints.flatMap((joint) => { const q = back(turnOf(joint)); return [...[[1, 0, 0], [0, 1, 0], [0, 0, 1]].flatMap((axis) => [...turned(q, axis), 0]), ...turned(q, mul(at(joint), -1)), 1]; }))), componentType: 5126, count: joints.length, type: "MAT4" }) - 1,
    });
    meshNodes.push(nodes.push({ name: `${name}Mesh`, mesh: outMeshes.length - 1, skin: skins.length - 1 }) - 1);
    console.log(`${name}: ${[...groups.values()].reduce((s, g) => s + g.pos.length, 0)} vertices, ${[...groups.values()].reduce((s, g) => s + g.idx.length / 3, 0)} triangles, ${joints.length} joints`);
  }

  const source = from.json.extensions.VRMC_vrm;
  const nodeOf = (index) => names.indexOf(from.json.nodes[index].name);
  const colliders = from.json.extensions.VRMC_springBone.colliders.map((c) => ({ ...c, node: nodeOf(c.node) }));
  const groupsSource = from.json.extensions.VRMC_springBone.colliderGroups;
  const colliderGroups = [
    { name: "upper", colliders: groupsSource.filter((g) => !/Leg/.test(g.name)).flatMap((g) => g.colliders) },
    { name: "legs", colliders: groupsSource.filter((g) => /Leg/.test(g.name)).flatMap((g) => g.colliders) },
  ];
  // The sample's balls on a thigh end halfway down it: cloth on her lap, or on her as she lies, would fall through the rest.
  for (const s of ["L", "R"]) {
    const [thigh, knee, foot] = [`J_Bip_${s}_UpperLeg`, `J_Bip_${s}_LowerLeg`, `J_Bip_${s}_Foot`];
    for (const [from, to, radius] of [[thigh, knee, 0.062], [knee, foot, 0.055]]) colliderGroups[1].colliders.push(colliders.push({ node: names.indexOf(from), shape: { capsule: { offset: [0, 0, 0], radius, tail: sub(at(to), at(from)) } } }) - 1);
  }
  // Her seat, from hip to hip and a little behind: as she lies on her front the back of a skirt rests on it, and would fall through her.
  const [seat, left, right] = ["J_Bip_C_Hips", "J_Bip_L_UpperLeg", "J_Bip_R_UpperLeg"];
  colliderGroups[1].colliders.push(colliders.push({ node: names.indexOf(seat), shape: { capsule: { offset: add(sub(at(left), at(seat)), [0, 0, -0.02]), radius: 0.085, tail: add(sub(at(right), at(seat)), [0, 0, -0.02]) } } }) - 1);
  // Her forearm and hand, for the cloth of a sleeve that hangs from them.
  for (const side of ["L", "R"]) {
    const [elbow, wrist, finger] = ["LowerArm", "Hand", "Middle2"].map((part) => `J_Bip_${side}_${part}`);
    if (![elbow, wrist, finger].every((n) => names.includes(n))) continue;
    const limb = (from, to, radius) => colliders.push({ node: names.indexOf(from), shape: { capsule: { offset: [0, 0, 0], radius, tail: sub(at(to), at(from)) } } }) - 1;
    colliderGroups.push({ name: `arm_${side}`, colliders: [limb(elbow, wrist, 0.022), limb(wrist, finger, 0.036)] });
  }
  // Her skull and her jaw, for a collar that stands around her neck.
  const head = names.indexOf("J_Bip_C_Head");
  if (head >= 0) colliderGroups.push({ name: "head", colliders: [[[0, 0.104, -0.014], 0.100], [[0, 0.052, 0.022], 0.056]].map(([offset, radius]) => colliders.push({ node: head, shape: { sphere: { offset, radius } } }) - 1) });
  // What swings against her on walls of its own (`swing`).
  for (const s of springs) {
    if (!s.walls?.length) continue;
    const name = `wall_${s.joints[0].node}`;
    colliderGroups.push({ name, colliders: s.walls.map((w) => { const on = w.bone ?? bones.get(s.joints[0].node).parent; return colliders.push({ node: names.indexOf(on), shape: { sphere: { offset: sub(proportionedBone(on, w.at), at(on)), radius: w.radius } } }) - 1; }) });
    s.colliderGroups = [name, ...(s.colliderGroups ?? [])];
  }
  const groupIndex = Object.fromEntries(colliderGroups.map((g, i) => [g.name, i]));

  const vrm = {
    specVersion: "1.0",
    meta: {
      ...source.meta,
      name: title,
      version,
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

  // Her skin under all she wears, for clothes that were made on another body (`fit.blood`): a few points of the sample, always the same ones.
  const measured = form && floats(form.pos.flatMap((p, i) => (i % 4 ? [] : [proportioned(jointed(long, form.skin[i], p), p)])), "VEC3", true);

  const images = textures.map((name) => ({ name, mimeType: paint[name][0] === 0xff ? "image/jpeg" : "image/png", bufferView: addView(paint[name]) }));
  const json = Buffer.from(JSON.stringify({
    asset: { version: "2.0", generator, extras: { ...extras, form: measured } },
    extensionsUsed: ["VRMC_vrm", "VRMC_springBone", "VRMC_materials_mtoon", "KHR_materials_unlit", "VRMC_node_constraint"],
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
}
