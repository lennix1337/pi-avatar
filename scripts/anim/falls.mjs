// Up the side of a window and through the air, from the animators' takes: the body is theirs, and what holds on to
// something is held there. She is made facing +z and turned at the end; `root` is her way, as in stunts.mjs.
import * as M from "./motion.mjs";
import { STANCE, act, fingers, hand } from "./act.mjs";

const { PI, sin, cos, max, min } = Math, FPS = M.FPS, SIDES = ["left", "right"], ease = M.ease, sign = (s) => (s === "left" ? 1 : -1);
const mixed = (a, b, k) => a + (b - a) * k, wrap = (x) => ((x % 1) + 1) % 1;
/** The side of the window, ahead of her hips, and the height of its top when she reaches for it. */
const WALL = 0.17, TOP = 1.74, SEAT = 0.761;
/** Turned this far from us, her face still shows. */
const SIDE = 74;

export function falls({ take, standing, sitting, stunt, thrown, wide }) {
  const hip = M.rest().world.hips, SOLE = M.rest().world.leftFoot.y;
  const turned = (m, about) => { for (let i = 0; i < m.n; i += 1) { const q = M.deg(0, about(i / FPS), 0); m.p[i].sub(M.V(0, 0, hip.z)).applyQuaternion(q).add(M.V(0, 0, hip.z)); m.q.hips[i].premultiply(q); } return M.continuous(m); };
  const keyed = (...keys) => M.curve(keys);
  const blend = (m, other, w) => { for (let i = 0; i < m.n; i += 1) { const k = w(i / FPS); if (k <= 0) continue; const s = typeof other === "function" ? other(i) : M.sample(other, i); for (const b of M.BONES) m.q[b][i].slerp(s.q[b], k); m.p[i].lerp(s.p, k); } return M.continuous(m); };
  const turns = (m, all) => { for (const [b, keys] of Object.entries(all)) { const lines = [1, 2, 3].map((c) => M.curve(keys.map((k) => [k[0], k[c]]), m.loop ? m.n / FPS : undefined)); m.q[b].forEach((q, i) => q.premultiply(M.deg(...lines.map((l) => l(i / FPS))))); } return M.continuous(m); };
  const GRIP = (s) => M.palmTurn(s, M.V(-0.05 * sign(s), 1, 0.2), M.V(0, 0.05, 1)), PRESS = (s) => M.palmTurn(s, M.V(-0.2 * sign(s), 0.05, 1), M.V(0, -1, 0.05));
  const holdHand = (m, i, s, at, turn, roll, on = 1) => { const bones = ["UpperArm", "LowerArm", "Hand"].map((b) => s + b), was = bones.map((b) => m.q[b][i].clone()); M.grab(m, i, s, at, M.V(sign(s) * 0.75, -1, -0.45), turn, roll); if (on < 1) bones.forEach((b, j) => { const goal = m.q[b][i].clone(); m.q[b][i].copy(was[j]).slerp(goal, on); }); };
  const holdFoot = (m, i, s, at, turn, toes = 0, on = 1) => { const bones = ["UpperLeg", "LowerLeg", "Foot"].map((b) => s + b), was = bones.map((b) => m.q[b][i].clone()); M.plant(m, i, s, at, turn, M.V(sign(s) * 0.3, 0.15, 1)); if (on < 1) bones.forEach((b, j) => { const goal = m.q[b][i].clone(); m.q[b][i].copy(was[j]).slerp(goal, on); }); m.q[`${s}Toes`][i].slerp(M.deg(toes, 0, 0), on); };

  // ---------------------------------------------------------------- hand over hand
  // One round: each hand and each foot lets go once. Between touching and letting go it does not move on the window, and
  // what it holds is told from her own height, so the round closes wherever a hand is.
  const T = 38 / FPS, PULL = 0.84, heave = (u) => PULL * (u + (0.62 * sin(4 * PI * (u - 0.39))) / (4 * PI) + (0.62 * sin(4 * PI * 0.39)) / (4 * PI));
  const LIMBS = { leftHand: [0.05, 0.27], rightHand: [0.55, 0.77], leftFoot: [0.54, 0.76], rightFoot: [0.04, 0.26] };
  const limb = (name, u, top, bulge) => {
    const [off, on] = LIMBS[name], held = wrap(u - on), low = top - (heave(1 + off) - heave(on)), swing = on - off;
    if (held < 1 - swing) return [top - (heave(on + held) - heave(on)), 0];
    const k = (held - (1 - swing)) / swing; return [mixed(low, top, ease(k)), sin(PI * k) * bulge];
  };
  const climbing = take("climb-wall", { loop: true, speed: 62 / 38 });
  climbing.loop = true;
  { const rolls = { left: {}, right: {} };
    M.amplitude(climbing, ["hips", "spine", "chest", "upperChest"], 0.6);
    for (let i = 0; i < climbing.n; i += 1) {
      const u = i / climbing.n; climbing.p[i].z = hip.z - 0.1 + (climbing.p[i].z + 0.1) * 0.6; climbing.p[i].y = hip.y + (climbing.p[i].y - hip.y) * 0.6;
      for (const s of SIDES) {
        const [hy, hz] = limb(`${s}Hand`, u, 1.64, 0.085), [fy, fz] = limb(`${s}Foot`, u, 0.6, 0.1);
        holdHand(climbing, i, s, M.V(sign(s) * (0.115 + hz * 0.4), hy, WALL - 0.055 - hz), GRIP(s), rolls[s]);
        holdFoot(climbing, i, s, M.V(sign(s) * (0.085 + fz * 0.5), fy, WALL - 0.125 - fz), M.deg(-18 + fz * 260, sign(s) * 9, 0), 8);
      }
    } }
  turns(climbing, { hips: [[0, 5, 0, 0]], spine: [[0, 5, 0, 0]], chest: [[0, 4, 0, 0]], neck: [[0, -6, -10, 0], [T / 2, -6, -14, 0]], head: [[0, -9, -16, 3], [T / 4, -12, -9, 0], [T / 2, -9, -18, -3], [T * 0.75, -12, -9, 0]] });
  fingers(climbing, { left: [[0, "grip"]], right: [[0, "grip"]] });
  const up = Array.from({ length: climbing.n + 1 }, (_, i) => [i / FPS, 0, heave(i / climbing.n) / hip.y]);
  turned(climbing, () => SIDE);
  const first = () => M.sample(climbing, 0);

  // ---------------------------------------------------------------- over the corner and seated
  const O = 2.5, over = (() => {
    const lead = 0.12, from = 8, src = take("ledge-climb-up", {}), n = Math.round(O * FPS) + 1, m = M.still(n), LEDGE = 2.04, rolls = { left: {}, right: {} };
    // Of the take: which moment, how high over the edge and how far in.
    const at = keyed([0, from], [0.3, from + 3], [0.62, 21], [0.95, 32], [1.25, 43], [1.5, 51], [1.72, 54], [O, 54]), s = (t) => M.sample(src, at(t));
    const height = keyed([0, hip.y - TOP], [0.24, hip.y - TOP - 0.05], [0.4, hip.y - TOP + 0.04], [0.66, -0.4], [0.95, -0.1], [1.22, 0.15], [1.45, 0.27], [1.66, 0.25], [1.95, hip.y - SEAT + 0.012], [2.12, hip.y - SEAT - 0.008], [O, hip.y - SEAT]);
    const inward = keyed([0, 0], [0.5, -0.01], [0.95, 0.03], [1.25, 0.13], [1.5, 0.29], [1.75, 0.42], [2, 0.53], [O, 0.56]), root = [];
    for (let i = 0; i < n; i += 1) {
      const t = i / FPS, a = s(t); for (const b of M.BONES) m.q[b][i].copy(a.q[b]);
      const y = TOP + height(t), z = inward(t); root.push([t, z, y - hip.y]); m.p[i].copy(hip).add(M.V(0, 0, -0.03 * (1 - ease(t / 0.4))));
    }
    const start = climbing, w0 = (t) => 1 - ease(t / 0.42);
    // The first pose of the climb, before it was turned.
    const back = M.deg(0, -SIDE, 0), pose0 = first(); pose0.q.hips = pose0.q.hips.clone().premultiply(back); pose0.p = pose0.p.clone().sub(M.V(0, 0, hip.z)).applyQuaternion(back).add(M.V(0, 0, hip.z));
    blend(m, () => pose0, w0); void start; void lead;
    for (let i = 0; i < n; i += 1) {
      const t = i / FPS, lift = root[i][2], z = root[i][1];
      const path = { left: { reach: [0.1, 0.34], from: limb("leftHand", 0, 1.64, 0)[0] }, right: { reach: [0.4, 0.62], from: limb("rightHand", 0, 1.64, 0)[0] } };
      for (const side of SIDES) {
        const k = sign(side), p = path[side], g = ease((t - p.reach[0]) / (p.reach[1] - p.reach[0])), air = sin(PI * M.clamp((t - p.reach[0]) / (p.reach[1] - p.reach[0]))) * 0.09, flat = ease((t - 0.72) / 0.25), off = side === "left" ? 1.62 : 1.45;
        const y = mixed(p.from, TOP - 0.015, g) + flat * 0.045, zz = mixed(WALL - 0.055, WALL + 0.03, flat) - air + (side === "left" ? 0.05 : 0.02) * flat, on = 1 - ease((t - off) / 0.3);
        if (on > 0.001) holdHand(m, i, side, M.V(k * mixed(0.115, 0.15, flat), y - lift, zz - z), GRIP(side).clone().slerp(PRESS(side), flat), rolls[side], on);
        const f0 = limb(`${side}Foot`, 0, 0.6, 0)[0], stay = side === "left" ? 1 - ease((t - 0.55) / 0.3) : 1 - ease((t - 0.3) / 0.25);
        if (stay > 0.001) holdFoot(m, i, side, M.V(k * 0.085, f0 - lift, WALL - 0.125 - z), M.deg(-18, k * 9, 0), 8, stay);
        // On the edge she squats before she sits.
        const down = side === "right" ? ease((t - 1.08) / 0.2) * (1 - ease((t - 1.66) / 0.2)) : ease((t - 1.34) / 0.18) * (1 - ease((t - 1.6) / 0.2));
        if (down > 0.001) holdFoot(m, i, side, M.V(k * 0.085, TOP + SOLE - lift, WALL + (side === "right" ? 0.16 : 0.2) - z), M.deg(0, k * 14, 0), 0, down);
      }
    }
    turns(m, { neck: [[0, -6, -10, 0], [0.6, -8, -4, 0], [1.2, 4, -10, 0], [1.7, 0, -6, 0], [O, 0, 0, 0]], head: [[0, -9, -16, 3], [0.6, -10, -6, 0], [1.05, 2, -10, 0], [1.5, 2, -24, 0], [1.9, -4, 0, 5], [O, 0, 0, 0]] });
    fingers(m, { left: [[0, "grip"], [0.85, "flat", 0.2], [1.9, "soft"]], right: [[0, "grip"], [0.85, "flat", 0.2], [1.8, "soft"]] });
    turned(m, keyed([0, SIDE], [1.42, SIDE], [1.62, SIDE - 12], [2.0, 6], [2.16, -2], [O, 0]));
    const seat = M.sample(sitting, 0); blend(m, () => ({ q: seat.q, p: hip }), (t) => ease((t - 1.62) / 0.5));
    return { motion: m, loop: false, root: root.map(([t, a, u]) => [t, a / hip.y, u / hip.y]), mouth: [[0.3, 0, 0], [0.62, 0.1, 0.4], [1.0, 0, 0.2], [1.5, 0.2, 0], [1.9, 0, 0]] };
  })();

  // ---------------------------------------------------------------- to the wall, and up to the first hold
  const into = (made, w) => { blend(made.motion, () => first(), w); return made; };
  const side_ready = stunt(1.0, {
    yaw: [[0, 0], [0.16, 0], [0.5, SIDE], [1, SIDE]], left: [[0, 0], [0.4, 0], [0.86, thrown], [1, thrown]], right: [[0, 0], [0.34, 0], [0.82, thrown], [1, thrown]],
    feet: { left: [[0, STANCE.left.x, SOLE, STANCE.left.z, 0], [0.18, STANCE.left.x, SOLE, STANCE.left.z, 6], [0.32, 0.06, SOLE + 0.045, -0.02, 14], [0.46, 0.07, SOLE, -0.02, 0], [0.8, 0.07, SOLE, -0.02, 4], [1, 0.07, SOLE, -0.02, 18]], right: [[0, -STANCE.right.x, SOLE, STANCE.right.z, 0], [0.3, -STANCE.right.x, SOLE, STANCE.right.z, 10], [0.44, 0.07, SOLE + 0.05, 0.03, 16], [0.58, 0.075, SOLE, 0.05, 0], [0.8, 0.075, SOLE, 0.05, 4], [1, 0.075, SOLE, 0.05, 16]] },
    hips: [[0, 0, 0, 0], [0.2, 0.6, -1.2, 0], [0.5, 0, -1, 0], [0.62, 0, 0.4, 0], [0.88, 0, -21, -6], [1, 0, -20, -4]],
    turns: { hips: [[0, 0, 0, 0], [0.6, -2, 0, 0], [0.88, 24, 0, 0], [1, 20, 0, 0]], torso: [[0, 0, 0, 0], [0.24, -4, 14, 0], [0.6, -8, 0, 0], [0.88, 22, 0, 0], [1, 18, 0, 0]], look: [[0, 0, 0, 0], [0.18, -10, 26, 3], [0.56, -26, -6, 0], [0.88, -40, -8, 0], [1, -40, -8, 0]] },
  });
  const side_leap = into(stunt(0.52, {
    fit: true, root: [[0, 0, 0], [0.1, 0.12, 0.4], [0.24, 0.45, 0.82], [0.36, 0.78, 0.99], [0.44, 0.95, 1.02], [0.52, 1, 1]], yaw: [[0, SIDE]], fingers: { left: [[0, "fist"], [0.2, "open", 0.15], [0.46, "grip", 0.15]], right: [[0, "fist"], [0.2, "open", 0.15], [0.42, "grip", 0.15]] },
    left: [[0, thrown], [0.12, hand("chest", [0.18, 0.02, 0.24], [0, 0.7, 0.7], [0, -0.3, 1], [0.8, -1, -0.2])], [0.3, hand("head", [0.14, 0.2, 0.12], [0, 1, 0.3], [0, 0, 1], [1, 0, -0.2])], [0.52, hand("head", [0.14, 0.12, 0.16], [0, 1, 0.2], [0, 0, 1], [1, 0, -0.2])]],
    right: [[0, thrown], [0.1, hand("chest", [0.18, 0.06, 0.24], [0, 0.8, 0.6], [0, -0.3, 1], [0.8, -1, -0.2])], [0.26, hand("head", [0.13, 0.28, 0.1], [0, 1, 0.2], [0, 0, 1], [1, 0, -0.2])], [0.52, hand("head", [0.13, 0.26, 0.14], [0, 1, 0.2], [0, 0, 1], [1, 0, -0.2])]],
    legs: { left: [[0, 60, 95, 6, 10], [0.1, -6, 10, 4, 42], [0.28, -22, 34, 4, 42], [0.42, 30, 60, 5, 20], [0.52, 70, 90, 6, 0]], right: [[0, 60, 95, 6, 10], [0.12, 0, 8, 4, 44], [0.3, 10, 40, 4, 40], [0.52, 20, 40, 6, 10]] },
    hips: [[0, 0, -20, -4], [0.12, 0, 0, 0], [0.52, 0, 0, 0]], turns: { hips: [[0, 20, 0, 0], [0.12, -4, 0, 0], [0.34, -8, 0, 0], [0.52, 0, 0, 0]], torso: [[0, 18, 0, 0], [0.14, -12, 0, 0], [0.52, 0, 0, 0]], look: [[0, -40, -8, 0], [0.2, -26, -10, 0], [0.52, -18, -16, 0]] }, mouth: [[0, 0, 0], [0.12, 0.45, 0.1], [0.5, 0.1, 0]],
  }), (t) => ease((t - 0.28) / 0.22));

  // A foot and a hand lose it: she hangs by the other, kicks, and gets hold again.
  const side_slip = (() => {
    const S = 1.75, m = M.still(Math.round(S * FPS) + 1), rolls = { left: {}, right: {} }, holdY = limb("rightHand", 0, 1.64, 0)[0], drop = keyed([0, 0], [0.1, 0], [0.26, -0.21], [0.38, -0.17], [0.52, -0.195], [1.02, -0.18], [1.4, -0.02], [1.55, 0.008], [S, 0]);
    const swing = keyed([0, SIDE], [0.12, SIDE], [0.42, 38], [0.7, 52], [0.98, 44], [1.3, SIDE], [S, SIDE]), made = stunt(S, { legs: { left: [[0, 40, 60, 6, 10], [0.24, -10, 24, 6, 36], [0.44, 40, 64, 8, 30], [0.62, -12, 26, 6, 38], [0.8, 38, 60, 8, 30], [1.0, 2, 30, 6, 30], [S, 40, 60, 6, 10]], right: [[0, 20, 40, 6, 10], [0.24, -2, 34, 6, 36], [0.44, -14, 26, 6, 38], [0.62, 40, 66, 8, 30], [0.8, -10, 26, 6, 38], [1.0, 30, 56, 8, 26], [S, 20, 40, 6, 10]] },
      left: [[0, wide(-0.1, 0.24, 0.16)], [0.2, wide(0.02, 0.34, 0.08)], [0.42, wide(0.24, 0.32, 0.0)], [0.62, wide(0.0, 0.36, 0.02)], [0.82, wide(0.22, 0.32, 0.06)], [1.05, hand("head", [0.14, 0.05, 0.16], [0, 1, 0.3], [0, 0, 1], [1, 0, -0.2])], [S, hand("head", [0.14, 0.05, 0.16], [0, 1, 0.3], [0, 0, 1], [1, 0, -0.2])]], fingers: { left: [[0, "grip"], [0.2, "open", 0.12], [1.15, "grip", 0.2]], right: [[0, "grip"]] },
      turns: { hips: [[0, 0, 0, 0], [0.3, -6, 0, -10], [0.6, -4, 0, 6], [0.9, -5, 0, -8], [1.3, 0, 0, 0], [S, 0, 0, 0]], torso: [[0, 0, 0, 0], [0.35, -6, -4, -6], [0.9, -4, 6, -4], [1.3, 0, 0, 0], [S, 0, 0, 0]], look: [[0, -18, -16, 0], [0.26, -10, -10, 0], [0.5, 26, -26, 4], [0.86, 22, -30, 6], [1.12, -22, -12, 0], [S, -18, -16, 0]] } }).motion;
    for (let i = 0; i < m.n; i += 1) { for (const b of M.BONES) m.q[b][i].copy(made.q[b][i]); m.p[i].copy(hip).add(M.V(0, 0, -0.05)); }
    const back = M.deg(0, -SIDE, 0), p0 = first(); p0.q.hips = p0.q.hips.clone().premultiply(back); p0.p = p0.p.clone().sub(M.V(0, 0, hip.z)).applyQuaternion(back).add(M.V(0, 0, hip.z));
    blend(m, () => p0, (t) => max(1 - ease((t - 0.06) / 0.2), ease((t - 1.12) / 0.3)));
    turned(m, swing);
    // The hand that holds stays where it is whatever the rest of her does.
    for (let i = 0; i < m.n; i += 1) { const t = i / FPS, q = M.deg(0, SIDE, 0), at = M.V(-0.115, holdY - drop(t), WALL - 0.055).sub(M.V(0, 0, hip.z)).applyQuaternion(q).add(M.V(0, 0, hip.z)); holdHand(m, i, "right", at, q.clone().multiply(GRIP("right")), rolls.right); }
    M.continuous(m);
    return { motion: m, loop: false, root: Array.from({ length: m.n }, (_, i) => [i / FPS, 0, drop(i / FPS) / hip.y]), face: "surprised", mouth: [[0.08, 0, 0], [0.22, 0.75, 0.3], [0.9, 0.35, 0.35], [1.2, 0, 0]] };
  })();

  // ---------------------------------------------------------------- through the air
  const loose = (name, seconds, yaw, options = {}) => { const m = take(name, { loop: true, speed: options.speed ?? 1, ...options.cut }); m.loop = true; void seconds; for (const p of m.p) { p.x *= 0.5; p.z = hip.z + (p.z - hip.z) * 0.5; p.y = hip.y + (p.y - hip.y) * 0.5; } if (options.turns) turns(m, options.turns(m.n / FPS)); if (options.wild) M.amplitude(m, ["leftUpperArm", "rightUpperArm", "leftLowerArm", "rightLowerArm", "leftUpperLeg", "rightUpperLeg", "leftLowerLeg", "rightLowerLeg"], options.wild); fingers(m, { left: [[0, "open"]], right: [[0, "open"]] }); return turned(m, () => yaw); };
  const air_flail = { motion: loose("freefall", 0, 34, { speed: 1.5, wild: 1.45, turns: (L) => ({ hips: [[0, -10, 0, 7], [L / 2, -4, 0, -7]], spine: [[0, 6, 0, -4], [L / 2, 2, 0, 4]], head: [[0, 14, -8, -5], [L / 2, 8, 6, 5]] }) }), loop: true, root: [[0, 0, 0]], face: "surprised", mouth: [[0, 0.9, 0.2], [0.5, 0.65, 0.3], [1.0, 0.9, 0.2]] };
  const air_drop = { motion: loose("jump-air", 0, 26, { speed: 1.9, wild: 1.5, turns: (L) => ({ hips: [[0, 4, 0, 3], [L / 2, 6, 0, -3]], head: [[0, 14, -8, 0], [L / 2, 17, -4, 0]] }) }), loop: true, root: [[0, 0, 0]] };

  /** Pushed off for fun: rolled up, once around with her side to him, and open again in time to see the floor. */
  const air_flip = (() => {
    const F = 1.3, tuck = take("ninjajump-idle", { loop: true }), open = take("jump-air", { loop: true, speed: 1.6 }), n = Math.round(F * FPS) + 1, m = M.still(n), w = keyed([0, 0.25], [0.16, 1], [0.5, 1], [0.78, 0], [F, 0]), about = keyed([0, -8], [0.12, 8], [0.62, 345], [0.8, 364], [F, 362]);
    for (let i = 0; i < n; i += 1) { const t = i / FPS, a = M.sample(tuck, i), b = M.sample(open, i), k = M.clamp(w(t)); for (const x of M.BONES) m.q[x][i].copy(b.q[x]).slerp(a.q[x], k); m.p[i].copy(hip); m.q.hips[i].premultiply(M.deg(about(t), 0, 0)); for (const s of SIDES) { m.q[`${s}UpperLeg`][i].premultiply(M.deg(-34 * k, 0, 0)); m.q[`${s}LowerLeg`][i].premultiply(M.deg(18 * k, 0, 0)); m.q[`${s}UpperArm`][i].slerp(M.deg(0, sign(s) * -70, sign(s) * -38), k * 0.8); } m.q.spine[i].premultiply(M.deg(16 * k, 0, 0)); m.q.head[i].premultiply(M.deg(14, 0, 0)); }
    fingers(m, { left: [[0, "open"], [0.15, "fist", 0.12], [0.7, "open", 0.2]], right: [[0, "open"], [0.15, "fist", 0.12], [0.7, "open", 0.2]] });
    return { motion: turned(m, keyed([0, 40], [0.18, 66], [0.62, 74], [0.95, 26], [F, 24])), loop: false, root: [[0, 0, 0]], face: "excited", mouth: [[0, 0.2, 0], [0.2, 0.6, 0.1], [0.8, 0.5, 0], [F, 0.3, 0]] };
  })();

  // ---------------------------------------------------------------- down
  /**
   * parts: [from, to, take, first frame, last frame]; the take's feet stay where they came down until each steps back to where she stands.
   * lead: how long before the floor it begins; hipsAt: her height over the floor is the take's own.
   */
  const landing = (seconds, lead, { pose, yaw, steps, stand = 0.4, more, hold = {}, ...rest }) => {
    const n = Math.round(seconds * FPS) + 1, m = M.still(n), feet = [];
    for (let i = 0; i < n; i += 1) { const a = pose(i / FPS); for (const b of M.BONES) m.q[b][i].copy(a.q[b]); m.p[i].copy(a.p); }
    M.continuous(m); if (more) turns(m, more);
    for (let i = 0; i < n; i += 1) { const w = M.world(m, i); feet.push(Object.fromEntries(SIDES.map((s) => [s, { p: w[`${s}Foot`].p.clone(), q: w[`${s}Foot`].q.clone(), toe: m.q[`${s}Toes`][i].clone() }]))); }
    const at = Math.round((lead + 0.1) * FPS), end = seconds - 0.05;
    blend(m, (i) => M.sample(standing, i), (t) => ease((t - (end - stand)) / stand));
    const about = keyed(...yaw), q0 = (t) => M.deg(0, about(t), 0);
    turned(m, about);
    const spin = (v, q) => v.clone().sub(M.V(0, 0, hip.z)).applyQuaternion(q).add(M.V(0, 0, hip.z));
    for (let i = 0; i < n; i += 1) for (const s of SIDES) {
      if (hold[s] === false) continue;
      const t = i / FPS, on = ease((t - lead + 0.05) / 0.08); if (on <= 0) continue;
      const f = feet[max(at, min(i, at))][s], q = q0(at / FPS), [go, done] = steps[s], k = ease((t - go) / (done - go)), arc = sin(PI * M.clamp((t - go) / (done - go))) * 0.045, home = STANCE[s];
      const here = spin(f.p, q); here.y = SOLE; const p = here.lerp(M.V(home.x, SOLE, home.z), k); p.y += arc;
      const flat = q.clone().multiply(M.deg(0, sign(s) * 8, 0)).slerp(M.deg(0, home.turn, 0), k).multiply(M.deg(arc * 420, 0, 0));
      const pole = M.V(sign(s) * 0.3, 0.1, 1).applyQuaternion(M.deg(0, about(t), 0)), bones = ["UpperLeg", "LowerLeg", "Foot"].map((b) => s + b), was = bones.map((b) => m.q[b][i].clone());
      M.plant(m, i, s, p, flat, pole); bones.forEach((b, j) => { const goal = m.q[b][i].clone(); m.q[b][i].copy(was[j]).slerp(goal, on); }); m.q[`${s}Toes`][i].slerp(M.deg(-arc * 380, 0, 0), on);
    }
    return { motion: M.continuous(m), loop: false, lead, root: [[0, 0, 0]], ...rest };
  };
  const JL = take("jump-land", {}), NL = take("ninjajump-land", {}), TP = take("land-three-point", {}), relaxed = { left: [[0, "open"], [0.7, "relaxed", 0.4]], right: [[0, "open"], [0.7, "relaxed", 0.4]] };
  const playing = (m, line) => (t) => M.sample(m, line(t));
  const reached = (made) => { fingers(made.motion, relaxed); return made; };
  const land_soft = reached(landing(1.35, 0.14, { pose: playing(NL, keyed([0, 0], [0.14, 2], [0.32, 7], [0.95, 26], [1.35, 38])), yaw: [[0, 24], [0.4, 22], [1.0, 0], [1.35, 0]], steps: { left: [0.72, 0.94], right: [0.92, 1.14] }, stand: 0.5, more: { hips: [[0, 0, 0, 0], [1.35, 0, 0, 0]], head: [[0, 12, -8, 0], [0.35, 10, 0, 0], [0.6, -8, 0, 2], [1.35, 0, 0, 0]] } }));
  const land_crouch = reached(landing(1.75, 0.12, { pose: playing(JL, keyed([0, 0], [0.12, 2], [0.36, 9], [0.62, 12], [1.2, 28], [1.75, 46])), yaw: [[0, 28], [0.62, 30], [1.3, 0], [1.75, 0]], steps: { left: [1.0, 1.24], right: [1.24, 1.46] }, stand: 0.55, more: { hips: [[0, 0, 0, 0], [0.36, 6, 0, 0], [0.7, 4, 0, 0], [1.2, 0, 0, 0], [1.75, 0, 0, 0]], head: [[0, 12, -8, 0], [0.36, 6, -4, 0], [0.6, -26, -10, 0], [0.86, -24, -10, 0], [1.2, -4, 0, 4], [1.75, 0, 0, 0]] } }));
  // One knee, one hand and a look up; then up as from any other crouch.
  const hero = keyed([0, 11], [0.16, 15], [0.34, 20], [0.55, 24], [1.3, 40]), rise = keyed([0, 11], [1.0, 11], [1.75, 30], [2.2, 46]);
  const land_hero = reached(landing(2.2, 0.16, { hold: {}, pose: (t) => { const a = M.sample(TP, hero(t)), b = M.sample(JL, rise(t)), k = ease((t - 0.95) / 0.45); for (const x of M.BONES) a.q[x] = a.q[x].clone().slerp(b.q[x], k); a.p = a.p.clone(); a.p.x -= TP.p[24].x * 0.7; a.p.z -= TP.p[24].z * 0.7; a.p.lerp(b.p, k); return a; }, yaw: [[0, 24], [0.5, -18], [1.1, -18], [1.75, 0], [2.2, 0]], steps: { left: [1.12, 1.4], right: [1.42, 1.66] }, stand: 0.55, more: { head: [[0, 10, -6, 0], [0.34, 12, 0, 0], [0.62, -34, -14, 0], [1.0, -36, -14, 0], [1.4, -6, 0, 0], [2.2, 0, 0, 0]] }, face: "excited" }));

  return {
    side_ready, side_leap, side_wall: { motion: climbing, loop: true, root: up }, side_slip, side_over: over,
    air_flail, air_drop, air_flip, land_soft, land_crouch, land_hero,
  };
}
