// The faces she makes for a second when words are not enough: her eyes and her mouth go, and a drawing takes their place, as anime does. Each is a sheet
// that waits folded up inside her head; its shape, `TON_<name>`, brings it out and folds her own eyes away. What the pet does with them: `toon.blood`.
import { add, clamp, lerp, smooth, sub, svg } from "./pano.mjs";
import { png, sharp } from "./vroid.mjs";

const { PI, sin, cos, min, max, floor, abs, hypot } = Math;
/** What a sheet covers, in mm over her face: x to both sides, and heights from 1.3 m. */
const [WIDE, LOW, HIGH] = [80, -8, 112];
const CELLS = [4, 3];
/** The middle of her left eye on the drawing, y down. */
const E = [38, -69];
export const TOONS = ["Squee", "Shock", "Dizzy", "Starry", "Rage", "Sob", "Blank", "Feral", "Cat"];
/** Where they wait: in the middle of her head. */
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
  // A drawing lies on her smoothly: it does not go down into every hollow.
  for (let pass = 0; pass < 6; pass++) { const was = [...full]; for (let r = 0; r <= rows; r++) for (let c = 0; c <= columns; c++) { const near = [[c - 1, r], [c + 1, r], [c, r - 1], [c, r + 1]].filter(([p, q]) => p >= 0 && q >= 0 && p <= columns && q <= rows); full[index(c, r)] = 0.4 * was[index(c, r)] + (0.6 * near.reduce((t, [p, q]) => t + was[index(p, q)], 0)) / near.length; } }
  const on = (x, y) => {
    const u = clamp((x * 1000 + WIDE) / (2 * WIDE)) * (columns - 1e-6), v = clamp((HIGH - (y - 1.3) * 1000) / (HIGH - LOW)) * (rows - 1e-6), [c, r] = [floor(u), floor(v)];
    return lerp(lerp(full[index(c, r)], full[index(c + 1, r)], u - c), lerp(full[index(c, r + 1)], full[index(c + 1, r + 1)], u - c), v - r);
  };
  return { at, z: full, index, on };
}

/**
 * Adds the shapes to every part of `face` and gives the sheets, to be worn as `toonSkin` and `toonInk`. `names`: the shapes of her face, that get the new ones.
 * `head`: the bone she turns her face with; `rim`: the edges of her left eye.
 */
export function toons(face, names, head, rim) {
  const [COLUMNS, ROWS] = [24, 18];
  const { skin } = face;
  const field = surface(skin, COLUMNS, ROWS);
  const were = names.length;
  names.push(...TOONS.map((n) => `Fcl_TON_${n}`));
  // Her own eyes, brows and lips fold away, whichever comes.
  for (const [name, part] of Object.entries(face)) for (const _ of TOONS) part.targets.push({ pos: part.pos.map((p) => (name === "skin" ? [0, 0, 0] : sub(FOLDED, p))), nor: part.pos.map(() => [0, 0, 0]) });
  const sheet = (cell, lift, mine) => {
    const part = { pos: [], nor: [], uv: [], skin: [], idx: [], targets: Array.from({ length: names.length }, () => ({ pos: [], nor: [] })), targetNames: names };
    for (let r = 0; r <= ROWS; r++) for (let c = 0; c <= COLUMNS; c++) {
      const [x, y] = field.at(c, r), out = [x, y, field.z[field.index(c, r)] + lift];
      part.pos.push(FOLDED); part.nor.push([0, 0, 1]); part.skin.push([[head, 1]]);
      part.uv.push([(cell % CELLS[0] + lerp(0.004, 0.996, c / COLUMNS)) / CELLS[0], (floor(cell / CELLS[0]) + lerp(0.004, 0.996, r / ROWS)) / CELLS[1]]);
      part.targets.forEach((t, k) => { t.pos.push(k >= were && mine(k - were) ? sub(out, FOLDED) : [0, 0, 0]); t.nor.push([0, 0, 0]); });
      if (r < ROWS && c < COLUMNS) { const k = r * (COLUMNS + 1) + c; part.idx.push(k, k + COLUMNS + 1, k + 1, k + 1, k + COLUMNS + 1, k + COLUMNS + 2); }
    }
    return part;
  };
  // Skin over her mouth, and in each opening of her eyes, from edge to edge: past it a cover would show wherever her face has another shade.
  const mouth = sheet(TOONS.length, 0.0014, () => true);
  mouth.idx = mouth.idx.filter((_, i, all) => { const t = i - (i % 3); return [0, 1, 2].every((k) => { const v = all[t + k], [x, y] = field.at(v % (COLUMNS + 1), floor(v / (COLUMNS + 1))); return hypot(x / 0.025, (y - 1.313) / 0.015) < 1; }); });
  const front = skin.pos.filter((p) => p[2] > 0.0);
  const lids = [1, -1].map((s) => {
    const loop = [...rim.upper, ...[...rim.lower].reverse().slice(1, -1)].map(([x, y]) => { const at = [(s * x) / 1000, 1.3 + y / 1000]; return front.reduce((best, p) => (hypot(p[0] - at[0], p[1] - at[1]) < hypot(best[0] - at[0], best[1] - at[1]) ? p : best)); });
    const middle = loop.reduce((t, p) => add(t, p), [0, 0, 0]).map((x) => x / loop.length);
    // A little over the edge, and as full as the eye was.
    const out = [add(middle, [0, 0, 0.004]), ...loop.map((p) => add(p, [(p[0] - middle[0]) * 0.06, (p[1] - middle[1]) * 0.10, 0.0005]))];
    const idx = loop.flatMap((_, i) => { const [a, b] = [1 + i, 1 + ((i + 1) % loop.length)]; const up = (out[a][0] - out[0][0]) * (out[b][1] - out[0][1]) - (out[a][1] - out[0][1]) * (out[b][0] - out[0][0]) > 0; return up ? [0, a, b] : [0, b, a]; });
    return { pos: out.map(() => FOLDED), nor: out.map(() => [0, 0, 1]), uv: out.map(() => [((TOONS.length % CELLS[0]) + 0.5) / CELLS[0], (floor(TOONS.length / CELLS[0]) + 0.5) / CELLS[1]]), skin: out.map(() => [[head, 1]]), idx, targetNames: names,
      targets: names.map((_, k) => ({ pos: out.map((p) => (k >= were ? sub(p, FOLDED) : [0, 0, 0])), nor: out.map(() => [0, 0, 0]) })) };
  });
  return { skin: [mouth, ...lids], ink: TOONS.map((_, k) => sheet(k, 0.0050, (n) => n === k)) };
}

// ---------------------------------------------------------------- the drawings
const both = (content) => `${content}<g transform="scale(-1 1)">${content}</g>`;
/** `ink`: her line; `iris`: [dark, body, light] of her eyes; `skin`: the colour of her face; `fangs`: 1 or 2. */
function drawings({ ink, iris: [dark, body, light], skin, fangs }) {
  const line = (d, w = 2.4, more = "") => `<path d="${d}" fill="none" stroke="${ink}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" ${more}/>`;
  const RED = "#6d2230", TONGUE = "#f0908f", BLUSH = "#f58f8c", SWEAT = "#bfe4f7", BLUE = "#7fbfe8";
  const blush = (y = -45, much = 0.75) => both(`<ellipse cx="46" cy="${y}" rx="15" ry="8" fill="${BLUSH}" fill-opacity="${much * 0.55}"/><path d="M39 ${y + 3}l3 -7M45 ${y + 3}l3 -7M51 ${y + 3}l3 -7" stroke="#e4605f" stroke-width="1.3" stroke-linecap="round" fill="none"/>`);
  const drop = (x, y, s, turn = 0) => `<path transform="translate(${x} ${y}) rotate(${turn}) scale(${s})" d="M0 -10C3 -4 6 0 6 4A6 6 0 0 1 -6 4C-6 0 -3 -4 0 -10Z" fill="${SWEAT}" stroke="${ink}" stroke-width="${1.3 / s}"/><ellipse transform="translate(${x} ${y}) rotate(${turn}) scale(${s})" cx="-2" cy="4" rx="1.4" ry="2.4" fill="#fff"/>`;
  const fang = (x, y, s = 1) => `<path d="M${x - 2.2 * s} ${y}h${4.4 * s}l${-2.2 * s} ${5.4 * s}z" fill="#fff"/>`;
  const teeth = (y) => (fangs > 1 ? fang(-9, y) + fang(9, y) : fang(8, y));
  const mouth = (d, inside = "", w = 1.9) => `<clipPath id="m${d.length}"><path d="${d}"/></clipPath><path d="${d}" fill="${RED}"/><g clip-path="url(#m${d.length})">${inside}</g>${line(d, w)}`;
  const vein = (x, y, s) => `<g transform="translate(${x} ${y}) scale(${s}) rotate(12)" fill="none" stroke="#d8243c" stroke-width="3" stroke-linecap="round"><path d="M-3 -10Q-3 -3 -10 -3M3 -10Q3 -3 10 -3M-3 10Q-3 3 -10 3M3 10Q3 3 10 3"/></g>`;
  const star = (x, y, r, fill) => `<path transform="translate(${x} ${y})" d="M0 ${-r}Q${r * 0.16} ${-r * 0.16} ${r} 0Q${r * 0.16} ${r * 0.16} 0 ${r}Q${-r * 0.16} ${r * 0.16} ${-r} 0Q${-r * 0.16} ${-r * 0.16} 0 ${-r}Z" fill="${fill}"/>`;
  const white = (rx, ry, x = E[0], y = E[1]) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="#fff" stroke="${ink}" stroke-width="2.6"/>`;
  const swirl = (() => { let d = ""; for (let i = 0; i <= 90; i++) { const a = i * 0.21, r = 1.0 + 0.155 * i; d += `${i ? "L" : "M"}${(E[0] + r * cos(a)).toFixed(2)} ${(E[1] + r * sin(a)).toFixed(2)}`; } return d; })();
  return {
    Squee: both(line("M54 -79L27 -68L54 -57", 4.2) + line("M26 -90Q38 -97 52 -90", 2)) + blush() + mouth("M-19 -22Q0 -27 19 -22Q17 2 0 3Q-17 2 -19 -22Z", `<ellipse cx="0" cy="1" rx="13" ry="10" fill="${TONGUE}"/>${teeth(-24)}`),
    // The shade on her forehead is that of her skin (`PoseBlender.mood`), under her fringe.
    Shock: both(`${white(19, 20)}<circle cx="${E[0] - 1}" cy="${E[1]}" r="2.3" fill="${ink}"/>`) + mouth("M-12 -20Q-6 -26 0 -21Q6 -26 12 -20Q15 -9 9 -6Q4 -10 0 -6Q-4 -10 -9 -6Q-15 -9 -12 -20Z") + drop(60, -92, 0.9, -14),
    Dizzy: both(line(swirl, 2.5)) + blush(-42, 0.5) + mouth("M-15 -19Q-8 -25 0 -19Q8 -13 15 -19Q15 -6 5 -6Q0 -2 -6 -6Q-15 -7 -15 -19Z", `<ellipse cx="3" cy="-5" rx="9" ry="6" fill="${TONGUE}"/>`),
    Starry: both(`<ellipse cx="${E[0]}" cy="${E[1]}" rx="17.5" ry="20.5" fill="${dark}" stroke="${ink}" stroke-width="2.6"/><path d="M${E[0] - 15} ${E[1] + 4}Q${E[0]} ${E[1] - 6} ${E[0] + 15} ${E[1] + 4}Q${E[0] + 11} ${E[1] + 19} ${E[0]} ${E[1] + 19}Q${E[0] - 11} ${E[1] + 19} ${E[0] - 15} ${E[1] + 4}Z" fill="${body}"/>${star(E[0], E[1] - 1, 13.5, "#fff6b8")}<circle cx="${E[0] - 9}" cy="${E[1] - 12}" r="3.2" fill="#fff"/><circle cx="${E[0] + 9}" cy="${E[1] + 11}" r="2.2" fill="#fff"/>${line(`M${E[0] - 14} -99Q${E[0]} -106 ${E[0] + 14} -99`, 2)}`) + blush(-43, 1)
      + mouth("M-15 -22Q-7 -17 0 -22Q7 -17 15 -22Q12 -3 0 -2Q-12 -3 -15 -22Z", `<ellipse cx="0" cy="-2" rx="10" ry="8" fill="${TONGUE}"/>`) + star(62, -88, 7, "#ffe680") + star(-64, -56, 5, "#ffe680"),
    Rage: both(`<path d="M20 -74L56 -88Q61 -70 50 -58Q32 -52 20 -74Z" fill="#fff" stroke="${ink}" stroke-width="2.8" stroke-linejoin="round"/><circle cx="37" cy="-69" r="3.4" fill="${body}"/>${line("M15 -82L58 -101", 4.6)}`) + mouth("M-20 -22Q0 -29 20 -22Q25 -19 23 -8Q22 -2 16 -3Q0 -9 -16 -3Q-22 -2 -23 -8Q-25 -19 -20 -22Z", `<path d="M-26 -30H26V0H-26Z" fill="#fff"/><path d="M-25 -12L-18 -10L-12 -15L-6 -10L0 -15L6 -10L12 -15L18 -10L24 -14" fill="none" stroke="${ink}" stroke-width="1.8"/>`) + vein(-60, -92, 0.95) + `<path d="M-14 -80L-9 -73M14 -80L9 -73" stroke="${ink}" stroke-width="1.5" stroke-linecap="round"/>`,
    Sob: both(`<path d="M27 -65Q25 -40 21 -20Q19 -11 26 -11Q28 -7 33 -9Q40 -8 41 -15Q48 -38 50 -65Z" fill="${BLUE}" fill-opacity=".88"/><path d="M33 -58Q32 -36 28 -18M42 -58Q41 -38 36 -18" stroke="#e8f7ff" stroke-width="2.8" stroke-linecap="round" fill="none"/>${line("M20 -64Q38 -80 57 -66", 4)}${line("M22 -88Q34 -94 48 -85", 2.2)}`) + mouth("M-14 -11Q-18 -25 0 -25Q18 -25 14 -11Q9 -6 5 -10Q0 -5 -5 -10Q-9 -6 -14 -11Z", `<ellipse cx="0" cy="-7" rx="10" ry="7" fill="${TONGUE}"/>`),
    Blank: both(`${line("M20 -71H57", 4.4)}<path d="M29 -69a8 8 0 0 0 16 0Z" fill="${ink}"/>${line("M24 -90H52", 2.2)}`) + line("M-11 -15H11", 2.4) + drop(58, -94, 1.0, -10) + both(line("M52 -52H60M50 -47H58", 1.2, 'stroke-opacity=".6"')),
    Feral: both(`<path d="M17 -68Q24 -92 42 -91Q58 -88 60 -70Q52 -52 37 -51Q22 -53 17 -68Z" fill="#fff" stroke="${ink}" stroke-width="3" stroke-linejoin="round"/><circle cx="${E[0]}" cy="-70" r="6" fill="${body}" stroke="${dark}" stroke-width="2"/><circle cx="${E[0]}" cy="-70" r="1.8" fill="${light}"/>${line("M22 -45Q37 -40 53 -47", 1.5, 'stroke-opacity=".55"')}${line("M18 -98L50 -103", 2.6)}`) + blush(-39, 0.7)
      + mouth("M-29 -29Q0 -15 29 -29Q25 2 0 4Q-25 2 -29 -29Z", `<path d="M-30 -30Q0 -16 30 -30L28 -21Q0 -8 -28 -21Z" fill="#fff"/><ellipse cx="2" cy="1" rx="16" ry="10" fill="${TONGUE}"/>${fang(-17, -19, 1.3)}${fang(17, -19, 1.3)}`) + `<path d="M19 -9Q24 -2 22 5Q18 9 17 3Q18 -3 19 -9Z" fill="#dff3ff" stroke="${ink}" stroke-width="1"/>`,
    Cat: both(line("M20 -62Q38 -84 56 -62", 4.4)) + blush(-46, 1) + line("M-15 -20Q-14 -12 -7 -12Q0 -12 0 -19Q0 -12 7 -12Q14 -12 15 -20", 2.4) + star(60, -92, 6, "#fff6b8"),
    skin: `<rect x="${-WIDE}" y="${-HIGH}" width="${2 * WIDE}" height="${HIGH - LOW}" fill="${skin}"/>`,
  };
}

/** Their picture, one cell each. */
export async function toonPaint(style) {
  const [w, h] = [2 * WIDE, HIGH - LOW], [W, H] = [2048, Math.round((2048 / CELLS[0]) * CELLS[1] * (h / w))];
  const drawn = drawings(style);
  const cells = [...TOONS, "skin"].map((name, k) => `<svg x="${(k % CELLS[0]) * w}" y="${floor(k / CELLS[0]) * h}" width="${w}" height="${h}" viewBox="${-WIDE} ${-HIGH} ${w} ${h}">${drawn[name].replace(/id="(\w+)"/g, `id="$1${k}"`).replace(/url\(#(\w+)\)/g, `url(#$1${k})`)}</svg>`).join("");
  return png(sharp(svg(W, H, cells, `0 0 ${CELLS[0] * w} ${CELLS[1] * h}`)));
}
