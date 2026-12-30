// What she does with the small spirits that work for him: gives one its task, takes the light of one that finished, strokes one.
// The spirits themselves are drawn by each body, in step with the times here (`blood-pet/rika/crew.blood`, `web/src/turma.js`).
import { hand } from "./act.mjs";
import { arm, curl, heart, moved, to, waist } from "./actions.mjs";

const G = (emotions, make, more) => ({ kind: "gesture", body: "upper", emotions, weight: 0, in: 0.22, out: 0.45, make, ...more });
/** Two palms that hold something small before her. */
const bowl = hand("chest", [0.055, -0.065, 0.235], [-0.45, 0.35, 0.8], [-0.35, 0.9, -0.1], [0.85, -0.9, -0.3]);
/** The right one a breath behind and never quite the mirror of the left. */
const both = (s, ...keys) => ({ left: arm(s, ...keys), right: arm(s, ...keys.map(([t, k]) => [t + 0.045, moved(k, -0.004, 0.006, 0.004)])) });

export const crew = (pose) => ({
  crew_hand: G(["happy", "relaxed"], () => {
    const open = hand("chest", [0.125, 0.035, 0.27], [0.15, 0.55, 0.8], [-0.4, 0.8, 0.15], [0.75, -1, -0.3]);
    return pose(3.2, { ...both(3.2, [0.5, bowl], [1.05, moved(bowl, 0, -0.022, -0.012)], [1.42, open], [1.65, moved(open, 0.006, -0.012)], [2.3, open]), fingers: Object.fromEntries(["left", "right"].map((s) => [s, [[0, "relaxed"], [0.45, "cup"], [1.4, "open", 0.25], [2.75, "relaxed", 0.45]]])), hips: to(3.2, [0.55, 0.3, -0.5, -0.3], [1.05, 0.3, -1, -0.3], [1.45, 0, 0.5, 0.4], [2.3, 0.4, 0, 0.2]), turns: { torso: to(3.2, [0.55, 5, 0, 0], [1.05, 7, 0, 0], [1.45, -4, 0, 0], [2.3, -2, 0, 0]), look: to(3.2, [0.5, 14, 0, 0], [1.05, 15, 0, 2], [1.5, -5, 0, 4], [2.3, -4, 0, 5]) } });
  }, { face: "happy", mouth: [[1.2, 0, 0], [1.4, 0.35, 0], [1.75, 0.15, 0.1], [2.1, 0, 0]] }),
  crew_light: G(["happy", "relaxed"], () => {
    const kept = moved(heart, -0.005, -0.005, -0.012);
    return pose(4.8, { ...both(4.8, [1.35, bowl], [2.2, moved(bowl, 0, 0.012, 0.006)], [2.95, bowl], [3.5, kept], [4.05, moved(kept, 0, 0.004)]), fingers: Object.fromEntries(["left", "right"].map((s) => [s, [[0, "relaxed"], [1.2, "cup"], [3.45, "flat", 0.35], [4.45, "relaxed", 0.4]]])), hips: to(4.8, [0.5, 0.5, 0.4, 0], [1.4, 0, -0.5, 0.3], [2.9, 0.3, -0.4, 0.4], [3.55, 0, -0.9, -0.4], [4.05, 0.4, -0.3, -0.2]), turns: { torso: to(4.8, [0.5, -3, 0, 0], [1.4, 4, 0, 0], [2.9, 5, 0, 0], [3.55, 1, 0, 3], [4.05, 1, 0, 2]), look: to(4.8, [0.45, -6, 0, 4], [1.1, -4, 0, -3], [1.7, 9, 0, 2], [2.9, 11, 0, 3], [3.5, 9, 0, 9], [4.05, 6, 0, 8]) } });
  }, { face: "happy", eyes: [[3.3, 0, 0], [3.5, 1, 1], [4.1, 1, 1], [4.3, 0, 0]], mouth: [[0.35, 0, 0], [0.55, 0.3, 0.1], [1.0, 0.1, 0.1], [1.3, 0, 0]] }),
  crew_pat: G(["relaxed", "happy"], () => {
    const over = hand("chest", [0.225, 0.045, 0.23], [0.3, 0.12, 0.95], [-0.12, -0.98, 0.1], [0.8, -0.8, -0.4]);
    const strokes = [0.85, 1.35, 1.85, 2.3].flatMap((t, i) => [[t, moved(over, 0.02, -0.014, 0.022)], [t + 0.25, moved(over, -0.012, i === 3 ? 0.006 : -0.004, -0.018)]]);
    return pose(3.2, { right: arm(3.2, [0.6, moved(over, 0, 0.02)], ...strokes), left: arm(3.2, [0.7, waist], [2.4, waist]), fingers: { right: [[0, "relaxed"], [0.55, "soft"], [2.75, "relaxed", 0.4]], left: curl("soft", 0.6, 2.8) }, hips: to(3.2, [0.7, -0.9, -0.3, 0.2], [2.4, -0.7, -0.2, 0.2]), turns: { torso: to(3.2, [0.65, 3, -9, -1], [1.5, 3, -10, -2], [2.4, 3, -9, -1]), look: to(3.2, [0.55, 9, -17, -5], [1.3, 10, -18, -8], [2.4, 9, -17, -6]) } });
  }, { face: "relaxed", mouth: [[0.9, 0, 0], [1.15, 0, 0.18], [1.9, 0.12, 0.05], [2.4, 0, 0]] }),
});
