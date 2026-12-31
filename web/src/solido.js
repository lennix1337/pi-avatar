import { Quaternion, Vector3 } from 'three';

const { sqrt, min, max, abs, exp, acos, PI } = Math;
/** Uma malha tem dobras e babados: só esta parte dela conta como corpo. */
const CONTA = 0.6;
/** Pano e carne cedem isto antes de aparecer, em metros. */
const CEDE = 0.008;
/** Braço caído nunca trava: guarda esta dobra, em radianos. Punho dobra no máximo isto, em graus. */
const SOLTO = 0.3, PUNHO = 75;
/** Quantas vezes ela olha de novo depois de desviar, e em quanto tempo desvia, em segundos. */
const OLHADAS = 4, DESVIA = 0.05;
/** O osso atrás do cotovelo e à frente do joelho e o canto que ele faz. Os mesmos números de `rig.blood`. */
const PONTA = 0.026, CANTO = 0.7, CANTO_MAX = 0.4, CEDO = 0.34, FINO = 0.32;
const PONTAS = [['ElbowTip', 'UpperArm', 'LowerArm', 'Hand', FINO], ['KneeTip', 'UpperLeg', 'LowerLeg', 'Foot', 0]];
/** Quanto a mão anda para cada parte do braço andar um, do meio do antebraço às pontas; e do meio de uma mão ao meio da mão em que ela descansa, em metros. */
const ALAVANCA = [1.8, 1.6, 1.3, 1, 1, 1, 1], PALMAS = 0.03;
/** Mão é chata: a grossura dela com os dedos, e até onde vai para os lados. */
const GROSSURA = 0.026, LARGURA = 0.055;

/** O quanto cada pedaço de um fio da manga dobra, em radianos: pano pende, não vira do avesso. */
const DOBRA_MANGA = [0.62, 0.55];

/** A cabeça é tão longe do meio quanto a malha diz, em tantas direções em volta e tantas de cima a baixo; e do osso ao meio dela, em metros. */
const VOLTA = 16, DESCE = 8, MEIO = 0.095;
/** O pescoço cede esta parte do que um braço entra na cabeça, até este tanto, em radianos. */
const CEDE_PESCOCO = 0.4, PENDE = 0.35;

const TRONCO = ['hips', 'spine', 'chest', 'upperChest'], LADOS = [['left', 1], ['right', -1]];
const v = (x = 0, y = 0, z = 0) => new Vector3(x, y, z), soma = (a, b, k = 1) => a.clone().addScaledVector(b, k), menos = (a, b) => a.clone().sub(b);
const gira = (q, p) => p.clone().applyQuaternion(q), vezes = (a, b) => a.clone().multiply(b), volta = (q) => q.clone().invert(), limita = (x, a = 0, b = 1) => min(b, max(a, x));
const arco = (de, para) => new Quaternion().setFromUnitVectors(de, para), rumo = (p, outro) => (p.lengthSq() > 1e-12 ? p.clone().normalize() : outro.clone());
const ate = (todos, parte) => { if (!todos.length) return 0; todos.sort((a, b) => a - b); return todos[Math.floor(parte * (todos.length - 1))]; };

/**
 * O corpo dela é sólido: tira antebraço e mão de dentro do tronco e da cabeça, não deixa um braço entrar no outro nem o cotovelo travar, e dá ponta de osso ao cotovelo dobrado.
 * As mesmas regras do pet, em `body.blood` e `rig.blood`; mudou lá, mude aqui.
 */
export function criarSolido() {
  let vrm, corpo, desvio, mangas = [], porCima = 0; const cedeu = v();
  const osso = (nome) => vrm.humanoid.getNormalizedBoneNode(nome), cru = (nome) => vrm.humanoid.getRawBoneNode(nome);

  /** Mede-se de pé, de braços abertos, pela malha que veste. */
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
    // A cintura tem pouco que é só dela: é o que está entre o quadril e o peito.
    for (const [n, a, b] of [['spine', 'hips', 'chest'], ['chest', 'spine', 'upperChest']]) { const menor = min(f[a].larga, f[b].larga) * 0.8; if (f[n].larga < menor) Object.assign(f[n], { larga: menor, funda: min(f[a].funda, f[b].funda) * 0.85, meio: f[a].meio.clone().lerp(f[b].meio, 0.5) }); }
    // Onde nada foi medido, ela é como é em volta.
    let cabeca = jeitos.map((t) => ate(t, 0.85)); for (let vez = 0; vez < DESCE; vez += 1) cabeca = cabeca.map((x, k, era) => { if (x) return x; const l = Math.floor(k / VOLTA) * VOLTA, i = k - l, perto = [era[l + ((i + 1) % VOLTA)], era[l + ((i + VOLTA - 1) % VOLTA)], era[k - VOLTA], era[k + VOLTA]].filter(Boolean); return perto.length ? perto.reduce((a, b) => a + b) / perto.length : 0; });
    return { lugar, cabeca, braco: ate(cima, CONTA), fatias: TRONCO.map((n) => f[n]), antebraco: ate(braco.LowerArm, CONTA), mao: ate(braco.Hand, CONTA), palma: ate(pontas, 0.95) };
  }

  const dentro = (s, em, giro, p, r) => {
    const q = gira(volta(giro), menos(p, em)).sub(s.meio); if (q.y < s.baixo || q.y > s.alto) return [0];
    const a = s.larga + r, b = s.funda + r, longe = sqrt((q.x / a) ** 2 + (q.z / b) ** 2); if (longe >= 1) return [0];
    // As mãos trabalham na frente dela: o que não está atrás sai pela frente.
    const fora = rumo(v(q.x / a, 0, q.z / b + limita((q.z / b + 0.35) / 0.3) * 1.6), v(0, 0, 1)), u = (fora.x / a) ** 2 + (fora.z / b) ** 2, w = (q.x * fora.x) / a ** 2 + (q.z * fora.z) / b ** 2;
    return [(sqrt(w * w - u * (longe * longe - 1)) - w) / u, gira(giro, fora)];
  };
  const naLinha = (b, k) => (k < 4 ? b.cotovelo.clone().lerp(b.pulso, 0.4 + 0.2 * k) : b.pulso.clone().lerp(b.nos, (k - 3) / 3)), grosso = (k) => (k < 4 ? corpo.antebraco : corpo.mao);

  /** Para que lado do meio da cabeça, em lugares de `cabeca`. */
  function direcao(d) { const a = (Math.atan2(d.x, d.z) / (2 * PI)) * VOLTA; return [a < 0 ? a + VOLTA : a, (acos(limita(d.y, -1, 1)) / PI) * DESCE]; }
  /** Quanto um braço entra na cabeça, por onde sai, quanto pulso e cotovelo andam para ele andar um, e onde é. */
  function naCabeca(em, giro, b) {
    let pior = [0]; const meio = soma(em, gira(giro, v(0, MEIO)));
    for (let k = 0; k < 11; k += 1) {
      const f = [0.5, 0.75, 1][k], p = k < 3 ? b.ombro.clone().lerp(b.cotovelo, f) : k === 3 ? b.cotovelo.clone().lerp(b.pulso, 0.2) : naLinha(b, k - 4), fora = menos(p, meio), longe = fora.length(); if (longe > 0.25 || longe < 1e-4) continue;
      fora.divideScalar(longe); const [a, d] = direcao(gira(volta(giro), fora)), i = Math.floor(a) % VOLTA, j = (i + 1) % VOLTA, desce = limita(d - 0.5, 0, DESCE - 1), l = min(Math.floor(desce), DESCE - 2), x = a - Math.floor(a), y = desce - l, c = corpo.cabeca, linha = (n) => c[n * VOLTA + i] * (1 - x) + c[n * VOLTA + j] * x;
      const fundo = linha(l) * (1 - y) + linha(l + 1) * y + (k < 3 ? corpo.braco : k < 8 ? corpo.antebraco : corpo.mao) - longe; if (fundo > pior[0]) pior = [fundo, fora, k < 3 ? 1 / f : 1, k < 3 ? 1 / f : k === 3 ? 1 : 0.6, p];
    }
    return pior;
  }

  /** Tronco e braços da pose de agora, a partir do quadril. */
  function ler() {
    const l = corpo.lugar, giros = [osso('hips').quaternion.clone()], em = [l.hips.clone()];
    for (const [i, n] of ['spine', 'chest', 'upperChest', 'neck', 'head'].entries()) { const antes = ['hips', 'spine', 'chest', 'upperChest', 'neck'][i]; em.push(soma(em[i], gira(giros[i], menos(l[n], l[antes])))); giros.push(vezes(giros[i], osso(n).quaternion)); }
    const bracos = LADOS.map(([lado, s]) => {
      const [o, u, a, m] = ['Shoulder', 'UpperArm', 'LowerArm', 'Hand'].map((p) => lado + p), acima = vezes(giros[3], osso(o).quaternion), base = soma(em[3], gira(giros[3], menos(l[o], l.upperChest)));
      const ombro = soma(base, gira(acima, menos(l[u], l[o]))), cima = vezes(acima, osso(u).quaternion), cotovelo = soma(ombro, gira(cima, menos(l[a], l[u]))), baixo = vezes(cima, osso(a).quaternion), pulso = soma(cotovelo, gira(baixo, menos(l[m], l[a]))), mao = vezes(baixo, osso(m).quaternion);
      return { lado, s, acima, ombro, cotovelo, pulso, giros: [cima, baixo, mao], nos: soma(pulso, gira(mao, v(s)), corpo.palma), um: l[u].distanceTo(l[a]), dois: l[a].distanceTo(l[m]) };
    });
    return { giros: [...giros.slice(0, 4), giros[5]], em: [...em.slice(0, 4), em[5]], pescoco: em[4], bracos };
  }

  /** A mesma mão, com o pulso em `pulso` e o cotovelo tão perto de `cotovelo` quanto o braço deixa. */
  function dobrar(b, pulso, cotovelo, solto) {
    const { um, dois, s, ombro } = b, maior = sqrt(um * um + dois * dois + 2 * um * dois * Math.cos(solto)), linha = menos(pulso, ombro), longe = limita(linha.length(), abs(um - dois) + 0.02, maior), way = rumo(linha, v(0, -1));
    const fim = soma(ombro, way, longe), em = (um * um - dois * dois + longe * longe) / (2 * longe), off = sqrt(max(um * um - em * em, 0)), fora = menos(cotovelo, ombro), polo = soma(fora, way, -fora.dot(way)).multiplyScalar(50);
    const tras = v(0.35 * s, 0, -1), cai = rumo(soma(tras, way, -tras.dot(way)), v(0, 0, -1)), junta = soma(soma(ombro, way, em), rumo(soma(polo, cai, limita(1 - polo.length())), cai), off);
    const cima = vezes(arco(menos(b.cotovelo, ombro).normalize(), menos(junta, ombro).normalize()), b.giros[0]), levado = vezes(cima, vezes(volta(b.giros[0]), b.giros[1])), baixo = vezes(arco(gira(levado, v(s)), menos(fim, junta).normalize()), levado);
    let mao = b.giros[2]; const palma = gira(mao, v(s)), braco = gira(baixo, v(s)), angulo = acos(limita(palma.dot(braco), -1, 1)), cabe = (PUNHO * PI) / 180;
    if (angulo > cabe) mao = vezes(new Quaternion().setFromAxisAngle(rumo(palma.clone().cross(braco), v(0, 1)), angulo - cabe), mao);
    return { ...b, cotovelo: junta, pulso: fim, giros: [cima, baixo, mao], nos: soma(fim, gira(mao, v(s)), corpo.palma) };
  }

  /** Cotovelo é dobradiça: o braço gira no ombro até ficar de costas para o canto, e o antebraço, que não muda, cruza os ossos até o pulso. */
  function dobradica(b) {
    const u = menos(b.cotovelo, b.ombro).normalize(), f = menos(b.pulso, b.cotovelo).normalize(), quanto = limita((acos(limita(u.dot(f), -1, 1)) - 0.12) / 0.45), canto = soma(u.clone().multiplyScalar(u.dot(f)), f, -1), costas = gira(b.giros[0], v(0, 0, -1)); costas.addScaledVector(u, -costas.dot(u));
    if (quanto <= 0 || canto.lengthSq() < 1e-6 || costas.lengthSq() < 1e-6) return b.giros[0];
    return vezes(new Quaternion().setFromAxisAngle(u, Math.atan2(costas.clone().cross(canto).dot(u), costas.dot(canto)) * quanto), b.giros[0]);
  }

  return {
    vestir(nova) {
      vrm = nova; corpo = medir(); desvio = undefined; mangas = [];
      vrm.scene.traverse((o) => { const [, lado, fio] = /^Sleeve_([LR])_\d+_([01])$/.exec(o.name) ?? []; if (lado) mangas.push([o, lado === 'L' ? 'left' : 'right', DOBRA_MANGA[fio]]); });
    },
    /** Depois que tudo já mexeu nos braços. `presas`: quanto cada mão, esquerda e direita, está presa a uma coisa e não desvia. `guardar(osso)` desfaz no quadro seguinte. */
    acomodar(dt, presas, guardar) {
      if (!corpo) return;
      let { giros, em, pescoco, bracos: era } = ler(); const peito = giros[3], calma = desvio && dt > 0 ? 1 - exp(-dt / DESVIA) : 1;
      // O braço que passa por cima da cabeça se apoia nela, e o pescoço cede.
      const pende = v(); for (const b of era) { const [fundo, fora, , , p] = naCabeca(em[4], giros[4], b); if (fundo > CEDE) { const de = menos(p, pescoco); pende.addScaledVector(de.clone().cross(fora), (-CEDE_PESCOCO * (fundo - CEDE)) / max(de.lengthSq(), 0.004)); } }
      if (pende.length() > PENDE) pende.setLength(PENDE); cedeu.lerp(gira(volta(peito), pende), calma);
      if (cedeu.lengthSq() > 1e-6) { guardar(osso('neck')); osso('neck').quaternion.premultiply(new Quaternion().setFromAxisAngle(cedeu.clone().normalize(), cedeu.length())); ({ giros, em, bracos: era } = ler()); }
      const solto = era.map((b) => SOLTO * limita(((b.ombro.y - b.pulso.y) / max(b.pulso.distanceTo(b.ombro), 0.01) - 0.6) / 0.25)); let agora = era.map((b, i) => dobrar(b, b.pulso, b.cotovelo, solto[i]));
      for (let vez = 0; vez < OLHADAS; vez += 1) {
        agora = agora.map((b, i) => {
          let pior = naCabeca(em[4], giros[4], b); for (let k = 0; k < 7; k += 1) { const p = naLinha(b, k); corpo.fatias.forEach((f, x) => { const bate = dentro(f, em[x], giros[x], p, grosso(k)); if (bate[0] > pior[0]) pior = [...bate, 1, 0.6]; }); }
          return pior[0] > CEDE / 2 ? dobrar(era[i], soma(b.pulso, pior[1], (pior[0] - CEDE / 2) * pior[2]), soma(b.cotovelo, pior[1], (pior[0] - CEDE / 2) * pior[3]), solto[i]) : b;
        });
        // Um braço no outro: o da frente sai mais, o de trás entra um pouco.
        // Mãos deitadas uma na outra: a face em comum, qual está por cima e quanto uma entra na outra. Não trocam de lugar enquanto se tocam.
        const adiante = gira(peito, v(0, 0, 1)), faces = agora.map((b) => { const f = gira(b.giros[2], v(0, 1)); return f.dot(adiante) < 0 ? f.negate() : f; }), face = rumo(soma(faces[0], faces[1]), adiante), palma = (b) => b.pulso.clone().lerp(b.nos, 0.4);
        const longe = palma(agora[0]).distanceTo(palma(agora[1])), deitadas = longe < 0.2 && faces.every((f) => f.dot(adiante) > 0.55); if (longe > 0.2) porCima = 0; porCima ||= menos(palma(era[0]), palma(era[1])).dot(adiante) >= 0 ? 1 : -1;
        let funda = 0;
        let fundo = 0, i = 0, j = 0; for (let a = 0; a < 7; a += 1) for (let b = 0; b < 7; b += 1) {
          if (deitadas && a > 3 && b > 3) { const d = menos(naLinha(agora[0], a), naLinha(agora[1], b)), acima = d.dot(face); if (soma(d, face, -acima).length() < LARGURA) funda = max(funda, GROSSURA - acima * porCima); continue; }
          const entra = (a > 3 && b > 3 ? PALMAS + CEDE : grosso(a) + grosso(b)) - naLinha(agora[0], a).distanceTo(naLinha(agora[1], b)); if (entra > fundo) [fundo, i, j] = [entra, a, b];
        }
        if (fundo > CEDE) {
          const way = menos(naLinha(agora[0], i), naLinha(agora[1], j)), frente = gira(peito, v(0, 0, 1)), primeira = way.dot(frente) >= 0, por = soma(rumo(way, frente), frente, primeira ? 0.7 : -0.7).normalize().multiplyScalar(fundo - CEDE);
          const sai = (n, k, quanto) => dobrar(era[n], soma(agora[n].pulso, por, quanto * ALAVANCA[k]), soma(agora[n].cotovelo, por, quanto * (0.6 - k * 0.06)), solto[n]);
          agora = [sai(0, i, primeira ? 0.8 : 0.2), sai(1, j, primeira ? -0.2 : -0.8)];
        }
        if (funda > 0.001) agora = agora.map((b, n) => dobrar(era[n], soma(b.pulso, face, funda * porCima * (n ? -1 : 1) * ((n ? -porCima : porCima) > 0 ? 0.85 : 0.15)), b.cotovelo, solto[n]));
      }
      const k = calma, tras = volta(peito); desvio ??= [0, 1].map(() => ({ mao: v(), cotovelo: v() }));
      era.forEach((b, i) => {
        const d = desvio[i], minha = 1 - presas[i]; d.mao.lerp(gira(tras, menos(agora[i].pulso, b.pulso)), k); d.cotovelo.lerp(gira(tras, menos(agora[i].cotovelo, b.cotovelo)), k);
        const feito = dobrar(b, soma(b.pulso, gira(peito, d.mao), minha), soma(b.cotovelo, gira(peito, d.cotovelo), minha), 0); feito.giros[0] = dobradica(feito); const partes = ['UpperArm', 'LowerArm', 'Hand'].map((p) => osso(b.lado + p));
        [b.acima, ...feito.giros].forEach((acima, n, todos) => { if (n === 3) return; guardar(partes[n]); partes[n].quaternion.copy(volta(acima)).multiply(todos[n + 1]).normalize(); });
      });
    },
    /** Depois de `vrm.update`: a boca da manga pende do braço nivelado e, em volta do erguido, fica aberta como flor. */
    mangas() {
      const sobe = { left: 0, right: 0 }; for (const [lado, s] of mangas.length ? LADOS : []) { const q = cru(`${lado}LowerArm`).getWorldQuaternion(new Quaternion()); sobe[lado] = 1 - 0.8 * limita((v(s).applyQuaternion(q).y - 0.45) / 0.35); }
      for (const [o, lado, dobra] of mangas) { const angulo = 2 * acos(min(1, abs(o.quaternion.w))), cabe = dobra * sobe[lado]; if (angulo > cabe) { o.quaternion.copy(new Quaternion().slerp(o.quaternion, cabe / angulo)); o.updateMatrix(); } }
    },
    /** Depois de `vrm.update`: o osso atrás do cotovelo, ou à frente do joelho, vai até o canto que os dois lados fariam; o do cotovelo afina. */
    pontas() {
      for (const [lado] of LADOS) for (const [nome, cima, meio_, fim, fino] of PONTAS) {
        const ponta = vrm.scene.getObjectByName(`${nome}_${lado === 'left' ? 'L' : 'R'}`); if (!ponta) continue;
        ponta.matrixWorldAutoUpdate = false; cru(lado + fim).updateWorldMatrix(true, false); ponta.parent.updateWorldMatrix(true, false); ponta.updateMatrix(); ponta.matrixWorld.multiplyMatrices(ponta.parent.matrixWorld, ponta.matrix);
        const [a, b, c] = [cima, meio_, fim].map((p) => v().setFromMatrixPosition(cru(lado + p).matrixWorld)), u = menos(b, a).normalize(), f = menos(c, b).normalize(), meio = sqrt(limita((1 + u.dot(f)) / 2, 0.01, 1)), fora = menos(u, f); if (fora.lengthSq() < 0.0004) continue;
        const s = sqrt(1 - meio * meio), longe = min((1 / meio - 1) * CANTO + s * CEDO, CANTO_MAX) * PONTA, n = u.clone().cross(f).normalize(), p = fino * limita((s - 0.12) / 0.45), leva = soma(n.clone().multiplyScalar(p * n.dot(b)), fora.normalize(), longe), m = ponta.matrixWorld.clone();
        ponta.matrixWorld.set(1 - p * n.x * n.x, -p * n.x * n.y, -p * n.x * n.z, leva.x, -p * n.y * n.x, 1 - p * n.y * n.y, -p * n.y * n.z, leva.y, -p * n.z * n.x, -p * n.z * n.y, 1 - p * n.z * n.z, leva.z, 0, 0, 0, 1).multiply(m);
      }
    },
  };
}
