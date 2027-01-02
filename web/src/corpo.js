import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import { VRMAnimationLoaderPlugin } from '@pixiv/three-vrm-animation';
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
import { criarMovimentos, escolherBase, precarregar } from './movimentos.js';
import { NA_FRENTE } from './morar.js';
import { criarPresenca, mola } from './presenca.js';
import { criarRoupas, respiro } from './roupas.js';
import { criarSolido } from './solido.js';
import { CABECA } from './quarto.js';
import { criarTurma } from './turma.js';
import { coletarTexturas, criarTrocaModelo, ligarContextoWebGL } from './recuperacao.js';

const { sin, exp, random, abs, PI, min, max } = Math, limitar = (x, teto) => max(0, min(x, teto));
/** The face parts that VRoid models keep separate (eyebrow, eye, mouth), the ones emotions use. */
const TRACOS = [...new Set([...Object.values(poses.emotions).flatMap((e) => Object.keys(e.shapes ?? {})), ...FORTES])];
const VOGAIS = ['aa', 'ih', 'ou', 'ee', 'oh'], CARAS = ['happy', 'angry', 'sad', 'relaxed', 'surprised'], NEUTRA = { expr: [0, 0, 0, 0, 0], shapes: {}, lids: 0, blush: 0, gloom: 0, head: [0, 0, 0], chest_pitch: 0 };
/** Wide skirt: how much to open the lowered arms, in radians, so the hands do not go into the fabric. */
const ABRE_BRACOS = { Neve: 0.2, Carmim: 0.1 };
/** Where his hand pets her: centre above the base of the head and radius, in metres. */
const CAFUNE = { acima: 0.1, raio: 0.15 };
/** With him nearby, idle also runs at 60 frames per second; after that, at 30. */
const PERTO_S = 25;
/** The orb she holds, in metres: radius, how far below the base of the head and in front of the body. */
const ORBE = { raio: 0.19, abaixo: 0.41, frente: 0.22 };
/** Orb place and shape: offset in metres, size, how much it stretches sideways and agitation. In a gesture it goes down and shrinks, so the hands show. */
const PARADO = [0, 0, 0, 1, 1, 0], DE_LADO = [0, -0.115, 0, 0.6, 1, 0], FALANDO = [0, -0.02, 0, 0.9, 1, 0];
/** From the base of the head to the orb, plus the clearance above what she lifts. */
const ACIMA = 0.45;
/** Coming from the desktop and going back there, in seconds, and how far below she rises from, in metres. */
const CHEGA = 1.05, SAI = 0.6, FUNDO = 0.5;
const CAMPO = 22, LONGE = 2.35, MEIA_TELA = LONGE * Math.tan((CAMPO * PI) / 360);

/**
 * Draws Rika on the given canvas. With `data-orbe="x y raio"` on the canvas (centre as fractions of width and height, radius as a fraction of height),
 * she holds the orb the page draws there: the camera matches the two sizes, the hands wrap around it and `brilho()` gives the strength and colour of its light.
 * `orbe({ x, y, largo, alto, agito, gelo })` reports where she moved it, with what shape, in radii of it resting there, and how much she froze it.
 * `aoCarinho()` reports that he petted her head for a while.
 * `boca()` returns the five visemes of the moment; `animacao(arquivo)`, the address of a file in models/anim.
 */
export async function criarCorpo(tela, { modelo, reserva, roupa, animacao, boca, calmo, brilho, orbe: contar = () => {}, aoCarinho = () => {}, aoContexto = () => {} }) {
  const pintor = new WebGLRenderer({ canvas: tela, alpha: true, antialias: true, powerPreference: 'low-power' }), cena = new Scene(), camera = new PerspectiveCamera(CAMPO, 1, 0.1, 20), tempo = new Timer(), luz = new DirectionalLight(0xffffff, 2.6), ambiente = new AmbientLight(0xbfe6ff, 0.9), clarao = new PointLight(0x74dfff, 0, 0, 1.4);
  const pintura = criarLuz(luz); pintor.shadowMap.enabled = true; cena.add(luz, ambiente, clarao);
  const carregador = new GLTFLoader(); carregador.register((p) => new VRMLoaderPlugin(p)); carregador.register((p) => new VRMAnimationLoaderPlugin(p));
  const alvo = new Object3D(), baixa = new Vector3(), nuca = new Vector3(), frente = new Vector3(), giro = new Quaternion(), dedo = new Vector3(), daJanela = new Color(), cabelo = criarCabelo(), solido = criarSolido(), presenca = criarPresenca(); cena.add(alvo);
  /** Where she is in the room (`morar.js`): far from the front, the orb is released and the whole body moves. */
  let casa = NA_FRENTE, fundo = false, morada, servico;
  let vrm, osso, tracos = {}, caras = criarCaras(), cabeca, abre = 0, fichas = {}, formas = {}, afasta = 1, direita = 0, gelo = 0; const orbe = new Vector3(), luzDele = [...PARADO], presa = {};
  /** The scene of a file of `models` next to hers, painted and warm. */
  const cenaDe = async (nome) => { const { scene } = await carregador.loadAsync(new URL(nome, modelo).href); arrumar(scene); await aquecer([scene]); return scene; };
  const aderecos = criarAderecos({ carregar: cenaDe, formas: () => formas, sangue: () => vrm?.magia === 'blood', osso: (nome) => osso(nome) ?? osso('chest'), camera }), vao = furo(), magia = criarMagia({ sangue: () => vrm?.magia === 'blood', grupo: aderecos.grupo, osso: (nome) => osso(nome) ?? osso('chest'), camera, altura: () => pintor.domElement.height }); cena.add(aderecos.grupo, vao);
  const bichinho = criarBichinho({ grupo: aderecos.grupo, osso: (nome) => osso(nome), sangue: () => vrm?.magia === 'blood', cabeca: () => cabeca, carregar: cenaDe });
  const turma = criarTurma({ grupo: aderecos.grupo, osso: (nome) => osso(nome), camera, altura: () => pintor.domElement.height, cabeca: () => cabeca, gesto: (nome) => { if (vinda.aqui && !(estado.speaking || movimentos.emCena().some((c) => c.papel === 'gesto' && !c.saindo))) { morada?.chamar(); movimentos.gesto(nome); } } });
  const movimentos = criarMovimentos({ catalogo: () => fichas, comOrbe: () => Boolean(tela.dataset.orbe) && !casa.longe, baixar: async (nome) => (await carregador.loadAsync(animacao(`${nome}.vrma`))).userData.vrmAnimations[0] });
  const carregar = async (endereco) => { const { userData: { vrm: dela }, asset, parser } = await carregador.loadAsync(endereco), { magic: magia, form: forma } = asset.extras ?? {}; return Object.assign(dela, { magia, forma: forma === undefined ? undefined : await parser.getDependency('accessor', forma) }); };
  /** One texture per frame and the programs off the main thread: the page does not freeze when the outfit comes in. */
  let destruido = false;
  let contextoWebGL;
  async function aquecer(malhas, forcar = false) {
    const fotos = coletarTexturas(malhas);
    for (const f of fotos) {
      if (destruido || contextoWebGL?.perdido()) return;
      if (forcar) f.needsUpdate = true;
      pintor.initTexture(f);
      if (!forcar) await respiro();
    }
    for (const m of malhas) {
      if (destruido || contextoWebGL?.perdido()) return;
      if (forcar) m.traverse((o) => { for (const mat of [o.material ?? []].flat()) mat.needsUpdate = true; });
      await pintor.compileAsync(m, camera, m === cena ? undefined : cena);
    }
  }
  const roupas = criarRoupas({ carregar, endereco: (nome) => new URL(nome, modelo).href, arrumar: (malhas) => malhas.forEach(arrumar), aquecer, cabelo });
  /** Nothing of her disappears at the edge of the screen, and cutouts stay smooth. */
  function arrumar(raiz) { raiz.traverse((o) => { o.frustumCulled = false; for (const m of [o.material ?? []].flat()) if (m.alphaTest > 0 && !m.transparent) m.alphaToCoverage = true; }); pintura.vestir(raiz); }
  const limpos = new Map();
  const vestir = criarTrocaModelo({
    carregar,
    cena,
    arrumar,
    solido,
    cabelo,
    roupas,
    movimentos,
    obterAtual: () => vrm,
    aplicar(nova) {
      vrm = nova;
      osso = (nome) => vrm.humanoid.getNormalizedBoneNode(nome);
      limpos.clear();
      tracos = acharTracos(vrm.scene);
      abre = ABRE_BRACOS[vrm.meta?.name] ?? 0;
      cabeca = osso('head').getWorldPosition(nuca).y;
      vrm.lookAt.target = alvo;
    },
    estaDestruido: () => destruido,
  });
  if (roupa) roupas.querer(roupa);
  await vestir(modelo).catch(() => vestir(reserva));

  const cara = structuredClone(NEUTRA), molas = Object.fromEntries(TRACOS.map((t) => [t, { x: 0, v: 0 }])), mira = { x: 0, y: 0, ate: 0 }, relance = { x: 0, y: 0 }, tremor = { x: 0, y: 0 }, olhos = { x: 0, y: 0 }, pescoco = { x: 0, y: 0, vx: 0, vy: 0 };
  let estado = {}, piscar = 2, sacada = 0, micro = 0, chamada, ultimo = 0, enfase = 0, voz = 0, carinho = 0, lado = 0, afago = -9, perto = -99, mimada = -99;
  const relogio = () => performance.now() / 1000;
  const guardar = (o) => { if (!limpos.has(o)) limpos.set(o, o.quaternion.clone()); };
  const some = (nome, x, y, z) => { const o = osso(nome); if (o) { guardar(o); o.rotation.x += x; o.rotation.y += y; o.rotation.z += z; } };

  const livre = criarCorpoLivre({ osso: (nome) => osso(nome), guardar });

  /** She is a single one: `aqui` says whether she is on this page; `espera`, how long is left before leaving the desktop; `lugar` goes from 0 (away) to 1. */
  const vinda = { aqui: true, espera: 0, lugar: 1, neve: { tempo: 9, peso: 1, ficha: { fx: [{ kind: 'swirl', bone: 'chest', at: [0, -0.05, 0.05], from: 0, until: 1.5, count: 70, size: 0.42 }, { kind: 'dust', bone: 'chest', at: [0, 0, 0.1], from: 0.15, until: 1.5, count: 110, size: 0.6 }] } } };
  /** Jumps into the page and out of it; returns how much the hands can already hold. */
  function passar(dt) {
    vinda.neve.tempo += dt; if (vinda.aqui && (vinda.espera -= dt) > 0) return 0;
    const antes = vinda.lugar; vinda.lugar = min(1, max(0, antes + (vinda.aqui ? dt / CHEGA : -dt / SAI))); if (vinda.aqui && antes === 0) vinda.neve.tempo = 0;
    // Arriving, she rises with jump momentum, overshoots a bit and settles; leaving, she gathers momentum and goes down.
    const p = vinda.lugar, sobra = 1.4, q = p - 1, sobe = calmo() ? 1 : vinda.aqui ? 1 + (sobra + 1) * q ** 3 + sobra * q ** 2 : 1 - (1 - p) ** 2 * 1.25 + 0.25 * (1 - p); situar(sobe);
    tela.style.opacity = p === 1 ? '' : min(1, vinda.aqui ? p * 3.5 : p * 1.6); tela.style.transition = p === 1 ? '' : 'none';
    return vinda.aqui ? max(0, min(1, (p - 0.45) / 0.55)) ** 2 * (3 - 2 * max(0, min(1, (p - 0.45) / 0.55))) : max(0, p * 2 - 1);
  }

  /** Puts the body in the room spot where she is, and the window light on her. */
  function situar(sobe) {
    const { x, y, z, vira, longe } = casa, s = vrm.scene; s.position.set(x, (sobe - 1) * FUNDO + y, z); s.rotation.y = vrm.meta.metaVersion === '0' ? PI + vira : vira;
    // Back there she looks smaller and more whole: the bottom edge of the drawing fades out lower down.
    if (longe > 0.5 !== fundo) { fundo = !fundo; tela.style.maskImage = fundo && tela.dataset.orbe ? 'linear-gradient(#000 66%, transparent 84%)' : ''; }
  }

  function mexer(dt, agora) {
    const suave = (de, para, ritmo) => de + (para - de) * (1 - exp(-dt * ritmo)), quieto = calmo();
    // The mixer only rewrites a bone whose value changed: without undoing, the previous frame's sum would remain and the head would spin endlessly.
    for (const [o, antes] of limpos) o.quaternion.copy(antes);
    limpos.clear(); livre.desfazer(); casa = morada?.mover(dt, agora) ?? NA_FRENTE; movimentos.mover(dt, quieto); const segura = passar(dt) * (1 - casa.longe);
    // In clips where the face turns on purpose, the eyes go with it instead of staying locked on the cursor.
    const emCena = movimentos.emCena(), inventados = emCena.filter((c) => c.livre); livre.tronco(inventados);
    const solto = emCena.reduce((m, c) => max(m, c.ficha.turns ? c.peso : 0), casa.alheia);
    const doGesto = emCena.findLast((c) => c.ficha.face && !c.saindo), humor = presenca.feicao(agora), feicao = doGesto ? { ...NEUTRA, ...poses.emotions[doGesto.ficha.face] } : carinho > 0.5 ? { ...NEUTRA, ...poses.emotions.happy } : humor;
    // With separate face parts, each emotion uses its own; without them, the blend of the five VRM-format expressions applies.
    const comTracos = Boolean(tracos.BRW_Angry), dele = comTracos ? feicao.shapes ?? {} : {};
    cara.expr = cara.expr.map((v, i) => suave(v, comTracos ? 0 : feicao.expr?.[i] ?? 0, 7)); for (const t of TRACOS) cara.shapes[t] = mola(molas[t], dele[t] ?? 0, dt); cara.head = cara.head.map((v, i) => suave(v, humor.head?.[i] ?? 0, 5)); cara.lids = suave(cara.lids, feicao.lids ?? 0, 7); cara.blush = suave(cara.blush, max(feicao.blush ?? 0, carinho * 0.8), 2.8); cara.gloom = suave(cara.gloom, feicao.gloom ?? 0, 3.5); cara.chest_pitch = suave(cara.chest_pitch, humor.chest_pitch ?? 0, 5);

    // Gaze: the eyes jump to the target and the neck follows with inertia.
    if ((sacada -= dt) < 0) { sacada = 1.4 + random() * 3.4; const volta = random() < 0.55; relance.x = volta ? 0 : (random() - 0.5) * 0.4; relance.y = volta ? 0 : (random() - 0.5) * 0.2; if (abs(relance.x - olhos.x) > 0.16 && piscar > 0.4) piscar = 0; }
    if ((micro -= dt) < 0) { micro = 0.25 + random() * 0.9; const k = quieto ? 0 : 0.022; tremor.x = (random() - 0.5) * k; tremor.y = (random() - 0.5) * k; }
    const segue = agora < mira.ate, pensa = estado.thinking && !estado.speaking, x = pensa ? 0.34 : segue ? mira.x : relance.x, y = pensa ? 0.3 : segue ? mira.y : relance.y;
    olhos.x = suave(olhos.x, x + tremor.x, 24); olhos.y = suave(olhos.y, y + tremor.y, 24);
    const tensao = 4.2, passo = (eixo, para) => { const v = `v${eixo}`; pescoco[v] += (tensao * tensao * (para - pescoco[eixo]) - 2 * tensao * pescoco[v]) * dt; pescoco[eixo] += pescoco[v] * dt; };
    passo('x', x * (1 - solto)); passo('y', y * (1 - solto));
    some('head', cara.head[0] - pescoco.y * 0.2 + (estado.listening ? 0.03 : 0), cara.head[1] + pescoco.x * 0.3, cara.head[2]);
    some('neck', -pescoco.y * 0.06, pescoco.x * 0.13, 0);
    // The torso follows the gaze, delayed and slightly: only the head turning looks like a doll.
    some('chest', 0, pescoco.x * 0.055, 0); some('spine', 0, pescoco.x * 0.03, 0);
    if (!quieto) { const c = presenca.corpo(agora, dt, estado.speaking); some('head', c.x, c.y, c.z); some('neck', c.x * 0.4, c.y * 0.4, c.z * 0.5); some('chest', 0, c.peito, c.tomba); }
    carinho = suave(carinho, agora - afago < 0.45 && !estado.speaking ? 1 : 0, agora - afago < 0.45 ? 2.2 : 1.6); if (carinho > 0.01) { some('head', 0.07 * carinho, 0, -lado * 0.13 * carinho); some('neck', 0.03 * carinho, 0, -lado * 0.06 * carinho); }
    if (carinho > 0.8 && agora - mimada > 25) { mimada = agora; aoCarinho(); caras.talvez('cat', 0.35); }

    const visemas = boca(), fala = visemas.reduce((a, b) => a + b, 0), rosto = vrm.expressionManager, [aberta, redonda, esquerdo, direito] = expressao(emCena, fala);
    // The head accents the strong syllables of her own voice.
    voz = suave(voz, fala, 14); enfase = suave(enfase, max(0, voz - 0.35), 5); some('chest', cara.chest_pitch + enfase * 0.02, 0, 0); if (!quieto) some('head', enfase * 0.075 * presenca.viveza, 0, 0);
    if (abre) for (const [lado, s] of [['left', 1], ['right', -1]]) { frente.set(s, 0, 0).applyQuaternion(osso(`${lado}UpperArm`).quaternion); const caido = min(1, max(0, (-frente.y - 0.72) / 0.2)); if (caido) some(`${lado}UpperArm`, 0, 0, s * abre * caido); }

    if (tela.dataset.orbe) segurar(emCena, suave, agora, quieto, segura);
    livre.bracos(inventados);
    // Only what holds the orb, or something in the right place, stays put; the rest moves away from the body.
    solido.acomodar(dt, ['left', 'right'].map((nome) => max(presa[nome] ?? 0, inventados.reduce((m, c) => max(m, livre.ocupa(c, nome)), 0))), guardar);
    alvo.position.set(olhos.x * 1.6, cabeca + olhos.y * 1.1, 2.2);
    if (solto) { const c = osso('head'); c.getWorldPosition(nuca); frente.set(0, 0, 2.2).applyQuaternion(c.getWorldQuaternion(giro)).add(nuca); alvo.position.lerp(frente, solto); }
    cabelo.mover(agora, quieto);

    // A face full of joy already opens the model's mouth; when speaking, it gives way to the visemes.
    CARAS.forEach((nome, i) => rosto.setValue(nome, cara.expr[i] * (fala > 0.05 ? 0.55 : 0.8)));
    VOGAIS.forEach((nome, i) => rosto.setValue(nome, min(1, visemas[i] + (i === 0 ? aberta : i === 4 ? redonda : 0))));
    piscar -= dt; if (piscar < -0.16) piscar = random() < 0.16 ? 0.09 : 1.6 + random() * 4.2;
    // Looking down, the outer corners of the eye and eyebrow rise on the screen, and a calm face stares. The drawing turns them the other way.
    baixa.set(0, 0, 1); for (const n of ['head', 'neck', 'upperChest', 'chest', 'spine', 'hips']) { const o = osso(n); if (o) baixa.applyQuaternion(o.quaternion); }
    const curva = max(0, min(1, (-baixa.y - 0.20) / 0.35)), curvada = curva * curva * (3 - 2 * curva);
    // To blink one eye only, the other stays open, no matter how happy she is. Smile, joy, blink and gesture each close the whole eye: together, never more than that, or the eyelid would keep going down the cheek.
    const riso = min(1, cara.expr[0] * (fala > 0.05 ? 0.55 : 0.8)), alegre = limitar((cara.shapes.EYE_Joy ?? 0) * (1 - abs(esquerdo - direito)), 1 - riso), alegreE = limitar((cara.shapes.EYE_Joy_L ?? 0) * (1 - abs(esquerdo - direito)), 1 - riso - alegre);
    const palpebra = limitar(max(cara.lids, piscar < 0 ? sin((-piscar / 0.16) * PI) : 0) * (1 - max(esquerdo, direito)), 1 - riso - alegre - alegreE), ambos = riso + alegre + palpebra, fechaE = limitar(esquerdo, 1 - ambos - alegreE), fechaD = limitar(direito, 1 - ambos), aberto = 1 - min(1, ambos + min(alegreE + fechaE, fechaD));
    // The eyebrow rises on the strong syllable, except when the face is stern.
    const sobrancelha = quieto ? 0 : min(0.4, enfase * 0.9) * (1 - min(1, cara.shapes.BRW_Angry * 1.4)), cede = 1 - 0.8 * min(1, fala * 1.4 + aberta + redonda); for (const t of TRACOS) for (const [malha, i] of tracos[t] ?? []) malha.morphTargetInfluences[i] = t === 'BRW_Surprised' ? cara.shapes[t] + sobrancelha : t === 'BRW_Angry' || t === 'EYE_Angry' ? cara.shapes[t] * (1 - 0.7 * curvada) : t === 'BRW_Sorrow' ? max(cara.shapes[t], 0.9 * curvada) : t === 'EYE_Sorrow' ? max(cara.shapes[t], 1.6 * curvada) * aberto : t === 'EYE_Joy' ? alegre : t === 'EYE_Joy_L' ? alegreE : cara.shapes[t] * (t.startsWith('MTH') ? cede : t.startsWith('EYE') && t !== 'EYE_Small' ? aberto : 1);
    rosto.setValue('blink', palpebra); rosto.setValue('blinkLeft', fechaE); rosto.setValue('blinkRight', fechaD);
    // A strong face takes the place of all that.
    const forte = tracos.EYE_Wide && caras.mover(dt); if (forte) { const { cara: outra, quanto } = forte; for (const nome of [...CARAS, ...VOGAIS, 'blinkLeft', 'blinkRight']) rosto.setValue(nome, 0); rosto.setValue('blink', outra.lids ?? 0); for (const t of TRACOS) for (const [malha, i] of tracos[t] ?? []) malha.morphTargetInfluences[i] = (outra.shapes[t] ?? 0) * quanto; some('head', forte.recuo, 0, forte.treme); }
    const geada = roupas.mover(dt, vinda.lugar === 1 && !casa.longe && !estado.speaking && !estado.thinking && !emCena.some((c) => c.papel === 'gesto'), cabeca, () => { if (quieto || !fichas.twirl) return false; movimentos.gesto('twirl'); return true; });
    vrm.update(dt); solido.mangas(); solido.pontas(); pintura.mover(osso('hips').getWorldPosition(nuca), forte ? forte.cara.blush ?? 0 : cara.blush, forte ? forte.cara.gloom ?? 0 : cara.gloom); morada?.acompanhar(dt); turma.mover(dt, quieto); bichinho.mover(dt, Boolean(estado.speaking || estado.thinking) || emCena.some((c) => c.papel === 'gesto'), casa.longe > 0.2 || !vinda.aqui, quieto); enquadrar(emCena, suave); aderecos.mostrar(emCena); magia.mostrar([...emCena, ...(quieto ? [] : [...discretos(dt, suave), vinda.neve, ...flocosDaTroca(geada, dt)])]);
    return vinda.lugar < 1 || roupas.trocando() || fala > 0 || emCena.some((c) => c.papel !== 'casa') || segue || carinho > 0.02 || casa.andando || agora - perto < PERTO_S;
  }
  /** Everyday magic, very small: spirits around the orb while she thinks or once in a while, and frost late at night. */
  const espiritos = { tempo: 0, peso: 0, falta: 90, ficha: { fx: [{ kind: 'spirits', bone: 'hips', at: [0, 0.03, 0.2], from: 0, until: 1e6, count: 6, size: 0.37 }] } }, frio = { tempo: 0, peso: 0, ficha: { fx: [...['left', 'right'].map((lado) => ({ kind: 'frost', bone: `${lado}LowerArm`, at: [lado === 'left' ? 0.17 : -0.17, 0, 0], from: 0, until: 1e6, count: 9, size: 0.075 }))] } };
  function discretos(dt, suave) {
    const hora = new Date().getHours(), noite = hora >= 23 || hora < 6, visita = (espiritos.falta -= dt) < 0; if (espiritos.falta < -25) espiritos.falta = 180 + random() * 180;
    espiritos.peso = suave(espiritos.peso, (estado.thinking && !estado.speaking) || visita ? 1 : 0, 1.6); espiritos.tempo += dt;
    if (!noite) return espiritos.peso > 0.01 ? [espiritos] : [];
    frio.peso = suave(frio.peso, 1, 0.5); frio.tempo += dt;
    return [espiritos, frio].filter((c) => c.peso > 0.01);
  }
  /** The flakes that rise with the frost while she changes outfit. */
  const subindo = { tempo: 0, peso: 1, ficha: { fx: [{ kind: 'swirl', bone: 'hips', at: [0, 0, 0], from: 0, until: 1.6, count: 80, size: 0.4 }, { kind: 'dust', bone: 'chest', at: [0, 0, 0.1], from: 0.35, until: 1.9, count: 90, size: 0.7 }] } };
  function flocosDaTroca(geada, dt) { if (!geada || geada.p === 0) { subindo.tempo = 0; return []; } subindo.tempo += dt; subindo.ficha.fx[0].at[1] = geada.y - osso('hips').getWorldPosition(nuca).y; return [subindo]; }
  /** Mouth and eyelids the movement itself asks for: yawn, pout, wink. When speaking, the mouth comes from the voice. */
  function expressao(emCena, fala) {
    const r = [0, 0, 0, 0];
    for (const { ficha, tempo, peso } of emCena) for (const [trilha, de] of [[ficha.mouth, 0], [ficha.eyes, 2]]) if (trilha) chaves(trilha, tempo).forEach((v, i) => { r[de + i] = max(r[de + i], v * peso * (de || fala < 0.05 ? 1 : 0)); });
    return r;
  }
  /** Both hands stay on the orb; when speaking, the right one frees up to gesture, and a requested gesture frees both. In orb movements, the clip moves the hands and the orb together. */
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
  /** The camera pulls back as much as needed to keep the gesture hands and what they lift on screen. */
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
    if (destruido || contextoWebGL?.perdido()) return;
    chamada = requestAnimationFrame(quadro);
    if (ms - ultimo < (vivo ? 15 : 31)) return;
    ultimo = ms; tempo.update(ms); vivo = mexer(min(tempo.getDelta(), 0.05), ms / 1000); servico?.(); pintor.render(cena, camera);
    // Away from here, nothing moves or is drawn.
    if (!vinda.aqui && vinda.lugar === 0) { cancelAnimationFrame(chamada); if (servico) requestAnimationFrame(servico); }
  }
  /** A page point, in pixels, on the plane a bit in front of her. */
  function noEspaco(x, y) {
    const r = tela.getBoundingClientRect(); dedo.set((x - r.left) / r.width * 2 - 1, 1 - (y - r.top) / r.height * 2, 0.5).unproject(camera).sub(camera.position);
    return dedo.multiplyScalar((0.35 - camera.position.z) / dedo.z).add(camera.position).clone();
  }
  /** On a normal screen, draw larger and scale down: hair strands and outlines stay smooth. */
  function densidade() { return devicePixelRatio < 1.5 ? devicePixelRatio * 1.5 : min(devicePixelRatio, 2); }
  const medir = () => { const { clientWidth: l, clientHeight: a } = tela; if (!l) return; pintor.setPixelRatio(densidade()); pintor.setSize(l, a, false); camera.aspect = l / a; camera.updateProjectionMatrix(); pintura.medir(a * devicePixelRatio); };
  const observadorTamanho = new ResizeObserver(medir); observadorTamanho.observe(tela); medir();
  let naTela = true;
  const ligar = () => { cancelAnimationFrame(chamada); if (!destruido && !contextoWebGL?.perdido() && !document.hidden && naTela && (vinda.aqui || vinda.lugar > 0)) chamada = requestAnimationFrame(quadro); };
  contextoWebGL = ligarContextoWebGL(tela, {
    pausar: () => { cancelAnimationFrame(chamada); },
    retomar: () => { tempo.update(performance.now()); ligar(); },
    medir,
    restaurarRecursos: async () => { roupas.restaurar(); if (vrm?.scene) await aquecer([vrm.scene], true); },
    aoContexto,
    estaDestruido: () => destruido,
  });
  document.addEventListener('visibilitychange', ligar);
  const observadorTela = new IntersectionObserver(([e]) => { naTela = e.isIntersecting; ligar(); }); observadorTela.observe(tela);
  ligar();
  // The catalogue arrives after the first frame; only the essential conversation clips are preloaded and the rest come on demand.
  const catalogo = fetch(animacao('index.json')).then((r) => (r.ok ? r.json() : {})).catch(() => ({})).then(async (f) => { fichas = f; movimentos.estado(estado); return f; });
  fetch(animacao('props.json')).then((r) => (r.ok ? r.json() : {})).then((f) => { formas = f; }).catch(() => {});
  catalogo.then((f) => precarregar(escolherBase(f), movimentos.trazer));
  return {
    vestir,
    /** Tears down render loop, observers, listeners, scene, and WebGL renderer cleanly. */
    destruir() {
      if (destruido) return;
      destruido = true;
      cancelAnimationFrame(chamada);
      contextoWebGL.desligar();
      observadorTamanho.disconnect();
      observadorTela.disconnect();
      document.removeEventListener('visibilitychange', ligar);
      if (vrm?.scene) { cena.remove(vrm.scene); VRMUtils.deepDispose(vrm.scene); }
      vao.geometry.dispose(); vao.material.dispose();
      pintor.dispose();
    },
    /** What her magic is: `gelo` (ice) or `sangue` (blood). */
    get magia() { return vrm.magia === 'blood' ? 'sangue' : 'gelo'; },
    /** She leaps in again, as when she comes from the desktop. */
    surgir() { if (vinda.aqui) Object.assign(vinda, { lugar: 0, espera: 0 }); },
    /** The name of an outfit in models/roupas/index.json: she changes when free, spinning under frost. */
    roupa: (nome) => { roupas.querer(nome); morada?.chamar(); },
    /** Her pet comes now. */
    bichinho: () => bichinho.chamar(),
    /** What the room uses from the body: the renderer, the scene, the home camera and the draw turn before her. */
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
    /** Stops walking, without dropping what she carries in her hands. */
    largarPasso: () => movimentos.desmorar('casa'),
    /** Reaches a hand to a point in the room, in metres. */
    alcancar: (m, alvo) => { const roteiro = lerMovimento(m); if (alvo) roteiro.alvo = alvo; Object.assign(roteiro, { papel: 'mao', exato: true }); movimentos.compor(roteiro); },
    /** She came to this page, in `espera` seconds, or went to the desktop. */
    presente(aqui, espera = 0) {
      if (aqui === vinda.aqui) return;
      Object.assign(vinda, { aqui, espera }); if (aqui && vinda.lugar > 0) morada?.chamar();
      // With the tab hidden there are no frames: she is already gone when he comes back.
      if (!aqui && document.hidden) { vinda.lugar = 0; tela.style.transition = 'none'; tela.style.opacity = 0; }
      if (!aqui) { morada?.largar(); movimentos.largar(); roupas.escondida(); } else if (vinda.lugar === 0) tempo.update(performance.now());
      ligar();
    },
    // Whoever changes expression blinks in the middle.
    humor: (nome) => { if (nome !== 'neutral' && piscar > 0.3) piscar = 0; presenca.humor(nome, relogio()); movimentos.humor(nome); caras.humor(nome); },
    /** One of the strong faces, by its name. */
    cara: (nome) => caras.mostrar(nome),
    animo: (nome, forca) => { presenca.animo(nome, forca); movimentos.descansar(nome); },
    turma,
    acenar: (forca) => { morada?.chamar(); presenca.acenar(relogio(), forca); },
    escutar: (nivel, dt) => presenca.escutar(nivel, dt, relogio()),
    gesto: async (nome) => { morada?.chamar(); await catalogo; movimentos.gesto(nome); },
    /** A movement the brain described in numbers; `alvo()` returns the page point, in pixels, that the `aim` hand points at. */
    compor: (m, alvo) => { const roteiro = lerMovimento(m); if (!roteiro) { console.warn('movimento malformado, ignorado:', m.id); return; } if (alvo) roteiro.alvo = () => noEspaco(...alvo()); else roteiro.mira = undefined; if (vinda.aqui) { morada?.chamar(); movimentos.compor(roteiro); } },
    /** Shows a page point: point, touch, peek or just look. */
    mostrar: (how, alvo) => { morada?.chamar(); const onde = noEspaco(...alvo()), roteiro = roteiroDeMostrar(how, onde.x / 0.7, (onde.y - cabeca) / 0.6); roteiro.alvo = () => noEspaco(...alvo()); if (vinda.aqui) movimentos.compor(roteiro); },
    interromper: () => movimentos.interromper(),
    dancar: async (nome, compasso) => { morada?.chamar(); await catalogo; movimentos.dancar(nome, compasso); },
    estado: (novo) => { estado = novo; if (novo.speaking || novo.listening || novo.thinking) morada?.chamar(); movimentos.estado(novo); },
    sabe: (nome) => Boolean(fichas[nome]) && (fichas[nome].kind !== 'orb' || Boolean(tela.dataset.orbe)),
    ocupada: () => !vinda.aqui || Boolean(estado.speaking || estado.listening || estado.thinking) || movimentos.emCena().some((c) => c.papel === 'gesto' && !c.saindo),
    olhar: (x, y, s = 2.5) => Object.assign(mira, { x, y, ate: relogio() + s }),
    /** The cursor passed at `x`, `y` (-1 to 1 on her canvas) with velocity `vx`, `vy` in screens per second: it stirs the air near the hair and, over the head, is a pet. */
    passar(x, y, vx, vy) {
      perto = relogio(); if (calmo() || !cabeca || Math.abs(x) > 1 || Math.abs(y) > 1) return;
      dedo.set(x, y, 0.5).unproject(camera).sub(camera.position); dedo.multiplyScalar((casa.z - camera.position.z) / dedo.z).add(camera.position); osso('head').getWorldPosition(nuca);
      const k = 0.16, teto = (v) => max(-0.55, min(0.55, v * k)); cabelo.soprar({ x: dedo.x, y: dedo.y, vx: teto(vx), vy: teto(vy), vz: -min(0.2, Math.hypot(vx, vy) * 0.05) });
      if (Math.hypot(dedo.x - nuca.x, dedo.y - nuca.y - CAFUNE.acima) < CAFUNE.raio && Math.hypot(vx, vy) < 6) { afago = perto; lado = max(-1, min(1, (dedo.x - nuca.x) / CAFUNE.raio)); }
    },
  };
}

/** Where each face part sits: name without the VRoid prefix → meshes and indices. */
function acharTracos(cena) {
  const achados = {};
  cena.traverse((o) => { for (const [nome, i] of Object.entries(o.morphTargetDictionary ?? {})) { const curto = nome.replace(/^.*Fcl_/, ''); if (TRACOS.includes(curto)) (achados[curto] ??= []).push([o, i]); } });
  return achados;
}

/** The front of the orb: erases what is inside or behind it, so the light the page draws can pass through; hands and sleeves in front remain. */
function furo() {
  const material = new ShaderMaterial({
    vertexShader: 'varying float r; void main() { r = length(position.xy); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: 'varying float r; void main() { gl_FragColor = vec4(0., 0., 0., .93 * smoothstep(1.196, .86, r)); }',
    transparent: true, depthWrite: false, blending: CustomBlending, blendSrc: ZeroFactor, blendDst: OneMinusSrcAlphaFactor,
  });
  const frente = new RingGeometry(0, 1.2, 40, 14), { position } = frente.attributes;
  // At the edge the shell recedes, and the glow around it only covers what is well behind.
  for (let i = 0; i < position.count; i += 1) { const r = Math.hypot(position.getX(i), position.getY(i)); position.setZ(i, r < 1 ? Math.sqrt(1 - r * r) * 0.92 - 0.2 * r ** 8 : -0.2); }
  return Object.assign(new Mesh(frente, material), { renderOrder: 50, visible: false, frustumCulled: false });
}
