// Things she holds and the little signs around her, drawn as light: flat outlines in metres, facing +z.
// Each shape is a list of strokes: ["fill", colour, alpha, points] or ["line", colour, alpha, width, closed, points].
const { PI, sin, cos } = Math, round = (n) => Math.round(n * 1e4) / 1e4;
const ICE = "#8fe9ff", WHITE = "#ffffff", AMBER = "#ffb757", PINK = "#ff7fb4", RED = "#ff6a6a", LEAF = "#7fe3b3", INK = "#0a2a3f", VIOLET = "#a48cff";
const at = (points, x = 0, y = 0, k = 1) => points.map(([a, b]) => [round(a * k + x), round(b * k + y)]);
const arc = (r, from = 0, to = 360, n = 24, ry = r) => Array.from({ length: n + (to - from < 360 ? 1 : 0) }, (_, i) => { const a = ((from + ((to - from) * i) / n) * PI) / 180; return [round(r * cos(a)), round(ry * sin(a))]; });
const box = (w, h, r = 0.012) => [[1, 1, 0], [-1, 1, 90], [-1, -1, 180], [1, -1, 270]].flatMap(([x, y, a]) => at(arc(r, a, a + 90, 4), x * (w / 2 - r), y * (h / 2 - r)));
const fill = (c, a, p) => ["fill", c, a, p], line = (c, a, w, p, closed = false) => ["line", c, a, w, closed, p], row = (x, y, w, c = ICE, a = 0.8, t = 0.004) => line(c, a, t, [[x, y], [round(x + w), y]]);
const sign = (c, p, more = []) => [fill(c, 0.96, p), line(WHITE, 0.95, 0.006, p, true), ...more];
const pane = (w, h, tint = 0.2) => [fill("#1c7fb4", tint, box(w, h)), line(ICE, 0.95, 0.005, box(w, h), true)];
const star = (r, inner, n) => Array.from({ length: n * 2 }, (_, i) => { const a = (i / n) * PI + PI / 2, k = i % 2 ? inner : r; return [round(k * cos(a)), round(k * sin(a))]; });
const heart = (k) => Array.from({ length: 28 }, (_, i) => { const t = (i / 28) * 2 * PI; return [round((16 * sin(t) ** 3 * k) / 17), round(((13 * cos(t) - 5 * cos(2 * t) - 2 * cos(3 * t) - cos(4 * t) + 2.5) * k) / 17)]; });
const drop = (k) => [[0, 1.5 * k], ...arc(0.72 * k, 40, -220, 16).map(([x, y]) => [x, round(y - 0.1 * k)])];

// Ice: see-through facets, each half of a blade in its own shade, with bright edges.
const PALE = "#d9f6ff", CLEAR = "#8fdcff", DEEP = "#3d9fe0", turned = (p, a) => { const c = cos((a * PI) / 180), k = sin((a * PI) / 180); return p.map(([x, y]) => [round(x * c - y * k), round(x * k + y * c)]); };
const flip = (p) => p.map(([x, y]) => [-x, y]);
/** A blade from its left half, listed from the tip down along the edge; the middle line is x = 0. */
const blade = (half, more = []) => { const whole = [...half, ...flip(half).reverse()], [tip, foot] = [half[0], half.at(-1)]; return [fill(PALE, 0.72, [...half, [0, foot[1]]]), fill(CLEAR, 0.5, [...flip(half), [0, foot[1]]]), ...more, line(WHITE, 0.85, 0.003, [tip, [0, foot[1]]]), line(PALE, 0.95, 0.0035, whole, true)]; };
const prism = (w, h, x = 0, a = 0) => { const L = [[-w, 0], [-w, h - w * 1.6], [0, h], [0, 0]], M = [[0, 0], [0, h], [w * 0.45, h - w * 0.7], [w * 0.45, 0]], R = [[w * 0.45, 0], [w * 0.45, h - w * 0.7], [w, h - w * 1.9], [w, 0]], put = (q) => at(turned(q, a), x, 0); return [fill(CLEAR, 0.6, put(L)), fill(PALE, 0.78, put(M)), fill(DEEP, 0.6, put(R)), line(WHITE, 0.9, 0.0026, put([[-w, 0], [-w, h - w * 1.6], [0, h], [w, h - w * 1.9], [w, 0]]))]; };
const petal = (len, w, a) => [fill(PALE, 0.8, turned([[0, 0.006], [-w, len * 0.55], [0, len]], a)), fill(CLEAR, 0.6, turned([[0, 0.006], [w, len * 0.55], [0, len]], a)), line(WHITE, 0.9, 0.002, turned([[0, 0.006], [-w, len * 0.55], [0, len], [w, len * 0.55]], a), true)];
const branch = (r, t) => [0, 60, 120, 180, 240, 300].flatMap((a) => [line(WHITE, 0.95, t, turned([[0, 0], [0, r]], a)), ...[0.45, 0.72].flatMap((k) => [-1, 1].map((d) => line(PALE, 0.9, t * 0.8, turned([[0, r * k], [d * r * 0.24, r * (k + 0.2)]], a))))]);
/** Letters of our own for the seal: a stem with ticks, never a real alphabet. */
const RUNES = [[[[0, -1], [0, 1]], [[0, 0.5], [0.6, 1]], [[0, -0.2], [-0.6, 0.3]]], [[[-0.5, -1], [0, 1], [0.5, -1]], [[-0.25, 0], [0.7, 0]]], [[[0, -1], [0, 1]], [[-0.6, 0.6], [0, 0.1], [0.6, 0.6]]], [[[-0.5, 1], [0.5, 0.2], [-0.5, -0.3], [0.4, -1]]], [[[0, 1], [0.6, 0], [0, -1], [-0.6, 0], [0, 1]], [[0, -0.3], [0, 0.3]]], [[[-0.5, -1], [-0.5, 1], [0.5, 0.3]], [[-0.5, 0], [0.5, -0.7]]]];
const ring = (r, a, t) => line(PALE, a, t, arc(r, 0, 360, 56), true);

export const SHAPES = {
  screen: [...pane(0.4, 0.25, 0.3), row(-0.17, 0.085, 0.13, WHITE, 0.95, 0.007), ...[0.045, 0.015, -0.015, -0.045].map((y, i) => row(-0.17, y, [0.2, 0.15, 0.18, 0.11][i])), row(-0.17, -0.085, 0.08, AMBER, 0.95, 0.007), fill(ICE, 0.5, at(box(0.1, 0.12, 0.008), 0.125, 0.01))],
  chart: [...pane(0.42, 0.28, 0.3), row(-0.18, 0.105, 0.12, WHITE, 0.95, 0.007), ...[0.05, 0.075, 0.065, 0.11, 0.15].map((h, i) => fill(i === 4 ? AMBER : ICE, i === 4 ? 0.95 : 0.6, [[-0.17 + i * 0.075, -0.11], [-0.12 + i * 0.075, -0.11], [-0.12 + i * 0.075, h - 0.11], [-0.17 + i * 0.075, h - 0.11]].map((p) => p.map(round)))), line(WHITE, 0.95, 0.006, [[-0.145, -0.03], [-0.07, 0.0], [0.005, -0.01], [0.08, 0.035], [0.155, 0.075]])],
  tablet: [...pane(0.17, 0.23, 0.38), row(-0.06, 0.08, 0.07, WHITE, 0.95, 0.006), ...[0.05, 0.028, 0.006, -0.016, -0.038, -0.06].map((y, i) => row(-0.06, y, [0.12, 0.1, 0.12, 0.07, 0.11, 0.09][i], ICE, 0.75, 0.0035))],
  note: [fill("#f6fbff", 0.94, box(0.15, 0.19, 0.008)), line(ICE, 0.9, 0.004, box(0.15, 0.19, 0.008), true), ...[0.055, 0.03, 0.005, -0.02, -0.045].map((y, i) => row(-0.055, y, [0.11, 0.09, 0.11, 0.06, 0.1][i], "#2f8fc4", 0.8, 0.0035)), row(-0.03, 0.095, 0.06, AMBER, 1, 0.012)],
  pen: [line(AMBER, 1, 0.012, [[0, 0.02], [0, 0.13]]), line(WHITE, 1, 0.007, [[0, 0], [0, 0.02]])],
  lens: [fill(ICE, 0.22, arc(0.062)), line(WHITE, 0.98, 0.01, arc(0.062), true), line(WHITE, 0.6, 0.005, arc(0.046, 110, 160, 8)), line(AMBER, 1, 0.016, [[0, -0.068], [0, -0.16]])],
  gift: [fill(PINK, 0.92, at(box(0.24, 0.17, 0.01), 0, -0.02)), fill("#ff9cc7", 0.96, at(box(0.27, 0.05, 0.008), 0, 0.075)), line(WHITE, 0.95, 0.018, [[0, 0.1], [0, -0.1]]), line(WHITE, 0.95, 0.01, at(arc(0.034, 0, 360, 16, 0.022), -0.036, 0.122), true), line(WHITE, 0.95, 0.01, at(arc(0.034, 0, 360, 16, 0.022), 0.036, 0.122), true)],
  crate: [fill("#c98a4b", 0.96, box(0.3, 0.22, 0.01)), line("#ffdba8", 0.95, 0.007, box(0.3, 0.22, 0.01), true), fill("#ffdba8", 0.85, at(box(0.07, 0.22, 0.002), 0, 0)), row(-0.12, -0.075, 0.06, INK, 0.7, 0.006), row(-0.12, -0.055, 0.04, INK, 0.7, 0.006)],
  dial: [fill("#0d3a57", 0.75, arc(0.06)), line(ICE, 1, 0.006, arc(0.06), true), ...[0, 90, 180, 270].map((a) => line(WHITE, 0.9, 0.005, [arc(0.05, a, a + 1, 1)[0], arc(0.042, a, a + 1, 1)[0]])), line(WHITE, 1, 0.007, [[0, 0], [0.018, 0.022]]), line(AMBER, 1, 0.005, [[0, 0], [-0.006, 0.042]])],
  phone: [fill("#0d3a57", 0.96, box(0.072, 0.145, 0.012)), line(ICE, 1, 0.006, box(0.072, 0.145, 0.012), true), fill(ICE, 0.55, box(0.054, 0.105, 0.004))],
  waves: [18, 28, 38].map((r, i) => line(ICE, 0.95 - i * 0.22, 0.006, arc(r * 0.0025, 132, 228, 10))),
  headphones: [line("#eaf8ff", 1, 0.017, arc(0.118, 8, 172, 22, 0.132)), ...[-1, 1].flatMap((s) => [fill(VIOLET, 1, at(arc(0.026, 0, 360, 16, 0.041), s * 0.119, 0.0)), line(ICE, 1, 0.007, at(arc(0.026, 0, 360, 16, 0.041), s * 0.119, 0.0), true)])],
  keys: [...pane(0.36, 0.13, 0.32), ...[0.036, 0.008, -0.02].flatMap((y, r) => Array.from({ length: 9 }, (_, i) => fill(i === 8 && r === 2 ? AMBER : ICE, 0.62, at(box(0.026, 0.017, 0.003), -0.145 + i * 0.036 + r * 0.002, y)))), row(-0.07, -0.046, 0.14, ICE, 0.7, 0.012)],
  card: [fill("#0f4a6d", 0.92, box(0.19, 0.12, 0.012)), line(ICE, 1, 0.006, box(0.19, 0.12, 0.012), true), row(-0.07, 0.028, 0.1, WHITE, 0.95, 0.008), row(-0.07, 0.0, 0.14), row(-0.07, -0.032, 0.05, AMBER, 1, 0.014)],
  cup: [fill("#f6fbff", 0.98, [[-0.042, 0.04], [0.042, 0.04], [0.036, -0.03], [0.022, -0.045], [-0.022, -0.045], [-0.036, -0.03]]), line(ICE, 1, 0.005, [[-0.042, 0.04], [0.042, 0.04], [0.036, -0.03], [0.022, -0.045], [-0.022, -0.045], [-0.036, -0.03]], true), line("#f6fbff", 1, 0.009, at(arc(0.02, -90, 90, 8), 0.04, 0.0)), fill(PINK, 0.95, heart(0.016))],
  steam: [-0.016, 0.014].map((x, i) => line(WHITE, 0.6, 0.006, Array.from({ length: 9 }, (_, k) => [round(x + 0.008 * sin(k * 0.9 + i)), round(k * 0.009)]))),
  tick: [line(LEAF, 1, 0.026, [[-0.055, 0.0], [-0.015, -0.045], [0.065, 0.055]])],
  heart: sign(PINK, heart(0.055), [line(WHITE, 0.8, 0.007, [[-0.03, 0.018], [-0.024, 0.03], [-0.012, 0.034]])]),
  star: sign(AMBER, star(0.055, 0.025, 5)),
  sparkle: [fill(WHITE, 0.98, star(0.06, 0.013, 4)), line(ICE, 0.85, 0.004, star(0.06, 0.013, 4), true)],
  coin: sign(AMBER, arc(0.045), [line("#fff1cf", 0.95, 0.005, arc(0.033), true), line("#7a4a00", 0.95, 0.008, [[0.012, 0.012], [0, 0.018], [-0.012, 0.01], [0.012, -0.01], [0, -0.018], [-0.012, -0.012]])]),
  music: [line(ICE, 1, 0.01, [[-0.02, -0.03], [-0.02, 0.05], [0.04, 0.062], [0.04, -0.018]]), line(ICE, 1, 0.016, [[-0.02, 0.045], [0.04, 0.057]]), fill(ICE, 1, at(arc(0.018, 0, 360, 14, 0.013), -0.036, -0.032)), fill(ICE, 1, at(arc(0.018, 0, 360, 14, 0.013), 0.024, -0.02))],
  bulb: [fill(AMBER, 0.96, at(arc(0.05, -60, 240, 20), 0, 0.02)), line(WHITE, 0.95, 0.006, at(arc(0.05, -60, 240, 20), 0, 0.02), true), row(-0.02, -0.036, 0.04, WHITE, 1, 0.01), row(-0.014, -0.05, 0.028, WHITE, 1, 0.01), ...[20, 55, 90, 125, 160].map((a) => line(AMBER, 0.95, 0.008, at([arc(0.07, a, a + 1, 1)[0], arc(0.092, a, a + 1, 1)[0]], 0, 0.02)))],
  drop: [fill(ICE, 0.95, drop(0.032)), line(WHITE, 0.95, 0.005, drop(0.032), true)],
  tear: [fill(ICE, 0.95, drop(0.014)), line(WHITE, 0.95, 0.003, drop(0.014), true)],
  bang: [fill(AMBER, 1, [[-0.017, 0.075], [0.017, 0.075], [0.009, -0.01], [-0.009, -0.01]]), fill(AMBER, 1, at(arc(0.014), 0, -0.036))],
  ask: [line(ICE, 1, 0.018, [...at(arc(0.03, 170, -40, 12), 0, 0.04), [0, 0.0], [0, -0.012]]), fill(ICE, 1, at(arc(0.0125), 0, -0.042))],
  vein: [0, 90, 180, 270].map((a) => { const c = cos((a * PI) / 180), s = sin((a * PI) / 180); return line(RED, 1, 0.011, [[0.012, 0.045], [0.014, 0.014], [0.045, 0.012]].map(([x, y]) => [round(x * c - y * s), round(x * s + y * c)])); }),
  gloom: [-0.05, -0.025, 0, 0.025, 0.05].map((x, i) => line("#7f9dff", 0.85, 0.006, [[x, 0.05], [x, [-0.02, -0.045, -0.03, -0.05, -0.015][i]]])),
  puff: [[0, 0, 0.03], [0.034, 0.012, 0.024], [0.06, 0.03, 0.017]].flatMap(([x, y, r]) => [fill(WHITE, 0.6, at(arc(r, 0, 360, 16), x, y))]),
  snooze: [[0, 0, 1], [0.055, 0.05, 0.75], [0.1, 0.1, 0.55]].map(([x, y, k]) => line(ICE, 1, round(0.011 * k), at([[-0.024, 0.026], [0.024, 0.026], [-0.024, -0.026], [0.024, -0.026]], x, y, k))),
  burst: Array.from({ length: 9 }, (_, i) => i * 40).map((a, i) => line(i % 2 ? AMBER : WHITE, 0.95, 0.009, [arc(0.05, a, a + 1, 1)[0], arc(i % 2 ? 0.085 : 0.11, a, a + 1, 1)[0]])),
  dots: [-0.03, 0, 0.03].map((x) => fill(ICE, 1, at(arc(0.0105, 0, 360, 12), x, 0))),
  mark: [line(WHITE, 1, 0.013, [[0, -0.03], [0, 0.03]])],
  ice_sword: [line(DEEP, 0.95, 0.012, [[0, 0.02], [0, -0.075]]), ...blade([[0, 0.37], [-0.019, 0.325], [-0.0155, 0.035]]), fill(DEEP, 0.85, [[-0.06, 0.036], [0, 0.052], [0.06, 0.036], [0, 0.012]]), line(WHITE, 0.95, 0.003, [[-0.06, 0.036], [0, 0.052], [0.06, 0.036], [0, 0.012]], true), fill(PALE, 0.95, at([[0, 0.013], [0.01, 0], [0, -0.013], [-0.01, 0]], 0, -0.082))],
  ice_spear: [line(CLEAR, 0.9, 0.009, [[0, -0.34], [0, 0.2]]), line(WHITE, 0.8, 0.003, [[-0.002, -0.34], [-0.002, 0.2]]), ...blade([[0, 0.38], [-0.024, 0.27], [-0.011, 0.19]]), ...[1, -1].map((d) => fill(CLEAR, 0.75, [[0, 0.19], [d * 0.05, 0.225], [d * 0.022, 0.175]]))],
  ice_axe: [line(CLEAR, 0.9, 0.011, [[0, -0.26], [0, 0.17]]), fill(PALE, 0.76, [[0.004, 0.15], [0.075, 0.185], [0.095, 0.09], [0.004, 0.085]]), fill(CLEAR, 0.6, [[0.004, 0.085], [0.095, 0.09], [0.07, 0.005], [0.004, 0.05]]), line(WHITE, 0.95, 0.004, [[0.004, 0.15], [0.075, 0.185], [0.095, 0.09], [0.07, 0.005], [0.004, 0.05]]), fill(DEEP, 0.75, [[-0.004, 0.13], [-0.055, 0.1], [-0.004, 0.075]])],
  ice_shard: blade([[0, 0.15], [-0.017, 0.03], [0, -0.05]]),
  ice_lance: [...blade([[0, 0.5], [-0.04, 0.12], [-0.024, 0.03], [0, -0.42]], [fill(DEEP, 0.35, [[0, 0.12], [0.04, 0.12], [0.024, 0.03], [0, -0.42]])]), line(WHITE, 0.8, 0.003, [[-0.04, 0.12], [0, 0.08], [0.04, 0.12]]), ...[1, -1].flatMap((d) => [fill(PALE, 0.75, [[d * 0.02, 0.05], [d * 0.1, 0.13], [d * 0.045, 0.0]]), line(WHITE, 0.9, 0.003, [[d * 0.02, 0.05], [d * 0.1, 0.13], [d * 0.045, 0.0]], true)])],
  ice_crystal: [...prism(0.017, 0.1, -0.02, 27), ...prism(0.016, 0.092, 0.022, -29), ...prism(0.024, 0.16)],
  ice_flower: [...[0, 60, 120, 180, 240, 300].flatMap((a) => petal(0.085, 0.024, a)), ...[30, 90, 150, 210, 270, 330].flatMap((a) => petal(0.054, 0.016, a)), fill(WHITE, 1, arc(0.0085, 0, 360, 10))],
  ice_flake: [...branch(0.075, 0.0055), line(PALE, 0.9, 0.004, arc(0.02, 0, 360, 6), true)],
  ice_seal: [ring(0.5, 1, 0.0075), ring(0.472, 0.8, 0.004), ring(0.375, 0.9, 0.005), line(CLEAR, 0.9, 0.005, turned(arc(0.375, 0, 360, 3), 90), true), line(CLEAR, 0.9, 0.005, turned(arc(0.375, 0, 360, 3), -90), true), ring(0.13, 0.7, 0.003), ...at([[0, 0]]).flatMap(() => branch(0.12, 0.004)), ...Array.from({ length: 12 }, (_, i) => i).flatMap((i) => RUNES[i % 6].map((stroke) => line(WHITE, 1, 0.006, turned(at(stroke, 0, 0.424, 0.03), i * 30 + 15))))],
  ice_ledge: [fill(PALE, 0.7, [[-0.3, 0], [0.3, 0], [0.285, -0.032], [-0.285, -0.032]]), fill(CLEAR, 0.6, [[-0.285, -0.03], [0.285, -0.03], [0.27, -0.05], [-0.27, -0.05]]), ...[[-0.25, 0.05], [-0.205, 0.085], [-0.15, 0.04], [-0.03, 0.055], [0.02, 0.035], [0.14, 0.05], [0.19, 0.095], [0.245, 0.045]].flatMap(([x, h]) => [fill(PALE, 0.7, [[x - 0.013, -0.048], [x, -0.048], [x, -0.048 - h]]), fill(CLEAR, 0.6, [[x, -0.048], [x + 0.013, -0.048], [x, -0.048 - h]])]), line(WHITE, 0.95, 0.004, [[-0.3, 0], [0.3, 0]])],
  spirit: [...[0.058, 0.049, 0.041, 0.034, 0.027, 0.021, 0.016].map((r, i) => fill(i < 3 ? CLEAR : PALE, 0.05 + i * 0.022, arc(r, 0, 360, 18))), fill(WHITE, 1, arc(0.0095, 0, 360, 12))],
};
