let sequencia = 0;
/** Uma linha com ponto de cor, junto do que ele aponta na tela dela; pode receber o ponteiro e fecha com Escape. */
export function criarEtiqueta() {
  const e = document.createElement('p'), ponto = document.createElement('i'), texto = document.createElement('span');
  e.id = sequencia ? `rika-etiqueta-${sequencia}` : 'rika-etiqueta';
  sequencia += 1;
  e.setAttribute('role', 'tooltip');
  e.append(ponto, texto);
  Object.assign(e.style, { position: 'fixed', margin: 0, display: 'none', alignItems: 'center', gap: '7px', padding: '4px 11px', borderRadius: '99px', background: '#fcfcfff2', color: '#171c26', font: '600 12px/1.4 system-ui, sans-serif', maxWidth: '280px', pointerEvents: 'auto', zIndex: 2147483000, translate: '-50% -100%' });
  Object.assign(ponto.style, { flex: 'none', width: '7px', height: '7px', borderRadius: '99px' }); Object.assign(texto.style, { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }); document.body.append(e);

  const ATRASO_OCULTAR = 180;
  let sobre = false, visivel = false, atual = null, dispensado = null, origem = null, timer = 0;
  const chaveDe = (quem) => (quem ? `${quem.id ?? ''}\0${quem.texto}` : null);
  function ocultarAgora() {
    clearTimeout(timer); timer = 0; visivel = false; sobre = false; atual = null; origem = null;
    e.style.display = 'none';
  }
  function agendarOcultar() {
    if (timer || !visivel || sobre) return;
    timer = setTimeout(() => { timer = 0; if (!sobre) ocultarAgora(); }, ATRASO_OCULTAR);
  }

  e.addEventListener('pointerenter', () => { sobre = true; clearTimeout(timer); timer = 0; });
  e.addEventListener('pointerleave', () => { sobre = false; if (visivel && origem === 'ponteiro') agendarOcultar(); });
  document.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape' || !visivel) return;
    dispensado = atual;
    ocultarAgora();
  });

  return {
    id: e.id,
    /** `quem`: `{ texto, cor, x, y }`, com o lugar de -1 a 1 em `r`, o retângulo da tela; nada esconde após breve atraso. */
    mostrar(quem, r, { fonte = 'ponteiro' } = {}) {
      const chave = chaveDe(quem);
      if (!quem) {
        if (!sobre) dispensado = null;
        if (fonte === 'ponteiro' && origem === 'teclado') return;
        agendarOcultar();
        return;
      }
      if (chave === dispensado) return;
      dispensado = null;
      clearTimeout(timer); timer = 0;
      atual = chave; origem = fonte; visivel = true;
      e.style.display = 'flex';
      texto.textContent = quem.texto; ponto.style.background = quem.cor; e.style.border = `1px solid ${quem.cor}`;
      Object.assign(e.style, { left: `${Math.max(150, Math.min(innerWidth - 150, r.left + (quem.x + 1) / 2 * r.width))}px`, top: `${Math.max(34, r.top + (1 - quem.y) / 2 * r.height - 26)}px` });
    },
    esconder(fonte) {
      if (fonte && origem !== fonte) return;
      dispensado = null;
      ocultarAgora();
    },
  };
}
