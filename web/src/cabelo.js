import { Vector3 } from 'three';

const { sin, exp, max, min, round, hypot } = Math, misto = (a, b, k) => a + (b - a) * k;
/** O passo em que a física foi afinada: com 30 quadros por segundo ela dá dois, e o cabelo pesa o mesmo. */
const PASSO = 1 / 60;
/** Gravidade mínima de cabelo e saia: sem ela, a mecha que um braço levanta fica parada no ar. */
const QUEDA = 0.28;
/** Sem arrasto nenhum, o casaco dela balançava sem parar. */
const ARRASTO = 0.12;
const SOPRO_S = 1.1;

/** De 0 a 1: quase sempre calmo, com uma rajada a cada dez a vinte segundos. */
const rajada = (t) => max(0, sin(t * 0.41) * sin(t * 0.173 + 2) * 0.9 + 0.3 * sin(t * 0.97) - 0.2) ** 1.3;

/**
 * Cabelo e panos soltos. Cada mecha tem peso próprio, mais solta na ponta do que na raiz, e o vento corre por ela da raiz à ponta e de uma mecha à outra, em vez de empurrar tudo junto.
 * `mover(t, quieto)` atualiza o vento; `soprar` empurra o que está perto de um ponto, em metros.
 */
export function criarCabelo() {
  let juntas = [], sopros = [], antes = 0;
  /** Dá peso e soltura às molas `novas`; a mecha inteira de cada uma sai de `fisica`. */
  function soltar(fisica, novas) {
    const dono = new Map([...fisica.joints].map((j) => [j.bone, j])), fundo = (j) => { let n = 0; for (let o = j.bone.parent; dono.has(o); o = o.parent) n += 1; return n; };
    const altura = (j) => { let n = 0; for (let o = dono.get(j.child); o; o = dono.get(o.child)) n += 1; return n; };
    let mecha = -1;
    for (const j of novas) {
      const s = j.settings, cabelo = /hair/i.test(j.bone.name), solta = cabelo || /skirt|ribbon|sash|cape/i.test(j.bone.name), raiz = fundo(j), total = raiz + altura(j), ponta = total ? raiz / total : 0; if (!raiz) mecha += 1;
      const peso = max(s.gravityPower, solta ? QUEDA : 0); s.gravityDir = new Vector3(0, -peso, 0); s.gravityPower = 1; s.dragForce = max(s.dragForce, ARRASTO);
      // Franja curta continua firme, para não entrar no rosto; mecha comprida cede na ponta e demora a parar.
      if (cabelo) { const longa = min(1, max(0, (total - 1) / 3)); s.stiffness *= misto(1, misto(0.85, 0.34, longa), ponta); s.dragForce = misto(0.36, 0.17, longa); }
      if (solta) juntas.push({ v: s.gravityDir, m: j.bone.matrixWorld.elements, ponta: cabelo ? 0.35 + 0.65 * ponta : 0.7, atraso: ponta * 1.9 + mecha * (cabelo ? 0.45 : 0.7), peso, cabelo });
    }
  }
  return {
    vestir(vrm) {
      juntas = []; sopros = [];
      const fisica = vrm.springBoneManager; if (!fisica) return;
      soltar(fisica, [...fisica.joints]);
      const passo = fisica.update.bind(fisica);
      fisica.update = (dt) => { const n = max(1, round(dt / PASSO)); for (let i = 0; i < n; i += 1) passo(dt / n); };
    },
    /** Panos que chegaram com uma roupa; os da que saiu deixam de contar. */
    juntar(vrm, novas) { const vivas = new Set([...vrm.springBoneManager.joints].map((j) => j.settings.gravityDir)); juntas = juntas.filter((j) => vivas.has(j.v)); soltar(vrm.springBoneManager, novas); },
    soprar({ x, y, raio = 0.16, vx = 0, vy = 0, vz = 0 }) { if (sopros.length > 11) sopros.shift(); sopros.push({ x, y, raio, vx, vy, vz, idade: 0 }); },
    mover(t, quieto) {
      const dt = min(0.05, max(0, t - antes)); antes = t;
      for (const s of sopros) s.idade += dt;
      sopros = sopros.filter((s) => s.idade < SOPRO_S);
      const forte = quieto ? 0 : rajada(t);
      for (const { v, m, ponta, atraso, peso, cabelo } of juntas) {
        const x = m[12], onda = t * 1.55 - atraso - x * 4, brisa = quieto ? 0 : (cabelo ? 0.07 + 0.15 * forte : 0.05 + 0.03 * forte) * ponta;
        let vx = brisa * (0.45 + 0.8 * sin(onda) + 0.35 * sin(onda * 2.3 + 1)), vy = brisa * 0.35 * sin(onda * 1.4 + 2), vz = brisa * 0.8 * sin(onda * 0.73 + 2);
        for (const s of sopros) { const k = exp(-(hypot(x - s.x, m[13] - s.y) ** 2) / (s.raio * s.raio)) * exp(-s.idade * 3.2) * ponta; vx += s.vx * k; vy += s.vy * k; vz += s.vz * k; }
        v.set(vx, vy - peso, vz);
      }
    },
  };
}
