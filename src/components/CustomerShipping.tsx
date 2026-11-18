import React, { useState } from 'react';
import { DeviceStatus } from '../types';
import { getCargoCompanyWebsite } from '../lib/cargoCompanies';
import { markReceived } from '../lib/shippingApi';
import { Truck, Copy, Check, CheckCircle2, ExternalLink, AlertCircle } from 'lucide-react';

/** Müşteri kargo kartının ihtiyaç duyduğu minimum cihaz alanları. */
export interface CustomerShippingDevice {
  id: string;
  status: DeviceStatus;
  /** Yeni (İngilizce) kolonlar. */
  shipping_carrier?: string | null;
  tracking_number?: string | null;
  shipped_at?: string | null;
  received_at?: string | null;
  /** Eski (Türkçe) kolonlar — geçiş dönemi uyumluluğu. */
  cargoCompany?: string;
  cargoTrackingNo?: string;
  deliveredAt?: string;
}

interface CustomerShippingProps {
  device: CustomerShippingDevice | null | undefined;
  /** Teslim onayı başarılı olduktan sonra veriyi tazelemek için çağrılır. */
  onUpdate?: () => void;
}

/** Teslim zamanını "gg.aa.yyyy ss:dd" biçiminde gösterir. */
function formatDateTime(value?: string | null): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  if (!/T\d{2}:\d{2}/.test(value)) {
    return date.toLocaleDateString('tr-TR');
  }
  return date.toLocaleString('tr-TR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Müşteri takip sayfasındaki kargo kartı.
 * Yalnızca cihaz "Kargoda" veya "Teslim Edildi" durumundayken görünür.
 */
export const CustomerShipping: React.FC<CustomerShippingProps> = ({ device, onUpdate }) => {
  const [copied, setCopied] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const [confirmedLocally, setConfirmedLocally] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!device) return null;
  if (device.status !== 'Kargoda' && device.status !== 'Teslim Edildi') return null;

  const carrier = (device.shipping_carrier || device.cargoCompany || '').trim();
  const trackingNumber = (device.tracking_number || device.cargoTrackingNo || '').trim();
  const isDelivered = device.status === 'Teslim Edildi' || confirmedLocally;
  const deliveredAt = device.received_at || device.deliveredAt || '';
  const carrierWebsite = getCargoCompanyWebsite(carrier);
  const carrierLabel = carrier.replace(/\s*Kargo$/i, '').trim();

  const handleCopy = async () => {
    if (!trackingNumber) return;

    try {
      await navigator.clipboard.writeText(trackingNumber);
    } catch {
      // Eski tarayıcılar için yedek kopyalama yöntemi.
      const textarea = document.createElement('textarea');
      textarea.value = trackingNumber;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
    }

    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  const handleConfirmReceived = async () => {
    if (isDelivered || isConfirming) return;

    const confirmed = window.confirm('Kargonuzu teslim aldığınızdan emin misiniz?');
    if (!confirmed) return;

    setIsConfirming(true);
    setError(null);

    try {
      await markReceived(device.id);
      setConfirmedLocally(true);
      onUpdate?.();
    } catch (err: any) {
      setError(err?.message || 'Teslim durumu kaydedilemedi. Lütfen tekrar deneyin.');
    } finally {
      setIsConfirming(false);
    }
  };

  return (
    <div className="bg-white rounded-2xl p-5 sm:p-6 border border-slate-200 shadow-xs space-y-3">
      <div className="flex items-start gap-3">
        <div className="w-9 h-9 rounded-xl bg-[#0090D9]/10 border border-[#0090D9]/30 flex items-center justify-center shrink-0">
          <Truck className="w-5 h-5 text-[#0090D9]" />
        </div>
        <div className="flex-1 min-w-0">
          <span className="text-xs font-extrabold text-[#0090D9] uppercase tracking-wider block">
            Kargo Bilgisi
          </span>
          <p className="text-[11px] text-[#5A5A5A] mt-0.5">
            {isDelivered ? 'Kargonuz teslim edildi.' : 'Cihazınız kargoya verildi.'}
          </p>
        </div>
      </div>

      <div className="bg-[#F6F8F6] rounded-xl p-4 border border-slate-200 space-y-2">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <span className="text-[11px] font-bold text-[#3A3A3A] opacity-70 uppercase tracking-wider block">
              Kargo Firması
            </span>
            <span className="font-bold text-[#2B2B2B] text-sm break-words">
              {carrier || '—'}
            </span>
          </div>
          {carrierWebsite && (
            <a
              href={carrierWebsite}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-50 border border-[#0090D9]/30 text-[#0090D9] text-xs font-bold transition-colors shrink-0"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>{carrierLabel ? `${carrierLabel} Takip` : 'Takip Et'}</span>
            </a>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 pt-1">
          <div className="min-w-0">
            <span className="text-[11px] font-bold text-[#3A3A3A] opacity-70 uppercase tracking-wider block">
              Takip Numarası
            </span>
            <strong className="font-mono text-sm text-[#2B2B2B] break-all">
              {trackingNumber || '—'}
            </strong>
          </div>
          {trackingNumber && (
            <button
              type="button"
              onClick={handleCopy}
              title="Kargo takip numarasını kopyala"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-50 border border-[#0090D9]/30 text-[#0090D9] text-xs font-bold transition-colors cursor-pointer shrink-0"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Kopyalandı ✓' : 'Kopyala'}</span>
            </button>
          )}
        </div>
      </div>

      {!isDelivered && (
        <div className="pt-1 space-y-2">
          <button
            type="button"
            onClick={handleConfirmReceived}
            disabled={isConfirming}
            className="w-full flex items-center justify-center gap-2.5 px-6 py-3.5 bg-[#5EBE2F] hover:bg-[#4fa327] active:bg-[#438e21] disabled:opacity-70 disabled:cursor-not-allowed text-white font-black text-base rounded-xl transition-all shadow-md cursor-pointer"
          >
            <CheckCircle2 className="w-5 h-5" />
            <span>{isConfirming ? 'Kaydediliyor...' : 'Teslim Aldım'}</span>
          </button>
          {error && (
            <p className="text-xs font-bold text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2 flex items-start gap-1.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </p>
          )}
        </div>
      )}

      {isDelivered && (
        <div className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-[#5EBE2F]/10 border border-[#5EBE2F]/40 text-[#2B2B2B] text-sm font-black">
          <CheckCircle2 className="w-5 h-5 text-[#5EBE2F]" />
          <span>Cihaz teslim alındı ✓</span>
        </div>
      )}

      {isDelivered && deliveredAt && (
        <p className="text-center text-[11px] text-[#5A5A5A]">
          Teslim zamanı: {formatDateTime(deliveredAt)}
        </p>
      )}
    </div>
  );
};
