import { VRMSpringBoneJoint, VRMUtils } from '@pixiv/three-vrm';
import { Skeleton, Vector3 } from 'three';
import { PANO, ajustarMalha, ajuste, paraOsso, semCabeca, tingir } from './medida.js';

const { min, max } = Math;
/** Lets the page draw a frame; a hidden page draws none, and waiting for one there would hold the change until he came back. */
export const respiro = () => (document.hidden ? undefined : new Promise((ok) => { requestAnimationFrame(ok); setTimeout(ok, 100); }));
/** The clothing that comes in her file. */
export const PADRAO = 'padrao';
/** When the frost starts rising after she starts spinning, and how long it takes, in seconds: the clip's turn. */
const ESPERA = 0.6, SOBE = 1.15;
/** From where to where the frost rises, in meters from the base of the head: what the page shows of it. */
const DE = -0.68, ATE = 0.55;
/** The meshes that are clothing; the face and skeleton stay. */
const PECAS = ['BodyMesh', 'HairMesh'];

const DECLARA = 'uniform float gelo, geloY, geloT, lado; varying vec3 vGelo;\n';
const RUIDO = `
float sorteio(vec3 p) { vec3 q = fract(p * vec3(.1031, .1030, .0973)); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float ruido(vec3 p) { vec3 i = floor(p), f = fract(p), u = f * f * (3. - 2. * f); vec2 e = vec2(0., 1.);
  return mix(mix(mix(sorteio(i), sorteio(i + e.yxx), u.x), mix(sorteio(i + e.xyx), sorteio(i + e.yyx), u.x), u.y), mix(mix(sorteio(i + e.xxy), sorteio(i + e.yxy), u.x), mix(sorteio(i + e.xyy), sorteio(i + e.yyy), u.x), u.y), u.z); }
`;
/** Above the line, the outgoing clothing; below, the incoming one, coming out of the ice. The face (side 0) stays on both sides. The same calculation as \`vrm.wgsl\`. */
const GEADA = `if (gelo > .5) {
  float cristais = ruido(vGelo * 26.) * .6 + ruido(vGelo * 61.) * .4, acima = vGelo.y - geloY - .045 * sin(atan(vGelo.x, vGelo.z) * 3. + geloT * 5.) - .1 * (cristais - .5);
  if ((lado > 1.5 && acima < 0.) || (lado > .5 && lado < 1.5 && acima >= 0.)) discard;
  float frente = smoothstep(.16, 0., acima) * step(.52, ruido(vGelo * vec3(70., 17., 70.)) + .35 * smoothstep(.1, 0., acima)), atras = smoothstep(-.46, -.03, acima + .16 * (cristais - .5)), borda = exp(-acima * acima * 2600.);
  float brilho = pow(ruido(vGelo * 120. + geloT * 3.), 7.) * 1.6;
  gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(vec3(.42, .70, .93), vec3(.94, .985, 1.), clamp(cristais * .9 + borda + brilho, 0., 1.)), clamp((acima > 0. ? frente : atras) * (lado < .5 ? .5 : .94) + borda, 0., 1.));
}
`;

/**
 * The wardrobe: `models/roupas/index.json` says what exists and the brain says what she wears.
 * Each outfit is a full VRM whose face, hair and skin point to her file; from here only the body and hair meshes enter, on the skeleton already in the scene,
 * so movement, speech and hair sway do not stop. Only the outfit in use stays in memory. Cut on another body, the outfit is adjusted to her measurements (`medida.js`), and the hair and skin are hers.
 * `carregar(endereco)` returns the VRM; `endereco(nome)`, that of a models file; `arrumar(malhas)` prepares new meshes; `aquecer(malhas)` puts them on the video card without freezing the page.
 */
export function criarRoupas({ carregar, endereco, arrumar, aquecer, cabelo }) {
  const uniformes = { gelo: { value: 0 }, geloY: { value: 0 }, geloT: { value: 0 } };
  let vrm, corpo, pele, repouso = new Map(), veste = PADRAO, quer = PADRAO, pronta, vindo, tempo, saem, extras = { ossos: [], juntas: [], elos: [] };
  const pecasDe = (cena) => PECAS.map((nome) => cena.getObjectByName(nome)).filter(Boolean);
  const materiais = (o) => [o.material ?? []].flat();

  /** Teaches the frost to materials once, at load: compiling in the middle of the swap would freeze. */
  function gelar(raiz, lado) {
    raiz.traverse((o) => { for (const m of materiais(o)) {
      if (m.userData.lado) { m.userData.lado.value = lado; continue; }
      m.userData.lado = { value: lado }; const antes = m.onBeforeCompile, chave = m.customProgramCacheKey;
      m.onBeforeCompile = (s, r) => {
        antes?.call(m, s, r); Object.assign(s.uniforms, uniformes, { lado: m.userData.lado });
        s.vertexShader = DECLARA + s.vertexShader.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vGelo = (modelMatrix * vec4(transformed, 1.)).xyz;');
        s.fragmentShader = DECLARA + RUIDO + s.fragmentShader.replace(/(gl_FragColor = vec4\( col, diffuseColor\.a \);)(?![\s\S]*gl_FragColor = vec4\( col)/, `$1\n${GEADA}`);
      };
      m.customProgramCacheKey = () => `${chave.call(m)}gelo`;
    } });
  }

  async function arquivoDe(nome, atual = { corpo, vrm }) {
    if (nome === PADRAO) return `${atual.corpo}.vrm`;
    const ficha = (await fetch(endereco('roupas/index.json')).then((r) => (r.ok ? r.json() : {})))[nome];
    return ficha && ((ficha.of ?? 'neve') === atual.corpo || atual.vrm.forma) ? `roupas/${ficha.file}` : undefined;
  }
  /** Downloads the outfit and leaves it ready to enter; returns the meshes, bound to her skeleton. */
  async function trazer(nome, atual = { vrm, corpo, repouso, pele }) {
    const arquivo = await arquivoDe(nome, atual); if (!arquivo) return undefined;
    const nova = await carregar(endereco(arquivo)), dono = atual.vrm, ossos = [], juntas = [], elos = [], deOutra = nome !== PADRAO && nova.meta?.name !== dono.meta?.name && nova.forma?.count === dono.forma?.count, pecas = pecasDe(nova.scene).filter((p) => !deOutra || p.name === 'BodyMesh');
    // A bone she already has is hers; what the outfit brings (scarf, hat tip) enters under hers.
    const dela = new Map(); dono.scene.traverse((o) => { if (!dela.has(o.name)) dela.set(o.name, o); });
    const vindos = new Set(), osso = (o) => { if (dela.has(o.name) && !(deOutra && PANO.test(o.name))) return dela.get(o.name); if (vindos.has(o)) return o; vindos.add(o); const pai = osso(o.parent); if (o.parent !== pai) { ossos.push([pai, o]); } return o; };
    if (deOutra) await medir(nova, pecas[0], dela, atual);
    for (const p of pecas) p.traverse((m) => { if (m.isSkinnedMesh) m.bind(new Skeleton(m.skeleton.bones.map(osso), m.skeleton.boneInverses), m.bindMatrix); });
    // A collider group she has with that name is hers; the wall that only the outfit brings is transferred to her bones.
    const grupos = dono.springBoneManager.colliderGroups, grupo = (g) => grupos.find((meu) => meu.name === g.name) ?? (ossos.push(...g.colliders.filter((c) => dela.has(c.parent?.name)).map((c) => [dela.get(c.parent.name), c])), g);
    for (const j of nova.springBoneManager.joints) if (vindos.has(j.bone)) { const nossa = new VRMSpringBoneJoint(j.bone, j.child, j.settings, j.colliderGroups.map(grupo)); nossa.center = dela.get(j.center?.name) ?? null; juntas.push(nossa); }
    // Whatever copies a bone of hers starts copying the one in the scene.
    for (const e of nova.nodeConstraintManager?.constraints ?? []) if (vindos.has(e.destination)) { e.source = osso(e.source); elos.push(e); }
    for (const p of pecas) p.removeFromParent();
    for (const [pai, o] of ossos) o.removeFromParent();
    VRMUtils.deepDispose(nova.scene); for (const p of pecas) { gelar(p, 1); } if (deOutra) dosDois(atual.pele); arrumar(pecas); await aquecer(pecas);
    return { nome, pecas, ossos, juntas, elos, dono };
  }
  /** The skin appears on both sides of the frost: it is the same before and after. */
  const dosDois = (material) => { for (const m of [material ?? []].flat()) if (m.userData.lado) m.userData.lado.value = 0; };
  /** Brings another body's outfit to her measurements: points, cloth bones and paint. */
  async function medir(nova, peca, dela, atual = { vrm, repouso, pele }) {
    const mede = ajuste(nova.forma, atual.vrm.forma), aqui = new Map(), lugar = (o) => { if (!aqui.has(o)) aqui.set(o, dela.has(o.name) && !PANO.test(o.name) && atual.repouso.get(o.name) || mede(...o.getWorldPosition(new Vector3()).toArray(), new Vector3())); return aqui.get(o); };
    nova.scene.updateMatrixWorld(true); const cabeca = nova.humanoid.getRawBoneNode('head'), naCabeca = (o) => { for (let p = o; p; p = p.parent) if (p === cabeca) return true; return false; }, malhas = []; peca.traverse((m) => { if (m.isSkinnedMesh) malhas.push(m); });
    const todos = new Set(malhas.flatMap((m) => m.skeleton.bones)); for (const o of todos) for (let p = o; p?.isBone; p = p.parent) lugar(p);
    const tinta = []; for (const m of malhas) {
      const ehPele = materiais(m)[0]?.name === 'Body'; if (ehPele && atual.pele) m.material = atual.pele; else { semCabeca(m, naCabeca); tinta.push(...materiais(m)); }
      m.skeleton.boneInverses = m.skeleton.bones.map((o) => paraOsso(lugar(o)));
    }
    for (const g of new Set(malhas.map((m) => m.geometry))) await ajustarMalha(g, mede, respiro);
    for (const [o, p] of aqui) if (PANO.test(o.name) || !dela.has(o.name)) o.position.copy(p).sub(lugar(o.parent));
    if (atual.vrm.magia === 'blood' && nova.magia !== 'blood') tingir(tinta);
  }
  /** Puts the ready outfit on; the previous one leaves now or when the frost passes. */
  function por({ nome, pecas, ossos, juntas, elos }, comGeada, comCabelo = true) {
    const antigas = pecasDe(vrm.scene).filter((p) => pecas.some((n) => n.name === p.name)), sobras = extras; veste = nome; extras = { ossos, juntas, elos };
    for (const [pai, o] of ossos) pai.add(o);
    for (const e of elos) vrm.nodeConstraintManager?.addConstraint(e);
    for (const j of juntas) { j.bone.updateWorldMatrix(true, true); j.setInitState(); vrm.springBoneManager.addJoint(j); }
    if (comCabelo && juntas.length) cabelo.juntar(vrm, juntas);
    for (const p of antigas) { gelar(p, 2); p.traverse((o) => { o.castShadow = false; }); } if (pecas.length === 1) dosDois(pele);
    vrm.scene.add(...pecas);
    saem = () => {
      // The skin is still in use.
      for (const p of antigas) { p.removeFromParent(); const dela = []; p.traverse((o) => { if (o.material === pele) dela.push(o); }); for (const o of dela) { o.removeFromParent(); o.geometry.dispose(); } VRMUtils.deepDispose(p); }
      for (const e of sobras.elos) vrm.nodeConstraintManager?.deleteConstraint(e);
      for (const j of sobras.juntas) vrm.springBoneManager.deleteJoint(j);
      for (const [, o] of sobras.ossos) o.removeFromParent();
      uniformes.gelo.value = 0; saem = undefined; tempo = undefined;
    };
    if (comGeada) uniformes.gelo.value = 1; else saem();
  }
  const buscar = () => { if (!vindo && quer !== (pronta?.nome ?? veste)) { const nome = quer; vindo = trazer(nome).catch((erro) => { console.warn(`roupa ${nome}:`, erro); }).then((r) => { vindo = undefined; if (r && r.dono === vrm) pronta = r; else if (!r && quer === nome) quer = veste; buscar(); }); } return vindo; };

  return {
    /** Another character, or her again: `nome` is her file. Returns a rollback function if the caller aborts the swap. */
    async dona(novo, nome) {
      gelar(novo.scene, 0);
      novo.scene.updateMatrixWorld(true);
      const novoRepouso = new Map(); let novaPele;
      novo.scene.traverse((o) => { if (o.isBone && !novoRepouso.has(o.name)) novoRepouso.set(o.name, o.getWorldPosition(new Vector3())); if (o.isSkinnedMesh && materiais(o)[0]?.name === 'Body') novaPele = o.material; });
      const candidato = { vrm: novo, corpo: nome, repouso: novoRepouso, pele: novaPele };
      const r = quer !== PADRAO ? await trazer(quer, candidato).catch(() => undefined) : undefined;
      const anterior = { vrm, corpo, pele, repouso, veste, pronta, saem, tempo, extras, gelo: uniformes.gelo.value };
      vrm = novo; corpo = nome; pele = novaPele; repouso = novoRepouso; veste = PADRAO; pronta = undefined; saem = undefined; tempo = undefined; uniformes.gelo.value = 0; extras = { ossos: [], juntas: [], elos: [] };
      if (r && r.dono === novo) por(r, false, false);
      return () => {
        if (vrm !== novo) return;
        ({ vrm, corpo, pele, repouso, veste, pronta, saem, tempo, extras } = anterior);
        uniformes.gelo.value = anterior.gelo;
      };
    },
    /** Re-verifies frost shader hooks and marks materials for recompilation after a WebGL context restore. */
    restaurar() {
      if (!vrm?.scene) return;
      vrm.scene.traverse((o) => {
        for (const m of materiais(o)) {
          if (!m.userData.lado) gelar(o, 0);
          m.needsUpdate = true;
        }
      });
    },
    /** The index name; one that does not exist changes nothing. */
    querer(nome) { quer = nome; if (vrm) buscar(); },
    /** With nobody watching, swaps immediately. */
    escondida() { if (saem) saem(); if (pronta) { por(pronta, false); pronta = undefined; } },
    trocando: () => tempo !== undefined,
    /** Every frame: when she is `livre`, starts the swap and calls `girar()`. `cabeca`: the height of the base of the head. */
    mover(dt, livre, cabeca, girar) {
      if (tempo === undefined) {
        if (!pronta || !livre) return undefined;
        if (pronta.nome !== quer) { pronta = undefined; buscar(); return undefined; }
        tempo = girar() ? 0 : ESPERA;
      }
      tempo += dt; const p = min(1, max(0, (tempo - ESPERA) / SOBE)), y = cabeca + DE + (ATE - DE) * p;
      if (tempo >= ESPERA && pronta) { por(pronta, true); pronta = undefined; }
      Object.assign(uniformes.geloY, { value: y }); uniformes.geloT.value += dt;
      if (tempo > ESPERA + SOBE + 0.35) saem?.();
      return { y, p };
    },
  };
}
