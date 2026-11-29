import React, { useEffect, useState } from 'react';
import { DevicePriceRecord, AppUser, StockMovementRecord, StockMovementType } from '../types';
import { createStockMovementApi, fetchStockMovementsApi } from '../devicePricesService';
import { isManagerUser } from '../permissions';
import { formatDateTimeTR } from '../utils/dateFormat';
import {
  X,
  Package,
  Minus,
  Plus,
  AlertCircle,
  History,
  ArrowDownCircle,
  ArrowUpCircle,
  Loader2,
} from 'lucide-react';

interface StockMovementModalProps {
  isOpen: boolean;
  item: DevicePriceRecord | null;
  currentUser: AppUser;
  onClose: () => void;
  /** Kayıt başarılı olduğunda çağrılır (liste yenilenir). */
  onSaved: () => void;
  onShowToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

const MOVEMENT_LABELS: Record<StockMovementType, string> = {
  consumption: 'Tüketim',
  restock: 'Stok Girişi',
  adjustment: 'Düzeltme',
};

export const StockMovementModal: React.FC<StockMovementModalProps> = ({
  isOpen,
  item,
  currentUser,
  onClose,
  onSaved,
  onShowToast,
}) => {
  const [movementType, setMovementType] = useState<StockMovementType>('consumption');
  const [quantity, setQuantity] = useState('1');
  const [note, setNote] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');

  const [history, setHistory] = useState<StockMovementRecord[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [historyError, setHistoryError] = useState('');

  const canRestock = isManagerUser(currentUser);
  const stock = Number(item?.stock ?? 0);
  const unit = item?.unit || 'Adet';
  const itemId = item?.id;

  useEffect(() => {
    if (!isOpen || !itemId) return;

    setMovementType('consumption');
    setQuantity('1');
    setNote('');
    setError('');
    setIsSaving(false);
    setHistory([]);
    setHistoryError('');
    setIsLoadingHistory(true);

    let cancelled = false;
    fetchStockMovementsApi(itemId, 8)
      .then((rows) => {
        if (!cancelled) setHistory(rows);
      })
      .catch((err: any) => {
        if (!cancelled) setHistoryError(err?.message || 'Hareketler yüklenemedi.');
      })
      .finally(() => {
        if (!cancelled) setIsLoadingHistory(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, itemId]);

  if (!isOpen || !item) return null;

  const parsedQuantity = Math.floor(Number(quantity));
  const isValidQuantity = Number.isFinite(parsedQuantity) && parsedQuantity > 0;

  const handleStep = (delta: number) => {
    const base = Number.isFinite(parsedQuantity) ? parsedQuantity : 0;
    const next = Math.max(1, base + delta);
    setQuantity(String(next));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!isValidQuantity) {
      setError('Miktar 1 veya daha büyük bir tam sayı olmalıdır.');
      return;
    }
    if (movementType === 'consumption' && parsedQuantity > stock) {
      setError(`Stokta ${stock} ${unit} var. Bu miktardan fazla tüketim girilemez.`);
      return;
    }

    setIsSaving(true);
    try {
      await createStockMovementApi({
        devicePriceId: item.id,
        deviceName: item.modelName || item.deviceName,
        movementType,
        quantity: parsedQuantity,
        note,
        createdByName: currentUser.fullName,
      });

      onShowToast(
        movementType === 'consumption'
          ? `${parsedQuantity} ${unit} tüketim kaydedildi.`
          : `${parsedQuantity} ${unit} stok girişi kaydedildi.`,
        'success'
      );
      onSaved();
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Stok kaydı oluşturulamadı.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-3 sm:p-4 bg-black/80 overflow-y-auto">
      <div className="relative w-full max-w-lg bg-[#13233F] rounded-2xl border border-[#2D9CDB]/50 shadow-2xl p-5 sm:p-6 my-4 sm:my-8 max-h-[calc(100dvh-2rem)] overflow-y-auto text-left text-slate-100">
        {/* Başlık */}
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-700">
          <div className="min-w-0">
            <h3 className="text-lg font-black text-white flex items-center gap-2">
              <Package className="w-5 h-5 text-[#2ED9A0] shrink-0" />
              <span>Stok Hareketi</span>
            </h3>
            <p className="text-xs text-gray-400 mt-1 truncate">{item.modelName}</p>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-gray-400 hover:text-white cursor-pointer shrink-0"
            aria-label="Kapat"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mevcut stok */}
        <div className="mt-4 flex items-center justify-between gap-3 p-3.5 rounded-xl bg-[#0e1b33] border border-slate-700">
          <span className="text-xs font-bold text-gray-300">Mevcut Stok</span>
          <span
            className={`text-2xl font-black tabular-nums ${
              stock <= 0 ? 'text-red-400' : 'text-[#2ED9A0]'
            }`}
          >
            {stock}
            <span className="text-xs font-bold text-gray-400 ml-1">{unit}</span>
          </span>
        </div>

        {error && (
          <div className="p-3 mt-3 rounded-xl bg-red-950/60 border border-red-500/40 text-red-300 text-xs flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4 mt-4">
          {/* Hareket tipi */}
          <div>
            <label className="block text-xs font-bold text-gray-300 mb-1.5">İşlem Türü</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setMovementType('consumption')}
                className={`px-3 py-2.5 min-h-11 sm:min-h-0 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 border transition-colors cursor-pointer ${
                  movementType === 'consumption'
                    ? 'bg-red-950/60 border-red-500/50 text-red-300'
                    : 'bg-[#0e1b33] border-slate-700 text-gray-300 hover:bg-[#1a3158]'
                }`}
              >
                <ArrowDownCircle className="w-4 h-4" />
                <span>Tüketim (Stoktan Düş)</span>
              </button>
              <button
                type="button"
                onClick={() => setMovementType('restock')}
                disabled={!canRestock}
                title={canRestock ? 'Stok girişi' : 'Stok girişi sadece Yönetici/Müdür yapabilir'}
                className={`px-3 py-2.5 min-h-11 sm:min-h-0 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 border transition-colors ${
                  movementType === 'restock'
                    ? 'bg-emerald-950/60 border-emerald-500/50 text-emerald-300'
                    : 'bg-[#0e1b33] border-slate-700 text-gray-300 hover:bg-[#1a3158]'
                } ${canRestock ? 'cursor-pointer' : 'opacity-40 cursor-not-allowed'}`}
              >
                <ArrowUpCircle className="w-4 h-4" />
                <span>Stok Girişi</span>
              </button>
            </div>
          </div>

          {/* Miktar */}
          <div>
            <label className="block text-xs font-bold text-gray-300 mb-1">
              Miktar ({unit}) <span className="text-red-400">*</span>
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleStep(-1)}
                className="w-10 h-10 rounded-xl bg-[#0e1b33] hover:bg-[#1a3158] border border-slate-700 text-gray-300 flex items-center justify-center cursor-pointer shrink-0"
                aria-label="Azalt"
              >
                <Minus className="w-4 h-4" />
              </button>
              <input
                type="number"
                inputMode="numeric"
                min={1}
                step={1}
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className="flex-1 px-3.5 py-2.5 min-h-11 sm:min-h-0 bg-[#0e1b33] rounded-xl border border-slate-700 text-base sm:text-sm font-black text-white text-center tabular-nums focus:outline-none focus:ring-2 focus:ring-[#2ED9A0]"
              />
              <button
                type="button"
                onClick={() => handleStep(1)}
                className="w-10 h-10 rounded-xl bg-[#0e1b33] hover:bg-[#1a3158] border border-slate-700 text-gray-300 flex items-center justify-center cursor-pointer shrink-0"
                aria-label="Arttır"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
            {movementType === 'consumption' && isValidQuantity && parsedQuantity > stock && (
              <p className="text-[11px] text-amber-300 mt-1.5">
                Stokta {stock} {unit} var; bu miktar stoktan fazla.
              </p>
            )}
          </div>

          {/* Not */}
          <div>
            <label className="block text-xs font-bold text-gray-300 mb-1">
              Not (İsteğe Bağlı)
            </label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Örn: Müşteri montajı – İstanbul / Kadıköy"
              className="w-full px-3.5 py-2.5 min-h-11 sm:min-h-0 bg-[#0e1b33] rounded-xl border border-slate-700 text-base sm:text-sm text-white focus:outline-none focus:ring-2 focus:ring-[#2ED9A0]"
            />
          </div>

          {/* Son hareketler */}
          <div className="pt-1">
            <div className="flex items-center gap-1.5 mb-1.5 text-xs font-bold text-gray-300">
              <History className="w-4 h-4 text-[#2D9CDB]" />
              <span>Son Hareketler</span>
            </div>
            <div className="rounded-xl bg-[#0e1b33]/80 border border-slate-800 divide-y divide-slate-800 max-h-40 overflow-y-auto">
              {isLoadingHistory && (
                <div className="p-3 text-xs text-gray-400 flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Yükleniyor...</span>
                </div>
              )}
              {!isLoadingHistory && historyError && (
                <div className="p-3 text-xs text-amber-300">{historyError}</div>
              )}
              {!isLoadingHistory && !historyError && history.length === 0 && (
                <div className="p-3 text-xs text-gray-500">Bu cihaz için henüz hareket yok.</div>
              )}
              {!isLoadingHistory &&
                !historyError &&
                history.map((mv) => (
                  <div key={mv.id} className="p-2.5 flex items-start justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-bold text-gray-200">
                        {MOVEMENT_LABELS[mv.movementType] || mv.movementType}
                        <span
                          className={`ml-1.5 font-black tabular-nums ${
                            mv.movementType === 'consumption' ? 'text-red-400' : 'text-emerald-400'
                          }`}
                        >
                          {mv.movementType === 'consumption' ? '-' : '+'}
                          {mv.quantity}
                        </span>
                      </div>
                      <div className="text-[10px] text-gray-500 truncate">
                        {mv.createdByName || 'Bilinmeyen kullanıcı'} •{' '}
                        {formatDateTimeTR(mv.createdAt)}
                      </div>
                      {mv.note && (
                        <div className="text-[10px] text-gray-400 mt-0.5 break-words">{mv.note}</div>
                      )}
                    </div>
                  </div>
                ))}
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-700">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-[#0e1b33] hover:bg-[#1a3158] text-gray-300 text-xs font-bold transition-colors cursor-pointer"
            >
              İptal
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="px-5 py-2 rounded-xl bg-[#5EBE2F] hover:bg-[#4fa327] text-white text-xs font-black transition-colors cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
            >
              {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>
                {isSaving
                  ? 'Kaydediliyor...'
                  : movementType === 'consumption'
                  ? 'Tüketimi Kaydet'
                  : 'Stok Girişini Kaydet'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
