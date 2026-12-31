import { Matrix4, Vector3 } from 'three';

const { min, max } = Math;
/** Osso de pano: a roupa traz o dela, tenha quem veste um com o mesmo nome ou não. */
export const PANO = /Skirt|^Sleeve_|^Lap|^Tail_|^Trim_/;
/** Tão perto de um ponto da pele, em metros ao quadrado, só ele conta. */
const PERTO = 1e-4;
/** Quantos pontos do pano por vez: a página não trava enquanto a roupa é ajustada. */
const LOTE = 1500;

/**
 * Roupa cortada em outro corpo, na medida de quem veste: cada ponto vai para onde a pele embaixo dele está no corpo novo. As mesmas regras do pet, em `fit.blood`.
 * `de` e `para`: os mesmos pontos da pele nos dois corpos. Devolve a função que diz quanto um ponto anda.
 */
export function ajuste(de, para) {
  const a = de.array, n = de.count, b = para.array;
  return (x, y, z, sai) => {
    let sx = 0, sy = 0, sz = 0, soma = 0;
    for (let i = 0, k = 0; i < n; i += 1, k += 3) { const p = x - a[k], q = y - a[k + 1], r = z - a[k + 2], d = 1 / (p * p + q * q + r * r + PERTO), w = d * d * d; soma += w; sx += w * (b[k] - a[k]); sy += w * (b[k + 1] - a[k + 1]); sz += w * (b[k + 2] - a[k + 2]); }
    return sai.set(x + sx / soma, y + sy / soma, z + sz / soma);
  };
}

/** Leva a malha para a medida, aos poucos. */
export async function ajustarMalha(geometria, mede, esperar) {
  const lugares = geometria.attributes.position, p = new Vector3();
  for (let i = 0; i < lugares.count; i += 1) { mede(lugares.getX(i), lugares.getY(i), lugares.getZ(i), p); lugares.setXYZ(i, p.x, p.y, p.z); if (i % LOTE === LOTE - 1) await esperar(); }
  lugares.needsUpdate = true;
}

/** Tira o que estava na cabeça da outra: foi feito em volta de outro cabelo. `naCabeca(osso)`. */
export function semCabeca(malha, naCabeca) {
  const { skinIndex: quais, skinWeight: pesos } = malha.geometry.attributes, fora = malha.skeleton.bones.map(naCabeca), indice = malha.geometry.index, fica = [];
  const sai = (i) => { let c = 0; for (let k = 1; k < 4; k += 1) if (pesos.getComponent(i, k) > pesos.getComponent(i, c)) c = k; return fora[quais.getComponent(i, c)]; };
  if (!fora.some(Boolean)) return;
  for (let t = 0; t < indice.count; t += 3) { const tres = [indice.getX(t), indice.getX(t + 1), indice.getX(t + 2)]; if (!tres.some(sai)) fica.push(...tres); }
  if (fica.length !== indice.count) malha.geometry.setIndex(fica);
}
export const paraOsso = (lugar) => new Matrix4().makeTranslation(-lugar.x, -lugar.y, -lugar.z);

/** O azul e o violeta de uma roupa de gelo viram vinho em quem é de sangue; branco, dourado e preto ficam. A mesma conta de `in_blood`, em `model.blood`. */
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
