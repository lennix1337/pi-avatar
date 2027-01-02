import assert from 'node:assert/strict';
import test from 'node:test';
import { VRMAnimation } from '@pixiv/three-vrm-animation';
import { BufferGeometry, Mesh, MeshStandardMaterial, Object3D, QuaternionKeyframeTrack, Scene, ShaderMaterial, Texture } from 'three';
import { criarMovimentos } from '../src/movimentos.js';
import { coletarTexturas, criarControladorLook, criarRecuperacaoCorpo, criarTrocaModelo, ligarContextoWebGL } from '../src/recuperacao.js';
import { criarRoupas } from '../src/roupas.js';

function deferred() {
  let resolve, reject;
  const promise = new Promise((ok, err) => { resolve = ok; reject = err; });
  return { promise, resolve, reject };
}

function makeFakeVrm(name) {
  const scene = new Object3D();
  scene.name = `scene_${name}`;
  const bones = {
    hips: Object.assign(new Object3D(), { name: 'Normalized_hips' }),
    head: Object.assign(new Object3D(), { name: 'Normalized_head' }),
    rightUpperArm: Object.assign(new Object3D(), { name: 'Normalized_rightUpperArm' }),
  };
  for (const bone of Object.values(bones)) scene.add(bone);
  const mesh = new Mesh(new BufferGeometry(), new MeshStandardMaterial({ name: `Mat_${name}` }));
  scene.add(mesh);
  return {
    name,
    scene,
    meta: { name, metaVersion: '1' },
    lookAt: { target: null },
    humanoid: {
      normalizedHumanBones: bones,
      getNormalizedBoneNode: (n) => bones[n] ?? null,
    },
    springBoneManager: { colliderGroups: [], joints: new Set() },
    update() {},
  };
}

function makeFakeVrma(duration = 1) {
  const anim = new VRMAnimation();
  anim.duration = duration;
  anim.humanoidTracks.rotation.set(
    'hips',
    new QuaternionKeyframeTrack('hips.quaternion', [0, duration], [0, 0, 0, 1, 0, 0.05, 0, 0.998]),
  );
  return anim;
}

test('webglcontextlost calls preventDefault, pauses rendering, notifies UI, and webglcontextrestored recovers cleanly', async () => {
  const canvas = new EventTarget();
  const events = [];
  let paused = 0;
  let resumed = 0;
  let measured = 0;
  let restoredResources = 0;

  const ctx = ligarContextoWebGL(canvas, {
    pausar: () => { paused += 1; },
    retomar: () => { resumed += 1; },
    medir: () => { measured += 1; },
    restaurarRecursos: async () => { restoredResources += 1; },
    aoContexto: (tipo, erro) => { events.push([tipo, erro]); },
  });

  const lostEvent = new Event('webglcontextlost', { cancelable: true });
  canvas.dispatchEvent(lostEvent);

  assert.equal(lostEvent.defaultPrevented, true);
  assert.equal(ctx.perdido(), true);
  assert.equal(paused, 1);
  assert.equal(resumed, 0);
  assert.deepEqual(events, [['lost', undefined]]);

  const restoredEvent = new Event('webglcontextrestored');
  canvas.dispatchEvent(restoredEvent);
  await new Promise((ok) => setTimeout(ok, 0));

  assert.equal(ctx.perdido(), false);
  assert.equal(measured, 1);
  assert.equal(restoredResources, 1);
  assert.equal(resumed, 1);
  assert.deepEqual(events, [['lost', undefined], ['restoring', undefined], ['restored', undefined]]);

  ctx.desligar();
  canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
  assert.equal(paused, 1);
});

test('webglcontextrestored failure notifies failed handler and keeps render loop paused', async () => {
  const canvas = new EventTarget();
  const events = [];
  let paused = 0;
  let resumed = 0;

  const ctx = ligarContextoWebGL(canvas, {
    pausar: () => { paused += 1; },
    retomar: () => { resumed += 1; },
    medir: () => {},
    restaurarRecursos: async () => { throw new Error('shader compile failed'); },
    aoContexto: (tipo, erro) => { events.push([tipo, erro?.message]); },
  });

  canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
  canvas.dispatchEvent(new Event('webglcontextrestored'));
  await new Promise((ok) => setTimeout(ok, 0));

  assert.equal(ctx.perdido(), true);
  assert.equal(resumed, 0);
  assert.equal(paused, 2);
  assert.deepEqual(events, [['lost', undefined], ['restoring', undefined], ['failed', 'shader compile failed']]);
});

test('second webglcontextlost during async restoration cancels stale restore', async () => {
  const canvas = new EventTarget();
  const gate = deferred();
  const events = [];
  let resumed = 0;

  const ctx = ligarContextoWebGL(canvas, {
    pausar: () => {},
    retomar: () => { resumed += 1; },
    medir: () => {},
    restaurarRecursos: () => gate.promise,
    aoContexto: (tipo) => { events.push(tipo); },
  });

  canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
  canvas.dispatchEvent(new Event('webglcontextrestored'));
  canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
  gate.resolve();
  await new Promise((ok) => setTimeout(ok, 0));

  assert.equal(ctx.perdido(), true);
  assert.equal(resumed, 0);
  assert.deepEqual(events, ['lost', 'restoring', 'lost']);
});

test('criarRecuperacaoCorpo shows calm status on lost, dismisses on restored, and falls back to retry card on timeout', () => {
  const statuses = [];
  const errors = [];
  let clearedStatus = 0;
  let clearedError = 0;
  const timers = new Map();
  let nextTimerId = 1;

  const rec = criarRecuperacaoCorpo({
    mostrarStatus: (t, d) => statuses.push({ t, d }),
    limparStatus: () => { clearedStatus += 1; },
    mostrarErro: (erro, opcoes) => errors.push({ erro, opcoes }),
    limparErro: () => { clearedError += 1; },
    timeoutMs: 3000,
    agendar: (fn, ms) => { const id = nextTimerId++; timers.set(id, { fn, ms }); return id; },
    cancelar: (id) => { timers.delete(id); },
  });

  // Lost -> restored before timeout.
  rec.aoContexto('lost');
  assert.equal(rec.perdido(), true);
  assert.equal(statuses.length, 1);
  assert.equal(timers.size, 1);
  assert.equal(errors.length, 0);

  rec.aoContexto('restored');
  assert.equal(rec.perdido(), false);
  assert.equal(timers.size, 0);
  assert.equal(clearedStatus, 1);
  assert.equal(clearedError, 1);
  assert.equal(errors.length, 0);

  // Lost -> timeout expires -> retry card shown in Portuguese with focus request.
  rec.aoContexto('lost');
  assert.equal(timers.size, 1);
  const [{ fn, ms }] = timers.values();
  assert.equal(ms, 3000);
  fn();

  assert.equal(errors.length, 1);
  assert.equal(errors[0].opcoes.titulo, 'O avatar 3D parou de responder');
  assert.equal(errors[0].opcoes.detalhe, 'O contexto WebGL foi perdido e não voltou sozinho.');
  assert.equal(errors[0].opcoes.foco, true);
});

test('failed look switch keeps current character, does not write localStorage, and does not replay morar or surgir', async () => {
  let personagem = 'neve';
  const saved = [];
  let morarCalls = 0;
  let surgirCalls = 0;
  const warned = [];

  const corpo = {
    async vestir(url) {
      if (url.includes('custom_desktop')) throw new Error('404 Not Found');
      return true;
    },
    surgir() { surgirCalls += 1; },
  };

  const ctrl = criarControladorLook({
    obterAtual: () => personagem,
    definirAtual: (nome) => { personagem = nome; },
    obterCorpo: () => corpo,
    modelo: (nome) => `https://panel.local/${encodeURIComponent(nome)}.vrm`,
    salvar: (nome) => saved.push(nome),
    morar: () => { morarCalls += 1; },
    avisar: (nome, erro) => warned.push([nome, erro.message]),
  });

  ctrl.receber('custom_desktop');
  await new Promise((ok) => setTimeout(ok, 0));

  assert.equal(personagem, 'neve');
  assert.deepEqual(saved, []);
  assert.equal(morarCalls, 0);
  assert.equal(surgirCalls, 0);
  assert.deepEqual(warned, [['custom_desktop', '404 Not Found']]);

  // Valid switch succeeds and persists only after swap completes.
  ctrl.receber('carmim');
  await new Promise((ok) => setTimeout(ok, 0));

  assert.equal(personagem, 'carmim');
  assert.deepEqual(saved, ['carmim']);
  assert.equal(morarCalls, 1);
  assert.equal(surgirCalls, 1);
});

test('concurrent look switches serialize and coalesce to the latest valid character', async () => {
  let personagem = 'neve';
  const saved = [];
  const gates = new Map();
  const attempted = [];

  const corpo = {
    async vestir(url) {
      const name = url.split('/').pop().replace('.vrm', '');
      attempted.push(name);
      const gate = deferred();
      gates.set(name, gate);
      await gate.promise;
      return true;
    },
    surgir() {},
  };

  const ctrl = criarControladorLook({
    obterAtual: () => personagem,
    definirAtual: (nome) => { personagem = nome; },
    obterCorpo: () => corpo,
    modelo: (nome) => `https://panel.local/${encodeURIComponent(nome)}.vrm`,
    salvar: (nome) => saved.push(nome),
    morar: () => {},
    avisar: () => {},
  });

  ctrl.receber('carmim');
  await Promise.resolve();
  assert.deepEqual(attempted, ['carmim']);

  // While carmim is loading, two more looks arrive; intermediate 'missing' is coalesced.
  ctrl.receber('missing');
  ctrl.receber('neve');

  gates.get('carmim').resolve();
  await new Promise((ok) => setTimeout(ok, 0));
  assert.deepEqual(attempted, ['carmim', 'neve']);
  assert.equal(personagem, 'carmim');
  assert.deepEqual(saved, ['carmim']);

  gates.get('neve').resolve();
  await new Promise((ok) => setTimeout(ok, 0));
  assert.equal(personagem, 'neve');
  assert.deepEqual(saved, ['carmim', 'neve']);
});

test('mid-swap failure in roupas.dona preserves previous VRM in scene and disposes only candidate', async () => {
  const cena = new Scene();
  const vrmA = makeFakeVrm('neve');
  const vrmB = makeFakeVrm('carmim');
  const disposed = [];
  let atual;

  const vestir = criarTrocaModelo({
    carregar: async (url) => (url.includes('neve') ? vrmA : vrmB),
    cena,
    arrumar: () => {},
    solido: { vestir: () => {} },
    cabelo: { vestir: () => {} },
    roupas: {
      async dona(nova) {
        if (nova === vrmB) throw new Error('outfit failed');
        return () => {};
      },
    },
    movimentos: { async vestir() { return () => {}; } },
    descartar: (scene) => disposed.push(scene),
    preparar: () => {},
    obterAtual: () => atual,
    aplicar: (nova) => { atual = nova; },
  });

  await vestir('https://panel.local/neve.vrm');
  assert.equal(atual, vrmA);
  assert.equal(cena.children.includes(vrmA.scene), true);

  await assert.rejects(() => vestir('https://panel.local/carmim.vrm'), /outfit failed/);
  assert.equal(atual, vrmA);
  assert.equal(cena.children.includes(vrmA.scene), true);
  assert.equal(cena.children.includes(vrmB.scene), false);
  assert.deepEqual(disposed, [vrmB.scene]);
});

test('mid-swap failure in movimentos.vestir rolls back roupas, preserves previous VRM, and disposes only candidate', async () => {
  const cena = new Scene();
  const vrmA = makeFakeVrm('neve');
  const vrmB = makeFakeVrm('carmim');
  const disposed = [];
  let atual;
  let roupaRolledBack = false;

  const movimentos = criarMovimentos({
    catalogo: () => ({ idle: { kind: 'idle', loop: true, emotions: ['neutral'], weight: 1, in: 0.1, out: 0.1, reach: [0, 0] } }),
    comOrbe: () => false,
    baixar: async () => makeFakeVrma(),
  });

  let failMovimentos = false;
  const movimentosProxy = {
    async vestir(nova) {
      if (failMovimentos) throw new Error('idle animation failed');
      return movimentos.vestir(nova);
    },
  };

  const vestir = criarTrocaModelo({
    carregar: async (url) => (url.includes('neve') ? vrmA : vrmB),
    cena,
    arrumar: () => {},
    solido: { vestir: () => {} },
    cabelo: { vestir: () => {} },
    roupas: {
      async dona(nova) {
        return () => { if (nova === vrmB) roupaRolledBack = true; };
      },
    },
    movimentos: movimentosProxy,
    descartar: (scene) => disposed.push(scene),
    preparar: () => {},
    obterAtual: () => atual,
    aplicar: (nova) => { atual = nova; },
  });

  await vestir('https://panel.local/neve.vrm');
  assert.equal(atual, vrmA);
  assert.equal(cena.children.includes(vrmA.scene), true);

  failMovimentos = true;
  await assert.rejects(() => vestir('https://panel.local/carmim.vrm'), /idle animation failed/);
  assert.equal(roupaRolledBack, true);
  assert.equal(atual, vrmA);
  assert.equal(cena.children.includes(vrmA.scene), true);
  assert.equal(cena.children.includes(vrmB.scene), false);
  assert.deepEqual(disposed, [vrmB.scene]);

  // Previous movimentos state still ticks cleanly after failed swap.
  assert.doesNotThrow(() => movimentos.mover(0.05, false));
});

test('superseded criarTrocaModelo call disposes superseded candidate without leaking or replacing active VRM', async () => {
  const cena = new Scene();
  const vrmA = makeFakeVrm('neve');
  const vrmB = makeFakeVrm('carmim');
  const vrmC = makeFakeVrm('outra');
  const disposed = [];
  const gateB = deferred();
  let atual;

  const vestir = criarTrocaModelo({
    carregar: async (url) => {
      if (url.includes('neve')) return vrmA;
      if (url.includes('carmim')) return gateB.promise;
      return vrmC;
    },
    cena,
    arrumar: () => {},
    solido: { vestir: () => {} },
    cabelo: { vestir: () => {} },
    roupas: { async dona() { return () => {}; } },
    movimentos: { async vestir() { return () => {}; } },
    descartar: (scene) => disposed.push(scene),
    preparar: () => {},
    obterAtual: () => atual,
    aplicar: (nova) => { atual = nova; },
  });

  await vestir('https://panel.local/neve.vrm');
  const swapB = vestir('https://panel.local/carmim.vrm');
  await Promise.resolve();
  const swapC = vestir('https://panel.local/outra.vrm');

  gateB.resolve(vrmB);
  const [resB, resC] = await Promise.all([swapB, swapC]);

  assert.equal(resB, false);
  assert.equal(resC, true);
  assert.equal(atual, vrmC);
  assert.equal(cena.children.includes(vrmC.scene), true);
  assert.equal(cena.children.includes(vrmB.scene), false);
  assert.equal(cena.children.includes(vrmA.scene), false);
  assert.deepEqual(disposed, [vrmB.scene, vrmA.scene]);
});

test('roupas.restaurar re-verifies frost uniforms and coletarTexturas finds uniform and standard textures', async () => {
  const roupas = criarRoupas({
    carregar: async () => { throw new Error('unused'); },
    endereco: (n) => `https://panel.local/${n}`,
    arrumar: () => {},
    aquecer: async () => {},
    cabelo: { juntar: () => {} },
  });

  const vrm = makeFakeVrm('neve');
  await roupas.dona(vrm, 'neve');

  const mat = vrm.scene.children.find((o) => o.isMesh).material;
  assert.ok(mat.userData.lado);
  assert.equal(mat.userData.lado.value, 0);

  // Simulate a material losing its frost hook or needing recompile after context restore.
  delete mat.userData.lado;
  const versionBefore = mat.version;
  roupas.restaurar();

  assert.ok(mat.userData.lado);
  assert.equal(mat.userData.lado.value, 0);
  assert.ok(mat.version > versionBefore);

  // coletarTexturas finds textures on both ShaderMaterial uniforms and standard material slots.
  const texUniform = new Texture();
  const texMap = new Texture();
  const meshUniform = new Mesh(new BufferGeometry(), new ShaderMaterial({ uniforms: { uTex: { value: texUniform } } }));
  const meshStandard = new Mesh(new BufferGeometry(), new MeshStandardMaterial({ map: texMap }));
  const group = new Object3D();
  group.add(meshUniform, meshStandard);

  const encontradas = coletarTexturas([group]);
  assert.equal(encontradas.has(texUniform), true);
  assert.equal(encontradas.has(texMap), true);
});
