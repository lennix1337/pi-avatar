// Builds models/carmim.vrm: Carmim, a blood mage. The skeleton, head and hands come from two official VRoid Studio samples;
// her hair, clothes, boots, ornaments and every line of her face are made here.
//
//   npm i --prefix <temp dir> sharp
//   SHARP_FROM=<temp dir> node scripts/build-carmim.mjs <AvatarSample_A.vrm> <AvatarSample_B.vrm> <out.vrm>
import { add, along, clamp, cross, curve, dice, dome, dot, inside, lerp, mix, mixSkins, mul, rgb, sheet, skinFrom, smooth, sub, svg, unit } from "./pano.mjs";
import { CHAINS, HIPS, WAIST_Y, armSkin, chainDrops, direction, legSkin, measure, measuring, ringAt, skirtSkin, spineZ } from "./medidas.mjs";
import { crop, cut, encode, inpaint, linearGradient, loadSource, luma, materials, paintOver, partOf, pieces, png, radialGradient, ramp, recolour, sharp, subset, writeVrm } from "./vroid.mjs";
import { figure } from "./figura.mjs";
import { paintFace, shapeFace } from "./rosto.mjs";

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
// Every lock is a body of its own: a curve from her head to one point, that begins thin, swells and tapers, round on its back and flat inside.
const SKULL = [0, 1.405, -0.022];
const HAIR = { side: 0.101, up: 0.117, front: 0.117, back: 0.125 };
/** A point `lift` metres over her head: `theta` around, 0 in front and growing to her left; `rise` from the ears to the crown, in radians. Below the ears it hangs. */
const onHead = (theta, rise, lift = 0) => {
  const up = max(0, rise);
  const p = [HAIR.side * sin(theta) * cos(up), HAIR.up * sin(up), (cos(theta) > 0 ? HAIR.front : HAIR.back) * cos(theta) * cos(up)];
  return add([SKULL[0], SKULL[1] + min(0, rise) * HAIR.up, SKULL[2]], mul(p, 1 + lift / 0.113));
};
const CROWN = PI / 2;
/** The fall of her back hair as one surface, to lead the locks: s from -1 to 1 across, t from 0 to 1 down. */
const HEM = 0.80;
const backX = [[0.62, 0.290], [HEM, 0.248], [0.93, 0.218], [1.06, 0.196], [1.18, 0.166], [1.27, 0.133], [1.36, 0.108]];
const backZ = [[0.62, -0.212], [HEM, -0.180], [0.95, -0.156], [1.1, -0.147], [1.27, -0.148], [1.36, -0.150]];
const backCurve = [[HEM, 0.030], [1.0, 0.028], [1.2, 0.034], [1.27, 0.050], [1.36, 0.095]];
const FALL = [1.36, 1.31, 1.25, 1.18, 1.10, 1.01, 0.92, 0.84, 0.76, 0.68, 0.62];
const backAt = (s, t) => {
  const theta = PI - s * 1.72;
  const [xHead, , zHead] = onHead(theta, 0);
  // It leaves her head as it lies on it, and spreads over her back little by little.
  const fall = FALL.map((y) => { const k = smooth(1.40, 1.16, y); return [lerp(xHead, along(backX, y) * (s - 0.10 * s ** 3) / 0.9, k), y, lerp(zHead, along(backZ, y) + along(backCurve, y) * abs(s) ** 2.2, k)]; });
  return curve([CROWN, 1.15, 0.8, 0.45, 0.1].map((rise) => onHead(theta, rise)).concat(fall), t);
};
/** The way out of her hair at a point: from her head above, from the middle of her neck and back below. */
const awayAt = ([x, y, z]) => unit([x / HAIR.side, max(0, (y - SKULL[1]) / HAIR.up), (z - lerp(-0.045, SKULL[2], smooth(1.25, 1.40, y))) / HAIR.front]);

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
/** Where a line of points comes down to a height, from 0 to 1. */
const reach = (points, y) => { let v = 0; while (v < 1 && curve(points, v)[1] > y) v += 0.004; return min(v, 1); };
/** A chain of bones down a lock, softer towards its tip. Gives the weights of a point by its height. */
function hang(name, points, heights, { stiffness, radius, soft = 0.45, gravity = 0.1 }) {
  const names = heights.map((y, k) => bone(`Hair_${name}_${k}`, k ? `Hair_${name}_${k - 1}` : HEAD, curve(points, reach(points, y))));
  const last = names.length - 1;
  springs.push({ name: "Hair", colliderGroups: ["upper"], joints: names.map((node, k) => (k === last ? { node } : { node, hitRadius: radius, stiffness: stiffness * lerp(1, soft, k / max(1, last - 1)), gravityPower: gravity, gravityDir: [0, -1, 0], dragForce: lerp(0.40, 0.28, k / last) })) });
  return (y) => strand(names, heights, y);
}

// The light on her hair goes around her head at this height, and is painted this far down every picture of a lock.
const RING_Y = 1.466;
const RING_V = 0.24;
const RING_LOW = 0.40; // the same for the short locks of the front
const hairBox = (k) => [k / 8 + 0.004, 0, (k + 1) / 8 - 0.004, 1];
const [UNDER, INSIDE] = [6, 7].map(hairBox); // the dark inside of a black lock, and the crimson layer
const hair = { back: [], front: [], tips: {} };
/**
 * A lock through `points`, `wide` metres at its widest and `thick` on its back. `root` is how wide it begins, `belly` where it is widest and `tail`
 * where it begins to end, all from 0 to 1. `twist` turns it around its own line towards its tip, in radians. `box`: its place in the picture.
 */
function lock(points, { wide, thick = wide * 0.24, root = 0.35, belly = 0.45, tail = 0.55, point = 1.45, twist = 0, rows = 30, columns = 8, box, inner = UNDER, ring = RING_V, skin, own = 0.42 }) {
  const light = reach(points, RING_Y);
  const paintAt = (v) => (light < 0.04 ? v : v < light ? (v / light) * ring : lerp(ring, 1, (v - light) / (1 - light)));
  const wideAt = (v) => lerp(root, 1, smooth(0, belly, v)) * (v > tail ? 1 - ((v - tail) / (1 - tail)) ** point : 1);
  const frame = (v) => {
    const at = curve(points, v);
    const way = unit(sub(curve(points, min(1, v + 0.01)), curve(points, max(0, v - 0.01))));
    const away = awayAt(at);
    const side = unit(cross(away, way));
    const out = unit(cross(way, side));
    const a = twist * smooth(0.4, 1, v);
    return { at, side: add(mul(side, cos(a)), mul(out, sin(a))), out: add(mul(out, cos(a)), mul(side, -sin(a))) };
  };
  const frames = Array.from({ length: rows + 1 }, (_, r) => frame(r / rows));
  const make = (from, to, cols, area, deep) => {
    const outs = [];
    return { outs, ...sheet(cols, rows, (u, v, _, r) => {
      const { at, side, out } = frames[r];
      const a = lerp(from, to, u);
      const x = -cos(a) * (wide / 2) * wideAt(v);
      // Its edges follow the round of her head.
      const hug = (x * x) / 0.20 * smooth(0.95, 0.45, v);
      const pos = add(at, add(mul(side, x), mul(out, sin(a) * deep * lerp(0.4, 1, smooth(0, 0.35, v)) * Math.sqrt(wideAt(v)) - hug)));
      outs.push(mul(add(mul(side, -cos(a) * 0.55), out), sign(deep)));
      return { pos, uv: [lerp(area[0], area[2], 0.5 - 0.5 * cos(a)), lerp(area[1], area[3], clamp(paintAt(v), 0.004, 0.996))], skin: skin(pos[1]) };
    }, (_, i) => outs[i]) };
  };
  const outer = make(0, PI, columns, box, thick);
  // Light rolls over the whole of it, and not over each facet.
  outer.nor = outer.nor.map((n, i) => unit(add(mul(n, own), mul(unit(outer.outs[i]), 1 - own))));
  const back = make(0, PI, 3, inner, -thick * 0.35);
  // What faces her body faces us when we see it: it takes the light from the front and not from its edge.
  back.nor = back.nor.map((n) => unit(add(mul(n, 0.35), [0, 0, 1])));
  return [outer, back];
}
/** Puts a lock on her head and remembers its tip by its name. */
const wearLock = (list, name, points, options) => { list.push(...lock(points, options)); hair.tips[name] = { at: points.at(-1), skin: options.skin }; };
/** A hair or two that came loose, along points. */
const wisp = (points, wide, skin) => { const middle = []; return sheet(4, 5 * (points.length - 1), (u, v) => { const c = curve(points, v); const a = u * 2 * PI; const r = wide * sin(PI * (0.10 + 0.90 * v)) ** 0.8; middle.push(c); return { pos: add(c, [cos(a) * r, sin(a) * r * 0.5, sin(a) * r]), uv: [0.004, 0.02], skin: skin(c[1]) }; }, (p, i) => sub(p, middle[i])); };
const still = () => [[HEAD, 1]];
{
  // Under all of it, close to her head, what the locks leave open.
  hair.back.push(sheet(32, 7, (u, v) => {
    const theta = (u - 0.5) * 2 * PI;
    const low = lerp(0.50 + 0.05 * cos(theta * 7), -0.35, smooth(0.80, 1.25, abs(theta)));
    return { pos: onHead(theta, lerp(1.57, low, v), -0.005), uv: UNDER.slice(0, 2).map((x, i) => x + (i ? 0.1 : 0.05)), skin: still() };
  }, (p) => sub(p, SKULL)));

  // Her back: nine great locks in S curves, none like the next, apart from each other from her waist down, each on its own chain.
  // [middle, width, where it ends, how far it sways, where in its swing it is, how far its tip goes out, stiffness]
  const BACK = [
    [-0.96, 0.056, 0.830, 0.13, 0.3, 0.02, 2.0], [-0.75, 0.070, 0.728, 0.26, 0.7, -0.04, 1.5], [-0.52, 0.054, 0.800, 0.22, 1.2, 0.02, 1.8], [-0.28, 0.076, 0.684, 0.28, 0.5, -0.04, 1.35], [-0.02, 0.058, 0.770, 0.24, 1.0, 0.06, 1.7],
    [0.24, 0.076, 0.668, 0.28, 0.4, 0.02, 1.3], [0.50, 0.054, 0.790, 0.22, 1.3, 0.10, 1.85], [0.72, 0.070, 0.712, 0.24, 0.7, 0.04, 1.45], [0.94, 0.056, 0.818, 0.14, 1.0, 0.04, 1.95],
  ];
  const JOINTS = [1.36, 1.27, 1.17, 1.07, 0.97, 0.88];
  const down = (s, y, far, turn, out, lift) => {
    const N = 12;
    const end = (() => { let t = 0.3; while (t < 1 && backAt(s + out, t)[1] > y) t += 0.004; return t; })();
    return Array.from({ length: N + 1 }, (_, i) => {
      const v = i / N;
      const free = smooth(0.22, 0.65, v);
      const p = backAt(clamp(s + far * sin(v * 7.2 + turn) * free + out * smooth(0.5, 1, v), -1.06, 1.06), end * v);
      return add(p, mul(awayAt(p), lerp(-0.004, lift, smooth(0, 0.18, v)) + 0.007 * sin(v * 9 + turn * 2) * free));
    });
  };
  const backs = BACK.map(([s, wide, y, far, turn, out, stiffness], i) => {
    const points = down(s, y, far, turn, out, [0.004, 0.013, 0.006][i % 3]);
    const skin = hang(`Back${i}`, points, [...JOINTS.filter((h) => h > y + 0.05), y], { stiffness, radius: 0.026, soft: 0.7 });
    wearLock(hair.back, `back${i}`, points, { wide, thick: wide * 0.26, root: 0.45, belly: 0.30, tail: 0.46, point: 1.5, twist: i % 2 ? 0.4 : -0.35, rows: 42, columns: 10, box: hairBox(i % 5), skin });
    return { skin };
  });
  // A thinner one beside some of them, parting from it near the end.
  [[-0.62, 0.018, 0.770, 0.24, 1.0, -0.12, 1], [-0.14, 0.021, 0.735, 0.25, 0.9, 0.02, 3], [0.36, 0.018, 0.745, 0.26, 0.9, 0.16, 5], [0.84, 0.017, 0.770, 0.23, 1.2, 0.08, 7]].forEach(([s, wide, y, far, turn, out, beside], i) => {
    wearLock(hair.back, `thin${i}`, down(s, y, far, turn, out, 0.017), { wide, root: 0.2, belly: 0.5, tail: 0.5, twist: 0.6, rows: 36, columns: 6, box: hairBox((i + 1) % 5), skin: backs[beside].skin });
  });
  // Under them the crimson layer, that shows between them and on both sides of her body.
  [[-0.92, 0.050, 0.800, 0], [-0.66, 0.040, 0.880, 1], [-0.40, 0.042, 0.810, 2], [-0.12, 0.038, 0.870, 4], [0.14, 0.042, 0.800, 4], [0.42, 0.038, 0.885, 6], [0.66, 0.042, 0.795, 7], [0.92, 0.050, 0.835, 8]].forEach(([s, wide, y, beside], i) => {
    wearLock(hair.back, `inside${i}`, down(s, y, 0.16, 0.9 + 0.5 * (i % 2), s * 0.08 + 0.03, -0.012), { wide, thick: wide * 0.16, root: 0.5, belly: 0.3, tail: 0.5, rows: 32, columns: 5, box: INSIDE, inner: INSIDE, skin: backs[beside].skin });
  });
  // Hairs that leave the mass, most of them at its edge.
  [[-1.04, 0.90, 0.24, 0.9, -0.12, 0, 0.018], [-0.88, 0.80, 0.27, 0.4, -0.10, 0, 0.016], [-0.42, 0.76, 0.28, 1.3, -0.04, 2, 0.022], [0.12, 0.78, 0.28, 0.2, 0.10, 4, 0.022], [0.58, 0.74, 0.28, 1.2, 0.14, 6, 0.020], [0.92, 0.80, 0.27, 0.5, 0.20, 8, 0.016], [1.04, 0.94, 0.22, 1.4, 0.12, 8, 0.018]].forEach(([s, y, far, turn, out, beside, lift]) => {
    hair.back.push(wisp(down(s, y, far, turn, out, lift), 0.0008, backs[beside].skin));
  });

  // The crown: great tufts that rise from the parting and lie down on both sides and behind. They give her head its outline.
  [
    [[0.02, 1.50, -0.004], [-0.62, 1.22, 0.008], [-0.98, 0.84, 0.014], [-1.16, 0.48, 0.011], [-1.32, 0.12, 0.000]],
    [[0.30, 1.46, -0.004], [0.86, 1.20, 0.008], [1.22, 0.86, 0.015], [1.44, 0.50, 0.011], [1.52, 0.16, 0.000]],
    [[-1.00, 1.52, -0.004], [-1.52, 1.22, 0.010], [-1.86, 0.80, 0.017], [-1.98, 0.40, 0.012], [-1.84, 0.02, 0.001]],
    [[1.40, 1.52, -0.004], [1.86, 1.16, 0.011], [2.12, 0.74, 0.017], [2.16, 0.34, 0.011], [2.00, -0.04, 0.001]],
    [[2.90, 1.53, -0.004], [2.98, 1.22, 0.012], [3.24, 0.82, 0.018], [3.34, 0.40, 0.013], [3.16, -0.02, 0.001]],
    [[-2.40, 1.52, -0.004], [-2.52, 1.18, 0.009], [-2.72, 0.80, 0.013], [-2.64, 0.42, 0.010], [-2.44, 0.10, 0.000]],
    [[2.30, 1.52, -0.004], [2.48, 1.20, 0.008], [2.62, 0.86, 0.013], [2.80, 0.50, 0.010], [2.76, 0.18, 0.000]],
  ].forEach((path, i) => wearLock(hair.back, `crown${i}`, path.map(([theta, rise, lift]) => onHead(theta, rise, lift * 0.7)), { wide: [0.040, 0.038, 0.044, 0.044, 0.042, 0.030, 0.032][i], root: 0.22, belly: 0.5, tail: 0.55, rows: 22, columns: 8, box: hairBox(i % 2 ? 1 : 3), skin: still }));
  // One small tuft that will not lie down.
  const top = onHead(0.6, 1.50);
  for (const [dx, dy, dz, wide] of [[-0.022, 0.014, 0.012, 0.0090], [-0.026, 0.007, 0.004, 0.0055]]) wearLock(hair.front, "stray", [add(top, [0.004, -0.010, 0]), add(top, [dx * 0.10, dy * 0.45, 0]), add(top, [dx * 0.50, dy * 0.95, dz * 0.5]), add(top, [dx * 1.15, dy * 0.85, dz])], { wide, thick: wide * 0.4, root: 0.8, belly: 0.3, tail: 0.35, rows: 14, columns: 4, box: hairBox(1), skin: still });

  // The fringe: nine locks from the parting, wide, middling and thin. Each has its own depth, turns to a side and ends in one point.
  const fringe = Object.fromEntries([["R", -0.6, 1.7], ["M", 0, 1.5], ["L", 0.6, 1.85]].map(([name, theta, stiffness]) => [name, hang(`Fringe${name}`, [1.2, 0.6, 0.2, -0.3].map((rise) => onHead(theta, rise)), [1.450, 1.425, 1.400, 1.372], { stiffness, radius: 0.010, soft: 0.6 })]));
  [
    // [group, width, picture, path of [theta, rise, lift]]
    ["R", 0.034, 0, [[0.02, 1.34, -0.003], [-0.34, 1.08, 0.004], [-0.64, 0.70, 0.007], [-0.80, 0.30, 0.007], [-0.84, -0.02, 0.006], [-0.72, -0.32, 0.006]]],
    ["R", 0.048, 2, [[0.08, 1.30, -0.003], [-0.12, 1.04, 0.010], [-0.34, 0.70, 0.014], [-0.48, 0.36, 0.013], [-0.58, 0.08, 0.011], [-0.80, -0.14, 0.008]]],
    ["R", 0.013, 1, [[0.04, 1.20, -0.003], [-0.16, 0.92, 0.012], [-0.31, 0.60, 0.019], [-0.39, 0.30, 0.018], [-0.43, 0.06, 0.015], [-0.60, -0.10, 0.013]]],
    ["M", 0.029, 3, [[0.10, 1.26, -0.003], [0.00, 1.00, 0.003], [-0.11, 0.66, 0.005], [-0.20, 0.34, 0.005], [-0.28, 0.10, 0.005], [-0.46, -0.06, 0.005]]],
    ["M", 0.015, 1, [[0.11, 1.18, -0.003], [0.06, 0.90, 0.014], [-0.03, 0.58, 0.020], [-0.08, 0.24, 0.018], [-0.09, -0.08, 0.014], [-0.22, -0.38, 0.010]]],
    ["M", 0.044, 0, [[0.13, 1.28, -0.003], [0.12, 1.00, 0.008], [0.13, 0.66, 0.012], [0.10, 0.36, 0.012], [0.03, 0.12, 0.010], [-0.17, -0.07, 0.008]]],
    ["L", 0.031, 2, [[0.17, 1.24, -0.003], [0.28, 0.98, 0.003], [0.38, 0.64, 0.006], [0.41, 0.34, 0.006], [0.35, 0.10, 0.006], [0.16, -0.05, 0.005]]],
    ["L", 0.012, 1, [[0.18, 1.20, -0.003], [0.36, 0.92, 0.013], [0.51, 0.58, 0.018], [0.55, 0.28, 0.017], [0.50, 0.06, 0.014], [0.35, -0.08, 0.012]]],
    ["L", 0.039, 3, [[0.18, 1.32, -0.003], [0.44, 1.06, 0.009], [0.68, 0.70, 0.013], [0.77, 0.36, 0.012], [0.72, 0.08, 0.010], [0.53, -0.12, 0.008]]],
    ["L", 0.018, 1, [[0.22, 1.30, -0.003], [0.56, 1.04, 0.006], [0.84, 0.66, 0.009], [0.92, 0.28, 0.009], [0.86, -0.12, 0.007], [0.68, -0.50, 0.007]]],
  ].forEach(([group, wide, k, path], i) => {
    wearLock(hair.front, `fringe${i}`, path.map((p) => onHead(...p)), { wide, thick: max(0.0032, wide * 0.20), root: 0.30, belly: 0.52, tail: 0.60, point: 1.7, twist: i % 2 ? 0.25 : -0.2, rows: 30, columns: wide > 0.02 ? 9 : 6, ring: RING_LOW, box: hairBox(k), skin: fringe[group] });
  });

  // Before each ear five locks that part from each other below her cheekbone: some turn to her face, some away from it.
  const JAW = 1.262;
  for (const [name, side] of [["L", 1], ["R", -1]]) {
    const n = side > 0 ? 0 : 1; // the two sides are not mirror images
    /** Hanging before her ear, moved `out` from her face and `fore` to the front. */
    const at = (theta, y, out = 0, fore = 0) => { const [x, , z] = onHead(theta, 0, 0.004); const k = smooth(1.40, 1.27, y); return [side * (x * (1 - 0.06 * k) + out), y, z + fore]; };
    const over = (theta, rise, lift) => onHead(side * theta, rise, lift);
    const main = [over(0.40, 1.34, -0.003), over(0.90, 1.02, 0.007), over(1.08, 0.58, 0.012), over(1.13, 0.16, 0.012), at(1.14, 1.362, 0.005), at(1.15, 1.318, 0.010), at(1.08, 1.280 + 0.010 * n, 0.005), at(0.92, 1.252 + 0.010 * n, -0.010)];
    const far = [over(0.90, 1.34, -0.003), over(1.30, 0.98, 0.004), over(1.42, 0.52, 0.007), over(1.44, 0.12, 0.007), at(1.43, 1.352, 0.000), at(1.40, 1.306, -0.002), at(1.44, 1.266 - 0.008 * n, 0.006), at(1.60, 1.236 - 0.008 * n, 0.028)];
    const [front, rear] = [hang(`Cheek${name}`, main, [1.388, 1.350, 1.310, JAW + 0.012], { stiffness: 2.0 + 0.2 * n, radius: 0.010, soft: 0.6 }), hang(`Side${name}`, far, [1.388, 1.345, 1.300, JAW - 0.010], { stiffness: 1.6 + 0.2 * n, radius: 0.010, soft: 0.55 })];
    [
      ["main", main, 0.040, 4, front, 0.35], ["far", far, 0.034, 5, rear, -0.4],
      ["near", [over(0.34, 1.30, -0.003), over(0.66, 0.98, 0.003), over(0.85, 0.56, 0.006), over(0.90, 0.18, 0.006), at(0.91, 1.368, 0.003, 0.003), at(0.93, 1.330, 0.009, 0.004), at(0.86, 1.296 - 0.012 * n, 0.003, 0.005), at(0.70, 1.274 - 0.012 * n, -0.012, 0.004)], 0.026, 5, front, 0.3],
      ["thin", [over(0.70, 1.26, -0.003), over(1.06, 0.92, 0.014), over(1.22, 0.50, 0.021), over(1.27, 0.12, 0.019), at(1.26, 1.356, 0.013), at(1.20, 1.310, 0.010), at(1.24, 1.268 + 0.014 * n, 0.016), at(1.40, 1.232 + 0.014 * n, 0.036)], 0.014, 4, front, 0.5],
      ["last", [over(1.30, 1.34, -0.003), over(1.62, 0.96, 0.002), over(1.68, 0.50, 0.004), over(1.68, 0.10, 0.004), at(1.68, 1.348, 0.000), at(1.60, 1.298, -0.002), at(1.64, 1.252, 0.004), at(1.82, 1.214, 0.020)], 0.034, 5, rear, -0.5],
    ].forEach(([part, points, wide, k, skin, twist]) => {
      wearLock(hair.front, `${part}${name}`, points, { wide, thick: max(0.0036, wide * 0.22), root: 0.30, belly: 0.45, tail: 0.58, point: 1.7, twist: side * twist, rows: 31, columns: wide > 0.02 ? 9 : 6, ring: RING_LOW, box: hairBox(k), skin });
    });
    hair.front.push(wisp([over(0.50, 1.3, 0.002), over(0.80, 0.9, 0.020), over(0.95, 0.4, 0.026), at(0.96, 1.372, 0.010, 0.006), at(0.90, 1.330, 0.004, 0.010), at(0.94, 1.268, 0.010, 0.010)], 0.0007, front));
    hair.front.push(wisp([over(1.10, 1.3, 0.002), over(1.46, 0.9, 0.018), over(1.58, 0.4, 0.024), at(1.58, 1.360, 0.018), at(1.52, 1.300, 0.022), at(1.66, 1.215, 0.040)], 0.0007, rear));
  }
  // The long one in front of her right shoulder: three strands that cross once on their way down.
  const LONG = [onHead(-0.95, 1.30, -0.003), onHead(-1.18, 0.90, 0.010), onHead(-1.24, 0.42, 0.015), [-0.099, 1.392, 0.024], [-0.100, 1.335, 0.036], [-0.097, 1.275, 0.062], [-0.092, 1.215, 0.110], [-0.087, 1.160, 0.154], [-0.084, 1.110, 0.176], [-0.086, 1.060, 0.174], [-0.093, 1.005, 0.164]];
  const longSkin = hang("Long", LONG, [1.36, 1.29, 1.22, 1.15, 1.08, 1.02], { stiffness: 2.4, radius: 0.026, soft: 0.6 });
  const braid = (from, to, fore, cut) => LONG.slice(0, LONG.length - cut).map((p, i, all) => { const v = i / (all.length - 1); const k = smooth(0.35, 0.95, v); return add(p, [lerp(from, to, k) * smooth(0.12, 0.35, v) + 0.009 * sin(v * 8.5) * smooth(0.25, 0.5, v), 0, fore * sin(PI * v) + 0.002]); });
  wearLock(hair.back, "long0", braid(0.012, -0.014, 0.000, 0), { wide: 0.030, thick: 0.0075, root: 0.30, belly: 0.40, tail: 0.55, twist: 0.4, rows: 42, columns: 8, box: hairBox(5), skin: longSkin });
  wearLock(hair.back, "long1", braid(-0.012, 0.012, 0.009, 1), { wide: 0.024, thick: 0.0065, root: 0.25, belly: 0.40, tail: 0.52, twist: -0.4, rows: 40, columns: 8, box: hairBox(5), skin: longSkin });
  wearLock(hair.back, "long2", braid(0.004, 0.026, 0.014, 2), { wide: 0.010, thick: 0.0040, root: 0.2, belly: 0.5, tail: 0.5, twist: 0.5, rows: 34, columns: 5, box: hairBox(5), skin: longSkin });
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
for (const [name, length, wide] of [["back1", 0.038, 0.0046], ["back3", 0.030, 0.0040], ["back5", 0.044, 0.0050], ["back7", 0.032, 0.0042], ["inside2", 0.026, 0.0036], ["mainL", 0.026, 0.0032], ["farR", 0.022, 0.0028], ["long0", 0.030, 0.0036]]) {
  const { at: start, skin } = hair.tips[name];
  drips.push(sheet(10, 11, (u, v) => {
    const a = u * 2 * PI;
    // A thread that swells into a drop.
    const r = wide * (0.16 + 0.30 * sin(PI * clamp(v / 0.5)) + 0.90 * smooth(0.42, 0.80, v)) * Math.sqrt(max(0, 1 - smooth(0.80, 1.0, v) ** 2));
    const y = start[1] + 0.010 - (length + 0.006) * v;
    return { pos: [start[0] + cos(a) * r, y, start[2] + sin(a) * r * 0.8], uv: [0.5 + 0.5 * cos(a) * 0.9, v], skin: skin(y) };
  }, (p) => [p[0] - start[0], 0, p[2] - start[2]]));
}
/** How far her hair reaches from a point along a direction. */
const hairPoints = [...hair.back, ...hair.front].flatMap((h) => h.pos);
const reachOf = (from, normal, width) => hairPoints.reduce((far, p) => { const q = sub(p, from); const out = dot(q, normal); return out > far && hypot(...sub(q, mul(normal, out))) < width ? out : far; }, 0);

// ---------------------------------------------------------------- face
const FACE_PARTS = [0.5, 0, 1, 1];
const SKIN_CROP = [0, 0, 0.5, 0.5];
// Older and sharper than the sample: long eyes that rise to their outer corner, a narrow jaw, lashes with a red end.
const FACE = {
  blend: [["Fcl_MTH_Fun", 0.20], ["Fcl_HA_Fung1_Up", 1]],
  eye: { wide: 1.08, high: 1.06, slant: 0.075, brow: 2.0 },
  mouth: { narrow: 0.70, down: 6 },
  short: 0.09,
  // How wide she is from her chin to her cheekbones, every 10 mm, next to the sample.
  cheeks: [[1.06], [1.05], [1.02], [0.985], [0.965], [0.975], [1]],
  iris: {
    wide: 1, high: 1.08, up: 0.3, size: [11.5, 13.6], pupil: 0.17,
    colours: { rim: "#260a10", dark: "#7a0c1f", body: "#b9142c", light: "#ee4a55", glow: "#ffa79a" },
    // The light in her eye is a drop.
    light: (rx, ry) => `<path transform="translate(${-rx * 0.56} ${-ry * 0.44}) rotate(16) scale(2.35)" d="M0 -1.6C.3 -.9 .95 -.4 .95 .3A.95 .95 0 0 1 -.95 .3C-.95 -.4 -.3 -.9 0 -1.6Z" fill="#fff"/><path d="M${rx * 0.62} ${ry * 0.22}l2.4 -.5l-.7 1.8l-2.3 .4Z" fill="#fff"/>`,
  },
  lash: {
    colour: "#1d1013", thick: 3.3, wing: [5.6, -2.2], outer: 0.74, points: [0.30, 0.38, 0.46],
    hairs: [[0.06, 3.0, -2.8, 1.0], [0.20, 4.2, -2.4, 1.0], [0.38, 4.6, -0.8, 1.0], [0.58, 4.8, 1.6, 1.0], [0.78, 3.8, 3.4, 1.05], [0.93, 1.8, 4.2, 1.0]],
    above: [[[27.5, 84.0], [33.5, 86.6], [41.0, 87.2], [47.5, 86.4]]],
  },
  brow: { colour: "#3b2a2e", thick: 1.5, arch: 1.4, tilt: 0.6 },
  white: { colour: "#fbf7f7", shade: "#d9c4c8" },
  mouthLine: {
    thick: 1.15, strokes: [[[-14, 17.6], [-9.6, 14.4], [-4.6, 12.8], [-1.4, 12.5]], [[1.4, 12.5], [4.6, 12.8], [9.6, 14.4], [14, 17.6]]],
    lip: { colour: "#e2606a", spark: 10.7, shape: "M-9.4 -14.3C-5.6 -12.2 5.6 -12.2 9.4 -14.3C6.4 -9.9 3.2 -8.8 0 -8.8C-3.2 -8.8 -6.4 -9.9 -9.4 -14.3Z" },
  },
  skin: { ink: "#3c1a20", nose: 36.5, blush: { colour: "#f59a98", much: 0.50, at: [48, 42], size: [14, 12], spark: [50.5, 48.5] }, more: `<circle cx="52" cy="-55.5" r="0.95" fill="#2a1216"/>` },
};
const { face, targetNames, rim: eyeRim } = shapeFace(B, FACE);

// ---------------------------------------------------------------- the coat
const spineOut = (p) => [p[0], 0.02, p[2] - spineZ(p[1])];
const shoulders = (theta, y, r) => {
  if (y >= 1.13) return y > 1.24 && cos(theta) > 0.4 ? min(r, lerp(0.078, 0.054, smooth(1.24, 1.275, y))) : min(r, 0.2 - 0.096 * smooth(0.8, 0.97, abs(sin(theta))));
  return r;
};
const HEIGHTS = [1.272, 1.264, 1.255, 1.246, 1.236, 1.224, 1.208, 1.19, 1.17, 1.15, 1.13, 1.11, 1.09, 1.07, 1.05, 1.03, 1.01, 0.99, 0.972, 0.955, 0.940];
const shirt = top({ heights: HEIGHTS, gap: () => 0.0035, fall: shoulders, columns: 96, smoothing: 2, swing: 0 });
const coat = top({ heights: HEIGHTS, gap: (y) => lerp(0.0078, 0.0062, smooth(1.1, 1.0, y)), fall: shoulders, columns: 96, smoothing: 3, swing: 0 });
/** The front edge of the coat, from her neck to the waist: angle and height. */
const EDGE = [[0.56, 1.272], [0.47, 1.236], [0.385, 1.18], [0.30, 1.12], [0.215, 1.06], [0.15, 1.00], [0.12, 0.972], [0.10, 0.925]];
// Only what the opening shows of the shirt, with a margin: further round it would come through the coat when she bends.
const shirtFront = subset(shirt.part, (tri) => tri.every((v) => abs(shirt.part.uv[v][0] - 0.5) * 2 * PI < min(0.72, along([...EDGE].reverse().map(([t, y]) => [y, t]), shirt.part.pos[v][1]) + 0.20)));

/** A thin round cord along points of { at, out, skin }; `wide` a number, or a function of the point's place in the line. */
const piping = (line, wide, sides = 5) => {
  const middle = [];
  return sheet(sides, line.length - 1, (u, v, _, r) => {
    const { at, out, skin } = line[r];
    const w = typeof wide === "function" ? wide(r) : wide;
    const way = unit(sub(line[min(r + 1, line.length - 1)].at, line[max(0, r - 1)].at));
    const side = unit(cross(out, way));
    const a = u * 2 * PI;
    middle.push(at);
    return { pos: add(at, add(mul(side, cos(a) * w), mul(cross(way, side), sin(a) * w))), uv: [0.5, 0.5], skin };
  }, (p, i) => sub(p, middle[i]));
};
const steps = (n, make) => Array.from({ length: n + 1 }, (_, i) => make(i / n, i));
const pipes = []; // of crimson cloth
const silver = [];
/** The same part with its light turned towards one direction for each point, so that small folds do not break it into scraps. */
const calm = (part, much, to) => ({ ...part, nor: part.nor.map((n, i) => { const out = to(part.pos[i], i); return unit(add(mul(n, 1 - much), mul(out, dot(n, out) < 0 ? -much : much))); }) });
/**
 * A gathered strip of cloth that hangs from a seam: `seam(u)` gives { at, out, down, side, skin, size }. `long` its fall, `deep` how far its
 * folds stand out, `flare` how far all of it does. The picture holds two folds.
 */
const ruffle = (folds, seam, { long, deep, flare = 0, rows = 4, each = 7 }) => {
  const outs = [];
  return calm(sheet(folds * each, rows, (u, v) => {
    const { at, out, down, side, skin, size = 1 } = seam(u);
    const a = u * folds * 2 * PI;
    const open = deep * size * v ** 1.2;
    outs.push(out);
    return { pos: add(at, add(mul(down, long * size * v), add(mul(out, 0.0012 + flare * v + open * (0.5 + 0.5 * cos(a))), mul(side, open * 0.45 * sin(2 * a))))), uv: [(u * folds) / 2, 0.004 + 0.992 * v], skin };
  }, (_, i) => outs[i]), 0.55, (_, i) => outs[i]);
};

// ---- the collar stands around her neck, open in front, turns out at the top and rises to two points
const COLLAR_OPEN = 0.56;
const neckRing = measure(torso, [0, 1.268, spineZ(1.268)], 0.006, 0.09);
const collarAt = (u, v, extra = 0) => {
  const theta = lerp(COLLAR_OPEN + 0.04 * v, 2 * PI - COLLAR_OPEN - 0.04 * v, u);
  const front = 0.5 + 0.5 * cos(theta);
  const corner = smooth(0.13, 0.0, min(u, 1 - u));
  const height = 0.054 + 0.006 * front ** 3 + 0.004 * corner ** 1.5;
  const r = min(ringAt(neckRing, theta), 0.056) + 0.004 + 0.004 * front + (0.022 + 0.022 * front ** 2 + 0.018 * corner) * v ** 1.35 + extra;
  const d = direction(theta);
  return { theta, pos: [d[0] * r, 1.254 + height * v, spineZ(1.268) + d[2] * r - 0.006 * v] };
};
const collarSkin = (v) => mixSkins([[[[CHEST, 1]], 1 - smooth(0.05, 0.6, v) * 0.75], [[[NECK, 1]], smooth(0.05, 0.6, v) * 0.75 + 1e-6]]);
const collarSheet = (extra, way) => sheet(56, 6, (u, v) => ({ pos: collarAt(u, v, extra).pos, skin: collarSkin(v) }), (p) => mul(spineOut(p), way));
const collar = { outer: collarSheet(0.0010, 1), inner: collarSheet(-0.0010, -1) };
// Up one front edge of the collar, around its top, and down the other.
silver.push(piping([...steps(6, (t) => [0, t]).slice(0, -1), ...steps(64, (t) => [t, 1]), ...steps(6, (t) => [1, 1 - t]).slice(1)].map(([u, v]) => { const p = collarAt(u, v); return { at: p.pos, out: direction(p.theta), skin: collarSkin(v) }; }), 0.0014));
// The shirt's own low collar.
const bandAt = (u, v) => {
  const theta = lerp(-0.85, 0.85, u);
  const d = direction(theta);
  const low = shirt.at(theta, 1.246);
  const r = lerp(max(ringAt(neckRing, theta), hypot(low[0], low[2] - spineZ(1.268))) + 0.002, min(ringAt(neckRing, theta), 0.056) + 0.001, v ** 0.6);
  return [d[0] * r, 1.244 + 0.034 * v, spineZ(1.268) + d[2] * r];
};
const band = sheet(32, 3, (u, v) => ({ pos: bandAt(u, v), skin: collarSkin(v * 0.7) }), spineOut);

// ---- the lapels: black over crimson, each folded back from the edge of the coat to a point at her shoulder
const LAPEL = {
  near: [[[0.640, 1.262], [0.540, 1.252], [0.470, 1.234]], [[0.470, 1.234], [0.400, 1.190], [0.300, 1.125], [0.205, 1.055], [0.140, 0.995], [0.100, 0.945]]],
  far: [[[0.700, 1.262], [0.840, 1.244], [1.020, 1.214]], [[1.020, 1.214], [0.840, 1.165], [0.650, 1.110], [0.450, 1.045], [0.280, 0.992], [0.160, 0.945]]],
};
/** `u` from the fold to the free edge, `v` from her neck to the waist; `more` is how far a layer comes out under the one above. */
const lapelAt = (side, u, v, more = 0, lift = 0, full = 0.0050) => {
  const [half, t] = v < 0.3 ? [0, v / 0.3] : [1, (v - 0.3) / 0.7];
  const [a, b] = [curve(LAPEL.near[half], t), curve(LAPEL.far[half], t)];
  const theta = lerp(a[0], b[0] + more, u);
  const y = lerp(a[1], b[1] - more * 0.16 * smooth(0.12, 0.30, v), u);
  const p = coat.at(side * theta, y);
  const roll = 0.0016 + (lift + full * sin(PI * min(1, u * 1.25 + 0.12))) * lerp(0.45, 1, smooth(1.0, 0.75, v));
  return { theta: side * theta, y, pos: add(p, mul(direction(side * theta), roll)), skin: coat.skinAt(p, side * theta) };
};
const lapelSheet = (side, more, lift, columns, full) => calm(sheet(columns, 30, (u, v) => { const p = lapelAt(side, u, v, more, lift, full); return { pos: p.pos, uv: [0.01 + 0.98 * u, 0.004 + 0.992 * v], skin: p.skin }; }, spineOut), 0.4, (p) => unit(spineOut(p)));
const lapels = [1, -1].map((side) => lapelSheet(side, 0, 0.0052, 7));
const underLapels = [1, -1].map((side) => lapelSheet(side, 0.105, 0.0014, 6, 0.0004));
for (const side of [1, -1]) silver.push(piping(steps(40, (v) => { const p = lapelAt(side, 1, v, 0, 0.0054); return { at: p.pos, out: direction(p.theta), skin: p.skin }; }), 0.0010, 4));

// ---- the jabot: three falls of lace on the front of the shirt, each longest in the middle
const jabot = [[1.190, 0.098, 0.030, 0.0030, 6], [1.218, 0.070, 0.026, 0.0068, 5], [1.243, 0.048, 0.021, 0.0106, 4]].map(([y, long, wide, out, folds]) => calm(sheet(folds * 8, 7, (u, v) => {
  const x = u * 2 - 1;
  const a = u * folds * 2 * PI;
  const open = 0.0088 * v ** 1.1 * (1 - 0.3 * abs(x));
  const down = long * v * (1 - 0.40 * abs(x) ** 1.7);
  // It follows her chest, and lies closer to it the further it falls.
  const theta = (x * wide * lerp(0.45, 1.30, v ** 0.8) + open * 0.40 * sin(2 * a)) / 0.085;
  const p = shirt.at(theta, y - down);
  return { pos: add(p, mul(unit([sin(theta) * 0.8, 0.15, cos(theta)]), 0.0025 + out * lerp(1, 0.72, v) * (1 - 0.30 * x * x) + open * (0.5 + 0.5 * cos(a)))), uv: [(u * folds) / 2, 0.004 + 0.992 * v], skin: shirt.skinAt(p, theta) };
}, spineOut), 0.55, (p) => unit(spineOut(p))));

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

// ---- the skirt of the coat: two halves cut away in front, each a long tail behind that ends in a point
const FLARE = 0.70;
for (let c = 0; c < CHAINS; c++) {
  const theta = ((c + 0.5) / CHAINS) * 2 * PI;
  const back = cos(theta) < 0;
  const names = chainDrops(c).map((d, k) => bone(`${chainName(c)}_${k}`, k ? `${chainName(c)}_${k - 1}` : back ? HIPS : theta < PI ? "Lap_L" : "Lap_R", skirtPoint(theta, d, 0.01, FLARE)));
  springs.push({ name: "Skirt", colliderGroups: ["legs"], joints: names.map((node, k) => (k === names.length - 1 ? { node } : { node, hitRadius: back && k > 1 ? 0.055 : 0.02, stiffness: 1.8, gravityPower: 0.12, gravityDir: [0, -1, 0], dragForce: 0.45 })) });
}
const SPLIT = 0.05;
const TURNS = 4; // folds in each half
const foldOf = (u) => cos(u * PI * 2 * TURNS + 0.5);
/** `u` from the front edge to the slit behind, `v` from waist to hem. */
const panelAt = (side, u, v, extra = 0) => {
  const long = 0.300 + 0.022 * smooth(0.10, 0.0, u) - 0.012 * sin(PI * min(1, u / 0.5)) + 0.245 * smooth(0.44, 0.90, u) - 0.060 * smooth(0.90, 1, u);
  const d = v * long;
  const open = 0.03 + 0.66 * smooth(0.02, 0.30, d) + 0.25 * max(0, d - 0.25);
  const theta = side * lerp(open, PI - SPLIT * smooth(0.10, 0.3, d) + 0.03 * smooth(0.12, 0, d), u);
  const free = max(0, d - 0.02);
  // A fold is a round ridge and a narrow valley.
  const wave = foldOf(u);
  const fold = 0.068 * free * (wave > 0 ? wave * 0.7 : wave) * lerp(0.7, 1, u) - 0.012 * smooth(0.12, 0, u) * smooth(0, 0.2, d);
  return { theta, d, pos: skirtPoint(theta, d, 0.0078 + 0.004 * smooth(0, 0.06, d) + fold + extra, FLARE) };
};
const panelSkin = (p) => lapSkin(p.theta, p.d);
const outwards = (p) => [p[0], 0.0, p[2]];
const panels = [1, -1].map((side) => {
  const make = (extra, way) => sheet(54, 14, (u, v) => { const p = panelAt(side, u, v, extra); return { pos: p.pos, uv: [side > 0 ? 0.5 + u / 2 : 0.5 - u / 2, 0.004 + 0.992 * v], skin: panelSkin(p) }; }, (p) => mul(outwards(p), way));
  return { side, outer: make(0.0010, 1), inner: make(-0.0010, -1) };
});
for (const { side } of panels) pipes.push(piping([...steps(12, (t) => [0, 0.03 + 0.97 * t]), ...steps(54, (t) => [t, 1]).slice(1)].map(([u, v]) => { const p = panelAt(side, u, v); return { at: p.pos, out: direction(p.theta), skin: panelSkin(p) }; }), 0.0022, 5));

// ---- the pleated skirt under it, with lace at its hem
const PLEATS = 26;
const underAt = (theta, d, pleat) => skirtPoint(theta, d, 0.0005 + 0.034 * max(0, d - 0.02) * pleat + 0.010 * smooth(0.80, 0.97, cos(theta)) * smooth(0.02, 0.16, d), FLARE * 0.80);
const under = sheet(PLEATS * 5, 6, (u, v, c) => {
  const theta = (u + 0.5) * 2 * PI;
  const d = v * 0.272;
  const f = [0, 0.4, 0.78, 0.86, 0.94][c % 5];
  const turn = (floor(c / 5) + f) / PLEATS;
  const pleat = f < 0.79 ? f / 0.78 : 1 - (f - 0.78) / 0.22;
  const at = c === PLEATS * 5 ? theta : (turn + 0.5) * 2 * PI;
  return { pos: underAt(at, d, c === PLEATS * 5 ? 0 : pleat), uv: [c === PLEATS * 5 ? 1 : turn, 0.004 + 0.992 * v], skin: lapSkin(at, d) };
}, outwards);
// Full in front; under the coat it lies flat.
const hemLace = ruffle(PLEATS, (u) => { const theta = (u + 0.5) * 2 * PI; const d = 0.238; const seen = smooth(-0.1, 0.5, cos(theta)); return { size: lerp(0.8, 1, seen), at: underAt(theta, d, lerp(0.15, 1.05, seen)), out: direction(theta), down: unit(sub(skirtPoint(theta, d + 0.03, 0, FLARE * 0.8), skirtPoint(theta, d, 0, FLARE * 0.8))), side: [cos(theta), 0, -sin(theta)], skin: lapSkin(theta, d) }; }, { long: 0.056, deep: 0.0085, rows: 2, each: 6 });

// ---- the sash: four turns of cloth, each over the one below, drawn together by the knot
const KNOT = 0.80;
const WRAPS = 4;
const WRAP_ROWS = [0, 0.30, 0.66, 0.97];
const sashAt = (theta, turn) => {
  const phase = turn / WRAPS;
  const near = Math.exp(-(((((theta - KNOT + 3 * PI) % (2 * PI)) - PI) / 0.42) ** 2));
  const drawn = lerp(phase, 0.52 + (phase - 0.52) * 0.66, near) + 0.030 * sin(theta * 2 + 1) * sin(PI * phase);
  const height = 1.038 - 0.092 * drawn - 0.007 * cos(theta - KNOT);
  const f = turn % 1;
  const out = turn >= WRAPS ? 0.0015 : 0.0032 + 0.0050 * f ** 0.7 + 0.0040 * sin(PI * clamp(phase)) + 0.003 * near;
  const d = max(0, WAIST_Y - height);
  const base = height > 0.985 ? hypot(coat.at(theta, max(height, 0.973))[0], coat.at(theta, max(height, 0.973))[2] - spineZ(height)) : 0;
  const p = skirtPoint(theta, d, 0.0092, FLARE);
  const r0 = max(base, hypot(p[0], p[2] - spineZ(height)));
  const dir = direction(theta);
  return [dir[0] * (r0 + out), height, spineZ(height) + dir[2] * (r0 + out)];
};
const sashSkin = (theta, p) => mixSkins([[skinFrom(torso, p, 8), 0.55], [[[HIPS, 1]], 0.25], [lapSkin(theta, max(0, WAIST_Y - p[1])), 0.20]]);
const sash = calm(sheet(72, WRAPS * WRAP_ROWS.length, (u, _, __, r) => {
  const theta = (u + 0.5) * 2 * PI;
  const turn = floor(r / WRAP_ROWS.length) + (WRAP_ROWS[r % WRAP_ROWS.length] ?? 0);
  const p = sashAt(theta, turn);
  return { pos: p, uv: [u, 0.002 + (0.996 * turn) / WRAPS], skin: sashSkin(theta, p) };
}, (p) => [p[0], 0, p[2] - 0.034]), 0.5, (p) => unit([p[0], 0, p[2] - 0.034]));
/** What hangs from the knot lies on the coat, and goes with it: a band in three pleats that open on their way down. */
const tail = (theta0, theta1, length, w0, w1, lift, box, slant) => sheet(12, 18, (u, v) => {
  const x = u * 2 - 1;
  const d = 0.008 + v * length * (1 - 0.16 * (0.5 + 0.5 * x * slant) - 0.05 * v * abs(x));
  const theta = lerp(theta0, theta1, v ** 0.8) + 0.035 * sin(v * 5) * v;
  const base = skirtPoint(theta, d, 0, FLARE);
  const across = unit([cos(theta), 0, -sin(theta)]);
  const pleat = 1 - abs(((u * 3) % 1) * 2 - 1);
  return { pos: add(base, add(mul(across, (x / 2) * lerp(w0, w1, smooth(0, 0.8, v))), mul(direction(theta), 0.0215 + lift + 0.014 * v + 0.005 * sin(v * 7 + x) + lerp(0.005, 0.0095, v) * pleat))), uv: [lerp(box[0], box[2], 0.01 + 0.98 * u), 0.005 + 0.99 * v], skin: lapSkin(theta, d) };
}, () => direction((theta0 + theta1) / 2));
const tails = [tail(KNOT + 0.06, KNOT + 0.24, 0.41, 0.024, 0.066, 0.004, [0, 0, 0.5, 1], 1), tail(KNOT - 0.03, KNOT - 0.10, 0.30, 0.022, 0.056, 0.0, [0.5, 0, 1, 1], -1)];

// ---- a rose of the same cloth on the knot, with two leaves of silver
const petals = [];
{
  const p = sashAt(KNOT, 2.2);
  const n = unit([sin(KNOT), 0.10, cos(KNOT)]);
  const side = unit(cross([0, 1, 0], n));
  const up = cross(n, side);
  const skin = sashSkin(KNOT, p);
  const SIZE = 0.0265;
  const place = (a, r, h) => add(p, mul(add(add(mul(side, cos(a) * r), mul(up, sin(a) * r)), mul(n, h)), SIZE));
  // From the heart out: [petals, how far they reach, how high their lip is, how much of a turn each takes, how far the lip rolls back].
  [[2, 0.26, 0.86, 2.6, 0], [3, 0.46, 0.84, 1.75, 0.03], [4, 0.72, 0.70, 1.30, 0.12], [5, 1.02, 0.46, 1.05, 0.20]].forEach(([count, far, high, wide, roll], ring) => {
    for (let k = 0; k < count; k++) {
      const a0 = (k / count) * 2 * PI + ring * 0.9;
      petals.push(sheet(6 + 2 * ring, 5, (u, v) => {
        const x = u * 2 - 1;
        const lip = 1 - 0.20 * abs(x) ** 2.4;
        const r = far * lip * lerp(0.30, 1, v ** 0.8) + 0.05 * (k % 2);
        return { pos: place(a0 + x * wide * (0.55 + 0.45 * v), r, 0.20 + high * sin(v * 1.45) * lip - roll * smooth(0.72, 1, v)), uv: [u, 0.01 + 0.98 * v], skin };
      }, () => n));
    }
  });
  for (const [a0, long] of [[2.75, 1.75], [0.35, 1.55]]) {
    silver.push(sheet(4, 8, (u, v) => {
      const x = u * 2 - 1;
      const wide = 0.36 * sin(PI * v ** 0.8) ** 0.9;
      const [c, s] = [cos(a0), sin(a0)];
      const r = lerp(0.7, long, v);
      return { pos: add(p, mul(add(add(mul(side, c * r - s * x * wide), mul(up, s * r + c * x * wide)), mul(n, 0.30 - 0.18 * v * v + 0.10 * abs(x) * sin(PI * v))), SIZE)), uv: [0.5, 0.5], skin };
    }, () => n));
  }
}
// ---- and a chain from the sash over her right hip, with a drop of blood
{
  const swag = (from, to, sag, turn, n) => steps(n, (t) => {
    const theta = lerp(from, to, t);
    const drop = sag * (1 - (2 * t - 1) ** 2);
    const top = sashAt(theta, turn);
    const d = max(0, WAIST_Y - (top[1] - drop));
    const q = skirtPoint(theta, d, 0.0235, FLARE);
    return { at: [q[0], top[1] - drop, q[2]], out: direction(theta), skin: mixSkins([[sashSkin(theta, top), 1 - smooth(0, 0.05, drop)], [lapSkin(theta, d), smooth(0, 0.05, drop) + 1e-6]]) };
  });
  const links = (r) => (r % 2 ? 0.0017 : 0.0009);
  silver.push(piping(swag(-0.42, -1.25, 0.050, 3.85, 44), links, 4), piping(swag(-0.42, -1.25, 0.082, 3.85, 56), links, 4));
}

// ---- sleeves: a high shoulder, close to the arm, with cloth to spare at the elbow
const SLEEVE = { from: 0.066, to: 0.466 };
const sleeveRadius = (out) => curve([[0.066, 0.014], [0.086, 0.037], [0.110, 0.0480], [0.150, 0.0470], [0.215, 0.0400], [0.275, 0.0372], [0.335, 0.0398], [0.400, 0.0352], [0.482, 0.0320]], armPlace(out))[1];
/** Where `out` stands between the points of a list, for a curve through them. */
const placeIn = (list) => (out) => { const i = clamp(list.findLastIndex((x) => out >= x), 0, list.length - 2); return (i + clamp((out - list[i]) / (list[i + 1] - list[i]))) / (list.length - 1); };
const ARM_AT = [0.060, 0.100, 0.140, 0.178, 0.257, 0.336, 0.390, 0.440, 0.490, 0.530, 0.570];
const armLine = ARM_AT.map((out) => { const { middle, radius } = armAt(out); return [...middle, radius]; });
const armPoint = (out) => curve(armLine, placeIn(ARM_AT)(out));
const armPlace = placeIn([0.066, 0.086, 0.110, 0.150, 0.215, 0.275, 0.335, 0.400, 0.482]);
const armWay = (x0, out, a, r) => { const [y, z] = armPoint(out); return { at: [x0 * out, y + cos(a) * r, z + sin(a) * r], way: [0, cos(a), sin(a)] }; };
const armOut = (p) => { const [y, z] = armPoint(abs(p[0])); return [0, p[1] - y, p[2] - z]; };
const upperArms = join([torso, ...armPieces]);
/** Cloth bends in a rounder curve than the elbow in it. */
const sleeveSkin = (s, out) => { const t = smooth(0.326 - 0.10, 0.326 + 0.095, out); return [[`J_Bip_${s}_UpperArm`, 1 - t], [`J_Bip_${s}_LowerArm`, t]].filter(([, w]) => w); };
const shoulderSkin = (s, p, out) => { const near = 1 - smooth(0.125, 0.2, out); return near ? mixSkins([[skinFrom(upperArms, p, 10), near], [sleeveSkin(s, out), 1 - near + 1e-6]]) : sleeveSkin(s, out); };
const sleeves = [["L", 1], ["R", -1]].map(([s, x0]) => sheet(36, 37, (u, v) => {
  // It leaves the coat at a steep angle, so that the seam between them is one clean line.
  const out = lerp(SLEEVE.from, SLEEVE.to, v);
  const a = u * 2 * PI + PI; // the seam runs under the arm
  const bare = out > 0.12 ? armPoint(out)[2] + 0.0035 : 0;
  const { at } = armWay(x0, out, a, max(bare, sleeveRadius(out)) + 0.0018 * sin((out - 0.326) * 190) * smooth(0.055, 0.0, abs(out - 0.326)) * (0.5 - 0.5 * cos(a)));
  return { pos: at, uv: [x0 > 0 ? u : 1 - u, 0.003 + 0.994 * v], skin: shoulderSkin(s, at, out) };
}, armOut));
// Over the shoulder two caps that end in a point, black over crimson.
const caps = [];
const underCaps = [];
for (const [s, x0] of [["L", 1], ["R", -1]]) {
  const capAt = (u, v, more, lift) => {
    const a = (u * 2 - 1) * 2.05;
    const side = abs(u * 2 - 1);
    const end = 0.093 + more + 0.086 * (1 - side ** 1.25);
    const out = lerp(0.080, end, v);
    const p = armWay(x0, out, a, sleeveRadius(out) + lift + 0.0052 * v + 0.0016);
    return { at: p.at, way: p.way, skin: shoulderSkin(s, p.at, out) };
  };
  const cap = (more, lift, from, rows) => sheet(24, rows, (u, t) => { const v = lerp(from, 1, t); const p = capAt(u, v, more, lift); return { pos: p.at, uv: [u, 0.004 + 0.992 * v], skin: p.skin }; }, armOut);
  caps.push(cap(0, 0.0022, 0, 9));
  underCaps.push(cap(0.013, 0, 0.55, 3));
  silver.push(piping(steps(24, (u) => { const p = capAt(u, 1, 0, 0.0022); return { at: p.at, out: p.way, skin: p.skin }; }), 0.0012, 4));
}
// Deep cuffs, turned back and wider towards the elbow, crimson inside. The upper edge rises to a point on the outer side.
const CUFF = { from: 0.424, to: 0.520 };
const cuffRadius = (v) => lerp(0.0525, 0.0385, smooth(-0.1, 1.05, v)) + 0.0016;
const cuffAt = (x0, a, v) => { const out = lerp(CUFF.from - 0.016 * (0.5 + 0.5 * cos(a)) ** 3, CUFF.to, v); return { out, ...armWay(x0, out, a, cuffRadius(v)) }; };
const cuffs = [["L", 1], ["R", -1]].map(([s, x0]) => sheet(36, 6, (u, v) => { const { at, out } = cuffAt(x0, u * 2 * PI + PI, v); return { pos: at, uv: [x0 > 0 ? u : 1 - u, 0.004 + 0.992 * v], skin: armSkin(s, out) }; }, armOut));
const cuffLinings = cuffs.map((c) => inside(c, 0.0016));
for (const [s, x0] of [["L", 1], ["R", -1]]) for (const v of [0, 1]) silver.push(piping(steps(36, (t) => { const { at, way, out } = cuffAt(x0, t * 2 * PI, v); return { at, out: way, skin: armSkin(s, out) }; }), 0.0013, 4));
// Lace falls from inside them over her hands.
const handSkin = (s, out) => { const t = 0.55 * smooth(0.515, 0.565, out); return mixSkins([[armSkin(s, out), 1 - t], [[[`J_Bip_${s}_Hand`, 1]], t + 1e-6]]); };
const laceCuffs = [["L", 1], ["R", -1]].flatMap(([s, x0]) => [[0.500, 0.0345, 0.052, 11], [0.504, 0.0300, 0.066, 10]].map(([out, r, long, folds]) => ruffle(folds, (u) => {
  const a = u * 2 * PI + PI;
  const { at, way } = armWay(x0, out, a, r);
  return { at, out: way, down: unit([x0, way[1] * 0.12, way[2] * 0.12]), side: [0, -sin(a), cos(a)], skin: handSkin(s, out + long * 0.6) };
}, { long, deep: 0.0082, rows: 4, each: 6 })));
// And no light goes past the wrist.
const stops = ["L", "R"].map((s) => sleeve(s, { from: 0.5075, to: 0.508, rows: 1, columns: 24, radius: (out) => lerp(0.0380, 0.006, (out - 0.5075) / 0.0005) })).map((p) => ({ ...p, uv: p.uv.map(([u]) => [u, 0.97]) }));

// ---------------------------------------------------------------- boots
// Each ring goes from the front of the leg to its back, then from the instep to the sole: [front z, y, back z, y, half width].
const BOOT = [
  [0.012, 0.362, -0.098, 0.346, 0.0465], [0.010, 0.330, -0.099, 0.322, 0.0460], [0.007, 0.285, -0.096, 0.280, 0.0435], [0.004, 0.235, -0.085, 0.232, 0.0370], [0.004, 0.190, -0.073, 0.190, 0.0315], [0.008, 0.155, -0.068, 0.150, 0.0292],
  [0.018, 0.132, -0.071, 0.115, 0.0296], [0.032, 0.114, -0.078, 0.078, 0.0315], [0.050, 0.099, -0.080, 0.042, 0.0340], [0.068, 0.087, -0.058, 0.031, 0.0365], [0.085, 0.077, -0.015, 0.031, 0.0390], [0.102, 0.068, 0.030, 0.031, 0.0398], [0.118, 0.059, 0.068, 0.031, 0.0365], [0.132, 0.050, 0.098, 0.031, 0.0285], [0.141, 0.042, 0.122, 0.031, 0.0165], [0.145, 0.036, 0.138, 0.032, 0.0040],
];
const FOOT_X = 0.0705;
const bootSkin = (s, y, z) => { const toe = smooth(0.055, 0.095, z) * smooth(0.12, 0.08, y); const own = legSkin(s, y); return toe ? mixSkins([[own, 1 - toe], [[[`J_Bip_${s}_ToeBase`, 1]], toe]]) : own; };
/** A point of the boot: `u` around it from behind, `v` from the top to the toe. */
const bootAt = (x0, u, v, extra = 0) => {
  const [fz, fy, bz, by, wide] = curve(BOOT, v);
  const a = u * 2 * PI + PI;
  const [c, q] = [cos(a), sin(a)];
  const t = 0.5 + 0.5 * c; // 1 in front, 0 behind
  const flat = smooth(0.35, 0.65, v); // the sole side is flat, the toe side round
  const spread = sign(q) * abs(q) ** lerp(1, c < 0 ? 0.55 : 0.9, flat);
  const middle = [x0 * FOOT_X, (fy + by) / 2, (fz + bz) / 2];
  const p = [x0 * FOOT_X + spread * wide, lerp(by, fy, t), lerp(bz, fz, t)];
  const out = unit(sub(p, middle));
  return { pos: add(p, mul(out, extra)), middle, out };
};
const boots = ["L", "R"].map((s) => {
  const x0 = s === "L" ? 1 : -1;
  const wear = (columns, rows, at, more = {}) => { const mids = []; return sheet(columns, rows, (u, v) => { const p = at(u, v); mids.push(p.middle); return { pos: p.pos, uv: [x0 > 0 ? u : 1 - u, 0.003 + 0.994 * v], skin: bootSkin(s, p.pos[1], p.pos[2]), ...more }; }, (p, i) => sub(p, mids[i])); };
  const outer = wear(28, 32, (u, v) => bootAt(x0, u, v));
  // The top is turned down and falls to a point in front.
  const front = (u) => (0.5 - 0.5 * cos(u * 2 * PI)) ** 4;
  const cuffAt = (u, v) => bootAt(x0, u, lerp(-0.0001, 0.098 + 0.085 * front(u), v), 0.0022 + 0.0062 * smooth(0.05, 1, v));
  const cuff = wear(28, 5, cuffAt);
  const line = (at, n = 32) => steps(n, (u) => { const p = at(u); return { at: p.pos, out: p.out, skin: bootSkin(s, p.pos[1], p.pos[2]) }; });
  silver.push(piping(line((u) => cuffAt(u, 1)), 0.0014, 4));
  pipes.push(piping(line((u) => bootAt(x0, u, 0, 0.0014)), 0.0020, 4));
  // Two straps, each with its buckle on the outer side.
  const straps = [[0.262, 0.0095], [0.400, 0.0100]].map(([v0, half]) => {
    const at = (u, v, more = 0) => { const lean = 0.020 * cos(u * 2 * PI); const p = bootAt(x0, u, v0 + lean, 0.0028 + more); return { ...p, pos: add(p.pos, [0, (0.5 - v) * 2 * half, 0]) }; };
    const uBuckle = x0 > 0 ? 0.69 : 0.31;
    const frame = Array.from({ length: 17 }, (_, i) => { const a = (i / 16) * 2 * PI + PI / 4; const box = (x) => sign(x) * min(1, abs(x) * 1.5); const p = at(uBuckle + 0.040 * box(cos(a)), 0.5 - 0.72 * box(sin(a)), 0.0016); return { at: p.pos, out: p.out, skin: bootSkin(s, p.pos[1], p.pos[2]) }; });
    silver.push(piping(frame, 0.0017, 4), piping(steps(3, (t) => { const p = at(uBuckle + lerp(-0.038, 0.030, t), 0.5, 0.0026); return { at: p.pos, out: p.out, skin: bootSkin(s, p.pos[1], p.pos[2]) }; }), 0.0012, 4));
    return wear(28, 2, (u, v) => { const p = at(u, v); return { ...p, pos: add(p.pos, mul(p.out, v === 0.5 ? 0.0008 : 0)) }; }, { uv: [0.985, 0.985] });
  });
  const wide = (z) => along([[-0.085, 0.001], [-0.083, 0.012], [-0.074, 0.024], [-0.055, 0.0325], [-0.02, 0.0345], [0.03, 0.0395], [0.075, 0.0405], [0.105, 0.0350], [0.13, 0.0230], [0.145, 0.011], [0.1505, 0.001]], z);
  /** A slab of the sole between two lengths of the foot; `narrow` how much smaller it is at the ground, `lean` how far that goes forward. */
  const slab = (z0, z1, top, bottom, narrow, lean, [v0, v1]) => {
    const outline = Array.from({ length: 33 }, (_, i) => { const a = (i / 32) * 2 * PI; const z = lerp(z0, z1, 0.5 + 0.5 * cos(a)); return [sin(a) === 0 ? 0 : sign(sin(a)) * wide(z) * min(1, abs(sin(a)) * 2.6), z]; });
    const levels = [[top, 1, 0], [lerp(top, bottom, 0.12), 1.035, 0.1], [lerp(top, bottom, 0.55), 1.02 - narrow, 0.5], [bottom, 1.02 - narrow * 0.8, 0.9], [bottom, 0, 1]];
    const mid = (z0 + z1) / 2;
    return sheet(32, levels.length - 1, (u, _, c, r) => { const [y, k, v] = levels[r]; const [x, z] = outline[c]; const p = [x0 * FOOT_X + x * k, y, mid + (z - mid) * k + lean * v]; return { pos: p, uv: [u, lerp(v0, v1, v)], skin: bootSkin(s, 0.05, p[2]) }; }, (p) => [p[0] - x0 * FOOT_X, (p[1] - 0.02) * 0.5, p[2] - mid]);
  };
  // A thin crimson welt, a black platform and a heel that narrows on its way down.
  const soles = [slab(-0.084, 0.1505, 0.0350, 0.0255, 0.01, 0, [0.02, 0.23]), slab(0.012, 0.148, 0.0265, 0.0, 0.05, 0.001, [0.27, 0.98]), slab(-0.083, -0.016, 0.0265, 0.0, 0.20, 0.004, [0.27, 0.98])];
  return { outer, cuff, straps, lining: inside(subset(outer, (tri) => tri.some((v) => outer.uv[v][1] < 0.12)), 0.0012), soles };
});
const BOOT_TOP = 0.33;

// ---------------------------------------------------------------- glass, silver and blood
// Places in the picture of the small things.
const SMALL = { vial: [0, 0, 0.5, 1], gloss: [0.5, 0, 1, 1] };
const small = [];
const inBone = (name) => [[name, 1]];
/** A thorn: a horn of silver from `a` to a point at `b`, bent by `bow`. */
const thorn = (a, b, wide, bow, skin) => { const mid = add(mul(add(a, b), 0.5), bow); const line = steps(6, (t) => add(add(mul(a, (1 - t) ** 2), mul(mid, 2 * t * (1 - t))), mul(b, t * t))); const out = unit(add(bow, [1e-4, 2e-4, 3e-4])); return piping(line.map((at) => ({ at, out, skin })), (r) => wide * max(0.04, 1 - r / 6) ** 0.8, 6); };
/** A drop that hangs from a claw of silver. */
const setDrop = (centre, front, wide, high, skin, columns = 14, rows = 12, claw = true) => {
  small.push(drop(centre, [0, 1, 0], front, wide, high, skin, SMALL.gloss, columns, rows));
  if (!claw) return;
  const top = add(centre, [0, high * 0.40, 0]);
  silver.push(sheet(10, 4, (u, v, c) => { const a = u * 2 * PI; const [h, w] = [[0.16, 0.02], [0.14, 0.16], [0.05, 0.20], [-0.06, 0.40], [c % 2 ? -0.10 : -0.24, c % 2 ? 0.50 : 0.66]][round(v * 4)]; return { pos: add(top, [cos(a) * w * wide, h * high, sin(a) * w * wide]), uv: [0.5, 0.5], skin }; }, (p) => add(sub(p, top), [0, 0.002, 0])));
};
{
  // A stone in silver closes the collar. The vial hangs from it, on the lace.
  const skin = inBone(CHEST);
  const stone = add(shirt.at(0, 1.246), [0, 0, 0.0235]);
  small.push({ ...dome(stone, unit([0, 0.12, 1]), [0, 1, 0], 0.0092, 0.0108, 0.0070, skin, SMALL.gloss) });
  silver.push(piping(steps(24, (t) => { const a = t * 2 * PI; return { at: add(stone, [cos(a) * 0.0098, sin(a) * 0.0114, 0.0004]), out: [0, 0, 1], skin }; }), 0.0018, 5));
  for (const [a, far] of [[0.35, 0.024], [PI - 0.35, 0.024], [-0.45, 0.019], [PI + 0.45, 0.019]]) silver.push(thorn(add(stone, [cos(a) * 0.010, sin(a) * 0.011, 0]), add(stone, [cos(a) * far, sin(a) * far * 1.2, -0.003]), 0.0021, [0, 0.003, 0.002], skin));
  const p = [0, 1.186, shirt.at(0, 1.172)[2] + 0.0205];
  small.push(drop(p, unit([0, 1, -0.10]), [0, 0, 1], 0.0125, 0.042, skin, SMALL.vial, 20, 16));
  const neck = add(p, [0, 0.0205, -0.0020]);
  silver.push(sheet(12, 6, (u, v, _, r) => { const [h, w] = [[0.0062, 0], [0.0062, 0.0036], [0.0036, 0.0050], [0.0012, 0.0036], [-0.0020, 0.0044], [-0.0060, 0.0050], [-0.0085, 0.0062]][r]; const a = u * 2 * PI; return { pos: add(neck, [cos(a) * w, h, sin(a) * w]), uv: [0.5, 0.5], skin }; }, (q) => sub(q, neck)));
  silver.push(piping(steps(14, (t) => { const y = lerp(stone[1] - 0.010, neck[1] + 0.006, t); return { at: [0, y, lerp(max(stone[2], shirt.at(0, y)[2] + 0.0185), neck[2], t ** 3)], out: [0, 0, 1], skin }; }), (r) => (r % 2 ? 0.0016 : 0.0009), 5));
  // Drops for buttons, down both sides of the coat, each on a clasp of silver.
  for (const side of [1, -1]) for (const [theta, h] of [[0.86, 1.112], [0.72, 1.082], [0.60, 1.052]]) {
    const q = coat.at(side * theta, h);
    const across = unit(sub(coat.at(side * (theta + 0.05), h), q));
    const n = direction(side * theta);
    setDrop(add(q, mul(n, 0.0034)), n, 0.0058, 0.0175, coat.skinAt(q, side * theta), 10, 8, false);
    silver.push(piping(steps(4, (t) => ({ at: add(add(q, [0, 0.0068, 0]), add(mul(across, lerp(-0.011, 0.011, t)), mul(n, 0.0034 + 0.0012 * sin(PI * t)))), out: n, skin: coat.skinAt(q, side * theta) })), (r) => [0.0006, 0.0014, 0.0018, 0.0014, 0.0006][r], 5));
  }
  for (const [s, x0] of [["L", 1], ["R", -1]]) for (const v of [0.26, 0.50, 0.74]) {
    const c = cuffAt(x0, 0.95, v);
    small.push(drop(add(c.at, mul(c.way, 0.0014)), [x0 * -1, 0, 0], c.way, 0.0046, 0.0145, armSkin(s, c.out), SMALL.gloss, 10, 8));
  }
  // Two on her back, where the tails begin.
  for (const side of [1, -1]) { const q = panelAt(side, 0.90, 0.13, 0.003); setDrop(q.pos, direction(q.theta), 0.0062, 0.0185, panelSkin(q), 10, 8, false); }
  // And the one on the chain.
  const q = skirtPoint(-0.835, WAIST_Y - 0.872, 0.022, FLARE);
  setDrop([q[0], 0.856, q[2]], direction(-0.835), 0.0078, 0.026, lapSkin(-0.835, 0.13), 12, 10);
}
{
  // Over her left temple a branch of silver thorns, half a crown, holds three drops.
  const skin = inBone(HEAD);
  const from = add(SKULL, [0, 0.045, 0]);
  const normal = unit([0.70, 0.20, 0.66]);
  const centre = add(from, mul(normal, reachOf(from, normal, 0.020) + 0.001));
  const side = unit(cross([0, 1, 0], normal));
  const up = cross(normal, side);
  const on = (x, y, out) => { const q = add(centre, add(mul(side, x), mul(up, y))); const n = unit([q[0] - SKULL[0], (q[1] - SKULL[1]) * 0.5, q[2] - SKULL[2]]); const bend = 4.6 * (x * x + 0.5 * y * y); return { at: add(q, mul(n, out - bend)), n }; };
  const BRANCH = [[-0.047, -0.004], [-0.030, 0.006], [-0.010, 0.008], [0.012, 0.001], [0.032, -0.012], [0.048, -0.030]];
  const branch = (lift, turn, wide) => piping(steps(30, (t) => { const [x, y] = curve(BRANCH, t); const { at, n } = on(x, y + 0.0022 * sin(t * 15 + turn), lift + 0.0018 * cos(t * 15 + turn)); return { at, out: n, skin }; }), (r) => wide * sin(PI * (0.05 + 0.90 * (r / 30))) ** 0.6, 6);
  silver.push(branch(0.0060, 0, 0.0021), branch(0.0060, PI, 0.0017));
  for (const [t, x, y, wide] of [[0.10, -0.012, 0.016, 0.0019], [0.27, -0.005, 0.026, 0.0023], [0.45, 0.004, 0.032, 0.0026], [0.63, 0.013, 0.026, 0.0023], [0.80, 0.017, 0.016, 0.0020], [0.93, 0.015, 0.005, 0.0016], [0.36, -0.010, -0.012, 0.0016], [0.72, -0.010, -0.013, 0.0016]]) {
    const [bx, by] = curve(BRANCH, t);
    const [a, b] = [on(bx, by, 0.006), on(bx + x, by + y, 0.0085)];
    silver.push(thorn(a.at, b.at, wide, mul(side, -x * 0.25), skin));
  }
  for (const [x, y, wide, high] of [[0.004, -0.024, 0.0132, 0.047], [-0.022, -0.010, 0.0078, 0.029], [0.029, -0.036, 0.0086, 0.033]]) { const { at, n } = on(x, y, 0.0105); setDrop(at, unit([n[0], 0, n[2]]), wide, high, skin, 16, 14); }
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
/**
 * A stroke of a pen through `points`: `root` and `tip` are how wide it is at its ends, as parts of `wide`; `belly` how much it swells between them.
 * A line of ink begins at the weight of a form and ends in a point.
 */
function ink(points, wide, colour, { root = 1, tip = 0, belly = 0, opacity = 1 } = {}) {
  const steps = max(12, points.length * 5);
  const on = Array.from({ length: steps + 1 }, (_, i) => curve(points, i / steps));
  const [one, other] = [[], []];
  on.forEach(([x, y], i) => {
    const [a, b] = [on[max(0, i - 1)], on[min(steps, i + 1)]];
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const far = hypot(dx, dy) || 1;
    const t = i / steps;
    const w = (wide / 2) * (lerp(root, tip, t) + belly * sin(PI * t));
    one.push(`${f1(x - (dy / far) * w)} ${f1(y + (dx / far) * w)}`);
    other.unshift(`${f1(x + (dy / far) * w)} ${f1(y - (dx / far) * w)}`);
  });
  return `<path d="M${[...one, ...other].join("L")}Z" fill="${colour}" fill-opacity="${opacity}"/>`;
}
/** A flat tone between two lines of points. */
const tone = (a, b, colour, opacity = 1) => { const run = (points) => Array.from({ length: 19 }, (_, i) => curve(points, i / 18).map(f1).join(" ")); return `<path d="M${[...run(a), ...run(b).reverse()].join("L")}Z" fill="${colour}" fill-opacity="${opacity}"/>`; };

const paint = {};
const NIGHT = { base: "#35272f", deep: "#231921", ink: "#17080d" };
const BLOOD = { base: "#c01b34", deep: "#7c1026", ink: "#33050f" };
/** One lock of hair: one tone, a deeper one down its side where `side` says from and to, and at most two lines in `lines`: [x, from, to] each, thick where it begins. `dye`: where its end is dipped in blood. */
const lockColumn = (k, size, dye, lines, seed, n = 5, side) => {
  const w = size / 8;
  const at = (x, y) => [(k + x) * w, y * size];
  const x0 = k * w;
  /** The edge of the dye: it climbed a few hairs further than the rest, no two of them alike. */
  const edge = (from, far) => {
    const cuts = [0, ...Array.from({ length: n - 1 }, (_, i) => (i + 1 + between(-0.3, 0.3)) / n), 1];
    return `M${x0} ${size}V${f1(from * size)}${cuts.slice(1).map((c, i) => { const [a, b] = [x0 + cuts[i] * w, x0 + c * w]; const up = from - far * [0.35, 1, 0.55, 0.2, 0.8][(i + seed) % 5]; return `Q${f1(lerp(a, b, 0.40))} ${f1(from * size)} ${f1(lerp(a, b, 0.55))} ${f1(up * size)}Q${f1(lerp(a, b, 0.62))} ${f1(from * size)} ${f1(b)} ${f1(from * size)}`; }).join("")}V${size}Z`;
  };
  return `<svg x="${x0}" y="0" width="${w}" height="${size}" viewBox="${x0} 0 ${w} ${size}"><rect x="${x0}" width="${w}" height="${size}" fill="${NIGHT.base}"/>
    ${side ? tone([0, 0.4, 0.75, 1].map((f) => at(1.05, lerp(...side, f))), [0, 0.4, 0.75, 1].map((f, i) => at([1.0, 0.70, 0.78, 1.0][i], lerp(...side, f))), NIGHT.deep) : ""}
    ${dye < 1 ? `<path d="${edge(dye, n > 3 ? 0.10 : 0.05)}" fill="#5a1626"/><path d="${edge(lerp(dye, 1, 0.24), n > 3 ? 0.085 : 0.05)}" fill="${BLOOD.base}"/>` : ""}
    ${lines.map(([x, from, to]) => ink([at(x, from), at(x + 0.05, lerp(from, to, 0.5)), at(x + 0.02, to)], w * 0.055, NIGHT.ink, { root: from > 0.9 ? 1 : 0.1, tip: 0.05, belly: from > 0.9 ? 0.25 : 0.9 })).join("")}</svg>`;
};
/** The crimson layer under her hair: a tone, a deeper one near her head, one line. */
const insideColumn = (k, size, dark) => {
  const w = size / 8;
  const at = (x, y) => [(k + x) * w, y * size];
  return dark ? `<rect x="${k * w}" width="${w}" height="${size}" fill="#241820"/><rect x="${k * w}" y="${0.86 * size}" width="${w}" height="${0.14 * size}" fill="${BLOOD.deep}"/>` : `<rect x="${k * w}" width="${w}" height="${size}" fill="#a3182e"/><path d="M${k * w} 0H${(k + 1) * w}V${0.44 * size}L${(k + 0.72) * w} ${0.56 * size}L${(k + 0.5) * w} ${0.46 * size}L${(k + 0.26) * w} ${0.62 * size}L${k * w} ${0.48 * size}Z" fill="#5c0f20"/>${ink([at(0.45, 1), at(0.52, 0.8), at(0.46, 0.60)], w * 0.05, BLOOD.ink, { root: 1 })}`;
};
/** The light on one lock: a few soft upright ovals in a row, each [x, how far up or down, how long]; and one on what is still wet. */
const shineColumn = (k, size, ring, dye, high, ovals) => {
  const w = size / 8;
  const oval = (x, y, rx, ry, colour) => `<ellipse cx="${f1((k + x) * w)}" cy="${f1(y)}" rx="${f1(rx)}" ry="${f1(ry)}" fill="${colour}"/>`;
  return `<g filter="url(#soft)">${ovals.map(([x, y, long]) => oval(x, (ring * size) + y * high, w * 0.062 * (0.6 + 0.4 * long), high * 1.25 * long, "#7d6672")).join("")}${dye < 1 ? oval(0.42, lerp(dye, 1, 0.70) * size, w * 0.045, high * 0.9, "#8a5a62") : ""}</g>`;
};
{
  const size = 2048;
  const black = `<defs><filter id="soft"><feGaussianBlur stdDeviation="2.2"/></filter></defs><rect width="${size}" height="${size}" fill="#000"/>`;
  const picture = (content) => png(sharp(svg(size, size, content)).removeAlpha());
  // [where the dye begins, the lines, the light]. The back: five locks to choose from and the long one of the front. Then the inside.
  const BACK = [[0.80, [[0.40, 1, 0.58]], [[0.36, 0, 1]]], [0.83, [[0.55, 0.06, 0.34]], [[0.55, 0.3, 0.7], [0.70, 0.5, 0.45]]], [0.78, [[0.58, 1, 0.42]], []], [0.84, [], [[0.45, -0.2, 0.9]]], [0.81, [[0.36, 0.30, 0.70]], [[0.60, 0.2, 0.6]]], [0.80, [[0.46, 1, 0.50]], [[0.40, 0.2, 0.7]]]];
  paint.hairBack = await picture(`${BACK.map(([dye, lines], k) => lockColumn(k, size, dye, lines, k, 3, [[0.20, 0.95], [0.30, 0.80], , [0.16, 0.70], [0.35, 1.0], [0.25, 0.9]][k])).join("")}${insideColumn(6, size, true)}${insideColumn(7, size, false)}`);
  paint.hairBackLight = await picture(`${black}${BACK.map(([dye, , ovals], k) => shineColumn(k, size, RING_V, dye, size * 0.012, ovals)).join("")}`);
  // The front: four locks of the fringe, and two of those before her ears.
  const FRONT = [[1, [[0.42, 1.02, 0.52]], [[0.40, 0, 1]]], [1, [], [[0.52, 0.3, 0.8], [0.68, 0.5, 0.5]]], [1, [[0.60, 0.08, 0.40]], []], [1, [[0.55, 1.02, 0.66]], [[0.50, 0.2, 0.7]]], [0.80, [[0.62, 1.02, 0.66], [0.30, 0.10, 0.50]], [[0.42, 0.3, 0.9]]], [0.82, [], []]];
  paint.hairFront = await picture(`${FRONT.map(([dye, lines], k) => lockColumn(k, size, dye, lines, k + 2, 5, [[0.30, 1.0], , [0.35, 1.0], , [0.25, 0.9]][k])).join("")}${insideColumn(6, size, true)}${insideColumn(7, size, false)}`);
  paint.hairFrontLight = await picture(`${black}${FRONT.map(([dye, , ovals], k) => shineColumn(k, size, RING_LOW, dye, size * 0.026, ovals)).join("")}`);
  paint.drip = await png(sharp(svg(128, 256, `<rect width="128" height="256" fill="${BLOOD.base}"/><rect width="38" height="256" fill="${BLOOD.deep}"/><ellipse cx="78" cy="192" rx="9" ry="17" fill="#fff"/>`)).removeAlpha());
}

// ---- face
const SCALP = rgb("#1b1617");
const fair = (p) => mix(p, [252, 228, 224], 0.6);
const FLAT = fair([253, 234, 226]);
{
  const skin = recolour(await cut(A.image("Face_00", "_MainTex"), SKIN_CROP, 2048, 2048), (p, x, y) => {
    const dark = y < 0.63 ? 1 - smooth(0.42, 0.66, luma(p)) : 0;
    // Only the eye openings stay transparent; a transparent border would leak through the seams.
    const eye = abs(abs(x - 0.5) - 0.158) < 0.08 && y > 0.45 && y < 0.62;
    return p[3] < 128 && !eye ? [...FLAT, 255] : [...mix(mix(fair(p.slice(0, 3)), FLAT, 0.9), SCALP, dark), p[3]];
  });
  const both = (content) => `${content}<g transform="translate(1024 0) scale(-1 1)">${content}</g>`;
  const drawn = await paintFace({ face, rim: eyeRim }, FACE, skin, SKIN_CROP);
  Object.assign(paint, drawn);
  paint.hairTips = await png(sharp(svg(64, 256, `<defs>${linearGradient("t", [[0, "#fff"], [0.9, "#fff"], [1, "#222"]])}</defs><rect width="64" height="256" fill="url(#t)"/>`)).removeAlpha());
  paint.faceOutline = await png(sharp(await encode(await cut(B.image("Face_00", "_OutlineWidthTexture"), SKIN_CROP, 128, 128))).removeAlpha());
}
{
  const parts = await cut(A.image("FaceMouth", "_MainTex"), FACE_PARTS, 1024, 2048);
  const mouth = await cut(B.image("FaceMouth", "_MainTex"), FACE_PARTS, 1024, 2048);
  mouth.data.copy(parts.data, 1536 * 1024 * 4, 1536 * 1024 * 4);
  recolour(parts, (p, x, y) => (y < 0.25 || (y > 0.5 && y < 0.75) ? [38, 20, 24, 0] : y < 0.5 ? [...mix(p.slice(0, 3), rgb("#f6f1f2"), 0.4), p[3]] : p));
  paint.faceParts = await paintOver(await encode(parts), 1024, 2048, [`<defs>${linearGradient("t", [[0, "#5a1826", 1], [0.45, "#a83c4e", 0.95], [1, "#dc6f7a", 0.9]], 'x1="0" y1="0" x2="1" y2="0"')}${linearGradient("k", [[0, "#3c0c18", 1], [0.6, "#6a1b2b", 1], [1, "#84293a", 0.95]])}</defs>
    <rect x="256" y="1628" width="160" height="164" fill="url(#t)"/>${line("M262 1710H384", "#8a2c3a", 4, 0.35)}${line("M340 1672Q392 1676 400 1700", "#ffd3d3", 7, 0.8)}<rect y="1792" width="512" height="256" fill="url(#k)"/>`, "atop"]);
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
      // One tone, a little lighter in front.
      const turn = ((x > 0.5 ? x : 1 - x) - 0.818) / 0.24;
      const middle = abs(cos(turn * 2 * PI)) ** 1.6;
      return [...mix(rgb("#231920"), rgb("#4d3841"), middle > 0.35 ? 0.35 : 0), 255];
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
// Every cloth is one flat tone, one deeper tone with a hard edge for its folds, and a thin even line for a seam or a crease. Nothing shines.
const BLACK = { base: "#302a37", deep: "#211c28", ink: "#0d0910" };
const RED = { base: "#b81c34", deep: "#7f1128", ink: "#33050f" };
const WHITE = { base: "#f6f1ee", deep: "#cfc4d0", ink: "#5f4f5b" };
const THREAD = "#a5a0b2";
const TORSO_W = 2048;
const TORSO_H = 1024;
const X = (theta) => (theta / (2 * PI) + 0.5) * TORSO_W;
const Y = (y) => coat.v(y) * TORSO_H;
const onCoat = (points) => points.map(([t, y]) => [X(t), Y(y)]);
/** A fold that is born at the first point, where the cloth is pulled, and opens from there: its shade and its line. */
const pull = (points, wide, { deep, ink: dark }, side = 1) => { const beside = points.map(([x, y], i) => [x + wide * 0.75 * side, y + wide * 0.26 * (i / points.length)]); return `${ink(beside, wide * 2.2, deep, { root: 0.15, belly: 1 })}${ink(points, wide * 0.55, dark, { root: 1, tip: 0.1, belly: 0.2 })}`; };
/** A sewn seam: an even line. */
const seam = (points, wide) => ink(points, wide * 0.8, BLACK.ink, { root: 0.8, tip: 0.8 });
/** A thorn branch sewn in thread along x. */
const vine = (x0, x1, y, high, colour = THREAD) => {
  const long = high * 5.2;
  const count = max(1, round((x1 - x0) / long));
  const step = (x1 - x0) / count;
  let out = "";
  for (let k = 0; k < count; k++) {
    const [x, s] = [x0 + k * step, k % 2 ? -1 : 1];
    out += `<path d="M${f1(x)} ${y}C${f1(x + step * 0.3)} ${f1(y - s * high)} ${f1(x + step * 0.7)} ${f1(y - s * high)} ${f1(x + step)} ${y}" fill="none" stroke="${colour}" stroke-width="${f1(high * 0.26)}"/>
      <path d="M${f1(x + step * 0.20)} ${f1(y - s * high * 0.55)}L${f1(x + step * 0.12)} ${f1(y - s * high * 1.35)}L${f1(x + step * 0.34)} ${f1(y - s * high * 0.75)}ZM${f1(x + step * 0.60)} ${f1(y - s * high * 0.75)}L${f1(x + step * 0.72)} ${f1(y + s * high * 0.35)}L${f1(x + step * 0.74)} ${f1(y - s * high * 0.62)}Z" fill="${colour}"/>
      <path d="M${f1(x + step * 0.5)} ${f1(y - s * high * 0.7)}q${f1(high * 0.2)} ${f1(-s * high * 0.9)} ${f1(high * 1.1)} ${f1(-s * high * 0.8)}q${f1(-high * 0.2)} ${f1(s * high * 0.8)} ${f1(-high * 1.1)} ${f1(s * high * 0.8)}Z" fill="${colour}"/>`;
  }
  return out;
};
/** The figure woven into the crimson lining, close to the colour of the cloth: thorn branches that cross, and a lily in every field. */
const damask = (id, tile, colour) => {
  const lily = '<path d="M50 34C58 46 57 54 52 64L58 60C66 52 76 56 74 66C70 62 64 64 60 70L53 73L55 84L50 92L45 84L47 73L40 70C36 64 30 62 26 66C24 56 34 52 42 60L48 64C43 54 42 46 50 34Z"/>';
  const branch = '<path d="M50 0C92 26 104 42 100 60C96 78 92 94 50 120C8 94 4 78 0 60C-4 42 8 26 50 0Z" fill="none" stroke-width="4.5"/><path d="M80 18L92 14L87 26ZM98 50L108 44L101 60ZM20 18L8 14L13 26ZM2 50L-8 44L-1 60ZM80 102L92 106L87 94ZM20 102L8 106L13 94Z"/>';
  return `<pattern id="${id}" width="${tile}" height="${tile * 1.2}" patternUnits="userSpaceOnUse" viewBox="0 0 100 120"><g fill="${colour}" stroke="${colour}" stroke-width="0">${branch}${lily}<g transform="translate(50 -60)">${lily}</g><g transform="translate(-50 -60)">${lily}</g><g transform="translate(50 60)">${lily}</g><g transform="translate(-50 60)">${lily}</g></g></pattern>`;
};
const picture = (w, h, content) => png(sharp(svg(w, h, content)).removeAlpha());
const all = (w, h, fill, opacity = 1) => `<rect width="${w}" height="${h}" fill="${fill}" fill-opacity="${opacity}"/>`;
const both = (draw) => [1, -1].map(draw).join("");
{
  const run = (points) => `M${Array.from({ length: 41 }, (_, i) => curve(points, i / 40)).map(([t, y]) => `${f1(X(t))} ${f1(Y(y))}`).join("L")}`;
  // The lapels lie over the edge, so the cloth under them ends a little further back.
  const cutAt = EDGE.map(([t, y]) => [t + 0.05, y]);
  const opening = `${run(cutAt)}L${f1(X(0.10))} ${TORSO_H}H${f1(X(-0.10))}L${run([...cutAt].reverse().map(([t, y]) => [-t, y])).slice(1)}L${f1(X(-0.56))} -10H${f1(X(0.56))}Z`;
  const princess = (s) => onCoat([[1.52, 1.200], [1.26, 1.165], [1.02, 1.110], [0.86, 1.055], [0.80, 1.010], [0.86, 0.925]].map(([t, y]) => [s * t, y]));
  const sideSeam = (s) => onCoat([[1.86, 1.180], [1.80, 1.080], [1.74, 1.000], [1.80, 0.925]].map(([t, y]) => [s * t, y]));
  const backSeam = (s) => onCoat([[2.36, 1.200], [2.50, 1.110], [2.72, 1.010], [2.66, 0.925]].map(([t, y]) => [s * t, y]));
  paint.coat = await paintOver(await picture(TORSO_W, TORSO_H, `${all(TORSO_W, TORSO_H, BLACK.base)}
    ${both((s) => `${tone(sideSeam(s), backSeam(s), BLACK.deep)}
      ${pull(onCoat([[1.50, 1.150], [1.34, 1.138], [1.14, 1.142], [1.00, 1.152]].map(([t, y]) => [s * t, y])), 9, BLACK, s)}
      ${pull(onCoat([[0.98, 1.028], [1.10, 1.042], [1.30, 1.050]].map(([t, y]) => [s * t, y])), 7, BLACK, s)}${pull(onCoat([[0.62, 1.030], [0.70, 1.052], [0.74, 1.078]].map(([t, y]) => [s * t, y])), 6, BLACK, s)}
      ${seam(princess(s), 7, s)}${seam(sideSeam(s), 6, s)}${seam(backSeam(s), 7, s)}`)}
    ${seam([[TORSO_W - 5, 0], [TORSO_W - 5, 500], [TORSO_W - 5, TORSO_H]], 7)}${seam([[4, 0], [4, 500], [4, TORSO_H]], 7)}`), TORSO_W, TORSO_H, [`<path d="${opening}"/><path d="M${f1(X(-0.70))} -10H${f1(X(0.70))}V${f1(Y(1.252))}H${f1(X(-0.70))}Z"/>`, "dest-out"]);
  const c = TORSO_W / 2;
  const placket = X(0.060) - c;
  paint.shirt = await picture(TORSO_W, TORSO_H, `${all(TORSO_W, TORSO_H, WHITE.base)}
    ${both((s) => [0.115, 0.165, 0.215, 0.265].map((t, i) => `${tone([[X(s * t), 0], [X(s * t), TORSO_H]], [[X(s * (t + 0.018)), 0], [X(s * (t + 0.010)), TORSO_H]], WHITE.deep, 0.75)}${ink([[X(s * t), Y(1.15 - 0.01 * i)], [X(s * t), TORSO_H]], 4, WHITE.ink, { root: 0.2, tip: 0.8 })}`).join(""))}
    <rect x="${f1(c - placket)}" width="${f1(placket * 2)}" height="${TORSO_H}" fill="${WHITE.base}"/>${both((s) => `<path d="M${f1(c + s * placket)} 0V${TORSO_H}" stroke="${WHITE.ink}" stroke-width="3.6"/>`)}
    ${[1.090, 1.066, 1.042].map((y) => `<circle cx="${c + 2}" cy="${f1(Y(y) + 4)}" r="10" fill="${WHITE.deep}"/><circle cx="${c}" cy="${f1(Y(y))}" r="9.5" fill="${BLACK.deep}"/><circle cx="${c - 3}" cy="${f1(Y(y) - 3)}" r="2.8" fill="#fff"/>`).join("")}`);
}
{
  // The lapel: from the fold on the left to its free edge on the right. A line of thread runs inside the edge.
  const [W, H] = [512, 1024];
  const edge = (by) => [[W - by, 0], [W - by * 1.1, H * 0.2], [W - by * 1.6, H * 0.3], [W - by * 1.2, H * 0.45], [W - by, H * 0.7], [W - by * 0.7, H]];
  paint.lapel = await picture(W, H, `${all(W, H, "#3b3442")}${tone([[0, 0], [0, H * 0.5], [0, H]], [[W * 0.10, 0], [W * 0.22, H * 0.4], [W * 0.50, H]], BLACK.deep)}
    ${pull([[W * 0.97, H * 0.30], [W * 0.70, H * 0.262], [W * 0.36, H * 0.258], [W * 0.10, H * 0.27]], 9, BLACK, 0)}
    ${ink(edge(44), 7, THREAD, { root: 1, tip: 0.6 })}`);
}
{
  // Outside of the skirt: the two halves meet in the middle of the picture, the open front.
  const [W, H] = [2048, 1024];
  const half = (s) => {
    const at = (u, v) => [W / 2 + s * u * (W / 2), v * H];
    // Valleys stand where the folds of the cloth are deepest: cos(8 pi u + 0.5) = -1.
    return Array.from({ length: TURNS }, (_, k) => {
      const u = ((2 * k + 1) * PI - 0.5) / (2 * PI * TURNS);
      const w = 1 / TURNS;
      const top = 0.10 + 0.08 * (k % 2);
      return `${tone([at(u - w * 0.02, top), at(u - w * 0.10, 0.5), at(u - w * 0.22, 1.02)], [at(u + w * 0.02, top), at(u + w * 0.08, 0.5), at(u + w * 0.13, 1.02)], BLACK.deep)}${ink([at(u + w * 0.02, top - 0.04), at(u + w * 0.07, 0.5), at(u + w * 0.12, between(0.80, 0.92))], 9, BLACK.ink, { root: 0.9, belly: 0.5 })}${k % 2 ? ink([at(u + w * 0.62, 0.02), at(u + w * 0.66, 0.2), at(u + w * 0.66, 0.42)], 7, BLACK.ink, { root: 1 }) : ""}`;
    }).join("");
  };
  paint.panels = await picture(W, H, `${all(W, H, BLACK.base)}${half(1)}${half(-1)}<rect width="${W}" height="46" fill="${BLACK.deep}"/>
    <path d="M0 ${H - 40}H${W}" stroke="${THREAD}" stroke-width="7"/>${vine(0, W, H - 92, 21)}${both((s) => `<path d="M${W / 2 + s * 26} 90V${H - 40}" stroke="${THREAD}" stroke-width="5" stroke-opacity=".9"/>`)}`);
    paint.lining = await picture(2048, 1024, `<defs>${damask("damask", 104, "#a3162d")}</defs>${all(2048, 1024, RED.base)}${all(2048, 1024, "url(#damask)")}
    ${both((s) => Array.from({ length: TURNS }, (_, k) => { const x = (u) => 1024 + s * u * 1024; const u = (2 * k * PI + 2 * PI - 0.5) / (2 * PI * TURNS); return `${tone([[x(u), 200], [x(u - 0.02), 600], [x(u - 0.05), 1040]], [[x(u), 200], [x(u + 0.02), 600], [x(u + 0.04), 1040]], RED.deep)}${ink([[x(u + 0.004), 180], [x(u + 0.02), 600], [x(u + 0.04), 960]], 9, RED.ink, { root: 0.4, belly: 0.6 })}`; }).join(""))}<path d="M0 0H2048V400${Array.from({ length: 8 }, (_, i) => `L${f1(2048 - (i + 0.5) * 256)} ${i % 2 ? 560 : 470}L${2048 - (i + 1) * 256} 400`).join("")}Z" fill="${RED.deep}"/>`);
  const w = W / PLEATS;
  paint.under = await picture(W, 512, `${all(W, 512, WHITE.base)}
    ${Array.from({ length: PLEATS }, (_, k) => { const at = (f, v) => [(k + f) * w, v * 512]; return `<rect x="${f1(at(0.79, 0)[0])}" width="${f1(w * 0.21)}" height="512" fill="#a99bab"/>${tone([at(0, 0), at(0, 0.5), at(0, 1)], [at(0.46, 0), at(0.30, 0.5), at(0.12, 1)], WHITE.deep)}${ink([at(0.80, 0), at(0.80, 0.5), at(0.80, 1.05)], 7, WHITE.ink, { root: 1, tip: 0.5 })}`; }).join("")}
    <rect width="${W}" height="150" fill="${WHITE.deep}"/><path d="M0 150${Array.from({ length: PLEATS }, (_, k) => `L${f1((k + 0.4) * w)} ${k % 2 ? 196 : 176}L${f1((k + 0.8) * w)} 150`).join("")}Z" fill="${WHITE.deep}"/>
    <rect y="424" width="${W}" height="26" fill="${RED.base}"/><path d="M0 452H${W}" stroke="${RED.ink}" stroke-width="4"/>`);
}
{
  // Lace: two folds of a gathered strip, each with two scallops. The holes are holes.
  const [W, H] = [1024, 512];
  const n = 4;
  const s = W / n;
  const hole = (cx, cy, rx, ry) => `M${f1(cx - rx)} ${f1(cy)}a${rx} ${ry} 0 1 0 ${rx * 2} 0a${rx} ${ry} 0 1 0 ${-rx * 2} 0Z`;
  const holes = Array.from({ length: n }, (_, k) => { const x = (k + 0.5) * s; return hole(x, 440, 22, 28); }).join("");
  const shape = `M0 0H${W}V400${Array.from({ length: n }, (_, k) => { const x = W - k * s; return `Q${f1(x - s * 0.04)} 470 ${f1(x - s * 0.26)} 470Q${f1(x - s * 0.5)} 552 ${f1(x - s * 0.74)} 470Q${f1(x - s * 0.96)} 470 ${f1(x - s)} 400`; }).join("")}Z${holes}`;
  const fold = (x) => `${tone([[x - 14, 20], [x - 60, 260], [x - 110, 520]], [[x + 10, 20], [x + 50, 260], [x + 90, 520]], WHITE.deep)}${ink([[x + 10, 0], [x + 52, 260], [x + 88, 440]], 9, "#94879a", { root: 1, tip: 0.3 })}${ink([[x - 160, 0], [x - 168, 90], [x - 180, 180]], 7, "#94879a", { root: 1 })}`;
  paint.lace = await png(sharp(svg(W, H, `<clipPath id="l"><path clip-rule="evenodd" d="${shape}"/></clipPath><g clip-path="url(#l)">${all(W, H, WHITE.base)}${[256, 768].map(fold).join("")}<path d="M0 340H${W}" stroke="${RED.base}" stroke-width="13"/></g><path d="${shape}" fill="none" stroke="#94879a" stroke-width="6"/>`)));
  // Smooth white cloth: her low collar, and the dark inside of a sleeve.
  paint.linen = await picture(512, 256, `${all(512, 256, WHITE.base)}<path d="M0 0H512V60L380 110L256 84L120 110L0 60Z" fill="${WHITE.deep}"/><path d="M0 206H512" stroke="${WHITE.ink}" stroke-width="5"/><rect y="236" width="512" height="20" fill="#33121d"/>`);
}
{
  const [W, H] = [2048, 512];
  const knot = (KNOT / (2 * PI) + 0.5) * W;
  const band = (k) => {
    const [y0, h] = [(k / WRAPS) * H, H / WRAPS];
    const y = (f) => y0 + f * h;
    const folds = [[1, 60, 430, 0.34, 0.62], [-1, 50, 520, 0.44, 0.68], [k % 2 ? 1 : -1, 760, 1120, 0.40, 0.58]].map(([s, a, b, f0, f1_]) => { const points = [[knot + s * a, y(f0)], [knot + s * lerp(a, b, 0.5), y(lerp(f0, f1_, 0.35) + 0.05)], [knot + s * (b + between(-70, 70)), y(f1_)]]; return [0, W, -W].map((d) => pull(points.map(([x, py]) => [x + d, py]), 9, RED, 0)).join(""); }).join("");
    return `<rect y="${f1(y0)}" width="${W}" height="${f1(h)}" fill="${RED.base}"/><path d="M0 ${f1(y0)}H${W}V${f1(y(0.2))}${Array.from({ length: 8 }, (_, i) => `Q${f1(W - (i + 0.5) * (W / 8))} ${f1(y(i % 2 ? 0.40 : 0.10))} ${f1(W - (i + 1) * (W / 8))} ${f1(y(0.2))}`).join("")}Z" fill="${RED.deep}"/>${folds}`;
  };
  paint.sash = await picture(W, H, Array.from({ length: WRAPS }, (_, k) => band(k)).join(""));
  const strip = (x) => {
    const at = (u, v) => [x + u * 512, v * 1024];
    return [0, 1, 2, 3].map((k) => `${tone([at(k / 3 - 0.015, 0), at(k / 3 - 0.05, 0.5), at(k / 3 - 0.085, 1)], [at(k / 3 + 0.015, 0), at(k / 3 + 0.03, 0.5), at(k / 3 + 0.05, 1)], RED.deep)}${ink([at(k / 3 + 0.01, 0), at(k / 3 + 0.03, 0.45), at(k / 3 + 0.045, 0.93)], 11, RED.ink, { root: 1, tip: 0.3 })}`).join("");
  };
  paint.tails = await picture(1024, 1024, `${all(1024, 1024, RED.base)}${strip(0)}<rect x="512" width="512" height="1024" fill="${RED.base}"/>${strip(512)}<path d="M0 0H1024V60L900 110L760 70L620 120L480 66L330 116L170 70L0 104Z" fill="${RED.deep}"/><path d="M0 946H1024" stroke="${THREAD}" stroke-width="12"/>`);
  // A petal: its heart in shade, its lip in light, with a hard edge between them.
  paint.petal = await picture(256, 256, `${all(256, 256, "#d42a45")}<path d="M0 0H256V104Q190 136 140 104Q84 78 0 120Z" fill="#96142d"/><path d="M0 0H256V56H0Z" fill="#5c0c1e"/><path d="M0 0H11V240H245V0H256V256H0Z" fill="${RED.ink}"/>`);
}
{
  // Sleeves: the middle of the picture is the top of the arm, the outer side when it hangs.
  const V = (out) => ((out - SLEEVE.from) / (SLEEVE.to - SLEEVE.from)) * 1024;
  const wrap = (draw) => [0, 1024, -1024].map(draw).join("");
  // They all come from the inside of the elbow; two more from under her arm.
  const folds = [[0.02, 0.322, 0.26, 0.300, 0.42, 0.264], [0.02, 0.334, 0.24, 0.352, 0.38, 0.390], [-0.02, 0.318, -0.24, 0.288, -0.36, 0.246], [-0.02, 0.336, -0.22, 0.360, -0.40, 0.394], [0.05, 0.190, 0.12, 0.222, 0.13, 0.262]];
  paint.sleeves = await picture(1024, 1024, `${all(1024, 1024, BLACK.base)}${wrap((d) => `${tone([[d - 190, 0], [d - 150, 512], [d - 170, 1024]], [[d + 190, 0], [d + 160, 512], [d + 190, 1024]], BLACK.deep)}${folds.map(([u0, o0, u1, o1, u2, o2], i) => pull([[u0, o0], [u1, o1], [u2, o2]].map(([u, o]) => [d + (u + 0.06) * 1024, V(o)]), 13, BLACK, i % 2 ? 1 : -1)).join("")}`)}
    ${seam([[532, V(0.16)], [532, V(0.32)], [532, 1024]], 9)}`);
  // What has a trimmed edge, which is below: her cuffs and the tops of her boots; and her shoulders, each with a drop of blood on its point.
  const edged = (more) => `${all(1024, 256, "#3b3442")}<path d="M0 0H1024V60L860 104L760 66L640 96L512 60L380 96L264 66L160 104L0 60Z" fill="${BLACK.deep}"/><path d="M0 206H1024" stroke="${THREAD}" stroke-width="11"/>${more}`;
  paint.trim = await picture(1024, 256, edged(""));
  paint.shoulders = await picture(1024, 256, edged(`<path d="M512 96C528 118 566 130 566 150A54 26 0 0 1 458 150C458 130 496 118 512 96Z" fill="${RED.base}" stroke="${THREAD}" stroke-width="9"/>`));
  paint.collar = await picture(1024, 256, `${all(1024, 256, BLACK.base)}${[0.22, 0.5, 0.78].map((u) => tone([[(u - 0.045) * 1024, 256], [(u - 0.015) * 1024, 120], [u * 1024, 20]], [[(u + 0.045) * 1024, 256], [(u + 0.02) * 1024, 120], [u * 1024, 20]], BLACK.deep)).join("")}<path d="M24 256V26H1000V256" fill="none" stroke="${THREAD}" stroke-width="7"/>`);
  paint.collarLining = await picture(1024, 256, `${all(1024, 256, RED.base)}<path d="M0 0H1024V96L900 140L760 100L640 150L512 104L384 150L264 100L124 140L0 96Z" fill="${RED.deep}"/>`);
}
{
  // Boots: the middle of the picture is the front of the leg.
  const V = (row) => (row / (BOOT.length - 1)) * 1024;
  const eyelets = Array.from({ length: 6 }, (_, k) => V(2.60 + k * 0.84));
  const lace = (y, y1, s) => { const points = [[512 - s * 36, y], [512, (y + y1) / 2], [512 + s * 36, y1]]; return `${ink(points, 18, RED.ink, { tip: 1 })}${ink(points, 11, "#c9203a", { tip: 1 })}`; };
  paint.boots = await picture(1024, 1024, `${all(1024, 1024, BLACK.base)}
    ${[0, 1024].map((x) => tone([[x - 170, 0], [x - 120, V(5)], [x - 210, V(8)], [x - 260, 1024]], [[x + 170, 0], [x + 120, V(5)], [x + 210, V(8)], [x + 260, 1024]], BLACK.deep)).join("")}
    ${both((s) => { const x = (by) => 512 + s * by; return `${pull([[x(300), V(5.4)], [x(200), V(5.75)], [x(92), V(5.5)]], 11, BLACK, 0)}${pull([[x(330), V(6.3)], [x(220), V(6.55)], [x(110), V(6.2)]], 11, BLACK, 0)}
      ${seam([[x(62), 0], [x(58), V(4)], [x(62), V(7.6)], [x(20), V(8.2)]], 9)}${seam([[x(440), V(6.2)], [x(300), V(7.6)], [x(240), V(9.4)], [x(300), V(11)]], 9)}`; })}
    <rect x="462" width="100" height="${V(7.6)}" fill="${BLACK.deep}"/>
    ${eyelets.slice(0, -1).map((y, k) => `${lace(y, eyelets[k + 1], 1)}${lace(y, eyelets[k + 1], -1)}`).join("")}
    ${seam([[250, V(12.9)], [380, V(11.6)], [512, V(11.05)], [644, V(11.6)], [774, V(12.9)]], 11)}<ellipse cx="470" cy="${V(12.2)}" rx="26" ry="11" fill="#857b90"/>`);
  paint.soles = await picture(64, 256, `${all(64, 256, BLACK.deep)}<rect width="64" height="64" fill="${RED.base}"/>`);
}
{
  const box = ([u0, v0, u1, v1], content) => `<svg x="${u0 * 1024}" y="${v0 * 512}" width="${(u1 - u0) * 1024}" height="${(v1 - v0) * 512}" viewBox="0 0 100 100" preserveAspectRatio="none">${content}</svg>`;
  // Blood in glass: one tone, its shade on the side away from the light, one white oval. The middle of the picture looks to the front.
  const wet = (y0) => `<path d="M0 ${y0}H100V100H0Z" fill="#c9203a"/><path d="M58 ${y0}H100V100H50Q66 ${lerp(y0, 100, 0.86)} 66 ${lerp(y0, 100, 0.5)}Q66 ${lerp(y0, 100, 0.2)} 58 ${y0}ZM0 ${y0}H22V100H0Z" fill="${RED.deep}"/>`;
  paint.small = await picture(1024, 512, `${box(SMALL.gloss, `${wet(0)}<ellipse cx="42" cy="48" rx="4" ry="9" fill="#fff"/>`)}
    ${box(SMALL.vial, `${all(100, 100, "#e9e4ec")}<path d="M60 0H100V100H60ZM0 0H22V100H0Z" fill="#b3a9bb"/>${wet(46)}<path d="M0 46H100" stroke="${RED.ink}" stroke-width="1.6"/><ellipse cx="41" cy="58" rx="3.4" ry="9" fill="#fff"/>`)}`);
  paint.red = await picture(8, 8, all(8, 8, RED.base));
  paint.silver = await picture(8, 8, all(8, 8, "#c4c2d0"));
}

// ---------------------------------------------------------------- materials
const textures = Object.keys(paint);
const material = materials((name) => ({ index: textures.indexOf(name) }));
const SKIN = { shade: "#ebc6c6", outlineColour: "#3c1a20", shift: 0.15, twoSided: false };
const CLOTH = { made: "cloth", outline: 0.0009, outlineColour: "#0d0910", shift: 0.05, toony: 0.92, shade: "#8b8096" };
const CRIMSON_CLOTH = { ...CLOTH, shade: "#92566c", outlineColour: "#24040c" };
const PALE = { ...CLOTH, shade: "#c3b3c4", outlineColour: "#3a2a33", outline: 0.0007 };
const HAIR_LOOK = { made: "hair", shade: "#8b7a84", outline: 0.0009, outlineColour: "#120a0e", shift: 0.04, toony: 0.9, twoSided: false };
const shared = {
  faceParts: material("FaceParts", "faceParts", { twoSided: false, shade: "#f0dfe2" }),
  iris: material("Iris", "eyes", { alpha: "BLEND", twoSided: false, shade: "#ffffff", queue: -2 }),
  shine: material("EyeHighlight", "eyes", { alpha: "BLEND", shade: "#ffffff", queue: -1 }),
  whites: material("EyeWhites", "lines", { twoSided: false, shade: "#e6d3dc", made: "eye" }),
  lids: material("LashAndBrow", "lines", { alpha: "BLEND", shade: "#ffffff" }),
  face: material("Face", "face", { ...SKIN, shade: "#f1d2d0", outline: 0.0011, outlineMap: "faceOutline", moods: "moods" }),
  body: material("Body", "body", { ...SKIN, alpha: "OPAQUE", outline: 0.0009 }),
  shirt: material("Shirt", "shirt", { ...PALE, alpha: "OPAQUE", outline: 0 }),
  linen: material("Linen", "linen", { ...PALE, alpha: "OPAQUE" }),
  lace: material("Lace", "lace", { ...PALE, shade: "#d3c5d3", outline: 0 }),
  coat: material("Coat", "coat", { ...CLOTH, outline: 0 }),
  lapel: material("Lapels", "lapel", { ...CLOTH, alpha: "OPAQUE" }),
  trim: material("Trim", "trim", { ...CLOTH, alpha: "OPAQUE", twoSided: false }),
  shoulders: material("Shoulders", "shoulders", { ...CLOTH, alpha: "OPAQUE", twoSided: false }),
  collar: material("Collar", "collar", { ...CLOTH, alpha: "OPAQUE", twoSided: false }),
  collarLining: material("CollarLining", "collarLining", { ...CRIMSON_CLOTH, alpha: "OPAQUE" }),
  panels: material("CoatSkirt", "panels", { ...CLOTH, alpha: "OPAQUE", twoSided: false }),
  lining: material("CoatLining", "lining", { ...CRIMSON_CLOTH, alpha: "OPAQUE", twoSided: false }),
  under: material("PleatedSkirt", "under", { ...PALE, alpha: "OPAQUE" }),
  sash: material("Sash", "sash", { ...CRIMSON_CLOTH, alpha: "OPAQUE" }),
  tails: material("SashEnds", "tails", { ...CRIMSON_CLOTH, alpha: "OPAQUE" }),
  petal: material("Rose", "petal", { ...CRIMSON_CLOTH, alpha: "OPAQUE" }),
  sleeves: material("Sleeves", "sleeves", { ...CLOTH, alpha: "OPAQUE", twoSided: false }),
  boots: material("Boots", "boots", { ...CLOTH, alpha: "OPAQUE", twoSided: false }),
  soles: material("Soles", "soles", { ...CLOTH, alpha: "OPAQUE" }),
  pipes: material("Piping", "red", { ...CRIMSON_CLOTH, alpha: "OPAQUE", outline: 0 }),
  silver: material("Silver", "silver", { made: "metal", alpha: "OPAQUE", shade: "#77708c", shift: 0, toony: 0.9, outline: 0.0005, outlineColour: "#17121c" }),
  small: material("GlassAndDrops", "small", { made: "cloth", alpha: "OPAQUE", shade: "#c9a3b0", shift: 0.2, toony: 0.85, outline: 0.0006, outlineColour: "#2c040c" }),
  hairFront: material("HairFront", "hairFront", { ...HAIR_LOOK, light: "hairFrontLight", alpha: "OPAQUE" }),
  hairBack: material("HairBack", "hairBack", { ...HAIR_LOOK, light: "hairBackLight", alpha: "OPAQUE" }),
  drips: material("HairDrips", "drip", { ...CRIMSON_CLOTH, alpha: "OPAQUE" }),
};

// ---------------------------------------------------------------- all together
// Skin that clothes always cover is left out, with a margin at the edges, so that it can never show through.
const torsoOwn = new Set(torso.pos.map((p) => p.join()));
const hidden = (v) => {
  const [x, y] = body.pos[v];
  if (y > 1.1 && abs(x) > 0.061 && !torsoOwn.has(body.pos[v].join())) return abs(x) < 0.492;
  if (y < BOOT_TOP - 0.03) return true;
  return torsoOwn.has(body.pos[v].join()) && y > 0.96 && y < 1.245;
};
const visibleBody = subset(body, (tri) => !tri.every(hidden));
const wear = (parts, name) => [parts].flat().map((p) => ({ ...p, material: name }));
const isHead = (p) => p.skin[0][0][0] === HEAD;
const meshes = [
  { name: "Face", parts: [
    ...wear(crop(face.parts, FACE_PARTS), "faceParts"), ...wear(crop(face.skin, SKIN_CROP), "face"), ...wear(face.white, "whites"), ...wear(face.iris, "iris"), ...wear(face.shine, "shine"),
    ...wear(Object.entries(face).filter(([key]) => key.startsWith("lid")).map(([, p]) => p), "lids"),
  ] },
  { name: "Body", parts: [
    ...wear(crop(visibleBody, BODY_CROP), "body"), ...wear(shirtFront, "shirt"), ...wear([band, ...stops], "linen"), ...wear([...jabot, ...laceCuffs, hemLace], "lace"), ...wear(coat.part, "coat"), ...wear(collar.outer, "collar"), ...wear(collar.inner, "collarLining"),
    ...wear(lapels, "lapel"), ...wear(underLapels.map((p) => ({ ...p, uv: p.uv.map(([u, v]) => [0.54 + 0.06 * u, 0.64 + 0.32 * v]) })), "lining"), ...wear(panels.map((p) => p.outer), "panels"), ...wear(panels.map((p) => p.inner), "lining"), ...wear(under, "under"), ...wear(sash, "sash"), ...wear(tails, "tails"), ...wear(petals, "petal"),
    ...wear(sleeves, "sleeves"), ...wear(caps, "shoulders"), ...wear([...cuffs.map((c) => ({ ...c, uv: c.uv.map(([u, v]) => [u, 1 - v]) })), ...boots.map((b) => b.cuff)], "trim"), ...wear([...underCaps, ...cuffLinings, ...boots.map((b) => b.lining)], "collarLining"),
    ...wear(boots.map((b) => b.outer), "boots"), ...wear(boots.flatMap((b) => b.straps), "boots"), ...wear(boots.flatMap((b) => b.soles), "soles"), ...wear(pipes, "pipes"), ...wear(silver.filter((p) => !isHead(p)), "silver"), ...wear(small.filter((p) => !isHead(p)), "small"),
  ] },
  { name: "Hair", parts: [
    ...wear(hair.back, "hairBack"), ...wear(hair.front, "hairFront"),
    ...wear(drips, "drips"), ...wear(silver.filter(isHead), "silver"), ...wear(small.filter(isHead), "small"),
  ] },
];
const shaped = figure({ hips: 1.14, thighs: 1.15, calves: 0.98, ankles: 0.90, waist: 0.93, bust: 0.016 });
for (const m of meshes) if (m.name === "Body") m.parts = shaped(m.parts);
writeVrm(output, {
  name: "Carmim", version: "1.0", generator: "pi-avatar build-carmim", from: B, bones, springs, meshes, shared, paint, targetNames, follows,
  // Her magic is of blood, not of ice; and her hanging arms open this far, in radians, so that her hands stay out of the skirt.
  extras: { magic: "blood", arms_open: 0.1 },
});
