import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ListChecks, Plus, Save, Trash2 } from 'lucide-react';
import { AppUser } from '../types';
import { isAksesuar, partTypeLabel, partTypeTone, PART_TYPES, PART_UNITS, StokModel, StokPart } from './types';
import { isStokAdminUser } from './permissions';
import { BomRow, createPart, saveBom } from './stokApi';
import {
  isKablo,
  kabloAdiOlustur,
  kabloMetre,
  kabloMetreFormatla,
  kabloTipiEtiketi,
  kabloTipiUygula,
  kacModeldeKullaniliyor,
  parcaAramayaUyar,
  parseKabloBilgisi,
  type KabloTipi,
} from './kablo';
import { isKasaPart, kasaAdiOlustur, KASA_RENK_ONERILERI } from './kasa';
import { parcaGorunenAd, parcaKodu, parcaSecimEtiketi } from './parcaKodu';
import {
  Badge,
  btnGhost,
  btnPrimary,
  btnSecondary,
  cardCls,
  EmptyState,
  Field,
  inputCls,
  Modal,
  PartCodeBadge,
} from './ui';

interface Props {
  models: StokModel[];
  parts: StokPart[];
  bom: BomRow[];
  initialModelId: string | null;
  /** "Reçete" butonuna her basılışında artan sayaç; aynı model yeniden seçilsin diye. */
  initialModelRequest?: number;
  currentUser: AppUser;
  onReload: () => Promise<void> | void;
  onShowToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

interface Line {
  key: string;
  part_id: string;
  miktar: string;
}

let lineCounter = 0;
const nextKey = () => `line-${Date.now()}-${lineCounter++}`;

/** Ad, tür veya "7 metre" gibi uzunluk ifadesiyle aranabilen parça seçici. */
const PartPicker: React.FC<{
  parts: StokPart[];
  value: string;
  onChange: (partId: string) => void;
  disabled?: boolean;
}> = ({ parts, value, onChange, disabled = false }) => {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const secili = parts.find((part) => part.id === value);
  // Pasif parçalar seçim listesinde gösterilmez.
  const secilebilirParts = useMemo(
    () => parts.filter((part) => part.aktif !== false),
    [parts]
  );
  const eslesenler = useMemo(
    () => secilebilirParts.filter((part) => parcaAramayaUyar(part, q)).slice(0, 100),
    [secilebilirParts, q]
  );

  return (
    <div
      className="relative"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setOpen(false);
          setQ('');
        }
      }}
    >
      <input
        value={
          open ? q : secili ? `${parcaSecimEtiketi(secili)} (${partTypeLabel(secili.tur)})` : ''
        }
        onFocus={() => {
          if (disabled) return;
          setQ('');
          setOpen(true);
        }}
        onChange={(e) => {
          if (disabled) return;
          setQ(e.target.value);
          setOpen(true);
        }}
        placeholder="Parça ara: ad, kod, tür veya '7 metre'"
        className={inputCls}
        disabled={disabled}
      />
      {open && !disabled && (
        <div className="absolute z-30 mt-1 max-h-56 w-full overflow-y-auto rounded-xl border border-[#2D9CDB]/40 bg-[#0b1426] shadow-2xl">
          {eslesenler.length === 0 ? (
            <div className="px-3 py-2 text-xs text-gray-400">Eşleşen parça bulunamadı.</div>
          ) : (
            eslesenler.map((part) => {
              const bilgi = isKablo(part) ? parseKabloBilgisi(part.ad) : null;
              const metre = bilgi?.metre ?? null;
              const tipEtiket = bilgi ? kabloTipiEtiketi(bilgi.tip) : '';
              const kod = parcaKodu(part);
              return (
                <button
                  key={part.id}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    onChange(part.id);
                    setOpen(false);
                    setQ('');
                  }}
                  className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-[#16264a] ${
                    part.id === value ? 'bg-[#16264a] text-white' : 'text-gray-200'
                  }`}
                >
                  <span className="min-w-0 truncate">
                    {parcaGorunenAd(part)}{' '}
                    {kod && <PartCodeBadge code={kod} className="mr-1" />}
                    <span className="text-gray-500">({partTypeLabel(part.tur)})</span>
                    {tipEtiket && <span className="ml-1 text-[#93c5fd]">· {tipEtiket}</span>}
                  </span>
                  <span className="shrink-0 text-[10px] text-gray-400">
                    {metre !== null ? `${metre} metre · ` : ''}stok {part.stok}
                  </span>
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
};

export const RecipeScreen: React.FC<Props> = ({
  models,
  parts,
  bom,
  initialModelId,
  initialModelRequest,
  currentUser,
  onReload,
  onShowToast,
}) => {
  const isStokAdmin = isStokAdminUser(currentUser);
  const [modelId, setModelId] = useState<string>(initialModelId || models[0]?.id || '');
  const [lines, setLines] = useState<Line[]>([]);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [extraParts, setExtraParts] = useState<StokPart[]>([]);
  const dirtyRef = useRef(false);

  const [newPartOpen, setNewPartOpen] = useState(false);
  const [newPart, setNewPart] = useState({
    ad: '',
    tur: 'diger',
    birim: 'adet',
    kod: '',
    kabloMetre: '',
    kabloOnEk: '',
    kabloTip: '' as KabloTipi,
    kasaRenk: '',
  });
  const [newPartSaving, setNewPartSaving] = useState(false);

  // "Satır Ekle" çoklu parça seçici paneli.
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerSearch, setPickerSearch] = useState('');
  const [pickerChecked, setPickerChecked] = useState<Set<string>>(new Set());

  useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty]);

  useEffect(() => {
    if (initialModelId) setModelId(initialModelId);
  }, [initialModelId, initialModelRequest]);

  useEffect(() => {
    if (!modelId && models.length > 0) setModelId(models[0].id);
  }, [models, modelId]);

  // Model değişince kaydedilmemiş değişiklik bayrağını sıfırla.
  useEffect(() => {
    dirtyRef.current = false;
    setDirty(false);
  }, [modelId]);

  // Aksesuarlar reçeteye hiçbir yolla giremez; eski BOM kayıtlarında kalmış olsalar da satır açılmaz.
  const aksesuarIds = useMemo(
    () => new Set([...parts, ...extraParts].filter(isAksesuar).map((p) => p.id)),
    [parts, extraParts]
  );

  // Seçili model değişince veya reçete sunucudan tazelenince satırları yükle.
  // Kullanıcının kaydedilmemiş düzenlemesi varsa tazeleme satırları ezmez.
  useEffect(() => {
    if (!modelId) {
      setLines([]);
      return;
    }
    if (dirtyRef.current) return;
    const rows = bom.filter((row) => row.model_id === modelId && !aksesuarIds.has(row.part_id));
    setLines(
      rows.map((row) => ({ key: nextKey(), part_id: row.part_id, miktar: String(row.miktar) }))
    );
  }, [modelId, bom, aksesuarIds]);

  const allParts = useMemo(() => {
    const map = new Map<string, StokPart>();
    // Aksesuarlar bağımsız satılır; reçeteye/cihaz üretimine asla eklenmez.
    for (const part of parts) if (!isAksesuar(part)) map.set(part.id, part);
    for (const part of extraParts) if (!isAksesuar(part)) map.set(part.id, part);
    return Array.from(map.values()).sort((a, b) => a.ad.localeCompare(b.ad, 'tr'));
  }, [parts, extraParts]);

  const partById = useMemo(() => new Map(allParts.map((p) => [p.id, p])), [allParts]);
  const selectedModel = models.find((m) => m.id === modelId) || null;

  // StokModule fetchParts(true) ile pasif parçaları da yükler; panel yalnızca aktifleri gösterir.
  const pickerParts = useMemo(
    () => allParts.filter((part) => part.aktif !== false),
    [allParts]
  );
  const usedPartIds = useMemo(() => new Set(lines.map((line) => line.part_id)), [lines]);
  const filteredPickerParts = useMemo(
    () => pickerParts.filter((part) => parcaAramayaUyar(part, pickerSearch)),
    [pickerParts, pickerSearch]
  );

  /** "Satır Ekle": otomatik parça eklemek yerine seçici paneli açar. */
  const openPartPicker = () => {
    setPickerSearch('');
    // Reçetede olan parçalar işaretli ve pasif görünür.
    setPickerChecked(new Set(lines.map((line) => line.part_id)));
    setPickerOpen(true);
  };

  const togglePickerPart = (partId: string) => {
    if (usedPartIds.has(partId)) return;
    setPickerChecked((prev) => {
      const next = new Set(prev);
      if (next.has(partId)) next.delete(partId);
      else next.add(partId);
      return next;
    });
  };

  /** İşaretli ve reçetede olmayan parçaları varsayılan miktar 1 ile ekler. */
  const confirmPartPicker = () => {
    const eklenecekler = pickerParts.filter(
      (part) => pickerChecked.has(part.id) && !usedPartIds.has(part.id)
    );
    if (eklenecekler.length > 0) {
      setLines((prev) => [
        ...prev,
        ...eklenecekler.map((part) => ({ key: nextKey(), part_id: part.id, miktar: '1' })),
      ]);
      setDirty(true);
      onShowToast(`${eklenecekler.length} parça reçeteye eklendi.`, 'success');
    } else {
      onShowToast('Yeni bir parça işaretlenmedi.', 'info');
    }
    setPickerOpen(false);
  };

  const updateLinePart = (key: string, partId: string) => {
    const duplicate = lines.some((line) => line.key !== key && line.part_id === partId);
    if (duplicate) {
      onShowToast('Bu parça reçetede zaten var. Miktarını mevcut satırdan güncelleyin.', 'error');
      return;
    }
    setLines((prev) => prev.map((line) => (line.key === key ? { ...line, part_id: partId } : line)));
    setDirty(true);
  };

  const updateLineQty = (key: string, value: string) => {
    setLines((prev) => prev.map((line) => (line.key === key ? { ...line, miktar: value } : line)));
    setDirty(true);
  };

  const removeLine = (key: string) => {
    setLines((prev) => prev.filter((line) => line.key !== key));
    setDirty(true);
  };

  const handleSave = async () => {
    if (!modelId) {
      onShowToast('Önce bir model seçin.', 'error');
      return;
    }
    for (const line of lines) {
      const qty = Number(line.miktar);
      if (!Number.isFinite(qty) || qty <= 0) {
        const part = partById.get(line.part_id);
        onShowToast(`${part?.ad || 'Parça'} için miktar 0'dan büyük olmalıdır.`, 'error');
        return;
      }
    }
    setSaving(true);
    try {
      await saveBom(
        modelId,
        lines.map((line) => ({ part_id: line.part_id, miktar: Math.round(Number(line.miktar)) }))
      );
      onShowToast(
        lines.length > 0
          ? `${selectedModel?.kisa_ad || 'Model'} reçetesi kaydedildi (${lines.length} parça).`
          : `${selectedModel?.kisa_ad || 'Model'} reçetesi boşaltıldı.`,
        'success'
      );
      setDirty(false);
      await onReload();
    } catch (err: any) {
      onShowToast(err?.message || 'Reçete kaydedilemedi.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const openNewPart = () => {
    setNewPart({ ad: '', tur: 'diger', birim: 'adet', kod: '', kabloMetre: '', kabloOnEk: '', kabloTip: '', kasaRenk: '' });
    setNewPartOpen(true);
  };

  // Kullanıcı ad alanına ne yazarsa aynen korunur; otomatik ad üretilmez.
  const updateNewPart = (patch: Partial<typeof newPart>) => {
    setNewPart((prev) => ({ ...prev, ...patch }));
  };

  const handleCreatePart = async () => {
    if (!newPart.ad.trim()) {
      onShowToast('Parça adı zorunludur.', 'error');
      return;
    }
    if (newPart.tur === 'kablo' && newPart.kabloMetre.trim() && !kabloMetreFormatla(newPart.kabloMetre)) {
      onShowToast('Kablo uzunluğu sayı (örn. 5) veya "5 metre" biçiminde olmalıdır.', 'error');
      return;
    }
    setNewPartSaving(true);
    try {
      const kayitAdi =
        newPart.tur === 'kablo'
          // Tip/metre/"kablo" artıkları temizlenip seçilen değerler tek merkezden uygulanır.
          ? kabloAdiOlustur(newPart.ad, newPart.kabloMetre, newPart.kabloTip)
          : isKasaPart(newPart.tur)
            ? kasaAdiOlustur(newPart.ad, newPart.kasaRenk)
            : newPart.ad.trim();
      const created = await createPart({
        ad: kayitAdi,
        tur: newPart.tur,
        birim: newPart.birim,
        kritik_esik: 0,
        renge_bagli: false,
        kod: newPart.kod,
        kablo_metre: newPart.tur === 'kablo' ? newPart.kabloMetre : null,
      });
      setExtraParts((prev) => [...prev, created]);
      setLines((prev) => [...prev, { key: nextKey(), part_id: created.id, miktar: '1' }]);
      setDirty(true);
      setNewPartOpen(false);
      setNewPart({ ad: '', tur: 'diger', birim: 'adet', kod: '', kabloMetre: '', kabloOnEk: '', kabloTip: '', kasaRenk: '' });
      onShowToast(`${created.ad} eklendi ve reçeteye dahil edildi.`, 'success');
      await onReload();
    } catch (err: any) {
      onShowToast(err?.message || 'Parça eklenemedi.', 'error');
    } finally {
      setNewPartSaving(false);
    }
  };

  if (models.length === 0) {
    return (
      <div className={cardCls}>
        <EmptyState
          icon={<ListChecks className="w-10 h-10" />}
          title="Reçete için önce model gerekli"
          description="Modeller sekmesinden bir model ekleyin, ardından reçetesini tanımlayın."
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-black text-white">Reçete</h2>
          <p className="text-xs text-gray-400">
            Bir modele hangi parçadan kaç adet kullanıldığını tanımlayın.
          </p>
        </div>
        {isStokAdmin && (
          <button onClick={handleSave} className={btnPrimary} disabled={saving || !modelId}>
            <Save className="w-4 h-4" />
            {saving ? 'Kaydediliyor...' : 'Reçeteyi Kaydet'}
          </button>
        )}
      </div>

      <div className={`${cardCls} p-4 space-y-3`}>
        <Field label="Model" required>
          <select
            value={modelId}
            onChange={(e) => setModelId(e.target.value)}
            className={inputCls}
            disabled={!isStokAdmin}
          >
            {models.map((model) => (
              <option key={model.id} value={model.id}>
                {model.kisa_ad}
                {model.tam_ad ? ` — ${model.tam_ad}` : ''}
                {model.aktif ? '' : ' (pasif)'}
              </option>
            ))}
          </select>
        </Field>
        {selectedModel && (
          <div className="flex items-center gap-2 flex-wrap text-[11px] text-gray-400">
            <Badge tone="blue">{selectedModel.kategori}</Badge>
            <span>Hazır stok: {selectedModel.hazir_stok}</span>
            <span>·</span>
            <span>Hedef: {selectedModel.hedef_stok}</span>
            {dirty && <Badge tone="amber">kaydedilmemiş değişiklik</Badge>}
          </div>
        )}
      </div>

      <div className={`${cardCls} overflow-hidden`}>
        <div className="px-4 py-3 border-b border-[#2D9CDB]/20 flex items-center justify-between gap-2 flex-wrap">
          <span className="text-sm font-bold text-white">Reçete parçaları</span>
          <div className="flex items-center gap-2">
            {isStokAdmin && (
              <>
                <button onClick={openNewPart} className={btnSecondary}>
                  <Plus className="w-3.5 h-3.5" /> Yeni Parça
                </button>
                <button onClick={openPartPicker} className={btnGhost} disabled={pickerParts.length === 0}>
                  <Plus className="w-3.5 h-3.5" /> Satır Ekle
                </button>
              </>
            )}
          </div>
        </div>

        {allParts.length === 0 ? (
          <EmptyState
            title="Parça listesi boş"
            description="Reçeteye parça eklemek için önce parça oluşturun."
            action={
              isStokAdmin ? (
                <button onClick={openNewPart} className={btnPrimary}>
                  <Plus className="w-4 h-4" /> Parça Oluştur
                </button>
              ) : undefined
            }
          />
        ) : lines.length === 0 ? (
          <EmptyState
            icon={<ListChecks className="w-9 h-9" />}
            title="Bu modelin reçetesi boş"
            description="Satır ekleyerek parça ve miktar tanımlayın. Reçete boşken üretim yapılabilir ancak parça düşümü olmaz."
            action={
              isStokAdmin ? (
                <button onClick={openPartPicker} className={btnPrimary}>
                  <Plus className="w-4 h-4" /> İlk Satırı Ekle
                </button>
              ) : undefined
            }
          />
        ) : (
          <div className="divide-y divide-gray-800/80">
            {lines.map((line, index) => {
              const part = partById.get(line.part_id);
              const critical = part ? part.stok <= part.kritik_esik : false;
              const kullanim = part ? kacModeldeKullaniliyor(bom, part.id) : 0;
              return (
                <div
                  key={line.key}
                  className="p-3 sm:p-4 flex flex-col sm:flex-row sm:items-end gap-2 sm:gap-3"
                >
                  <div className="flex-1 min-w-0">
                    <span className="block text-[11px] font-bold text-gray-400 mb-1">
                      {index + 1}. parça
                    </span>
                    <PartPicker
                      parts={allParts}
                      value={line.part_id}
                      onChange={(partId) => updateLinePart(line.key, partId)}
                      disabled={!isStokAdmin}
                    />
                    {kullanim > 1 && part && (
                      <div className="mt-1 text-[10px] text-amber-200/90">
                        Ortak parça: {parcaSecimEtiketi(part)}, {kullanim} modelde kullanılıyor
                      </div>
                    )}
                  </div>
                  <div className="sm:w-28">
                    <span className="block text-[11px] font-bold text-gray-400 mb-1">Miktar</span>
                    <input
                      type="number"
                      min={1}
                      value={line.miktar}
                      onChange={(e) => updateLineQty(line.key, e.target.value)}
                      className={inputCls}
                      disabled={!isStokAdmin}
                    />
                  </div>
                  <div className="sm:w-32 text-[11px] text-gray-400 pb-2 sm:pb-2.5">
                    Stok:{' '}
                    <b className={critical ? 'text-red-400' : 'text-[#2ED9A0]'}>
                      {part ? `${part.stok} ${part.birim}` : '—'}
                    </b>
                  </div>
                  {isStokAdmin && (
                    <button
                      onClick={() => removeLine(line.key)}
                      className={`${btnGhost} text-red-300 border-red-500/30 hover:bg-red-950/40 sm:mb-0.5`}
                      title="Satırı kaldır"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {dirty && isStokAdmin && (
        <div className="flex justify-end">
          <button onClick={handleSave} className={btnPrimary} disabled={saving}>
            <Save className="w-4 h-4" />
            {saving ? 'Kaydediliyor...' : 'Değişiklikleri Kaydet'}
          </button>
        </div>
      )}

      <Modal
        open={isStokAdmin && newPartOpen}
        onClose={() => setNewPartOpen(false)}
        title="Reçeteye Yeni Parça"
        subtitle="Parça oluşturulur ve mevcut reçeteye 1 adet olarak eklenir."
        footer={
          <>
            <button onClick={() => setNewPartOpen(false)} className={btnSecondary} disabled={newPartSaving}>
              Vazgeç
            </button>
            <button onClick={handleCreatePart} className={btnPrimary} disabled={newPartSaving}>
              {newPartSaving ? 'Ekleniyor...' : 'Parçayı Ekle'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Parça adı" required>
            <input
              value={newPart.ad}
              onChange={(e) => updateNewPart({ ad: e.target.value })}
              placeholder="Örn: 22 kW kart"
              className={inputCls}
              autoFocus
            />
          </Field>
          <Field
            label="Tedarikçi Firma / Kod"
            hint="Opsiyonel. Alınan tedarikçi firma adını veya malzeme kodunu yazabilirsiniz; kaydederken büyük harfe çevrilir."
          >
            <input
              value={newPart.kod}
              onChange={(e) => updateNewPart({ kod: e.target.value })}
              placeholder="Örn: EASON, BATHU veya PCB-22E-V2"
              className={`${inputCls} font-mono uppercase`}
            />
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Tür" required>
              <select
                value={newPart.tur}
                onChange={(e) => {
                  updateNewPart({ tur: e.target.value, kabloMetre: '', kabloOnEk: '', kabloTip: '', kasaRenk: '' });
                }}
                className={inputCls}
              >
                {PART_TYPES.filter((tur) => tur !== 'aksesuar').map((tur) => (
                  <option key={tur} value={tur}>
                    {partTypeLabel(tur)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Birim" required>
              <select
                value={newPart.birim}
                onChange={(e) => updateNewPart({ birim: e.target.value })}
                className={inputCls}
              >
                {PART_UNITS.map((birim) => (
                  <option key={birim} value={birim}>
                    {birim}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          {newPart.tur === 'kablo' && (
            <div className="rounded-xl border border-[#2D9CDB]/30 bg-[#0e1b33] p-3 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field label="Ön ek (opsiyonel)">
                  <input
                    value={newPart.kabloOnEk}
                    onChange={(e) => updateNewPart({ kabloOnEk: e.target.value })}
                    placeholder="22 kW"
                    className={inputCls}
                  />
                </Field>
                                <Field label="Kablo Tipi (Opsiyonel)" hint="Seçerseniz kayıt adında Giriş/Çıkış Kablo olarak eklenir. Metreyi otomatik doldurmaz.">
                  <select
                    value={newPart.kabloTip}
                    onChange={(e) => {
                      const kabloTip = e.target.value as KabloTipi;
                      // Tipi ayrı alanda tut; ad alanını kirletme (kayıt tek merkezden birleştirilir).
                      const temelAd = kabloTipiUygula(newPart.ad, '');
                      updateNewPart({ kabloTip, ad: temelAd });
                    }}
                    className={inputCls}
                  >
                    <option value="">Belirtilmedi</option>
                    <option value="giris">Giriş Kablo</option>
                    <option value="cikis">Çıkış Kablo</option>
                  </select>
                </Field>
                <Field
                  label="Kablo Uzunluğu (Metre)"
                  hint="Opsiyonel. Sayı (örn. 0.5, 1.5, 5) veya '5 metre' yazabilirsiniz; boş bırakabilirsiniz."
                >
                  <input
                    type="text"
                    inputMode="decimal"
                    value={newPart.kabloMetre}
                    onChange={(e) => updateNewPart({ kabloMetre: e.target.value })}
                    onBlur={() => {
                      const metre = kabloMetreFormatla(newPart.kabloMetre);
                      if (metre && metre !== newPart.kabloMetre.trim()) {
                        updateNewPart({ kabloMetre: metre });
                      }
                    }}
                    placeholder="Örn: 0.5, 1.5, 5"
                    className={inputCls}
                  />
                </Field>
              </div>
            </div>
          )}
          {isKasaPart(newPart.tur) && (
            <div className="rounded-xl border border-amber-500/30 bg-[#0e1b33] p-3 space-y-3">
              <Field
                label="Kasa Rengi (Opsiyonel)"
                hint="Örn: Siyah, Beyaz, Pembe, Gri. İsterseniz listeden seçin, isterseniz kendi renginizi yazın; boş da bırakabilirsiniz."
              >
                <input
                  type="text"
                  value={newPart.kasaRenk}
                  onChange={(e) => updateNewPart({ kasaRenk: e.target.value })}
                  placeholder="Örn: Siyah, Beyaz, Pembe, Gri"
                  className={inputCls}
                  list="kasa-renk-onerileri-recete"
                />
              </Field>
              <datalist id="kasa-renk-onerileri-recete">
                {KASA_RENK_ONERILERI.map((renk) => (
                  <option key={renk} value={renk} />
                ))}
              </datalist>
              <p className="text-[11px] text-gray-500">
                Renk yazılırsa parça adına eklenir (örn. PT-22EC Siyah Kasa). Boş bırakırsanız yalnızca temel ad kaydedilir.
              </p>
            </div>
          )}
          <p className="text-[11px] text-gray-500">
            Kritik eşik ve renk bağımlılığını Parçalar sekmesinden düzenleyebilirsiniz. Kablo
            uzunluğu girilirse "X metre" eki parça adına eklenir.
          </p>
        </div>
      </Modal>

      <Modal
        open={isStokAdmin && pickerOpen}
        onClose={() => setPickerOpen(false)}
        title="Reçeteye Parça Ekle"
        subtitle="İşaretlediğiniz parçalar seçili modelin reçetesine 1 adet olarak eklenir."
        footer={
          <>
            <button onClick={() => setPickerOpen(false)} className={btnSecondary}>
              Vazgeç
            </button>
            <button onClick={confirmPartPicker} className={btnPrimary}>
              Ekle
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Parça ara" hint="Ad, malzeme kodu veya tür ile süzmek için yazın.">
            <input
              value={pickerSearch}
              onChange={(e) => setPickerSearch(e.target.value)}
              placeholder="Parça adı, kodu veya türü..."
              className={inputCls}
              autoFocus
            />
          </Field>
          <div className="max-h-72 overflow-y-auto rounded-xl border border-[#2D9CDB]/20 divide-y divide-gray-800/80">
            {filteredPickerParts.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs text-gray-400">
                {pickerParts.length === 0
                  ? 'Eklenecek aktif parça bulunamadı.'
                  : 'Aramaya uyan parça bulunamadı.'}
              </div>
            ) : (
              filteredPickerParts.map((part) => {
                const used = usedPartIds.has(part.id);
                const tur = partTypeLabel(part.tur);
                return (
                  <label
                    key={part.id}
                    className={`flex items-center gap-3 px-3 py-2.5 text-xs ${
                      used ? 'cursor-not-allowed opacity-60' : 'cursor-pointer hover:bg-[#16264a]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={used || pickerChecked.has(part.id)}
                      disabled={used}
                      onChange={() => togglePickerPart(part.id)}
                      className="w-4 h-4 shrink-0 accent-[#5EBE2F]"
                    />
                    <span className="min-w-0 flex-1 truncate text-gray-200">
                      {parcaSecimEtiketi(part)}
                    </span>
                    <span className="shrink-0 text-[10px] text-gray-400">
                      {tur}
                      {used ? ' · reçetede' : ''}
                    </span>
                  </label>
                );
              })
            )}
          </div>
          <p className="text-[11px] text-gray-500">
            Reçetede bulunan parçalar işaretli ve pasif gelir; miktarı reçete satırından
            düzenleyebilirsiniz.
          </p>
        </div>
      </Modal>
    </div>
  );
};
