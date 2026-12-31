import { Color, Shape } from 'three';

const { sin, min, max, floor } = Math;
export const suave = (x) => { const p = min(1, max(0, x)); return p * p * (3 - 2 * p); }, AMBAR = '#ffb757', NOITE = [20.5, 4.6];
/** What every house shares: the window (its middle, its sill, its width and height, and the crossbar), the lamp and the seat, in metres. */
export const JANELA = { x: -0.5, y: 0.985, z: -1, l: 0.46, a: 0.73, corte: 0.12, trave: 0.455 }, LANTERNA = [0.235, 1.6, -0.9];
export const BANCO = { x: -0.46, y: 0.85, z: -0.8 };
export const sorte = (n) => { const x = sin(n * 127.1 + 11.7) * 43758.5453; return x - floor(x); };
const tinta = new Color(); export const misto = (a, b, k) => `#${tinta.set(a).lerp(new Color(b), k).getHexString()}`;
/** The sky of a house at an hour, between the two lines of its table around it. */
export function ceuDe(CEUS, hora) { const i = max(1, CEUS.findIndex(([h]) => h >= hora)), a = CEUS[i - 1], b = CEUS[i], k = suave((hora - a[0]) / (b[0] - a[0])); return b.slice(1).map((v, j) => (typeof v === 'number' ? a[j + 1] + (v - a[j + 1]) * k : misto(a[j + 1], v, k))); }
export const ehNoite = (hora) => hora > NOITE[0] || hora < NOITE[1];
/** The sun crosses the sky from one hour to the other: how far it is, from 0 to 1, or nothing at night. */
export const solDe = (hora) => (hora > 5.8 && hora < 18.7 ? (hora - 5.8) / 12.9 : undefined);
export const forma = (pontos) => { const s = new Shape(); pontos.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y))); s.closePath(); return s; };
