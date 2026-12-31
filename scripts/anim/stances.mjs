// How each of the two stands and what she does while she waits: eight poses for each, held long and changed fast.
//
// A pose is what one sees and not what is added to something else: `hips` [cm aside, cm up, tilt, turn, lean], `chest` and `face`
// [lean, turn, tilt], all in degrees of the room, a tilt with her left side up being positive. Her hips are high over the leg that
// carries her and her shoulders go against them. Carmim lets her head fall to the high shoulder, Neve to the low one.
import * as M from "./motion.mjs";
import { act, alive, breathe, hand, stand } from "./act.mjs";
import { clasp, claspOver } from "./actions.mjs";

/** How long she takes, in seconds: to draw back a little, to get there, and to settle. Carmim strikes, Neve arrives. */
const TEMPO = { carmim: { back: 0.13, go: 0.35, settle: 0.25 }, neve: { back: 0.18, go: 0.46, settle: 0.36 } };
/** What moves first: her face, then her hips and chest, one arm and then the other. */
const LATE = { face: 0, hips: 0.03, chest: 0.09, left: 0.13, right: 0.17 };
const moved = (k, x = 0, y = 0, z = 0) => ({ ...k, at: [k.at[0] + x, k.at[1] + y, k.at[2] + z] });

// ------------------------------------------------------------------ hands, x outwards from the midline
/** An arm that hangs, with some bend left in it. */
const hang = (x = 0.165, y = -0.02, z = 0.05) => hand("hips", [x - 0.004, y + 0.03, z + 0.005], [-0.05, -1, 0.18], [-1, 0, -0.25], [0.5, -0.3, -1]);
const waist = hand("hips", [0.142, 0.075, 0.03], [-0.35, -0.5, 0.8], [-1, 0.05, -0.1], [0.8, -0.2, -0.9]);

const CARMIM = {
  // Her weight on one leg and a hand on that hip: she has all night.
  home: { hips: [5, -1.2, 8, 6], chest: [-3, 8, -5], face: [4, -6, 7], left: waist, right: hang(), fingers: ["soft", "relaxed"] },
  // A finger at her chin, the other arm under it: what would he be good for?
  idle_appraise: { hips: [-4.5, -1, -7, 8], chest: [-2, 10, 5], face: [5, -6, -10], left: hand("chest", [-0.03, -0.12, 0.17], [-1, 0.1, 0.1], [0, 0.6, -0.8], [0.8, -0.7, -0.1]), right: hand("head", [0.045, -0.125, 0.125], [-0.45, 0.85, 0.05], [-0.5, -0.1, -0.8], [0.5, -1, 0.1]), fingers: ["soft", "chin"] },
  // Turned away, and looking back to see whether he follows.
  idle_shoulder: { hips: [4.5, -1, 7, -32], chest: [-4, -38, -5], face: [3, 6, 9], left: waist, right: hang(0.16, -0.015, 0.03), fingers: ["soft", "relaxed"] },
  // An open hand with blood to spare in it.
  idle_offer: { hips: [5, -1, 8, -6], chest: [-5, -6, -5], face: [3, 9, 8], left: waist, right: hand("chest", [0.215, 0.025, 0.18], [0.55, 0.45, 0.7], [-0.2, 0.95, 0.25], [0.5, -1, -0.3]), fingers: ["soft", "cup"] },
  // Me?
  idle_who: { hips: [4.5, -1, 7, 6], chest: [-4, 4, -5], face: [-4, -8, 10], left: hang(0.17, -0.01, 0.05), right: hand("chest", [0.02, 0.0, 0.158], [-0.75, 0.6, 0.1], [-0.5, -0.4, -0.7], [0.8, -0.8, 0]), fingers: ["soft", "open"] },
  // One finger up: once is a mistake, twice is supper.
  idle_warn: { hips: [-4, -1.5, -7, -4, 7], chest: [9, -10, 6], face: [3, 2, -11], left: waist, right: hand("chest", [0.115, 0.045, 0.215], [-0.12, 0.96, 0.28], [-0.35, -0.2, 0.9], [0.5, -1, -0.1]), fingers: ["soft", "point"] },
  // Chin up, an arm across her waist: beneath her.
  idle_disdain: { hips: [5, -1, 8, -8], chest: [-5, -8, -5], face: [-5, 8, 6], left: hang(0.168, -0.01, 0.06), right: hand("chest", [-0.075, -0.15, 0.15], [-0.93, -0.2, -0.1], [0.1, 0.2, -1], [0.6, -0.9, -0.2]), fingers: ["soft", "wrap"] },
  // A hand up under her hair, and all of that side of her open.
  idle_nape: { hips: [-5, -1.2, -9, 8], chest: [-7, 10, 6], face: [2, -10, -11], left: waist, right: hand("head", [0.095, 0.135, -0.035], [-0.75, 0.35, -0.5], [-0.45, -0.85, -0.1], [1, 0.25, 0.1]), fingers: ["soft", "soft"] },
};

/** The forearm comes from well before her, so that a wide sleeve hangs clear of her belt. */
const heart = hand("chest", [0.042, -0.006, 0.196], [-0.66, 0.7, -0.27], [-0.35, -0.05, -0.93], [0.6, -1, 0.9]);
const NEVE = {
  // Hands folded, all of her listening.
  home: { hips: [3, -0.4, 5.6, -3], chest: [1, -2, -3], face: [2, 4, -5], left: clasp, right: claspOver, fingers: ["wrap", "wrap"] },
  // A hand on her heart: she means it.
  idle_vow: { hips: [2.5, -0.4, 4.5, -4], chest: [-1, -5, -3], face: [3, 5, -7], left: clasp, right: heart, fingers: ["wrap", "flat"] },
  // Something small and cold in both hands, that only she sees.
  idle_cupped: { hips: [-2.5, -0.5, -4, 0], chest: [4, 2, 3], face: [13, 0, 6], left: hand("chest", [0.035, -0.055, 0.21], [-0.45, 0.25, 0.85], [-0.3, 0.95, -0.1], [0.6, -1, -0.2]), right: hand("chest", [0.03, -0.067, 0.216], [-0.45, 0.25, 0.85], [-0.3, 0.95, -0.1], [0.6, -1, -0.2]), fingers: ["cup", "cup"] },
  // The back of her fingers at a cheek that is warmer than she is used to.
  idle_cheek: { hips: [3, -0.6, 5, 5], chest: [2, 8, -3], face: [5, -6, -10], left: clasp, right: hand("head", [0.094, -0.09, 0.118], [-0.16, 0.97, -0.2], [-0.8, 0, -0.55], [0.45, -1, 0.6]), fingers: ["soft", "soft"] },
  // Hands behind her, leaning in: what is that?
  idle_curious: { hips: [-3, -0.6, -5.5, -6, 6], chest: [7, -8, 3.5], face: [0, 4, 11], left: hand("hips", [0.07, -0.01, -0.12], [-0.7, -0.75, -0.05], [0, 0.1, -1], [0.05, -0.5, -1]), right: hand("hips", [0.055, -0.03, -0.138], [-0.7, -0.75, -0.05], [0, 0.1, -1], [0.05, -0.5, -1]), fingers: ["soft", "soft"] },
  // Both hands to her heart, one on the other: how lovely.
  idle_charmed: { apart: 0.1, hips: [2.5, -0.5, 4, 6], chest: [3, 8, -3], face: [2, 4, -13], left: hand("chest", [0.056, -0.012, 0.168], [-0.84, 0.54, -0.02], [-0.15, -0.2, -0.95], [0.7, -1, 0.4]), right: hand("chest", [0.056, 0.01, 0.196], [-0.84, 0.54, -0.02], [-0.15, -0.2, -0.95], [0.7, -1, 0.4]), fingers: ["soft", "soft"] },
  // An open hand to the side, the other at her heart: come, there is room.
  idle_invite: { hips: [-3, -0.5, -5, -3], chest: [3, -6, 3], face: [2, 3, 7], left: moved(heart, 0.005, -0.02), right: hand("chest", [0.195, -0.045, 0.185], [0.75, 0.25, 0.6], [-0.1, 0.95, 0.3], [0.4, -1, -0.3]), fingers: ["flat", "open"] },
  // Laughs behind her fingers, shoulders up.
  idle_titter: { hips: [2.5, -0.7, 4, 0], chest: [4, -6, -3], face: [6, 6, -8], shoulders: 4, left: hand("chest", [-0.01, -0.09, 0.17], [-0.95, 0.1, 0.1], [0, 0.2, -1], [0.7, -0.8, -0.2]), right: hand("head", [0.035, -0.064, 0.122], [-0.62, 0.76, 0.02], [-0.35, -0.1, -0.95], [0.6, -1, 0.1]), fingers: ["soft", "soft"] },
};

// ------------------------------------------------------------------ from pose to pose
const add = (a, b, k) => a.map((v, i) => v + ((b[i] ?? 0) - v) * k);
const full = (v) => [...v, 0, 0, 0].slice(0, 5);
/** What each part of her is told, from what is to be seen: a chest stands on the hips and a face on the chest. */
const parts = {
  hips: (p) => { const [x, y, , ] = p.hips; return [x, y, 0]; },
  turn: (p) => { const [, , tilt, turn, lean] = full(p.hips); return [lean, turn, tilt]; },
  chest: (p) => { const [, , tilt, turn, lean] = full(p.hips); return [p.chest[0] - lean, p.chest[1] - turn, p.chest[2] - tilt]; },
  face: (p) => p.face.map((v, i) => v - p.chest[i]),
  left: (p) => p.left, right: (p) => p.right,
  up: (p) => [0, 0, p.shoulders ?? 0], down: (p) => [0, 0, -(p.shoulders ?? 0)],
};
const between = (a, b, k) => (Array.isArray(a) ? add(a, b, k) : { ...(k > 0.5 ? b : a), at: a.frame === b.frame ? add(a.at, b.at, k) : (k > 0.5 ? b : a).at });
/** Keys of one part of her: a little back, a little too far, there, and it stays until she leaves again. */
function keys(of, beats, seconds, tempo, late, loop) {
  const out = [[0, of(beats[0][1])]];
  for (let i = 1; i < beats.length; i += 1) {
    const [at, pose, { slow = 1 } = {}] = beats[i], a = of(beats[i - 1][1]), b = of(pose), t = at + late + (of === parts.right ? pose.apart ?? 0 : 0), { back, go, settle } = tempo;
    if (JSON.stringify(a) === JSON.stringify(b)) continue;
    out.push([t, a], [t + back * slow, between(a, b, -0.06)], [t + (back + go) * slow, between(a, b, 1.06)], [t + (back + go + settle) * slow, b]);
  }
  if (!loop && out.at(-1)[0] < seconds) out.push([seconds, out.at(-1)[1]]);
  return out.map(([t, v]) => [t, ...(Array.isArray(v) ? v : [v])]);
}
/**
 * She goes from pose to pose: `beats` are [when she leaves for it, pose, { slow }], and the first one is where she already is.
 * Between them she stays, alive: what still moves is her breath and her weight.
 */
function perform(who, seconds, beats, { loop = false, seed = 5 } = {}) {
  const base = breathe(alive(loop ? { ...M.still(Math.round(seconds * M.FPS)), loop } : M.still(Math.round(seconds * M.FPS) + 1), who === "carmim" ? 1.5 : 1.3, seed), who === "carmim" ? 4.2 : 3.8);
  const line = (part, late) => keys(parts[part], beats, seconds, TEMPO[who], LATE[late], loop), shapes = (i) => beats.reduce((out, [at, { fingers }]) => (out.at(-1)?.[1] === fingers[i] ? out : [...out, [at && at + LATE[i ? "right" : "left"] + TEMPO[who].back + TEMPO[who].go, fingers[i], TEMPO[who].go]]), []);
  const m = act(base, seconds, { loop, lean: 0, lead: false, plant: false, hips: line("hips", "hips"), left: line("left", "left"), right: line("right", "right"), fingers: { left: shapes(0), right: shapes(1) }, turns: { hips: line("turn", "hips"), torso: line("chest", "chest"), look: line("face", "face"), ...(beats.some(([, p]) => p.shoulders) && { leftShoulder: line("up", "chest"), rightShoulder: line("down", "chest") }) } });
  return stand(m);
}
/** The same pose, looking somewhere else or with a part of it changed. */
const but = (pose, { face, chest, hips, left, right, ...more }) => ({ ...pose, ...(face && { face: pose.face.map((v, i) => v + face[i]) }), ...(chest && { chest: pose.chest.map((v, i) => v + chest[i]) }), ...(hips && { hips: full(pose.hips).map((v, i) => v + (hips[i] ?? 0)) }), ...(left && { left: moved(pose.left, ...left) }), ...(right && { right: moved(pose.right, ...right) }), ...more });

const own = (stance, emotions, weight, make, more = {}) => ({ kind: "idle", of: stance, emotions, weight, in: 0.4, out: 0.4, make, ...more });
/** Out of her own stance into the pose, a while in it with one more small thing, and back. */
const visit = (who, girl, name, seconds, then, later = 2.2) => () => {
  const pose = girl[name], leaves = seconds - (who === "carmim" ? 1.0 : 1.3);
  return perform(who, seconds, [[0, girl.home], [0.1, pose], ...(then ? [[later, but(pose, then), { slow: 1.3 }]] : []), [leaves, girl.home]], { seed: name.length });
};
/** She waits: now and then she looks elsewhere, shifts what she stands on, and comes back to him. */
const waits = (who, girl, seconds, beats) => () => perform(who, seconds, [[0, girl.home], ...beats.map(([at, change]) => [at, change ? but(girl.home, change) : girl.home, { slow: 1.5 }])], { loop: true, seed: 9 });

const C = (...a) => own("idle_waist", ...a), N = (...a) => own("idle_clasp", ...a), at = (who, girl) => (name, ...a) => visit(who, girl, name, ...a), c = at("carmim", CARMIM), n = at("neve", NEVE);
export const stances = {
  // What she does all day, for the character that names it in `asset.extras.stance`.
  idle_waist: { kind: "idle", loop: true, emotions: [], weight: 0, in: 0.5, out: 0.5, make: waits("carmim", CARMIM, 14, [[3, { face: [-1, 13, -3], hips: [0.4, 0, 0.8] }], [6.2, { face: [2, -9, 2], chest: [0, 2, 0], right: [0.004, 0.012, 0.014] }], [10.4, null]]) },
  // The weight changes legs every few seconds, and the hands with it: they part to the fingertips, then one takes the other again.
  idle_clasp: { kind: "idle", loop: true, emotions: [], weight: 0, in: 0.6, out: 0.6, make: waits("neve", NEVE, 14, [
    [3.4, { hips: [-5, -0.2, -8, 6], chest: [0, 4, 6], face: [2, -10, 8], right: [-0.012, -0.022, -0.004], left: [0.004, -0.01, 0], fingers: ["cup", "wrap"] }],
    [7.2, { face: [-3, 6, -4], left: [-0.01, 0.045, 0.012], right: [0.012, 0.05, 0.012], fingers: ["relaxed", "soft"] }],
    [10.8, null],
  ]) },

  idle_appraise: C(["neutral", "smug", "confused", "bored", "teasing", "serious"], 2.4, c("idle_appraise", 6.2, { face: [-3, 9, 5], right: [0.004, 0.008, 0.004] })),
  idle_shoulder: C(["neutral", "smug", "teasing", "relaxed", "happy"], 2, c("idle_shoulder", 5.4, { face: [3, -4, 5] }, 2.6)),
  idle_offer: C(["neutral", "smug", "teasing", "happy", "excited"], 2.2, c("idle_offer", 5.6, { face: [4, -20, -6], right: [0.012, 0.014, 0.004] })),
  idle_who: C(["neutral", "smug", "teasing", "happy", "surprised"], 1.8, c("idle_who", 4.6, { face: [5, 5, -3] }, 2)),
  idle_warn: C(["teasing", "smug", "angry", "serious", "neutral"], 1.6, c("idle_warn", 4.8, { face: [3, 0, 4], right: [0.006, 0.02, -0.012] }, 1.9)),
  idle_disdain: C(["neutral", "bored", "angry", "serious", "smug"], 2.2, c("idle_disdain", 6, { face: [2, 18, -4] }, 2.4)),
  idle_nape: C(["neutral", "relaxed", "bored", "teasing", "happy"], 2, c("idle_nape", 5.4, { face: [-4, -8, 4], hips: [-0.4, 0, -1] }, 2.5)),

  idle_vow: N(["neutral", "happy", "serious", "relaxed", "sad"], 2.2, n("idle_vow", 6, { face: [6, -4, 3] })),
  idle_cupped: N(["neutral", "happy", "relaxed", "embarrassed"], 2.2, n("idle_cupped", 6.6, { face: [-12, 3, 3], left: [0, 0.014, 0.01], right: [0, 0.014, 0.01] }, 3.2), { away: true }),
  idle_cheek: N(["neutral", "embarrassed", "happy", "relaxed"], 1.8, n("idle_cheek", 5.8, { face: [4, 12, 4] }, 2.6)),
  idle_curious: N(["neutral", "confused", "happy", "excited", "surprised"], 2.2, n("idle_curious", 5.8, { face: [-2, -10, -19], hips: [0.6] }, 2.8)),
  idle_charmed: N(["happy", "excited", "embarrassed", "neutral"], 1.6, n("idle_charmed", 5.6, { face: [2, -8, 4] }, 2.6)),
  idle_invite: N(["neutral", "happy", "relaxed", "excited"], 1.8, n("idle_invite", 5.4, { face: [1, -13, 3], right: [0.014, 0.006, 0] }, 2.2)),
  idle_titter: N(["happy", "teasing", "embarrassed", "excited", "neutral"], 1.6, n("idle_titter", 5, { face: [4, 2, 3], chest: [2, 0, 1] }, 2), { face: "happy" }),
};
