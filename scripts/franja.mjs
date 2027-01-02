// The fringe as a sheet draws it: one round curtain from her crown to her lashes, cut by a few slits that open towards the hem. Its pieces are
// wide and end close to each other: tufts that each end in a point look like wet hair, and a straight hem looks like a visor.
import { add, clamp, cross, finish, lerp, mul, smooth, sub, svg, unit } from "./pano.mjs";
import { ink } from "./rosto.mjs";
import { linearGradient, png, sharp } from "./vroid.mjs";

const { PI, sin, cos, sqrt, abs, max } = Math;
const TOP = 1.5; // where it begins, from her ears to her crown, in radians
const MM = 116; // millimetres in one radian of her head

/**
 * `at(theta, rise, lift)`: a point over her head. `slits`: [theta, how long, how open at the hem], in metres, from her right to her left; the first
 * and the last are its edges. `hem(theta)`: the rise where it ends; `ends`: for each piece, [how much further it goes, where its tip is from -1 to 1], and `round`: how much
 * shorter it is at its sides; `sweep(theta)`: how far
 * it is combed to a side on its way down; combed hair opens in the middle of a slit and closes at its end;
 * `root`: how much further round her head its first piece begins, where the parting is. `clear`: its tips are see-through. `skin(point)`: its weights.
 */
export function fringe({ at, slits, hem, low, lift = 0.006, ends, round = 0.075, sweep, root = 0, clear = false, skin }) {
  const [COLUMNS, ROWS] = [10, 48];
  const wide = max(...slits.map(([t]) => abs(t)));
  return slits.slice(1).map((right, i) => {
    const left = slits[i];
    const make = (deep) => {
      const part = { pos: [], uv: [], skin: [], idx: [] };
      for (let r = 0; r <= ROWS; r++) for (let c = 0; c <= COLUMNS; c++) {
        const [u, v] = [c / COLUMNS, 1 - (1 - r / ROWS) ** 1.25];
        const x = 2 * u - 1;
        const mid = lerp(left[0], right[0], u);
        // Every piece is longest near its tip, and round on both sides of it.
        const [longer, tip] = ends[i];
        const end = hem(mid) - longer + round * (abs(x - tip) / (1 + abs(tip))) ** 1.05;
        const rise = lerp(TOP, end, v);
        const near = ([, long]) => clamp(1 - ((rise - end) * 0.118) / (long || 1));
        const open = (slit) => ((slit[2] / 2) * (sweep ? sin(PI * near(slit) ** 0.8) : smooth(0, 1, near(slit)) ** 0.8)) / 0.115;
        const theta = mid + lerp(open(left), -open(right), u) + (sweep ? sweep(mid) * clamp((0.86 - rise) / 0.96) ** 1.8 : 0) - (i ? 0 : root * (1 - u) * smooth(0.62, 1.05, rise));
        const body = smooth(1.2, 0.1, rise);
        part.pos.push(at(theta * smooth(TOP + 0.35, 1.05, rise), rise, lift * smooth(-0.25, 0.35, rise) + 0.002 + body * ((i % 2 && !clear ? 0.0014 : 0) + 0.0034 * sqrt(max(0, 1 - x * x)) - 0.0022) - (deep ? 0.0004 + 0.002 * smooth(1, 0.6, v) : 0)));
        // The ink on a transparent fringe follows the sweep of each lock, not the vertical behind it.
        part.uv.push([((clear ? mid : theta) / wide + 1) / 2, (TOP - rise) / (TOP - low)]);
        part.skin.push(null);
      }
      for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLUMNS; c++) { const k = r * (COLUMNS + 1) + c; part.idx.push(k, k + COLUMNS + 1, k + 1, k + 1, k + COLUMNS + 1, k + COLUMNS + 2); }
      part.skin = part.pos.map(skin);
      return part;
    };
    const out = (p) => unit([p[0], max(0, p[1] - 1.41), p[2] + 0.022]);
    const lock = (left[0] + right[0]) / 2;
    const front = finish(make(false), out);
    front.lock = lock;
    // Light falls on the whole curtain, and only a little on each piece of it.
    front.nor = front.nor.map((n, k) => unit(add(mul(n, 0.35), mul(out(front.pos[k]), 0.65))));
    // The inside only carries the drawn line: a curtain that lets her skin through has none.
    if (clear) return [front];
    const back = finish(make(true), (p) => mul(out(p), -1));
    back.lock = lock;
    // At its border the inside looks outwards, so that the drawn line shows around every piece.
    const row = COLUMNS + 1;
    back.nor = back.nor.map((n, k) => {
      const [r, c] = [Math.floor(k / row), k % row];
      const side = c === 0 ? sub(back.pos[k], back.pos[k + 1]) : c === COLUMNS ? sub(back.pos[k], back.pos[k - 1]) : [0, 0, 0];
      const down = r === ROWS ? sub(back.pos[k], back.pos[k - row]) : [0, 0, 0];
      const rim = add(unit(side), unit(down));
      return c === 0 || c === COLUMNS || r === ROWS ? unit(add(mul(n, 0.3), rim)) : n;
    });
    return [front, back];
  }).flat();
}

/**
 * Its two pictures. `end(theta)`: the rise where it ends; `fade(theta)`: over how many millimetres above that it goes over into her skin, by letting it through; `lines`: [theta, from which rise, up to which, how thick];
 * `ovals`: [theta, rise, half width, half height] of the light, in millimetres; `shades`: [theta from, theta to, rise from], a deeper tone.
 */
export async function fringePaint({ wide, low, end, colours: { base, deep, line, light }, fade, lines, ovals, shades = [] }) {
  const [W, H] = [2 * wide * MM, (TOP - low) * MM];
  const [x, y] = [(theta) => (theta + wide) * MM, (rise) => (TOP - rise) * MM];
  const draw = (content) => svg(1024, 1024, `<svg width="1024" height="1024" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${content}</svg>`);
  const stroke = (colour) => ([theta, from, to, thick]) => { const n = 14; return ink(Array.from({ length: n + 1 }, (_, i) => { const t = i / n; return [x(theta * (1 - 0.10 * t * t)), -y(lerp(from, to, t))]; }), (t) => thick * smooth(-0.05, 0.22, t) * (1 - smooth(0.45, 1, t)) + 0.04, colour); };
  const map = draw(`<rect width="${W}" height="${H}" fill="${base}"/>
    ${shades.map(([a, b, rise]) => `<path d="M${x(a)} ${y(rise)}Q${x(lerp(a, b, 0.35))} ${y(lerp(rise, end(0), 0.6))} ${x(b)} ${H}H${x(a)}Z" fill="${deep}"/>`).join("")}${lines.map(stroke(line)).join("")}`);
  // How much of it there is goes in a picture of its own: drawn see-through, its colour would be lost where it is nearly gone.
  const STRIPS = 128;
  const strips = fade ? Array.from({ length: STRIPS }, (_, i) => {
    const theta = lerp(-wide, wide, (i + 0.5) / STRIPS), to = y(end(theta)) / H, from = to - fade(theta) / H;
    return [linearGradient(`f${i}`, [[0, "#fff"], [clamp(from), "#fff"], [clamp(to), "#000"], [1, "#000"]]), `<rect x="${(i * W) / STRIPS - 0.05}" width="${W / STRIPS + 0.1}" height="${H}" fill="url(#f${i})"/>`];
  }) : [];
  const there = fade && draw(`<defs>${strips.map(([g]) => g).join("")}</defs>${strips.map(([, r]) => r).join("")}${lines.map(stroke("#fff")).join("")}`);
  const shine = draw(`<filter id="s"><feGaussianBlur stdDeviation="0.25"/></filter><rect width="${W}" height="${H}" fill="#000"/><g fill="${light}" filter="url(#s)">${ovals.map(([t, r, w, h]) => `<ellipse cx="${x(t)}" cy="${y(r)}" rx="${w}" ry="${h}"/>`).join("")}</g>`);
  return { fringe: await png(fade ? sharp(await sharp(map).removeAlpha().png().toBuffer()).joinChannel(await sharp(there).removeAlpha().extractChannel(0).png().toBuffer()) : sharp(map).removeAlpha()), fringeLight: await png(sharp(shine).removeAlpha()) };
}
