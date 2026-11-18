import React, { useMemo, useState } from 'react';
import { AlertTriangle, PackagePlus, Pencil, Plus, Power, Search } from 'lucide-react';
import { AppUser } from '../types';
import { PART_TYPES, PART_UNITS, StokPart } from './types';
import { createPart, setPartActive, stockEntry, updatePart } from './stokApi';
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
  parts: StokPart[];
  currentUser: AppUser;
  onReload: () => Promise<void> | void;
  onShowToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

interface PartForm {
  ad: string;
  tur: string;
  birim: string;
  kritik_esik: string;
  renge_bagli: boolean;
}

const emptyForm: PartForm = {
  ad: '',
  tur: 'diger',
  birim: 'adet',
  kritik_esik: '0',
  renge_bagli: false,
};

export const PartsScreen: React.FC<Props> = ({ parts, currentUser, onReload, onShowToast }) => {
  const [search, setSearch] = useState('');
  const [showInactive, setShowInactive] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<StokPart | null>(null);
  const [form, setForm] = useState<PartForm>(emptyForm);
  const [saving, setSaving] = useState(false);

  const [stockPart, setStockPart] = useState<StokPart | null>(null);
  const [stockQty, setStockQty] = useState('1');
  const [stockReason, setStockReason] = useState<'giris' | 'sayim'>('giris');
  const [stockSaving, setStockSaving] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('tr-TR');
    return parts.filter((part) => {
      if (!showInactive && !part.aktif) return false;
      if (!q) return true;
      return (
        part.ad.toLocaleLowerCase('tr-TR').includes(q) ||
        part.tur.toLocaleLowerCase('tr-TR').includes(q)
      );
    });
  }, [parts, search, showInactive]);

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm);
    setFormOpen(true);
  };

  const openEdit = (part: StokPart) => {
    setEditing(part);
    setForm({
      ad: part.ad,
      tur: part.tur,
      birim: part.birim,
      kritik_esik: String(part.kritik_esik),
      renge_bagli: part.renge_bagli,
    });
    setFormOpen(true);
  };

  const handleSave = async () => {
    if (!form.ad.trim()) {
      onShowToast('Parça adı zorunludur.', 'error');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        ad: form.ad,
        tur: form.tur,
        birim: form.birim,
        kritik_esik: Math.max(0, Number(form.kritik_esik) || 0),
        renge_bagli: form.renge_bagli,
      };
      if (editing) {
        await updatePart(editing.id, payload);
        onShowToast(`${payload.ad} güncellendi.`, 'success');
      } else {
        await createPart(payload);
        onShowToast(`${payload.ad} eklendi. Stok girişi ile miktar tanımlayabilirsiniz.`, 'success');
      }
      setFormOpen(false);
      await onReload();
    } catch (err: any) {
      onShowToast(err?.message || 'Parça kaydedilemedi.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (part: StokPart) => {
    if (part.aktif && !window.confirm(`${part.ad} pasife alınsın mı? Geçmiş kayıtlar korunur.`)) return;
    try {
      await setPartActive(part.id, !part.aktif);
      onShowToast(`${part.ad} ${part.aktif ? 'pasife alındı' : 'aktifleştirildi'}.`, 'info');
      await onReload();
    } catch (err: any) {
      onShowToast(err?.message || 'Parça durumu değiştirilemedi.', 'error');
    }
  };

  const openStock = (part: StokPart) => {
    setStockPart(part);
    setStockQty('1');
    setStockReason('giris');
  };

  const handleStockSave = async () => {
    if (!stockPart) return;
    const qty = Math.trunc(Number(stockQty));
    if (!Number.isFinite(qty) || qty === 0) {
      onShowToast('Miktar 0 olamaz.', 'error');
      return;
    }
    if (stockReason === 'giris' && qty < 0) {
      onShowToast('Stok girişi için pozitif bir miktar girin. Düşüş için "Sayım düzeltmesi" seçin.', 'error');
      return;
    }
    setStockSaving(true);
    try {
      const yeni = await stockEntry(stockPart.id, qty, stockReason, currentUser.fullName);
      onShowToast(`${stockPart.ad} stoğu güncellendi. Yeni stok: ${yeni} ${stockPart.birim}.`, 'success');
      setStockPart(null);
      await onReload();
    } catch (err: any) {
      onShowToast(err?.message || 'Stok hareketi kaydedilemedi.', 'error');
    } finally {
      setStockSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-black text-white">Parçalar</h2>
          <p className="text-xs text-gray-400">
            Stok miktarı yalnızca hareket kaydı ile değişir; doğrudan düzenlenemez.
          </p>
        </div>
        <button onClick={openCreate} className={btnPrimary}>
          <Plus className="w-4 h-4" />
          Yeni Parça
        </button>
      </div>

      <div className={`${cardCls} p-3 flex flex-col sm:flex-row gap-2 sm:items-center`}>
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-gray-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Parça adı veya türü ara..."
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
          Pasif parçaları göster
        </label>
      </div>

      {filtered.length === 0 ? (
        <div className={cardCls}>
          <EmptyState
            icon={<PackagePlus className="w-10 h-10" />}
            title={parts.length === 0 ? 'Henüz parça eklenmedi' : 'Aramanızla eşleşen parça yok'}
            description={
              parts.length === 0
                ? 'Reçete oluşturmadan önce kutu, kablo, devre gibi parçaları ekleyin.'
                : 'Arama kelimesini değiştirin veya pasif parçaları gösterin.'
            }
            action={
              parts.length === 0 ? (
                <button onClick={openCreate} className={btnPrimary}>
                  <Plus className="w-4 h-4" /> İlk Parçayı Ekle
                </button>
              ) : undefined
            }
          />
        </div>
      ) : (
        <div className={`${cardCls} overflow-hidden`}>
          <div className="divide-y divide-gray-800/80">
            {filtered.map((part) => {
              const critical = part.stok <= part.kritik_esik;
              return (
                <div
                  key={part.id}
                  className="p-3 sm:p-4 flex flex-col sm:flex-row sm:items-center gap-3"
                >
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-white text-sm">{part.ad}</span>
                      <Badge tone="blue">{part.tur}</Badge>
                      {part.renge_bagli && <Badge tone="amber">renge bağlı</Badge>}
                      {!part.aktif && <Badge tone="red">pasif</Badge>}
                      {critical && (
                        <Badge tone="red">
                          <AlertTriangle className="w-3 h-3" /> kritik
                        </Badge>
                      )}
                    </div>
                    <div className="text-[11px] text-gray-400 mt-1">
                      Kritik eşik: {part.kritik_esik} {part.birim} · Birim: {part.birim}
                    </div>
                  </div>

                  <div className="sm:w-28 sm:text-right">
                    <div
                      className={`text-xl font-black leading-none ${
                        critical ? 'text-red-400' : 'text-[#2ED9A0]'
                      }`}
                    >
                      {part.stok}
                    </div>
                    <div className="text-[10px] text-gray-500 mt-0.5">{part.birim}</div>
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button onClick={() => openEdit(part)} className={btnGhost}>
                      <Pencil className="w-3.5 h-3.5" /> Düzenle
                    </button>
                    <button onClick={() => openStock(part)} className={btnSecondary}>
                      <PackagePlus className="w-3.5 h-3.5" /> Stok Girişi
                    </button>
                    <button onClick={() => handleToggleActive(part)} className={btnGhost}>
                      <Power className="w-3.5 h-3.5" />
                      {part.aktif ? 'Pasife Al' : 'Aktifleştir'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Parça formu */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? 'Parçayı Düzenle' : 'Yeni Parça'}
        subtitle="Stok miktarı buradan değiştirilmez; kayıttan sonra Stok Girişi kullanılır."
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
          <Field label="Parça adı" required>
            <input
              value={form.ad}
              onChange={(e) => setForm((f) => ({ ...f, ad: e.target.value }))}
              placeholder="Örn: Wallbox ana kutu"
              className={inputCls}
              autoFocus
            />
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Tür" required>
              <select
                value={form.tur}
                onChange={(e) => setForm((f) => ({ ...f, tur: e.target.value }))}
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
                value={form.birim}
                onChange={(e) => setForm((f) => ({ ...f, birim: e.target.value }))}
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
          <Field label="Kritik eşik" hint="Stok bu değere eşit veya altına inince kritik listesinde görünür.">
            <input
              type="number"
              min={0}
              value={form.kritik_esik}
              onChange={(e) => setForm((f) => ({ ...f, kritik_esik: e.target.value }))}
              className={inputCls}
            />
          </Field>
          <label className="flex items-start gap-3 rounded-xl border border-[#2D9CDB]/30 bg-[#0e1b33] p-3 cursor-pointer">
            <input
              type="checkbox"
              checked={form.renge_bagli}
              onChange={(e) => setForm((f) => ({ ...f, renge_bagli: e.target.checked }))}
              className="w-4 h-4 mt-0.5 accent-[#5EBE2F]"
            />
            <span>
              <span className="block text-sm font-bold text-white">Renge bağlı</span>
              <span className="block text-[11px] text-gray-400">
                Üretimde bu parça kullanıldığında Siyah / Beyaz renk seçimi zorunlu olur.
              </span>
            </span>
          </label>
        </div>
      </Modal>

      {/* Stok girişi */}
      <Modal
        open={!!stockPart}
        onClose={() => setStockPart(null)}
        title="Stok Girişi / Düzeltme"
        subtitle={stockPart ? `${stockPart.ad} · Mevcut stok: ${stockPart.stok} ${stockPart.birim}` : ''}
        footer={
          <>
            <button onClick={() => setStockPart(null)} className={btnSecondary} disabled={stockSaving}>
              Vazgeç
            </button>
            <button onClick={handleStockSave} className={btnPrimary} disabled={stockSaving}>
              {stockSaving ? 'Kaydediliyor...' : 'Hareketi Kaydet'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Hareket nedeni" required>
            <select
              value={stockReason}
              onChange={(e) => setStockReason(e.target.value as 'giris' | 'sayim')}
              className={inputCls}
            >
              <option value="giris">Stok girişi (satın alma / tedarik)</option>
              <option value="sayim">Sayım düzeltmesi (eksi olabilir)</option>
            </select>
          </Field>
          <Field
            label="Miktar"
            required
            hint={
              stockReason === 'sayim'
                ? 'Pozitif değer stok ekler, negatif değer stok düşer.'
                : 'Pozitif bir miktar girin.'
            }
          >
            <input
              type="number"
              value={stockQty}
              onChange={(e) => setStockQty(e.target.value)}
              className={inputCls}
              autoFocus
            />
          </Field>
          <div className="rounded-xl border border-[#2D9CDB]/30 bg-[#0e1b33] p-3 text-xs text-gray-300">
            Bu işlem <b className="text-white">stok_hareketler</b> tablosuna kayıt yazar ve parça stoğunu
            aynı işlem içinde günceller.
          </div>
        </div>
      </Modal>
    </div>
  );
};
