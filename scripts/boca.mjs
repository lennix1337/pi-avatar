// Her mouth, drawn on her face as anime draws it. The lips of the sample part like a slot in a mask, and their edge pulls the cheeks along; so hers stay
// shut under a drawing of their own: a dark hollow with teeth and tongue, one line around it, and a lip below. Lengths in mm, heights from 1.3 m.
import { add, clamp, lerp, smooth, sub, svg } from "./pano.mjs";

const { PI, sin, cos, abs, hypot, floor, min, max } = Math;
/** Each shape as she does it: how much wider to each side, how far the corners and the middle rise, how far it opens, how square it is below (0 a bowl,
 * 1 a box) and how its line goes up and down on the way, from -1 to 1 across. The last ones are not in the sample. */
const SHAPES = {
  Joy: [2.2, 1.6, -0.6, 14.0], Surprised: [-3.6, -2.4, 3.6, 15.5], Sorrow: [-3.0, -3.4, 0.8, 3.5], Angry: [1.6, -5.4, 1.4, 0], Fun: [3.2, 2.4, -0.9, 0],
  A: [-3.6, -0.6, 0.8, 10.5], I: [-0.6, 0.3, 0.3, 3.6], U: [-8.2, -2.4, 1.0, 3.6], E: [-2.0, 0.2, 0.5, 6.0], O: [-7.0, -2.6, 1.8, 8.8],
  Up: [0, 1.4, 1.4, 0], Down: [0, -1.4, -1.4, 0], Small: [-5.4, -1.6, 0, 0], Large: [4.5, 0.8, 0, 0], Close: [1.4, -2.4, 0.2, 0],
  Yell: [3.4, -2.6, 4.2, 20.0, 0.7, (X) => 0.8 * cos(3 * PI * X) * (1 - X * X)], Wave: [7.5, -2.0, 0, 0, 0, (X) => 2.5 * sin(2.5 * PI * X) * (1 - X ** 6)],
  Cat: [2.6, 1.4, 0, 0, 0, (X) => 2.2 - 5.2 * abs(sin(PI * X)) ** 0.8], Teeth: [12.5, -7.0, 6.8, 19.0, 0.6],
  // Crying is a wide square that trembles, with its corners down; a fright is tall and slips to one side.
  Cry: [15.5, -8.0, 10.5, 29.0, 0.9, (X) => (0.9 * cos(4 * PI * X) + 0.5 * sin(7 * X)) * (1 - X ** 4)], Gape: [8.5, -5.0, 12.0, 36.0, 0.35, (X) => 2.2 * X, -3.0],
  // On top of another: larger all over, and pulled to one side.
  Huge: [13.0, -0.4, 5.5, 14.0, 0.2], Skew: [0, 0, 0, 0, 0, (X) => 2.6 * X, 3.0],
};
/** What her jaw does with the strong ones: how far down it goes, as a part of how far she opens, and how far out to each side. */
const JAW = { Cry: [0.52, 1.6], Gape: [0.36, 2.4], Teeth: [0.20, 3.2], Huge: [0.46, 0] };
const shapeOf = (name) => { const [, group, key] = name.match(/^Fcl_(MTH|ALL)_(\w+)$/) ?? []; return group && SHAPES[key]; };
const COLUMNS = 28, ROWS = 8;
/** The picture: the hollow above, then her clenched teeth, then her ink and her lip. */
const [HOLLOW, TEETH, SPARE] = [0.5, 0.29, 0.9];

/** Where the picture is nothing but her ink. */
export const INK = [0.25, SPARE];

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
      const mine = name.startsWith("Fcl_MTH") ? 1 : smooth(44, 32, y), ahead = smooth(0.0, 0.035, skin.pos[v][2]), chin = smooth(12, -6, y) * smooth(-44, -16, y) * smooth(52, 12, abs(x)) * ahead;
      const [drop, side] = JAW[name.slice(8)] ?? [0.36, 0], cheek = smooth(34, 14, y) * smooth(-40, -14, y) * smooth(8, 34, abs(x)) * ahead;
      return add(d.map((q) => q * (1 - mine)), [(side * Math.sign(x) * cheek) / 1000, (-drop * opens * chin) / 1000, 0]);
    });
    t.nor = t.nor.map((d, v) => { const mine = name.startsWith("Fcl_MTH") ? 1 : smooth(44, 32, (skin.pos[v][1] - 1.3) * 1000); return d.map((q) => q * (1 - mine)); });
  });
}

/** The drawing, as a part of her face. `on(shape)` gives how far ahead her skin is at a place while she makes that shape: her chin comes
 * down with an open mouth, and would cover the lower half of it; `line`: how thick her ink is and the line of her calm lips; `bone`: what carries it. */
export function mouthOn(names, on, { thick, strokes, lip, shapes }, bone, teeth = false) {
  const calm = [...strokes[0], ...strokes[1]], wide = calm.at(-1)[0];
  const rest = (x) => { const i = clamp(calm.findIndex(([q]) => q >= x), 1, calm.length - 1), [a, b] = [calm[i - 1], calm[i]]; return lerp(a[1], b[1], smooth(0, 1, (x - a[0]) / (b[0] - a[0]))); };
  // Closer together towards the corners, where it turns.
  const across = Array.from({ length: COLUMNS + 1 }, (_, c) => sin((PI / 2) * ((2 * c) / COLUMNS - 1)));
  /** Every point of it in one shape: the sheet, the line above, the line below and the lip. */
  const drawn = ([wider, corners, middle, opens, square = 0, bend = () => 0, aside = 0], name) => {
    const ahead = on(name);
    const top = across.map((X) => [(wide + wider) * X + aside, rest(wide * X) + corners * X * X + middle * (1 - X * X) + bend(X)]);
    // Her jaw is narrower the further down: a wide mouth closes in with it, or its corners hang in the air when she turns.
    const inwards = lerp(1, 0.74, smooth(8, 28, opens)), low = top.map(([x, y], c) => [aside + (x - aside) * lerp(1, inwards, max(0, 1 - across[c] ** 8) ** 0.5), y - opens * lerp((1 - across[c] ** 2) ** 0.5, max(0, 1 - across[c] ** 8) ** 0.5, square) - (square && opens ? (corners * 0.5 - middle) * (1 - across[c] ** 2) * -0.6 : 0)]);
    const out = [];
    for (let r = 0; r <= ROWS; r++) for (let c = 0; c <= COLUMNS; c++) out.push([lerp(top[c][0], low[c][0], r / ROWS), lerp(top[c][1], low[c][1], r / ROWS), 1.0]);
    const taper = (c) => (name === "Fcl_MTH_Wave" ? 0.85 : 0.5) * thick * max(0, 1 - across[c] ** 6) ** 0.7;
    top.forEach(([x, y], c) => out.push([x, y + taper(c), 2.3], [x, y - taper(c), 2.3]));
    // The line below lies in the one above until she opens it, and then goes around: outwards, whichever way it turns.
    low.forEach(([x, y], c) => {
      const [a, b] = [low[max(0, c - 1)], low[min(COLUMNS, c + 1)]], [dx, dy] = [b[0] - a[0], b[1] - a[1]], l = hypot(dx, dy) || 1, w = opens ? ({ Fcl_MTH_Huge: 0.3, Fcl_MTH_Cry: 1.1, Fcl_MTH_Gape: 1.1 }[name] ?? 0.8) * thick * smooth(0, 3, opens) * (c % COLUMNS ? 1 : 0.4) : 0;
      out.push([x - (dy / l) * w * -0.25, y - (dx / l) * w * -0.25, 2.3], [x + (dy / l) * w, y - (dx / l) * w, 2.3]);
    });
    if (lip) low.forEach(([x, y], c) => { const full = (/_(Wave|Cat)$/.test(name) ? 0 : 1) * lip.high * (1 - 0.55 * smooth(0, 6, opens)) * (1 - across[c] ** 2); out.push([x * lip.wide, lerp(y, low[COLUMNS / 2][1], 0.15), 1.2], [x * lip.wide, y - full, 1.2]); });
    return out.map(([x, y, lift]) => [x / 1000, 1.3 + y / 1000, ahead(x / 1000, 1.3 + y / 1000) + (lift + (/_Skew$/.test(name) ? 1.0 : /_(Huge|Teeth|Yell|Cry|Gape)$/.test(name) ? 0.7 : 0)) / 1000]);
  };
  const pos = drawn([0, 0, 0, 0]), idx = [], sheet = (ROWS + 1) * (COLUMNS + 1);
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLUMNS; c++) { const i = r * (COLUMNS + 1) + c; idx.push(i, i + COLUMNS + 1, i + 1, i + 1, i + COLUMNS + 1, i + COLUMNS + 2); }
  for (let from = sheet; from < pos.length; from += 2 * (COLUMNS + 1)) for (let c = 0; c < COLUMNS; c++) { const i = from + c * 2; idx.push(i, i + 1, i + 2, i + 2, i + 1, i + 3); }
  const place = (i) => {
    if (i < sheet) return [(i % (COLUMNS + 1)) / COLUMNS, (floor(i / (COLUMNS + 1)) / ROWS) * HOLLOW * 0.995];
    const strip = floor((i - sheet) / (2 * (COLUMNS + 1))), at = (i - sheet) % (2 * (COLUMNS + 1));
    return strip < 2 ? INK : [0.52 + 0.46 * (floor(at / 2) / COLUMNS), 0.82 + 0.16 * (at % 2)];
  };
  // Clenched teeth are a sheet of their own, before the hollow. They go where her lips go, and only one shape bares them.
  const own = teeth ? pos.slice(0, sheet) : pos, uv = own.map((_, i) => place(i));
  return {
    pos: own, idx: teeth ? idx.slice(0, ROWS * COLUMNS * 6) : idx, nor: own.map(() => [0, 0, 1]), skin: own.map(() => bone), targetNames: names,
    uv: teeth ? uv.map(([u, v]) => [u, HOLLOW + (v / HOLLOW) * TEETH]) : uv,
    targets: names.map((name) => { const mine = shapes?.[name] ?? shapeOf(name), shut = teeth && name !== "Fcl_MTH_Teeth", shape = mine && (shut ? [...mine.slice(0, 3), 0, ...mine.slice(4)] : mine), goal = shape && drawn(shape, name); return { pos: own.map((p, i) => (goal ? add(sub(goal[i], p), [0, 0, teeth && !shut ? 0.0006 : 0]) : [0, 0, 0])), nor: own.map(() => [0, 0, 0]) }; }),
  };
}

/** Its picture. */
export const drawMouth = ({ fangs, mouthLine: { lip } }) => {
  // Clenched: two rows of a few large teeth that meet in one line, with her fangs over it.
  const N = 7, joint = Array.from({ length: 2 * N + 1 }, (_, i) => `${i ? "L" : "M"}${26 + (i * 460) / (2 * N)} ${i % 2 ? 341 : 325}`).join("");
  const long = fangs.map((x) => { const at = 26 + ((Math.round(((x - 26) / 460) * N - 0.5) + 0.5) * 460) / N; return `<path d="M${at - 34} 320L${at} 376L${at + 34} 320" fill="#fffdfb" stroke="#4a2c38" stroke-width="8" stroke-linejoin="round"/>`; }).join("");
  return svg(512, 512, `<rect width="512" height="512" fill="#6d2230"/><ellipse cx="256" cy="262" rx="196" ry="112" fill="#ee8e90"/><ellipse cx="256" cy="286" rx="134" ry="98" fill="#f6a6a4"/>
    <path d="M0 0H512Q430 46 256 50Q82 46 0 0Z" fill="#fffdfb"/>${fangs.map((x) => `<path d="M${x - 24} 28L${x} 100L${x + 24} 28Z" fill="#fffdfb"/>`).join("")}
    <rect y="256" width="512" height="150" fill="#4a1722"/><path d="M34 268Q256 262 478 268Q492 330 470 392Q256 400 42 392Q20 330 34 268Z" fill="#fffdfb"/><path d="M34 268Q256 262 478 268L481 284Q256 280 31 284Z" fill="#d9cdd6"/><path d="${joint}" stroke="#4a2c38" stroke-width="8" stroke-linejoin="round" fill="none"/>${long}
    <rect y="412" width="256" height="100" fill="#3a1a20"/><rect x="256" y="412" width="256" height="100" fill="${lip?.colour ?? "#3a1a20"}"/>${lip ? `<path d="M319 473Q383 488 449 472Q376 505 319 473Z" fill="#893b4c" fill-opacity=".65"/><ellipse cx="377" cy="455" rx="29" ry="9" fill="#fff" fill-opacity=".6"/>` : ""}`);
};
