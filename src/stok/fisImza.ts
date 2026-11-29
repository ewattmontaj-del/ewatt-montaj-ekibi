// Dört fiş türünde (Stok Çıkışı, Parça Çıkışı, Cihaz Sicili, Teknik Servis) ortak kullanılan
// dijital imza verisi ve PDF/önizleme HTML yardımcıları.
// İmza verisi yalnızca PDF'e gömülmez; Supabase `fis_imzalar` tablosunda da saklanır.

import { formatDateTimeTR } from '../utils/dateFormat';

export type FisImzaBelgeTuru =
  | 'stok_cikis'
  | 'parca_cikis'
  | 'cihaz_sicil'
  | 'teknik_servis';

export interface FisImzaVerisi {
  editorSignatureBase64: string;
  receiverSignatureBase64: string;
  /** ISO 8601; PDF'te GG.AA.YYYY SS:DD olarak gösterilir. */
  signedAt: string;
  /** Düzenleyen / Müşteri alanlarından otomatik doldurulan imza sahipleri. */
  signedByName: string;
}

/** Yalnızca güvenli data URL'leri HTML'e kabul et; kullanıcı verisi kaçışlanır. */
function guvenliDataUrl(value: string | null | undefined): string {
  const dataUrl = String(value ?? '').trim();
  return /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(dataUrl) ? dataUrl : '';
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * İmza kutusuna, en-boy oranı korunacak şekilde ortalanmış PNG/JPEG görseli
 * ekler. İmza yoksa mevcut "(İmza)" ipucu korunur; fiş yerleşimi değişmez.
 */
export function imzaGorselHtml(
  dataUrl: string | null | undefined,
  label = 'İmza',
  bosIpucu = '(İmza)'
): string {
  const safe = guvenliDataUrl(dataUrl);
  if (!safe) return `<div class="sign-hint">${escapeHtml(bosIpucu)}</div>`;
  return `<img class="sign-image" src="${safe}" alt="${escapeHtml(label)}" />`;
}

/** İmza kutusunun hemen altına küçük tarih-saat damgası. */
export function imzaZamaniHtml(signedAt: string | null | undefined): string {
  if (!signedAt) return '';
  return `<div class="sign-time">${escapeHtml(formatDateTimeTR(signedAt, '—'))}</div>`;
}

/** Veritabanındaki imza sahiplerini tek alan olarak özetler. */
export function imzaSahibiAdi(editorName: string, receiverName: string): string {
  const duzenleyen = String(editorName ?? '').trim() || '—';
  const musteri = String(receiverName ?? '').trim() || '—';
  return `Düzenleyen: ${duzenleyen} · Teslim Alan: ${musteri}`;
}
