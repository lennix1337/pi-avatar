// Builds models/neve.vrm from two official VRoid Studio sample models plus geometry and paint made here.
//
//   npm i --prefix <temp dir> sharp
//   SHARP_FROM=<temp dir> node scripts/build-neve.mjs <AvatarSample_A.vrm> <AvatarSample_B.vrm> <out.vrm>
//
// AvatarSample_B gives the skeleton, face, body and shoes; AvatarSample_A gives the fair skin. The hair (neve/cabelo.mjs), the
// outfit, the ornaments and the ears are made here, and every texture is repainted: flat colours, one shade, thin lines.
import { add, carry, clamp, cross, curve, dice, dot, finish, lerp, looseEnd, mix, mixSkins, mul, nearest, rgb, sheet, smooth, standing, sub, svg, swing, unit } from "./pano.mjs";
import { GOLDEN, JEWEL, METAL, RIBBON, VIOLET, box, cord, crystal, fold, gem, ink, line, onPart, pendant, piping, ribbonPaint, setting, softBow, steps, stroke, swingingBow } from "./enfeites.mjs";
import { HANGING, axisZ, elbowFolds, hugging, measure as measureOut, measuring, ringAt as ringOn, spineZ } from "./medidas.mjs";
import { SKULL, hair, hairPaint, onHead } from "./neve/cabelo.mjs";
import { crop, cut, encode, inpaint, linearGradient, loadSource, luma, materials, paintOver, partOf, pieces, png, ramp, recolour, sharp, subset, writeVrm } from "./vroid.mjs";
import { measured } from "./braco.mjs";
import { cleavage, crown, figure, kneeShade } from "./figura.mjs";
import { topHair } from "./topo.mjs";
import { LOWERED } from "./juntas.mjs";
import { paintFace, faceAndEars, shapeFace } from "./rosto.mjs";

const [fileA, fileB, output] = process.argv.slice(2);
if (!output) {
  console.error("usage: SHARP_FROM=<dir with sharp> node scripts/build-neve.mjs <AvatarSample_A.vrm> <AvatarSample_B.vrm> <out.vrm>");
  process.exit(2);
}

const { PI, sin, cos, exp, hypot, min, max, floor, round, abs, sign } = Math;

const A = loadSource(fileA);
const B = loadSource(fileB);
// ---------------------------------------------------------------- skeleton
const HEAD = "J_Bip_C_Head";
const HIPS = "J_Bip_C_Hips";
const CHEST = "J_Bip_C_UpperChest";
const bones = new Map(); // name -> { parent, at }
const bone = (name, parent, at) => { bones.set(name, { parent, at }); return name; };
const at = (name) => bones.get(name).at;
for (const [i, node] of B.json.nodes.entries()) {
  if (node.mesh !== undefined || node.name === "secondary" || /Skirt|^J_Sec_Hair/.test(node.name)) continue;
  bone(node.name, B.json.nodes[B.parent[i]]?.name, B.world(i));
}
const springsOf = (source) => source.json.extensions.VRMC_springBone.springs
  .map((s) => ({ ...s, joints: s.joints.map((j) => ({ ...j, node: source.json.nodes[j.node].name })) }));
const springs = springsOf(B).filter((s) => s.name !== "Hair" && s.joints.every((j) => bones.has(j.node)))
  .map((s) => ({ ...s, colliderGroups: [] }));


// ---------------------------------------------------------------- generated geometry
const body = partOf(B, /Body_00_SKIN/);
const bodyPieces = pieces(body).sort((a, b) => b.pos.length - a.pos.length);
const torso = bodyPieces[0];

const skinFrom = (source, p, count = 6) => mixSkins(nearest(source, p, count).map(([d, v]) => [source.skin[v], 1 / (d + 0.01)]));

// ---------------------------------------------------------------- hair
const random = (() => { let s = 7; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; })();
/** Moves a point out until it is `gap` away from her chest and shoulders. */
const lie = (p, gap) => {
  for (let k = 0; k < 6; k++) {
    const [[d, v]] = nearest(torso, p, 1);
    const missing = gap - dot(sub(p, torso.pos[v]), torso.nor[v]);
    if (d > 0.09 || missing <= 0.0002) break;
    p = add(p, mul(torso.nor[v], missing));
  }
  return p;
};
const locks = hair({ bone, springs, lie });

// ---------------------------------------------------------------- face
const SKIN_CROP = [0, 0, 0.5, 0.5];
// Young and gentle: tall round eyes whose outer corner falls a little, full cheeks, a small mouth.
const FACE = {
  blend: [["Fcl_MTH_Fun", 0.42]],
  eye: { wide: 1.04, high: 1.12, slant: 0.02, brow: 5.4, apart: 1.3 },
  mouth: { narrow: 0.62, down: 7 },
  short: -0.06,
  full: 2.2,
  chin: 3.5,
  // How wide she is from her chin to her cheekbones, every 10 mm, next to the sample.
  cheeks: [[1.12], [1.065], [1.065], [1.03], [1.01], [0.985], [1]],
  iris: {
    wide: 1.1, high: 1.28, up: 0.4, size: [10.4, 13.0], pupil: 0.17, shade: 0.34, line: 1.5, gap: 34,
    colours: { rim: "#2b1c33", dark: "#5b2a86", body: "#8a45c4", light: "#c07be8", glow: "#f7cbf4", heart: "#9fd8e8" },
    light: (rx, ry) => `<ellipse cx="${-rx * 0.62}" cy="${-ry * 0.50}" rx="2.9" ry="3.0" fill="#fff"/><path d="M${rx * 0.62} ${ry * 0.22}l2.6 -.5l-.7 1.9l-2.5 .4Z" fill="#fff"/>`,
  },
  lash: {
    colour: "#2f2534", pale: "#7b7088", thick: 4.0, lid: 2.2, wing: [5.6, -0.2], outer: 0.52, points: [0.36, 0.46],
    hairs: [[0.02, 0.8, -3.4, 1.5, 2.6], [0.06, 1.8, -3.8, 1.5, 0.9], [0.12, 3.4, -3.2, 1.3], [0.20, 4.6, -1.6, 1.1], [0.86, 3.4, 2.6, 1.1], [0.93, 2.8, 4.2, 1.2]],
    fold: [0.28, 0.74, 5.8],
  },
  brow: { colour: "#4b3e63", thick: 3.3, arch: 2.4, tilt: -2.2 },
  white: { colour: "#fbf9fc", shade: "#d3c8dd" },
  mouthLine: { thick: 1.1, strokes: [[[-11.6, 12.9], [-7.8, 10.6], [-3.4, 9.8], [-0.1, 9.6]], [[0.1, 9.6], [3.4, 9.8], [7.8, 10.6], [11.6, 12.9]]] },
  fangs: [366],
  skin: { ink: "#4a3238", nose: 36.3, blush: { colour: "#f9a8a4", much: 0.40, at: [49, 42], size: [20, 15], spark: [52, 49.5] } },
};
const { face, targetNames, rim: eyeRim, toon } = shapeFace(B, FACE);
{
  // Pointed ears: the ear islands sit in the corners of the face texture.
  const ear = (i) => { const [u, v] = face.skin.uv[i]; return (v < 0.076 || v > 0.44) && (u < 0.12 || u > 0.38) && abs(face.skin.pos[i][0]) > 0.055 && face.skin.pos[i][1] < 1.41; };
  const ears = face.skin.pos.filter((_, i) => ear(i));
  const reach = max(...ears.map((p) => abs(p[0])));
  const [low, high] = [min(...ears.map((p) => p[1])), max(...ears.map((p) => p[1]))];
  const pointed = new Set();
  face.skin.pos = face.skin.pos.map((q, i) => {
    if (!ear(i)) return q;
    const pull = 0.82 * clamp((abs(q[0]) - reach + 0.030) / 0.018) * smooth(lerp(low, high, 0.3), lerp(low, high, 1.02), q[1]) ** 1.6;
    if (pull > 0.12) pointed.add(i);
    // It points back along her hair, as in the sheets: pointed outwards it is a thorn when she is seen from the front.
    const tip = [sign(q[0]) * (reach + 0.018), high + 0.018, -0.066];
    return q.map((x, k) => lerp(x, tip[k], pull));
  });
  // The official ear is a shell without a back: the pointed part gets one, just inside it.
  const { skin } = face;
  const shell = [];
  for (let i = 0; i < skin.idx.length; i += 3) if (skin.idx.slice(i, i + 3).every((v) => pointed.has(v))) shell.push(skin.idx.slice(i, i + 3));
  const twin = new Map([...new Set(shell.flat())].map((v, i) => [v, skin.pos.length + i]));
  for (const v of twin.keys()) {
    skin.pos.push(sub(skin.pos[v], mul(skin.nor[v], 0.0006))); skin.nor.push(mul(skin.nor[v], -1)); skin.uv.push(skin.uv[v]); skin.skin.push(skin.skin[v]);
    for (const t of skin.targets) { t.pos.push(t.pos[v]); t.nor.push(mul(t.nor[v], -1)); }
  }
  for (const [a, b, c] of shell) skin.idx.push(twin.get(a), twin.get(c), twin.get(b));
}
/** Draws the inside of her ears into the picture of her face: a shade in the hollow and the line of the fold, as they look from her side. */
async function drawEars(picture) {
  const { skin } = face;
  const S = 2048;
  const marks = [1, -1].map((s) => {
    const triangles = [];
    for (let i = 0; i < skin.idx.length; i += 3) {
      const t = skin.idx.slice(i, i + 3);
      const [a, b, c] = t.map((v) => skin.pos[v]);
      if (t.some((v) => skin.pos[v][0] * s < 0.060 || skin.pos[v][1] < 1.32 || skin.pos[v][2] > 0.03) || cross(sub(b, a), sub(c, a))[0] * s <= 0) continue;
      triangles.push([t, a, b, c]);
    }
    /** Where the point [z, y] of her side is in the picture: the outermost skin there. */
    const place = ([z, y]) => {
      let best = [-1];
      for (const [t, a, b, c] of triangles) {
        const area = (b[2] - a[2]) * (c[1] - a[1]) - (c[2] - a[2]) * (b[1] - a[1]);
        const q = ((z - a[2]) * (c[1] - a[1]) - (c[2] - a[2]) * (y - a[1])) / area;
        const r = ((b[2] - a[2]) * (y - a[1]) - (z - a[2]) * (b[1] - a[1])) / area;
        if (q < 0 || r < 0 || q + r > 1) continue;
        const out = abs(a[0]) * (1 - q - r) + abs(b[0]) * q + abs(c[0]) * r;
        if (out > best[0]) best = [out, [0, 1].map((k) => (skin.uv[t[0]][k] * (1 - q - r) + skin.uv[t[1]][k] * q + skin.uv[t[2]][k] * r) * 2 * S)];
      }
      return best[1];
    };
    const along = (points) => Array.from({ length: 25 }, (_, i) => place(curve(points, i / 24))).filter(Boolean);
    const [INK, SHADE] = ["#8a5a55", "#f2c4b5"];
    const hollow = along([[-0.0335, 1.392], [-0.0362, 1.374], [-0.0315, 1.357], [-0.0215, 1.350], [-0.0140, 1.357], [-0.0150, 1.371], [-0.0225, 1.383], [-0.0335, 1.392]]);
    return `<path d="M${hollow.map((p) => p.join(" ")).join("L")}Z" fill="${SHADE}"/>${ink(along([[-0.0335, 1.394], [-0.0368, 1.374], [-0.0318, 1.356], [-0.0205, 1.348]]), 7, INK, { belly: 0.45, blunt: 0.3 })}${ink(along([[-0.0140, 1.357], [-0.0125, 1.366], [-0.0165, 1.375]]), 5, INK, { belly: 0.5, blunt: 0.3 })}`;
  });
  return paintOver(picture, S, S, [marks.join("")]);
}

// ---------------------------------------------------------------- outfit
// theta = 0 looks to the front (+Z) and grows towards her left (+X).
const direction = (theta) => [sin(theta), 0, cos(theta)];
const smoothRing = (values, passes) => {
  for (let k = 0; k < passes; k++) values = values.map((v, i) => (values.at(i - 1) + 2 * v + values[(i + 1) % values.length]) / 4);
  return values;
};
const RING = 96;
const ringAt = (ring, theta) => {
  const x = (((theta / (2 * PI)) % 1) + 1) % 1 * RING;
  return lerp(ring[floor(x) % RING], ring[(floor(x) + 1) % RING], x % 1);
};
const clearance = (p) => min(...nearest(torso, p, 3).map(([, v]) => dot(sub(p, torso.pos[v]), torso.nor[v])));
const measure = (centre, gap) => smoothRing(Array.from({ length: RING }, (_, i) => {
  const d = direction((i / RING) * 2 * PI);
  let r = 0.17;
  while (r > 0.02 && clearance(add(centre, mul(d, r))) > gap) r -= 0.001;
  return r;
}), 3);
const push = (part, amount) => ({ ...part, pos: part.pos.map((p, i) => add(p, mul(part.nor[i], amount(p)))) });

// ---- the white top: rings around her chest, cut to a halter. Its edges are lines of vertices, so they stay clean at any size.
const NECK = "J_Bip_C_Neck";
const TORSO = [0.115, 0.5, 0.385, 0.82];
const { top } = measuring({ trunk: torso });
const spineOut = (p) => [p[0], 0.02, p[2] - spineZ(p[1])];
const ARMPIT = 1.130;
const HEIGHTS = [1.268, 1.255, 1.242, 1.228, 1.214, 1.200, 1.186, 1.173, 1.162, 1.152, 1.145, 1.139, 1.134, ARMPIT, 1.119, 1.107, 1.095, 1.083, 1.071, 1.058, 1.044, 1.028, 1.006, 0.980];
const chest = top({
  heights: HEIGHTS, gap: () => 0.0042, columns: 64, smoothing: 3, swing: 0,
  fall: (theta, y, r) => (y < 1.13 ? r : y > 1.24 && cos(theta) > 0.4 ? min(r, lerp(0.078, 0.054, smooth(1.24, 1.275, y))) : min(r, 0.2 - 0.096 * smooth(0.8, 0.97, abs(sin(theta))))),
});
// The armhole, from the collar in front to the armpit and up again behind: angle and height.
const ARM_FRONT = steps(60).map((t) => curve([[0.80, 1.268], [0.75, 1.240], [0.71, 1.212], [0.73, 1.186], [0.85, 1.162], [1.07, 1.143], [1.32, 1.133], [PI / 2, ARMPIT]], t));
const ARM_BACK = steps(60).map((t) => curve([[2.46, 1.268], [2.42, 1.215], [2.32, 1.18], [2.15, 1.150], [1.9, 1.134], [PI / 2, ARMPIT]], t));
const armAtHeight = (edge, y) => { const i = clamp(edge.findLastIndex(([, h]) => y <= h), 0, edge.length - 2); const [[a, p], [b, q]] = [edge[i], edge[i + 1]]; return lerp(a, b, clamp((p - y) / (p - q || 1))); };
const clothAt = (theta, y, out = 0) => { const p = chest.at(theta, y); const d = direction(theta); return { pos: [p[0] + d[0] * out, y, p[2] + d[2] * out], uv: [theta / (2 * PI) + 0.5, 0.002 + 0.996 * chest.v(y)], skin: chest.skinAt(p, theta) }; };
/** Several sheets as one, with one normal where they meet. */
const joinCloth = (parts, outward) => {
  const all = { pos: [], uv: [], skin: [], idx: [] };
  for (const p of parts) { const from = all.pos.length; for (const k of ["pos", "uv", "skin"]) all[k].push(...p[k]); all.idx.push(...p.idx.map((v) => v + from)); }
  return finish(all, outward);
};
const bodice = (() => {
  const high = HEIGHTS.filter((y) => y >= ARMPIT);
  const low = HEIGHTS.filter((y) => y <= ARMPIT);
  const half = (rows, thetaOf, columns = 18) => sheet(columns, rows.length - 1, (u, _, __, r) => clothAt(thetaOf(u, rows[r]), rows[r]), spineOut);
  return joinCloth([
    half(high, (u, y) => (u * 2 - 1) * armAtHeight(ARM_FRONT, y), 36), half(low, (u) => (u - 0.5) * PI, 36),
    ...[1, -1].flatMap((m) => [half(high, (u, y) => m * lerp(armAtHeight(ARM_BACK, y), PI, u)), half(low, (u) => m * lerp(PI / 2, PI, u))]),
  ], spineOut);
})();
const gold = [];
const gems = [];
/** A cord of gold on the cloth of her chest along [theta, y]. */
const along3 = (points, out, wide, { calm = 8, ...how } = {}) => {
  const cordAt = points.map(([theta, y]) => { const { pos, skin } = clothAt(theta, y, out); return { at: pos, out: unit([sin(theta), 0.15, cos(theta)]), skin }; });
  for (let pass = 0; pass < calm; pass++) for (let i = 1; i < cordAt.length - 1; i++) cordAt[i].at = mul(add(add(cordAt[i - 1].at, cordAt[i + 1].at), mul(cordAt[i].at, 2)), 0.25);
  return piping(cordAt, wide, { around: 5, ...how });
};
for (const m of [1, -1]) gold.push(along3([...ARM_FRONT, ...[...ARM_BACK].reverse().slice(1)].filter((_, i) => i % 3 === 0).map(([t, y]) => [m * t, y]), 0.0010, 0.0015));

/** Between the collar and the bow the cloth leaves a drop open, edged with gold: its middle, half its height, half its width. */
const DROP = { y: 1.1960, high: 0.0520, wide: 0.52 };
const dropAt = (a, more = 1) => { const c = cos(a); return [DROP.wide * more * sin(a) * (0.72 - 0.28 * c), DROP.y + DROP.high * more * c]; };
gold.push(along3(steps(28).map((t) => dropAt(t * 2 * PI)), 0.0010, 0.0011, { closed: true, calm: 0 }));

// ---- the corset over it: boned panels that end in a point between her breasts
const CORSET_LOW = 0.984;
const corsetTop = (theta) => { const t = abs(((theta + 3 * PI) % (2 * PI)) - PI); return 1.092 + 0.012 * exp(-((t / 0.13) ** 2)) - 0.019 * exp(-(((t - 0.52) / 0.30) ** 2)) + 0.012 * smooth(1.0, 1.7, t); };
const BONES = [0.16, 0.42, 0.74, 1.10, 1.52, 2.0, 2.55];
const boned = (theta) => { const t = abs(((theta + 3 * PI) % (2 * PI)) - PI); return BONES.reduce((s, b) => s - 0.0011 * exp(-(((t - b) / 0.035) ** 2)), 0); };
const corset = sheet(96, 9, (u, v, _, r) => {
  const theta = (u - 0.5) * 2 * PI;
  const y = r ? lerp(corsetTop(theta), CORSET_LOW, (r - 1) / 8) : corsetTop(theta) - 0.0005;
  const made = clothAt(theta, y, r ? 0.0032 + boned(theta) : -0.001);
  return { ...made, uv: [u, r ? 0.004 + 0.992 * ((r - 1) / 8) : 0.004] };
}, spineOut);
gold.push(along3(steps(72).map((u) => { const t = (u - 0.5) * 2 * PI; return [t, corsetTop(t)]; }), 0.0030, 0.0016, { closed: true, calm: 0 }));

// ---- the collar stands around her neck, white, lower under her chin; its edge waves a little, like the petals of a flower
const PETALS = 9;
/** 1 at the tip of each, 0 between two; one of the gaps is in front. */
const petal = (theta) => { const x = ((theta / (2 * PI)) * PETALS + 0.5 * PETALS + 20) % 1; return 1 - abs(2 * x - 1); };
const neckRing = measureOut(torso, [0, 1.268, spineZ(1.268)], 0.006, 0.09);
const collarAt = (theta, v, out = 0) => {
  const r = min(ringOn(neckRing, theta), 0.050) + 0.0022 + 0.0035 * (1 - smooth(0, 0.7, v)) + out;
  const tip = 0.0015 * petal(theta) * v * v, d = direction(theta), wide = r + tip * 0.42;
  return { at: [d[0] * wide, 1.2570 + tip + (0.0350 - 0.0155 * smooth(-0.2, 0.8, cos(theta))) * v - 0.004 * cos(theta) * v + 0.010 * sin(theta) ** 2 * (1 - v), spineZ(1.265) + d[2] * wide], out: unit([d[0], 0.1, d[2]]), skin: mixSkins([[[[CHEST, 1]], 1 - 0.75 * smooth(0.05, 0.6, v)], [[[NECK, 1]], 0.75 * smooth(0.05, 0.6, v) + 1e-6]]) };
};
const collarStands = standing({ bone, springs }, CHEST, NECK, PETALS * 2, (u, v) => collarAt((u - 0.5) * 2 * PI, v).at, true);
// Its petals bend it so little that light falls on it as on one round: by its own slopes the shade would break into teeth.
const ruff = sheet(PETALS * 8, 6, (u, v) => ({ pos: collarAt((u - 0.5) * 2 * PI, v).at, skin: collarStands(u, v) }), spineOut);
const collar = { ...ruff, nor: ruff.pos.map((p, i) => unit(add(mul(ruff.nor[i], 0.15), unit(spineOut(p))))) };
for (const v of [0.04]) gold.push(piping(steps(40).map((u) => collarAt((u - 0.5) * 2 * PI, v, 0.0004)), 0.0014, { closed: true, around: 5 }));

// ---- skirts
const WAIST_Y = 0.992;
const WAIST = [0, WAIST_Y, 0.034];
const waistRing = measure(WAIST, 0.007);
const BELT_COVER = 0.019;
const skirtOut = hugging(bodyPieces.flatMap((p) => p.pos), waistRing);
const skirtPoint = (theta, d, extra) => {
  const dir = direction(theta);
  // Her figure is widened down to the hips after this: below them the cloth keeps up.
  const r = skirtOut(theta, d, 0.27) + 0.010 * smooth(0.17, 0.27, d) + extra;
  return [dir[0] * r, WAIST_Y - d, axisZ(d) + dir[2] * r];
};
const CHAINS = 8;
const chainTheta = (c) => ((c + 0.5) / CHAINS) * 2 * PI;
const isBack = (c) => cos(chainTheta(c)) < 0;
const chainDrops = (c) => (isBack(c) ? [0.05, 0.2, 0.38, 0.58, 0.78] : [0.05, 0.2, 0.4]);
const chainName = (c, k) => `${isBack(c) ? "Skirt" : "SkirtFront"}_${c}_${k}`;
const follows = {};
// Her outfits hang part of their hems from these, which turn with her thigh at the crease of the hip.
for (const [s, x] of [["L", 0.068], ["R", -0.068]]) follows[bone(`Lap_${s}`, HIPS, [x, 0.925, 0.075])] = [`J_Bip_${s}_UpperLeg`, 0.80];
// The back hangs from her hips down to the seat and folds there, away from her. The pet turns a bone with one of these names back by half of
// what the thigh of its side is lifted, so that two of them, one in the other, make a whole turn.
const SEAT = 0.19;
for (const names of [["Skirt_0_0", "Skirt_1_0"], ["Skirt_7_0", "Skirt_6_0"]]) names.forEach((name, k) => bone(name, k ? names[0] : HIPS, [names[0] === "Skirt_0_0" ? 0.07 : -0.07, WAIST_Y - SEAT, -0.075]));
// Seated, her lap is covered to the knees: this pair of bones carries the front of the skirt along the thigh and leaves it hanging. The outer one
// turns with the thigh and the pet turns the inner one back, for its name: in full when the thigh is level, and what is left is a way of the length
// between them; less at a step, and what is left turns the cloth at the crease of the hip as her knee takes it along.
const OVER_KNEE = [0, -0.190 - LOWERED, -0.096];
const overKnee = {};
for (const [s, x] of [["L", 0.068], ["R", -0.068]]) {
  const crease = [x, 0.925, 0.075];
  follows[bone(`LapOver_${s}`, HIPS, crease)] = [`J_Bip_${s}_UpperLeg`, 1];
  overKnee[s] = bone(`J_Sec_${s}_SkirtFront_01`, `LapOver_${s}`, add(crease, OVER_KNEE));
}
for (let c = 0; c < CHAINS; c++) {
  const left = chainTheta(c) < PI;
  // The front chains hang whole from what goes over her knees.
  const root = isBack(c) ? HIPS : overKnee[left ? "L" : "R"];
  chainDrops(c).forEach((d, k) => bone(chainName(c, k), isBack(c) && k === 1 ? (left ? "Skirt_1_0" : "Skirt_6_0") : k ? chainName(c, k - 1) : root, skirtPoint(chainTheta(c), d, 0.01)));
  const swinging = chainDrops(c).map((_, k) => k).slice(isBack(c) ? 1 : 0);
  springs.push({
    name: "Skirt",
    colliderGroups: ["legs"],
    joints: swinging.map((k, i, all) => (i === all.length - 1 ? { node: chainName(c, k) } : {
      node: chainName(c, k), hitRadius: isBack(c) && k > 1 ? 0.055 : 0.02, ...HANGING,
    })),
  });
}
const heldAt = new Map();
/** The skin of the corset at a place on the waist: the belt has it, and all that begins under the belt. */
function beltSkin(p, theta) {
  const key = `${round(theta * 40)} ${round(p[1] * 200)}`;
  if (!heldAt.has(key)) heldAt.set(key, skinFrom(torso, p, 8));
  return heldAt.get(key);
}
function skirtSkin(theta, d, lap = true) {
  const x = (((theta / (2 * PI)) * CHAINS - 0.5) % CHAINS + CHAINS) % CHAINS;
  const f = smooth(0, 1, x % 1);
  // What the belt covers stays with it.
  const held = beltSkin(skirtPoint(theta, min(d, 0.02), 0), theta);
  const along = (c) => {
    const drops = chainDrops(c);
    if (d < drops[0]) return [[chainName(c, 0), 1]];
    const last = drops.length - 2;
    const k = min(last, drops.findLastIndex((x0) => d >= x0));
    const s = (d - drops[k]) / (drops[k + 1] - drops[k]);
    const next = k < last ? smooth(0.5, 1, s) * 0.5 : 0;
    const prev = k > 0 ? (1 - smooth(0, 0.5, s)) * 0.5 : 0;
    return [[chainName(c, k), 1 - next - prev], ...(next ? [[chainName(c, k + 1), next]] : []), ...(prev ? [[chainName(c, k - 1), prev]] : [])];
  };
  const free = smooth(0.02, 0.115, d);
  const swings = mixSkins([[held, 1 - free + 1e-6], [along(floor(x) % CHAINS), (1 - f) * free], [along((floor(x) + 1) % CHAINS), f * free]]);
  const front = lap ? smooth(-0.80, 0, cos(theta)) : 0;
  if (!front) return swings;
  const carried = min(1, max(0, d - 0.045) / 0.16);
  const hips = smooth(0.03, 0.07, d);
  const over = mixSkins([[held, (1 - carried) * (1 - hips) + 1e-6], [[[HIPS, 1]], (1 - carried) * hips], [swings, carried]]);
  return front === 1 ? over : mixSkins([[over, front], [swings, 1 - front]]);
}
const fromAxis = (p) => [p[0], 0, p[2]];
// Knife pleats of uneven width: each one rises slowly and drops sharply behind the next.
const PLEATS = 24;
const pleatEdges = (() => {
  const widths = Array.from({ length: PLEATS }, () => 0.75 + random() * 0.5);
  const total = widths.reduce((a, b) => a + b, 0);
  return widths.reduce((edges, w) => [...edges, edges.at(-1) + w / total], [0]);
})();
const pleatDrop = Array.from({ length: PLEATS }, () => (random() - 0.5) * 0.007);
const pleatDeep = Array.from({ length: PLEATS }, () => 0.65 + random() * 0.7);
const pleatAt = (u) => {
  const x = ((u % 1) + 1) % 1;
  const k = max(0, pleatEdges.findLastIndex((e) => x >= e));
  return [min(k, PLEATS - 1), (x - pleatEdges[k]) / (pleatEdges[k + 1] - pleatEdges[k])];
};
const pleat = (u) => { const [, f] = pleatAt(u); return f < 0.8 ? f / 0.8 : 1 - (f - 0.8) / 0.2; };
const ring = (columns, rows, length, extra, wave) => sheet(columns, rows, (u, v) => {
  const theta = (u + 0.5) * 2 * PI;
  const d = v * length(theta, u);
  return { pos: skirtPoint(theta, d, extra(d) + wave(u, v, d)), skin: skirtSkin(theta, d) };
}, fromAxis);
// The hem is higher in front, and goes up and down in slow waves that never repeat.
const skirtLength = (theta) => 0.303 + 0.008 * sin(theta - 0.25) - 0.033 * cos(theta) + 0.030 * max(0, cos(theta)) + 0.0035 * sin(theta * 5 + 0.6) + 0.0025 * sin(theta * 8 + 2);
const pleatedLength = (theta, u) => {
  const [k, f] = pleatAt(u);
  return skirtLength(theta) + lerp(pleatDrop[k], pleatDrop[(k + 1) % PLEATS], smooth(0.75, 1, f));
};
// Under it a petticoat of lace in soft round waves.
const WAVES = 22;
const frillSkirt = ring(160, 7, (theta) => skirtLength(theta) + 0.036, (d) => -0.0022 * smooth(BELT_COVER, 0.05, d), (u, v, d) => 0.024 * d * sin(u * 2 * PI * WAVES) * v ** 1.5);
// The hem turns inwards and goes up again, so the cloth has an inside where the pleats open.
const HEM = [[1, 0.0004], [0.94, 0.0004], [0.84, 0.0004]];
const WHITE_ROWS = 10;
const whiteSkirt = sheet(PLEATS * 5, WHITE_ROWS + HEM.length - 1, (u, x) => {
  const row = round(x * (WHITE_ROWS + HEM.length - 1));
  const [v, inside] = row < WHITE_ROWS ? [(row / WHITE_ROWS) ** 1.25, 0] : HEM[row - WHITE_ROWS];
  const theta = (u + 0.5) * 2 * PI;
  const d = v * pleatedLength(theta, u);
  const fold = (0.0050 * smooth(BELT_COVER, 0.028, d) + 0.036 * max(0, d - BELT_COVER)) * pleat(u) * pleatDeep[pleatAt(u)[0]];
  return { pos: skirtPoint(theta, d, 0.001 + 0.003 * smooth(BELT_COVER, 0.09, d) + fold - inside), uv: [u, 0.004 + v * 0.992], skin: skirtSkin(theta, d) };
}, fromAxis);

// The long back panel, open at the front: white outside, indigo lining. The two share one surface, each seen from its own side,
// so no gap shows along the cut edge.
const TAIL = 1.02;
const TAIL_GAP = 0.016;
const TAIL_FOLDS = 6;
/** `u` across, `v` from the waist to the hem; the hem is cut in one long curve with round corners. */
const tailPoint = (u, v, extra) => {
  const x = abs(u - 0.5) * 2;
  const corner = 1 - 0.30 * smooth(0.80, 1, x) ** 2 - 0.13 * smooth(0.35, 1, x);
  const theta = PI + (u - 0.5) * 2 * lerp(TAIL, TAIL * 0.86, v);
  const d = 0.012 + v * 0.735 * corner;
  return { theta, d, pos: skirtPoint(theta, d, 0.0022 + TAIL_GAP * smooth(BELT_COVER, 0.06, d) + extra + max(0, d - BELT_COVER) * (0.075 + 0.09 * smooth(0.3, 0.75, d) + 0.034 * cos((u - 0.5) * 2 * PI * TAIL_FOLDS))) };
};
// Seated, the tail lies behind her on the seat, wider than she is: its two sides stand up along these lines, behind her back.
const FOLD = 0.42;
const wings = [1, -1].map((side) => {
  const s = side > 0 ? "L" : "R";
  const on = (off, d) => skirtPoint(PI - side * off, d, 0.02 + max(0, d - BELT_COVER) * 0.12);
  // Their own x axis lies on the line, because the pet turns a bone about that axis.
  const line = mul(unit(sub(on(FOLD, 0.2), on(FOLD, 0.72))), side);
  const turn = [...cross([1, 0, 0], line), 1 + line[0]].map((x, _, q) => x / hypot(...q));
  const fold = bone(`J_Sec_${s}_SkirtSide_01`, side > 0 ? "Skirt_1_0" : "Skirt_6_0", on(FOLD, 0.2));
  bones.get(fold).turn = turn;
  const drops = [0.24, 0.40, 0.58, 0.76];
  const names = drops.map((d, k) => bone(`Tail_${s}_${k}`, k ? `Tail_${s}_${k - 1}` : fold, on(0.78, d)));
  springs.push({ name: "Skirt", colliderGroups: ["legs"], joints: names.map((node, k) => (k === names.length - 1 ? { node } : { node, hitRadius: k ? 0.055 : 0.02, ...HANGING })) });
  return (d) => { const k = min(names.length - 2, max(0, drops.findLastIndex((at) => d >= at))); const t = min(1, max(0, (d - drops[k]) / (drops[k + 1] - drops[k]))); const next = k < names.length - 2 ? 0.5 * smooth(0.5, 1, t) : 0; const before = k ? 0.5 * (1 - smooth(0, 0.5, t)) : 0; return [[names[k], 1 - next - before], ...(next ? [[names[k + 1], next]] : []), ...(before ? [[names[k - 1], before]] : [])]; };
});
const tailSkin = (theta, d) => {
  const much = smooth(FOLD - 0.13, FOLD + 0.13, abs(theta - PI)) * smooth(0.15, 0.24, d);
  const own = skirtSkin(theta, d, false);
  return much ? mixSkins([[own, 1 - much + 1e-6], [wings[theta < PI ? 0 : 1](d), much]]) : own;
};
const tailSheet = (extra, outward) => sheet(60, 16, (u, v) => {
  const { theta, d, pos } = tailPoint(u, v, extra);
  return { pos, uv: [u, v], skin: tailSkin(theta, d) };
}, outward);
const tailOuter = tailSheet(0.0002, fromAxis);
const tailInner = tailSheet(-0.0002, (p) => mul(fromAxis(p), -1));
gold.push(piping([...steps(16).map((v) => [0, 0.04 + 0.96 * v]), ...steps(60).slice(1).map((u) => [u, 1]), ...steps(16).slice(1).map((v) => [1, 1 - 0.96 * v])].map(([u, v]) => { const p = tailPoint(u, v, 0); return { at: p.pos, out: direction(p.theta), skin: tailSkin(p.theta, p.d) }; }), 0.0024, { around: 4 }));

// The belt is a closed band: both edges roll back into the corset, and it covers the seam of the skirts.
const beltAt = (y) => (y < WAIST_Y ? waistRing : measure([0, y, 0.034], 0.0075));
const BELT = [[1.016, -0.003], [1.016, 0.0052], [1.012, 0.0064], [0.998, 0.0072], [0.984, 0.0094], [0.977, 0.0118], [0.974, 0.0120], [0.974, 0.001]].map(([y, out]) => ({ y, out, ring: beltAt(y) }));
const belt = sheet(64, BELT.length - 1, (u, v) => {
  const row = BELT[round(v * (BELT.length - 1))];
  const theta = (u + 0.5) * 2 * PI;
  const r = ringAt(row.ring, theta) + row.out;
  const p = [direction(theta)[0] * r, row.y, 0.034 + direction(theta)[2] * r];
  return { pos: p, uv: [u, [0.02, 0.05, 0.12, 0.4, 0.75, 0.9, 0.96, 0.98][round(v * (BELT.length - 1))]], skin: beltSkin(p, theta) };
}, (p) => [p[0], 0, p[2] - 0.034]);
const beltPoint = (theta, y, out) => { const ring = ringAt(beltAt(y), theta); const d = direction(theta); const p = [d[0] * (ring + out), y, 0.034 + d[2] * (ring + out)]; return { at: p, out: d, skin: beltSkin(p, theta) }; };
for (const [k, wide] of [[1, 0.0021], [5, 0.0023]]) { const { y, out } = BELT[k]; gold.push(piping(steps(56).map((u) => beltPoint(u * 2 * PI % (2 * PI), y, out)), wide, { closed: true, around: 5 })); }

// Where each small part is in its picture.
const SMALL = { ...RIBBON, petal: [0, 0.5, 0.25, 1], inner: [0.25, 0.5, 0.5, 1], leaf: [0.5, 0.5, 0.75, 1] };

// ---- detached sleeves: closed tubes around the arm that open into bells
const cloth = pieces(partOf(B, /Shoes/));
const FLUTES = 6;
const GATHERS = 18;
const SLEEVE = { top: 0.158, cuff: 0.208, hem: 0.532 };
const arms = Object.fromEntries(["L", "R"].map((s) => [s, bodyPieces.find((p) => p.y[0] > 1.1 && p.pos.length > 400 && (s === "L" ? p.x[0] > 0 : p.x[1] < 0))]));
const bareArm = measured([...arms.L.pos, ...arms.R.pos]);
function sleeve(s) {
  const x0 = s === "L" ? 1 : -1;
  const arm = arms[s];
  // Centre, radius and mean skin of the arm at each distance from the body.
  const slice = (out) => {
    const near = arm.pos.map((p, i) => [abs(abs(p[0]) - out), i]).sort((a, b) => a[0] - b[0]).slice(0, 26).map(([, i]) => i);
    const middle = [1, 2].map((k) => (min(...near.map((i) => arm.pos[i][k])) + max(...near.map((i) => arm.pos[i][k]))) / 2);
    return { middle, radius: max(...near.map((i) => hypot(arm.pos[i][1] - middle[0], arm.pos[i][2] - middle[1]))), skin: mixSkins(near.map((i) => [arm.skin[i], 1])) };
  };
  const row = (v) => {
    const out = SLEEVE.top + (SLEEVE.hem - SLEEVE.top) * v;
    const { middle, radius, skin } = slice(out);
    const fitted = radius + 0.0065;
    // A small puff under the band, close to her arm down to the elbow, and from there it opens.
    const loose = 0.0375 + 0.0018 * smooth(0.206, 0.226, out) * smooth(0.275, 0.232, out) + 0.0585 * smooth(0.345, SLEEVE.hem, out) ** 1.05;
    // Loose cloth bends over a wider stretch than the elbow, so it does not crease into itself.
    const loosely = smooth(0.25, 0.29, out);
    const around = [-0.055, -0.03, 0.03, 0.055].map((x) => [slice(out + x).skin, loosely]);
    return { out, middle, loosely, skin: mixSkins([[skin, 1], ...around.filter(([, w]) => w)]), r: lerp(fitted, max(loose, fitted), smooth(SLEEVE.cuff, 0.25, out)), open: smooth(0.25, SLEEVE.hem, out) };
  };
  const ROWS = 52;
  const profile = Array.from({ length: ROWS + 1 }, (_, i) => row(i / ROWS));
  // The bell is cloth: threads around the mouth of it, each next to the other, that hang from her forearm (`springs.blood` ties them together).
  const THREADS = 8, FALLS = [0.375, 0.455, 0.545];
  for (let k = 0; k < THREADS; k += 1) {
    const a = (k / THREADS) * 2 * PI;
    FALLS.forEach((out, j) => {
      const { middle, r } = profile[min(ROWS, round(((out - SLEEVE.top) / (SLEEVE.hem - SLEEVE.top)) * ROWS))];
      bone(`Sleeve_${s}_${k}_${j}`, j ? `Sleeve_${s}_${k}_${j - 1}` : `J_Bip_${s}_LowerArm`, [x0 * out, middle[0] + cos(a) * r, middle[1] + sin(a) * r]);
    });
    springs.push({ name: `Sleeve_${s}`, colliderGroups: [`arm_${s}`], joints: FALLS.map((_, j) => (j === 2 ? { node: `Sleeve_${s}_${k}_2` } : { node: `Sleeve_${s}_${k}_${j}`, hitRadius: j ? 0.012 : 0.019, stiffness: j ? 0.35 : 0.8, gravityPower: 1.1, gravityDir: [0, -1, 0], dragForce: 0.32 })) });
  }
  /** What the threads on both sides of an angle do to a point so far out. */
  const threads = (a, out) => {
    const at = ((a / (2 * PI)) * THREADS + THREADS) % THREADS, k = floor(at) % THREADS, f = at - floor(at), low = smooth(0.435, 0.475, out);
    return [[k, 1 - f], [(k + 1) % THREADS, f]].flatMap(([i, w]) => [[`Sleeve_${s}_${i}_0`, w * (1 - low)], [`Sleeve_${s}_${i}_1`, w * low]]).filter(([, w]) => w > 0.001);
  };
  const tube = (from, inset, inward) => sheet(from ? 36 : 72, ROWS - from + (from ? 0 : 1), (u, v) => {
    // The first ring of the outer tube is the rolled edge, tucked against the arm.
    const index = from ? from + round(v * (ROWS - from)) : max(0, round(v * (ROWS + 1)) - 1);
    const lip = !from && v === 0;
    const { out, middle, skin, loosely, r, open } = profile[index];
    const a = u * 2 * PI;
    // Gathers where the cuff holds it, six broad folds where it opens.
    const flute = 0.0085 * open ** 1.7 * cos(a * FLUTES) + 0.0022 * smooth(SLEEVE.cuff, 0.222, out) * (1 - smooth(0.24, 0.34, out)) * cos(a * GATHERS);
    const radius = (lip ? r - 0.0075 : r + flute + smooth(0.25, 0.28, out) * elbowFolds(a, out, 0.0030) * smooth(0.43, 0.37, out)) - inset * lerp(1, 0.4, smooth(ROWS * 0.6, ROWS * 0.8, index)); // wide at the elbow, where it bends
    const p = [x0 * out, middle[0] + cos(a) * radius, middle[1] + sin(a) * radius];
    const free = smooth(0.37, 0.42, out);
    const own = mixSkins([[skinFrom(arm, p, 8), lerp(0.4, 0.1, loosely)], [skin, lerp(0.6, 0.9, loosely)]]);
    return { pos: p, uv: [u, 0.002 + 0.996 * (index / ROWS)], skin: mixSkins([[own, 1 - free], [threads(a, out), free]]) };
  }, (p) => mul([0, p[1] - profile[ROWS / 2].middle[0], p[2] - profile[ROWS / 2].middle[1]], inward ? -1 : 1));
  // The inside is shallow: not far from the mouth the lining closes around her arm. When she folds it, her upper arm and her hair are where the bell
  // would be, and this keeps them out of sight.
  const rowAt = (out) => profile[round(((out - SLEEVE.top) / (SLEEVE.hem - SLEEVE.top)) * ROWS)];
  const MOUTH = 0.526, THROAT = 0.466, wide = rowAt(MOUTH), tight = rowAt(THROAT);
  const closing = sheet(36, 5, (u, v) => {
    const a = u * 2 * PI, out = lerp(THROAT, MOUTH, v ** 1.6), radius = lerp(0.014, wide.r - 0.0035 + 0.0085 * wide.open ** 1.7 * cos(a * FLUTES), v);
    const middle = [0, 1].map((k) => lerp(tight.middle[k], wide.middle[k], v)), hangs = smooth(0.1, 0.8, v);
    return { pos: [x0 * out, middle[0] + cos(a) * radius, middle[1] + sin(a) * radius], uv: [u, 0.30 + 0.25 * v], skin: mixSkins([[tight.skin, 1 - hangs + 1e-6], [threads(a, out), hangs + 1e-6]]) };
  }, () => [x0, 0, 0]);
  // From the hem hangs a thin veil in small waves; it moves with it.
  const last = profile[ROWS];
  const veil = sheet(96, 3, (u, v) => {
    const a = u * 2 * PI;
    const out = last.out - 0.0008 + 0.031 * v;
    const radius = last.r + 0.0085 * cos(a * FLUTES) - 0.0016 + 0.009 * v + 0.0042 * v * cos(a * 24);
    const p = [x0 * out, last.middle[0] + cos(a) * radius, last.middle[1] + sin(a) * radius];
    return { pos: p, skin: threads(a, out) };
  }, (p) => [0, p[1] - last.middle[0], p[2] - last.middle[1]]);
  // The band that holds the sleeve is edged with gold.
  const ringOfGold = (index, more, wide) => piping(steps(32).map((u) => { const { out, middle, r, skin } = profile[index]; const a = u * 2 * PI; const p = [x0 * out, middle[0] + cos(a) * (r + more), middle[1] + sin(a) * (r + more)]; return { at: p, out: [0, cos(a), sin(a)], skin: mixSkins([[skinFrom(arm, p, 8), 0.4], [skin, 0.6]]) }; }), wide, { closed: true, around: 5 });
  const cuffRow = round(((SLEEVE.cuff - SLEEVE.top) / (SLEEVE.hem - SLEEVE.top)) * ROWS);
  gold.push(ringOfGold(0, 0.0005, 0.0019), ringOfGold(cuffRow, 0.0008, 0.0019));
  {
    const { out, middle, r, skin } = profile[round(cuffRow / 2)];
    const way = unit([0, 0.94, 0.34]);
    const centre = [x0 * out, middle[0] + way[1] * (r + 0.001), middle[1] + way[2] * (r + 0.001)];
    gold.push(...setting(centre, way, [x0, 0, 0], 0.0066, 0.0084, 0.0015, skin, { beads: 4, bead: 0.0019 }));
    gems.push(gem(centre, way, [x0, 0, 0], 0.0062, 0.0080, 0.0048, skin, SMALL.gem, 14, 3));
  }
  // The arm goes into the dark of the sleeve: all dark where it meets the lining, or it would end like a stump, then a shade with a clean edge that ends before the wrist.
  const shadow = sheet(20, 6, (u, v) => {
    const a = u * 2 * PI, out = lerp(THROAT - 0.006, 0.516, v), { middle, skin } = slice(out), r = bareArm.radius(out, a) + 0.0014;
    return { pos: [x0 * out, middle[0] + cos(a) * r, middle[1] + sin(a) * r], uv: [u, v], skin };
  }, (p) => [0, p[1] - tight.middle[0], p[2] - tight.middle[1]]);
  // The lining only goes as deep as it is seen: at the elbow it would show through the folds.
  return { outer: tube(0, 0, false), lining: tube(round(((0.445 - SLEEVE.top) / (SLEEVE.hem - SLEEVE.top)) * ROWS), 0.0055, true), closing, veil, shadow };
}
const sleeves = ["L", "R"].map(sleeve);

// ---- boots: official shoes plus a shaft taken from the lower leg
const SHOES = [0.49, 0, 0.64, 0.13];
// Shorter and narrower than the official pair, on a sole half as high that leaves the ground between heel and ball.
const last = ([x, y, z]) => {
  const side = sign(x) * 0.0685;
  const low = 1 - smooth(0.105, 0.135, y);
  const arch = 0.007 * smooth(-0.022, -0.008, z) * smooth(0.050, 0.020, z) * smooth(0.02, 0, y);
  return [side + (x - side) * lerp(0.94, 0.88, low), (y < 0.05 ? 0.5 * y : lerp(0.025, 0.12, min(1, (y - 0.05) / 0.07)) + max(0, y - 0.12)) + arch, -0.030 + (z + 0.030) * lerp(0.92, 0.81, low)];
};
const shoes = cloth.filter((p) => p.u[0] >= 0.5 && p.v[1] < 0.125).map((p) => crop({ ...p, pos: p.pos.map(last) }, SHOES));
const SHAFT_TOP = 0.36;
const SHAFT_ROOM = (y) => 0.0045 + 0.0085 * smooth(0.22, 0.35, y) + 0.008 * (1 - smooth(0.12, 0.17, y));
const shafts = bodyPieces.filter((p) => p.y[1] > 0.7 && p.y[0] < 0.2 && p.y[0] > 0.1).flatMap((leg) => {
  const cutLeg = subset(leg, (tri) => tri.every((v) => leg.pos[v][1] < SHAFT_TOP));
  const [u0, u1] = leg.x[1] > 0.05 ? [leg.u[1], leg.u[0]] : leg.u;
  const foot = min(...cutLeg.pos.map((p) => p[1]));
  const wall = (part, inset) => {
    const pushed = push(part, (p) => SHAFT_ROOM(p[1]) - inset);
    // The cuff comes down over the opening of the shoe.
    return crop({ ...pushed, pos: pushed.pos.map(([x, y, z]) => [x, y - 0.012 * (1 - smooth(foot, foot + 0.03, y)), z]) }, [u0, 0.905, u1, 1]);
  };
  const inner = wall(subset(cutLeg, (tri) => tri.some((v) => cutLeg.pos[v][1] > SHAFT_TOP - 0.06)), 0.0003);
  return [wall(cutLeg, 0), { ...inner, nor: inner.nor.map((n) => mul(n, -1)), idx: inner.idx.flatMap((_, i, all) => (i % 3 ? [] : [all[i], all[i + 2], all[i + 1]])) }];
});

for (const shaft of shafts.filter((_, i) => i % 2 === 0)) gold.push(piping(steps(60).map((t) => {
  const x = t * 0.998 + 0.001;
  const V = [[0, 84], [0.488, 80], [0.645, 60], [0.75, 120], [0.855, 60], [0.94, 80], [1, 84]];
  const k = min(V.length - 2, max(0, V.findLastIndex(([a]) => x >= a)));
  return onPart(shaft, [x, lerp(V[k][1], V[k + 1][1], (x - V[k][0]) / (V[k + 1][0] - V[k][0])) / 512]);
}), 0.0019));

// ---- bows, brooch, flower
const inBox = ([u0, v0, u1, v1], u, v) => [lerp(u0, u1, 0.02 + u * 0.96), lerp(v0, v1, 0.02 + v * 0.96)];
const small = [];
const petals = [];
/** One of her bows with its cords of gold; `bright` takes the cords. */
/** The ends of a bow swing by themselves. */
const ends = (name, parent) => (side, points) => looseEnd({ bone, springs }, `${name}${side > 0 ? "L" : "R"}`, parent, points);
/** So do its loops (`swingingBow`). */
const loops = (name, parent, skin, front) => swingingBow({ bone, springs }, name, parent, skin, front).loops;
const addBow = (options, bright = gold) => { const { cloth, cords } = softBow({ boxes: SMALL, ...options }); small.push(...cloth); bright.push(...cords); };
{
  const y = 1.142;
  const skin = [[CHEST, 1]];
  const normal = unit([0, 0.34, 1]);
  const up = [0, 1, 0];
  const centre = add(clothAt(0, y).pos, mul(normal, 0.003));
  addBow({ centre, normal, up, size: 0.068, skin, tails: 1.15, spread: 0.46, piped: 0.0011, knot: false, rest: (p) => lie(p, 0.0135), ...swingingBow({ bone, springs }, "Trim_Chest", CHEST, skin, normal) });
  const [goldFrom, gemsFrom, smallFrom] = [gold.length, gems.length, small.length];
  const heart = add(centre, mul(normal, 0.0125));
  gold.push(...setting(heart, normal, up, 0.0118, 0.0138, 0.0021, skin, { beads: 12, bead: 0.0017 }));
  gems.push(gem(heart, normal, up, 0.0110, 0.0130, 0.0078, skin, SMALL.gem));
  small.push(gem(add(heart, mul(normal, -0.004)), normal, up, 0.0125, 0.0145, 0.003, skin, SMALL.knot));
  const low = add(heart, mul(cross(normal, unit(cross(up, normal))), -0.0175));
  // The crystal under the brooch hangs from its ring.
  const foot = add(low, mul(up, -0.010));
  const dangles = swing({ bone, springs }, "Trim_ChestDrop", CHEST, [low, foot], "charm", { walls: [[foot, normal]], hung: y });
  gems.push(pendant(low, normal, up, 0.0042, 0.0165, dangles(skin), SMALL.drop));
  gold.push(gem(low, normal, up, 0.0022, 0.0022, 0.002, skin, undefined, 8, 2));
  for (const p of [...gold.slice(goldFrom), ...gems.slice(gemsFrom), ...small.slice(smallFrom)]) p.hung = y;
  // Buttons down the front.
  for (const h of [1.112]) { const { pos, skin: own } = clothAt(0, h, 0.0004); gold.push(gem(pos, [0, 0, 1], up, 0.0034, 0.0034, 0.0022, own, undefined, 12, 3)); }

  const hips = [[HIPS, 1]];
  addBow({ centre: [0, 0.998, 0.034 - ringAt(BELT[3].ring, PI) - 0.010], normal: [0, 0, -1], up, size: 0.118, skin: hips, tails: 1.35, spread: 0.40, piped: 0.0015, rise: 0.06, hang: ends("Ribbon_Belt", HIPS), loops: loops("Trim_Belt", HIPS, hips, [0, 0, -1]) });
  // The clasp: a gem in a plate with a crystal of snow behind it.
  const { at: buckle } = beltPoint(0, 0.995, 0.0098);
  const front = [0, 0, 1];
  for (let k = 0; k < 6; k++) { const a = (k * PI) / 3; const way = [sin(a), cos(a), 0]; gold.push(piping([0.010, 0.021, 0.0265].map((d, i) => ({ at: add(buckle, add(mul(way, d), [0, 0, -0.001])), out: front, skin: hips, size: [1, 0.9, 0.15][i] })), 0.0019, { around: 5 })); for (const m of [1, -1]) { const b = a + m * 1.05; gold.push(piping([[0, 0.8], [0.0075, 0.1]].map(([d, size]) => ({ at: add(buckle, add(add(mul(way, 0.0165), [sin(b) * d, cos(b) * d, 0]), [0, 0, -0.001])), out: front, skin: hips, size })), 0.0016, { around: 5 })); } }
  gold.push(...setting(buckle, front, up, 0.0118, 0.0136, 0.0022, hips, { beads: 0 }));
  gems.push(gem(buckle, front, up, 0.0110, 0.0128, 0.0070, hips, SMALL.gem));
  for (let k = 1; k < 16; k++) { const theta = 0.12 + (k / 16) * (2 * PI - 0.24); if (abs(theta - PI) < 0.35) continue; const p = beltPoint(theta, 0.996, 0.0072); gold.push(gem(p.at, p.out, up, 0.0036, 0.0058, 0.0020, p.skin, undefined, 4, 2)); }
}
// How far the hair reaches from a point along a direction, so that ornaments sit on top of it.
const hairPoints = [...locks.curtain, ...locks.front, ...locks.back].flatMap((h) => h.pos);
const hairGold = [];
const snow = [];
const hairGems = [];
const reachOf = (from, normal, width = 0.02) => max(...hairPoints.map((p) => {
  const q = sub(p, from);
  const along = dot(q, normal);
  return along > 0 && hypot(...sub(q, mul(normal, along))) < width ? along : 0;
}));

// A three-strand plait along a list of { at, out, width } points.
function plait(path, turns, skinOf) {
  const point = (t) => {
    const x = clamp(t) * (path.length - 1);
    const i = min(floor(x), path.length - 2);
    const f = x - i;
    const [a, b, c, d] = [path[max(0, i - 1)], path[i], path[i + 1], path[min(path.length - 1, i + 2)]];
    const curve = (p0, p1, p2, p3) => 0.5 * (2 * p1 + (p2 - p0) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f + (3 * p1 - p0 - 3 * p2 + p3) * f ** 3);
    return { at: [0, 1, 2].map((k) => curve(a.at[k], b.at[k], c.at[k], d.at[k])), out: unit([0, 1, 2].map((k) => lerp(b.out[k], c.out[k], f))), width: lerp(b.width, c.width, f) };
  };
  return [0, 1, 2].map((strand) => {
    const centre = (t) => {
      const p = point(t);
      const along = unit(sub(point(min(1, t + 0.01)).at, point(max(0, t - 0.01)).at));
      const side = unit(cross(p.out, along));
      const a = (t * turns + strand / 3) * 2 * PI;
      return { ...p, side, spot: add(p.at, add(mul(side, sin(a) * p.width * 0.52), mul(p.out, sin(2 * a) * p.width * 0.26))) };
    };
    const middle = [];
    return sheet(5, round(turns * 8), (u, v) => {
      const c = centre(v);
      const along = unit(sub(centre(min(1, v + 0.004)).spot, centre(max(0, v - 0.004)).spot));
      const side = unit(cross(c.out, along));
      const up = cross(along, side);
      const a = u * 2 * PI;
      middle.push(c.spot);
      const thick = c.width * 0.42;
      return { pos: add(c.spot, add(mul(side, cos(a) * thick), mul(up, sin(a) * thick * 0.72))), uv: [u, (v * turns * 0.5 + strand / 3) % 1], skin: skinOf(c.at) };
    }, (p, i) => sub(p, middle[i]));
  });
}
const plaits = [];
{
  const crown = add(at(HEAD), [0, 0.108, -0.015]);
  const knot = (() => { const out = unit([0, 0.05, -1]); return { out, at: add(crown, mul(out, reachOf(crown, out, 0.03) + 0.004)), width: 0.012 }; })();
  // One long plait hangs from the bow over the long hair.
  const hang = [knot, ...[0.05, 0.11, 0.17, 0.23, 0.29, 0.35, 0.40].map((drop, i) => {
    const y = knot.at[1] - drop;
    const from = [0, y, -0.06];
    return { out: unit([0, 0.05, -1]), at: [0, y, -0.06 - max(reachOf(from, [0, 0, -1], 0.022), 0.05) - 0.008], width: 0.0158 - 0.0009 * i };
  })];
  plaits.push(...plait(hang, 8, locks.hangs));
  const end = hang.at(-1);
  const tip = Array.from({ length: 5 }, (_, i) => ({ out: end.out, at: add(end.at, [0, -0.016 * i, -0.001 * i]), width: [0.010, 0.015, 0.014, 0.009, 0.002][i] }));
  plaits.push(...plait(tip, 0.5, locks.hangs));
  const normal = [0, 0.05, -1];
  const up = [0, 1, 0];
  addBow({ centre: add(knot.at, mul(knot.out, 0.010)), normal, up, size: 0.088, skin: [[HEAD, 1]], tails: 2.1, spread: 0.55, piped: 0.0013, rise: 0.16, rest: ([x, y, z]) => [x, y, z - 0.10 * max(0, knot.at[1] - y)], hang: ends("Ribbon_Bow", HEAD), loops: loops("Bow_Head", HEAD, [[HEAD, 1]], normal) });
  addBow({ centre: add(end.at, [0, 0.004, -0.012]), normal, up, size: 0.034, skin: locks.hangs(end.at), tails: 1.5, spread: 0.5, piped: 0.0008 }, hairGold);
}
// One large crystal of snow in pale gold on her left temple, opposite the flower: few thick arms, so that it reads from afar.
{
  const [theta, y, size] = [0.84, 0.092, 0.0215];
  const from = add(at(HEAD), [0, y, 0]);
  const normal = unit([sin(theta), 0.22, cos(theta)]);
  const centre = add(from, mul(normal, reachOf(from, normal, 0.016) + 0.0026));
  const side = unit(cross([0, 1, 0], normal));
  const up = cross(normal, side);
  const skin = [[HEAD, 1]];
  const spoke = (a, d) => add(mul(side, sin(a) * d * size), mul(up, cos(a) * d * size));
  for (let k = 0; k < 6; k++) {
    const a = (k * PI) / 3 + 0.12;
    snow.push(piping([[0.1, 1], [0.7, 1], [1, 0.5]].map(([d, w]) => ({ at: add(centre, spoke(a, d)), out: normal, skin, size: w })), size * 0.105, { around: 5 }));
    for (const m of [1, -1]) snow.push(piping([[0, 1], [1, 0.5]].map(([t, w]) => ({ at: add(add(centre, spoke(a, 0.52)), spoke(a + m * 1.0, 0.33 * t)), out: normal, skin, size: w })), size * 0.09, { around: 5 }));
  }
  snow.push(...setting(centre, normal, up, size * 0.27, size * 0.27, size * 0.07, skin, { sides: 16, around: 4 }));
  hairGems.push(gem(centre, normal, up, size * 0.25, size * 0.25, size * 0.2, skin, SMALL.gem, 14, 3));
}
{
  const centre = add(at(HEAD), [0, 0.095, 0.01]);
  const normal = unit([-0.84, 0.42, 0.33]);
  const origin = add(centre, mul(normal, reachOf(centre, normal, 0.022)));
  const side = unit(cross([0, 1, 0], normal));
  const up = cross(normal, side);
  const petal = (angle, length, width, lift, curl, box, from, where = origin) => sheet(4, 7, (u, v) => {
    const across = (u - 0.5) * 2;
    const half = width * sin(PI * v ** 0.72 * 0.97 + 0.02) ** 0.85;
    const out = from + v * length;
    const x = out * cos(angle) - across * half * sin(angle);
    const y = out * sin(angle) + across * half * cos(angle);
    const height = lift * v - curl * v * v + 0.7 * half * across * across * v;
    return {
      pos: add(where, add(add(mul(side, x), mul(up, y)), mul(normal, height + 0.002))),
      uv: inBox(box, 0.5 + (across * half) / (width * 2.1), v),
      skin: [[HEAD, 1]],
    };
  }, () => normal);
  addBow({ centre: add(origin, mul(normal, -0.002)), normal, up: [0, 1, 0.1], size: 0.050, skin: [[HEAD, 1]], tails: 1.5, spread: 0.45, piped: 0.0009, hems: [], depth: 0.17, hang: ends("Ribbon_Flower", HEAD), loops: loops("Bow_Flower", HEAD, [[HEAD, 1]], normal) });
  for (const a of [2.5, 0.7]) petals.push(petal(a, 0.036, 0.009, 0.004, 0.010, SMALL.leaf, 0.008));
  for (let i = 0; i < 6; i++) petals.push(petal((i / 6) * 2 * PI + 0.2, 0.027, 0.0118, 0.013, 0.008, SMALL.petal, 0.003, add(origin, mul(normal, 0.005))));
  for (let i = 0; i < 6; i++) petals.push(petal(((i + 0.5) / 6) * 2 * PI + 0.2, 0.018, 0.008, 0.014, 0.003, SMALL.inner, 0.002, add(origin, mul(normal, 0.006))));
  hairGold.push(...setting(add(origin, mul(normal, 0.0105)), normal, up, 0.0032, 0.0032, 0.0008, [[HEAD, 1]], { beads: 7, bead: 0.0013, sides: 14, around: 4 }));
  hairGems.push(gem(add(origin, mul(normal, 0.0105)), normal, up, 0.0032, 0.0032, 0.0032, [[HEAD, 1]], SMALL.gem, 12, 3));
}

// ---------------------------------------------------------------- paint
// Two flat tones of each cloth and the colour of the lines drawn on it. `light` is a seam that catches the light.
const WHITE = { lit: "#f5f3fa", shade: "#d3cce3", ink: "#776e9c" };
const NAVY = { light: "#a08ae0", lit: "#6a51b4", shade: "#4e3990", ink: "#291b55" };
const paint = {};
const draw = (w, h, content, box) => png(sharp(svg(w, h, content, box)));
const solid = (w, h, content, box) => png(sharp(svg(w, h, content, box)).removeAlpha());
Object.assign(paint, await hairPaint());

const fair = (p) => mix(p, [254, 226, 216], 0.6);
const FLAT = fair([255, 238, 228]);
const SCALP = rgb("#d3cce1");
{
  const skin = recolour(await cut(A.image("Face_00", "_MainTex"), SKIN_CROP, 2048, 2048), (p, x, y) => {
    const dark = y < 0.63 && abs(x - 0.5) > 0 ? 1 - smooth(0.42, 0.66, luma(p)) : 0;
    // Only the eye openings stay transparent; a transparent border would leak through the seams.
    const eye = abs(abs(x - 0.5) - 0.158) < 0.08 && y > 0.45 && y < 0.62;
    return p[3] < 128 && !eye ? [...FLAT, 255] : [...mix(mix(fair(p.slice(0, 3)), FLAT, 0.9), SCALP, dark), p[3]];
  });
  Object.assign(paint, await paintFace({ face, rim: eyeRim }, FACE, skin, SKIN_CROP));
  paint.face = await drawEars(paint.face);
  paint.faceOutline = await png(sharp(await encode(await cut(B.image("Face_00", "_OutlineWidthTexture"), SKIN_CROP, 128, 128))).removeAlpha());
}
// Body skin, stockings and shorts, from the official fair body texture (2048 px for u 0..0.5, v 0.5..1).
const BODY_CROP = [0, 0.5, 0.5, 1];
/** Her nails, two columns of the picture: one colour each, for the sample has stars painted on them that would be scraps in hers. */
const nail = (x, y) => y > 0.79 && abs(abs(x - 0.5) - 0.1731) < 0.0166;
{
  const image = await cut(A.image("Body_00", "_MainTex"), BODY_CROP, 2048, 2048);
  const legs = (x) => x < 0.241 || x > 0.759;
  const garment = (p, x, y) => (y < 0.44 && luma(p) < 0.8) || (legs(x) && y >= 0.485);
  const shade = recolour({ ...image, data: Buffer.from(image.data) }, (p) => [luma(p) * 255, 0, 0, 255]).data;
  await inpaint(image, garment, 6);
  const STOCKING = ramp([0.1, "#1d1748"], [0.2, "#2f2768"], [0.32, "#4c4192"], [0.48, "#8278c4"], [0.7, "#b9b2e6"]);
  const NAIL = ramp([0.2, "#8d75cf"], [0.6, "#c5b1f2"], [0.9, "#f3ecff"]);
  let i = 0;
  recolour(image, (p, x, y) => {
    const l = shade[i++ * 4] / 255;
    // The arm ends just above the shorts: its last row stays skin, or a line would cross her wrist.
    if (legs(x) && y >= 0.489) {
      const u = x < 0.5 ? x / 0.24 : (1 - x) / 0.24;
      if (y < 0.553) return [...rgb("#2a2160"), 255];
      if (y > 0.592) return [...STOCKING(l), 255];
      return [...mix(rgb("#fdeee4"), rgb("#f1c4b2"), 0.75 * abs(u - 0.62) ** 1.3 * 1.6), 255];
    }
    if (y > 0.775 && x > 0.355 && x < 0.645 && !(p[2] > p[0] && luma(p) > 0.3)) return [...(luma(p) < 0.6 ? SCALP : fair(p.slice(0, 3))), 255];
    if (y > 0.44 && y < 0.79 && x > 0.241 && x < 0.759 && !(y > 0.715 && (x < 0.32 || x > 0.68))) return [...STOCKING(l * 0.8), 255];
    if (nail(x, y)) return [...NAIL(0.72), 255];
    // Her arms and her trunk are one tone, as a drawing has them: the sample fades at the edges of its clothes in bands.
    if (y < 0.44) return [...mix(rgb("#fee9dd"), fair(p.slice(0, 3)), 0.12), 255];
    return [...fair(p.slice(0, 3)), 255];
  });
  // Her stockings: one flat tone and a shade that turns with the leg.
  const stocking = (m) => {
    const X = (u) => (m > 0 ? u : 2048 - u);
    return `<rect x="${m > 0 ? 0 : 1554}" y="1212" width="494" height="836" fill="${NAVY.lit}"/>
      <path d="M${X(0)} 1212H${X(120)}Q${X(70)} 1600 ${X(120)} 2048H${X(0)}Z M${X(494)} 1212H${X(430)}Q${X(462)} 1600 ${X(420)} 2048H${X(494)}Z" fill="${NAVY.shade}"/>
      ${[40, 160, 280, 400].map((x) => crystal(X(x), 1318, 17, "#6660b0", { heart: false })).join("")}`;
  };
  const garter = (x0) => `<rect x="${x0}" y="1190" width="494" height="78" fill="${NAVY.shade}"/><path d="M${x0} 1268${"q13 20 26 0".repeat(19)}V1240H${x0}Z" fill="${WHITE.lit}" stroke="${WHITE.ink}" stroke-width="2.4"/><rect x="${x0}" y="1196" width="494" height="56" fill="${NAVY.shade}"/>
    ${Array.from({ length: 9 }, (_, k) => crystal(x0 + 30 + k * 54, 1226, k % 2 ? 11 : 20, "#e4c37a", { turn: k % 2 ? 30 : 0 })).join("")}`;
  paint.body = await paintOver(await encode(image), 2048, 2048, [`<defs>${linearGradient("c", [[0, "#e58f7c", 0.62], [0.55, "#ee9f8c", 0.34], [1, "#f3b09f", 0]])}<filter id="s"><feGaussianBlur stdDeviation="13"/></filter></defs>
    <path d="M860 0H1190V170Q1110 250 1024 262Q940 250 860 170Z" fill="url(#c)" filter="url(#s)"/>
    ${cleavage("#f0b09c", "#dd8d79")}
    ${stocking(1)}${stocking(-1)}${kneeShade(NAVY.shade)}${garter(0)}${garter(1554)}
    ${[0, 1554].map((x0) => `<path d="M${x0} 1128 ${"q13 24 26 0 ".repeat(19)}V1120H${x0}Z" fill="#2a2160"/>`).join("")}`]);
}

// ---- the white top, unrolled around her: x is the angle, the front in the middle
{
  const [W, H] = [2048, 1024];
  const px = ([theta, y]) => [(theta / (2 * PI) + 0.5) * W, (0.002 + 0.996 * chest.v(y)) * H];
  const both = (make) => [1, -1].map((m) => make((points) => points.map(([t, y]) => px([m * t, y])), m)).join("");
  const arm = [...ARM_FRONT, ...[...ARM_BACK].reverse().slice(1)].filter((_, i) => i % 3 === 0);
  const edge = (list) => `M${list.map((p) => p.map((x) => x.toFixed(1)).join(" ")).join("L")}`;
  const placket = 0.125;
  paint.bodice = await paintOver(await solid(W, H, `<rect width="${W}" height="${H}" fill="${WHITE.lit}"/>
    ${both((to, m) => `
      ${fold(to([[1.40, 1.122], [1.05, 1.114], [0.78, 1.098]]), 15, WHITE.shade, WHITE.ink)}
      ${fold(to([[0.70, 1.180], [0.55, 1.166], [0.45, 1.142], [0.41, 1.116]]), 13, WHITE.shade, WHITE.ink, { inked: 0.28 })}
      ${ink(to([[0.17, 1.070], [0.42, 1.074], [0.66, 1.081], [0.95, 1.098]]), 34, WHITE.shade, { belly: 0.5 })}
      ${fold(to([[0.66, 1.062], [0.64, 1.086], [0.57, 1.106]]), 11, WHITE.shade, WHITE.ink, { inked: 0.3 })}
      ${fold(to([[1.9, 1.118], [2.2, 1.09], [2.4, 1.05]]), 14, WHITE.shade, WHITE.ink)}
      ${ink(to([[placket + 0.045, 1.262], [placket + 0.03, 1.18], [placket + 0.02, 1.12], [placket + 0.015, 1.06]]), 13, WHITE.shade, { belly: 0.5, blunt: 0.7 })}
      <path d="${edge(to(arm))}" fill="none" stroke="${NAVY.ink}" stroke-width="42"/><path d="${edge(to(arm))}" fill="none" stroke="${NAVY.lit}" stroke-width="36"/>
      <path d="${line(to([[placket, 1.268], [placket, 1.18], [placket, 1.04]]))}" fill="none" stroke="${WHITE.ink}" stroke-width="2.6"/>
      ${steps(22).slice(1).map((t) => { const [x, y] = to([[placket, lerp(1.262, 1.066, t)]])[0]; const w = 13 * m; return `<path d="M${x} ${y - 15}Q${x + w * 1.5} ${y - 13} ${x + w * 1.3} ${y}T${x} ${y + 15}Z" fill="#fff" stroke="${WHITE.ink}" stroke-width="2"/>`; }).join("")}
      ${[0.050, 0.088].map((t) => `<path d="${line(to([[t, 1.268], [t, 1.18], [t, 1.04]]))}" fill="none" stroke="${WHITE.ink}" stroke-width="2.4"/>`).join("")}`)}`), W, H, [`<path d="M${steps(40).map((t) => px(dropAt(t * 2 * PI)).map((x) => x.toFixed(1)).join(" ")).join("L")}Z"/>`, "dest-out"]);
}
{
  // The corset: satin panels between bones, a lace of cord in front and one crystal of snow on each side.
  const [W, H] = [2048, 512];
  const X = (theta) => (theta / (2 * PI) + 0.5) * W;
  const panels = [0, ...BONES, PI];
  const front = X(0.155) - X(0);
  const lace = Array.from({ length: 6 }, (_, k) => 46 + k * 80);
  const cross2 = (y, m) => { const d = `M${X(0) - m * front * 0.86} ${y}Q${X(0) - m * front * 0.3} ${y + 12} ${X(0)} ${y + 38}T${X(0) + m * front * 0.86} ${y + 76}`; return `<path d="${d}" fill="none" stroke="${NAVY.ink}" stroke-width="15"/><path d="${d}" fill="none" stroke="#cfc5f4" stroke-width="9"/>`; };
  paint.corset = await solid(W, H, `<rect width="${W}" height="${H}" fill="${NAVY.lit}"/>
    ${[1, -1].map((m) => panels.slice(1, -1).map((from, k) => {
      const [a, b] = [X(m * from), X(m * panels[k + 2])];
      const w = b - a;
      return `<path d="M${a} 0H${a + w * 0.26}Q${a + w * 0.14} ${H * 0.45} ${a + w * 0.30} ${H}H${a}Z" fill="${NAVY.shade}"/>`;
    }).join("")).join("")}
    <rect y="0" width="${W}" height="26" fill="${NAVY.shade}"/>
    ${[1, -1].map((m) => BONES.slice(1).map((b) => `<path d="M${X(m * b)} 0V${H}" stroke="${NAVY.ink}" stroke-width="5"/><path d="M${X(m * b) - 11} 26V${H}" stroke="${NAVY.light}" stroke-width="3"/>`).join("")
      + crystal(X(m * 0.58), 205, 60, "#e4c37a") + crystal(X(m * 0.92), 250, 32, "#8f86dc", { turn: 15 })).join("")}
    <rect x="${X(0) - front}" width="${front * 2}" height="${H}" fill="${WHITE.lit}"/><path d="M${X(0) - front} 0H${X(0) - front * 0.62}Q${X(0) - front * 0.75} 260 ${X(0) - front * 0.62} ${H}H${X(0) - front}Z M${X(0) - front} 0H${X(0) + front}V34H${X(0) - front}Z" fill="${WHITE.shade}"/>
    ${lace.map((y) => cross2(y, 1) + cross2(y, -1)).join("")}
    ${[1, -1].map((m) => `<path d="M${X(0) + m * front} 0V${H}" stroke="${NAVY.ink}" stroke-width="26"/><path d="M${X(0) + m * front} 0V${H}" stroke="${NAVY.shade}" stroke-width="20"/>${lace.map((y) => `<circle cx="${X(0) + m * front}" cy="${y}" r="10" fill="${GOLDEN[0]}"/><circle cx="${X(0) + m * front}" cy="${y - 1}" r="8" fill="${GOLDEN[1]}"/><circle cx="${X(0) + m * front}" cy="${y}" r="3.6" fill="${NAVY.ink}"/>`).join("")}`).join("")}`);
  paint.collar = await solid(1024, 128, `<rect width="1024" height="128" fill="${WHITE.lit}"/><rect y="0" width="1024" height="4" fill="${WHITE.ink}"/><rect y="15" width="1024" height="15" fill="${NAVY.lit}"/><rect y="28" width="1024" height="2.5" fill="${NAVY.ink}"/>`);
}

{
  // ---- the skirt: each pleat has its fold in shade, a clean edge and a line that thins out downwards
  const [W, H] = [4096, 896];
  const pleats = pleatEdges.slice(0, -1).map((e, k) => {
    const x = e * W;
    const w = (pleatEdges[k + 1] - e) * W;
    const a = 0.10 + random() * 0.08;
    const mid = 330 + random() * 160;
    return `<path d="M${x} 0H${x + w * 0.40}Q${x + w * (a - 0.04)} ${mid * 0.55} ${x + w * a} ${mid}T${x + w * (a + 0.12)} ${H}H${x}Z M${x + w * 0.80} 0H${x + w}V${H}H${x + w * 0.80}Z" fill="${WHITE.shade}"/>
      ${ink([[x + w * 0.80, 0], [x + w * 0.80, H * 0.5], [x + w * 0.80, H]], 7.5, WHITE.ink, { belly: 0.5, blunt: 0.8 })}${k % 4 === 1 ? ink([[x + w * 0.60, 50], [x + w * 0.56, 220], [x + w * 0.58, 420]], 7, WHITE.ink, { belly: 0.4, blunt: 0.3 }) : ""}`;
  }).join("");
  const band = 770;
  const hem = pleatEdges.slice(0, -1).map((e, k) => {
    const [x, w] = [e * W, (pleatEdges[k + 1] - e) * W];
    return `<path d="M${x} ${band}H${x + w * 0.30}L${x + w * 0.34} ${H}H${x}Z" fill="${NAVY.shade}"/><rect x="${x + w * 0.80}" y="${band}" width="${w * 0.2}" height="130" fill="${NAVY.shade}"/><path d="M${x + w * 0.80} ${band}V${H}" stroke="${NAVY.ink}" stroke-width="5"/>${crystal(x + w * 0.56, 836, k % 2 ? 22 : 40, "#f1ecff", { turn: k % 2 ? 30 : 0 })}`;
  }).join("");
  const scallops = (y, count, depth) => `M0 ${y - 60}V${y}${`q${W / count / 2} ${depth} ${W / count} 0`.repeat(count)}V${y - 60}Z`;
  paint.whiteSkirt = await solid(W / 2, H, `<rect width="${W}" height="${H}" fill="${WHITE.lit}"/>${pleats}
    <path d="M0 0H${W}V34H0Z" fill="${WHITE.shade}"/>
    <g><path d="${scallops(band - 34, 96, 26)}" fill="none" stroke="${WHITE.ink}" stroke-width="3"/>${Array.from({ length: 96 }, (_, k) => `<circle cx="${(k + 0.5) * W / 96}" cy="${band - 34}" r="5" fill="${WHITE.ink}"/>`).join("")}</g>
    <rect y="${band}" width="${W}" height="${H - band}" fill="${NAVY.lit}"/>${hem}
    ${cord(`M0 ${band}H${W}`, 17, GOLDEN)}${cord(`M0 ${H - 9}H${W}`, 15, GOLDEN)}`, `0 0 ${W} ${H}`);

  // The petticoat: white cloth in waves, one row of eyelets and a scalloped edge.
  const [w1, count] = [4096 / WAVES, WAVES * 2];
  const c = 4096 / count;
  const edge = `M0 0V584${`q${c / 2} 60 ${c} 0`.repeat(count)}V0Z`;
  // The waves go in where the sine is low: three quarters of the way along each.
  const waves = Array.from({ length: WAVES + 1 }, (_, k) => { const x = (k - 0.25) * w1; return `<path d="M${x} 300Q${x - w1 * 0.24} 480 ${x - w1 * 0.27} 640H${x + w1 * 0.22}Q${x + w1 * 0.16} 480 ${x} 300Z" fill="${WHITE.shade}"/>${ink([[x, 280], [x - w1 * 0.20, 460], [x - w1 * 0.27, 640]], 9, WHITE.ink, { belly: 0.7 })}`; }).join("");
  paint.frillSkirt = await draw(2048, 640, `<clipPath id="cl"><path d="${edge}"/></clipPath><path d="${edge}" fill="#f1eefb"/><g clip-path="url(#cl)">${waves}</g>
    <rect width="4096" height="400" fill="${NAVY.shade}" fill-opacity=".6"/>
    <path d="M0 584${`q${c / 2} 60 ${c} 0`.repeat(count)}" fill="none" stroke="${WHITE.ink}" stroke-width="9"/><path d="M0 548H4096" stroke="${WHITE.ink}" stroke-width="4"/>
    ${Array.from({ length: count }, (_, k) => `<circle cx="${(k + 0.5) * c}" cy="588" r="8" fill="${WHITE.ink}"/>`).join("")}`, "0 0 4096 640");

  // The long panel behind: folds that open downwards, a navy border and one spray of crystals at the hem.
  const T = 2048;
  const at2 = (k) => (k / TAIL_FOLDS) * T; // the ridges stand at whole numbers
  const folds = (shade, dark) => Array.from({ length: TAIL_FOLDS }, (_, k) => {
    const x = at2(k + 0.5);
    const w = T / TAIL_FOLDS;
    return `<path d="M${x - w * 0.08} 0Q${x - w * 0.04} 700 ${x - w * 0.20} ${T}H${x + w * 0.12}Q${x + w * 0.02} 900 ${x + w * 0.04} 0Z" fill="${shade}"/>
      ${ink([[x - w * 0.08, 0], [x - w * 0.07, 700], [x - w * 0.20, T]], 9, dark, { belly: 0.5, blunt: 0.6 })}${k % 2 ? ink([[x + w * 0.42, 60], [x + w * 0.45, 420], [x + w * 0.42, 800]], 8, dark, { belly: 0.4, blunt: 0.3 }) : ""}`;
  }).join("");
  const rim = `M0 0V${T}H${T}V0`;
  const spray = steps(12).map((t, k) => { const x = lerp(170, T - 170, t); const mid = 1 - abs(t * 2 - 1); return crystal(x, 1700 - 26 * (k % 2) + 20 * mid, k % 2 ? 40 : 88, "#e2bf74", { turn: k % 2 ? 30 : 0 }); }).join("");
  paint.tail = await solid(1024, 1024, `<rect width="${T}" height="${T}" fill="${WHITE.lit}"/>${folds(WHITE.shade, WHITE.ink)}<rect width="${T}" height="60" fill="${WHITE.shade}"/>
    <path d="${rim}" fill="none" stroke="${NAVY.lit}" stroke-width="250"/>${spray}${cord(`M132 0V${T - 126}H${T - 132}V0`, 20, GOLDEN)}<path d="M168 0V${T - 158}H${T - 168}V0" fill="none" stroke="#e2bf74" stroke-width="6"/>`, `0 0 ${T} ${T}`);
  paint.lining = await solid(512, 512, `<rect width="${T}" height="${T}" fill="${NAVY.lit}"/>${folds(NAVY.shade, NAVY.ink)}${Array.from({ length: 22 }, (_, k) => crystal(((k * 0.618) % 1) * T, 160 + (k / 22) * 1800, 14 + (k % 3) * 9, NAVY.light, { heart: false })).join("")}`, `0 0 ${T} ${T}`);
}
{
  // ---- sleeve: 2048 around, 2048 along the arm. Shade lies in the valleys of the folds that the cloth has.
  const [W, H] = [2048, 2048];
  const Y = (out) => ((out - SLEEVE.top) / (SLEEVE.hem - SLEEVE.top)) * H;
  const cuffEnd = Y(SLEEVE.cuff);
  const hem = Y(0.496);
  const luck = dice(5);
  const gathers = Array.from({ length: GATHERS }, (_, k) => { const x = ((k + 0.5) / GATHERS) * W; const l = 150 + luck() * 260; const lean = (luck() - 0.5) * 60; const at = [[x, cuffEnd - 10], [x + lean * 0.3, cuffEnd + l * 0.5], [x + lean, cuffEnd + l]]; return k % 2 ? ink(at, 9, WHITE.ink, { belly: 0.3, blunt: 0.6 }) : fold(at, 34 + luck() * 16, WHITE.shade, WHITE.ink, { belly: 0.18, blunt: 0.8, inked: 0.2 }); }).join("");
  const wrapped = (content) => [0, W, -W].map((d) => `<g transform="translate(${d} 0)">${content}</g>`).join("");
  // Creases of the elbow open from its inside.
  const elbow = wrapped([[0.80, 0.318, 420, 60, 34], [0.82, 0.334, 330, -40, 28], [0.76, 0.350, 380, 90, 26], [0.30, 0.326, -330, 50, 28], [0.27, 0.346, -260, 80, 22]].map(([u, out, dx, dy, w]) => { const [x, y] = [u * W, Y(out)]; return fold([[x, y], [x + dx * 0.4, y + dy * 0.2 - 18], [x + dx, y + dy]], w, WHITE.shade, WHITE.ink); }).join(""));
  const flutes = wrapped(Array.from({ length: FLUTES }, (_, k) => {
    const x = ((k + 0.5) / FLUTES) * W;
    const top = Y(0.352 + 0.030 * ((k * 0.618) % 1));
    return `<path d="M${x + 6} ${top}Q${x - 24} ${lerp(top, H, 0.5)} ${x - 84} ${H}H${x + 60}Q${x + 20} ${lerp(top, H, 0.55)} ${x + 6} ${top}Z" fill="${WHITE.shade}"/>${ink([[x + 6, top - 30], [x - 22, lerp(top, H, 0.5)], [x - 84, H]], 10, WHITE.ink, { belly: 0.6, blunt: 0.2 })}`;
  }).join(""));
  const shaded = wrapped(Array.from({ length: FLUTES }, (_, k) => { const x = ((k + 0.5) / FLUTES) * W; return `<path d="M${x - 78} ${hem}L${x - 92} ${H}H${x + 74}L${x + 62} ${hem}Z" fill="${NAVY.shade}"/><path d="M${x - 78} ${hem}L${x - 92} ${H}" stroke="${NAVY.ink}" stroke-width="7"/>`; }).join(""));
  paint.sleeves = await solid(1024, 1024, `<rect width="${W}" height="${H}" fill="${WHITE.lit}"/>${wrapped(gathers)}${elbow}${flutes}
    <rect width="${W}" height="${cuffEnd}" fill="${NAVY.lit}"/><path d="M0 ${cuffEnd * 0.62}Q256 ${cuffEnd * 0.74} 512 ${cuffEnd * 0.62}T1024 ${cuffEnd * 0.62}T1536 ${cuffEnd * 0.62}T2048 ${cuffEnd * 0.62}V${cuffEnd}H0Z" fill="${NAVY.shade}"/>
    ${Array.from({ length: 12 }, (_, k) => crystal((k + 0.5) * W / 12, cuffEnd * 0.5, k % 2 ? 28 : 54, "#e4c37a", { turn: k % 2 ? 30 : 0 })).join("")}
    <rect y="${cuffEnd}" width="${W}" height="16" fill="${WHITE.shade}"/>
    <rect y="${hem}" width="${W}" height="${H - hem}" fill="${NAVY.lit}"/>${shaded}
    ${Array.from({ length: FLUTES * 3 }, (_, k) => crystal(((k + 0.5) / (FLUTES * 3)) * W, (hem + H) / 2 + 4, k % 3 === 1 ? 34 : 62, "#f1ecff", { turn: k % 3 === 1 ? 30 : 0 })).join("")}
    ${cord(`M0 ${hem}H${W}`, 26, GOLDEN)}<path d="M0 ${hem - 34}H${W}" stroke="#d9ae58" stroke-width="7"/>${cord(`M0 ${H - 13}H${W}`, 24, GOLDEN)}`, `0 0 ${W} ${H}`);
  paint.sleeveLining = await solid(256, 256, `<rect width="${W}" height="${H}" fill="#a79fcb"/>${wrapped(Array.from({ length: FLUTES }, (_, k) => { const x = (k / FLUTES) * W; return `<path d="M${x} 700Q${x - 40} 1500 ${x - 90} ${H}H${x + 90}Q${x + 40} 1500 ${x} 700Z" fill="#8d84b8"/>`; }).join(""))}<rect y="${hem}" width="${W}" height="${H}" fill="#8d84b8"/>
    <linearGradient id="deep" x1="0" y1="0" x2="0" y2="1"><stop offset="0.50" stop-color="#51478a"/><stop offset="0.53" stop-color="#6f66a4"/><stop offset="0.80" stop-color="#6f66a4"/><stop offset="0.83" stop-color="#6f66a4" stop-opacity="0"/></linearGradient>
    <rect y="${H * 0.28}" width="${W}" height="${H * 0.17}" fill="url(#deep)"/>`, `0 0 ${W} ${H}`);
  // The veil under it, thin enough to take the colour of what is behind.
  const n = 48;
  const c = W / n;
  const wave = `M0 0V196${`q${c / 2} 54 ${c} 0`.repeat(n)}V0Z`;
  paint.wrist = await png(sharp(svg(16, 256, `<linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0.56" stop-color="#54498a" stop-opacity="1"/><stop offset="0.60" stop-color="#d79a92" stop-opacity="0.62"/><stop offset="0.84" stop-color="#d79a92" stop-opacity="0.62"/><stop offset="0.88" stop-color="#d79a92" stop-opacity="0"/></linearGradient><rect width="16" height="256" fill="url(#g)"/>`)));
  paint.veil = await draw(1024, 128, `<path d="${wave}" fill="#e3e4f6"/>${Array.from({ length: 24 }, (_, k) => { const x = (k + 0.5) * W / 24; return `<path d="M${x} 20Q${x - 16} 120 ${x - 22} 236H${x + 20}Q${x + 14} 120 ${x} 20Z" fill="#c3c4e2"/>`; }).join("")}<path d="M0 196${`q${c / 2} 54 ${c} 0`.repeat(n)}" fill="none" stroke="#ffffff" stroke-width="13"/><path d="M0 168H${W}" stroke="#ffffff" stroke-width="5"/>${Array.from({ length: n }, (_, k) => `<circle cx="${(k + 0.5) * c}" cy="196" r="7" fill="#8a8ab8"/>`).join("")}`, `0 0 ${W} 256`);
}
{
  // Hair of the plait: flat, with shade where a strand goes under the next and one line along it.
  paint.plait = await solid(256, 512, `<rect width="256" height="512" fill="#e7e4f1"/><path d="M0 0H60Q36 256 60 512H0Z M256 0H214Q238 256 214 512H256Z" fill="#c3bada"/>${stroke(120, 40, 380, 16, 8, "#6c6388")}`);
  paint.paleGold = await solid(8, 8, `<rect width="8" height="8" fill="#f9e6ac"/>`);
  paint.gold = await solid(8, 8, `<rect width="8" height="8" fill="${GOLDEN[1]}"/>`);
}
paint.belt = await solid(1024, 128, `<rect width="1024" height="128" fill="${NAVY.lit}"/><path d="M0 76H1024V128H0Z" fill="${NAVY.shade}"/>`);

// ---- boots
{
  const image = recolour(await cut(B.image("Shoes_01", "_MainTex"), SHOES, 1024, 888), (p) => {
    const l = luma(p);
    return [...ramp([0, "#8d84bb"], [0.3, "#cfc8e6"], [0.6, "#e9e5f4"], [1, "#fbf9ff"])(l), 255];
  });
  // The welt follows the row of vertices where the sole of the official shoe begins.
  const half = [[133, 380], [182, 446], [210, 487], [239, 543], [288, 612], [352, 712], [400, 742], [445, 780], [484, 774]];
  const welt = `M${[...half, ...half.slice(0, -1).reverse().map(([x, y]) => [968 - x, y])].map((p) => p.join(" ")).join("L")}`;
  const sole = "M0 200 H1000 V867 H0Z";
  const fine = welt.slice(1).split("L").map((p) => p.split(" ").map(Number));
  paint.shoes = await paintOver(await encode(image), 1024, 888, [`<clipPath id="up"><path d="${line(fine)} L720 250 H250Z"/></clipPath>
    <rect width="1000" height="82" fill="${NAVY.lit}"/><rect y="82" width="1000" height="170" fill="${NAVY.shade}"/>
    <path d="${sole}" fill="${NAVY.shade}"/>
    <g clip-path="url(#up)"><rect width="1000" height="867" fill="${WHITE.lit}"/>
      <path d="M130 380Q220 420 250 560L290 612V300H130Z M838 380Q748 420 718 560L678 612V300H838Z" fill="${WHITE.shade}"/>
      ${fold([[300, 560], [352, 530], [392, 470]], 22, WHITE.shade, WHITE.ink)}${fold([[668, 560], [616, 530], [576, 470]], 22, WHITE.shade, WHITE.ink)}${fold([[250, 470], [310, 450], [350, 400]], 16, WHITE.shade, WHITE.ink)}${fold([[718, 470], [658, 450], [618, 400]], 16, WHITE.shade, WHITE.ink)}
      <path d="M336 692Q484 536 632 692L484 860Z" fill="${NAVY.lit}"/><path d="M336 692Q484 536 632 692L600 720Q484 600 372 720Z" fill="${NAVY.shade}"/><path d="M420 664Q470 622 540 640Q484 640 436 684Z" fill="${NAVY.light}"/>${cord("M334 694Q484 536 634 694", 13, GOLDEN)}
      ${ink([[200, 330], [300, 440], [316, 600]], 7, WHITE.ink, { belly: 0.6 })}${ink([[768, 330], [668, 440], [652, 600]], 7, WHITE.ink, { belly: 0.6 })}${ink([[392, 372], [404, 480], [420, 610]], 7, WHITE.ink, { belly: 0.3 })}${ink([[572, 372], [562, 480], [546, 610]], 7, WHITE.ink, { belly: 0.3 })}
      ${[420, 480, 540].map((y) => { const d = `M${392 + (y - 372) * 0.1} ${y} Q484 ${y + 26} ${574 - (y - 372) * 0.1} ${y}`; return `<path d="${d}" stroke="${NAVY.ink}" stroke-width="24" fill="none"/><path d="${d}" stroke="${NAVY.lit}" stroke-width="17" fill="none"/><circle cx="484" cy="${y + 13}" r="12" fill="${GOLDEN[0]}"/><circle cx="484" cy="${y + 12}" r="9.5" fill="${GOLDEN[1]}"/><circle cx="481" cy="${y + 9}" r="3" fill="${GOLDEN[2]}"/>`; }).join("")}</g>
    ${cord(line(fine), 15, GOLDEN)}`, "over", "0 0 1000 867"]);
  const rimTop = "M0 84 Q250 84 330 60 L384 120 L438 60 Q480 84 512 84";
  paint.shaft = await draw(1024, 1024, `<clipPath id="c"><path d="${rimTop} V512 H0Z"/></clipPath>
    <g clip-path="url(#c)"><rect width="512" height="512" fill="${WHITE.lit}"/><path d="M0 60H64Q34 260 72 440H0Z M512 60H492Q470 260 486 440H512Z" fill="${WHITE.shade}"/>
    ${fold([[34, 360], [120, 384], [230, 372]], 15, WHITE.shade, WHITE.ink)}${fold([[340, 330], [270, 352], [180, 344]], 12, WHITE.shade, WHITE.ink)}${fold([[60, 414], [170, 428], [300, 410]], 13, WHITE.shade, WHITE.ink)}${fold([[504, 350], [470, 366], [436, 360]], 10, WHITE.shade, WHITE.ink)}${ink([[200, 150], [212, 260], [196, 420]], 3.4, WHITE.ink, { belly: 0.3 })}
    <path d="M346 150Q384 170 422 150V440H346Z" fill="${WHITE.shade}"/><path d="M346 150V440M422 150V440" stroke="${WHITE.ink}" stroke-width="3"/>
    ${[196, 244, 292, 340, 388].map((y) => [[352, 416], [416, 352]].map(([a, b]) => ink([[a, y], [384, y + 20], [b, y + 40]], 10, NAVY.ink, { belly: 0.5, blunt: 0.9 }) + ink([[a, y], [384, y + 20], [b, y + 40]], 6.4, NAVY.light, { belly: 0.5, blunt: 0.9 })).join("") + [350, 418].map((x) => `<circle cx="${x}" cy="${y}" r="7" fill="${GOLDEN[0]}"/><circle cx="${x}" cy="${y - 0.6}" r="5.4" fill="${GOLDEN[1]}"/>`).join("")).join("")}
    <path d="${rimTop}" fill="none" stroke="${NAVY.lit}" stroke-width="100"/><path d="M0 128Q250 128 322 106L384 174L446 106Q480 128 512 128" fill="none" stroke="${NAVY.shade}" stroke-width="18"/>${cord("M0 136Q250 136 322 115L384 182L446 115Q480 136 512 136", 9, GOLDEN)}
    ${[36, 92, 148, 204, 260].map((x, k) => crystal(x, 108, k % 2 ? 8 : 14, "#e4c37a", { turn: k % 2 ? 30 : 0 })).join("")}
    <rect y="436" width="512" height="80" fill="${NAVY.lit}"/><path d="M0 470Q128 486 256 470T512 470V512H0Z" fill="${NAVY.shade}"/>${cord("M0 438H512", 10, GOLDEN)}</g>`, "0 0 512 512");
}
{
  paint.small = await solid(1024, 1024, `${ribbonPaint({ ...NAVY, lining: "#a79fcb", liningShade: "#8d84b8" }, VIOLET)}
    ${box(0, 512, 256, 512, `<rect width="100" height="100" fill="#f7f4ff"/><path d="M0 0H100V20Q76 26 66 52Q58 22 50 58Q42 22 34 52Q24 26 0 20Z" fill="#b69ff0"/><path d="M0 0H100V8Q64 12 50 32Q36 12 0 8Z" fill="#7d5fd2"/>${ink([[50, 20], [50, 60], [50, 92]], 3, "#a58de2", { belly: 0.2 })}${ink([[42, 16], [28, 50], [30, 78]], 2.4, "#a58de2")}${ink([[58, 16], [72, 50], [70, 78]], 2.4, "#a58de2")}<path d="M0 20Q14 60 8 100H0Z" fill="#d9cff5"/>`)}
    ${box(256, 512, 256, 512, `<rect width="100" height="100" fill="#d9c9fb"/><path d="M0 0H100V26Q70 26 50 62Q30 26 0 26Z" fill="#8d6fe0"/>${ink([[50, 10], [50, 50], [50, 90]], 4, "#6a4fc0", { belly: 0.2 })}`)}
    ${box(512, 512, 256, 512, `<rect width="100" height="100" fill="#8cc3bd"/><path d="M0 0H50V100H0Z" fill="#5f9c9c"/>${ink([[50, 0], [50, 50], [50, 98]], 5, "#2f5f63", { belly: 0.1, blunt: 1 })}${[24, 44, 64].map((y) => ink([[50, y], [70, y + 6], [88, y + 20]], 2.4, "#2f5f63")).join("")}`)}`);
}

// ---------------------------------------------------------------- materials
const textures = Object.keys(paint);
const texture = (name) => ({ index: textures.indexOf(name) });
const material = materials(texture);
const SKIN = { shade: "#efcfcb", outlineColour: "#4a3238", shift: 0.15, twoSided: false };
const CLOTH = { made: "cloth", alpha: "OPAQUE", outline: 0.0008, outlineColour: "#4b4368", shift: 0.10, toony: 0.92, shade: "#cdc5e4" };
const DARK = { ...CLOTH, outlineColour: "#131033", shade: "#a099cc" };
const HAIR = { made: "hair", light: "hairLight", alpha: "OPAQUE", twoSided: false, shade: "#c9bfe0", outline: 0.0007, outlineColour: "#564d70", shift: 0.10, toony: 0.9 };
const shared = {
  mouth: material("Mouth", "mouth", { made: "eye", alpha: "OPAQUE" }),
  wrist: material("WristShade", "wrist", { alpha: "BLEND", twoSided: false, shade: "#e6d5e6" }),
  iris: material("Iris", "eyes", { alpha: "BLEND", twoSided: false, shade: "#ffffff", queue: -2 }),
  shine: material("EyeHighlight", "eyes", { alpha: "BLEND", shade: "#ffffff", queue: -1 }),
  whites: material("EyeWhites", "lines", { twoSided: false, shade: "#d9d0ea", made: "eye" }),
  toon: material("Toon", "toon", { made: "lash", alpha: "BLEND", shade: "#ffffff" }),
  lids: material("LashAndBrow", "lines", { alpha: "BLEND", shade: "#ffffff" }),
  ears: material("Ears", "face", { ...SKIN, tint: "#fbe8df", shade: "#f4d0c4", outline: 0.0009 }),
  face: material("Face", "face", { made: "face", ...SKIN, shade: "#f4d9d2", outline: 0.0011, outlineMap: "faceOutline", moods: "moods" }),
  body: material("Body", "body", { soft: 9, ...SKIN, alpha: "OPAQUE", outline: 0.0009 }),
  tights: material("Tights", "body", { soft: 9, ...DARK, twoSided: false }),
  bodice: material("Bodice", "bodice", { ...CLOTH, alpha: "MASK" }),
  corset: material("Corset", "corset", { ...DARK, twoSided: false }),
  collar: material("Collar", "collar", { ...DARK, soft: 4 }),
  frillSkirt: material("FrillSkirt", "frillSkirt", { ...CLOTH, alpha: "MASK" }),
  whiteSkirt: material("WhiteSkirt", "whiteSkirt", { ...CLOTH, twoSided: false }),
  tail: material("BackPanel", "tail", { ...CLOTH, twoSided: false, outline: 0 }), // its cord of gold is its line
  lining: material("BackPanelLining", "lining", { ...DARK, twoSided: false, outline: 0 }),
  belt: material("Belt", "belt", DARK),
  sleeves: material("Sleeves", "sleeves", { ...CLOTH, twoSided: false }),
  sleeveLining: material("SleeveLining", "sleeveLining", { ...CLOTH, twoSided: false, outline: 0 }),
  veil: material("SleeveVeil", "veil", { ...CLOTH, alpha: "MASK", outline: 0 }),
  shoes: material("Shoes", "shoes", CLOTH),
  shaft: material("BootShaft", "shaft", { ...CLOTH, alpha: "MASK", twoSided: false }),
  small: material("RibbonAndFlower", "small", { ...DARK, twoSided: false }),
  petals: material("Petals", "small", CLOTH),
  gold: material("Gold", "gold", METAL),
  gems: material("Gems", "small", JEWEL),
  hairGold: material("HairPins", "gold", METAL),
  snow: material("SnowCrystal", "paleGold", { ...METAL, outlineColour: "#7a5a2c", shade: "#e2c07a" }),
  hairGems: material("HairPinGems", "small", JEWEL),
  hairFront: material("HairFront", "hair", HAIR),
  // Without a contour: it fades into her skin, and its strands are painted.
  fringe: material("Fringe", "fringe", { ...HAIR, light: "fringeLight", outline: 0, alpha: "BLEND", clear: 1 }),
  // Inside the mass of her hair the lines stay pale: from afar they would be a scribble.
  hairLilac: material("HairLilac", "hair", { ...HAIR, shade: "#d2cbe4", outline: 0.0005, outlineColour: "#8d83ac" }),
  plait: material("Plait", "plait", { ...HAIR, light: undefined }),
  hairBack: material("HairBack", "hair", { ...HAIR, outlineColour: "#7a7098" }),
  hairLining: material("HairLining", "hair", { ...HAIR, outlineColour: "#7a7098", behind: 0.030 }),
};
// Skin that clothes always cover is left out, with a margin at the edges, so that it can never show through.
const covers = ([x, y, z]) => {
  if (y > 1.258) return false;
  if (y < ARMPIT - 0.014) return true;
  const theta = abs(Math.atan2(x, z - spineZ(y)));
  if (theta < DROP.wide + 0.16 && abs(y - DROP.y) < DROP.high + 0.030) return false;
  return theta < armAtHeight(ARM_FRONT, y) - 0.16 || theta > armAtHeight(ARM_BACK, y) + 0.16;
};
const torsoTop = new Set(torso.pos.map((p) => p.join()));
const hidden = (v) => {
  const [x, y] = body.pos[v];
  if (abs(x) > SLEEVE.top && y > 1.1) return abs(x) > SLEEVE.top + 0.022 && abs(x) < 0.435;
  if (y < SHAFT_TOP - 0.05) return true;
  return y > 0.955 && torsoTop.has(body.pos[v].join()) && (y < 0.985 || covers(body.pos[v]));
};
const visibleBody = subset(body, (tri) => !tri.every(hidden));
const inTights = (tri) => tri.every((v) => { const [u, v0] = visibleBody.uv[v]; return (u < 0.1206 || u > 0.3794) && v0 > 0.794; });
const wear = (parts, name) => [parts].flat().map((p) => ({ ...p, material: name }));
const meshes = [
  { name: "Face", parts: [
    ...faceAndEars(face.skin).flatMap((p, i) => wear(crop(p, SKIN_CROP), i ? "ears" : "face")), ...wear(face.white, "whites"),
    ...wear(face.iris, "iris"), ...wear(face.shine, "shine"), ...wear([face.mouth, face.teeth, face.under], "mouth"),
    ...wear(Object.entries(face).filter(([key]) => key.startsWith("lid")).map(([, p]) => p), "lids"), ...wear(toon, "toon"),
  ] },
  { name: "Body", parts: [
    ...wear(crop(subset(visibleBody, (tri) => !inTights(tri)), BODY_CROP), "body"), ...wear(crop(subset(visibleBody, inTights), BODY_CROP), "tights"), ...wear(bodice, "bodice"), ...wear(corset, "corset"), ...wear(collar, "collar"), ...wear(frillSkirt, "frillSkirt"), ...wear(whiteSkirt, "whiteSkirt"),
    ...wear(tailOuter, "tail"), ...wear(tailInner, "lining"), ...wear(belt, "belt"), ...wear(sleeves.map((s) => s.outer), "sleeves"), ...wear(sleeves.flatMap((s) => [s.lining, s.closing]), "sleeveLining"), ...wear(sleeves.map((s) => s.shadow), "wrist"), ...wear(shoes, "shoes"),
    ...wear(sleeves.map((s) => s.veil), "veil"), ...wear(shafts, "shaft"), ...wear(small, "small"), ...wear(petals, "petals"), ...wear(gold, "gold"), ...wear(gems, "gems"),
  ] },
  { name: "Hair", parts: [...wear(locks.curtain, "fringe"), ...wear(locks.front, "hairFront"), ...wear(locks.inner, "hairLilac"), ...wear(locks.lining, "hairLining"), ...wear(plaits, "plait"), ...wear(hairGold, "hairGold"), ...wear(snow, "snow"), ...wear(hairGems, "hairGems"), ...wear(locks.back, "hairBack")] },
  // Her chest as it is under the clothes, for the outfits that are cut on it. Nothing draws it.
  { name: "Chest", apart: true, parts: wear(crop(subset(torso, (tri) => tri.every((v) => torso.pos[v][1] > 0.965)), TORSO), "body") },
];

topHair({ bones, springs, head: HEAD, onHead: (theta, y) => { const p = onHead(theta, Math.asin(clamp((y - SKULL[1]) / 0.127)), 0.006); return [p[0], y, p[2]]; }, heights: [1.516, 1.472, 1.424, 1.372], middle: SKULL[2], parts: meshes.find((m) => m.name === "Hair").parts, mine: (name) => /^(Hair_|(A_)?J_Sec_Hair|Ribbon_(Bow|Flower))/.test(name) });
const shaped = figure({ hips: 1.14, thighs: 1.13, calves: 1.12, ankles: 0.84, waist: 1.02, bust: 0.024, spread: 0.006, arm: bareArm });
for (const m of meshes) if (m.name === "Body" || m.name === "Chest") m.parts = shaped(m.parts);
const head = crown({ high: 0.83, wide: 0.95, size: 0.94, full: 0.026, under: 1.385 });
for (const m of meshes) if (/Face|Hair|Body/.test(m.name)) m.parts = head.parts(m.name, m.parts);
for (const [name, b] of bones) if (/^(Hair|(A_)?J_Sec_Hair)/.test(name) || /^Ribbon_(Bow|Flower)/.test(name) || /^J_Adj_[LR]_FaceEye/.test(name)) b.at = head.point(b.at);
// The bows move with the mesh of her body; what is on her head, as the head of it does.
carry(springs, bones, (at, hung) => { const [q] = shaped([{ pos: [at], hung }])[0].pos; return at[1] > 1.3 ? head.point(q, [1.33, 1.37]) : q; });
const [form] = head.parts("Body", shaped([body]));
writeVrm(output, { form, name: "Neve", version: "2.0", generator: "pi-avatar build-neve", from: B, bones, springs, meshes, shared, paint, targetNames, follows });
