// Builds the two small creatures that keep the girls company: a spirit cat for Neve and a round bat for Carmim.
//
//   SHARP_FROM=<temp dir> node scripts/build-familiars.mjs [cat|bat]
//
// Everything is made here, in units of the creature's own height, and written in metres to models/familiar-<name>.glb.
// Head and body are implicit surfaces, so limbs, muzzle and cheeks grow out of them without a seam; ears, tail, fur tufts and wings are
// lofts. The pet (blood-pet/rika/familiar.blood) and the panel (web/src/bichinho.js) move the bones by their names.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { add, clamp, cross, curve, dot, finish, lerp, mul, sheet, smooth, sub, unit } from "./pano.mjs";
import { linear, linearGradient, materials, radialGradient, sharp } from "./vroid.mjs";
import { ink } from "./enfeites.mjs";

const { PI, sin, cos, hypot, min, max, abs, floor, sqrt, sign, exp } = Math;
const MODELS = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "models");
/** Metres in one unit. */
const SIZE = 0.145;
const SIDES = [["L", 1], ["R", -1]];

// ---------------------------------------------------------------- shapes
const ball = ([x, y, z], [a, b, c]) => (p) => {
  const [u, v, w] = [p[0] - x, p[1] - y, p[2] - z];
  const k = hypot(u / a, v / b, w / c);
  return k < 1e-6 ? -min(a, b, c) : (k * (k - 1)) / hypot(u / (a * a), v / (b * b), w / (c * c));
};
/** A round limb from `a` to `b`. */
const limb = (a, b, ra, rb) => {
  const way = sub(b, a);
  const long = dot(way, way);
  return (p) => { const t = clamp(dot(sub(p, a), way) / long); return hypot(...sub(p, add(a, mul(way, t)))) - lerp(ra, rb, t); };
};
/** Two shapes that melt into each other over `k`. */
const melt = (a, b, k) => { const h = max(k - abs(a - b), 0) / k; return min(a, b) - h * h * k * 0.25; };
const slope = (field, p, e = 0.004) => unit([0, 1, 2].map((k) => { const [q, r] = [[...p], [...p]]; q[k] += e; r[k] -= e; return field(q) - field(r); }));

/** The surface of a field, as even small faces: one vertex in each cell it crosses, then pulled onto it. */
function surface(field, [low, high], h) {
  const n = [0, 1, 2].map((k) => Math.ceil((high[k] - low[k]) / h) + 1);
  const at = (i, j, k) => (k * n[1] + j) * n[0] + i;
  const value = new Float32Array(n[0] * n[1] * n[2]);
  for (let k = 0; k < n[2]; k++) for (let j = 0; j < n[1]; j++) for (let i = 0; i < n[0]; i++) value[at(i, j, k)] = field([low[0] + i * h, low[1] + j * h, low[2] + k * h]);
  const pos = [];
  const idx = [];
  const cell = new Map();
  const corners = Array.from({ length: 8 }, (_, c) => [c & 1, (c >> 1) & 1, c >> 2]);
  for (let k = 0; k < n[2] - 1; k++) for (let j = 0; j < n[1] - 1; j++) for (let i = 0; i < n[0] - 1; i++) {
    const v = corners.map(([a, b, c]) => value[at(i + a, j + b, k + c)]);
    if (v.every((x) => x < 0) || v.every((x) => x >= 0)) continue;
    let [sum, count] = [[0, 0, 0], 0];
    for (let a = 0; a < 8; a++) for (const bit of [1, 2, 4]) {
      const b = a | bit;
      if (b === a || v[a] < 0 === v[b] < 0) continue;
      const t = v[a] / (v[a] - v[b]);
      sum = add(sum, corners[a].map((x, m) => lerp(x, corners[b][m], t)));
      count++;
    }
    let p = [i, j, k].map((x, m) => low[m] + (x + sum[m] / count) * h);
    for (let turn = 0; turn < 4; turn++) p = sub(p, mul(slope(field, p), clamp(field(p), -h, h)));
    cell.set(at(i, j, k), pos.push(p) - 1);
  }
  for (let k = 1; k < n[2] - 1; k++) for (let j = 1; j < n[1] - 1; j++) for (let i = 1; i < n[0] - 1; i++) {
    const here = value[at(i, j, k)] < 0;
    for (const [di, dj, dk, around] of [[1, 0, 0, [[0, -1, -1], [0, 0, -1], [0, 0, 0], [0, -1, 0]]], [0, 1, 0, [[-1, 0, -1], [-1, 0, 0], [0, 0, 0], [0, 0, -1]]], [0, 0, 1, [[-1, -1, 0], [0, -1, 0], [0, 0, 0], [-1, 0, 0]]]]) {
      if (value[at(i + di, j + dj, k + dk)] < 0 === here) continue;
      const [a, b, c, d] = around.map(([x, y, z]) => cell.get(at(i + x, j + y, k + z)));
      idx.push(...(here ? [a, b, c, a, c, d] : [a, c, b, a, d, c]));
    }
  }
  return { pos, idx, nor: pos.map((p) => slope(field, p)) };
}

/**
 * A lock of fur: it leaves `at` along `way`, swells and ends in a point. `out` is the side it shows; `bend` curls its tip that way.
 * `wide(s)` is its half width along it; `soft`: a direction that its shading leans to, so that a coat of them reads as one mass.
 */
function tuft({ at, way, out, long, wide, thick = 0.45, bend = 0, aside = 0, bone, look, soft, columns = 4, rows = 5 }) {
  const w = unit(way);
  const x = unit(cross(out, w));
  const n = cross(w, x);
  const half = typeof wide === "function" ? wide : (s) => wide * (1 - s) ** 0.8 * (1 + 0.75 * s);
  const middle = (s) => add(add(add(at, mul(w, long * s)), mul(n, bend * long * s * s)), mul(x, aside * long * s * s));
  const part = sheet(columns, rows, (u, s) => {
    const a = u * 2 * PI;
    const r = half(s);
    return { pos: add(add(middle(s), mul(x, cos(a) * r)), mul(n, sin(a) * r * thick)), skin: typeof bone === "function" ? bone(s) : [[bone, 1]], uv: [u, s] };
  }, (p, i) => sub(p, middle(floor(i / (columns + 1)) / rows)));
  if (soft) part.nor = part.nor.map((v) => unit(add(mul(v, 1 - soft[1]), mul(soft[0], soft[1]))));
  part.uv = part.uv.map(([, s], i) => look(s, i));
  return part;
}

/** A width along a shape, smooth through values at even steps. */
const profile = (...values) => (t) => max(0, curve(values.map((v) => [v]), t)[0]);

/** A dot of paint laid over a surface as seen from the front: an eye, a nose. `round(a)` is its radius at each angle, 0..1. */
function patch(field, [cx, cy], [rx, ry], lift, bone, box, { rings = 3, around = 18, from = 1, shape = () => 1, tilt = 0 } = {}) {
  const pos = [];
  const uv = [];
  const idx = [];
  const ground = (x, y) => { let z = from; for (let k = 0; k < 60; k++) { const d = field([x, y, z]); z -= d * 0.7; if (abs(d) < 1e-4) break; } return [x, y, z]; };
  const put = (u, v) => {
    const [x, y] = [cx + (u * cos(tilt) - v * sin(tilt)) * rx, cy + (u * sin(tilt) * rx) + v * cos(tilt) * ry];
    const g = ground(x, y);
    pos.push(add(g, mul(slope(field, g, 0.02), lift)));
    uv.push([lerp(box[0], box[2], 0.5 + u * 0.49), lerp(box[1], box[3], 0.5 - v * 0.49)]);
  };
  put(0, 0);
  for (let r = 1; r <= rings; r++) for (let k = 0; k < around; k++) { const a = (k / around) * 2 * PI; const q = (r / rings) * shape(a); put(cos(a) * q, sin(a) * q); }
  for (let k = 0; k < around; k++) {
    const next = (k + 1) % around;
    idx.push(0, 1 + k, 1 + next);
    for (let r = 1; r < rings; r++) { const [a, b, c, d] = [1 + (r - 1) * around + k, 1 + (r - 1) * around + next, 1 + r * around + k, 1 + r * around + next]; idx.push(a, c, b, b, c, d); }
  }
  return { pos, uv, idx, nor: pos.map((p) => slope(field, p, 0.02)), skin: pos.map(() => [[bone, 1]]) };
}

/** Paint seen from the front and from behind: the two meet on the outline, where both show the same place. */
function charts(part, [left, low, wide, tall], front, back) {
  const out = { pos: [], nor: [], uv: [], skin: [], idx: [] };
  const seen = new Map();
  for (let i = 0; i < part.idx.length; i += 3) {
    const [a, b, c] = part.idx.slice(i, i + 3);
    const behind = cross(sub(part.pos[b], part.pos[a]), sub(part.pos[c], part.pos[a]))[2] < 0 ? 1 : 0;
    for (const v of [a, b, c]) {
      const key = v * 2 + behind;
      if (!seen.has(key)) {
        const box = behind ? back : front;
        const p = part.pos[v];
        seen.set(key, out.pos.push(p) - 1);
        out.nor.push(part.nor[v]); out.skin.push(part.skin[v]);
        out.uv.push([lerp(box[0], box[2], clamp((p[0] - left) / wide)), lerp(box[3], box[1], clamp((p[1] - low) / tall))]);
      }
      out.idx.push(seen.get(key));
    }
  }
  return out;
}
/** Each vertex goes with the bones it is nearest to. `limbs`: [bone, field, reach]. */
const skinned = (part, trunk, own, limbs) => ({ ...part, skin: part.pos.map((p) => {
  const [name, d, reach] = limbs.map(([bone, field, r]) => [bone, field(p), r]).sort((a, b) => a[1] - b[1])[0] ?? [own, 9, 1];
  const w = smooth(-reach, reach, trunk(p) - d);
  return w < 0.01 ? [[own, 1]] : w > 0.99 ? [[name, 1]] : [[own, 1 - w], [name, w]];
}) });
const joined = (...parts) => parts.flat().reduce((all, p) => {
  const from = all.pos.length;
  for (const k of ["pos", "nor", "uv", "skin"]) all[k].push(...p[k]);
  all.idx.push(...p.idx.map((i) => i + from));
  return all;
}, { pos: [], nor: [], uv: [], skin: [], idx: [] });

// ---------------------------------------------------------------- paint
const SHEET = [512, 640];
/** Where each picture is on the sheet, in pixels. */
const PLACES = {
  headFront: [0, 0, 256, 256], headBack: [256, 0, 256, 256], bodyFront: [0, 256, 192, 192], bodyBack: [192, 256, 192, 192], tail: [384, 256, 128, 192],
  eye: [0, 448, 128, 160], pupil: [128, 448, 96, 96], glint: [224, 448, 96, 96], lid: [128, 544, 96, 64], earIn: [320, 448, 96, 160], earOut: [416, 448, 96, 160],
  plain: [0, 608, 512, 32],
};
const placed = ([x, y, w, h], inset = 1) => [(x + inset) / SHEET[0], (y + inset) / SHEET[1], (x + w - inset) / SHEET[0], (y + h - inset) / SHEET[1]];
const BOX = Object.fromEntries(Object.entries(PLACES).map(([k, b]) => [k, placed(b)]));
/** One of sixteen flat colours, or a place between it and the next. */
const swatch = (i) => [(i + 0.5) / 16, (608 + 16) / SHEET[1]];
/** `pictures`: by place, drawn in a frame of `[x, y, w, h]` units with y down, which fills the place. `flats`: the plain colours. */
const paint = (pictures, flats) => {
  const defs = Object.values(pictures).map((p) => p.defs ?? "").join("");
  const body = Object.entries(pictures).map(([k, { frame, art }]) => { const [x, y, w, h] = PLACES[k]; return `<svg x="${x}" y="${y}" width="${w}" height="${h}" viewBox="${frame.join(" ")}" preserveAspectRatio="none">${art}</svg>`; }).join("");
  const plain = flats.map((c, i) => `<rect x="${i * 32}" y="608" width="33" height="32" fill="${c}"/>`).join("");
  return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${SHEET[0]}" height="${SHEET[1]}"><defs>${defs}</defs>${body}${plain}</svg>`)).flatten({ background: "#808080" }).png({ compressionLevel: 9, palette: true, quality: 100, effort: 10 }).toBuffer();
};
const both = (draw) => `${draw}<g transform="scale(-1 1)">${draw}</g>`;
const oval = (x, y, rx, ry, colour, more = "") => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${colour}" ${more}/>`;
const shape = (points, colour, more = "") => { const n = points.length; const at = (i) => points[(i + n) % n]; return `<path d="M${at(0)}${points.map((_, i) => { const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)]; return `C${b[0] + (c[0] - a[0]) / 6} ${b[1] + (c[1] - a[1]) / 6} ${c[0] - (d[0] - b[0]) / 6} ${c[1] - (d[1] - b[1]) / 6} ${c[0]} ${c[1]}`; }).join("")}Z" fill="${colour}" ${more}/>`; };

/** A pointed stroke from one place to another, y up. `ink` rounds its numbers, so it draws a thousand times larger. */
const stroke = (colour, x0, y0, x1, y1, w, belly = 0.4) => `<g transform="scale(0.001)">${ink([[x0, -y0], [(x0 + x1) / 2, -(y0 + y1) / 2 - 0.012], [x1, -y1]].map((p) => mul([...p, 0], 1000).slice(0, 2)), w * 1000, colour, { belly })}</g>`;
/** The eye of both: a dark rim that is heavy above, a deep top, light that gathers below. */
const eyeArt = ({ rim, deep, body, light, pale }) => ({
  frame: [-50, -50, 100, 100], defs: linearGradient("iris", [[0, deep], [0.42, body], [0.78, light], [1, pale]]),
  art: `<rect x="-50" y="-50" width="100" height="100" fill="${rim}"/>${oval(0, 5.5, 41.5, 41, "url(#iris)")}${shape([[-31, 24], [0, 41], [31, 24], [17, 33], [0, 35.5], [-17, 33]], pale, 'fill-opacity="0.8"')}`,
});

// ---------------------------------------------------------------- file
/** `bones`: name -> [parent, place]. `meshes`: [material, part]. All in units. */
function write(name, bones, looks, meshes, picture) {
  const names = Object.keys(bones);
  const views = [];
  const accessors = [];
  const chunks = [];
  let size = 0;
  const view = (typed, target) => {
    const bytes = Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength);
    views.push({ buffer: 0, byteOffset: size, byteLength: bytes.length, ...(target && { target }) });
    chunks.push(bytes, Buffer.alloc((4 - (bytes.length % 4)) % 4));
    size += bytes.length + chunks.at(-1).length;
    return views.length - 1;
  };
  const put = (typed, componentType, type, count, more, target = 34962) => accessors.push({ bufferView: view(typed, target), componentType, count, type, ...more }) - 1;
  let [vertices, triangles] = [0, 0];
  const primitives = meshes.map(([material, m]) => {
    if (m.pos.length > 65535) throw new Error(`${name}: too many vertices`);
    vertices += m.pos.length; triangles += m.idx.length / 3;
    const pos = m.pos.map((p) => mul(p, SIZE).map(Math.fround));
    const ends = (f) => [0, 1, 2].map((k) => pos.reduce((a, p) => f(a, p[k]), pos[0][k]));
    // Whole numbers that add up to 255.
    const weights = m.skin.flatMap((s) => { const sum = s.reduce((a, [, w]) => a + w, 0); const w = [0, 1, 2, 3].map((k) => Math.round(((s[k]?.[1] ?? 0) / sum) * 255)); w[0] += 255 - w[0] - w[1] - w[2] - w[3]; return w; });
    return {
      material, indices: put(Uint16Array.from(m.idx), 5123, "SCALAR", m.idx.length, {}, 34963),
      attributes: {
        POSITION: put(Float32Array.from(pos.flat()), 5126, "VEC3", pos.length, { min: ends(min), max: ends(max) }), NORMAL: put(Float32Array.from(m.nor.flat()), 5126, "VEC3", pos.length),
        TEXCOORD_0: put(Float32Array.from(m.uv.flat()), 5126, "VEC2", pos.length), JOINTS_0: put(Uint8Array.from(m.skin.flatMap((s) => [0, 1, 2, 3].map((k) => (s[k] ? names.indexOf(s[k][0]) : 0)))), 5121, "VEC4", pos.length),
        WEIGHTS_0: put(Uint8Array.from(weights), 5121, "VEC4", pos.length, { normalized: true }),
      },
    };
  });
  const place = (bone) => mul(bones[bone][1], SIZE);
  const nodes = names.map((bone) => { const parent = bones[bone][0]; const kids = names.flatMap((n, i) => (bones[n][0] === bone ? [i] : [])); return { name: bone, translation: parent ? sub(place(bone), place(parent)) : place(bone), ...(kids.length && { children: kids }) }; });
  nodes.push({ name, mesh: 0, skin: 0 });
  const inverse = put(Float32Array.from(names.flatMap((bone) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ...mul(place(bone), -1), 1])), 5126, "MAT4", names.length, {}, undefined);
  const image = view(picture);
  const json = Buffer.from(JSON.stringify({
    asset: { version: "2.0", generator: "scripts/build-familiars.mjs" }, extensionsUsed: ["VRMC_materials_mtoon", "KHR_materials_unlit"], scene: 0, scenes: [{ nodes: [0, names.length] }],
    nodes, meshes: [{ name, primitives }], skins: [{ joints: names.map((_, i) => i), skeleton: 0, inverseBindMatrices: inverse }], materials: looks,
    images: [{ name: "coat", mimeType: "image/png", bufferView: image }], textures: [{ sampler: 0, source: 0 }], samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 }],
    accessors, bufferViews: views, buffers: [{ byteLength: size }],
  }));
  const text = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, " ")]);
  const word = (...all) => { const b = Buffer.alloc(all.length * 4); all.forEach((x, i) => b.writeUInt32LE(x, i * 4)); return b; };
  const file = path.join(MODELS, `familiar-${name}.glb`);
  fs.writeFileSync(file, Buffer.concat([word(0x46546c67, 2, 28 + text.length + size, text.length, 0x4e4f534a), text, word(size, 0x004e4942), ...chunks]));
  console.log(`${path.basename(file)}: ${(fs.statSync(file).size / 1024).toFixed(0)} KB, ${vertices} vertices, ${triangles} triangles, ${names.length} bones, paint ${(picture.length / 1024).toFixed(0)} KB`);
}
const look = materials(() => ({ index: 0 }));
/** The coat with all that is soft, metal, and what shines by itself. */
const looksOf = (shade, line) => [
  look("Coat", 0, { made: "cloth", alpha: "OPAQUE", twoSided: false, shade, outline: 0.0009, outlineColour: line, shift: 0.02, toony: 0.85 }),
  look("Clasp", 0, { made: "metal", alpha: "OPAQUE", twoSided: false, shade: "#b87a3e", outline: 0.0007, outlineColour: "#4a2d12", shift: 0, toony: 0.8 }),
  look("Eyes", 0, { made: "eye", alpha: "OPAQUE", twoSided: false, shade: "#ffffff" }),
];
/** Eyes that shut: the open one is pressed flat into its line, and the closed one grows out of the head. */
function eyes(field, [x, y], [rx, ry], how = {}) {
  return SIDES.flatMap(([s, k]) => {
    const flip = (box) => (k > 0 ? box : [box[2], box[1], box[0], box[3]]);
    const shape = how.shape && ((a) => how.shape(k > 0 ? a : PI - a));
    return [
      patch(field, [x * k, y], [rx, ry], 0.006, `eye_${s}`, flip(BOX.eye), { ...how, shape, tilt: (how.tilt ?? 0) * k, rings: 2, around: 20 }),
      patch(field, [x * k, y - ry * 0.02], [rx * how.pupil[0], ry * how.pupil[1]], 0.012, `pupil_${s}`, BOX.pupil, { rings: 2, around: 14 }),
      // Both lights are on the same side: the lamp is one.
      patch(field, [x * k - rx * 0.30, y + ry * 0.40], [rx * 0.31, ry * 0.27], 0.017, `eye_${s}`, BOX.glint, { rings: 1, around: 12 }),
      patch(field, [x * k + rx * 0.34, y - ry * 0.42], [rx * 0.15, ry * 0.13], 0.017, `eye_${s}`, BOX.glint, { rings: 1, around: 8 }),
      lidOf(field, [x * k, y - ry * 0.12], rx * 1.05, ry * 0.42, `lid_${s}`),
    ];
  });
}
/** A stroke of ink that hangs like a smile. */
function lidOf(field, [cx, cy], wide, deep, bone) {
  const [columns, thick] = [10, 0.017];
  return { ...sheet(columns, 1, (u, v) => {
    const t = u * 2 - 1;
    const [x, y] = [cx + t * wide, cy - deep * (1 - t * t) + (v - 0.5) * -2 * thick * (0.35 + 0.65 * (1 - t * t))];
    let z = 1;
    for (let k = 0; k < 60; k++) z -= field([x, y, z]) * 0.7;
    return { pos: add([x, y, z], mul(slope(field, [x, y, z], 0.02), 0.010)), skin: [[bone, 1]], uv: [0, 0] };
  }, () => [0, 0, 1]), uv: Array.from({ length: (columns + 1) * 2 }, () => swatch(15)) };
}
const eyeBones = ([x, y, z], parent) => Object.fromEntries(SIDES.flatMap(([s, k]) => [[`eye_${s}`, [parent, [x * k, y, z]]], [`pupil_${s}`, [`eye_${s}`, [x * k, y, z]]], [`lid_${s}`, [parent, [x * k, y, z - 0.06]]]]));

/** An ear: a thin shell, hollow in front, that leans out and curls at its tip. `line`: its middle; `wide(s)`: half of its width. */
function ear({ line, wide, facing, hollow, thick, bone, columns = 12, rows = 11, inside, outside }) {
  const frame = (s) => { const [a, b] = [curve(line, max(0, s - 0.02)), curve(line, min(1, s + 0.02))]; const up = unit(sub(b, a)); const x = unit(cross(up, facing)); return [curve(line, s), x, cross(x, up)]; };
  const part = sheet(columns, rows, (u, s) => {
    const a = u * 2 * PI;
    const [o, x, n] = frame(s);
    const w = wide(s);
    const deep = min(1, w / wide(0.25));
    const z = sin(a) > 0 ? -hollow * deep * sin(a) ** 1.4 : -(hollow + thick) * deep * abs(sin(a)) ** 0.8;
    return { pos: add(add(o, mul(x, cos(a) * w)), mul(n, z)), skin: bone(s), uv: [0, 0] };
  }, (p, i) => { const s = floor(i / (columns + 1)) / rows; const [o, x, n] = frame(s); const a = ((i % (columns + 1)) / columns) * 2 * PI; return add(mul(x, cos(a)), mul(n, sin(a))); });
  // The two faces have pictures of their own; the rim belongs to both.
  const out = { pos: [], nor: [], uv: [], skin: [], idx: [] };
  const seen = new Map();
  for (let i = 0; i < part.idx.length; i += 3) {
    const tri = part.idx.slice(i, i + 3);
    const c = tri.reduce((t, v) => t + ((v % (columns + 1)) + 0.0) / 3, 0);
    const back = c > columns / 2 ? 1 : 0;
    for (const v of tri) {
      const key = v * 2 + back;
      if (!seen.has(key)) {
        const box = back ? outside : inside;
        seen.set(key, out.pos.push(part.pos[v]) - 1);
        out.nor.push(part.nor[v]); out.skin.push(part.skin[v]);
        out.uv.push([lerp(box[0], box[2], 0.5 + 0.5 * cos(((v % (columns + 1)) / columns) * 2 * PI)), lerp(box[3], box[1], floor(v / (columns + 1)) / rows)]);
      }
      out.idx.push(seen.get(key));
    }
  }
  return out;
}

// ---------------------------------------------------------------- the cat
async function cat() {
  const FUR = "#c1b9e3", DARK = "#7f74b4", CREAM = "#fdf6f1", ROSE = "#efb3c8", LINE = "#352a5c", RIBBON = "#5a3fae";
  const flats = [FUR, DARK, CREAM, ROSE, RIBBON, "#432c8c", "#7d62d6", "#e9bd59", "#e8fbff", "#9fe0f7", "#5db8e6", "#3b86c6", "#d9808f", "#ffffff", "#9a91c6", LINE];
  const [fur, dark, cream, rose, ribbon, ribbonDeep, ribbonLight, gold] = [0, 1, 2, 3, 4, 5, 6, 7].map(swatch);

  const skull = ball([0, 0.735, 0], [0.35, 0.285, 0.295]);
  const cheeks = SIDES.map(([, k]) => ball([0.185 * k, 0.635, 0.045], [0.19, 0.155, 0.2]));
  const muzzle = SIDES.map(([, k]) => ball([0.042 * k, 0.613, 0.288], [0.072, 0.058, 0.062]));
  // A chin that fills what is under the muzzle, or its shade would be a stain.
  const chin = ball([0, 0.56, 0.2], [0.13, 0.07, 0.12]);
  const plainHead = (p) => melt(cheeks.reduce((d, f) => melt(d, f(p), 0.12), skull(p)), chin(p), 0.08);
  const headField = (p) => muzzle.reduce((d, f) => melt(d, f(p), 0.05), plainHead(p));
  const head = surface(headField, [[-0.5, 0.36, -0.42], [0.5, 1.12, 0.44]], 0.05);
  // The bumps of the face are drawn, not shaded: any small shadow there is dirt.
  head.nor = head.pos.map((p) => unit(add(mul(slope(plainHead, p, 0.03), 0.85), mul(slope(headField, p), 0.15))));
  head.skin = head.pos.map(() => [["head", 1]]);

  const trunk = (p) => melt(limb([0, 0.17, 0], [0, 0.44, 0], 0.15, 0.095)(p), ball([0, 0.185, 0.02], [0.17, 0.155, 0.16])(p), 0.06);
  const arms = SIDES.map(([s, k]) => [`arm_${s}`, (p) => melt(limb([0.085 * k, 0.40, 0.02], [0.205 * k, 0.265, 0.075], 0.05, 0.05)(p), ball([0.213 * k, 0.255, 0.085], [0.062, 0.058, 0.062])(p), 0.03), 0.035]);
  const legs = SIDES.map(([s, k]) => [`leg_${s}`, (p) => melt(limb([0.08 * k, 0.12, 0.01], [0.105 * k, -0.02, 0.03], 0.078, 0.056)(p), ball([0.108 * k, -0.045, 0.062], [0.062, 0.05, 0.085])(p), 0.03), 0.045]);
  const bodyField = (p) => [...arms, ...legs].reduce((d, [, f]) => melt(d, f(p), 0.045), trunk(p));
  const body = skinned(surface(bodyField, [[-0.36, -0.16, -0.26], [0.36, 0.6, 0.26]], 0.041), trunk, "body", [...arms, ...legs]);

  const bones = {
    body: [null, [0, 0.25, 0]], head: ["body", [0, 0.47, 0]],
    ...Object.fromEntries(SIDES.flatMap(([s, k]) => [
      [`ear_${s}`, ["head", [0.19 * k, 0.9, 0]]], [`tip_${s}`, [`ear_${s}`, [0.33 * k, 1.17, -0.01]]],
      [`arm_${s}`, ["body", [0.09 * k, 0.40, 0.02]]], [`leg_${s}`, ["body", [0.08 * k, 0.12, 0.01]]],
    ])),
    ...eyeBones([0.163, 0.7, 0.25], "head"), charm: ["body", [0, 0.415, 0.15]],
  };

  // Long ears, wide at the middle, with a soft inside and a dark tip.
  const parts = [];
  const pale = (p) => (s) => (s > 0.62 ? p : p);
  for (const [s, k] of SIDES) {
    const skin = (t) => { const w = smooth(0.35, 0.75, t); return w < 0.01 ? [[`ear_${s}`, 1]] : [[`ear_${s}`, 1 - w], [`tip_${s}`, w]]; };
    parts.push(ear({
      line: [[0.175 * k, 0.84, 0.0], [0.235 * k, 1.0, 0.01], [0.315 * k, 1.15, 0], [0.395 * k, 1.29, -0.025], [0.47 * k, 1.4, -0.07]], facing: unit([0.35 * k, 0.05, 1]),
      wide: profile(0.18, 0.182, 0.158, 0.122, 0.083, 0.045, 0), hollow: 0.07, thick: 0.035, bone: skin, inside: BOX.earIn, outside: BOX.earOut,
    }));
    // The fur that grows out of the ear, and the brush on its tip.
    for (const [x, y, turn, long] of [[0.105, 0.92, 0.16, 0.19], [0.15, 0.93, 0.36, 0.28], [0.2, 0.92, 0.6, 0.25], [0.255, 0.88, 0.95, 0.17]]) parts.push(tuft({ at: [x * k, y, 0.005], way: [turn * k, 1, 0.18], out: [0, 0, 1], long, wide: 0.034, thick: 0.45, bend: -0.1, bone: `ear_${s}`, look: () => cream, rows: 4 }));
    // Cheeks end in fur.
    for (const [y, z, way, long, wide, tone] of [[0.635, 0.03, [1, -0.02, -0.12], 0.205, 0.08, 0], [0.555, 0.05, [0.95, -0.34, -0.05], 0.215, 0.085, 0]]) parts.push(tuft({ at: [0.245 * k, y, z], way: [way[0] * k, way[1], way[2]], out: [0, 0, 1], long, wide, thick: 0.8, aside: 0.35 * k, bone: "head", soft: [unit([0.5 * k, 0.1, 0.8]), 0.8], look: (t) => (tone ? dark : fur), rows: 5 }));
  }
  // A lick of hair between the ears.
  for (const [x, way, long] of [[-0.05, [-0.45, 1, 0.35], 0.17], [0.0, [0.12, 1, 0.45], 0.23], [0.055, [0.65, 1, 0.3], 0.15]]) parts.push(tuft({ at: [x, 0.965, 0.09], way, out: [0, 0.3, 1], long, wide: 0.042, thick: 0.7, bend: 0.22, bone: "head", soft: [[0, 0.5, 0.86], 0.5], look: () => fur, rows: 4 }));

  // The tail: longer than all of it, in soft clumps of fur, dark rings and a dark brush at the end.
  const LINKS = 6;
  const root = [0, 0.15, -0.12];
  const way = unit([0, -0.3, -1]);
  const long = 1.62;
  for (let i = 0; i < LINKS; i++) bones[`tail_${i + 1}`] = [i ? `tail_${i}` : "body", add(root, mul(way, (long * i) / LINKS))];
  const tailSkin = (t) => { const x = clamp(t * LINKS - 0.5, 0, LINKS - 1); const i = min(floor(x), LINKS - 2); const f = smooth(0, 1, x - i); return f < 0.01 ? [[`tail_${i + 1}`, 1]] : [[`tail_${i + 1}`, 1 - f], [`tail_${i + 2}`, f]]; };
  const thick = profile(0.045, 0.075, 0.115, 0.145, 0.15, 0.11, 0);
  const [sideX, sideY] = [[1, 0, 0], cross([1, 0, 0], way)];
  const tailUv = (t, a) => [lerp(BOX.tail[0], BOX.tail[2], a), lerp(BOX.tail[1], BOX.tail[3], clamp(t))];
  parts.push(sheet(10, 20, (u, t) => {
    const a = u * 2 * PI;
    return { pos: add(add(root, mul(way, long * t)), add(mul(sideX, cos(a) * thick(t)), mul(sideY, sin(a) * thick(t)))), skin: tailSkin(t), uv: tailUv(t, u) };
  }, (p) => { const d = sub(p, root); return sub(d, mul(way, dot(d, way))); }));
  // Its tufts lie along it and only their points leave it.
  for (let ring = 0; ring < 7; ring++) for (let c = 0; c < 3; c++) {
    const t = 0.12 + ring * 0.108;
    const a = ((c + ring * 0.38) / 3) * 2 * PI + 0.35;
    const out = add(mul(sideX, cos(a)), mul(sideY, sin(a)));
    const r = thick(t);
    const reach = min(0.16 + r * 1.1, long * (1.015 - t));
    parts.push(tuft({ at: add(add(root, mul(way, long * t)), mul(out, r * 0.42)), way: add(way, mul(out, 0.32 * (1 - t))), out, long: reach, wide: r * 0.72, thick: 0.7, bend: 0.05, bone: (s) => tailSkin(t + (s * reach) / long), soft: [out, 0.85], look: (s) => tailUv(t + (s * reach) / long, 0.5), columns: 4, rows: 4 }));
  }

  // Her ribbon at its neck, a gold clasp, and a drop of her ice.
  const neck = [0, 0.452, 0.0];
  parts.push(sheet(18, 4, (u, v) => { const [a, b] = [u * 2 * PI, v * 2 * PI]; const r = 0.128 + 0.018 * cos(b); return { pos: add(neck, [sin(a) * r, 0.026 * sin(b), cos(a) * r * 1.02]), skin: [["body", 1]], uv: ribbon }; }, (p) => { const d = unit([p[0], 0, p[2]]); return sub(p, add(neck, mul(d, 0.128))); }));
  const loop = profile(0.02, 0.042, 0.063, 0.078, 0.082, 0.066, 0);
  for (const [, k] of SIDES) {
    parts.push(tuft({ at: [0.012 * k, 0.428, 0.155], way: [k, 0.32, 0.12], out: [0, 0, 1], long: 0.185, wide: loop, thick: 0.42, bone: "charm", look: (s) => (s < 0.3 ? ribbonDeep : ribbon), rows: 9, columns: 8 }));
    parts.push(tuft({ at: [0.01 * k, 0.42, 0.15], way: [0.55 * k, -1, 0.12], out: [0, 0, 1], long: 0.16, wide: profile(0.018, 0.026, 0.034, 0.04, 0), thick: 0.25, bone: "charm", look: (s) => (s > 0.7 ? ribbonLight : ribbon), rows: 5 }));
  }
  const clasp = ballMesh([0, 0.425, 0.178], [0.034, 0.034, 0.022], "charm", gold, 10, 6);
  const ice = crystal([0, 0.335, 0.185], 0.033, 0.062, "charm", [8, 9, 10, 9, 11, 10].map(swatch));
  const nose = patch(headField, [0, 0.644], [0.03, 0.02], 0.007, "head", [...swatch(12), ...swatch(12)], { rings: 1, around: 12, shape: (a) => 1 - 0.25 * max(0, -sin(a)) * abs(cos(a)) * 2 });

  const stripe = (...a) => stroke(DARK, ...a);
  const pictures = {
    headFront: { frame: [-0.5, -1.12, 1, 1], art: `<rect x="-1" y="-2" width="2" height="3" fill="${FUR}"/>
      ${both(shape([[0, -0.70], [0.055, -0.665], [0.10, -0.60], [0.21, -0.585], [0.29, -0.52], [0.2, -0.40], [0, -0.36]], CREAM))}
      ${both(oval(0.245, -0.60, 0.055, 0.03, ROSE, 'fill-opacity="0.75"'))}
      ${both(stripe(0.36, 0.735, 0.27, 0.715, 0.03) + stripe(0.36, 0.665, 0.285, 0.655, 0.026) + stripe(0.095, 1.03, 0.075, 0.86, 0.036))}${stripe(0, 1.05, 0, 0.83, 0.042)}
      <path d="M0 -0.635V-0.612M-0.058 -0.607Q-0.03 -0.585 0 -0.612Q0.03 -0.585 0.058 -0.607" fill="none" stroke="${LINE}" stroke-width="0.0125" stroke-linecap="round" stroke-linejoin="round"/>` },
    headBack: { frame: [-0.5, -1.12, 1, 1], art: `<rect x="-1" y="-2" width="2" height="3" fill="${FUR}"/>${both(stripe(0.36, 0.735, 0.2, 0.72, 0.03) + stripe(0.36, 0.665, 0.22, 0.64, 0.026) + stripe(0.095, 1.03, 0.085, 0.66, 0.036))}${stripe(0, 1.05, 0, 0.6, 0.042)}` },
    bodyFront: { frame: [-0.36, -0.6, 0.72, 0.76], art: `<rect x="-1" y="-2" width="2" height="3" fill="${FUR}"/>${oval(0, -0.23, 0.108, 0.19, CREAM)}${both(oval(0.222, -0.25, 0.07, 0.062, CREAM) + `<rect x="0.02" y="0.0" width="0.3" height="0.3" fill="${CREAM}"/>` + stripe(0.17, 0.2, 0.12, 0.19, 0.022))}` },
    bodyBack: { frame: [-0.36, -0.6, 0.72, 0.76], art: `<rect x="-1" y="-2" width="2" height="3" fill="${FUR}"/>${both(oval(0.222, -0.25, 0.07, 0.062, CREAM) + `<rect x="0.02" y="0.0" width="0.3" height="0.3" fill="${CREAM}"/>` + stripe(0.18, 0.24, 0.05, 0.27, 0.03) + stripe(0.16, 0.36, 0.04, 0.38, 0.028))}` },
    tail: { frame: [0, 0, 1, 1], art: `<rect width="1" height="1" fill="${FUR}"/>${[0.27, 0.42, 0.57].map((y) => `<rect y="${y}" width="1" height="0.075" fill="${DARK}"/>`).join("")}<rect y="0.74" width="1" height="0.3" fill="${CREAM}"/>` },
    eye: eyeArt({ rim: "#231a4a", deep: "#2b3f9e", body: "#3f8fd8", light: "#7fdcf2", pale: "#d8fbff" }),
    pupil: { frame: [0, 0, 1, 1], art: `<rect width="1" height="1" fill="#17113a"/>` }, glint: { frame: [0, 0, 1, 1], art: `<rect width="1" height="1" fill="#ffffff"/>` }, lid: { frame: [0, 0, 1, 1], art: `<rect width="1" height="1" fill="${LINE}"/>` },
    earIn: { frame: [-1, -1, 2, 1], defs: linearGradient("ear", [[0, DARK], [0.22, DARK], [0.225, FUR], [1, FUR]]), art: `<rect x="-1" y="-1" width="2" height="1" fill="url(#ear)"/>${shape([[-0.62, 0.1], [-0.66, -0.35], [-0.42, -0.68], [0, -0.86], [0.42, -0.68], [0.66, -0.35], [0.62, 0.1]], ROSE)}` },
    earOut: { frame: [-1, -1, 2, 1], defs: linearGradient("back", [[0, DARK], [0.3, DARK], [0.305, FUR], [1, FUR]]), art: `<rect x="-1" y="-1" width="2" height="1" fill="url(#back)"/>` },
  };
  const coat = joined(charts(head, [-0.5, 0.12, 1, 1], BOX.headFront, BOX.headBack), charts(body, [-0.36, -0.16, 0.72, 0.76], BOX.bodyFront, BOX.bodyBack), parts);
  const shine = joined(eyes(headField, [0.163, 0.7], [0.094, 0.122], { pupil: [0.42, 0.62], tilt: 0.0, shape: (a) => 1 + 0.05 * max(0, cos(a - 0.7)) ** 6 }), nose, ice);
  write("cat", bones, looksOf("#a596d6", LINE), [[0, coat], [1, clasp], [2, shine]], await paint(pictures, flats));
}

function ballMesh(at, [a, b, c], bone, uv, columns, rows) {
  return sheet(columns, rows, (u, v) => { const [t, p] = [u * 2 * PI, v * PI]; return { pos: add(at, [a * sin(p) * cos(t), b * cos(p), c * sin(p) * sin(t)]), skin: [[bone, 1]], uv }; }, (p) => sub(p, at));
}
/** Cut ice: every facet is flat and has its own tone. */
function crystal(at, r, high, bone, tones) {
  const out = { pos: [], nor: [], uv: [], skin: [], idx: [] };
  const rim = (k) => add(at, [r * cos((k * PI) / 3 + 0.5), high * 0.25, r * 0.7 * sin((k * PI) / 3 + 0.5)]);
  for (let k = 0; k < 6; k++) for (const [y, order] of [[high, 0], [-high, 1]]) {
    const tri = order ? [add(at, [0, y * 1.25, 0]), rim(k), rim(k + 1)] : [add(at, [0, y * 0.7, 0]), rim(k + 1), rim(k)];
    let n = unit(cross(sub(tri[1], tri[0]), sub(tri[2], tri[0])));
    if (dot(n, sub(tri[1], at)) < 0) { tri.reverse(); n = mul(n, -1); }
    for (const p of tri) { out.idx.push(out.pos.push(p) - 1); out.nor.push(n); out.uv.push(tones[(k + order * 2) % tones.length]); out.skin.push([[bone, 1]]); }
  }
  return out;
}

// ---------------------------------------------------------------- the bat
async function bat() {
  const FUR = "#4d3042", DARK = "#2f1b29", MASK = "#c7a2b4", RUFF = "#9c7a90", SKIN = "#b8233c", DEEP = "#7a1328", LINE = "#1b0a14";
  const flats = [FUR, DARK, MASK, RUFF, SKIN, DEEP, "#e0566a", "#e9bd59", "#ff8a92", "#e01a36", "#a80d26", "#6a0517", "#8d4a58", "#fffaf4", "#d9d2dc", LINE];
  const [fur, dark, , ruff, skin, deep, , gold] = [0, 1, 2, 3, 4, 5, 6, 7].map(swatch);

  const round = ball([0, 0.46, 0], [0.4, 0.375, 0.35]);
  const cheeks = SIDES.map(([, k]) => ball([0.16 * k, 0.40, 0.1], [0.22, 0.19, 0.24]));
  const snout = ball([0, 0.415, 0.345], [0.075, 0.055, 0.055]);
  const plain = (p) => cheeks.reduce((d, f) => melt(d, f(p), 0.12), round(p));
  const field = (p) => melt(plain(p), snout(p), 0.05);
  const head = surface(field, [[-0.5, 0.02, -0.46], [0.5, 0.92, 0.5]], 0.053);
  head.nor = head.pos.map((p) => unit(add(mul(slope(plain, p, 0.03), 0.85), mul(slope(field, p), 0.15))));
  head.skin = head.pos.map(() => [["body", 1]]);

  // Where the wing's joints are when it is open.
  const [SHOULDER, ELBOW, WRIST, TIP1, TIP2, TIP3, HIP] = [[0.28, 0.52, -0.2], [0.57, 0.62, -0.22], [0.75, 0.86, -0.22], [1.40, 0.90, -0.27], [1.27, 0.44, -0.27], [0.88, 0.22, -0.26], [0.29, 0.27, -0.2]];
  const flip = ([x, y, z], k) => [x * k, y, z];
  const bones = {
    body: [null, [0, 0.42, 0]],
    ...Object.fromEntries(SIDES.flatMap(([s, k]) => [
      [`ear_${s}`, ["body", [0.22 * k, 0.72, 0]]], [`tip_${s}`, [`ear_${s}`, [0.36 * k, 1.02, 0]]], [`leg_${s}`, ["body", [0.12 * k, 0.13, 0.05]]],
      [`arm_${s}`, ["body", flip(SHOULDER, k)]], [`hand_${s}`, [`arm_${s}`, flip(ELBOW, k)]], ...[1, 2, 3].map((n) => [`finger${n}_${s}`, [`hand_${s}`, flip(WRIST, k)]]),
    ])),
    ...eyeBones([0.165, 0.49, 0.3], "body"), charm: ["body", [0, 0.27, 0.3]],
  };

  const parts = [];
  for (const [s, k] of SIDES) {
    const earSkin = (t) => { const w = smooth(0.4, 0.8, t); return w < 0.01 ? [[`ear_${s}`, 1]] : [[`ear_${s}`, 1 - w], [`tip_${s}`, w]]; };
    parts.push(ear({
      line: [[0.2 * k, 0.68, 0.02], [0.275 * k, 0.86, 0.03], [0.36 * k, 1.03, 0.01], [0.43 * k, 1.17, -0.03], [0.485 * k, 1.29, -0.08]], facing: unit([0.35 * k, 0.05, 1]),
      wide: profile(0.155, 0.192, 0.198, 0.18, 0.142, 0.085, 0), hollow: 0.08, thick: 0.035, bone: earSkin, inside: BOX.earIn, outside: BOX.earOut,
    }));
    for (const [x, y, turn, long] of [[0.13, 0.75, 0.15, 0.2], [0.19, 0.76, 0.5, 0.22]]) parts.push(tuft({ at: [x * k, y, 0.04], way: [turn * k, 1, 0.2], out: [0, 0, 1], long, wide: 0.045, thick: 0.4, bend: -0.1, bone: `ear_${s}`, look: () => ruff, rows: 5 }));
    for (const [y, z, way, long, wide] of [[0.44, 0.03, [1, -0.05, -0.1], 0.2, 0.09], [0.33, 0.05, [0.95, -0.5, -0.05], 0.2, 0.09], [0.225, 0.03, [0.7, -0.85, -0.05], 0.18, 0.08]]) parts.push(tuft({ at: [0.31 * k * (y < 0.3 ? 0.8 : 1), y, z], way: [way[0] * k, way[1], way[2]], out: [0, 0, 1], long, wide, thick: 0.8, aside: -0.4 * k, bone: "body", soft: [unit([0.5 * k, 0.05, 0.8]), 0.8], look: () => fur, rows: 4 }));

    // The wing: skin between four spokes, thin and closed, its edge hollow between one point and the next.
    const [S, E, W, A, B, C, H] = [SHOULDER, ELBOW, WRIST, TIP1, TIP2, TIP3, HIP].map((p) => flip(p, k));
    const [arm, hand, f1, f2, f3] = ["arm", "hand", "finger1", "finger2", "finger3"].map((n) => `${n}_${s}`);
    const web = (from, to, sag) => parts.push(sheet(14, 5, (u, v) => {
      const a = u * 2 * PI;
      const q = 0.5 - 0.5 * cos(a);
      const [p0, s0] = from(v);
      const [p1, s1] = to(v);
      const hub = lerpPoint(from(0)[0], to(0)[0], q);
      const p = lerpPoint(p0, p1, q);
      const w = [...s0.map(([b, x]) => [b, x * (1 - q)]), ...s1.map(([b, x]) => [b, x * q])].filter(([, x]) => x > 0.002);
      return { pos: add(add(hub, mul(sub(p, hub), 1 - sag * sin(q * PI) * v)), [0, 0, 0.007 * sin(a) - 0.03 * sin(q * PI) * v]), skin: merged(w), uv: v > 0.99 ? deep : skin };
    }, (p, i) => [0, 0, sin(((i % 15) / 14) * 2 * PI)]));
    const spoke = (tip, bone) => (v) => [lerpPoint(W, tip, v), [[bone, 1]]];
    web(spoke(A, f1), spoke(B, f2), 0.13);
    web(spoke(B, f2), spoke(C, f3), 0.14);
    // From the last finger to its side the edge is the arm above and nothing below.
    web((v) => [lerpPoint(W, C, v), [[f3, 1]]], (v) => [lerpPoint(E, H, v), v < 0.5 ? [[hand, 1 - v * 2], ["body", v * 2]] : [["body", 1]]], 0.16);
    web((v) => [lerpPoint(E, H, v), v < 0.5 ? [[hand, 1 - v * 2], ["body", v * 2]] : [["body", 1]]], (v) => [lerpPoint(S, H, v), [["body", 1]]], 0);
    const bone = (a, b, ra, rb, name, tone = fur) => parts.push(sheet(6, 3, (u, v) => { const w = unit(sub(b, a)); const x = unit(cross([0, 0, 1], w)); const n = cross(w, x); const t = u * 2 * PI; const r = lerp(ra, rb, v); return { pos: add(lerpPoint(a, b, lerp(-0.4 * ra, hypot(...sub(b, a)) + 0.6 * rb, v) / hypot(...sub(b, a))), add(mul(x, cos(t) * r), mul(n, sin(t) * r))), skin: [[name, 1]], uv: tone }; }, (p, i) => { const w = unit(sub(b, a)); return sub(sub(p, a), mul(w, dot(sub(p, a), w))); }));
    bone(S, E, 0.05, 0.034, arm); bone(E, W, 0.034, 0.028, hand); bone(W, A, 0.024, 0.008, f1); bone(W, B, 0.022, 0.008, f2); bone(W, C, 0.022, 0.008, f3);
    // Its thumb is a claw.
    parts.push(tuft({ at: W, way: [0.1 * k, 1, 0.35], out: [0, 0, 1], long: 0.11, wide: 0.026, thick: 0.9, aside: -0.4 * k, bone: hand, look: () => swatch(14), columns: 4, rows: 5 }));
    // Feet with three toes.
    for (const x of [-0.035, 0, 0.035]) parts.push(tuft({ at: [0.12 * k + x, 0.115, 0.06], way: [x * 4, -0.75, 0.75], out: [0, 0.6, 0.6], long: 0.1, wide: 0.026, thick: 0.9, bone: `leg_${s}`, look: () => deep, columns: 4, rows: 3 }));
    // Two fangs, small.
    parts.push({ ...tuft({ at: [0.034 * k, 0.385, 0.388], way: [0, -1, -0.02], out: [0, 0, 1], long: 0.042, wide: 0.0135, thick: 0.8, bone: "body", look: () => swatch(13), columns: 4, rows: 3 }) });
  }
  // The ruff on its chest, in two rows of points.
  for (const [y, spread, n, long, z] of [[0.275, 0.62, 5, 0.17, 0.3], [0.31, 0.72, 6, 0.15, 0.325]]) for (let i = 0; i < n; i++) {
    const a = ((i + 0.5) / n - 0.5) * 2 * spread;
    parts.push(tuft({ at: [sin(a) * 0.29, y + 0.055 * abs(a) ** 1.5, cos(a) * z], way: [sin(a) * 0.75, -1, 0.2], out: [sin(a), 0.1, cos(a)], long, wide: 0.055, thick: 0.6, bend: 0.12, bone: "body", soft: [unit([sin(a), 0.1, cos(a)]), 0.6], look: () => ruff, rows: 4 }));
  }
  for (const [x, way, long] of [[-0.05, [-0.4, 1, 0.35], 0.14], [0.01, [0.15, 1, 0.4], 0.19], [0.06, [0.7, 1, 0.3], 0.12]]) parts.push(tuft({ at: [x, 0.79, 0.09], way, out: [0, 0.3, 1], long, wide: 0.045, thick: 0.7, bend: 0.2, bone: "body", soft: [[0, 0.5, 0.86], 0.5], look: () => fur, rows: 4 }));

  // A drop of blood in a small gold cap.
  const drop = sheet(10, 7, (u, v) => { const a = u * 2 * PI; const r = 0.047 * sin(v * PI) ** 0.8 * (0.35 + 0.65 * v) * 1.25; return { pos: add([0, 0.232, 0.395], [cos(a) * r, 0.062 - v * 0.125, sin(a) * r * 0.8]), skin: [["charm", 1]], uv: v < 0.35 ? swatch(10) : v < 0.75 ? swatch(9) : swatch(8) }; }, (p) => sub(p, [0, 0.225, 0.395]));
  const spark = sheet(6, 2, (u, v) => { const a = u * 2 * PI; const r = 0.011 * v; return { pos: add([-0.017, 0.222, 0.4375], [cos(a) * r, sin(a) * r * 1.5, -0.004 * v]), skin: [["charm", 1]], uv: swatch(13) }; }, () => [0, 0, 1]);
  const cap = ballMesh([0, 0.292, 0.395], [0.024, 0.022, 0.022], "charm", gold, 9, 5);
  const nose = patch(field, [0, 0.436], [0.034, 0.022], 0.007, "body", [...swatch(11), ...swatch(11)], { rings: 1, around: 12, shape: (a) => 1 - 0.5 * max(0, -sin(a)) * abs(cos(a)) });

  const stripe = (...a) => stroke(DARK, ...a);
  const pictures = {
    // A pale heart around the eyes: it is what shows of a dark bat from afar.
    headFront: { frame: [-0.5, -0.96, 1, 1], art: `<rect x="-1" y="-2" width="2" height="3" fill="${FUR}"/>
      ${both(shape([[0, -0.60], [0.075, -0.675], [0.19, -0.69], [0.295, -0.62], [0.325, -0.49], [0.27, -0.36], [0.15, -0.285], [0, -0.262]], MASK))}
      ${both(oval(0.262, -0.375, 0.05, 0.027, "#e8737f", 'fill-opacity="0.65"'))}${both(stripe(0.075, 0.86, 0.055, 0.72, 0.034))}
      <path d="M0 -0.42V-0.398M-0.072 -0.392Q-0.036 -0.368 0 -0.396Q0.036 -0.368 0.072 -0.392" fill="none" stroke="${LINE}" stroke-width="0.013" stroke-linecap="round" stroke-linejoin="round"/>` },
    headBack: { frame: [-0.5, -0.96, 1, 1], art: `<rect x="-1" y="-2" width="2" height="3" fill="${FUR}"/>${both(stripe(0.075, 0.86, 0.06, 0.45, 0.04))}` },
    eye: eyeArt({ rim: "#22060f", deep: "#6a0420", body: "#d3132f", light: "#ff5a5e", pale: "#ffc0a8" }),
    pupil: { frame: [0, 0, 1, 1], art: `<rect width="1" height="1" fill="#26030e"/>` }, glint: { frame: [0, 0, 1, 1], art: `<rect width="1" height="1" fill="#ffffff"/>` }, lid: { frame: [0, 0, 1, 1], art: `<rect width="1" height="1" fill="${LINE}"/>` },
    earIn: { frame: [-1, -1, 2, 1], art: `<rect x="-1" y="-1" width="2" height="1" fill="${FUR}"/>${shape([[-0.6, 0.1], [-0.68, -0.38], [-0.45, -0.7], [0, -0.9], [0.45, -0.7], [0.68, -0.38], [0.6, 0.1]], "#cf4458")}${shape([[-0.3, 0.1], [-0.36, -0.3], [0, -0.62], [0.36, -0.3], [0.3, 0.1]], "#a32640")}` },
    earOut: { frame: [-1, -1, 2, 1], art: `<rect x="-1" y="-1" width="2" height="1" fill="${FUR}"/>` },
  };
  const coat = joined(charts(head, [-0.5, -0.04, 1, 1], BOX.headFront, BOX.headBack), parts);
  const shine = joined(eyes(field, [0.165, 0.49], [0.098, 0.115], { pupil: [0.4, 0.62], shape: (a) => 1 + 0.05 * max(0, cos(a - 0.7)) ** 6 }), nose, drop, spark);
  write("bat", bones, looksOf("#a0607c", LINE), [[0, coat], [1, cap], [2, shine]], await paint(pictures, flats));
}
const lerpPoint = (a, b, t) => add(a, mul(sub(b, a), t));
const merged = (list) => [...list.reduce((m, [b, w]) => m.set(b, (m.get(b) ?? 0) + w), new Map())];

const wanted = process.argv[2];
if (wanted !== "bat") await cat();
if (wanted !== "cat") await bat();
