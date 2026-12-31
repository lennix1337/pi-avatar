import { BufferGeometry, Color, DoubleSide, Euler, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, Quaternion, Vector3 } from 'three';

const { hypot, min, max } = Math, GRAU = Math.PI / 180, HALO = 2.4;
const suave = (x) => { const p = min(1, max(0, x)); return p * p * (3 - 2 * p); };

/** Traços e manchas de luz viram triângulos com cor e transparência por ponto; em volta de cada traço há um halo que some. */
function malha(tracos) {
  const pontos = [], cores = [], c = new Color();
  const ponto = ([x, y], z, a) => { pontos.push(x, y, z); cores.push(c.r, c.g, c.b, a); };
  tracos.forEach(([tipo, cor, forca, ...resto], ordem) => {
    c.set(cor); const z = ordem * 0.0006;
    if (tipo === 'fill') {
      const [borda] = resto, meio = [0, 1].map((e) => borda.reduce((s, p) => s + p[e], 0) / borda.length);
      borda.forEach((p, i) => { ponto(meio, z, forca); ponto(p, z, forca); ponto(borda[(i + 1) % borda.length], z, forca); });
      return;
    }
    const [largura, fechado, p] = resto, n = p.length, lados = p.map((q, i) => {
      const a = p[fechado ? (i + n - 1) % n : max(0, i - 1)], b = p[fechado ? (i + 1) % n : min(n - 1, i + 1)], d = hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [-(b[1] - a[1]) / d, (b[0] - a[0]) / d];
    });
    const faixa = (i, k) => [p[i][0] + lados[i][0] * k * largura / 2, p[i][1] + lados[i][1] * k * largura / 2];
    for (let i = 0; i < (fechado ? n : n - 1); i += 1) for (const [de, ate, a, b] of [[-HALO, -1, 0, 0.3], [-1, 1, 1, 1], [1, HALO, 0.3, 0]]) {
      const j = (i + 1) % n, [q, r, s, t] = [faixa(i, de), faixa(i, ate), faixa(j, de), faixa(j, ate)];
      for (const [v, f] of [[q, a], [r, b], [s, a], [r, b], [t, b], [s, a]]) ponto(v, z, forca * f);
    }
  });
  return new BufferGeometry().setAttribute('position', new Float32BufferAttribute(pontos, 3)).setAttribute('color', new Float32BufferAttribute(cores, 4));
}

/** O valor das chaves `[tempo, ...valores]` no instante `t`, com partida e chegada suaves. */
export function chaves(lista, t) {
  let i = 0; while (i < lista.length - 1 && lista[i + 1][0] <= t) i += 1;
  const a = lista[i], b = lista[i + 1]; if (!b || t <= a[0]) return a.slice(1);
  const k = suave((t - a[0]) / (b[0] - a[0])); return a.slice(1).map((v, c) => v + (b[c + 1] - v) * k);
}

/**
 * What some moves bring with them: each thing follows a bone, with its place, size and strength keyed in time.
 * A name of `models/objects.glb` is a solid object, which comes and goes by its size; the others are shapes of light from props.json.
 * `formas()` gives props.json, or `{}` until it arrives. `sangue()`, whether she is of blood: then `ice_x` or `x` becomes `blood_x`. `carregar(file)`, the scene of a file of `models`, painted and warm.
 */
export function criarAderecos({ grupo = new Group(), formas, osso, camera, sangue = () => false, carregar }) {
  const malhas = new Map(), material = new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: DoubleSide, forceSinglePass: true, toneMapped: false }), lugar = new Vector3(), giro = new Quaternion(), euler = new Euler();
  const copias = new Map();
  let livres = [], usados = [], coisas;
  /** The copy of an object that is free in this frame; the file is asked for the first time a move brings something. */
  const objeto = (nome) => {
    const dele = coisas?.getObjectByName(nome); if (!dele) return undefined;
    const lista = copias.get(nome) ?? []; copias.set(nome, lista);
    let o = lista.find((c) => !c.visible); if (!o) { o = dele.clone(); o.visible = false; lista.push(o); grupo.add(o); }
    return o;
  };
  return {
    grupo,
    /** `cenas`: movimentos em cena, com `ficha`, `tempo` e `peso`. */
    mostrar(cenas) {
      livres.push(...usados); usados = [];
      for (const o of livres) o.visible = false;
      for (const lista of copias.values()) for (const o of lista) o.visible = false;
      if (coisas === undefined && cenas.some(({ ficha }) => ficha.props?.length)) { coisas = null; carregar?.('objects.glb').then((cena) => { coisas = cena; }).catch(() => {}); }
      for (const { ficha, tempo, peso } of cenas) for (const { shape: pedida, bone, keys, turn = [0, 0, 0], over, spin } of ficha.props ?? []) {
        const [x, y, z, tamanho, forca] = chaves(keys, tempo), dono = osso(bone), dela = `blood_${pedida.replace(/^ice_/, '')}`;
        if (forca * peso < 0.01 || tamanho < 0.01 || !dono) continue;
        const coisa = objeto(sangue() ? dela : pedida);
        if (coisa) {
          dono.getWorldQuaternion(giro); coisa.position.copy(dono.getWorldPosition(lugar)).add(lugar.set(x, y, z).applyQuaternion(giro));
          if (turn === 'camera') coisa.quaternion.identity(); else coisa.quaternion.copy(giro).multiply(giro.setFromEuler(euler.set(...turn.map((g) => g * GRAU))));
          // A coin turns about its own upright, showing its edge.
          if (spin) coisa.rotateY(spin * tempo * GRAU);
          // An object is solid: it is there at its own size or not at all.
          coisa.scale.setScalar(tamanho); coisa.visible = forca * peso >= 0.5; continue;
        }
        const shape = sangue() && formas()[dela] ? dela : pedida, tracos = formas()[shape];
        if (!tracos) continue;
        if (!malhas.has(shape)) malhas.set(shape, malha(tracos));
        const o = livres.pop() ?? new Mesh(undefined, material.clone()); if (!o.parent) grupo.add(o);
        o.geometry = malhas.get(shape); o.visible = true; o.renderOrder = over ? 52 : 51; o.material.depthTest = !over; o.material.opacity = forca * peso; o.frustumCulled = false;
        dono.getWorldQuaternion(giro); o.position.copy(dono.getWorldPosition(lugar)).add(lugar.set(x, y, z).applyQuaternion(giro));
        if (turn === 'camera') o.quaternion.copy(camera.quaternion); else o.quaternion.copy(giro).multiply(giro.setFromEuler(euler.set(...turn.map((g) => g * GRAU))));
        if (spin) o.rotateZ(spin * tempo * GRAU);
        o.scale.setScalar(tamanho); usados.push(o);
      }
    },
  };
}
