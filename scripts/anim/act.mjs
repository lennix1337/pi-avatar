// Pose-to-pose acting on top of a living base: hands are placed by targets, feet stay planted, and
// every joint further from the hips arrives a little later than the one before it.
import { BONES, FPS, Quaternion, SPINE, V, clamp, clone, continuous, curve, deg, ease, grab, isFinger, noise, palmTurn, plant, rest, sample, still, world } from "./motion.mjs";

const SIDES = ["left", "right"], sign = (side) => (side === "left" ? 1 : -1);
/** Ankles and turn-out of the shared standing stance: weight on the left leg, right foot a little ahead. */
export const STANCE = { left: { x: 0.052, z: -0.03, turn: 4 }, right: { x: -0.062, z: 0.022, turn: -17 }, hips: V(0.018, -0.012, -0.004) };

// Flexion in degrees per joint, plus spread. Thumb: [fold, bend, bend, opposition].
const SHAPES = {
  relaxed: { Index: [14, 18, 10], Middle: [20, 24, 14], Ring: [25, 28, 16], Little: [28, 30, 18], Thumb: [14, 10, 8], spread: 2 },
  open: { Index: [2, 5, 3], Middle: [4, 6, 4], Ring: [6, 8, 5], Little: [7, 9, 6], Thumb: [-4, 0, 0], spread: 6 },
  flat: { Index: [3, 4, 2], Middle: [3, 4, 2], Ring: [4, 5, 3], Little: [6, 6, 4], Thumb: [12, 6, 4], spread: 0 },
  soft: { Index: [10, 12, 6], Middle: [16, 16, 9], Ring: [21, 20, 11], Little: [24, 22, 12], Thumb: [8, 6, 4], spread: 4 },
  fist: { Index: [68, 88, 55], Middle: [72, 90, 58], Ring: [74, 90, 58], Little: [76, 88, 56], Thumb: [34, 30, 34], spread: 0 },
  point: { Index: [2, 4, 2], Middle: [64, 88, 52], Ring: [70, 90, 55], Little: [72, 88, 54], Thumb: [32, 28, 30], spread: 0 },
  peace: { Index: [0, 3, 2], Middle: [0, 3, 2], Ring: [72, 90, 55], Little: [74, 88, 54], Thumb: [40, 34, 36], spread: 13 },
  chin: { Index: [22, 34, 20], Middle: [58, 70, 40], Ring: [64, 74, 44], Little: [66, 74, 44], Thumb: [4, 6, 4], spread: 0 },
  three: { Index: [0, 3, 2], Middle: [0, 3, 2], Ring: [0, 4, 3], Little: [70, 86, 52], Thumb: [40, 34, 36], spread: 9 },
  thumb: { Index: [70, 90, 55], Middle: [74, 92, 58], Ring: [76, 92, 58], Little: [78, 90, 56], Thumb: [-34, -8, -10, -20], spread: 0 },
  pinch: { Index: [38, 48, 24], Middle: [58, 66, 38], Ring: [64, 70, 40], Little: [66, 70, 40], Thumb: [22, 18, 16, 26], spread: 0 },
  paw: { Index: [34, 74, 46], Middle: [36, 76, 48], Ring: [38, 78, 48], Little: [40, 78, 48], Thumb: [22, 20, 18], spread: 2 },
  grip: { Index: [40, 52, 30], Middle: [44, 56, 32], Ring: [48, 58, 34], Little: [50, 58, 34], Thumb: [18, 16, 14, 18], spread: 0 },
  cup: { Index: [18, 26, 14], Middle: [20, 28, 15], Ring: [22, 29, 16], Little: [24, 30, 17], Thumb: [10, 10, 8, 10], spread: 0 },
  heart: { Index: [30, 50, 34], Middle: [33, 52, 36], Ring: [32, 62, 42], Little: [40, 64, 42], Thumb: [-92, 4, 4, 74], spread: 0 },
};
const SPREAD = { Index: 1, Middle: 0.2, Ring: -0.6, Little: -1.4, Thumb: 0 };
function curl(side, finger, joint, shape) {
  const s = sign(side), [a, b, c] = shape[finger], v = [a, b, c][joint];
  if (finger === "Thumb") return joint ? deg(0, s * v, -s * v * 0.25) : deg(shape[finger][3] ?? v * 0.35, s * v * 0.6, -s * Math.max(0, v) * 0.4);
  return deg(0, joint ? 0 : -s * SPREAD[finger] * shape.spread, -s * v);
}
const jointOf = (bone) => (/Metacarpal/.test(bone) || (/Proximal/.test(bone) && !/Thumb/.test(bone)) ? 0 : /Distal/.test(bone) ? 2 : 1);
const CURLS = Object.fromEntries(Object.entries(SHAPES).map(([name, shape]) => [name, Object.fromEntries(BONES.filter(isFinger).map((b) => [b, curl(b.startsWith("left") ? "left" : "right", b.match(/Thumb|Index|Middle|Ring|Little/)[0], jointOf(b), shape)]))]));

/** Sets the fingers of a clip from keyed shapes; joints roll in from the little finger. */
export function fingers(m, keys) {
  for (const side of SIDES) {
    const list = keys[side] ?? [[0, "relaxed"]], n1 = noise(side.length * 7, 0.45, m.loop ? m.n / FPS : undefined);
    for (const b of BONES.filter((x) => isFinger(x) && x.startsWith(side))) {
      const late = { Little: 0, Ring: 0.02, Middle: 0.04, Index: 0.06, Thumb: 0.05 }[b.match(/Thumb|Index|Middle|Ring|Little/)[0]] + jointOf(b) * 0.02;
      m.q[b] = Array.from({ length: m.n }, (_, i) => {
        const t = i / FPS - late; let q = CURLS[list[0][1]][b].clone();
        for (let k = 1; k < list.length; k += 1) { const [at, shape, over = 0.35] = list[k]; if (t > at - over) q.slerp(CURLS[shape][b], ease((t - at + over) / over)); }
        return q.multiply(deg(0, 0, -sign(side) * n1(i / FPS) * 2.5));
      });
    }
  }
  return continuous(m);
}

/** The ankle seen from what a foot rocks on, in metres: the back edge of the sole, and the joint of the toes. */
const HEEL = [0.116, 0.055];
export const BALL = [0.061, -0.105];
/** How far the ankle goes when the foot tips over one of them. */
const tip = (angle, [up, ahead]) => V(0, up, ahead).applyQuaternion(deg(angle, 0, 0)).sub(V(0, up, ahead));
/**
 * Keeps both feet where the stance puts them, whatever the hips do. `feet` may be a function of time.
 * up: heel off the floor; ball, toe: degrees she stands up on her toes or back on her heel, turning exactly on them;
 * air: the whole foot off the floor, its toes hanging unless `pitch` says how far they point down.
 */
export function stand(m, { feet = STANCE, lift } = {}) {
  const y = rest().world.leftFoot.y;
  for (let i = 0; i < m.n; i += 1) for (const side of SIDES) {
    const f = (typeof feet === "function" ? feet(i / FPS) : feet)[side], up = (lift?.(side, i / FPS) ?? 0) + (f.up ?? 0), air = f.air ?? 0, { ball = 0, toe = 0 } = f, bent = (Math.asin(clamp(up / 0.115)) * 180) / Math.PI + ball, tilt = bent + (f.pitch ?? Math.min(38, air * 420)); // heel up, toes on the floor; in the air the toes hang
    plant(m, i, side, V(f.x, y + up + air, f.z + up * 0.35).add(tip(ball, BALL).add(tip(-toe, HEEL)).applyQuaternion(deg(0, f.turn, 0))), deg(0, f.turn, 0).multiply(deg(tilt - toe, 0, 0)), f.pole && V(...f.pole));
    m.q[`${side}Toes`][i].copy(deg(f.pitch === undefined ? -tilt : -bent, 0, 0));
  }
  return continuous(m);
}

const track = (keys, loop) => { const width = keys[0].length - 1, lines = Array.from({ length: width }, (_, c) => curve(keys.map((k) => [k[0], k[c + 1]]), loop)); return (t) => lines.map((l) => l(t)); };
/** Keyed rotations as one smooth path, without stopping at every key. */
const spun = (keys, loop) => { keys.forEach(([, q], i) => { if (i && q.dot(keys[i - 1][1]) < 0) q.set(-q.x, -q.y, -q.z, -q.w); }); const line = track(keys.map(([t, q]) => [t, ...q.toArray()]), loop && keys[0][1].dot(keys.at(-1)[1]) >= 0 ? loop : undefined); return (t) => new Quaternion(...line(loop ? ((t % loop) + loop) % loop : t)).normalize(); };
const SPLIT = { torso: [["spine", 0.3, 0], ["chest", 0.35, 0.04], ["upperChest", 0.35, 0.08]], look: [["neck", 0.4, 0.02], ["head", 0.6, 0.06]] };

/** Hand target. x grows away from the midline; vectors are in the frame of the named bone. */
export const hand = (frame, at, points, palm, pole = [0.5, -1, -0.35]) => ({ frame, at, points, palm, pole });
const FRAME = { chest: "upperChest", head: "head", hips: "hips", orb: "orb", wall: "wall" };
/** The orb of light the panel draws: where its middle rests in front of her, and its radius, in metres. */
export const ORB = { at: V(0, 0.908, 0.22), r: 0.19 };

/**
 * Acts `seconds` of motion over `base`.
 * hips: [t, x, y, z] in cm; turns: { torso | look | bone: [t, x, y, z] } in degrees; left/right: [t, target | 0];
 * frames: t → more frames for the hands, such as the wall she climbs; fingers: { left, right }: [t, shape]; lift: heel height by side and time; orb: [t, x, y, z, …] in metres, away from its resting place.
 */
export function act(base, seconds, { hips, turns = {}, left, right, fingers: shapes = {}, lift, feet, loop = false, lean = 1, plant: planted = true, from = 0, orb, frames }) {
  const n = Math.round(seconds * FPS) + (loop ? 0 : 1), period = loop ? seconds : undefined, m = still(n); m.loop = loop;
  const move = hips && track(hips, period), light = orb && track(orb, period), spin = [];
  for (const [name, keys] of Object.entries(turns)) for (const [bone, share, late] of SPLIT[name] ?? [[name, 1, 0]]) spin.push([bone, share, late, track(keys, period)]);
  const arms = Object.entries({ left, right }).filter(([, k]) => k).map(([side, keys]) => {
    const solid = keys.map((k, i) => [k[0], k[1] || keys.slice(i).find((x) => x[1])?.[1] || keys.slice(0, i).reverse().find((x) => x[1])[1]]), flat = (f) => track(solid.map(([t, s]) => [t, ...f(s)]), period);
    return { side, s: sign(side), on: curve(keys.map(([t, s]) => [t, s ? 1 : 0]), period), frames: solid, at: flat((k) => k.at), turn: spun(solid.map(([t, s]) => [t, palmTurn(side, V(s.points[0] * sign(side), s.points[1], s.points[2]), V(s.palm[0] * sign(side), s.palm[1], s.palm[2]))]), period), pole: flat((k) => k.pole), roll: {} };
  });
  for (let i = 0; i < n; i += 1) {
    const t = i / FPS, b = sample(base, (from + t) * FPS);
    m.p[i].copy(b.p); for (const bone of BONES) m.q[bone][i].copy(b.q[bone]);
    if (move) { const [x, y, z] = move(t); m.p[i].add(V(x / 100, y / 100, z / 100)); }
    for (const [bone, share, late, line] of spin) m.q[bone][i].premultiply(deg(...line(t - late).map((v) => v * share)));
    for (const a of arms) {
      const up = clamp((a.at(t)[1] + 0.12 + (frames && a.frames[0][1].frame === "wall" ? frames(t).wall.p.y - 1.2 : 0)) / 0.45) * a.on(t) * (a.frames[0][1].frame === "hips" ? 0 : 1);
      m.q[`${a.side}Shoulder`][i].premultiply(deg(0, 0, a.s * up * 13)); m.q.spine[i].premultiply(deg(0, 0, a.s * up * 1.6 * lean)); m.p[i].x -= a.s * up * 0.006 * lean;
    }
    const pose = { ...m, n: 1, p: [m.p[i]], q: Object.fromEntries(BONES.map((x) => [x, [m.q[x][i]]])) };
    for (const a of arms) {
      const side = a.side, bones = ["UpperArm", "LowerArm", "Hand"].map((x) => side + x), before = bones.map((x) => pose.q[x][0].clone());
      const w = Object.assign(world(pose, 0), light && { orb: { p: V(...light(t)).add(ORB.at), q: new Quaternion() } }, frames?.(t)), blendAt = (time) => { // the target frame itself may change between keys
        const k = a.frames; let j = 0; while (j < k.length - 1 && k[j + 1][0] <= time) j += 1;
        const one = w[FRAME[k[j][1].frame]], two = w[FRAME[(k[j + 1] ?? k[loop ? 0 : j])[1].frame]], end = k[j + 1]?.[0] ?? (loop ? period + k[0][0] : k[j][0] + 1), f = one === two ? 0 : ease((time - k[j][0]) / (end - k[j][0]));
        return { p: one.p.clone().lerp(two.p, f), q: one.q.clone().slerp(two.q, f) };
      };
      const fr = blendAt(((t % (period ?? 1e9)) + 1e-6)), aim = ([x, y, z]) => V(x * a.s, y, z).applyQuaternion(fr.q), late = t - 0.05;
      grab(pose, 0, side, aim(a.at(t)).add(fr.p), aim(a.pole(t)), fr.q.clone().multiply(a.turn(late)), a.roll);
      bones.forEach((x, j) => { const goal = pose.q[x][0].clone(); pose.q[x][0].copy(before[j]).slerp(goal, a.on(t - j * 0.035)); });
    }
  }
  continuous(m); fingers(m, shapes);
  return planted ? stand(m, { lift, feet }) : m;
}

/** Slow drift of weight, chest and head that never repeats inside a clip; periodic when the clip loops. */
export function alive(m, k = 1, seed = 1) {
  const loop = m.loop ? m.n / FPS : undefined, l = (i, rate) => noise(seed * 31 + i, rate, loop), wx = l(1, 0.28), wz = l(2, 0.25), hy = l(3, 0.22), cx = l(4, 0.3), cy = l(5, 0.26), hx = l(6, 0.34), hz = l(7, 0.24), yy = l(8, 0.3);
  for (let i = 0; i < m.n; i += 1) {
    const t = i / FPS, x = wx(t) * k;
    m.p[i].add(V(x * 0.009, -Math.abs(x) * 0.002, wz(t) * 0.005 * k)); m.q.hips[i].premultiply(deg(0, hy(t) * 1.6 * k, x * 1.1));
    m.q.spine[i].premultiply(deg(cx(t - 0.1) * 0.8 * k, 0, -wx(t - 0.1) * 0.9 * k)); m.q.upperChest[i].premultiply(deg(0, cy(t) * 1.4 * k, -wx(t - 0.2) * 0.5 * k));
    m.q.head[i].premultiply(deg(hx(t) * 1.8 * k, yy(t) * 2.4 * k, hz(t) * 2 * k));
  }
  return continuous(m);
}
/** Breath: chest opens, shoulders follow. */
export function breathe(m, every = 3.6, k = 1) {
  const loop = m.n / FPS, period = m.loop ? loop / Math.max(1, Math.round(loop / every)) : every;
  for (let i = 0; i < m.n; i += 1) { const f = (t) => { const x = ((t / period) % 1 + 1) % 1; return x < 0.42 ? ease(x / 0.42) : 1 - ease((x - 0.42) / 0.58); }, t = i / FPS, b = f(t) - 0.4, s = f(t - 0.12) - 0.4; m.q.chest[i].premultiply(deg(-1.1 * b * k, 0, 0)); m.q.upperChest[i].premultiply(deg(-1.3 * b * k, 0, 0)); m.q.neck[i].premultiply(deg(1.4 * b * k, 0, 0)); m.q.leftShoulder[i].premultiply(deg(0, 0, 1.6 * s * k)); m.q.rightShoulder[i].premultiply(deg(0, 0, -1.6 * s * k)); }
  return continuous(m);
}
/** Moves a standing take onto the shared stance: hips keep their motion around the stance point. */
export function restage(m, { keep = 1, hips = STANCE.hips, turn } = {}) {
  const c = V(); for (const p of m.p) c.addScaledVector(p, 1 / m.n);
  m.p = m.p.map((p) => p.clone().sub(c).multiplyScalar(keep).add(rest().world.hips).add(hips));
  if (turn) for (const q of m.q.hips) q.premultiply(deg(...turn));
  return stand(m);
}
/** Brings the feet closer to the midline without changing the steps. */
export function narrow(m, k) {
  for (let i = 0; i < m.n; i += 1) { const w = world(m, i); for (const side of SIDES) plant(m, i, side, V(w[`${side}Foot`].p.x * k, w[`${side}Foot`].p.y, w[`${side}Foot`].p.z), w[`${side}Foot`].q); }
  return continuous(m);
}
export { SPINE, clone, Quaternion };
