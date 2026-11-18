import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Factory,
  Printer,
  RefreshCw,
  ShoppingBag,
} from 'lucide-react';
import { AppUser } from '../types';
import {
  BulkProductionResult,
  DEVICE_COLORS,
  StokKoliTipi,
  StokModel,
  StokPart,
} from './types';
import { BomRow, bulkProduce } from './stokApi';
import { printDeviceLabels } from './Barcode128';
import {
  Badge,
  btnGhost,
  btnPrimary,
  btnSecondary,
  cardCls,
  EmptyState,
  Field,
  inputCls,
} from './ui';

interface Props {
  models: StokModel[];
  parts: StokPart[];
  bom: BomRow[];
  boxTypes: StokKoliTipi[];
  currentUser: AppUser;
  onReload: () => Promise<void> | void;
  onShowToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

interface Line {
  part_id: string;
  miktar: string;
  checked: boolean;
  /** Kullanıcı miktarı elle değiştirdiyse cihaz sayısı güncellemesi üzerine yazmaz. */
  manual: boolean;
}

interface ResultMeta {
  model: string;
  renk: string | null;
}

/**
 * Hazır cihaz stoğu üretim girişi.
 * Parça düşümlü üretim akışıdır; "Hazır Cihaz Stoğu" ekranından açılır.
 * Müşteriye çıkış bu ekranda yapılmaz.
 */
export const ProductionEntryPanel: React.FC<Props> = ({
  models,
  parts,
  bom,
  boxTypes,
  currentUser,
  onReload,
  onShowToast,
}) => {
  const [modelId, setModelId] = useState(models[0]?.id || '');
  const [adet, setAdet] = useState('1');
  const [notMetni, setNotMetni] = useState('');
  const [renk, setRenk] = useState('');
  const [koliTipiId, setKoliTipiId] = useState('');
  const [koliMiktar, setKoliMiktar] = useState('1');
  const [lines, setLines] = useState<Line[]>([]);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<BulkProductionResult | null>(null);
  const [resultMeta, setResultMeta] = useState<ResultMeta | null>(null);

  // Seri no / barkod takibi.
  const [seriTakip, setSeriTakip] = useState(true);

  const parsedAdet = Number(adet);
  const deviceCount =
    Number.isInteger(parsedAdet) && parsedAdet >= 1 ? parsedAdet : 1;

  useEffect(() => {
    if (!modelId || !models.some((model) => model.id === modelId)) {
      setModelId(models[0]?.id || '');
    }
  }, [models, modelId]);

  // Model / reçete değişince satırları sıfırla; elle değişiklikler temizlenir.
  useEffect(() => {
    const rows = bom.filter((row) => row.model_id === modelId);
    setLines(
      rows.map((row) => ({
        part_id: row.part_id,
        miktar: String(row.miktar),
        checked: true,
        manual: false,
      }))
    );
  }, [modelId, bom]);

  // Cihaz sayısı değişince elle değiştirilmemiş satırları güncelle:
  // kullanılacak = reçete miktarı × cihaz sayısı.
  useEffect(() => {
    const rows = bom.filter((row) => row.model_id === modelId);
    const recipeByPart = new Map(rows.map((row) => [row.part_id, row.miktar]));

    setLines((prev) =>
      prev.map((line) => {
        if (line.manual) return line;
        const base = recipeByPart.get(line.part_id);
        if (base === undefined) return line;
        return { ...line, miktar: String(base * deviceCount) };
      })
    );
  }, [deviceCount, modelId, bom]);

  const partById = useMemo(() => new Map(parts.map((p) => [p.id, p])), [parts]);
  const selectedModel = models.find((m) => m.id === modelId) || null;
  const recipeRows = useMemo(() => bom.filter((row) => row.model_id === modelId), [bom, modelId]);
  const selectedKoli = boxTypes.find((tip) => tip.id === koliTipiId) || null;
  const koliPart = selectedKoli ? partById.get(selectedKoli.part_id) : null;

  const checkedLines = lines
    .filter((line) => line.checked && Number(line.miktar) > 0)
    .map((line) => ({ part_id: line.part_id, miktar: Math.round(Number(line.miktar)) }));

  const koliQuantity = koliPart && Number(koliMiktar) > 0 ? Math.round(Number(koliMiktar)) : 0;

  const totalPieces = useMemo(
    () => checkedLines.reduce((sum, line) => sum + line.miktar, 0) + koliQuantity,
    [checkedLines, koliQuantity]
  );

  const colorRequired = useMemo(() => {
    if (koliPart?.renge_bagli) return true;
    return lines.some((line) => line.checked && partById.get(line.part_id)?.renge_bagli);
  }, [lines, partById, koliPart]);

  const shortages = useMemo(() => {
    const list: { part: StokPart; required: number; available: number }[] = [];
    for (const line of checkedLines) {
      const part = partById.get(line.part_id);
      if (!part) continue;
      if (part.stok < line.miktar) {
        list.push({ part, required: line.miktar, available: part.stok });
      }
    }
    if (koliPart && koliQuantity > 0 && koliPart.stok < koliQuantity) {
      list.push({ part: koliPart, required: koliQuantity, available: koliPart.stok });
    }
    return list;
  }, [checkedLines, partById, koliPart, koliQuantity]);

  const totalLineCount = checkedLines.length + (koliQuantity > 0 ? 1 : 0);
  const uncheckedCount = lines.filter((line) => !line.checked).length;

  const setLine = (partId: string, patch: Partial<Line>) => {
    setLines((prev) =>
      prev.map((line) =>
        line.part_id === partId
          ? {
              ...line,
              ...patch,
              // Miktar elle değiştirildiyse otomatik güncellemeye kapat.
              manual: patch.miktar !== undefined ? true : line.manual,
            }
          : line
      )
    );
  };

  const handleSubmit = async () => {
    if (!selectedModel) {
      onShowToast('Önce bir model seçin.', 'error');
      return;
    }

    if (!Number.isInteger(parsedAdet) || parsedAdet < 1) {
      onShowToast('Cihaz sayısı en az 1 olmalıdır.', 'error');
      return;
    }

    if (colorRequired && !renk) {
      onShowToast('Bu üretimde renk seçimi zorunludur (Siyah / Beyaz).', 'error');
      return;
    }

    for (const line of lines) {
      if (!line.checked) continue;
      const qty = Number(line.miktar);
      if (!Number.isFinite(qty) || qty <= 0) {
        const part = partById.get(line.part_id);
        onShowToast(`${part?.ad || 'Parça'} miktarı 0'dan büyük olmalıdır.`, 'error');
        return;
      }
    }

    if (koliPart && (!Number.isFinite(Number(koliMiktar)) || Number(koliMiktar) <= 0)) {
      onShowToast('Koli miktarı 0’dan büyük olmalıdır.', 'error');
      return;
    }

    const merged = new Map<string, number>();
    for (const line of checkedLines) {
      merged.set(line.part_id, (merged.get(line.part_id) || 0) + line.miktar);
    }
    if (koliPart && koliQuantity > 0) {
      merged.set(koliPart.id, (merged.get(koliPart.id) || 0) + koliQuantity);
    }
    const kalemler = Array.from(merged.entries()).map(([part_id, miktar]) => ({ part_id, miktar }));

    setSaving(true);
    try {
      const saved = await bulkProduce({
        modelId: selectedModel.id,
        adet: parsedAdet,
        renk: colorRequired ? renk : null,
        notMetni,
        kalemler,
        olusturan: currentUser.fullName || currentUser.email,
        seriTakip,
      });

      setResult(saved);
      setResultMeta({
        model: selectedModel.kisa_ad,
        renk: colorRequired ? renk : null,
      });

      if (saved.seri_nolar.length > 0) {
        onShowToast(
          `${saved.adet} cihaz üretildi. ${saved.seri_nolar.length} seri no oluşturuldu.`,
          'success'
        );
      } else {
        onShowToast(`Üretim kaydedildi. Seri takibi kapalı, hazır stok +${saved.adet}.`, 'success');
      }

      setNotMetni('');
      await onReload();
    } catch (err: any) {
      onShowToast(err?.message || 'Üretim kaydı oluşturulamadı.', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (models.length === 0) {
    return (
      <div className={cardCls}>
        <EmptyState
          icon={<Factory className="w-10 h-10" />}
          title="Üretim için önce model gerekli"
          description="Modeller sekmesinden model ekleyip reçetesini tanımladıktan sonra üretim yapabilirsiniz."
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <p className="text-xs text-gray-400">
        Parça düşümlü hazır cihaz girişi. Reçetedeki parçalar stoktan düşülür ve cihaz hazır stoğa
        eklenir. Müşteriye çıkış için <b className="text-gray-200">Cihaz Çıkışı</b> kullanılır.
      </p>

      <div className="rounded-xl border border-[#2ED9A0]/40 bg-[#2ED9A0]/10 p-3 text-sm text-gray-200">
        <b className="text-[#2ED9A0]">{deviceCount} cihaz</b> için{' '}
        <b className="text-white">{totalPieces} parça</b> düşülecek.
        {!seriTakip && (
          <span className="text-[11px] text-gray-400"> · Seri takibi kapalı</span>
        )}
      </div>

      {result && (
        <div className="rounded-2xl border border-[#2ED9A0]/50 bg-emerald-950/40 p-4 space-y-3">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2 text-[#2ED9A0] font-black text-sm">
              <CheckCircle2 className="w-5 h-5" />
              Kayıt tamamlandı · {result.adet} cihaz · {result.kalem_sayisi} kalem düşüldü
            </div>
            <button
              onClick={() => {
                setResult(null);
                setResultMeta(null);
              }}
              className={btnGhost}
            >
              Yeni Kayıt
            </button>
          </div>

          {result.seri_nolar.length > 0 ? (
            <>
              <div className="text-xs text-gray-400">
                Üretilen seri numaraları ({result.seri_nolar.length})
              </div>
              <div className="flex flex-wrap gap-1.5">
                {result.seri_nolar.map((seri) => (
                  <span
                    key={seri}
                    className="font-mono text-[11px] px-2 py-1 rounded-lg bg-[#0e1b33] border border-[#2ED9A0]/40 text-gray-100"
                  >
                    {seri}
                  </span>
                ))}
              </div>
              <button
                onClick={() => {
                  const ok = printDeviceLabels(
                    result.seri_nolar.map((seri_no) => ({
                      seri_no,
                      model: resultMeta?.model || selectedModel?.kisa_ad,
                      renk: resultMeta?.renk || null,
                      uretim_tarihi: new Date().toISOString(),
                    }))
                  );
                  if (!ok) {
                    onShowToast('Yazdırma penceresi engellendi. Popup iznini kontrol edin.', 'error');
                  }
                }}
                className={btnSecondary}
              >
                <Printer className="w-4 h-4" /> Toplu Barkod Yazdır
              </button>
            </>
          ) : (
            <div className="text-xs text-gray-300">
              Seri takibi kapalı · hazır stok +{result.adet}.
            </div>
          )}
        </div>
      )}

      <div className={`${cardCls} p-4 space-y-3`}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Model" required>
            <select value={modelId} onChange={(e) => setModelId(e.target.value)} className={inputCls}>
              {models.map((model) => (
                <option key={model.id} value={model.id}>
                  {model.kisa_ad}
                  {model.tam_ad ? ` — ${model.tam_ad}` : ''}
                  {model.aktif ? '' : ' (pasif)'}
                </option>
              ))}
            </select>
          </Field>

          <Field
            label="Kaç cihaz hazırladınız?"
            required
            hint="Reçete miktarları bu sayıyla çarpılır."
          >
            <input
              type="number"
              min={1}
              step={1}
              value={adet}
              onChange={(e) => setAdet(e.target.value)}
              className={inputCls}
            />
          </Field>
        </div>

        <label className="flex items-start gap-3 rounded-xl border border-[#2D9CDB]/30 bg-[#0e1b33] p-3 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={seriTakip}
            onChange={(e) => setSeriTakip(e.target.checked)}
            className="w-4 h-4 mt-0.5 accent-[#5EBE2F]"
          />
          <span>
            <span className="block text-sm font-bold text-white">Seri no / barkod ile takip et</span>
            <span className="block text-[11px] text-gray-400">
              Her cihaz için ayrı seri no oluşturulur ve barkod yazdırılabilir.
            </span>
          </span>
        </label>

        {colorRequired && (
          <div>
            <span className="block text-xs font-bold text-gray-300 mb-1.5">
              Renk <span className="text-red-400">*</span>
            </span>
            <div className="flex items-center gap-2 flex-wrap">
              {DEVICE_COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  onClick={() => setRenk(color)}
                  className={`px-4 py-2 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                    renk === color
                      ? 'bg-[#2ED9A0] text-slate-950 border-[#2ED9A0]'
                      : 'bg-[#0e1b33] text-gray-300 border-[#2D9CDB]/30 hover:border-[#2ED9A0]/50'
                  }`}
                >
                  {color}
                </button>
              ))}
              {renk && (
                <button onClick={() => setRenk('')} className={btnGhost}>
                  Temizle
                </button>
              )}
            </div>
            <p className="text-[11px] text-gray-500 mt-1">
              Seçilen parçalardan en az biri renge bağlı olduğu için renk zorunludur.
            </p>
          </div>
        )}

        <Field label="Not">
          <textarea
            value={notMetni}
            onChange={(e) => setNotMetni(e.target.value)}
            rows={2}
            placeholder="İsteğe bağlı açıklama..."
            className={inputCls}
          />
        </Field>
      </div>

      <div className={`${cardCls} overflow-hidden`}>
        <div className="px-4 py-3 border-b border-[#2D9CDB]/20 flex items-center justify-between gap-2 flex-wrap">
          <div>
            <span className="text-sm font-bold text-white">Reçete parçaları</span>
            <span className="text-[11px] text-gray-400 ml-2">
              Kullanılanları işaretleyin, miktarları gerektiğinde değiştirin.
            </span>
          </div>
          {lines.length > 0 && (
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => setLines((prev) => prev.map((l) => ({ ...l, checked: true })))}
                className={btnGhost}
              >
                Tümünü seç
              </button>
              <button
                onClick={() => setLines((prev) => prev.map((l) => ({ ...l, checked: false })))}
                className={btnGhost}
              >
                Temizle
              </button>
            </div>
          )}
        </div>

        {recipeRows.length === 0 ? (
          <div className="p-4">
            <div className="rounded-xl border border-amber-500/40 bg-amber-950/30 p-3 text-xs text-amber-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Bu modelin reçetesi tanımlı değil. Parça düşümü yapılmadan kayıt oluşturulacak.
                Reçeteyi <b>Reçete</b> sekmesinden tamamlayabilirsiniz.
              </span>
            </div>
          </div>
        ) : (
          <div className="divide-y divide-gray-800/80">
            {lines.map((line) => {
              const part = partById.get(line.part_id);
              const qty = Number(line.miktar) || 0;
              const insufficient = !!part && line.checked && part.stok < qty;
              return (
                <div
                  key={line.part_id}
                  className={`p-3 sm:p-4 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 ${
                    line.checked ? '' : 'opacity-60'
                  }`}
                >
                  <label className="flex items-center gap-2 sm:w-10 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={line.checked}
                      onChange={(e) => setLine(line.part_id, { checked: e.target.checked })}
                      className="w-4 h-4 accent-[#5EBE2F]"
                    />
                  </label>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-white text-sm">{part?.ad || 'Parça bulunamadı'}</span>
                      {part && <Badge tone="blue">{part.tur}</Badge>}
                      {part?.renge_bagli && <Badge tone="amber">renk zorunlu</Badge>}
                      {line.manual && <Badge tone="amber">Elle değiştirildi</Badge>}
                      {insufficient && <Badge tone="red">stok yetersiz</Badge>}
                    </div>
                    <div className="text-[11px] text-gray-400 mt-0.5">
                      Mevcut stok: {part ? `${part.stok} ${part.birim}` : '—'} · Reçete miktarı:{' '}
                      {recipeRows.find((r) => r.part_id === line.part_id)?.miktar ?? '—'}
                      {` · ${deviceCount} cihaz`}
                    </div>
                  </div>
                  <div className="sm:w-28">
                    <span className="block text-[10px] font-bold text-gray-400 mb-1">Kullanılacak</span>
                    <input
                      type="number"
                      min={1}
                      value={line.miktar}
                      disabled={!line.checked}
                      onChange={(e) => setLine(line.part_id, { miktar: e.target.value })}
                      className={inputCls}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {boxTypes.length > 0 && (
        <div className={`${cardCls} p-4 space-y-3`}>
          <div className="flex items-center gap-2">
            <ShoppingBag className="w-4 h-4 text-[#2D9CDB]" />
            <span className="text-sm font-bold text-white">Koli (opsiyonel)</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="Koli tipi" className="sm:col-span-2">
              <select
                value={koliTipiId}
                onChange={(e) => setKoliTipiId(e.target.value)}
                className={inputCls}
              >
                <option value="">Koli kullanılmayacak</option>
                {boxTypes.map((tip) => (
                  <option key={tip.id} value={tip.id}>
                    {tip.ad}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Koli adedi">
              <input
                type="number"
                min={1}
                value={koliMiktar}
                onChange={(e) => setKoliMiktar(e.target.value)}
                disabled={!selectedKoli}
                className={inputCls}
              />
            </Field>
          </div>
          {selectedKoli && (
            <div className="text-[11px] text-gray-400 flex items-center gap-2 flex-wrap">
              <span>
                Bağlı parça: <b className="text-gray-200">{koliPart?.ad || 'bulunamadı'}</b>
              </span>
              {koliPart && (
                <span>
                  · Stok: <b className="text-gray-200">{koliPart.stok} {koliPart.birim}</b>
                </span>
              )}
              {koliPart?.renge_bagli && <Badge tone="amber">renk zorunlu</Badge>}
            </div>
          )}
        </div>
      )}

      {(shortages.length > 0 || totalLineCount === 0 || uncheckedCount > 0) && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-950/30 p-3 text-xs text-amber-200 space-y-1">
          {uncheckedCount > 0 && (
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Reçetedeki {uncheckedCount} parça kullanılmıyor; bu parçalar stoktan düşülmeyecek.
                Kayıt engellenmez, reçeteyi tamamlamanız önerilir.
              </span>
            </div>
          )}
          {shortages.length > 0 && (
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <b>Stok yetersiz:</b>{' '}
                {shortages
                  .map((s) => `${s.part.ad} (mevcut ${s.available}, gereken ${s.required})`)
                  .join(', ')}
                . Kayıt engellenmez, stok eksiye düşebilir.
              </div>
            </div>
          )}
          {totalLineCount === 0 && (
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Hiç parça seçilmedi. Kayıt oluşturulur ancak stok düşümü yapılmaz. Reçete eksikse
                tamamlamanız önerilir.
              </span>
            </div>
          )}
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="text-xs text-gray-400">
          {deviceCount} cihaz üretilecek · {totalLineCount} kalem düşülecek · Hedef:{' '}
          <b className="text-gray-200">Hazır cihaz stoğu</b>
          {!seriTakip ? ' · Seri takibi kapalı' : ''}
        </div>
        <button onClick={handleSubmit} className={btnPrimary} disabled={saving}>
          {saving ? (
            <RefreshCw className="w-4 h-4 animate-spin" />
          ) : (
            <CheckCircle2 className="w-4 h-4" />
          )}
          {saving ? 'Kaydediliyor...' : 'Kaydet ve Stoktan Düş'}
        </button>
      </div>
    </div>
  );
};
