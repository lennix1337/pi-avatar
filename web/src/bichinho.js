import { CanvasTexture, SRGBColorSpace, Sprite, SpriteMaterial, Vector3 } from 'three';

const { sin, exp, min, max, abs, PI, random, sqrt } = Math, mix = (a, b, k) => a + (b - a) * k, suave = (x) => { const k = min(1, max(0, x)); return k * k * (3 - 2 * k); }, mais = (a, b) => [a[0] + b[0], a[1] + b[1]];
/** Do meio dele à ponta das orelhas, em metros; e o que sobra quando ele se encolhe no ombro dela. */
const TAMANHO = 0.07, MENOR = 0.74, FIO = 0.032;
/** Quanto fica longe e quanto dura a visita, em segundos: o mínimo e o que pode passar dele. */
const LONGE = [90, 240], VISITA = [70, 160], CHEGA = 0.7;
/** O desenho: quantos pontos de lado, e quantas unidades dele cabem do meio à beira. */
const LADO = 256, CABE = 1.9, QUADROS = 1 / 24;

/** A pena: as mesmas formas do pet, em `familiar.blood`. Cada uma é uma curva fechada, com um fio em volta. */
function criarPena(t) {
  const curva = (pontos) => { const n = pontos.length, em = (i) => pontos[(i + n) % n]; t.beginPath(); t.moveTo(...em(0)); for (let i = 0; i < n; i += 1) { const [a, b, c, d] = [em(i - 1), em(i), em(i + 1), em(i + 2)]; t.bezierCurveTo(b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6, c[0] - (d[0] - b[0]) / 6, c[1] - (d[1] - b[1]) / 6, c[0], c[1]); } t.closePath(); };
  const p = {
    lado: 1,
    cheio(pontos, cor, tinta, fio) { curva(pontos); if (fio > 0) { t.strokeStyle = tinta; t.lineWidth = fio * 2; t.lineJoin = 'round'; t.stroke(); } t.fillStyle = cor; t.fill(); },
    bola(x, y, largo, alto, cor, tinta, fio) { t.beginPath(); t.ellipse(x, y, max(0, largo), max(0, alto), 0, 0, 2 * PI); if (fio > 0) { t.strokeStyle = tinta; t.lineWidth = fio * 2; t.stroke(); } t.fillStyle = cor; t.fill(); },
    traco(a, b, barriga, fio, tinta) { t.beginPath(); t.moveTo(...a); t.quadraticCurveTo((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - barriga * 2, ...b); t.strokeStyle = tinta; t.lineWidth = fio * 1.8; t.lineCap = 'round'; t.stroke(); },
    /** A cara, a mesma nos dois: olhos grandes, boca pequena, e para onde olha. */
    cara(y, iris, tinta, fechado, riso) {
      const x = 0.11 * p.lado;
      for (const s of [-1, 1]) {
        const longe = 1 - 0.16 * max(s * p.lado, 0), em = x + 0.27 * s * longe; p.bola(em + 0.08 * s, y - 0.21, 0.085, 0.045, '#f2a0b4', tinta, 0);
        if (fechado > 0.6) { p.traco([em - 0.11 * longe, y - 0.02], [em + 0.11 * longe, y - 0.02], 0.055, 0.02, tinta); continue; }
        const alto = 0.165 * (1 - fechado); p.bola(em, y, 0.112 * longe, alto, tinta, tinta, 0); p.bola(em, y - 0.035, 0.082 * longe, alto * 0.7, iris, tinta, 0); p.bola(em, y - 0.01, 0.042 * longe, alto * 0.48, tinta, tinta, 0);
        p.bola(em - 0.04, y + alto * 0.42, 0.034, 0.042, '#ffffff', tinta, 0); p.bola(em + 0.042, y - alto * 0.42, 0.017, 0.02, '#ffffff', tinta, 0);
      }
      const m = y - 0.22; p.traco([x * 1.25 - 0.085, m], [x * 1.25, m], 0.022 + 0.02 * riso, 0.013, tinta); p.traco([x * 1.25, m], [x * 1.25 + 0.085, m], 0.022 + 0.02 * riso, 0.013, tinta);
    },
  };
  return p;
}

function raposa(p, t, still, closed) {
  const [fur, shade, tip, ink] = ['#f7f6ff', '#cfcdf0', '#9a86e0', '#3d3266'];
  const breath = 0.012 * sin(t * 2.2);
  const away = -p.lado;
  const wave = 0.16 * sin(t * mix(3.1, 1.1, still));
  const up = mix(0.0, 0.22, still);
  p.cheio([[away * 0.10, -0.62], [away * 0.50, -0.78], [away * 0.98, -0.52 + wave * 0.5 + up], [away * 1.20, 0.02 + wave + up], [away * 1.02, 0.46 + wave + up], [away * 0.72, 0.14 + wave * 0.6 + up], [away * 0.40, -0.30]], fur, ink, FIO);
  p.cheio([[away * 0.94, -0.12 + wave * 0.8 + up], [away * 1.17, 0.04 + wave + up], [away * 1.01, 0.44 + wave + up], [away * 0.80, 0.16 + wave * 0.8 + up]], tip, ink, 0.0);
  p.cheio([[0.0, -0.10], [0.27, -0.28], [0.33, -0.60], [0.16, -0.80 + breath], [-0.16, -0.80 + breath], [-0.33, -0.60], [-0.27, -0.28]], fur, ink, FIO);
  p.bola(0.06 * away, -0.68, 0.20, 0.10, shade, ink, 0.0);
  const paddle = (1.0 - still) * 0.05 * sin(t * 5.0);
  for (const s of [-1.0, 1.0]) { p.bola(0.15 * s + 0.05 * p.lado, -0.47 + paddle * s, 0.085, 0.11, fur, ink, FIO * 0.8); }
  for (const s of [-1.0, 1.0]) {
    const flick = 0.05 * max(sin(t * 0.9 + s) - 0.93, 0.0) * 14.0;
    p.cheio([[s * (0.10) + 0.05 * p.lado, 0.56], [s * (0.40 + flick) + 0.05 * p.lado, 1.14], [s * (0.52 + flick) + 0.05 * p.lado, 1.16], [s * (0.60) + 0.05 * p.lado, 0.40]], fur, ink, FIO);
    p.cheio([[s * (0.24) + 0.05 * p.lado, 0.60], [s * (0.43 + flick) + 0.05 * p.lado, 1.00], [s * (0.49 + flick) + 0.05 * p.lado, 1.00], [s * (0.51) + 0.05 * p.lado, 0.50]], tip, ink, 0.0);
  }
  p.cheio([[0.0, 0.68], [0.38, 0.58], [0.62, 0.26], [0.66, -0.02], [0.34, -0.18], [0.0, -0.24], [-0.34, -0.18], [-0.66, -0.02], [-0.62, 0.26], [-0.38, 0.58]], fur, ink, FIO);
  for (const x of [-0.12, 0.0, 0.12]) { p.traco([x + 0.05 * p.lado, 0.66], [x * 1.3 + 0.05 * p.lado, 0.52], -0.01, 0.014, shade); }
  const gem = [0.10 * p.lado, 0.42];
  p.cheio([mais(gem, [0.0, 0.105]), mais(gem, [0.055, 0.0]), mais(gem, [0.0, -0.105]), mais(gem, [-0.055, 0.0])], '#7fd0ff', ink, 0.018);
  p.cara(0.13, '#8d6bea', ink, closed, 0.6);
  p.bola(0.137 * p.lado, -0.065, 0.030, 0.020, ink, ink, 0.0);
  for (const s of [-1.0, 1.0]) { p.cheio([[0.04 * p.lado, -0.27], [0.04 * p.lado + 0.19 * s, -0.18], [0.04 * p.lado + 0.20 * s, -0.37]], '#6a51b4', ink, 0.024); }
  p.bola(0.04 * p.lado, -0.27, 0.05, 0.05, '#e9bd59', ink, 0.018);
}

function morcego(p, t, still, closed) {
  const [fur, belly, skin, ink] = ['#4b2234', '#7c3a4c', '#c22a42', '#1a0a12'];
  const flap = mix(sin(t * 13.0), -0.25 + 0.05 * sin(t * 1.3), still);
  const open = mix(1.0, 0.52, still);
  for (const s of [-1.0, 1.0]) {
    const lift = 0.42 * flap;
    p.cheio([[s * (0.40 + (0.0) * open), 0.16 + lift * (0.1)], [s * (0.40 + (0.52) * open), 0.66 + lift * (0.9)], [s * (0.40 + (1.08) * open), 0.62 + lift * (1.7)], [s * (0.40 + (1.30) * open), 0.20 + lift * (2.0)], [s * (0.40 + (1.02) * open), 0.00 + lift * (1.4)], [s * (0.40 + (0.86) * open), -0.36 + lift * (1.1)], [s * (0.40 + (0.58) * open), -0.16 + lift * (0.7)], [s * (0.40 + (0.36) * open), -0.42 + lift * (0.4)], [s * (0.40 + (0.02) * open), -0.24 + lift * (0.1)]], skin, ink, FIO);
    for (const k of [0.62, 1.0]) { p.traco([s * (0.40 + (0.46) * open), 0.52 + lift * (0.8)], [s * (0.40 + (0.36 + 0.50 * (k - 0.62) / 0.38) * open), -0.30 + lift * (0.4 + 0.7 * (k - 0.62) / 0.38)], 0.02, 0.018, '#7a1428'); }
  }
  for (const s of [-1.0, 1.0]) { p.bola(0.17 * s, -0.60, 0.075, 0.075, belly, ink, FIO * 0.8); }
  for (const s of [-1.0, 1.0]) {
    const flick = 0.05 * max(sin(t * 0.8 + s * 2.0) - 0.93, 0.0) * 14.0;
    p.cheio([[s * (0.08) + 0.05 * p.lado, 0.46], [s * (0.30 + flick) + 0.05 * p.lado, 1.02], [s * (0.46 + flick) + 0.05 * p.lado, 1.10], [s * (0.60) + 0.05 * p.lado, 0.70], [s * (0.56) + 0.05 * p.lado, 0.26]], fur, ink, FIO);
    p.cheio([[s * (0.24) + 0.05 * p.lado, 0.50], [s * (0.36 + flick) + 0.05 * p.lado, 0.88], [s * (0.44 + flick) + 0.05 * p.lado, 0.94], [s * (0.51) + 0.05 * p.lado, 0.66], [s * (0.48) + 0.05 * p.lado, 0.36]], '#d8667c', ink, 0.0);
  }
  p.cheio([[0.0, 0.56], [0.40, 0.46], [0.61, 0.12], [0.56, -0.28], [0.30, -0.55], [0.0, -0.61], [-0.30, -0.55], [-0.56, -0.28], [-0.61, 0.12], [-0.40, 0.46]], fur, ink, FIO);
  p.cheio([[0.05 * p.lado, -0.16], [0.26 + 0.05 * p.lado, -0.28], [0.18 + 0.05 * p.lado, -0.50], [0.02 * p.lado, -0.55], [-0.18 + 0.05 * p.lado, -0.50], [-0.26 + 0.05 * p.lado, -0.28]], belly, ink, 0.0);
  for (const x of [-0.12, 0.0, 0.12]) { p.traco([x + 0.05 * p.lado, 0.55], [x * 1.35 + 0.05 * p.lado, 0.40], -0.01, 0.015, belly); }
  p.cara(0.14, '#ff4358', ink, closed, 1.0);
  for (const s of [-1.0, 1.0]) {
    const x = 0.137 * p.lado + 0.055 * s;
    p.cheio([[x - 0.024, -0.095], [x + 0.024, -0.095], [x, -0.165]], '#ffffff', ink, 0.010);
  }
  const d = [0.04 * p.lado, -0.36];
  p.cheio([mais(d, [0.0, 0.12]), mais(d, [0.055, 0.0]), mais(d, [0.0, -0.06]), mais(d, [-0.055, 0.0])], '#f0213c', ink, 0.020);
  p.bola(d[0] - 0.018, d[1] + 0.005, 0.012, 0.018, '#ffffff', ink, 0.0);
}

/**
 * O bichinho que faz companhia a ela: uma raposa de neve para a Neve, um morcego redondo para a Carmim. Vem e vai quando quer, voa em volta dela, pousa no ombro e dorme ali.
 * `osso(nome)` devolve o osso; `sangue()`, se ela é de sangue; `cabeca()`, a altura da base da cabeça. Longe, não há nada a desenhar.
 */
export function criarBichinho({ grupo, osso, sangue, cabeca }) {
  let modo = 'longe', desde = 0, falta = 12, visita = 0, relogio = 0, direita = false, vira = 1, pintado = 0, figura, tela, pena; const lugar = new Vector3(), passo = new Vector3(), alvo = new Vector3(), a = new Vector3(), b = new Vector3();
  const muda = (novo, quanto) => { modo = novo; desde = 0; falta = quanto; }, parado = () => modo === 'pousa' || modo === 'dorme';
  function criar() {
    tela = Object.assign(document.createElement('canvas'), { width: LADO, height: LADO }); const t = tela.getContext('2d'), foto = new CanvasTexture(tela); foto.colorSpace = SRGBColorSpace; pena = criarPena(t); pena.t = t;
    figura = new Sprite(new SpriteMaterial({ map: foto, transparent: true, depthWrite: false, toneMapped: false })); figura.scale.setScalar(2 * CABE * TAMANHO); figura.renderOrder = 6; grupo.add(figura);
  }
  /** Na ponta do ombro, antes do cabelo. */
  const ombro = (sai) => { osso(direita ? 'rightUpperArm' : 'leftUpperArm').getWorldPosition(sai); osso('neck').getWorldPosition(b); sai.lerp(b, 0.1); sai.x += direita ? -0.022 : 0.022; sai.y += 0.004 + TAMANHO * MENOR * 0.62; sai.z += 0.13; return sai; };
  function pintar(aqui, quieto) {
    const { t } = pena, dorme = modo === 'dorme', pousado = parado(), k = LADO / (2 * CABE) * (0.3 + 0.7 * aqui) * mix(1, MENOR, quieto), inclina = pousado ? 0.03 * sin(relogio * 1.4) : min(0.5, max(-0.5, passo.x * 0.9)) + 0.09 * sin(relogio * 2.3);
    t.setTransform(1, 0, 0, 1, 0, 0); t.clearRect(0, 0, LADO, LADO); t.translate(LADO / 2, LADO / 2); t.rotate(inclina); t.scale(k, -k); t.globalAlpha = sqrt(aqui); pena.lado = vira;
    const fechado = dorme ? min(1, desde / 1.5) : (relogio * 0.29) % 1 < 0.035 ? 1 : 0; (sangue() ? morcego : raposa)(pena, relogio, quieto, fechado);
    if (dorme && desde > 3) { const r = 0.1 + 0.07 * sin(relogio * 1.3); pena.bola((0.15 + r) * vira, -0.05 - 0.4 * r, r, r, '#d6ecff', '#8fb4d8', 0.02); }
    figura.material.map.needsUpdate = true;
  }
  return {
    /** Vem agora. */
    chamar() { if (modo === 'longe') falta = 0; },
    /** `ocupada`: ela fala ou faz alguma coisa, e ele não vem nesta hora. `longe`: ela foi para o fundo do quarto ou embora, e ele se despede. */
    mover(dt, ocupada, longe, quieto) {
      relogio += dt; desde += dt; falta -= dt; if (longe) visita = 0; if (quieto && modo === 'longe') return;
      if (modo === 'longe') { if (falta > 0 || ocupada || longe) return; direita = random() < 0.5; visita = VISITA[0] + VISITA[1] * random(); lugar.set(direita ? -0.42 : 0.42, cabeca() + 0.14, 0.12); passo.set(0, 0, 0); if (!figura) criar(); figura.visible = true; muda('voa', 9 + 8 * random()); }
      if ((visita -= dt) <= 0 && modo !== 'parte') muda('parte', 1.3);
      if (falta <= 0) {
        if (modo === 'parte') { muda('longe', LONGE[0] + LONGE[1] * random()); figura.visible = false; return; }
        if (modo === 'voa') muda('pousa', 14 + 16 * random()); else if (modo === 'pousa' && random() < 0.55) muda('dorme', 18 + 20 * random()); else { direita = !direita; muda('voa', 8 + 10 * random()); }
      }
      const lado = direita ? -1 : 1, eraX = lugar.x; let puxa = 9;
      if (modo === 'voa') { const passa = suave((sin(relogio * 0.23) - 0.55) / 0.35), meio = passa * (1 - passa) * 4; puxa = 7; alvo.set(lado * 0.31 * (1 - 2 * passa) + 0.07 * sin(relogio * 0.9), cabeca() - 0.02 + 0.07 * sin(relogio * 1.7) + 0.08 * meio, 0.16 - 0.34 * meio); }
      else if (modo === 'parte') { puxa = 6; alvo.set(lado * 0.55, cabeca() + 0.4, 0); } else ombro(alvo);
      // Pousado nela, vai aonde ela for.
      const preso = parado() && (desde >= 1.2 || modo === 'dorme'); if (preso) { passo.set(0, 0, 0); lugar.copy(alvo); } else { passo.addScaledVector(a.subVectors(alvo, lugar), puxa * puxa * 0.25 * dt).multiplyScalar(exp(-puxa * 0.9 * dt)); lugar.addScaledVector(passo, dt); }
      const quer = abs(lugar.x - eraX) > 0.12 * dt && !preso ? (lugar.x > eraX ? 1 : -1) : lugar.x > 0 ? -1 : 1; vira += (quer - vira) * (1 - exp(-dt * 7)); figura.position.copy(lugar);
      if ((pintado -= dt) > 0) return; pintado = QUADROS;
      pintar(min(modo === 'voa' && desde < CHEGA && !figura.veio ? suave(desde / CHEGA) : 1, modo === 'parte' ? suave((falta - 0.15) / 0.5) : 1), modo === 'dorme' ? 1 : parado() ? suave(desde / 1.1) : 0);
      figura.veio = modo !== 'parte' && (figura.veio || desde > CHEGA);
    },
  };
}
