// Her arm, once for everything: what it measures along its length and to each side, as bone and muscle make it. The body takes this shape and all that is
// worn moves with the skin under it, so a sleeve only says how far from her it stands (`docs/desenho.md`, "Braço").
import { clamp, lerp, smooth } from "./pano.mjs";

const { PI, sin, cos, abs, max, min, hypot, atan2, sqrt } = Math;
/** From the shoulder to the wrist, in metres from the middle of her, on the arm of the sample: the elbow is at 0.326. */
export const ELBOW = 0.326;
/**
 * [out, up, down, front, back] in millimetres from the bone, arms held out and palms down: up is the outer side of an arm that hangs, front the side of
 * the thumb. Never the same on two sides: the muscle under the shoulder ends higher outside than the one inside, the forearm is fullest a hand's width
 * under the elbow, higher on the side of the thumb, and from there it runs out to a wrist that is flat.
 */
export const ARM = [
  [0.120, 31, 33, 33, 31], [0.150, 29.5, 30, 31.5, 30], [0.180, 27.5, 28.5, 31, 29], [0.210, 26.5, 27.5, 30, 28.5], [0.240, 25.5, 26.5, 28.5, 27.5], [0.270, 24.5, 25.5, 26.5, 26.5],
  [0.300, 23.6, 24.6, 24.4, 25.2], [0.326, 23.8, 24.4, 23.6, 25.4], [0.350, 24.5, 24, 26.5, 24.8], [0.375, 24.2, 24.4, 27.6, 25.4], [0.400, 22.6, 23.4, 25.8, 24.4], [0.430, 20.4, 21.2, 23.6, 22.6],
  [0.460, 18, 18.8, 21.4, 21], [0.490, 15.8, 16.6, 19.4, 19.4], [0.520, 14.4, 15, 18.4, 18.6], [0.550, 13.8, 14.4, 18.4, 18.8],
];
const AROUND = 24;
/** The radius to the side `a`, 0 up and a quarter of a turn to the front, of a section that is an oval on each of its quarters. */
const oval = ([up, down, front, back], a) => { const [c, s] = [cos(a), sin(a)]; return 1 / sqrt((c / (c > 0 ? up : down)) ** 2 + (s / (s > 0 ? front : back)) ** 2); };
export function armOf(sheet = ARM) {
  return (out, a) => {
    const k = clamp(sheet.findLastIndex(([x]) => out >= x), 0, sheet.length - 2), [p, q] = [sheet[k], sheet[k + 1]], [o, r] = [sheet[max(0, k - 1)], sheet[min(sheet.length - 1, k + 2)]];
    const t = clamp((out - p[0]) / (q[0] - p[0])), h = (i) => { const [m, n] = [((q[i] - o[i]) / (q[0] - o[0])) * (q[0] - p[0]), ((r[i] - p[i]) / (r[0] - p[0])) * (q[0] - p[0])]; return (2 * t ** 3 - 3 * t * t + 1) * p[i] + (t ** 3 - 2 * t * t + t) * m + (3 * t * t - 2 * t ** 3) * q[i] + (t ** 3 - t * t) * n; };
    return oval([h(1), h(2), h(3), h(4)], a) / 1000;
  };
}

/** What an arm in a file measures: `at(out)` its middle [y, z] and `radius(out, a)`. `points`: of its skin, on one side of her or on both. */
export function measured(points, from = 0.105, to = 0.560, steps = 26) {
  const rows = Array.from({ length: steps }, (_, i) => {
    const out = lerp(from, to, i / (steps - 1)), near = points.filter(([x]) => abs(abs(x) - out) < 0.013);
    const middle = [1, 2].map((k) => (min(...near.map((p) => p[k])) + max(...near.map((p) => p[k]))) / 2);
    const ring = Array.from({ length: AROUND }, (_, j) => {
      const a = (j / AROUND) * 2 * PI; let best = 0;
      // Between two points of a coarse mesh the skin is a straight line: what counts is how far it reaches this way.
      for (const [x, y, z] of near) { const [dy, dz] = [y - middle[0], z - middle[1]], r = hypot(dy, dz), away = abs(((atan2(dz, dy) - a + 5 * PI) % (2 * PI)) - PI); if (away < 0.42) best = max(best, r * (1 - 0.25 * away) * (1 - (abs(abs(x) - out) / 0.013) * 0.04)); }
      return best;
    });
    const known = ring.map((r, j) => r || max(ring[(j + 1) % AROUND], ring[(j + AROUND - 1) % AROUND]));
    return { out, middle, ring: known.map((r, j) => (known[(j + 1) % AROUND] + 2 * r + known[(j + AROUND - 1) % AROUND]) / 4) };
  });
  const between = (out) => { const x = clamp((out - from) / (to - from)) * (steps - 1), i = min(Math.floor(x), steps - 2); return [rows[i], rows[i + 1], x - i]; };
  return {
    at: (out) => { const [p, q, t] = between(out); return [0, 1].map((k) => lerp(p.middle[k], q.middle[k], t)); },
    radius: (out, a) => { const [p, q, t] = between(out), j = (((a / (2 * PI)) % 1) + 1) % 1 * AROUND, i = Math.floor(j) % AROUND, ring = (r) => lerp(r.ring[i], r.ring[(i + 1) % AROUND], j - Math.floor(j)); return lerp(ring(p), ring(q), t); },
  };
}

/** Gives the function that moves her skin, and all that lies on it, from the arm `was` to the one of `sheet`. */
export function reshapeArm(was, sheet) {
  const arm = armOf(sheet);
  return ([x, y, z]) => {
    const out = abs(x), share = smooth(0.112, 0.158, out) * smooth(0.556, 0.528, out);
    if (!share || y < 1.05) return [x, y, z];
    const [my, mz] = was.at(out), [dy, dz] = [y - my, z - mz], r = hypot(dy, dz); if (r < 1e-5 || r > 0.14) return [x, y, z];
    const a = atan2(dz, dy), old = was.radius(out, a), more = (arm(out, a) - old) * share;
    // Skin and what lies on it move as one; what is inside of it shrinks with it.
    const k = (r + more * (r < old ? r / old : 1)) / r;
    return [x, my + dy * k, mz + dz * k];
  };
}
