import assert from 'node:assert/strict';
import test from 'node:test';
import { performance } from 'node:perf_hooks';
import {
  Bone,
  BufferAttribute,
  BufferGeometry,
  MeshBasicMaterial,
  Object3D,
  Quaternion,
  Skeleton,
  SkinnedMesh,
  Vector3,
} from 'three';
import { criarSolido } from '../src/solido.js';

function makeFakeSolidoVrm({ withTips = true, withSleeves = true } = {}) {
  const scene = new Object3D();
  const positions = {
    hips: [0, 0.9, 0],
    spine: [0, 1.05, 0],
    chest: [0, 1.2, 0],
    upperChest: [0, 1.35, 0],
    neck: [0, 1.48, 0],
    head: [0, 1.56, 0],
    leftShoulder: [0.06, 1.4, 0],
    leftUpperArm: [0.16, 1.4, 0],
    leftLowerArm: [0.42, 1.4, 0],
    leftHand: [0.66, 1.4, 0],
    rightShoulder: [-0.06, 1.4, 0],
    rightUpperArm: [-0.16, 1.4, 0],
    rightLowerArm: [-0.42, 1.4, 0],
    rightHand: [-0.66, 1.4, 0],
    leftUpperLeg: [0.09, 0.85, 0],
    leftLowerLeg: [0.09, 0.45, 0],
    leftFoot: [0.09, 0.08, 0],
    rightUpperLeg: [-0.09, 0.85, 0],
    rightLowerLeg: [-0.09, 0.45, 0],
    rightFoot: [-0.09, 0.08, 0],
  };
  const parents = {
    hips: scene,
    spine: 'hips',
    chest: 'spine',
    upperChest: 'chest',
    neck: 'upperChest',
    head: 'neck',
    leftShoulder: 'upperChest',
    leftUpperArm: 'leftShoulder',
    leftLowerArm: 'leftUpperArm',
    leftHand: 'leftLowerArm',
    rightShoulder: 'upperChest',
    rightUpperArm: 'rightShoulder',
    rightLowerArm: 'rightUpperArm',
    rightHand: 'rightLowerArm',
    leftUpperLeg: 'hips',
    leftLowerLeg: 'leftUpperLeg',
    leftFoot: 'leftLowerLeg',
    rightUpperLeg: 'hips',
    rightLowerLeg: 'rightUpperLeg',
    rightFoot: 'rightLowerLeg',
  };

  const norm = {};
  const raw = {};
  for (const [name, pos] of Object.entries(positions)) {
    const n = new Bone();
    n.name = `Norm_${name}`;
    const r = new Bone();
    r.name = `Raw_${name}`;
    const p = parents[name];
    if (p === scene) {
      n.position.set(...pos);
      r.position.set(...pos);
      scene.add(n, r);
    } else {
      const pp = positions[p];
      n.position.set(pos[0] - pp[0], pos[1] - pp[1], pos[2] - pp[2]);
      r.position.set(pos[0] - pp[0], pos[1] - pp[1], pos[2] - pp[2]);
      norm[p].add(n);
      raw[p].add(r);
    }
    norm[name] = n;
    raw[name] = r;
  }

  const tips = {};
  if (withTips) {
    for (const [tname, parent] of [
      ['ElbowTip_L', raw.leftLowerArm],
      ['KneeTip_L', raw.leftLowerLeg],
      ['ElbowTip_R', raw.rightLowerArm],
      ['KneeTip_R', raw.rightLowerLeg],
    ]) {
      const tip = new Bone();
      tip.name = tname;
      tip.position.set(0, 0, -0.02);
      parent.add(tip);
      tips[tname] = tip;
    }
  }

  const sleeves = [];
  if (withSleeves) {
    for (const lado of ['L', 'R']) {
      for (let i = 0; i < 2; i += 1) {
        for (const fio of [0, 1]) {
          const sb = new Bone();
          sb.name = `Sleeve_${lado}_${i}_${fio}`;
          sb.quaternion.setFromAxisAngle(new Vector3(1, 0, 0), 0.9);
          raw[lado === 'L' ? 'leftLowerArm' : 'rightLowerArm'].add(sb);
          sleeves.push(sb);
        }
      }
    }
  }

  const boneList = Object.values(raw);
  const boneIndex = new Map(boneList.map((b, idx) => [b, idx]));
  const verts = [];
  const sIdx = [];
  const sWgt = [];
  const pushVert = (x, y, z, bName) => {
    verts.push(x, y, z);
    sIdx.push(boneIndex.get(raw[bName]), 0, 0, 0);
    sWgt.push(1, 0, 0, 0);
  };
  const addCylinder = (bName, y0, y1, rx, rz, steps = 12) => {
    for (let r = 0; r < 4; r += 1) {
      const y = y0 + (y1 - y0) * (r / 3);
      for (let a = 0; a < steps; a += 1) {
        const th = (a / steps) * Math.PI * 2;
        pushVert(Math.cos(th) * rx, y, Math.sin(th) * rz, bName);
      }
    }
  };
  addCylinder('hips', 0.85, 1.04, 0.14, 0.10);
  addCylinder('spine', 1.05, 1.19, 0.12, 0.09);
  addCylinder('chest', 1.20, 1.34, 0.14, 0.11);
  addCylinder('upperChest', 1.35, 1.47, 0.14, 0.10);
  const hc = [0, 1.56 + 0.095, 0];
  for (let lat = 0; lat < 10; lat += 1) {
    const phi = ((lat + 0.5) / 10) * Math.PI;
    for (let lon = 0; lon < 18; lon += 1) {
      const th = (lon / 18) * Math.PI * 2;
      const rad = 0.115;
      pushVert(
        hc[0] + rad * Math.sin(phi) * Math.sin(th),
        hc[1] + rad * Math.cos(phi),
        hc[2] + rad * Math.sin(phi) * Math.cos(th),
        'head',
      );
    }
  }
  for (let k = 0; k < 24; k += 1) {
    const th = (k / 24) * Math.PI * 2;
    pushVert(0.28, 1.4 + 0.045 * Math.cos(th), 0.045 * Math.sin(th), 'leftUpperArm');
    pushVert(0.54, 1.4 + 0.036 * Math.cos(th), 0.036 * Math.sin(th), 'leftLowerArm');
    pushVert(0.72 + (k % 3) * 0.03, 1.4 + 0.025 * Math.cos(th), 0.025 * Math.sin(th), 'leftHand');
  }
  while ((verts.length / 3) % 3 !== 0) pushVert(0, 1.2, 0.1, 'chest');

  const geom = new BufferGeometry();
  geom.setAttribute('position', new BufferAttribute(new Float32Array(verts), 3));
  geom.setAttribute('skinIndex', new BufferAttribute(new Uint16Array(sIdx), 4));
  geom.setAttribute('skinWeight', new BufferAttribute(new Float32Array(sWgt), 4));
  const mesh = new SkinnedMesh(geom, new MeshBasicMaterial({ name: 'Body' }));
  mesh.bind(new Skeleton(boneList));
  scene.add(mesh);

  let getObjectByNameCalls = 0;
  const origGet = scene.getObjectByName.bind(scene);
  scene.getObjectByName = (name) => {
    getObjectByNameCalls += 1;
    return origGet(name);
  };

  return {
    scene,
    humanoid: {
      getNormalizedBoneNode: (name) => norm[name] ?? null,
      getRawBoneNode: (name) => raw[name] ?? null,
    },
    norm,
    raw,
    tips,
    sleeves,
    getObjectByNameCalls: () => getObjectByNameCalls,
    resetObjectByNameCalls: () => { getObjectByNameCalls = 0; },
  };
}

function assertUnitQuaternion(q, label) {
  const len = Math.hypot(q.x, q.y, q.z, q.w);
  assert.ok(Number.isFinite(len) && Math.abs(len - 1) < 1e-5, `${label} must be unit quaternion, got len=${len}`);
}

test('pontas caches tip bones in vestir and makes zero scene.getObjectByName calls per frame', () => {
  const vrm = makeFakeSolidoVrm();
  const solido = criarSolido();
  solido.vestir(vrm);

  // vestir resolves the 4 tip bones once
  assert.equal(vrm.getObjectByNameCalls(), 4);
  vrm.resetObjectByNameCalls();

  // Bend elbows and knees
  vrm.raw.leftLowerArm.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), 1.2);
  vrm.raw.rightLowerArm.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), -1.2);
  vrm.raw.leftLowerLeg.quaternion.setFromAxisAngle(new Vector3(1, 0, 0), 1.0);
  vrm.raw.rightLowerLeg.quaternion.setFromAxisAngle(new Vector3(1, 0, 0), 1.0);
  vrm.scene.updateWorldMatrix(true, true);

  const beforeMatrix = vrm.tips.ElbowTip_L.matrixWorld.elements.slice();
  for (let i = 0; i < 20; i += 1) solido.pontas();

  assert.equal(vrm.getObjectByNameCalls(), 0);
  assert.equal(vrm.tips.ElbowTip_L.matrixWorldAutoUpdate, false);
  // Tip bone matrix should be shifted/thinned relative to its default parent transform
  const afterMatrix = vrm.tips.ElbowTip_L.matrixWorld.elements;
  const maxDelta = afterMatrix.reduce((m, val, idx) => Math.max(m, Math.abs(val - beforeMatrix[idx])), 0);
  assert.ok(maxDelta > 0.001, `expected ElbowTip_L matrixWorld to move, maxDelta=${maxDelta}`);
  assert.ok(afterMatrix.every(Number.isFinite));
});

test('acomodar resolves torso, head (with neck yield + second ler), and arm-arm collisions deterministically', () => {
  const vrm = makeFakeSolidoVrm();
  const solido = criarSolido();
  solido.vestir(vrm);

  // 1. Arm raised into the head to trigger neck yield (cedeu.lengthSq() > 1e-6) and second ler()
  const saved = new Set();
  const guardar = (bone) => saved.add(bone);
  vrm.norm.leftUpperArm.quaternion.setFromAxisAngle(new Vector3(0, 0, 1), 1.35);
  vrm.norm.leftLowerArm.quaternion.setFromAxisAngle(new Vector3(0, 0, 1), 1.55);
  vrm.norm.rightUpperArm.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), -1.4);
  vrm.norm.rightLowerArm.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), -1.2);
  solido.acomodar(1 / 60, [0, 0], guardar);

  assert.ok(saved.has(vrm.norm.neck), 'neck bone should yield and be recorded via guardar when arm enters head');
  assert.ok(vrm.norm.neck.quaternion.angleTo(new Quaternion()) > 1e-4, 'neck quaternion should rotate away from arm');
  for (const name of ['neck', 'leftUpperArm', 'leftLowerArm', 'leftHand', 'rightUpperArm', 'rightLowerArm', 'rightHand']) {
    assertUnitQuaternion(vrm.norm[name].quaternion, name);
  }

  // 2. Subsequent frame with hands overlapping in front of chest (exercises arm-arm + deitadas + desvio smoothing)
  const saved2 = new Set();
  vrm.norm.neck.quaternion.identity();
  vrm.norm.leftUpperArm.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), 1.3);
  vrm.norm.leftLowerArm.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), 1.1);
  vrm.norm.leftHand.quaternion.setFromAxisAngle(new Vector3(1, 0, 0), 1.4);
  vrm.norm.rightUpperArm.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), -1.3);
  vrm.norm.rightLowerArm.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), -1.1);
  vrm.norm.rightHand.quaternion.setFromAxisAngle(new Vector3(1, 0, 0), 1.4);
  solido.acomodar(1 / 60, [0, 0], (b) => saved2.add(b));

  for (const name of ['leftUpperArm', 'leftLowerArm', 'leftHand', 'rightUpperArm', 'rightLowerArm', 'rightHand']) {
    assert.ok(saved2.has(vrm.norm[name]), `${name} should be passed to guardar`);
    assertUnitQuaternion(vrm.norm[name].quaternion, name);
  }
});

test('mangas clamps sleeve angles and vestir invalidates cached tips and sleeves', () => {
  const vrm1 = makeFakeSolidoVrm({ withTips: true, withSleeves: true });
  const solido = criarSolido();
  solido.vestir(vrm1);
  vrm1.scene.updateWorldMatrix(true, true);

  const initialAngle = 2 * Math.acos(Math.min(1, Math.abs(vrm1.sleeves[0].quaternion.w)));
  assert.ok(initialAngle > 0.62);
  solido.mangas();
  const clampedAngle = 2 * Math.acos(Math.min(1, Math.abs(vrm1.sleeves[0].quaternion.w)));
  assert.ok(clampedAngle <= 0.62 + 1e-6, `expected sleeve angle <= 0.62, got ${clampedAngle}`);

  // Swap to a new VRM without tip bones or sleeves
  const vrm2 = makeFakeSolidoVrm({ withTips: false, withSleeves: false });
  solido.vestir(vrm2);
  vrm2.resetObjectByNameCalls();

  // Reset vrm1 sleeve and tip bone to confirm old VRM is no longer touched
  vrm1.sleeves[0].quaternion.setFromAxisAngle(new Vector3(1, 0, 0), 0.9);
  vrm1.tips.ElbowTip_L.matrixWorldAutoUpdate = true;

  solido.mangas();
  solido.pontas();

  assert.equal(vrm2.getObjectByNameCalls(), 0);
  const vrm1Angle = 2 * Math.acos(Math.min(1, Math.abs(vrm1.sleeves[0].quaternion.w)));
  assert.ok(Math.abs(vrm1Angle - 0.9) < 1e-6, 'old VRM sleeves must not be mutated after vestir(vrm2)');
  assert.equal(vrm1.tips.ElbowTip_L.matrixWorldAutoUpdate, true, 'old VRM tip bones must not be mutated after vestir(vrm2)');
});

test('1000-frame solido micro-benchmark runs cleanly with zero scene lookups in pontas', () => {
  const vrm = makeFakeSolidoVrm();
  const solido = criarSolido();
  solido.vestir(vrm);
  vrm.resetObjectByNameCalls();

  const axisY = new Vector3(0, 1, 0);
  const axisX = new Vector3(1, 0, 0);
  const guardar = () => {};

  vrm.raw.leftLowerArm.quaternion.setFromAxisAngle(axisY, 1.2);
  vrm.raw.rightLowerArm.quaternion.setFromAxisAngle(axisY, -1.2);
  vrm.raw.leftLowerLeg.quaternion.setFromAxisAngle(axisX, 1.0);
  vrm.raw.rightLowerLeg.quaternion.setFromAxisAngle(axisX, 1.0);
  vrm.scene.updateWorldMatrix(true, true);

  const t0 = performance.now();
  for (let f = 0; f < 1000; f += 1) {
    const t = f * (1 / 60);
    vrm.norm.neck.quaternion.identity();
    vrm.norm.leftUpperArm.quaternion.setFromAxisAngle(axisY, 1.2 + 0.15 * Math.sin(t));
    vrm.norm.leftLowerArm.quaternion.setFromAxisAngle(axisY, 1.0);
    vrm.norm.rightUpperArm.quaternion.setFromAxisAngle(axisY, -1.2 - 0.15 * Math.cos(t));
    vrm.norm.rightLowerArm.quaternion.setFromAxisAngle(axisY, -1.0);
    solido.acomodar(1 / 60, [0, 0], guardar);
    solido.mangas();
    solido.pontas();
  }
  const elapsedMs = performance.now() - t0;

  assert.equal(vrm.getObjectByNameCalls(), 0);
  assert.ok(elapsedMs < 5000, `1000 frames took unexpectedly long: ${elapsedMs.toFixed(1)}ms`);
});
