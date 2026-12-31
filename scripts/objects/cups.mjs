// The measurements of the two teacups, in metres. A cup's origin is where her thumb and finger pinch its handle: +y up, +x towards its middle,
// so that both cups are held by the same hand.

/** `solid`: the wall, turned about the middle, as [radius, height] from under the foot out, over the lip and back in. `handle`: its middle line. */
export const CUPS = {
  // A fine porcelain cup, tulip shaped, on a small foot ring.
  cup: {
    ax: 0.052, rim: 0.013, mouth: 0.042, tube: 0.0031, tea: 0.0035,
    solid: [[0, -0.0385], [0.017, -0.0385], [0.0185, -0.04], [0.0215, -0.04], [0.021, -0.0375], [0.0195, -0.035], [0.0225, -0.0332], [0.0302, -0.0292], [0.0357, -0.022], [0.038, -0.012], [0.0388, -0.002], [0.0402, 0.006], [0.0425, 0.012], [0.042, 0.013], [0.0408, 0.0128], [0.039, 0.008], [0.037, -0.002], [0.036, -0.012], [0.0338, -0.0208], [0.028, -0.0282], [0.018, -0.0325], [0, -0.0335]],
    handle: [[0.0145, 0.0004], [0.007, 0.0009], [-0.001, 0.0001], [-0.009, -0.0022], [-0.0128, -0.009], [-0.0103, -0.0168], [-0.0015, -0.022], [0.0185, -0.0228]],
  },
  // A low wide black bowl on a silver foot.
  blood_cup: {
    ax: 0.052, rim: 0.013, mouth: 0.044, tube: 0.0031, tea: 0.003,
    solid: [[0, -0.04], [0.0225, -0.04], [0.023, -0.0382], [0.0135, -0.0352], [0.0068, -0.0312], [0.0056, -0.0252], [0.011, -0.0214], [0.027, -0.017], [0.0385, -0.0085], [0.0432, 0.002], [0.0445, 0.012], [0.044, 0.013], [0.0428, 0.0128], [0.0408, 0.003], [0.036, -0.0065], [0.026, -0.0132], [0, -0.0165]],
    handle: [[0.0125, 0.0006], [0.0062, 0.001], [-0.001, 0.0001], [-0.0135, -0.0012], [-0.0105, -0.0072], [-0.0045, -0.012], [0.006, -0.0165], [0.0215, -0.0158]],
  },
};

/** A smooth line through the points of a handle. */
export const smoothed = (points, by = 5) => Array.from({ length: (points.length - 1) * by + 1 }, (_, i) => {
  const at = i / by, k = Math.min(points.length - 2, Math.floor(at)), f = at - k, [a, b, c, d] = [-1, 0, 1, 2].map((o) => points[Math.max(0, Math.min(points.length - 1, k + o))]);
  return b.map((v, j) => 0.5 * (2 * v + (c[j] - a[j]) * f + (2 * a[j] - 5 * v + 4 * c[j] - d[j]) * f * f + (3 * v - a[j] - 3 * c[j] + d[j]) * f ** 3));
});
