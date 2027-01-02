// Her figure: the body of the sample, and everything worn on it, moved together to the measures of an anime character sheet. Bones stay
// where they are. What lies further out moves as much as the skin under it, so that cloth keeps its distance.
import { reshapeArm } from "./braco.mjs";
import { along, lerp, smooth } from "./pano.mjs";

const { hypot, min, max, exp, abs, sign } = Math;

/**
 * `shape`: `hips` and `thighs`, how much wider at the fullest place; `lower`, the half of the thigh over the knee; `calves`; `ankles`; `knees`; `waist`; `bust`: how far forward, in metres;
 * `spread`: how far it rounds out past her ribs, seen from the front, in metres;
 * `arm`: what her arm measures now (`measured`), and `sheet` what it has to, when it is not the common one.
 * Gives a function that moves the parts of a mesh.
 */
export function figure({ hips, thighs, lower = 1, calves, ankles, knees = 1, waist, bust, spread = 0, arm, sheet }) {
  const limb = arm ? reshapeArm(arm, sheet) : (p) => p;
  const round = [[0.74, hips], [0.86, hips], [0.92, lerp(hips, waist, 0.26)], [0.98, lerp(hips, waist, 0.82)], [1.018, waist], [1.052, lerp(waist, 1, 0.34)], [1.09, 1], [1.14, 1]];
  // A drawn thigh stays full to its middle and comes down to the knee in one long line; the calf is full too, a third of the way under the knee.
  const leg = [[0.06, 1], [0.13, ankles], [0.21, 1 + (calves - 1) * 0.9], [0.30, calves], [0.37, calves], [0.44, 1 + (calves - 1) * 0.6], [0.51, 1.16 * knees], [0.565, 1.38 * lower], [0.62, 1.34 * lower], [0.68, 1.22 * lower], [0.74, thighs], [0.80, thighs]];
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
      const own = legs * smooth(0.125, 0.085, r);
      const push = (along(leg, py) - 1) * min(r, 0.062) * own;
      x += ((px - ax) / r) * push; z += ((pz - az) / r) * push;
      // From the side her leg is a shallow S: the kneecap a little ahead of the line from thigh to shin, the calf full behind, high enough to show over a boot.
      const [kneecap, calf] = [0.005 * exp(-(((py - 0.503) / 0.022) ** 2)), 0.006 * exp(-(((py - 0.405) / 0.040) ** 2))];
      z += (kneecap * (max(0, pz - az) / r) ** 2 - calf * (max(0, az - pz) / r) ** 2) * own;
      if (sign(x) !== sign(px)) x = 0;
    }
    // Fullest a little below its middle, a long slope above and a short turn under it; it also shows at both sides of her from the front.
    // Close together: each side leans to the middle, and falls away faster towards it than towards her arm.
    const [across, high] = [abs(px), exp(-(((py - 1.116) / (py < 1.116 ? 0.031 : 0.062)) ** 2)) * smooth(-0.005, 0.05, pz)];
    const breast = bust * exp(-(((across - 0.043) / (across < 0.043 ? 0.034 : 0.052)) ** 2)) * high;
    // The middle stays as it is, so that what hangs there is not squeezed.
    const together = 0.012 * smooth(0.012, 0.040, across) * exp(-((max(0, across - 0.034) / 0.045) ** 2)) * high;
    const side = breast * 0.55 * smooth(0.040, 0.075, across);
    // On the sheets it is wider than the ribs under it and turns in below: that line is what says it is round.
    const past = spread * exp(-(((py - 1.108) / (py < 1.108 ? 0.034 : 0.050)) ** 2)) * smooth(-0.035, 0.015, pz) * smooth(0.050, 0.088, across);
    return [x + sign(px) * (side + past - together), y - breast * 0.16, z + breast * 0.92];
  };
  // A jewel is hard: it goes forward and down with the chest at its height (`hung`), only made wider so it still reads.
  const carried = (hung) => { const [, y, z] = move([0.012, hung, 0.1]); return ([px, py, pz]) => [px * 1.3, py + y - hung, pz + z - 0.1]; };
  return (parts) => parts.map((p) => ({ ...p, pos: p.pos.map((q) => limb((p.hung ? carried(p.hung) : move)(q))) }));
}

/** The shadows her tights or stockings keep at a knee, on the picture of her skin (2048 wide): one under the kneecap and one in the fold behind it. */
export const kneeShade = (shade) => [(d) => d, (d) => 2048 - d].map((x) => `<path d="M${x(1646)} 1444Q${x(1676)} 1480 ${x(1708)} 1446Q${x(1682)} 1508 ${x(1646)} 1444ZM${x(1884)} 1454Q${x(1920)} 1466 ${x(1958)} 1450Q${x(1922)} 1486 ${x(1884)} 1454Z" fill="${shade}"/>`).join("");

const EYES = 1.37;
/**
 * Her head next to her face. The sample has a tall skull, and hair over it makes a wall of a forehead: on a sheet, from her eyes to the
 * top of her hair there are 1.95 times what there is between her pupils. `high`: what is left of the height above her brows; `wide`: of
 * the width of her hair; `size`: of her whole head, that of the sample being a sixth and a half of her height and that of a grown woman on a sheet
 * less; `full`: how far her hair stands off at her cheeks, in metres, and `under` which height it begins to: on a sheet it is half as wide again as her face or more, and
 * hair that lies on the skull is a wig. Moves a mesh by its name, a point, and the ball that keeps hair out of her head.
 */
export function crown({ high, wide, size = 1, full: volume = 0, under = 1.480 }) {
  const SKULL = [0, 1.318, -0.02];
  const from = { Face: [1.395, 1.43], Hair: [1.12, 1.25], Body: [1.33, 1.37] };
  const point = ([x, y, z], [low, full] = from.Hair) => {
    const up = max(0, y - EYES - 0.015), hair = from.Hair[0] === low;
    // It is widest at her jaw and lies down again on her shoulders; what frames her face stays where it is.
    const off = hair ? volume * smooth(under, under - 0.135, y) * lerp(0.30, 1, smooth(0.95, 1.24, y)) : 0;
    x += sign(x) * off * smooth(0.040, 0.085, abs(x)) * smooth(0.048, -0.004, z);
    z -= off * 0.45 * smooth(-0.055, -0.130, z);
    const less = 1 - (1 - size) * (hair ? smooth(1.16, 1.30, y) : smooth(1.262, 1.300, y));
    return [x * (1 - (1 - wide) * smooth(low, full, y)), y - (1 - high) * up * smooth(0, 0.045, up), z].map((v, k) => SKULL[k] + (v - SKULL[k]) * less);
  };
  return { point, parts: (name, parts) => parts.map((p) => ({
    ...p, pos: p.pos.map((q) => point(q, from[name])),
    ...(p.targets && { targets: p.targets.map((t) => ({ ...t, pos: t.pos.map((q) => q.map((v) => v * size)) })) }),
  })) };
}

/** Where her breasts meet, on the picture of her skin (2048 wide): a soft shade that opens upwards, and a line that ends in a point. */
export const cleavage = (shade, line) => `<filter id="between" x="-1" y="-1" width="3" height="3"><feGaussianBlur stdDeviation="7"/></filter>
    <path d="M1004 308Q944 266 822 256Q939 251 1004 308ZM1044 308Q1104 266 1226 256Q1109 251 1044 308Z" fill="${shade}" fill-opacity=".74"/>
    <path d="M1008 321Q1024 332 1040 321Q1024 340 1008 321Z" fill="${line}" fill-opacity=".48"/>
    <path d="M1024 376Q1012 450 988 512Q1010 560 1011 620H1037Q1038 560 1060 512Q1036 450 1024 376Z" fill="${shade}" fill-opacity=".62" filter="url(#between)"/>
    <path d="M1024 396Q1028 480 1027.500 620H1020.500Q1020 480 1024 396Z" fill="${line}" fill-opacity=".85"/>`;
