// The strong faces she makes for a second (`toons` in `poses.json`), with the rules of the pet (`blood-pet/rika/toon.blood`): they are worth something only
// while they are rare.
import poses from '../../poses.json';

const DO_HUMOR = { happy: 'squee', excited: 'starry', surprised: 'shock', angry: 'rage', sad: 'sob', bored: 'blank', confused: 'dizzy', smug: 'cat', teasing: 'cat' };
/** Seconds between two of them, before the same one comes again, and how often a feeling brings one when one may come. */
const DESCANSO = 240, MESMA = 1200, CHANCE = 0.35;
/** The shapes they use. A model without the last ones cannot make them. */
export const FORTES = [...new Set(Object.values(poses.toons).flatMap((c) => Object.keys(c.shapes)))];

export function criarCaras(sorte = Math.random) {
  const nomes = Object.keys(poses.toons), desde = Object.fromEntries(nomes.map((n) => [n, MESMA]));
  let atual = null, t = 0, dura = 0, descanso = DESCANSO / 2;
  const mostrar = (nome, segundos = 1.3 + 0.7 * sorte()) => { if (!poses.toons[nome]) return; atual = nome; t = descanso = desde[nome] = 0; dura = segundos; };
  return {
    mostrar,
    /** A feeling came over her. */
    humor(nome) { const cara = DO_HUMOR[nome]; if (cara && descanso >= DESCANSO && desde[cara] >= MESMA && sorte() < CHANCE) mostrar(cara); },
    /** He did something to her that may bring it; `chance`: how often. */
    talvez(nome, chance) { if (descanso >= 45 && desde[nome] >= MESMA / 4 && sorte() < chance) mostrar(nome); },
    /** The one she makes now, how far it is out and how her head goes with it, or null. */
    mover(dt) {
      descanso += dt; for (const n of nomes) desde[n] += dt;
      if (!atual) return null;
      if ((t += dt) >= dura) { atual = null; return null; }
      const treme = { rage: [0.014, 74], feral: [0.014, 74], sob: [0.010, 40] }[atual] ?? [0, 0];
      return { cara: poses.toons[atual], quanto: 1 + 0.10 * Math.exp(-t * 13) * Math.cos(t * 34), recuo: 0.11 * Math.exp(-t * 7) * Math.sin(t * 21), treme: treme[0] * Math.sin(t * treme[1]) };
    },
  };
}
