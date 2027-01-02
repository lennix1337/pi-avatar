const { min } = Math, ANEL_S = 2.8, simples = (t) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
/** Her caption repeats what she just said: searching there would always find her own speech. */
const DELA = '.rika-fala, .rika-fora, .rika-erro, .rika-escuta, script, style, noscript, template';

const aVista = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && e.checkVisibility({ opacityProperty: true, visibilityProperty: true }); };

/** The page element where `texto` is written: the equal match comes before the one starting with it, and the latter before the one that only contains it. */
export function acharTexto(texto) {
  const quer = simples(texto); if (!quer) return undefined;
  const achados = [], ver = (e, escrito) => { const t = simples(escrito ?? ''), i = t.indexOf(quer); if (i >= 0 && !e.closest(DELA) && aVista(e)) achados.push([t === quer ? 0 : i === 0 ? 1 : 2, t.length, e]); };
  const passeio = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); while (passeio.nextNode()) if (passeio.currentNode.data.trim()) ver(passeio.currentNode.parentElement, passeio.currentNode.data);
  for (const e of document.querySelectorAll('button, a, label, li, td, h1, h2, h3, h4, [aria-label], [placeholder], [title], input[value]')) { ver(e, e.getAttribute('aria-label') ?? e.getAttribute('placeholder') ?? e.title); if (e.childElementCount && e.textContent.length < 200) ver(e, e.textContent); }
  return achados.sort((a, b) => a[0] - b[0] || a[1] - b[1])[0]?.[2];
}

/** A light outline around what she shows; it disappears on its own and does not receive clicks. */
export function criarAnel(calmo) {
  let anel, some;
  const tirar = () => { clearTimeout(some); anel?.remove(); anel = undefined; };
  return {
    tirar,
    mostrar(e) {
      tirar(); anel = Object.assign(document.createElement('div'), { ariaHidden: 'true' });
      const r = e.getBoundingClientRect(), folga = 6; Object.assign(anel.style, { position: 'fixed', left: `${r.left - folga}px`, top: `${r.top - folga}px`, width: `${r.width + 2 * folga}px`, height: `${r.height + 2 * folga}px`, borderRadius: `${min(18, r.height / 2 + folga)}px`, boxShadow: '0 0 0 2px #8fe9ff, 0 0 22px 4px #8fe9ff88', pointerEvents: 'none', zIndex: 2147483000 });
      document.body.append(anel); if (!calmo()) anel.animate([{ opacity: 0, scale: 1.06 }, { opacity: 1, scale: 1, offset: 0.12 }, { opacity: 1, offset: 0.85 }, { opacity: 0 }], { duration: ANEL_S * 1000, fill: 'both' });
      some = setTimeout(tirar, ANEL_S * 1000);
    },
  };
}
