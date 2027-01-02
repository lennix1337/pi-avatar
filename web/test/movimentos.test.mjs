import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { VRMAnimation } from '@pixiv/three-vrm-animation';
import { AnimationMixer, Object3D, QuaternionKeyframeTrack } from 'three';
import { criarMovimentos, escolherBase, precarregar } from '../src/movimentos.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ANIM_DIR = path.resolve(__dirname, '../../models/anim');

function deferred() {
  let resolve, reject;
  const promise = new Promise((ok, err) => { resolve = ok; reject = err; });
  return { promise, resolve, reject };
}

function makeFakeVrm() {
  const scene = new Object3D();
  const bones = {
    hips: Object.assign(new Object3D(), { name: 'Normalized_hips' }),
    spine: Object.assign(new Object3D(), { name: 'Normalized_spine' }),
    rightUpperArm: Object.assign(new Object3D(), { name: 'Normalized_rightUpperArm' }),
  };
  for (const bone of Object.values(bones)) scene.add(bone);
  return {
    scene,
    meta: { metaVersion: '1' },
    humanoid: {
      normalizedHumanBones: bones,
      getNormalizedBoneNode: (name) => bones[name] ?? null,
    },
  };
}

function makeFakeVrma(duration = 1) {
  const anim = new VRMAnimation();
  anim.duration = duration;
  anim.humanoidTracks.rotation.set(
    'rightUpperArm',
    new QuaternionKeyframeTrack('rightUpperArm.quaternion', [0, duration], [0, 0, 0, 1, 0, 0.2, 0, 0.98]),
  );
  anim.humanoidTracks.rotation.set(
    'hips',
    new QuaternionKeyframeTrack('hips.quaternion', [0, duration], [0, 0, 0, 1, 0, 0.05, 0, 0.998]),
  );
  return anim;
}

function ficha(kind, extra = {}) {
  return { kind, emotions: ['neutral'], weight: 1, in: 0.1, out: 0.1, reach: [0, 0], ...extra };
}

test('escolherBase selects listen, think, and up to 2 neutral talk clips from real index.json', () => {
  const index = JSON.parse(fs.readFileSync(path.join(ANIM_DIR, 'index.json'), 'utf8'));
  const core = escolherBase(index);
  assert.deepEqual(core, ['listen', 'think', 'talk_calm', 'talk_explain']);

  const coreBytes = core.reduce((sum, name) => sum + fs.statSync(path.join(ANIM_DIR, `${name}.vrma`)).size, 0);
  const idleBytes = fs.statSync(path.join(ANIM_DIR, 'idle.vrma')).size;
  assert.equal(coreBytes, 124_508);
  assert.equal(coreBytes + idleBytes, 149_336);
});

test('escolherBase filters missing listen/think and handles fewer than 2 neutral talk clips', () => {
  assert.deepEqual(escolherBase({}), []);
  assert.deepEqual(escolherBase(undefined), []);
  assert.deepEqual(
    escolherBase({
      think: ficha('idle'),
      talk_happy: ficha('talk', { emotions: ['happy'] }),
      talk_one: ficha('talk', { emotions: ['neutral'] }),
      wave: ficha('gesture'),
    }),
    ['think', 'talk_one'],
  );
});

test('precarregar enforces bounded concurrency of 3 and tolerates individual errors', async () => {
  const gates = new Map();
  let active = 0;
  let maxActive = 0;
  const started = [];

  const run = precarregar(['a', 'b', 'c', 'd', 'e'], async (nome) => {
    started.push(nome);
    active += 1;
    maxActive = Math.max(maxActive, active);
    const gate = deferred();
    gates.set(nome, gate);
    try {
      await gate.promise;
    } finally {
      active -= 1;
    }
  }, 3);

  await Promise.resolve();
  assert.deepEqual(started, ['a', 'b', 'c']);
  assert.equal(maxActive, 3);

  gates.get('b').reject(new Error('network error'));
  await new Promise((ok) => setTimeout(ok, 0));
  assert.deepEqual(started, ['a', 'b', 'c', 'd']);
  assert.equal(maxActive, 3);

  gates.get('a').resolve();
  gates.get('c').resolve();
  await new Promise((ok) => setTimeout(ok, 0));
  assert.deepEqual(started, ['a', 'b', 'c', 'd', 'e']);

  gates.get('d').resolve();
  gates.get('e').resolve();
  await run;
  assert.equal(maxActive, 3);
});

test('lazy on-demand loading cancels stale gesture and posture requests', async () => {
  const cat = {
    idle: ficha('idle', { loop: true }),
    listen: ficha('idle', { loop: true }),
    think: ficha('idle', { loop: true }),
    wave: ficha('gesture'),
    peace: ficha('gesture'),
  };
  const gates = new Map();
  const fetched = [];
  const movimentos = criarMovimentos({
    catalogo: () => cat,
    comOrbe: () => false,
    baixar: (nome) => {
      fetched.push(nome);
      if (nome === 'idle') return Promise.resolve(makeFakeVrma());
      const gate = deferred();
      gates.set(nome, gate);
      return gate.promise;
    },
  });

  await movimentos.vestir(makeFakeVrm());
  assert.deepEqual(fetched, ['idle']);

  // Trigger wave, then peace before wave finishes loading.
  movimentos.gesto('wave');
  movimentos.gesto('peace');
  gates.get('peace').resolve(makeFakeVrma());
  await new Promise((ok) => setTimeout(ok, 0));
  gates.get('wave').resolve(makeFakeVrma());
  await new Promise((ok) => setTimeout(ok, 0));

  assert.deepEqual(movimentos.emCena().map((c) => c.nome), ['peace']);

  // Switch posture think -> listen while think is still in flight.
  movimentos.estado({ thinking: true });
  movimentos.estado({ listening: true });
  gates.get('listen').resolve(makeFakeVrma());
  await new Promise((ok) => setTimeout(ok, 0));
  gates.get('think').resolve(makeFakeVrma());
  await new Promise((ok) => setTimeout(ok, 0));

  const posturas = movimentos.emCena().filter((c) => c.papel === 'postura').map((c) => c.nome);
  assert.deepEqual(posturas, ['listen']);
});

test('LRU cache caps at 48, refreshes recency, preserves idle and active clips, and cleans up prontos', async () => {
  const cat = {
    idle: ficha('idle', { loop: true }),
    active_clip: ficha('gesture', { loop: true }),
    finished_clip: ficha('gesture'),
    refreshed_clip: ficha('gesture'),
  };
  for (let i = 0; i < 60; i += 1) cat[`g_${i}`] = ficha('gesture');

  const counts = new Map();
  const movimentos = criarMovimentos({
    catalogo: () => cat,
    comOrbe: () => false,
    baixar: async (nome) => {
      counts.set(nome, (counts.get(nome) ?? 0) + 1);
      return makeFakeVrma(0.5);
    },
  });

  const uncached = [];
  const origUncache = AnimationMixer.prototype.uncacheClip;
  AnimationMixer.prototype.uncacheClip = function (clip) {
    uncached.push(clip.name);
    return origUncache.call(this, clip);
  };
  try {
    await movimentos.vestir(makeFakeVrm());
    assert.equal(counts.get('idle'), 1);

    // Compile and play finished_clip until it exits pilha, so it sits in both guardados and prontos.
    movimentos.gesto('finished_clip');
    await new Promise((ok) => setTimeout(ok, 0));
    assert.deepEqual(movimentos.emCena().map((c) => c.nome), ['finished_clip']);
    for (let i = 0; i < 20; i += 1) movimentos.mover(0.1, false);
    assert.deepEqual(movimentos.emCena(), []);

    // Start active_clip so it stays active in pilha.
    movimentos.gesto('active_clip');
    await new Promise((ok) => setTimeout(ok, 0));
    movimentos.mover(0.05, false);
    assert.deepEqual(movimentos.emCena().map((c) => c.nome), ['active_clip']);

    // Load refreshed_clip and g_0..g_43 (total = 48 entries: idle, finished_clip, active_clip, refreshed_clip, g_0..g_43).
    await movimentos.trazer('refreshed_clip');
    for (let i = 0; i < 44; i += 1) await movimentos.trazer(`g_${i}`);
    assert.equal(counts.get('finished_clip'), 1);
    assert.equal(counts.get('refreshed_clip'), 1);

    // Touch refreshed_clip to move it to most-recently-used.
    await movimentos.trazer('refreshed_clip');
    assert.equal(counts.get('refreshed_clip'), 1);

    // Load 2 more clips (g_44, g_45): must evict finished_clip and g_0, while preserving idle, active_clip, and refreshed_clip.
    await movimentos.trazer('g_44');
    await movimentos.trazer('g_45');

    // finished_clip was in prontos, so its mixer clips must be uncached.
    assert.ok(uncached.length > 0);
    assert.ok(uncached.every((name) => name.startsWith('finished_clip.')));

    // idle, active_clip, and refreshed_clip are still cached (no new baixar calls).
    await movimentos.trazer('idle');
    await movimentos.trazer('active_clip');
    await movimentos.trazer('refreshed_clip');
    assert.equal(counts.get('idle'), 1);
    assert.equal(counts.get('active_clip'), 1);
    assert.equal(counts.get('refreshed_clip'), 1);

    // finished_clip and g_0 were evicted, so requesting them again triggers baixar again.
    await movimentos.trazer('finished_clip');
    await movimentos.trazer('g_0');
    assert.equal(counts.get('finished_clip'), 2);
    assert.equal(counts.get('g_0'), 2);

    // mover() still runs cleanly with idle intact and active_clip still playing.
    movimentos.mover(0.05, false);
    assert.deepEqual(movimentos.emCena().map((c) => c.nome), ['active_clip']);
  } finally {
    AnimationMixer.prototype.uncacheClip = origUncache;
  }
});
