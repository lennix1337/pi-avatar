// Pose-to-pose acting on top of a living base: hands are placed by targets, feet stay planted, and
// every joint further from the hips arrives a little later than the one before it. `loosen` is the last pass of every clip.
import { BONES, FPS, Quaternion, SPINE, UPPER, V, clamp, clone, continuous, curve, deg, ease, grab, isFinger, noise, palmTurn, plant, remap, rest, sample, still, turned, vectorOf, world } from "./motion.mjs";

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
  // Round an arm: the fingers over it, the thumb along it. And flat under one, out of sight.
  wrap: { Index: [26, 46, 28], Middle: [30, 50, 30], Ring: [34, 52, 30], Little: [38, 52, 30], Thumb: [26, 14, 12, 8], spread: 2 },
  grip: { Index: [40, 52, 30], Middle: [44, 56, 32], Ring: [48, 58, 34], Little: [50, 58, 34], Thumb: [18, 16, 14, 18], spread: 0 },
  cup: { Index: [18, 26, 14], Middle: [20, 28, 15], Ring: [22, 29, 16], Little: [24, 30, 17], Thumb: [10, 10, 8, 10], spread: 0 },
  // A thumb on the handle of a cup, the first finger through its loop, the next under it and the rest curled after them.
  teacup: { Index: [38, 55, 29], Middle: [57, 54, 27], Ring: [70, 61, 31], Little: [78, 65, 31], Thumb: [11, 1, 35, 48], spread: 0 },
  // Palm up under a saucer, which rests on the thumb and on the tips.
  saucer: { Index: [7, 9, 9], Middle: [6, 10, 9], Ring: [7, 13, 12], Little: [9, 15, 12], Thumb: [8, 11, 17, -2], spread: 2 },
  // Round the handle of a glass, and a card between the thumb and the first finger.
  // Flat under a load, the finger tips turned up over its front edge.
  hook: { Index: [14, 52, 38], Middle: [16, 56, 40], Ring: [18, 56, 40], Little: [22, 52, 36], Thumb: [6, 8, 10, -4], spread: 3 },
  handle: { Index: [56, 70, 42], Middle: [62, 76, 46], Ring: [66, 78, 48], Little: [68, 78, 48], Thumb: [24, 22, 24, 24], spread: 0 },
  card: { Index: [24, 26, 14], Middle: [30, 34, 18], Ring: [40, 44, 26], Little: [46, 50, 30], Thumb: [20, 8, 8, 30], spread: 0 },
  heart: { Index: [39, 32, 38], Middle: [43, 36, 42], Ring: [49, 38, 42], Little: [55, 38, 40], Thumb: [-20, -20, -20, 90], spread: 0 },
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
        return q.multiply(deg(0, 0, m.firm ? 0 : -sign(side) * n1(i / FPS) * 2.5));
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

/**
 * Hand target. x grows away from the midline; vectors are in the frame of the named bone. `pole`: where the elbow goes. An elbow hangs: whatever it
 * is asked for, it falls towards her side and a little behind it, or her arms would stand out from her like handles.
 */
export const hand = (frame, at, points, palm, pole = [0.5, -1, -0.35]) => { const long = Math.hypot(...pole); return { frame, at, points, palm, pole: [(pole[0] / long) * 0.8, pole[1] / long - 0.4, pole[2] / long - 0.15] }; };
const FRAME = { chest: "upperChest", head: "head", hips: "hips", orb: "orb", wall: "wall" };
/** Where the shoulder is from the bones a hand can be placed by, at rest and on the side of that hand. */
const SHOULDER = Object.fromEntries(["chest", "head", "hips"].map((f) => [f, () => rest().world.leftUpperArm.clone().sub(rest().world[FRAME[f]])]));
/**
 * How much of an arm is in its target, from keys of [t, target | 0]: it leaves softly, and what is left when the key comes is a
 * long settle. A raise goes on past its key, so that a short one is not a jump, but never into the next change.
 */
function presence(keys, loop) {
  const moves = []; let last = keys[0];
  for (const k of loop ? [...keys.slice(1), [loop + keys[0][0], keys[0][1]]] : keys.slice(1)) { if (!k[1] !== !last[1]) moves.push([last[0], k[0], !!k[1]]); last = k; }
  moves.forEach((m, i) => { if (m[2]) m[1] = Math.min(m[0] + (m[1] - m[0]) * 1.6, m[1] + 0.3, moves[i + 1]?.[0] ?? 1e9); });
  return (time) => { const t = loop ? ((time - keys[0][0]) % loop + loop) % loop + keys[0][0] : time; let on = keys[0][1] ? 1 : 0; for (const [a, b, up] of moves) if (t > a) { const k = ease(1 - (1 - clamp((t - a) / (b - a))) ** 1.35); on = up ? k : 1 - k; } return on; };
}
/**
 * From where the base has an arm to where it is asked. The wrist goes on a line that bows before her, never round the shoulder,
 * and the elbow sets out first and stays by her side on the way: turned joint by joint, she would open like a scarecrow.
 */
function passage(s, w, side, goal, pole, turn, { k, first, last }, ahead) {
  const from = w[`${side}UpperArm`].p, chest = w.upperChest.q, back = chest.clone().invert(), own = (v) => v.clone().applyQuaternion(back), rel = (p) => own(p.clone().sub(from));
  const a = rel(w[`${side}Hand`].p), b = rel(goal), wrist = a.clone().lerp(b, k), way = a.clone().normalize();
  wrist.z += 0.2 * a.distanceTo(b) * Math.sin(Math.PI * k) * ahead;
  const bent = rel(w[`${side}LowerArm`].p); bent.addScaledVector(way, -bent.dot(way));
  if (bent.length() < 0.015) bent.set(s * 0.3, 0, -1);
  const elbow = bent.normalize().lerp(own(pole).normalize(), first), mid = Math.sin(Math.PI * first);
  if (s * elbow.x > 0) elbow.x *= 1 - 0.7 * mid;
  elbow.y -= 0.4 * mid; elbow.z -= 0.25 * mid;
  return { goal: wrist.applyQuaternion(chest).add(from), pole: elbow.applyQuaternion(chest), turn: w[`${side}Hand`].q.clone().slerp(turn, last) };
}
/** The orb of light the panel draws: where its middle rests in front of her, and its radius, in metres. */
export const ORB = { at: V(0, 0.908, 0.22), r: 0.19 };

/**
 * What her shoulder blade adds to an arm, in degrees up and back: nothing until the arm leaves her side, then it climbs with the arm itself
 * and not with the hand; it goes round to the front with an arm that reaches, and draws back with one that is over her shoulder.
 */
function girdle(side, w) {
  const way = w[`${side}LowerArm`].p.clone().sub(w[`${side}UpperArm`].p).normalize().applyQuaternion(w.upperChest.q.clone().invert()), raised = (Math.acos(clamp(-way.y, -1, 1)) * 180) / Math.PI, ahead = ease((way.z - 0.25) / 0.65);
  return { up: 25 * ease((raised - 25) / 115), back: 14 * ease((raised - 85) / 60) * (1 - ahead) - 9 * ahead };
}
/** What she takes up, the wider of the two bodies: [half her width, half her depth, how far before the bone its middle is, from, to], in metres (`--check-body` prints them). */
const SOLID = { hips: [0.114, 0.106, 0.02, -0.08, 0.13], spine: [0.068, 0.068, 0.018, 0, 0.103], chest: [0.085, 0.08, 0.014, 0, 0.098], upperChest: [0.07, 0.084, 0.032, 0, 0.118], head: [0.09, 0.1, 0, 0, 0.2] };
/** An arm that is asked for all of its length keeps some of the bend it had: a locked elbow is a doll's. */
function short(goal, pose, side, whole, w) {
  const from = w[`${side}UpperArm`].p, way = goal.clone().sub(from), far = way.length() / whole, free = 0.94, more = 0.045;
  if (far > free) goal.copy(from).addScaledVector(way, (free + more * (1 - Math.exp((free - far) / more))) / far);
}
/** A wrist bends freely up to 45 degrees and then less and less, never past 58: the rest of what was asked for goes to the arm. */
function eased(side, hand) {
  const palm = V(sign(side)).applyQuaternion(hand), bent = Math.acos(clamp(palm.x * sign(side), -1, 1)), free = 0.785, more = 0.23; if (bent <= free) return;
  hand.premultiply(new Quaternion().setFromAxisAngle(palm.cross(V(sign(side))).normalize(), bent - free - more * (1 - Math.exp((free - bent) / more))));
}
/** The way out of her for the forearm and the hand of one side, or nothing when they are clear: the same law as the live one, `Slice.holds` in `body.blood`. */
function inside(side, w) {
  const [elbow, wrist] = [w[`${side}LowerArm`].p, w[`${side}Hand`].p], knuckles = V(sign(side) * 0.056).applyQuaternion(w[`${side}Hand`].q).add(wrist); let worst = 0.002, way = null;
  for (let k = 0; k < 7; k += 1) for (const [bone, [wide, deep, ahead, low, high]] of Object.entries(SOLID)) {
    const p = k < 4 ? elbow.clone().lerp(wrist, 0.4 + 0.2 * k) : wrist.clone().lerp(knuckles, (k - 3) / 3), r = k < 4 ? 0.031 : 0.019, q = p.sub(w[bone].p).applyQuaternion(w[bone].q.clone().invert()), a = wide + r, b = deep + r, z = q.z - ahead;
    if (q.y < low || q.y > high || Math.hypot(q.x / a, z / b) >= 1) continue;
    const out = V(q.x / a, 0, z / b + clamp((z / b + 0.35) / 0.3) * 1.6).normalize(), u = (out.x / a) ** 2 + (out.z / b) ** 2, v = (q.x * out.x) / (a * a) + (z * out.z) / (b * b), far = (Math.sqrt(v * v - u * ((q.x / a) ** 2 + (z / b) ** 2 - 1)) - v) / u;
    if (far > worst) { worst = far; way = out.multiplyScalar(far + 0.002).applyQuaternion(w[bone].q); }
  }
  return way;
}
/** The same arm with its wrist moved by `push`: the elbow goes along and keeps to its side, and the hand looks where it looked, or goes along by `follow`. */
function nudge(m, i, side, push, w = world(m, i), follow = 0) {
  const [S, E, H] = ["UpperArm", "LowerArm", "Hand"].map((p) => w[`${side}${p}`]), a = E.p.distanceTo(S.p), b = H.p.distanceTo(E.p), way = H.p.clone().add(push).sub(S.p), far = clamp(way.length(), Math.abs(a - b) + 0.02, (a + b) * 0.995); way.normalize();
  const on = (a * a - b * b + far * far) / (2 * far), out = E.p.clone().sub(S.p).addScaledVector(push, 0.6); out.addScaledVector(way, -out.dot(way)).normalize();
  const elbow = S.p.clone().addScaledVector(way, on).addScaledVector(out, Math.sqrt(Math.max(0, a * a - on * on))), wrist = S.p.clone().addScaledVector(way, far), arc = (from, to) => new Quaternion().setFromUnitVectors(from.normalize(), to.normalize());
  const upper = arc(E.p.clone().sub(S.p), elbow.clone().sub(S.p)).multiply(S.q), carried = upper.clone().multiply(S.q.clone().invert()), lower = arc(H.p.clone().sub(E.p).applyQuaternion(carried), wrist.sub(elbow)).multiply(carried).multiply(E.q);
  m.q[`${side}UpperArm`][i].copy(w[`${side}Shoulder`].q).invert().multiply(upper); m.q[`${side}LowerArm`][i].copy(upper).invert().multiply(lower); const turned = new Quaternion().slerp(lower.clone().multiply(E.q.clone().invert()), follow);
  m.q[`${side}Hand`][i].copy(lower).invert().multiply(turned).multiply(H.q);
}
/** Whatever an arm does on its way, it goes round her: first how far out each frame has to be, then all of it as one movement. */
function around(m) {
  for (const side of SIDES) {
    if (m.held?.[side]) continue;
    const trial = clone(m), at = (l, i) => l[m.loop ? ((i % m.n) + m.n) % m.n : clamp(i, 0, m.n - 1)];
    const need = m.p.map((_, i) => { const sum = V(); for (let round = 0; round < 5; round += 1) { const way = inside(side, world(trial, i)); if (!way) break; sum.add(way); nudge(trial, i, side, way); } return sum; });
    if (!need.some((v) => v.length() > 0.001)) continue;
    const wide = need.map((_, i) => [-3, -2, -1, 0, 1, 2, 3].map((d) => at(need, i + d)).reduce((a, b) => (b.length() > a.length() ? b : a)));
    wide.forEach((_, i) => { const v = V(); let n = 0; for (let d = -4; d <= 4; d += 1) { const k = Math.exp(-(d * d) / 6); v.addScaledVector(at(wide, i + d), k); n += k; } if (v.length() > 0.0005) nudge(m, i, side, v.divideScalar(n)); });
  }
}
/** How much of a forearm may point at who looks at her while it only passes: more, and all of it is behind her hand. */
export const HIDDEN = 0.86, PASSES = 0.55;
/** Seconds in which a forearm points at him and does not stay there, by frame. */
export function passing(m, side, W = Array.from({ length: m.n }, (_, i) => world(m, i))) {
  const at = W.map((w) => w[`${side}Hand`].p.clone().sub(w[`${side}LowerArm`].p).normalize().z > HIDDEN), out = at.map(() => false);
  for (let i = 0; i < m.n; i += 1) if (at[i]) { let j = i; while (j < m.n && at[j]) j += 1; if (j - i < PASSES * FPS && !(m.loop && (i === 0 || j === m.n))) out.fill(true, i, j); i = j; }
  return out;
}
/** On its way a forearm that points at him tips up or down, and further in if it leans in already: pushed out to its side, the whole arm would open. */
export function seen(m) {
  for (const side of SIDES) {
    if (m.held?.[side] || m.exact === true) continue;
    const ends = (m.exact?.[side] ?? m.n) * FPS, hides = passing(m, side).map((yes, i) => yes && (i < ends || i >= m.n - ends)); if (!hides.some(Boolean)) continue;
    const trial = clone(m), at = (l, i) => l[m.loop ? ((i % m.n) + m.n) % m.n : clamp(i, 0, m.n - 1)];
    const need = hides.map((yes, i) => {
      const sum = V(); if (!yes) return sum;
      for (let round = 0; round < 14; round += 1) { const w = world(trial, i), way = w[`${side}Hand`].p.clone().sub(w[`${side}LowerArm`].p).normalize(); if (way.z < HIDDEN - 0.04) break; const mine = w[`${side}Hand`].p.x * sign(side) > 0.12 && way.x * sign(side) < 0, push = V(mine ? -0.008 * sign(side) : 0, way.y * 0.010, 0); sum.add(push); nudge(trial, i, side, push, w, 0.8); }
      return sum;
    });
    const wide = need.map((_, i) => [-3, -2, -1, 0, 1, 2, 3].map((d) => at(need, i + d)).reduce((a, b) => (b.length() > a.length() ? b : a)));
    wide.forEach((_, i) => { const v = V(); let n = 0; for (let d = -7; d <= 7; d += 1) { const k = Math.exp(-(d * d) / 16); v.addScaledVector(at(wide, i + d), k); n += k; } if (v.length() > 0.0005) nudge(m, i, side, v.divideScalar(n), world(m, i), 0.8); });
  }
  return continuous(m);
}
/** The sides whose hand hardly leaves where it hangs in `base` and whose fingers do nothing: a gesture has no business with that arm. */
export function unused(m, base) {
  const home = world(base, 0), from = (w, side, bone) => w[`${side}Hand`].p.clone().sub(w[bone].p);
  const still = (side) => ["Index", "Middle"].every((f) => m.q[`${side}${f}Proximal`].every((q) => q.angleTo(base.q[`${side}${f}Proximal`][0]) < 0.25));
  return SIDES.filter((side) => still(side) && Array.from({ length: m.n }, (_, i) => world(m, i)).every((w) => Math.min(...["hips", "upperChest"].map((b) => from(w, side, b).distanceTo(from(home, side, b)))) < 0.075));
}
/** Looks before she moves: a head that is keyed with the hands sets out this much sooner, and is back in time before the end. */
const sooner = (seconds) => (t) => t + 0.32 * ease(t / 0.18) * (1 - ease((t - 0.25) / (seconds * 0.6)));

/**
 * Acts `seconds` of motion over `base`.
 * hips: [t, x, y, z] in cm; turns: { torso | look | bone: [t, x, y, z] } in degrees; left/right: [t, target | 0];
 * lead: false when the keys of the look say already when it goes; firm: her fingers hold something and do not trail; exact: for arms that were placed by hand, true so that no forearm swings aside, or { side: seconds at each end where that one still may }; frames: t → more frames for the hands, such as the wall she climbs; fingers: { left, right }: [t, shape]; lift: heel height by side and time; orb: [t, x, y, z, …] in metres, away from its resting place.
 */
export function act(base, seconds, { hips, turns = {}, left, right, fingers: shapes = {}, lift, feet, loop = false, lean = 1, plant: planted = true, from = 0, orb, frames, firm, exact, lead = !loop && Boolean(left || right) }) {
  const n = Math.round(seconds * FPS) + (loop ? 0 : 1), period = loop ? seconds : undefined, m = still(n); m.loop = loop; m.firm = firm; m.exact = exact;
  const move = hips && track(hips, period), light = orb && track(orb, period), spin = [];
  for (const [name, keys] of Object.entries(turns)) for (const [bone, share, late] of SPLIT[name] ?? [[name, 1, 0]]) { const line = track(keys, period), when = sooner(seconds); spin.push([bone, share, late, lead && name === "look" ? (t) => line(when(t)) : line]); }
  const arms = Object.entries({ left, right }).filter(([, k]) => k).map(([side, keys]) => {
    const solid = keys.map((k, i) => [k[0], k[1] || keys.slice(i).find((x) => x[1])?.[1] || keys.slice(0, i).reverse().find((x) => x[1])[1]]), flat = (f) => track(solid.map(([t, s]) => [t, ...f(s)]), period);
    // On the way from one place to the next a hand keeps its distance from the shoulder: it swings, it does not cut across.
    const from = (k) => (k.frame in SHOULDER ? SHOULDER[k.frame]() : V(...k.at)).toArray(), at = flat((k) => k.at), root = flat(from), far = flat((k) => [V(...k.at).distanceTo(V(...from(k)))]);
    const swung = (t) => { const o = V(...root(t)), d = V(...at(t)).sub(o), r = far(t)[0]; return d.length() < 0.05 ? at(t) : o.addScaledVector(d.normalize(), r).toArray(); };
    if (solid.some(([, k]) => !(k.frame in SHOULDER))) (m.held ??= {})[side] = true;
    return { side, s: sign(side), on: presence(keys, period), frames: solid, at: swung, turn: spun(solid.map(([t, s]) => [t, palmTurn(side, V(s.points[0] * sign(side), s.points[1], s.points[2]), V(s.palm[0] * sign(side), s.palm[1], s.palm[2]))]), period), pole: flat((k) => k.pole), roll: {} };
  });
  const whole = rest().world.leftUpperArm.distanceTo(rest().world.leftLowerArm) + rest().world.leftLowerArm.distanceTo(rest().world.leftHand); let asked = 0;
  for (let i = 0; i < n; i += 1) {
    const t = i / FPS, b = sample(base, (from + t) * FPS);
    m.p[i].copy(b.p); for (const bone of BONES) m.q[bone][i].copy(b.q[bone]);
    if (move) { const [x, y, z] = move(t); m.p[i].add(V(x / 100, y / 100, z / 100)); }
    for (const [bone, share, late, line] of spin) m.q[bone][i].premultiply(deg(...line(t - late).map((v) => v * share)));
    for (const a of arms) {
      const up = clamp((a.at(t)[1] + 0.12 + (frames && a.frames[0][1].frame === "wall" ? frames(t).wall.p.y - 1.2 : 0)) / 0.45) * a.on(t) * (a.frames[0][1].frame === "hips" ? 0 : 1);
      // It dips before it goes up and goes a little too far before it stays: the bend of the way itself, seen from a moment ahead.
      // Her knees and back take part: the preparation and the settling show even when she is small.
      const snap = (2 * a.on(t + 0.04) - a.on(t - 0.06) - a.on(t + 0.14)) * lean;
      m.q[`${a.side}Shoulder`][i].premultiply(deg(0, 0, a.s * snap * 30)); m.q.spine[i].premultiply(deg(-snap * 14, 0, a.s * snap * 8)); m.q.spine[i].premultiply(deg(0, 0, a.s * up * 1.6 * lean)); m.p[i].x -= a.s * up * 0.006 * lean;
      m.p[i].y += Math.max(-0.035, Math.min(snap * 0.06, 0.008));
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
      const place = a.at(t), spot = aim(place).add(fr.p), pole = aim(a.pole(t)), turn = fr.q.clone().multiply(a.turn(late));
      if (a.on(t) > 0.99) asked = Math.max(asked, spot.distanceTo(w[`${side}UpperArm`].p) / whole);
      if (!m.held?.[side]) short(spot, pose, side, whole, w);
      // The wrist is on its way a moment after the elbow, and the hand turns last.
      const way = { k: a.on(t - 0.02), first: a.on(t + 0.05), last: a.on(t - 0.08) };
      if (!way.k && !way.first && !way.last) continue;
      const to = way.k === 1 && way.first === 1 && way.last === 1 ? { goal: spot, pole, turn } : passage(a.s, w, side, spot, pole, turn, way, clamp(place[2] / 0.15));
      const reaches = () => { grab(pose, 0, side, to.goal, to.pole, to.turn, a.roll); if (!m.held?.[side]) eased(side, pose.q[`${side}Hand`][0]); };
      reaches();
      const { up, back } = girdle(side, world(pose, 0));
      pose.q[`${side}Shoulder`][0].premultiply(deg(0, a.s * back * way.k, a.s * up * way.k)); reaches();
      if (!m.held?.[side]) for (let round = 0; round < 4; round += 1) { const out = inside(side, world(pose, 0)); if (!out) break; to.goal.add(out); reaches(); }
      // The solver and the base do not roll an arm alike: the first step goes from one to the other.
      const begun = ease(Math.max(way.k, way.first, way.last) / 0.15);
      if (begun < 1) bones.forEach((x, j) => { pose.q[x][0].copy(before[j].clone().slerp(pose.q[x][0], begun)); });
    }
  }
  m.asked = arms.length ? Math.max(base.asked ?? 0, asked) : base.asked; continuous(m); fingers(m, shapes);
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
/**
 * A gesture stays a moment where it is raised and slowest, for `seconds` more: time all but stops there, and nothing freezes. Gives back the
 * new motion and what a moment of the old one became, for the props and the face that go with it.
 */
export function linger(m, seconds) {
  const away = [], pace = []; let first; for (let i = 0; i < m.n; i += 1) { const w = world(m, i), h = SIDES.map((s) => w[`${s}Hand`].p.clone().sub(w.upperChest.p)); first ??= h; away.push(Math.max(...h.map((p, k) => p.distanceTo(first[k])))); pace.push({ h, q: w.head.q }); }
  const top = Math.max(...away), at = (i) => pace[clamp(i, 0, m.n - 1)], speed = pace.map((_, i) => at(i + 2).h.reduce((s, p, k) => s + p.distanceTo(at(i - 2).h[k]), 0) + at(i + 2).q.angleTo(at(i - 2).q) * 0.12);
  let best = -1; for (let i = 0; i < m.n; i += 1) if (away[i] > top * 0.7 && i > 0.25 * FPS && (best < 0 || speed[i] < speed[best])) best = i;
  const slow = 0.08, edge = 0.14, long = seconds / (1 - slow) + edge, map = [0]; // seconds of the new one, by frame, as frames of the old one
  for (let k = 0; map.at(-1) < m.n - 1; k += 1) { const t = (k - best) / FPS + edge / 2, inside = ease(t / edge) * (1 - ease((t - long) / edge)); map.push(Math.min(m.n - 1, map.at(-1) + 1 - (1 - slow) * inside)); }
  const out = remap(m, map.length, (i) => map[i], false); out.asked = m.asked; out.held = m.held; out.firm = m.firm; out.exact = m.exact;
  return { motion: out, when: (t) => { let k = map.findIndex((x) => x >= t * FPS - 1e-6); if (k < 0) k = map.length - 1 + (t * FPS - (m.n - 1)); return k / FPS; } };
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
/** Brings the feet closer to the midline without changing the steps; `drop` lowers the hips over them, so that no knee has to lock and then snap. */
export function narrow(m, k, drop = 0) {
  for (let i = 0; i < m.n; i += 1) { const w = world(m, i); m.p[i].y -= drop; for (const side of SIDES) plant(m, i, side, V(w[`${side}Foot`].p.x * k, w[`${side}Foot`].p.y, w[`${side}Foot`].p.z), w[`${side}Foot`].q); }
  return continuous(m);
}

/** What hangs from something that moves: it goes after `goal`, a little too far, and settles. `goal(i)` is a vector in radians by frame. */
function spring(m, goal, hertz, damping) {
  const w = 2 * Math.PI * hertz, x = V(), v = V(), out = [], sub = 4, dt = 1 / FPS / sub;
  for (let i = m.loop ? -2 * m.n : 0; i < m.n; i += 1) {
    const f = ((i % m.n) + m.n) % m.n, g = goal(f);
    for (let k = 0; k < sub; k += 1) { v.addScaledVector(V().subVectors(g, x).multiplyScalar(w * w).addScaledVector(v, -2 * damping * w), dt); x.addScaledVector(v, dt); }
    if (i >= 0) out.push(x.clone());
  }
  return out;
}
/** Peaks of angular acceleration over `limit` degrees/s² are spread over their neighbours; everything else stays as it was made. */
export function calm(m, bones, limit = 3000) {
  const at = (l, i) => l[m.loop ? (i + m.n) % m.n : clamp(i, 0, m.n - 1)], unit = (180 / Math.PI) * FPS * FPS;
  for (const b of bones) for (let round = 0; round < 12; round += 1) {
    const q = m.q[b], step = q.map((x, i) => vectorOf(x.clone().invert().multiply(at(q, i + 1)))), over = q.map((_, i) => clamp((at(step, i - 1).distanceTo(step[i]) * unit) / limit - 1));
    if (!m.loop) over[0] = over[m.n - 1] = 0;
    if (!over.some((x) => x > 0)) break;
    m.q[b] = q.map((x, i) => { const k = Math.max(over[i], 0.5 * at(over, i - 1), 0.5 * at(over, i + 1)); return (!m.loop && (i === 0 || i === m.n - 1)) || !k ? x : x.clone().slerp(at(q, i - 1).clone().slerp(at(q, i + 1), 0.5), 0.5 * k); });
  }
  return continuous(m);
}
/**
 * The last pass of every clip, from the way her hands really go: the wrist trails behind the arm, the fingers behind the wrist,
 * both swing past and settle; chest and head give way before a big gesture. All of it is nothing at rest and next to what a hand
 * may be touching, so what was placed stays placed. Hips, legs and the bend of the arms are left alone.
 */
export function loosen(m) {
  calm(m, UPPER.filter((b) => !isFinger(b)));
  const at = (l, i) => l[m.loop ? ((i % m.n) + m.n) % m.n : clamp(i, 0, m.n - 1)], w = Array.from({ length: m.n }, (_, i) => world(m, i)), speed = (get) => w.map((_, i) => at(w, i + 1) && get(at(w, i + 1)).sub(get(at(w, i - 1))).multiplyScalar(FPS / 2));
  const palm = (x, side) => V(sign(side) * 0.07).applyQuaternion(x[`${side}Hand`].q).add(x[`${side}Hand`].p), trunk = SIDES.map((side) => speed((x) => x[`${side}Hand`].p.clone().sub(x.upperChest.p).applyQuaternion(x.hips.q.clone().invert())));
  const soft = (list, r, ahead) => list.map((_, i) => { const s = V(); let n = 0; for (let d = -2 * r; d <= 2 * r; d += 1) { const k = Math.exp(-(d * d) / (r * r)); s.addScaledVector(at(list, i + d + ahead), k); n += k; } return s.divideScalar(n); });
  // Two hands that go up and down together weigh on her as one.
  const push = w.map((x, i) => { const s = V(); SIDES.forEach((side, j) => s.add(x[`${side}Hand`].p.clone().sub(x.upperChest.p).applyQuaternion(x.hips.q.clone().invert()).cross(trunk[j][i]))); return s.multiplyScalar(-0.09).clampLength(0, 0.08); });
  const chest = soft(push, 3, 3), head = soft(push, 4, -3);
  for (const side of SIDES) {
    if (m.held?.[side]) continue;
    const s = sign(side), other = side === "left" ? "right" : "left", fast = speed((x) => x[`${side}Hand`].p.clone());
    const near = w.map((x) => { const p = palm(x, side), down = clamp((x.neck.p.y - p.y) / (x.neck.p.y - x.hips.p.y)), body = x.neck.p.clone().lerp(x.hips.p, down); return Math.min(...[p.distanceTo(palm(x, other)) - 0.05, p.distanceTo(V(0, 0.05, 0.03).applyQuaternion(x.head.q).add(x.head.p)) - 0.12, p.distanceTo(body) - 0.11].map((d) => ease(d / 0.08))); }), free = soft(near.map((_, i) => V(Math.min(at(near, i - 2), at(near, i - 1), near[i], at(near, i + 1), at(near, i + 2)))), 2, 0).map((v) => v.x);
    // Along its own axes: the wrist gives more towards the palm and the back of the hand than sideways, and never turns on itself.
    const trail = w.map((x, i) => { const q = x[`${side}Hand`].q, v = V(s).cross(fast[i].clone().negate().applyQuaternion(q.clone().invert())).multiplyScalar(0.28); v.set(0, v.y * 0.5, v.z); return v.multiplyScalar(0.45 / Math.hypot(0.45, v.length())); });
    const wrist = spring(m, (i) => trail[i], 3.4, 0.5), tips = spring(m, (i) => wrist[i], 4, 0.5), H = m.q[`${side}Hand`];
    for (let i = 0; i < m.n; i += 1) {
      const room = ease((1.35 - Math.acos(clamp(V(1).applyQuaternion(H[i]).x, -1, 1))) / 0.6); // a wrist that is bent already has nowhere to go
      H[i].multiply(turned(wrist[i].clone().multiplyScalar(free[i] * room)));
      const give = m.firm ? 0 : clamp(-s * tips[i].z * free[i], -0.12, 0.35); // fingers that hold something stay shut on it
      for (const f of ["Index", "Middle", "Ring", "Little"]) [["Proximal", 0.7], ["Intermediate", 0.5], ["Distal", 0.35]].forEach(([part, k]) => m.q[`${side}${f}${part}`][i].multiply(turned(V(0, 0, -s * give * k * { Index: 0.8, Middle: 0.9, Ring: 1, Little: 1.15 }[f]))));
    }
  }
  calm(m, ["leftHand", "rightHand"]);
  for (let i = 0; i < m.n; i += 1) {
    m.q.chest[i].premultiply(turned(chest[i])); m.q.neck[i].premultiply(turned(head[i].clone().multiplyScalar(-0.4))); m.q.head[i].premultiply(turned(head[i].clone().multiplyScalar(-0.5)));
    // A face seen from below is drawn from the front only: the more it is turned away, the less it goes up, unless all of her is upside down.
    const x = world(m, i), look = V(0, 0, 1).applyQuaternion(x.head.q), aside = Math.abs(Math.atan2(look.x, look.z)) * 180 / Math.PI, over = (Math.asin(look.y) * 180) / Math.PI - 19 - 50 * ease((30 - aside) / 12);
    if (over > 0) m.q.head[i].premultiply(turned(V(-look.z, 0, look.x).normalize().multiplyScalar(((-over * Math.PI) / 180) * (1 - ease((look.y - 0.7) / 0.25))).applyQuaternion(x.neck.q.clone().invert())));
  }
  around(m);
  return continuous(m);
}
export { SPINE, clone, Quaternion };
