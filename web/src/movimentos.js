import { createVRMAnimationClip } from '@pixiv/three-vrm-animation';
import { AnimationClip, AnimationMixer, Interpolant } from 'three';

const { random, min, max } = Math;
const suave = (p) => p * p * p * (p * (p * 6 - 15) + 10);
const PARTES = { pernas: /^hips$|Leg|Foot|Toes/, tronco: /^(spine|chest|upperChest|neck|head)$/, esquerdo: /^left(Shoulder|UpperArm|LowerArm|Hand|Thumb|Index|Middle|Ring|Little)/, direito: /^right(Shoulder|UpperArm|LowerArm|Hand|Thumb|Index|Middle|Ring|Little)/ };
/** A one-hand gesture does not bring the other arm along: it stays where it was. */
const BRACO = ['esquerdo', 'direito'];
/** The clips have 30 frames per second: connected with straight lines, her speed changes in steps. Here one curve passes through all of them, as in the pet's `Clip.at`. */
const QUADROS = 30;
class Curva extends Interpolant {
  interpolate_(i, t0, t, t1) {
    const { sampleValues: v, valueSize: n, resultBuffer: sai, parameterPositions: tempos } = this, fim = tempos.length - 1, k = (t - t0) / (t1 - t0), k2 = k * k, k3 = k2 * k, a = (i - 1) * n, b = i * n;
    const antes = (i > 1 ? i - 2 : this.laco ? fim - 1 : 0) * n, depois = (i < fim ? i + 1 : this.laco ? 1 : fim) * n;
    let [p, q, r, s] = [(2 * k2 - k - k3) / 2, (3 * k3 - 5 * k2 + 2) / 2, (4 * k2 - 3 * k3 + k) / 2, (k3 - k2) / 2];
    if (n === 4) { const lado = (o) => (v[a] * v[o] + v[a + 1] * v[o + 1] + v[a + 2] * v[o + 2] + v[a + 3] * v[o + 3] < 0 ? -1 : 1); p *= lado(antes); r *= lado(b); s *= lado(depois); }
    for (let c = 0; c < n; c += 1) sai[c] = v[antes + c] * p + v[a + c] * q + v[b + c] * r + v[depois + c] * s;
    if (n === 4) { const tamanho = Math.hypot(sai[0], sai[1], sai[2], sai[3]) || 1; for (let c = 0; c < 4; c += 1) sai[c] /= tamanho; }
    return sai;
  }
}
function curvar(faixa, duracao, laco) {
  const n = max(2, Math.round(duracao * QUADROS) + 1), tempos = new Float32Array(n), tamanho = faixa.getValueSize(), valores = new Float32Array(n * tamanho), reta = faixa.createInterpolant();
  for (let i = 0; i < n; i += 1) { tempos[i] = (i * duracao) / (n - 1); valores.set(reta.evaluate(tempos[i]), i * tamanho); }
  const nova = new faixa.constructor(faixa.name, tempos, valores); nova.createInterpolant = (sai) => Object.assign(new Curva(nova.times, nova.values, tamanho, sai), { laco });
  return nova;
}
const VARIA = [8, 20], REPOUSO = 'idle';
/** Entering over arms already moving, or releasing the orb, takes more time than leaving rest. */
const TROCA = 0.42;
/** Orb play draws attention: at least this much time, in seconds, passes between two plays. */
const BRINCA = 50;
/** Limit for animations kept in memory: prevents endless growth during the session. */
const LIMITE = 48;

/** Essential conversation clips to preload at opening: listen, think, and up to two neutral lines. */
export function escolherBase(catalogo) {
  const base = ['listen', 'think'].filter((n) => Boolean(catalogo?.[n]));
  const falas = Object.keys(catalogo ?? {})
    .filter((n) => catalogo[n]?.kind === 'talk' && Array.isArray(catalogo[n].emotions) && catalogo[n].emotions.includes('neutral'))
    .slice(0, 2);
  return [...new Set([...base, ...falas])];
}

/** Downloads requested clips with limited concurrency, ignoring isolated failures so opening does not stall. */
export async function precarregar(nomes, trazer, limite = 3) {
  let i = 0;
  const correr = async () => {
    while (i < nomes.length) {
      const nome = nomes[i++];
      try { await trazer(nome); } catch {}
    }
  };
  await Promise.all(Array.from({ length: min(limite, nomes.length) }, correr));
}

/**
 * Animation layer: a stack of clips over the idle, each entering and leaving with its own weight.
 * Legs, torso, and each arm are weighted separately: what a clip does not animate continues with what is underneath it.
 * `baixar(nome)` returns the VRMA animation; `catalogo()` returns index.json, or `{}` until it arrives; `comOrbe()` says whether she is holding the orb.
 */
export function criarMovimentos({ baixar, catalogo, comOrbe }) {
  const guardados = new Map();
  let vrm, mixer, prontos = new Map(), pilha = [], humor = 'neutral', descanso = 'neutral', postura, proxima = 12, brincou = 0, ultima, pedido = 0;
  const enxugar = (manter) => {
    while (guardados.size > LIMITE) {
      let antigo;
      for (const chave of guardados.keys()) {
        if (chave !== REPOUSO && chave !== manter && !pilha.some((c) => c.nome === chave)) {
          antigo = chave;
          break;
        }
      }
      if (!antigo) break;
      guardados.delete(antigo);
      const pronto = prontos.get(antigo);
      if (pronto) {
        for (const [, acao] of pronto.acoes) {
          acao.stop();
          mixer?.uncacheClip(acao.getClip());
        }
        prontos.delete(antigo);
      }
    }
  };
  const trazer = (nome) => {
    if (guardados.has(nome)) {
      const promessa = guardados.get(nome);
      guardados.delete(nome);
      guardados.set(nome, promessa);
      return promessa;
    }
    let promessa;
    promessa = baixar(nome).catch((erro) => {
      if (guardados.get(nome) === promessa) guardados.delete(nome);
      throw erro;
    });
    guardados.set(nome, promessa);
    enxugar(nome);
    return promessa;
  };

  function compilar(nome, vrma, dono, alvoMixer) {
    const { tracks, duration } = createVRMAnimationClip(vrma, dono), osso = new Map(Object.keys(dono.humanoid.normalizedHumanBones).map((o) => [dono.humanoid.getNormalizedBoneNode(o)?.name, o]));
    const acoes = Object.entries(PARTES).flatMap(([parte, quais]) => {
      const deles = tracks.filter((t) => quais.test(osso.get(t.name.slice(0, t.name.lastIndexOf('.'))) ?? '')).map((t) => curvar(t, duration, Boolean(catalogo()[nome]?.loop)));
      return deles.length && !(parte === 'pernas' && catalogo()[nome]?.body === 'upper') ? [[parte, alvoMixer.clipAction(new AnimationClip(`${nome}.${parte}`, duration, deles))]] : [];
    });
    return { acoes, duration };
  }

  async function preparar(nome) {
    const dono = vrm, vrma = await trazer(nome);
    if (dono !== vrm) return undefined;
    if (!prontos.has(nome)) prontos.set(nome, compilar(nome, vrma, vrm, mixer));
    return prontos.get(nome);
  }

  /** `papel`: "postura" stays underneath and lasts while the state lasts; "gesto" covers the posture; "casa", what she does in the room, and "mao", what she carries in her hands, stay below the gestures; "acaso" yields to any of them. */
  async function por(nome, papel, { vezes, ritmo = 1, inicio = 0, segundos, ponto, toca } = {}) {
    const ficha = catalogo()[nome], ehPostura = papel === 'postura', vez = ehPostura ? 0 : (pedido += 1); if (!ficha) return;
    const clipe = await preparar(nome).catch(() => undefined);
    // While the file was downloading, the posture changed or another gesture was requested.
    if (!clipe || (ehPostura ? postura !== nome : vez !== pedido)) return;
    const mesmo = pilha.find((c) => c.nome === nome);
    if (mesmo) { if (ehPostura || papel === 'casa') { mesmo.saindo = false; mesmo.fim = vezes ? mesmo.fim : Infinity; } return; }
    for (const [, acao] of clipe.acoes) { acao.reset(); acao.timeScale = ritmo; acao.time = inicio * clipe.duration; acao.setEffectiveWeight(0).play(); }
    const entra = (pilha.length || comOrbe()) && clipe.acoes.some(([parte]) => BRACO.includes(parte)) ? max(ficha.in, TROCA) : ficha.in;
    // In the room, while sitting, the previous clip waits for the new one to arrive: between the two she would be standing.
    for (const c of pilha) if (papel === 'casa' && c.papel === papel) c.fim = min(c.fim, c.tempo + entra + c.ficha.out); else if (c.papel === 'acaso' || c.papel === papel) c.saindo = true;
    const novo = { nome, papel, ficha, clipe, entra, ritmo, inicio, p: 0, tempo: 0, fim: segundos ?? (vezes ? (vezes * clipe.duration) / ritmo : Infinity), ponto, toca }, onde = ehPostura ? pilha.findIndex((c) => c.papel === 'gesto') : -1;
    pilha.splice(onde < 0 ? pilha.length : onde, 0, novo);
  }

  const sortear = (nomes) => { const lista = nomes.map((n) => [n, (catalogo()[n].weight || 0.1) * (catalogo()[n].emotions.includes(humor === 'neutral' ? descanso : humor) ? 4 : 1) * (n === ultima ? 0 : 1)]); let r = random() * lista.reduce((s, [, p]) => s + p, 0); return lista.find(([, p]) => (r -= p) <= 0)?.[0]; };
  const orbita = (nome) => catalogo()[nome].kind === 'orb';
  const dotipo = (tipo) => Object.keys(catalogo()).filter((n) => catalogo()[n].kind === tipo);
  const adotar = (nome) => {
    if (postura === nome) return;
    postura = nome; if (nome) por(nome, 'postura', catalogo()[nome].kind === 'talk' ? { ritmo: 0.93 + random() * 0.14, inicio: random() } : {});
    else for (const c of pilha) if (c.papel === 'postura') c.saindo = true;
  };
  const conversa = () => { const doHumor = dotipo('talk').filter((n) => catalogo()[n].emotions.includes(humor)); ultima = postura; const nome = sortear(doHumor.length ? doHumor : dotipo('talk')); if (nome) adotar(nome); trocar = 7 + random() * 7; };
  let trocar = 0, falando = false;

  return {
    async vestir(nova) {
      const novoMixer = new AnimationMixer(nova.scene);
      const vrma = await trazer(REPOUSO);
      const repouso = compilar(REPOUSO, vrma, nova, novoMixer);
      for (const [, a] of repouso.acoes) a.play();
      novoMixer.update(0);
      const anterior = { vrm, mixer, prontos, pilha, postura, falando };
      vrm = nova; mixer = novoMixer; prontos = new Map([[REPOUSO, repouso]]); pilha = []; postura = undefined; falando = false;
      return () => {
        if (vrm !== nova) return;
        ({ vrm, mixer, prontos, pilha, postura, falando } = anterior);
      };
    },
    trazer,
    /** The hours-long mood: weighs in the choice of what she does while idle. */
    descansar(nome) { descanso = nome; },
    humor(nome) { if (humor === nome) return; humor = nome; if (falando) conversa(); },
    gesto(nome) { const f = catalogo()[nome]; if (f && f.kind !== 'talk' && (f.kind !== 'orb' || comOrbe())) por(nome, 'gesto', { vezes: f.loop ? 2 : 1 }); },
    /** A movement she invented (`corpolivre.js`): enters the stack as a gesture, with no clip underneath. */
    compor(livre) {
      const papel = livre.papel ?? 'gesto';
      // What was on stage only leaves when the new hands arrive: before that, they would return to the orb halfway through.
      const { ficha, segundos, chega } = livre; pedido += 1; for (const c of pilha) if (!['postura', 'casa', papel === 'gesto' ? 'mao' : ''].includes(c.papel)) { if (chega) c.fim = min(c.fim, c.tempo + chega + c.ficha.out); else c.saindo = true; }
      pilha.push({ nome: '', papel, ficha, livre, clipe: { acoes: [], duration: segundos }, entra: pilha.length || comOrbe() ? max(ficha.in, TROCA) : ficha.in, ritmo: 1, inicio: 0, p: 0, tempo: 0, fim: ficha.loop ? Infinity : segundos });
    },
    /** He spoke over it: what she invented ends with the speech. */
    interromper() { for (const c of pilha) if (c.livre) c.saindo = true; },
    /** She left: what she was doing ends. */
    largar() { for (const c of pilha) c.saindo = true; postura = undefined; falando = false; },
    /** What she does in the room (`morar.js`): lasts until `desmorar` or another home clip. */
    morar(nome, como) { por(nome, 'casa', como); },
    desmorar(so) { for (const c of pilha) if (so ? c.papel === so : c.papel === 'casa' || c.papel === 'mao') c.saindo = true; },
    /** A dance tied to the music: `ponto()` says from 0 to 1 where she is. */
    dancar(nome, compasso) { por(nome, 'gesto', compasso); },
    estado({ speaking, thinking, listening }) {
      falando = Boolean(speaking) && dotipo('talk').length > 0;
      if (falando) { if (catalogo()[postura]?.kind !== 'talk') conversa(); } else adotar(thinking && catalogo().think ? 'think' : listening && catalogo().listen ? 'listen' : undefined);
    },
    /** Advances `dt` seconds; with `parado`, only the idle remains, frozen. */
    mover(dt, parado) {
      const repouso = prontos.get(REPOUSO);
      if (parado) { for (const c of pilha) for (const [, a] of c.clipe.acoes) a.stop(); pilha = []; postura = undefined; falando = false; for (const [, a] of repouso.acoes) a.setEffectiveWeight(1); mixer.update(0); return; }
      if (falando && (trocar -= dt) < 0) conversa();
      brincou -= dt;
      if (pilha.length) proxima = VARIA[0] + random() * (VARIA[1] - VARIA[0]);
      else if ((proxima -= dt) < 0) { const nome = sortear([...dotipo('idle'), ...(comOrbe() && brincou < 0 ? dotipo('orb') : [])].filter((n) => n !== REPOUSO && !catalogo()[n].of && catalogo()[n].weight > 0)); ultima = nome; proxima = VARIA[0]; if (nome && orbita(nome)) brincou = BRINCA + random() * BRINCA; if (nome) por(nome, 'acaso', { vezes: 1 }); }
      const resta = { pernas: 1, tronco: 1, esquerdo: 1, direito: 1 };
      for (let i = pilha.length - 1; i >= 0; i -= 1) {
        const c = pilha[i]; c.tempo += dt; if (c.tempo > c.fim - c.ficha.out || (c.toca && !c.toca())) c.saindo = true;
        c.p = min(1, max(0, c.p + (c.saindo ? -dt / c.ficha.out : dt / c.entra)));
        const e = suave(c.p);
        if (c.ponto) { const t = c.ponto() * c.clipe.duration; for (const [, a] of c.clipe.acoes) { a.timeScale = 0; a.time = t; } }
        for (const [parte, acao] of c.clipe.acoes) { acao.setEffectiveWeight(e * resta[parte]); resta[parte] *= 1 - e; }
        if (c.saindo && c.p === 0) { for (const [, a] of c.clipe.acoes) a.stop(); pilha.splice(i, 1); }
      }
      for (const [parte, acao] of repouso.acoes) acao.setEffectiveWeight(resta[parte]);
      mixer.update(dt);
    },
    /** Clips on stage, from oldest to newest: name, role, weight, clip point in seconds, and its catalog record. */
    emCena: () => pilha.map(({ nome, papel, p, saindo, ficha, livre, clipe: { duration }, tempo, ritmo, inicio }) => ({ nome, papel, ficha, livre, peso: suave(p), saindo: Boolean(saindo), alcance: ficha.swings ? [ficha.swings[2], max(ficha.swings[0], ficha.swings[1])] : ficha.reach, tempo: ficha.loop ? (tempo * ritmo + inicio * duration) % duration : min(tempo * ritmo, duration) })),
  };
}
