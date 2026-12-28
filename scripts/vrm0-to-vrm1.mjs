// Converts a VRM 0.x (VRoid Studio) file to VRM 1.0 and shrinks it.
//
//   npm i --prefix <temp dir> sharp
//   SHARP_FROM=<temp dir> node scripts/vrm0-to-vrm1.mjs <in.vrm> <out.vrm> <name>
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const [input, output, displayName] = process.argv.slice(2);
if (!displayName) {
  console.error("usage: SHARP_FROM=<dir with sharp> node scripts/vrm0-to-vrm1.mjs <in.vrm> <out.vrm> <name>");
  process.exit(2);
}
const sharp = createRequire(path.resolve(process.env.SHARP_FROM ?? ".", "x.js"))("sharp");

const BASE_COLOR_SIZE = 2048; // the VRoid atlas packs the iris into about 1/9 of the width
const OTHER_SIZE = 1024;
const MORPH_EPSILON = 1e-6;
const FLOAT = 5126;
const SHORT = 5123;
const INT = 5125;
const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

const PRESETS = {
  neutral: "neutral", joy: "happy", angry: "angry", sorrow: "sad", fun: "relaxed", surprised: "surprised",
  a: "aa", i: "ih", u: "ou", e: "ee", o: "oh",
  blink: "blink", blink_l: "blinkLeft", blink_r: "blinkRight",
  lookup: "lookUp", lookdown: "lookDown", lookleft: "lookLeft", lookright: "lookRight",
};
// These faces already move the eyelids or the mouth; adding a full blink or viseme would deform them.
const OVERRIDES = {
  happy: { overrideBlink: "blend", overrideMouth: "blend" },
  sad: { overrideMouth: "blend" },
  surprised: { overrideMouth: "blend" },
};

const glb = fs.readFileSync(input);
if (glb.toString("latin1", 0, 4) !== "glTF") throw new Error("not a GLB file");
const jsonLength = glb.readUInt32LE(12);
const src = JSON.parse(glb.toString("utf8", 20, 20 + jsonLength));
const bin = glb.subarray(28 + jsonLength);
const vrm0 = src.extensions?.VRM;
if (!vrm0) throw new Error("not a VRM 0.x file");

const views = [];
const chunks = [];
const accessors = [];
let binLength = 0;

function addView(bytes, target) {
  const padded = Buffer.alloc(Math.ceil(bytes.length / 4) * 4);
  bytes.copy(padded);
  views.push({ buffer: 0, byteOffset: binLength, byteLength: bytes.length, ...(target && { target }) });
  chunks.push(padded);
  binLength += padded.length;
  return views.length - 1;
}

const bytesOf = (array) => Buffer.from(array.buffer, array.byteOffset, array.byteLength);

function readAccessor(index) {
  const accessor = src.accessors[index];
  if (accessor.sparse || accessor.normalized) throw new Error(`accessor ${index}: sparse/normalized input is not supported`);
  const view = src.bufferViews[accessor.bufferView];
  const width = WIDTH[accessor.type];
  const [size, read] = { [FLOAT]: [4, "readFloatLE"], [INT]: [4, "readUInt32LE"], [SHORT]: [2, "readUInt16LE"], 5121: [1, "readUInt8"] }[accessor.componentType];
  const stride = view.byteStride ?? size * width;
  const start = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  const out = new (accessor.componentType === FLOAT ? Float32Array : Uint32Array)(accessor.count * width);
  for (let i = 0; i < accessor.count; i++) {
    for (let k = 0; k < width; k++) out[i * width + k] = bin[read](start + i * stride + k * size);
  }
  return { data: out, count: accessor.count, type: accessor.type, componentType: accessor.componentType };
}

function bounds(data) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  data.forEach((value, i) => {
    min[i % 3] = Math.min(min[i % 3], value);
    max[i % 3] = Math.max(max[i % 3], value);
  });
  return { min, max };
}

// VRM 0 models face -Z and VRM 1 models face +Z: half a turn around Y, applied to the data itself.
const turn = ([x, y, z]) => [0 - x, y, 0 - z];
const turnVectors = (data, width) => {
  for (let i = 0; i < data.length; i += width) {
    data[i] = 0 - data[i];
    data[i + 2] = 0 - data[i + 2];
  }
};
const turnMatrices = (data) => {
  const sign = [-1, 1, -1, 1];
  for (let i = 0; i < data.length; i++) data[i] = data[i] * sign[i % 4] * sign[(i >> 2) % 4] + 0;
};

// Accessors are shared between primitives, so each one is converted and written once.
const written = new Map();
function convert(index, role) {
  const key = `${role}:${index}`;
  if (!written.has(key)) written.set(key, accessors.push(build(index, role)) - 1);
  return written.get(key);
}

function build(index, role) {
  const { data, count, type, componentType } = readAccessor(index);
  if (role === "MORPH_POSITION" || role === "MORPH_NORMAL") {
    turnVectors(data, 3);
    const moved = [];
    for (let i = 0; i < count; i++) {
      if (Math.hypot(data[i * 3], data[i * 3 + 1], data[i * 3 + 2]) > MORPH_EPSILON) moved.push(i);
      else data.fill(0, i * 3, i * 3 + 3);
    }
    const accessor = { componentType: FLOAT, count, type, ...(role === "MORPH_POSITION" && bounds(data)) };
    if (moved.length === 0) return accessor;
    const wide = count > 65535;
    const indices = (wide ? Uint32Array : Uint16Array).from(moved);
    const values = Float32Array.from(moved.flatMap((i) => [...data.subarray(i * 3, i * 3 + 3)]));
    accessor.sparse = {
      count: moved.length,
      indices: { bufferView: addView(bytesOf(indices)), componentType: wide ? INT : SHORT },
      values: { bufferView: addView(bytesOf(values)) },
    };
    return accessor;
  }
  if (role === "indices") {
    const wide = data.reduce((a, b) => Math.max(a, b), 0) >= 65535;
    const packed = (wide ? Uint32Array : Uint16Array).from(data);
    return { bufferView: addView(bytesOf(packed), 34963), componentType: wide ? INT : SHORT, count, type };
  }
  if (role === "IBM") {
    turnMatrices(data);
    return { bufferView: addView(bytesOf(data)), componentType: FLOAT, count, type };
  }
  if (role === "POSITION" || role === "NORMAL") turnVectors(data, 3);
  if (role === "TANGENT") turnVectors(data, 4);
  const packed = componentType === FLOAT ? data : Uint16Array.from(data);
  return {
    bufferView: addView(bytesOf(packed), 34962),
    componentType: componentType === FLOAT ? FLOAT : SHORT,
    count,
    type,
    ...(role === "POSITION" && bounds(data)),
  };
}

const meshes = src.meshes.map((mesh) => ({
  name: mesh.name,
  primitives: mesh.primitives.map((primitive) => ({
    mode: primitive.mode ?? 4,
    material: primitive.material,
    indices: convert(primitive.indices, "indices"),
    attributes: Object.fromEntries(Object.entries(primitive.attributes).map(([name, i]) => [name, convert(i, name)])),
    ...(primitive.targets?.length && {
      targets: primitive.targets.map((target) =>
        Object.fromEntries(Object.entries(target).map(([name, i]) => [name, convert(i, `MORPH_${name}`)])),
      ),
    }),
  })),
  ...(mesh.primitives[0].targets?.length && {
    extras: { targetNames: mesh.extras?.targetNames ?? mesh.primitives[0].extras?.targetNames },
  }),
}));

const skins = src.skins.map((skin) => ({
  joints: skin.joints,
  skeleton: skin.skeleton,
  inverseBindMatrices: convert(skin.inverseBindMatrices, "IBM"),
}));

const nodes = src.nodes.map((node) => {
  if (node.matrix) throw new Error(`node ${node.name}: matrix transforms are not supported`);
  const out = { ...node };
  delete out.extras;
  if (node.translation) out.translation = turn(node.translation);
  if (node.rotation) out.rotation = [0 - node.rotation[0], node.rotation[1], 0 - node.rotation[2], node.rotation[3]];
  return out;
});
const meshNode = (mesh) => src.nodes.findIndex((node) => node.mesh === mesh);

const textures = [];
const images = [];
const samplers = [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }];
const textureCache = new Map();

// Returns undefined for an all-black texture, which adds nothing as emission or matcap.
async function texture(index, size, { skipBlack = false } = {}) {
  if (index === undefined) return undefined;
  if (!textureCache.has(index)) {
    const view = src.bufferViews[src.images[src.textures[index].source].bufferView];
    const bytes = bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength);
    const { channels } = await sharp(bytes).stats();
    if (skipBlack && channels.slice(0, 3).every((channel) => channel.max === 0)) {
      textureCache.set(index, undefined);
    } else {
      const png = await sharp(bytes)
        .resize(size, size, { fit: "inside", withoutEnlargement: true })
        .png({ compressionLevel: 9, adaptiveFiltering: true })
        .toBuffer();
      images.push({ bufferView: addView(png), mimeType: "image/png" });
      textures.push({ sampler: 0, source: images.length - 1 });
      textureCache.set(index, textures.length - 1);
    }
  }
  const found = textureCache.get(index);
  return found === undefined ? undefined : { index: found };
}

const linear = (value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
const linearRgb = (color, fallback) => (color ?? fallback).slice(0, 3).map(linear);

const transparentQueues = [...new Set(
  vrm0.materialProperties.filter((m) => m.keywordMap._ALPHABLEND_ON).map((m) => m.renderQueue),
)].sort((a, b) => a - b);

const materials = [];
for (const m of vrm0.materialProperties) {
  if (m.shader !== "VRM/MToon") throw new Error(`material ${m.name}: unsupported shader ${m.shader}`);
  const f = m.floatProperties;
  const v = m.vectorProperties;
  const t = m.textureProperties;
  const blend = Boolean(m.keywordMap._ALPHABLEND_ON);
  const mask = Boolean(m.keywordMap._ALPHATEST_ON);

  // MToon 0.x -> 1.0 shading range, as in UniVRM and @pixiv/three-vrm-materials-v0compat.
  const mix = 0.5 + 0.5 * f._ShadeShift;
  const toony = f._ShadeToony + (1 - f._ShadeToony) * mix;

  const baseColorTexture = await texture(t._MainTex, BASE_COLOR_SIZE);
  const normalTexture = await texture(t._BumpMap, OTHER_SIZE);
  const emissiveTexture = await texture(t._EmissionMap, OTHER_SIZE, { skipBlack: true });
  const emissive = t._EmissionMap !== undefined && !emissiveTexture ? [0, 0, 0] : linearRgb(v._EmissionColor, [0, 0, 0]);
  const matcapTexture = await texture(t._SphereAdd, OTHER_SIZE, { skipBlack: true });
  const outlineMode = ["none", "worldCoordinates", "screenCoordinates"][f._OutlineWidthMode];
  const outlined = outlineMode !== "none";

  const mtoon = {
    specVersion: "1.0",
    transparentWithZWrite: blend && f._ZWrite === 1,
    renderQueueOffsetNumber: blend ? Math.max(transparentQueues.indexOf(m.renderQueue) - transparentQueues.length + 1, -9) : 0,
    shadeColorFactor: linearRgb(v._ShadeColor, [0.97, 0.81, 0.86]),
    shadeMultiplyTexture: await texture(t._ShadeTexture, OTHER_SIZE),
    shadingShiftFactor: -f._ShadeShift - (1 - toony),
    shadingToonyFactor: toony,
    giEqualizationFactor: 1 - f._IndirectLightIntensity,
    ...(matcapTexture && { matcapTexture, matcapFactor: [1, 1, 1] }),
    parametricRimColorFactor: linearRgb(v._RimColor, [0, 0, 0]),
    parametricRimFresnelPowerFactor: f._RimFresnelPower,
    parametricRimLiftFactor: f._RimLift,
    rimLightingMixFactor: f._RimLightingMix,
    outlineWidthMode: outlineMode,
    ...(outlined && {
      outlineWidthFactor: f._OutlineWidth * 0.01, // centimetres to metres
      outlineWidthMultiplyTexture: await texture(t._OutlineWidthTexture, OTHER_SIZE),
      outlineColorFactor: linearRgb(v._OutlineColor, [0, 0, 0]),
      outlineLightingMixFactor: f._OutlineColorMode === 1 ? f._OutlineLightingMix : 0,
    }),
  };

  materials.push({
    name: m.name.replace(" (Instance)", ""),
    alphaMode: blend ? "BLEND" : mask ? "MASK" : "OPAQUE",
    ...(mask && !blend && { alphaCutoff: f._Cutoff }),
    doubleSided: f._CullMode === 0,
    pbrMetallicRoughness: {
      baseColorFactor: [...linearRgb(v._Color, [1, 1, 1]), v._Color?.[3] ?? 1],
      baseColorTexture,
      metallicFactor: 0,
      roughnessFactor: 0.9,
    },
    ...(normalTexture && { normalTexture: { ...normalTexture, scale: f._BumpScale } }),
    ...(emissiveTexture && { emissiveTexture }),
    emissiveFactor: emissive,
    extensions: { KHR_materials_unlit: {}, VRMC_materials_mtoon: mtoon },
  });
}

const humanBones = Object.fromEntries(vrm0.humanoid.humanBones.map(({ bone, node }) => [
  bone.replace("ThumbProximal", "ThumbMetacarpal").replace("ThumbIntermediate", "ThumbProximal"),
  { node },
]));

const expressions = { preset: {}, custom: {} };
for (const group of vrm0.blendShapeMaster.blendShapeGroups) {
  if (group.materialValues?.length) throw new Error(`expression ${group.name}: material binds are not supported`);
  // VRM 0 has no "surprised" preset, so VRoid exports it as unknown and only the name tells.
  const preset = PRESETS[group.presetName] ?? PRESETS[group.name.toLowerCase()];
  const target = preset ? expressions.preset : expressions.custom;
  target[preset ?? group.name] = {
    isBinary: group.isBinary,
    morphTargetBinds: group.binds.map(({ mesh, index, weight }) => ({ node: meshNode(mesh), index, weight: weight / 100 })),
    ...OVERRIDES[preset],
  };
}
if (!Object.keys(expressions.custom).length) delete expressions.custom;

// VRM 0 vectors are in Unity space (Z opposite to glTF), so the half turn leaves only X to flip.
const fromUnity = ({ x, y, z }) => [0 - x, y, z];

const colliders = [];
const colliderGroups = vrm0.secondaryAnimation.colliderGroups.map((group) => ({
  name: nodes[group.node].name,
  colliders: group.colliders.map(({ offset, radius }) =>
    colliders.push({ node: group.node, shape: { sphere: { offset: fromUnity(offset), radius } } }) - 1),
}));

const springs = [];
for (const group of vrm0.secondaryAnimation.boneGroups) {
  for (const root of group.bones) {
    const chain = [root];
    while (nodes[chain.at(-1)].children?.length) {
      const { children, name } = nodes[chain.at(-1)];
      if (children.length > 1) throw new Error(`spring bone ${name}: branching chains are not supported`);
      chain.push(children[0]);
    }
    // VRM 0 swings the last bone with an implicit 7 cm tail; VRM 1 needs a real node there.
    const last = nodes[chain.at(-1)];
    if (!/_end(_\d+)?$/i.test(last.name)) {
      const length = Math.hypot(...last.translation);
      last.children = [nodes.push({ name: `${last.name}_end`, translation: last.translation.map((c) => (c / length) * 0.07) }) - 1];
      chain.push(last.children[0]);
    }
    springs.push({
      name: group.comment || nodes[root].name,
      joints: chain.map((node, i) => (i === chain.length - 1 ? { node } : {
        node,
        hitRadius: group.hitRadius,
        stiffness: group.stiffiness,
        gravityPower: group.gravityPower,
        gravityDir: fromUnity(group.gravityDir),
        dragForce: group.dragForce,
      })),
      ...(group.colliderGroups.length && { colliderGroups: group.colliderGroups }),
      ...(group.center >= 0 && { center: group.center }),
    });
  }
}

const meta0 = vrm0.meta;
const rangeMap = ({ xRange, yRange }) => ({ inputMaxValue: xRange, outputScale: yRange });
const cc0 = meta0.licenseName === "CC0";
const licenseUrl = cc0 ? "https://creativecommons.org/publicdomain/zero/1.0/" : meta0.otherLicenseUrl;
const license = new URL(cc0
  ? "https://cc0/?allowed_to_use_user=everyone&violent_expression=allow&sexual_expression=allow&corporate_commercial_use=allow&credit=unnecessary&redistribution=allow&modification=allow"
  : licenseUrl).searchParams;
const vrm1 = {
  specVersion: "1.0",
  meta: {
    name: displayName,
    version: meta0.version || "1.0",
    authors: [meta0.author || "VRoid Project"],
    ...(meta0.contactInformation && { contactInformation: meta0.contactInformation }),
    references: [meta0.title],
    licenseUrl: "https://vrm.dev/licenses/1.0/",
    otherLicenseUrl: licenseUrl,
    avatarPermission: license.get("allowed_to_use_user") === "everyone" ? "everyone" : "onlyAuthor",
    allowExcessivelyViolentUsage: license.get("violent_expression") === "allow",
    allowExcessivelySexualUsage: license.get("sexual_expression") === "allow",
    commercialUsage: license.get("corporate_commercial_use") === "allow" ? "corporation"
      : license.get("personal_commercial_use") === "profit" ? "personalProfit" : "personalNonProfit",
    allowPoliticalOrReligiousUsage: false, // the VRM 0 license does not mention these two
    allowAntisocialOrHateUsage: false,
    creditNotation: license.get("credit") === "unnecessary" ? "unnecessary" : "required",
    allowRedistribution: license.get("redistribution") === "allow",
    modification: license.get("modification") !== "allow" ? "prohibited"
      : license.get("redistribution") === "allow" ? "allowModificationRedistribution" : "allowModification",
  },
  humanoid: { humanBones },
  firstPerson: { meshAnnotations: meshes.map((_, mesh) => ({ node: meshNode(mesh), type: "auto" })) },
  lookAt: {
    type: vrm0.firstPerson.lookAtTypeName === "Bone" ? "bone" : "expression",
    offsetFromHeadBone: fromUnity(vrm0.firstPerson.firstPersonBoneOffset),
    rangeMapHorizontalInner: rangeMap(vrm0.firstPerson.lookAtHorizontalInner),
    rangeMapHorizontalOuter: rangeMap(vrm0.firstPerson.lookAtHorizontalOuter),
    rangeMapVerticalDown: rangeMap(vrm0.firstPerson.lookAtVerticalDown),
    rangeMapVerticalUp: rangeMap(vrm0.firstPerson.lookAtVerticalUp),
  },
  expressions,
};

const json = Buffer.from(JSON.stringify({
  asset: { version: "2.0", generator: "pi-avatar vrm0-to-vrm1" },
  extensionsUsed: ["VRMC_vrm", "VRMC_springBone", "VRMC_materials_mtoon", "KHR_materials_unlit"],
  scene: src.scene ?? 0,
  scenes: src.scenes,
  nodes, meshes, skins, materials, textures, images, samplers, accessors,
  bufferViews: views,
  buffers: [{ byteLength: binLength }],
  extensions: { VRMC_vrm: vrm1, VRMC_springBone: { specVersion: "1.0", colliders, colliderGroups, springs } },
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
console.log(`${output}: ${(fs.statSync(output).size / 1e6).toFixed(2)} MB, ${images.length} textures, ${springs.length} springs`);
