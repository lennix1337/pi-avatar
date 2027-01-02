import { CanvasTexture, ConeGeometry, CylinderGeometry, ExtrudeGeometry, OctahedronGeometry, PlaneGeometry, SphereGeometry, SRGBColorSpace } from 'three';
import { caixa, peca } from './lembrancas.js';
import { AMBAR, BANCO, ceuDe, ehNoite, forma, JANELA, LANTERNA, misto, solDe, sorte } from './planta.js';

const { sin, cos, max, abs, PI } = Math;
const TINGE = { calma: [AMBAR, 1], alegre: ['#ffc46a', 1.15], empolgada: ['#ffc870', 1.3], carinhosa: ['#ff9f9a', 1.05], manhosa: ['#ffa9a0', 0.9], chateada: ['#9fb4e8', 0.7], brava: ['#ff8a5c', 0.85], sonolenta: ['#ff9d4d', 0.5] };
/** The window sky by hour: high, mid, horizon, mountain, snow on the ground, the color of the light that comes in and how much. The day is mild on purpose: the orb and the ring are what shine most. */
const CEUS = [
  [0, '#040b1e', '#0a1f3f', '#15405a', '#0c1f36', '#1a3854', '#6fa8e0', 0.16], [4.8, '#081430', '#1f2f62', '#5a5c94', '#16274a', '#324a76', '#8f9be6', 0.26], [6.4, '#22427c', '#8478b4', '#f0a48c', '#3c5488', '#a898c0', '#ffc0a4', 0.55],
  [8, '#2b5f97', '#7ea6cf', '#f1c6a6', '#5078a4', '#cfc6d8', '#ffdcc0', 0.75], [10.5, '#2873aa', '#74b5d8', '#c4e0ea', '#5590b8', '#c9e0ec', '#d4ecff', 0.9], [13, '#2577ae', '#6fbbdf', '#b9dfec', '#5796bc', '#cbe4ef', '#d0edff', 1], [16, '#2f6ca6', '#86aed4', '#f0d9b4', '#5a86b0', '#d6d8de', '#ffe6c4', 0.85],
  [18, '#22326f', '#7d5fa8', '#f0936c', '#38427f', '#8d76ae', '#ffa884', 0.52], [19.2, '#111f4c', '#43408a', '#a8688e', '#212f60', '#4f5488', '#b894dc', 0.32], [20.8, '#060f28', '#0f2850', '#205070', '#0f2440', '#1f4060', '#7db0e8', 0.2], [24, '#040b1e', '#0a1f3f', '#15405a', '#0c1f36', '#1a3854', '#6fa8e0', 0.16],
];
/** The view: gradient, stars, ranges, pines and the snow on the ground. */
function vista(hora, nevando) {
  const l = 384, a = 610, tela = Object.assign(document.createElement('canvas'), { width: l, height: a }), g = tela.getContext('2d'), [alto, meio, baixo, monte, chao] = ceuDe(CEUS, hora), noite = ehNoite(hora) ? 1 : 0, d = g.createLinearGradient(0, 0, 0, a * 0.74);
  d.addColorStop(0, alto); d.addColorStop(0.55, meio); d.addColorStop(1, baixo); g.fillStyle = d; g.fillRect(0, 0, l, a);
  if (noite) for (let i = 0; i < 80; i += 1) { g.fillStyle = `rgb(220 240 255 / ${0.25 + 0.6 * sorte(i)})`; g.beginPath(); g.arc(sorte(i + 100) * l, sorte(i + 200) * a * 0.6, 0.7 + 1.2 * sorte(i + 300) ** 3, 0, 7); g.fill(); }
  if (noite) for (let k = 0; k < 2; k += 1) for (let x = 0; x < l; x += 2) { const y = a * (0.32 + 0.1 * k) + 42 * sin(x / 70 + k * 2) + 12 * sin(x / 23 + k), h = 150 + 50 * sin(x / 34 + k * 3), q = g.createLinearGradient(0, y - h, 0, y); q.addColorStop(0, 'rgb(110 120 255 / 0)'); q.addColorStop(0.7, 'rgb(80 230 200 / .13)'); q.addColorStop(1, 'rgb(120 255 210 / 0)'); g.fillStyle = q; g.fillRect(x, y - h, 2, h); }
  const sol = solDe(hora);
  if (sol !== undefined) { const x = l * (0.12 + 0.76 * sol), y = a * (0.66 - 0.5 * sin(sol * PI)), h = g.createRadialGradient(x, y, 0, x, y, 150); h.addColorStop(0, 'rgb(255 250 232 / .85)'); h.addColorStop(0.09, 'rgb(255 240 214 / .5)'); h.addColorStop(1, 'rgb(255 226 190 / 0)'); g.fillStyle = h; g.fillRect(0, 0, l, a); }
  // Each range has the light-facing side brighter: facets, like the room's pieces.
  const serra = (base, altura, tom, claro, semente) => { for (let i = -1, x = -30; x < l + 30; i += 1) { const w = 58 + 60 * sorte(i + semente), h = altura * (0.45 + 0.55 * sorte(i * 3 + semente)), cume = x + w * (0.4 + 0.2 * sorte(i + semente + 9)); g.fillStyle = tom; g.beginPath(); g.moveTo(x - 26, base); g.lineTo(cume, base - h); g.lineTo(x + w + 26, base); g.fill(); g.fillStyle = claro; g.beginPath(); g.moveTo(cume, base - h); g.lineTo(cume + w * 0.12, base - h * 0.45); g.lineTo(cume - 5, base - h * 0.3); g.lineTo(x - 26, base); g.fill(); x += w; } g.fillStyle = tom; g.fillRect(0, base - 1, l, 80); };
  serra(a * 0.7, 150, misto(monte, baixo, 0.55), misto(monte, baixo, 0.72), 3); serra(a * 0.74, 96, misto(monte, baixo, 0.18), misto(monte, chao, 0.45), 41);
  g.fillStyle = misto(chao, monte, 0.25); g.beginPath(); g.moveTo(0, a * 0.755); g.quadraticCurveTo(l * 0.35, a * 0.7, l, a * 0.775); g.lineTo(l, a); g.lineTo(0, a); g.fill();
  for (let i = 0; i < 11; i += 1) { const x = l * sorte(i + 7), y = a * (0.755 + 0.05 * sorte(i + 27)), h = 40 + 46 * sorte(i + 47); for (let k = 0; k < 3; k += 1) for (const [lado, tom] of [[-1, monte], [1, misto(monte, chao, 0.3)]]) { g.fillStyle = tom; g.beginPath(); g.moveTo(x, y - h + k * h * 0.26); g.lineTo(x + lado * h * (0.15 + 0.07 * k), y - h * 0.58 + k * h * 0.27); g.lineTo(x, y - h * 0.62 + k * h * 0.27); g.fill(); } }
  g.fillStyle = chao; g.beginPath(); g.moveTo(0, a * 0.83); g.quadraticCurveTo(l * 0.6, a * 0.77, l, a * 0.85); g.lineTo(l, a); g.lineTo(0, a); g.fill();
  if (nevando) for (let i = 0; i < 70; i += 1) { g.fillStyle = `rgb(240 248 255 / ${0.3 + 0.5 * sorte(i + 500)})`; g.beginPath(); g.arc(sorte(i + 600) * l, sorte(i + 700) * a, 1 + 2 * sorte(i + 800), 0, 7); g.fill(); }
  return Object.assign(new CanvasTexture(tela), { colorSpace: SRGBColorSpace });
}

const contorno = ({ l, a, corte: c }, folga = 0) => [[-l / 2 - folga, -folga], [l / 2 + folga, -folga], [l / 2 + folga, a - c + folga * 0.42], [l / 2 - c + folga * 0.42, a + folga], [-l / 2 + c - folga * 0.42, a + folga], [-l / 2 - folga, a - c + folga * 0.42]];
const NAVAL = '#1d5478', CLARO = '#3f8ab8', ROXO = '#5d53b4';

/** The fixed pieces: ice-stone wall, window, seat with cushion and blanket, shelves, lantern. */
function moveis({ festa, pijama, fora, terceira }) {
  const p = [], { x, y, z, l, a } = JANELA, J = (dx, dy, dz = 0) => [x + dx, y + dy, z + dz];
  const muro = new PlaneGeometry(2.4, 1.9, 15, 12), m = muro.attributes.position; for (let i = 0; i < m.count; i += 1) m.setXYZ(i, m.getX(i) + 0.09 * (sorte(i) - 0.5), m.getY(i) + 0.09 * (sorte(i + 50) - 0.5), 0.035 * sorte(i + 90)); p.push(peca(muro, '#1a4668', { em: [0, 1.15, -1.13] }));
  const moldura = forma(contorno(JANELA, 0.034)); moldura.holes.push(forma(contorno(JANELA))); p.push(peca(new ExtrudeGeometry(moldura, { depth: 0.12, bevelEnabled: true, bevelSize: 0.005, bevelThickness: 0.005, bevelSegments: 1 }), '#2f749f', { em: J(0, 0, -0.1), fio: true }));
  p.push(caixa(0.013, a, 0.016, CLARO, { em: J(0, a / 2, -0.06) }), caixa(l, 0.013, 0.016, CLARO, { em: J(0, JANELA.trave, -0.06) }), caixa(0.6, 0.022, 0.17, CLARO, { em: J(0, -0.005, 0.045), fio: true }));
  for (let i = 0; i < 9; i += 1) { const c = 0.03 + 0.06 * sorte(i + 5); p.push(peca(new ConeGeometry(0.006 + 0.005 * sorte(i), c, 5), '#a9dcff', { tipo: 'gelo', em: J(-0.2 + i * 0.05, a - 0.002 - c / 2 - max(0, abs(-0.2 + i * 0.05) - 0.11), -0.02), gira: [PI, 0, 0] })); }
  for (const [dx, w, h] of [[-0.12, 0.2, 0.03], [0.1, 0.24, 0.022]]) p.push(peca(new SphereGeometry(0.5, 9, 6), '#cfe6f6', { em: J(dx, 0.004, -0.075), estica: [w, h * 2, 0.05] }));
  // The seat: box on the wall, cushion, soft backrest and the blanket draped in front.
  p.push(caixa(0.8, 0.5, 0.44, '#16405e', { em: [-0.52, BANCO.y - 0.31, -0.88], fio: true }), caixa(0.84, 0.02, 0.47, NAVAL, { em: [-0.52, BANCO.y - 0.055, -0.87], fio: true }), caixa(0.78, 0.046, 0.42, ROXO, { em: [-0.52, BANCO.y - 0.022, -0.87] }));
  p.push(peca(new SphereGeometry(0.5, 8, 6), '#8a80dc', { em: [-0.8, BANCO.y + 0.085, -0.86], gira: [0.1, 0.5, 0.25], estica: [0.12, 0.2, 0.24] }), peca(new SphereGeometry(0.5, 8, 6), '#c9d8f4', { em: [-0.725, BANCO.y + 0.06, -0.78], gira: [0.2, 0.4, 0.5], estica: [0.09, 0.15, 0.17] }));
  const manta = pijama ? '#a878b4' : '#6f93cf'; p.push(caixa(0.2, 0.012, 0.44, manta, { em: [-0.235, BANCO.y + 0.008, -0.865] }), caixa(0.2, 0.17, 0.01, manta, { em: [-0.235, BANCO.y - 0.075, -0.638] }), ...[-0.045, -0.115].map((d) => caixa(0.2, 0.012, 0.012, ROXO, { em: [-0.235, BANCO.y + d, -0.636] })));
  for (const [py, px, w] of [[1.44, 0.535, 0.5], [1.19, 0.6, 0.38], ...(terceira ? [[0.95, 0.68, 0.26]] : [])]) { p.push(caixa(w, 0.017, 0.15, CLARO, { em: [px, py, -1], fio: true })); for (const s of [-1, 1]) p.push(caixa(0.012, 0.055, 0.1, NAVAL, { em: [px + s * (w / 2 - 0.05), py - 0.034, -1.03] })); }
  for (let i = 0; i < 6; i += 1) { const c = 0.018 + 0.04 * sorte(i + 30); p.push(peca(new ConeGeometry(0.0055, c, 5), '#a9dcff', { tipo: 'gelo', em: [0.4 + i * 0.055, 1.432 - c / 2, -0.93], gira: [PI, 0, 0] })); }
  const [lx, ly, lz] = LANTERNA; p.push(caixa(0.0035, 0.4, 0.0035, CLARO, { em: [lx, ly + 0.28, lz] }), peca(new OctahedronGeometry(0.03), fora ? '#41586c' : '#ffe2b0', { tipo: 'luz', em: [lx, ly, lz], estica: [1, 1.5, 1] }));
  for (let i = 0; i < 4; i += 1) { const g = i * PI / 2 + PI / 4; p.push(caixa(0.004, 0.13, 0.004, '#c99a55', { tipo: 'ouro', em: [lx + 0.04 * cos(g), ly, lz + 0.04 * sin(g)] })); } for (const [s, r] of [[1, 0.05], [-1, 0.044]]) p.push(peca(new CylinderGeometry(s > 0 ? 0.012 : r, s > 0 ? r : 0.03, 0.02, 4), '#c99a55', { tipo: 'ouro', em: [lx, ly + s * 0.072, lz] }));
  const varal = (i) => [-0.78 + 0.125 * i, 1.675 - 0.1 * sin(i / 12 * PI) - 0.03 * abs(sin(i / 4 * PI)), -0.93];
  if (festa) for (let i = 0; i < 13; i += 1) { const em = varal(i), [x2, y2] = varal(i + 1), dx = x2 - em[0], dy = y2 - em[1]; if (i < 12) p.push(caixa(Math.hypot(dx, dy), 0.003, 0.003, CLARO, { em: [em[0] + dx / 2, em[1] + dy / 2 + 0.018, -0.93], gira: [0, 0, Math.atan2(dy, dx)] })); p.push(peca(new OctahedronGeometry(0.0145), ['#ffd38a', '#ff9ac2', '#8defff', '#c3b0ff'][i % 4], { tipo: 'luz', em, estica: [1, 1.4, 1] })); }
  // She left: the sign that hangs in her place.
  if (fora) p.push(caixa(0.62, 0.092, 0.016, '#215a80', { em: [0, 1.4, -0.92], fio: true }), ...[-1, 1].map((s) => caixa(0.0035, 0.36, 0.0035, CLARO, { em: [s * 0.2, 1.63, -0.92] })), ...[-1, 1].map((s) => peca(new OctahedronGeometry(0.011), '#ffd38a', { tipo: 'ouro', em: [s * 0.2, 1.433, -0.908] })));
  return p;
}
/** Her things fill what is still empty: with no memories at all, the shelf does not look abandoned. */
const DELA = [
  ['meio', 2, () => [0, 1, 2, 3, 4].map((i) => peca(new ConeGeometry(0.011 + 0.004 * sorte(i), 0.05 + 0.05 * sorte(i + 3), 5), i % 2 ? '#c9c2ff' : '#9fe0ff', { tipo: 'gelo', em: [(i - 2) * 0.014, 0.026 + 0.02 * sorte(i + 3), 0.012 * (i % 2)], gira: [0, i, (2 - i) * 0.22] }))],
  ['cima', 0, () => [caixa(0.075, 0.017, 0.056, '#4b57b8', { em: [0, 0.0085, 0], gira: [0, 0.2, 0] }), caixa(0.066, 0.015, 0.052, '#2f86ae', { em: [0, 0.0245, 0], gira: [0, -0.1, 0] }), peca(new CylinderGeometry(0.02, 0.016, 0.034, 9), '#e6eefc', { em: [0, 0.049, 0] })]],
  ['meio', 0, () => [peca(new CylinderGeometry(0.017, 0.02, 0.05, 8), '#e9e2f4', { em: [0, 0.025, 0] }), peca(new OctahedronGeometry(0.008), '#ffdf9e', { tipo: 'luz', em: [0, 0.064, 0], estica: [0.8, 1.7, 0.8] }), peca(new CylinderGeometry(0.03, 0.026, 0.007, 8), '#c99a55', { tipo: 'ouro', em: [0, 0.0035, 0] })]],
  ['cima', 3, () => [peca(new SphereGeometry(0.03, 9, 7), '#bfe4ff', { tipo: 'gelo', em: [0, 0.046, 0] }), peca(new CylinderGeometry(0.022, 0.03, 0.018, 8), '#5d53b4', { em: [0, 0.009, 0] })]],
];

/** Neve's house: a corner of ice over snowy mountains, with northern lights at night. */
export const CASA_DE_GELO = {
  ceu: (hora) => ceuDe(CEUS, hora), contorno: (folga) => contorno(JANELA, folga), vista, moveis, dela: DELA, tinge: TINGE, festa: ['#ffab8a', 1.2], fio: ['#8fe2ff', 0.3], cristal: '#1b5f92', canto: '#5fb4ff', ar: ['#79bdf0', '#0a1c30'], brilho: ['#f4fdff', '#8fe2ff', '#dff6ff'],
  vidro: `  if (aurora > 0.) for (int k = 0; k < 2; k++) { float f = float(k), x = p.x * 7. + f * 2.4, base = .5 + .07 * f + .05 * sin(x + t * .13) + .025 * sin(x * 2.7 - t * .21 + f), h = (p.y - base) / (.17 + .05 * sin(x * 1.3 + t * .1)); if (h > 0. && h < 1.) luz += mix(vec3(.18, .95, .66), vec3(.42, .38, 1.), h) * smoothstep(0., .1, h) * pow(1. - h, 1.5) * (.55 + .45 * sin(x * 5. + t * .5 + 2. * sin(x * 2. - t * .3))) * .5 * aurora; }
  if (neve > 0.) for (int k = 0; k < 3; k++) { float f = float(k), e = 9. + 5. * f; vec2 q = p * e + vec2(.35 * sin(t * .4 + f + p.y * 3.), t * (.75 - .12 * f)), c = floor(q); float r = s(c + f * 17.); if (r > .45) { vec2 d = fract(q) - .5 - .3 * (vec2(s(c + 3.1), s(c + 7.7)) - .5); luz += vec3(.86, .94, 1.) * smoothstep(.13, .03, length(d)) * (.75 - .18 * f) * neve; } }`,
};
