// Her figure: the body of the sample, and everything worn on it, moved together to the measures of an anime character sheet. Bones stay
// where they are. What lies further out moves as much as the skin under it, so that cloth keeps its distance.
import { along, smooth } from "./pano.mjs";

const { hypot, min, exp, abs, sign } = Math;

/**
 * `shape`: `hips` and `thighs`, how much wider at the fullest place; `calves`; `ankles`; `waist`; `bust`: how far forward, in metres.
 * Gives a function that moves the parts of a mesh.
 */
export function figure({ hips, thighs, calves, ankles, waist, bust }) {
  const round = [[0.74, hips], [0.86, hips], [0.95, 1 + (hips - 1) * 0.45], [1.03, waist], [1.09, 1], [1.14, 1]];
  const leg = [[0.06, 1], [0.13, ankles], [0.36, calves], [0.50, 1 + (thighs - 1) * 0.15], [0.70, thighs], [0.80, thighs]];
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
      const push = (along(leg, py) - 1) * min(r, 0.062) * legs * smooth(0.125, 0.085, r);
      x += ((px - ax) / r) * push; z += ((pz - az) / r) * push;
      if (sign(x) !== sign(px)) x = 0;
    }
    const breast = bust * exp(-(((abs(px) - 0.047) / 0.046) ** 2)) * smooth(0.01, 0.06, pz) * exp(-(((py - 1.122) / (py < 1.122 ? 0.034 : 0.048)) ** 2));
    return [x + sign(px) * breast * 0.32, y - breast * 0.12, z + breast];
  };
  return (parts) => parts.map((p) => ({ ...p, pos: p.pos.map(move) }));
}
