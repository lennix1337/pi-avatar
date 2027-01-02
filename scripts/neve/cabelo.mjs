// Neve's hair: over her head it is one smooth cap, cut into a few broad pieces that touch each other down to her waist. Only there do
// they part, and each ends in a curved point. A few thin ones leave the shape. No lock begins at the crown: there it would stand off as a
// strip. The paint is flat; the inside is a lilac grey.
import { followers, layers } from "../locks.mjs";
import { add, along, clamp, cross, curve, dice, dot, finish, late, lateOf, lerp, mixSkins, mul, sheet, smooth, strand, sub, svg, unit } from "../pano.mjs";
import { ink } from "../enfeites.mjs";
import { fringe, fringePaint } from "../franja.mjs";
import { linearGradient, png, sharp } from "../vroid.mjs";

const { PI, sin, cos, hypot, min, max, floor, sqrt, abs, sign } = Math;
const random = dice(23);
const about = (x, by) => x + (random() * 2 - 1) * by;

export const HEAD = "J_Bip_C_Head";
export const SKULL = [0, 1.412, -0.022];
const SIDE = 0.106, UP = 0.127, FRONT = 0.123, BACK = 0.128;
/** A point of her hair on the head: `theta` around from the front to her left, `rise` from the ears to the crown, both in radians. */
export const onHead = (theta, rise, lift = 0) => {
  const [x, y, z] = [sin(theta) * cos(rise), sin(rise), cos(theta) * cos(rise)];
  const p = [SIDE * x, UP * y, (z > 0 ? FRONT : BACK) * z];
  return add(SKULL, add(p, mul(unit([x / SIDE, y / UP, z / FRONT]), lift)));
};
const outOf = (p) => { const y = max(0, p[1] - SKULL[1]); return unit([p[0] / SIDE ** 2, y / UP ** 2, (p[2] - SKULL[2]) / FRONT ** 2]); };

// ---------------------------------------------------------------- one lock
// The picture has eight columns: five of the outside, two of the inside and one for thin locks.
const COLUMNS = 8;
const COLUMN = (k) => [k / COLUMNS + 0.003, 0.002, (k + 1) / COLUMNS - 0.003, 0.998];
const outside = (k) => COLUMN(k % 5);
const within = (k) => COLUMN(5 + (k % 2));
const FINE = COLUMN(7);
/** Her fringe, for `fringe` and `fringePaint`. */
const CURTAIN = {
  slits: [[-0.90, 0, 0], [-0.66, 0.026, 0.0034], [-0.27, 0.030, 0.0046], [0.10, 0.020, 0.0030], [0.41, 0.034, 0.0050], [0.67, 0.024, 0.0030], [0.90, 0, 0]],
  ends: [[0.02, -1], [0.03, -0.5], [-0.01, -0.4], [0.045, 0.3], [0.0, 0.5], [0.03, 1]],
  // Round over her brows, and at her temples it comes down and becomes the lock beside her face.
  sweep: (theta) => 0.14 * smooth(0.86, 0.2, abs(theta)),
  round: 0.115, hem: (theta) => -0.015 - 0.16 * (theta + 0.15) ** 2 - 0.36 * smooth(0.46, 0.92, abs(theta)) ** 1.5, low: -0.62, clear: true,
};
/** The height where the light lies on her head, and where the picture has it. */
const BAND = SKULL[1] + UP * sin(0.60);
const BAND_AT = 0.2;

/**
 * `line`: points from root to tip. `wide`: half its width at the widest. `root`: how much of that it has at the root; `full`: where it is
 * widest; `taper`: 1 ends in a straight point, less in a fuller one. `thick`: the height of its back. `lie(p)`: moves a point off her body.
 * `loose(at)`: for a lock with bones of its own, gives its skin from the line it lies on.
 */
function lock({ line, wide, root = 0.45, full = 0.42, taper = 0.85, thick = wide * 0.34, rows: few = 24, columns = 5, box, inner = within(0), skin, lie = (p) => p, twist = 0, band = true, wrap = 0.11, tip = 1, loose }) {
  const rows = few * 2;
  // Even steps along the line.
  let fine = Array.from({ length: 161 }, (_, i) => curve(line, i / 160));
  for (let pass = 0; pass < 40; pass++) fine = fine.map((p, i) => (i && i < 160 ? mul(add(add(fine[i - 1], fine[i + 1]), mul(p, 2)), 0.25) : p));
  const long = [0];
  for (let i = 1; i < fine.length; i++) long.push(long[i - 1] + hypot(...sub(fine[i], fine[i - 1])));
  const at = (v) => { const want = clamp(v) * long.at(-1); const i = clamp(long.findLastIndex((l) => l <= want), 0, 159); const f = (want - long[i]) / (long[i + 1] - long[i] || 1); return fine[i].map((x, k) => lerp(x, fine[i + 1][k], f)); };
  let lit = 0;
  if (band) while (lit < 0.9 && (at(lit)[1] > BAND)) lit += 0.004;
  const shine = band ? lit + about(0, 0.012) * (0.2 / long.at(-1)) : 0;
  const down = (v) => (band ? (v < shine ? (BAND_AT * v) / shine : lerp(BAND_AT, tip, (v - shine) / (1 - shine))) : lerp(0.3, tip, v));
  const width = (v) => wide * (v < full ? lerp(root, 1, smooth(0, full, v)) : max(0.02, cos((((v - full) / (1 - full)) * PI) / 2)) ** taper);

  // The head is round and the fall nearly straight: the rows stand closer on the head.
  const crownPart = clamp(fine.findIndex((p) => p[1] < SKULL[1]) / 160, 0, 1) && long[fine.findIndex((p) => p[1] < SKULL[1])] / long.at(-1);
  const onTop = crownPart > 0.02 ? Math.round(rows * max(crownPart, min(0.42, crownPart * 2))) : 0;
  const step = (r) => (onTop && onTop < rows ? (r <= onTop ? (crownPart * r) / onTop : lerp(crownPart, 1, (r - onTop) / (rows - onTop))) : r / rows);
  let centres = Array.from({ length: rows + 1 }, (_, r) => at(step(r)));
  const moved = centres.map((p) => sub(lie(p), p));
  for (let pass = 0; pass < 4; pass++) for (let i = 1; i < moved.length - 1; i++) moved[i] = mul(add(add(moved[i - 1], moved[i + 1]), mul(moved[i], 2)), 0.25);
  centres = centres.map((p, i) => add(p, moved[i]));
  const part = { pos: [], uv: [], skin: [], idx: [] };
  const heads = [];
  const around = [...Array.from({ length: columns + 1 }, (_, c) => [c / columns, 1]), ...[1, 0.5, 0].map((u) => [u, -1])];
  for (let r = 0; r <= rows; r++) {
    const v = step(r);
    const p = centres[r];
    const way = unit(sub(centres[min(r + 1, rows)], centres[max(r - 1, 0)]));
    let out = outOf(p);
    out = unit(sub(out, mul(way, dot(out, way))));
    const turn = twist * v * v;
    const flat = cross(way, out);
    const side = add(mul(flat, cos(turn)), mul(out, sin(turn)));
    const up = cross(side, way);
    const w = width(v);
    const height = thick * (w / wide) ** 0.8 * smooth(-0.1, 0.25, v);
    around.forEach(([u, face], c) => {
      const x = u * 2 - 1;
      const ridge = sqrt(max(0, 1 - x * x));
      // Wide locks bend around her.
      const bend = -((x * w) ** 2) / (2 * wrap);
      part.pos.push(add(p, add(mul(side, x * w), mul(up, bend + (face > 0 ? height * ridge : -0.22 * height * ridge)))));
      const area = face > 0 ? box : inner;
      part.uv.push([lerp(area[0], area[2], u), lerp(area[1], area[3], down(v))]);
      part.skin.push(null);
      heads.push(face > 0 ? out : mul(out, -0.4));
    });
  }
  const n = around.length;
  for (let r = 0; r < rows; r++) for (let c = 0; c < n - 1; c++) {
    if (c === columns) continue;
    const i = r * n + c;
    part.idx.push(i, i + n, i + 1, i + 1, i + n, i + n + 1);
  }
  finish(part, (_, i) => heads[i]);
  // Light rolls over the whole head and only then over each lock.
  part.nor = part.nor.map((m, i) => unit(add(mul(m, 0.42), mul(heads[i], 0.58))));
  const wears = loose ? loose(at) : skin;
  part.skin = part.pos.map((p, i) => wears(p, step(floor(i / n))));
  return part;
}

// ---------------------------------------------------------------- one broad piece
/**
 * `at(u, v)`: the surface it lies on, across and from its root to its tip; pieces with a common border touch there. `body(v)`: how far its
 * middle stands out. `free(v)`: 0 where it touches its neighbours, 1 where it hangs alone and its border is drawn. `skin(point, v)`.
 */
function piece({ at, body, free, box, inner, skin, rows: few = 34, columns = 7, press = (p) => p }) {
  // A border of straight steps longer than a few millimetres is seen as one when it bends.
  const rows = Math.round(few * 2.8);
  const grid = Array.from({ length: rows + 1 }, (_, r) => Array.from({ length: columns + 1 }, (_, c) => press(at(c / columns, r / rows))));
  const middle = grid.map((row) => mul(row.reduce(add), 1 / (columns + 1)));
  const shine = clamp(middle.findIndex((p) => p[1] < BAND) / rows, 0.02, 0.9);
  const down = (v) => (v < shine ? (BAND_AT * v) / shine : lerp(BAND_AT, 1, (v - shine) / (1 - shine)));
  const side = (deep) => {
    const part = { pos: [], uv: [], skin: [], idx: [] };
    const area = deep ? inner : box;
    grid.forEach((row, r) => row.forEach((p, c) => {
      const [u, v] = [c / columns, r / rows];
      const round = body(v) * sqrt(max(0, 1 - (2 * u - 1) ** 2));
      part.pos.push(add(p, mul(outOf(p), deep ? -0.15 * round : round)));
      part.uv.push([lerp(area[0], area[2], u), lerp(area[1], area[3], down(v))]);
      part.skin.push(skin(p, v));
      if (r < rows && c < columns) { const k = r * (columns + 1) + c; part.idx.push(k, k + columns + 1, k + 1, k + 1, k + columns + 1, k + columns + 2); }
    }));
    return part;
  };
  const front = finish(side(false), outOf);
  front.nor = front.nor.map((n, i) => unit(add(mul(n, 0.35), mul(outOf(front.pos[i]), 0.65))));
  const back = finish(side(true), (p) => mul(outOf(p), -1));
  // Where it hangs alone its border looks outwards, so that the drawn line goes around it.
  back.nor = back.nor.map((n, i) => {
    const [r, c] = [floor(i / (columns + 1)), i % (columns + 1)];
    const alone = free(r / rows);
    if (!alone || (c && c < columns && r < rows)) return n;
    const away = sub(back.pos[i], r === rows ? middle[rows - 1] : middle[r]);
    return unit(add(mul(n, 1 - 0.8 * alone), mul(unit(away), alone)));
  });
  return [front, back];
}

// ---------------------------------------------------------------- the whole head
/** `bone(name, parent, at)` and `springs` take her chains; `lie(p, gap)` moves a point off her body. `hangs(p)` is the skin of what hangs down the middle of her back. */
export function hair({ bone, springs, lie }) {
  const front = [], back = [], inner = [], linings = [];
  const lates = new Set();
  const chain = (names, places, joint, group = "Hair") => {
    names.forEach((name, k) => bone(name, k ? names[k - 1] : HEAD, places[k]));
    if (group === "HairBack") names.slice(0, -1).forEach((name, k) => { bone(lateOf(name), name, places[k]); lates.add(lateOf(name)); followers(bone, name, places[k]); });
    springs.push({ name: group, colliderGroups: ["upper"], joints: names.map((node, k) => (k === names.length - 1 ? { node } : { node, ...joint, hitRadius: lerp(joint.hitRadius, joint.tipRadius ?? joint.hitRadius, k / (names.length - 1)), tipRadius: undefined })) });
    return (y) => strand(names, places.map((p) => p[1]), y, HEAD);
  };

  /**
   * Bones for one loose lock, from where it leaves the others (`from`, 0..1) to its tip, softer towards the tip.
   */
  let count = 0;
  const looseFrom = (from, joints = 5, { stiffness = 0.75, gravity = 0.10, radius = 0.018, group = "Hair" } = {}) => (at) => {
    const id = count++;
    const places = Array.from({ length: joints }, (_, k) => lerp(from, 0.98, k / (joints - 1)));
    const names = places.map((v, k) => bone(`Hair_Loose${id}_${k}`, k ? `Hair_Loose${id}_${k - 1}` : HEAD, at(v)));
    springs.push({ name: group, colliderGroups: ["upper"], joints: names.map((node, k) => (k === joints - 1 ? { node } : { node, hitRadius: radius, stiffness: stiffness * (1 - 0.6 * (k / (joints - 1))), gravityPower: gravity, gravityDir: [0, -1, 0], dragForce: 0.36 })) });
    // Weights go by the place along the lock; `strand` counts downwards.
    return (_, v) => strand(names, places.map((x) => -x), -v, HEAD);
  };

  // ---- behind: x and z of her long hair at each height; `s` runs from -1, behind her right ear, to 1
  const REACH = [[0.64, 0.196], [0.74, 0.218], [0.84, 0.226], [0.94, 0.220], [1.04, 0.200], [1.14, 0.168], [1.24, 0.131], [1.32, 0.106], [1.40, 0.099]];
  // It falls from the back of her head as a plumb line does, lies on her shoulder blades and on the bow at her waist, and goes over her skirt.
  const DEPTH = [[0.64, -0.262], [0.74, -0.226], [0.84, -0.176], [0.94, -0.136], [1.04, -0.122], [1.14, -0.112], [1.24, -0.124], [1.32, -0.142], [1.40, -0.150]];
  const FORWARD = [[0.64, 0.060], [0.84, 0.062], [1.04, 0.055], [1.16, 0.044], [1.24, 0.062], [1.32, 0.070], [1.40, 0.066]];
  const behind = (s, y, lift = 0) => {
    const p = [along(REACH, y) * sin(s * 1.32) / sin(1.32), y, along(DEPTH, y) + along(FORWARD, y) * (1 - cos(s * 1.32)) / (1 - cos(1.32))];
    // Below her ear it comes forward and covers her neck.
    p[2] += 0.040 * smooth(0.72, 1.14, abs(s)) * smooth(1.350, 1.305, y) * smooth(1.250, 1.295, y);
    return add(p, mul(unit([p[0], 0, p[2] + 0.02]), lift));
  };
  const JOINT = { hitRadius: 0.026, tipRadius: 0.046, stiffness: 0.85, gravityPower: 0.16, gravityDir: [0, -1, 0], dragForce: 0.4 };
  const HEIGHTS = [1.350, 1.262, 1.165, 1.050, 0.925, 0.795, 0.663];
  // Seven chains from one side of her to the other: her back hair is one sheet over them, and each lock follows its own once it leaves the rest.
  const ACROSS = [-0.98, -0.66, -0.33, 0, 0.33, 0.66, 0.98];
  const chains = ACROSS.map((s, n) => chain(s ? HEIGHTS.map((_, k) => `Hair_Back${n}_${k}`) : [...[1, 2, 3, 4, 5, 6].map((k) => `J_Sec_Hair${k}_05`), "J_Sec_Hair6_05_end"], HEIGHTS.map((y) => behind(s, y)), { ...JOINT, stiffness: JOINT.stiffness * [0.92, 1.08, 0.97, 1, 1.06, 0.93, 1.05][n], }, "HairBack"));
  const between = (s, y) => { const x = clamp((s - ACROSS[0]) / (ACROSS[6] - ACROSS[0])) * 6; const i = min(floor(x), 5); return [[chains[i](y), 1 - (x - i) + 1e-6], [chains[i + 1](y), x - i + 1e-6]]; };
  const backSkin = (s) => (p) => mixSkins(between(s, p[1]));
  /** Where it still touches the next one it goes with it; a loose end goes with the middle `s` of its own lock. */
  const lockSkin = (s, free, much = 0) => (p, v) => {
    const own = Math.asin(clamp((p[0] / along(REACH, p[1])) * sin(1.32), -0.99, 0.99)) / 1.32;
    const skin = mixSkins(between(lerp(own, s, free(v)), p[1]));
    return much ? late(skin, much * smooth(1.30, 1.10, p[1]), lates) : skin;
  };

  /** From the crown over the head, then down her back. `wave`: how far it swings to the sides; `phase`: where. */
  const longLine = (s, end, { lift = 0, wave = 0.012, phase = 0, from = 1.5, flick = 0 }) => {
    const theta = s < 0 ? s * -1.36 - PI : PI - s * 1.36;
    const head = [from, 1.2, 0.88, 0.55, 0.22].filter((r) => r <= from).map((rise) => {
      // What passes by an ear goes behind it.
      const tuck = max(0, 1.88 - abs(theta)) * smooth(0.80, 0.26, rise);
      return onHead(theta + sign(theta) * tuck, rise, lift * smooth(1.5, 0.9, rise));
    });
    const steps = max(4, Math.round((1.36 - end) / 0.075));
    const fall = Array.from({ length: steps + 1 }, (_, i) => {
      const y = lerp(1.36, end, i / steps);
      const p = behind(s, y, lift + flick * smooth(0.7, 1, i / steps));
      const sway = wave * smooth(1.34, 1.0, y) * sin((1.36 - y) * 11 + phase);
      const turn = 0.040 * smooth(0.72, 1, i / steps) * (sin(phase * 3 + s * 9) > 0 ? 1 : -1);
      return add(p, mul(unit([-(p[2] + 0.02), 0, p[0]]), sway + turn));
    });
    return [...head, ...fall];
  };

  {
    // Under everything a cap closes what the locks leave open: hair over her ears, the inner colour behind her neck.
    back.push({ ...sheet(96, 10, (u, v) => {
      const theta = (u - 0.5) * 2 * PI;
      const low = along([[0, 0.44], [0.9, 0.24], [1.05, -0.22], [1.25, -0.56], [1.48, -0.32], [1.58, -0.20], [1.64, -0.12], [1.69, -0.04], [1.75, -0.62], [2.05, -0.62], [PI, -0.6]], abs(theta));
      const rise = lerp(PI / 2, low, v);
      // Before her ear it lies over the bone of her temple.
      const temple = smooth(0.95, 1.10, abs(theta)) * smooth(1.72, 1.64, abs(theta)) * smooth(0.6, 0.2, rise);
      const p = onHead(theta, rise, lerp(-0.004, 0.0065, max(smooth(1.36, 1.46, rise), temple)));
      return { pos: p, uv: [lerp(4.92, 5.08, smooth(1.9, 2.1, abs(theta)) * smooth(0.5, 0.7, v)) / COLUMNS, 0.3], skin: [[HEAD, 1]] };
    }, (p) => sub(p, SKULL)), lilac: true, still: true });

    // Lines from her crown to the ends, close enough to bend a surface over them.
    const [LINES, EDGE, END] = [40, 1.24, 0.66];
    const lines = Array.from({ length: LINES + 1 }, (_, i) => {
      const s = lerp(-EDGE, EDGE, i / LINES);
      const points = longLine(s, END, { lift: 0.004, wave: 0.030, phase: s * 1.6, flick: 0.020 });
      let fine = Array.from({ length: 121 }, (_, k) => curve(points, k / 120));
      for (let pass = 0; pass < 24; pass++) fine = fine.map((p, k) => (k && k < 120 ? mul(add(add(fine[k - 1], fine[k + 1]), mul(p, 2)), 0.25) : p));
      return fine;
    });
    const over = (s, t) => {
      const [x, y] = [clamp((s + EDGE) / (2 * EDGE)) * LINES, clamp(t) * 120];
      const [i, k] = [min(floor(x), LINES - 1), min(floor(y), 119)];
      return [0, 1, 2].map((d) => lerp(lerp(lines[i][k][d], lines[i + 1][k][d], x - i), lerp(lines[i][k + 1][d], lines[i + 1][k + 1][d], x - i), y - k));
    };
    // [from, to, height of its tip, where it begins to part, how far the tip turns]
    const BROAD = [[-1.16, -0.80, 0.90, 0.62, -0.12], [-0.80, -0.47, 0.76, 0.54, -0.17], [-0.47, -0.15, 0.68, 0.58, 0.15], [-0.15, 0.19, 0.78, 0.54, -0.16], [0.19, 0.52, 0.67, 0.57, 0.17], [0.52, 0.83, 0.80, 0.52, 0.16], [0.83, 1.16, 0.87, 0.60, 0.13]];
    BROAD.forEach(([from, to, tip, part, turn], i) => {
      const middle = (from + to) / 2;
      const end = clamp(lines[Math.round(((middle + EDGE) / (2 * EDGE)) * LINES)].findIndex((p) => p[1] < tip) / 120, 0.5, 1);
      const half = (v) => ((to - from) / 2) * (v < part ? 1 : max(0.012, 1 - ((v - part) / (1 - part)) ** 1.45));
      back.push(...piece({
        // Every second one lies a little lower and under its neighbours, so that no gap opens between them.
        at: (u, v) => { const p = over(middle + turn * smooth(part, 1.05, v) ** 1.6 + (2 * u - 1) * half(v) * 1.05, end * v ** 1.12); return i % 2 ? add(p, mul(outOf(p), -0.0012)) : p; },
        body: (v) => (0.0004 + 0.0085 * smooth(0.30, 0.75, v)) * (half(v) / half(0)) ** 0.7, free: (v) => smooth(part - 0.03, part + 0.06, v),
        box: outside(i * 2), inner: within(i), skin: lockSkin(middle, (v) => smooth(part - 0.10, part + 0.15, v)),
      }));
      // It ends in two points: a smaller lock leaves it at one side, shorter or longer, and comes after it when she moves.
      {
        const m = i % 2 ? 1 : -1;
        const more = [0.075, -0.045, 0.100, 0.065, -0.040, 0.090, 0.060][i];
        const mine = middle + m * ((to - from) / 2) * 0.50;
        const wide = ((to - from) / 2) * (0.52 + 0.06 * (i % 3));
        const last = clamp(lines[Math.round(clamp((mine + EDGE) / (2 * EDGE)) * LINES)].findIndex((p) => p[1] < tip + more) / 120, 0.5, 1);
        const thin = (v) => wide * lerp(0.02, 1, smooth(0, 0.32, v)) * (v < 0.52 ? 1 : max(0.012, 1 - ((v - 0.52) / 0.48) ** 1.3));
        back.push(...piece({
          at: (u, v) => { const p = over(mine + (m * 0.11 + turn * 0.4) * smooth(0.5, 1.05, v) ** 1.6 + (2 * u - 1) * thin(v), last * lerp(0.30, 1, v)); return add(p, mul(outOf(p), -0.0022 - 0.0060 * (1 - smooth(0.05, 0.42, v)))); },
          body: (v) => 0.0055 * smooth(0.10, 0.5, v) * (thin(v) / wide) ** 0.7, free: (v) => smooth(0.40, 0.55, v), box: outside(i * 2 + 1), inner: within(i), skin: lockSkin(mine, (v) => smooth(0.4, 0.7, v), 0.55), rows: 28, columns: 6,
        }));
      }
      // At her sides a few small locks leave the shape in one long curve, the last of all to arrive: full to near their ends, for a needle weighs nothing.
      if (abs(middle) > 0.45) {
        const m = middle < 0 ? -1 : 1;
        const mine = clamp(middle + m * (0.12 + 0.04 * (i % 3)), -1.16, 1.16);
        const last = clamp(lines[Math.round(((mine + EDGE) / (2 * EDGE)) * LINES)].findIndex((p) => p[1] < tip + 0.060 * (i % 3) - 0.03) / 120, 0.5, 1);
        const thin = (v) => (0.036 + 0.006 * (i % 2)) * lerp(0.02, 1, smooth(0, 0.3, v)) * (v < 0.60 ? 1 : max(0.03, 1 - ((v - 0.60) / 0.40) ** 1.5));
        back.push(...piece({
          at: (u, v) => { const p = over(mine + m * (0.12 + 0.05 * (i % 3)) * smooth(0.40, 1.05, v) ** 1.5 + (2 * u - 1) * thin(v), last * lerp(0.34, 1, v)); return add(p, mul(outOf(p), 0.003 * smooth(0.1, 0.4, v) + 0.018 * smooth(0.5, 1, v) ** 1.5 - 0.008 * (1 - smooth(0.05, 0.42, v)))); },
          body: (v) => 0.0024 * smooth(0, 0.2, v) * smooth(1, 0.7, v), free: (v) => smooth(0.10, 0.25, v), box: FINE, inner: FINE, skin: lockSkin(mine, () => 1, 0.8), rows: 28, columns: 3,
        }));
      }
    });
    layers({ back, guides: chains, surface: over, away: outOf, paint: outside, fine: FINE, hems: BROAD.map((piece) => piece[2]), count: 8 });
    /** What is inside stays inside: this far under the broad pieces, towards her back. */
    const inside = (gap) => (p) => { const s = Math.asin(clamp((p[0] / along(REACH, p[1])) * sin(1.32), -0.97, 0.97)) / 1.32, k = smooth(1.36, 1.26, p[1]); return [p[0], p[1], lerp(p[2], max(p[2], behind(s, p[1])[2] + gap), k)]; };
    // The inside, seen between the ends of the broad pieces and from the front on both sides of her.
    const INNER = 5;
    for (let i = 0; i < INNER; i++) {
      const s = lerp(-0.68, 0.68, i / (INNER - 1));
      const lining = lock({ line: longLine(s, 0.765 + 0.07 * abs(s) + [0, 0.05, 0.02][i % 3], { lift: -0.024, from: 0.60, wave: 0.014, phase: s * 1.6 + 0.6 }), wide: 0.064, full: 0.52, root: 0.7, taper: 1.1, rows: 20, columns: 3, box: within(i), inner: within(i + 1), skin: lockSkin(s, () => 1), thick: 0.007, band: false });
      lining.pos = lining.pos.map(inside(0.014));
      linings.push(lining);
    }
    // Behind each ear one more piece closes the side of her neck. Its border is one curve from her ear to her shoulder.
    for (const m of [1, -1]) {
      const [border, behindIt] = [
        [[0.099, 1.440, -0.066], [0.100, 1.395, -0.055], [0.0995, 1.360, -0.047], [0.0985, 1.335, -0.031], [0.0985, 1.310, -0.013], [0.1000, 1.284, -0.015], [0.1060, 1.254, -0.043], [0.1200, 1.215, -0.076], [0.1440, 1.155, -0.096], [0.1680, 1.090, -0.110], [0.1880, 1.030, -0.128], [0.2060, 0.970, -0.160]],
        [1.440, 1.395, 1.360, 1.335, 1.310, 1.284, 1.254, 1.215, 1.155, 1.090, 1.030, 0.970].map((y) => { const p = behind(0.50, y, -0.010); return y > 0.98 ? p : [0.204, y, -0.164]; }),
      ].map((points) => (t) => curve(points, t));
      linings.push(...piece({
        // It ends in a point: when her hair flies, its end is seen.
        at: (u, v) => { const w = u * (1 - 0.97 * smooth(0.58, 1, v) ** 1.3) + 0.45 * smooth(0.58, 1, v) ** 1.3; const p = add(mul(border(v), 1 - w), mul(behindIt(v), w)); return inside(0.012)([m * p[0], p[1], p[2]]); },
        body: (v) => 0.004 * smooth(0, 0.2, v) * smooth(1, 0.8, v), free: () => 1, box: within(m > 0 ? 0 : 1), inner: within(0), skin: lockSkin(m * 0.9, () => 1), // on one chain: held by two it would be a wing between them when she spins
       
        rows: 30, columns: 8,
      }));
    }
  }

  // ---- beside her face: over the temple, before the ear, past the shoulder and onto her chest
  const beside = { names: { 1: "02", "-1": "06" } };
  for (const m of [1, -1]) {
    const c = beside.names[m];
    const NAMES = [1, 2, 3].map((k) => `A_J_Sec_Hair${k}_${c}`).concat([4, 5].map((k) => `Hair_Front${c}_${k}`), `A_J_Sec_Hair3_${c}_end`);
    // One piece from her crown to her chest. Its front border lies along her cheek, the other goes past her ear: from the side her eye and her
    // ear both stay free.
    const over = (theta, list) => [...[1.5, 1.2, 0.9, 0.6].map((rise) => onHead(m * theta, rise, 0.004)), ...list.map(([x, y, z]) => { const a = (1.36 - y) * 17 + (m > 0 ? 0 : 1.1), k = smooth(1.35, 1.24, y); return [m * (x + 0.0100 * k * sin(a)), y, z + 0.006 * k * cos(a)]; })];
    const tip = m > 0 ? 0.990 : 1.050;
    const borders = [
      over(0.80, [[0.0835, 1.448, 0.060], [0.0865, 1.412, 0.058], [0.0885, 1.372, 0.046], [0.0890, 1.320, 0.043], [0.0930, 1.275, 0.048], [0.1000, 1.225, 0.060], [0.1010, 1.170, 0.088], [0.0900, 1.110, 0.108], [0.0820, 1.055, 0.110], [0.0900, tip, 0.106]]),
      over(1.59, [[0.1070, 1.462, -0.006], [0.1050, 1.420, 0.004], [0.1060, 1.375, 0.011], [0.1080, 1.325, 0.014], [0.1130, 1.275, 0.020], [0.1250, 1.225, 0.034], [0.1320, 1.170, 0.066], [0.1230, 1.110, 0.092], [0.1080, 1.055, 0.103], [0.0910, tip, 0.105]]),
    ].map((points) => {
      let fine = Array.from({ length: 121 }, (_, k) => curve(points, k / 120));
      for (let pass = 0; pass < 16; pass++) fine = fine.map((p, k) => (k && k < 120 ? mul(add(add(fine[k - 1], fine[k + 1]), mul(p, 2)), 0.25) : p));
      return (t) => { const y = clamp(t) * 120; const k = min(floor(y), 119); return fine[k].map((x, d) => lerp(x, fine[k + 1][d], y - k)); };
    });
    const middle = (t) => mul(add(borders[0](t), borders[1](t)), 0.5);
    const main = Array.from({ length: 40 }, (_, k) => middle(k / 39));
    const skin = chain(NAMES, [1.385, 1.310, 1.235, 1.160, 1.085, 1.010].map((y, k) => { const p = main.reduce((a, b) => (abs(b[1] - y) < abs(a[1] - y) ? b : a)); return lie([p[0], y, p[2]], 0.02); }), { hitRadius: 0.026, stiffness: 1.0, gravityPower: 0.12, gravityDir: [0, -1, 0], dragForce: 0.4 });
    const own = (p) => skin(p[1]);
    // Below her shoulder, bring the tapered ends in over the bodice, clear of her sleeves.
    const rest = (gap) => (p) => {
      const k = smooth(1.33, 1.22, p[1]);
      const end = smooth(1.24, 1.09, p[1]);
      const q = [lerp(p[0], m * 0.065, 0.38 * end), p[1], p[2]];
      return k ? add(mul(q, 1 - k), mul(lie(q, gap), k)) : p;
    };
    front.push(...piece({
      // On her head the piece follows the round of it between its borders.
      at: (u, v) => { const [a, b] = borders.map((line) => line(v)); const flat = add(mul(a, 1 - u), mul(b, u)); const head = smooth(1.43, 1.50, flat[1]); return head ? add(mul(flat, 1 - head), mul(onHead(m * lerp(0.80, 1.59, u), Math.asin(clamp((flat[1] - SKULL[1] - 0.004) / UP + 0.004, 0, 0.9975)), 0.004), head)) : flat; },
      body: (v) => 0.0004 + 0.0075 * smooth(0.22, 0.45, v) * smooth(1.02, 0.80, v), free: (v) => smooth(0.20, 0.30, v),
      box: outside(m > 0 ? 0 : 2), inner: within(0), skin: own, press: rest(0.020), columns: 6, rows: 32,
    }));
    // Near her shoulder it parts: a smaller lock leaves it at each side and ends elsewhere than it does.
    for (const [n, k, low, away] of [[0, 0.24, 0.045, -0.010], [1, 0.80, -0.050, 0.016]]) {
      const thin = (v) => 0.0125 * (v < 0.45 ? smooth(-0.2, 0.3, v) : max(0.02, 1 - ((v - 0.45) / 0.55) ** 1.25));
      front.push(...piece({
        at: (u, v) => {
          const t = lerp(0.46, 1, v);
          const [a, b] = borders.map((line) => line(t));
          const p = add(mul(a, 1 - k), mul(b, k));
          return add(p, [m * ((2 * u - 1) * thin(v) + away * smooth(0.35, 1, v) ** 1.4), (m > 0 ? low : low * 0.7) * smooth(0.2, 1, v), 0.0030]);
        },
        body: (v) => 0.0042 * smooth(0, 0.3, v) * (thin(v) / 0.0125) ** 0.7, free: (v) => smooth(0.2, 0.4, v),
        box: outside(n + 1), inner: within(0), skin: own, press: rest(0.024), columns: 4, rows: 22,
      }));
    }
  }

  // ---- the fringe: a curtain, even over her brows
  const curtain = [];
  {
    // Below her ears it hangs straight, and comes in a little to her brow.
    const at = (theta, rise, lift) => { const p = onHead(theta, max(0, rise), lift); const under = min(0, rise) * UP; return [p[0], p[1] + under, p[2] + 0.10 * under]; };
    curtain.push(...fringe({ ...CURTAIN, at, skin: () => [[HEAD, 1]] }));
    // One lock at the crown does not obey.
    front.push(lock({ line: [[0.002, 1.535, -0.016], [-0.007, 1.546, 0.002], [-0.009, 1.562, 0.022], [0.004, 1.568, 0.044], [0.022, 1.556, 0.062]], wide: 0.0072, full: 0.02, root: 1, taper: 1.1, rows: 18, columns: 4, box: FINE, inner: FINE, skin: () => [[HEAD, 1]], thick: 0.0060, band: false, loose: looseFrom(0.12, 4, { stiffness: 0.42, gravity: 0, group: "HairTop" }) }));
  }
  return { hangs: backSkin(0), curtain, front, back: back.filter((p) => !p.lilac), lining: linings, inner: [...inner, ...back.filter((p) => p.lilac)] };
}

// ---------------------------------------------------------------- paint
/** Flat paint: `hair` is the colour and the few lines, `hairLight` the small ovals of light in a row around her head, on black. */
export async function hairPaint() {
  const [W, H, C] = [256 * COLUMNS, 2048, 256];
  const [LIT, SHADE, INK] = ["#e7e4f1", "#c5b9de", "#6c6388"];
  const [INNER] = ["#cfc5e6"];
  const column = (k, content) => `<svg x="${k * C}" y="0" width="${C}" height="${H}" viewBox="0 0 ${C} ${H}">${content}</svg>`;
  const line = (wide, ...points) => ink(points, wide, INK, { belly: 0.45, blunt: 0.25 });
  // One or two lines for each lock, from the tip upwards or from the parting down. The middle stays empty.
  const locks = [
    [line(8, [118, 2010], [142, 1800], [130, 1520]), line(7, [70, 0], [84, 210], [96, 420]), line(9, [236, 330], [246, 900], [232, 1500]), line(7, [176, 620], [150, 1000], [168, 1360])],
    [line(8, [140, 2010], [100, 1830], [104, 1620]), line(9, [18, 420], [10, 980], [26, 1560]), line(7, [120, 300], [140, 640], [122, 980])],
    [line(8, [122, 2020], [154, 1800], [150, 1560]), line(7, [176, 40], [170, 260], [150, 520]), line(9, [240, 260], [246, 760], [230, 1300]), line(7, [84, 760], [66, 1120], [84, 1480])],
    [line(8, [134, 2010], [112, 1720], [126, 1420]), line(9, [16, 380], [10, 860], [24, 1400]), line(7, [172, 340], [186, 700], [164, 1100])],
    [line(8, [126, 2020], [94, 1860], [96, 1690]), line(6, [112, 0], [120, 150], [116, 300]), line(9, [238, 460], [246, 960], [234, 1420]), line(7, [92, 560], [76, 900], [96, 1260])],
  ].map((list) => list.join(""));
  // The inside is hair too: when it flies it is all that is seen of a lock.
  const inside = [[line(8, [60, 2010], [84, 1500], [70, 700]), line(7, [168, 1900], [190, 1200], [176, 300]), line(6, [120, 1300], [132, 900], [118, 420])], [line(8, [150, 2010], [120, 1400], [138, 560]), line(7, [44, 1800], [30, 1100], [50, 260]), line(6, [206, 1500], [196, 1000], [210, 500])]].map((list) => `<path d="M150 0Q190 ${H * 0.4} 120 ${H}H200Q236 ${H * 0.4} 196 0Z" fill="#b9abd8"/><rect y="1560" width="${C}" height="488" fill="url(#e)"/>${list.join("")}`);
  // One shade in each piece, in the shape of an S: out from a border, back, and wide over one side of the end.
  const under = [[0, 700, 0.30], [1, 1150, 0], [0, 520, 0.24], [1, 820, 0.36], [0, 1240, 0]].map(([right, y, wide], k) => {
    const x = (part) => C * (right ? 1 - part : part);
    const end = `S${x(0.44)} ${y + 0.62 * (H - y)} ${x(0.50 + 0.04 * (k % 3))} ${H}H${x(0)}Z`;
    return `<path d="M${x(0)} ${y - 230}C${x(0.02)} ${y - 60} ${wide ? `${x(wide)} ${y - 40} ${x(wide)} ${y + 170}S${x(0.04)} ${y + 420} ${x(0.09)} ${y + 0.5 * (H - y)}` : `${x(0.03)} ${y} ${x(0.09)} ${y + 0.3 * (H - y)}`}${end}" fill="${SHADE}"/>`;
  });
  const picture = svg(W, H, `<defs>${linearGradient("e", [[0, "#c3aef0", 0], [0.55, "#c6b4f2", 0.75], [1, "#aad3f7"]])}</defs><rect width="${W}" height="${H}" fill="${LIT}"/>
    <rect x="${C * 5}" width="${C * 2}" height="${H}" fill="${INNER}"/>${inside.map((content, k) => column(5 + k, content)).join("")}
    ${locks.map((list, k) => column(k, `${under[k]}<rect y="1560" width="${C}" height="488" fill="url(#e)"/>${list}`)).join("")}<rect x="${C * 7}" y="1560" width="${C}" height="488" fill="url(#e)"/>`);
  const y = BAND_AT * H;
  const oval = (x, up, wide, high) => `<ellipse cx="${x}" cy="${y + up}" rx="${wide}" ry="${high}" transform="rotate(14 ${x} ${y + up})"/>`;
  // Slanted drops in twos and threes, each of its own size, with hair between the groups.
  const ovals = [oval(84, 6, 7, 21) + oval(120, -10, 6, 15), "", oval(110, 0, 7, 20) + oval(142, 14, 4.5, 11), "", oval(134, 4, 6, 16)];
  const light = svg(W / 2, H / 2, `<rect width="${W}" height="${H}" fill="#000"/><filter id="s" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="3"/></filter><g fill="#b4b0b8" filter="url(#s)">${ovals.map((o, k) => column(k, o)).join("")}</g>`, `0 0 ${W} ${H}`);
  return { hair: await png(sharp(picture).removeAlpha()), hairLight: await png(sharp(light).removeAlpha()), ...await fringePaint({
    wide: 0.86, low: CURTAIN.low, end: (theta) => CURTAIN.hem(theta) + 0.18 * smooth(0.26, 0, abs(theta + 0.27)), colours: { base: LIT, deep: SHADE, line: "#7d7496", light: "#b4b0b8" }, fade: (theta) => lerp(15, 9, smooth(0.5, 0.85, abs(theta))),
    // Above every slit the line goes on; two or three more follow the fall.
    lines: [[-0.74, -0.24, 0.86, 1.1], [-0.65, -0.12, 0.44, 0.9], [-0.34, -0.06, 0.38, 0.9], [-0.27, 0.16, 0.98, 1.25], [0.03, -0.06, 0.30, 0.8], [0.10, -0.03, 0.66, 1.1], [0.41, -0.02, 1.04, 1.25], [0.47, -0.07, 0.40, 0.9], [0.68, -0.14, 0.62, 1.1], [0.76, -0.26, 0.92, 0.9], [-0.40, 0.66, 1.12, 0.7], [0.22, 0.86, 1.22, 0.7]],
    shades: [[-0.65, -0.56, 0.36], [0.406, 0.48, 0.33], [0.68, 0.79, 0.54]],
    ovals: [[-0.56, 0.50, 1.0, 3.6], [-0.33, 0.52, 0.7, 2.2], [-0.06, 0.54, 1.3, 4.6], [0.01, 0.50, 0.7, 2.0], [0.42, 0.52, 1.1, 3.4]],
  }) };
}
