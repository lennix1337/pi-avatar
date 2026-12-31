// Winter: a wool coat with fur at the hem and cuffs, a thick knitted scarf whose ends swing, and a woollen hat with a ball of fur.
import { add, along, clamp, cross, inside, lerp, mixSkins, mul, sheet, smooth, sub, svg, swing, tube, unit } from "../pano.mjs";
import { AQUA, JEWEL, PALE_METAL, RIBBON, SILVERY, cord, crystal as flake, fold, furBall, furPaint, furRoll, gem, ink, line, ribbonPaint, setting } from "../enfeites.mjs";

const { PI, sin, cos, hypot, min, max, abs } = Math;
// Two flat tones of each cloth and the colour of its lines.
const WOOL = { lit: "#5069b8", shade: "#384c94", ink: "#18214d" };
const KNIT = { lit: "#cdbfee", shade: "#a797d6", ink: "#564888" };
const SNOW = { lit: "#f6f4fc", shade: "#d3cde6", ink: "#756e96" };
const CHEST = "J_Bip_C_UpperChest";

export default function inverno(kit) {
  const { sharp, WAIST_Y, top, sleeve, skirtPoint, spineZ, ribbons, keepAt, pieces, crown, HEAD, direction } = kit;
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
  wear(furRoll(around(HEM + 0.006, 0.002, 96), { thick: 0.0185, high: 0.023, tufts: 44 }), "Fur");
  // The belt that gives the coat its waist, with a silver buckle.
  const belt = [[1.012, -0.003], [1.010, 0.004], [0.992, 0.0062], [0.974, 0.004], [0.972, -0.003]];
  wear(sheet(72, belt.length - 1, (u, v, _, r) => { const theta = (u + 0.5) * 2 * PI; const [y, out] = belt[r]; const p = add(coat.at(theta, y), mul(direction(theta), out)); return { pos: p, uv: [u, [0.02, 0.1, 0.5, 0.9, 0.98][r]], skin: coat.skinAt(p, theta) }; }, (p) => [p[0], 0, p[2] - spineZ(p[1])]), "Belt");
  const front = (theta, y, out) => { const [p, q, r] = [coat.at(theta, y), coat.at(theta + 0.05, y), coat.at(theta, y + 0.012)]; const n = unit(cross(sub(q, p), sub(r, p))); return { normal: n[2] < 0 ? mul(n, -1) : n, skin: coat.skinAt(p, theta), at: add(p, mul(n[2] < 0 ? mul(n, -1) : n, out)) }; };
  const stud = (theta, y) => { const f = front(theta, y, 0.001); wear(gem(f.at, f.normal, [0, 1, 0], 0.0098, 0.0098, 0.0042, f.skin, undefined, 16, 3), "Button"); };
  {
    const f = front(0, 0.992, 0.0075);
    wear(setting(f.at, f.normal, [0, 1, 0], 0.0150, 0.0165, 0.0024, f.skin, { beads: 8, bead: 0.0022 }), "Steel");
    wear(gem(f.at, f.normal, [0, 1, 0], 0.0142, 0.0156, 0.0065, f.skin, RIBBON.gem), "Stone");
  }
  const BUTTONS = [1.135, 1.065, 0.925, 0.855];
  for (const y of BUTTONS) for (const side of [-1, 1]) stud(side * 0.36, y);

  const SLEEVE = [0.084, 0.522];
  for (const s of ["L", "R"]) {
    const arm = sleeve(s, {
      from: SLEEVE[0], to: SLEEVE[1], rows: 30,
      radius: (out, bare) => along([[0.084, bare + 0.004], [0.14, max(bare + 0.010, 0.048)], [0.24, 0.044], [0.30, 0.042], [0.36, 0.044], [0.46, 0.042], [0.522, 0.046]], out),
      ripple: (a, out) => 0.0016 * sin(a * 4 + out * 26) * smooth(0.18, 0.28, out),
      sag: (out) => 0.006 * smooth(0.18, 0.4, out),
    });
    wear(arm, "Sleeve");
    wear(inside(arm, 0.002), "CoatInside");
    const x0 = s === "L" ? 1 : -1;
    const { middle } = kit.armAt(0.51);
    const cuff = Array.from({ length: 33 }, (_, i) => { const a = (i / 32) * 2 * PI; const out = [0, cos(a), sin(a)]; return { at: add([x0 * 0.512, middle[0] - 0.003, middle[1]], mul(out, 0.0505)), out, skin: [[`J_Bip_${s}_LowerArm`, 1]] }; });
    wear(furRoll(cuff, { thick: 0.014, high: 0.021, up: [1, 0, 0], tufts: 14 }), "Fur");
  }
  // Fur over the top of the boots.
  for (const s of ["L", "R"]) {
    const x0 = s === "L" ? 1 : -1;
    const wall = pieces.BootShaft.pos.filter((p) => p[0] * x0 > 0 && p[1] > 0.33);
    const middle = [0, 2].map((k) => (min(...wall.map((p) => p[k])) + max(...wall.map((p) => p[k]))) / 2);
    const wide = max(...wall.map((p) => hypot(p[0] - middle[0], p[2] - middle[1])));
    const line = Array.from({ length: 33 }, (_, i) => { const a = (i / 32) * 2 * PI; const out = [sin(a), 0, cos(a)]; return { at: [middle[0] + out[0] * wide * 0.97, 0.345, middle[1] + out[2] * wide * 0.97], out, skin: [[`J_Bip_${s}_LowerLeg`, 1]] }; });
    wear(furRoll(line, { thick: 0.013, high: 0.019, tufts: 15 }), "Fur");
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
  // The ball of fur bounces on its stalk.
  const [stalk, ball] = [0.002, 0.026].map((over) => add(hat.centre, mul(hat.axis, hat.rings.at(-1)[0] + over)));
  const bounces = swing({ bone: (name, parent, at) => (bones.push({ name, parent, at }), name), springs }, "Trim_Pompom", HEAD, [stalk, ball], "soft");
  wear(furBall(ball, 0.036, bounces([[HEAD, 1]])), "Fur");

  const flowerOut = unit([-0.76, 0.30, 0.58]);
  // The flower she always wears sits on the wool.
  for (const name of Object.keys(ribbons)) {
    const own = pieces[name];
    const mine = own.idx.filter((_, i, all) => ribbons[name][all[i - (i % 3)]] === "flower");
    if (!mine.length) continue;
    // Only the points of the flower itself.
    const used = [...new Set(mine)];
    const to = new Map(used.map((v, i) => [v, i]));
    const [pos, nor, uv, skin] = [own.pos, own.nor, own.uv, own.skin].map((list) => used.map((v) => list[v]));
    wear({ pos: pos.map((p) => add(p, add(mul(flowerOut, 0.016), [0, 0.006, 0]))), nor, uv, skin, idx: mine.map((v) => to.get(v)) }, name);
  }

  return {
    under: neck, lap: { way: [0.285, 0.25], from: 0.06, to: 0.40 },
    parts, bones: bones.map(({ t, ...b }) => b), springs,
    wear: {
      ...keepAt("plait"),
      Body: [{ keep: ([x, y]) => abs(x) > 0.505 || (y > 1.235 && abs(x) < 0.075) }, { keep: ([x, y]) => abs(x) < 0.25 && y < 0.8, as: "Stockings" }],
      Tights: { as: "Stockings" },
      Shoes: true, BootShaft: true, 
    },
    materials: {
      Coat: { map: "coat", alpha: "OPAQUE", ...DEEP }, CoatInside: { map: "lining", twoSided: false, outline: 0, behind: 0.022, shade: "#a9a6d6" }, Sleeve: { map: "sleeve", alpha: "OPAQUE", twoSided: false, ...DEEP }, Belt: { map: "belt", alpha: "OPAQUE", ...DEEP }, Button: { map: "button", alpha: "OPAQUE", ...DEEP },
      Fur: { map: "fur", alpha: "OPAQUE" }, Steel: { map: "steel", ...PALE_METAL }, Stone: { map: "stone", ...JEWEL, outlineColour: "#0e3f6e" },
      Scarf: { map: "scarf", alpha: "OPAQUE" }, ScarfEnd: { map: "scarfEnd" }, Hat: { map: "hat", alpha: "OPAQUE" }, Stockings: { map: "tights", alpha: "OPAQUE", twoSided: false, ...DEEP },
    },
    paint: {
      coat: coatPaint(sharp, coat, HEM, FLUTES), sleeve: sleevePaint(sharp), belt: sharp(svg(1024, 96, `<rect width="1024" height="96" fill="${WOOL.shade}"/><rect y="56" width="1024" height="40" fill="#2a3a78"/>${cord("M0 11H1024", 13, SILVERY)}${cord("M0 85H1024", 13, SILVERY)}`)),
      button: sharp(svg(128, 128, `<rect width="128" height="128" fill="#dfe5f4"/><path d="M0 0H128V128H0ZM64 8A54 54 0 1 0 64 116A62 62 0 0 1 64 8Z" fill="#aab4d4" fill-rule="evenodd"/>${flake(64, 64, 38, "#5a6794")}`)),
      fur: sharp(svg(256, 128, furPaint(SNOW))), steel: sharp(svg(16, 16, `<rect width="16" height="16" fill="${SILVERY[1]}"/>`)), stone: sharp(svg(1024, 1024, ribbonPaint({ ...WOOL, lining: KNIT.lit, liningShade: KNIT.shade }, AQUA))),
      scarf: scarfPaint(sharp), scarfEnd: scarfEndPaint(sharp), hat: hatPaint(sharp), tights: tightsPaint(sharp), lining: sharp(svg(16, 16, `<rect width="16" height="16" fill="${KNIT.shade}"/>`)),
    },
  };
}

// ---------------------------------------------------------------- paint
const DEEP = { shade: "#a3a3d2", outlineColour: "#111838" };
const around = (w, content) => [0, w, -w].map((x) => `<g transform="translate(${x} 0)">${content}</g>`).join("");
function coatPaint(sharp, coat, hem, flutes) {
  const [W, H] = [2048, 2048];
  const y = (at) => coat.v(at) * H;
  const X = (theta) => (theta / (2 * PI) + 0.5) * W;
  const w = W / flutes;
  // The cloth goes in once in each flute: there lie its shade and its line.
  const falls = Array.from({ length: flutes }, (_, k) => { const x = ((k + 0.5) / flutes) * W; const top = y(0.95 - 0.03 * ((k * 0.618) % 1)); return `<path d="M${x} ${top}Q${x - w * 0.06} ${(top + H) / 2} ${x - w * 0.20} ${H}H${x + w * 0.16}Q${x + w * 0.05} ${(top + H) / 2} ${x} ${top}Z" fill="${WOOL.shade}"/>${ink([[x, top - 20], [x - w * 0.055, (top + H) / 2], [x - w * 0.20, H]], 7, WOOL.ink, { belly: 0.6 })}`; }).join("");
  const sides = [1, -1].map((m) => `
    ${ink([[X(m * 0.62), y(1.20)], [X(m * 0.60), y(1.11)], [X(m * 0.46), y(1.0)], [X(m * 0.52), y(0.86)], [X(m * 0.56), H]], 6, WOOL.ink, { belly: 0.5, blunt: 0.7 })}
    ${fold([[X(m * 1.36), y(1.135)], [X(m * 1.05), y(1.12)], [X(m * 0.80), y(1.10)]], 20, WOOL.shade, WOOL.ink)}${fold([[X(m * 1.30), y(1.10)], [X(m * 1.05), y(1.085)], [X(m * 0.90), y(1.065)]], 16, WOOL.shade, WOOL.ink)}
    ${ink([[X(m * 0.10), y(1.075)], [X(m * 0.45), y(1.068)], [X(m * 0.85), y(1.085)]], 40, WOOL.shade, { belly: 0.5 })}
    ${fold([[X(m * 0.72), y(1.015)], [X(m * 0.66), y(1.035)], [X(m * 0.56), y(1.05)]], 13, WOOL.shade, WOOL.ink)}${fold([[X(m * 0.70), y(0.965)], [X(m * 0.72), y(0.935)], [X(m * 0.80), y(0.90)]], 15, WOOL.shade, WOOL.ink)}
    ${(() => { const [a, b] = [X(m * 1.22), y(0.862)]; const d = `M${a - 92} ${b + m * -10}L${a + 92} ${b + m * 10}V${b + 52}H${a - 92}Z`; return `<path d="${d}" transform="translate(0 12)" fill="${WOOL.shade}"/><path d="${d}" fill="${WOOL.lit}"/>${cord(d, 10, SILVERY)}`; })()}`).join("");
  const edge = `M${X(0.35)} 0V${H}`;
  return sharp(svg(1536, 1536, `<rect width="${W}" height="${H}" fill="${WOOL.lit}"/><rect y="${y(1.0)}" width="${W}" height="${y(0.965) - y(1.0)}" fill="${WOOL.shade}"/>${around(W, falls)}${sides}
    <path d="M${X(0.35)} 0H${X(0.35) + 26}V${H}H${X(0.35)}Z" fill="${WOOL.shade}"/>${cord(edge, 12, SILVERY)}${cord(`M0 ${y(hem + 0.105)}H${W}`, 11, SILVERY)}
    ${Array.from({ length: 20 }, (_, k) => flake((k + 0.5) * (W / 20), y(hem + 0.064), k % 2 ? 20 : 38, "#e8eefc", { turn: k % 2 ? 30 : 0 })).join("")}`, `0 0 ${W} ${H}`));
}
function sleevePaint(sharp) {
  const [W, H] = [512, 1024];
  const bends = [[60, 480, 170, 40, 22], [40, 540, 150, -26, 18], [90, 610, 130, 34, 16], [330, 500, -120, 36, 18], [300, 580, -110, -20, 15], [180, 130, 40, 150, 16], [300, 120, -20, 170, 14]].map(([x, y, dx, dy, w]) => fold([[x, y], [x + dx * 0.5, y + dy * 0.3 + (abs(dy) > 100 ? 0 : 12)], [x + dx, y + dy]], w, WOOL.shade, WOOL.ink)).join("");
  return sharp(svg(W, H, `<rect width="${W}" height="${H}" fill="${WOOL.lit}"/>${around(W, bends)}${cord(`M0 ${H - 118}H${W}`, 11, SILVERY)}${Array.from({ length: 6 }, (_, k) => flake((k + 0.5) * (W / 6), H - 162, k % 2 ? 13 : 24, "#e8eefc", { turn: k % 2 ? 30 : 0 })).join("")}`));
}
/** Knitting with few lines: ribs along the yarn, and the slanted stitches of every second one. */
const ribs = (w, h, count, step) => { const c = w / count; return Array.from({ length: count + 1 }, (_, k) => `<path d="M${k * c} 0V${h}" stroke="${KNIT.ink}" stroke-width="3.4"/>${k % 2 ? "" : Array.from({ length: Math.ceil(h / step) + 1 }, (_, r) => ink([[k * c + 5, r * step], [k * c + c * 0.5, r * step + step * 0.42], [k * c + c - 5, r * step]], 4.4, KNIT.ink, { belly: 0.5, blunt: 0.4 })).join("")}`).join(""); };
const scarfPaint = (sharp) => sharp(svg(512, 2048, `<rect width="512" height="2048" fill="${KNIT.lit}"/><rect width="150" height="2048" fill="${KNIT.shade}"/>${ribs(512, 2048, 8, 74)}`));
const scarfEndPaint = (sharp) => {
  const [W, H] = [512, 1024];
  const fringe = Array.from({ length: 16 }, (_, k) => { const [x, w] = [k * (W / 16), W / 16]; return `<path d="M${x + 3} 912H${x + w - 3}L${x + w * 0.62} 1018H${x + w * 0.38}Z" fill="${k % 2 ? SNOW.lit : KNIT.lit}" stroke="${KNIT.ink}" stroke-width="3"/>`; }).join("");
  return sharp(svg(W, H, `<rect width="${W}" height="920" fill="${KNIT.lit}"/><rect width="110" height="920" fill="${KNIT.shade}"/><rect width="${W}" height="90" fill="${KNIT.shade}"/>${[600, 690, 780].map((y) => `<rect y="${y}" width="${W}" height="46" fill="${SNOW.lit}"/>`).join("")}${ribs(W, 912, 10, 60)}${fringe}`));
};
function hatPaint(sharp) {
  const [W, H] = [1536, 768];
  const brim = H * 0.335;
  const band = (y, h, colour) => `<rect y="${y}" width="${W}" height="${h}" fill="${colour}"/><path d="M0 ${y}H${W}M0 ${y + h}H${W}" stroke="${KNIT.ink}" stroke-width="3"/>`;
  return sharp(svg(W, H, `<rect width="${W}" height="${H}" fill="${SNOW.lit}"/><rect y="${brim}" width="${W}" height="172" fill="${SNOW.shade}"/>
    ${band(brim + 176, 16, KNIT.lit)}${band(brim + 322, 16, KNIT.lit)}${Array.from({ length: 12 }, (_, k) => flake((k + 0.5) * (W / 12), brim + 257, k % 2 ? 24 : 42, KNIT.shade, { turn: k % 2 ? 30 : 0 })).join("")}
    ${Array.from({ length: 12 }, (_, k) => { const x = k * (W / 12); return `<path d="M${x} ${brim + 340}Q${x + 10} ${H - 90} ${x} ${H}H${x + 34}Q${x + 26} ${H - 120} ${x} ${brim + 340}Z" fill="${SNOW.shade}"/>${ink([[x, brim + 340], [x + 6, H - 100], [x, H]], 5, SNOW.ink, { belly: 0.6 })}`; }).join("")}
    <rect width="${W}" height="${brim}" fill="${KNIT.lit}"/>${Array.from({ length: 48 }, (_, k) => { const x = k * (W / 48); return `<rect x="${x}" width="11" height="${brim}" fill="${KNIT.shade}"/><path d="M${x} 0V${brim}" stroke="${KNIT.ink}" stroke-width="3"/>`; }).join("")}`));
}
/** Her legs are at both sides of the picture of the body. */
const tightsPaint = (sharp) => { const leg = (m) => { const X = (u) => (m > 0 ? u : 1024 - u); return `<path d="M${X(0)} 480H${X(56)}Q${X(34)} 760 ${X(56)} 1024H${X(0)}Z M${X(250)} 480H${X(220)}Q${X(234)} 760 ${X(214)} 1024H${X(250)}Z" fill="#222e62"/>`; }; return sharp(svg(1024, 1024, `<rect width="1024" height="1024" fill="#31417f"/>${leg(1)}${leg(-1)}`)); };
