import { criarMorada } from './morar.js';
import { criarQuarto } from './quarto.js';

const VISTAS = 'rikaQuarto';

/**
 * O quarto e a vida dela nele, ligados ao resto da página. Guarda o que o cérebro contou enquanto o corpo ainda não chegou.
 * `livre()` diz se nada a ocupa agora.
 */
export function criarLar({ palco, tela, calmo, livre }) {
  let quarto, morada, itens, humor, roupa, casa = 'gelo', fora = palco.classList.contains('ausente'), trabalhando = false, tocou = -1e9;
  const lembrar = () => { if (itens) localStorage[VISTAS] = JSON.stringify(itens.map((i) => i.id)); };
  /** Lembrança que ele ainda não viu aqui, ela põe no lugar na frente dele; na primeira visita, todas já estão lá. */
  function mobiliar() {
    if (!quarto || !itens) return;
    let vistas; try { vistas = JSON.parse(localStorage[VISTAS] ?? 'null'); } catch { /* guardado torto: vale como primeira visita */ }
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
    /** O corpo chegou: o quarto aparece atrás dele. */
    entrar(corpo) {
      const anel = palco.querySelector('.anel'); quarto = criarQuarto({ palco, tela, calmo, ...corpo.mundo }); quarto.casa(casa);
      morada = criarMorada({ corpo, quarto, calmo, situacao: () => ({ humor, trabalhando }), livre: () => livre() && !fora && !document.hidden && palco.clientWidth >= 150 && performance.now() - tocou > 8000, guardada: (item) => { quarto.mostrar(item.id); lembrar(); }, aoSair: (longe) => { if (anel) Object.assign(anel.style, { zIndex: longe ? 1 : '', pointerEvents: longe ? 'none' : '', filter: longe ? 'drop-shadow(0 0 2px #04111c) drop-shadow(0 0 4px #04111c)' : '' }); } });
      corpo.morar(morada); quarto.tingir({ humor, roupa }); if (fora) quarto.ausente(true); mobiliar(); quarto.conferir();
    },
    /** O cursor ou o dedo em `x`, `y` da tela dela (de -1 a 1): a lembrança que está ali. Com ele em cima dela, ela não sai da frente. */
    apontar(x, y) { const quem = quarto?.apontar(x, y); if (!quem && !morada?.longe) tocou = performance.now(); return quem; },
    /** Lista somente leitura das lembranças visíveis no quarto. */
    listar() { return quarto?.listar() ?? []; },
    /** Para a bancada. */
    get morada() { return morada; },
  };
}
