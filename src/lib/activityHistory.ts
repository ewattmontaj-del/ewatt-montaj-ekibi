/**
 * İŞLEM GEÇMİŞİ için birleşik okuma katmanı.
 * ------------------------------------------------------------------
 * Mevcut tablolara yazmaz; yalnızca okur:
 *   - audit_logs      (teknik servis / kargo / sipariş / onay kayıtları)
 *   - stok_hareketler (stok, üretim, satış, düzeltme hareketleri)
 *   - stok_islemler   (fiş numaralı işlemler)
 *   - stok_cihazlar   (seri no ve müşteri çıkışları)
 *
 * Bir kaynak hata verirse diğer kaynaklardan gelen kayıtlar gösterilmeye
 * devam eder; hata mesajları ayrıca döndürülür.
 */
import { getAuditLogs, type AuditLog as AuditLogRow } from './access';
import { isBekleyenMusteriAdi } from '../stok/musteriAdiBekleniyor';
import { fetchDevices, fetchMovements, fetchTransactions } from '../stok/stokApi';
import type { StokCihaz, StokHareket, StokIslem } from '../stok/types';

export type ActivityModule =
  | 'Teknik Servis'
  | 'Stok'
  | 'Üretim'
  | 'Fiş'
  | 'Sipariş'
  | 'Müşteri';

export interface UnifiedActivity {
  id: string;
  /** ISO tarih; listeleme en yeni üstte olacak şekilde sıralanır. */
  time: string;
  module: ActivityModule;
  actionType: string;
  description: string;
  user: string;
  /** Seri no, fiş no, takip no veya kayıt kimliği. */
  reference: string | null;
  source: 'audit' | 'stok_hareket' | 'stok_islem' | 'stok_cihaz';
  /** Detayda eski/yeni değişim gösterilebilen audit_logs satırları. */
  audit?: AuditLogRow;
  /** "Müşteri Adı Bekleniyor" ile oluşturulmuş kayıtların gerçek ad giriş hedefi. */
  bekleyenMusteri?: {
    islemId?: string | null;
    faturaNo?: string | null;
    mevcutAd?: string | null;
  };
}

export interface ActivityLoadResult {
  activities: UnifiedActivity[];
  errors: string[];
}

const ACTION_LABELS: Record<string, string> = {
  create: 'Ekleme',
  update: 'Düzenleme',
  delete: 'Silme',
  approve: 'Onay',
  reject: 'Red',
};

const TABLE_LABELS: Record<string, string> = {
  devices: 'Cihaz',
  customers: 'Müşteri',
  jobs: 'Sipariş',
  device_prices: 'Cihaz Fiyatı',
  stock_movements: 'Stok Hareketi',
  profiles: 'Kullanıcı',
};

const REASON_LABELS: Record<string, string> = {
  uretim: 'Üretim',
  satis: 'Satış',
  duzeltme: 'Düzeltme',
  sayim: 'Sayım',
  giris: 'Stok Girişi',
  koli: 'Koli Hareketi',
};

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

const text = (value: unknown): string => {
  if (value === null || value === undefined || value === '') return '';
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  return String(value);
};

const firstText = (record: Record<string, unknown> | null, keys: string[]): string | null => {
  if (!record) return null;
  for (const key of keys) {
    const value = text(record[key]);
    if (value) return value;
  }
  return null;
};

const customerName = (record: Record<string, unknown> | null): string | null =>
  firstText(asRecord(record?.customers), ['ad_soyad', 'full_name', 'name']) ||
  firstText(record, ['ad_soyad', 'musteri_adi', 'customer_name', 'musteriAdi', 'full_name']);

const changedKeys = (oldData: unknown, newData: unknown): string[] => {
  const oldRecord = asRecord(oldData) ?? {};
  const newRecord = asRecord(newData) ?? {};
  return Array.from(new Set([...Object.keys(oldRecord), ...Object.keys(newRecord)])).filter(
    (key) => JSON.stringify(oldRecord[key] ?? null) !== JSON.stringify(newRecord[key] ?? null)
  );
};

const changedValue = (
  key: string,
  oldData: unknown,
  newData: unknown
): { old: string; next: string } => {
  const oldRecord = asRecord(oldData) ?? {};
  const newRecord = asRecord(newData) ?? {};
  return { old: text(oldRecord[key]), next: text(newRecord[key]) };
};

/**
 * Stok kayıtlarında işlemi yapan kullanıcı adı.
 * `stok_hareketler` / `stok_cihazlar` satırında `olusturan` boş kaldığında
 * ilişkili fişin (`stok_islemler`) düzenleyen / teslim eden bilgisine düşer.
 */
const stokActor = (...kaynaklar: (string | null | undefined)[]): string => {
  for (const kaynak of kaynaklar) {
    const ad = text(kaynak).trim();
    if (ad) return ad;
  }
  return 'Sistem';
};

const pickReference = (...records: (Record<string, unknown> | null)[]): string | null => {
  for (const record of records) {
    const value = firstText(record, [
      'seri_no',
      'seriNo',
      'fatura_no',
      'fisNo',
      'takip_no',
      'tracking_code',
      'kargo_takip_no',
      'tracking_number',
    ]);
    if (value) return value;
  }
  return null;
};

const auditModule = (log: AuditLogRow, keys: string[]): ActivityModule => {
  if (log.table_name === 'jobs') return 'Sipariş';
  if (
    log.table_name === 'customers' ||
    keys.some((key) => key.startsWith('customers') || ['ad_soyad', 'telefon', 'adres'].includes(key))
  ) {
    return 'Müşteri';
  }
  if (log.table_name === 'device_prices' || log.table_name === 'stock_movements') return 'Stok';
  if (log.table_name === 'profiles') return 'Müşteri';
  return 'Teknik Servis';
};

const fromAudit = (log: AuditLogRow): UnifiedActivity => {
  const oldData = asRecord(log.old_data);
  const newData = asRecord(log.new_data);
  const keys = changedKeys(oldData, newData);
  const actionLabel = ACTION_LABELS[log.action] ?? 'İşlem';
  const tableLabel = TABLE_LABELS[log.table_name] ?? log.table_name;
  const module = auditModule(log, keys);

  let actionType = actionLabel;
  let description = `${tableLabel} kaydı ${actionLabel.toLocaleLowerCase('tr-TR')}`;

  if (log.table_name === 'devices' && log.action === 'update') {
    const shippingKeys = ['kargo_firmasi', 'kargo_takip_no', 'shipping_carrier', 'tracking_number', 'shipped_at'];
    const statusChange = changedValue('durum', oldData, newData);
    const hasShipping = keys.some((key) => shippingKeys.includes(key));
    const delivery = changedValue('received_at', oldData, newData);

    if (hasShipping && statusChange.next) {
      actionType = 'Kargo';
      const carrier =
        firstText(newData, ['kargo_firmasi', 'shipping_carrier']) ||
        firstText(oldData, ['kargo_firmasi', 'shipping_carrier']) ||
        'Kargo firması';
      const tracking =
        firstText(newData, ['kargo_takip_no', 'tracking_number']) ||
        firstText(oldData, ['kargo_takip_no', 'tracking_number']);
      description = `${carrier}${tracking ? ` · Takip No: ${tracking}` : ''} · Durum: ${statusChange.next}`;
    } else if (delivery.next && !delivery.old) {
      actionType = 'Teslim';
      description = `Müşteri teslim onayı · Durum: ${statusChange.next || 'Teslim Edildi'}`;
    } else if (statusChange.old !== statusChange.next && statusChange.next) {
      actionType = 'Durum Değişikliği';
      description = `Durum: ${statusChange.old || '—'} → ${statusChange.next}`;
    } else if (customerName(newData)) {
      actionType = 'Müşteri Kaydı';
      description = `Müşteri: ${customerName(newData)}`;
    } else {
      actionType = 'Cihaz Güncelleme';
    }
  } else if (module === 'Müşteri' && customerName(newData)) {
    actionType =
      log.action === 'approve'
        ? 'Müşteri Onayı'
        : log.action === 'create'
          ? 'Müşteri Ekleme'
          : 'Müşteri Güncelleme';
    description = `Müşteri: ${customerName(newData)}`;
  } else if (module === 'Sipariş') {
    actionType = 'Sipariş İşlemi';
    const orderCustomer = firstText(newData, ['customer_name', 'musteri_adi']) || firstText(oldData, ['customer_name', 'musteri_adi']);
    description = `${tableLabel} ${actionLabel.toLocaleLowerCase('tr-TR')}${orderCustomer ? ` · ${orderCustomer}` : ''}`;
  } else if (module === 'Fiş') {
    actionType = 'Fiş';
  }

  return {
    id: `audit-${log.id}`,
    time: log.created_at,
    module,
    actionType,
    description,
    user: text(log.actor_name) || text(log.actor_email) || 'Kullanıcı bilgisi yok',
    reference: pickReference(newData, oldData) || `#${String(log.record_id).slice(0, 12)}`,
    source: 'audit',
    audit: log,
  };
};

const fromStokHareket = (hareket: StokHareket, islem: StokIslem | null): UnifiedActivity => {
  const neden = (hareket.neden || '').toLocaleLowerCase('tr-TR');
  const reasonLabel = REASON_LABELS[neden] ?? hareket.neden ?? 'Stok Hareketi';
  const partName = hareket.stok_parts?.ad || hareket.stok_models?.kisa_ad || 'Stok kaydı';
  const amount = Number(hareket.miktar ?? 0);

  let module: ActivityModule = 'Stok';
  let actionType = reasonLabel;

  if (neden === 'uretim') {
    module = 'Üretim';
    actionType = 'Üretim';
  } else if (neden === 'satis') {
    actionType =
      islem?.hedef === 'parca_satis'
        ? 'Parça Çıkışı'
        : islem?.hedef === 'musteriye'
          ? 'Hazır Cihaz Çıkışı'
          : 'Satış';
  } else if (neden === 'duzeltme' || neden === 'sayim') {
    actionType = neden === 'sayim' ? 'Sayım Düzeltmesi' : 'Düzeltme';
  } else if (neden === 'giris') {
    actionType = 'Stok Girişi';
  } else if (neden === 'koli') {
    actionType = 'Koli Hareketi';
  }

  const details = [hareket.sebep, hareket.aciklama].filter(Boolean).join(' · ');
  const description = [
    `${partName} · ${amount > 0 ? '+' : ''}${amount}`,
    islem?.musteri_adi ? `Müşteri: ${islem.musteri_adi}` : '',
    details,
  ]
    .filter(Boolean)
    .join(' · ');

  return {
    id: `stok-hareket-${hareket.id}`,
    time: hareket.created_at,
    module,
    actionType,
    description,
    user: stokActor(hareket.olusturan, islem?.olusturan, islem?.teslim_eden),
    reference:
      islem?.fatura_no ||
      firstText(asRecord(islem), ['fatura_no']) ||
      (islem?.seri_nolar?.[0] ?? null) ||
      (hareket.islem_id ? `İşlem: ${hareket.islem_id}` : null),
    source: 'stok_hareket',
    bekleyenMusteri:
      islem && isBekleyenMusteriAdi(islem.musteri_adi)
        ? {
            islemId: islem.id,
            faturaNo: islem.fatura_no,
            mevcutAd: islem.musteri_adi,
          }
        : undefined,
  };
};

const fromStokIslem = (islem: StokIslem): UnifiedActivity => {
  const hasFis = !!islem.fatura_no?.trim();
  const modelName = islem.stok_models?.tam_ad || islem.stok_models?.kisa_ad || 'Model';
  const kalemSayisi = islem.stok_islem_kalemleri?.length ?? 0;
  const toplamAdet = (islem.stok_islem_kalemleri ?? []).reduce(
    (sum, kalem) => sum + Number(kalem.miktar || 0),
    0
  );

  let module: ActivityModule = 'Stok';
  let actionType = 'Stok İşlemi';
  if (islem.hedef === 'tedarikci_mal_kabul') {
    actionType = 'Tedarikçi Mal Kabul';
  } else if (hasFis) {
    module = 'Fiş';
    actionType =
      islem.hedef === 'parca_satis'
        ? 'Parça Çıkış Fişi'
        : islem.hedef === 'musteriye'
          ? 'Hazır Cihaz Çıkış Fişi'
          : 'Fiş';
  } else if (islem.hedef === 'hazir_stok') {
    module = 'Üretim';
    actionType = 'Üretim';
  }

  const description = [
    `${modelName} · ${kalemSayisi} kalem${toplamAdet ? ` / ${toplamAdet} adet` : ''}`,
    islem.tedarikci ? `Tedarikçi: ${islem.tedarikci}` : '',
    islem.musteri_adi ? `Müşteri: ${islem.musteri_adi}` : '',
    islem.not_metni || '',
  ]
    .filter(Boolean)
    .join(' · ');

  return {
    id: `stok-islem-${islem.id}`,
    time: islem.created_at,
    module,
    actionType,
    description,
    user: stokActor(islem.olusturan, islem.teslim_eden),
    reference: islem.fatura_no || islem.seri_nolar?.[0] || `İşlem: ${islem.id}`,
    source: 'stok_islem',
    bekleyenMusteri: isBekleyenMusteriAdi(islem.musteri_adi)
      ? {
          islemId: islem.id,
          faturaNo: islem.fatura_no,
          mevcutAd: islem.musteri_adi,
        }
      : undefined,
  };
};

const fromStokCihaz = (cihaz: StokCihaz, islem: StokIslem | null = null): UnifiedActivity => {
  const durum = (cihaz.durum || '').toLocaleLowerCase('tr-TR');
  const modelName = cihaz.stok_models?.tam_ad || cihaz.stok_models?.kisa_ad || 'Cihaz';
  const musteriyeCikti = durum === 'musteride' || !!cihaz.musteri_adi;

  let module: ActivityModule = 'Stok';
  let actionType = 'Cihaz Kaydı';
  if (musteriyeCikti) {
    module = 'Müşteri';
    actionType = 'Hazır Cihaz Çıkışı';
  } else if (durum === 'hazir_stok') {
    module = 'Üretim';
    actionType = 'Üretim / Seri Atama';
  }

  const description = [
    `${modelName} · Seri No: ${cihaz.seri_no}`,
    cihaz.musteri_adi ? `Müşteri: ${cihaz.musteri_adi}` : '',
    cihaz.fatura_no ? `Fiş No: ${cihaz.fatura_no}` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  return {
    id: `stok-cihaz-${cihaz.id}`,
    time: cihaz.uretim_tarihi,
    module,
    actionType,
    description,
    user: stokActor(cihaz.olusturan, islem?.olusturan, islem?.teslim_eden),
    reference: cihaz.seri_no || cihaz.fatura_no || `Cihaz: ${cihaz.id}`,
    source: 'stok_cihaz',
    bekleyenMusteri: isBekleyenMusteriAdi(cihaz.musteri_adi)
      ? {
          faturaNo: cihaz.fatura_no,
          mevcutAd: cihaz.musteri_adi,
        }
      : undefined,
  };
};

export async function loadUnifiedActivities(): Promise<ActivityLoadResult> {
  const [auditResult, hareketResult, islemResult, cihazResult] = await Promise.allSettled([
    getAuditLogs(),
    fetchMovements(300),
    fetchTransactions(200),
    fetchDevices(300),
  ]);

  const activities: UnifiedActivity[] = [];
  const errors: string[] = [];

  if (auditResult.status === 'fulfilled') {
    activities.push(...auditResult.value.map(fromAudit));
  } else {
    errors.push('Denetim kayıtları (audit_logs) yüklenemedi.');
  }

  let hareketler: StokHareket[] = [];
  if (hareketResult.status === 'fulfilled') {
    hareketler = hareketResult.value;
    activities.push(...hareketler.map((h) => fromStokHareket(h, null)));
  } else {
    errors.push('Stok hareketleri (stok_hareketler) yüklenemedi.');
  }

  let islemler: StokIslem[] = [];
  if (islemResult.status === 'fulfilled') {
    islemler = islemResult.value;
    activities.push(...islemler.map(fromStokIslem));
  } else {
    errors.push('İşlem / fiş kayıtları (stok_islemler) yüklenemedi.');
  }

  if (cihazResult.status === 'fulfilled') {
    activities.push(...cihazResult.value.map((cihaz) => fromStokCihaz(cihaz)));
  } else {
    errors.push('Seri no kayıtları (stok_cihazlar) yüklenemedi.');
  }

  // Stok hareketlerini ve cihaz kayıtlarını kendi fişleriyle eşleştirip
  // müşteri, fiş ve işlemi yapan kullanıcı bilgisini zenginleştir.
  if (islemler.length) {
    const islemById = new Map(islemler.map((islem) => [islem.id, islem]));
    const islemByFaturaNo = new Map<string, StokIslem>();
    const islemBySeriNo = new Map<string, StokIslem>();
    for (const islem of islemler) {
      if (islem.fatura_no) islemByFaturaNo.set(islem.fatura_no, islem);
      for (const seri of islem.seri_nolar || []) islemBySeriNo.set(seri, islem);
    }
    const hareketById = new Map(hareketler.map((hareket) => [hareket.id, hareket]));
    const cihazlar = cihazResult.status === 'fulfilled' ? cihazResult.value : [];
    const cihazById = new Map(cihazlar.map((cihaz) => [cihaz.id, cihaz]));

    for (const activity of activities) {
      if (activity.source === 'stok_hareket') {
        const hareket = hareketById.get(activity.id.replace('stok-hareket-', ''));
        if (!hareket) continue;
        const islem = hareket.islem_id ? islemById.get(hareket.islem_id) ?? null : null;
        if (islem) Object.assign(activity, fromStokHareket(hareket, islem));
      } else if (activity.source === 'stok_cihaz' && activity.user === 'Sistem') {
        const cihaz = cihazById.get(activity.id.replace('stok-cihaz-', ''));
        if (!cihaz) continue;
        const islem =
          (cihaz.fatura_no ? islemByFaturaNo.get(cihaz.fatura_no) : undefined) ??
          islemBySeriNo.get(cihaz.seri_no) ??
          null;
        if (islem) activity.user = fromStokCihaz(cihaz, islem).user;
      }
    }
  }

  activities.sort((a, b) => {
    const left = Date.parse(a.time) || 0;
    const right = Date.parse(b.time) || 0;
    return right - left;
  });

  return { activities, errors };
}
