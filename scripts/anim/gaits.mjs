// How the desktop pet walks. Every gait is planned footstep by footstep: a foot that is down does not move on
// the floor, and the ground covered (`root`) comes out of the steps. Clips are drawn walking to the right of the
// screen, body in three-quarter view; the pet mirrors them to go left.
//
// Work happens in the frame of the way ahead: +z is where she goes, +x her left, and the camera is on her right.
import * as M from "./motion.mjs";
import { STANCE, fingers } from "./act.mjs";

const { PI, sin, cos, max, min, exp } = Math, RAD = PI / 180, FPS = M.FPS, SIDES = ["left", "right"];
const AHEAD = M.deg(0, 90, 0), CAMERA = -90;
const wave = (x) => sin(x * 2 * PI), cowave = (x) => cos(x * 2 * PI), mix = (a, b, k) => a + (b - a) * k, smooth = (x) => M.ease(x);
const gauss = (x, w) => exp(-((x / w) ** 2));

// ---------------------------------------------------------------------------------------------------- the gaits

/**
 * seconds, stride (metres of a whole cycle); duty: part of the cycle a foot is down; mid: part of that travel a foot lands ahead of
 * the hips, the rest is behind them; lane: how far each foot is from the line; strike, push: how much the toes are up when it lands
 * (less than nothing: she lands on the ball) and the heel when it leaves, for `roll` of a cycle; tip: always on her toes; lift: height of the swing, highest earlier the smaller `kick` is;
 * drop, bounce, sway: hips; list, twist: pelvis; counter: shoulders against it; face, chest, look: how much each turns to the camera;
 * arms: [forward swing, middle, away from the body, elbow, elbow swing, lag of the hands]; beat: how long after the legs the arms
 * turn, in cycles; trunk: lean the way she goes; head: pitch of her face, held whatever the body does.
 * For a run: curl: forward bend of the spine on top of the lean; ahead: hips in front of the line of her feet;
 * hold: part of the stop she stays leaning; skid: how far ahead she plants the foot she turns on.
 */
const WALK = { duty: 0.61, mid: 0.41, lane: 0.034, strike: 19, push: 50, tip: 0, lift: 0.04, kick: 0.85, roll: 0.27, drop: 0.032, bounce: 0.044, sway: 0.044, list: 9, twist: 11, counter: 9, face: -30, chest: -48, look: -58, trunk: 5, head: 1, nod: 2.4, tilt: 3, arms: [31, -3, 9.5, 15, 13, 0.11], beat: 0, shoulders: 0, hands: "relaxed", steps: 2, start: 1.15, stop: 1, foot: -11 };
export const GAITS = {
  stroll: { ...WALK, seconds: 1.2, stride: 0.94 },
  happy: { ...WALK, seconds: 1, stride: 1.08, duty: 0.59, strike: 21, push: 56, lift: 0.055, bounce: 0.05, sway: 0.046, list: 10, twist: 12, counter: 11, chest: -52, look: -62, trunk: 4, head: -4, nod: 2.2, tilt: 5, arms: [38, -1, 14, 20, 18, 0.12], hands: "soft" },
  skip: { ...WALK, seconds: 0.9, stride: 1.12, contacts: [{ at: 0, long: 0.17, s: 0 }, { at: 0.31, long: 0.26, s: 0.2, lift: 0.055 }], strike: 6, push: 52, lift: 0.14, kick: 0.7, drop: 0.018, height: [[0, -0.012], [0.07, -0.03], [0.17, 0.05], [0.24, 0.078], [0.31, 0.02], [0.38, -0.02]], sway: 0.016, list: 5, twist: 7, counter: 9, trunk: 4, head: -5, nod: 3, tilt: 6, arms: [38, 2, 24, 34, 18, 0.08], hands: "soft", emotion: "excited", start: 1.1 },
  tiptoe: { ...WALK, seconds: 1.5, stride: 0.56, duty: 0.66, mid: 0.42, strike: 0, push: 12, tip: 36, lift: 0.075, drop: 0.01, bounce: 0.01, sway: 0.032, list: 4.2, twist: 5, counter: 3, chest: -55, look: -64, trunk: 8, head: -3, nod: 1, tilt: 3, arms: [9, 12, 26, 52, 6, 0.1], shoulders: 7, hands: "soft", emotion: "embarrassed", start: 1.35, stop: 1.15 },
  // A light run: she lands on the ball, the heel kicks up behind, the knee drives forward and the other arm with it.
  run: { ...WALK, seconds: 0.66, stride: 1.42, duty: 0.3, mid: 0, strike: -14, push: 57, lift: 0.29, kick: 0.55, roll: 0.15, drop: 0, height: [[0, -0.008], [0.18, -0.034], [0.32, 0], [0.43, 0.042]], sway: 0.01, list: 4, twist: 9, counter: 11, face: -16, chest: -28, look: -42, trunk: 23, curl: 10, ahead: 0.05, hold: 0.55, skid: 0.3, head: 3, nod: 1.6, tilt: 2, arms: [42, -6, 17, 86, 14, 0.04], beat: -0.12, hands: "fist", emotion: "excited", steps: 4, start: 1.4, stop: 1.1 },
  drag: { ...WALK, seconds: 1.7, stride: 0.54, duty: 0.7, mid: 0.42, lane: 0.045, strike: 3, push: 24, lift: 0.012, drop: 0.024, bounce: 0.008, sway: 0.032, list: 5, twist: 5, counter: 3, chest: -48, look: -56, trunk: 12, head: 11, nod: 3, tilt: 7, arms: [11, 9, 8, 8, 6, 0.16], shoulders: -4, emotion: "bored", start: 1.5, stop: 1.3 },
  firm: { ...WALK, seconds: 1, stride: 1.16, duty: 0.6, strike: 24, push: 52, bounce: 0.036, sway: 0.032, list: 6.5, twist: 8, counter: 9, face: -26, chest: -42, look: -50, trunk: 7, head: -2, nod: 0.8, tilt: 0.6, arms: [31, -3, 15, 34, 16, 0.05], hands: "fist", emotion: "serious" },
};

// ---------------------------------------------------------------------------------------------------- the feet

const HEEL = 0.045;
/** A foot down: rolls in over the heel, lies flat, rolls out over the ball. `s`, `x`: the ankle when flat. */
function down(c, t, side) {
  const rest = M.rest().world, high = rest[`${side}Foot`].y, ball = rest[`${side}Toes`].z - rest[`${side}Foot`].z, low = high - rest[`${side}Toes`].y;
  const roll = (angle, z, y) => { const a = angle * RAD, c1 = cos(a), s1 = sin(a); return [z * c1 + y * s1, y * c1 - z * s1]; }; // turning the heel up tips +y towards +z
  let angle = c.tip, along = 0, up = 0;
  const [az, ay] = roll(c.tip, -ball, low); along += ball + az; up += ay - low;
  const into = t - c.a, out = c.b - t;
  // On the heel, or on the ball when `strike` is less than nothing.
  if (c.strike && into < c.in) { angle = -c.strike * (1 - smooth(into / c.in)); const heel = angle < 0, [z, y] = roll(angle, heel ? HEEL : -ball, heel ? high : low); along = z + (heel ? -HEEL : ball); up = y - (heel ? high : low); }
  if (c.push && out < c.out) { angle = c.tip + c.push * (1 - max(0, out) / c.out) ** 1.7; const [z, y] = roll(angle, -ball, low); along = ball + z; up = y - low; }
  const yaw = c.yaw * RAD;
  return { x: c.x + along * sin(yaw), y: high + up, s: c.s + along * cos(yaw), angle, yaw: c.yaw, toes: -max(0, angle) };
}
const hermite = (a, b, va, vb, u) => { const u2 = u * u, u3 = u2 * u; return (2 * u3 - 3 * u2 + 1) * a + (u3 - 2 * u2 + u) * va + (3 * u2 - 2 * u3) * b + (u3 - u2) * vb; };
function footAt(plan, side, t) {
  const list = plan[side], on = list.find((c) => t >= c.a && t <= c.b);
  if (on) return { ...down(on, t, side), carries: true };
  const next = list.find((c) => c.a > t), from = list[list.indexOf(next) - 1], d = next.a - from.b, u = (t - from.b) / d, p0 = down(from, from.b, side), p1 = down(next, next.a, side), e = 1e-3;
  const b0 = down(from, from.b - e, side), a1 = down(next, next.a + e, side), speed = (k) => [((p0[k] - b0[k]) / e) * d, ((a1[k] - p1[k]) / e) * d];
  const go = (k) => hermite(p0[k], p1[k], ...speed(k), u), lift = next.lift * sin(PI * u ** next.kick) ** 2;
  const angle = M.curve([[0, p0.angle], [0.12, p0.angle * 1.05], [0.5, mix(p0.angle, p1.angle, 0.65)], [0.82, p1.angle - 3 * (next.strike ? 1 : 0)], [1, p1.angle]])(u);
  return { x: go("x"), y: go("y") + lift, s: go("s"), angle, yaw: mix(p0.yaw, p1.yaw, smooth(u)), toes: mix(p0.toes, p1.toes, smooth(u / 0.7)), carries: false };
}

// ---------------------------------------------------------------------------------------------------- the body

// How her weight rides a step: it drops as a foot takes it and rises as she passes over that leg.
const WEIGHT = M.curve([[0, -0.35], [0.09, -1], [0.29, 0.85], [0.38, 0.9]], 0.5);

/** Everything above the feet at phase `f`, `k` strong: local turns, and where the hips are around the line. `lean`: forward, in degrees. */
function body(g, f, k, yaw, lean) {
  const q = {}, [swing, middle, away, elbow, bend, lag] = g.arms, half = ((f % 0.5) + 0.5) % 0.5;
  const twist = -g.twist * cowave(f - 0.02) * k, list = g.list * wave(f + 0.02) * k, counter = g.counter * cowave(f - 0.05) * k;
  const pelvis = yaw.hips + twist, chest = yaw.chest + counter;
  // She leans the way she goes, however she is turned to the camera.
  q.hips = M.deg(lean, 0, 0).multiply(M.deg(0, pelvis, 0)).multiply(M.deg(0, 0, list));
  const nod = g.nod * cowave(2 * f - 0.35) * k, torso = [nod * 0.5 + (g.curl ?? 0) * k, chest - pelvis, -list * 1.35 + 0.8 * wave(f - 0.1) * k];
  M.SPINE.forEach((b, i) => { const s = [0.3, 0.35, 0.35][i]; q[b] = M.deg(torso[0] * s, torso[1] * s, torso[2] * s); });
  // Her head stays level and on its way while the body works under it.
  const under = M.SPINE.reduce((a, b) => a.multiply(q[b]), q.hips.clone());
  const look = under.invert().multiply(M.deg(0, yaw.head + counter * 0.12, 0).multiply(M.deg(g.head * k - nod * 0.4 + lean * 0.2, 0, g.tilt * wave(f - 0.12) * k)));
  q.neck = new M.Quaternion().slerp(look, 0.4); q.head = q.neck.clone().invert().multiply(look);
  for (const side of SIDES) {
    const s = side === "left" ? 1 : -1, p = (side === "left" ? f - 0.5 : f) - g.beat, fore = cowave(p - lag * 0.4), late = cowave(p - lag - 0.05), hand = wave(p - lag - 0.12);
    const raise = middle + swing * fore * (fore > 0 ? 1 : 0.8);
    q[`${side}Shoulder`] = M.deg(0, -s * 4 * fore, s * (g.shoulders + 1.5 * cowave(2 * f)));
    q[`${side}UpperArm`] = M.deg(-raise, 0, 0).multiply(M.deg(0, 0, -s * (90 - away))).multiply(M.deg(-14 - 6 * late, 0, 0));
    q[`${side}LowerArm`] = M.deg(0, -s * (elbow + bend * late), 0);
    q[`${side}Hand`] = M.deg(4 + 4 * hand, -s * (2 + 6 * hand), -s * (g.hands === "fist" ? 0 : 3 - 3 * hand));
  }
  const height = g.height ? M.curve(g.height, 0.5)(half) : g.bounce * WEIGHT(half);
  return { q, x: g.sway * wave(f + 0.03) * k, y: -g.drop * k + height * k, s: (0.006 * wave(2 * f) + (g.ahead ?? 0)) * k };
}

/** Puts it together: `plan` for the feet, `at(t)` → { root, f, k, yaw, idle, way, y } for the rest. */
function perform(seconds, loop, plan, at, g, still) {
  const n = Math.round(seconds * FPS) + (loop ? 0 : 1), m = M.still(n); m.loop = loop;
  const hip = M.rest().world.hips, feet = [], drop = [];
  for (let i = 0; i < n; i += 1) {
    const t = i / FPS, now = at(t), way = now.way ?? 1, b = body(g, now.f, now.k, now.yaw, g.trunk * now.k * way + (now.lean ?? 0)), base = still(t), w = now.idle ?? 0;
    for (const bone of M.BONES) if (b.q[bone]) m.q[bone][i].copy(b.q[bone]); else if (!M.LEGS.includes(bone)) m.q[bone][i].copy(base.q[bone]);
    if (w > 0) for (const bone of M.UPPER) if (!M.isFinger(bone)) m.q[bone][i].slerp(base.q[bone], w);
    if (w > 0) m.q.hips[i].slerp(M.deg(0, now.yaw.hips, 0).multiply(base.q.hips), w);
    m.p[i].set(mix(b.x * way, base.x, w), hip.y + mix(b.y, base.y, w) + (now.y ?? 0), now.root + mix(b.s * way, base.s, w));
    feet.push(Object.fromEntries(SIDES.map((s) => [s, footAt(plan, s, t)])));
  }
  // A leg never has to stretch: where a step asks for more, the hips come down in time.
  for (let i = 0; i < n; i += 1) {
    let need = 0; const w = M.world(m, i);
    for (const side of SIDES) { const f = feet[i][side], h = w[`${side}UpperLeg`].p, r = M.rest().local, reach = (r[`${side}LowerLeg`].length() + r[`${side}Foot`].length()) * (f.carries ? 0.996 : 0.998), flat = Math.hypot(h.x - f.x, h.z - f.s); need = max(need, h.y - f.y - Math.sqrt(max(0.01, reach * reach - flat * flat))); }
    drop.push(need);
  }
  const around = (i) => (loop ? drop[((i % n) + n) % n] : drop[M.clamp(i, 0, n - 1)]);
  const wide = Array.from({ length: n }, (_, i) => max(...[-2, -1, 0, 1, 2].map((d) => around(i + d)))), at5 = (i) => (loop ? wide[((i % n) + n) % n] : wide[M.clamp(i, 0, n - 1)]);
  for (let i = 0; i < n; i += 1) { let a = 0, b = 0; for (let d = -4; d <= 4; d += 1) { const w = exp(-(d * d) / 6); a += at5(i + d) * w; b += w; } m.p[i].y -= a / b; }
  for (let i = 0; i < n; i += 1) for (const side of SIDES) {
    const f = feet[i][side], facing = 2 * Math.atan2(m.q.hips[i].y, m.q.hips[i].w) / RAD, knee = mix(f.yaw, facing, 0.4) * RAD, out = side === "left" ? 0.05 : -0.05;
    M.plant(m, i, side, M.V(f.x, f.y, f.s), M.deg(0, f.yaw, 0).multiply(M.deg(f.angle, 0, 0)), M.V(sin(knee) + out * cos(knee), 0, cos(knee) - out * sin(knee)), 0.997);
    m.q[`${side}Toes`][i].copy(M.deg(f.toes, 0, 0));
  }
  M.continuous(m); fingers(m, { left: [[0, g.hands]], right: [[0, g.hands]] });
  // To the screen: she goes to its right, and the pet, not the clip, covers the ground.
  const root = [];
  for (let i = 0; i < n; i += 1) { const r = at(i / FPS).root; m.p[i].z -= r; m.p[i].applyQuaternion(AHEAD); m.q.hips[i].premultiply(AHEAD); root.push([i / FPS, r / hip.y, 0]); }
  return { motion: M.continuous(m), root };
}

// ---------------------------------------------------------------------------------------------------- the clips

function steps(g) {
  const duty = g.duty, lands = g.stride * duty * g.mid, make = (a, long, s, side, more = {}) => ({ a, b: a + long, s, x: side === "left" ? g.lane : -g.lane, yaw: side === "left" ? 5 + g.foot : -5 + g.foot, strike: g.strike, push: g.push, tip: g.tip, lift: g.lift, kick: g.kick, in: 0.1 * g.seconds, out: g.roll * g.seconds, ...more });
  return { lands, make };
}
/** The footfalls of the steady gait around t = 0, where the left foot lands with the hips at 0. */
function cycle(g, from, to, t0 = 0, root0 = 0) {
  const { lands, make } = steps(g), contacts = g.contacts ?? [{ at: 0, long: g.duty, s: 0 }], plan = { left: [], right: [] };
  SIDES.forEach((side, j) => { for (let k = from; k <= to; k += 1) for (const c of contacts) { const p = k + j * 0.5; plan[side].push(make(t0 + (p + c.at) * g.seconds, c.long * g.seconds, root0 + p * g.stride + lands + c.s * g.stride, side, { own: true, ...(c.lift && { lift: c.lift }) })); } });
  return plan;
}
/** How long a foot stays down after the other one lands, in cycles; less than nothing when she flies. */
const held = (g) => { const c = g.contacts?.at(-1); return (c ? c.at + c.long : g.duty) - 0.5; };
/** A foot leaves the floor soon enough to reach its next place; the gait's own steps already do. */
const leaveInTime = (plan, swing) => { for (const side of SIDES) plan[side].forEach((c, i, all) => { if (i && !(c.own && all[i - 1].own)) all[i - 1].b = min(all[i - 1].b, c.a - swing); }); };
const steady = (g) => ({ hips: g.face, chest: g.chest, head: g.look });
const facing = { hips: CAMERA, chest: CAMERA, head: CAMERA };
const between = (a, b, w) => ({ hips: mix(a.hips, b.hips, w(0)), chest: mix(a.chest, b.chest, w(0.05)), head: mix(a.head, b.head, w(-0.12)) });

/** The standing pose as seen from the way ahead; `flip` for a clip that is shown mirrored. */
function standing(loop, flip) {
  const src = flip ? M.mirror(loop) : loop, hip = M.rest().world.hips;
  const at = (t) => { const b = M.sample(src, t * FPS); return { q: b.q, s: b.p.x, x: -b.p.z, y: b.p.y - hip.y }; };
  const place = (side) => { const a = STANCE[flip ? (side === "left" ? "right" : "left") : side], m = flip ? -1 : 1; return { s: a.x * m, x: -a.z, yaw: a.turn * m + CAMERA }; };
  return { at, place };
}

function start(g, still) {
  const { lands, make } = steps(g), T = g.seconds, N = g.steps, end = g.start, rest = { strike: 0, push: g.push * 0.6, tip: 0 }, plan = { left: [], right: [] };
  const lead = end - T * 0.5 * (N - 1) * (N === 2 ? 1.02 : 1.05), times = Array.from({ length: N }, (_, i) => mix(lead, end, i / (N - 1))), last = N - 1;
  // Each step a little longer than the one before.
  const grow = (i) => (N === 2 ? [0.72, 1][i] : mix(0.5, 1, i / last)), first = still.place("left");
  let s = first.s + g.stride * (N === 2 ? 0.24 : 0.16); const land = [s];
  for (let i = 1; i < N; i += 1) land.push((s += g.stride * 0.5 * (N === 2 ? 0.94 : mix(0.5, 1, i / last))));
  const finish = land[last] - lands, hold = held(g);
  // The last two footfalls are the gait's own.
  const own = cycle(g, -1, 2, end - 0.5 * T, finish - 0.5 * g.stride);
  for (const side of SIDES) plan[side].push({ a: -9, b: side === "left" ? lead - 0.36 * min(1, T) * (N === 2 ? 1 : 0.8) : times[0] + max(0.03, hold * T * 0.8), x: still.place(side).x, s: still.place(side).s, yaw: still.place(side).yaw, in: 0.1, out: 0.22, kick: g.kick, ...rest });
  land.forEach((at, i) => {
    const side = i % 2 ? "right" : "left"; if (i >= last - 1) return;
    plan[side].push(make(times[i], times[i + 1] - times[i] + hold * T, at, side, { strike: g.strike * 0.5, push: g.push * 0.8 }));
  });
  plan.left.push(...own.left.filter((c) => c.a > times[last - 1] - 0.3 * T)); plan.right.push(...own.right.filter((c) => c.a > end - 0.3 * T));
  // The first of the two is reached earlier than the gait would.
  const shift = plan.left.find((c) => c.a > times[last - 1] - 0.3 * T); shift.a = min(shift.a, times[last - 1]); plan.left[0].b = min(plan.left[0].b, shift.a - 0.24);
  const at0 = (i) => land[i] - lands * grow(i), root = M.curve([[-1, 0], [0, 0], [plan.left[0].b, 0.012], ...times.slice(0, -1).map((t, i) => [t, i === last - 1 ? min(at0(i), finish - 0.42 * g.stride) : at0(i)]), [end - 0.08 * T, finish - 0.08 * g.stride], [end, finish], [end + T, finish + g.stride]]);
  const f = M.curve([[-1, -0.4], [0, -0.4], ...times.slice(0, -1).map((t, i) => [t, 0.5 * (i - last + 1)]), [end - 0.08 * T, 0.42], [end, 0.5], [end + T, 1.5]]);
  const goes = plan.left[0].b, into = 3 + g.trunk * 0.5;
  const at = (t) => ({ root: root(t), f: f(t), k: smooth((t - goes * 0.5) / (end - goes) / 0.8), idle: 1 - smooth((t - 0.02) / (times[0] * 0.95)), yaw: between(facing, steady(g), (late) => smooth((t - 0.06 - late) / (goes + 0.42 * (times[0] - goes) + 0.18))), y: -0.016 * gauss(t - goes, 0.16), lean: into * gauss(t - times[0], 0.45 * (end - times[0])) * smooth(t / times[0]) });
  return { ...perform(end, false, plan, at, g, still.at), from: 0.5 * T };
}

function stop(g, still) {
  const { lands, make } = steps(g), T = g.seconds, N = g.steps, end = g.stop + 0.45, plan = cycle(g, -2, 0), hold = held(g);
  const times = Array.from({ length: N }, (_, i) => mix(0.52 * T, g.stop, i / (N - 1))), goal = { left: still.place("left"), right: still.place("right") };
  plan.right = plan.right.filter((c) => c.a < 0);
  let s = lands; for (let i = 0; i < N - 2; i += 1) s += g.stride * 0.5 * mix(0.8, 0.45, i / N);
  // She loses her speed little by little, over ground enough for it, and never comes back from where she got to.
  const pace = g.stride / T, finish = max(s - 0.04, min(pace * g.stop / 2.6, lands + 0.34 * g.stride)), fade = max(1, (pace * g.stop) / finish - 1);
  const set = (side, a, b, more) => ({ a, b, s: finish + goal[side].s, x: goal[side].x, yaw: goal[side].yaw, strike: g.strike * 0.3, push: 0, tip: 0, lift: min(g.lift * 0.5, 0.035), kick: g.kick, in: 0.12, out: 0.2, ...more });
  let from = lands; const land = [];
  for (let i = 0; i < N; i += 1) {
    const side = i % 2 ? "left" : "right";
    if (i >= N - 2) { plan[side].push(set(side, times[i], 99, { yaw: goal[side].yaw })); land.push(finish + goal[side].s); continue; }
    from += g.stride * 0.5 * mix(0.8, 0.45, i / N); land.push(from);
    plan[side].push(make(times[i], times[i + 1] - times[i] + max(0.02, hold * T), from, side, { strike: g.strike * 0.6, push: g.push * 0.6 }));
  }
  leaveInTime(plan, 0.26 * min(1, T + 0.2));
  const root = (t) => (t <= 0 ? pace * t : finish * (1 - (1 - min(1, t / g.stop)) ** (fade + 1)));
  const f = M.curve([[-T, -1], [0, 0], [0.08 * T, 0.08], ...times.map((t, i) => [t, 0.5 * (i + 1)]), [end + 1, 0.5 * N + 0.12]]), turn = times[N - 2];
  // A run keeps its lean while she still covers ground, and she straightens as she comes to rest.
  const up = g.hold && ((t) => smooth((t - g.hold * g.stop) / (end - g.hold * g.stop - 0.05)));
  const calm = up ? (t) => 1 - up(t) : (t) => 1 - smooth((t - 0.12 * T) / (g.stop - 0.05));
  const rest = up || ((t) => smooth((t - 0.4 * T) / (end - 0.4 * T - 0.05)));
  const back = up ? () => 0 : (t) => -(3 + g.trunk * 0.5) * gauss(t - turn, 0.24) * smooth(t / times[0]);
  const at = (t) => ({ root: root(t), f: f(t), k: calm(t), idle: rest(t), yaw: between(steady(g), facing, (late) => smooth((t - turn * 0.8 - late) / (g.stop - turn * 0.8 + 0.2))), y: -0.014 * gauss(t - times[N - 1] - 0.06, 0.14), lean: back(t) });
  return perform(end, false, plan, at, g, (t) => still.at(t - end));
}

/** From one way to the other, stepping round with her face to the camera. It ends on the mirror of the gait's own first moment. */
function turn(g, still) {
  const { lands, make } = steps(g), T = g.seconds, pace = max(0.42, min(0.62, T * 0.5)), times = [0.5 * T, 0.5 * T + pace, 0.5 * T + 2 * pace], end = times[2], plan = cycle(g, -2, 0), hold = held(g);
  plan.right = plan.right.filter((c) => c.a < 0);
  const pivot = lands + (g.skid ?? 0.11), back = pivot - 0.16 - g.stride * 0.12, finish = back - 0.5 * g.stride + lands;
  // With a skid she never slides back before she turns.
  const brake = pivot - (g.skid ? 0.12 : 0.08);
  plan.right.push({ ...make(times[0], pace + max(0.05, hold * T), pivot, "right"), yaw: CAMERA - 4, x: 0.012, strike: g.strike * 0.4, push: g.push * 0.7 });
  // From there on, the steady gait seen in a mirror: the feet swap and the far lane stays the far lane.
  const ahead = cycle(g, -1, 1);
  for (const side of SIDES) plan[side].push(...ahead[side === "left" ? "right" : "left"].filter((c) => c.a > -0.55 * T).map((c, i) => ({ ...c, own: i > 0 || Boolean(g.contacts), a: end + c.a, b: end + c.b, s: finish - c.s, yaw: -180 - c.yaw })));
  const first = plan.left.find((c) => c.a > 0.1); first.a = min(first.a, times[1]);
  leaveInTime(plan, 0.27);
  const root = M.curve([[-T, -g.stride], [0, 0], [0.08 * T, 0.08 * g.stride], [times[0], brake], [times[0] + 0.35 * pace, brake + 0.035], [times[1], mix(first.s + lands * 0.4, first.s, 0.5)], [end - 0.08 * T, finish + 0.08 * g.stride], [end, finish], [end + T, finish - g.stride]]);
  const f = M.curve([[-T, -1], [0, 0], [0.08 * T, 0.08], [times[0], 0.5], [times[1], 1], [end - 0.08 * T, 1.42], [end, 1.5], [end + T, 2.5]]), away = { hips: -180 - g.face, chest: -180 - g.chest, head: -180 - g.look }, middle = times[0] + 0.15 * pace;
  const round = (t) => smooth((t - 0.12 * T) / (end - 0.2 * T));
  // A run's lean changes sides when her speed does, not when her face comes round.
  const side = g.skid ? (t) => smooth((t - 0.22) / 0.52) : round, check = g.skid ? 0 : 4;
  const at = (t) => ({ root: root(t), f: f(t), k: 1 - 0.55 * gauss(t - middle, 0.3), way: cos(PI * side(t)), yaw: between(steady(g), away, (late) => round(t - late)), y: -0.018 * gauss(t - middle, 0.2), lean: -check * gauss(t - times[0], 0.2) * smooth(t / times[0]) - 4 * gauss(t - times[1], 0.2) * smooth((end - t) / 0.2) });
  return perform(end, false, plan, at, g, still.at);
}

/** All of them, by name: `{ motion, root, … }`. `idle` is the shared standing loop. */
export function gaits(idle, only = Object.keys(GAITS)) {
  const out = {}, still = standing(idle, false), flipped = standing(idle, true);
  for (const name of only) {
    const g = GAITS[name], own = { ...(g.emotion && { face: g.emotion }) };
    out[`walk_${name}`] = { loop: true, ...own, ...perform(g.seconds, true, cycle(g, -2, 2), (t) => ({ root: (g.stride * t) / g.seconds, f: t / g.seconds, k: 1, yaw: steady(g) }), g, still.at), root: [[0, 0, 0], [g.seconds, g.stride / M.rest().world.hips.y, 0]] };
    out[`walk_${name}_start`] = { ...own, ...start(g, still) }; out[`walk_${name}_start_l`] = { ...own, ...start(g, flipped) };
    out[`walk_${name}_stop`] = stop(g, still); out[`walk_${name}_stop_l`] = stop(g, flipped);
    out[`walk_${name}_turn`] = { ...own, ...turn(g, still) };
  }
  return out;
}
