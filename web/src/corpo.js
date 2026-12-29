import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import { VRMAnimationLoaderPlugin, VRMLookAtQuaternionProxy } from '@pixiv/three-vrm-animation';
import { AmbientLight, CustomBlending, DirectionalLight, Mesh, Object3D, OneMinusSrcAlphaFactor, PerspectiveCamera, PointLight, Quaternion, RingGeometry, Scene, ShaderMaterial, Timer, Vector3, WebGLRenderer, ZeroFactor } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import poses from '../../poses.json';
import { envolver, ossosDoAbraco } from './abraco.js';
import { chaves, criarAderecos } from './aderecos.js';
import { criarMagia } from './magia.js';
import { criarMovimentos } from './movimentos.js';

const { sin, exp, random, abs, PI, min, max } = Math;
/** Os traços do rosto que os modelos do VRoid têm à parte (sobrancelha, olho, boca), os que as emoções usam. */
const TRACOS = [...new Set(Object.values(poses.emotions).flatMap((e) => Object.keys(e.shapes ?? {})))];
const VOGAIS = ['aa', 'ih', 'ou', 'ee', 'oh'], CARAS = ['happy', 'angry', 'sad', 'relaxed', 'surprised'], NEUTRA = { expr: [0, 0, 0, 0, 0], shapes: {}, lids: 0, head: [0, 0, 0], chest_pitch: 0 };
/** Saia larga: quanto abrir os braços caídos, em radianos, para as mãos não entrarem no tecido. */
const ABRE_BRACOS = { Neve: 0.2 };
/** Gravidade mínima de cabelo e saia: sem ela, a mecha que um braço levanta fica parada no ar. */
const QUEDA = 0.28;
/** O orbe que ela segura, em metros: raio, quanto fica abaixo da base da cabeça e à frente do corpo. */
const ORBE = { raio: 0.19, abaixo: 0.41, frente: 0.22 };
/** Lugar e forma do orbe: desvio em metros, tamanho, quanto estica para os lados e agitação. No gesto ele desce e encolhe, para as mãos aparecerem. */
const PARADO = [0, 0, 0, 1, 1, 0], DE_LADO = [0, -0.115, 0, 0.6, 1, 0], FALANDO = [0, -0.02, 0, 0.9, 1, 0];
/** Da base da cabeça ao orbe, mais a folga acima do que ela ergue. */
const ACIMA = 0.45;
/** Contorno mais fino que isto na tela, em pixels, só serrilha: não é desenhado. */
const CONTORNO = 0.6;
const CAMPO = 22, LONGE = 2.35, MEIA_TELA = LONGE * Math.tan((CAMPO * PI) / 360);

/**
 * Desenha a Rika na tela dada. Com `data-orbe="x y raio"` na tela (centro em partes da largura e da altura, raio em partes da altura),
 * ela segura o orbe que a página desenha ali: a câmera casa os dois tamanhos, as mãos o envolvem e `brilho()` diz a força e a cor da luz dele.
 * `orbe({ x, y, largo, alto, agito, gelo })` conta onde ela o levou, com que forma, em raios dele parado ali, e quanto ela o congelou.
 * `boca()` devolve os cinco visemas do instante; `animacao(arquivo)`, o endereço de um arquivo de models/anim.
 */
export async function criarCorpo(tela, { modelo, reserva, animacao, boca, calmo, brilho, orbe: contar = () => {} }) {
  const pintor = new WebGLRenderer({ canvas: tela, alpha: true, antialias: true, powerPreference: 'low-power' }), cena = new Scene(), camera = new PerspectiveCamera(CAMPO, 1, 0.1, 20), tempo = new Timer(), luz = new DirectionalLight(0xffffff, 2.6), ambiente = new AmbientLight(0xbfe6ff, 0.9), clarao = new PointLight(0x74dfff, 0, 0, 1.4);
  luz.position.set(0.6, 1.6, 2); cena.add(luz, ambiente, clarao);
  const carregador = new GLTFLoader(); carregador.register((p) => new VRMLoaderPlugin(p)); carregador.register((p) => new VRMAnimationLoaderPlugin(p));
  const alvo = new Object3D(), nuca = new Vector3(), frente = new Vector3(), giro = new Quaternion(), vento = []; cena.add(alvo);
  let vrm, osso, tracos = {}, cabeca, abre = 0, fichas = {}, formas = {}, afasta = 1, direita = 0, gelo = 0; const orbe = new Vector3(), luzDele = [...PARADO];
  const aderecos = criarAderecos({ formas: () => formas, osso: (nome) => osso(nome) ?? osso('chest'), camera }), vao = furo(), magia = criarMagia({ grupo: aderecos.grupo, osso: (nome) => osso(nome) ?? osso('chest'), camera, altura: () => pintor.domElement.height }); cena.add(aderecos.grupo, vao);
  const movimentos = criarMovimentos({ catalogo: () => fichas, comOrbe: () => Boolean(tela.dataset.orbe), baixar: async (nome) => (await carregador.loadAsync(animacao(`${nome}.vrma`))).userData.vrmAnimations[0] });
  async function vestir(endereco) {
    const { userData: { vrm: nova } } = await carregador.loadAsync(endereco), antes = vrm; vrm = nova; VRMUtils.rotateVRM0(vrm);
    if (antes) { cena.remove(antes.scene); VRMUtils.deepDispose(antes.scene); }
    VRMUtils.combineSkeletons(vrm.scene); vrm.scene.traverse((o) => { o.frustumCulled = false; });
    vrm.scene.add(Object.assign(new VRMLookAtQuaternionProxy(vrm.lookAt), { name: 'olhar' }));
    osso = (nome) => vrm.humanoid.getNormalizedBoneNode(nome); limpos.clear(); tracos = acharTracos(vrm.scene); abre = ABRE_BRACOS[vrm.meta?.name] ?? 0;
    vrm.scene.traverse((o) => { for (const m of [o.material ?? []].flat()) if (m.alphaTest > 0 && !m.transparent) m.alphaToCoverage = true; }); contornar();
    await movimentos.vestir(vrm); cena.add(vrm.scene); arejar(); vrm.update(0);
    cabeca = osso('head').getWorldPosition(nuca).y; vrm.lookAt.target = alvo;
  }
  /** Cabelo e saia: juntas de mesmo peso dividem um vetor, e o vento só muda esses poucos vetores por quadro. */
  function arejar() {
    vento.length = 0; const porPeso = new Map();
    for (const { settings, bone } of vrm.springBoneManager?.joints ?? []) {
      const solta = /hair|skirt|ribbon|sash|cape/i.test(bone.name), chave = `${settings.gravityPower}|${solta}`;
      if (!porPeso.has(chave)) { const dir = new Vector3(0, -max(settings.gravityPower, solta ? QUEDA : 0), 0); porPeso.set(chave, dir); if (solta) vento.push(dir); }
      settings.gravityDir = porPeso.get(chave); settings.gravityPower = 1;
      // Sem arrasto nenhum, o casaco dela balançava sem parar.
      settings.dragForce = max(settings.dragForce, 0.12);
    }
  }
  const limpos = new Map(); await vestir(modelo).catch(() => vestir(reserva));

  const cara = structuredClone(NEUTRA), mira = { x: 0, y: 0, ate: 0 }, relance = { x: 0, y: 0 }, tremor = { x: 0, y: 0 }, olhos = { x: 0, y: 0 }, pescoco = { x: 0, y: 0, vx: 0, vy: 0 };
  let humor = NEUTRA, estado = {}, piscar = 2, sacada = 0, micro = 0, chamada, ultimo = 0, enfase = 0, voz = 0;
  const guardar = (o) => { if (!limpos.has(o)) limpos.set(o, o.quaternion.clone()); };
  const some = (nome, x, y, z) => { const o = osso(nome); if (o) { guardar(o); o.rotation.x += x; o.rotation.y += y; o.rotation.z += z; } };

  function mexer(dt, agora) {
    const suave = (de, para, ritmo) => de + (para - de) * (1 - exp(-dt * ritmo)), quieto = calmo();
    // O mixer só reescreve o osso cujo valor mudou: sem desfazer, a soma do quadro anterior ficaria e a cabeça giraria sem parar.
    for (const [o, antes] of limpos) o.quaternion.copy(antes);
    limpos.clear(); movimentos.mover(dt, quieto);
    // Nos clipes em que o rosto vira de propósito, os olhos vão junto em vez de ficar presos no cursor.
    const emCena = movimentos.emCena(), solto = emCena.reduce((m, c) => max(m, c.ficha.turns ? c.peso : 0), 0);
    const doGesto = emCena.findLast((c) => c.ficha.face && !c.saindo), feicao = doGesto ? { ...NEUTRA, ...poses.emotions[doGesto.ficha.face] } : humor;
    // Com os traços à parte, cada emoção usa os dela; sem eles, vale a mistura das cinco expressões do formato VRM.
    const comTracos = Boolean(tracos.BRW_Angry), dele = comTracos ? feicao.shapes ?? {} : {};
    cara.expr = cara.expr.map((v, i) => suave(v, comTracos ? 0 : feicao.expr?.[i] ?? 0, 7)); for (const t of TRACOS) cara.shapes[t] = suave(cara.shapes[t] ?? 0, dele[t] ?? 0, 7); cara.head = cara.head.map((v, i) => suave(v, humor.head?.[i] ?? 0, 5)); cara.lids = suave(cara.lids, feicao.lids ?? 0, 7); cara.chest_pitch = suave(cara.chest_pitch, humor.chest_pitch ?? 0, 5);

    // Olhar: os olhos saltam para o alvo e o pescoço chega depois, com inércia.
    if ((sacada -= dt) < 0) { sacada = 1.4 + random() * 3.4; const volta = random() < 0.55; relance.x = volta ? 0 : (random() - 0.5) * 0.4; relance.y = volta ? 0 : (random() - 0.5) * 0.2; if (abs(relance.x - olhos.x) > 0.16 && piscar > 0.4) piscar = 0; }
    if ((micro -= dt) < 0) { micro = 0.25 + random() * 0.9; const k = quieto ? 0 : 0.022; tremor.x = (random() - 0.5) * k; tremor.y = (random() - 0.5) * k; }
    const segue = agora < mira.ate, pensa = estado.thinking && !estado.speaking, x = pensa ? 0.34 : segue ? mira.x : relance.x, y = pensa ? 0.3 : segue ? mira.y : relance.y;
    olhos.x = suave(olhos.x, x + tremor.x, 24); olhos.y = suave(olhos.y, y + tremor.y, 24);
    const mola = 4.2, passo = (eixo, para) => { const v = `v${eixo}`; pescoco[v] += (mola * mola * (para - pescoco[eixo]) - 2 * mola * pescoco[v]) * dt; pescoco[eixo] += pescoco[v] * dt; };
    passo('x', x * (1 - solto)); passo('y', y * (1 - solto));
    some('head', cara.head[0] - pescoco.y * 0.2 + (estado.listening ? 0.03 : 0), cara.head[1] + pescoco.x * 0.3, cara.head[2]);
    some('neck', -pescoco.y * 0.06, pescoco.x * 0.13, 0);

    const visemas = boca(), fala = visemas.reduce((a, b) => a + b, 0), rosto = vrm.expressionManager, [aberta, redonda, esquerdo, direito] = expressao(emCena, fala);
    // A cabeça acentua as sílabas fortes da própria voz.
    voz = suave(voz, fala, 14); enfase = suave(enfase, max(0, voz - 0.35), 5); some('chest', cara.chest_pitch + enfase * 0.02, 0, 0); if (!quieto) some('head', enfase * 0.075, 0, 0);
    if (abre) for (const [lado, s] of [['left', 1], ['right', -1]]) { frente.set(s, 0, 0).applyQuaternion(osso(`${lado}UpperArm`).quaternion); const caido = min(1, max(0, (-frente.y - 0.72) / 0.2)); if (caido) some(`${lado}UpperArm`, 0, 0, s * abre * caido); }

    if (tela.dataset.orbe) segurar(emCena, suave, agora, quieto);
    alvo.position.set(olhos.x * 1.6, cabeca + olhos.y * 1.1, 2.2);
    if (solto) { const c = osso('head'); c.getWorldPosition(nuca); frente.set(0, 0, 2.2).applyQuaternion(c.getWorldQuaternion(giro)).add(nuca); alvo.position.lerp(frente, solto); }
    const agito = quieto ? 0 : 0.045 + 0.035 * sin(agora * 0.37) * sin(agora * 0.83 + 1); for (const v of vento) { v.x = agito * sin(agora * 1.27) + agito * 0.6; v.z = agito * 0.7 * sin(agora * 0.91 + 2); }

    // Rosto cheio de alegria já abre a boca do modelo; falando, ela cede lugar aos visemas.
    CARAS.forEach((nome, i) => rosto.setValue(nome, cara.expr[i] * (fala > 0.05 ? 0.55 : 0.8)));
    VOGAIS.forEach((nome, i) => rosto.setValue(nome, min(1, visemas[i] + (i === 0 ? aberta : i === 4 ? redonda : 0))));
    piscar -= dt; if (piscar < -0.16) piscar = random() < 0.16 ? 0.09 : 1.6 + random() * 4.2;
    const cede = 1 - 0.8 * min(1, fala * 1.4 + aberta + redonda); for (const t of TRACOS) for (const [malha, i] of tracos[t] ?? []) malha.morphTargetInfluences[i] = cara.shapes[t] * (t.startsWith('MTH') ? cede : 1);
    const palpebra = cara.expr[0] > 0.5 || cara.shapes.EYE_Joy > 0.5 ? 0 : max(cara.lids, piscar < 0 ? sin((-piscar / 0.16) * PI) : 0);
    rosto.setValue('blink', palpebra * (1 - max(esquerdo, direito))); rosto.setValue('blinkLeft', esquerdo); rosto.setValue('blinkRight', direito);
    vrm.update(dt); enquadrar(emCena, suave); aderecos.mostrar(emCena); magia.mostrar([...emCena, ...(quieto ? [] : discretos(dt, suave))]);
    return fala > 0 || emCena.length > 0 || segue;
  }
  /** Magia do dia a dia, bem pequena: espíritos em volta do orbe enquanto ela pensa ou de vez em quando, e geada e hálito visível de madrugada. */
  const espiritos = { tempo: 0, peso: 0, falta: 90, ficha: { fx: [{ kind: 'spirits', bone: 'hips', at: [0, 0.03, 0.2], from: 0, until: 1e6, count: 6, size: 0.37 }] } }, frio = { tempo: 0, peso: 0, ficha: { fx: [...['left', 'right'].map((lado) => ({ kind: 'frost', bone: `${lado}LowerArm`, at: [lado === 'left' ? 0.17 : -0.17, 0, 0], from: 0, until: 1e6, count: 9, size: 0.075 }))] } }, halito = { tempo: 0, peso: 1, ficha: { fx: [{ kind: 'breath', bone: 'head', at: [0, -0.02, 0.11], from: 5, until: 6.9, count: 14, size: 0.2 }] } };
  function discretos(dt, suave) {
    const hora = new Date().getHours(), noite = hora >= 23 || hora < 6, visita = (espiritos.falta -= dt) < 0; if (espiritos.falta < -25) espiritos.falta = 180 + random() * 180;
    espiritos.peso = suave(espiritos.peso, (estado.thinking && !estado.speaking) || visita ? 1 : 0, 1.6); espiritos.tempo += dt;
    if (!noite) return espiritos.peso > 0.01 ? [espiritos] : [];
    frio.peso = suave(frio.peso, 1, 0.5); frio.tempo += dt; halito.tempo = (halito.tempo + dt) % 9;
    return [espiritos, frio, halito].filter((c) => c.peso > 0.01);
  }
  /** Boca e pálpebras que o próprio movimento pede: bocejo, bico, piscadela. Falando, a boca é da voz. */
  function expressao(emCena, fala) {
    const r = [0, 0, 0, 0];
    for (const { ficha, tempo, peso } of emCena) for (const [trilha, de] of [[ficha.mouth, 0], [ficha.eyes, 2]]) if (trilha) chaves(trilha, tempo).forEach((v, i) => { r[de + i] = max(r[de + i], v * peso * (de || fala < 0.05 ? 1 : 0)); });
    return r;
  }
  /** As duas mãos ficam no orbe; falando, a direita se solta para gesticular, e um gesto pedido solta as duas. Nos movimentos com o orbe, o clipe leva as mãos e o orbe junto. */
  function segurar(emCena, suave, agora, quieto) {
    const solta = (c) => (c.papel === 'gesto' && c.ficha.arms !== false) || (c.papel === 'acaso' && (c.alcance[0] > 0 || c.ficha.orb)), gesto = emCena.reduce((m, c) => max(m, solta(c) ? c.peso : 0), 0);
    direita = suave(direita, estado.speaking && !quieto ? 1 : 0, 3);
    const quer = PARADO.map((v, i) => v + (FALANDO[i] - v) * direita); for (const c of emCena) if (c.ficha.orb || (c.papel === 'gesto' && c.ficha.arms !== false)) (c.ficha.orb ? chaves(c.ficha.orb, c.tempo) : DE_LADO).forEach((v, i) => { quer[i] += (v - quer[i]) * c.peso; });
    quer.forEach((v, i) => { luzDele[i] = v; }); gelo = emCena.reduce((m, c) => (c.ficha.ice ? max(m, chaves(c.ficha.ice, c.tempo)[0] * c.peso) : m), 0);
    orbe.set(luzDele[0], cabeca - ORBE.abaixo + luzDele[1], ORBE.frente + luzDele[2]);
    for (const [nome, s] of [['left', 1], ['right', -1]]) {
      for (const o of ossosDoAbraco(nome)) if (osso(o)) guardar(osso(o));
      const peso = (1 - gesto) * (s < 0 ? 1 - direita : 1); if (peso > 0.001) envolver({ osso, nome, s, centro: orbe, raio: ORBE.raio * luzDele[3], peso, onda: quieto ? 0 : 0.006 * sin(agora * 1.6 + s) });
    }
    const { forca = 1, cor } = brilho?.() ?? {}; if (cor) clarao.color.setRGB(...cor);
    clarao.position.copy(orbe); clarao.intensity = 0.13 * forca * (0.4 + 0.6 * luzDele[3]); luz.intensity = 1.7; ambiente.intensity = 0.75;
  }
  /** A câmera recua o quanto for preciso para as mãos do gesto e o que elas erguem ficarem na tela. */
  function enquadrar(emCena, suave) {
    vao.visible = Boolean(tela.dataset.orbe);
    if (vao.visible) {
      const [x, y, raio] = tela.dataset.orbe.split(' ').map(Number), meia = ORBE.raio / (2 * raio), casa = cabeca - ORBE.abaixo, acima = 2 * meia * y;
      const falta = emCena.reduce((m, { saindo, papel, alcance: [alto, largo] }) => (saindo || papel === 'postura' ? m : max(m, (alto + ACIMA) / acima, min(1.3, (largo + 0.02) / (meia * camera.aspect)))), 1); afasta = suave(afasta, falta, falta > afasta ? 7 : 2.6);
      const longe = meia / Math.tan((CAMPO * PI) / 360), fundo = (longe * afasta) / (longe * afasta - luzDele[2]) / afasta, [dx, dy, , tamanho, estica, agito] = luzDele, largo = tamanho * estica ** 0.8, alto = tamanho * estica ** -0.4;
      camera.position.set(-(x - 0.5) * 2 * meia * camera.aspect * afasta, casa - (0.5 - y) * 2 * meia * afasta, ORBE.frente + longe * afasta); camera.rotation.set(0, 0, 0);
      vao.position.copy(orbe); vao.scale.set(largo, alto, tamanho).multiplyScalar(ORBE.raio);
      contar({ x: (dx * fundo) / ORBE.raio, y: (dy * fundo) / ORBE.raio, largo: largo * fundo, alto: alto * fundo, agito, gelo });
      return;
    }
    const falta = emCena.reduce((m, { saindo, alcance: [alto, largo] }) => (saindo ? m : max(m, (alto + 0.21) / MEIA_TELA, min(1.35, (largo + 0.03) / (MEIA_TELA * camera.aspect)))), 1);
    afasta = suave(afasta, falta, falta > afasta ? 6 : 2.2);
    camera.position.set(0, cabeca - 0.17 + 0.04 * afasta, LONGE * afasta); camera.lookAt(0, cabeca - 0.17, 0);
  }
  let vivo = false;
  function quadro(ms) {
    chamada = requestAnimationFrame(quadro);
    if (ms - ultimo < (vivo ? 15 : 31)) return;
    ultimo = ms; tempo.update(ms); vivo = mexer(min(tempo.getDelta(), 0.05), ms / 1000); pintor.render(cena, camera);
  }
  /** Esconde o contorno que ficaria fino demais: serrilha a borda e desenha cada malha outra vez. */
  function contornar() {
    const [, , raio] = (tela.dataset.orbe ?? '').split(' ').map(Number), metro = (tela.clientHeight * min(devicePixelRatio, 2)) / (raio ? ORBE.raio / raio : 2 * MEIA_TELA);
    vrm?.scene.traverse((o) => { for (const m of [o.material ?? []].flat()) if (m.isOutline) m.visible = m.outlineWidthFactor * metro > CONTORNO; });
  }
  const medir = () => { const { clientWidth: l, clientHeight: a } = tela; if (!l) return; pintor.setPixelRatio(min(devicePixelRatio, 2)); pintor.setSize(l, a, false); camera.aspect = l / a; camera.updateProjectionMatrix(); contornar(); };
  new ResizeObserver(medir).observe(tela); medir();
  let naTela = true;
  const ligar = () => { cancelAnimationFrame(chamada); if (!document.hidden && naTela) chamada = requestAnimationFrame(quadro); };
  document.addEventListener('visibilitychange', ligar); new IntersectionObserver(([e]) => { naTela = e.isIntersecting; ligar(); }).observe(tela); ligar();
  // O catálogo e os clipes chegam depois da primeira imagem; os da conversa vêm antes, para a fala não esperar.
  const catalogo = fetch(animacao('index.json')).then((r) => (r.ok ? r.json() : {})).catch(() => ({})).then(async (f) => { fichas = f; movimentos.estado(estado); return f; });
  fetch(animacao('props.json')).then((r) => (r.ok ? r.json() : {})).then((f) => { formas = f; }).catch(() => {});
  catalogo.then(async (f) => { for (const n of Object.keys(f).filter((o) => f[o].kind === 'talk' || o === 'listen' || o === 'think')) await movimentos.trazer(n).catch(() => {}); });
  return {
    vestir,
    humor: (nome) => { humor = { ...NEUTRA, ...poses.emotions[nome] }; movimentos.humor(nome); },
    gesto: async (nome) => { await catalogo; movimentos.gesto(nome); },
    estado: (novo) => { estado = novo; movimentos.estado(novo); },
    sabe: (nome) => Boolean(fichas[nome]) && (fichas[nome].kind !== 'orb' || Boolean(tela.dataset.orbe)),
    ocupada: () => Boolean(estado.speaking || estado.listening || estado.thinking) || movimentos.emCena().some((c) => c.papel === 'gesto' && !c.saindo),
    olhar: (x, y) => Object.assign(mira, { x, y, ate: performance.now() / 1000 + 2.5 }),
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
