// Pyjamas: a wide buttoned shirt and trousers with moons and snowflakes, a night cap that falls to one side and rabbit slippers.
import { across, add, along, ball, blur, bow, clamp, crease, cross, curve, dice, dome, down, fluff, fluffBoxes, glow, inside, lerp, mixSkins, moon, mul, roll, sheet, skinFrom, smooth, snowflake, star, sub, svg, trim, tube, unit, wrap } from "../pano.mjs";

const { PI, sin, cos, hypot, min, max, abs } = Math;
const [CLOTH, SHADE, DEEP, PIPING] = ["#c3d2fb", "#7f8fd6", "#5a62b4", "#fbfaff"];
const PIPE = ["#221a55", "#40358a", "#8a80d8"];

export default function pijama(kit) {
  const { sharp, trunk, direction, ringAt, measure, WAIST_Y, top, sleeve, trouser, pieces, spineZ, ribbons, neckline } = kit;
  const random = dice(11);
  const parts = [];
  const wear = (part, material) => parts.push(...[part].flat().map((p) => ({ ...p, material })));

  // ---------------------------------------------------------------- shirt
  const HEM = 0.832;
  const hips = measure(trunk, [0, 0.86, spineZ(0.86)], 0.02);
  let bust;
  const shirt = top({
    swing: 0.35,
    heights: [1.286, 1.276, 1.266, 1.256, 1.246, 1.236, 1.224, 1.208, 1.188, 1.16, 1.13, 1.10, 1.07, 1.04, 1.01, 0.98, 0.95, 0.92, 0.89, 0.86, 0.842, HEM],
    gap: (y) => lerp(0.013, 0.007, smooth(1.2, 1.28, y)),
    fall: (theta, y, r) => {
      if (y === 1.13) (bust ??= []).push(r);
      if (y >= 1.13) return y > 1.24 && cos(theta) > 0.4 ? min(r, lerp(0.075, 0.05, smooth(1.24, 1.275, y))) : min(r, 0.2 - 0.098 * smooth(0.8, 0.97, abs(sin(theta))));
      const hang = ringAt(bust, theta) - (spineZ(y) - spineZ(1.13)) * cos(theta);
      return max(r, lerp(hang, ringAt(hips, theta) + 0.012, smooth(1.12, 0.85, y))) + (0.0035 * sin(theta * 7 + 1) + 0.0022 * sin(theta * 13)) * smooth(1.08, 0.86, y);
    },
  });
  wear(shirt.part, "Shirt");
  wear(inside(shirt.part, 0.0015), "ShirtBack");

  // The collar: it stands on the neck, folds over and ends in two points.
  const OPEN = 0.30;
  const collar = (() => {
    const middle = [];
    return sheet(56, 6, (u, v) => {
      const theta = lerp(OPEN, 2 * PI - OPEN, u);
      const front = max(0, 1 - min(u, 1 - u) / 0.2); // 1 at the two points
      const deep = 0.030 + 0.026 * front ** 1.5;
      const low = 0.018 * front ** 1.2; // the neckline falls towards the front
      const y0 = 1.283 - low;
      const t = v * 2;
      const y = t < 0.5 ? y0 + 0.010 * (t / 0.5) : lerp(y0 + 0.010, y0 + 0.010 - deep, (t - 0.5) / 1.5);
      const lift = t < 0.5 ? 0.001 : 0.0045 + 0.0035 * smooth(0.5, 0.9, t) * (1 - smooth(1.5, 2, t)) + 0.002;
      const lean = t > 0.5 ? theta + (theta < PI ? 1 : -1) * 0.14 * front * ((t - 0.5) / 1.5) : theta;
      const p = shirt.at(lean, min(1.286, y));
      const d = direction(lean);
      const pos = [p[0] + d[0] * lift, y + lift * 0.6, p[2] + d[2] * lift];
      middle.push([0, y, spineZ(y)]);
      return { pos, skin: shirt.skinAt(pos, theta) };
    }, (p, i) => sub(p, middle[i]));
  })();
  wear(collar, "Collar");
  // The open neckline shows her own skin.
  parts.push(neckline(([x, y, z]) => y > 1.185 && abs(x) < 0.062 && z > -0.045));

  // Round buttons down the front.
  const buttons = [1.185, 1.115, 1.045, 0.975, 0.905];
  for (const y of buttons) {
    const p = shirt.at(0, y);
    const q = shirt.at(0, y + 0.012);
    const normal = unit(cross([1, 0, 0], unit(sub(q, p))));
    const n = normal[2] < 0 ? mul(normal, -1) : normal;
    wear(dome(add(p, mul(n, 0.001)), n, [0, 1, 0], 0.0082, 0.0082, 0.0042, shirt.skinAt(p, 0), SMALL.button), "Trims");
  }

  const SLEEVE = [0.084, 0.528];
  const cuffAt = 0.478;
  for (const s of ["L", "R"]) {
    const arm = sleeve(s, {
      from: SLEEVE[0], to: SLEEVE[1], rows: 34,
      radius: (out, bare) => along([[0.084, bare + 0.001], [0.14, max(bare + 0.007, 0.0445)], [0.22, 0.050], [0.36, 0.055], [0.455, 0.058], [cuffAt, 0.043], [0.488, 0.0405], [0.528, 0.042]], out),
      ripple: (a, out) => 0.0032 * sin(a * 5 + out * 22) * smooth(0.16, 0.3, out) * (1 - smooth(0.44, cuffAt, out)) + 0.0028 * cos(a * 9) * smooth(0.4, 0.45, out) * (1 - smooth(0.46, 0.485, out)),
      sag: (out) => 0.017 * smooth(0.18, 0.4, out) * (1 - smooth(0.45, cuffAt, out)),
    });
    wear(arm, "Sleeve");
    wear(inside(arm, 0.002), "ShirtInside");
  }

  // ---------------------------------------------------------------- trousers
  for (const s of ["L", "R"]) {
    const leg = trouser(s, {
      from: 0.93, to: 0.068, rows: 34, gap: 0.006,
      radius: (y, bare) => max(bare + 0.007, along([[0.06, 0.0605], [0.104, 0.060], [0.115, 0.0575], [0.3, 0.0585], [0.5, 0.0625], [0.7, 0.074]], y)),
      ripple: (theta, y) => (0.0022 * sin(theta * 6 + y * 14) + 0.0016 * sin(theta * 11)) * smooth(0.74, 0.6, y) * smooth(0.1, 0.14, y),
    });
    wear(leg, "Trousers");
    wear(inside(leg, 0.002), "ShirtInside");
  }

  // ---------------------------------------------------------------- slippers: rabbits
  for (const x0 of [1, -1]) {
    const s = x0 > 0 ? "L" : "R";
    const ankle = [0, 0.118, -0.026];
    // A loaf over the sole she stands on, up to the ankle. `a` = 0 is the toe.
    const at = (a, t) => {
      const out = (1 - min(1, t) ** 2.7) ** (1 / 2.3);
      const edge = [sin(a) * 0.0475 * (1 + 0.07 * cos(a)), 0, 0.028 + cos(a) * (cos(a) > 0 ? 0.106 : 0.103)];
      const [x, y, z] = [lerp(sin(a) * 0.046, edge[0], out), ankle[1] * t, lerp(ankle[2] + cos(a) * 0.046, edge[2], out)];
      const tuck = 1 - 0.07 * (1 - smooth(0, 0.12, t));
      return [x0 * 0.0675 + x * tuck, y, 0.028 + (z - 0.028) * tuck];
    };
    const skinAt = (p) => skinFrom(pieces.Shoes, p, 8);
    const middle = [x0 * 0.0675, 0.05, 0.02];
    wear(sheet(40, 16, (u, v) => { const pos = at(u * 2 * PI + PI, v); return { pos, skin: skinAt(pos) }; }, (p) => sub(p, middle)), "Slippers");
    wear(sheet(24, 2, (u, v) => { const p = at(u * 2 * PI, 0); return { pos: [lerp(middle[0], p[0], v), 0, lerp(0.028, p[2], v)], uv: [u, 0.001], skin: skinAt(p) }; }, () => [0, -1, 0]), "Slippers");
    const normalAt = (a, t) => { const [p, q, r] = [at(a, t), at(a + 0.05, t), at(a, t + 0.03)]; const n = unit(cross(sub(q, p), sub(r, p))); return n[1] < 0 ? mul(n, -1) : n; };
    const spot = (a, t, rx, ry, high, box) => { const p = at(a, t); wear(dome(p, normalAt(a, t), [0, 1, 0], rx, ry, high, skinAt(p), box), "Trims"); };
    spot(0, 0.47, 0.0072, 0.0055, 0.005, SMALL.nose);
    for (const e of [-1, 1]) {
      spot(e * 0.42, 0.56, 0.0052, 0.0068, 0.003, SMALL.eye);
      spot(e * 0.62, 0.44, 0.0085, 0.005, 0.0012, SMALL.cheek);
      const root = at(e * 0.62, 0.82);
      const flop = e * x0 > 0 ? 1 : 0; // one ear falls to the side
      const line = Array.from({ length: 10 }, (_, i) => { const t = i / 9; return { at: add(root, [e * (0.012 * t + flop * 0.034 * t * t), 0.062 * sin(t * (1.5 + flop * 0.9)) - 0.004, -0.018 * t + 0.02 * flop * t * t]), out: [0, 0.1, 1], wide: 0.0132 * sin(PI * (0.14 + 0.84 * t) ** 0.8) + 0.001, high: 0.0052, skin: skinAt(root), v: t }; });
      wear(tube(line, 12, { box: SMALL.ear }), "Trims");
    }
    const cuff = Array.from({ length: 33 }, (_, i) => { const a = (i / 32) * 2 * PI; const out = [sin(a), 0, cos(a)]; const p = add([x0 * 0.0675, 0.112, -0.026], mul(out, 0.0585)); return { at: p, out, skin: [[`J_Bip_${s}_Foot`, 0.8], [`J_Bip_${s}_LowerLeg`, 0.2]] }; });
    wear(roll(cuff, SMALL.fluff, { thick: 0.011, high: 0.013, repeat: 4 }), "Fluff");
  }

  // ---------------------------------------------------------------- night cap
  const cap = nightCap(kit);
  wear(cap.cloth, "Cap");
  wear(inside(cap.cloth, 0.003), "ShirtInside");
  wear(cap.fluff, "Fluff");

  const knot = shirt.at(0, 1.212);
  wear(bow({ centre: add(knot, [0, 0, 0.006]), normal: unit([0, 0.35, 1]), up: [0, 1, 0], size: 0.034, skin: shirt.skinAt(knot, 0), tails: 1.5, boxes: { loop: [0, 0, 0.5, 0.5], tail: [0.5, 0, 0.75, 0.5], knot: [0.75, 0, 1, 0.25] } }), "RibbonAndFlower");

  const Y = (y) => shirt.v(y);
  return {
    under: (theta, y) => { const p = shirt.at(theta, y); return hypot(p[0], p[2] - spineZ(y)); },
    parts, bones: cap.bones, springs: cap.springs,
    wear: {
      Body: { keep: ([x, y]) => abs(x) > 0.515 || (y > 1.235 && abs(x) < 0.075) },
      HairPins: false,
      RibbonAndFlower: { keep: (_, v) => ribbons[v] === "plait" },
    },
    materials: {
      Shirt: { map: "shirt", shade: "#c3c4ee" }, ShirtBack: { map: "shirt", tint: "#a7b0dc", twoSided: false, outline: 0, shade: "#b9bbe6" }, ShirtInside: { map: "lining", twoSided: false, outline: 0, shade: "#b9bbe6" }, Collar: { map: "collar", shade: "#c9c6ea" },
      Sleeve: { map: "sleeve", twoSided: false, shade: "#c3c4ee" }, Trousers: { map: "trousers", twoSided: false, shade: "#c3c4ee" },
      Slippers: { map: "slippers", shade: "#cfc8ea" }, Trims: { map: "trims", shade: "#cdc9ea", outline: 0.0004, outlineColour: "#5a5a9a" }, Fluff: { map: "trims", shade: "#d3d2f0", outline: 0, shift: 0.1, toony: 0.4 }, Cap: { map: "cap", shade: "#c3c4ee" },
    },
    paint: {
      shirt: shirtPaint(sharp, random, Y, buttons), sleeve: sleevePaint(sharp, random, SLEEVE, cuffAt), trousers: trousersPaint(sharp, random), collar: collarPaint(sharp), cap: capPaint(sharp, random),
      slippers: slipperPaint(sharp), trims: trimsPaint(sharp, random),
      lining: sharp(svg(32, 32, `<rect width="32" height="32" fill="#8492d4"/>`)),
    },
  };
}

/** A band around her head, a crown that follows the hair and a long point that falls to her left with a ball of fluff. */
function nightCap({ crown, HEAD }) {
  const lifts = [-0.05, 0.08, 0.22, 0.38, 0.56, 0.76, 0.98];
  const { AROUND, centre, axis, front, left, way, rings, at } = crown(unit([0.05, 1, -0.30]), lifts, (up) => 0.0075 + 0.006 * smooth(0.1, 0.9, up));
  const last = rings.at(-1);
  const lid = last.reduce((s, x) => s + x, 0) / AROUND;
  const peak = add(centre, mul(axis, sin(lifts.at(-1)) * lid));
  const wide = cos(lifts.at(-1)) * lid;
  const line = [peak, add(peak, add(mul(axis, 0.026), mul(left, 0.020))), add(peak, [0.074, 0.018, -0.022]), add(peak, [0.124, -0.030, -0.026]), add(peak, [0.150, -0.096, -0.024]), add(peak, [0.156, -0.160, -0.018])];
  const POINT = 20;
  const joints = [0.30, 0.52, 0.74, 0.92].map((t, i) => ({ name: `Ribbon_Cap_${i}`, parent: i ? `Ribbon_Cap_${i - 1}` : HEAD, at: curve(line, t) }));
  const skinOf = (t) => {
    const at = [0.30, 0.52, 0.74, 0.92];
    if (t < at[0]) { const k = smooth(0.1, at[0], t) * 0.5; return mixSkins([[[[HEAD, 1]], 1 - k + 1e-6], [[["Ribbon_Cap_0", 1]], k + 1e-6]]); }
    const i = clamp(at.findLastIndex((x) => t >= x), 0, 2);
    const k = smooth(0.45, 1, (t - at[i]) / (at[min(i + 1, 3)] - at[i]));
    return i < 2 ? mixSkins([[[[`Ribbon_Cap_${i}`, 1]], 1 - 0.5 * k], [[[`Ribbon_Cap_${i + 1}`, 1]], 0.5 * k + 1e-6]]) : [["Ribbon_Cap_2", 1]];
  };
  // The rings of the point turn with its line, from the plane of the crown.
  let normal = axis;
  let [ex, ey] = [front, left];
  const frames = Array.from({ length: POINT + 1 }, (_, i) => {
    const t = i / POINT;
    const next = unit(sub(curve(line, min(1, t + 0.02)), curve(line, max(0, t - 0.02))));
    const turned = unit(add(mul(axis, 1 - smooth(0, 0.25, t)), mul(next, smooth(0, 0.25, t))));
    [ex, ey] = [ex, ey].map((e) => unit(sub(e, mul(turned, e[0] * turned[0] + e[1] * turned[1] + e[2] * turned[2]))));
    normal = turned;
    return { at: curve(line, t), ex, ey, r: lerp(wide, 0.012, t ** 0.72) };
  });
  const rows = lifts.length + POINT;
  const middle = [];
  const cloth = sheet(AROUND, rows - 1, (u, _, c, r) => {
    const a = u * 2 * PI + PI;
    const i = (c + AROUND / 2) % AROUND;
    if (r < lifts.length) {
      middle.push(centre);
      return { pos: at(r, i), uv: [u, 0.004 + 0.38 * (r / (lifts.length - 1))], skin: [[HEAD, 1]] };
    }
    const t = (r - lifts.length + 1) / POINT;
    const f = frames[r - lifts.length + 1];
    const k = f.r * (1 + 0.07 * sin(a * 4 + t * 9) * sin(PI * t)) * lerp((last[i] * cos(lifts.at(-1))) / wide, 1, smooth(0, 0.3, t));
    middle.push(f.at);
    return { pos: add(f.at, add(mul(f.ex, cos(a) * k), mul(f.ey, sin(a) * k))), uv: [u, 0.384 + 0.61 * t], skin: skinOf(t) };
  }, (p, i) => sub(p, middle[i]));
  const edge = Array.from({ length: AROUND + 1 }, (_, c) => { const a = (c / AROUND) * 2 * PI; const out = way(a, 0); return { at: add(centre, mul(out, (rings[0][c % AROUND] + rings[1][c % AROUND]) / 2 + 0.002)), out, skin: [[HEAD, 1]] }; });
  const band = roll(edge, SMALL.fluff, { thick: 0.009, high: 0.0175, up: axis, repeat: 7 });
  const tip = add(curve(line, 1), [0.001, -0.018, 0.002]);
  return {
    cloth, fluff: [...band, ...ball(tip, 0.026, [["Ribbon_Cap_2", 1]], SMALL.fluff, 0.3)], bones: joints,
    springs: [{ name: "Cap", colliderGroups: [0], joints: joints.map((j, i) => (i === 3 ? { node: j.name } : { node: j.name, hitRadius: 0.022, stiffness: 1.1, gravityPower: 0.35, gravityDir: [0, -1, 0], dragForce: 0.42 })) }],
  };
}

// ---------------------------------------------------------------- paint
const SMALL = { button: [0, 0, 0.25, 0.25], nose: [0.25, 0, 0.5, 0.25], eye: [0, 0.25, 0.25, 0.5], cheek: [0.25, 0.25, 0.5, 0.5], ear: [0.5, 0, 1, 0.5], fluff: fluffBoxes([0, 0.5, 1, 1]) };
/** Moons, stars and flakes in a staggered order that closes around the cloth. */
function print(w, h, across, step, random, size = 1) {
  let out = "";
  const dx = w / across;
  for (let r = 0, y = step * 0.35; y < h + step; r++, y += step) for (let c = 0; c < across; c++) {
    const x = (c + (r % 2 ? 0.5 : 0) + 0.25) * dx + (random() - 0.5) * dx * 0.16;
    const yy = y + (random() - 0.5) * step * 0.16;
    const turn = (random() - 0.5) * 50;
    const kind = (c + r * 2) % 3;
    out += kind === 0 ? moon(x, yy, 20 * size, "#ffe9a8", turn - 20) : kind === 1 ? snowflake(x, yy, 21 * size, "#ffffff", 3.8 * size, turn) : star(x, yy, 13 * size, "#ffe9a8", turn);
    out += `<circle cx="${x + dx * 0.5}" cy="${yy + step * 0.12}" r="${3.4 * size}" fill="#eef1ff"/>`;
  }
  return out;
}
const folds = (w, count, random, make) => wrap(w, Array.from({ length: count }, () => crease(make(random), DEEP, "#eef2ff", 12 + random() * 16, 0.13 + random() * 0.13)).join(""));

function shirtPaint(sharp, random, Y, buttons) {
  const [W, H] = [1536, 1024];
  const y = (at) => Y(at) * H;
  const hang = folds(W, 17, random, (r) => { const x = r() * W; const from = y(1.08) + r() * 120; const l = 200 + r() * 260; return `M${x} ${from}q${(r() - 0.5) * 40} ${l / 2} ${(r() - 0.5) * 50} ${l}`; });
  const arms = [0.25, 0.75].map((u) => folds(W, 9, random, (r) => { const side = u < 0.5 ? 1 : -1; const x = u * W + side * (30 + r() * 50); return `M${x} ${y(1.15) + (r() - 0.3) * 70}q${side * 50} ${10 + r() * 40} ${side * (90 + r() * 70)} ${(r() - 0.2) * 110}`; })).join("");
  const C = W / 2;
  const pocket = `M${C + 100} ${y(1.128)}h104v84q0 22 -22 22h-60q-22 0 -22 -22Z`;
  return sharp(svg(W, H, `<defs>${down("body", [0, "#d0dcfe"], [0.35, CLOTH], [1, "#b0bff3"])}${blur("soft", 8)}${blur("wide", 26)}</defs>
    <rect width="${W}" height="${H}" fill="url(#body)"/>
    ${wrap(W, print(W, H, 10, 118, random, 1.12))}
    <g filter="url(#wide)"><ellipse cx="${W * 0.25}" cy="${y(1.13)}" rx="90" ry="80" fill="${DEEP}" fill-opacity=".45"/><ellipse cx="${W * 0.75}" cy="${y(1.13)}" rx="90" ry="80" fill="${DEEP}" fill-opacity=".45"/>
      <path d="M${C - 190} ${y(1.105)}Q${C - 95} ${y(1.06)} ${C} ${y(1.09)}Q${C + 95} ${y(1.06)} ${C + 190} ${y(1.105)}L${C + 180} ${y(1.02)}Q${C} ${y(1.05)} ${C - 180} ${y(1.02)}Z" fill="${DEEP}" fill-opacity=".34"/>
      <rect y="0" width="${W}" height="${y(1.25)}" fill="${DEEP}" fill-opacity=".28"/></g>
    <g filter="url(#soft)">${hang}${arms}</g>
    <path d="${pocket}" fill="${CLOTH}" stroke="${DEEP}" stroke-opacity=".5" stroke-width="7"/><path d="${pocket}" fill="none" stroke="${PIPING}" stroke-width="4"/><path d="M${C + 100} ${y(1.128) + 18}h104" stroke="${PIPING}" stroke-width="7"/>${star(C + 152, y(1.128) + 62, 16, PIPING, 8)}
    <rect x="${C - 30}" width="60" height="${H}" fill="${SHADE}" fill-opacity=".16"/><path d="M${C + 34} 0V${H}" stroke="${DEEP}" stroke-opacity=".5" stroke-width="7" filter="url(#soft)"/>${trim(`M${C + 30} 0V${H}`, 8, PIPE)}
    ${buttons.map((b) => `<ellipse cx="${C + 3}" cy="${y(b) + 6}" rx="20" ry="18" fill="${DEEP}" fill-opacity=".45" filter="url(#soft)"/>`).join("")}
    <rect y="${H - 34}" width="${W}" height="34" fill="${SHADE}" fill-opacity=".22"/>${trim(`M0 ${H - 34}H${W}`, 9, PIPE)}
    <path d="M${C - 78} 0L${C + 2} ${y(1.212)}L${C + 78} 0Z" fill="#000"/>`)).png().toBuffer().then((b) => sharp(b).composite([{ input: svg(W, H, `<path d="M${C - 74} -4L${C} ${y(1.214)}L${C + 74} -4Z"/>`), blend: "dest-out" }]));
}
function sleevePaint(sharp, random, [from, to], cuff) {
  const [W, H] = [768, 1024];
  const x = (out) => ((out - from) / (to - from)) * H;
  const long = folds(W, 12, random, (r) => { const [a, b] = [r() * W, x(0.2) + r() * (x(0.42) - x(0.2))]; return `M${a} ${b}q${60 + r() * 60} ${(r() - 0.5) * 60} ${140 + r() * 120} ${(r() - 0.5) * 90}`; });
  const elbow = folds(W, 7, random, (r) => { const [a, b] = [r() * W, x(0.326) + (r() - 0.5) * 110]; return `M${a} ${b}q70 ${(r() - 0.5) * 50} ${170} ${(r() - 0.5) * 60}`; });
  const gather = wrap(W, Array.from({ length: 26 }, (_, k) => crease(`M${(k + random() * 0.5) * (W / 26)} ${x(cuff) - 4}q${(random() - 0.5) * 16} ${-34} ${(random() - 0.5) * 26} ${-60 - random() * 60}`, DEEP, "#f2f4ff", 6 + random() * 4, 0.36)).join(""));
  return sharp(svg(W, H, `<defs>${down("body", [0, "#b2c1f3"], [0.12, CLOTH], [0.8, "#c6d4fc"], [1, "#b0bff3"])}${blur("soft", 8)}${across("under", [0, DEEP, 0.5], [0.22, DEEP, 0], [0.78, DEEP, 0], [1, DEEP, 0.5])}</defs>
    <rect width="${W}" height="${H}" fill="url(#body)"/>${wrap(W, print(W, H, 6, 108, random, 1.12))}
    <rect width="${W}" height="${H}" fill="url(#under)"/><g filter="url(#soft)">${long}${elbow}${gather}</g>
    <path d="M0 ${x(0.118)}H${W}" stroke="${DEEP}" stroke-opacity=".35" stroke-width="5" filter="url(#soft)"/>
    <rect y="${x(cuff + 0.006)}" width="${W}" height="${H}" fill="${PIPING}"/><rect y="${x(cuff + 0.006)}" width="${W}" height="24" fill="${DEEP}" fill-opacity=".3" filter="url(#soft)"/>${Array.from({ length: 12 }, (_, k) => star((k + 0.5) * (W / 12), (x(cuff) + H) / 2 + 8, 11, k % 2 ? SHADE : "#a7b6f2", 10)).join("")}
    ${trim(`M0 ${x(cuff + 0.006)}H${W}`, 9, PIPE)}${trim(`M0 ${H - 8}H${W}`, 9, PIPE)}`));
}
function trousersPaint(sharp, random) {
  const [W, H] = [768, 1536];
  const y = (at) => ((0.93 - at) / (0.93 - 0.068)) * H;
  const long = folds(W, 11, random, (r) => { const [a, b, l] = [r() * W, y(0.8) + r() * 700, 180 + r() * 260]; return `M${a} ${b}q${(r() - 0.5) * 50} ${l / 2} ${(r() - 0.5) * 60} ${l}`; });
  const knee = folds(W, 8, random, (r) => { const [a, b] = [r() * W, y(0.5) + (r() - 0.5) * 150]; return `M${a} ${b}q60 ${(r() - 0.5) * 50} 150 ${(r() - 0.5) * 60}`; });
  const ankle = folds(W, 8, random, (r) => { const [a, b] = [r() * W, y(0.15) + (r() - 0.5) * 60]; return `M${a} ${b}q60 ${16 + r() * 26} 150 ${(r() - 0.5) * 30}`; });
  return sharp(svg(W, H, `<defs>${down("body", [0, "#9fafea"], [0.18, "#aebdf1"], [0.4, CLOTH], [1, "#c6d4fc"])}${across("in", [0, DEEP, 0.55], [0.16, DEEP, 0.1], [0.4, DEEP, 0], [0.75, DEEP, 0], [0.9, DEEP, 0.1], [1, DEEP, 0.55])}${blur("soft", 8)}${down("top", [0, DEEP, 0.4], [0.55, DEEP, 0.34], [1, DEEP, 0])}</defs>
    <rect width="${W}" height="${H}" fill="url(#body)"/>${wrap(W, print(W, H, 6, 116, random, 1.12))}<rect width="${W}" height="${H}" fill="url(#in)"/><rect width="${W}" height="${y(0.66)}" fill="url(#top)"/>
    <g filter="url(#soft)">${long}${knee}${ankle}</g>
    <rect y="${y(0.112)}" width="${W}" height="${H}" fill="${PIPING}"/><rect y="${y(0.112)}" width="${W}" height="20" fill="${DEEP}" fill-opacity=".3" filter="url(#soft)"/>
    ${trim(`M0 ${y(0.112)}H${W}`, 9, PIPE)}`));
}
const collarPaint = (sharp) => sharp(svg(1024, 128, `<defs>${down("c", [0, "#d9dcf4"], [0.3, "#ffffff"], [1, "#e9ebfa"])}${blur("soft", 4)}</defs><rect width="1024" height="128" fill="url(#c)"/><path d="M0 114H1024M7 0V128M1017 0V128" stroke="#221a55" stroke-width="12"/><path d="M0 114H1024M7 0V128M1017 0V128" stroke="#40358a" stroke-width="7"/>`));
function capPaint(sharp, random) {
  const [W, H] = [1024, 1024];
  const gather = wrap(W, Array.from({ length: 20 }, (_, k) => crease(`M${(k + random() * 0.6) * (W / 20)} 20q${(random() - 0.5) * 26} 80 ${(random() - 0.5) * 30} ${130 + random() * 150}`, DEEP, "#eef2ff", 8 + random() * 6, 0.24)).join(""));
  const soft = folds(W, 20, random, (r) => { const [a, b] = [r() * W, 380 + r() * 500]; return `M${a} ${b}q120 ${20 + r() * 40} 260 ${(r() - 0.5) * 60}`; });
  return sharp(svg(W, H, `<defs>${down("body", [0, "#9fafea"], [0.12, CLOTH], [0.5, "#c2cffa"], [1, "#a9b9ef"])}${blur("soft", 6)}</defs><rect width="${W}" height="${H}" fill="url(#body)"/>
    ${wrap(W, print(W, 400, 9, 112, random, 1.2))}<g transform="translate(0 400)">${wrap(W, print(W, 620, 5, 150, random, 1.7))}</g><g filter="url(#soft)">${gather}${soft}</g>`));
}
const slipperPaint = (sharp) => sharp(svg(512, 512, `<defs>${down("s", [0, "#8f9fe4"], [0.12, "#a9b7ee"], [0.125, "#cdd2f2"], [0.2, "#f3f3ff"], [0.6, "#ffffff"], [1, "#e6e8fa"])}${blur("soft", 7)}</defs>
  <rect width="512" height="512" fill="url(#s)"/><g filter="url(#soft)"><path d="M160 200Q256 330 352 200" stroke="#cfd3f0" stroke-width="10" fill="none"/><rect width="70" height="512" fill="#b9c0ea" fill-opacity=".35"/><rect x="442" width="70" height="512" fill="#b9c0ea" fill-opacity=".35"/></g>
  ${trim("M0 63H512", 10, PIPE)}${Array.from({ length: 40 }, (_, k) => `<path d="M${(k * 137) % 512} ${120 + ((k * 89) % 360)}q6 10 2 22" stroke="#c9cdee" stroke-width="4" stroke-opacity=".8" fill="none" stroke-linecap="round"/>`).join("")}`));
function trimsPaint(sharp, random) {
  return sharp(svg(1024, 1024, `<defs>${glow("b", [[0, "#ffffff"], [0.55, "#eef1ff"], [0.85, "#b6c0ec"], [1, "#8390d2"]], 'cx=".42" cy=".36" r=".7"')}${glow("n", [[0, "#ffd3e2"], [0.6, "#f79cbc"], [1, "#d9668f"]], 'cx=".42" cy=".36" r=".7"')}${across("e", [0, "#ffffff"], [0.2, "#ffffff"], [0.25, "#ffc4d8"], [0.5, "#f7a5c2"], [0.55, "#ffffff"], [1, "#eef0fb"])}</defs>
    <rect width="256" height="256" fill="url(#b)"/><circle cx="104" cy="128" r="13" fill="#6d79c2"/><circle cx="152" cy="128" r="13" fill="#6d79c2"/>
    <rect x="256" width="256" height="256" fill="url(#n)"/>
    <rect y="256" width="256" height="256" fill="#2f2a63"/><ellipse cx="104" cy="344" rx="34" ry="30" fill="#ffffff"/><rect x="256" y="256" width="256" height="256" fill="#fbb3cb"/>
    <rect x="512" width="512" height="512" fill="#ffffff"/><path d="M540 40H740V470Q640 500 540 470Z" fill="#fbb6cd"/><path d="M640 60V440" stroke="#f194b4" stroke-width="22" stroke-opacity=".6"/>
    ${fluff(random, 0, 512, 1024, 512)}`));
}
