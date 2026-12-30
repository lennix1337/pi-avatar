// Asleep in her bed of ice: on her side, her face to him, knees drawn up and one hand under her cheek.
// The head is at the right of the screen; the pet mirrors it for the other corner.
import { act, breathe, hand } from "./act.mjs";
import * as M from "./motion.mjs";

const SECONDS = 13.5;

export function bed() {
  const cheek = hand("head", [0.088, -0.075, 0.07], [-0.15, 1, 0.1], [-1, 0, -0.25], [0.2, -1, 0.7]);
  const front = hand("chest", [0.035, 0.0, 0.215], [-0.75, 0.6, 0.15], [-0.35, -0.3, -1], [0.5, -1, 0.1]);
  const legs = (thigh, shin, foot) => ({ thigh: [[0, ...thigh], [6.4, thigh[0] - 2, thigh[1], thigh[2]]], shin: [[0, shin, 0, 0], [6.9, shin + 3, 0, 0]], foot: [[0, foot, 0, 0], [8.2, foot, 0, 0], [8.7, foot - 14, 0, 0], [9.3, foot + 4, 0, 0], [10, foot, 0, 0]] });
  const low = legs([-60, 0, 0], 100, 26), high = legs([-70, 0, 6], 112, 30);
  const m = act(M.still(2), SECONDS, {
    loop: true, plant: false, lean: 0,
    hips: [[0, -6, 2.5, -40]],
    left: [[0, cheek]], right: [[0, front], [7, { ...front, at: [0.035, 0.008, 0.21] }]],
    fingers: { left: [[0, "soft"]], right: [[0, "relaxed"]] },
    turns: {
      hips: [[0, 0, 0, -90]],
      torso: [[0, 17, 0, 4], [6.75, 19, 0, 5]], look: [[0, 12, 0, 2], [5, 14, 2, 3], [9.6, 11, -2, 2]],
      leftUpperLeg: low.thigh, leftLowerLeg: low.shin, leftFoot: low.foot, rightUpperLeg: high.thigh, rightLowerLeg: high.shin, rightFoot: high.foot,
    },
  });
  return { sleep_bed: { motion: breathe(m, 4.5, 2.2), root: [[0, 0, 0], [SECONDS, 0, 0]], loop: true, in: 1.3 } };
}
