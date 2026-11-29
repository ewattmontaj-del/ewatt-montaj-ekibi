import React, { useEffect, useState } from 'react';
import { X, Truck, Package, AlertCircle } from 'lucide-react';
import { CARGO_COMPANIES, normalizeCargoCompanyName } from '../lib/cargoCompanies';
import { markShipped } from '../lib/shippingApi';

/**
 * Kargo firması seçenekleri tek kaynaktan gelir: `CARGO_COMPANIES`.
 * Eski kayıtlardaki farklı firma adları modal açıldığında ek seçenek olarak gösterilir.
 */

function normalizeCarrierForModal(value?: string | null): string {
  return normalizeCargoCompanyName(value);
}

interface ShippingModalProps {
  /** null ise modal kapalıdır. */
  deviceId: string | null;
  /** Başlıkta gösterilecek müşteri adı (opsiyonel). */
  deviceLabel?: string;
  /** Başlıkta gösterilecek takip kodu (opsiyonel). */
  deviceTrackingCode?: string;
  /** Mevcut kargo bilgisi varsa önceden doldurulur. */
  initialCarrier?: string;
  initialTrackingNumber?: string;
  onClose: () => void;
  /** Kayıt sunucuda başarıyla tamamlandığında çağrılır. */
  onSaved?: () => void;
}

/**
 * "Kargoya Ver" / sevkiyat modalı.
 * Yalnızca durumu "Teslime Hazır" olan cihazlar için açılır.
 * Kaydetme işlemi doğrudan client'tan değil, /api/shipping/mark-shipped
 * sunucu uç noktası üzerinden yapılır.
 */
export const ShippingModal: React.FC<ShippingModalProps> = ({
  deviceId,
  deviceLabel,
  deviceTrackingCode,
  initialCarrier,
  initialTrackingNumber,
  onClose,
  onSaved,
}) => {
  const [carrier, setCarrier] = useState('');
  const [trackingNumber, setTrackingNumber] = useState('');
  const [error, setError] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!deviceId) return;
    setCarrier(normalizeCarrierForModal(initialCarrier));
    setTrackingNumber(initialTrackingNumber || '');
    setError('');
    setIsSaving(false);
    // Alanların kendisine bağlı kal; modal her açılışta tazelenir.
  }, [deviceId, initialCarrier, initialTrackingNumber]);

  if (!deviceId) return null;

  const extraCarrier =
    carrier && !(CARGO_COMPANIES as readonly string[]).includes(carrier) ? carrier : '';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;

    if (!carrier.trim()) {
      setError('Lütfen kargo firmasını seçiniz.');
      return;
    }
    if (!trackingNumber.trim()) {
      setError('Lütfen kargo takip numarasını giriniz.');
      return;
    }

    setError('');
    setIsSaving(true);

    try {
      await markShipped({
        deviceId,
        carrier: carrier.trim(),
        trackingNumber: trackingNumber.trim(),
      });
      onSaved?.();
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Kargo bilgisi kaydedilemedi.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] overflow-y-auto bg-black/70 backdrop-blur-xs flex items-start sm:items-center justify-center p-4">
      <div className="rounded-2xl max-w-md w-full shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200 my-4 sm:my-8 max-h-[calc(100dvh-2rem)] flex flex-col bg-[#0f1a2e] text-white border border-[#1e2d47]">
        {/* Header */}
        <div className="bg-[#0f1a2e] text-white px-5 py-4 flex items-center justify-between border-b border-[#1e2d47]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-emerald-400/10 border border-emerald-400/40 rounded-xl flex items-center justify-center">
              <Truck className="w-5 h-5 text-emerald-400" />
            </div>
            <div>
              <h2 className="text-lg font-black text-white">Kargoya Ver</h2>
              <p className="text-xs text-slate-400">
                {deviceLabel || 'Cihaz'}
                {deviceTrackingCode ? ` · ${deviceTrackingCode}` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            className="text-slate-400 hover:text-white p-2 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 sm:p-5 space-y-4 min-h-0 flex-1 overflow-y-auto">
          {error && (
            <div className="p-3 bg-red-950/60 border border-red-500/60 rounded-xl text-red-200 text-sm font-semibold flex items-center gap-2">
              <AlertCircle className="w-5 h-5 text-red-400 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <p className="text-xs text-slate-300 bg-[#0b1526] border border-[#1e2d47] rounded-xl px-3 py-2.5">
            Kaydet'e basıldığında cihazın durumu{' '}
            <strong className="text-emerald-400">Kargoda</strong> olur. Teslim tarihi boş
            bırakılır.
          </p>

          <div>
            <label className="text-sm font-bold text-slate-200 mb-1.5 flex items-center gap-1.5">
              <Truck className="w-4 h-4 text-emerald-400" />
              <span>Kargo Firması *</span>
            </label>
            <select
              value={carrier}
              onChange={(e) => setCarrier(e.target.value)}
              disabled={isSaving}
              required
              className="w-full px-3.5 py-2.5 min-h-11 sm:min-h-0 rounded-xl border border-[#1e2d47] focus:outline-none focus:ring-2 focus:ring-emerald-400 text-base sm:text-sm font-medium text-white bg-[#0b1526] focus:bg-[#0f1a2e] cursor-pointer disabled:opacity-50"
            >
              <option value="" className="bg-[#0f1a2e] text-white">
                Seçiniz
              </option>
              {CARGO_COMPANIES.map((company) => (
                <option key={company} value={company} className="bg-[#0f1a2e] text-white">
                  {company}
                </option>
              ))}
              {extraCarrier && (
                <option value={extraCarrier} className="bg-[#0f1a2e] text-white">
                  {extraCarrier}
                </option>
              )}
            </select>
          </div>

          <div>
            <label className="text-sm font-bold text-slate-200 mb-1.5 flex items-center gap-1.5">
              <Package className="w-4 h-4 text-emerald-400" />
              <span>Kargo Takip No *</span>
            </label>
            <input
              type="text"
              value={trackingNumber}
              onChange={(e) => setTrackingNumber(e.target.value)}
              disabled={isSaving}
              required
              placeholder="Örn: 1234567890"
              className="w-full px-3.5 py-2.5 min-h-11 sm:min-h-0 rounded-xl border border-[#1e2d47] focus:outline-none focus:ring-2 focus:ring-emerald-400 text-base sm:text-sm font-medium text-white bg-[#0b1526] focus:bg-[#0f1a2e] disabled:opacity-50"
            />
          </div>

          <div className="pt-3 border-t border-[#1e2d47] flex flex-col-reverse sm:flex-row items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="w-full sm:w-auto px-5 py-2.5 rounded-xl border border-[#1e2d47] text-slate-300 font-bold hover:bg-[#0b1526] transition-colors cursor-pointer text-center disabled:opacity-50"
            >
              İptal
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="w-full sm:w-auto px-6 py-2.5 min-h-11 sm:min-h-0 bg-emerald-400 hover:bg-emerald-300 active:bg-emerald-500 text-[#0f1a2e] font-black rounded-xl text-sm transition-all shadow-lg cursor-pointer disabled:opacity-60 flex items-center justify-center gap-2"
            >
              <Truck className="w-4 h-4" />
              <span>{isSaving ? 'Kaydediliyor…' : 'Kaydet'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
