import { Matrix4, Quaternion, Vector3 } from 'three';

const { sin, exp, max, min, round, hypot } = Math, misto = (a, b, k) => a + (b - a) * k;
/** The step the physics was tuned at: at 30 frames per second it makes two, and the hair weighs the same. */
const PASSO = 1 / 60;
/** Minimum gravity for hair and skirt: without it, a lock lifted by an arm stays hanging in the air. */
const QUEDA = 0.28;
/** Without any drag, her coat would swing nonstop. */
const ARRASTO = 0.12;
const SOPRO_S = 1.1;
/** A long lock keeps the curve it was drawn with (as in `springs.blood`): from root to tip, how much it aims at that curve, the stiffness, the drag and the weight. */
const DESENHO = [0.8, 0.6], RIGIDEZ = [0.3, 0.08], SOLTURA = [0.03, 0.02], PRESSA = 0.25, VENTO = 0.05;
/** Real gravity, 9.8 m/s2, in the units of the springs. Each joint gets back `PUXA` of what it took to hold the next one, and with it all that hangs lower: the longer a lock, the heavier (Mueller, Kim and Chentanez 2012, equation 9; see `springs.blood`). `ROCA`: hair rubs on hair. */
const PESO = 0.163, PUXA = 0.92, ROCA = 0.18;
/** What ends above her chin tilts with her head, as her fringe does; only what goes this far below it, in metres, hangs by itself. */
const PENDE = 0.15;
/** Base delay at the root and tip, in seconds. Each loose layer has its own rate. */
const DEPOIS = [0.03, 0.08];
/** Thickness of the wide sleeve at the elbow, in metres. */
const MANGA = 0.048;
/** The short locks that lie on her skull and carry the long ones (as in `springs.blood`): how far each joint bends, over her brows, at her temples and further back, where the temples begin and end around her head, how much of the breeze they take, and the middle of her skull seen from her head. */
const TOPO = { dobra: [0.08, 0.10, 0.30], temporas: [1.0, 1.4], vento: 0.22, cranio: new Vector3(0, 0.09, -0.005) }, noTopo = (o) => /^Hair_Top/.test(o?.name ?? '');
/** What holds a lock: past the locks on her skull it is her head. */
const presa = (o) => { while (noTopo(o)) o = o.parent; return o; };
const meio = new Vector3(), eixo = new Vector3(), mira = new Vector3(), ida = new Vector3(), certo = new Vector3(), queda = new Vector3(), q = new Quaternion(), q2 = new Quaternion(), m4 = new Matrix4(), um = new Vector3(1, 1, 1);
/** Aims a joint that has already moved elsewhere, without changing its length. */
function apontar(j, para) {
  m4.multiplyMatrices(j.bone.parent.matrixWorld, j._initialLocalMatrix).invert(); mira.setFromMatrixPosition(j.bone.matrixWorld);
  j._currentTail.copy(para).sub(mira).normalize().multiplyScalar(j._worldSpaceBoneLength).add(mira);
  j.bone.quaternion.setFromUnitVectors(j._boneAxis, para.copy(j._currentTail).applyMatrix4(m4).normalize()).premultiply(j._initialLocalRotation); j.bone.updateMatrix(); j.bone.matrixWorld.multiplyMatrices(j.bone.parent.matrixWorld, j.bone.matrix);
}
/** Where she is looking, without how much her head tilts: from a lowered head the hair falls straight down. */
const rumo = (de, em) => (de.y ** 2 + de.w ** 2 < 1e-4 ? em.identity() : em.set(0, de.y, 0, de.w).normalize());

/** How much of her own way each piece is left behind by, and how much of her turn her hair makes with her, at the root and at the tip (as in `springs.blood`). A leap further than `SALTO` metres in one frame takes all of it along. */
const FICA = { cabelo: 0.32, fita: 0.6, saia: 0.3, resto: 0.6 }, GIRA = [1, 0.72], SALTO = 0.25;

/** From 0 to 1: almost always calm, with a gust every ten to twenty seconds. */
const rajada = (t) => max(0, sin(t * 0.41) * sin(t * 0.173 + 2) * 0.9 + 0.3 * sin(t * 0.97) - 0.2) ** 1.3;

/**
 * Hair and loose cloth. Each lock has its own weight, looser at the tip than at the root, and the wind runs along it from root to tip and from one lock to another, instead of pushing everything together.
 * `mover(t, quieto)` updates the wind; `soprar` pushes what is near a point, in metres.
 */
export function criarCabelo() {
  let juntas = [], sopros = [], antes = 0, breeze = false, desenhadas = [], tardias = [], cabeca, peito, quadril, mangas = [], donos = new Map(), modos = new WeakMap(), pisou;
  const daCabeca = new Quaternion(), dasCostas = new Quaternion(), cena = new Quaternion(), deSopro = new Map();
  /** Wide sleeves as they hang: a cone from the elbow to the middle of the opening. */
  function medirMangas() {
    for (const m of mangas) {
      m.cotovelo.setFromMatrixPosition(m.braco.matrixWorld); m.vao.set(0, 0, 0); for (const j of m.bocas) m.vao.addScaledVector(j._currentTail, 1 / m.bocas.length);
      m.larga = m.bocas.reduce((s, j) => s + j._currentTail.distanceTo(m.vao) / m.bocas.length, 0); m.vao.sub(m.cotovelo);
    }
  }
  /** Pushes a point out of the inside of the sleeves. */
  function foraDaManga(p) {
    for (const m of mangas) {
      const k = ida.subVectors(p, m.cotovelo).dot(m.vao) / max(1e-6, m.vao.lengthSq()); if (k < -0.1 || k > 1.15) continue;
      const em = min(1, max(0, k)), larga = (misto(MANGA, m.larga, em) + 0.018) * min(1, (1.15 - k) / 0.15), d = ida.addScaledVector(m.vao, -em).length();
      if (d < larga && d > 1e-5) p.addScaledVector(ida, (larga - d) / d);
    }
  }
  /** A joint on her skull swings around it: it bends so far and no further, and never goes in. */
  function deitar(junta) {
    const longe = junta.child.getWorldPosition(new Vector3()).distanceTo(cabeca.localToWorld(ida.copy(TOPO.cranio))), passo = junta.update.bind(junta);
    const repouso = cabeca.worldToLocal(junta.child.getWorldPosition(new Vector3())).sub(TOPO.cranio), volta = Math.abs(Math.atan2(repouso.x, repouso.z)), dobra = TOPO.dobra[volta < TOPO.temporas[0] ? 0 : volta < TOPO.temporas[1] ? 1 : 2];
    junta.update = (dt) => {
      passo(dt);
      m4.multiplyMatrices(junta.bone.parent.matrixWorld, junta._initialLocalMatrix); eixo.copy(junta._boneAxis).transformDirection(m4); mira.setFromMatrixPosition(junta.bone.matrixWorld);
      const vao = ida.copy(junta._currentTail).sub(mira).normalize(), torto = eixo.angleTo(vao);
      if (torto > dobra) vao.copy(eixo).applyQuaternion(q.setFromAxisAngle(certo.crossVectors(eixo, vao).normalize(), dobra));
      certo.copy(vao).multiplyScalar(junta._worldSpaceBoneLength).add(mira);
      const centro = cabeca.localToWorld(eixo.copy(TOPO.cranio)), dentro = certo.distanceTo(centro) < longe; if (dentro) certo.sub(centro).setLength(longe).add(centro);
      if (dentro || torto > dobra) apontar(junta, certo);
    };
  }
  /** The long locks start aiming at the drawn curve; the back ones hold onto each other and lie on her back. */
  function desenhar(vrm, fisica) {
    desenhadas = []; deSopro.clear(); tardias = []; mangas = []; donos = new Map(); quadril = vrm.humanoid?.getRawBoneNode('hips'); cabeca = vrm.humanoid?.getRawBoneNode('head'); peito = vrm.humanoid?.getRawBoneNode('upperChest') ?? vrm.humanoid?.getRawBoneNode('chest'); if (!cabeca) return;
    vrm.scene.updateWorldMatrix(true, true); vrm.scene.getWorldQuaternion(cena); cabeca.getWorldQuaternion(q);
    if (Math.abs(q.dot(cena)) < 0.9999) return; // a head that is already rotated at birth does not say where it looks
    const dono = new Map([...fisica.joints].map((j) => [j.bone, j])), paraCabeca = new Matrix4().copy(cabeca.matrixWorld).invert(), onde = (j) => j.child.getWorldPosition(new Vector3()).applyMatrix4(paraCabeca), mechas = [], saias = [...fisica.joints].filter((j) => j.child && /^Skirt/.test(j.bone.name));
    for (const lado of ['L', 'R']) { const bocas = [...fisica.joints].filter((j) => new RegExp(`^Sleeve_${lado}_\\d+_1$`).test(j.bone.name)), braco = vrm.humanoid.getRawBoneNode(lado === 'L' ? 'leftLowerArm' : 'rightLowerArm'); if (bocas.length > 2) mangas.push({ bocas, braco, cotovelo: new Vector3(), vao: new Vector3(), larga: 0 }); }
    for (const raiz of fisica.joints) {
      if (noTopo(raiz.bone)) { deitar(raiz); continue; }
      const fita = /^Ribbon_/.test(raiz.bone.name) && !/Cap/.test(raiz.bone.name), pai = presa(raiz.bone.parent);
      if (dono.has(pai) || !(fita || (/hair/i.test(raiz.bone.name) && pai === cabeca))) continue;
      const fila = []; for (let j = raiz; j?.child; j = dono.get(j.child)) fila.push(j);
      if (fila.length < 3) continue;
      const pende = fita ? 1 : min(1, max(0, -onde(fila.at(-1)).y / PENDE));
      if (!pende) { fila.forEach(({ settings: s }, i) => { s.stiffness /= misto(1, misto(0.85, 0.34, min(1, (fila.length - 2) / 3)), i / (fila.length - 1)); s.dragForce = 0.36; }); continue; }
      const atras = !/Long/.test(raiz.bone.name) && fila[0].bone.children.some((o) => o.name.endsWith('_late')), nasCostas = atras || (fita && pai === cabeca);
      if (pai !== cabeca && !donos.has(pai)) donos.set(pai, new Quaternion());
      const olha = nasCostas ? dasCostas : pai === cabeca ? daCabeca : donos.get(pai);
      const elos = fila.map((junta, i) => {
        const r = i / (fila.length - 1), s = junta.settings, ponta = onde(junta), longa = min(1, (fila.length - 2) / 3), antiga = fita ? 1 : misto(1, misto(0.85, 0.34, longa), r);
        s.stiffness = (s.stiffness / antiga) * misto(...RIGIDEZ, r); s.dragForce = misto(...SOLTURA, r);
        const e = { junta, ponta, r, atras, mira: ponta.clone().sub(junta.bone.getWorldPosition(new Vector3()).applyMatrix4(paraCabeca)).normalize(), quanto: misto(...DESENHO, r) * (fita ? 1 : min(1, pende * (fila.length - 2))), solta: s.dragForce, sopro: new Vector3(0, -PESO, 0), lados: [], sobre: [], puxa: new Vector3(), segura: new Vector3(), acima: null };
        const passo = junta.update.bind(junta);
        junta.update = (dt) => {
          for (const [outro, vao, perto, longe] of e.lados) {
            const d = ida.subVectors(outro.junta._currentTail, junta._currentTail), l = d.length() || 1e-6, falta = l > vao * longe ? 1 - (vao * longe) / l : l < vao * perto ? 1 - (vao * perto) / l : 0;
            if (falta) { d.multiplyScalar(0.5 * falta); junta._currentTail.add(d); junta._prevTail.add(d); }
          }
          m4.multiplyMatrices(junta.bone.parent.matrixWorld, junta._initialLocalMatrix); eixo.copy(junta._boneAxis).transformDirection(m4);
          mira.copy(e.mira).applyQuaternion(olha).lerp(eixo, 1 - e.quanto).normalize();
          s.gravityDir.copy(e.sopro).addScaledVector(mira.sub(eixo), s.stiffness).add(mira.copy(e.segura).applyQuaternion(olha)); if (dt > 0) { s.gravityDir.addScaledVector(e.puxa, 1 / dt); e.puxa.set(0, 0, 0); }
          if (e.acima) { const a = e.acima.junta; junta._prevTail.lerp(ida.copy(junta._currentTail).sub(a._currentTail).add(a._prevTail), ROCA); }
          s.dragForce = 1 - (1 - e.solta) / (1 + (PRESSA * ida.subVectors(junta._currentTail, junta._prevTail).length()) / max(1e-4, junta._worldSpaceBoneLength));
          // The ribbon stays on top of the skirt: it never goes under it.
          for (const [pano, vao] of e.sobre) { const fora = ida.copy(pano._currentTail).sub(meio).setY(0).normalize(), falta = vao - junta._currentTail.dot(fora) + pano._currentTail.dot(fora); if (falta > 0) junta._currentTail.addScaledVector(fora, falta); }
          if (e.acima) queda.copy(junta._currentTail).multiplyScalar(2 - s.dragForce).addScaledVector(junta._prevTail, s.dragForce - 1).addScaledVector(eixo, s.stiffness * dt).addScaledVector(s.gravityDir, dt);
          passo(dt);
          if (e.acima) { mira.setFromMatrixPosition(junta.bone.matrixWorld); const l = ida.subVectors(queda, mira).length(); e.acima.puxa.copy(ida).multiplyScalar((PUXA * (l - junta._worldSpaceBoneLength)) / max(l, 1e-6)); }
          if (mangas.length) { eixo.copy(junta._currentTail); foraDaManga(eixo); if (!eixo.equals(junta._currentTail)) apontar(junta, eixo); }
        };
        // Each sibling follows the same lane on the joint above, as in Springs.find_late.
        e.followers = junta.bone.children.filter((o) => o.name.endsWith('_late')).map((osso, lane) => {
          osso.matrixAutoUpdate = osso.matrixWorldAutoUpdate = false;
          const atraso = misto(...DEPOIS, r) * (lane ? 0.25 + 0.22 * lane : 1);
          return { osso, rumo: null, fim: new Vector3(), atraso, air: lane ? r * (0.013 + 0.005 * lane) : 0, phase: r * 1.9 + lane * 2.4 + mechas.length * 0.45 };
        });
        return e;
      });
      // From the tip up: what pulls at each joint as it was drawn, and so what has to hold it there.
      const abaixo = new Vector3();
      for (let i = elos.length - 1; i >= 0; i -= 1) {
        const e = elos[i], tudo = abaixo.clone().addScaledVector(e.mira, e.junta.settings.stiffness); tudo.y -= PESO; e.acima = elos[i - 1] ?? null;
        const reto = tudo.dot(e.mira); e.segura.copy(e.mira).multiplyScalar(reto).sub(tudo); abaixo.copy(e.mira).multiplyScalar(reto * PUXA);
      }
      if (fita && pai !== cabeca) for (const e of elos) {
        const perto = saias.map((j) => [j, onde(j)]).map(([j, p]) => [j, p, p.distanceTo(e.ponta)]).filter(([, , d]) => d < 0.22).sort((a, b) => a[2] - b[2]).slice(0, 2);
        e.sobre = perto.map(([j, p]) => { const fora = p.clone().setY(0).normalize(); return [j, max(0, e.ponta.clone().sub(p).dot(fora))]; });
      }
      desenhadas.push(...elos); for (const e of elos) deSopro.set(e.junta, e.sopro); if (atras) mechas.push(elos);
      elos[0].followers.forEach((_, lane) => tardias.push(elos.filter((e) => e.followers[lane]).map((e) => ({ junta: e.junta, depois: e.followers[lane] }))));
    }
    mechas.sort((a, b) => a[0].ponta.x - b[0].ponta.x);
    mechas.forEach((elos, i) => {
      for (const [n, e] of elos.entries()) for (const lado of [mechas[i - 1], mechas[i + 1]]) {
        const outro = lado?.reduce((a, b) => (Math.abs(b.ponta.y - e.ponta.y) < Math.abs(a.ponta.y - e.ponta.y) ? b : a));
        if (outro && Math.abs(outro.ponta.y - e.ponta.y) < 0.06) e.lados.push([outro, outro.ponta.distanceTo(e.ponta), 0.55, 1.08 + 0.55 * ((n + 1) / elos.length) ** 3]);
      }
    });
  }
  /** She walks and turns in the room, and what hangs from her goes with her most of the way. */
  function levar(vrm, fisica) {
    vrm.scene.updateWorldMatrix(true, false); const agora = new Vector3().setFromMatrixPosition(vrm.scene.matrixWorld), olha = rumo((quadril ?? vrm.scene).getWorldQuaternion(q), new Quaternion()), eixoDela = (quadril ?? vrm.scene).getWorldPosition(new Vector3());
    if (pisou) {
      const andou = agora.clone().sub(pisou.lugar), virou = olha.clone().multiply(pisou.olha.invert()), longe = andou.length() > SALTO;
      if (andou.lengthSq() > 1e-12 || Math.abs(virou.w) < 1 - 1e-9) for (const j of fisica.joints) {
        const { fica, gira } = modos.get(j) ?? { fica: FICA.resto, gira: 1 }, leva = longe ? 1 : 1 - fica; q2.identity().slerp(virou, longe ? 1 : gira);
        for (const p of [j._currentTail, j._prevTail]) p.addScaledVector(andou, leva).sub(eixoDela).applyQuaternion(q2).add(eixoDela);
      }
    }
    pisou = { lugar: agora, olha };
  }
  /** Once per step: how the head and back hold the hair. */
  function segurar() {
    if (!desenhadas.length) return;
    rumo(cabeca.getWorldQuaternion(q), daCabeca); dasCostas.copy(daCabeca);
    for (const [osso, em] of donos) rumo(osso.getWorldQuaternion(q), em);
    if (quadril) meio.setFromMatrixPosition(quadril.matrixWorld); medirMangas();
    if (peito) { peito.getWorldQuaternion(q); dasCostas.premultiply(q.multiply(rumo(q, q2).invert())); }
  }
  /** The bones that arrive later. */
  function atrasar(dt) {
    for (const elos of tardias) {
      let fim = null;
      for (const { junta, depois: d } of elos) {
        const { bone } = junta; ida.setFromMatrixPosition(junta.child.matrixWorld.multiplyMatrices(bone.matrixWorld, junta.child.matrix)); mira.setFromMatrixPosition(bone.matrixWorld);
        const vao = ida.sub(mira).length(); ida.normalize();
        const target = eixo.copy(ida);
        if (breeze && d.air) target.x += d.air * sin(antes * 1.85 - d.phase);
        d.rumo = d.rumo ? d.rumo.lerp(target, 1 - exp(-dt / d.atraso)).normalize() : ida.clone();
        if (mangas.length) { const guia = eixo.copy(ida), de = fim ?? mira, p = d.fim.copy(de).addScaledVector(d.rumo, vao); foraDaManga(p); d.rumo.copy(p).sub(de).normalize(); ida.copy(guia); }
        bone.getWorldQuaternion(q2).premultiply(q.setFromUnitVectors(ida, d.rumo));
        const de = fim ?? mira; d.osso.matrixWorld.compose(de, q2, um.setScalar(bone.matrixWorld.getMaxScaleOnAxis())); fim = d.fim.copy(de).addScaledVector(d.rumo, vao);
      }
    }
  }
  /** Gives weight and looseness to the `novas` springs; the whole lock of each comes from `fisica`. */
  function soltar(fisica, novas) {
    const dono = new Map([...fisica.joints].map((j) => [j.bone, j])), fundo = (j) => { let n = 0; for (let o = j.bone.parent; dono.has(o) && noTopo(o) === noTopo(j.bone); o = o.parent) n += 1; return n; };
    const altura = (j) => { let n = 0; for (let o = dono.get(j.child); o; o = dono.get(o.child)) n += 1; return n; };
    let mecha = -1;
    for (const j of novas) {
      // All the sums here are in the room. The file counts from her feet, which is the same place only while she stands in the middle and looks ahead.
      if (j.center) { for (const p of [j._currentTail, j._prevTail]) p.applyMatrix4(j.center.matrixWorld); j.center = null; }
      const s = j.settings, cabelo = /hair/i.test(j.bone.name), solta = cabelo || /skirt|ribbon|sash|cape/i.test(j.bone.name), raiz = fundo(j), total = raiz + altura(j), ponta = total ? raiz / total : 0; if (!raiz) mecha += 1;
      const nome = j.bone.name; modos.set(j, { fica: cabelo ? FICA.cabelo : /ribbon|sash/i.test(nome) ? FICA.fita : /skirt|tail/i.test(nome) ? FICA.saia : FICA.resto, gira: cabelo && !noTopo(j.bone) ? misto(...GIRA, ponta) : 1 });
      const topo = noTopo(j.bone), peso = topo ? s.gravityPower : max(s.gravityPower, solta ? QUEDA : 0); s.gravityDir = new Vector3(0, -peso, 0); s.gravityPower = 1; s.dragForce = topo ? s.dragForce : max(s.dragForce, ARRASTO);
      // Short fringe stays firm, so it does not go into the face; a long lock gives at the tip and takes longer to stop.
      if (cabelo && !topo) { const longa = min(1, max(0, (total - 1) / 3)); s.stiffness *= misto(1, misto(0.85, 0.34, longa), ponta); s.dragForce = misto(0.36, 0.17, longa); }
      if (solta) juntas.push({ junta: j, v: s.gravityDir, m: j.bone.matrixWorld.elements, ponta: cabelo ? 0.35 + 0.65 * ponta : 0.7, atraso: ponta * 1.9 + mecha * (cabelo ? 0.45 : 0.7), peso, cabelo, topo });
    }
  }
  return {
    vestir(vrm) {
      juntas = []; sopros = []; desenhadas = []; deSopro.clear(); pisou = undefined;
      const fisica = vrm.springBoneManager; if (!fisica) return;
      soltar(fisica, [...fisica.joints]);
      desenhar(vrm, fisica);
      const passo = fisica.update.bind(fisica);
      fisica.update = (dt) => { levar(vrm, fisica); segurar(); const n = max(1, round(dt / PASSO)); for (let i = 0; i < n; i += 1) passo(dt / n); atrasar(dt); };
    },
    /** Cloth pieces that arrived with an outfit; the ones from the outfit that left stop counting. */
    juntar(vrm, novas) { const vivas = new Set([...vrm.springBoneManager.joints].map((j) => j.settings.gravityDir)); juntas = juntas.filter((j) => vivas.has(j.v)); soltar(vrm.springBoneManager, novas); },
    soprar({ x, y, raio = 0.16, vx = 0, vy = 0, vz = 0 }) { if (sopros.length > 11) sopros.shift(); sopros.push({ x, y, raio, vx, vy, vz, idade: 0 }); },
    mover(t, quieto) {
      const dt = min(0.05, max(0, t - antes)); antes = t;
      for (const s of sopros) s.idade += dt;
      sopros = sopros.filter((s) => s.idade < SOPRO_S);
      breeze = !quieto;
      const forte = quieto ? 0 : rajada(t);
      for (const { junta, v, m, ponta, atraso, peso, cabelo, topo } of juntas) {
        const x = m[12], onda = t * 1.55 - atraso - x * 4, minha = deSopro.get(junta), brisa = (minha ? VENTO : topo ? TOPO.vento : 1) * (quieto ? 0 : (cabelo ? 0.07 + 0.15 * forte : 0.05 + 0.03 * forte)) * ponta;
        let vx = brisa * (0.45 + 0.8 * sin(onda) + 0.35 * sin(onda * 2.3 + 1)), vy = brisa * 0.35 * sin(onda * 1.4 + 2), vz = brisa * 0.8 * sin(onda * 0.73 + 2);
        for (const s of sopros) { const k = exp(-(hypot(x - s.x, m[13] - s.y) ** 2) / (s.raio * s.raio)) * exp(-s.idade * 3.2) * ponta; vx += s.vx * k; vy += s.vy * k; vz += s.vz * k; }
        (minha ?? v).set(vx, vy - (minha ? PESO : peso), vz);
      }
    },
  };
}
