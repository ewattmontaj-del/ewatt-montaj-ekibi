/**
 * Temiz şeffaf EWatt ana logosunu üretir.
 *
 * Kaynak görseldeki dama/gri/beyaz arka plan pikselleri (alpha <= 2,
 * şeffaf ama RGB'de dama artığı taşıyan pikseller) tamamen silinir;
 * yeşil-mavi EWatt amblemi, araba ikonu ve koyu STK • MFG • SRV yazısı
 * antialiasing kenarlarıyla birlikte keskin biçimde korunur.
 * Ardından şeffaf kenar boşlukları kırpılarak tek logo kaynağı elde edilir.
 *
 * Kullanım: node scripts/clean-ewatt-logo.mjs <kaynak-png>
 */
import fs from 'node:fs';
import { PNG } from 'pngjs';

const source = process.argv[2];
const target = 'public/ewatt-logo.png';
if (!source || !fs.existsSync(source)) {
  throw new Error(`Kaynak logo bulunamadi: ${source}`);
}

const src = PNG.sync.read(fs.readFileSync(source));
const { width, height, data } = src;

let minX = width;
let minY = height;
let maxX = -1;
let maxY = -1;

for (let y = 0; y < height; y++) {
  for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 4;
    const a = data[i + 3];
    if (a <= 2) {
      // Dama / gri / beyaz arka plan artığı: tamamen şeffaf, RGB sıfırlı.
      data[i] = 0;
      data[i + 1] = 0;
      data[i + 2] = 0;
      data[i + 3] = 0;
      continue;
    }
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
}

if (maxX < 0) throw new Error('Kaynak görselde logo pikseli bulunamadi.');

const pad = 4;
const left = Math.max(0, minX - pad);
const top = Math.max(0, minY - pad);
const right = Math.min(width, maxX + 1 + pad);
const bottom = Math.min(height, maxY + 1 + pad);
const outWidth = right - left;
const outHeight = bottom - top;
const out = new PNG({ width: outWidth, height: outHeight });

for (let y = 0; y < outHeight; y++) {
  const srcOffset = ((top + y) * width + left) * 4;
  const dstOffset = y * outWidth * 4;
  data.copy(out.data, dstOffset, srcOffset, srcOffset + outWidth * 4);
}

fs.writeFileSync(target, PNG.sync.write(out, { colorType: 6 }));
console.log(`TEMIZ LOGO: ${target} (${outWidth}x${outHeight}, icerik ${maxX - minX + 1}x${maxY - minY + 1})`);
