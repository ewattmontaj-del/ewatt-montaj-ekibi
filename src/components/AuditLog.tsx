import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  loadUnifiedActivities,
  type ActivityModule,
  type UnifiedActivity,
} from '../lib/activityHistory';
import {
  BekleyenMusteriRozeti,
  MusteriAdiGirModal,
} from '../stok/BekleyenMusteriAdiUi';
import { formatDateTR, formatDateTimeTR, formatTimeTR } from '../utils/dateFormat';
import { normalizeSerialSearch } from '../utils/serialNormalize';
import {
  Activity,
  AlertCircle,
  Boxes,
  ChevronDown,
  ChevronUp,
  Clock,
  History,
  Loader2,
  Package,
  Receipt,
  RefreshCw,
  Search,
  ShoppingCart,
  User as UserIcon,
  Users,
  Wrench,
} from 'lucide-react';

/**
 * İŞLEM GEÇMİŞİ sekmesi
 * ------------------------------------------------------------------
 * Teknik servis (audit_logs / devices), sipariş, müşteri, kargo ve stok
 * tarafındaki stok_hareketler / stok_islemler / stok_cihazlar kayıtlarını
 * tek bir listede birleştirir. Kaynaklar salt okunur; biri hata verirse
 * diğerlerinden gelen kayıtlar gösterilmeye devam eder.
 */

const MODULES: ActivityModule[] = ['Teknik Servis', 'Stok', 'Üretim', 'Fiş', 'Sipariş', 'Müşteri'];
const MODULE_FILTERS = ['Hepsi', ...MODULES] as const;
type ModuleFilter = (typeof MODULE_FILTERS)[number];

const MODULE_META: Record<
  ActivityModule,
  { icon: React.ReactNode; badge: string; ring: string }
> = {
  'Teknik Servis': {
    icon: <Wrench className="w-5 h-5" />,
    badge: 'bg-sky-950/60 text-[#2D9CDB] border-[#2D9CDB]/40',
    ring: 'bg-sky-950/60 border-[#2D9CDB]/40 text-[#2D9CDB]',
  },
  Stok: {
    icon: <Boxes className="w-5 h-5" />,
    badge: 'bg-emerald-950/60 text-[#2ED9A0] border-[#2ED9A0]/40',
    ring: 'bg-emerald-950/60 border-[#2ED9A0]/40 text-[#2ED9A0]',
  },
  Üretim: {
    icon: <Package className="w-5 h-5" />,
    badge: 'bg-indigo-950/60 text-indigo-300 border-indigo-500/40',
    ring: 'bg-indigo-950/60 border-indigo-500/40 text-indigo-300',
  },
  Fiş: {
    icon: <Receipt className="w-5 h-5" />,
    badge: 'bg-amber-950/60 text-amber-300 border-amber-500/40',
    ring: 'bg-amber-950/60 border-amber-500/40 text-amber-300',
  },
  Sipariş: {
    icon: <ShoppingCart className="w-5 h-5" />,
    badge: 'bg-violet-950/60 text-violet-300 border-violet-500/40',
    ring: 'bg-violet-950/60 border-violet-500/40 text-violet-300',
  },
  Müşteri: {
    icon: <Users className="w-5 h-5" />,
    badge: 'bg-pink-950/60 text-pink-300 border-pink-500/40',
    ring: 'bg-pink-950/60 border-pink-500/40 text-pink-300',
  },
};

const formatDate = (value: string) => formatDateTimeTR(value, value);

// Detayda gizlenecek alanlar: id, created_at, updated_at, customer_id,
// public_token, *_token, *_at, *_id (customers.id dahil).
const HIDDEN_FIELDS = new Set([
  'id',
  'created_at',
  'updated_at',
  'customer_id',
  'public_token',
]);

const isHiddenField = (fullKey: string) => {
  const key = fullKey.split('.').pop() ?? fullKey;
  return (
    HIDDEN_FIELDS.has(key) ||
    key.endsWith('_id') ||
    key.endsWith('_at') ||
    key.endsWith('_token')
  );
};

// Alan adlarının Türkçe karşılıkları (nested alanlarda son parça kullanılır).
const FIELD_LABELS: Record<string, string> = {
  // devices
  takip_no: 'Takip No',
  cihaz_adi: 'Cihaz Adı',
  marka_model: 'Marka / Model',
  ariza: 'Arıza',
  yapilan_islem: 'Yapılan İşlem',
  durum: 'Durum',
  garanti_durumu: 'Garanti Durumu',
  teslim_tarihi: 'Teslim Tarihi',
  // customers
  ad_soyad: 'Müşteri Adı',
  telefon: 'Telefon',
  adres: 'Adres',
  // jobs
  customer_name: 'Müşteri Adı',
  phone: 'Telefon',
  address: 'Adres',
  product: 'Ürün',
  model: 'Model',
  quantity: 'Adet',
  service_type: 'Servis Türü',
  status: 'Durum',
  email: 'E-posta',
  created_by: 'Ekleyen',
  created_by_name: 'Ekleyen',
  // device_prices
  image_url: 'Görsel',
  imageUrl: 'Görsel',
  model_name: 'Model Adı',
  modelName: 'Model Adı',
  device_name: 'Cihaz Adı',
  deviceName: 'Cihaz Adı',
  power: 'Güç',
  phase_type: 'Faz Tipi',
  phaseType: 'Faz Tipi',
  socket_type: 'Priz Tipi',
  socketType: 'Priz Tipi',
  retail_price: 'Satış Fiyatı',
  retailPrice: 'Satış Fiyatı',
  retail_price_excl_tax: 'Satış Fiyatı (KDV Hariç)',
  retailPriceExclTax: 'Satış Fiyatı (KDV Hariç)',
  retail_tax_rate: 'KDV Oranı',
  retailTaxRate: 'KDV Oranı',
  dealer_price: 'Bayi Fiyatı',
  dealerPrice: 'Bayi Fiyatı',
  dealer_price_excl_tax: 'Bayi Fiyatı (KDV Hariç)',
  dealerPriceExclTax: 'Bayi Fiyatı (KDV Hariç)',
  dealer_tax_rate: 'KDV Oranı',
  dealerTaxRate: 'KDV Oranı',
  stock_status: 'Stok Durumu',
  stockStatus: 'Stok Durumu',
  category: 'Kategori',
  stock: 'Stok',
  unit: 'Birim',
  // stock_movements
  device_price_id: 'Cihaz Fiyatı',
  devicePriceId: 'Cihaz Fiyatı',
  movement_type: 'Hareket Türü',
  movementType: 'Hareket Türü',
  note: 'Not',
  // profiles
  full_name: 'Ad Soyad',
  role: 'Rol',
  avatar: 'Avatar',
  approval_status: 'Onay Durumu',
  is_founder: 'Kurucu',
  theme: 'Tema',
};

const fieldLabel = (fullKey: string) => {
  const key = fullKey.split('.').pop() ?? fullKey;
  return FIELD_LABELS[fullKey] ?? FIELD_LABELS[key] ?? key;
};

type FlatData = Record<string, unknown>;

// İç içe objeleri (customers gibi) "customers.ad_soyad" biçiminde düzleştirir.
const flattenData = (value: Record<string, unknown> | null, prefix = ''): FlatData => {
  if (!value) return {};
  const result: FlatData = {};
  Object.entries(value).forEach(([key, item]) => {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      Object.assign(result, flattenData(item as Record<string, unknown>, fullKey));
    } else {
      result[fullKey] = item;
    }
  });
  return result;
};

const normalizeValue = (value: unknown) => (value === undefined ? null : value);

const DATE_FIELD_RE = /(?:tarih|date|time|_at$|zaman|timestamp)/i;

const formatValue = (value: unknown, key?: string): string => {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  // Denetim detayındaki tarih alanları da aynı Türkiye standardıyla gösterilir.
  if (typeof value === 'string' && key && DATE_FIELD_RE.test(key)) {
    const ham = value.trim();
    const tarihMi = /^\d{4}-\d{2}-\d{2}(?:[T ].*)?$/.test(ham) || /^\d{2}[./-]\d{2}[./-]\d{4}/.test(ham);
    if (tarihMi) {
      return /T\d{2}:\d{2}/.test(ham)
        ? formatDateTimeTR(ham, ham)
        : formatDateTR(ham, ham);
    }
  }
  return String(value);
};

interface DiffEntry {
  key: string;
  label: string;
  oldValue: unknown;
  newValue: unknown;
}

const buildDiff = (
  oldData: Record<string, unknown> | null,
  newData: Record<string, unknown> | null
): DiffEntry[] => {
  const oldFlat = flattenData(oldData);
  const newFlat = flattenData(newData);
  const keys = new Set([...Object.keys(oldFlat), ...Object.keys(newFlat)]);
  const entries: DiffEntry[] = [];

  keys.forEach((key) => {
    if (isHiddenField(key)) return;
    const oldValue = normalizeValue(oldFlat[key]);
    const newValue = normalizeValue(newFlat[key]);
    if (JSON.stringify(oldValue) === JSON.stringify(newValue)) return;
    entries.push({ key, label: fieldLabel(key), oldValue, newValue });
  });

  return entries;
};

export const AuditLog: React.FC = () => {
  const [activities, setActivities] = useState<UnifiedActivity[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [moduleFilter, setModuleFilter] = useState<ModuleFilter>('Hepsi');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [musteriGirHedefi, setMusteriGirHedefi] = useState<UnifiedActivity['bekleyenMusteri'] | null>(null);
  const [lastChecked, setLastChecked] = useState<string>(() =>
    formatTimeTR()
  );

  const loadActivities = useCallback(async () => {
    setIsLoading(true);
    setErrors([]);
    try {
      const result = await loadUnifiedActivities();
      setActivities(result.activities);
      setErrors(result.errors);
      setLastChecked(formatTimeTR());
    } catch (err) {
      setErrors([err instanceof Error ? err.message : 'İşlem geçmişi yüklenemedi.']);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadActivities();
  }, [loadActivities]);

  /** Aynı fiş / referansa ait başka bir kayıtta işlemi yapan ad varsa "Sistem" yerine onu kullanır. */
  const actorByReference = useMemo(() => {
    const map = new Map<string, string>();
    for (const activity of activities) {
      const reference = activity.reference?.trim();
      const user = activity.user?.trim();
      if (!reference || !user || user === 'Sistem') continue;
      if (!map.has(reference)) map.set(reference, user);
    }
    return map;
  }, [activities]);

  const actorFor = (activity: UnifiedActivity): string =>
    activity.user === 'Sistem' && activity.reference
      ? actorByReference.get(activity.reference.trim()) || activity.user
      : activity.user;

  const filteredActivities = useMemo(() => {
    const query = searchQuery.trim().toLocaleLowerCase('tr-TR');
    return activities.filter((activity) => {
      if (moduleFilter !== 'Hepsi' && activity.module !== moduleFilter) return false;
      if (!query) return true;
      const haystack = [
        activity.actionType,
        activity.module,
        activity.description,
        actorFor(activity),
        activity.reference ?? '',
        activity.audit?.actor_email ?? '',
        activity.audit?.table_name ?? '',
      ]
        .join(' ')
        .toLocaleLowerCase('tr-TR');
      return haystack.includes(query);
    });
  }, [activities, moduleFilter, searchQuery, actorByReference]);

  const todayCount = useMemo(() => {
    const today = new Date().toDateString();
    return activities.filter((activity) => {
      try {
        return new Date(activity.time).toDateString() === today;
      } catch {
        return false;
      }
    }).length;
  }, [activities]);

  const userCount = useMemo(
    () => new Set(activities.map((activity) => activity.user)).size,
    [activities]
  );

  return (
    <div className="space-y-5 animate-in fade-in duration-300">
      {/* Başlık */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-xl bg-[#0e1b33] border border-[#2D9CDB]/40 text-[#2D9CDB] flex items-center justify-center">
            <History className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-xl sm:text-2xl font-black text-white">İŞLEM GEÇMİŞİ</h2>
            <p className="text-xs sm:text-sm text-gray-400 font-medium">
              Servis, stok, üretim, fiş ve sipariş hareketleri tek listede
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <span className="hidden text-[11px] text-gray-500 font-medium sm:inline">
            Son kontrol: {lastChecked}
          </span>
          <button
            onClick={loadActivities}
            disabled={isLoading}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#0e1b33] hover:bg-[#152a4e] text-gray-200 text-xs sm:text-sm font-bold border border-[#2D9CDB]/40 transition-colors cursor-pointer disabled:opacity-50"
          >
            {isLoading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <RefreshCw className="w-4 h-4" />
            )}
            <span>Yenile</span>
          </button>
        </div>
      </div>

      {/* Özet kartları */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="neon-glow-card rounded-2xl p-4 flex items-center justify-between shadow-lg">
          <div>
            <span className="text-xs font-bold text-[#2ED9A0] uppercase tracking-wider block">
              TOPLAM İŞLEM
            </span>
            <div className="text-3xl font-black text-white mt-1">{activities.length}</div>
            <span className="text-[11px] text-gray-400 font-medium">Tüm modüller</span>
          </div>
          <div className="w-12 h-12 rounded-xl bg-emerald-950/60 border border-[#2ED9A0]/40 text-[#2ED9A0] flex items-center justify-center">
            <Activity className="w-6 h-6" />
          </div>
        </div>

        <div className="neon-glow-card rounded-2xl p-4 flex items-center justify-between shadow-lg">
          <div>
            <span className="text-xs font-bold text-[#2D9CDB] uppercase tracking-wider block">
              BUGÜN
            </span>
            <div className="text-3xl font-black text-white mt-1">{todayCount}</div>
            <span className="text-[11px] text-gray-400 font-medium">Bugünkü işlemler</span>
          </div>
          <div className="w-12 h-12 rounded-xl bg-sky-950/60 border border-[#2D9CDB]/40 text-[#2D9CDB] flex items-center justify-center">
            <Clock className="w-6 h-6" />
          </div>
        </div>

        <div className="neon-glow-card rounded-2xl p-4 flex items-center justify-between shadow-lg">
          <div>
            <span className="text-xs font-bold text-amber-300 uppercase tracking-wider block">
              KULLANICI
            </span>
            <div className="text-3xl font-black text-white mt-1">{userCount}</div>
            <span className="text-[11px] text-gray-400 font-medium">İşlem yapan kişi</span>
          </div>
          <div className="w-12 h-12 rounded-xl bg-amber-950/60 border border-amber-500/40 text-amber-300 flex items-center justify-center">
            <Users className="w-6 h-6" />
          </div>
        </div>
      </div>

      {/* Modül filtresi */}
      <div className="neon-glow-card rounded-2xl p-2 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
        {MODULE_FILTERS.map((module) => {
          const isActive = moduleFilter === module;
          return (
            <button
              key={module}
              onClick={() => setModuleFilter(module)}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer shrink-0 ${
                isActive
                  ? 'bg-[#2ED9A0] text-slate-950 font-black shadow-md'
                  : 'bg-slate-800/90 border border-slate-700 text-slate-100 font-semibold hover:bg-slate-700 hover:text-white'
              }`}
            >
              {module}
            </button>
          );
        })}
      </div>

      {/* Arama */}
      <div className="neon-glow-card rounded-2xl p-3 flex items-center gap-2">
        <Search className="w-4 h-4 text-gray-400 shrink-0 ml-1" />
        <input
          value={searchQuery}
          onChange={(event) => setSearchQuery(normalizeSerialSearch(event.target.value))}
          placeholder="Seri no, fiş no, müşteri adı veya açıklama ara..."
          className="w-full bg-transparent outline-none text-sm text-gray-100 placeholder:text-gray-500"
        />
        {searchQuery && (
          <button
            onClick={() => setSearchQuery('')}
            className="text-xs font-bold text-gray-400 hover:text-white px-2 cursor-pointer"
          >
            Temizle
          </button>
        )}
      </div>

      {errors.length > 0 && (
        <div className="rounded-2xl border border-amber-500/40 bg-amber-950/30 p-4 text-sm text-amber-200 font-medium">
          <div className="flex items-center gap-2 mb-1">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>Bazı kaynaklar yüklenemedi; diğer kayıtlar listeleniyor.</span>
          </div>
          <ul className="list-disc pl-6 text-xs text-amber-200/80">
            {errors.map((message) => (
              <li key={message}>{message}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Liste */}
      {isLoading ? (
        <div className="neon-glow-card rounded-2xl p-10 flex flex-col items-center justify-center text-center">
          <Loader2 className="w-8 h-8 text-[#2ED9A0] animate-spin mb-3" />
          <p className="text-sm text-gray-300 font-bold">İşlem geçmişi yükleniyor...</p>
        </div>
      ) : filteredActivities.length === 0 ? (
        <div className="neon-glow-card rounded-2xl p-10 text-center">
          <History className="w-10 h-10 text-gray-500 mx-auto mb-2" />
          <h4 className="font-bold text-white text-base">Kayıt bulunamadı</h4>
          <p className="text-xs text-gray-400 mt-1 max-w-md mx-auto">
            {activities.length === 0
              ? 'Henüz işlem kaydı yok. Servis, stok ve sipariş işlemleri kaydedildiğinde burada görünür.'
              : 'Seçili modül veya aramanızla eşleşen işlem yok.'}
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredActivities.map((activity) => {
            const meta = MODULE_META[activity.module];
            const isExpanded = expandedId === activity.id;
            const audit = activity.audit;
            const diffEntries = isExpanded && audit ? buildDiff(audit.old_data, audit.new_data) : [];
            return (
              <div
                key={activity.id}
                className="neon-glow-card rounded-2xl p-4 shadow-lg border border-[#2D9CDB]/15"
              >
                <div className="flex items-start gap-3">
                  <div
                    className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${meta.ring}`}
                  >
                    {meta.icon}
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-black text-white text-sm sm:text-base">
                        {activity.actionType}
                      </span>
                      <span
                        className={`text-[11px] font-black px-2 py-0.5 rounded-full border ${meta.badge}`}
                      >
                        {activity.module}
                      </span>
                      {activity.reference && (
                        <span className="text-[11px] font-mono text-gray-500 break-all">
                          {activity.reference}
                        </span>
                      )}
                      {activity.bekleyenMusteri && (
                        <BekleyenMusteriRozeti
                          onEditle={() => setMusteriGirHedefi(activity.bekleyenMusteri ?? null)}
                        />
                      )}
                    </div>

                    <p className="text-xs sm:text-sm text-gray-300 mt-1.5 break-words">
                      {activity.description}
                    </p>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-1.5 text-xs text-gray-400">
                      <span className="flex items-center gap-1.5 min-w-0">
                        <UserIcon className="w-3.5 h-3.5 text-[#2ED9A0] shrink-0" />
                        <span className="font-bold text-gray-200 truncate">{actorFor(activity)}</span>
                      </span>
                      <span className="flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 text-[#2D9CDB]" />
                        {formatDate(activity.time)}
                      </span>
                    </div>
                  </div>

                  {audit && (
                    <button
                      onClick={() => setExpandedId(isExpanded ? null : activity.id)}
                      className="shrink-0 flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0e1b33] hover:bg-[#152a4e] text-gray-300 text-[11px] font-bold border border-slate-700 transition-colors cursor-pointer"
                    >
                      {isExpanded ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                      Detay
                    </button>
                  )}
                </div>

                {isExpanded && audit && (
                  <div className="mt-3 rounded-xl bg-[#0b1526] border border-slate-700/60 p-3">
                    <div className="text-[11px] font-black text-gray-400 uppercase tracking-wider mb-2">
                      Değişiklikler
                    </div>
                    {diffEntries.length === 0 ? (
                      <p className="text-xs text-gray-400 font-medium">Değişiklik kaydı yok</p>
                    ) : (
                      <div className="space-y-1.5 max-h-64 overflow-auto">
                        {diffEntries.map((entry) => (
                          <div
                            key={entry.key}
                            className="text-[12px] leading-relaxed flex flex-wrap items-baseline gap-x-1.5"
                          >
                            <span className="font-bold text-gray-200">{entry.label}:</span>
                            <span className="text-red-300 break-words">
                              {formatValue(entry.oldValue, entry.key)}
                            </span>
                            <span className="text-gray-500">→</span>
                            <span className="text-[#2ED9A0] break-words">
                              {formatValue(entry.newValue, entry.key)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <MusteriAdiGirModal
        open={Boolean(musteriGirHedefi)}
        islemId={musteriGirHedefi?.islemId}
        faturaNo={musteriGirHedefi?.faturaNo}
        mevcutAd={musteriGirHedefi?.mevcutAd}
        onClose={() => setMusteriGirHedefi(null)}
        onSaved={loadActivities}
      />
    </div>
  );
};
