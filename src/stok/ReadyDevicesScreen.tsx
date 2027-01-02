import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Boxes,
  CheckCircle2,
  Factory,
  FileDown,
  PackageOpen,
  Plus,
  Printer,
  RefreshCw,
  Trash2,
  Truck,
  Warehouse,
  Wrench,
  X,
} from 'lucide-react';
import { AppUser } from '../types';
import { isStokAdminUser } from './permissions';
import { notifyApp } from '../lib/appNotifications';
import {
  BulkDeviceExitResult,
  BulkProductionResult,
  PartSaleResult,
  StokCihaz,
  StokHareket,
  StokKoliTipi,
  StokModel,
  StokPart,
} from './types';
import {
  BomRow,
  correctReadyDevice,
  findDeviceBySerial,
  generateReadyDeviceSerials,
  readyDeviceBulkOutput,
  sellParts,
  saveFisImzalar,
  serialAssignAndExit,
} from './stokApi';
import { BEKLEYEN_MUSTERI_ADI, isBekleyenMusteriAdi } from './musteriAdiBekleniyor';
import {
  BekleyenMusteriRozeti,
  MusteriAdiGirModal,
  MusteriAdiSonradanCheckbox,
} from './BekleyenMusteriAdiUi';
import { parcaSecimEtiketi } from './parcaKodu';
import { normalizeSerialText } from '../utils/serialNormalize';
import { FisData, printFis } from './fisYazdir';
import type { FisImzaBelgeTuru, FisImzaVerisi } from './fisImza';
import { SignatureCaptureSheet } from './SignatureCaptureSheet';
import { printDeviceLabels60x40, printSmallDeviceLabels } from './Barcode128';
import type { PrintableDevice } from './Barcode128';
import { downloadEwattLabelPdf, downloadEwattLabelPng } from './ewattLabel';
import { ImagePreviewLightbox } from './imageUpload';
import { ProductionEntryPanel } from './ProductionScreen';
import type { ProductionLabelInfo } from './ProductionScreen';
import {
  Badge,
  btnGhost,
  btnPrimary,
  btnSecondary,
  cardCls,
  EmptyState,
  Field,
  formatDate,
  formatDateTime,
  inputCls,
  Modal,
  StatCard,
} from './ui';

interface Props {
  models: StokModel[];
  parts: StokPart[];
  bom: BomRow[];
  boxTypes: StokKoliTipi[];
  devices: StokCihaz[];
  movements: StokHareket[];
  currentUser: AppUser;
  onReload: () => Promise<void> | void;
  onShowToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

/** Hazır cihaz düzeltme sebepleri. */
const CORRECTION_REASONS = ['Kayıp', 'Hurda', 'Sayım farkı', 'Hatalı kayıt', 'Diğer'];

/** Parça çıkışındaki tek satır. */
interface PartSaleRow {
  key: number;
  partId: string;
  miktar: string;
}

/** Yazdırma/PDF isteği; imza tamamlanana kadar printFis çağrılmaz. */
interface ImzaHedefi {
  tur: FisImzaBelgeTuru;
  islemId: string;
  fis: FisData;
  pdf: boolean;
}

/** Fiş üzerindeki imza alanlarını sheet'in başlangıç değerine çevirir. */
function fisToImzaVerisi(fis: FisData | null | undefined): FisImzaVerisi | null {
  if (!fis?.editorSignatureBase64 && !fis?.receiverSignatureBase64) return null;
  return {
    editorSignatureBase64: fis.editorSignatureBase64 || '',
    receiverSignatureBase64: fis.receiverSignatureBase64 || '',
    signedAt: fis.signedAt || '',
    signedByName: fis.signedByName || '',
  };
}

/** Yerel saat diliminde bugünün YYYY-MM-DD değeri. */
function todayISO(): string {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

export const ReadyDevicesScreen: React.FC<Props> = ({
  models,
  parts,
  bom,
  boxTypes,
  devices,
  movements,
  currentUser,
  onReload,
  onShowToast,
}) => {
  const isStokAdmin = isStokAdminUser(currentUser);
  const [exitOpen, setExitOpen] = useState(false);
  const [productionOpen, setProductionOpen] = useState(false);
  /** Üretim sonucu kutusu; sekme geçişi ve sayfa yenilemesinde kalması için sessionStorage ile senkronize tutulur. */
  const PRODUCTION_RESULT_STORAGE_KEY = 'ewatt_ready_devices_production_result';

  const [productionResult, setProductionResult] = useState<BulkProductionResult | null>(() => {
    try {
      const raw = sessionStorage.getItem(PRODUCTION_RESULT_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as BulkProductionResult) : null;
    } catch {
      return null;
    }
  });

  useEffect(() => {
    if (productionResult) {
      sessionStorage.setItem(PRODUCTION_RESULT_STORAGE_KEY, JSON.stringify(productionResult));
    } else {
      sessionStorage.removeItem(PRODUCTION_RESULT_STORAGE_KEY);
    }
  }, [productionResult, PRODUCTION_RESULT_STORAGE_KEY]);

  /** Üretim kaydından etiketlere taşınan model ve üretim tarihi. */
  const [productionLabelInfo, setProductionLabelInfo] = useState<ProductionLabelInfo | null>(null);

  const [seriTakip, setSeriTakip] = useState(true);
  /** Cihaz çıkışında büyük ve küçük etiket basımı varsayılan olarak kapalıdır. */
  const [printLabels, setPrintLabels] = useState(false);
  const [printSmallLabels, setPrintSmallLabels] = useState(false);
  const [presetModelId, setPresetModelId] = useState<string | null>(null);
  const [modelId, setModelId] = useState('');
  const [adet, setAdet] = useState('1');
  const [selectedSerials, setSelectedSerials] = useState<StokCihaz[]>([]);
  const [extraDevices, setExtraDevices] = useState<StokCihaz[]>([]);
  /** Çıkış öncesi üretilen seriler; listelerde "Yeni" rozetiyle gösterilir. */
  const [generatedSerials, setGeneratedSerials] = useState<string[]>([]);
  const [generatingSerials, setGeneratingSerials] = useState(false);
  const [seriInput, setSeriInput] = useState('');
  const [musteriAdi, setMusteriAdi] = useState('');
  const [musteriBekleniyor, setMusteriBekleniyor] = useState(false);
  const [notMetni, setNotMetni] = useState('');
  /** İşlemi yapan oturum kullanıcısının adı (ad soyad, yoksa e-posta). */
  const currentUserLabel = () => currentUser.fullName || currentUser.email || '';
  /** Cihaz çıkışında teslim eden; parça çıkışındaki gibi oturum kullanıcısıyla başlar. */
  const defaultTeslimEden = currentUserLabel;
  const [teslimEden, setTeslimEden] = useState(defaultTeslimEden);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<BulkDeviceExitResult | null>(null);
  const [lastFis, setLastFis] = useState<FisData | null>(null);
  const [resultModel, setResultModel] = useState('');

  // Hazır cihaz düzeltmesi (kayıp / hurda / sayım farkı).
  const [correctionOpen, setCorrectionOpen] = useState(false);
  const [corrModelId, setCorrModelId] = useState('');
  const [corrSeri, setCorrSeri] = useState('');
  const [corrAdet, setCorrAdet] = useState('1');
  const [corrSebep, setCorrSebep] = useState('');
  const [corrAciklama, setCorrAciklama] = useState('');
  const [corrConfirming, setCorrConfirming] = useState(false);
  const [corrSaving, setCorrSaving] = useState(false);

  // Parça çıkışı (müşteriye parça çıkışı; cihaz sayacına dokunmaz).
  const saleRowKey = useRef(1);
  const nextSaleRowKey = () => saleRowKey.current++;
  const [saleOpen, setSaleOpen] = useState(false);
  const [saleMusteri, setSaleMusteri] = useState('');
  const [saleMusteriBekleniyor, setSaleMusteriBekleniyor] = useState(false);
  const [saleTeslimEden, setSaleTeslimEden] = useState('');
  const [saleNot, setSaleNot] = useState('');
  const [saleRows, setSaleRows] = useState<PartSaleRow[]>([]);
  const [saleConfirming, setSaleConfirming] = useState(false);
  const [saleSaving, setSaleSaving] = useState(false);
  const [saleResult, setSaleResult] = useState<PartSaleResult | null>(null);
  const [saleFis, setSaleFis] = useState<FisData | null>(null);
  const [imzaHedefi, setImzaHedefi] = useState<ImzaHedefi | null>(null);
  const [musteriGirHedefi, setMusteriGirHedefi] = useState<{
    islemId: string;
    faturaNo: string | null;
    mevcutAd: string | null;
    tur: 'sale' | 'exit';
  } | null>(null);
  const [previewImg, setPreviewImg] = useState<{ src: string; title: string } | null>(null);

  /** "Müşteri adı sonradan girilecek" seçimi: alanı yer tutucuyla doldurur. */
  const setBekleniyorSecimi = (
    checked: boolean,
    setChecked: (value: boolean) => void,
    setAd: (value: string) => void,
    mevcutAd: string
  ) => {
    setChecked(checked);
    if (checked) setAd(BEKLEYEN_MUSTERI_ADI);
    else if (isBekleyenMusteriAdi(mevcutAd)) setAd('');
  };

  const parsedAdet = Number(adet);
  const deviceCount = Number.isInteger(parsedAdet) && parsedAdet >= 1 ? parsedAdet : 1;

  const modelById = useMemo(() => new Map(models.map((model) => [model.id, model])), [models]);

  const partById = useMemo(() => new Map(parts.map((part) => [part.id, part])), [parts]);

  /**
   * Parça çıkışında listelenecek parçalar: aktif parçalar, koli tipi hariç.
   * Koli tipi parçalar stok_koli_tipleri.part_id üzerinden de ayıklanır.
   */
  const saleParts = useMemo(() => {
    const boxPartIds = new Set(boxTypes.map((box) => box.part_id));
    return parts
      .filter((part) => part.aktif && part.tur !== 'koli' && !boxPartIds.has(part.id))
      .sort((a, b) => a.ad.localeCompare(b.ad, 'tr'));
  }, [parts, boxTypes]);

  const readyDevices = useMemo(
    () => devices.filter((device) => device.durum === 'hazir_stok'),
    [devices]
  );

  const serialOptions = useMemo(() => {
    const map = new Map<string, StokCihaz>();
    for (const device of readyDevices) map.set(device.id, device);
    for (const device of extraDevices) map.set(device.id, device);
    // Model kartından açıldıysa yalnızca o modelin hazır serileri listelenir.
    return Array.from(map.values())
      .filter((device) => !presetModelId || device.model_id === presetModelId)
      .sort((a, b) => a.seri_no.localeCompare(b.seri_no, 'tr'));
  }, [readyDevices, extraDevices, presetModelId]);

  // Seri seçildiğinde model otomatik gelir; bu yüzden tüm hazır seriler listelenir.
  const correctionSerials = useMemo(
    () => [...readyDevices].sort((a, b) => a.seri_no.localeCompare(b.seri_no, 'tr')),
    [readyDevices]
  );

  /**
   * Seri takipli hazır adet tek kaynaktan hesaplanır:
   * stok_cihazlar içinde durumu 'hazir_stok' olan kayıtların sayısı.
   */
  const serialCountByModel = useMemo(() => {
    const map = new Map<string, number>();
    for (const device of readyDevices) {
      map.set(device.model_id, (map.get(device.model_id) || 0) + 1);
    }
    return map;
  }, [readyDevices]);

  const lastMovementByModel = useMemo(() => {
    const map = new Map<string, string>();
    for (const movement of movements) {
      if (!movement.model_id) continue;
      const previous = map.get(movement.model_id);
      if (!previous || new Date(movement.created_at).getTime() > new Date(previous).getTime()) {
        map.set(movement.model_id, movement.created_at);
      }
    }
    return map;
  }, [movements]);

  const totalHazir = useMemo(
    () =>
      models.reduce((sum, model) => sum + (serialCountByModel.get(model.id) || 0), 0),
    [models, serialCountByModel]
  );

  const selectedModelIds = useMemo(
    () => Array.from(new Set(selectedSerials.map((device) => device.model_id))),
    [selectedSerials]
  );
  const mixedModels = selectedModelIds.length > 1;

  const activeModelId = seriTakip ? selectedModelIds[0] || '' : modelId;
  const activeModel = modelById.get(activeModelId) || null;

  const serialCountMismatch = seriTakip && selectedSerials.length !== deviceCount;

  // Seri atanmamış hazır cihaz farkı: sayaç (hazir_stok) - hazır seri kaydı sayısı.
  // Model kartından açılışta preset, aksi halde ilk seçilen seri modeli belirler.
  const targetModelId = seriTakip ? selectedModelIds[0] || presetModelId || modelId : '';
  const targetModel = modelById.get(targetModelId) || null;
  const unassignedCount = targetModel
    ? Math.max(0, targetModel.hazir_stok - (serialCountByModel.get(targetModel.id) || 0))
    : 0;
  /** Seçilen modelde seri atanmamış cihaz varsa seri üretme seçeneği görünür. */
  const canGenerateSerials =
    seriTakip &&
    !!targetModel &&
    unassignedCount > 0 &&
    !mixedModels &&
    selectedSerials.every(
      (device) => device.durum === 'hazir_stok' && device.model_id === targetModel.id
    );
  const isNewSerial = (seriNo: string) => generatedSerials.includes(seriNo);

  const resetForm = () => {
    setAdet('1');
    setMusteriAdi('');
    setMusteriBekleniyor(false);
    setNotMetni('');
    setTeslimEden(defaultTeslimEden());
    setSeriInput('');
    setSelectedSerials([]);
    setExtraDevices([]);
    setGeneratedSerials([]);
    setPrintLabels(false);
    setPrintSmallLabels(false);
  };

  const resetCorrectionForm = () => {
    setCorrSeri('');
    setCorrAdet('1');
    setCorrSebep('');
    setCorrAciklama('');
    setCorrConfirming(false);
  };

  const openCorrection = () => {
    setCorrectionOpen(true);
    setCorrModelId(models[0]?.id || '');
    setCorrSaving(false);
    resetCorrectionForm();
  };

  const handleCorrModelChange = (value: string) => {
    setCorrModelId(value);
    setCorrSeri('');
  };

  const handleCorrSerialChange = (value: string) => {
    setCorrSeri(value);
    const device = readyDevices.find((item) => item.seri_no === value);
    if (device) {
      setCorrModelId(device.model_id);
      setCorrAdet('1');
    }
  };

  const handleCorrectionSubmit = () => {
    const adetValue = corrSeri ? 1 : Number(corrAdet);

    if (!corrSeri && (!Number.isInteger(adetValue) || adetValue < 1)) {
      onShowToast('Adet en az 1 olmalıdır.', 'error');
      return;
    }
    if (!corrModelId) {
      onShowToast('Model seçimi zorunludur.', 'error');
      return;
    }
    if (!corrSebep) {
      onShowToast('Düzeltme sebebi zorunludur.', 'error');
      return;
    }
    if (corrSebep === 'Diğer' && !corrAciklama.trim()) {
      onShowToast('Sebep "Diğer" seçildiğinde açıklama zorunludur.', 'error');
      return;
    }
    if (corrSeri) {
      const device = readyDevices.find((item) => item.seri_no === corrSeri);
      if (!device) {
        onShowToast('Seçilen seri no bulunamadı.', 'error');
        return;
      }
      if (device.durum !== 'hazir_stok') {
        onShowToast('Bu seri hazır stokta değil.', 'error');
        return;
      }
    }

    setCorrConfirming(true);
  };

  const runCorrection = async () => {
    const adetValue = corrSeri ? 1 : Number(corrAdet);

    setCorrSaving(true);
    try {
      const saved = await correctReadyDevice({
        modelId: corrSeri ? null : corrModelId,
        seriNo: corrSeri || null,
        adet: adetValue,
        sebep: corrSebep,
        aciklama: corrAciklama,
      });

      notifyApp({
        type: 'correction',
        title: 'Hazır cihaz düzeltmesi',
        body: `${saved.adet} adet • ${saved.sebep}`,
        actor: currentUser.fullName || currentUser.email,
      });
      onShowToast(`${saved.adet} adet hazır cihaz düzeltildi (${saved.sebep}).`, 'success');

      setCorrectionOpen(false);
      resetCorrectionForm();
      await onReload();
    } catch (err: any) {
      onShowToast(err?.message || 'Hazır cihaz düzeltmesi kaydedilemedi.', 'error');
    } finally {
      setCorrSaving(false);
    }
  };

  const saleDefaultTeslimEden = currentUserLabel;

  const saleFilledRows = saleRows.filter((row) => row.partId);
  const saleTotalAdet = saleFilledRows.reduce((sum, row) => {
    const value = Number(row.miktar);
    return sum + (Number.isInteger(value) && value > 0 ? value : 0);
  }, 0);
  const saleSummary = `${saleFilledRows.length} kalem, toplam ${saleTotalAdet} adet, müşteri: ${
    saleMusteri.trim() || '—'
  }.`;

  const saleRowError = (row: PartSaleRow): string | null => {
    if (!row.partId) return null;
    const part = partById.get(row.partId);
    if (!part) return 'Parça bulunamadı.';
    const miktar = Number(row.miktar);
    if (!Number.isInteger(miktar) || miktar < 1) return 'Miktar en az 1 olmalıdır.';
    if (miktar > part.stok) return `Stok yetersiz: ${part.ad}`;
    return null;
  };

  const resetSaleForm = () => {
    setSaleMusteri('');
    setSaleMusteriBekleniyor(false);
    setSaleTeslimEden(saleDefaultTeslimEden());
    setSaleNot('');
    setSaleRows([{ key: nextSaleRowKey(), partId: '', miktar: '1' }]);
    setSaleConfirming(false);
  };

  const openSale = () => {
    setSaleOpen(true);
    setSaleResult(null);
    setSaleFis(null);
    setSaleSaving(false);
    resetSaleForm();
  };

  const startNewSale = () => {
    setSaleResult(null);
    setSaleFis(null);
    resetSaleForm();
  };

  const addSaleRow = () => {
    setSaleRows((prev) => [...prev, { key: nextSaleRowKey(), partId: '', miktar: '1' }]);
  };

  const updateSaleRow = (key: number, patch: Partial<Omit<PartSaleRow, 'key'>>) => {
    setSaleRows((prev) => prev.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  };

  const removeSaleRow = (key: number) => {
    setSaleRows((prev) => prev.filter((row) => row.key !== key));
  };

  /** Yazdır / PDF butonları doğrudan printFis çağırmaz; önce imza alınır. */
  const imzaIste = (
    fis: FisData | null,
    tur: FisImzaBelgeTuru,
    islemId: string,
    pdf: boolean,
    eksikMigrationMesaji: string
  ) => {
    if (!fis) return;
    if (!fis.fisNo) {
      onShowToast(eksikMigrationMesaji, 'error');
      return;
    }
    if (pdf) onShowToast("Açılan pencerede Hedef olarak 'PDF olarak kaydet' seçin.", 'info');
    setImzaHedefi({ tur, islemId, fis, pdf });
  };

  const handleImzaOnay = async (veri: FisImzaVerisi) => {
    const hedef = imzaHedefi;
    if (!hedef) return;

    try {
      // Kayıt başarısız olursa PDF üretilmez; sheet açık kalır ve hata gösterilir.
      await saveFisImzalar(hedef.tur, hedef.islemId, veri);
    } catch (error) {
      onShowToast(error instanceof Error ? error.message : 'İmzalar kaydedilemedi.', 'error');
      throw error;
    }

    const imzaliFis: FisData = {
      ...hedef.fis,
      editorSignatureBase64: veri.editorSignatureBase64,
      receiverSignatureBase64: veri.receiverSignatureBase64,
      signedAt: veri.signedAt,
      signedByName: veri.signedByName,
    };

    if (hedef.tur === 'parca_cikis') setSaleFis(imzaliFis);
    else setLastFis(imzaliFis);
    setImzaHedefi(null);

    const ok = printFis(imzaliFis);
    if (!ok) {
      onShowToast('Yazdırma penceresi engellendi. Popup iznini kontrol edin.', 'error');
    }
  };

  /** Çıkış sonrası "Müşteri Adı Gir" ile güncellenen adı açık fiş önizlemesine yansıtır. */
  const handleMusteriGirSaved = async (yeniAd: string) => {
    if (musteriGirHedefi?.tur === 'sale') {
      setSaleFis((prev) => (prev ? { ...prev, musteriAdi: yeniAd } : prev));
    } else {
      setLastFis((prev) => (prev ? { ...prev, musteriAdi: yeniAd } : prev));
    }
    onShowToast(`Müşteri adı "${yeniAd}" olarak güncellendi.`, 'success');
    await onReload();
  };

  const handleSaleSubmit = () => {
    if (!saleMusteri.trim()) {
      onShowToast('Parça çıkışında müşteri adı zorunludur.', 'error');
      return;
    }
    if (!saleTeslimEden.trim()) {
      onShowToast('Parça çıkışında teslim eden zorunludur.', 'error');
      return;
    }

    // Boş satırlar yok sayılır; miktarı değiştirilmiş ama parçası seçilmemiş satır hata verir.
    const rows = saleRows.filter((row) => row.partId || row.miktar.trim() !== '1');
    if (rows.length === 0) {
      onShowToast('En az bir çıkış kalemi ekleyin.', 'error');
      return;
    }
    if (rows.some((row) => !row.partId)) {
      onShowToast('Tüm satırlarda parça seçilmelidir.', 'error');
      return;
    }

    const partIds = rows.map((row) => row.partId);
    if (new Set(partIds).size !== partIds.length) {
      onShowToast('Aynı parça birden fazla satırda yer alamaz.', 'error');
      return;
    }

    for (const row of rows) {
      const part = partById.get(row.partId);
      const miktar = Number(row.miktar);
      if (!part) {
        onShowToast('Seçilen parça bulunamadı.', 'error');
        return;
      }
      if (!Number.isInteger(miktar) || miktar < 1) {
        onShowToast(`${part.ad} için miktar en az 1 olmalıdır.`, 'error');
        return;
      }
      if (miktar > part.stok) {
        onShowToast(`Stok yetersiz: ${part.ad}`, 'error');
        return;
      }
    }

    setSaleConfirming(true);
  };

  const runSale = async () => {
    const rows = saleRows.filter((row) => row.partId);

    setSaleSaving(true);
    try {
      const saved = await sellParts({
        musteriAdi: saleMusteri,
        teslimEden: saleTeslimEden,
        notMetni: saleNot,
        olusturan: currentUserLabel(),
        kalemler: rows.map((row) => ({ part_id: row.partId, miktar: Number(row.miktar) })),
      });

      notifyApp({
        type: 'stock',
        title: 'Parça çıkışı',
        body: `${saleMusteri.trim()} • ${saved.toplam_adet} adet`,
        actor: currentUser.fullName || currentUser.email,
      });

      setSaleResult(saved);
      setSaleFis({
        fisNo: saved.fatura_no || '',
        tarih: todayISO(),
        musteriAdi: saleMusteri.trim(),
        notMetni: saleNot,
        olusturan: currentUser.fullName || currentUser.email,
        teslimEden: saleTeslimEden.trim(),
        fisTuru: 'Parça Çıkışı',
        showDeviceColumns: false,
        items: rows.map((row) => {
          const part = partById.get(row.partId);
          return {
            ad: part?.ad || 'Parça',
            miktar: Number(row.miktar),
            kod: part?.kod || null,
            birim: part?.birim || 'Adet',
          };
        }),
      });

      onShowToast(
        `${saved.toplam_adet} adet parça çıkışı kaydedildi. Fiş no: ${saved.fatura_no || '—'}`,
        'success'
      );

      await onReload();
    } catch (err: any) {
      onShowToast(err?.message || 'Parça çıkışı kaydedilemedi.', 'error');
    } finally {
      setSaleSaving(false);
    }
  };

  const openOutput = (presetModelId?: string) => {
    const hasSerial = readyDevices.some(
      (device) => !presetModelId || device.model_id === presetModelId
    );
    // Seri kaydı olmayan ama sayaçta hazır adet olan modelde de seri üretme
    // seçeneğinin görünmesi için seri takibini açık bırakıyoruz.
    const presetFark = presetModelId
      ? Math.max(
          0,
          (modelById.get(presetModelId)?.hazir_stok || 0) -
            (serialCountByModel.get(presetModelId) || 0)
        )
      : 0;
    // Genel "Cihaz Çıkışı" butonunda önceden seçili model yoksa seri üretilebilecek
    // ilk modeli varsayılan yap; böylece buton kaybolmaz.
    const firstFarkModel = !presetModelId
      ? models.find(
          (model) =>
            Math.max(
              0,
              model.hazir_stok - (serialCountByModel.get(model.id) || 0)
            ) > 0
        )
      : null;
    const firstSerialModel = !presetModelId ? readyDevices[0]?.model_id : null;

    setExitOpen(true);
    setResult(null);
    setLastFis(null);
    setResultModel('');
    setSeriTakip(hasSerial || presetFark > 0 || !!firstFarkModel);
    setPresetModelId(presetModelId || null);
    setModelId(presetModelId || firstSerialModel || firstFarkModel?.id || models[0]?.id || '');
    resetForm();
  };

  const addSerial = (device: StokCihaz) => {
    if (device.durum !== 'hazir_stok') {
      onShowToast('Seçilen seri hazır stok durumunda değil.', 'error');
      return;
    }
    if (selectedSerials.some((item) => item.id === device.id)) {
      onShowToast(`Bu seri zaten eklendi: ${device.seri_no}`, 'info');
      return;
    }
    if (presetModelId && device.model_id !== presetModelId) {
      onShowToast('Seçilen seri bu modele ait değil.', 'error');
      return;
    }
    if (selectedSerials.length > 0 && selectedSerials[0].model_id !== device.model_id) {
      onShowToast('Tüm seriler aynı modele ait olmalı.', 'error');
      return;
    }
    setSelectedSerials((prev) => [...prev, device]);
  };

  const removeSerial = (id: string) => {
    setSelectedSerials((prev) => prev.filter((item) => item.id !== id));
  };

  const handleSerialSelect = (seriNo: string) => {
    if (!seriNo) return;
    const device = serialOptions.find((item) => item.seri_no === seriNo);
    if (device) addSerial(device);
  };

  const handleSeriScan = async () => {
    const code = normalizeSerialText(seriInput);
    if (!code) return;

    const local = serialOptions.find(
      (device) => device.seri_no.toLocaleLowerCase('tr-TR') === code.toLocaleLowerCase('tr-TR')
    );
    if (local) {
      addSerial(local);
      setSeriInput('');
      return;
    }

    try {
      const found = await findDeviceBySerial(code);
      if (!found) {
        onShowToast('Bu seri no ile cihaz bulunamadı.', 'error');
        return;
      }
      if (found.durum !== 'hazir_stok') {
        onShowToast('Seçilen seri hazır stok durumunda değil.', 'error');
        return;
      }
      setExtraDevices((prev) =>
        prev.some((device) => device.id === found.id) ? prev : [...prev, found]
      );
      addSerial(found);
      setSeriInput('');
    } catch (err: any) {
      onShowToast(err?.message || 'Seri no sorgulanamadı.', 'error');
    }
  };

  /** Çıkış kaydı sonrası ortak işlemler: bildirim, fiş, toast, etiket ve yenileme. */
  const finishExit = async (
    saved: BulkDeviceExitResult,
    model: StokModel,
    yeniSeriNolar: string[] = [],
    labelSecenekleri: { buyuk: boolean; kucuk: boolean } = {
      buyuk: printLabels,
      kucuk: printSmallLabels,
    }
  ) => {
    const tarih = todayISO();
    const modelLabel = model.tam_ad ? `${model.kisa_ad} — ${model.tam_ad}` : model.kisa_ad;
    const cihazBySeri = new Map(
      [...selectedSerials, ...extraDevices].map((device) => [device.seri_no, device])
    );

    notifyApp({
      type: 'stock',
      title: 'Stok çıkışı',
      body: `${model.kisa_ad} • ${saved.adet} adet • ${musteriAdi.trim()}`,
      actor: currentUser.fullName || currentUser.email,
    });

    setResult({
      ...saved,
      yeni_seri_nolar: yeniSeriNolar.length ? yeniSeriNolar : saved.yeni_seri_nolar,
    });
    setResultModel(model.kisa_ad);
    setLastFis({
      fisNo: saved.fatura_no || '',
      tarih,
      musteriAdi: musteriAdi.trim(),
      notMetni,
      teslimEden: teslimEden.trim() || '—',
      olusturan: currentUserLabel() || '—',
      fisTuru: 'Çıkış Fişi',
      items: seriTakip
        ? saved.seri_nolar.map((seriNo) => {
            const cihaz = cihazBySeri.get(seriNo);
            return {
              ad: modelLabel,
              renk: cihaz?.renk || null,
              miktar: 1,
              seriNo,
              kod: seriNo,
              birim: 'Adet',
            };
          })
        : [
            {
              ad: modelLabel,
              renk: null,
              miktar: parsedAdet,
              seriNo: null,
              birim: 'Adet',
            },
          ],
    });

    const yeniSeriBilgisi = yeniSeriNolar.length > 0 ? ` ${yeniSeriNolar.length} yeni seri üretildi.` : '';
    onShowToast(
      `${saved.adet} adet cihaz çıkışı kaydedildi.${yeniSeriBilgisi} Fiş no: ${saved.fatura_no || '—'}`,
      'success'
    );

    // Etiketler yalnızca kullanıcı işaretlediğinde ve seri takipli çıkışta açılır.
    // Büyük ve küçük etiketler bağımsız seçilebilir; aynı serileri taşır.
    if (saved.seri_nolar.length > 0) {
      const printable = saved.seri_nolar.map((seri_no) => {
        const cihaz = cihazBySeri.get(seri_no);
        return {
          seri_no,
          model: model.kisa_ad,
          tam_ad: model.tam_ad,
          renk: cihaz?.renk || null,
          uretim_tarihi: cihaz?.uretim_tarihi || null,
        };
      });

      const printedLabels: boolean[] = [];
      if (labelSecenekleri.buyuk) {
        printedLabels.push(await printDeviceLabels60x40(printable));
      }
      if (labelSecenekleri.kucuk) {
        printedLabels.push(await printSmallDeviceLabels(printable));
      }
      if (printedLabels.some((ok) => !ok)) {
        onShowToast('Yazdırma penceresi engellendi. Popup iznini kontrol edin.', 'error');
      }
    }

    resetForm();
    await onReload();
  };

  /** Üretim serilerini etiket şablonunun beklediği cihaz bilgisiyle eşler. */
  const productionPrintableDevices = (): PrintableDevice[] => {
    const seriler = (productionResult?.seri_nolar || []).filter(Boolean);
    return seriler.map((seri_no) => {
      const cihaz = devices.find((device) => device.seri_no === seri_no);
      return {
        seri_no,
        model:
          cihaz?.stok_models?.kisa_ad ||
          cihaz?.stok_models?.tam_ad ||
          productionLabelInfo?.model ||
          null,
        tam_ad: cihaz?.stok_models?.tam_ad || null,
        renk: cihaz?.renk || null,
        uretim_tarihi:
          cihaz?.uretim_tarihi || productionLabelInfo?.uretimTarihi || null,
      };
    });
  };

  const printProductionLabels60 = async () => {
    const printable = productionPrintableDevices();
    if (printable.length === 0) return;
    if (!(await printDeviceLabels60x40(printable))) {
      onShowToast('Yazdırma penceresi engellendi. Popup iznini kontrol edin.', 'error');
    }
  };

  const printProductionLabels30 = async () => {
    const printable = productionPrintableDevices();
    if (printable.length === 0) return;
    if (!(await printSmallDeviceLabels(printable))) {
      onShowToast('Yazdırma penceresi engellendi. Popup iznini kontrol edin.', 'error');
    }
  };

  const downloadProductionLabel = async (seri: string, tur: 'png' | 'pdf') => {
    try {
      const device = productionPrintableDevices().find((item) => item.seri_no === seri) || {
        seri_no: seri,
        model: productionLabelInfo?.model || null,
      };
      if (tur === 'png') await downloadEwattLabelPng(device);
      else await downloadEwattLabelPdf(device);
    } catch (err: any) {
      onShowToast(err?.message || `${tur.toUpperCase()} etiketi indirilemedi.`, 'error');
    }
  };

  const handleSubmit = async () => {
    if (!Number.isInteger(parsedAdet) || parsedAdet < 1) {
      onShowToast('Adet en az 1 olmalıdır.', 'error');
      return;
    }

    if (!musteriAdi.trim()) {
      onShowToast('Müşteriye çıkışta müşteri adı zorunludur.', 'error');
      return;
    }

    if (!teslimEden.trim()) {
      onShowToast('Müşteriye çıkışta teslim eden zorunludur.', 'error');
      return;
    }

    if (seriTakip) {
      if (selectedSerials.length !== parsedAdet) {
        onShowToast('Seçilen seri sayısı adet ile eşleşmiyor.', 'error');
        return;
      }
      if (mixedModels) {
        onShowToast('Tüm seriler aynı modele ait olmalı.', 'error');
        return;
      }
      if (selectedSerials.some((device) => device.durum !== 'hazir_stok')) {
        onShowToast('Seçilen serilerden bazıları hazır stok durumunda değil.', 'error');
        return;
      }
    } else if (!modelId) {
      onShowToast('Seri takipsiz çıkışta model seçimi zorunludur.', 'error');
      return;
    }

    const model = seriTakip
      ? modelById.get(selectedModelIds[0] || '') || null
      : modelById.get(modelId) || null;

    if (!model) {
      onShowToast('Model bulunamadı.', 'error');
      return;
    }

    if (!seriTakip && model.hazir_stok < parsedAdet) {
      onShowToast(`Hazır stok yetersiz. Mevcut: ${model.hazir_stok}, istenen: ${parsedAdet}.`, 'error');
      return;
    }

    // Checkbox durumları RPC yanıtı beklenirken değişirse diye yazdırma tercihleri
    // çıkış anında yakalanır ve finishExit'e açıkça iletilir.
    const labelSecenekleri = { buyuk: printLabels, kucuk: printSmallLabels };

    setSaving(true);
    try {
      // Üretilen seriler seçildiyse mevcut RPC ile çıkış yapılır; yeni seri
      // zaten hazır stoğa kaydedildiği için p_yeni_seri_adedi = 0 gönderilir.
      const kullanilanYeniSeriler = selectedSerials
        .map((device) => device.seri_no)
        .filter((seri) => isNewSerial(seri));
      const saved = kullanilanYeniSeriler.length
        ? await serialAssignAndExit({
            modelId: model.id,
            mevcutSeriNolar: selectedSerials.map((device) => device.seri_no),
            yeniSeriAdedi: 0,
            adet: parsedAdet,
            musteriAdi,
            notMetni,
            teslimEden: teslimEden.trim(),
            olusturan: currentUserLabel(),
          })
        : await readyDeviceBulkOutput({
            modelId: seriTakip ? null : model.id,
            seriNolar: seriTakip ? selectedSerials.map((device) => device.seri_no) : null,
            adet: parsedAdet,
            musteriAdi,
            notMetni,
            teslimEden: teslimEden.trim(),
            olusturan: currentUserLabel(),
          });
      await finishExit(saved, model, kullanilanYeniSeriler, labelSecenekleri);
    } catch (err: any) {
      onShowToast(err?.message || 'Hazır cihaz çıkışı kaydedilemedi.', 'error');
    } finally {
      setSaving(false);
    }
  };

  /** Fark kadar yeni seri üretir, listeye ekler ve eksik adet kadarını otomatik seçer. */
  const handleGenerateSerials = async () => {
    if (!canGenerateSerials || !targetModel) {
      onShowToast('Seri atanmamış cihaz sayısı kadar yeni seri üretilemiyor.', 'error');
      return;
    }

    setGeneratingSerials(true);
    try {
      const yeniCihazlar = await generateReadyDeviceSerials({
        modelId: targetModel.id,
        modelKodu: targetModel.kisa_ad,
        adet: unassignedCount,
      });
      if (!yeniCihazlar.length) {
        throw new Error('Hiçbir yeni seri kaydı oluşturulamadı.');
      }
      setExtraDevices((prev) => [...prev, ...yeniCihazlar]);
      setGeneratedSerials((prev) => [
        ...prev,
        ...yeniCihazlar.map((cihaz) => cihaz.seri_no),
      ]);
      setSelectedSerials((prev) => {
        const eksik = Math.max(0, deviceCount - prev.length);
        return [...prev, ...yeniCihazlar.slice(0, eksik)];
      });
      onShowToast(
        `${yeniCihazlar.length} adet yeni seri üretildi. Çıkışı onaylamak için "Çıkışı Kaydet" butonuna basın.`,
        'success'
      );
      await onReload();
    } catch (err: any) {
      onShowToast(err?.message || 'Yeni seri numaraları üretilemedi.', 'error');
    } finally {
      setGeneratingSerials(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-black text-white flex items-center gap-2">
            <Warehouse className="w-5 h-5 text-[#2ED9A0]" />
            Hazır Cihaz Stoğu
          </h2>
          <p className="text-xs text-gray-400 mt-0.5">
            Model bazında hazır cihaz adetleri ve son hareket tarihleri. Üretim girişinde parçalar
            düşülür; müşteriye çıkışta parça düşümü yapılmaz.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {isStokAdmin && (
            <>
              <button
                onClick={() => {
                  setProductionOpen(true);
                }}
                className={btnPrimary}
              >
                <Factory className="w-4 h-4" /> Üretim Girişi
              </button>
              <button onClick={() => openOutput()} className={btnSecondary}>
                <Truck className="w-4 h-4" /> Cihaz Çıkışı
              </button>
              <button onClick={openCorrection} className={btnSecondary}>
                <Wrench className="w-4 h-4" /> Düzeltme
              </button>
              <button onClick={openSale} className={btnSecondary}>
                <PackageOpen className="w-4 h-4" /> Parça Çıkışı
              </button>
            </>
          )}
        </div>
      </div>

      {productionResult && (
        <div className="rounded-2xl border border-[#2ED9A0]/50 bg-emerald-950/40 p-4 space-y-3">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2 text-[#2ED9A0] font-black text-sm">
              <CheckCircle2 className="w-5 h-5" />
              Üretim kaydedildi · {productionResult.adet} cihaz ·{' '}
              {productionResult.kalem_sayisi} kalem düşüldü
            </div>
            <button onClick={() => setProductionResult(null)} className={btnGhost}>
              Kapat
            </button>
          </div>

          {productionResult.seri_nolar.length > 0 ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-gray-400">
                  Üretilen seri numaraları ({productionResult.seri_nolar.length})
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-bold text-gray-400">Etiketleri yazdır:</span>
                  <button onClick={() => void printProductionLabels60()} className={btnSecondary}>
                    <Printer className="w-3.5 h-3.5" /> Koli Etiketleri (60x40 mm)
                  </button>
                  <button onClick={() => void printProductionLabels30()} className={btnSecondary}>
                    <Printer className="w-3.5 h-3.5" /> Ürün Etiketleri (30x15 mm)
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {productionResult.seri_nolar.map((seri) => (
                  <span
                    key={seri}
                    className="flex items-center gap-2 font-mono text-[11px] px-2 py-1 rounded-lg bg-[#0e1b33] border border-[#2ED9A0]/40 text-gray-100"
                  >
                    {seri}
                    <button
                      onClick={() => void downloadProductionLabel(seri, 'png')}
                      className="text-[10px] font-bold text-[#2ED9A0] hover:text-white"
                      title="PNG indir"
                    >
                      PNG
                    </button>
                    <button
                      onClick={() => void downloadProductionLabel(seri, 'pdf')}
                      className="text-[10px] font-bold text-[#2ED9A0] hover:text-white"
                      title="PDF indir"
                    >
                      PDF
                    </button>
                  </span>
                ))}
              </div>
            </>
          ) : (
            <div className="text-xs text-gray-300">
              Seri takibi kapalı · hazır stok +{productionResult.adet}.
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <StatCard
          label="Toplam Hazır Adet"
          value={totalHazir}
          tone="green"
          hint="hazir_stok durumundaki cihaz sayısı"
          icon={<Warehouse className="w-5 h-5" />}
        />
        <StatCard
          label="Model"
          value={models.length}
          tone="amber"
          hint="Hazır stok takip edilen modeller"
        />
      </div>

      {models.length === 0 ? (
        <div className={cardCls}>
          <EmptyState
            icon={<Warehouse className="w-10 h-10" />}
            title="Hazır cihaz stoğu için model gerekli"
            description="Modeller sekmesinden model ekledikten sonra hazır cihaz stoğunu burada takip edebilirsiniz."
          />
        </div>
      ) : (
        <div className="space-y-3">
          {models.map((model) => {
            const serials = readyDevices.filter((device) => device.model_id === model.id);
            const modelFark = Math.max(0, model.hazir_stok - serials.length);
            const lastMovement = lastMovementByModel.get(model.id);

            return (
              <div key={model.id} className={`${cardCls} p-4 space-y-3`}>
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() =>
                        model.image_url &&
                        setPreviewImg({ src: model.image_url, title: model.kisa_ad })
                      }
                      className={`w-11 h-11 rounded-xl border border-[#2D9CDB]/30 bg-white/95 flex items-center justify-center overflow-hidden shrink-0 ${
                        model.image_url ? 'cursor-zoom-in' : 'cursor-default'
                      }`}
                      aria-label={model.image_url ? `${model.kisa_ad} fotoğrafını büyüt` : undefined}
                    >
                      {model.image_url ? (
                        <img
                          src={model.image_url}
                          alt={model.kisa_ad}
                          className="w-full h-full object-contain p-1"
                        />
                      ) : (
                        <Boxes className="w-5 h-5 text-gray-400" />
                      )}
                    </button>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-black text-white">{model.kisa_ad}</span>
                        {model.tam_ad && (
                          <span className="text-xs text-gray-400 truncate">{model.tam_ad}</span>
                        )}
                        {serials.length === 0 && <Badge tone="gray">stok yok</Badge>}
                        {modelFark > 0 && (
                          <Badge tone="amber">Seri atanmamış: {modelFark} adet</Badge>
                        )}
                      </div>
                      <div className="text-[11px] text-gray-400 mt-1">
                        Son hareket: {lastMovement ? formatDateTime(lastMovement) : '—'}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 flex-wrap sm:shrink-0">
                    <div className="text-right">
                      <div className="text-[10px] font-bold uppercase tracking-wide text-gray-500">
                        Hazır adet
                      </div>
                      <div className="text-xl font-black text-[#2ED9A0]">{serials.length}</div>
                    </div>
                    {isStokAdmin && (
                      <button onClick={() => openOutput(model.id)} className={btnSecondary}>
                        <Truck className="w-4 h-4" /> Cihaz Çıkışı
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Modal
        open={isStokAdmin && productionOpen}
        onClose={() => setProductionOpen(false)}
        title="Üretim Girişi"
        subtitle="Parça düşümlü hazır cihaz girişi. Reçete parçaları stoktan düşülür."
        wide
      >
        <ProductionEntryPanel
          models={models}
          parts={parts}
          bom={bom}
          boxTypes={boxTypes}
          currentUser={currentUser}
          onReload={onReload}
          onShowToast={onShowToast}
          onSaved={(saved, info) => {
            setProductionResult(saved);
            setProductionLabelInfo(info || null);
            setProductionOpen(false);
          }}
        />
      </Modal>

      <ImagePreviewLightbox
        src={previewImg?.src || null}
        title={previewImg?.title || ''}
        onClose={() => setPreviewImg(null)}
      />

      <Modal
        open={isStokAdmin && correctionOpen}
        onClose={() => setCorrectionOpen(false)}
        title="Hazır Cihaz Düzeltme"
        subtitle="Kayıp, hurda veya sayım farkı. Fiş oluşturmaz, parça düşmez."
        footer={
          corrConfirming ? (
            <>
              <button onClick={() => setCorrConfirming(false)} className={btnSecondary}>
                Vazgeç
              </button>
              <button
                onClick={() => void runCorrection()}
                className={btnPrimary}
                disabled={corrSaving}
              >
                {corrSaving ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-4 h-4" />
                )}
                {corrSaving ? 'Kaydediliyor...' : 'Onayla ve Kaydet'}
              </button>
            </>
          ) : (
            <>
              <button onClick={() => setCorrectionOpen(false)} className={btnSecondary}>
                Vazgeç
              </button>
              <button onClick={handleCorrectionSubmit} className={btnPrimary} disabled={corrSaving}>
                <CheckCircle2 className="w-4 h-4" /> Düzeltmeyi Kaydet
              </button>
            </>
          )
        }
      >
        {corrConfirming ? (
          <div className="space-y-3">
            <div className="rounded-xl border border-amber-500/40 bg-amber-950/30 p-3 text-sm text-amber-200">
              Bu işlem hazır stoktan cihazı düşer ve fiş oluşturmaz. Devam edilsin mi?
            </div>
            <div className="text-xs text-gray-400 space-y-1">
              <div>
                Model: <b className="text-gray-200">{modelById.get(corrModelId)?.kisa_ad || '—'}</b>
              </div>
              <div>
                Seri no:{' '}
                <b className="font-mono text-gray-200">{corrSeri || 'Seri takipsiz'}</b>
              </div>
              <div>
                Adet: <b className="text-gray-200">{corrSeri ? 1 : corrAdet}</b>
              </div>
              <div>
                Sebep: <b className="text-gray-200">{corrSebep}</b>
              </div>
              {corrAciklama.trim() && (
                <div>
                  Açıklama: <b className="text-gray-200">{corrAciklama.trim()}</b>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <Field label="Model" required hint="Seri seçildiğinde otomatik gelir.">
              <select
                value={corrModelId}
                onChange={(e) => handleCorrModelChange(e.target.value)}
                className={inputCls}
              >
                <option value="">Model seçin...</option>
                {models.map((model) => (
                  <option key={model.id} value={model.id}>
                    {model.kisa_ad} · Hazır: {serialCountByModel.get(model.id) || 0}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="Seri no" hint="Boş bırakılırsa seri takipsiz düzeltme yapılır.">
              <select
                value={corrSeri}
                onChange={(e) => handleCorrSerialChange(e.target.value)}
                className={inputCls}
              >
                <option value="">Seri takipsiz (boş)</option>
                {correctionSerials.map((device) => (
                  <option key={device.id} value={device.seri_no}>
                    {device.seri_no}
                    {device.renk ? ` · ${device.renk}` : ''}
                  </option>
                ))}
              </select>
            </Field>

            <Field
              label="Adet"
              required
              hint={
                corrSeri
                  ? 'Seri takipli düzeltmede adet 1’dir.'
                  : 'Hazır stoktan düşülecek adet.'
              }
            >
              <input
                type="number"
                min={1}
                step={1}
                value={corrSeri ? '1' : corrAdet}
                onChange={(e) => setCorrAdet(e.target.value)}
                disabled={!!corrSeri}
                className={inputCls}
              />
            </Field>

            {corrSeri && (modelById.get(corrModelId)?.hazir_stok || 0) === 0 && (
              <div className="rounded-xl border border-[#2D9CDB]/30 bg-[#0e1b33] p-3 text-[11px] text-gray-300">
                Bu seri hazır durumda, düzeltme sayaç farkını da kapatacak.
              </div>
            )}

            <Field label="Sebep" required>
              <select
                value={corrSebep}
                onChange={(e) => setCorrSebep(e.target.value)}
                className={inputCls}
              >
                <option value="">Sebep seçin...</option>
                {CORRECTION_REASONS.map((reason) => (
                  <option key={reason} value={reason}>
                    {reason}
                  </option>
                ))}
              </select>
            </Field>

            <Field
              label="Açıklama"
              required={corrSebep === 'Diğer'}
              hint={
                corrSebep === 'Diğer'
                  ? 'Sebep "Diğer" seçildiğinde açıklama zorunludur.'
                  : undefined
              }
            >
              <textarea
                value={corrAciklama}
                onChange={(e) => setCorrAciklama(e.target.value)}
                rows={2}
                placeholder="İsteğe bağlı açıklama..."
                className={inputCls}
              />
            </Field>

            <div className="rounded-xl border border-[#2D9CDB]/30 bg-[#0e1b33] p-3 text-[11px] text-gray-400">
              Bu işlem müşteriye çıkış değildir. Fiş oluşturmaz,{' '}
              <b className="text-gray-200">stok_parts</b> alanına hareket yazılmaz.
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={isStokAdmin && saleOpen}
        onClose={() => setSaleOpen(false)}
        title="Parça Çıkışı"
        subtitle="Müşteriye parça çıkışı. Parçalar stoktan düşer, fiş oluşur; cihaz sayacına dokunulmaz."
        wide
        footer={
          saleResult ? (
            <>
              <button onClick={() => setSaleOpen(false)} className={btnSecondary}>
                Kapat
              </button>
              <button onClick={startNewSale} className={btnSecondary}>
                Yeni Çıkış
              </button>
            </>
          ) : saleConfirming ? (
            <>
              <button onClick={() => setSaleConfirming(false)} className={btnSecondary}>
                Vazgeç
              </button>
              <button
                onClick={() => void runSale()}
                className={btnPrimary}
                disabled={saleSaving}
              >
                {saleSaving ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-4 h-4" />
                )}
                {saleSaving ? 'Kaydediliyor...' : 'Parça Çıkışını Onayla'}
              </button>
            </>
          ) : (
            <>
              <button onClick={() => setSaleOpen(false)} className={btnSecondary}>
                Vazgeç
              </button>
              <button onClick={handleSaleSubmit} className={btnPrimary} disabled={saleSaving}>
                <CheckCircle2 className="w-4 h-4" /> Parça Çıkışını Kaydet
              </button>
            </>
          )
        }
      >
        {saleResult && saleFis ? (
          <div className="rounded-2xl border border-[#2ED9A0]/50 bg-emerald-950/40 p-4 space-y-3">
            <div className="flex items-center gap-2 text-[#2ED9A0] font-black text-sm">
              <CheckCircle2 className="w-5 h-5" />
              Parça çıkışı tamamlandı · {saleResult.toplam_adet} adet
            </div>

            <div className="text-xs text-gray-300 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span>
                  Müşteri: <b className="text-white">{saleFis.musteriAdi}</b>
                </span>
                {isBekleyenMusteriAdi(saleFis.musteriAdi) && (
                  <BekleyenMusteriRozeti
                    onEditle={() =>
                      setMusteriGirHedefi({
                        islemId: saleResult?.islem_id || '',
                        faturaNo: saleFis.fisNo || null,
                        mevcutAd: saleFis.musteriAdi,
                        tur: 'sale',
                      })
                    }
                  />
                )}
              </div>
              <div>
                Teslim eden: <b className="text-white">{saleFis.teslimEden}</b>
              </div>
              <div>
                Fiş no: <b className="font-mono text-white">{saleFis.fisNo || '—'}</b>
                {saleFis.tarih ? ` · ${formatDate(saleFis.tarih)}` : ''}
              </div>
              <div>
                Kalem: <b className="text-white">{saleResult.kalem_sayisi}</b> · Toplam:{' '}
                <b className="text-white">{saleResult.toplam_adet} adet</b>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                onClick={() =>
                  imzaIste(
                    saleFis,
                    'parca_cikis',
                    saleResult?.islem_id || saleFis?.fisNo || '',
                    false,
                    'Fiş numarası bulunamadı. supabase/stok_schema_v10_parca_satis.sql dosyasını çalıştırın.'
                  )
                }
                className={btnSecondary}
              >
                <Printer className="w-4 h-4" /> Fişi Yazdır
              </button>
              <button
                onClick={() =>
                  imzaIste(
                    saleFis,
                    'parca_cikis',
                    saleResult?.islem_id || saleFis?.fisNo || '',
                    true,
                    'Fiş numarası bulunamadı. supabase/stok_schema_v10_parca_satis.sql dosyasını çalıştırın.'
                  )
                }
                className={btnSecondary}
              >
                <FileDown className="w-4 h-4" /> PDF Olarak Kaydet
              </button>
            </div>

            {!saleFis.fisNo && (
              <div className="hidden text-[11px] text-amber-300">
                Fiş numarası alınamadı. Supabase SQL Editor'da{' '}
                <b>supabase/stok_schema_v10_parca_satis.sql</b> dosyasını çalıştırın.
              </div>
            )}
          </div>
        ) : saleConfirming ? (
          <div className="space-y-3">
            <div className="rounded-xl border border-amber-500/40 bg-amber-950/30 p-3 text-sm text-amber-200">
              Bu işlem seçilen parçaları stoktan düşer ve fiş oluşturur. Devam edilsin mi?
            </div>
            <div className="text-xs text-gray-400">{saleSummary}</div>
            <div className="space-y-1.5">
              {saleFilledRows.map((row) => {
                const part = partById.get(row.partId);
                return (
                  <div
                    key={row.key}
                    className="flex items-center justify-between rounded-lg bg-[#0e1b33] border border-[#2D9CDB]/25 px-3 py-2 text-xs"
                  >
                    <span className="text-gray-200">
                      {part ? parcaSecimEtiketi(part) : 'Parça'}
                    </span>
                    <span className="font-mono text-white">{row.miktar} adet</span>
                  </div>
                );
              })}
            </div>
            <div className="text-[11px] text-gray-500">
              Cihaz sayacı (hazir_stok) ve cihaz kayıtları değişmez.
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Field label="Müşteri adı" required>
                  <input
                    value={saleMusteri}
                    onChange={(e) => setSaleMusteri(e.target.value)}
                    placeholder="Müşteri adı..."
                    readOnly={saleMusteriBekleniyor}
                    className={`${inputCls} ${
                      saleMusteriBekleniyor
                        ? 'border-orange-500/40 text-orange-300 bg-orange-950/20'
                        : ''
                    }`}
                  />
                </Field>
                <MusteriAdiSonradanCheckbox
                  checked={saleMusteriBekleniyor}
                  onChange={(checked) =>
                    setBekleniyorSecimi(
                      checked,
                      setSaleMusteriBekleniyor,
                      setSaleMusteri,
                      saleMusteri
                    )
                  }
                />
              </div>
              <Field
                label="Teslim eden"
                required
                hint="Varsayılan olarak oturumdaki kullanıcı gelir; düzenlenebilir."
              >
                <input
                  value={saleTeslimEden}
                  onChange={(e) => setSaleTeslimEden(e.target.value)}
                  placeholder="Teslim eden adı..."
                  className={inputCls}
                />
              </Field>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-bold uppercase tracking-wide text-gray-400">
                  Çıkış kalemleri
                </div>
                <button type="button" onClick={addSaleRow} className={btnGhost}>
                  <Plus className="w-3.5 h-3.5" /> Satır ekle
                </button>
              </div>

              {saleRows.map((row, index) => {
                const part = row.partId ? partById.get(row.partId) : undefined;
                const error = saleRowError(row);
                return (
                  <div
                    key={row.key}
                    className={`rounded-xl border p-2.5 space-y-1.5 ${
                      error
                        ? 'border-red-500/60 bg-red-950/20'
                        : 'border-[#2D9CDB]/25 bg-[#0e1b33]'
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      <div className="flex-1 min-w-0 space-y-1">
                        <select
                          value={row.partId}
                          onChange={(e) => updateSaleRow(row.key, { partId: e.target.value })}
                          className={inputCls}
                        >
                          <option value="">Parça seçin...</option>
                          {saleParts.map((salePart) => {
                            const used = saleRows.some(
                              (other) => other.key !== row.key && other.partId === salePart.id
                            );
                            return (
                              <option key={salePart.id} value={salePart.id} disabled={used}>
                                {parcaSecimEtiketi(salePart)} · {salePart.tur}
                              </option>
                            );
                          })}
                        </select>
                        <div
                          className={`text-[11px] ${
                            error ? 'text-red-300 font-bold' : 'text-gray-400'
                          }`}
                        >
                          {error ||
                            (part
                              ? `Mevcut stok: ${part.stok} ${part.birim}`
                              : 'Parça seçilmedi.')}
                        </div>
                      </div>
                      <div className="w-20 sm:w-24 shrink-0 space-y-1">
                        <input
                          type="number"
                          min={1}
                          step={1}
                          value={row.miktar}
                          onChange={(e) => updateSaleRow(row.key, { miktar: e.target.value })}
                          aria-label="Miktar"
                          className={inputCls}
                        />
                        <div className="text-[10px] text-gray-500 text-center">Adet</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeSaleRow(row.key)}
                        className={btnGhost}
                        disabled={saleRows.length === 1}
                        title="Satırı sil"
                        aria-label={`Satır ${index + 1} sil`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="text-[10px] text-gray-500">Satır {index + 1}</div>
                  </div>
                );
              })}

            </div>

            <Field label="Not" hint="İsteğe bağlı.">
              <textarea
                value={saleNot}
                onChange={(e) => setSaleNot(e.target.value)}
                rows={2}
                placeholder="İsteğe bağlı not..."
                className={inputCls}
              />
            </Field>

            <div className="rounded-xl border border-[#2D9CDB]/30 bg-[#0e1b33] p-3 text-xs text-gray-300">
              Özet: <b className="text-white">{saleSummary}</b>
            </div>
            <div className="text-[11px] text-gray-500">
              Bu işlem yalnızca parça stoğunu düşer; cihaz sayacına (hazir_stok) ve cihaz
              kayıtlarına dokunmaz. Renk seçimi yoktur; renge bağlı parçalar için renk sorulmaz.
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={isStokAdmin && exitOpen}
        onClose={() => setExitOpen(false)}
        title="Cihaz Çıkışı"
        subtitle="Hazır cihaz stoğundan müşteriye çıkış. Reçete parçaları düşülmez."
        wide
        footer={
          result ? (
            <>
              <button onClick={() => setExitOpen(false)} className={btnSecondary}>
                Kapat
              </button>
              <button
                onClick={() => {
                  setResult(null);
                  setLastFis(null);
                  setResultModel('');
                  resetForm();
                }}
                className={btnSecondary}
              >
                Yeni Çıkış
              </button>
            </>
          ) : (
            <>
              <button onClick={() => setExitOpen(false)} className={btnSecondary}>
                Vazgeç
              </button>
              <button onClick={() => void handleSubmit()} className={btnPrimary} disabled={saving}>
                {saving ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-4 h-4" />
                )}
                {saving ? 'Kaydediliyor...' : 'Çıkışı Kaydet'}
              </button>
            </>
          )
        }
      >
        {result && lastFis ? (
          <div className="rounded-2xl border border-[#2ED9A0]/50 bg-emerald-950/40 p-4 space-y-3">
            <div className="flex items-center gap-2 text-[#2ED9A0] font-black text-sm">
              <CheckCircle2 className="w-5 h-5" />
              Hazır cihaz çıkışı tamamlandı · {result.adet} adet
            </div>

            <div className="text-xs text-gray-300 space-y-1">
              <div>
                Model: <b className="text-white">{resultModel}</b>
              </div>
              <div>
                Müşteri: <b className="text-white">{lastFis.musteriAdi}</b>
              </div>
              <div>
                Fiş no: <b className="font-mono text-white">{lastFis.fisNo || '—'}</b>
                {lastFis.tarih ? ` · ${formatDate(lastFis.tarih)}` : ''}
              </div>
              {isBekleyenMusteriAdi(lastFis.musteriAdi) && (
                <BekleyenMusteriRozeti
                  onEditle={() =>
                    setMusteriGirHedefi({
                      islemId: result?.islem_id || '',
                      faturaNo: lastFis.fisNo || null,
                      mevcutAd: lastFis.musteriAdi,
                      tur: 'exit',
                    })
                  }
                />
              )}
            </div>

            {result.seri_nolar.length > 0 ? (
              <>
                <div className="text-xs text-gray-400">
                  Çıkış yapılan seri numaraları ({result.seri_nolar.length})
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {result.seri_nolar.map((seri) => (
                    <span
                      key={seri}
                      className="inline-flex items-center gap-1.5 font-mono text-[11px] px-2 py-1 rounded-lg bg-[#0e1b33] border border-[#2ED9A0]/40 text-gray-100"
                    >
                      {seri}
                      {result.yeni_seri_nolar?.includes(seri) && (
                        <span className="font-sans text-[9px] font-black px-1.5 py-0.5 rounded bg-[#2ED9A0]/20 text-[#2ED9A0]">
                          Yeni
                        </span>
                      )}
                    </span>
                  ))}
                </div>
              </>
            ) : (
              <div className="text-xs text-gray-300">
                Seri takipsiz çıkış · stok_cihazlar kaydına dokunulmadı.
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <button
                onClick={() =>
                  imzaIste(
                    lastFis,
                    'stok_cikis',
                    result?.islem_id || lastFis.fisNo || '',
                    false,
                    'Fiş numarası bulunamadı. supabase/stok_schema_v7_toplu_cikis.sql dosyasını çalıştırın.'
                  )
                }
                className={btnSecondary}
              >
                <Printer className="w-4 h-4" /> Fişi Yazdır
              </button>
              <button
                onClick={() =>
                  imzaIste(
                    lastFis,
                    'stok_cikis',
                    result?.islem_id || lastFis.fisNo || '',
                    true,
                    'Fiş numarası bulunamadı. supabase/stok_schema_v7_toplu_cikis.sql dosyasını çalıştırın.'
                  )
                }
                className={btnSecondary}
              >
                <FileDown className="w-4 h-4" /> PDF Olarak Kaydet
              </button>
            </div>

            {!lastFis.fisNo && (
              <div className="hidden text-[11px] text-amber-300">
                Fiş numarası alınamadı. Supabase SQL Editor'da{' '}
                <b>supabase/stok_schema_v7_toplu_cikis.sql</b> dosyasını çalıştırın.
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <label className="flex items-start gap-3 rounded-xl border border-[#2D9CDB]/30 bg-[#0e1b33] p-3 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={seriTakip}
                onChange={(e) => {
                  const next = e.target.checked;
                  setSeriTakip(next);
                  if (!next) {
                    setSelectedSerials([]);
                    setSeriInput('');
                  }
                }}
                className="w-4 h-4 mt-0.5 accent-[#5EBE2F]"
              />
              <span>
                <span className="block text-sm font-bold text-white">Seri no / barkod ile çıkış</span>
                <span className="block text-[11px] text-gray-400">
                  Seri seçildiğinde model otomatik olarak seri kaydından alınır. Kapalıysa yalnızca
                  modelin hazır stok adedi azaltılır.
                </span>
              </span>
            </label>

            <label className="flex items-start gap-3 rounded-xl border border-[#2D9CDB]/30 bg-[#0e1b33] p-3 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={printLabels}
                onChange={(e) => setPrintLabels(e.target.checked)}
                className="w-4 h-4 mt-0.5 accent-[#5EBE2F]"
              />
              <span>
                <span className="block text-sm font-bold text-white flex items-center gap-1.5">
                  <Printer className="w-3.5 h-3.5" /> Etiket bas
                </span>
                <span className="block text-[11px] text-gray-400">
                  Koli etiketi (60x40 mm). İşaretlenirse kayıt başarılı olunca seçilen cihazların
                  QR kodlu koli etiketleri yazdırılır. Varsayılan kapalıdır; seri takipsiz çıkışta
                  etiket basılmaz.
                </span>
              </span>
            </label>

            <label className="flex items-start gap-3 rounded-xl border border-[#2D9CDB]/30 bg-[#0e1b33] p-3 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={printSmallLabels}
                onChange={(e) => setPrintSmallLabels(e.target.checked)}
                className="w-4 h-4 mt-0.5 accent-[#5EBE2F]"
              />
              <span>
                <span className="block text-sm font-bold text-white flex items-center gap-1.5">
                  <Printer className="w-3.5 h-3.5" /> Küçük etiket (cihaz üstü, 30x15 mm)
                </span>
                <span className="block text-[11px] text-gray-400">
                  Termal etiket yazıcısı için 30 × 15 mm, 300 DPI. Orijinal arabalı EWatt
                  logosu, model kodu ve seri numarasını taşıyan QR kod içerir. Koli etiketiyle
                  birlikte seçilebilir.
                </span>
              </span>
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {!seriTakip && (
                <Field label="Model" required hint="Seri takipsiz çıkışta model seçimi zorunludur.">
                  <select
                    value={modelId}
                    onChange={(e) => setModelId(e.target.value)}
                    className={inputCls}
                  >
                    <option value="">Model seçin...</option>
                    {models.map((model) => (
                      <option key={model.id} value={model.id}>
                        {model.kisa_ad} · Hazır: {model.hazir_stok}
                      </option>
                    ))}
                  </select>
                </Field>
              )}

              <Field
                label="Kaç adet?"
                required
                hint={
                  seriTakip
                    ? 'Bu adet kadar seri seçilmelidir.'
                    : 'Hazır stok adedinden düşülecek miktar.'
                }
              >
                <input
                  type="number"
                  min={1}
                  step={1}
                  value={adet}
                  onChange={(e) => setAdet(e.target.value)}
                  className={inputCls}
                />
              </Field>
            </div>

            {seriTakip ? (
              <>
                {targetModel && unassignedCount > 0 && (
                  <div className="rounded-xl border border-[#2D9CDB]/40 bg-[#0e1b33] p-2.5 text-[11px] text-[#8FD3FF]">
                    Seri numarası olmayan hazır cihaz:{' '}
                    <b className="font-mono text-white">{unassignedCount}</b> adet
                  </div>
                )}

                {seriTakip && !presetModelId && selectedSerials.length === 0 && (
                  <Field
                    label="Model"
                    hint="Seri üretilecek modeli seçin. Seri seçildiğinde model otomatik belirlenir."
                  >
                    <select
                      value={modelId}
                      onChange={(e) => setModelId(e.target.value)}
                      className={inputCls}
                    >
                      {models.map((model) => {
                        const fark = Math.max(
                          0,
                          model.hazir_stok - (serialCountByModel.get(model.id) || 0)
                        );
                        return (
                          <option key={model.id} value={model.id}>
                            {model.kisa_ad}
                            {fark > 0 ? ` · Seri atanmamış: ${fark} adet` : ''}
                          </option>
                        );
                      })}
                    </select>
                  </Field>
                )}

                <Field
                  label="Hazır cihaz (seri no)"
                  hint="Yalnızca hazır stok durumundaki cihazlar listelenir."
                >
                  <select
                    value=""
                    onChange={(e) => handleSerialSelect(e.target.value)}
                    className={inputCls}
                  >
                    <option value="">Seri no seçin...</option>
                    {serialOptions
                      .filter(
                        (device) => !selectedSerials.some((item) => item.id === device.id)
                      )
                      .map((device) => (
                        <option key={device.id} value={device.seri_no}>
                          {device.seri_no}
                          {isNewSerial(device.seri_no) ? ' · Yeni' : ''}
                          {modelById.get(device.model_id)?.kisa_ad
                            ? ` · ${modelById.get(device.model_id)?.kisa_ad}`
                            : ''}
                          {device.renk ? ` · ${device.renk}` : ''}
                        </option>
                      ))}
                  </select>
                </Field>

                {canGenerateSerials && (
                  <button
                    type="button"
                    onClick={() => void handleGenerateSerials()}
                    disabled={generatingSerials || saving}
                    className={`${btnSecondary} w-full justify-center`}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {generatingSerials
                      ? 'Seri numaraları üretiliyor...'
                      : `Seri numarası üret ve ata (${unassignedCount} adet)`}
                  </button>
                )}

                <Field
                  label="Barkod okut / seri no gir"
                  hint="Barkodu okutun veya seri numarasını yazıp Enter'a basın."
                >
                  <div className="flex items-stretch gap-2">
                    <input
                      value={seriInput}
                      onChange={(e) => setSeriInput(normalizeSerialText(e.target.value))}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleSeriScan();
                        }
                      }}
                      placeholder="EWA-000123"
                      className={inputCls}
                    />
                    <button type="button" onClick={() => void handleSeriScan()} className={btnSecondary}>
                      Ekle
                    </button>
                  </div>
                </Field>

                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-xs font-bold text-gray-300">
                      Seçilen seriler
                      <span
                        className={`ml-2 font-mono ${
                          serialCountMismatch ? 'text-amber-300' : 'text-[#2ED9A0]'
                        }`}
                      >
                        {selectedSerials.length} / {deviceCount}
                      </span>
                    </span>
                    {selectedSerials.length > 0 && (
                      <button onClick={() => setSelectedSerials([])} className={btnGhost}>
                        Listeyi temizle
                      </button>
                    )}
                  </div>

                  {selectedSerials.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {selectedSerials.map((device) => (
                        <span
                          key={device.id}
                          className="inline-flex items-center gap-1.5 font-mono text-[11px] px-2 py-1 rounded-lg bg-[#0e1b33] border border-[#2D9CDB]/40 text-gray-100"
                        >
                          {device.seri_no}
                          {isNewSerial(device.seri_no) && (
                            <span className="font-sans text-[9px] font-black px-1.5 py-0.5 rounded bg-[#2ED9A0]/20 text-[#2ED9A0]">
                              Yeni
                            </span>
                          )}
                          {device.renk ? ` · ${device.renk}` : ''}
                          <button
                            type="button"
                            onClick={() => removeSerial(device.id)}
                            className="text-gray-400 hover:text-red-400 cursor-pointer"
                            aria-label={`${device.seri_no} serisini kaldır`}
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </span>
                      ))}
                    </div>
                  ) : (
                    <div className="text-[11px] text-gray-500">
                      Henüz seri eklenmedi. Açılır listeden seçin veya barkod okutun.
                    </div>
                  )}

                  {serialCountMismatch && (
                    <div className="rounded-xl border border-amber-500/40 bg-amber-950/30 p-2.5 text-[11px] text-amber-200">
                      <p>
                        Seçilen seri sayısı adet ile eşleşmiyor. {deviceCount} adet için{' '}
                        {deviceCount} seri seçmelisiniz.
                      </p>
                    </div>
                  )}

                  {mixedModels && (
                    <div className="rounded-xl border border-red-500/40 bg-red-950/30 p-2.5 text-[11px] text-red-200">
                      Tüm seriler aynı modele ait olmalı. Farklı modellerden seri seçildi.
                    </div>
                  )}
                </div>

                <Field label="Model" hint="Seri kaydından otomatik alınır; değiştirilemez.">
                  <input
                    value={
                      activeModel
                        ? `${activeModel.kisa_ad}${
                            activeModel.tam_ad ? ` — ${activeModel.tam_ad}` : ''
                          }`
                        : ''
                    }
                    readOnly
                    placeholder="Seri seçildiğinde otomatik gelir"
                    className={`${inputCls} opacity-70 cursor-not-allowed`}
                  />
                </Field>
              </>
            ) : null}

            <div className="space-y-1.5">
              <Field label="Müşteri adı" required>
                <input
                  value={musteriAdi}
                  onChange={(e) => setMusteriAdi(e.target.value)}
                  placeholder="Müşteri / firma adı"
                  readOnly={musteriBekleniyor}
                  className={`${inputCls} ${
                    musteriBekleniyor
                      ? 'border-orange-500/40 text-orange-300 bg-orange-950/20'
                      : ''
                  }`}
                />
              </Field>
              <MusteriAdiSonradanCheckbox
                checked={musteriBekleniyor}
                onChange={(checked) =>
                  setBekleniyorSecimi(
                    checked,
                    setMusteriBekleniyor,
                    setMusteriAdi,
                    musteriAdi
                  )
                }
              />
            </div>

            <Field
              label="Teslim eden"
              required
              hint="Varsayılan olarak oturumdaki kullanıcı gelir; düzenlenebilir."
            >
              <input
                value={teslimEden}
                onChange={(e) => setTeslimEden(e.target.value)}
                placeholder="Teslim eden adı..."
                className={inputCls}
              />
            </Field>

            <Field label="Not">
              <textarea
                value={notMetni}
                onChange={(e) => setNotMetni(e.target.value)}
                rows={2}
                placeholder="İsteğe bağlı açıklama..."
                className={inputCls}
              />
            </Field>

            <div className="rounded-xl border border-[#2D9CDB]/30 bg-[#0e1b33] p-3 text-[11px] text-gray-400">
              <b className="text-gray-200">{deviceCount} adet</b> cihaz çıkışı, müşteri:{' '}
              <b className="text-gray-200">{musteriAdi.trim() || '—'}</b>.
              <div className="mt-1">
                Bu çıkışta reçete parçaları listelenmez, <b className="text-gray-200">stok_parts</b>{' '}
                alanına hareket yazılmaz. Fiş numarası kayıt anında bir kez otomatik oluşturulur.
              </div>
            </div>
          </div>
        )}
      </Modal>

      <SignatureCaptureSheet
        open={Boolean(imzaHedefi)}
        editorName={
          imzaHedefi?.fis.olusturan?.trim() ||
          imzaHedefi?.fis.teslimEden?.trim() ||
          defaultTeslimEden() ||
          'EWATT Teknik Servis'
        }
        receiverName={imzaHedefi?.fis.musteriAdi || '—'}
        initialSignatures={fisToImzaVerisi(imzaHedefi?.fis)}
        onClose={() => setImzaHedefi(null)}
        onConfirm={handleImzaOnay}
      />

      <MusteriAdiGirModal
        open={Boolean(musteriGirHedefi)}
        islemId={musteriGirHedefi?.islemId}
        faturaNo={musteriGirHedefi?.faturaNo}
        mevcutAd={musteriGirHedefi?.mevcutAd}
        onClose={() => setMusteriGirHedefi(null)}
        onSaved={handleMusteriGirSaved}
        zIndexClass="z-[70]"
      />
    </div>
  );
};
