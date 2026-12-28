import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import { VRMAnimationLoaderPlugin, VRMLookAtQuaternionProxy, createVRMAnimationClip } from '@pixiv/three-vrm-animation';
import { AmbientLight, AnimationMixer, DirectionalLight, Object3D, PerspectiveCamera, Scene, Timer, WebGLRenderer } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import poses from '../../poses.json';

const { sin, exp, random, PI, min, max } = Math;
const VOGAIS = ['aa', 'ih', 'ou', 'ee', 'oh'], CARAS = ['happy', 'angry', 'sad', 'relaxed', 'surprised'], NEUTRA = { expr: [0, 0, 0, 0, 0], lids: 0, head: [0, 0, 0], chest_pitch: 0 };
const vai = (t, voltas = 1) => sin(t * PI * 2 * voltas) * sin(t * PI), arco = (t) => sin(t * PI);
/** Gestos curtos somados à animação de repouso: osso → [x, y, z] em radianos, com `t` de 0 a 1. */
const GESTOS = {
  nod: [0.9, (t) => ({ head: [0.22 * Math.abs(vai(t, 1)), 0, 0] })],
  shake: [1, (t) => ({ head: [0, 0.3 * vai(t, 1.5), 0] })],
  tilt: [1.4, (t) => ({ head: [0, 0.05 * arco(t), 0.24 * arco(t)] })],
  laugh: [1.3, (t) => ({ head: [-0.12 * arco(t), 0, 0.05 * vai(t, 2)], chest: [0.05 * vai(t, 4), 0, 0], spine: [0.05 * arco(t), 0, 0] })],
  shrug: [1.3, (t) => ({ leftShoulder: [0, 0, 0.22 * arco(t)], rightShoulder: [0, 0, -0.22 * arco(t)], head: [0, 0, 0.14 * arco(t)], leftLowerArm: [0, -0.5 * arco(t), 0], rightLowerArm: [0, 0.5 * arco(t), 0] })],
  lean_in: [1.8, (t) => ({ spine: [0.14 * arco(t), 0, 0], neck: [-0.06 * arco(t), 0, 0] })],
  look_away: [1.8, (t) => ({ head: [0.04 * arco(t), -0.42 * arco(t), 0] })],
  wave: [2.2, (t, k = min(1, arco(t) * 2)) => ({ rightUpperArm: [-0.3 * k, -0.2 * k, -2.35 * k], rightLowerArm: [0, -0.6 * k, (-0.35 + 0.35 * sin(t * PI * 9)) * k], head: [0, 0, -0.08 * k] })],
  cheer: [1.8, (t, k = min(1, arco(t) * 2)) => ({ leftUpperArm: [-0.2 * k, 0, 2.3 * k], rightUpperArm: [-0.2 * k, 0, -2.3 * k], head: [-0.1 * k, 0, 0], spine: [-0.05 * k, 0, 0] })],
};

/** Desenha a Rika na tela dada. `boca()` devolve os cinco visemas do instante. */
export async function criarCorpo(tela, { modelo, reserva, repouso, boca, calmo }) {
  const pintor = new WebGLRenderer({ canvas: tela, alpha: true, antialias: true, powerPreference: 'low-power' }), cena = new Scene(), camera = new PerspectiveCamera(22, 1, 0.1, 20), tempo = new Timer(), luz = new DirectionalLight(0xffffff, 2.6);
  luz.position.set(0.6, 1.6, 2); cena.add(luz, new AmbientLight(0xbfe6ff, 0.9));
  const carregador = new GLTFLoader(); carregador.register((p) => new VRMLoaderPlugin(p)); carregador.register((p) => new VRMAnimationLoaderPlugin(p));
  const { userData: { vrmAnimations } } = await carregador.loadAsync(repouso), alvo = new Object3D(); cena.add(alvo);
  let vrm, osso, mixer, cabeca;
  async function vestir(endereco) {
    const { userData: { vrm: nova } } = await carregador.loadAsync(endereco), antes = vrm; vrm = nova; VRMUtils.rotateVRM0(vrm);
    if (antes) { cena.remove(antes.scene); VRMUtils.deepDispose(antes.scene); }
    VRMUtils.combineSkeletons(vrm.scene); vrm.scene.traverse((o) => { o.frustumCulled = false; });
    vrm.scene.add(Object.assign(new VRMLookAtQuaternionProxy(vrm.lookAt), { name: 'olhar' })); cena.add(vrm.scene);
    osso = (nome) => vrm.humanoid.getNormalizedBoneNode(nome); mixer = new AnimationMixer(vrm.scene);
    const clipe = createVRMAnimationClip(vrmAnimations[0], vrm), quadril = osso('hips'), caminho = `${quadril.name}.position`;
    // A animação foi feita em outro corpo: o quadril parte da altura dela, senão ela flutua.
    const trilho = clipe.tracks.find((f) => f.name === caminho);
    if (trilho) { const sobra = quadril.position.toArray().map((v, i) => v - trilho.values[i]); for (let i = 0; i < trilho.values.length; i += 1) trilho.values[i] += sobra[i % 3]; }
    mixer.clipAction(clipe).play(); mixer.update(0); vrm.update(0);
    cabeca = osso('head').getWorldPosition(new Object3D().position); vrm.lookAt.target = alvo; limpos.clear();
    camera.position.set(0, cabeca.y - 0.13, 2.35); camera.lookAt(0, cabeca.y - 0.17, 0);
  }
  const limpos = new Map(); await vestir(modelo).catch(() => vestir(reserva));

  const cara = structuredClone(NEUTRA), mira = { x: 0, y: 0, ate: 0 }, desvio = { x: 0, y: 0 }, olhos = { x: 0, y: 0 };
  let humor = NEUTRA, estado = {}, gesto, piscar = 2, sacada = 0, chamada, ultimo = 0;
  const some = (nome, [x, y, z]) => { const o = osso(nome); if (o) { if (!limpos.has(o)) limpos.set(o, o.quaternion.clone()); o.rotation.x += x; o.rotation.y += y; o.rotation.z += z; } };

  function mexer(dt, agora) {
    const suave = (de, para, ritmo) => de + (para - de) * (1 - exp(-dt * ritmo));
    // O mixer só reescreve o osso cujo valor mudou: sem desfazer, a soma do quadro anterior ficaria e a cabeça giraria sem parar.
    for (const [o, antes] of limpos) o.quaternion.copy(antes);
    limpos.clear(); mixer.update(calmo() ? 0 : dt);
    cara.expr = cara.expr.map((v, i) => suave(v, humor.expr?.[i] ?? 0, 7)); cara.head = cara.head.map((v, i) => suave(v, humor.head?.[i] ?? 0, 5)); cara.lids = suave(cara.lids, humor.lids ?? 0, 7); cara.chest_pitch = suave(cara.chest_pitch, humor.chest_pitch ?? 0, 5);
    if ((sacada -= dt) < 0) { sacada = 0.6 + random() * 2.6; desvio.x = (random() - 0.5) * 0.3; desvio.y = (random() - 0.5) * 0.16; }
    const segue = agora < mira.ate, pensa = estado.thinking && !estado.speaking, x = pensa ? 0.5 : segue ? mira.x : desvio.x, y = pensa ? 0.45 : segue ? mira.y : desvio.y;
    olhos.x = suave(olhos.x, x, 9); olhos.y = suave(olhos.y, y, 9);
    alvo.position.set(olhos.x * 1.6, cabeca.y + olhos.y * 1.1, 2.2);
    some('head', [cara.head[0] - olhos.y * 0.16 + (estado.listening ? 0.05 : 0), cara.head[1] + olhos.x * 0.24, cara.head[2] + (estado.listening ? 0.07 : 0)]);
    some('neck', [0, olhos.x * 0.1, 0]); some('chest', [cara.chest_pitch, 0, 0]);
    if (gesto) { const t = (agora - gesto.inicio) / gesto.dura; if (t >= 1) gesto = undefined; else for (const [nome, giro] of Object.entries(gesto.mover(t))) some(nome, giro); }
    const visemas = boca(), fala = visemas.reduce((a, b) => a + b, 0), rosto = vrm.expressionManager;
    // Rosto cheio de alegria já abre a boca do modelo; falando, ela cede lugar aos visemas.
    CARAS.forEach((nome, i) => rosto.setValue(nome, cara.expr[i] * (fala > 0.05 ? 0.55 : 0.8)));
    VOGAIS.forEach((nome, i) => rosto.setValue(nome, visemas[i]));
    piscar -= dt; if (piscar < -0.16) piscar = 1.4 + random() * 4.2;
    rosto.setValue('blink', cara.expr[0] > 0.5 ? 0 : max(cara.lids, piscar < 0 ? sin((-piscar / 0.16) * PI) : 0));
    vrm.update(dt);
    return fala > 0 || gesto || segue;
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
  return {
    vestir,
    humor: (nome) => { humor = { ...NEUTRA, ...poses.emotions[nome] }; },
    gesto: (nome) => { if (GESTOS[nome]) gesto = { inicio: performance.now() / 1000, dura: GESTOS[nome][0], mover: GESTOS[nome][1] }; },
    estado: (novo) => { estado = novo; },
    olhar: (x, y) => Object.assign(mira, { x, y, ate: performance.now() / 1000 + 2.5 }),
  };
}
