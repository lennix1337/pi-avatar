// Loose layers over the back. Each guide carries the original delayed bone and five lighter followers.
import { add, clamp, lateOf, lerp, mixSkins, mul, sheet, smooth, unit } from "./pano.mjs";

const LANES = 5;

const follower = (name, lane) => lateOf(`${name}_layer${lane}`);
export function followers(bone, name, at) {
  for (let lane = 1; lane <= LANES; lane++) bone(follower(name, lane), name, at);
}

// The same point of the guide and its follower agree at rest. Blend out of the guide only after the root is buried.
export function layers({ back, guides, surface, away, paint, fine, hems, count }) {
  const { sin, abs, sign } = Math;
  guides.forEach((guide, i) => {
    const centre = lerp(-0.96, 0.96, i / (guides.length - 1));
    for (let n = 0; n < count; n++) {
      const phase = i * 2.37 + n * 3.81;
      const small = n >= 3;
      const lane = 1 + n % LANES;
      const edge = abs(centre) > 0.85;
      const side = edge ? sign(centre) : sin(phase + 1) > 0 ? 1 : -1;
      const s = centre + 0.105 * sin(phase);
      const y = hems[i] + 0.041 * sin(phase * 1.7) + (n % 3) * 0.055 + (n >= 6 ? 0.085 : 0);
      let end = 0.3;
      while (end < 1 && surface(s, end)[1] > y) end += 0.002;
      const start = end * (0.36 + 0.14 * (1 + sin(phase * 2.2)));
      const half = (small ? 0.031 : 0.069) * (1 + 0.18 * sin(phase));
      const box = small ? fine : paint((n + i) % 5);
      const rows = Math.ceil((surface(s, start)[1] - y) / 0.014);
      const part = sheet(2, rows, (u, v) => {
        const open = smooth(0.04, 0.43, v);
        const width = lerp(0.02, 1, open) * (1 - 0.99 * smooth(0.52, 1.05, v));
        const curl = side * (0.084 + 0.057 * sin(phase * 1.6)) * smooth(0.48, 1, v);
        const across = s + curl + 0.054 * open * sin(phase + v * 5.8) + (2 * u - 1) * width * half;
        const p = surface(clamp(across, -1.21, 1.21), lerp(start, end, v));
        const lift = lerp(-0.009, 0.012 + 0.006 * sin(phase) + (u === 0.5 ? 0.003 : 0) * width, open);
        const pos = add(p, mul(away(p), lift + (edge ? 0.036 : 0.018) * smooth(0.46, 1, v)));
        const skin = guide(pos[1]);
        const lag = smooth(0.08, 0.65, v) * (0.81 + 0.18 * sin(phase));
        const dragged = skin.map(([name, w]) => [name === "J_Bip_C_Head" ? name : follower(name, lane), w]);
        return { pos, uv: [lerp(box[0], box[2], u), lerp(0.43, 0.996, v)], skin: mixSkins([[skin, 1 - lag], [dragged, lag]]) };
      }, away);
      part.nor = part.nor.map((normal, k) => unit(add(normal, away(part.pos[k]))));
      back.push(part);
    }
  });
}
