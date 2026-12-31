const { sin, max, min, PI } = Math, mix = (a, b, k) => a + (b - a) * k;
/** How many links the cat's tail has. */
export const ELOS = 6;

/**
 * How each bone of a familiar turns, moves and is sized this moment: the same numbers as `Familiar.pose`, in `blood-pet/rika/familiar.blood`.
 * `t`: its clock; `still`: 0 in flight, 1 where it sits; `asleep` and `shut`, 0 to 1; `side`: where it turns to, -1 to 1; `lean`: how flight tips it;
 * `gaze`: where its eyes go; `drag`: how each link of the tail is left behind, sideways and up.
 */
export function posar(kind, { t, still, asleep, shut, side, lean, gaze, drag }) {
  const awake = 1 - asleep, fly = 1 - still, out = {}, put = (bone, x, y = 0, z = 0, more) => { out[bone] = { turn: [x, y, z], ...more }; };
  const breath = sin(t * mix(2.2, 1.3, asleep)), flick = (k) => max(sin(t * 0.9 + k) - 0.93, 0) * 14, sides = [['L', 1], ['R', -1]];
  const swell = 1 + 0.012 * breath;
  for (const [s] of sides) {
    out[`eye_${s}`] = { size: [1, max(1 - shut, 0.02), 1], move: [0, 0, -0.012 * max(shut * 4 - 3, 0)] }; out[`pupil_${s}`] = { move: [gaze[0] * 0.0022, gaze[1] * 0.0022, 0] };
    const lid = min(max(shut * 4 - 3, 0), 1); out[`lid_${s}`] = { size: [lid, lid, lid] };
  }
  if (kind === 'cat') {
    put('body', 0.10 * fly + 1.12 * asleep + 0.02 * breath * fly, side * mix(0.62, 0.16, asleep), -lean + 0.03 * sin(t * 1.7) * fly, { size: [swell, 1, swell] });
    put('head', -0.06 * fly - 0.94 * asleep + 0.025 * breath, side * 0.22 * awake + gaze[0] * 0.12, lean * 0.6 + 0.05 * sin(t * 0.8) * awake + 0.16 * asleep);
    for (const [s, k] of sides) {
      const f = flick(k) * awake;
      put(`ear_${s}`, 0.12 * asleep - 0.05 * fly, 0, k * (-0.10 * asleep - 0.05 * sin(t * 2.1 + k) * fly - 0.12 * f)); put(`tip_${s}`, -0.10 * fly - 0.08 * sin(t * 2.1 + k - 0.8) * fly - 0.25 * asleep, 0, k * (-0.18 * asleep - 0.22 * f));
      put(`arm_${s}`, mix(mix(-0.35 + 0.22 * sin(t * 2.6 + k * 0.9), -0.12, still), -1.35, asleep), 0, k * mix(mix(0.42 + 0.14 * sin(t * 2.6 + k), -0.12, still), 0.25, asleep));
      put(`leg_${s}`, mix(mix(0.42 + 0.16 * sin(t * 2.1 + k * 1.3), -1.15, still), 0.25, asleep), 0, k * mix(mix(0.05, 0.2, still), 0.35, asleep));
    }
    put('charm', 0.10 * fly - 0.75 * asleep + 0.05 * sin(t * 2.3), 0, lean * 0.7);
    // It leaves the body to one side and winds up like a question mark; asleep it hangs over her.
    const way = side < 0 ? -1 : 1;
    for (let i = 0; i < ELOS; i += 1) {
      const wave = sin(t * mix(2.0, 0.9, still) - i * 0.75) * mix(0.15, 0.07, still);
      const [x, y] = [mix(mix([0.0, 0.40, 0.48, 0.42, 0.2, -0.3][i], [0.25, 0.06, 0.04, 0.04, 0.06, 0.3][i], still), [-1.35, -0.85, -0.35, 0, 0.05, 0.1][i], asleep), mix(mix([0.95, 0.35, 0.05, -0.05, -0.10, -0.1][i], [0.70, 0.80, 0.78, 0.72, 0.62, 0.45][i], still), [0.5, 0.2, 0, 0, 0, 0][i], asleep)];
      put(`tail_${i + 1}`, x + wave * 0.8 + drag[i][1], way * y + wave + drag[i][0], 0);
    }
    return out;
  }
  const beat = t * 13, flap = sin(beat) * fly + 0.05 * sin(t * 1.3) * still, late = sin(beat - 0.9) * fly;
  put('body', 0.14 * fly - 0.05 * still + 0.12 * asleep + 0.02 * breath, side * mix(0.5, 0.14, asleep), -lean + 0.05 * sin(t * 1.1) * mix(1, 0.4, still) + 0.10 * asleep, { size: [swell, 2 - swell, swell] });
  for (const [s, k] of sides) {
    const f = flick(k * 2) * awake;
    put(`ear_${s}`, 0.1 * asleep, 0, k * (-0.08 * sin(beat - 1) * fly * 0.5 - 0.35 * asleep - 0.15 * f)); put(`tip_${s}`, -0.2 * asleep, 0, k * (-0.06 * late - 0.3 * asleep - 0.25 * f));
    put(`leg_${s}`, 0.35 * fly + 0.1 * sin(t * 3 + k) * fly - 0.5 * still, 0, 0);
    // Open, it beats from the shoulder and the tips come after; folded, the fingers close along the arm and the wing wraps around it.
    put(`arm_${s}`, 0.1 * late, k * mix(-0.06 - 0.16 * late, -0.4, still), k * mix(0.06 + 0.55 * flap, -1.35, still)); put(`hand_${s}`, 0, k * mix(-0.1 * late, 0, still), k * mix(0.22 * late, 2.35, still));
    [-2.0, -1.64, -1.28].forEach((close, i) => put(`finger${i + 1}_${s}`, 0, k * mix(-0.12 * late, 0, still), k * mix(0.10 * sin(beat - 1.4 - i * 0.2) * fly, close, still)));
  }
  put('charm', 0.12 * fly + 0.06 * sin(t * 2.3), 0, lean * 0.8 + 0.08 * sin(t * 2.9) * fly);
  return out;
}

/** In flight, at rest and asleep, as they are when nothing changes. */
export const parado = (como, t) => ({ t, still: como === 'flies' ? 0 : 1, asleep: como === 'sleeps' ? 1 : 0, shut: como === 'sleeps' ? 1 : 0, side: 0.3, lean: 0, gaze: [0, 0], drag: Array.from({ length: ELOS }, () => [0, 0]) });
