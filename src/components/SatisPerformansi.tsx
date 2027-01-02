import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CalendarDays,
  Crown,
  Medal,
  Package,
  RefreshCw,
  ShoppingCart,
  TrendingUp,
  Trophy,
  Warehouse,
} from 'lucide-react';
import {
  fetchSalesPerformanceData,
  SalesPerformanceData,
} from '../stok/salesPerformanceApi';
import { StokModel } from '../stok/types';
import { Badge, btnGhost, btnPrimary, cardCls, Spinner } from '../stok/ui';

type Period = 'week' | 'month' | 'quarter' | 'all';

const PERIODS: { id: Period; label: string }[] = [
  { id: 'week', label: 'Bu Hafta' },
  { id: 'month', label: 'Bu Ay' },
  { id: 'quarter', label: 'Son 3 Ay' },
  { id: 'all', label: 'Tüm Zamanlar' },
];

const PERIOD_LABELS: Record<Period, string> = {
  week: 'Bu Hafta',
  month: 'Bu Ay',
  quarter: 'Son 3 Ay',
  all: 'Tüm Zamanlar',
};

type Tone = 'green' | 'amber' | 'red' | 'gray';

interface ModelPerformanceRow {
  id: string;
  code: string;
  name: string | null;
  sold: number;
  share: number;
  ready: number;
  pending: number;
  priority: boolean;
  stockTone: Tone;
  stockLabel: string;
}

const numberTR = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 });
const percentTR = new Intl.NumberFormat('tr-TR', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 1,
});

/** Seçili dönemin başlangıç anı. Tüm zamanlar için null döner. */
function periodStartDate(period: Period): Date | null {
  const now = new Date();
  if (period === 'week') {
    const start = new Date(now);
    const mondayOffset = (start.getDay() + 6) % 7;
    start.setDate(start.getDate() - mondayOffset);
    start.setHours(0, 0, 0, 0);
    return start;
  }
  if (period === 'month') {
    return new Date(now.getFullYear(), now.getMonth(), 1);
  }
  if (period === 'quarter') {
    const start = new Date(now);
    start.setMonth(start.getMonth() - 3);
    start.setHours(0, 0, 0, 0);
    return start;
  }
  return null;
}

/** Model kodlarını ve sipariş model metinlerini karşılaştırmak için sadeleştirir. */
function normalizeModelKey(value: string | null | undefined): string {
  return (value || '')
    .toLocaleUpperCase('tr-TR')
    .replace(/İ/g, 'I')
    .replace(/Ş/g, 'S')
    .replace(/Ğ/g, 'G')
    .replace(/Ü/g, 'U')
    .replace(/Ö/g, 'O')
    .replace(/Ç/g, 'C')
    .replace(/[^A-Z0-9]/g, '');
}

/** Sipariş hâlâ hazırlanmayı bekliyor mu? (Teslim edilen / iptal olanlar hariç) */
function isPendingOrderStatus(status: string | null): boolean {
  const value = (status || '').toLocaleLowerCase('tr-TR');
  if (!value.trim()) return true;
  return !value.includes('teslim') && !value.includes('iptal');
}

/** Sipariş model metnini (ör. PT-22E, Wallbox) bir stok modeline eşler. */
function matchOrderModel(
  modelText: string | null,
  models: StokModel[],
  byKey: Map<string, string>
): string | null {
  const jobKey = normalizeModelKey(modelText);
  if (!jobKey) return null;

  const exact = byKey.get(jobKey);
  if (exact) return exact;

  if (jobKey.length < 3) return null;
  const candidate = models.find((model) => {
    const keys = [normalizeModelKey(model.kisa_ad), normalizeModelKey(model.tam_ad)].filter(
      (key) => key.length >= 3
    );
    return keys.some((key) => jobKey.includes(key) || key.includes(jobKey));
  });
  return candidate?.id || null;
}

export const SatisPerformansi: React.FC = () => {
  const [period, setPeriod] = useState<Period>('all');
  const [data, setData] = useState<SalesPerformanceData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError(null);
    try {
      const result = await fetchSalesPerformanceData();
      setData(result);
    } catch (err: any) {
      console.error('Satış performansı verileri yüklenemedi:', err);
      setError(err?.message || 'Satış performansı verileri yüklenemedi.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const intervalId = window.setInterval(() => void load(true), 30000);
    return () => window.clearInterval(intervalId);
  }, [load]);

  const stats = useMemo(() => {
    const models = data?.models || [];
    const start = periodStartDate(period);
    const startMs = start ? start.getTime() : null;

    const soldByModel = new Map<string, number>();
    for (const row of data?.sales || []) {
      if (!row.model_id) continue;
      const time = new Date(row.created_at).getTime();
      if (startMs !== null && Number.isFinite(time) && time < startMs) continue;
      if (startMs !== null && !Number.isFinite(time)) continue;
      const quantity = Math.abs(Number(row.miktar) || 0);
      soldByModel.set(row.model_id, (soldByModel.get(row.model_id) || 0) + quantity);
    }

    // Sipariş model metinlerini stok modellerine eşle.
    const byKey = new Map<string, string>();
    for (const model of models) {
      const codeKey = normalizeModelKey(model.kisa_ad);
      const nameKey = normalizeModelKey(model.tam_ad);
      if (codeKey) byKey.set(codeKey, model.id);
      if (nameKey && !byKey.has(nameKey)) byKey.set(nameKey, model.id);
    }

    const pendingByModel = new Map<string, number>();
    let totalPendingQty = 0;
    let pendingOrderCount = 0;
    for (const order of data?.orders || []) {
      if (!isPendingOrderStatus(order.status)) continue;
      pendingOrderCount += 1;
      totalPendingQty += Math.max(1, Number(order.quantity) || 1);
      const modelId = matchOrderModel(order.model, models, byKey);
      if (modelId) {
        pendingByModel.set(modelId, (pendingByModel.get(modelId) || 0) + (Number(order.quantity) || 1));
      }
    }

    const totalSold = Array.from(soldByModel.values()).reduce((sum, value) => sum + value, 0);
    const totalReady = models.reduce(
      (sum, model) => sum + Math.max(0, Number(model.hazir_stok) || 0),
      0
    );

    const rows: ModelPerformanceRow[] = models
      .map((model) => {
        const sold = soldByModel.get(model.id) || 0;
        const ready = Math.max(0, Number(model.hazir_stok) || 0);
        const pending = pendingByModel.get(model.id) || 0;
        const share = totalSold > 0 ? (sold / totalSold) * 100 : 0;
        const priority = sold > 0 && (ready < 5 || (pending > 0 && ready < pending));

        let stockTone: Tone = 'green';
        let stockLabel = 'Stokta';
        if (ready <= 0) {
          stockTone = 'red';
          stockLabel = 'Stokta Yok';
        } else if (ready < 5) {
          stockTone = 'amber';
          stockLabel = 'Az Stok';
        } else if (pending > 0 && ready < pending) {
          stockTone = 'amber';
          stockLabel = 'Sipariş Altı';
        }

        return {
          id: model.id,
          code: model.kisa_ad,
          name: model.tam_ad,
          sold,
          share,
          ready,
          pending,
          priority,
          stockTone,
          stockLabel,
        };
      })
      .sort((a, b) => {
        if (b.sold !== a.sold) return b.sold - a.sold;
        if (b.ready !== a.ready) return b.ready - a.ready;
        return a.code.localeCompare(b.code, 'tr');
      });

    const leader = rows.find((row) => row.sold > 0) || null;
    const maxSold = rows.length > 0 ? Math.max(0, rows[0].sold) : 0;

    return {
      rows,
      totalSold,
      totalReady,
      totalPendingQty,
      pendingOrderCount,
      leader,
      maxSold,
      topThree: rows.filter((row) => row.sold > 0).slice(0, 3),
      periodLabel: PERIOD_LABELS[period],
    };
  }, [data, period]);

  const podiumStyles: Record<
    number,
    { border: string; strip: string; badge: string; label: string; icon: React.ReactNode }
  > = {
    1: {
      border: 'border-amber-400/70',
      strip: 'from-amber-300 via-yellow-400 to-amber-600',
      badge: 'from-amber-300 to-yellow-500 text-slate-950',
      label: 'ALTIN',
      icon: <Crown className="w-4 h-4" />,
    },
    2: {
      border: 'border-slate-400/70',
      strip: 'from-slate-200 via-slate-300 to-slate-500',
      badge: 'from-slate-200 to-slate-400 text-slate-900',
      label: 'GÜMÜŞ',
      icon: <Medal className="w-4 h-4" />,
    },
    3: {
      border: 'border-orange-500/60',
      strip: 'from-orange-300 via-orange-500 to-amber-700',
      badge: 'from-orange-300 to-amber-700 text-slate-950',
      label: 'BRONZ',
      icon: <Medal className="w-4 h-4" />,
    },
  };

  return (
    <div className="space-y-4 pb-6">
      {/* Başlık + manuel yenileme */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-white flex items-center gap-2">
            <TrendingUp className="w-6 h-6 text-[#2ED9A0]" />
            Satış Performansı
          </h1>
          <p className="text-xs text-gray-400 mt-0.5">
            Gerçek cihaz satış/çıkış hareketleri ve siparişlerden otomatik model sıralaması.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load(false)}
          className={btnGhost}
          disabled={loading}
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Yenile
        </button>
      </div>

      {/* Dönem filtresi */}
      <div className={`${cardCls} p-2 flex items-center gap-2 overflow-x-auto no-scrollbar`}>
        <span className="hidden sm:inline-flex items-center gap-1.5 px-2 text-[11px] font-black uppercase tracking-wide text-gray-400 shrink-0">
          <CalendarDays className="w-4 h-4" />
          Dönem
        </span>
        <div className="flex items-center gap-1.5 min-w-0">
          {PERIODS.map((option) => {
            const active = period === option.id;
            return (
              <button
                key={option.id}
                type="button"
                onClick={() => setPeriod(option.id)}
                className={`min-h-10 shrink-0 rounded-xl px-3 py-2 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#2ED9A0] text-slate-950 font-black'
                    : 'bg-slate-800/90 border border-slate-700 text-slate-100 font-semibold hover:bg-slate-700 hover:text-white'
                }`}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/40 bg-red-950/40 p-3 text-xs text-red-200 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div className="min-w-0">
            <p className="font-bold">Satış performansı verileri yüklenemedi</p>
            <p className="break-words mt-0.5">{error}</p>
          </div>
        </div>
      )}

      {loading && !data ? (
        <div className={cardCls}>
          <Spinner label="Satış performansı yükleniyor..." />
        </div>
      ) : (
        <>
          {/* KPI kartları */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className={`${cardCls} p-4 min-w-0`}>
              <div className="flex items-start justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wide text-gray-400 break-words">
                  Toplam Satılan Cihaz
                </span>
                <Package className="w-5 h-5 text-[#2ED9A0] shrink-0" />
              </div>
              <div className="mt-2 text-xl sm:text-2xl font-black text-[#2ED9A0] break-words">
                {numberTR.format(stats.totalSold)}
              </div>
              <div className="text-[11px] text-gray-500 mt-0.5">{stats.periodLabel}</div>
            </div>

            <div className={`${cardCls} p-4 min-w-0`}>
              <div className="flex items-start justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wide text-gray-400 break-words">
                  Lider Model
                </span>
                <Trophy className="w-5 h-5 text-amber-400 shrink-0" />
              </div>
              <div className="mt-2 text-xl sm:text-2xl font-black text-amber-400 break-words">
                {stats.leader ? stats.leader.code : '—'}
              </div>
              <div className="text-[11px] text-gray-500 mt-0.5">
                {stats.leader
                  ? `#1 • ${numberTR.format(stats.leader.sold)} adet • %${percentTR.format(
                      stats.leader.share
                    )} pay`
                  : 'Seçili dönemde satış yok'}
              </div>
            </div>

            <div className={`${cardCls} p-4 min-w-0`}>
              <div className="flex items-start justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wide text-gray-400 break-words">
                  Aktif Sipariş Bekleyen
                </span>
                <ShoppingCart className="w-5 h-5 text-[#2D9CDB] shrink-0" />
              </div>
              <div className="mt-2 text-xl sm:text-2xl font-black text-[#2D9CDB] break-words">
                {numberTR.format(stats.totalPendingQty)}
              </div>
              <div className="text-[11px] text-gray-500 mt-0.5">
                {numberTR.format(stats.pendingOrderCount)} aktif sipariş
              </div>
            </div>

            <div className={`${cardCls} p-4 min-w-0`}>
              <div className="flex items-start justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wide text-gray-400 break-words">
                  Hazır Stoktaki Cihaz
                </span>
                <Warehouse className="w-5 h-5 text-emerald-400 shrink-0" />
              </div>
              <div className="mt-2 text-xl sm:text-2xl font-black text-emerald-400 break-words">
                {numberTR.format(stats.totalReady)}
              </div>
              <div className="text-[11px] text-gray-500 mt-0.5">
                {numberTR.format((data?.models || []).length)} model
              </div>
            </div>
          </div>

          {stats.totalSold === 0 ? (
            <div className={`${cardCls} px-4 py-10 sm:py-14 text-center`}>
              <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl border border-[#2ED9A0]/30 bg-[#2ED9A0]/10 text-[#2ED9A0]">
                <BarChart3 className="w-8 h-8" />
              </div>
              <h3 className="text-base sm:text-lg font-black text-white">
                Henüz seçili dönemde cihaz satışı/çıkışı bulunmuyor
              </h3>
              <p className="mx-auto mt-1 max-w-lg text-xs text-gray-400">
                {stats.periodLabel} için satış veya çıkış hareketi kaydı yok. Satış yapıldığında
                modeller otomatik olarak burada sıralanır. Farklı bir dönem seçebilir veya verileri
                yenileyebilirsiniz.
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                <button type="button" onClick={() => setPeriod('all')} className={btnPrimary}>
                  <CalendarDays className="w-4 h-4" />
                  Tüm Zamanlar
                </button>
                <button type="button" onClick={() => void load(false)} className={btnGhost}>
                  <RefreshCw className="w-3.5 h-3.5" />
                  Yenile
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Podyum: en iyi 3 model */}
              <div>
                <div className="mb-2 flex items-center gap-2">
                  <Trophy className="w-4 h-4 text-amber-400" />
                  <h2 className="text-sm font-black text-white">En İyi 3 Performans</h2>
                  <Badge tone="amber">{stats.periodLabel}</Badge>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {stats.topThree.map((row, index) => {
                    const rank = index + 1;
                    const style = podiumStyles[rank];
                    return (
                      <div
                        key={row.id}
                        className={`relative overflow-hidden rounded-2xl border bg-[#13233F] p-4 ${style.border}`}
                      >
                        <div
                          className={`absolute inset-x-0 top-0 h-1 bg-gradient-to-r ${style.strip}`}
                        />
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br font-black text-sm shadow-md ${style.badge}`}
                              title={`${rank}. sıra`}
                            >
                              #{rank}
                            </span>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wide text-gray-400">
                                {style.icon}
                                {style.label}
                              </div>
                              <div className="text-base font-black text-white truncate">
                                {row.code}
                              </div>
                            </div>
                          </div>
                          {rank === 1 && <Crown className="w-5 h-5 text-amber-400 shrink-0" />}
                        </div>

                        {row.name && (
                          <p className="mt-2 text-[11px] text-gray-400 truncate" title={row.name}>
                            {row.name}
                          </p>
                        )}

                        <div className="mt-3 grid grid-cols-3 gap-2">
                          <div className="rounded-xl border border-[#2D9CDB]/20 bg-[#0e1b33]/60 px-2 py-2 min-w-0">
                            <div className="text-[10px] font-bold text-gray-400">Satılan</div>
                            <div className="text-sm font-black text-white break-words">
                              {numberTR.format(row.sold)}
                            </div>
                          </div>
                          <div className="rounded-xl border border-[#2D9CDB]/20 bg-[#0e1b33]/60 px-2 py-2 min-w-0">
                            <div className="text-[10px] font-bold text-gray-400">Pay</div>
                            <div className="text-sm font-black text-[#2ED9A0] break-words">
                              %{percentTR.format(row.share)}
                            </div>
                          </div>
                          <div className="rounded-xl border border-[#2D9CDB]/20 bg-[#0e1b33]/60 px-2 py-2 min-w-0">
                            <div className="text-[10px] font-bold text-gray-400">Hazır Stok</div>
                            <div
                              className={`text-sm font-black break-words ${
                                row.ready <= 0
                                  ? 'text-red-400'
                                  : row.ready < 5
                                    ? 'text-amber-400'
                                    : 'text-emerald-400'
                              }`}
                            >
                              {numberTR.format(row.ready)}
                            </div>
                          </div>
                        </div>

                        {row.priority && (
                          <div className="mt-3">
                            <Badge tone="red">
                              <AlertTriangle className="w-3 h-3" />
                              Üretim Öncelikli
                            </Badge>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Tüm modeller sıralama listesi */}
              <div className={`${cardCls} overflow-hidden`}>
                <div className="px-4 py-3 border-b border-[#2D9CDB]/20 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                  <div className="flex items-center gap-2">
                    <BarChart3 className="w-4 h-4 text-[#2D9CDB]" />
                    <h2 className="text-sm font-black text-white">Tüm Modeller Performans Sıralaması</h2>
                    <Badge tone="blue">{numberTR.format(stats.rows.length)}</Badge>
                  </div>
                  <span className="text-[11px] text-gray-500">
                    {stats.periodLabel} • satılan adede göre büyükten küçüğe
                  </span>
                </div>

                <div className="divide-y divide-gray-800/80">
                  {stats.rows.map((row, index) => {
                    const rank = index + 1;
                    const ratio =
                      stats.maxSold > 0 ? (row.sold / stats.maxSold) * 100 : 0;
                    const width = row.sold > 0 ? Math.max(4, Math.min(100, ratio)) : 0;
                    return (
                      <div
                        key={row.id}
                        className="px-3 sm:px-4 py-3 transition-colors hover:bg-[#0e1b33]/40"
                      >
                        <div className="flex items-start gap-2 sm:gap-3">
                          <span
                            className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-[11px] font-black ${
                              rank === 1
                                ? 'border-amber-400/60 bg-amber-400/15 text-amber-400'
                                : rank === 2
                                  ? 'border-slate-400/60 bg-slate-400/15 text-gray-300'
                                  : rank === 3
                                    ? 'border-orange-500/50 bg-orange-500/15 text-orange-400'
                                    : 'border-[#2D9CDB]/30 bg-[#0e1b33] text-gray-400'
                            }`}
                          >
                            {rank}
                          </span>

                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-sm font-black text-white break-words">
                                {row.code}
                              </span>
                              {row.priority && (
                                <Badge tone="red">
                                  <AlertTriangle className="w-3 h-3" />
                                  Üretim Öncelikli
                                </Badge>
                              )}
                              <Badge tone={row.stockTone}>{row.stockLabel}</Badge>
                            </div>
                            {row.name && (
                              <div className="text-[11px] text-gray-500 truncate" title={row.name}>
                                {row.name}
                              </div>
                            )}

                            <div className="mt-2 flex items-center gap-2">
                              <div className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-[#0e1b33]">
                                <div
                                  className={`h-full rounded-full ${
                                    row.priority
                                      ? 'bg-gradient-to-r from-amber-400 to-red-500'
                                      : 'bg-gradient-to-r from-[#2ED9A0] to-[#2D9CDB]'
                                  }`}
                                  style={{ width: `${width}%` }}
                                />
                              </div>
                              <span className="whitespace-nowrap text-xs font-black text-white">
                                {numberTR.format(row.sold)} adet
                              </span>
                            </div>
                          </div>

                          <div className="shrink-0 text-right">
                            <div className="text-[10px] font-bold uppercase tracking-wide text-gray-500">
                              Hazır Stok
                            </div>
                            <div
                              className={`text-sm font-black ${
                                row.ready <= 0
                                  ? 'text-red-400'
                                  : row.ready < 5 || (row.pending > 0 && row.ready < row.pending)
                                    ? 'text-amber-400'
                                    : 'text-emerald-400'
                              }`}
                            >
                              {numberTR.format(row.ready)}
                            </div>
                            <div className="text-[10px] text-gray-500">
                              %{percentTR.format(row.share)} pay
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
};
