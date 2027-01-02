import { Matrix4, Vector3 } from 'three';

const { min, max } = Math;
/** Cloth bone: the outfit brings its own, whether the wearer has one with the same name or not. */
export const PANO = /Skirt|^Sleeve_|^Lap|^Tail_|^Trim_/;
/** This close to a skin point, in metres squared, only it counts. */
const PERTO = 1e-4;
/** How many cloth points at a time: the page does not freeze while the outfit is fitted. */
const LOTE = 1500;

/**
 * Outfit cut on another body, fitted to the wearer: each point goes to where the skin under it is on the new body. Same rules as the pet, in `fit.blood`.
 * `de` and `para`: the same skin points on both bodies. Returns the function that tells how much a point moves.
 */
export function ajuste(de, para) {
  const a = de.array, n = de.count, b = para.array;
  return (x, y, z, sai) => {
    let sx = 0, sy = 0, sz = 0, soma = 0;
    for (let i = 0, k = 0; i < n; i += 1, k += 3) { const p = x - a[k], q = y - a[k + 1], r = z - a[k + 2], d = 1 / (p * p + q * q + r * r + PERTO), w = d * d * d; soma += w; sx += w * (b[k] - a[k]); sy += w * (b[k + 1] - a[k + 1]); sz += w * (b[k + 2] - a[k + 2]); }
    return sai.set(x + sx / soma, y + sy / soma, z + sz / soma);
  };
}

/** Brings the mesh to size, a bit at a time. */
export async function ajustarMalha(geometria, mede, esperar) {
  const lugares = geometria.attributes.position, p = new Vector3();
  for (let i = 0; i < lugares.count; i += 1) { mede(lugares.getX(i), lugares.getY(i), lugares.getZ(i), p); lugares.setXYZ(i, p.x, p.y, p.z); if (i % LOTE === LOTE - 1) await esperar(); }
  lugares.needsUpdate = true;
}

/** Removes what was on the other one's head: it was made around different hair. `naCabeca(osso)`. */
export function semCabeca(malha, naCabeca) {
  const { skinIndex: quais, skinWeight: pesos } = malha.geometry.attributes, fora = malha.skeleton.bones.map(naCabeca), indice = malha.geometry.index, fica = [];
  const sai = (i) => { let c = 0; for (let k = 1; k < 4; k += 1) if (pesos.getComponent(i, k) > pesos.getComponent(i, c)) c = k; return fora[quais.getComponent(i, c)]; };
  if (!fora.some(Boolean)) return;
  for (let t = 0; t < indice.count; t += 3) { const tres = [indice.getX(t), indice.getX(t + 1), indice.getX(t + 2)]; if (!tres.some(sai)) fica.push(...tres); }
  if (fica.length !== indice.count) malha.geometry.setIndex(fica);
}
export const paraOsso = (lugar) => new Matrix4().makeTranslation(-lugar.x, -lugar.y, -lugar.z);

/** Blue and violet of an ice outfit become wine red on someone of blood; white, gold and black stay. Same calculation as `in_blood`, in `model.blood`. */
export function tingir(materiais) {
  const vistas = new Set(), quente = (c) => { if (c && c.b > c.r) c.setRGB(c.b, c.g, c.r); };
  for (const m of materiais) {
    for (const c of [m.color, m.shadeColorFactor, m.outlineColorFactor]) quente(c);
    for (const f of [m.map, m.shadeMultiplyTexture]) {
      if (!f || vistas.has(f.source)) continue; vistas.add(f.source); const { width: l, height: a } = f.image, tela = new OffscreenCanvas(l, a), t = tela.getContext('2d', { willReadFrequently: true }); t.drawImage(f.image, 0, 0); const foto = t.getImageData(0, 0, l, a), d = foto.data;
      for (let i = 0; i < d.length; i += 4) {
        const maior = max(d[i], d[i + 1], d[i + 2]); if (!maior || d[i + 2] < maior) continue;
        const cor = (maior - min(d[i], d[i + 1], d[i + 2])) / maior, k = min(1, max(0, (cor - 0.07) / 0.15)), forte = min(1, cor * 0.5 + 0.62 * k * k * (3 - 2 * k)), fundo = maior * (1 - 0.52 * forte);
        d[i] = fundo; d[i + 1] = fundo * (1 - min(1.35 * forte, 0.94)); d[i + 2] = fundo * (1 - min(1.15 * forte, 0.8));
      }
      t.putImageData(foto, 0, 0); f.source.data = tela; f.source.needsUpdate = true; f.needsUpdate = true;
    }
  }
}
