import { criarCorpo } from './corpo.js';
import { Microfone, Voz, verTela } from './som.js';

const $ = (busca) => document.querySelector(busca), aqui = new URL('.', import.meta.url), arquivo = (nome) => new URL(nome, aqui).href;
const palco = $('.reator'), tela = $('canvas.rika'), legenda = $('.rika-fala'), maos = $('.rika-maos'), DESTE_PAINEL = ['8723', '8725'], botoes = { mic: $('.rika-mic'), som: $('.rika-som'), ver: $('.rika-ver') }, voz = new Voz(), microfone = new Microfone();
const calmo = matchMedia('(prefers-reduced-motion: reduce)'), querSom = () => localStorage.rikaSom !== 'nao';
let personagem = localStorage.rikaPersonagem ?? 'rika', corpo, canal, espera = 1000, some;

const enviar = (msg) => { if (canal?.readyState === 1) canal.send(JSON.stringify(msg)); }, ola = () => enviar({ t: 'hello', version: '1', body: 'painel', audio: voz.ligada });
function dizer(texto, dele = false) { clearTimeout(some); legenda.textContent = texto; legenda.classList.toggle('dele', dele); }
const calarLegenda = (ms) => { clearTimeout(some); some = setTimeout(() => { legenda.textContent = ''; }, ms); };
const marcar = (botao, ligado) => { botao.setAttribute('aria-pressed', ligado); };

const vestir = () => corpo?.vestir(modelo(personagem)).catch(() => {});

const recebe = {
  state: (m) => { corpo?.estado(m); palco.classList.toggle('ouvindo', Boolean(m.listening)); palco.classList.toggle('pensando', Boolean(m.thinking && !m.speaking)); palco.classList.toggle('falando', Boolean(m.speaking)); },
  say: (m) => { dizer(m.text); corpo?.humor(m.emotion); },
  emotion: (m) => corpo?.humor(m.name),
  gesture: (m) => corpo?.gesto(m.name),
  audio: (m) => voz.tocar(m),
  stop: () => voz.calar(),
  end: () => { calarLegenda(2500); corpo?.humor('neutral'); },
  heard: (m) => dizer(m.text, true),
  board: (m) => { if (m.state && palco.matches('.canto')) palco.dataset.estado = m.state; palco.classList.toggle('mexendo', Boolean(m.hands)); maos.textContent = m.hands ? `No seu PC: ${m.hands.step || 'começando'}` : ''; },
  look: ({ name }) => { if (name !== personagem) { personagem = localStorage.rikaPersonagem = name; vestir(); } },
  open: ({ url }) => { const destino = URL.parse(url); if (!/^https?:$/.test(destino?.protocol)) return; location.href = DESTE_PAINEL.includes(destino.port) ? destino.pathname + destino.search : destino.href; },
};
function conectar() {
  canal = new WebSocket(new URL('ws', aqui).href.replace(/^http/, 'ws'));
  canal.onopen = () => { espera = 1000; document.body.classList.add('rika-viva'); ola(); };
  canal.onmessage = ({ data }) => { const m = JSON.parse(data); recebe[m.t]?.(m); };
  canal.onclose = () => { document.body.classList.remove('rika-viva'); desligarMicrofone(); voz.calar(); recebe.state({}); setTimeout(conectar, espera); espera = Math.min(espera * 2, 30_000); };
}

async function ligarSom() { if (querSom() && !voz.ligada && await voz.ligar()) { marcar(botoes.som, true); ola(); } }
function desligarMicrofone() { if (!microfone.ligado) return; microfone.desligar(); enviar({ t: 'mic_off' }); marcar(botoes.mic, false); }

botoes.som.addEventListener('click', async () => {
  const ligar = !voz.ligada; localStorage.rikaSom = ligar ? 'sim' : 'nao';
  if (ligar) await voz.ligar(); else await voz.desligar();
  marcar(botoes.som, voz.ligada); ola();
});
botoes.mic.addEventListener('click', async () => {
  if (microfone.ligado) { desligarMicrofone(); return; }
  if (!isSecureContext) { location.href = botoes.mic.dataset.seguro; return; }
  try { localStorage.rikaSom = 'sim'; await ligarSom(); await microfone.ligar(arquivo('microfone.js'), enviar); marcar(botoes.mic, true); dizer('Pode falar.'); calarLegenda(3000); } catch (erro) { microfone.desligar(); dizer(erro.name === 'NotAllowedError' ? 'O navegador não liberou o microfone.' : 'Não achei um microfone aqui.'); calarLegenda(5000); }
});
if (isSecureContext && navigator.mediaDevices?.getDisplayMedia) botoes.ver.addEventListener('click', async () => {
  try { enviar({ t: 'see', jpeg: await verTela() }); dizer('Estou vendo. Pode perguntar.'); calarLegenda(6000); } catch { /* ele desistiu de escolher a tela */ }
}); else botoes.ver.remove();

maos.addEventListener('click', () => enviar({ t: 'halt' }));
tela.addEventListener('click', () => { enviar({ t: 'poke', kind: 'pat' }); });
addEventListener('pointerdown', (e) => { if (!botoes.som.contains(e.target)) ligarSom(); });
addEventListener('pointermove', (e) => { const r = tela.getBoundingClientRect(); corpo?.olhar(Math.max(-1, Math.min(1, (e.clientX - r.left - r.width / 2) / innerWidth * 2)), Math.max(-0.6, Math.min(0.6, -(e.clientY - r.top - r.height * 0.35) / innerHeight * 1.4))); }, { passive: true });
document.addEventListener('visibilitychange', () => { if (document.hidden && !microfone.ligado) voz.calar(); });

conectar();
const modelo = (nome) => arquivo(`${encodeURIComponent(nome)}.vrm`), primeira = personagem;
// Uma personagem que só existe no PC dele não está aqui: fica a de casa.
criarCorpo(tela, { modelo: modelo(primeira), reserva: modelo('rika'), animacao: (nome) => arquivo(`anim/${nome}`), boca: () => { const visemas = voz.boca(); palco.voz = Math.min(1, visemas.reduce((a, b) => a + b, 0)); return visemas; }, brilho: () => palco.brilho, calmo: () => calmo.matches })
  .then((c) => { corpo = c; palco.classList.add('com-rika'); corpo.gesto('wave'); if (personagem !== primeira) vestir(); })
  .catch((erro) => console.error('a Rika não apareceu:', erro));
