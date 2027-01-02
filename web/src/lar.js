import { criarMorada } from './morar.js';
import { criarQuarto } from './quarto.js';

const VISTAS = 'rikaQuarto';

/**
 * Her room and her life in it, tied to the rest of the page. Keeps what the brain reported while the body had not arrived yet.
 * `livre()` says whether nothing is occupying her now.
 */
export function criarLar({ palco, tela, calmo, livre }) {
  let quarto, morada, itens, humor, roupa, casa = 'gelo', fora = palco.classList.contains('ausente'), trabalhando = false, tocou = -1e9;
  const lembrar = () => { if (itens) localStorage[VISTAS] = JSON.stringify(itens.map((i) => i.id)); };
  /** A keepsake he has not seen here yet, she puts in place in front of him; on the first visit, they are all already there. */
  function mobiliar() {
    if (!quarto || !itens) return;
    let vistas; try { vistas = JSON.parse(localStorage[VISTAS] ?? 'null'); } catch { /* broken stored value: counts as first visit */ }
    quarto.itens(itens); const novas = Array.isArray(vistas) && !fora && !calmo() ? quarto.postos.filter((i) => !vistas.includes(i.id)).slice(-2) : [];
    for (const item of novas) if (quarto.esconder(item.id)) morada.chegou(item);
    if (!novas.length) lembrar(); quarto.conferir();
  }
  const contar = (m) => { if (m.t === 'mood') humor = m.name; else roupa = m.name; quarto?.tingir({ humor, roupa }); };
  const recebe = { room: (m) => { itens = Array.isArray(m.items) ? m.items : []; mobiliar(); }, mood: contar, outfit: contar, board: (m) => { trabalhando = m.state === 'trabalhando'; }, home: ({ you }) => { if (fora !== you) return; fora = !you; quarto?.ausente(fora); } };
  palco.addEventListener('fatos', ({ detail }) => { trabalhando = detail.estado === 'trabalhando'; });
  return {
    receber: (m) => recebe[m.t]?.(m),
    /** She became another one: `gelo` or `sangue` says whose house it is. */
    casa(qual) { casa = qual; quarto?.casa(qual); if (itens) mobiliar(); },
    /** Tears down the room and routine before recreating the body. */
    sair() {
      morada?.largar();
      quarto?.destruir();
      morada = undefined;
      quarto = undefined;
    },
    /** The body arrived: the room appears behind it. */
    entrar(corpo) {
      if (quarto || morada) { morada?.largar(); quarto?.destruir(); morada = undefined; quarto = undefined; }
      const anel = palco.querySelector('.anel'); quarto = criarQuarto({ palco, tela, calmo, ...corpo.mundo }); quarto.casa(casa);
      morada = criarMorada({ corpo, quarto, calmo, situacao: () => ({ humor, trabalhando }), livre: () => livre() && !fora && !document.hidden && palco.clientWidth >= 150 && performance.now() - tocou > 8000, guardada: (item) => { quarto.mostrar(item.id); lembrar(); }, aoSair: (longe) => { if (anel) Object.assign(anel.style, { zIndex: longe ? 1 : '', pointerEvents: longe ? 'none' : '', filter: longe ? 'drop-shadow(0 0 2px #04111c) drop-shadow(0 0 4px #04111c)' : '' }); } });
      corpo.morar(morada); quarto.tingir({ humor, roupa }); if (fora) quarto.ausente(true); mobiliar(); quarto.conferir();
    },
    /** The cursor or finger at `x`, `y` on her canvas (-1 to 1): the keepsake that is there. With it over her, she does not leave the front. */
    apontar(x, y) { const quem = quarto?.apontar(x, y); if (!quem && !morada?.longe) tocou = performance.now(); return quem; },
    /** Read-only list of keepsakes visible in the room. */
    listar() { return quarto?.listar() ?? []; },
    /** For the workbench. */
    get morada() { return morada; },
  };
}
