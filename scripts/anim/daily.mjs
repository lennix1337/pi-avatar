// What he sees nearly all day: how she passes the time standing, how she talks and how she sits.
//
// Everything here has something she wants in it, a pause where she looks at what she did, and no side that copies the other.
// A clip that stands leaves the shared stance and comes back to it; the ones that talk and sit are closed loops.
import * as M from "./motion.mjs";
import { BALL, STANCE, hand } from "./act.mjs";
import { arm, armBeats, behind, belly, clasp, claspOver, curl, fly, heart, mouth, moved, palmUp, pop, ready, rise, to, waist } from "./actions.mjs";

const { PI, sin, cos, abs, max, min, hypot } = Math, RAD = PI / 180, SIDES = ["left", "right"];
const FIELDS = ["x", "z", "turn", "ball", "air", "toe"];
/**
 * Feet that move on purpose, as [t, { x, z, turn, ball, air, toe }] away from the stance; what is left out goes back to it.
 * The place is that of the toes, and the foot turns on them. One that changes place steps there, unless `slide` keeps it on
 * the floor; it only travels while it is off it. With `loop` the last key leads to the first. `lift`: more of `ball`, by side and time.
 */
const steps = (keys, { loop, lift = () => 0 } = {}) => {
  const full = Object.fromEntries(SIDES.map((s) => { const k = [...(keys[s] ?? [])]; if (!k.length || k[0][0] > 0) k.unshift([0, {}]); if (loop) k.push([loop, k[0][1]]); return [s, k]; }));
  return (time) => Object.fromEntries(SIDES.map((s) => {
    const k = full[s], t = loop ? time % loop : time; let i = 0; while (i < k.length - 1 && k[i + 1][0] <= t) i += 1;
    const a = k[i][1], b = k[i + 1]?.[1] ?? a, u = b === a ? 0 : (t - k[i][0]) / (k[i + 1][0] - k[i][0]), off = [a, b].map((q) => (q.air ?? 0) > 0), far = b.slide ? 0 : hypot((b.x ?? 0) - (a.x ?? 0), (b.z ?? 0) - (a.z ?? 0)), hop = far > 0.004 && !off[0] && !off[1];
    const ways = hop ? M.ease((u - 0.16) / 0.68) : off[0] === off[1] ? M.ease(u) : off[1] ? M.ease((u - 0.2) / 0.8) : M.ease(u / 0.8), now = Object.fromEntries(FIELDS.map((n) => [n, (a[n] ?? 0) + ((b[n] ?? 0) - (a[n] ?? 0)) * (n === "ball" || n === "air" || n === "toe" ? M.ease(u) : ways)]));
    const { x, z, turn } = STANCE[s], old = turn * RAD, yaw = (turn + now.turn) * RAD, long = -BALL[1];
    return [s, { x: x + now.x + long * (sin(old) - sin(yaw)), z: z + now.z + long * (cos(old) - cos(yaw)), turn: turn + now.turn, ball: now.ball + lift(s, t), toe: now.toe, ...(hop && { pitch: 5 * sin(PI * u) }), air: now.air + (hop ? min(0.045, 0.014 + far * 0.35) * sin(PI * u) ** 2 : 0) }];
  }));
};
const back = (s, ...keys) => [...keys, [s - 0.25, {}]];
/** One shape of the fingers for a while on each hand: [shape, from, until]. */
const shapes = (left, right) => ({ ...(left && { left: curl(...left) }), ...(right && { right: curl(...right) }) });
const lids = (...keys) => keys.map(([t, v]) => [t, v, v]);

// Hands. x grows away from the midline.
const glass = hand("chest", [0.15, 0.185, 0.29], [0.02, 1, 0.1], [-0.05, 0, 1], [0.8, -1, -0.1]);
const hem = hand("hips", [0.225, 0.02, 0.075], [0.25, -1, 0.15], [-0.3, 0.1, -1], [0.7, -0.3, -0.8]);
const flung = (x = 0.36, y = 0.12, z = 0.1) => hand("chest", [x, y, z], [0.9, 0.5, 0.25], [-0.1, -0.6, 0.8], [0.4, -1, -0.35]);
/** On the way round the skirt: in front of it, and beside it. */
const before = hand("hips", [0.15, 0.05, 0.225], [-0.2, -0.35, 1], [-0.7, -0.6, 0], [0.85, -0.2, -0.7]), beside = hand("hips", [0.24, 0.0, 0.03], [0.1, -1, 0.2], [-0.9, 0, -0.3], [0.8, 0, -0.9]);
const cradle = hand("chest", [-0.035, -0.135, 0.165], [-1, 0.12, 0.05], [0, 0.9, -0.45], [0.8, -0.7, -0.1]);
/** Arms folded in a cross under the bust: the left hand is tucked under the right arm, and the right one lies open round the left upper arm. */
export const under = hand("chest", [-0.001, -0.072, 0.095], [-0.545, 0.018, -0.138], [0.723, -0.607, -1.825], [1.386, -0.646, 0.544]), over = hand("chest", [0.012, -0.008, 0.234], [-1.908, -0.31, -0.412], [-3.681, -0.251, -3.034], [1.218, -0.272, 0.301]);

const idle = (emotions, weight, make, more = {}) => ({ kind: "idle", emotions, weight, in: 0.5, out: 0.6, make, ...more });
const talk = (emotions, weight, make, more = {}) => ({ kind: "talk", loop: true, emotions, weight, in: 0.5, out: 0.6, make, ...more });
const rest = (emotions, weight, make, more = {}) => ({ kind: "rest", loop: true, emotions, weight, in: 0.6, out: 0.5, make, ...more });

/** Standing about. `pose` is the shared way of acting over the living stance. */
export const idles = (pose) => ({
  // The weight goes over one leg, a hand finds the waist; when that leg tires she changes, and lets herself drop a little.
  idle_weight: idle(["neutral", "bored", "relaxed", "serious", "smug"], 1, () => pose(9.4, {
    right: arm(9.4, [1.5, moved(waist, 0.02, 0.0, 0.01)], [1.9, waist], [4.7, waist], [5.7, 0]), left: arm(9.4, [6.3, 0], [7.1, moved(behind, 0.02, 0.0)], [8.2, moved(behind, 0.02, 0.0)]), fingers: shapes(["soft", 6.8, 8.7], ["soft", 1.4, 5.2]),
    feet: steps({ left: back(9.4, [0.8, {}], [1.5, { ball: 23, turn: 10 }], [4.7, { ball: 20, turn: 12 }], [5.5, {}]), right: back(9.4, [5.6, {}], [6.2, { x: -0.03, z: 0.03, turn: -10 }], [8.3, { x: -0.03, z: 0.03, turn: -10 }]) }),
    hips: to(9.4, [0.6, 1.2, -0.3, 0], [1.6, -6.6, -1.4, 0.2], [2.05, -6, -0.8, 0.2], [4.5, -6.3, -1.1, 0], [5, -6.8, -1.9, 0], [6.2, 3.6, -1.2, 0.3], [6.6, 3, -0.6, 0.3], [8.1, 3.4, -0.8, 0.1]),
    turns: { hips: to(9.4, [0.6, 0, 2, 1], [1.6, 0, -9, -8], [2.1, 0, -7.5, -7], [4.8, 0, -9, -7.5], [6.2, 0, 7, 5], [8.1, 0, 5, 4.5]), torso: to(9.4, [0.6, 1, 0, -2], [1.75, 0, 8, 10], [2.2, -1, 6, 8.5], [4.8, 3, 8, 9], [6.35, -1, -6, -6.5], [8.1, 1, -4, -6]), look: to(9.4, [0.5, 3, 6, 0], [1.8, -1, -8, -7], [2.7, 0, -20, -5], [3.7, -3, -17, -3], [4.4, 3, 9, -8], [5.2, 8, 6, 0], [6.5, -3, -4, 7], [7.6, 0, 12, 6], [8.4, 2, 5, 2]) },
  }), { in: 0.6, out: 0.7 }),

  // Something went by: she leans after it one way, then so far the other way that a boot leaves the floor.
  idle_look: idle(["neutral", "confused", "bored", "surprised"], 1, () => pose(7.8, {
    left: arm(7.8, [1.1, moved(heart, 0.01, -0.01, 0.01)], [2.5, moved(heart, 0.01, -0.01, 0.01)], [3.3, beside], [4.2, moved(hem, 0.06, 0.05)], [5.3, moved(hem, 0.05, 0.03)], [6.2, beside]), right: arm(7.8, [3.6, moved(waist, 0.01)], [5.4, waist]), fingers: shapes(["soft", 1, 6.4], ["soft", 3.5, 6]),
    feet: steps({ right: back(7.8, [0.7, {}], [1.3, { x: -0.02, ball: 26, turn: 8 }], [2.5, { x: -0.02, ball: 26, turn: 8 }], [3.1, {}]), left: back(7.8, [3.6, {}], [4.3, { x: 0.075, z: -0.02, air: 0.055, turn: 8 }], [5.2, { x: 0.065, z: -0.02, air: 0.045, turn: 8 }], [5.8, {}]) }),
    hips: to(7.8, [0.5, -0.8, 0, 0], [1.3, 4.4, -0.7, 0.3], [2.4, 4.8, -0.9, 0.5], [3, 1, -1.2, 0], [4.2, -6.8, -0.6, 0.3], [5.2, -6.6, -0.5, 0.3], [5.9, -1, -1, 0], [6.6, 0.6, 0, 0]),
    turns: { hips: to(7.8, [1.3, 0, 5, 3], [2.4, 0, 6, 3], [4.3, 0, -8, -6], [5.2, 0, -7, -5], [6, 0, 0, 0]), torso: to(7.8, [0.5, 1, -3, 1], [1.3, 2, 9, -6], [2.2, 4, 13, -11], [3, 1, 0, 0], [4.3, 4, -9, 16], [5.1, 3, -11, 14], [5.9, -3, 0, 0], [6.7, 1, 2, 0]), look: to(7.8, [0.35, 3, -5, 0], [1, -4, 20, 2], [1.8, 0, 21, -6], [2.4, -5, 15, -2], [2.9, 6, 2, 0], [3.7, 2, -13, 3], [4.5, 1, -17, 9], [5.1, -7, -11, 6], [5.7, 5, -3, 0], [6.4, -3, 2, -8], [7, 0, 0, -6]) },
  })),

  // Rocks on her heels until they get the better of her, saves it with both arms and checks whether anyone saw.
  idle_heels: idle(["neutral", "happy", "bored", "teasing", "relaxed"], 0.8, () => pose(7.2, {
    left: arm(7.2, [0.7, behind], [2.75, behind], [3.1, hand("hips", [0.25, 0.06, 0.02], [0.35, -0.8, 0.2], [-0.7, -0.4, 0.2], [0.8, -0.4, -0.7])], [3.38, flung(0.4, 0.15, 0.08)], [3.64, flung(0.35, 0.02, 0.2)], [3.9, flung(0.38, 0.1, 0.1)], [4.25, flung(0.3, -0.06, 0.16)], [4.9, moved(heart, 0, 0.0)], [5.9, moved(heart, 0, -0.006)]),
    right: arm(7.2, [0.76, behind], [2.7, behind], [3.04, hand("hips", [0.24, 0.05, 0.04], [0.35, -0.8, 0.2], [-0.7, -0.4, 0.2], [0.8, -0.4, -0.7])], [3.3, flung(0.36, 0.05, 0.16)], [3.56, flung(0.4, 0.2, 0.06)], [3.85, flung(0.34, 0.0, 0.18)], [4.3, flung(0.28, -0.1, 0.14)], [5.1, moved(behind, 0.05, -0.06, 0.02)], [6, moved(behind, 0.05, -0.06, 0.02)]),
    fingers: { left: [[0, "relaxed"], [0.7, "soft"], [3.2, "open", 0.2], [4.9, "soft", 0.4], [6.6, "relaxed", 0.5]], right: [[0, "relaxed"], [0.7, "soft"], [3.15, "open", 0.2], [4.9, "soft", 0.4], [6.6, "relaxed", 0.5]] },
    feet: steps({ left: back(7.2, [0.8, {}], [1.25, { toe: 15 }], [1.75, {}], [1.95, {}], [2.45, { toe: 17 }], [2.7, { toe: 15 }], [3.1, { toe: 27 }], [3.35, { toe: 24 }], [3.62, {}]), right: back(7.2, [0.84, {}], [1.3, { toe: 14 }], [1.8, {}], [2, {}], [2.5, { toe: 18 }], [2.75, { toe: 16 }], [3.1, { toe: 25 }], [3.2, { toe: 22 }], [3.45, { x: -0.03, z: -0.1, turn: -8 }], [4.5, { x: -0.03, z: -0.1, turn: -8 }], [5, {}]) }),
    hips: to(7.2, [0.7, 0, 0, 1.4], [1.25, -0.6, 0.2, -3.6], [1.85, -0.5, -0.6, 2], [2.45, 0.8, 0.2, -4], [2.75, 0.8, 0.1, -3.6], [3.12, 0.6, -0.6, -7.5], [3.5, -1.2, -4.6, -5.6], [3.85, -0.6, -2.4, -2.4], [4.4, 0.4, -1.4, 0.6], [5.2, 0.8, -0.2, 0]),
    turns: { torso: to(7.2, [0.7, 4, 0, 0], [1.25, 0, 0, 2], [1.85, 5, 0, 0], [2.45, 0, 0, -2], [2.8, 3, 0, -1], [3.12, 17, 4, 5], [3.45, 12, -8, -8], [3.8, 14, 6, 5], [4.4, 5, 0, 0], [5, -2, 2, 0], [6, 0, 0, 0]), look: to(7.2, [0.7, 4, 5, 0], [1.3, -5, 4, 5], [1.9, 5, 0, 4], [2.5, -6, -6, -6], [2.9, 0, -4, -4], [3.15, 14, 0, 0], [3.8, 12, -4, 0], [4.35, 5, 0, 0], [4.65, 2, 24, 2], [5.1, 2, 21, 3], [5.45, 2, -20, 0], [5.85, 1, -17, -2], [6.4, 3, 2, 8]), leftShoulder: to(7.2, [3.05, 0, 0, 0], [3.3, 0, 0, 10], [4.4, 0, 0, 5], [5, 0, 0, -3]), rightShoulder: to(7.2, [3.05, 0, 0, 0], [3.3, 0, 0, -10], [4.4, 0, 0, -5], [5, 0, 0, 3]) },
  }), { mouth: [[2.95, 0, 0], [3.1, 0.35, 0.7], [3.9, 0.15, 0.6], [4.5, 0, 0]], eyes: lids([4.7, 0], [4.9, 1], [5.2, 1], [5.4, 0]), props: [pop("drop", 4.4, 1.3, [0.13, 0.15, 0.1], 0.9)] }),

  // Hands behind her back, draws a flake of frost on the floor with the tip of her boot, and is pleased with it.
  idle_frost: idle(["neutral", "embarrassed", "relaxed", "bored", "happy"], 0.8, () => {
    const at = (a, r) => ({ x: -0.09 + r * cos(a), z: 0.17 + r * sin(a), ball: 41, turn: -4, slide: true });
    return pose(8, {
      left: arm(8, [0.8, behind], [6.8, behind]), right: arm(8, [0.86, moved(behind, -0.01, -0.03, -0.015)], [5.1, moved(behind, -0.01, -0.03, -0.015)], [5.45, beside], [5.8, before], [6.25, clasp], [6.9, clasp], [7.3, before]), fingers: shapes(["soft", 0.7, 7.4], ["chin", 0.7, 7.4]),
      feet: steps({ right: back(8, [0.7, {}], [1.3, at(0.4, 0.07)], ...Array.from({ length: 9 }, (_, i) => [1.6 + i * 0.3, at(i * 1.45 + 0.4, i < 5 ? 0.075 : 0.045)]), [4.4, at(0, 0)], [5.2, { x: -0.02, z: 0.04, turn: 0 }], [6.9, { x: -0.02, z: 0.04, turn: 0 }]) }),
      hips: to(8, [0.7, 0.4, -0.3, 0], [1.4, 3.4, -1.2, -1.4], [2.6, 3.8, -1.5, -1.6], [4, 3.3, -1.3, -1.4], [5.3, 0.6, -0.8, 0.3], [6.2, -1.4, -1, 0.8]),
      turns: { hips: to(8, [1.4, 0, 8, 4], [2.6, 0, 4, 4.5], [4, 0, 9, 4], [5.4, 0, 0, 0]), torso: to(8, [0.6, -2, 0, 0], [1.4, 9, -6, -5], [2.6, 11, 1, -6], [4, 9, -7, -5], [5.4, 13, -5, 2], [6.3, 1, 3, -2]), look: to(8, [0.6, 5, -4, 0], [1.4, 17, -8, -4], [2.3, 18, -3, -6], [3.1, 17, -9, -3], [4, 18, -4, -5], [4.7, 14, -6, 9], [5.5, 17, -9, 11], [6.1, 4, 0, 5], [6.6, -3, 3, 9], [7.2, 0, 2, 6]) },
    });
  }, { away: true, props: [{ shape: "ice_flake", bone: "hips", turn: [-66, 0, 0], over: true, keys: [[1.4, -0.3, -0.85, 0.27, 0.2, 0], [1.9, -0.3, -0.85, 0.27, 0.5, 0.8], [4.2, -0.3, -0.85, 0.27, 1.15, 1], [5.2, -0.24, -0.85, 0.27, 1.2, 1], [6.6, -0.22, -0.85, 0.27, 1.2, 1], [7.6, -0.23, -0.85, 0.27, 1.25, 0]] }] }),

  // A flake comes down; she lets it land, brings it close, and it melts before she is done looking.
  idle_snowflake: idle(["neutral", "relaxed", "happy", "sad"], 0.8, () => {
    const wait = palmUp(0.17, 0.05, 0.27), near = hand("chest", [0.07, 0.035, 0.225], [-0.5, 0.3, 0.75], [-0.25, 0.95, -0.15], [0.85, -1, -0.25]), under = moved(near, -0.02, -0.035, 0.012);
    return pose(8.4, {
      right: arm(8.4, [1.7, moved(wait, 0.03, -0.05)], [2.3, wait], [3.05, moved(wait, 0, 0.012)], [3.25, moved(wait, 0, -0.02)], [4.2, near], [5.7, moved(near, 0.004, 0.012)], [6.3, hand("chest", [0.12, -0.02, 0.24], [0.15, -0.15, 1], [-0.25, -0.9, 0.3], [0.8, -1, -0.3])], [6.55, moved(ready, 0.03, -0.03, 0.03)]), left: arm(8.4, [3.3, 0], [3.8, before], [4.4, under], [5.7, moved(under, 0, 0.01)], [6.5, moved(clasp, 0, 0.02)], [7.2, moved(clasp, 0, 0.02)]),
      fingers: { left: curl("cup", 4.2, 6.6), right: [[0, "relaxed"], [1.7, "open", 0.5], [4.1, "cup", 0.4], [6.25, "open", 0.2], [7.4, "relaxed", 0.6]] },
      feet: steps({ left: back(8.4, [3.4, {}], [4, { ball: 15 }], [5.8, { ball: 15 }], [6.4, {}]) }, { lift: (_, t) => 11 * M.ease((t - 1.9) / 0.5) * (1 - M.ease((t - 3) / 0.35)) }),
      hips: to(8.4, [0.7, 0.6, 0, 0], [2.2, -2.2, 0.9, 1], [3.1, -2, 0.8, 1], [3.5, -2, -1.3, 0.4], [4.4, -3.2, -1, -0.4], [5.8, -2.8, -1, -0.4], [6.7, 0.6, -0.4, 0]),
      turns: { hips: to(8.4, [2.2, 0, -6, -2], [4.4, 0, -3, -4], [6.6, 0, 1, 0]), torso: to(8.4, [0.8, -3, -3, 0], [2.2, -6, -12, 2], [3.1, -3, -11, 2], [4.4, 7, -3, 5], [5.7, 8, -3, 5], [6.6, 1, 2, 0]), look: to(8.4, [0.5, 0, 4, 0], [1.05, -17, -19, 0], [1.9, -13, -15, -2], [2.6, -4, -14, -4], [3.2, 9, -10, -6], [4.4, 15, -7, 6], [5.4, 17, -7, 8], [5.95, 13, -4, 2], [6.5, -2, 0, -8], [7.3, 1, 0, -6]) },
    });
  }, { away: true, mouth: [[1, 0, 0], [1.3, 0.1, 0.35], [2.2, 0, 0], [5.5, 0, 0], [5.8, 0, 0.45], [6.4, 0, 0]], props: [{ shape: "ice_flake", bone: "upperChest", turn: "camera", over: true, spin: 55, keys: [[0.5, -0.36, 0.52, 0.2, 0.5, 0], [0.8, -0.33, 0.46, 0.22, 0.62, 1], [1.4, -0.21, 0.36, 0.26, 0.62, 1], [2, -0.25, 0.27, 0.28, 0.62, 1], [2.6, -0.16, 0.19, 0.3, 0.62, 1], [3.15, -0.135, 0.105, 0.33, 0.6, 1], [3.4, -0.135, 0.095, 0.33, 0.6, 1], [4.2, -0.04, 0.1, 0.28, 0.6, 1], [5.1, -0.035, 0.11, 0.28, 0.52, 1], [5.8, -0.035, 0.1, 0.28, 0.2, 0]] }], fx: [{ kind: "dust", bone: "upperChest", at: [-0.035, 0.1, 0.28], from: 5.4, until: 6.4, count: 16, size: 0.09 }] }),

  // Hums to herself with a finger for a baton; the hips have their own idea of the beat.
  idle_hum: idle(["neutral", "happy", "relaxed", "excited"], 0.9, () => {
    const s = 8.4, n = 24, lead = Array.from({ length: n }, (_, i) => { const a = (i / 4) * PI, k = i > 13 && i < 18 ? 0.35 : 1; return [(i * s) / n, hand("chest", [0.22 + 0.075 * k * sin(a), 0.1 + 0.055 * k * sin(2 * a + 0.4) + (i > 17 ? 0.03 : 0), 0.21 + 0.02 * k * cos(a)], [-0.1 + 0.45 * k * sin(a + 0.5), 1, 0.35], [-0.35, -0.25, 1], [0.8, -1, -0.2])]; });
    return pose(s, {
      loop: true, right: lead, left: [[0, moved(waist, 0, 0.004)], [4, waist]], fingers: { left: [[0, "soft"]], right: [[0, "point"]] },
      feet: steps({ right: [[0, {}], [0.7, { toe: 13 }], [1.05, {}], [1.4, { toe: 13 }], [1.75, {}], [2.1, { toe: 13 }], [2.45, {}], [5.6, {}], [5.95, { toe: 13 }], [6.3, {}], [6.65, { toe: 14 }], [7, {}]] }, s),
      hips: [[0, 2.8, -0.4, 0], [1.4, 4.4, -1.1, 0], [2.7, -3.6, -0.8, 0.3], [3.9, -5, -1.3, 0], [5, 2, -0.6, 0.4], [6.6, 4.2, -1.1, 0]],
      turns: { hips: [[0, 0, 4, 3], [1.4, 0, 6, 4.5], [2.8, 0, -6, -4], [4, 0, -8, -5.5], [5.2, 0, 3, 2], [6.8, 0, 6, 4]], torso: [[0, -2, -5, -4], [1.5, -1, -8, -9], [2.9, -3, 6, 6], [4.1, 0, 9, 10], [5.3, -3, -2, -2], [6.9, -1, -8, -8]], look: [[0, 1, -5, 7], [0.7, 5, -6, 3], [1.4, -2, -5, 10], [2.1, 4, -2, 4], [2.9, -3, 5, -9], [4, 6, 8, -12], [4.9, -7, 0, -3], [5.7, -9, -6, 5], [6.5, 3, -7, 10], [7.5, -2, -5, 4]] },
    });
  }, { loop: true, in: 0.7, out: 0.7, eyes: lids([0, 1], [3.8, 1], [4.1, 0], [6.2, 0], [6.5, 1], [8.4, 1]), mouth: [[0, 0, 0.3], [0.7, 0.12, 0.2], [1.4, 0, 0.35], [2.1, 0.15, 0.15], [2.8, 0, 0.3], [3.8, 0, 0], [6.3, 0, 0], [6.8, 0.15, 0.2], [7.6, 0, 0.35], [8.4, 0, 0.3]], props: [fly("music", "head", 0.8, [0.17, 0.1, 0.05, 0.5], [0.22, 0.2, 0.05, 0.9, 0.55], [0.18, 0.3, 0.05, 0.8, 0.5]), fly("music", "head", 5.7, [-0.2, 0.12, 0.05, 0.5], [-0.17, 0.22, 0.05, 0.85, 0.5], [-0.22, 0.31, 0.05, 0.75, 0.5])] }),

  // The bow on her chest is never quite even: one side, the other, a pat, and she shows it.
  idle_bow: idle(["neutral", "smug", "happy", "embarrassed", "serious"], 0.9, () => {
    const loop = hand("chest", [0.082, 0.04, 0.155], [-0.62, 0.75, 0.05], [-0.4, -0.15, -1], [0.95, -0.75, 0]);
    return pose(6.8, {
      left: arm(6.8, [0.9, loop], [1.3, moved(loop, 0.03, 0.012, 0.008)], [1.6, moved(loop, 0.004)], [2.05, moved(loop, 0.028, 0.028, 0.01)], [2.5, loop], [3.3, moved(waist, 0.01)], [3.7, waist], [5.5, waist]), right: arm(6.8, [0.96, loop], [1.34, moved(loop, 0.028, 0.006, 0.008)], [1.66, moved(loop, 0.002, -0.004)], [2.1, moved(loop, 0.012, -0.022)], [2.5, loop], [2.75, moved(heart, -0.01, 0.005, 0.03)], [2.93, moved(heart, -0.01, 0, 0)], [3.12, moved(heart, -0.01, 0.005, 0.028)], [3.3, moved(heart, -0.01, 0, 0)], [3.78, beside], [4.3, moved(behind, 0.03, -0.02)], [5.5, moved(behind, 0.03, -0.02)]),
      fingers: { left: [[0, "relaxed"], [0.9, "pinch"], [3.2, "fist", 0.5], [6.2, "relaxed", 0.6]], right: [[0, "relaxed"], [0.9, "pinch"], [2.7, "flat", 0.25], [4, "soft", 0.5], [6.2, "relaxed", 0.6]] },
      feet: steps({ right: back(6.8, [3, {}], [3.6, { x: -0.025, z: 0.05, turn: -14 }], [5.5, { x: -0.025, z: 0.05, turn: -14 }]) }),
      hips: to(6.8, [0.8, -0.6, -0.8, -0.4], [2.5, 0.4, -1, -0.5], [3, 0.6, -1.4, -0.3], [3.8, 4, 0.2, 0.8], [5.4, 3.7, 0, 0.7]),
      turns: { hips: to(6.8, [3.1, 0, 0, 0], [3.8, 0, 8, 5.5], [5.4, 0, 7, 5]), torso: to(6.8, [0.4, -3, 0, 0], [1, 5, 0, 0], [2.1, 6, 0, -4], [2.9, 5, 0, 0], [3.8, -8, -13, -6], [4.5, -7, -11, -5], [5.4, -6, -11, -5]), look: to(6.8, [0.4, 4, 0, 0], [0.95, 21, 4, 3], [1.5, 20, -6, -5], [2.1, 21, 5, 9], [2.6, 19, 0, 2], [3.05, 14, 0, 0], [3.8, -7, 15, 5], [4.4, -5, 9, 9], [5.3, -5, 11, 8]), leftShoulder: to(6.8, [1, 0, 0, 5], [2.6, 0, 0, 4], [3.8, 0, 0, -3]), rightShoulder: to(6.8, [1, 0, 0, -5], [2.6, 0, 0, -4], [3.8, 0, 0, 3]) },
    });
  }, { eyes: lids([3.7, 0], [3.9, 1], [4.4, 1], [4.6, 0]), props: [pop("sparkle", 3.8, 0.6, [0.15, 0.17, 0.08], 0.75)] }),

  // Braids the lock over her shoulder down to its end, looks at it, and throws it back.
  idle_braid: idle(["neutral", "relaxed", "bored", "embarrassed"], 0.7, () => {
    const own = (y) => hand("chest", [0.125, y, 0.15], [-0.55, 0.55, 0.45], [-0.75, 0.1, -0.6], [0.9, -0.9, -0.15]), across = (y) => hand("chest", [-0.045, y + 0.005, 0.185], [-0.7, 0.6, 0.1], [0.1, -0.1, -1], [0.95, -0.75, 0.05]);
    const row = (i) => 0.02 - i * 0.017, turn = (f, d) => Array.from({ length: 9 }, (_, i) => [1.3 + i * 0.36, moved(f(row(i)), i % 2 === d ? 0.026 : -0.008, 0, i % 2 === d ? 0.014 : 0)]);
    return pose(8, {
      left: arm(8, [0.8, own(0.05)], ...turn(own, 0), [4.7, own(-0.13)], [5.5, own(-0.1)], [6, hand("head", [0.17, -0.09, 0.1], [0.1, 0.9, -0.1], [-0.6, 0, -0.8], [1, -0.7, 0.1])], [6.35, hand("head", [0.22, -0.03, -0.02], [0.5, 0.8, -0.5], [-0.2, -0.3, -0.9], [1, -0.7, 0.1])]), right: arm(8, [0.48, before], [0.98, across(0.04)], ...turn(across, 1), [4.7, across(-0.12)], [5.3, moved(belly, 0.02, 0.02)], [6.4, moved(belly, 0.03, 0.0)]),
      fingers: { left: [[0, "relaxed"], [0.8, "pinch"], [5.9, "flat", 0.3], [7.2, "relaxed", 0.5]], right: [[0, "relaxed"], [0.8, "pinch"], [5.2, "soft", 0.4], [7.2, "relaxed", 0.5]] },
      feet: steps({ left: back(8, [0.6, {}], [1.2, { ball: 20, turn: 10 }], [5.6, { ball: 18, turn: 10 }], [6.2, {}]) }),
      hips: to(8, [1.2, -4.6, -1, 0], [3, -5, -1.2, 0], [4.9, -4.5, -1, 0], [6, -1, -0.6, 0], [6.5, 1.4, 0, 0.4]),
      turns: { hips: to(8, [1.2, 0, -5, -5.5], [4.9, 0, -4, -5], [6.3, 0, 3, 1]), torso: to(8, [1.2, 5, 9, 9], [3, 7, 10, 10], [4.8, 8, 9, 10], [5.9, 2, 6, 3], [6.4, -5, -8, -3], [7, -2, -4, -1]), look: to(8, [0.6, 3, 10, 0], [1.3, 14, 13, -3], [2.6, 15, 15, -7], [3.8, 17, 13, -4], [4.6, 18, 13, -10], [5.4, 10, 12, -4], [5.9, 9, 10, 6], [6.35, -8, -14, -7], [6.9, -3, -5, 4], [7.4, 0, 0, 3]) },
    });
  }, { away: true }),

  // Holds her nails up to the light, blows on them, rubs them on her chest: perfect, of course.
  idle_nails: idle(["neutral", "smug", "bored", "teasing", "relaxed"], 0.8, () => {
    const show = hand("chest", [0.13, 0.115, 0.265], [0.05, 1, 0.3], [-0.25, -0.2, 1], [0.7, -1, -0.15]), close = hand("head", [0.045, -0.12, 0.17], [-0.6, 0.65, 0.35], [-0.2, -0.5, -0.75], [0.8, -1, 0]), rub = moved(heart, 0.0, 0.0, 0.004);
    return pose(8.2, {
      left: arm(8.2, [0.5, before], [1, moved(cradle, 0.004, 0.012, 0.01)], [3, cradle], [6.7, cradle], [7.4, before]), right: arm(8.2, [0.95, show], [1.5, moved(show, 0.012, 0.012)], [2.4, moved(show, 0.0, 0.0, -0.01)], [3.1, close], [3.9, close], [4.3, rub], ...armBeats(4.45, 6, 0.15, (s, k) => moved(rub, 0.004 + s * 0.016 * k, s * 0.004), 0.3), [5.9, moved(show, 0.03, 0.02, 0.01)], [6.6, moved(show, 0.035, 0.0, 0.01)]),
      fingers: { left: curl("soft", 0.7, 7.4), right: [[0, "relaxed"], [0.9, "open"], [3, "paw", 0.4], [5.8, "open", 0.4], [7.5, "relaxed", 0.5]] },
      feet: steps({ right: back(8.2, [0.4, {}], [1, { x: -0.04, z: 0.05, turn: -10 }], [6.8, { x: -0.04, z: 0.05, turn: -10 }]) }),
      hips: to(8.2, [0.4, -0.8, 0, 0], [1.2, 4.6, -0.8, 0.2], [3.2, 4.2, -0.7, 0.2], [5.9, 4.8, -0.9, 0.3], [6.7, 4.4, -0.8, 0.2]),
      turns: { hips: to(8.2, [1.2, 0, 9, 7], [3.6, 0, 6, 6], [6.6, 0, 9, 7]), torso: to(8.2, [1.2, -3, -10, -8], [2.5, -1, -9, -8], [3.3, 3, -7, -7], [4.6, 1, -6, -7], [6, -5, -12, -8], [6.7, -4, -11, -8]), look: to(8.2, [0.5, 2, -5, 0], [1.2, 1, -13, 6], [1.9, 3, -11, 10], [2.5, 2, -14, 4], [3.2, 9, -6, -2], [3.9, 8, -5, -3], [4.4, 3, 9, -5], [5.2, 1, 11, -4], [6, -5, -12, 7], [6.7, -6, -10, 10], [7.2, -1, 2, 7]) },
    });
  }, { away: true, mouth: [[3, 0, 0], [3.2, 0, 0.7], [3.8, 0, 0.6], [4, 0, 0]], eyes: [[2, 0, 0], [2.2, 0.45, 0.45], [2.9, 0.45, 0.45], [4.4, 0.8, 0.8], [5.4, 0.8, 0.8], [5.7, 0, 0]], props: [pop("sparkle", 6.1, 0.55, [-0.17, -0.02, 0.24], 0.65)] }),

  // Falls asleep on her feet a little at a time, and would rather nobody mentioned it.
  idle_doze: idle(["bored", "relaxed", "sad", "neutral"], 0.5, () => {
    const eye = hand("head", [0.062, 0.004, 0.128], [-0.42, 1, -0.2], [-0.35, 0, -1], [0.8, -1, 0.3]);
    return pose(8.6, {
      left: arm(8.6, [0.9, clasp], [3.95, moved(clasp, 0, -0.02)], [4.2, flung(0.27, -0.06, 0.15)], [4.9, moved(belly, 0.01, 0.01)], [7, moved(belly, 0.01, 0.01)]), right: arm(8.6, [0.95, claspOver], [3.95, moved(claspOver, 0, -0.018)], [4.2, flung(0.27, -0.03, 0.15)], [4.75, moved(ready, 0.02, 0.0)], [5.3, eye], [5.65, moved(eye, 0.012, -0.012)], [5.95, eye], [6.25, moved(eye, 0.012, -0.012)], [6.85, moved(ready, 0.02, 0.0)]),
      fingers: { left: [[0, "relaxed"], [0.9, "soft"], [4.15, "open", 0.15], [4.9, "soft", 0.4], [7.6, "relaxed", 0.5]], right: [[0, "relaxed"], [0.9, "soft"], [4.15, "open", 0.15], [5.2, "paw", 0.4], [7.4, "relaxed", 0.5]] },
      hips: to(8.6, [1.4, 0.6, -0.6, 0], [2.4, 1.6, -1.2, 0.3], [2.8, 1.2, -0.8, 0], [3.7, 3, -2.6, 0.8], [3.98, 3.4, -3.4, 1], [4.2, 0.4, 1, -1.4], [4.6, 0, -0.6, -0.4], [5.6, -1, -0.6, 0], [7, -0.6, 0, 0]),
      turns: { torso: to(8.6, [1.4, 2, 0, 0], [2.4, 6, 1, -2], [2.75, 3, 0, 0], [3.9, 12, 2, -6], [4.2, -8, 0, 2], [4.7, 1, 0, 0], [5.6, 4, -2, 0], [6.8, -2, 0, 0]), look: to(8.6, [1.2, 2, 2, 2], [2.2, 14, 3, 5], [2.5, 15, 3, 6], [2.8, 2, 1, 2], [3.9, 25, 4, 9], [4.02, 27, 4, 10], [4.22, -9, 0, 0], [4.6, 1, 0, 0], [4.85, 1, -9, 0], [5.02, 1, 8, 0], [5.4, 9, -4, -4], [6.1, 9, -4, -5], [6.8, -2, 0, 0], [7.2, 0, 10, 3], [7.8, 1, 4, 3]), leftShoulder: to(8.6, [3.9, 0, 0, -5], [4.2, 0, 0, 12], [4.8, 0, 0, 0]), rightShoulder: to(8.6, [3.9, 0, 0, 5], [4.2, 0, 0, -12], [4.8, 0, 0, 0]) },
    });
  }, { eyes: lids([0.8, 0], [1.6, 0.5], [2.3, 1], [2.6, 1], [2.8, 0.35], [3.5, 1], [4.05, 1], [4.15, 0], [5.1, 0], [5.3, 0.6], [6.3, 0.6], [6.6, 0]), mouth: [[4.05, 0, 0], [4.18, 0.3, 0.5], [4.6, 0, 0.2], [5, 0, 0]], props: [{ shape: "snooze", bone: "head", turn: "camera", over: true, keys: [[2.9, 0.12, 0.1, 0.06, 0.3, 0], [3.3, 0.15, 0.15, 0.06, 0.8, 1], [3.95, 0.17, 0.2, 0.06, 1, 1], [4.1, 0.18, 0.22, 0.06, 1.2, 0]] }] }),

  // Something is up there: she freezes herself a ledge to hold on to, goes up on her toes, and one boot leaves the floor.
  idle_tiptoe: idle(["neutral", "confused", "excited", "teasing"], 0.8, () => {
    const edge = (x = 0.14, y = 0.05) => hand("chest", [x, y + 0.115, 0.235], [-0.12, -0.12, 1], [0, -1, -0.12], [0.85, -1, -0.15]), up = (t) => M.ease((t - 0.75) / 0.5) * (1 - M.ease((t - 4.7) / 0.3)), wobble = (t) => 3 * sin(t * 9) * up(t);
    return pose(6.8, {
      left: arm(6.8, [0.6, edge(0.14, 0.13)], [1.35, edge(0.14, 0.03)], [3, edge(0.135, 0.035)], [4.7, edge(0.14, 0.03)], [5, edge(0.15, 0.12)]), right: arm(6.8, [0.66, edge(0.12, 0.14)], [1.4, edge(0.115, 0.03)], [4.7, edge(0.12, 0.03)], [5.05, edge(0.13, 0.11)], [5.6, moved(ready, 0, 0.02, 0.02)]), fingers: shapes(["cup", 0.5, 5.3], ["cup", 0.5, 6]),
      feet: steps({ right: back(6.8, [1.6, {}], [2.1, { x: -0.03, z: -0.14, air: 0.16, turn: 6 }], [3.1, { x: -0.05, z: -0.14, air: 0.2, turn: 8 }], [4.2, { x: -0.03, z: -0.13, air: 0.15, turn: 6 }], [4.75, {}]) }, { lift: (s, t) => 34 * up(t) * (s === "left" ? 1 : 1 - M.ease((t - 1.6) / 0.3) * (1 - M.ease((t - 4.5) / 0.3))) + (s === "left" ? wobble(t) : 0) }),
      hips: to(6.8, [0.65, 0, -3, -0.6], [1.3, 0.6, 5.6, 2], [1.9, 2.8, 5.8, 2.2], [3, 3.6, 5.6, 2.2], [4.1, 2.6, 5.8, 2.2], [4.7, 1, 4, 1.4], [5.05, 0, -2.6, 0], [5.6, 0, 0, 0]),
      turns: { hips: to(6.8, [1.9, 0, -2, 3], [3, 0, 3, 5], [4.4, 0, -2, 2], [5, 0, 0, 0]), torso: to(6.8, [0.65, 11, 0, 0], [1.3, -4, 0, 0], [2.3, 1, -9, -3], [3.6, 2, 9, -4], [4.6, -1, 0, 0], [5.05, 10, 0, 0], [5.6, -1, 0, 0]), look: to(6.8, [0.6, 6, 0, 0], [1.3, -7, 0, 0], [2.1, 3, -17, -5], [2.8, 6, -19, -8], [3.4, 1, 12, 0], [4.2, 5, 18, 6], [4.75, -2, 4, 0], [5.1, 7, 0, 0], [5.7, -1, -4, 9], [6.2, 0, -2, 7]), leftShoulder: to(6.8, [1.4, 0, 0, 9], [4.6, 0, 0, 8], [5.1, 0, 0, 0]), rightShoulder: to(6.8, [1.4, 0, 0, -9], [4.6, 0, 0, -8], [5.1, 0, 0, 0]) },
    });
  }, { props: [{ shape: "ice_ledge", bone: "hips", turn: "camera", keys: [[0.25, 0.01, 0.375, 0.265, 0.5, 0], [0.6, 0.01, 0.385, 0.265, 1.05, 1], [0.8, 0.01, 0.375, 0.265, 1, 1], [1.3, 0.005, 0.297, 0.245, 1, 1], [3, -0.025, 0.297, 0.243, 1, 1], [4.1, -0.015, 0.295, 0.243, 1, 1], [4.7, 0, 0.315, 0.25, 1, 1], [5.05, 0.01, 0.381, 0.265, 1, 1], [5.5, 0.01, 0.345, 0.27, 1.1, 0]] }], fx: [{ kind: "dust", bone: "hips", at: [0, 0.4, 0.27], from: 5.05, until: 6, count: 26, size: 0.3 }] }),

  // A lazy swish with the skirt in her hands: one way, the other way further, and she lets it fall.
  idle_swish: idle(["neutral", "happy", "excited", "teasing", "embarrassed"], 0.9, () => {
    const yaw = [[0, 0], [0.8, -8], [1.5, 30], [2.4, -36], [3.4, 26], [4.3, 14], [5.3, 14], [6.3, 0], [6.8, 0]], foot = (k) => yaw.map(([t, a]) => [t, { turn: a * k, ball: abs(a) > 9 ? 7 : 0, slide: true }]);
    return pose(6.8, {
      left: arm(6.8, [0.75, moved(hem, -0.01, -0.03)], [1.5, moved(hem, 0.04, 0.05)], [2.4, moved(hem, 0.01, 0.0, 0.02)], [3.4, moved(hem, 0.045, 0.055)], [4.3, moved(hem, 0.02, 0.03)], [5.2, moved(hem, 0.01, 0.0)]), right: arm(6.8, [0.8, moved(hem, -0.01, -0.02)], [1.55, moved(hem, 0.01, 0.0, 0.02)], [2.45, moved(hem, 0.045, 0.06)], [3.45, moved(hem, 0.0, 0.01, 0.02)], [4.2, moved(behind, 0.03, 0)], [5.4, moved(behind, 0.03, 0)]), fingers: shapes(["pinch", 0.7, 5.4], ["pinch", 0.7, 4]),
      feet: steps({ left: foot(0.72), right: foot(0.66) }),
      hips: to(6.8, [0.8, 0, -1.6, 0], [1.5, -2.6, 0.2, 0], [2.4, 3, 0.3, 0], [3.4, -2.4, 0, 0], [4.3, 3.2, -0.7, 0.2], [5.3, 3, -0.6, 0.2]),
      turns: { hips: [...yaw.map(([t, a], i) => [t, 0, a, [0, 0, -3, 3, -3, 4, 4, 0, 0][i]])], torso: to(6.8, [0.8, 5, -8, 0], [1.4, 0, 8, 3], [1.75, -2, -3, 2], [2.35, 0, -9, -4], [2.7, -2, 5, -3], [3.35, 0, 7, 3], [4.3, -4, -8, -6], [5.2, -3, -7, -5]), look: to(6.8, [0.75, 14, 6, 0], [1.45, 13, 4, 5], [1.9, 9, -8, 2], [2.4, 13, 0, -6], [2.9, 6, 14, -3], [3.4, 8, -4, 4], [4.25, -4, -14, 10], [5.2, -3, -12, 8]) },
    });
  }),

  // Counts something on her fingers, loses it, asks the ceiling, counts again and gives up.
  idle_count: idle(["neutral", "confused", "serious", "bored"], 0.7, () => {
    // Each tap lands on a finger tip of the open hand, from the little finger to the index.
    const open = hand("chest", [0.125, 0.03, 0.2], [-0.05, 1, 0.2], [-0.45, 0.1, -0.9], [0.8, -1, -0.2]), tap = (i) => hand("chest", [[0.023, 0.086, 0.239], [0.009, 0.101, 0.24], [-0.008, 0.109, 0.237], [-0.024, 0.109, 0.231]][i], [-0.9, 0.25, 0], [-0.1, -0.7, -0.6], [0.95, -0.85, 0]), hit = (t, i) => [[t - 0.16, moved(tap(i), 0.02, 0.03, 0.02)], [t, tap(i)]];
    const lip = hand("head", [0.05, -0.1, 0.135], [-0.35, 1, -0.05], [-0.5, 0, -0.85], [0.8, -1, 0.15]);
    return pose(8.4, {
      left: arm(8.4, [0.8, open], [5.8, open], [6.6, palmUp(0.24, -0.02, 0.18)], [7.2, palmUp(0.23, -0.04, 0.18)]), right: arm(8.4, [0.8, moved(tap(0), 0.04, 0.03, 0.02)], ...hit(1.2, 0), ...hit(1.65, 1), ...hit(2.15, 2), [2.7, moved(tap(3), 0.03, 0.03, 0.01)], [3.3, lip], [4.3, lip], ...hit(4.8, 0), ...hit(5.05, 1), ...hit(5.3, 2), ...hit(5.55, 3), [6.55, palmUp(0.25, 0.0, 0.18)], [7.2, palmUp(0.24, -0.02, 0.18)]),
      fingers: { left: [[0, "relaxed"], [0.8, "open"], [7.7, "relaxed", 0.5]], right: [[0, "relaxed"], [0.8, "point"], [6.4, "open", 0.3], [7.7, "relaxed", 0.5]] },
      feet: steps({ left: back(8.4, [2.7, {}], [3.3, { ball: 20, turn: 8 }], [4.3, { ball: 20, turn: 8 }], [4.8, {}]) }),
      hips: to(8.4, [0.8, 1.2, -0.6, 0], [2.4, 1.6, -0.8, 0], [3.4, -4.4, -1, 0], [4.3, -4.2, -0.9, 0], [5, 1.4, -1, -0.3], [5.9, 0.6, -1.4, -0.4], [6.6, 0, 0.3, 0.3]),
      turns: { hips: to(8.4, [2.5, 0, 0, 0], [3.4, 0, -5, -4.5], [4.3, 0, -5, -4.5], [5, 0, 0, 0]), torso: to(8.4, [0.8, 5, 3, 0], [2.5, 6, 2, 0], [3.4, -4, -4, 6], [4.3, -4, -3, 6], [5, 8, 3, 0], [5.8, 9, 2, 0], [6.6, -4, 0, 0], [7.3, 2, 0, 0]), look: to(8.4, [0.8, 14, 4, 0], ...[1.2, 1.65, 2.15].flatMap((t, i) => [[t, 17, 4 - i, i * 2], [t + 0.2, 13, 3 - i, i * 2]]), [3.2, -13, -13, 7], [3.8, -15, 9, 4], [4.35, -10, 7, 0], [4.8, 16, 4, 0], [5.55, 19, 1, 3], [5.95, 12, 0, 0], [6.6, -3, 0, -11], [7.2, 1, 0, -9]), leftShoulder: to(8.4, [6, 0, 0, 0], [6.6, 0, 0, 13], [7.2, 0, 0, 9]), rightShoulder: to(8.4, [6, 0, 0, 0], [6.6, 0, 0, -13], [7.2, 0, 0, -9]) },
    });
  }, { mouth: [1.2, 1.65, 2.15, 4.8, 5.05, 5.3, 5.55].flatMap((t) => [[t - 0.1, 0, 0.1], [t, 0.25, 0.1], [t + 0.12, 0, 0.1]]).concat([[5.9, 0, 0]]), props: [pop("dots", 3.3, 0.9, [0.17, 0.18, 0.06], 1.1), pop("ask", 6.5, 0.8, [0.16, 0.2, 0.06], 0.9)] }),

  // There is glass between them: a palm on it, a cloud of breath, a heart with one finger, and a look at him through it.
  idle_glass: idle(["neutral", "happy", "teasing", "embarrassed", "relaxed"], 0.6, () => {
    const draw = ([x, y]) => hand("chest", [0.05 - x, y + 0.065, 0.31], [-0.25, 0.75, 0.75], [-0.4, -0.5, 0.75], [0.8, -1, -0.1]), line = [[0, 0.055], [0.03, 0.085], [0.058, 0.06], [0.045, 0.02], [0, -0.025], [-0.045, 0.02], [-0.058, 0.06], [-0.03, 0.085], [0, 0.055]];
    return pose(8.8, {
      left: arm(8.8, [0.9, moved(glass, 0.03, -0.03, -0.03)], [1.15, moved(glass, 0.03, -0.03)], [5.9, moved(glass, 0.03, -0.035)], [6.4, beside], [6.95, behind], [7.6, behind], [8.15, beside]), right: arm(8.8, [0.9, behind], [2.1, behind], [2.5, beside], [3, draw([0, 0.075])], ...line.map((p, i) => [3.2 + i * 0.24, draw(p)]), [5.5, { ...draw([-0.03, 0.05]), at: [0.12, 0.09, 0.25] }], [6.5, rise(0.19, 0.08, 0.19)], ...armBeats(6.75, 5, 0.17, (s, k) => ({ ...rise(0.19 + s * 0.012 * k, 0.085, 0.19, s * 0.3 * k) }))),
      fingers: { left: [[0, "relaxed"], [0.9, "open"], [6.4, "soft", 0.4], [8.2, "relaxed", 0.5]], right: [[0, "relaxed"], [0.8, "soft"], [2.9, "point", 0.4], [6.4, "open", 0.4], [8, "relaxed", 0.5]] },
      feet: steps({ left: back(8.8, [6, {}]), right: back(8.8, [0.45, {}], [1, { x: 0.01, z: 0.07, turn: 5 }], [5.9, { x: 0.01, z: 0.07, turn: 5 }], [6.5, {}]) }, { lift: (s, t) => (s === "left" ? 26 * M.ease((t - 0.7) / 0.5) * (1 - M.ease((t - 5.8) / 0.5)) : 0) }),
      hips: to(8.8, [0.4, 0.8, -0.3, -0.6], [1.15, -2.6, -1, 5], [2.2, -2.8, -1.4, 5.4], [3.4, -2.4, -1, 5], [5.7, -2.6, -1, 5], [6.5, 0.4, -0.2, -0.8], [7.2, 0.8, 0, 0]),
      turns: { hips: to(8.8, [1.15, 7, 0, -3], [5.7, 7, 0, -3], [6.5, 0, 0, 0]), torso: to(8.8, [0.4, -2, 0, 0], [1.2, 7, -3, 3], [2, 11, -3, 2], [2.8, 6, -6, 3], [5.5, 7, 0, 3], [6.5, -4, 0, 0], [7.4, -1, 0, 0]), look: to(8.8, [0.4, 2, 0, 0], [1.2, -11, 0, 4], [1.7, -14, 0, 0], [2.3, -8, 0, 0], [2.9, -4, -3, 5], [3.7, -4, 2, 7], [4.6, -3, -3, 5], [5.4, -9, 0, 9], [6, -11, 0, 11], [6.6, -2, 0, 9], [7.4, 0, 0, 10]) },
    });
  }, { mouth: [[1.45, 0, 0], [1.7, 0.45, 0.35], [2.3, 0.35, 0.3], [2.5, 0, 0]], fx: [{ kind: "breath", bone: "head", at: [0, -0.04, 0.13], from: 1.7, until: 3.4, count: 34, size: 0.2 }], props: [{ shape: "heart", bone: "upperChest", turn: [-8, 0, 0], over: true, keys: [[4.6, 0.0, 0.17, 0.41, 0.8, 0], [5.1, 0.0, 0.17, 0.41, 1.05, 0.9], [5.4, 0.0, 0.17, 0.41, 0.95, 0.9], [6.3, 0.0, 0.12, 0.44, 0.95, 0.9], [7, 0.0, 0.16, 0.46, 1.15, 0]] }] }),

  // Leans on a wall of air, ankles crossed, temple on her fist, and pushes herself off it when she has had enough.
  idle_lean: idle(["neutral", "bored", "smug", "teasing", "relaxed"], 0.8, () => {
    const temple = hand("head", [0.1, -0.055, 0.055], [-0.35, 1, 0], [-0.9, 0.1, -0.2], [1, -0.35, 0.15]);
    return pose(8.6, {
      right: arm(8.6, [0.8, hand("chest", [0.33, 0.12, 0.08], [0.35, 1, 0.1], [0.45, -0.2, 0.9], [0.4, -1, -0.2])], [1.7, temple], [6.7, temple], [7.25, hand("chest", [0.33, 0.1, 0.1], [0.35, 1, 0.1], [0.45, -0.2, 0.9], [0.4, -1, -0.2])]), left: arm(8.6, [1.6, waist], [3.8, waist], [4.5, moved(palmUp(0.22, -0.04, 0.2))], [5, moved(palmUp(0.2, -0.07, 0.2))], [5.7, waist], [6.9, waist]),
      fingers: { left: [[0, "relaxed"], [1.5, "soft"], [4.4, "open", 0.3], [5.6, "soft", 0.4], [8, "relaxed", 0.5]], right: [[0, "relaxed"], [0.8, "flat"], [1.6, "fist", 0.4], [7.1, "flat", 0.3], [8, "relaxed", 0.5]] },
      feet: steps({ left: back(8.6, [1.1, {}], [1.75, { x: -0.16, z: 0.12, ball: 26, turn: -14 }], [6.7, { x: -0.16, z: 0.12, ball: 26, turn: -14 }], [7.4, {}]) }),
      hips: to(8.6, [0.8, 2, -0.4, 0], [1.6, -6.4, -1, -0.4], [2, -5.8, -0.8, -0.4], [4, -6.4, -1, -0.4], [6.5, -6, -1, -0.3], [7.3, 2, 0, 0]),
      turns: { hips: to(8.6, [1.5, 0, 6, 8], [4, 0, 8, 9], [6.6, 0, 6, 8], [7.3, 0, 0, 0]), torso: to(8.6, [0.7, 0, -5, -3], [1.7, 1, -2, 13], [2.2, 1, -2, 11], [4.2, 2, 3, 12], [6.6, 2, -2, 12], [7.3, -2, 5, -4]), look: to(8.6, [0.6, 2, -14, 0], [1.7, 1, 6, 14], [2.6, 0, 10, 12], [3.7, -3, 4, 14], [4.5, 2, 0, 9], [5.1, 0, -4, 12], [6, 4, 12, 13], [6.6, 3, 8, 12], [7.3, -3, -4, -3]) },
    });
  }, { eyes: [[2.4, 0, 0], [2.7, 0.35, 0.35], [6.2, 0.35, 0.35], [6.5, 0, 0]] }),

  // Waits, and wants it known: arms folded low, a boot that taps, a look at the time that is not there.
  idle_tap: idle(["neutral", "bored", "angry", "smug", "confused"], 0.7, () => {
    const hits = [1.6, 1.95, 2.3, 2.65, 4.5, 4.8, 5.1, 5.4];
    return pose(7.4, {
      left: arm(7.4, [0.46, before], [0.95, under], [6.25, under], [6.75, before]), right: arm(7.4, [0.5, moved(before, 0, 0.05, 0.04)], [0.8, moved(over, 0.09, 0.06, 0.09)], [1.1, over], [3.1, over], [5.95, over], [6.2, moved(over, 0.08, 0, 0.09)], [6.6, moved(before, 0, 0.03, 0.02)]), fingers: { left: curl("fist", 0.7, 6.6), right: [[0, "relaxed"], [0.8, "wrap"], ...hits.flatMap((t) => [[t - 0.12, "flat", 0.15], [t + 0.05, "wrap", 0.12]]), [6.8, "relaxed", 0.5]] },
      feet: steps({ right: back(7.4, [0.5, {}], [1.1, { x: -0.07, z: 0.07, turn: -14 }], ...hits.flatMap((t) => [[t - 0.17, { x: -0.07, z: 0.07, turn: -14, toe: 17 }], [t, { x: -0.07, z: 0.07, turn: -14 }]]), [6.2, { x: -0.07, z: 0.07, turn: -14 }]) }),
      hips: to(7.4, [0.5, -0.6, 0, 0], [1.2, 4.4, -0.8, -0.4], [3.2, 4, -0.8, -0.4], [4.2, 4.8, -1, -0.4], [6.1, 4.2, -0.8, -0.4]),
      turns: { hips: to(7.4, [1.2, 0, 7, 6], [6.1, 0, 6, 6]), torso: to(7.4, [0.6, 2, 0, 0], [1.2, -4, -7, -7], [3.2, -3, -9, -7], [3.9, -8, -8, -5], [4.3, 0, -6, -7], [6.1, -2, -7, -7]), look: to(7.4, [1.1, -3, 6, -4], [2, -5, 19, -3], [2.8, -7, 21, -2], [3.3, -9, 10, 2], [3.9, -13, 3, 4], [4.35, 3, -4, 7], [5, 1, -14, 8], [5.6, 2, -13, 8], [6.2, 0, 3, 5]), leftShoulder: to(7.4, [3.3, 0, 0, 0], [3.9, 0, 0, 10], [4.35, 0, 0, -3]), rightShoulder: to(7.4, [3.3, 0, 0, 0], [3.9, 0, 0, -10], [4.35, 0, 0, 3]) },
    });
  }, { mouth: [[3.9, 0, 0], [4.1, 0, 0.45], [4.6, 0, 0.2], [4.8, 0, 0]], props: [fly("puff", "head", 4.05, [0.02, -0.04, 0.15, 0.4], [0.07, -0.07, 0.24, 0.9], [0.11, -0.07, 0.3, 1.2])] }),

  // The floor is ice as far as she is concerned: a push, one leg out, arms open, and almost a fall at the end.
  idle_skate: idle(["neutral", "happy", "excited", "relaxed"], 0.6, () => {
    const low = (x = 0.3, y = -0.02, z = 0.1) => hand("chest", [x, y, z], [0.9, 0.05, 0.3], [0.05, -1, 0.15], [0.4, -1, -0.5]);
    return pose(7.2, {
      left: arm(7.2, [0.7, low(0.24, -0.1, 0.14)], [1.4, low(0.37, 0.06, 0.02)], [2.7, low(0.36, 0.13, 0.08)], [3.6, low(0.37, 0.03, 0.02)], [4.3, low(0.3, -0.05, 0.14)], [5.2, low(0.36, 0.1, 0.06)], [5.9, low(0.28, -0.08, 0.12)]), right: arm(7.2, [0.75, low(0.2, -0.12, 0.17)], [1.5, low(0.35, 0.16, 0.12)], [2.8, low(0.37, 0.04, 0.04)], [3.6, low(0.34, 0.12, 0.1)], [4.35, low(0.28, -0.08, 0.14)], [5.2, moved(hem, 0.03, 0.05)], [5.9, moved(hem, 0.0, 0.0)]), fingers: shapes(["soft", 0.6, 6.4], ["soft", 0.6, 6.4]),
      feet: steps({ right: back(7.2, [0.7, {}], [1.5, { x: -0.17, z: -0.05, air: 0.09, turn: -22 }], [2.7, { x: -0.2, z: -0.07, air: 0.13, turn: -26 }], [3.6, { x: -0.17, z: -0.05, air: 0.09, turn: -22 }], [4.3, {}]), left: back(7.2, [4.4, {}], [5.1, { x: -0.08, z: -0.16, ball: 31, turn: 8 }], [5.8, { x: -0.08, z: -0.16, ball: 31, turn: 8 }], [6.5, {}]) }),
      hips: to(7.2, [0.7, -1.6, -3, 0], [1.5, 5.4, -1.4, 0.4], [2.7, 5.8, -0.6, 0.4], [3.6, 5.4, -1.6, 0.3], [4.3, 0, -2, 0], [5.2, -3.6, -4, 0], [5.8, -3.4, -4, 0], [6.5, 0, 0, 0]),
      turns: { hips: to(7.2, [0.7, 4, -4, -2], [1.5, 3, 9, -7], [2.7, 4, 14, -9], [3.6, 3, 8, -7], [4.3, 0, 0, 0]), torso: to(7.2, [0.7, 8, 6, 0], [1.5, 3, -2, 5], [2.7, 2, -8, 2], [3.6, 3, 0, 6], [4.3, 5, 0, 0], [5.2, 12, 0, 3], [5.8, 11, 0, 3], [6.4, -2, 0, 0]), look: to(7.2, [0.7, 6, 6, 0], [1.5, -5, 8, 4], [2.6, -8, -6, 8], [3.5, -3, 2, 6], [4.3, 4, 0, 0], [5.25, 9, 0, 6], [5.8, 7, 0, 8], [6.4, -3, 0, 5]) },
    });
  }, { fx: [{ kind: "swirl", bone: "hips", at: [0.02, -0.68, 0.06], from: 1, until: 4, count: 22, size: 0.2 }] }),
});

/** Talking with all of her: these loops move the weight as well as the hands. */
export const talks = (pose) => {
  const open = (x = 0.21, y = -0.05, z = 0.19) => hand("chest", [x, y, z], [0.35, 0.35, 1], [-0.25, 1, 0.1], [0.55, -1, -0.3]);
  return {
    // One hand on the waist and the other with the word; halfway through the thought they change over, and so do the legs.
    talk_hip: talk(["neutral", "smug", "relaxed", "happy", "teasing"], 1, () => pose(11, {
      loop: true,
      right: [[0, waist], [4.6, waist], [5.3, open(0.17, -0.06, 0.19)], [5.8, open(0.24, -0.02, 0.2)], [6.3, open(0.22, -0.07, 0.2)], [7, open(0.13, 0.0, 0.2)], [7.4, open(0.2, -0.05, 0.21)], [8.6, open(0.23, -0.03, 0.19)], [9.1, open(0.21, -0.08, 0.19)], [10.2, waist]],
      left: [[0, open(0.18, -0.06, 0.19)], [0.5, open(0.24, 0.0, 0.2)], [1, open(0.22, -0.05, 0.2)], [2, { ...heart, at: [0.05, -0.03, 0.165] }], [2.8, { ...heart, at: [0.05, -0.02, 0.16] }], [3.3, open(0.25, -0.01, 0.18)], [3.9, open(0.22, -0.08, 0.18)], [5, waist], [9.3, waist]],
      feet: steps({ right: [[0, { x: -0.02, z: 0.04, turn: -8 }], [4.4, { x: -0.02, z: 0.04, turn: -8 }], [5, {}], [9.6, {}], [10.3, { x: -0.02, z: 0.04, turn: -8 }]], left: [[0, {}], [4.8, {}], [5.4, { ball: 20, turn: 9 }], [9.4, { ball: 18, turn: 9 }], [10, {}]] }, { loop: 11 }),
      hips: [[0, 3.4, -0.8, 0.2], [2, 4, -1, 0.2], [4.1, 3.2, -0.8, 0], [4.7, 2.6, -1.2, 0], [5.6, -5.4, -1.2, 0.2], [7.4, -5, -1, 0.4], [9, -5.6, -1.2, 0.2], [10.2, 2, -0.8, 0]],
      turns: { hips: [[0, 0, 6, 5], [2, 0, 4, 5.5], [4.4, 0, 6, 4.5], [5.7, 0, -7, -6], [7.4, 0, -5, -5.5], [9.2, 0, -7, -6], [10.3, 0, 4, 3]], torso: [[0, 0, -2, -5], [0.6, -2, 2, -6], [2.2, 2, -8, -6], [3.4, -2, -1, -5], [4.6, 2, -3, -3], [5.8, -2, 0, 7], [7.1, 3, 7, 6], [8.7, -1, 1, 7], [10.2, 1, 0, -2]], look: [[0, 0, -3, 4], [0.5, -4, 4, 2], [1.2, 4, 2, 5], [2.1, 5, -5, 8], [3, 2, -7, 6], [3.4, -4, 3, 0], [4.4, 3, -9, 2], [5.2, 2, -4, -3], [5.8, -4, -6, -6], [6.5, 4, -3, -3], [7.2, 3, 5, -8], [8, -1, 9, -7], [8.7, -4, -3, -5], [9.6, 3, 0, -1], [10.4, 0, 0, 3]] },
      fingers: { left: [[0, "open"], [2, "soft"], [3.2, "open"], [4.8, "soft"], [10.8, "open"]], right: [[0, "soft"], [5.2, "open"], [10, "soft"]] },
    })),

    // Hands hidden behind her back: shoulders, head and heels do the talking.
    talk_behind: talk(["neutral", "happy", "teasing", "embarrassed", "relaxed"], 0.9, () => pose(9.6, {
      loop: true, left: [[0, behind], [4.8, moved(behind, 0, 0.012)]], right: [[0, moved(behind, -0.01, -0.03, -0.015)], [4.8, moved(behind, -0.01, -0.02, -0.015)]], fingers: { left: [[0, "soft"]], right: [[0, "chin"]] },
      feet: steps({ left: [[0, {}], [5.4, {}], [5.9, { toe: 12 }], [6.3, {}]], right: [[0, {}], [1.6, {}], [2.1, { ball: 26, turn: 14 }], [2.8, { ball: 26, turn: 14 }], [3.2, {}], [5.45, {}], [5.95, { toe: 13 }], [6.4, {}]] }, { loop: 9.6 }),
      hips: [[0, 1, 0, 0.4], [1.1, -2, -0.5, -1.8], [2.2, 4.8, -1.2, -3], [3.4, 1, -0.4, 0.6], [4.6, -5.2, -1, 0], [5.4, -1, -0.4, 1.6], [5.95, -0.8, 0.2, -3.2], [6.5, -0.6, -0.4, 1.2], [8.1, 4.2, -0.8, 0.4]],
      turns: { hips: [[0, 0, 2, 0], [1.1, 7, 0, 0], [2.2, 10, -10, 5], [3.5, 0, 4, 1], [4.7, 0, 12, -6], [6, -1, 0, 0], [8.1, 0, -9, 5]], torso: [[0, -3, -2, 0], [1.1, 11, 4, 3], [2.2, 17, 11, -8], [3.4, -5, -2, -1], [4.7, -3, -11, 10], [5.4, 3, -3, 0], [6, -6, 0, 0], [6.6, 4, 2, 0], [8.1, -1, 9, -9]], look: [[0, 2, 2, 5], [0.6, -5, 0, 3], [1.2, -12, -2, 8], [2.2, -21, -4, -11], [2.8, -14, -2, -13], [3.5, 3, 0, -2], [4.2, -3, 6, 7], [4.8, 2, 11, 11], [5.4, 4, 3, 3], [6, -6, 0, 0], [6.6, 6, -2, 4], [7.4, -3, -8, -6], [8.3, 2, -10, -9]], leftShoulder: [[0, 0, 0, 2], [2.2, 0, 0, 8], [3.4, 0, 0, 0], [5.95, 0, 0, 7], [6.6, 0, 0, 0]], rightShoulder: [[0, 0, 0, -2], [2.2, 0, 0, -3], [3.4, 0, 0, 0], [4.8, 0, 0, -8], [5.95, 0, 0, -6], [6.6, 0, 0, 0]] },
    })),

    // One arm across her waist, the other hand turning each idea over in the air before she hands it to him.
    talk_turn: talk(["neutral", "serious", "smug", "relaxed", "confused"], 1, () => {
      const held = hand("chest", [0.13, 0.03, 0.21], [-0.35, 0.8, 0.5], [-0.35, 0.35, -0.9], [0.75, -1, -0.15]), given = hand("chest", [0.2, 0.01, 0.255], [0.25, 0.3, 0.95], [-0.3, 0.9, 0.3], [0.65, -1, -0.25]), away = hand("chest", [0.24, 0.05, 0.22], [0.35, 0.85, 0.4], [0.1, -0.35, 0.95], [0.6, -1, -0.2]);
      return pose(10, {
        loop: true, left: [[0, cradle], [5, moved(cradle, 0.004, 0.008)]],
        right: [[0, held], [0.55, moved(held, -0.01, 0.025)], [1, given], [1.4, moved(given, 0.0, -0.025)], [2.2, moved(given, 0.01, -0.015)], [2.9, held], [3.4, away], [3.75, moved(away, 0.03, 0.02)], [4.3, moved(away, 0.01, -0.02)], [5.2, moved(held, 0, -0.02)], [5.9, moved(held, -0.01, -0.012)], [6.4, given], [6.75, moved(given, 0.0, -0.03)], [7.1, moved(given, 0.01, 0.012)], [7.5, moved(given, 0.01, -0.025)], [8.6, held]],
        feet: steps({ right: [[0, {}], [2.6, {}], [3.2, { x: -0.03, z: 0.05, turn: -10 }], [7.6, { x: -0.03, z: 0.05, turn: -10 }], [8.2, {}]] }, { loop: 10 }),
        hips: [[0, -2, -0.4, 0], [1.1, -2.6, -0.6, 0.8], [2.6, -1.6, -0.4, 0.2], [3.5, 3.6, -0.7, 0], [5.6, 4, -0.9, -0.2], [6.5, 3, -0.7, 0.9], [7.6, 2.6, -0.6, 0.4], [8.6, -1.6, -0.5, 0]],
        turns: { hips: [[0, 0, -3, -3], [2.4, 0, -4, -3], [3.5, 0, 7, 5], [6, 0, 5, 5], [7.7, 0, 5, 4], [8.7, 0, -3, -2]], torso: [[0, 2, -3, 3], [1.1, 5, 4, 4], [2.3, 3, 3, 3], [3.5, -4, -11, -4], [4.6, -2, -8, -5], [5.6, 4, -6, -6], [6.5, 6, -1, -5], [7.7, 3, -3, -4], [8.7, 1, -4, 2]], look: [[0, 6, -7, 3], [0.6, 3, -8, 6], [1.05, 5, 2, -3], [1.6, -3, 1, -2], [2.5, 1, -3, 4], [3.3, -5, 6, 5], [3.9, -3, 12, 3], [4.7, 2, 4, 6], [5.5, 9, -4, 8], [6.05, 5, -3, 7], [6.45, -2, 3, 2], [6.8, 6, 3, 2], [7.5, 6, 2, 3], [8.1, -3, 0, 4], [9, 4, -6, 1]] },
        fingers: { left: [[0, "soft"]], right: [[0, "cup"], [0.95, "open"], [2.8, "cup"], [3.35, "open"], [5.1, "cup"], [6.3, "open"], [8.5, "cup"]] },
      });
    }),

    // Points by number, with the fingers to prove it: the first, the second, and the third is the one that matters.
    talk_count: talk(["neutral", "serious", "smug", "happy", "excited"], 0.7, () => {
      const list = hand("chest", [0.15, 0.075, 0.2], [-0.02, 1, 0.15], [-0.3, 0, 1], [0.75, -1, -0.15]), beat = (t, k = list) => [[t - 0.16, moved(k, 0.004, 0.032)], [t, moved(k, 0, -0.012, 0.01)], [t + 0.2, k]];
      const press = hand("chest", [0.19, -0.05, 0.22], [0.1, 0.2, 1], [-0.2, -0.95, 0.1], [0.65, -1, -0.3]);
      return pose(11.4, {
        loop: true, left: [[0, moved(list, 0, -0.03)], ...beat(0.9), [2.6, list], ...beat(3.3), [4.8, moved(list, 0.01, 0)], ...beat(6.1, moved(list, 0, 0.02)), [7.4, moved(list, 0, 0.02)], [8.2, open(0.23, -0.02, 0.19)], [9, open(0.21, -0.07, 0.19)], [10.3, moved(list, 0.01, -0.06)]],
        right: [[0, moved(waist, 0.005)], [1.2, waist], [1.8, press], [2.15, moved(press, 0.03, -0.012)], [2.8, waist], [4, waist], [4.5, press], [4.8, moved(press, -0.05, 0.005)], [5.5, waist], [6.5, waist], [7, moved(press, -0.05, 0.03, 0.02)], [7.25, moved(press, -0.05, -0.02, 0.02)], [8.1, open(0.22, -0.04, 0.19)], [9, open(0.2, -0.09, 0.19)], [10, waist]],
        feet: steps({ left: [[0, {}], [5, {}], [5.6, { x: 0.02, z: 0.07, turn: 6 }], [8.8, { x: 0.02, z: 0.07, turn: 6 }], [9.5, {}]] }, { loop: 11.4 }),
        hips: [[0, -2.4, -0.4, 0], [1, -3, -0.7, 0.2], [3.2, 1.8, -0.5, 0.2], [4.8, 2.4, -0.6, 0], [6.1, -1, -1.2, 2.4], [7.3, -1.2, -1, 2.2], [8.5, -0.4, 0, 0.8], [10, -2, -0.4, 0]],
        turns: { hips: [[0, 0, -4, -3], [2.4, 0, -3, -3], [3.4, 0, 3, 2.5], [5, 0, 3, 3], [6.2, 4, -4, -1], [7.6, 3, -3, -1], [9, 0, 0, 0]], torso: [[0, -1, 5, 3], [0.9, 2, 7, 3], [2, 2, -3, 3], [3.3, 2, 5, -3], [4.8, 2, -4, -3], [6.1, 9, 6, 1], [7.2, 9, 0, 1], [8.3, -4, 0, 0], [9.8, 1, 3, 2]], look: [[0, 1, 8, -4], [0.6, -4, 8, -2], [0.93, 7, 4, -2], [1.5, -1, -1, 0], [2.1, 4, -3, 4], [2.9, -1, 6, -3], [3.33, 6, 3, -5], [4, -2, -2, -5], [4.7, 3, -5, -2], [5.6, 2, 8, 0], [6.13, 5, 2, 0], [6.8, -6, -2, 3], [7.25, 3, -2, 3], [8.2, -5, 0, 8], [9.2, 3, 0, 8], [10.4, 0, 6, 0]] },
        fingers: { left: [[0, "soft"], [0.7, "point"], [3.15, "peace", 0.22], [5.95, "three", 0.22], [8, "open"], [10.6, "soft"]], right: [[0, "soft"], [1.7, "flat"], [2.7, "soft"], [4.4, "flat"], [5.4, "soft"], [6.9, "flat"], [8, "open"], [9.9, "soft"]] },
      });
    }),

    // Between the two of them: she comes closer, a hand by her mouth, and makes sure the room is empty.
    talk_secret: talk(["teasing", "smug", "excited"], 0.9, () => {
      const cup = hand("head", [0.085, -0.075, 0.13], [-0.12, 1, 0.12], [-0.75, 0, -0.6], [0.9, -1, 0.1]), near = hand("chest", [0.12, -0.02, 0.24], [-0.25, 0.7, 0.75], [-0.3, 0.45, -0.85], [0.75, -1, -0.2]);
      return pose(9.8, {
        loop: true, right: [[0, cup], [3.6, moved(cup, 0.004, -0.006)], [4.4, near], [4.75, moved(near, 0.02, 0.02, 0.03)], [5.1, moved(near, 0, -0.005)], [5.45, moved(near, 0.02, 0.02, 0.03)], [6.2, moved(near, 0.0, -0.02)], [7.4, moved(mouth, -0.005, 0.0, 0.004)], [8.3, moved(mouth, -0.005, 0.004, 0.004)], [9.1, cup]], left: [[0, belly], [4, moved(belly, 0, 0.006)], [6.4, moved(waist, 0.005)], [8.4, moved(waist, 0.005)]],
        feet: steps({ right: [[0, { x: 0.0, z: 0.07, turn: 4 }], [6, { x: 0.0, z: 0.07, turn: 4 }], [6.7, {}], [8.5, {}], [9.2, { x: 0.0, z: 0.07, turn: 4 }]] }, { loop: 9.8 }),
        hips: [[0, -4.6, -2, 2.6], [1.6, -5.2, -2.4, 3], [3.4, -4.4, -2, 2.8], [4.8, -2.4, -1.4, 2.2], [6.4, 1.6, -0.6, -0.8], [7.6, 2.4, -0.5, -1], [9, -3.6, -1.6, 1.8]],
        turns: { hips: [[0, 8, 5, -5], [3.4, 9, 5, -5], [4.8, 5, 0, -2], [6.6, 0, -4, 3], [7.8, 0, -4, 3], [9, 6, 4, -3]], torso: [[0, 13, 5, -2], [1.6, 15, 7, -3], [3.4, 13, 4, -2], [4.8, 8, -2, 0], [6.4, 1, -7, -4], [7.7, 4, -9, -5], [8.9, 10, 3, -2]], look: [[0, -16, -5, -7], [0.8, -13, -5, -9], [1.5, -10, 22, -4], [2.1, -11, 23, -4], [2.6, -17, -6, -8], [3.5, -14, -4, -10], [4.4, -9, -2, 3], [4.85, -13, 0, 5], [5.5, -12, -2, 6], [6.3, -3, -18, 3], [6.9, -2, -20, 3], [7.5, 3, 6, 8], [7.8, 7, 7, 7], [8.05, 3, 7, 9], [8.3, 7, 7, 8], [9, -12, 0, -2]] },
        fingers: { left: [[0, "soft"]], right: [[0, "flat"], [4.3, "point"], [6.3, "soft"], [9, "flat"]] },
      });
    }),

    // The long version, with the size of everything shown: up there, this wide, and then it all came down.
    talk_story: talk(["happy", "excited", "surprised", "neutral"], 0.7, () => {
      const wide = (x = 0.34, y = 0.04, z = 0.16) => hand("chest", [x, y, z], [0.7, 0.45, 0.55], [-0.45, 0.6, 0.65], [0.5, -1, -0.3]), small = hand("chest", [0.075, -0.02, 0.23], [-0.1, 0.55, 0.85], [-1, 0.05, 0.05], [0.8, -1, -0.3]), top = hand("head", [0.2, 0.17, 0.08], [0.25, 1, 0.1], [-0.35, 0.1, 0.9], [1, -0.5, 0.1]);
      return pose(12, {
        loop: true, right: [[0, small], [0.7, moved(small, -0.01, 0.005)], [1.5, wide()], [1.9, wide(0.35, 0.01)], [2.7, wide(0.33, 0.03)], [3.5, small], [4.3, top], [4.75, moved(top, 0.02, -0.03)], [5.5, moved(top, -0.01, 0.0, 0.02)], [6.1, wide(0.27, -0.08, 0.2)], [6.4, wide(0.26, -0.05, 0.2)], [7.4, moved(heart, 0, -0.01)], [8.6, heart], [9.4, wide(0.28, 0.0, 0.2)], [9.8, wide(0.27, -0.05, 0.2)], [11, small]],
        left: [[0, moved(small, 0.004, -0.012)], [0.7, moved(small, -0.004, -0.01)], [1.56, wide(0.35, 0.07)], [2, wide(0.33, 0.05)], [2.7, wide(0.35, 0.02)], [3.6, moved(small, 0.02, -0.03)], [5, moved(small, 0.03, -0.05)], [5.7, wide(0.24, 0.06, 0.2)], [6.15, wide(0.25, -0.1, 0.2)], [6.5, wide(0.26, -0.07, 0.2)], [7.5, waist], [8.7, waist], [9.5, wide(0.27, -0.02, 0.2)], [10, wide(0.26, -0.07, 0.2)], [11.1, moved(small, 0.004, -0.012)]],
        feet: steps({ right: [[0, {}], [3.6, {}], [4.2, { ball: 26, turn: 10 }], [5.6, { ball: 26, turn: 10 }], [6.05, {}]], left: [[0, {}], [7, {}], [7.6, { ball: 20, turn: 8 }], [8.8, { ball: 20, turn: 8 }], [9.4, {}]] }, { loop: 12 }),
        hips: [[0, 0, -1.4, 0.4], [0.8, 0, -1.8, 0.6], [1.5, -0.4, 0.5, -0.4], [2.8, 0.8, -0.2, 0], [4.3, 4.4, -0.2, 0], [5.5, 4, -0.3, 0], [6.15, 0.4, -3.4, -0.4], [6.7, 0, -1.6, -0.2], [7.7, -4.8, -1, 0], [8.8, -4.4, -0.9, 0], [9.6, 0, -0.4, 0.8], [11, 0.4, -1, 0.4]],
        turns: { hips: [[0, 0, 0, 0], [3, 0, 2, 0], [4.3, 0, 9, 5], [5.5, 0, 6, 4], [6.3, 0, 0, 0], [7.7, 0, -6, -5], [8.8, 0, -5, -5], [9.8, 0, 0, 0]], torso: [[0, 9, 0, 0], [0.8, 11, 0, 0], [1.5, -7, 0, 0], [2.2, -5, 6, 1], [2.9, -3, -6, -1], [3.7, 5, -3, 0], [4.35, -5, -12, 1], [5.4, -4, -8, 0], [6.15, 13, 0, 0], [6.8, 6, 2, 0], [7.7, 1, 4, 7], [8.8, 0, 5, 7], [9.6, -4, 0, 0], [10.9, 6, 0, 0]], look: [[0, -4, 3, 2], [0.8, -1, -3, -3], [1.5, -5, 0, 0], [2.2, 1, 9, 5], [2.9, -1, -9, -5], [3.7, 4, -6, 0], [4.4, -15, -11, 0], [4.9, -13, -9, 3], [5.4, -1, 8, 5], [6.2, 11, 0, 0], [6.8, -4, 0, 4], [7.5, 4, 2, -6], [8.2, 1, -4, -9], [8.9, 3, 3, -5], [9.6, -5, 0, 0], [10.3, 3, -3, 6], [11.1, -3, 3, 5]] },
        fingers: Object.fromEntries(SIDES.map((s) => [s, [[0, "cup"], [1.35, "open", 0.25], [3.4, "cup"], [4.2, "open"], [7.4, "soft"], [9.3, "open"], [11, "cup"]]])),
      });
    }),

    // Arms folded, and one hand that keeps breaking out to say what the rest of her will not.
    talk_stern: talk(["angry", "smug", "serious", "bored"], 0.9, () => {
      const flick = hand("chest", [0.21, 0.02, 0.23], [0.35, 0.55, 0.8], [-0.2, 0.85, 0.35], [0.65, -1, -0.25]), chop = (y) => hand("chest", [0.1, y, 0.265], [-0.2, 0.25, 1], [-1, -0.1, 0.1], [0.75, -1, -0.25]);
      return pose(9.8, {
        loop: true, left: [[0, under], [5, moved(under, 0, 0.006)]], right: [[0, over], [1, over], [1.25, moved(over, 0.08, 0.05, 0.08)], [1.6, moved(flick, -0.02, 0.02)], [1.85, moved(flick, 0.03, -0.02)], [2.3, moved(flick, 0.02, -0.01)], [2.75, moved(over, 0.09, 0.02, 0.09)], [3.1, over], [4.8, over], [5.5, chop(0.09)], [5.72, chop(-0.03)], [6.05, chop(0.07)], [6.27, chop(-0.035)], [6.8, chop(-0.02)], [7.2, moved(over, 0.1, 0.05, 0.12)], [7.7, over]],
        feet: steps({ right: [[0, { x: -0.05, z: 0.05, turn: -12 }], [4.4, { x: -0.05, z: 0.05, turn: -12 }], [5, {}], [8, {}], [8.7, { x: -0.05, z: 0.05, turn: -12 }]], left: [[0, {}], [7.4, {}], [7.6, { toe: 14 }], [7.75, {}], [7.95, { toe: 13 }], [8.1, {}]] }, { loop: 9.8 }),
        hips: [[0, 3.8, -0.8, -0.4], [1.7, 3.2, -0.7, 0], [3.4, 4.2, -0.9, -0.5], [5.4, -0.6, -0.4, 0.4], [5.75, -0.8, -1.6, 1.4], [6.3, -0.8, -1.6, 1.5], [7.4, -3, -0.7, 0], [8.8, 2.4, -0.7, -0.3]],
        turns: { hips: [[0, 0, 7, 5], [3.4, 0, 6, 6], [5.2, 0, 0, 0], [7.4, 0, -5, -4], [8.8, 0, 5, 3]], torso: [[0, -3, -4, -6], [1.2, -2, 0, -5], [1.85, -3, -12, -5], [3.2, -3, -3, -7], [4.6, -6, -6, -4], [5.5, -2, 3, 0], [5.75, 7, -2, 0], [6.3, 8, -2, 0], [7.5, -5, 6, 4], [8.8, -4, -2, -4]], look: [[0, -3, 6, 6], [1.1, 2, 2, 8], [1.85, -5, 14, 3], [2.6, -3, 18, 2], [3.4, 0, -2, 7], [4.4, -7, -9, 5], [5.5, -4, 0, -2], [5.75, 7, 2, 0], [6.05, 1, 2, 0], [6.3, 8, 2, 0], [7.2, 1, -2, -5], [8, -5, -14, -6], [9, -4, 4, 2]] },
        fingers: { left: [[0, "fist"]], right: [[0, "wrap"], [1.5, "open"], [2.9, "wrap"]] },
      });
    }),

    // Winds a lock of hair round a finger while she thinks of the next word.
    talk_lock: talk(["embarrassed", "relaxed", "neutral", "bored", "sad", "teasing"], 0.8, () => {
      const lock = (a) => hand("chest", [0.125 + 0.018 * cos(a), 0.045 + 0.018 * sin(a), 0.155], [-0.45, 0.85, 0.15], [-0.6, -0.1 + 0.2 * sin(a), -0.8], [0.95, -1, -0.1]), wind = (from, n) => Array.from({ length: n }, (_, i) => [from + i * 0.32, lock((i * PI) / 2)]);
      return pose(10.4, {
        loop: true, left: [...wind(0, 9), [3.2, moved(lock(0), 0.02, -0.06, 0.02)], [3.9, open(0.18, -0.07, 0.19)], [4.4, open(0.22, -0.04, 0.2)], [4.9, open(0.2, -0.09, 0.19)], [5.9, moved(lock(0), 0.01, -0.03, 0.01)], ...wind(6.5, 11)], right: [[0, { ...belly, at: [-0.05, -0.12, 0.15] }], [5, { ...belly, at: [-0.045, -0.11, 0.152] }]],
        feet: steps({ right: [[0, { x: 0.02, z: 0.03, ball: 26, turn: 14 }], [3.2, { x: 0.02, z: 0.03, ball: 26, turn: 14 }], [3.9, {}], [8.6, {}], [9.4, { x: 0.02, z: 0.03, ball: 26, turn: 14 }]] }, { loop: 10.4 }),
        hips: [[0, 3.8, -0.9, -0.2], [2.6, 4.4, -1.1, -0.2], [4.1, -1.6, -0.4, 0.4], [6, -3, -0.6, 0], [8, -2.4, -0.5, 0], [9.4, 3.2, -0.8, 0]],
        turns: { hips: [[0, 0, -7, 5], [2.6, 0, -5, 5.5], [4.2, 0, 3, -1], [6.2, 0, 6, -4], [8.2, 0, 4, -3], [9.5, 0, -6, 4]], torso: [[0, 3, 7, -6], [2.6, 4, 5, -7], [4.2, 0, -4, 2], [6.2, 3, -7, 5], [8.2, 2, -4, 4], [9.5, 3, 6, -4]], look: [[0, 6, 11, -9], [1.3, 3, 14, -7], [2.2, 7, 9, -11], [3.1, -2, -3, -4], [3.9, 3, -4, 4], [4.5, -3, 0, 5], [5.6, 5, 5, -3], [6.6, 9, 12, -5], [7.6, 5, 15, -3], [8.4, -3, 0, 6], [9.2, 2, -2, 4]] },
        fingers: { left: [[0, "point"], [3.7, "open"], [5.8, "point"]], right: [[0, "soft"]] },
      });
    }),
  };
};

/** Where her hips are when she sits, and what she sits on: its top is this far under them. The clip keeps the floor she would stand on at 0. */
const SIT = { x: -0.016, y: 0.539, z: -0.3, top: 0.118 }, THIGH = 0.395, SHIN = 0.333, ANKLE = 0.116;
const track = (keys, loop) => { const lines = keys[0].slice(1).map((_, c) => M.curve(keys.map((k) => [k[0], k[c + 1]]), loop)); return (t) => lines.map((l) => l(t)); };
/**
 * Legs that hang: [t, x, y, z, swing, out, toes] is where the knee is, how far the shin swings forward and outwards from it,
 * and how much the toes hang, in metres and degrees. `turn` is where the boots point.
 */
const legs = (loop, turn, keys) => {
  const lines = Object.fromEntries(SIDES.map((s) => [s, track(keys[s], loop)]));
  return (t) => Object.fromEntries(SIDES.map((s) => {
    const [kx, ky, kz, swing, out, toes] = lines[s](t), a = swing * RAD, b = out * RAD, hip = [SIT.x + (s === "left" ? 0.068 : -0.068), SIT.y - 0.035, SIT.z];
    // The places of the knee were drawn for a thigh of 343 mm.
    const [x, y, z] = [kx, ky, kz].map((v, i) => hip[i] + ((v - hip[i]) * THIGH) / 0.343), foot = [x + SHIN * sin(b), y - SHIN * cos(a) * cos(b), z + SHIN * sin(a) * cos(b)];
    return [s, { x: foot[0], z: foot[2], air: foot[1] - ANKLE, turn: turn[s], pitch: toes - swing, pole: [x, y, z].map((v, i) => v - (foot[i] + hip[i]) / 2) }];
  }));
};
/** Flat on what she sits on, wherever that hand is. */
const onEdge = (x, z, points = [0.15, -0.3, 1]) => hand("hips", [x, 0.028 - SIT.top, z], points, [0, -1, 0], [0.8, 0.1, -1]);

/** Sitting on the edge of a window. `seated` holds her there; what goes on below the edge is hers to swing. */
export const sits = (seated) => ({
  // Holds on to the edge and lets her boots swing: they never quite agree, and stop when something passes below.
  sit_swing: rest([], 1, () => seated(8.4, {
    hips: [[0, -2, -2, 0], [2.1, -3, 3, 2], [4.2, -2, -3, -2], [6.4, 0, 2, 1]],
    torso: [[0, 1, -3, 3], [1.4, -2, 3, 5], [2.9, 1, 6, 2], [4.3, -3, -4, -5], [5.6, 9, -7, -3], [7, 8, -4, -2]], look: [[0, -2, -3, 6], [1.4, -7, 4, 9], [2.8, 0, 8, 2], [4.2, -6, -5, -9], [5.5, 9, -10, -4], [6.4, 11, -6, -2], [7.2, 6, 2, 4]],
    leftShoulder: [[0, 0, 0, 11], [4.2, 0, 0, 14], [6.2, 0, 0, 6]], rightShoulder: [[0, 0, 0, -12], [2, 0, 0, -15], [6.2, 0, 0, -6]],
  }, {
    left: [[0, onEdge(0.2, 0.06)], [4, onEdge(0.2, 0.055)]], right: [[0, onEdge(0.19, 0.07)], [4, onEdge(0.19, 0.075)]], fingers: { left: [[0, "cup"]], right: [[0, "cup"]] },
    feet: legs(8.4, { left: 6, right: -9 }, {
      left: [[0, 0.06, 0.5, 0.04, -14, 2, 18], [0.7, 0.06, 0.515, 0.04, 30, 3, 24], [1.4, 0.06, 0.5, 0.04, -16, 2, 14], [2.1, 0.06, 0.515, 0.04, 33, 4, 26], [2.8, 0.06, 0.5, 0.04, -12, 2, 16], [3.5, 0.06, 0.51, 0.04, 26, 3, 22], [4.2, 0.06, 0.5, 0.04, -8, 2, 16], [5, 0.06, 0.5, 0.04, 7, 2, 20], [6.6, 0.06, 0.5, 0.04, 3, 2, 22], [7.4, 0.06, 0.51, 0.04, 18, 3, 22]],
      right: [[0, -0.09, 0.51, 0.04, 24, -3, 24], [0.75, -0.09, 0.5, 0.04, -15, -2, 15], [1.45, -0.09, 0.515, 0.04, 28, -4, 24], [2.15, -0.09, 0.5, 0.04, -13, -2, 14], [2.9, -0.09, 0.515, 0.04, 31, -3, 26], [3.65, -0.09, 0.5, 0.04, -10, -2, 16], [4.6, -0.09, 0.505, 0.04, 14, -2, 20], [5.6, -0.09, 0.5, 0.04, 2, -2, 22], [6.8, -0.09, 0.5, 0.04, 5, -2, 22], [7.6, -0.09, 0.5, 0.04, -8, -2, 18]],
    }),
  })),

  // Knees up, arms round them, and the head finds a place to rest on one side and then the other.
  sit_hug: rest(["neutral", "relaxed", "sad", "bored", "embarrassed"], 0.8, () => {
    const up = (t) => { const wiggle = 7 * max(0, sin((t - 5.6) * 7)) * (t > 5.6 && t < 7.4 ? 1 : 0); return { left: { x: 0.03, z: 0.255, air: SIT.y - SIT.top, turn: 3, pitch: -wiggle, pole: [0.12, 1, 0.5] }, right: { x: -0.062, z: 0.24, air: SIT.y - SIT.top, turn: -5, pitch: 0, pole: [-0.14, 1, 0.5] } }; };
    const hug = hand("hips", [0.015, 0.150, 0.385], [-0.9, -0.2, 0.15], [-0.05, 0.1, -1], [1, -0.35, 0.1]);
    return seated(9.6, {
      hips: [[0, -7, -3, 2], [4.8, -6, 3, -2]], torso: [[0, 21, 5, 5], [2.6, 23, 4, 6], [4.6, 19, -4, -4], [7.4, 21, -5, -5]], look: [[0, 11, 7, 13], [2.2, 13, 9, 15], [3.4, 2, 3, 4], [4.6, 10, -8, -12], [6.6, 13, -9, -15], [8.4, -1, 0, 3]],
      leftShoulder: [[0, 0, 0, 6], [4.8, 0, 0, 8]], rightShoulder: [[0, 0, 0, -7], [4.8, 0, 0, -5]],
    }, { left: [[0, hug], [4.8, moved(hug, 0, 0.012)]], right: [[0, moved(hug, 0.01, -0.028, 0.022)], [4.8, moved(hug, 0.01, -0.016, 0.022)]], fingers: { left: [[0, "soft"]], right: [[0, "cup"]] }, feet: up });
  }),

  // Elbows on her knees and both cheeks in her hands: swings her head to a tune and knocks her heels together.
  sit_cheeks: rest(["neutral", "happy", "excited", "teasing", "bored"], 0.8, () => {
    const cup = hand("head", [0.042, -0.08, 0.078], [0.34, 1, -0.08], [-0.75, 0.2, -0.65], [0.3, -1, 0.35]);
    return seated(8.8, {
      hips: [[0, 9, 0, 0], [4.4, 10, 0, 0]], torso: [[0, 24, 3, 5], [2.2, 26, -4, -5], [4.4, 24, 4, 6], [5.6, 27, 0, 0], [7.2, 25, -2, -3]], look: [[0, -19, -2, 6], [1.1, -16, 0, 1], [2.2, -20, 3, -6], [3.3, -16, 0, 0], [4.4, -20, -2, 6], [5.5, -23, 0, 2], [6.4, -21, 5, 3], [7.4, -18, -4, -10]],
    }, { left: [[0, cup], [2.2, moved(cup, 0, 0.012)], [4.4, cup]], right: [[0, moved(cup, 0.004, 0.018)], [2.2, moved(cup, 0.006, -0.004)], [4.4, moved(cup, 0.004, 0.02)]], fingers: { left: [[0, "soft"]], right: [[0, "soft"]] },
      feet: legs(8.8, { left: -12, right: 10 }, { left: [[0, 0.095, 0.505, 0.035, 4, -4, 16], [1.1, 0.095, 0.505, 0.035, -4, -7, 14], [2.2, 0.095, 0.505, 0.035, 12, -3, 18], [4.4, 0.095, 0.505, 0.035, -2, -5, 14], [5.5, 0.1, 0.505, 0.035, 2, 7, 16], [5.8, 0.09, 0.505, 0.035, 2, -7, 16], [6.2, 0.1, 0.505, 0.035, 2, 7, 16], [6.5, 0.09, 0.505, 0.035, 2, -7, 16], [7.4, 0.095, 0.505, 0.035, 8, -4, 18]], right: [[0, -0.115, 0.505, 0.035, 10, 3, 18], [1.1, -0.115, 0.505, 0.035, 2, 6, 14], [2.2, -0.115, 0.505, 0.035, -6, 3, 12], [4.4, -0.115, 0.505, 0.035, 12, 4, 18], [5.5, -0.12, 0.505, 0.035, 3, -7, 16], [5.8, -0.11, 0.505, 0.035, 3, 7, 16], [6.2, -0.12, 0.505, 0.035, 3, -7, 16], [6.5, -0.11, 0.505, 0.035, 3, 7, 16], [7.4, -0.115, 0.505, 0.035, -2, 3, 14]] }),
    });
  }),

  // Leans back on her hands with her ankles crossed and looks at the sky, as if snow were due any minute.
  sit_back: rest(["neutral", "relaxed", "happy", "smug", "bored"], 0.8, () => seated(10, {
    hips: [[0, -11, 3, 2], [5, -12, -2, -1]], torso: [[0, -9, -3, -4], [3, -12, 3, -2], [5.6, -10, 4, 3], [8, -7, -4, -2]], look: [[0, 1, 4, -8], [1.8, -8, 9, -9], [3.6, -10, -4, -4], [5.2, -6, -14, 6], [6.6, 14, -3, 6], [7.8, 12, 2, -6], [9, 5, 6, -9]],
    leftShoulder: [[0, 0, 0, 10], [5, 0, 0, 13]], rightShoulder: [[0, 0, 0, -13], [5, 0, 0, -10]],
  }, { left: [[0, onEdge(0.2, -0.19, [0.6, -0.25, -0.75])], [5, onEdge(0.2, -0.185, [0.6, -0.25, -0.75])]], right: [[0, onEdge(0.18, -0.2, [0.45, -0.25, -0.85])], [5, onEdge(0.18, -0.205, [0.45, -0.25, -0.85])]], fingers: { left: [[0, "open"]], right: [[0, "soft"]] },
    feet: legs(10, { left: 4, right: -4 }, { left: [[0, 0.055, 0.51, 0.04, 34, -7, 26], [3, 0.055, 0.51, 0.04, 37, -7, 22], [6.4, 0.055, 0.51, 0.04, 33, -7, 28]], right: [[0, -0.075, 0.53, 0.04, 41, 15, 24], [1.2, -0.075, 0.53, 0.04, 42, 15, 8], [1.7, -0.075, 0.53, 0.04, 42, 15, 32], [2.2, -0.075, 0.53, 0.04, 43, 15, 8], [2.8, -0.075, 0.53, 0.04, 43, 15, 26], [6.4, -0.075, 0.53, 0.04, 39, 15, 28], [7.4, -0.075, 0.53, 0.04, 40, 15, 6], [8, -0.075, 0.53, 0.04, 40, 15, 28]] }),
  }), { wide: true }),

  // Side-saddle on one arm, both knees to the same side; the free hand tidies her hair and falls back into her lap.
  sit_side: rest(["neutral", "smug", "teasing", "relaxed", "embarrassed"], 0.8, () => {
    const lap = hand("hips", [0.06, 0.07, 0.18], [-0.35, -0.2, 0.9], [0.05, -1, -0.1], [1, -0.1, -0.4]), hair = (x, y, z, f, p) => hand("head", [x, y, z], f, p, [1, -0.6, 0.35]);
    return seated(9.2, {
      hips: [[0, -2, -24, -4], [4.6, -2, -21, -5]], torso: [[0, 1, 9, -9], [2.4, -1, 12, -11], [4.8, 2, 6, -7], [7, 3, 9, -9]], look: [[0, 1, 14, 9], [1.6, -3, 9, 12], [3.3, 4, 20, 16], [4.4, 2, 22, 14], [5.6, -4, 8, 5], [7.2, 6, 4, 8]], leftShoulder: [[0, 0, 0, 14], [4.6, 0, 0, 11]],
    }, { left: [[0, onEdge(0.25, -0.03, [0.85, -0.25, 0.4])], [4.6, onEdge(0.25, -0.025, [0.85, -0.25, 0.4])]], right: [[0, lap], [1.9, lap], [2.9, hair(0.13, 0.05, 0.11, [-0.35, 0.9, -0.2], [-0.8, 0, -0.6])], [3.4, hair(0.125, 0.02, 0.04, [-0.1, 0.7, -0.7], [-1, 0, -0.1])], [4, hair(0.15, -0.09, 0.04, [0.1, 0.85, -0.3], [-1, 0, -0.3])], [4.7, hand("chest", [0.19, -0.08, 0.15], [0.05, -0.2, 1], [-1, -0.3, 0], [0.9, -1, -0.3])], [5.8, lap]], fingers: { left: [[0, "open"]], right: [[0, "soft"], [3.3, "chin", 0.5], [4.6, "soft", 0.5]] },
      feet: legs(9.2, { left: -20, right: -24 }, { left: [[0, -0.05, 0.505, 0.02, -4, -17, 22], [3, -0.05, 0.505, 0.02, -2, -20, 26], [6, -0.05, 0.505, 0.02, -6, -15, 20]], right: [[0, -0.2, 0.505, 0.0, 6, -21, 24], [3, -0.2, 0.505, 0.0, 4, -24, 18], [4.6, -0.2, 0.505, 0.0, 12, -22, 30], [6, -0.2, 0.505, 0.0, 5, -19, 22]] }),
    });
  }),

  // Turned a little to one side, one leg over the other and the boot keeping time: the lady of the window.
  sit_cross: rest(["neutral", "smug", "serious", "teasing", "relaxed"], 0.8, () => {
    const low = hand("hips", [0.0, 0.115, 0.26], [-0.6, -0.25, 0.7], [0, -1, 0.15], [1, -0.3, -0.3]), over = moved(low, 0.035, 0.024, 0.01), kick = [0, 1, 2, 3].flatMap((i) => [[0.4 + i * 0.7, 30, 34], [0.75 + i * 0.7, 15, 20]]), shown = hand("chest", [0.17, 0.05, 0.23], [0.1, 0.85, 0.5], [-0.25, -0.2, 1], [0.7, -1, -0.2]);
    return seated(9, {
      hips: [[0, -3, 30, 3], [4.5, -3, 33, 3]], torso: [[0, -3, -17, -5], [2.4, -5, -21, -5], [5, -2, -14, -3], [7, -5, -22, -6]], look: [[0, -4, -9, 3], [1.8, -6, -3, 6], [3.4, -3, -19, 2], [4.8, 4, -19, 5], [5.8, 3, -21, 9], [6.7, -7, -4, 4], [7.8, -4, -8, 7]],
    }, { left: [[0, low], [4.5, moved(low, 0, 0.004)]], right: [[0, over], [3.9, over], [4.8, shown], [5.6, moved(shown, 0.01, 0.012)], [6.7, over]], fingers: { left: [[0, "soft"]], right: [[0, "flat"], [4.6, "open", 0.4], [6.6, "flat", 0.5]] },
      feet: legs(9, { left: 26, right: 34 }, { left: [[0, 0.2, 0.5, 0.0, -10, -9, 8], [4.5, 0.2, 0.5, 0.0, -8, -9, 8]], right: [[0, 0.15, 0.555, -0.01, 15, 21, 20], ...kick.map(([t, a, toe]) => [t, 0.15, 0.555, -0.01, a, 21, toe]), [4.4, 0.15, 0.555, -0.01, 18, 21, 26], [6.6, 0.15, 0.555, -0.01, 16, 21, 22], [7, 0.15, 0.555, -0.01, 30, 21, 34], [7.4, 0.15, 0.555, -0.01, 14, 21, 18], [7.8, 0.15, 0.555, -0.01, 28, 21, 32]] }),
    });
  }),

  // On her tummy along the top of the window, chin on her hands, boots in the air behind her.
  sit_prone: rest(["neutral", "happy", "teasing", "bored", "excited"], 0.7, () => {
    const cup = hand("head", [0.068, -0.122, 0.068], [-0.1, 1, 0.12], [-1, 0.1, -0.3], [0.45, -1, 0.35]);
    // Boots in the air: each shin has its own time, and now and then they stop crossed.
    const swing = { left: M.curve([[0, 62], [1.1, 104], [2.2, 66], [3.3, 108], [4.4, 70], [5.4, 96], [7, 92]], 8.8), right: M.curve([[0, 102], [1.2, 60], [2.3, 98], [3.4, 64], [4.6, 104], [5.6, 84], [7.2, 80]], 8.8) };
    const shin = (side, x, out, t) => { const a = swing[side](t), b = out * RAD; return { x: x + SHIN * sin(b), z: SIT.z + 0.013 - THIGH - SHIN * cos(a * RAD), air: SIT.y - 0.03 + SHIN * sin(a * RAD) * cos(b) - ANKLE, turn: 0, pitch: 90 + a * 0.62, pole: [x * 0.6, -1, -0.8] }; };
    const m = seated(8.8, { hips: [[0, 80, 0, 0], [4.4, 80, 0, 2]], torso: [[0, -20, 2, 3], [2.2, -22, -3, -3], [4.4, -19, 3, 4], [6.6, -23, 0, 0]], look: [[0, -44, -22, 9], [2.2, -46, -17, -9], [4.4, -43, -27, 11], [6.6, -47, -16, -3]] }, { left: [[0, cup]], right: [[0, moved(cup, 0, 0.01)]], fingers: { left: [[0, "soft"]], right: [[0, "soft"]] }, feet: (t) => ({ left: shin("left", 0.09, 12, t), right: shin("right", -0.12, -9, t) }) });
    // Seen head on, all of her hides behind her face: she lies across the window, turned about a point under her chest.
    const turn = M.deg(0, 40, 0), about = M.V(SIT.x, 0, SIT.z + 0.12);
    m.p.forEach((p) => { p.sub(about).applyQuaternion(turn).add(about); });
    for (const q of m.q.hips) q.premultiply(turn);
    return M.continuous(m);
  }, { wide: true }),
});
