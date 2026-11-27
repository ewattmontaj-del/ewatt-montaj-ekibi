import React from 'react';
import { DeviceRecord } from '../types';
import { getCurrentUser } from '../authService';
import { Printer, X } from 'lucide-react';
import { CorporateTitle, TurkishFlagIcon } from './BrandLogo';

const EWATT_KURUMSAL_AD = 'EWATT | STK • MFG • SRV';

/** YYYY-AA-GG veya ISO tarihi, fişte GG.AA.YYYY olarak gösterir. */
function tarihGGAAYYYY(deger?: string | null): string {
  const ham = String(deger || '').trim();
  if (!ham) return '-';
  const parcali = ham.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (parcali) return `${parcali[3]}.${parcali[2]}.${parcali[1]}`;
  const tarih = new Date(ham);
  if (Number.isNaN(tarih.getTime())) return '-';
  return `${String(tarih.getDate()).padStart(2, '0')}.${String(
    tarih.getMonth() + 1
  ).padStart(2, '0')}.${tarih.getFullYear()}`;
}

interface ServiceReceiptModalProps {
  isOpen: boolean;
  onClose: () => void;
  device: DeviceRecord | null;
}

export const ServiceReceiptModal: React.FC<ServiceReceiptModalProps> = ({
  isOpen,
  onClose,
  device,
}) => {
  if (!isOpen || !device) return null;

  const seriNo =
    String(device.seriNo || (device as any).serialNumber || '').trim() || '-';
  const musteriAdi = String(device.fullName || '').trim() || '-';
  const teslimEdildi =
    device.status.trim().toLocaleLowerCase('tr-TR') === 'teslim edildi' ||
    Boolean(device.deliveredDate || device.deliveredAt);
  const teslimEden = teslimEdildi ? EWATT_KURUMSAL_AD : musteriAdi;
  const teslimAlan = teslimEdildi ? musteriAdi : EWATT_KURUMSAL_AD;
  const duzenleyen = getCurrentUser()?.fullName?.trim() || 'EWATT Teknik Servis';

  const handlePrint = () => {
    window.print();
  };

  const logoSrc = '/ewatt-logo.png';

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 print:p-0 print:bg-white print:fixed print:inset-0">
      <div 
        className="bg-white rounded-2xl max-w-xl w-full shadow-2xl border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95 duration-200 my-6 print:m-0 print:border-none print:shadow-none print:w-full print:max-w-none"
        style={{ WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' }}
      >
        {/* Modal Controls (Hidden in Print) */}
        <div className="bg-[#F6F8F6] px-5 py-3.5 border-b border-slate-200 flex items-center justify-between print:hidden">
          <div className="flex items-center gap-2">
            <span className="text-sm font-black text-[#2B2B2B]">
              Teknik Servis Teslim Fişi
            </span>
            <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-white text-[#2B2B2B] border border-slate-300">
              {device.trackingCode}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handlePrint}
              className="flex items-center gap-1.5 px-4 py-2 bg-[#5EBE2F] hover:bg-[#4fa327] text-white text-xs sm:text-sm font-black rounded-xl transition-all shadow-xs cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>Yazdır</span>
            </button>
            <button
              onClick={onClose}
              className="p-2 text-[#3A3A3A] hover:text-[#2B2B2B] rounded-lg transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* PRINTABLE RECEIPT CONTENT */}
        <div 
          className="p-6 sm:p-8 space-y-5 text-[#2B2B2B] print:p-8 print:text-black"
          style={{ WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' }}
        >
          {/* 1. EN ÜSTTE ORTADA LOGO + KURUMSAL BAŞLIK */}
          <div className="text-center flex flex-col items-center justify-center pt-2">
            <div className="flex items-center justify-center gap-3 mb-1">
              <img
                src={logoSrc}
                alt="EWatt Logo"
                className="h-14 sm:h-16 w-auto object-contain rounded-md"
                style={{ WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' }}
              />
            </div>
            <div className="flex flex-col items-center text-center mt-1 select-none">
              <div className="whitespace-nowrap leading-normal py-0.5 text-xs sm:text-sm font-extrabold tracking-tight text-[#2B2B2B]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="font-extrabold">EWATT</span>
                  <TurkishFlagIcon className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                </span>{' '}
                <span className="mx-0.5 font-light text-[#8FD3FF]" aria-hidden="true">
                  |
                </span>{' '}
                <span className="font-semibold tracking-wider">
                  STK <span className="font-bold text-[#5EBE2F]">•</span> MFG{' '}
                  <span className="font-bold text-[#2D9CDB]">•</span> SRV
                </span>
              </div>
              <div className="mt-0.5 text-[10px] font-semibold tracking-[0.14em] text-[#5B6B80] print:text-[#41546D]">
                STOK • ÜRETİM • TEKNİK SERVİS
              </div>
            </div>
            <h2 className="text-lg sm:text-xl font-black text-[#2B2B2B] mt-1.5 tracking-tight uppercase">
              TEKNİK SERVİS TESLİM FİŞİ
            </h2>
          </div>

          {/* LOGONUN ALTINDA İNCE ÇİZGİ */}
          <div className="border-b border-slate-300 w-full my-2 print:border-black"></div>

          {/* FİŞ BİLGİLERİ */}
          <div className="space-y-3 text-sm">
            {/* Takip Kodu ve Durum */}
            <div 
              className="flex items-center justify-between p-3 rounded-xl border border-slate-200 bg-[#F6F8F6] print:bg-slate-50 print:border-slate-300"
              style={{ WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' }}
            >
              <div>
                <span className="text-xs font-bold uppercase text-[#3A3A3A] opacity-75 block">
                  Takip Kodu
                </span>
                <span className="font-mono text-xl sm:text-2xl font-black text-[#0090D9]" style={{ color: '#0090D9' }}>
                  {device.trackingCode}
                </span>
              </div>
              <div className="text-right">
                <span className="text-xs font-bold uppercase text-[#3A3A3A] opacity-75 block">
                  Servis Durumu
                </span>
                <span className="font-black text-sm text-[#5EBE2F]" style={{ color: '#5EBE2F' }}>
                  {device.status}
                </span>
              </div>
            </div>

            {/* Müşteri Ad Soyad ve Telefon */}
            <div className="grid grid-cols-2 gap-3">
              <div className="p-3 bg-[#F6F8F6] rounded-xl border border-slate-200 print:bg-white print:border-slate-300">
                <span className="text-xs font-bold uppercase text-[#3A3A3A] opacity-75 block mb-0.5">
                  Müşteri Ad Soyad
                </span>
                <span className="font-black text-[#2B2B2B] text-base block">
                  {device.fullName}
                </span>
              </div>

              <div className="p-3 bg-[#F6F8F6] rounded-xl border border-slate-200 print:bg-white print:border-slate-300">
                <span className="text-xs font-bold uppercase text-[#3A3A3A] opacity-75 block mb-0.5">
                  Telefon
                </span>
                <span className="font-bold text-[#2B2B2B] text-base block">
                  {device.phone}
                </span>
              </div>
            </div>

            {/* Cihaz / Marka-Model / Seri No */}
            <div className="grid grid-cols-3 gap-2 sm:gap-3">
              <div className="min-w-0 p-3 bg-[#F6F8F6] rounded-xl border border-slate-200 print:bg-white print:border-slate-300">
                <span className="text-xs font-bold uppercase text-[#3A3A3A] opacity-75 block mb-0.5">
                  Cihaz
                </span>
                <span className="font-black text-[#2B2B2B] text-sm sm:text-base block break-words">
                  {device.device}
                </span>
              </div>

              <div className="min-w-0 p-3 bg-[#F6F8F6] rounded-xl border border-slate-200 print:bg-white print:border-slate-300">
                <span className="text-xs font-bold uppercase text-[#3A3A3A] opacity-75 block mb-0.5">
                  Marka / Model
                </span>
                <span className="font-bold text-[#2B2B2B] text-sm sm:text-base block break-words">
                  {device.brandModel || '-'}
                </span>
              </div>

              <div className="min-w-0 p-3 bg-[#F6F8F6] rounded-xl border border-slate-200 print:bg-white print:border-slate-300">
                <span className="text-xs font-bold uppercase text-[#3A3A3A] opacity-75 block mb-0.5">
                  Seri No
                </span>
                <span className="font-mono font-black text-[#2B2B2B] text-sm sm:text-base block break-words">
                  {seriNo}
                </span>
              </div>
            </div>

            {/* Garanti Durumu & Ücret */}
            <div className="p-3 bg-[#F6F8F6] rounded-xl border border-slate-200 flex items-center justify-between print:bg-white print:border-slate-300">
              <span className="text-xs font-bold uppercase text-[#3A3A3A] opacity-75">
                Garanti Durumu
              </span>
              <span 
                className="font-black text-sm px-3 py-1 bg-white rounded-lg border border-slate-300"
                style={{ WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' }}
              >
                {device.warrantyStatus || 'Garanti Kapsamında'}
              </span>
            </div>

            {device.warrantyStatus === 'Ücretli' && device.feeAmount !== undefined && device.feeAmount > 0 && (
              <div 
                className="p-3 bg-[#0090D9]/10 rounded-xl border border-[#0090D9]/30 flex items-center justify-between print:bg-slate-100 print:border-slate-400"
                style={{ WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' }}
              >
                <span className="text-xs font-bold uppercase text-[#0090D9] print:text-black">
                  Onarım Ücret Tutarı
                </span>
                <span className="font-mono text-lg font-black text-[#0090D9] print:text-black">
                  {device.feeAmount} ₺
                </span>
              </div>
            )}

            {/* Müşterinin Söylediği Arıza */}
            <div className="p-3 bg-[#F6F8F6] rounded-xl border border-slate-200 print:bg-white print:border-slate-300">
              <span className="text-xs font-bold uppercase text-[#3A3A3A] opacity-75 block mb-1">
                Müşterinin Söylediği Arıza
              </span>
              <p className="font-medium text-[#2B2B2B] text-sm leading-relaxed">
                {device.complaint}
              </p>
            </div>

            {/* Bizim Değiştirdiğimiz Parçalar */}
            <div className="p-3 bg-white rounded-xl border border-slate-200 print:border-slate-300">
              <span className="text-xs font-bold uppercase text-[#5EBE2F] block mb-1" style={{ color: '#5EBE2F' }}>
                Bizim Değiştirdiğimiz Parçalar
              </span>
              <p className="font-bold text-[#2B2B2B] text-sm leading-relaxed">
                {device.replacedParts && device.replacedParts.trim() ? device.replacedParts : '-'}
              </p>
            </div>

            {/* 2 Tarih: Teslim Alınma & Teslim Edildi */}
            <div className="grid grid-cols-2 gap-3">
              <div className="p-3 bg-[#F6F8F6] rounded-xl border border-slate-200 print:bg-white print:border-slate-300">
                <span className="text-xs font-bold uppercase text-[#3A3A3A] opacity-75 block mb-0.5">
                  Teslim Alınma Tarihi
                </span>
                <span className="font-bold text-[#2B2B2B] text-base block">
                  {tarihGGAAYYYY(device.receivedDate)}
                </span>
              </div>

              <div className="p-3 bg-[#F6F8F6] rounded-xl border border-slate-200 print:bg-white print:border-slate-300">
                <span className="text-xs font-bold uppercase text-[#3A3A3A] opacity-75 block mb-0.5">
                  Teslim Edildi Tarihi
                </span>
                <span className="font-bold text-[#2B2B2B] text-base block">
                  {tarihGGAAYYYY(device.deliveredDate)}
                </span>
              </div>
            </div>
          </div>

          {/* İMZA YERLERİ: cihazın teslim durumuna göre kişiler yer değiştirir */}
          <div className="pt-6 pb-2 border-t border-dashed border-slate-300 print:border-black">
            <div className="grid grid-cols-2 gap-8 text-center text-xs">
              <div className="space-y-10">
                <span className="font-bold text-[#2B2B2B] uppercase tracking-wider block">
                  Teslim Eden
                </span>
                <div className="border-b border-dotted border-slate-400 w-3/4 mx-auto pb-1">
                  <div className="font-black text-[#2B2B2B] text-sm break-words">
                    {teslimEden}
                  </div>
                  <div className="text-[#3A3A3A]">(İmza)</div>
                </div>
              </div>

              <div className="space-y-10">
                <span className="font-bold text-[#2B2B2B] uppercase tracking-wider block">
                  Teslim Alan
                </span>
                <div className="border-b border-dotted border-slate-400 w-3/4 mx-auto pb-1">
                  <div className="font-black text-[#2B2B2B] text-sm break-words">
                    {teslimAlan}
                  </div>
                  <div className="text-[#3A3A3A]">(İmza)</div>
                </div>
              </div>
            </div>
          </div>

          {/* EN ALTTA KÜÇÜK YAZIYLA: kurumsal EWATT başlığı & Düzenleyen */}
          <div className="text-center pt-2 border-t border-slate-200 print:border-slate-300 space-y-1">
            <CorporateTitle
              variant="footer"
              tone="dark"
              className="justify-center"
            />
            <p className="text-[10px] text-gray-500">
              Düzenleyen:{' '}
              <b className="font-bold text-[#3A3A3A] print:text-black">
                {duzenleyen}
              </b>
            </p>
          </div>
        </div>

        {/* Modal Footer (Hidden in Print) */}
        <div className="bg-[#F6F8F6] px-6 py-3.5 border-t border-slate-200 flex items-center justify-between print:hidden">
          <span className="text-xs text-[#3A3A3A]">
            Yazdırırken logonuz ve başlıklarınız renkli çıkar.
          </span>
          <div className="flex items-center gap-2.5">
            <button
              onClick={onClose}
              className="px-4 py-2 bg-white hover:bg-slate-100 text-[#2B2B2B] text-xs sm:text-sm font-bold rounded-xl border border-slate-300 transition-colors cursor-pointer"
            >
              Kapat
            </button>
            <button
              onClick={handlePrint}
              className="flex items-center gap-2 px-5 py-2.5 bg-[#5EBE2F] hover:bg-[#4fa327] text-white text-xs sm:text-sm font-black rounded-xl transition-all shadow-xs cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>Fişi Yazdır</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
