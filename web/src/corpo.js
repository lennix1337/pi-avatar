import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import { VRMAnimationLoaderPlugin, VRMLookAtQuaternionProxy } from '@pixiv/three-vrm-animation';
import { AmbientLight, DirectionalLight, Object3D, PerspectiveCamera, PointLight, Quaternion, Scene, Timer, Vector3, WebGLRenderer } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import poses from '../../poses.json';
import { envolver } from './abraco.js';
import { criarMovimentos } from './movimentos.js';

const { sin, exp, random, abs, PI, min, max } = Math;
const VOGAIS = ['aa', 'ih', 'ou', 'ee', 'oh'], CARAS = ['happy', 'angry', 'sad', 'relaxed', 'surprised'], NEUTRA = { expr: [0, 0, 0, 0, 0], lids: 0, head: [0, 0, 0], chest_pitch: 0 };
/** Nestes clipes o rosto vira de propósito: os olhos vão junto em vez de ficar presos no cursor. */
const OLHAR_SOLTO = new Set(['look_away', 'idle_look', 'idle_skirt', 'idle_stretch', 'bow']);
/** Saia larga: quanto abrir os braços caídos, em radianos, para as mãos não entrarem no tecido. */
const ABRE_BRACOS = { Neve: 0.2 };
/** Gravidade mínima de cabelo e saia: sem ela, a mecha que um braço levanta fica parada no ar. */
const QUEDA = 0.28;
/** O orbe que ela segura, em metros: raio, quanto fica abaixo da base da cabeça e à frente do corpo. */
const ORBE = { raio: 0.19, abaixo: 0.41, frente: 0.3 };
const CAMPO = 22, LONGE = 2.35, MEIA_TELA = LONGE * Math.tan((CAMPO * PI) / 360);

/**
 * Desenha a Rika na tela dada. Com `data-orbe="x y raio"` na tela (centro em partes da largura e da altura, raio em partes da altura),
 * ela segura o orbe que a página desenha ali: a câmera casa os dois tamanhos, as mãos o envolvem e `brilho()` diz a força e a cor da luz dele.
 * `boca()` devolve os cinco visemas do instante; `animacao(arquivo)`, o endereço de um arquivo de models/anim.
 */
export async function criarCorpo(tela, { modelo, reserva, animacao, boca, calmo, brilho }) {
  const pintor = new WebGLRenderer({ canvas: tela, alpha: true, antialias: true, powerPreference: 'low-power' }), cena = new Scene(), camera = new PerspectiveCamera(CAMPO, 1, 0.1, 20), tempo = new Timer(), luz = new DirectionalLight(0xffffff, 2.6), ambiente = new AmbientLight(0xbfe6ff, 0.9), clarao = new PointLight(0x74dfff, 0, 0, 1.4);
  luz.position.set(0.6, 1.6, 2); cena.add(luz, ambiente, clarao);
  const carregador = new GLTFLoader(); carregador.register((p) => new VRMLoaderPlugin(p)); carregador.register((p) => new VRMAnimationLoaderPlugin(p));
  const alvo = new Object3D(), nuca = new Vector3(), frente = new Vector3(), giro = new Quaternion(), vento = []; cena.add(alvo);
  let vrm, osso, cabeca, abre = 0, fichas = {}, afasta = 1, direita = 0; const orbe = new Vector3();
  const movimentos = criarMovimentos({ catalogo: () => fichas, baixar: async (nome) => (await carregador.loadAsync(animacao(`${nome}.vrma`))).userData.vrmAnimations[0] });
  async function vestir(endereco) {
    const { userData: { vrm: nova } } = await carregador.loadAsync(endereco), antes = vrm; vrm = nova; VRMUtils.rotateVRM0(vrm);
    if (antes) { cena.remove(antes.scene); VRMUtils.deepDispose(antes.scene); }
    VRMUtils.combineSkeletons(vrm.scene); vrm.scene.traverse((o) => { o.frustumCulled = false; });
    vrm.scene.add(Object.assign(new VRMLookAtQuaternionProxy(vrm.lookAt), { name: 'olhar' }));
    osso = (nome) => vrm.humanoid.getNormalizedBoneNode(nome); limpos.clear(); abre = ABRE_BRACOS[vrm.meta?.name] ?? 0;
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
    const emCena = movimentos.emCena(), solto = emCena.reduce((m, c) => max(m, OLHAR_SOLTO.has(c.nome) ? c.peso : 0), 0);
    cara.expr = cara.expr.map((v, i) => suave(v, humor.expr?.[i] ?? 0, 7)); cara.head = cara.head.map((v, i) => suave(v, humor.head?.[i] ?? 0, 5)); cara.lids = suave(cara.lids, humor.lids ?? 0, 7); cara.chest_pitch = suave(cara.chest_pitch, humor.chest_pitch ?? 0, 5);

    // Olhar: os olhos saltam para o alvo e o pescoço chega depois, com inércia.
    if ((sacada -= dt) < 0) { sacada = 1.4 + random() * 3.4; const volta = random() < 0.55; relance.x = volta ? 0 : (random() - 0.5) * 0.4; relance.y = volta ? 0 : (random() - 0.5) * 0.2; if (abs(relance.x - olhos.x) > 0.16 && piscar > 0.4) piscar = 0; }
    if ((micro -= dt) < 0) { micro = 0.25 + random() * 0.9; const k = quieto ? 0 : 0.022; tremor.x = (random() - 0.5) * k; tremor.y = (random() - 0.5) * k; }
    const segue = agora < mira.ate, pensa = estado.thinking && !estado.speaking, x = pensa ? 0.34 : segue ? mira.x : relance.x, y = pensa ? 0.3 : segue ? mira.y : relance.y;
    olhos.x = suave(olhos.x, x + tremor.x, 24); olhos.y = suave(olhos.y, y + tremor.y, 24);
    const mola = 4.2, passo = (eixo, para) => { const v = `v${eixo}`; pescoco[v] += (mola * mola * (para - pescoco[eixo]) - 2 * mola * pescoco[v]) * dt; pescoco[eixo] += pescoco[v] * dt; };
    passo('x', x * (1 - solto)); passo('y', y * (1 - solto));
    some('head', cara.head[0] - pescoco.y * 0.2 + (estado.listening ? 0.03 : 0), cara.head[1] + pescoco.x * 0.3, cara.head[2]);
    some('neck', -pescoco.y * 0.06, pescoco.x * 0.13, 0);

    const visemas = boca(), fala = visemas.reduce((a, b) => a + b, 0), rosto = vrm.expressionManager;
    // A cabeça acentua as sílabas fortes da própria voz.
    voz = suave(voz, fala, 14); enfase = suave(enfase, max(0, voz - 0.35), 5); some('chest', cara.chest_pitch + enfase * 0.02, 0, 0); if (!quieto) some('head', enfase * 0.075, 0, 0);
    if (abre) for (const [lado, s] of [['left', 1], ['right', -1]]) { frente.set(s, 0, 0).applyQuaternion(osso(`${lado}UpperArm`).quaternion); const caido = min(1, max(0, (-frente.y - 0.72) / 0.2)); if (caido) some(`${lado}UpperArm`, 0, 0, s * abre * caido); }

    if (tela.dataset.orbe) segurar(emCena, suave, agora, quieto);
    alvo.position.set(olhos.x * 1.6, cabeca + olhos.y * 1.1, 2.2);
    if (solto) { const c = osso('head'); c.getWorldPosition(nuca); frente.set(0, 0, 2.2).applyQuaternion(c.getWorldQuaternion(giro)).add(nuca); alvo.position.lerp(frente, solto); }
    const agito = quieto ? 0 : 0.045 + 0.035 * sin(agora * 0.37) * sin(agora * 0.83 + 1); for (const v of vento) { v.x = agito * sin(agora * 1.27) + agito * 0.6; v.z = agito * 0.7 * sin(agora * 0.91 + 2); }

    // Rosto cheio de alegria já abre a boca do modelo; falando, ela cede lugar aos visemas.
    CARAS.forEach((nome, i) => rosto.setValue(nome, cara.expr[i] * (fala > 0.05 ? 0.55 : 0.8)));
    VOGAIS.forEach((nome, i) => rosto.setValue(nome, visemas[i]));
    piscar -= dt; if (piscar < -0.16) piscar = random() < 0.16 ? 0.09 : 1.6 + random() * 4.2;
    rosto.setValue('blink', cara.expr[0] > 0.5 ? 0 : max(cara.lids, piscar < 0 ? sin((-piscar / 0.16) * PI) : 0));
    vrm.update(dt); enquadrar(emCena, suave);
    return fala > 0 || emCena.length > 0 || segue;
  }
  /** As duas mãos ficam no orbe; falando, a direita se solta para gesticular, e um gesto pedido solta as duas. */
  function segurar(emCena, suave, agora, quieto) {
    const gesto = emCena.reduce((m, c) => max(m, c.papel === 'gesto' || (c.papel === 'acaso' && c.alcance[0] > 0) ? c.peso : 0), 0);
    direita = suave(direita, estado.speaking && !quieto ? 1 : 0, 3);
    orbe.set(0, cabeca - ORBE.abaixo, ORBE.frente);
    for (const [nome, s] of [['left', 1], ['right', -1]]) {
      for (const o of ['UpperArm', 'LowerArm', 'Hand']) guardar(osso(nome + o));
      envolver({ osso, nome, s, centro: orbe, raio: ORBE.raio, peso: (1 - gesto) * (s < 0 ? 1 - direita : 1), onda: quieto ? 0 : 0.006 * sin(agora * 1.6 + s) });
    }
    const { forca = 1, cor } = brilho?.() ?? {}; if (cor) clarao.color.setRGB(...cor);
    clarao.position.copy(orbe); clarao.intensity = 0.42 * forca; luz.intensity = 1.7; ambiente.intensity = 0.75;
  }
  /** A câmera recua o quanto for preciso para as mãos do gesto ficarem na tela. */
  function enquadrar(emCena, suave) {
    if (tela.dataset.orbe) {
      const [x, y, raio] = tela.dataset.orbe.split(' ').map(Number), meia = ORBE.raio / (2 * raio);
      camera.position.set(-(x - 0.5) * 2 * meia * camera.aspect, orbe.y - (0.5 - y) * 2 * meia, orbe.z + meia / Math.tan((CAMPO * PI) / 360)); camera.rotation.set(0, 0, 0);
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
  const medir = () => { const { clientWidth: l, clientHeight: a } = tela; if (!l) return; pintor.setPixelRatio(min(devicePixelRatio, 2)); pintor.setSize(l, a, false); camera.aspect = l / a; camera.updateProjectionMatrix(); };
  new ResizeObserver(medir).observe(tela); medir();
  let naTela = true;
  const ligar = () => { cancelAnimationFrame(chamada); if (!document.hidden && naTela) chamada = requestAnimationFrame(quadro); };
  document.addEventListener('visibilitychange', ligar); new IntersectionObserver(([e]) => { naTela = e.isIntersecting; ligar(); }).observe(tela); ligar();
  // O catálogo e os clipes chegam depois da primeira imagem; os da conversa vêm antes, para a fala não esperar.
  const catalogo = fetch(animacao('index.json')).then((r) => (r.ok ? r.json() : {})).catch(() => ({})).then(async (f) => { fichas = f; movimentos.estado(estado); return f; });
  catalogo.then(async (f) => { for (const n of Object.keys(f).filter((o) => f[o].kind === 'talk' || o === 'listen' || o === 'think')) await movimentos.trazer(n).catch(() => {}); });
  return {
    vestir,
    humor: (nome) => { humor = { ...NEUTRA, ...poses.emotions[nome] }; movimentos.humor(nome); },
    gesto: async (nome) => { await catalogo; movimentos.gesto(nome); },
    estado: (novo) => { estado = novo; movimentos.estado(novo); },
    olhar: (x, y) => Object.assign(mira, { x, y, ate: performance.now() / 1000 + 2.5 }),
  };
}
