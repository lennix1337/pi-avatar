// Winter: a wool coat with fur at the hem and cuffs, a thick knitted scarf whose ends swing, and a woollen hat with a ball of fur.
import { across, add, along, ball, blend, blur, clamp, crease, cross, dice, dome, down, fluff, fluffBoxes, glow, inside, lerp, mixSkins, mul, roll, sheet, SILVER, smooth, snowflake, sub, svg, trim, tube, unit, wrap } from "../pano.mjs";

const { PI, sin, cos, hypot, min, max, abs, round } = Math;
const [WOOL, NIGHT, DEEP, LIGHT] = ["#4f74c4", "#2c4490", "#1b2a63", "#8fb1ee"];
const [KNIT, KNIT_DARK, KNIT_LIGHT] = ["#c3aef0", "#8b72c9", "#e9defd"];
const CHEST = "J_Bip_C_UpperChest";

export default function inverno(kit) {
  const { sharp, WAIST_Y, top, sleeve, skirtPoint, spineZ, ribbons, keepAt, pieces, crown, HEAD, direction } = kit;
  const random = dice(23);
  const parts = [];
  const wear = (part, material) => parts.push(...[part].flat().map((p) => ({ ...p, material })));

  // ---------------------------------------------------------------- coat
  const HEM = 0.49;
  const FLUTES = 9;
  const coat = top({
    heights: [1.284, 1.276, 1.266, 1.256, 1.246, 1.236, 1.224, 1.208, 1.188, 1.16, 1.13, 1.10, 1.07, 1.04, 1.015, 0.99, 0.965, 0.94, 0.91, 0.88, 0.84, 0.80, 0.75, 0.70, 0.65, 0.60, 0.55, 0.51, HEM],
    gap: (y) => lerp(0.016, 0.010, smooth(1.2, 1.28, y)) - 0.004 * smooth(1.07, 1.0, y),
    fall: (theta, y, r) => {
      if (y >= 1.13) return y > 1.24 && cos(theta) > 0.4 ? min(r, lerp(0.078, 0.054, smooth(1.24, 1.275, y))) : min(r, 0.2 - 0.096 * smooth(0.8, 0.97, abs(sin(theta))));
      if (y > 0.985) return r;
      const d = WAIST_Y - y;
      const p = skirtPoint(theta, d, 0.012, 0.74);
      return max(r, hypot(p[0], p[2] - spineZ(y))) + 0.05 * max(0, d - 0.04) * cos(theta * FLUTES + PI) ;
    },
  });
  wear(coat.part, "Coat");
  wear(inside(coat.part, 0.002), "CoatInside");
  const around = (y, out, count = 72) => Array.from({ length: count + 1 }, (_, i) => { const theta = (i / count) * 2 * PI + PI; const p = coat.at(theta, y); const d = direction(theta); return { at: add(p, mul(d, out)), out: d, skin: coat.skinAt(p, theta) }; });
  wear(roll(around(HEM + 0.006, 0.002, 96), FUR, { thick: 0.0165, high: 0.021, repeat: 14 }), "Fur");
  // The belt that gives the coat its waist, with a silver buckle.
  const belt = [[1.012, -0.003], [1.010, 0.004], [0.992, 0.0062], [0.974, 0.004], [0.972, -0.003]];
  wear(sheet(72, belt.length - 1, (u, v, _, r) => { const theta = (u + 0.5) * 2 * PI; const [y, out] = belt[r]; const p = add(coat.at(theta, y), mul(direction(theta), out)); return { pos: p, uv: [u, [0.02, 0.1, 0.5, 0.9, 0.98][r]], skin: coat.skinAt(p, theta) }; }, (p) => [p[0], 0, p[2] - spineZ(p[1])]), "Belt");
  const front = (theta, y, out) => { const [p, q, r] = [coat.at(theta, y), coat.at(theta + 0.05, y), coat.at(theta, y + 0.012)]; const n = unit(cross(sub(q, p), sub(r, p))); return { normal: n[2] < 0 ? mul(n, -1) : n, skin: coat.skinAt(p, theta), at: add(p, mul(n[2] < 0 ? mul(n, -1) : n, out)) }; };
  const stud = (theta, y, out, size, high, box) => { const f = front(theta, y, out); wear(dome(f.at, f.normal, [0, 1, 0], size, size, high, f.skin, box), "Trims"); };
  stud(0, 0.992, 0.006, 0.019, 0.005, TRIMS.buckle);
  stud(0, 0.992, 0.0095, 0.0105, 0.006, TRIMS.gem);
  const BUTTONS = [1.135, 1.065, 0.925, 0.855];
  for (const y of BUTTONS) for (const side of [-1, 1]) stud(side * 0.36, y, 0.001, 0.0098, 0.005, TRIMS.button);

  const SLEEVE = [0.084, 0.522];
  for (const s of ["L", "R"]) {
    const arm = sleeve(s, {
      from: SLEEVE[0], to: SLEEVE[1], rows: 30,
      radius: (out, bare) => along([[0.084, bare + 0.004], [0.14, max(bare + 0.010, 0.049)], [0.24, 0.052], [0.36, 0.051], [0.46, 0.050], [0.522, 0.052]], out),
      ripple: (a, out) => 0.0016 * sin(a * 4 + out * 26) * smooth(0.18, 0.28, out),
      sag: (out) => 0.006 * smooth(0.18, 0.4, out),
    });
    wear(arm, "Sleeve");
    wear(inside(arm, 0.002), "CoatInside");
    const x0 = s === "L" ? 1 : -1;
    const { middle } = kit.armAt(0.51);
    const cuff = Array.from({ length: 33 }, (_, i) => { const a = (i / 32) * 2 * PI; const out = [0, cos(a), sin(a)]; return { at: add([x0 * 0.512, middle[0] - 0.003, middle[1]], mul(out, 0.0505)), out, skin: [[`J_Bip_${s}_LowerArm`, 1]] }; });
    wear(roll(cuff, FUR, { thick: 0.012, high: 0.019, up: [1, 0, 0], repeat: 5 }), "Fur");
  }
  // Fur over the top of the boots.
  for (const s of ["L", "R"]) {
    const x0 = s === "L" ? 1 : -1;
    const wall = pieces.BootShaft.pos.filter((p) => p[0] * x0 > 0 && p[1] > 0.33);
    const middle = [0, 2].map((k) => (min(...wall.map((p) => p[k])) + max(...wall.map((p) => p[k]))) / 2);
    const wide = max(...wall.map((p) => hypot(p[0] - middle[0], p[2] - middle[1])));
    const line = Array.from({ length: 33 }, (_, i) => { const a = (i / 32) * 2 * PI; const out = [sin(a), 0, cos(a)]; return { at: [middle[0] + out[0] * wide * 0.97, 0.345, middle[1] + out[2] * wide * 0.97], out, skin: [[`J_Bip_${s}_LowerLeg`, 1]] }; });
    wear(roll(line, FUR, { thick: 0.012, high: 0.018, repeat: 5 }), "Fur");
  }

  // ---------------------------------------------------------------- scarf
  const bones = [];
  const springs = [];
  const neck = (theta, y) => { const p = coat.at(theta, y); return hypot(p[0], p[2] - spineZ(y)); };
  const loop = (low, high, room, wide, tall, tilt, box) => {
    const line = Array.from({ length: 49 }, (_, i) => {
      const theta = (i / 48) * 2 * PI + PI;
      const y = lerp(low, high, 0.5 - 0.5 * cos(theta)) + tilt * sin(theta);
      const d = direction(theta);
      const r = clamp(neck(theta, min(y, 1.28)), 0.05, 0.076) + room;
      const skin = mixSkins([[coat.skinAt(coat.at(theta, min(y, 1.27)), theta), 0.55], [[[CHEST, 0.6], ["J_Bip_C_Neck", 0.4]], 0.45]]);
      return { at: [d[0] * r, y, spineZ(y) + d[2] * r], out: d, wide: wide * (1 + 0.05 * sin(theta * 5 + tilt * 90)), high: tall * (1 + 0.07 * sin(theta * 4 + 1)), skin, v: i / 48 };
    });
    // Around the roll the yarn runs the other way: `tube` wants its section first.
    wear(tube(line.map((p) => ({ ...p, wide: p.high, high: p.wide })), 18, { box }), "Scarf");
  };
  loop(1.236, 1.268, 0.012, 0.020, 0.0235, 0.006, [0, 0, 1, 1]);
  loop(1.262, 1.290, 0.006, 0.017, 0.0195, -0.007, [0.1, 0, 1.1, 1]);
  const hangs = [{ theta: 0.36, from: 1.216, to: 0.885, lean: 0.10, out: 0.012 }, { theta: 0.60, from: 1.222, to: 0.985, lean: 0.16, out: 0.019 }];
  for (const [k, { theta, from, to, lean, out }] of hangs.entries()) {
    const at = (t) => { const y = lerp(from, to, t); const a = theta + lean * t; const p = coat.at(a, y); return add(p, mul(direction(a), out + 0.006 * sin(PI * t))); };
    const joints = [0.06, 0.36, 0.66, 0.98].map((t, i) => ({ name: `Sash_Scarf${k}_${i}`, parent: i ? `Sash_Scarf${k}_${i - 1}` : CHEST, at: at(t), t }));
    bones.push(...joints);
    springs.push({ name: "Scarf", colliderGroups: [0], joints: joints.map((j, i) => (i === 3 ? { node: j.name } : { node: j.name, hitRadius: 0.030, stiffness: 1.0, gravityPower: 0.42, gravityDir: [0, -1, 0], dragForce: 0.5 })) });
    const skinOf = (t) => {
      if (t < 0.06) return [[CHEST, 1]];
      const i = clamp(joints.findLastIndex((j) => t >= j.t), 0, 2);
      const f = (t - joints[i].t) / (joints[i + 1].t - joints[i].t);
      const [before, after] = [i > 0 ? 0.5 * (1 - smooth(0, 0.5, f)) : 0, i < 2 ? 0.5 * smooth(0.5, 1, f) : 0];
      return [[joints[i].name, 1 - before - after], ...(before ? [[joints[i - 1].name, before]] : []), ...(after ? [[joints[i + 1].name, after]] : [])];
    };
    const ROWS = 22;
    const line = Array.from({ length: ROWS + 1 }, (_, i) => { const t = i / ROWS; const d = direction(theta + lean * t); return { at: at(t), out: d, wide: 0.024 + 0.007 * smooth(0, 0.4, t), high: lerp(0.013, 0.0078, smooth(0, 0.3, t)) * (1 - 0.75 * smooth(0.92, 1, t)), skin: skinOf(t), v: t }; });
    wear(tube(line, 16, { box: [0, 0, 1, 1] }), "ScarfEnd");
  }
  // The knot the ends come from.
  const knot = front(0.40, 1.228, 0.020);
  wear(sheet(20, 12, (u, v) => { const [a, b] = [u * 2 * PI, v * PI]; const d = [cos(a) * sin(b), cos(b), sin(a) * sin(b)]; return { pos: add(knot.at, [d[0] * 0.027, d[1] * 0.024, d[2] * 0.021]), uv: [u * 0.6, 0.05 + v * 0.18], skin: [[CHEST, 0.9], ["J_Bip_C_Neck", 0.1]] }; }, (p) => sub(p, knot.at)), "Scarf");

  // ---------------------------------------------------------------- hat
  const lifts = [-0.16, -0.02, 0.10, 0.24, 0.42, 0.62, 0.84, 1.06, 1.28, 1.44, 1.5707];
  const hat = crown(unit([0.03, 1, -0.24]), lifts, (up) => 0.007 + 0.007 * smooth(0.2, 1.3, up));
  wear(sheet(hat.AROUND, lifts.length - 1, (u, v, c, r) => ({ pos: r === lifts.length - 1 ? add(hat.centre, mul(hat.axis, hat.rings[r][0])) : hat.at(r, c + hat.AROUND / 2, 0.0025 * sin(PI * v)), uv: [u, 0.35 + 0.645 * v], skin: [[HEAD, 1]] }), (p) => sub(p, hat.centre)), "Hat");
  // The folded brim, thick and ribbed.
  const brim = [[0, -0.004, 0], [0, 0.004, 0], [0, 0.0105, 0.15], [0, 0.0125, 0.5], [1, 0.0135, 1], [2, 0.0125, 0.6], [2, 0.009, 1], [3, 0.0008, 0]];
  wear(sheet(hat.AROUND * 2, brim.length - 1, (u, v, c, r) => {
    const [i, out, mixed] = brim[r];
    const half = c / 2 + hat.AROUND / 2;
    const rib = 0.0011 * cos(c * PI) * (out > 0.008 ? 1 : 0);
    const point = (k) => mul(add(hat.at(k, Math.floor(half), out + rib), hat.at(k, Math.ceil(half), out + rib)), 0.5);
    const [a, b] = [point(i), point(min(i + 1, lifts.length - 1))];
    return { pos: r === 0 || r === brim.length - 1 ? a : [0, 1, 2].map((k) => lerp(a[k], b[k], mixed * 0.6)), uv: [u, 0.005 + 0.32 * v], skin: [[HEAD, 1]] };
  }, (p) => sub(p, hat.centre)), "Hat");
  wear(ball(add(hat.centre, mul(hat.axis, hat.rings.at(-1)[0] + 0.022)), 0.031, [[HEAD, 1]], FUR, 0.32), "Fur");

  const flowerOut = unit([-0.76, 0.30, 0.58]);
  // The flower she always wears sits on the wool.
  for (const name of Object.keys(ribbons)) {
    const own = pieces[name];
    const mine = own.idx.filter((_, i, all) => ribbons[name][all[i - (i % 3)]] === "flower");
    if (mine.length) wear({ ...own, idx: mine, pos: own.pos.map((p) => add(p, add(mul(flowerOut, 0.016), [0, 0.006, 0]))) }, name);
  }

  return {
    under: neck,
    parts, bones: bones.map(({ t, ...b }) => b), springs,
    wear: {
      ...keepAt("plait"),
      Body: [{ keep: ([x, y]) => abs(x) > 0.505 || (y > 1.235 && abs(x) < 0.075) }, { keep: ([x, y]) => abs(x) < 0.25 && y < 0.8, as: "Stockings" }],
      Tights: { as: "Stockings" },
      Shoes: true, BootShaft: true, 
    },
    materials: {
      Coat: { map: "coat", shade: "#a9b0dc" }, CoatInside: { map: "lining", twoSided: false, outline: 0, shade: "#a9a6d6" }, Sleeve: { map: "sleeve", twoSided: false, shade: "#a9b0dc" },
      Belt: { map: "belt", alpha: "OPAQUE", shade: "#b0b0dc" }, Fur: { map: "trims", shade: "#cfd3f0", outline: 0, shift: 0.1, toony: 0.4 }, Trims: { map: "trims", shade: "#c0c6e8", outline: 0.0004 },
      Scarf: { map: "scarf", shade: "#c3b5e4", outlineColour: "#4a3a80" }, ScarfEnd: { map: "scarfEnd", shade: "#c3b5e4", outlineColour: "#4a3a80" }, Hat: { map: "hat", shade: "#c9c4ea", outlineColour: "#4a3a80" }, Stockings: { map: "tights", alpha: "OPAQUE", twoSided: false, shade: "#b9b4dc" },
    },
    paint: {
      coat: coatPaint(sharp, random, coat, HEM, FLUTES, BUTTONS), sleeve: sleevePaint(sharp, random), belt: beltPaint(sharp), trims: trimsPaint(sharp, random),
      scarf: scarfPaint(sharp), scarfEnd: scarfEndPaint(sharp), hat: hatPaint(sharp), tights: tightsPaint(sharp),
      lining: sharp(svg(32, 32, `<rect width="32" height="32" fill="#b7a6e6"/>`)),
    },
  };
}

// ---------------------------------------------------------------- paint
const TRIMS = { button: [0, 0, 0.25, 0.25], buckle: [0.25, 0, 0.5, 0.25], gem: [0.5, 0, 0.75, 0.25] };
const FUR = fluffBoxes([0, 0.5, 1, 1]);
/** Short wool: a fine grain in two tones over whatever is under it. */
const grain = (id, light = 0.16) => `<filter id="${id}" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".55 .4" numOctaves="2" seed="4" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  ${light * 3} 0 0 0 ${-light}"/></filter>`;
function coatPaint(sharp, random, coat, hem, flutes, buttons) {
  const [W, H] = [1536, 1536];
  const y = (at) => coat.v(at) * H;
  const C = W / 2;
  // A light and a dark side for each flute of the cloth, where the geometry has it.
  const fall = Array.from({ length: flutes }, (_, k) => { const x = ((k + 0.5) / flutes) * W + (flutes % 2 ? 0 : W / flutes / 2); const w = W / flutes; return `<path d="M${x - w * 0.12} ${y(0.95)}L${x + w * 0.12} ${y(0.95)}L${x + w * 0.38} ${H}L${x - w * 0.38} ${H}Z" fill="${DEEP}" fill-opacity=".34"/><path d="M${x + w * 0.46} ${y(0.93)}L${x + w * 0.54} ${y(0.93)}L${x + w * 0.62} ${H}L${x + w * 0.38} ${H}Z" fill="${LIGHT}" fill-opacity=".5"/>`; }).join("");
  const loose = wrap(W, Array.from({ length: 10 }, () => { const [x, l] = [random() * W, 180 + random() * 260]; return crease(`M${x} ${y(0.9) + random() * 260}q${(random() - 0.5) * 40} ${l / 2} ${(random() - 0.5) * 50} ${l}`, DEEP, LIGHT, 12 + random() * 12, 0.16); }).join(""));
  const seams = [0.26, -0.26].map((s) => { const x = C + s * W * 0.5; return `<path d="M${x + s * 160} ${y(1.2)}Q${x - s * 60} ${y(1.05)} ${x - s * 30} ${y(0.99)}L${x + s * 60} ${H}" stroke="${DEEP}" stroke-opacity=".75" stroke-width="5" fill="none"/><path transform="translate(6 0)" d="M${x + s * 160} ${y(1.2)}Q${x - s * 60} ${y(1.05)} ${x - s * 30} ${y(0.99)}L${x + s * 60} ${H}" stroke="${LIGHT}" stroke-opacity=".5" stroke-width="3" fill="none"/>`; }).join("");
  const flap = (s) => { const x = C + s * 300; const d = `M${x - 74} ${y(0.862) + s * -6}L${x + 74} ${y(0.862) + s * 6}V${y(0.822)}q0 16 -16 16H${x - 58}q-16 0 -16 -16Z`; return `<path d="${d}" fill="${DEEP}" fill-opacity=".5" transform="translate(4 9)" filter="url(#soft)"/><path d="${d}" fill="${blend(WOOL, NIGHT, 0.35)}"/>${trim(d, 7, SILVER)}`; };
  const edge = `M${C + 86} 0V${H}`;
  const flakes = Array.from({ length: 20 }, (_, k) => snowflake((k + 0.5) * (W / 20), y(hem + 0.062) + (k % 2 ? 12 : -8), k % 2 ? 17 : 29, "#e8f1ff", k % 2 ? 3 : 4, k * 13)).join("");
  return sharp(svg(W, H, `<defs>${down("body", [0, "#456ab8"], [0.3, WOOL], [0.62, "#4a6cbb"], [1, "#3c5aa6"])}${blur("soft", 7)}${blur("wide", 30)}${grain("wool")}</defs>
    <rect width="${W}" height="${H}" fill="url(#body)"/>
    <g filter="url(#wide)"><ellipse cx="${W * 0.25}" cy="${y(1.13)}" rx="110" ry="90" fill="${DEEP}" fill-opacity=".6"/><ellipse cx="${W * 0.75}" cy="${y(1.13)}" rx="110" ry="90" fill="${DEEP}" fill-opacity=".6"/>
      <path d="M${C - 260} ${y(1.10)}Q${C - 130} ${y(1.045)} ${C} ${y(1.085)}Q${C + 130} ${y(1.045)} ${C + 260} ${y(1.10)}L${C + 220} ${y(1.0)}H${C - 220}Z" fill="${DEEP}" fill-opacity=".42"/>
      <ellipse cx="${C - 130}" cy="${y(1.145)}" rx="70" ry="36" fill="${LIGHT}" fill-opacity=".5"/><ellipse cx="${C + 130}" cy="${y(1.145)}" rx="70" ry="36" fill="${LIGHT}" fill-opacity=".5"/>
      <rect y="${y(1.0)}" width="${W}" height="${y(0.93) - y(1.0)}" fill="${DEEP}" fill-opacity=".45"/><rect width="${W}" height="${y(1.24)}" fill="${DEEP}" fill-opacity=".6"/></g>
    <g filter="url(#soft)">${wrap(W, fall)}${loose}</g>${seams}
    <path d="${edge}" stroke="${DEEP}" stroke-width="18" stroke-opacity=".55" filter="url(#soft)" transform="translate(8 0)"/>${trim(edge, 9, SILVER)}${flap(-1)}${flap(1)}
    ${buttons.flatMap((b) => [-1, 1].map((s) => `<ellipse cx="${C + s * (0.36 / (2 * PI)) * W + 3}" cy="${y(b) + 7}" rx="27" ry="25" fill="${DEEP}" fill-opacity=".6" filter="url(#soft)"/>`)).join("")}
    ${trim(`M0 ${y(hem + 0.105)}H${W}`, 7, SILVER)}${flakes}
    <rect width="${W}" height="${H}" filter="url(#wool)" opacity=".5"/>`));
}
function sleevePaint(sharp, random) {
  const [W, H] = [512, 1024];
  const long = wrap(W, Array.from({ length: 9 }, () => { const [a, b] = [random() * W, 230 + random() * 600]; return crease(`M${a} ${b}q60 ${(random() - 0.5) * 60} ${150 + random() * 100} ${(random() - 0.5) * 70}`, DEEP, LIGHT, 12 + random() * 12, 0.26); }).join(""));
  return sharp(svg(W, H, `<defs>${down("body", [0, "#4468b6"], [0.2, WOOL], [1, "#4668b6"])}${across("under", [0, DEEP, 0.7], [0.24, DEEP, 0], [0.5, LIGHT, 0.32], [0.76, DEEP, 0], [1, DEEP, 0.7])}${blur("soft", 7)}${grain("wool")}</defs>
    <rect width="${W}" height="${H}" fill="url(#body)"/><rect width="${W}" height="${H}" fill="url(#under)"/><g filter="url(#soft)">${long}</g>
    <path d="M0 78H${W}" stroke="${DEEP}" stroke-opacity=".6" stroke-width="6" filter="url(#soft)"/>${trim(`M0 ${H - 118}H${W}`, 9, SILVER)}${Array.from({ length: 6 }, (_, k) => snowflake((k + 0.5) * (W / 6), H - 158, k % 2 ? 12 : 20, "#e8f1ff", 3, k * 11)).join("")}
    <rect width="${W}" height="${H}" filter="url(#wool)" opacity=".5"/>`));
}
const beltPaint = (sharp) => sharp(svg(1024, 96, `<defs>${down("g", [0, "#141d49"], [0.35, "#34509a"], [0.6, "#243a7c"], [1, "#111940"])}</defs><rect width="1024" height="96" fill="url(#g)"/>${trim("M0 12H1024", 9, SILVER)}${trim("M0 84H1024", 9, SILVER)}`));
const trimsPaint = (sharp, random) => sharp(svg(1024, 1024, `<defs>${glow("s", [[0, "#ffffff"], [0.4, "#dfe8f8"], [0.75, "#93a3c9"], [1, "#4b5a86"]], 'cx=".4" cy=".32" r=".75"')}${glow("g", [[0, "#e6fbff"], [0.3, "#7fd4ff"], [0.7, "#2f7fd6"], [1, "#153f8a"]], 'cx=".4" cy=".32" r=".75"')}</defs>
  <rect width="256" height="256" fill="url(#s)"/><circle cx="128" cy="128" r="84" fill="none" stroke="#6c7ba6" stroke-width="9"/>${snowflake(128, 128, 66, "#5d6c98", 11)}
  <g transform="translate(256 0)"><rect width="256" height="256" fill="url(#s)"/>${Array.from({ length: 16 }, (_, k) => `<circle cx="${128 + 106 * cos((k * PI) / 8)}" cy="${128 + 106 * sin((k * PI) / 8)}" r="11" fill="#fff" stroke="#55648f" stroke-width="4"/>`).join("")}</g>
  <g transform="translate(512 0)"><rect width="256" height="256" fill="url(#g)"/><path d="M128 36L186 86L170 184L128 222L86 184L70 86Z M70 86H186M86 184L128 86L170 184" fill="none" stroke="#dff5ff" stroke-opacity=".6" stroke-width="6"/><ellipse cx="96" cy="78" rx="28" ry="17" fill="#fff" transform="rotate(-30 96 78)"/></g>
  ${fluff(random, 0, 512, 1024, 512, "#ffffff", "#d5dcf3")}`));
/** Knitting: columns of little hearts, each stitch with its own light and shadow. */
function knit(w, h, columns, rows, colourOf) {
  const [dx, dy] = [w / columns, h / rows];
  let out = "";
  for (let r = -1; r <= rows; r++) for (let c = 0; c < columns; c++) {
    const [x, y] = [(c + 0.5) * dx, r * dy];
    const [body, dark, light] = colourOf(c, (r + rows) % rows);
    for (const s of [-1, 1]) {
      const leg = (k) => `M${(x + s * dx * 0.06).toFixed(1)} ${(y + dy * 1.12).toFixed(1)}C${(x + s * dx * (0.1 + k)).toFixed(1)} ${(y + dy * 0.7).toFixed(1)} ${(x + s * dx * (0.34 + k)).toFixed(1)} ${(y + dy * 0.5).toFixed(1)} ${(x + s * dx * (0.36 + k * 0.6)).toFixed(1)} ${(y + dy * 0.06).toFixed(1)}`;
      out += `<path d="${leg(0)}" stroke="${dark}" stroke-width="${dx * 0.44}"/><path d="${leg(0)}" stroke="${body}" stroke-width="${dx * 0.32}"/><path d="${leg(-0.05)}" stroke="${light}" stroke-width="${dx * 0.09}"/>`;
    }
  }
  return `<g fill="none" stroke-linecap="round">${out}</g>`;
}
const LILAC = [KNIT, KNIT_DARK, KNIT_LIGHT];
const SNOW = ["#f6f4ff", "#b9b3dc", "#ffffff"];
const scarfPaint = (sharp) => sharp(svg(512, 2048, `<defs>${across("s", [0, "#3e2f7c", 0.5], [0.2, "#3e2f7c", 0], [0.55, "#ffffff", 0.18], [0.8, "#3e2f7c", 0], [1, "#3e2f7c", 0.5])}</defs><rect width="512" height="2048" fill="${KNIT_DARK}"/>${knit(512, 2048, 10, 60, () => LILAC)}<rect width="512" height="2048" fill="url(#s)"/>`));
const scarfEndPaint = (sharp) => {
  const [W, H] = [512, 1024];
  const fringe = Array.from({ length: 22 }, (_, k) => `<rect x="${k * (W / 22) + 3}" y="930" width="${W / 22 - 7}" height="100" rx="6" fill="${k % 2 ? "#f6f4ff" : KNIT}"/><path d="M${(k + 0.5) * (W / 22)} 930V1024" stroke="${k % 2 ? "#b9b3dc" : KNIT_DARK}" stroke-width="3"/>`).join("");
  return sharp(svg(W, H, `<defs>${down("t", [0, "#3e2f7c", 0.65], [0.14, "#3e2f7c", 0.1], [0.3, "#3e2f7c", 0])}</defs><svg width="${W}" height="934" viewBox="0 0 ${W} 934"><rect width="${W}" height="934" fill="${KNIT_DARK}"/>${knit(W, 934, 16, 34, (_, r) => ([22, 23, 26, 27, 30, 31].includes(r) ? SNOW : LILAC))}</svg>${fringe}<rect width="${W}" height="${H}" fill="url(#t)" style="mix-blend-mode:multiply"/>`));
};
function hatPaint(sharp) {
  const [W, H] = [1536, 768];
  // A band of flakes in the knitting, as in a Nordic jumper.
  const FLAKE = ["....#....", ".#..#..#.", "..#.#.#..", "...###...", "####.####", "...###...", "..#.#.#..", ".#..#..#.", "....#...."];
  const [columns, count] = [72, 26];
  const brimTop = H * 0.335;
  const crownHeight = H - brimTop;
  const colour = (c, r) => { const row = r - 6; const col = c % 12; if (row >= 0 && row < 9 && col < 9 && FLAKE[row][col] === "#") return LILAC; if (r === 4 || r === 16) return c % 2 ? LILAC : SNOW; return SNOW; };
  const ribs = Array.from({ length: 48 }, (_, k) => { const x = (k + 0.5) * (W / 48); return `<rect x="${x - W / 96}" width="${W / 48}" height="${brimTop}" fill="url(#rib)"/>`; }).join("");
  return sharp(svg(W, H, `<defs>${across("rib", [0, "#7a63bd"], [0.22, "#b39be6"], [0.5, "#e4d8fc"], [0.78, "#b39be6"], [1, "#7a63bd"])}${down("top", [0, "#5a4a9a", 0.45], [0.12, "#5a4a9a", 0], [0.8, "#5a4a9a", 0], [1, "#5a4a9a", 0.35])}</defs>
    ${ribs}${Array.from({ length: 11 }, (_, k) => `<path d="M0 ${k * 24 + 10}H${W}" stroke="#7a63bd" stroke-opacity=".28" stroke-width="4"/>`).join("")}
    <g transform="translate(0 ${brimTop})"><rect width="${W}" height="${crownHeight}" fill="#b9b3dc"/><svg width="${W}" height="${crownHeight}" viewBox="0 0 ${W} ${crownHeight}">${knit(W, crownHeight, columns, count, colour)}</svg><rect width="${W}" height="${crownHeight}" fill="url(#top)"/></g>`));
}
/** Her legs are at both sides of the picture of the body. */
const tightsPaint = (sharp) => sharp(svg(1024, 1024, `<defs>${across("l", [0, "#141d49"], [0.3, "#2c4186"], [0.62, "#4a68b4"], [0.8, "#2c4186"], [1, "#141d49"])}${across("r", [0, "#141d49"], [0.2, "#2c4186"], [0.38, "#4a68b4"], [0.7, "#2c4186"], [1, "#141d49"])}</defs><rect width="1024" height="1024" fill="#22336f"/><rect y="480" width="250" height="544" fill="url(#l)"/><rect x="774" y="480" width="250" height="544" fill="url(#r)"/>${Array.from({ length: 124 }, (_, k) => `<path d="M${k < 62 ? k * 4 : 776 + (k - 62) * 4} 480V1024" stroke="#101840" stroke-opacity=".25" stroke-width="1.6"/>`).join("")}`));
