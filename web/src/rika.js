import { criarCorpo } from './corpo.js';
import { Microfone, Voz, verTela } from './som.js';
import { criarVida } from './vida.js';
import { criarDanca } from './danca.js';
import { criarLar } from './lar.js';
import { acharTexto, criarAnel } from './mostrar.js';
import { criarEtiqueta } from './etiqueta.js';
import { criarControladorLook, criarRecuperacaoCorpo } from './recuperacao.js';

const $ = (busca) => document.querySelector(busca), aqui = new URL('.', import.meta.url), arquivo = (nome) => new URL(nome, aqui).href;
const palco = $('.reator'), tela = $('canvas.rika'), legenda = $('.rika-fala'), maos = $('.rika-maos'), DESTE_PAINEL = ['8723', '8725'], botoes = { mic: $('.rika-mic'), som: $('.rika-som'), ver: $('.rika-ver') }, voz = new Voz(), microfone = new Microfone();
const calmo = matchMedia('(prefers-reduced-motion: reduce)'), querSom = () => localStorage.rikaSom !== 'nao';
/** The page says who she is now; what this browser remembers may be from before he changed her on the desktop. */
let personagem = palco.dataset.personagem || (localStorage.rikaPersonagem ?? 'neve'), corpo, canal, espera = 1000, some, momentos = {}, daPagina = false, nasceu = 0, vista, telaAberta = palco.dataset.tela ?? '';

const conectado = () => canal?.readyState === WebSocket.OPEN;
const enviar = (msg) => {
  if (!conectado()) return false;
  try { canal.send(JSON.stringify(msg)); return true; } catch { return false; }
};
const ola = () => { enviar({ t: 'hello', version: '1', body: 'painel', audio: voz.ligada }); enviar({ t: 'screen', name: telaAberta }); olhando = undefined; olhar(); };
/** There is only one of her: she is here while he looks at the panel, and on the desktop the rest of the time. */
let olhando;
function olhar() { const agora = document.hidden ? 'escondida' : document.hasFocus() ? 'olhando' : 'sem foco'; if (agora !== olhando) { olhando = agora; enviar({ t: 'seen', on: agora === 'olhando', hidden: document.hidden }); } }
const ausente = Object.assign(document.createElement('p'), { className: 'rika-fora', textContent: 'Estou na sua área de trabalho' });
ausente.setAttribute('role', 'status'); ausente.setAttribute('aria-live', 'polite');
palco.append(ausente);
const OCULTO = { position: 'absolute', width: '1px', height: '1px', padding: '0', margin: '-1px', overflow: 'hidden', clip: 'rect(0, 0, 0, 0)', whiteSpace: 'nowrap', border: '0' };
const avisoPolido = Object.assign(document.createElement('div'), { className: 'rika-sr-status' });
avisoPolido.setAttribute('role', 'status'); avisoPolido.setAttribute('aria-live', 'polite'); avisoPolido.setAttribute('aria-atomic', 'true'); Object.assign(avisoPolido.style, OCULTO);
const avisoUrgente = Object.assign(document.createElement('div'), { className: 'rika-sr-alert' });
avisoUrgente.setAttribute('role', 'alert'); avisoUrgente.setAttribute('aria-live', 'assertive'); avisoUrgente.setAttribute('aria-atomic', 'true'); Object.assign(avisoUrgente.style, OCULTO);
palco.append(avisoPolido, avisoUrgente);
const timersAviso = { polite: 0, assertive: 0 };
function anunciar(texto, modo = 'polite') {
  const regiao = modo === 'assertive' ? avisoUrgente : avisoPolido, limpo = String(texto ?? '').trim();
  clearTimeout(timersAviso[modo]);
  if (!limpo) { regiao.textContent = ''; return; }
  if (regiao.textContent === limpo) { regiao.textContent = ''; timersAviso[modo] = setTimeout(() => { regiao.textContent = limpo; }, 50); } else regiao.textContent = limpo;
}
/** From her jump on the desktop until she appears here, in seconds; and, in ms, how long she is away before she waves on return. */
const SALTO = 0.7, CUMPRIMENTA = 600_000; let saiu = 0, conversa = {};
/** How long her voice takes per letter and at each pause, in seconds, and the step of `--vez` in the page style. */
const LETRA = 0.066, PAUSA = 0.2, VEZ = 0.24, PARCIAL_MAX = 44;
/** Constructed stylesheet, not a `<style>`: the panel page accepts only its own style (CSP). */
function injetarEstilosVoz() {
  const folha = new CSSStyleSheet();
  folha.replaceSync([
    '.rika-fala.parcial{font-style:italic;opacity:.78;letter-spacing:.01em;transition:opacity .2s ease}',
    '@keyframes rika-escuta-pulso{0%,100%{opacity:1}50%{opacity:.55}}',
    '.rika-escuta{position:relative;overflow:hidden;display:inline-flex;align-items:center;gap:6px;height:36px;padding:0 12px;margin-left:6px;border-radius:9999px;background:rgba(37,42,54,.78);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);border:1px solid rgba(56,189,248,.42);color:#dee2f2;font:500 12px/16px Inter,system-ui,-apple-system,sans-serif;user-select:none;white-space:nowrap;vertical-align:middle;box-sizing:border-box;transition:border-color .2s ease,opacity .2s ease}',
    '.rika-escuta[hidden]{display:none}',
    '.rika-escuta[data-estado="chamar"]{border-color:rgba(135,146,154,.35);color:rgba(189,200,209,.88)}',
    '.rika-escuta[data-estado="livre"]{border-color:rgba(56,189,248,.38)}',
    '.rika-escuta-icone{display:inline-flex;align-items:center;justify-content:center;color:#8ed5ff;flex:none}',
    '.rika-escuta[data-estado="aberto"] .rika-escuta-icone{animation:rika-escuta-pulso 2s cubic-bezier(.4,0,.6,1) infinite}',
    '.rika-escuta[data-estado="chamar"] .rika-escuta-icone{color:#87929a;animation:none}',
    '.rika-escuta-tempo{color:#8ed5ff;font-size:13px;font-weight:600;font-variant-numeric:tabular-nums}',
    '.rika-escuta-rotulo{color:rgba(222,226,242,.88)}',
    '.rika-escuta[data-estado="chamar"] .rika-escuta-rotulo{color:rgba(189,200,209,.85)}',
    '.rika-escuta-barra{position:absolute;left:0;right:0;bottom:0;height:2px;background:rgba(14,19,30,.6)}',
    '.rika-escuta-progresso{height:100%;width:100%;background:#38bdf8;box-shadow:0 0 8px rgba(56,189,248,.8);transition:width .12s linear}',
    '.rika-escuta.calmo .rika-escuta-icone,.rika-escuta.calmo .rika-escuta-progresso,.rika-escuta.calmo{animation:none!important;transition:none!important}',
    '@media (prefers-reduced-motion: reduce){.rika-escuta,.rika-escuta-icone,.rika-escuta-progresso,.rika-fala.parcial{animation:none!important;transition:none!important}}',
  ].join('\n'));
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, folha];
}
injetarEstilosVoz();
function recortarParcial(texto) {
  const limpo = texto.trim();
  const letras = Array.from(limpo);
  if (letras.length <= PARCIAL_MAX) return limpo;
  const recorte = letras.slice(-PARCIAL_MAX).join(''), espaco = recorte.indexOf(' ');
  return `…${espaco > 0 && espaco < recorte.length - 1 ? recorte.slice(espaco + 1) : recorte}`;
}
function limparParcial() {
  if (!legenda?.classList.contains('parcial')) return;
  clearTimeout(some); legenda.classList.remove('parcial', 'dele'); legenda.textContent = '';
}
function ouvirParcial(texto) {
  if (!legenda) return;
  const limpo = typeof texto === 'string' ? texto.trim() : '';
  if (!limpo) { limparParcial(); return; }
  clearTimeout(some);
  legenda.classList.add('dele', 'parcial');
  legenda.textContent = recortarParcial(limpo);
}
/** Her speech lights up word by word, at the voice rhythm; his arrives ready. */
function dizer(texto, dele = false, urgente = false) {
  clearTimeout(some); legenda.classList.remove('parcial'); legenda.classList.toggle('dele', dele);
  let quando = 0; nasceu = performance.now(); legenda.replaceChildren(...(dele ? [texto] : texto.split(/(?<=\s)/).map((palavra) => { const e = Object.assign(document.createElement('i'), { textContent: palavra }); e.style.setProperty('--vez', (quando / VEZ).toFixed(2)); quando += palavra.length * LETRA + (/[,.;:!?…]\s*$/.test(palavra) ? PAUSA : 0); return e; })));
  anunciar(texto, urgente ? 'assertive' : 'polite');
}
/** When the voice gives the instant of each word, it is used instead of the estimate; the following words move along with it. */
function acertar(palavras, falta) {
  const letras = legenda.querySelectorAll('i'), ja = (performance.now() - nasceu) / 1000;
  for (const [i, em] of palavras ?? []) {
    if (!letras[i]) continue;
    const certo = (ja + falta + em) / VEZ, atraso = certo - letras[i].style.getPropertyValue('--vez');
    for (let j = i; j < letras.length; j += 1) letras[j].style.setProperty('--vez', (+letras[j].style.getPropertyValue('--vez') + atraso).toFixed(2));
  }
}
const campo = $('.pedir textarea'), CONVITE = campo?.placeholder;
const micAtivo = () => microfone.ligado || botoes.mic?.getAttribute('aria-pressed') === 'true';
let escuta = { modo: 'chamar', total: 0, ate: 0 }, escutaTimer;
function criarSeloEscuta() {
  if (!botoes.mic) return null;
  const selo = Object.assign(document.createElement('div'), { className: 'rika-escuta', hidden: true });
  selo.setAttribute('role', 'status'); selo.setAttribute('aria-live', 'polite'); selo.setAttribute('aria-atomic', 'true');
  selo.dataset.estado = 'chamar';
  selo.classList.toggle('calmo', calmo.matches);
  const icone = Object.assign(document.createElement('span'), { className: 'rika-escuta-icone' });
  icone.setAttribute('aria-hidden', 'true');
  icone.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M4 10v4"/><path d="M8 6v12"/><path d="M12 3v18"/><path d="M16 6v12"/><path d="M20 10v4"/></svg>';
  const tempo = Object.assign(document.createElement('span'), { className: 'rika-escuta-tempo', hidden: true });
  const rotulo = Object.assign(document.createElement('span'), { className: 'rika-escuta-rotulo', textContent: 'Chame: Rika' });
  tempo.setAttribute('aria-hidden', 'true');
  const barra = Object.assign(document.createElement('div'), { className: 'rika-escuta-barra', hidden: true });
  const progresso = Object.assign(document.createElement('div'), { className: 'rika-escuta-progresso' });
  barra.append(progresso); selo.append(icone, tempo, rotulo, barra);
  botoes.mic.insertAdjacentElement('afterend', selo);
  return { selo, tempo, rotulo, barra, progresso };
}
const seloEscuta = criarSeloEscuta();
calmo.addEventListener?.('change', () => { seloEscuta?.selo.classList.toggle('calmo', calmo.matches); });
function atualizarSeloEscuta() {
  if (!seloEscuta) return;
  const { selo, tempo, rotulo, barra, progresso } = seloEscuta;
  selo.classList.toggle('calmo', calmo.matches);
  const ativo = micAtivo();
  selo.hidden = !ativo;
  if (!ativo) return;
  selo.dataset.estado = escuta.modo;
  if (escuta.modo === 'aberto') {
    const restante = Math.max(0, escuta.ate - performance.now());
    const segs = `${Math.ceil(restante / 1000)}s`;
    if (tempo.textContent !== segs) tempo.textContent = segs;
    tempo.hidden = false;
    if (rotulo.textContent !== 'Pode falar') rotulo.textContent = 'Pode falar';
    barra.hidden = false;
    progresso.style.width = `${escuta.total > 0 ? Math.max(0, Math.min(100, (restante / escuta.total) * 100)) : 0}%`;
  } else if (escuta.modo === 'livre') {
    tempo.hidden = true; tempo.textContent = '';
    if (rotulo.textContent !== 'Livre') rotulo.textContent = 'Livre';
    barra.hidden = true;
  } else {
    tempo.hidden = true; tempo.textContent = '';
    if (rotulo.textContent !== 'Chame: Rika') rotulo.textContent = 'Chame: Rika';
    barra.hidden = true;
  }
}
function pararEscuta() {
  clearInterval(escutaTimer); escutaTimer = undefined;
  escuta = { modo: 'chamar', total: 0, ate: 0 };
  atualizarSeloEscuta(); convidar();
}
function atender(segundos) {
  const valor = Number(segundos);
  if (!Number.isFinite(valor)) return;
  clearInterval(escutaTimer); escutaTimer = undefined;
  if (valor < 0) {
    escuta = { modo: 'livre', total: 0, ate: 0 };
  } else if (valor > 0) {
    const total = valor * 1000;
    escuta = { modo: 'aberto', total, ate: performance.now() + total };
    escutaTimer = setInterval(() => {
      if (performance.now() >= escuta.ate) {
        clearInterval(escutaTimer); escutaTimer = undefined;
        escuta = { modo: 'chamar', total: 0, ate: 0 };
        atualizarSeloEscuta(); convidar();
      } else {
        atualizarSeloEscuta();
      }
    }, 100);
  } else {
    escuta = { modo: 'chamar', total: 0, ate: 0 };
  }
  atualizarSeloEscuta(); convidar();
}
let ultimoEstadoConversa = '';
/** The text field says what point the conversation is at. */
const convidar = () => {
  const estado = palco.matches('.falando') ? 'Falando'
    : palco.matches('.pensando') ? 'Pensando'
      : palco.matches('.ouvindo') ? 'Ouvindo você'
        : micAtivo() ? (escuta.modo === 'aberto' || escuta.modo === 'livre' ? 'Pode falar' : 'Diga "Rika" ou escreva')
          : '';
  if (campo) campo.placeholder = estado || CONVITE;
  if (estado && estado !== ultimoEstadoConversa) anunciar(estado, 'polite');
  ultimoEstadoConversa = estado;
};
const calarLegenda = (ms) => {
  clearTimeout(some);
  if (ms <= 0) { legenda.classList.remove('parcial', 'dele'); legenda.textContent = ''; return; }
  some = setTimeout(() => { legenda.classList.remove('parcial', 'dele'); legenda.textContent = ''; }, ms);
};
const marcar = (botao, ligado) => { botao.setAttribute('aria-pressed', ligado); if (botao === botoes.mic) atualizarSeloEscuta(); };
const semConexao = () => { dizer('Sem conexão com a Rika agora.', false, true); calarLegenda(4000); };
function sincronizarConexao(viva) {
  for (const botao of [botoes.mic, botoes.ver]) {
    if (!botao?.isConnected) continue;
    if (viva) { botao.removeAttribute('aria-disabled'); botao.removeAttribute('data-rika-offline'); botao.style.opacity = ''; }
    else { botao.setAttribute('aria-disabled', 'true'); botao.setAttribute('data-rika-offline', 'true'); botao.style.opacity = '0.88'; }
  }
}
let ultimoTextoMaos = '';
function atualizarMaos(texto) {
  const visivel = Boolean(texto);
  palco.classList.toggle('mexendo', visivel);
  maos.textContent = texto || '';
  if (visivel) { maos.setAttribute('tabindex', '0'); if (texto !== ultimoTextoMaos) anunciar(texto, 'polite'); }
  else maos.removeAttribute('tabindex');
  ultimoTextoMaos = texto || '';
}
function erroMicrofone(erro) {
  switch (erro?.name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
      return 'O navegador não liberou o microfone.';
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return 'Não achei um microfone aqui.';
    case 'NotReadableError':
    case 'TrackStartError':
    case 'AbortError':
      return 'O microfone está em uso por outro aplicativo.';
    default:
      return 'Não foi possível ligar o microfone.';
  }
}

const vida = criarVida({ momentos: () => momentos, quem: () => personagem, sabe: (nome) => corpo?.sabe(nome), ocupada: () => !corpo || document.hidden || corpo.ocupada(), fazer: (nome) => corpo.gesto(nome) });
const danca = criarDanca({ livre: () => corpo && !document.hidden && !corpo.ocupada() && !palco.classList.contains('ausente'), dancar: (nome, compasso) => corpo.dancar(nome, compasso) });
const lar = criarLar({ palco, tela, calmo: () => calmo.matches, livre: () => corpo && !corpo.ocupada() && !palco.matches('.falando, .ouvindo, .pensando') });
/** Without the day card there has not yet been a sale. */
const vendas = (hoje) => (hoje ? Number(hoje.figures?.find(({ label }) => /^vendas?$/.test(label))?.value) || 0 : undefined);

/** She looks at a part of the page. */
const mirar = (e, s) => { const { left, top, width, height } = e.getBoundingClientRect(); olharPara(left + width / 2, top + height / 2, s); };
function olharPara(x, y, s) { const r = tela.getBoundingClientRect(); corpo?.olhar(Math.max(-1, Math.min(1, (x - r.left - r.width / 2) / innerWidth * 2)), Math.max(-0.6, Math.min(0.6, -(y - r.top - r.height * 0.35) / innerHeight * 1.4)), s); }
/** The cursor near her moves the hair, and on the head it is affection. */
let rastro;
function passou({ clientX, clientY, timeStamp }) {
  const r = tela.getBoundingClientRect(), x = (clientX - r.left) / r.width * 2 - 1, y = 1 - (clientY - r.top) / r.height * 2, dt = (timeStamp - rastro?.quando) / 1000;
  if (dt < 0.03) return;
  if (dt < 0.2) corpo?.passar(x, y, (x - rastro.x) / dt, (y - rastro.y) / dt);
  rastro = { x, y, quando: timeStamp };
}
/** Pointing at a crew spirit says who it is and what it does; at a room memory, what she remembers. */
const etiqueta = criarEtiqueta(); let turma = [];
function apontar({ clientX, clientY, target }) { const r = tela.getBoundingClientRect(); const x = (clientX - r.left) / r.width * 2 - 1, y = 1 - (clientY - r.top) / r.height * 2, quem = (palco.classList.contains('ausente') ? undefined : corpo?.turma.apontar(x, y)) ?? (target === tela ? lar.apontar(x, y) : undefined); etiqueta.mostrar(quem, r); return quem; }
/** The orb follows: when she is serious, it steadies and darkens. */
const sentir = (emocao) => { corpo?.humor(emocao); palco.classList.toggle('seria', emocao === 'serious'); };
/** The house and the orb are of whoever she is. */
const morar = () => { palco.dataset.magia = corpo.magia; lar.casa(corpo.magia); };
const modelo = (nome) => arquivo(`${encodeURIComponent(nome)}.vrm`);
/** Only updates character state and localStorage after the swap completes cleanly. */
const controladorLook = criarControladorLook({
  obterAtual: () => personagem,
  definirAtual: (nome) => { personagem = nome; },
  obterCorpo: () => corpo,
  modelo,
  salvar: (nome) => { localStorage.rikaPersonagem = nome; },
  morar,
});

/** What is written on the page, the cursor, the open part, or a point of it: returns where it is now, in pixels, and the element, if any. */
const meio = (e) => () => { const { left, top, width, height } = e.getBoundingClientRect(); return [left + width / 2, top + height / 2]; };
function alvoDe({ text, cursor, window: janela, at } = {}) {
  if (typeof text === 'string') { const e = acharTexto(text); return e && { onde: meio(e), e }; }
  if (cursor) return ponteiro && { onde: () => ponteiro };
  if (janela) { const e = $('.fora .tela') ?? $('main') ?? document.body; return { onde: meio(e) }; }
  return Array.isArray(at) && at.every(Number.isFinite) ? { onde: () => [at[0] * innerWidth, at[1] * innerHeight] } : undefined;
}
let ponteiro; const anel = criarAnel(() => calmo.matches);
function mostrar({ id, to, how }) {
  const alvo = corpo && alvoDe(to);
  if (!alvo) { enviar({ t: 'did', id, ok: false, why: corpo ? 'não achei' : 'ainda não cheguei aqui' }); return; }
  if (alvo.e) { const r = alvo.e.getBoundingClientRect(); if (r.top < 0 || r.bottom > innerHeight) alvo.e.scrollIntoView({ block: 'center' }); anel.mostrar(alvo.e); }
  const [x, y] = alvo.onde(); olharPara(x, y, 2.6); corpo.mostrar(how, alvo.onde); enviar({ t: 'did', id, ok: true });
}

const SO_DELA = new Set(['state', 'say', 'emotion', 'gesture', 'move', 'show', 'beat', 'end', 'heard', 'hearing']);
const recebe = {
  state: (m) => { corpo?.estado(m); palco.classList.toggle('ouvindo', Boolean(m.listening)); palco.classList.toggle('pensando', Boolean(m.thinking && !m.speaking)); palco.classList.toggle('falando', Boolean(m.speaking)); convidar(); },
  say: (m) => { dizer(m.text); sentir(m.emotion); },
  emotion: (m) => sentir(m.name),
  gesture: (m) => corpo?.gesto(m.name),
  move: (m) => { const alvo = m.aim && alvoDe(m.aim.to); corpo?.compor(m, alvo?.onde); if (alvo) olharPara(...alvo.onde(), Math.min(4, m.seconds)); },
  show: mostrar,
  beat: (m) => danca.ouvir(m),
  mood: (m) => { vida.humor(m.name, m.level); corpo?.animo(...vida.animo()); },
  audio: (m) => acertar(m.words, voz.tocar(m)),
  stop: () => { voz.calar(); corpo?.interromper(); },
  end: () => { limparParcial(); calarLegenda(2500); sentir('neutral'); },
  hearing: (m) => { ouvirParcial(m.text); },
  attend: (m) => { atender(m.for); },
  // The wave goes out immediately: the voice response still takes one or two seconds.
  heard: (m) => { dizer(m.text, true); corpo?.acenar(1); },
  board: (m) => { if (!daPagina) vida.fatos({ estado: m.state, espera: m.pending, equipe: m.agents?.length, vendas: vendas(m.today) }); if (m.state && palco.matches('.canto')) palco.dataset.estado = m.state; atualizarMaos(m.hands ? `No seu PC: ${m.hands.step || 'começando'}` : ''); },
  crew: ({ spirits }) => { turma = spirits ?? []; corpo?.turma.contar(turma); },
  home: ({ you }) => {
    const fora = palco.classList.contains('ausente'); if (fora !== you) return;
    palco.classList.toggle('ausente', !you); corpo?.presente(you, SALTO);
    recebe.state(you ? conversa : {});
    if (!you) { saiu = performance.now(); calarLegenda(0); anel.tirar(); anunciar(ausente.textContent, 'polite'); } else if (performance.now() - saiu > CUMPRIMENTA) setTimeout(() => corpo?.gesto('wave'), 1500);
  },
  outfit: ({ name }) => { localStorage.rikaRoupa = name; corpo?.roupa(name); },
  look: ({ name }) => { controladorLook.receber(name); },
  // The single panel changes screens without reloading; any other page follows the address.
  open: ({ url }) => { const destino = URL.parse(url); if (!/^https?:$/.test(destino?.protocol)) return; const aqui = DESTE_PAINEL.includes(destino.port) ? destino.pathname + destino.search : destino.href; if (document.dispatchEvent(new CustomEvent('abrir', { detail: aqui, cancelable: true }))) location.href = aqui; },
};
function conectar() {
  canal = new WebSocket(new URL('ws', aqui).href.replace(/^http/, 'ws'));
  canal.onopen = () => { espera = 1000; document.body.classList.add('rika-viva'); sincronizarConexao(true); ola(); };
  // While she is on the desktop, what she says and does happens only there.
  canal.onmessage = ({ data }) => { const m = JSON.parse(data); if (m.t === 'state') conversa = m; if (!(palco.classList.contains('ausente') && SO_DELA.has(m.t))) { recebe[m.t]?.(m); lar.receber(m); } };
  canal.onclose = () => { document.body.classList.remove('rika-viva'); sincronizarConexao(false); atualizarMaos(''); corpo?.turma.perder(); recebe.home({ you: true }); lar.receber({ t: 'home', you: true }); limparParcial(); pararEscuta(); desligarMicrofone(); voz.calar(); conversa = {}; recebe.state({}); setTimeout(conectar, espera); espera = Math.min(espera * 2, 30_000); };
}

async function ligarSom() { if (querSom() && !voz.ligada && await voz.ligar()) { marcar(botoes.som, true); ola(); } }
function desligarMicrofone() { limparParcial(); if (!microfone.ligado) return; microfone.desligar(); enviar({ t: 'mic_off' }); marcar(botoes.mic, false); botoes.mic.style.removeProperty('--nivel'); convidar(); }

botoes.som.addEventListener('click', async () => {
  const ligar = !voz.ligada; localStorage.rikaSom = ligar ? 'sim' : 'nao';
  if (ligar) await voz.ligar(); else await voz.desligar();
  marcar(botoes.som, voz.ligada); ola();
});
botoes.mic.addEventListener('click', async () => {
  if (microfone.ligado) { desligarMicrofone(); return; }
  if (!conectado()) { semConexao(); return; }
  if (!isSecureContext) {
    if (botoes.mic.dataset.seguro) location.href = botoes.mic.dataset.seguro;
    else { dizer('O microfone precisa de uma conexão segura (HTTPS).', false, true); calarLegenda(5000); }
    return;
  }
  try {
    await microfone.ligar(
      arquivo('microfone.js'),
      enviar,
      (nivel, s) => { botoes.mic.style.setProperty('--nivel', nivel.toFixed(2)); if (!palco.matches('.falando')) corpo?.escutar(nivel, s); },
      () => { enviar({ t: 'mic_off' }); marcar(botoes.mic, false); botoes.mic.style.removeProperty('--nivel'); convidar(); dizer('O microfone foi desconectado.', false, true); calarLegenda(5000); },
    );
    if (!conectado()) { desligarMicrofone(); semConexao(); return; }
    localStorage.rikaSom = 'sim';
    await ligarSom();
    marcar(botoes.mic, true); convidar(); dizer('Pode falar.'); calarLegenda(3000);
  } catch (erro) {
    microfone.desligar(); marcar(botoes.mic, false); botoes.mic.style.removeProperty('--nivel'); convidar();
    dizer(erroMicrofone(erro), false, true); calarLegenda(5000);
  }
});
if (isSecureContext && navigator.mediaDevices?.getDisplayMedia) botoes.ver.addEventListener('click', async () => {
  if (!conectado()) { semConexao(); return; }
  try {
    const jpeg = await verTela();
    if (!enviar({ t: 'see', jpeg })) { semConexao(); return; }
    dizer('Estou vendo. Pode perguntar.'); calarLegenda(6000);
  } catch (erro) {
    if (erro?.name === 'AbortError') return;
    dizer(erro?.name === 'ImageTooLargeError' ? 'A imagem da tela ficou grande demais para enviar.' : erro?.name === 'NotAllowedError' ? 'O navegador não liberou a captura da tela.' : 'Não foi possível capturar a tela.', false, true);
    calarLegenda(5000);
  }
}); else botoes.ver.remove();

maos.setAttribute('role', 'button');
if (maos.textContent.trim()) maos.setAttribute('tabindex', '0'); else maos.removeAttribute('tabindex');
const pararMaos = () => { if (!enviar({ t: 'halt' })) semConexao(); };
maos.addEventListener('click', pararMaos);
maos.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pararMaos(); } });

tela.setAttribute('tabindex', '0');
tela.setAttribute('role', 'button');
if (!tela.hasAttribute('aria-label')) tela.setAttribute('aria-label', 'Avatar da Rika. Pressione Enter ou Espaço para interagir, ou use as setas esquerda e direita para inspecionar espíritos e lembranças.');
let focoIndice = -1, focoItem = null;
function itensFocaveis() {
  const espiritos = palco.classList.contains('ausente') ? [] : (corpo?.turma.listar() ?? []);
  return [...espiritos, ...lar.listar()];
}
function limparFocoTela() {
  focoIndice = -1; focoItem = null;
  corpo?.turma.focar?.(undefined);
  tela.removeAttribute('aria-describedby');
  etiqueta.esconder('teclado');
}
tela.addEventListener('click', (e) => { const quem = apontar(e), id = corpo?.turma.tocar(); if (id) { enviar({ t: 'crewtap', id }); return; } if (quem) return; enviar({ t: 'poke', kind: 'pat' }); if (!corpo?.ocupada()) vida.tocada(); });
tela.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
    e.preventDefault();
    const itens = itensFocaveis();
    if (!itens.length) { limparFocoTela(); return; }
    focoIndice = e.key === 'ArrowRight' ? (focoIndice < 0 ? 0 : (focoIndice + 1) % itens.length) : (focoIndice <= 0 ? itens.length - 1 : focoIndice - 1);
    focoItem = itens[focoIndice];
    corpo?.turma.focar?.(focoItem.tipo === 'espirito' ? focoItem.id : undefined);
    etiqueta.mostrar(focoItem, tela.getBoundingClientRect(), { fonte: 'teclado' });
    tela.setAttribute('aria-describedby', etiqueta.id);
    anunciar(focoItem.texto, 'polite');
    return;
  }
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    if (focoItem?.tipo === 'espirito') {
      const id = corpo?.turma.tocar(focoItem.id);
      if (id) { enviar({ t: 'crewtap', id }); return; }
    }
    enviar({ t: 'poke', kind: 'pat' });
    if (!corpo?.ocupada()) vida.tocada();
  }
});
tela.addEventListener('blur', limparFocoTela);
// The panel page knows more than the state frame the brain sends: when it reports, only its report counts.
palco.addEventListener('fatos', ({ detail }) => { daPagina = true; vida.fatos(detail); const nova = $('.precisa > .nova'); if (nova && nova !== vista) { vista = nova; mirar(nova, 2.2); } });
palco.addEventListener('tela', ({ detail }) => { telaAberta = detail; enviar({ t: 'screen', name: detail }); const aberta = $('.fora .tela'); if (aberta) mirar(aberta, 1.8); });
setInterval(() => { vida.passar(); danca.passar(); corpo?.animo(...vida.animo()); }, 5000);
// He writes, she reads.
campo?.addEventListener('input', () => mirar(campo, 1.6)); campo?.form.addEventListener('submit', () => corpo?.acenar(0.8));
palco.addEventListener('entregue', ({ detail }) => enviar({ t: 'wrote', text: detail }));
for (const sinal of ['pointermove', 'keydown', 'scroll']) addEventListener(sinal, vida.presente, { passive: true });
const desbloquearSom = (e) => { if (!botoes.som?.contains(e.target)) ligarSom(); };
addEventListener('pointerdown', desbloquearSom);
addEventListener('keydown', desbloquearSom);
addEventListener('pointermove', (e) => { ponteiro = [e.clientX, e.clientY]; olharPara(e.clientX, e.clientY); passou(e); apontar(e); }, { passive: true });
for (const sinal of ['focus', 'blur']) addEventListener(sinal, olhar);
document.addEventListener('visibilitychange', () => { olhar(); if (!document.hidden) vida.voltou(); else { vida.saiu(); if (!microfone.ligado) voz.calar(); } });

sincronizarConexao(false);
conectar();
let erroCorpo, statusCorpo, carregandoCorpo = false, tentouRetentar = false;
function limparErroCorpo() { erroCorpo?.remove(); erroCorpo = undefined; }
function limparStatusCorpo() { statusCorpo?.remove(); statusCorpo = undefined; }
function mostrarStatusCorpo(tituloTexto, detalheTexto) {
  if (getComputedStyle(palco).position === 'static') palco.style.position = 'relative';
  if (!statusCorpo) {
    statusCorpo = Object.assign(document.createElement('div'), { className: 'rika-recuperando' });
    statusCorpo.setAttribute('role', 'status');
    statusCorpo.setAttribute('aria-live', 'polite');
    Object.assign(statusCorpo.style, { position: 'absolute', inset: '0', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px', pointerEvents: 'none', zIndex: '9' });
    const cartao = document.createElement('div');
    Object.assign(cartao.style, { width: '100%', maxWidth: '260px', background: 'rgba(23, 31, 51, 0.82)', backdropFilter: 'blur(12px)', border: '1px solid rgba(125, 211, 252, 0.3)', borderRadius: '14px', padding: '18px 20px', display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: '8px', color: '#dae2fd', fontFamily: 'Inter, system-ui, -apple-system, sans-serif', boxShadow: '0 10px 28px rgba(6, 14, 32, 0.38)' });
    const titulo = Object.assign(document.createElement('p'), { className: 'rika-recuperando-titulo' });
    Object.assign(titulo.style, { margin: '0', fontSize: '14px', lineHeight: '20px', fontWeight: '500', color: '#dae2fd' });
    const detalhe = Object.assign(document.createElement('p'), { className: 'rika-recuperando-detalhe' });
    Object.assign(detalhe.style, { margin: '0', fontSize: '12px', lineHeight: '18px', color: '#bec8ce' });
    cartao.append(titulo, detalhe);
    statusCorpo.append(cartao);
    palco.append(statusCorpo);
  }
  const titulo = statusCorpo.querySelector('.rika-recuperando-titulo'), detalhe = statusCorpo.querySelector('.rika-recuperando-detalhe');
  if (titulo) titulo.textContent = tituloTexto;
  if (detalhe) detalhe.textContent = detalheTexto;
}
function motivoErroCorpo(erro) {
  return /webgl|context/i.test(erro?.message ?? '') ? 'O WebGL não está disponível neste navegador.' : 'O WebGL ou o modelo não respondeu.';
}
function mostrarErroCorpo(erro, opcoes = {}) {
  limparStatusCorpo();
  if (getComputedStyle(palco).position === 'static') palco.style.position = 'relative';
  if (!erroCorpo) {
    erroCorpo = Object.assign(document.createElement('div'), { className: 'rika-erro' });
    erroCorpo.setAttribute('role', 'alert');
    Object.assign(erroCorpo.style, { position: 'absolute', inset: '0', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px', pointerEvents: 'none', zIndex: '10' });
    const cartao = document.createElement('div');
    Object.assign(cartao.style, { pointerEvents: 'auto', width: '100%', maxWidth: '280px', background: 'rgba(23, 31, 51, 0.88)', backdropFilter: 'blur(12px)', border: '1px solid rgba(137, 146, 152, 0.35)', borderRadius: '14px', padding: '24px 20px', display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: '12px', color: '#dae2fd', fontFamily: 'Inter, system-ui, -apple-system, sans-serif', boxShadow: '0 12px 32px rgba(6, 14, 32, 0.45)' });
    const icone = document.createElement('div');
    Object.assign(icone.style, { width: '48px', height: '48px', borderRadius: '9999px', background: 'rgba(6, 14, 32, 0.72)', border: '1px solid rgba(137, 146, 152, 0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#7dd3fc' });
    icone.innerHTML = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l7 4v10l-7 4-7-4V7l7-4z"/><path d="M12 12l7-4"/><path d="M12 12v9"/><path d="M12 12L5 8"/></svg>';
    const titulo = Object.assign(document.createElement('p'), { className: 'rika-erro-titulo', textContent: 'Não foi possível carregar o avatar 3D' });
    Object.assign(titulo.style, { margin: '0', fontSize: '15px', lineHeight: '22px', fontWeight: '500', color: '#dae2fd' });
    const detalhe = Object.assign(document.createElement('p'), { className: 'rika-erro-detalhe' });
    Object.assign(detalhe.style, { margin: '0', fontSize: '13px', lineHeight: '19px', color: '#bec8ce' });
    const tentar = Object.assign(document.createElement('button'), { type: 'button', className: 'rika-tentar', textContent: 'Tentar novamente' });
    Object.assign(tentar.style, { marginTop: '4px', padding: '8px 20px', borderRadius: '9999px', border: 'none', background: '#7dd3fc', color: '#001e2b', fontSize: '13px', fontWeight: '600', cursor: 'pointer', fontFamily: 'inherit' });
    tentar.addEventListener('click', () => { iniciarCorpo(true); });
    cartao.append(icone, titulo, detalhe, tentar);
    erroCorpo.append(cartao);
    palco.append(erroCorpo);
  }
  const titulo = erroCorpo.querySelector('.rika-erro-titulo'), detalhe = erroCorpo.querySelector('.rika-erro-detalhe'), tentar = erroCorpo.querySelector('.rika-tentar');
  if (titulo) titulo.textContent = opcoes.titulo ?? 'Não foi possível carregar o avatar 3D';
  if (detalhe) detalhe.textContent = opcoes.detalhe ?? motivoErroCorpo(erro);
  if (tentar) {
    tentar.removeAttribute('aria-disabled');
    tentar.removeAttribute('aria-busy');
    tentar.textContent = 'Tentar novamente';
    tentar.style.opacity = '';
    if ((tentouRetentar || opcoes.foco) && (!document.activeElement || document.activeElement === document.body || document.activeElement === tela)) tentar.focus();
  }
  tentouRetentar = false;
}
const recuperacaoCorpo = criarRecuperacaoCorpo({
  mostrarStatus: mostrarStatusCorpo,
  limparStatus: limparStatusCorpo,
  mostrarErro: mostrarErroCorpo,
  limparErro: limparErroCorpo,
});
// A character that exists only on his PC is not here: the home one stays.
function iniciarCorpo(retentativa = false) {
  if (carregandoCorpo) return;
  if (corpo && !retentativa) return;
  recuperacaoCorpo.limpar();
  if (corpo) {
    lar.sair();
    corpo.destruir();
    corpo = undefined;
    palco.classList.remove('com-rika');
  }
  carregandoCorpo = true;
  tentouRetentar = retentativa;
  const tentar = erroCorpo?.querySelector('.rika-tentar');
  if (tentar) { tentar.setAttribute('aria-disabled', 'true'); tentar.setAttribute('aria-busy', 'true'); tentar.textContent = 'Carregando...'; tentar.style.opacity = '0.85'; }
  const primeira = personagem;
  criarCorpo(tela, { modelo: modelo(primeira), reserva: modelo('neve'), roupa: localStorage.rikaRoupa, animacao: (nome) => arquivo(`anim/${nome}`), boca: () => { const visemas = voz.boca(); palco.voz = Math.min(1, visemas.reduce((a, b) => a + b, 0)); return visemas; }, brilho: () => palco.brilho, orbe: (onde) => { palco.orbe = onde; }, aoCarinho: () => { vida.presente(); enviar({ t: 'poke', kind: 'pat' }); }, calmo: () => calmo.matches, aoContexto: recuperacaoCorpo.aoContexto })
    .then(async (c) => { const focoNoErro = Boolean(erroCorpo?.contains(document.activeElement)); carregandoCorpo = false; tentouRetentar = false; limparErroCorpo(); corpo = c; if (focoNoErro) tela.focus(); morar(); if (controladorLook.pendente()) await controladorLook.vestir(); lar.entrar(c); if (turma.length) corpo.turma.contar(turma); if (palco.classList.contains('ausente')) corpo.presente(false); palco.classList.add('com-rika'); if (localStorage.rikaRoupa) corpo.roupa(localStorage.rikaRoupa); fetch(arquivo('anim/moments.json')).then((r) => (r.ok ? r.json() : {})).then((m) => { momentos = m; vida.acontecer('hello'); }).catch(() => corpo.gesto('wave')); })
    .catch((erro) => { carregandoCorpo = false; console.error('a Rika não apareceu:', erro); mostrarErroCorpo(erro); });
}
iniciarCorpo();
