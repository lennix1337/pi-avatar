// Party: an aurora dress over tulle, with petals of ice at the waist, puffed sleeves, long gloves, a crown of crystals and a great bow behind.
import { across, add, along, bow, blur, clamp, crease, cross, dice, dome, down, glow, GOLD, inside, lerp, mix, mixSkins, mul, rgb, sheet, smooth, snowflake, spark, svg, trim, tube, unit, wrap } from "../pano.mjs";

const { PI, sin, cos, exp, hypot, min, max, abs, round } = Math;
const AURORA = [[0, "#e9fbff"], [0.16, "#b4ecf6"], [0.4, "#74cfe8"], [0.62, "#6aa0ee"], [0.82, "#7f6ade"], [1, "#4b3aa6"]];
const [ICE, AQUA, TEAL, NIGHT] = ["#f3fcff", "#8fdcec", "#2f86ab", "#33277e"];

export default async function festa(kit) {
  const { sharp, chest, HIPS, waistRing, ringAt, skirtPoint, skirtSkin, sleeve, armAt, direction, calf, crown, HEAD, ribbons, keepAt, picture } = kit;
  const random = dice(41);
  const parts = [];
  const wear = (part, material) => parts.push(...[part].flat().map((p) => ({ ...p, material })));
  const outward = (p) => [p[0], 0, p[2]];

  // ---------------------------------------------------------------- bodice: her own chest, a little larger
  const push = (part, amount) => ({ ...part, pos: part.pos.map((p, i) => add(p, mul(part.nor[i], amount(p)))) });
  wear(push(chest, ([, y]) => 0.0035 + 0.0025 * (1 - smooth(1.04, 1.1, y))), "Bodice");

  // ---------------------------------------------------------------- skirts, from the inside out
  const ring = (columns, rows, length, shape) => sheet(columns, rows, (u, v) => { const theta = (u + 0.5) * 2 * PI; const d = 0.004 + v * length(theta); return { pos: skirtPoint(theta, d, shape(u, v, d, theta), 1.06), skin: skirtSkin(theta, d) }; }, outward);
  const grow = (d) => smooth(0.019, 0.08, d);
  const tulle = (length, room, waves, deep, material) => { const part = ring(waves * 6, 9, () => length, (u, v, d) => room * grow(d) + deep * d * v * sin(u * 2 * PI * waves) + 0.012 * d * sin(u * 2 * PI * 7 + length * 30)); wear(part, material); };
  tulle(0.445, -0.014, 34, 0.030, "Tulle");
  tulle(0.418, -0.006, 28, 0.026, "Tulle");
  const FLUTES = 14;
  // One more in front that stays with the hips: seated, it closes the lap between her knees.
  wear(sheet(60, 8, (u, v) => { const theta = (u - 0.5) * 0.9 * PI, d = 0.03 + 0.29 * v; return { pos: skirtPoint(theta, d, 0.010 * smooth(0, 0.4, v) * sin(u * 2 * PI * 11), 0.55), uv: [u * 0.45, 0.004 + 0.74 * v], skin: [[HIPS, 1]] }; }, outward), "Tulle");
  const skirt = ring(FLUTES * 14, 14, (theta) => 0.385 - 0.012 * cos(theta), (u, v, d) => 0.018 * grow(d) + 0.050 * max(0, d - 0.02) * (0.5 + 0.5 * cos(u * 2 * PI * FLUTES)) ** 0.8);
  wear(skirt, "Skirt");
  wear(inside(skirt, 0.0015), "SkirtInside");

  // Petals of ice: long ones over short ones, open at the front.
  const petal = (theta0, half, length, room, curl) => {
    const part = sheet(12, 12, (u, v) => {
      const x = (u - 0.5) * 2;
      const wide = half * (0.62 + 0.38 * sin(PI * min(1, v * 1.25) * 0.5)) * (1 - smooth(0.45, 1.02, v) ** 1.5);
      const theta = theta0 + x * wide;
      const d = 0.006 + v * length;
      return { pos: skirtPoint(theta, d, room * grow(d) + 0.010 * (1 - x * x) * grow(d) + curl * smooth(0.5, 1, v) ** 2, 1.06), uv: [0.5 + 0.49 * x * (0.62 + 0.38 * sin(PI * min(1, v * 1.25) * 0.5)) * (1 - smooth(0.45, 1.02, v) ** 1.5), 0.004 + 0.992 * v], skin: skirtSkin(theta, d) };
    }, outward);
    wear(part, "Petal");
  };
  for (let k = 0; k < 8; k++) petal(((k + 0.5) / 8) * 2 * PI + PI / 8, 0.36, 0.215, 0.030, 0.016);
  for (let k = 0; k < 8; k++) petal(((k + 0.5) / 8) * 2 * PI, 0.40, 0.165 + 0.02 * abs(sin(((k + 0.5) / 8) * PI)), 0.038, 0.022);

  // The sash that hides where they all begin.
  const SASH = [[1.014, -0.003], [1.013, 0.003], [1.004, 0.0062], [0.988, 0.0092], [0.975, 0.0125], [0.969, 0.013], [0.967, 0.002]];
  wear(sheet(96, SASH.length - 1, (u, v, _, r) => { const theta = (u + 0.5) * 2 * PI; const [y, out] = SASH[r]; const q = ringAt(waistRing, theta) + out + 0.0015; const d = direction(theta); const p = [d[0] * q, y, 0.034 + d[2] * q]; return { pos: p, uv: [u, [0.02, 0.06, 0.3, 0.6, 0.88, 0.95, 0.98][r]], skin: mixSkins([[kit.skinNear(p), 0.6], [[[HIPS, 1]], 0.4]]) }; }, (p) => [p[0], 0, p[2] - 0.034]), "Sash");

  // The great bow behind; its long ends swing with the skirt.
  const knot = [0, 0.992, 0.034 - ringAt(waistRing, PI) - 0.024];
  wear(bow({ centre: knot, normal: [0, 0.12, -1], up: [0, 1, 0], size: 0.150, skin: [[HIPS, 1]], tails: 0, lift: 0.24, boxes: RIBBON }), "Ribbon");
  for (const s of [-1, 1]) {
    wear(sheet(5, 18, (u, v) => {
      const d = 0.012 + 0.50 * v;
      const theta = PI + s * (0.06 + 0.30 * v ** 0.8) + (u - 0.5) * lerp(0.16, 0.30, v) * (1 - 0.15 * v);
      const end = 0.035 * (u - 0.5) * s * v; // cut at a slant
      return { pos: skirtPoint(theta, d + end, 0.052 + 0.016 * sin(v * 7 + s) * v, 1.06), uv: [lerp(RIBBON.tail[0], RIBBON.tail[2], 0.02 + 0.96 * u), lerp(RIBBON.tail[1], RIBBON.tail[3], 0.02 + 0.96 * v)], skin: d < 0.05 ? mixSkins([[[[HIPS, 1]], 1 - d / 0.05 + 1e-6], [skirtSkin(theta, d), d / 0.05]]) : skirtSkin(theta, d) };
    }, outward), "Ribbon");
  }
  const gem = (centre, normal, size, joint) => { wear(dome(centre, normal, [0, 1, 0], size, size * 1.12, size * 0.28, [[joint, 1]], RIBBON.gold), "Ribbon"); wear(dome(add(centre, mul(normal, size * 0.08)), normal, [0, 1, 0], size * 0.72, size * 0.84, size * 0.52, [[joint, 1]], RIBBON.gem), "Ribbon"); };
  gem([0, 0.991, 0.034 + ringAt(waistRing, 0) + 0.0095], [0, 0, 1], 0.0185, HIPS);
  const breast = max(...parts[0].pos.filter((p) => abs(p[0]) < 0.03 && abs(p[1] - 1.158) < 0.012).map((p) => p[2]));
  gem([0, 1.158, breast + 0.001], unit([0, 0.2, 1]), 0.0135, "J_Bip_C_UpperChest");

  // ---------------------------------------------------------------- puffs and gloves
  for (const s of ["L", "R"]) {
    const x0 = s === "L" ? 1 : -1;
    const puff = sleeve(s, {
      from: 0.080, to: 0.206, rows: 18, columns: 96,
      radius: (out, bare) => bare + along([[0.080, -0.016], [0.094, 0.004], [0.104, 0.016], [0.126, 0.027], [0.156, 0.030], [0.184, 0.019], [0.198, 0.0055], [0.206, 0.0050]], out),
      ripple: (a, out) => 0.0024 * cos(a * 16) * smooth(0.085, 0.11, out) * (1 - smooth(0.19, 0.2, out)) + 0.0025 * sin(a * 5 + 1) * smooth(0.1, 0.14, out) * (1 - smooth(0.17, 0.195, out)),
    });
    wear(puff, "Puff");
    const glove = sleeve(s, {
      from: 0.200, to: 0.530, rows: 30, columns: 32,
      radius: (out, bare) => along([[0.2, bare + 0.0065], [0.206, bare + 0.0045], [0.3, bare + 0.0035], [0.48, bare + 0.0030], [0.53, bare + 0.0006]], out),
      ripple: (a, out) => 0.0007 * sin(out * 260 + a * 2) * (smooth(0.29, 0.31, out) * (1 - smooth(0.35, 0.37, out)) + smooth(0.46, 0.48, out)),
    });
    wear(glove, "Glove");
    // A little frill where the glove ends.
    const { middle, radius } = armAt(0.206);
    wear(sheet(96, 4, (u, v) => { const a = u * 2 * PI; const r = radius + 0.005 + 0.016 * v ** 0.8 + 0.0032 * v * sin(a * 14); return { pos: [x0 * (0.208 + 0.012 * v + 0.002 * sin(a * 14 + 1) * v), middle[0] + cos(a) * r, middle[1] + sin(a) * r], uv: [u * 0.25, 0.75 + 0.245 * v], skin: [[`J_Bip_${s}_UpperArm`, 1]] }; }, (p) => [0, p[1] - middle[0], p[2] - middle[1]]), "Tulle");
  }

  // ---------------------------------------------------------------- crown of crystals
  const hold = crown(unit([0, 1, -0.42]), [0.36, 0.40, 0.45], () => 0.0035);
  const SPAN = 1.18;
  const seat = (a, r, out = 0) => { const c = (a / (2 * PI)) * hold.AROUND; const [i, f] = [Math.floor(c), c - Math.floor(c)]; return add(mul(hold.at(r, i, out), 1 - f), mul(hold.at(r, i + 1, out), f)); };
  const band = Array.from({ length: 41 }, (_, i) => { const a = lerp(-SPAN, SPAN, i / 40); return { at: seat(a, 0, 0.001), out: hold.way(a, 0.36), wide: 0.0024, high: 0.0028, skin: [[HEAD, 1]], v: i / 40 }; });
  wear(tube(band, 8, { box: [RIBBON.gold[0] + 0.1, RIBBON.gold[1] + 0.1, RIBBON.gold[0] + 0.15, RIBBON.gold[1] + 0.15] }), "Ribbon");
  const crystal = (a, tall, thick, lean) => {
    const root = seat(a, 0, 0.001);
    const way = unit(add(add(mul(hold.axis, 1), mul(hold.left, sin(a) * lean)), mul(hold.front, 0.10)));
    const out = unit(cross(cross(way, hold.way(a, 0)), way));
    const side = cross(way, out);
    // Six flat faces: each has corners of its own, so that the light breaks at the edges.
    for (let k = 0; k < 6; k++) {
      const corner = (q, r, h) => add(root, add(mul(way, h), add(mul(side, cos((q * PI) / 3) * r), mul(out, sin((q * PI) / 3) * r * 0.75))));
      const box = CRYSTAL[k % 3];
      wear(sheet(1, 3, (u, v, _, row) => { const [r, h] = [[thick * 0.55, -0.002], [thick, tall * 0.42], [thick * 0.8, tall * 0.66], [0.0002, tall]][row]; return { pos: corner(k + u, r, h), uv: [lerp(box[0], box[2], 0.05 + 0.9 * u), lerp(box[1], box[3], 0.98 - 0.96 * (h + 0.002) / (tall + 0.002))], skin: [[HEAD, 1]] }; }, () => add(mul(side, cos(((k + 0.5) * PI) / 3)), mul(out, sin(((k + 0.5) * PI) / 3)))), "Crystal");
    }
  };
  for (const [a, tall, thick] of [[0, 0.068, 0.0105], [0.27, 0.042, 0.0076], [0.51, 0.053, 0.0088], [0.76, 0.032, 0.0068], [0.97, 0.021, 0.0055]]) for (const s of a ? [-1, 1] : [1]) crystal(s * a, tall, thick, 0.35);
  for (const a of [-0.38, -0.135, 0.135, 0.38, 0.62, -0.62]) wear(dome(add(seat(a, 0, 0.0035), mul(hold.axis, 0.001)), hold.way(a, 0.3), hold.axis, 0.0036, 0.0036, 0.0026, [[HEAD, 1]], RIBBON.gem), "Ribbon");

  // ---------------------------------------------------------------- legs
  const legs = calf(0.0012);
  wear({ ...legs, uv: legs.uv.map(([u, v]) => [u * 0.24, 0.6 + v * 0.35]) }, "Stockings");

  return {
    parts,
    wear: {
      ...keepAt("flower", "back", "plait"),
      Body: [{ keep: ([x, y]) => y > 1.262 && abs(x) < 0.058 }, { keep: ([x, y]) => y > 1.19 && y < 1.29 && abs(x) > 0.045 && abs(x) < 0.12, as: "Veil" }, { keep: ([x]) => abs(x) > 0.5, as: "Hands" }, { keep: ([x, y]) => abs(x) < 0.25 && y < 0.99, as: "Stockings" }],
      Tights: { as: "Stockings" },
      Shoes: { as: "Shoes" },
      RibbonAndFlower: [{ keep: (_, v) => ribbons.RibbonAndFlower[v] === "flower" }, { keep: (_, v) => ["back", "plait"].includes(ribbons.RibbonAndFlower[v]), as: "Ribbon" }],
    },
    materials: {
      Bodice: { map: "bodice", shade: "#c5cdf0", outlineColour: "#2a3f7a" }, Veil: { map: "veil", twoSided: false, shade: "#c5cdf0", outline: 0 }, Skirt: { map: "skirt", shade: "#bfc0ec", outlineColour: "#33277e" }, SkirtInside: { map: "lining", twoSided: false, outline: 0, shade: "#a7a6de" }, Tulle: { map: "tulle", shade: "#cfd6f4", outline: 0 },
      Petal: { map: "petal", shade: "#c3d3f2", outlineColour: "#3a6a9a", outline: 0.0005 }, Sash: { map: "sash", alpha: "OPAQUE", shade: "#c0bfe8" }, Ribbon: { map: "ribbon", shade: "#c4c9ec", outline: 0.0005 }, Crystal: { map: "crystal", shade: "#a9c8f0", outline: 0.0004, outlineColour: "#3a6a9a", shift: 0, toony: 0.9 },
      Puff: { map: "puff", twoSided: false, shade: "#c3d3f2", outlineColour: "#3a6a9a" }, Glove: { map: "glove", twoSided: false, shade: "#cbd3f0", outlineColour: "#4a5a92" }, Hands: { map: "hands", alpha: "OPAQUE", twoSided: false, shade: "#cbd3f0", outlineColour: "#4a5a92" },
      Stockings: { map: "tights", alpha: "OPAQUE", twoSided: false, shade: "#ccd0f0", outlineColour: "#4a5a92" }, Shoes: { map: "shoes", alpha: "OPAQUE", shade: "#bfc7ee" },
    },
    paint: {
      bodice: bodicePaint(sharp, random), veil: sharp(svg(16, 16, '<rect width="16" height="16" fill="#e8f3fc"/>')), skirt: skirtPaint(sharp, random, FLUTES), tulle: tullePaint(sharp, random), petal: petalPaint(sharp, random), sash: sashPaint(sharp), ribbon: ribbonPaint(sharp), crystal: crystalPaint(sharp),
      puff: puffPaint(sharp, random), glove: glovePaint(sharp, random), hands: handsPaint(sharp, await picture("body")), tights: tightsPaint(sharp, random), shoes: shoesPaint(sharp, random),
      lining: sharp(svg(32, 256, `<defs>${down("l", [0, "#5a49b4"], [1, "#8f7be2"])}</defs><rect width="32" height="256" fill="url(#l)"/>`)),
    },
  };
}

// ---------------------------------------------------------------- paint
/** Where the ribbons she already has keep their loop, tail, knot, gem and gold, and where their petals were. */
const RIBBON = { loop: [0, 0, 0.5, 0.5], tail: [0.5, 0, 0.75, 0.5], knot: [0.75, 0, 1, 0.25], gem: [0.75, 0.25, 1, 0.5], gold: [0.75, 0.75, 1, 1] };
const CRYSTAL = [[0, 0, 0.33, 1], [0.335, 0, 0.665, 1], [0.67, 0, 1, 1]];
/** Glitter: small lights of a few sizes, more of them where `where(x, y)` is larger. */
function glitter(w, h, count, random, where, size = 1, colours = ["#ffffff", "#ffffff", "#fff3c4", "#d6f6ff"]) {
  let out = "";
  for (let i = 0; i < count; i++) {
    const [x, y] = [random() * w, random() * h];
    if (random() > where(x / w, y / h)) continue;
    const [r, colour, o] = [random() ** 3 * 11 * size + 2.2, colours[Math.floor(random() * colours.length)], 0.55 + random() * 0.45];
    out += r > 5 * size ? spark(x.toFixed(1), y.toFixed(1), r * 1.6, colour, o.toFixed(2)) : `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(r * 0.62).toFixed(1)}" fill="${colour}" fill-opacity="${o.toFixed(2)}"/>`;
  }
  return out;
}
/** The space of the bodice in neve.vrm, 1500 x 1778 over her chest: the front is at 750, the choker at 186..262. */
function bodicePaint(sharp, random) {
  const [W, H] = [1500, 1778];
  const heart = "M0 700L300 660Q420 640 520 566Q640 520 750 636Q860 520 980 566Q1080 640 1200 660L1500 700";
  const seams = [[600, 545, 650], [470, 600, 560], [900, 545, 850], [1030, 600, 940], [330, 656, 380], [1170, 656, 1120], [170, 680, 200], [1330, 680, 1300]];
  return sharp(svg(W, H, `<defs>${blur("s", 9)}${blur("m", 22)}<clipPath id="low"><path d="${heart}V1500H0Z"/></clipPath><clipPath id="all"><path d="M0 238L176 250V0H592V186Q750 250 908 186V0H1324V250L1500 238V1778H0Z"/></clipPath>
    ${across("satin", [0, "#2f6f9a"], [0.12, "#69bfd8"], [0.22, "#a9e6f2"], [0.3, "#63b7d3"], [0.4, "#8fdcec"], [0.46, "#dff9ff"], [0.5, "#b4ecf6"], [0.54, "#dff9ff"], [0.6, "#8fdcec"], [0.7, "#63b7d3"], [0.78, "#a9e6f2"], [0.88, "#69bfd8"], [1, "#2f6f9a"])}
    ${down("deep", [0, "#ffffff", 0.35], [0.3, "#ffffff", 0], [0.62, "#3a4fb0", 0.1], [1, "#3a2f9a", 0.55])}${down("veil", [0, "#e3f4fd"], [0.4, "#eef3fb"], [1, "#f3e6ee"])}</defs>
    <g clip-path="url(#all)"><rect width="${W}" height="${H}" fill="url(#veil)"/>
      <path d="M735 300L700 560M765 300L800 560M690 320Q640 470 560 560M810 320Q860 470 940 560" stroke="#d6a9b8" stroke-opacity=".35" stroke-width="13" fill="none" filter="url(#s)" stroke-linecap="round"/>
      ${Array.from({ length: 120 }, (_, k) => snowflake(((k * 97) % 1500) + 8, 292 + ((k * 61) % 420), k % 3 ? 11 : 20, "#ffffff", k % 3 ? 2.2 : 3.2, k * 17)).join("")}${glitter(W, 760, 420, random, (_, y) => (y > 0.35 ? 0.9 : 0), 0.9)}</g>
    <g clip-path="url(#low)"><rect y="500" width="${W}" height="1000" fill="url(#satin)"/><rect y="500" width="${W}" height="900" fill="url(#deep)"/>
      <path d="M420 760Q590 868 735 772L740 870H400ZM1080 760Q910 868 765 772L760 870H1100Z" fill="#2c5f9a" fill-opacity=".5" filter="url(#m)"/><path d="M560 610Q600 700 570 780M940 610Q900 700 930 780" stroke="#ffffff" stroke-width="34" stroke-opacity=".7" fill="none" filter="url(#s)"/>
      ${seams.map(([x, y, b]) => { const d = `M${x} ${y}Q${(x + b) / 2 + (x < 750 ? 26 : -26)} 960 ${b} 1340`; return `<path d="${d}" stroke="#22568a" stroke-opacity=".8" stroke-width="7" fill="none"/><path transform="translate(8 0)" d="${d}" stroke="#ffffff" stroke-opacity=".7" stroke-width="4" fill="none"/>`; }).join("")}
      ${[[560, 930, 40], [940, 930, 40], [750, 1010, 52], [630, 1090, 30], [870, 1090, 30], [250, 940, 36], [1250, 940, 36]].map(([x, y, r]) => snowflake(x, y, r, "#ffffff", r * 0.13)).join("")}
      <g transform="translate(0 640)">${glitter(W, 700, 900, random, (_, y) => 0.25 + 0.75 * y, 1.1)}</g></g>
    ${trim(heart, 17, GOLD)}<path transform="translate(0 34)" d="${heart}" fill="none" stroke="#ffffff" stroke-width="6" stroke-dasharray="2 17" stroke-linecap="round"/>
    <path d="M592 186Q750 250 908 186L904 262Q750 318 596 262Z" fill="#8fdcec"/>${trim("M594 192Q750 256 906 192", 9, GOLD)}${trim("M597 256Q750 312 903 256", 9, GOLD)}${["M0 238L176 250L172 326L0 326Z", "M1500 238L1324 250L1328 326L1500 326Z"].map((d) => `<path d="${d}" fill="#8fdcec"/>`).join("")}${trim("M0 245L175 257", 9, GOLD)}${trim("M0 319L172 319", 9, GOLD)}${trim("M1500 245L1325 257", 9, GOLD)}${trim("M1500 319L1328 319", 9, GOLD)}`));
}
function skirtPaint(sharp, random, flutes) {
  const [W, H] = [2048, 1024];
  const w = W / flutes;
  const shades = Array.from({ length: flutes + 1 }, (_, k) => `<path d="M${(k + 0.5 - 0.3) * w} 40Q${(k + 0.5) * w} 0 ${(k + 0.5 + 0.3) * w} 40L${(k + 0.5 + 0.36) * w} ${H}H${(k + 0.5 - 0.36) * w}Z" fill="#241a6a" fill-opacity=".42"/><path d="M${(k - 0.07) * w} 20H${(k + 0.07) * w}L${(k + 0.2) * w} ${H}H${(k - 0.2) * w}Z" fill="#ffffff" fill-opacity=".38"/>`).join("");
  // Curtains of light across the night of the hem.
  const curtain = (y, tall, colour, seed) => { let d = `M0 ${y}`; for (let x = 0; x <= W; x += 32) d += `L${x} ${(y + 46 * sin((x / W) * 2 * PI * 3 + seed) + 24 * sin((x / W) * 2 * PI * 7 + seed * 2)).toFixed(1)}`; for (let x = W; x >= 0; x -= 32) d += `L${x} ${(y - tall + 46 * sin((x / W) * 2 * PI * 3 + seed) + 40 * sin((x / W) * 2 * PI * 5 + seed)).toFixed(1)}`; return `<path d="${d}Z" fill="${colour}"/>`; };
  const flakes = Array.from({ length: 28 }, (_, k) => snowflake((k + 0.5) * (W / 28), H - 96 + (k % 2 ? 14 : -10), k % 2 ? 20 : 36, "#ffffff", k % 2 ? 3 : 4.4, k * 13)).join("");
  return sharp(svg(W, H, `<defs>${down("a", ...AURORA)}${blur("s", 13)}${blur("m", 26)}${down("c1", [0, "#a9ffe6", 0], [0.6, "#8ff5e0", 0.75], [1, "#d8fff6", 0.9])}${down("c2", [0, "#ff9be6", 0], [0.7, "#d79bff", 0.6], [1, "#ffd2f6", 0.75])}${down("w", [0, "#1f3f7a", 0.6], [0.1, "#1f3f7a", 0.2], [0.22, "#1f3f7a", 0])}</defs>
    <rect width="${W}" height="${H}" fill="url(#a)"/><g filter="url(#s)">${curtain(640, 330, "url(#c1)", 0.4)}${curtain(830, 260, "url(#c2)", 2.1)}</g><g filter="url(#s)">${shades}</g><rect width="${W}" height="${H}" fill="url(#w)"/>
    ${glitter(W, H, 2600, random, (_, y) => 0.12 + 0.88 * y ** 1.5, 1.15)}${flakes}
    <rect y="${H - 34}" width="${W}" height="34" fill="${NIGHT}"/>${trim(`M0 ${H - 36}H${W}`, 11, GOLD)}${trim(`M0 ${H - 9}H${W}`, 9, GOLD)}${trim(`M0 ${H - 160}H${W}`, 5, GOLD)}`));
}
/** Two pictures in one: three quarters for the skirts of tulle, the last one for the frills of the gloves. */
function tullePaint(sharp, random) {
  const [W, H] = [2048, 1024];
  const folds = Array.from({ length: 68 }, (_, k) => `<path d="M${(k + 0.5) * (W / 68)} 0V${H}" stroke="${k % 2 ? "#8fb4e2" : "#ffffff"}" stroke-opacity="${k % 2 ? 0.5 : 0.8}" stroke-width="13"/>`).join("");
  const edge = (y, count, deep) => `M0 0V${y}${`q${W / count / 2} ${deep} ${W / count} 0`.repeat(count)}V0Z`;
  return sharp(svg(W, H, `<defs>${down("t", [0, "#6f86d6"], [0.45, "#bcd4f6"], [0.8, "#f0f9ff"], [1, "#ffffff"])}${blur("s", 5)}<clipPath id="e"><path d="${edge(990, 68, 34)}"/></clipPath></defs>
    <g clip-path="url(#e)"><rect width="${W}" height="${H}" fill="url(#t)"/><g filter="url(#s)">${folds}</g>${glitter(W, H, 1500, random, (_, y) => 0.1 + 0.9 * y ** 2, 1, ["#ffffff", "#fff0b8", "#bfefff"])}
    <path d="${`M0 978${`q${W / 68 / 2} 34 ${W / 68} 0`.repeat(68)}`}" fill="none" stroke="#e3b75c" stroke-width="9"/></g>`));
}
function petalPaint(sharp, random) {
  const [W, H] = [384, 768];
  let edge = "";
  for (let i = 0; i <= 40; i++) { const v = i / 40; const x = (0.62 + 0.38 * sin(PI * min(1, v * 1.25) * 0.5)) * (1 - smooth(0.45, 1.02, v) ** 1.5); edge += `${i ? "L" : "M"}${W / 2 - x * W * 0.465} ${4 + v * (H - 16)}`; }
  const right = edge.replace(/([ML])([\d.]+) /g, (_, c, x) => `${c}${(W - x).toFixed(1)} `);
  const veins = Array.from({ length: 9 }, (_, k) => { const y = 110 + k * 66; const l = 150 * (1 - k / 11); return `M${W / 2} ${y}q${l * 0.4} 10 ${l} ${74}M${W / 2} ${y}q${-l * 0.4} 10 ${-l} 74`; }).join("");
  return sharp(svg(W, H, `<defs>${down("p", [0, "#6fc4de"], [0.25, "#a9e6f2"], [0.6, "#e6fbff"], [1, "#ffffff"])}${across("q", [0, "#3f8fc0", 0.4], [0.3, "#3f8fc0", 0], [0.7, "#3f8fc0", 0], [1, "#3f8fc0", 0.4])}${blur("s", 5)}</defs>
    <rect width="${W}" height="${H}" fill="url(#p)"/><rect width="${W}" height="${H}" fill="url(#q)"/><path d="${veins}M${W / 2} 0V${H - 40}" stroke="#ffffff" stroke-opacity=".85" stroke-width="7" fill="none" stroke-linecap="round"/><path transform="translate(5 5)" d="${veins}M${W / 2} 0V${H - 40}" stroke="#4aa3c8" stroke-opacity=".45" stroke-width="4" fill="none" stroke-linecap="round"/>
    ${glitter(W, H, 260, random, (_, y) => 0.3 + 0.7 * y, 0.9)}${trim(edge, 13, GOLD)}${trim(right, 13, GOLD)}`));
}
const sashPaint = (sharp) => sharp(svg(1024, 128, `<defs>${down("g", [0, "#241a6a"], [0.25, "#6a5bd0"], [0.42, "#a79bf2"], [0.6, "#5747bd"], [1, "#231866"])}${blur("s", 2)}</defs><rect width="1024" height="128" fill="url(#g)"/><g filter="url(#s)">${[30, 52, 76, 98].map((y, k) => `<path d="M0 ${y}Q256 ${y + (k % 2 ? 9 : -7)} 512 ${y}T1024 ${y}" stroke="${k % 2 ? "#1c1457" : "#c9c0ff"}" stroke-opacity=".6" stroke-width="5" fill="none"/>`).join("")}</g>${trim("M0 9H1024", 9, GOLD)}${trim("M0 119H1024", 9, GOLD)}`));
const ribbonPaint = (sharp) => { const box = (x, y, w, h, content) => `<svg x="${x}" y="${y}" width="${w}" height="${h}" viewBox="0 0 100 100" preserveAspectRatio="none">${content}</svg>`; return sharp(svg(1024, 1024, `<defs>
  ${across("loop", [0, "#241a6a"], [0.22, "#5a4bc4"], [0.52, "#b0a4f6"], [0.78, "#6a5bd0"], [1, "#3a2d92"])}${down("tail", [0, "#33277e"], [0.35, "#8274e2"], [0.7, "#7fb8f0"], [1, "#a9e6f2"])}
  ${glow("gem", [[0, "#ffffff"], [0.3, "#a5f0ff"], [0.7, "#3aa0d8"], [1, "#155a96"]], 'cx=".4" cy=".32" r=".75"')}${glow("gold", [[0, "#fff4c9"], [0.4, "#e8bf66"], [0.8, "#a8742c"], [1, "#6f4a18"]], 'cx=".4" cy=".32" r=".75"')}</defs>
  ${box(0, 0, 512, 512, `<rect width="100" height="100" fill="url(#loop)"/><path d="M0 50Q30 40 62 26M0 52Q34 58 70 74M0 48Q24 30 44 12M0 54Q24 70 44 90" stroke="#1c1457" stroke-opacity=".55" stroke-width="2.4" fill="none"/><path d="M4 46Q34 38 72 40" stroke="#e2dcff" stroke-opacity=".8" stroke-width="3" fill="none"/>`)}
  <path d="M10 10H504V502H10" fill="none" stroke="${GOLD[0]}" stroke-width="18"/><path d="M10 10H504V502H10" fill="none" stroke="${GOLD[1]}" stroke-width="11"/>
  <rect x="512" width="256" height="512" fill="url(#tail)"/><path d="M590 0Q570 260 600 512M690 0Q710 260 680 512" stroke="#1c1457" stroke-opacity=".35" stroke-width="9" fill="none"/>${[[640, 420, 34], [600, 340, 18], [690, 330, 20], [640, 250, 14]].map(([x, y, r]) => snowflake(x, y, r, "#ffffff", r * 0.14)).join("")}<path d="M526 0V496H754V0" fill="none" stroke="${GOLD[0]}" stroke-width="16"/><path d="M526 0V496H754V0" fill="none" stroke="${GOLD[1]}" stroke-width="10"/>
  ${box(768, 0, 256, 256, '<rect width="100" height="100" fill="url(#loop)"/><path d="M30 0Q44 50 30 100M66 0Q54 50 66 100" stroke="#1c1457" stroke-width="4" fill="none"/>')}
  ${box(768, 256, 256, 256, '<rect width="100" height="100" fill="url(#gem)"/><path d="M50 12L74 34L68 72L50 88L32 72L26 34ZM26 34H74M32 72L50 34L68 72" fill="none" stroke="#f0fcff" stroke-opacity=".7" stroke-width="2.4"/><ellipse cx="38" cy="30" rx="11" ry="7" fill="#fff" transform="rotate(-30 38 30)"/>')}
  <rect y="512" width="768" height="512" fill="#e3b75c"/><rect x="768" y="512" width="256" height="256" fill="#e3b75c"/>
  ${box(768, 768, 256, 256, `<rect width="100" height="100" fill="url(#gold)"/>${Array.from({ length: 16 }, (_, k) => `<circle cx="${50 + 43 * cos((k * PI) / 8)}" cy="${50 + 43 * sin((k * PI) / 8)}" r="4.6" fill="#fff0bd" stroke="#7a5220" stroke-width="1.4"/>`).join("")}`)}`)); };
const crystalPaint = (sharp) => sharp(svg(192, 256, `<defs>${["#d9f6ff", "#9fe0f6", "#f4fdff"].map((c, k) => down(`c${k}`, [0, "#ffffff"], [0.4, c], [1, ["#5fb4e2", "#3f86cf", "#8fd0ee"][k]])).join("")}</defs>${[0, 1, 2].map((k) => `<rect x="${k * 64}" width="64" height="256" fill="url(#c${k})"/><path d="M${k * 64 + 8} 230L${k * 64 + 30} 60" stroke="#ffffff" stroke-opacity=".8" stroke-width="5"/>`).join("")}`));
function puffPaint(sharp, random) {
  const [W, H] = [1024, 512];
  const gathers = wrap(W, Array.from({ length: 34 }, (_, k) => { const x = (k + random() * 0.5) * (W / 34); return crease(`M${x} 30q${(random() - 0.5) * 18} 90 ${(random() - 0.5) * 24} ${120 + random() * 60}`, "#4f93c4", "#ffffff", 8, 0.42) + crease(`M${x} ${H - 80}q${(random() - 0.5) * 18} -80 ${(random() - 0.5) * 24} ${-110 - random() * 60}`, "#4f93c4", "#ffffff", 8, 0.42); }).join(""));
  return sharp(svg(W, H, `<defs>${down("p", [0, "#7cc9e0"], [0.25, "#cdf1f9"], [0.5, "#f4fdff"], [0.75, "#cdf1f9"], [1, "#7cc9e0"])}${across("u", [0, "#3f7fb4", 0.5], [0.25, "#3f7fb4", 0], [0.75, "#3f7fb4", 0], [1, "#3f7fb4", 0.5])}${blur("s", 5)}</defs><rect width="${W}" height="${H}" fill="url(#p)"/><rect width="${W}" height="${H}" fill="url(#u)"/><g filter="url(#s)">${gathers}</g>
    ${Array.from({ length: 14 }, (_, k) => snowflake((k + 0.5) * (W / 14), H / 2 + (k % 2 ? 40 : -36), k % 2 ? 17 : 26, "#ffffff", 3.4, k * 19)).join("")}${glitter(W, H, 420, random, () => 0.8, 0.9, ["#ffffff", "#ffffff", "#ffe9a8", "#8fdcec"])}
    <rect y="${H - 46}" width="${W}" height="46" fill="#6a5bd0"/>${trim(`M0 ${H - 46}H${W}`, 10, GOLD)}${trim(`M0 ${H - 7}H${W}`, 10, GOLD)}`));
}
function glovePaint(sharp, random) {
  const [W, H] = [384, 1024];
  const bend = (y, count, spread) => Array.from({ length: count }, () => { const [x, b] = [random() * W, y + (random() - 0.5) * spread]; return crease(`M${x} ${b}q50 ${(random() - 0.5) * 24} 120 ${(random() - 0.5) * 30}`, "#7f92cc", "#ffffff", 7, 0.5); }).join("");
  return sharp(svg(W, H, `<defs>${across("g", [0, "#b9c6ec"], [0.22, "#e6ecfb"], [0.45, "#ffffff"], [0.62, "#f2f6ff"], [0.8, "#dbe3f8"], [1, "#b9c6ec"])}${blur("s", 4)}</defs><rect width="${W}" height="${H}" fill="url(#g)"/><g filter="url(#s)">${wrap(W, bend(400, 9, 150) + bend(930, 8, 110))}</g>
    ${Array.from({ length: 6 }, (_, k) => snowflake((k + 0.5) * (W / 6), 78 + (k % 2) * 26, k % 2 ? 11 : 18, "#8fc8ea", 2.6, k * 21)).join("")}${glitter(W, 260, 90, random, (_, y) => 1 - y, 0.7, ["#8fdcec", "#ffe9a8", "#b9c6ec"])}${trim(`M0 26H${W}`, 9, GOLD)}`));
}
/** Her hands in white satin: the drawing of the fingers stays. */
async function handsPaint(sharp, body) {
  const { data, info } = await sharp(body).resize(1024, 1024).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  for (let i = 0; i < data.length; i += 3) {
    const l = clamp(((0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2]) / 255 - 0.55) / 0.32);
    mix(rgb("#a3b1de"), rgb("#fbfdff"), l ** 0.8).forEach((x, k) => { data[i + k] = round(x); });
  }
  return sharp(data, { raw: info });
}
function tightsPaint(sharp, random) {
  const leg = (x) => `<svg x="${x}" y="480" width="250" height="544" viewBox="0 0 250 544"><rect width="250" height="544" fill="url(#${x ? "r" : "l"})"/>${glitter(250, 544, 130, random, (_, y) => 0.25 + 0.6 * y, 0.45, ["#ffffff", "#bfe9f6", "#ffe9a8"])}</svg>`;
  return sharp(svg(1024, 1024, `<defs>${across("l", [0, "#aebbe6"], [0.3, "#dfe6fa"], [0.62, "#ffffff"], [0.8, "#dfe6fa"], [1, "#aebbe6"])}${across("r", [0, "#aebbe6"], [0.2, "#dfe6fa"], [0.38, "#ffffff"], [0.7, "#dfe6fa"], [1, "#aebbe6"])}${down("shorts", [0, "#5a49b4"], [1, "#33277e"])}</defs><rect width="1024" height="1024" fill="#4b3aa6"/><rect x="246" y="450" width="532" height="360" fill="url(#shorts)"/>${leg(0)}${leg(774)}`));
}
/** The shoe of the base model seen from above: its toe is at (484, 774), its opening at the top of the picture. */
function shoesPaint(sharp, random) {
  const half = [[133, 380], [182, 446], [210, 487], [239, 543], [288, 612], [352, 712], [400, 742], [445, 780], [484, 774]];
  const welt = `M${[...half, ...half.slice(0, -1).reverse().map(([x, y]) => [968 - x, y])].map((p) => p.join(" ")).join("L")}`;
  return sharp(svg(1000, 867, `<defs>${down("u", [0, "#6fb4e2"], [0.4, "#b4ecf6"], [0.75, "#eafcff"], [1, "#8fdcec"])}${down("sole", [0, "#5a49b4"], [1, "#33277e"])}${blur("s", 9)}<clipPath id="up"><path d="${welt}L1000 0H0Z"/></clipPath></defs>
    <rect width="1000" height="867" fill="url(#sole)"/><g clip-path="url(#up)"><rect width="1000" height="867" fill="url(#u)"/><rect width="1000" height="96" fill="#6a5bd0"/>
      <path d="M330 430Q400 600 484 660Q568 600 640 430M190 400Q260 480 300 580M778 400Q708 480 668 580" stroke="#3f86cf" stroke-width="18" stroke-opacity=".45" fill="none" filter="url(#s)"/><path d="M384 590Q484 690 584 590" stroke="#ffffff" stroke-width="26" stroke-opacity=".8" fill="none" filter="url(#s)"/>
      ${snowflake(484, 470, 58, "#ffffff", 7)}${snowflake(330, 520, 26, "#ffffff", 4)}${snowflake(638, 520, 26, "#ffffff", 4)}${glitter(1000, 867, 520, random, (_, y) => 0.3 + 0.7 * y, 1)}</g>${trim("M0 100H1000", 12, GOLD)}${trim(welt, 11, GOLD)}`));
}
