/**
 * Uygulama genelinde tarih/saat gösterimi için tek kaynak.
 *
 * Kurallar:
 *  - Tarih: GG.AA.YYYY  (ör. 27.11.2026)
 *  - Tarih + saat: GG.AA.YYYY SS:DD  (ör. 27.11.2026 23:19, 24 saatlik)
 *  - Saat: SS:DD  (ör. 23:19, 24 saatlik)
 *
 * Saat dilimi her zaman Europe/Istanbul'dur; tarayıcının yerel saati kullanılmaz.
 * Bu yardımcılar yalnızca ekrana yazılan metni biçimlendirir; veritabanına veya
 * <input type="date"> alanlarına giden YYYY-AA-GG değerlerini değiştirmez.
 */

const TIME_ZONE = 'Europe/Istanbul';

const dateFormatter = new Intl.DateTimeFormat('tr-TR', {
  timeZone: TIME_ZONE,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

const timeFormatter = new Intl.DateTimeFormat('tr-TR', {
  timeZone: TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export type DateInput = string | number | Date | null | undefined;

function toDate(value: DateInput): Date | null {
  if (value === null || value === undefined || value === '') return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function parts(formatter: Intl.DateTimeFormat, date: Date): Record<string, string> {
  const result: Record<string, string> = {};
  for (const part of formatter.formatToParts(date)) {
    if (part.type !== 'literal') result[part.type] = part.value;
  }
  return result;
}

/** YYYY-AA-GG (veya GG.AA.YYYY) gelen saf tarih metnini saat kaydırmadan çözer. */
function parseDateOnly(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (iso) return `${iso[3]}.${iso[2]}.${iso[1]}`;
  const tr = /^(\d{2})[./-](\d{2})[./-](\d{4})$/.exec(value.trim());
  if (tr) return `${tr[1]}.${tr[2]}.${tr[3]}`;
  return null;
}

/** Tarihi her zaman GG.AA.YYYY olarak gösterir. */
export function formatDateTR(value: DateInput, fallback = '—'): string {
  const dateOnly = parseDateOnly(value);
  if (dateOnly) return dateOnly;
  const date = toDate(value);
  if (!date) return fallback;
  const p = parts(dateFormatter, date);
  return `${p.day}.${p.month}.${p.year}`;
}

/** Tarih + saati her zaman GG.AA.YYYY SS:DD (24 saatlik) olarak gösterir. */
export function formatDateTimeTR(value: DateInput, fallback = '—'): string {
  const dateOnly = parseDateOnly(value);
  if (dateOnly) return `${dateOnly} 00:00`;
  const date = toDate(value);
  if (!date) return fallback;
  const d = parts(dateFormatter, date);
  const t = parts(timeFormatter, date);
  return `${d.day}.${d.month}.${d.year} ${t.hour}:${t.minute}`;
}

/** Saati her zaman SS:DD (24 saatlik) olarak gösterir. */
export function formatTimeTR(value: DateInput = new Date(), fallback = '—'): string {
  const date = toDate(value);
  if (!date) return fallback;
  const t = parts(timeFormatter, date);
  return `${t.hour}:${t.minute}`;
}
