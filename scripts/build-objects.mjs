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
const SHEET = 1024;
/** Where each picture is on the sheet, in pixels. */
const PLACES = {
  cupOut: [0, 0, 1024, 256], cupIn: [0, 256, 1024, 128], bloodOut: [0, 384, 1024, 256], bloodIn: [0, 640, 1024, 128],
  saucer: [0, 768, 256, 256], bloodSaucer: [256, 768, 256, 256], tea: [512, 768, 128, 128], bloodTea: [640, 768, 128, 128],
};
/** A place in a picture, both from 0 to 1. */
const uvIn = (place, u, v) => { const [x, y, w, h] = PLACES[place]; return [(x + 0.5 + clamp(u) * (w - 1)) / SHEET, (y + 0.5 + clamp(v) * (h - 1)) / SHEET]; };
const FLATS = { porcelain: "#f2effa", gold: "#e6b95e", goldDeep: "#c8913f", lacquer: "#2c232c", silver: "#cfd8ee", silverDeep: "#9aa3c4", red: "#d01a34" };
const flat = (name) => [(768 + 16 * Object.keys(FLATS).indexOf(name) + 8) / SHEET, (896 + 8) / SHEET];
const paint = (pictures) => {
  const art = Object.entries(pictures).map(([name, content]) => { const [x, y, w, h] = PLACES[name]; return `<svg x="${x}" y="${y}" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${content}</svg>`; }).join("");
  const plain = Object.values(FLATS).map((c, i) => `<rect x="${768 + 16 * i}" y="896" width="16" height="16" fill="${c}"/>`).join("");
  return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${SHEET}" height="${SHEET}">${art}${plain}</svg>`)).flatten({ background: "#808080" }).png({ compressionLevel: 9 }).toBuffer();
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
  const parts = cup("blood_cup", { wallOf: (y) => (y < -0.022 ? "silver" : "lacquer"), rim: { material: "silver", wide: 0.0008, uv: flat("silver") }, outPlace: "bloodOut", inPlace: "bloodIn" });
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
function saucer(name, { material, rim, place, spread }) {
  const around = 64;
  return [
    [material, joined([lathe(fine(UNDER, 2), { around, spread, uv: () => flat(material) }), lathe(fine(TOP, 2), { around, spread, uv: topView(place) })])],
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
    rect(b(0.0052), b(0.0075) - b(0.0052), FLATS.red), rect(b(0.0008), 2, FLATS.red),
    // One drop hangs from the line.
    `<path d="M${turned(68)} ${b(0.0052)}C${turned(68) + 3} ${b(0.001)} ${turned(68) + 14} ${b(-0.0045)} ${turned(68)} ${b(-0.0065)}C${turned(68) - 14} ${b(-0.0045)} ${turned(68) - 3} ${b(0.001)} ${turned(68)} ${b(0.0052)}Z" fill="${FLATS.red}"/>`, dotAt(turned(68) - 3.5, b(-0.0038), 3, "#ffb0ba"),
    rect(0, b(-0.0222), FLATS.silver), rect(b(-0.0358), b(-0.0332) - b(-0.0358), FLATS.silverDeep),
    stroke(`M${turned(34)} ${b(0.0036)}Q${turned(40)} ${b(-0.007)} ${turned(48)} ${b(-0.0125)}`, "#9a8fae", 9), dotAt(turned(56), b(-0.0148), 4, "#9a8fae"),
    stroke(`M${turned(34)} ${b(-0.033)}L${turned(34)} ${b(-0.0382)}`, "#ffffff", 14),
  ].join("");
  const teaArt = (body, edge, light, spark) => `<rect width="128" height="128" fill="${edge}"/><circle cx="64" cy="64" r="57" fill="${body}"/><path d="M24 72Q34 108 74 110Q44 96 40 66Z" fill="${light}"/><ellipse cx="84" cy="42" rx="10" ry="5" transform="rotate(30 84 42)" fill="${spark}"/><circle cx="96" cy="58" r="3" fill="${spark}"/>`;
  const circle = (r, colour, wide) => `<circle cx="128" cy="128" r="${r * 1984}" fill="none" stroke="${colour}" stroke-width="${wide}"/>`;
  return {
    cupOut: porcelainOut,
    cupIn: `<rect width="1024" height="128" fill="#ece8f7"/><rect y="0" width="1024" height="7" fill="#e6b95e"/><rect y="20" width="1024" height="3" fill="#8f7fd4"/>`,
    bloodOut: blackOut,
    bloodIn: `<rect width="1024" height="128" fill="#251a22"/><rect y="17" width="1024" height="5" fill="${FLATS.red}"/>`,
    saucer: `<rect width="256" height="256" fill="${FLATS.porcelain}"/>${circle(0.0545, "#8f7fd4", 17)}${circle(0.0598, FLATS.goldDeep, 3)}${circle(0.0492, FLATS.goldDeep, 3)}${Array.from({ length: 16 }, (_, i) => { const a = (i / 16) * TAU; return dotAt(128 + 0.0545 * 1984 * cos(a), 128 + 0.0545 * 1984 * sin(a), 3.5, "#f6f2ff"); }).join("")}${circle(0.026, FLATS.goldDeep, 3)}`,
    bloodSaucer: `<rect width="256" height="256" fill="${black}"/><g fill="none" stroke="${FLATS.red}" stroke-width="5">${`<path d="M${Array.from({ length: 8 }, (_, i) => { const a = (i / 8) * TAU - PI / 2, r = 0.054 * 1984; return `${128 + r * cos(a)} ${128 + r * sin(a)}`; }).join("L")}Z"/>`}</g>${circle(0.027, FLATS.silverDeep, 3)}`,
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

write(path.join(MODELS, "objects.glb"), {
  cup: porcelain(), blood_cup: blackCup(),
  saucer: saucer("saucer", { material: "porcelain", rim: { material: "gold", wide: 0.0011, uv: flat("gold") }, place: "saucer" }),
  blood_saucer: saucer("blood_saucer", { material: "lacquer", rim: { material: "silver", wide: 0.0014, uv: flat("silver") }, place: "bloodSaucer", spread: octagon }),
}, await paint(pictures()));
