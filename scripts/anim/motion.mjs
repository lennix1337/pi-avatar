// Humanoid motion toolkit: glTF retargeting, pose authoring, clean-up and VRMA output.
// A motion is { fps, n, loop, p: Vector3[] (hips), q: { bone: Quaternion[] } } in VRM normalized local space.
import fs from "node:fs";
import { Euler, Matrix4, Quaternion, Vector3 } from "../../web/node_modules/three/build/three.module.js";
import { MeshoptDecoder } from "../../web/node_modules/three/examples/jsm/libs/meshopt_decoder.module.js";

await MeshoptDecoder.ready;
export { Quaternion, Vector3 };
export const FPS = 30;
export const V = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const RAD = Math.PI / 180;
/** Quaternion from XYZ Euler angles in degrees. */
export const deg = (x = 0, y = 0, z = 0) => new Quaternion().setFromEuler(new Euler(x * RAD, y * RAD, z * RAD));
/** XYZ Euler angles in degrees of a quaternion. */
export const angles = (q) => { const e = new Euler().setFromQuaternion(q); return [e.x, e.y, e.z].map((r) => Math.round((r / RAD) * 10) / 10); };
/** A small turn as a vector, its axis times its angle in radians, and back. */
export const vectorOf = (q) => { const s = q.w < 0 ? -1 : 1, v = new Vector3(q.x * s, q.y * s, q.z * s), l = v.length(); return l < 1e-9 ? v : v.multiplyScalar((2 * Math.atan2(l, q.w * s)) / l); };
export const turned = (v) => { const a = v.length(); return a < 1e-9 ? new Quaternion() : new Quaternion().setFromAxisAngle(v.clone().divideScalar(a), a); };
export const basis = (x, y, z) => new Matrix4().makeBasis(x, y, z);
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
/** Minimum-jerk easing: starts and stops with zero speed and acceleration. */
export const ease = (t) => { const x = clamp(t); return x * x * x * (x * (x * 6 - 15) + 10); };

const PARENT = { hips: null, spine: "hips", chest: "spine", upperChest: "chest", neck: "upperChest", head: "neck" };
const FINGERS = { Thumb: ["Metacarpal", "Proximal", "Distal"] };
for (const f of ["Index", "Middle", "Ring", "Little"]) FINGERS[f] = ["Proximal", "Intermediate", "Distal"];
for (const s of ["left", "right"]) {
  Object.assign(PARENT, {
    [`${s}Shoulder`]: "upperChest", [`${s}UpperArm`]: `${s}Shoulder`, [`${s}LowerArm`]: `${s}UpperArm`, [`${s}Hand`]: `${s}LowerArm`,
    [`${s}UpperLeg`]: "hips", [`${s}LowerLeg`]: `${s}UpperLeg`, [`${s}Foot`]: `${s}LowerLeg`, [`${s}Toes`]: `${s}Foot`,
  });
  for (const [f, parts] of Object.entries(FINGERS)) parts.forEach((part, i) => { PARENT[`${s}${f}${part}`] = i ? `${s}${f}${parts[i - 1]}` : `${s}Hand`; });
}
export const BONES = Object.keys(PARENT);
export const isFinger = (b) => /Thumb|Index|Middle|Ring|Little/.test(b);
export const LEGS = BONES.filter((b) => /Leg|Foot|Toes/.test(b));
export const SPINE = ["spine", "chest", "upperChest"];
export const UPPER = BONES.filter((b) => b !== "hips" && !LEGS.includes(b));

/** Reads a GLB into its JSON and an accessor reader. */
export function readGlb(file) {
  const b = fs.readFileSync(file), length = b.readUInt32LE(12), json = JSON.parse(b.toString("utf8", 20, 20 + length)), start = 28 + length;
  const views = json.bufferViews.map((v) => {
    const c = v.extensions?.EXT_meshopt_compression;
    if (!c) return b.subarray(start + (v.byteOffset ?? 0), start + (v.byteOffset ?? 0) + v.byteLength);
    const out = new Uint8Array(c.count * c.byteStride), at = start + (c.byteOffset ?? 0);
    MeshoptDecoder.decodeGltfBuffer(out, c.count, c.byteStride, b.subarray(at, at + c.byteLength), c.mode, c.filter);
    return out;
  });
  const read = (index) => {
    const a = json.accessors[index], bytes = views[a.bufferView], width = { SCALAR: 1, VEC3: 3, VEC4: 4 }[a.type], short = a.componentType === 5122;
    if (!short && a.componentType !== 5126) throw new Error(`component type ${a.componentType} is not supported`);
    const stride = json.bufferViews[a.bufferView].byteStride ?? width * (short ? 2 : 4), data = new DataView(bytes.buffer, bytes.byteOffset + (a.byteOffset ?? 0)), out = new Float32Array(a.count * width);
    for (let i = 0; i < a.count; i += 1) for (let c = 0; c < width; c += 1) out[i * width + c] = short ? Math.max(data.getInt16(i * stride + c * 2, true) / 32767, -1) : data.getFloat32(i * stride + c * 4, true);
    return out;
  };
  return { json, read };
}

/** Rest skeleton of a VRM 1.0 file: bone → world position, every rotation taken as identity. */
export function skeletonOf(file) {
  const { json } = readGlb(file), parent = [];
  json.nodes.forEach((n, i) => n.children?.forEach((c) => { parent[c] = i; }));
  const matrix = (i) => { const n = json.nodes[i], m = new Matrix4().compose(V(...n.translation ?? []), new Quaternion(...n.rotation ?? []), V(...n.scale ?? [1, 1, 1])); return parent[i] === undefined ? m : matrix(parent[i]).multiply(m); };
  const world = {};
  for (const [name, { node }] of Object.entries(json.extensions.VRMC_vrm.humanoid.humanBones)) if (PARENT[name] !== undefined) world[name] = V().setFromMatrixPosition(matrix(node));
  return world;
}

let REST;
/** Selects the skeleton every pose is solved on and every file is written with. */
export function useSkeleton(world) {
  REST = { world, local: {}, hip: world.hips.y };
  for (const b of BONES) REST.local[b] = PARENT[b] ? world[b].clone().sub(world[PARENT[b]]) : world[b].clone();
}
export const rest = () => REST;

const sourceName = (bone) => {
  const fixed = { hips: "pelvis", spine: "spine_01", chest: "spine_02", upperChest: "spine_03", neck: "neck_01", head: "head" }[bone];
  if (fixed) return fixed;
  const side = bone.startsWith("left") ? "_l" : "_r", rest_ = bone.replace(/^left|^right/, "");
  const part = { Shoulder: "clavicle", UpperArm: "upperarm", LowerArm: "lowerarm", Hand: "hand", UpperLeg: "thigh", LowerLeg: "calf", Foot: "foot", Toes: "ball" }[rest_];
  if (part) return part + side;
  const [, finger, joint] = rest_.match(/^(Thumb|Index|Middle|Ring|Little)(.*)$/);
  return `${finger === "Little" ? "pinky" : finger.toLowerCase()}_0${FINGERS[finger].indexOf(joint) + 1}${side}`;
};
const childOf = (bone) => {
  if (/Hand$/.test(bone)) return bone.replace("Hand", "MiddleProximal");
  if (/UpperArm|UpperLeg/.test(bone)) return bone.replace("Upper", "Lower");
  if (/LowerArm/.test(bone)) return bone.replace("LowerArm", "Hand");
  if (/LowerLeg/.test(bone)) return bone.replace("LowerLeg", "Foot");
  if (/Shoulder/.test(bone)) return bone.replace("Shoulder", "UpperArm");
  if (/Metacarpal/.test(bone)) return bone.replace("Metacarpal", "Proximal");
  if (/ThumbProximal/.test(bone)) return bone.replace("Proximal", "Distal");
  if (/Proximal/.test(bone)) return bone.replace("Proximal", "Intermediate");
  if (/Intermediate/.test(bone)) return bone.replace("Intermediate", "Distal");
  return null;
};

function poser({ json, read }, animation) {
  const parent = [], index = new Map();
  json.nodes.forEach((n, i) => { index.set(n.name, i); n.children?.forEach((c) => { parent[c] = i; }); });
  const tracks = new Map();
  for (const { sampler, target } of animation?.channels ?? []) {
    const s = animation.samplers[sampler];
    if (s.interpolation === "CUBICSPLINE") throw new Error("cubic source tracks are not supported");
    tracks.set(`${target.node}.${target.path}`, { times: read(s.input), values: read(s.output), step: s.interpolation === "STEP" });
  }
  const at = (node, path, t, fallback) => {
    const k = tracks.get(`${node}.${path}`), width = path === "rotation" ? 4 : 3;
    if (!k) return fallback;
    const last = k.times.at(-1);
    if (t > last && t < last + 0.1) { const f = Math.min(1, (t - last) * FPS), a = k.values.slice(-width), b = k.values.slice(0, width); return width === 4 ? new Quaternion(...a).slerp(new Quaternion(...b), f).toArray() : [...a].map((v, c) => v + (b[c] - v) * f); }
    let i = 0; while (i < k.times.length - 1 && k.times[i + 1] <= t) i += 1;
    const j = Math.min(i + 1, k.times.length - 1), f = i === j || k.step ? 0 : clamp((t - k.times[i]) / (k.times[j] - k.times[i]));
    const a = [...k.values.subarray(i * width, i * width + width)], b = k.values.subarray(j * width, j * width + width);
    if (width === 4) return new Quaternion(...a).slerp(new Quaternion(...b), f).toArray();
    return a.map((v, c) => v + (b[c] - v) * f);
  };
  const duration = Math.max(0, ...[...tracks.values()].map((k) => k.times.at(-1)));
  const world = (t) => {
    const cache = [];
    const of = (i) => {
      if (cache[i]) return cache[i];
      const n = json.nodes[i], q = new Quaternion(...at(i, "rotation", t, n.rotation ?? [0, 0, 0, 1])), p = V(...at(i, "translation", t, n.translation ?? [0, 0, 0]));
      if (parent[i] !== undefined) { const up = of(parent[i]); p.applyQuaternion(up.q).multiplyScalar(up.s).add(up.p); q.premultiply(up.q); return (cache[i] = { p, q, s: up.s * (n.scale?.[0] ?? 1) }); }
      return (cache[i] = { p, q, s: n.scale?.[0] ?? 1 });
    };
    return (bone) => of(index.get(sourceName(bone)));
  };
  return { duration, world };
}

/**
 * Retargets a source clip. The source rest pose is first turned, limb by limb, into the VRM T-pose.
 * `gap` closes loops whose last key is that many frames before the first one.
 */
export function retarget(file, restFile, { from = 0, to, speed = 1, loop = false, gap = 0 } = {}) {
  const restGlb = readGlb(restFile), pose = poser(restGlb, restGlb.json.animations?.[0]).world(0), fix = {};
  for (const b of BONES) {
    const child = childOf(b), turn = new Quaternion();
    if (child) turn.setFromUnitVectors(pose(child).p.clone().sub(pose(b).p).normalize(), REST.world[child].clone().sub(REST.world[b]).normalize());
    fix[b] = turn.multiply(pose(b).q).invert();
  }
  const glb = readGlb(file), { duration, world } = poser(glb, glb.json.animations[0]), end = to ?? duration + gap / FPS, n = Math.max(2, Math.round(((end - from) / speed) * FPS) + (loop ? 0 : 1));
  const scale = REST.hip / pose("hips").p.y, m = { fps: FPS, n, loop, p: [], q: Object.fromEntries(BONES.map((b) => [b, []])) };
  for (let f = 0; f < n; f += 1) {
    const now = world(from + ((end - from) * f) / (loop ? n : n - 1)), turned = {};
    for (const b of BONES) turned[b] = now(b).q.clone().multiply(fix[b]);
    for (const b of BONES) m.q[b].push(PARENT[b] ? turned[PARENT[b]].clone().invert().multiply(turned[b]) : turned[b]);
    m.p.push(now("hips").p.clone().multiplyScalar(scale));
  }
  return untwist(continuous(m));
}

/** Keeps neighbouring quaternions in the same hemisphere. */
export function continuous(m) {
  for (const list of Object.values(m.q)) for (let i = 0; i < list.length; i += 1) { list[i].normalize(); if (i ? list[i].dot(list[i - 1]) < 0 : list[i].w < 0) list[i].set(-list[i].x, -list[i].y, -list[i].z, -list[i].w); }
  return m;
}
export const twistOf = (q, axis) => { const d = q.x * axis.x + q.y * axis.y + q.z * axis.z, t = new Quaternion(axis.x * d, axis.y * d, axis.z * d, q.w); return t.lengthSq() < 1e-9 ? new Quaternion() : t.normalize(); };
const X = V(1), I = new Quaternion();
/** Moves part of the hand roll to the forearm, and what an elbow bends sideways to the roll of the upper arm: the hand stays where it was. */
export function untwist(m, share = 0.6) {
  for (const s of ["left", "right"]) for (let i = 0; i < m.n; i += 1) {
    const low = m.q[`${s}LowerArm`][i], way = V(s === "left" ? 1 : -1).applyQuaternion(low), roll = new Quaternion().setFromAxisAngle(X, -Math.atan2(way.y, way.z) * ease(Math.hypot(way.y, way.z) / 0.35));
    m.q[`${s}UpperArm`][i].multiply(roll); low.premultiply(roll.invert());
    const hand = m.q[`${s}Hand`][i], part = I.clone().slerp(twistOf(hand, X), share);
    m.q[`${s}LowerArm`][i].multiply(part); hand.premultiply(part.invert());
  }
  return m;
}

export const clone = (m) => ({ ...m, p: m.p.map((v) => v.clone()), q: Object.fromEntries(Object.entries(m.q).map(([b, l]) => [b, l.map((q) => q.clone())])) });
/** A still pose repeated for `n` frames. */
export const still = (n = 2) => ({ fps: FPS, n, loop: false, p: Array.from({ length: n }, () => REST.world.hips.clone()), q: Object.fromEntries(BONES.map((b) => [b, Array.from({ length: n }, () => new Quaternion())])) });
/** Samples a motion at a fractional frame, wrapping when it loops. */
export function sample(m, frame) {
  const f = m.loop ? ((frame % m.n) + m.n) % m.n : clamp(frame, 0, m.n - 1), i = Math.floor(f), j = m.loop ? (i + 1) % m.n : Math.min(i + 1, m.n - 1), k = f - i;
  return { p: m.p[i].clone().lerp(m.p[j], k), q: Object.fromEntries(BONES.map((b) => [b, m.q[b][i].clone().slerp(m.q[b][j], k)])) };
}
const fromSamples = (list, loop) => continuous({ fps: FPS, n: list.length, loop, p: list.map((s) => s.p), q: Object.fromEntries(BONES.map((b) => [b, list.map((s) => s.q[b])])) });
/** Resamples with a time map: output frame → source frame. */
export const remap = (m, n, map, loop = m.loop) => fromSamples(Array.from({ length: n }, (_, i) => sample(m, map(i))), loop);

/** Turns a take into a loop: its last `k` frames melt into the frames before its start. */
export function closeLoop(m, k) {
  const n = m.n - k, out = [];
  for (let i = 0; i < n; i += 1) { const a = sample({ ...m, loop: false }, i + k); if (i >= n - k) { const b = sample({ ...m, loop: false }, i - (n - k)), w = ease((i - (n - k) + 1) / (k + 1)); a.p.lerp(b.p, w); for (const bone of BONES) a.q[bone].slerp(b.q[bone], w); } out.push(a); }
  return fromSamples(out, true);
}
/** Plays a loop `times` times in a row. */
export const repeat = (m, times) => remap({ ...m, loop: true }, m.n * times, (i) => i);

/** Applies `change(quaternion, frame, seconds)` to the given bones. */
export function edit(m, bones, change) { for (const b of [bones].flat()) m.q[b].forEach((q, i) => change(q, i, i / FPS)); return continuous(m); }
/** Adds a fixed or time-varying rotation, in degrees, in the parent space of each bone. */
export const add = (m, turns, weight = () => 1) => { for (const [b, t] of Object.entries(turns)) edit(m, b, (q, i, s) => { const r = typeof t === "function" ? t(s, i) : t; q.premultiply(I.clone().slerp(deg(...r), weight(s, i))); }); return m; };
export function mean(list) { const base = list[0], sum = new Quaternion(0, 0, 0, 0); for (const q of list) { const s = q.dot(base) < 0 ? -1 : 1; sum.set(sum.x + q.x * s, sum.y + q.y * s, sum.z + q.z * s, sum.w + q.w * s); } return sum.normalize(); }
/** Scales how far bones travel around their own average. */
export function amplitude(m, bones, k) { for (const b of [bones].flat()) { const c = mean(m.q[b]), inv = c.clone().invert(); edit(m, b, (q) => { const d = inv.clone().multiply(q); if (d.w < 0) d.set(-d.x, -d.y, -d.z, -d.w); const a = 2 * Math.acos(clamp(d.w, -1, 1)), s = Math.sqrt(Math.max(0, 1 - d.w * d.w)); if (s > 1e-6) q.copy(c).multiply(new Quaternion().setFromAxisAngle(V(d.x / s, d.y / s, d.z / s), a * k)); }); } return m; }
/** Gaussian smoothing over time. */
export function smooth(m, bones, frames) {
  const r = Math.ceil(frames * 2), at = (l, i) => l[m.loop ? (i + l.length * 4) % l.length : clamp(i, 0, l.length - 1)];
  for (const b of [bones].flat()) m.q[b] = m.q[b].map((c, i) => { const s = new Quaternion(0, 0, 0, 0); for (let d = -r; d <= r; d += 1) { const q = at(m.q[b], i + d), w = Math.exp(-(d * d) / (2 * frames * frames)) * (q.dot(c) < 0 ? -1 : 1); s.set(s.x + q.x * w, s.y + q.y * w, s.z + q.z * w, s.w + q.w * w); } return s.normalize(); });
  return continuous(m);
}
/** Blends bones toward another motion of the same length. */
export function mix(m, other, bones, weight = 1) { for (const b of [bones].flat()) edit(m, b, (q, i, s) => q.slerp(sample(other, i).q[b], typeof weight === "function" ? weight(s, i) : weight)); return m; }
/** Swaps left and right. */
export function mirror(m) {
  const out = clone(m), flip = (b) => b.replace(/^left|^right/, (s) => (s === "left" ? "right" : "left"));
  for (const b of BONES) out.q[b] = m.q[flip(b)].map((q) => new Quaternion(q.x, -q.y, -q.z, q.w));
  out.p.forEach((v) => { v.x = -v.x; });
  return out;
}

/** World transforms of every bone at one frame. */
export function world(m, i) {
  const w = {};
  for (const b of BONES) { const up = w[PARENT[b]]; w[b] = up ? { q: up.q.clone().multiply(m.q[b][i]), p: REST.local[b].clone().applyQuaternion(up.q).add(up.p) } : { q: m.q[b][i].clone(), p: m.p[i].clone() }; }
  return w;
}

/** Two-bone solver: puts the end joint on `target`, bending toward `pole`; softens past `soft` of its full length. */
export function reach(m, i, [upper, lower, end], target, pole, bendAxisSign, w = world(m, i), soft = 0.97) {
  const root = w[upper].p, a = REST.local[lower].length(), b = REST.local[end].length(), to = target.clone().sub(root), full = (a + b) * 0.999;
  let d = to.length(); d = Math.max(Math.abs(a - b) + 0.01, d > full * soft ? full * (soft + (1 - soft) * (1 - Math.exp(-(d / full - soft) / (1 - soft)))) : d);
  const dir = to.normalize(), side = pole.clone().addScaledVector(dir, -pole.dot(dir)).normalize(), cos = clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1);
  const knee = root.clone().addScaledVector(dir, a * cos).addScaledVector(side, a * Math.sqrt(1 - cos * cos)), tip = root.clone().addScaledVector(dir, d);
  const hinge = side.clone().cross(dir).multiplyScalar(bendAxisSign).normalize();
  const basis = (along, restAlong, restHinge) => { const m1 = new Matrix4().makeBasis(restAlong, restHinge, restAlong.clone().cross(restHinge)), m2 = new Matrix4().makeBasis(along, hinge, along.clone().cross(hinge)); return new Quaternion().setFromRotationMatrix(m2.multiply(m1.transpose())); };
  const straight = (v, h) => v.clone().addScaledVector(h, -v.dot(h)).normalize(), restHinge = /Leg/.test(upper) ? V(1, 0, 0) : V(0, 1, 0);
  const qa = basis(knee.clone().sub(root).normalize(), straight(REST.local[lower], restHinge), restHinge), qb = basis(tip.clone().sub(knee).normalize(), straight(REST.local[end], restHinge), restHinge);
  m.q[upper][i].copy(w[PARENT[upper]].q).invert().multiply(qa); m.q[lower][i].copy(qa).invert().multiply(qb);
  return { q: qb, p: tip };
}
/** Leg solver with the foot kept at a world position and rotation. */
export function plant(m, i, side, ankle, foot, pole, soft) {
  const w = world(m, i), low = reach(m, i, [`${side}UpperLeg`, `${side}LowerLeg`, `${side}Foot`], ankle, pole ?? V(side === "left" ? 0.12 : -0.12, 0, 1).applyQuaternion(w.hips.q), 1, w, soft);
  m.q[`${side}Foot`][i].copy(low.q).invert().multiply(foot);
}
/** Rotation of a hand from the directions of its fingers and palm. */
export function palmTurn(side, fingers, palm) {
  const along = fingers.clone().normalize().multiplyScalar(side === "left" ? 1 : -1), up = palm.clone().negate(); up.addScaledVector(along, -up.dot(along)).normalize();
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(along, up, along.clone().cross(up)));
}
/** Arm solver. The roll of the hand is shared with the forearm; `roll` keeps it continuous between frames. */
export function grab(m, i, side, wrist, pole, hand, roll = {}) {
  const w = world(m, i), s = side === "left" ? 1 : -1, low = reach(m, i, [`${side}UpperArm`, `${side}LowerArm`, `${side}Hand`], wrist, pole, -s, w);
  const local = low.q.clone().invert().multiply(hand), t = twistOf(local, X); let angle = 2 * Math.atan2(t.x, t.w);
  angle -= 2 * Math.PI * Math.round((angle - (roll.angle ?? 0)) / (2 * Math.PI)); roll.angle = angle;
  const part = new Quaternion().setFromAxisAngle(X, angle * 0.6);
  m.q[`${side}LowerArm`][i].multiply(part); m.q[`${side}Hand`][i].copy(part.invert()).multiply(local);
}

const slope = (a, b, c, ta, tb, tc) => { const l = (b - a) / (tb - ta), r = (c - b) / (tc - tb); return l * r <= 0 ? 0 : (2 * l * r) / (l + r); };
/** Monotone cubic through keyed values: it holds on equal keys and never overshoots by itself. */
export function curve(keys, loop) {
  const t = keys.map((k) => k[0]), v = keys.map((k) => k[1]), n = keys.length, span = loop;
  const get = (i) => (loop ? [t[((i % n) + n) % n] + Math.floor(i / n) * span, v[((i % n) + n) % n]] : i < 0 || i >= n ? null : [t[i], v[i]]);
  const tangent = (i) => { const [a, b, c] = [get(i - 1), get(i), get(i + 1)]; return a && c ? slope(a[1], b[1], c[1], a[0], b[0], c[0]) : 0; };
  return (time) => {
    let x = time; if (loop) x = ((x - t[0]) % span + span) % span + t[0]; else x = clamp(x, t[0], t[n - 1]);
    let i = 0; while (i < n - 1 && t[i + 1] <= x) i += 1;
    const a = get(i), b = get(i + 1); if (!b) return a[1];
    const h = b[0] - a[0], k = (x - a[0]) / h, k2 = k * k, k3 = k2 * k;
    return (2 * k3 - 3 * k2 + 1) * a[1] + (k3 - 2 * k2 + k) * h * tangent(i) + (-2 * k3 + 3 * k2) * b[1] + (k3 - k2) * h * tangent(i + 1);
  };
}

/** Smooth seeded noise in −1…1; periodic when `loop` seconds are given. */
export function noise(seed, rate, loop) {
  const count = loop ? Math.max(3, Math.round(loop * rate)) : 512, step = loop ? loop / count : 1 / rate;
  let s = (seed * 2654435761) >>> 0; const values = Array.from({ length: count }, () => { s = (Math.imul(s ^ (s >>> 15), 2246822519) + 3266489917) >>> 0; return (s / 2 ** 31) - 1; });
  return curve(values.map((v, i) => [i * step, v]), loop || undefined);
}

/** Drops keys that linear interpolation reproduces within the tolerance. */
function thin(times, values, width, error) {
  const keep = [0]; let from = 0;
  for (let to = 2; to < times.length; to += 1) {
    for (let j = from + 1; j < to; j += 1) if (error(values, from, to, j, (times[j] - times[from]) / (times[to] - times[from])) > 0) { from = to - 1; keep.push(from); break; }
  }
  keep.push(times.length - 1);
  if (keep.every((k) => k === 0 || error(values, 0, 0, k, 0) <= 0)) keep.length = 1;
  return { times: keep.map((k) => times[k]), values: keep.flatMap((k) => [...values.slice(k * width, k * width + width)]) };
}
const angleError = (limit) => (v, a, b, j, k) => new Quaternion(...v.slice(a * 4, a * 4 + 4)).slerp(new Quaternion(...v.slice(b * 4, b * 4 + 4)), k).angleTo(new Quaternion(...v.slice(j * 4, j * 4 + 4))) - limit;
const lineError = (limit) => (v, a, b, j, k) => Math.max(...[0, 1, 2].map((c) => Math.abs(v[a * 3 + c] + (v[b * 3 + c] - v[a * 3 + c]) * k - v[j * 3 + c]))) - limit;

/** The same path with only the points a straight line would miss by more than a millimetre. */
export function straighten(points) {
  const keep = [points[0]]; let from = 0;
  for (let to = 2; to < points.length; to += 1) for (let j = from + 1; j < to; j += 1) {
    const [a, b, p] = [points[from], points[to], points[j]], k = (p[0] - a[0]) / (b[0] - a[0]);
    if (p.some((v, c) => c && Math.abs(a[c] + (b[c] - a[c]) * k - v) > 0.0008)) { from = to - 1; keep.push(points[from]); break; }
  }
  return [...keep, points.at(-1)];
}

/** Writes a VRMC_vrm_animation 1.0 GLB that animates only `bones`. `tight`: how far a turn may stray from what was made, in degrees. */
export function writeVrma(file, m, name, bones = BONES, tight = 0.25) {
  const frames = m.loop ? m.n + 1 : m.n, times = Array.from({ length: frames }, (_, i) => i / m.fps), chunks = [], json = { asset: { version: "2.0", generator: "pi-avatar scripts/build-anim.mjs" }, extensionsUsed: ["VRMC_vrm_animation"], scene: 0, scenes: [{ nodes: [0] }], nodes: [], accessors: [], bufferViews: [], animations: [{ name, channels: [], samplers: [] }] };
  let size = 0; const shared = new Map(), anim = json.animations[0];
  const store = (bytes, accessor) => { const key = `${accessor.type}${bytes.toString("base64")}`; if (shared.has(key)) return shared.get(key); json.bufferViews.push({ buffer: 0, byteOffset: size, byteLength: bytes.length }); chunks.push(bytes); size += bytes.length; json.accessors.push({ bufferView: json.bufferViews.length - 1, ...accessor }); shared.set(key, json.accessors.length - 1); return json.accessors.length - 1; };
  const floats = (a, type, extra) => store(Buffer.from(new Float32Array(a).buffer), { componentType: 5126, count: a.length / { SCALAR: 1, VEC3: 3 }[type], type, ...extra });
  const turns = (a) => store(Buffer.from(new Int16Array(a.map((x) => Math.round(clamp(x, -1, 1) * 32767))).buffer), { componentType: 5122, normalized: true, count: a.length / 4, type: "VEC4" });
  const channel = (node, path, k, output) => { anim.samplers.push({ input: floats(k.times, "SCALAR", { min: [k.times[0]], max: [k.times.at(-1)] }), output, interpolation: "LINEAR" }); anim.channels.push({ sampler: anim.samplers.length - 1, target: { node, path } }); };
  BONES.forEach((b, i) => json.nodes.push({ name: b, translation: REST.local[b].toArray().map((x) => +x.toFixed(5)), ...(BONES.some((c) => PARENT[c] === b) && { children: BONES.flatMap((c, j) => (PARENT[c] === b ? [j] : [])) }) }));
  json.extensions = { VRMC_vrm_animation: { specVersion: "1.0", humanoid: { humanBones: Object.fromEntries(BONES.map((b, i) => [b, { node: i }])) } } };
  const at = (l, i) => l[i % m.n];
  const hips = thin(times, times.flatMap((_, i) => at(m.p, i).toArray()), 3, lineError(0.0006));
  if (hips.times.length === 1) hips.times.push(times.at(-1)), hips.values.push(...hips.values);
  if (bones.includes("hips")) channel(0, "translation", hips, floats(hips.values, "VEC3"));
  BONES.forEach((b, i) => { if (!bones.includes(b)) return; const k = thin(times, times.flatMap((_, f) => at(m.q[b], f).toArray()), 4, angleError((isFinger(b) ? 1 : tight) * RAD)); channel(i, "rotation", k, turns(k.values)); });
  json.buffers = [{ byteLength: size }];
  const text = Buffer.from(JSON.stringify(json)), pad = (b, c) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4, c)]), head = pad(text, 32), body = pad(Buffer.concat(chunks), 0), out = Buffer.alloc(20);
  out.write("glTF", 0, "latin1"); out.writeUInt32LE(2, 4); out.writeUInt32LE(28 + head.length + body.length, 8); out.writeUInt32LE(head.length, 12); out.write("JSON", 16, "latin1");
  const second = Buffer.alloc(8); second.writeUInt32LE(body.length, 0); second.write("BIN\0", 4, "latin1");
  fs.writeFileSync(file, Buffer.concat([out, head, second, body]));
  return 28 + head.length + body.length;
}
