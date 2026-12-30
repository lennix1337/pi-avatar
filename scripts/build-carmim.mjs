// Builds models/carmim.vrm: Carmim, a blood mage. The skeleton, head and hands come from two official VRoid Studio samples;
// her hair, clothes, boots, ornaments and every line of her face are made here.
//
//   npm i --prefix <temp dir> sharp
//   SHARP_FROM=<temp dir> node scripts/build-carmim.mjs <AvatarSample_A.vrm> <AvatarSample_B.vrm> <out.vrm>
import { add, along, clamp, cross, curve, dice, dome, dot, inside, lerp, mix, mixSkins, mul, rgb, sheet, skinFrom, smooth, sub, svg, unit } from "./pano.mjs";
import { CHAINS, HIPS, WAIST_Y, armSkin, chainDrops, direction, legSkin, measure, measuring, ringAt, skirtSkin, spineZ } from "./medidas.mjs";
import { crop, cut, encode, inpaint, linearGradient, loadSource, luma, materials, paintOver, partOf, pieces, png, radialGradient, ramp, recolour, sharp, subset, writeVrm } from "./vroid.mjs";

const [fileA, fileB, output] = process.argv.slice(2);
if (!output) {
  console.error("usage: SHARP_FROM=<dir with sharp> node scripts/build-carmim.mjs <AvatarSample_A.vrm> <AvatarSample_B.vrm> <out.vrm>");
  process.exit(2);
}
const { PI, sin, cos, hypot, min, max, floor, round, abs, sign } = Math;
const random = dice(41);
const A = loadSource(fileA);
const B = loadSource(fileB);

const CRIMSON = "#dc1f3a";
const DEEP = "#80031f";
const BONE = "#f4f1ea";

// ---------------------------------------------------------------- skeleton
const HEAD = "J_Bip_C_Head";
const NECK = "J_Bip_C_Neck";
const CHEST = "J_Bip_C_UpperChest";
const bones = new Map(); // name -> { parent, at }
const bone = (name, parent, where) => { bones.set(name, { parent, at: where }); return name; };
for (const [i, node] of B.json.nodes.entries()) {
  if (node.mesh !== undefined || node.name === "secondary" || /Skirt|^J_Sec_Hair/.test(node.name)) continue;
  bone(node.name, B.json.nodes[B.parent[i]]?.name, B.world(i));
}
const springs = [];

// ---------------------------------------------------------------- her body, to measure clothes on
const body = partOf(B, /Body_00_SKIN/);
const bodyPieces = pieces(body).sort((a, b) => b.pos.length - a.pos.length);
const torso = bodyPieces[0];
const legPieces = bodyPieces.filter((p) => p.y[1] > 0.7 && p.y[0] < 0.2 && p.y[0] > 0.1);
const armPieces = bodyPieces.filter((p) => p.y[0] > 1.1 && p.pos.length > 400 && p.x[1] - p.x[0] > 0.3);
const join = (list) => ({ pos: list.flatMap((p) => p.pos), nor: list.flatMap((p) => p.nor), skin: list.flatMap((p) => p.skin) });
const legs = join(legPieces);
const arms = join(armPieces);
const { skirtPoint, top, sleeve, armAt } = measuring({ trunk: torso, arms, legs, upper: join([torso, ...armPieces]) });

// ---------------------------------------------------------------- hair
// Hair is cut from surfaces: a lock is a strip of one, with a round back, a flat inside and a straight end.
const SKULL = [0, 1.405, -0.022];
const HAIR = { side: 0.102, up: 0.119, front: 0.121, back: 0.127 };
/** A point of the hair on her head: `theta` around, `rise` from the ears to the crown, in radians. */
const onHead = (theta, rise) => [SKULL[0] + HAIR.side * sin(theta) * cos(rise), SKULL[1] + HAIR.up * sin(rise), SKULL[2] + (cos(theta) > 0 ? HAIR.front : HAIR.back) * cos(theta) * cos(rise)];
const CROWN = PI / 2;
/** A surface along lines of points, from s = -1 to 1 across and t = 0 to 1 along. */
const surface = (points) => {
  const at = (s, t) => curve(points(s), t);
  const normal = (s, along) => {
    const e = 0.004;
    const t = max(0.03, along); // at the crown every line meets
    const down = sub(at(s, min(1, t + e)), at(s, max(0, t - e)));
    const side = sub(at(min(1.2, s + e * 5), t), at(max(-1.2, s - e * 5), t));
    const n = unit(cross(down, side));
    const p = sub(at(s, t), [0, at(s, t)[1] > SKULL[1] ? SKULL[1] : at(s, t)[1], SKULL[2]]);
    return dot(n, p) < 0 ? mul(n, -1) : n;
  };
  return { at, normal };
};
const HEM = 0.80;
const backX = [[HEM - 0.1, 0.226], [HEM, 0.212], [1.0, 0.164], [1.2, 0.124], [1.27, 0.112], [1.36, 0.103]];
const backZ = [[HEM - 0.1, -0.172], [HEM, -0.163], [0.95, -0.146], [1.1, -0.136], [1.27, -0.141], [1.36, -0.148]];
const backCurve = [[HEM, 0.030], [1.0, 0.028], [1.2, 0.034], [1.27, 0.050], [1.36, 0.095]];
const backHair = surface((s) => {
  const theta = PI - s * 1.72;
  const fall = [1.33, 1.28, 1.21, 1.12, 1.02, 0.92, 0.85, HEM].map((y) => [along(backX, y) * (s - 0.10 * s ** 3) / 0.9, y, along(backZ, y) + along(backCurve, y) * abs(s) ** 2.2]);
  return [CROWN, 1.15, 0.8, 0.45, 0.1].map((rise) => onHead(theta, rise)).concat(fall);
});
const fringe = surface((s) => {
  const theta = s * 0.80;
  return [CROWN, 1.2, 0.9, 0.62, 0.36, 0.14, -0.02].map((rise) => { const p = onHead(theta, rise); return [p[0], p[1], p[2] - 0.006 * smooth(0.5, 0, rise) * cos(theta)]; });
});
/** The straight locks before her ears. */
const JAW = 1.276;
const cheek = (side, end) => surface((s) => {
  const theta = side * (1.10 + s * 0.42);
  const [x, , z] = onHead(theta, 0);
  const fall = [1.375, 1.345, 1.312].concat(end);
  return [CROWN, 1.2, 0.85, 0.5, 0.2, 0].map((rise) => onHead(theta, rise)).concat(fall.map((y) => { const k = smooth(1.40, JAW, y); return [x * (1 - 0.075 * k), y, z + 0.004 * k]; }));
});
/** One long lock in front of her right shoulder. */
const LONG_END = 1.062;
const long = surface((s) => {
  const theta = -(1.02 + s * 0.30);
  const [x, , z] = onHead(theta, 0);
  const line = [[1.36, x * 0.98, z], [1.29, -0.086, 0.044], [1.225, -0.078, 0.080], [1.165, -0.070, 0.121], [1.128, -0.067, 0.133], [1.106, -0.066, 0.137], [1.084, -0.065, 0.138], [LONG_END, -0.064, 0.138]];
  return [CROWN, 1.2, 0.85, 0.5, 0.2].map((rise) => onHead(theta, rise)).concat(line.map(([y, cx, cz], i) => (i ? [cx - s * 0.015 * (1 - 0.35 * smooth(1.2, LONG_END, y)), y, cz - 0.004 * s * s] : [cx, y, cz])));
});

/** How far along the surface (0..1) it reaches a height, on its way down. */
const reach = (made, s, y) => { let t = 0; while (t < 1 && made.at(s, t)[1] > y) t += 0.004; return min(t, 1); };
/** Weights along a strand of bones: `heights` of its joints, from the root. */
const strand = (names, heights, y) => {
  if (y >= heights[0]) return [[HEAD, 1]];
  const last = names.length - 2;
  const k = min(last, heights.findLastIndex((h) => y <= h));
  const f = clamp((heights[k] - y) / (heights[k] - heights[k + 1]));
  const before = 0.5 * (1 - smooth(0, 0.5, f));
  const after = k < last ? 0.5 * smooth(0.5, 1, f) : 0;
  return [[names[k], 1 - before - after], [k ? names[k - 1] : HEAD, before], ...(after ? [[names[k + 1], after]] : [])].filter(([, w]) => w > 0);
};
function hang(name, made, s, heights, { stiffness, radius, gravity = 0.1 }) {
  const names = heights.map((y, k) => bone(`Hair_${name}_${k}`, k ? `Hair_${name}_${k - 1}` : HEAD, made.at(s, reach(made, s, y))));
  springs.push({ name: "Hair", colliderGroups: ["upper"], joints: names.map((node, k) => (k === names.length - 1 ? { node } : { node, hitRadius: radius, stiffness: stiffness * (1 - 0.1 * k), gravityPower: gravity, gravityDir: [0, -1, 0], dragForce: 0.4 })) });
  return (y) => strand(names, heights, y);
}
const BACK_AT = [-0.9, -0.45, 0, 0.45, 0.9];
const backStrands = BACK_AT.map((s, i) => hang(`Back${i}`, backHair, s, [1.36, 1.27, 1.16, 1.05, 0.95, 0.86, HEM], { stiffness: 0.8, radius: 0.03 }));
const backSkin = (s, y) => { const x = clamp((s - BACK_AT[0]) / 0.45, 0, 3.999); const i = floor(x); const f = smooth(0, 1, x - i); return mixSkins([[backStrands[i](y), 1 - f], [backStrands[i + 1](y), f]]); };
const cheeks = Object.fromEntries([["L", 1], ["R", -1]].map(([name, side]) => { const made = cheek(side, JAW); return [name, { side, made, skin: hang(`Cheek${name}`, made, 0, [1.375, 1.335, JAW], { stiffness: 1.4, radius: 0.012 }) }]; }));
const longSkin = hang("Long", long, 0, [1.36, 1.28, 1.20, 1.13, LONG_END], { stiffness: 2.6, radius: 0.028 });
const fringeSkin = hang("Fringe", fringe, 0, [1.455, 1.43, 1.404], { stiffness: 1.6, radius: 0.012 });

/**
 * A lock of `made` around the line `s`: `half` its half width in s, `lift` over the surface, `thick` its back; `to` where it ends and
 * `end(x)` the shape of the cut, in t, from -1 to 1 across. `box` and `inner`: its place in the picture, outside and inside.
 */
function lock(made, { s, half, lift = 0, thick = 0.004, to = 1, end = () => 0, rows = 26, columns = 6, box, inner, skin, narrow = 0 }) {
  const place = (x, v) => {
    const t = to * v + end(x) * smooth(0.72, 1, v);
    const width = half * (1 - narrow * smooth(0.72, 1, v) ** 1.5);
    return { s: s + x * width, t: clamp(t), v };
  };
  const make = (offset, area, cols) => sheet(cols, rows, (u, v) => {
    const x = (u * 2 - 1) * (offset < 0 ? 0.94 : 1);
    const p = place(x, v);
    const n = made.normal(p.s, p.t);
    const swell = Math.sqrt(max(0, 1 - 0.97 * x * x)) * smooth(-0.02, 0.42, v) * (1 - 0.75 * smooth(0.9, 1, v) ** 2);
    const pos = add(made.at(p.s, p.t), mul(n, lift * smooth(0, 0.22, v) + offset * swell - (offset < 0 ? 0.0006 : 0)));
    return { pos, uv: [lerp(area[0], area[2], u), lerp(max(area[1], 0.03), min(area[3], 0.996), p.t)], skin: skin(p.s, pos[1]) };
  }, (p, i) => { const [r, c] = [floor(i / (cols + 1)), i % (cols + 1)]; const q = place((c / cols) * 2 - 1, r / rows); return mul(made.normal(q.s, q.t), sign(offset)); });
  const outer = make(thick, box, columns);
  // Light rolls over the whole head, not over each lock alone.
  outer.nor = outer.nor.map((n, i) => { const [r, c] = [floor(i / (columns + 1)), i % (columns + 1)]; const q = place((c / columns) * 2 - 1, r / rows); return unit(add(mul(n, 0.45), mul(made.normal(q.s, q.t), 0.55))); });
  return { outer, inner: make(-thick * 0.35, inner, 2) };
}

const COLUMNS = 6;
const outerBox = (k, v1 = 1) => [(k % COLUMNS) / 8 + 0.002, 0, ((k % COLUMNS) + 1) / 8 - 0.002, v1];
const innerBox = (k) => [0.75 + (k % 2) / 8 + 0.002, 0, 0.75 + ((k % 2) + 1) / 8 - 0.002, 1];
const hair = { back: [], front: [] };
const wearLock = (list, made, options) => { const { outer, inner } = lock(made, options); list.push(outer, inner); };
{
  // Below the crown a shell of hair closes what the locks leave open.
  const shell = sheet(40, 12, (u, v) => {
    const theta = (u - 0.5) * 2 * PI;
    const low = lerp(0.42, -0.35, smooth(0.75, 1.25, abs(theta)));
    const p = onHead(theta, lerp(1.57, low, v));
    const s = clamp((PI - abs(theta)) / 1.72, 0, 1);
    return { pos: add(SKULL, mul(sub(p, SKULL), 0.968)), uv: [lerp(0.13, 0.245, abs((u * 8) % 2 - 1)), 0.02 + 0.2 * v], skin: [[HEAD, 1]] };
  }, (p) => sub(p, SKULL));
  hair.back.push(shell);

  const BACK = 13;
  for (let i = 0; i < BACK; i++) {
    const s = lerp(-0.95, 0.95, i / (BACK - 1));
    const level = i % 2;
    const slant = (random() - 0.5) * 0.010;
    wearLock(hair.back, backHair, {
      s, half: 0.103, lift: level ? 0.0035 : -0.002, thick: 0.0062, to: 0.975 + (level ? 0 : 0.012) + 0.008 * random(), end: (x) => slant * 1.6 * x - 0.006 * x * x, rows: 34, columns: 5, box: outerBox(i * 5 + 1), inner: innerBox(i), skin: backSkin,
    });
  }
  for (const s of [-1.12, 1.12]) wearLock(hair.back, backHair, { s, half: 0.13, lift: 0.0015, thick: 0.006, to: 0.985, end: (x) => -0.006 * x * x, rows: 34, columns: 6, box: outerBox(s > 0 ? 2 : 4), inner: innerBox(0), skin: backSkin });
  // Under them, locks of the inside, seen from the front on both sides of her body.
  for (let i = 0; i < 8; i++) {
    const s = lerp(-0.86, 0.86, i / 7);
    wearLock(hair.back, backHair, { s, half: 0.135, lift: -0.012, thick: 0.003, to: 0.962, end: (x) => -0.005 * x * x, rows: 24, columns: 4, box: innerBox(i), inner: innerBox(i + 1), skin: backSkin });
  }

  const FRINGE = 9;
  for (let i = 0; i < FRINGE; i++) {
    const s = lerp(-0.90, 0.90, i / (FRINGE - 1));
    const slant = (random() - 0.5) * 0.004;
    wearLock(hair.front, fringe, {
      s, half: 0.150, lift: i % 2 ? 0.0022 : -0.0012, thick: 0.0042, to: 0.988 - 0.010 * (1 - abs(s)) ** 2 + 0.010 * random(), end: (x) => slant * 2.5 * x - 0.007 * x ** 4, rows: 26, columns: 5, narrow: 0.05, box: outerBox(i * 5), inner: innerBox(i), skin: (_, y) => fringeSkin(y),
    });
  }
  for (const { side, made, skin } of Object.values(cheeks)) {
    // Many thin strands, each of its own length and with its own slanted tip.
    const STRANDS = 8;
    for (let i = 0; i < STRANDS; i++) {
      const s = lerp(-0.86, 0.90, i / (STRANDS - 1)) + (random() - 0.5) * 0.08;
      const slant = (i % 2 ? 1 : -1) * (0.008 + random() * 0.016);
      wearLock(hair.front, made, { s, half: 0.19 + random() * 0.08, lift: [0, 0.0035, 0.0012, 0.0048][i % 4], thick: 0.0034, to: [0.955, 0.985, 0.935, 0.97, 0.99, 0.945, 0.975, 0.93][(i * 3 + (side > 0 ? 0 : 5)) % 8], end: (x) => slant * x - 0.022 * x * x, rows: 32, columns: 4, narrow: 0.55, box: outerBox(i + (side > 0 ? 0 : 3)), inner: innerBox(i), skin: (_, y) => skin(y) });
    }
  }
  [[-0.45, 0.62, 0.001, 0.985], [0.45, 0.62, 0.003, 1]].forEach(([s, half, lift, to], i) => {
    wearLock(hair.back, long, { s, half, lift, thick: 0.007, to, end: (x) => 0.006 * x, rows: 34, columns: 6, narrow: 0.45, box: outerBox(i * 2 + 1), inner: innerBox(i), skin: (_, y) => longSkin(y) });
  });
}
/** A teardrop, tip up. */
function drop(centre, up, front, wide, high, skin, box, columns = 14, rows = 12) {
  const side = unit(cross(up, front));
  const face = cross(side, up);
  return sheet(columns, rows, (u, v) => {
    const a = u * 2 * PI;
    const t = v * PI;
    const r = wide * 1.12 * sin(t) * sin(t / 2) ** 1.35;
    // u = 0.5 looks to the front.
    return { pos: add(centre, add(mul(up, (high / 2) * cos(t)), add(mul(side, -sin(a) * r), mul(face, -cos(a) * r)))), uv: [lerp(box[0], box[2], 0.01 + 0.98 * u), lerp(box[1], box[3], 0.01 + 0.98 * v)], skin };
  }, (p) => sub(p, centre));
}
// What still runs from the ends of her hair.
const drips = [];
{
  const drip = (made, s, from, length, wide, skinOf) => {
    const start = made.at(s, from);
    const n = made.normal(s, from);
    drips.push(sheet(8, 9, (u, v) => {
      const a = u * 2 * PI;
      // A thread that swells into a drop.
      const r = wide * (0.34 + 0.30 * (1 - smooth(0, 0.35, v)) + 0.66 * smooth(0.45, 0.80, v)) * Math.sqrt(max(0, 1 - smooth(0.80, 1.0, v) ** 2));
      const p = [start[0] + cos(a) * r, start[1] - length * v, start[2] + sin(a) * r * 0.8 + n[2] * 0.002];
      return { pos: p, uv: [0.5 + 0.5 * cos(a) * 0.9, v], skin: skinOf(s, p[1]) };
    }, (p) => [p[0] - start[0], 0, p[2] - start[2]]));
  };
  for (const [s, length, wide] of [[-0.80, 0.055, 0.0048], [-0.43, 0.034, 0.0040], [-0.12, 0.062, 0.0052], [0.30, 0.040, 0.0042], [0.62, 0.070, 0.0054], [0.90, 0.030, 0.0040]]) drip(backHair, s, 0.985, length, wide, backSkin);
  for (const { made, skin } of Object.values(cheeks)) drip(made, -0.15, 0.935, 0.034, 0.0030, (_, y) => skin(y));
  drip(long, 0.1, 0.98, 0.028, 0.0034, (_, y) => longSkin(y));
}
/** How far her hair reaches from a point along a direction. */
const hairPoints = [...hair.back, ...hair.front].flatMap((h) => h.pos);
const reachOf = (from, normal, width) => hairPoints.reduce((far, p) => { const q = sub(p, from); const out = dot(q, normal); return out > far && hypot(...sub(q, mul(normal, out))) < width ? out : far; }, 0);

// ---------------------------------------------------------------- face
const FACE_PARTS = [0.5, 0, 1, 1];
const EYES = [0, 0.5, 0.5, 1];
const SKIN_CROP = [0, 0, 0.5, 0.5];
const iris = partOf(B, /EyeIris/);
// The highlight sits on a copy of the iris, just above it, so that a face shape can hide it.
const SHINE_SHIFT = 0.21;
const face = { parts: partOf(B, /FaceMouth/), iris, shine: { ...iris, pos: iris.pos.map((p) => add(p, [0, 0, 0.0012])), uv: iris.uv.map(([u, v]) => [u, v - SHINE_SHIFT]) }, skin: partOf(B, /Face_00_SKIN/) };
pieces(partOf(B, /EyeHighlight/)).filter((p) => p.u[0] > 0.5).forEach((p, i) => { face[`lid${i}`] = p; });
const targetNames = face.skin.targetNames;
{
  const blend = [["Fcl_MTH_Fun", 0.30], ["Fcl_BRW_Angry", 0.22], ["Fcl_BRW_Fun", 0.15], ["Fcl_EYE_Fun", 0.10], ["Fcl_HA_Fung1_Up", 1]].map(([name, w]) => [targetNames.indexOf(name), w]);
  for (const p of Object.values(face)) {
    p.pos = p.pos.map((q, i) => blend.reduce((s, [t, w]) => add(s, mul(p.targets[t].pos[i], w)), q));
    // Older and sharper: the outer corners of the eyes rise, the jaw narrows to a longer chin.
    if (p === face.iris || p === face.shine) p.pos = p.pos.map(([x, y, z]) => [sign(x) * (0.0385 + (abs(x) - 0.0385) * 1.19), 1.3695 + (y - 1.3695) * 1.17, z]);
    p.pos = p.pos.map(([x, y, z]) => {
      const eye = smooth(0.030, 0.012, abs(y - 1.374)) * smooth(0.02, 0.04, z);
      const jaw = smooth(1.345, 1.295, y);
      return [x * (1 - 0.075 * jaw), y + eye * 0.075 * (min(abs(x), 0.07) - 0.036) - 0.0035 * smooth(1.33, 1.29, y), z];
    });
  }
}

// ---------------------------------------------------------------- the coat
const spineOut = (p) => [p[0], 0.02, p[2] - spineZ(p[1])];
const shoulders = (theta, y, r) => {
  if (y >= 1.13) return y > 1.24 && cos(theta) > 0.4 ? min(r, lerp(0.078, 0.054, smooth(1.24, 1.275, y))) : min(r, 0.2 - 0.096 * smooth(0.8, 0.97, abs(sin(theta))));
  return r;
};
const HEIGHTS = [1.272, 1.264, 1.255, 1.246, 1.236, 1.224, 1.208, 1.19, 1.17, 1.15, 1.13, 1.11, 1.09, 1.07, 1.05, 1.03, 1.01, 0.99, 0.972, 0.955, 0.94, 0.925];
const shirt = top({ heights: HEIGHTS, gap: () => 0.0035, fall: shoulders, columns: 96, smoothing: 2, swing: 0 });
const coat = top({ heights: HEIGHTS, gap: (y) => lerp(0.0078, 0.0062, smooth(1.1, 1.0, y)), fall: shoulders, columns: 96, smoothing: 3, swing: 0 });
/** The front edge of the coat, from her neck to the waist: angle and height. */
const EDGE = [[0.56, 1.272], [0.47, 1.236], [0.385, 1.18], [0.30, 1.12], [0.215, 1.06], [0.15, 1.00], [0.12, 0.972], [0.10, 0.925]];
// Only what the opening shows of the shirt, with a margin: further round it would come through the coat when she bends.
const shirtFront = subset(shirt.part, (tri) => tri.every((v) => abs(shirt.part.uv[v][0] - 0.5) * 2 * PI < min(0.72, along([...EDGE].reverse().map(([t, y]) => [y, t]), shirt.part.pos[v][1]) + 0.20)));

// ---- the collar stands around her neck, open in front, and turns out at the top
const COLLAR_OPEN = 0.50;
const neckRing = measure(torso, [0, 1.268, spineZ(1.268)], 0.006, 0.09);
const collarAt = (u, v, extra = 0) => {
  const theta = lerp(COLLAR_OPEN - 0.10 * v, 2 * PI - COLLAR_OPEN + 0.10 * v, u);
  const front = 0.5 + 0.5 * cos(theta);
  const height = 0.050 + 0.020 * front ** 3;
  const r = min(ringAt(neckRing, theta), 0.056) + 0.004 + 0.004 * front + (0.020 + 0.018 * front ** 2) * v ** 1.7 + extra;
  const d = direction(theta);
  return { theta, pos: [d[0] * r, 1.254 + height * v, spineZ(1.268) + d[2] * r - 0.006 * v] };
};
const collarSkin = (v) => mixSkins([[[[CHEST, 1]], 1 - smooth(0.05, 0.6, v) * 0.75], [[[NECK, 1]], smooth(0.05, 0.6, v) * 0.75 + 1e-6]]);
const collarSheet = (extra, way) => sheet(56, 8, (u, v) => ({ pos: collarAt(u, v, extra).pos, skin: collarSkin(v) }), (p) => mul(spineOut(p), way));
const collar = { outer: collarSheet(0.0008, 1), inner: collarSheet(-0.0008, -1) };
// The shirt's own low collar.
const bandAt = (u, v) => {
  const theta = lerp(-0.85, 0.85, u);
  const d = direction(theta);
  const low = shirt.at(theta, 1.246);
  const r = lerp(max(ringAt(neckRing, theta), hypot(low[0], low[2] - spineZ(1.268))) + 0.002, min(ringAt(neckRing, theta), 0.056) + 0.001, v ** 0.6);
  return [d[0] * r, 1.244 + 0.034 * v, spineZ(1.268) + d[2] * r];
};
const band = sheet(40, 3, (u, v) => ({ pos: bandAt(u, v), skin: collarSkin(v * 0.7) }), spineOut);

// In front the skirts turn at the crease of the hip and not at the joint inside it, or a raised thigh would push them into her belly.
const follows = {};
for (const [s, x] of [["L", 0.068], ["R", -0.068]]) follows[bone(`Lap_${s}`, HIPS, [x, 0.925, 0.10])] = [`J_Bip_${s}_UpperLeg`, 0.66];
const isFront = (c) => cos(((c + 0.5) / CHAINS) * 2 * PI) > 0;
const chainName = (c) => (isFront(c) ? `SkirtFront_${c}` : `Skirt_${c}`);
const lapSkin = (theta, d) => {
  const lap = 0.7 * smooth(-0.45, 0.25, cos(theta)) * smooth(0.03, 0.13, d);
  const left = smooth(-0.55, 0.55, sin(theta));
  const own = skirtSkin(theta, d).map(([name, w]) => [name.replace(/^Skirt_(\d)/, (_, c) => chainName(+c)), w]);
  return mixSkins([[own, 1 - lap], [[["Lap_L", left], ["Lap_R", 1 - left]], lap + 1e-6]]);
};

// ---- the skirt of the coat: two halves, open in front, longer behind, each ending in a point
const FLARE = 0.70;
for (let c = 0; c < CHAINS; c++) {
  const theta = ((c + 0.5) / CHAINS) * 2 * PI;
  const back = cos(theta) < 0;
  const names = chainDrops(c).map((d, k) => bone(`${chainName(c)}_${k}`, k ? `${chainName(c)}_${k - 1}` : back ? HIPS : theta < PI ? "Lap_L" : "Lap_R", skirtPoint(theta, d, 0.01, FLARE)));
  springs.push({ name: "Skirt", colliderGroups: ["legs"], joints: names.map((node, k) => (k === names.length - 1 ? { node } : { node, hitRadius: back && k > 1 ? 0.055 : 0.02, stiffness: 1.8, gravityPower: 0.12, gravityDir: [0, -1, 0], dragForce: 0.45 })) });
}
const SPLIT = 0.05;
/** `u` from the front edge to the slit behind, `v` from waist to hem. */
const panelAt = (side, u, v, extra = 0) => {
  const long = 0.338 - 0.030 * smooth(0.0, 0.16, u) * smooth(0.42, 0.16, u) + 0.185 * smooth(0.48, 0.86, u) - 0.045 * smooth(0.86, 1, u);
  const d = v * long;
  const open = 0.03 + 0.60 * smooth(0.02, 0.30, d) + 0.25 * max(0, d - 0.25);
  const theta = side * lerp(open, PI - SPLIT * smooth(0.10, 0.3, d) + 0.03 * smooth(0.12, 0, d), u);
  const free = max(0, d - 0.02);
  const fold = 0.050 * free * cos(u * PI * 7 + 0.4) - 0.012 * smooth(0.12, 0, u) * smooth(0, 0.2, d);
  return { theta, d, pos: skirtPoint(theta, d, 0.0078 + 0.004 * smooth(0, 0.06, d) + fold + extra, FLARE) };
};
const panelSkin = (p) => lapSkin(p.theta, p.d);
const outwards = (p) => [p[0], 0.0, p[2]];
const panels = [1, -1].map((side) => {
  const make = (extra, way) => sheet(48, 16, (u, v) => { const p = panelAt(side, u, v, extra); return { pos: p.pos, uv: [side > 0 ? 0.5 + u / 2 : 0.5 - u / 2, 0.004 + 0.992 * v], skin: panelSkin(p) }; }, (p) => mul(outwards(p), way));
  return { side, outer: make(0.0006, 1), inner: make(-0.0006, -1) };
});
/** A thin round piping along points of { at, out, skin }. */
const piping = (line, wide) => {
  const middle = [];
  return sheet(5, line.length - 1, (u, v, _, r) => {
    const { at, out, skin } = line[r];
    const way = unit(sub(line[min(r + 1, line.length - 1)].at, line[max(0, r - 1)].at));
    const side = unit(cross(out, way));
    const a = u * 2 * PI;
    middle.push(at);
    return { pos: add(at, add(mul(side, cos(a) * wide), mul(cross(way, side), sin(a) * wide))), uv: [0.5, 0.5], skin };
  }, (p, i) => sub(p, middle[i]));
};
const pipes = [];
for (const { side } of panels) {
  const edge = [...Array.from({ length: 13 }, (_, i) => [0, 0.03 + 0.97 * (i / 12)]), ...Array.from({ length: 48 }, (_, i) => [(i + 1) / 48, 1])];
  pipes.push(piping(edge.map(([u, v]) => { const p = panelAt(side, u, v); return { at: p.pos, out: direction(p.theta), skin: panelSkin(p) }; }), 0.0019));
}
// Up one front edge of the collar, around its top, and down the other.
const COLLAR_LINE = [...Array.from({ length: 8 }, (_, i) => [0, i / 8]), ...Array.from({ length: 57 }, (_, i) => [i / 56, 1]), ...Array.from({ length: 8 }, (_, i) => [1, 1 - (i + 1) / 8])];
pipes.push(piping(COLLAR_LINE.map(([u, v]) => { const p = collarAt(u, v); return { at: p.pos, out: direction(p.theta), skin: collarSkin(v) }; }), 0.0016));
// A ribbon at the foot of the low collar, where the cord of the vial begins.
pipes.push(piping(Array.from({ length: 25 }, (_, i) => { const u = i / 24; const [p, theta] = [bandAt(u, 0.22), lerp(-0.85, 0.85, u)]; return { at: p, out: direction(theta), skin: collarSkin(0.15) }; }), 0.0017));
for (const side of [1, -1]) pipes.push(piping(Array.from({ length: 41 }, (_, i) => { const [t, y] = curve(EDGE, i / 40); const p = coat.at(side * t, y); return { at: p, out: direction(side * t), skin: coat.skinAt(p, side * t) }; }), 0.0017));

// ---- the pleated skirt under it
const PLEATS = 26;
const under = sheet(PLEATS * 6, 8, (u, v) => {
  const theta = (u + 0.5) * 2 * PI;
  const d = v * 0.292;
  const f = (u * PLEATS) % 1;
  const pleat = f < 0.78 ? f / 0.78 : 1 - (f - 0.78) / 0.22;
  return { pos: skirtPoint(theta, d, 0.0005 + 0.034 * max(0, d - 0.02) * pleat + 0.010 * smooth(0.80, 0.97, cos(theta)) * smooth(0.02, 0.16, d), FLARE * 0.80), skin: lapSkin(theta, d) };
}, outwards);

// ---- the sash
const SASH = [[1.034, -0.002], [1.031, 0.0035], [1.020, 0.0062], [1.006, 0.0052], [0.992, 0.0078], [0.976, 0.0074], [0.962, 0.0105], [0.950, 0.0095], [0.947, 0.002]];
const KNOT = 0.86;
const sashAt = (theta, r) => {
  const [y, out] = SASH[r];
  const tilt = 0.007 * cos(theta - KNOT) ;
  const height = y - tilt;
  const d = max(0, WAIST_Y - height);
  const base = height > 0.985 ? hypot(coat.at(theta, max(height, 0.973))[0], coat.at(theta, max(height, 0.973))[2] - spineZ(height)) : 0;
  const p = skirtPoint(theta, d, 0.0092, FLARE);
  const r0 = max(base, hypot(p[0], p[2] - spineZ(height)));
  const pull = 0.0012 * sin(r * 2.2 + 3 * cos(theta - KNOT)) * (r > 0 && r < SASH.length - 1 ? 1 : 0);
  const dir = direction(theta);
  return [dir[0] * (r0 + out + pull), height, spineZ(height) + dir[2] * (r0 + out + pull)];
};
const sashSkin = (theta, p) => mixSkins([[skinFrom(torso, p, 8), 0.55], [[[HIPS, 1]], 0.25], [lapSkin(theta, max(0, WAIST_Y - p[1])), 0.20]]);
const sash = sheet(96, SASH.length - 1, (u, v, _, r) => { const theta = (u + 0.5) * 2 * PI; const p = sashAt(theta, r); return { pos: p, skin: sashSkin(theta, p) }; }, (p) => [p[0], 0, p[2] - 0.034]);
/** What hangs from the knot lies on the coat, and goes with it. */
const tail = (theta0, theta1, length, w0, w1, lift, box) => sheet(5, 16, (u, v) => {
  const d = 0.012 + v * length;
  const theta = lerp(theta0, theta1, v ** 0.8);
  const base = skirtPoint(theta, d, 0, FLARE);
  const across = unit([cos(theta), 0, -sin(theta)]);
  const out = direction(theta);
  const wide = lerp(w0, w1, smooth(0, 0.5, v));
  const x = u - 0.5;
  return { pos: add(base, add(mul(across, x * wide), mul(out, 0.021 + lift + 0.012 * v + 0.005 * sin(v * 7 + x * 2) + 0.007 * cos(x * PI * 2.4) * (1 - v * 0.5)))), uv: [lerp(box[0], box[2], u), lerp(box[1], box[3], 0.01 + 0.975 * v)], skin: lapSkin(theta, d) };
}, () => direction((theta0 + theta1) / 2));
const tails = [tail(KNOT + 0.05, KNOT + 0.17, 0.36, 0.030, 0.056, 0.004, [0, 0, 0.5, 1]), tail(KNOT - 0.04, KNOT - 0.10, 0.27, 0.028, 0.050, 0.0, [0.5, 0, 1, 1])];
const knot = (() => {
  const p = sashAt(KNOT, 4);
  const n = unit([sin(KNOT), 0.05, cos(KNOT)]);
  const skin = sashSkin(KNOT, p);
  const loop = (turn, length, wide) => sheet(6, 8, (u, v) => {
    const side = unit(cross([0, 1, 0], n));
    const up = cross(n, side);
    const way = add(mul(side, cos(turn)), mul(up, sin(turn)));
    const over = cross(n, way);
    const open = wide * sin(PI * min(1, 0.12 + v * 0.88)) ** 0.7;
    return { pos: add(add(p, mul(n, 0.008 + 0.012 * sin(PI * v) * (1 - 0.6 * (2 * u - 1) ** 2))), add(mul(way, length * v), mul(over, (u - 0.5) * 2 * open))), uv: [v, u], skin };
  }, () => n);
  return { loops: [loop(0.55, 0.050, 0.017), loop(2.75, 0.042, 0.015)], tie: dome(add(p, mul(n, 0.002)), n, [0, 1, 0], 0.0145, 0.0185, 0.0165, skin) };
})();

// ---- sleeves: full at the shoulder, close at the elbow, with a deep turned cuff
const SLEEVE = { from: 0.066, to: 0.482 };
const sleeves = ["L", "R"].map((s) => sleeve(s, {
  from: SLEEVE.from, to: SLEEVE.to, rows: 40, columns: 40,
  // It leaves the coat at a steep angle, so that the seam between them is one clean line.
  radius: (out, bare) => max(out > 0.12 ? bare + 0.0035 : 0, along([[0.066, 0.014], [0.086, 0.036], [0.108, 0.0475], [0.145, 0.0485], [0.200, 0.0425], [0.270, 0.0385], [0.330, 0.0395], [0.420, 0.0350], [0.482, 0.0335]], out)),
  ripple: (a, out) => 0.0020 * cos(a * 11) * smooth(0.19, 0.14, out) * smooth(0.09, 0.12, out) + 0.0032 * sin((out - 0.326) * 210) * smooth(0.055, 0.0, abs(out - 0.326)) * (0.35 + 0.65 * abs(cos(a - 1.2))),
}));
const CUFF = { from: 0.440, to: 0.533 };
const cuffRadius = (out) => along([[CUFF.from, 0.0405], [0.452, 0.0422], [0.50, 0.0432], [CUFF.to, 0.0460]], out);
const cuffs = ["L", "R"].map((s) => sleeve(s, { from: CUFF.from, to: CUFF.to, rows: 8, columns: 40, radius: cuffRadius }));
const cuffLinings = cuffs.map((c) => inside(c, 0.0014));
// The shirt closes on the wrist inside the cuff.
const wrists = ["L", "R"].map((s) => sleeve(s, { from: 0.505, to: 0.541, rows: 6, columns: 32, radius: (out) => along([[0.505, 0.0415], [0.522, 0.0275], [0.541, 0.0235]], out) }));
// And no light goes past it.
const stops = ["L", "R"].map((s) => sleeve(s, { from: 0.5375, to: 0.538, rows: 1, columns: 32, radius: (out) => lerp(0.0236, 0.006, (out - 0.5375) / 0.0005) })).map((p) => ({ ...p, uv: p.uv.map(([u]) => [u, 0.97]) }));
for (const [s, x0] of [["L", 1], ["R", -1]]) {
  for (const [out, wide] of [[CUFF.from + 0.001, 0.0017], [CUFF.to - 0.0005, 0.0015]]) {
    pipes.push(piping(Array.from({ length: 33 }, (_, i) => { const a = (i / 32) * 2 * PI; const way = [0, cos(a), sin(a)]; return { at: add([x0 * out, ...armAt(out).middle], mul(way, cuffRadius(out))), out: way, skin: armSkin(s, out) }; }), wide));
  }
}

// ---------------------------------------------------------------- boots
// Each ring goes from the front of the leg to its back, then from the instep to the sole: [front z, y, back z, y, half width].
const BOOT = [
  [0.010, 0.362, -0.094, 0.344, 0.0445], [0.010, 0.330, -0.094, 0.322, 0.0440], [0.007, 0.285, -0.091, 0.280, 0.0425], [0.005, 0.235, -0.083, 0.232, 0.0370], [0.005, 0.190, -0.074, 0.190, 0.0325], [0.009, 0.155, -0.070, 0.150, 0.0305],
  [0.018, 0.132, -0.073, 0.115, 0.0305], [0.032, 0.114, -0.079, 0.078, 0.0320], [0.050, 0.099, -0.080, 0.042, 0.0340], [0.068, 0.087, -0.058, 0.031, 0.0365], [0.085, 0.077, -0.015, 0.031, 0.0390], [0.102, 0.067, 0.030, 0.031, 0.0400], [0.118, 0.057, 0.068, 0.031, 0.0370], [0.131, 0.048, 0.098, 0.031, 0.0290], [0.139, 0.041, 0.122, 0.031, 0.0170], [0.142, 0.036, 0.138, 0.032, 0.0040],
];
const FOOT_X = 0.0705;
const bootSkin = (s, y, z) => { const toe = smooth(0.055, 0.095, z) * smooth(0.12, 0.08, y); const own = legSkin(s, y); return toe ? mixSkins([[own, 1 - toe], [[[`J_Bip_${s}_ToeBase`, 1]], toe]]) : own; };
const boots = ["L", "R"].map((s) => {
  const x0 = s === "L" ? 1 : -1;
  const middle = [];
  // More rings than given, on a smooth line through them.
  const ROWS = 34;
  const outer = sheet(28, ROWS, (u, v) => {
    const [fz, fy, bz, by, wide] = curve(BOOT, v);
    const a = u * 2 * PI + PI;
    const [c, q] = [cos(a), sin(a)];
    const t = 0.5 + 0.5 * c; // 1 in front, 0 behind
    const flat = smooth(0.35, 0.65, v); // the sole side is flat, the toe side round
    const spread = sign(q) * abs(q) ** lerp(1, c < 0 ? 0.55 : 0.9, flat);
    const peak = v < 0.001 ? 0.016 * smooth(0.6, 1, t) : 0; // the top rises to a point in front
    const p = [x0 * FOOT_X + spread * wide, lerp(by, fy, t) + peak, lerp(bz, fz, t)];
    middle.push([x0 * FOOT_X, (fy + by) / 2, (fz + bz) / 2]);
    return { pos: p, uv: [x0 > 0 ? u : 1 - u, 0.003 + 0.994 * v], skin: bootSkin(s, p[1], p[2]) };
  }, (p, i) => sub(p, middle[i]));
  const wide = (z) => along([[-0.085, 0.001], [-0.083, 0.012], [-0.074, 0.024], [-0.055, 0.0325], [-0.02, 0.0345], [0.03, 0.0395], [0.075, 0.0405], [0.105, 0.0350], [0.13, 0.0230], [0.142, 0.011], [0.1475, 0.001]], z);
  /** A slab of the sole between two lengths of the foot. */
  const slab = (z0, z1, top, bottom, tuck) => {
    const outline = Array.from({ length: 41 }, (_, i) => { const a = (i / 40) * 2 * PI; const z = lerp(z0, z1, 0.5 + 0.5 * cos(a)); return [sin(a) === 0 ? 0 : sign(sin(a)) * wide(z) * min(1, abs(sin(a)) * 2.6), z]; });
    const levels = [[top, 1, 0], [lerp(top, bottom, 0.12), 1.035, 0.1], [lerp(top, bottom, 0.85), 1.035 - tuck, 0.7], [bottom, 1 - tuck, 0.8], [bottom, 0, 1]];
    const mid = (z0 + z1) / 2;
    return sheet(40, levels.length - 1, (u, _, c, r) => { const [y, k, v] = levels[r]; const [x, z] = outline[c]; const p = [x0 * FOOT_X + x * k, y, mid + (z - mid) * k]; return { pos: p, uv: [u, v], skin: bootSkin(s, 0.05, p[2]) }; }, (p) => [p[0] - x0 * FOOT_X, (p[1] - 0.02) * 0.5, p[2] - mid]);
  };
  return { outer, lining: inside(subset(outer, (tri) => tri.some((v) => outer.uv[v][1] < 0.14)), 0.0012), soles: [slab(-0.084, 0.1475, 0.0345, 0.024, 0.02), slab(0.018, 0.146, 0.026, 0.0, 0.05), slab(-0.083, -0.022, 0.026, 0.0, 0.10)] };
});
const BOOT_TOP = 0.33;

// ---------------------------------------------------------------- glass and gloss
// Places in the picture of the small things.
const SMALL = { vial: [0, 0, 0.25, 0.5], gloss: [0.25, 0, 0.5, 0.5], cap: [0.5, 0, 0.75, 0.25], knot: [0.75, 0, 1, 0.25], bar: [0, 0.5, 0.5, 0.75], cord: [0.75, 0.25, 1, 0.5] };
const small = [];
{
  // The vial hangs at her throat, on the front of the shirt.
  const front = (y) => shirt.at(0, y);
  const y = 1.207;
  const p = add(front(y), [0, 0, 0.0128]);
  small.push(drop(p, unit([0, 1, -0.16]), [0, 0, 1], 0.0118, 0.040, [[CHEST, 1]], SMALL.vial, 20, 16));
  const neck = add(p, [0, 0.0200, -0.0030]);
  small.push(sheet(12, 5, (u, v, _, r) => { const [h, w] = [[0.0050, 0], [0.0050, 0.0040], [0.0030, 0.0046], [0.0010, 0.0036], [-0.0030, 0.0040], [-0.0050, 0.0030]][r]; const a = u * 2 * PI; return { pos: add(neck, [cos(a) * w, h, sin(a) * w]), uv: [lerp(SMALL.cap[0], SMALL.cap[2], u), lerp(SMALL.cap[1], SMALL.cap[3], v)], skin: [[CHEST, 1]] }; }, (q) => sub(q, neck)));
  // Its cord goes up to the low collar on both sides.
  for (const side of [1, -1]) {
    const line = Array.from({ length: 9 }, (_, i) => { const t = i / 8; const theta = side * 0.40 * t ** 1.2; const h = lerp(neck[1] + 0.003, 1.262, t); const q = shirt.at(theta, h); return { at: add(q, mul(direction(theta), lerp(0.0105, 0.0035, t ** 0.6))), out: direction(theta), skin: [[CHEST, 1]] }; });
    const cord = piping(line, 0.0011);
    small.push({ ...cord, uv: cord.uv.map(() => [0.875, 0.375]) });
  }
  // Drops for buttons, down both edges of the coat.
  for (const [theta, h] of [[0.60, 1.138], [0.51, 1.098], [0.43, 1.060], [-0.60, 1.138], [-0.51, 1.098], [-0.43, 1.060]]) {
    const q = coat.at(theta, h);
    const n = unit(cross(sub(coat.at(theta + 0.05, h), q), sub(coat.at(theta, h + 0.012), q)));
    small.push(drop(add(q, mul(n[2] < 0 ? mul(n, -1) : n, 0.0022)), [0, 1, 0], unit(n[2] < 0 ? mul(n, -1) : n), 0.0046, 0.0145, coat.skinAt(q, theta), SMALL.gloss, 10, 8));
  }
  for (const [s, x0] of [["L", 1], ["R", -1]]) for (const out of [0.462, 0.484, 0.506]) {
    const { middle } = armAt(out);
    const way = unit([0, 0.35, 1]);
    small.push(drop(add([x0 * out, ...middle], mul(way, cuffRadius(out) + 0.0012)), [x0 * -1, 0, 0], way, 0.0036, 0.0115, armSkin(s, out), SMALL.gloss, 10, 8));
  }
}
{
  // A stroke of bone over her left temple holds three drops.
  const from = add(SKULL, [0, 0.045, 0]);
  const normal = unit([0.70, 0.20, 0.66]);
  const centre = add(from, mul(normal, reachOf(from, normal, 0.020) + 0.003));
  const side = unit(cross([0, 1, 0], normal));
  const up = cross(normal, side);
  const turn = -0.30;
  const [bx, by] = [add(mul(side, cos(turn)), mul(up, sin(turn))), add(mul(up, cos(turn)), mul(side, -sin(turn)))];
  const on = (x, y, out) => { const q = add(centre, add(mul(side, x), mul(up, y))); const n = unit([q[0] - SKULL[0], (q[1] - SKULL[1]) * 0.5, q[2] - SKULL[2]]); return { at: add(q, mul(n, out)), n }; };
  small.push(sheet(8, 2, (u, v) => { const [x, y] = [(u - 0.5) * 0.066, (0.5 - v) * 0.021]; const q = add(centre, add(mul(bx, x), mul(by, y))); return { pos: add(q, mul(normal, 0.0035 - 5.2 * x * x)), uv: [lerp(SMALL.bar[0], SMALL.bar[2], u), lerp(SMALL.bar[1], SMALL.bar[3], v)], skin: [[HEAD, 1]] }; }, () => normal));
  for (const [x, y, wide, high] of [[0.004, -0.020, 0.0135, 0.050], [-0.020, -0.004, 0.0072, 0.027], [0.026, -0.027, 0.0082, 0.031]]) { const { at, n } = on(x, y, 0.007); small.push(drop(at, [0, 1, 0], unit([n[0], 0, n[2]]), wide, high, [[HEAD, 1]], SMALL.gloss, 16, 14)); }
}

// ---------------------------------------------------------------- paint
const f1 = (x) => +x.toFixed(1);
const between = (a, b) => lerp(a, b, random());
const line = (d, colour, width, opacity = 1, more = "") => `<path d="${d}" stroke="${colour}" stroke-width="${width}" stroke-opacity="${opacity}" fill="none" stroke-linecap="round" stroke-linejoin="round" ${more}/>`;
const across = (id, stops) => linearGradient(id, stops, 'x1="0" y1="0" x2="1" y2="0"');
const soft = (id, d) => `<filter id="${id}" filterUnits="userSpaceOnUse" x="-100" y="-100" width="2300" height="2300"><feGaussianBlur stdDeviation="${d}"/></filter>`;
/** Shade made of dots in staggered rows; `much(u, v)` from 0 to 1 is how much of the cloth they cover. */
function dots(x0, y0, w, h, step, colour, much) {
  let out = "";
  const columns = round(w / step);
  const across = w / columns;
  for (let r = 0; (r + 0.5) * step * 0.5 < h; r++) for (let c = 0; c < columns; c++) {
    const [x, y] = [(c + (r % 2 ? 0.75 : 0.25)) * across, (r + 0.5) * step * 0.5];
    const size = step * 0.5 * Math.sqrt(clamp(much(x / w, y / h)));
    if (size > step * 0.09) out += `<circle cx="${f1(x0 + x)}" cy="${f1(y0 + y)}" r="${f1(size)}"/>`;
  }
  return `<g fill="${colour}">${out}</g>`;
}
/** An edge as a brush leaves it, from x0 to x1 around y: points of a path. */
const rough = (x0, x1, y, deep, step) => { const n = max(2, round(abs(x1 - x0) / step)); return Array.from({ length: n + 1 }, (_, i) => `${f1(lerp(x0, x1, i / n))} ${f1(y + (random() - 0.5) * deep * (random() < 0.2 ? 2 : 1))}`).join("L"); };
/** Thin tapered hairs along a lock. */
const hairs = (x0, w, y0, y1, count, colour, opacity, thick = 3) => Array.from({ length: count }, () => {
  const [x, y] = [x0 + between(0.03, 0.97) * w, between(y0, lerp(y0, y1, 0.6))];
  const length = (y1 - y0) * between(0.25, 0.7);
  const [half, bend] = [between(0.4, 1) * thick, between(-8, 8)];
  return `<path d="M${f1(x)} ${f1(y)}q${f1(half + bend)} ${f1(length / 2)} ${f1(bend)} ${f1(length)}q${f1(-half)} ${f1(-length / 2)} ${f1(-bend)} ${f1(-length)}Z" fill="${colour}" fill-opacity="${f1(opacity * between(0.4, 1) * 10) / 10}"/>`;
}).join("");
/** The band of light around her head, with a hand-cut edge. */
const halo = (x0, w, y, high) => {
  // Two or three tufts to a lock, each a comb of points that hangs lower at its sides.
  let out = "";
  const step = between(-0.5, 0.5) * high;
  for (let a = 0.05; a < 0.9;) {
    const b = min(0.97, a + between(0.22, 0.55));
    const tuft = (far, colour, opacity) => {
      const teeth = max(3, round((b - a) * w / 15));
      const mid = (a + b) / 2;
      const sag = (t) => 1.1 * high * ((t - 0.5) * 1.9) ** 2 + step;
      const place = (i, y1) => { const t = lerp(mid + (a - mid) * min(1, far), mid + (b - mid) * min(1, far), i / teeth); return `${f1(x0 + t * w)} ${f1(y + sag(t) + y1)}`; };
      const up = Array.from({ length: teeth + 1 }, (_, i) => place(i, -high * far * (i % 2 ? 0.95 : 0.45) * between(0.7, 1.15)));
      const down = Array.from({ length: teeth + 1 }, (_, i) => place(i, high * far * (i % 2 ? 0.5 : 1.35) * between(0.6, 1.2))).reverse();
      return `<path d="M${[...up, ...down].join("L")}Z" fill="${colour}" fill-opacity="${opacity}"/>`;
    };
    out += tuft(1.7, "#51464a", 0.8) + tuft(1, "#94898b", 0.9) + (b - a > 0.3 ? tuft(0.55, "#ece7e1", 0.95) : "");
    a = b + between(0.02, 0.10);
  }
  return out;
};
/** Dipped in crimson from `y` down: the ink above still runs into it. */
const dip = (x0, w, y, bottom, runs, far) => {
  // Without runs: a thin line that follows the hairs, and leaves some of them out.
  if (!runs) return Array.from({ length: 13 }, (_, i) => { const [a, b] = [x0 + (i / 13) * w, x0 + ((i + 1) / 13) * w]; const top = random() < 0.16 ? bottom : y + between(-0.3, 0.6) * far; return `<path d="M${f1(a)} ${bottom}V${f1(top + between(0, 0.3) * far)}L${f1((a + b) / 2)} ${f1(top - 0.35 * far)}L${f1(b)} ${f1(top + between(0, 0.3) * far)}V${bottom}Z" fill="${CRIMSON}"/>`; }).join("");
  let edge = `M${x0} ${y - 3}H${x0 + w}V${y}`;
  const step = w / runs;
  for (let i = runs - 1; i >= 0; i--) {
    const wide = step * between(0.16, 0.30);
    const [centre, long] = [x0 + (i + 0.5 + (random() - 0.5) * 0.3) * step, far * between(0.15, 1) ** 1.4 + wide];
    edge += `Q${f1(centre + wide * 1.6)} ${y} ${f1(centre + wide)} ${f1(y + wide)}V${f1(y + long)}A${f1(wide)} ${f1(wide * 1.25)} 0 0 1 ${f1(centre - wide)} ${f1(y + long)}V${f1(y + wide)}Q${f1(centre - wide * 1.6)} ${y} ${f1(x0 + i * step)} ${y}`;
  }
  return `<rect x="${x0}" y="${y - 2}" width="${w}" height="${bottom - y + 2}" fill="url(#dye)"/>${hairs(x0, w, y, bottom, 12, DEEP, 0.8, 3.4)}${hairs(x0, w, y, bottom, 9, "#ff7d8b", 0.8, 2.6)}<path transform="translate(3 9)" d="${edge}Z" fill="${DEEP}" fill-opacity=".55"/><path d="${edge}Z" fill="#2a2226"/>`;
};
const paint = {};
const HAIR_DEFS = `<defs>${across("lock", [[0, "#483c41"], [0.06, "#30282b"], [0.25, "#231d1f"], [0.5, "#1f191b"], [0.8, "#282123"], [0.94, "#3a3034"], [1, "#514549"]])}${linearGradient("fall", [[0, "#151011", 1], [0.10, "#151011", 0.75], [0.22, "#151011", 0], [0.35, "#3a2f33", 0.0], [0.6, "#5a4c52", 0.40], [0.8, "#51444a", 0.1]])}
  ${linearGradient("dye", [[0, "#b8122d"], [0.35, CRIMSON], [0.8, "#ee2f49"], [1, "#c9172f"]])}${linearGradient("deep", [[0, "#14090b"], [0.32, "#2b080f"], [0.55, "#80031f"], [0.8, "#c21630"], [1, CRIMSON]])}</defs>`;
const lockColumn = (k, size, ring, dye, runs, far) => {
  const w = size / 8;
  const x = k * w;
  return `<svg x="${x}" y="0" width="${w}" height="${size}" viewBox="${x} 0 ${w} ${size}"><rect x="${x}" width="${w}" height="${size}" fill="url(#lock)"/><rect x="${x}" width="${w}" height="${size}" fill="url(#fall)"/>${hairs(x, w, 0, size, 9, "#0d0a0b", 0.8, 5)}${hairs(x, w, size * 0.2, size, 7, "#5a4c51", 0.6, 4)}${halo(x, w, ring * size, size * 0.026)}${dip(x, w, dye * size, size, runs, far * size)}</svg>`;
};
const insideColumn = (k, size) => { const w = size / 8; const x = k * w; return `<rect x="${x}" width="${w}" height="${size}" fill="url(#deep)"/>${dots(x, 0, w, size, 25, "#14080b", (_, v) => 1.25 * (1 - smooth(0.25, 0.98, v)) - 0.12)}`; };
{
  const size = 2048;
  paint.hairBack = await png(sharp(svg(size, size, `${HAIR_DEFS}${[0, 1, 2, 3, 4, 5].map((k) => lockColumn(k, size, 0.215, 0.795, 3, 0.09)).join("")}${[6, 7].map((k) => insideColumn(k, size)).join("")}`)).removeAlpha());
  // Columns 0 to 3 are the fringe, 4 and 5 the locks before her ears.
  paint.hairFront = await png(sharp(svg(size, size, `${HAIR_DEFS}${[0, 1, 2, 3].map((k) => lockColumn(k, size, 0.50, 0.976, 0, 0.014)).join("")}${[4, 5].map((k) => lockColumn(k, size, 0.335, 0.86, 3, 0.055)).join("")}${[6, 7].map((k) => insideColumn(k, size)).join("")}`)).removeAlpha());
  paint.drip = await png(sharp(svg(128, 256, `<defs>${across("d", [[0, "#8d0a22"], [0.3, CRIMSON], [0.7, "#ee2f49"], [1, "#9a0c26"]])}</defs><rect width="128" height="256" fill="url(#d)"/><path d="M74 150q14 26 6 60" stroke="#fff" stroke-width="13" stroke-linecap="round" fill="none"/>`)).removeAlpha());
}

// ---- face
const SCALP = rgb("#1b1617");
const fair = (p) => mix(p, [246, 218, 214], 0.55);
{
  const skin = recolour(await cut(A.image("Face_00", "_MainTex"), SKIN_CROP, 2048, 2048), (p, x, y) => {
    const dark = y < 0.63 ? 1 - smooth(0.42, 0.66, luma(p)) : 0;
    // Only the eye openings stay transparent; a transparent border would leak through the seams.
    const eye = abs(abs(x - 0.5) - 0.158) < 0.08 && y > 0.45 && y < 0.62;
    return p[3] < 128 && !eye ? [...fair([250, 226, 205]), 255] : [...mix(fair(p.slice(0, 3)), SCALP, dark), p[3]];
  });
  const both = (content) => `${content}<g transform="translate(1024 0) scale(-1 1)">${content}</g>`;
  paint.face = await paintOver(await encode(skin), 2048, 2048, [`<defs>${radialGradient("b", [[0, "#f2566c", 0.22], [0.5, "#f2566c", 0.11], [1, "#f2566c", 0]])}${radialGradient("l", [[0, "#c9203a", 0.42], [1, "#c9203a", 0]])}${soft("f", 20)}${soft("g", 5)}</defs>
    ${both(`<ellipse cx="350" cy="664" rx="96" ry="46" fill="url(#b)"/><path d="M262 520Q300 478 362 484Q412 490 430 516" stroke="#a8283f" stroke-opacity=".34" stroke-width="16" fill="none" filter="url(#g)"/>${dots(306, 646, 78, 34, 9.5, "#e8465c", (u, v) => 0.17 * max(0, 1 - hypot(u - 0.5, v - 0.5) * 1.7))}`)}
    <path d="M190 300 Q512 210 834 300 L800 450 Q700 392 512 410 Q324 392 224 450Z" fill="#b98a92" fill-opacity=".40" filter="url(#f)"/>
    <ellipse cx="512" cy="781" rx="44" ry="11" fill="url(#l)"/>${line("M456 772Q484 778 512 776Q544 778 574 768", "#7c1a2b", 2.8)}${line("M494 794Q512 797 530 794", "#b86a72", 2, 0.5)}
    <circle cx="706" cy="640" r="3.8" fill="#4a1a22"/>`, "atop", "0 0 1024 1024"]);
  paint.hairTips = await png(sharp(svg(64, 256, `<defs>${linearGradient("t", [[0, "#fff"], [0.9, "#fff"], [1, "#222"]])}</defs><rect width="64" height="256" fill="url(#t)"/>`)).removeAlpha());
  paint.faceNormal = await png(sharp(await encode(await cut(B.image("Face_00", "_BumpMap"), SKIN_CROP, 512, 512))).removeAlpha());
  paint.faceOutline = await png(sharp(await encode(await cut(B.image("Face_00", "_OutlineWidthTexture"), SKIN_CROP, 128, 128))).removeAlpha());
}
{
  const parts = await cut(A.image("FaceMouth", "_MainTex"), FACE_PARTS, 1024, 2048);
  const mouth = await cut(B.image("FaceMouth", "_MainTex"), FACE_PARTS, 1024, 2048);
  mouth.data.copy(parts.data, 1536 * 1024 * 4, 1536 * 1024 * 4);
  recolour(parts, (p, x, y) => (y < 0.25 || (y > 0.5 && y < 0.75) ? [38, 20, 24, 0] : y < 0.5 ? [...mix(p.slice(0, 3), rgb("#f6f1f2"), 0.4), p[3]] : p));
  // Drawn for her left eye, in the place the mesh of the lashes takes from the picture; the other one is its mirror.
  const lash = `<defs>${across("la", [[0, "#5a1420"], [0.16, "#1a0d10"], [0.75, "#120a0c"], [1, "#7d0a22"]])}</defs>
    <path d="M18 306Q80 268 170 250Q330 226 520 232Q660 236 764 246Q812 236 846 196Q842 262 790 300Q770 316 740 312Q560 322 400 320Q220 318 130 300Q70 298 18 306Z" fill="url(#la)"/>
    <path d="M700 244Q756 214 782 168Q778 224 742 256Z M610 240Q660 214 690 176Q684 226 652 250Z M430 236Q462 214 478 186Q482 222 466 246Z" fill="#160b0e"/>
    <path d="M170 214Q330 176 560 206Q640 216 700 226" stroke="#7c2a38" stroke-opacity=".7" stroke-width="8" fill="none" stroke-linecap="round"/>
    <path d="M560 262Q680 262 764 266" stroke="${CRIMSON}" stroke-opacity=".8" stroke-width="9" fill="none" stroke-linecap="round"/>
    <path d="M300 356Q480 372 640 366Q700 362 744 346" stroke="#5a1f2a" stroke-opacity=".75" stroke-width="6" fill="none" stroke-linecap="round"/>`;
  const brow = `<path d="M186 262Q206 238 262 232Q470 216 640 236Q760 252 846 296Q720 280 610 274Q400 264 214 284Q182 284 186 262Z" fill="#2a1f22"/><path d="M230 262Q440 244 640 258" stroke="#5e4a50" stroke-width="8" fill="none" stroke-linecap="round"/>`;
  const eyes = (y, content) => `<g transform="translate(512 ${y}) scale(.512)">${content}</g><g transform="translate(512 ${y}) scale(-.512 .512)">${content}</g>`;
  paint.faceParts = await paintOver(await encode(parts), 1024, 2048, [`${eyes(1228.8, lash)}${eyes(266.2, brow)}`], [`<defs>${linearGradient("t", [[0, "#5a1826", 0.92], [0.45, "#8e3040", 0.55], [1, "#f2909a", 0.15]], 'x1="0" y1="0" x2="1" y2="0"')}${linearGradient("k", [[0, "#3c0c18", 0.92], [0.6, "#6c1c2c", 0.75], [1, "#98394a", 0.45]])}</defs>
    <rect x="256" y="1628" width="160" height="164" fill="url(#t)"/>${line("M262 1710H384", "#8a2c3a", 4, 0.35)}${line("M340 1672Q392 1676 400 1700", "#ffd3d3", 7, 0.8)}<rect y="1792" width="512" height="256" fill="url(#k)"/>`, "atop"]);
}
{
  // Crimson, dark above and lit from below, with a drop for a highlight.
  const teardrop = (x, y, r, turn, fill, opacity = 1) => `<path transform="translate(${x} ${y}) rotate(${turn}) scale(${r})" d="M0 -1.7C.35 -.95 1 -.45 1 .3A1 1 0 0 1 -1 .3C-1 -.45 -.35 -.95 0 -1.7Z" fill="${fill}" fill-opacity="${opacity}"/>`;
  const one = (cx) => { const [cy, shape] = [1538, `M${cx} 1270C${cx + 118} 1270 ${cx + 212} 1346 ${cx + 214} 1500C${cx + 214} 1660 ${cx + 130} 1804 ${cx} 1806C${cx - 130} 1804 ${cx - 214} 1660 ${cx - 214} 1500C${cx - 212} 1346 ${cx - 118} 1270 ${cx} 1270Z`]; return `<clipPath id="c${cx}"><path d="${shape}"/></clipPath><g clip-path="url(#c${cx})">
    <path d="${shape}" fill="url(#iris)"/><ellipse cx="${cx}" cy="${cy + 130}" rx="150" ry="128" fill="url(#low)"/>
    ${Array.from({ length: 26 }, (_, i) => { const a = PI * (0.06 + 0.88 * (i / 25)); const [c, s] = [cos(a), sin(a)]; const r = i % 2 ? 0.72 : 0.60; return line(`M${f1(cx + c * 196)} ${f1(cy + 26 + s * 232)}L${f1(cx + c * 196 * r)} ${f1(cy + 26 + s * 232 * r)}`, i % 2 ? "#8c0c24" : "#ffb0b6", i % 2 ? 9 : 6, i % 2 ? 0.55 : 0.5); }).join("")}
    ${dots(cx - 150, cy + 96, 300, 150, 30, "#ffd9da", (u, v) => 0.42 * smooth(0.1, 0.9, v) * max(0, 1 - abs(u - 0.5) * 1.9))}
    <ellipse cx="${cx}" cy="${cy + 6}" rx="78" ry="104" fill="#2a0208"/><ellipse cx="${cx}" cy="${cy + 22}" rx="50" ry="72" fill="#120104"/>
    <path d="${shape}" fill="url(#shade)"/><path d="${shape}" fill="none" stroke="#1c0206" stroke-width="46"/><path d="M${cx - 150} ${cy + 196}Q${cx} ${cy + 292} ${cx + 150} ${cy + 196}" stroke="#ff6a78" stroke-width="13" stroke-opacity=".85" fill="none" stroke-linecap="round"/></g>`; };
  paint.eyes = await png(sharp(svg(2048, 2048, `<defs>${linearGradient("iris", [[0, "#3a0410"], [0.28, "#7d0820"], [0.52, "#c5152f"], [0.75, "#f0344c"], [1, "#ff7f88"]])}${radialGradient("low", [[0, "#ff8d95", 0.9], [0.6, "#ff5a6a", 0.5], [1, "#ff4157", 0]])}${linearGradient("shade", [[0, "#150206", 0.95], [0.22, "#22030a", 0.75], [0.46, "#22030a", 0], [1, "#22030a", 0]])}</defs>
    ${[520, 1528].map(one).join("")}
    ${[520, 1528].map((cx) => `${teardrop(cx - 74, 600, 48, 24, "#ffffff")}${teardrop(cx + 84, 768, 19, 24, "#ffffff", 0.95)}<circle cx="${cx - 4}" cy="552" r="13" fill="#ffd9dc"/>`).join("")}`)));
}

// ---- skin of the body, and her stockings
const BODY_CROP = [0, 0.5, 0.5, 1];
{
  const image = await cut(A.image("Body_00", "_MainTex"), BODY_CROP, 2048, 2048);
  const isLeg = (x) => x < 0.241 || x > 0.759;
  const shade = recolour({ ...image, data: Buffer.from(image.data) }, (p) => [luma(p) * 255, 0, 0, 255]).data;
  await inpaint(image, (p, x, y) => (y < 0.44 && luma(p) < 0.8) || (isLeg(x) && y >= 0.485), 6);
  const NAIL = ramp([0.2, "#6b0219"], [0.6, "#c3152f"], [0.9, "#ff8a96"]);
  let i = 0;
  recolour(image, (p, x, y) => {
    const l = shade[i++ * 4] / 255;
    if (isLeg(x) && y >= 0.485) {
      // Sheer in the middle of the leg, dense at its sides, darker towards the top.
      const turn = ((x > 0.5 ? x : 1 - x) - 0.818) / 0.24;
      const middle = abs(cos(turn * 2 * PI)) ** 1.6;
      return [...mix(rgb("#1d1719"), rgb("#6b5457"), middle * lerp(0.35, 0.95, smooth(0.50, 0.66, y)) * lerp(0.7, 1.1, l)), 255];
    }
    if (y > 0.775 && x > 0.355 && x < 0.645 && !(p[2] > p[0] && luma(p) > 0.3)) return [...(luma(p) < 0.6 ? SCALP : fair(p.slice(0, 3))), 255];
    if (y > 0.20 && y < 0.79 && x > 0.241 && x < 0.759 && !(y > 0.715 && (x < 0.32 || x > 0.68))) return [...rgb("#1d1719"), 255];
    if (y > 0.79 && p[0] - p[2] < 16) return [...NAIL(min(l, 0.6)), 255];
    return [...fair(p.slice(0, 3)), 255];
  });
  const seam = (x) => `${line(`M${x} 990V2048`, DEEP, 13)}${line(`M${x} 990V2048`, CRIMSON, 8)}`;
  paint.body = await paintOver(await encode(image), 2048, 2048, [`<defs>${linearGradient("c", [[0, "#b9606c", 0.62], [0.55, "#cf8088", 0.36], [1, "#e0a0a4", 0]])}${soft("s", 13)}</defs><path d="M860 0H1190V170Q1110 250 1024 262Q940 250 860 170Z" fill="url(#c)" filter="url(#s)"/>${seam(0.938 * 2048)}${seam(0.062 * 2048)}`]);
}

// ---- cloth
const TORSO_W = 2048;
const TORSO_H = 1024;
const X = (theta) => f1((theta / (2 * PI) + 0.5) * TORSO_W);
const Y = (y) => f1(coat.v(y) * TORSO_H);
const spline = (points) => points.map(([t, y], i) => { if (!i) return `M${X(t)} ${Y(y)}`; const [pt, py] = points[i - 1]; return `C${X(lerp(pt, t, 0.4))} ${f1(lerp(Y(py), Y(y), 0.4))} ${X(lerp(pt, t, 0.75))} ${f1(lerp(Y(py), Y(y), 0.7))} ${X(t)} ${Y(y)}`; }).join("");
/** Folds as a brush draws them: the dark of a crease and the light on its edge. */
const fold = (d, width, opacity = 0.8) => `${line(d, "#0c090a", width, opacity)}<g transform="translate(${f1(width * 0.8)} ${f1(width * 0.2)})">${line(d, "#5c5055", width * 0.45, opacity * 0.8)}</g>`;
const ROBE = `${soft("s4", 4)}${soft("s9", 9)}${soft("s20", 20)}`;
{
  const edge = EDGE;
  const offset = (by) => edge.map(([t, y], i) => [t + by * lerp(1.25, 0.7, i / (edge.length - 1)), y]);
  const mirror = (points) => points.map(([t, y]) => [-t, y]);
  const opening = `${spline(edge)}L${X(-0.10)} ${TORSO_H}L${X(-0.10)} ${Y(0.925)}${spline([...mirror(edge)].reverse()).replace(/^M[^C]*/, "")}L${X(-0.56)} -10H${X(0.56)}Z`;
  const facing = (side) => { const [a, b] = [edge, offset(0.115)].map((p) => (side > 0 ? p : mirror(p))); return `${spline(a)}L${X(b.at(-1)[0])} ${Y(b.at(-1)[1])}${spline([...b].reverse()).replace(/^M[^C]*/, "")}Z`; };
  const both = (draw) => [1, -1].map(draw).join("");
  paint.coat = await paintOver(await png(sharp(svg(TORSO_W, TORSO_H, `<defs>${ROBE}
    ${across("round", [[0, "#2f282b"], [0.1, "#231d1f"], [0.215, "#262022"], [0.255, "#4a4045"], [0.30, "#292225"], [0.40, "#2d2629"], [0.5, "#30282b"], [0.60, "#2d2629"], [0.70, "#292225"], [0.745, "#4a4045"], [0.785, "#262022"], [0.9, "#231d1f"], [1, "#2f282b"]])}${linearGradient("low", [[0, "#6a5d62", 0.28], [0.22, "#6a5d62", 0.10], [0.45, "#0a0708", 0], [0.68, "#0a0708", 0.34], [0.86, "#0a0708", 0.15], [1, "#0a0708", 0.6]])}</defs>
    <rect width="${TORSO_W}" height="${TORSO_H}" fill="url(#round)"/><rect width="${TORSO_W}" height="${TORSO_H}" fill="url(#low)"/>
    ${both((s) => `<path d="${spline([[s * 0.80, 1.19], [s * 0.66, 1.15], [s * 0.60, 1.11]])}" stroke="#75686d" stroke-opacity=".5" stroke-width="54" fill="none" stroke-linecap="round" filter="url(#s20)"/>
      <path d="${spline([[s * 1.40, 1.20], [s * 1.12, 1.165], [s * 0.93, 1.09], [s * 0.60, 1.02], [s * 0.48, 0.972]])}" fill="none" stroke="#0b0809" stroke-width="7"/><path transform="translate(6 0)" d="${spline([[s * 1.40, 1.20], [s * 1.12, 1.165], [s * 0.93, 1.09], [s * 0.60, 1.02], [s * 0.48, 0.972]])}" fill="none" stroke="#5f5358" stroke-width="3"/>
      <path d="${spline([[s * 2.35, 1.19], [s * 2.45, 1.10], [s * 2.62, 0.972]])}" fill="none" stroke="#0b0809" stroke-width="7"/><path transform="translate(6 0)" d="${spline([[s * 2.35, 1.19], [s * 2.45, 1.10], [s * 2.62, 0.972]])}" fill="none" stroke="#5f5358" stroke-width="3"/>
      <g filter="url(#s4)">${fold(spline([[s * 1.30, 1.135], [s * 1.0, 1.118], [s * 0.78, 1.122]]), 8, 0.6)}${fold(spline([[s * 1.35, 1.03], [s * 1.1, 1.012], [s * 0.9, 1.018]]), 7, 0.6)}${fold(spline([[s * 1.6, 1.055], [s * 1.35, 1.045], [s * 1.2, 1.05]]), 6, 0.5)}</g>
      <path d="${facing(s)}" fill="${CRIMSON}"/><path d="${spline(offset(0.115).map(([t, y]) => [s * t, y]))}" fill="none" stroke="#0a0708" stroke-width="11"/><path transform="translate(${s * 7} 0)" d="${spline(offset(0.115).map(([t, y]) => [s * t, y]))}" fill="none" stroke="#6b5e63" stroke-width="3.4"/>
      <clipPath id="f${s + 1}"><path d="${facing(s)}"/></clipPath><g clip-path="url(#f${s + 1})">${dots(X(min(s * 0.05, s * 0.75)), 0, 0.7 / (2 * PI) * TORSO_W, TORSO_H, 17, "#4a0412", (_, v) => 0.10 + 0.55 * smooth(0.15, 0.95, v))}</g>`)}
    <path d="M6 0V${TORSO_H}M${TORSO_W - 6} 0V${TORSO_H}" stroke="#0b0809" stroke-width="6"/>`))), TORSO_W, TORSO_H, [`<path d="${opening}"/>`, "dest-out"]);
  const placket = X(0.058) - X(0);
  const [c, tucks] = [TORSO_W / 2, [0.12, 0.165, 0.21, 0.255, 0.30]];
  paint.shirt = await png(sharp(svg(TORSO_W, TORSO_H, `<defs>${ROBE}${across("p", [[0, "#cfc7bd"], [0.12, "#fbf9f4"], [0.8, "#f6f3ec"], [1, "#d8d1c7"]])}${linearGradient("u", [[0, "#8f8379", 0.65], [0.10, "#8f8379", 0.12], [0.5, "#8f8379", 0], [0.8, "#8f8379", 0.18], [1, "#6d6058", 0.7]])}</defs>
    <rect width="${TORSO_W}" height="${TORSO_H}" fill="${BONE}"/>
    ${[1, -1].flatMap((s) => tucks.map((t) => `<path d="M${X(s * t)} 0V${TORSO_H}" stroke="#b3aaa0" stroke-width="5"/><path d="M${X(s * t) + s * 5} 0V${TORSO_H}" stroke="#ffffff" stroke-width="5"/>`)).join("")}
    <g filter="url(#s20)"><path d="M${X(0.52)} 40L${X(0.3)} ${Y(1.12)}L${X(0.13)} ${Y(0.99)}M${X(-0.52)} 40L${X(-0.3)} ${Y(1.12)}L${X(-0.13)} ${Y(0.99)}" stroke="#7d7168" stroke-opacity=".75" stroke-width="44" fill="none"/></g>
    <rect x="${c - placket}" width="${placket * 2}" height="${TORSO_H}" fill="url(#p)"/><path d="M${c - placket} 0V${TORSO_H}M${c + placket} 0V${TORSO_H}" stroke="#a89e94" stroke-width="3.4"/>
    ${[1.165, 1.13, 1.095, 1.06].map((y) => `<circle cx="${c}" cy="${Y(y) + 3}" r="8.5" fill="#8f8379" fill-opacity=".7"/><circle cx="${c}" cy="${Y(y)}" r="8" fill="#1d1719"/><circle cx="${c - 2.6}" cy="${Y(y) - 3}" r="2.4" fill="#fff"/>`).join("")}
    <rect width="${TORSO_W}" height="${TORSO_H}" fill="url(#u)"/>`)).removeAlpha());
}
{
  // Outside of the skirt: the two halves meet in the middle of the picture, the open front.
  const [W, H] = [2048, 1024];
  const half = (s) => Array.from({ length: 5 }, (_, k) => {
    // Folds stand where cos(7 pi u + 0.4) is largest.
    const u = (2 * k * PI - 0.4) / (7 * PI);
    if (u < 0 || u > 1.05) return "";
    const x = W / 2 + s * u * (W / 2);
    const w = W / 28;
    return `<path d="M${f1(x - w * 0.10)} 120L${f1(x - w * 0.42)} ${H}H${f1(x + w * 0.42)}L${f1(x + w * 0.10)} 120Z" fill="#5a4e53" fill-opacity=".75" filter="url(#s9)"/><path d="M${f1(x + w * 0.95)} 150L${f1(x + w * 0.70)} ${H}H${f1(x + w * 1.25)}L${f1(x + w * 1.05)} 150Z" fill="#0a0708" fill-opacity=".8" filter="url(#s9)"/><path d="M${f1(x + w * 0.48)} 190L${f1(x + w * 0.56)} ${H}" stroke="#75686d" stroke-opacity=".5" stroke-width="3.4"/>`;
  }).join("");
  const rim = (u) => [W / 2 + u * (W / 2), W / 2 - u * (W / 2)].map((x) => `<rect x="${x - 34}" width="68" height="${H}" fill="url(#rim)"/>`).join("");
  paint.panels = await png(sharp(svg(W, H, `<defs>${ROBE}${across("rim", [[0, "#62555a", 0], [0.5, "#62555a", 0.85], [1, "#62555a", 0]])}${linearGradient("d", [[0, "#080606", 0.8], [0.18, "#080606", 0.1], [1, "#080606", 0]])}</defs><rect width="${W}" height="${H}" fill="#292225"/>${half(1)}${half(-1)}${rim(0.42)}
    <rect width="${W}" height="${H}" fill="url(#d)"/><path d="M0 ${H - 58}L${rough(0, W, H - 58, 7, 26)}V${H - 40}L${rough(W, 0, H - 42, 7, 26)}Z" fill="${CRIMSON}"/>`)).removeAlpha());
  paint.lining = await png(sharp(svg(1024, 512, `<defs>${linearGradient("i", [[0, "#7c0820"], [0.5, "#c01730"], [1, "#e4263f"]])}</defs><rect width="1024" height="512" fill="url(#i)"/>${dots(0, 0, 1024, 512, 17, "#1a0a0d", (_, v) => 1.15 * (1 - smooth(0.0, 0.92, v)) + 0.03)}`)).removeAlpha());
  const w = W / PLEATS;
  paint.under = await png(sharp(svg(W, 512, `<defs>${across("a", [[0, "#8d8178", 0.85], [0.3, "#c4bbb0", 0.5], [0.6, "#ffffff", 0]])}${linearGradient("w", [[0, "#3b3033", 0.75], [0.35, "#6d6058", 0.25], [0.7, "#6d6058", 0]])}</defs><rect width="${W}" height="512" fill="${BONE}"/>
    ${Array.from({ length: PLEATS }, (_, k) => `<rect x="${f1(k * w)}" width="${f1(w * 0.6)}" height="512" fill="url(#a)"/><rect x="${f1((k + 0.78) * w)}" width="${f1(w * 0.22)}" height="512" fill="#a0958b" fill-opacity=".8"/><path d="M${f1((k + 0.77) * w)} 0V512" stroke="#fff" stroke-width="4"/><path d="M${f1((k + 0.99) * w)} 0V512" stroke="#6d6058" stroke-width="3"/>`).join("")}
    <rect width="${W}" height="512" fill="url(#w)"/>${dots(0, 0, W, 330, 20, "#2a2022", (_, v) => 0.75 * (1 - smooth(0.1, 1, v)))}<rect y="462" width="${W}" height="20" fill="${CRIMSON}"/>`)).removeAlpha());
}
/** Crimson as a wide brush leaves it, along x. */
const strokes = (w, h, count, along = true) => Array.from({ length: count }, () => { const [x, y, l] = [random() * w, random() * h, between(0.1, 0.5) * (along ? w : h)]; const c = random(); return line(along ? `M${f1(x)} ${f1(y)}q${f1(l / 2)} ${f1(between(-6, 6))} ${f1(l)} 0` : `M${f1(x)} ${f1(y)}q${f1(between(-6, 6))} ${f1(l / 2)} 0 ${f1(l)}`, c < 0.5 ? "#a50d28" : c < 0.8 ? "#f03a51" : "#7a0a20", between(2, 7), 0.55); }).join("");
{
  const [W, H] = [2048, 256];
  const fold = (y, shift) => `M0 ${y}${Array.from({ length: 8 }, (_, k) => `q128 ${(k % 2 ? 1 : -1) * shift} 256 0`).join("")}`;
  paint.sash = await png(sharp(svg(W, H, `<defs>${soft("s", 5)}${linearGradient("r", [[0, "#e8324a"], [0.5, CRIMSON], [1, "#b5122c"]])}</defs><path d="M0 14L${rough(0, W, 14, 15, 13)}V240L${rough(W, 0, 240, 17, 13)}Z" fill="url(#r)"/><clipPath id="c"><path d="M0 22H${W}V232H0Z"/></clipPath><g clip-path="url(#c)">${strokes(W, H, 120)}
    ${[[70, 16], [118, -20], [170, 14]].map(([y, k]) => `<path d="${fold(y, k)}" stroke="#6b0319" stroke-width="13" stroke-opacity=".75" fill="none" filter="url(#s)"/><path transform="translate(0 -13)" d="${fold(y, k)}" stroke="#ff6d7c" stroke-width="6" stroke-opacity=".8" fill="none"/>`).join("")}</g>`)));
  /** A stroke that runs dry: whole above, bristles at its end. */
  const ribbon = (x, w, seed) => {
    const bristles = Array.from({ length: 15 }, (_, i) => { const at = x + w * (0.07 + (0.86 * i) / 14); const end = lerp(700, 1005, between(0.05, 1) * (0.55 + 0.45 * sin((i / 14) * PI * 0.9 + seed))); const wide = between(0.8, 1.25) * w * 0.045; return `<path d="M${f1(at - wide)} 560L${f1(at - wide * 0.8)} ${f1(end - 70)}L${f1(at - wide * 0.3)} ${f1(end)}L${f1(at + wide * 0.35)} ${f1(end - 12)}L${f1(at + wide * 0.9)} ${f1(end - 90)}L${f1(at + wide)} 560Z"/>`; }).join("");
    const side = (s, y0, y1) => Array.from({ length: 34 }, (_, i) => `${f1(x + w * (s ? 0.94 : 0.06) + between(-5, 5) * (random() < 0.15 ? 2 : 1))} ${f1(lerp(y0, y1, i / 33))}`).join("L");
    return `<clipPath id="k${seed}"><path d="M${side(0, 0, 640)}L${side(1, 640, 0)}Z"/>${bristles}</clipPath><g clip-path="url(#k${seed})"><rect x="${x}" width="${w}" height="1024" fill="url(#t)"/><g transform="translate(${x} 0)">${strokes(w, 1024, 60, false)}</g>
      <path d="M${x + w * 0.3} 0Q${x + w * 0.36} 400 ${x + w * 0.28} 800" stroke="#6b0319" stroke-opacity=".7" stroke-width="22" fill="none" filter="url(#s)"/><path d="M${x + w * 0.62} 0Q${x + w * 0.56} 420 ${x + w * 0.66} 820" stroke="#ff6d7c" stroke-opacity=".7" stroke-width="13" fill="none" filter="url(#s)"/></g>`;
  };
  paint.tails = await png(sharp(svg(1024, 1024, `<defs>${soft("s", 5)}${linearGradient("t", [[0, "#a80f29"], [0.2, CRIMSON], [0.7, "#ea2d47"], [1, "#c4142f"]])}</defs>${ribbon(0, 512, 1)}${ribbon(512, 512, 2)}`)));
}
{
  // Sleeves: the middle of the picture is the top of the arm, the outer side when it hangs.
  const V = (out) => ((out - SLEEVE.from) / (SLEEVE.to - SLEEVE.from)) * 1024;
  const gathers = Array.from({ length: 11 }, (_, k) => { const x = ((k + 0.5) / 11) * 1024; return fold(`M${f1(x)} ${V(0.09)}Q${f1(x + between(-14, 14))} ${V(0.13)} ${f1(x + between(-26, 26))} ${f1(V(between(0.16, 0.20)))}`, between(6, 10), 0.75); }).join("");
  const creases = Array.from({ length: 8 }, () => { const [x, y] = [random() * 1024, V(between(0.28, 0.38))]; const l = between(120, 260); return [0, 1024, -1024].map((d) => fold(`M${f1(x + d)} ${f1(y)}q${f1(l / 2)} ${f1(between(12, 40))} ${f1(l)} ${f1(between(-30, 30))}`, 8, 0.6)).join(""); }).join("");
  paint.sleeves = await png(sharp(svg(1024, 1024, `<defs>${ROBE}${across("r", [[0, "#1e191b"], [0.2, "#2a2326"], [0.36, "#282124"], [0.47, "#5b4f54"], [0.53, "#5b4f54"], [0.64, "#282124"], [0.8, "#2a2326"], [1, "#1e191b"]])}${linearGradient("d", [[0, "#080606", 0.55], [0.08, "#080606", 0], [0.85, "#080606", 0], [1, "#080606", 0.7]])}</defs><rect width="1024" height="1024" fill="url(#r)"/><g filter="url(#s4)">${gathers}${creases}</g><path d="M512 ${V(0.2)}V1024" stroke="#0b0809" stroke-width="5"/><path d="M518 ${V(0.2)}V1024" stroke="#75686d" stroke-width="3"/><rect width="1024" height="1024" fill="url(#d)"/>`)).removeAlpha());
  paint.cuffs = await png(sharp(svg(1024, 256, `<defs>${across("r", [[0, "#cbc3b9"], [0.25, "#f4f1ea"], [0.5, "#ffffff"], [0.75, "#f4f1ea"], [1, "#cbc3b9"]])}${linearGradient("d", [[0, "#8f8379", 0], [0.8, "#8f8379", 0], [1, "#8f8379", 0.45]])}</defs><rect width="1024" height="256" fill="url(#r)"/>${[48, 66].map((y) => `<path d="M0 ${y}H1024" stroke="#b0a69c" stroke-width="4"/><path d="M0 ${y + 5}H1024" stroke="#fff" stroke-width="4"/>`).join("")}<rect width="1024" height="256" fill="url(#d)"/>`)).removeAlpha());
  paint.collar = await png(sharp(svg(1024, 256, `<defs>${across("r", [[0, "#5d5156"], [0.06, "#332b2e"], [0.25, "#4c4146"], [0.5, "#2b2427"], [0.75, "#4c4146"], [0.94, "#332b2e"], [1, "#5d5156"]])}${linearGradient("d", [[0, "#080606", 0.65], [0.5, "#080606", 0], [0.82, "#7a6c72", 0], [1, "#7a6c72", 0.75]])}</defs><rect width="1024" height="256" fill="url(#r)"/><rect width="1024" height="256" fill="url(#d)"/>`)).removeAlpha());
  paint.collarLining = await png(sharp(svg(1024, 256, `<defs>${linearGradient("i", [[0, "#5a0417"], [0.45, "#b3132c"], [1, "#ee2f49"]])}</defs><rect width="1024" height="256" fill="url(#i)"/>${dots(0, 0, 1024, 256, 20, "#1a0a0d", (_, v) => 1.1 * (1 - smooth(0.05, 0.85, v)))}`)).removeAlpha());
}
{
  // Boots: the middle of the picture is the front of the leg.
  const V = (row) => (row / (BOOT.length - 1)) * 1024;
  paint.boots = await png(sharp(svg(1024, 1024, `<defs>${ROBE}${across("r", [[0, "#2a2326"], [0.12, "#1b1618"], [0.24, "#4f4449"], [0.31, "#1f191b"], [0.5, "#262022"], [0.69, "#1f191b"], [0.76, "#4f4449"], [0.88, "#1b1618"], [1, "#2a2326"]])}</defs><rect width="1024" height="1024" fill="url(#r)"/>
    ${[392, 632].map((x) => `<path d="M${x} 40Q${x + (x < 512 ? 26 : -26)} ${V(4)} ${x + (x < 512 ? 30 : -30)} ${V(7)}" stroke="#8a7d82" stroke-opacity=".75" stroke-width="20" fill="none" stroke-linecap="round" filter="url(#s4)"/><path d="M${x} 80Q${x + (x < 512 ? 22 : -22)} ${V(3)} ${x + (x < 512 ? 26 : -26)} ${V(5.4)}" stroke="${BONE}" stroke-opacity=".8" stroke-width="6" fill="none" stroke-linecap="round"/>`).join("")}
    <g filter="url(#s4)">${fold(`M330 ${V(4.6)}Q512 ${V(5.2)} 694 ${V(4.6)}`, 9)}${fold(`M300 ${V(5.4)}Q512 ${V(6.1)} 724 ${V(5.4)}`, 9)}${fold(`M200 ${V(5)}Q120 ${V(5.6)} 60 ${V(5)}`, 9)}${fold(`M824 ${V(5)}Q904 ${V(5.6)} 964 ${V(5)}`, 9)}</g>
    <ellipse cx="512" cy="${V(12)}" rx="120" ry="62" fill="#7a6d72" fill-opacity=".8" filter="url(#s9)"/><path d="M440 ${V(11.7)}Q512 ${V(11.2)} 584 ${V(11.7)}" stroke="${BONE}" stroke-opacity=".85" stroke-width="13" fill="none" stroke-linecap="round" filter="url(#s4)"/>
    <path d="M512 0V${V(7.4)}" stroke="#070505" stroke-width="7"/><path d="M521 0V${V(7.4)}" stroke="#6b5e63" stroke-width="3"/>
    ${Array.from({ length: 7 }, (_, k) => { const y = V(1.1 + k * 0.92); return `${line(`M474 ${f1(y)}L550 ${f1(y + 32)}M550 ${f1(y)}L474 ${f1(y + 32)}`, "#5a0417", 11)}${line(`M474 ${f1(y)}L550 ${f1(y + 32)}M550 ${f1(y)}L474 ${f1(y + 32)}`, CRIMSON, 7)}`; }).join("")}
    <path d="M0 22H1024" stroke="${CRIMSON}" stroke-width="20"/><path d="M0 37H1024" stroke="#070505" stroke-width="5"/>`)).removeAlpha());
  paint.soles = await png(sharp(svg(64, 256, `<defs>${linearGradient("s", [[0, "#6b0319"], [0.09, "#ff5a6c"], [0.2, CRIMSON], [0.68, "#b01029"], [0.72, "#7a0a20"], [1, "#5a0417"]])}</defs><rect width="64" height="256" fill="url(#s)"/>`)).removeAlpha());
}
{
  const box = ([u0, v0, u1, v1], content) => `<svg x="${u0 * 1024}" y="${v0 * 1024}" width="${(u1 - u0) * 1024}" height="${(v1 - v0) * 1024}" viewBox="0 0 100 100" preserveAspectRatio="none">${content}</svg>`;
  const all = (fill) => `<rect width="100" height="100" fill="${fill}"/>`;
  paint.small = await png(sharp(svg(1024, 1024, `<defs>${soft("s", 2)}${across("wet", [[0, "#4a0212"], [0.18, "#80031f"], [0.36, "#c5142e"], [0.52, "#f0344c"], [0.68, "#c5142e"], [0.84, "#7a031c"], [1, "#4a0212"]])}${linearGradient("wetd", [[0, "#ff8d95", 0.25], [0.35, "#ff8d95", 0], [0.72, "#3a010d", 0], [0.9, "#ff6a78", 0.5], [1, "#ff6a78", 0.2]])}
    ${across("glass", [[0, "#6b6467"], [0.2, "#a9a3a2"], [0.35, "#e4e0db"], [0.5, "#f7f5f0"], [0.68, "#c5bfbb"], [0.85, "#8d8685"], [1, "#6b6467"]])}${across("metal", [[0, "#4a4547"], [0.35, "#8a8580"], [0.48, "#ffffff"], [0.6, "#8a8580"], [1, "#4a4547"]])}${across("silk", [[0, "#8d0a22"], [0.35, "#ee2f49"], [0.7, CRIMSON], [1, "#a00d27"]])}</defs>
    ${box(SMALL.gloss, `${all("url(#wet)")}${all("url(#wetd)")}${dots(0, 48, 100, 46, 7, "#3a010d", (u, v) => 0.55 * smooth(0.1, 0.9, v) * abs(u - 0.5) * 1.8)}<path d="M41 34C38 42 37 50 39.5 56C43 60 46.5 56 46 48C46 42 45 38 44 32C43 30 42 31 41 34Z" fill="#fff"/><ellipse cx="42" cy="67" rx="2.4" ry="2.6" fill="#fff"/><path d="M57 78Q66 74 70 62" stroke="#ff9aa2" stroke-width="2.6" fill="none" stroke-linecap="round"/>`)}
    ${box(SMALL.vial, `${all("url(#glass)")}<path d="M0 43Q12 39 25 43T50 43T75 43T100 43V100H0Z" fill="url(#wet)"/><path d="M0 43Q12 39 25 43T50 43T75 43T100 43" stroke="#ff8d95" stroke-width="2.4" fill="none"/>${dots(0, 62, 100, 34, 7, "#3a010d", (u, v) => 0.5 * smooth(0.1, 0.9, v) * abs(u - 0.5) * 1.8)}<path d="M41 26C38 38 37 52 39.5 60C43 63 46 58 45.6 50C45.6 40 45 32 44 25C43 23 42 23.5 41 26Z" fill="#fff"/><ellipse cx="42" cy="70" rx="2.2" ry="2.4" fill="#fff"/><path d="M58 82Q66 77 70 60L71 36" stroke="#fff" stroke-opacity=".65" stroke-width="2.2" fill="none" stroke-linecap="round"/>`)}
    ${box(SMALL.cap, all("url(#metal)"))}${box(SMALL.cord, all(DEEP))}
    ${box(SMALL.knot, `${all("url(#silk)")}<path d="M0 50Q30 38 66 22M0 54Q32 62 72 80M0 46Q22 26 40 8M0 58Q22 74 42 94" stroke="#6b0319" stroke-opacity=".75" stroke-width="4" fill="none"/><path d="M6 44Q36 34 74 38" stroke="#ff8d95" stroke-opacity=".8" stroke-width="4" fill="none"/>`)}
    <svg x="0" y="512" width="512" height="256" viewBox="0 0 512 256"><path d="M22 60L${rough(22, 486, 58, 20, 16)}L500 96L478 118L506 140L470 160L490 184L${rough(462, 30, 196, 22, 16)}L10 170L30 148L6 128L26 104L8 84Z" fill="${BONE}"/>${Array.from({ length: 16 }, () => { const y = between(66, 188); const x = between(30, 260); return line(`M${f1(x)} ${f1(y)}h${f1(between(60, 210))}`, random() < 0.6 ? "#c9c1b7" : "#ffffff", between(2, 5), 0.9); }).join("")}</svg>`)));
  paint.red = await png(sharp(svg(8, 8, `<rect width="8" height="8" fill="${CRIMSON}"/>`)).removeAlpha());
}

// ---------------------------------------------------------------- materials
const textures = Object.keys(paint);
const material = materials((name) => ({ index: textures.indexOf(name) }));
const SKIN = { shade: "#eebfc0", outlineColour: "#5a2530", shift: 0.15, twoSided: false };
// The outline of the ink is a dark crimson: a line on white, a rim on black.
const CLOTH = { outline: 0.0007, outlineColour: "#43121d", shift: 0.05, toony: 0.7, shade: "#a89ca1" };
const RED = { ...CLOTH, shade: "#b9808c", outline: 0 };
const PALE = { ...CLOTH, shade: "#cfc3c0", outlineColour: "#3a2a2c" };
const HAIR_LOOK = { shade: "#a4989d", outline: 0.0005, outlineColour: "#43121d", shift: 0, toony: 0.5, twoSided: false };
const shared = {
  faceParts: material("FaceParts", "faceParts", { twoSided: false, shade: "#f0dfe2" }),
  iris: material("Iris", "eyes", { alpha: "BLEND", twoSided: false, shade: "#ffffff", queue: -2 }),
  shine: material("EyeHighlight", "eyes", { alpha: "BLEND", shade: "#ffffff", queue: -1 }),
  lids: material("LashAndBrow", "faceParts", { alpha: "BLEND", shade: "#ffffff" }),
  face: material("Face", "face", { ...SKIN, normal: "faceNormal", outline: 0.0008, outlineMap: "faceOutline" }),
  body: material("Body", "body", { ...SKIN, alpha: "OPAQUE", outline: 0.0009 }),
  shirt: material("Shirt", "shirt", { ...PALE, alpha: "OPAQUE", outline: 0 }),
  coat: material("Coat", "coat", { ...CLOTH, outline: 0 }),
  collar: material("Collar", "collar", { ...CLOTH, alpha: "OPAQUE", twoSided: false }),
  collarLining: material("CollarLining", "collarLining", { ...RED, alpha: "OPAQUE", twoSided: false }),
  panels: material("CoatSkirt", "panels", { ...CLOTH, alpha: "OPAQUE", twoSided: false }),
  lining: material("CoatLining", "lining", { ...RED, alpha: "OPAQUE", twoSided: false }),
  under: material("PleatedSkirt", "under", { ...PALE, alpha: "OPAQUE" }),
  sash: material("Sash", "sash", RED),
  tails: material("SashEnds", "tails", RED),
  sleeves: material("Sleeves", "sleeves", { ...CLOTH, alpha: "OPAQUE", twoSided: false }),
  cuffs: material("Cuffs", "cuffs", { ...PALE, alpha: "OPAQUE", twoSided: false }),
  boots: material("Boots", "boots", { ...CLOTH, alpha: "OPAQUE", twoSided: false }),
  soles: material("Soles", "soles", { ...RED, alpha: "OPAQUE", outline: 0.0005, outlineColour: "#43121d" }),
  pipes: material("Piping", "red", { ...RED, alpha: "OPAQUE" }),
  small: material("GlassAndDrops", "small", { ...RED, shade: "#d8b4ba", outline: 0.0004, outlineColour: "#43121d" }),
  hairFront: material("HairFront", "hairFront", { ...HAIR_LOOK, alpha: "OPAQUE" }),
  hairBack: material("HairBack", "hairBack", { ...HAIR_LOOK, alpha: "OPAQUE" }),
  drips: material("HairDrips", "drip", { ...RED, alpha: "OPAQUE" }),
};

// ---------------------------------------------------------------- all together
// Skin that clothes always cover is left out, with a margin at the edges, so that it can never show through.
const torsoOwn = new Set(torso.pos.map((p) => p.join()));
const hidden = (v) => {
  const [x, y] = body.pos[v];
  if (y > 1.1 && abs(x) > 0.061 && !torsoOwn.has(body.pos[v].join())) return abs(x) < 0.465;
  if (y < BOOT_TOP - 0.03) return true;
  return torsoOwn.has(body.pos[v].join()) && y > 0.96 && y < 1.245;
};
const visibleBody = subset(body, (tri) => !tri.every(hidden));
const wear = (parts, name) => [parts].flat().map((p) => ({ ...p, material: name }));
const inKnot = (part) => ({ ...part, uv: part.uv.map(([u, v]) => [lerp(SMALL.knot[0], SMALL.knot[2], 0.02 + u * 0.96), lerp(SMALL.knot[1], SMALL.knot[3], 0.02 + v * 0.96)]) });
/** The columns of the picture that the fringe and the locks before her ears take. */
const column = (part, from, count) => (part.uv[0][0] > 0.75 ? part : { ...part, uv: part.uv.map(([u, v]) => { const k = min(5, floor(u * 8)); return [(from + (k % count)) / 8 + (u - k / 8), v]; }) });
const fringeParts = 18; // outsides and insides of the nine locks
const meshes = [
  { name: "Face", parts: [
    ...wear(crop(face.parts, FACE_PARTS), "faceParts"), ...wear(crop(face.skin, SKIN_CROP), "face"), ...wear(crop(face.iris, EYES), "iris"), ...wear(crop(face.shine, EYES), "shine"),
    ...wear(Object.entries(face).filter(([key]) => key.startsWith("lid")).map(([, p]) => crop(p, FACE_PARTS)), "lids"),
  ] },
  { name: "Body", parts: [
    ...wear(crop(visibleBody, BODY_CROP), "body"), ...wear(shirtFront, "shirt"), ...wear(band, "cuffs"), ...wear(coat.part, "coat"), ...wear(collar.outer, "collar"), ...wear(collar.inner, "collarLining"),
    ...wear(panels.map((p) => p.outer), "panels"), ...wear(panels.map((p) => p.inner), "lining"), ...wear(under, "under"), ...wear(sash, "sash"), ...wear(tails, "tails"),
    ...wear([...knot.loops, knot.tie].map(inKnot), "small"), ...wear(sleeves, "sleeves"), ...wear([...cuffs, ...wrists, ...stops], "cuffs"), ...wear(cuffLinings, "collarLining"),
    ...wear(boots.map((b) => b.outer), "boots"), ...wear(boots.map((b) => b.lining), "collarLining"), ...wear(boots.flatMap((b) => b.soles), "soles"), ...wear(pipes, "pipes"), ...wear(small.filter((p) => p.skin[0][0][0] !== HEAD), "small"),
  ] },
  { name: "Hair", parts: [
    ...wear(hair.back, "hairBack"), ...wear(hair.front.slice(0, fringeParts).map((p) => column(p, 0, 4)), "hairFront"), ...wear(hair.front.slice(fringeParts).map((p) => column(p, 4, 2)), "hairFront"),
    ...wear(drips, "drips"), ...wear(small.filter((p) => p.skin[0][0][0] === HEAD), "small"),
  ] },
];
writeVrm(output, {
  name: "Carmim", version: "1.0", generator: "pi-avatar build-carmim", from: B, bones, springs, meshes, shared, paint, targetNames, follows,
  // Her magic is of blood, not of ice; and her hanging arms open this far, in radians, so that her hands stay out of the skirt.
  extras: { magic: "blood", arms_open: 0.1 },
});
