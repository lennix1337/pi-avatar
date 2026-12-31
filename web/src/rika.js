import { criarCorpo } from './corpo.js';
import { Microfone, Voz, verTela } from './som.js';
import { criarVida } from './vida.js';
import { criarDanca } from './danca.js';
import { criarLar } from './lar.js';
import { acharTexto, criarAnel } from './mostrar.js';
import { criarEtiqueta } from './etiqueta.js';

const $ = (busca) => document.querySelector(busca), aqui = new URL('.', import.meta.url), arquivo = (nome) => new URL(nome, aqui).href;
const palco = $('.reator'), tela = $('canvas.rika'), legenda = $('.rika-fala'), maos = $('.rika-maos'), DESTE_PAINEL = ['8723', '8725'], botoes = { mic: $('.rika-mic'), som: $('.rika-som'), ver: $('.rika-ver') }, voz = new Voz(), microfone = new Microfone();
const calmo = matchMedia('(prefers-reduced-motion: reduce)'), querSom = () => localStorage.rikaSom !== 'nao';
/** The page says who she is now; what this browser remembers may be from before he changed her on the desktop. */
let personagem = palco.dataset.personagem || (localStorage.rikaPersonagem ?? 'neve'), corpo, canal, espera = 1000, some, momentos = {}, daPagina = false, nasceu = 0, vista, telaAberta = palco.dataset.tela ?? '';

const enviar = (msg) => { if (canal?.readyState === 1) canal.send(JSON.stringify(msg)); }, ola = () => { enviar({ t: 'hello', version: '1', body: 'painel', audio: voz.ligada }); enviar({ t: 'screen', name: telaAberta }); olhando = undefined; olhar(); };
/** Ela é uma só: está aqui enquanto ele olha para o painel, e na área de trabalho no resto do tempo. */
let olhando;
function olhar() { const agora = document.hidden ? 'escondida' : document.hasFocus() ? 'olhando' : 'sem foco'; if (agora !== olhando) { olhando = agora; enviar({ t: 'seen', on: agora === 'olhando', hidden: document.hidden }); } }
const ausente = Object.assign(document.createElement('p'), { className: 'rika-fora', textContent: 'Estou na sua área de trabalho' }); palco.append(ausente);
/** Do salto dela na área de trabalho até surgir aqui, em segundos; e, em ms, depois de quanto tempo fora ela acena ao voltar. */
const SALTO = 0.7, CUMPRIMENTA = 600_000; let saiu = 0, conversa = {};
/** Quanto a voz dela leva por letra e em cada pausa, em segundos, e o passo de `--vez` no estilo da página. */
const LETRA = 0.066, PAUSA = 0.2, VEZ = 0.24;
/** A fala dela acende palavra por palavra, no ritmo da voz; a dele chega pronta. */
function dizer(texto, dele = false) {
  clearTimeout(some); legenda.classList.toggle('dele', dele);
  let quando = 0; nasceu = performance.now(); legenda.replaceChildren(...(dele ? [texto] : texto.split(/(?<=\s)/).map((palavra) => { const e = Object.assign(document.createElement('i'), { textContent: palavra }); e.style.setProperty('--vez', (quando / VEZ).toFixed(2)); quando += palavra.length * LETRA + (/[,.;:!?…]\s*$/.test(palavra) ? PAUSA : 0); return e; })));
}
/** Quando a voz conta o instante de cada palavra, ele vale no lugar da estimativa; as palavras seguintes andam junto. */
function acertar(palavras, falta) {
  const letras = legenda.querySelectorAll('i'), ja = (performance.now() - nasceu) / 1000;
  for (const [i, em] of palavras ?? []) {
    if (!letras[i]) continue;
    const certo = (ja + falta + em) / VEZ, atraso = certo - letras[i].style.getPropertyValue('--vez');
    for (let j = i; j < letras.length; j += 1) letras[j].style.setProperty('--vez', (+letras[j].style.getPropertyValue('--vez') + atraso).toFixed(2));
  }
}
const campo = $('.pedir textarea'), CONVITE = campo?.placeholder;
/** O campo de texto diz em que ponto a conversa está. */
const convidar = () => { if (campo) campo.placeholder = palco.matches('.falando') ? 'Falando' : palco.matches('.pensando') ? 'Pensando' : palco.matches('.ouvindo') ? 'Ouvindo você' : microfone.ligado ? 'Pode falar ou escrever' : CONVITE; };
const calarLegenda = (ms) => { clearTimeout(some); some = setTimeout(() => { legenda.textContent = ''; }, ms); };
const marcar = (botao, ligado) => { botao.setAttribute('aria-pressed', ligado); };

const vida = criarVida({ momentos: () => momentos, quem: () => personagem, sabe: (nome) => corpo?.sabe(nome), ocupada: () => !corpo || document.hidden || corpo.ocupada(), fazer: (nome) => corpo.gesto(nome) });
const danca = criarDanca({ livre: () => corpo && !document.hidden && !corpo.ocupada() && !palco.classList.contains('ausente'), dancar: (nome, compasso) => corpo.dancar(nome, compasso) });
const lar = criarLar({ palco, tela, calmo: () => calmo.matches, livre: () => corpo && !corpo.ocupada() && !palco.matches('.falando, .ouvindo, .pensando') });
/** Sem cartão do dia ainda não houve venda. */
const vendas = (hoje) => (hoje ? Number(hoje.figures?.find(({ label }) => /^vendas?$/.test(label))?.value) || 0 : undefined);

/** Ela olha para um pedaço da página. */
const mirar = (e, s) => { const { left, top, width, height } = e.getBoundingClientRect(); olharPara(left + width / 2, top + height / 2, s); };
function olharPara(x, y, s) { const r = tela.getBoundingClientRect(); corpo?.olhar(Math.max(-1, Math.min(1, (x - r.left - r.width / 2) / innerWidth * 2)), Math.max(-0.6, Math.min(0.6, -(y - r.top - r.height * 0.35) / innerHeight * 1.4)), s); }
/** O cursor perto dela mexe o cabelo, e na cabeça é carinho. */
let rastro;
function passou({ clientX, clientY, timeStamp }) {
  const r = tela.getBoundingClientRect(), x = (clientX - r.left) / r.width * 2 - 1, y = 1 - (clientY - r.top) / r.height * 2, dt = (timeStamp - rastro?.quando) / 1000;
  if (dt < 0.03) return;
  if (dt < 0.2) corpo?.passar(x, y, (x - rastro.x) / dt, (y - rastro.y) / dt);
  rastro = { x, y, quando: timeStamp };
}
/** Apontar para um espírito da turma diz quem é e o que faz; para uma lembrança do quarto, o que ela lembra. */
const etiqueta = criarEtiqueta(); let turma = [];
function apontar({ clientX, clientY, target }) { const r = tela.getBoundingClientRect(); const x = (clientX - r.left) / r.width * 2 - 1, y = 1 - (clientY - r.top) / r.height * 2, quem = (palco.classList.contains('ausente') ? undefined : corpo?.turma.apontar(x, y)) ?? (target === tela ? lar.apontar(x, y) : undefined); etiqueta.mostrar(quem, r); return quem; }
/** O orbe acompanha: séria, ele firma e escurece. */
const sentir = (emocao) => { corpo?.humor(emocao); palco.classList.toggle('seria', emocao === 'serious'); };
/** The house and the orb are of whoever she is. */
const morar = () => { palco.dataset.magia = corpo.magia; lar.casa(corpo.magia); };
/** He never sees the wrong one: the old one leaves at once, and the new one leaps in when she is ready. */
let vestindo = false;
async function vestir() {
  if (!corpo || vestindo) return;
  vestindo = true; tela.style.visibility = 'hidden';
  for (let nome; nome !== personagem;) { nome = personagem; await corpo.vestir(modelo(nome)).catch((erro) => console.warn(`${nome}:`, erro)); }
  vestindo = false; morar(); corpo.surgir(); tela.style.visibility = '';
}

/** O que está escrito na página, o cursor, a parte aberta ou um ponto dela: devolve onde fica agora, em pixels, e o elemento, se houver. */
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

const SO_DELA = new Set(['state', 'say', 'emotion', 'gesture', 'move', 'show', 'beat', 'end', 'heard']);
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
  end: () => { calarLegenda(2500); sentir('neutral'); },
  // O aceno sai na hora: a resposta em voz ainda leva um ou dois segundos.
  heard: (m) => { dizer(m.text, true); corpo?.acenar(1); },
  board: (m) => { if (!daPagina) vida.fatos({ estado: m.state, espera: m.pending, equipe: m.agents?.length, vendas: vendas(m.today) }); if (m.state && palco.matches('.canto')) palco.dataset.estado = m.state; palco.classList.toggle('mexendo', Boolean(m.hands)); maos.textContent = m.hands ? `No seu PC: ${m.hands.step || 'começando'}` : ''; },
  crew: ({ spirits }) => { turma = spirits ?? []; corpo?.turma.contar(turma); },
  home: ({ you }) => {
    const fora = palco.classList.contains('ausente'); if (fora !== you) return;
    palco.classList.toggle('ausente', !you); corpo?.presente(you, SALTO);
    recebe.state(you ? conversa : {});
    if (!you) { saiu = performance.now(); calarLegenda(0); anel.tirar(); } else if (performance.now() - saiu > CUMPRIMENTA) setTimeout(() => corpo?.gesto('wave'), 1500);
  },
  outfit: ({ name }) => { localStorage.rikaRoupa = name; corpo?.roupa(name); },
  look: ({ name }) => { if (name !== personagem) { personagem = localStorage.rikaPersonagem = name; vestir(); } },
  // O painel único troca de tela sem recarregar; outra página qualquer segue o endereço.
  open: ({ url }) => { const destino = URL.parse(url); if (!/^https?:$/.test(destino?.protocol)) return; const aqui = DESTE_PAINEL.includes(destino.port) ? destino.pathname + destino.search : destino.href; if (document.dispatchEvent(new CustomEvent('abrir', { detail: aqui, cancelable: true }))) location.href = aqui; },
};
function conectar() {
  canal = new WebSocket(new URL('ws', aqui).href.replace(/^http/, 'ws'));
  canal.onopen = () => { espera = 1000; document.body.classList.add('rika-viva'); ola(); };
  // Enquanto ela está na área de trabalho, o que diz e faz acontece só lá.
  canal.onmessage = ({ data }) => { const m = JSON.parse(data); if (m.t === 'state') conversa = m; if (!(palco.classList.contains('ausente') && SO_DELA.has(m.t))) { recebe[m.t]?.(m); lar.receber(m); } };
  canal.onclose = () => { document.body.classList.remove('rika-viva'); corpo?.turma.perder(); recebe.home({ you: true }); lar.receber({ t: 'home', you: true }); desligarMicrofone(); voz.calar(); conversa = {}; recebe.state({}); setTimeout(conectar, espera); espera = Math.min(espera * 2, 30_000); };
}

async function ligarSom() { if (querSom() && !voz.ligada && await voz.ligar()) { marcar(botoes.som, true); ola(); } }
function desligarMicrofone() { if (!microfone.ligado) return; microfone.desligar(); enviar({ t: 'mic_off' }); marcar(botoes.mic, false); convidar(); }

botoes.som.addEventListener('click', async () => {
  const ligar = !voz.ligada; localStorage.rikaSom = ligar ? 'sim' : 'nao';
  if (ligar) await voz.ligar(); else await voz.desligar();
  marcar(botoes.som, voz.ligada); ola();
});
botoes.mic.addEventListener('click', async () => {
  if (microfone.ligado) { desligarMicrofone(); return; }
  if (!isSecureContext) { location.href = botoes.mic.dataset.seguro; return; }
  try { localStorage.rikaSom = 'sim'; await ligarSom(); await microfone.ligar(arquivo('microfone.js'), enviar, (nivel, s) => { botoes.mic.style.setProperty('--nivel', nivel.toFixed(2)); if (!palco.matches('.falando')) corpo?.escutar(nivel, s); }); marcar(botoes.mic, true); convidar(); dizer('Pode falar.'); calarLegenda(3000); } catch (erro) { microfone.desligar(); dizer(erro.name === 'NotAllowedError' ? 'O navegador não liberou o microfone.' : 'Não achei um microfone aqui.'); calarLegenda(5000); }
});
if (isSecureContext && navigator.mediaDevices?.getDisplayMedia) botoes.ver.addEventListener('click', async () => {
  try { enviar({ t: 'see', jpeg: await verTela() }); dizer('Estou vendo. Pode perguntar.'); calarLegenda(6000); } catch { /* ele desistiu de escolher a tela */ }
}); else botoes.ver.remove();

maos.addEventListener('click', () => enviar({ t: 'halt' }));
tela.addEventListener('click', (e) => { const quem = apontar(e), id = corpo?.turma.tocar(); if (id) { enviar({ t: 'crewtap', id }); return; } if (quem) return; enviar({ t: 'poke', kind: 'pat' }); if (!corpo?.ocupada()) vida.tocada(); });
// A página do painel sabe mais do que o quadro que o cérebro manda: quando ela conta, vale só ela.
palco.addEventListener('fatos', ({ detail }) => { daPagina = true; vida.fatos(detail); const nova = $('.precisa > .nova'); if (nova && nova !== vista) { vista = nova; mirar(nova, 2.2); } });
palco.addEventListener('tela', ({ detail }) => { telaAberta = detail; enviar({ t: 'screen', name: detail }); const aberta = $('.fora .tela'); if (aberta) mirar(aberta, 1.8); });
setInterval(() => { vida.passar(); danca.passar(); corpo?.animo(...vida.animo()); }, 5000);
// Ele escreve, ela lê.
campo?.addEventListener('input', () => mirar(campo, 1.6)); campo?.form.addEventListener('submit', () => corpo?.acenar(0.8));
palco.addEventListener('entregue', ({ detail }) => enviar({ t: 'wrote', text: detail }));
for (const sinal of ['pointermove', 'keydown', 'scroll']) addEventListener(sinal, vida.presente, { passive: true });
addEventListener('pointerdown', (e) => { if (!botoes.som.contains(e.target)) ligarSom(); });
addEventListener('pointermove', (e) => { ponteiro = [e.clientX, e.clientY]; olharPara(e.clientX, e.clientY); passou(e); apontar(e); }, { passive: true });
for (const sinal of ['focus', 'blur']) addEventListener(sinal, olhar);
document.addEventListener('visibilitychange', () => { olhar(); if (!document.hidden) vida.voltou(); else { vida.saiu(); if (!microfone.ligado) voz.calar(); } });

conectar();
const modelo = (nome) => arquivo(`${encodeURIComponent(nome)}.vrm`), primeira = personagem;
// Uma personagem que só existe no PC dele não está aqui: fica a de casa.
criarCorpo(tela, { modelo: modelo(primeira), reserva: modelo('neve'), roupa: localStorage.rikaRoupa, animacao: (nome) => arquivo(`anim/${nome}`), boca: () => { const visemas = voz.boca(); palco.voz = Math.min(1, visemas.reduce((a, b) => a + b, 0)); return visemas; }, brilho: () => palco.brilho, orbe: (onde) => { palco.orbe = onde; }, aoCarinho: () => { vida.presente(); enviar({ t: 'poke', kind: 'pat' }); }, calmo: () => calmo.matches })
  .then(async (c) => { corpo = c; if (personagem === primeira) morar(); else await vestir(); lar.entrar(c); if (turma.length) corpo.turma.contar(turma); if (palco.classList.contains('ausente')) corpo.presente(false); palco.classList.add('com-rika'); if (localStorage.rikaRoupa) corpo.roupa(localStorage.rikaRoupa); fetch(arquivo('anim/moments.json')).then((r) => (r.ok ? r.json() : {})).then((m) => { momentos = m; vida.acontecer('hello'); }).catch(() => corpo.gesto('wave')); })
  .catch((erro) => console.error('a Rika não apareceu:', erro));
