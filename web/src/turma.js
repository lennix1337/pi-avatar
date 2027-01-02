import { BufferGeometry, Color, DynamicDrawUsage, Float32BufferAttribute, Points, ShaderMaterial, Vector3 } from 'three';

const { sin, cos, exp, min, max, hypot, PI, abs, floor } = Math, CABEM = 6, RASTRO = 3, TAMANHO = 0.03, FOLGA = 3.4;
/** The farewell, in seconds, to the beat of the `crew_light` gesture: the return, to her hands, the light in the heart, and the exit. */
const VOLTA = 1.5, ENTREGA = 3, PARTE = 4.1, SAI = 0.9;
/** When, in `crew_hand`, the light leaves her hands, and how much the next one takes longer. */
const DADO = 1.3, SEGUINTE = 0.25;
const ESTADOS = ['working', 'waiting', 'done', 'sleeping'];
/** Places around her, in meters, from the head base: away from the face and the hands. */
const LUGARES = [[-0.3, -0.02, 0.05], [0.31, -0.06, 0.05], [0.36, -0.22, 0.08], [-0.35, -0.2, 0.08], [-0.31, -0.37, 0.12], [0.32, -0.4, 0.12]];
const VERTICE = `
attribute vec3 cor; attribute vec4 dados, gesto; uniform float escala; varying vec3 tinta; varying vec4 d, g;
void main() { tinta = cor; d = dados; g = gesto; vec4 q = viewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * q; gl_PointSize = d.y < .01 ? 0. : ${FOLGA.toFixed(1)} * d.x * escala / -q.z; }`;
// d: size, light, ornament (-1: just a light point), tilt; g: eyes (0 open, 1 happy, 2 closed), ring, look x and y.
const PONTO = `
varying vec3 tinta; varying vec4 d, g; uniform float t;
float oval(vec2 p, vec2 r) { return (length(p / r) - 1.) * min(r.x, r.y); }
float pena(vec2 p, vec2 a, vec2 b, float w) { vec2 e = b - a, q = p - a; float l = length(e), u = dot(q, e) / (l * l), v = abs(q.x * e.y - q.y * e.x) / l; return v - w * sqrt(max(0., 1. - pow(abs(u * 2. - 1.), 2.2))) + max(0., abs(u - .5) - .5) * l; }
float enfeite(vec2 p, float qual, float cai) {
  vec2 m = vec2(abs(p.x), p.y); float s = sin(t * 2. + d.x * 900.);
  if (qual < .5) return pena(m, vec2(.3, .7), vec2(.55 + cai * .5, 2.05 - cai * .8), .26);
  if (qual < 1.5) return oval(m - vec2(.7, .82), vec2(.4));
  if (qual < 2.5) { vec2 q = p - vec2(0., 1.5); float a = atan(q.x, q.y), k = abs(fract(a / 1.2566 + .5) - .5); return length(q) - mix(.66, .27, k * 2.); }
  if (qual < 3.5) return min(max(pena(p, vec2(-.1, .5), vec2(.95 + .08 * s, 1.5), .62), .45 - p.y), oval(p - vec2(.95 + .08 * s, 1.45), vec2(.24)));
  if (qual < 4.5) return min(pena(m, vec2(.45, .65), vec2(1.05, 1.2), .2), pena(m, vec2(.98, 1.), vec2(.8, 1.85), .18));
  if (qual < 5.5) return min(pena(p, vec2(0., .8), vec2(.08 * s, 1.55), .09), min(pena(p, vec2(0., 1.4), vec2(-.85, 1.95 - cai), .27), pena(p, vec2(0., 1.4), vec2(.8, 2.05 - cai), .23)));
  if (qual < 6.5) return abs(oval(p - vec2(0., 1.5 + .06 * s), vec2(.72, .24))) - .06;
  if (qual < 7.5) return min(pena(p, vec2(0., .6), vec2(.1 * s, 2.05 + .15 * s - cai), .38), pena(m, vec2(.42, .6), vec2(.62, 1.5 - cai * .5), .26));
  if (qual < 8.5) return min(pena(m, vec2(.45, .5), vec2(.85, 1.45), .3), min(pena(p, vec2(.62, 1.), vec2(0., 1.25), .27), pena(p, vec2(.62, 1.), vec2(1.24, 1.25), .27)));
  return min(pena(m, vec2(.3, .8), vec2(.75, 1.7 - cai), .08), oval(m - vec2(.75, 1.7 - cai), vec2(.23)));
}
void main() {
  vec2 p = (gl_PointCoord * 2. - 1.) * vec2(${FOLGA.toFixed(1)}, -${FOLGA.toFixed(1)}); float r = length(p), fio = fwidth(p.x) * .8;
  if (d.z < -.5) { float a = exp(-r * r * 1.1) * d.y; gl_FragColor = vec4(mix(tinta, vec3(1.), exp(-r * r * 5.) * .7) * a, a); return; }
  vec3 cor = tinta; float a = exp(-r * r * .55) * .42;
  if (g.y > 0.) a = max(a, smoothstep(.13, .0, abs(r - 1.4 - 1.7 * g.y)) * .8 * (1. - g.y) * smoothstep(0., .15, g.y));
  vec2 q = mat2(cos(d.w), sin(d.w), -sin(d.w), cos(d.w)) * p, m = vec2(abs(q.x), q.y); float dorme = step(1.5, g.x);
  float asa = min(pena(m, vec2(.6, .05), vec2(2.1, .75 + .35 * sin(t * 12.)), .26), pena(m, vec2(.6, -.05), vec2(1.7, -.5 + .2 * sin(t * 12.)), .2)) + dorme * 9.;
  float na = smoothstep(fio, -fio, asa) * .85; cor = mix(cor, mix(tinta, vec3(.86, .96, 1.), .7), na); a = max(a, na);
  float no = smoothstep(fio, -fio, enfeite(q, d.z, dorme * .5)); cor = mix(cor, tinta, no); a = max(a, no);
  float gota = q.y < 0. ? length(vec2(q.x / (1. + .24 * q.y * step(-1.5, q.y)), q.y * .74)) : length(q), corpo = smoothstep(1. + fio, 1. - fio, gota);
  cor = mix(cor, mix(mix(vec3(1.), mix(vec3(.82, .95, 1.), tinta, .4), smoothstep(0., .62, gota)), tinta, smoothstep(.55, 1., gota)), corpo); a = max(a, corpo);
  vec2 o = vec2(abs(q.x - .22 * g.z) - .33, q.y - .05 - .15 * g.w), f = vec2(abs(o.x), o.y); float olho = g.x < .5 ? oval(o, vec2(.15, .25)) : g.x < 1.5 ? abs(f.y - .12 + f.x * 1.1) - .07 + step(.2, f.x) : abs(f.y + .08 - f.x * .5) - .05 + step(.2, f.x);
  cor = mix(cor, vec3(.02, .05, .2), smoothstep(fio, -fio, olho) * corpo); cor = mix(cor, vec3(1.), smoothstep(fio, -fio, oval(o - vec2(.05, .1), vec2(.06))) * corpo * step(g.x, .5));
  a = min(1., a) * d.y; gl_FragColor = vec4(cor * a, a);
}`;

/** The start of what he reads when pointing at one of them. */
const frase = (q) => ({ sleeping: `${q.name}: descansando`, done: `${q.name}: terminou`, waiting: `${q.name} espera você: ${q.task}`, working: `${q.name}: ${q.task}` })[q.state];

/**
 * The crew around her (`crew`, in PROTOCOL.md): the same spirits as the pet, smaller, with the same color and the same ornament for each name.
 * Everything fits in a single drawing; with no one working, there is nothing to move or draw. `cabeca()` is the height of the head base, in meters.
 */
export function criarTurma({ grupo, osso, camera, altura, cabeca, gesto }) {
  let todos = [], sobra = 0, sabida = false, relogio = 0, apontado, pontos;
  const lugar = new Vector3(), alvo = new Vector3(), outro = new Vector3(), VERTICES = CABEM * (RASTRO + 2);
  function criar() {
    const g = new BufferGeometry(); for (const [nome, n] of [['position', 3], ['cor', 3], ['dados', 4], ['gesto', 4]]) g.setAttribute(nome, new Float32BufferAttribute(new Float32Array(VERTICES * n), n).setUsage(DynamicDrawUsage));
    pontos = Object.assign(new Points(g, new ShaderMaterial({ uniforms: { escala: { value: 1 }, t: { value: 0 } }, vertexShader: VERTICE, fragmentShader: PONTO, transparent: true, depthWrite: false, premultipliedAlpha: true })), { frustumCulled: false, renderOrder: 54 }); grupo.add(pontos);
  }
  const onde = (nome) => osso(nome)?.getWorldPosition(outro), maos = () => { const e = onde('leftHand')?.clone(), d = onde('rightHand'); return e && d ? e.add(d).multiplyScalar(0.5).add({ x: 0, y: 0.05, z: 0.04 }) : alvo.set(0, cabeca() - 0.3, 0.25).clone(); };
  const peito = () => (onde('upperChest') ?? onde('chest') ?? outro.set(0, cabeca() - 0.15, 0)).clone().add({ x: 0, y: 0.02, z: 0.16 });
  /** Each ornament has its own way of flying. */
  function voo(e) {
    const t = e.t + e.proprio * 40, k = e.quem.look;
    return k === 0 ? [0.03 * sin(t * 2.5), 0.05 * abs(sin(t * 2.5)) - 0.02] : k === 1 ? [0.01 * sin(t * 0.6), 0.025 * sin(t * 1.15)] : k === 3 ? [0.055 * sin(0.75 * sin(t * 1.25)), 0.055 * (1 - cos(0.75 * sin(t * 1.25)))] : k === 6 ? [0.035 * cos(t * 0.75), 0.035 * sin(t * 0.75)]
      : k === 7 ? [0.018 * sin(t * 3.1), 0.03 * sin(t * 1.9) + 0.009 * sin(t * 6.1)] : k === 9 ? [0.055 * sin(t * 1.1), 0.03 * sin(t * 2.2)] : [0.05 * sin(t * (0.6 + 0.05 * k)), 0.022 * sin(t * 1.4 + k)];
  }
  /** Where it goes and with what will; zero will is to stay stuck to her. */
  function rumo(e, ordem) {
    const [x, y, z] = LUGARES[e.lugar % CABEM], s = x < 0 ? -1 : 1, casa = alvo.set(x, cabeca() + y, z);
    if (e.fim >= 0) return [casa.add({ x: s * 0.08, y: 0.22, z: -0.05 }), 3.4];
    if (e.quem.state === 'done') {
      if (e.neste < VOLTA) { const p = min(1, e.neste / VOLTA), a = 4 * PI * p * p * (3 - 2 * p); return [casa.add({ x: s * 0.07 * sin(a), y: 0.07 - 0.07 * cos(a), z: 0.05 }), 14]; }
      return e.neste < ENTREGA ? [casa.copy(maos()).add({ x: s * 0.02, y: 0.03, z: 0.02 }), 5.5] : [casa.copy(peito()).add({ x: s * 0.08, y: 0, z: 0.05 }), 6];
    }
    if (e.quem.state === 'waiting') return [casa.set(s * 0.2, cabeca() - 0.12 + 0.012 * sin(relogio * 1.7), 0.3), 5];
    if (e.quem.state === 'sleeping' && ordem < 2) { const o = onde(ordem ? 'rightUpperArm' : 'leftUpperArm'); if (o) return [casa.copy(o).add({ x: ordem ? -0.045 : 0.045, y: 0.045, z: 0.11 }), 0]; }
    if (e.quem.state === 'sleeping') return [casa, 2.5];
    const [dx, dy] = voo(e); return [casa.add({ x: dx, y: dy, z: 0 }), 4 + 2 * e.proprio];
  }
  return {
    contar(espiritos) {
      const primeira = !sabida; sabida = true; const vivo = (id) => todos.find((e) => e.quem.id === id && e.fim < 0), peso = { waiting: 0, done: 1, working: 2, sleeping: 3 };
      const cabem = espiritos.filter((q) => ESTADOS.includes(q.state) && (q.state !== 'done' || vivo(q.id))).sort((a, b) => peso[a.state] - peso[b.state] || !vivo(a.id) - !vivo(b.id)); sobra = max(0, cabem.length - CABEM); cabem.length = min(CABEM, cabem.length);
      for (const e of todos) if (e.fim < 0 && !cabem.some((q) => q.id === e.quem.id)) e.fim = 0;
      let novos = 0, acabou = false;
      for (const q of cabem) {
        const e = vivo(q.id); if (e) { if (e.quem.state !== q.state) { e.neste = 0; acabou ||= q.state === 'done'; } e.quem = q; continue; }
        const comeca = !primeira && q.state === 'working', soma = [...q.id].reduce((h, c) => (h * 31 + c.codePointAt(0)) % 9973, 7); let casa = 0; while (todos.some((o) => o.fim < 0 && o.lugar === casa)) casa += 1;
        todos.push({ quem: { look: soma % 10, ...q }, cor: new Color(q.color).convertLinearToSRGB(), lugar: casa, proprio: soma / 9973, dela: comeca, t: comeca ? -DADO - SEGUINTE * novos : -0.2 * todos.length, neste: 0, fim: -1, em: null, v: new Vector3(), rastro: [], contente: 0 }); novos += comeca;
      }
      if (novos) gesto('crew_hand'); else if (acabou) gesto('crew_light');
      return Boolean(novos || acabou);
    },
    /** Nobody counts anymore. */
    perder() { sabida = false; sobra = 0; for (const e of todos) if (e.fim < 0) e.fim = 0; },
    /** A step of everything; `quieto`: he asked for less movement. */
    mover(dt, quieto) {
      if (!todos.length) { if (pontos) pontos.visible = false; return; }
      if (!pontos) criar(); pontos.visible = true; relogio += dt; todos = todos.filter((e) => e.fim < SAI);
      const { position, cor, dados, gesto: jeito } = pontos.geometry.attributes, { uniforms } = pontos.material; uniforms.escala.value = altura() / (2 * Math.tan((camera.fov * PI) / 360)); uniforms.t.value = quieto ? 0 : relogio;
      let i = 0, dormem = 0; const por = (p, c, d, g = [0, 0, 0, 0]) => { position.setXYZ(i, p.x, p.y, p.z); cor.setXYZ(i, c.r, c.g, c.b); dados.setXYZW(i, ...d); jeito.setXYZW(i, ...g); i += 1; };
      for (const e of todos) {
        e.t += dt; e.neste += dt; e.contente -= dt; if (e.quem.state === 'done' && e.neste > PARTE && e.fim < 0) e.fim = 0; if (e.fim >= 0) e.fim += dt;
        const dorme = e.quem.state === 'sleeping', [para, vontade] = rumo(e, dorme ? dormem++ : 0);
        if (e.t < 0 || !e.em) { e.em = (e.dela ? maos() : para.clone()); e.v.set(0, 0.3, 0.1); e.rastro = Array.from({ length: RASTRO }, () => e.em.clone()); if (e.t < 0) { const k = e.dela ? min(1, max(0, (e.t + 0.85) / 0.7)) : 0; if (k) por(e.em, e.cor, [TAMANHO * 0.9 * k, k, -1, 0]); continue; } }
        if (vontade === 0) e.em.lerp(para, 1 - exp(-dt * (3 + 9 * min(1, e.neste / 2)))); else if (apontado === e) e.v.multiplyScalar(exp(-dt * 9)); else e.v.addScaledVector(lugar.copy(para).sub(e.em), vontade * vontade * dt).addScaledVector(e.v, -min(0.9, 1.55 * vontade * dt));
        if (vontade) e.em.addScaledVector(e.v, dt);
        const rapido = hypot(e.v.x, e.v.y), suave = (x) => { const p = min(1, max(0, x)); return p * p * (3 - 2 * p); }, aqui = suave(e.t / 0.35) * (1 - suave((e.fim - 0.45) / 0.3)), espera = e.quem.state === 'waiting', feliz = e.quem.state === 'done' || e.contente > 0;
        if (!dorme) e.rastro.forEach((r, n) => { r.lerp(n ? e.rastro[n - 1] : e.em, 1 - exp(-dt * 14)); por(r, e.cor, [TAMANHO * (0.62 - 0.14 * n), min(0.55, rapido * 1.3) * aqui, -1, 0]); });
        // What he does: a spark spins around whoever works, and the light of whoever finishes goes to her heart.
        if (e.quem.state === 'working' && e.fim < 0) { const a = relogio * 2.1 + e.proprio * 9, pulsa = 0.6 + 0.4 * sin(relogio * 7 + e.proprio * 20); por(lugar.set(cos(a) * TAMANHO * 2.1, sin(a) * TAMANHO * 0.9, sin(a) * TAMANHO).add(e.em), e.cor, [TAMANHO * 0.34, pulsa * aqui, -1, 0]); }
        if (e.quem.state === 'done' && e.fim < 0) { const vai = suave((e.neste - ENTREGA) / 0.55), k = 1 - suave((e.neste - ENTREGA - 0.5) / 0.3); por(lugar.copy(e.em).add({ x: 0, y: TAMANHO * 1.6, z: 0.01 }).lerp(peito(), vai), QUENTE, [TAMANHO * 0.8 * k, k, -1, 0]); }
        const mira = dorme || espera || apontado === e ? [0, 0] : [max(-1, min(1, -e.em.x * 3)), max(-1, min(1, (cabeca() - e.em.y) * 3))];
        por(e.em, e.cor, [TAMANHO * aqui * (espera ? 1.18 + 0.09 * sin(relogio * 2.6) : dorme ? 0.88 : 1) * (apontado === e ? 1.18 : 1), Math.sqrt(aqui) * (dorme ? 0.85 : 1), e.quem.look, max(-0.6, min(0.6, -e.v.x * 1.2)) + 0.1 * sin(relogio * 2.1 + e.proprio * 20)], [dorme && e.neste > 1.2 ? 2 : feliz || floor(e.t * (0.31 + 0.1 * e.proprio) * 4) % 4 === 0 ? 1 : 0, espera ? (relogio * 0.42 + e.proprio) % 1 : 0, ...mira]);
      }
      pontos.geometry.setDrawRange(0, i); for (const a of [position, cor, dados, jeito]) a.needsUpdate = true;
    },
    /** Who is at this point of her screen (from -1 to 1): the phrase, the color and the place, or nothing. */
    apontar(x, y) {
      let perto = 1; apontado = undefined;
      for (const e of todos) { if (!e.em || e.t < 0 || e.fim >= 0) continue; lugar.copy(e.em).project(camera); const raio = (TAMANHO * 1.8) / ((camera.position.z - e.em.z) * Math.tan((camera.fov * PI) / 360)), longe = hypot((lugar.x - x) * camera.aspect, lugar.y - y) / raio; if (longe < perto) { perto = longe; apontado = e; } }
      if (!apontado) return undefined;
      lugar.copy(apontado.em).project(camera); return { id: apontado.quem.id, texto: frase(apontado.quem) + (sobra ? ` · e mais ${sobra}` : ''), cor: apontado.quem.color, x: lugar.x, y: lugar.y };
    },
    /** Read-only list of the spirits active on her screen, for keyboard navigation. */
    listar() {
      const lista = [];
      for (const e of todos) {
        if (!e.em || e.t < 0 || e.fim >= 0) continue;
        lugar.copy(e.em).project(camera);
        lista.push({ tipo: 'espirito', id: e.quem.id, texto: frase(e.quem) + (sobra ? ` · e mais ${sobra}` : ''), cor: e.quem.color, x: lugar.x, y: lugar.y });
      }
      return lista;
    },
    focar(id) { apontado = id ? todos.find((e) => e.quem.id === id && e.fim < 0) : undefined; },
    tocar(id) { const alvo = id ? todos.find((e) => e.quem.id === id && e.fim < 0) : apontado; if (alvo) alvo.contente = 1.2; return alvo?.quem.id; },
  };
}
const QUENTE = new Color('#ffd98a').convertLinearToSRGB();
