import { CanvasTexture, ConeGeometry, CylinderGeometry, ExtrudeGeometry, LatheGeometry, OctahedronGeometry, PlaneGeometry, SphereGeometry, SRGBColorSpace, TorusGeometry, Vector2 } from 'three';
import { caixa, peca } from './lembrancas.js';
import { AMBAR, BANCO, ceuDe, ehNoite, forma, JANELA, LANTERNA, misto, solDe, sorte } from './planta.js';

const { sin, cos, abs, hypot, atan2, PI } = Math, OURO = { tipo: 'ouro' }, RUBI = { tipo: 'gelo' }, LUZ = { tipo: 'luz' };
/** The sky by hour: high, middle, horizon, castle, ground, the color of the light that comes in and how much. Never a blue day: here the sun itself is veiled. */
const CEUS = [
  [0, '#12030e', '#3a0a1e', '#7a1a30', '#16050f', '#2a0c1a', '#ff7a8c', 0.2], [4.8, '#1c0818', '#4a1430', '#96384a', '#210a18', '#3a1424', '#ff8f98', 0.28], [6.4, '#3c1a38', '#94405a', '#f09a78', '#3c1a2c', '#6a3444', '#ffb098', 0.5],
  [8, '#6a4058', '#b87880', '#f2c4a4', '#5a3444', '#8c5a5e', '#ffd0b8', 0.66], [10.5, '#7c5468', '#c69094', '#f0d0bc', '#684250', '#9c6c6e', '#ffdccc', 0.76], [13, '#805a6c', '#cc9a9c', '#f2d8c6', '#6c4654', '#a27474', '#ffe0d2', 0.82], [16, '#74465c', '#c4807c', '#f6c090', '#5c3444', '#92585a', '#ffcfa6', 0.7],
  [18, '#4c1a3a', '#a83a48', '#ff8a50', '#32101f', '#5e2430', '#ff9470', 0.5], [19.2, '#2a0a24', '#761c38', '#d44a48', '#1e0814', '#401422', '#ff7c78', 0.34], [20.8, '#17040f', '#480d22', '#8e2034', '#18060f', '#2e0e1a', '#ff7884', 0.24], [24, '#12030e', '#3a0a1e', '#7a1a30', '#16050f', '#2a0c1a', '#ff7a8c', 0.2],
];
const TINGE = { calma: [AMBAR, 1], alegre: ['#ffc070', 1.15], empolgada: ['#ffb060', 1.3], carinhosa: ['#ff8f90', 1.1], manhosa: ['#ff9f98', 0.9], chateada: ['#c48fc0', 0.7], brava: ['#ff5a40', 1], sonolenta: ['#ff9648', 0.5] };
const MADEIRA = '#54202c', ESCURA = '#33131d', VELUDO = '#a01c38', FUNDA = '#6e1228', LATAO = '#c98f4c', PRETO = '#1d1118', OSSO = '#f0e2d2';

/** A pointed arch, from the left foot around to the right one. */
function contorno(folga) {
  const { l, a } = JANELA, m = l / 2 + folga, pe = a * 0.56, alto = a + 0.035 + folga * 1.3, r = (m * m + (alto - pe) ** 2) / (2 * m), abre = atan2(alto - pe, r - m), lado = Array.from({ length: 10 }, (_, i) => { const g = abre * i / 9; return [m - r + r * cos(g), pe + r * sin(g)]; });
  return [[-m, -folga], [m, -folga], ...lado, ...lado.slice(0, -1).reverse().map(([x, y]) => [-x, y])];
}

/** The view: a great moon over a castle with lit windows, bare trees, bats and mist. */
function vista(hora, cai) {
  const l = 384, a = 640, tela = Object.assign(document.createElement('canvas'), { width: l, height: a }), g = tela.getContext('2d'), [alto, meio, baixo, longe, chao] = ceuDe(CEUS, hora), noite = ehNoite(hora), sol = solDe(hora), d = g.createLinearGradient(0, 0, 0, a * 0.76);
  d.addColorStop(0, alto); d.addColorStop(0.5, meio); d.addColorStop(1, baixo); g.fillStyle = d; g.fillRect(0, 0, l, a);
  if (noite) for (let i = 0; i < 60; i += 1) { g.fillStyle = `rgb(255 214 206 / ${0.2 + 0.5 * sorte(i)})`; g.beginPath(); g.arc(sorte(i + 100) * l, sorte(i + 200) * a * 0.5, 0.6 + 1.1 * sorte(i + 300) ** 3, 0, 7); g.fill(); }
  // By day the disc is a pale sun behind the veil; from dusk on, the red moon.
  const lua = sol === undefined || sol > 0.93, x = lua ? l * 0.64 : l * (0.14 + 0.72 * sol), y = lua ? a * 0.25 : a * (0.6 - 0.42 * sin(sol * PI)), raio = lua ? 62 : 24, halo = g.createRadialGradient(x, y, raio * 0.6, x, y, raio * 3.4);
  halo.addColorStop(0, lua ? 'rgb(255 96 88 / .55)' : 'rgb(255 238 214 / .7)'); halo.addColorStop(0.35, lua ? 'rgb(226 40 62 / .2)' : 'rgb(255 214 186 / .24)'); halo.addColorStop(1, 'rgb(200 30 60 / 0)'); g.fillStyle = halo; g.fillRect(0, 0, l, a);
  const disco = g.createRadialGradient(x - raio * 0.3, y - raio * 0.3, 0, x, y, raio); disco.addColorStop(0, lua ? '#ffd9c0' : '#fff6e6'); disco.addColorStop(0.6, lua ? '#ff8a74' : '#ffeed4'); disco.addColorStop(1, lua ? '#d63a4a' : '#ffdcb8'); g.fillStyle = disco; g.beginPath(); g.arc(x, y, raio, 0, 7); g.fill();
  if (lua) for (const [dx, dy, r] of [[-0.3, 0.1, 0.2], [0.2, -0.35, 0.14], [0.32, 0.28, 0.17], [-0.05, 0.52, 0.11], [-0.45, -0.3, 0.09]]) { g.fillStyle = 'rgb(170 30 56 / .26)'; g.beginPath(); g.arc(x + dx * raio, y + dy * raio, r * raio, 0, 7); g.fill(); }
  for (let i = 0; i < 5; i += 1) { const cx = l * sorte(i + 61), cy = a * (0.12 + 0.44 * sorte(i + 71)), w = 90 + 120 * sorte(i + 81), n = g.createRadialGradient(0, 0, 0, 0, 0, 1); n.addColorStop(0, `${misto(alto, meio, 0.4)}cc`); n.addColorStop(1, `${meio}00`); g.save(); g.translate(cx, cy); g.scale(w, 11 + 9 * sorte(i + 91)); g.fillStyle = n; g.fillRect(-1, -1, 2, 2); g.restore(); }
  const morro = (base, altura, tom, semente) => { g.fillStyle = tom; g.beginPath(); g.moveTo(0, a); for (let i = 0; i <= 24; i += 1) { const px = l * i / 24; g.lineTo(px, base - altura * (0.5 + 0.5 * sin(px / 57 + semente) + 0.18 * sin(px / 21 + semente * 3))); } g.lineTo(l, a); g.fill(); };
  morro(a * 0.72, 54, misto(longe, baixo, 0.5), 1.2); morro(a * 0.765, 44, misto(longe, baixo, 0.25), 3.9);
  // The castle on its rock: each tower has a lit side and a pointed roof.
  const pedra = misto(longe, baixo, 0.08), clara = misto(longe, baixo, 0.34), acesa = noite || hora > 17.4 || hora < 6.6, cx = l * 0.34, pe = a * 0.735;
  g.fillStyle = pedra; g.beginPath(); g.moveTo(cx - 128, a * 0.83); g.lineTo(cx - 84, pe - 8); g.lineTo(cx + 92, pe - 12); g.lineTo(cx + 150, a * 0.83); g.fill();
  const torre = (dx, w, h, ponta) => { const e = cx + dx, t = pe - h; g.fillStyle = pedra; g.fillRect(e, t, w, h + 6); g.fillStyle = clara; g.fillRect(e + w * 0.74, t, w * 0.26, h + 4); g.fillStyle = pedra; g.fillRect(e - 3, t - 4, w + 6, 7); g.beginPath(); g.moveTo(e - 5, t - 3); g.lineTo(e + w / 2, t - ponta); g.lineTo(e + w + 5, t - 3); g.fill(); g.fillStyle = clara; g.beginPath(); g.moveTo(e + w / 2, t - ponta); g.lineTo(e + w + 5, t - 3); g.lineTo(e + w * 0.68, t - 3); g.fill();
    for (let k = 0; k < Math.floor(h / 34); k += 1) { const jy = t + 16 + k * 30, jx = e + w * 0.38; if (acesa && sorte(dx + k * 7) > 0.28) { g.fillStyle = 'rgb(255 150 70 / .22)'; g.beginPath(); g.arc(jx + 2.5, jy + 4, 9, 0, 7); g.fill(); g.fillStyle = '#ffce86'; } else g.fillStyle = misto(longe, '#000000', 0.3); g.beginPath(); g.moveTo(jx, jy + 10); g.lineTo(jx, jy + 2); g.lineTo(jx + 2.5, jy - 3); g.lineTo(jx + 5, jy + 2); g.lineTo(jx + 5, jy + 10); g.fill(); } };
  torre(-78, 24, 62, 44); torre(-46, 34, 104, 62); torre(58, 24, 78, 50); torre(-12, 74, 48, 20); torre(10, 28, 138, 78); torre(40, 16, 96, 40);
  // Mist, and the garden in front of it.
  for (const [cy, h, f] of [[0.77, 34, 0.5], [0.83, 40, 0.42]]) { const n = g.createLinearGradient(0, a * cy - h, 0, a * cy + h); n.addColorStop(0, `${baixo}00`); n.addColorStop(0.5, `${baixo}${Math.round(f * 255).toString(16)}`); n.addColorStop(1, `${baixo}00`); g.fillStyle = n; g.fillRect(0, a * cy - h, l, 2 * h); }
  g.fillStyle = chao; g.beginPath(); g.moveTo(0, a * 0.86); g.quadraticCurveTo(l * 0.55, a * 0.81, l, a * 0.875); g.lineTo(l, a); g.lineTo(0, a); g.fill();
  const galho = (px, py, rumo, c, grosso) => { if (grosso < 0.7) return; const fx = px + sin(rumo) * c, fy = py - cos(rumo) * c; g.lineWidth = grosso; g.beginPath(); g.moveTo(px, py); g.quadraticCurveTo((px + fx) / 2 + 4 * sin(px), (py + fy) / 2, fx, fy); g.stroke(); const k = sorte(px + py); galho(fx, fy, rumo - 0.35 - 0.3 * k, c * 0.74, grosso * 0.62); galho(fx, fy, rumo + 0.3 + 0.3 * k, c * 0.7, grosso * 0.6); };
  g.strokeStyle = misto(longe, '#000000', 0.25); g.lineCap = 'round'; galho(26, a * 0.9, 0.12, 62, 9); galho(l - 18, a * 0.92, -0.16, 74, 10);
  for (let i = 0; i < 34; i += 1) { const rx = l * sorte(i + 400), ry = a * (0.875 + 0.1 * sorte(i + 430)); g.fillStyle = misto(chao, '#000000', 0.35); g.beginPath(); g.arc(rx, ry + 5, 8, 0, 7); g.fill(); g.fillStyle = i % 3 ? '#b81f3c' : '#e84860'; g.beginPath(); g.arc(rx, ry, 2.2 + 1.6 * sorte(i + 460), 0, 7); g.fill(); }
  if (acesa) for (const [bx, by, k] of [[0.5, 0.17, 13], [0.72, 0.36, 9], [0.36, 0.3, 8], [0.84, 0.13, 7], [0.2, 0.2, 6]]) { const px = l * bx, py = a * by; g.fillStyle = '#1a0410'; g.beginPath(); g.moveTo(px, py - k * 0.16); g.quadraticCurveTo(px + k * 0.7, py - k * 0.9, px + k * 1.7, py - k * 0.35); g.quadraticCurveTo(px + k * 1.25, py - k * 0.2, px + k * 1.05, py + k * 0.2); g.quadraticCurveTo(px + k * 0.6, py - k * 0.05, px, py + k * 0.5); g.quadraticCurveTo(px - k * 0.6, py - k * 0.05, px - k * 1.05, py + k * 0.2); g.quadraticCurveTo(px - k * 1.25, py - k * 0.2, px - k * 1.7, py - k * 0.35); g.quadraticCurveTo(px - k * 0.7, py - k * 0.9, px, py - k * 0.16); g.fill(); }
  if (cai) for (let i = 0; i < 40; i += 1) { g.fillStyle = `rgb(226 50 78 / ${0.3 + 0.5 * sorte(i + 500)})`; g.beginPath(); g.ellipse(sorte(i + 600) * l, sorte(i + 700) * a, 2 + 2 * sorte(i + 800), 1.4, 3 * sorte(i + 820), 0, 7); g.fill(); }
  return Object.assign(new CanvasTexture(tela), { colorSpace: SRGBColorSpace });
}

const cilindro = (r, a, lados, tom, mais) => peca(new CylinderGeometry(r, r, a, lados), tom, mais), bola = (r, tom, mais) => peca(new SphereGeometry(r, 9, 7), tom, mais), torno = (perfil, lados, tom, mais) => peca(new LatheGeometry(perfil.map(([r, y]) => new Vector2(r, y)), lados), tom, mais);
/** A lit candle standing on `em`. */
const vela = ([x, y, z], c, apagada, r = 0.0085) => [cilindro(r, c, 8, OSSO, { em: [x, y + c / 2, z] }), ...(apagada ? [] : [peca(new OctahedronGeometry(r * 0.85), '#ffe0a0', { ...LUZ, em: [x, y + c + r * 1.35, z], estica: [0.8, 1.9, 0.8] })])];
/** A rose from the front: petals around a bud. */
const rosa = ([x, y, z], r, tom = '#d0284a') => [...Array.from({ length: 7 }, (_, i) => { const g = i * 2.4, k = 0.35 + 0.65 * i / 6; return peca(new SphereGeometry(r * 0.62, 6, 5), i % 2 ? tom : misto(tom, '#5c0a1e', 0.35), { em: [x + sin(g) * r * 0.62 * k, y + cos(g) * r * 0.62 * k, z - r * 0.3 * k], estica: [1, 1, 0.55] }); }), bola(r * 0.42, misto(tom, '#ffffff', 0.12), { em: [x, y, z + r * 0.18] })];

/** The fixed pieces: a wall of dark brick, the arched window with velvet curtains, the divan, the shelves and the candle ring. */
function moveis({ festa, pijama, fora, terceira }) {
  const p = [], { x, y, z, l, a } = JANELA, J = (dx, dy, dz = 0) => [x + dx, y + dy, z + dz];
  p.push(peca(new PlaneGeometry(2.4, 1.9), '#1c0b13', { em: [0, 1.15, -1.125] }));
  for (let f = 0; f < 17; f += 1) for (let c = -7; c < 8; c += 1) { const n = f * 31 + c * 7; p.push(caixa(0.158, 0.1, 0.03 + 0.022 * sorte(n + 3), misto('#3a1522', '#5a2432', sorte(n)), { em: [c * 0.166 + (f % 2) * 0.083, 0.3 + f * 0.108, -1.118] })); }
  const moldura = (folga, tom, fundo, mais) => { const m = forma(contorno(folga)); m.holes.push(forma(contorno(0))); return peca(new ExtrudeGeometry(m, { depth: fundo, bevelEnabled: true, bevelSize: 0.005, bevelThickness: 0.005, bevelSegments: 1 }), tom, mais); };
  p.push(moldura(0.04, MADEIRA, 0.1, { em: J(0, 0, -0.1), fio: true }), moldura(0.012, LATAO, 0.108, { ...OURO, em: J(0, 0, -0.1) }));
  // The tracery: the mullion that splits in two at the top, the crossbar and a ring with a ruby in the middle.
  p.push(caixa(0.013, a * 0.68, 0.016, ESCURA, { em: J(0, a * 0.34, -0.06) }), caixa(l, 0.013, 0.016, ESCURA, { em: J(0, JANELA.trave, -0.06) }), ...[-1, 1].map((s) => peca(new TorusGeometry(l / 4 - 0.004, 0.0065, 5, 14, PI), ESCURA, { em: J(s * l / 4, JANELA.trave, -0.06) })), peca(new TorusGeometry(0.052, 0.0065, 5, 20), LATAO, { ...OURO, em: J(0, a * 0.79, -0.058) }), peca(new OctahedronGeometry(0.017), '#ff4a64', { ...RUBI, em: J(0, a * 0.79, -0.056), estica: [1, 1.3, 0.6] }));
  p.push(caixa(0.62, 0.026, 0.17, MADEIRA, { em: J(0, -0.007, 0.045), fio: true }), caixa(0.62, 0.006, 0.172, LATAO, { ...OURO, em: J(0, -0.024, 0.045) }));
  // Curtains: folds that gather at a tie and open below it, from a brass rod.
  p.push(cilindro(0.0085, 0.84, 8, LATAO, { ...OURO, em: J(0, a + 0.085, 0.05), gira: [0, 0, PI / 2] }), ...[-1, 1].map((s) => bola(0.018, LATAO, { ...OURO, em: J(s * 0.43, a + 0.085, 0.05) })));
  for (const s of [-1, 1]) {
    const no = 0.24, topo = a + 0.078, fora = s * 0.385;
    for (let i = 0; i < 6; i += 1) {
      const cimaX = s * (0.405 - i * 0.034), noX = fora + s * (0.022 - i * 0.0085), peX = fora + s * (0.034 - i * 0.017), tom = i % 2 ? VELUDO : FUNDA, z0 = 0.05 + (i % 2) * 0.01;
      const dobra = (x1, y1, x2, y2, r1, r2) => peca(new CylinderGeometry(r1, r2, hypot(x2 - x1, y2 - y1), 7), tom, { em: J((x1 + x2) / 2, (y1 + y2) / 2, z0), gira: [0, 0, atan2(x1 - x2, y2 - y1) + PI], estica: [1, 1, 0.8] });
      const meioX = cimaX * 0.45 + noX * 0.55 + s * 0.012; p.push(dobra(cimaX, topo, meioX, 0.46, 0.021, 0.018), dobra(meioX, 0.46, noX, no, 0.018, 0.01), dobra(noX, no, peX, -0.12, 0.01, 0.017));
    }
    p.push(peca(new TorusGeometry(0.03, 0.0065, 6, 14), LATAO, { ...OURO, em: J(fora, no, 0.056), gira: [PI / 2, 0, 0], estica: [1.15, 0.7, 1] }), bola(0.0095, LATAO, { ...OURO, em: J(fora - s * 0.012, no - 0.028, 0.085) }), peca(new ConeGeometry(0.011, 0.034, 7), LATAO, { ...OURO, em: J(fora - s * 0.012, no - 0.05, 0.085) }));
  }
  // The divan: carved wood, a tufted cushion, pillows and a black throw with a red hem.
  p.push(caixa(0.8, 0.5, 0.44, ESCURA, { em: [-0.52, BANCO.y - 0.31, -0.88], fio: true }), caixa(0.84, 0.022, 0.47, MADEIRA, { em: [-0.52, BANCO.y - 0.055, -0.87], fio: true }), caixa(0.845, 0.006, 0.474, LATAO, { ...OURO, em: [-0.52, BANCO.y - 0.068, -0.87] }), caixa(0.78, 0.046, 0.42, VELUDO, { em: [-0.52, BANCO.y - 0.022, -0.87] }));
  for (let i = 0; i < 7; i += 1) p.push(bola(0.0075, LATAO, { ...OURO, em: [-0.86 + i * 0.115, BANCO.y - 0.022, -0.658] }));
  for (let i = 0; i < 3; i += 1) p.push(caixa(0.17, 0.12, 0.012, MADEIRA, { em: [-0.79 + i * 0.27, BANCO.y - 0.17, -0.657], fio: true }), peca(new OctahedronGeometry(0.02), '#d8304c', { ...RUBI, em: [-0.79 + i * 0.27, BANCO.y - 0.17, -0.648], estica: [1, 1.5, 0.5] }));
  p.push(peca(new SphereGeometry(0.5, 8, 6), '#2a1620', { em: [-0.8, BANCO.y + 0.085, -0.86], gira: [0.1, 0.5, 0.25], estica: [0.12, 0.2, 0.24] }), peca(new SphereGeometry(0.5, 8, 6), '#e8b4b0', { em: [-0.725, BANCO.y + 0.06, -0.78], gira: [0.2, 0.4, 0.5], estica: [0.09, 0.15, 0.17] }));
  const manta = pijama ? '#8c4a68' : PRETO; p.push(caixa(0.2, 0.012, 0.44, manta, { em: [-0.235, BANCO.y + 0.008, -0.865] }), caixa(0.2, 0.17, 0.01, manta, { em: [-0.235, BANCO.y - 0.075, -0.638] }), ...[-0.045, -0.115].map((d) => caixa(0.2, 0.01, 0.012, '#d8304c', { em: [-0.235, BANCO.y + d, -0.636] })), ...Array.from({ length: 9 }, (_, i) => peca(new ConeGeometry(0.008, 0.024, 4), '#d8304c', { em: [-0.323 + i * 0.022, BANCO.y - 0.172, -0.637], gira: [PI, 0, 0] })));
  for (const [py, px, w] of [[1.44, 0.535, 0.5], [1.19, 0.6, 0.38], ...(terceira ? [[0.95, 0.68, 0.26]] : [])]) {
    p.push(caixa(w, 0.017, 0.15, MADEIRA, { em: [px, py, -1], fio: true }), caixa(w + 0.004, 0.005, 0.152, LATAO, { ...OURO, em: [px, py - 0.006, -0.998] }));
    for (const s of [-1, 1]) p.push(peca(new TorusGeometry(0.036, 0.0055, 5, 10, PI / 2), LATAO, { ...OURO, em: [px + s * (w / 2 - 0.05), py - 0.045, -1.045], gira: [0, -PI / 2, 0] }));
  }
  for (let i = 0; i < 9; i += 1) { const c = 0.018 + 0.026 * abs(sin(i * PI / 4)), px = 0.33 + i * 0.051; p.push(caixa(0.0016, c, 0.0016, LATAO, { ...OURO, em: [px, 1.43 - c / 2, -0.93] }), peca(new OctahedronGeometry(0.0075), '#f03a56', { ...RUBI, em: [px, 1.426 - c, -0.93], estica: [0.8, 1.5, 0.8] })); }
  // The candle ring, hung by three chains.
  const [lx, ly, lz] = LANTERNA; p.push(peca(new TorusGeometry(0.062, 0.0055, 6, 20), LATAO, { ...OURO, em: [lx, ly - 0.03, lz], gira: [PI / 2, 0, 0] }), caixa(0.0035, 0.26, 0.0035, PRETO, { em: [lx, ly + 0.33, lz] }), bola(0.0085, LATAO, { ...OURO, em: [lx, ly + 0.2, lz] }));
  for (let i = 0; i < 5; i += 1) { const g = i * 2 * PI / 5 + 0.3, vx = lx + 0.062 * cos(g), vz = lz + 0.062 * sin(g); p.push(cilindro(0.0135, 0.006, 8, LATAO, { ...OURO, em: [vx, ly - 0.023, vz] }), ...vela([vx, ly - 0.02, vz], 0.032 + 0.018 * sorte(i + 12), fora, 0.0075), peca(new CylinderGeometry(0.0014, 0.0014, 0.236, 4), PRETO, { em: [lx + 0.031 * cos(g), ly + 0.085, lz + 0.031 * sin(g)], gira: [-0.262 * sin(g), 0, 0.262 * cos(g)] })); }
  p.push(peca(new OctahedronGeometry(0.016), '#ff4a64', { ...RUBI, em: [lx, ly - 0.062, lz], estica: [0.8, 1.6, 0.8] }), caixa(0.0016, 0.03, 0.0016, LATAO, { ...OURO, em: [lx, ly - 0.034, lz] }));
  const varal = (i) => [-0.86 + 0.13 * i, 1.7 - 0.09 * sin(i / 12 * PI) - 0.03 * abs(sin(i / 4 * PI)), -0.9];
  if (festa) for (let i = 0; i < 13; i += 1) { const em = varal(i), [x2, y2] = varal(i + 1), dx = x2 - em[0], dy = y2 - em[1]; if (i < 12) p.push(caixa(hypot(dx, dy), 0.003, 0.003, LATAO, { ...OURO, em: [em[0] + dx / 2, em[1] + dy / 2 + 0.018, -0.9], gira: [0, 0, atan2(dy, dx)] })); p.push(...(i % 2 ? rosa(em, 0.02) : [peca(new OctahedronGeometry(0.0145), i % 4 ? '#ff7a90' : '#ffd38a', { ...LUZ, em, estica: [1, 1.4, 1] })])); }
  // She is out: the plate that hangs in her place.
  if (fora) p.push(caixa(0.62, 0.092, 0.016, '#6a1a2c', { em: [0, 1.4, -0.92], fio: true }), ...[-1, 1].map((s) => caixa(0.0035, 0.36, 0.0035, LATAO, { ...OURO, em: [s * 0.2, 1.63, -0.92] })), ...[-1, 1].map((s) => peca(new OctahedronGeometry(0.011), '#ff5a72', { ...RUBI, em: [s * 0.2, 1.433, -0.908] })));
  return p;
}
/** What is hers on the shelves while there is room: a vase of roses, old books with a goblet, a candlestick and a globe of blood. */
const DELA = [
  ['meio', 2, () => [torno([[0.001, 0], [0.018, 0], [0.024, 0.02], [0.012, 0.042], [0.016, 0.05], [0.001, 0.05]], 9, PRETO), ...[[-0.02, 0.078], [0.018, 0.084], [0, 0.1]].flatMap(([x, y], i) => [caixa(0.0028, y - 0.044, 0.0028, '#3f5a3a', { em: [x / 2, (y + 0.044) / 2, 0], gira: [0, 0, -x * 6] }), ...rosa([x, y, 0.008], 0.017, i === 2 ? '#e23a58' : '#b81f3c')])]],
  ['cima', 0, () => [caixa(0.075, 0.017, 0.056, '#7a1a30', { em: [0, 0.0085, 0], gira: [0, 0.2, 0] }), caixa(0.066, 0.015, 0.052, '#2a1a26', { em: [0, 0.0245, 0], gira: [0, -0.1, 0] }), torno([[0.001, 0.032], [0.014, 0.032], [0.003, 0.037], [0.003, 0.052], [0.015, 0.062], [0.018, 0.08], [0.001, 0.08]], 10, LATAO, OURO), cilindro(0.0155, 0.002, 10, '#e02a48', { ...RUBI, em: [0, 0.0805, 0] })]],
  ['meio', 0, () => [torno([[0.001, 0], [0.024, 0], [0.02, 0.006], [0.005, 0.01], [0.005, 0.04], [0.001, 0.04]], 9, LATAO, OURO), caixa(0.062, 0.0045, 0.0045, LATAO, { ...OURO, em: [0, 0.036, 0] }), ...[-1, 0, 1].flatMap((s) => [cilindro(0.0095, 0.004, 8, LATAO, { ...OURO, em: [s * 0.03, 0.041, 0] }), ...vela([s * 0.03, 0.043, 0], s ? 0.024 : 0.036, false, 0.006)])]],
  ['cima', 3, () => [bola(0.03, '#f0405c', { ...RUBI, em: [0, 0.048, 0] }), torno([[0.001, 0], [0.027, 0], [0.022, 0.012], [0.016, 0.022], [0.001, 0.022]], 9, LATAO, OURO)]],
];

/** Carmim's house: a gothic manor of brick and velvet, with the red moon over a castle. */
export const CASA_DE_SANGUE = {
  ceu: (hora) => ceuDe(CEUS, hora), contorno, vista, moveis, dela: DELA, tinge: TINGE, festa: ['#ff9a70', 1.25], fio: ['#ffb08a', 0.16], cristal: '#8a0c26', canto: '#ff6a78', ar: ['#d89aa0', '#1c0810'], brilho: ['#fff4f0', '#ff8f9c', '#ffdcd8'],
  // At night, red mist crosses the garden; when it falls, it is rose petals.
  vidro: `  if (aurora > 0.) for (int k = 0; k < 3; k++) { float f = float(k), y = (p.y - .13 - .05 * f) / (.045 + .02 * f), x = p.x * (7. - f) + t * (.10 + .05 * f) * (k == 1 ? -1. : 1.); luz += vec3(.62, .09, .15) * exp(-y * y) * (.5 + .5 * sin(x + 1.7 * sin(x * .6 + f * 2.))) * .38 * aurora; }
  if (neve > 0.) for (int k = 0; k < 3; k++) { float f = float(k), e = 7. + 4. * f; vec2 q = p * e + vec2(.6 * sin(t * .6 + f + p.y * 4.), t * (.55 - .09 * f)), c = floor(q); float r = s(c + f * 17.), g = t * (.8 + r) + r * 40.; if (r > .55) { vec2 d = fract(q) - .5 - .3 * (vec2(s(c + 3.1), s(c + 7.7)) - .5); d = mat2(cos(g), -sin(g), sin(g), cos(g)) * d; d.y *= 2.1; luz += mix(vec3(.85, .10, .20), vec3(1., .42, .48), r) * smoothstep(.17, .11, length(d)) * (.85 - .2 * f) * neve; } }`,
};
