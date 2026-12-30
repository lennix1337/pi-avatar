// Trims and cloth drawn by hand: piping, soft bows, set gems, and the strokes that make a fold.
import { add, clamp, cross, curve, finish, lerp, mixSkins, mul, sheet, smooth, sub, unit } from "./pano.mjs";

const { PI, sin, cos, hypot, min, max, floor, abs, sqrt } = Math;

// ---------------------------------------------------------------- strokes
const n1 = (x) => +x.toFixed(1);
/** A stroke that begins as a point, swells and ends as a point: from (x, y), `long` down, `lean` to the side, `wide` in the middle. */
export const stroke = (x, y, long, lean, wide, colour, opacity = 1) => {
  const near = (w) => `${n1(x + lean * 0.95 + w)} ${n1(y + long * 0.65)}`;
  const far = (w) => `${n1(x + lean * 0.15 + w)} ${n1(y + long * 0.35)}`;
  return `<path d="M${n1(x)} ${n1(y)}C${far(0)} ${near(0)} ${n1(x + lean)} ${n1(y + long)}C${near(wide)} ${far(wide)} ${n1(x)} ${n1(y)}Z" fill="${colour}" fill-opacity="${opacity}"/>`;
};
/** A smooth line of ink through points, `wide` at its fullest (at `belly`, 0..1) and pointed at both ends, or blunt where it begins. */
export function ink(points, wide, colour, { belly = 0.35, blunt = 0, opacity = 1 } = {}) {
  const N = max(10, points.length * 7);
  const at = (t) => curve(points, t);
  const sides = [[], []];
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const [p, a, b] = [at(t), at(max(0, t - 0.02)), at(min(1, t + 0.02))];
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const l = hypot(dx, dy) || 1;
    const w = (wide / 2) * (t < belly ? lerp(blunt, 1, smooth(0, belly, t)) : 1 - smooth(belly, 1, t) ** 1.2);
    sides[0].push(`${n1(p[0] - (dy / l) * w)} ${n1(p[1] + (dx / l) * w)}`);
    sides[1].unshift(`${n1(p[0] + (dy / l) * w)} ${n1(p[1] - (dx / l) * w)}`);
  }
  return `<path d="M${sides[0].concat(sides[1]).join("L")}Z" fill="${colour}" fill-opacity="${opacity}"/>`;
}
/** A smooth line through points, for `d`. */
export const line = (points, steps = points.length * 8) => `M${Array.from({ length: steps + 1 }, (_, i) => curve(points, i / steps).map(n1).join(" ")).join("L")}`;
/** The shade of a fold with a clean edge, and one thin line along its deep side. */
export const fold = (points, wide, shade, dark, { inked = 0.22, ...how } = {}) => ink(points, wide, shade, { belly: 0.45, ...how }) + ink(points.map(([x, y], i, all) => [x - wide * 0.4 * sin((PI * i) / (all.length - 1)), y]), max(2.4, wide * inked), dark, { belly: 0.45, blunt: 0.3 });
/** A trim in two tones between two thin lines: `tones` are the line, the trim and its lit half. */
export const cord = (d, wide, [dark, body, light]) => `<path d="${d}" fill="none" stroke="${dark}" stroke-width="${wide}"/><path d="${d}" fill="none" stroke="${body}" stroke-width="${wide * 0.7}"/><path transform="translate(0 ${-wide * 0.17})" d="${d}" fill="none" stroke="${light}" stroke-width="${wide * 0.3}"/>`;
/** A crystal of snow for embroidery: tapered arms, two pairs of branches and a small heart. */
export function crystal(x, y, r, colour, { turn = 0, heart = true, opacity = 1 } = {}) {
  const arm = `M${-r * 0.05} 0L${-r * 0.035} ${-r * 0.93}L0 ${-r}L${r * 0.035} ${-r * 0.93}L${r * 0.05} 0Z`;
  const branch = (at, long, s) => `M0 ${-r * (at - 0.05)}L${s * r * long * 0.87} ${-r * (at + long * 0.62)}L${s * r * long * 0.72} ${-r * (at + long * 0.62)}L0 ${-r * (at + 0.07)}Z`;
  const one = `<path d="${arm}${[1, -1].map((s) => branch(0.34, 0.26, s) + branch(0.6, 0.3, s)).join("")}"/>`;
  return `<g transform="translate(${n1(x)} ${n1(y)}) rotate(${turn})" fill="${colour}" fill-opacity="${opacity}">${[0, 60, 120, 180, 240, 300].map((a) => `<g transform="rotate(${a})">${one}</g>`).join("")}${heart ? `<path d="${Array.from({ length: 6 }, (_, k) => `${k ? "L" : "M"}${n1(r * 0.2 * sin((k + 0.5) * PI / 3))} ${n1(-r * 0.2 * cos((k + 0.5) * PI / 3))}`).join("")}Z"/>` : ""}</g>`;
}

// ---------------------------------------------------------------- geometry
/** A thin round cord along points of { at, out, skin }; `closed` when the last point is the first. */
export function piping(points, wide, { around = 6, closed = false, flat = 1 } = {}) {
  const last = points.length - 1;
  const middle = [];
  const [before, after] = closed ? [(r) => (r ? r - 1 : last - 1), (r) => (r < last ? r + 1 : 1)] : [(r) => max(r - 1, 0), (r) => min(r + 1, last)];
  return sheet(around, last, (u, v, _, r) => {
    const { at, out, skin, size = 1 } = points[r];
    const way = unit(sub(points[after(r)].at, points[before(r)].at));
    const side = unit(cross(out, way));
    const a = u * 2 * PI;
    middle.push(at);
    return { pos: add(at, add(mul(side, cos(a) * wide * size), mul(cross(way, side), sin(a) * wide * size * flat))), uv: [0.5, 0.5], skin };
  }, (p, i) => sub(p, middle[i]));
}
/** The place on a mesh that wears the point (u, v) of its picture. */
export function onPart(part, [u, v]) {
  let best = [Infinity];
  for (let i = 0; i < part.idx.length; i += 3) {
    const t = part.idx.slice(i, i + 3);
    const [a, b, c] = t.map((k) => part.uv[k]);
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
    if (abs(area) < 1e-12) continue;
    const y = ((u - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (v - a[1])) / area;
    const z = ((b[0] - a[0]) * (v - a[1]) - (u - a[0]) * (b[1] - a[1])) / area;
    const w = [1 - y - z, y, z];
    const off = -min(0, ...w);
    if (off < best[0]) best = [off, t, w];
    if (!off) break;
  }
  const [, t, raw] = best;
  const w = raw.map((x) => clamp(x));
  const sum = w[0] + w[1] + w[2];
  const mixOf = (list) => t.reduce((s, k, i) => add(s, mul(list[k], w[i] / sum)), [0, 0, 0]);
  return { at: mixOf(part.pos), out: unit(mixOf(part.nor)), skin: mixSkins(t.map((k, i) => [part.skin[k], w[i] + 1e-6])) };
}
const frameOf = (centre, normal, up) => { const side = unit(cross(up, normal)); const top = cross(normal, side); return (x, y, z) => add(centre, add(add(mul(side, x), mul(top, y)), mul(normal, z))); };
/** A cabochon: `rx` and `ry` half its size, `high` its back. The picture lies on it as seen from the front. */
export function gem(centre, normal, up, rx, ry, high, skin, box = [0, 0, 1, 1], columns = 20, rows = 5) {
  const place = frameOf(centre, normal, up);
  return sheet(columns, rows, (u, v) => {
    const [a, b] = [u * 2 * PI, (v * PI) / 2];
    return { pos: place(cos(a) * rx * sin(b), sin(a) * ry * sin(b), high * cos(b)), uv: [lerp(box[0], box[2], 0.5 + 0.49 * cos(a) * sin(b)), lerp(box[1], box[3], 0.5 - 0.49 * sin(a) * sin(b))], skin };
  }, () => normal);
}
/** What holds a gem: a moulded ring with a bead at each of `beads` places. */
export function setting(centre, normal, up, rx, ry, thick, skin, { beads = 0, bead = thick * 1.1, sides = 22, around = 5 } = {}) {
  const place = frameOf(centre, normal, up);
  const parts = [piping(Array.from({ length: sides + 1 }, (_, i) => { const a = (i / sides) * 2 * PI; return { at: place(cos(a) * rx, sin(a) * ry, 0), out: normal, skin }; }), thick, { closed: true, around })];
  for (let k = 0; k < beads; k++) { const a = ((k + 0.5) / beads) * 2 * PI; parts.push(gem(place(cos(a) * (rx + thick * 1.2), sin(a) * (ry + thick * 1.2), -thick * 0.2), normal, up, bead, bead, bead, skin, undefined, 6, 2)); }
  return parts;
}
/** A gem cut to a point at both ends, hanging from `top`. */
export function pendant(top, normal, up, wide, long, skin, box = [0, 0, 1, 1]) {
  const place = frameOf(top, normal, up);
  const middle = place(0, -long * 0.6, 0);
  return sheet(6, 3, (u, _, __, r) => {
    const a = (u + 1 / 12) * 2 * PI;
    const [y, w] = [[0, 0.02], [-0.36, 1], [-0.52, 1], [-1, 0.02]][r];
    return { pos: place(cos(a) * wide * w, y * long, sin(a) * wide * 0.7 * w), uv: [lerp(box[0], box[2], 0.5 + 0.48 * cos(a) * w), lerp(box[1], box[3], 0.02 - y * 0.96)], skin };
  }, (p) => sub(p, middle));
}
/**
 * A soft bow. Each loop is one ribbon that leaves the knot, turns and comes back behind, open at the top and bottom so that its lining
 * shows; it is gathered at the knot and full at the end. `boxes`: { loop, lining, tail, knot }; `piped`: the cord on its edges; `rest(p)`:
 * keeps the tails off what is under them.
 */
export function softBow({ centre, normal, up, size, skin, tails = 0, spread = 0.36, boxes, depth = 0.24, rise = 0.12, piped = 0, wide = 0.46, knot = true, tilt = 0, rest = (p) => p }) {
  const place0 = frameOf(centre, normal, up);
  const place = (x, y, z) => place0(x * size, y * size, z * size);
  const [cloth, cords] = [[], []];
  for (const s of [-1, 1]) {
    const at = (t, w) => {
      const x = (1 - cos(2 * PI * t)) / 2; // 0 at the knot, 1 where it turns
      const behind = smooth(0.45, 0.62, t);
      const half = lerp(0.10, wide, smooth(-0.05, 0.92, x) ** 0.9) * (1 - 0.20 * smooth(0.72, 1, x) ** 1.5);
      const gather = 0.040 * cos(w * PI * 2.6 + s * 0.5) * (1 - x) ** 0.8 * smooth(0, 0.25, x);
      const z = depth * sin(2 * PI * t) * x ** 0.35 * (1 - 0.32 * w * w) + (t < 0.5 ? gather : -gather);
      const lean = rise * x - 0.10 * x ** 3 + s * tilt * x;
      return place(s * (0.03 + x * (1 - 0.13 * w * w)), w * half * (1 - 0.06 * behind) + lean - 0.12 * behind * x, 0.04 + z);
    };
    const outward = (p, i) => { const t = floor(i / 7) / 20; const [a, b] = [at(max(0, t - 0.02), 0), at(min(1, t + 0.02), 0)]; return mul(cross(sub(b, a), sub(place(0, 1, 0), place(0, 0, 0))), s); };
    const loop = sheet(6, 20, (u, v) => ({ pos: at(v, u * 2 - 1), uv: [lerp(boxes.loop[0], boxes.loop[2], 0.01 + 0.98 * v), lerp(boxes.loop[1], boxes.loop[3], 0.99 - 0.98 * u)], skin }), outward);
    cloth.push(loop);
    cloth.push({ ...loop, pos: loop.pos.map((p, i) => sub(p, mul(loop.nor[i], size * 0.012))), nor: loop.nor.map((n) => mul(n, -1)), uv: loop.uv.map(([a, b]) => [lerp(boxes.lining[0], boxes.lining[2], (a - boxes.loop[0]) / (boxes.loop[2] - boxes.loop[0])), lerp(boxes.lining[1], boxes.lining[3], (b - boxes.loop[1]) / (boxes.loop[3] - boxes.loop[1]))]), idx: loop.idx.flatMap((_, i, all) => (i % 3 ? [] : [all[i], all[i + 2], all[i + 1]])) });
    if (piped) for (const w of [-1, 1]) cords.push(piping(Array.from({ length: 19 }, (_, i) => { const t = 0.02 + (i / 18) * 0.72; return { at: at(t, w), out: normal, skin }; }), piped, { around: 4 }));
    if (tails) {
      const tail = (v, x) => {
        const w = lerp(0.07, 0.19, smooth(0, 0.7, v)) ;
        const notch = 0.10 * (1 - abs(x)) * smooth(0.7, 1, v);
        const d = v - notch;
        const wave = 0.05 * sin(d * 6.2 + x * 0.9 + s) * smooth(0, 0.3, d) + 0.03 * cos(x * PI * 1.5) * (1 - 0.4 * d);
        return rest(place(s * (0.04 + spread * d ** 0.85 + 0.045 * sin(d * 5)) + x * w, -0.02 - d * tails + s * x * 0.10 * d, 0.0 + wave));
      };
      const front = sheet(4, 11, (u, v) => ({ pos: tail(v, u * 2 - 1), uv: [lerp(boxes.tail[0], boxes.tail[2], 0.02 + 0.96 * u), lerp(boxes.tail[1], boxes.tail[3], 0.01 + 0.98 * v)], skin }), () => normal);
      cloth.push(front, { ...front, pos: front.pos.map((p, i) => sub(p, mul(front.nor[i], size * 0.010))), nor: front.nor.map((n) => mul(n, -1)), uv: front.uv.map(([a, b]) => [lerp(boxes.lining[0], boxes.lining[2], 0.3 + 0.2 * (a - boxes.tail[0])), lerp(boxes.lining[1], boxes.lining[3], 0.4 + 0.2 * (b - boxes.tail[1]))]), idx: front.idx.flatMap((_, i, all) => (i % 3 ? [] : [all[i], all[i + 2], all[i + 1]])) });
      if (piped) cords.push(piping([...Array.from({ length: 11 }, (_, i) => [0.12 + 0.88 * (i / 10), -1]), ...Array.from({ length: 6 }, (_, i) => [1, -1 + (i + 1) / 3]), ...Array.from({ length: 10 }, (_, i) => [1 - 0.88 * ((i + 1) / 10), 1])].map(([v, x]) => ({ at: tail(v, x), out: normal, skin })), piped, { around: 4 }));
    }
  }
  if (knot) cloth.push(sheet(8, 6, (u, v) => {
    const a = (u - 0.5) * PI * 1.1;
    const w = v * 2 - 1;
    const r = 0.115 * (1 - 0.10 * w * w);
    return { pos: place(sin(a) * r * (1 + 0.12 * w * w), w * 0.15, 0.05 + 0.115 * cos(a) * sqrt(max(0.05, 1 - 0.5 * w ** 4))), uv: [lerp(boxes.knot[0], boxes.knot[2], 0.03 + 0.94 * u), lerp(boxes.knot[1], boxes.knot[3], 0.03 + 0.94 * v)], skin };
  }, () => normal));
  return { cloth, cords };
}
/** Closes a sheet of cloth: its other side, a little behind, with its own place in the picture. */
export const lined = (part, gap, uvOf = (uv) => uv) => finish({ ...part, pos: part.pos.map((p, i) => sub(p, mul(part.nor[i], gap))), uv: part.uv.map(uvOf), idx: [...part.idx] }, (_, i) => mul(part.nor[i], -1));
export const steps = (n) => Array.from({ length: n + 1 }, (_, i) => i / n);
