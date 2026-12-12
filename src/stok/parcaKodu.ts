// Tedarikçi firma / malzeme kodu ortak yardımcıları.
// Yeni kayıtlarda kod stok_parts.kod kolonunda tutulur. Eski aksesuar
// kayıtlarında kod parça adının sonundaki [KOD] eki olarak saklanırdı;
// bu yardımcılar eski kayıtları da sorunsuz okur.

const KOD_SON_EK = /\s*\[([^\]]+)\]\s*$/;

/** Kayıt standardı: baştaki/sonundaki boşlukları temizle + büyük harf. */
export function normalizeParcaKodu(kod: string | null | undefined): string | null {
  const temiz = (kod ?? '').trim().toUpperCase();
  return temiz || null;
}

/** Kod kolonunu okur; yoksa eski [KOD] ad ekine dönerek geriye dönük uyum sağlar. */
export function parcaKodu(
  part: { ad?: string; kod?: string | null } | null | undefined
): string | null {
  if (!part) return null;
  const kolonKodu = normalizeParcaKodu(part.kod);
  if (kolonKodu) return kolonKodu;
  const eslesen = (part.ad || '').match(KOD_SON_EK);
  return eslesen ? normalizeParcaKodu(eslesen[1]) : null;
}

/** Liste ve formlarda gösterilecek temiz ad (eski [KOD] eki çıkarılır). */
export function parcaGorunenAd(part: { ad: string; kod?: string | null }): string {
  if (!parcaKodu(part)) return part.ad;
  return part.ad.replace(KOD_SON_EK, '').trim();
}

/** Seçici etiketi: "Ana Kart [PCB-22E-V2]" — yanlış revizyon seçimini önler. */
export function parcaSecimEtiketi(part: { ad: string; kod?: string | null }): string {
  const kod = parcaKodu(part);
  const ad = parcaGorunenAd(part) || part.ad;
  return kod ? `${ad} [${kod}]` : ad;
}
