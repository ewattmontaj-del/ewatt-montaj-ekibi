/**
 * Sahada müşteri adı henüz bilinmiyorken çıkış yapılabilmesi için kullanılan
 * ortak sabit ve eşleştirme yardımcıları.
 *
 * Bu değer normal bir müşteri adı olarak `stok_islemler.musteri_adi` ve
 * `stok_cihazlar.musteri_adi` alanlarına yazılır; fiş/stok hareketi kayıtları
 * `islem_id` üzerinden aynı ismi okur. Gerçek ad girildiğinde ilgili kayıtlar
 * güncellenir ve sonradan yazdırılan fişte gerçek müşteri adı çıkar.
 */

export const BEKLEYEN_MUSTERI_ADI = 'Müşteri Adı Bekleniyor';

/** Kaydın müşteri adı henüz girilmemiş yer tutucu mu olduğunu kontrol eder. */
export function isBekleyenMusteriAdi(value?: string | null): boolean {
  return String(value ?? '')
    .trim()
    .toLocaleLowerCase('tr-TR') === BEKLEYEN_MUSTERI_ADI.toLocaleLowerCase('tr-TR');
}
