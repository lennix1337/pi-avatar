import poses from '../../poses.json';

const { sin, exp, max, min, PI } = Math, NADA = { expr: [0, 0, 0, 0, 0], shapes: {}, lids: 0, blush: 0, gloom: 0, head: [0, 0, 0], chest_pitch: 0 };
/** Traits that only make sense as integers: at half strength, the eye looks broken and the mouth opens for no reason. */
const SO_INTEIRO = /^EYE_(?:Joy|Spread)|^MTH_Surprised/;
/** How much the body follows the voice in each emotion. */
const VIVEZA = { excited: 1.6, happy: 1.25, teasing: 1.2, surprised: 1.2, angry: 1.15, smug: 0.9, confused: 0.9, embarrassed: 0.7, relaxed: 0.6, bored: 0.45, sad: 0.4, serious: 0.35 };
/** What remains of an emotion when speech ends, and how many seconds it takes to fade. */
const SOBRA = 0.5, SOBRA_S = 11;
const ACENO_S = 0.52;

const parte = (nome, k) => { const e = { ...NADA, ...poses.emotions[nome] }; return { expr: e.expr.map((v) => v * k), lids: e.lids * k, blush: e.blush * k, gloom: e.gloom * k, head: e.head.map((v) => v * k), chest_pitch: e.chest_pitch * k, shapes: Object.fromEntries(Object.entries(e.shapes).filter(([t]) => !SO_INTEIRO.test(t)).map(([t, v]) => [t, v * k])) }; };
const juntar = (a, b) => ({ expr: a.expr.map((v, i) => v + b.expr[i]), lids: a.lids + b.lids, blush: a.blush + b.blush, gloom: a.gloom + b.gloom, head: a.head.map((v, i) => v + b.head[i]), chest_pitch: a.chest_pitch + b.chest_pitch, shapes: Object.fromEntries([...new Set([...Object.keys(a.shapes), ...Object.keys(b.shapes)])].map((t) => [t, (a.shapes[t] ?? 0) + (b.shapes[t] ?? 0)])) });

/**
 * What she feels beyond the sentence: the emotion left after speech, the day's mood, the nod of someone listening, and the sway of someone talking.
 * Times are in seconds, on the caller's clock.
 */
export function criarPresenca() {
  let nome = 'neutral', sobra = ['neutral', -Infinity], animo = ['neutral', 0], aceno = [-9, 0], falou = 0, calado = 0, acenou = -9, balanco = 0;
  return {
    get viveza() { return VIVEZA[nome] ?? 0.8; },
    humor(novo, t) { if (novo === nome) return; if (novo === 'neutral') sobra = [nome, t]; nome = novo; },
    animo(qual, forca) { animo = [qual, forca]; },
    /** The face at the current instant. */
    feicao(t) {
      if (nome !== 'neutral') return { ...NADA, ...poses.emotions[nome] };
      const k = sobra[0] === 'neutral' ? 0 : SOBRA * exp((sobra[1] - t) / SOBRA_S);
      return juntar(parte(sobra[0], k), parte(animo[0], animo[1] * (1 - k / SOBRA)));
    },
    acenar(t, forca = 1) { aceno = [t, forca]; },
    /** The strength of his voice, from 0 to 1: in the pause after a sentence, she nods to show she is following along. */
    escutar(nivel, dt, t) {
      if (nivel > 0.12) { falou += dt; calado = 0; return; }
      calado += dt;
      if (falou > 0.9 && calado > 0.22 && t - acenou > 2.4) { acenou = t; falou = 0; aceno = [t, 0.6]; }
      if (calado > 1.2) falou = 0;
    },
    /** How much to add to the head and chest, in radians. */
    corpo(t, dt, falando) {
      balanco += ((falando ? this.viveza : 0) - balanco) * (1 - exp(-dt * 3));
      const p = (t - aceno[0]) / ACENO_S, desce = aceno[1] * 0.13 * (p < 1 ? sin(p * PI) : p < 1.8 ? 0.4 * sin((p - 1) / 0.8 * PI) : 0);
      const lento = sin(t * 1.35) * 0.6 + sin(t * 2.17 + 1.3) * 0.4, outro = sin(t * 1.02 + 4) * 0.55 + sin(t * 1.83) * 0.45;
      return { x: desce, y: balanco * 0.05 * outro, z: balanco * 0.042 * lento, peito: balanco * 0.028 * outro, tomba: balanco * 0.016 * lento };
    },
  };
}

/** A spring with a little overshoot: the expression arrives quickly, passes the point by a tiny amount, and settles. */
export function mola(estado, alvo, dt, ritmo = 15, freio = 0.68) {
  estado.v += (ritmo * ritmo * (alvo - estado.x) - 2 * freio * ritmo * estado.v) * dt; estado.x = max(0, min(1.6, estado.x + estado.v * dt));
  return estado.x;
}
