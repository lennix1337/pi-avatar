// Filma a personagem com o próprio desenho do pet: um quadro por execução de `pi-avatar.exe --snap`, sem janela.
//   node capturar.mjs --exe <pi-avatar.exe> --raiz <pasta com models/ e poses.json> --saida <pasta> [--personagem carmim] [--so a,b] [--quadros 0,30]
// Cada tomada de `tomadas.json` vira `<saida>/<nome>.mov` (PNG com alfa) e, com "cartas", uma pasta de PNG para a cena 3D.
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i < 0 ? d : process.argv[i + 1]; };
const aqui = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const exe = arg('exe'), raiz = arg('raiz'), saida = path.resolve(arg('saida', 'tomadas')), quem = arg('personagem', 'carmim');
const so = arg('so')?.split(','), amostra = arg('quadros')?.split(',').map(Number), juntos = Number(arg('juntos', 2));
const { tomadas } = JSON.parse(readFileSync(arg('lista', path.join(aqui, 'tomadas.json')), 'utf8'));
const tmp = path.join(saida, '_quadros'), casa = path.join(saida, '_appdata');
mkdirSync(tmp, { recursive: true }); mkdirSync(casa, { recursive: true });

// Verde vira carmesim: serve para o balão de festa. As outras cores ficam, e o casaco dela é azul-escuro.
const cubo = path.join(tmp, 'carmesim.cube');
{
  const N = 33, linhas = ['LUT_3D_SIZE ' + N];
  const rampa = [[0, 0.02, 0.008, 0.012], [0.28, 0.5, 0.012, 0.12], [0.55, 0.863, 0.122, 0.227], [0.78, 1, 0.3, 0.38], [1, 0.98, 0.93, 0.91]];
  const cor = l => { let k = 0; while (k < 3 && l > rampa[k + 1][0]) k++; const a = rampa[k], b = rampa[k + 1], u = (l - a[0]) / (b[0] - a[0]); return [1, 2, 3].map(j => a[j] + (b[j] - a[j]) * u); };
  for (let b = 0; b < N; b++) for (let g = 0; g < N; g++) for (let r = 0; r < N; r++) {
    const c = [r, g, b].map(v => v / (N - 1)), mx = Math.max(...c), mn = Math.min(...c), d = mx - mn;
    let h = 0; if (d > 1e-5) h = mx === c[0] ? ((c[1] - c[2]) / d + 6) % 6 : mx === c[1] ? (c[2] - c[0]) / d + 2 : (c[0] - c[1]) / d + 4;
    h *= 60;
    const dentro = Math.min(1, Math.max(0, (h - 78) / 20)) * Math.min(1, Math.max(0, (176 - h) / 14));
    const forca = dentro * Math.min(1, Math.max(0, (mx > 0 ? d / mx : 0) - 0.03) / 0.20);
    const alvo = cor(0.3 * c[0] + 0.45 * c[1] + 0.25 * c[2]);
    linhas.push(c.map((v, j) => (v + (alvo[j] - v) * forca).toFixed(5)).join(' '));
  }
  writeFileSync(cubo, linhas.join('\n') + '\n');
}

const roda = (cmd, args, env) => new Promise((ok, erro) => {
  const p = spawn(cmd, args, { env: { ...process.env, ...env }, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
  try { os.setPriority(p.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch {}
  let e = ''; p.stderr.on('data', d => { e += d; }); p.on('error', erro);
  p.on('close', c => c === 0 ? ok(e) : erro(new Error(cmd + ' saiu com ' + c + ': ' + e.slice(-400))));
});

for (const t of tomadas) {
  if (so && !so.includes(t.nome)) continue;
  const pasta = path.join(tmp, t.nome); rmSync(pasta, { recursive: true, force: true }); mkdirSync(pasta, { recursive: true });
  const hz = 60, vel = t.velocidade ?? 1, n = t.quadros, env = {
    AVATAR_ROOT: raiz, APPDATA: casa, RIKA_CHARACTER: quem, RIKA_SCALE: String(t.escala ?? 3), RIKA_HZ: String(t.hz ?? hz), ...(t.env ?? {}),
  };
  if (t.linhas) { const f = path.join(pasta, 'linhas.txt'); writeFileSync(f, t.linhas.join('\n').replaceAll('@@AQUI@@', aqui.replaceAll('\\', '/')) + '\n'); env.RIKA_LINES = f; }
  const quais = amostra ?? [...Array(n).keys()]; let k = 0;
  const um = async () => {
    while (k < quais.length) {
      const i = quais[k++], seg = t.inicio + i / 60 * vel, f = path.join(pasta, String(i).padStart(4, '0') + '.png');
      await roda(exe, ['--snap', f, '--scene', 'fit', '--scale', String(t.densidade ?? 1)], { ...env, RIKA_FIT: `${t.modo ?? 'small 0.45'} ${t.cena} ${seg.toFixed(4)}` });
      if (!existsSync(f)) throw new Error(t.nome + ': sem o quadro ' + i);
    }
  };
  const t0 = Date.now(); await Promise.all(Array.from({ length: juntos }, um));
  const filtro = [`crop=${t.recorte}`, t.tamanho ? `scale=${t.tamanho}:flags=lanczos` : null, (t.cor ?? !process.argv.includes('--sem-cor')) === false ? null : `lut3d=file='${cubo.replaceAll('\\', '/').replace(':', '\\:')}':interp=tetrahedral`, 'format=rgba', t.apaga ? `geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='alpha(X,Y)*clip((${t.apaga[1]}-X)/${t.apaga[1] - t.apaga[0]},0,1)'` : null,
    t.apaga_y ? `geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='alpha(X,Y)*clip((${t.apaga_y[1]}-Y)/${t.apaga_y[1] - t.apaga_y[0]},0,1)'` : null,
    // Dissolve a personagem a partir de um quadro: [primeiro, quantos].
    t.some ? `fade=t=out:start_frame=${t.some[0]}:nb_frames=${t.some[1]}:alpha=1` : null,
    t.surge ? `geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='alpha(X,Y)*clip((X-${t.surge[0]})/${t.surge[1] - t.surge[0]},0,1)'` : null,
    // O pet soma o clarão em sRGB; o filme, em luz linear. Sem isto o clarão fica forte e mostra a borda.
    t.clarao ? `lutrgb=a='255*pow(val/255,${t.clarao})'` : null].filter(Boolean).join(',');
  if (amostra) { for (const i of quais) await roda('ffmpeg', ['-v', 'error', '-y', '-i', path.join(pasta, String(i).padStart(4, '0') + '.png'), '-vf', filtro, path.join(saida, `${t.nome}-${String(i).padStart(4, '0')}.png`)]); }
  else {
    const ent = ['-v', 'error', '-y', '-framerate', '60', '-i', path.join(pasta, '%04d.png'), '-vf', filtro];
    if (t.cartas) { const c = path.join(saida, t.nome); rmSync(c, { recursive: true, force: true }); mkdirSync(c, { recursive: true }); await roda('ffmpeg', [...ent, '-start_number', '0', path.join(c, '%04d.png')]);
      await roda('ffmpeg', ['-v', 'error', '-y', '-framerate', '60', '-i', path.join(c, '%04d.png'), '-vf', 'alphaextract,format=rgb24', '-start_number', '0', path.join(c, 'a%04d.png')]); }
    else await roda('ffmpeg', [...ent, '-c:v', 'png', '-pix_fmt', 'rgba', path.join(saida, t.nome + '.mov')]);
  }
  rmSync(pasta, { recursive: true, force: true });
  console.log(t.nome, quais.length, 'quadros', ((Date.now() - t0) / 1000).toFixed(0) + ' s');
}
