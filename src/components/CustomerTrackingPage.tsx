import React, { useState } from 'react';
import { DeviceRecord, DeviceStatus } from '../types';
import { getDeviceDisplayName } from '../storage';
import { BrandLogo, CorporateTitle } from './BrandLogo';
import { ServiceReceiptModal } from './ServiceReceiptModal';
import { CustomerShipping } from './CustomerShipping';
import { formatDateTR } from '../utils/dateFormat';
import { 
  CheckCircle2, 
  RotateCw, 
  XCircle, 
  Zap, 
  Calendar, 
  AlertCircle,
  FileText
} from 'lucide-react';

interface CustomerTrackingPageProps {
  customer: DeviceRecord | null;
  isAdminPreview?: boolean;
  onClosePreview?: () => void;
  onRefresh?: () => void;
}

const statusSteps: DeviceStatus[] = [
  'Teslim Alındı',
  'Bakılıyor',
  'Test Ediliyor',
  'Teslime Hazır',
  'Kargoda',
  'Teslim Edildi',
];

/**
 * Karşılama adı: soyadı kullanılmaz, ad + ikinci ad kullanılır.
 * "Bedirhan Muhammet Yılmaz" -> "Bedirhan Muhammet"
 * "Bedirhan Muhammet" -> "Bedirhan Muhammet" (soyadı girilmemiş)
 * "Ahmet Yılmaz" -> "Ahmet"
 */
const COMMON_TURKISH_SURNAMES = new Set([
  'yılmaz', 'kaya', 'demir', 'şahin', 'çelik', 'yıldız', 'yıldırım', 'öztürk',
  'aydın', 'özdemir', 'arslan', 'doğan', 'kılıç', 'aslan', 'çetin', 'kara',
  'koç', 'kurt', 'özkan', 'şimşek', 'polat', 'özcan', 'korkmaz', 'çakır',
  'erdoğan', 'yavuz', 'güneş', 'aksoy', 'bozkurt', 'bulut', 'türk', 'yalçın',
  'güven', 'aktaş', 'ateş', 'ünal', 'duman', 'karaca', 'tunç', 'kaplan',
  'taş', 'avcı', 'şen', 'erdem', 'akın', 'balcı', 'özer', 'tek', 'sönmez',
  'güler', 'sarı', 'karakaya', 'yalçınkaya', 'uysal', 'erduran', 'ayaz',
  'sezer', 'karaman', 'kocaman', 'özgür', 'tanrıverdi', 'çiftçi', 'dinç',
]);

const getGreetingName = (fullName?: string): string => {
  const parts = (fullName || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '';
  if (parts.length === 1) return parts[0];

  // 3+ kelime: son kelime soyadıdır, ad + ikinci ad kalır.
  if (parts.length >= 3) return parts.slice(0, -1).join(' ');

  // 2 kelime: ikinci kelime yaygın bir soyadıysa soyadıdır; değilse ikinci addır.
  const second = parts[1].toLocaleLowerCase('tr-TR');
  return COMMON_TURKISH_SURNAMES.has(second) ? parts[0] : parts.join(' ');
};

export const CustomerTrackingPage: React.FC<CustomerTrackingPageProps> = ({
  customer,
  isAdminPreview = false,
  onClosePreview,
  onRefresh,
}) => {
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showReceiptModal, setShowReceiptModal] = useState(false);

  const handleRefresh = () => {
    setIsRefreshing(true);
    if (onRefresh) onRefresh();
    setTimeout(() => setIsRefreshing(false), 500);
  };

  // MÜŞTERİ LİNKİ GEÇERSİZ VEYA BULUNAMADI: Sadece sade bilgi mesajı, panele giden hiçbir link/buton yok!
  if (!customer) {
    return (
      <div className="min-h-screen bg-[#F6F8F6] flex flex-col items-center justify-center p-6 text-center font-sans text-[#3A3A3A]">
        {/* Admin önizlemesi kapat butonu (SADECE admin içeriden önizleme yaparken görünür) */}
        {isAdminPreview && onClosePreview && (
          <div className="fixed top-4 right-4 z-50">
            <button
              onClick={onClosePreview}
              className="px-4 py-2 bg-white hover:bg-slate-100 text-[#2B2B2B] font-bold text-xs rounded-xl border border-slate-300 shadow-sm cursor-pointer"
            >
              Önizlemeyi Kapat
            </button>
          </div>
        )}

        <div className="mb-6">
          <BrandLogo size="md" showSubtitle={true} />
        </div>

        <div className="bg-white rounded-2xl p-8 border border-slate-200 max-w-md w-full shadow-xs">
          <div className="w-14 h-14 bg-[#F6F8F6] rounded-full flex items-center justify-center mx-auto mb-4 border border-slate-200">
            <XCircle className="w-8 h-8 text-[#0090D9]" />
          </div>
          <h1 className="text-xl font-black text-[#2B2B2B] mb-2">Cihaz Kaydı Bulunamadı</h1>
          <p className="text-sm text-[#3A3A3A] leading-relaxed">
            Girdiğiniz takip linkine ait aktif bir servis kaydı bulunamadı. Lütfen size iletilen takip linkini kontrol ediniz.
          </p>
        </div>

        <CorporateTitle
          variant="footer"
          tone="dark"
          className="justify-center mt-8 opacity-70"
        />
      </div>
    );
  }

  const currentStepIndex = statusSteps.indexOf(customer.status);
  const isDelivered = customer.status === 'Teslim Edildi';
  const greetingName = getGreetingName(customer.fullName);

  return (
    <div className="min-h-screen bg-[#F6F8F6] flex flex-col font-sans text-[#3A3A3A]">
      {/* Admin önizleme üst çubuğu (SADECE admin içeriden tıkladığında görünür, müşteride asla görünmez) */}
      {isAdminPreview && onClosePreview && (
        <div className="bg-[#2B2B2B] text-white px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs sticky top-0 z-40">
          <span className="font-bold flex items-center gap-1.5 min-w-0 break-words">
            <span className="w-2 h-2 rounded-full bg-[#5EBE2F] animate-pulse"></span>
            <span>Müşteri Takip Ekranı Önizlemesi (Müşteri bu barı görmez)</span>
          </span>
          <button
            onClick={onClosePreview}
            className="px-3 py-1 bg-white text-[#2B2B2B] rounded-lg font-black hover:bg-slate-100 cursor-pointer"
          >
            Yönetim Paneline Dön
          </button>
        </div>
      )}

      {/* ÜST BAR: Sadece EWatt Logosu (müşteri için sade) */}
      <header className="bg-white px-4 sm:px-6 py-4 border-b border-slate-200 sticky top-0 z-30 shadow-xs">
        <div className="max-w-xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <BrandLogo size="sm" showSubtitle={true} />
          </div>
          <button
            onClick={handleRefresh}
            className="flex items-center gap-1.5 px-3 py-1.5 min-h-10 sm:min-h-0 bg-[#F6F8F6] hover:bg-slate-200 text-[#2B2B2B] text-xs font-bold rounded-lg transition-colors border border-slate-200 cursor-pointer shrink-0"
            title="Durumu Yenile"
          >
            <RotateCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
            <span>Yenile</span>
          </button>
        </div>
      </header>

      {/* SADE MÜŞTERİ TAKİP SAYFASI */}
      <main className="flex-1 max-w-xl mx-auto w-full px-4 py-8 space-y-6">
        <div className="bg-white rounded-2xl p-6 sm:p-7 border border-slate-200 shadow-xs space-y-6">
          {/* 1. Müşteri Karşılama ve Cihaz Bilgisi */}
          <div className="border-b border-slate-100 pb-5">
            <span className="text-xs font-extrabold text-[#5EBE2F] uppercase tracking-wider block mb-1">
              EWatt Teknik Servis Takip
            </span>
            <h1 className="text-2xl sm:text-3xl font-black text-[#2B2B2B]">
              {greetingName ? `Merhaba ${greetingName} Bey,` : 'Merhaba,'}
            </h1>
            <p className="text-lg font-bold text-[#0090D9] mt-1.5 flex items-center gap-2">
              <Zap className="w-5 h-5 text-[#5EBE2F] shrink-0" />
              <span>Cihaz: <strong className="text-[#2B2B2B]">{getDeviceDisplayName(customer)}</strong></span>
            </p>
          </div>

          {/* 2. Takip Kodu ve Güncel Durum */}
          <div className="bg-[#F6F8F6] rounded-xl p-5 border border-slate-200 text-center space-y-2">
            <span className="text-xs font-bold uppercase tracking-wider text-[#3A3A3A] opacity-70">
              Güncel Servis Durumu
            </span>
            <div className="text-2xl sm:text-3xl font-black text-[#5EBE2F]">
              Durum: {customer.status}
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <span className="text-xs text-[#3A3A3A]">
                Takip Kodu: <strong className="font-mono text-sm text-[#2B2B2B] px-2 py-0.5 bg-white rounded border border-slate-300 ml-1">{customer.trackingCode}</strong>
              </span>
              {customer.warrantyStatus === 'Ücretli' && customer.feeAmount !== undefined && customer.feeAmount > 0 && (
                <span className="text-xs font-black text-[#0090D9] px-2.5 py-0.5 bg-white rounded border border-[#0090D9]/30">
                  Onarım Ücreti: {customer.feeAmount} ₺
                </span>
              )}
            </div>
          </div>

          {/* Kargo bilgisi, cihaz kartının altındaki CustomerShipping bileşeninde gösterilir. */}

          {/* 3. TESLİM EDİLİNCE MÜŞTERİ LİNKİNDE FİŞ GÖRÜNSÜN:
                 Durum Teslim Edildi olunca, müşteri linki sayfasında otomatik buton çıksın:
                 "Teslim Fişini Gör / İndir"
                 Müşteri tıklayınca logolu fişi açılsın, isterse yazdırsın.
                 Durum Teslim Edildi değilse bu buton görünmesin. */}
          {isDelivered && (
            <div className="bg-[#5EBE2F]/10 border-2 border-[#5EBE2F] rounded-2xl p-5 text-center space-y-3 animate-in fade-in duration-300">
              <div className="flex items-center justify-center gap-2 text-[#5EBE2F] font-black text-sm uppercase">
                <CheckCircle2 className="w-5 h-5" />
                <span>Cihazınız Başarıyla Teslim Edildi</span>
              </div>
              <p className="text-xs text-[#2B2B2B] font-medium">
                Resmi teknik servis teslim fişinizi görüntüleyebilir veya indirebilirsiniz.
              </p>
              <button
                onClick={() => setShowReceiptModal(true)}
                className="w-full flex items-center justify-center gap-2.5 px-6 py-3.5 bg-[#5EBE2F] hover:bg-[#4fa327] active:bg-[#438e21] text-white font-black text-base rounded-xl transition-all shadow-md cursor-pointer"
              >
                <FileText className="w-5 h-5" />
                <span>Teslim Fişini Gör / İndir</span>
              </button>
            </div>
          )}

          {/* 4. 5 Aşamalı Servis Süreci İlerlemesi */}
          <div className="space-y-3 pt-1">
            <h3 className="text-xs font-bold text-[#3A3A3A] opacity-70 uppercase tracking-wider">
              Servis Aşamaları
            </h3>

            <div className="space-y-2.5">
              {statusSteps.map((step, idx) => {
                const isPassed = currentStepIndex > idx;
                const isCurrent = currentStepIndex === idx;

                return (
                  <div
                    key={step}
                    className={`flex min-w-0 items-center gap-3 p-3 rounded-xl border transition-all ${
                      isCurrent
                        ? 'bg-[#5EBE2F]/10 border-[#5EBE2F] text-[#2B2B2B] font-bold shadow-2xs'
                        : isPassed
                        ? 'bg-white border-slate-200 text-[#5EBE2F]'
                        : 'bg-[#F6F8F6] border-slate-200 text-slate-400 opacity-60'
                    }`}
                  >
                    <div
                      className={`w-6 h-6 rounded-full flex items-center justify-center font-bold text-xs shrink-0 ${
                        isPassed
                          ? 'bg-[#5EBE2F] text-white'
                          : isCurrent
                          ? 'bg-[#5EBE2F] text-white'
                          : 'bg-slate-200 text-slate-500'
                      }`}
                    >
                      {isPassed ? <CheckCircle2 className="w-4 h-4" /> : idx + 1}
                    </div>

                    <div className="flex-1 min-w-0 flex items-center justify-between gap-2">
                      <span className={`text-sm break-words ${isCurrent ? 'font-black text-[#2B2B2B]' : ''}`}>
                        {step}
                      </span>
                      {isCurrent && (
                        <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded bg-[#5EBE2F] text-white">
                          Şu An
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 5. Bildirilen Arıza */}
          {customer.complaint && (
            <div className="pt-3 border-t border-slate-100 flex items-start gap-2.5 text-xs sm:text-sm text-[#3A3A3A]">
              <AlertCircle className="w-4 h-4 text-[#0090D9] shrink-0 mt-0.5" />
              <div>
                <span className="font-bold text-[#2B2B2B]">Bildirilen Arıza: </span>
                <span>{customer.complaint}</span>
              </div>
            </div>
          )}

          {/* 6. Teslim Alınma Tarihi / Teslim Edildi Tarihi (İki Tarih Yan Yana) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-slate-100">
            <div className="flex items-center gap-2 text-xs text-[#3A3A3A] bg-[#F6F8F6] p-3 rounded-xl border border-slate-200">
              <Calendar className="w-4 h-4 text-[#5EBE2F] shrink-0" />
              <div>
                <span className="text-[11px] font-bold text-[#3A3A3A] opacity-70 uppercase tracking-wider block">
                  Teslim Alınma Tarihi
                </span>
                <span className="font-bold text-[#2B2B2B] text-sm">
                  {formatDateTR(customer.receivedDate)}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 text-xs text-[#3A3A3A] bg-[#F6F8F6] p-3 rounded-xl border border-slate-200">
              <Calendar className="w-4 h-4 text-[#0090D9] shrink-0" />
              <div>
                <span className="text-[11px] font-bold text-[#3A3A3A] opacity-70 uppercase tracking-wider block">
                  Teslim Edildi Tarihi
                </span>
                <span className="font-bold text-[#2B2B2B] text-sm">
                  {customer.deliveredDate ? formatDateTR(customer.deliveredDate) : '-'}
                </span>
              </div>
            </div>
          </div>

          {/* 7. Altında: ortak kurumsal kimlik */}
          <div className="pt-5 border-t border-slate-100 text-center">
            <CorporateTitle variant="footer" tone="dark" className="justify-center" />
          </div>
        </div>

        {/* Cihaz kartının altında: kargo firması, takip no ve teslim onayı */}
        <CustomerShipping device={customer} onUpdate={onRefresh} />
      </main>

      {/* Müşterinin Sadece Kendi Fişini Görebileceği Fiş Modalı */}
      <ServiceReceiptModal
        isOpen={showReceiptModal}
        onClose={() => setShowReceiptModal(false)}
        device={customer}
      />

      <footer className="py-6 text-center text-xs text-[#3A3A3A] opacity-70 border-t border-slate-200 mt-auto">
        © EWATT | STK • MFG • SRV — Stok, Üretim &amp; Teknik Servis Takip Sistemi
      </footer>
    </div>
  );
};
