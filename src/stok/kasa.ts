// Kasa (kutu) parçaları için ortak yardımcılar.
// Renk opsiyoneldir ve serbest yazılabilir; veritabanına yeni kolon eklenmez,
// renk parça adının içine yazılır (örn. "PT-22EC Siyah Kasa").
// Renk boş bırakılırsa yalnızca temel ad kaydedilir.

export const KASA_TURU = 'kutu';

export const KASA_RENK_ONERILERI = [
  'Siyah',
  'Beyaz',
  'Gri',
  'Pembe',
  'Yeşil',
  'Mavi',
  'Kırmızı',
  'Sarı',
  'Turuncu',
] as const;

export function isKasaPart(part: { tur: string } | string | null | undefined): boolean {
  const tur = typeof part === 'string' ? part : part?.tur;
  const raw = String(tur ?? '').trim().toLocaleLowerCase('tr-TR');
  return raw === 'kutu' || raw === 'kasa';
}

function trFold(s: string): string {
  return (s || '')
    .replace(/İ/g, 'i')
    .replace(/I/g, 'ı')
    .toLocaleLowerCase('tr-TR')
    .trim();
}

function titleCaseTr(s: string): string {
  const t = (s || '').trim().replace(/\s+/g, ' ');
  if (!t) return '';
  return t
    .split(' ')
    .map((w) => {
      if (!w) return w;
      const first = w.charAt(0).toLocaleUpperCase('tr-TR');
      const rest = w.slice(1).toLocaleLowerCase('tr-TR');
      return first + rest;
    })
    .join(' ');
}

/** Kullanıcı girdisini temizler; boşsa null döner. */
export function normalizeKasaRenk(renk: string | null | undefined): string | null {
  const temiz = (renk ?? '').trim().replace(/\s+/g, ' ');
  return temiz || null;
}

export interface KasaBilgisi {
  /** Renk/ "Kasa" eki çıkarılmış temel ad. */
  temelAd: string;
  /** Serbest renk (opsiyonel). */
  renk: string;
}

/**
 * Kasa parça adından temel ad ve rengi ayırır.
 * - "PT-22EC SİYAH KASA" -> { temelAd: "PT-22EC", renk: "Siyah" }
 * - "PT-22EC Pembe Kasa"  -> { temelAd: "PT-22EC", renk: "Pembe" }
 * - "PT-22EC"             -> { temelAd: "PT-22EC", renk: "" } (renk yok/ayırt edilemedi)
 *
 * Bilinen renkler öncelikli eşleşir; bilinmeyen serbest renklerde sondaki kelime
 * renk kabul edilir (temel ad kalıyorsa).
 */
export function parseKasaBilgisi(ad: string): KasaBilgisi {
  const raw = (ad || '').trim().replace(/\s+/g, ' ');
  if (!raw) return { temelAd: '', renk: '' };

  const kasaSonu = raw.match(/^(.*?)(?:\s+)kasa\s*$/i);
  if (!kasaSonu) {
    // "Kasa" eki yoksa tamamını temel ad kabul et.
    return { temelAd: raw, renk: '' };
  }

  const before = (kasaSonu[1] || '').trim();
  if (!before) return { temelAd: '', renk: '' };

  const beforeFold = trFold(before);

  // 1) Bilinen renk önerilerinden sondaki eşleşmeyi bul (en uzun eşleşme).
  let matched: { renk: string; start: number } | null = null;
  for (const onerilen of KASA_RENK_ONERILERI) {
    const oFold = trFold(onerilen);
    if (!oFold) continue;
    if (beforeFold === oFold) {
      // Ad sadece renkten ibaretse temel ad boş kalır, renk alınır.
      const start = 0;
      if (!matched || onerilen.length > matched.renk.length) matched = { renk: onerilen, start };
      continue;
    }
    const suffix = ' ' + oFold;
    if (beforeFold.endsWith(suffix)) {
      const start = before.length - oFold.length;
      if (!matched || onerilen.length > matched.renk.length) {
        matched = { renk: onerilen, start };
      }
    }
  }

  if (matched) {
    const temelAd = before.slice(0, matched.start).trim();
    return { temelAd, renk: matched.renk };
  }

  // 2) Bilinmeyen serbest renk: "Kasa"dan önceki son kelimeyi renk say (temel ad kalıyorsa).
  const parts = before.split(' ');
  if (parts.length >= 2) {
    const renkHam = parts[parts.length - 1];
    const temelAd = parts.slice(0, -1).join(' ').trim();
    if (temelAd) {
      return { temelAd, renk: titleCaseTr(renkHam) };
    }
  }

  // Tek kelime + "Kasa" ve bilinen renk değil: veri kaybını önlemek için adı olduğu gibi koru.
  return { temelAd: raw, renk: '' };
}

/** Kasa parça adını temel ad + opsiyonel renkten üretir. */
export function kasaAdiOlustur(temelAd: string, renk: string | null | undefined): string {
  let temel = (temelAd || '').trim().replace(/\s+/g, ' ');
  const r = normalizeKasaRenk(renk);
  // Renk eklenecekse temel adın sonundaki "Kasa" ekini temizle (çiftlemeyi önle).
  if (r) {
    temel = temel.replace(/(?:\s+)kasa\s*$/i, '').trim();
  }
  if (!temel && !r) return '';
  if (!temel) return r ? `${titleCaseTr(r)} Kasa` : '';
  // Renk yoksa temel adı olduğu gibi döndür (kullanıcı "Kasa" yazdıysa koru).
  if (!r) return (temelAd || '').trim().replace(/\s+/g, ' ');
  // Rengi kullanıcının yazdığı gibi koru (trim+boşluk normalize).
  const renkTemiz = (renk || '').trim().replace(/\s+/g, ' ');
  return `${temel} ${renkTemiz} Kasa`.replace(/\s+/g, ' ').trim();
}

/** Listede rozet için gösterilecek renk etiketi. */
export function kasaRenkEtiketi(renk: string | null | undefined): string | null {
  const r = normalizeKasaRenk(renk);
  return r;
}
