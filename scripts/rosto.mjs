// Her face, drawn from the front as an illustration and carried onto the mesh of the VRoid sample. A character gives a style: the
// shape of the eyes and the jaw, and the colours. Lengths are millimetres; heights count from 1.3 m.
import { add, clamp, lerp, mul, rgb, smooth, sub, svg, unit } from "./pano.mjs";
import { encode, linearGradient, partOf, pieces, png, radialGradient, sharp } from "./vroid.mjs";

const { PI, sin, cos, exp, hypot, min, max, floor, ceil, round, abs, sign } = Math;
const EYE = [40.5, 68.9];
const IRIS = [38.05, 69.75];
const mm = ([x, y]) => [x * 1000, (y - 1.3) * 1000];

/** Where a point of the sample goes: larger eyes of another slant, a narrower mouth, a short lower face with a small round chin. */
const reshape = ({ eye, mouth, jaw }) => ([px, py, pz]) => {
  let [x, y] = mm([px, py]);
  const side = sign(x) || 1;
  if (pz > 0.03) {
    const [dx, dy] = [abs(x) - EYE[0], y - EYE[1]];
    const w = 1 - smooth(1.0, 1.95, hypot(dx / 24, dy / 16));
    x = side * (abs(x) + w * (dx * (eye.wide - 1) + (eye.apart ?? 0) * smooth(2, 18, abs(x))));
    y += w * (dy * (eye.high - 1) + eye.slant * dx + (eye.up ?? 0)) - eye.brow * smooth(86, 91, y) * smooth(116, 108, y);
    const m = (1 - smooth(7, 15, abs(y - 19))) * (1 - smooth(23, 40, abs(x)));
    x *= 1 - m * (1 - mouth);
  }
  y += (1 - jaw.high) * max(0, 48 - y);
  // From the cheek the line runs to a small chin: at her mouth the face is two thirds as wide as at her eyes.
  x *= 1 - jaw.narrow * smooth(54, -6, y) * smooth(-0.012, 0.012, pz);
  y += jaw.tip * exp(-((x / 9) ** 2)) * smooth(12, -9, y);
  return [x / 1000, y / 1000 + 1.3, pz];
};

/** The parts of her face in the shape of her style. `blend`: the expressions of the sample that are her calm face. */
export function shapeFace(B, style, extra = () => {}) {
  const iris = partOf(B, /EyeIris/);
  const copy = (p) => ({ ...p, pos: [...p.pos], nor: [...p.nor], uv: [...p.uv], skin: [...p.skin], idx: [...p.idx], targets: p.targets.map((t) => ({ pos: [...t.pos], nor: [...t.nor] })) });
  const face = { parts: copy(partOf(B, /FaceMouth/)), iris: copy(iris), shine: copy(iris), skin: copy(partOf(B, /Face_00_SKIN/)) };
  pieces(partOf(B, /EyeHighlight/)).filter((p) => p.u[0] > 0.5).forEach((p, i) => { face[`lid${i}`] = copy(p); });
  const names = face.skin.targetNames;
  const calm = style.blend.map(([name, w]) => [names.indexOf(name), w]);
  const moved = reshape(style);
  // The iris is larger than the one of the sample: her lids cut it above and nearly touch it below.
  const grown = ([x, y, z]) => { const s = sign(x); const [px, py] = mm([x, y]); return [(s * (IRIS[0] + (style.eye.apart ?? 0) + (abs(px) - IRIS[0]) * style.iris.wide)) / 1000, 1.3 + (IRIS[1] + style.iris.up + (py - IRIS[1]) * style.iris.high) / 1000, z]; };
  for (const [name, p] of Object.entries(face)) {
    const to = p.pos.length === iris.pos.length && (name === "iris" || name === "shine") ? grown : moved;
    const rest = p.pos.map((q, i) => calm.reduce((s, [t, w]) => add(s, mul(p.targets[t].pos[i], w)), q));
    p.pos = rest.map(to);
    for (const t of p.targets) t.pos = t.pos.map((d, i) => (hypot(...d) > 1e-7 ? sub(to(add(rest[i], d)), p.pos[i]) : d));
  }
  face.shine.pos = face.shine.pos.map((p) => add(p, [0, 0, 0.0012]));
  extra(face, style);
  // Light falls on her face as on an egg: no socket, nose or lip makes a stain. The neck, the ears and what is under the jaw keep their own.
  const { skin } = face;
  skin.nor = skin.nor.map((n, i) => {
    const [x, y, z] = skin.pos[i];
    const w = smooth(0.015, 0.045, z) * smooth(0.99, 0.86, -n[1]) * (1 - smooth(0.074, 0.084, abs(x))) * 0.96;
    const egg = unit([x / 0.0062, (y - 1.385) / 0.0165, (z + 0.012) / 0.0078]);
    for (const t of skin.targets) t.nor[i] = mul(t.nor[i], 1 - w);
    return unit(add(mul(n, 1 - w), mul(egg, w)));
  });
  // What is drawn on her takes its place in the drawing from its place on her face.
  for (const [name, p] of Object.entries(face)) if (name.startsWith("lid")) p.uv = p.pos.map((q) => onSheet(mm(q)));
  const whites = pieces(face.parts).filter((p) => p.v[0] > 0.29 && p.v[1] < 0.48).flatMap((p) => p.pos.map((q) => q.join()));
  const white = new Set(whites);
  face.white = { ...face.parts, idx: [], uv: face.parts.pos.map((q) => { const [u, v] = onSheet(mm(q)); return [u, v + 0.5]; }) };
  const inside = [];
  for (let i = 0; i < face.parts.idx.length; i += 3) { const tri = face.parts.idx.slice(i, i + 3); (tri.every((v) => white.has(face.parts.pos[v].join())) ? face.white.idx : inside).push(...tri); }
  face.parts.idx = inside;
  const eyeUv = (cell) => (q) => { const [x, y] = mm(q); return [cell + 0.25 + (x - sign(x) * (IRIS[0] + (style.eye.apart ?? 0))) / (2 * IRIS_BOX), 0.5 - (y - IRIS[1] - style.iris.up) / IRIS_BOX]; };
  face.iris.uv = face.iris.pos.map(eyeUv(0));
  face.shine.uv = face.shine.pos.map(eyeUv(0.5));
  // The middle of her left brow, from the nose outwards: the line is drawn where the mesh is.
  const strip = Object.entries(face).filter(([name]) => name.startsWith("lid")).map(([, p]) => p.pos.map(mm)).find((list) => list.every(([x, y]) => x > 0 && y > 82));
  const [x0, x1] = [min(...strip.map((p) => p[0])), max(...strip.map((p) => p[0]))];
  const third = (k) => { const near = strip.filter(([x]) => abs((x - x0) / (x1 - x0) - k) < 0.18); return near.reduce((s, [, y]) => s + y, 0) / near.length; };
  const [a, b, c] = [third(0.15), third(0.5), third(0.85)];
  const spine = Array.from({ length: 9 }, (_, i) => { const t = i / 8; const s = (t - 0.5) / 0.35; return [lerp(x0 + 0.6, x1 - 0.4, t), b + ((c - a) / 2) * s + ((a + c) / 2 - b) * s * s]; });
  return { face, targetNames: names, rim: { ...openings(skin), spine } };
}

/** The part of the drawing with her eyes and brows: 160 by 80 mm; the same again below it for the whites. */
const SHEET = { x: -80, y: 124, w: 160, h: 80 };
const onSheet = ([x, y]) => [(x - SHEET.x) / SHEET.w, (SHEET.y - y) / SHEET.h / 2];
const IRIS_BOX = 44;

/** The edge of her left eye, from the inner corner over the top to the outer one, and back below. */
function openings(skin) {
  const key = (v) => skin.pos[v].map((x) => x.toFixed(6)).join();
  const count = new Map();
  for (let i = 0; i < skin.idx.length; i += 3) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) { const k = [key(skin.idx[i + a]), key(skin.idx[i + b])].sort().join("|"); count.set(k, (count.get(k) ?? 0) + 1); }
  const next = new Map();
  for (const [k, n] of count) if (n === 1) { const [a, b] = k.split("|"); next.set(a, [...(next.get(a) ?? []), b]); next.set(b, [...(next.get(b) ?? []), a]); }
  const start = [...next.keys()].filter((k) => { const [x, y] = k.split(",").map(Number); return x > 0.02 && x < 0.066 && y > 1.348 && y < 1.392; }).sort((a, b) => +a.split(",")[0] - +b.split(",")[0])[0];
  const loop = [start];
  for (let at = start; ;) { const to = next.get(at).find((k) => !loop.includes(k)); if (!to) break; loop.push(to); at = to; }
  const points = loop.map((k) => mm(k.split(",").map(Number)));
  const outer = points.reduce((best, p, i) => (p[0] > points[best][0] ? i : best), 0);
  const [one, two] = [points.slice(0, outer + 1), [points[0], ...points.slice(outer).reverse()]];
  const height = (list) => list.reduce((s, p) => s + p[1], 0) / list.length;
  return height(one) > height(two) ? { upper: one, lower: two } : { upper: two, lower: one };
}

// ---------------------------------------------------------------- drawing
const f = (x) => +x.toFixed(2);
const at = ([x, y]) => `${f(x)} ${f(-y)}`;
/** A smooth line through points. */
const flow = (points) => points.map((p, i) => {
  if (!i) return `M${at(p)}`;
  const [a, b, c, d] = [points[max(0, i - 2)], points[i - 1], p, points[min(points.length - 1, i + 1)]];
  return `C${at([b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6])} ${at([c[0] - (d[0] - b[0]) / 6, c[1] - (d[1] - b[1]) / 6])} ${at(c)}`;
}).join("");
const joined = (one, two) => `${flow(one)}L${flow(two).slice(1)}Z`;
/** A stroke as a pen makes it: `wide(t)` along the points. */
export function ink(points, wide, colour, opacity = 1) {
  const n = 24;
  const line = Array.from({ length: n + 1 }, (_, i) => walk(points, i / n));
  const edge = (s) => line.map((p, i) => { const [a, b] = [line[max(0, i - 1)], line[min(n, i + 1)]]; const d = hypot(b[0] - a[0], b[1] - a[1]) || 1; const k = (s * wide(i / n)) / 2 / d; return [p[0] - (b[1] - a[1]) * k, p[1] + (b[0] - a[0]) * k]; });
  return `<path d="${joined(edge(1), edge(-1).reverse())}" fill="${colour}" fill-opacity="${opacity}"/>`;
}
/** A point along a line, by length. */
function walk(points, t) {
  const steps = points.slice(1).map((p, i) => hypot(p[0] - points[i][0], p[1] - points[i][1]));
  let left = clamp(t) * steps.reduce((s, x) => s + x, 0);
  for (let i = 0; i < steps.length; i++) { if (left <= steps[i] || i === steps.length - 1) { const k = steps[i] ? left / steps[i] : 0; return [lerp(points[i][0], points[i + 1][0], k), lerp(points[i][1], points[i + 1][1], k)]; } left -= steps[i]; }
}
const taper = (wide, a = 0.25, b = 0.6) => (t) => wide * smooth(0, a, t) * (1 - smooth(b, 1, t)) + 0.02;
const mirrored = (content) => `${content}<g transform="scale(-1 1)">${content}</g>`;
const blurred = (id, d) => `<filter id="${id}" filterUnits="userSpaceOnUse" x="-90" y="-150" width="180" height="180"><feGaussianBlur stdDeviation="${d}"/></filter>`;

/** Her lashes and brows. */
function drawLines({ upper, lower, spine }, { lash, brow }) {
  const n = 40;
  const top = Array.from({ length: n + 1 }, (_, i) => walk(upper, i / n));
  const up = (t) => { const [a, b] = [walk(upper, max(0, t - 0.03)), walk(upper, min(1, t + 0.03))]; const d = hypot(b[0] - a[0], b[1] - a[1]); return [-(b[1] - a[1]) / d, (b[0] - a[0]) / d]; };
  const off = (t, far) => { const [p, u] = [walk(upper, t), up(t)]; return [p[0] + u[0] * far, p[1] + u[1] * far]; };
  const thick = (t) => lerp(0.35, lash.thick, smooth(0.05, 0.70, t)) * (1 + 0.12 * smooth(0.6, 0.95, t));
  // The mass of the upper lash covers the edge of the lid; its last part leaves the eye as a wing.
  const end = walk(upper, 1);
  const wing = [end[0] + lash.wing[0], end[1] + lash.wing[1]];
  const over = top.map((_, i) => off(i / n, thick(i / n)));
  const under = top.map((_, i) => off(i / n, -0.55 - 0.25 * smooth(0.3, 0.9, i / n)));
  const mass = `<path d="${flow([...over.slice(0, n - 1), [lerp(over[n - 2][0], wing[0], 0.55), lerp(over[n - 2][1], wing[1], 0.42)], wing])}L${flow([wing, [lerp(end[0], wing[0], 0.4), lerp(end[1], wing[1], 0.25) - 0.9], ...under.reverse()]).slice(1)}Z" fill="url(#lash)"/>`;
  // A few tufts, longer towards the outer corner, each one curved.
  const tuft = ([t, long, lean, wide]) => { const [a, b, u] = [off(t - wide, thick(t) - 0.7), off(t + wide, thick(t) - 0.7), up(t)]; const tip = [(a[0] + b[0]) / 2 + u[0] * long + lean, (a[1] + b[1]) / 2 + u[1] * long]; const mid = (p, k) => [lerp(p[0], tip[0], 0.55) - k * lean * 0.22, lerp(p[1], tip[1], 0.5)]; return `<path d="M${at(a)}Q${at(mid(a, 1))} ${at(tip)}Q${at(mid(b, 1))} ${at(b)}Z" fill="url(#lash)"/>`; };
  const below = ([t, long, lean]) => { const p = walk(lower, t); return ink([[p[0], p[1] + 0.3], [p[0] + lean * 0.35, p[1] - long * 0.55], [p[0] + lean, p[1] - long]], (k) => 0.75 * (1 - k) + 0.05, lash.low); };
  const lowLine = Array.from({ length: 13 }, (_, i) => walk(lower, lerp(lash.lowFrom, 1.0, i / 12)));
  const browLine = spine.map(([x, y], i) => [x, y + brow.arch * sin((PI * i) / 8) + brow.tilt * (i / 8 - 0.5) - 0.3]);
  return `<defs>
      ${linearGradient("lash", [[0, lash.tip], [0.10, lash.colour], [0.72, lash.colour], [1, lash.tip]], `gradientUnits="userSpaceOnUse" x1="20" y1="0" x2="${f(wing[0])}" y2="0"`)}
      ${linearGradient("brow", [[0, brow.light], [0.35, brow.colour], [1, brow.colour]], `gradientUnits="userSpaceOnUse" x1="${browLine[0][0]}" y1="0" x2="${browLine.at(-1)[0]}" y2="0"`)}</defs>
    ${mirrored(`${mass}${lash.tufts.map(tuft).join("")}
      ${ink(top.slice(12, 36).map((_, i) => off((i + 12) / n, thick((i + 12) / n) * 0.55)), taper(0.7, 0.3, 0.6), lash.sheen, 0.9)}
      ${ink(lowLine, (t) => 0.25 + 0.75 * smooth(0.1, 0.8, t), lash.low, 0.9)}${lash.below.map(below).join("")}
      ${ink(browLine, (t) => brow.thick * smooth(-0.12, 0.28, t) * (1 - 0.94 * smooth(0.45, 1, t)), "url(#brow)")}`)}`;
}

/** The whites of her eyes: never white, and in the shade of the lid. */
function drawWhites({ upper, lower }, { white }) {
  const shade = (deep, colour, opacity) => `<path d="${flow([[upper[0][0] - 6, upper[0][1] + 6], ...upper.map(([x, y], i) => [x, y - deep * sin(PI * clamp(0.12 + (0.80 * i) / (upper.length - 1)))]), [upper.at(-1)[0] + 6, upper.at(-1)[1] + 2]])}L90 -124L0 -124Z" fill="${colour}" fill-opacity="${opacity}"/>`;
  const [a, b] = [upper[0], upper.at(-1)];
  return `<rect x="-80" y="-124" width="160" height="80" fill="${white.colour}"/>${mirrored(`<clipPath id="half"><rect x="0" y="-124" width="80" height="80"/></clipPath><g clip-path="url(#half)">
    ${shade(8.2, white.shade, 0.55)}${shade(5.4, white.shade, 1)}
    <circle cx="${f(a[0])}" cy="${f(-a[1])}" r="4.4" fill="${white.corner}" fill-opacity=".55"/><circle cx="${f(b[0])}" cy="${f(-b[1])}" r="3.6" fill="${white.corner}" fill-opacity=".4"/>
    <path d="${flow(lower)}" stroke="${white.corner}" stroke-opacity=".55" stroke-width="1.6" fill="none"/></g>`)}`;
}

/** Her iris, in a box of 44 mm around its middle; the light on it goes on a sheet of its own, which an expression can hide. */
function drawIris({ iris, eye }) {
  const [rx, ry] = [12.1 * iris.wide, 12.5 * iris.high];
  const oval = (k, dy = 0) => `cx="0" cy="${f(dy)}" rx="${f(rx * k)}" ry="${f(ry * k)}"`;
  const { colours: c } = iris;
  const spokes = Array.from({ length: 22 }, (_, i) => { const a = PI * (0.05 + (0.90 * i) / 21); const [s, k] = [sin(a), cos(a)]; const [r0, r1] = [i % 3 ? 0.84 : 0.88, i % 3 === 1 ? 0.52 : 0.64]; return ink([[k * rx * r0, -s * ry * r0], [k * rx * r1, -s * ry * r1]], (t) => 0.75 * (1 - t) + 0.08, i % 2 ? c.ray : c.dark, i % 2 ? 0.45 : 0.25); }).join("");
  const body = `<defs>${linearGradient("ir", [[0, c.night], [0.24, c.dark], [0.50, c.body], [0.76, c.light], [1, c.glow]])}${radialGradient("lo", [[0, c.glow, 1], [0.45, c.light, 0.75], [1, c.light, 0]])}<clipPath id="ic"><ellipse ${oval(1)}/></clipPath></defs>
    <ellipse ${oval(1)} fill="${c.rim}"/><g clip-path="url(#ic)"><ellipse ${oval(0.93)} fill="url(#ir)"/>
      <ellipse cx="0" cy="${f(ry * 0.52)}" rx="${f(rx * 0.76)}" ry="${f(ry * 0.44)}" fill="url(#lo)"/>${spokes}
      <ellipse ${oval(0.58, 0.4)} fill="${c.dark}" fill-opacity=".34"/>
      <ellipse cx="0" cy="${f(0.6)}" rx="${f(rx * iris.pupil[0])}" ry="${f(ry * iris.pupil[1])}" fill="${c.night}"/><ellipse cx="0" cy="${f(ry * iris.pupil[1] * 0.55)}" rx="${f(rx * iris.pupil[0] * 0.62)}" ry="${f(ry * iris.pupil[1] * 0.34)}" fill="${c.body}" fill-opacity=".45"/>
      <path d="M${f(-rx * 1.1)} ${f(-ry * 1.1)}H${f(rx * 1.1)}V${f(-ry * 0.26)}Q0 ${f(-ry * 0.62)} ${f(-rx * 1.1)} ${f(-ry * 0.26)}Z" fill="${c.night}" fill-opacity=".72"/>
      <path d="M${f(-rx * 0.66)} ${f(ry * 0.50)}Q0 ${f(ry * 1.08)} ${f(rx * 0.66)} ${f(ry * 0.50)}Q0 ${f(ry * 0.86)} ${f(-rx * 0.66)} ${f(ry * 0.50)}Z" fill="${c.spark}" fill-opacity=".9"/>
      <path d="M${f(-rx * 0.80)} ${f(-ry * 0.10)}Q${f(-rx * 0.86)} ${f(ry * 0.22)} ${f(-rx * 0.62)} ${f(ry * 0.44)}" stroke="${c.second}" stroke-width=".9" stroke-linecap="round" stroke-opacity=".8" fill="none"/></g>`;
  return { body, light: iris.light(rx, ry) };
}

/** What is on her skin: lids, nose, mouth and the colour of her cheeks. */
function drawSkin({ upper, lower }, { skin, eye, mouthLine, brow }) {
  const n = 24;
  const lid = (from, to, far) => Array.from({ length: n + 1 }, (_, i) => { const t = lerp(from, to, i / n); const [x, y] = walk(upper, t); return [x + 0.6 * far * (t - 0.5), y + far * (0.72 + 0.28 * sin(PI * t))]; });
  const { blush } = skin;
  const marks = blush.marks.map((d) => ink([[blush.at[0] + d - 0.9, blush.at[1] + 1.9], [blush.at[0] + d + 0.9, blush.at[1] - 1.9]].reverse(), taper(0.55, 0.3, 0.5), blush.line, 0.7)).join("");
  const m = mouthLine;
  const lips = [[-m.wide, m.y + m.smile], [-m.wide * 0.62, m.y + 0.1], [-m.wide * 0.2, m.y - 0.28], [0, m.y - 0.05], [m.wide * 0.2, m.y - 0.28], [m.wide * 0.62, m.y + 0.1], [m.wide, m.y + m.smile]];
  return `<defs>${radialGradient("bl", [[0, blush.colour, blush.much], [0.5, blush.colour, blush.much * 0.55], [1, blush.colour, 0]])}${radialGradient("li", [[0, skin.lip, 0.75], [0.6, skin.lip, 0.35], [1, skin.lip, 0]])}${blurred("b1", 0.7)}${blurred("b3", 2.4)}</defs>
    ${mirrored(`<path d="${flow(lid(0.02, 1, 7.6))}L${flow(lid(0, 1, -1).reverse()).slice(1)}Z" fill="${skin.lid}" fill-opacity="${skin.lidMuch}" filter="url(#b1)"/>
      ${ink(lid(0.16, 0.97, eye.crease), taper(0.72, 0.35, 0.62), skin.line, 0.85)}
      <path d="${flow(lower)}" transform="translate(0 1.3)" stroke="${skin.lid}" stroke-opacity=".22" stroke-width="1.8" fill="none" filter="url(#b1)"/>
      <ellipse cx="${blush.at[0]}" cy="${-blush.at[1]}" rx="${blush.size[0]}" ry="${blush.size[1]}" fill="url(#bl)"/>${marks}`)}
    <path d="M-1.5 ${-skin.nose + 1.5}Q0.6 ${-skin.nose + 2.9} 2.3 ${-skin.nose + 0.9}Q1.3 ${-skin.nose + 1.5} -1.5 ${-skin.nose + 1.5}Z" fill="${skin.line}" fill-opacity=".85"/>
    <ellipse cx="-0.5" cy="${-skin.nose - 3.4}" rx="0.9" ry="1.5" fill="#ffffff" fill-opacity=".75"/>
    <ellipse cx="0" cy="${-(m.y - 2.6)}" rx="${m.wide * 0.62}" ry="2.7" fill="url(#li)"/>
    ${ink(lips, (t) => 0.50 + 0.55 * smooth(0.80, 0.97, t) * (1 - smooth(0.98, 1, t)) + 0.55 * smooth(0.20, 0.03, t) * smooth(0, 0.02, t), skin.mouth, 0.95)}
    ${ink([[-m.wide * 0.34, m.y - 5.6], [0, m.y - 6.2], [m.wide * 0.34, m.y - 5.6]], taper(0.65, 0.4, 0.5), skin.line, 0.55)}<ellipse cx="-0.8" cy="${-(m.y - 2.4)}" rx="${m.wide * 0.2}" ry="0.55" fill="#ffffff" fill-opacity=".5"/>
    ${skin.more ?? ""}`;
}

/** Lays the drawing, seen from the front, on the picture of her skin: `base` is that picture, `box` the part of the texture it is. */
async function lay(base, part, drawing, box) {
  const S = 4096;
  const [view, size] = [[-80, -124, 160, 160], base.w];
  const { data: d } = await sharp(svg(S, S, drawing, view.join(" "))).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const read = (x, y) => {
    const [px, py] = [clamp(((x - view[0]) / view[2]) * S - 0.5, 0, S - 1.001), clamp(((-y - view[1]) / view[3]) * S - 0.5, 0, S - 1.001)];
    const [ix, iy, fx, fy] = [floor(px), floor(py), px % 1, py % 1];
    const out = [0, 0, 0, 0];
    for (const [a, b, w] of [[0, 0, (1 - fx) * (1 - fy)], [1, 0, fx * (1 - fy)], [0, 1, (1 - fx) * fy], [1, 1, fx * fy]]) { const i = ((iy + b) * S + ix + a) * 4; const k = w * d[i + 3]; out[3] += k; for (let c = 0; c < 3; c++) out[c] += k * d[i + c]; }
    return out[3] ? [out[0] / out[3], out[1] / out[3], out[2] / out[3], out[3] / 255] : null;
  };
  const uv = part.uv.map(([u, v]) => [((u - box[0]) / (box[2] - box[0])) * size, ((v - box[1]) / (box[3] - box[1])) * size]);
  const done = new Uint8Array(size * size);
  for (let i = 0; i < part.idx.length; i += 3) {
    const tri = part.idx.slice(i, i + 3);
    if (tri.some((v) => part.pos[v][2] < 0.02)) continue;
    const [a, b, c] = tri.map((v) => uv[v]);
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
    if (abs(area) < 1e-9) continue;
    const e = 1.2 / Math.sqrt(abs(area));
    const [x0, x1, y0, y1] = [0, 1].flatMap((k) => [max(0, floor(min(a[k], b[k], c[k]) - 1)), min(size - 1, ceil(max(a[k], b[k], c[k]) + 1))]);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const [px, py] = [x + 0.5, y + 0.5];
      const w1 = ((px - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (py - a[1])) / area;
      const w2 = ((b[0] - a[0]) * (py - a[1]) - (px - a[0]) * (b[1] - a[1])) / area;
      const w0 = 1 - w1 - w2;
      const within = w0 >= 0 && w1 >= 0 && w2 >= 0;
      if (min(w0, w1, w2) < -e || (done[y * size + x] && !within)) continue;
      if (done[y * size + x]) continue;
      const p = [0, 1].map((k) => part.pos[tri[0]][k] * w0 + part.pos[tri[1]][k] * w1 + part.pos[tri[2]][k] * w2);
      const ink = read(...mm(p));
      if (within) done[y * size + x] = 1;
      if (!ink || !within) continue;
      const o = (y * size + x) * 4;
      for (let k = 0; k < 3; k++) base.data[o + k] = round(lerp(base.data[o + k], ink[k], ink[3]));
    }
  }
  return base;
}

/** The pictures of her face: `face` for her skin over `base`, `lines` for lashes, brows and whites, `eyes` for the iris and its light. */
export async function paintFace({ face, rim }, style, base, box) {
  const W = 2048;
  const half = `${SHEET.x} ${-SHEET.y} ${SHEET.w} ${SHEET.h}`;
  const sheet = (content, h = W / 2) => sharp(svg(W, h, content, half)).png().toBuffer();
  const [lines, whites] = await Promise.all([sheet(drawLines(rim, style)), sheet(drawWhites(rim, style))]);
  const { body, light } = drawIris(style);
  const eye = (content) => sharp(svg(1024, 1024, content, `${-IRIS_BOX / 2} ${-IRIS_BOX / 2} ${IRIS_BOX} ${IRIS_BOX}`)).png().toBuffer();
  const [one, two] = await Promise.all([eye(body), eye(light)]);
  const blank = (w, h) => sharp({ create: { width: w, height: h, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } });
  return {
    face: await png(sharp(await encode(await lay(base, face.skin, drawSkin(rim, style), box)))),
    lines: await png(blank(W, W).composite([{ input: lines, left: 0, top: 0 }, { input: whites, left: 0, top: W / 2 }])),
    eyes: await png(blank(W, 1024).composite([{ input: one, left: 0, top: 0 }, { input: two, left: 1024, top: 0 }])),
  };
}
