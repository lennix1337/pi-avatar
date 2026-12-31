import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import { VRMAnimationLoaderPlugin, VRMLookAtQuaternionProxy } from '@pixiv/three-vrm-animation';
import { AmbientLight, Color, CustomBlending, DirectionalLight, Mesh, Object3D, OneMinusSrcAlphaFactor, PerspectiveCamera, PointLight, Quaternion, RingGeometry, Scene, ShaderMaterial, Timer, Vector3, WebGLRenderer, ZeroFactor } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import poses from '../../poses.json';
import { envolver, ossosDoAbraco } from './abraco.js';
import { chaves, criarAderecos } from './aderecos.js';
import { criarBichinho } from './bichinho.js';
import { criarCabelo } from './cabelo.js';
import { FORTES, criarCaras } from './caras.js';
import { criarCorpoLivre, lerMovimento, roteiroDeMostrar } from './corpolivre.js';
import { criarLuz } from './luz.js';
import { criarMagia } from './magia.js';
import { criarMovimentos } from './movimentos.js';
import { NA_FRENTE } from './morar.js';
import { criarPresenca, mola } from './presenca.js';
import { criarRoupas, respiro } from './roupas.js';
import { criarSolido } from './solido.js';
import { CABECA } from './quarto.js';
import { criarTurma } from './turma.js';

const { sin, exp, random, abs, PI, min, max } = Math, limitar = (x, teto) => max(0, min(x, teto));
/** Os traços do rosto que os modelos do VRoid têm à parte (sobrancelha, olho, boca), os que as emoções usam. */
const TRACOS = [...new Set([...Object.values(poses.emotions).flatMap((e) => Object.keys(e.shapes ?? {})), ...FORTES])];
const VOGAIS = ['aa', 'ih', 'ou', 'ee', 'oh'], CARAS = ['happy', 'angry', 'sad', 'relaxed', 'surprised'], NEUTRA = { expr: [0, 0, 0, 0, 0], shapes: {}, lids: 0, blush: 0, gloom: 0, head: [0, 0, 0], chest_pitch: 0 };
/** Saia larga: quanto abrir os braços caídos, em radianos, para as mãos não entrarem no tecido. */
const ABRE_BRACOS = { Neve: 0.2, Carmim: 0.1 };
/** Onde a mão dele faz carinho: centro acima da base da cabeça e raio, em metros. */
const CAFUNE = { acima: 0.1, raio: 0.15 };
/** Com ele por perto, o repouso também roda a 60 quadros por segundo; depois disso, a 30. */
const PERTO_S = 25;
/** O orbe que ela segura, em metros: raio, quanto fica abaixo da base da cabeça e à frente do corpo. */
const ORBE = { raio: 0.19, abaixo: 0.41, frente: 0.22 };
/** Lugar e forma do orbe: desvio em metros, tamanho, quanto estica para os lados e agitação. No gesto ele desce e encolhe, para as mãos aparecerem. */
const PARADO = [0, 0, 0, 1, 1, 0], DE_LADO = [0, -0.115, 0, 0.6, 1, 0], FALANDO = [0, -0.02, 0, 0.9, 1, 0];
/** Da base da cabeça ao orbe, mais a folga acima do que ela ergue. */
const ACIMA = 0.45;
/** Vir da área de trabalho e voltar para lá, em segundos, e de quão abaixo ela surge, em metros. */
const CHEGA = 1.05, SAI = 0.6, FUNDO = 0.5;
const CAMPO = 22, LONGE = 2.35, MEIA_TELA = LONGE * Math.tan((CAMPO * PI) / 360);

/**
 * Desenha a Rika na tela dada. Com `data-orbe="x y raio"` na tela (centro em partes da largura e da altura, raio em partes da altura),
 * ela segura o orbe que a página desenha ali: a câmera casa os dois tamanhos, as mãos o envolvem e `brilho()` diz a força e a cor da luz dele.
 * `orbe({ x, y, largo, alto, agito, gelo })` conta onde ela o levou, com que forma, em raios dele parado ali, e quanto ela o congelou.
 * `aoCarinho()` avisa que ele fez carinho na cabeça dela por um tempo.
 * `boca()` devolve os cinco visemas do instante; `animacao(arquivo)`, o endereço de um arquivo de models/anim.
 */
export async function criarCorpo(tela, { modelo, reserva, roupa, animacao, boca, calmo, brilho, orbe: contar = () => {}, aoCarinho = () => {} }) {
  const pintor = new WebGLRenderer({ canvas: tela, alpha: true, antialias: true, powerPreference: 'low-power' }), cena = new Scene(), camera = new PerspectiveCamera(CAMPO, 1, 0.1, 20), tempo = new Timer(), luz = new DirectionalLight(0xffffff, 2.6), ambiente = new AmbientLight(0xbfe6ff, 0.9), clarao = new PointLight(0x74dfff, 0, 0, 1.4);
  const pintura = criarLuz(luz); pintor.shadowMap.enabled = true; cena.add(luz, ambiente, clarao);
  const carregador = new GLTFLoader(); carregador.register((p) => new VRMLoaderPlugin(p)); carregador.register((p) => new VRMAnimationLoaderPlugin(p));
  const alvo = new Object3D(), baixa = new Vector3(), nuca = new Vector3(), frente = new Vector3(), giro = new Quaternion(), dedo = new Vector3(), daJanela = new Color(), cabelo = criarCabelo(), solido = criarSolido(), presenca = criarPresenca(); cena.add(alvo);
  /** Onde ela está no quarto (`morar.js`): longe da frente, solta o orbe e o corpo todo muda de lugar. */
  let casa = NA_FRENTE, fundo = false, morada, servico;
  let vrm, osso, tracos = {}, caras = criarCaras(), cabeca, abre = 0, fichas = {}, formas = {}, afasta = 1, direita = 0, gelo = 0; const orbe = new Vector3(), luzDele = [...PARADO], presa = {};
  /** The scene of a file of `models` next to hers, painted and warm. */
  const cenaDe = async (nome) => { const { scene } = await carregador.loadAsync(new URL(nome, modelo).href); arrumar(scene); await aquecer([scene]); return scene; };
  const aderecos = criarAderecos({ carregar: cenaDe, formas: () => formas, sangue: () => vrm?.magia === 'blood', osso: (nome) => osso(nome) ?? osso('chest'), camera }), vao = furo(), magia = criarMagia({ sangue: () => vrm?.magia === 'blood', grupo: aderecos.grupo, osso: (nome) => osso(nome) ?? osso('chest'), camera, altura: () => pintor.domElement.height }); cena.add(aderecos.grupo, vao);
  const bichinho = criarBichinho({ grupo: aderecos.grupo, osso: (nome) => osso(nome), sangue: () => vrm?.magia === 'blood', cabeca: () => cabeca, carregar: cenaDe });
  const turma = criarTurma({ grupo: aderecos.grupo, osso: (nome) => osso(nome), camera, altura: () => pintor.domElement.height, cabeca: () => cabeca, gesto: (nome) => { if (vinda.aqui && !(estado.speaking || movimentos.emCena().some((c) => c.papel === 'gesto' && !c.saindo))) { morada?.chamar(); movimentos.gesto(nome); } } });
  const movimentos = criarMovimentos({ catalogo: () => fichas, comOrbe: () => Boolean(tela.dataset.orbe) && !casa.longe, baixar: async (nome) => (await carregador.loadAsync(animacao(`${nome}.vrma`))).userData.vrmAnimations[0] });
  const carregar = async (endereco) => { const { userData: { vrm: dela }, asset, parser } = await carregador.loadAsync(endereco), { magic: magia, form: forma } = asset.extras ?? {}; return Object.assign(dela, { magia, forma: forma === undefined ? undefined : await parser.getDependency('accessor', forma) }); };
  /** Uma textura por quadro e os programas fora da linha principal: a página não trava quando a roupa entra. */
  async function aquecer(malhas) { const fotos = new Set(); for (const m of malhas) m.traverse((o) => { for (const f of [o.material ?? []].flat()) for (const { value } of Object.values(f.uniforms ?? {})) if (value?.isTexture) fotos.add(value); }); for (const f of fotos) { pintor.initTexture(f); await respiro(); } for (const m of malhas) await pintor.compileAsync(m, camera, cena); }
  const roupas = criarRoupas({ carregar, endereco: (nome) => new URL(nome, modelo).href, arrumar: (malhas) => malhas.forEach(arrumar), aquecer, cabelo });
  /** Nada dela some na beira da tela, e recortes ficam lisos. */
  function arrumar(raiz) { raiz.traverse((o) => { o.frustumCulled = false; for (const m of [o.material ?? []].flat()) if (m.alphaTest > 0 && !m.transparent) m.alphaToCoverage = true; }); pintura.vestir(raiz); }
  async function vestir(endereco) {
    const nova = await carregar(endereco), antes = vrm; vrm = nova; VRMUtils.rotateVRM0(vrm);
    if (antes) { cena.remove(antes.scene); VRMUtils.deepDispose(antes.scene); }
    VRMUtils.combineSkeletons(vrm.scene);
    vrm.scene.add(Object.assign(new VRMLookAtQuaternionProxy(vrm.lookAt), { name: 'olhar' }));
    osso = (nome) => vrm.humanoid.getNormalizedBoneNode(nome); limpos.clear(); tracos = acharTracos(vrm.scene); abre = ABRE_BRACOS[vrm.meta?.name] ?? 0;
    arrumar(vrm.scene); solido.vestir(vrm); cabelo.vestir(vrm); await roupas.dona(vrm, decodeURIComponent(new URL(endereco).pathname.split('/').pop().replace(/\.vrm$/, '')));
    await movimentos.vestir(vrm); cena.add(vrm.scene); vrm.update(0);
    cabeca = osso('head').getWorldPosition(nuca).y; vrm.lookAt.target = alvo;
  }
  if (roupa) roupas.querer(roupa);
  const limpos = new Map(); await vestir(modelo).catch(() => vestir(reserva));

  const cara = structuredClone(NEUTRA), molas = Object.fromEntries(TRACOS.map((t) => [t, { x: 0, v: 0 }])), mira = { x: 0, y: 0, ate: 0 }, relance = { x: 0, y: 0 }, tremor = { x: 0, y: 0 }, olhos = { x: 0, y: 0 }, pescoco = { x: 0, y: 0, vx: 0, vy: 0 };
  let estado = {}, piscar = 2, sacada = 0, micro = 0, chamada, ultimo = 0, enfase = 0, voz = 0, carinho = 0, lado = 0, afago = -9, perto = -99, mimada = -99;
  const relogio = () => performance.now() / 1000;
  const guardar = (o) => { if (!limpos.has(o)) limpos.set(o, o.quaternion.clone()); };
  const some = (nome, x, y, z) => { const o = osso(nome); if (o) { guardar(o); o.rotation.x += x; o.rotation.y += y; o.rotation.z += z; } };

  const livre = criarCorpoLivre({ osso: (nome) => osso(nome), guardar });

  /** Ela é uma só: `aqui` diz se está nesta página; `espera`, quanto falta para sair da área de trabalho; `lugar` vai de 0 (fora) a 1. */
  const vinda = { aqui: true, espera: 0, lugar: 1, neve: { tempo: 9, peso: 1, ficha: { fx: [{ kind: 'swirl', bone: 'chest', at: [0, -0.05, 0.05], from: 0, until: 1.5, count: 70, size: 0.42 }, { kind: 'dust', bone: 'chest', at: [0, 0, 0.1], from: 0.15, until: 1.5, count: 110, size: 0.6 }] } } };
  /** Salta para dentro da página e para fora dela; devolve quanto as mãos já podem segurar. */
  function passar(dt) {
    vinda.neve.tempo += dt; if (vinda.aqui && (vinda.espera -= dt) > 0) return 0;
    const antes = vinda.lugar; vinda.lugar = min(1, max(0, antes + (vinda.aqui ? dt / CHEGA : -dt / SAI))); if (vinda.aqui && antes === 0) vinda.neve.tempo = 0;
    // Chegando, sobe com o impulso do salto, passa um pouco do lugar e assenta; saindo, toma impulso e desce.
    const p = vinda.lugar, sobra = 1.4, q = p - 1, sobe = calmo() ? 1 : vinda.aqui ? 1 + (sobra + 1) * q ** 3 + sobra * q ** 2 : 1 - (1 - p) ** 2 * 1.25 + 0.25 * (1 - p); situar(sobe);
    tela.style.opacity = p === 1 ? '' : min(1, vinda.aqui ? p * 3.5 : p * 1.6); tela.style.transition = p === 1 ? '' : 'none';
    return vinda.aqui ? max(0, min(1, (p - 0.45) / 0.55)) ** 2 * (3 - 2 * max(0, min(1, (p - 0.45) / 0.55))) : max(0, p * 2 - 1);
  }

  /** Põe o corpo no lugar do quarto em que ela está, e a luz da janela nela. */
  function situar(sobe) {
    const { x, y, z, vira, longe } = casa, s = vrm.scene; s.position.set(x, (sobe - 1) * FUNDO + y, z); s.rotation.y = vrm.meta.metaVersion === '0' ? PI + vira : vira;
    // Lá atrás ela aparece menor e mais inteira: a barra do desenho some mais embaixo.
    if (longe > 0.5 !== fundo) { fundo = !fundo; tela.style.maskImage = fundo && tela.dataset.orbe ? 'linear-gradient(#000 66%, transparent 84%)' : ''; }
  }

  function mexer(dt, agora) {
    const suave = (de, para, ritmo) => de + (para - de) * (1 - exp(-dt * ritmo)), quieto = calmo();
    // O mixer só reescreve o osso cujo valor mudou: sem desfazer, a soma do quadro anterior ficaria e a cabeça giraria sem parar.
    for (const [o, antes] of limpos) o.quaternion.copy(antes);
    limpos.clear(); livre.desfazer(); casa = morada?.mover(dt, agora) ?? NA_FRENTE; movimentos.mover(dt, quieto); const segura = passar(dt) * (1 - casa.longe);
    // Nos clipes em que o rosto vira de propósito, os olhos vão junto em vez de ficar presos no cursor.
    const emCena = movimentos.emCena(), inventados = emCena.filter((c) => c.livre); livre.tronco(inventados);
    const solto = emCena.reduce((m, c) => max(m, c.ficha.turns ? c.peso : 0), casa.alheia);
    const doGesto = emCena.findLast((c) => c.ficha.face && !c.saindo), humor = presenca.feicao(agora), feicao = doGesto ? { ...NEUTRA, ...poses.emotions[doGesto.ficha.face] } : carinho > 0.5 ? { ...NEUTRA, ...poses.emotions.happy } : humor;
    // Com os traços à parte, cada emoção usa os dela; sem eles, vale a mistura das cinco expressões do formato VRM.
    const comTracos = Boolean(tracos.BRW_Angry), dele = comTracos ? feicao.shapes ?? {} : {};
    cara.expr = cara.expr.map((v, i) => suave(v, comTracos ? 0 : feicao.expr?.[i] ?? 0, 7)); for (const t of TRACOS) cara.shapes[t] = mola(molas[t], dele[t] ?? 0, dt); cara.head = cara.head.map((v, i) => suave(v, humor.head?.[i] ?? 0, 5)); cara.lids = suave(cara.lids, feicao.lids ?? 0, 7); cara.blush = suave(cara.blush, max(feicao.blush ?? 0, carinho * 0.8), 2.8); cara.gloom = suave(cara.gloom, feicao.gloom ?? 0, 3.5); cara.chest_pitch = suave(cara.chest_pitch, humor.chest_pitch ?? 0, 5);

    // Olhar: os olhos saltam para o alvo e o pescoço chega depois, com inércia.
    if ((sacada -= dt) < 0) { sacada = 1.4 + random() * 3.4; const volta = random() < 0.55; relance.x = volta ? 0 : (random() - 0.5) * 0.4; relance.y = volta ? 0 : (random() - 0.5) * 0.2; if (abs(relance.x - olhos.x) > 0.16 && piscar > 0.4) piscar = 0; }
    if ((micro -= dt) < 0) { micro = 0.25 + random() * 0.9; const k = quieto ? 0 : 0.022; tremor.x = (random() - 0.5) * k; tremor.y = (random() - 0.5) * k; }
    const segue = agora < mira.ate, pensa = estado.thinking && !estado.speaking, x = pensa ? 0.34 : segue ? mira.x : relance.x, y = pensa ? 0.3 : segue ? mira.y : relance.y;
    olhos.x = suave(olhos.x, x + tremor.x, 24); olhos.y = suave(olhos.y, y + tremor.y, 24);
    const tensao = 4.2, passo = (eixo, para) => { const v = `v${eixo}`; pescoco[v] += (tensao * tensao * (para - pescoco[eixo]) - 2 * tensao * pescoco[v]) * dt; pescoco[eixo] += pescoco[v] * dt; };
    passo('x', x * (1 - solto)); passo('y', y * (1 - solto));
    some('head', cara.head[0] - pescoco.y * 0.2 + (estado.listening ? 0.03 : 0), cara.head[1] + pescoco.x * 0.3, cara.head[2]);
    some('neck', -pescoco.y * 0.06, pescoco.x * 0.13, 0);
    // O tronco acompanha o olhar, atrasado e pouco: só a cabeça virando parece boneca.
    some('chest', 0, pescoco.x * 0.055, 0); some('spine', 0, pescoco.x * 0.03, 0);
    if (!quieto) { const c = presenca.corpo(agora, dt, estado.speaking); some('head', c.x, c.y, c.z); some('neck', c.x * 0.4, c.y * 0.4, c.z * 0.5); some('chest', 0, c.peito, c.tomba); }
    carinho = suave(carinho, agora - afago < 0.45 && !estado.speaking ? 1 : 0, agora - afago < 0.45 ? 2.2 : 1.6); if (carinho > 0.01) { some('head', 0.07 * carinho, 0, -lado * 0.13 * carinho); some('neck', 0.03 * carinho, 0, -lado * 0.06 * carinho); }
    if (carinho > 0.8 && agora - mimada > 25) { mimada = agora; aoCarinho(); caras.talvez('cat', 0.35); }

    const visemas = boca(), fala = visemas.reduce((a, b) => a + b, 0), rosto = vrm.expressionManager, [aberta, redonda, esquerdo, direito] = expressao(emCena, fala);
    // A cabeça acentua as sílabas fortes da própria voz.
    voz = suave(voz, fala, 14); enfase = suave(enfase, max(0, voz - 0.35), 5); some('chest', cara.chest_pitch + enfase * 0.02, 0, 0); if (!quieto) some('head', enfase * 0.075 * presenca.viveza, 0, 0);
    if (abre) for (const [lado, s] of [['left', 1], ['right', -1]]) { frente.set(s, 0, 0).applyQuaternion(osso(`${lado}UpperArm`).quaternion); const caido = min(1, max(0, (-frente.y - 0.72) / 0.2)); if (caido) some(`${lado}UpperArm`, 0, 0, s * abre * caido); }

    if (tela.dataset.orbe) segurar(emCena, suave, agora, quieto, segura);
    livre.bracos(inventados);
    // Só o que segura o orbe, ou uma coisa no lugar certo, fica onde está; o resto desvia do corpo.
    solido.acomodar(dt, ['left', 'right'].map((nome) => max(presa[nome] ?? 0, inventados.reduce((m, c) => max(m, livre.ocupa(c, nome)), 0))), guardar);
    alvo.position.set(olhos.x * 1.6, cabeca + olhos.y * 1.1, 2.2);
    if (solto) { const c = osso('head'); c.getWorldPosition(nuca); frente.set(0, 0, 2.2).applyQuaternion(c.getWorldQuaternion(giro)).add(nuca); alvo.position.lerp(frente, solto); }
    cabelo.mover(agora, quieto);

    // Rosto cheio de alegria já abre a boca do modelo; falando, ela cede lugar aos visemas.
    CARAS.forEach((nome, i) => rosto.setValue(nome, cara.expr[i] * (fala > 0.05 ? 0.55 : 0.8)));
    VOGAIS.forEach((nome, i) => rosto.setValue(nome, min(1, visemas[i] + (i === 0 ? aberta : i === 4 ? redonda : 0))));
    piscar -= dt; if (piscar < -0.16) piscar = random() < 0.16 ? 0.09 : 1.6 + random() * 4.2;
    // Olhando para baixo, os cantos de fora do olho e da sobrancelha sobem na tela, e um rosto calmo encara. O desenho os vira para o outro lado.
    baixa.set(0, 0, 1); for (const n of ['head', 'neck', 'upperChest', 'chest', 'spine', 'hips']) { const o = osso(n); if (o) baixa.applyQuaternion(o.quaternion); }
    const curva = max(0, min(1, (-baixa.y - 0.20) / 0.35)), curvada = curva * curva * (3 - 2 * curva);
    // Para piscar um olho só, o outro fica aberto, por mais alegre que ela esteja. Sorriso, alegria, piscada e gesto fecham o olho inteiro cada um: juntos, nunca mais que isso, ou a pálpebra seguiria pela bochecha.
    const riso = min(1, cara.expr[0] * (fala > 0.05 ? 0.55 : 0.8)), alegre = limitar((cara.shapes.EYE_Joy ?? 0) * (1 - abs(esquerdo - direito)), 1 - riso), alegreE = limitar((cara.shapes.EYE_Joy_L ?? 0) * (1 - abs(esquerdo - direito)), 1 - riso - alegre);
    const palpebra = limitar(max(cara.lids, piscar < 0 ? sin((-piscar / 0.16) * PI) : 0) * (1 - max(esquerdo, direito)), 1 - riso - alegre - alegreE), ambos = riso + alegre + palpebra, fechaE = limitar(esquerdo, 1 - ambos - alegreE), fechaD = limitar(direito, 1 - ambos), aberto = 1 - min(1, ambos + min(alegreE + fechaE, fechaD));
    // A sobrancelha sobe na sílaba forte, menos quando o rosto está fechado.
    const sobrancelha = quieto ? 0 : min(0.4, enfase * 0.9) * (1 - min(1, cara.shapes.BRW_Angry * 1.4)), cede = 1 - 0.8 * min(1, fala * 1.4 + aberta + redonda); for (const t of TRACOS) for (const [malha, i] of tracos[t] ?? []) malha.morphTargetInfluences[i] = t === 'BRW_Surprised' ? cara.shapes[t] + sobrancelha : t === 'BRW_Angry' || t === 'EYE_Angry' ? cara.shapes[t] * (1 - 0.7 * curvada) : t === 'BRW_Sorrow' ? max(cara.shapes[t], 0.9 * curvada) : t === 'EYE_Sorrow' ? max(cara.shapes[t], 1.6 * curvada) * aberto : t === 'EYE_Joy' ? alegre : t === 'EYE_Joy_L' ? alegreE : cara.shapes[t] * (t.startsWith('MTH') ? cede : t.startsWith('EYE') && t !== 'EYE_Small' ? aberto : 1);
    rosto.setValue('blink', palpebra); rosto.setValue('blinkLeft', fechaE); rosto.setValue('blinkRight', fechaD);
    // A strong face takes the place of all that.
    const forte = tracos.EYE_Wide && caras.mover(dt); if (forte) { const { cara: outra, quanto } = forte; for (const nome of [...CARAS, ...VOGAIS, 'blinkLeft', 'blinkRight']) rosto.setValue(nome, 0); rosto.setValue('blink', outra.lids ?? 0); for (const t of TRACOS) for (const [malha, i] of tracos[t] ?? []) malha.morphTargetInfluences[i] = (outra.shapes[t] ?? 0) * quanto; some('head', forte.recuo, 0, forte.treme); }
    const geada = roupas.mover(dt, vinda.lugar === 1 && !casa.longe && !estado.speaking && !estado.thinking && !emCena.some((c) => c.papel === 'gesto'), cabeca, () => { if (quieto || !fichas.twirl) return false; movimentos.gesto('twirl'); return true; });
    vrm.update(dt); solido.mangas(); solido.pontas(); pintura.mover(osso('hips').getWorldPosition(nuca), forte ? forte.cara.blush ?? 0 : cara.blush, forte ? forte.cara.gloom ?? 0 : cara.gloom); morada?.acompanhar(dt); turma.mover(dt, quieto); bichinho.mover(dt, Boolean(estado.speaking || estado.thinking) || emCena.some((c) => c.papel === 'gesto'), casa.longe > 0.2 || !vinda.aqui, quieto); enquadrar(emCena, suave); aderecos.mostrar(emCena); magia.mostrar([...emCena, ...(quieto ? [] : [...discretos(dt, suave), vinda.neve, ...flocosDaTroca(geada, dt)])]);
    return vinda.lugar < 1 || roupas.trocando() || fala > 0 || emCena.some((c) => c.papel !== 'casa') || segue || carinho > 0.02 || casa.andando || agora - perto < PERTO_S;
  }
  /** Magia do dia a dia, bem pequena: espíritos em volta do orbe enquanto ela pensa ou de vez em quando, e geada de madrugada. */
  const espiritos = { tempo: 0, peso: 0, falta: 90, ficha: { fx: [{ kind: 'spirits', bone: 'hips', at: [0, 0.03, 0.2], from: 0, until: 1e6, count: 6, size: 0.37 }] } }, frio = { tempo: 0, peso: 0, ficha: { fx: [...['left', 'right'].map((lado) => ({ kind: 'frost', bone: `${lado}LowerArm`, at: [lado === 'left' ? 0.17 : -0.17, 0, 0], from: 0, until: 1e6, count: 9, size: 0.075 }))] } };
  function discretos(dt, suave) {
    const hora = new Date().getHours(), noite = hora >= 23 || hora < 6, visita = (espiritos.falta -= dt) < 0; if (espiritos.falta < -25) espiritos.falta = 180 + random() * 180;
    espiritos.peso = suave(espiritos.peso, (estado.thinking && !estado.speaking) || visita ? 1 : 0, 1.6); espiritos.tempo += dt;
    if (!noite) return espiritos.peso > 0.01 ? [espiritos] : [];
    frio.peso = suave(frio.peso, 1, 0.5); frio.tempo += dt;
    return [espiritos, frio].filter((c) => c.peso > 0.01);
  }
  /** Os flocos que sobem com a geada enquanto ela troca de roupa. */
  const subindo = { tempo: 0, peso: 1, ficha: { fx: [{ kind: 'swirl', bone: 'hips', at: [0, 0, 0], from: 0, until: 1.6, count: 80, size: 0.4 }, { kind: 'dust', bone: 'chest', at: [0, 0, 0.1], from: 0.35, until: 1.9, count: 90, size: 0.7 }] } };
  function flocosDaTroca(geada, dt) { if (!geada || geada.p === 0) { subindo.tempo = 0; return []; } subindo.tempo += dt; subindo.ficha.fx[0].at[1] = geada.y - osso('hips').getWorldPosition(nuca).y; return [subindo]; }
  /** Boca e pálpebras que o próprio movimento pede: bocejo, bico, piscadela. Falando, a boca é da voz. */
  function expressao(emCena, fala) {
    const r = [0, 0, 0, 0];
    for (const { ficha, tempo, peso } of emCena) for (const [trilha, de] of [[ficha.mouth, 0], [ficha.eyes, 2]]) if (trilha) chaves(trilha, tempo).forEach((v, i) => { r[de + i] = max(r[de + i], v * peso * (de || fala < 0.05 ? 1 : 0)); });
    return r;
  }
  /** As duas mãos ficam no orbe; falando, a direita se solta para gesticular, e um gesto pedido solta as duas. Nos movimentos com o orbe, o clipe leva as mãos e o orbe junto. */
  function segurar(emCena, suave, agora, quieto, segura) {
    const solta = (c) => (c.papel === 'gesto' && c.ficha.arms !== false) || (c.papel === 'acaso' && (c.alcance[0] > 0 || c.ficha.orb)), gesto = (nome) => emCena.reduce((m, c) => max(m, c.livre ? livre.ocupa(c, nome) : solta(c) ? c.peso : 0), 0);
    direita = suave(direita, estado.speaking && !quieto ? 1 : 0, 3);
    const quer = PARADO.map((v, i) => v + (FALANDO[i] - v) * direita); for (const c of emCena) if (c.ficha.orb || (c.papel === 'gesto' && c.ficha.arms !== false)) (c.ficha.orb ? chaves(c.ficha.orb, c.tempo) : DE_LADO).forEach((v, i) => { quer[i] += (v - quer[i]) * c.peso; });
    quer.forEach((v, i) => { luzDele[i] = v; }); gelo = emCena.reduce((m, c) => (c.ficha.ice ? max(m, chaves(c.ficha.ice, c.tempo)[0] * c.peso) : m), 0);
    orbe.set(luzDele[0], cabeca - ORBE.abaixo + luzDele[1], ORBE.frente + luzDele[2]);
    for (const [nome, s] of [['left', 1], ['right', -1]]) {
      for (const o of ossosDoAbraco(nome)) if (osso(o)) guardar(osso(o));
      const peso = segura * (1 - gesto(nome)) * (s < 0 ? 1 - direita : 1); presa[nome] = peso; if (peso > 0.001) envolver({ osso, nome, s, centro: orbe, raio: ORBE.raio * luzDele[3], peso, onda: quieto ? 0 : 0.006 * sin(agora * 1.6 + s) });
    }
    const { forca = 1, cor } = brilho?.() ?? {}; if (cor) clarao.color.setRGB(...cor);
    clarao.position.copy(orbe); clarao.intensity = 0.13 * forca * (0.4 + 0.6 * luzDele[3]); luz.intensity = 1.7; ambiente.intensity = 0.75;
  }
  /** A câmera recua o quanto for preciso para as mãos do gesto e o que elas erguem ficarem na tela. */
  function enquadrar(emCena, suave) {
    vao.visible = Boolean(tela.dataset.orbe);
    if (vao.visible) {
      const [x, y, raio] = tela.dataset.orbe.split(' ').map(Number), meia = ORBE.raio / (2 * raio), casa = cabeca - ORBE.abaixo, acima = 2 * meia * y;
      const falta = emCena.reduce((m, { saindo, papel, ficha, alcance: [alto, largo] }) => (saindo || ['postura', 'casa', 'mao'].includes(papel) ? m : max(m, (alto + ACIMA) / acima, min(ficha.swings ? 2.2 : 1.3, (largo + 0.02) / (meia * camera.aspect)))), 1); afasta = suave(afasta, falta, falta > afasta ? 7 : 2.6);
      const longe = meia / Math.tan((CAMPO * PI) / 360), fundo = (longe * afasta) / (longe * afasta - luzDele[2]) / afasta, [dx, dy, , tamanho, estica, agito] = luzDele, largo = tamanho * estica ** 0.8, alto = tamanho * estica ** -0.4;
      camera.position.set(-(x - 0.5) * 2 * meia * camera.aspect * afasta, casa - (0.5 - y) * 2 * meia * afasta, ORBE.frente + longe * afasta); camera.rotation.set(0, 0, 0);
      vao.position.copy(orbe); vao.scale.set(largo, alto, tamanho).multiplyScalar(ORBE.raio);
      contar({ x: (dx * fundo) / ORBE.raio, y: (dy * fundo) / ORBE.raio, largo: largo * fundo, alto: alto * fundo, agito, gelo });
      return;
    }
    const falta = emCena.reduce((m, { saindo, ficha, alcance: [alto, largo] }) => (saindo ? m : max(m, (alto + 0.21) / MEIA_TELA, min(ficha.swings ? 2.2 : 1.35, (largo + 0.03) / (MEIA_TELA * camera.aspect)))), 1);
    afasta = suave(afasta, falta, falta > afasta ? 6 : 2.2);
    camera.position.set(0, cabeca - 0.17 + 0.04 * afasta, LONGE * afasta); camera.lookAt(0, cabeca - 0.17, 0);
  }
  let vivo = false;
  function quadro(ms) {
    chamada = requestAnimationFrame(quadro);
    if (ms - ultimo < (vivo ? 15 : 31)) return;
    ultimo = ms; tempo.update(ms); vivo = mexer(min(tempo.getDelta(), 0.05), ms / 1000); servico?.(); pintor.render(cena, camera);
    // Fora daqui, nada se mexe nem é desenhado.
    if (!vinda.aqui && vinda.lugar === 0) { cancelAnimationFrame(chamada); if (servico) requestAnimationFrame(servico); }
  }
  /** O ponto da página, em pixels, no plano um pouco à frente dela. */
  function noEspaco(x, y) {
    const r = tela.getBoundingClientRect(); dedo.set((x - r.left) / r.width * 2 - 1, 1 - (y - r.top) / r.height * 2, 0.5).unproject(camera).sub(camera.position);
    return dedo.multiplyScalar((0.35 - camera.position.z) / dedo.z).add(camera.position).clone();
  }
  /** Em tela comum, desenha maior e reduz: fio de cabelo e contorno ficam lisos. */
  function densidade() { return devicePixelRatio < 1.5 ? devicePixelRatio * 1.5 : min(devicePixelRatio, 2); }
  const medir = () => { const { clientWidth: l, clientHeight: a } = tela; if (!l) return; pintor.setPixelRatio(densidade()); pintor.setSize(l, a, false); camera.aspect = l / a; camera.updateProjectionMatrix(); pintura.medir(a * devicePixelRatio); };
  new ResizeObserver(medir).observe(tela); medir();
  let naTela = true;
  const ligar = () => { cancelAnimationFrame(chamada); if (!document.hidden && naTela && (vinda.aqui || vinda.lugar > 0)) chamada = requestAnimationFrame(quadro); };
  document.addEventListener('visibilitychange', ligar); new IntersectionObserver(([e]) => { naTela = e.isIntersecting; ligar(); }).observe(tela); ligar();
  // O catálogo e os clipes chegam depois da primeira imagem; os da conversa vêm antes, para a fala não esperar. Os gestos vêm nas folgas, para sair na hora em que ela os pede.
  const folga = () => new Promise((ok) => { (window.requestIdleCallback ?? setTimeout)(ok, window.requestIdleCallback ? { timeout: 2000 } : 60); });
  const catalogo = fetch(animacao('index.json')).then((r) => (r.ok ? r.json() : {})).catch(() => ({})).then(async (f) => { fichas = f; movimentos.estado(estado); return f; });
  fetch(animacao('props.json')).then((r) => (r.ok ? r.json() : {})).then((f) => { formas = f; }).catch(() => {});
  catalogo.then(async (f) => { for (const n of Object.keys(f).filter((o) => f[o].kind === 'talk' || o === 'listen' || o === 'think')) await movimentos.trazer(n).catch(() => {}); for (const n of Object.keys(f)) { if (!['gesture', 'orb', 'idle', 'rest', 'move'].includes(f[n].kind)) continue; await folga(); await movimentos.trazer(n).catch(() => {}); } });
  return {
    vestir,
    /** Do que é a magia dela: `gelo` ou `sangue`. */
    get magia() { return vrm.magia === 'blood' ? 'sangue' : 'gelo'; },
    /** She leaps in again, as when she comes from the desktop. */
    surgir() { if (vinda.aqui) Object.assign(vinda, { lugar: 0, espera: 0 }); },
    /** O nome de uma roupa de models/roupas/index.json: ela troca quando estiver livre, girando sob uma geada. */
    roupa: (nome) => { roupas.querer(nome); morada?.chamar(); },
    /** O bichinho dela vem agora. */
    bichinho: () => bichinho.chamar(),
    /** O que o quarto usa do corpo: o pintor, a cena, a câmera de casa e a vez de desenhar antes dela. */
    mundo: {
      pintor, cena, osso: (nome) => osso(nome),
      enquadre() { const [, y, raio] = (tela.dataset.orbe ?? '0.5 0.5 0.1643').split(' ').map(Number), meia = ORBE.raio / (2 * raio); return { y: cabeca - ORBE.abaixo - (0.5 - y) * 2 * meia, z: ORBE.frente + meia / Math.tan((CAMPO * PI) / 360), campo: CAMPO, dy: cabeca - CABECA }; },
      antes: (f) => new Promise((ok) => { const fazer = () => { if (servico !== fazer) return; servico = undefined; ok(f()); }; servico?.(); servico = fazer; if (!vinda.aqui && vinda.lugar === 0) requestAnimationFrame(fazer); }),
      nevar: () => { vinda.neve.tempo = 0; },
      banhar(cor, k) { luz.color.set(0xffffff).lerp(daJanela.set(cor), k); ambiente.color.set(0xbfe6ff).lerp(daJanela, k * 0.7); },
    },
    morar: (m) => { morada = m; },
    clipe: async (nome, como) => { await catalogo; movimentos.morar(nome, como); },
    largar: () => movimentos.desmorar(),
    /** Para de andar, sem soltar o que leva nas mãos. */
    largarPasso: () => movimentos.desmorar('casa'),
    /** Leva a mão a um ponto do quarto, em metros. */
    alcancar: (m, alvo) => { const roteiro = lerMovimento(m); if (alvo) roteiro.alvo = alvo; Object.assign(roteiro, { papel: 'mao', exato: true }); movimentos.compor(roteiro); },
    /** Ela veio para esta página, daqui a `espera` segundos, ou foi para a área de trabalho. */
    presente(aqui, espera = 0) {
      if (aqui === vinda.aqui) return;
      Object.assign(vinda, { aqui, espera }); if (aqui && vinda.lugar > 0) morada?.chamar();
      // Com a aba escondida não há quadros: ela já não está quando ele volta.
      if (!aqui && document.hidden) { vinda.lugar = 0; tela.style.transition = 'none'; tela.style.opacity = 0; }
      if (!aqui) { morada?.largar(); movimentos.largar(); roupas.escondida(); } else if (vinda.lugar === 0) tempo.update(performance.now());
      ligar();
    },
    // Quem muda de expressão pisca no meio.
    humor: (nome) => { if (nome !== 'neutral' && piscar > 0.3) piscar = 0; presenca.humor(nome, relogio()); movimentos.humor(nome); caras.humor(nome); },
    /** One of the strong faces, by its name. */
    cara: (nome) => caras.mostrar(nome),
    animo: (nome, forca) => { presenca.animo(nome, forca); movimentos.descansar(nome); },
    turma,
    acenar: (forca) => { morada?.chamar(); presenca.acenar(relogio(), forca); },
    escutar: (nivel, dt) => presenca.escutar(nivel, dt, relogio()),
    gesto: async (nome) => { morada?.chamar(); await catalogo; movimentos.gesto(nome); },
    /** Um movimento que o cérebro descreveu em números; `alvo()` devolve o ponto da página, em pixels, que a mão de `aim` aponta. */
    compor: (m, alvo) => { const roteiro = lerMovimento(m); if (!roteiro) { console.warn('movimento malformado, ignorado:', m.id); return; } if (alvo) roteiro.alvo = () => noEspaco(...alvo()); else roteiro.mira = undefined; if (vinda.aqui) { morada?.chamar(); movimentos.compor(roteiro); } },
    /** Mostra um ponto da página: aponta, encosta, espia ou só olha. */
    mostrar: (how, alvo) => { morada?.chamar(); const onde = noEspaco(...alvo()), roteiro = roteiroDeMostrar(how, onde.x / 0.7, (onde.y - cabeca) / 0.6); roteiro.alvo = () => noEspaco(...alvo()); if (vinda.aqui) movimentos.compor(roteiro); },
    interromper: () => movimentos.interromper(),
    dancar: async (nome, compasso) => { morada?.chamar(); await catalogo; movimentos.dancar(nome, compasso); },
    estado: (novo) => { estado = novo; if (novo.speaking || novo.listening || novo.thinking) morada?.chamar(); movimentos.estado(novo); },
    sabe: (nome) => Boolean(fichas[nome]) && (fichas[nome].kind !== 'orb' || Boolean(tela.dataset.orbe)),
    ocupada: () => !vinda.aqui || Boolean(estado.speaking || estado.listening || estado.thinking) || movimentos.emCena().some((c) => c.papel === 'gesto' && !c.saindo),
    olhar: (x, y, s = 2.5) => Object.assign(mira, { x, y, ate: relogio() + s }),
    /** O cursor passou em `x`, `y` (de -1 a 1 na tela dela) com a velocidade `vx`, `vy` em telas por segundo: mexe o ar perto do cabelo e, sobre a cabeça, é carinho. */
    passar(x, y, vx, vy) {
      perto = relogio(); if (calmo() || !cabeca || Math.abs(x) > 1 || Math.abs(y) > 1) return;
      dedo.set(x, y, 0.5).unproject(camera).sub(camera.position); dedo.multiplyScalar((casa.z - camera.position.z) / dedo.z).add(camera.position); osso('head').getWorldPosition(nuca);
      const k = 0.16, teto = (v) => max(-0.55, min(0.55, v * k)); cabelo.soprar({ x: dedo.x, y: dedo.y, vx: teto(vx), vy: teto(vy), vz: -min(0.2, Math.hypot(vx, vy) * 0.05) });
      if (Math.hypot(dedo.x - nuca.x, dedo.y - nuca.y - CAFUNE.acima) < CAFUNE.raio && Math.hypot(vx, vy) < 6) { afago = perto; lado = max(-1, min(1, (dedo.x - nuca.x) / CAFUNE.raio)); }
    },
  };
}

/** Onde fica cada traço do rosto: nome sem o prefixo do VRoid → malhas e posições. */
function acharTracos(cena) {
  const achados = {};
  cena.traverse((o) => { for (const [nome, i] of Object.entries(o.morphTargetDictionary ?? {})) { const curto = nome.replace(/^.*Fcl_/, ''); if (TRACOS.includes(curto)) (achados[curto] ??= []).push([o, i]); } });
  return achados;
}

/** A frente do orbe: apaga o que está dentro ou atrás dele, para a luz que a página desenha passar; mãos e mangas que ficam à frente continuam. */
function furo() {
  const material = new ShaderMaterial({
    vertexShader: 'varying float r; void main() { r = length(position.xy); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: 'varying float r; void main() { gl_FragColor = vec4(0., 0., 0., .93 * smoothstep(1.196, .86, r)); }',
    transparent: true, depthWrite: false, blending: CustomBlending, blendSrc: ZeroFactor, blendDst: OneMinusSrcAlphaFactor,
  });
  const frente = new RingGeometry(0, 1.2, 40, 14), { position } = frente.attributes;
  // Na beira a casca recua, e o brilho em volta só cobre o que está bem atrás.
  for (let i = 0; i < position.count; i += 1) { const r = Math.hypot(position.getX(i), position.getY(i)); position.setZ(i, r < 1 ? Math.sqrt(1 - r * r) * 0.92 - 0.2 * r ** 8 : -0.2); }
  return Object.assign(new Mesh(frente, material), { renderOrder: 50, visible: false, frustumCulled: false });
}
