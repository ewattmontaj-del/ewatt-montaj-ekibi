import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FileText, Plus, Trash2, Truck } from 'lucide-react';
import { AppUser } from '../types';
import { formatDateTR } from '../utils/dateFormat';
import { parcaSecimEtiketi } from './parcaKodu';
import {
  tedarikciMalKabul,
  uploadFaturaDosyasi,
} from './stokApi';
import { partTypeLabel, StokPart } from './types';
import { btnGhost, btnPrimary, btnSecondary, Field, inputCls, Modal } from './ui';

interface Props {
  open: boolean;
  parts: StokPart[];
  /** Kayıtlı parçalardan toplanan tedarikçi firma/kod önerileri. */
  tedarikciOnerileri: string[];
  currentUser: AppUser;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
  onShowToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

interface MalKabulSatiri {
  id: string;
  partId: string;
  miktar: string;
}

const FATURA_UZANTILARI = /\.(pdf|png|jpe?g|webp)$/i;
const FATURA_MIME = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];
const MAX_DOSYA_BOYUTU = 20 * 1024 * 1024; // 20 MB (migration ile aynı sınır)

function yeniSatir(): MalKabulSatiri {
  const id =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return { id, partId: '', miktar: '1' };
}

/** GG.AA.YYYY metnini RPC için YYYY-AA-GG'ye çevirir; geçersizse null. */
function gelisTarihiniIsoCevir(deger: string): string | null {
  const eslesen = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(deger.trim());
  if (!eslesen) return null;
  const gun = Number(eslesen[1]);
  const ay = Number(eslesen[2]);
  const yil = Number(eslesen[3]);
  if (gun < 1 || gun > 31 || ay < 1 || ay > 12 || yil < 2000) return null;
  const iso = `${yil}-${String(ay).padStart(2, '0')}-${String(gun).padStart(2, '0')}`;
  const kontrol = new Date(`${iso}T00:00:00Z`);
  if (
    Number.isNaN(kontrol.getTime()) ||
    kontrol.getUTCDate() !== gun ||
    kontrol.getUTCMonth() + 1 !== ay ||
    kontrol.getUTCFullYear() !== yil
  ) {
    return null;
  }
  return iso;
}

function dosyaBoyutu(byte: number): string {
  if (byte < 1024) return `${byte} B`;
  if (byte < 1024 * 1024) return `${(byte / 1024).toFixed(1)} KB`;
  return `${(byte / (1024 * 1024)).toFixed(1)} MB`;
}

export const TedarikciMalKabulModal: React.FC<Props> = ({
  open,
  parts,
  tedarikciOnerileri,
  currentUser,
  onClose,
  onSaved,
  onShowToast,
}) => {
  const [tedarikci, setTedarikci] = useState('');
  const [faturaNo, setFaturaNo] = useState('');
  const [gelisTarihi, setGelisTarihi] = useState(() => formatDateTR(new Date()));
  const [notMetni, setNotMetni] = useState('');
  const [dosya, setDosya] = useState<File | null>(null);
  const [faturaUrl, setFaturaUrl] = useState<string | null>(null);
  const [faturaDosyaAdi, setFaturaDosyaAdi] = useState<string | null>(null);
  const [satirlar, setSatirlar] = useState<MalKabulSatiri[]>([yeniSatir()]);
  const [surukleniyor, setSurukleniyor] = useState(false);
  const [kaydediliyor, setKaydediliyor] = useState(false);
  const dosyaRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setTedarikci('');
    setFaturaNo('');
    setGelisTarihi(formatDateTR(new Date()));
    setNotMetni('');
    setDosya(null);
    setFaturaUrl(null);
    setFaturaDosyaAdi(null);
    setSatirlar([yeniSatir()]);
    setSurukleniyor(false);
  }, [open]);

  const gecerliSatirlar = useMemo(
    () =>
      satirlar
        .map((satir) => ({
          part_id: satir.partId,
          miktar: Math.trunc(Number(satir.miktar) || 0),
        }))
        .filter((satir) => !!satir.part_id && satir.miktar > 0),
    [satirlar]
  );

  const toplamAdet = gecerliSatirlar.reduce((toplam, satir) => toplam + satir.miktar, 0);

  // Pasif parçalar mal kabul seçiminde gösterilmez.
  const secilebilirParts = useMemo(
    () => parts.filter((part) => part.aktif !== false),
    [parts]
  );

  const dosyaSec = (secilen: File | null | undefined) => {
    if (!secilen) return;
    if (!FATURA_UZANTILARI.test(secilen.name) && !FATURA_MIME.includes(secilen.type)) {
      onShowToast('Yalnızca PDF, PNG, JPG veya WEBP dosyası yükleyebilirsiniz.', 'error');
      return;
    }
    if (secilen.size > MAX_DOSYA_BOYUTU) {
      onShowToast('Fatura dosyası en fazla 20 MB olabilir.', 'error');
      return;
    }
    setDosya(secilen);
    setFaturaUrl(null);
    setFaturaDosyaAdi(null);
  };

  const satirGuncelle = (id: string, patch: Partial<MalKabulSatiri>) => {
    setSatirlar((onceki) =>
      onceki.map((satir) => (satir.id === id ? { ...satir, ...patch } : satir))
    );
  };

  const handleKaydet = async () => {
    if (kaydediliyor) return;

    if (!tedarikci.trim()) {
      onShowToast('Tedarikçi firma zorunludur.', 'error');
      return;
    }
    if (!faturaNo.trim()) {
      onShowToast('Fatura / İrsaliye numarası zorunludur.', 'error');
      return;
    }
    const tarihIso = gelisTarihiniIsoCevir(gelisTarihi);
    if (!tarihIso) {
      onShowToast('Geliş tarihi GG.AA.YYYY biçiminde olmalıdır (örn. 17.12.2026).', 'error');
      return;
    }
    if (gecerliSatirlar.length === 0) {
      onShowToast('En az bir malzeme seçin ve pozitif adet girin.', 'error');
      return;
    }

    setKaydediliyor(true);
    try {
      let url = faturaUrl;
      let dosyaAdi = faturaDosyaAdi;
      if (dosya) {
        const yukleme = await uploadFaturaDosyasi(dosya);
        url = yukleme.url;
        dosyaAdi = yukleme.dosyaAdi;
        setFaturaUrl(url);
        setFaturaDosyaAdi(dosyaAdi);
      }

      const sonuc = await tedarikciMalKabul({
        tedarikci: tedarikci.trim(),
        faturaNo: faturaNo.trim(),
        faturaTarihi: tarihIso,
        notMetni: notMetni.trim() || undefined,
        faturaUrl: url,
        faturaDosyaAdi: dosyaAdi,
        kalemler: gecerliSatirlar,
        olusturan: currentUser.fullName,
      });

      onShowToast(
        `${tedarikci.trim()} mal kabulü kaydedildi: ${sonuc.kalem_sayisi} kalem / ${sonuc.toplam_adet} adet stoğa işlendi.`,
        'success'
      );
      onClose();
      await onSaved();
    } catch (err: any) {
      onShowToast(err?.message || 'Mal kabul kaydedilemedi.', 'error');
    } finally {
      setKaydediliyor(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!kaydediliyor) onClose();
      }}
      title="Tedarikçi Mal Kabul / Fatura Girişi"
      subtitle="Gelen malzemeler tek fatura altında stoğa işlenir; her satır için stok hareketi oluşturulur."
      panelClassName="max-w-4xl"
      footer={
        <>
          <button
            onClick={onClose}
            className={btnSecondary}
            disabled={kaydediliyor}
          >
            Vazgeç
          </button>
          <button
            onClick={() => void handleKaydet()}
            className={btnPrimary}
            disabled={kaydediliyor || secilebilirParts.length === 0}
          >
            {kaydediliyor ? 'Kaydediliyor...' : 'Stoğa İşle ve Faturayı Kaydet'}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Tedarikçi Firma" required hint="Kayıtlı kodlardan seçebilir veya yeni bir firma yazabilirsiniz.">
            <input
              value={tedarikci}
              onChange={(e) => setTedarikci(e.target.value)}
              placeholder="Örn: EASON, BATHU"
              className={inputCls}
              list="tedarikci-firma-onerileri"
            />
            <datalist id="tedarikci-firma-onerileri">
              {tedarikciOnerileri.map((oneri) => (
                <option key={oneri} value={oneri} />
              ))}
            </datalist>
          </Field>
          <Field label="Fatura / İrsaliye No" required>
            <input
              value={faturaNo}
              onChange={(e) => setFaturaNo(e.target.value)}
              placeholder="Örn: EASON-2026-1487"
              className={inputCls}
            />
          </Field>
          <Field label="Geliş Tarihi" required hint="GG.AA.YYYY biçiminde; varsayılan olarak bugün gelir.">
            <input
              value={gelisTarihi}
              onChange={(e) => setGelisTarihi(e.target.value)}
              placeholder="GG.AA.YYYY"
              inputMode="numeric"
              className={inputCls}
            />
          </Field>
          <Field label="Açıklama / Not" hint="Opsiyonel. Fatura kaydına not olarak eklenir.">
            <input
              value={notMetni}
              onChange={(e) => setNotMetni(e.target.value)}
              placeholder="Örn: Kasa ve kablo siparişi, eksik kalem sonraki sevk"
              className={inputCls}
            />
          </Field>
        </div>

        <div className="rounded-xl border border-[#2D9CDB]/30 bg-[#0e1b33]/70 p-3 space-y-2">
          <div className="text-xs font-bold text-gray-200 flex items-center gap-2">
            <FileText className="w-4 h-4 text-[#7dd3fc]" /> Fatura PDF / Dosyası Yükle (Opsiyonel)
          </div>
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setSurukleniyor(true);
            }}
            onDragLeave={() => setSurukleniyor(false)}
            onDrop={(e) => {
              e.preventDefault();
              setSurukleniyor(false);
              dosyaSec(e.dataTransfer.files?.[0]);
            }}
            className={`rounded-xl border-2 border-dashed px-3 py-4 text-center transition-colors ${
              surukleniyor
                ? 'border-[#5EBE2F] bg-emerald-950/30'
                : 'border-[#2D9CDB]/40 bg-[#0b1528]'
            }`}
          >
            <input
              ref={dosyaRef}
              type="file"
              accept=".pdf,application/pdf,image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => {
                dosyaSec(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => dosyaRef.current?.click()}
              className={btnSecondary}
              disabled={kaydediliyor}
            >
              <FileText className="w-3.5 h-3.5" /> Dosya Seç veya Sürükle
            </button>
            <p className="text-[11px] text-gray-500 mt-2">
              PDF, PNG, JPG veya WEBP · en fazla 20 MB · kamera kullanılmaz
            </p>
          </div>
          {dosya && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/40 bg-emerald-950/30 px-3 py-2 text-xs">
              <span className="text-emerald-100 min-w-0 break-all">
                <b>{dosya.name}</b> <span className="text-emerald-300/80">({dosyaBoyutu(dosya.size)})</span>
              </span>
              <button
                type="button"
                onClick={() => {
                  setDosya(null);
                  setFaturaUrl(null);
                  setFaturaDosyaAdi(null);
                }}
                className={btnGhost}
                disabled={kaydediliyor}
              >
                <Trash2 className="w-3.5 h-3.5" /> Kaldır
              </button>
            </div>
          )}
          {faturaUrl && !dosya && (
            <p className="text-[11px] text-emerald-300">
              Fatura dosyası yüklendi: {faturaDosyaAdi || 'dosya'}
            </p>
          )}
        </div>

        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-bold text-gray-200 flex items-center gap-2">
              <Truck className="w-4 h-4 text-[#2ED9A0]" /> Gelen Malzemeler ve Adetler
            </div>
            <button
              type="button"
              onClick={() => setSatirlar((onceki) => [...onceki, yeniSatir()])}
              className={btnGhost}
              disabled={kaydediliyor}
            >
              <Plus className="w-3.5 h-3.5" /> Yeni Malzeme Satırı Ekle
            </button>
          </div>

          <div className="space-y-2">
            {satirlar.map((satir, index) => (
              <div
                key={satir.id}
                className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_7rem_auto] gap-2 items-end rounded-xl border border-[#2D9CDB]/20 bg-[#0e1b33]/60 p-2.5"
              >
                <Field label={`Malzeme ${index + 1}`} required>
                  <select
                    value={satir.partId}
                    onChange={(e) => satirGuncelle(satir.id, { partId: e.target.value })}
                    className={inputCls}
                    disabled={kaydediliyor}
                  >
                    <option value="">Parça seçin</option>
                    {secilebilirParts.map((part) => (
                      <option key={part.id} value={part.id}>
                        {parcaSecimEtiketi(part)} — {partTypeLabel(part.tur)} · Stok: {part.stok}{' '}
                        {part.birim}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Adet" required>
                  <input
                    type="number"
                    min={1}
                    step={1}
                    value={satir.miktar}
                    onChange={(e) => satirGuncelle(satir.id, { miktar: e.target.value })}
                    className={inputCls}
                    disabled={kaydediliyor}
                  />
                </Field>
                <button
                  type="button"
                  onClick={() =>
                    setSatirlar((onceki) => onceki.filter((s) => s.id !== satir.id))
                  }
                  disabled={satirlar.length === 1 || kaydediliyor}
                  className={`${btnGhost} text-red-300 border-red-500/30 hover:bg-red-950/40 disabled:opacity-40`}
                  title="Satırı kaldır"
                  aria-label={`${index + 1}. satırı kaldır`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>

          {secilebilirParts.length === 0 && (
            <p className="text-[11px] text-amber-300">
              Önce Parçalar Deposu'na en az bir aktif parça ekleyin.
            </p>
          )}

          <div className="rounded-xl border border-[#2ED9A0]/30 bg-emerald-950/20 px-3 py-2 text-sm font-bold text-emerald-100">
            Toplam: <span className="text-white">{gecerliSatirlar.length} Kalem</span> /{' '}
            <span className="text-white">{toplamAdet} Adet Malzeme</span>
          </div>
        </div>
      </div>
    </Modal>
  );
};
