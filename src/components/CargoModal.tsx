import React, { useEffect, useState } from 'react';
import { CARGO_COMPANIES, normalizeCargoCompanyName } from '../lib/cargoCompanies';
import { X, Truck, Package, AlertCircle } from 'lucide-react';

/** Modalın ihtiyaç duyduğu minimum cihaz alanları. */
export interface CargoModalDevice {
  fullName: string;
  trackingCode: string;
  cargoCompany?: string;
  cargoTrackingNo?: string;
}

interface CargoModalProps {
  isOpen: boolean;
  device: CargoModalDevice | null;
  onClose: () => void;
  /**
   * Kargo firması ve takip no ile birlikte çağrılır.
   * Başarılı olursa modal kapanır; hata fırlatılırsa modal içinde gösterilir.
   */
  onSave: (cargoCompany: string, cargoTrackingNo: string) => Promise<void>;
}

/**
 * "Kargoya Ver" modalı.
 * Yalnızca durumu "Teslime Hazır" olan kayıtlar için açılır.
 * Kargo firması ve takip no zorunludur.
 */
export const CargoModal: React.FC<CargoModalProps> = ({
  isOpen,
  device,
  onClose,
  onSave,
}) => {
  const [cargoCompany, setCargoCompany] = useState('');
  const [cargoTrackingNo, setCargoTrackingNo] = useState('');
  const [error, setError] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setCargoCompany(normalizeCargoCompanyName(device?.cargoCompany));
      setCargoTrackingNo(device?.cargoTrackingNo || '');
      setError('');
      setIsSaving(false);
    }
    // device nesnesi her render'da yeniden oluşabilir; alanların kendisine bağlı kal.
  }, [isOpen, device?.trackingCode, device?.cargoCompany, device?.cargoTrackingNo]);

  if (!isOpen || !device) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;

    if (!cargoCompany.trim()) {
      setError('Lütfen kargo firması seçiniz.');
      return;
    }
    if (!cargoTrackingNo.trim()) {
      setError('Lütfen kargo takip numarasını giriniz.');
      return;
    }

    setError('');
    setIsSaving(true);
    try {
      await onSave(cargoCompany.trim(), cargoTrackingNo.trim());
    } catch (err: any) {
      setError(
        err?.message
          ? `Kargo bilgisi kaydedilemedi: ${err.message}`
          : 'Kargo bilgisi kaydedilemedi.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] overflow-y-auto bg-black/70 backdrop-blur-xs flex items-start sm:items-center justify-center p-4">
      <div className="neon-glow-card rounded-2xl max-w-md w-full shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200 my-4 sm:my-8 max-h-[calc(100dvh-2rem)] flex flex-col text-white">
        {/* Header */}
        <div className="bg-[#0e1b33] text-white px-5 py-4 flex items-center justify-between border-b border-[#2D9CDB]/30">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-white/10 border border-[#2D9CDB]/50 rounded-xl flex items-center justify-center">
              <Truck className="w-5 h-5 text-[#2D9CDB]" />
            </div>
            <div>
              <h2 className="text-lg font-black text-white">Kargoya Ver</h2>
              <p className="text-xs text-gray-300">
                {device.fullName} · {device.trackingCode}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            disabled={isSaving}
            className="text-gray-400 hover:text-white p-2 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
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

          <p className="text-xs text-gray-300 bg-[#0e1b33] border border-[#2D9CDB]/30 rounded-xl px-3 py-2.5">
            Kaydet'e basıldığında cihazın durumu <strong className="text-[#2D9CDB]">Kargoda</strong> olur.
            Teslim tarihi boş bırakılır.
          </p>

          <div>
            <label className="block text-sm font-bold text-gray-200 mb-1.5 flex items-center gap-1.5">
              <Truck className="w-4 h-4 text-[#2D9CDB]" />
              <span>Kargo Firması *</span>
            </label>
            <select
              value={cargoCompany}
              onChange={(e) => setCargoCompany(e.target.value)}
              disabled={isSaving}
              required
              className="w-full px-3.5 py-2.5 min-h-11 sm:min-h-0 rounded-xl border border-slate-700 focus:outline-none focus:ring-2 focus:ring-[#2D9CDB] text-base sm:text-sm font-medium text-white bg-[#0e1b33] focus:bg-[#10203d] cursor-pointer disabled:opacity-50"
            >
              <option value="" className="bg-[#13233F] text-white">Seçiniz</option>
              {CARGO_COMPANIES.map((company) => (
                <option key={company} value={company} className="bg-[#13233F] text-white">
                  {company}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-sm font-bold text-gray-200 mb-1.5 flex items-center gap-1.5">
              <Package className="w-4 h-4 text-[#2D9CDB]" />
              <span>Kargo Takip No *</span>
            </label>
            <input
              type="text"
              value={cargoTrackingNo}
              onChange={(e) => setCargoTrackingNo(e.target.value)}
              disabled={isSaving}
              required
              placeholder="Örn: 1234567890"
              className="w-full px-3.5 py-2.5 min-h-11 sm:min-h-0 rounded-xl border border-slate-700 focus:outline-none focus:ring-2 focus:ring-[#2D9CDB] text-base sm:text-sm font-medium text-white bg-[#0e1b33] focus:bg-[#10203d] disabled:opacity-50"
            />
          </div>

          <div className="pt-3 border-t border-[#2D9CDB]/30 flex flex-col-reverse sm:flex-row items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="w-full sm:w-auto px-5 py-2.5 rounded-xl border border-slate-700 text-gray-300 font-bold hover:bg-[#0e1b33] transition-colors cursor-pointer text-center disabled:opacity-50"
            >
              Vazgeç
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="w-full sm:w-auto px-6 py-2.5 min-h-11 sm:min-h-0 bg-[#2D9CDB] hover:bg-[#2487c0] active:bg-[#1f78ad] text-white font-black rounded-xl text-sm transition-all shadow-lg cursor-pointer disabled:opacity-60 flex items-center justify-center gap-2"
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
