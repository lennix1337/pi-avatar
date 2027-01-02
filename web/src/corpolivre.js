import { Euler, Matrix4, Quaternion, Vector3 } from 'three';

const { min, max, abs, sqrt, exp, atan2, acos, sign, round, PI } = Math, GRAU = PI / 180;
const LADOS = [['left', 1], ['right', -1]], QUADRO = { chest: 'upperChest', head: 'head', hips: 'hips' }, ABAIXO = { chest: 0.187, head: 0, hips: 0.42 };
/** How the trunk's and the head's rotation split across the bones, and how much each lags behind the previous, in seconds. */
const PARTES = { torso: [['spine', 0.3, 0], ['chest', 0.35, 0.04], ['upperChest', 0.35, 0.08]], look: [['neck', 0.4, 0.02], ['head', 0.6, 0.06]] };
/** Delay of the elbow relative to the shoulder, of the wrist relative to the elbow, and of the right hand when both move. */
const ELO = 0.035, OUTRA = 0.045;
/** Limits of the wrist and forearm, in degrees, and how much of the hand's rotation stays in the forearm: these bodies have no twist bones. */
const DOBRA = 80, TORCE = 90, NO_ANTEBRACO = 0.6;
const CHAVES = 12, SEGUNDOS = 12, ATRASO = { Little: 0, Ring: 0.02, Middle: 0.04, Thumb: 0.05, Index: 0.06 }, ABRE = { Index: 1, Middle: 0.2, Ring: -0.6, Little: -1.4 };
const DEDO = { Index: [2, 4, 2], Middle: [64, 88, 52], Ring: [70, 90, 55], Little: [72, 88, 54], Thumb: [32, 28, 30, 11], spread: 0 };
const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), v3 = (a) => new Vector3(...a);
const limite = (x, a = 0, b = 1) => min(b, max(a, x)), macio = (t) => { const x = limite(t); return x * x * x * (x * (x * 6 - 15) + 10); };
const euler = new Euler(), graus = (x, y, z) => new Quaternion().setFromEuler(euler.set(x * GRAU, y * GRAU, z * GRAU));

/** Monotonic cubic curve through `[time, ...values]`: passes through the keys without stopping at them and never goes beyond what they say. */
export function curva(chaves) {
  const t = chaves.map((k) => k[0]), n = t.length, rampa = (i, c) => {
    if (i <= 0 || i >= n - 1) return 0;
    const a = (chaves[i][c] - chaves[i - 1][c]) / (t[i] - t[i - 1]), b = (chaves[i + 1][c] - chaves[i][c]) / (t[i + 1] - t[i]); return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  };
  const rampas = chaves.map((k, i) => k.map((_, c) => (c ? rampa(i, c) : 0)));
  return (tempo) => {
    let i = 0; while (i < n - 1 && t[i + 1] <= tempo) i += 1;
    if (i === n - 1 || tempo <= t[0]) return chaves[tempo <= t[0] ? 0 : i].slice(1);
    const h = t[i + 1] - t[i], k = (tempo - t[i]) / h, k2 = k * k, k3 = k2 * k;
    return chaves[i].slice(1).map((v, c) => (2 * k3 - 3 * k2 + 1) * v + (k3 - 2 * k2 + k) * h * rampas[i][c + 1] + (3 * k2 - 2 * k3) * chaves[i + 1][c + 1] + (k3 - k2) * h * rampas[i + 1][c + 1]);
  };
}

/** Hand rotation that points the fingers to `dedos` and turns the palm to `palma`. */
function giroDaMao(s, dedos, palma) {
  const x = dedos.clone().normalize().multiplyScalar(s), y = palma.clone().negate(); y.addScaledVector(x, -y.dot(x)).normalize();
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, x.clone().cross(y)));
}

const numeros = (v, n) => Array.isArray(v) && v.length === n && v.every(Number.isFinite);
const maoBoa = (m) => m === null || (m && QUADRO[m.frame] && ['wrist', 'points', 'palm', 'pole'].every((c) => numeros(m[c], 3)) && ['Index', 'Middle', 'Ring', 'Little', 'Thumb'].every((d) => Array.isArray(m.fingers?.[d]) && m.fingers[d].every(Number.isFinite)));

/**
 * Reads a `move` from the brain (companion/PROTOCOL.md, "Free body") and returns the script that `criarCorpoLivre` plays, or `undefined` if it came in wrong.
 * A channel a key does not mention keeps its previous value.
 */
export function lerMovimento(m) {
  const { keys, seconds } = m, largura = { torso: 3, look: 3, hips: 3, shoulders: 2 };
  if (!(seconds > 0 && seconds <= SEGUNDOS) || !Array.isArray(keys) || !keys.length || keys.length > CHAVES) return undefined;
  if (keys.some((k, i) => !(k?.at >= 0) || (i && k.at <= keys[i - 1].at) || Object.entries(largura).some(([c, n]) => k[c] !== undefined && !numeros(k[c], n)) || LADOS.some(([lado]) => k[lado] !== undefined && !maoBoa(k[lado])))) return undefined;
  const canais = {}, maos = {};
  for (const [canal, n] of Object.entries(largura)) {
    if (!keys.some((k) => k[canal])) continue;
    let antes = Array(n).fill(0); const lista = keys.map((k) => { antes = k[canal] ?? antes; return [k.at, ...antes]; }); if (keys[0].at > 0) lista.unshift([0, ...Array(n).fill(0)]); canais[canal] = curva(lista);
  }
  for (const [lado, s] of LADOS) {
    if (!keys.some((k) => k[lado]) && m.aim?.hand !== lado) continue;
    let antes = null; const lista = keys.map((k) => { antes = k[lado] === undefined ? antes : k[lado]; return [k.at, antes]; }); if (keys[0].at > 0) lista.unshift([0, null]);
    if (m.aim?.hand === lado && !lista.some(([, a]) => a)) lista.forEach((k, i) => { if (i) k[1] = { frame: 'chest', wrist: [0.2, 0.05, 0.3], points: [0, 0, 1], palm: [0, -1, 0], pole: [0.7, -1, -0.2], fingers: DEDO }; });
    // Before the hand enters and after it leaves, the nearest target applies: only the weight changes.
    const cheia = lista.map(([t, a], i) => [t, a ?? lista.slice(i).find((k) => k[1])?.[1] ?? lista.slice(0, i).findLast((k) => k[1])[1]]), giros = cheia.map(([, a]) => giroDaMao(s, new Vector3(a.points[0] * s, a.points[1], a.points[2]), new Vector3(a.palm[0] * s, a.palm[1], a.palm[2])));
    giros.forEach((q, i) => { if (i && q.dot(giros[i - 1]) < 0) q.set(-q.x, -q.y, -q.z, -q.w); });
    maos[lado] = { s, chaves: cheia, entra: curva(lista.map(([t, a]) => [t, a ? 1 : 0])), pulso: curva(cheia.map(([t, a]) => [t, ...a.wrist])), giro: curva(cheia.map(([t], i) => [t, ...giros[i].toArray()])), cotovelo: curva(cheia.map(([t, a]) => [t, ...a.pole])), estica: curva(cheia.map(([t, a]) => [t, a.estica ?? 0.93])), rolo: 0 };
  }
  const pontas = keys.flatMap((k) => LADOS.flatMap(([lado]) => (k[lado] ? [[k[lado].wrist, v3(k[lado].points).normalize(), k[lado].frame]] : []))), mira = m.aim && maos[m.aim.hand] ? m.aim.hand : undefined;
  const vira = max(...keys.map((k) => abs((k.torso?.[1] ?? 0) + (k.look?.[1] ?? 0))));
  return {
    canais, maos, mira, segundos: seconds,
    /** When the first hand reaches the place, in seconds; 0 if the hands do not enter. */
    chega: min(...Object.values(maos).map(({ entra, chaves }) => chaves.find(([t]) => entra(t)[0] === 1)[0]), Infinity) % Infinity || 0,
    ficha: { in: limite(m.in ?? 0.3, 0.1, 1), out: limite(m.out ?? 0.45, 0.1, 1.5), reach: [max(mira ? 0.05 : -0.2, ...pontas.map(([p, d, f]) => p[1] - ABAIXO[f] + d.y * 0.16)), max(mira ? 0.45 : 0.17, ...pontas.map(([p, d]) => abs(p[0] + d.x * 0.16)))], arms: LADOS.some(([l]) => maos[l]), turns: vira > 24, loop: m.loop === true, ...(m.face && { face: m.face }), ...(m.eyes && { eyes: m.eyes }), ...(m.mouth && { mouth: m.mouth }), props: m.props ?? [], fx: m.fx ?? [] },
  };
}

/** Show something on the page: the whole body goes along, to the side of `x`, `y` (from -1 to 1 from her). */
export function roteiroDeMostrar(how, x, y) {
  const lado = x >= 0 ? 'left' : 'right', s = sign(x) || 1, k = min(1, abs(x) + 0.25) * s, mao = (estica) => ({ frame: 'chest', wrist: [0.2, 0.05, 0.3], points: [0, 0, 1], palm: [0, -1, 0], pole: [0.7, -1, -0.25], fingers: DEDO, estica });
  const antes = { at: 0.18, torso: [2, -4 * k, 0], look: [3, -3 * k, 0], hips: [0, -0.7, 0] }, corpo = (at, f = 1, mais = {}) => ({ at, torso: [2 - 3 * y, 12 * k * f, -2 * k], look: [-9 * y, 11 * k * f, 3 * k], hips: [1.2 * k, -0.2, 0.6], ...mais });
  if (how === 'look') return lerMovimento({ seconds: 2.2, keys: [antes, corpo(0.6), corpo(1.7, 0.8)] });
  if (how === 'peek') return lerMovimento({ seconds: 2.8, face: 'surprised', keys: [antes, { at: 0.6, torso: [9, 8 * k, -9 * k], look: [-6 - 6 * y, 9 * k, -12 * k], hips: [3 * k, -0.8, 0.5] }, { at: 1.3, torso: [10, 9 * k, -10 * k], look: [-6 - 6 * y, 12 * k, -9 * k], hips: [3.2 * k, -0.9, 0.5] }, { at: 2.2, torso: [9, 7 * k, -8 * k], look: [-4 - 6 * y, 5 * k, -11 * k], hips: [2.8 * k, -0.8, 0.5] }] });
  const toque = how === 'touch' ? [[0.95, 0.84], [1.12, 0.97], [1.4, 0.86], [1.57, 0.97]] : [[0.85, 0.92]];
  return lerMovimento({ seconds: 3, aim: { hand: lado }, keys: [antes, corpo(0.62, 1.12, { [lado]: mao(0.96) }), ...toque.map(([at, e]) => corpo(at, 1, { [lado]: mao(e) })), corpo(2.4, 0.7, { [lado]: mao(0.92) })] });
}

/**
 * Plays the scripts over what the body already does: adds the rotation of the trunk, head and hips, and takes the hands to the targets.
 * `osso(name)` returns the normalized bone; `guardar(bone)` remembers its rotation, to be undone on the next frame.
 */
export function criarCorpoLivre({ osso, guardar }) {
  const p = new Vector3(), q = new Quaternion(), soma = new Quaternion(); let quadril;
  const somar = (nome, x, y, z, peso) => { const o = osso(nome); if (!o) return; guardar(o); o.quaternion.premultiply(soma.identity().slerp(graus(x, y, z), peso)); };
  const quadro = (nome) => { const o = osso(QUADRO[nome]) ?? osso('chest'); o.updateWorldMatrix(true, false); return { p: o.getWorldPosition(new Vector3()), q: o.getWorldQuaternion(new Quaternion()) }; };

  /** Takes the hand to the target with two bones, the elbow to `polo`; `exato` stops at the target instead of just pointing, and what is out of reach is brought closer. */
  function braco(lado, mao, t, peso, alvo, exato) {
    const { s } = mao, ossos = ['UpperArm', 'LowerArm', 'Hand'].map((o) => osso(lado + o)), [cima, baixo, ponta] = ossos, a = baixo.position.length(), b = ponta.position.length();
    cima.updateWorldMatrix(true, true); const ombro = cima.getWorldPosition(new Vector3()), raiz = cima.parent.getWorldQuaternion(new Quaternion());
    const lista = mao.chaves; let j = 0; while (j < lista.length - 1 && lista[j + 1][0] <= t) j += 1;
    const de = quadro(lista[j][1].frame), seguinte = lista[j + 1];
    if (seguinte && seguinte[1].frame !== lista[j][1].frame) { const ate = quadro(seguinte[1].frame), k = macio((t - lista[j][0]) / (seguinte[0] - lista[j][0])); de.p.lerp(ate.p, k); de.q.slerp(ate.q, k); }
    const nele = ([x, y, z]) => new Vector3(x * s, y, z).applyQuaternion(de.q);
    let pulso = nele(mao.pulso(t)).add(de.p), giro = q.set(...mao.giro(t - 0.05)).normalize().premultiply(de.q).clone(); const polo = nele(mao.cotovelo(t));
    if (alvo) { const rumo = alvo.clone().sub(ombro), falta = rumo.length(), vai = (a + b) * mao.estica(t)[0]; rumo.divideScalar(falta); pulso = ombro.clone().addScaledVector(rumo, exato ? min(vai, falta) : vai); giro = giroDaMao(s, rumo, new Vector3(-0.35 * s, -1, 0.1)); }

    const rumo = pulso.sub(ombro), todo = (a + b) * 0.999; let d = max(abs(a - b) + 0.01, rumo.length()); if (d > todo * 0.97) d = todo * (0.97 + 0.03 * (1 - exp(-(d / todo - 0.97) / 0.03)));
    rumo.normalize(); const fora = polo.addScaledVector(rumo, -polo.dot(rumo)).normalize(), c = limite((a * a + d * d - b * b) / (2 * a * d), -1, 1);
    const cotovelo = rumo.clone().multiplyScalar(a * c).addScaledVector(fora, a * sqrt(1 - c * c)), eixo = fora.clone().cross(rumo).multiplyScalar(-s).normalize();
    const base = (ao, solto) => { const r = solto.position.clone().addScaledVector(Y, -solto.position.y).normalize(); return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(ao, eixo, ao.clone().cross(eixo)).multiply(new Matrix4().makeBasis(r, Y, r.clone().cross(Y)).transpose())); };
    const q1 = base(cotovelo.clone().normalize(), baixo), q2 = base(rumo.multiplyScalar(d).sub(cotovelo).normalize(), ponta);

    // The hand's rotation around the arm goes partly to the forearm; what is left bends the wrist.
    const local = q2.clone().invert().multiply(giro); let volta = 2 * atan2(local.x, local.w); volta -= 2 * PI * round((volta - mao.rolo) / (2 * PI)); mao.rolo = volta;
    const dobra = local.multiply(q.setFromAxisAngle(X, -volta)).clone(); if (dobra.w < 0) dobra.set(-dobra.x, -dobra.y, -dobra.z, -dobra.w);
    const quanto = 2 * acos(min(1, dobra.w)) / GRAU; if (quanto > DOBRA) dobra.copy(new Quaternion().slerp(dobra, DOBRA / quanto));
    const total = limite(volta, -TORCE / NO_ANTEBRACO * GRAU, TORCE / NO_ANTEBRACO * GRAU), parte = new Quaternion().setFromAxisAngle(X, total * NO_ANTEBRACO), fim = parte.clone().invert().multiply(dobra).multiply(new Quaternion().setFromAxisAngle(X, total));
    const metas = [raiz.invert().multiply(q1), q1.clone().invert().multiply(q2).multiply(parte), fim];
    ossos.forEach((o, i) => { guardar(o); o.quaternion.slerp(metas[i], peso * mao.entra(t - i * ELO)[0]); });
    dedos(lado, mao, t, peso * mao.entra(t - 2 * ELO)[0]);
  }
  /** Each finger changes shape a little after the other, from the little finger to the index. */
  function dedos(lado, { s, chaves }, t, peso) {
    for (const [dedo, tarde] of Object.entries(ATRASO)) (dedo === 'Thumb' ? ['Metacarpal', 'Proximal', 'Distal'] : ['Proximal', 'Intermediate', 'Distal']).forEach((junta, i) => {
      const o = osso(lado + dedo + junta); if (!o) return;
      const tj = t - tarde - i * 0.02, graus_ = (f) => { const v = f[dedo][i] ?? 0; return dedo === 'Thumb' ? (i ? [0, s * v, -s * v * 0.25] : [f.Thumb[3] ?? v * 0.35, s * v * 0.6, -s * max(0, v) * 0.4]) : [0, i ? 0 : -s * ABRE[dedo] * (f.spread ?? 0), -s * v]; };
      q.copy(graus(...graus_(chaves[0][1].fingers)));
      for (let k = 1; k < chaves.length; k += 1) { const passo = min(0.35, chaves[k][0] - chaves[k - 1][0]); if (tj > chaves[k][0] - passo) q.slerp(graus(...graus_(chaves[k][1].fingers)), macio((tj - chaves[k][0] + passo) / passo)); }
      guardar(o); o.quaternion.slerp(q, peso);
    });
  }

  return {
    /** Removes from the hips what the previous frame added. */
    desfazer() { if (quadril) { quadril.o.position.copy(quadril.antes); quadril = undefined; } },
    /** `cenas`: the scripts in scene, with `livre`, `tempo` and `peso`. Comes before the look and the breathing, which add on top. */
    tronco(cenas) {
      for (const { livre: { canais, maos }, tempo: t, peso } of cenas) {
        for (const [canal, ossos] of Object.entries(PARTES)) if (canais[canal]) for (const [nome, parte, tarde] of ossos) { const [x, y, z] = canais[canal](t - tarde); somar(nome, x * parte, y * parte, z * parte, peso); }
        if (canais.hips) { const o = osso('hips'), [x, y, z] = canais.hips(t); quadril ??= { o, antes: o.position.clone() }; o.position.add(p.set(x, y, z).multiplyScalar(peso / 100)); }
        const ombros = canais.shoulders?.(t - 0.04) ?? [0, 0];
        for (const [i, [lado, s]] of LADOS.entries()) {
          // A hand that rises carries the shoulder along.
          const mao = maos[lado], sobe = mao && mao.chaves[0][1].frame !== 'hips' ? limite((mao.pulso(t)[1] + 0.12) / 0.45) * mao.entra(t)[0] : 0, z = s * (ombros[i] + sobe * 13);
          if (z) somar(`${lado}Shoulder`, 0, 0, z, peso); if (sobe) somar('spine', 0, 0, s * sobe * 1.6, peso);
        }
      }
    },
    /** The hands come last, because the targets move with the head and chest. `alvo` is the world point the `mira` hand points at. */
    bracos(cenas) {
      for (const { livre: { maos, mira, alvo, exato }, tempo, peso } of cenas) for (const [lado] of LADOS) {
        const mao = maos[lado]; if (!mao || peso < 0.001) continue;
        const t = tempo - (lado === 'right' && maos.left ? OUTRA : 0); if (mao.entra(t)[0] > 0) braco(lado, mao, t, peso, mira === lado ? alvo?.() : undefined, exato);
      }
    },
    /** How much the script occupies this side's hand, from 0 to 1. */
    ocupa: ({ livre: { maos }, tempo, peso }, lado) => (maos[lado] ? peso * maos[lado].entra(tempo)[0] : 0),
  };
}
