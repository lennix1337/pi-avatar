// Builds models/carmim.vrm: Carmim, a blood mage. The skeleton, head and hands come from two official VRoid Studio samples;
// her hair, clothes, boots, ornaments and every line of her face are made here.
//
//   npm i --prefix <temp dir> sharp
//   SHARP_FROM=<temp dir> node scripts/build-carmim.mjs <AvatarSample_A.vrm> <AvatarSample_B.vrm> <out.vrm>
import { followers, layers } from "./locks.mjs";
import { add, along, carry, clamp, cross, curve, dice, dome, dot, inside, late, lateOf, lerp, looseEnd, mix, mixSkins, mul, rgb, sheet, skinFrom, smooth, standing, strand, sub, svg, swing, unit } from "./pano.mjs";
import { topHair } from "./topo.mjs";
import { CHAINS, HANGING, HIPS, WAIST_Y, armSkin, elbowFolds, chainDrops, direction, legSkin, measure, measuring, ringAt, skirtSkin, spineOut, spineZ } from "./medidas.mjs";
import { crop, cut, encode, inpaint, linearGradient, loadSource, luma, materials, paintOver, partOf, pieces, png, radialGradient, ramp, recolour, sharp, subset, writeVrm } from "./vroid.mjs";
import { measured } from "./braco.mjs";
import { cleavage, crown, figure, kneeShade } from "./figura.mjs";
import { LOWERED } from "./juntas.mjs";
import { fringe, fringePaint } from "./franja.mjs";
import { paintFace, faceAndEars, shapeFace } from "./rosto.mjs";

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
const HEM = 0.86;
const backX = [[0.62, 0.182], [HEM, 0.178], [0.93, 0.176], [1.06, 0.168], [1.18, 0.152], [1.27, 0.130], [1.36, 0.108]];
const backZ = [[0.62, -0.250], [HEM, -0.158], [0.97, -0.106], [1.1, -0.094], [1.2, -0.104], [1.28, -0.128], [1.36, -0.150]];
const backCurve = [[HEM, 0.030], [1.0, 0.028], [1.2, 0.034], [1.27, 0.050], [1.36, 0.095]];
const FALL = [1.36, 1.31, 1.25, 1.18, 1.10, 1.01, 0.92, 0.84, 0.76, 0.72, 0.62];
const backAt = (s, t) => {
  const theta = PI - s * 1.72;
  const [xHead, , zHead] = onHead(theta, 0);
  // It leaves her head as it lies on it, and spreads over her back little by little.
  const fall = FALL.map((y) => { const k = smooth(1.40, 1.16, y); return [lerp(xHead, along(backX, y) * (s - 0.10 * s ** 3) / 0.9, k), y, lerp(zHead, along(backZ, y) + along(backCurve, y) * abs(s) ** 2.2, k)]; });
  return curve([CROWN, 1.35, 1.10, 0.8, 0.45, 0.1].map((rise) => onHead(theta, rise)).concat(fall), t);
};
/** The way out of her hair at a point: from her head above, from the middle of her neck and back below. */
const awayAt = ([x, y, z]) => unit([x / HAIR.side, max(0, (y - SKULL[1]) / HAIR.up), (z - lerp(-0.045, SKULL[2], smooth(1.25, 1.40, y))) / HAIR.front]);

/** Where a line of points comes down to a height, from 0 to 1. */
const reach = (points, y) => { let v = 0; while (v < 1 && curve(points, v)[1] > y) v += 0.004; return min(v, 1); };
/** A chain of bones down a lock, softer towards its tip. Gives the weights of a point by its height. */
function hang(name, points, heights, { stiffness, radius, soft = 0.45, gravity = 0.1, group = "Hair", trails = group === "HairBack" }) {
  const names = heights.map((y, k) => bone(`Hair_${name}_${k}`, k ? `Hair_${name}_${k - 1}` : HEAD, curve(points, reach(points, y))));
  const last = names.length - 1;
  if (trails) for (const name of names.slice(0, -1)) bone(lateOf(name), name, bones.get(name).at);
  if (group === "HairBack") for (const name of names.slice(0, -1)) followers(bone, name, bones.get(name).at);
  springs.push({ name: group, colliderGroups: ["upper"], joints: names.map((node, k) => (k === last ? { node } : { node, hitRadius: radius, stiffness: stiffness * lerp(1, soft, k / max(1, last - 1)), gravityPower: gravity, gravityDir: [0, -1, 0], dragForce: lerp(0.40, 0.28, k / last) })) });
  return (y) => strand(names, heights, y, HEAD);
}

// The light on her hair goes around her head at this height, and is painted this far down every picture of a lock.
const RING_Y = 1.466;
const RING_V = 0.24;
const RING_LOW = 0.40; // the same for the short locks of the front
const hairBox = (k) => [k / 8 + 0.004, 0, (k + 1) / 8 - 0.004, 1];
const UNDER = hairBox(6); // the dark inside of a lock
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
/**
 * A great lock that lies on a surface as one smooth piece of it. `surface(s, t)`: across and down, from 0 to 1. `s`: its middle, `half` its half width,
 * `y` where it ends, `sway` how far it swings from side to side on its way down and `turn` where in its swing it is, `curl` how far its tip bends away.
 * `lean`: how far its root lies to one side. `flick`: how far its tip stands off, so that it is a curve from the side too. `lift(u, v)`: how high its back lies. It is widest until `tail`, and tapers from there to one point.
 */
function mane(surface, { s, half, y, sway, turn = 0, curl = 0, free = [0.30, 0.60], tail = 0.60, point = 1.35, lean = 0, flick = 0, limit = 9, lift, root = 1, rows: few = 46, columns = 14, box, inner = UNDER, ring = RING_V, skin, own = 0.45 }) {
  const rows = Math.round(few * 2.2); // a border of straight steps longer than a few millimetres is seen as one when it bends
  const end = (() => { let t = 0.3; while (t < 1 && surface(s, t)[1] > y) t += 0.004; return min(1, t); })();
  const middle = (v) => s + lean * smooth(0.52, 0.24, v) + sway * (sin(v * 6.6 + turn) - 0.4 * sin(turn)) * smooth(...free, v) + curl * smooth(0.72, 1, v) ** 1.6;
  const wideAt = (v) => half * lerp(root, 1, smooth(0, 0.30, v)) * (v > tail ? max(0, 1 - ((v - tail) / (1 - tail)) ** point) : 1);
  const light = (() => { let v = 0; while (v < 1 && surface(s, end * v)[1] > RING_Y) v += 0.004; return v; })();
  const paintAt = (v) => (v < light ? (v / light) * ring : lerp(ring, 1, (v - light) / (1 - light)));
  const at = (u, v, down) => {
    const p = surface(clamp(middle(v) + (2 * u - 1) * wideAt(v), -limit, limit), end * v);
    // It gets thinner with its width, so that its tip is a point from the side too.
    return add(p, mul(awayAt(p), lift(lerp(0.5, u, wideAt(v) / half), v) * lerp(0.6, 1, wideAt(v) / half) + flick * smooth(0.70, 1, v) ** 1.5 - down * smooth(0, 0.7, wideAt(v) / half)));
  };
  const make = (cols, area, down) => sheet(cols, rows, (u, v) => { const pos = at(u, v, down); return { pos, uv: [lerp(area[0], area[2], u), lerp(area[1], area[3], clamp(paintAt(v), 0.004, 0.996))], skin: skin(pos[1]) }; }, (p) => mul(awayAt(p), down ? -1 : 1));
  const outer = make(columns, box, 0);
  // Light rolls over the whole of her head, and not over each facet.
  outer.nor = outer.nor.map((n, i) => unit(add(mul(n, own), mul(awayAt(outer.pos[i]), 1 - own))));
  const back = make(4, inner, 0.0032);
  const row = 5;
  // Its border looks outwards, so that the drawn line goes around the whole of it; the rest faces us when we see it, and takes the light from the front.
  back.nor = back.nor.map((n, i) => {
    const c = i % row;
    const edge = c === 0 ? sub(back.pos[i], back.pos[i + 1]) : c === row - 1 ? sub(back.pos[i], back.pos[i - 1]) : null;
    return edge && hypot(...edge) > 1e-6 ? unit(add(mul(n, 0.4), unit(edge))) : unit(add(mul(n, 0.35), [0, 0, 1]));
  });
  return { parts: [outer, back], tip: at(0.5, 1, 0) };
}
const wearMane = (list, name, surface, options) => { const { parts, tip } = mane(surface, options); list.push(...parts); hair.tips[name] = { at: tip, skin: options.skin }; };
const still = () => [[HEAD, 1]];
const steps = (n, make) => Array.from({ length: n + 1 }, (_, i) => make(i / n, i));
/** Her fringe, for `fringe` and `fringePaint`. */
const CURTAIN = {
  slits: [[-0.72, 0, 0], [-0.59, 0.016, 0.0022], [-0.46, 0.054, 0.0072], [-0.33, 0.017, 0.0020], [-0.20, 0.044, 0.0046], [-0.05, 0.016, 0.0022], [0.10, 0.036, 0.0032], [0.30, 0.012, 0.0012], [0.58, 0.020, 0.0022], [0.94, 0, 0]],
  ends: [[-0.05, 1], [0.03, 1], [0.10, 1], [0.15, 1], [0.04, 1], [0.05, 1], [-0.02, 1], [0.06, 1], [0.05, 1]], round: 0.21, sweep: (theta) => 0.40 * (1 - 0.75 * smooth(0.25, 0.94, theta)),
  hem: (theta) => -0.03 - 0.05 * theta ** 2 - 0.34 * smooth(0.52, 0.94, theta) ** 1.4, low: -0.52, lift: 0.009, root: 0.55,
};
{
  // Under all of it, close to her head, what the locks leave open.
  hair.back.push(sheet(32, 7, (u, v) => {
    const theta = (u - 0.5) * 2 * PI;
    const low = lerp(0.50 + 0.05 * cos(theta * 7), -0.35, smooth(1.10, 1.45, abs(theta)));
    return { pos: onHead(theta, lerp(1.57, low, v), -0.005), uv: [0.06, 0.03], skin: still() };
  }, (p) => sub(p, SKULL)));
  hair.back.at(-1).still = true;

  // Where all of it begins, a round cap closes her crown and goes under the rest at its border.
  hair.back.push(sheet(28, 5, (u, v) => ({ pos: onHead((u - 0.5) * 2 * PI, lerp(CROWN, 1.22, v), lerp(0.0112, 0.0074, v ** 2.2)), uv: [0.06, 0.03], skin: still() }), (p) => sub(p, SKULL)));

  // Her back is one mass. Nine broad locks close it from side to side; they swing together, as one wave that travels across her, and are cut short of their
  // ends. What ends is thirty small ones that leave it low down: a few long points would be arms and not hair.
  const ACROSS = 9, JOINTS = [1.36, 1.28, 1.20, 1.12, 1.04, 0.96, 0.885];
  const chains = Array.from({ length: ACROSS }, (_, i) => {
    const s = lerp(-0.92, 0.92, i / (ACROSS - 1));
    // Its bones go straight down, so that its waves stay in it when they hang.
    return hang(`Back${i}`, steps(16, (t) => backAt(s, t)).filter((p) => p[1] > JOINTS.at(-1) - 0.05), JOINTS, { stiffness: 1.7 + 0.2 * sin(i * 2.4), radius: 0.026, soft: 0.7, group: "HairBack" });
  });
  /** The weights of what hangs at `s`, `much` of them on the bones that come later. */
  const held = (s, much = 0) => (y) => {
    const x = clamp((s + 0.92) / 1.84) * (ACROSS - 1), k = min(Math.floor(x), ACROSS - 2), f = x - k;
    const skin = mixSkins([[chains[k](y), 1 - f + 1e-6], [chains[k + 1](y), f + 1e-6]]);
    return much ? late(skin, much * smooth(1.30, 1.10, y), bones) : skin;
  };
  const wave = (s) => ({ sway: 0.105, turn: 0.5 + 1.1 * s, free: [0.26, 0.62] });
  const apart = (v) => smooth(0.10, 0.26, v), round = (u) => Math.sqrt(sin(PI * u));
  for (let i = 0; i < ACROSS; i++) {
    const s = lerp(-0.92, 0.92, i / (ACROSS - 1)), over = i % 2;
    const lift = (u, v) => lerp(0.0105 + 0.0004 * over, (over ? 0.0050 : 0.0010) * smooth(0.95, 0.60, v) + 0.0045 * round(u) * smooth(1.0, 0.7, v) - 0.004 * smooth(0.55, 0.85, v), apart(v)) - 0.007 * (1 - smooth(0, 0.045, v));
    wearMane(hair.back, `back${i}`, backAt, { ...wave(s), s, half: 0.185, y: 0.925 + 0.030 * sin(i * 2.1) + 0.030 * abs(s), curl: 0.05 * sin(i * 1.7), lift, flick: 0.006, tail: 0.80, point: 1.9, limit: 1.10, box: hairBox([1, 0, 3, 2, 4, 1, 0, 4, 2][i]), skin: held(s) });
  }
  const lower = (across, t) => backAt(across, lerp(0.34, 1, t)); // They begin under the broad ones, below her crown.
  // They go in bundles: of each, one is long and broad, two lean on it and end higher, and one is a thread. All of a bundle turn the same way, and no two
  // bundles are as wide or as long as each other.
  const BUNDLES = [[-0.93, 0.945, 0.20, -1], [-0.67, 0.880, 0.25, 1], [-0.40, 0.925, 0.22, -1], [-0.13, 0.850, 0.27, 1], [0.16, 0.905, 0.22, 1], [0.42, 0.865, 0.26, -1], [0.68, 0.930, 0.21, 1], [0.92, 0.895, 0.22, -1]];
  BUNDLES.forEach(([s, y, wide, way], b) => [[0, 0, 0.52, 0.09], [-0.32, 0.040, 0.36, 0.11], [0.34, 0.070, 0.32, 0.08], [0.56, 0.020, 0.10, 0.15]].forEach(([aside, higher, half, curl], n) => {
    const lift = (u, v) => lerp(-0.004, 0.0110 - 0.0022 * n + 0.0045 * round(u), smooth(0.10, 0.45, v));
    const mine = s + way * aside * wide;
    // They come together towards the tip of the first.
    wearMane(hair.back, `end${b}_${n}`, lower, { ...wave(s), s: mine, half: half * wide, y: y + higher + 0.012 * sin(b * 2.3 + n), curl: way * curl - 0.35 * way * aside * wide, lift, root: 0.05, flick: 0.003 + 0.002 * n, tail: 0.46, point: 1.35, limit: 1.18, rows: 26, columns: 6, box: hairBox((b + n) % 5), skin: held(mine, 0.35 + 0.15 * n) });
  }));
  // At her sides a few threads leave the shape in one long curve, the last of all to arrive.
  for (let i = 0; i < 6; i++) {
    const m = i % 2 ? 1 : -1, s = m * (0.70 + 0.12 * (i >> 1));
    wearMane(hair.back, `stray${i}`, lower, { ...wave(s), s, half: 0.040, y: 0.90 + 0.055 * (i >> 1), sway: 0.05, curl: m * (0.10 + 0.04 * (i >> 1)), free: [0.40, 0.75], tail: 0.36, point: 0.8, lift: (u, v) => 0.0105 * smooth(0.05, 0.42, v), root: 0.02, flick: 0.018, limit: 1.25, rows: 30, columns: 4, box: hairBox(7), skin: held(s, 0.8) });
  }

  layers({ back: hair.back, guides: chains, surface: backAt, away: awayAt, paint: hairBox, fine: hairBox(7), hems: [0.92, 0.86, 0.90, 0.83, 0.87, 0.84, 0.91, 0.85, 0.94], count: 11 });

  // The fringe: a curtain with an even hem, cut by thin slits.
  hair.curtain = fringe({ ...CURTAIN, at: onHead, skin: still });

  // Before each ear one broad lock that ends at her jaw, and one behind it that covers her ear.
  const JAW = 1.262;
  for (const [name, side] of [["L", 1], ["R", -1]]) {
    const n = side > 0 ? 0 : 1; // the two sides are not mirror images
    /** The side of her hair as one surface: around her head, and down from her crown. */
    const sideAt = (theta, t) => {
      const [x, , z] = onHead(theta, 0, 0.004);
      const p = curve([1.48, 1.15, 0.80, 0.45, 0.12].map((rise) => onHead(theta, rise)).concat([1.360, 1.315, 1.270, 1.225, 1.180].map((y) => [x * (1 - 0.06 * smooth(1.40, 1.27, y)), y, z])), t);
      return [side * p[0], p[1], p[2]];
    };
    const chain = (part, theta, end, options) => hang(`${part}${name}`, steps(12, (t) => sideAt(theta, t)), [1.388, 1.345, 1.300, end], { radius: 0.010, ...options });
    const [front, rear] = [chain("Cheek", 1.08, JAW + 0.004, { stiffness: 3.2 + 0.3 * n, soft: 0.75 }), chain("Side", 1.42, JAW - 0.055, { stiffness: 2.6 + 0.3 * n, soft: 0.7 })];
    /** It lies on what is behind it, and goes under what is before it. */
    const slope = (from, to) => (u, v) => lerp(0.0088, lerp(from, to, u) + 0.0035 * Math.sqrt(sin(PI * u)), smooth(0.08, 0.30, v));
    const look = { free: [0.45, 0.75], tail: 0.56, point: 1.12, rows: 34, columns: 12, ring: RING_LOW };
    wearMane(hair.front, `far${name}`, sideAt, { ...look, s: 1.54, half: 0.24, y: 1.232 - 0.010 * n, sway: 0.09, turn: 0.6, curl: 0.03, flick: -0.004, lift: slope(0.004, 0.0125), box: hairBox(5), skin: rear });
    // It follows her cheek, goes in under her jaw and turns out at its tip. On her right its root closes the parting.
    // Its front edge stays over the skin of her temple, so that its line never breaks.
    const tucked = (u, v) => slope(0.0065, 0.0070)(u, v) + 0.0060 * (1 - u) ** 2 * smooth(0.30, 0.44, v) * smooth(0.80, 0.62, v) - 0.020 * smooth(0.56, 0.84, v);
    wearMane(hair.front, `main${name}`, sideAt, { ...look, s: 1.18 + 0.05 * n, half: 0.225, lean: n ? -0.34 : -0.14, y: 1.264 - 0.012 * n, sway: 0.10, turn: 0.2, curl: -0.10, flick: 0.014, lift: tucked, box: hairBox(4), skin: front });
    // On the side of the parting one more lock goes with it, and its edge runs in one curve from the parting into it.
    if (n) hair.curtain.push(...fringe({ ...CURTAIN, slits: [[-1.06, 0, 0], [-0.70, 0, 0]], ends: [[0.50, -1]], round: 0.54, sweep: () => -0.05, root: 0, lift: 0.0075, at: onHead, skin: still }));
  }
  // The long one in front of her right shoulder. It is drawn as it falls with nothing in its way: what it lies on bends it, there and then. A curve
  // around her chest that is drawn into it stays in the air when she leans.
  const LONG = [onHead(-1.03, 1.24, -0.002), onHead(-1.10, 0.96, 0.0095), onHead(-1.17, 0.66, 0.0130), onHead(-1.21, 0.34, 0.0150), [-0.105, 1.392, 0.022], [-0.107, 1.335, 0.028], [-0.101, 1.275, 0.040], [-0.094, 1.215, 0.054], [-0.090, 1.160, 0.066], [-0.090, 1.110, 0.075], [-0.092, 1.060, 0.081], [-0.092, 1.010, 0.084], [-0.087, 0.965, 0.083]];
  // Its bones go straight down in front of her, so that its curves stay in it when it hangs.
  const longSkin = hang("Long", LONG.map(([x, y, z]) => [y > 1.36 ? x : lerp(-0.100, -0.082, (1.36 - y) / 0.40), y, z]), [1.36, 1.29, 1.22, 1.15, 1.08, 1.00], { stiffness: 2.4, radius: 0.014, soft: 0.6, trails: true });
  wearLock(hair.back, "long0", LONG, { wide: 0.047, thick: 0.0100, root: 0.45, belly: 0.30, tail: 0.17, point: 0.70, twist: 0.3, rows: 48, columns: 10, box: hairBox(5), skin: longSkin });
  // It is not one ribbon: two smaller locks go with it and part from it over her chest, each to its own height.
  for (const [n, side, front, from, to, wide] of [[1, -0.0095, 0.002, 0.26, 0.82, 0.024], [2, 0.0090, 0.003, 0.40, 0.92, 0.018]]) {
    const own = steps(16, (t) => { const v = lerp(from, to, t); return add(curve(LONG, v), [side * smooth(0, 0.35, t) + side * 0.9 * smooth(0.55, 1, t), 0, front * smooth(0, 0.3, t)]); });
    wearLock(hair.back, `long${n}`, own, { wide, thick: wide * 0.26, root: 0.05, belly: 0.40, tail: 0.45, point: 1.05, twist: 0.2 * sign(side), rows: 34, columns: 6, box: hairBox(5), skin: (y) => late(longSkin(y), (n === 1 ? 0.95 : 0.55) * smooth(1.32, 1.18, y), bones) });
  }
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
for (const [name, length, wide] of [["back2", 0.038, 0.0050], ["back5", 0.044, 0.0054]]) {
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
const hairPoints = [...hair.back, ...hair.curtain, ...hair.front].flatMap((h) => h.pos);
const reachOf = (from, normal, width) => hairPoints.reduce((far, p) => { const q = sub(p, from); const out = dot(q, normal); return out > far && hypot(...sub(q, mul(normal, out))) < width ? out : far; }, 0);

// ---------------------------------------------------------------- face
const SKIN_CROP = [0, 0, 0.5, 0.5];
// Older and sharper than the sample: long eyes that rise to their outer corner, a narrow jaw, lashes with a red end.
const FACE = {
  blend: [["Fcl_MTH_Fun", 0.20], ["Fcl_HA_Fung1_Up", 1]],
  eye: { wide: 1.16, high: 0.81, slant: 0.155, brow: 1.2, apart: 0.5 },
  mouth: { narrow: 0.70, down: 6 },
  short: -0.185,
  full: 1.0,
  chin: 3.5,
  // How wide she is from her chin to her cheekbones, every 10 mm, next to the sample.
  cheeks: [[1.02], [0.99], [0.982], [0.97], [0.974], [0.988], [1]],
  iris: {
    wide: 1.1, high: 1.25, up: 0.9, size: [11.2, 12.4], pupil: 0.19, shade: 0.12, line: 1.6, gap: 30,
    colours: { rim: "#260a10", dark: "#5c081e", body: "#b9142c", light: "#ff5658", glow: "#ffda91", heart: "#ff8f7d" },
    // The light in her eye is a drop.
    light: (rx, ry) => `<path transform="translate(${-rx * 0.56} ${-ry * 0.30}) rotate(16) scale(2.35)" d="M0 -1.6C.3 -.9 .95 -.4 .95 .3A.95 .95 0 0 1 -.95 .3C-.95 -.4 -.3 -.9 0 -1.6Z" fill="#fff"/><path d="M${rx * 0.62} ${ry * 0.22}l2.4 -.5l-.7 1.8l-2.3 .4Z" fill="#fff"/>`,
  },
  lash: {
    colour: "#1d1013", thick: 5.2, lid: 3.3, wing: [8.0, 3.2], outer: 0.55, points: [0.30, 0.38, 0.46],
    hairs: [[0.02, 0.8, -3.6, 1.6, 2.8], [0.06, 1.8, -4.4, 1.6, 0.8], [0.13, 4.2, -3.4, 1.4], [0.24, 5.6, -1.2, 1.3], [0.80, 5.6, 2.0, 1.4], [0.89, 5.0, 4.0, 1.4], [0.96, 3.0, 5.6, 1.3]],
    fold: [0.28, 0.74, 5.8],
  },
  brow: { colour: "#22131a", thick: 2.75, arch: 2.7, tilt: 1.0 },
  white: { colour: "#fbf7f7", shade: "#d9c4c8" },
  fangs: [146, 366],
  mouthLine: {
    shapes: { Fcl_MTH_Surprised: [-7.4, -5.5, 4.3, 17.2], Fcl_MTH_Angry: [0.8, -8.4, 2.5, 0] },
    thick: 1.4, strokes: [[[-15.2, 12.6], [-10.0, 8.5], [-4.6, 7.5], [-1.0, 7.7]], [[1.0, 7.7], [4.6, 7.3], [10.0, 7.9], [15.2, 10.6]]],
    lip: { colour: "#de5668", wide: 0.88, high: 5.9 },
  },
  skin: { ink: "#3c1a20", nose: 35.3, blush: { colour: "#f59a98", much: 0.34, at: [48, 41], size: [20, 15], spark: [50.5, 48.5] }, more: `<circle cx="52" cy="-55.5" r="0.95" fill="#2a1216"/>` },
};
const { face, targetNames, rim: eyeRim, toon } = shapeFace(B, FACE);
{
  // The diagonal fringe hides a high brow. Keep the arch below it when she gasps,
  // and let the inner end lead when she is sad. Excitement uses the wide eye too,
  // so only the gasp releases the upward pull at the outer corners.
  for (const [name, part] of Object.entries(face)) {
    const lid = name.startsWith("lid");
    if (!lid && name !== "skin" && name !== "parts" && name !== "white") continue;
    const brow = lid && part.pos.every((p) => p[1] > 1.38);
    const gasp = part.targets[part.targetNames.indexOf("Fcl_MTH_Surprised")];
    const sorrow = part.targets[part.targetNames.indexOf("Fcl_BRW_Sorrow")];
    part.pos.forEach(([x, y, z], i) => {
      const out = abs(x) - 0.04;
      if (brow) {
        gasp.pos[i] = add(gasp.pos[i], [0, -0.009 - 0.18 * out, 0]);
        sorrow.pos[i] = [0, 0.0006 - 0.19 * out, 0.0006];
      } else if (z > 0.03) {
        const eye = smooth(1.7, 1, hypot(out / 0.026, (y - 1.369) / 0.017));
        gasp.pos[i] = add(gasp.pos[i], [0, eye * (0.22 * (y - 1.369) - 0.19 * out), 0]);
      }
    });
  }
}

// ---------------------------------------------------------------- the coat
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

/** Her shirt is open at the top: how low it goes at an angle, in a V from her collarbones to between her breasts. */
const VEE = [0.95, 1.138, 1.266];
const veeAt = (theta) => VEE[1] + (VEE[2] - VEE[1]) * min(1, abs(theta) / VEE[0]) ** 0.85;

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
const COLLAR_OPEN = 0.72;
const neckRing = measure(torso, [0, 1.268, spineZ(1.268)], 0.006, 0.09);
const collarAt = (u, v, extra = 0) => {
  const theta = lerp(COLLAR_OPEN + 0.04 * v, 2 * PI - COLLAR_OPEN - 0.04 * v, u);
  const front = 0.5 + 0.5 * cos(theta);
  const corner = smooth(0.13, 0.0, min(u, 1 - u));
  const height = 0.050 - 0.010 * front ** 2 - 0.008 * corner;
  const r = min(ringAt(neckRing, theta), 0.056) + 0.004 + 0.004 * front + (0.024 + 0.021 * front ** 2 + 0.014 * corner) * v ** 1.25 + extra;
  const d = direction(theta);
  return { theta, pos: [d[0] * r, 1.254 + height * v, spineZ(1.268) + d[2] * r - 0.006 * v] };
};
const collarSkin = (v) => mixSkins([[[[CHEST, 1]], 1 - smooth(0.05, 0.6, v) * 0.75], [[[NECK, 1]], smooth(0.05, 0.6, v) * 0.75 + 1e-6]]);
const collarStands = standing({ bone, springs }, CHEST, NECK, 13, (u, v) => collarAt(u, v).pos);
const collarSheet = (extra, way) => sheet(56, 6, (u, v) => ({ pos: collarAt(u, v, extra).pos, skin: collarStands(u, v) }), (p) => mul(spineOut(p), way));
const collar = { outer: collarSheet(0.0010, 1), inner: collarSheet(-0.0010, -1) };
// Up one front edge of the collar, around its top, and down the other.
silver.push(piping([...steps(6, (t) => [0, t]).slice(0, -1), ...steps(64, (t) => [t, 1]), ...steps(6, (t) => [1, 1 - t]).slice(1)].map(([u, v]) => { const p = collarAt(u, v); return { at: p.pos, out: direction(p.theta), skin: collarStands(u, v) }; }), 0.0014));
// A ribbon around her neck, where the collar of a shirt would be.
const band = sheet(48, 2, (u, v) => { const theta = u * 2 * PI, d = direction(theta), r = min(ringAt(neckRing, theta), 0.056) + 0.0012; return { pos: [d[0] * r, 1.2715 + 0.0085 * v - 0.003 * cos(theta), spineZ(1.268) + d[2] * r], skin: collarSkin(0.45) }; }, spineOut);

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

pipes.push(piping(steps(32, (t) => { const theta = lerp(-VEE[0], VEE[0], t), y = veeAt(theta), p = shirt.at(theta, y); return { at: add(p, mul(direction(theta), 0.0008)), out: direction(theta), skin: shirt.skinAt(p, theta) }; }), 0.0012, 5));

// ---- the jabot: three falls of lace on the front of the shirt, each longest in the middle
// Its lower edges lift and fall on two bones, one at each side, the three falls together.
const [frillR, frillL] = [-1, 1].map((side) => {
  const [root, tip] = [[0.16, 1.135, 0.008], [0.22, 1.082, 0.014]].map(([theta, y, out]) => add(shirt.at(side * theta, y), mul(direction(side * theta), out)));
  return swing({ bone, springs }, `Trim_Jabot${side > 0 ? "L" : "R"}`, CHEST, [root, tip], "lace", { walls: [[tip, [0, 0.1, 1]]] });
});
const rippling = (part) => ({ ...part, skin: part.skin.map((skin, i) => {
  const w = 0.75 * smooth(0.15, 1, part.uv[i][1]), left = smooth(-0.012, 0.012, part.pos[i][0]);
  return mixSkins([[frillR(skin, w), 1 - left + 1e-6], [frillL(skin, w), left + 1e-6]]);
}) });
const jabot = [[1.118, 0.070, 0.027, 0.0030, 6], [1.132, 0.050, 0.022, 0.0064, 5], [1.144, 0.032, 0.016, 0.0096, 4]].map(([y, long, wide, out, folds]) => rippling(calm(sheet(folds * 8, 7, (u, v) => {
  const x = u * 2 - 1;
  const a = u * folds * 2 * PI;
  const open = 0.0088 * v ** 1.1 * (1 - 0.3 * abs(x));
  const down = long * v * (1 - 0.40 * abs(x) ** 1.7);
  // It follows her chest, and lies closer to it the further it falls.
  const theta = (x * wide * lerp(0.45, 1.30, v ** 0.8) + open * 0.40 * sin(2 * a)) / 0.085;
  const p = shirt.at(theta, y - down);
  return { pos: add(p, mul(unit([sin(theta) * 0.8, 0.15, cos(theta)]), 0.0025 + out * lerp(1, 0.72, v) * (1 - 0.30 * x * x) + open * (0.5 + 0.5 * cos(a)))), uv: [(u * folds) / 2, 0.004 + 0.992 * v], skin: shirt.skinAt(p, theta) };
}, spineOut), 0.55, (p) => unit(spineOut(p)))));

// In front, right under her sash, the skirts turn at the crease of the hip and not at the joint inside it, or a raised thigh would push them into
// her belly. Further down they are the front chains' alone.
const follows = {};
for (const [s, x] of [["L", 0.068], ["R", -0.068]]) follows[bone(`Lap_${s}`, HIPS, [x, 0.925, 0.10])] = [`J_Bip_${s}_UpperLeg`, 0.66];
const isFront = (c) => cos(((c + 0.5) / CHAINS) * 2 * PI) > 0;
const chainName = (c) => (isFront(c) ? `SkirtFront_${c}` : `Skirt_${c}`);
const freeSkin = (theta, d) => {
  const lap = 0.7 * smooth(-0.45, 0.25, cos(theta)) * smooth(0.015, 0.045, d) * smooth(0.19, 0.06, d);
  const left = smooth(-0.55, 0.55, sin(theta));
  const own = skirtSkin(theta, d).map(([name, w]) => [name.replace(/^Skirt_(\d)/, (_, c) => chainName(+c)), w]);
  return mixSkins([[own, 1 - lap], [[["Lap_L", left], ["Lap_R", 1 - left]], lap + 1e-6]]);
};
// Seated, her skirts lie over her thighs and hang at her knees: the outer bone of a pair turns with the thigh, and the pet turns
// the inner one back, for its name: in full when the thigh is level, and what is left carries the cloth along the thigh and does not turn it; less at
// a step, and what is left turns the cloth at the crease of the hip as her knee takes it along.
// The front chains hang whole from the inner one, so that all of the front swings and her knee pushes it.
const overKnee = {};
for (const [s, x] of [["L", 0.068], ["R", -0.068]]) {
  const crease = [x, 0.925, 0.075];
  follows[bone(`LapOver_${s}`, HIPS, crease)] = [`J_Bip_${s}_UpperLeg`, 1];
  overKnee[s] = bone(`J_Sec_${s}_SkirtFront_01`, `LapOver_${s}`, add(crease, [0, -0.183 - LOWERED, -0.100]));
}
/** Under the sash, and a little below it, the cloth goes with the sash: on its own it would come through it. */
const waistSkin = (theta, d, p) => mixSkins([[skinFrom(torso, p, 8), 0.55], [[[HIPS, 1]], 0.25], [freeSkin(theta, d), 0.20]]);
const hangSkin = (theta, d) => {
  const free = smooth(0.095, 0.15, d);
  return free === 1 ? freeSkin(theta, d) : mixSkins([[waistSkin(theta, d, skirtPoint(theta, d, 0, FLARE)), 1 - free], [freeSkin(theta, d), free + 1e-6]]);
};
const lapSkin = (theta, d) => {
  // Down her front the cloth goes with the front chains little by little, from under the sash: so much of the way they go when she sits.
  const over = smooth(-0.50, 0.35, cos(theta)) * min(1, max(0, d - 0.038) / 0.14);
  return over ? mixSkins([[hangSkin(theta, d), 1 - over + 1e-6], [freeSkin(theta, d), over]]) : hangSkin(theta, d);
};

// ---- the skirt of the coat: two halves cut away in front, each a long tail behind that ends in a point
const FLARE = 0.70;
for (let c = 0; c < CHAINS; c++) {
  const theta = ((c + 0.5) / CHAINS) * 2 * PI;
  const back = cos(theta) < 0;
  const names = chainDrops(c).map((d, k) => bone(`${chainName(c)}_${k}`, k ? `${chainName(c)}_${k - 1}` : back ? HIPS : overKnee[theta < PI ? "L" : "R"], skirtPoint(theta, d, 0.01, FLARE)));
  springs.push({ name: "Skirt", colliderGroups: ["legs"], joints: names.map((node, k) => (k === names.length - 1 ? { node } : { node, hitRadius: back && k > 1 ? 0.055 : 0.02, ...HANGING })) });
}
/** Cloth falls from her hips and opens only further down: how much less it stands off at her sides. */
const slim = (theta, d, much) => much * sin(theta) ** 2 * smooth(0.0, 0.10, d) * smooth(0.40, 0.20, d);
const LAPPED = 0.016; // how far each half goes past the middle of her back
const TURNS = 4; // folds in each half
const foldOf = (u) => cos(u * PI * 2 * TURNS + 0.5);
/** `u` from the front edge to the slit behind, `v` from waist to hem. */
const panelAt = (side, u, v, extra = 0) => {
  const long = 0.300 + 0.022 * smooth(0.10, 0.0, u) - 0.012 * sin(PI * min(1, u / 0.5)) + 0.150 * smooth(0.28, 0.60, u) + 0.095 * smooth(0.55, 0.90, u) - 0.040 * smooth(0.90, 1, u);
  const d = v * long;
  const open = 0.03 + 0.66 * smooth(0.02, 0.30, d) + 0.25 * max(0, d - 0.25);
  // Behind, one half lies over the other in a straight flap, down to the hem.
  const middle = PI + LAPPED / lerp(0.10, 0.20, smooth(0, 0.35, d));
  const theta = side * lerp(open, middle, u);
  const free = max(0, d - 0.02);
  // A fold is a round ridge and a narrow valley.
  const wave = foldOf(u);
  const fold = 0.068 * free * (wave > 0 ? wave * 0.7 : wave) * lerp(0.7, 1, u) - 0.012 * smooth(0.12, 0, u) * smooth(0, 0.2, d) + (side > 0 ? 0.0065 * smooth(0.80, 0.91, u) - 0.0015 * smooth(0.95, 1, u) : -0.0040 * smooth(0.84, 0.92, u)) * smooth(0.02, 0.10, d) - slim(theta, d, 0.014);
  return { theta, d, pos: skirtPoint(theta, d, 0.0078 + 0.004 * smooth(0, 0.06, d) + fold + extra, FLARE) };
};
// What lies around a thigh: at its hip joint and turning whole with it, so on her feet it stays around the thigh as drawn; seated, the engine
// takes it where the front chains are drawn from.
for (const [s, x] of [["L", 0.068], ["R", -0.068]]) follows[bone(`Under_${s}`, HIPS, [x, 0.844, 0.001])] = [`J_Bip_${s}_UpperLeg`, 1];
/** Down her front, where the coat is open, the petticoat ends halfway down her thigh and goes with it from the hip joint, and the edges
 *  of the coat with it: hung from the chains alone they stay half behind a raised knee, or are drawn on past it. */
const underSkin = (theta, d) => {
  const worn = 0.95 * smooth(0.20, 0.65, cos(theta)) * smooth(0.03, 0.17, d);
  const left = smooth(-0.2, 0.2, sin(theta));
  return mixSkins([[lapSkin(theta, d), 1 - worn], [[["Under_L", left], ["Under_R", 1 - left]], worn + 1e-6]]);
};
const panelSkin = (p) => underSkin(p.theta, p.d);
const outwards = (p) => [p[0], 0.0, p[2]];
const panels = [1, -1].map((side) => {
  const make = (extra, way) => sheet(54, 14, (u, v) => { const p = panelAt(side, u, v, extra); return { pos: p.pos, uv: [side > 0 ? 0.5 + u / 2 : 0.5 - u / 2, 0.004 + 0.992 * v], skin: panelSkin(p) }; }, (p) => mul(outwards(p), way));
  return { side, outer: make(0.0010, 1), inner: make(-0.0010, -1) };
});
// The half that lies on top is faced with its own black along its edge, so that no lining shows in the seam.
const atEdge = (p) => (tri) => tri.every((v) => p.uv[v][0] > 0.5 + 0.957 / 2);
const facing = panels.filter((p) => p.side > 0).map((p) => { const strip = subset(p.inner, atEdge(p.inner)); return { ...strip, uv: strip.uv.map(([u]) => [u, 0.5]) }; });
const linings = panels.map((p) => (p.side > 0 ? subset(p.inner, (tri) => !atEdge(p.inner)(tri)) : p.inner));
for (const { side } of panels) pipes.push(piping([...steps(12, (t) => [0, 0.03 + 0.97 * t]), ...steps(54, (t) => [t, 1]).slice(1).filter(([u]) => side > 0 || u < 0.96)].map(([u, v]) => { const p = panelAt(side, u, v); return { at: p.pos, out: direction(p.theta), skin: panelSkin(p) }; }), 0.0022, 5));

// ---- the pleated skirt under it, with lace at its hem
const PLEATS = 26;
const underAt = (theta, d, pleat) => skirtPoint(theta, d, 0.0005 + 0.034 * max(0, d - 0.02) * pleat + 0.010 * smooth(0.80, 0.97, cos(theta)) * smooth(0.02, 0.16, d) - slim(theta, d, 0.010), FLARE * 0.80);
const under = sheet(PLEATS * 5, 6, (u, v, c) => {
  const theta = (u + 0.5) * 2 * PI;
  const d = v * 0.272;
  const f = [0, 0.4, 0.78, 0.86, 0.94][c % 5];
  const turn = (floor(c / 5) + f) / PLEATS;
  const pleat = f < 0.79 ? f / 0.78 : 1 - (f - 0.78) / 0.22;
  const at = c === PLEATS * 5 ? theta : (turn + 0.5) * 2 * PI;
  return { pos: underAt(at, d, c === PLEATS * 5 ? 0 : pleat), uv: [c === PLEATS * 5 ? 1 : turn, 0.004 + 0.992 * v], skin: underSkin(at, d) };
}, outwards);
// Full in front; under the coat it lies flat.
const hemLace = ruffle(PLEATS, (u) => { const theta = (u + 0.5) * 2 * PI; const d = 0.238; const seen = smooth(-0.1, 0.5, cos(theta)); return { size: lerp(0.8, 1, seen), at: underAt(theta, d, lerp(0.15, 1.05, seen)), out: direction(theta), down: unit(sub(skirtPoint(theta, d + 0.03, 0, FLARE * 0.8), skirtPoint(theta, d, 0, FLARE * 0.8))), side: [cos(theta), 0, -sin(theta)], skin: underSkin(theta, d + 0.03) }; }, { long: 0.056, deep: 0.0085, rows: 2, each: 6 });

// ---- the sash: four turns of cloth, each over the one below, drawn together by the knot
const KNOT = 0.80;
const WRAPS = 3;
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
const sashSkin = (theta, p) => waistSkin(theta, max(0, WAIST_Y - p[1]), p);
const sash = calm(sheet(72, WRAPS * WRAP_ROWS.length, (u, _, __, r) => {
  const theta = (u + 0.5) * 2 * PI;
  const turn = floor(r / WRAP_ROWS.length) + (WRAP_ROWS[r % WRAP_ROWS.length] ?? 0);
  const p = sashAt(theta, turn);
  return { pos: p, uv: [u, 0.002 + (0.996 * turn) / WRAPS], skin: sashSkin(theta, p) };
}, (p) => [p[0], 0, p[2] - 0.034]), 0.5, (p) => unit([p[0], 0, p[2] - 0.034]));
/** What hangs from the knot lies on the coat, and goes with it: a band in two broad pleats, cut to a point. */
const tail = (name, theta0, theta1, length, w0, w1, lift, box, slant) => {
  const middle = (v) => { const d = 0.008 + v * length; const theta = lerp(theta0, theta1, v ** 0.8); return add(skirtPoint(theta, d, 0, FLARE), mul(direction(theta), 0.024 + lift + 0.014 * v)); };
  // From the knot down it hangs more and more by itself, over the coat.
  const own = looseEnd({ bone, springs }, name, "Lap_L", [0.10, 0.32, 0.54, 0.77, 1].map(middle), { radius: 0.022, colliders: ["legs"] });
  return sheet(12, 18, (u, v) => {
  const x = u * 2 - 1;
  const d = 0.008 + v * length * (1 - 0.30 * v * abs(x + 0.30 * slant));
  const theta = lerp(theta0, theta1, v ** 0.8) + 0.035 * sin(v * 5) * v;
  const base = skirtPoint(theta, d, 0, FLARE);
  const across = unit([cos(theta), 0, -sin(theta)]);
  const pleat = 1 - abs(((u * 2) % 1) * 2 - 1);
  return { pos: add(base, add(mul(across, (x / 2) * lerp(w0, w1, smooth(0, 0.8, v))), mul(direction(theta), 0.0215 + lift + 0.014 * v + 0.005 * sin(v * 7 + x) + lerp(0.005, 0.0095, v) * pleat))), uv: [lerp(box[0], box[2], 0.01 + 0.98 * u), 0.005 + 0.99 * v], skin: mixSkins([[lapSkin(theta, d), 1 - 0.85 * smooth(0.06, 0.45, v) + 1e-6], [own((v - 0.10) / 0.90), 0.85 * smooth(0.06, 0.45, v)]]) };
  }, () => direction((theta0 + theta1) / 2));
};
const tails = [tail("Ribbon_SashA", KNOT + 0.06, KNOT + 0.24, 0.43, 0.026, 0.080, 0.004, [0, 0, 0.5, 1], 1), tail("Ribbon_SashB", KNOT - 0.03, KNOT - 0.10, 0.31, 0.024, 0.066, 0.0, [0.5, 0, 1, 1], -1)];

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
const DROP_AT = (() => { const q = skirtPoint(-0.835, WAIST_Y - 0.872, 0.022, FLARE); return [q[0], 0.856, q[2]]; })();
let chainDrop; // the skin of the drop, that hangs from the lower swag
{
  const swag = (name, from, to, sag, turn, n, under) => {
    const point = (t) => {
      const theta = lerp(from, to, t);
      const drop = sag * (1 - (2 * t - 1) ** 2);
      const top = sashAt(theta, turn);
      const d = max(0, WAIST_Y - (top[1] - drop));
      const q = skirtPoint(theta, d, 0.0235, FLARE);
      return { at: [q[0], top[1] - drop, q[2]], out: direction(theta), skin: mixSkins([[sashSkin(theta, top), 1 - smooth(0, 0.05, drop)], [underSkin(theta, d), smooth(0, 0.05, drop) + 1e-6]]) };
    };
    // Its ends stay on the sash, and its belly swings; a drop under it swings on from there.
    const [ends, belly] = [mul(add(point(0).at, point(1).at), 0.5), point(0.5).at];
    // It hangs from where the sash is, and lies on the coat wherever that goes: hung from the front of the coat, which goes on along her thigh
    // when she sits, it would be drawn out into a rod between there and the sash.
    const hangs = swing({ bone, springs }, name, "Lap_R", [ends, belly, ...(under ? [under] : [])], "chain", { walls: [[under ?? belly, direction((from + to) / 2)]] });
    springs.at(-1).colliderGroups = ["legs"];
    silver.push(piping(steps(n, (t) => { const p = point(t); return { ...p, skin: hangs(p.skin, 0.7 * (1 - (2 * t - 1) ** 2)) }; }), (r) => (r % 2 ? 0.0017 : 0.0009), 4));
    return hangs;
  };
  chainDrop = swag("Trim_ChainUp", -0.42, -1.25, 0.050, 3.85, 44, DROP_AT)(underSkin(-0.835, 0.13), 1, 1);
  swag("Trim_ChainLow", -0.42, -1.25, 0.082, 3.85, 56);
}

// ---- sleeves: a high shoulder, then close to the arm, with cloth to spare at the elbow
const SLEEVE = { from: 0.066, to: 0.466 };
const bareArm = measured(armPieces.flatMap((p) => p.pos));
/** A shoulder that stands up, and from there on only the cloth: `gap` from her skin, whatever arm she has. */
const sleeveRadius = (out, a = PI / 2) => lerp(curve([[0.066, 0.014], [0.086, 0.035], [0.110, 0.0390], [0.150, 0.0345]], armPlace(out))[1], bareArm.radius(out, a) + 0.0024 + 0.0008 * Math.exp(-(((out - 0.326) / 0.03) ** 2)), smooth(0.104, 0.146, out));
/** Where `out` stands between the points of a list, for a curve through them. */
const placeIn = (list) => (out) => { const i = clamp(list.findLastIndex((x) => out >= x), 0, list.length - 2); return (i + clamp((out - list[i]) / (list[i + 1] - list[i]))) / (list.length - 1); };
const ARM_AT = [0.060, 0.100, 0.140, 0.178, 0.257, 0.336, 0.390, 0.440, 0.490, 0.530, 0.570];
const armLine = ARM_AT.map((out) => { const { middle, radius } = armAt(out); return [...middle, radius]; });
const armPoint = (out) => curve(armLine, placeIn(ARM_AT)(out));
const armPlace = placeIn([0.066, 0.086, 0.110, 0.150]);
const armWay = (x0, out, a, r) => { const [y, z] = armPoint(out); return { at: [x0 * out, y + cos(a) * r, z + sin(a) * r], way: [0, cos(a), sin(a)] }; };
const armOut = (p) => { const [y, z] = armPoint(abs(p[0])); return [0, p[1] - y, p[2] - z]; };
const upperArms = join([torso, ...armPieces]);
const shoulderSkin = (s, p, out) => { const near = 1 - smooth(0.125, 0.2, out); return near ? mixSkins([[skinFrom(upperArms, p, 10), near], [armSkin(s, out), 1 - near + 1e-6]]) : armSkin(s, out); };
const sleeves = [["L", 1], ["R", -1]].map(([s, x0]) => sheet(48, 72, (u, v) => {
  // It leaves the coat at a steep angle, so that the seam between them is one clean line.
  const out = lerp(SLEEVE.from, SLEEVE.to, v);
  const a = u * 2 * PI + PI; // the seam runs under the arm
  const { at } = armWay(x0, out, a, sleeveRadius(out, a) + elbowFolds(a, out, 0.0010));
  return { pos: at, uv: [x0 > 0 ? u : 1 - u, 0.003 + 0.994 * v], skin: shoulderSkin(s, at, out) };
}, armOut));
// Over the shoulder two caps that end in a point, black over crimson.
const caps = [];
const underCaps = [];
/** Dark plumes that come out from under them, in two rows, each over the edge of its neighbour. */
const plumes = [];
for (const [s, x0] of [["L", 1], ["R", -1]]) {
  const capAt = (u, v, more, lift) => {
    const a = (u * 2 - 1) * 2.05;
    const side = abs(u * 2 - 1);
    const end = 0.093 + more + 0.086 * (1 - side ** 1.25);
    const out = lerp(0.080, end, v);
    const p = armWay(x0, out, a, sleeveRadius(out, a) + lift + 0.0030 * v + 0.0016);
    return { at: p.at, way: p.way, skin: shoulderSkin(s, p.at, out) };
  };
  // The plumes ripple on three bones around her shoulder, from under the cap: behind, over and in front.
  const AROUND = 1.37;
  const flutters = [-AROUND, 0, AROUND].map((a, k) => {
    const from = 0.093 + 0.086 * (1 - abs(a / 2.05) ** 1.25) - 0.012;
    const [root, tip] = [[from, 0.004], [from + 0.040, 0.006]].map(([out, lift]) => armWay(x0, out, a, sleeveRadius(out, a) + lift));
    return swing({ bone, springs }, `Trim_Fringe_${s}${k}`, `J_Bip_${s}_UpperArm`, [root.at, tip.at], "feather", { walls: [[tip.at, tip.way, 0.025]] });
  });
  const flutter = (skin, a, much) => {
    const k = a < 0 ? 0 : 1, f = clamp(a / AROUND + 1 - k);
    return mixSkins([[flutters[k](skin, much), 1 - f + 1e-6], [flutters[k + 1](skin, much), f + 1e-6]]);
  };
  const cap = (more, lift, from, rows) => sheet(24, rows, (u, t) => { const v = lerp(from, 1, t); const p = capAt(u, v, more, lift); return { pos: p.at, uv: [u, 0.004 + 0.992 * v], skin: p.skin }; }, armOut);
  caps.push(cap(0, 0.0022, 0, 9));
  underCaps.push(cap(0.013, 0, 0.55, 3));
  for (const [many, long, lift] of [[13, 0.046, 0.0010], [12, 0.031, 0.0034]]) for (let i = 0; i < many; i += 1) {
    const at = lerp(0.07, 0.93, (i + 0.5) / many), a = (at * 2 - 1) * 2.05, from = 0.093 + 0.086 * (1 - abs(at * 2 - 1) ** 1.25) - 0.012;
    const full = long * (0.86 + 0.20 * abs(sin(i * 2.4 + many))), slant = 0.10 * sin(i * 1.9 + many);
    plumes.push(calm(sheet(5, 7, (u, v) => {
      const x = (u - 0.5) * 2, out = from + full * v, wide = 0.0125 * sin(PI * min(1, v * 0.76 + 0.24)) ** 0.7 * (v > 0.98 ? 0.2 : 1);
      const q = armWay(x0, out, a + (x * wide) / 0.045 + slant * v * v, sleeveRadius(out, a) + lift + 0.0050 * v - 0.0016 * x * x + 0.0010 * (i % 2));
      return { pos: q.at, uv: [0.03 + 0.94 * u, 0.01 + 0.98 * v], skin: flutter(shoulderSkin(s, q.at, out), a, 0.9 * smooth(0.05, 0.9, v)) };
    }, armOut), 0.6, (p) => unit(armOut(p))));
  }
  silver.push(piping(steps(24, (u) => { const p = capAt(u, 1, 0, 0.0022); return { at: p.at, out: p.way, skin: p.skin }; }), 0.0012, 4));
}
// Deep cuffs, turned back and wider towards the elbow, crimson inside. The upper edge rises to a point on the outer side.
const CUFF = { from: 0.468, to: 0.522 };
const cuffRadius = (v, out, a) => bareArm.radius(out, a) + lerp(0.0072, 0.0060, smooth(-0.1, 1.05, v));
const cuffAt = (x0, a, v) => { const out = lerp(CUFF.from - 0.016 * (0.5 + 0.5 * cos(a)) ** 3, CUFF.to, v); return { out, ...armWay(x0, out, a, cuffRadius(v, out, a)) }; };
const cuffs = [["L", 1], ["R", -1]].map(([s, x0]) => sheet(36, 6, (u, v) => { const { at, out } = cuffAt(x0, u * 2 * PI + PI, v); return { pos: at, uv: [x0 > 0 ? u : 1 - u, 0.004 + 0.992 * v], skin: armSkin(s, out) }; }, armOut));
const cuffLinings = cuffs.map((c) => inside(c, 0.0016));
for (const [s, x0] of [["L", 1], ["R", -1]]) for (const v of [0, 1]) silver.push(piping(steps(36, (t) => { const { at, way, out } = cuffAt(x0, t * 2 * PI, v); return { at, out: way, skin: armSkin(s, out) }; }), 0.0013, 4));
// Lace falls from inside them over her hands.
const handSkin = (s, out) => { const t = 0.55 * smooth(0.515, 0.565, out); return mixSkins([[armSkin(s, out), 1 - t], [[[`J_Bip_${s}_Hand`, 1]], t + 1e-6]]); };
const laceCuffs = [["L", 1], ["R", -1]].flatMap(([s, x0]) => {
  // It ripples sector by sector, on three bones around her wrist.
  const THIRD = (2 * PI) / 3;
  const flutters = [0, 1, 2].map((k) => {
    const [root, tip] = [[0.502, 0.025], [0.556, 0.028]].map(([out, r]) => armWay(x0, out, k * THIRD, r));
    return swing({ bone, springs }, `Trim_Cuff_${s}${k}`, `J_Bip_${s}_LowerArm`, [root.at, tip.at], "lace", { walls: [[tip.at, tip.way, 0.02]] });
  });
  return [[0.500, 0.0262, 0.050, 11], [0.504, 0.0240, 0.063, 10]].map(([out, r, long, folds]) => {
    const lace = ruffle(folds, (u) => {
      const a = u * 2 * PI + PI;
      const { at, way } = armWay(x0, out, a, r);
      return { at, out: way, down: unit([x0, way[1] * 0.12, way[2] * 0.12]), side: [0, -sin(a), cos(a)], skin: handSkin(s, out + long * 0.6) };
    }, { long, deep: 0.0082, rows: 4, each: 6 });
    return { ...lace, skin: lace.skin.map((skin, i) => {
      const [y, z] = armPoint(abs(lace.pos[i][0]));
      const f = ((Math.atan2(lace.pos[i][2] - z, lace.pos[i][1] - y) / THIRD) % 3 + 3) % 3, k = floor(f) % 3, much = 0.75 * lace.uv[i][1];
      return mixSkins([[flutters[k](skin, much), 1 - (f - floor(f)) + 1e-6], [flutters[(k + 1) % 3](skin, much), f - floor(f) + 1e-6]]);
    }) };
  });
});
// And no light goes past the wrist.
const stops = ["L", "R"].map((s) => sleeve(s, { from: 0.5075, to: 0.508, rows: 1, columns: 24, radius: (out) => lerp(0.0278, 0.006, (out - 0.5075) / 0.0005) })).map((p) => ({ ...p, uv: p.uv.map(([u]) => [u, 0.05]) }));

// ---------------------------------------------------------------- boots
// Each ring goes from the front of the leg to its back, then from the instep to the sole: [front z, y, back z, y, half width].
const BOOT = [
  [0.012, 0.362, -0.098, 0.346, 0.0465], [0.010, 0.330, -0.099, 0.322, 0.0460], [0.006, 0.285, -0.095, 0.280, 0.0425], [0.007, 0.235, -0.080, 0.232, 0.0350], [0.012, 0.190, -0.057, 0.190, 0.0280], [0.015, 0.150, -0.047, 0.146, 0.0248],
  [0.020, 0.120, -0.054, 0.108, 0.0252], [0.027, 0.098, -0.066, 0.066, 0.0270], [0.034, 0.081, -0.070, 0.028, 0.0295], [0.047, 0.068, -0.048, 0.0155, 0.0320], [0.060, 0.057, -0.010, 0.0155, 0.0340], [0.072, 0.048, 0.022, 0.0155, 0.0342], [0.080, 0.040, 0.048, 0.0155, 0.0310], [0.087, 0.033, 0.068, 0.0155, 0.0240], [0.092, 0.026, 0.082, 0.0155, 0.0140], [0.094, 0.020, 0.091, 0.0165, 0.0035],
];
const FOOT_X = 0.0705;
const bootSkin = (s, y, z) => { const toe = smooth(0.030, 0.062, z) * smooth(0.10, 0.065, y); const own = legSkin(s, y); return toe ? mixSkins([[own, 1 - toe], [[[`J_Bip_${s}_ToeBase`, 1]], toe]]) : own; };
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
  const wide = (z) => along([[-0.0745, 0.001], [-0.073, 0.0105], [-0.066, 0.021], [-0.052, 0.0280], [-0.025, 0.0300], [0.013, 0.0345], [0.044, 0.0355], [0.065, 0.0308], [0.083, 0.0205], [0.0945, 0.010], [0.0985, 0.001]], z);
  /** A slab of the sole between two lengths of the foot; `narrow` how much smaller it is at the ground, `lean` how far that goes forward. */
  const slab = (z0, z1, top, bottom, narrow, lean, [v0, v1]) => {
    const outline = Array.from({ length: 33 }, (_, i) => { const a = (i / 32) * 2 * PI; const z = lerp(z0, z1, 0.5 + 0.5 * cos(a)); return [sin(a) === 0 ? 0 : sign(sin(a)) * wide(z) * min(1, abs(sin(a)) * 2.6), z]; });
    const levels = [[top, 1, 0], [lerp(top, bottom, 0.12), 1.035, 0.1], [lerp(top, bottom, 0.55), 1.02 - narrow, 0.5], [bottom, 1.02 - narrow * 0.8, 0.9], [bottom, 0, 1]];
    const mid = (z0 + z1) / 2;
    return sheet(32, levels.length - 1, (u, _, c, r) => { const [y, k, v] = levels[r]; const [x, z] = outline[c]; const p = [x0 * FOOT_X + x * k, y, mid + (z - mid) * k + lean * v]; return { pos: p, uv: [u, lerp(v0, v1, v)], skin: bootSkin(s, 0.05, p[2]) }; }, (p) => [p[0] - x0 * FOOT_X, (p[1] - 0.01) * 0.5, p[2] - mid]);
  };
  // A thin crimson welt, a black platform and a heel that narrows on its way down.
  const soles = [slab(-0.074, 0.0985, 0.0182, 0.0125, 0.01, 0, [0.02, 0.23]), slab(-0.001, 0.0965, 0.0132, 0.0, 0.05, 0.001, [0.27, 0.98]), slab(-0.073, -0.022, 0.0132, 0.0, 0.12, 0.002, [0.27, 0.98])];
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
  // A stone in silver closes the shirt where it opens. The vial hangs from it, on the lace.
  const skin = inBone(CHEST);
  const [silverFrom, smallFrom] = [silver.length, small.length];
  const stone = add(shirt.at(0, 1.144), [0, 0, 0.0170]);
  small.push({ ...dome(stone, unit([0, 0.12, 1]), [0, 1, 0], 0.0092, 0.0108, 0.0070, skin, SMALL.gloss) });
  silver.push(piping(steps(24, (t) => { const a = t * 2 * PI; return { at: add(stone, [cos(a) * 0.0098, sin(a) * 0.0114, 0.0004]), out: [0, 0, 1], skin }; }), 0.0018, 5));
  for (const [a, far] of [[0.35, 0.024], [PI - 0.35, 0.024], [-0.45, 0.019], [PI + 0.45, 0.019]]) silver.push(thorn(add(stone, [cos(a) * 0.010, sin(a) * 0.011, 0]), add(stone, [cos(a) * far, sin(a) * far * 1.2, -0.003]), 0.0021, [0, 0.003, 0.002], skin));
  const p = [0, 1.092, max(shirt.at(0, 1.080)[2], shirt.at(0, 1.110)[2]) + 0.0195];
  // The vial swings on its lace from under the stone.
  const dangles = swing({ bone, springs }, "Trim_Vial", CHEST, [add(stone, [0, -0.010, 0]), p], "charm", { walls: [[p, [0, 0, 1]]], hung: 1.12 })(skin);
  small.push(drop(p, unit([0, 1, -0.10]), [0, 0, 1], 0.0125, 0.042, dangles, SMALL.vial, 20, 16));
  const neck = add(p, [0, 0.0205, -0.0020]);
  silver.push(sheet(12, 6, (u, v, _, r) => { const [h, w] = [[0.0062, 0], [0.0062, 0.0036], [0.0036, 0.0050], [0.0012, 0.0036], [-0.0020, 0.0044], [-0.0060, 0.0050], [-0.0085, 0.0062]][r]; const a = u * 2 * PI; return { pos: add(neck, [cos(a) * w, h, sin(a) * w]), uv: [0.5, 0.5], skin: dangles }; }, (q) => sub(q, neck)));
  silver.push(piping(steps(14, (t) => { const y = lerp(stone[1] - 0.010, neck[1] + 0.006, t); return { at: [0, y, lerp(max(stone[2], shirt.at(0, y)[2] + 0.0185), neck[2], t ** 3)], out: [0, 0, 1], skin: dangles }; }), (r) => (r % 2 ? 0.0016 : 0.0009), 5));
  for (const p of [...silver.slice(silverFrom), ...small.slice(smallFrom)]) p.hung = 1.12;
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
  setDrop(DROP_AT, direction(-0.835), 0.0078, 0.026, chainDrop, 12, 10);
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
  for (const [t, x, y, wide] of [[0.22, -0.012, 0.026, 0.0032], [0.48, 0.003, 0.042, 0.0038], [0.76, 0.017, 0.026, 0.0032]]) {
    const [bx, by] = curve(BRANCH, t);
    const [a, b] = [on(bx, by, 0.006), on(bx + x, by + y, 0.0085)];
    silver.push(thorn(a.at, b.at, wide, mul(side, -x * 0.25), skin));
  }
  // Each drop swings from its claw.
  for (const [i, [x, y, wide, high]] of [[0.004, -0.024, 0.0132, 0.047], [-0.022, -0.010, 0.0078, 0.029], [0.029, -0.036, 0.0086, 0.033]].entries()) {
    const { at, n } = on(x, y, 0.0105);
    const front = unit([n[0], 0, n[2]]);
    const dangles = swing({ bone, springs }, `Charm_Temple${i}`, HEAD, [add(at, [0, high * 0.56, 0]), at], "charm", { walls: [[at, front]] });
    setDrop(at, front, wide, high, dangles(skin), 16, 14);
  }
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
const NIGHT = { base: "#4f424b", deep: "#33262f", ink: "#1f1219" };
const BLOOD = { base: "#c01b34", deep: "#7c1026", ink: "#33050f" };
/**
 * One lock of hair: one tone, one deeper tone with a hard edge in an S down its side, and at most two lines in `lines`: [x, from, to] each, thick in
 * their middle. `dye`: from where to where its end goes over into blood. `shade`: [from, to, side], the S.
 */
const lockColumn = (k, size, dye, lines, shade, colours = NIGHT, tongues) => {
  const w = size / 8;
  const x0 = k * w;
  const at = (x, y) => [x0 + x * w, y * size];
  const over = (id, a, b) => linearGradient(id, [[0, a], [dye[0], a], [lerp(...dye, 0.5), mixHex(a, b, 0.42)], [dye[1], b], [1, b]], `gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="${size}"`);
  const run = (side, x) => (side > 0 ? x : 1 - x);
  // The colour climbs along the strands, each to its own height: a level edge would be a sticker.
  const climbs = tongues?.length ? `<path d="M${at(0, 1)}${tongues.map((high, i) => { const n = tongues.length, x = (i + 0.5) / n; return `L${at(i / n, 0.985)}Q${at(x - 0.25 / n, lerp(0.985, high, 0.6))} ${at(x, high)}Q${at(x + 0.25 / n, lerp(0.985, high, 0.6))} ${at((i + 1) / n, 0.985)}`; }).join("")}L${at(1, 1)}Z" fill="${BLOOD.base}"/>` : "";
  return `<svg x="${x0}" y="0" width="${w}" height="${size}" viewBox="${x0} 0 ${w} ${size}"><defs>${over(`l${k}`, colours.base, BLOOD.base)}${over(`d${k}`, colours.deep, BLOOD.deep)}</defs><rect x="${x0}" width="${w}" height="${size}" fill="url(#l${k})"/>
    ${shade ? tone([0, 0.5, 1].map((f) => at(run(shade[2], 1.1), lerp(shade[0], shade[1], f))), steps(18, (f) => at(run(shade[2], 1.02 - 0.46 * smooth(0, 0.55, f) + 0.14 * f * sin(PI * 2.4 * f)), lerp(shade[0], shade[1], f))), `url(#d${k})`) : ""}${climbs}
    ${lines.map(([x, from, to, bend = 0.10]) => ink([at(x, from), at(x + bend, lerp(from, to, 0.5)), at(x + bend * 0.3, to)], w * 0.040, colours.ink, { root: from > 0.9 ? 1 : 0.05, tip: 0.02, belly: from > 0.9 ? 0.25 : 0.95 })).join("")}</svg>`;
};
const mixHex = (a, b, f) => `#${mix(rgb(a), rgb(b), f).map((x) => round(x).toString(16).padStart(2, "0")).join("")}`;
/** The dark side of a lock, that looks at her back. */
const UNDERSIDE = { base: "#3a2c35", deep: "#30242c", ink: "#1b1017" };
/** The light on one lock: two or three drops that lean with its fall, each [x, how far up or down, how long]; and one on what is still wet. */
const shineColumn = (k, size, ring, dye, high, ovals, narrow = 1) => {
  const w = size / 8;
  const dropAt = (x, y, rx, ry, colour) => `<path transform="translate(${f1((k + x) * w)} ${f1(y)}) rotate(14) scale(${f1(rx)} ${f1(ry)})" d="M.1 -1C.5 -.5 1 0 1 .42A1 .58 0 0 1 -1 .42C-1 0 -.4 -.5 .1 -1Z" fill="${colour}"/>`;
  return `<g filter="url(#soft)">${ovals.map(([x, y, long]) => dropAt(x, ring * size + y * high, w * 0.042 * narrow * (0.5 + 0.5 * long), high * long, "#9a8691")).join("")}${dye[1] < 1 ? dropAt(0.36, lerp(dye[1], 1, 0.1) * size, w * 0.030, high * 0.8, "#8a5a62") : ""}</g>`;
};
{
  const size = 2048;
  const black = `<defs><filter id="soft"><feGaussianBlur stdDeviation="2.2"/></filter></defs><rect width="${size}" height="${size}" fill="#000"/>`;
  const picture = (content) => png(sharp(svg(size, size, content)).removeAlpha());
  // [from where to where the end is dyed, the lines, the shade, the light]. The back: five locks to choose from and the long one of the front.
  const BACK = [
    [[0.72, 0.93], [[0.40, 0.16, 0.56], [0.40, 1, 0.74, -0.06]], [0.30, 1.0, 1], [[0.40, 0, 1], [0.52, 0.5, 0.55]]],
    [[0.74, 0.94], [[0.62, 0.20, 0.50, -0.10]], [0.36, 1.0, -1], [[0.46, 0.3, 0.8]]],
    [[0.73, 0.93], [[0.58, 0.14, 0.52, -0.12], [0.55, 1, 0.70, 0.08]], [0.28, 0.98, -1], [[0.54, -0.1, 1], [0.66, 0.5, 0.6], [0.40, 0.7, 0.4]]],
    [[0.74, 0.94], [[0.44, 0.24, 0.60, 0.12]], [0.34, 1.0, 1], [[0.50, 0.2, 0.7]]],
    [[0.72, 0.93], [[0.36, 0.18, 0.46], [0.50, 1, 0.76, 0.06]], [0.32, 1.0, 1], [[0.44, 0.1, 0.9], [0.56, 0.6, 0.5]]],
    [[0.72, 0.93], [[0.46, 1, 0.66, 0.06]], [0.36, 1.0, -1], [[0.44, 0.2, 0.8]]],
  ];
  paint.hairBack = await picture(`${BACK.map(([dye, lines, shade], k) => lockColumn(k, size, dye, lines, shade)).join("")}${lockColumn(6, size, [0.80, 0.98], [], null, UNDERSIDE)}${lockColumn(7, size, [0.70, 0.92], [[0.5, 1, 0.7]], null, { ...NIGHT, base: NIGHT.deep })}`);
  paint.hairBackLight = await picture(`${black}${BACK.map(([dye, , , ovals], k) => shineColumn(k, size, RING_V, dye, size * 0.017, ovals)).join("")}`);
  // The front: the locks before her ears.
  const FRONT = [, , , , [[1.2, 1.3], [[0.52, 0.12, 0.60, 0.10], [0.36, 0.42, 0.90, 0.08]], [0.40, 1.0, 1], [[0.52, 0.1, 0.9], [0.66, 0.5, 0.5]]], [[1.2, 1.3], [[0.44, 0.30, 0.86, 0.08]], [0.46, 1.0, -1], [[0.50, 0.3, 0.8]]]];
  paint.hairFront = await picture(`${FRONT.map(([dye, lines, shade, , tongues], k) => lockColumn(k, size, dye, lines, shade, NIGHT, tongues)).join("")}${lockColumn(6, size, [0.80, 0.98], [], null, UNDERSIDE)}`);
  paint.hairFrontLight = await picture(`${black}${FRONT.map(([dye, , , ovals], k) => shineColumn(k, size, RING_LOW, dye, size * 0.022, ovals)).join("")}`);
  Object.assign(paint, await fringePaint({
    wide: 0.92, low: CURTAIN.low, end: CURTAIN.hem, colours: { base: NIGHT.base, deep: NIGHT.deep, line: NIGHT.ink, light: "#a8949f" },
lines: [[-0.59, 0.10, 0.78, 1.0], [-0.46, 0.38, 1.02, 1.2], [-0.33, 0.12, 0.90, 1.1], [-0.20, 0.36, 1.14, 1.3], [-0.05, 0.10, 0.74, 1.0], [0.10, 0.32, 0.98, 1.1], [0.26, 0.10, 0.84, 1.0], [0.46, 0.12, 1.06, 1.1], [0.66, 0.02, 0.76, 1.0], [-0.26, 0.76, 1.18, 0.7], [0.20, 0.72, 1.14, 0.7]],
    ovals: [[-0.62, 0.50, 1.7, 4.6], [-0.36, 0.52, 1.2, 3.0], [-0.09, 0.53, 2.2, 5.6], [0.00, 0.49, 1.1, 2.8], [0.30, 0.52, 1.8, 4.6]],
  }));
  paint.drip = await png(sharp(svg(128, 256, `<rect width="128" height="256" fill="${BLOOD.base}"/><rect width="38" height="256" fill="${BLOOD.deep}"/><ellipse cx="78" cy="192" rx="9" ry="17" fill="#fff"/>`)).removeAlpha());
}

// ---- face
const SCALP = rgb(NIGHT.base);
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
// ---- skin of the body, and her stockings
const BODY_CROP = [0, 0.5, 0.5, 1];
/** Her nails, two columns of the picture: one colour each, for the sample has stars painted on them that would be scraps in hers. */
const nail = (x, y) => y > 0.79 && abs(abs(x - 0.5) - 0.1731) < 0.0166;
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
      // One tone, a little lighter in front; the light narrows at her knee, so that thigh and shin read as two.
      const turn = ((x > 0.5 ? x : 1 - x) - 0.818) / 0.24;
      const middle = abs(cos(turn * 2 * PI)) ** 1.6;
      const light = middle > 0.35 + 0.5 * Math.exp(-(((y - 0.708) / 0.022) ** 2));
      const satin = ((turn - 0.019) / 0.018) ** 2 + ((y - 0.607) / 0.066) ** 2 < 1;
      return [...rgb(satin ? "#79565d" : light ? "#60454e" : "#3c2b2e"), 255];
    }
    if (y > 0.775 && x > 0.355 && x < 0.645 && !(p[2] > p[0] && luma(p) > 0.3)) return [...(luma(p) < 0.6 ? SCALP : fair(p.slice(0, 3))), 255];
    if (y > 0.20 && y < 0.79 && x > 0.241 && x < 0.759 && !(y > 0.715 && (x < 0.32 || x > 0.68)) && !(y < 0.32 && abs(x - 0.5) < (y < 0.27 ? 0.15 : 0.09))) return [...rgb("#1d1719"), 255];
    if (nail(x, y)) return [...NAIL(0.58), 255];
    // Her arms and her trunk are one tone, as a drawing has them: the sample fades at the edges of its clothes in bands.
    if (y < 0.44) return [...mix(rgb("#fde8e0"), fair(p.slice(0, 3)), 0.12), 255];
    return [...fair(p.slice(0, 3)), 255];
  });
  const seam = (x) => `${line(`M${x} 990V2048`, DEEP, 13)}${line(`M${x} 990V2048`, CRIMSON, 8)}`;
  paint.body = await paintOver(await encode(image), 2048, 2048, [`<defs>${linearGradient("c", [[0, "#b9606c", 0.62], [0.55, "#cf8088", 0.36], [1, "#e0a0a4", 0]])}${soft("s", 13)}</defs><path d="M860 0H1190V170Q1110 250 1024 262Q940 250 860 170Z" fill="url(#c)" filter="url(#s)"/>${cleavage("#c98289", "#b9606c")}${kneeShade("#3c2b2e")}${seam(0.938 * 2048)}${seam(0.062 * 2048)}`]);
}

// ---- cloth
// Every cloth is one flat tone, one deeper tone with a hard edge for its folds, and a thin even line for a seam or a crease. Nothing shines.
// Her boots are of a colder black than her coat.
const HIDE = { base: "#2a2c39", deep: "#1b1c27", ink: "#0a0b12" };
const BLACK = { base: "#302a37", deep: "#211c28", ink: "#0d0910" };
const RED = { base: "#b81c34", deep: "#7f1128", ink: "#33050f" };
const WHITE = { base: "#f6f1ee", deep: "#cfc4d0", ink: "#5f4f5b" };
const THREAD = "#9a6bd0";
const PLUM = { base: "#7a3f96", deep: "#54286e", light: "#a56cc0", ink: "#210c30" };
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
      ${ink(onCoat([[0.31, 1.078], [0.49, 1.066], [0.80, 1.072], [1.18, 1.11]].map(([t, y]) => [s * t, y])), 53, BLACK.deep, { root: 0, belly: 1 })}
      ${ink(onCoat([[0.39, 1.128], [0.54, 1.14], [0.80, 1.143], [0.93, 1.135]].map(([t, y]) => [s * t, y])), 19, "#594357", { root: 0, belly: 1 })}
      ${pull(onCoat([[1.50, 1.150], [1.34, 1.138], [1.14, 1.142], [1.00, 1.152]].map(([t, y]) => [s * t, y])), 9, BLACK, s)}
      ${pull(onCoat([[0.98, 1.028], [1.10, 1.042], [1.30, 1.050]].map(([t, y]) => [s * t, y])), 7, BLACK, s)}${pull(onCoat([[0.62, 1.030], [0.70, 1.052], [0.74, 1.078]].map(([t, y]) => [s * t, y])), 6, BLACK, s)}
      ${seam(princess(s), 7, s)}${seam(sideSeam(s), 6, s)}${seam(backSeam(s), 7, s)}`)}
    ${seam([[TORSO_W - 5, 0], [TORSO_W - 5, 500], [TORSO_W - 5, TORSO_H]], 7)}${seam([[4, 0], [4, 500], [4, TORSO_H]], 7)}`), TORSO_W, TORSO_H, [`<path d="${opening}"/><path d="M${f1(X(-0.70))} -10H${f1(X(0.70))}V${f1(Y(1.252))}H${f1(X(-0.70))}Z"/>`, "dest-out"]);
  const c = TORSO_W / 2;
  const placket = X(0.060) - c;
  paint.shirt = await paintOver(await picture(TORSO_W, TORSO_H, `${all(TORSO_W, TORSO_H, WHITE.base)}
    ${both((s) => [0.115, 0.165, 0.215, 0.265].map((t, i) => `${tone([[X(s * t), 0], [X(s * t), TORSO_H]], [[X(s * (t + 0.018)), 0], [X(s * (t + 0.010)), TORSO_H]], WHITE.deep, 0.75)}${ink([[X(s * t), Y(1.15 - 0.01 * i)], [X(s * t), TORSO_H]], 4, WHITE.ink, { root: 0.2, tip: 0.8 })}`).join(""))}
    <rect x="${f1(c - placket)}" width="${f1(placket * 2)}" height="${TORSO_H}" fill="${WHITE.base}"/>${both((s) => `<path d="M${f1(c + s * placket)} 0V${TORSO_H}" stroke="${WHITE.ink}" stroke-width="3.6"/>`)}
    ${[1.090, 1.066, 1.042].map((y) => `<circle cx="${c + 2}" cy="${f1(Y(y) + 4)}" r="10" fill="${WHITE.deep}"/><circle cx="${c}" cy="${f1(Y(y))}" r="9.5" fill="${BLACK.deep}"/><circle cx="${c - 3}" cy="${f1(Y(y) - 3)}" r="2.8" fill="#fff"/>`).join("")}`), TORSO_W, TORSO_H, [`<path d="M${steps(24, (t) => { const theta = lerp(-VEE[0], VEE[0], t); return `${f1(X(theta))} ${f1(Y(veeAt(theta)))}`; }).join("L")}L${f1(X(VEE[0]))} -10H${f1(X(-VEE[0]))}Z"/>`, "dest-out"]);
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
  paint.plume = await picture(128, 256, `${all(128, 256, PLUM.base)}<path d="M0 0H128V96Q96 60 64 84Q30 60 0 110Z" fill="${PLUM.deep}"/><path d="M64 0Q60 130 66 236" stroke="${PLUM.ink}" stroke-width="4" fill="none"/><path d="M84 110Q98 170 78 230Q92 160 84 110Z" fill="${PLUM.light}"/>${[60, 100, 140, 180].map((y) => `<path d="M64 ${y}Q92 ${y + 14} 116 ${y + 44}M64 ${y}Q36 ${y + 14} 12 ${y + 44}" stroke="${PLUM.deep}" stroke-width="3" fill="none"/>`).join("")}`);
  paint.linen = await picture(512, 64, `${all(512, 64, BLACK.base)}<path d="M0 6H512M0 58H512" stroke="${PLUM.base}" stroke-width="7"/>`);
}
{
  const [W, H] = [2048, 512];
  const knot = (KNOT / (2 * PI) + 0.5) * W;
  const band = (k) => {
    const [y0, h] = [(k / WRAPS) * H, H / WRAPS];
    const y = (f) => y0 + f * h;
    const folds = [[1, 60, 430, 0.34, 0.62], [-1, 50, 520, 0.44, 0.68]].map(([s, a, b, f0, f1_]) => { const points = [[knot + s * a, y(f0)], [knot + s * lerp(a, b, 0.5), y(lerp(f0, f1_, 0.35) + 0.05)], [knot + s * (b + between(-70, 70)), y(f1_)]]; return [0, W, -W].map((d) => pull(points.map(([x, py]) => [x + d, py]), 9, RED, 0)).join(""); }).join("");
    return `<rect y="${f1(y0)}" width="${W}" height="${f1(h)}" fill="${RED.base}"/><path d="M0 ${f1(y0)}H${W}V${f1(y(0.2))}${Array.from({ length: 8 }, (_, i) => `Q${f1(W - (i + 0.5) * (W / 8))} ${f1(y(i % 2 ? 0.40 : 0.10))} ${f1(W - (i + 1) * (W / 8))} ${f1(y(0.2))}`).join("")}Z" fill="${RED.deep}"/>${folds}
      ${ink([[745, y(0.64)], [875, y(0.43)], [1120, y(0.41)]], 18, "#ee4253", { root: 0, belly: 1 })}`;
  };
  paint.sash = await picture(W, H, Array.from({ length: WRAPS }, (_, k) => band(k)).join(""));
  const strip = (x) => {
    const at = (u, v) => [x + u * 512, v * 1024];
    return [0, 1, 2].map((k) => `${tone([at(k / 2 - 0.02, 0), at(k / 2 - 0.08, 0.5), at(k / 2 - 0.13, 1)], [at(k / 2 + 0.02, 0), at(k / 2 + 0.03, 0.5), at(k / 2 + 0.05, 1)], RED.deep)}${ink([at(k / 2 + 0.01, 0), at(k / 2 + 0.03, 0.45), at(k / 2 + 0.045, 0.80)], 11, RED.ink, { root: 1, tip: 0.3 })}`).join("");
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
  const folds = [[0.02, 0.320, 0.12, 0.306, 0.21, 0.290], [-0.02, 0.334, -0.12, 0.346, -0.22, 0.362], [0.05, 0.190, 0.12, 0.222, 0.13, 0.262]];
  paint.sleeves = await picture(1024, 1024, `${all(1024, 1024, BLACK.base)}${wrap((d) => `${tone([[d - 190, 0], [d - 150, 512], [d - 170, 1024]], [[d + 190, 0], [d + 160, 512], [d + 190, 1024]], BLACK.deep)}${folds.map(([u0, o0, u1, o1, u2, o2], i) => pull([[u0, o0], [u1, o1], [u2, o2]].map(([u, o]) => [d + (u + 0.06) * 1024, V(o)]), 9, BLACK, i % 2 ? 1 : -1)).join("")}`)}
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
  paint.boots = await picture(1024, 1024, `${all(1024, 1024, HIDE.base)}
    ${[0, 1024].map((x) => tone([[x - 170, 0], [x - 120, V(5)], [x - 210, V(8)], [x - 260, 1024]], [[x + 170, 0], [x + 120, V(5)], [x + 210, V(8)], [x + 260, 1024]], HIDE.deep)).join("")}
    ${both((s) => { const x = (by) => 512 + s * by; return `${pull([[x(300), V(5.4)], [x(200), V(5.75)], [x(92), V(5.5)]], 11, HIDE, 0)}${pull([[x(330), V(6.3)], [x(220), V(6.55)], [x(110), V(6.2)]], 11, HIDE, 0)}
      ${seam([[x(62), 0], [x(58), V(4)], [x(62), V(7.6)], [x(20), V(8.2)]], 9)}${seam([[x(440), V(6.2)], [x(300), V(7.6)], [x(240), V(9.4)], [x(300), V(11)]], 9)}`; })}
    <rect x="462" width="100" height="${V(7.6)}" fill="${HIDE.deep}"/>
    ${eyelets.slice(0, -1).map((y, k) => `${lace(y, eyelets[k + 1], 1)}${lace(y, eyelets[k + 1], -1)}`).join("")}
    ${seam([[250, V(12.9)], [380, V(11.6)], [512, V(11.05)], [644, V(11.6)], [774, V(12.9)]], 11)}<ellipse cx="470" cy="${V(12.2)}" rx="26" ry="11" fill="#857b90"/>`);
  paint.soles = await picture(64, 256, `${all(64, 256, HIDE.deep)}<rect width="64" height="64" fill="${RED.base}"/>`);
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
  mouth: material("Mouth", "mouth", { made: "eye", alpha: "OPAQUE" }),
  iris: material("Iris", "eyes", { alpha: "BLEND", twoSided: false, shade: "#ffffff", queue: -2 }),
  shine: material("EyeHighlight", "eyes", { alpha: "BLEND", shade: "#ffffff", queue: -1 }),
  whites: material("EyeWhites", "lines", { twoSided: false, shade: "#e6d3dc", made: "eye" }),
  toon: material("Toon", "toon", { made: "lash", alpha: "BLEND", shade: "#ffffff" }),
  lids: material("LashAndBrow", "lines", { alpha: "BLEND", shade: "#ffffff" }),
  ears: material("Ears", "face", { ...SKIN, tint: "#fae6e1", shade: "#f0c9c5", outline: 0.0009 }),
  face: material("Face", "face", { ...SKIN, shade: "#f1d2d0", outline: 0.0011, outlineMap: "faceOutline", moods: "moods" }),
  body: material("Body", "body", { soft: 9, ...SKIN, alpha: "OPAQUE", outline: 0.0009 }),
  shirt: material("Shirt", "shirt", { ...PALE, outline: 0 }),
  linen: material("Linen", "linen", { ...CLOTH, alpha: "OPAQUE" }),
  lace: material("Lace", "lace", { airy: true, ...PALE, shade: "#d3c5d3", outline: 0 }),
  coat: material("Coat", "coat", { ...CLOTH, outline: 0 }),
  lapel: material("Lapels", "lapel", { ...CLOTH, alpha: "OPAQUE" }),
  trim: material("Trim", "trim", { ...CLOTH, alpha: "OPAQUE", twoSided: false }),
  shoulders: material("Shoulders", "shoulders", { ...CLOTH, alpha: "OPAQUE", twoSided: false }),
  collar: material("Collar", "collar", { ...CLOTH, alpha: "OPAQUE", twoSided: false }),
  plume: material("Plumes", "plume", { ...CLOTH, alpha: "OPAQUE", shade: "#9a7fb0", outlineColour: "#1b0a26" }),
  collarLining: material("CollarLining", "collarLining", { ...CRIMSON_CLOTH, alpha: "OPAQUE" }),
  panels: material("CoatSkirt", "panels", { ...CLOTH, alpha: "OPAQUE", twoSided: false }),
  lining: material("CoatLining", "lining", { ...CRIMSON_CLOTH, alpha: "OPAQUE", twoSided: false, behind: 0.050 }),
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
  fringe: material("Fringe", "fringe", { ...HAIR_LOOK, light: "fringeLight", alpha: "OPAQUE" }),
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
  const theta = Math.atan2(x, body.pos[v][2] - spineZ(y));
  return torsoOwn.has(body.pos[v].join()) && y > 0.96 && y < 1.245 && !(abs(theta) < VEE[0] + lerp(0.2, 0.9, smooth(1.20, 1.23, y)) && y > veeAt(theta) - 0.036);
};
const visibleBody = subset(body, (tri) => !tri.every(hidden));
const wear = (parts, name) => [parts].flat().map((p) => ({ ...p, material: name }));
const isHead = (p) => p.skin[0][0][0] === HEAD || p.skin[0][0][0].startsWith("Charm_Temple");
const meshes = [
  { name: "Face", parts: [
    ...faceAndEars(face.skin).flatMap((p, i) => wear(crop(p, SKIN_CROP), i ? "ears" : "face")), ...wear(face.white, "whites"), ...wear(face.iris, "iris"), ...wear(face.shine, "shine"), ...wear([face.mouth, face.teeth, face.under], "mouth"),
    ...wear(Object.entries(face).filter(([key]) => key.startsWith("lid")).map(([, p]) => p), "lids"), ...wear(toon, "toon"),
  ] },
  { name: "Body", parts: [
    ...wear(crop(visibleBody, BODY_CROP), "body"), ...wear(shirtFront, "shirt"), ...wear([band], "linen"), ...wear([...jabot, ...laceCuffs, hemLace, ...stops], "lace"), ...wear(coat.part, "coat"), ...wear(plumes, "plume"), ...wear(collar.outer, "collar"), ...wear(collar.inner, "collarLining"),
    ...wear(lapels, "lapel"), ...wear(underLapels.map((p) => ({ ...p, uv: p.uv.map(([u, v]) => [0.54 + 0.06 * u, 0.64 + 0.32 * v]) })), "lining"), ...wear(panels.map((p) => p.outer), "panels"), ...wear(facing, "panels"), ...wear(linings, "lining"), ...wear(under, "under"), ...wear(sash, "sash"), ...wear(tails, "tails"), ...wear(petals, "petal"),
    ...wear(sleeves, "sleeves"), ...wear(caps, "shoulders"), ...wear([...cuffs.map((c) => ({ ...c, uv: c.uv.map(([u, v]) => [u, 1 - v]) })), ...boots.map((b) => b.cuff)], "trim"), ...wear([...underCaps, ...cuffLinings, ...boots.map((b) => b.lining)], "collarLining"),
    ...wear(boots.map((b) => b.outer), "boots"), ...wear(boots.flatMap((b) => b.straps), "boots"), ...wear(boots.flatMap((b) => b.soles), "soles"), ...wear(pipes, "pipes"), ...wear(silver.filter((p) => !isHead(p)), "silver"), ...wear(small.filter((p) => !isHead(p)), "small"),
  ] },
  { name: "Hair", parts: [
    ...wear(hair.back, "hairBack"), ...wear(hair.curtain, "fringe"), ...wear(hair.front, "hairFront"),
    ...wear(drips, "drips"), ...wear(silver.filter(isHead), "silver"), ...wear(small.filter(isHead), "small"),
  ] },
];
topHair({ bones, springs, head: HEAD, onHead: (theta, y) => onHead(theta, (y - SKULL[1]) / HAIR.up > 0 ? Math.asin(clamp((y - SKULL[1]) / HAIR.up)) : (y - SKULL[1]) / HAIR.up, 0.006), heights: [1.500, 1.460, 1.415, 1.365], middle: SKULL[2], parts: meshes.find((m) => m.name === "Hair").parts, mine: (name) => /^(Hair|Charm)_/.test(name) });
const shaped = figure({ hips: 1.14, thighs: 1.15, calves: 1.12, ankles: 0.88, knees: 0.96, waist: 0.875, bust: 0.043, spread: 0.009, arm: bareArm });
for (const m of meshes) if (m.name === "Body") m.parts = shaped(m.parts);
const head = crown({ high: 0.90, wide: 0.90, size: 0.96, full: 0.026 });
for (const m of meshes) if (/Face|Hair|Body/.test(m.name)) m.parts = head.parts(m.name, m.parts);
for (const [name, b] of bones) if (name.startsWith("Hair") || name.startsWith("A_J_Sec_Hair") || /^J_Adj_[LR]_FaceEye/.test(name)) b.at = head.point(b.at);
// What swings goes with its mesh: the drops on her temple with her hair, the rest with her body.
carry(springs, bones, (at, hung, node) => (node.startsWith("Charm_Temple") ? head.point(at) : shaped([{ pos: [at], hung }])[0].pos[0]));
const [form] = head.parts("Body", shaped([body]));
writeVrm(output, {
  form,
  name: "Carmim", version: "1.0", generator: "pi-avatar build-carmim", from: B, bones, springs, meshes, shared, paint, targetNames, follows,
  // Her magic is of blood, not of ice; and her hanging arms open this far, in radians, so that her hands stay out of the skirt. She waits with a hand on her waist.
  extras: { magic: "blood", arms_open: 0.1, stance: "idle_waist" },
  // Nothing covers her knees when she draws them up: a broader kneecap ends them, without a knob on top.
  kneeBlunt: 0.028,
});
