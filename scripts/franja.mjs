// The fringe as a sheet draws it: one round curtain from her crown to her lashes, cut by a few thin slits, with an even hem. Tufts that each
// end in a point look like wet hair.
import { add, clamp, cross, finish, lerp, mul, smooth, sub, svg, unit } from "./pano.mjs";
import { ink } from "./rosto.mjs";
import { linearGradient, png, sharp } from "./vroid.mjs";

const { PI, sin, cos, sqrt, abs, max } = Math;
const TOP = 1.5; // where it begins, from her ears to her crown, in radians
const MM = 116; // millimetres in one radian of her head

/**
 * `at(theta, rise, lift)`: a point over her head. `slits`: [theta, how long, how open at the hem], in metres, from her right to her left; the first
 * and the last are its edges. `hem(theta)`: the rise where it ends. `fades`: it goes over into her skin, and its hem has no line. `skin(point)`: its weights.
 */
export function fringe({ at, slits, hem, low, lift = 0.006, fades = false, skin }) {
  const [COLUMNS, ROWS] = [10, 26];
  const wide = max(...slits.map(([t]) => abs(t)));
  return slits.slice(1).map((right, i) => {
    const left = slits[i];
    const make = (deep) => {
      const part = { pos: [], uv: [], skin: [], idx: [] };
      for (let r = 0; r <= ROWS; r++) for (let c = 0; c <= COLUMNS; c++) {
        const [u, v] = [c / COLUMNS, 1 - (1 - r / ROWS) ** 1.25];
        const x = 2 * u - 1;
        const mid = lerp(left[0], right[0], u);
        // The corners of the hem are round, and a little shorter than its middle.
        const end = hem(mid) + 0.010 * abs(x) ** 6;
        const rise = lerp(TOP, end, v);
        const open = ([, long, gap]) => ((gap / 2) * smooth(long || 1, 0, (rise - end) * 0.118) ** 0.8) / 0.115;
        const theta = mid + lerp(open(left), -open(right), u);
        const body = smooth(1.2, 0.1, rise);
        part.pos.push(at(theta * smooth(TOP + 0.35, 1.05, rise), rise, lift + body * ((i % 2 ? 0.0014 : 0) + 0.0034 * sqrt(max(0, 1 - x * x)) - 0.0022) - (deep ? 0.0024 : 0)));
        part.uv.push([(theta / wide + 1) / 2, (TOP - rise) / (TOP - low)]);
        part.skin.push(null);
      }
      for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLUMNS; c++) { const k = r * (COLUMNS + 1) + c; part.idx.push(k, k + COLUMNS + 1, k + 1, k + 1, k + COLUMNS + 1, k + COLUMNS + 2); }
      part.skin = part.pos.map(skin);
      return part;
    };
    const out = (p) => unit([p[0], max(0, p[1] - 1.41), p[2] + 0.022]);
    const front = finish(make(false), out);
    // Light falls on the whole curtain, and only a little on each piece of it.
    front.nor = front.nor.map((n, k) => unit(add(mul(n, 0.35), mul(out(front.pos[k]), 0.65))));
    const back = finish(make(true), (p) => mul(out(p), -1));
    // At its border the inside looks outwards, so that the drawn line shows around every piece.
    const row = COLUMNS + 1;
    back.nor = back.nor.map((n, k) => {
      const [r, c] = [Math.floor(k / row), k % row];
      const side = c === 0 ? sub(back.pos[k], back.pos[k + 1]) : c === COLUMNS ? sub(back.pos[k], back.pos[k - 1]) : [0, 0, 0];
      const down = r === ROWS && !fades ? sub(back.pos[k], back.pos[k - row]) : [0, 0, 0];
      const rim = add(unit(side), unit(down));
      return c === 0 || c === COLUMNS || (r === ROWS && !fades) ? unit(add(mul(n, 0.3), rim)) : n;
    });
    return [front, back];
  }).flat();
}

/**
 * Its two pictures. `fade`: [colour of her skin, over how many millimetres it goes to it]; `lines`: [theta, from which rise, up to which, how thick];
 * `ovals`: [theta, rise, half width, half height] of the light, in millimetres; `shades`: [theta from, theta to, rise from], a deeper tone.
 */
export async function fringePaint({ wide, low, end, colours: { base, deep, line, light }, fade, lines, ovals, shades = [] }) {
  const [W, H] = [2 * wide * MM, (TOP - low) * MM];
  const [x, y] = [(theta) => (theta + wide) * MM, (rise) => (TOP - rise) * MM];
  const draw = (content) => svg(1024, 1024, `<svg width="1024" height="1024" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${content}</svg>`);
  const stroke = ([theta, from, to, thick]) => { const n = 6; return ink(Array.from({ length: n + 1 }, (_, i) => { const t = i / n; return [x(theta * (1 - 0.10 * t * t)), -y(lerp(from, to, t))]; }), (t) => thick * (1 - smooth(0.35, 1, t)) + 0.05, line); };
  const [from, to] = fade ? [(y(end) - fade[1]) / H, y(end) / H] : [1, 1];
  const map = draw(`<defs>${fade ? linearGradient("f", [[0, base], [clamp(from), base], [clamp(to), fade[0]], [1, fade[0]]]) : ""}</defs><rect width="${W}" height="${H}" fill="${fade ? "url(#f)" : base}"/>
    ${shades.map(([a, b, rise]) => `<path d="M${x(a)} ${y(rise)}Q${x(lerp(a, b, 0.35))} ${y(lerp(rise, end, 0.6))} ${x(b)} ${H}H${x(a)}Z" fill="${deep}"/>`).join("")}${lines.map(stroke).join("")}`);
  const shine = draw(`<filter id="s"><feGaussianBlur stdDeviation="0.25"/></filter><rect width="${W}" height="${H}" fill="#000"/><g fill="${light}" filter="url(#s)">${ovals.map(([t, r, w, h]) => `<ellipse cx="${x(t)}" cy="${y(r)}" rx="${w}" ry="${h}"/>`).join("")}</g>`);
  return { fringe: await png(sharp(map).removeAlpha()), fringeLight: await png(sharp(shine).removeAlpha()) };
}
