import { BufferGeometry, Float32BufferAttribute, Points, Quaternion, ShaderMaterial, Vector3 } from 'three';

const TIPOS = ['swirl', 'dust', 'snow', 'breath', 'spirits', 'frost'], MUITOS = 160;
const VERTICE = `
attribute vec4 sorte; uniform float t, dura, tipo, largo, quantos, escala, forca; uniform vec3 rumo, onde; varying float luz, forma;
void main() {
  vec4 s = sorte; vec3 p = vec3(0.); float vida = clamp(t / dura, 0., 1.), entra = smoothstep(0., .4, t) * smoothstep(0., .5, dura - t), grao = .008, giro = s.x * 6.2832; luz = entra; forma = 1.;
  if (tipo < .5) { giro += t * (1.1 + s.y * 1.4); float r = largo * (.35 + .65 * s.z); p = vec3(cos(giro) * r, largo * (s.w - .5) * 1.5 + .012 * sin(t * 2. + giro), sin(giro) * r); grao = .014 + .02 * s.w; luz *= .6 + .4 * sin(t * 5. + s.y * 40.); }
  else if (tipo < 1.5) { float alto = s.y * 2. - 1., r = largo * (.25 + .75 * s.z) * (1. - exp(-t * 3.4)); p = vec3(cos(giro) * sqrt(1. - alto * alto), alto * .8 + .2, sin(giro) * sqrt(1. - alto * alto) * .6) * r; p.y -= .1 * t * t * (.5 + s.w); p.x += .02 * sin(t * 3. + s.w * 30.); grao = (.016 + .034 * s.w * s.w) * (1. - .5 * vida); if (s.x > .5) { forma = .5; grao *= 2.4; } luz = 1.3 * pow(1. - vida, 1.2) * smoothstep(0., .06, t) * (.55 + .45 * sin(t * 14. + s.x * 60.)); }
  else if (tipo < 2.5) { float cai = fract(s.y + t * (.13 + .1 * s.w)); p = vec3((s.x * 2. - 1.) * largo + .035 * sin(t * 1.3 + s.z * 20.), .55 - 1.15 * cai, (s.z - .45) * .75); grao = .017 + .034 * s.w * s.w; luz *= smoothstep(0., .1, cai) * smoothstep(1., .8, cai) * .95; }
  else if (tipo < 3.5) { float dela = s.x * max(.3, dura - 1.3), v = (t - dela) / 1.25; p = rumo * largo * v * (.6 + .4 * s.y) + vec3(cos(s.z * 6.28), sin(s.z * 6.28) * .7 + .25 * v, 0.) * largo * .3 * v * s.w; grao = .05 + .17 * v; luz = v < 0. || v > 1. ? 0. : sin(3.1416 * sqrt(v)) * .34; forma = .0; if (s.w > .72) { grao = .022; luz *= 2.6; forma = 1.; } }
  else if (tipo < 4.5) { giro += t * (.25 + .3 * s.y) * (s.z > .5 ? 1. : -1.); float r = largo * (.55 + .45 * s.w); p = vec3(cos(giro) * r, largo * .55 * sin(t * (.4 + .3 * s.z) + s.y * 20.), sin(giro) * r * .55); grao = .085 + .05 * s.y; luz *= .75 + .25 * sin(t * 2.2 + s.x * 30.); forma = .5; }
  else { p = vec3(sin(giro) * .02, cos(giro) * largo, sin(giro) * largo); grao = .024; luz *= pow(max(0., sin(t * (.7 + s.y) + s.z * 30.)), 6.); }
  luz *= forca; vec4 q = viewMatrix * vec4(p + onde + position, 1.); gl_Position = projectionMatrix * q;
  gl_PointSize = float(gl_VertexID) >= quantos || luz < .004 ? 0. : max(1.5, grao * escala / -q.z);
}`;
const PONTO = `
varying float luz, forma;
void main() {
  vec2 p = gl_PointCoord * 2. - 1.; float r = length(p), a;
  if (forma < .25) a = pow(max(0., 1. - r), 1.6);
  else if (forma < .75) a = exp(-r * r * 60.) * 1.4 + .45 * exp(-r * 3.6) * smoothstep(1., .6, r);
  else { float g = abs(fract(atan(p.y, p.x) / 1.0472 + .5) - .5) * 1.0472; a = smoothstep(1., .75, r) * (exp(-g * g * r * r * 90.) * .9 + exp(-r * r * 26.)); }
  a = min(1., a) * luz; gl_FragColor = vec4(mix(vec3(.62, .87, 1.), vec3(1.), a) * a, a);
}`;

/**
 * As nuvens de luz da magia de gelo (`fx` no index.json): flocos, pó, neve, sopro, espíritos e geada.
 * A conta de cada ponto é feita na placa de vídeo, pelo tempo; sem magia em cena, nada é desenhado.
 */
export function criarMagia({ grupo, osso, camera, altura }) {
  const semente = Array.from({ length: MUITOS * 4 }, (_, i) => { const x = Math.sin((i + 1) * 78.233) * 43758.5453; return x - Math.floor(x); });
  const pontos = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(new Float32Array(MUITOS * 3), 3)).setAttribute('sorte', new Float32BufferAttribute(semente, 4));
  const nuvens = [], giro = new Quaternion(), lugar = new Vector3();
  const nova = () => {
    const uniforms = Object.fromEntries(['t', 'dura', 'tipo', 'largo', 'quantos', 'escala', 'forca'].map((n) => [n, { value: 0 }])); uniforms.rumo = { value: new Vector3() }; uniforms.onde = { value: new Vector3() };
    const material = new ShaderMaterial({ uniforms, vertexShader: VERTICE, fragmentShader: PONTO, transparent: true, depthWrite: false, premultipliedAlpha: true });
    const nuvem = Object.assign(new Points(pontos, material), { frustumCulled: false, renderOrder: 53 }); grupo.add(nuvem); nuvens.push(nuvem); return nuvem;
  };
  return {
    /** `cenas`: o que está em cena, com `ficha`, `tempo` e `peso`. */
    mostrar(cenas) {
      let usadas = 0; const escala = altura() / (2 * Math.tan((camera.fov * Math.PI) / 360));
      for (const { ficha, tempo, peso } of cenas) for (const { kind, bone, at: [x, y, z], from, until, count, size } of ficha.fx ?? []) {
        const dono = osso(bone); if (!dono || tempo <= from || tempo >= until || peso < 0.01) continue;
        const nuvem = nuvens[usadas] ?? nova(), { uniforms: u } = nuvem.material; usadas += 1; nuvem.visible = true;
        dono.getWorldQuaternion(giro); u.onde.value.copy(dono.getWorldPosition(lugar)).add(lugar.set(x, y, z).applyQuaternion(giro)); u.rumo.value.set(0, 0, 1).applyQuaternion(giro);
        Object.entries({ t: tempo - from, dura: until - from, tipo: TIPOS.indexOf(kind), largo: size, quantos: Math.min(count, MUITOS), escala, forca: peso }).forEach(([n, v]) => { u[n].value = v; });
      }
      for (let i = usadas; i < nuvens.length; i += 1) nuvens[i].visible = false;
    },
  };
}
