// O corpo dela no Minecraft. Recebe pedidos pela entrada, um JSON por linha, e conta o que acontece pela saída.
// Uso: node minecraft.mjs <servidor> <porta> <nome>
import { createInterface } from 'node:readline';
import { createRequire } from 'node:module';
import mineflayer from 'mineflayer';

const require = createRequire(import.meta.url), { pathfinder, Movements, goals } = require('mineflayer-pathfinder'), collectBlock = require('mineflayer-collectblock').plugin;
const [, , host, port, username] = process.argv;
const PERTO = 5, ALCANCE = 3.2, LONGE = 48, GOLPE = 620;
/** O que ele diz e o que o jogo chama. */
const NOMES = { madeira: /_log$/, tronco: /_log$/, pedra: /^(stone|cobblestone)$/, terra: /^(dirt|grass_block)$/, areia: /^sand$/, carvao: /coal_ore$/, ferro: /iron_ore$/, cobre: /copper_ore$/, ouro: /gold_ore$/, diamante: /diamond_ore$/, redstone: /redstone_ore$/, flor: /^(dandelion|poppy|cornflower|oxeye_daisy|allium)$/, trigo: /^wheat$/, abobora: /^pumpkin$/ };
const ITENS = { madeira: /_log$|_planks$/, tronco: /_log$/, pedra: /stone$/, terra: /^dirt$/, areia: /^sand$/, carvao: /^coal$/, ferro: /iron/, cobre: /copper/, ouro: /gold/, diamante: /^diamond/, comida: /^(bread|apple|cooked_.*|carrot|baked_potato)$/ };
const limpo = (t) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/s$/, '');
const conta = (event, dados = {}) => process.stdout.write(`${JSON.stringify({ event, ...dados })}\n`);

const bot = mineflayer.createBot({ host, port: Number(port), username, auth: 'offline', hideErrors: true });
bot.loadPlugin(pathfinder); bot.loadPlugin(collectBlock);
let tarefa = 0, alvo, golpeou = 0, vida = 20, sofreu = 0, noite, comendo = false, vivo = false;

const ele = () => Object.values(bot.players).filter((p) => p.username !== bot.username && p.entity).sort((a, b) => bot.entity.position.distanceTo(a.entity.position) - bot.entity.position.distanceTo(b.entity.position))[0];
const parar = () => { tarefa += 1; alvo = undefined; bot.pathfinder.setGoal(null); };
const seguir = () => { const p = ele(); if (!p) throw new Error('não vejo você por perto'); bot.pathfinder.setGoal(new goals.GoalFollow(p.entity, 2), true); return 'estou te seguindo'; };
const arma = () => bot.inventory.items().filter((i) => /_sword$|_axe$/.test(i.name)).sort((a, b) => forca(b) - forca(a))[0];
const forca = ({ name }) => ['wooden', 'golden', 'stone', 'iron', 'diamond', 'netherite'].findIndex((m) => name.startsWith(m)) * 2 + name.endsWith('_sword');
const inimigo = (raio) => bot.nearestEntity((e) => e.type === 'hostile' && e.position.distanceTo(bot.entity.position) < raio);

async function pegar(coisa, quantos) {
  const quer = NOMES[limpo(coisa)]; if (!quer) throw new Error(`não sei pegar ${coisa}`);
  const minha = (tarefa += 1), falta = Math.min(64, Math.max(1, quantos || 8)); let pegou = 0;
  while (pegou < falta && minha === tarefa) {
    const bloco = bot.findBlock({ matching: (b) => quer.test(b.name), maxDistance: LONGE });
    if (!bloco) { if (pegou) break; throw new Error(`não achei ${coisa} por perto`); }
    await bot.collectBlock.collect(bloco); if (minha === tarefa) pegou += 1;
  }
  return minha === tarefa ? `peguei ${pegou} de ${coisa}` : undefined;
}
async function dar(coisa) {
  const p = ele(); if (!p) throw new Error('não vejo você por perto');
  const itens = bot.inventory.items().filter((i) => !coisa || (ITENS[limpo(coisa)] ?? new RegExp(limpo(coisa))).test(i.name)); if (!itens.length) throw new Error(`não tenho ${coisa || 'nada'}`);
  await bot.pathfinder.goto(new goals.GoalNear(p.entity.position.x, p.entity.position.y, p.entity.position.z, 2)); await bot.lookAt(p.entity.position.offset(0, 1.2, 0));
  for (const i of itens) await bot.tossStack(i);
  return `te dei ${coisa || 'tudo que eu tinha'}`;
}
const pedidos = {
  seguir, parar: () => { parar(); return 'parei'; },
  vir: async () => { parar(); const p = ele(); if (!p) throw new Error('não vejo você por perto'); const { x, y, z } = p.entity.position; await bot.pathfinder.goto(new goals.GoalNear(x, y, z, 2)); return 'cheguei'; },
  pegar: (que, n) => { parar(); return pegar(que, n); }, dar: (que) => { parar(); return dar(que); },
  atacar: () => { alvo = inimigo(24); if (!alvo) throw new Error('não vejo nenhum monstro'); return undefined; },
  estado: () => undefined,
};
const mundo = () => ({ vida: Math.round(bot.health ?? 0), fome: Math.round(bot.food ?? 0), noite: bot.time?.isDay === false, perto: ele()?.username, monstro: inimigo(16)?.displayName, mochila: Object.fromEntries(bot.inventory.items().map((i) => [i.displayName, i.count]).slice(0, 12)) });

bot.once('spawn', () => {
  vivo = true; const m = new Movements(bot); m.allow1by1towers = false; m.canDig = false; bot.pathfinder.setMovements(m); bot.collectBlock.movements = new Movements(bot);
  conta('entrei', mundo());
  createInterface({ input: process.stdin }).on('line', async (linha) => {
    let p; try { p = JSON.parse(linha); } catch { return; }
    try { const fez = await pedidos[p.do]?.(p.que, Number(p.n)); if (fez) conta('fiz', { pedido: p.do, fez, ...mundo() }); else conta('estado', mundo()); }
    catch (erro) { process.stderr.write(`${p.do}: ${erro.stack}\n`); if (!/stopped|changed|cancel/i.test(`${erro.name} ${erro.message}`)) conta('falhei', { pedido: p.do, motivo: /não/.test(erro.message) ? erro.message : /path/i.test(erro.message) ? 'não achei caminho até lá' : 'não consegui' }); }
  }).on('close', () => { bot.quit(); process.exit(0); });
});
/** Ela se defende sozinha e persegue o que ele mandou atacar. */
bot.on('physicsTick', () => {
  if (alvo && !alvo.isValid) { alvo = undefined; bot.pathfinder.setGoal(null); conta('fiz', { pedido: 'atacar', fez: 'acabei com ele', ...mundo() }); }
  const quem = alvo ?? inimigo(PERTO); if (!quem || Date.now() - golpeou < GOLPE) return;
  if (quem.position.distanceTo(bot.entity.position) > ALCANCE) { if (alvo && !bot.pathfinder.goal) bot.pathfinder.setGoal(new goals.GoalFollow(alvo, 2), true); return; }
  golpeou = Date.now(); const a = arma(); if (a && bot.heldItem?.type !== a.type) bot.equip(a, 'hand').catch(() => {});
  bot.lookAt(quem.position.offset(0, (quem.height ?? 1.6) * 0.8, 0), true); bot.attack(quem);
});
bot.on('health', async () => {
  if (bot.health < vida - 1 && Date.now() - sofreu > 20_000) { sofreu = Date.now(); conta('apanhei', { de: inimigo(16)?.displayName, ...mundo() }); }
  vida = bot.health;
  const comida = bot.food < 15 && !comendo && bot.inventory.items().find((i) => ITENS.comida.test(i.name)); if (!comida) return;
  comendo = true; try { await bot.equip(comida, 'hand'); await bot.consume(); } catch {} comendo = false;
});
bot.on('death', () => { parar(); conta('morri'); });
bot.on('time', () => { const agora = bot.time.isDay === false; if (noite !== undefined && agora !== noite) conta(agora ? 'anoiteceu' : 'amanheceu', mundo()); noite = agora; });
bot.on('entityDead', (e) => { if (e.type === 'player' && e.username !== bot.username) conta('ele_morreu', { quem: e.username }); });
bot.on('chat', (quem, texto) => { if (quem !== bot.username) conta('chat', { quem, texto: texto.slice(0, 300) }); });
bot.on('kicked', (r) => conta('sai', { motivo: JSON.stringify(r).slice(0, 200) })); bot.on('error', (e) => { if (!vivo) conta('sai', { motivo: e.code ?? e.message }); });
bot.on('end', () => { conta('fim'); process.exit(0); });
