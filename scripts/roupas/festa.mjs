// Party: an aurora dress over tulle, with petals of ice at the waist, puffed sleeves, long gloves, a crown of crystals and a great bow behind.
import { add, along, clamp, cross, dome, inside, lerp, mix, mixSkins, mul, rgb, sheet, smooth, svg, unit } from "../pano.mjs";
import { AQUA, GOLDEN, JEWEL, METAL, RIBBON, cord, crystal as flake, fold, gem, ink, line, piping, ribbonPaint, setting, softBow, steps } from "../enfeites.mjs";

const { PI, sin, cos, min, max, abs, round } = Math;
// Two flat tones of each cloth and the colour of its lines.
const WATER = { lit: "#a6dfec", shade: "#7dc0d9", ink: "#33668f" };
const ICE = { lit: "#eef8fd", shade: "#c8dcee", ink: "#5f80a8" };
const DUSK = { lit: "#6c5fc6", shade: "#4d429c", ink: "#28205e" };

export default async function festa(kit) {
  const { sharp, chest, trunk, measure, spineZ, top, HIPS, waistRing, ringAt, skirtPoint, skirtSkin, sleeve, armAt, direction, calf, crown, HEAD, ribbons, keepAt, picture } = kit;
  const parts = [];
  const wear = (part, material) => parts.push(...[part].flat().map((p) => ({ ...p, material })));
  const outward = (p) => [p[0], 0, p[2]];

  // ---------------------------------------------------------------- bodice: a yoke as thin as frost, and over it satin cut in a heart
  const push = (part, amount) => ({ ...part, pos: part.pos.map((p, i) => add(p, mul(part.nor[i], amount(p)))) });
  const satin = top({ heights: [1.20, 1.185, 1.17, 1.155, 1.14, 1.125, 1.11, 1.095, 1.08, 1.065, 1.05, 1.035, 1.02, 1.0, 0.98], gap: () => 0.0062, columns: 64, smoothing: 3, swing: 0, fall: (theta, y, r) => (y < 1.13 ? r : min(r, 0.2 - 0.096 * smooth(0.8, 0.97, abs(sin(theta))))) });
  const heart = (theta) => { const t = abs(((theta + 3 * PI) % (2 * PI)) - PI); return 1.146 + 0.030 * smooth(0, 0.34, t) - 0.036 * smooth(0.45, 1.25, t); };
  // The yoke ends under the edge of the satin and under the choker.
  const yoke = ([x, y, z]) => y < 1.272 && y > heart(Math.atan2(x, z - spineZ(y))) - 0.014;
  wear({ ...push(chest, () => 0.0032), idx: chest.idx.filter((_, i, all) => { const k = i - (i % 3); return [0, 1, 2].some((j) => yoke(chest.pos[all[k + j]])); }) }, "Veil");
  const onChest = (theta, y, out) => { const p = satin.at(theta, y); const d = direction(theta); return { at: add(p, mul(d, out)), out: d, skin: satin.skinAt(p, theta) }; };
  wear(sheet(96, 14, (u, v) => { const theta = (u - 0.5) * 2 * PI; const p = onChest(theta, lerp(heart(theta), 0.984, v), 0); return { pos: p.at, uv: [u, 0.004 + 0.992 * v], skin: p.skin }; }, (p) => [p[0], 0, p[2] - spineZ(p[1])]), "Bodice");
  wear(piping(steps(84).map((u) => { const theta = (u - 0.5) * 2 * PI; return onChest(theta, heart(theta), 0.0002); }), 0.0017, { closed: true, around: 5 }), "Gilt");
  // The choker.
  const neck = measure(trunk, [0, 1.268, spineZ(1.268)], 0.006, 0.09);
  const choker = (theta, v) => { const d = direction(theta); const r = min(ringAt(neck, theta), 0.051) + 0.0014; return { at: [d[0] * r, 1.2605 + 0.019 * v - 0.004 * cos(theta) * v + 0.004 * sin(theta) ** 2, spineZ(1.268) + d[2] * r], out: d, skin: [["J_Bip_C_UpperChest", 0.5], ["J_Bip_C_Neck", 0.5]] }; };
  wear(sheet(40, 2, (u, v) => { const p = choker(u * 2 * PI, v); return { pos: p.at, uv: [0.02 + 0.2 * u, 0.25 + 0.06 * v], skin: p.skin }; }, (p) => [p[0], 0, p[2] - spineZ(1.268)]), "Sash");
  for (const v of [0, 1]) wear(piping(steps(36).map((u) => choker(u * 2 * PI, v)), 0.0011, { closed: true, around: 5 }), "Gilt");

  // ---------------------------------------------------------------- skirts, from the inside out
  const ring = (columns, rows, length, shape) => sheet(columns, rows, (u, v) => { const theta = (u + 0.5) * 2 * PI; const d = 0.004 + v * length(theta); return { pos: skirtPoint(theta, d, shape(u, v, d, theta), 1.06), skin: skirtSkin(theta, d) }; }, outward);
  const grow = (d) => smooth(0.019, 0.13, d);
  const tulle = (length, room, waves, deep, material) => { const part = ring(waves * 6, 9, () => length, (u, v, d) => room * grow(d) + deep * d * v * sin(u * 2 * PI * waves) + 0.012 * d * sin(u * 2 * PI * 7 + length * 30)); wear(part, material); };
  tulle(0.445, -0.014, 34, 0.030, "Tulle");
  tulle(0.418, -0.006, 28, 0.026, "Tulle");
  const FLUTES = 14;
  // One more in front that stays with the hips: seated, it closes the lap between her knees.
  wear(sheet(60, 8, (u, v) => { const theta = (u - 0.5) * 0.9 * PI, d = 0.03 + 0.29 * v; return { pos: skirtPoint(theta, d, 0.010 * smooth(0, 0.4, v) * sin(u * 2 * PI * 11), 0.55), uv: [u * 0.45, 0.004 + 0.74 * v], skin: [[HIPS, 1]] }; }, outward), "Tulle");
  const skirt = ring(FLUTES * 14, 14, (theta) => 0.385 - 0.012 * cos(theta), (u, v, d) => 0.008 * grow(d) + 0.050 * max(0, d - 0.02) * (0.5 + 0.5 * cos(u * 2 * PI * FLUTES)) ** 0.8);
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
  for (let k = 0; k < 8; k++) petal(((k + 0.5) / 8) * 2 * PI + PI / 8, 0.36, 0.215, 0.032, 0.012);
  for (let k = 0; k < 8; k++) petal(((k + 0.5) / 8) * 2 * PI, 0.40, 0.165 + 0.02 * abs(sin(((k + 0.5) / 8) * PI)), 0.036, 0.016);

  // The sash that hides where they all begin.
  const SASH = [[1.014, -0.003], [1.013, 0.003], [1.004, 0.0062], [0.988, 0.0092], [0.975, 0.0125], [0.969, 0.013], [0.967, 0.002]];
  wear(sheet(96, SASH.length - 1, (u, v, _, r) => { const theta = (u + 0.5) * 2 * PI; const [y, out] = SASH[r]; const q = ringAt(waistRing, theta) + out + 0.0015; const d = direction(theta); const p = [d[0] * q, y, 0.034 + d[2] * q]; return { pos: p, uv: [u, [0.02, 0.06, 0.3, 0.6, 0.88, 0.95, 0.98][r]], skin: mixSkins([[kit.skinNear(p), 0.6], [[[HIPS, 1]], 0.4]]) }; }, (p) => [p[0], 0, p[2] - 0.034]), "Sash");

  // The great bow behind; its long ends swing with the skirt.
  const knot = [0, 0.992, 0.034 - ringAt(waistRing, PI) - 0.024];
  {
    const { cloth, cords } = softBow({ centre: knot, normal: [0, 0.12, -1], up: [0, 1, 0], size: 0.150, skin: [[HIPS, 1]], boxes: RIBBON, piped: 0.0016, rise: 0.08 });
    wear(cloth, "Ribbon");
    wear(cords, "Gilt");
  }
  for (const s of [-1, 1]) {
    const end = (u, v) => {
      const notch = 0.05 * (1 - abs(u - 0.5) * 2) * smooth(0.75, 1, v); // cut to two points
      const d = 0.012 + 0.50 * v - notch;
      const theta = PI + s * (0.06 + 0.30 * v ** 0.8) + (u - 0.5) * lerp(0.16, 0.30, v) * (1 - 0.15 * v);
      return { at: skirtPoint(theta, d, 0.052 + 0.016 * sin(v * 7 + s) * v, 1.06), out: direction(theta), skin: d < 0.05 ? mixSkins([[[[HIPS, 1]], 1 - d / 0.05 + 1e-6], [skirtSkin(theta, d), d / 0.05]]) : skirtSkin(theta, d) };
    };
    const strip = sheet(6, 18, (u, v) => { const p = end(u, v); return { pos: p.at, uv: [lerp(RIBBON.tail[0], RIBBON.tail[2], 0.02 + 0.96 * u), lerp(RIBBON.tail[1], RIBBON.tail[3], 0.02 + 0.96 * v)], skin: p.skin }; }, outward);
    wear([strip, inside(strip, 0.001)], "Ribbon");
    wear(piping([...steps(14).map((v) => [0, 0.1 + 0.9 * v]), ...steps(6).slice(1).map((u) => [u, 1]), ...steps(14).slice(1).map((v) => [1, 1 - 0.9 * v])].map(([u, v]) => end(u, v)), 0.0016, { around: 4 }), "Gilt");
  }
  const jewel = (centre, normal, size, joint, beads) => { const skin = [[joint, 1]]; wear(setting(centre, normal, [0, 1, 0], size, size * 1.15, size * 0.17, skin, { beads, bead: size * 0.14 }), "Gilt"); wear(gem(centre, normal, [0, 1, 0], size * 0.95, size * 1.1, size * 0.6, skin, RIBBON.gem), "Stone"); };
  jewel([0, 0.991, 0.034 + ringAt(waistRing, 0) + 0.0135], [0, 0, 1], 0.0145, HIPS, 12);
  jewel(onChest(0, 1.144, 0.004).at, unit([0, 0.2, 1]), 0.0100, "J_Bip_C_UpperChest", 10);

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
    for (const [out, more] of [[0.2005, 0.0062]]) { const { middle, radius } = armAt(out); wear(piping(steps(32).map((u) => { const a = u * 2 * PI; const d = [0, cos(a), sin(a)]; return { at: add([x0 * out, middle[0], middle[1]], mul(d, radius + more)), out: d, skin: [[`J_Bip_${s}_UpperArm`, 1]] }; }), 0.0016, { closed: true, around: 5 }), "Gilt"); }
    // A little frill where the glove ends.
    const { middle, radius } = armAt(0.206);
    wear(sheet(96, 4, (u, v) => { const a = u * 2 * PI; const r = radius + 0.005 + 0.016 * v ** 0.8 + 0.0032 * v * sin(a * 14); return { pos: [x0 * (0.208 + 0.012 * v + 0.002 * sin(a * 14 + 1) * v), middle[0] + cos(a) * r, middle[1] + sin(a) * r], uv: [u * 0.25, 0.75 + 0.245 * v], skin: [[`J_Bip_${s}_UpperArm`, 1]] }; }, (p) => [0, p[1] - middle[0], p[2] - middle[1]]), "Tulle");
  }

  // ---------------------------------------------------------------- crown of crystals
  const hold = crown(unit([0, 1, -0.42]), [0.36, 0.40, 0.45], () => 0.0035);
  const SPAN = 1.18;
  const seat = (a, r, out = 0) => { const c = (a / (2 * PI)) * hold.AROUND; const [i, f] = [Math.floor(c), c - Math.floor(c)]; return add(mul(hold.at(r, i, out), 1 - f), mul(hold.at(r, i + 1, out), f)); };
  wear(piping(steps(40).map((t) => { const a = lerp(-SPAN, SPAN, t); return { at: seat(a, 0, 0.001), out: hold.way(a, 0.36), skin: [[HEAD, 1]], size: 1 - 0.7 * smooth(0.85, 1, abs(t * 2 - 1)) }; }), 0.0026), "Gilt");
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
  for (const a of [-0.38, -0.135, 0.135, 0.38, 0.62, -0.62]) wear(dome(add(seat(a, 0, 0.0035), mul(hold.axis, 0.001)), hold.way(a, 0.3), hold.axis, 0.0036, 0.0036, 0.0026, [[HEAD, 1]], RIBBON.gem), "Stone");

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
      Bodice: { map: "bodice", alpha: "OPAQUE", ...COLD }, Veil: { map: "veil", alpha: "OPAQUE", twoSided: false, ...COLD, outline: 0 }, Skirt: { map: "skirt", alpha: "OPAQUE", ...COLD }, SkirtInside: { map: "lining", twoSided: false, outline: 0, shade: "#a7a6de" }, Tulle: { map: "tulle", ...COLD, outline: 0.0004 },
      Petal: { map: "petal", ...COLD }, Sash: { map: "sash", alpha: "OPAQUE", ...DEEP }, Ribbon: { map: "ribbon", alpha: "OPAQUE", twoSided: false, ...DEEP }, Crystal: { map: "crystal", ...COLD, outline: 0.0005 }, Gilt: { map: "gilt", ...METAL }, Stone: { map: "ribbon", ...JEWEL, outlineColour: "#0e3f6e" },
      Puff: { map: "puff", alpha: "OPAQUE", twoSided: false, ...COLD }, Glove: { map: "glove", alpha: "OPAQUE", twoSided: false, ...COLD }, Hands: { map: "hands", alpha: "OPAQUE", twoSided: false, ...COLD },
      Stockings: { map: "tights", alpha: "OPAQUE", twoSided: false, ...COLD }, Shoes: { map: "shoes", alpha: "OPAQUE", ...COLD },
    },
    paint: {
      bodice: bodicePaint(sharp), veil: plain(sharp, "#e6f3fb"), skirt: skirtPaint(sharp, FLUTES), tulle: tullePaint(sharp), petal: petalPaint(sharp), sash: sashPaint(sharp), crystal: crystalPaint(sharp), gilt: plain(sharp, GOLDEN[1]),
      ribbon: sharp(svg(1024, 1024, ribbonPaint({ ...DUSK, lining: "#9fd6e8", liningShade: "#78b6d2" }, AQUA))),
      puff: puffPaint(sharp), glove: glovePaint(sharp), hands: handsPaint(sharp, await picture("body")), tights: tightsPaint(sharp), shoes: shoesPaint(sharp), lining: plain(sharp, DUSK.shade),
    },
  };
}

// ---------------------------------------------------------------- paint
const COLD = { shade: "#c3cbe8", outlineColour: "#36507c" };
const DEEP = { shade: "#a29bd0", outlineColour: "#1d174a" };
const CRYSTAL = [[0, 0, 0.33, 1], [0.335, 0, 0.665, 1], [0.67, 0, 1, 1]];
const plain = (sharp, colour) => sharp(svg(16, 16, `<rect width="16" height="16" fill="${colour}"/>`));
const around = (w, content) => [0, w, -w].map((x) => `<g transform="translate(${x} 0)">${content}</g>`).join("");

/** Unrolled around her, the front in the middle: panels of satin between seams, and in front one of ice with crystals. */
function bodicePaint(sharp) {
  const [W, H] = [2048, 640];
  const X = (theta) => (theta / (2 * PI) + 0.5) * W;
  const SEAMS = [0.20, 0.62, 1.12, 1.7, 2.4];
  const front = X(0.20) - X(0);
  return sharp(svg(W, H, `<rect width="${W}" height="${H}" fill="${WATER.lit}"/>
    ${[1, -1].map((m) => SEAMS.map((b, k) => { const [a, c] = [X(m * b), X(m * (SEAMS[k + 1] ?? PI))]; const w = c - a; return `<path d="M${a} 0H${a + w * 0.2}Q${a + w * 0.08} ${H * 0.5} ${a + w * 0.26} ${H}H${a}Z" fill="${WATER.shade}"/>`; }).join("")).join("")}
    <rect x="${X(0) - front}" width="${front * 2}" height="${H}" fill="${ICE.lit}"/><path d="M${X(0) - front} 0H${X(0) + front}V60Q${X(0)} 110 ${X(0) - front} 60Z" fill="${ICE.shade}"/>
    ${[1, -1].map((m) => SEAMS.map((b) => `<path d="M${X(m * b)} 0V${H}" stroke="${WATER.ink}" stroke-width="5"/>`).join("") + fold([[X(m * 0.5), 210], [X(m * 0.42), 280], [X(m * 0.27), 320]], 15, WATER.shade, WATER.ink) + fold([[X(m * 0.95), 180], [X(m * 0.8), 240], [X(m * 0.66), 250]], 13, WATER.shade, WATER.ink) + flake(X(m * 0.86), 470, 44, "#ffffff")).join("")}
    ${[[200, 26], [320, 40], [470, 52]].map(([y, r]) => flake(X(0), y, r, WATER.shade)).join("")}`));
}
/** Three waters of one colour each, with clean edges, down to the dusk of the hem; one shade and one line in each fold. */
function skirtPaint(sharp, flutes) {
  const [W, H] = [2048, 1024];
  const w = W / flutes;
  const wave = (y, tall, count, seed) => `M0 ${H}V${y}${Array.from({ length: 65 }, (_, i) => { const x = (i / 64) * W; return `L${x} ${(y + tall * sin((i / 64) * 2 * PI * count + seed) + tall * 0.4 * sin((i / 64) * 2 * PI * (count * 2 + 1) + seed)).toFixed(1)}`; }).join("")}V${H}Z`;
  const folds = Array.from({ length: flutes + 1 }, (_, k) => { const x = (k + 0.5) * w; return `<path d="M${x - w * 0.10} 0Q${x - w * 0.06} 400 ${x - w * 0.24} ${H}H${x + w * 0.20}Q${x + w * 0.06} 400 ${x + w * 0.05} 0Z" fill="#33268a" fill-opacity=".26"/>${ink([[x - w * 0.10, 0], [x - w * 0.10, 420], [x - w * 0.24, H]], 6, DUSK.ink, { belly: 0.5, blunt: 0.6 })}`; }).join("");
  return sharp(svg(W, H, `<rect width="${W}" height="${H}" fill="${WATER.lit}"/><path d="${wave(520, 34, 5, 0.4)}" fill="#86b4e6"/><path d="${wave(700, 38, 4, 2.0)}" fill="#7f86dc"/><path d="${wave(850, 30, 6, 1.0)}" fill="${DUSK.lit}"/>${folds}
    ${Array.from({ length: 28 }, (_, k) => flake((k + 0.5) * (W / 28), H - 104, k % 2 ? 18 : 36, "#ffffff", { turn: k % 2 ? 30 : 0 })).join("")}
    ${cord(`M0 ${H - 40}H${W}`, 13, GOLDEN)}${cord(`M0 ${H - 8}H${W}`, 14, GOLDEN)}`));
}
/** Three quarters of the picture are for the skirts of tulle, the last one for the frills of the gloves. */
function tullePaint(sharp) {
  const [W, H] = [2048, 1024];
  const edge = `M0 0V976${`q${W / 68 / 2} 60 ${W / 68} 0`.repeat(68)}V0Z`;
  return sharp(svg(W, H, `<clipPath id="e"><path d="${edge}"/></clipPath><g clip-path="url(#e)"><rect width="${W}" height="${H}" fill="${ICE.lit}"/>
    ${Array.from({ length: 35 }, (_, k) => { const x = k * (W / 34); return `<path d="M${x} 300Q${x - 8} 700 ${x - 16} ${H}H${x + 12}Q${x + 6} 700 ${x} 300Z" fill="${ICE.shade}"/>${ink([[x, 260], [x - 6, 700], [x - 16, H]], 4, ICE.ink, { belly: 0.6 })}`; }).join("")}</g>
    <path d="M0 976${`q${W / 68 / 2} 60 ${W / 68} 0`.repeat(68)}" fill="none" stroke="${ICE.ink}" stroke-width="7"/><path d="M0 948H${W}" stroke="${GOLDEN[1]}" stroke-width="9"/>`));
}
function petalPaint(sharp) {
  const [W, H] = [384, 768];
  let edge = "";
  for (let i = 0; i <= 40; i++) { const v = i / 40; const x = (0.62 + 0.38 * sin(PI * min(1, v * 1.25) * 0.5)) * (1 - smooth(0.45, 1.02, v) ** 1.5); edge += `${i ? "L" : "M"}${W / 2 - x * W * 0.465} ${4 + v * (H - 16)}`; }
  const right = edge.replace(/([ML])([\d.]+) /g, (_, c, x) => `${c}${(W - x).toFixed(1)} `);
  return sharp(svg(W, H, `<rect width="${W}" height="${H}" fill="${ICE.lit}"/><path d="M0 0H${W / 2}V${H}H0Z" fill="#d3e9f4"/><path d="M0 0H${W}V90Q${W / 2} 190 0 90Z" fill="${WATER.lit}"/>
    ${ink([[W / 2, 40], [W / 2, 400], [W / 2, 740]], 8, WATER.ink, { belly: 0.2, blunt: 0.6 })}${[200, 340, 480].map((y) => [1, -1].map((m) => ink([[W / 2, y], [W / 2 + m * 56, y + 22], [W / 2 + m * 112, y + 74]], 5, WATER.ink, { belly: 0.3 })).join("")).join("")}
    ${cord(edge, 15, GOLDEN)}${cord(right, 15, GOLDEN)}`));
}
const sashPaint = (sharp) => sharp(svg(1024, 128, `<rect width="1024" height="128" fill="${DUSK.lit}"/><path d="M0 78Q256 92 512 78T1024 78V128H0Z" fill="${DUSK.shade}"/>${[[44, 6], [74, -7]].map(([y, d]) => `<path d="M0 ${y}Q256 ${y + d} 512 ${y}T1024 ${y}" stroke="${DUSK.ink}" stroke-width="3" fill="none"/>`).join("")}${cord("M0 7H1024", 11, GOLDEN)}${cord("M0 120H1024", 11, GOLDEN)}`));
const crystalPaint = (sharp) => sharp(svg(192, 256, ["#c9eefa", "#86c9e8", "#eefbff"].map((c, k) => `<rect x="${k * 64}" width="64" height="256" fill="${c}"/>`).join("")));
function puffPaint(sharp) {
  const [W, H] = [1024, 512];
  const n = 16;
  const gathers = Array.from({ length: n }, (_, k) => { const x = ((k + 0.5) / n) * W; const long = 130 + 60 * ((k * 0.618) % 1); return (k % 2 ? ink([[x, 20], [x + 5, 90], [x - 3, 60 + long]], 5, ICE.ink, { belly: 0.3, blunt: 0.5 }) : fold([[x, 20], [x + 6, 100], [x - 4, 80 + long]], 19, ICE.shade, ICE.ink, { blunt: 0.6 })) + ink([[x, H - 50], [x - 5, H - 110], [x + 3, H - 40 - long * 0.8]], 5, ICE.ink, { belly: 0.3, blunt: 0.5 }); }).join("");
  return sharp(svg(W, H, `<rect width="${W}" height="${H}" fill="${ICE.lit}"/>${around(W, gathers)}<rect y="${H - 46}" width="${W}" height="46" fill="${DUSK.lit}"/><rect y="${H - 20}" width="${W}" height="20" fill="${DUSK.shade}"/>${cord(`M0 ${H - 46}H${W}`, 12, GOLDEN)}`));
}
function glovePaint(sharp) {
  const [W, H] = [384, 1024];
  const bends = [[60, 370, 150, 26], [40, 410, 120, -18], [210, 392, 120, 22], [230, 432, 90, -14], [80, 930, 120, 16], [220, 950, 100, -14]].map(([x, y, dx, dy]) => fold([[x, y], [x + dx * 0.5, y + dy * 0.2 + 8], [x + dx, y + dy]], 12, ICE.shade, ICE.ink)).join("");
  return sharp(svg(W, H, `<rect width="${W}" height="${H}" fill="#f7fbff"/>${around(W, bends)}${Array.from({ length: 6 }, (_, k) => flake((k + 0.5) * (W / 6), 96, k % 2 ? 10 : 18, WATER.shade, { turn: k % 2 ? 30 : 0 })).join("")}`));
}
/** Her hands in white satin: the drawing of the fingers stays, in two tones. */
async function handsPaint(sharp, body) {
  const { data, info } = await sharp(body).resize(1024, 1024).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  for (let i = 0; i < data.length; i += 3) {
    const l = clamp(((0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2]) / 255 - 0.55) / 0.32);
    mix(rgb(ICE.shade), rgb("#f7fbff"), smooth(0.45, 0.6, l)).forEach((x, k) => { data[i + k] = round(x); });
  }
  return sharp(data, { raw: info });
}
function tightsPaint(sharp) {
  const leg = (m) => { const X = (u) => (m > 0 ? u : 1024 - u); return `<rect x="${m > 0 ? 0 : 774}" y="480" width="250" height="544" fill="#f2f8fd"/><path d="M${X(0)} 480H${X(52)}Q${X(30)} 760 ${X(52)} 1024H${X(0)}Z M${X(250)} 480H${X(222)}Q${X(236)} 760 ${X(218)} 1024H${X(250)}Z" fill="${ICE.shade}"/>${[30, 80, 130, 180, 230].map((x, k) => flake(X(x), 630 + (k % 2) * 16, k % 2 ? 6 : 10, WATER.shade, { heart: false })).join("")}`; };
  return sharp(svg(1024, 1024, `<rect width="1024" height="1024" fill="${DUSK.shade}"/>${leg(1)}${leg(-1)}`));
}
/** The shoe of the base model seen from above: its toe is at (484, 774), its opening at the top of the picture. */
function shoesPaint(sharp) {
  const half = [[133, 380], [182, 446], [210, 487], [239, 543], [288, 612], [352, 712], [400, 742], [445, 780], [484, 774]];
  const welt = line([...half, ...half.slice(0, -1).reverse().map(([x, y]) => [968 - x, y])]);
  return sharp(svg(1000, 867, `<clipPath id="up"><path d="${welt}L1000 0H0Z"/></clipPath>
    <rect width="1000" height="867" fill="${DUSK.shade}"/><g clip-path="url(#up)"><rect width="1000" height="867" fill="${WATER.lit}"/><rect width="1000" height="96" fill="${DUSK.lit}"/>
      <path d="M130 380Q220 420 250 560L290 612V96H130ZM838 380Q748 420 718 560L678 612V96H838Z" fill="${WATER.shade}"/><path d="M336 692Q484 536 632 692L484 860Z" fill="${ICE.lit}"/>${cord("M334 694Q484 536 634 694", 13, GOLDEN)}
      ${fold([[300, 560], [352, 530], [392, 470]], 20, WATER.shade, WATER.ink)}${fold([[668, 560], [616, 530], [576, 470]], 20, WATER.shade, WATER.ink)}${flake(484, 480, 46, "#ffffff")}</g>${cord("M0 100H1000", 14, GOLDEN)}${cord(welt, 14, GOLDEN)}`));
}
