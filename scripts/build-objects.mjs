// Builds models/objects.glb: what the girls hold, drawn as they are. Every object is a node of its own, in metres, and comes in two looks:
// `name` for Neve and `blood_name` for Carmim. The pet (blood-pet/rika/renderer.blood) and the panel (web/src/aderecos.js) put a node on a bone.
//
//   SHARP_FROM=<temp dir> node scripts/build-objects.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { add, clamp, cross, curve, dot, lerp, mul, sub, unit } from "./pano.mjs";
import { materials, sharp } from "./vroid.mjs";
import { CUPS, smoothed } from "./objects/cups.mjs";

const { PI, sin, cos, hypot, max, min } = Math, TAU = 2 * PI;
const MODELS = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "models");

// ---------------------------------------------------------------- paint: one sheet for all
const SHEET = [2048, 1024];
/** Where each picture is on the sheet, in pixels. */
const PLACES = {
  cupOut: [0, 0, 1024, 256], cupIn: [0, 256, 1024, 128], bloodOut: [0, 384, 1024, 256], bloodIn: [0, 640, 1024, 128],
  saucer: [0, 768, 256, 256], bloodSaucer: [256, 768, 256, 256], tea: [512, 768, 128, 128], bloodTea: [640, 768, 128, 128],
  cover: [1024, 0, 384, 256], bloodCover: [1408, 0, 384, 256], page: [1792, 0, 256, 256],
  dial: [1024, 256, 256, 256], bloodDial: [1280, 256, 256, 256], card: [1536, 256, 192, 256], bloodCard: [1728, 256, 192, 256],
  phone: [1024, 512, 192, 384], bloodPhone: [1216, 512, 192, 384], ear: [1408, 512, 128, 128], bloodEar: [1536, 512, 128, 128],
  coin: [1664, 512, 128, 128], bloodCoin: [1792, 512, 128, 128], lid: [1408, 640, 256, 256], bloodLid: [1664, 640, 256, 256],
  wood: [1024, 896, 512, 128], darkWood: [1536, 896, 512, 128], eye: [1920, 512, 128, 128], bloodEye: [1920, 640, 128, 128],
};
/** A place in a picture, both from 0 to 1. */
const uvIn = (place, u, v) => { const [x, y, w, h] = PLACES[place]; return [(x + 0.5 + clamp(u) * (w - 1)) / SHEET[0], (y + 0.5 + clamp(v) * (h - 1)) / SHEET[1]]; };
const FLATS = { porcelain: "#f2effa", gold: "#e6b95e", goldDeep: "#c8913f", lacquer: "#2c232c", silver: "#cfd8ee", silverDeep: "#9aa3c4", red: "#d01a34", violet: "#8272d2", violetDeep: "#4f418f", cream: "#f7f0de", white: "#ffffff", screen: "#232748", wine: "#6d0d1e", wood: "#c4935c", iron: "#4c4656", woodTop: "#e2b984", woodSide: "#8f6038", darkTop: "#6d434c", darkSide: "#2b161b" };
const flat = (name) => { const i = Object.keys(FLATS).indexOf(name); return [(768 + 16 * (i % 16) + 8) / SHEET[0], (896 + 16 * Math.floor(i / 16) + 8) / SHEET[1]]; };
const paint = (pictures) => {
  const art = Object.entries(pictures).map(([name, content]) => { const [x, y, w, h] = PLACES[name]; return `<svg x="${x}" y="${y}" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${content}</svg>`; }).join("");
  const plain = Object.values(FLATS).map((c, i) => `<rect x="${768 + 16 * (i % 16)}" y="${896 + 16 * Math.floor(i / 16)}" width="16" height="16" fill="${c}"/>`).join("");
  return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${SHEET[0]}" height="${SHEET[1]}">${art}${plain}</svg>`)).flatten({ background: "#808080" }).png({ compressionLevel: 9 }).toBuffer();
};

// ---------------------------------------------------------------- shapes
const empty = () => ({ pos: [], nor: [], uv: [], idx: [] });
/** A grid of (columns + 1) x (rows + 1) points, `make(u, v)` -> [pos, normal, uv]. Every face looks where its normals look. */
function grid(columns, rows, make) {
  const part = empty();
  for (let r = 0; r <= rows; r++) for (let c = 0; c <= columns; c++) { const [p, n, uv] = make(c / columns, r / rows); part.pos.push(p); part.nor.push(unit(n)); part.uv.push(uv); }
  for (let r = 0; r < rows; r++) for (let c = 0; c < columns; c++) {
    const i = r * (columns + 1) + c;
    for (const t of [[i, i + columns + 1, i + 1], [i + 1, i + columns + 1, i + columns + 2]]) {
      const [a, b, d] = t.map((v) => part.pos[v]), face = cross(sub(b, a), sub(d, a)), way = t.reduce((s, v) => add(s, part.nor[v]), [0, 0, 0]);
      part.idx.push(...(dot(face, way) < 0 ? [t[0], t[2], t[1]] : t));
    }
  }
  return part;
}
const joined = (parts) => parts.reduce((all, p) => {
  const from = all.pos.length;
  for (const k of ["pos", "nor", "uv"]) all[k].push(...p[k]);
  all.idx.push(...p.idx.map((i) => i + from));
  return all;
}, empty());

/**
 * A profile turned about the upright axis through `[ax, 0, 0]`. `profile`: [radius, height] along the wall, its outside on the right of the way
 * it goes. `spread(angle)` widens it on the way round. The seam is at the back.
 */
function lathe(profile, { ax = 0, around = 56, place, uv, spread = () => 1 }) {
  const long = [0];
  for (let i = 1; i < profile.length; i++) long.push(long[i - 1] + hypot(profile[i][0] - profile[i - 1][0], profile[i][1] - profile[i - 1][1]));
  const normal = (i) => { const [a, b] = [profile[max(0, i - 1)], profile[min(profile.length - 1, i + 1)]]; return unit([b[1] - a[1], a[0] - b[0], 0]); };
  return grid(around, profile.length - 1, (u, v) => {
    const i = Math.round(v * (profile.length - 1)), [r, y] = profile[i], a = u * TAU - PI / 2, k = spread(a), [nr, ny] = normal(i), x = r * k * cos(a), z = r * k * sin(a);
    return [[ax + x, y, z], [nr * cos(a), ny, nr * sin(a)], uv ? uv(x, y, z) : uvIn(place, u, long[i] / long.at(-1))];
  });
}
/** A round rod along `path`, `thick(t)` in radius, with closed ends. */
function rod(path, thick, uv, around = 10) {
  const at = (i) => path[max(0, min(path.length - 1, i))];
  let side = null;
  const frames = path.map((_, i) => {
    const way = unit(sub(at(i + 1), at(i - 1)));
    side = unit(sub(side ?? (Math.abs(way[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]), mul(way, dot(side ?? (Math.abs(way[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]), way))));
    return [way, side, cross(way, side)];
  });
  const rows = path.length + 3;
  return grid(around, rows, (u, v) => {
    // Two rows at each end close it: a small dome.
    const k = Math.round(v * rows), i = max(0, min(path.length - 1, k - 2)), end = k < 2 ? k - 2 : max(0, k - (path.length + 1));
    const [way, x, y] = frames[i], a = u * TAU, t = i / (path.length - 1), r = thick(t), lift = (end / 2) * (PI / 2), out = add(mul(x, cos(a)), mul(y, sin(a)));
    const n = add(mul(out, cos(lift)), mul(way, sin(lift)));
    return [add(path[i], mul(n, r)), n, uv];
  });
}
const ring = (r, y, { ax = 0, spread = () => 1, steps = 56 } = {}) => Array.from({ length: steps + 1 }, (_, i) => { const a = (i / steps) * TAU - PI / 2; return [ax + r * spread(a) * cos(a), y, r * spread(a) * sin(a)]; });
const disc = (r, y, ax, place) => lathe([[r, y], [r * 0.66, y], [r * 0.33, y], [0.0001, y]], { ax, around: 48, uv: (x, _, z) => uvIn(place, 0.5 + x / (2 * r), 0.5 + z / (2 * r)) });
/** The profile with three points where it had one, so that it turns softly. */
const fine = (points, by = 2) => Array.from({ length: (points.length - 1) * by + 1 }, (_, i) => curve(points, i / ((points.length - 1) * by)));

/** A part turned by `[x, y, z]` degrees, x first, then put at `at`. */
function move(part, at = [0, 0, 0], [a, b, c] = [0, 0, 0]) {
  const spin = (p) => {
    let [x, y, z] = p;
    [y, z] = [y * cos((a * PI) / 180) - z * sin((a * PI) / 180), y * sin((a * PI) / 180) + z * cos((a * PI) / 180)];
    [z, x] = [z * cos((b * PI) / 180) - x * sin((b * PI) / 180), z * sin((b * PI) / 180) + x * cos((b * PI) / 180)];
    [x, y] = [x * cos((c * PI) / 180) - y * sin((c * PI) / 180), x * sin((c * PI) / 180) + y * cos((c * PI) / 180)];
    return [x, y, z];
  };
  return { ...part, pos: part.pos.map((p) => add(spin(p), at)), nor: part.nor.map(spin) };
}
const moved = (parts, at, turn) => parts.map(([m, p]) => [m, move(p, at, turn)]);
/**
 * A box with rounded edges. `paint(axis, side)` -> a swatch, or a place on the sheet for that face; a picture is upright on it, as seen from outside.
 */
function block([w, h, d], round, paint) {
  const half = [w / 2, h / 2, d / 2], r = min(round, ...half);
  const steps = (k) => [-half[k], -half[k] + r * 0.3, -half[k] + r, 0, half[k] - r, half[k] - r * 0.3, half[k]];
  return joined([0, 1, 2].flatMap((axis) => [-1, 1].map((side) => {
    // Across and up the face, as one who looks at it sees it.
    const [i, j, flip] = axis === 2 ? [0, 1, side] : axis === 0 ? [2, 1, -side] : [0, 2, -side];
    const [across, up] = [steps(i), steps(j)], uv = paint(axis, side);
    return grid(6, 6, (u, v) => {
      const p = [0, 0, 0];
      p[axis] = side * half[axis]; p[i] = across[Math.round(u * 6)]; p[j] = up[Math.round(v * 6)];
      const q = p.map((x, k) => clamp(x, r - half[k], half[k] - r)), n = unit(sub(p, q));
      return [add(q, mul(n, r)), n, Array.isArray(uv) ? uv : uvIn(uv, 0.5 + (flip * p[i]) / [w, h, d][i], 0.5 - p[j] / [w, h, d][j])];
    });
  })));
}
const solid = (colour) => () => flat(colour);
/** A face of its own picture on one side, one colour on the others. */
const faced = (place, colour, axis = 2, side = 1) => (a, s) => (a === axis && s === side ? place : flat(colour));
/** A flat ring or disc about +z, `thick` deep: its face takes a picture. */
function slab(radius, thick, { face, back, rim, spread, around = 40 }) {
  const bevel = min(0.0025, thick / 3), t = thick / 2;
  const turned = (profile, how) => move(lathe(profile, { around, spread, ...how }), [0, 0, 0], [90, 0, 0]);
  const top = turned([[radius - bevel, t], [radius * 0.66, t], [radius * 0.33, t], [0.0001, t]], { uv: (x, _, z) => (face.length === 2 ? face : uvIn(face, 0.5 + x / (2 * radius), 0.5 + z / (2 * radius))) });
  const side = turned([[0.0001, -t], [radius * 0.5, -t], [radius - bevel, -t], [radius, -t + bevel], [radius, t - bevel], [radius - bevel, t]], { uv: () => back });
  return [[rim.face ?? rim.material, top], [rim.material, side]];
}
/** Short strokes of light on a plane: what glass shows of itself. */
const glint = (r, from, to, wide, z = 0) => rod(Array.from({ length: 9 }, (_, i) => { const a = ((from + ((to - from) * i) / 8) * PI) / 180; return [r * cos(a), r * sin(a), z]; }), (t) => wide * (0.25 + sin(PI * t)), flat("white"), 6);

// ---------------------------------------------------------------- the cups
/** The parts of a cup: what its wall is made of by height, its lip, its handle and what is in it. */
function cup(name, { wallOf, rim, outPlace, inPlace }) {
  const c = CUPS[name], lip = c.solid.findIndex(([, y]) => y === c.rim), outer = fine(c.solid.slice(0, lip + 1)), inner = fine(c.solid.slice(lip));
  const out = [];
  // The wall, cut where its material changes.
  let from = 0;
  for (let i = 1; i < outer.length; i++) if (i === outer.length - 1 || wallOf(outer[i][1]) !== wallOf(outer[i + 1][1])) {
    const whole = lathe(outer, { ax: c.ax, place: outPlace }), row = whole.pos.length / outer.length, part = empty();
    part.pos = whole.pos.slice(from * row, (i + 1) * row); part.nor = whole.nor.slice(from * row, (i + 1) * row); part.uv = whole.uv.slice(from * row, (i + 1) * row);
    part.idx = whole.idx.filter((_, k, all) => { const t = all.slice(k - (k % 3), k - (k % 3) + 3); return t.every((v) => v >= from * row && v < (i + 1) * row); }).map((v) => v - from * row);
    out.push([wallOf(outer[i][1]), part]);
    from = i;
  }
  out.push([wallOf(c.rim), lathe(inner, { ax: c.ax, place: inPlace })]);
  out.push([rim.material, rod(ring(c.mouth, c.rim - 0.0001, { ax: c.ax }), () => rim.wide, rim.uv, 8)]);
  const inside = c.solid.slice(lip).filter(([, y]) => y > c.tea - 0.008);
  const wide = curve(inside.slice(-2).map(([r, y]) => [y, r]).reverse(), 0.5)[1];
  out.push(["tea", disc(wide, c.tea, c.ax, name === "cup" ? "tea" : "bloodTea")]);
  return out;
}
const handlePath = (c) => smoothed(c.handle).map(([x, y]) => [x, y, 0]);
const swell = (r) => (t) => r * (1 + 0.45 * Math.pow(Math.abs(2 * t - 1), 5));

function porcelain() {
  const c = CUPS.cup;
  const parts = cup("cup", { wallOf: () => "porcelain", rim: { material: "gold", wide: 0.0012, uv: flat("gold") }, outPlace: "cupOut", inPlace: "cupIn" });
  parts.push(["gold", rod(handlePath(c), swell(c.tube), flat("gold"))]);
  parts.push(["gold", rod(ring(0.0213, -0.0393, { ax: c.ax }), () => 0.0008, flat("goldDeep"), 8)]);
  return parts;
}
function blackCup() {
  const c = CUPS.blood_cup;
  const parts = cup("blood_cup", { wallOf: (y) => (y < -0.022 ? "silver" : "lacquer"), rim: { material: "silver", wide: 0.0017, uv: flat("silver") }, outPlace: "bloodOut", inPlace: "bloodIn" });
  parts.push(["silver", rod(handlePath(c), swell(c.tube), flat("silver"))]);
  // A thorn of silver where the handle turns, and a knot where the stem begins.
  parts.push(["silver", rod([[-0.0128, -0.0014, 0], [-0.0165, -0.0028, 0], [-0.0196, -0.0058, 0], [-0.0212, -0.0098, 0]], (t) => 0.0027 * (1 - t) + 0.0002, flat("silver"), 8)]);
  parts.push(["silver", rod(ring(0.0085, -0.0218, { ax: c.ax }), () => 0.0016, flat("silver"), 8)]);
  return parts;
}

// ---------------------------------------------------------------- the saucers
/** Under it, out over the lip and back in on top to the well where the cup stands. */
const UNDER = [[0.0001, 0.0015], [0.027, 0.0015], [0.03, 0], [0.036, 0], [0.039, 0.0022], [0.05, 0.0052], [0.062, 0.0115], [0.0638, 0.0134]];
const TOP = [[0.0638, 0.0134], [0.0626, 0.0141], [0.05, 0.0087], [0.033, 0.0051], [0.0262, 0.0047], [0.024, 0.0036], [0.012, 0.0036], [0.0001, 0.0036]];
const topView = (place) => (x, _, z) => uvIn(place, 0.5 + x / 0.129, 0.5 + z / 0.129);
/** Eight sides, a corner to each side of the front. */
const octagon = (a) => cos(PI / 8) / cos((((a % (PI / 4)) + PI / 4) % (PI / 4)) - PI / 8);
function saucer(name, { material, rim, place, spread, under = material }) {
  const around = 64;
  return [
    [under, lathe(fine(UNDER, 2), { around, spread, uv: () => flat(under === "silver" ? "silver" : material) })],
    [material, lathe(fine(TOP, 2), { around, spread, uv: topView(place) })],
    [rim.material, rod(ring(0.0633, 0.01385, { spread, steps: around }), () => rim.wide, rim.uv, 8)],
    [rim.material, rod(ring(0.033, 0.00035, { spread, steps: around }), () => 0.0007, rim.uv, 6)],
  ];
}

// ---------------------------------------------------------------- pictures
/** Heights of the outer wall on its picture, as a share of its way from under the foot to the lip. */
const heightOn = (name) => {
  const c = CUPS[name], way = fine(c.solid.slice(0, c.solid.findIndex(([, y]) => y === c.rim) + 1));
  const long = [0];
  for (let i = 1; i < way.length; i++) long.push(long[i - 1] + hypot(way[i][0] - way[i - 1][0], way[i][1] - way[i - 1][1]));
  return (y) => { const i = way.findIndex(([, h], k) => k > 3 && h >= y); return (256 * long[i < 0 ? way.length - 1 : i]) / long.at(-1); };
};
/** Where an angle is on the picture of a wall: degrees from the handle's far side towards who looks at her. */
const turned = (deg) => (1024 * (deg + 90)) / 360;
const rect = (y, high, colour, more = "") => `<rect x="0" y="${y}" width="1024" height="${high}" fill="${colour}" ${more}/>`;
const stroke = (d, colour, wide, more = "") => `<path d="${d}" fill="none" stroke="${colour}" stroke-width="${wide}" stroke-linecap="round" stroke-linejoin="round" ${more}/>`;
const dotAt = (x, y, r, colour) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${colour}"/>`;
/** A six-armed flake of `r` pixels: arms with two pairs of branches, and a small stone in the middle. */
function flake(x, y, r, colour, core) {
  const arm = [[0, 0, 0, -r], [0, -r * 0.45, -r * 0.24, -r * 0.68], [0, -r * 0.45, r * 0.24, -r * 0.68], [0, -r * 0.72, -r * 0.17, -r * 0.9], [0, -r * 0.72, r * 0.17, -r * 0.9]];
  const arms = (wide, ink) => [0, 60, 120, 180, 240, 300].map((a) => `<g transform="rotate(${a})">${arm.map(([a1, b1, c1, d1]) => stroke(`M${a1} ${b1}L${c1} ${d1}`, ink, wide)).join("")}</g>`).join("");
  return `<g transform="translate(${x} ${y}) scale(1 0.9)">${arms(r * 0.17, colour)}${dotAt(0, 0, r * 0.22, colour)}${dotAt(0, 0, r * 0.11, core)}</g>`;
}
/** The pictures of the other things. */
function otherPictures() {
  const F = FLATS, fill = (w, h, c) => `<rect width="${w}" height="${h}" fill="${c}"/>`;
  const drop = (x, y, r, colour, light) => `<path d="M${x} ${y - r * 1.5}C${x + r * 0.25} ${y - r * 0.9} ${x + r} ${y - r * 0.2} ${x + r} ${y + r * 0.35}A${r} ${r} 0 0 1 ${x - r} ${y + r * 0.35}C${x - r} ${y - r * 0.2} ${x - r * 0.25} ${y - r * 0.9} ${x} ${y - r * 1.5}Z" fill="${colour}"/>${dotAt(x - r * 0.38, y + r * 0.2, r * 0.22, light)}`;
  const frame = (w, h, inset, colour, wide) => `<rect x="${inset}" y="${inset}" width="${w - 2 * inset}" height="${h - 2 * inset}" rx="${inset * 0.6}" fill="none" stroke="${colour}" stroke-width="${wide}"/>`;
  const snow = (x, y, r, colour, core) => flake(x, y, r, colour, core);
  const ticks = (n, from, to, colour, wide) => Array.from({ length: n }, (_, i) => { const a = (i / n) * TAU; return stroke(`M${128 + from * sin(a)} ${128 - from * cos(a)}L${128 + to * sin(a)} ${128 - to * cos(a)}`, colour, i % (n / 4) ? wide : wide * 1.8); }).join("");
  const clock = (ground, ink, hand, mark) => `${fill(256, 256, ground)}<circle cx="128" cy="128" r="116" fill="none" stroke="${ink}" stroke-width="5"/>${ticks(12, 90, 108, ink, 7)}${stroke("M128 128L90 96", hand, 13)}${stroke("M128 128L150 56", hand, 9)}${dotAt(128, 128, 11, mark)}`;
  const lines = (w, y, n, gap, colour) => Array.from({ length: n }, (_, i) => stroke(`M${w * 0.16} ${y + i * gap}L${w * (i % 3 === 2 ? 0.6 : 0.84)} ${y + i * gap}`, colour, 7)).join("");
  // An anime eye on her skin: brow, heavy upper lash, the iris darker above, two lights in it.
  const eye = (top, low, lash) => `${fill(128, 128, "#ffe2d6")}<path d="M18 70Q34 38 70 40Q102 42 112 66Q96 96 64 96Q32 94 18 70Z" fill="#ffffff"/><clipPath id="c${low.slice(1)}"><path d="M18 70Q34 38 70 40Q102 42 112 66Q96 96 64 96Q32 94 18 70Z"/></clipPath><g clip-path="url(#c${low.slice(1)})"><ellipse cx="66" cy="68" rx="27" ry="31" fill="${top}"/><ellipse cx="66" cy="80" rx="23" ry="18" fill="${low}"/><ellipse cx="66" cy="66" rx="10" ry="13" fill="#22102c"/>${dotAt(55, 56, 8, "#ffffff")}${dotAt(78, 84, 4.5, "#ffffff")}</g>${stroke("M14 68Q34 34 72 36Q104 38 116 66", lash, 9)}${stroke("M110 58L121 50", lash, 5)}${stroke("M42 96Q64 102 88 94", lash, 2.5)}${stroke("M26 26Q60 12 100 22", "#8c7590", 3.5)}`;
  return {
    eye: eye("#4a2e96", "#9a80f0", "#3b2a55"), bloodEye: eye("#7a0716", "#f0435a", "#241018"),
    cover: `${fill(384, 256, F.violet)}${frame(384, 256, 20, F.gold, 9)}${frame(384, 256, 36, F.goldDeep, 3)}${snow(192, 128, 62, "#fbf9ff", F.gold)}`,
    bloodCover: `${fill(384, 256, F.lacquer)}${frame(384, 256, 20, F.silver, 8)}${stroke("M60 60L96 96M324 60L288 96M60 196L96 160M324 196L288 160", F.silverDeep, 6)}<circle cx="192" cy="128" r="62" fill="none" stroke="${F.silver}" stroke-width="7"/>${drop(192, 126, 32, F.red, "#ffc0c8")}`,
    page: `${fill(256, 256, F.cream)}${lines(256, 46, 8, 24, "#8d82a8")}`,
    dial: clock("#fbf8ff", "#4f418f", "#2a2150", F.goldDeep), bloodDial: clock("#1d141c", F.silver, F.red, F.silver),
    card: `${fill(192, 256, F.porcelain)}${frame(192, 256, 16, F.violet, 8)}${snow(96, 82, 40, "#6a63c4", "#f4c96a")}${lines(192, 150, 3, 28, "#8d82a8")}`,
    bloodCard: `${fill(192, 256, F.lacquer)}${frame(192, 256, 16, F.red, 7)}${drop(96, 92, 30, F.red, "#ffc0c8")}${lines(192, 160, 3, 28, F.silverDeep)}`,
    phone: `${fill(192, 384, F.porcelain)}<path d="M0 270Q96 215 192 250V384H0Z" fill="${F.violet}"/><path d="M0 270Q96 215 192 250" fill="none" stroke="${F.goldDeep}" stroke-width="7"/>${snow(96, 118, 42, "#6a63c4", "#f4c96a")}${stroke("M22 30L22 150", "#ffffff", 9)}`,
    bloodPhone: `${fill(192, 384, F.lacquer)}${stroke("M0 268L192 214", F.red, 9)}${drop(96, 126, 32, F.red, "#ffc0c8")}${stroke("M24 40L24 150", "#9a8fae", 8)}`,
    ear: `${fill(128, 128, F.violet)}<circle cx="64" cy="64" r="54" fill="none" stroke="${F.gold}" stroke-width="7"/>${snow(64, 64, 38, "#fbf9ff", F.gold)}`,
    bloodEar: `${fill(128, 128, F.lacquer)}<circle cx="64" cy="64" r="54" fill="none" stroke="${F.silver}" stroke-width="6"/>${drop(64, 68, 25, F.red, "#ffc0c8")}`,
    coin: `${fill(128, 128, F.gold)}<circle cx="64" cy="64" r="45" fill="none" stroke="${F.goldDeep}" stroke-width="7"/>${snow(64, 64, 32, "#fff3cc", F.goldDeep)}${stroke("M24 52A42 42 0 0 1 50 24", "#fffbe8", 9)}`,
    bloodCoin: `${fill(128, 128, F.silver)}<circle cx="64" cy="64" r="45" fill="none" stroke="${F.silverDeep}" stroke-width="7"/>${drop(64, 68, 24, F.red, "#ffc0c8")}${stroke("M24 52A42 42 0 0 1 50 24", "#ffffff", 9)}`,
    lid: `${fill(256, 256, F.porcelain)}${frame(256, 256, 18, F.violet, 6)}${[[62, 66], [196, 74], [70, 192], [190, 188]].map(([x, y]) => snow(x, y, 26, "#8272d2", "#f4c96a")).join("")}`,
    bloodLid: `${fill(256, 256, F.lacquer)}${[[78, 70], [186, 80], [66, 178], [178, 190]].map(([x, y]) => drop(x, y, 15, F.red, "#ffc0c8")).join("")}`,
    wood: `${fill(512, 128, F.wood)}${[0, 43, 86].map((y) => stroke(`M0 ${y}H512`, "#8a5f34", 6)).join("")}${[[40, 20, 130], [250, 24, 90], [120, 64, 160], [330, 70, 120], [30, 108, 90], [280, 106, 170]].map(([x, y, l]) => stroke(`M${x} ${y}q${l / 2} -7 ${l} 0`, "#a5774a", 4)).join("")}`,
    darkWood: `${fill(512, 128, "#4a2b30")}${[0, 43, 86].map((y) => stroke(`M0 ${y}H512`, "#1e0f14", 6)).join("")}${[[40, 20, 130], [250, 24, 90], [120, 64, 160], [330, 70, 120], [30, 108, 90], [280, 106, 170]].map(([x, y, l]) => stroke(`M${x} ${y}q${l / 2} -7 ${l} 0`, "#6b3f43", 4)).join("")}`,
  };
}
function pictures() {
  const h = heightOn("cup"), b = heightOn("blood_cup");
  const porcelainOut = [
    `<rect width="1024" height="256" fill="${FLATS.porcelain}"/>`,
    // Under the lip, a band of her violet between two hairlines of gold.
    rect(h(0.0033), h(0.0086) - h(0.0033), "#8f7fd4"), rect(h(0.0086), 3.5, FLATS.goldDeep), rect(h(0.0033) - 3.5, 3.5, FLATS.goldDeep),
    ...Array.from({ length: 24 }, (_, i) => { const x = i * (1024 / 24) + 12, y = (h(0.0033) + h(0.0086)) / 2; return `<path d="M${x} ${y - 5}L${x + 4} ${y}L${x} ${y + 5}L${x - 4} ${y}Z" fill="#f6f2ff"/>`; }),
    flake(turned(68), h(-0.0118), 36, "#6a63c4", "#f4c96a"),
    dotAt(turned(48), h(-0.0055), 4.5, "#8f7fd4"), dotAt(turned(90), h(-0.0182), 3.5, "#8f7fd4"), dotAt(turned(92), h(-0.0055), 2.5, "#8f7fd4"),
    rect(h(-0.0312), 3.5, FLATS.goldDeep),
    // The drawn light: a long stroke and a drop, as on her hair.
    stroke(`M${turned(30)} ${h(0.0002)}Q${turned(33)} ${h(-0.012)} ${turned(31)} ${h(-0.0215)}`, "#ffffff", 13), dotAt(turned(31.5), h(-0.027), 5.5, "#ffffff"),
  ].join("");
  const black = "#2c232c";
  const blackOut = [
    `<rect width="1024" height="256" fill="${black}"/>`,
    // Black, wine over its foot and a broad light lip, so that it reads against her black dress. Here the foot is at 0 and the lip at 256.
    rect(0, b(-0.0222), FLATS.silver), rect(b(-0.0358), b(-0.0332) - b(-0.0358), FLATS.silverDeep), rect(b(-0.0222), 62, "#8c1830"), rect(b(-0.0222) + 62, 4, FLATS.silver),
    rect(190, 66, "#e8ebfa"), rect(178, 12, FLATS.red),
    // One drop hangs from the line.
    `<path d="M${turned(68)} 180C${turned(68) + 3} 165 ${turned(68) + 14} 150 ${turned(68)} 142C${turned(68) - 14} 150 ${turned(68) - 3} 165 ${turned(68)} 180Z" fill="${FLATS.red}"/>`, dotAt(turned(68) - 3.5, 153, 3, "#ffb0ba"),
    stroke(`M${turned(34)} 222Q${turned(40)} 160 ${turned(48)} 138`, "#ffffff", 9), dotAt(turned(56), 132, 4, "#ffffff"),
    stroke(`M${turned(34)} ${b(-0.033)}L${turned(34)} ${b(-0.0382)}`, "#ffffff", 14),
  ].join("");
  const teaArt = (body, edge, light, spark) => `<rect width="128" height="128" fill="${edge}"/><circle cx="64" cy="64" r="57" fill="${body}"/><path d="M24 72Q34 108 74 110Q44 96 40 66Z" fill="${light}"/><ellipse cx="84" cy="42" rx="10" ry="5" transform="rotate(30 84 42)" fill="${spark}"/><circle cx="96" cy="58" r="3" fill="${spark}"/>`;
  const circle = (r, colour, wide) => `<circle cx="128" cy="128" r="${r * 1984}" fill="none" stroke="${colour}" stroke-width="${wide}"/>`;
  return {
    cupOut: porcelainOut,
    cupIn: `<rect width="1024" height="128" fill="#ece8f7"/><rect y="0" width="1024" height="7" fill="#e6b95e"/><rect y="20" width="1024" height="3" fill="#8f7fd4"/>`,
    bloodOut: blackOut,
    bloodIn: `<rect width="1024" height="128" fill="#efe6ee"/><rect y="17" width="1024" height="6" fill="${FLATS.red}"/>`,
    saucer: `<rect width="256" height="256" fill="${FLATS.porcelain}"/>${circle(0.0545, "#8f7fd4", 17)}${circle(0.0598, FLATS.goldDeep, 3)}${circle(0.0492, FLATS.goldDeep, 3)}${Array.from({ length: 16 }, (_, i) => { const a = (i / 16) * TAU; return dotAt(128 + 0.0545 * 1984 * cos(a), 128 + 0.0545 * 1984 * sin(a), 3.5, "#f6f2ff"); }).join("")}${circle(0.026, FLATS.goldDeep, 3)}`,
    bloodSaucer: `<rect width="256" height="256" fill="${black}"/>${circle(0.059, "#e8ebfa", 26)}${circle(0.044, "#7c1428", 34)}<g fill="none" stroke="${FLATS.red}" stroke-width="5">${`<path d="M${Array.from({ length: 8 }, (_, i) => { const a = (i / 8) * TAU - PI / 2, r = 0.054 * 1984; return `${128 + r * cos(a)} ${128 + r * sin(a)}`; }).join("L")}Z"/>`}</g>${circle(0.027, FLATS.silverDeep, 3)}`,
    ...otherPictures(),
    tea: teaArt("#c4713a", "#8a431f", "#eba45c", "#fff0d2"),
    bloodTea: teaArt("#8e0f26", "#4a0512", "#c4223a", "#ffc4ca"),
  };
}

// ---------------------------------------------------------------- file
const look = materials(() => ({ index: 0 }));
const made = (name, how, shade, outline, outlineColour) => look(name, 0, { made: how, alpha: "OPAQUE", twoSided: false, shade, outline, outlineColour, shift: 0.04, toony: 0.88, soft: 2 });
const LOOKS = [
  made("porcelain", "cloth", "#c3b9e2", 0.00045, "#4b3a72"), made("gold", "metal", "#b4793c", 0.0003, "#5c3814"), made("tea", "eye", "#ffffff", 0),
  made("lacquer", "cloth", "#1a1119", 0.0005, "#0b0408"), made("silver", "metal", "#8389b0", 0.0003, "#2a2c46"),
  made("cloth", "cloth", "#b9aede", 0.00055, "#3b2d68"), made("dark", "cloth", "#6a4a62", 0.0006, "#12060c"), made("ink", "eye", "#ffffff", 0),
];
/** `objects`: name -> [[material, part]], each a node of its own. */
function write(file, objects, picture) {
  const views = [], accessors = [], chunks = [];
  let size = 0, triangles = 0;
  const view = (typed, target) => {
    const bytes = Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength);
    views.push({ buffer: 0, byteOffset: size, byteLength: bytes.length, ...(target && { target }) });
    chunks.push(bytes, Buffer.alloc((4 - (bytes.length % 4)) % 4));
    size += bytes.length + chunks.at(-1).length;
    return views.length - 1;
  };
  const put = (typed, componentType, type, count, more, target = 34962) => accessors.push({ bufferView: view(typed, target), componentType, count, type, ...more }) - 1;
  const meshes = Object.entries(objects).map(([name, parts]) => ({
    name,
    primitives: LOOKS.flatMap((l, material) => {
      const mine = parts.filter(([m]) => m === l.name).map(([, p]) => p);
      if (!mine.length) return [];
      const m = joined(mine), pos = m.pos.map((p) => p.map(Math.fround)), ends = (f) => [0, 1, 2].map((k) => pos.reduce((a, p) => f(a, p[k]), pos[0][k]));
      if (pos.length > 65535) throw new Error(`${name}: too many vertices`);
      triangles += m.idx.length / 3;
      return [{ material, indices: put(Uint16Array.from(m.idx), 5123, "SCALAR", m.idx.length, {}, 34963), attributes: { POSITION: put(Float32Array.from(pos.flat()), 5126, "VEC3", pos.length, { min: ends(min), max: ends(max) }), NORMAL: put(Float32Array.from(m.nor.flat()), 5126, "VEC3", pos.length), TEXCOORD_0: put(Float32Array.from(m.uv.flat()), 5126, "VEC2", pos.length) } }];
    }),
  }));
  const image = view(picture);
  const json = Buffer.from(JSON.stringify({
    asset: { version: "2.0", generator: "scripts/build-objects.mjs" }, extensionsUsed: ["VRMC_materials_mtoon", "KHR_materials_unlit"], scene: 0, scenes: [{ nodes: meshes.map((_, i) => i) }],
    nodes: meshes.map((m, i) => ({ name: m.name, mesh: i })), meshes, materials: LOOKS,
    images: [{ name: "paint", mimeType: "image/png", bufferView: image }], textures: [{ sampler: 0, source: 0 }], samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 }],
    accessors, bufferViews: views, buffers: [{ byteLength: size }],
  }));
  const text = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, " ")]);
  const word = (...all) => { const b = Buffer.alloc(all.length * 4); all.forEach((x, i) => b.writeUInt32LE(x, i * 4)); return b; };
  fs.writeFileSync(file, Buffer.concat([word(0x46546c67, 2, 28 + text.length + size, text.length, 0x4e4f534a), text, word(size, 0x004e4942), ...chunks]));
  console.log(`${path.basename(file)}: ${(fs.statSync(file).size / 1024).toFixed(0)} KB, ${meshes.length} objects, ${triangles} triangles, paint ${(picture.length / 1024).toFixed(0)} KB`);
}

// ---------------------------------------------------------------- what else she holds
/** Ear cups and a band over her head; the origin is between her ears. */
function headphones() {
  const arc = (rx, ry, from, to, n = 24) => Array.from({ length: n + 1 }, (_, i) => { const a = ((from + ((to - from) * i) / n) * PI) / 180; return [rx * cos(a), ry * sin(a), 0]; });
  const cup = (s) => moved([
    ["porcelain", move(lathe([[0.0001, -0.013], [0.028, -0.013], [0.037, -0.006], [0.037, 0.006], [0.031, 0.012], [0.02, 0.014]], { uv: () => flat("porcelain") }), [0, 0, 0], [0, 0, -90])],
    ["cloth", move(rod(ring(0.025, -0.014), () => 0.0085, flat("violet"), 10), [0, 0, 0], [0, 0, -90])],
    ...moved(slab(0.022, 0.006, { face: "ear", back: flat("gold"), rim: { material: "gold", face: "porcelain" } }), [0.016, 0, 0], [0, 90, 0]),
    ["gold", move(rod(ring(0.0372, 0), () => 0.0016, flat("gold"), 8), [0, 0, 0], [0, 0, -90])],
  ].map(([m, p]) => [m, move(p, [0, 0, 0], [0, s < 0 ? 180 : 0, 0])]), [s * 0.119, 0, 0]);
  return [["porcelain", rod(arc(0.117, 0.132, 6, 174), () => 0.0065, flat("porcelain"), 10)], ["gold", rod(arc(0.1235, 0.1385, 34, 146), () => 0.0022, flat("gold"), 8)], ...cup(1), ...cup(-1)];
}
function bloodHeadphones() {
  const arc = (rx, ry, from, to, n = 24) => Array.from({ length: n + 1 }, (_, i) => { const a = ((from + ((to - from) * i) / n) * PI) / 180; return [rx * cos(a), ry * sin(a), 0]; });
  const hex = (a) => cos(PI / 6) / cos((((a % (PI / 3)) + PI / 3) % (PI / 3)) - PI / 6);
  const cup = (s) => moved([
    ["lacquer", move(lathe([[0.0001, -0.013], [0.028, -0.013], [0.039, -0.006], [0.039, 0.006], [0.031, 0.013], [0.02, 0.015]], { uv: () => flat("lacquer"), spread: hex }), [0, 0, 0], [0, 0, -90])],
    ["dark", move(rod(ring(0.025, -0.014), () => 0.0085, flat("wine"), 10), [0, 0, 0], [0, 0, -90])],
    ...moved(slab(0.022, 0.006, { face: "bloodEar", back: flat("silver"), rim: { material: "silver", face: "lacquer" } }), [0.017, 0, 0], [0, 90, 0]),
    ["silver", move(rod(ring(0.0395, 0, { spread: hex, steps: 48 }), () => 0.0016, flat("silver"), 8), [0, 0, 0], [0, 0, -90])],
  ].map(([m, p]) => [m, move(p, [0, 0, 0], [0, s < 0 ? 180 : 0, 0])]), [s * 0.119, 0, 0]);
  const thorn = (deg, long) => { const a = (deg * PI) / 180, at = [0.119 * cos(a), 0.134 * sin(a), 0], out = unit([cos(a) / 0.119, sin(a) / 0.134, 0]); return ["silver", rod([at, add(at, mul(out, long * 0.55)), add(at, mul(out, long))], (t) => 0.0042 * (1 - t) + 0.0003, flat("silver"), 8)]; };
  return [["lacquer", rod(arc(0.117, 0.132, 6, 174), () => 0.006, flat("lacquer"), 10)], ...[[68, 0.022], [81, 0.014], [112, 0.018]].map(([a, l]) => thorn(a, l)), ...cup(1), ...cup(-1)];
}
/** Open in her hands: +z is its cover, away from her; the spine is upright through the origin. */
function book({ cover, coverColour, edge, place, wide, high, thick, corners }) {
  const leaf = (s) => moved([
    [cover, block([wide, high, 0.0045], 0.002, (a, side) => (a === 2 && side === 1 ? place : flat(coverColour)))],
    ["porcelain", move(block([wide - 0.007, high - 0.008, thick], 0.0025, (a, side) => (a === 2 && side === -1 ? "page" : flat("cream"))), [-s * 0.002, 0, -0.0022 - thick / 2])],
    ...[1, -1].map((y) => [corners, move(block([0.013, 0.013, 0.0062], 0.002, solid(edge)), [s * (wide / 2 - 0.0055), y * (high / 2 - 0.0055), 0])]),
  ], [0, 0, 0], [0, 0, 0]).map(([m, p]) => [m, move(move(p, [s * (wide / 2 + 0.001), 0, 0]), [0, 0, 0], [0, s * 17, 0])]);
  return [...leaf(1), ...leaf(-1), [cover, rod([[0, -high / 2, 0.001], [0, 0, 0.0015], [0, high / 2, 0.001]], () => 0.0055, flat(coverColour), 8)]];
}
const ribbon = (points, wide, colour, material = "cloth") => [material, rod(points, () => wide, flat(colour), 8)];
/** A bow of two loops and two tails lying on a lid at height `y`. */
const bowOn = (y, colour, material, size = 1) => [
  ...[1, -1].map((s) => ribbon([[0, y, 0], [s * 0.02, y + 0.022, 0.004], [s * 0.043, y + 0.024, 0.004], [s * 0.046, y + 0.01, 0.006], [s * 0.026, y + 0.004, 0.006], [0, y + 0.002, 0]].map((p) => [p[0] * size, y + (p[1] - y) * size, p[2] * size]), 0.0048 * size, colour, material)),
  ...[1, -1].map((s) => ribbon([[0, y + 0.002, 0.004], [s * 0.02, y + 0.004, 0.035], [s * 0.034, y - 0.004, 0.06], [s * 0.038, y - 0.022, 0.066]], 0.004 * size, colour, material)),
  [material, move(block([0.018, 0.015, 0.018], 0.007, solid(colour)), [0, y + 0.004, 0])],
];
function gift() {
  return [
    ["porcelain", block([0.128, 0.082, 0.1], 0.006, solid("porcelain"))],
    ["porcelain", move(block([0.14, 0.026, 0.112], 0.005, faced("lid", "porcelain", 1, 1)), [0, 0.046, 0])],
    ["cloth", block([0.022, 0.0832, 0.1016], 0.001, solid("violet"))], ["cloth", block([0.1296, 0.0832, 0.02], 0.001, solid("violet"))],
    ["cloth", move(block([0.023, 0.0278, 0.1136], 0.001, solid("violet")), [0, 0.046, 0])], ["cloth", move(block([0.1416, 0.0278, 0.021], 0.001, solid("violet")), [0, 0.046, 0])],
    ["gold", move(rod([[-0.0705, 0, 0.0565], [0, 0, 0.0568], [0.0705, 0, 0.0565]], () => 0.0012, flat("gold"), 6), [0, 0.033, 0])],
    ...bowOn(0.06, "violet", "cloth"),
  ];
}
/** A six-sided box tied with red. */
function bloodGift() {
  const hex = (a) => cos(PI / 6) / cos((((a % (PI / 3)) + PI / 3) % (PI / 3)) - PI / 6);
  const drum = (r, low, high, place) => [
    lathe([[0.0001, low], [r - 0.004, low], [r, low + 0.004], [r, high - 0.004], [r - 0.004, high]], { spread: hex, around: 48, uv: () => flat("lacquer") }),
    lathe([[r - 0.004, high], [r * 0.6, high], [r * 0.3, high], [0.0001, high]], { spread: hex, around: 48, uv: (x, _, z) => (place ? uvIn(place, 0.5 + x / (2 * r), 0.5 + z / (2 * r)) : flat("lacquer")) }),
  ];
  return [
    ["lacquer", joined(drum(0.068, -0.045, 0.036))], ["lacquer", joined(drum(0.074, 0.032, 0.06, "bloodLid"))],
    ...[0, 1, 2].map((k) => ["dark", move(block([0.015, 0.003, 0.131], 0.001, solid("red")), [0, 0.0605 - k * 0.0001, 0], [0, k * 60, 0])]),
    ...[0, 1, 2, 3, 4, 5].map((k) => ["dark", move(move(block([0.013, 0.076, 0.003], 0.001, solid("red")), [0, -0.0045, 0.0598]), [0, 0, 0], [0, k * 60, 0])]),
    ...[0, 1, 2, 3, 4, 5].map((k) => ["silver", move(rod([[0, -0.044, 0.0682], [0, -0.006, 0.0682], [0, 0.031, 0.0682]], () => 0.0017, flat("silver"), 6), [0, 0, 0], [0, k * 60 + 30, 0])]),
    ["silver", rod(ring(0.0682, -0.043, { spread: hex, steps: 48 }), () => 0.0017, flat("silver"), 6)],
    ["silver", rod(ring(0.0742, 0.033, { spread: hex, steps: 48 }), () => 0.0015, flat("silver"), 6)],
    ...bowOn(0.061, "red", "dark"),
  ];
}
/** A small chest of pale wood with gold at its corners. */
function chest() {
  const [w, h, d] = [0.24, 0.12, 0.17];
  return [
    ["porcelain", block([w, h, d], 0.008, (a) => (a === 2 ? "wood" : flat(a === 1 ? "woodTop" : "woodSide")))],
    ...[1, -1].map((s) => ["gold", move(block([0.017, h + 0.004, d + 0.004], 0.003, solid("gold")), [s * 0.078, 0, 0])]),
    ...[1, -1].flatMap((x) => [1, -1].flatMap((y) => [1, -1].map((z) => ["gold", move(block([0.026, 0.026, 0.026], 0.005, solid("gold")), [x * (w / 2 - 0.009), y * (h / 2 - 0.009), z * (d / 2 - 0.009)])]))),
    ["gold", move(block([w + 0.004, 0.008, d + 0.004], 0.002, solid("goldDeep")), [0, 0.032, 0])],
    ...moved(slab(0.021, 0.007, { face: "ear", back: flat("gold"), rim: { material: "gold", face: "porcelain" } }), [0, 0.022, d / 2 + 0.003]),
  ];
}
/** A dark coffer with a round lid and bands of iron. */
function coffer() {
  const [w, h, d] = [0.23, 0.11, 0.16];
  const lid = (long, r, colour) => move(lathe([[0.0001, -long / 2], [r - 0.004, -long / 2], [r, -long / 2 + 0.004], [r, long / 2 - 0.004], [r - 0.004, long / 2], [0.0001, long / 2]], { uv: (x, y) => (colour ? flat(colour) : uvIn("darkWood", 0.5 + y / long, 0.5 + x / (3 * r))) }), [0, 0, 0], [0, 0, -90]);
  return [
    ["lacquer", move(block([w, h, d], 0.006, (a) => (a === 2 ? "darkWood" : flat(a === 1 ? "darkTop" : "darkSide"))), [0, -0.022, 0])],
    ["lacquer", move(lid(w, d / 2 - 0.002), [0, 0.033, 0])],
    ...[1, -1, 0].flatMap((s) => [["silver", move(lid(0.012, d / 2 + 0.001, "silverDeep"), [s * 0.094, 0.033, 0])], ["silver", move(block([0.012, h + 0.003, d + 0.003], 0.002, solid("silverDeep")), [s * 0.094, -0.022, 0])]]),
    ["silver", move(block([w + 0.004, 0.01, d + 0.004], 0.002, solid("silver")), [0, 0.033, 0])],
    ...moved(slab(0.021, 0.007, { face: "bloodEar", back: flat("silver"), rim: { material: "silver", face: "lacquer" } }), [0, 0.018, d / 2 + 0.004]),
  ];
}
/** A closed notebook she writes in: +y of it is the written page, the origin under its middle. */
function notebook({ cover, colour, edge, clasp, line }) {
  const frame = [[-0.038, -0.054], [0.04, -0.054], [0.04, 0.054], [-0.038, 0.054], [-0.038, -0.054]].flatMap((p, i, all) => (i ? [[(all[i - 1][0] + p[0]) / 2, -0.0004, (all[i - 1][1] + p[1]) / 2], [p[0], -0.0004, p[1]]] : [[p[0], -0.0004, p[1]]]));
  return [
    [clasp, rod(frame, () => 0.0015, flat(line), 6)],
    [cover, move(block([0.104, 0.005, 0.134], 0.002, solid(colour)), [0, 0.0025, 0])],
    ["porcelain", move(block([0.096, 0.008, 0.126], 0.0015, (a, s) => (a === 1 && s === 1 ? "page" : flat("cream"))), [0, 0.009, 0])],
    [cover, rod([[-0.052, 0.008, -0.067], [-0.052, 0.008, 0], [-0.052, 0.008, 0.067]], () => 0.0066, flat(colour), 8)],
    ...[1, -1].map((z) => [clasp, move(block([0.014, 0.0062, 0.014], 0.002, solid(edge)), [0.0455, 0.0025, z * 0.0605])]),
    ...[-0.04, 0, 0.04].map((z) => [clasp, rod([[-0.0595, 0.004, z], [-0.0585, 0.0145, z], [-0.05, 0.0152, z]], () => 0.0013, flat(edge), 6)]),
  ];
}
/** The nib is at the origin; it rises along +y. */
const pen = () => [
  ["gold", rod([[0, 0, 0], [0, 0.009, 0], [0, 0.017, 0]], (t) => 0.0006 + 0.0036 * t, flat("gold"), 8)],
  ["porcelain", rod([[0, 0.018, 0], [0, 0.05, 0], [0, 0.095, 0]], () => 0.0048, flat("porcelain"), 10)],
  ["cloth", rod([[0, 0.096, 0], [0, 0.122, 0], [0, 0.148, 0]], (t) => 0.0054 - 0.0012 * t, flat("violet"), 10)],
  // A small star of ice in gold at its end.
  ...[0, 60, 120].map((a) => ["gold", move(rod([[0, -0.011, 0], [0, 0, 0], [0, 0.011, 0]], (t) => 0.0006 + 0.0016 * sin(PI * t), flat("gold"), 6), [0, 0.158, 0], [0, 0, a])]),
  ...[0.019, 0.096].map((y) => ["gold", rod(ring(0.005, y, { steps: 16 }), () => 0.0012, flat("gold"), 6)]),
  ["gold", rod([[0.0048, 0.145, 0], [0.0068, 0.125, 0], [0.0068, 0.1, 0]], () => 0.0011, flat("gold"), 6)],
];
/** A black quill: a shaft of red and a blade of feather on each side of it. */
function quill() {
  const spine = (t) => [0.008 * t * t, 0.014 + 0.128 * t, 0];
  const vane = (s) => { const n = 18, part = grid(n, 3, (u, v) => { const wide = 0.015 * sin(PI * clamp((u - 0.14) / 0.86)) ** 0.7 * (s > 0 ? 1 : 0.72) * (1 - 0.3 * Math.max(0, sin(u * 34)) ** 8), p = spine(u); return [[p[0] + s * wide * v, p[1] - wide * v * 0.55, -0.001 * v], [0, 0, 1], flat("wine")]; }); return part; };
  const both = (part) => joined([move(part, [0, 0, 0.0007]), { ...move(part, [0, 0, -0.0007]), nor: part.nor.map((n) => mul(n, -1)), idx: part.idx.flatMap((_, i, all) => (i % 3 ? [] : [all[i], all[i + 2], all[i + 1]])) }]);
  return [
    ["silver", rod([[0, 0, 0], [0, 0.009, 0], [0, 0.016, 0]], (t) => 0.0006 + 0.0028 * t, flat("silver"), 8)],
    ["dark", rod(Array.from({ length: 9 }, (_, i) => spine(i / 8)), (t) => 0.0028 * (1 - t) + 0.0007, flat("red"), 8)],
    ["dark", both(vane(1))], ["dark", both(vane(-1))],
  ];
}
/** +z is its back, away from her ear; the origin in its middle. */
function phone() {
  return [
    ["porcelain", block([0.064, 0.132, 0.0095], 0.0085, faced("phone", "porcelain"))],
    ["ink", move(block([0.055, 0.118, 0.001], 0.0005, solid("screen")), [0, 0, -0.0048])],
    ["gold", rod([[0.032, -0.056, 0], [0.032, 0, 0], [0.032, 0.056, 0]], () => 0.0017, flat("gold"), 8)],
    ...moved(slab(0.0095, 0.003, { face: flat("screen"), back: flat("gold"), rim: { material: "gold", face: "porcelain" } }), [-0.015, 0.046, 0.0058]),
    ["ink", move(glint(0.0055, 100, 165, 0.0009), [-0.015, 0.046, 0.0078])],
    ["gold", rod([[-0.024, -0.064, 0], [-0.038, -0.078, 0], [-0.041, -0.094, 0]], () => 0.0008, flat("gold"), 6)],
    ...moved(slab(0.01, 0.004, { face: "ear", back: flat("gold"), rim: { material: "gold", face: "porcelain" } }), [-0.041, -0.104, 0]),
  ];
}
/** Black, its corners cut, with a drop of red on a chain. */
function bloodPhone() {
  const w = 0.032, h = 0.067, c = 0.013, outline = [[-w, -h + c], [-w + c, -h], [w - c, -h], [w, -h + c], [w, h - c], [w - c, h], [-w + c, h], [-w, h - c], [-w, -h + c]];
  return [
    ["lacquer", prism(outline.slice(0, -1), 0.0095, "bloodPhone", "lacquer")],
    ["ink", move(block([0.052, 0.11, 0.001], 0.0005, solid("screen")), [0, 0, -0.0049])],
    ["silver", rod(outline.map(([x, y]) => [x, y, 0.0048]), () => 0.0013, flat("silver"), 6)],
    ["silver", rod([[-0.022, -0.065, 0], [-0.036, -0.08, 0], [-0.039, -0.094, 0]], () => 0.0008, flat("silver"), 6)],
    ["dark", rod([[-0.039, -0.094, 0], [-0.0392, -0.106, 0], [-0.039, -0.116, 0]], (t) => 0.001 + 0.0065 * sin(PI * clamp(t * 0.8)) * (0.3 + t), flat("red"), 10)],
  ];
}
/** A convex outline drawn out to `thick`, its front with a picture. */
function prism(outline, thick, place, colour) {
  const t = thick / 2, xs = outline.map((p) => p[0]), ys = outline.map((p) => p[1]), [left, low, wide, tall] = [min(...xs), min(...ys), max(...xs) - min(...xs), max(...ys) - min(...ys)];
  const n = outline.length, ring = (i) => outline[((i % n) + n) % n];
  const cap = (z) => { const part = grid(n, 1, (u, v) => { const [x, y] = ring(Math.round(u * n)); return [[x * (1 - v), y * (1 - v), z], [0, 0, z > 0 ? 1 : -1], z > 0 ? uvIn(place, (x * (1 - v) - left) / wide, 1 - (y * (1 - v) - low) / tall) : flat(colour)]; }); return part; };
  const out = (i) => unit([ring(i)[0], ring(i)[1], 0]);
  const wall = grid(n, 1, (u, v) => { const i = Math.round(u * n); return [[...ring(i), lerp(-t, t, v)], out(i), flat(colour)]; });
  return joined([cap(t), cap(-t), wall]);
}
/** A reading glass: the glass itself is only its light. The origin is in the middle of the glass. */
function lens({ metal, handle, handleColour, spread, spikes, eye }) {
  const circle = ring(0.047, 0, { spread, steps: 48 }).map(([x, , z]) => [x, z, 0]);
  return [
    [metal, rod(circle, () => 0.0052, flat(metal), 10)], [metal, rod(circle.map(([x, y]) => [x * 1.13, y * 1.13, 0]), () => 0.0016, flat(metal), 6)],
    // Her eye as the glass makes it: drawn, much larger than it is.
    ...moved(slab(0.045, 0.0016, { face: eye, back: flat("porcelain"), rim: { material: "ink" } }), [0, 0, -0.001]).map(([, part]) => ["ink", part]),
    ["ink", glint(0.036, 108, 162, 0.0017, 0.002)], ["ink", glint(0.036, 172, 188, 0.0014, 0.002)], ["ink", glint(0.034, -48, -24, 0.0012, 0.002)],
    [metal, rod([[0, -0.05, 0], [0, -0.058, 0], [0, -0.066, 0]], () => 0.0072, flat(metal), 10)],
    [handle, rod([[0, -0.067, 0], [0, -0.103, 0], [0, -0.142, 0]], (t) => 0.0064 + 0.0014 * sin(PI * t), flat(handleColour), 12)],
    [metal, rod([[0, -0.142, 0], [0, -0.148, 0], [0, -0.154, 0]], (t) => 0.0078 - 0.004 * t, flat(metal), 10)],
    ...(spikes ? [1, -1].map((s) => [metal, rod([[s * 0.008, -0.062, 0], [s * 0.02, -0.058, 0], [s * 0.029, -0.047, 0]], (t) => 0.0042 * (1 - t) + 0.0003, flat(metal), 8)]) : []),
  ];
}
/** The point at `t`, 0 to 1, of a line through `points`. */
const along = (points, t) => { const i = min(points.length - 2, Math.floor(t * (points.length - 1))), k = t * (points.length - 1) - i; return points[i].map((v, c) => lerp(v, points[i + 1][c], k)); };
/** A pocket watch, open, its chain below; +z is its face. */
function watch({ metal, face, inside, spread }) {
  return [
    ...slab(0.031, 0.012, { face, back: flat(metal), rim: { material: metal, face: "porcelain" }, spread }),
    [metal, move(rod(ring(0.031, 0, { spread, steps: 48 }), () => 0.0032, flat(metal), 8), [0, 0, 0.0045], [90, 0, 0])],
    [metal, rod([[0, 0.032, 0], [0, 0.038, 0], [0, 0.043, 0]], () => 0.0045, flat(metal), 8)],
    [metal, move(rod(ring(0.0075, 0, { steps: 20 }), () => 0.0014, flat(metal), 6), [0, 0.05, 0], [90, 0, 0])],
    // The chain, link by link, over the side of her palm and down.
    [metal, rod(Array.from({ length: 41 }, (_, i) => along([[0.006, 0.053, 0], [0.038, 0.048, -0.004], [0.052, 0.018, -0.012], [0.056, -0.022, -0.026], [0.056, -0.05, -0.052], [0.054, -0.062, -0.09]], i / 40)), (t) => 0.0008 + 0.0013 * Math.abs(sin(t * PI * 20)), flat(metal), 6)],
    // The lid, swung open to the far side of her thumb.
    ...moved(slab(0.031, 0.005, { face: inside, back: flat(metal), rim: { material: metal }, spread }), [-0.057, 0.004, 0.006], [0, 36, 0]),
  ];
}
/** A card of thick paper, its picture toward him. */
const card = (place, colour, edge) => [
  ["porcelain", block([0.078, 0.108, 0.0028], 0.0013, (a, s) => (a === 2 ? place : flat(colour)))],
  [edge === "gold" ? "gold" : "silver", rod([[-0.037, -0.052, 0], [0.037, -0.052, 0], [0.037, 0.052, 0], [-0.037, 0.052, 0], [-0.037, -0.052, 0]].flatMap((p, i, all) => (i ? [all[i - 1].map((v, k) => (v + p[k]) / 2), p] : [p])), () => 0.0012, flat(edge), 6)],
];
/** A stack of them. */
const deck = (place, colour, edge) => [
  // The cards under the top one stick out in steps, so that the stack shows from the front.
  ...[1, 2, 3].flatMap((k) => moved(card(place, colour, edge), [k * 0.0055, k * 0.0035, -0.004 - k * 0.0032], [0, 0, -k * 2.5])),
  ["porcelain", block([0.078, 0.108, 0.017], 0.0022, (a, s) => (a === 2 && s === 1 ? place : flat(a === 2 ? colour : "cream")))],
  ...[-0.006, 0, 0.006].map((z) => [edge === "gold" ? "gold" : "silver", rod([[-0.0395, -0.0545, z], [0, -0.0547, z], [0.0395, -0.0545, z]], () => 0.0007, flat(edge), 6)]),
];
/** A coin about +z, struck on both sides. */
const coin = (place, metal) => {
  const side = slab(0.024, 0.003, { face: place, back: flat(metal), rim: { material: metal, face: metal } });
  return [...moved(side, [0, 0, 0.0015]), ...moved(side, [0, 0, -0.0015], [0, 180, 0]), [metal, rod(ring(0.023, 0, { steps: 32 }).map(([x, , z]) => [x, z, 0]), () => 0.0028, flat(metal), 8)]];
};

write(path.join(MODELS, "objects.glb"), {
  cup: porcelain(), blood_cup: blackCup(),
  saucer: saucer("saucer", { material: "porcelain", rim: { material: "gold", wide: 0.0011, uv: flat("gold") }, place: "saucer" }),
  blood_saucer: saucer("blood_saucer", { material: "lacquer", rim: { material: "silver", wide: 0.0034, uv: flat("silver") }, place: "bloodSaucer", spread: octagon, under: "silver" }),
  headphones: headphones(), blood_headphones: bloodHeadphones(),
  book: book({ cover: "cloth", coverColour: "violet", edge: "gold", corners: "gold", place: "cover", wide: 0.092, high: 0.124, thick: 0.009 }),
  blood_book: book({ cover: "lacquer", coverColour: "lacquer", edge: "silver", corners: "silver", place: "bloodCover", wide: 0.084, high: 0.136, thick: 0.015 }),
  gift: gift(), blood_gift: bloodGift(), crate: chest(), blood_crate: coffer(),
  notebook: notebook({ cover: "cloth", colour: "violet", edge: "gold", clasp: "gold", line: "gold" }), blood_notebook: notebook({ cover: "lacquer", colour: "lacquer", edge: "silver", clasp: "silver", line: "red" }),
  pen: pen(), blood_pen: quill(), phone: phone(), blood_phone: bloodPhone(),
  lens: lens({ metal: "gold", handle: "porcelain", handleColour: "porcelain", eye: "eye" }), blood_lens: lens({ metal: "silver", handle: "lacquer", handleColour: "lacquer", spread: octagon, spikes: true, eye: "bloodEye" }),
  watch: watch({ metal: "gold", face: "dial", inside: "ear" }), blood_watch: watch({ metal: "silver", face: "bloodDial", inside: "bloodEar", spread: octagon }),
  card: card("card", "porcelain", "gold"), blood_card: card("bloodCard", "lacquer", "silver"),
  deck: deck("card", "porcelain", "gold"), blood_deck: deck("bloodCard", "lacquer", "silver"),
  ...Object.fromEntries(["", "_2", "_3", "_4", "_5"].flatMap((n) => [[`coin${n}`, coin("coin", "gold")], [`blood_coin${n}`, coin("bloodCoin", "silver")]])),
}, await paint(pictures()));
