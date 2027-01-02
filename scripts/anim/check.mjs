// What a finished clip may not do, measured on the clip itself. The build prints what fails; whether she has charm is for the eye.
import { passing } from "./act.mjs";
import { FPS, V, clamp, world } from "./motion.mjs";

const SIDES = ["left", "right"], sign = (side) => (side === "left" ? 1 : -1), DEG = 180 / Math.PI;
/** Clips that need what the others may not have: an arm at its full length, both arms as one, a hand bent against something, or no rest at all. */
const MAY = {
  straight: /stretch|point|side_|look_far|ice_lance|ice_scythe|cheer|jump_joy|high_five|celebrate|dance|cat|air_guitar|fall|hang|climb|stunt/,
  twin: /clap|read|prone|cupped|crew_|flower|crystal|heart|pray|cheer|jump_joy|celebrate|cover_ears|hide_face|shy|gasp|carry|type|sip|dance|orb|bow|offer|shrug|cat/,
  bent: /sit_|sleep|bow|pray|arms_crossed|swish|stern|chin|think|headphones|hide_face|cover_ears|idle_nape|look_far/,
  restless: /clap|dance|jump_joy|cheer|celebrate|twirl|shiver|cat|type|stomp|air_guitar|fist_pump|nod|shake|laugh|giggle|ice_|crew_pat|finger_wag|come_here|sort_cards|hum|heels|skate/,
};
const longest = (list) => { let best = 0, run = 0; for (const x of list) { run = x ? run + 1 : 0; best = Math.max(best, run); } return best; };

const ofChest = (W, side) => W.map((w) => w[`${side}Hand`].p.clone().sub(w.upperChest.p).applyQuaternion(w.upperChest.q.clone().invert()));
/** How fast each hand goes from her chest, in centimetres a second, and how fast her head turns, in degrees a second. */
function pace(m, W, hands) {
  const at = (l, i) => l[clamp(i, 0, m.n - 1)];
  return { fast: SIDES.map((x) => W.map((_, i) => at(hands[x], i + 1).distanceTo(at(hands[x], i - 1)) * 50 * FPS)), turns: W.map((_, i) => at(W, i + 1).head.q.angleTo(at(W, i - 1).head.q) * DEG * FPS / 2) };
}
/** For how long a gesture stays with her hands up, in seconds; for ever when it is one that has no rest. */
export function held(name, m) {
  if (MAY.restless.test(name)) return Infinity;
  const W = Array.from({ length: m.n }, (_, i) => world(m, i)), hands = Object.fromEntries(SIDES.map((x) => [x, ofChest(W, x)])), { fast, turns } = pace(m, W, hands), away = W.map((_, i) => Math.max(...SIDES.map((x) => hands[x][i].distanceTo(hands[x][0])))), top = Math.max(...away);
  return longest(W.map((_, i) => away[i] > top * 0.6 && Math.max(fast[0][i], fast[1][i]) < 8 && turns[i] < 25)) / FPS;
}

/** [what, how much] of everything that is wrong with `m`, called `name`. Lengths in centimetres, angles in degrees, times in seconds. */
export function faults(name, m, { kind, bones, stance } = {}) {
  const out = [], may = (what) => MAY[what].test(name), W = Array.from({ length: m.n }, (_, i) => world(m, i)), sec = (frames) => (frames / FPS).toFixed(1);
  if (bones && !bones.includes("leftUpperArm")) return out;
  const rest = kind === "rest" || kind === "move", hands = {}, bend = {};
  for (const side of SIDES) {
    const s = sign(side), of = (part) => W.map((w) => w[`${side}${part}`]), [S, E, H] = ["UpperArm", "LowerArm", "Hand"].map(of), dir = (a, b) => b.p.clone().sub(a.p).normalize();
    hands[side] = ofChest(W, side);
    bend[side] = W.map((_, i) => dir(S[i], E[i]).angleTo(dir(E[i], H[i])) * DEG);
    const locked = longest(bend[side].map((x) => x < 12)); if (!may("straight") && kind !== "move" && locked > 0.3 * FPS) out.push(["cotovelo travado", `${side} ${sec(locked)} s`]);
    const wrist = W.map((_, i) => dir(E[i], H[i]).angleTo(V(s).applyQuaternion(H[i].q)) * DEG), broken = longest(wrist.map((x) => x > 60)); if (!may("bent") && broken > 0.3 * FPS) out.push(["punho", `${side} ${Math.max(...wrist).toFixed(0)}° por ${sec(broken)} s`]);
    // Where an elbow goes on its own: away from the face, on the plane of shoulder, wrist and face. Only for a hand at work before her.
    const off = W.map((w, i) => {
      const line = dir(S[i], H[i]), flat = (v) => v.addScaledVector(line, -v.dot(line)); if (bend[side][i] < 40 || hands[side][i].z < 0.1) return 0;
      const face = V(0, 0.03, 0.07).applyQuaternion(w.head.q).add(w.head.p), away = flat(H[i].p.clone().sub(face)); return away.length() < 0.05 ? 0 : flat(E[i].p.clone().sub(S[i].p)).angleTo(away) * DEG;
    }), odd = longest(off.map((x) => x > 28)); if (!rest && odd > 0.3 * FPS) out.push(["cotovelo fora do plano", `${side} ${Math.max(...off).toFixed(0)}° por ${sec(odd)} s`]);
  }
  for (const side of SIDES) { const n = passing(m, side, W).filter(Boolean).length; if (!rest && n > 0.2 * FPS) out.push(["antebraço some atrás da mão", `${side} ${sec(n)} s`]); }
  if ((m.asked ?? 0) > 0.99 && !may("straight") && !rest) out.push(["alvo além do braço", `${(m.asked * 100).toFixed(0)}%`]);
  const mirrored = W.filter((_, i) => { const [l, r] = SIDES.map((x) => hands[x][i]); return Math.abs(l.x + r.x) < 0.02 && Math.abs(l.y - r.y) < 0.015 && Math.abs(l.z - r.z) < 0.02 && Math.abs(bend.left[i] - bend.right[i]) < 8; }).length / m.n;
  if (!may("twin") && kind !== "move" && mirrored > 0.5) out.push(["braços em espelho", `${(mirrored * 100).toFixed(0)}%`]);
  if (stance) {
    const tilt = (q) => Math.asin(clamp(V(1).applyQuaternion(q).y, -1, 1)) * DEG, mean = (l) => l.reduce((a, b) => a + b, 0) / l.length, hips = mean(W.map((w) => tilt(w.hips.q))), chest = mean(W.map((w) => tilt(w.upperChest.q)));
    if (hips * chest > 0 || Math.abs(hips) < stance) out.push(["sem contraposto", `quadril ${hips.toFixed(1)}°, ombros ${chest.toFixed(1)}°`]);
  }
  if (kind === "gesture" && !m.loop) {
    const { fast, turns } = pace(m, W, hands), rests = held(name, m);
    if (rests < 0.48) out.push(["sem parada", `${rests.toFixed(1)} s`]);
    const starts = (list, least) => list.findIndex((x) => x > least), arm = starts(W.map((_, i) => Math.max(fast[0][i], fast[1][i])), 12), head = starts(turns, 6); if (head > arm + 1) out.push(["cabeça depois do braço", `${head - arm} quadros`]);
  }
  return out;
}
/** A run must lean the way it covers ground. `root`: [time, ahead, up] in hip heights, as the index has it. */
export function reclines(m, root) {
  const at = (t) => { const i = root.findIndex((k) => k[0] >= t), b = root[i < 0 ? root.length - 1 : i], a = root[Math.max(0, (i < 0 ? root.length : i) - 1)]; return b[0] > a[0] ? a[1] + (b[1] - a[1]) * clamp((t - a[0]) / (b[0] - a[0]), 0, 1) : b[1]; };
  const leans = [];
  for (let i = 1; i < m.n - 1; i += 1) {
    const speed = (at((i + 1) / FPS) - at((i - 1) / FPS)) * FPS / 2; if (Math.abs(speed) < 0.4) continue;
    const w = world(m, i), d = w.neck.p.clone().sub(w.hips.p); leans.push(Math.atan2(d.x * Math.sign(speed), d.y) * DEG);
  }
  const worst = Math.min(...leans);
  return worst < 3 ? [["corre para trás", `${worst.toFixed(1)}° em ${leans.filter((x) => x < 3).length} quadros`]] : [];
}
/** What all of them add up to, worst first. */
export function verdict(all) {
  const sums = {}; for (const [name, list] of all) for (const [what, much] of list) (sums[what] ??= []).push(`${name} ${much}`);
  return Object.entries(sums).sort((a, b) => b[1].length - a[1].length).map(([what, list]) => `${what}: ${list.length}\n  ${list.join("\n  ")}`).join("\n");
}
