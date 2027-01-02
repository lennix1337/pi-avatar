const { random } = Math, MINUTO = 60_000;
/** The latest movements kept from repeating, and the pause between two that nobody requested. */
const LEMBRA = 6, RESPIRO = 20_000;
/** The emotion each mood settles into; the same `resting` table as in the pet. */
const DESCANSO = { calma: 'neutral', alegre: 'happy', empolgada: 'excited', carinhosa: 'relaxed', sonolenta: 'relaxed', manhosa: 'embarrassed', chateada: 'sad', brava: 'angry' };
const PASSOS = ['work', 'read', 'look', 'write', 'test', 'ship'], URGENTE = new Set(['sale', 'broke', 'decide', 'poke', 'poke_again']);

/**
 * What she does without the brain commanding: reacts to what changes at work, to his touch, to the late night, and to silence.
 * `momentos()` returns moments.json; `sabe(nome)` says whether this body has the movement; `quem()`, the character, which may have its own list (`poke@carmim`); `ocupada()`, whether she is in a conversation or a gesture.
 */
export function criarVida({ momentos, quem, sabe, ocupada, fazer }) {
  const agora = () => performance.now(), feitos = [], sabido = {};
  let marca = { nome: 'happy', quando: -Infinity };
  let humor, ultimo = -RESPIRO, contato = agora(), longe = contato, proxima = agora() + (3 + 3 * random()) * MINUTO, toques = 0, toque = 0, espera = [];

  function acontecer(momento) {
    const todos = momentos(), lista = (todos[`${momento}@${quem()}`] ?? todos[momento] ?? []).filter(sabe), novos = lista.filter((n) => !feitos.includes(n)), nome = (novos.length ? novos : lista)[Math.floor(random() * (novos.length || lista.length))];
    if (!nome) return undefined;
    ultimo = agora(); feitos.push(nome); if (feitos.length > LEMBRA) feitos.shift();
    fazer(nome); return nome;
  }
  /** Keeps for a few seconds what happened while she was speaking or doing something else. */
  const contar = (momento) => { espera = [...espera.filter((e) => e.momento !== momento), { momento, ate: agora() + (URGENTE.has(momento) ? 30_000 : 8000) }].sort((a, b) => URGENTE.has(b.momento) - URGENTE.has(a.momento)); passar(); };
  function passar() {
    const t = agora(); espera = espera.filter((e) => e.ate > t);
    if (ocupada()) return;
    if (espera.length) { if (URGENTE.has(espera[0].momento) || t - ultimo > RESPIRO) acontecer(espera.shift().momento); return; }
    if (t < proxima || t - ultimo < RESPIRO) return;
    proxima = t + (4 + 4 * random()) * MINUTO;
    const hora = new Date().getHours(), sozinha = t - contato > 6 * MINUTO;
    if (sabido.estado === 'trabalhando') acontecer(PASSOS[sabido.gesto] ?? 'work');
    else if (sabido.estado === 'esperando') acontecer('waiting');
    else if (hora >= 23 || hora < 6) acontecer('late');
    else if (sozinha) acontecer('alone');
  }

  /** The background mood and its strength: the latest news carries weight for a few minutes; with no news, the hour and loneliness count. */
  function animo() {
    const t = agora(), idade = t - marca.quando, hora = new Date().getHours();
    if (sabido.falhas > 0 || sabido.estado === 'sem-sinal') return ['serious', 0.35];
    if (humor) return humor;
    if (idade < 8 * MINUTO) return [marca.nome, 0.5 * (1 - idade / (8 * MINUTO))];
    if (hora >= 23 || hora < 6) return ['relaxed', 0.45];
    if (t - contato > 10 * MINUTO) return ['bored', 0.4];
    return ['happy', 0.18];
  }

  return {
    acontecer, passar, animo,
    /** The hours-long mood, stored by the brain and valid for both bodies. */
    humor(nome, nivel = 0.5) { if (DESCANSO[nome]) humor = [DESCANSO[nome], 0.18 + 0.3 * nivel]; },
    /** He moved the mouse, typed, or spoke. */
    presente() { contato = agora(); },
    /** The tab came back into view. */
    voltou() { if (agora() - longe > 5 * MINUTO) contar('back'); contato = agora(); },
    saiu() { longe = agora(); },
    /** Several touches in a row tire her. */
    tocada() { const t = agora(); toques = t - toque < 6000 ? toques + 1 : 1; toque = contato = t; if (toques < 5 || toques % 3 === 0) acontecer(toques > 3 ? 'poke_again' : 'poke'); },
    /** Work numbers and states; the first reading is only stored. */
    fatos(lidos) {
      // Without signal, the team and numbers come empty: that is not news.
      const novos = lidos.estado === 'sem-sinal' ? { estado: lidos.estado } : Object.fromEntries(Object.entries(lidos).filter(([, v]) => v !== undefined)), antes = { ...sabido }; Object.assign(sabido, novos);
      const subiu = (c) => antes[c] !== undefined && novos[c] > antes[c], desceu = (c) => novos[c] !== undefined && novos[c] < antes[c], virou = (estado) => antes.estado && antes.estado !== estado && novos.estado === estado;
      const sente = (nome) => { marca = { nome, quando: agora() }; };
      if (subiu('vendas')) { contar('sale'); sente('excited'); }
      if (subiu('falhas') || virou('sem-sinal')) contar('broke'); else if (desceu('falhas') || (antes.estado === 'sem-sinal' && novos.estado && novos.estado !== 'sem-sinal')) contar('fixed');
      if (subiu('espera')) contar('decide');
      if (subiu('prontos') || desceu('equipe')) { contar('done'); sente('smug'); }
      if (virou('trabalhando') && antes.estado === 'livre') contar('start');
      if (virou('livre') && antes.estado === 'trabalhando') contar('finish');
    },
  };
}
