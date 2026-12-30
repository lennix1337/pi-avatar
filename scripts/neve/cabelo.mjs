// Neve's hair: every lock is a closed blade with a round back, laid along its own line. Neighbours overlap to their middles, so that
// the hair is one calm shape, and part only near the ends: there her drawn line runs up between two locks and dies out.
// A few locks lie on top, a few thin ones leave the shape. The paint is flat; the inside is a lilac grey.
import { add, along, clamp, cross, curve, dice, dot, finish, lerp, mixSkins, mul, sheet, smooth, sub, svg, unit } from "../pano.mjs";
import { ink } from "../enfeites.mjs";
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
// The picture has twelve columns: five of the outside, two of the inside, one for thin locks and four for the fringe.
const COLUMNS = 12;
const COLUMN = (k) => [k / COLUMNS + 0.003, 0.002, (k + 1) / COLUMNS - 0.003, 0.998];
const outside = (k) => COLUMN(k % 5);
const within = (k) => COLUMN(5 + (k % 2));
const FINE = COLUMN(7);
const overFace = (k) => COLUMN(8 + (k % 4));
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
      const tuck = max(0, 2.12 - abs(theta)) * smooth(0.85, 0.22, rise);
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
    back.push({ ...sheet(36, 10, (u, v) => {
      const theta = (u - 0.5) * 2 * PI;
      const low = along([[0, 0.44], [0.9, 0.24], [1.14, -0.30], [1.40, -0.34], [1.62, -0.06], [1.85, -0.16], [2.05, -0.5], [PI, -0.6]], abs(theta));
      const p = onHead(theta, lerp(PI / 2, low, v), -0.004);
      return { pos: p, uv: [lerp(4.92, 5.08, smooth(1.9, 2.1, abs(theta)) * smooth(0.5, 0.7, v)) / COLUMNS, 0.3], skin: [[HEAD, 1]] };
    }, (p) => sub(p, SKULL)), lilac: true });

    const OUTER = 11;
    for (let i = 0; i < OUTER; i++) {
      const s = lerp(-0.96, 0.96, i / (OUTER - 1)) + about(0, 0.02);
      const end = lerp(0.70, 0.85, abs(s) ** 1.4) + [0, 0.060, 0.015, 0.045, 0.0, 0.075][i % 6];
      back.push(lock({ line: longLine(s, end, { lift: 0.002, wave: 0.020, phase: s * 1.6 + about(0, 0.3), flick: 0.018 }), wide: [0.058, 0.050, 0.062, 0.052, 0.056][i % 5], full: 0.66, root: 0.5, taper: 0.85, rows: 28, columns: 4, box: outside(i * 2), inner: within(i), skin: backSkin(s), thick: 0.0095 }));
    }
    // The inside, seen between the big locks and from the front on both sides of her.
    const INNER = 7;
    for (let i = 0; i < INNER; i++) {
      const s = lerp(-1.0, 1.0, i / (INNER - 1));
      inner.push(lock({ line: longLine(s, 0.745 + 0.07 * abs(s) + [0, 0.05, 0.02][i % 3], { lift: -0.014, from: 0.88, wave: 0.020, phase: s * 1.6 + 1.1 }), wide: 0.064, full: 0.64, root: 0.7, taper: 0.8, rows: 20, columns: 3, box: within(i), inner: within(i + 1), skin: backSkin(s), thick: 0.007, band: false }));
    }
    // Locks of the upper layer lie on the others, each with its own swing or with that of the hair under it.
    [[-0.90, 0.92, 0.027, 0.019], [-0.62, 1.05, 0.024, 0.025], [-0.34, 0.90, 0.029, 0.020], [0.30, 1.03, 0.026, 0.024], [0.52, 0.86, 0.029, 0.018], [0.72, 1.07, 0.023, 0.026], [0.94, 0.90, 0.027, 0.019]].forEach(([s, end, wide, lift], i) => {
      back.push(lock({ line: longLine(s, end, { lift, wave: 0.024, phase: s * 1.6 + 0.35 * i, flick: 0.022 }), wide, full: 0.6, root: 0.5, taper: 0.95, rows: 24, columns: 4, box: outside(i * 3 + 1), inner: within(i), skin: backSkin(s), thick: 0.0085, loose: looseFrom(0.52, 4, { stiffness: 0.7, radius: 0.03, on: grows(s) }) }));
    });
    // Behind each ear a lock turns out at her shoulder.
    for (const m of [1, -1]) back.push(lock({ line: longLine(m * 1.07, m > 0 ? 1.06 : 1.10, { lift: 0.006, wave: 0.014, phase: m * 2.2, flick: 0.018 }), wide: 0.024, full: 0.55, taper: 0.95, rows: 22, columns: 4, box: outside(m > 0 ? 1 : 3), inner: within(1), skin: backSkin(m * 1.07), loose: looseFrom(0.50, 4, { radius: 0.03, on: grows(m * 1.07) }) }));
    for (const [s, end, phase] of [[-0.98, 0.80, 1.2], [-0.50, 0.70, 2.6], [0.42, 0.73, 0.4], [1.02, 0.76, 2.0]]) {
      back.push(lock({ line: longLine(s, end, { lift: 0.012, from: 0.22, wave: 0.030, phase, flick: 0.024 }), wide: 0.0048, full: 0.6, root: 0.2, taper: 1, rows: 22, columns: 2, box: FINE, inner: FINE, skin: backSkin(s), thick: 0.003, band: false, loose: looseFrom(0.30, 5, { stiffness: 0.5, gravity: 0.08, radius: 0.03, on: grows(s) }) }));
    }
  }

  // ---- beside her face: over the temple, before the ear, past the shoulder and onto her chest
  const beside = { names: { 1: "02", "-1": "06" } };
  for (const m of [1, -1]) {
    const c = beside.names[m];
    const NAMES = [1, 2, 3].map((k) => `A_J_Sec_Hair${k}_${c}`).concat(`A_J_Sec_Hair3_${c}_end`);
    const fall = (list) => list.map(([x, y, z]) => [m * x, y, z]);
    const temple = (theta, lift = 0) => [1.5, 1.2, 0.9, 0.6, 0.3, 0.05].map((rise) => onHead(m * theta * smooth(1.9, 1.1, rise), rise, lift * smooth(1.5, 0.9, rise)));
    const main = [[0.101, 1.375, 0.030], [0.097, 1.325, 0.036], [0.099, 1.275, 0.040], [0.112, 1.225, 0.050], [0.124, 1.165, 0.078], [0.116, 1.105, 0.100], [0.098, 1.045, 0.104], [0.100, m > 0 ? 0.975 : 1.005, 0.100]];
    const skin = chain(NAMES, [1.385, 1.285, 1.150, 1.0].map((y, k) => { const p = main.reduce((a, b) => (abs(b[1] - y) < abs(a[1] - y) ? b : a)); return lie([m * p[0], y, p[2]], 0.02); }), { hitRadius: 0.012, stiffness: 1.0, gravityPower: 0.12, gravityDir: [0, -1, 0], dragForce: 0.4 });
    const own = (p) => skin(p[1]);
    const rest = (gap) => (p) => (p[1] < 1.29 ? lie(p, gap) : p);
    front.push(lock({ line: [...temple(1.22, 0.005), ...fall(main)], wide: 0.0265, full: 0.58, root: 0.6, taper: 0.9, rows: 30, box: outside(m > 0 ? 0 : 2), inner: within(0), skin: own, lie: rest(0.020), thick: 0.008 }));
    front.push(lock({ line: [...temple(1.02, 0.005), ...fall([[0.092, 1.370, 0.054], [0.086, 1.325, 0.062], [0.086, 1.280, 0.062], [0.094, 1.235, 0.066], [0.096, 1.185, 0.086], [0.086, m > 0 ? 1.150 : 1.120, 0.098]])], wide: 0.0185, full: 0.5, root: 0.6, taper: 1, rows: 26, box: outside(m > 0 ? 3 : 4), inner: within(1), skin: own, lie: rest(0.024), thick: 0.0065 }));
    front.push(lock({ line: [...temple(1.40, 0.003), ...fall([[0.104, 1.385, 0.022], [0.103, 1.325, 0.018], [0.110, 1.275, 0.022], [0.124, 1.225, 0.030], [0.134, m > 0 ? 1.150 : 1.170, 0.040]])], wide: 0.0200, full: 0.5, root: 0.6, taper: 0.95, rows: 24, box: outside(m > 0 ? 4 : 1), inner: within(0), skin: own, lie: rest(0.016), thick: 0.007 }));
    // A tuft over the temple, on top of the others.
    front.push(lock({ line: [onHead(m * 0.70, 1.05, 0.004), onHead(m * 0.84, 0.70, 0.010), onHead(m * 0.92, 0.36, 0.014), ...fall([[0.099, 1.410, 0.050], [0.102, 1.375, 0.050], [0.094, m > 0 ? 1.335 : 1.345, 0.058]])], wide: 0.0125, full: 0.5, root: 0.4, taper: 1, rows: 20, columns: 4, box: outside(m > 0 ? 1 : 3), inner: within(1), skin: own, thick: 0.0052, band: false, tip: 0.76 }));
    // Two thin ones that leave the group.
    front.push(lock({ line: [...temple(0.94, 0.009).slice(2), ...fall([[0.084, 1.360, 0.066], [0.076, 1.315, 0.074], [0.080, 1.270, 0.074], [0.074, m > 0 ? 1.225 : 1.24, 0.082]])], wide: 0.0055, full: 0.5, root: 0.3, taper: 1, rows: 24, columns: 2, box: FINE, inner: FINE, skin: own, lie: rest(0.020), thick: 0.003, band: false, loose: looseFrom(0.42, 4, { stiffness: 0.6, radius: 0.010 }) }));
    front.push(lock({ line: fall([[0.103, 1.36, 0.032], [0.106, 1.30, 0.044], [0.122, 1.225, 0.062], [0.138, 1.150, 0.086], [0.126, 1.080, 0.112], [0.138, m > 0 ? 1.045 : 1.02, 0.120]]), wide: 0.0048, full: 0.5, root: 0.2, taper: 1, rows: 24, columns: 2, box: FINE, inner: FINE, skin: own, lie: rest(0.022), thick: 0.003, band: false, loose: looseFrom(0.04, 5, { stiffness: 0.55, radius: 0.012 }) }));
  }

  // ---- the fringe: a long lock between her eyes, others that part to the sides and end above them: she often bends her head, and her eyes must show then too
  {
    const face = (x, y, lift = 0) => [x, y, SKULL[2] + FRONT * sqrt(max(0.05, 1 - (x / 0.112) ** 2)) + lift - 0.10 * max(0, 1.40 - y)];
    const FRINGE = [["A_J_Sec_Hair1_01", 1.430], ["A_J_Sec_Hair2_01", 1.385], ["A_J_Sec_Hair2_01_end", 1.330]];
    const skin = chain(FRINGE.map(([n]) => n), FRINGE.map(([, y]) => face(0, y)), { hitRadius: 0.0107, stiffness: 1.1, gravityPower: 0, gravityDir: [0, -1, 0], dragForce: 0.4 });
    // `x0`: where it crosses the hairline; then points of the fall; half width; lift.
    const bangs = [
      { x0: -0.010, fall: [[-0.015, 1.424], [-0.011, 1.401], [0.002, 1.376]], wide: 0.0235, lift: 0.0062 },
      { x0: 0.020, fall: [[0.023, 1.426], [0.024, 1.413], [0.017, 1.400]], wide: 0.0200, lift: 0.0050 },
      { x0: -0.040, fall: [[-0.043, 1.424], [-0.041, 1.411], [-0.031, 1.398]], wide: 0.0215, lift: 0.0050 },
      { x0: 0.050, fall: [[0.055, 1.424], [0.060, 1.409], [0.053, 1.394]], wide: 0.0230, lift: 0.0056 },
      { x0: -0.066, fall: [[-0.072, 1.422], [-0.075, 1.408], [-0.069, 1.394]], wide: 0.0205, lift: 0.0056 },
      { x0: 0.076, fall: [[0.085, 1.418], [0.090, 1.385], [0.086, 1.350], [0.075, 1.320]], wide: 0.0190, lift: 0.0046 },
      { x0: -0.084, fall: [[-0.090, 1.415], [-0.093, 1.380], [-0.087, 1.340], [-0.075, 1.306]], wide: 0.0190, lift: 0.0046 },
    ];
    bangs.forEach(({ x0, fall, wide, lift }, i) => {
      const theta = Math.asin(x0 / SIDE);
      const root = [1.5, 1.22, 0.92, 0.62, 0.36].map((rise) => onHead((theta * 0.92 + 0.05) * smooth(1.9, 0.7, rise) * 1.12, rise, lift * smooth(1.5, 0.9, rise)));
      front.push(lock({ line: [...root, ...fall.map(([x, y]) => face(x, y, lift))], wide, full: 0.50, root: 0.55, taper: 0.88, rows: 40, columns: 4, box: fall.length > 3 ? outside(i) : overFace(i), inner: within(i), skin: (p) => skin(p[1]), thick: 0.0052 }));
    });
    for (const [x0, fall, wide] of [[0.064, [[0.070, 1.412], [0.074, 1.388], [0.069, 1.358]], 0.0034], [-0.066, [[-0.073, 1.412], [-0.077, 1.386], [-0.071, 1.352]], 0.0034]]) {
      const theta = Math.asin(x0 / SIDE);
      front.push(lock({ line: [...[0.92, 0.62, 0.36].map((rise) => onHead(theta, rise, 0.011)), ...fall.map(([x, y]) => face(x, y, 0.011))], wide, full: 0.5, root: 0.3, taper: 1, rows: 16, columns: 2, box: FINE, inner: FINE, skin: (p) => skin(p[1]), thick: 0.0022, band: false }));
    }
    // Short tufts overlap at the crown and lift off it a little at their ends.
    for (const [theta, turn, low, wide] of [[-0.50, -0.22, 0.50, 0.0125], [0.16, 0.20, 0.60, 0.0105], [0.70, 0.26, 0.40, 0.0130], [1.40, 0.22, 0.36, 0.0135], [-1.20, -0.26, 0.42, 0.0130], [-1.90, -0.20, 0.34, 0.0140], [2.25, 0.18, 0.50, 0.0135], [-2.55, -0.16, 0.56, 0.0130]]) {
      front.push(lock({ line: [0, 0.3, 0.6, 0.85, 1].map((t) => onHead(theta + turn * t ** 1.6, lerp(1.40, low, t), 0.002 + 0.0085 * smooth(0, 0.6, t) + 0.0035 * t ** 4)), wide, full: 0.55, root: 0.45, taper: 0.95, rows: 16, columns: 4, box: outside(Math.round(abs(theta) * 7)), inner: outside(0), skin: () => [[HEAD, 1]], thick: 0.0040, band: false, tip: 0.72 }));
    }
    // One lock at the crown does not obey.
    front.push(lock({ line: [onHead(-0.4, 1.38, -0.004), [-0.014, 1.550, 0.006], [-0.006, 1.560, 0.024], [0.010, 1.560, 0.042], [0.022, 1.551, 0.054]], wide: 0.0036, full: 0.45, root: 0.5, taper: 1, rows: 18, columns: 3, box: FINE, inner: FINE, skin: () => [[HEAD, 1]], thick: 0.003, band: false, loose: looseFrom(0.12, 3, { stiffness: 1.1, gravity: 0 }) }));
  }
  return { hangs: backSkin(0), front, back: back.filter((p) => !p.lilac), inner: [...inner, ...back.filter((p) => p.lilac)] };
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
  // Over her face the last quarter of the fringe takes the colour of her skin, so that her eyes breathe; the lines go on over it.
  const fringe = [
    line(8, [122, 2030], [150, 1800], [138, 1500]), line(8, [134, 2030], [104, 1840], [110, 1620]) + line(7, [120, 520], [132, 760], [128, 980]),
    line(8, [120, 2030], [152, 1820], [146, 1580]), line(8, [138, 2030], [112, 1780], [120, 1540]) + line(7, [150, 420], [142, 700], [146, 940]),
  ];
  // Where a lock goes under its neighbour it is in shade, along one edge and wider towards the tip.
  const under = [0, 1, 2, 3, 4].map((k) => { const [x, y, m] = [k % 2 ? C : 0, 980 + 90 * ((k * 2) % 5), k % 2 ? -1 : 1]; return `<path d="M${x} ${y}Q${x + m * 26} ${(y + H) / 2} ${x + m * (84 + 8 * k)} ${H}H${x}Z" fill="${SHADE}"/><path d="M${x} 0H${x + m * 44}Q${x + m * 34} 420 ${x} 700Z" fill="${SHADE}"/>`; });
  const picture = svg(W, H, `<defs>${linearGradient("f", [[0, LIT], [0.72, LIT], [0.97, "#fde9df"], [1, "#fde9df"]])}${linearGradient("e", [[0, "#c3aef0", 0], [0.55, "#c6b4f2", 0.75], [1, "#aad3f7"]])}</defs><rect width="${W}" height="${H}" fill="${LIT}"/><rect x="${C * 8}" width="${C * 4}" height="${H}" fill="url(#f)"/>
    ${fringe.map((list, k) => column(8 + k, list)).join("")}<rect x="${C * 5}" width="${C * 2}" height="${H}" fill="${INNER}"/>
    ${locks.map((list, k) => column(k, `${under[k]}<rect y="1560" width="${C}" height="488" fill="url(#e)"/>${list}`)).join("")}<rect x="${C * 7}" y="1560" width="${C}" height="488" fill="url(#e)"/>
    ${[0, 1].map((k) => column(5 + k, ink([[120 + k * 20, 2010], [140 - k * 50, 1600], [130, 1100]], 9, INNER_INK, { belly: 0.45, blunt: 0.25 }))).join("")}`);
  const y = BAND_AT * H;
  const oval = (x, up, wide, high) => `<ellipse cx="${x}" cy="${y + up}" rx="${wide}" ry="${high}"/>`;
  // They stand in twos and threes, each of its own size, with hair between the groups.
  const ovals = [oval(92, 6, 10, 40) + oval(124, -8, 7, 25) + oval(150, 20, 4.5, 14), "", oval(118, 0, 9, 34) + oval(148, 14, 5, 17), "", oval(134, 4, 6, 22)];
  const overBrow = [oval(112, -4, 11, 42) + oval(146, 12, 6, 20), "", oval(96, 6, 8, 30) + oval(126, -8, 11, 40) + oval(154, 16, 5, 15), oval(128, 4, 5.5, 19)];
  const light = svg(W / 2, H / 2, `<rect width="${W}" height="${H}" fill="#000"/><filter id="s" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="3"/></filter><g fill="#b4b0b8" filter="url(#s)">${ovals.map((o, k) => column(k, o)).join("")}${overBrow.map((o, k) => column(8 + k, o)).join("")}</g>`, `0 0 ${W} ${H}`);
  return { hair: await png(sharp(picture).removeAlpha()), hairLight: await png(sharp(light).removeAlpha()) };
}
