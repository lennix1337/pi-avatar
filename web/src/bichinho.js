import { CircleGeometry, Mesh, MeshBasicMaterial, Vector3 } from 'three';
import { ELOS, posar } from './bichopose.js';

const { sin, exp, min, max, abs, PI, random } = Math, mix = (a, b, k) => a + (b - a) * k, suave = (x) => { const k = min(1, max(0, x)); return k * k * (3 - 2 * k); };
/** The size it has near him, how small it makes itself on her shoulder, and how high its middle is over its feet in the file, in metres. */
const TAMANHO = 0.66, MENOR = 0.74, MEIO = 0.075;
/** How long it stays away and how long a visit is, in seconds: the least, and how much more it may be. */
const LONGE = [90, 240], VISITA = [70, 160], CHEGA = 0.7;
/** No further than `teto`, either way. */
const preso = (x, teto) => min(teto, max(-teto, x));

/**
 * The small creature that keeps her company: a spirit cat for Neve, a round bat for Carmim. It comes and goes as it likes, flies around her, rests on her shoulder and sleeps there.
 * The same as `familiar.blood` in the pet, with the same models, from `scripts/build-familiars.mjs`.
 * `osso(nome)` gives the bone; `sangue()`, whether she is of blood; `cabeca()`, how high the base of her head is; `carregar(arquivo)`, the scene of a file of `models`, painted and warm. Away, there is nothing to draw.
 */
export function criarBichinho({ grupo, osso, sangue, cabeca, carregar }) {
  let modo = 'longe', desde = 0, falta = 12, visita = 0, relogio = 0, direita = false, vira = 1, figura, quem, buscando = false, novo = false, quieto = 0, dorme = 0, atento = 0; const lugar = new Vector3(), passo = new Vector3(), alvo = new Vector3(), a = new Vector3(), b = new Vector3(), arrasto = Array.from({ length: ELOS }, () => [0, 0]);
  const bolha = new Mesh(new CircleGeometry(1, 20), new MeshBasicMaterial({ color: 0xbfe2f8, transparent: true, opacity: 0.8, depthWrite: false, toneMapped: false })); bolha.visible = false; bolha.renderOrder = 6; grupo.add(bolha);
  const muda = (outro, quanto) => { modo = outro; desde = 0; falta = quanto; }, parado = () => modo === 'pousa' || modo === 'dorme';
  /** The bones by their names, with where each one rests. */
  async function buscar(tipo) {
    buscando = true;
    try {
      const cena = await carregar(`familiar-${tipo}.glb`), ossos = new Map(); cena.traverse((o) => { if (o.isBone) ossos.set(o.name, { o, em: o.position.clone() }); });
      if (figura) grupo.remove(figura.cena); figura = { cena, ossos }; quem = tipo; cena.visible = false; grupo.add(cena);
    } catch { falta = LONGE[0]; } finally { buscando = false; }
  }
  /** At the end of her shoulder, before her hair. */
  const ombro = (sai) => { osso(direita ? 'rightUpperArm' : 'leftUpperArm').getWorldPosition(sai); osso('neck').getWorldPosition(b); sai.lerp(b, 0.1); sai.x += direita ? -0.036 : 0.036; sai.y += 0.008 + TAMANHO * MENOR * MEIO - 0.014 * dorme; sai.z += 0.105; return sai; };
  function mostrar(aqui) {
    const { cena, ossos } = figura, tam = TAMANHO * mix(1, MENOR, quieto) * aqui, pisca = (relogio * 0.29) % 1, outra = (relogio * 0.097) % 1 < 0.4 ? 1 - abs(pisca - 0.075) / 0.02 : 0;
    // It comes and goes in a turn about itself.
    cena.visible = aqui > 0.02; cena.scale.setScalar(max(tam, 1e-4)); cena.position.set(lugar.x, lugar.y - MEIO * tam, lugar.z); cena.rotation.y = (1 - aqui) * PI * vira;
    const pose = posar(quem, { t: relogio, still: quieto, asleep: dorme, shut: max(min(1, max(0, max(1 - abs(pisca - 0.02) / 0.02, outra) * 1.6)), dorme), side: vira * (0.35 + 0.65 * atento), lean: preso(passo.x * 0.9, 0.5), gaze: [vira * atento, 0.35 * sin(relogio * 0.31) + 0.2 * atento * quieto], drag: arrasto });
    for (const [nome, { turn, move, size }] of Object.entries(pose)) { const e = ossos.get(nome); if (!e) continue; e.o.rotation.set(...turn ?? [0, 0, 0]); e.o.position.copy(e.em); if (move) e.o.position.add(a.fromArray(move)); if (size) e.o.scale.fromArray(size); }
    // A bubble that grows and shrinks with its breath.
    bolha.visible = modo === 'dorme' && desde > 3; if (bolha.visible) { const k = tam * 0.105, r = k * (0.1 + 0.06 * sin(relogio * 1.3)); bolha.scale.setScalar(r); bolha.position.set(lugar.x + (k * 0.14 + r) * vira, lugar.y - k * 0.16 - r * 0.3, lugar.z + k * 1.5); }
  }
  return {
    /** It comes now. */
    chamar() { if (modo === 'longe') falta = 0; },
    /** `ocupada`: she speaks or does something, and it does not come now. `longe`: she went to the back of the room or away, and it takes its leave. */
    mover(dt, ocupada, longe, calmo) {
      relogio += dt; desde += dt; falta -= dt; if (longe) visita = 0; if (calmo && modo === 'longe') return;
      const tipo = sangue() ? 'bat' : 'cat';
      if (modo === 'longe') {
        if (falta > 0 || ocupada || longe || buscando) return; if (quem !== tipo) { buscar(tipo); return; }
        direita = random() < 0.5; visita = VISITA[0] + VISITA[1] * random(); lugar.set(direita ? -0.42 : 0.42, cabeca() + 0.14, 0.12); passo.set(0, 0, 0); novo = true; quieto = dorme = 0; muda('voa', 9 + 8 * random());
      }
      // She became the other one: what was hers goes.
      if (quem !== tipo) visita = min(visita, 0);
      if ((visita -= dt) <= 0 && modo !== 'parte') muda('parte', 1.3);
      if (falta <= 0) {
        if (modo === 'parte') { muda('longe', LONGE[0] + LONGE[1] * random()); figura.cena.visible = bolha.visible = false; return; }
        if (modo === 'voa') muda('pousa', 14 + 16 * random()); else if (modo === 'pousa' && random() < 0.55) muda('dorme', 18 + 20 * random()); else { direita = !direita; muda('voa', 8 + 10 * random()); }
      }
      const lado = direita ? -1 : 1, eraX = lugar.x, rumo = (de, para, ritmo) => de + (para - de) * (1 - exp(-dt * ritmo)); let puxa = 9;
      if (modo === 'voa') { const passa = suave((sin(relogio * 0.23) - 0.55) / 0.35), meio = passa * (1 - passa) * 4; puxa = 7; alvo.set(lado * 0.31 * (1 - 2 * passa) + 0.07 * sin(relogio * 0.9), cabeca() - 0.02 + 0.07 * sin(relogio * 1.7) + 0.08 * meio, 0.16 - 0.34 * meio); }
      else if (modo === 'parte') { puxa = 6; alvo.set(lado * 0.55, cabeca() + 0.4, 0); } else ombro(alvo);
      // Sitting on her, it goes where she goes.
      const nela = parado() && (desde >= 1.2 || modo === 'dorme'); if (nela) { passo.set(0, 0, 0); lugar.copy(alvo); } else { passo.addScaledVector(a.subVectors(alvo, lugar), puxa * puxa * 0.25 * dt).multiplyScalar(exp(-puxa * 0.9 * dt)); lugar.addScaledVector(passo, dt); }
      const quer = abs(lugar.x - eraX) > 0.12 * dt && !nela ? (lugar.x > eraX ? 1 : -1) : lugar.x > 0 ? -1 : 1; vira = rumo(vira, quer, 7);
      if (desde > CHEGA) novo = false; quieto = rumo(quieto, parado() ? 1 : 0, parado() ? 3 : 6); dorme = rumo(dorme, modo === 'dorme' ? 1 : 0, modo === 'dorme' ? 1.6 : 5); atento = rumo(atento, suave((sin(relogio * 0.47) + 0.45) / 0.5), 5);
      // The tail is where the body was: each link follows the one before it.
      let puxado = [preso(passo.x * 0.55, 0.4), preso(-passo.y * 0.55, 0.4)]; for (const elo of arrasto) { for (const c of [0, 1]) elo[c] = rumo(elo[c], puxado[c], 8); puxado = elo; }
      mostrar(modo === 'parte' ? suave((falta - 0.15) / 0.5) : novo ? suave(desde / CHEGA) : 1);
    },
  };
}
