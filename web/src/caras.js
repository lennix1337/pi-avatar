// The drawn faces that take the place of her own for a second (`scripts/toon.mjs` draws them), with the rules of the pet (`blood-pet/rika/toon.blood`):
// they are worth something only while they are rare.
const NOMES = ['Squee', 'Shock', 'Dizzy', 'Starry', 'Rage', 'Sob', 'Blank', 'Feral', 'Cat'];
const DO_HUMOR = { happy: 'Squee', excited: 'Starry', surprised: 'Shock', angry: 'Rage', sad: 'Sob', bored: 'Blank', confused: 'Dizzy', smug: 'Cat', teasing: 'Cat' };
/** Seconds between two of them, before the same one comes again, and how often a feeling brings one when one may come. */
const DESCANSO = 240, MESMA = 1200, CHANCE = 0.35, SOMBRA = { Shock: 1, Rage: 0.6 };

/** `cena`: the model. An older one has none of them, and then this does nothing. */
export function criarCaras(cena, sorte = Math.random) {
  const alvos = {}, desde = Object.fromEntries(NOMES.map((n) => [n, MESMA]));
  cena.traverse((o) => { for (const [nome, i] of Object.entries(o.morphTargetDictionary ?? {})) { const n = nome.match(/TON_(\w+)$/)?.[1]; if (n) (alvos[n] ??= []).push([o, i]); } });
  let atual = null, t = 0, dura = 0, descanso = DESCANSO / 2;
  const por = (nome, peso) => { for (const [malha, i] of alvos[nome]) malha.morphTargetInfluences[i] = peso; };
  const mostrar = (nome, segundos = 1.3 + 0.7 * sorte()) => { if (!alvos[nome]) return; if (atual) por(atual, 0); atual = nome; t = descanso = desde[nome] = 0; dura = segundos; };
  return {
    mostrar,
    /** A feeling came over her. */
    humor(nome) { const cara = DO_HUMOR[nome]; if (cara && descanso >= DESCANSO && desde[cara] >= MESMA && sorte() < CHANCE) mostrar(cara); },
    /** He did something to her that may bring it; `chance`: how often. */
    talvez(nome, chance) { if (descanso >= 45 && desde[nome] >= MESMA / 4 && sorte() < chance) mostrar(nome); },
    /** The one she wears now, with how dark her forehead is and how far her head goes back and shakes, or null. */
    mover(dt) {
      descanso += dt; for (const n of NOMES) desde[n] += dt;
      if (!atual) return null;
      if ((t += dt) >= dura) { por(atual, 0); atual = null; return null; }
      por(atual, 1 + 0.10 * Math.exp(-t * 13) * Math.cos(t * 34));
      return { sombra: SOMBRA[atual] ?? 0, recuo: 0.11 * Math.exp(-t * 7) * Math.sin(t * 21), treme: atual === 'Rage' || atual === 'Feral' ? 0.014 * Math.sin(t * 74) : atual === 'Sob' ? 0.010 * Math.sin(t * 40) : 0 };
    },
  };
}
