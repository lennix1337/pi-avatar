import assert from 'node:assert/strict';
import test from 'node:test';
import { Bone, Object3D, Vector3 } from 'three';
import { criarCabelo } from '../src/cabelo.js';

function makeFakeSpringJoint(bone, child, initialLength = 0.08) {
  bone.updateWorldMatrix(true, true);
  child.updateWorldMatrix(true, true);
  const tail = new Vector3();
  child.getWorldPosition(tail);
  const next = new Vector3();
  const root = new Vector3();
  return {
    bone,
    child,
    center: null,
    _initialLocalMatrix: bone.matrix.clone(),
    _initialLocalRotation: bone.quaternion.clone(),
    _boneAxis: new Vector3(0, -1, 0),
    _worldSpaceBoneLength: initialLength,
    _currentTail: tail.clone(),
    _prevTail: tail.clone(),
    settings: {
      stiffness: 0.6,
      dragForce: 0.25,
      gravityPower: 0.2,
      gravityDir: new Vector3(0, -1, 0),
    },
    update(dt) {
      next
        .copy(this._currentTail)
        .multiplyScalar(2 - this.settings.dragForce)
        .addScaledVector(this._prevTail, this.settings.dragForce - 1)
        .addScaledVector(this.settings.gravityDir, dt * 0.5);
      this._prevTail.copy(this._currentTail);
      root.setFromMatrixPosition(this.bone.matrixWorld);
      this._currentTail.copy(next).sub(root).normalize().multiplyScalar(this._worldSpaceBoneLength).add(root);
    },
  };
}

function makeFakeCabeloVrm({ headRotationY = 0, withSpringManager = true } = {}) {
  const scene = new Object3D();
  const hips = new Bone();
  hips.name = 'hips';
  hips.position.set(0, 0.9, 0);
  const chest = new Bone();
  chest.name = 'chest';
  chest.position.set(0, 0.3, 0);
  const head = new Bone();
  head.name = 'head';
  head.position.set(0, 0.35, 0);
  if (headRotationY) head.rotation.y = headRotationY;
  hips.add(chest);
  chest.add(head);
  scene.add(hips);

  const joints = new Set();
  const topJoints = [];
  const longJoints = [];

  for (let i = 0; i < 2; i += 1) {
    const b = new Bone();
    b.name = `Hair_Top_${i}`;
    b.position.set(i ? 0.04 : -0.04, 0.14, 0.02);
    const c = new Bone();
    c.name = `Hair_Top_${i}_end`;
    c.position.set(0, -0.06, 0.02);
    b.add(c);
    head.add(b);
    const j = makeFakeSpringJoint(b, c, 0.065);
    joints.add(j);
    topJoints.push(j);
  }

  for (let strand = 0; strand < 2; strand += 1) {
    let parent = head;
    const xOff = (strand - 0.5) * 0.06;
    for (let seg = 0; seg < 4; seg += 1) {
      const b = new Bone();
      b.name = `Hair_Back_${strand}_${seg}`;
      b.position.set(seg === 0 ? xOff : 0, seg === 0 ? 0.05 : -0.08, seg === 0 ? -0.08 : 0);
      parent.add(b);
      const c = new Bone();
      c.name = `Hair_Back_${strand}_${seg + 1}`;
      c.position.set(0, -0.08, 0);
      b.add(c);
      if (seg < 3) parent = b;
      const j = makeFakeSpringJoint(b, c, 0.08);
      joints.add(j);
      longJoints.push(j);
    }
  }
  scene.updateWorldMatrix(true, true);

  const springBoneManager = withSpringManager
    ? {
        joints,
        update(dt) {
          for (const j of this.joints) j.update(dt);
        },
      }
    : null;

  return {
    scene,
    humanoid: {
      getRawBoneNode: (n) => ({ hips, chest, upperChest: chest, head }[n] ?? null),
    },
    springBoneManager,
    head,
    hips,
    topJoints,
    longJoints,
  };
}

test('mover uses cached deSopro map and substeps update top and long hair locks without errors', () => {
  const vrm = makeFakeCabeloVrm();
  const cabelo = criarCabelo();
  cabelo.vestir(vrm);

  cabelo.soprar({ x: 0, y: 1.5, vx: 0.4, vy: 0.1, vz: -0.1 });

  // Run 60 frames at 30 FPS (each frame executes 2 x 60 Hz substeps)
  for (let f = 0; f < 60; f += 1) {
    cabelo.mover(f / 30, false);
    vrm.springBoneManager.update(1 / 30);
  }

  for (const j of vrm.topJoints) {
    assert.ok(Number.isFinite(j._currentTail.x) && Number.isFinite(j._currentTail.y) && Number.isFinite(j._currentTail.z));
  }
  for (const j of vrm.longJoints) {
    assert.ok(Number.isFinite(j._currentTail.x) && Number.isFinite(j._currentTail.y) && Number.isFinite(j._currentTail.z));
    // Drawn hair locks receive PESO (~0.163) gravity via deSopro rather than QUEDA (0.28)
    assert.ok(j.settings.gravityDir.y < 0);
  }
});

test('juntar adds outfit cloth joints absent from deSopro and drops removed outfit joints', () => {
  const vrm = makeFakeCabeloVrm();
  const cabelo = criarCabelo();
  cabelo.vestir(vrm);

  // Add a skirt joint via outfit swap
  const skirtBone = new Bone();
  skirtBone.name = 'Skirt_Front_0';
  skirtBone.position.set(0, -0.05, 0.08);
  const skirtChild = new Bone();
  skirtChild.name = 'Skirt_Front_1';
  skirtChild.position.set(0, -0.1, 0);
  skirtBone.add(skirtChild);
  vrm.hips.add(skirtBone);
  vrm.scene.updateWorldMatrix(true, true);

  const skirtJoint = makeFakeSpringJoint(skirtBone, skirtChild, 0.1);
  vrm.springBoneManager.joints.add(skirtJoint);
  cabelo.juntar(vrm, [skirtJoint]);

  cabelo.mover(1.0, false);
  // Cloth joint is absent from deSopro so mover updates its settings.gravityDir directly with QUEDA (0.28)
  assert.ok(Math.abs(skirtJoint.settings.gravityDir.y + 0.28) < 0.1, `expected skirt gravity near -0.28, got ${skirtJoint.settings.gravityDir.y}`);
  assert.ok(skirtJoint.settings.gravityDir.x !== 0 || skirtJoint.settings.gravityDir.z !== 0, 'skirt should receive wind');

  // Remove old skirt joint and swap in a new cape joint
  vrm.springBoneManager.joints.delete(skirtJoint);
  const oldGravity = skirtJoint.settings.gravityDir.clone();

  const capeBone = new Bone();
  capeBone.name = 'Cape_0';
  capeBone.position.set(0, 0, -0.1);
  const capeChild = new Bone();
  capeChild.name = 'Cape_1';
  capeChild.position.set(0, -0.1, 0);
  capeBone.add(capeChild);
  vrm.hips.add(capeBone);
  vrm.scene.updateWorldMatrix(true, true);

  const capeJoint = makeFakeSpringJoint(capeBone, capeChild, 0.1);
  vrm.springBoneManager.joints.add(capeJoint);
  cabelo.juntar(vrm, [capeJoint]);

  cabelo.mover(2.0, false);
  assert.deepEqual(skirtJoint.settings.gravityDir.toArray(), oldGravity.toArray(), 'removed outfit joint should no longer be updated');
  assert.ok(capeJoint.settings.gravityDir.y < 0);
});

test('vestir invalidates deSopro cache on rotated-head early exit and missing springBoneManager', () => {
  const vrm1 = makeFakeCabeloVrm();
  const cabelo = criarCabelo();
  cabelo.vestir(vrm1);
  cabelo.mover(0.5, false);

  // Switch to a VRM whose head is rotated at birth (causes desenhar to exit early)
  const vrmRotated = makeFakeCabeloVrm({ headRotationY: 0.5 });
  cabelo.vestir(vrmRotated);
  cabelo.mover(1.0, true);
  // With quieto=true and empty deSopro, long hair falls back to raw gravity (-QUEDA = -0.28)
  for (const j of vrmRotated.longJoints) {
    assert.ok(Math.abs(j.settings.gravityDir.y + 0.28) < 1e-6, `expected -0.28 on rotated-head fallback, got ${j.settings.gravityDir.y}`);
  }

  // Switch to a VRM without springBoneManager: mover should safely no-op without touching old joints
  const prevGravity = vrmRotated.longJoints[0].settings.gravityDir.clone();
  const vrmNoSpring = makeFakeCabeloVrm({ withSpringManager: false });
  cabelo.vestir(vrmNoSpring);
  cabelo.mover(2.0, false);
  assert.deepEqual(vrmRotated.longJoints[0].settings.gravityDir.toArray(), prevGravity.toArray());
});
