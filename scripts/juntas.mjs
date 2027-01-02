// The bones between her joints. A joint of cloth and skin that hangs from two bones alone caves in when it bends and wrings when it turns, so
// between them stand bones that no clip moves: each copies part of what its joint does (VRMC_node_constraint), in the pet and in the panel.
import { add, clamp, lerp, mixSkins, smooth } from "./pano.mjs";

const { min, max, hypot, abs } = Math;
const J = (s, name) => `J_Bip_${s}_${name}`;
/** From where on the joint the outer side of an elbow turns, further down the arm and inside it, so that it comes to a point as a bent arm does. */
const TIP = [0.004, 0.012];
/** So much of the arm at both sides of the joint goes with it: the end of a bent elbow is a knuckle, not the point of a blade. */
const BLUNT = 0.005;
/** The same for a knee, whose outer side is in front: its corner is a kneecap, broad and flat. */
const KNEE_BLUNT = 0.012;

/**
 * The arms of the VRoid samples follow the textbook: hanging, the wrist is where the legs begin. She is drawn with shorter ones, about 0.8 of that on the
 * sheets she is measured against; this is a little more than half way. Everything is made on the arm of the sample, and all that goes with an arm is drawn in at the end, bones and cloth alike; hands keep their size.
 */
const ARM = 0.87, [SHOULDER, WRIST] = [0.081, 0.546];
const ofArm = (name) => /^(J_Bip_[LR]_(UpperArm|LowerArm|Hand|Thumb|Index|Middle|Ring|Little)|(Arm|Fore|Shoulder|Wrist)(Swing|Half)_|Elbow|Sleeve_|Trim_(Fringe|Cuff)_)/.test(name);
const drawnIn = (share, [x, y, z]) => [x - Math.sign(x) * share * (1 - ARM) * clamp(abs(x) - SHOULDER, 0, WRIST - SHOULDER), y, z];
/**
 * Her knees too: on the samples they are at a third of her height, and on the sheets, where the thigh is as long as the shin, at three tenths. All
 * that goes with a leg moves with its knee, less and less towards the hip and the ankle, which stay.
 */
export const LOWERED = 0.052;
const [HIP, KNEE, ANKLE] = [0.844, 0.501, 0.116];
const ofLeg = (name) => /^(J_Bip_[LR]_(UpperLeg|LowerLeg)$|Knee)/.test(name);
const lowered = (share, [x, y, z]) => [x, y - share * LOWERED * clamp(y < KNEE ? (y - ANKLE) / (KNEE - ANKLE) : (HIP - y) / (HIP - KNEE)), z];
const share = (skin, of) => skin.reduce((t, [name, w]) => t + (of(name) ? w : 0), 0);
export const proportioned = (skin, p) => lowered(share(skin, ofLeg), drawnIn(share(skin, ofArm), p));
export const proportionedBone = (name, at) => (ofArm(name) ? drawnIn(1, at) : ofLeg(name) ? lowered(1, at) : at);
/** Back to the limbs of the sample, for what is measured on a finished file. */
const undone = (move, p) => { let q = p; for (let i = 0; i < 12; i++) { const r = move(q); q = q.map((x, k) => x + p[k] - r[k]); } return q; };
export const sampled = (skin, p) => undone((q) => proportioned(skin, q), p);
export const sampledBone = (name, at) => undone((q) => proportionedBone(name, q), at);

/**
 * Adds them to `bones` (name -> { parent, at }) and says what each one copies: name -> a constraint of VRMC_node_constraint, its `source` by name.
 *
 * An arm turns along its whole length and bends only at its joints: `ArmSwing` and `ForeSwing` go where the limb points and do not turn with it,
 * `ArmHalf` and `ForeHalf` turn by half. `Elbow`, `Knee`, `ShoulderHalf` and `WristHalf` bend by half of what their joint does, and so do `ElbowTip` and
 * `KneeTip`, which the pet also pushes out to where the corner of the bent limb is (`point_joints` in `rig.blood`).
 */
export function joints(bones) {
  const does = {};
  const bone = (name, parent, at, what) => { bones.set(name, { parent, at }); does[name] = what; };
  const half = (source) => ({ rotation: { source, weight: 0.5 } });
  for (const [s, x] of [["L", 1], ["R", -1]]) {
    const [arm, elbow, wrist, knee] = ["UpperArm", "LowerArm", "Hand", "LowerLeg"].map((n) => bones.get(J(s, n)).at);
    const along = (source) => ({ aim: { source, aimAxis: x > 0 ? "PositiveX" : "NegativeX", weight: 1 } }), turn = (source) => ({ roll: { source, rollAxis: "X", weight: 0.5 } });
    bone(`ArmSwing_${s}`, J(s, "Shoulder"), arm, along(J(s, "LowerArm")));
    bone(`ArmHalf_${s}`, `ArmSwing_${s}`, arm, turn(J(s, "UpperArm")));
    bone(`ShoulderHalf_${s}`, J(s, "Shoulder"), arm, half(`ArmSwing_${s}`));
    bone(`ForeSwing_${s}`, J(s, "UpperArm"), elbow, along(J(s, "Hand")));
    bone(`ForeHalf_${s}`, `ForeSwing_${s}`, elbow, turn(J(s, "LowerArm")));
    bone(`Elbow_${s}`, J(s, "UpperArm"), elbow, half(`ForeSwing_${s}`));
    bone(`ElbowTip_${s}`, J(s, "UpperArm"), add(elbow, [x * TIP[0], 0, TIP[1]]), half(`ForeSwing_${s}`));
    bone(`WristHalf_${s}`, J(s, "LowerArm"), wrist, half(J(s, "Hand")));
    bone(`Knee_${s}`, J(s, "UpperLeg"), knee, half(J(s, "LowerLeg")));
    bone(`KneeTip_${s}`, J(s, "UpperLeg"), add(knee, [0, -TIP[0], -TIP[1]]), half(J(s, "LowerLeg")));
  }
  return does;
}

/** Weights of the bones of `stops`, [place, bone] in order, at `x`. On both sides of a stop that says so the change is even, so that a bend there has a corner. */
const between = (stops, x) => {
  const k = clamp(stops.findLastIndex(([at]) => x >= at), 0, stops.length - 2);
  const t = stops[k][2] || stops[k + 1][2] ? clamp((x - stops[k][0]) / (stops[k + 1][0] - stops[k][0])) : smooth(stops[k][0], stops[k + 1][0], x);
  return [[stops[k][1], 1 - t], [stops[k + 1][1], t]];
};
/** The bend itself: `out` along the limb, `back` 1 on its outer side. */
const bend = (skin, middle, tip, back) => skin.flatMap(([name, w]) => (name === middle ? [[middle, w * (1 - back)], [tip, w * back]] : [[name, w]]));

/** Shares what a point has of an arm or a leg among the bones along it, by where on the limb it is. The rest of its weights stay. */
export function jointed(bones, skin, [x, y, z], kneeBlunt = KNEE_BLUNT, elbowWide) {
  let out = skin;
  for (const s of ["L", "R"]) {
    const of = (names) => out.filter(([n]) => names.includes(n)).reduce((t, [, w]) => t + w, 0);
    const swap = (names, now) => { out = [...out.filter(([n]) => !names.includes(n)), ...now]; };
    const [arm, elbow, wrist, knee] = ["UpperArm", "LowerArm", "Hand", "LowerLeg"].map((n) => bones.get(J(s, n)).at);
    const limb = [J(s, "UpperArm"), J(s, "LowerArm"), ...["ArmSwing", "ArmHalf", "ForeSwing", "ForeHalf", "Elbow", "ElbowTip"].map((n) => `${n}_${s}`)];
    const own = of(limb);
    if (own) {
      const far = abs(x), thick = hypot(y - elbow[1], z - elbow[2]), wide = elbowWide ?? clamp(thick * 0.95, 0.026, 0.056), at = abs(elbow[0]), from = abs(arm[0]), to = abs(wrist[0]);
      const share = bend(between([
        [lerp(from, at, 0.18), `ArmSwing_${s}`], [lerp(from, at, 0.50), `ArmHalf_${s}`], [at - wide - 0.004, J(s, "UpperArm")], [at - BLUNT, `Elbow_${s}`, true], [at + BLUNT, `Elbow_${s}`, true],
        [at + wide, `ForeSwing_${s}`], [lerp(at, to, 0.60), `ForeHalf_${s}`], [lerp(at, to, 0.92), J(s, "LowerArm")],
      ], far), `Elbow_${s}`, `ElbowTip_${s}`, smooth(-0.1, 0.8, (elbow[2] - z) / max(thick, 0.01)));
      swap(limb, share.map(([n, w]) => [n, w * own]));
      const body = out.filter(([n]) => /_C_|_Shoulder$|Bust/.test(n)).reduce((t, [, w]) => t + w, 0);
      const both = 2 * min(own, body);
      if (both > 0.02 && !of([`ShoulderHalf_${s}`])) out = [...out.map(([n, w]) => [n, limb.includes(n) ? w * (1 - both / 2 / own) : /_C_|_Shoulder$|Bust/.test(n) ? w * (1 - both / 2 / body) : w]), [`ShoulderHalf_${s}`, both]];
      const hand = of([J(s, "Hand")]), turns = 2 * min(own, hand);
      if (turns > 0.02 && !of([`WristHalf_${s}`])) out = [...out.map(([n, w]) => [n, limb.includes(n) ? w * (1 - turns / 2 / own) : n === J(s, "Hand") ? w * (1 - turns / 2 / hand) : w]), [`WristHalf_${s}`, turns]];
    }
    const leg = [J(s, "UpperLeg"), J(s, "LowerLeg"), `Knee_${s}`, `KneeTip_${s}`], stands = of(leg);
    if (stands && abs(y - knee[1]) < 0.09) {
      const thick = hypot(x - knee[0], z - knee[2]), wide = clamp(thick * 1.15, 0.045, 0.075), ahead = (z - knee[2]) / max(thick, 0.01);
      // In front and at the sides, two straight lines to a corner; behind, thigh and calf keep their fill and cross in a tight crease.
      const share = bend(between([
        [-knee[1] - wide, J(s, "UpperLeg")], [-knee[1] - kneeBlunt, `Knee_${s}`, true], [-knee[1] + kneeBlunt, `Knee_${s}`, true], [-knee[1] + wide, J(s, "LowerLeg")],
      ], -y), `Knee_${s}`, `KneeTip_${s}`, smooth(-0.1, 0.8, ahead));
      const creased = between([[-knee[1] - KNEE_BLUNT, J(s, "UpperLeg"), true], [-knee[1] + KNEE_BLUNT, J(s, "LowerLeg")]], -y), behind = smooth(0.5, 1, -ahead);
      swap(leg, mixSkins([[share, 1 - behind], [creased, behind]]).map(([n, w]) => [n, w * stands]));
    }
  }
  return mixSkins([[out.filter(([, w]) => w > 1e-5), 1]]);
}
