const { random } = Math, MINUTO = 60_000;
/** Os últimos movimentos que não se repetem, e o respiro entre dois que ninguém pediu. */
const LEMBRA = 6, RESPIRO = 20_000;
/** A emoção em que cada humor descansa; a mesma tabela de `resting`, no pet. */
const DESCANSO = { calma: 'neutral', alegre: 'happy', empolgada: 'excited', carinhosa: 'relaxed', sonolenta: 'relaxed', manhosa: 'embarrassed', chateada: 'sad', brava: 'angry' };
const PASSOS = ['work', 'read', 'look', 'write', 'test', 'ship'], URGENTE = new Set(['sale', 'broke', 'decide', 'poke', 'poke_again']);

/**
 * O que ela faz sem o cérebro mandar: reage ao que muda no trabalho, ao toque dele, à madrugada e ao silêncio.
 * `momentos()` devolve o moments.json; `sabe(nome)` diz se este corpo tem o movimento; `quem()`, a personagem, que pode ter a lista dela (`poke@carmim`); `ocupada()`, se ela está numa conversa ou num gesto.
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
  /** Guarda por alguns segundos o que aconteceu enquanto ela falava ou fazia outra coisa. */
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

  /** O humor de fundo, com a força dele: a última notícia pesa por alguns minutos; sem notícia, vale a hora e a solidão. */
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
    /** O humor de horas, que o cérebro guarda e vale nos dois corpos. */
    humor(nome, nivel = 0.5) { if (DESCANSO[nome]) humor = [DESCANSO[nome], 0.18 + 0.3 * nivel]; },
    /** Ele mexeu no mouse, digitou ou falou. */
    presente() { contato = agora(); },
    /** A aba voltou à vista. */
    voltou() { if (agora() - longe > 5 * MINUTO) contar('back'); contato = agora(); },
    saiu() { longe = agora(); },
    /** Vários toques seguidos cansam. */
    tocada() { const t = agora(); toques = t - toque < 6000 ? toques + 1 : 1; toque = contato = t; if (toques < 5 || toques % 3 === 0) acontecer(toques > 3 ? 'poke_again' : 'poke'); },
    /** Números e estados do trabalho; a primeira leitura só é guardada. */
    fatos(lidos) {
      // Sem sinal, a equipe e os números vêm vazios: não é notícia.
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
