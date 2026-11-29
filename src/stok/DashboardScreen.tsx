import React, { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  PackageCheck,
  PackageSearch,
  TrendingDown,
  Warehouse,
} from 'lucide-react';
import {
  ModelBottleneck,
  StokBomItem,
  StokCihaz,
  StokHareket,
  StokModel,
  StokPart,
  StokTab,
} from './types';
import { computeBottlenecks } from './stokApi';
import { parcaKodu } from './parcaKodu';
import { Badge, btnGhost, btnPrimary, cardCls, PartCodeBadge, StatCard } from './ui';

interface Props {
  parts: StokPart[];
  models: StokModel[];
  bom: StokBomItem[];
  devices: StokCihaz[];
  movements: StokHareket[];
  onNavigate: (tab: StokTab) => void;
  onOpenRecipe: (modelId: string) => void;
}

export const DashboardScreen: React.FC<Props> = ({
  parts,
  models,
  bom,
  devices,
  movements,
  onNavigate,
  onOpenRecipe,
}) => {
  const activeParts = useMemo(() => parts.filter((p) => p.aktif), [parts]);
  const activeModels = useMemo(() => models.filter((m) => m.aktif), [models]);

  const criticalParts = useMemo(
    () =>
      activeParts
        .filter((part) => part.stok <= part.kritik_esik)
        .sort((a, b) => a.stok - b.stok),
    [activeParts]
  );

  const lowModels = useMemo(
    () =>
      activeModels
        .filter((model) => model.hazir_stok < model.hedef_stok)
        .sort((a, b) => a.hazir_stok - b.hazir_stok),
    [activeModels]
  );

  const bottlenecks = useMemo<ModelBottleneck[]>(
    () =>
      computeBottlenecks(activeModels, bom, activeParts)
        .filter((entry) => entry.shortages.length > 0)
        .sort((a, b) => b.shortages[0].missing - a.shortages[0].missing),
    [activeModels, bom, activeParts]
  );

  // Hazır adet tek kaynaktan: durumu 'hazir_stok' olan seri kayıtları.
  const totalReady = devices.filter((device) => device.durum === 'hazir_stok').length;
  const criticalModels = activeModels.filter((m) => m.hazir_stok < m.hedef_stok).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-black text-white">Stok Paneli</h2>
          <p className="text-xs text-gray-400">
            Kritik parçalar, hedefin altındaki modeller ve üretim darboğazları.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button onClick={() => onNavigate('parcalar')} className={btnGhost}>
            <PackageSearch className="w-3.5 h-3.5" /> Parçalar
          </button>
          <button onClick={() => onNavigate('hazir')} className={btnPrimary}>
            <Warehouse className="w-4 h-4" /> Hazır Cihaz Stoğu
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard
          label="Aktif parça"
          value={activeParts.length}
          hint={`${parts.length - activeParts.length} pasif`}
          tone="blue"
          icon={<Boxes className="w-5 h-5" />}
        />
        <StatCard
          label="Kritik parça"
          value={criticalParts.length}
          hint="stok ≤ kritik eşik"
          tone={criticalParts.length > 0 ? 'red' : 'green'}
          icon={<AlertTriangle className="w-5 h-5" />}
        />
        <StatCard
          label="Hazır cihaz"
          value={totalReady}
          hint={`${devices.length} seri numaralı kayıt`}
          tone="green"
          icon={<PackageCheck className="w-5 h-5" />}
        />
        <StatCard
          label="Hedef altı model"
          value={criticalModels}
          hint={`${activeModels.length} aktif model`}
          tone={criticalModels > 0 ? 'amber' : 'green'}
          icon={<TrendingDown className="w-5 h-5" />}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Kritik parçalar */}
        <div className={`${cardCls} overflow-hidden`}>
          <div className="px-4 py-3 border-b border-[#2D9CDB]/20 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-red-400" />
              <span className="text-sm font-bold text-white">Kritik Parçalar</span>
              <Badge tone="red">{criticalParts.length}</Badge>
            </div>
            <button onClick={() => onNavigate('parcalar')} className={btnGhost}>
              Tümü <ArrowRight className="w-3 h-3" />
            </button>
          </div>
          {criticalParts.length === 0 ? (
            <p className="p-4 text-xs text-gray-400">
              Kritik seviyede parça yok. Tüm parçalar kritik eşiğin üzerinde.
            </p>
          ) : (
            <div className="divide-y divide-gray-800/80">
              {criticalParts.slice(0, 7).map((part) => (
                <div key={part.id} className="px-4 py-2.5 flex items-center gap-2">
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-bold text-white truncate">{part.ad}</div>
                    <div className="text-[11px] text-gray-400">
                      Kritik eşik: {part.kritik_esik} {part.birim}
                    </div>
                  </div>
                  <span className="font-black text-red-400 text-sm">
                    {part.stok}
                    <span className="text-[10px] text-gray-500 font-bold"> {part.birim}</span>
                  </span>
                </div>
              ))}
              {criticalParts.length > 7 && (
                <div className="px-4 py-2 text-[11px] text-gray-500">
                  +{criticalParts.length - 7} parça daha
                </div>
              )}
            </div>
          )}
        </div>

        {/* Hedef altı modeller */}
        <div className={`${cardCls} overflow-hidden`}>
          <div className="px-4 py-3 border-b border-[#2D9CDB]/20 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <TrendingDown className="w-4 h-4 text-amber-400" />
              <span className="text-sm font-bold text-white">Hedef Altı Modeller</span>
              <Badge tone="amber">{lowModels.length}</Badge>
            </div>
            <button onClick={() => onNavigate('modeller')} className={btnGhost}>
              Tümü <ArrowRight className="w-3 h-3" />
            </button>
          </div>
          {lowModels.length === 0 ? (
            <p className="p-4 text-xs text-gray-400">
              Tüm modeller hedef hazır stok seviyesinde veya üzerinde.
            </p>
          ) : (
            <div className="divide-y divide-gray-800/80">
              {lowModels.slice(0, 7).map((model) => {
                const ratio =
                  model.hedef_stok > 0
                    ? Math.min(100, Math.round((model.hazir_stok / model.hedef_stok) * 100))
                    : 0;
                return (
                  <div key={model.id} className="px-4 py-2.5 space-y-1.5">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-white flex-1 truncate">
                        {model.kisa_ad}
                      </span>
                      <span className="text-xs font-black text-amber-400">
                        {model.hazir_stok} / {model.hedef_stok}
                      </span>
                      <button onClick={() => onOpenRecipe(model.id)} className={btnGhost}>
                        Reçete
                      </button>
                    </div>
                    <div className="h-1.5 rounded-full bg-[#0e1b33] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-amber-400"
                        style={{ width: `${Math.max(3, ratio)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Darboğazlar */}
      <div className={`${cardCls} overflow-hidden`}>
        <div className="px-4 py-3 border-b border-[#2D9CDB]/20 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Boxes className="w-4 h-4 text-[#2D9CDB]" />
            <span className="text-sm font-bold text-white">Üretim Darboğazları</span>
            <Badge tone={bottlenecks.length > 0 ? 'red' : 'green'}>{bottlenecks.length}</Badge>
          </div>
          <span className="text-[11px] text-gray-500">Reçetedeki eksik parçalar</span>
        </div>
        {bottlenecks.length === 0 ? (
          <p className="p-4 text-xs text-gray-400">
            Tüm modellerin reçetesi mevcut stokla en az bir adet üretime uygun.
          </p>
        ) : (
          <div className="divide-y divide-gray-800/80">
            {bottlenecks.slice(0, 6).map((entry) => (
              <div key={entry.model.id} className="p-4 space-y-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-black text-white">{entry.model.kisa_ad}</span>
                  <Badge tone="blue">{entry.model.kategori}</Badge>
                  <span className="text-[11px] text-gray-400">
                    Hazır: {entry.model.hazir_stok} / {entry.model.hedef_stok}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {entry.shortages.slice(0, 4).map((shortage) => (
                    <span
                      key={shortage.part.id}
                      className="text-[11px] px-2 py-1 rounded-lg bg-red-950/40 border border-red-500/30 text-red-200"
                    >
                      {shortage.part.ad}: {shortage.available}/{shortage.required} · eksik{' '}
                      <b>{shortage.missing}</b>
                    </span>
                  ))}
                  {entry.shortages.length > 4 && (
                    <span className="text-[11px] text-gray-500">
                      +{entry.shortages.length - 4} parça
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Son hareketler */}
      <div className={`${cardCls} overflow-hidden`}>
        <div className="px-4 py-3 border-b border-[#2D9CDB]/20 flex items-center justify-between gap-2">
          <span className="text-sm font-bold text-white">Son Stok Hareketleri</span>
          <button onClick={() => onNavigate('cihazlar')} className={btnGhost}>
            Tümü <ArrowRight className="w-3 h-3" />
          </button>
        </div>
        {movements.length === 0 ? (
          <p className="p-4 text-xs text-gray-400">Henüz stok hareketi yok.</p>
        ) : (
          <div className="divide-y divide-gray-800/80">
            {movements.slice(0, 6).map((movement) => {
              const kod = parcaKodu(movement.stok_parts);
              return (
                <div key={movement.id} className="px-4 py-2.5 flex items-center gap-2">
                  <span className="flex-1 text-sm text-gray-200 truncate">
                    {movement.stok_parts?.ad || movement.stok_models?.kisa_ad || 'Parça'}
                  </span>
                  {kod && <PartCodeBadge code={kod} />}
                  <span className="text-[11px] text-gray-500">{movement.neden}</span>
                  <span
                    className={`font-mono text-sm font-black ${
                      movement.miktar > 0 ? 'text-[#2ED9A0]' : 'text-red-400'
                    }`}
                  >
                    {movement.miktar > 0 ? '+' : ''}
                    {movement.miktar}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
