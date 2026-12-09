export type DeviceStatus = 
  | 'Teslim Alındı' 
  | 'Bakılıyor' 
  | 'Test Ediliyor' 
  | 'Teslime Hazır' 
  | 'Kargoda'
  | 'Teslim Edildi';

export type WarrantyStatus = 
  | 'Garanti Kapsamında' 
  | 'Garanti Dışı' 
  | 'Ücretli';

// Legacy compatibility
export type ServiceStatus = DeviceStatus;
export type MontajStatus = DeviceStatus;

export interface DeviceRecord {
  id: string;
  trackingCode: string;             // Benzersiz takip kodu (Örn: EWT-4821)
  fullName: string;                 // Müşteri Ad Soyad
  /** Müşteri ad soyadı için alternatif alan; eski kayıtlarda fullName kullanılır. */
  customerName?: string;
  phone: string;                    // Telefon
  device: string;                   // Varsayılan: "EWatt Şarj Cihazı"
  customDevice?: string;            // Farklı Cihaz Gelirse Buraya Yaz (İsteğe bağlı)
  brandModel?: string;              // Marka / Model (Örn: Vestel 22kW, Zebra 11kW - İsteğe bağlı)
  /** Barkod ile okutulan seri no (stok eşleştirmesi için formda tutulur). */
  seriNo?: string;
  complaint: string;                // Müşterinin Söylediği Arıza (Örn: Şarj etmiyor, ışık yanmıyor)
  replacedParts: string;            // Bizim Değiştirdiğimiz Parçalar (Örn: Kontaktör değişti, kart tamir edildi)
  technician?: string;              // Teknisyen adı (kayıt sırasında girilir; eski kayıtlarda boş olabilir)
  warrantyStatus: WarrantyStatus;   // Garanti Kapsamında | Garanti Dışı | Ücretli
  receivedDate: string;             // Teslim Alınma Tarihi (YYYY-MM-DD)
  deliveredDate?: string;           // Teslim Edildi Tarihi (YYYY-MM-DD veya boş)
  deliveredAt?: string;             // Teslim Edildi Zamanı (ISO tarih-saat; varsa)
  status: DeviceStatus;             // Teslim Alındı | Bakılıyor | Test Ediliyor | Teslime Hazır | Kargoda | Teslim Edildi
  cargoCompany?: string;            // Kargo firması (Yurtiçi, MNG, Aras, PTT, Sürat, Diğer)
  cargoTrackingNo?: string;         // Kargo takip numarası
  shippedAt?: string;               // Kargoya verilme zamanı (ISO tarih-saat; varsa)
  receivedAt?: string;              // Müşterinin teslim aldığı zaman (ISO tarih-saat; varsa)
  email?: string;                   // Müşteri E-posta (Düzenlenebilir, silinebilir)
  feeAmount?: number;               // Ücret Tutarı (₺) (Garanti Durumu = Ücretli olduğunda zorunlu)
  createdBy?: string;               // Yetki kontrolü için kullanıcı ID'si (UID)
  createdByName?: string;           // Ekranda gösterilecek isim (Örn: Yasin)
  created_by?: string;              // Supabase kolon uyumluluğu
  createdAt: string;
  updatedAt: string;
}

// Backward compatibility alias
export type Customer = DeviceRecord;

export type ActiveTab = 'panel' | 'musteriler' | 'cihaz_takip' | 'siparisler' | 'satis' | 'onaylar' | 'stok' | 'gecmis' | 'dizgi';

export type DeviceStockStatus = 'Var' | 'Yok' | 'Siparişle';

export interface DevicePriceRecord {
  id: string;
  imageUrl: string;
  modelName: string;
  power: string; // '3.5 kW' | '7.4 kW' | '22 kW'
  phaseType: string; // e.g. '3 Faz (Trifaze)' | '1 Faz (Monofaze) - Ev Tipi' | '1 Faz (Monofaze) 32A'
  socketType: string;
  retailPrice: number; // Son Kullanıcı Satış Fiyatı (TL, KDV Dahil)
  retailPriceExclTax?: number; // Son Kullanıcı Fiyatı (TL, KDV Hariç)
  retailTaxRate?: number; // KDV Oranı (%) (varsayılan: 20)
  dealerPrice: number; // Özel Bayi Fiyatı (TL, KDV Dahil)
  dealerPriceExclTax?: number; // Özel Bayi Fiyatı (TL, KDV Hariç)
  dealerTaxRate?: number; // KDV Oranı (%) (varsayılan: 20)
  stockStatus: DeviceStockStatus; // 'Var' | 'Yok' | 'Siparişle'
  updatedAt: string; // Son Güncelleme Tarihi
  createdAt?: string;

  // --- Stok / üretim modülü alanları (device_prices tablosu) ---
  deviceName?: string; // model_name ile senkron tutulur
  category?: string;
  stock?: number; // fiziksel stok adedi
  unit?: string; // 'Adet', 'Metre', 'Kutu' ...
}

export type StockMovementType = 'consumption' | 'restock' | 'adjustment';

export interface StockMovementRecord {
  id: string;
  devicePriceId?: string | null;
  deviceName: string;
  movementType: StockMovementType;
  quantity: number;
  note?: string | null;
  createdBy?: string | null;
  createdByName?: string | null;
  createdAt: string;
}

// E-posta tabanlı eski roller korunur; dizgi atölyesi alt birimleri ayrı görevlerdir.
// 'dizgi' eski/general atölye hesabıdır; 'smd' ve 'dip' hedefli bildirim birimleridir.
export type UserRole =
  | 'Müdür'
  | 'Yönetici'
  | 'Montaj Ekibi'
  | 'admin'
  | 'montaj'
  | 'dizgi'
  | 'smd'
  | 'dip';
export type UserApprovalStatus = 'approved' | 'pending' | 'rejected';
export type UserTheme = 'dark' | 'light';

export interface AppUser {
  id: string;
  fullName: string;
  email: string;
  role: UserRole;
  avatar: string;
  approvalStatus: UserApprovalStatus;
  theme?: UserTheme;
  isFounder?: boolean;
  createdAt: string;
  updatedAt?: string;
}

export type OrderStatus = 
  | 'Yeni Sipariş Geldi' 
  | 'Hazırlanıyor' 
  | 'Hazır' 
  | 'Teslim Edildi / Kargoya Verildi'
  | 'İptal Edildi';

export type OrderDeliveryMethod = 
  | 'Kargo ile Gönderilecek' 
  | 'Müşteri Gelip Alacak';

export type OrderModel = 'Wallbox' | 'Portatif' | string;

export interface OrderRecord {
  id: string;
  orderNumber: string;                 // Örn: SIP-1042
  customerName: string;                // Müşteri Ad Soyad
  customerPhone: string;               // Müşteri Telefon Numarası
  customerAddress: string;             // Müşteri Adresi
  model: OrderModel;                   // Portatif / Wallbox
  quantity: number;                    // Kaç Adet (örn: 3)
  deliveryDate: string;                // Ne Zaman Teslim Edilecek (Tarih)
  deliveryMethod: OrderDeliveryMethod; // Kargo ile Gönderilecek / Müşteri Gelip Alacak
  notes?: string;                      // Not
  status: OrderStatus;                 // Yeni Sipariş Geldi -> Hazırlanıyor -> Hazır -> Teslim Edildi / Kargoya Verildi
  senderRole: string;                  // "Müdür" / "Yönetici"
  senderId?: string;
  senderName?: string;
  senderAvatar?: string;
  preparedById?: string;
  preparedByName?: string;
  preparedByRole?: string;
  preparedByAvatar?: string;
  preparedAt?: string;
  deliveredById?: string;
  deliveredByName?: string;
  deliveredAt?: string;
  createdBy?: string;               // Yetki kontrolü için kullanıcı ID'si (UID)
  createdByName?: string;           // Ekranda gösterilecek isim (Örn: Yasin)
  created_by?: string;              // Supabase kolon uyumluluğu
  createdAt: string;
  updatedAt: string;
}
