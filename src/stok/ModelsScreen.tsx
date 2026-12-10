import React, { useMemo, useState } from 'react';
import { Boxes, ListChecks, Pencil, Plus, Power, Search } from 'lucide-react';
import { ImageFieldControl, ImagePreviewLightbox } from './imageUpload';
import { AppUser } from '../types';
import { MODEL_CATEGORIES, StokModel } from './types';
import { isStokAdminUser } from './permissions';
import { BomRow, createModel, normalizeKisaAd, setModelActive, updateModel } from './stokApi';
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
  bom: BomRow[];
  currentUser: AppUser;
  onReload: () => Promise<void> | void;
  onOpenRecipe: (modelId: string) => void;
  onShowToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

interface ModelForm {
  kisa_ad: string;
  tam_ad: string;
  kategori: string;
  hedef_stok: string;
  image_url: string | null;
}

const emptyForm: ModelForm = {
  kisa_ad: '',
  tam_ad: '',
  kategori: 'wallbox',
  hedef_stok: '0',
  image_url: null,
};

export const ModelsScreen: React.FC<Props> = ({
  models,
  bom,
  currentUser,
  onReload,
  onOpenRecipe,
  onShowToast,
}) => {
  const isStokAdmin = isStokAdminUser(currentUser);
  const [search, setSearch] = useState('');
  const [showInactive, setShowInactive] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<StokModel | null>(null);
  const [form, setForm] = useState<ModelForm>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [previewImg, setPreviewImg] = useState<{ src: string; title: string } | null>(null);

  const bomCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of bom) map.set(row.model_id, (map.get(row.model_id) || 0) + 1);
    return map;
  }, [bom]);

  const filtered = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('tr-TR');
    return models.filter((model) => {
      if (!showInactive && !model.aktif) return false;
      if (!q) return true;
      return (
        model.kisa_ad.toLocaleLowerCase('tr-TR').includes(q) ||
        (model.tam_ad || '').toLocaleLowerCase('tr-TR').includes(q) ||
        model.kategori.toLocaleLowerCase('tr-TR').includes(q)
      );
    });
  }, [models, search, showInactive]);

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm);
    setFormOpen(true);
  };

  const openEdit = (model: StokModel) => {
    setEditing(model);
    setForm({
      kisa_ad: model.kisa_ad,
      tam_ad: model.tam_ad || '',
      kategori: model.kategori,
      hedef_stok: String(model.hedef_stok),
      image_url: model.image_url || null,
    });
    setFormOpen(true);
  };

  const handleSave = async () => {
    if (!form.kisa_ad.trim()) {
      onShowToast('Kısa ad zorunludur.', 'error');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        kisa_ad: form.kisa_ad,
        tam_ad: form.tam_ad,
        kategori: form.kategori,
        hedef_stok: Math.max(0, Number(form.hedef_stok) || 0),
        image_url: form.image_url,
      };
      const saved = editing ? await updateModel(editing.id, payload) : await createModel(payload);
      onShowToast(
        editing ? `${saved.kisa_ad} güncellendi.` : `${saved.kisa_ad} eklendi. Şimdi reçetesini tanımlayın.`,
        'success'
      );
      setFormOpen(false);
      await onReload();
    } catch (err: any) {
      onShowToast(err?.message || 'Model kaydedilemedi.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (model: StokModel) => {
    if (model.aktif && !window.confirm(`${model.kisa_ad} pasife alınsın mı?`)) return;
    try {
      await setModelActive(model.id, !model.aktif);
      onShowToast(`${model.kisa_ad} ${model.aktif ? 'pasife alındı' : 'aktifleştirildi'}.`, 'info');
      await onReload();
    } catch (err: any) {
      onShowToast(err?.message || 'Model durumu değiştirilemedi.', 'error');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-black text-white">Modeller</h2>
          <p className="text-xs text-gray-400">
            Kısa ad seri numarasında kullanılır. “Wallbox-22E” ve “WB-22E” aynı kısa ada dönüşür.
          </p>
        </div>
        {isStokAdmin && (
          <button onClick={openCreate} className={btnPrimary}>
            <Plus className="w-4 h-4" />
            Yeni Model
          </button>
        )}
      </div>

      <div className={`${cardCls} p-3 flex flex-col sm:flex-row gap-2 sm:items-center`}>
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-gray-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Kısa ad, tam ad veya kategori ara..."
            className={`${inputCls} pl-9`}
          />
        </div>
        <label className="flex items-center gap-2 text-xs font-bold text-gray-300 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={showInactive}
            onChange={(e) => setShowInactive(e.target.checked)}
            className="w-4 h-4 accent-[#5EBE2F]"
          />
          Pasif modelleri göster
        </label>
      </div>

      {filtered.length === 0 ? (
        <div className={cardCls}>
          <EmptyState
            icon={<Boxes className="w-10 h-10" />}
            title={models.length === 0 ? 'Henüz model eklenmedi' : 'Aramanızla eşleşen model yok'}
            description={
              models.length === 0
                ? 'Üretim ve reçete tanımlamak için önce model ekleyin.'
                : 'Arama kelimesini değiştirin.'
            }
            action={
              isStokAdmin && models.length === 0 ? (
                <button onClick={openCreate} className={btnPrimary}>
                  <Plus className="w-4 h-4" /> İlk Modeli Ekle
                </button>
              ) : undefined
            }
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {filtered.map((model) => {
            const hedef = Math.max(0, model.hedef_stok);
            const ratio = hedef > 0 ? Math.min(100, Math.round((model.hazir_stok / hedef) * 100)) : 0;
            const low = model.hazir_stok < model.hedef_stok;
            const recipeCount = bomCounts.get(model.id) || 0;
            return (
              <div key={model.id} className={`${cardCls} p-4 space-y-3`}>
                <div className="flex items-start justify-between gap-3">
                  <button type="button" onClick={() => model.image_url && setPreviewImg({ src: model.image_url, title: model.kisa_ad })} className="w-14 h-14 rounded-xl border border-[#2D9CDB]/30 bg-white flex items-center justify-center overflow-hidden shrink-0 cursor-zoom-in">{model.image_url ? <img src={model.image_urls} alt={model.kisa_ad} className="w-full h-full object-contain p-1" /> : <Boxes className="w-6 h-6 text-gray-400" />}</button>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-base font-black text-white">{model.kisa_ad}</span>
                      <Badge tone="blue">{model.kategori}</Badge>
                      {!model.aktif && <Badge tone="red">pasif</Badge>}
                      {low && <Badge tone="amber">hedef altı</Badge>}
                    </div>
                    <p className="text-xs text-gray-400 mt-0.5 truncate">
                      {model.tam_ad || 'Tam ad tanımlanmadı'}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <div className={`text-xl font-black ${low ? 'text-amber-400' : 'text-[#2ED9A0]'}`}>
                      {model.hazir_stok}
                      <span className="text-xs text-gray-500 font-bold"> / {model.hedef_stok}</span>
                    </div>
                    <div className="text-[10px] text-gray-500">hazır / hedef</div>
                  </div>
                </div>

                <div className="h-2 rounded-full bg-[#0e1b33] overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      low ? 'bg-amber-400' : 'bg-[#2ED9A0]'
                    }`}
                    style={{ width: `${hedef > 0 ? Math.max(3, ratio) : 0}%` }}
                  />
                </div>

                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-[11px] text-gray-400 inline-flex items-center gap-1">
                    <ListChecks className="w-3.5 h-3.5" />
                    Reçete: {recipeCount > 0 ? `${recipeCount} parça` : 'tanımsız'}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button onClick={() => onOpenRecipe(model.id)} className={btnSecondary}>
                      <ListChecks className="w-3.5 h-3.5" /> Reçete
                    </button>
                    {isStokAdmin && (
                      <>
                        <button onClick={() => openEdit(model)} className={btnGhost}>
                          <Pencil className="w-3.5 h-3.5" /> Düzenle
                        </button>
                        <button onClick={() => handleToggleActive(model)} className={btnGhost}>
                          <Power className="w-3.5 h-3.5" />
                          {model.aktif ? 'Pasife Al' : 'Aktifleştir'}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Modal
        open={isStokAdmin && formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? 'Modeli Düzenle' : 'Yeni Model'}
        subtitle="Hazır stok yalnızca üretim kaydı ile artar."
        footer={
          <>
            <button onClick={() => setFormOpen(false)} className={btnSecondary} disabled={saving}>
              Vazgeç
            </button>
            <button onClick={handleSave} className={btnPrimary} disabled={saving}>
              {saving ? 'Kaydediliyor...' : editing ? 'Güncelle' : 'Kaydet'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <Field
            label="Kısa ad"
            required
            hint={
              form.kisa_ad.trim()
                ? `Kayıt biçimi: ${normalizeKisaAd(form.kisa_ad)}`
                : 'Örn: WB-22E veya Wallbox-22E'
            }
          >
            <input
              value={form.kisa_ad}
              onChange={(e) => setForm((f) => ({ ...f, kisa_ad: e.target.value }))}
              onBlur={() =>
                setForm((f) => ({ ...f, kisa_ad: f.kisa_ad.trim() ? normalizeKisaAd(f.kisa_ad) : '' }))
              }
              placeholder="WB-22E"
              className={`${inputCls} font-mono`}
              autoFocus
            />
          </Field>
          <Field label="Tam ad">
            <input
              value={form.tam_ad}
              onChange={(e) => setForm((f) => ({ ...f, tam_ad: e.target.value }))}
              placeholder="Örn: EWatt Wallbox 22 kW"
              className={inputCls}
            />
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Kategori" required>
              <select
                value={form.kategori}
                onChange={(e) => setForm((f) => ({ ...f, kategori: e.target.value }))}
                className={inputCls}
              >
                {MODEL_CATEGORIES.map((kategori) => (
                  <option key={kategori} value={kategori}>
                    {kategori}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Hedef stok" hint="Hazır cihaz stoğu bu değerin altına inince uyarı verilir.">
              <input
                type="number"
                min={0}
                value={form.hedef_stok}
                onChange={(e) => setForm((f) => ({ ...f, hedef_stok: e.target.value }))}
                className={inputCls}
              />
            </Field>
          </div>
          <ImageFieldControl label="Model Fotoğrafı (Opsiyonel)" value={form.image_url} onChange={(val) => setForm((f) => ({ ...f, image_url: val }))} onError={(msg) => onShowToast(msg, 'error')} />
          {editing && (
            <div className="rounded-xl border border-[#2D9CDB]/30 bg-[#0e1b33] p-3 text-xs text-gray-300">
              Mevcut hazır stok: <b className="text-white">{editing.hazir_stok}</b>. Bu değer yalnızca
              üretim kaydı ile değişir.
            </div>
          )}
        </div>
</Modal>
      <ImagePreviewLightbox src={previewImg?.src || null} title={previewImg?.title || ''} onClose={() => setPreviewImg(null)} />
    </div>
  );
};
