import { Matrix4, Quaternion, Vector3 } from 'three';

const { sqrt, min, max, abs, exp, acos, PI } = Math;
/** A mesh has folds and ruffles: only this part of it counts as body. */
const CONTA = 0.6;
/** Cloth and flesh give this much before showing, in meters. */
const CEDE = 0.008;
/** A hanging arm never locks: keeps this fold, in radians. Wrist bends at most this much, in degrees. */
const SOLTO = 0.3, PUNHO = 75;
/** How many times she looks again after dodging, and how long dodging takes, in seconds. */
const OLHADAS = 4, DESVIA = 0.05;
/** The bone behind the elbow and in front of the knee and the corner it makes. The same numbers as `rig.blood`. */
const PONTA = 0.026, CANTO = 0.7, CANTO_MAX = 0.4, CEDO = 0.34, FINO = 0.32;
const PONTAS = [['ElbowTip', 'UpperArm', 'LowerArm', 'Hand', FINO], ['KneeTip', 'UpperLeg', 'LowerLeg', 'Foot', 0]];
/** How much the hand moves for each part of the arm moving one, from mid-forearm to the tips; and from the middle of a hand to the middle of the hand it rests on, in meters. */
const ALAVANCA = [1.8, 1.6, 1.3, 1, 1, 1, 1], PALMAS = 0.03;
/** The hand is flat: its thickness with the fingers, and how far it reaches sideways. */
const GROSSURA = 0.026, LARGURA = 0.055;

/** How much each piece of a sleeve thread bends, in radians: cloth hangs, does not turn inside out. */
const DOBRA_MANGA = [0.62, 0.55];

/** The head is as far from the center as the mesh says, in so many directions around and so many top to bottom; and from the bone to its center, in meters. */
const VOLTA = 16, DESCE = 8, MEIO = 0.095;
/** The neck gives this much of what an arm enters the head, up to this much, in radians. */
const CEDE_PESCOCO = 0.4, PENDE = 0.35;

const TRONCO = ['hips', 'spine', 'chest', 'upperChest'], LADOS = [['left', 1], ['right', -1]];
const CADEIA = [['spine', 'hips'], ['chest', 'spine'], ['upperChest', 'chest'], ['neck', 'upperChest'], ['head', 'neck']];
const BRACO_NOMES = LADOS.map(([lado]) => ['Shoulder', 'UpperArm', 'LowerArm', 'Hand'].map((p) => lado + p));
const PARTES = [['leftUpperArm', 'leftLowerArm', 'leftHand'], ['rightUpperArm', 'rightLowerArm', 'rightHand']];
const FRAC_CABECA = [0.5, 0.75, 1];
const V_UP = new Vector3(0, 1, 0), V_DOWN = new Vector3(0, -1, 0), V_BACK = new Vector3(0, 0, -1), V_FRONT = new Vector3(0, 0, 1);
const v = (x = 0, y = 0, z = 0) => new Vector3(x, y, z), limita = (x, a = 0, b = 1) => min(b, max(a, x));
const rumoEm = (out, p, outro) => (p.lengthSq() > 1e-12 ? out.copy(p).normalize() : out.copy(outro));
const ate = (todos, parte) => { if (!todos.length) return 0; todos.sort((a, b) => a - b); return todos[Math.floor(parte * (todos.length - 1))]; };
const criarBraco = (lado, s) => ({ lado, s, acima: new Quaternion(), ombro: v(), cotovelo: v(), pulso: v(), giros: [new Quaternion(), new Quaternion(), new Quaternion()], nos: v(), um: 0, dois: 0 });

/**
 * Her body is solid: takes forearm and hand out of the trunk and head, keeps one arm from entering another nor the elbow locking, and gives a bone tip to the bent elbow.
 * The same rules as the pet, in `body.blood` and `rig.blood`; changed there, change here.
 */
export function criarSolido() {
  let vrm, corpo, temDesvio = false, mangas = [], cantos = [], porCima = 0; const cedeu = v();
  const osso = (nome) => vrm.humanoid.getNormalizedBoneNode(nome), cru = (nome) => vrm.humanoid.getRawBoneNode(nome);

  // Pre-allocated scratch buffers reused every frame to avoid GC pressure.
  const pose = { giros: Array.from({ length: 5 }, () => new Quaternion()), invGiros: Array.from({ length: 5 }, () => new Quaternion()), em: Array.from({ length: 5 }, () => v()), pescoco: v(), bracos: LADOS.map(([l, s]) => criarBraco(l, s)) };
  const agora = LADOS.map(([l, s]) => criarBraco(l, s)), feito = criarBraco('left', 1), solto = [0, 0];
  const desvio = [{ mao: v(), cotovelo: v() }, { mao: v(), cotovelo: v() }];
  const linhas = [Array.from({ length: 7 }, () => v()), Array.from({ length: 7 }, () => v())];
  const pior = { fundo: 0, fora: v(), mp: 1, mc: 0.6, p: v() }, bate = { fundo: 0, fora: v() }, dirOut = [0, 0];
  const qPescoco = new Quaternion(), vLer = v(), vBase = v();
  const qDentro = v(), foraDentro = v(), meioCabeca = v(), pCabeca = v(), foraCabeca = v(), dirCabeca = v();
  const dPulso = v(), dCotovelo = v(), dLinha = v(), dWay = v(), dFim = v(), dFora = v(), dPolo = v(), dTras = v(), dCai = v(), dRumo = v(), dJunta = v(), dU0 = v(), dU1 = v(), dPalma = v(), dBraco = v(), dEixo = v();
  const dCima = new Quaternion(), dQ1 = new Quaternion(), dLevado = new Quaternion(), dBaixo = new Quaternion(), dMao = new Quaternion();
  const hU = v(), hF = v(), hCanto = v(), hCostas = v(), hCross = v(), hQ = new Quaternion();
  const pende = v(), vDe = v(), vCross = v(), vTmp = v(), pTmp = v(), vPulso = v(), vCotovelo = v(), qTmp = new Quaternion();
  const adiante = v(), faces = [v(), v()], face = v(), faceTmp = v(), palma0 = v(), palma1 = v(), dTmp = v(), wayTmp = v(), por = v();
  const mSobe = { left: 0, right: 0 }, mQ = new Quaternion(), mQId = new Quaternion(), mV = v();
  const pA = v(), pB = v(), pC = v(), pU = v(), pF = v(), pFora = v(), pN = v(), pLeva = v(), pM = new Matrix4();

  /** Measured standing, arms open, by the mesh she wears. */
  function medir() {
    vrm.scene.updateWorldMatrix(true, true);
    const nomes = [...TRONCO, 'neck', 'head', ...LADOS.flatMap(([l]) => ['Shoulder', 'UpperArm', 'LowerArm', 'Hand'].map((p) => l + p))]; if (nomes.some((n) => !osso(n))) return undefined;
    const base = vrm.scene.matrixWorld.clone().invert(), lugar = Object.fromEntries(nomes.map((n) => [n, osso(n).getWorldPosition(v()).applyMatrix4(base)]));
    const donos = new Map(nomes.map((n) => [cru(n), n])), braco = { LowerArm: [], Hand: [] }, pontas = [], cima = [], jeitos = Array.from({ length: VOLTA * DESCE }, () => []), meio = v(0, MEIO).add(lugar.head), fatias = Object.fromEntries(TRONCO.map((n) => [n, []])), p = v();
    vrm.scene.traverse((o) => {
      if (!o.isSkinnedMesh) return;
      const { position: lugares, skinIndex: quais, skinWeight: pesos } = o.geometry.attributes;
      const feito = [o.material].flat()[0]?.name ?? '', cabelo = /^(Hair(?!Pin)|Fringe|Plait)/.test(feito), pele = /^(Face|Body)/.test(feito);
      for (let i = 0; i < lugares.count; i += 3) {
        let c = 0; for (let k = 1; k < 4; k += 1) if (pesos.getComponent(i, k) > pesos.getComponent(i, c)) c = k;
        const nome = donos.get(o.skeleton.bones[quais.getComponent(i, c)]), firme = pesos.getComponent(i, c) >= 0.5;
        if (cabelo || (pele && firme && nome === 'head')) { p.fromBufferAttribute(lugares, i).sub(meio); const longe = p.length(); if (longe > 0.001 && (!cabelo || (p.y > -0.03 && longe < 0.18))) { const [a, d] = direcao(p.divideScalar(longe)); jeitos[min(DESCE - 1, Math.floor(d)) * VOLTA + (Math.floor(a + 0.5) % VOLTA)].push(longe); } }
        if (!nome || !firme) continue;
        p.fromBufferAttribute(lugares, i).sub(lugar[nome]);
        if (fatias[nome]) fatias[nome].push([p.x, p.y, p.z]);
        else if (nome === 'leftUpperArm') cima.push(Math.hypot(p.y, p.z)); else if (nome === 'leftLowerArm' || nome === 'leftHand') { const parte = nome.slice(4); braco[parte].push(Math.hypot(p.y, p.z)); if (parte === 'Hand') pontas.push(p.x); }
      }
    });
    const altura = { hips: lugar.spine.y - lugar.hips.y, spine: lugar.chest.y - lugar.spine.y, chest: lugar.upperChest.y - lugar.chest.y, upperChest: lugar.neck.y - lugar.upperChest.y };
    const fatia = (n) => { const t = fatias[n], frente = ate(t.map((q) => q[2]), 0.93), tras = ate(t.map((q) => q[2]), 0.07); return { meio: v(0, 0, (frente + tras) / 2), larga: ate(t.map((q) => abs(q[0])), 0.9), funda: (frente - tras) / 2, baixo: n === 'hips' ? -0.08 : 0, alto: altura[n] }; };
    const f = Object.fromEntries(Object.keys(fatias).map((n) => [n, fatia(n)]));
    // The waist has little that is only hers: it is what is between the hips and the chest.
    for (const [n, a, b] of [['spine', 'hips', 'chest'], ['chest', 'spine', 'upperChest']]) { const menor = min(f[a].larga, f[b].larga) * 0.8; if (f[n].larga < menor) Object.assign(f[n], { larga: menor, funda: min(f[a].funda, f[b].funda) * 0.85, meio: f[a].meio.clone().lerp(f[b].meio, 0.5) }); }
    // Where nothing was measured, she is as she is around.
    let cabeca = jeitos.map((t) => ate(t, 0.85)); for (let vez = 0; vez < DESCE; vez += 1) cabeca = cabeca.map((x, k, era) => { if (x) return x; const l = Math.floor(k / VOLTA) * VOLTA, i = k - l, perto = [era[l + ((i + 1) % VOLTA)], era[l + ((i + VOLTA - 1) % VOLTA)], era[k - VOLTA], era[k + VOLTA]].filter(Boolean); return perto.length ? perto.reduce((a, b) => a + b) / perto.length : 0; });
    return { lugar, cabeca, braco: ate(cima, CONTA), fatias: TRONCO.map((n) => f[n]), antebraco: ate(braco.LowerArm, CONTA), mao: ate(braco.Hand, CONTA), palma: ate(pontas, 0.95) };
  }

  const dentro = (s, em, giro, invGiro, p, r, out) => {
    qDentro.subVectors(p, em).applyQuaternion(invGiro).sub(s.meio); if (qDentro.y < s.baixo || qDentro.y > s.alto) { out.fundo = 0; return false; }
    const a = s.larga + r, b = s.funda + r, longe = sqrt((qDentro.x / a) ** 2 + (qDentro.z / b) ** 2); if (longe >= 1) { out.fundo = 0; return false; }
    // The hands work in front of her: what is not behind comes out in front.
    foraDentro.set(qDentro.x / a, 0, qDentro.z / b + limita((qDentro.z / b + 0.35) / 0.3) * 1.6); rumoEm(foraDentro, foraDentro, V_FRONT);
    const u = (foraDentro.x / a) ** 2 + (foraDentro.z / b) ** 2, w = (qDentro.x * foraDentro.x) / a ** 2 + (qDentro.z * foraDentro.z) / b ** 2;
    out.fundo = (sqrt(w * w - u * (longe * longe - 1)) - w) / u; out.fora.copy(foraDentro).applyQuaternion(giro);
    return true;
  };
  const naLinha = (b, k, out) => (k < 4 ? out.lerpVectors(b.cotovelo, b.pulso, 0.4 + 0.2 * k) : out.lerpVectors(b.pulso, b.nos, (k - 3) / 3)), grosso = (k) => (k < 4 ? corpo.antebraco : corpo.mao);

  /** Which side of the head's center, in places of `cabeca`. */
  function direcao(d, out = dirOut) { const a = (Math.atan2(d.x, d.z) / (2 * PI)) * VOLTA; out[0] = a < 0 ? a + VOLTA : a; out[1] = (acos(limita(d.y, -1, 1)) / PI) * DESCE; return out; }
  /** How much an arm enters the head, where it comes out, how much wrist and elbow move for it to move one, and where it is. */
  function naCabeca(em, giro, invGiro, b, out) {
    out.fundo = 0; meioCabeca.set(0, MEIO, 0).applyQuaternion(giro).add(em);
    for (let k = 0; k < 11; k += 1) {
      const f = FRAC_CABECA[k];
      if (k < 3) pCabeca.lerpVectors(b.ombro, b.cotovelo, f); else if (k === 3) pCabeca.lerpVectors(b.cotovelo, b.pulso, 0.2); else naLinha(b, k - 4, pCabeca);
      foraCabeca.subVectors(pCabeca, meioCabeca); const longe = foraCabeca.length(); if (longe > 0.25 || longe < 1e-4) continue;
      foraCabeca.divideScalar(longe); direcao(dirCabeca.copy(foraCabeca).applyQuaternion(invGiro), dirOut);
      const a = dirOut[0], d = dirOut[1], i = Math.floor(a) % VOLTA, j = (i + 1) % VOLTA, desce = limita(d - 0.5, 0, DESCE - 1), l = min(Math.floor(desce), DESCE - 2), x = a - Math.floor(a), y = desce - l, c = corpo.cabeca;
      const l0 = c[l * VOLTA + i] * (1 - x) + c[l * VOLTA + j] * x, l1 = c[(l + 1) * VOLTA + i] * (1 - x) + c[(l + 1) * VOLTA + j] * x;
      const fundo = l0 * (1 - y) + l1 * y + (k < 3 ? corpo.braco : k < 8 ? corpo.antebraco : corpo.mao) - longe;
      if (fundo > out.fundo) { out.fundo = fundo; out.fora.copy(foraCabeca); out.mp = k < 3 ? 1 / f : 1; out.mc = k < 3 ? 1 / f : k === 3 ? 1 : 0.6; out.p.copy(pCabeca); }
    }
    return out;
  }

  /** Trunk and arms of the current pose, from the hips. */
  function ler() {
    const l = corpo.lugar, { giros, invGiros, em, pescoco, bracos } = pose;
    giros[0].copy(osso('hips').quaternion); em[0].copy(l.hips);
    for (let i = 0; i < 5; i += 1) {
      const [n, antes] = CADEIA[i], emAnt = i === 4 ? pescoco : em[i], giroAnt = i === 4 ? qPescoco : giros[i];
      const emDst = i === 3 ? pescoco : i === 4 ? em[4] : em[i + 1], giroDst = i === 3 ? qPescoco : i === 4 ? giros[4] : giros[i + 1];
      emDst.copy(emAnt).add(vLer.subVectors(l[n], l[antes]).applyQuaternion(giroAnt));
      giroDst.multiplyQuaternions(giroAnt, osso(n).quaternion);
    }
    for (let i = 0; i < 5; i += 1) invGiros[i].copy(giros[i]).invert();
    for (let idx = 0; idx < 2; idx += 1) {
      const b = bracos[idx], [o, u, a, m] = BRACO_NOMES[idx];
      b.acima.multiplyQuaternions(giros[3], osso(o).quaternion);
      vBase.copy(em[3]).add(vLer.subVectors(l[o], l.upperChest).applyQuaternion(giros[3]));
      b.ombro.copy(vBase).add(vLer.subVectors(l[u], l[o]).applyQuaternion(b.acima));
      b.giros[0].multiplyQuaternions(b.acima, osso(u).quaternion);
      b.cotovelo.copy(b.ombro).add(vLer.subVectors(l[a], l[u]).applyQuaternion(b.giros[0]));
      b.giros[1].multiplyQuaternions(b.giros[0], osso(a).quaternion);
      b.pulso.copy(b.cotovelo).add(vLer.subVectors(l[m], l[a]).applyQuaternion(b.giros[1]));
      b.giros[2].multiplyQuaternions(b.giros[1], osso(m).quaternion);
      b.nos.copy(b.pulso).addScaledVector(vLer.set(b.s, 0, 0).applyQuaternion(b.giros[2]), corpo.palma);
      b.um = l[u].distanceTo(l[a]); b.dois = l[a].distanceTo(l[m]);
    }
    return pose;
  }

  /** The same hand, with the wrist at `pulso` and the elbow as close to `cotovelo` as the arm allows. */
  function dobrar(b, pulsoIn, cotoveloIn, solto_, out) {
    dPulso.copy(pulsoIn); dCotovelo.copy(cotoveloIn);
    const { um, dois, s, ombro } = b, maior = sqrt(um * um + dois * dois + 2 * um * dois * Math.cos(solto_));
    dLinha.subVectors(dPulso, ombro); const longe = limita(dLinha.length(), abs(um - dois) + 0.02, maior); rumoEm(dWay, dLinha, V_DOWN);
    dFim.copy(ombro).addScaledVector(dWay, longe); const em_ = (um * um - dois * dois + longe * longe) / (2 * longe), off = sqrt(max(um * um - em_ * em_, 0));
    dFora.subVectors(dCotovelo, ombro); dPolo.copy(dFora).addScaledVector(dWay, -dFora.dot(dWay)).multiplyScalar(50);
    dTras.set(0.35 * s, 0, -1); dTras.addScaledVector(dWay, -dTras.dot(dWay)); rumoEm(dCai, dTras, V_BACK);
    dRumo.copy(dPolo).addScaledVector(dCai, limita(1 - dPolo.length())); rumoEm(dRumo, dRumo, dCai);
    dJunta.copy(ombro).addScaledVector(dWay, em_).addScaledVector(dRumo, off);
    dU0.subVectors(b.cotovelo, ombro).normalize(); dU1.subVectors(dJunta, ombro).normalize();
    dCima.setFromUnitVectors(dU0, dU1).multiply(b.giros[0]);
    dQ1.copy(b.giros[0]).invert().multiply(b.giros[1]); dLevado.multiplyQuaternions(dCima, dQ1);
    dU0.set(s, 0, 0).applyQuaternion(dLevado); dU1.subVectors(dFim, dJunta).normalize();
    dBaixo.setFromUnitVectors(dU0, dU1).multiply(dLevado);
    dMao.copy(b.giros[2]); dPalma.set(s, 0, 0).applyQuaternion(dMao); dBraco.set(s, 0, 0).applyQuaternion(dBaixo);
    const angulo = acos(limita(dPalma.dot(dBraco), -1, 1)), cabe = (PUNHO * PI) / 180;
    if (angulo > cabe) { dEixo.crossVectors(dPalma, dBraco); rumoEm(dEixo, dEixo, V_UP); dQ1.setFromAxisAngle(dEixo, angulo - cabe); dMao.premultiply(dQ1); }
    if (out !== b) { out.lado = b.lado; out.s = s; out.acima.copy(b.acima); out.ombro.copy(ombro); out.um = um; out.dois = dois; }
    out.cotovelo.copy(dJunta); out.pulso.copy(dFim); out.giros[0].copy(dCima); out.giros[1].copy(dBaixo); out.giros[2].copy(dMao);
    out.nos.copy(dFim).addScaledVector(dU0.set(s, 0, 0).applyQuaternion(dMao), corpo.palma);
    return out;
  }

  /** The elbow is a hinge: the arm turns at the shoulder until it faces away from the corner, and the forearm, unchanged, crosses the bones to the wrist. */
  function dobradica(b, out) {
    hU.subVectors(b.cotovelo, b.ombro).normalize(); hF.subVectors(b.pulso, b.cotovelo).normalize();
    const uf = hU.dot(hF), quanto = limita((acos(limita(uf, -1, 1)) - 0.12) / 0.45);
    hCanto.copy(hU).multiplyScalar(uf).addScaledVector(hF, -1);
    hCostas.set(0, 0, -1).applyQuaternion(b.giros[0]); hCostas.addScaledVector(hU, -hCostas.dot(hU));
    if (quanto <= 0 || hCanto.lengthSq() < 1e-6 || hCostas.lengthSq() < 1e-6) return out.copy(b.giros[0]);
    hCross.crossVectors(hCostas, hCanto); hQ.setFromAxisAngle(hU, Math.atan2(hCross.dot(hU), hCostas.dot(hCanto)) * quanto);
    return out.multiplyQuaternions(hQ, b.giros[0]);
  }

  return {
    vestir(nova) {
      vrm = nova; corpo = medir(); temDesvio = false; porCima = 0; mangas = []; cantos = [];
      vrm.scene.traverse((o) => { const [, lado, fio] = /^Sleeve_([LR])_\d+_([01])$/.exec(o.name) ?? []; if (lado) mangas.push([o, lado === 'L' ? 'left' : 'right', DOBRA_MANGA[fio]]); });
      for (const [lado] of LADOS) {
        const suf = lado === 'left' ? 'L' : 'R';
        for (const [nome, cima, meio_, fim, fino] of PONTAS) {
          const ponta = vrm.scene.getObjectByName(`${nome}_${suf}`);
          if (ponta) cantos.push([ponta, cru(lado + cima), cru(lado + meio_), cru(lado + fim), fino]);
        }
      }
    },
    /** After everything has already moved the arms. `presas`: how much each hand, left and right, is held by something and does not deviate. `guardar(bone)` undoes on the next frame. */
    acomodar(dt, presas, guardar) {
      if (!corpo) return;
      const { giros, invGiros, em, pescoco, bracos: era } = ler(); const peito = giros[3], calma = temDesvio && dt > 0 ? 1 - exp(-dt / DESVIA) : 1;
      // The arm passing over the head rests on it, and the neck gives.
      pende.set(0, 0, 0);
      for (let i = 0; i < 2; i += 1) {
        naCabeca(em[4], giros[4], invGiros[4], era[i], pior);
        if (pior.fundo > CEDE) { vDe.subVectors(pior.p, pescoco); vCross.crossVectors(vDe, pior.fora); pende.addScaledVector(vCross, (-CEDE_PESCOCO * (pior.fundo - CEDE)) / max(vDe.lengthSq(), 0.004)); }
      }
      if (pende.length() > PENDE) pende.setLength(PENDE); cedeu.lerp(vTmp.copy(pende).applyQuaternion(invGiros[3]), calma);
      if (cedeu.lengthSq() > 1e-6) { const oPescoco = osso('neck'), len = cedeu.length(); guardar(oPescoco); oPescoco.quaternion.premultiply(qTmp.setFromAxisAngle(vTmp.copy(cedeu).divideScalar(len), len)); ler(); }
      for (let i = 0; i < 2; i += 1) { const b = era[i]; solto[i] = SOLTO * limita(((b.ombro.y - b.pulso.y) / max(b.pulso.distanceTo(b.ombro), 0.01) - 0.6) / 0.25); dobrar(b, b.pulso, b.cotovelo, solto[i], agora[i]); }
      for (let vez = 0; vez < OLHADAS; vez += 1) {
        for (let i = 0; i < 2; i += 1) {
          const b = agora[i]; naCabeca(em[4], giros[4], invGiros[4], b, pior);
          for (let k = 0; k < 7; k += 1) {
            naLinha(b, k, pTmp);
            for (let x = 0; x < 4; x += 1) if (dentro(corpo.fatias[x], em[x], giros[x], invGiros[x], pTmp, grosso(k), bate) && bate.fundo > pior.fundo) { pior.fundo = bate.fundo; pior.fora.copy(bate.fora); pior.mp = 1; pior.mc = 0.6; }
          }
          if (pior.fundo > CEDE / 2) {
            const ex = pior.fundo - CEDE / 2;
            vPulso.copy(b.pulso).addScaledVector(pior.fora, ex * pior.mp); vCotovelo.copy(b.cotovelo).addScaledVector(pior.fora, ex * pior.mc);
            dobrar(era[i], vPulso, vCotovelo, solto[i], agora[i]);
          }
        }
        // One arm on the other: the front one comes out more, the back one enters a little.
        // Hands lying on each other: the common face, which is on top and how much one enters the other. They do not swap places while touching.
        adiante.set(0, 0, 1).applyQuaternion(peito);
        for (let n = 0; n < 2; n += 1) { faces[n].set(0, 1, 0).applyQuaternion(agora[n].giros[2]); if (faces[n].dot(adiante) < 0) faces[n].negate(); }
        rumoEm(face, faceTmp.addVectors(faces[0], faces[1]), adiante);
        palma0.lerpVectors(agora[0].pulso, agora[0].nos, 0.4); palma1.lerpVectors(agora[1].pulso, agora[1].nos, 0.4);
        const longe = palma0.distanceTo(palma1), deitadas = longe < 0.2 && faces[0].dot(adiante) > 0.55 && faces[1].dot(adiante) > 0.55;
        if (longe > 0.2) porCima = 0;
        if (!porCima) { palma0.lerpVectors(era[0].pulso, era[0].nos, 0.4); palma1.lerpVectors(era[1].pulso, era[1].nos, 0.4); porCima = vTmp.subVectors(palma0, palma1).dot(adiante) >= 0 ? 1 : -1; }
        for (let k = 0; k < 7; k += 1) { naLinha(agora[0], k, linhas[0][k]); naLinha(agora[1], k, linhas[1][k]); }
        let funda = 0, fundo = 0, i = 0, j = 0;
        for (let a = 0; a < 7; a += 1) for (let b = 0; b < 7; b += 1) {
          if (deitadas && a > 3 && b > 3) { dTmp.subVectors(linhas[0][a], linhas[1][b]); const acima = dTmp.dot(face); if (dTmp.addScaledVector(face, -acima).length() < LARGURA) funda = max(funda, GROSSURA - acima * porCima); continue; }
          const entra = (a > 3 && b > 3 ? PALMAS + CEDE : grosso(a) + grosso(b)) - linhas[0][a].distanceTo(linhas[1][b]); if (entra > fundo) { fundo = entra; i = a; j = b; }
        }
        if (fundo > CEDE) {
          wayTmp.subVectors(linhas[0][i], linhas[1][j]); const primeira = wayTmp.dot(adiante) >= 0;
          rumoEm(por, wayTmp, adiante).addScaledVector(adiante, primeira ? 0.7 : -0.7).normalize().multiplyScalar(fundo - CEDE);
          const q0 = primeira ? 0.8 : 0.2, q1 = primeira ? -0.2 : -0.8;
          vPulso.copy(agora[0].pulso).addScaledVector(por, q0 * ALAVANCA[i]); vCotovelo.copy(agora[0].cotovelo).addScaledVector(por, q0 * (0.6 - i * 0.06)); dobrar(era[0], vPulso, vCotovelo, solto[0], agora[0]);
          vPulso.copy(agora[1].pulso).addScaledVector(por, q1 * ALAVANCA[j]); vCotovelo.copy(agora[1].cotovelo).addScaledVector(por, q1 * (0.6 - j * 0.06)); dobrar(era[1], vPulso, vCotovelo, solto[1], agora[1]);
        }
        if (funda > 0.001) for (let n = 0; n < 2; n += 1) {
          const b = agora[n]; vPulso.copy(b.pulso).addScaledVector(face, funda * porCima * (n ? -1 : 1) * ((n ? -porCima : porCima) > 0 ? 0.85 : 0.15));
          dobrar(era[n], vPulso, b.cotovelo, solto[n], agora[n]);
        }
      }
      const k = calma, tras = invGiros[3]; temDesvio = true;
      for (let i = 0; i < 2; i += 1) {
        const b = era[i], d = desvio[i], minha = 1 - presas[i];
        d.mao.lerp(vTmp.subVectors(agora[i].pulso, b.pulso).applyQuaternion(tras), k);
        d.cotovelo.lerp(vTmp.subVectors(agora[i].cotovelo, b.cotovelo).applyQuaternion(tras), k);
        vPulso.copy(b.pulso).addScaledVector(vTmp.copy(d.mao).applyQuaternion(peito), minha);
        vCotovelo.copy(b.cotovelo).addScaledVector(vTmp.copy(d.cotovelo).applyQuaternion(peito), minha);
        dobrar(b, vPulso, vCotovelo, 0, feito); dobradica(feito, feito.giros[0]);
        for (let n = 0; n < 3; n += 1) {
          const oParte = osso(PARTES[i][n]), acima = n === 0 ? b.acima : feito.giros[n - 1];
          guardar(oParte); oParte.quaternion.copy(acima).invert().multiply(feito.giros[n]).normalize();
        }
      }
    },
    /** After `vrm.update`: the sleeve's mouth hangs from the leveled arm and, around the raised one, opens like a flower. */
    mangas() {
      if (!mangas.length) return;
      for (const [lado, s] of LADOS) { cru(`${lado}LowerArm`).getWorldQuaternion(mQ); mSobe[lado] = 1 - 0.8 * limita((mV.set(s, 0, 0).applyQuaternion(mQ).y - 0.45) / 0.35); }
      for (const [o, lado, dobra] of mangas) { const angulo = 2 * acos(min(1, abs(o.quaternion.w))), cabe = dobra * mSobe[lado]; if (angulo > cabe) { o.quaternion.copy(mQId.identity().slerp(o.quaternion, cabe / angulo)); o.updateMatrix(); } }
    },
    /** After `vrm.update`: the bone behind the elbow, or in front of the knee, goes to the corner the two sides would make; the elbow one thins. */
    pontas() {
      for (const [ponta, cima, meio_, fim, fino] of cantos) {
        ponta.matrixWorldAutoUpdate = false; fim.updateWorldMatrix(true, false); ponta.parent.updateWorldMatrix(true, false); ponta.updateMatrix(); ponta.matrixWorld.multiplyMatrices(ponta.parent.matrixWorld, ponta.matrix);
        pA.setFromMatrixPosition(cima.matrixWorld); pB.setFromMatrixPosition(meio_.matrixWorld); pC.setFromMatrixPosition(fim.matrixWorld);
        pU.subVectors(pB, pA).normalize(); pF.subVectors(pC, pB).normalize(); const meio = sqrt(limita((1 + pU.dot(pF)) / 2, 0.01, 1)); pFora.subVectors(pU, pF); if (pFora.lengthSq() < 0.0004) continue;
        const s = sqrt(1 - meio * meio), longe = min((1 / meio - 1) * CANTO + s * CEDO, CANTO_MAX) * PONTA; pN.crossVectors(pU, pF).normalize(); const p = fino * limita((s - 0.12) / 0.45);
        pLeva.copy(pN).multiplyScalar(p * pN.dot(pB)).addScaledVector(pFora.normalize(), longe); pM.copy(ponta.matrixWorld);
        ponta.matrixWorld.set(1 - p * pN.x * pN.x, -p * pN.x * pN.y, -p * pN.x * pN.z, pLeva.x, -p * pN.y * pN.x, 1 - p * pN.y * pN.y, -p * pN.y * pN.z, pLeva.y, -p * pN.z * pN.x, -p * pN.z * pN.y, 1 - p * pN.z * pN.z, pLeva.z, 0, 0, 0, 1).multiply(pM);
      }
    },
  };
}
