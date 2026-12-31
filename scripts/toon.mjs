// What a strong feeling adds to her face: tears, a drop of sweat, a vein, a flush, and a star or a spiral in her eyes. Her lashes, brows and lips stay
// hers and do the acting (`rosto.mjs`, `boca.mjs`): a face that is replaced by a drawing is a sticker, and nobody feels anything for a sticker. Each waits
// folded up until its shape, `TON_<name>`, brings it out. Lengths in mm, heights from 1.3 m.
import { clamp, curve, lerp, mul, smooth, sub, svg } from "./pano.mjs";
import { png, sharp } from "./vroid.mjs";

const { PI, sin, cos, min, max, floor, abs, hypot } = Math;
/** What is known of her skin: x to both sides, and heights. */
const [WIDE, LOW, HIGH] = [80, -16, 134];
const CELLS = [4, 2];
/** The part of her face each sheet covers, in mm: from x to x and from height to height. From 0 it is the same on both sides, and one half is drawn.
 * No larger than the drawing on it: that is what keeps its line as sharp as those of her face. */
const BOXES = { Tears: [0, 72, 8, 92], Sweat: [44, 80, 80, 130], Vein: [-72, -32, 93, 133], Flush: [0, 80, 10, 80], Gloom: [-62, 62, 72, 132] };
const SHEETS = ["Tears", "Sweat", "Vein", "Flush", "Gloom"], IN_EYES = ["Star", "Spiral", "Wet"];
/** How much larger than her iris. */
const GROWN = { Spiral: 1.45, Star: 1.12, Wet: 1.0 };
export const ADDED = [...IN_EYES, ...SHEETS].map((n) => `Fcl_TON_${n}`);
/** Where the sheets wait: in the middle of her head. */
const FOLDED = [0, 1.385, -0.02];

/** How far ahead her skin is at each place of a grid, with nothing where her eyes and lips open: smoothed over from around. */
export function surface(skin, columns, rows, passes = 6) {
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
  for (let pass = 0; pass < 120; pass++) for (let r = 0; r <= rows; r++) for (let c = 0; c <= columns; c++) if (!known[index(c, r)]) {
    const near = [[c - 1, r], [c + 1, r], [c, r - 1], [c, r + 1]].filter(([p, q]) => p >= 0 && q >= 0 && p <= columns && q <= rows);
    full[index(c, r)] = near.reduce((s, [p, q]) => s + full[index(p, q)], 0) / near.length;
  }
  // A drawing lies on her smoothly: it does not go down into every hollow, and nothing of her comes through it.
  const bare = [...full];
  for (let pass = 0; pass < passes; pass++) { const was = [...full]; for (let r = 0; r <= rows; r++) for (let c = 0; c <= columns; c++) { const near = [[c - 1, r], [c + 1, r], [c, r - 1], [c, r + 1]].filter(([p, q]) => p >= 0 && q >= 0 && p <= columns && q <= rows); full[index(c, r)] = 0.4 * was[index(c, r)] + (0.6 * near.reduce((t, [p, q]) => t + was[index(p, q)], 0)) / near.length; } }
  for (let i = 0; i < full.length; i++) full[i] = max(full[i], bare[i]);
  const on = (x, y) => {
    const u = clamp((x * 1000 + WIDE) / (2 * WIDE)) * (columns - 1e-6), v = clamp((HIGH - (y - 1.3) * 1000) / (HIGH - LOW)) * (rows - 1e-6), [c, r] = [floor(u), floor(v)];
    return lerp(lerp(full[index(c, r)], full[index(c + 1, r)], u - c), lerp(full[index(c, r + 1)], full[index(c + 1, r + 1)], u - c), v - r);
  };
  return { on };
}

/** The parts to wear as `toon`. `names`: the shapes of her face, `ADDED` among them; `head`: the bone she turns her face with. */
export function toons({ skin, iris }, names, head, middle) {
  const [COLUMNS, ROWS] = [24, 18], field = surface(skin, 48, 36);
  const still = (part) => part.pos.map(() => [0, 0, 0]);
  const sheets = SHEETS.map((name, cell) => {
    const part = { pos: [], nor: [], uv: [], skin: [], idx: [], targetNames: names }, out = [], [left, right, low, high] = BOXES[name];
    for (let r = 0; r <= ROWS; r++) for (let c = 0; c <= COLUMNS; c++) {
      const s = c / COLUMNS, t = r / ROWS, x = lerp(left || -right, right, s) / 1000, y = 1.3 + lerp(high, low, t) / 1000, u = left ? s : abs(2 * s - 1);
      out.push(sub([x, y, field.on(x, y) + (name === "Tears" ? 0.0012 : 0.0026)], FOLDED));
      part.pos.push(FOLDED); part.nor.push([0, 0, 1]); part.skin.push([[head, 1]]);
      part.uv.push([(cell % CELLS[0] + lerp(0.004, 0.996, u)) / CELLS[0], (floor(cell / CELLS[0]) + lerp(0.004, 0.996, t)) / CELLS[1]]);
      if (r < ROWS && c < COLUMNS) { const k = r * (COLUMNS + 1) + c; part.idx.push(k, k + COLUMNS + 1, k + 1, k + 1, k + COLUMNS + 1, k + COLUMNS + 2); }
    }
    part.targets = names.map((n) => ({ pos: n === `Fcl_TON_${name}` ? out : still(part), nor: still(part) }));
    return part;
  });
  // In her eyes: on a copy of her iris, that goes where she looks.
  const eyes = IN_EYES.map((name, k) => {
    const heart = iris.pos.map((p) => middle(Math.sign(p[0]), p[2])), part = { ...iris, pos: heart, targetNames: names };
    const cell = SHEETS.length + k, centre = [-1, 1].map((side) => { const own = iris.pos.filter((p) => p[0] * side > 0); return [0, 1].map((q) => (min(...own.map((p) => p[q])) + max(...own.map((p) => p[q]))) / 2); });
    part.uv = iris.uv.map(([u, v]) => [((cell % CELLS[0]) + clamp(u * 2, 0.004, 0.996)) / CELLS[0], (floor(cell / CELLS[0]) + clamp(v, 0.004, 0.996)) / CELLS[1]]);
    part.targets = names.map((n) => ({ pos: n === `Fcl_TON_${name}` ? iris.pos.map((p, i) => { const q = GROWN[name] ?? 1, mid = centre[p[0] > 0 ? 1 : 0]; return sub([lerp(mid[0], p[0], q), lerp(mid[1], p[1], q), p[2] + 0.0012], heart[i]); }) : still(iris), nor: still(iris) }));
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

/** Their picture. `rim`: the edges of her left eye; `box`: how large the square around her iris is. */
export async function toonPaint({ ink, blush }, { lower }, box) {
  const flip = (list) => list.map(([x, y]) => [x, -y]);
  const lid = flip(lower), x0 = lid[0][0], x1 = lid.at(-1)[0], under = (t) => curve(lid, t);
  const [WATER, DEEP, LIT] = ["#d9efff", "#5b8fca", "#ffffff"];
  // Her eyes do the crying (`Wet`), and they run over: the water stands along her whole lower lid, with no line where it meets her eye, and hangs from it in
  // drips of different lengths. A drop on its own is a sticker.
  const N = 72, brink = (x) => { const k = clamp(lid.findIndex(([q]) => q >= x), 1, lid.length - 1), [p, q] = [lid[k - 1], lid[k]]; return lerp(p[1], q[1], clamp((x - p[0]) / (q[0] - p[0] || 1))); };
  const round = (u, at, wide, long) => long * max(0, 1 - ((u - at) / wide) ** 2) ** 0.5, hang = (u) => hypot(2.4 * sin(PI * clamp(u)) ** 0.5, round(u, 0.71, 0.19, 27), round(u, 0.29, 0.15, 10));
  const along = Array.from({ length: N + 1 }, (_, i) => { const u = i / N, x = lerp(x0 + 1.5, x1 - 1.5, u), long = hang(u); return { x, y: brink(x), foot: [x - 0.0032 * long * long, brink(x) + 0.4 + long] }; });
  const text = (l) => l.map((p) => p.map((q) => q.toFixed(2)).join(" ")).join("L"), foot = along.map((p) => p.foot), at = (u) => lerp(x0 + 1.5, x1 - 1.5, u);
  const light = (u, long, w) => { const x = at(u), y = brink(x); return stroke([[x, y + 3], [x - 0.3, y + 0.4 * long], [x - 1.2, y + 0.75 * long]], w, LIT, { from: 0.7, to: 0.4 }); };
  const stream = `<path d="M${text([...along.map(({ x, y }) => [x, y - 2.4]), ...[...foot].reverse()])}Z" fill="${WATER}"/><path d="M${text(foot)}" fill="none" stroke="${ink}" stroke-width="0.85" stroke-linejoin="round" stroke-linecap="round"/>${light(0.65, 27, 2.6)}${light(0.25, 9, 1.6)}`;
  const drop = (x, y, k, turn) => `<g transform="translate(${x} ${y}) rotate(${turn}) scale(${k})"><path d="M0 -8.6C1.2 -4.6 4.6 -1.4 4.6 2.4A4.6 4.6 0 0 1 -4.6 2.4C-4.6 -1.4 -1.2 -4.6 0 -8.6Z" fill="${WATER}" stroke="${ink}" stroke-width="${1.35 / k}" stroke-linejoin="round"/>${stroke([[-2.5, 0.2], [-2.6, 2.4], [-1.2, 4.2]], 1.2, LIT, { from: 0.5 })}</g>`;
  const bend = [[1.7, -9.2], [1.9, -3.8], [3.8, -1.9], [9.2, -1.7]];
  const arm = (turn, wide, colour) => `<g transform="rotate(${turn})">${stroke(bend, wide, colour, { from: 0.55, to: 0.55 })}</g>`;
  const hatch = Array.from({ length: 5 }, (_, i) => stroke([[36 + i * 5.2, -40.5 + (i % 2) * 0.8], [38.6 + i * 5.2, -47.5 + (i % 2) * 0.8]], 1.05, "#dd5f64", { opacity: 0.85 })).join("");
  // Drawn with a brush: it starts as a point and swells on the way out.
  const spiral = (() => { const at = (i) => { const a = 1.2 + i * 0.25, r = 0.5 + 0.215 * i; return [r * cos(a), r * sin(a) * 1.16]; }, N = 58; return Array.from({ length: N }, (_, i) => { const [p, q] = [at(i), at(i + 1)]; return `<path d="M${p.map((v) => v.toFixed(2)).join(" ")}L${q.map((v) => v.toFixed(2)).join(" ")}" stroke="${ink}" stroke-width="${(0.9 + 1.7 * sin((PI * (i + 4)) / (N + 6))).toFixed(2)}" stroke-linecap="round"/>`; }).join(""); })();
  const star = (x, y, r, fill, turn = 0) => `<path transform="translate(${x} ${y}) rotate(${turn})" d="${Array.from({ length: 10 }, (_, i) => { const a = (i * PI) / 5 - PI / 2, q = i % 2 ? r * 0.5 : r; return `${i ? "L" : "M"}${(q * cos(a)).toFixed(2)} ${(q * sin(a)).toFixed(2)}`; }).join("")}Z" fill="${fill}" stroke="${fill}" stroke-width="1.2" stroke-linejoin="round"/>`;
  const drawn = {
    Tears: stream,
    // The strokes of a dark thought: straight down from her fringe, each of its own length.
    Gloom: Array.from({ length: 17 }, (_, i) => { const x = -56 + i * 7, long = [22, 34, 27, 41, 30, 24, 37, 29, 44, 33, 25, 39, 28, 42, 31, 36, 23][i]; return stroke([[x, -124], [x, -124 + long * 0.5], [x, -124 + long]], 1.7, "#5a5390", { opacity: 0.8 }); }).join(""),
    Sweat: drop(64, -106, 2.1, -16),
    Vein: `<g transform="translate(-52 -114) rotate(-9) scale(1.7)">${[4, 94, 184, 274].map((t) => arm(t, 4.0, ink)).join("")}${[4, 94, 184, 274].map((t) => arm(t, 2.7, "#d8304a")).join("")}</g>`,
    Flush: `<radialGradient id="fl"><stop offset="0" stop-color="${blush}" stop-opacity=".62"/><stop offset=".55" stop-color="${blush}" stop-opacity=".40"/><stop offset="1" stop-color="${blush}" stop-opacity="0"/></radialGradient><ellipse cx="45" cy="-43" rx="25" ry="13.5" fill="url(#fl)"/><ellipse cx="0" cy="-41" rx="30" ry="9" fill="url(#fl)" fill-opacity=".28"/>${hatch}`,
    // The light of her iris turned into a star: it glows into the colour around it.
    Star: `<radialGradient id="sg"><stop offset="0" stop-color="#ffd76a" stop-opacity=".95"/><stop offset=".6" stop-color="#ffb54a" stop-opacity=".55"/><stop offset="1" stop-color="#ffb54a" stop-opacity="0"/></radialGradient><radialGradient id="sf"><stop offset="0" stop-color="#fffef2"/><stop offset=".55" stop-color="#fff0a8"/><stop offset="1" stop-color="#ffc94f"/></radialGradient><ellipse cx="0" cy="0.6" rx="9.6" ry="11.8" fill="url(#sg)"/>${star(0, 0, 12.6, "#e88b32", 4)}${star(0, 0, 11.6, "url(#sf)", 4)}<circle cx="-4.6" cy="-6.2" r="1.7" fill="#fff"/>`,
    Spiral: spiral,
    // Eyes full of tears: large lights that have run together, and a bright rim of water below.
    Wet: `<ellipse cx="-3.6" cy="-6.4" rx="4.9" ry="5.0" fill="#fff"/><ellipse cx="4.7" cy="2.4" rx="3.0" ry="3.4" fill="#fff"/><ellipse cx="-5.6" cy="4.6" rx="1.7" ry="1.8" fill="#fff"/><path d="M-8.4 7.2Q-6 4.9 -3.6 7Q-1.2 9 1.2 7Q3.6 5 6 7.2Q7.4 8.2 8.2 6.6Q6.4 12.6 0 12.6Q-6.4 12.6 -8.4 7.2Z" fill="#fff" fill-opacity=".72"/>`,
  };
  const [W, H] = [2048, Math.round((2048 / CELLS[0]) * CELLS[1])];
  const order = [...SHEETS, ...IN_EYES], cell = W / CELLS[0];
  const cells = order.map((name, k) => `<svg x="${(k % CELLS[0]) * cell}" y="${floor(k / CELLS[0]) * cell}" width="${cell}" height="${cell}" preserveAspectRatio="none" viewBox="${k < SHEETS.length ? (([left, right, low, high]) => `${left} ${-high} ${right - left} ${high - low}`)(BOXES[name]) : `${-box / 2} ${-box / 2} ${box} ${box}`}">${drawn[name]}</svg>`).join("");
  return png(sharp(svg(W, H, cells)));
}
