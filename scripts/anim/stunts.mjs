// What the desktop pet does with windows and with the air: climbing onto one, falling off it, landing, being carried.
//
// Everything is made facing +z, where the window is while she climbs it, and `yaw` turns the whole of her at the end.
// `root` is her way across the desktop in metres, [t, ahead, up]; with `fit` it ends at 1 and the pet gives it its size.
// Hands and feet on something are held in the world ("wall"): there y = 0 is where her floor was when the clip began.
import * as M from "./motion.mjs";
import { STANCE, act, hand } from "./act.mjs";
import { falls } from "./falls.mjs";

const { PI, sin, cos, max } = Math, FPS = M.FPS, SIDES = ["left", "right"];
const ease = M.ease, sign = (s) => (s === "left" ? 1 : -1);
/** Height of what she sits on above the floor she would stand on: the pet's `SEAT_BOTTOM_MARGIN_DIP`. */
const SEAT = 0.761;
/** Where the edge is when she hangs from it with both arms, and where the window's face is. */
const HANG = 1.63, WALL = 0.2;
const RISE = HANG - SEAT;

const moved = (k, x = 0, y = 0, z = 0, more = {}) => ({ ...k, at: [k.at[0] + x, k.at[1] + y, k.at[2] + z], ...more });
const both = (keys, late = 0.03) => ({ left: keys, right: keys.map(([t, k], i) => [i && i < keys.length - 1 ? t + late : t, k && { ...k, at: [k.at[0] - 0.006, k.at[1] + 0.008, k.at[2]] }]) });
const same = (shape) => ({ left: [[0, shape]], right: [[0, shape]] });
const shapes = (...keys) => ({ left: keys, right: keys });

// Hands on the window. x grows away from the midline.
const edge = (x = 0.15, y = HANG - 0.02, z = WALL - 0.035) => hand("wall", [x, y, z], [-0.05, 1, 0.12], [0, 0.05, 1], [0.8, -1, -0.25]);
const press = (x = 0.17, y = HANG + 0.03, z = WALL - 0.02) => hand("wall", [x, y, z], [-0.25, -0.05, 1], [0, -1, 0], [0.75, 0.2, -1]);
// In the air.
const thrown = hand("chest", [0.24, -0.1, -0.2], [0.2, -0.7, -0.6], [-0.9, 0, -0.2], [0.7, 0, -1]);
const wide = (y = 0.12, x = 0.4, z = 0.06) => hand("chest", [x, y, z], [0.95, 0.3, 0.15], [0.1, -0.5, 0.85], [0.35, -1, -0.35]);
const over = hand("head", [0.17, 0.27, 0.05], [0.15, 1, 0], [-0.2, 0, 1], [1, 0.1, 0.1]);
const lap = hand("hips", [0.05, 0.065, 0.2], [-0.55, -0.12, 0.85], [0, -1, -0.1], [1, -0.2, -0.4]);
const beside = hand("hips", [0.2, -0.065, 0.02], [0.25, -0.15, 1], [0, -1, 0], [0.8, 0, -1]);
const hem = hand("hips", [0.29, -0.12, 0.05], [0.35, -0.9, 0.15], [-0.85, -0.25, 0.1], [0.85, 0.1, -0.5]);
const heart = hand("chest", [0.045, 0.0, 0.17], [-0.5, 0.75, 0.15], [-0.75, -0.55, -0.2], [0.9, -0.7, 0]);
const behind = hand("hips", [0.17, -0.04, -0.13], [0.35, -0.75, -0.5], [0, -0.6, -0.8], [0.7, 0, -1]);

// A closed curve comes back to its first key by itself.
const closed = (keys, loop) => (loop && keys[0][0] === 0 ? keys.filter((k) => Math.abs(k[0] - loop) > 1e-6) : keys);
const line = (keys, loop) => along(closed(keys, loop), loop);
const along = (keys, loop) => { const n = keys[0].length - 1, all = Array.from({ length: n }, (_, c) => M.curve(keys.map((k) => [k[0], k[c + 1]]), loop)); return (t) => all.map((f) => f(t)); };

/** The clips, given the shared standing loop and the seated one the pet rests in on a window. */
export function stunts(standing, sitting, take) {
  const hip = M.rest().world.hips;

  /**
   * legs: [t, thigh forward, knee, thigh outwards, toes down] in degrees, for each side; feet: [t, x, y, z, toes down] | [t, 0]
   * on the wall's or the floor's own axes; yaw: [t, degrees]; from, to: seated at the beginning or at the end, for how long.
   */
  const stunt = (seconds, { root = [[0, 0, 0]], legs = {}, feet = {}, yaw, sit = {}, loop = false, hips, turns = {}, fingers = same("soft"), left, right, fit, ...more }) => {
    const span = loop ? seconds : undefined, way = root.length > 1 ? line(root, undefined) : () => [root[0][1], root[0][2]];
    const lifted = (t) => (fit ? 0 : way(t)[1]), m = act(standing, seconds, { hips, turns, left, right, fingers, loop, lean: 0, plant: false, frames: (t) => ({ wall: { p: M.V(0, -lifted(t), 0), q: new M.Quaternion() } }) });
    const swing = Object.fromEntries(SIDES.map((s) => [s, legs[s] && line(legs[s], span)])), about = yaw && line(yaw, span);
    const step = Object.fromEntries(SIDES.map((s) => { const keys = feet[s]; if (!keys) return [s, null]; const solid = keys.map((k, i) => [k[0], ...(k[1] === 0 && k.length === 2 ? (keys.slice(i).find((x) => x.length > 2) ?? keys.slice(0, i).reverse().find((x) => x.length > 2)).slice(1) : k.slice(1))]); return [s, { at: line(solid, span), on: M.curve(closed(keys, span).map((k) => [k[0], k.length > 2 ? 1 : 0]), span) }]; }));
    for (let i = 0; i < m.n; i += 1) {
      const t = i / FPS;
      for (const s of SIDES) {
        const k = sign(s), bones = ["UpperLeg", "LowerLeg", "Foot", "Toes"].map((b) => s + b);
        if (swing[s]) { const [thigh, knee, out, toe] = swing[s](t); [M.deg(-thigh, 0, k * out).multiply(M.deg(0, -k * out * 0.3, 0)), M.deg(knee, 0, 0), M.deg(toe, 0, 0), M.deg(toe > 20 ? (toe - 20) * 0.5 : 0, 0, 0)].forEach((q, j) => m.q[bones[j]][i].copy(q)); }
        if (step[s]) {
          const on = step[s].on(t), [x, y, z, toe] = step[s].at(t), was = bones.map((b) => m.q[b][i].clone()); if (on < 0.002) continue;
          M.plant(m, i, s, M.V(x * k, y - lifted(t), z), M.deg(0, k * 6, 0).multiply(M.deg(toe, 0, 0)), M.V(k * 0.35, 0.1, 1)); m.q[bones[3]][i].copy(M.deg(-max(0, toe) * 0.9, 0, 0));
          bones.forEach((b, j) => { const goal = m.q[b][i].clone(); m.q[b][i].copy(was[j]).slerp(goal, on); });
        }
      }
      if (about) { const q = M.deg(0, about(t)[0], 0); m.p[i].sub(M.V(0, 0, hip.z)).applyQuaternion(q).add(M.V(0, 0, hip.z)); m.q.hips[i].premultiply(q); }
      // Seated, the pet itself holds her hips: only the pose comes from the resting clip.
      const w = max(sit.from ? 1 - ease(t / sit.from) : 0, sit.to ? ease((t - (seconds - sit.to)) / (sit.to - 0.03)) : 0);
      if (w > 0) { const s = M.sample(sitting, 0); for (const b of M.BONES) m.q[b][i].slerp(s.q[b], w); m.p[i].lerp(hip, w); }
    }
    const path = root.length > 1 ? Array.from({ length: m.n }, (_, i) => { const [a, u] = way(i / FPS), k = fit ? 1 : hip.y; return [i / FPS, a / k, u / k]; }) : [[0, 0, 0]];
    if (loop && root.length > 1) path.push([seconds, root.at(-1)[1] / hip.y, root.at(-1)[2] / hip.y]);
    return { loop, ...(fit && { fit: true }), ...more, motion: M.continuous(m), root: path };
  };
  const pair = (...keys) => ({ left: keys, right: keys });
  const floor = (side, t, up = 0, toe = 0) => { const f = STANCE[side]; return [t, Math.abs(f.x), M.rest().world.leftFoot.y + up, f.z, toe]; };
  const standingFeet = (...keys) => Object.fromEntries(SIDES.map((s) => [s, keys.map((k) => (k.length === 1 ? [k[0], 0] : floor(s, ...k)))]));
  const SOLE = M.rest().world.leftFoot.y;

  const all = {
    // ------------------------------------------------------------ up onto a window
    /** A low window: hands behind her on the edge, and up she hops. */
    climb_perch: stunt(0.62, {
      ...both([[0, 0], [0.08, 0], [0.4, behind], [0.62, behind]]), feet: standingFeet([0, 0], [0.62, 0, 12]), fingers: shapes([0, "relaxed"], [0.4, "flat"]),
      hips: [[0, 0, 0, 0], [0.2, 0, 0, 0.5], [0.52, 0, -9, -4], [0.62, 0, -8, -4]], turns: { hips: [[0, 0, 0, 0], [0.5, 14, 0, 0], [0.62, 12, 0, 0]], torso: [[0, 0, 0, 0], [0.24, 0, 16, 0], [0.5, 10, 2, 0], [0.62, 8, 0, 0]], look: [[0, 0, 0, 0], [0.22, 16, 34, 0], [0.36, 14, 28, 0], [0.56, -10, 0, 0], [0.62, -10, 0, 0]] },
    }),
    climb_hop: stunt(0.42, {
      fit: true, root: [[0, 0, 0], [0.1, 0, 0.45], [0.22, 0, 0.98], [0.3, 0, 1.13], [0.42, 0, 1]], ...both([[0, behind], [0.2, moved(behind, 0.03, 0.02)], [0.42, beside]]), fingers: same("flat"),
      legs: { left: [[0, 28, 50, 4, 12], [0.12, 14, 26, 4, 38], [0.3, 62, 52, 3, 26], [0.42, 76, 66, 1, 14]], right: [[0, 28, 50, 4, 12], [0.12, 6, 22, 4, 40], [0.32, 56, 60, 3, 28], [0.42, 74, 72, 1, 14]] },
      hips: [[0, 0, -8, -4], [0.12, 0, 0, 0], [0.42, 0, 0, 0]], turns: { hips: [[0, 12, 0, 0], [0.2, -8, 0, 0], [0.42, -7, 0, 0]], torso: [[0, 8, 0, 0], [0.2, -4, 0, 0], [0.42, 6, 0, 0]], look: [[0, -10, 0, 0], [0.42, 2, 0, 0]] }, mouth: [[0, 0, 0], [0.15, 0.3, 0.1], [0.42, 0, 0]],
    }),
    /** Straight up with a turn in the air, to land sitting. */
    climb_gather: stunt(0.72, {
      ...both([[0, 0], [0.12, 0], [0.5, thrown], [0.72, moved(thrown, 0, 0.02, 0)]]), feet: standingFeet([0, 0], [0.5, 0, 5], [0.72, 0, 14]), fingers: shapes([0, "relaxed"], [0.5, "fist"]),
      hips: [[0, 0, 0, 0], [0.18, 0, 0.4, 0], [0.56, 0, -21, -6], [0.72, 0, -20, -5]], turns: { hips: [[0, 0, 0, 0], [0.56, 24, 0, 0], [0.72, 22, -8, 0]], torso: [[0, 0, 0, 0], [0.2, -7, 0, 0], [0.56, 20, 10, 0], [0.72, 18, 14, 0]], look: [[0, 0, 0, 0], [0.2, -18, 6, 0], [0.56, -34, -8, 0], [0.72, -34, -10, 0]] },
    }),
    climb_twirl: stunt(0.8, {
      fit: true, root: [[0, 0, 0], [0.12, 0, 0.36], [0.28, 0, 0.78], [0.44, 0, 1.06], [0.54, 0, 1.12], [0.66, 0, 1.08], [0.8, 0, 1]], yaw: [[0, 0], [0.06, 0], [0.62, 360], [0.8, 360]],
      ...both([[0, thrown], [0.12, over], [0.3, { ...heart, at: [0.06, 0.02, 0.16] }], [0.5, heart], [0.68, wide(0.05, 0.36, 0.1)], [0.8, beside]], 0.02), fingers: shapes([0, "fist"], [0.15, "open", 0.12], [0.35, "soft"], [0.7, "open", 0.15]),
      legs: { left: [[0, 60, 96, 6, 10], [0.12, -6, 8, 2, 44], [0.32, 44, 96, 2, 36], [0.54, 58, 84, 2, 30], [0.8, 76, 64, 1, 14]], right: [[0, 60, 96, 6, 10], [0.12, -8, 10, 2, 44], [0.32, 14, 60, 2, 40], [0.54, 48, 70, 2, 32], [0.8, 74, 70, 1, 14]] },
      hips: [[0, 0, -20, -5], [0.12, 0, 0, 0], [0.8, 0, 0, 0]], turns: { hips: [[0, 22, -8, 0], [0.12, -6, 0, 0], [0.4, 0, 0, 6], [0.8, -7, 0, 0]], torso: [[0, 18, 14, 0], [0.14, -8, -8, 0], [0.4, 6, -8, 0], [0.8, 6, 0, 0]], look: [[0, -34, -10, 0], [0.14, -22, 0, 0], [0.3, 0, 30, 0], [0.55, 6, 10, 0], [0.8, 2, 0, 0]] }, face: "excited", mouth: [[0, 0, 0], [0.1, 0.6, 0.1], [0.6, 0.4, 0], [0.8, 0.1, 0]],
    }),
    /** Down on the edge: a bounce, the legs swing and the hands find it. The pet starts it a moment before she touches. */
    perch_land: stunt(1.15, {
      lead: 0.16, ...both([[0, beside], [0.16, beside], [0.62, beside], [0.98, lap], [1.15, lap]]), fingers: shapes([0, "flat"], [0.9, "soft"]),
      legs: { left: [[0, 62, 40, 3, 24], [0.16, 74, 62, 1, 14], [0.3, 84, 44, 1, 20], [0.52, 70, 92, 1, 6], [0.76, 78, 66, 0, 12], [1.15, 74, 76, 0, 8]], right: [[0, 58, 48, 3, 26], [0.16, 74, 70, 1, 14], [0.33, 82, 54, 1, 20], [0.56, 70, 88, 1, 6], [0.8, 77, 70, 0, 12], [1.15, 74, 76, 0, 8]] },
      hips: [[0, 0, 1, 0], [0.16, 0, 0, 0], [0.24, 0, -2.6, 0], [0.4, 0, 1, 0], [0.56, 0, -0.5, 0], [0.75, 0, 0, 0], [1.15, 0, 0, 0]], turns: { hips: [[0, -7, 0, 0], [0.26, 4, 0, 0], [0.5, -3, 0, 0], [0.8, 0, 0, 0], [1.15, 0, 0, 0]], torso: [[0, 4, 0, 0], [0.27, 17, 0, 0], [0.5, -2, 0, 0], [0.8, 2, 0, 0], [1.15, 0, 0, 0]], look: [[0, 8, 0, 0], [0.3, 14, 0, 0], [0.52, -8, 0, 4], [0.85, -2, 0, 6], [1.15, 0, 0, 2]] }, sit: { to: 0.45 },
    }),

    // ------------------------------------------------------------ off it, and through the air
    /** On purpose: she looks down, swings her legs and pushes off. */
    off_hop: stunt(1.02, {
      root: [[0, 0, 0], [0.7, 0, 0], [0.86, 0, 0.05], [1.02, 0, 0.13]], ...both([[0, lap], [0.12, lap], [0.42, beside], [0.8, beside], [1.02, wide(0.02, 0.36, -0.04)]]), fingers: shapes([0, "soft"], [0.4, "flat"], [0.95, "open", 0.2]),
      legs: { left: [[0, 74, 76, 0, 8], [0.36, 78, 48, 0, 16], [0.64, 66, 100, 0, 4], [0.86, 60, 40, 2, 26], [1.02, 34, 46, 4, 32]], right: [[0, 74, 76, 0, 8], [0.4, 78, 54, 0, 16], [0.66, 66, 98, 0, 4], [0.88, 56, 44, 2, 28], [1.02, 26, 38, 4, 34]] },
      hips: [[0, 0, 0, 0], [0.7, 0, 0.5, 3], [0.86, 0, 3, 7], [1.02, 0, 2, 5]], turns: { hips: [[0, 0, 0, 0], [0.42, 6, 0, 0], [0.7, 17, 0, 0], [1.02, 4, 0, 0]], torso: [[0, 2, 0, 0], [0.4, 12, 0, 0], [0.7, 14, 0, 0], [0.9, -4, 0, 0], [1.02, -2, 0, 0]], look: [[0, 0, 0, 2], [0.32, 26, 6, 0], [0.56, 22, -4, 0], [0.8, -6, 0, 0], [1.02, 6, 0, 0]] }, face: "happy", sit: { from: 0.3 },
    }),
    /** The window is gone from under her: nothing happens for a moment, and then she looks down. */
    off_gone: stunt(0.62, {
      ...both([[0, lap], [0.14, wide(0.02, 0.3, 0.12)], [0.3, wide(0.16, 0.38, 0.08)], [0.42, wide(0.02, 0.38, 0.08)], [0.52, wide(0.2, 0.38, 0.06)], [0.62, wide(0.1, 0.4, 0.06)]]), fingers: shapes([0, "soft"], [0.15, "open", 0.15]),
      legs: { left: [[0, 74, 76, 0, 8], [0.12, 70, 50, 4, 24], [0.26, 34, 60, 6, 30], [0.38, 74, 60, 6, 24], [0.5, 26, 56, 6, 32], [0.62, 60, 60, 6, 28]], right: [[0, 74, 76, 0, 8], [0.12, 60, 60, 4, 24], [0.26, 72, 60, 6, 26], [0.38, 28, 58, 6, 32], [0.5, 72, 60, 6, 26], [0.62, 26, 50, 6, 32]] },
      hips: [[0, 0, 0, 0], [0.1, 0, 1.6, 0], [0.62, 0, 0, 0]], turns: { hips: [[0, 0, 0, 0], [0.2, -5, 0, 0], [0.62, 2, 0, 0]], torso: [[0, 0, 0, 0], [0.12, -8, 0, 0], [0.4, 5, 0, 0], [0.62, 0, 0, 0]], look: [[0, 0, 0, 0], [0.1, -8, 0, 0], [0.24, -3, 0, 0], [0.42, 27, 0, 0], [0.54, 25, 0, 0], [0.62, 6, 0, 0]] }, face: "surprised", mouth: [[0, 0, 0], [0.1, 0.1, 0.5], [0.44, 0.1, 0.4], [0.62, 0.8, 0.2]], sit: { from: 0.12 },
    }),
    /** On her back, hands and feet left behind. */
    air_back: stunt(1.2, {
      loop: true, yaw: [[0, 52]], left: [[0, hand("chest", [0.2, 0.16, 0.3], [0.2, 0.5, 0.9], [-0.5, -0.6, 0.2], [0.8, -0.6, -0.4])], [0.6, hand("chest", [0.24, 0.22, 0.27], [0.25, 0.6, 0.8], [-0.5, -0.6, 0.2], [0.8, -0.6, -0.4])]], right: [[0, hand("chest", [0.24, 0.24, 0.26], [0.25, 0.6, 0.8], [-0.5, -0.6, 0.2], [0.8, -0.6, -0.4])], [0.6, hand("chest", [0.2, 0.14, 0.31], [0.2, 0.5, 0.9], [-0.5, -0.6, 0.2], [0.8, -0.6, -0.4])]], fingers: same("open"),
      legs: { left: [[0, 72, 54, 6, 24], [0.6, 60, 40, 6, 28]], right: [[0, 56, 40, 6, 28], [0.6, 70, 58, 6, 24]] }, hips: [[0, 0, -30, 0]], turns: { hips: [[0, -66, 0, 2], [0.6, -62, 0, -2]], torso: [[0, 14, 0, 3], [0.6, 16, 0, -3]], look: [[0, 20, 6, 0], [0.6, 24, -4, 0]] }, face: "surprised", mouth: [[0, 0.1, 0.6], [0.6, 0.3, 0.5], [1.2, 0.1, 0.6]],
    }),
    /** Slowly, holding her skirt out like a parasol. */
    air_glide: stunt(2.4, {
      loop: true, left: [[0, hem], [1.2, moved(hem, 0.02, 0.035)]], right: [[0, moved(hem, 0.02, 0.03)], [1.2, hem]], fingers: same("pinch"), legs: { left: [[0, 18, 46, -1, 40], [1.2, 24, 56, -1, 40]], right: [[0, 6, 26, -1, 44], [1.2, 2, 20, -1, 44]] },
      turns: { hips: [[0, -3, 6, 5], [1.2, -3, -6, -5]], torso: [[0, 3, 2, -4], [1.2, 3, -2, 4]], look: [[0, 15, 8, 4], [0.8, 4, 2, 7], [1.2, 14, -8, -4], [2, 3, -2, -7]] }, face: "relaxed",
    }),

    // ------------------------------------------------------------ down. The first `lead` seconds are still in the air.
    /** Too fast: she tips towards him, two quick steps catch her and two more take her back. */
    land_stumble: stunt(1.95, {
      lead: 0.2, yaw: [[0, 0], [0.3, 0], [0.55, 16], [1.1, 10], [1.6, 0], [1.95, 0]],
      left: [[0, wide(0.2)], [0.3, wide(0.05)], [0.46, wide(0.26, 0.36, 0.14)], [0.62, wide(0.02, 0.38, 0.1)], [0.8, wide(0.2, 0.36, 0.12)], [1, wide(0, 0.34, 0.1)], [1.7, 0], [1.95, 0]], right: [[0, wide(0.18)], [0.3, wide(0.1)], [0.46, wide(0.0, 0.38, 0.04)], [0.62, wide(0.26, 0.36, 0.1)], [0.8, wide(0.0, 0.38, 0.1)], [1, wide(0.06, 0.34, 0.1)], [1.7, 0], [1.95, 0]], fingers: shapes([0, "open"], [1.5, "relaxed", 0.4]), legs: pair([0, 14, 24, 5, 34], [0.2, 10, 14, 4, 26]),
      feet: { right: [[0, 0], [0.13, 0], [0.22, ...floor("right", 0, 0, 14).slice(1)], [0.3, ...floor("right", 0).slice(1)], [0.38, 0.07, SOLE + 0.07, 0.12, 14], [0.47, 0.07, SOLE, 0.23, 0], [0.98, 0.07, SOLE, 0.23, 0], [1.12, 0.07, SOLE + 0.04, 0.12, 12], [1.26, ...floor("right", 0).slice(1)], [1.95, ...floor("right", 0).slice(1)]], left: [[0, 0], [0.13, 0], [0.22, ...floor("left", 0, 0, 14).slice(1)], [0.32, ...floor("left", 0).slice(1)], [0.46, ...floor("left", 0, 0.02, 24).slice(1)], [0.58, 0.075, SOLE + 0.08, 0.17, 12], [0.68, 0.075, SOLE, 0.31, 0], [1.26, 0.075, SOLE, 0.31, 0], [1.42, 0.07, SOLE + 0.04, 0.14, 12], [1.58, ...floor("left", 0).slice(1)], [1.95, ...floor("left", 0).slice(1)]] },
      hips: [[0, 0, 0, 0], [0.2, 0, 0, 0], [0.36, 0, -12, 5], [0.52, 0, -7, 16], [0.74, 0, -8, 25], [1, 0, -5, 21], [1.28, 0, -2, 11], [1.6, 0, 0.4, 0], [1.95, 0, 0, 0]], turns: { hips: [[0, 0, 0, 0], [0.38, 20, 0, 0], [0.6, 24, 0, 4], [0.8, 12, 0, -4], [1.05, -5, 0, 0], [1.4, 0, 0, 0], [1.95, 0, 0, 0]], torso: [[0, 2, 0, 0], [0.4, 18, 0, 0], [0.8, 10, 0, 0], [1.05, -8, 0, 0], [1.5, 0, 0, 0], [1.95, 0, 0, 0]], look: [[0, 14, 0, 0], [0.4, -16, 0, 0], [0.8, -8, 0, 0], [1.1, 6, 0, 0], [1.6, -3, 0, 4], [1.95, 0, 0, 0]] }, face: "surprised", mouth: [[0.2, 0.2, 0.3], [0.4, 0.6, 0.3], [1, 0.1, 0.3], [1.3, 0, 0]],
    }),
    /** Down on her bottom, legs out, and a blink. */
    land_sit: stunt(1.5, {
      lead: 0.2, yaw: [[0, 0], [0.2, 14], [0.45, 44], [1.5, 42]], ...both([[0, wide(0.22)], [0.2, wide(0.18)], [0.36, hand("wall", [0.26, 0.07, -0.16], [0.35, -0.2, -0.9], [0, -1, 0], [0.7, 0.2, -0.8])], [1.5, hand("wall", [0.26, 0.07, -0.16], [0.35, -0.2, -0.9], [0, -1, 0], [0.7, 0.2, -0.8])]]), fingers: same("open"),
      legs: { left: [[0, 30, 40, 8, 26], [0.2, 48, 36, 8, 14], [0.32, 80, 22, 12, 10], [0.44, 98, 14, 12, 0], [0.62, 93, 14, 12, 2], [1.5, 93, 16, 12, 4]], right: [[0, 20, 40, 8, 28], [0.2, 44, 44, 8, 16], [0.34, 78, 30, 12, 10], [0.46, 94, 20, 12, 0], [0.66, 95, 30, 12, 2], [1.5, 95, 34, 12, 4]] },
      hips: [[0, 0, 0, 0], [0.2, 0, -8, -4], [0.36, 0, -77.5, -14], [0.47, 0, -72, -14], [0.6, 0, -77, -14], [1.5, 0, -76.5, -14]], turns: { hips: [[0, -4, 0, 0], [0.34, -10, 0, 0], [0.5, -14, 0, 0], [0.7, -7, 0, 0], [1.5, -7, 0, 0]], torso: [[0, 4, 0, 0], [0.38, 20, 0, 0], [0.55, 2, 0, 0], [0.8, 8, 0, 0], [1.5, 8, 0, 0]], look: [[0, 14, 0, 0], [0.38, 14, 0, 0], [0.56, -10, 0, 0], [0.8, 4, 0, 6], [0.95, 3, 14, 4], [1.1, 3, -14, 4], [1.25, 2, 10, 4], [1.5, 2, 0, 6]] },
      face: "surprised", mouth: [[0.2, 0.6, 0.2], [0.4, 0.1, 0.5], [0.9, 0, 0.3], [1.5, 0, 0.1]], eyes: [[0.3, 0, 0], [0.38, 1, 1], [0.56, 1, 1], [0.66, 0, 0]],
    }),
    /** From sitting on the floor to her feet. */
    rise_sit: stunt(1.9, {
      yaw: [[0, 42], [0.35, 42], [1.3, 6], [1.55, 0], [1.9, 0]],
      ...both([[0, hand("wall", [0.26, 0.07, -0.16], [0.35, -0.2, -0.9], [0, -1, 0], [0.7, 0.2, -0.8])], [0.3, hand("wall", [0.26, 0.07, -0.16], [0.35, -0.2, -0.9], [0, -1, 0], [0.7, 0.2, -0.8])], [0.7, hand("hips", [0.13, 0.03, 0.17], [-0.05, -0.4, 1], [-0.1, -1, -0.2], [1, 0, -0.6])], [1.1, hand("hips", [0.13, 0.03, 0.15], [-0.05, -0.6, 0.9], [-0.1, -1, -0.2], [1, 0, -0.6])], [1.6, 0], [1.9, 0]]), fingers: shapes([0, "open"], [0.6, "soft"], [1.6, "relaxed"]),
      legs: { left: [[0, 93, 16, 12, 4], [0.3, 96, 60, 10, 0]], right: [[0, 95, 34, 12, 4], [0.3, 98, 66, 10, 0]] }, feet: { left: [[0, 0], [0.12, 0], [0.42, 0.08, SOLE, 0.06, 0], [1.2, 0.08, SOLE, 0.06, 0], [1.34, 0.07, SOLE + 0.025, 0.02, 10], [1.46, ...floor("left", 0).slice(1)], [1.9, ...floor("left", 0).slice(1)]], right: [[0, 0], [0.14, 0], [0.46, 0.08, SOLE, 0.02, 0], [1.9, ...floor("right", 0).slice(1)]] },
      hips: [[0, 0, -76.5, -14], [0.22, 0, -76, -16], [0.5, 0, -70, -13], [0.82, 0, -48, -8], [1.2, 0, -8, -2], [1.42, 0, 0.6, 0], [1.9, 0, 0, 0]], turns: { hips: [[0, -7, 0, 0], [0.5, 24, 0, 0], [0.84, 34, 0, 0], [1.25, 8, 0, 0], [1.5, -2, 0, 0], [1.9, 0, 0, 0]], torso: [[0, 8, 0, 0], [0.5, 24, 0, 0], [0.84, 22, 0, 0], [1.3, -3, 0, 0], [1.9, 0, 0, 0]], look: [[0, 2, 0, 6], [0.4, 14, 0, 0], [0.84, -20, 0, 0], [1.3, 2, 0, 0], [1.6, -2, 0, 3], [1.9, 0, 0, 0]] }, mouth: [[0.3, 0, 0], [0.6, 0, 0.3], [1.1, 0, 0]],
    }),
    /** The skirt gets a few pats, one side and the other. */
    dust_off: stunt(2.2, {
      left: [[0, 0], [0.1, 0], [0.42, moved(hem, -0.1, 0.09, 0.05)], [0.54, moved(hem, -0.13, 0.04, 0.05)], [0.68, moved(hem, -0.09, 0.07, 0.05)], [0.8, moved(hem, -0.12, -0.01, 0.06)], [0.96, moved(hem, -0.08, 0.04, 0.05)], [1.08, moved(hem, -0.12, -0.05, 0.06)], [1.6, 0], [2.2, 0]], right: [[0, 0], [0.5, 0], [0.84, moved(hem, -0.1, 0.09, -0.02)], [0.98, moved(hem, -0.13, 0.03, -0.04)], [1.12, moved(hem, -0.09, 0.06, -0.03)], [1.24, moved(hem, -0.12, -0.02, -0.05)], [1.38, moved(hem, -0.09, 0.02, -0.03)], [1.5, moved(hem, -0.12, -0.05, -0.05)], [2, 0], [2.2, 0]], fingers: shapes([0, "relaxed"], [0.4, "flat"], [1.9, "relaxed", 0.4]), feet: standingFeet([0, 0], [2.2, 0]),
      hips: [[0, 0, 0, 0], [0.45, 1, -1.6, -1], [1.1, -0.8, -1.8, -1.4], [1.7, 0, 0, 0], [2.2, 0, 0, 0]], turns: { hips: [[0, 0, 0, 0], [0.45, 5, 5, 0], [1.1, 6, -8, 0], [1.75, 0, 0, 0], [2.2, 0, 0, 0]], torso: [[0, 0, 0, 0], [0.45, 14, 9, 3], [0.8, 13, 7, 3], [1.15, 14, -12, -3], [1.45, 13, -10, -3], [1.8, -2, 0, 0], [2.2, 0, 0, 0]], look: [[0, 0, 0, 0], [0.4, 15, 10, 0], [0.85, 14, 9, 0], [1.15, 14, -16, 0], [1.5, 12, -14, 0], [1.8, -3, 0, 5], [2.2, 0, 0, 0]] },
    }),
    /** Where did that come from? A hand to her head and a look up. */
    look_up: stunt(2.1, {
      right: [[0, 0], [0.12, 0], [0.55, hand("head", [0.07, 0.115, 0.07], [-0.6, 0.35, -0.5], [-0.1, -1, -0.2], [1, 0, 0.2])], [0.75, hand("head", [0.05, 0.12, 0.05], [-0.6, 0.35, -0.5], [-0.1, -1, -0.2], [1, 0, 0.2])], [0.95, hand("head", [0.08, 0.112, 0.07], [-0.6, 0.35, -0.5], [-0.1, -1, -0.2], [1, 0, 0.2])], [1.4, hand("head", [0.06, 0.12, 0.06], [-0.6, 0.35, -0.5], [-0.1, -1, -0.2], [1, 0, 0.2])], [1.95, 0], [2.1, 0]], left: [[0, 0], [0.6, { ...heart, at: [0.05, -0.02, 0.165] }], [1.3, heart], [1.9, 0], [2.1, 0]], fingers: shapes([0, "relaxed"], [0.5, "soft"], [1.9, "relaxed", 0.4]), feet: standingFeet([0, 0], [2.1, 0]),
      hips: [[0, 0, 0, 0], [0.5, -0.8, -0.6, -0.6], [1.4, -1, -0.4, -0.8], [1.9, 0, 0, 0], [2.1, 0, 0, 0]], turns: { torso: [[0, 0, 0, 0], [0.5, -7, 5, 0], [1.4, -8, 6, 0], [1.9, 0, 0, 0], [2.1, 0, 0, 0]], look: [[0, 0, 0, 0], [0.45, -24, 9, 3], [0.9, -28, 11, 5], [1.35, -26, -4, -3], [1.75, 3, 0, 4], [2.1, 0, 0, 0]] }, mouth: [[0.3, 0, 0], [0.5, 0, 0.45], [1.3, 0, 0.35], [1.6, 0, 0]],
    }),

    // ------------------------------------------------------------ in his hand
    carry_hang: stunt(2.8, {
      loop: true, left: [[0, hand("chest", [0.25, -0.2, 0.1], [0.25, -0.9, 0.35], [-0.9, -0.1, 0], [0.7, 0, -1])], [1.4, hand("chest", [0.27, -0.17, 0.12], [0.3, -0.85, 0.4], [-0.9, -0.1, 0], [0.7, 0, -1])]], right: [[0, hand("chest", [0.27, -0.17, 0.12], [0.3, -0.85, 0.4], [-0.9, -0.1, 0], [0.7, 0, -1])], [1.4, hand("chest", [0.25, -0.21, 0.09], [0.25, -0.9, 0.35], [-0.9, -0.1, 0], [0.7, 0, -1])]], fingers: same("soft"),
      legs: { left: [[0, 14, 26, 3, 38], [0.7, 4, 34, 3, 40], [1.4, -2, 22, 3, 40], [2.1, 8, 18, 3, 38]], right: [[0, -2, 22, 3, 40], [0.7, 8, 18, 3, 38], [1.4, 14, 26, 3, 38], [2.1, 4, 34, 3, 40]] },
      turns: { leftShoulder: [[0, 0, 0, 11]], rightShoulder: [[0, 0, 0, -11]], hips: [[0, 3, 3, 1], [1.4, 3, -3, -1]], torso: [[0, 2, 0, -1], [1.4, 2, 0, 1]], look: [[0, 8, 8, 0], [0.9, 2, 2, 5], [1.4, 9, -9, 0], [2.3, 2, -2, -5]] },
    }),
    carry_kick: stunt(0.72, {
      loop: true, left: [[0, hand("chest", [0.2, -0.02, 0.2], [0, 0.6, 0.8], [-0.7, -0.3, 0], [0.9, -0.9, -0.3])], [0.36, hand("chest", [0.26, 0.12, 0.14], [0.1, 0.95, 0.3], [-0.7, 0, 0.3], [0.9, -0.9, -0.3])]], right: [[0, hand("chest", [0.26, 0.12, 0.14], [0.1, 0.95, 0.3], [-0.7, 0, 0.3], [0.9, -0.9, -0.3])], [0.36, hand("chest", [0.2, -0.02, 0.2], [0, 0.6, 0.8], [-0.7, -0.3, 0], [0.9, -0.9, -0.3])]], fingers: same("fist"),
      legs: { left: [[0, 66, 74, 6, 20], [0.18, 34, 26, 6, 32], [0.36, -8, 30, 5, 40], [0.54, 26, 76, 6, 30]], right: [[0, -8, 30, 5, 40], [0.18, 26, 76, 6, 30], [0.36, 66, 74, 6, 20], [0.54, 34, 26, 6, 32]] },
      turns: { leftShoulder: [[0, 0, 0, 12]], rightShoulder: [[0, 0, 0, -12]], hips: [[0, 0, 9, 4], [0.36, 0, -9, -4]], torso: [[0, 6, -9, -3], [0.36, 6, 9, 3]], look: [[0, 6, 9, 5], [0.36, 6, -9, -5]] }, face: "angry", mouth: [[0, 0.5, 0.1], [0.36, 0.25, 0.2], [0.72, 0.5, 0.1]],
    }),
    /** She holds on to the hand that has her. */
    carry_cling: stunt(2, {
      loop: true, left: [[0, hand("head", [0.045, 0.21, 0.05], [-0.25, 1, 0.1], [-0.6, 0, 0.6], [1, 0.05, 0.3])]], right: [[0, hand("head", [0.04, 0.235, 0.045], [-0.25, 1, 0.1], [-0.6, 0, 0.6], [1, 0.05, 0.3])]], fingers: same("fist"),
      legs: { left: [[0, 58, 92, -2, 24], [1, 52, 86, -2, 26]], right: [[0, 44, 88, -3, 28], [1, 50, 94, -3, 26]] }, turns: { hips: [[0, 4, 5, 2], [1, 4, -5, -2]], torso: [[0, -2, 0, -2], [1, -2, 0, 2]], look: [[0, 4, 0, 3], [0.5, -12, 3, 0], [1, 3, 0, -3], [1.5, 8, -3, 0]] }, face: "surprised", mouth: [[0, 0, 0.3], [1, 0.1, 0.35], [2, 0, 0.3]],
    }),
    /** Used to it: hands behind her, legs swinging. */
    carry_calm: stunt(4, {
      loop: true, left: [[0, hand("hips", [0.05, 0.05, 0.16], [-0.6, -0.65, 0.2], [-0.3, 0.1, -1], [1, -0.1, -0.35])]], right: [[0, hand("hips", [0.04, 0.062, 0.175], [-0.6, -0.65, 0.2], [-0.3, 0.1, -1], [1, -0.1, -0.35])]], fingers: same("soft"),
      legs: { left: [[0, 26, 40, -1, 34], [0.5, 12, 16, -1, 38], [1, 26, 40, -1, 34], [1.5, 12, 16, -1, 38], [2, 26, 40, -1, 34], [2.5, 12, 16, -1, 38], [3, 26, 40, -1, 34], [3.5, 12, 16, -1, 38]], right: [[0, 12, 16, -1, 38], [0.5, 26, 40, -1, 34], [1, 12, 16, -1, 38], [1.5, 26, 40, -1, 34], [2, 12, 16, -1, 38], [2.5, 26, 40, -1, 34], [3, 12, 16, -1, 38], [3.5, 26, 40, -1, 34]] },
      turns: { hips: [[0, 2, 4, 2], [2, 2, -4, -2]], torso: [[0, 3, -2, -2], [2, 3, 2, 2]], look: [[0, 2, 12, 5], [1, -4, 4, 8], [2, 4, -12, -5], [3, -4, -4, -8]] }, face: "relaxed",
    }),

    // ------------------------------------------------------------ with ice
    /** A sweep of her hand, palm up: the ice answers. */
    ice_call: stunt(0.95, {
      right: [[0, 0], [0.1, 0], [0.36, hand("hips", [0.2, 0.02, 0.2], [0.1, -0.3, 1], [0, 1, 0.2], [0.8, -0.6, -0.8])], [0.74, hand("chest", [0.3, 0.2, 0.16], [0.35, 0.85, 0.4], [-0.1, 0.3, 1], [0.9, -0.8, -0.3])], [0.95, hand("chest", [0.3, 0.19, 0.15], [0.35, 0.85, 0.4], [-0.1, 0.3, 1], [0.9, -0.8, -0.3])]], left: [[0, 0], [0.5, heart], [0.95, heart]], fingers: shapes([0, "relaxed"], [0.4, "open", 0.3]), feet: standingFeet([0, 0], [0.95, 0]),
      hips: [[0, 0, 0, 0], [0.34, -1, -2.4, 0], [0.74, 0.5, 0.4, 0], [0.95, 0, -2, 0]], turns: { hips: [[0, 0, 0, 0], [0.36, 3, -9, 0], [0.75, 0, 5, 0], [0.95, 4, 2, 0]], torso: [[0, 0, 0, 0], [0.38, 9, -10, 0], [0.76, -7, 7, 0], [0.95, 0, 3, 0]], look: [[0, 0, 0, 0], [0.34, 8, -14, 0], [0.76, -24, 0, 0], [0.95, -22, 0, 0]] }, face: "serious",
    }),
    /** The ice takes her up: knees soft, arms out, and she likes it. */
    ice_rise: stunt(1.8, {
      fit: true, root: Array.from({ length: 19 }, (_, i) => [i / 10, 0, ease(ease(i / 18) * 0.35 + (i / 18) * 0.65)]), ...both([[0, wide(-0.02, 0.34, 0.12)], [0.4, wide(0.1, 0.38, 0.08)], [0.9, wide(0.02, 0.38, 0.1)], [1.4, wide(0.12, 0.38, 0.06)], [1.8, wide(0.0, 0.36, 0.06)]], 0.12), fingers: same("open"), feet: standingFeet([0, 0], [1.8, 0]),
      hips: [[0, 0, -2, 0], [0.22, 0, -8, -1], [0.7, 1.2, -4, 0], [1.2, -1.2, -4, 0], [1.6, 0, -2, 0], [1.8, 0, -6, -1]], turns: { hips: [[0, 4, 0, 0], [0.25, 10, 0, 0], [0.7, 3, 4, 3], [1.2, 3, -4, -3], [1.8, 10, 0, 0]], torso: [[0, 0, 0, 0], [0.25, 8, 0, 0], [0.75, 0, -4, -4], [1.25, 0, 4, 4], [1.8, 10, 0, 0]], look: [[0, -20, 0, 0], [0.3, 20, 10, 0], [0.75, 12, 8, 4], [1.15, -16, 0, 0], [1.8, -20, 0, 0]] }, face: "excited", mouth: [[0.2, 0, 0], [0.4, 0.4, 0.1], [1.2, 0.3, 0], [1.6, 0, 0]],
    }),
    /** From the left foot to the right one, a step higher. Seen in a mirror it is the next hop. */
    ice_hop: stunt(0.56, {
      fit: true, root: [[0, 0, 0], [0.07, 0.02, -0.03], [0.14, 0.08, 0.06], [0.24, 0.35, 0.52], [0.34, 0.64, 0.88], [0.44, 0.86, 1.04], [0.5, 0.95, 1.03], [0.56, 1, 1]], yaw: [[0, -20], [0.28, 6], [0.56, 20]],
      left: [[0, wide(-0.04, 0.34, -0.1)], [0.2, wide(0.2, 0.34, 0.1)], [0.56, wide(0.12, 0.36, 0.1)]], right: [[0, wide(0.12, 0.36, 0.1)], [0.2, wide(0.22, 0.34, 0.06)], [0.56, wide(-0.04, 0.34, -0.1)]], fingers: same("open"),
      legs: { left: [[0, 34, 62, 3, 6], [0.07, 40, 74, 3, 8], [0.16, 2, 8, 3, 44], [0.32, -24, 44, 3, 42], [0.56, -10, 66, 3, 34]], right: [[0, -10, 66, 3, 34], [0.14, 52, 84, 3, 20], [0.3, 74, 88, 3, 22], [0.46, 40, 44, 3, 20], [0.56, 34, 62, 3, 6]] },
      hips: [[0, -6, -9, 0], [0.07, -6, -13, 0], [0.16, -3, 0, 0], [0.4, 4, 0, 0], [0.56, 6, -9, 0]], turns: { hips: [[0, 14, 0, 0], [0.16, 2, 0, 0], [0.4, 0, 0, 0], [0.56, 14, 0, 0]], torso: [[0, 12, -8, 0], [0.18, -6, 0, 0], [0.56, 12, 8, 0]], look: [[0, -30, 10, 0], [0.3, -14, 0, 0], [0.56, -30, -10, 0]] }, face: "excited",
    }),
    /** Down a ramp of ice, sideways and low, and out of it on the flat. */
    ice_slide: stunt(1.5, {
      fit: true, root: Array.from({ length: 31 }, (_, i) => { const u = (i / 30) ** 1.6; return [i / 20, u, -(1 - (1 - u) ** 1.6)]; }), yaw: [[0, 20], [0.25, 62], [1.5, 60]],
      left: [[0, wide(0.05, 0.36, 0)], [0.4, wide(0.16, 0.38, 0.02)], [0.95, wide(0.02, 0.4, 0.04)], [1.5, wide(0.1, 0.38, 0.02)]], right: [[0, wide(0.05, 0.36, 0)], [0.4, wide(0.0, 0.38, -0.06)], [0.95, wide(0.18, 0.38, -0.02)], [1.5, wide(0.06, 0.38, -0.04)]], fingers: same("open"),
      feet: { left: [[0, 0.09, SOLE, 0.2, 0], [1.5, 0.09, SOLE, 0.2, 0]], right: [[0, 0.09, SOLE, -0.18, 0], [1.5, 0.09, SOLE, -0.18, 0]] }, hips: [[0, 0, -8, 0], [0.3, 0, -20, -4], [1.05, 0, -24, -4], [1.5, 0, -15, -2]],
      turns: { hips: [[0, 0, 0, 0], [0.3, 8, 0, 0], [1.5, 10, 0, 0]], torso: [[0, 0, -10, 0], [0.4, 14, -20, -3], [1, 18, -22, 3], [1.5, 10, -20, 0]], look: [[0, 6, -10, 0], [0.4, 0, -14, 0], [1.5, -8, -16, 0]] }, face: "excited", mouth: [[0.1, 0, 0], [0.35, 0.6, 0.1], [1.2, 0.5, 0.1], [1.5, 0.2, 0]],
    }),
    /** Skates turned across: a spray of ice, and she is standing. */
    ice_brake: stunt(1.3, {
      fit: true, root: Array.from({ length: 27 }, (_, i) => { const u = Math.min(1, i / 20); return [i / 20, 1 - (1 - u) ** 2, 0]; }), yaw: [[0, 60], [0.3, 12], [0.8, -8], [1.3, 0]],
      left: [[0, wide(0.1, 0.38, 0.02)], [0.35, wide(0.14, 0.38, 0.12)], [0.8, wide(0.02, 0.32, 0.12)], [1.25, 0], [1.3, 0]], right: [[0, wide(0.06, 0.38, -0.04)], [0.35, wide(-0.02, 0.38, 0.08)], [0.8, wide(0.0, 0.32, 0.12)], [1.25, 0], [1.3, 0]], fingers: shapes([0, "open"], [1.2, "relaxed", 0.4]),
      feet: { left: [[0, 0.09, SOLE, 0.2, 0], [0.35, 0.2, SOLE, 0.06, 0], [0.85, 0.16, SOLE, 0.0, 0], [1.02, 0.1, SOLE + 0.02, 0, 8], [1.16, ...floor("left", 0).slice(1)], [1.3, ...floor("left", 0).slice(1)]], right: [[0, 0.09, SOLE, -0.18, 0], [0.35, 0.16, SOLE, -0.02, 0], [0.9, 0.12, SOLE, 0.0, 0], [1.3, ...floor("right", 0).slice(1)]] },
      hips: [[0, 0, -15, -2], [0.32, -7, -13, 0], [0.75, -3, -5, 0], [1.05, 0, 0.4, 0], [1.3, 0, 0, 0]], turns: { hips: [[0, 10, 0, 0], [0.32, 4, 0, 10], [0.75, 0, 0, 3], [1.1, 0, 0, 0], [1.3, 0, 0, 0]], torso: [[0, 10, -20, 0], [0.35, 8, 0, 5], [0.8, -4, 4, 0], [1.3, 0, 0, 0]], look: [[0, -8, -16, 0], [0.35, 4, -6, 0], [0.85, -6, 0, 6], [1.3, 0, 0, 0]] }, face: "happy",
    }),
    /** Into the arms that wait for her, and set down on her feet. */
    land_caught: stunt(3, {
      lead: 0.25, yaw: [[0, 0], [0.25, 40], [0.5, 66], [1.45, 66], [2.05, 8], [2.4, 0], [3, 0]],
      left: [[0, wide(0.2)], [0.3, wide(0.2, 0.34, 0.14)], [0.7, heart], [1.4, heart], [2.0, wide(-0.1, 0.32, 0.1)], [2.6, 0], [3, 0]], right: [[0, wide(0.2)], [0.35, wide(0.16, 0.36, 0.1)], [0.8, { ...heart, at: [0.05, -0.05, 0.17] }], [1.4, heart], [2.0, wide(-0.08, 0.32, 0.1)], [2.6, 0], [3, 0]], fingers: shapes([0, "open"], [0.8, "soft"], [2.6, "relaxed", 0.4]),
      legs: { left: [[0, 30, 40, 5, 28], [0.25, 60, 50, 3, 22], [0.45, 96, 62, 1, 26], [0.6, 84, 72, 1, 26], [1.4, 88, 74, 1, 26], [1.75, 50, 60, 2, 20], [1.95, 12, 20, 3, 14]], right: [[0, 14, 40, 5, 30], [0.25, 54, 60, 3, 24], [0.47, 90, 74, 1, 28], [0.62, 78, 84, 1, 28], [1.4, 80, 86, 1, 28], [1.75, 40, 60, 2, 22], [1.95, 6, 16, 3, 14]] },
      feet: { left: [[0, 0], [1.8, 0], [2.02, ...floor("left", 0, 0, 8).slice(1)], [2.12, ...floor("left", 0).slice(1)], [3, ...floor("left", 0).slice(1)]], right: [[0, 0], [1.86, 0], [2.08, ...floor("right", 0, 0, 8).slice(1)], [2.18, ...floor("right", 0).slice(1)], [3, ...floor("right", 0).slice(1)]] },
      hips: [[0, 0, 2, 0], [0.25, 0, 8, 0], [0.5, 0, -8, 0], [0.7, 0, 0, 0], [0.9, 0, -2, 0], [1.4, 0, -2, 0], [1.75, 0, -2, 0], [2.1, 0, -4, 0], [2.4, 0, 0.4, 0], [3, 0, 0, 0]], turns: { hips: [[0, -6, 0, 0], [0.25, -30, 0, 0], [0.5, -56, 0, 0], [1.4, -52, 0, 0], [1.95, 4, 0, 0], [2.3, 0, 0, 0], [3, 0, 0, 0]], torso: [[0, 4, 0, 0], [0.5, 22, 0, 0], [0.72, 12, 0, 0], [1.4, 14, 0, 0], [2.05, 10, 0, 0], [2.5, 0, 0, 0], [3, 0, 0, 0]], look: [[0, 14, 0, 0], [0.4, 10, 0, 0], [0.8, 22, -26, 6], [1.3, 20, -30, 8], [2, 12, 0, 0], [2.4, -2, 16, 6], [2.75, -2, 14, 6], [3, 0, 0, 0]] },
      face: "surprised", mouth: [[0, 0.6, 0.2], [0.5, 0.3, 0.5], [0.9, 0, 0.2], [1.3, 0, 0]], eyes: [[0.3, 0, 0], [0.42, 1, 1], [0.6, 1, 1], [0.76, 0, 0]],
    }),

    // Skating: half a cycle on each blade, a push out and back with the other. The pet gives the speed (`gait.blood`), so
    // `root` only says about how far each part goes.
    ...(() => {
      const C = 66 / FPS, H = C / 2, GLIDE = 1.4, side = 58, low = SOLE + 0.02;
      // A foot through a whole cycle: first half it pushes, out and back, and comes home through the air; then it carries her.
      const stroke = [[0, 0.06, low, 0.02, 0], [0.16, 0.12, low, -0.04, 0], [0.32, 0.22, low, -0.17, 4], [0.46, 0.27, low + 0.01, -0.29, 14], [0.6, 0.2, low + 0.13, -0.33, 36], [0.77, 0.09, low + 0.11, -0.16, 22], [0.92, 0.055, low + 0.04, -0.01, 6],
        [1, 0.045, low, 0.02, 0], [1.2, 0.02, low, 0.05, 0], [1.55, 0.012, low, 0.06, 0], [1.85, 0.03, low, 0.045, 0]].map(([u, ...v]) => [u * H, ...v]);
      // The same, `by` seconds later.
      const later = (keys, by) => keys.map(([t, ...v]) => [(t + by) % C, ...v]).sort((a, b) => a[0] - b[0]);
      const closedAt = (keys) => (keys[0][0] > 1e-6 ? [[0, ...keys.at(-1).slice(1).map((v, i) => M.curve(keys.map((k) => [k[0], k[i + 1]]), C)(0))], ...keys, [C, ...keys.at(-1).slice(1).map((v, i) => M.curve(keys.map((k) => [k[0], k[i + 1]]), C)(0))]] : [...keys, [C, ...keys[0].slice(1)]]);
      const right = closedAt(stroke), left = closedAt(later(stroke, H));
      // Keys of one half, and the same leaning the other way for the other one.
      const twice = (keys, flip) => [...keys.map(([u, ...v]) => [u * H, ...v]), ...keys.map(([u, ...v]) => [u * H + H, ...v.map((x, i) => x * flip[i])])];
      // Over the blade that carries her, sinking into the push and rising as she glides on.
      const hips = twice([[0, 0, -10, 0], [0.22, 3.2, -14, 0], [0.45, 5.4, -12, 0], [0.75, 4.6, -7.5, 0]], [-1, 1, 1]);
      const turns = {
        hips: twice([[0, 16, 0, 0], [0.3, 19, -7, -4], [0.75, 14, -4, -5]], [1, -1, -1]),
        torso: twice([[0, 14, -16, 0], [0.3, 19, -8, 3], [0.75, 11, -9, 4]], [1, 1, -1]).map(([t, x, y, z]) => [t, x, t >= H && t < C ? -32 - y : y, z]),
        look: twice([[0, -20, -14, 0], [0.45, -23, -11, 0]], [1, 1, 1]),
      };
      // Arms out for balance, each going forward as the leg of its side pushes back, with a small catch at the end of the glide.
      const fore = hand("chest", [0.21, -0.08, 0.25], [0.35, -0.25, 0.9], [-0.3, -0.9, -0.2], [0.8, -0.6, -0.3]), mid = hand("chest", [0.31, -0.18, 0.06], [0.45, -0.82, 0.35], [-0.75, -0.45, 0], [0.6, -0.5, -0.8]), aft = hand("chest", [0.33, -0.12, -0.17], [0.55, -0.45, -0.6], [-0.35, -0.85, 0], [0.5, -0.4, -1]);
      const catches = (shape, up) => ({ ...shape, at: [shape.at[0] + 0.02, shape.at[1] + up, shape.at[2]] });
      const arm = [[0, mid], [0.42, fore], [0.72, catches(fore, 0.045)], [1, mid], [1.42, aft], [1.72, catches(aft, 0.035)]].map(([u, k]) => [u * H, k]);
      const other = [[0, mid], [0.42, aft], [0.72, catches(aft, 0.035)], [1, mid], [1.42, fore], [1.72, catches(fore, 0.045)]].map(([u, k]) => [u * H, k]);
      const at = (keys) => keys[0].slice(1), now = { hips: at(hips), turn: at(turns.hips), torso: at(turns.torso), look: at(turns.look) };
      const foot0 = { left: at(left), right: at(right) }, stand0 = { left: floor("left", 0).slice(1), right: floor("right", 0).slice(1) };
      const go = stunt(C, { loop: true, root: [[0, 0, 0], [C, GLIDE * C, 0]], yaw: [[0, side]], right: arm, left: other, fingers: same("soft"), feet: { left, right }, hips, turns, face: "happy" });
      // Off the right blade, thrown forward over the left.
      const S = 1.1, start = stunt(S, { root: [[0, 0, 0], [0.25, 0.01, 0], [0.5, 0.12, 0], [0.8, 0.45, 0], [S, 0.45 + 0.3 * GLIDE, 0]], yaw: [[0, 0], [0.1, 0], [0.45, side], [S, side]],
        left: [[0, 0], [0.45, aft], [0.75, catches(aft, 0.03)], [S, mid]], right: [[0, 0], [0.45, fore], [0.75, catches(fore, 0.04)], [S, mid]], fingers: shapes([0, "relaxed"], [0.4, "soft"]),
        feet: { left: [[0, ...stand0.left], [0.18, ...stand0.left], [0.32, 0.055, low + 0.04, 0.06, 0], [0.45, 0.04, low, 0.07, 0], [S, ...foot0.left]], right: [[0, ...stand0.right], [0.25, 0.09, low, -0.04, 4], [0.46, 0.22, low, -0.19, 12], [0.62, 0.25, low + 0.03, -0.3, 30], [0.85, 0.11, low + 0.11, -0.12, 16], [S, ...foot0.right]] },
        hips: [[0, 0, 0, 0], [0.22, -1, -9, -2], [0.45, 4, -13, 2], [0.75, 4, -9, 0], [S, ...now.hips]], turns: { hips: [[0, 0, 0, 0], [0.32, 22, -4, -3], [0.7, 22, -5, -4], [S, ...now.turn]], torso: [[0, 0, 0, 0], [0.35, 24, -10, 2], [0.7, 18, -12, 3], [S, ...now.torso]], look: [[0, 0, 0, 0], [0.4, -24, -10, 0], [S, ...now.look]] }, face: "excited" });
      // Blades turned across the way, knees deep and all of her back against it, until it is spent.
      const P = 1.4, brake = stunt(P, { root: [[0, 0, 0], [0.12, 0.12 * GLIDE, 0], [0.4, 0.42, 0], [0.65, 0.53, 0], [P, 0.55, 0]], yaw: [[0, side], [0.22, 6], [0.8, -6], [P, 0]],
        left: [[0, mid], [0.28, wide(0.02, 0.4, 0.12)], [0.75, wide(-0.08, 0.36, 0.14)], [1.15, 0], [P, 0]], right: [[0, mid], [0.28, wide(0.14, 0.36, -0.02)], [0.75, wide(0.02, 0.34, 0.06)], [1.15, 0], [P, 0]], fingers: shapes([0, "soft"], [0.2, "open"], [1.2, "relaxed", 0.4]),
        feet: { left: [[0, ...foot0.left], [0.22, 0.24, SOLE, 0.05, 0], [0.9, 0.21, SOLE, 0.03, 0], [1.1, 0.12, SOLE + 0.03, 0, 0], [1.25, ...stand0.left], [P, ...stand0.left]], right: [[0, ...foot0.right], [0.22, 0.08, SOLE, -0.02, 0], [0.9, 0.09, SOLE, -0.01, 0], [P, ...stand0.right]] },
        hips: [[0, ...now.hips], [0.28, -8, -16, -1], [0.75, -6, -12, -1], [1.1, -1, -2, 0], [1.25, 0, 0.5, 0], [P, 0, 0, 0]], turns: { hips: [[0, ...now.turn], [0.28, 10, 0, 21], [0.75, 8, 0, 17], [1.15, 0, 0, -1], [P, 0, 0, 0]], torso: [[0, ...now.torso], [0.3, 14, 4, -7], [0.8, 8, 2, -5], [1.2, -3, 0, 1], [P, 0, 0, 0]], look: [[0, ...now.look], [0.35, -4, 6, -8], [0.8, -6, 0, -5], [1.15, 0, 0, 4], [P, 0, 0, 0]] }, face: "happy" });
      // She checks her speed, spins on one blade with the arms drawn in, and pushes away the other way.
      const T = 1.35, turn = stunt(T, { root: [[0, 0, 0], [0.12, 0.12 * GLIDE, 0], [0.4, 0.4, 0], [0.68, 0.48, 0], [0.96, 0.38, 0], [1.23, 0.38 - 0.27 * GLIDE + 0.06, 0], [T, 0.44 - 0.39 * GLIDE, 0]], yaw: [[0, side], [0.2, side + 10], [0.95, -side - 330], [T, -side - 360]],
        left: [[0, mid], [0.2, wide(0.12, 0.38, 0.06)], [0.55, { ...heart, at: [0.05, 0.02, 0.165] }], [0.8, heart], [1.1, wide(-0.16, 0.32, 0.02)], [T, mid]], right: [[0, mid], [0.2, wide(0.12, 0.38, 0.06)], [0.55, heart], [0.8, heart], [1.1, wide(-0.16, 0.32, 0.02)], [T, mid]], fingers: shapes([0, "soft"], [0.2, "open"], [0.55, "soft"]),
        feet: { left: [[0, ...foot0.left], [0.3, 0.02, low, 0, 0], [1.05, 0.02, low, 0, 0], [T, ...foot0.right]], right: [[0, ...foot0.right], [0.35, 0.05, low + 0.16, 0.1, 34], [0.85, 0.05, low + 0.2, 0.08, 36], [1.1, 0.08, low + 0.06, 0.02, 10], [T, ...foot0.left]] },
        hips: [[0, ...now.hips], [0.35, 2, -3, 0], [0.8, 2, -1, 0], [1.1, 0, -10, 0], [T, ...now.hips]], turns: { hips: [[0, ...now.turn], [0.35, 0, 0, 0], [0.85, 0, 0, 0], [T, ...now.turn]], torso: [[0, ...now.torso], [0.35, -3, -14, 0], [0.85, -3, 8, 0], [T, ...now.torso]], look: [[0, ...now.look], [0.4, -4, -30, 0], [0.85, -4, 22, 0], [T, ...now.look]] }, face: "excited" });
      return { walk_skate: go, walk_skate_start: start, walk_skate_start_l: start, walk_skate_stop: brake, walk_skate_stop_l: brake, walk_skate_turn: turn };
    })(),

    // ------------------------------------------------------------ the soldiers of ice
    /** Bent over with his hands on his knees: the first step is his back. */
    s_step: stunt(1, { ...both([[0, hand("hips", [0.13, -0.2, 0.36], [0, -0.7, 0.7], [0, -0.7, -0.7], [1, 0.2, -0.3])]], 0), fingers: same("flat"), legs: pair([0, 86, 50, 9, -18]), hips: [[0, 0, -17, -12]], turns: { hips: [[0, 54, 0, 0]], torso: [[0, 24, 0, 0]], look: [[0, -30, 0, 0]] } }),
    /** In the air, curled up with his back to the sky. */
    s_leap: stunt(1, { ...both([[0, hand("chest", [0.2, 0.12, 0.3], [0, 1, 0.4], [0, -0.4, 1], [0.8, -1, 0.2])]], 0), fingers: same("fist"), legs: { left: [[0, 70, 92, 8, 30]], right: [[0, 20, 74, 8, 36]] }, turns: { hips: [[0, 66, 0, 0]], torso: [[0, 14, 0, 0]], look: [[0, -34, 0, 0]] } }),
    /** Falling away on his back, well pleased, a thumb for her. */
    s_thumb: stunt(1, { right: [[0, hand("chest", [0.1, 0.1, 0.42], [0.05, 0.15, 1], [-1, 0, 0], [0.8, -0.8, -0.1])]], left: [[0, wide(0.06, 0.4, 0.02)]], fingers: { left: [[0, "open"]], right: [[0, "thumb"]] }, legs: { left: [[0, 44, 56, 8, 28]], right: [[0, 14, 34, 8, 34]] }, turns: { hips: [[0, -24, 0, 0]], torso: [[0, 8, 0, 0]], look: [[0, 6, 0, 8]] } }),
    /** On his feet, thumb up. */
    s_proud: stunt(1, { right: [[0, hand("chest", [0.12, 0.0, 0.4], [0.05, 0.15, 1], [-1, 0, 0], [0.8, -0.8, -0.1])]], left: [[0, hand("hips", [0.13, 0.05, 0.02], [-0.3, -0.5, 0.6], [-1, 0, 0], [1, 0, -0.4])]], fingers: { left: [[0, "fist"]], right: [[0, "thumb"]] }, legs: { left: [[0, 4, 4, 9, 0]], right: [[0, -2, 2, 9, 0]] }, turns: { hips: [[0, 0, 0, 0]], torso: [[0, -6, 0, 0]], look: [[0, 2, 0, 6]] } }),
    /** Arms out for her. */
    s_catch: stunt(1, { ...both([[0, hand("chest", [0.13, -0.19, 0.34], [-0.1, 0.1, 1], [-0.1, 1, 0], [0.8, -1, -0.2])]], 0), fingers: same("open"), legs: { left: [[0, 26, 34, 12, 8]], right: [[0, -8, 24, 12, 26]] }, hips: [[0, 0, -9, 0]], turns: { hips: [[0, 8, 0, 0]], torso: [[0, 4, 0, 0]], look: [[0, -14, 0, 0]] } }),
  };
  return { ...all, ...falls({ take, standing, sitting, stunt, thrown, wide }) };
}
