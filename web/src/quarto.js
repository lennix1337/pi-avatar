import { ACESFilmicToneMapping, AdditiveBlending, CanvasTexture, Color, ConeGeometry, CylinderGeometry, DoubleSide, EdgesGeometry, ExtrudeGeometry, Float32BufferAttribute, Group, HemisphereLight, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial, MeshStandardMaterial, NoToneMapping, OctahedronGeometry, PCFShadowMap, PerspectiveCamera, PlaneGeometry, PointLight, Scene, ShaderMaterial, Shape, ShapeGeometry, SphereGeometry, SRGBColorSpace, Vector3 } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { caixa, idade, LEMBRANCAS, levar, peca } from './lembrancas.js';

const { sin, cos, min, max, abs, floor, PI } = Math, suave = (x) => { const p = min(1, max(0, x)); return p * p * (3 - 2 * p); };
/** O céu da janela por hora: alto, meio, horizonte, montanha, neve no chão, cor da luz que entra e quanta. O dia é brando de propósito: o orbe e o anel são o que mais brilha. */
const CEUS = [
  [0, '#040b1e', '#0a1f3f', '#15405a', '#0c1f36', '#1a3854', '#6fa8e0', 0.16], [4.8, '#081430', '#1f2f62', '#5a5c94', '#16274a', '#324a76', '#8f9be6', 0.26], [6.4, '#22427c', '#8478b4', '#f0a48c', '#3c5488', '#a898c0', '#ffc0a4', 0.55],
  [8, '#2b5f97', '#7ea6cf', '#f1c6a6', '#5078a4', '#cfc6d8', '#ffdcc0', 0.75], [10.5, '#2873aa', '#74b5d8', '#c4e0ea', '#5590b8', '#c9e0ec', '#d4ecff', 0.9], [13, '#2577ae', '#6fbbdf', '#b9dfec', '#5796bc', '#cbe4ef', '#d0edff', 1], [16, '#2f6ca6', '#86aed4', '#f0d9b4', '#5a86b0', '#d6d8de', '#ffe6c4', 0.85],
  [18, '#22326f', '#7d5fa8', '#f0936c', '#38427f', '#8d76ae', '#ffa884', 0.52], [19.2, '#111f4c', '#43408a', '#a8688e', '#212f60', '#4f5488', '#b894dc', 0.32], [20.8, '#060f28', '#0f2850', '#205070', '#0f2440', '#1f4060', '#7db0e8', 0.2], [24, '#040b1e', '#0a1f3f', '#15405a', '#0c1f36', '#1a3854', '#6fa8e0', 0.16],
];
/** Como o humor e a roupa tingem o lugar: a cor da lanterna, a força dela e as luzinhas de festa. */
const AMBAR = '#ffb757', TINGE = { calma: [AMBAR, 1], alegre: ['#ffc46a', 1.15], empolgada: ['#ffc870', 1.3], carinhosa: ['#ff9f9a', 1.05], manhosa: ['#ffa9a0', 0.9], chateada: ['#9fb4e8', 0.7], brava: ['#ff8a5c', 0.85], sonolenta: ['#ff9d4d', 0.5] };
const PASSADAS = 14, CABEM = 12, NOITE = [20.5, 4.6];
/** A altura da base da cabeça para a qual o quarto foi desenhado, em metros: com outra personagem, ele sobe ou desce junto. */
export const CABECA = 1.318;
const JANELA = { x: -0.5, y: 0.985, z: -1, l: 0.46, a: 0.73, corte: 0.12, trave: 0.455 }, LANTERNA = [0.235, 1.6, -0.9];
export const BANCO = { x: -0.46, y: 0.85, z: -0.8 };
/** Os lugares das lembranças: `[x, y, z, giro]`; `fio` pendura na janela. A ordem é a de encher, para poucas também ficarem bem. */
const LUGARES = {
  cima: [[0.475, 1.4495, -0.985, 0.1], [0.6, 1.4495, -0.99, -0.12], [0.355, 1.4495, -0.985, 0.16], [0.72, 1.4495, -0.985, -0.2]], meio: [[0.605, 1.1995, -0.985, -0.1], [0.48, 1.1995, -0.985, 0.12], [0.725, 1.1995, -0.985, -0.22]], baixo: [[0.64, 0.9595, -0.985, -0.08], [0.75, 0.9595, -0.985, -0.2]],
  peitoril: [[-0.685, 1.003, -0.93, 0.25], [-0.315, 1.003, -0.93, -0.1], [-0.5, 1.003, -0.93, 0]], fio: [[-0.63, 1.63, -0.915, 0.2], [-0.385, 1.585, -0.915, -0.2], [-0.555, 1.5, -0.915, 0.1]],
};
const PREFERE = { trofeu: ['cima', 'meio'], floco: ['fio', 'cima'], livro: ['meio', 'cima'], jogo: ['cima', 'meio'], quadro: ['meio', 'baixo'], planta: ['peitoril', 'baixo'], presente: ['baixo', 'peitoril'] }, GERAL = ['cima', 'meio', 'baixo', 'peitoril'];

const sorte = (n) => { const x = sin(n * 127.1 + 11.7) * 43758.5453; return x - floor(x); };
const tinta = new Color(), misto = (a, b, k) => `#${tinta.set(a).lerp(new Color(b), k).getHexString()}`;
function ceuDe(hora) { const i = max(1, CEUS.findIndex(([h]) => h >= hora)), a = CEUS[i - 1], b = CEUS[i], k = suave((hora - a[0]) / (b[0] - a[0])); return b.slice(1).map((v, j) => (typeof v === 'number' ? a[j + 1] + (v - a[j + 1]) * k : misto(a[j + 1], v, k))); }
const ehNoite = (hora) => hora > NOITE[0] || hora < NOITE[1];
/** De vez em quando neva: umas seis vezes por dia, por quarenta minutos, sempre nas mesmas horas daquele dia. */
export const neva = (agora = new Date()) => sorte(floor(agora.getTime() / 2_400_000)) < 0.17;

/** A vista: gradiente, estrelas, serras, pinheiros e a neve do chão. */
function vista(hora, nevando) {
  const l = 384, a = 610, tela = Object.assign(document.createElement('canvas'), { width: l, height: a }), g = tela.getContext('2d'), [alto, meio, baixo, monte, chao] = ceuDe(hora), noite = ehNoite(hora) ? 1 : 0, d = g.createLinearGradient(0, 0, 0, a * 0.74);
  d.addColorStop(0, alto); d.addColorStop(0.55, meio); d.addColorStop(1, baixo); g.fillStyle = d; g.fillRect(0, 0, l, a);
  if (noite) for (let i = 0; i < 80; i += 1) { g.fillStyle = `rgb(220 240 255 / ${0.25 + 0.6 * sorte(i)})`; g.beginPath(); g.arc(sorte(i + 100) * l, sorte(i + 200) * a * 0.6, 0.7 + 1.2 * sorte(i + 300) ** 3, 0, 7); g.fill(); }
  if (noite) for (let k = 0; k < 2; k += 1) for (let x = 0; x < l; x += 2) { const y = a * (0.32 + 0.1 * k) + 42 * sin(x / 70 + k * 2) + 12 * sin(x / 23 + k), h = 150 + 50 * sin(x / 34 + k * 3), q = g.createLinearGradient(0, y - h, 0, y); q.addColorStop(0, 'rgb(110 120 255 / 0)'); q.addColorStop(0.7, 'rgb(80 230 200 / .13)'); q.addColorStop(1, 'rgb(120 255 210 / 0)'); g.fillStyle = q; g.fillRect(x, y - h, 2, h); }
  const sol = hora > 5.8 && hora < 18.7 ? (hora - 5.8) / 12.9 : undefined;
  if (sol !== undefined) { const x = l * (0.12 + 0.76 * sol), y = a * (0.66 - 0.5 * sin(sol * PI)), h = g.createRadialGradient(x, y, 0, x, y, 150); h.addColorStop(0, 'rgb(255 250 232 / .85)'); h.addColorStop(0.09, 'rgb(255 240 214 / .5)'); h.addColorStop(1, 'rgb(255 226 190 / 0)'); g.fillStyle = h; g.fillRect(0, 0, l, a); }
  // Cada serra tem a face da luz mais clara: facetas, como as peças do quarto.
  const serra = (base, altura, tom, claro, semente) => { for (let i = -1, x = -30; x < l + 30; i += 1) { const w = 58 + 60 * sorte(i + semente), h = altura * (0.45 + 0.55 * sorte(i * 3 + semente)), cume = x + w * (0.4 + 0.2 * sorte(i + semente + 9)); g.fillStyle = tom; g.beginPath(); g.moveTo(x - 26, base); g.lineTo(cume, base - h); g.lineTo(x + w + 26, base); g.fill(); g.fillStyle = claro; g.beginPath(); g.moveTo(cume, base - h); g.lineTo(cume + w * 0.12, base - h * 0.45); g.lineTo(cume - 5, base - h * 0.3); g.lineTo(x - 26, base); g.fill(); x += w; } g.fillStyle = tom; g.fillRect(0, base - 1, l, 80); };
  serra(a * 0.7, 150, misto(monte, baixo, 0.55), misto(monte, baixo, 0.72), 3); serra(a * 0.74, 96, misto(monte, baixo, 0.18), misto(monte, chao, 0.45), 41);
  g.fillStyle = misto(chao, monte, 0.25); g.beginPath(); g.moveTo(0, a * 0.755); g.quadraticCurveTo(l * 0.35, a * 0.7, l, a * 0.775); g.lineTo(l, a); g.lineTo(0, a); g.fill();
  for (let i = 0; i < 11; i += 1) { const x = l * sorte(i + 7), y = a * (0.755 + 0.05 * sorte(i + 27)), h = 40 + 46 * sorte(i + 47); for (let k = 0; k < 3; k += 1) for (const [lado, tom] of [[-1, monte], [1, misto(monte, chao, 0.3)]]) { g.fillStyle = tom; g.beginPath(); g.moveTo(x, y - h + k * h * 0.26); g.lineTo(x + lado * h * (0.15 + 0.07 * k), y - h * 0.58 + k * h * 0.27); g.lineTo(x, y - h * 0.62 + k * h * 0.27); g.fill(); } }
  g.fillStyle = chao; g.beginPath(); g.moveTo(0, a * 0.83); g.quadraticCurveTo(l * 0.6, a * 0.77, l, a * 0.85); g.lineTo(l, a); g.lineTo(0, a); g.fill();
  if (nevando) for (let i = 0; i < 70; i += 1) { g.fillStyle = `rgb(240 248 255 / ${0.3 + 0.5 * sorte(i + 500)})`; g.beginPath(); g.arc(sorte(i + 600) * l, sorte(i + 700) * a, 1 + 2 * sorte(i + 800), 0, 7); g.fill(); }
  return Object.assign(new CanvasTexture(tela), { colorSpace: SRGBColorSpace });
}

const contorno = ({ l, a, corte: c }, folga = 0) => [[-l / 2 - folga, -folga], [l / 2 + folga, -folga], [l / 2 + folga, a - c + folga * 0.42], [l / 2 - c + folga * 0.42, a + folga], [-l / 2 + c - folga * 0.42, a + folga], [-l / 2 - folga, a - c + folga * 0.42]];
const forma = (pontos) => { const s = new Shape(); pontos.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y))); s.closePath(); return s; };
const NAVAL = '#1d5478', CLARO = '#3f8ab8', ROXO = '#5d53b4';

/** As peças fixas: parede de pedra de gelo, janela, assento com almofada e manta, prateleiras, lanterna. */
function moveis({ festa, pijama, fora, terceira }) {
  const p = [], { x, y, z, l, a } = JANELA, J = (dx, dy, dz = 0) => [x + dx, y + dy, z + dz];
  const muro = new PlaneGeometry(2.4, 1.9, 15, 12), m = muro.attributes.position; for (let i = 0; i < m.count; i += 1) m.setXYZ(i, m.getX(i) + 0.09 * (sorte(i) - 0.5), m.getY(i) + 0.09 * (sorte(i + 50) - 0.5), 0.035 * sorte(i + 90)); p.push(peca(muro, '#1a4668', { em: [0, 1.15, -1.13] }));
  const moldura = forma(contorno(JANELA, 0.034)); moldura.holes.push(forma(contorno(JANELA))); p.push(peca(new ExtrudeGeometry(moldura, { depth: 0.12, bevelEnabled: true, bevelSize: 0.005, bevelThickness: 0.005, bevelSegments: 1 }), '#2f749f', { em: J(0, 0, -0.1), fio: true }));
  p.push(caixa(0.013, a, 0.016, CLARO, { em: J(0, a / 2, -0.06) }), caixa(l, 0.013, 0.016, CLARO, { em: J(0, JANELA.trave, -0.06) }), caixa(0.6, 0.022, 0.17, CLARO, { em: J(0, -0.005, 0.045), fio: true }));
  for (let i = 0; i < 9; i += 1) { const c = 0.03 + 0.06 * sorte(i + 5); p.push(peca(new ConeGeometry(0.006 + 0.005 * sorte(i), c, 5), '#a9dcff', { tipo: 'gelo', em: J(-0.2 + i * 0.05, a - 0.002 - c / 2 - max(0, abs(-0.2 + i * 0.05) - 0.11), -0.02), gira: [PI, 0, 0] })); }
  for (const [dx, w, h] of [[-0.12, 0.2, 0.03], [0.1, 0.24, 0.022]]) p.push(peca(new SphereGeometry(0.5, 9, 6), '#cfe6f6', { em: J(dx, 0.004, -0.075), estica: [w, h * 2, 0.05] }));
  // O assento: caixa na parede, almofada, encosto fofo e a manta caída na frente.
  p.push(caixa(0.8, 0.5, 0.44, '#16405e', { em: [-0.52, BANCO.y - 0.31, -0.88], fio: true }), caixa(0.84, 0.02, 0.47, NAVAL, { em: [-0.52, BANCO.y - 0.055, -0.87], fio: true }), caixa(0.78, 0.046, 0.42, ROXO, { em: [-0.52, BANCO.y - 0.022, -0.87] }));
  p.push(peca(new SphereGeometry(0.5, 8, 6), '#8a80dc', { em: [-0.8, BANCO.y + 0.085, -0.86], gira: [0.1, 0.5, 0.25], estica: [0.12, 0.2, 0.24] }), peca(new SphereGeometry(0.5, 8, 6), '#c9d8f4', { em: [-0.725, BANCO.y + 0.06, -0.78], gira: [0.2, 0.4, 0.5], estica: [0.09, 0.15, 0.17] }));
  const manta = pijama ? '#a878b4' : '#6f93cf'; p.push(caixa(0.2, 0.012, 0.44, manta, { em: [-0.235, BANCO.y + 0.008, -0.865] }), caixa(0.2, 0.17, 0.01, manta, { em: [-0.235, BANCO.y - 0.075, -0.638] }), ...[-0.045, -0.115].map((d) => caixa(0.2, 0.012, 0.012, ROXO, { em: [-0.235, BANCO.y + d, -0.636] })));
  for (const [py, px, w] of [[1.44, 0.535, 0.5], [1.19, 0.6, 0.38], ...(terceira ? [[0.95, 0.68, 0.26]] : [])]) { p.push(caixa(w, 0.017, 0.15, CLARO, { em: [px, py, -1], fio: true })); for (const s of [-1, 1]) p.push(caixa(0.012, 0.055, 0.1, NAVAL, { em: [px + s * (w / 2 - 0.05), py - 0.034, -1.03] })); }
  for (let i = 0; i < 6; i += 1) { const c = 0.018 + 0.04 * sorte(i + 30); p.push(peca(new ConeGeometry(0.0055, c, 5), '#a9dcff', { tipo: 'gelo', em: [0.4 + i * 0.055, 1.432 - c / 2, -0.93], gira: [PI, 0, 0] })); }
  const [lx, ly, lz] = LANTERNA; p.push(caixa(0.0035, 0.4, 0.0035, CLARO, { em: [lx, ly + 0.28, lz] }), peca(new OctahedronGeometry(0.03), fora ? '#41586c' : '#ffe2b0', { tipo: 'luz', em: [lx, ly, lz], estica: [1, 1.5, 1] }));
  for (let i = 0; i < 4; i += 1) { const g = i * PI / 2 + PI / 4; p.push(caixa(0.004, 0.13, 0.004, '#c99a55', { tipo: 'ouro', em: [lx + 0.04 * cos(g), ly, lz + 0.04 * sin(g)] })); } for (const [s, r] of [[1, 0.05], [-1, 0.044]]) p.push(peca(new CylinderGeometry(s > 0 ? 0.012 : r, s > 0 ? r : 0.03, 0.02, 4), '#c99a55', { tipo: 'ouro', em: [lx, ly + s * 0.072, lz] }));
  const varal = (i) => [-0.78 + 0.125 * i, 1.675 - 0.1 * sin(i / 12 * PI) - 0.03 * abs(sin(i / 4 * PI)), -0.93];
  if (festa) for (let i = 0; i < 13; i += 1) { const em = varal(i), [x2, y2] = varal(i + 1), dx = x2 - em[0], dy = y2 - em[1]; if (i < 12) p.push(caixa(Math.hypot(dx, dy), 0.003, 0.003, CLARO, { em: [em[0] + dx / 2, em[1] + dy / 2 + 0.018, -0.93], gira: [0, 0, Math.atan2(dy, dx)] })); p.push(peca(new OctahedronGeometry(0.0145), ['#ffd38a', '#ff9ac2', '#8defff', '#c3b0ff'][i % 4], { tipo: 'luz', em, estica: [1, 1.4, 1] })); }
  // Ela saiu: a plaquinha que fica pendurada no lugar dela.
  if (fora) p.push(caixa(0.62, 0.092, 0.016, '#215a80', { em: [0, 1.4, -0.92], fio: true }), ...[-1, 1].map((s) => caixa(0.0035, 0.36, 0.0035, CLARO, { em: [s * 0.2, 1.63, -0.92] })), ...[-1, 1].map((s) => peca(new OctahedronGeometry(0.011), '#ffd38a', { tipo: 'ouro', em: [s * 0.2, 1.433, -0.908] })));
  return p;
}
/** As coisas dela enchem o que ainda está vago: sem lembrança nenhuma, a prateleira não parece abandonada. */
const DELA = [
  ['meio', 2, () => [0, 1, 2, 3, 4].map((i) => peca(new ConeGeometry(0.011 + 0.004 * sorte(i), 0.05 + 0.05 * sorte(i + 3), 5), i % 2 ? '#c9c2ff' : '#9fe0ff', { tipo: 'gelo', em: [(i - 2) * 0.014, 0.026 + 0.02 * sorte(i + 3), 0.012 * (i % 2)], gira: [0, i, (2 - i) * 0.22] }))],
  ['cima', 0, () => [caixa(0.075, 0.017, 0.056, '#4b57b8', { em: [0, 0.0085, 0], gira: [0, 0.2, 0] }), caixa(0.066, 0.015, 0.052, '#2f86ae', { em: [0, 0.0245, 0], gira: [0, -0.1, 0] }), peca(new CylinderGeometry(0.02, 0.016, 0.034, 9), '#e6eefc', { em: [0, 0.049, 0] })]],
  ['meio', 0, () => [peca(new CylinderGeometry(0.017, 0.02, 0.05, 8), '#e9e2f4', { em: [0, 0.025, 0] }), peca(new OctahedronGeometry(0.008), '#ffdf9e', { tipo: 'luz', em: [0, 0.064, 0], estica: [0.8, 1.7, 0.8] }), peca(new CylinderGeometry(0.03, 0.026, 0.007, 8), '#c99a55', { tipo: 'ouro', em: [0, 0.0035, 0] })]],
  ['cima', 3, () => [peca(new SphereGeometry(0.03, 9, 7), '#bfe4ff', { tipo: 'gelo', em: [0, 0.046, 0] }), peca(new CylinderGeometry(0.022, 0.03, 0.018, 8), '#5d53b4', { em: [0, 0.009, 0] })]],
];

/** Dá um lugar a cada lembrança: o que ela já pôs não muda quando chega outra. */
function arrumar(itens) {
  const livres = Object.fromEntries(Object.entries(LUGARES).map(([n, l]) => [n, l.map((_, i) => i)])), quantos = {};
  const postos = itens.filter(({ kind }) => LEMBRANCAS[kind]).sort((a, b) => a.at - b.at).slice(-CABEM).map((item) => {
    const onde = [...PREFERE[item.kind], ...GERAL].find((n) => livres[n].length); if (!onde) return undefined;
    const [x, y, z, giro] = LUGARES[onde][livres[onde].shift()], n = quantos[item.kind] ?? 0; quantos[item.kind] = n + 1; return { ...item, onde, em: [x, y, z], giro, n };
  }).filter(Boolean);
  return { postos, dela: DELA.filter(([onde, i]) => livres[onde].includes(i)).map(([onde, i, fazer]) => ({ em: LUGARES[onde][i], fazer })), terceira: livres.baixo.length < 2 };
}
const TAMANHO = 1.12;
const pecasDe = ({ kind, n, at, onde, em, giro }) => levar(LEMBRANCAS[kind](n, idade(at), onde === 'fio'), { em, gira: [0, giro, 0], tamanho: TAMANHO });

const MATERIAIS = {
  fosco: () => new MeshStandardMaterial({ vertexColors: true, roughness: 0.82, side: DoubleSide }), gelo: () => new MeshStandardMaterial({ vertexColors: true, roughness: 0.22, emissive: '#1b5f92', emissiveIntensity: 0.55 }),
  ouro: () => new MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.35, emissive: '#5c3208', emissiveIntensity: 0.4 }), luz: () => new MeshBasicMaterial({ vertexColors: true, side: DoubleSide }),
};
/** Junta as peças num punhado de malhas, uma por material. */
export function juntar(pecas, sombra = false) {
  const grupo = new Group();
  for (const [tipo, criar] of Object.entries(MATERIAIS)) { const deles = pecas.filter((p) => p.tipo === tipo); if (deles.length) grupo.add(Object.assign(new Mesh(mergeGeometries(deles.map((p) => p.geo)), criar()), { castShadow: sombra && tipo !== 'luz', receiveShadow: sombra })); }
  const fios = pecas.filter((p) => p.fio); if (fios.length) grupo.add(new LineSegments(mergeGeometries(fios.map((p) => new EdgesGeometry(p.geo, 30))), new LineBasicMaterial({ color: '#8fe2ff', transparent: true, opacity: 0.3 })));
  return grupo;
}
export const desfazer = (grupo) => grupo.traverse((o) => { o.geometry?.dispose(); o.material?.map?.dispose(); o.material?.dispose(); });

/** O que se mexe na janela: aurora e neve, numa chapa do feitio do vidro, desenhada junto com ela. */
const VIDRO = { vertexShader: 'varying vec2 p; void main() { p = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: `
varying vec2 p; uniform float t, aurora, neve;
float s(vec2 v) { return fract(sin(dot(v, vec2(127.1, 311.7))) * 43758.5453); }
void main() {
  if (abs(p.x) < .0075 || abs(p.y - ${JANELA.trave}) < .0075) discard;
  vec3 luz = vec3(0.);
  if (aurora > 0.) for (int k = 0; k < 2; k++) { float f = float(k), x = p.x * 7. + f * 2.4, base = .5 + .07 * f + .05 * sin(x + t * .13) + .025 * sin(x * 2.7 - t * .21 + f), h = (p.y - base) / (.17 + .05 * sin(x * 1.3 + t * .1)); if (h > 0. && h < 1.) luz += mix(vec3(.18, .95, .66), vec3(.42, .38, 1.), h) * smoothstep(0., .1, h) * pow(1. - h, 1.5) * (.55 + .45 * sin(x * 5. + t * .5 + 2. * sin(x * 2. - t * .3))) * .5 * aurora; }
  if (neve > 0.) for (int k = 0; k < 3; k++) { float f = float(k), e = 9. + 5. * f; vec2 q = p * e + vec2(.35 * sin(t * .4 + f + p.y * 3.), t * (.75 - .12 * f)), c = floor(q); float r = s(c + f * 17.); if (r > .45) { vec2 d = fract(q) - .5 - .3 * (vec2(s(c + 3.1), s(c + 7.7)) - .5); luz += vec3(.86, .94, 1.) * smoothstep(.13, .03, length(d)) * (.75 - .18 * f) * neve; } }
  gl_FragColor = vec4(luz, max(luz.r, max(luz.g, luz.b)));
}` };

/** A borda some na própria foto: máscara no estilo da página faria o navegador compor o quarto de novo a cada quadro dela. */
function esfumar(g, l, a) {
  g.globalCompositeOperation = 'destination-in';
  for (const [x, y, cortes] of [[0, a, [0.09, 0.2, 0.58, 0.82]], [l, 0, [0, 0.09, 0.91, 1]]]) { const d = g.createLinearGradient(0, 0, x, y); cortes.forEach((c, i) => d.addColorStop(c, i % 3 ? '#000' : '#0000')); g.fillStyle = d; g.fillRect(0, 0, l, a); }
  g.globalCompositeOperation = 'source-over';
}

/**
 * O quarto dela atrás do reator: um canto de gelo com a hora de verdade na janela e as lembranças na prateleira.
 * As peças são de verdade, mas o desenho é uma foto: `pintor` a tira quando algo muda (a hora, uma lembrança, o humor), e parada ela não custa nada.
 * Só a aurora e a neve se mexem, em `cena`, junto com o corpo. `enquadre()` devolve a câmera de casa: `{ y, z, campo, dy }`;
 * `antes(f)` roda `f` logo antes do próximo desenho do corpo, que usa a mesma tela, e devolve o que ela devolver.
 */
export function criarQuarto({ palco, tela, pintor, cena, enquadre, antes, calmo }) {
  const foto = document.createElement('canvas'), rascunho = document.createElement('canvas'), nome = document.createElement('p'), placa = palco.querySelector('.rika-fora'), camera = new PerspectiveCamera(22, 1, 0.1, 20), ponto = new Vector3();
  Object.assign(foto, { className: 'quarto', role: 'img' }); Object.assign(foto.style, { zIndex: -1, pointerEvents: 'none', opacity: 0, transition: 'opacity .9s', translate: '-50% 0' }); nome.className = 'rika-lembranca';
  Object.assign(nome.style, { position: 'absolute', zIndex: 4, margin: 0, padding: '5px 10px', width: 'max-content', maxWidth: '230px', borderRadius: '4px', background: '#0a2030', boxShadow: '0 0 0 1px #2c86b8, 0 0 22px rgb(47 143 196 / .35)', color: '#e2f3fa', font: '500 14px/1.35 Texto, sans-serif', pointerEvents: 'none', display: 'none' });
  palco.prepend(foto); palco.append(nome);
  const vidro = new Mesh(new ShapeGeometry(forma(contorno(JANELA))), new ShaderMaterial({ ...VIDRO, uniforms: { t: { value: 0 }, aurora: { value: 0 }, neve: { value: 0 } }, transparent: true, depthWrite: false, blending: AdditiveBlending, premultipliedAlpha: true })); vidro.frustumCulled = false; vidro.visible = false; vidro.renderOrder = -5; cena.add(vidro);
  /** O que está na frente do vidro tapa a neve e a aurora: só profundidade, sem cor. */
  const tapa = new Mesh(undefined, new MeshBasicMaterial({ colorWrite: false, side: DoubleSide })); tapa.renderOrder = -6; tapa.frustumCulled = false; tapa.visible = false; cena.add(tapa);
  function tapar() { const deles = arranjo.postos.filter(({ id, onde }) => (onde === 'fio' || onde === 'peitoril') && !escondidas.has(id)).flatMap(pecasDe); tapa.geometry?.dispose(); tapa.geometry = deles.length ? mergeGeometries(deles.map((p) => p.geo)) : undefined; }
  const escondidas = new Set(); let itens = [], humor = 'calma', roupa = 'padrao', fora = false, arranjo = arrumar([]), ar, some, marca = '', apontada, pedido = 0;
  const cabe = () => palco.clientWidth >= 150, agora = () => { const d = new Date(); return d.getHours() + d.getMinutes() / 60; }, nevando = () => roupa === 'inverno' || neva();

  function montar() {
    const hora = agora(), [, , , , , luz, claro] = ceuDe(hora), festa = roupa === 'festa', [tom, forca] = festa ? ['#ffab8a', 1.2] : TINGE[humor] ?? TINGE.calma, lampada = fora ? 0 : forca * (roupa === 'pijama' ? 0.7 : 1), lugar = new Scene(), { dy } = enquadre();
    const pecas = moveis({ festa, pijama: roupa === 'pijama', fora, terceira: arranjo.terceira });
    for (const { em, fazer } of arranjo.dela) pecas.push(...levar(fazer(), { em, gira: [0, em[3], 0], tamanho: TAMANHO }));
    for (const item of arranjo.postos) if (!escondidas.has(item.id)) { pecas.push(...pecasDe(item)); if (item.onde === 'fio') pecas.push(caixa(0.0022, 1.735 - item.em[1], 0.0022, '#9fd2ee', { em: [item.em[0], (item.em[1] + 1.735) / 2, item.em[2]] })); }
    const grupo = juntar(pecas, true), ceu = new Mesh(new ShapeGeometry(forma(contorno(JANELA))), new MeshBasicMaterial({ map: vista(hora, nevando()), color: '#d2dbe2', toneMapped: false })), p = ceu.geometry.attributes.position;
    ceu.geometry.setAttribute('uv', new Float32BufferAttribute(Array.from({ length: p.count }, (_, i) => [p.getX(i) / JANELA.l + 0.5, p.getY(i) / JANELA.a]).flat(), 2)); ceu.position.set(JANELA.x, JANELA.y, JANELA.z - 0.095);
    // O clarão em volta da lanterna e a luz fria que escorre da janela para o assento.
    const halo = (cor, f, l, a, em) => { const c = Object.assign(document.createElement('canvas'), { width: 128, height: 128 }), g = c.getContext('2d'), d = g.createRadialGradient(64, 64, 0, 64, 64, 64); d.addColorStop(0, '#fff'); d.addColorStop(0.18, 'rgb(255 255 255 / .42)'); d.addColorStop(0.5, 'rgb(255 255 255 / .1)'); d.addColorStop(1, 'rgb(255 255 255 / 0)'); g.fillStyle = d; g.fillRect(0, 0, 128, 128); const o = new Mesh(new PlaneGeometry(l, a), new MeshBasicMaterial({ map: new CanvasTexture(c), color: tinta.set(cor).clone(), transparent: true, opacity: f, depthWrite: false, blending: AdditiveBlending, toneMapped: false })); o.position.set(...em); return o; };
    grupo.add(ceu, halo(tom, 0.42 * lampada, 0.62, 0.62, [LANTERNA[0], LANTERNA[1], -0.86]), halo(luz, 0.1 + 0.16 * claro, 1.1, 1.35, [JANELA.x, 1.3, -0.84])); grupo.position.y = dy; lugar.add(grupo);
    const [janela, lamparina, canto] = [new PointLight(luz, 0.24 + 0.95 * claro, 0, 1.5), new PointLight(tom, 0.95 * lampada * (1.25 - 0.45 * claro), 0, 1.5), new PointLight('#5fb4ff', 0.5 + 0.2 * claro, 0, 1.5)]; for (const l of [janela, lamparina]) { l.castShadow = true; l.shadow.mapSize.set(512, 512); l.shadow.camera.near = 0.03; l.shadow.camera.far = 3; l.shadow.bias = -0.003; l.shadow.radius = 2; } canto.position.set(0.55, 1.35 + dy, 0.3);
    lugar.add(janela, lamparina, canto, new HemisphereLight('#79bdf0', '#0a1c30', 0.34 + 0.4 * claro));
    // Cada passada põe as luzes num ponto vizinho: a soma dá sombra macia e borda lisa.
    const acertar = (i) => { const a = i * 2.4, r = Math.sqrt((i + 0.5) / PASSADAS); janela.position.set(JANELA.x + 0.16 * r * cos(a), 1.36 + dy + 0.26 * r * sin(a), -0.7 + 0.05 * sorte(i)); lamparina.position.set(LANTERNA[0] + 0.05 * r * sin(a), LANTERNA[1] + dy + 0.05 * r * cos(a), -0.76 + 0.06 * sorte(i + 9)); };
    return { lugar, acertar, fim: () => { desfazer(grupo); janela.dispose(); lamparina.dispose(); } };
  }
  const mirar = () => { const { y, z, campo } = enquadre(); camera.fov = campo; camera.aspect = tela.clientWidth / tela.clientHeight; camera.position.set(0, y, z); camera.updateProjectionMatrix(); camera.updateMatrixWorld(); };
  /** Tira a foto aos poucos, uma passada por quadro do corpo, e só então a mostra. */
  async function fotografar() {
    const vez = pedido += 1; if (!cabe()) { foto.style.display = 'none'; return; }
    foto.style.display = ''; const cs = getComputedStyle(tela); for (const c of ['position', 'left']) foto.style[c] = cs[c]; Object.assign(foto.style, { top: `${tela.offsetTop}px`, width: `${tela.clientWidth}px`, height: `${tela.clientHeight}px` });
    await 0; if (vez !== pedido) return; const feita = montar(); mirar(); await pintor.compileAsync(feita.lugar, camera).catch(() => {});
    const g = rascunho.getContext('2d'); let l, a;
    for (let i = 0; i < PASSADAS; i += 1) {
      const seguiu = await antes(() => {
        const { domElement: d, shadowMap: s } = pintor; if (vez !== pedido || (i && (d.width !== l || d.height !== a))) return false;
        if (!i) { l = rascunho.width = d.width; a = rascunho.height = d.height; }
        feita.acertar(i); camera.setViewOffset(l, a, sorte(i + 1) - 0.5, sorte(i + 2) - 0.5, l, a);
        s.enabled = true; s.type = PCFShadowMap; pintor.toneMapping = ACESFilmicToneMapping; pintor.toneMappingExposure = 0.92; pintor.render(feita.lugar, camera); s.enabled = false; pintor.toneMapping = NoToneMapping;
        g.globalAlpha = 1 / (i + 1); g.globalCompositeOperation = i ? 'source-over' : 'copy'; g.drawImage(d, 0, 0); return true;
      });
      if (!seguiu) { feita.fim(); if (vez === pedido) fotografar(); return; }
    }
    camera.clearViewOffset(); feita.fim(); foto.width = l; foto.height = a; const f = foto.getContext('2d'); f.drawImage(rascunho, 0, 0); esfumar(f, l, a); rascunho.width = 0; foto.style.opacity = fora ? 0.58 : 1; tapar(); dispor();
  }
  /** Onde fica cada lembrança na tela, em pixels do palco. */
  const naTela = ([x, y, z]) => { ponto.set(x, y + enquadre().dy, z).project(camera); return [foto.offsetLeft - tela.clientWidth / 2 + (ponto.x + 1) / 2 * tela.clientWidth, foto.offsetTop + (1 - ponto.y) / 2 * tela.clientHeight]; };
  function dispor() {
    mirar(); foto.ariaLabel = arranjo.postos.length ? `O quarto da Rika, com ${arranjo.postos.map((i) => i.label).join('; ')}` : 'O quarto da Rika';
    if (placa) { const [, y] = naTela([0, 1.4, -0.912]); Object.assign(placa.style, cabe() ? { top: `${y}px`, bottom: 'auto', translate: '0 -50%', fontSize: `${max(9, min(16, tela.clientWidth / 45))}px`, color: '#e2f3fa' } : { top: '', bottom: '', translate: '', fontSize: '', color: '' }); }
  }
  /** Só refaz a foto quando algo que ela mostra mudou; a luz, a cada dez minutos. */
  function conferir() {
    const nova = JSON.stringify([floor(agora() * 6), nevando(), humor, roupa, fora, [...escondidas], arranjo.postos.map(({ id, at }) => [id, floor(idade(at))])]); if (nova === marca) return;
    marca = nova; fotografar();
  }
  /** O que muda devagar, lido uma vez por segundo: se há aurora ou neve e que luz entra. */
  const lerAr = (t) => { if (ar && abs(t - ar.t) < 1) return ar; const [, , , , , cor, claro] = ceuDe(agora()), noite = ehNoite(agora()), cai = nevando(); return ar = { t, cor, claro, aurora: noite ? 1 : 0, neve: cai ? 1 : 0, vivo: cabe() && foto.style.opacity !== '0' && (noite || cai) }; };
  let largura = 0; new ResizeObserver(() => { const l = tela.clientWidth; if (!l || l === largura) return; const primeira = !largura; largura = l; if (!primeira) { marca = ''; conferir(); } }).observe(tela);
  setInterval(() => { if (!document.hidden) conferir(); }, 60_000); document.addEventListener('visibilitychange', () => { if (!document.hidden) conferir(); });

  return {
    conferir,
    get postos() { return arranjo.postos; },
    itens(lista) { itens = lista.filter((i) => i && typeof i.id === 'string' && LEMBRANCAS[i.kind] && Number.isFinite(i.at)); arranjo = arrumar(itens); if (itens.some((i) => i.id === apontada?.id) === false) this.apontar(); },
    tingir(m) { humor = m.humor ?? humor; roupa = m.roupa ?? roupa; conferir(); },
    ausente(sim) { fora = sim; if (sim) { this.apontar(); foto.style.opacity = 0.58; } conferir(); },
    /** Uma lembrança que ainda está nas mãos dela não aparece na prateleira. */
    esconder(id) { if (escondidas.has(id)) return false; escondidas.add(id); return true; },
    mostrar(id) { escondidas.delete(id); conferir(); },
    /** A lembrança solta, para ela segurar: apoiada em y = 0, no tamanho em que fica na prateleira. */
    solta: (item) => juntar(levar(LEMBRANCAS[item.kind](item.n, idade(item.at), item.onde === 'fio'), { tamanho: TAMANHO })),
    /** Um brilho curto em cima de um lugar do quarto. */
    brilhar(em) {
      if (calmo() || !cabe()) return; const [x, y] = naTela([em[0], em[1] + 0.045, em[2]]), e = palco.appendChild(document.createElement('i'));
      Object.assign(e.style, { position: 'absolute', zIndex: 3, left: `${x}px`, top: `${y}px`, width: '74px', height: '74px', margin: '-37px', pointerEvents: 'none', background: 'radial-gradient(circle, #f4fdff 0 3%, #8fe2ff88 12%, #8fe2ff22 38%, #0000 66%), conic-gradient(#0000 0 4%, #dff6ffaa 6% 7%, #0000 9% 29%, #dff6ffaa 31% 32%, #0000 34% 54%, #dff6ffaa 56% 57%, #0000 59% 79%, #dff6ffaa 81% 82%, #0000 84%)', maskImage: 'radial-gradient(circle, #000 20%, #0000 68%)', mixBlendMode: 'screen' });
      e.animate([{ opacity: 0, scale: 0.2 }, { opacity: 1, scale: 1, offset: 0.3 }, { opacity: 0, scale: 1.25, rotate: '35deg' }], { duration: 900, easing: 'ease-out' }).finished.finally(() => e.remove());
    },
    /** O dedo ou o cursor em `x`, `y` da janela do navegador: mostra o nome da lembrança que está ali e a devolve. */
    apontar(x, y) {
      const r = palco.getBoundingClientRect(), perto = x === undefined || !cabe() || foto.style.opacity === '0' ? undefined : arranjo.postos.filter((i) => !escondidas.has(i.id)).map((i) => { const [a, b] = naTela([i.em[0], i.em[1] + (i.onde === 'fio' ? -0.06 : 0.055), i.em[2]]); return [Math.hypot((x - r.left - a) / 0.9, y - r.top - b), i]; }).filter(([d]) => d < tela.clientHeight * 0.042 + 4).sort((a, b) => a[0] - b[0])[0]?.[1];
      clearTimeout(some); if (perto) some = setTimeout(() => this.apontar(), 5000);
      if (perto?.id === apontada?.id) return perto;
      apontada = perto; nome.style.display = perto ? '' : 'none'; if (!perto) return undefined;
      nome.textContent = perto.label; const [a, b] = naTela([perto.em[0], perto.em[1] + (perto.onde === 'fio' ? -0.13 : 0), perto.em[2]]), l = nome.offsetWidth, meio = min(innerWidth - r.left - l / 2 - 8, max(l / 2 + 8 - r.left, a)); Object.assign(nome.style, { left: `${meio}px`, top: `${b + 9}px`, translate: '-50% 0' });
      return perto;
    },
    /** O que se mexe na janela, no relógio do corpo, em segundos; `parado`, congela. */
    mover(t, parado) { const { aurora, neve, vivo } = lerAr(t), u = vidro.material.uniforms; if (!parado) u.t.value = t % 5000; u.aurora.value = aurora; u.neve.value = neve; vidro.visible = vivo; tapa.visible = vidro.visible && Boolean(tapa.geometry); if (vidro.visible) { const { dy } = enquadre(); vidro.position.set(JANELA.x, JANELA.y + dy, JANELA.z - 0.09); tapa.position.y = dy; } },
    /** A cor e a força da luz da janela agora, para banhar o corpo dela. */
    luz: () => [ar.cor, ar.claro],
  };
}
