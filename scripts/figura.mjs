// Her figure: the body of the sample, and everything worn on it, moved together to the measures of an anime character sheet. Bones stay
// where they are. What lies further out moves as much as the skin under it, so that cloth keeps its distance.
import { reshapeArm } from "./braco.mjs";
import { along, smooth } from "./pano.mjs";

const { hypot, min, max, exp, abs, sign } = Math;

/**
 * `shape`: `hips` and `thighs`, how much wider at the fullest place; `calves`; `ankles`; `knees`, what is left of them; `waist`; `bust`: how far forward, in metres;
 * `arm`: what her arm measures now (`measured`), and `sheet` what it has to, when it is not the common one.
 * Gives a function that moves the parts of a mesh.
 */
export function figure({ hips, thighs, calves, ankles, knees = 1, waist, bust, arm, sheet }) {
  const limb = arm ? reshapeArm(arm, sheet) : (p) => p;
  const round = [[0.74, hips], [0.86, hips], [0.95, 1 + (hips - 1) * 0.45], [1.03, waist], [1.09, 1], [1.14, 1]];
  const leg = [[0.06, 1], [0.13, ankles], [0.36, calves], [0.50, 1 + (thighs - 1) * 0.15], [0.70, thighs], [0.80, thighs]];
  const knee = (y) => 1 - (1 - knees) * exp(-(((y - 0.495) / 0.060) ** 2));
  const move = ([x, y, z]) => {
    const [px, py, pz] = [x, y, z];
    // Around the trunk, down to where the legs part.
    const trunk = smooth(0.72, 0.82, py) * smooth(1.16, 1.10, py);
    if (trunk) {
      const r = hypot(px, pz + 0.01) || 1e-6;
      const push = (along(round, py) - 1) * min(r, 0.14) * trunk;
      x += (px / r) * push; z += ((pz + 0.01) / r) * push * 0.8;
    }
    // Around each leg.
    const legs = smooth(0.82, 0.72, py);
    if (legs && py > 0.06) {
      const [ax, az] = [sign(px) * 0.073, along([[0.06, -0.03], [0.36, -0.042], [0.5, -0.012], [0.8, 0.0]], py)];
      const r = hypot(px - ax, pz - az) || 1e-6;
      const push = (along(leg, py) * knee(py) - 1) * min(r, 0.062) * legs * smooth(0.125, 0.085, r);
      x += ((px - ax) / r) * push; z += ((pz - az) / r) * push;
      if (sign(x) !== sign(px)) x = 0;
    }
    // Fullest a little below its middle, a long slope above and a short turn under it; it also shows at both sides of her from the front.
    const breast = bust * exp(-(((abs(px) - 0.052) / 0.048) ** 2)) * smooth(-0.005, 0.05, pz) * exp(-(((py - 1.116) / (py < 1.116 ? 0.030 : 0.052)) ** 2));
    return [x + sign(px) * breast * 0.55, y - breast * 0.16, z + breast * 0.92];
  };
  return (parts) => parts.map((p) => ({ ...p, pos: p.pos.map((q) => limb(move(q))) }));
}

const EYES = 1.37;
/**
 * Her head next to her face. The sample has a tall skull, and hair over it makes a wall of a forehead: on a sheet, from her eyes to the
 * top of her hair there are 1.95 times what there is between her pupils. `high`: what is left of the height above her brows; `wide`: of
 * the width of her hair. Moves a mesh by its name, a point, and the ball that keeps hair out of her head.
 */
export function crown({ high, wide }) {
  const from = { Face: [1.395, 1.43], Hair: [1.12, 1.25], Body: [1.33, 1.37] };
  const point = ([x, y, z], [low, full] = from.Hair) => {
    const up = max(0, y - EYES - 0.015);
    return [x * (1 - (1 - wide) * smooth(low, full, y)), y - (1 - high) * up * smooth(0, 0.045, up), z];
  };
  return { point, parts: (name, parts) => parts.map((p) => ({ ...p, pos: p.pos.map((q) => point(q, from[name])) })) };
}
