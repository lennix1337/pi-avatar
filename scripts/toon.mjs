// What a strong feeling adds to her face: tears, a drop of sweat, a vein, a flush, and a star or a spiral in her eyes. Her lashes, brows and lips stay
// hers and do the acting (`rosto.mjs`, `boca.mjs`): a face that is replaced by a drawing is a sticker, and nobody feels anything for a sticker. Each waits
// folded up until its shape, `TON_<name>`, brings it out. Lengths in mm, heights from 1.3 m.
import { clamp, curve, lerp, mul, smooth, sub, svg } from "./pano.mjs";
import { png, sharp } from "./vroid.mjs";

const { PI, sin, cos, min, max, floor, abs, hypot } = Math;
/** What a sheet covers of her face: x to both sides, and heights. */
const [WIDE, LOW, HIGH] = [80, -8, 112];
const CELLS = [3, 2];
const SHEETS = ["Tears", "Sweat", "Vein", "Flush"], IN_EYES = ["Star", "Spiral"];
export const ADDED = [...IN_EYES, ...SHEETS].map((n) => `Fcl_TON_${n}`);
/** Where the sheets wait: in the middle of her head. */
const FOLDED = [0, 1.385, -0.02];

/** How far ahead her skin is at each place of a grid, with nothing where her eyes and lips open: smoothed over from around. */
export function surface(skin, columns, rows) {
  const at = (c, r) => [lerp(-WIDE, WIDE, c / columns) / 1000, 1.3 + lerp(HIGH, LOW, r / rows) / 1000];
  const z = Array.from({ length: (columns + 1) * (rows + 1) }, () => null);
  const index = (c, r) => r * (columns + 1) + c;
  for (let i = 0; i < skin.idx.length; i += 3) {
    const [a, b, c] = skin.idx.slice(i, i + 3).map((v) => skin.pos[v]);
    if (max(a[2], b[2], c[2]) < 0.0) continue;
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]); if (abs(area) < 1e-12) continue;
    const span = (k, lo, hi, n) => [min(a[k], b[k], c[k]), max(a[k], b[k], c[k])].map((q) => ((q - lo) / (hi - lo)) * n);
    const [c0, c1] = span(0, -WIDE / 1000, WIDE / 1000, columns), [r1, r0] = span(1, 1.3 + HIGH / 1000, 1.3 + LOW / 1000, rows);
    for (let r = max(0, floor(r0)); r <= min(rows, r1 + 1); r++) for (let k = max(0, floor(c0)); k <= min(columns, c1 + 1); k++) {
      const [x, y] = at(k, r);
      const u = ((b[0] - x) * (c[1] - y) - (c[0] - x) * (b[1] - y)) / area, v = ((c[0] - x) * (a[1] - y) - (a[0] - x) * (c[1] - y)) / area;
      if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
      const deep = u * a[2] + v * b[2] + (1 - u - v) * c[2]; if (deep > 0) z[index(k, r)] = max(z[index(k, r)] ?? -9, deep);
    }
  }
  // The holes, and past the edge of her face: as it is around them.
  const known = z.map((q) => q !== null), full = z.map((q) => q ?? 0.03);
  for (let pass = 0; pass < 200; pass++) for (let r = 0; r <= rows; r++) for (let c = 0; c <= columns; c++) if (!known[index(c, r)]) {
    const near = [[c - 1, r], [c + 1, r], [c, r - 1], [c, r + 1]].filter(([p, q]) => p >= 0 && q >= 0 && p <= columns && q <= rows);
    full[index(c, r)] = near.reduce((s, [p, q]) => s + full[index(p, q)], 0) / near.length;
  }
  // A drawing lies on her smoothly: it does not go down into every hollow, and nothing of her comes through it.
  const bare = [...full];
  for (let pass = 0; pass < 6; pass++) { const was = [...full]; for (let r = 0; r <= rows; r++) for (let c = 0; c <= columns; c++) { const near = [[c - 1, r], [c + 1, r], [c, r - 1], [c, r + 1]].filter(([p, q]) => p >= 0 && q >= 0 && p <= columns && q <= rows); full[index(c, r)] = 0.4 * was[index(c, r)] + (0.6 * near.reduce((t, [p, q]) => t + was[index(p, q)], 0)) / near.length; } }
  for (let i = 0; i < full.length; i++) full[i] = max(full[i], bare[i]);
  const on = (x, y) => {
    const u = clamp((x * 1000 + WIDE) / (2 * WIDE)) * (columns - 1e-6), v = clamp((HIGH - (y - 1.3) * 1000) / (HIGH - LOW)) * (rows - 1e-6), [c, r] = [floor(u), floor(v)];
    return lerp(lerp(full[index(c, r)], full[index(c + 1, r)], u - c), lerp(full[index(c, r + 1)], full[index(c + 1, r + 1)], u - c), v - r);
  };
  return { at, z: full, index, on };
}

/** The parts to wear as `toon`. `names`: the shapes of her face, `ADDED` among them; `head`: the bone she turns her face with. */
export function toons({ skin, iris }, names, head, middle) {
  const [COLUMNS, ROWS] = [24, 18], field = surface(skin, COLUMNS, ROWS);
  const still = (part) => part.pos.map(() => [0, 0, 0]);
  const sheets = SHEETS.map((name, cell) => {
    const part = { pos: [], nor: [], uv: [], skin: [], idx: [], targetNames: names }, out = [];
    for (let r = 0; r <= ROWS; r++) for (let c = 0; c <= COLUMNS; c++) {
      const [x, y] = field.at(c, r);
      out.push(sub([x, y, field.z[field.index(c, r)] + 0.0026], FOLDED));
      part.pos.push(FOLDED); part.nor.push([0, 0, 1]); part.skin.push([[head, 1]]);
      part.uv.push([(cell % CELLS[0] + lerp(0.004, 0.996, c / COLUMNS)) / CELLS[0], (floor(cell / CELLS[0]) + lerp(0.004, 0.996, r / ROWS)) / CELLS[1]]);
      if (r < ROWS && c < COLUMNS) { const k = r * (COLUMNS + 1) + c; part.idx.push(k, k + COLUMNS + 1, k + 1, k + 1, k + COLUMNS + 1, k + COLUMNS + 2); }
    }
    part.targets = names.map((n) => ({ pos: n === `Fcl_TON_${name}` ? out : still(part), nor: still(part) }));
    return part;
  });
  // In her eyes: on a copy of her iris, that goes where she looks.
  const eyes = IN_EYES.map((name, k) => {
    const heart = iris.pos.map((p) => middle(Math.sign(p[0]), p[2])), part = { ...iris, pos: heart, targetNames: names };
    part.uv = iris.uv.map(([u, v]) => [(1 + k + clamp(u * 2, 0.004, 0.996)) / CELLS[0], (1 + clamp(v, 0.004, 0.996)) / CELLS[1]]);
    part.targets = names.map((n) => ({ pos: n === `Fcl_TON_${name}` ? iris.pos.map((p, i) => sub([p[0], p[1], p[2] + 0.0012], heart[i])) : still(iris), nor: still(iris) }));
    return part;
  });
  return [...eyes, ...sheets];
}

/** A stroke of a brush: thin where it begins and ends. */
function stroke(points, wide, colour, { from = 0, to = 0, opacity = 1 } = {}) {
  const N = 28, at = Array.from({ length: N + 1 }, (_, i) => curve(points, i / N)), sides = [[], []];
  at.forEach(([x, y], i) => { const [a, b] = [at[max(0, i - 1)], at[min(N, i + 1)]], l = hypot(b[0] - a[0], b[1] - a[1]) || 1, t = i / N, w = (wide * max(smooth(0, 0.35, t), from) * max(smooth(1, 0.55, t), to)) / 2; sides[0].push([x - ((b[1] - a[1]) / l) * w, y + ((b[0] - a[0]) / l) * w]); sides[1].push([x + ((b[1] - a[1]) / l) * w, y - ((b[0] - a[0]) / l) * w]); });
  return `<path d="M${[...sides[0], ...sides[1].reverse()].map((p) => p.map((q) => q.toFixed(2)).join(" ")).join("L")}Z" fill="${colour}" fill-opacity="${opacity}"/>`;
}
const both = (content) => `${content}<g transform="scale(-1 1)">${content}</g>`;

/** Their picture. `rim`: the edges of her left eye; `box`: how large the square around her iris is. */
export async function toonPaint({ ink, blush }, { lower }, box) {
  const flip = (list) => list.map(([x, y]) => [x, -y]);
  const lid = flip(lower), x0 = lid[0][0], x1 = lid.at(-1)[0], under = (t) => curve(lid, t);
  const [WATER, DEEP, LIT] = ["#d8efff", "#8db6de", "#ffffff"];
  // Water stands along her lower lid, runs over at its outer third and goes down her cheek; the second one is late and thin.
  const run = (t, sway, wide, end) => {
    const [x, y] = under(t), path = [[x, y - 1], [x + sway, y + 12], [x + sway * 0.4, y + 27], [x - sway * 1.2, end]];
    return stroke(path, wide + 1.3, DEEP, { from: 0.7, to: 0.9 }) + stroke(path, wide, WATER, { from: 0.7, to: 0.9 }) + stroke(path.map(([a, b]) => [a - wide * 0.18, b]), wide * 0.26, LIT, { from: 0.4 })
      + `<ellipse cx="${path[3][0]}" cy="${end}" rx="${wide * 0.62 + 0.6}" ry="${wide * 0.8 + 0.6}" fill="${DEEP}"/><ellipse cx="${path[3][0]}" cy="${end}" rx="${wide * 0.62}" ry="${wide * 0.8}" fill="${WATER}"/><ellipse cx="${path[3][0] - wide * 0.2}" cy="${end - wide * 0.1}" rx="${wide * 0.16}" ry="${wide * 0.34}" fill="${LIT}"/>`;
  };
  const pool = Array.from({ length: 9 }, (_, i) => under(i / 8)), deep = pool.map(([x, y], i) => [x, y - 5.2 * sin((PI * i) / 8) ** 0.7]);
  const well = `<path d="M${[...pool.map(([x, y]) => [x, y + 0.8]), ...deep.reverse()].map((p) => p.map((q) => q.toFixed(2)).join(" ")).join("L")}Z" fill="${WATER}" fill-opacity=".82"/>${stroke(pool.map(([x, y]) => [x, y - 1.6]).slice(2, 7), 1.0, LIT)}`;
  const drop = (x, y, k, turn) => `<g transform="translate(${x} ${y}) rotate(${turn}) scale(${k})"><path d="M0 -8.6C1.2 -4.6 4.6 -1.4 4.6 2.4A4.6 4.6 0 0 1 -4.6 2.4C-4.6 -1.4 -1.2 -4.6 0 -8.6Z" fill="${DEEP}"/><path d="M0 -6.6C1.0 -3.6 3.8 -1.0 3.8 2.3A3.8 3.8 0 0 1 -3.8 2.3C-3.8 -1.0 -1.0 -3.6 0 -6.6Z" fill="${WATER}"/><path d="M-2.2 .6A2.6 2.6 0 0 0 -.6 4" stroke="${LIT}" stroke-width="1.1" fill="none" stroke-linecap="round"/></g>`;
  const arm = (turn) => `<g transform="rotate(${turn})">${stroke([[1.6, -8.4], [1.9, -3.4], [3.4, -1.9], [8.4, -1.6]], 2.5, "#c93049", { from: 0.45, to: 0.45 })}</g>`;
  const hatch = Array.from({ length: 5 }, (_, i) => stroke([[36 + i * 5.2, -40.5 + (i % 2) * 0.8], [38.6 + i * 5.2, -47.5 + (i % 2) * 0.8]], 1.05, "#dd5f64", { opacity: 0.85 })).join("");
  const spiral = (() => { const p = Array.from({ length: 60 }, (_, i) => { const a = 1.2 + i * 0.262, r = 0.7 + 0.205 * i; return [r * cos(a), r * sin(a) * 1.12]; }); return `<path d="M${p.map((q) => q.map((v) => v.toFixed(2)).join(" ")).join("L")}" fill="none" stroke="${ink}" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/>`; })();
  const star = (x, y, r, fill, turn = 0) => `<path transform="translate(${x} ${y}) rotate(${turn})" d="${Array.from({ length: 10 }, (_, i) => { const a = (i * PI) / 5 - PI / 2, q = i % 2 ? r * 0.5 : r; return `${i ? "L" : "M"}${(q * cos(a)).toFixed(2)} ${(q * sin(a)).toFixed(2)}`; }).join("")}Z" fill="${fill}" stroke="${fill}" stroke-width="1.2" stroke-linejoin="round"/>`;
  const drawn = {
    Tears: both(well + run(0.72, 3.4, 5.6, -20) + run(0.34, 1.2, 2.8, -36)),
    Sweat: drop(61, -99, 1.0, -10) + drop(66, -84, 0.5, -6),
    Vein: `<g transform="translate(-45 -101) scale(.92)">${[4, 94, 184, 274].map(arm).join("")}</g>`,
    Flush: `<radialGradient id="fl"><stop offset="0" stop-color="${blush}" stop-opacity=".62"/><stop offset=".55" stop-color="${blush}" stop-opacity=".40"/><stop offset="1" stop-color="${blush}" stop-opacity="0"/></radialGradient>${both(`<ellipse cx="45" cy="-43" rx="25" ry="13.5" fill="url(#fl)"/>`)}<ellipse cx="0" cy="-41" rx="30" ry="9" fill="url(#fl)" fill-opacity=".28"/>${both(hatch)}`,
    Star: star(0, -0.4, 8.2, "#ffe9a0", 6) + star(0, -0.4, 5.0, "#fffdf0", 6),
    Spiral: spiral,
  };
  const [w, h] = [2 * WIDE, HIGH - LOW], [W, H] = [2048, Math.round((2048 / CELLS[0]) * CELLS[1])];
  const order = [...SHEETS, ...IN_EYES], cell = W / CELLS[0];
  const cells = order.map((name, k) => `<svg x="${(k % CELLS[0]) * cell}" y="${floor(k / CELLS[0]) * cell}" width="${cell}" height="${cell}" preserveAspectRatio="none" viewBox="${k < SHEETS.length ? `${-WIDE} ${-HIGH} ${w} ${h}` : `${-box / 2} ${-box / 2} ${box} ${box}`}">${drawn[name]}</svg>`).join("");
  return png(sharp(svg(W, H, cells)));
}
