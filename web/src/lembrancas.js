import { BoxGeometry, Color, ConeGeometry, CylinderGeometry, Euler, Float32BufferAttribute, LatheGeometry, Matrix4, OctahedronGeometry, Quaternion, TorusGeometry, Vector2, Vector3 } from 'three';

const { sin, cos, PI, min, max } = Math, DIA = 86_400;
const cor = new Color(), lugar = new Matrix4(), giro = new Quaternion(), euler = new Euler();

/**
 * Peças facetadas de uma cor só: `{ geo, cor, tipo, fio }`. `tipo` escolhe o material (`fosco`, `gelo`, `ouro`, `luz`) e `fio` pede a aresta acesa.
 * `em` = [x, y, z], `gira` = [x, y, z] em radianos, `estica` = [x, y, z].
 */
export function peca(geo, tom, { em = [0, 0, 0], gira = [0, 0, 0], estica = [1, 1, 1], tipo = 'fosco', fio = false } = {}) {
  const solta = geo.index ? geo.toNonIndexed() : geo; for (const nome of ['uv', 'uv1']) solta.deleteAttribute(nome);
  solta.applyMatrix4(lugar.compose(new Vector3(...em), giro.setFromEuler(euler.set(...gira)), new Vector3(...estica))); solta.computeVertexNormals();
  cor.set(tom); solta.setAttribute('color', new Float32BufferAttribute(Array.from({ length: solta.attributes.position.count }, () => [cor.r, cor.g, cor.b]).flat(), 3));
  return { geo: solta, tipo, fio };
}
export const caixa = (l, a, p, tom, mais) => peca(new BoxGeometry(l, a, p), tom, mais);
const torno = (perfil, lados, tom, mais) => peca(new LatheGeometry(perfil.map(([r, y]) => new Vector2(r, y)), lados), tom, mais), aro = (r, fino, tom, mais) => peca(new TorusGeometry(r, fino, 5, 12), tom, mais);
/** Leva um grupo de peças a um lugar, com giro e tamanho. */
export const levar = (pecas, { em = [0, 0, 0], gira = [0, 0, 0], tamanho = 1 }) => { const m = new Matrix4().compose(new Vector3(...em), new Quaternion().setFromEuler(new Euler(...gira)), new Vector3(tamanho, tamanho, tamanho)); for (const { geo } of pecas) geo.applyMatrix4(m); return pecas; };

/** Um triângulo ou retângulo chato, para as pinturas dos quadros. */
const chapa = (cantos, z, tom) => { const g = new BoxGeometry(1, 1, 0.001).toNonIndexed(), pontos = cantos.length === 3 ? [...cantos] : [cantos[0], cantos[1], cantos[2], cantos[0], cantos[2], cantos[3]]; g.setAttribute('position', new Float32BufferAttribute(pontos.flatMap(([x, y]) => [x, y, z]), 3)); g.setAttribute('normal', new Float32BufferAttribute(pontos.flatMap(() => [0, 0, 1]), 3)); return peca(g, tom, { tipo: 'luz' }); };
const OURO = { tipo: 'ouro' }, GELO = { tipo: 'gelo' }, TACA = [['#ffc766', OURO], ['#b8d8f0', GELO], ['#ffa27a', OURO]];

/** Cada lembrança em metros, apoiada em y = 0 e de frente para z; `n` varia as repetidas, `dias` é a idade. */
export const LEMBRANCAS = {
  trofeu: (n) => [
    torno([[0.001, 0], [0.034, 0], [0.034, 0.014], [0.024, 0.018], [0.001, 0.018]], 8, ['#2c4f8f', '#5b4aa8', '#1f6f86'][n % 3]),
    torno([[0.014, 0.018], [0.008, 0.028], [0.008, 0.042], [0.026, 0.054], [0.036, 0.078], [0.038, 0.102], [0.033, 0.102], [0.028, 0.07], [0.001, 0.058]], 10, TACA[n % 3][0], TACA[n % 3][1]),
    ...[-1, 1].map((s) => aro(0.017, 0.0042, TACA[n % 3][0], { ...TACA[n % 3][1], em: [s * 0.042, 0.081, 0], estica: [0.8, 1, 1] })),
    peca(new OctahedronGeometry(0.009), '#f4fdff', { ...GELO, em: [0, 0.08, 0.036], estica: [1, 1.3, 0.6] }),
  ],
  // Um floco de cristal, de pé numa base; pendurado, a base some.
  floco: (n, dias, preso) => {
    const tom = ['#a9e6ff', '#c9c2ff', '#9fd2ff'][n % 3], alto = preso ? -0.058 : 0.068, ramos = [0, 1, 2, 3, 4, 5].flatMap((i) => { const a = i * PI / 3 + PI / 6, em = (r, d = 0) => [-sin(a) * r + cos(a) * d, alto + cos(a) * r + sin(a) * d, 0]; return [
      caixa(0.0065, 0.05, 0.007, tom, { ...GELO, em: em(0.027), gira: [0, 0, a] }), peca(new OctahedronGeometry(0.0072), '#eafaff', { ...GELO, em: em(0.053), gira: [0, 0, a], estica: [0.8, 1.4, 0.7] }),
      ...[-1, 1].flatMap((s) => [[0.03, 0.02], [0.042, 0.013]].map(([r, c]) => caixa(0.0045, c, 0.0055, tom, { ...GELO, em: em(r + c * 0.36, s * c * 0.36), gira: [0, 0, a - s * PI / 4] })))]; });
    const miolo = peca(new OctahedronGeometry(0.0125), '#ffffff', { ...GELO, em: [0, alto, 0], estica: [1, 1, 0.6] });
    return preso ? [...ramos, miolo] : [torno([[0.001, 0], [0.026, 0], [0.02, 0.012], [0.001, 0.014]], 6, '#3a6fa8'), ...ramos, miolo];
  },
  livro: (n) => {
    const tons = [['#5a50c0', '#2c86b8', '#d487ab'], ['#2f9c9a', '#7a6be0', '#e0a35c'], ['#3f6fd0', '#b26bc0', '#58a9cc']][n % 3];
    if (n % 2) return tons.flatMap((t, i) => { const y = 0.011 + i * 0.021, a = [0.12, -0.16, 0.05][i]; return [caixa(0.088 - i * 0.007, 0.0045, 0.064, t, { em: [0, y + 0.0078, 0], gira: [0, a, 0] }), caixa(0.088 - i * 0.007, 0.0045, 0.064, t, { em: [0, y - 0.0078, 0], gira: [0, a, 0] }), caixa(0.082 - i * 0.007, 0.012, 0.059, '#e9e4d4', { em: [0.003, y, 0.001], gira: [0, a, 0] })]; });
    return tons.flatMap((t, i) => { const a = [0.096, 0.082, 0.09][i], x = -0.028 + i * 0.0255, tomba = i === 2 ? -0.2 : 0, em = [x + (i === 2 ? 0.0095 : 0), a / 2 - (i === 2 ? 0.0005 : 0), 0]; return [caixa(0.023, a, 0.062, t, { em, gira: [0, 0, tomba] }), ...[0.3, -0.32].map((k) => caixa(0.0236, 0.004, 0.0626, '#ffd38a', { ...OURO, em: [em[0] - sin(tomba) * a * k, em[1] + cos(tomba) * a * k, 0], gira: [0, 0, tomba] }))]; });
  },
  jogo: (n) => {
    const tom = ['#3d8fd6', '#8a6be6', '#2fa79b'][n % 3], g = -0.3, no = (x, y, z) => [x, 0.048 + y * cos(g) - z * sin(g), y * sin(g) + z * cos(g)];
    return [caixa(0.1, 0.058, 0.016, tom, { em: no(0, 0, 0), gira: [g, 0, 0] }), caixa(0.05, 0.04, 0.003, '#8defff', { tipo: 'luz', em: no(0, 0.001, 0.009), gira: [g, 0, 0] }), caixa(0.05, 0.007, 0.0032, '#2b7fb4', { tipo: 'luz', em: no(0, -0.014, 0.0092), gira: [g, 0, 0] }), caixa(0.009, 0.013, 0.0034, '#ffd38a', { tipo: 'luz', em: no(-0.01, -0.004, 0.0094), gira: [g, 0, 0] }),
      caixa(0.017, 0.0055, 0.005, '#e8f6ff', { em: no(-0.0375, 0.002, 0.009), gira: [g, 0, 0] }), caixa(0.0055, 0.017, 0.005, '#e8f6ff', { em: no(-0.0375, 0.002, 0.009), gira: [g, 0, 0] }), ...[[0.034, -0.005, '#ffb757'], [0.042, 0.008, '#ff8fb8']].map(([x, y, t]) => peca(new CylinderGeometry(0.0052, 0.0052, 0.006, 8), t, { em: no(x, y, 0.009), gira: [PI / 2 + g, 0, 0] })), caixa(0.058, 0.02, 0.03, '#23466e', { em: [0, 0.01, -0.006] })];
  },
  // Uma pintura de poucas formas, cada vez outra paisagem.
  quadro: (n) => {
    const [ceu, sol, longe, perto] = [['#41407f', '#ffc27a', '#7a5fa8', '#c9dcf2'], ['#2f7fae', '#f6fbff', '#4f9cc4', '#e6f5fc'], ['#152b52', '#8ff0cf', '#2a5a86', '#6fa3cc']][n % 3], l = 0.052, b = 0.012, t = 0.09, m = (b + t) / 2;
    return [caixa(0.122, 0.094, 0.012, n % 3 === 1 ? '#c8dcf0' : '#e2ab5c', { ...OURO, em: [0, m, 0] }), chapa([[-l, b], [l, b], [l, t], [-l, t]], 0.0066, ceu), chapa([[0.016, t - 0.012], [0.027, t - 0.022], [0.016, t - 0.032], [0.005, t - 0.022]], 0.0068, sol), chapa([[-l, b + 0.012], [-0.014, t - 0.02], [0.026, b + 0.012]], 0.007, longe), chapa([[-0.006, b + 0.01], [0.03, t - 0.034], [l, b + 0.01]], 0.0072, longe), chapa([[-l, b], [l, b], [l, b + 0.013], [-l, b + 0.02]], 0.0074, perto)];
  },
  // A muda cresce: duas folhas no primeiro dia, cheia depois de uns quarenta.
  planta: (n, dias) => {
    const k = min(1, max(0, dias) / 40) ** 0.6, folhas = 3 + Math.round(13 * k), alto = 0.03 + 0.1 * k, verde = ['#58cfa4', '#7fd98a', '#4fc3bd'][n % 3];
    return [torno([[0.001, 0], [0.025, 0], [0.036, 0.042], [0.039, 0.042], [0.039, 0.05], [0.032, 0.05], [0.001, 0.045]], 8, ['#7a74d8', '#d58fb2', '#4c8fd0'][n % 3]), caixa(0.0045, alto * 0.8, 0.0045, '#3f8f72', { em: [0, 0.046 + alto * 0.4, 0] }),
      ...Array.from({ length: folhas }, (_, i) => { const p = (i + 0.5) / folhas, a = i * 2.4, abre = 0.35 + 0.85 * (1 - p), c = 0.026 + 0.026 * k * (1 - p * 0.5), y = 0.05 + alto * p; return peca(new ConeGeometry(0.0095, c, 4), i % 3 ? verde : '#a8f0c8', { em: [sin(a) * sin(abre) * c * 0.5, y + cos(abre) * c * 0.5, cos(a) * sin(abre) * c * 0.5], gira: [abre * cos(a), 0, -abre * sin(a)], estica: [1, 1, 0.45] }); }),
      ...(k > 0.75 ? [0, 1, 2].map((i) => peca(new OctahedronGeometry(0.0085), '#e8dcff', { ...GELO, em: [0.026 * sin(i * 2.1 + 0.4), 0.06 + alto * (0.98 - i * 0.12), 0.026 * cos(i * 2.1 + 0.4)] })) : [])];
  },
  presente: (n) => {
    const [papel, fita] = [['#6f60e0', '#ffc766'], ['#3a9bd2', '#f4fbff'], ['#d9789f', '#ffe2a8']][n % 3];
    return [caixa(0.07, 0.054, 0.07, papel, { em: [0, 0.027, 0] }), caixa(0.077, 0.014, 0.077, papel, { em: [0, 0.058, 0] }), caixa(0.013, 0.066, 0.0785, fita, { ...OURO, em: [0, 0.0335, 0] }), caixa(0.0785, 0.066, 0.013, fita, { ...OURO, em: [0, 0.0335, 0] }), ...[-1, 1].map((s) => aro(0.0145, 0.0045, fita, { ...OURO, em: [s * 0.015, 0.075, 0], gira: [0, 0, s * 0.5], estica: [1.2, 0.8, 1] })), peca(new OctahedronGeometry(0.0075), fita, { ...OURO, em: [0, 0.071, 0] })];
  },
};
export const idade = (at) => (Date.now() / 1000 - at) / DIA;

/** O regador de gelo dela, seguro pela alça: o bico aponta para z. */
export const regador = () => [torno([[0.001, -0.075], [0.034, -0.075], [0.028, -0.015], [0.022, -0.01], [0.001, -0.012]], 8, '#8fd8ff', GELO), caixa(0.008, 0.008, 0.085, '#bfeaff', { ...GELO, em: [0, -0.03, 0.06], gira: [-0.6, 0, 0] }), peca(new ConeGeometry(0.014, 0.018, 7), '#e8f9ff', { ...GELO, em: [0, -0.006, 0.096], gira: [-2.2, 0, 0] }), aro(0.024, 0.0045, '#bfeaff', { ...GELO, em: [0, 0, -0.008], gira: [0, PI / 2, 0] })];
export const gota = () => peca(new OctahedronGeometry(0.0055), '#dff6ff', { ...GELO, estica: [1, 1.7, 1] });
