import React, { useState, useEffect } from 'react';
import { DevicePriceRecord, DeviceStockStatus, AppUser } from '../types';
import { 
  fetchDevicePricesApi, 
  createDevicePriceApi, 
  updateDevicePriceApi, 
  deleteDevicePriceApi 
} from '../devicePricesService';
import { StockMovementModal } from './StockMovementModal';
import { isManagerUser } from '../permissions';
import { 
  Plus, 
  Search, 
  Filter, 
  Edit2, 
  Trash2, 
  RefreshCw, 
  AlertCircle, 
  Tag, 
  Zap, 
  Image as ImageIcon,
  X,
  Calculator,
  Info,
  PackageMinus
} from 'lucide-react';

interface DevicePriceTableProps {
  currentUser: AppUser;
  onShowToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

// 2. GÜÇ SEÇENEKLERİ SADECE VE SIRASIYLA: 3.5 kW -> 7.4 kW -> 22 kW (11 kW kaldırıldı)
const POWER_OPTIONS = ['Tümü', '3.5 kW', '7.4 kW', '22 kW'];
const STOCK_OPTIONS: DeviceStockStatus[] = ['Var', 'Yok', 'Siparişle'];
const UNIT_OPTIONS = ['Adet', 'Metre', 'Kutu', 'Paket', 'Set', 'Kg', 'Litre'];

interface PowerRule {
  phase: string;
  cableOptions: string[];
  note: string;
  modelsHint: string;
}

// 3. GÜÇ - FAZ - KABLO OTOMATİK EŞLEŞME KURALLARI
const POWER_RULES: Record<string, PowerRule> = {
  '3.5 kW': {
    phase: '1 Faz (Monofaze) - Ev Tipi',
    cableOptions: ['Schuko (Ev Priz) + Tip-2 Tabanca'],
    note: 'Priz tarafı: Schuko, Araç tarafı: Tip-2 tabanca',
    modelsHint: 'Ewatt Q-02, Ewatt PT-3.5E',
  },
  '7.4 kW': {
    phase: '1 Faz (Monofaze) 32A',
    cableOptions: ['Mavi CEE (Monofaze 32A) + Tip-2 Tabanca'],
    note: 'Priz tarafı: Mavi CEE, Araç tarafı: Tip-2 tabanca',
    modelsHint: 'Ewatt PT-7.4E',
  },
  '22 kW': {
    phase: '3 Faz (Trifaze)',
    cableOptions: [
      'Tip-2 Soketli (Kablosuz)',
      'Sabit 5m Kablolu (Tip-2)',
      'Sabit 7m Kablolu (Tip-2)',
      'Çift Soketli (2x22kW)',
    ],
    note: 'Duvar Tipi Wallbox',
    modelsHint: 'Z-02 Pro, Ewatt Z-01, Ewatt WB-22E, Ewatt WB-22L',
  },
};

export const DevicePriceTable: React.FC<DevicePriceTableProps> = ({
  currentUser,
  onShowToast,
}) => {
  const [items, setItems] = useState<DevicePriceRecord[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastChecked, setLastChecked] = useState<string>(() => new Date().toLocaleTimeString('tr-TR'));

  // Arama ve Filtre
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPowerFilter, setSelectedPowerFilter] = useState('Tümü');

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<DevicePriceRecord | null>(null);

  // Form Fields
  const [imageUrl, setImageUrl] = useState('');
  const [modelName, setModelName] = useState('');
  const [power, setPower] = useState('22 kW');
  const [phaseType, setPhaseType] = useState('3 Faz (Trifaze)');
  const [socketType, setSocketType] = useState('Tip-2 Soketli (Kablosuz)');
  const [stockStatus, setStockStatus] = useState<DeviceStockStatus>('Var');

  // Stok alanları
  const [category, setCategory] = useState('');
  const [stockQty, setStockQty] = useState('0');
  const [unit, setUnit] = useState('Adet');

  // Tüketim / stok hareketi modalı
  const [stockModalItem, setStockModalItem] = useState<DevicePriceRecord | null>(null);

  // Son Kullanıcı (Retail) Fiyat - KDV Ayrıştırma State
  const [retailExcl, setRetailExcl] = useState<string>('');
  const [retailVat, setRetailVat] = useState<number>(20);
  const [retailIncl, setRetailIncl] = useState<string>('');

  // Özel Bayi (Dealer) Fiyat - KDV Ayrıştırma State
  const [dealerExcl, setDealerExcl] = useState<string>('');
  const [dealerVat, setDealerVat] = useState<number>(20);
  const [dealerIncl, setDealerIncl] = useState<string>('');

  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState('');

  // Fiyat/stok yazma yetkisi: sadece Yönetici / Müdür
  // (Supabase RLS politikasıyla aynı kural — arayüz sadece görsel kolaylık sağlar)
  const canEdit = isManagerUser(currentUser);
  // Tüketim kaydı: onaylı her kullanıcı (Montaj Ekibi dahil)
  const canRecordStock = currentUser.approvalStatus === 'approved';

  const loadPrices = async (silent = false) => {
    if (!silent) setIsLoading(true);
    setError(null);
    try {
      const data = await fetchDevicePricesApi();
      setItems(data);
      setLastChecked(new Date().toLocaleTimeString('tr-TR'));
    } catch (err: any) {
      console.error(err);
      setError(err?.message || 'Cihaz fiyat tablosu yüklenemedi.');
    } finally {
      if (!silent) setIsLoading(false);
    }
  };

  useEffect(() => {
    loadPrices(false);
    const interval = setInterval(() => loadPrices(true), 5000);
    return () => clearInterval(interval);
  }, []);

  // Güç seçildiğinde Faz ve Kabloyu otomatik kurala göre ayarla
  const applyPowerRules = (selectedPower: string) => {
    setPower(selectedPower);
    const rule = POWER_RULES[selectedPower];
    if (rule) {
      setPhaseType(rule.phase);
      setSocketType(rule.cableOptions[0] || '');
    }
  };

  const handleOpenAddModal = () => {
    setEditingItem(null);
    setImageUrl('');
    setModelName('');
    applyPowerRules('22 kW');
    setStockStatus('Var');
    setCategory('');
    setStockQty('0');
    setUnit('Adet');

    // Fiyat alanlarını sıfırla
    setRetailExcl('');
    setRetailVat(20);
    setRetailIncl('');

    setDealerExcl('');
    setDealerVat(20);
    setDealerIncl('');

    setFormError('');
    setIsModalOpen(true);
  };

  const handleOpenEditModal = (item: DevicePriceRecord) => {
    setEditingItem(item);
    setImageUrl(item.imageUrl || '');
    setModelName(item.modelName || '');
    
    // Geçerli bir güç mü kontrol et
    const validPower = POWER_RULES[item.power] ? item.power : '22 kW';
    setPower(validPower);
    
    const rule = POWER_RULES[validPower];
    setPhaseType(rule ? rule.phase : item.phaseType || '3 Faz (Trifaze)');
    setSocketType(item.socketType || (rule ? rule.cableOptions[0] : ''));
    setStockStatus(item.stockStatus || 'Var');
    setCategory(item.category || '');
    setStockQty(String(item.stock ?? 0));
    setUnit(item.unit || 'Adet');

    // Son Kullanıcı KDV Hesaplamaları
    const rRate = item.retailTaxRate ?? 20;
    const rIncl = item.retailPrice || 0;
    const rExcl = item.retailPriceExclTax ?? (rIncl > 0 ? Math.round(rIncl / (1 + rRate / 100)) : 0);
    setRetailVat(rRate);
    setRetailIncl(rIncl > 0 ? String(rIncl) : '');
    setRetailExcl(rExcl > 0 ? String(rExcl) : '');

    // Bayi KDV Hesaplamaları
    const dRate = item.dealerTaxRate ?? 20;
    const dIncl = item.dealerPrice || 0;
    const dExcl = item.dealerPriceExclTax ?? (dIncl > 0 ? Math.round(dIncl / (1 + dRate / 100)) : 0);
    setDealerVat(dRate);
    setDealerIncl(dIncl > 0 ? String(dIncl) : '');
    setDealerExcl(dExcl > 0 ? String(dExcl) : '');

    setFormError('');
    setIsModalOpen(true);
  };

  // Son Kullanıcı Fiyat Değişim Dinleyicileri (Bi-directional KDV Hesabı)
  const handleRetailExclChange = (valStr: string) => {
    const raw = valStr.replace(/\D/g, '');
    setRetailExcl(raw);
    const num = Number(raw) || 0;
    if (num > 0) {
      setRetailIncl(String(Math.round(num * (1 + retailVat / 100))));
    } else {
      setRetailIncl('');
    }
  };

  const handleRetailInclChange = (valStr: string) => {
    const raw = valStr.replace(/\D/g, '');
    setRetailIncl(raw);
    const num = Number(raw) || 0;
    if (num > 0) {
      setRetailExcl(String(Math.round(num / (1 + retailVat / 100))));
    } else {
      setRetailExcl('');
    }
  };

  const handleRetailVatChange = (newVat: number) => {
    setRetailVat(newVat);
    const excl = Number(retailExcl) || 0;
    if (excl > 0) {
      setRetailIncl(String(Math.round(excl * (1 + newVat / 100))));
    } else {
      const incl = Number(retailIncl) || 0;
      if (incl > 0) {
        setRetailExcl(String(Math.round(incl / (1 + newVat / 100))));
      }
    }
  };

  // Özel Bayi Fiyat Değişim Dinleyicileri (Bi-directional KDV Hesabı)
  const handleDealerExclChange = (valStr: string) => {
    const raw = valStr.replace(/\D/g, '');
    setDealerExcl(raw);
    const num = Number(raw) || 0;
    if (num > 0) {
      setDealerIncl(String(Math.round(num * (1 + dealerVat / 100))));
    } else {
      setDealerIncl('');
    }
  };

  const handleDealerInclChange = (valStr: string) => {
    const raw = valStr.replace(/\D/g, '');
    setDealerIncl(raw);
    const num = Number(raw) || 0;
    if (num > 0) {
      setDealerExcl(String(Math.round(num / (1 + dealerVat / 100))));
    } else {
      setDealerExcl('');
    }
  };

  const handleDealerVatChange = (newVat: number) => {
    setDealerVat(newVat);
    const excl = Number(dealerExcl) || 0;
    if (excl > 0) {
      setDealerIncl(String(Math.round(excl * (1 + newVat / 100))));
    } else {
      const incl = Number(dealerIncl) || 0;
      if (incl > 0) {
        setDealerExcl(String(Math.round(incl / (1 + newVat / 100))));
      }
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!modelName.trim()) {
      setFormError('Model adı zorunludur.');
      return;
    }

    const retailPrice = Number(retailIncl) || 0;
    const retailPriceExclTax = Number(retailExcl) || Math.round(retailPrice / (1 + retailVat / 100));
    
    const dealerPrice = Number(dealerIncl) || 0;
    const dealerPriceExclTax = Number(dealerExcl) || Math.round(dealerPrice / (1 + dealerVat / 100));

    const nextStock = Math.max(0, Math.floor(Number(stockQty) || 0));
    // Stok alanı elle değiştirilmediyse gönderme: bu arada girilen tüketim
    // kaydı stoktan düşmüş olabilir, onu yanlışlıkla ezmeyelim.
    const stockChanged = nextStock !== Number(editingItem?.stock ?? 0);

    setIsSaving(true);
    try {
      if (editingItem) {
        const updated = await updateDevicePriceApi(editingItem.id, {
          imageUrl: imageUrl.trim(),
          modelName: modelName.trim(),
          power,
          phaseType,
          socketType,
          retailPrice,
          retailPriceExclTax,
          retailTaxRate: retailVat,
          dealerPrice,
          dealerPriceExclTax,
          dealerTaxRate: dealerVat,
          stockStatus,
          category: category.trim(),
          ...(stockChanged ? { stock: nextStock } : {}),
          unit: unit.trim() || 'Adet',
        });
        setItems((prev) => prev.map((i) => (i.id === editingItem.id ? updated : i)));
        onShowToast(`${modelName} güncellendi.`, 'success');
      } else {
        const created = await createDevicePriceApi({
          imageUrl: imageUrl.trim(),
          modelName: modelName.trim(),
          power,
          phaseType,
          socketType,
          retailPrice,
          retailPriceExclTax,
          retailTaxRate: retailVat,
          dealerPrice,
          dealerPriceExclTax,
          dealerTaxRate: dealerVat,
          stockStatus,
          category: category.trim(),
          stock: nextStock,
          unit: unit.trim() || 'Adet',
        });
        setItems((prev) => [created, ...prev]);
        onShowToast(`${modelName} fiyat tablosuna eklendi.`, 'success');
      }
      setIsModalOpen(false);
    } catch (err: any) {
      setFormError(err?.message || 'Kaydedilirken hata oluştu.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (item: DevicePriceRecord) => {
    // 1. GÜVENLİK KURALI: "Sil butonuna basınca hemen silme. 'Emin misin? Bu işlem geri alınamaz' diye onay penceresi çıkar."
    if (!window.confirm('Emin misin? Bu işlem geri alınamaz')) {
      return;
    }
    try {
      await deleteDevicePriceApi(item.id);
      setItems((prev) => prev.filter((i) => i.id !== item.id));
      onShowToast(`${item.modelName} silindi.`, 'info');
    } catch (err: any) {
      onShowToast(err?.message || 'Silme işlemi başarısız', 'error');
    }
  };

  const formatTL = (amount: number) => {
    return new Intl.NumberFormat('tr-TR', {
      style: 'currency',
      currency: 'TRY',
      maximumFractionDigits: 0,
    }).format(amount);
  };

  // Filtreleme
  const filteredItems = items.filter((item) => {
    const matchesSearch = item.modelName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      item.socketType.toLowerCase().includes(searchQuery.toLowerCase()) ||
      item.phaseType.toLowerCase().includes(searchQuery.toLowerCase());

    const matchesPower = selectedPowerFilter === 'Tümü' || item.power === selectedPowerFilter;
    return matchesSearch && matchesPower;
  });

  const activeRule = POWER_RULES[power] || POWER_RULES['22 kW'];

  return (
    <div className="space-y-6">
      {/* Başlık ve Butonlar */}
      <div className="neon-glow-card p-5 sm:p-6 rounded-2xl shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <span className="w-3 h-3 rounded-full bg-[#2ED9A0] animate-pulse"></span>
            <h2 className="text-xl sm:text-2xl font-black text-white tracking-wide">
              EWatt Şarj Cihazı Fiyat Tablosu
            </h2>
          </div>
          <p className="text-xs sm:text-sm text-gray-300 mt-1 flex flex-wrap items-center gap-2">
            <span>Tüm şarj cihazı modelleri, teknik özellikleri, son kullanıcı ve bayi fiyatları</span>
            {lastChecked && (
              <>
                <span className="text-gray-600">•</span>
                <span className="text-gray-400 font-medium">Son Güncelleme: {lastChecked}</span>
              </>
            )}
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            onClick={() => loadPrices(false)}
            disabled={isLoading}
            title="Yenile"
            className="p-2.5 rounded-xl bg-[#0e1b33] hover:bg-[#1a3158] border border-[#2D9CDB]/40 text-[#2D9CDB] cursor-pointer transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-5 h-5 ${isLoading ? 'animate-spin text-[#2ED9A0]' : ''}`} />
          </button>

          {canEdit && (
            <button
              onClick={handleOpenAddModal}
              className="flex items-center justify-center gap-2 px-5 py-2.5 bg-[#5EBE2F] hover:bg-[#4fa327] text-white font-black text-sm rounded-xl transition-all shadow-md shadow-[#5EBE2F]/20 cursor-pointer"
            >
              <Plus className="w-4 h-4 stroke-[2.5]" />
              <span>Yeni Cihaz Ekle</span>
            </button>
          )}
        </div>
      </div>

      {/* Hata Mesajı Banner'ı */}
      {error && (
        <div className="p-4 rounded-xl bg-red-950/40 border border-red-500/40 text-red-300 text-sm flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <AlertCircle className="w-5 h-5 text-red-400 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            onClick={() => loadPrices(false)}
            className="px-3 py-1 bg-red-600 hover:bg-red-500 text-white rounded-lg text-xs font-bold transition-colors cursor-pointer"
          >
            Tekrar Dene
          </button>
        </div>
      )}

      {/* Arama ve Güç Filtre Çubuğu */}
      <div className="neon-glow-card p-4 rounded-2xl shadow-lg flex flex-col sm:flex-row items-center gap-3">
        <div className="relative flex-1 w-full">
          <Search className="w-5 h-5 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Modele göre ara (Örn: WB-22E, PT-7.4E, Q-02)..."
            className="w-full pl-11 pr-4 py-2.5 bg-[#0e1b33] rounded-xl border border-slate-700 focus:outline-none focus:ring-2 focus:ring-[#2ED9A0] text-sm text-white"
          />
        </div>

        {/* Güç Filtresi: 3.5 kW -> 7.4 kW -> 22 kW */}
        <div className="flex items-center gap-1.5 w-full sm:w-auto overflow-x-auto no-scrollbar">
          <Filter className="w-4 h-4 text-gray-400 shrink-0 ml-1" />
          <span className="text-xs text-gray-400 font-bold shrink-0">Güç:</span>
          {POWER_OPTIONS.map((p) => (
            <button
              key={p}
              onClick={() => setSelectedPowerFilter(p)}
              className={`px-3 py-1.5 rounded-xl text-xs font-black whitespace-nowrap transition-colors cursor-pointer border ${
                selectedPowerFilter === p
                  ? 'bg-[#2ED9A0] text-slate-950 border-[#2ED9A0]'
                  : 'bg-[#0e1b33] hover:bg-[#1a3158] text-gray-300 border-slate-700'
              }`}
            >
              {p}
            </button>
          ))}
        </div>
      </div>

      {/* Empty State */}
      {filteredItems.length === 0 && !isLoading && (
        <div className="neon-glow-card rounded-2xl p-10 text-center">
          <div className="w-16 h-16 rounded-2xl bg-[#0e1b33] border border-[#2D9CDB]/40 text-gray-400 flex items-center justify-center mx-auto mb-3">
            <Tag className="w-8 h-8 text-[#2D9CDB]" />
          </div>
          <h3 className="text-lg font-bold text-white mb-1">
            {items.length === 0 ? 'Fiyat Tablosunda Henüz Cihaz Yok' : 'Arama kriterlerine uygun cihaz bulunamadı'}
          </h3>
          <p className="text-xs text-gray-400 max-w-md mx-auto mb-4">
            {items.length === 0
              ? 'Şarj cihazı modellerinin teknik özellikleri ve fiyatlarını listelemek için "Yeni Cihaz Ekle" butonunu kullanabilirsiniz.'
              : 'Farklı bir model adı veya güç filtresi seçerek tekrar deneyin.'}
          </p>
          {items.length === 0 && canEdit && (
            <button
              onClick={handleOpenAddModal}
              className="px-5 py-2.5 bg-[#5EBE2F] hover:bg-[#4fa327] text-white font-black text-xs rounded-xl inline-flex items-center gap-2 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>İlk Cihazı Ekle</span>
            </button>
          )}
        </div>
      )}

      {/* Desktop Table View */}
      {filteredItems.length > 0 && (
        <div className="hidden md:block neon-glow-card rounded-2xl shadow-xl overflow-hidden border border-slate-700">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#0e1b33] text-gray-300 text-xs uppercase tracking-wider font-bold border-b border-slate-700">
                <tr>
                  <th className="py-3.5 px-4">Görsel</th>
                  <th className="py-3.5 px-4">Model Adı</th>
                  <th className="py-3.5 px-4">Güç (kW)</th>
                  <th className="py-3.5 px-4">Faz & Bağlantı</th>
                  <th className="py-3.5 px-4">Kablo / Soket</th>
                  <th className="py-3.5 px-4 text-right">Son Kullanıcı Fiyatı</th>
                  <th className="py-3.5 px-4 text-right">Özel Bayi Fiyatı</th>
                  <th className="py-3.5 px-4 text-center">Stok</th>
                  {(canEdit || canRecordStock) && <th className="py-3.5 px-4 text-right">İşlemler</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {filteredItems.map((item) => {
                  const rRate = item.retailTaxRate ?? 20;
                  const rExcl = item.retailPriceExclTax ?? Math.round(item.retailPrice / (1 + rRate / 100));
                  
                  const dRate = item.dealerTaxRate ?? 20;
                  const dExcl = item.dealerPriceExclTax ?? Math.round(item.dealerPrice / (1 + dRate / 100));
                  const stockCount = Number(item.stock ?? 0);
                  const unitLabel = item.unit || 'Adet';

                  return (
                    <tr key={item.id} className="hover:bg-[#0e1b33]/60 transition-colors">
                      <td className="py-3 px-4">
                        {item.imageUrl ? (
                          <img
                            src={item.imageUrl}
                            alt={item.modelName}
                            className="w-12 h-12 rounded-lg object-contain bg-white p-1 border border-slate-700"
                            onError={(e) => {
                              (e.target as HTMLElement).style.display = 'none';
                            }}
                          />
                        ) : (
                          <div className="w-12 h-12 rounded-lg bg-[#0e1b33] border border-slate-700 flex items-center justify-center text-gray-400">
                            <Zap className="w-5 h-5 text-[#2D9CDB]" />
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-4 font-bold text-white">
                        <div>{item.modelName}</div>
                        <div className="text-[10px] text-gray-400 font-normal">
                          Son Güncelleme: {new Date(item.updatedAt).toLocaleDateString('tr-TR')}
                        </div>
                      </td>

                      <td className="py-3 px-4">
                        <span className="px-2.5 py-1 rounded-lg bg-[#0e1b33] border border-[#2D9CDB]/40 text-[#2ED9A0] font-black text-xs">
                          {item.power}
                        </span>
                      </td>

                      <td className="py-3 px-4 text-gray-300 text-xs">
                        {item.phaseType}
                      </td>

                      <td className="py-3 px-4 text-gray-300 text-xs">
                        {item.socketType}
                      </td>

                      {/* 4. KURAL: Son Kullanıcı KDV Dahil büyük, altında gri yazıyla KDV Hariç ve % KDV */}
                      <td className="py-3 px-4 text-right">
                        <div className="font-black text-emerald-400 text-base tabular-nums">
                          {formatTL(item.retailPrice)}
                        </div>
                        <div className="text-[10px] text-gray-400 font-medium tabular-nums mt-0.5">
                          (KDV Hariç: {formatTL(rExcl)}, %{rRate} KDV)
                        </div>
                      </td>

                      {/* Özel Bayi KDV Dahil büyük, altında gri yazıyla KDV Hariç ve % KDV */}
                      <td className="py-3 px-4 text-right">
                        <div className="font-black text-[#2D9CDB] text-base tabular-nums">
                          {formatTL(item.dealerPrice)}
                        </div>
                        <div className="text-[10px] text-gray-400 font-medium tabular-nums mt-0.5">
                          (KDV Hariç: {formatTL(dExcl)}, %{dRate} KDV)
                        </div>
                      </td>

                      <td className="py-3 px-4 text-center">
                        <div
                          className={`font-black text-sm tabular-nums ${
                            stockCount <= 0 ? 'text-red-400' : 'text-white'
                          }`}
                        >
                          {stockCount}
                          <span className="text-[10px] font-bold text-gray-400 ml-1">{unitLabel}</span>
                        </div>
                        <span
                          className={`inline-block mt-1 px-2 py-0.5 rounded-full text-[10px] font-black ${
                            item.stockStatus === 'Var'
                              ? 'bg-emerald-950/60 text-emerald-400 border border-emerald-500/40'
                              : item.stockStatus === 'Yok'
                              ? 'bg-red-950/60 text-red-400 border border-red-500/40'
                              : 'bg-amber-950/60 text-amber-300 border border-amber-500/40'
                          }`}
                        >
                          {item.stockStatus}
                        </span>
                      </td>

                      {(canEdit || canRecordStock) && (
                        <td className="py-3 px-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            {canRecordStock && (
                              <button
                                onClick={() => setStockModalItem(item)}
                                title="Tüketim Gir"
                                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0e1b33] hover:bg-[#1a3158] text-[#2ED9A0] border border-[#2ED9A0]/40 transition-colors text-[11px] font-bold cursor-pointer"
                              >
                                <PackageMinus className="w-4 h-4" />
                                <span>Tüketim</span>
                              </button>
                            )}
                            {canEdit && (
                              <>
                                <button
                                  onClick={() => handleOpenEditModal(item)}
                                  title="Düzenle"
                                  className="p-1.5 rounded-lg bg-[#0e1b33] hover:bg-[#1a3158] text-[#2D9CDB] border border-[#2D9CDB]/30 transition-colors cursor-pointer"
                                >
                                  <Edit2 className="w-4 h-4" />
                                </button>
                                <button
                                  onClick={() => handleDelete(item)}
                                  title="Sil"
                                  className="p-1.5 rounded-lg bg-red-950/40 hover:bg-red-900/60 text-red-400 border border-red-500/30 transition-colors cursor-pointer"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Mobile Card View */}
      {filteredItems.length > 0 && (
        <div className="md:hidden grid grid-cols-1 gap-3.5">
          {filteredItems.map((item) => {
            const rRate = item.retailTaxRate ?? 20;
            const rExcl = item.retailPriceExclTax ?? Math.round(item.retailPrice / (1 + rRate / 100));
            const dRate = item.dealerTaxRate ?? 20;
            const dExcl = item.dealerPriceExclTax ?? Math.round(item.dealerPrice / (1 + dRate / 100));
            const stockCount = Number(item.stock ?? 0);
            const unitLabel = item.unit || 'Adet';

            return (
              <div
                key={item.id}
                className="neon-glow-card rounded-2xl p-4 shadow-lg border border-slate-700 space-y-3"
              >
                <div className="flex items-start gap-3">
                  {item.imageUrl ? (
                    <img
                      src={item.imageUrl}
                      alt={item.modelName}
                      className="w-16 h-16 rounded-xl object-contain bg-white p-1.5 border border-slate-700 shrink-0"
                      onError={(e) => {
                        (e.target as HTMLElement).style.display = 'none';
                      }}
                    />
                  ) : (
                    <div className="w-16 h-16 rounded-xl bg-[#0e1b33] border border-slate-700 flex items-center justify-center text-gray-400 shrink-0">
                      <Zap className="w-7 h-7 text-[#2D9CDB]" />
                    </div>
                  )}

                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="font-black text-white text-base leading-tight break-words">
                        {item.modelName}
                      </h4>
                      <span
                        className={`inline-block px-2 py-0.5 rounded-md text-[11px] font-black shrink-0 ${
                          item.stockStatus === 'Var'
                            ? 'bg-emerald-950 text-emerald-400 border border-emerald-500/40'
                            : item.stockStatus === 'Yok'
                            ? 'bg-red-950 text-red-400 border border-red-500/40'
                            : 'bg-amber-950 text-amber-300 border border-amber-500/40'
                        }`}
                      >
                        {item.stockStatus}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 mt-2">
                      <span className="px-2 py-0.5 rounded bg-[#0e1b33] border border-[#2D9CDB]/40 text-[#2ED9A0] font-black text-xs">
                        {item.power}
                      </span>
                      <span className="text-[11px] text-gray-300">
                        {item.phaseType}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="text-xs text-gray-400 border-t border-slate-800 pt-2 flex items-center justify-between">
                  <span>Kablo / Soket:</span>
                  <span className="font-semibold text-gray-200">{item.socketType}</span>
                </div>

                <div className="text-xs text-gray-400 flex items-center justify-between">
                  <span>Stok Adedi:</span>
                  <span
                    className={`font-black tabular-nums ${
                      stockCount <= 0 ? 'text-red-400' : 'text-white'
                    }`}
                  >
                    {stockCount} {unitLabel}
                  </span>
                </div>

                {/* 4. KURAL: Fiyat Kutuları (Büyük KDV Dahil, altında gri KDV Hariç) */}
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div className="bg-[#0e1b33] p-2.5 rounded-xl border border-slate-800 text-left">
                    <span className="text-[10px] text-gray-400 font-bold uppercase block">
                      Son Kullanıcı
                    </span>
                    <span className="text-base font-black text-emerald-400 tabular-nums block">
                      {formatTL(item.retailPrice)}
                    </span>
                    <span className="text-[10px] text-gray-400 font-medium tabular-nums block mt-0.5">
                      (KDV Hariç: {formatTL(rExcl)}, %{rRate} KDV)
                    </span>
                  </div>

                  <div className="bg-[#0e1b33] p-2.5 rounded-xl border border-slate-800 text-left">
                    <span className="text-[10px] text-gray-400 font-bold uppercase block">
                      Özel Bayi
                    </span>
                    <span className="text-base font-black text-[#2D9CDB] tabular-nums block">
                      {formatTL(item.dealerPrice)}
                    </span>
                    <span className="text-[10px] text-gray-400 font-medium tabular-nums block mt-0.5">
                      (KDV Hariç: {formatTL(dExcl)}, %{dRate} KDV)
                    </span>
                  </div>
                </div>

                {(canEdit || canRecordStock) && (
                  <div className="flex items-center justify-end gap-2 pt-1 border-t border-slate-800/80">
                    {canRecordStock && (
                      <button
                        onClick={() => setStockModalItem(item)}
                        className="flex-1 py-1.5 rounded-xl bg-[#0e1b33] hover:bg-[#1a3158] text-[#2ED9A0] border border-[#2ED9A0]/40 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <PackageMinus className="w-3.5 h-3.5" />
                        <span>Tüketim Gir</span>
                      </button>
                    )}
                    {canEdit && (
                      <>
                        <button
                          onClick={() => handleOpenEditModal(item)}
                          className="flex-1 py-1.5 rounded-xl bg-[#0e1b33] hover:bg-[#1a3158] text-[#2D9CDB] border border-[#2D9CDB]/40 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                          <span>Düzenle</span>
                        </button>
                        <button
                          onClick={() => handleDelete(item)}
                          className="px-3 py-1.5 rounded-xl bg-red-950/40 hover:bg-red-900/60 text-red-400 border border-red-500/40 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Sil</span>
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Modal: Yeni Cihaz Ekle / Düzenle */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 overflow-y-auto">
          <div className="relative w-full max-w-xl bg-[#13233F] rounded-2xl border border-[#2D9CDB]/50 shadow-2xl p-5 sm:p-6 my-8 text-left text-slate-100">
            <div className="flex items-center justify-between pb-3 border-b border-slate-700">
              <h3 className="text-lg font-black text-white flex items-center gap-2">
                <Tag className="w-5 h-5 text-[#2ED9A0]" />
                <span>{editingItem ? 'Cihaz Fiyatını Düzenle' : 'Yeni Şarj Cihazı Ekle'}</span>
              </h3>
              <button
                onClick={() => setIsModalOpen(false)}
                className="p-1 rounded-lg text-gray-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {formError && (
              <div className="p-3 my-3 rounded-xl bg-red-950/60 border border-red-500/40 text-red-300 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <form onSubmit={handleSave} className="space-y-4 mt-4">
              <div>
                <label className="block text-xs font-bold text-gray-300 mb-1">
                  Model Adı <span className="text-red-400">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={modelName}
                  onChange={(e) => setModelName(e.target.value)}
                  placeholder="Örn: WB-22E Smart Wallbox veya PT-7.4E Portatif"
                  className="w-full px-3.5 py-2.5 bg-[#0e1b33] rounded-xl border border-slate-700 text-sm text-white focus:outline-none focus:ring-2 focus:ring-[#2ED9A0]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-300 mb-1">
                  Cihaz Görseli URL (İsteğe Bağlı)
                </label>
                <input
                  type="url"
                  value={imageUrl}
                  onChange={(e) => setImageUrl(e.target.value)}
                  placeholder="https://.../wallbox.jpg"
                  className="w-full px-3.5 py-2.5 bg-[#0e1b33] rounded-xl border border-slate-700 text-sm text-white focus:outline-none focus:ring-2 focus:ring-[#2ED9A0]"
                />
              </div>

              {/* 2. & 3. GÜÇ SEÇİMİ VE OTOMATİK EŞLEŞEN FAZ/KABLO */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-gray-300 mb-1">
                    Güç (kW) <span className="text-[#2ED9A0] font-black">• Seçiniz</span>
                  </label>
                  <select
                    value={power}
                    onChange={(e) => applyPowerRules(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-[#0e1b33] rounded-xl border border-[#2D9CDB]/50 text-sm font-black text-[#2ED9A0] focus:outline-none focus:ring-2 focus:ring-[#2ED9A0]"
                  >
                    <option value="3.5 kW">3.5 kW</option>
                    <option value="7.4 kW">7.4 kW</option>
                    <option value="22 kW">22 kW</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-300 mb-1">
                    Faz / Bağlantı Tipi <span className="text-gray-400 text-[11px] font-normal">(Otomatik & Kilitli)</span>
                  </label>
                  <input
                    type="text"
                    disabled
                    value={phaseType}
                    className="w-full px-3.5 py-2.5 bg-[#0a1426] rounded-xl border border-slate-700 text-sm font-semibold text-gray-300 cursor-not-allowed opacity-90"
                  />
                </div>
              </div>

              {/* Kablo / Soket Seçimi ve Bilgi Notu */}
              <div>
                <label className="block text-xs font-bold text-gray-300 mb-1">
                  Kablo / Soket Tipi
                </label>
                <select
                  value={socketType}
                  onChange={(e) => setSocketType(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-[#0e1b33] rounded-xl border border-slate-700 text-sm text-white focus:outline-none focus:ring-2 focus:ring-[#2ED9A0]"
                >
                  {activeRule.cableOptions.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>

                {/* Bilgi Notu ve Uygun Modeller İpucu */}
                <div className="mt-2 p-2.5 rounded-xl bg-[#0e1b33]/90 border border-[#2D9CDB]/30 text-xs text-gray-300 flex items-start gap-2">
                  <Info className="w-4 h-4 text-[#2ED9A0] shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <div><span className="font-bold text-white">Özellik:</span> {activeRule.note}</div>
                    <div className="text-[11px] text-gray-400">
                      <span className="font-semibold text-[#2D9CDB]">Uygun Modeller:</span> {activeRule.modelsHint}
                    </div>
                  </div>
                </div>
              </div>

              {/* Stok alanları (device_prices: category, stock, unit) */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-gray-300 mb-1">
                    Kategori
                  </label>
                  <input
                    type="text"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    placeholder="Örn: Wallbox"
                    className="w-full px-3.5 py-2.5 bg-[#0e1b33] rounded-xl border border-slate-700 text-sm text-white focus:outline-none focus:ring-2 focus:ring-[#2ED9A0]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-300 mb-1">
                    Stok Adedi
                  </label>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    step={1}
                    value={stockQty}
                    onChange={(e) => setStockQty(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-[#0e1b33] rounded-xl border border-slate-700 text-sm font-bold text-white tabular-nums focus:outline-none focus:ring-2 focus:ring-[#2ED9A0]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-300 mb-1">
                    Birim
                  </label>
                  <select
                    value={unit}
                    onChange={(e) => setUnit(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-[#0e1b33] rounded-xl border border-slate-700 text-sm text-white focus:outline-none focus:ring-2 focus:ring-[#2ED9A0]"
                  >
                    {UNIT_OPTIONS.map((u) => (
                      <option key={u} value={u}>{u}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-300 mb-1">
                  Stok Durumu
                </label>
                <select
                  value={stockStatus}
                  onChange={(e) => setStockStatus(e.target.value as DeviceStockStatus)}
                  className="w-full px-3.5 py-2.5 bg-[#0e1b33] rounded-xl border border-slate-700 text-sm text-white focus:outline-none focus:ring-2 focus:ring-[#2ED9A0]"
                >
                  {STOCK_OPTIONS.map((st) => (
                    <option key={st} value={st}>{st}</option>
                  ))}
                </select>
              </div>

              {/* 4. FİYAT - KDV AYRI OLSUN (SON KULLANICI & ÖZEL BAYİ) */}
              
              {/* Son Kullanıcı Fiyat Kutusu (3 kutu: Hariç, KDV %, Dahil) */}
              <div className="p-3.5 rounded-xl bg-[#0e1b33]/70 border border-emerald-500/30 space-y-2.5">
                <div className="flex items-center justify-between text-xs font-bold text-emerald-400">
                  <span className="flex items-center gap-1.5">
                    <Calculator className="w-4 h-4" />
                    <span>Son Kullanıcı Satış Fiyatı</span>
                  </span>
                  <span className="text-[11px] text-gray-400 font-normal">İki yönlü otomatik hesaplanır</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-gray-300 mb-1">
                      KDV Hariç (TL)
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={retailExcl}
                      onChange={(e) => handleRetailExclChange(e.target.value)}
                      placeholder="Örn: 27083"
                      className="w-full px-3 py-2 bg-[#0a1426] rounded-xl border border-slate-700 text-sm text-white focus:outline-none focus:ring-2 focus:ring-[#2ED9A0] tabular-nums"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-gray-300 mb-1">
                      KDV Oranı (%)
                    </label>
                    <select
                      value={retailVat}
                      onChange={(e) => handleRetailVatChange(Number(e.target.value))}
                      className="w-full px-3 py-2 bg-[#0a1426] rounded-xl border border-slate-700 text-sm text-white focus:outline-none focus:ring-2 focus:ring-[#2ED9A0]"
                    >
                      <option value={20}>%20 (Standart)</option>
                      <option value={10}>%10</option>
                      <option value={1}>%1</option>
                      <option value={0}>%0 (Muaf)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-emerald-300 mb-1">
                      KDV Dahil (TL)
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={retailIncl}
                      onChange={(e) => handleRetailInclChange(e.target.value)}
                      placeholder="Örn: 32500"
                      className="w-full px-3 py-2 bg-[#0a1426] rounded-xl border border-emerald-500/50 text-sm font-bold text-emerald-300 focus:outline-none focus:ring-2 focus:ring-emerald-400 tabular-nums"
                    />
                  </div>
                </div>
              </div>

              {/* Özel Bayi Fiyat Kutusu (3 kutu: Hariç, KDV %, Dahil) */}
              <div className="p-3.5 rounded-xl bg-[#0e1b33]/70 border border-[#2D9CDB]/30 space-y-2.5">
                <div className="flex items-center justify-between text-xs font-bold text-[#2D9CDB]">
                  <span className="flex items-center gap-1.5">
                    <Calculator className="w-4 h-4" />
                    <span>Özel Bayi Satış Fiyatı</span>
                  </span>
                  <span className="text-[11px] text-gray-400 font-normal">İki yönlü otomatik hesaplanır</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-gray-300 mb-1">
                      KDV Hariç (TL)
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={dealerExcl}
                      onChange={(e) => handleDealerExclChange(e.target.value)}
                      placeholder="Örn: 20667"
                      className="w-full px-3 py-2 bg-[#0a1426] rounded-xl border border-slate-700 text-sm text-white focus:outline-none focus:ring-2 focus:ring-[#2D9CDB] tabular-nums"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-gray-300 mb-1">
                      KDV Oranı (%)
                    </label>
                    <select
                      value={dealerVat}
                      onChange={(e) => handleDealerVatChange(Number(e.target.value))}
                      className="w-full px-3 py-2 bg-[#0a1426] rounded-xl border border-slate-700 text-sm text-white focus:outline-none focus:ring-2 focus:ring-[#2D9CDB]"
                    >
                      <option value={20}>%20 (Standart)</option>
                      <option value={10}>%10</option>
                      <option value={1}>%1</option>
                      <option value={0}>%0 (Muaf)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-[#2D9CDB] mb-1">
                      KDV Dahil (TL)
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={dealerIncl}
                      onChange={(e) => handleDealerInclChange(e.target.value)}
                      placeholder="Örn: 24800"
                      className="w-full px-3 py-2 bg-[#0a1426] rounded-xl border border-[#2D9CDB]/50 text-sm font-bold text-[#2D9CDB] focus:outline-none focus:ring-2 focus:ring-[#2D9CDB] tabular-nums"
                    />
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-700">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-[#0e1b33] hover:bg-[#1a3158] text-gray-300 text-xs font-bold transition-colors cursor-pointer"
                >
                  İptal
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-5 py-2 rounded-xl bg-[#5EBE2F] hover:bg-[#4fa327] text-white text-xs font-black transition-colors cursor-pointer disabled:opacity-50"
                >
                  {isSaving ? 'Kaydediliyor...' : editingItem ? 'Değişiklikleri Kaydet' : 'Cihazı Ekle'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Tüketim / Stok Hareketi Modalı */}
      <StockMovementModal
        isOpen={!!stockModalItem}
        item={stockModalItem}
        currentUser={currentUser}
        onClose={() => setStockModalItem(null)}
        onSaved={() => loadPrices(true)}
        onShowToast={onShowToast}
      />
    </div>
  );
};
