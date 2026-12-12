import { ImageFieldControl, ImagePreviewLightbox } from './imageUpload';
import React, { useMemo, useRef, useState } from 'react';
import { AlertTriangle, PackagePlus, Pencil, Plus, Power, Search, Trash2 } from 'lucide-react';
import { AppUser } from '../types';
import { isStokAdminUser } from './permissions';
import { isAksesuar, partTypeLabel, PART_TYPES, PART_UNITS, StokPart } from './types';
import {
  createPart,
  deletePart,
  partUsage,
  setPartActive,
  stockEntry,
  updatePart,
  type PartUsage,
} from './stokApi';
import {
  isKablo,
  kabloMetre,
  kabloyaGoreSirala,
  onerilenKabloAdi,
  parcaAramayaUyar,
  parseKabloBilgisi,
} from './kablo';
import {
  normalizeParcaKodu,
  parcaGorunenAd,
  parcaKodu,
  parcaSecimEtiketi,
} from './parcaKodu';
import { notifyApp } from '../lib/appNotifications';

type KritikStokParcasi = Pick<StokPart, 'ad' | 'birim' | 'kritik_esik'>;

/** Eşik yukarıdan aşağıya geçildiğinde bir kez kritik stok bildirimi üretir. */
function notifyCriticalStock(
  part: KritikStokParcasi,
  yeniStok: number,
  oncekiStok?: number,
  actor?: string
): void {
  const esik = Number(part.kritik_esik) || 0;
  if (esik <= 0 || !Number.isFinite(yeniStok) || yeniStok > esik) return;
  if (oncekiStok !== undefined && Number.isFinite(oncekiStok) && oncekiStok <= esik) return;
  notifyApp({
    type: 'stock',
    title: 'Kritik stok',
    body: `${part.ad} • ${yeniStok} ${part.birim} kaldı`,
    actor,
  });
}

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
  /** Kablo uzunluğu yalnızca formda tutulur; kayıtta adın içine yazılır. */
  kabloMetre: string;
  kabloOnEk: string;
  /** Malzeme / Kart Kodu: kayıtta stok_parts.kod kolonuna yazılır (opsiyonel). */
  kod: string;
  /** Yeni aksesuar için ilk stok; kayıt sonrası Stok Girişi hareketiyle yazılır. */
  baslangicStok: string;
  image_url: string | null;
}

const emptyForm: PartForm = {
  ad: '',
  tur: 'diger',
  birim: 'adet',
  kritik_esik: '0',
  kabloMetre: '',
  kabloOnEk: '',
  kod: '',
  baslangicStok: '0',
  image_url: null,
};

type GrupFiltresi = 'tumu' | 'kablo' | 'koli' | 'diger';

export const PartsScreen: React.FC<Props> = ({ parts, currentUser, onReload, onShowToast }) => {
  const isStokAdmin = isStokAdminUser(currentUser);
  const [search, setSearch] = useState('');
  const [grup, setGrup] = useState<GrupFiltresi>('tumu');
  const adTouchedRef = useRef(false);
  const [showInactive, setShowInactive] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<StokPart | null>(null);
  const [form, setForm] = useState<PartForm>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [previewImg, setPreviewImg] = useState<{ src: string; title: string } | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<StokPart | null>(null);
  const [checkingUsage, setCheckingUsage] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const [stockPart, setStockPart] = useState<StokPart | null>(null);
  const [stockQty, setStockQty] = useState('1');
  const [stockReason, setStockReason] = useState<'giris' | 'sayim'>('giris');
  const [stockSaving, setStockSaving] = useState(false);

  const filtered = useMemo(() => {
    return parts.filter((part) => {
      if (!showInactive && !part.aktif) return false;
      if (grup === 'kablo' && !isKablo(part)) return false;
      if (grup === 'koli' && part.tur !== 'koli') return false;
      if (grup === 'diger' && (isKablo(part) || part.tur === 'koli')) return false;
      return parcaAramayaUyar(part, search);
    });
  }, [parts, search, showInactive, grup]);

  const gruplar = useMemo(() => {
    const kablolar = kabloyaGoreSirala(filtered.filter(isKablo));
    const digerler = filtered.filter((part) => !isKablo(part));
    const turler = Array.from(new Set(digerler.map((part) => part.tur))).sort((a, b) => {
      const ia = PART_TYPES.indexOf(a);
      const ib = PART_TYPES.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b, 'tr');
    });
    return [
      ...(kablolar.length > 0
        ? [{ key: 'kablo', label: 'Kablo', parts: kablolar }]
        : []),
      ...turler.map((tur) => ({
        key: tur,
        label: partTypeLabel(tur),
        parts: digerler
          .filter((part) => part.tur === tur)
          .sort((a, b) => a.ad.localeCompare(b.ad, 'tr')),
      })),
    ];
  }, [filtered]);

  /** Ad alanı elle düzenlendiyse otomatik öneri üzerine yazmaz. */
  const setAdModified = (touched: boolean) => {
    adTouchedRef.current = touched;
  };

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm);
    setAdModified(false);
    setFormOpen(true);
  };

  const openEdit = (part: StokPart) => {
    const bilgi = parseKabloBilgisi(part.ad);
    // Yeni kayıtlarda kod kolondan, eski aksesuarlarda adın [KOD] ekinden okunur.
    const ad = parcaGorunenAd(part);
    const kod = parcaKodu(part) ?? '';
    setEditing(part);
    setForm({
      ad,
      tur: part.tur,
      birim: part.birim,
      kritik_esik: String(part.kritik_esik),
      kabloMetre: isKablo(part) && bilgi.metre !== null ? String(bilgi.metre) : '',
      kabloOnEk: isKablo(part) ? bilgi.onEk : '',
      kod,
      baslangicStok: '',
      image_url: part.image_url || null,
    });
    // Mevcut ad korunur; istenirse "Önerilen adı uygula" ile yenilenir.
    setAdModified(true);
    setFormOpen(true);
  };

  const updateForm = (patch: Partial<PartForm>) => {
    setForm((prev) => {
      const next = { ...prev, ...patch };
      if (next.tur === 'kablo' && !adTouchedRef.current) {
        const metre = next.kabloMetre.trim() ? Number(next.kabloMetre) : null;
        next.ad = onerilenKabloAdi(next.kabloOnEk, metre);
      }
      return next;
    });
  };

  const onerilenAd = form.tur === 'kablo'
    ? onerilenKabloAdi(form.kabloOnEk, form.kabloMetre.trim() ? Number(form.kabloMetre) : null)
    : '';

  const applyOnerilenAd = () => {
    if (!onerilenAd) return;
    setForm((prev) => ({ ...prev, ad: onerilenAd }));
    setAdModified(false);
  };

  const handleSave = async () => {
    if (!form.ad.trim()) {
      onShowToast('Parça adı zorunludur.', 'error');
      return;
    }
    const aksesuar = isAksesuar(form);
    const baslangic = aksesuar && !editing ? Math.trunc(Number(form.baslangicStok) || 0) : 0;
    if (aksesuar && !editing && baslangic < 0) {
      onShowToast('Başlangıç stoğu negatif olamaz.', 'error');
      return;
    }
    const kayitAdi = form.ad.trim();
    // Kod tek kolonda saklanır; kayıt standardı trim + büyük harf (boşsa null).
    const kod = normalizeParcaKodu(form.kod);
    const etiket = parcaSecimEtiketi({ ad: kayitAdi, kod });
    setSaving(true);
    try {
      const payload = {
        ad: kayitAdi,
        tur: form.tur,
        birim: form.birim,
        kritik_esik: Math.max(0, Number(form.kritik_esik) || 0),
        // Aksesuar bağımsız satılır; reçete/üretim renk mantığına dahil edilmez.
        // "Renge bağlı" seçeneği arayüzden kaldırıldı: yeni parçalarda varsayılan false
        // gönderilir, mevcut kayıtlarda ise eski değer korunur (şema ve üretim akışı bozulmasın).
        renge_bagli: aksesuar ? false : editing ? editing.renge_bagli : false,
        kod,
        image_url: form.image_url,
      };
      if (editing) {
        await updatePart(editing.id, payload);
        onShowToast(`${etiket} güncellendi.`, 'success');
      } else {
        const olusturulan = await createPart(payload);
        // Başlangıç stoğu doğrudan düzenlenmez; mevcut Stok Girişi hareketiyle yazılır.
        if (baslangic > 0) {
          const yeniStok = await stockEntry(olusturulan.id, baslangic, 'giris', currentUser.fullName);
          notifyApp({
            type: 'stock',
            title: 'Stok girişi',
            body: `${etiket} • ${baslangic} ${payload.birim}`,
            actor: currentUser.fullName || currentUser.email,
          });
          notifyCriticalStock(
            { ad: etiket, birim: payload.birim, kritik_esik: payload.kritik_esik },
            yeniStok,
            undefined,
            currentUser.fullName || currentUser.email
          );
          onShowToast(
            `${etiket} eklendi. Başlangıç stoğu: ${yeniStok} ${payload.birim}.`,
            'success'
          );
        } else {
          onShowToast(`${etiket} eklendi. Stok girişi ile miktar tanımlayabilirsiniz.`, 'success');
        }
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

  const kullanimMesaji = (usage: PartUsage) => {
    const parcalar: string[] = [];
    if (usage.bom) parcalar.push(`${usage.bom} reçetede`);
    if (usage.koliTipleri) parcalar.push(`${usage.koliTipleri} koli tipinde`);
    if (usage.islemKalemleri) parcalar.push(`${usage.islemKalemleri} işlem kaleminde`);
    if (usage.hareketler) parcalar.push(`${usage.hareketler} stok hareketinde`);
    const neden = parcalar.length > 0 ? parcalar.join(' / ') : `${usage.toplam} kayıtta`;
    return `Bu parça ${neden} kullanılıyor. Silinemez, pasife alınabilir.`;
  };

  const handleDeleteClick = async (part: StokPart) => {
    if (checkingUsage || deleting) return;
    setCheckingUsage(true);
    try {
      const usage = await partUsage(part.id);
      if (usage.toplam > 0) {
        // Kullanım varsa onay penceresi açılmaz; yalnızca uyarı gösterilir.
        onShowToast(`${part.ad} — ${kullanimMesaji(usage)}`, 'error');
        return;
      }
      setDeleteTarget(part);
    } catch (err: any) {
      onShowToast(err?.message || 'Parçanın kullanımı kontrol edilemedi.', 'error');
    } finally {
      setCheckingUsage(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deletePart(deleteTarget.id);
      onShowToast(`${deleteTarget.ad} kalıcı olarak silindi.`, 'success');
      setDeleteTarget(null);
      await onReload();
    } catch (err: any) {
      // FK / RLS / ağ hataları burada yakalanır; ekran çökmez.
      onShowToast(err?.message || 'Parça silinemedi.', 'error');
    } finally {
      setDeleting(false);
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
      const isDuzeltme = stockReason !== 'giris';
      notifyApp({
        type: isDuzeltme ? 'correction' : 'stock',
        title: isDuzeltme ? 'Stok düzeltmesi' : 'Stok girişi',
        body: `${stockPart.ad} • ${qty} ${stockPart.birim}`,
        actor: currentUser.fullName || currentUser.email,
      });
      notifyCriticalStock(
        stockPart,
        yeni,
        stockPart.stok,
        currentUser.fullName || currentUser.email
      );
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
        {isStokAdmin && (
          <button onClick={openCreate} className={btnPrimary}>
            <Plus className="w-4 h-4" />
            Yeni Parça
          </button>
        )}
      </div>

      <div className={`${cardCls} p-3 flex flex-col sm:flex-row gap-2 sm:items-center`}>
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-gray-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Parça adı, kodu, türü veya '7 metre' ara..."
            className={`${inputCls} pl-9`}
          />
        </div>
        <select
          value={grup}
          onChange={(e) => setGrup(e.target.value as GrupFiltresi)}
          className={`${inputCls} sm:w-36`}
          title="Grup filtresi"
        >
          <option value="tumu">Tüm gruplar</option>
          <option value="kablo">Kablo</option>
          <option value="koli">Koli</option>
          <option value="diger">Diğer</option>
        </select>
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
                ? 'Reçete oluşturmadan önce kasa, kablo, PCB gibi parçaları ekleyin.'
                : 'Arama kelimesini değiştirin veya pasif parçaları gösterin.'
            }
            action={
              isStokAdmin && parts.length === 0 ? (
                <button onClick={openCreate} className={btnPrimary}>
                  <Plus className="w-4 h-4" /> İlk Parçayı Ekle
                </button>
              ) : undefined
            }
          />
        </div>
      ) : (
        <div className={`${cardCls} overflow-hidden`}>
          {gruplar.map((grup) => (
            <div key={grup.key}>
              <div className="px-3 sm:px-4 py-2 bg-[#0e1b33]/70 border-b border-[#2D9CDB]/20 text-[11px] font-black uppercase tracking-wide text-gray-300 flex items-center gap-2">
                {grup.label}
                <span className="text-gray-500 font-bold normal-case tracking-normal">
                  ({grup.parts.length})
                </span>
              </div>
              <div className="divide-y divide-gray-800/80">
                {grup.parts.map((part) => {
                  const critical = part.stok <= part.kritik_esik;
                  const metre = isKablo(part) ? kabloMetre(part) : null;
                  const kod = parcaKodu(part);
                  return (
                    <div
                      key={part.id}
                      className="p-3 sm:p-4 flex flex-col sm:flex-row sm:items-center gap-3"
                    >
                      <div className="flex items-start sm:items-center gap-3 flex-1 min-w-0">
                        <button
                          type="button"
                          onClick={() =>
                            part.image_url &&
                            setPreviewImg({ src: part.image_url, title: parcaGorunenAd(part) })
                          }
                          className="w-11 h-11 rounded-xl border border-[#2D9CDB]/30 bg-white/95 flex items-center justify-center overflow-hidden shrink-0"
                          title={part.image_url ? `${parcaGorunenAd(part)} fotoğrafını büyüt` : 'Fotoğraf yok'}
                        >
                          {part.image_url ? (
                            <img
                              src={part.image_url}
                              alt={parcaGorunenAd(part)}
                              className="w-full h-full object-contain p-1"
                            />
                          ) : (
                            <PackagePlus className="w-5 h-5 text-gray-400" />
                          )}
                        </button>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-bold text-white text-sm">
                              {parcaGorunenAd(part)}
                            </span>
                            {kod && <PartCodeBadge code={kod} />}
                            <Badge tone="blue">{partTypeLabel(part.tur)}</Badge>
                            {metre !== null && <Badge tone="green">{metre} metre</Badge>}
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

                      {isStokAdmin && (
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
                          <button
                            onClick={() => handleDeleteClick(part)}
                            className={`${btnGhost} text-red-300 border-red-500/30 hover:bg-red-950/40`}
                            disabled={checkingUsage || deleting}
                            title="Kullanılmıyorsa kalıcı olarak sil"
                          >
                            <Trash2 className="w-3.5 h-3.5" /> Sil
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Parça formu */}
      <Modal
        open={isStokAdmin && formOpen}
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
          <ImageFieldControl label="Parça Fotoğrafı (Opsiyonel)" value={form.image_url} onChange={(val) => updateForm({ image_url: val })} onError={(msg) => onShowToast(msg, 'error')} />
          <Field label="Parça adı" required>
            <input
              value={form.ad}
              onChange={(e) => {
                setAdModified(true);
                updateForm({ ad: e.target.value });
              }}
              placeholder="Örn: Wallbox ana kasa"
              className={inputCls}
              autoFocus
            />
          </Field>
          <Field
            label="Malzeme / Kart Kodu"
            hint="Opsiyonel. Kaydederken boşluklar temizlenir ve büyük harfe çevrilir (örn. pcb-22e-v2 → PCB-22E-V2)."
          >
            <input
              value={form.kod}
              onChange={(e) => updateForm({ kod: e.target.value })}
              placeholder="Örn: PCB-22E-V2, EKR-01"
              className={`${inputCls} font-mono uppercase`}
            />
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Tür" required>
              <select
                value={form.tur}
                onChange={(e) => {
                  const tur = e.target.value;
                  setAdModified(false);
                  updateForm({ tur, kabloMetre: '', kabloOnEk: '' });
                }}
                className={inputCls}
              >
                {PART_TYPES.map((tur) => (
                  <option key={tur} value={tur}>
                    {partTypeLabel(tur)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Birim" required>
              <select
                value={form.birim}
                onChange={(e) => updateForm({ birim: e.target.value })}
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

          {form.tur === 'kablo' && (
            <div className="rounded-xl border border-[#2D9CDB]/30 bg-[#0e1b33] p-3 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field label="Ön ek (opsiyonel)" hint="Örn: 22 kW">
                  <input
                    value={form.kabloOnEk}
                    onChange={(e) => {
                      setAdModified(false);
                      updateForm({ kabloOnEk: e.target.value });
                    }}
                    placeholder="22 kW"
                    className={inputCls}
                  />
                </Field>
                <Field label="Uzunluk (metre)" hint="Opsiyonel, sayısal">
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={form.kabloMetre}
                    onChange={(e) => {
                      setAdModified(false);
                      updateForm({ kabloMetre: e.target.value });
                    }}
                    placeholder="7"
                    className={inputCls}
                  />
                </Field>
              </div>
              {onerilenAd && (
                <button type="button" onClick={applyOnerilenAd} className={`${btnSecondary} w-full justify-center`}>
                  Önerilen adı uygula: <b className="text-white">{onerilenAd}</b>
                </button>
              )}
              <p className="text-[11px] text-gray-500">
                Uzunluk ayrı bir kolon tutulmaz; parça adına yazılır (örn. “22 kW kablo 7 metre”). Adı
                elle değiştirebilirsiniz.
              </p>
            </div>
          )}

          {isAksesuar(form) && (
            <div className="rounded-xl border border-[#5EBE2F]/30 bg-[#0e1b33] p-3 space-y-3">
              {!editing && (
                <Field
                  label="Başlangıç stoğu"
                  hint="Kayıt sonrası mevcut Stok Girişi hareketiyle eklenir; doğrudan stok düzenlemesi yapılmaz."
                >
                  <input
                    type="number"
                    min={0}
                    step="1"
                    value={form.baslangicStok}
                    onChange={(e) => updateForm({ baslangicStok: e.target.value })}
                    className={inputCls}
                  />
                </Field>
              )}
              <p className="text-[11px] text-gray-500">
                Aksesuar bağımsız satılır; reçeteye ve üretime eklenmez, cihazla ilişkilendirilmez.
                Parça Çıkışı’nda listelenir ve kritik stok listesinde takip edilir.
              </p>
            </div>
          )}

          <Field label="Kritik eşik" hint="Stok bu değere eşit veya altına inince kritik listesinde görünür.">
            <input
              type="number"
              min={0}
              value={form.kritik_esik}
              onChange={(e) => updateForm({ kritik_esik: e.target.value })}
              className={inputCls}
            />
          </Field>
        </div>
      </Modal>

      {/* Stok girişi */}
      <Modal
        open={isStokAdmin && !!stockPart}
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

      {/* Kullanılmayan parça için kalıcı silme onayı */}
      <Modal
        open={isStokAdmin && !!deleteTarget}
        onClose={() => !deleting && setDeleteTarget(null)}
        title="Parçayı Sil"
        subtitle={deleteTarget ? `${deleteTarget.ad} · ${deleteTarget.tur}` : ''}
        footer={
          <>
            <button
              onClick={() => setDeleteTarget(null)}
              className={btnSecondary}
              disabled={deleting}
            >
              Vazgeç
            </button>
            <button
              onClick={confirmDelete}
              className={`${btnSecondary} text-red-200 border-red-500/40 hover:bg-red-950/40`}
              disabled={deleting}
            >
              {deleting ? 'Siliniyor...' : 'Evet, Sil'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="rounded-xl border border-red-500/40 bg-red-950/30 p-3 text-xs font-bold text-red-100">
            Bu parça kalıcı olarak silinecek. Devam edilsin mi?
          </div>
          <p className="text-[11px] text-gray-400">
            Kullanım kontrolü tamamlandı: reçete, koli tipi, işlem kalemi ve stok hareketi kaydı
            bulunamadı. Geçmiş kaydı olan parçaları silmek yerine pasife alın.
          </p>
        </div>
      </Modal>
      <ImagePreviewLightbox src={previewImg?.src || null} title={previewImg?.title || ''} onClose={() => setPreviewImg(null)} />
    </div>
  );
};
