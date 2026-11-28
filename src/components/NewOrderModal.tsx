import React, { useRef, useState } from 'react';
import { X, Send, User, Phone, MapPin, Box, Calendar, Truck, FileText, Mail } from 'lucide-react';
import { OrderDeliveryMethod, OrderModel } from '../types';
import { getSupabaseAuthHeaders } from '../lib/apiAuth';

/**
 * Telegram bildirimi form kaydından bağımsızdır: sonucu beklenmez, başarısızlık
 * kullanıcıya yansımaz; yalnızca konsola uyarı yazılır.
 */
function notifyTelegramRequest(data: {
  ad: string;
  telefon: string;
  adres: string;
  mesaj: string;
  website: string;
}): void {
  void getSupabaseAuthHeaders()
    .then((authHeaders) =>
      fetch('/.netlify/functions/telegram-notify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify(data),
      })
    )
    .then((res) => {
      if (!res.ok) console.warn('Telegram bildirimi gönderilemedi (HTTP ' + res.status + ').');
    })
    .catch(() => {
      console.warn('Telegram bildirimi gönderilemedi.');
    });
}

interface NewOrderModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (data: {
    customerName: string;
    customerPhone: string;
    customerAddress: string;
    model: OrderModel;
    quantity: number;
    deliveryDate: string;
    deliveryMethod: OrderDeliveryMethod;
    notes?: string;
    email?: string;
  }) => Promise<void>;
}

export const NewOrderModal: React.FC<NewOrderModalProps> = ({
  isOpen,
  onClose,
  onSubmit,
}) => {
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [email, setEmail] = useState('');
  // 1. MODEL YAZMA YERİ: ben yazayım: WB-22E veya PT-22E gibi. Boş bırakılabilsin, zorunlu olmasın.
  const [model, setModel] = useState<string>('WB-22E');
  // 2. KAÇ ADET: inputMode numeric, string state, boş kalabilir, blurda 1 fallback
  const [quantityStr, setQuantityStr] = useState<string>('1');
  const [deliveryDate, setDeliveryDate] = useState(
    new Date(Date.now() + 86400000 * 2).toISOString().split('T')[0]
  );
  const [deliveryMethod, setDeliveryMethod] = useState<OrderDeliveryMethod>('Kargo ile Gönderilecek');
  const [notes, setNotes] = useState('');
  const honeypotRef = useRef<HTMLInputElement>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerName.trim()) {
      setError('Lütfen müşteri ad ve soyadını girin.');
      return;
    }
    if (!customerPhone.trim()) {
      setError('Lütfen müşteri telefon numarasını girin.');
      return;
    }

    try {
      setIsSubmitting(true);
      setError(null);
      const payload = {
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        customerAddress: customerAddress.trim(),
        model: model.trim() || 'Wallbox',
        quantity: Math.max(1, parseInt(quantityStr, 10) || 1),
        deliveryDate,
        deliveryMethod,
        notes: notes.trim(),
        email: email.trim(),
      };

      // Kayıt işlemiyle ardışık değil: Telegram isteği hemen başlatılır,
      // onSubmit sonucunu beklemez ve form davranışını etkilemez.
      notifyTelegramRequest({
        ad: payload.customerName,
        telefon: payload.customerPhone,
        adres: payload.customerAddress,
        mesaj: payload.notes,
        website: honeypotRef.current?.value || '',
      });

      await onSubmit(payload);
      // Reset form
      setCustomerName('');
      setCustomerPhone('');
      setCustomerAddress('');
      setEmail('');
      setModel('WB-22E');
      setQuantityStr('1');
      setNotes('');
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Sipariş gönderilirken bir hata oluştu.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/70 overflow-y-auto">
      <div 
        className="rounded-2xl max-w-xl w-full border border-gray-700 bg-[#13233F] overflow-hidden my-auto"
        role="dialog"
        aria-modal="true"
      >
        {/* Header */}
        <div className="bg-[#0e1b33] text-white px-5 py-4 flex items-center justify-between border-b border-gray-700">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-[#2D9CDB] to-[#2ED9A0] flex items-center justify-center text-[#0B132B] font-bold">
              <Send className="w-5 h-5 stroke-[2.5]" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-white">Müdürden Yeni Sipariş / İş Gönder</h3>
              <p className="hidden text-xs text-[#2ED9A0]">Supabase veritabanına ve personele anında iletilir</p>
            </div>
          </div>
          <button
            onClick={onClose}
            type="button"
            className="w-9 h-9 rounded-lg flex items-center justify-center text-gray-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-5 sm:p-6 space-y-4 bg-[#13233F]">
          {/* Honeypot: gerçek kullanıcı görmez; bot doldurursa sunucu bildirimi yok sayar. */}
          <input
            ref={honeypotRef}
            type="text"
            name="website"
            tabIndex={-1}
            autoComplete="off"
            aria-hidden="true"
            className="hidden"
          />
          {error && (
            <div className="p-3 bg-red-950/80 border border-red-500/50 text-red-200 text-sm rounded-xl">
              {error}
            </div>
          )}

          {/* Müşteri Adı */}
          <div>
            <label className="block text-xs font-bold text-gray-300 uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
              <User className="w-4 h-4 text-[#2D9CDB]" />
              Müşteri Ad Soyad <span className="text-red-400">*</span>
            </label>
            <input
              type="text"
              required
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="Örn: Ahmet Yılmaz"
              className="w-full px-3.5 py-2.5 rounded-xl border border-gray-700 text-white bg-[#0e1b33] focus:bg-[#13233F] focus:outline-hidden focus:border-[#2ED9A0] focus:ring-1 focus:ring-[#2ED9A0] text-sm font-medium"
            />
          </div>

          {/* Telefon & E-posta */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-gray-300 uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
                <Phone className="w-4 h-4 text-[#2D9CDB]" />
                Müşteri Telefon Numarası <span className="text-red-400">*</span>
              </label>
              <input
                type="tel"
                required
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder="Örn: 0532 123 45 67"
                className="w-full px-3.5 py-2.5 rounded-xl border border-gray-700 text-white bg-[#0e1b33] focus:bg-[#13233F] focus:outline-hidden focus:border-[#2ED9A0] focus:ring-1 focus:ring-[#2ED9A0] text-sm font-medium"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-300 uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
                <Mail className="w-4 h-4 text-[#2ED9A0]" />
                Müşteri E-posta (İsteğe bağlı)
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="musteri@mail.com"
                className="w-full px-3.5 py-2.5 rounded-xl border border-gray-700 text-white bg-[#0e1b33] focus:bg-[#13233F] focus:outline-hidden focus:border-[#2ED9A0] focus:ring-1 focus:ring-[#2ED9A0] text-sm font-medium"
              />
            </div>
          </div>

          {/* 1. MODEL YAZMA YERİ: WB-22E veya PT-22E gibi serbest kutu */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-gray-300 uppercase tracking-wider mb-1.5 flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <Box className="w-4 h-4 text-[#2D9CDB]" />
                  <span>Model (Örn: WB-22E, PT-22E)</span>
                </span>
                <span className="text-[10px] text-gray-400 lowercase">(isteğe bağlı)</span>
              </label>
              <input
                type="text"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="Örn: WB-22E veya PT-22E"
                className="w-full px-3.5 py-2.5 rounded-xl border border-gray-700 text-[#2ED9A0] bg-[#0e1b33] focus:bg-[#13233F] focus:outline-hidden focus:border-[#2ED9A0] focus:ring-1 focus:ring-[#2ED9A0] text-sm font-bold"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-300 uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
                <Box className="w-4 h-4 text-[#2ED9A0]" />
                Kaç Adet
              </label>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const current = parseInt(quantityStr, 10) || 1;
                    const next = Math.max(1, current - 1);
                    setQuantityStr(String(next));
                  }}
                  className="w-10 h-10 rounded-xl bg-[#0e1b33] hover:bg-[#1a3158] text-white font-black text-lg border border-gray-700 flex items-center justify-center shrink-0 cursor-pointer active:scale-95 transition-all select-none"
                  title="1 Azalt"
                >
                  -
                </button>
                <input
                  type="text"
                  inputMode="numeric"
                  value={quantityStr}
                  onChange={(e) => {
                    const val = e.target.value.replace(/[^0-9]/g, '');
                    setQuantityStr(val);
                  }}
                  onBlur={() => {
                    if (!quantityStr || parseInt(quantityStr, 10) <= 0) {
                      setQuantityStr('1');
                    }
                  }}
                  placeholder="1"
                  className="w-full text-center px-3 py-2 rounded-xl border border-gray-700 text-white bg-[#0e1b33] focus:bg-[#13233F] focus:outline-hidden focus:border-[#2ED9A0] text-sm font-black"
                />
                <button
                  type="button"
                  onClick={() => {
                    const current = parseInt(quantityStr, 10) || 0;
                    setQuantityStr(String(current + 1));
                  }}
                  className="w-10 h-10 rounded-xl bg-[#0e1b33] hover:bg-[#1a3158] text-white font-black text-lg border border-gray-700 flex items-center justify-center shrink-0 cursor-pointer active:scale-95 transition-all select-none"
                  title="1 Artır"
                >
                  +
                </button>
              </div>

              {/* Hızlı Seçim Butonları: 1, 2, 3, 5, 10 */}
              <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                <span className="text-[10px] font-bold text-gray-400 uppercase mr-0.5">Hızlı:</span>
                {[1, 2, 3, 5, 10].map((val) => {
                  const isSelected = quantityStr === String(val);
                  return (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setQuantityStr(String(val))}
                      className={`px-2 py-0.5 text-xs font-black rounded-lg transition-all cursor-pointer border ${
                        isSelected
                          ? 'bg-[#2ED9A0] text-[#0B132B] border-[#2ED9A0]'
                          : 'bg-[#0e1b33] hover:bg-[#1a3158] text-gray-200 border-gray-700'
                      }`}
                    >
                      {val}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Müşteri Adresi */}
          <div>
            <label className="block text-xs font-bold text-gray-300 uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
              <MapPin className="w-4 h-4 text-[#2D9CDB]" />
              Müşteri Adresi
            </label>
            <textarea
              rows={2}
              value={customerAddress}
              onChange={(e) => setCustomerAddress(e.target.value)}
              placeholder="Örn: Kadıköy, İstanbul (Haritada tek tıkla açılır)"
              className="w-full px-3.5 py-2.5 rounded-xl border border-gray-700 text-white bg-[#0e1b33] focus:bg-[#13233F] focus:outline-hidden focus:border-[#2ED9A0] text-sm font-medium resize-none"
            />
          </div>

          {/* Ne Zaman Teslim Edilecek & Teslim Şekli */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-gray-300 uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
                <Calendar className="w-4 h-4 text-[#2ED9A0]" />
                Ne Zaman Teslim Edilecek
              </label>
              <input
                type="date"
                value={deliveryDate}
                onChange={(e) => setDeliveryDate(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-gray-700 text-white bg-[#0e1b33] focus:bg-[#13233F] focus:outline-hidden focus:border-[#2ED9A0] text-sm font-semibold"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-300 uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
                <Truck className="w-4 h-4 text-[#2D9CDB]" />
                Teslim Şekli
              </label>
              <select
                value={deliveryMethod}
                onChange={(e) => setDeliveryMethod(e.target.value as OrderDeliveryMethod)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-gray-700 text-white bg-[#0e1b33] focus:bg-[#13233F] focus:outline-hidden focus:border-[#2ED9A0] text-sm font-semibold cursor-pointer"
              >
                <option value="Kargo ile Gönderilecek">Kargo ile Gönderilecek</option>
                <option value="Müşteri Gelip Alacak">Müşteri Gelip Alacak</option>
                <option value="Montaj Ekibi Yerinde Kuracak">Montaj Ekibi Yerinde Kuracak</option>
              </select>
            </div>
          </div>

          {/* Not */}
          <div>
            <label className="block text-xs font-bold text-gray-300 uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
              <FileText className="w-4 h-4 text-gray-400" />
              Müdür Notu
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Örn: Acil montaj ekibi hazırlasın, test edilsin"
              className="w-full px-3.5 py-2.5 rounded-xl border border-gray-700 text-white bg-[#0e1b33] focus:bg-[#13233F] focus:outline-hidden focus:border-[#2ED9A0] text-sm font-medium resize-none"
            />
          </div>

          {/* Action Buttons */}
          <div className="pt-2 flex items-center justify-end gap-3 border-t border-gray-700/50">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-5 py-3 rounded-xl border border-gray-600 text-gray-300 font-bold text-sm hover:bg-white/5 transition-colors cursor-pointer"
            >
              İptal
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-6 py-3 rounded-xl bg-gradient-to-r from-[#2D9CDB] to-[#2ED9A0] hover:opacity-95 text-[#0B132B] font-black text-sm shadow-md transition-all flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <Send className="w-4 h-4 stroke-[2.5]" />
              <span>{isSubmitting ? 'Gönderiliyor...' : "Müdür Gönder'e Bas"}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
