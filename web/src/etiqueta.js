/** Uma linha com ponto de cor, junto do que ele aponta na tela dela; não recebe cliques. */
export function criarEtiqueta() {
  const e = document.createElement('p'), ponto = document.createElement('i'), texto = document.createElement('span'); e.append(ponto, texto);
  Object.assign(e.style, { position: 'fixed', margin: 0, display: 'none', alignItems: 'center', gap: '7px', padding: '4px 11px', borderRadius: '99px', background: '#fcfcfff2', color: '#171c26', font: '600 12px/1.4 system-ui, sans-serif', maxWidth: '280px', pointerEvents: 'none', zIndex: 2147483000, translate: '-50% -100%' });
  Object.assign(ponto.style, { flex: 'none', width: '7px', height: '7px', borderRadius: '99px' }); Object.assign(texto.style, { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }); document.body.append(e);
  return {
    /** `quem`: `{ texto, cor, x, y }`, com o lugar de -1 a 1 em `r`, o retângulo da tela; nada esconde. */
    mostrar(quem, r) {
      e.style.display = quem ? 'flex' : 'none'; if (!quem) return;
      texto.textContent = quem.texto; ponto.style.background = quem.cor; e.style.border = `1px solid ${quem.cor}`;
      Object.assign(e.style, { left: `${Math.max(150, Math.min(innerWidth - 150, r.left + (quem.x + 1) / 2 * r.width))}px`, top: `${Math.max(34, r.top + (1 - quem.y) / 2 * r.height - 26)}px` });
    },
  };
}
