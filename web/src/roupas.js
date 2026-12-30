import { VRMSpringBoneJoint, VRMUtils } from '@pixiv/three-vrm';
import { Skeleton } from 'three';

const { min, max } = Math;
/** A roupa que vem no arquivo dela. */
export const PADRAO = 'padrao';
/** Quando a geada começa a subir depois que ela começa a girar, e quanto leva, em segundos: a volta do clipe. */
const ESPERA = 0.6, SOBE = 1.15;
/** De onde a onde a geada sobe, em metros a partir da base da cabeça: o que a página mostra dela. */
const DE = -0.68, ATE = 0.55;
/** As malhas que são roupa; o rosto e o esqueleto ficam. */
const PECAS = ['BodyMesh', 'HairMesh'];

const DECLARA = 'uniform float gelo, geloY, geloT, lado; varying vec3 vGelo;\n';
const RUIDO = `
float sorteio(vec3 p) { vec3 q = fract(p * vec3(.1031, .1030, .0973)); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float ruido(vec3 p) { vec3 i = floor(p), f = fract(p), u = f * f * (3. - 2. * f); vec2 e = vec2(0., 1.);
  return mix(mix(mix(sorteio(i), sorteio(i + e.yxx), u.x), mix(sorteio(i + e.xyx), sorteio(i + e.yyx), u.x), u.y), mix(mix(sorteio(i + e.xxy), sorteio(i + e.yxy), u.x), mix(sorteio(i + e.xyy), sorteio(i + e.yyy), u.x), u.y), u.z); }
`;
/** Acima da linha, a roupa que sai; abaixo, a que entra, saindo do gelo. O rosto (lado 0) fica dos dois lados. A mesma conta de \`vrm.wgsl\`. */
const GEADA = `if (gelo > .5) {
  float cristais = ruido(vGelo * 26.) * .6 + ruido(vGelo * 61.) * .4, acima = vGelo.y - geloY - .045 * sin(atan(vGelo.x, vGelo.z) * 3. + geloT * 5.) - .1 * (cristais - .5);
  if ((lado > 1.5 && acima < 0.) || (lado > .5 && lado < 1.5 && acima >= 0.)) discard;
  float frente = smoothstep(.16, 0., acima) * step(.52, ruido(vGelo * vec3(70., 17., 70.)) + .35 * smoothstep(.1, 0., acima)), atras = smoothstep(-.46, -.03, acima + .16 * (cristais - .5)), borda = exp(-acima * acima * 2600.);
  float brilho = pow(ruido(vGelo * 120. + geloT * 3.), 7.) * 1.6;
  gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(vec3(.42, .70, .93), vec3(.94, .985, 1.), clamp(cristais * .9 + borda + brilho, 0., 1.)), clamp((acima > 0. ? frente : atras) * (lado < .5 ? .5 : .94) + borda, 0., 1.));
}
`;

/**
 * O guarda-roupa: `models/roupas/index.json` diz o que há e o cérebro, o que ela veste.
 * Cada roupa é um VRM inteiro cujo rosto, cabelo e pele apontam para o arquivo dela; daqui só entram as malhas do corpo e do cabelo, no esqueleto que já está em cena,
 * então o movimento, a fala e o balanço do cabelo não param. Só a roupa em uso fica na memória.
 * `carregar(endereco)` devolve o VRM; `endereco(nome)`, o de um arquivo de models; `arrumar(malhas)` prepara malhas novas; `aquecer(malhas)` as põe na placa de vídeo sem travar a página.
 */
export function criarRoupas({ carregar, endereco, arrumar, aquecer, cabelo }) {
  const uniformes = { gelo: { value: 0 }, geloY: { value: 0 }, geloT: { value: 0 } };
  let vrm, corpo, veste = PADRAO, quer = PADRAO, pronta, vindo, tempo, saem, extras = { ossos: [], juntas: [] };
  const pecasDe = (cena) => PECAS.map((nome) => cena.getObjectByName(nome)).filter(Boolean);
  const materiais = (o) => [o.material ?? []].flat();

  /** Ensina a geada aos materiais uma vez, ao carregar: compilar no meio da troca travaria. */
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

  async function arquivoDe(nome) {
    if (nome === PADRAO) return `${corpo}.vrm`;
    const ficha = (await fetch(endereco('roupas/index.json')).then((r) => (r.ok ? r.json() : {})))[nome];
    return ficha && (ficha.of ?? 'neve') === corpo ? `roupas/${ficha.file}` : undefined;
  }
  /** Baixa a roupa e a deixa pronta para entrar; devolve as malhas, presas ao esqueleto dela. */
  async function trazer(nome) {
    const arquivo = await arquivoDe(nome); if (!arquivo) return undefined;
    const nova = await carregar(endereco(arquivo)), dono = vrm, ossos = [], juntas = [], pecas = pecasDe(nova.scene);
    // Osso que ela já tem é o dela; o que a roupa traz (cachecol, ponta da touca) entra debaixo do dela.
    const dela = new Map(); dono.scene.traverse((o) => { if (!dela.has(o.name)) dela.set(o.name, o); });
    const osso = (o) => { if (dela.has(o.name)) return dela.get(o.name); const pai = osso(o.parent); if (o.parent !== pai) { ossos.push([pai, o]); } return o; };
    for (const p of pecas) p.traverse((m) => { if (m.isSkinnedMesh) m.bind(new Skeleton(m.skeleton.bones.map(osso), m.skeleton.boneInverses), m.bindMatrix); });
    const grupos = dono.springBoneManager.colliderGroups, delas = nova.springBoneManager.colliderGroups;
    for (const j of nova.springBoneManager.joints) if (!dela.has(j.bone.name)) { const nossa = new VRMSpringBoneJoint(j.bone, j.child, j.settings, j.colliderGroups.map((g) => grupos[delas.indexOf(g)]).filter(Boolean)); nossa.center = dela.get(j.center?.name) ?? null; juntas.push(nossa); }
    for (const p of pecas) p.removeFromParent();
    for (const [pai, o] of ossos) o.removeFromParent();
    VRMUtils.deepDispose(nova.scene); for (const p of pecas) { gelar(p, 1); } arrumar(pecas); await aquecer(pecas);
    return { nome, pecas, ossos, juntas, dono };
  }
  /** Põe a roupa pronta; a de antes sai agora ou quando a geada passar. */
  function por({ nome, pecas, ossos, juntas }, comGeada) {
    const antigas = pecasDe(vrm.scene), sobras = extras; veste = nome; extras = { ossos, juntas };
    for (const [pai, o] of ossos) pai.add(o);
    for (const j of juntas) { j.bone.updateWorldMatrix(true, true); j.setInitState(); vrm.springBoneManager.addJoint(j); }
    if (juntas.length) cabelo.juntar(vrm, juntas);
    for (const p of antigas) { gelar(p, 2); p.traverse((o) => { o.castShadow = false; }); }
    vrm.scene.add(...pecas);
    saem = () => {
      for (const p of antigas) { p.removeFromParent(); VRMUtils.deepDispose(p); }
      for (const j of sobras.juntas) vrm.springBoneManager.deleteJoint(j);
      for (const [, o] of sobras.ossos) o.removeFromParent();
      uniformes.gelo.value = 0; saem = undefined; tempo = undefined;
    };
    if (comGeada) uniformes.gelo.value = 1; else saem();
  }
  const buscar = () => { if (!vindo && quer !== (pronta?.nome ?? veste)) { const nome = quer; vindo = trazer(nome).catch((erro) => { console.warn(`roupa ${nome}:`, erro); }).then((r) => { vindo = undefined; if (r && r.dono === vrm) pronta = r; else if (!r && quer === nome) quer = veste; buscar(); }); } return vindo; };

  return {
    /** Outra personagem, ou ela de novo: `nome` é o arquivo dela. Volta quando a roupa escolhida já está nela. */
    async dona(novo, nome) {
      vrm = novo; corpo = nome; veste = PADRAO; pronta = undefined; saem = undefined; tempo = undefined; uniformes.gelo.value = 0; extras = { ossos: [], juntas: [] }; gelar(vrm.scene, 0);
      if (quer !== PADRAO) { const r = await trazer(quer).catch(() => undefined); if (r && r.dono === vrm) por(r, false); }
    },
    /** O nome do índice; um que não existe não muda nada. */
    querer(nome) { quer = nome; if (vrm) buscar(); },
    /** Sem ninguém vendo, troca na hora. */
    escondida() { if (saem) saem(); if (pronta) { por(pronta, false); pronta = undefined; } },
    trocando: () => tempo !== undefined,
    /** A cada quadro: com ela `livre`, começa a troca e chama `girar()`. `cabeca`: a altura da base da cabeça. */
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
