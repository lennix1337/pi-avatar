import { ACESFilmicToneMapping, AdditiveBlending, CanvasTexture, Color, DoubleSide, EdgesGeometry, Float32BufferAttribute, Group, HemisphereLight, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial, MeshStandardMaterial, NoToneMapping, PerspectiveCamera, PlaneGeometry, PointLight, Scene, ShaderMaterial, ShapeGeometry, Vector3 } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { caixa, idade, LEMBRANCAS, levar, peca } from './lembrancas.js';
import { CASA_DE_GELO } from './casagelo.js';
import { CASA_DE_SANGUE } from './casasangue.js';
import { ehNoite, forma, JANELA, LANTERNA, sorte } from './planta.js';

const { sin, cos, min, max, abs, floor } = Math, CASAS = { gelo: CASA_DE_GELO, sangue: CASA_DE_SANGUE }, PASSADAS = 14, CABEM = 12, tinta = new Color();
/** The height of the head base the room was drawn for, in meters: with another character, it rises or falls along. */
export const CABECA = 1.318;
/** The memory spots: `[x, y, z, giro]`; `fio` hangs on the window. The order is filling order, so few also look good. */
const LUGARES = {
  cima: [[0.475, 1.4495, -0.985, 0.1], [0.6, 1.4495, -0.99, -0.12], [0.355, 1.4495, -0.985, 0.16], [0.72, 1.4495, -0.985, -0.2]], meio: [[0.605, 1.1995, -0.985, -0.1], [0.48, 1.1995, -0.985, 0.12], [0.725, 1.1995, -0.985, -0.22]], baixo: [[0.64, 0.9595, -0.985, -0.08], [0.75, 0.9595, -0.985, -0.2]],
  peitoril: [[-0.685, 1.003, -0.93, 0.25], [-0.315, 1.003, -0.93, -0.1], [-0.5, 1.003, -0.93, 0]], fio: [[-0.63, 1.63, -0.915, 0.2], [-0.385, 1.585, -0.915, -0.2], [-0.555, 1.5, -0.915, 0.1]],
};
const PREFERE = { trofeu: ['cima', 'meio'], floco: ['fio', 'cima'], livro: ['meio', 'cima'], jogo: ['cima', 'meio'], quadro: ['meio', 'baixo'], planta: ['peitoril', 'baixo'], presente: ['baixo', 'peitoril'] }, GERAL = ['cima', 'meio', 'baixo', 'peitoril'];
/** It snows now and then: about six times a day, for forty minutes, always at the same hours that day. */
export const neva = (agora = new Date()) => sorte(floor(agora.getTime() / 2_400_000)) < 0.17;

/** Gives a place to each memory: what she already placed does not change when another arrives. */
function arrumar(itens, DELA) {
  const livres = Object.fromEntries(Object.entries(LUGARES).map(([n, l]) => [n, l.map((_, i) => i)])), quantos = {};
  const postos = itens.filter(({ kind }) => LEMBRANCAS[kind]).sort((a, b) => a.at - b.at).slice(-CABEM).map((item) => {
    const onde = [...PREFERE[item.kind], ...GERAL].find((n) => livres[n].length); if (!onde) return undefined;
    const [x, y, z, giro] = LUGARES[onde][livres[onde].shift()], n = quantos[item.kind] ?? 0; quantos[item.kind] = n + 1; return { ...item, onde, em: [x, y, z], giro, n };
  }).filter(Boolean);
  return { postos, dela: DELA.filter(([onde, i]) => livres[onde].includes(i)).map(([onde, i, fazer]) => ({ em: LUGARES[onde][i], fazer })), terceira: livres.baixo.length < 2 };
}
const TAMANHO = 1.12;
const pecasDe = ({ kind, n, at, onde, em, giro }) => levar(LEMBRANCAS[kind](n, idade(at), onde === 'fio'), { em, gira: [0, giro, 0], tamanho: TAMANHO });

/** `casa`: whose crystal it is; without it, ice. */
const materiais = (casa = CASA_DE_GELO) => ({
  fosco: () => new MeshStandardMaterial({ vertexColors: true, roughness: 0.82, side: DoubleSide }), gelo: () => new MeshStandardMaterial({ vertexColors: true, roughness: 0.22, emissive: casa.cristal, emissiveIntensity: 0.55 }),
  ouro: () => new MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.35, emissive: '#5c3208', emissiveIntensity: 0.4 }), luz: () => new MeshBasicMaterial({ vertexColors: true, side: DoubleSide }),
});
/** Joins the pieces into a handful of meshes, one per material. */
export function juntar(pecas, sombra = false, casa = CASA_DE_GELO) {
  const grupo = new Group();
  for (const [tipo, criar] of Object.entries(materiais(casa))) { const deles = pecas.filter((p) => p.tipo === tipo); if (deles.length) grupo.add(Object.assign(new Mesh(mergeGeometries(deles.map((p) => p.geo)), criar()), { castShadow: sombra && tipo !== 'luz', receiveShadow: sombra })); }
  const fios = pecas.filter((p) => p.fio); if (fios.length) grupo.add(new LineSegments(mergeGeometries(fios.map((p) => new EdgesGeometry(p.geo, 30))), new LineBasicMaterial({ color: casa.fio[0], transparent: true, opacity: casa.fio[1] })));
  return grupo;
}
export const desfazer = (grupo) => grupo.traverse((o) => { o.geometry?.dispose(); o.material?.map?.dispose(); o.material?.dispose(); });

/** What moves in the window of a house, on a sheet the shape of its glass, drawn with her. */
const vidroDe = ({ contorno, vidro }) => Object.assign(new Mesh(new ShapeGeometry(forma(contorno(0))), new ShaderMaterial({ vertexShader: 'varying vec2 p; void main() { p = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: `
varying vec2 p; uniform float t, aurora, neve;
float s(vec2 v) { return fract(sin(dot(v, vec2(127.1, 311.7))) * 43758.5453); }
void main() {
  if (abs(p.x) < .0075 || abs(p.y - ${JANELA.trave}) < .0075) discard;
  vec3 luz = vec3(0.);
${vidro}
  gl_FragColor = vec4(luz, max(luz.r, max(luz.g, luz.b)));
}`, uniforms: { t: { value: 0 }, aurora: { value: 0 }, neve: { value: 0 } }, transparent: true, depthWrite: false, blending: AdditiveBlending, premultipliedAlpha: true })), { frustumCulled: false, visible: false, renderOrder: -5 });

/** The edge fades into the photo itself: a page-style mask would make the browser recompose the room every frame of hers. */
function esfumar(g, l, a) {
  g.globalCompositeOperation = 'destination-in';
  for (const [x, y, cortes] of [[0, a, [0.09, 0.2, 0.58, 0.82]], [l, 0, [0, 0.09, 0.91, 1]]]) { const d = g.createLinearGradient(0, 0, x, y); cortes.forEach((c, i) => d.addColorStop(c, i % 3 ? '#000' : '#0000')); g.fillStyle = d; g.fillRect(0, 0, l, a); }
  g.globalCompositeOperation = 'source-over';
}

/**
 * Her room behind the reactor: the home of who she is now, with the true hour in the window and the memories on the shelf.
 * The pieces are real, but the drawing is a photo: `pintor` takes it when something changes (the hour, a memory, the mood), and still it costs nothing.
 * Only the aurora and the snow move, in `cena`, along with the body. `enquadre()` returns the home camera: `{ y, z, campo, dy }`;
 * `antes(f)` runs `f` right before the next body draw, which uses the same screen, and returns what it returns.
 */
export function criarQuarto({ palco, tela, pintor, cena, enquadre, antes, calmo }) {
  const foto = document.createElement('canvas'), rascunho = document.createElement('canvas'), placa = palco.querySelector('.rika-fora'), camera = new PerspectiveCamera(22, 1, 0.1, 20), ponto = new Vector3();
  Object.assign(foto, { className: 'quarto', role: 'img' }); Object.assign(foto.style, { zIndex: -1, pointerEvents: 'none', opacity: 0, transition: 'opacity .9s', translate: '-50% 0' });
  palco.prepend(foto);
  let casa = CASA_DE_GELO, vidro = vidroDe(casa); cena.add(vidro);
  /** What is in front of the glass covers the snow and the aurora: only depth, no color. */
  const tapa = new Mesh(undefined, new MeshBasicMaterial({ colorWrite: false, side: DoubleSide })); tapa.renderOrder = -6; tapa.frustumCulled = false; tapa.visible = false; cena.add(tapa);
  function tapar() { const deles = arranjo.postos.filter(({ id, onde }) => (onde === 'fio' || onde === 'peitoril') && !escondidas.has(id)).flatMap(pecasDe); tapa.geometry?.dispose(); tapa.geometry = deles.length ? mergeGeometries(deles.map((p) => p.geo)) : undefined; }
  const escondidas = new Set(); let itens = [], magia = 'gelo', humor = 'calma', roupa = 'padrao', fora = false, arranjo = arrumar([], casa.dela), ar, marca = '', pedido = 0;
  const cabe = () => palco.clientWidth >= 150, agora = () => { const d = new Date(); return d.getHours() + d.getMinutes() / 60; }, nevando = () => roupa === 'inverno' || neva();

  function montar() {
    const hora = agora(), [, , , , , luz, claro] = casa.ceu(hora), festa = roupa === 'festa', [tom, forca] = festa ? casa.festa : casa.tinge[humor] ?? casa.tinge.calma, lampada = fora ? 0 : forca * (roupa === 'pijama' ? 0.7 : 1), lugar = new Scene(), { dy } = enquadre();
    const pecas = casa.moveis({ festa, pijama: roupa === 'pijama', fora, terceira: arranjo.terceira });
    for (const { em, fazer } of arranjo.dela) pecas.push(...levar(fazer(), { em, gira: [0, em[3], 0], tamanho: TAMANHO }));
    for (const item of arranjo.postos) if (!escondidas.has(item.id)) { pecas.push(...pecasDe(item)); if (item.onde === 'fio') pecas.push(caixa(0.0022, 1.735 - item.em[1], 0.0022, '#9fd2ee', { em: [item.em[0], (item.em[1] + 1.735) / 2, item.em[2]] })); }
    const grupo = juntar(pecas, true, casa), ceu = new Mesh(new ShapeGeometry(forma(casa.contorno(0))), new MeshBasicMaterial({ map: casa.vista(hora, nevando()), color: '#d2dbe2', toneMapped: false })), p = ceu.geometry.attributes.position;
    ceu.geometry.setAttribute('uv', new Float32BufferAttribute(Array.from({ length: p.count }, (_, i) => [p.getX(i) / JANELA.l + 0.5, p.getY(i) / JANELA.a]).flat(), 2)); ceu.position.set(JANELA.x, JANELA.y, JANELA.z - 0.095);
    // The glow around the lantern and the cold light spilling from the window to the seat.
    const halo = (cor, f, l, a, em) => { const c = Object.assign(document.createElement('canvas'), { width: 128, height: 128 }), g = c.getContext('2d'), d = g.createRadialGradient(64, 64, 0, 64, 64, 64); d.addColorStop(0, '#fff'); d.addColorStop(0.18, 'rgb(255 255 255 / .42)'); d.addColorStop(0.5, 'rgb(255 255 255 / .1)'); d.addColorStop(1, 'rgb(255 255 255 / 0)'); g.fillStyle = d; g.fillRect(0, 0, 128, 128); const o = new Mesh(new PlaneGeometry(l, a), new MeshBasicMaterial({ map: new CanvasTexture(c), color: tinta.set(cor).clone(), transparent: true, opacity: f, depthWrite: false, blending: AdditiveBlending, toneMapped: false })); o.position.set(...em); return o; };
    grupo.add(ceu, halo(tom, 0.42 * lampada, 0.62, 0.62, [LANTERNA[0], LANTERNA[1], -0.86]), halo(luz, 0.1 + 0.16 * claro, 1.1, 1.35, [JANELA.x, 1.3, -0.84])); grupo.position.y = dy; lugar.add(grupo);
    const [janela, lamparina, canto] = [new PointLight(luz, 0.24 + 0.95 * claro, 0, 1.5), new PointLight(tom, 0.95 * lampada * (1.25 - 0.45 * claro), 0, 1.5), new PointLight(casa.canto, 0.5 + 0.2 * claro, 0, 1.5)]; for (const l of [janela, lamparina]) { l.castShadow = true; l.shadow.mapSize.set(512, 512); l.shadow.camera.near = 0.03; l.shadow.camera.far = 3; l.shadow.bias = -0.003; l.shadow.radius = 2; } canto.position.set(0.55, 1.35 + dy, 0.3);
    lugar.add(janela, lamparina, canto, new HemisphereLight(...casa.ar, 0.34 + 0.4 * claro));
    // Each pass puts the lights at a neighboring point: the sum gives soft shadow and smooth edge.
    const acertar = (i) => { const a = i * 2.4, r = Math.sqrt((i + 0.5) / PASSADAS); janela.position.set(JANELA.x + 0.16 * r * cos(a), 1.36 + dy + 0.26 * r * sin(a), -0.7 + 0.05 * sorte(i)); lamparina.position.set(LANTERNA[0] + 0.05 * r * sin(a), LANTERNA[1] + dy + 0.05 * r * cos(a), -0.76 + 0.06 * sorte(i + 9)); };
    return { lugar, acertar, fim: () => { desfazer(grupo); janela.dispose(); lamparina.dispose(); } };
  }
  const mirar = () => { const { y, z, campo } = enquadre(); camera.fov = campo; camera.aspect = tela.clientWidth / tela.clientHeight; camera.position.set(0, y, z); camera.updateProjectionMatrix(); camera.updateMatrixWorld(); };
  /** Takes the photo in stages, one pass per body frame, and only then shows it. */
  async function fotografar() {
    const vez = pedido += 1; if (!cabe()) { foto.style.display = 'none'; return; }
    foto.style.display = ''; const cs = getComputedStyle(tela); for (const c of ['position', 'left']) foto.style[c] = cs[c]; Object.assign(foto.style, { top: `${tela.offsetTop}px`, width: `${tela.clientWidth}px`, height: `${tela.clientHeight}px` });
    await 0; if (vez !== pedido) return; const feita = montar(); mirar(); await pintor.compileAsync(feita.lugar, camera).catch(() => {});
    const g = rascunho.getContext('2d'); let l, a;
    for (let i = 0; i < PASSADAS; i += 1) {
      const seguiu = await antes(() => {
        const { domElement: d } = pintor; if (vez !== pedido || (i && (d.width !== l || d.height !== a))) return false;
        if (!i) { l = rascunho.width = d.width; a = rascunho.height = d.height; }
        feita.acertar(i); camera.setViewOffset(l, a, sorte(i + 1) - 0.5, sorte(i + 2) - 0.5, l, a);
        pintor.toneMapping = ACESFilmicToneMapping; pintor.toneMappingExposure = 0.92; pintor.render(feita.lugar, camera); pintor.toneMapping = NoToneMapping;
        g.globalAlpha = 1 / (i + 1); g.globalCompositeOperation = i ? 'source-over' : 'copy'; g.drawImage(d, 0, 0); return true;
      });
      if (!seguiu) { feita.fim(); if (vez === pedido) fotografar(); return; }
    }
    camera.clearViewOffset(); feita.fim(); foto.width = l; foto.height = a; const f = foto.getContext('2d'); f.drawImage(rascunho, 0, 0); esfumar(f, l, a); rascunho.width = 0; foto.style.opacity = fora ? 0.58 : 1; tapar(); dispor();
  }
  /** Where each memory is on screen, in stage pixels. */
  const naTela = ([x, y, z]) => { ponto.set(x, y + enquadre().dy, z).project(camera); return [foto.offsetLeft - tela.clientWidth / 2 + (ponto.x + 1) / 2 * tela.clientWidth, foto.offsetTop + (1 - ponto.y) / 2 * tela.clientHeight]; };
  function dispor() {
    mirar(); foto.ariaLabel = arranjo.postos.length ? `O quarto da Rika, com ${arranjo.postos.map((i) => i.label).join('; ')}` : 'O quarto da Rika';
    if (placa) { const [, y] = naTela([0, 1.4, -0.912]); Object.assign(placa.style, cabe() ? { top: `${y}px`, bottom: 'auto', translate: '0 -50%', fontSize: `${max(9, min(16, tela.clientWidth / 45))}px`, color: '#e2f3fa' } : { top: '', bottom: '', translate: '', fontSize: '', color: '' }); }
  }
  /** Only rebuilds the photo when something it shows changed; the light, every ten minutes. */
  function conferir() {
    const nova = JSON.stringify([floor(agora() * 6), nevando(), magia, humor, roupa, fora, [...escondidas], arranjo.postos.map(({ id, at }) => [id, floor(idade(at))])]); if (nova === marca) return;
    marca = nova; fotografar();
  }
  /** What changes slowly, read once per second: whether there is aurora or snow and which light comes in. */
  const lerAr = (t) => { if (ar && abs(t - ar.t) < 1) return ar; const [, , , , , cor, claro] = casa.ceu(agora()), noite = ehNoite(agora()), cai = nevando(); return ar = { t, cor, claro, aurora: noite ? 1 : 0, neve: cai ? 1 : 0, vivo: cabe() && foto.style.opacity !== '0' && (noite || cai) }; };
  let largura = 0; const observador = new ResizeObserver(() => { const l = tela.clientWidth; if (!l || l === largura) return; const primeira = !largura; largura = l; if (!primeira) { marca = ''; conferir(); } }); observador.observe(tela);
  const aoVisivel = () => { if (!document.hidden) conferir(); };
  const relogioQuarto = setInterval(aoVisivel, 60_000); document.addEventListener('visibilitychange', aoVisivel);

  return {
    conferir,
    destruir() {
      pedido += 1;
      observador.disconnect();
      clearInterval(relogioQuarto);
      document.removeEventListener('visibilitychange', aoVisivel);
      cena.remove(vidro, tapa);
      vidro.geometry.dispose(); vidro.material.dispose();
      tapa.geometry?.dispose(); tapa.material.dispose();
      foto.remove();
    },
    get postos() { return arranjo.postos; },
    itens(lista) { itens = lista.filter((i) => i && typeof i.id === 'string' && LEMBRANCAS[i.kind] && Number.isFinite(i.at)); arranjo = arrumar(itens, casa.dela); },
    /** Whose house it is, `gelo` or `sangue`: she moves in with her memories. */
    casa(qual) {
      if (qual === magia || !CASAS[qual]) return; magia = qual; casa = CASAS[qual]; arranjo = arrumar(itens, casa.dela); ar = undefined; foto.style.opacity = 0;
      cena.remove(vidro); vidro.geometry.dispose(); vidro.material.dispose(); vidro = vidroDe(casa); cena.add(vidro); conferir();
    },
    tingir(m) { humor = m.humor ?? humor; roupa = m.roupa ?? roupa; conferir(); },
    ausente(sim) { fora = sim; if (sim) foto.style.opacity = 0.58; conferir(); },
    /** A memory still in her hands does not appear on the shelf. */
    esconder(id) { if (escondidas.has(id)) return false; escondidas.add(id); return true; },
    mostrar(id) { escondidas.delete(id); conferir(); },
    /** The loose memory, for her to hold: resting on y = 0, at the size it has on the shelf. */
    solta: (item) => juntar(levar(LEMBRANCAS[item.kind](item.n, idade(item.at), item.onde === 'fio'), { tamanho: TAMANHO }), false, casa),
    /** Um brilho curto em cima de um lugar do quarto. */
    brilhar(em) {
      if (calmo() || !cabe()) return; const [miolo, cor, raio] = casa.brilho, [x, y] = naTela([em[0], em[1] + 0.045, em[2]]), e = palco.appendChild(document.createElement('i'));
      Object.assign(e.style, { position: 'absolute', zIndex: 3, left: `${x}px`, top: `${y}px`, width: '74px', height: '74px', margin: '-37px', pointerEvents: 'none', background: `radial-gradient(circle, ${miolo} 0 3%, ${cor}88 12%, ${cor}22 38%, #0000 66%), conic-gradient(#0000 0 4%, ${raio}aa 6% 7%, #0000 9% 29%, ${raio}aa 31% 32%, #0000 34% 54%, ${raio}aa 56% 57%, #0000 59% 79%, ${raio}aa 81% 82%, #0000 84%)`, maskImage: 'radial-gradient(circle, #000 20%, #0000 68%)', mixBlendMode: 'screen' });
      e.animate([{ opacity: 0, scale: 0.2 }, { opacity: 1, scale: 1, offset: 0.3 }, { opacity: 0, scale: 1.25, rotate: '35deg' }], { duration: 900, easing: 'ease-out' }).finished.finally(() => e.remove());
    },
    /** Read-only list of the memories visible in the room, for keyboard navigation. */
    listar() {
      if (!cabe() || foto.style.opacity === '0') return [];
      mirar();
      const { dy } = enquadre();
      return arranjo.postos.filter((i) => !escondidas.has(i.id)).map((i) => {
        const [a, b, c] = i.em;
        ponto.set(a, b + dy + (i.onde === 'fio' ? 0.09 - 0.115 : 0.09), c).project(camera);
        return { tipo: 'lembranca', id: i.id, texto: i.label, cor: casa.brilho[1], x: ponto.x, y: ponto.y };
      });
    },
    /** The memory at `x`, `y` of her screen (from -1 to 1): the phrase, the color and the spot above it, or nothing. */
    apontar(x, y) {
      if (!cabe() || foto.style.opacity === '0') return undefined;
      const { dy } = enquadre(), em = ({ em: [a, b, c], onde }, alto) => ponto.set(a, b + dy + (onde === 'fio' ? alto - 0.115 : alto), c).project(camera);
      const [longe, perto] = arranjo.postos.filter((i) => !escondidas.has(i.id)).map((i) => { em(i, 0.055); return [Math.hypot((ponto.x - x) * camera.aspect, ponto.y - y), i]; }).sort((a, b) => a[0] - b[0])[0] ?? [1]; if (longe > 0.085) return undefined;
      em(perto, 0.09); return { texto: perto.label, cor: casa.brilho[1], x: ponto.x, y: ponto.y };
    },
    /** What moves in the window, on the body's clock, in seconds; `parado`, freezes. */
    mover(t, parado) { const { aurora, neve, vivo } = lerAr(t), u = vidro.material.uniforms; if (!parado) u.t.value = t % 5000; u.aurora.value = aurora; u.neve.value = neve; vidro.visible = vivo; tapa.visible = vidro.visible && Boolean(tapa.geometry); if (vidro.visible) { const { dy } = enquadre(); vidro.position.set(JANELA.x, JANELA.y + dy, JANELA.z - 0.09); tapa.position.y = dy; } },
    /** The color and strength of the window light now, to bathe her body. */
    luz: () => [ar.cor, ar.claro],
  };
}
