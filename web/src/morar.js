import { Group, Vector3 } from 'three';
import { gota, regador } from './lembrancas.js';
import { BANCO } from './planta.js';
import { desfazer, juntar } from './quarto.js';

const { sin, cos, hypot, atan2, random, min, max, PI } = Math, suave = (x) => { const p = min(1, max(0, x)); return p * p * p * (p * (p * 6 - 15) + 10); }, MINUTO = 60;
/** Where she is: offset in meters from the front, body turn, how far from the orb, how much the look is of the scene (not of the viewer) and whether she walks. */
export const NA_FRENTE = Object.freeze({ x: 0, y: 0, z: 0, vira: 0, longe: 0, alheia: 0, andando: false });
/** Step in the room, in meters per second, and how much the hips of the seated clips sit above and behind their floor. */
const PASSO = 0.62, SENTA = { alto: 0.421, atras: 0.3 };
const JANELA = { x: -0.3, z: -0.66, vira: -1.72 }, SENTADA = ['sit_idle', 'sit_hum', 'sit_side', 'sit_chin', 'sit_swing', 'sit_cross', 'sit_back', 'sit_hug'];
/** Between one walk around the room and another, in seconds: idle, and working while walking. */
const PAUSA = [35, 90], PAUSA_TRABALHO = [5 * MINUTO, 9 * MINUTO], REGA = 3 * 60 * MINUTO;

const CONCHA = { Index: [18, 26, 14], Middle: [20, 28, 15], Ring: [22, 29, 16], Little: [24, 30, 17], Thumb: [10, 10, 8, 10] }, GARRA = { Index: [40, 52, 30], Middle: [44, 56, 32], Ring: [48, 58, 34], Little: [50, 58, 34], Thumb: [18, 16, 14, 18] }, ABERTA = { Index: [8, 10, 6], Middle: [12, 14, 8], Ring: [16, 18, 10], Little: [18, 20, 11], Thumb: [8, 6, 4] };
const oferta = { frame: 'chest', wrist: [0.075, 0.075, 0.24], points: [-0.5, 0.35, 0.8], palm: [-0.35, 1, -0.1], pole: [0.8, -1, -0.2], fingers: CONCHA };
/** Carries in both hands, above the orb, for the memory to appear. */
const LEVAR = { seconds: 4, face: 'happy', loop: true, in: 0.45, out: 0.4, keys: [{ at: 0, left: oferta, right: oferta, look: [9, 0, 0] }, { at: 4, left: oferta, right: oferta, look: [9, 0, 0] }] };
const pose = (estica, dedos) => ({ frame: 'chest', wrist: [0.2, 0.05, 0.3], points: [0, 0, 1], palm: [0, -1, 0], pole: [0.7, -1, -0.25], fingers: dedos, estica });
/** A hand goes to a point and stays there from `chega` to `sai`. */
const ate = (hand, chega, sai, dedos, { olha = 0, tomba = 0 } = {}) => { const s = hand === 'left' ? 1 : -1, corpo = (at, k, mais) => ({ at, torso: [3 * k, 5 * s * k, tomba * s * k], look: [olha * k, 24 * s * k, -4 * s * k], ...mais }); return { seconds: sai + 0.7, in: 0.3, out: 0.5, aim: { hand }, keys: [corpo(0.12, -0.3), corpo(chega, 1, { [hand]: pose(0.93, dedos) }), corpo(sai, 1, { [hand]: pose(0.93, dedos) }), corpo(sai + 0.4, 0.3, { [hand]: pose(0.8, dedos) })] }; };
/** The corner where she stops to fiddle with a spot on the shelf or windowsill, sideways, and the hand that stays toward the wall. */
const paraMexer = ([x, , z]) => (x < 0 ? { x: x + 0.36, z: z + 0.32, vira: -1.2, mao: 'right' } : { x: x - 0.36, z: z + 0.36, vira: 1.2, mao: 'left' });

/**
 * Her life in the room when nothing happens: looks out the window, sits, reads, fiddles with memories, waters the plant and dozes at night; and puts in place the memory that arrives.
 * The body asks each frame where she is (`mover`), and any conversation or order brings her to the front at once (`chamar`).
 * `livre()` says if nothing occupies her; `situacao()`, `{ humor, trabalhando }`; `guardada(item)` warns the memory went to its place; `aoSair(longe)`, that she left the front or came back.
 */
export function criarMorada({ corpo, quarto, livre, calmo, situacao, guardada, aoSair }) {
  const { cena, osso, nevar, banhar, enquadre } = corpo.mundo, casa = { ...NA_FRENTE }, fila = [], ponto = new Vector3(), outro = new Vector3();
  let rotina, voltando = false, proxima = 25 + random() * 20, foi, regou = -REGA, anterior, naMao, relogio = 0, longe = false;

  function* durante(s, f) { for (let t = 0; t < s;) { t += yield; f?.(min(1, t / s), t); } }
  const virar = (de, para, k) => de + atan2(sin(para - de), cos(para - de)) * k;
  /** Walks to a corner of the room and arrives turned toward `vira`. */
  function* andar({ x, z, vira }, depressa = 1) {
    const de = { ...casa }, dx = x - de.x, dz = z - de.z, d = hypot(dx, dz); if (d < 0.02) { yield* durante(0.5, (p) => { casa.vira = virar(de.vira, vira, suave(p)); }); return; }
    const rumo = atan2(dx, dz), s = max(0.9, d / PASSO / depressa), solta = de.longe ? 0 : 0.3; casa.andando = true;
    // Releases the orb before leaving, and only holds it again on arrival.
    if (solta) yield* durante(solta, (p) => { casa.longe = suave(p); });
    corpo.clipe('walk', { ritmo: 0.95 }); let parou = false;
    yield* durante(s, (p, t) => { const k = p * p * (3 - 2 * p), entra = suave(t / 0.45), sai = suave((t - s + 0.6) / 0.6), dela = virar(de.vira, rumo, entra); casa.x = de.x + dx * k; casa.z = de.z + dz * k; casa.vira = virar(dela, vira, sai); casa.alheia = max(de.alheia * (1 - p), sin(p * PI) * 0.8); if (s - t < 0.3 && !parou) { parou = true; corpo.largarPasso(); } });
    casa.andando = false;
  }
  function* paraCasa() { yield* andar(NA_FRENTE); yield* durante(0.45, (p) => { casa.longe = 1 - suave(p); casa.alheia *= 0.8; }); Object.assign(casa, NA_FRENTE); }
  /** Returns in a light hop, from wherever she is: he called. */
  function* saltar() {
    const de = { ...casa }, d = hypot(de.x, de.z); voltando = true; casa.andando = true; corpo.largar(); if (d > 0.2) nevar();
    yield* durante(0.42 + 0.3 * d, (p) => { const k = 1 - (1 - p) ** 2 * (1 + 2 * p), e = suave(p * 0.5 + k * 0.5); casa.x = de.x * (1 - e); casa.z = de.z * (1 - e); casa.y = de.y * (1 - suave(p * d * 1.8 + p * 0.6)) + 0.05 * sin(p * PI) * min(1, d * 2); casa.vira = virar(de.vira, 0, suave(p * 1.15)); casa.alheia = de.alheia * (1 - suave(p * 2)); casa.longe = de.longe * (1 - suave((p - 0.55) / 0.45)); });
    Object.assign(casa, NA_FRENTE); voltando = false;
  }

  const lugarDeSentar = (vira) => ({ x: (vira < 0 ? BANCO.x + 0.11 : BANCO.x) + SENTA.atras * sin(vira), z: BANCO.z + SENTA.atras * cos(vira), vira });
  function* sentar(vira, clipe) {
    yield* andar(lugarDeSentar(vira)); const alto = BANCO.y + enquadre().dy - SENTA.alto; corpo.clipe('sit_down', {}); casa.andando = true; let posto = false;
    yield* durante(2.2, (p, t) => { casa.y = alto * suave((t - 0.35) / 0.8); if (t > 1.65 && !posto) { posto = true; corpo.clipe(clipe, {}); } }); casa.andando = false;
  }
  function* levantar() { const de = casa.y; corpo.clipe('stand_up', {}); casa.andando = true; yield* durante(1.65, (p, t) => { casa.y = de * (1 - suave((t - 0.45) / 0.75)); casa.alheia *= 0.96; }); casa.andando = false; }
  /** The gaze stays on the scene: at the window, in the book, in what she holds. */
  const mergulhar = (para) => durante(0.7, (p) => { casa.alheia += (para - casa.alheia) * p; });

  /** A real object in her hands, until `soltar`. */
  function segurar(grupo, onde) { naMao = { grupo, onde, cresce: 0 }; grupo.scale.setScalar(0.001); cena.add(grupo); }
  function soltar() { if (!naMao) return; cena.remove(naMao.grupo); desfazer(naMao.grupo); naMao = undefined; }
  function acompanhar(dt) { if (!naMao) return; naMao.cresce = min(1, naMao.cresce + dt / 0.45); const k = naMao.cresce; naMao.grupo.scale.setScalar(max(0.001, k < 1 ? suave(k) * (1 + 0.25 * sin(k * PI)) : 1)); naMao.onde(naMao.grupo); }
  const entreAsMaos = (g) => { osso('leftHand').getWorldPosition(ponto); osso('rightHand').getWorldPosition(outro); g.position.copy(ponto.add(outro).multiplyScalar(0.5)); g.position.y += 0.02; g.position.addScaledVector(outro.set(sin(casa.vira), 0, cos(casa.vira)), 0.07); g.rotation.y = casa.vira; };
  const noLugar = ({ em: [x, y, z] }, dx = 0, dy = 0, dz = 0) => new Vector3(x + dx, y + dy + enquadre().dy, z + dz);

  const FAZ = {
    *janela() {
      yield* andar(JANELA); corpo.largar(); yield* mergulhar(1); const toca = random() < 0.5; if (toca) { corpo.alcancar(ate('right', 0.9, 3.4, ABERTA, { olha: -3 }), () => outro.set(-0.6, 1.33 + enquadre().dy, -0.92)); yield* durante(4.4); }
      yield* durante(9 + random() * 16);
    },
    *sentar() { yield* sentar(random() < 0.5 ? 0.35 : -0.6, SENTADA[Math.floor(random() * 2)]); for (let i = 2 + Math.floor(random() * 2); i > 0; i -= 1) { yield* durante(16 + random() * 16); corpo.clipe(SENTADA[Math.floor(random() * SENTADA.length)], {}); } yield* durante(14); yield* levantar(); },
    *ler() { yield* sentar(0.4, 'sit_read'); yield* mergulhar(0.6); yield* durante(50 + random() * 60); yield* levantar(); },
    *dormir() { yield* sentar(0.3, 'sit_idle'); yield* durante(5); corpo.clipe('sleep', {}); yield* mergulhar(1); yield* durante(6 * MINUTO + random() * 6 * MINUTO); yield* levantar(); },
    *mexer() {
      const { postos } = quarto, item = postos[Math.floor(random() * postos.length)]; if (!item) return;
      const canto = paraMexer(item.em); yield* andar(canto); corpo.largar(); yield* mergulhar(1); corpo.alcancar(ate(canto.mao, 0.85, 2.1, ABERTA, { olha: -4, tomba: 3 }), () => noLugar(item, 0, 0.06, 0.05)); yield* durante(0.95); quarto.brilhar(item.em); yield* durante(4.5 + random() * 4);
    },
    *regar() {
      const planta = quarto.postos.find(({ kind }) => kind === 'planta'); if (!planta) return;
      const canto = paraMexer(planta.em), lado = canto.vira < 0 ? 1 : -1; yield* andar({ ...canto, x: canto.x + 0.05 * lado }); corpo.largar(); yield* mergulhar(1); regou = relogio;
      // The hand stops above and before the plant; the spout points at it and the drops fall from there.
      const agua = juntar(regador()), gotas = new Group(), alvo = noLugar(planta, 0.16 * lado, 0.225, 0.06); for (let i = 0; i < 7; i += 1) { const g = juntar([gota()]); g.fase = i / 7; gotas.add(g); }
      let inclina = 0; agua.rotation.order = 'YXZ'; segurar(agua, (g) => { osso(`${canto.mao}Hand`).getWorldPosition(g.position); g.position.y -= 0.035; g.position.x -= 0.05 * lado; g.rotation.set(0.95 * inclina, -PI / 2 * lado, 0); }); cena.add(gotas); gotas.visible = false;
      try {
        corpo.alcancar(ate(canto.mao, 0.9, 4.1, GARRA, { olha: 7, tomba: 2 }), () => alvo); yield* durante(1);
        yield* durante(3, (p, t) => {
          inclina = suave(t / 0.5) * (1 - suave((t - 2.5) / 0.5)); gotas.visible = inclina > 0.6; const [bx, by, bz] = [agua.position.x - 0.105 * lado, agua.position.y - 0.055, agua.position.z];
          for (const g of gotas.children) { const q = (t * 1.9 + g.fase) % 1; g.position.set(bx - 0.03 * lado * q + 0.012 * sin(g.fase * 40), by - 0.16 * q * q - 0.01, bz + 0.012 * cos(g.fase * 30)); g.scale.setScalar(1 - 0.5 * q); }
        });
        quarto.brilhar(planta.em);
      } finally { cena.remove(gotas); for (const g of gotas.children) desfazer(g); soltar(); }
      yield* durante(1.2);
    },
    /** The new memory: appears in her hands, she looks at it, carries it to the place and sets it down. */
    *guardar(item) {
      const canto = paraMexer(item.em), grupo = quarto.solta(item);
      try {
        yield* durante(0.3, (p) => { casa.longe = max(casa.longe, suave(p)); }); corpo.alcancar(LEVAR); yield* durante(0.35); segurar(grupo, entreAsMaos); nevar(); yield* durante(1.7);
        yield* andar(canto); const mao = osso(`${canto.mao}Hand`), alvo = noLugar(item); corpo.largar(); corpo.alcancar(ate(canto.mao, 0.75, 1.5, CONCHA, { olha: -2, tomba: 3 }), () => outro.copy(alvo).add(ponto.set(0, 0.045, 0.06)));
        const de = grupo.position.clone(), vira = grupo.rotation.y; let k = 0; naMao.onde = (g) => { mao.getWorldPosition(ponto); ponto.y += 0.03; g.position.lerpVectors(de, ponto, suave(k * 2.2)).lerp(alvo, suave((k - 0.6) / 0.4)); g.rotation.y = virar(vira, item.giro, suave(k * 1.1)); };
        yield* durante(1.05, (p) => { k = p; }); yield; guardar(item); yield* durante(0.8); yield* mergulhar(1); yield* durante(1.6); corpo.largar();
      } finally { guardar(item); setTimeout(soltarDepois(grupo), 900); }
    },
  };
  /** The room photo takes a moment to bring the memory: until then, the real one stays in place. */
  function soltarDepois(grupo) { return () => { if (naMao?.grupo === grupo) soltar(); }; }
  function guardar(item) { if (!fila.includes(item)) return; fila.splice(fila.indexOf(item), 1); if (naMao) { const g = naMao.grupo, alvo = noLugar(item), de = g.position.clone(); let t = 0; naMao.onde = () => { t = min(1, t + 0.06); g.position.lerpVectors(de, alvo, suave(t)); g.rotation.y = item.giro; }; } quarto.brilhar(item.em); guardada(item); }

  function escolher() {
    const { humor, trabalhando } = situacao(), hora = new Date().getHours(), noite = hora >= 23 || hora < 6, tem = quarto.postos.length > 0, planta = quarto.postos.some(({ kind }) => kind === 'planta'), sede = planta && relogio - regou > REGA;
    const pesos = trabalhando ? { janela: 2, mexer: tem ? 2 : 0, regar: sede ? 3 : 0 } : { janela: noite ? 1.5 : 3, sentar: humor === 'empolgada' ? 1 : 3, ler: 2, mexer: tem ? 2 : 0, regar: sede ? 3 : 0, dormir: humor === 'sonolenta' ? 7 : noite ? 6 : 0 };
    const lista = Object.entries(pesos).map(([n, p]) => [n, n === anterior ? p * 0.15 : p]); let r = random() * lista.reduce((s, [, p]) => s + p, 0); return lista.find(([, p]) => (r -= p) <= 0)?.[0] ?? 'janela';
  }
  function* passeio(nome, ...mais) { yield* FAZ[nome](...mais); corpo.largar(); yield* paraCasa(); }
  const parar = () => { rotina?.return(); rotina = undefined; };
  const descanso = () => { const [a, b] = situacao().trabalhando ? PAUSA_TRABALHO : PAUSA; return a + random() * (b - a); };

  return {
    get longe() { return longe; },
    /** What she holds goes along, after the frame's body is ready. */
    acompanhar,
    /** Already starts a round, to the bench: `janela`, `sentar`, `ler`, `mexer`, `regar` or `dormir`. */
    ir(nome) { parar(); anterior = nome; rotina = passeio(nome); rotina.next(); },
    chegou(item) { fila.push(item); },
    chamar() { proxima = max(proxima, 20); if ((!casa.longe && !rotina) || voltando) return; parar(); rotina = saltar(); rotina.next(); },
    /** She went to the work area: on return, she is in front. */
    largar() { parar(); voltando = false; foi = relogio; for (const item of [...fila]) guardar(item); soltar(); },
    mover(dt, agora) {
      relogio = agora; quarto.mover(agora, calmo()); if (foi !== undefined && agora - foi > 0.62) { foi = undefined; Object.assign(casa, NA_FRENTE); }
      if (calmo()) { if (rotina) parar(); for (const item of [...fila]) guardar(item); soltar(); Object.assign(casa, NA_FRENTE); if (longe) aoSair(longe = false); return casa; }
      if (rotina) { if (rotina.next(dt).done) { rotina = undefined; proxima = descanso(); } } else if (foi === undefined && livre()) {
        if (fila.length) { rotina = passeio('guardar', fila[0]); rotina.next(); } else if ((proxima -= dt) < 0) { anterior = escolher(); rotina = passeio(anterior); rotina.next(); }
      }
      if ((casa.longe > 0.5) !== longe) { longe = !longe; aoSair(longe); }
      const [cor, claro] = quarto.luz(); banhar(cor, 0.1 + (casa.longe ? 0.38 * min(1, hypot(casa.x, casa.z)) : 0) * (1.2 - 0.4 * claro)); return casa;
    },
  };
}
