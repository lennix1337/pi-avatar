// Neve's hair: over her head it is one smooth cap, cut into a few broad pieces that touch each other down to her waist. Only there do
// they part, and each ends in a curved point. A few thin ones leave the shape. No lock begins at the crown: there it would stand off as a
// strip. The paint is flat; the inside is a lilac grey.
import { add, along, clamp, cross, curve, dice, dot, finish, lerp, mixSkins, mul, sheet, smooth, sub, svg, unit } from "../pano.mjs";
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
  slits: [[-0.88, 0, 0], [-0.73, 0.018, 0.0026], [-0.58, 0.030, 0.0040], [-0.42, 0.020, 0.0026], [-0.27, 0.034, 0.0042], [-0.13, 0.018, 0.0024], [0.02, 0.028, 0.0036], [0.16, 0.038, 0.0046], [0.30, 0.019, 0.0024], [0.44, 0.031, 0.0040], [0.59, 0.021, 0.0028], [0.73, 0.028, 0.0036], [0.88, 0, 0]],
  ends: [[0.07, 0.8], [0.02, 0.75], [0.05, 0.8], [0.0, 0.7], [0.045, 0.75], [0.075, 0.6], [0.03, -0.6], [0.06, -0.75], [0.0, -0.7], [0.045, -0.8], [0.015, -0.75], [0.07, -0.8]],
  round: 0.095, hem: (theta) => -0.075 - 0.07 * theta ** 2, low: -0.26,
};
/** The height where the light lies on her head, and where the picture has it. */
const BAND = SKULL[1] + UP * sin(0.60);
const BAND_AT = 0.2;

/**
 * `line`: points from root to tip. `wide`: half its width at the widest. `root`: how much of that it has at the root; `full`: where it is
 * widest; `taper`: 1 ends in a straight point, less in a fuller one. `thick`: the height of its back. `lie(p)`: moves a point off her body.
 * `loose(at)`: for a lock with bones of its own, gives its skin from the line it lies on.
 */
function lock({ line, wide, root = 0.45, full = 0.42, taper = 0.85, thick = wide * 0.34, rows = 24, columns = 5, box, inner = within(0), skin, lie = (p) => p, twist = 0, band = true, wrap = 0.11, tip = 1, loose }) {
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
function piece({ at, body, free, box, inner, skin, rows = 34, columns = 7, press = (p) => p }) {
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
  const front = [], back = [], inner = [];
  /** Weights along a chain, by height. */
  const strand = (names, heights, y) => {
    if (y >= heights[0]) return [[HEAD, 1]];
    const last = names.length - 2;
    const k = min(last, heights.findLastIndex((h) => y <= h));
    const f = clamp((heights[k] - y) / (heights[k] - heights[k + 1]));
    const before = 0.5 * (1 - smooth(0, 0.5, f));
    const after = k < last ? 0.5 * smooth(0.5, 1, f) : 0;
    return [[names[k], 1 - before - after], [k ? names[k - 1] : HEAD, before], ...(after ? [[names[k + 1], after]] : [])].filter(([, w]) => w > 0);
  };
  const chain = (names, places, joint) => {
    names.forEach((name, k) => bone(name, k ? names[k - 1] : HEAD, places[k]));
    springs.push({ name: "Hair", colliderGroups: ["upper"], joints: names.map((node, k) => (k === names.length - 1 ? { node } : { node, ...joint })) });
    return (y) => strand(names, places.map((p) => p[1]), y);
  };

  /**
   * Bones for one loose lock, from where it leaves the others (`from`, 0..1) to its tip, softer towards the tip. `on`: the hair it grows from,
   * { skin(p), joint(p) }; without it, her head.
   */
  let count = 0;
  const looseFrom = (from, joints = 5, { stiffness = 0.75, gravity = 0.10, radius = 0.018, on } = {}) => (at) => {
    const id = count++;
    const places = Array.from({ length: joints }, (_, k) => lerp(from, 0.98, k / (joints - 1)));
    const names = places.map((v, k) => bone(`Hair_Loose${id}_${k}`, k ? `Hair_Loose${id}_${k - 1}` : on?.joint(at(v)) ?? HEAD, at(v)));
    springs.push({ name: "Hair", colliderGroups: ["upper"], joints: names.map((node, k) => (k === joints - 1 ? { node } : { node, hitRadius: radius, stiffness: stiffness * (1 - 0.6 * (k / (joints - 1))), gravityPower: gravity, gravityDir: [0, -1, 0], dragForce: 0.36 })) });
    // Weights go by the place along the lock; `strand` counts downwards.
    return (p, v) => {
      const own = strand(names, places.map((x) => -x), -v);
      return on ? mixSkins(own.map(([name, much]) => [name === HEAD ? on.skin(p) : [[name, 1]], much])) : own;
    };
  };

  // ---- behind: x and z of her long hair at each height; `s` runs from -1, behind her right ear, to 1
  const REACH = [[0.64, 0.255], [0.74, 0.300], [0.84, 0.318], [0.94, 0.296], [1.04, 0.244], [1.14, 0.182], [1.24, 0.132], [1.32, 0.106], [1.40, 0.099]];
  const DEPTH = [[0.64, -0.290], [0.74, -0.325], [0.84, -0.336], [0.94, -0.312], [1.04, -0.264], [1.14, -0.210], [1.24, -0.174], [1.32, -0.156], [1.40, -0.150]];
  const FORWARD = [[0.64, 0.090], [0.84, 0.130], [1.04, 0.118], [1.24, 0.090], [1.32, 0.070], [1.40, 0.066]];
  const behind = (s, y, lift = 0) => {
    const p = [along(REACH, y) * sin(s * 1.32) / sin(1.32), y, along(DEPTH, y) + along(FORWARD, y) * (1 - cos(s * 1.32)) / (1 - cos(1.32))];
    // Below her ear it comes forward and covers her neck.
    p[2] += 0.040 * smooth(0.72, 1.14, abs(s)) * smooth(1.350, 1.305, y) * smooth(1.250, 1.295, y);
    return add(p, mul(unit([p[0], 0, p[2] + 0.02]), lift));
  };
  const JOINT = { hitRadius: 0.05, stiffness: 0.85, gravityPower: 0.16, gravityDir: [0, -1, 0], dragForce: 0.4 };
  const HEIGHTS = [1.322, 1.21, 1.092, 0.973, 0.854, 0.735, 0.663];
  const middleChain = chain([...[1, 2, 3, 4, 5, 6].map((k) => `J_Sec_Hair${k}_05`), "J_Sec_Hair6_05_end"], HEIGHTS.map((y) => behind(0, y)), { ...JOINT, hitRadius: 0.07 });
  const [leftChain, rightChain] = [["L", 0.74], ["R", -0.74]].map(([name, s]) => chain(HEIGHTS.map((_, k) => `Hair_Back${name}_${k}`), HEIGHTS.map((y) => behind(s, y)), JOINT));
  const backSkin = (s) => (p) => { const f = smooth(0.12, 0.74, abs(s)); return mixSkins([[middleChain(p[1]), 1 - f + 1e-6], [(s > 0 ? leftChain : rightChain)(p[1]), f + 1e-6]]); };

  /** The long hair at `s`, for a loose lock to grow from. */
  const grows = (s) => ({ skin: backSkin(s), joint: ([, y]) => { const k = max(0, HEIGHTS.findLastIndex((h) => y <= h)); return abs(s) < 0.43 ? `J_Sec_Hair${min(k + 1, 6)}_05` : `Hair_Back${s > 0 ? "L" : "R"}_${min(k, 5)}`; } });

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
      const turn = 0.026 * smooth(0.72, 1, i / steps) * (sin(phase * 3 + s * 9) > 0 ? 1 : -1);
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
    }, (p) => sub(p, SKULL)), lilac: true });

    // Lines from her crown to the ends, close enough to bend a surface over them.
    const [LINES, EDGE, END] = [40, 1.24, 0.66];
    const lines = Array.from({ length: LINES + 1 }, (_, i) => {
      const s = lerp(-EDGE, EDGE, i / LINES);
      const points = longLine(s, END, { lift: 0.004, wave: 0.014, phase: s * 1.6, flick: 0.020 });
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
        box: outside(i * 2), inner: within(i), skin: backSkin(middle),
      }));
    });
    // The inside, seen between the ends of the broad pieces and from the front on both sides of her.
    const INNER = 7;
    for (let i = 0; i < INNER; i++) {
      const s = lerp(-1.02, 1.02, i / (INNER - 1));
      // The outer two begin behind her ears, narrow, and close the side of her neck.
      const beside = !(i % (INNER - 1));
      inner.push(lock({ line: longLine(s, 0.765 + 0.07 * abs(s) + [0, 0.05, 0.02][i % 3], { lift: beside ? -0.018 : -0.024, from: 0.60, wave: 0.014, phase: s * 1.6 + 0.6 }).filter(([, y]) => !beside || y < 1.48), wide: 0.064, full: beside ? 0.62 : 0.52, root: beside ? 0.12 : 0.7, taper: 1.1, rows: 20, columns: 3, box: within(i), inner: within(i + 1), skin: backSkin(s), thick: 0.007, band: false }));
    }
    /** From inside the hair at the height `from`, out of it, and down. */
    const lower = (s, from, end, how) => longLine(s, end, how).filter(([, y]) => y <= from)
      .map((p, i, all) => add(p, mul(unit([p[0], 0, p[2] + 0.02]), -0.022 * (1 - smooth(0, 0.40, i / (all.length - 1))))));
    // Thin ones, one on each side: broad where they begin, and nothing at the end.
    for (const [s, from, end, phase] of [[-0.95, 1.16, 0.80, 1.2], [0.98, 1.12, 0.77, 2.0]]) {
      back.push(lock({ line: lower(s, from, end, { lift: 0.008, wave: 0.024, phase, flick: 0.024 }), wide: 0.0060, full: 0.02, root: 1, taper: 1.1, rows: 20, columns: 2, box: FINE, inner: FINE, skin: backSkin(s), thick: 0.003, band: false, loose: looseFrom(0.20, 4, { stiffness: 0.5, gravity: 0.08, radius: 0.03, on: grows(s) }) }));
    }
  }

  // ---- beside her face: over the temple, before the ear, past the shoulder and onto her chest
  const beside = { names: { 1: "02", "-1": "06" } };
  for (const m of [1, -1]) {
    const c = beside.names[m];
    const NAMES = [1, 2, 3].map((k) => `A_J_Sec_Hair${k}_${c}`).concat(`A_J_Sec_Hair3_${c}_end`);
    // One piece from her crown to her chest. Its front border lies along her cheek, the other goes past her ear: from the side her eye and her
    // ear both stay free.
    const over = (theta, list) => [...[1.5, 1.2, 0.9, 0.6].map((rise) => onHead(m * theta, rise, 0.004)), ...list.map(([x, y, z]) => [m * x, y, z])];
    const tip = m > 0 ? 1.000 : 1.035;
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
    const skin = chain(NAMES, [1.385, 1.285, 1.150, 1.0].map((y, k) => { const p = main.reduce((a, b) => (abs(b[1] - y) < abs(a[1] - y) ? b : a)); return lie([p[0], y, p[2]], 0.02); }), { hitRadius: 0.012, stiffness: 1.0, gravityPower: 0.12, gravityDir: [0, -1, 0], dragForce: 0.4 });
    const own = (p) => skin(p[1]);
    const rest = (gap) => (p) => (p[1] < 1.29 ? lie(p, gap) : p);
    front.push(...piece({
      // On her head the piece follows the round of it between its borders.
      at: (u, v) => { const [a, b] = borders.map((line) => line(v)); const flat = add(mul(a, 1 - u), mul(b, u)); const head = smooth(1.43, 1.50, flat[1]); return head ? add(mul(flat, 1 - head), mul(onHead(m * lerp(0.80, 1.59, u), Math.asin(clamp((flat[1] - SKULL[1] - 0.004) / UP + 0.004, 0, 0.9975)), 0.004), head)) : flat; },
      body: (v) => 0.0004 + 0.0075 * smooth(0.22, 0.45, v) * smooth(1.02, 0.80, v), free: (v) => smooth(0.20, 0.30, v),
      box: outside(m > 0 ? 0 : 2), inner: within(0), skin: own, press: rest(0.020), columns: 6, rows: 32,
    }));
    // One thin lock leaves it over her shoulder.
    front.push(lock({ line: [[0.102, 1.30, 0.040], [0.114, 1.235, 0.058], [0.128, 1.160, 0.086], [0.122, 1.095, 0.110], [0.130, m > 0 ? 1.045 : 1.02, 0.120]].map(([x, y, z]) => [m * x, y, z]), wide: 0.0058, full: 0.02, root: 1, taper: 1.1, rows: 20, columns: 2, box: FINE, inner: FINE, skin: own, lie: rest(0.022), thick: 0.003, band: false, loose: looseFrom(0.10, 4, { stiffness: 0.55, radius: 0.012 }) }));
  }

  // ---- the fringe: a curtain, even over her brows
  const curtain = [];
  {
    const FRINGE = [["A_J_Sec_Hair1_01", 1.430], ["A_J_Sec_Hair2_01", 1.385], ["A_J_Sec_Hair2_01_end", 1.330]];
    const skin = chain(FRINGE.map(([n]) => n), FRINGE.map(([, y]) => [0, y, SKULL[2] + FRONT - 0.10 * max(0, 1.40 - y)]), { hitRadius: 0.0107, stiffness: 1.1, gravityPower: 0, gravityDir: [0, -1, 0], dragForce: 0.4 });
    // Below her ears it hangs straight, and comes in a little to her brow.
    const at = (theta, rise, lift) => { const p = onHead(theta, max(0, rise), lift); const under = min(0, rise) * UP; return [p[0], p[1] + under, p[2] + 0.10 * under]; };
    curtain.push(...fringe({ ...CURTAIN, at, skin: (p) => skin(p[1]) }));
    // One lock at the crown does not obey.
    front.push(lock({ line: [[0.002, 1.535, -0.016], [-0.007, 1.546, 0.002], [-0.009, 1.562, 0.022], [0.004, 1.568, 0.044], [0.022, 1.556, 0.062]], wide: 0.0072, full: 0.02, root: 1, taper: 1.1, rows: 18, columns: 4, box: FINE, inner: FINE, skin: () => [[HEAD, 1]], thick: 0.0060, band: false, loose: looseFrom(0.20, 3, { stiffness: 1.1, gravity: 0 }) }));
  }
  return { hangs: backSkin(0), curtain, front, back: back.filter((p) => !p.lilac), inner: [...inner, ...back.filter((p) => p.lilac)] };
}

// ---------------------------------------------------------------- paint
/** Flat paint: `hair` is the colour and the few lines, `hairLight` the small ovals of light in a row around her head, on black. */
export async function hairPaint() {
  const [W, H, C] = [256 * COLUMNS, 2048, 256];
  const [LIT, SHADE, INK] = ["#e7e4f1", "#c5b9de", "#6c6388"];
  const [INNER, INNER_INK] = ["#d3cce1", "#6c6190"];
  const column = (k, content) => `<svg x="${k * C}" y="0" width="${C}" height="${H}" viewBox="0 0 ${C} ${H}">${content}</svg>`;
  const line = (wide, ...points) => ink(points, wide, INK, { belly: 0.45, blunt: 0.25 });
  // One or two lines for each lock, from the tip upwards or from the parting down. The middle stays empty.
  const locks = [
    [line(8, [118, 2010], [142, 1800], [130, 1520]), line(7, [70, 0], [84, 210], [96, 420])],
    [line(8, [140, 2010], [100, 1830], [104, 1620])],
    [line(8, [122, 2020], [154, 1800], [150, 1560]), line(7, [176, 40], [170, 260], [150, 520])],
    [line(8, [134, 2010], [112, 1720], [126, 1420])],
    [line(8, [126, 2020], [94, 1860], [96, 1690]), line(6, [112, 0], [120, 150], [116, 300])],
  ].map((list) => list.join(""));
  // One shade in each piece, in the shape of an S: out from a border, back, and wide over one side of the end.
  const under = [[0, 700, 0.30], [1, 1150, 0], [0, 520, 0.24], [1, 820, 0.36], [0, 1240, 0]].map(([right, y, wide], k) => {
    const x = (part) => C * (right ? 1 - part : part);
    const end = `S${x(0.44)} ${y + 0.62 * (H - y)} ${x(0.50 + 0.04 * (k % 3))} ${H}H${x(0)}Z`;
    return `<path d="M${x(0)} ${y - 230}C${x(0.02)} ${y - 60} ${wide ? `${x(wide)} ${y - 40} ${x(wide)} ${y + 170}S${x(0.04)} ${y + 420} ${x(0.09)} ${y + 0.5 * (H - y)}` : `${x(0.03)} ${y} ${x(0.09)} ${y + 0.3 * (H - y)}`}${end}" fill="${SHADE}"/>`;
  });
  const picture = svg(W, H, `<defs>${linearGradient("e", [[0, "#c3aef0", 0], [0.55, "#c6b4f2", 0.75], [1, "#aad3f7"]])}</defs><rect width="${W}" height="${H}" fill="${LIT}"/>
    <rect x="${C * 5}" width="${C * 2}" height="${H}" fill="${INNER}"/>
    ${locks.map((list, k) => column(k, `${under[k]}<rect y="1560" width="${C}" height="488" fill="url(#e)"/>${list}`)).join("")}<rect x="${C * 7}" y="1560" width="${C}" height="488" fill="url(#e)"/>
    ${[0, 1].map((k) => column(5 + k, ink([[120 + k * 20, 2010], [140 - k * 50, 1600], [130, 1100]], 9, INNER_INK, { belly: 0.45, blunt: 0.25 }))).join("")}`);
  const y = BAND_AT * H;
  const oval = (x, up, wide, high) => `<ellipse cx="${x}" cy="${y + up}" rx="${wide}" ry="${high}" transform="rotate(14 ${x} ${y + up})"/>`;
  // Slanted drops in twos and threes, each of its own size, with hair between the groups.
  const ovals = [oval(84, 6, 7, 21) + oval(120, -10, 6, 15), "", oval(110, 0, 7, 20) + oval(142, 14, 4.5, 11), "", oval(134, 4, 6, 16)];
  const light = svg(W / 2, H / 2, `<rect width="${W}" height="${H}" fill="#000"/><filter id="s" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="3"/></filter><g fill="#b4b0b8" filter="url(#s)">${ovals.map((o, k) => column(k, o)).join("")}</g>`, `0 0 ${W} ${H}`);
  return { hair: await png(sharp(picture).removeAlpha()), hairLight: await png(sharp(light).removeAlpha()), ...await fringePaint({
    wide: 0.86, low: CURTAIN.low, end: CURTAIN.hem(0), colours: { base: LIT, deep: SHADE, line: "#7d7496", light: "#b4b0b8" }, fade: ["#f6e3e4", 14],
    // Above every slit the line goes on; two or three more follow the fall.
    lines: [[-0.73, 0.08, 0.40, 0.8], [-0.58, 0.18, 0.72, 1.1], [-0.42, 0.10, 0.44, 0.8], [-0.27, 0.22, 0.96, 1.2], [-0.13, 0.08, 0.36, 0.8], [0.02, 0.16, 0.66, 1.0], [0.16, 0.25, 1.04, 1.2], [0.30, 0.09, 0.42, 0.8], [0.44, 0.19, 0.80, 1.1], [0.59, 0.11, 0.48, 0.8], [0.73, 0.16, 0.62, 1.0], [-0.35, 0.52, 1.02, 0.7], [0.23, 0.60, 1.10, 0.7], [0.52, 0.46, 0.94, 0.7], [-0.66, 0.44, 0.88, 0.7]],
    ovals: [[-0.56, 0.50, 1.0, 3.6], [-0.33, 0.52, 0.7, 2.2], [-0.06, 0.54, 1.3, 4.6], [0.01, 0.50, 0.7, 2.0], [0.42, 0.52, 1.1, 3.4]],
  }) };
}
