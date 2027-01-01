import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Boxes,
  CircuitBoard,
  Database,
  LayoutDashboard,
  LockKeyhole,
  PackageCheck,
  PackageSearch,
  ReceiptText,
  RefreshCw,
  Warehouse,
} from 'lucide-react';
import { AppUser } from '../types';
import { isStokAdminUser } from './permissions';
import { formatTimeTR } from '../utils/dateFormat';
import {
  BomRow,
  fetchAllBom,
  fetchBoxTypes,
  fetchDevices,
  fetchDizgiAraStok,
  fetchDizgiEmirleri,
  fetchModels,
  fetchMovements,
  fetchParts,
  fetchTransactions,
} from './stokApi';
import {
  DizgiAraStokBakiyesi,
  StokCihaz,
  StokDizgi,
  StokHareket,
  StokIslem,
  StokKoliTipi,
  StokModel,
  StokPart,
  StokTab,
} from './types';
import { DashboardScreen } from './DashboardScreen';
import { PartsScreen } from './PartsScreen';
import { KartDizgiScreen } from './KartDizgiScreen';
import { ModelsScreen } from './ModelsScreen';
import { RecipeScreen } from './RecipeScreen';
import { ReadyDevicesScreen } from './ReadyDevicesScreen';
import { DevicesScreen } from './DevicesScreen';
import { FislerScreen } from './FislerScreen';
import { btnGhost, btnPrimary, cardCls, Spinner } from './ui';

interface Props {
  currentUser: AppUser;
  onShowToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

const TABS: { id: StokTab; label: string; icon: React.ReactNode }[] = [
  { id: 'panel', label: 'Panel', icon: <LayoutDashboard className="w-4 h-4" /> },
  { id: 'parcalar', label: 'Parçalar Deposu', icon: <PackageSearch className="w-4 h-4" /> },
  { id: 'kart_dizgi', label: 'Kart Dizgi', icon: <CircuitBoard className="w-4 h-4" /> },
  { id: 'modeller', label: 'Modeller', icon: <Boxes className="w-4 h-4" /> },
  { id: 'hazir', label: 'Hazır Cihaz Stoğu', icon: <Warehouse className="w-4 h-4" /> },
  { id: 'cihazlar', label: 'Cihazlar', icon: <PackageCheck className="w-4 h-4" /> },
  { id: 'fisler', label: 'Fişler', icon: <ReceiptText className="w-4 h-4" /> },
];

export const StokModule: React.FC<Props> = ({ currentUser, onShowToast }) => {
  // Yazma işlemleri yalnızca admin rolüne açıktır; diğer tüm roller salt okunur.
  const isStokAdmin = isStokAdminUser(currentUser);

  const [tab, setTab] = useState<StokTab>('panel');
  const [recipeModelId, setRecipeModelId] = useState<string | null>(null);
  // "Reçete" butonuna her basıldığında artan sayaç: aynı model tekrar açılsa bile
  // kaydırma ve vurgu yeniden tetiklenir.
  const [recipeFocusTick, setRecipeFocusTick] = useState(0);
  const [recipeHighlight, setRecipeHighlight] = useState(false);
  const recipeContainerRef = useRef<HTMLDivElement | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const [parts, setParts] = useState<StokPart[]>([]);
  const [dizgiEmirleri, setDizgiEmirleri] = useState<StokDizgi[]>([]);
  const [dizgiAraStok, setDizgiAraStok] = useState<DizgiAraStokBakiyesi[]>([]);
  const [models, setModels] = useState<StokModel[]>([]);
  const [bom, setBom] = useState<BomRow[]>([]);
  const [boxTypes, setBoxTypes] = useState<StokKoliTipi[]>([]);
  const [devices, setDevices] = useState<StokCihaz[]>([]);
  const [movements, setMovements] = useState<StokHareket[]>([]);
  const [transactions, setTransactions] = useState<StokIslem[]>([]);

  const loadAll = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError(null);
    try {
      const [partsData, dizgiData, araStokData, modelsData, bomData, boxData, deviceData, movementData, transactionData] =
        await Promise.all([
          fetchParts(true),
          // v17 SQL henüz uygulanmadıysa diğer stok ekranları etkilenmesin.
          fetchDizgiEmirleri().catch(() => {
            console.warn('Kart dizgi emirleri yüklenemedi; v17 SQL uygulanmamış olabilir.');
            return [] as StokDizgi[];
          }),
          // v20 SQL uygulanmadıysa mevcut ekranlar çalışmaya devam eder.
          fetchDizgiAraStok().catch(() => [] as DizgiAraStokBakiyesi[]),
          fetchModels(true),
          fetchAllBom(),
          fetchBoxTypes(),
          fetchDevices(),
          fetchMovements(),
          fetchTransactions(500),
        ]);
      setParts(partsData);
      setDizgiEmirleri(dizgiData);
      setDizgiAraStok(araStokData);
      setModels(modelsData);
      setBom(bomData);
      setBoxTypes(boxData);
      setDevices(deviceData);
      setMovements(movementData);
      setTransactions(transactionData);
      setLastUpdated(new Date());
    } catch (err: any) {
      console.error('Stok verileri yüklenemedi:', err);
      setError(err?.message || 'Stok verileri yüklenemedi.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const reload = useCallback(() => loadAll(true), [loadAll]);
  const activeModels = useMemo(() => models.filter((model) => model.aktif), [models]);

  const openRecipe = (modelId: string) => {
    setRecipeHighlight(false);
    setRecipeModelId(modelId);
    setRecipeFocusTick((tick) => tick + 1);
    setTab('recete');
  };

  // Reçete bölümü DOM'a geldikten sonra yumuşak kaydır ve kısa süreli vurguyu aç.
  useEffect(() => {
    if (tab !== 'recete' || recipeFocusTick === 0) return;
    let frame2 = 0;
    const frame1 = window.requestAnimationFrame(() => {
      frame2 = window.requestAnimationFrame(() => {
        const el = recipeContainerRef.current;
        if (!el) return;
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        setRecipeHighlight(true);
      });
    });
    const timer = window.setTimeout(() => setRecipeHighlight(false), 1500);
    return () => {
      window.cancelAnimationFrame(frame1);
      window.cancelAnimationFrame(frame2);
      window.clearTimeout(timer);
    };
  }, [tab, recipeFocusTick]);

  const setupRequired =
    !!error &&
    /does not exist|schema cache|could not find the table|could not find the function|function .* does not exist|relation .* does not exist/i.test(
      error
    );
  // Supabase içeren hata metinleri görsel olarak gizlenir; state korunur.
  const hideSupabaseError = /supabase/i.test(error || '');

  return (
    <div className="space-y-4 pb-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-white flex items-center gap-2">
            <Boxes className="w-6 h-6 text-[#2ED9A0]" />
            Stok & Üretim
          </h1>
          <p className="text-xs text-gray-400 mt-0.5">
            Parça, model, reçete ve seri numaralı üretim takibi. Stok yalnızca hareketlerle değişir.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!isStokAdmin && (
            <span
              className="inline-flex max-w-full items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-bold text-amber-700 dark:text-amber-300"
              title="Veri görüntülenebilir; değişiklik ve stok hareketi için admin yetkisi gereklidir."
            >
              <LockKeyhole className="w-3.5 h-3.5 shrink-0" />
              <span className="break-words sm:whitespace-nowrap">Sadece Görüntüleme Modu (Düzenleme/Çıkış: Admin)</span>
            </span>
          )}
          {lastUpdated && (
            <span className="text-[11px] text-gray-500 hidden sm:inline">
              Güncellendi: {formatTimeTR(lastUpdated)}
            </span>
          )}
          <button onClick={() => loadAll(false)} className={btnPrimary} disabled={loading}>
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Yenile
          </button>
        </div>
      </div>

      <nav className={`${cardCls} px-2 py-1.5 flex items-center gap-1.5 overflow-x-auto no-scrollbar`}>
        {TABS.map((item) => {
          const active = tab === item.id || (tab === 'recete' && item.id === 'modeller');
          return (
            <button
              key={item.id}
              onClick={() => setTab(item.id)}
              className={`flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-colors cursor-pointer shrink-0 ${
                active
                  ? 'bg-[#2ED9A0] text-slate-950 font-black'
                  : 'ewatt-tab-inactive bg-slate-800/90 border border-slate-700 text-slate-100 font-semibold hover:bg-slate-700 hover:text-white'
              }`}
            >
              <span className={active ? 'text-slate-950' : 'text-gray-400'}>{item.icon}</span>
              {item.label}
            </button>
          );
        })}
      </nav>

      {error && (
        <div
          className={`rounded-xl border p-3 text-xs ${
            setupRequired
              ? 'border-amber-500/40 bg-amber-950/30 text-amber-200'
              : 'border-red-500/40 bg-red-950/40 text-red-200'
          }`}
        >
          <div className="flex items-start gap-2">
            <Database className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-bold">
                {setupRequired ? 'Stok tabloları bulunamadı' : 'Stok verileri yüklenemedi'}
              </p>
              <p className={hideSupabaseError ? 'hidden' : undefined}>{error}</p>
              {setupRequired && (
                <p className="hidden">
                  Supabase SQL Editor'da sırasıyla <b>supabase/stok_schema.sql</b>,{' '}
                  <b>supabase/stok_schema_v2_v3.sql</b>,{' '}
                  <b>supabase/stok_schema_v4_fis.sql</b>,{' '}
                  <b>supabase/stok_schema_v5_hazir_cikis.sql</b>,{' '}
                  <b>supabase/stok_schema_v6_toplu_uretim.sql</b>,{' '}
                  <b>supabase/stok_schema_v7_toplu_cikis.sql</b>,{' '}
                  <b>supabase/stok_schema_v8_duzeltme.sql</b>,{' '}
                  <b>supabase/stok_schema_v9_duzeltme_fix.sql</b> ve{' '}
                  <b>supabase/stok_schema_v10_parca_satis.sql</b> dosyalarını bir kez çalıştırın,
                  sonra “Yenile”ye basın.
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {loading && parts.length === 0 && models.length === 0 && !error ? (
        <div className={cardCls}>
          <Spinner label="Stok verileri yükleniyor..." />
        </div>
      ) : (
        <>
          {tab === 'panel' && (
            <DashboardScreen
              parts={parts}
              models={models}
              bom={bom}
              devices={devices}
              movements={movements}
              onNavigate={setTab}
              onOpenRecipe={openRecipe}
            />
          )}
          {tab === 'parcalar' && (
            <PartsScreen
              parts={parts}
              currentUser={currentUser}
              onReload={reload}
              onShowToast={onShowToast}
            />
          )}
          {tab === 'kart_dizgi' && (
            <KartDizgiScreen
              orders={dizgiEmirleri}
              parts={parts}
              models={models}
              bom={bom}
              araStok={dizgiAraStok}
              currentUser={currentUser}
              onReload={reload}
              onShowToast={onShowToast}
            />
          )}
          {(tab === 'modeller' || tab === 'recete') && (
            <ModelsScreen
              models={models}
              bom={bom}
              currentUser={currentUser}
              onReload={reload}
              onOpenRecipe={openRecipe}
              onShowToast={onShowToast}
            />
          )}
          {tab === 'recete' && (
            <div
              ref={recipeContainerRef}
              className={`space-y-3 scroll-mt-48 rounded-2xl transition-shadow duration-300 ${
                recipeHighlight ? 'ring-2 ring-[#5EBE2F]' : ''
              }`}
            >
              <div className={`${cardCls} px-4 py-2.5 flex items-center justify-between gap-3`}>
                <span className="text-xs font-bold text-gray-300">Modeller / Reçete</span>
                <button onClick={() => setTab('modeller')} className={btnGhost}>
                  Kapat
                </button>
              </div>
              <RecipeScreen
                models={models}
                parts={parts}
                bom={bom}
                initialModelId={recipeModelId}
                initialModelRequest={recipeFocusTick}
                currentUser={currentUser}
                onReload={reload}
                onShowToast={onShowToast}
              />
            </div>
          )}
          {tab === 'hazir' && (
            <ReadyDevicesScreen
              models={activeModels}
              parts={parts}
              bom={bom}
              boxTypes={boxTypes}
              devices={devices}
              movements={movements}
              currentUser={currentUser}
              onReload={reload}
              onShowToast={onShowToast}
            />
          )}
          {tab === 'cihazlar' && (
            <DevicesScreen
              devices={devices}
              movements={movements}
              transactions={transactions}
              onShowToast={onShowToast}
            />
          )}
          {tab === 'fisler' && (
            <FislerScreen
              transactions={transactions}
              devices={devices}
              movements={movements}
              onShowToast={onShowToast}
              onReload={reload}
            />
          )}
        </>
      )}
    </div>
  );
};
