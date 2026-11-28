import React, { useMemo, useState } from 'react';
import { Box, Pencil, Plus, Trash2 } from 'lucide-react';
import { AppUser } from '../types';
import { StokKoliTipi, StokPart } from './types';
import { isStokAdminUser } from './permissions';
import { BomRow, createBoxType, createPart, deleteBoxType, updateBoxType } from './stokApi';
import { kacModeldeKullaniliyor } from './kablo';
import { parcaKodu } from './parcaKodu';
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
  boxTypes: StokKoliTipi[];
  parts: StokPart[];
  bom: BomRow[];
  currentUser: AppUser;
  onReload: () => Promise<void> | void;
  onShowToast: (message: string, type?: 'success' | 'error' | 'info') => void;
  /** Gömülü kullanımda başlık ve üstteki ekleme butonları gizlenir. */
  hideHeader?: boolean;
}

export const BoxTypesScreen: React.FC<Props> = ({
  boxTypes,
  parts,
  bom,
  currentUser,
  onReload,
  onShowToast,
  hideHeader = false,
}) => {
  const isStokAdmin = isStokAdminUser(currentUser);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<StokKoliTipi | null>(null);
  const [ad, setAd] = useState('');
  const [partId, setPartId] = useState('');
  const [saving, setSaving] = useState(false);

  const [partOpen, setPartOpen] = useState(false);
  const [newPartAd, setNewPartAd] = useState('');
  const [newPartBirim, setNewPartBirim] = useState('adet');
  const [partSaving, setPartSaving] = useState(false);

  const koliParts = useMemo(
    () => parts.filter((p) => p.tur === 'koli' && (p.aktif || p.id === partId)),
    [parts, partId]
  );
  const partById = useMemo(() => new Map(parts.map((p) => [p.id, p])), [parts]);
  const seciliKullanim = partId ? kacModeldeKullaniliyor(bom, partId) : 0;

  const openCreate = () => {
    setEditing(null);
    setAd('');
    setPartId(koliParts[0]?.id || '');
    setFormOpen(true);
  };

  const openEdit = (tip: StokKoliTipi) => {
    setEditing(tip);
    setAd(tip.ad);
    setPartId(tip.part_id);
    setFormOpen(true);
  };

  const handleSave = async () => {
    if (!ad.trim()) {
      onShowToast('Koli tipi adı zorunludur.', 'error');
      return;
    }
    if (!partId) {
      onShowToast('Bağlanacak koli parçası seçilmelidir.', 'error');
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        await updateBoxType(editing.id, ad, partId);
        onShowToast(`${ad.trim()} güncellendi.`, 'success');
      } else {
        await createBoxType(ad, partId);
        onShowToast(`${ad.trim()} eklendi.`, 'success');
      }
      setFormOpen(false);
      await onReload();
    } catch (err: any) {
      onShowToast(err?.message || 'Koli tipi kaydedilemedi.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (tip: StokKoliTipi) => {
    if (!window.confirm(`${tip.ad} silinsin mi?`)) return;
    try {
      await deleteBoxType(tip.id);
      onShowToast(`${tip.ad} silindi.`, 'info');
      await onReload();
    } catch (err: any) {
      onShowToast(err?.message || 'Koli tipi silinemedi.', 'error');
    }
  };

  const handleCreateKoliPart = async () => {
    if (!newPartAd.trim()) {
      onShowToast('Parça adı zorunludur.', 'error');
      return;
    }
    setPartSaving(true);
    try {
      const created = await createPart({
        ad: newPartAd,
        tur: 'koli',
        birim: newPartBirim,
        kritik_esik: 0,
        renge_bagli: false,
      });
      onShowToast(`${created.ad} koli parçası olarak eklendi.`, 'success');
      setPartOpen(false);
      setNewPartAd('');
      setPartId(created.id);
      await onReload();
    } catch (err: any) {
      onShowToast(err?.message || 'Koli parçası eklenemedi.', 'error');
    } finally {
      setPartSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      {!hideHeader && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-black text-white">Koli Tipleri</h2>
            <p className="text-xs text-gray-400">
              Her koli tipi, türü <b>koli</b> olan bir parçaya bağlanır. Üretimde koli seçilirse stoğu düşer.
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {isStokAdmin && (
              <>
                <button onClick={() => setPartOpen(true)} className={btnSecondary}>
                  <Plus className="w-4 h-4" /> Koli Parçası
                </button>
                <button onClick={openCreate} className={btnPrimary} disabled={koliParts.length === 0}>
                  <Plus className="w-4 h-4" /> Yeni Koli Tipi
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {koliParts.length === 0 && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-950/30 p-3 text-xs text-amber-200">
          Henüz türü <b>koli</b> olan bir parça yok. “Koli Parçası” ile oluşturun; ardından koli tipi
          tanımlayabilirsiniz.
        </div>
      )}

      {boxTypes.length === 0 ? (
        <div className={cardCls}>
          <EmptyState
            icon={<Box className="w-10 h-10" />}
            title="Henüz koli tipi tanımlanmadı"
            description="Örn: “Wallbox Kutusu” ve “Portatif Kutusu”. Her biri bir koli parçasına bağlanır."
            action={
              isStokAdmin && koliParts.length > 0 ? (
                <button onClick={openCreate} className={btnPrimary}>
                  <Plus className="w-4 h-4" /> İlk Koli Tipini Ekle
                </button>
              ) : undefined
            }
          />
        </div>
      ) : (
        <div className={`${cardCls} overflow-hidden`}>
          <div className="divide-y divide-gray-800/80">
            {boxTypes.map((tip) => {
              const part = tip.stok_parts || partById.get(tip.part_id);
              const full = partById.get(tip.part_id);
              const kullanim = kacModeldeKullaniliyor(bom, tip.part_id);
              return (
                <div
                  key={tip.id}
                  className="p-3 sm:p-4 flex flex-col sm:flex-row sm:items-center gap-3"
                >
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-white text-sm">{tip.ad}</span>
                      <Badge tone="blue">
                        <Box className="w-3 h-3" /> koli
                      </Badge>
                      {full?.renge_bagli && <Badge tone="amber">renge bağlı</Badge>}
                    </div>
                    <div className="text-[11px] text-gray-400 mt-1">
                      Bağlı parça: <b className="text-gray-200">{part?.ad || 'bulunamadı'}</b>
                      {parcaKodu(part) && (
                        <span className="ml-1 font-mono text-[10px] text-[#8FD3FF]">
                          [{parcaKodu(part)}]
                        </span>
                      )}
                      {full ? ` · Stok: ${full.stok} ${full.birim}` : ''}
                    </div>
                    {kullanim > 1 && (
                      <div className="mt-1 text-[10px] text-amber-200/90">
                        Ortak parça: {part?.ad || '—'}, {kullanim} modelde kullanılıyor
                      </div>
                    )}
                  </div>
                  {isStokAdmin && (
                    <div className="flex items-center gap-1.5">
                      <button onClick={() => openEdit(tip)} className={btnGhost}>
                        <Pencil className="w-3.5 h-3.5" /> Düzenle
                      </button>
                      <button onClick={() => handleDelete(tip)} className={btnGhost}>
                        <Trash2 className="w-3.5 h-3.5" /> Sil
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      <Modal
        open={isStokAdmin && formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? 'Koli Tipini Düzenle' : 'Yeni Koli Tipi'}
        subtitle="Koli tipi adı ve bağlı olduğu koli parçası."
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
          <Field label="Koli tipi adı" required>
            <input
              value={ad}
              onChange={(e) => setAd(e.target.value)}
              placeholder="Örn: Wallbox Kutusu"
              className={inputCls}
              autoFocus
            />
          </Field>
          <Field label="Bağlı koli parçası" required hint="Yalnızca türü 'koli' olan parçalar listelenir.">
            <select
              value={partId}
              onChange={(e) => setPartId(e.target.value)}
              className={inputCls}
            >
              <option value="">Seçin...</option>
              {koliParts.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.ad} · stok {p.stok} {p.birim}
                </option>
              ))}
            </select>
          </Field>
          {seciliKullanim > 1 && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-950/20 p-2 text-[10px] text-amber-200/90">
              Ortak parça: {partById.get(partId)?.ad || '—'}, {seciliKullanim} modelde kullanılıyor
            </div>
          )}
          {koliParts.length === 0 && (
            <button onClick={() => setPartOpen(true)} className={`${btnSecondary} w-full justify-center`}>
              <Plus className="w-4 h-4" /> Önce koli parçası oluştur
            </button>
          )}
        </div>
      </Modal>

      <Modal
        open={isStokAdmin && partOpen}
        onClose={() => setPartOpen(false)}
        title="Yeni Koli Parçası"
        subtitle="Parça, türü 'koli' olarak oluşturulur. Stok girişi Parçalar sekmesinden yapılır."
        footer={
          <>
            <button onClick={() => setPartOpen(false)} className={btnSecondary} disabled={partSaving}>
              Vazgeç
            </button>
            <button onClick={handleCreateKoliPart} className={btnPrimary} disabled={partSaving}>
              {partSaving ? 'Ekleniyor...' : 'Parçayı Ekle'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Parça adı" required>
            <input
              value={newPartAd}
              onChange={(e) => setNewPartAd(e.target.value)}
              placeholder="Örn: Wallbox koli (büyük)"
              className={inputCls}
              autoFocus
            />
          </Field>
          <Field label="Birim" required>
            <select
              value={newPartBirim}
              onChange={(e) => setNewPartBirim(e.target.value)}
              className={inputCls}
            >
              <option value="adet">adet</option>
              <option value="kutu">kutu</option>
              <option value="paket">paket</option>
            </select>
          </Field>
        </div>
      </Modal>
    </div>
  );
};
