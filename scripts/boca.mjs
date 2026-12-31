// Her mouth, drawn on her face as anime draws it. The lips of the sample part like a slot in a mask, and their edge pulls the cheeks along; so hers stay
// shut under a drawing of their own: a dark hollow with teeth and tongue, one line around it, and a lip below. Lengths in mm, heights from 1.3 m.
import { add, clamp, lerp, smooth, sub, svg } from "./pano.mjs";

const { PI, sin, abs, hypot, floor, min, max } = Math;
/** Each shape of the sample as she does it: how much wider to each side, how far the corners and the middle rise, and how far it opens. */
const SHAPES = {
  Joy: [0.4, 2.0, 0.4, 12.5], Surprised: [-7.0, -2.6, 2.4, 11.5], Sorrow: [-3.0, -3.4, 0.8, 3.5], Angry: [-1.6, -4.6, 0.9, 0], Fun: [1.2, 1.7, -0.7, 0],
  A: [-3.6, -0.6, 0.8, 10.5], I: [-0.6, 0.3, 0.3, 3.6], U: [-8.2, -2.4, 1.0, 3.6], E: [-2.0, 0.2, 0.5, 6.0], O: [-7.0, -2.6, 1.8, 8.8],
  Up: [0, 1.4, 1.4, 0], Down: [0, -1.4, -1.4, 0], Small: [-5.4, -1.6, 0, 0], Large: [4.5, 0.8, 0, 0], Close: [-1.0, -1.6, 0.5, 0],
};
const shapeOf = (name) => { const [, group, key] = name.match(/^Fcl_(MTH|ALL)_(\w+)$/) ?? []; return group && SHAPES[key]; };
const COLUMNS = 28, ROWS = 8;
/** The picture: the hollow above, and below it her ink and her lip. */
const [HOLLOW, SPARE] = [0.8, 0.9];

/** Shuts the lips of `skin` for good: no shape opens them, and only her chin goes down with an open mouth. `ways`: its upper and its lower lip. */
export function shutLips(skin, [upper, lower], key) {
  const twins = new Map();
  skin.pos.forEach((_, v) => { const k = key(v); twins.set(k, [...(twins.get(k) ?? []), v]); });
  const high = (x) => { const i = clamp(upper.findIndex((v) => skin.pos[v][0] >= x), 1, upper.length - 1), [a, b] = [skin.pos[upper[i - 1]], skin.pos[upper[i]]], t = clamp((x - a[0]) / (b[0] - a[0] || 1)); return [lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; };
  // The lower one goes a little under the upper one, so that nothing shows between them.
  for (const [v, p] of lower.slice(1, -1).map((v) => { const [y, z] = high(skin.pos[v][0]); return [v, [skin.pos[v][0], y + 0.0004, z - 0.0003]]; })) for (const twin of twins.get(key(v))) skin.pos[twin] = p;
  skin.targets.forEach((t, k) => {
    const name = skin.targetNames[k];
    if (!/^Fcl_(MTH|ALL)_/.test(name)) return;
    const opens = shapeOf(name)?.[3] ?? 0;
    t.pos = t.pos.map((d, v) => {
      const [x, y] = [skin.pos[v][0] * 1000, (skin.pos[v][1] - 1.3) * 1000];
      const mine = name.startsWith("Fcl_MTH") ? 1 : smooth(44, 32, y), chin = smooth(12, -6, y) * smooth(-44, -16, y) * smooth(52, 12, abs(x)) * smooth(0.0, 0.035, skin.pos[v][2]);
      return add(d.map((q) => q * (1 - mine)), [0, (-0.24 * opens * chin) / 1000, 0]);
    });
    t.nor = t.nor.map((d, v) => { const mine = name.startsWith("Fcl_MTH") ? 1 : smooth(44, 32, (skin.pos[v][1] - 1.3) * 1000); return d.map((q) => q * (1 - mine)); });
  });
}

/** The drawing, as a part of her face. `on(x, y)`: how far ahead her skin is; `line`: how thick her ink is and the line of her calm lips; `bone`: what carries it. */
export function mouthOn(names, on, { thick, strokes, lip }, bone) {
  const calm = [...strokes[0], ...strokes[1]], wide = calm.at(-1)[0];
  const rest = (x) => { const i = clamp(calm.findIndex(([q]) => q >= x), 1, calm.length - 1), [a, b] = [calm[i - 1], calm[i]]; return lerp(a[1], b[1], smooth(0, 1, (x - a[0]) / (b[0] - a[0]))); };
  // Closer together towards the corners, where it turns.
  const across = Array.from({ length: COLUMNS + 1 }, (_, c) => sin((PI / 2) * ((2 * c) / COLUMNS - 1)));
  /** Every point of it in one shape: the sheet, the line above, the line below and the lip. */
  const drawn = ([wider, corners, middle, opens]) => {
    const top = across.map((X) => [(wide + wider) * X, rest(wide * X) + corners * X * X + middle * (1 - X * X)]);
    const low = top.map(([x, y], c) => [x, y - opens * (1 - across[c] ** 2) ** 0.62]);
    const out = [];
    for (let r = 0; r <= ROWS; r++) for (let c = 0; c <= COLUMNS; c++) out.push([lerp(top[c][0], low[c][0], r / ROWS), lerp(top[c][1], low[c][1], r / ROWS), 1.5]);
    const taper = (c) => 0.5 * thick * max(0, 1 - across[c] ** 6) ** 0.7;
    top.forEach(([x, y], c) => out.push([x, y + taper(c), 1.9], [x, y - taper(c), 1.9]));
    // The line below lies in the one above until she opens it, and then goes around: outwards, whichever way it turns.
    low.forEach(([x, y], c) => {
      const [a, b] = [low[max(0, c - 1)], low[min(COLUMNS, c + 1)]], [dx, dy] = [b[0] - a[0], b[1] - a[1]], l = hypot(dx, dy) || 1, w = opens ? 0.72 * thick * smooth(0, 3, opens) * (c % COLUMNS ? 1 : 0.4) : 0;
      out.push([x - (dy / l) * w * -0.25, y - (dx / l) * w * -0.25, 1.9], [x + (dy / l) * w, y - (dx / l) * w, 1.9]);
    });
    if (lip) low.forEach(([x, y], c) => { const full = lip.high * (1 - 0.55 * smooth(0, 6, opens)) * (1 - across[c] ** 2); out.push([x * lip.wide, lerp(y, low[COLUMNS / 2][1], 0.15), 1.2], [x * lip.wide, y - full, 1.2]); });
    return out.map(([x, y, lift]) => [x / 1000, 1.3 + y / 1000, on(x / 1000, 1.3 + y / 1000) + lift / 1000]);
  };
  const pos = drawn([0, 0, 0, 0]), idx = [], sheet = (ROWS + 1) * (COLUMNS + 1);
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLUMNS; c++) { const i = r * (COLUMNS + 1) + c; idx.push(i, i + COLUMNS + 1, i + 1, i + 1, i + COLUMNS + 1, i + COLUMNS + 2); }
  for (let from = sheet; from < pos.length; from += 2 * (COLUMNS + 1)) for (let c = 0; c < COLUMNS; c++) { const i = from + c * 2; idx.push(i, i + 1, i + 2, i + 2, i + 1, i + 3); }
  const place = (i) => {
    if (i < sheet) return [(i % (COLUMNS + 1)) / COLUMNS, (floor(i / (COLUMNS + 1)) / ROWS) * HOLLOW * 0.995];
    const strip = floor((i - sheet) / (2 * (COLUMNS + 1))), at = (i - sheet) % (2 * (COLUMNS + 1));
    return strip < 2 ? [0.25, SPARE] : [0.52 + 0.46 * (floor(at / 2) / COLUMNS), 0.83 + 0.15 * (at % 2)];
  };
  return {
    pos, idx, nor: pos.map(() => [0, 0, 1]), uv: pos.map((_, i) => place(i)), skin: pos.map(() => bone), targetNames: names,
    targets: names.map((name) => { const shape = shapeOf(name), goal = shape && drawn(shape); return { pos: pos.map((p, i) => (goal ? sub(goal[i], p) : [0, 0, 0])), nor: pos.map(() => [0, 0, 0]) }; }),
  };
}

/** Its picture. */
export const drawMouth = ({ fangs, mouthLine: { lip } }) => svg(512, 320, `<rect width="512" height="320" fill="#6d2230"/><ellipse cx="256" cy="262" rx="190" ry="112" fill="#ee8e90"/><ellipse cx="256" cy="286" rx="130" ry="98" fill="#f6a6a4"/>
    <path d="M0 0H512Q430 50 256 54Q82 50 0 0Z" fill="#fffdfb"/>${fangs.map((x) => `<path d="M${x - 24} 30L${x} 104L${x + 24} 30Z" fill="#fffdfb"/>`).join("")}
    <rect y="256" width="256" height="64" fill="#3a1a20"/><rect x="256" y="256" width="256" height="64" fill="${lip?.colour ?? "#3a1a20"}"/>${lip ? `<ellipse cx="384" cy="291" rx="34" ry="7" fill="#fff" fill-opacity=".6"/>` : ""}`);
