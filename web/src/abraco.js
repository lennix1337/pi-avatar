import { Euler, Matrix4, Quaternion, Vector3 } from 'three';

const { sqrt, min, max } = Math;
const PALMA = new Vector3(0, -1, 0);
const ombro = new Vector3(), pulso = new Vector3(), rumo = new Vector3(), lado = new Vector3(), dedos = new Vector3(), palma = new Vector3(), quer = new Quaternion(), punho = new Quaternion(), pai = new Quaternion(), eixo = new Vector3(), base = new Matrix4(), solta = new Matrix4();

const tirar = (v, eixo) => v.addScaledVector(eixo, -v.dot(eixo)).normalize();

/** Gira o osso, por `peso`, para que o filho dele aponte para `direcao` no mundo. */
function apontar(osso, filho, direcao, peso) {
  osso.parent.getWorldQuaternion(pai).invert();
  quer.setFromUnitVectors(eixo.copy(filho.position).normalize(), direcao.applyQuaternion(pai));
  osso.quaternion.slerp(quer, peso); osso.updateWorldMatrix(false, true);
}

/** Quanto cada junta dobra para o dedo correr sobre a esfera, em graus, da base à ponta, e quanto o dedo abre para o lado. */
const DEDOS = { Index: [6, 12, 8, 9], Middle: [8, 14, 9, 2], Ring: [10, 15, 10, -5], Little: [12, 16, 11, -12] }, POLEGAR = [4, 9, 8], GRAU = Math.PI / 180;
const JUNTAS = ['Proximal', 'Intermediate', 'Distal'], torce = new Euler();
/** Da junta do pulso ao meio da palma, e da pele da palma ao osso, em metros. */
const PALMO = 0.06, PELE = 0.017;
/** Onde a palma encosta, a partir do centro do orbe, e para onde vão os dedos: por baixo e pelo lado, com as pontas à frente. */
const APOIO = [0.84, -0.36, 0.26], PONTAS = [-0.7, -0.45, 0.4];

/** Os ossos do lado `nome` que `envolver` muda. */
export const ossosDoAbraco = (nome) => ['UpperArm', 'LowerArm', 'Hand', 'ThumbMetacarpal', 'ThumbProximal', 'ThumbDistal', ...Object.keys(DEDOS).flatMap((d) => JUNTAS.map((j) => d + j))].map((o) => nome + o);

/**
 * Sustenta com a mão do lado `s` (1 esquerda, -1 direita) uma esfera de `raio` em `centro`: palma encostada por baixo e pelo lado, dedos curvados sobre ela.
 * `peso` mistura com o que o clipe em cena já fez com o braço.
 */
export function envolver({ osso, nome, s, centro, raio, peso, onda = 0 }) {
  const [braco, antebraco, mao] = ['UpperArm', 'LowerArm', 'Hand'].map((o) => osso(nome + o)), a = antebraco.position.length(), b = mao.position.length();
  braco.updateWorldMatrix(true, true); braco.getWorldPosition(ombro);
  palma.set(s * APOIO[0], APOIO[1] + onda * 4, APOIO[2]).normalize(); tirar(dedos.set(s * PONTAS[0], PONTAS[1], PONTAS[2]), palma);
  pulso.copy(centro).addScaledVector(palma, raio + PELE).addScaledVector(dedos, -PALMO);
  palma.negate(); eixo.copy(antebraco.position).setLength(1); solta.makeBasis(eixo, PALMA, lado.crossVectors(eixo, PALMA)).transpose();
  punho.setFromRotationMatrix(base.makeBasis(dedos, palma, lado.crossVectors(dedos, palma)).multiply(solta));

  rumo.subVectors(pulso, ombro); const d = min(rumo.length(), (a + b) * 0.995); rumo.normalize();
  const c = min(1, max(-1, (a * a + d * d - b * b) / (2 * a * d)));
  tirar(lado.set(s * 0.8, -0.75, -0.45), rumo);
  dedos.copy(rumo).multiplyScalar(c).addScaledVector(lado, sqrt(1 - c * c));
  apontar(braco, antebraco, dedos, peso);
  apontar(antebraco, mao, dedos.subVectors(pulso, antebraco.getWorldPosition(ombro)).normalize(), peso);
  mao.parent.getWorldQuaternion(pai).invert(); mao.quaternion.slerp(quer.copy(punho).premultiply(pai), peso);

  const dobrar = (qual, x, y, z) => { const o = osso(nome + qual); if (o) o.quaternion.slerp(quer.setFromEuler(torce.set(x * GRAU, y * GRAU, z * GRAU)), peso); };
  for (const [dedo, [...dobras]] of Object.entries(DEDOS)) JUNTAS.forEach((j, i) => dobrar(dedo + j, 0, i ? 0 : -s * dobras[3], -s * dobras[i]));
  ['Metacarpal', 'Proximal', 'Distal'].forEach((j, i) => dobrar(`Thumb${j}`, i ? 0 : POLEGAR[0] * 0.35, s * POLEGAR[i] * (i ? 1 : 0.6), -s * POLEGAR[i] * (i ? 0.25 : 0.4)));
}
