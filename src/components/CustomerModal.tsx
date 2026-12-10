import React, { useCallback, useEffect, useRef, useState } from 'react';
import { DeviceRecord, DeviceStatus, WarrantyStatus, AppUser } from '../types';
import type { StokCihaz } from '../stok/types';
import { getTodayDateString, generateTrackingCode } from '../storage';
import { CARGO_COMPANIES, normalizeCargoCompanyName } from '../lib/cargoCompanies';
import {
  isPermissionDenied,
  zxingBarcodeScanner,
  type BarcodeScanner,
} from '../lib/barcodeScanner';
import {
  lookupServiceDeviceBySerial,
  type SerialLookupResult,
} from '../stok/stokApi';
import {
  lookupServiceHistoryBySerial,
  type ServiceHistorySummary,
} from '../stok/serviceHistory';
import { normalizeEwattSerial } from '../stok/serial';
import { formatStokDurumu } from '../stok/stokDurumu';
import { formatDateTR } from '../utils/dateFormat';
import { normalizeSerialText } from '../utils/serialNormalize';
import { DeviceRegistryModal } from '../stok/DeviceRegistryModal';
import {
  X,
  User,
  Phone,
  Zap,
  Calendar,
  AlertCircle,
  Wrench,
  ShieldCheck,
  Package,
  Truck,
  Camera,
  ScanLine,
  History,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  Clock3,
} from 'lucide-react';

type ScanMode = 'kamera' | 'usb';

interface CustomerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (device: DeviceRecord) => void;
  deviceToEdit?: DeviceRecord | null;
  currentUser?: AppUser | null;
  /** Test / özel kamera sağlayıcısı; varsayılan @zxing/browser kullanılır. */
  barcodeScanner?: BarcodeScanner;
}

function formatLookupDate(value: string | null): string {
  if (!value) return '—';
  return formatDateTR(value, value);
}

const WARRANTY_OPTIONS: WarrantyStatus[] = [
  'Garanti Kapsamında',
  'Garanti Dışı',
  'Ücretli',
];

const DEVICE_STATUSES: DeviceStatus[] = [
  'Teslim Alındı',
  'Bakılıyor',
  'Test Ediliyor',
  'Teslime Hazır',
  'Kargoda',
  'Teslim Edildi',
];

interface ServiceStatusBadgeProps {
  history: ServiceHistorySummary | null;
  loading: boolean;
  error: boolean;
}

/** Seri no alanının hemen altında görünen tek net durum rozeti. */
function ServiceStatusBadge({ history, loading, error }: ServiceStatusBadgeProps) {
  const cls =
    'w-full flex items-start gap-2 rounded-lg border px-3 py-2 text-[11px] leading-relaxed';
  const iconCls = 'w-3.5 h-3.5 shrink-0 mt-0.5';

  if (loading) {
    return (
      <div role="status" aria-live="polite" className={`${cls} bg-slate-800/70 border-slate-600/60 text-slate-200`}>
        <Clock3 className={iconCls} />
        <span>Servis sicili sorgulanıyor...</span>
      </div>
    );
  }

  if (error) {
    return (
      <div role="status" className={`${cls} bg-red-950/40 border-red-500/40 text-red-100`}>
        <AlertCircle className={`${iconCls} text-red-300`} />
        <span>Servis geçmişi sorgulanamadı; kayıtlar kontrol edilemedi.</span>
      </div>
    );
  }

  if (!history) return null;

  const sonTamamlananGelis =
    history.kayitlar
      .filter((entry) => entry.tamamlandi)
      .map((entry) => entry.receivedDate)
      .filter(Boolean)
      .sort()
      .pop() || history.sonGelis;

  if (history.acik > 0) {
    return (
      <div role="status" className={`${cls} bg-red-950/50 border-red-500/60 text-red-100`}>
        <AlertCircle className={`${iconCls} text-red-300`} />
        <div className="min-w-0 space-y-0.5">
          <span className="font-bold">Dikkat: Bu cihaz şu an zaten serviste görünüyor!</span>
          {history.tamamlanan > 0 && (
            <span className="block text-amber-200">
              Daha Önce {history.tamamlanan} Kez Servise Geldi (Son geliş:{' '}
              {sonTamamlananGelis ? formatLookupDate(sonTamamlananGelis) : '—'})
            </span>
          )}
        </div>
      </div>
    );
  }

  if (history.tamamlanan > 0) {
    return (
      <div role="status" className={`${cls} bg-amber-950/40 border-amber-500/50 text-amber-100`}>
        <History className={`${iconCls} text-amber-300`} />
        <span className="font-bold">
          Daha Önce {history.tamamlanan} Kez Servise Geldi (Son geliş:{' '}
          {sonTamamlananGelis ? formatLookupDate(sonTamamlananGelis) : '—'})
        </span>
      </div>
    );
  }

  return (
    <div role="status" className={`${cls} bg-emerald-950/50 border-emerald-500/50 text-emerald-100`}>
      <CheckCircle2 className={`${iconCls} text-emerald-400`} />
      <span className="font-bold">
        İlk Kez Servise Geliyor — Daha önce teknik servis kaydı bulunmuyor.
      </span>
    </div>
  );
}

export const CustomerModal: React.FC<CustomerModalProps> = ({
  isOpen,
  onClose,
  onSave,
  deviceToEdit,
  currentUser,
  barcodeScanner = zxingBarcodeScanner,
}) => {
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  // 3. Cihaz artık değiştirilebilir olsun (varsayılan: EWatt Şarj Cihazı)
  const [device, setDevice] = useState('EWatt Şarj Cihazı');
  const [brandModel, setBrandModel] = useState('');
  // Arıza ve Parça ayrı
  const [complaint, setComplaint] = useState('');
  const [replacedParts, setReplacedParts] = useState('');
  // Teknisyen: yeni kayıtta oturum açmış kullanıcının adı ile dolar, düzenlenebilir.
  const [technician, setTechnician] = useState('');
  // Garanti Durumu - Varsayılan Garanti Kapsamında
  const [warrantyStatus, setWarrantyStatus] = useState<WarrantyStatus>('Garanti Kapsamında');
  // 2 Tarih Ayrı: Teslim Alınma Tarihi & Teslim Edildi Tarihi
  const [receivedDate, setReceivedDate] = useState(getTodayDateString());
  const [deliveredDate, setDeliveredDate] = useState('');
  const [status, setStatus] = useState<DeviceStatus>('Teslim Alındı');
  // Kargo bilgileri isteğe bağlıdır; yalnızca "Kargoda" durumunda zorunludur.
  const [cargoCompany, setCargoCompany] = useState('');
  const [cargoTrackingNo, setCargoTrackingNo] = useState('');
  const [email, setEmail] = useState('');
  const [feeAmount, setFeeAmount] = useState<number | string>('');
  const [error, setError] = useState('');

  // Barkod / seri ile otomatik doldurma ve kamera durumu.
  const [seriNo, setSeriNo] = useState('');
  const [serialLookup, setSerialLookup] = useState<SerialLookupResult | null>(null);
  const [serviceHistory, setServiceHistory] = useState<ServiceHistorySummary | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [lookupNotice, setLookupNotice] = useState('');
  const [registryOpen, setRegistryOpen] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scanMode, setScanMode] = useState<ScanMode>('kamera');
  const [usbValue, setUsbValue] = useState('');
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const stopScannerRef = useRef<(() => void) | null>(null);
  const cameraOpenRef = useRef(false);
  const seriInputRef = useRef<HTMLInputElement | null>(null);
  const lookupRequestRef = useRef(0);

  useEffect(() => {
    if (deviceToEdit) {
      setFullName(deviceToEdit.fullName);
      setPhone(deviceToEdit.phone);
      setDevice(deviceToEdit.device || 'EWatt Şarj Cihazı');
      setBrandModel(deviceToEdit.brandModel || '');
      setSeriNo(deviceToEdit.seriNo || '');
      setSerialLookup(null);
      setServiceHistory(null);
      setHistoryLoading(false);
      setHistoryError(false);
      setHistoryOpen(false);
      setLookupNotice('');
      setComplaint(deviceToEdit.complaint);
      setReplacedParts(deviceToEdit.replacedParts || '');
      setTechnician(deviceToEdit.technician || '');
      setWarrantyStatus(deviceToEdit.warrantyStatus || 'Garanti Kapsamında');
      setFeeAmount(deviceToEdit.feeAmount !== undefined && deviceToEdit.feeAmount > 0 ? deviceToEdit.feeAmount : '');
      setReceivedDate(deviceToEdit.receivedDate || getTodayDateString());
      setDeliveredDate(deviceToEdit.deliveredDate || (deviceToEdit.status === 'Teslim Edildi' ? getTodayDateString() : ''));
      setStatus(deviceToEdit.status);
      setCargoCompany(normalizeCargoCompanyName(deviceToEdit.cargoCompany));
      setCargoTrackingNo(deviceToEdit.cargoTrackingNo || '');
      setEmail(deviceToEdit.email || '');
    } else {
      setFullName('');
      setPhone('');
      setDevice('EWatt Şarj Cihazı');
      setBrandModel('');
      setSeriNo('');
      setSerialLookup(null);
      setServiceHistory(null);
      setHistoryLoading(false);
      setHistoryError(false);
      setHistoryOpen(false);
      setLookupNotice('');
      setComplaint('');
      setReplacedParts('');
      setTechnician(currentUser?.fullName?.trim() || currentUser?.email || '');
      setWarrantyStatus('Garanti Kapsamında');
      setFeeAmount('');
      setReceivedDate(getTodayDateString());
      setDeliveredDate('');
      setStatus('Teslim Alındı');
      setCargoCompany('');
      setCargoTrackingNo('');
      setEmail('');
    }
    setError('');
    setRegistryOpen(false);
  }, [deviceToEdit, isOpen]);

  const closeCamera = useCallback(() => {
    cameraOpenRef.current = false;
    stopScannerRef.current?.();
    stopScannerRef.current = null;
  }, []);

  const closeScanner = useCallback(() => {
    closeCamera();
    setScannerOpen(false);
    setScanMode('kamera');
    setUsbValue('');
  }, [closeCamera]);

  // Yeni kayıt açıldığında / okuyucu kapandığında imleç seri no alanında olsun.
  useEffect(() => {
    if (isOpen && !scannerOpen) seriInputRef.current?.focus();
  }, [isOpen, scannerOpen]);

  // USB / kamera / elle giriş aynı arama ve doldurma fonksiyonunu kullanır.
  // Stok/fiş bilgileri ile teknik servis geçmişi aynı anda sorgulanır.
  const runSerialLookup = useCallback(
    async (value: string) => {
      const istek = ++lookupRequestRef.current;
      const seri = normalizeEwattSerial(value);
      if (!seri) return;

      setHistoryLoading(true);
      setHistoryError(false);

      const duzenlenenId = deviceToEdit?.id;
      const [infoResult, historyResult] = await Promise.allSettled([
        lookupServiceDeviceBySerial(seri),
        lookupServiceHistoryBySerial(seri, duzenlenenId),
      ]);

      if (istek !== lookupRequestRef.current) return;

      if (infoResult.status === 'rejected') {
        const historyFallback = historyResult.status === 'fulfilled' ? historyResult.value : null;
        if (historyResult.status === 'rejected') setHistoryError(true);
        setServiceHistory(historyFallback);
        setHistoryLoading(false);
        setHistoryOpen(false);
        setSerialLookup(null);
        setLookupNotice(infoResult.reason?.message || 'Seri bilgileri sorgulanamadı.');
        return;
      }

      const info = infoResult.value;
      const history = historyResult.status === 'fulfilled' ? historyResult.value : null;
      if (historyResult.status === 'rejected') setHistoryError(true);
      setServiceHistory(history);
      setHistoryLoading(false);
      setHistoryOpen(false);
      setSerialLookup(info);

      const doldurulan: string[] = [];
      const doldur = (dee: unknown, setter: React.Dispatch<React.SetStateAction<string>>, etiket: string) => {
        const value = typeof dee === 'string' ? dee.trim() : '';
        if (!value || doldurulan.includes(etiket)) return;
        setter(value);
        doldurulan.push(etiket);
      };

      // Stok/fiş kaydı yoksa en son servis kaydından da doldur.
      const sonServis = history?.kayitlar[history.kayitlar.length - 1] || null;

      doldur(info.musteriAdi, setFullName, 'Müşteri');
      doldur(info.telefon, setPhone, 'Telefon');
      doldur(info.email, setEmail, 'E-posta');
      doldur(info.modelAdi, setBrandModel, 'Marka/Model');

      // customers tablosundaki iletişim bilgileri servis kaydından da gelebilir.
      doldur(sonServis?.fullName, setFullName, 'Müşteri');
      doldur(sonServis?.phone, setPhone, 'Telefon');
      doldur(sonServis?.email, setEmail, 'E-posta');
      doldur(sonServis?.brandModel, setBrandModel, 'Marka/Model');

      if (doldurulan.length > 0) {
        setLookupNotice(`${doldurulan.join(', ')} bilgileri seri numarasından dolduruldu.`);
      } else if (!info.found && (!history || history.toplam === 0)) {
        setLookupNotice('Bu seri numarası kayıtlarda bulunamadı.');
      } else if (!info.found && history && history.toplam > 0) {
        setLookupNotice('Bu seri için teknik servis kayıtları bulundu; sicil özeti aşağıda.');
      } else if (info.durum && info.durum !== 'musteride') {
        setLookupNotice('Bu cihaz müşteriye çıkmamış; stok ve model bilgileri gösteriliyor.');
      } else {
        setLookupNotice('');
      }
    },
    [deviceToEdit?.id]
  );

  // Seri numarası elle yazıldığında veya kamerayla okutulduğunda bilgileri getir.
  useEffect(() => {
    const value = normalizeEwattSerial(seriNo);
    if (!isOpen || !value) {
      lookupRequestRef.current += 1;
      setSerialLookup(null);
      setServiceHistory(null);
      setHistoryLoading(false);
      setHistoryError(false);
      setHistoryOpen(false);
      setLookupNotice('');
      return;
    }

    const timer = window.setTimeout(() => {
      void runSerialLookup(value);
    }, 350);

    return () => window.clearTimeout(timer);
  }, [seriNo, isOpen, runSerialLookup]);

  // Modal kapanırken / bileşen sökülürken kamera kesinlikle kapanır.
  useEffect(() => {
    if (!isOpen) closeScanner();
  }, [isOpen, closeScanner]);

  useEffect(() => () => closeScanner(), [closeScanner]);

  const startCamera = async () => {
    cameraOpenRef.current = true;
    try {
      // Video elementinin mount olmasını bekler (sekme arka plandaysa rAF çalışmayabilir).
      await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
      const video = videoRef.current;
      if (!video) throw new Error('Kamera görüntüsü başlatılamadı.');

      const stop = await barcodeScanner.start(video, (value) => {
        const seri = normalizeEwattSerial(normalizeSerialText(value));
        setSeriNo(seri);
        void runSerialLookup(seri);
        closeScanner();
      });
      // Okuma callback'i start() dönmeden çalışırsa kamera hemen kapatılır.
      if (!cameraOpenRef.current) {
        stop();
      } else {
        stopScannerRef.current = stop;
      }
    } catch (err: any) {
      console.error('[CustomerModal] Kamera ile barkod okuma başlatılamadı:', err);
      closeScanner();
      if (isPermissionDenied(err)) {
        setLookupNotice('Kamera izni verilmedi; seri numarasını elle yazabilirsiniz.');
      } else {
        setLookupNotice(err?.message || 'Kamera açılamadı; seri numarasını elle yazabilirsiniz.');
      }
    }
  };

  // Varsayılan mod kameradır; okuyucu her açılışta kamera ile başlar.
  const openScanner = () => {
    setError('');
    setLookupNotice('');
    setUsbValue('');
    setScanMode('kamera');
    setScannerOpen(true);
    void startCamera();
  };

  const handleScanMode = (mode: ScanMode) => {
    if (mode === scanMode) return;
    setError('');
    setLookupNotice('');
    setUsbValue('');
    setScanMode(mode);

    if (mode === 'usb') {
      closeCamera();
      return;
    }
    if (!cameraOpenRef.current) void startCamera();
  };

  const commitScannedSerial = (rawValue: string, kapatOkuyucu: boolean) => {
    const seri = normalizeEwattSerial(normalizeSerialText(rawValue));
    if (!seri) return;
    setSeriNo(seri);
    setUsbValue('');
    setError('');
    void runSerialLookup(seri);
    if (kapatOkuyucu) closeScanner();
  };

  // USB okuyucu Enter gönderdiğinde form submit olmasın; seriyi arat.
  const handleUsbKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    commitScannedSerial(event.currentTarget.value, true);
  };

  // Ana seri alanına odaklıyken gelen USB Enter'ı da submit etmesin.
  const handleSerialKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    commitScannedSerial(event.currentTarget.value, false);
  };

  const handleStatusSelect = (newStatus: DeviceStatus) => {
    setStatus(newStatus);
    // Eğer Teslim Edildi seçilirse ve teslim tarihi boşsa otomatik bugünün tarihi yazsın
    if (newStatus === 'Teslim Edildi' && !deliveredDate) {
      setDeliveredDate(getTodayDateString());
    }
    // "Kargoda" aşamasında teslim tarihi boş kalmalıdır.
    if (newStatus === 'Kargoda') {
      setDeliveredDate('');
    }
  };

  const handleWarrantySelect = (opt: WarrantyStatus) => {
    setWarrantyStatus(opt);
    if (opt !== 'Ücretli') {
      setFeeAmount('');
    }
  };

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    if (!fullName.trim()) {
      setError('Lütfen müşteri ad ve soyadını giriniz.');
      return;
    }
    if (!phone.trim()) {
      setError('Lütfen telefon numarasını giriniz.');
      return;
    }
    if (!device.trim()) {
      setError('Lütfen cihaz bilgisini giriniz.');
      return;
    }
    if (!complaint.trim()) {
      setError('Lütfen müşterinin söylediği arıza bilgisini yazınız.');
      return;
    }
    if (!technician.trim()) {
      setError('Teknisyen adını girin.');
      return;
    }
    if (warrantyStatus === 'Ücretli') {
      const parsedFee = Number(feeAmount);
      if (!feeAmount || isNaN(parsedFee) || parsedFee <= 0) {
        setError('Garanti durumu Ücretli seçildiğinde geçerli bir Ücret Tutarı (₺) girmek zorunludur.');
        return;
      }
    }
    if (!receivedDate) {
      setError('Lütfen teslim alınma tarihini seçiniz.');
      return;
    }
    // "Kargoda" seçildiyse kargo firması ve takip no zorunludur.
    // Yeni kayıtlar "Teslim Alındı" olarak açılır; kargo bilgisi bu formda istenmez.
    if (deviceToEdit && status === 'Kargoda') {
      if (!cargoCompany.trim()) {
        setError('Kargoda durumu için kargo firması seçmelisiniz.');
        return;
      }
      if (!cargoTrackingNo.trim()) {
        setError('Kargoda durumu için kargo takip numarası girmelisiniz.');
        return;
      }
    }

    const finalFee = warrantyStatus === 'Ücretli' && feeAmount ? Number(feeAmount) : 0;

    const userUid = currentUser?.id || 'anonymous';
    const creatorDisplayName = currentUser?.fullName?.trim() || currentUser?.email || 'Bilinmiyor';

    const isCreating = !deviceToEdit;

    const savedRecord: DeviceRecord = {
      id: deviceToEdit ? deviceToEdit.id : `dev-${Date.now()}`,
      trackingCode: deviceToEdit ? deviceToEdit.trackingCode : generateTrackingCode(),
      fullName: fullName.trim(),
      phone: phone.trim(),
      email: email.trim() || undefined,
      device: device.trim(),
      brandModel: brandModel.trim(),
      seriNo: seriNo.trim() || undefined,
      complaint: complaint.trim(),
      replacedParts: replacedParts.trim(),
      technician: technician.trim(),
      warrantyStatus: warrantyStatus,
      feeAmount: finalFee,
      receivedDate: receivedDate,
      deliveredDate: isCreating
        ? ''
        : status === 'Teslim Edildi'
        ? (deliveredDate || getTodayDateString())
        : status === 'Kargoda'
        ? ''
        : deliveredDate,
      // Yeni kayıtlar her zaman "Teslim Alındı" olarak açılır.
      status: isCreating ? 'Teslim Alındı' : status,
      // Kargo bilgisi yeni kayıtta kaydedilmez; yalnızca düzenlemede korunur.
      cargoCompany: isCreating ? undefined : cargoCompany.trim() || undefined,
      cargoTrackingNo: isCreating ? undefined : cargoTrackingNo.trim() || undefined,
      createdBy: deviceToEdit?.createdBy || userUid,
      createdByName: deviceToEdit?.createdByName || creatorDisplayName,
      created_by: deviceToEdit?.created_by || creatorDisplayName,
      createdAt: deviceToEdit ? deviceToEdit.createdAt : new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    onSave(savedRecord);
    onClose();
  };

  // Sicil, formdaki verileri bozmadan üst katmanda açılır. Kimlik bilgileri
  // modal tarafından seri no ile yeniden sorgulanır; eksik alanlar formdan gelir.
  const sicilSerisi = normalizeEwattSerial(seriNo);
  const sicilDevice: StokCihaz | null = sicilSerisi
    ? {
        id: deviceToEdit?.id || 'sicil-onizleme',
        seri_no: sicilSerisi,
        model_id: '',
        renk: null,
        durum: serialLookup?.durum || '',
        musteri_adi: fullName.trim() || null,
        fatura_no: serialLookup?.fisNo || null,
        // Üretim tarihi stok kaydında tutulur; burada bilinmiyorsa boş bırakılır.
        uretim_tarihi: '',
        olusturan: technician.trim() || currentUser?.fullName || null,
        stok_models: brandModel.trim()
          ? { kisa_ad: brandModel.trim(), tam_ad: null }
          : null,
      }
    : null;

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/70 backdrop-blur-xs flex items-start sm:items-center justify-center p-4">
      <div className="neon-glow-card rounded-2xl max-w-xl w-full shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200 my-4 sm:my-8 max-h-[calc(100dvh-2rem)] flex flex-col text-white">
        {/* Header */}
        <div className="bg-[#0e1b33] text-white px-4 sm:px-6 py-4 flex items-center justify-between gap-2 border-b border-[#2D9CDB]/30">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div className="w-10 h-10 shrink-0 bg-white/10 border border-[#2ED9A0]/50 rounded-xl flex items-center justify-center font-bold">
              <Wrench className="w-5 h-5 text-[#2ED9A0]" />
            </div>
            <div className="min-w-0">
              <h2 className="text-lg sm:text-xl font-black text-white truncate">
                {deviceToEdit ? 'Cihaz Kaydını Düzenle' : 'Yeni Servis Kaydı'}
              </h2>
              <p className="text-xs text-gray-300 truncate">
                Bize gelen cihaz için teknik servis teslim formu
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {sicilSerisi && (
              <button
                type="button"
                onClick={() => setRegistryOpen(true)}
                title="Cihaz Sicilini aç"
                className="inline-flex items-center justify-center gap-1 text-xs px-2.5 py-1 rounded-lg bg-[#2ED9A0]/10 hover:bg-[#2ED9A0]/20 border border-[#2ED9A0]/40 text-[#2ED9A0] font-bold transition-colors cursor-pointer"
              >
                <History className="w-3.5 h-3.5" /> Sicil
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Kapat"
              className="text-gray-400 hover:text-white p-1.5 sm:p-2 rounded-lg transition-colors cursor-pointer"
            >
              <X className="w-6 h-6" />
            </button>
          </div>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="p-4 sm:p-6 space-y-4 min-h-0 flex-1 overflow-y-auto">
          {error && (
            <div className="p-3 bg-red-950/60 border border-red-500/60 rounded-xl text-red-200 text-sm font-semibold flex items-center gap-2">
              <AlertCircle className="w-5 h-5 text-red-400 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* SERİ NO / BARKOD — kamera ile okutma, otomatik doldurma ve servis sicili */}
          <div className="space-y-2">
            <div className="p-3.5 rounded-xl border border-[#2D9CDB]/40 bg-[#0e1b33] space-y-2">
              <label className="block text-sm font-bold text-gray-200 flex items-center gap-1.5">
                <ScanLine className="w-4 h-4 text-[#2ED9A0]" />
                <span>Seri No / Barkod</span>
                <span className="text-xs font-normal text-gray-400">(İsteğe bağlı)</span>
              </label>
              <div className="flex items-stretch gap-2">
                <input
                  ref={seriInputRef}
                  autoFocus
                  type="text"
                  value={seriNo}
                  onChange={(e) => setSeriNo(normalizeSerialText(e.target.value))}
                  onPaste={(e) => {
                    const pasted = e.clipboardData.getData('text');
                    if (!pasted) return;
                    e.preventDefault();
                    setSeriNo(normalizeSerialText(pasted));
                  }}
                  onKeyDown={handleSerialKeyDown}
                  placeholder="Örn: EWA-000123"
                  aria-label="Seri No / Barkod"
                  className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl border border-slate-700 focus:outline-none focus:ring-2 focus:ring-[#2ED9A0] text-base font-mono text-white bg-[#13233F]"
                />
                <button
                  type="button"
                  onClick={openScanner}
                  className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-[#2D9CDB] hover:bg-[#2487c0] text-white text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Camera className="w-4 h-4" /> Kamera ile okut
                </button>
              </div>

              {lookupNotice && (
                <p className="text-[11px] text-amber-300 bg-amber-950/30 border border-amber-500/30 rounded-lg px-3 py-2 flex items-start gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{lookupNotice}</span>
                </p>
              )}

              <ServiceStatusBadge
                history={serviceHistory}
                loading={historyLoading}
                error={historyError}
              />

              {serialLookup?.found && (
                <div className="text-[11px] text-gray-300 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 pt-1">
                  <div>Model: <b className="text-white">{serialLookup.modelAdi || '—'}</b></div>
                  <div>Fiş No (FIS-...): <b className="font-mono text-white break-all">{serialLookup.fisNo || '—'}</b></div>
                  <div>Üretim / Çıkış Tarihi: <b className="text-white">{formatLookupDate(serialLookup.cikisTarihi)}</b></div>
                  <div>
                    Stok Durumu:{' '}
                    <b className="text-white">{formatStokDurumu(serialLookup.durum)}</b>
                  </div>
                </div>
              )}
            </div>

            {serviceHistory && serviceHistory.toplam > 0 && (
              <div className="rounded-xl border border-[#2D9CDB]/30 bg-[#0e1b33] overflow-hidden">
                <button
                  type="button"
                  onClick={() => setHistoryOpen((open) => !open)}
                  aria-expanded={historyOpen}
                  className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 text-left hover:bg-[#13233F] transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2 text-xs font-bold text-gray-100 min-w-0">
                    <History className="w-4 h-4 shrink-0 text-[#2ED9A0]" />
                    <span className="truncate">
                      {historyOpen ? 'Önceki Servis Kayıtlarını Gizle' : 'Önceki Servis Kayıtlarını Göster'} ({serviceHistory.toplam})
                    </span>
                  </span>
                  {historyOpen ? (
                    <ChevronUp className="w-4 h-4 shrink-0 text-gray-300" />
                  ) : (
                    <ChevronDown className="w-4 h-4 shrink-0 text-gray-300" />
                  )}
                </button>

                {historyOpen && (
                  <div className="border-t border-[#2D9CDB]/20 px-3.5 py-3 space-y-2.5 max-h-64 overflow-y-auto">
                    {serviceHistory.kayitlar.map((entry, index) => (
                      <article
                        key={`${entry.id}-${index}`}
                        className="rounded-lg border border-slate-700/70 bg-[#13233F] p-3 space-y-1.5 text-[11px] text-gray-200"
                      >
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="font-black text-white">#{serviceHistory.kayitlar.length - index}</span>
                          <span className="font-mono text-[#8fd3ff] break-all">{entry.trackingCode || '—'}</span>
                          <span className="rounded-md bg-slate-700/70 px-1.5 py-0.5 text-[10px] font-semibold text-gray-100">
                            {entry.statusLabel}
                          </span>
                        </div>
                        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1">
                          <div>
                            <dt className="text-gray-400">Geliş tarihi</dt>
                            <dd className="font-semibold text-white">{formatLookupDate(entry.receivedDate)}</dd>
                          </div>
                          <div>
                            <dt className="text-gray-400">Teslim tarihi</dt>
                            <dd className="font-semibold text-white">{formatLookupDate(entry.deliveredDate)}</dd>
                          </div>
                          <div className="sm:col-span-2">
                            <dt className="text-gray-400">Arıza / Şikayet Notu</dt>
                            <dd className="whitespace-pre-wrap break-words text-gray-100">{entry.complaint || '—'}</dd>
                          </div>
                          <div className="sm:col-span-2">
                            <dt className="text-gray-400">Yapılan İşlemler ve Değişen Parçalar</dt>
                            <dd className="whitespace-pre-wrap break-words text-gray-100">{entry.replacedParts || '—'}</dd>
                          </div>
                          <div className="sm:col-span-2">
                            <dt className="text-gray-400">İşlemi Yapan / Teslim Eden Personel</dt>
                            <dd className="break-words text-gray-100">{entry.technician || '—'}</dd>
                          </div>
                        </dl>
                      </article>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Müşteri Ad Soyad & Telefon */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-bold text-gray-200 mb-1.5 flex items-center gap-1.5">
                <User className="w-4 h-4 text-[#2ED9A0]" />
                <span>Müşteri Ad Soyad *</span>
              </label>
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Örn: Ahmet Yılmaz"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-700 focus:outline-none focus:ring-2 focus:ring-[#2ED9A0] text-base font-medium text-white bg-[#0e1b33] focus:bg-[#10203d]"
                required
              />
            </div>

            <div>
              <label className="block text-sm font-bold text-gray-200 mb-1.5 flex items-center gap-1.5">
                <Phone className="w-4 h-4 text-[#2D9CDB]" />
                <span>Telefon *</span>
              </label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="Örn: 0532 123 45 67"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-700 focus:outline-none focus:ring-2 focus:ring-[#2ED9A0] text-base font-medium text-white bg-[#0e1b33] focus:bg-[#10203d]"
                required
              />
            </div>
          </div>

          {/* E-posta Alanı (Zorunlu değil, düzenlenebilir, silinebilir) */}
          <div>
            <label className="block text-sm font-bold text-gray-200 mb-1.5 flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <User className="w-4 h-4 text-[#2D9CDB]" />
                <span>Müşteri E-posta Adresi</span>
              </span>
              <span className="text-xs font-normal text-gray-400">(İsteğe bağlı, düzenlenebilir)</span>
            </label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Örn: musteri@mail.com"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-700 focus:outline-none focus:ring-2 focus:ring-[#2D9CDB] text-base font-medium text-white bg-[#0e1b33] focus:bg-[#10203d]"
            />
          </div>

          {/* CİHAZ (Varsayılan: EWatt Şarj Cihazı) & MARKA / MODEL */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-bold text-gray-200 mb-1.5 flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <Zap className="w-4 h-4 text-[#2ED9A0]" />
                  <span>Cihaz *</span>
                </span>
                <span className="text-xs font-normal text-gray-400">(Değiştirilebilir)</span>
              </label>
              <input
                type="text"
                value={device}
                onChange={(e) => setDevice(e.target.value)}
                placeholder="Örn: EWatt Şarj Cihazı"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-700 focus:outline-none focus:ring-2 focus:ring-[#2ED9A0] text-base font-bold text-white bg-[#0e1b33] focus:bg-[#10203d]"
                required
              />
            </div>

            <div>
              <label className="block text-sm font-bold text-gray-200 mb-1.5 flex items-center justify-between">
                <span>Marka / Model</span>
                <span className="text-xs font-normal text-gray-400">(İsteğe bağlı)</span>
              </label>
              <input
                type="text"
                value={brandModel}
                onChange={(e) => setBrandModel(e.target.value)}
                placeholder="Örnek: PT-22E, 22kW Wallbox"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-700 focus:outline-none focus:ring-2 focus:ring-[#2ED9A0] text-base font-medium text-white bg-[#0e1b33] focus:bg-[#10203d]"
              />
            </div>
          </div>

          {/* KARGO BİLGİLERİ - Yalnızca düzenlemede ve Kargoda / Teslim Edildi durumunda */}
          {deviceToEdit && (status === 'Kargoda' || status === 'Teslim Edildi') && (
          <>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-bold text-gray-200 mb-1.5 flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <Truck className="w-4 h-4 text-[#2D9CDB]" />
                  <span>Kargo Firması {status === 'Kargoda' ? '*' : ''}</span>
                </span>
                <span className="text-xs font-normal text-gray-400">
                  {status === 'Kargoda' ? '(Zorunlu)' : '(İsteğe bağlı)'}
                </span>
              </label>
              <select
                value={cargoCompany}
                onChange={(e) => setCargoCompany(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-700 focus:outline-none focus:ring-2 focus:ring-[#2D9CDB] text-base font-medium text-white bg-[#0e1b33] focus:bg-[#10203d] cursor-pointer"
              >
                <option value="" className="bg-[#13233F] text-white">Seçiniz</option>
                {CARGO_COMPANIES.map((company) => (
                  <option key={company} value={company} className="bg-[#13233F] text-white">
                    {company}
                  </option>
                ))}
                {/* Eski kayıtlardaki listede olmayan firma adı kaybolmasın. */}
                {cargoCompany && !(CARGO_COMPANIES as readonly string[]).includes(cargoCompany) && (
                  <option value={cargoCompany} className="bg-[#13233F] text-white">
                    {cargoCompany} (eski kayıt)
                  </option>
                )}
              </select>
            </div>

            <div>
              <label className="block text-sm font-bold text-gray-200 mb-1.5 flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <Package className="w-4 h-4 text-[#2D9CDB]" />
                  <span>Kargo Takip No {status === 'Kargoda' ? '*' : ''}</span>
                </span>
                <span className="text-xs font-normal text-gray-400">
                  {status === 'Kargoda' ? '(Zorunlu)' : '(İsteğe bağlı)'}
                </span>
              </label>
              <input
                type="text"
                value={cargoTrackingNo}
                onChange={(e) => setCargoTrackingNo(e.target.value)}
                placeholder="Örn: 1234567890"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-700 focus:outline-none focus:ring-2 focus:ring-[#2D9CDB] text-base font-medium text-white bg-[#0e1b33] focus:bg-[#10203d]"
              />
            </div>
          </div>

          {status === 'Kargoda' && (
            <p className="text-[11px] text-amber-300 bg-amber-950/30 border border-amber-500/30 rounded-lg px-3 py-2">
              Kargoda durumu için kargo firması ve takip numarası zorunludur. Teslim tarihi boş bırakılır.
            </p>
          )}
          </>
          )}

          {/* 4. GARANTİ DURUMU - 3 TANE: Garanti Kapsamında, Garanti Dışı, Ücretli */}
          <div>
            <label className="block text-sm font-bold text-gray-200 mb-2 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[#2ED9A0]" />
              <span>Garanti Durumu *</span>
            </label>
            <div className="grid grid-cols-3 gap-2">
              {WARRANTY_OPTIONS.map((opt) => {
                const isSelected = warrantyStatus === opt;
                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => handleWarrantySelect(opt)}
                    className={`py-2 px-2.5 rounded-xl text-xs sm:text-sm font-black border transition-all cursor-pointer text-center ${
                      isSelected
                        ? opt === 'Garanti Kapsamında'
                          ? 'bg-[#2ED9A0] text-slate-900 border-[#2ED9A0] shadow-md'
                          : opt === 'Garanti Dışı'
                          ? 'bg-slate-700 text-white border-slate-500 shadow-md'
                          : 'bg-[#2D9CDB] text-white border-[#2D9CDB] shadow-md'
                        : 'bg-[#0e1b33] hover:bg-[#152a4e] text-gray-300 border-slate-700'
                    }`}
                  >
                    {opt}
                  </button>
                );
              })}
            </div>
          </div>

          {/* GÖREV 8: Ücret Tutarı (₺) - Yalnızca 'Ücretli' Seçildiğinde Açılır, Zorunlu */}
          {warrantyStatus === 'Ücretli' && (
            <div className="p-3.5 bg-[#0e1b33] rounded-xl border border-[#2D9CDB]/60 space-y-1.5 animate-in fade-in slide-in-from-top-2 duration-200">
              <label className="block text-sm font-bold text-white flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <span className="w-5 h-5 rounded-full bg-[#2ED9A0] text-slate-900 font-black text-xs flex items-center justify-center">
                    ₺
                  </span>
                  <span>Ücret Tutarı (₺) *</span>
                </span>
                <span className="text-xs font-extrabold text-[#2ED9A0] px-2 py-0.5 rounded bg-[#2ED9A0]/10 border border-[#2ED9A0]/30">
                  Ücretli Onarım
                </span>
              </label>
              <div className="relative">
                <input
                  type="number"
                  min="1"
                  step="1"
                  value={feeAmount}
                  onChange={(e) => setFeeAmount(e.target.value)}
                  placeholder="Örnek: 1500"
                  required
                  className="w-full pl-3.5 pr-10 py-2.5 rounded-xl border border-[#2D9CDB]/50 focus:outline-none focus:ring-2 focus:ring-[#2ED9A0] text-base font-black text-white bg-[#13233F]"
                />
                <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-300 font-black text-base pointer-events-none">
                  ₺
                </span>
              </div>
              <p className="text-[11px] text-gray-400">
                Sadece rakam giriniz (örn: 1500). Müşteriden tahsil edilecek tam servis ücretidir.
              </p>
            </div>
          )}

          {/* ARIZA VE PARÇA AYRI OLSUN:
              a) Müşterinin Söylediği Arıza
              b) Bizim Değiştirdiğimiz Parçalar */}
          <div className="space-y-3 pt-1">
            {/* a) Müşterinin Söylediği Arıza */}
            <div>
              <label className="block text-sm font-bold text-gray-200 mb-1.5 flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4 text-[#2D9CDB]" />
                <span>Müşterinin Söylediği Arıza *</span>
              </label>
              <textarea
                rows={2}
                value={complaint}
                onChange={(e) => setComplaint(e.target.value)}
                placeholder="Müşteri ne dedi? Örnek: Şarj etmiyor, ışık yanmıyor..."
                className="w-full px-3.5 py-2.5 min-h-11 sm:min-h-0 rounded-xl border border-slate-700 focus:outline-none focus:ring-2 focus:ring-[#2ED9A0] text-base sm:text-sm font-medium text-white bg-[#0e1b33] focus:bg-[#10203d]"
                required
              />
            </div>

            {/* a.2) Teknisyen */}
            <div>
              <label className="block text-sm font-bold text-gray-200 mb-1.5 flex items-center gap-1.5">
                <Wrench className="w-4 h-4 text-[#2ED9A0]" />
                <span>Teknisyen *</span>
              </label>
              <input
                type="text"
                value={technician}
                onChange={(e) => setTechnician(e.target.value)}
                placeholder="Örn: Yasin"
                className="w-full px-3.5 py-2.5 min-h-11 sm:min-h-0 rounded-xl border border-slate-700 focus:outline-none focus:ring-2 focus:ring-[#2ED9A0] text-base sm:text-sm font-medium text-white bg-[#0e1b33] focus:bg-[#10203d]"
                required
              />
            </div>

            {/* b) Bizim Değiştirdiğimiz Parçalar */}
            <div>
              <label className="block text-sm font-bold text-gray-200 mb-1.5 flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <Package className="w-4 h-4 text-[#2ED9A0]" />
                  <span>Bizim Değiştirdiğimiz Parçalar</span>
                </span>
                <span className="text-xs font-normal text-gray-400">(Cihaz yapılırken doldurulur)</span>
              </label>
              <textarea
                rows={2}
                value={replacedParts}
                onChange={(e) => setReplacedParts(e.target.value)}
                placeholder="Bizim değiştirdiğimiz parçalar. Örnek: Kontaktör değişti, kart tamir edildi..."
                className="w-full px-3.5 py-2.5 min-h-11 sm:min-h-0 rounded-xl border border-slate-700 focus:outline-none focus:ring-2 focus:ring-[#2ED9A0] text-base sm:text-sm font-medium text-white bg-[#0e1b33] focus:bg-[#10203d]"
              />
            </div>
          </div>

          {/* 2 TARİH AYRI AYRI OLSUN + DURUM SEÇİMİ */}
          <div className="space-y-3 pt-1">
            <div>
              <label className="block text-sm font-bold text-gray-200 mb-1.5">
                Cihaz Durumu (Başlangıç: Teslim Alındı)
              </label>
              {deviceToEdit ? (
                <select
                  value={status}
                  onChange={(e) => handleStatusSelect(e.target.value as DeviceStatus)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-700 focus:outline-none focus:ring-2 focus:ring-[#2ED9A0] text-base font-bold text-white bg-[#0e1b33] focus:bg-[#10203d] cursor-pointer"
                >
                  {/* "Kargoda" yalnızca "Kargoya Ver" modalı ile seçilebilir. */}
                  {DEVICE_STATUSES.filter((st) => st !== 'Kargoda' || status === 'Kargoda').map((st) => (
                    <option key={st} value={st} className="bg-[#13233F] text-white">
                      {st}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="w-full px-3.5 py-2.5 rounded-xl border border-[#2ED9A0]/40 bg-[#0e1b33] text-sm font-bold text-[#2ED9A0]">
                  Teslim Alındı
                  <span className="block text-[11px] font-medium text-gray-400 mt-0.5">
                    Yeni kayıtlar "Teslim Alındı" olarak açılır. Kargo bilgisi, kayıt "Teslime Hazır" olduğunda "Kargoya Ver" butonu ile girilir.
                  </span>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-bold text-gray-200 mb-1.5 flex items-center gap-1.5">
                  <Calendar className="w-4 h-4 text-[#2ED9A0]" />
                  <span>Teslim Alınma Tarihi *</span>
                </label>
                <input
                  type="date"
                  value={receivedDate}
                  onChange={(e) => setReceivedDate(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-700 focus:outline-none focus:ring-2 focus:ring-[#2ED9A0] text-base font-medium text-white bg-[#0e1b33] focus:bg-[#10203d]"
                  required
                />
              </div>

              <div>
                <label className="block text-sm font-bold text-gray-200 mb-1.5 flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <Calendar className="w-4 h-4 text-[#2D9CDB]" />
                    <span>Teslim Edildi Tarihi</span>
                  </span>
                  <span className="text-xs font-normal text-gray-400">
                    {status === 'Teslim Edildi'
                      ? '(Otomatik)'
                      : status === 'Kargoda'
                      ? '(Kargoda boş kalır)'
                      : '(Teslimde)'}
                  </span>
                </label>
                <input
                  type="date"
                  value={deliveredDate}
                  onChange={(e) => setDeliveredDate(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-700 focus:outline-none focus:ring-2 focus:ring-[#2ED9A0] text-base font-medium text-white bg-[#0e1b33] focus:bg-[#10203d]"
                />
              </div>
            </div>
          </div>

          {/* GÖREV 9: Yeşil "Değişiklikleri Kaydet" / "Cihaz Kaydını Aç" butonu */}
          <div className="pt-4 border-t border-[#2D9CDB]/30 flex flex-col-reverse sm:flex-row items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="w-full sm:w-auto px-6 py-2.5 rounded-xl border border-slate-700 text-gray-300 font-bold hover:bg-[#0e1b33] transition-colors cursor-pointer text-center"
            >
              Vazgeç
            </button>
            <button
              type="submit"
              className="w-full sm:w-auto px-8 py-3 bg-[#5EBE2F] hover:bg-[#4fa327] active:bg-[#438e21] text-white font-black rounded-xl text-base transition-all shadow-lg hover:shadow-[#5EBE2F]/30 cursor-pointer"
            >
              {deviceToEdit ? 'Değişiklikleri Kaydet' : 'Cihaz Kaydını Aç'}
            </button>
          </div>
        </form>
      </div>

      {/* BARKOD OKUTMA — kamera / USB okuyucu */}
      {scannerOpen && (
        <div className="fixed inset-0 z-[60] bg-black/90 flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-2xl border border-[#2D9CDB]/40 bg-[#0e1b33] overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-[#2D9CDB]/30">
              <h3 className="text-sm font-black text-white flex items-center gap-2">
                <ScanLine className="w-4 h-4 text-[#2ED9A0]" /> Barkod / QR okut
              </h3>
              <button
                type="button"
                onClick={closeScanner}
                className="text-gray-400 hover:text-white p-1.5 rounded-lg cursor-pointer"
                aria-label="Barkod okuyucuyu kapat"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex items-center gap-2 px-4 pt-3" role="tablist" aria-label="Barkod okuma modu">
              <button
                type="button"
                role="tab"
                aria-selected={scanMode === 'kamera'}
                onClick={() => handleScanMode('kamera')}
                className={`flex-1 px-3 py-2 rounded-xl text-xs font-black transition-colors cursor-pointer ${
                  scanMode === 'kamera'
                    ? 'bg-[#2D9CDB] text-white'
                    : 'bg-[#13233F] text-gray-300 hover:text-white'
                }`}
              >
                📷 Kamera ile Tara
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={scanMode === 'usb'}
                onClick={() => handleScanMode('usb')}
                className={`flex-1 px-3 py-2 rounded-xl text-xs font-black transition-colors cursor-pointer ${
                  scanMode === 'usb'
                    ? 'bg-[#2D9CDB] text-white'
                    : 'bg-[#13233F] text-gray-300 hover:text-white'
                }`}
              >
                🔌 USB Okuyucu
              </button>
            </div>

            {/* Video her iki modda da mount kalır; USB modunda kamera akışı kapatılır. */}
            <div className={`relative bg-black ${scanMode === 'kamera' ? 'aspect-square' : ''}`}>
              <video
                ref={videoRef}
                className={`w-full h-full bg-black object-cover ${scanMode === 'kamera' ? '' : 'hidden'}`}
                autoPlay
                muted
                playsInline
              />
              {/* Kare QR kodları rahat hizalamak için tarama çerçevesi. */}
              {scanMode === 'kamera' && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <div className="aspect-square w-[72%] max-w-[20rem] rounded-2xl border-2 border-[#2ED9A0]/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" />
                </div>
              )}
            </div>

            {scanMode === 'kamera' ? (
              <p className="px-4 py-3 text-[11px] text-gray-300">
                QR kodu veya barkodu kamera kadrajındaki karenin içine hizalayın; okununca kamera kendiliğinden kapanır.
              </p>
            ) : (
              <div className="p-4 space-y-2">
                <input
                  autoFocus
                  type="text"
                  value={usbValue}
                  onChange={(event) => setUsbValue(normalizeSerialText(event.target.value))}
                  onKeyDown={handleUsbKeyDown}
                  placeholder="Barkod okuyucuyu tutun ve okutun..."
                  aria-label="USB barkod okuyucu"
                  className="w-full px-3.5 py-3 rounded-xl border border-slate-700 focus:outline-none focus:ring-2 focus:ring-[#2ED9A0] text-base font-mono text-white bg-[#13233F]"
                />
                <p className="text-[11px] text-gray-400">
                  USB okuyucu Enter ile bitirir; seri no otomatik doldurulur.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      <DeviceRegistryModal
        open={registryOpen}
        device={sicilDevice}
        overlayClass="z-[70]"
        onClose={() => setRegistryOpen(false)}
      />
    </div>
  );
};
