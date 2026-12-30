// O filme inteiro como uma imagem animada: `node laco.mjs filme-mestre.mp4 laco.webp`.
// Cada trecho tem a sua qualidade, e os quadros são juntados num arquivo só. O escuro liso do 3D pede mais; o resto, menos.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const [, , entrada, saida, lista = '0-4:88,4-16:58,16-22:78', fps = '30'] = process.argv;
const tmp = mkdtempSync(path.join(tmpdir(), 'laco-')), partes = [];
let cabeca;
for (const [i, t] of lista.split(',').entries()) {
  const [, de, ate, q] = t.match(/^([\d.]+)-([\d.]+):(\d+)$/), f = path.join(tmp, i + '.webp');
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-ss', de, '-t', String(ate - de), '-i', entrada, '-an', '-vf', `fps=${fps},scale=960:540:flags=lanczos:in_color_matrix=bt709:out_color_matrix=bt601:out_range=tv,format=yuv420p`,
    '-c:v', 'libwebp_anim', '-quality', q, '-compression_level', '6', '-loop', '0', '-threads', '3', f], { stdio: 'inherit' });
  if (r.status !== 0) process.exit(1);
  const b = readFileSync(f); let n = 0, tam = 0;
  for (let p = 12; p + 8 <= b.length;) {
    const nome = b.toString('latin1', p, p + 4), fim = p + 8 + b.readUInt32LE(p + 4) + (b.readUInt32LE(p + 4) & 1), pedaco = b.subarray(p, fim);
    if (nome === 'ANMF') { partes.push(pedaco); n++; tam += pedaco.length; }
    else if (!cabeca && nome === 'VP8X') cabeca = [pedaco];
    else if (cabeca?.length === 1 && nome === 'ANIM') cabeca.push(pedaco);
    p = fim;
  }
  console.log(`${de}-${ate} s, qualidade ${q}: ${n} quadros, ${(tam / 1e6).toFixed(2)} MB`);
}
rmSync(tmp, { recursive: true });
const corpo = Buffer.concat([Buffer.from('WEBP'), ...cabeca, ...partes]), topo = Buffer.alloc(8);
topo.write('RIFF'); topo.writeUInt32LE(corpo.length, 4);
writeFileSync(saida, Buffer.concat([topo, corpo]));
console.log(saida, ((corpo.length + 8) / 1e6).toFixed(2), 'MB');
