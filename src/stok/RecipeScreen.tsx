import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ListChecks, Plus, Save, Trash2 } from 'lucide-react';
import { PART_TYPES, PART_UNITS, StokModel, StokPart } from './types';
import { BomRow, createPart, saveBom } from './stokApi';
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
} from './ui';

interface Props {
  models: StokModel[];
  parts: StokPart[];
  bom: BomRow[];
  initialModelId: string | null;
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

export const RecipeScreen: React.FC<Props> = ({
  models,
  parts,
  bom,
  initialModelId,
  onReload,
  onShowToast,
}) => {
  const [modelId, setModelId] = useState<string>(initialModelId || models[0]?.id || '');
  const [lines, setLines] = useState<Line[]>([]);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [extraParts, setExtraParts] = useState<StokPart[]>([]);
  const dirtyRef = useRef(false);

  const [newPartOpen, setNewPartOpen] = useState(false);
  const [newPart, setNewPart] = useState({ ad: '', tur: 'diger', birim: 'adet' });
  const [newPartSaving, setNewPartSaving] = useState(false);

  useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty]);

  useEffect(() => {
    if (initialModelId) setModelId(initialModelId);
  }, [initialModelId]);

  useEffect(() => {
    if (!modelId && models.length > 0) setModelId(models[0].id);
  }, [models, modelId]);

  // Model değişince kaydedilmemiş değişiklik bayrağını sıfırla.
  useEffect(() => {
    dirtyRef.current = false;
    setDirty(false);
  }, [modelId]);

  // Seçili model değişince veya reçete sunucudan tazelenince satırları yükle.
  // Kullanıcının kaydedilmemiş düzenlemesi varsa tazeleme satırları ezmez.
  useEffect(() => {
    if (!modelId) {
      setLines([]);
      return;
    }
    if (dirtyRef.current) return;
    const rows = bom.filter((row) => row.model_id === modelId);
    setLines(
      rows.map((row) => ({ key: nextKey(), part_id: row.part_id, miktar: String(row.miktar) }))
    );
  }, [modelId, bom]);

  const allParts = useMemo(() => {
    const map = new Map<string, StokPart>();
    for (const part of parts) map.set(part.id, part);
    for (const part of extraParts) map.set(part.id, part);
    return Array.from(map.values()).sort((a, b) => a.ad.localeCompare(b.ad, 'tr'));
  }, [parts, extraParts]);

  const partById = useMemo(() => new Map(allParts.map((p) => [p.id, p])), [allParts]);
  const selectedModel = models.find((m) => m.id === modelId) || null;

  const addLine = () => {
    const used = new Set(lines.map((line) => line.part_id));
    const firstFree = allParts.find((part) => !used.has(part.id));
    if (!firstFree) {
      onShowToast('Eklenecek başka parça kalmadı. Yeni parça oluşturabilirsiniz.', 'info');
      return;
    }
    setLines((prev) => [...prev, { key: nextKey(), part_id: firstFree.id, miktar: '1' }]);
    setDirty(true);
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

  const handleCreatePart = async () => {
    if (!newPart.ad.trim()) {
      onShowToast('Parça adı zorunludur.', 'error');
      return;
    }
    setNewPartSaving(true);
    try {
      const created = await createPart({
        ad: newPart.ad,
        tur: newPart.tur,
        birim: newPart.birim,
        kritik_esik: 0,
        renge_bagli: false,
      });
      setExtraParts((prev) => [...prev, created]);
      setLines((prev) => [...prev, { key: nextKey(), part_id: created.id, miktar: '1' }]);
      setDirty(true);
      setNewPartOpen(false);
      setNewPart({ ad: '', tur: 'diger', birim: 'adet' });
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
        <button onClick={handleSave} className={btnPrimary} disabled={saving || !modelId}>
          <Save className="w-4 h-4" />
          {saving ? 'Kaydediliyor...' : 'Reçeteyi Kaydet'}
        </button>
      </div>

      <div className={`${cardCls} p-4 space-y-3`}>
        <Field label="Model" required>
          <select
            value={modelId}
            onChange={(e) => setModelId(e.target.value)}
            className={inputCls}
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
            <button onClick={() => setNewPartOpen(true)} className={btnSecondary}>
              <Plus className="w-3.5 h-3.5" /> Yeni Parça
            </button>
            <button onClick={addLine} className={btnGhost} disabled={allParts.length === 0}>
              <Plus className="w-3.5 h-3.5" /> Satır Ekle
            </button>
          </div>
        </div>

        {allParts.length === 0 ? (
          <EmptyState
            title="Parça listesi boş"
            description="Reçeteye parça eklemek için önce parça oluşturun."
            action={
              <button onClick={() => setNewPartOpen(true)} className={btnPrimary}>
                <Plus className="w-4 h-4" /> Parça Oluştur
              </button>
            }
          />
        ) : lines.length === 0 ? (
          <EmptyState
            icon={<ListChecks className="w-9 h-9" />}
            title="Bu modelin reçetesi boş"
            description="Satır ekleyerek parça ve miktar tanımlayın. Reçete boşken üretim yapılabilir ancak parça düşümü olmaz."
            action={
              <button onClick={addLine} className={btnPrimary}>
                <Plus className="w-4 h-4" /> İlk Satırı Ekle
              </button>
            }
          />
        ) : (
          <div className="divide-y divide-gray-800/80">
            {lines.map((line, index) => {
              const part = partById.get(line.part_id);
              const critical = part ? part.stok <= part.kritik_esik : false;
              return (
                <div
                  key={line.key}
                  className="p-3 sm:p-4 flex flex-col sm:flex-row sm:items-end gap-2 sm:gap-3"
                >
                  <div className="flex-1 min-w-0">
                    <span className="block text-[11px] font-bold text-gray-400 mb-1">
                      {index + 1}. parça
                    </span>
                    <select
                      value={line.part_id}
                      onChange={(e) => updateLinePart(line.key, e.target.value)}
                      className={inputCls}
                    >
                      {allParts.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.ad} ({p.tur})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:w-28">
                    <span className="block text-[11px] font-bold text-gray-400 mb-1">Miktar</span>
                    <input
                      type="number"
                      min={1}
                      value={line.miktar}
                      onChange={(e) => updateLineQty(line.key, e.target.value)}
                      className={inputCls}
                    />
                  </div>
                  <div className="sm:w-32 text-[11px] text-gray-400 pb-2 sm:pb-2.5">
                    Stok:{' '}
                    <b className={critical ? 'text-red-400' : 'text-[#2ED9A0]'}>
                      {part ? `${part.stok} ${part.birim}` : '—'}
                    </b>
                  </div>
                  <button
                    onClick={() => removeLine(line.key)}
                    className={`${btnGhost} text-red-300 border-red-500/30 hover:bg-red-950/40 sm:mb-0.5`}
                    title="Satırı kaldır"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {dirty && (
        <div className="flex justify-end">
          <button onClick={handleSave} className={btnPrimary} disabled={saving}>
            <Save className="w-4 h-4" />
            {saving ? 'Kaydediliyor...' : 'Değişiklikleri Kaydet'}
          </button>
        </div>
      )}

      <Modal
        open={newPartOpen}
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
              onChange={(e) => setNewPart((p) => ({ ...p, ad: e.target.value }))}
              placeholder="Örn: 22 kW kart"
              className={inputCls}
              autoFocus
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Tür" required>
              <select
                value={newPart.tur}
                onChange={(e) => setNewPart((p) => ({ ...p, tur: e.target.value }))}
                className={inputCls}
              >
                {PART_TYPES.map((tur) => (
                  <option key={tur} value={tur}>
                    {tur}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Birim" required>
              <select
                value={newPart.birim}
                onChange={(e) => setNewPart((p) => ({ ...p, birim: e.target.value }))}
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
          <p className="text-[11px] text-gray-500">
            Kritik eşik ve renk bağımlılığını Parçalar sekmesinden düzenleyebilirsiniz.
          </p>
        </div>
      </Modal>
    </div>
  );
};
