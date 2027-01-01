// Trims and cloth drawn by hand: piping, soft bows, set gems, and the strokes that make a fold.
import { add, clamp, cross, curve, lerp, mixSkins, mul, sheet, smooth, sub, unit, swing } from "./pano.mjs";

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
/** A roll of fur along a line of { at, out, skin }, drawn as anime draws it: round tufts with a clean edge, side by side. `up` is across the line. */
export const furRoll = (points, { thick, high, up = [0, 1, 0], tufts = 24 }) => {
  const last = points.length - 1;
  const middle = [];
  return sheet(tufts * 4, 10, (u, v) => {
    const x = u * last;
    const i = min(floor(x), last - 1);
    const [a, b] = [points[i], points[i + 1]];
    const mid = a.at.map((q, k) => lerp(q, b.at[k], x - i));
    const out = unit(a.out.map((q, k) => lerp(q, b.out[k], x - i)));
    const turn = v * 2 * PI;
    const lump = 0.86 + 0.30 * abs(sin(u * tufts * PI + 0.9 * sin(turn))) ** 0.7;
    middle.push(mid);
    return { pos: add(mid, add(mul(out, cos(turn) * thick * lump), mul(up, sin(turn) * high * lump))), uv: [(u * tufts * 0.25) % 1.0001, v], skin: x - i < 0.5 ? a.skin : b.skin };
  }, (p, i) => sub(p, middle[i]));
};
/** A ball of the same fur. */
export const furBall = (centre, r, skin) => sheet(28, 16, (u, v) => {
  const [a, b] = [u * 2 * PI, v * PI];
  const lump = 0.90 + 0.22 * (abs(sin(a * 3.5 + 1.2 * cos(b * 3))) * abs(sin(b * 4))) ** 0.7;
  return { pos: add(centre, [cos(a) * sin(b) * r * lump, cos(b) * r * lump, sin(a) * sin(b) * r * lump]), uv: [u, v], skin };
}, (p) => sub(p, centre));
/** The picture of fur: one tone, and the short curved strokes of a few tufts. */
export const furPaint = ({ lit, shade, ink: dark }) => `<rect width="256" height="128" fill="${lit}"/><path d="M0 92Q32 78 64 92T128 92T192 92T256 92V128H0Z" fill="${shade}"/>${[[30, 28, 14], [94, 46, -12], [150, 22, 12], [214, 50, -14], [62, 74, 10], [182, 78, -10]].map(([x, y, d]) => ink([[x, y], [x + d * 0.7, y + 5], [x + d, y + 17]], 3.4, dark)).join("")}`;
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
 * shows; it is gathered at the knot and full at the end. `boxes`: { loop, lining, tail, knot }; `piped`: the cord on its edges, or with no `hems` on its ends alone; `rest(p)`:
 * keeps the tails off what is under them; `root` and `gap`: how tall each loop is where it leaves the knot, and how far from the middle.
 */
export function softBow({ centre, normal, up, size, skin, tails = 0, spread = 0.36, boxes, depth = 0.24, rise = 0.12, piped = 0, hems = [-1, 1], wide = 0.46, knot = true, tilt = 0, root = 0.10, gap = 0.03, rest = (p) => p, hang, loops }) {
  const place0 = frameOf(centre, normal, up);
  const place = (x, y, z) => place0(x * size, y * size, z * size);
  const [cloth, cords] = [[], []];
  for (const s of [-1, 1]) {
    const at = (t, w) => {
      const x = (1 - cos(2 * PI * t)) / 2; // 0 at the knot, 1 where it turns
      const behind = smooth(0.45, 0.62, t);
      const half = lerp(root, wide, smooth(-0.05, 0.92, x) ** 0.9) * (1 - 0.20 * smooth(0.72, 1, x) ** 1.5);
      const gather = 0.040 * cos(w * PI * 2.6 + s * 0.5) * (1 - x) ** 0.8 * smooth(0, 0.25, x);
      const z = depth * sin(2 * PI * t) * x ** 0.35 * (1 - 0.32 * w * w) + (t < 0.5 ? gather : -gather);
      const lean = rise * x - 0.10 * x ** 3 + s * tilt * x;
      return place(s * (gap + x * (1 - 0.13 * w * w)), w * half * (1 - 0.06 * behind) + lean - 0.12 * behind * x, 0.04 + z);
    };
    // `loops(side, root, turn)`: a bone of its own for this loop, and the skin so far from the knot (0) to where it turns (1).
    const turns = loops?.(s, at(0, 0), at(0.5, 0));
    const wears = (t) => (turns ? turns((1 - cos(2 * PI * t)) / 2) : skin);
    const outward = (p, i) => { const t = floor(i / 7) / 20; const [a, b] = [at(max(0, t - 0.02), 0), at(min(1, t + 0.02), 0)]; return mul(cross(sub(b, a), sub(place(0, 1, 0), place(0, 0, 0))), s); };
    const loop = sheet(6, 20, (u, v) => ({ pos: at(v, u * 2 - 1), uv: [lerp(boxes.loop[0], boxes.loop[2], 0.01 + 0.98 * v), lerp(boxes.loop[1], boxes.loop[3], 0.99 - 0.98 * u)], skin: wears(v) }), outward);
    cloth.push(loop);
    cloth.push({ ...loop, pos: loop.pos.map((p, i) => sub(p, mul(loop.nor[i], size * 0.012))), nor: loop.nor.map((n) => mul(n, -1)), uv: loop.uv.map(([a, b]) => [lerp(boxes.lining[0], boxes.lining[2], (a - boxes.loop[0]) / (boxes.loop[2] - boxes.loop[0])), lerp(boxes.lining[1], boxes.lining[3], (b - boxes.loop[1]) / (boxes.loop[3] - boxes.loop[1]))]), idx: loop.idx.flatMap((_, i, all) => (i % 3 ? [] : [all[i], all[i + 2], all[i + 1]])) });
    if (piped) for (const w of hems) cords.push(piping(Array.from({ length: 19 }, (_, i) => { const t = 0.02 + (i / 18) * 0.72; return { at: at(t, w), out: normal, skin: wears(t) }; }), piped, { around: 4 }));
    if (tails) {
      const tail = (v, x) => {
        const w = lerp(0.07, 0.19, smooth(0, 0.7, v)) ;
        const notch = 0.10 * (1 - abs(x)) * smooth(0.7, 1, v);
        const d = v - notch;
        const wave = 0.05 * sin(d * 6.2 + x * 0.9 + s) * smooth(0, 0.3, d) + 0.03 * cos(x * PI * 1.5) * (1 - 0.4 * d);
        return rest(place(s * (0.04 + spread * d ** 0.85 + 0.045 * sin(d * 5)) + x * w, -0.02 - d * tails + s * x * 0.10 * d, 0.0 + wave));
      };
      // `hang(side, points)`: bones of its own for this end, and the skin along it.
      const own = hang?.(s, [0.05, 0.30, 0.54, 0.78, 1].map((v) => tail(v, 0)));
      const wears = (v) => (own ? own(clamp((v - 0.05) / 0.95)) : skin);
      const front = sheet(4, 11, (u, v) => ({ pos: tail(v, u * 2 - 1), uv: [lerp(boxes.tail[0], boxes.tail[2], 0.02 + 0.96 * u), lerp(boxes.tail[1], boxes.tail[3], 0.01 + 0.98 * v)], skin: wears(v) }), () => normal);
      cloth.push(front, { ...front, pos: front.pos.map((p, i) => sub(p, mul(front.nor[i], size * 0.010))), nor: front.nor.map((n) => mul(n, -1)), uv: front.uv.map(([a, b]) => [lerp(boxes.lining[0], boxes.lining[2], 0.3 + 0.2 * (a - boxes.tail[0])), lerp(boxes.lining[1], boxes.lining[3], 0.4 + 0.2 * (b - boxes.tail[1]))]), idx: front.idx.flatMap((_, i, all) => (i % 3 ? [] : [all[i], all[i + 2], all[i + 1]])) });
      if (piped && !hems.length) cords.push(piping(Array.from({ length: 7 }, (_, i) => ({ at: tail(0.995, -1 + i / 3), out: normal, skin: wears(1) })), piped, { around: 4 }));
      else if (piped) cords.push(piping([...Array.from({ length: 11 }, (_, i) => [0.12 + 0.88 * (i / 10), -1]), ...Array.from({ length: 6 }, (_, i) => [1, -1 + (i + 1) / 3]), ...Array.from({ length: 10 }, (_, i) => [1 - 0.88 * ((i + 1) / 10), 1])].map(([v, x]) => ({ at: tail(v, x), out: normal, skin: wears(v) })), piped, { around: 4 }));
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
/**
 * Bones for the loops and the ends of a bow (`softBow`), on `parent`: the loops are stiff and the ends hang. `rig`: { bone, springs }; `skin`:
 * what holds the bow; `front`: the way out of what is behind it.
 */
export function swingingBow(rig, name, parent, skin, front) {
  const piece = (kind, side, from, to, made) => swing(rig, `${name}${kind}${side > 0 ? "L" : "R"}`, parent, [from, to], made, { walls: [[to, front]] });
  return {
    loops: (side, root, turn) => { const go = piece("Loop", side, root, turn, "loop"); return (x) => go(skin, smooth(0.05, 0.75, x)); },
    hang: (side, points) => { const go = piece("Tie", side, points[0], points.at(-1), "tie"); return (v) => go(skin, smooth(0, 0.7, v)); },
  };
}
export const steps = (n) => Array.from({ length: n + 1 }, (_, i) => i / n);

// ---------------------------------------------------------------- what trims are made of
/** The options of a material for gold, for silver and for gems. */
export const METAL = { made: "metal", alpha: "OPAQUE", twoSided: false, outline: 0.0006, outlineColour: "#4a2d12", shift: 0, toony: 0.8, shade: "#b87a3e" };
export const PALE_METAL = { ...METAL, outlineColour: "#2c3558", shade: "#8b96c0" };
export const JEWEL = { made: "eye", alpha: "OPAQUE", twoSided: false, outline: 0.0004, outlineColour: "#1f0b5e", shade: "#ffffff" };
/** Line, body and lit half of a drawn cord. */
export const GOLDEN = ["#6b4319", "#e9bd59", "#f8dc92"];
export const SILVERY = ["#3a4670", "#c3cde6", "#f4f7ff"];

// ---------------------------------------------------------------- the picture of a ribbon and its gem
/** A part of a picture drawn in a square of 100. */
export const box = (x, y, w, h, content) => `<svg x="${x}" y="${y}" width="${w}" height="${h}" viewBox="0 0 100 100" preserveAspectRatio="none">${content}</svg>`;
/** Where the ribbon and the gems are in the picture that `ribbonPaint` draws, 1024 wide. The lower half is free, but for the last quarter. */
export const RIBBON = { loop: [0, 0, 0.5, 0.25], lining: [0, 0.25, 0.5, 0.5], tail: [0.5, 0, 0.75, 0.5], knot: [0.75, 0, 1, 0.25], gem: [0.75, 0.25, 1, 0.5], drop: [0.75, 0.75, 1, 1] };
/** The tones of a gem, from its rim to the light that gathers at its foot. */
export const VIOLET = { rim: "#1f0b5e", deep: "#34138c", body: "#4a1fb4", face: "#6a35dc", table: "#8450ee", light: "#b884ff", pale: "#e9d0ff" };
export const AQUA = { rim: "#0e3f6e", deep: "#1a5f98", body: "#2b84bd", face: "#46a8d8", table: "#6cc4e8", light: "#a4e6f8", pale: "#e4fbff" };
export function ribbonPaint({ lit, shade, ink: dark, lining, liningShade }, stone) {
  // A loop runs from the knot (left) around its end (middle) and back behind: its gathers open from the knot.
  const gathers = (m) => {
    const X = (x) => (m > 0 ? x : 100 - x);
    const run = (y0, y1, x1, w, colour, how) => ink([[X(0), y0], [X(x1 * 0.5), lerp(y0, y1, 0.45)], [X(x1), y1]], w, colour, how);
    return [[40, 14, 33, 13], [62, 88, 30, 14]].map((a) => run(...a, shade, { belly: 0.3, blunt: 0.5 })).join("")
      + [[38, 9, 30, 2.6], [45, 30, 38, 2.4], [55, 64, 34, 2.4], [63, 92, 27, 2.6]].map((a) => run(...a, dark, { belly: 0.4, blunt: 0.8 })).join("");
  };
  return `<rect width="1024" height="1024" fill="${lit}"/>
    ${box(0, 0, 512, 256, `<rect width="100" height="100" fill="${lit}"/><path d="M50 0Q44 30 47 55T44 100H100V0Z" fill="${shade}"/>${gathers(1)}${gathers(-1)}`)}
    ${box(0, 256, 512, 256, `<rect width="100" height="100" fill="${lining}"/><path d="M0 30Q30 40 100 20V0H0Z" fill="${liningShade}"/><path d="M0 50Q30 46 50 30M0 56Q30 62 50 80M100 50Q70 46 50 30" stroke="${dark}" stroke-width="1.6" fill="none"/>`)}
    ${box(512, 0, 256, 512, `<rect width="100" height="100" fill="${lit}"/><path d="M0 0H44Q26 30 34 55T26 100H0Z" fill="${shade}"/>${ink([[46, 0], [30, 30], [36, 58], [28, 92]], 4, dark, { belly: 0.2, blunt: 0.8 })}${ink([[62, 0], [70, 22], [64, 46]], 3.4, dark, { belly: 0.2, blunt: 0.8 })}`)}
    ${box(768, 0, 256, 256, `<rect width="100" height="100" fill="${lit}"/><path d="M0 0H34Q22 50 34 100H0Z" fill="${shade}"/>${[30, 48, 68].map((x, k) => ink([[x + 4, 0], [x - 3, 50], [x + 4, 100 - k * 14]], 4, dark, { belly: 0.5, blunt: 0.7 })).join("")}`)}
    ${box(768, 256, 256, 256, `<rect width="100" height="100" fill="${stone.rim}"/><ellipse cx="50" cy="51" rx="43" ry="43" fill="${stone.body}"/><path d="M50 12L76 30L82 60L62 86H38L18 60L24 30Z" fill="${stone.face}"/><path d="M18 60L38 86H62L82 60L62 66H38Z" fill="${stone.light}"/><path d="M38 86H62L56 70H44Z" fill="${stone.pale}"/><path d="M24 30L50 12L76 30L62 42H38Z" fill="${stone.deep}"/><path d="M38 42H62L68 58L50 72L32 58Z" fill="${stone.table}"/><path d="M24 30L38 42L32 58L18 60M76 30L62 42L68 58L82 60M32 58L38 86M68 58L62 86" stroke="${stone.light}" stroke-width="1.5" fill="none"/><path d="M27 24Q36 14 48 15L40 30L30 34Z" fill="#ffffff"/><circle cx="68" cy="70" r="3.4" fill="#fff"/>`)}
    ${box(768, 768, 256, 256, `<rect width="100" height="100" fill="${stone.body}"/><path d="M0 0H42L30 40L44 100H0Z" fill="${stone.deep}"/><path d="M42 0H62L70 40L52 100L36 40Z" fill="${stone.table}"/><path d="M36 44H70L52 100Z" fill="${stone.light}"/><path d="M42 8L56 6L60 30L44 34Z" fill="#fff"/>`)}`;
}
