// Pyjamas: a wide buttoned shirt and trousers with moons and snowflakes, a night cap that falls to one side and rabbit slippers.
import { add, along, clamp, cross, curve, dice, dome, inside, lerp, mixSkins, moon, mul, sheet, skinFrom, smooth, star, sub, svg, swing, tube, unit } from "../pano.mjs";
import { RIBBON, cord, crystal as flake, fold, furBall, furPaint, furRoll, ink, softBow, swingingBow } from "../enfeites.mjs";

const { PI, sin, cos, hypot, min, max, abs } = Math;
// Two flat tones of each cloth and the colour of its lines.
const DREAM = { lit: "#ccd8f8", shade: "#a5b4e4", ink: "#4f5a9c" };
const SNOW = { lit: "#f6f4fc", shade: "#d3cde6", ink: "#756e96" };
const PIPE = ["#1f1a4e", "#4a429c", "#7a72c8"];

export default function pijama(kit) {
  const { sharp, trunk, direction, ringAt, measure, top, sleeve, trouser, pieces, spineZ, keepAt, neckline, HIPS } = kit;
  const random = dice(11);
  const parts = [];
  const wear = (part, material) => parts.push(...[part].flat().map((p) => ({ ...p, material })));
  const bones = [];
  const springs = [];
  const rig = { bone: (name, parent, at) => (bones.push({ name, parent, at }), name), springs };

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
      // It falls from her bust and comes back in at her waist, loose but not a box.
      const hang = lerp(ringAt(bust, theta) - (spineZ(y) - spineZ(1.13)) * cos(theta), r + 0.016, 0.72 * smooth(1.11, 1.02, y));
      return max(r, lerp(hang, ringAt(hips, theta) + 0.012, smooth(1.045, 0.85, y))) + (0.0035 * sin(theta * 7 + 1) + 0.0022 * sin(theta * 13)) * smooth(1.08, 0.86, y);
    },
  });
  // Its hem swings on four bones, two in front and two behind, and her legs push it.
  const HEMS = [-2.35, -0.75, 0.75, 2.35];
  const flaps = HEMS.map((theta, k) => {
    const tip = shirt.at(theta, HEM);
    return swing(rig, `Trim_Hem${k}`, HIPS, [shirt.at(theta, 0.93), tip], "hem", { walls: [[tip, direction(theta), 0.04, `J_Bip_${theta > 0 ? "L" : "R"}_UpperLeg`]] });
  });
  const hemmed = (part) => ({ ...part, skin: part.skin.map((skin, i) => {
    const [x, y, z] = part.pos[i];
    const much = 0.85 * smooth(0.93, 0.845, y);
    if (!much) return skin;
    const theta = Math.atan2(x, z - spineZ(y));
    // The last and the first are neighbours behind her.
    const k = HEMS.findLastIndex((a) => theta >= a), [a, b] = [(k + HEMS.length) % HEMS.length, (k + 1) % HEMS.length];
    const f = ((theta - HEMS[a] + 2 * PI) % (2 * PI)) / ((HEMS[b] - HEMS[a] + 2 * PI) % (2 * PI));
    return mixSkins([[flaps[a](skin, much), 1 - f + 1e-6], [flaps[b](skin, much), f + 1e-6]]);
  }) });
  wear(hemmed(shirt.part), "Shirt");
  wear(hemmed(inside(shirt.part, 0.0015)), "ShirtBack");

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
    wear(hemmed(dome(add(p, mul(n, 0.001)), n, [0, 1, 0], 0.0082, 0.0082, 0.0042, shirt.skinAt(p, 0), SMALL.button)), "Trims");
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
      // The ears flop as she steps.
      const flops = swing(rig, `Trim_Ear${s}${e > 0 ? 1 : 0}`, `J_Bip_${s}_Foot`, [line[0].at, line[7].at], "soft");
      wear(tube(line.map((p) => ({ ...p, skin: flops(p.skin, smooth(0.05, 0.7, p.v)) })), 12, { box: SMALL.ear }), "Trims");
    }
    const cuff = Array.from({ length: 33 }, (_, i) => { const a = (i / 32) * 2 * PI; const out = [sin(a), 0, cos(a)]; const p = add([x0 * 0.0675, 0.112, -0.026], mul(out, 0.0585)); return { at: p, out, skin: [[`J_Bip_${s}_Foot`, 0.8], [`J_Bip_${s}_LowerLeg`, 0.2]] }; });
    wear(furRoll(cuff, { thick: 0.012, high: 0.014, tufts: 14 }), "Fluff");
  }

  // ---------------------------------------------------------------- night cap
  const cap = nightCap(kit);
  wear(cap.cloth, "Cap");
  wear(inside(cap.cloth, 0.003), "ShirtInside");
  wear(cap.fluff, "Fluff");
  bones.push(...cap.bones);
  springs.push(...cap.springs);

  const knot = shirt.at(0, 1.212);
  {
    const [front, skin] = [unit([0, 0.35, 1]), shirt.skinAt(knot, 0)];
    const { cloth, cords } = softBow({ centre: add(knot, [0, 0, 0.008]), normal: front, up: [0, 1, 0], size: 0.038, skin, tails: 1.5, boxes: RIBBON, piped: 0.0008, rest: ([x, y, z]) => [x, y, z + 0.35 * max(0, knot[1] - y)], ...swingingBow(rig, "Trim_Night", "J_Bip_C_UpperChest", skin, front) });
    wear(cloth, "RibbonAndFlower");
    wear(cords, "Gold");
  }

  const Y = (y) => shirt.v(y);
  return {
    under: (theta, y) => { const p = shirt.at(theta, y); return hypot(p[0], p[2] - spineZ(y)); },
    parts, bones, springs,
    wear: {
      Body: { keep: ([x, y]) => abs(x) > 0.515 || (y > 1.235 && abs(x) < 0.075) },
      // The night cap replaces her daytime accessories, including the bow on the plait.
      ...keepAt(),
    },
    materials: {
      Shirt: { map: "shirt", ...COLD }, ShirtBack: { map: "shirt", tint: "#a7b0dc", twoSided: false, outline: 0, shade: "#b9bbe6" }, ShirtInside: { map: "lining", twoSided: false, outline: 0, shade: "#b9bbe6" }, Collar: { map: "collar", alpha: "OPAQUE", ...COLD },
      Sleeve: { map: "sleeve", alpha: "OPAQUE", twoSided: false, ...COLD }, Trousers: { map: "trousers", alpha: "OPAQUE", twoSided: false, ...COLD }, Slippers: { map: "slippers", alpha: "OPAQUE" }, Trims: { map: "trims", alpha: "OPAQUE", outline: 0.0005 }, Fluff: { map: "fur", alpha: "OPAQUE" }, Cap: { map: "cap", alpha: "OPAQUE", ...COLD },
    },
    paint: {
      shirt: shirtPaint(sharp, random, Y), sleeve: sleevePaint(sharp, random, SLEEVE, cuffAt), trousers: trousersPaint(sharp, random), collar: sharp(svg(1024, 128, `<rect width="1024" height="128" fill="${SNOW.lit}"/><rect width="1024" height="34" fill="${SNOW.shade}"/>${cord("M8 0V116H1016V0", 13, PIPE)}`)), cap: capPaint(sharp, random),
      slippers: slipperPaint(sharp), trims: trimsPaint(sharp), fur: sharp(svg(256, 128, furPaint(SNOW))), lining: sharp(svg(16, 16, `<rect width="16" height="16" fill="${DREAM.shade}"/>`)),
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
  const band = furRoll(edge, { thick: 0.011, high: 0.019, up: axis, tufts: 26 });
  const tip = add(curve(line, 1), [0.001, -0.018, 0.002]);
  return {
    cloth, fluff: [band, furBall(tip, 0.031, [["Ribbon_Cap_2", 1]])], bones: joints,
    springs: [{ name: "Cap", colliderGroups: [0], joints: joints.map((j, i) => (i === 3 ? { node: j.name } : { node: j.name, hitRadius: 0.022, stiffness: 1.1, gravityPower: 0.35, gravityDir: [0, -1, 0], dragForce: 0.42 })) }],
  };
}

// ---------------------------------------------------------------- paint
const COLD = { shade: "#c0c4e6", outlineColour: "#3a427c" };
const SMALL = { button: [0, 0, 0.25, 0.25], nose: [0.25, 0, 0.5, 0.25], eye: [0, 0.25, 0.25, 0.5], cheek: [0.25, 0.25, 0.5, 0.5], ear: [0.5, 0, 1, 0.5] };
const around = (w, content) => [0, w, -w].map((x) => `<g transform="translate(${x} 0)">${content}</g>`).join("");
/** Moons, stars and flakes in a staggered order that closes around the cloth, with room between them. */
function print(w, h, across, step, random, size = 1) {
  let out = "";
  const dx = w / across;
  for (let r = 0, y = step * 0.4; y < h + step; r++, y += step) for (let c = 0; c < across; c++) {
    const x = (c + (r % 2 ? 0.5 : 0) + 0.25) * dx + (random() - 0.5) * dx * 0.12;
    const turn = (random() - 0.5) * 40;
    out += [moon(x, y, 21 * size, "#f8e3a0", turn - 20), flake(x, y, 25 * size, "#ffffff", { turn, heart: false }), star(x, y, 13 * size, "#f8e3a0", turn)][(c + r * 2) % 3];
  }
  return out;
}
const folds = (list) => list.map(([x, y, dx, dy, w]) => fold([[x, y], [x + dx * 0.45, y + dy * 0.4 + (abs(dx) > abs(dy) ? 12 : 0)], [x + dx, y + dy]], w, DREAM.shade, DREAM.ink)).join("");

function shirtPaint(sharp, random, Y) {
  const [W, H] = [1536, 1024];
  const y = (at) => Y(at) * H;
  const C = W / 2;
  const sides = [1, -1].map((m) => folds([[C + m * 330, y(1.15), -m * 120, 26, 15], [C + m * 320, y(1.12), -m * 100, 44, 13], [C + m * 190, y(1.09), m * 24, 170, 13], [C + m * 96, y(0.93), m * 14, -120, 12], [C + m * 300, y(1.0), -m * 20, 190, 15], [C + m * 520, y(1.08), m * 16, 220, 15], [C + m * 640, y(0.95), -m * 14, -150, 13]])).join("");
  const pocket = `M${C + 100} ${y(1.128)}h108v84q0 22 -22 22h-64q-22 0 -22 -22Z`;
  return sharp(svg(W, H, `<rect width="${W}" height="${H}" fill="${DREAM.lit}"/>${around(W, print(W, H, 7, 158, random, 1.1))}
    ${ink([[C + 40, y(1.072)], [C + 120, y(1.066)], [C + 220, y(1.084)]], 26, DREAM.shade, { belly: 0.5 })}${ink([[C - 40, y(1.072)], [C - 120, y(1.066)], [C - 220, y(1.084)]], 26, DREAM.shade, { belly: 0.5 })}${around(W, sides)}
    <path d="${pocket}" fill="${DREAM.lit}" stroke="${DREAM.ink}" stroke-width="4"/><path d="M${C + 100} ${y(1.128)}h108v22h-108Z" fill="${SNOW.lit}" stroke="${DREAM.ink}" stroke-width="3"/>${star(C + 154, y(1.128) + 66, 15, SNOW.lit, 8)}
    <rect x="${C + 30}" width="16" height="${H}" fill="${DREAM.shade}"/>${cord(`M${C + 30} 0V${H}`, 11, PIPE)}${cord(`M0 ${H - 30}H${W}`, 11, PIPE)}`)).png().toBuffer().then((b) => sharp(b).composite([{ input: svg(W, H, `<path d="M${C - 74} -4L${C} ${y(1.214)}L${C + 74} -4Z"/>`), blend: "dest-out" }]));
}
function sleevePaint(sharp, random, [from, to], cuff) {
  const [W, H] = [768, 1024];
  const x = (out) => ((out - from) / (to - from)) * H;
  const n = 14;
  const gathers = Array.from({ length: n }, (_, k) => { const at = ((k + 0.5) / n) * W; const long = 50 + 50 * ((k * 0.618) % 1); return ink([[at, x(cuff) - 2], [at + 5, x(cuff) - long * 0.5], [at - 3, x(cuff) - long]], 5.5, DREAM.ink, { belly: 0.3, blunt: 0.6 }); }).join("");
  return sharp(svg(W, H, `<rect width="${W}" height="${H}" fill="${DREAM.lit}"/>${around(W, print(W, H, 4, 150, random, 1.1))}${around(W, folds([[80, x(0.31), 190, 34, 17], [60, x(0.335), 160, -24, 15], [470, x(0.32), -150, 34, 15], [500, x(0.35), -130, -18, 13], [250, x(0.12), 30, 150, 15], [560, x(0.13), -24, 130, 13]]) + gathers)}
    <rect y="${x(cuff + 0.006)}" width="${W}" height="${H}" fill="${SNOW.lit}"/><rect y="${x(cuff + 0.006)}" width="${W}" height="22" fill="${SNOW.shade}"/>${Array.from({ length: 10 }, (_, k) => star((k + 0.5) * (W / 10), (x(cuff) + H) / 2 + 8, 10, DREAM.shade, 10)).join("")}
    ${cord(`M0 ${x(cuff + 0.006)}H${W}`, 11, PIPE)}${cord(`M0 ${H - 8}H${W}`, 11, PIPE)}`));
}
function trousersPaint(sharp, random) {
  const [W, H] = [768, 1536];
  const y = (at) => ((0.93 - at) / (0.93 - 0.068)) * H;
  return sharp(svg(W, H, `<rect width="${W}" height="${H}" fill="${DREAM.lit}"/>${around(W, print(W, H, 4, 162, random, 1.1))}<path d="M0 0H70Q40 700 80 ${H}H0ZM${W} 0H${W - 60}Q${W - 34} 700 ${W - 70} ${H}H${W}Z" fill="${DREAM.shade}"/>
    ${around(W, folds([[200, y(0.52), 170, 30, 17], [180, y(0.49), 150, -26, 15], [620, y(0.51), -150, 30, 15], [230, y(0.16), 180, 22, 15], [560, y(0.17), -170, 24, 15], [200, y(0.135), 150, 14, 12], [330, y(0.74), 16, 230, 15], [560, y(0.72), -14, 200, 13]]))}
    <rect y="${y(0.112)}" width="${W}" height="${H}" fill="${SNOW.lit}"/><rect y="${y(0.112)}" width="${W}" height="18" fill="${SNOW.shade}"/>${cord(`M0 ${y(0.112)}H${W}`, 11, PIPE)}`));
}
function capPaint(sharp, random) {
  const [W, H] = [1024, 1024];
  const n = 14;
  const gathers = Array.from({ length: n }, (_, k) => { const x = ((k + 0.5) / n) * W; const long = 150 + 90 * ((k * 0.618) % 1); return k % 2 ? ink([[x, 20], [x + 8, 100], [x - 4, long]], 6, DREAM.ink, { belly: 0.3, blunt: 0.6 }) : fold([[x, 20], [x + 8, 100], [x - 6, long]], 20, DREAM.shade, DREAM.ink, { blunt: 0.6 }); }).join("");
  return sharp(svg(W, H, `<rect width="${W}" height="${H}" fill="${DREAM.lit}"/>${around(W, print(W, 400, 6, 150, random, 1.2))}<g transform="translate(0 400)">${around(W, print(W, 620, 4, 190, random, 1.7))}</g>
    ${around(W, gathers + folds([[120, 420, 260, 40, 20], [560, 500, 240, -30, 18], [240, 640, 260, 36, 18], [700, 760, 220, 30, 16]]))}`));
}
const slipperPaint = (sharp) => sharp(svg(512, 512, `<rect width="512" height="512" fill="${SNOW.lit}"/><rect width="512" height="58" fill="${DREAM.shade}"/><path d="M0 58H60Q40 280 70 512H0ZM512 58H452Q472 280 442 512H512Z" fill="${SNOW.shade}"/>
  ${ink([[196, 210], [256, 262], [316, 210]], 7, SNOW.ink, { belly: 0.5, blunt: 0.3 })}${[[120, 170], [390, 150], [150, 360], [360, 340], [256, 420]].map(([x, y]) => ink([[x, y], [x + 7, y + 10], [x + 4, y + 26]], 4.5, SNOW.ink)).join("")}${cord("M0 60H512", 13, PIPE)}`));
const trimsPaint = (sharp) => sharp(svg(1024, 1024, `<rect width="1024" height="1024" fill="${SNOW.lit}"/><path d="M128 14A114 114 0 1 0 242 128A132 132 0 0 1 128 14Z" transform="rotate(200 128 128)" fill="${SNOW.shade}"/><circle cx="104" cy="128" r="13" fill="${DREAM.ink}"/><circle cx="152" cy="128" r="13" fill="${DREAM.ink}"/>
  <rect x="256" width="256" height="256" fill="#f3a0bd"/><ellipse cx="356" cy="90" rx="30" ry="18" fill="#ffe3ec"/><rect y="256" width="256" height="256" fill="#2f2a63"/><ellipse cx="104" cy="344" rx="34" ry="30" fill="#ffffff"/><rect x="256" y="256" width="256" height="256" fill="#fbb3cb"/>
  <path d="M556 60Q640 10 724 60V452Q640 500 556 452Z" fill="#f9b9ce"/><path d="M640 50Q600 260 640 460H724V60Q690 40 640 50Z" fill="#ee9ab6"/>`));
