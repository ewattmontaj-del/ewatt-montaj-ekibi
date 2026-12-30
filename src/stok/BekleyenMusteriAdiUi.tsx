import React, { useEffect, useState } from 'react';
import { Clock, Pencil } from 'lucide-react';
import { BEKLEYEN_MUSTERI_ADI } from './musteriAdiBekleniyor';
import { updateBekleyenMusteriAdi } from './stokApi';
import { btnPrimary, btnSecondary, Field, inputCls, Modal } from './ui';

/** "Müşteri adı *" alanının hemen altında gösterilen hızlı seçenek. */
export const MusteriAdiSonradanCheckbox: React.FC<{
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}> = ({ checked, onChange, disabled }) => (
  <label
    className={`flex items-start gap-2 rounded-xl border p-2.5 cursor-pointer select-none transition-colors ${
      checked
        ? 'border-orange-500/40 bg-orange-950/30'
        : 'border-[#2D9CDB]/25 bg-[#0e1b33] hover:border-orange-500/40'
    } ${disabled ? 'opacity-60 cursor-not-allowed' : ''}`}
  >
    <input
      type="checkbox"
      checked={checked}
      disabled={disabled}
      onChange={(e) => onChange(e.target.checked)}
      className="w-4 h-4 mt-0.5 accent-orange-500 shrink-0"
    />
    <span className="min-w-0">
      <span className="block text-xs font-bold text-orange-300">
        Müşteri adı sonradan girilecek
      </span>
      <span className="block text-[11px] text-gray-400">
        Seçildiğinde müşteri adı otomatik &ldquo;{BEKLEYEN_MUSTERI_ADI}&rdquo; olarak dolar;
        stok düşümü ve fiş oluşturulur, gerçek ad sonradan girilir.
      </span>
    </span>
  </label>
);

/** Fişler ve İşlem Geçmişi satırlarında gösterilen turuncu uyarı + hızlı aksiyon. */
export const BekleyenMusteriRozeti: React.FC<{
  onEditle: () => void;
  className?: string;
}> = ({ onEditle, className = '' }) => (
  <span className={`inline-flex flex-wrap items-center gap-1.5 ${className}`}>
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-orange-500/40 bg-orange-950/50 text-orange-300 text-[11px] font-black whitespace-nowrap">
      <Clock className="w-3 h-3" /> İsim Bekleniyor
    </span>
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onEditle();
      }}
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border border-orange-500/40 bg-orange-500/20 hover:bg-orange-950/30 text-orange-300 text-[11px] font-bold whitespace-nowrap transition-colors cursor-pointer"
    >
      <Pencil className="w-3 h-3" /> Müşteri Adı Gir
    </button>
  </span>
);

/** Gerçek müşteri adını girip ilgili fiş / cihaz / hareket kayıtlarını güncelleyen küçük kutu. */
export const MusteriAdiGirModal: React.FC<{
  open: boolean;
  islemId?: string | null;
  faturaNo?: string | null;
  mevcutAd?: string | null;
  onClose: () => void;
  onSaved: (yeniAd: string) => void | Promise<void>;
  zIndexClass?: string;
}> = ({ open, islemId, faturaNo, mevcutAd, onClose, onSaved, zIndexClass = 'z-[60]' }) => {
  const [ad, setAd] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setAd('');
      setError('');
      setSaving(false);
    }
  }, [open, islemId, faturaNo]);

  const kaydet = async (e: React.FormEvent) => {
    e.preventDefault();
    const yeniAd = ad.trim();
    if (!yeniAd) {
      setError('Müşteri adı zorunludur.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await updateBekleyenMusteriAdi({ islemId, faturaNo, yeniMusteriAdi: yeniAd });
      await onSaved(yeniAd);
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Müşteri adı güncellenemedi.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Müşteri Adı Gir"
      subtitle={
        <>
          {faturaNo ? (
            <>
              Fiş No: <span className="font-mono text-[#2ED9A0]">{faturaNo}</span>
            </>
          ) : null}
          {mevcutAd ? ` · ${mevcutAd}` : ''}
        </>
      }
      zIndexClass={zIndexClass}
      footer={
        <>
          <button type="button" onClick={onClose} className={btnSecondary} disabled={saving}>
            Vazgeç
          </button>
          <button
            type="submit"
            form="bekleyen-musteri-adi-form"
            className={btnPrimary}
            disabled={saving}
          >
            <Pencil className="w-4 h-4" /> {saving ? 'Kaydediliyor...' : 'Müşteri Adını Kaydet'}
          </button>
        </>
      }
    >
      <form id="bekleyen-musteri-adi-form" onSubmit={(e) => void kaydet(e)} className="space-y-3">
        <div className="rounded-xl border border-orange-500/40 bg-orange-950/30 p-3 text-xs text-orange-300">
          Bu kayıt &ldquo;{BEKLEYEN_MUSTERI_ADI}&rdquo; ile oluşturuldu. Gerçek müşteri adını
          kaydettiğinizde fiş, stok hareketi ve cihaz kayıtları güncellenir; fişi yeniden
          yazdırdığınızda gerçek ad çıkar.
        </div>
        <Field label="Gerçek müşteri / firma adı" required>
          <input
            autoFocus
            value={ad}
            onChange={(e) => setAd(e.target.value)}
            placeholder="Müşteri adını yazın..."
            className={inputCls}
            disabled={saving}
          />
        </Field>
        {error && (
          <div className="rounded-xl border border-red-500/40 bg-red-950/30 p-2.5 text-xs text-red-200">
            {error}
          </div>
        )}
      </form>
    </Modal>
  );
};
