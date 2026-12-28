import { Matrix4, Quaternion, Vector3 } from 'three';

const { sqrt, min, max } = Math;
const PALMA = new Vector3(0, -1, 0);
const ombro = new Vector3(), pulso = new Vector3(), rumo = new Vector3(), lado = new Vector3(), dedos = new Vector3(), palma = new Vector3(), quer = new Quaternion(), pai = new Quaternion(), eixo = new Vector3(), base = new Matrix4(), solta = new Matrix4();

const tirar = (v, eixo) => v.addScaledVector(eixo, -v.dot(eixo)).normalize();

/** Gira o osso, por `peso`, para que o filho dele aponte para `direcao` no mundo. */
function apontar(osso, filho, direcao, peso) {
  osso.parent.getWorldQuaternion(pai).invert();
  quer.setFromUnitVectors(eixo.copy(filho.position).normalize(), direcao.applyQuaternion(pai));
  osso.quaternion.slerp(quer, peso); osso.updateWorldMatrix(false, true);
}

/**
 * Põe a mão do lado `s` (1 esquerda, -1 direita) em volta de uma esfera de `raio` em `centro`, com a palma virada para ela.
 * `peso` mistura com o que o clipe em cena já fez com o braço.
 */
export function envolver({ osso, nome, s, centro, raio, peso, onda = 0 }) {
  const [braco, antebraco, mao] = ['UpperArm', 'LowerArm', 'Hand'].map((o) => osso(nome + o)), a = antebraco.position.length(), b = mao.position.length();
  braco.updateWorldMatrix(true, true); braco.getWorldPosition(ombro);
  pulso.set(s * (raio * 0.86 + 0.035), -raio * 0.5 + onda, -0.03).add(centro);
  rumo.subVectors(pulso, ombro); const d = min(rumo.length(), (a + b) * 0.995); rumo.normalize();
  const c = min(1, max(-1, (a * a + d * d - b * b) / (2 * a * d)));
  tirar(lado.set(s * 0.75, -1, -0.35), rumo);
  dedos.copy(rumo).multiplyScalar(c).addScaledVector(lado, sqrt(1 - c * c));
  apontar(braco, antebraco, dedos, peso);
  apontar(antebraco, mao, dedos.subVectors(pulso, antebraco.getWorldPosition(ombro)).normalize(), peso);

  palma.subVectors(centro, pulso).normalize(); tirar(dedos.set(s * 0.25, 1, 0.45), palma);
  eixo.copy(antebraco.position).setLength(1); solta.makeBasis(eixo, PALMA, ombro.crossVectors(eixo, PALMA)).transpose();
  base.makeBasis(dedos, palma, ombro.crossVectors(dedos, palma)).multiply(solta);
  mao.parent.getWorldQuaternion(pai).invert(); mao.quaternion.slerp(quer.setFromRotationMatrix(base).premultiply(pai), peso);
}
