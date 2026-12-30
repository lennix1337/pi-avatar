// Builds models/neve.vrm from two official VRoid Studio sample models plus geometry and paint made here.
//
//   npm i --prefix <temp dir> sharp
//   SHARP_FROM=<temp dir> node scripts/build-neve.mjs <AvatarSample_A.vrm> <AvatarSample_B.vrm> <out.vrm>
//
// AvatarSample_B gives the skeleton, face, body and shoes; AvatarSample_A gives the fair skin. The hair (neve/cabelo.mjs), the
// outfit, the ornaments and the ears are made here, and every texture is repainted: flat colours, one shade, thin lines.
import { add, clamp, cross, curve, dice, dot, finish, lerp, mix, mul, nearest, rgb, sheet, smooth, sub, svg, unit } from "./pano.mjs";
import { cord, crystal, fold, gem, ink, line, onPart, pendant, piping, setting, softBow, steps, stroke } from "./enfeites.mjs";
import { measure as measureOut, measuring, ringAt as ringOn, spineZ } from "./medidas.mjs";
import { hair, hairPaint } from "./neve/cabelo.mjs";
import { crop, cut, encode, inpaint, linearGradient, loadSource, luma, materials, paintOver, partOf, pieces, png, radialGradient, ramp, recolour, sharp, subset, writeVrm } from "./vroid.mjs";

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
function mixSkins(list) {
  const total = new Map();
  for (const [skin, weight] of list) for (const [name, w] of skin) total.set(name, (total.get(name) ?? 0) + w * weight);
  const top = [...total].sort((a, b) => b[1] - a[1]).slice(0, 4);
  const sum = top.reduce((s, [, w]) => s + w, 0);
  return top.map(([name, w]) => [name, w / sum]);
}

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
const longHair = { pos: locks.back.flatMap((h) => h.pos), skin: locks.back.flatMap((h) => h.skin) };

// ---------------------------------------------------------------- face
const FACE_PARTS = [0.5, 0, 1, 1];
const EYES = [0, 0.5, 0.5, 1];
const SKIN_CROP = [0, 0, 0.5, 0.5];
const lids = pieces(partOf(B, /EyeHighlight/)); // lashes and brows share this material with the highlights
const iris = partOf(B, /EyeIris/);
// The official highlights are trimmed to Rika's sparkles, so Neve's sit on a copy of the iris, just above it.
const SHINE_SHIFT = 0.21;
const shine = { ...iris, pos: iris.pos.map((p) => add(p, [0, 0, 0.0012])), uv: iris.uv.map(([u, v]) => [u, v - SHINE_SHIFT]) };
const face = {
  parts: partOf(B, /FaceMouth/), iris, shine,
  skin: partOf(B, /Face_00_SKIN/),
};
lids.filter((p) => p.u[0] > 0.5).forEach((p, i) => { face[`lid${i}`] = p; });
const targetNames = face.skin.targetNames;
{
  const blend = [["Fcl_MTH_Fun", 0.38], ["Fcl_BRW_Fun", 0.3]].map(([name, w]) => [targetNames.indexOf(name), w]);
  for (const p of Object.values(face)) p.pos = p.pos.map((q, i) => blend.reduce((s, [t, w]) => add(s, mul(p.targets[t].pos[i], w)), q));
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
    const tip = [sign(q[0]) * (reach + 0.046), high + 0.016, -0.040];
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

// ---- the collar stands around her neck
const neckRing = measureOut(torso, [0, 1.268, spineZ(1.268)], 0.006, 0.09);
const collarAt = (theta, v, out = 0) => {
  const r = min(ringOn(neckRing, theta), 0.050) + 0.0022 + 0.0035 * (1 - smooth(0, 0.7, v)) + out;
  const d = direction(theta);
  return { at: [d[0] * r, 1.2570 + 0.0275 * v - 0.004 * cos(theta) * v + 0.010 * sin(theta) ** 2 * (1 - v), spineZ(1.265) + d[2] * r], out: unit([d[0], 0.1, d[2]]), skin: mixSkins([[[[CHEST, 1]], 1 - 0.75 * smooth(0.05, 0.6, v)], [[[NECK, 1]], 0.75 * smooth(0.05, 0.6, v) + 1e-6]]) };
};
const collar = sheet(44, 4, (u, v) => { const p = collarAt((u - 0.5) * 2 * PI, v); return { pos: p.at, skin: p.skin }; }, spineOut);
for (const v of [0.04, 1]) gold.push(piping(steps(40).map((u) => collarAt((u - 0.5) * 2 * PI, v, 0.0004)), 0.0014, { closed: true, around: 5 }));

// ---- skirts
const WAIST_Y = 0.992;
const WAIST = [0, WAIST_Y, 0.034];
const waistRing = measure(WAIST, 0.007);
const BELT_COVER = 0.019;
const skirtPoint = (theta, d, extra) => {
  const dir = direction(theta);
  const free = max(0, d - BELT_COVER); // under the belt the cloth follows the waist
  const r = ringAt(waistRing, theta) + 0.05 * d + 0.046 * (1 - exp(-free / 0.06)) + 0.29 * free + extra;
  return [dir[0] * r, WAIST_Y - d, 0.034 * (1 - smooth(0.02, 0.3, d)) + dir[2] * r];
};
const CHAINS = 8;
const chainTheta = (c) => ((c + 0.5) / CHAINS) * 2 * PI;
const isBack = (c) => cos(chainTheta(c)) < 0;
const chainDrops = (c) => (isBack(c) ? [0.05, 0.2, 0.38, 0.58, 0.78] : [0.05, 0.2, 0.4]);
const chainName = (c, k) => `Skirt_${c}_${k}`;
for (let c = 0; c < CHAINS; c++) {
  // The front lifts with the thigh; the back hangs from the hips, so it stays behind her when she sits.
  const root = isBack(c) ? HIPS : chainTheta(c) < PI ? "J_Bip_L_UpperLeg" : "J_Bip_R_UpperLeg";
  chainDrops(c).forEach((d, k) => bone(chainName(c, k), k ? chainName(c, k - 1) : root, skirtPoint(chainTheta(c), d, 0.01)));
  springs.push({
    name: "Skirt",
    colliderGroups: ["legs"],
    joints: chainDrops(c).map((_, k, all) => (k === all.length - 1 ? { node: chainName(c, k) } : {
      node: chainName(c, k), hitRadius: isBack(c) && k > 1 ? 0.055 : 0.02, stiffness: 1.8, gravityPower: 0.12, gravityDir: [0, -1, 0], dragForce: 0.45,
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
function skirtSkin(theta, d) {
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
  return mixSkins([[held, 1 - free + 1e-6], [along(floor(x) % CHAINS), (1 - f) * free], [along((floor(x) + 1) % CHAINS), f * free]]);
}
const fromAxis = (p) => [p[0], 0, p[2]];
// Knife pleats of uneven width: each one rises slowly and drops sharply behind the next.
const PLEATS = 24;
const pleatEdges = (() => {
  const widths = Array.from({ length: PLEATS }, () => 0.75 + random() * 0.5);
  const total = widths.reduce((a, b) => a + b, 0);
  return widths.reduce((edges, w) => [...edges, edges.at(-1) + w / total], [0]);
})();
const pleatDrop = Array.from({ length: PLEATS }, () => (random() - 0.5) * 0.003);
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
const skirtLength = (theta) => 0.335 + 0.012 * sin(theta - 0.25) - 0.02 * cos(theta);
const pleatedLength = (theta, u) => {
  const [k, f] = pleatAt(u);
  return skirtLength(theta) + lerp(pleatDrop[k], pleatDrop[(k + 1) % PLEATS], smooth(0.75, 1, f));
};
// Under it a petticoat of lace in soft round waves.
const WAVES = 22;
const frillSkirt = ring(160, 7, (theta) => skirtLength(theta) + 0.046, (d) => -0.003 * smooth(BELT_COVER, 0.05, d), (u, v, d) => 0.024 * d * sin(u * 2 * PI * WAVES) * v ** 1.5);
// The hem turns inwards and goes up again, so the cloth has an inside where the pleats open.
const HEM = [[1, 0.0004], [0.94, 0.0004], [0.84, 0.0004]];
const WHITE_ROWS = 10;
const whiteSkirt = sheet(PLEATS * 5, WHITE_ROWS + HEM.length - 1, (u, x) => {
  const row = round(x * (WHITE_ROWS + HEM.length - 1));
  const [v, inside] = row < WHITE_ROWS ? [(row / WHITE_ROWS) ** 1.25, 0] : HEM[row - WHITE_ROWS];
  const theta = (u + 0.5) * 2 * PI;
  const d = v * pleatedLength(theta, u);
  const fold = (0.0055 * smooth(BELT_COVER, 0.032, d) + 0.044 * max(0, d - BELT_COVER)) * pleat(u);
  return { pos: skirtPoint(theta, d, 0.001 + 0.013 * smooth(BELT_COVER, 0.09, d) + fold - inside), uv: [u, 0.004 + v * 0.992], skin: skirtSkin(theta, d) };
}, fromAxis);

// The long back panel, open at the front: white outside, indigo lining. The two share one surface, each seen from its own side,
// so no gap shows along the cut edge.
const TAIL = 1.02;
const TAIL_GAP = 0.024;
const TAIL_FOLDS = 6;
/** `u` across, `v` from the waist to the hem; the hem is cut in one long curve with round corners. */
const tailPoint = (u, v, extra) => {
  const x = abs(u - 0.5) * 2;
  const corner = 1 - 0.30 * smooth(0.80, 1, x) ** 2 - 0.13 * smooth(0.35, 1, x);
  const theta = PI + (u - 0.5) * 2 * lerp(TAIL, TAIL * 0.86, v);
  const d = 0.012 + v * 0.755 * corner;
  return { theta, d, pos: skirtPoint(theta, d, 0.0022 + TAIL_GAP * smooth(BELT_COVER, 0.06, d) + extra + max(0, d - BELT_COVER) * (0.075 + 0.09 * smooth(0.3, 0.75, d) + 0.034 * cos((u - 0.5) * 2 * PI * TAIL_FOLDS))) };
};
const tailSheet = (extra, outward) => sheet(60, 16, (u, v) => {
  const { theta, d, pos } = tailPoint(u, v, extra);
  return { pos, uv: [u, v], skin: skirtSkin(theta, d) };
}, outward);
const tailOuter = tailSheet(0.0002, fromAxis);
const tailInner = tailSheet(-0.0002, (p) => mul(fromAxis(p), -1));
gold.push(piping([...steps(16).map((v) => [0, 0.04 + 0.96 * v]), ...steps(60).slice(1).map((u) => [u, 1]), ...steps(16).slice(1).map((v) => [1, 1 - 0.96 * v])].map(([u, v]) => { const p = tailPoint(u, v, 0); return { at: p.pos, out: direction(p.theta), skin: skirtSkin(p.theta, p.d) }; }), 0.0024, { around: 4 }));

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
const SMALL = { loop: [0, 0, 0.5, 0.25], lining: [0, 0.25, 0.5, 0.5], tail: [0.5, 0, 0.75, 0.5], knot: [0.75, 0, 1, 0.25], gem: [0.75, 0.25, 1, 0.5], petal: [0, 0.5, 0.25, 1], inner: [0.25, 0.5, 0.5, 1], leaf: [0.5, 0.5, 0.75, 1], disc: [0.75, 0.5, 1, 0.75], drop: [0.75, 0.75, 1, 1] };

// ---- detached sleeves: closed tubes around the arm that open into bells
const cloth = pieces(partOf(B, /Shoes/));
const FLUTES = 6;
const GATHERS = 18;
const SLEEVE = { top: 0.158, cuff: 0.208, hem: 0.532 };
const arms = Object.fromEntries(["L", "R"].map((s) => [s, bodyPieces.find((p) => p.y[0] > 1.1 && p.pos.length > 400 && (s === "L" ? p.x[0] > 0 : p.x[1] < 0))]));
function sleeve(s) {
  const x0 = s === "L" ? 1 : -1;
  const arm = arms[s];
  bone(`Sleeve_${s}_0`, `J_Bip_${s}_LowerArm`, [x0 * 0.40, 1.216, -0.021]);
  bone(`Sleeve_${s}_1`, `Sleeve_${s}_0`, [x0 * 0.56, 1.216, -0.021]);
  springs.push({ name: "Sleeve", colliderGroups: [], joints: [
    { node: `Sleeve_${s}_0`, hitRadius: 0.02, stiffness: 3, gravityPower: 0.25, gravityDir: [0, -1, 0], dragForce: 0.5 }, { node: `Sleeve_${s}_1` },
  ] });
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
    const loose = 0.047 + 0.006 * sin(clamp((out - 0.21) / 0.1) * PI) + 0.044 * smooth(0.34, SLEEVE.hem, out) ** 1.15;
    // Loose cloth bends over a wider stretch than the elbow, so it does not crease into itself.
    const loosely = smooth(0.25, 0.29, out);
    const around = [-0.055, -0.03, 0.03, 0.055].map((x) => [slice(out + x).skin, loosely]);
    return { out, middle, loosely, skin: mixSkins([[skin, 1], ...around.filter(([, w]) => w)]), r: lerp(fitted, max(loose, fitted), smooth(SLEEVE.cuff, 0.25, out)), open: smooth(0.25, SLEEVE.hem, out) };
  };
  const ROWS = 26;
  const profile = Array.from({ length: ROWS + 1 }, (_, i) => row(i / ROWS));
  const tube = (from, inset, inward) => sheet(from ? 36 : 72, ROWS - from + (from ? 0 : 1), (u, v) => {
    // The first ring of the outer tube is the rolled edge, tucked against the arm.
    const index = from ? from + round(v * (ROWS - from)) : max(0, round(v * (ROWS + 1)) - 1);
    const lip = !from && v === 0;
    const { out, middle, skin, loosely, r, open } = profile[index];
    const a = u * 2 * PI;
    // Gathers where the cuff holds it, six broad folds where it opens.
    const flute = 0.0085 * open ** 1.7 * cos(a * FLUTES) + 0.0022 * smooth(SLEEVE.cuff, 0.222, out) * (1 - smooth(0.24, 0.34, out)) * cos(a * GATHERS);
    const radius = (lip ? r - 0.0075 : r + flute) - inset * lerp(1, 0.4, smooth(ROWS * 0.6, ROWS * 0.8, index)) * (1 - smooth(ROWS - 2, ROWS, index)); // wide at the elbow, where it bends; both layers meet at the hem
    const p = [x0 * out, middle[0] + cos(a) * radius, middle[1] + sin(a) * radius];
    const free = 0.8 * smooth(0.38, 0.47, out);
    const own = mixSkins([[skinFrom(arm, p, 8), lerp(0.4, 0.1, loosely)], [skin, lerp(0.6, 0.9, loosely)]]);
    return { pos: p, uv: [u, 0.002 + 0.996 * (index / ROWS)], skin: mixSkins([[own, 1 - free], [[[`Sleeve_${s}_0`, 1]], free]]) };
  }, (p) => mul([0, p[1] - profile[ROWS / 2].middle[0], p[2] - profile[ROWS / 2].middle[1]], inward ? -1 : 1));
  // Below the hem hangs a thin veil in small waves.
  const last = profile[ROWS];
  const veil = sheet(96, 3, (u, v) => {
    const a = u * 2 * PI;
    const out = last.out - 0.006 + 0.036 * v;
    const radius = last.r + 0.0085 * cos(a * FLUTES) - 0.0022 + 0.010 * v + 0.0042 * v * cos(a * 24);
    const p = [x0 * out, last.middle[0] + cos(a) * radius, last.middle[1] + sin(a) * radius];
    return { pos: p, skin: [[`Sleeve_${s}_0`, 0.8], [`J_Bip_${s}_LowerArm`, 0.2]] };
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
  return { outer: tube(0, 0, false), lining: tube(4, 0.0055, true), veil };
}
const sleeves = ["L", "R"].map(sleeve);

// ---- boots: official shoes plus a shaft taken from the lower leg
const SHOES = [0.49, 0, 0.64, 0.13];
const shoes = cloth.filter((p) => p.u[0] >= 0.5 && p.v[1] < 0.125).map((p) => crop(p, SHOES));
const SHAFT_TOP = 0.36;
const shafts = bodyPieces.filter((p) => p.y[1] > 0.7 && p.y[0] < 0.2 && p.y[0] > 0.1).flatMap((leg) => {
  const cutLeg = subset(leg, (tri) => tri.every((v) => leg.pos[v][1] < SHAFT_TOP));
  const [u0, u1] = leg.x[1] > 0.05 ? [leg.u[1], leg.u[0]] : leg.u;
  const foot = min(...cutLeg.pos.map((p) => p[1]));
  const wall = (part, inset) => {
    const pushed = push(part, (p) => 0.007 - inset + 0.007 * smooth(0.24, 0.35, p[1]) + 0.012 * (1 - smooth(0.14, 0.19, p[1])));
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
const addBow = (options, bright = gold) => { const { cloth, cords } = softBow({ boxes: SMALL, ...options }); small.push(...cloth); bright.push(...cords); };
{
  const y = 1.216;
  const skin = [[CHEST, 1]];
  const normal = unit([0, 0.34, 1]);
  const up = [0, 1, 0];
  const centre = add(clothAt(0, y).pos, mul(normal, 0.003));
  addBow({ centre, normal, up, size: 0.068, skin, tails: 1.15, spread: 0.46, piped: 0.0011, knot: false, rest: (p) => lie(p, 0.0135) });
  const heart = add(centre, mul(normal, 0.0125));
  gold.push(...setting(heart, normal, up, 0.0118, 0.0138, 0.0021, skin, { beads: 12, bead: 0.0017 }));
  gems.push(gem(heart, normal, up, 0.0110, 0.0130, 0.0078, skin, SMALL.gem));
  small.push(gem(add(heart, mul(normal, -0.004)), normal, up, 0.0125, 0.0145, 0.003, skin, SMALL.knot));
  const low = add(heart, mul(cross(normal, unit(cross(up, normal))), -0.0175));
  gems.push(pendant(low, normal, up, 0.0042, 0.0165, skin, SMALL.drop));
  gold.push(gem(low, normal, up, 0.0022, 0.0022, 0.002, skin, undefined, 8, 2));
  // Buttons down the front.
  for (const h of [1.158, 1.137, 1.117]) { const { pos, skin: own } = clothAt(0, h, 0.0004); gold.push(gem(pos, [0, 0, 1], up, 0.0034, 0.0034, 0.0022, own, undefined, 12, 3)); }

  const hips = [[HIPS, 1]];
  addBow({ centre: [0, 0.998, 0.034 - ringAt(BELT[3].ring, PI) - 0.010], normal: [0, 0, -1], up, size: 0.118, skin: hips, tails: 2.3, spread: 0.40, piped: 0.0015, rise: 0.06 });
  // The clasp: a gem in a plate with a crystal of snow behind it.
  const { at: buckle } = beltPoint(0, 0.995, 0.0098);
  const front = [0, 0, 1];
  for (let k = 0; k < 6; k++) { const a = (k * PI) / 3; const way = [sin(a), cos(a), 0]; gold.push(piping([0.010, 0.021, 0.0265].map((d, i) => ({ at: add(buckle, add(mul(way, d), [0, 0, -0.001])), out: front, skin: hips, size: [1, 0.9, 0.15][i] })), 0.0019, { around: 5 })); for (const m of [1, -1]) { const b = a + m * 1.05; gold.push(piping([[0, 0.8], [0.0075, 0.1]].map(([d, size]) => ({ at: add(buckle, add(add(mul(way, 0.0165), [sin(b) * d, cos(b) * d, 0]), [0, 0, -0.001])), out: front, skin: hips, size })), 0.0016, { around: 5 })); } }
  gold.push(...setting(buckle, front, up, 0.0118, 0.0136, 0.0022, hips, { beads: 0 }));
  gems.push(gem(buckle, front, up, 0.0110, 0.0128, 0.0070, hips, SMALL.gem));
  for (let k = 1; k < 16; k++) { const theta = 0.12 + (k / 16) * (2 * PI - 0.24); if (abs(theta - PI) < 0.35) continue; const p = beltPoint(theta, 0.996, 0.0072); gold.push(gem(p.at, p.out, up, 0.0036, 0.0058, 0.0020, p.skin, undefined, 4, 2)); }
}
// How far the hair reaches from a point along a direction, so that ornaments sit on top of it.
const hairPoints = [...locks.front, ...locks.back].flatMap((h) => h.pos);
const hairGold = [];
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
    return { out: unit([0, 0.05, -1]), at: [0, y, -0.06 - max(reachOf(from, [0, 0, -1], 0.022), 0.05) - 0.003], width: 0.0158 - 0.0009 * i };
  })];
  plaits.push(...plait(hang, 8, (p) => skinFrom(longHair, p, 10)));
  const end = hang.at(-1);
  const tip = Array.from({ length: 5 }, (_, i) => ({ out: end.out, at: add(end.at, [0, -0.016 * i, -0.001 * i]), width: [0.010, 0.015, 0.014, 0.009, 0.002][i] }));
  plaits.push(...plait(tip, 0.5, (p) => skinFrom(longHair, p, 10)));
  const normal = [0, 0.05, -1];
  const up = [0, 1, 0];
  addBow({ centre: add(knot.at, mul(knot.out, 0.010)), normal, up, size: 0.088, skin: [[HEAD, 1]], tails: 2.1, spread: 0.55, piped: 0.0013, rise: 0.16 }, hairGold);
  addBow({ centre: add(end.at, [0, 0.004, -0.012]), normal, up, size: 0.034, skin: skinFrom(longHair, end.at, 10), tails: 1.5, spread: 0.5, piped: 0.0008 }, hairGold);
}
// Crystals of snow in gold on her left temple, opposite the flower.
for (const [theta, y, size] of [[0.80, 0.102, 0.0150], [0.99, 0.072, 0.0105], [0.72, 0.066, 0.0078]]) {
  const from = add(at(HEAD), [0, y, 0]);
  const normal = unit([sin(theta), 0.22, cos(theta)]);
  const centre = add(from, mul(normal, reachOf(from, normal, 0.014) + 0.0022));
  const side = unit(cross([0, 1, 0], normal));
  const up = cross(normal, side);
  const skin = [[HEAD, 1]];
  const spoke = (a, d) => add(mul(side, sin(a) * d * size), mul(up, cos(a) * d * size));
  for (let k = 0; k < 6; k++) {
    const a = (k * PI) / 3 + 0.12;
    hairGold.push(piping([[0.1, 1], [0.75, 0.85], [1, 0.12]].map(([d, w]) => ({ at: add(centre, spoke(a, d)), out: normal, skin, size: w })), size * 0.09, { around: 4 }));
    for (const m of [1, -1]) for (const [d, long] of [[0.40, 0.22], [0.66, 0.28]]) hairGold.push(piping([[0, 0.8], [1, 0.15]].map(([t, w]) => ({ at: add(add(centre, spoke(a, d)), spoke(a + m * 1.0, long * t)), out: normal, skin, size: w })), size * 0.075, { around: 3 }));
  }
  hairGold.push(...setting(centre, normal, up, size * 0.24, size * 0.24, size * 0.06, skin, { sides: 14, around: 4 }));
  hairGems.push(gem(centre, normal, up, size * 0.23, size * 0.23, size * 0.2, skin, SMALL.gem, 12, 3));
}
{
  const centre = add(at(HEAD), [0, 0.095, 0.01]);
  const normal = unit([-0.76, 0.30, 0.58]);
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
  addBow({ centre: add(origin, mul(normal, -0.002)), normal, up: [0, 1, 0.1], size: 0.050, skin: [[HEAD, 1]], tails: 1.9, spread: 0.45, piped: 0.0009, depth: 0.17 }, hairGold);
  for (const a of [2.5, 0.7]) petals.push(petal(a, 0.036, 0.009, 0.004, 0.010, SMALL.leaf, 0.008));
  for (let i = 0; i < 6; i++) petals.push(petal((i / 6) * 2 * PI + 0.2, 0.027, 0.0118, 0.013, 0.008, SMALL.petal, 0.003, add(origin, mul(normal, 0.005))));
  for (let i = 0; i < 6; i++) petals.push(petal(((i + 0.5) / 6) * 2 * PI + 0.2, 0.018, 0.008, 0.014, 0.003, SMALL.inner, 0.002, add(origin, mul(normal, 0.006))));
  hairGold.push(...setting(add(origin, mul(normal, 0.0105)), normal, up, 0.0032, 0.0032, 0.0008, [[HEAD, 1]], { beads: 7, bead: 0.0013, sides: 14, around: 4 }));
  hairGems.push(gem(add(origin, mul(normal, 0.0105)), normal, up, 0.0032, 0.0032, 0.0032, [[HEAD, 1]], SMALL.gem, 12, 3));
}

// ---------------------------------------------------------------- paint
// Two flat tones of each cloth and the colour of the lines drawn on it. `light` is a seam that catches the light.
const WHITE = { lit: "#f5f3fa", shade: "#d3cce3", ink: "#776e9c" };
const NAVY = { light: "#6660b0", lit: "#3b3785", shade: "#2a2666", ink: "#15123c" };
const GOLDEN = ["#6b4319", "#e9bd59", "#f8dc92"];
const paint = {};
const draw = (w, h, content, box) => png(sharp(svg(w, h, content, box)));
const solid = (w, h, content, box) => png(sharp(svg(w, h, content, box)).removeAlpha());
Object.assign(paint, await hairPaint());

const fair = (p) => mix(p, [244, 206, 197], 0.5);
const SCALP = rgb("#a39ec8");
{
  const skin = recolour(await cut(A.image("Face_00", "_MainTex"), SKIN_CROP, 2048, 2048), (p, x, y) => {
    const dark = y < 0.63 && abs(x - 0.5) > 0 ? 1 - smooth(0.42, 0.66, luma(p)) : 0;
    // Only the eye openings stay transparent; a transparent border would leak through the seams.
    const eye = abs(abs(x - 0.5) - 0.158) < 0.08 && y > 0.45 && y < 0.62;
    return p[3] < 128 && !eye ? [...fair([250, 226, 205]), 255] : [...mix(fair(p.slice(0, 3)), SCALP, dark), p[3]];
  });
  paint.face = await paintOver(await encode(skin), 2048, 2048, [`<defs>
    ${radialGradient("b", [[0, "#ff8596", 0.36], [0.5, "#ff93a0", 0.2], [1, "#ff9da8", 0]])}${radialGradient("l", [[0, "#ee7f8b", 0.42], [1, "#f0909a", 0]])}
    <filter id="f"><feGaussianBlur stdDeviation="22"/></filter></defs>
    <ellipse cx="348" cy="668" rx="104" ry="58" fill="url(#b)"/><ellipse cx="676" cy="668" rx="104" ry="58" fill="url(#b)"/>
    <path d="M190 300 Q512 210 834 300 L800 450 Q700 392 512 410 Q324 392 224 450Z" fill="#e9998a" fill-opacity=".34" filter="url(#f)"/><ellipse cx="512" cy="777" rx="58" ry="13" fill="url(#l)"/><path d="M452 774 Q482 777 512 775 Q542 777 572 774" fill="none" stroke="#8e3b45" stroke-width="2.6" stroke-linecap="round"/>
    ${[-26, -8, 10].map((d) => `<path d="M${352 + d} 690l14 -26M${672 + d} 690l14 -26" stroke="#f0707f" stroke-opacity=".4" stroke-width="2.6" stroke-linecap="round"/>`).join("")}`, "atop", "0 0 1024 1024"]);
  paint.faceNormal = await png(sharp(await encode(await cut(B.image("Face_00", "_BumpMap"), SKIN_CROP, 512, 512))).removeAlpha());
  paint.faceOutline = await png(sharp(await encode(await cut(B.image("Face_00", "_OutlineWidthTexture"), SKIN_CROP, 128, 128))).removeAlpha());
}
{
  const LASH = ramp([0, "#150c2c"], [0.25, "#2a1a4e"], [0.5, "#4b3177"], [0.8, "#9a74b4"]);
  const BROW = ramp([0.3, "#6d6592"], [0.6, "#8f88b4"], [0.9, "#a9a3c8"]);
  const parts = await cut(A.image("FaceMouth", "_MainTex"), FACE_PARTS, 1024, 2048);
  const lashes = await cut(B.image("FaceMouth", "_MainTex"), FACE_PARTS, 1024, 2048);
  lashes.data.copy(parts.data, 1024 * 1024 * 4, 1024 * 1024 * 4); // lashes and the inside of the mouth
  recolour(parts, (p, x, y) => {
    if (y < 0.25) return [...BROW(luma(p)), p[3]];
    if (y > 0.5 && y < 0.75) return [...LASH(luma(p) * 0.8), p[3]];
    if (y < 0.5) return [...mix(p.slice(0, 3), rgb("#f4f1ff"), 0.35), p[3]];
    return p;
  });
  // Inside of the mouth: dark at the throat, a tongue that lightens to its tip with a centre line.
  paint.faceParts = await paintOver(await encode(parts), 1024, 2048, [`<defs>${linearGradient("t", [[0, "#5a1826", 0.92], [0.45, "#8e3040", 0.55], [1, "#f2909a", 0.15]], 'x1="0" y1="0" x2="1" y2="0"')}${linearGradient("k", [[0, "#4a1220", 0.9], [0.6, "#7a2838", 0.7], [1, "#a84654", 0.4]])}</defs>
    <rect x="256" y="1628" width="160" height="164" fill="url(#t)"/><path d="M262 1710H384" stroke="#8a2c3a" stroke-opacity=".35" stroke-width="4" stroke-linecap="round"/><path d="M340 1672Q392 1676 400 1700" stroke="#ffd3d3" stroke-opacity=".8" stroke-width="7" fill="none" stroke-linecap="round"/>
    <rect y="1792" width="512" height="256" fill="url(#k)"/>`, "atop"]);
}
{
  // The official iris keeps its drawing; only its light is remapped to violet.
  const VIOLET = ramp([0.1, "#170b36"], [0.22, "#2c1767"], [0.36, "#5a35bd"], [0.52, "#8d5cf2"], [0.68, "#c08bff"], [0.84, "#eac4ff"], [1, "#fff3ff"]);
  const eyes = recolour(await cut(B.image("EyeIris", "_MainTex"), EYES, 2048, 2048), (p, x, y) => (y < 0.45 ? [0, 0, 0, 0] : [...VIOLET(luma(p) * 0.98), p[3]]));
  paint.eyes = await paintOver(await encode(eyes), 2048, 2048, [[519, 1529].map((x) => `
    <ellipse cx="${x - 76}" cy="608" rx="66" ry="54" fill="#fff" transform="rotate(-24 ${x - 76} 608)"/><circle cx="${x + 82}" cy="762" r="30" fill="#fff" fill-opacity=".95"/><circle cx="${x + 6}" cy="556" r="16" fill="#fff" fill-opacity=".9"/>
    <path d="M${x - 88} 776q88 78 176 0q-88 44 -176 0Z" fill="#f6dcff" fill-opacity=".55"/>`).join("")]);
}

// Body skin, stockings and shorts, from the official fair body texture (2048 px for u 0..0.5, v 0.5..1).
const BODY_CROP = [0, 0.5, 0.5, 1];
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
    if (legs(x) && y >= 0.485) {
      const u = x < 0.5 ? x / 0.24 : (1 - x) / 0.24;
      if (y < 0.553) return [...rgb("#2a2160"), 255];
      if (y > 0.592) return [...STOCKING(l), 255];
      return [...mix(rgb("#fdeee4"), rgb("#f1c4b2"), 0.75 * abs(u - 0.62) ** 1.3 * 1.6), 255];
    }
    if (y > 0.775 && x > 0.355 && x < 0.645 && !(p[2] > p[0] && luma(p) > 0.3)) return [...(luma(p) < 0.6 ? SCALP : fair(p.slice(0, 3))), 255];
    if (y > 0.44 && y < 0.79 && x > 0.241 && x < 0.759 && !(y > 0.715 && (x < 0.32 || x > 0.68))) return [...STOCKING(l * 0.8), 255];
    if (y > 0.79 && p[2] > p[0]) return [...NAIL(l), 255];
    return [...fair(p.slice(0, 3)), 255];
  });
  // Her stockings: one flat tone and a shade that turns with the leg.
  const stocking = (m) => {
    const X = (u) => (m > 0 ? u : 2048 - u);
    return `<rect x="${m > 0 ? 0 : 1554}" y="1212" width="494" height="836" fill="${NAVY.lit}"/>
      <path d="M${X(0)} 1212H${X(120)}Q${X(70)} 1600 ${X(120)} 2048H${X(0)}Z M${X(494)} 1212H${X(430)}Q${X(462)} 1600 ${X(420)} 2048H${X(494)}Z" fill="${NAVY.shade}"/>
      ${[40, 160, 280, 400].map((x) => crystal(X(x), 1318, 17, "#6660b0", { heart: false })).join("")}`;
  };
  const garter = (x0) => `<rect x="${x0}" y="1190" width="494" height="78" fill="${NAVY.shade}"/><path d="M${x0} 1268${"q13 20 26 0".repeat(19)}V1240H${x0}Z" fill="${WHITE.lit}" stroke="${WHITE.ink}" stroke-width="2.4"/><rect x="${x0}" y="1196" width="494" height="56" fill="${NAVY.shade}"/>${cord(`M${x0} 1198H${x0 + 494}`, 10, GOLDEN)}${cord(`M${x0} 1254H${x0 + 494}`, 10, GOLDEN)}
    ${Array.from({ length: 9 }, (_, k) => crystal(x0 + 30 + k * 54, 1226, k % 2 ? 11 : 20, "#e4c37a", { turn: k % 2 ? 30 : 0 })).join("")}`;
  paint.body = await paintOver(await encode(image), 2048, 2048, [`<defs>${linearGradient("c", [[0, "#e58f7c", 0.62], [0.55, "#ee9f8c", 0.34], [1, "#f3b09f", 0]])}<filter id="s"><feGaussianBlur stdDeviation="13"/></filter></defs>
    <path d="M860 0H1190V170Q1110 250 1024 262Q940 250 860 170Z" fill="url(#c)" filter="url(#s)"/>
    <path d="M936 300q44 26 70 24M1112 300q-44 26 -70 24" stroke="#e8a592" stroke-opacity=".7" stroke-width="7" fill="none" stroke-linecap="round"/>
    ${stocking(1)}${stocking(-1)}${garter(0)}${garter(1554)}
    ${[0, 1554].map((x0) => `<path d="M${x0} 1128 ${"q13 24 26 0 ".repeat(19)}V1120H${x0}Z" fill="#2a2160"/>${cord(`M${x0} 1122H${x0 + 494}`, 6, GOLDEN)}`).join("")}`]);
}

// ---- the white top, unrolled around her: x is the angle, the front in the middle
{
  const [W, H] = [2048, 1024];
  const px = ([theta, y]) => [(theta / (2 * PI) + 0.5) * W, (0.002 + 0.996 * chest.v(y)) * H];
  const both = (make) => [1, -1].map((m) => make((points) => points.map(([t, y]) => px([m * t, y])), m)).join("");
  const arm = [...ARM_FRONT, ...[...ARM_BACK].reverse().slice(1)].filter((_, i) => i % 3 === 0);
  const edge = (list) => `M${list.map((p) => p.map((x) => x.toFixed(1)).join(" ")).join("L")}`;
  const placket = 0.125;
  paint.bodice = await solid(W, H, `<rect width="${W}" height="${H}" fill="${WHITE.lit}"/>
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
      ${[0.050, 0.088].map((t) => `<path d="${line(to([[t, 1.268], [t, 1.18], [t, 1.04]]))}" fill="none" stroke="${WHITE.ink}" stroke-width="2.4"/>`).join("")}`)}`);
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
  paint.collar = await solid(1024, 128, `<rect width="1024" height="128" fill="${NAVY.lit}"/><path d="M0 0H1024V44Q900 24 780 40T512 34T240 44T0 34Z" fill="${NAVY.shade}"/>${Array.from({ length: 12 }, (_, k) => crystal((k + 0.5) * 1024 / 12, 66, k % 2 ? 13 : 25, "#e4c37a", { turn: k % 2 ? 30 : 0 })).join("")}`);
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
  paint.sleeveLining = await solid(256, 256, `<rect width="${W}" height="${H}" fill="#a79fcb"/>${wrapped(Array.from({ length: FLUTES }, (_, k) => { const x = (k / FLUTES) * W; return `<path d="M${x} 700Q${x - 40} 1500 ${x - 90} ${H}H${x + 90}Q${x + 40} 1500 ${x} 700Z" fill="#8d84b8"/>`; }).join(""))}<rect y="${hem}" width="${W}" height="${H}" fill="#8d84b8"/>`, `0 0 ${W} ${H}`);
  // The veil under it, thin enough to take the colour of what is behind.
  const n = 48;
  const c = W / n;
  const wave = `M0 0V196${`q${c / 2} 54 ${c} 0`.repeat(n)}V0Z`;
  paint.veil = await draw(1024, 128, `<path d="${wave}" fill="#e3e4f6"/>${Array.from({ length: 24 }, (_, k) => { const x = (k + 0.5) * W / 24; return `<path d="M${x} 20Q${x - 16} 120 ${x - 22} 236H${x + 20}Q${x + 14} 120 ${x} 20Z" fill="#c3c4e2"/>`; }).join("")}<path d="M0 196${`q${c / 2} 54 ${c} 0`.repeat(n)}" fill="none" stroke="#ffffff" stroke-width="13"/><path d="M0 168H${W}" stroke="#ffffff" stroke-width="5"/>${Array.from({ length: n }, (_, k) => `<circle cx="${(k + 0.5) * c}" cy="196" r="7" fill="#8a8ab8"/>`).join("")}`, `0 0 ${W} 256`);
}
{
  // Hair of the plait: flat, with shade where a strand goes under the next and one line along it.
  paint.plait = await solid(256, 512, `<rect width="256" height="512" fill="#e7e4f1"/><path d="M0 0H60Q36 256 60 512H0Z M256 0H214Q238 256 214 512H256Z" fill="#c3bada"/>${stroke(120, 40, 380, 16, 8, "#6c6388")}`);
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
  const box = (x, y, w, h, content) => `<svg x="${x}" y="${y}" width="${w}" height="${h}" viewBox="0 0 100 100" preserveAspectRatio="none">${content}</svg>`;
  // A loop runs from the knot (left) around its end (middle) and back behind: its gathers open from the knot.
  const gathers = (m) => {
    const X = (x) => (m > 0 ? x : 100 - x);
    const run = (y0, y1, x1, w, colour, how) => ink([[X(0), y0], [X(x1 * 0.5), lerp(y0, y1, 0.45)], [X(x1), y1]], w, colour, how);
    return [[40, 14, 33, 13], [62, 88, 30, 14]].map((a) => run(...a, NAVY.shade, { belly: 0.3, blunt: 0.5 })).join("")
      + [[38, 9, 30, 2.6], [45, 30, 38, 2.4], [55, 64, 34, 2.4], [63, 92, 27, 2.6]].map((a) => run(...a, NAVY.ink, { belly: 0.4, blunt: 0.8 })).join("");
  };
  paint.small = await solid(1024, 1024, `<rect width="1024" height="1024" fill="${NAVY.lit}"/>
    ${box(0, 0, 512, 256, `<rect width="100" height="100" fill="${NAVY.lit}"/><path d="M50 0Q44 30 47 55T44 100H100V0Z" fill="${NAVY.shade}"/>${gathers(1)}${gathers(-1)}`)}
    ${box(0, 256, 512, 256, `<rect width="100" height="100" fill="#a79fcb"/><path d="M0 30Q30 40 100 20V0H0Z" fill="#8d84b8"/><path d="M0 50Q30 46 50 30M0 56Q30 62 50 80M100 50Q70 46 50 30" stroke="#554c80" stroke-width="1.6" fill="none"/>`)}
    ${box(512, 0, 256, 512, `<rect width="100" height="100" fill="${NAVY.lit}"/><path d="M0 0H44Q26 30 34 55T26 100H0Z" fill="${NAVY.shade}"/>${ink([[46, 0], [30, 30], [36, 58], [28, 92]], 4, NAVY.ink, { belly: 0.2, blunt: 0.8 })}${ink([[62, 0], [70, 22], [64, 46]], 3.4, NAVY.ink, { belly: 0.2, blunt: 0.8 })}`)}
    ${box(768, 0, 256, 256, `<rect width="100" height="100" fill="${NAVY.lit}"/><path d="M0 0H34Q22 50 34 100H0Z" fill="${NAVY.shade}"/>${[30, 48, 68].map((x, k) => ink([[x + 4, 0], [x - 3, 50], [x + 4, 100 - k * 14]], 4, NAVY.ink, { belly: 0.5, blunt: 0.7 })).join("")}`)}
    ${box(768, 256, 256, 256, `<rect width="100" height="100" fill="#1f0b5e"/><ellipse cx="50" cy="51" rx="43" ry="43" fill="#4a1fb4"/><path d="M50 12L76 30L82 60L62 86H38L18 60L24 30Z" fill="#6a35dc"/><path d="M18 60L38 86H62L82 60L62 66H38Z" fill="#b884ff"/><path d="M38 86H62L56 70H44Z" fill="#e9d0ff"/><path d="M24 30L50 12L76 30L62 42H38Z" fill="#34138c"/><path d="M38 42H62L68 58L50 72L32 58Z" fill="#8450ee"/><path d="M24 30L38 42L32 58L18 60M76 30L62 42L68 58L82 60M32 58L38 86M68 58L62 86" stroke="#d9baff" stroke-width="1.5" fill="none"/><path d="M27 24Q36 14 48 15L40 30L30 34Z" fill="#ffffff"/><circle cx="68" cy="70" r="3.4" fill="#fff"/>`)}
    ${box(0, 512, 256, 512, `<rect width="100" height="100" fill="#f7f4ff"/><path d="M0 0H100V20Q76 26 66 52Q58 22 50 58Q42 22 34 52Q24 26 0 20Z" fill="#b69ff0"/><path d="M0 0H100V8Q64 12 50 32Q36 12 0 8Z" fill="#7d5fd2"/>${ink([[50, 20], [50, 60], [50, 92]], 3, "#a58de2", { belly: 0.2 })}${ink([[42, 16], [28, 50], [30, 78]], 2.4, "#a58de2")}${ink([[58, 16], [72, 50], [70, 78]], 2.4, "#a58de2")}<path d="M0 20Q14 60 8 100H0Z" fill="#d9cff5"/>`)}
    ${box(256, 512, 256, 512, `<rect width="100" height="100" fill="#d9c9fb"/><path d="M0 0H100V26Q70 26 50 62Q30 26 0 26Z" fill="#8d6fe0"/>${ink([[50, 10], [50, 50], [50, 90]], 4, "#6a4fc0", { belly: 0.2 })}`)}
    ${box(512, 512, 256, 512, `<rect width="100" height="100" fill="#8cc3bd"/><path d="M0 0H50V100H0Z" fill="#5f9c9c"/>${ink([[50, 0], [50, 50], [50, 98]], 5, "#2f5f63", { belly: 0.1, blunt: 1 })}${[24, 44, 64].map((y) => ink([[50, y], [70, y + 6], [88, y + 20]], 2.4, "#2f5f63")).join("")}`)}
    ${box(768, 768, 256, 256, `<rect width="100" height="100" fill="#4a1fb4"/><path d="M0 0H42L30 40L44 100H0Z" fill="#2a1078"/><path d="M42 0H62L70 40L52 100L36 40Z" fill="#8450ee"/><path d="M36 44H70L52 100Z" fill="#c79bff"/><path d="M42 8L56 6L60 30L44 34Z" fill="#fff"/>`)}`);
}

// ---------------------------------------------------------------- materials
const textures = Object.keys(paint);
const texture = (name) => ({ index: textures.indexOf(name) });
const material = materials(texture);
const SKIN = { shade: "#f6cfc8", outlineColour: "#7a4034", shift: 0.15, twoSided: false };
const CLOTH = { made: "cloth", alpha: "OPAQUE", outline: 0.0008, outlineColour: "#4b4368", shift: 0.10, toony: 0.92, shade: "#cdc5e4" };
const DARK = { ...CLOTH, outlineColour: "#131033", shade: "#a099cc" };
const METAL = { made: "metal", alpha: "OPAQUE", twoSided: false, outline: 0.0006, outlineColour: "#4a2d12", shift: 0, toony: 0.8, shade: "#b87a3e" };
const JEWEL = { made: "eye", alpha: "OPAQUE", twoSided: false, outline: 0.0004, outlineColour: "#1f0b5e", shade: "#ffffff" };
const HAIR = { made: "hair", light: "hairLight", alpha: "OPAQUE", twoSided: false, shade: "#c9bfe0", outline: 0.0007, outlineColour: "#564d70", shift: 0.10, toony: 0.9 };
const shared = {
  faceParts: material("FaceParts", "faceParts", { twoSided: false, shade: "#f3e6ee" }),
  iris: material("Iris", "eyes", { alpha: "BLEND", twoSided: false, shade: "#ffffff", queue: -2 }),
  shine: material("EyeHighlight", "eyes", { alpha: "BLEND", shade: "#ffffff", queue: -1 }),
  lids: material("LashAndBrow", "faceParts", { alpha: "BLEND", shade: "#ffffff" }),
  face: material("Face", "face", { ...SKIN, normal: "faceNormal", outline: 0.0008, outlineMap: "faceOutline" }),
  body: material("Body", "body", { ...SKIN, alpha: "OPAQUE", outline: 0.0009 }),
  tights: material("Tights", "body", { ...DARK, twoSided: false }),
  bodice: material("Bodice", "bodice", CLOTH),
  corset: material("Corset", "corset", { ...DARK, twoSided: false }),
  collar: material("Collar", "collar", DARK),
  frillSkirt: material("FrillSkirt", "frillSkirt", { ...CLOTH, alpha: "MASK" }),
  whiteSkirt: material("WhiteSkirt", "whiteSkirt", { ...CLOTH, twoSided: false }),
  tail: material("BackPanel", "tail", { ...CLOTH, twoSided: false }),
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
  hairGems: material("HairPinGems", "small", JEWEL),
  hairFront: material("HairFront", "hair", HAIR),
  hairLilac: material("HairLilac", "hair", { ...HAIR, shade: "#d2cbe4", outlineColour: "#4c4269" }),
  plait: material("Plait", "plait", { ...HAIR, light: undefined }),
  hairBack: material("HairBack", "hair", HAIR),
};
// Skin that clothes always cover is left out, with a margin at the edges, so that it can never show through.
const covers = ([x, y, z]) => {
  if (y > 1.258) return false;
  if (y < ARMPIT - 0.014) return true;
  const theta = abs(Math.atan2(x, z - spineZ(y)));
  return theta < armAtHeight(ARM_FRONT, y) - 0.16 || theta > armAtHeight(ARM_BACK, y) + 0.16;
};
const torsoTop = new Set(torso.pos.map((p) => p.join()));
const hidden = (v) => {
  const [x, y] = body.pos[v];
  if (abs(x) > SLEEVE.top && y > 1.1) return abs(x) > SLEEVE.top + 0.022 && abs(x) < 0.33;
  if (y < SHAFT_TOP - 0.05) return true;
  return y > 0.955 && torsoTop.has(body.pos[v].join()) && (y < 0.985 || covers(body.pos[v]));
};
const visibleBody = subset(body, (tri) => !tri.every(hidden));
const inTights = (tri) => tri.every((v) => { const [u, v0] = visibleBody.uv[v]; return (u < 0.1206 || u > 0.3794) && v0 > 0.794; });
const wear = (parts, name) => [parts].flat().map((p) => ({ ...p, material: name }));
const meshes = [
  { name: "Face", parts: [
    ...wear(crop(face.parts, FACE_PARTS), "faceParts"), ...wear(crop(face.skin, SKIN_CROP), "face"), ...wear(crop(face.iris, EYES), "iris"),
    ...wear(crop(face.shine, EYES), "shine"),
    ...wear(Object.entries(face).filter(([key]) => key.startsWith("lid")).map(([, p]) => crop(p, FACE_PARTS)), "lids"),
  ] },
  { name: "Body", parts: [
    ...wear(crop(subset(visibleBody, (tri) => !inTights(tri)), BODY_CROP), "body"), ...wear(crop(subset(visibleBody, inTights), BODY_CROP), "tights"), ...wear(bodice, "bodice"), ...wear(corset, "corset"), ...wear(collar, "collar"), ...wear(frillSkirt, "frillSkirt"), ...wear(whiteSkirt, "whiteSkirt"),
    ...wear(tailOuter, "tail"), ...wear(tailInner, "lining"), ...wear(belt, "belt"), ...wear(sleeves.map((s) => s.outer), "sleeves"), ...wear(sleeves.map((s) => s.lining), "sleeveLining"), ...wear(shoes, "shoes"),
    ...wear(sleeves.map((s) => s.veil), "veil"), ...wear(shafts, "shaft"), ...wear(small, "small"), ...wear(petals, "petals"), ...wear(gold, "gold"), ...wear(gems, "gems"),
  ] },
  { name: "Hair", parts: [...wear(locks.front, "hairFront"), ...wear(locks.inner, "hairLilac"), ...wear(plaits, "plait"), ...wear(hairGold, "hairGold"), ...wear(hairGems, "hairGems"), ...wear(locks.back, "hairBack")] },
  // Her chest as it is under the clothes, for the outfits that are cut on it. Nothing draws it.
  { name: "Chest", apart: true, parts: wear(crop(subset(torso, (tri) => tri.every((v) => torso.pos[v][1] > 0.965)), TORSO), "body") },
];

writeVrm(output, { name: "Neve", version: "2.0", generator: "pi-avatar build-neve", from: B, bones, springs, meshes, shared, paint, targetNames });
