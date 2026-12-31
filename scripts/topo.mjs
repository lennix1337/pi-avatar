// The hair that lies on her skull. Without bones of its own it is a helmet: it turns with her head as one piece, and only what hangs from it moves. Here
// it is short locks around her head, from the crown to the ears and the brows, that swing by themselves and carry the long ones. The engine knows
// them by the name of their group, `HairTop`, and lets them slide around her skull but never into it.
import { along, clamp, lerp, mixSkins, smooth, strand } from "./pano.mjs";

const { PI, atan2, min, sin, abs } = Math;
/** Where they are around her head, 0 in front and PI behind, but for her brows: there each lock of the fringe has its own. */
const SIDES = [1.20, 1.85, 2.55];
/** How fast each joint comes back, and how much the air holds it: [over her brows, at her sides and behind]. */
const STIFF = [[0.58, 0.46, 0.36], [0.80, 0.66, 0.54]], DRAG = 0.10;
/** No two of them come back at the same pace: that is what opens a fringe into locks when she moves, and closes it when she stops. */
const PACE = (i) => 1 + 0.40 * sin(i * 2.4);

/**
 * `onHead(theta, height)`: a point of her hair; `heights`: of the joints, from the crown down; `middle`: z of her skull; `mine(name)`: whether a bone is of
 * her hair. A part with `lock`, an angle around her head, is one lock of the fringe: its tip goes as one. Hair that was held by `head` is held by these from now on: the parts of `parts`, but for those that are `still`, and the bones of what hangs.
 */
export function topHair({ bones, springs, head, onHead, heights, middle, parts, mine }) {
  const fringe = [...new Set(parts.flatMap((p) => (p.lock === undefined || abs(p.lock) > 1 ? [] : [p.lock])))];
  const AROUND = [...SIDES.map((a) => -a), ...fringe, ...SIDES, PI].sort((a, b) => a - b);
  const names = AROUND.map((theta, i) => heights.map((y, k) => { const name = `Hair_Top${i}_${k}`; bones.set(name, { parent: k ? `Hair_Top${i}_${k - 1}` : head, at: onHead(theta, y) }); return name; }));
  springs.unshift(...names.map((chain, i) => ({ name: "HairTop", colliderGroups: [], joints: chain.map((node, k) => (k === chain.length - 1 ? { node } : {
    node, hitRadius: 0.005, stiffness: along(STIFF[abs(AROUND[i]) < 1 ? 0 : 1].map((s, n) => [n, s * PACE(i)]), k), gravityPower: 0.05, gravityDir: [0, -1, 0], dragForce: DRAG,
  })) })));
  const column = ([x, y, z], lock) => {
    const n = AROUND.length, own = atan2(x, z - middle);
    const theta = lock === undefined ? own : lerp(own, lock, smooth(heights[1] + 0.01, heights[2], y));
    // The last one is behind her, between the first and the one before it.
    if (theta < AROUND[0]) return [n - 1, 0, clamp((theta + PI) / (AROUND[0] + PI))];
    const i = min(AROUND.findLastIndex((a) => a <= theta), n - 2);
    return [i, i + 1, clamp((theta - AROUND[i]) / (AROUND[i + 1] - AROUND[i]))];
  };
  const skin = (p, lock) => { const [a, b, f] = column(p, lock); return mixSkins([[strand(names[a], heights, p[1], head), 1 - f + 1e-6], [strand(names[b], heights, p[1], head), f + 1e-6]]); };
  for (const part of parts) if (!part.still) part.skin = part.skin.map((s, i) => (s.some(([name]) => name === head) ? mixSkins(s.map(([name, w]) => [name === head ? skin(part.pos[i], part.lock) : [[name, 1]], w])) : s));
  for (const [name, bone] of bones) if (bone.parent === head && mine(name) && !name.startsWith("Hair_Top")) {
    const [a, b, f] = column(bone.at), k = clamp(heights.findLastIndex((y) => bone.at[1] <= y), -1, heights.length - 2);
    if (k >= 0) bone.parent = names[f < 0.5 ? a : b][k];
  }
}
