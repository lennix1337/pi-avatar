// Builds models/anim: retargets CC0 clips and authors the rest, then writes the VRMA files, index.json and props.json.
//
//   npm ci --prefix web
//   node scripts/build-anim.mjs <cache dir> [clip ...]
//
// The sources are fetched into <cache dir> on the first run and checked against their sha256.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as M from "./anim/motion.mjs";
import { STANCE, act, alive, breathe, fingers, hand, linger, loosen, narrow, passing, restage, seen, stand, unused } from "./anim/act.mjs";
import { actions, clasp, claspOver, moved, side, sideBack, waist } from "./anim/actions.mjs";
import { bed } from "./anim/bed.mjs";
import { crew } from "./anim/crew.mjs";
import { idles, over, sits, talks, under } from "./anim/daily.mjs";
import { SHAPES } from "./anim/props.mjs";
import { faults, held, reclines, verdict } from "./anim/check.mjs";
import { gaits } from "./anim/gaits.mjs";
import { stances } from "./anim/stances.mjs";
import { stunts } from "./anim/stunts.mjs";

const [cache, ...only] = process.argv.slice(2);
if (!cache) { console.error("usage: node scripts/build-anim.mjs <cache dir> [clip ...]"); process.exit(2); }
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), out = path.join(root, "models/anim"), { PI, sin } = Math;
const COMMIT = "342da14956893dab0d2a4687588c2ce09f423e01", BASE = `https://raw.githubusercontent.com/Mesh2Motion/mesh2motion-app/${COMMIT}/static/assets/human/animations`;
const SOURCES = JSON.parse(fs.readFileSync(path.join(root, "scripts/anim/sources.json"), "utf8"));
async function source(name) {
  const file = path.join(cache, `${name}.glb`);
  if (!fs.existsSync(file)) { const r = await fetch(`${BASE}/${name}.glb`); if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`); fs.mkdirSync(cache, { recursive: true }); fs.writeFileSync(file, Buffer.from(await r.arrayBuffer())); }
  if (crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex") !== SOURCES[name]) throw new Error(`${name}: sha256 differs from scripts/anim/sources.json`);
  return file;
}
const files = Object.fromEntries(await Promise.all(Object.keys(SOURCES).map(async (n) => [n, await source(n)])));
// Poses are solved on the average of the shipped bodies: hands that must meet miss by at most a centimetre on each.
const bodies = ["neve", "carmim"].map((n) => M.skeletonOf(path.join(root, `models/${n}.vrm`)));
M.useSkeleton(Object.fromEntries(M.BONES.map((b) => { const p = bodies.reduce((a, w) => a.add(w[b]), M.V()).divideScalar(bodies.length); if (/^(hips|spine|chest|upperChest|neck|head)$/.test(b)) p.x = 0; return [b, p]; })));
const take = (name, options) => M.retarget(files[name], files["rest-pose"], options);

/** The shared standing pose, breathing: every standing clip starts from it and returns to it. */
const base = (seconds) => {
  const times = Math.max(1, Math.round(seconds / 4)), loop = M.repeat(take("idle-a", { loop: true, speed: (times * 3.1) / seconds }), times);
  M.amplitude(loop, ["head", "neck", ...M.SPINE], 0.8); M.edit(loop, "hips", (q) => q.slerp(new M.Quaternion(), 0.55));
  for (const b of ["leftShoulder", "rightShoulder", ...M.UPPER.filter((x) => /Arm|Hand/.test(x))]) loop.q[b].forEach((q) => q.identity());
  M.add(loop, { hips: [0, 4, 4], spine: [1, -1, -3.6], chest: [0, -1, -2], upperChest: [0, 0, -1.4], head: [0, -1, 1] });
  const m = act(loop, loop.n / M.FPS, { loop: true, left: [[0, side]], right: [[0, sideBack]], plant: false });
  return stand(breathe(alive(restage(m, { keep: 0.7 }), 2.1, 3), 3.9));
};
const BASE_LOOP = base(12), pose = (seconds, spec) => act(spec.loop ? base(seconds) : BASE_LOOP, seconds, spec);

// Hands, by what they do. x is outwards from the midline.
const chin = hand("head", [0.052, -0.09, 0.119], [-0.5, 0.85, -0.15], [-0.6, -0.2, -0.75], [0.5, -1, 0.1]);
const elbow = hand("chest", [-0.03, -0.125, 0.175], [-1, 0.12, 0.05], [0, 0.9, -0.45], [0.8, -0.7, -0.1]);
const heart = hand("chest", [0.045, 0.0, 0.17], [-0.5, 0.75, 0.15], [-0.75, -0.55, -0.2], [0.9, -0.7, 0]);
const cheek = hand("head", [0.055, -0.076, 0.086], [0.28, 1, -0.05], [-0.75, 0.2, -0.65], [0.55, -1, 0.3]);
const behind = hand("hips", [0.06, 0.05, -0.145], [-0.8, -0.6, -0.05], [0, 0, -1], [1, 0.1, -0.5]);
const openLow = (x = 0.2, y = -0.06, z = 0.2) => hand("chest", [x, y, z], [0.35, 0.35, 1], [-0.25, 1, 0.1], [0.55, -1, -0.3]);
const palmUp = (x = 0.23, y = 0.0, z = 0.2) => hand("chest", [x, y, z], [0.55, 0.45, 0.8], [-0.35, 0.8, 0.4], [0.6, -1, -0.3]);
const rise = (x, y, z, tip = 0) => hand("chest", [x, y, z], [tip, 1, 0.05], [0, 0.05, 1], [0.6, -1, -0.3]);

const lap = hand("hips", [0.05, 0.065, 0.2], [-0.55, -0.12, 0.85], [0, -1, -0.1], [1, -0.2, -0.4]), soft = { left: [[0, "soft"]], right: [[0, "soft"]] };
/** Seated: knees together, legs slightly to one side. Hips are an offset in cm from the standing pose. */
const SEAT = { left: { x: 0.0, z: -0.02, turn: -8, pole: [-0.12, 0, 1] }, right: { x: -0.085, z: -0.035, turn: -10, pole: [0.05, 0, 1] } }, HIPS = [-1.6, -34, -30];
const seated = (seconds, turns, arms) => pose(seconds, { loop: true, feet: SEAT, left: [[0, { ...lap, at: [0.085, 0.066, 0.19] }]], right: [[0, { ...lap, at: [0.0, 0.092, 0.225] }]], hips: [[0, ...HIPS], [seconds / 2, HIPS[0] - 0.4, HIPS[1], HIPS[2]]], turns: { hips: [[0, -2, -4, -4]], ...turns }, fingers: soft, ...arms });

const swing = (from, count, step, make) => Array.from({ length: count }, (_, i) => [from + i * step, make(i % 2 ? 1 : -1, 1 - (i / count) * 0.35)]);

/** Head gestures leave the arms alone, so that they can happen in the middle of a sentence. */
const TRUNK = [...M.SPINE, "neck", "head"];

const CLIPS = {
  idle: { kind: "idle", loop: true, emotions: ["neutral", "relaxed", "happy", "serious"], weight: 1, in: 0.6, out: 0.6, make: () => M.clone(BASE_LOOP) },
  idle_hair: {
    kind: "idle", emotions: ["neutral", "relaxed", "embarrassed", "smug"], weight: 0.8, in: 0.5, out: 0.6,
    make: () => {
      const at = (x, y, z, f, p) => hand("head", [x + 0.035, y, z], f, p, [1, -0.15, -0.1]);
      return pose(5.2, {
        left: [[0, 0], [0.25, 0], [1.1, at(0.13, 0.05, 0.12, [-0.35, 0.9, -0.2], [-0.8, 0, -0.6])], [1.6, at(0.125, 0.045, 0.06, [-0.15, 0.7, -0.7], [-1, 0, -0.1])], [2.15, at(0.125, 0.005, 0.0, [0.0, 0.65, -0.8], [-1, 0, 0])], [2.8, at(0.16, -0.1, 0.04, [0.1, 0.85, -0.3], [-1, 0, -0.3])], [3.6, hand("chest", [0.2, -0.08, 0.14], [0.05, -0.2, 1], [-1, -0.3, 0], [0.9, -1, -0.3])], [4.6, 0], [5.2, 0]],
        fingers: { left: [[0, "relaxed"], [1, "soft"], [2.1, "chin", 0.5], [3.2, "soft", 0.5], [4.4, "relaxed", 0.6]] },
        hips: [[0, 0, 0, 0], [1.2, -0.8, 0, 0], [3, -1, -0.2, 0], [4.6, 0, 0, 0], [5.2, 0, 0, 0]],
        turns: { look: [[0, 0, 0, 0], [0.5, 3, 3, 0], [1.3, 5, -6, -8], [2.4, 4, -10, -9], [3.2, -2, -4, -4], [4.4, 0, 0, 0], [5.2, 0, 0, 0]], torso: [[0, 0, 0, 0], [1.4, 1, -3, -2], [3, 0, -2, -2], [4.6, 0, 0, 0], [5.2, 0, 0, 0]] },
      });
    },
  },
  idle_skirt: {
    kind: "idle", emotions: ["neutral", "embarrassed", "happy"], weight: 0.6, in: 0.5, out: 0.6,
    make: () => {
      const at = (x, y, z, f = [0.05, -1, 0.1], p = [-0.4, 0, -1]) => hand("hips", [x, y + 0.04, z], f, p, [0.6, -0.4, -0.6]);
      const run = [[0, 0], [0.2, 0], [0.95, at(0.115, 0.05, 0.12)], [1.55, at(0.14, -0.08, 0.145, [0.12, -1, 0.15])], [2.0, at(0.13, 0.03, 0.13)], [2.6, at(0.17, -0.09, 0.11, [0.2, -1, 0.15], [-0.7, 0, -0.7])], [3.6, 0], [4.4, 0]];
      return pose(4.4, { left: run, right: run.map(([t, k]) => [t && t < 4 ? t + 0.05 : t, k]), fingers: { left: [[0, "relaxed"], [0.9, "flat"], [3.2, "relaxed", 0.6]], right: [[0, "relaxed"], [0.95, "flat"], [3.2, "relaxed", 0.6]] }, hips: [[0, 0, 0, 0], [1, 0, -0.8, -1.4], [2.6, 0, -0.8, -1.2], [3.8, 0, 0, 0], [4.4, 0, 0, 0]], turns: { hips: [[0, 0, 0, 0], [1, 4, 0, 0], [2.6, 4, 0, 0], [3.7, 0, 0, 0], [4.4, 0, 0, 0]], torso: [[0, 0, 0, 0], [0.25, -1, 0, 0], [1.1, 12, 3, 0], [1.9, 11, -3, 0], [2.6, 10, 2, 0], [3.7, -1, 0, 0], [4.4, 0, 0, 0]], look: [[0, 0, 0, 0], [0.8, 17, 5, 2], [2, 17, -5, -3], [2.7, 12, 0, 0], [3.4, -3, 0, 3], [4.4, 0, 0, 0]] } });
    },
  },
  idle_stretch: {
    kind: "idle", emotions: ["bored", "relaxed", "neutral"], weight: 0.5, in: 0.5, out: 0.7,
    make: () => {
      const low = hand("chest", [0.076, -0.17, 0.2], [-0.9, -0.2, 0.25], [0, -0.2, 1], [1, -0.4, -0.2]), mid = hand("head", [0.25, -0.03, 0.15], [-0.45, 0.85, 0.15], [-0.2, 0, 1], [1, -0.3, 0.1]), top = hand("head", [0.1, 0.36, 0.02], [-0.95, 0.15, -0.05], [0, 1, 0.1], [1, 0.1, 0.2]), far = hand("chest", [0.36, 0.22, 0.0], [1, 0.35, 0.05], [0.1, -0.3, 1], [0.5, -1, -0.4]);
      const run = [[0, 0], [0.15, 0], [0.9, low], [1.6, mid], [2.3, top], [3.5, top], [4.1, far], [5, 0], [5.8, 0]];
      return pose(5.8, { left: run, right: run.map(([t, k]) => [t, k && moved(k, 0.004, 0.014, 0.026)]), lift: (_, t) => 0.032 * M.ease((t - 1.7) / 0.7) * (1 - M.ease((t - 3.4) / 0.6)), hips: [[0, 0, 0, 0], [0.8, -0.8, -1.4, 0], [2.4, -1.8, 2.8, 0.8], [3.4, -1.8, 3, 1], [4.2, -1, -1.6, 0], [5, 0, 0.1, 0], [5.8, 0, 0, 0]], turns: { torso: [[0, 0, 0, 0], [0.9, 6, 0, 0], [2.4, -9, 2, 4], [3.1, -10, -2, -6], [3.6, -9, 0, 0], [4.3, 5, 0, 0], [5.1, -1, 0, 0], [5.8, 0, 0, 0]], look: [[0, 0, 0, 0], [0.9, 8, 0, 0], [2.4, -9, 3, 5], [3.4, -8, -3, -6], [4.3, 8, 0, 0], [5, -2, 4, 2], [5.8, 0, 0, 0]] }, fingers: Object.fromEntries(["left", "right"].map((s) => [s, [[0, "relaxed"], [0.9, "chin"], [4.1, "open", 0.4], [5, "relaxed", 0.6]]])) });
    },
  },
  idle_sway: {
    kind: "idle", loop: true, emotions: ["happy", "teasing", "excited", "embarrassed"], weight: 0.9, in: 0.7, out: 0.7,
    make: () => pose(7.2, {
      loop: true, left: [[0, behind]], right: [[0, { ...behind, at: [0.05, -0.02, -0.165] }]],
      hips: [[0, 1.4, 0, 0.6], [1.7, -3.2, -0.5, 0.2], [3.5, 1.8, 0, 0.8], [5.4, -2.6, -0.3, 0]],
      turns: { hips: [[0, 0, 7, 1.6], [1.8, 0, -9, -3.2], [3.6, 0, 8, 1.8], [5.5, 0, -7, -2.6]], torso: [[0, -2, 5, -2], [1.8, -1, -6, 4], [3.6, -3, 6, -2.4], [5.5, -1, -4, 3.2]], look: [[0, 3, -8, -5], [1.7, 0, 10, 6], [3.4, 4, -10, -6], [5.4, -2, 7, 7]] },
      fingers: { left: [[0, "soft"]], right: [[0, "chin"]] },
    }),
  },
  ...stances,
  ...idles(pose),

  talk_calm: {
    kind: "talk", body: "upper", loop: true, emotions: ["neutral", "relaxed", "bored", "confused"], weight: 1, in: 0.45, out: 0.6,
    make: () => pose(9, {
      loop: true,
      right: [[0, claspOver], [0.9, claspOver], [1.5, openLow(0.17, -0.07, 0.19)], [2.3, openLow(0.21, -0.09, 0.2)], [3.0, claspOver], [4.6, claspOver], [5.1, openLow(0.14, -0.03, 0.2)], [5.6, openLow(0.2, -0.06, 0.21)], [6.3, openLow(0.18, -0.08, 0.2)], [7.1, claspOver]],
      left: [[0, clasp], [3.4, clasp], [3.95, openLow(0.19, -0.09, 0.18)], [4.5, clasp], [5.2, moved(clasp, 0.012, 0.015, 0)], [5.8, openLow(0.18, -0.1, 0.18)], [6.6, clasp]],
      hips: [[0, 0, 0, 0], [2, -0.9, 0, 0.3], [4.2, 0.5, 0, 0], [6.2, -0.6, 0, 0.4]],
      turns: { torso: [[0, 1, 0, 0], [1.6, 1, -4, 1], [3.1, 0, 2, 0], [4.1, 1, 4, -1], [5.6, 2, -3, 1], [7.4, 0, 1, 0]], look: [[0, 0, 0, 2], [1.1, 4, -3, 3], [1.7, -1, -4, 4], [2.8, 2, 3, 0], [3.9, -2, 6, -3], [4.7, 3, 2, -2], [5.5, -1, -4, 3], [6.4, 4, -2, 4], [7.6, 0, 2, 0]] },
      fingers: { left: [[0, "wrap"]], right: [[0, "wrap"], [1.5, "open"], [3, "wrap"], [5.2, "open"], [7, "wrap"]] },
    }),
  },
  talk_happy: {
    kind: "talk", body: "upper", loop: true, emotions: ["happy", "excited", "surprised"], weight: 1, in: 0.4, out: 0.55,
    make: () => pose(8, {
      loop: true,
      right: [[0, palmUp(0.2, 0, 0.18)], [0.35, palmUp(0.27, 0.07, 0.19)], [0.9, palmUp(0.23, 0.02, 0.2)], [1.5, { ...heart, at: [0.05, -0.02, 0.16] }], [2.1, { ...heart, at: [0.05, 0.0, 0.155] }], [2.5, palmUp(0.25, 0.05, 0.2)], [2.95, palmUp(0.22, -0.01, 0.2)], [3.6, claspOver], [4.4, rise(0.2, 0.09, 0.17, 0.2)], [4.75, rise(0.24, 0.12, 0.16, 0.45)], [5.1, rise(0.2, 0.1, 0.17, 0.05)], [5.8, palmUp(0.22, 0, 0.19)], [6.8, palmUp(0.18, -0.03, 0.18)]],
      left: [[0, palmUp(0.19, -0.02, 0.18)], [0.42, palmUp(0.27, 0.06, 0.19)], [1, palmUp(0.22, 0, 0.2)], [1.7, palmUp(0.17, -0.05, 0.19)], [2.55, palmUp(0.25, 0.05, 0.2)], [3.05, palmUp(0.21, -0.02, 0.2)], [3.7, clasp], [5.2, moved(clasp, 0.012, 0.015, 0)], [5.9, palmUp(0.23, 0.02, 0.19)], [6.8, palmUp(0.18, -0.03, 0.18)]],
      hips: [[0, 0, 0, 0], [0.4, 0, 0.4, 0.3], [1.4, 1, -0.4, 0], [2.5, -1.4, 0.4, 0.4], [3.6, 0, -0.4, 0], [4.7, -1.8, 0, 0.3], [6.2, 0.8, 0, 0]],
      turns: { torso: [[0, 1, 0, 0], [0.4, -3, 0, 0], [1.4, 2, 5, -2], [2.6, -3, -5, 2], [3.6, 3, 0, 0], [4.7, -1, -4, 4], [6.2, 0, 3, -1]], look: [[0, 3, 0, 0], [0.35, -4, 0, 3], [0.9, 3, -3, 4], [1.6, 2, 6, -7], [2.5, -4, -4, 4], [3.1, 4, -3, 2], [3.8, 6, 2, -3], [4.7, -2, -5, 9], [5.4, 2, -2, 7], [6.1, -2, 5, -4], [7, 4, 2, -2]] },
      fingers: { left: [[0, "open"], [3.6, "soft"], [5.8, "open"]], right: [[0, "open"], [1.5, "soft"], [2.4, "open"], [3.5, "soft"], [4.2, "open"]] },
    }),
  },
  talk_explain: {
    kind: "talk", body: "upper", loop: true, emotions: ["neutral", "smug", "happy", "excited"], weight: 0.9, in: 0.45, out: 0.6,
    make: () => {
      const tip = (y, x = 0.13) => hand("chest", [x, y, 0.17], [-0.1, 1, 0.15], [-0.35, 0, 1], [0.7, -1, -0.1]), flat = (x, y) => hand("chest", [x, y, 0.21], [-0.25, 0.1, 1], [-0.7, -0.7, 0], [0.7, -1, -0.2]), support = { ...elbow, at: [0.03, -0.135, 0.165], palm: [0, 0.25, -1] }, over = { ...support, at: [0.0, -0.09, 0.225] };
      return pose(9.6, {
        loop: true,
        right: [[0, over], [0.6, tip(0.08)], [0.95, tip(0.045)], [1.3, tip(0.09)], [1.75, tip(0.05)], [2.7, flat(0.08, -0.04)], [3.15, flat(0.2, -0.05)], [3.6, flat(0.23, -0.07)], [4.5, palmUp(0.21, -0.03, 0.2)], [5.4, over], [6.6, over], [7.2, palmUp(0.24, 0.02, 0.19)], [8.1, palmUp(0.21, -0.02, 0.19)], [8.9, over]],
        left: [[0, support], [2.2, support], [2.8, flat(0.06, -0.06)], [3.2, flat(0.19, -0.06)], [3.7, flat(0.21, -0.08)], [4.6, palmUp(0.2, -0.05, 0.19)], [5.5, support], [6.1, tip(0.03, 0.15)], [6.5, flat(0.16, -0.03)], [7.3, palmUp(0.23, 0, 0.18)], [8.2, support]],
        hips: [[0, 0, 0, 0], [1, 0.8, 0, 0], [3.3, -1.2, 0, 0.3], [6, 0.6, 0, 0.2], [7.4, -0.8, 0, 0]],
        turns: { torso: [[0, 0, 1, 0], [1, 2, 6, -2], [3.2, 0, -3, 1], [4.8, 1, -5, 1], [6.4, 1, 6, -2], [7.5, -2, -2, 1]], look: [[0, 0, 2, 0], [0.6, -3, 4, -4], [1.4, 5, 4, -5], [2.6, 2, -4, 0], [3.3, -2, -6, 4], [4.6, 3, 4, 3], [6, -3, 6, -5], [7.2, -5, -2, 4], [8.4, 4, 0, 3]] },
        fingers: { left: [[0, "soft"], [2.7, "flat"], [4.5, "open"], [6, "soft"], [7.2, "open"], [8.3, "soft"]], right: [[0, "soft"], [0.5, "point"], [2.5, "flat"], [4.4, "open"], [5.4, "soft"], [7.1, "open"], [8.9, "soft"]] },
      });
    },
  },
  talk_shy: {
    kind: "talk", body: "upper", loop: true, emotions: ["embarrassed", "relaxed"], weight: 1, in: 0.5, out: 0.65,
    make: () => {
      const pair = (x, y, z = 0.17) => hand("chest", [x, y, z], [-0.6, 0.75, 0.1], [-0.6, -0.3, -0.7], [1, -0.7, -0.1]);
      return pose(8.4, {
        loop: true, right: [[0, pair(0.045, -0.09)], [1.4, pair(0.035, -0.07)], [2.6, pair(0.055, -0.1)], [3.3, { ...cheek, at: [0.09, -0.08, 0.088] }], [4.6, { ...cheek, at: [0.088, -0.075, 0.088] }], [5.5, pair(0.045, -0.08)], [7, pair(0.04, -0.06)]], left: [[0, pair(0.04, -0.105)], [1.5, pair(0.045, -0.085)], [3.2, pair(0.02, -0.1, 0.19)], [4.6, pair(0.025, -0.095, 0.19)], [5.6, pair(0.045, -0.095)], [7.1, pair(0.035, -0.075)]],
        hips: [[0, 0.6, 0, 0], [2.1, -1.6, -0.2, -0.3], [4.4, 1, 0, 0], [6.4, -1.4, -0.2, -0.2]],
        turns: { torso: [[0, 3, -4, 0], [2.1, 4, 6, 2], [4.3, 2, -6, -1], [6.4, 4, 4, 2]], look: [[0, 8, 8, 4], [1.2, 3, 2, 6], [2.2, 9, -11, -3], [3.6, 5, 10, -8], [4.8, 7, 14, -7], [5.8, 1, -2, 4], [7, 8, -8, 5]] }, fingers: { left: [[0, "chin"]], right: [[0, "chin"], [3.2, "soft", 0.5], [5.5, "chin", 0.5]] },
      });
    },
  },
  talk_firm: {
    kind: "talk", body: "upper", loop: true, emotions: ["angry", "smug", "teasing"], weight: 1, in: 0.4, out: 0.55,
    make: () => {
      const wag = (x, y = 0.1, lean = 0) => hand("chest", [x, y, 0.2], [lean, 1, 0.35], [-0.3, -0.2, 1], [0.8, -1, -0.1]);
      return pose(8, {
        loop: true, left: [[0, waist]],
        right: [[0, waist], [0.4, waist], [1, wag(0.15, 0.12)], [1.3, wag(0.17, 0.08, 0.25)], [1.6, wag(0.14, 0.11, -0.15)], [1.9, wag(0.17, 0.08, 0.25)], [2.6, palmUp(0.25, 0, 0.18)], [3.5, palmUp(0.22, -0.05, 0.18)], [4.3, waist], [5.6, waist], [6.1, wag(0.12, 0.07)], [6.35, wag(0.12, 0.02)], [6.75, wag(0.14, 0.06)], [7.5, waist]],
        hips: [[0, 0.8, 0, 0], [1.4, 1.4, 0, 0.6], [2.8, -1.6, 0, 0], [4.8, 0.8, 0, 0], [6.4, 1.2, -0.2, 0.8]],
        turns: { torso: [[0, -2, 0, 0], [1.2, 4, 5, -2], [2.7, -3, -6, 2], [4.6, -2, 0, 0], [6.3, 5, 5, -2], [7.4, -1, 0, 0]], look: [[0, -3, 0, 4], [1.2, 5, -2, -4], [2, 3, 2, -6], [2.8, -5, -5, 7], [3.8, -2, -12, 5], [4.8, -4, -8, 2], [6.2, 7, 0, -3], [7, -1, 0, 3]] },
        fingers: { left: [[0, "soft"]], right: [[0, "soft"], [0.9, "point"], [2.5, "open"], [4.2, "soft"], [6, "point"], [7.4, "soft"]] },
      });
    },
  },
  talk_sad: {
    kind: "talk", body: "upper", loop: true, emotions: ["sad", "bored"], weight: 1, in: 0.7, out: 0.8,
    make: () => {
      // Three things she has to get out: a hand to her chest, the other that opens and falls, and the hand on her chest again.
      const hold = hand("chest", [-0.04, -0.08, 0.15], [-0.85, 0.5, 0.1], [0.05, 0.2, -1], [1, -0.7, -0.2]), breast = { ...heart, at: [0.028, 0.006, 0.166] }, press = moved(breast, -0.004, -0.008, -0.014);
      return pose(9, {
        loop: true, left: [[0, hold], [0.8, hold], [1.45, moved(breast, 0.004, 0.022, 0.02)], [1.75, press], [2.7, breast], [3.7, hold], [5.6, hold], [6.35, moved(breast, 0.02, 0.012, 0.035)], [6.7, press], [7.9, breast]],
        right: [[0, side], [2.7, side], [3.45, openLow(0.16, -0.05, 0.21)], [3.8, openLow(0.21, -0.13, 0.19)], [4.7, openLow(0.2, -0.14, 0.17)], [5.7, side], [6.5, side], [7.1, openLow(0.17, -0.13, 0.17)], [8, side]],
        hips: [[0, 0, -0.5, -0.6], [1.75, -0.6, -1.1, -0.6], [3, -1, -0.6, -0.4], [6, 0.6, -0.6, -0.7], [6.8, 0.4, -1.2, -0.7]], turns: { torso: [[0, 6, 1, 0], [1.4, 4, 3, 1], [1.85, 9, 4, 1], [3.3, 4, -2, 0], [3.9, 8, -4, 0], [6.2, 4, 1, -1], [6.8, 9, 1, -1]], look: [[0, 2, 3, 5], [1.4, -1, 6, 7], [1.85, 10, 9, 8], [3.2, 0, -5, 4], [3.85, 9, -6, 7], [5, 2, -8, 4], [6.3, -2, 3, 6], [6.8, 11, 4, 8], [8.2, 4, 2, 6]] }, fingers: { left: [[0, "soft"], [1.6, "flat"], [3.6, "soft"], [6.6, "flat"], [8.4, "soft"]], right: [[0, "relaxed"], [3.4, "soft", 0.5], [3.9, "relaxed", 0.6], [7, "soft", 0.5], [7.8, "relaxed", 0.5]] },
      });
    },
  },

  talk_serious: {
    kind: "talk", body: "upper", loop: true, emotions: ["serious"], weight: 1, in: 0.55, out: 0.7,
    make: () => {
      const low = moved(claspOver, -0.022, 0.01), vow = { ...heart, at: [0.035, 0.03, 0.155] }, steady = hand("chest", [0.15, -0.075, 0.235], [-0.12, 0.2, 1], [-0.75, 0.55, 0.1], [0.75, -1, -0.25]);
      return pose(11, {
        loop: true, left: [[0, clasp], [5.6, clasp], [6.4, steady], [6.9, { ...steady, at: [0.15, -0.095, 0.24] }], [7.8, steady], [8.8, clasp]],
        right: [[0, low], [1, low], [1.9, vow], [3.6, { ...vow, at: [0.035, 0.036, 0.158] }], [4.6, low], [5.6, low], [6.45, steady], [6.95, { ...steady, at: [0.15, -0.095, 0.24] }], [7.8, steady], [8.9, low]],
        hips: [[0, 0.4, 0, 0.6], [3.4, -0.4, 0, 0.9], [7, 0.3, 0, 1], [9.4, -0.2, 0, 0.6]],
        turns: { torso: [[0, 2, 0, 0], [2, 3, -2, 0], [4.6, 2, 1, 0], [6.6, 5, 0, 0], [8.6, 2, 0, 0]], look: [[0, 0, 0, 0], [1.9, 3, -2, 1], [2.5, -1, -2, 1], [4.4, 0, 2, 0], [6.4, -1, 0, 0], [6.95, 5, 0, 0], [7.5, 0, 0, 0], [9.4, 1, 1, 1]] }, fingers: { left: [[0, "soft"], [6.3, "flat"], [8.8, "soft"]], right: [[0, "soft"], [1.8, "flat"], [4.6, "soft"], [6.3, "flat"], [8.8, "soft"]] },
      });
    },
  },
  ...talks(pose),

  listen: {
    kind: "idle", loop: true, emotions: ["neutral", "happy"], weight: 0, in: 0.5, out: 0.6,
    make: () => pose(8, {
      loop: true, left: [[0, clasp], [2.6, moved(clasp, 0, -0.008)], [5.4, moved(clasp, -0.004, 0.022, 0.006)]], right: [[0, claspOver], [2.6, moved(claspOver, -0.012, -0.022)], [5.4, moved(claspOver, 0.004, 0.028, 0.006)]], hips: [[0, 0.4, 0, 0.8], [2.6, -0.8, -0.1, 1.2], [5.4, 0.6, 0, 0.7]],
      turns: { torso: [[0, 4, 2, 0], [2.6, 5, 0, 1], [5.4, 4, 3, 0]], look: [[0, -2, -2, 8], [1.5, -1, -1, 9], [1.9, 5, -1, 9], [2.35, -1, -1, 8], [4, -2, 3, 6], [5.3, -1, 2, -6], [6.9, 0, 0, -4]] }, fingers: { left: [[0, "wrap"], [5.4, "cup"]], right: [[0, "wrap"], [5.4, "soft"]] },
    }),
  },
  think: {
    kind: "idle", loop: true, emotions: ["confused"], weight: 0, in: 0.55, out: 0.6,
    make: () => pose(8.4, {
      loop: true, right: [[0, chin], [3, moved(chin, -0.002, 0.004)], [3.35, moved(chin, 0.004, -0.016, 0.01)], [3.7, chin], [5.9, chin]], left: [[0, elbow]], hips: [[0, 1, 0, 0], [3, -0.6, -0.2, 0.2], [6, 0.8, 0, 0]],
      turns: { torso: [[0, 2, 5, 1], [3, 1, 2, 2], [6, 3, 6, 0]], look: [[0, -4, 7, -7], [2.4, -7, 11, -8], [3.4, 2, 4, -5], [5.2, 3, -6, 4], [6.6, -3, 2, -4]] }, fingers: { left: [[0, "soft"]], right: [[0, "chin"]] },
    }),
  },

  nod: { kind: "gesture", body: "upper", bones: TRUNK, emotions: ["happy", "neutral"], weight: 1, in: 0.15, out: 0.3, make: () => pose(1.5, { turns: { look: [[0, 0, 0, 0], [0.18, -5, 0, 0], [0.42, 17, 0, 0], [0.66, -1, 0, 1], [0.9, 11, 0, 1], [1.2, -0.6, 0, 0], [1.5, 0, 0, 0]], torso: [[0, 0, 0, 0], [0.2, -1.2, 0, 0], [0.5, 3, 0, 0], [0.9, 2, 0, 0], [1.4, 0, 0, 0], [1.5, 0, 0, 0]] } }) },
  shake: { kind: "gesture", body: "upper", bones: TRUNK, emotions: ["sad", "angry", "neutral"], weight: 1, in: 0.15, out: 0.3, make: () => pose(1.7, { turns: { look: [[0, 0, 0, 0], [0.12, 2, -4, 0], [0.36, 3, 20, 2], [0.66, 4, -19, -2], [0.95, 3, 14, 1], [1.22, 2, -7, 0], [1.5, 0, 0, 0], [1.7, 0, 0, 0]], torso: [[0, 0, 0, 0], [0.42, 1, -3, 0], [0.75, 1, 3, 0], [1.05, 1, -2, 0], [1.5, 0, 0, 0], [1.7, 0, 0, 0]] } }) },
  tilt: { kind: "gesture", body: "upper", bones: TRUNK, emotions: ["confused", "teasing", "happy"], weight: 1, in: 0.2, out: 0.35, make: () => pose(2.4, { hips: [[0, 0, 0, 0], [0.6, -0.8, 0, 0], [1.7, -0.7, 0, 0], [2.4, 0, 0, 0]], turns: { look: [[0, 0, 0, 0], [0.16, 0, 0, -3], [0.55, -1, 4, 19], [0.8, 0, 4, 17], [1.6, -1, 5, 18], [2.1, 1, 0, -1], [2.4, 0, 0, 0]], torso: [[0, 0, 0, 0], [0.6, 2, -2, 3.5], [1.7, 2, -2, 3], [2.4, 0, 0, 0]] } }) },
  laugh: {
    kind: "gesture", body: "upper", emotions: ["happy", "teasing", "excited"], weight: 1, in: 0.25, out: 0.45, face: "happy",
    make: () => {
      const mouth = hand("head", [0.045, -0.06, 0.145], [-0.75, 0.65, -0.05], [-0.25, -0.15, -1], [0.8, -1, 0.1]), belly = hand("chest", [-0.01, -0.125, 0.168], [-1, 0.05, 0.1], [0, 0.1, -1], [1, -0.5, -0.1]);
      const giggle = (a, b) => swing(0.7, 9, 0.17, (s, k) => [a + s * b * k, 0, s * 0.6]).map(([t, v]) => [t, ...v]);
      return pose(3.2, { right: [[0, 0], [0.6, mouth], [2.4, mouth], [3.1, 0], [3.2, 0]], left: [[0, 0], [0.12, 0], [0.75, belly], [2.3, belly], [3.0, 0], [3.2, 0]], fingers: { right: [[0, "relaxed"], [0.6, "soft"], [3, "relaxed"]], left: [[0, "relaxed"], [0.7, "soft"], [3, "relaxed"]] }, turns: { torso: [[0, 0, 0, 0], [0.3, -4, 0, 0], ...giggle(8, 2.2), [2.7, 1, 0, 0], [3.2, 0, 0, 0]], look: [[0, 0, 0, 0], [0.3, -6, 0, 0], [0.75, 7, 6, 4], [1.5, 4, 8, 7], [2.2, 8, 4, 5], [2.8, -2, 0, 0], [3.2, 0, 0, 0]], leftShoulder: [[0, 0, 0, 0], ...swing(0.7, 9, 0.17, (s, k) => 3 + s * 3 * k).map(([t, z]) => [t, 0, 0, z]), [2.7, 0, 0, 0]], rightShoulder: [[0, 0, 0, 0], ...swing(0.7, 9, 0.17, (s, k) => -3 - s * 3 * k).map(([t, z]) => [t, 0, 0, z]), [2.7, 0, 0, 0]] } });
    },
  },
  shrug: {
    kind: "gesture", body: "upper", emotions: ["confused", "bored", "smug", "neutral"], weight: 1, in: 0.2, out: 0.4,
    make: () => { const up = hand("chest", [0.29, -0.02, 0.12], [1, 0.3, 0.45], [-0.1, 1, 0.25], [0.35, -1, -0.4]), run = [[0, 0], [0.12, 0], [0.62, up], [1.45, { ...up, at: [0.285, -0.035, 0.12] }], [2.15, 0], [2.4, 0]]; return pose(2.4, { left: run, right: run, turns: { leftShoulder: [[0, 0, 0, 0], [0.15, 0, 0, -3], [0.6, 0, 0, 15], [1.35, 0, 0, 13], [1.85, 0, 0, -2], [2.4, 0, 0, 0]], rightShoulder: [[0, 0, 0, 0], [0.15, 0, 0, 3], [0.6, 0, 0, -15], [1.35, 0, 0, -13], [1.85, 0, 0, 2], [2.4, 0, 0, 0]], look: [[0, 0, 0, 0], [0.7, -1, -5, 12], [1.4, 1, 3, 11], [2, 1, 0, 0], [2.4, 0, 0, 0]], torso: [[0, 0, 0, 0], [0.6, -3, 0, 0], [1.4, -2, 0, 0], [2, 2, 0, 0], [2.4, 0, 0, 0]] }, fingers: { left: [[0, "relaxed"], [0.6, "open"], [2.1, "relaxed", 0.5]], right: [[0, "relaxed"], [0.6, "open"], [2.1, "relaxed", 0.5]] } }); },
  },
  lean_in: {
    kind: "gesture", emotions: ["teasing", "excited", "happy", "surprised"], weight: 1, in: 0.25, out: 0.45,
    make: () => {
      // Her hips go back and her trunk comes to him; one hand rests on the front of her thigh and the other curls by her collar.
      const thigh = hand("hips", [0.115, -0.012, 0.165], [-0.3, -0.92, 0.22], [-0.25, -0.25, -0.93], [0.9, 0.2, -0.4]), curled = hand("chest", [0.075, -0.005, 0.195], [-0.55, 0.8, 0.22], [-0.55, -0.3, -0.78], [0.8, -1, 0.1]);
      const run = (k, late = 0) => [[0, 0], [0.1 + late, 0], [0.75 + late, k], [1.55 + late, moved(k, 0.004, 0.012, 0.004)], [2.4, k], [3.1, 0], [3.3, 0]];
      return pose(3.3, { left: run(thigh), right: run(curled, 0.08), hips: [[0, 0, 0, 0], [0.2, 0, 0.2, 0.9], [0.85, -1.6, -2.4, -7.5], [2.3, -1.8, -2.2, -7.2], [3, 0, 0, 0.3], [3.3, 0, 0, 0]], turns: { hips: [[0, 0, 0, 0], [0.8, 10, 3, 2], [2.3, 10, -3, 2], [3, 0, 0, 0], [3.3, 0, 0, 0]], torso: [[0, 0, 0, 0], [0.2, -4, 0, 0], [0.9, 10, 3, 3], [2.3, 9, -4, 2], [3, -1, 0, 0], [3.3, 0, 0, 0]], look: [[0, 0, 0, 0], [0.25, 3, 0, 0], [0.9, -16, 0, 9], [1.6, -14, 3, 15], [2.3, -15, 0, 11], [3, 2, 0, 0], [3.3, 0, 0, 0]] }, fingers: { left: [[0, "relaxed"], [0.7, "soft"], [3, "relaxed", 0.4]], right: [[0, "relaxed"], [0.75, "chin"], [3, "relaxed", 0.4]] } });
    },
  },
  look_away: { kind: "gesture", body: "upper", bones: TRUNK, emotions: ["embarrassed", "angry", "sad", "smug"], weight: 1, in: 0.2, out: 0.45, make: () => pose(3, { turns: { look: [[0, 0, 0, 0], [0.15, 2, 3, 0], [0.6, 7, -33, -5], [1.5, 6, -36, -7], [1.85, 5, -28, -5], [2.2, 6, -31, -6], [2.8, 0, 0, 0], [3, 0, 0, 0]], torso: [[0, 0, 0, 0], [0.7, 2, -9, -1], [2.2, 2, -10, -1], [2.9, 0, 0, 0], [3, 0, 0, 0]] } }) },

  wave: {
    kind: "gesture", emotions: ["happy", "excited", "neutral"], weight: 1, in: 0.2, out: 0.45,
    make: () => pose(3.4, {
      left: [[0, 0], [0.12, 0], [0.8, moved(side, 0.026, 0.022, -0.02)], [2.5, moved(side, 0.022, 0.018, -0.014)], [3.2, 0], [3.4, 0]],
      right: [[0, 0], [0.1, 0], [0.62, rise(0.215, 0.13, 0.03, 0.1)], ...swing(0.88, 5, 0.24, (s, k) => rise(0.24 + s * 0.055 * k, 0.15 - s * 0.01 * k, -0.005, s * 0.62 * k + 0.12)), [2.05, rise(0.23, 0.155, 0.0, 0.2)], [2.6, rise(0.227, 0.151, 0.0, 0.18)], [2.88, hand("chest", [0.17, 0.0, 0.17], [0, 0.9, 0.5], [-0.5, -0.1, 0.7], [0.8, -1, -0.15])], [3.3, 0], [3.4, 0]],
      hips: [[0, 0, 0, 0], [0.22, -0.8, -1, 0], [0.75, 1.8, 0.4, 0], ...swing(1.0, 5, 0.25, (s, k) => [1.5 - s * 0.35 * k, 0.1, 0]).map(([t, v]) => [t, ...v]), [2.9, 0, 0, 0], [3.4, 0, 0, 0]],
      // The whole of her goes with it: chest against the hand, and the head a little after the chest.
      turns: { rightShoulder: [[0, 0, 0, 0], [0.55, 0, 0, -6], [2.6, 0, 0, -4], [3.3, 0, 0, 0], [3.4, 0, 0, 0]], leftShoulder: [[0, 0, 0, 0], [0.6, 0, 0, -3], [2.6, 0, 0, -2], [3.3, 0, 0, 0], [3.4, 0, 0, 0]], hips: [[0, 0, 0, 0], [0.8, 0, 2, 2.4], [2.2, 0, 2, 2], [2.95, 0, 0, 0], [3.4, 0, 0, 0]], torso: [[0, 0, 0, 0], [0.22, 4, 3, -1.5], [0.8, -3, -5, 2], ...swing(0.98, 5, 0.25, (s, k) => [-2, -4 + s * 1.5 * k, 1 - s * 2.4 * k]).map(([t, v]) => [t, ...v]), [2.9, 0, 0, 0], [3.4, 0, 0, 0]], look: [[0, 0, 0, 0], [0.2, 5, -2, -2], [0.8, -4, 3, 9], ...swing(1.08, 5, 0.25, (s, k) => [-2, 2, 9 - s * 2.6 * k]).map(([t, v]) => [t, ...v]), [2.75, 2, 0, 2], [3.05, 0, 0, 0], [3.4, 0, 0, 0]] }, fingers: { right: [[0, "relaxed"], [0.36, "open", 0.26], [3, "relaxed", 0.5]] },
    }),
  },
  cheer: {
    kind: "gesture", emotions: ["excited", "happy"], weight: 1, in: 0.2, out: 0.5,
    make: () => {
      // One fist punches the sky and the other keeps time by her shoulder: when one is up, the other is down.
      const top = hand("head", [0.16, 0.29, 0.04], [0.1, 1, 0.08], [-0.95, 0, 0.25], [1, -0.3, 0.2]), bent = hand("head", [0.19, 0.1, 0.09], [0.05, 1, 0.12], [-0.95, 0, 0.25], [1, -0.6, 0.1]);
      const tuck = hand("chest", [0.15, -0.04, 0.16], [-0.2, 0.95, 0.25], [-0.85, 0, -0.45], [0.9, -1, -0.1]), up = moved(tuck, 0.035, 0.085, 0);
      const load = hand("chest", [0.11, -0.05, 0.18], [-0.15, 0.95, 0.3], [-0.85, 0, -0.45], [0.8, -1, -0.2]);
      return pose(3.65, { right: [[0, 0], [0.42, load], [0.92, top], [1.12, bent], [1.34, top], [1.6, bent], [1.85, top], [2.15, bent], [2.4, top], [2.92, load], [3.5, 0], [3.65, 0]], left: [[0, 0], [0.1, 0], [0.5, load], [0.92, tuck], [1.12, up], [1.34, tuck], [1.6, up], [1.85, tuck], [2.15, up], [2.4, tuck], [2.98, load], [3.55, 0], [3.65, 0]], lift: (side, t) => (side === "right" ? 0.045 : 0.012) * [0.9, 1.34, 1.88, 2.42].reduce((a, c) => a + Math.exp(-(((t - c) / 0.14) ** 2)), 0), hips: [[0, 0, 0, 0], [0.42, 0, -3.4, -0.5], [0.9, 2, 2.2, 0], [1.12, 2.4, -1.4, 0], [1.32, 2, 2.2, 0], [1.6, 2.4, -1.4, 0], [1.88, 2, 2.2, 0], [2.15, 2.4, -1.2, 0], [2.42, 2, 2.2, 0], [2.8, 0.6, -1.6, 0], [3.2, 0, 0, 0], [3.3, 0, 0, 0]], turns: { hips: [[0, 0, 0, 0], [0.9, 0, 7, 3], [2.4, 0, 5, 3], [3.2, 0, 0, 0], [3.65, 0, 0, 0]], torso: [[0, 0, 0, 0], [0.4, 8, 0, 0], [0.85, -7, -6, -7], [1.1, -2, -4, -5], [1.6, -2, -6, -6], [2.15, -2, -4, -5], [2.45, -7, -6, -7], [2.9, 3, 0, 0], [3.3, 0, 0, 0]], look: [[0, 0, 0, 0], [0.4, 8, 0, 0], [0.85, -9, 4, -8], [1.15, -2, 3, -4], [1.65, -2, 6, -11], [2.2, -2, 3, -5], [2.5, -8, 4, -9], [2.95, 3, 0, 0], [3.3, 0, 0, 0]] }, fingers: Object.fromEntries(["left", "right"].map((s) => [s, [[0, "relaxed"], [0.4, "fist"], [3.1, "relaxed", 0.5]]])) });
    },
  },
  clap: {
    kind: "gesture", body: "upper", emotions: ["happy", "excited"], weight: 1, in: 0.25, out: 0.45,
    make: () => {
      // Palm to palm before her breastbone, one hand a little higher. Three claps a quarter of a second each, then she keeps them together.
      const at = (x, y, z = 0.215) => hand("chest", [x, y, z], [-0.05, 0.86, 0.5], [-1, 0, 0], [0.75, -0.9, -0.1]);
      const claps = (make) => [[0.42, make(0.07, 0.004)], [0.55, make(0.012, 0)], [0.67, make(0.062, 0.004)], [0.8, make(0.012, 0)], [0.92, make(0.062, 0.004)], [1.05, make(0.012, 0)], [1.5, make(0.017, 0.016)], [2.3, make(0.017, 0.012)]], run = (keys, down) => [[0, 0], ...keys, [down, 0], [3.2, 0]];
      const dips = [0.55, 0.8, 1.05].flatMap((t) => [[t, 0, -0.9, 0], [t + 0.12, 0, 0.2, 0]]);
      // The upper hand falls first and the other stays at her breast a moment: two hands that leave together look like a machine.
      return pose(3.2, { left: run([...claps((x, o) => at(x, -0.012 + o)), [2.6, at(0.035, -0.005, 0.235)]], 3.15), right: run(claps((x, o) => at(x, 0.016 - o, 0.22)), 2.82), hips: [[0, 0, 0, 0], [0.35, 0, -0.7, 0], ...dips, [1.6, -1, 0, 0], [2.4, -0.8, 0, 0], [2.9, 0, 0, 0], [3.2, 0, 0, 0]], turns: { look: [[0, 0, 0, 0], [0.3, -4, 0, 3], [0.55, 4, 0, 6], [0.8, 2, 0, 7], [1.05, 5, 0, 8], [1.5, -5, 4, 11], [2.3, -3, 3, 9], [2.9, 0, 0, 0], [3.2, 0, 0, 0]], torso: [[0, 0, 0, 0], [0.35, -3, 0, 0], [0.6, 3, 2, 1], [1.05, 4, 2, 2], [1.5, -3, 4, 3], [2.3, -1, 3, 2], [2.9, 0, 0, 0], [3.2, 0, 0, 0]] }, fingers: Object.fromEntries(["left", "right"].map((s) => [s, [[0, "relaxed"], [0.45, "flat"], [1.5, "soft", 0.3], [2.8, "relaxed", 0.4]]])) });
    },
  },
  point: {
    kind: "gesture", emotions: ["neutral", "excited", "smug"], weight: 1, in: 0.2, out: 0.45,
    make: () => { const back = hand("chest", [0.12, 0.02, 0.15], [-0.1, 0.8, 0.5], [-0.8, -0.3, -0.2], [0.9, -1, -0.3]), aim = hand("chest", [0.2, 0.19, 0.31], [0.72, 0.36, 0.6], [-0.1, -0.8, 0.6], [0.8, -1, -0.1]); return pose(2.8, { right: [[0, 0], [0.38, back], [0.72, aim], [0.95, moved(aim, -0.006, -0.012, -0.01)], [1.9, moved(aim, -0.002, -0.006, -0.004)], [2.6, 0], [2.8, 0]], left: [[0, 0], [0.75, waist], [2, waist], [2.65, 0], [2.8, 0]], hips: [[0, 0, 0, 0], [0.35, 0.8, -0.4, -0.5], [0.75, -1.4, -0.2, 0.8], [1.9, -1.2, 0, 0.6], [2.7, 0, 0, 0], [2.8, 0, 0, 0]], turns: { torso: [[0, 0, 0, 0], [0.35, 1, 5, 0], [0.75, 2, -8, 1], [1.9, 1, -6, 1], [2.6, 0, 0, 0], [2.8, 0, 0, 0]], look: [[0, 0, 0, 0], [0.3, 1, 2, 0], [0.62, -2, -14, 3], [1.3, -2, -12, 4], [1.6, 0, 8, 7], [2, 1, 6, 5], [2.6, 0, 0, 0], [2.8, 0, 0, 0]] }, fingers: { right: [[0, "relaxed"], [0.6, "point"], [2.4, "relaxed", 0.5]], left: [[0, "relaxed"], [0.7, "soft"]] } }); },
  },
  bow: {
    kind: "gesture", emotions: ["neutral", "happy", "sad", "embarrassed"], weight: 1, in: 0.25, out: 0.45,
    make: () => { const low = hand("hips", [0.03, 0.035, 0.17], [-0.45, -0.9, 0.1], [-0.2, 0, -1], [0.6, -0.4, -0.6]), run = [[0, 0], [0.55, low], [2.5, low], [3.2, 0], [3.4, 0]]; return pose(3.4, { left: run, right: run.map(([t, k]) => [t, k && { ...k, at: [0.03, 0.04, 0.202] }]), hips: [[0, 0, 0, 0], [0.5, 0, 0.1, 0.3], [1.25, 0, -0.5, -2.6], [1.9, 0, -0.5, -2.6], [2.75, 0, 0, 0.2], [3.4, 0, 0, 0]], turns: { hips: [[0, 0, 0, 0], [0.5, -1, 0, 0], [1.2, 5, -2, -2], [1.9, 5, -2, -2], [2.7, 0, 0, 0], [3.4, 0, 0, 0]], torso: [[0, 0, 0, 0], [0.5, -2, 0, 0], [1.25, 7.5, 0, 0], [1.9, 8, 0, 0], [2.75, -1, 0, 0], [3.4, 0, 0, 0]], look: [[0, 0, 0, 0], [0.45, -4, 0, 0], [1.3, 10, 0, 4], [2, 10, 0, 4], [2.8, -3, 0, 3], [3.4, 0, 0, 0]] }, fingers: Object.fromEntries(["left", "right"].map((s) => [s, [[0, "relaxed"], [0.5, "flat"], [3.1, "relaxed", 0.5]]])) }); }, eyes: [[1, 0, 0], [1.3, 1, 1], [2.1, 1, 1], [2.4, 0, 0]],
  },
  shy: {
    kind: "gesture", body: "upper", emotions: ["embarrassed", "happy"], weight: 1, in: 0.25, out: 0.5,
    make: () => pose(3.8, { left: [[0, 0], [0.7, cheek], [2.6, cheek], [3.3, 0], [3.8, 0]], right: [[0, 0], [0.18, 0], [0.82, moved(cheek, -0.002, -0.006)], [3.05, moved(cheek, -0.002, -0.006)], [3.7, 0], [3.8, 0]], hips: [[0, 0, 0, 0], [0.8, 0.8, -0.6, 0], [1.5, -1.2, -0.5, 0], [2.2, 1, -0.5, 0], [3, -0.2, 0, 0], [3.8, 0, 0, 0]], turns: { torso: [[0, 0, 0, 0], [0.8, 5, -4, 0], [1.5, 6, 6, 3], [2.2, 5, -6, -2], [3, 2, 0, 0], [3.8, 0, 0, 0]], look: [[0, 0, 0, 0], [0.2, -4, 0, 0], [0.8, 10, 4, 13], [1.5, 9, -9, 6], [2.2, 9, 8, 16], [3, 2, 0, 3], [3.8, 0, 0, 0]] }, fingers: Object.fromEntries(["left", "right"].map((s) => [s, [[0, "relaxed"], [0.7, "cup"], [3.4, "relaxed", 0.5]]])) }),
  },
  surprised: {
    kind: "gesture", emotions: ["surprised"], weight: 1, face: "surprised", in: 0.1, out: 0.5,
    make: () => {
      const up = hand("chest", [0.17, 0.09, 0.17], [0.1, 1, 0.2], [-0.1, 0, 1], [0.9, -1, -0.2]), mouth = hand("head", [0.03, -0.045, 0.14], [-0.6, 0.8, -0.1], [-0.3, -0.1, -1], [0.8, -1, 0.1]), breast = { ...heart, at: [0.03, 0.02, 0.165] };
      return pose(3.2, { right: [[0, 0], [0.24, up], [0.5, { ...up, at: [0.18, 0.075, 0.17] }], [1.05, mouth], [2.2, mouth], [2.95, 0], [3.2, 0]], left: [[0, 0], [0.26, up], [0.55, { ...up, at: [0.18, 0.07, 0.17] }], [1.15, breast], [2.3, breast], [3, 0], [3.2, 0]], lift: (_, t) => 0.024 * Math.exp(-(((t - 0.22) / 0.11) ** 2)), hips: [[0, 0, 0, 0], [0.22, 0, 1, -2.6], [0.5, 0, -1.6, -3.2], [1.1, -0.6, -0.8, -2.4], [2.2, -0.6, -0.6, -2], [3, 0, 0, 0], [3.2, 0, 0, 0]], turns: { hips: [[0, 0, 0, 0], [0.25, -4, 0, 0], [1, 0, 0, 0], [3.2, 0, 0, 0]], torso: [[0, 0, 0, 0], [0.24, -11, 0, 0], [0.55, -5, 2, 0], [1.2, 3, 3, 0], [2.2, 3, 2, 0], [2.9, 0, 0, 0], [3.2, 0, 0, 0]], look: [[0, 0, 0, 0], [0.12, 4, 0, 0], [0.3, -8, 0, 0], [0.7, 2, 0, 3], [1.3, 3, 2, 7], [2.2, 2, 0, 5], [2.9, 0, 0, 0], [3.2, 0, 0, 0]] }, fingers: Object.fromEntries(["left", "right"].map((s) => [s, [[0, "relaxed"], [0.24, "open", 0.2], [1.1, "soft"], [2.9, "relaxed", 0.5]]])) });
    },
  },
  hands_on_hips: {
    kind: "gesture", emotions: ["smug", "angry", "teasing"], weight: 1, in: 0.3, out: 0.5,
    make: () => { const akimbo = hand("hips", [0.128, 0.128, 0.022], [-0.3, -0.55, 0.78], [-1, 0.05, 0.1], [1, 0.7, -0.45]), run = [[0, 0], [0.1, 0], [0.7, akimbo], [3.3, akimbo], [4, 0], [4.2, 0]]; return pose(4.2, { left: run, right: run.map(([t, k]) => [t && t < 4.1 ? t + 0.07 : t, k && moved(k, 0.006, -0.014, -0.012)]), hips: [[0, 0, 0, 0], [0.4, -0.8, -0.6, 0], [0.95, 1.6, 0.2, 0.8], [2.2, 1.2, 0, 0.6], [3.3, 1.4, 0, 0.6], [4, 0, 0, 0], [4.2, 0, 0, 0]], turns: { hips: [[0, 0, 0, 0], [0.9, 0, 5, 3], [3.3, 0, 4, 3], [4.1, 0, 0, 0], [4.2, 0, 0, 0]], torso: [[0, 0, 0, 0], [0.4, 4, 0, 0], [0.95, -6, -4, -5], [2.2, -5, -3, -5], [3.3, -5, -4, -5], [4, 1, 0, 0], [4.2, 0, 0, 0]], look: [[0, 0, 0, 0], [0.4, 6, 0, 0], [1, -6, 2, 7], [1.8, -4, -3, 4], [2.6, -5, 4, 8], [3.3, -3, 0, 5], [4, 1, 0, 0], [4.2, 0, 0, 0]] }, fingers: { left: [[0, "relaxed"], [0.7, "wrap"]], right: [[0, "relaxed"], [0.7, "cup"]] } }); },
  },
  arms_crossed: {
    kind: "gesture", body: "upper", emotions: ["angry", "smug", "bored"], weight: 1, in: 0.35, out: 0.55,
    make: () => pose(4.4, {
      left: [[0, 0], [0.1, 0], [0.6, under], [3.8, under], [4.35, 0], [4.4, 0]], right: [[0, 0], [0.16, 0], [0.55, moved(over, 0.09, 0.04, 0.08)], [0.85, over], [3.1, over], [3.45, moved(over, 0.07, 0.0, 0.085)], [4.0, 0], [4.4, 0]],
      hips: [[0, 0, 0, 0], [0.3, -0.8, -0.8, 0], [0.95, 4.6, -0.8, -0.2], [3.4, 4.2, -0.8, -0.2], [4.2, 0, 0, 0], [4.4, 0, 0, 0]], fingers: { left: [[0, "relaxed"], [0.7, "soft"], [4, "relaxed", 0.4]], right: [[0, "relaxed"], [0.9, "cup"], [3.9, "relaxed", 0.4]] },
      turns: { hips: [[0, 0, 0, 0], [0.95, 0, 6, 6], [3.4, 0, 5, 5.5], [4.2, 0, 0, 0], [4.4, 0, 0, 0]], leftShoulder: [[0, 0, 0, 0], [0.8, 0, 0, 9], [3.4, 0, 0, 8], [4.2, 0, 0, 0], [4.4, 0, 0, 0]], rightShoulder: [[0, 0, 0, 0], [0.8, 0, 0, -9], [3.4, 0, 0, -8], [4.2, 0, 0, 0], [4.4, 0, 0, 0]], torso: [[0, 0, 0, 0], [0.3, 3, 0, 0], [0.95, -4, -3, -6], [2.4, -5, -2, -7], [3.5, -3, 0, -5], [4.2, 0, 0, 0], [4.4, 0, 0, 0]], look: [[0, 0, 0, 0], [0.3, 5, 0, 0], [1, -4, 10, 3], [1.8, -3, 13, 3], [2.4, 1, -3, -4], [3.4, 0, -4, -5], [4.2, 0, 0, 0], [4.4, 0, 0, 0]] },
    }),
  },
  peace: {
    kind: "gesture", emotions: ["happy", "excited", "teasing"], weight: 1, in: 0.2, out: 0.45,
    make: () => { const sign = hand("head", [0.135, -0.075, 0.15], [0.16, 1, 0.12], [-0.12, 0, 1], [0.45, -1, -0.1]), low = hand("chest", [0.1, -0.06, 0.16], [-0.2, 0.9, 0.3], [-0.7, 0, -0.5], [0.9, -1, -0.1]); return pose(3.65, { right: [[0, 0], [0.4, low], [0.78, sign], [1.05, { ...sign, at: [0.14, -0.09, 0.15] }], [2.5, { ...sign, at: [0.137, -0.08, 0.15] }], [3, low], [3.5, 0], [3.65, 0]], left: [[0, 0], [0.8, waist], [2.5, waist], [3.2, 0], [3.4, 0]], hips: [[0, 0, 0, 0], [0.4, -0.8, -1.4, 0], [0.8, 2, 0.4, 0], [1.6, 1.7, 0, 0], [2.5, 1.8, 0, 0], [3.2, 0, 0, 0], [3.4, 0, 0, 0]], turns: { hips: [[0, 0, 0, 0], [0.8, 0, 4, 3.4], [2.5, 0, 4, 3], [3.3, 0, 0, 0], [3.4, 0, 0, 0]], torso: [[0, 0, 0, 0], [0.4, 5, 3, 0], [0.85, -2, -6, -2], [2.5, -1, -5, -2], [3.2, 0, 0, 0], [3.4, 0, 0, 0]], look: [[0, 0, 0, 0], [0.4, 6, 0, 0], [0.85, -3, 2, -11], [1.5, 0, 3, -9], [2.5, -1, 2, -10], [3.1, 1, 0, 0], [3.4, 0, 0, 0]] }, fingers: { right: [[0, "relaxed"], [0.7, "peace"], [3.2, "relaxed", 0.6]], left: [[0, "relaxed"], [0.7, "soft"]] } }); },
  },
  heart: {
    kind: "gesture", body: "upper", emotions: ["happy", "embarrassed", "excited"], weight: 0.8, in: 0.25, out: 0.45,
    make: () => { const c = (z, y, apart = 0, lean = 0) => hand("chest", [0.083 + apart + lean, y - 0.008 + lean * 0.3, z], [-0.59, 0.81, 0.07], [-0.81, -0.59, 0.02], [0.45, -1, -0.1]), run = (lean, stay) => [[0, 0], [0.5, c(0.17, -0.02, 0.02, lean * 0.5)], [0.8, c(0.262, 0.042, 0, lean)], [1.02, c(0.246, 0.035, 0, lean)], [stay, c(0.25, 0.038, 0, lean)], [stay + 0.6, 0], [3.4, 0]]; return pose(3.4, { left: run(0.042, 2.4), right: run(-0.042, 2.75), lift: (side, t) => (side === "right" ? 0.035 * M.ease((t - 0.8) / 0.35) * (1 - M.ease((t - 2.5) / 0.4)) : 0), hips: [[0, 0, 0, 0], [0.6, 0, -0.8, -0.6], [1, -1, 0, 0.8], [2.5, -1, 0, 0.6], [3.2, 0, 0, 0], [3.4, 0, 0, 0]], turns: { torso: [[0, 0, 0, 0], [0.6, 4, 0, 0], [1, -3, 0, 2], [2.5, -2, 0, 2], [3.2, 0, 0, 0], [3.4, 0, 0, 0]], look: [[0, 0, 0, 0], [0.6, 7, 0, 0], [1, -3, 0, -13], [1.8, 0, 2, -16], [2.5, -1, 0, -13], [3.1, 1, 0, 0], [3.4, 0, 0, 0]] }, fingers: Object.fromEntries(["left", "right"].map((s) => [s, [[0, "relaxed"], [0.55, "heart"], [3.1, "relaxed", 0.4]]])) }); },
  },

  walk: { kind: "move", loop: true, emotions: ["neutral", "relaxed", "happy"], weight: 1, in: 0.3, out: 0.35, make: () => walk(take("walk-female", { loop: true, gap: 1 }), 0.95) },
  walk_happy: { kind: "move", loop: true, emotions: ["excited", "happy", "teasing"], weight: 0.6, in: 0.3, out: 0.35, make: () => bouncy(walk(take("walk-female", { loop: true, gap: 1, speed: 1.12 }), 1.35)) },
  dance: { kind: "gesture", emotions: ["happy", "excited"], loop: true, weight: 0.6, in: 0.5, out: 0.6, make: () => dance(M.repeat(take("dance-arm-pump", { loop: true, gap: 1, speed: 0.95 }), 2)) },
  dance_sway: {
    kind: "gesture", emotions: ["happy", "relaxed", "teasing"], loop: true, weight: 0.8, in: 0.5, out: 0.6,
    make: () => {
      // Four bars of two beats: hips lead, chest answers, the raised hand changes with the weight.
      const beat = 0.48, paw = (y, tip) => hand("chest", [0.17, y, 0.16], [tip, 1, 0.2], [-0.2, 0, 1], [0.9, -1, -0.15]), low = hand("chest", [0.2, -0.09, 0.15], [0.3, 0.1, 1], [-0.3, -1, 0], [0.8, -1, -0.2]);
      const arm = (first) => Array.from({ length: 8 }, (_, i) => [i * 2 * beat + 0.05, (i + first) % 2 ? paw(0.12, 0.25) : low]).flatMap(([t, k]) => [[t, k], [t + beat, { ...k, at: [k.at[0] + 0.015, k.at[1] - 0.035, k.at[2]] }]]);
      const bars = (f) => Array.from({ length: 16 }, (_, i) => [i * beat, ...f(i % 4 < 2 ? 1 : -1, i % 2)]), seconds = 16 * beat;
      return pose(seconds, { loop: true, left: arm(0), right: arm(1), lift: (s, t) => { const i = Math.floor(t / (2 * beat)) % 2, x = (t / (2 * beat)) % 1; return (s === "left") === (i === 1) ? 0.03 * M.ease(x / 0.3) * (1 - M.ease((x - 0.6) / 0.4)) : 0; }, hips: Array.from({ length: 32 }, (_, i) => [i * beat / 2, (i % 8 < 4 ? 1 : -1) * [1.8, 4, 3.8, 1.4][i % 4] - 1, i % 2 ? 0.4 : -3, 0]), turns: { hips: bars((s, o) => [0, s * 8, s * (o ? 4 : 6)]), torso: bars((s, o) => [o ? 0 : 3, -s * 9, -s * (o ? 6 : 8)]), look: bars((s, o) => [o ? -1 : 5, s * 5, s * (o ? 9 : 5)]) }, fingers: { left: [[0, "soft"]], right: [[0, "soft"]] } });
    },
  },
  sit_down: {
    kind: "rest", emotions: [], weight: 0, in: 0.25, out: 0.2,
    make: () => {
      const back = hand("hips", [0.15, -0.03, -0.02], [-0.1, -1, 0.1], [-0.9, 0, 0.2], [0.8, 0.1, -0.8]), run = [[0, 0], [0.5, back], [1.1, { ...back, at: [0.15, -0.03, 0.05] }], [1.95, lap], [2.4, lap]];
      return pose(2.4, { feet: (t) => { const k = M.ease(t / 0.6), up = 0.03 * sin(PI * M.clamp(t / 0.6)) ** 2, f = {}; for (const s of ["left", "right"]) { const a = STANCE[s], b = SEAT[s], w = s === "right" ? k : M.ease((t - 0.75) / 0.8); f[s] = { x: a.x + (b.x - a.x) * w, z: a.z + (b.z - a.z) * w, turn: a.turn + (b.turn - a.turn) * w, up: s === "right" ? up : 0, pole: [b.pole[0] * w, 0, 1] }; } return f; }, left: run, right: run, hips: [[0, 0, 0, 0], [0.35, 0.6, 0.3, 0.6], [0.7, 0, -5, -6], [1.35, -1.6, -34.2, -30], [1.6, -1.8, -33.4, -30.4], [2, ...HIPS], [2.4, ...HIPS]], turns: { hips: [[0, 0, 0, 0], [0.3, -2, 0, 0], [0.95, 26, -2, -2], [1.4, 10, -4, -4], [1.9, -3, -4, -4], [2.4, -2, -4, -4]], torso: [[0, 0, 0, 0], [0.3, -2, 0, 0], [0.95, 19, 2, 0], [1.5, 12, 3, 2], [2, 1, 4, 4], [2.4, 2, 4, 4]], look: [[0, 0, 0, 0], [0.5, 8, -10, 0], [1, -25, -4, 0], [1.6, -4, 0, 0], [2.1, -2, 0, 2], [2.4, 0, 0, 2]] }, fingers: soft });
    },
  },
  sit_idle: { kind: "rest", loop: true, emotions: [], weight: 1, in: 0.3, out: 0.3, make: () => seated(9, { look: [[0, 0, 0, 2], [2, 3, 7, 4], [4.2, -2, -8, -3], [6.6, 2, 3, 5]], torso: [[0, 2, 4, 4], [3, 1, 2, 3], [6, 3, 6, 4]] }) },
  stand_up: {
    kind: "rest", emotions: [], weight: 0, in: 0.2, out: 0.35,
    make: () => {
      const push = hand("hips", [0.13, 0.02, 0.12], [-0.05, -0.4, 1], [-0.1, -1, -0.2], [1, 0, -0.6]), run = [[0, lap], [0.15, lap], [0.6, push], [1.5, 0], [2, 0]];
      return pose(2, { feet: (t) => { const f = {}; for (const s of ["left", "right"]) { const a = SEAT[s], b = STANCE[s], w = M.ease(s === "left" ? t / 0.45 : (t - 1.15) / 0.6), up = s === "right" ? 0.03 * sin(PI * M.clamp((t - 1.15) / 0.6)) ** 2 : 0; f[s] = { x: a.x + (b.x - a.x) * w, z: a.z + (b.z - a.z) * w, turn: a.turn + (b.turn - a.turn) * w, up, pole: [a.pole[0] * (1 - w), 0, 1] }; } return f; }, left: run, right: run, hips: [[0, ...HIPS], [0.2, HIPS[0], HIPS[1] - 0.3, HIPS[2]], [0.55, -1, HIPS[1] + 2, HIPS[2] + 6], [1.15, 0, -2, -2], [1.45, 0.4, 0.3, 1], [1.8, 0, 0, 0], [2, 0, 0, 0]], turns: { hips: [[0, -2, -4, -4], [0.2, -4, -4, -4], [0.6, 26, 0, 0], [1.2, 6, 0, 0], [1.6, -1, 0, 0], [2, 0, 0, 0]], torso: [[0, 2, 4, 4], [0.2, 0, 3, 3], [0.65, 21, 0, 0], [1.25, 4, 0, 0], [1.6, -3, 0, 0], [2, 0, 0, 0]], look: [[0, 0, 0, 2], [0.25, 5, 0, 0], [0.7, -12, 0, 0], [1.3, 3, 0, 0], [1.7, -2, 0, 2], [2, 0, 0, 0]] }, fingers: soft });
    },
  },
  ...actions(pose, { seated }),
  ...crew(pose),
  ...sits(seated),
  sleep: { kind: "rest", loop: true, emotions: [], weight: 0, in: 1.2, out: 0.8, make: () => breathe(seated(10, { look: [[0, 4, 5, 18], [3.4, 8, 6, 20], [6.2, 12, 6, 21], [6.9, 2, 4, 18], [8.4, 5, 5, 19]], torso: [[0, 6, 4, 6], [5, 9, 4, 7], [7, 5, 4, 6]] }), 5, 2.6), eyes: [[0, 1, 1], [10, 1, 1]] },
};

function walk(m, k) { M.amplitude(m, ["leftUpperArm", "rightUpperArm"], k); M.add(m, { leftUpperArm: [0, 0, 5], rightUpperArm: [0, 0, -5] }); return fingers(narrow(m, 1, 0.008), {}); }
/** A lighter step: the body floats between footfalls and the head sways with the shoulders. */
function bouncy(m) {
  const turn = (i, k = 1, late = 0) => sin(((i / m.n) * k - late) * 2 * PI);
  m.p.forEach((p, i) => { p.y += 0.012 * turn(i, 2, 0.15); });
  M.add(m, { upperChest: (_, i) => [-3, 0, 2.5 * turn(i, 1, 0.1)], neck: (_, i) => [0, 0, -3 * turn(i, 1, 0.16)], head: (_, i) => [-2 + 2 * turn(i, 2, 0.25), 0, -4 * turn(i, 1, 0.2)], leftLowerArm: [0, -10, 0], rightLowerArm: [0, 10, 0] });
  return m;
}
const dance = (m) => fingers(narrow(m, 0.72), soft);

/** The face turns away on purpose for a good part of the clip: the eyes should go with it. */
const turnsAway = (m) => { let away = 0; for (let i = 0; i < m.n; i += 1) if (M.V(0, 0, 1).applyQuaternion(M.world(m, i).head.q).z < 0.93) away += 1; return away > m.n * 0.3; };
/** How far the fingertips and what she holds up go: metres above the head joint and sideways, so that a camera can keep it all in view. */
function reachOf(m, props = []) {
  let top = -9, wide = 0;
  const below = { head: 0, upperChest: 0.187, hips: 0.42 }; // from the head joint down
  for (const { shape, bone, keys, turn } of props) {
    if (!(bone in below)) continue;
    const [tilt, , roll] = Array.isArray(turn) ? turn.map((a) => (a * Math.PI) / 180) : [0, 0, 0], points = (SHAPES[shape] ?? []).flatMap((s) => s.at(-1)).map(([x, y]) => [x * Math.cos(roll) - y * Math.sin(roll), (x * Math.sin(roll) + y * Math.cos(roll)) * Math.cos(tilt)]);
    for (const [, x, y, , size, strength] of keys) if (strength > 0.4) for (const [px, py] of points) { top = Math.max(top, y - below[bone] + py * size); wide = Math.max(wide, Math.abs(x + px * size)); }
  }
  const head = M.rest().world.head.y;
  for (let i = 0; i < m.n; i += 2) { const w = M.world(m, i); for (const s of ["left", "right"]) { const tip = M.V(s === "left" ? 0.03 : -0.03).applyQuaternion(w[`${s}MiddleDistal`].q).add(w[`${s}MiddleDistal`].p); top = Math.max(top, tip.y - head); wide = Math.max(wide, Math.abs(tip.x)); } }
  return [top, wide].map((v) => +v.toFixed(2));
}

/** What she swings goes much further than any other clip, and only for a moment: metres to her right, to her left and above the head joint, frame by frame. */
function swingOf(m, props) {
  let right = 0, left = 0, up = -9; const head = M.rest().world.head.y, RAD = PI / 180;
  for (let i = 0; i < m.n; i += 1) {
    const t = i / M.FPS, w = M.world(m, i);
    for (const { shape, bone, keys, turn, spin = 0 } of props) {
      const k = keys.findLastIndex((x) => x[0] <= t); if (k < 0 || k === keys.length - 1) continue;
      const [a, b] = [keys[k], keys[k + 1]], [x, y, z, size, strength] = a.slice(1).map((v, c) => v + (b[c + 1] - v) * M.ease((t - a[0]) / (b[0] - a[0]))); if (strength < 0.05) continue;
      const own = (Array.isArray(turn) ? w[bone].q.clone().multiply(M.deg(...turn)) : new M.Quaternion()).multiply(M.deg(0, 0, (spin * t) % 360));
      for (const p of (SHAPES[shape] ?? []).flatMap((q) => q.at(-1))) { const v = M.V(p[0], p[1], 0).multiplyScalar(size).applyQuaternion(own).add(M.V(x, y, z).applyQuaternion(w[bone].q)).add(w[bone].p); right = Math.max(right, -v.x); left = Math.max(left, v.x); up = Math.max(up, v.y - head); }
    }
  }
  return [right, left, up].map((v) => +v.toFixed(2));
}

fs.mkdirSync(out, { recursive: true });
let total = 0; const reach = {}, turns = {}, swings = {}, free = {}, wrong = [], STANDS = { idle: 3, idle_waist: 6, idle_clasp: 3 };
for (const [name, { make, bones, body }] of Object.entries(CLIPS)) {
  let m = make();
  // A gesture that never stops is not seen: it waits where it says the most, and what goes with it waits too.
  const short = CLIPS[name].kind === "gesture" && !m.loop && !bones ? 0.62 - held(name, m) : 0;
  if (short > 0) { const { motion, when } = linger(m, short + 0.1), late = (keys) => keys?.map(([t, ...k]) => [when(t), ...k]), c = CLIPS[name]; m = motion; Object.assign(c, { mouth: late(c.mouth), eyes: late(c.eyes), props: c.props?.map((p) => ({ ...p, keys: late(p.keys) })), fx: c.fx?.map((f) => ({ ...f, from: when(f.from), until: when(f.until) })), ...(c.grips && { grips: c.grips.map(when) }) }); }
  const { kind } = CLIPS[name], acts = kind === "gesture" || kind === "talk";
  if (acts || kind === "idle") seen(m);
  // An arm that a gesture has no use for stays as it was: she waves with one hand and leaves the other on her hip.
  const still = acts && !bones ? unused(m, BASE_LOOP) : [];
  loosen(m); if (acts || kind === "idle") for (let k = 0; k < 4 && ["left", "right"].some((side) => passing(m, side).some(Boolean)); k += 1) seen(m); if (still.length) free[name] = still; reach[name] = reachOf(m, CLIPS[name].props); turns[name] = CLIPS[name].away ?? (CLIPS[name].kind !== "talk" && turnsAway(m));
  if (CLIPS[name].swings) { swings[name] = swingOf(m, CLIPS[name].props); reach[name] = CLIPS[name].swings; }
  if (only.length && !only.includes(name)) continue;
  wrong.push([name, faults(name, m, { kind: CLIPS[name].kind, bones, stance: STANDS[name] })]);
  const size = M.writeVrma(path.join(out, `${name}.vrma`), m, name, (bones ?? (body === "upper" ? M.UPPER : M.BONES)).filter((b) => !still.some((side) => new RegExp(`^${side}(Shoulder|UpperArm|LowerArm|Hand|Thumb|Index|Middle|Ring|Little)`).test(b)))); total += size;
  console.log(`${name.padEnd(14)} ${(m.n / m.fps).toFixed(1).padStart(5)} s ${(size / 1024).toFixed(0).padStart(4)} KB`);
}
const tidy = (v) => (typeof v === "number" ? Math.round(v * 1e4) / 1e4 : Array.isArray(v) ? v.map(tidy) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, tidy(x)])) : v);
const index = Object.fromEntries(Object.entries(CLIPS).map(([name, c]) => [name, { kind: c.kind, ...(c.of && { of: c.of }), body: c.body ?? "full", ...(c.bones && { arms: false }), loop: Boolean(c.loop), in: c.in, out: c.out, emotions: c.emotions, weight: c.weight, reach: reach[name], ...(swings[name] && { swings: swings[name] }), ...(turns[name] && { turns: true }), ...(c.wide && { wide: true }), ...(c.holds && { holds: true }), ...Object.fromEntries(["face", "mouth", "eyes", "orb", "ice", "props", "fx", "grips"].flatMap((k) => (c[k] ? [[k, tidy(k === "orb" ? c[k].map((v) => [...v, 0].slice(0, 7)) : c[k])]] : []))) }]));
fs.writeFileSync(path.join(out, "index.json"), `{\n${Object.entries(index).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(",\n")}\n}\n`);
fs.writeFileSync(path.join(out, "props.json"), `{\n${Object.entries(SHAPES).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(",\n")}\n}\n`);

// What only the desktop pet does: its own folder and index, so that the panel and older pets never see it.
// `root`: [time, ahead, up] in hip heights, the ground she covers while the clip plays.
const petOut = path.join(out, "pet"), pet = { ...gaits(BASE_LOOP), ...stunts(BASE_LOOP, CLIPS.sit_idle.make(), take), ...bed() };
fs.mkdirSync(petOut, { recursive: true });
for (const [name, { motion: m, root }] of Object.entries(pet)) {
  loosen(m);
  if (only.length && !only.some((x) => name.startsWith(x))) continue;
  wrong.push([name, [...faults(name, m, { kind: "move" }), ...(name.startsWith("walk_run") ? reclines(m, root) : [])]]);
  const size = M.writeVrma(path.join(petOut, `${name}.vrma`), m, name, M.BONES, 0.06); total += size;
  console.log(`pet/${name.padEnd(20)} ${(m.n / m.fps).toFixed(1).padStart(5)} s ${(size / 1024).toFixed(0).padStart(4)} KB`);
}
const petIndex = Object.entries(pet).map(([name, { motion: m, root, loop, ...c }]) => [name, { seconds: +((loop ? m.n : m.n - 1) / m.fps).toFixed(6), loop: Boolean(loop), in: 0.22, reach: reachOf(m), root: M.straighten(root).map(tidy), ...tidy(c) }]);
fs.writeFileSync(path.join(petOut, "index.json"), `{\n${petIndex.map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(",\n")}\n}\n`);
console.log(`total ${(total / 1024).toFixed(0)} KB`);
console.log(`braço livre fica como estava: ${Object.entries(free).map(([n, l]) => `${n} (${l.join("+")})`).join(", ")}`);
console.log(`${wrong.filter(([, l]) => l.length).length} de ${wrong.length} clipes com defeito\n${verdict(wrong)}`);
