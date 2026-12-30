// Cloth measured on a body of the VRoid Studio samples: rings around the chest and waist, sleeves, and the bones that hang from the hips.
import { add, along, clamp, dot, lerp, mixSkins, mul, nearest, sheet, skinFrom, smooth, sub } from "./pano.mjs";

const { PI, sin, cos, exp, hypot, min, max, floor, abs } = Math;
/** theta = 0 looks to the front (+Z) and grows towards her left (+X). */
export const direction = (theta) => [sin(theta), 0, cos(theta)];
export const RING = 96;
export const smoothRing = (values, passes) => {
  for (let k = 0; k < passes; k++) values = values.map((v, i) => (values.at(i - 1) + 2 * v + values[(i + 1) % values.length]) / 4);
  return values;
};
export const ringAt = (ring, theta) => {
  const x = ((((theta / (2 * PI)) % 1) + 1) % 1) * RING;
  return lerp(ring[floor(x) % RING], ring[(floor(x) + 1) % RING], x % 1);
};
export const clearance = (source, p) => min(...nearest(source, p, 3).map(([, v]) => dot(sub(p, source.pos[v]), source.nor[v])));
/** How far cloth `gap` away from the body is from a point inside it, all around. */
export const measure = (source, centre, gap, far = 0.19, passes = 3) => smoothRing(Array.from({ length: RING }, (_, i) => {
  // From the inside out, or a shoulder below would count as the neck above it.
  const d = direction((i / RING) * 2 * PI);
  let r = 0.02;
  while (r < far && clearance(source, add(centre, mul(d, r))) < gap) r += 0.004;
  r -= 0.004;
  while (r < far && clearance(source, add(centre, mul(d, r))) < gap) r += 0.0008;
  return r;
}), passes);
export const HIPS = "J_Bip_C_Hips";
export const WAIST_Y = 0.992;
export const CHAINS = 8;
export const chainDrops = (c) => (cos(((c + 0.5) / CHAINS) * 2 * PI) < 0 ? [0.05, 0.2, 0.38, 0.58, 0.78] : [0.05, 0.2, 0.4]);
export function skirtSkin(theta, d) {
  const x = ((((theta / (2 * PI)) * CHAINS - 0.5) % CHAINS) + CHAINS) % CHAINS;
  const f = smooth(0, 1, x % 1);
  const strand = (c) => {
    const drops = chainDrops(c);
    if (d < drops[0]) return [[HIPS, 1 - max(0, d) / drops[0]], [`Skirt_${c}_0`, max(0, d) / drops[0]]];
    const last = drops.length - 2;
    const k = min(last, drops.findLastIndex((x0) => d >= x0));
    const s = (d - drops[k]) / (drops[k + 1] - drops[k]);
    const next = k < last ? smooth(0.5, 1, s) * 0.5 : 0;
    const prev = k > 0 ? (1 - smooth(0, 0.5, s)) * 0.5 : 0;
    return [[`Skirt_${c}_${k}`, 1 - next - prev], ...(next ? [[`Skirt_${c}_${k + 1}`, next]] : []), ...(prev ? [[`Skirt_${c}_${k - 1}`, prev]] : [])];
  };
  return mixSkins([[strand(floor(x) % CHAINS), 1 - f], [strand((floor(x) + 1) % CHAINS), f]]);
}
/** The middle of a skirt `d` below the waist. */
export const axisZ = (d) => 0.034 * (1 - smooth(0.02, 0.3, d));
const BELT = 0.019, HIP = 0.095;
/**
 * How far a skirt is from its middle: down to her hips it lies on her, and from there it falls in a straight line outwards, so that waist, hip
 * and thigh stay one line. `points`: her body there; `waist`: the ring of her waist. Gives `r(theta, d, open)`, `open` metres out for each metre down.
 */
export function hugging(points, waist) {
  const near = points.filter(([x, y]) => abs(x) < 0.2 && y > 0.86 && y < 1);
  const levels = [[0, waist], [BELT, waist.map((r) => r + 0.001)]];
  for (const d of [0.045, 0.070, HIP]) {
    const slice = near.filter(([, y]) => abs(y - WAIST_Y + d) < 0.013).map(([x, , z]) => [Math.atan2(x, z - axisZ(d)), hypot(x, z - axisZ(d))]);
    const [above, last] = levels.at(-1);
    const body = last.map((r, i) => slice.reduce((m, [a, out]) => (cos(a - (i / RING) * 2 * PI) > 0.985 ? max(m, out + 0.006) : m), r + 0.12 * (d - above)));
    levels.push([d, smoothRing(body, 5)]);
  }
  return (theta, d, open) => {
    const k = clamp(levels.findLastIndex(([at]) => d >= at), 0, levels.length - 2);
    const [[a, p], [b, q]] = [levels[k], levels[k + 1]];
    return lerp(ringAt(p, theta), ringAt(q, theta), min(1, (d - a) / (b - a))) + open * max(0, d - HIP);
  };
}
export const spineZ = (y) => along([[0.84, 0.004], [0.99, 0.034], [1.13, 0.02], [1.22, -0.004], [1.3, -0.022]], y);
export const armSkin = (s, out) => { const t = smooth(0.326 - 0.05, 0.326 + 0.05, out); return [[`J_Bip_${s}_UpperArm`, 1 - t], [`J_Bip_${s}_LowerArm`, t]].filter(([, w]) => w); };
/**
 * How far cloth stands from a round sleeve, by the arm in it: the muscle before and behind the upper arm, the point of the elbow behind, and the
 * swell of the forearm that runs out to a thin wrist. `a` goes around her arm, 0 on top and a quarter of a turn to the front.
 */
export const armShape = (a, out) => {
  const [front, back] = [max(0, sin(a)), max(0, -sin(a))];
  const at = (where, wide) => exp(-(((out - where) / wide) ** 2));
  return 0.0030 * front * at(0.205, 0.045) + 0.0022 * back * at(0.180, 0.045) + 0.0036 * back * at(0.334, 0.020) + 0.0030 * (0.2 + 0.8 * front) * at(0.372, 0.028);
};
/** How far close cloth stands from the middle of an elbow: `r` elsewhere, and there two flat sides that meet in an edge behind, so that it is a point from every side when it bends, and cloth to fill the fold in front. */
export const elbowPoint = (a, out, r) => {
  const [back, side] = [-sin(a), abs(cos(a))];
  return lerp(r, back > 0 ? ((back / 0.0272) ** 1.7 + (side / 0.0228) ** 1.7) ** (-1 / 1.7) : lerp(0.0225, 0.0265, -back), exp(-(((out - 0.330) / 0.021) ** 2)));
};
/** Folds that cloth keeps at an elbow: ridges that leave its inner side and run out around the arm, and two rings of cloth pushed up over the wrist. */
export const elbowFolds = (a, out, deep = 0.0026) => {
  const side = Math.atan2(sin(a - PI / 2), cos(a - PI / 2));
  const ridge = [[0.300, 0.030, 0.85], [0.316, 0.016, 1], [0.337, -0.014, 1], [0.354, -0.030, 0.8]].reduce((s, [at, lean, much]) => s + much * exp(-(((out - at + lean * abs(side)) / 0.0052) ** 2)), 0);
  return deep * ridge * smooth(2.3, 0.5, abs(side)) + 0.5 * deep * (exp(-(((out - 0.402 + 0.006 * sin(a)) / 0.006) ** 2)) + exp(-(((out - 0.418 - 0.006 * sin(a + 1)) / 0.005) ** 2)));
};
export const legSkin = (s, y) => {
  const [hip, knee, foot] = [smooth(0.78, 0.92, y), smooth(0.501 + 0.065, 0.501 - 0.065, y), smooth(0.125, 0.08, y)];
  return mixSkins([[[[HIPS, 1]], hip], [[[`J_Bip_${s}_UpperLeg`, 1]], (1 - hip) * (1 - knee)], [[[`J_Bip_${s}_LowerLeg`, 1]], knee * (1 - foot)], [[[`J_Bip_${s}_Foot`, 1]], knee * foot]].filter(([, w]) => w > 0));
};

/** `trunk`: her chest and hips; `arms`, `legs`; `upper`: chest and arms, for the skin of a shoulder; `hug`: skirts lie on her hips before they open. */
export function measuring({ trunk, arms, legs, upper, hug = false }) {
  const waistRing = measure(trunk, [0, WAIST_Y, 0.034], 0.007);
  const lying = hug && hugging([...trunk.pos, ...legs.pos], waistRing);
  /** A point of cloth `d` below the waist; `flare` 1 is the skirt she already wears. */
  const skirtPoint = (theta, d, extra = 0, flare = 1) => {
    const dir = direction(theta);
    const free = max(0, d - 0.019);
    const r = (lying ? lying(theta, d, 0.27 * flare) : ringAt(waistRing, theta) + 0.05 * d + flare * (0.046 * (1 - exp(-free / 0.06)) + 0.29 * free)) + extra;
    return [dir[0] * r, WAIST_Y - d, axisZ(d) + dir[2] * r];
  };
  // ---- around the chest
  /** Cloth over her chest and shoulders, one ring at each height of `heights`, top to bottom. `gap(y)`: its room; `fall(theta, y, r)`: how it hangs; `swing`: how much of it goes with the skirt bones at the hem, the rest with her hips. */
  function top({ heights, gap, fall = (_, __, r) => r, columns = 96, hang = 0.12, swing = 1, smoothing = 2 }) {
    const rings = heights.map((y) => (y < 0.83 ? Array(RING).fill(0) : measure(trunk, [0, y, spineZ(y)], gap(y))).map((r, i) => fall((i / RING) * 2 * PI, y, r)));
    for (let pass = 0; pass < smoothing; pass++) for (let i = 1; i < rings.length - 1; i++) rings[i] = rings[i].map((r, k) => (rings[i - 1][k] + 2 * r + rings[i + 1][k]) / 4);
    const at = (theta, y) => {
      const i = clamp(heights.findLastIndex((h) => y <= h), 0, heights.length - 2);
      const r = lerp(ringAt(rings[i], theta), ringAt(rings[i + 1], theta), clamp((heights[i] - y) / (heights[i] - heights[i + 1])));
      const d = direction(theta);
      return [d[0] * r, y, spineZ(y) + d[2] * r];
    };
    // How far down the cloth each ring is, as she wears it: the paint is measured with it.
    const long = [0];
    for (let i = 1; i < heights.length; i++) long.push(long[i - 1] + rings[i].reduce((s, r, k) => s + hypot(r - rings[i - 1][k], heights[i] - heights[i - 1]), 0) / RING);
    const v = (y) => { const i = clamp(heights.findLastIndex((h) => y <= h), 0, heights.length - 2); return lerp(long[i], long[i + 1], (heights[i] - y) / (heights[i] - heights[i + 1])) / long.at(-1); };
    const skinAt = (p, theta) => mixSkins([[skinFrom(trunk, p, 8), 1 - smooth(0.985, 0.985 - hang, p[1]) + 1e-6], [mixSkins([[skirtSkin(theta, WAIST_Y - p[1]), swing], [[[HIPS, 1]], 1 - swing + 1e-6]]), smooth(0.985, 0.985 - hang, p[1])]]);
    const part = sheet(columns, heights.length - 1, (u, _, __, r) => {
      const theta = (u + 0.5) * 2 * PI;
      const pos = at(theta, heights[r]);
      return { pos, uv: [u, 0.002 + 0.996 * v(heights[r])], skin: skinAt(pos, theta) };
    }, (p) => [p[0], 0.02, p[2] - spineZ(p[1])]);
    return { part, at, v, long: long.at(-1), skinAt };
  }

  // ---- arms and legs
  const slices = (source, axis, others, side, count) => (out) => {
    const near = source.pos.map((p, i) => [abs(p[axis] * (axis ? 1 : side) - out), i]).filter(([, i]) => source.pos[i][0] * side > 0).sort((a, b) => a[0] - b[0]).slice(0, count);
    const middle = others.map((k) => (min(...near.map(([, i]) => source.pos[i][k])) + max(...near.map(([, i]) => source.pos[i][k]))) / 2);
    return { middle, radius: max(...near.map(([, i]) => hypot(source.pos[i][others[0]] - middle[0], source.pos[i][others[1]] - middle[1]))) };
  };
  /** Her arm at `out` metres from the middle of her body. Under the sleeves it is not in the file: there it is drawn between its two ends. */
  const armAt = (out) => {
    const at = slices(arms, 0, [1, 2], 1, 24);
    if (out > 0.178 && out < 0.336) { const [a, b] = [at(0.17), at(0.345)]; const t = (out - 0.17) / 0.175; return { middle: a.middle.map((x, k) => lerp(x, b.middle[k], t)), radius: lerp(a.radius, b.radius, t) }; }
    return at(out);
  };
  /** A sleeve: `radius(out, bare)` with `bare` the arm's own; `ripple(a, out)`: folds. */
  function sleeve(s, { from, to, rows, columns = 40, radius, ripple = () => 0, sag = () => 0, loose = () => 0 }) {
    const x0 = s === "L" ? 1 : -1;
    return sheet(columns, rows, (u, v) => {
      const out = lerp(from, to, v);
      const { middle, radius: bare } = armAt(out);
      // The seam runs under the arm.
      const a = u * 2 * PI + PI;
      const r = radius(out, bare) + ripple(a, out);
      const p = [x0 * out, middle[0] + cos(a) * r - sag(out) * (0.5 - 0.5 * cos(a)), middle[1] + sin(a) * r];
      const near = 1 - smooth(0.125, 0.2, out);
      const free = loose(out) * (0.5 - 0.5 * cos(a));
      const own = near ? mixSkins([[skinFrom(upper, p, 10), near], [armSkin(s, out), 1 - near + 1e-6]]) : armSkin(s, out);
      return { pos: p, uv: [x0 > 0 ? u : 1 - u, 0.003 + 0.994 * v], skin: free ? mixSkins([[own, 1 - free], [[[`Sleeve_${s}_0`, 1]], free]]) : own };
    }, (p) => { const { middle } = armAt(abs(p[0])); return [0, p[1] - middle[0], p[2] - middle[1]]; });
  }
  const legAt = (y) => slices(legs, 1, [0, 2], 1, 26)(min(y, 0.72));
  return { waistRing, skirtPoint, top, sleeve, armAt, legAt };
}
