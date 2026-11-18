import React, { useState, useEffect } from 'react';
import { DeviceRecord, DeviceStatus, WarrantyStatus, AppUser } from '../types';
import { getTodayDateString, generateTrackingCode } from '../storage';
import { CARGO_COMPANIES, normalizeCargoCompanyName } from '../lib/cargoCompanies';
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
  Truck
} from 'lucide-react';

interface CustomerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (device: DeviceRecord) => void;
  deviceToEdit?: DeviceRecord | null;
  currentUser?: AppUser | null;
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

export const CustomerModal: React.FC<CustomerModalProps> = ({
  isOpen,
  onClose,
  onSave,
  deviceToEdit,
  currentUser,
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

  useEffect(() => {
    if (deviceToEdit) {
      setFullName(deviceToEdit.fullName);
      setPhone(deviceToEdit.phone);
      setDevice(deviceToEdit.device || 'EWatt Şarj Cihazı');
      setBrandModel(deviceToEdit.brandModel || '');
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
  }, [deviceToEdit, isOpen]);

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

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="neon-glow-card rounded-2xl max-w-xl w-full shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200 my-8 text-white">
        {/* Header */}
        <div className="bg-[#0e1b33] text-white px-6 py-4 flex items-center justify-between border-b border-[#2D9CDB]/30">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-white/10 border border-[#2ED9A0]/50 rounded-xl flex items-center justify-center font-bold">
              <Wrench className="w-5 h-5 text-[#2ED9A0]" />
            </div>
            <div>
              <h2 className="text-xl font-black text-white">
                {deviceToEdit ? 'Cihaz Kaydını Düzenle' : 'Yeni Cihaz Kaydı'}
              </h2>
              <p className="text-xs text-gray-300">
                Bize gelen cihaz için teknik servis teslim formu
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-white p-2 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-6 h-6" />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4 max-h-[82vh] overflow-y-auto">
          {error && (
            <div className="p-3 bg-red-950/60 border border-red-500/60 rounded-xl text-red-200 text-sm font-semibold flex items-center gap-2">
              <AlertCircle className="w-5 h-5 text-red-400 shrink-0" />
              <span>{error}</span>
            </div>
          )}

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
                placeholder="Örnek: Vestel 22kW, Zebra 11kW..."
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
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-700 focus:outline-none focus:ring-2 focus:ring-[#2ED9A0] text-sm font-medium text-white bg-[#0e1b33] focus:bg-[#10203d]"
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
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-700 focus:outline-none focus:ring-2 focus:ring-[#2ED9A0] text-sm font-medium text-white bg-[#0e1b33] focus:bg-[#10203d]"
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
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-700 focus:outline-none focus:ring-2 focus:ring-[#2ED9A0] text-sm font-medium text-white bg-[#0e1b33] focus:bg-[#10203d]"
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
    </div>
  );
};
