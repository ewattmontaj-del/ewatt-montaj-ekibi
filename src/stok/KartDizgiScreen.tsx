import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  Download,
  History,
  Layers3,
  PackageCheck,
  Plus,
  Printer,
  Search,
  ShieldCheck,
  Truck,
  Wrench,
  X,
} from 'lucide-react';
import { AppUser } from '../types';
import { normalizeSerialSearch } from '../utils/serialNormalize';
import { isDizgiExecutionUser, isStokAdminUser } from './permissions';
import { notifyApp } from '../lib/appNotifications';
import { playNotificationSound } from '../notifications';
import {
  DizgiAraStokBakiyesi,
  DizgiAraStokCekSonucu,
  DizgiAraStokEkleSonucu,
  DizgiAraStokHareketi,
  DizgiHareketKaydi,
  DizgiKkDetay,
  StokDizgi,
  StokModel,
  StokPart,
} from './types';
import {
  BomRow,
  aboneDizgiPortal,
  cekDizgiAraStok,
  ekleDizgiAraStok,
  fetchDizgiAraStokHareketleri,
  fetchDizgiKkDetaylari,
  olusturDizgiUretimTalebi,
  onaylaDizgiKk,
  tamamlaDizgiSmd,
} from './stokApi';
import {
  DIZGI_ALICI_BIRIM,
  DIZGI_BOLUMLER,
  DIZGI_FASON_VARSAYILAN,
  DizgiBolum,
  DizgiKayitGirdisi,
  dizgiAsamaSirasi,
  dizgiBolumGrubu,
  dizgiDurumLabel,
  dizgiFirmaAdi,
  dizgiGecmisCsv,
  dizgiGecmisKayitlari,
  dizgiOzetHesapla,
  dizgiRaporCsv,
  dizgiRaporHesapla,
  dizgiUrunEtiketi,
  dizgiUrunuMu,
} from './dizgi';
import { parcaGorunenAd, parcaKodu } from './parcaKodu';
import {
  Badge,
  btnPrimary,
  btnSecondary,
  cardCls,
  EmptyState,
  Field,
  formatDateTime,
  inputCls,
  Modal,
  PartCodeBadge,
} from './ui';

interface Props {
  orders: StokDizgi[];
  parts: StokPart[];
  models: StokModel[];
  bom: BomRow[];
  araStok: DizgiAraStokBakiyesi[];
  currentUser: AppUser;
  onReload: () => Promise<void> | void;
  onShowToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

type DurumTonu = 'green' | 'red' | 'amber' | 'blue' | 'gray';
type HizliFiltre = 'hepsi' | 'araStok' | 'smd' | 'kk' | 'tamamlandi';

const durumTonu = (durum: string): DurumTonu => {
  if (durum === 'stok_onaylandi') return 'green';
  if (durum === 'ewatt_devredildi') return 'blue';
  if (dizgiAsamaSirasi(durum) >= dizgiAsamaSirasi('dip_devredildi')) return 'amber';
  return 'gray';
};

const HIZLI_FILTRE_ETIKET: Record<HizliFiltre, string> = {
  hepsi: 'TÃ¼mÃ¼',
  araStok: 'DIP Ara Stokta Bekleyen',
  smd: "SMD'de Aktif",
  kk: 'KK Bekleyen',
  tamamlandi: 'Tamamlanan',
};

/** Uzun aÅŸama metinleri yerine tabloda kÄ±sa, yÃ¼ksek kontrastlÄ± rozet. */
const kisaDurum = (durum: string): { kisa: string; ton: DurumTonu } => {
  if (durum === 'smd_ara_stokta') return { kisa: 'DIP Ara Stokta', ton: 'amber' };
  if (['gonderildi', 'smd_teslim_alindi', 'smd_diziliyor'].includes(durum))
    return { kisa: 'SMD Ä°ÅŸlemde', ton: 'blue' };
  if (['dip_devredildi', 'dip_diziliyor'].includes(durum))
    return { kisa: 'DIP Ä°ÅŸlemde', ton: 'amber' };
  if (durum === 'ewatt_devredildi') return { kisa: 'KK Bekliyor', ton: 'blue' };
  if (durum === 'stok_onaylandi') return { kisa: 'TamamlandÄ±', ton: 'green' };
  return { kisa: dizgiDurumLabel(durum), ton: 'gray' };
};

const KisaDurumRozeti: React.FC<{ durum: string }> = ({ durum }) => {
  const { kisa, ton } = kisaDurum(durum);
  return (
    <span title={dizgiDurumLabel(durum)} className="inline-flex">
      <Badge tone={ton}>{kisa}</Badge>
    </span>
  );
};

/** TÄ±klanabilir KPI kartÄ±: seÃ§ili filtre Ã§erÃ§eveyle vurgulanÄ±r. */
const KpiKart: React.FC<{
  label: string;
  value: number;
  hint: string;
  icon: React.ReactNode;
  tone: 'amber' | 'blue' | 'green';
  active: boolean;
  onClick: () => void;
}> = ({ label, value, hint, icon, tone, active, onClick }) => {
  const renk = tone === 'amber' ? 'text-amber-400' : tone === 'blue' ? 'text-[#2D9CDB]' : 'text-[#2ED9A0]';
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      title={`${label} kayÄ±tlarÄ±nÄ± gÃ¶ster`}
      className={`${cardCls} min-w-0 p-3 text-left transition-all cursor-pointer sm:p-4 ${
        active
          ? 'ring-2 ring-[#2ED9A0]/70 bg-[#2ED9A0]/10'
          : 'hover:border-[#2ED9A0]/50 hover:bg-[#0e1b33]/40'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="break-words text-[10px] font-bold uppercase tracking-wide text-gray-400 sm:text-[11px]">
          {label}
        </span>
        <span className={`shrink-0 ${renk}`}>{icon}</span>
      </div>
      <div className={`mt-2 text-xl font-black tabular-nums sm:text-2xl ${renk}`}>{value}</div>
      <div className="mt-0.5 break-words text-[10px] text-gray-500 sm:text-[11px]">{hint}</div>
      {active && (
        <span className="mt-1.5 inline-flex rounded-full bg-[#2ED9A0]/15 px-2 py-0.5 text-[10px] font-black text-[#2ED9A0]">
          SeÃ§ili filtre
        </span>
      )}
    </button>
  );
};

/** Liste baÅŸlÄ±ÄŸÄ±nda tek kompakt arama kutusu; X ile anÄ±nda temizlenir. */
const KompaktArama: React.FC<{ value: string; onChange: (value: string) => void }> = ({
  value,
  onChange,
}) => (
  <div className="relative w-full sm:w-64">
    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-500" />
    <input
      value={value}
      onChange={(event) => onChange(normalizeSerialSearch(event.target.value))}
      placeholder="Barkod / Paket / Kart Ara"
      aria-label="Barkod, paket veya kart ara"
      className={`${inputCls} min-h-9 py-1.5 pl-8 pr-8 text-xs`}
    />
    {value && (
      <button
        type="button"
        onClick={() => onChange('')}
        title="AramayÄ± temizle"
        aria-label="AramayÄ± temizle"
        className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-gray-500 hover:text-[#2ED9A0]"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    )}
  </div>
);

export const KartDizgiScreen: React.FC<Props> = ({
  orders,
  parts,
  bom,
  araStok,
  currentUser,
  onReload,
  onShowToast,
}) => {
  const isStokAdmin = isStokAdminUser(currentUser);
  const canExecuteSteps = isStokAdmin || isDizgiExecutionUser(currentUser);
  const [talepOpen, setTalepOpen] = useState(false);
  const [talep, setTalep] = useState({
    selection: '',
    adet: '1',
    firmaSorumlu: DIZGI_FASON_VARSAYILAN,
    not: '',
  });
  const [talepSaving, setTalepSaving] = useState(false);

  const [qcTarget, setQcTarget] = useState<StokDizgi | null>(null);
  const [qcSelectedAktarim, setQcSelectedAktarim] = useState<number | null>(null);
  const [qcForm, setQcForm] = useState({ kabul: '', red: '0', redNot: '' });
  const [qcSaving, setQcSaving] = useState(false);

  const [araStokTarget, setAraStokTarget] = useState<DizgiAraStokBakiyesi | null>(null);
  const [araStokHedefPaket, setAraStokHedefPaket] = useState<StokDizgi | null>(null);
  const [araStokForm, setAraStokForm] = useState({ adet: '10', firma: DIZGI_FASON_VARSAYILAN, not: '' });
  const [araStokSaving, setAraStokSaving] = useState(false);
  /** Ã‡ift tÄ±klama korumasÄ±: state gÃ¼ncellenmeden gelen ikinci tÄ±klamayÄ± engeller. */
  const araStokSubmittingRef = useRef(false);
  const [smdBusyId, setSmdBusyId] = useState<string | null>(null);
  const [sonDipPaketi, setSonDipPaketi] = useState<DizgiAraStokCekSonucu | null>(null);

  // Manuel DIP ara stok ekleme: bakiye artÄ±rÄ±mÄ± + hareket geÃ§miÅŸi.
  const [araStokEkleOpen, setAraStokEkleOpen] = useState(false);
  const [araStokEkleForm, setAraStokEkleForm] = useState({
    selection: '',
    adet: '10',
    aciklama: '',
    kaynak: '',
  });
  const [araStokEkleSaving, setAraStokEkleSaving] = useState(false);
  const [sonAraStokEkle, setSonAraStokEkle] = useState<DizgiAraStokEkleSonucu | null>(null);

  // YÃ¶netim paneli: bÃ¶lÃ¼m ve salt okunur ek veriler.
  const [bolum, setBolum] = useState<DizgiBolum>('genel');
  const [kkDetaylar, setKkDetaylar] = useState<DizgiKkDetay[]>([]);
  const [araStokHareketleri, setAraStokHareketleri] = useState<DizgiAraStokHareketi[]>([]);
  const [ekVeriHatasi, setEkVeriHatasi] = useState<string | null>(null);

  // HÄ±zlÄ± filtre / detay Ã§ekmecesi: sayfa dÃ¼zenini deÄŸiÅŸtirmeyen salt UI durumu.
  const [hizliFiltre, setHizliFiltre] = useState<HizliFiltre>('hepsi');
  const [arama, setArama] = useState('');
  const [detayTarget, setDetayTarget] = useState<{ tur: 'order' | 'araStok'; id: string } | null>(null);
  const [etiketTarget, setEtiketTarget] = useState<{ tur: 'order' | 'araStok'; id: string } | null>(null);
  const [onayTarget, setOnayTarget] = useState<{
    baslik: string;
    aciklama: string;
    onayla: () => void;
  } | null>(null);

  const reloadRef = useRef(onReload);
  useEffect(() => {
    reloadRef.current = onReload;
  }, [onReload]);

  const bildirilenAraStokRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    orders.forEach((order) => {
      if (order.durum === 'smd_ara_stokta') bildirilenAraStokRef.current.add(order.id);
    });
  }, [orders]);

  // Dizgi AtÃ¶lyesi ekranÄ±ndaki SMD tamamlamalarÄ± admin ekranÄ±na canlÄ± dÃ¼ÅŸer ve
  // OneSignal / tarayÄ±cÄ± bildirimi + ses ile duyurulur. QC onayÄ± burada kalÄ±r.
  useEffect(() => {
    if (!isStokAdmin) return;
    return aboneDizgiPortal((kayit, eventType) => {
      // Besleme satÄ±rÄ± paket aÃ§Ä±lÄ±rken eklenir; SMD tamamlanmasÄ± UPDATE ile gelir.
      if (
        eventType !== 'DELETE' &&
        kayit.kayit_turu === 'paket' &&
        kayit.durum === 'smd_ara_stokta' &&
        kayit.dizgi_id &&
        !bildirilenAraStokRef.current.has(kayit.dizgi_id)
      ) {
        bildirilenAraStokRef.current.add(kayit.dizgi_id);
        playNotificationSound();
        notifyApp({
          type: 'status',
          category: 'dizgi',
          target: 'dip',
          title: 'SMD TamamlandÄ± â€” DIP Ara StoÄŸa AlÄ±ndÄ±',
          body: `${kayit.takip_kodu || 'Dizgi paketi'} Â· ${kayit.part_ad} Â· ${kayit.adet} adet`,
          actor: 'Dizgi AtÃ¶lyesi',
        });
      }
      void reloadRef.current();
    });
  }, [isStokAdmin]);

  // KK alanlarÄ± ve ara stok hareketleri mevcut listelerden ayrÄ± okunur;
  // veri yoksa ekran mevcut akÄ±ÅŸla Ã§alÄ±ÅŸmaya devam eder.
  const ordersImza = useMemo(
    () =>
      orders
        .map(
          (o) =>
            `${o.id}:${o.durum}:${o.updated_at ?? ''}:${o.completed_at ?? ''}:${o.kk_kabul_adet ?? ''}:${o.kk_red_adet ?? ''}:${o.kk_red_notu ?? ''}:${o.saglam_adet ?? ''}:${o.hatali_adet ?? ''}:${o.qc_yapan ?? ''}:${o.qc_notu ?? ''}:${o.durum_gecmisi?.length ?? 0}`
        )
        .join('|'),
    [orders]
  );

  useEffect(() => {
    if (!isStokAdmin) return;
    let iptalEdildi = false;
    // B5: okuma hatasÄ± boÅŸ sonuÃ§la karÄ±ÅŸtÄ±rÄ±lmaz; kullanÄ±cÄ±ya aÃ§Ä±k hata gÃ¶sterilir.
    Promise.allSettled([fetchDizgiKkDetaylari(), fetchDizgiAraStokHareketleri()]).then((results) => {
      if (iptalEdildi) return;
      const [kkSonuc, hareketSonuc] = results;
      const hatalar: string[] = [];
      if (kkSonuc.status === 'fulfilled') {
        setKkDetaylar(kkSonuc.value);
      } else {
        hatalar.push(kkSonuc.reason instanceof Error ? kkSonuc.reason.message : 'KK detaylarÄ± okunamadÄ±.');
      }
      if (hareketSonuc.status === 'fulfilled') {
        setAraStokHareketleri(hareketSonuc.value);
      } else {
        hatalar.push(hareketSonuc.reason instanceof Error ? hareketSonuc.reason.message : 'Ara stok hareketleri okunamadÄ±.');
      }
      setEkVeriHatasi(hatalar.length ? hatalar.join(' ') : null);
    });
    return () => {
      iptalEdildi = true;
    };
  }, [isStokAdmin, ordersImza]);

  // YalnÄ±zca PCB / Ekran / LED / RFID kartlarÄ±: stok ve reÃ§ete kayÄ±tlarÄ±nÄ±n birleÅŸimi.
  const secilebilirKartlar = useMemo(() => {
    const map = new Map<string, StokPart>();
    for (const part of parts) {
      if (part.aktif && dizgiUrunuMu(part)) map.set(part.id, part);
    }
    for (const row of bom) {
      const part = row.stok_parts;
      if (part && part.aktif !== false && dizgiUrunuMu(part)) map.set(part.id, part);
    }
    return [...map.values()].sort((a, b) =>
      dizgiUrunEtiketi(a).localeCompare(dizgiUrunEtiketi(b), 'tr')
    );
  }, [parts, bom]);

  const seciliKart = useMemo(() => {
    if (!talep.selection.startsWith('part:')) return null;
    const partId = talep.selection.slice('part:'.length);
    return secilebilirKartlar.find((p) => p.id === partId) || null;
  }, [talep.selection, secilebilirKartlar]);

  const seciliAraStokKart = useMemo(() => {
    if (!araStokEkleForm.selection.startsWith('part:')) return null;
    const partId = araStokEkleForm.selection.slice('part:'.length);
    return secilebilirKartlar.find((p) => p.id === partId) || null;
  }, [araStokEkleForm.selection, secilebilirKartlar]);

  const seciliAraStokBakiye = useMemo(
    () =>
      seciliAraStokKart
        ? araStok.find((row) => row.part_id === seciliAraStokKart.id) || null
        : null,
    [araStok, seciliAraStokKart]
  );

  const talepAdet = Math.max(0, Math.trunc(Number(talep.adet) || 0));
  const talepAraStok = useMemo(
    () => (seciliKart ? araStok.find((row) => row.part_id === seciliKart.id) || null : null),
    [araStok, seciliKart]
  );
  const talepDipAdet = Math.min(talepAdet, Math.max(0, Number(talepAraStok?.adet || 0)));
  const talepSmdAdet = Math.max(0, talepAdet - talepDipAdet);
  const ozet = useMemo(
    () =>
      dizgiOzetHesapla([
        ...orders.map((o) => ({
          adet: o.adet,
          durum: o.durum,
          saglam_adet: o.saglam_adet,
          kayit_turu: 'paket',
        })),
        ...araStok.map((row) => ({ adet: row.adet, kayit_turu: 'ara_stok' })),
      ]),
    [orders, araStok]
  );

  const panelDetayHaritasi = useMemo(
    () => new Map(kkDetaylar.map((detay) => [detay.id, detay])),
    [kkDetaylar]
  );

  /** v23 KK alanlarÄ±nÄ± + v33 DIP aktarÄ±mlarÄ±nÄ± paket listesine birleÅŸtirir. */
  const panelOrders = useMemo(
    () =>
      orders.map((order) => {
        const detay = panelDetayHaritasi.get(order.id);
        if (!detay) return order;
        return {
          ...order,
          // B6: eksik alanlar ana kayÄ±ttan gÃ¼venli ÅŸekilde tamamlanÄ±r.
          saglam_adet: order.saglam_adet ?? detay.saglam_adet,
          hatali_adet: order.hatali_adet ?? detay.hatali_adet ?? 0,
          qc_notu: order.qc_notu ?? detay.qc_notu,
          qc_yapan: order.qc_yapan ?? detay.qc_yapan,
          kk_kabul_adet: detay.kk_kabul_adet ?? order.kk_kabul_adet,
          kk_red_adet: detay.kk_red_adet ?? order.kk_red_adet,
          kk_red_notu: detay.kk_red_notu ?? order.kk_red_notu,
          // v33: DIP aktarÄ±m bilgileri
          dip_aktarilan_adet: detay.dip_aktarilan_adet ?? order.dip_aktarilan_adet,
          dip_aktarimlari: detay.dip_aktarimlari ?? order.dip_aktarimlari,
          updated_at: detay.updated_at ?? order.updated_at,
          completed_at: detay.completed_at ?? order.completed_at,
          durum_gecmisi: order.durum_gecmisi?.length
            ? order.durum_gecmisi
            : detay.durum_gecmisi,
        };
      }),
    [orders, panelDetayHaritasi]
  );

  const panelGirdiler = useMemo<DizgiKayitGirdisi[]>(
    () =>
      panelOrders.map((order) => ({
        id: order.id,
        takip_kodu: order.takip_kodu,
        part_id: order.part_id,
        part_ad: order.stok_parts?.ad || 'ParÃ§a',
        part_kod: order.stok_parts?.kod,
        adet: order.adet,
        durum: order.durum,
        saglam_adet: order.saglam_adet,
        hatali_adet: order.hatali_adet,
        kk_kabul_adet: order.kk_kabul_adet,
        kk_red_adet: order.kk_red_adet,
        kk_red_notu: order.kk_red_notu,
        qc_yapan: order.qc_yapan,
        durum_gecmisi: order.durum_gecmisi,
        created_at: order.created_at,
        updated_at: order.updated_at,
        completed_at: order.completed_at,
      })),
    [panelOrders]
  );

  const gecmisKayitlar = useMemo(
    () => dizgiGecmisKayitlari(panelGirdiler, araStokHareketleri),
    [panelGirdiler, araStokHareketleri]
  );
  const raporSatirlar = useMemo(
    () => dizgiRaporHesapla(panelGirdiler, araStok),
    [panelGirdiler, araStok]
  );
  const hazirStokSatirlar = useMemo(
    () => raporSatirlar.filter((satir) => satir.hazirStok > 0),
    [raporSatirlar]
  );
  const gecmisGosterilecek = useMemo<DizgiHareketKaydi[]>(
    () => gecmisKayitlar.slice(0, 300),
    [gecmisKayitlar]
  );
  const raporToplam = useMemo(
    () =>
      raporSatirlar.reduce(
        (toplam, satir) => ({
          talep: toplam.talep + satir.talep,
          smd: toplam.smd + satir.smd,
          dip: toplam.dip + satir.dip,
          araStok: toplam.araStok + satir.araStok,
          kabul: toplam.kabul + satir.kabul,
          red: toplam.red + satir.red,
          hazirStok: toplam.hazirStok + satir.hazirStok,
        }),
        { talep: 0, smd: 0, dip: 0, araStok: 0, kabul: 0, red: 0, hazirStok: 0 }
      ),
    [raporSatirlar]
  );
  const smdOrders = panelOrders.filter((order) => dizgiBolumGrubu(order.durum) === 'smd');
  const dipOrders = panelOrders.filter((order) => dizgiBolumGrubu(order.durum) === 'dip');
  const kkBekleyenOrders = panelOrders.filter((order) => order.durum === 'ewatt_devredildi');
  const redOrders = panelOrders.filter(
    (order) =>
      Math.max(0, Math.trunc(Number(order.kk_red_adet ?? order.hatali_adet) || 0)) > 0 &&
      (order.durum === 'stok_onaylandi' || order.durum === 'ewatt_devredildi')
  );

  const aramaMetni = arama.trim().toLocaleLowerCase('tr');

  /** KPI kartÄ± seÃ§iliyken alttaki liste yalnÄ±zca o duruma ait kayÄ±tlarÄ± gÃ¶sterir. */
  const hizliOrders = useMemo(
    () =>
      panelOrders.filter((order) => {
        if (hizliFiltre === 'araStok') return false;
        if (hizliFiltre === 'smd' && dizgiBolumGrubu(order.durum) !== 'smd') return false;
        if (hizliFiltre === 'kk' && order.durum !== 'ewatt_devredildi') return false;
        if (hizliFiltre === 'tamamlandi' && order.durum !== 'stok_onaylandi') return false;
        if (!aramaMetni) return true;
        const metin = `${order.takip_kodu} ${order.stok_parts?.ad || ''} ${order.stok_parts?.kod || ''}`
          .toLocaleLowerCase('tr');
        return metin.includes(aramaMetni);
      }),
    [panelOrders, hizliFiltre, aramaMetni]
  );

  const hizliAraStok = useMemo(
    () =>
      araStok.filter((row) => {
        if (hizliFiltre !== 'hepsi' && hizliFiltre !== 'araStok') return false;
        if (!aramaMetni) return true;
        const metin = `${row.part_ad} ${row.part_kod || ''} ${row.son_takip_kodu || ''}`
          .toLocaleLowerCase('tr');
        return metin.includes(aramaMetni);
      }),
    [araStok, hizliFiltre, aramaMetni]
  );

  const hizliFiltreDegistir = (filtre: HizliFiltre) => {
    setHizliFiltre((onceki) => (onceki === filtre ? 'hepsi' : filtre));
    setBolum('genel');
    setArama('');
  };

  const detayOrder =
    detayTarget?.tur === 'order' ? panelOrders.find((o) => o.id === detayTarget.id) || null : null;
  const detayAraStok =
    detayTarget?.tur === 'araStok' ? araStok.find((r) => r.id === detayTarget.id) || null : null;
  const detayPartId = detayOrder?.part_id || detayAraStok?.part_id;
  const detayHareketler = useMemo(
    () =>
      detayPartId
        ? araStokHareketleri.filter((hareket) => hareket.part_id === detayPartId)
        : [],
    [araStokHareketleri, detayPartId]
  );
  const etiketOrder =
    etiketTarget?.tur === 'order' ? panelOrders.find((o) => o.id === etiketTarget.id) || null : null;
  const etiketAraStok =
    etiketTarget?.tur === 'araStok' ? araStok.find((r) => r.id === etiketTarget.id) || null : null;

  const etiketYazdir = (tur: 'order' | 'araStok', id: string) => {
    setEtiketTarget({ tur, id });
    window.setTimeout(() => window.print(), 60);
  };

  const csvIndir = (dosyaAdi: string, icerik: string) => {
    const blob = new Blob([icerik], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = dosyaAdi;
    document.body.appendChild(link);
    link.click();
    link.remove();
    // B10: indirme tetiklendikten sonra URL gÃ¼venli ÅŸekilde serbest bÄ±rakÄ±lÄ±r.
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  };

  /** SMD / DIP / KK bÃ¶lÃ¼mlerinde paylaÅŸÄ±lan kompakt dizgi paketi satÄ±rÄ±. */
  const kompaktListe = (liste: StokDizgi[], tur: 'smd' | 'dip' | 'kk') => {
    if (liste.length === 0) {
      return <p className="text-xs text-gray-500">Bu aÅŸamada dizgi paketi yok.</p>;
    }
    return (
      <div className="space-y-2">
        {liste.map((order) => {
          const kod = parcaKodu(order.stok_parts);
          return (
            <div
              key={order.id}
              role="button"
              tabIndex={0}
              onClick={() => setDetayTarget({ tur: 'order', id: order.id })}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  setDetayTarget({ tur: 'order', id: order.id });
                }
              }}
              className="flex cursor-pointer flex-col justify-between gap-2 rounded-xl border border-gray-700/60 bg-gray-900/40 p-3 transition-colors hover:border-[#2ED9A0]/50 hover:bg-[#0e1b33]/60 sm:flex-row sm:items-center"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-black tabular-nums text-[#8FD3FF]">{order.takip_kodu}</span>
                  <KisaDurumRozeti durum={order.durum} />
                  {kod && <PartCodeBadge code={kod} />}
                </div>
                <div className="truncate text-xs font-bold text-white" title={order.stok_parts?.ad}>
                  {order.stok_parts?.ad || 'ParÃ§a'} Â· <span className="font-mono tabular-nums">{order.adet}</span> adet
                </div>
                <div className="text-[10px] text-gray-500">
                  {formatDateTime(order.created_at)} Â· {dizgiFirmaAdi(order.firma_sorumlu)}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2" onClick={(event) => event.stopPropagation()}>
                {tur === 'smd' && canExecuteSteps && order.durum === 'smd_diziliyor' && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        setOnayTarget({
                          baslik: 'Emin misiniz?',
                          aciklama: `${order.takip_kodu} doÄŸrudan DIP dizgiye devredilecek; DIP ara stok bakiyesine eklenmeyecek.`,
                          onayla: () => void handleSmdTamamla(order, 'direkt'),
                        })
                      }
                      disabled={smdBusyId === order.id}
                      className={btnPrimary}
                    >
                      <Truck className="h-3.5 w-3.5" /> Direkt DIP
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleSmdTamamla(order, 'ara_stok')}
                      disabled={smdBusyId === order.id}
                      className={btnSecondary}
                    >
                      <Layers3 className="h-3.5 w-3.5" /> Ara StoÄŸa Al
                    </button>
                  </>
                )}
                {tur === 'kk' && isStokAdmin && order.durum === 'ewatt_devredildi' && (
                  <button type="button" onClick={() => openQc(order)} className={btnPrimary}>
                    <ShieldCheck className="h-3.5 w-3.5" /> Kalite Kontrol Yap
                  </button>
                )}
                <ChevronRight className="h-4 w-4 shrink-0 text-gray-500" aria-hidden="true" />
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  const openTalep = () => {
    setTalep({ selection: '', adet: '1', firmaSorumlu: DIZGI_FASON_VARSAYILAN, not: '' });
    setTalepOpen(true);
  };

  const openAraStokEkle = () => {
    setAraStokEkleForm({ selection: '', adet: '10', aciklama: '', kaynak: '' });
    setSonAraStokEkle(null);
    setAraStokEkleOpen(true);
  };

  /** Manuel ara stok giriÅŸi: bakiyeyi artÄ±rÄ±r, hareket geÃ§miÅŸine yazar. */
  const handleAraStokEkle = async () => {
    if (!seciliAraStokKart) {
      onShowToast('Kart / model seÃ§imi zorunludur.', 'error');
      return;
    }
    const adet = Math.trunc(Number(araStokEkleForm.adet) || 0);
    if (adet <= 0) {
      onShowToast('Eklenecek adet 0â€™dan bÃ¼yÃ¼k olmalÄ±dÄ±r.', 'error');
      return;
    }
    setAraStokEkleSaving(true);
    try {
      const sonuc = await ekleDizgiAraStok({
        partId: seciliAraStokKart.id,
        adet,
        aciklama: araStokEkleForm.aciklama,
        kaynak: araStokEkleForm.kaynak,
        olusturan: currentUser.fullName || currentUser.email,
      });
      setSonAraStokEkle(sonuc);
      onShowToast(
        `${adet} adet ${sonuc.part_ad} DIP ara stoÄŸa eklendi. Yeni bakiye: ${sonuc.yeni_bakiye}.`,
        'success'
      );
      playNotificationSound();
      notifyApp({
        type: 'stock',
        category: 'dizgi',
        target: 'dip',
        title: 'DIP Ara StoÄŸa Manuel Ekleme',
        body: `${sonuc.part_ad}${sonuc.part_kod ? ` Â· ${sonuc.part_kod}` : ''} Â· +${adet} adet Â· Yeni bakiye: ${sonuc.yeni_bakiye}`,
        actor: currentUser.fullName || currentUser.email,
      });
      await onReload();
    } catch (err: any) {
      onShowToast(err?.message || 'DIP ara stoÄŸa adet eklenemedi.', 'error');
    } finally {
      setAraStokEkleSaving(false);
    }
  };

  /** Talep; ara stoka gÃ¶re DIP/SMD bÃ¶lÃ¼nÃ¼r. */
  const handleTalep = async () => {
    if (!talep.selection) { onShowToast('Kart seÃ§imi zorunludur.', 'error'); return; }
    if (talepAdet <= 0) { onShowToast('Adet 0â€™dan bÃ¼yÃ¼k olmalÄ±dÄ±r.', 'error'); return; }
    setTalepSaving(true);
    try {
      const firma = talep.firmaSorumlu || DIZGI_FASON_VARSAYILAN;
      const yapan = currentUser.fullName || currentUser.email;
      const items: { partId: string; adet: number; label: string }[] = [];

      if (seciliKart) {
        items.push({ partId: seciliKart.id, adet: talepAdet, label: parcaGorunenAd(seciliKart) });
      }

      if (items.length === 0) { onShowToast('Kart seÃ§imi zorunludur.', 'error'); return; }

      const ozet: string[] = [];
      for (const item of items) {
        const sonuc = await olusturDizgiUretimTalebi({
          partId: item.partId,
          adet: item.adet,
          firmaSorumlu: firma,
          not: talep.not,
        });
        const dagilim = [
          sonuc.smd_adet > 0 ? `${sonuc.smd_adet} SMD` : null,
          sonuc.dip_adet > 0 ? `${sonuc.dip_adet} DIP ara stoktan` : null,
        ].filter(Boolean);
        ozet.push(
          `${item.label}: ${sonuc.takip_kodu} Â· ${sonuc.adet} adet${
            dagilim.length ? ` (${dagilim.join(' + ')})` : ''
          }`
        );
        // Tek kayÄ±t / tek takip numarasÄ±: aÅŸamalar boyunca aynÄ± DZ-xxxxx kullanÄ±lÄ±r.
        notifyApp({
          type: 'order',
          category: 'dizgi',
          // Ä°lk adÄ±m SMD ise yalnÄ±z SMD atÃ¶lyesi, tamamÄ± ara stoktan ise DIP uyarÄ±lÄ±r.
          target: sonuc.smd_adet > 0 ? 'smd' : 'dip',
          title: 'Yeni Ãœretim Talebi â€” Tek Takip NumarasÄ±',
          body: `${sonuc.takip_kodu} Â· ${sonuc.part_ad} Â· ${sonuc.adet} adet Â· ${
            sonuc.smd_adet > 0 ? `${sonuc.smd_adet} adet SMD'de` : 'SMD yok'
          }${sonuc.dip_adet > 0 ? `, ${sonuc.dip_adet} adet DIP ara stoktan` : ''} Â· Kalan ara stok: ${sonuc.kalan_ara_stok}`,
          actor: yapan,
        });
      }

      onShowToast(`Ãœretim talebi oluÅŸturuldu: ${ozet.join(' | ')}`, 'success');
      playNotificationSound();
      setTalepOpen(false);
      await onReload();
    } catch (err: any) {
      onShowToast(err?.message || 'Ãœretim talebi oluÅŸturulamadÄ±.', 'error');
    } finally {
      setTalepSaving(false);
    }
  };

  const openQc = (order: StokDizgi) => {
    setQcTarget(order);
    // v33: EÄŸer pakette birden fazla 'ewatt_devredildi' aktarÄ±m varsa kullanÄ±cÄ± seÃ§sin,
    // tekse varsayÄ±lan olarak onu seÃ§.
    const aktarimlar = (order.dip_aktarimlari || []).filter(
      (a) => a.durum === 'ewatt_devredildi'
    );
    if (aktarimlar.length === 1) {
      setQcSelectedAktarim(aktarimlar[0].no);
      const adet = aktarimlar[0].adet;
      setQcForm({ kabul: String(adet), red: '0', redNot: '' });
    } else {
      setQcSelectedAktarim(null);
      setQcForm({ kabul: String(order.adet), red: '0', redNot: '' });
    }
  };

  const handleQc = async () => {
    if (!qcTarget) return;
    const kabul = Math.trunc(Number(qcForm.kabul) || 0);
    const red = Math.trunc(Number(qcForm.red) || 0);
    const redNot = qcForm.redNot.trim();
    // v33: AktarÄ±m bazlÄ± doÄŸrulama - seÃ§ili aktarÄ±mÄ±n adedi kadar olmalÄ±
    const hedefAktarim = qcTarget.dip_aktarimlari?.find(
      (a) => a.no === qcSelectedAktarim
    );
    const hedefAdet = hedefAktarim ? hedefAktarim.adet : qcTarget.adet;
    if (kabul <= 0) {
      onShowToast('Kabul edilen adet 0â€™dan bÃ¼yÃ¼k olmalÄ±dÄ±r.', 'error');
      return;
    }
    if (red < 0) {
      onShowToast('Red adedi negatif olamaz.', 'error');
      return;
    }
    if (kabul + red !== hedefAdet) {
      onShowToast(
        `Kabul + red adedi, aktarÄ±m adedine (${hedefAdet}) eÅŸit olmalÄ±dÄ±r.`,
        'error'
      );
      return;
    }
    if (red > 0 && !redNot) {
      onShowToast('Red adedi varsa red notu zorunludur.', 'error');
      return;
    }
    setQcSaving(true);
    try {
      const sonuc = await onaylaDizgiKk({
        id: qcTarget.id,
        kabulAdet: kabul,
        redAdet: red,
        redNot,
        yapan: currentUser.fullName || currentUser.email,
        aktarimNo: qcSelectedAktarim,
      });
      onShowToast(
        `${sonuc.takip_kodu} KK tamamlandÄ±. ${kabul} adet ana stoÄŸa alÄ±ndÄ±${red > 0 ? `, ${red} adet rededildi` : ''}.`,
        'success'
      );
      playNotificationSound();
      notifyApp({
        type: 'stock',
        category: 'dizgi',
        target: 'kk',
        title: 'KK Tamamlanma â€” Ana StoÄŸa AlÄ±ndÄ±',
        body: `${sonuc.takip_kodu} Â· ${sonuc.part_ad} Â· ${kabul} kabul / ${red} red${redNot ? ` Â· Red notu: ${redNot}` : ''} Â· Ana stoÄŸa ${kabul} adet giriÅŸi yapÄ±ldÄ±.`,
        actor: currentUser.fullName || currentUser.email,
      });
      setQcTarget(null);
      setQcSelectedAktarim(null);
      await onReload();
    } catch (err: any) {
      onShowToast(err?.message || 'Kalite kontrol kabul/red kaydedilemedi.', 'error');
    } finally {
      setQcSaving(false);
    }
  };

  const handleSmdTamamla = async (order: StokDizgi, secenek: 'direkt' | 'ara_stok') => {
    setSmdBusyId(order.id);
    try {
      await tamamlaDizgiSmd(order.public_token, secenek, null);
      const smdAdet = Math.max(
        0,
        order.adet - Math.max(0, Number(order.ara_stok_karsilanan_adet || 0))
      );
      onShowToast(
        secenek === 'direkt'
          ? `${order.takip_kodu} doÄŸrudan DIP dizgiye devredildi.`
          : `${order.takip_kodu} Â· ${smdAdet} adet DIP ara stoÄŸa alÄ±ndÄ±.`,
        'success'
      );
      notifyApp({
        type: 'order',
        category: 'dizgi',
        target: 'dip',
        title: secenek === 'direkt' ? 'SMD TamamlandÄ± â€” DIP Devri' : 'SMD TamamlandÄ± â€” DIP Ara StoÄŸa AlÄ±ndÄ±',
        body: `${order.takip_kodu} Â· ${smdAdet} adet Â· ${secenek === 'direkt' ? 'DoÄŸrudan DIP dizgiye devredildi.' : 'DIP ara stok bakiyesine eklendi.'}`,
        actor: currentUser.fullName || currentUser.email,
      });
      await onReload();
    } catch (err: any) {
      onShowToast(err?.message || 'SMD tamamlama kaydedilemedi.', 'error');
    } finally {
      setSmdBusyId(null);
    }
  };

  const openAraStok = (row: DizgiAraStokBakiyesi) => {
    setAraStokTarget(row);
    setAraStokForm({ adet: String(Math.min(10, row.adet)), firma: DIZGI_FASON_VARSAYILAN, not: '' });
    setSonDipPaketi(null);
    // v33: AynÄ± part iÃ§in 'smd_ara_stokta' paketi varsa hedef olarak Ã¶ner
    const hedef = panelOrders.find(
      (o) => o.part_id === row.part_id && o.durum === 'smd_ara_stokta'
    );
    setAraStokHedefPaket(hedef || null);
  };

  const handleAraStokCek = async () => {
    if (!araStokTarget || araStokSubmittingRef.current) return;
    const adet = Math.trunc(Number(araStokForm.adet) || 0);
    if (adet <= 0 || adet > araStokTarget.adet) {
      onShowToast(`Adet 1 ile ${araStokTarget.adet} arasÄ±nda olmalÄ±dÄ±r.`, 'error');
      return;
    }
    // Ã‡ift basmayÄ± Ã¶nlemek iÃ§in anÄ±nda loading=true
    araStokSubmittingRef.current = true;
    setAraStokSaving(true);
    try {
      const sonuc = await cekDizgiAraStok({
        partId: araStokTarget.part_id,
        adet,
        firmaSorumlu: araStokForm.firma,
        not: araStokForm.not,
        dizgiId: araStokHedefPaket?.id || undefined,
      });
      // BaÅŸarÄ±lÄ±: liste ve bakiyeleri yeniden yÃ¼kle
      await onReload();
      // Modal'Ä± otomatik kapat
      setAraStokTarget(null);
      setAraStokHedefPaket(null);
      setSonDipPaketi(null);
      // YeÅŸil baÅŸarÄ± toast'u
      onShowToast(
        araStokHedefPaket
          ? `${sonuc.takip_kodu} gÃ¼ncellendi Â· ${adet} adet aynÄ± pakete eklendi (aktarÄ±m #${sonuc.aktarim_no})`
          : `${sonuc.takip_kodu} oluÅŸturuldu Â· ${adet} adet DIP Dizgiye gÃ¶nderildi`,
        'success'
      );
      playNotificationSound();
      notifyApp({
        type: 'order',
        category: 'dizgi',
        target: 'dip',
        title: araStokHedefPaket
          ? 'DIP Ara Stoktan Mevcut Pakete Eklendi'
          : 'DIP Ara Stoktan DIP Dizgiye GÃ¶nderildi',
        body: `${sonuc.takip_kodu} Â· ${sonuc.part_ad} Â· ${adet} adet${
          araStokHedefPaket ? ` Â· AktarÄ±m #${sonuc.aktarim_no}` : ''
        } Â· Kalan ara stok: ${sonuc.kalan_bakiye}`,
        actor: currentUser.fullName || currentUser.email,
      });
    } catch (err: any) {
      onShowToast(err?.message || 'DIP ara stoktan adet Ã§ekilemedi.', 'error');
    } finally {
      araStokSubmittingRef.current = false;
      setAraStokSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-black text-white flex items-center gap-2">
            <ClipboardList className="w-5 h-5 text-[#2ED9A0]" />
            Kart Dizgi Takibi
          </h2>
          <p className="text-xs text-gray-400 mt-0.5">
            SMD â†’ DIP â†’ {DIZGI_ALICI_BIRIM}. Dizgi AtÃ¶lyesi aÅŸamalarÄ± uygulama iÃ§inden
            canlÄ± olarak ilerletir; EWatt devrinden sonra paket salt okunur.
          </p>
        </div>
        {isStokAdmin && (
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={openAraStokEkle} className={btnSecondary}>
              <Plus className="h-3.5 w-3.5" /> DIP Ara Stok Ekle
            </button>
            <button onClick={openTalep} className={btnPrimary}>
              + Yeni Ãœretim Talebi
            </button>
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiKart
          label="DIP Ara Stokta Bekleyen"
          value={ozet.araStoktaBekleyen}
          hint="SMD tamamlanmÄ±ÅŸ, DIP bekleyen"
          tone="amber"
          icon={<Layers3 className="w-5 h-5" />}
          active={hizliFiltre === 'araStok'}
          onClick={() => hizliFiltreDegistir('araStok')}
        />
        <KpiKart
          label="SMD'de Aktif"
          value={ozet.smdAktif}
          hint="Åu an SMD hattÄ±nda dizilen"
          tone="blue"
          icon={<ClipboardList className="w-5 h-5" />}
          active={hizliFiltre === 'smd'}
          onClick={() => hizliFiltreDegistir('smd')}
        />
        <KpiKart
          label="KK Bekleyen"
          value={ozet.kkBekleyen}
          hint={`Aktif DIP'te olan: ${ozet.aktifDip} adet`}
          tone={ozet.kkBekleyen > 0 ? 'amber' : 'green'}
          icon={<ShieldCheck className="w-5 h-5" />}
          active={hizliFiltre === 'kk'}
          onClick={() => hizliFiltreDegistir('kk')}
        />
        <KpiKart
          label="Tamamlanan / Ana StoÄŸa AlÄ±nan"
          value={ozet.tamamlanan}
          hint="KK geÃ§ip stoÄŸa giren net adet"
          tone="green"
          icon={<CheckCircle2 className="w-5 h-5" />}
          active={hizliFiltre === 'tamamlandi'}
          onClick={() => hizliFiltreDegistir('tamamlandi')}
        />
      </div>

      {hizliFiltre !== 'hepsi' && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#2ED9A0]/30 bg-[#2ED9A0]/10 px-3 py-2">
          <span className="text-[11px] font-bold text-gray-300">
            HÄ±zlÄ± filtre: <b className="text-[#2ED9A0]">{HIZLI_FILTRE_ETIKET[hizliFiltre]}</b>
          </span>
          <button
            type="button"
            onClick={() => {
              setHizliFiltre('hepsi');
              setArama('');
            }}
            className={btnSecondary}
          >
            <X className="h-3.5 w-3.5" /> TÃ¼mÃ¼nÃ¼ GÃ¶ster
          </button>
        </div>
      )}

      <div className={`${cardCls} p-2 sm:p-3`}>
        <div className="flex flex-wrap gap-1.5">
          {DIZGI_BOLUMLER.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setHizliFiltre('hepsi');
                setArama('');
                setBolum(item.id);
              }}
              className={`rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition-colors ${
                bolum === item.id
                  ? 'bg-[#2ED9A0]/15 text-[#2ED9A0] ring-1 ring-[#2ED9A0]/30'
                  : 'text-gray-400 hover:bg-gray-800/60 hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {ekVeriHatasi && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
          Ek veri okunamadÄ±; mevcut paket verileri gÃ¶steriliyor. {ekVeriHatasi}
        </div>
      )}

      {bolum === 'genel' && hizliFiltre === 'hepsi' && (
        <div className={`${cardCls} p-3 sm:p-4`}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-black text-white">
                <ClipboardList className="h-4 w-4 text-[#2ED9A0]" /> Ãœretim Talepleri
              </h3>
              <p className="mt-0.5 text-[11px] text-gray-400">
                Model ve adet bazlÄ± talepler; DIP ara stoktan karÅŸÄ±lanan kÄ±sÄ±m otomatik ayrÄ±lÄ±r.
              </p>
            </div>
            <span className="text-[10px] text-gray-500">
              Son {Math.min(8, panelOrders.length)} talep Â· toplam {panelOrders.length}
            </span>
          </div>
          {panelOrders.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-[11px]">
                <thead className="text-left text-gray-500">
                  <tr className="border-b border-gray-800">
                    <th className="py-2 pr-3 whitespace-nowrap">Talep Tarihi</th>
                    <th className="py-2 pr-3 whitespace-nowrap">Takip No</th>
                    <th className="py-2 pr-3">Kart / Model</th>
                    <th className="py-2 pr-3 text-right">Adet</th>
                    <th className="py-2 pr-3">Durum</th>
                    <th className="py-2 pr-3">Sorumlu</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-800/70 text-gray-300">
                  {[...panelOrders]
                    .sort((a, b) => b.created_at.localeCompare(a.created_at))
                    .slice(0, 8)
                    .map((order) => {
                      const kartKodu = parcaKodu(order.stok_parts);
                      const kartAd = `${order.stok_parts ? parcaGorunenAd(order.stok_parts) : 'ParÃ§a'}${kartKodu ? ` Â· ${kartKodu}` : ''}`;
                      return (
                        <tr
                          key={order.id}
                          onClick={() => setDetayTarget({ tur: 'order', id: order.id })}
                          className="cursor-pointer transition-colors hover:bg-[#0e1b33]/50"
                        >
                          <td className="py-2 pr-3 font-mono text-gray-500 tabular-nums whitespace-nowrap">{formatDateTime(order.created_at)}</td>
                          <td className="py-2 pr-3 font-mono text-[#8FD3FF] tabular-nums whitespace-nowrap">{order.takip_kodu}</td>
                          <td className="py-2 pr-3 max-w-[14rem] truncate" title={kartAd}>
                            {kartAd}
                          </td>
                          <td className="py-2 pr-3 text-right font-mono font-bold tabular-nums text-white">{order.adet}</td>
                          <td className="py-2 pr-3"><KisaDurumRozeti durum={order.durum} /></td>
                          <td className="py-2 max-w-[10rem] truncate" title={dizgiFirmaAdi(order.firma_sorumlu)}>
                            {dizgiFirmaAdi(order.firma_sorumlu)}
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-xs text-gray-500">Ãœretim talebi yok.</p>
          )}
        </div>
      )}

      {hizliFiltre === 'hepsi' && (bolum === 'genel' || bolum === 'ara') && (
      <div className={`${cardCls} p-3 sm:p-4`}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-black text-white">
              <Layers3 className="h-4 w-4 text-[#2ED9A0]" />
              DIP Ara Stok &amp; SÃ¼reÃ§ Ã–zeti
            </h3>
            <p className="mt-0.5 text-[11px] text-gray-400">
              Ãœretim talebi mevcut ara stoka gÃ¶re DIP ve SMD hatlarÄ±na otomatik bÃ¶lÃ¼nÃ¼r; isterseniz bakiyeden manuel DIP de baÅŸlatabilirsiniz.
            </p>
          </div>
          <span className="rounded-lg border border-[#2D9CDB]/25 bg-[#0e1b33]/60 px-2 py-1 text-[10px] font-bold text-[#8FD3FF]">
            Dizgi AtÃ¶lyesi ile canlÄ±
          </span>
        </div>
        {araStok.length > 0 ? (
          <div className="mt-3 space-y-2">
            {araStok.map((row) => (
              <div
                key={row.id}
                role="button"
                tabIndex={0}
                onClick={() => setDetayTarget({ tur: 'araStok', id: row.id })}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    setDetayTarget({ tur: 'araStok', id: row.id });
                  }
                }}
                className="flex cursor-pointer flex-col gap-3 rounded-xl border border-gray-700/60 bg-gray-900/40 p-3 transition-colors hover:border-[#2ED9A0]/50 hover:bg-[#0e1b33]/60 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-2"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="min-w-0 flex-1 sm:flex-none">
                      <div className="whitespace-nowrap text-[10px] font-bold uppercase tracking-wide text-gray-500">
                        Tam Model / Kart Ä°smi
                      </div>
                      <div className="break-words text-xs font-black text-white" title={row.part_ad || 'ParÃ§a'}>
                        {row.part_ad?.trim() || 'ParÃ§a'}
                      </div>
                    </div>
                    <KisaDurumRozeti durum="smd_ara_stokta" />
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[10px] text-gray-500 sm:mt-1 sm:flex sm:flex-wrap sm:items-center sm:gap-2">
                    <div className="flex min-w-0 items-baseline gap-1">
                      <span className="whitespace-nowrap">Kart Kodu:</span>
                      {row.part_kod?.trim() ? (
                        <span
                          className="truncate font-mono font-bold text-amber-300"
                          title={row.part_kod}
                        >
                          {row.part_kod}
                        </span>
                      ) : (
                        <span className="font-mono font-bold">â€”</span>
                      )}
                    </div>
                    <div className="flex min-w-0 items-baseline gap-1">
                      <span className="whitespace-nowrap font-mono tabular-nums text-gray-500">Son SMD paketi:</span>
                      <span className="truncate font-mono tabular-nums text-gray-400" title={row.son_takip_kodu || 'â€”'}>
                        {row.son_takip_kodu || 'â€”'}
                      </span>
                    </div>
                  </div>
                </div>
                <div
                  className="flex w-full flex-col gap-2 border-t border-gray-800/60 pt-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center sm:border-0 sm:pt-0"
                  onClick={(event) => event.stopPropagation()}
                >
                  <div className="flex items-center justify-between gap-2 sm:block sm:text-right">
                    <div className="whitespace-nowrap text-[10px] font-bold uppercase tracking-wide text-gray-500">Kalan Adet</div>
                    <span className="rounded-lg bg-amber-500/10 px-2 py-1 text-xs font-black tabular-nums text-amber-400">
                      {row.adet} adet
                    </span>
                  </div>
                  {isStokAdmin && (
                    <button
                      type="button"
                      onClick={() => openAraStok(row)}
                      disabled={Number(row.adet) <= 0}
                      title={
                        Number(row.adet) <= 0
                          ? 'Ara stok bakiyesi 0 adet; DIP baÅŸlatÄ±lamaz.'
                          : 'Ara stoktan DIP Dizgiye gÃ¶nder â€” paket "Teslim Bekliyor" durumunda aÃ§Ä±lÄ±r'
                      }
                      className={`${btnPrimary} w-full justify-center disabled:bg-gray-700 disabled:text-gray-400 sm:w-auto`}
                    >
                      <Truck className="h-3.5 w-3.5" /> DIP Dizgiye GÃ¶nder
                    </button>
                  )}
                  <ChevronRight className="hidden h-4 w-4 shrink-0 text-gray-500 sm:block" aria-hidden="true" />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="mt-3 text-xs text-gray-500">
            DIP ara stok bakiyesi bulunmuyor.
          </p>
        )}
      </div>
      )}

      {bolum === 'ara' && (
        <div className={`${cardCls} p-3 sm:p-4`}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-black text-white">
                <History className="h-4 w-4 text-[#2ED9A0]" /> Ara Stok Hareket GeÃ§miÅŸi
              </h3>
              <p className="mt-0.5 text-[10px] text-gray-500">
                TÃ¼m ara stok hareketleri listelenir.
              </p>
            </div>
            <span className="text-[10px] text-gray-500">{araStokHareketleri.length} kayÄ±t</span>
          </div>
          {araStokHareketleri.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-[11px]">
                <thead className="text-left text-gray-500">
                  <tr className="border-b border-gray-800">
                    <th className="py-2 pr-3 whitespace-nowrap">Tarih / Saat</th>
                    <th className="py-2 pr-3">Kart / Model</th>
                    <th className="py-2 pr-3">Ä°ÅŸlem</th>
                    <th className="py-2 pr-3 text-right">Adet</th>
                    <th className="py-2 pr-3 whitespace-nowrap">Takip No</th>
                    <th className="py-2">Yapan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-800/70 text-gray-300">
                  {araStokHareketleri.map((hareket) => {
                    const kartAd = `${hareket.stok_parts?.ad || 'ParÃ§a'}${hareket.stok_parts?.kod ? ` Â· ${hareket.stok_parts.kod}` : ''}`;
                    const islem = hareket.neden === 'smd_tamamlandi'
                      ? 'SMD tamamlandÄ± â€” ara stoÄŸa alÄ±ndÄ±'
                      : hareket.neden === 'dipye_gonderildi'
                        ? 'Ara stoktan DIP dizgiye gÃ¶nderildi'
                        : 'Ara stok dÃ¼zeltmesi';
                    return (
                      <tr key={hareket.id}>
                        <td className="py-2 pr-3 font-mono tabular-nums text-gray-500 whitespace-nowrap">{formatDateTime(hareket.created_at)}</td>
                        <td className="py-2 pr-3 max-w-[13rem] truncate" title={kartAd}>{kartAd}</td>
                        <td className="py-2 pr-3 max-w-[14rem] truncate" title={islem}>{islem}</td>
                        <td className={`py-2 pr-3 text-right font-mono tabular-nums font-bold ${hareket.miktar > 0 ? 'text-emerald-300' : 'text-amber-300'}`}>
                          {hareket.miktar > 0 ? '+' : ''}{hareket.miktar}
                        </td>
                        <td className="py-2 pr-3 font-mono tabular-nums text-[#8FD3FF] whitespace-nowrap">{hareket.takip_kodu || 'â€”'}</td>
                        <td className="py-2 max-w-[10rem] truncate" title={hareket.olusturan ? dizgiFirmaAdi(hareket.olusturan) : 'â€”'}>
                          {hareket.olusturan ? dizgiFirmaAdi(hareket.olusturan) : 'â€”'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-xs text-gray-500">Ara stok hareketi yok.</p>
          )}
        </div>
      )}

      {bolum === 'genel' && (
        <div className={`${cardCls} overflow-hidden`}>
          <div className="flex flex-col gap-2 border-b border-gray-800/80 p-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <h3 className="flex items-center gap-2 text-sm font-black text-white">
                <ClipboardList className="h-4 w-4 text-[#2ED9A0]" />
                {hizliFiltre === 'hepsi' ? 'Dizgi Paketleri' : HIZLI_FILTRE_ETIKET[hizliFiltre]}
              </h3>
              <p className="mt-0.5 text-[10px] tabular-nums text-gray-500">
                {hizliFiltre === 'araStok'
                  ? `${hizliAraStok.length} ara stok bakiyesi`
                  : `${hizliOrders.length} dizgi paketi`}
                {aramaMetni ? ` Â· â€œ${arama.trim()}â€ aramasÄ±` : ''}
              </p>
            </div>
            <KompaktArama value={arama} onChange={setArama} />
          </div>

          {hizliFiltre === 'araStok' ? (
            <div className="divide-y divide-gray-800/80">
              {hizliAraStok.length === 0 ? (
                <p className="p-4 text-xs text-gray-500">DIP ara stok bakiyesi bulunmuyor.</p>
              ) : (
                hizliAraStok.map((row) => (
                  <div
                    key={row.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => setDetayTarget({ tur: 'araStok', id: row.id })}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        setDetayTarget({ tur: 'araStok', id: row.id });
                      }
                    }}
                    className="flex cursor-pointer flex-col gap-3 p-3 transition-colors hover:bg-[#0e1b33]/50 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-2 sm:p-4"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="min-w-0 flex-1 sm:flex-none">
                          <div className="whitespace-nowrap text-[10px] font-bold uppercase tracking-wide text-gray-500">
                            Tam Model / Kart Ä°smi
                          </div>
                          <b className="break-words text-xs text-white" title={row.part_ad || 'ParÃ§a'}>
                            {row.part_ad?.trim() || 'ParÃ§a'}
                          </b>
                        </div>
                        <KisaDurumRozeti durum="smd_ara_stokta" />
                      </div>
                      <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[10px] text-gray-500 sm:mt-1 sm:flex sm:flex-wrap sm:items-center sm:gap-2">
                        <div className="flex min-w-0 items-baseline gap-1">
                          <span className="whitespace-nowrap">Kart Kodu:</span>
                          {row.part_kod?.trim() ? (
                            <span className="truncate font-mono font-bold text-amber-300" title={row.part_kod}>
                              {row.part_kod}
                            </span>
                          ) : (
                            <span className="font-mono font-bold">â€”</span>
                          )}
                        </div>
                        <div className="flex min-w-0 items-baseline gap-1">
                          <span className="whitespace-nowrap font-mono tabular-nums text-gray-500">Son SMD paketi:</span>
                          <span className="truncate font-mono tabular-nums text-gray-400" title={row.son_takip_kodu || 'â€”'}>
                            {row.son_takip_kodu || 'â€”'}
                          </span>
                        </div>
                      </div>
                    </div>
                    <div
                      className="flex w-full flex-col gap-2 border-t border-gray-800/60 pt-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center sm:border-0 sm:pt-0"
                      onClick={(event) => event.stopPropagation()}
                    >
                      <div className="flex items-center justify-between gap-2 sm:block sm:text-right">
                        <div className="whitespace-nowrap text-[10px] font-bold uppercase tracking-wide text-gray-500">Kalan Adet</div>
                        <span className="rounded-lg bg-amber-500/10 px-2 py-1 text-xs font-black tabular-nums text-amber-400">
                          {row.adet} adet
                        </span>
                      </div>
                      {isStokAdmin && (
                        <button
                          type="button"
                          onClick={() => openAraStok(row)}
                          disabled={Number(row.adet) <= 0}
                          title={
                            Number(row.adet) <= 0
                              ? 'Ara stok bakiyesi 0 adet; DIP baÅŸlatÄ±lamaz.'
                              : 'Ara stoktan DIP Dizgiye gÃ¶nder â€” paket "Teslim Bekliyor" durumunda aÃ§Ä±lÄ±r'
                          }
                          className={`${btnPrimary} w-full justify-center disabled:bg-gray-700 disabled:text-gray-400 sm:w-auto`}
                        >
                          <Truck className="h-3.5 w-3.5" /> DIP Dizgiye GÃ¶nder
                        </button>
                      )}
                      <ChevronRight className="hidden h-4 w-4 shrink-0 text-gray-500 sm:block" aria-hidden="true" />
                    </div>
                  </div>
                ))
              )}
            </div>
          ) : hizliOrders.length === 0 ? (
            <EmptyState
              icon={<ClipboardList className="w-8 h-8" />}
              title={aramaMetni ? 'Aramayla eÅŸleÅŸen dizgi paketi yok' : 'Bu filtrede dizgi paketi yok'}
              description="Filtreyi kaldÄ±rmak iÃ§in â€œTÃ¼mÃ¼nÃ¼ GÃ¶sterâ€ rozetini kullanÄ±n."
              action={
                <button
                  type="button"
                  onClick={() => {
                    setHizliFiltre('hepsi');
                    setArama('');
                  }}
                  className={btnSecondary}
                >
                  <X className="h-3.5 w-3.5" /> TÃ¼mÃ¼nÃ¼ GÃ¶ster
                </button>
              }
            />
          ) : (
            <div className="divide-y divide-gray-800/80">
              {hizliOrders.map((order) => {
              const kod = parcaKodu(order.stok_parts);
              const partName = order.stok_parts?.ad || 'ParÃ§a';
              return (
                <div
                  key={order.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => setDetayTarget({ tur: 'order', id: order.id })}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      setDetayTarget({ tur: 'order', id: order.id });
                    }
                  }}
                  className="cursor-pointer space-y-2 p-3 transition-colors hover:bg-[#0e1b33]/50 sm:p-4"
                >
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex w-full min-w-0 flex-wrap items-center gap-2">
                      <span className="inline-flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] font-bold text-gray-500">Dizgi Paketi No:</span>
                        <span className="font-mono text-sm font-black tabular-nums text-[#8FD3FF]">
                          {order.takip_kodu}
                        </span>
                      </span>
                      <KisaDurumRozeti durum={order.durum} />
                      {order.durum === 'stok_onaylandi' && (
                        <>
                          <span className="inline-flex rounded-full border border-emerald-500/40 bg-emerald-950/50 px-2 py-0.5 text-[11px] font-bold tabular-nums text-emerald-300">
                            {order.kk_kabul_adet ?? order.saglam_adet ?? 0} kabul /{' '}
                            {order.kk_red_adet ?? order.hatali_adet ?? 0} red
                          </span>
                          {order.qc_yapan && (
                            <Badge tone="blue">KK: {dizgiFirmaAdi(order.qc_yapan)}</Badge>
                          )}
                        </>
                      )}
                      {Math.max(0, Math.trunc(Number(order.kk_red_adet ?? 0) || 0)) > 0 && (
                        <Badge tone="red">Red / Tamir</Badge>
                      )}
                    </div>
                    <div
                      className="flex w-full min-w-0 flex-wrap items-center justify-end gap-2"
                      onClick={(event) => event.stopPropagation()}
                    >
                      {isStokAdmin && order.durum === 'ewatt_devredildi' && (
                        <button type="button" onClick={() => openQc(order)} className={btnPrimary}>
                          <ShieldCheck className="w-3.5 h-3.5" /> Kalite Kontrol Yap
                        </button>
                      )}
                      {canExecuteSteps && order.durum === 'smd_diziliyor' && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              setOnayTarget({
                                baslik: 'Emin misiniz?',
                                aciklama: `${order.takip_kodu} doÄŸrudan DIP dizgiye devredilecek; DIP ara stok bakiyesine eklenmeyecek.`,
                                onayla: () => void handleSmdTamamla(order, 'direkt'),
                              })
                            }
                            disabled={smdBusyId === order.id}
                            className={btnPrimary}
                            title="TÃ¼m adedi beklemeden doÄŸrudan DIP dizgiye devreder."
                          >
                            <Truck className="w-3.5 h-3.5" /> Direkt DIP
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleSmdTamamla(order, 'ara_stok')}
                            disabled={smdBusyId === order.id}
                            className={btnSecondary}
                            title="Tamamlanan adedi DIP ara stok bakiyesine ekler."
                          >
                            <Layers3 className="w-3.5 h-3.5" /> Ara StoÄŸa Al
                          </button>
                        </>
                      )}
                      <ChevronRight className="h-4 w-4 shrink-0 text-gray-500" aria-hidden="true" />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-2 text-xs text-gray-300">
                    <div className="min-w-0">
                      <div className="text-[11px] text-gray-500">ÃœrÃ¼n / Kart Kodu</div>
                      <div className="mt-0.5">
                        {kod ? (
                          <PartCodeBadge code={kod} />
                        ) : (
                          <b className="text-white">â€”</b>
                        )}
                      </div>
                    </div>
                    <div className="min-w-0">
                      <div className="text-[11px] text-gray-500">ÃœrÃ¼n / Kart AdÄ±</div>
                      <b className="mt-0.5 block break-words text-white">{partName}</b>
                    </div>
                    <div className="min-w-0">
                      <div className="text-[11px] text-gray-500">Adet</div>
                      <b className="mt-0.5 block font-mono tabular-nums text-white">{order.adet}</b>
                    </div>
                    <div className="min-w-0">
                      <div className="text-[11px] text-gray-500">Dizgi SÃ¼reci</div>
                      <b className="mt-0.5 block break-words text-white">
                        {dizgiFirmaAdi(order.firma_sorumlu)}
                      </b>
                    </div>
                    <div className="min-w-0 sm:col-span-2 lg:col-span-2">
                      <div className="text-[11px] text-gray-500">OluÅŸturulma</div>
                      <div className="mt-0.5 font-mono text-xs tabular-nums text-gray-400">
                        {formatDateTime(order.created_at)}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
            </div>
          )}
        </div>
      )}

      {bolum === 'smd' && (
        <div className={`${cardCls} p-3 sm:p-4`}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-sm font-black text-white">
              <Layers3 className="h-4 w-4 text-[#8FD3FF]" /> SMD AÅŸama Takibi
            </h3>
            <span className="text-[10px] text-gray-500">{smdOrders.length} dizgi paketi</span>
          </div>
          {kompaktListe(smdOrders, 'smd')}
        </div>
      )}

      {bolum === 'dip' && (
        <div className={`${cardCls} p-3 sm:p-4`}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-sm font-black text-white">
              <Truck className="h-4 w-4 text-amber-400" /> DIP AÅŸama Takibi
            </h3>
            <span className="text-[10px] text-gray-500">{dipOrders.length} dizgi paketi</span>
          </div>
          {kompaktListe(dipOrders, 'dip')}
        </div>
      )}

      {bolum === 'kk' && (
        <div className="space-y-3">
          <div className={`${cardCls} p-3 sm:p-4`}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-sm font-black text-white">
                <ShieldCheck className="h-4 w-4 text-[#2ED9A0]" /> Kalite Kontrol â€” Onay Bekleyen
              </h3>
              <span className="text-[10px] text-gray-500">{kkBekleyenOrders.length} paket</span>
            </div>
            {kompaktListe(kkBekleyenOrders, 'kk')}
          </div>
          <div className={`${cardCls} p-3 sm:p-4`}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-sm font-black text-white">
                <Wrench className="h-4 w-4 text-red-400" /> Red / Tamir Takibi
              </h3>
              <span className="text-[10px] text-gray-500">{redOrders.length} kayÄ±t</span>
            </div>
            {redOrders.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[860px] text-[11px]">
                  <thead className="text-left text-gray-500">
                    <tr className="border-b border-gray-800">
                      <th className="py-2 pr-3 whitespace-nowrap">Takip No</th>
                      <th className="py-2 pr-3">Kart / Model</th>
                      <th className="py-2 pr-3 text-right">Kabul</th>
                      <th className="py-2 pr-3 text-right">Red</th>
                      <th className="py-2 pr-3">Red Notu</th>
                      <th className="py-2 pr-3">KK Yapan</th>
                      <th className="py-2 whitespace-nowrap">Tarih</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-800/70 text-gray-300">
                    {redOrders.map((order) => (
                      <tr key={order.id}>
                        <td className="py-2 pr-3 font-mono tabular-nums text-[#8FD3FF] whitespace-nowrap">{order.takip_kodu}</td>
                        <td className="py-2 pr-3 max-w-[12rem] truncate" title={order.stok_parts?.ad || 'ParÃ§a'}>{order.stok_parts?.ad || 'ParÃ§a'}</td>
                        <td className="py-2 pr-3 text-right font-mono tabular-nums text-emerald-300">
                          {order.kk_kabul_adet ?? order.saglam_adet ?? 0}
                        </td>
                        <td className="py-2 pr-3 text-right font-mono tabular-nums font-bold text-red-300">
                          {order.kk_red_adet ?? order.hatali_adet ?? 0}
                        </td>
                        <td className="py-2 pr-3 max-w-[14rem] truncate italic text-red-200/80" title={order.kk_red_notu || 'â€”'}>{order.kk_red_notu || 'â€”'}</td>
                        <td className="py-2 pr-3 max-w-[10rem] truncate" title={order.qc_yapan ? dizgiFirmaAdi(order.qc_yapan) : 'â€”'}>{order.qc_yapan ? dizgiFirmaAdi(order.qc_yapan) : 'â€”'}</td>
                        <td className="py-2 font-mono tabular-nums text-gray-500 whitespace-nowrap">
                          {formatDateTime(order.completed_at || order.updated_at || order.created_at)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-xs text-gray-500">Red / tamir kaydÄ± yok.</p>
            )}
          </div>
        </div>
      )}

      {bolum === 'hazir' && (
        <div className={`${cardCls} p-3 sm:p-4`}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-black text-white">
                <PackageCheck className="h-4 w-4 text-[#2ED9A0]" /> HazÄ±r Kart Stoku
              </h3>
              <p className="mt-0.5 text-[11px] text-gray-400">
                KK onayÄ±ndan geÃ§en paketlerden tÃ¼retilir; stok yazÄ±mÄ± mevcut RPC akÄ±ÅŸÄ±nda kalÄ±r.
              </p>
            </div>
            <span className="text-[10px] text-gray-500">{hazirStokSatirlar.length} kart / model</span>
          </div>
          {hazirStokSatirlar.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-[11px]">
                <thead className="text-left text-gray-500">
                  <tr className="border-b border-gray-800">
                    <th className="py-2 pr-3">Kart / Model</th>
                    <th className="py-2 pr-3">Kod</th>
                    <th className="py-2 pr-3 text-right whitespace-nowrap">HazÄ±r Stok</th>
                    <th className="py-2 pr-3 text-right whitespace-nowrap">Toplam Talep</th>
                    <th className="py-2 pr-3 text-right">Red</th>
                    <th className="py-2 text-right whitespace-nowrap">StoÄŸa AlÄ±nan Net</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-800/70 text-gray-300">
                  {hazirStokSatirlar.map((satir) => (
                    <tr key={satir.part_id}>
                      <td className="py-2 pr-3 font-bold text-white max-w-[14rem] truncate" title={satir.part_ad}>{satir.part_ad}</td>
                      <td className="py-2 pr-3 font-mono tabular-nums text-[#8FD3FF] whitespace-nowrap">{satir.part_kod || 'â€”'}</td>
                      <td className="py-2 pr-3 text-right font-mono tabular-nums font-black text-emerald-300">{satir.hazirStok}</td>
                      <td className="py-2 pr-3 text-right font-mono tabular-nums">{satir.talep}</td>
                      <td className="py-2 pr-3 text-right font-mono tabular-nums text-red-300">{satir.red}</td>
                      <td className="py-2 text-right font-mono tabular-nums text-emerald-200">{satir.tamamlanan}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-xs text-gray-500">OnaylÄ± hazÄ±r kart stoÄŸu yok.</p>
          )}
        </div>
      )}

      {bolum === 'gecmis' && (
        <div className={`${cardCls} p-3 sm:p-4`}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-black text-white">
                <History className="h-4 w-4 text-[#8FD3FF]" /> Ãœretim GeÃ§miÅŸi
              </h3>
              <p className="mt-0.5 text-[11px] text-gray-400">
                Paket adÄ±mlarÄ±, ara stok hareketleri ve KK sonuÃ§larÄ± tek listede.
              </p>
            </div>
            <button
              type="button"
              onClick={() => csvIndir('kart-dizgi-uretim-gecmisi.csv', dizgiGecmisCsv(gecmisKayitlar))}
              className={btnSecondary}
              disabled={gecmisKayitlar.length === 0}
            >
              <Download className="h-3.5 w-3.5" /> GeÃ§miÅŸi Ä°ndir
            </button>
          </div>
          {gecmisGosterilecek.length > 0 ? (
            <>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[960px] text-[11px]">
                  <thead className="text-left text-gray-500">
                    <tr className="border-b border-gray-800">
                      <th className="py-2 pr-3 whitespace-nowrap">Tarih / Saat</th>
                      <th className="py-2 pr-3 whitespace-nowrap">Takip No</th>
                      <th className="py-2 pr-3">Kart / Model</th>
                      <th className="py-2 pr-3">Ä°ÅŸlem</th>
                      <th className="py-2 pr-3 text-right">Adet</th>
                      <th className="py-2 pr-3">Yapan</th>
                      <th className="py-2 pr-3">Not</th>
                      <th className="py-2">Kaynak</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-800/70 text-gray-300">
                    {gecmisGosterilecek.map((kayit) => (
                      <tr key={kayit.id}>
                        <td className="py-2 pr-3 font-mono tabular-nums text-gray-500 whitespace-nowrap">{formatDateTime(kayit.zaman)}</td>
                        <td className="py-2 pr-3 font-mono tabular-nums text-[#8FD3FF] whitespace-nowrap">{kayit.takip_kodu || 'â€”'}</td>
                        <td className="py-2 pr-3 max-w-[12rem] truncate" title={kayit.part_ad}>{kayit.part_ad}</td>
                        <td className="py-2 pr-3 max-w-[14rem] truncate" title={kayit.asama}>{kayit.asama}</td>
                        <td className="py-2 pr-3 text-right font-mono tabular-nums">{kayit.adet ?? 'â€”'}</td>
                        <td className="py-2 pr-3 max-w-[10rem] truncate" title={kayit.yapan ? dizgiFirmaAdi(kayit.yapan) : 'â€”'}>{kayit.yapan ? dizgiFirmaAdi(kayit.yapan) : 'â€”'}</td>
                        <td className="py-2 pr-3 max-w-[14rem] truncate italic text-gray-400" title={kayit.not || 'â€”'}>{kayit.not || 'â€”'}</td>
                        <td className="py-2 text-gray-500 whitespace-nowrap">{kayit.kaynak}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {gecmisKayitlar.length > gecmisGosterilecek.length && (
                <p className="mt-2 text-[10px] text-gray-500">
                  Son {gecmisGosterilecek.length} kayÄ±t gÃ¶steriliyor; CSV tÃ¼m kayÄ±tlarÄ± iÃ§erir.
                </p>
              )}
            </>
          ) : (
            <p className="text-xs text-gray-500">Hareket kaydÄ± yok.</p>
          )}
        </div>
      )}

      {bolum === 'rapor' && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            {[
              { label: 'Toplam Talep', value: raporToplam.talep, icon: <ClipboardList className="h-4 w-4" /> },
              { label: 'SMD HattÄ±', value: raporToplam.smd, icon: <Layers3 className="h-4 w-4" /> },
              { label: 'DIP HattÄ±', value: raporToplam.dip, icon: <Truck className="h-4 w-4" /> },
              { label: 'Ara Stok', value: raporToplam.araStok, icon: <PackageCheck className="h-4 w-4" /> },
              { label: 'KK Kabul', value: raporToplam.kabul, icon: <ShieldCheck className="h-4 w-4" /> },
              { label: 'Red / HazÄ±r', value: `${raporToplam.red} / ${raporToplam.hazirStok}`, icon: <BarChart3 className="h-4 w-4" /> },
            ].map((kart) => (
              <div key={kart.label} className={`${cardCls} p-3`}>
                <div className="flex items-center gap-1.5 text-[10px] text-gray-500">
                  {kart.icon} {kart.label}
                </div>
                <div className="mt-1 text-lg font-black tabular-nums text-white">{kart.value}</div>
              </div>
            ))}
          </div>
          <div className={`${cardCls} p-3 sm:p-4`}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="flex items-center gap-2 text-sm font-black text-white">
                  <CalendarDays className="h-4 w-4 text-[#2ED9A0]" /> Kart / Model BazlÄ± Ãœretim Raporu
                </h3>
                <p className="mt-0.5 text-[11px] text-gray-400">
                  TÃ¼m dizgi paketleri ve ara stok bakiyeleri rapora dahil edilir; ara stokta bekleyen adet Ã§ift sayÄ±lmaz.
                </p>
              </div>
              <button
                type="button"
                onClick={() => csvIndir('kart-dizgi-uretim-raporu.csv', dizgiRaporCsv(raporSatirlar))}
                className={btnSecondary}
                disabled={raporSatirlar.length === 0}
              >
                <Download className="h-3.5 w-3.5" /> CSV Ä°ndir
              </button>
            </div>
            {raporSatirlar.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[860px] text-[11px]">
                  <thead className="text-left text-gray-500">
                    <tr className="border-b border-gray-800">
                      <th className="py-2 pr-3">Kart / Model</th>
                      <th className="py-2 pr-3">Kod</th>
                      <th className="py-2 pr-3 text-right">Talep</th>
                      <th className="py-2 pr-3 text-right">SMD</th>
                      <th className="py-2 pr-3 text-right">DIP</th>
                      <th className="py-2 pr-3 text-right">Ara Stok</th>
                      <th className="py-2 pr-3 text-right">Kabul</th>
                      <th className="py-2 pr-3 text-right">Red</th>
                      <th className="py-2 text-right">HazÄ±r Stok</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-800/70 text-gray-300">
                    {raporSatirlar.map((satir) => (
                      <tr key={satir.part_id}>
                        <td className="py-2 pr-3 font-bold text-white max-w-[14rem] truncate" title={satir.part_ad}>{satir.part_ad}</td>
                        <td className="py-2 pr-3 font-mono tabular-nums text-[#8FD3FF] whitespace-nowrap">{satir.part_kod || 'â€”'}</td>
                        <td className="py-2 pr-3 text-right font-mono tabular-nums">{satir.talep}</td>
                        <td className="py-2 pr-3 text-right font-mono tabular-nums text-sky-300">{satir.smd}</td>
                        <td className="py-2 pr-3 text-right font-mono tabular-nums text-amber-300">{satir.dip}</td>
                        <td className="py-2 pr-3 text-right font-mono tabular-nums">{satir.araStok}</td>
                        <td className="py-2 pr-3 text-right font-mono tabular-nums text-emerald-300">{satir.kabul}</td>
                        <td className="py-2 pr-3 text-right font-mono tabular-nums text-red-300">{satir.red}</td>
                        <td className="py-2 text-right font-mono tabular-nums font-bold text-emerald-200">{satir.hazirStok}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-xs text-gray-500">Rapor verisi yok.</p>
            )}
          </div>
        </div>
      )}

      <style>{`
        @keyframes dizgiCekmeceGiris {
          from { transform: translateX(100%); opacity: 0.7; }
          to { transform: translateX(0); opacity: 1; }
        }
        .dizgi-cekmece { animation: dizgiCekmeceGiris 0.22s ease-out; }
        @media print {
          body * { visibility: hidden !important; }
          #dizgi-etiket, #dizgi-etiket * { visibility: visible !important; }
          #dizgi-etiket { position: absolute; top: 0; left: 0; width: 100%; }
        }
      `}</style>

      {detayTarget && (detayOrder || detayAraStok) && (
        <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Dizgi paketi detayÄ±">
          <button
            type="button"
            aria-label="DetayÄ± kapat"
            onClick={() => setDetayTarget(null)}
            className="absolute inset-0 h-full w-full cursor-default bg-black/60 backdrop-blur-sm"
          />
          <aside className={`dizgi-cekmece ${cardCls} absolute inset-y-0 right-0 flex w-full max-w-[520px] flex-col overflow-hidden rounded-l-2xl rounded-r-none shadow-2xl`}>
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-gray-800 px-4 py-3">
              <div className="min-w-0">
                <h3 className="text-sm font-black text-white">
                  {detayOrder ? 'Dizgi Paketi DetayÄ±' : 'DIP Ara Stok DetayÄ±'}
                </h3>
                <p className="mt-0.5 font-mono text-[11px] tabular-nums text-[#8FD3FF]">
                  {detayOrder?.takip_kodu || detayAraStok?.son_takip_kodu || 'â€”'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetayTarget(null)}
                aria-label="Kapat"
                className="rounded-lg border border-[#2D9CDB]/30 p-1.5 text-gray-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
              <section className="rounded-xl border border-[#2D9CDB]/25 bg-[#0e1b33]/60 p-3">
                <div className="text-[11px] font-black text-[#8FD3FF]">Kart / Parti Ã–zeti</div>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <b className="break-words text-sm text-white">
                    {detayOrder?.stok_parts?.ad || detayAraStok?.part_ad || 'ParÃ§a'}
                  </b>
                  {detayOrder && <KisaDurumRozeti durum={detayOrder.durum} />}
                  {!detayOrder && <KisaDurumRozeti durum="smd_ara_stokta" />}
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2 text-[11px]">
                  <div>
                    <div className="text-gray-500">Kart Kodu</div>
                    <div className="mt-0.5 font-mono tabular-nums font-bold text-gray-200">
                      {parcaKodu(detayOrder?.stok_parts) || detayAraStok?.part_kod || 'â€”'}
                    </div>
                  </div>
                  <div>
                    <div className="text-gray-500">Adet</div>
                    <div className="mt-0.5 font-mono text-base font-black tabular-nums text-white">
                      {detayOrder?.adet ?? detayAraStok?.adet ?? 0}
                    </div>
                  </div>
                  <div>
                    <div className="text-gray-500">Sorumlu</div>
                    <div className="mt-0.5 break-words font-bold text-gray-200">
                      {detayOrder ? dizgiFirmaAdi(detayOrder.firma_sorumlu) : 'Dizgi AtÃ¶lyesi'}
                    </div>
                  </div>
                  <div>
                    <div className="text-gray-500">OluÅŸturulma</div>
                    <div className="mt-0.5 font-mono tabular-nums text-gray-200">
                      {formatDateTime(detayOrder?.created_at || detayAraStok?.updated_at)}
                    </div>
                  </div>
                </div>
              </section>

              <section>
                <h4 className="mb-2 text-[11px] font-black text-gray-300">AdÄ±m Zaman Ã‡izelgesi</h4>
                {detayOrder && Array.isArray(detayOrder.durum_gecmisi) && detayOrder.durum_gecmisi.length > 0 ? (
                  <ol className="space-y-2 border-l border-[#2D9CDB]/40 pl-3">
                    {detayOrder.durum_gecmisi.map((adim, index) => (
                      <li key={`${adim.zaman}-${index}`} className="relative">
                        <span className="absolute -left-[17px] top-1.5 h-2 w-2 rounded-full bg-[#2ED9A0]" />
                        <div className="text-[11px] font-bold text-gray-100">{dizgiDurumLabel(adim.asama)}</div>
                        <div className="font-mono text-[10px] tabular-nums text-gray-500">
                          {formatDateTime(adim.zaman)}
                          {adim.yapan ? ` Â· ${dizgiFirmaAdi(adim.yapan)}` : ''}
                        </div>
                        {adim.not && <div className="text-[10px] italic text-gray-400">â€œ{adim.not}â€</div>}
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="text-[11px] text-gray-500">HenÃ¼z kaydedilmiÅŸ adÄ±m yok.</p>
                )}
              </section>

              <section>
                <h4 className="mb-2 text-[11px] font-black text-gray-300">Ara Stok Hareket GeÃ§miÅŸi</h4>
                {detayHareketler.length > 0 ? (
                  <div className="space-y-1.5">
                    {detayHareketler.slice(-30).reverse().map((hareket) => (
                      <div
                        key={hareket.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-gray-700/50 bg-gray-900/40 px-2 py-1.5 text-[10px]"
                      >
                        <span className="font-mono tabular-nums text-gray-500">{formatDateTime(hareket.created_at)}</span>
                        <span className="font-bold text-gray-200">
                          {hareket.neden === 'smd_tamamlandi'
                            ? 'SMD â†’ Ara stok'
                            : hareket.neden === 'dipye_gonderildi'
                              ? 'Ara stok â†’ DIP'
                              : 'Ara stok dÃ¼zeltmesi'}
                        </span>
                        <span className={`font-mono font-black tabular-nums ${hareket.miktar > 0 ? 'text-emerald-300' : 'text-amber-300'}`}>
                          {hareket.miktar > 0 ? '+' : ''}{hareket.miktar}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-[11px] text-gray-500">Bu kart iÃ§in ara stok hareketi yok.</p>
                )}
              </section>
            </div>

            <div className="shrink-0 space-y-2 border-t border-gray-800 p-3">
              {detayOrder &&
                !(
                  (canExecuteSteps && detayOrder.durum === 'smd_diziliyor') ||
                  (isStokAdmin && detayOrder.durum === 'ewatt_devredildi')
                ) && (
                  <p className="text-[10px] text-gray-500">
                    Bu aÅŸama Dizgi AtÃ¶lyesi portalÄ±ndan ilerletilir.
                  </p>
                )}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() =>
                    etiketYazdir(
                      detayOrder ? 'order' : 'araStok',
                      detayOrder?.id || detayAraStok?.id || ''
                    )
                  }
                  className={btnSecondary}
                >
                  <Printer className="h-3.5 w-3.5" /> Etiket YazdÄ±r
                </button>
                {detayOrder && canExecuteSteps && detayOrder.durum === 'smd_diziliyor' && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        setOnayTarget({
                          baslik: 'Emin misiniz?',
                          aciklama: `${detayOrder.takip_kodu} doÄŸrudan DIP dizgiye devredilecek; DIP ara stok bakiyesine eklenmeyecek.`,
                          onayla: () => void handleSmdTamamla(detayOrder, 'direkt'),
                        })
                      }
                      disabled={smdBusyId === detayOrder.id}
                      className={btnPrimary}
                    >
                      <Truck className="h-3.5 w-3.5" /> Direkt DIP
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleSmdTamamla(detayOrder, 'ara_stok')}
                      disabled={smdBusyId === detayOrder.id}
                      className={btnSecondary}
                    >
                      <Layers3 className="h-3.5 w-3.5" /> Ara StoÄŸa Al
                    </button>
                  </>
                )}
                {detayOrder && isStokAdmin && detayOrder.durum === 'ewatt_devredildi' && (
                  <button
                    type="button"
                    onClick={() => {
                      openQc(detayOrder);
                      setDetayTarget(null);
                    }}
                    className={btnPrimary}
                  >
                    <ShieldCheck className="h-3.5 w-3.5" /> AÅŸamayÄ± Ä°lerlet â€” KK
                  </button>
                )}
                {detayAraStok && isStokAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      openAraStok(detayAraStok);
                      setDetayTarget(null);
                    }}
                    className={btnPrimary}
                  >
                    <ArrowRight className="h-3.5 w-3.5" /> DIP Dizgiye GÃ¶nder
                  </button>
                )}
              </div>
            </div>
          </aside>
        </div>
      )}

      <div id="dizgi-etiket" className="hidden print:block">
        {(etiketOrder || etiketAraStok) && (
          <div className="mx-auto w-[380px] border-2 border-black p-5 text-black">
            <div className="text-[11px] font-black tracking-[0.2em]">EWATT â€¢ KART DÄ°ZGÄ° ETÄ°KETÄ°</div>
            <div className="mt-2 text-2xl font-black tabular-nums">
              {etiketOrder?.takip_kodu || etiketAraStok?.son_takip_kodu || 'â€”'}
            </div>
            <div className="mt-1 text-sm font-bold">
              {etiketOrder?.stok_parts?.ad || etiketAraStok?.part_ad || 'ParÃ§a'}
            </div>
            <div className="mt-3 flex justify-between text-sm">
              <span>Kod: {parcaKodu(etiketOrder?.stok_parts) || etiketAraStok?.part_kod || 'â€”'}</span>
              <span>Adet: {etiketOrder?.adet ?? etiketAraStok?.adet ?? 0}</span>
            </div>
            <div className="mt-2 text-xs">
              Sorumlu: {etiketOrder ? dizgiFirmaAdi(etiketOrder.firma_sorumlu) : 'Dizgi AtÃ¶lyesi'}
            </div>
            <div className="mt-4 border-t border-dashed border-black pt-2 text-center font-mono tabular-nums text-lg tracking-[0.25em]">
              {etiketOrder?.takip_kodu || etiketAraStok?.son_takip_kodu || 'â€”'}
            </div>
          </div>
        )}
      </div>

      <Modal
        open={!!onayTarget}
        onClose={() => setOnayTarget(null)}
        title={onayTarget?.baslik || 'Emin misiniz?'}
        subtitle="Bu iÅŸlem geri alÄ±namaz."
        footer={
          <>
            <button type="button" onClick={() => setOnayTarget(null)} className={btnSecondary}>
              VazgeÃ§
            </button>
            <button
              type="button"
              onClick={() => {
                const onayla = onayTarget?.onayla;
                setOnayTarget(null);
                onayla?.();
              }}
              className={btnPrimary}
            >
              Evet, devam et
            </button>
          </>
        }
      >
        <p className="text-xs text-gray-300">{onayTarget?.aciklama}</p>
      </Modal>

      <Modal
        open={isStokAdmin && talepOpen}
        onClose={() => setTalepOpen(false)}
        title="+ Yeni Ãœretim Talebi"
        subtitle="Sistem seÃ§ilen Ã¼rÃ¼nÃ¼n DIP ara stoÄŸunu kontrol eder ve talebi otomatik bÃ¶ler."
        footer={
          <>
            <button
              onClick={() => setTalepOpen(false)}
              className={btnSecondary}
              disabled={talepSaving}
            >
              VazgeÃ§
            </button>
            <button onClick={() => void handleTalep()} className={btnPrimary} disabled={talepSaving}>
              {talepSaving ? 'OluÅŸturuluyor...' : 'Talebi OluÅŸtur'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <Field
            label="ÃœrÃ¼n / Kart"
            required
            hint="YalnÄ±zca PCB, Ekran, LED ve RFID kartlarÄ± listelenir. Kod ve ad birlikte gÃ¶sterilir."
          >
            <select
              value={talep.selection}
              onChange={(e) => setTalep((prev) => ({ ...prev, selection: e.target.value }))}
              className={inputCls}
              autoFocus
            >
              <option value="">ÃœrÃ¼n / Kart seÃ§in...</option>
              {secilebilirKartlar.map((part) => (
                <option key={part.id} value={`part:${part.id}`}>
                  {dizgiUrunEtiketi(part)}
                </option>
              ))}
            </select>
            {seciliKart && (
              <div className="mt-2 space-y-1 rounded-xl border border-[#2D9CDB]/25 bg-[#0e1b33]/60 p-2.5 text-[11px]">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-gray-500">ÃœrÃ¼n / Kart Kodu:</span>
                  {parcaKodu(seciliKart) ? (
                    <PartCodeBadge code={parcaKodu(seciliKart) as string} />
                  ) : (
                    <b className="text-gray-300">â€”</b>
                  )}
                </div>
                <div>
                  <span className="text-gray-500">ÃœrÃ¼n / Kart AdÄ±:</span>{' '}
                  <b className="text-white">{parcaGorunenAd(seciliKart)}</b>
                </div>
              </div>
            )}
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Ä°stenen Adet" required>
              <input
                type="number"
                min={1}
                value={talep.adet}
                onChange={(e) => setTalep((prev) => ({ ...prev, adet: e.target.value }))}
                className={inputCls}
              />
            </Field>
            <Field label="Dizgi SÃ¼reci Sorumlu" hint="VarsayÄ±lan: DIP Dizgi">
              <input
                value={talep.firmaSorumlu}
                onChange={(e) =>
                  setTalep((prev) => ({ ...prev, firmaSorumlu: e.target.value }))
                }
                placeholder={DIZGI_FASON_VARSAYILAN}
                className={inputCls}
              />
            </Field>
          </div>
          <Field label="Not" hint="Opsiyonel; oluÅŸan dizgi paketlerinin geÃ§miÅŸine eklenir.">
            <textarea
              value={talep.not}
              onChange={(e) => setTalep((prev) => ({ ...prev, not: e.target.value }))}
              rows={2}
              className={inputCls}
              placeholder="Ã–rn. Acil Ã¼retim talebi."
            />
          </Field>
          <div className="rounded-xl border border-[#2D9CDB]/25 bg-[#0e1b33]/60 p-3 text-[11px]">
            <div className="mb-2 font-black text-[#8FD3FF]">Otomatik DaÄŸÄ±lÄ±m</div>
            <div className="text-gray-400">
              Mevcut DIP ara stok:{' '}
              <b className="text-amber-300">{talepAraStok?.adet ?? 0} adet</b>
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <div className="rounded-lg border border-amber-500/30 bg-amber-950/25 p-2 text-amber-200">
                DIP Dizgi: <b className="text-base tabular-nums">{talepDipAdet}</b>
              </div>
              <div className="rounded-lg border border-sky-500/30 bg-sky-950/25 p-2 text-sky-200">
                SMD Dizgi: <b className="text-base tabular-nums">{talepSmdAdet}</b>
              </div>
            </div>
            <div className="mt-2 text-gray-500">
              Ara stoktan karÅŸÄ±lanan adet anÄ±nda dÃ¼ÅŸÃ¼lÃ¼r; kalan adet SMD hattÄ±na girer.
              TÃ¼m aÅŸamalar aynÄ± takip numarasÄ± ve aynÄ± link Ã¼zerinde ilerler.
            </div>
          </div>
          <div className="rounded-xl border border-[#2D9CDB]/25 bg-[#0e1b33]/60 p-3 text-[11px] text-gray-400">
            AlÄ±cÄ± birim: <b className="text-gray-200">{DIZGI_ALICI_BIRIM}</b>. Ãœretim talebi
            oluÅŸturulduÄŸunda atÃ¶lye ekranÄ±na canlÄ± bildirim dÃ¼ÅŸer; SMD, DIP, KK ve hazÄ±r
            kart stoÄŸu aynÄ± DZ takip numarasÄ±yla izlenir.
          </div>
        </div>
      </Modal>

      <Modal
        open={isStokAdmin && !!qcTarget}
        onClose={() => { setQcTarget(null); setQcSelectedAktarim(null); }}
        title="Kalite Kontrol Yap"
        subtitle={qcTarget ? `${qcTarget.takip_kodu} Â· parti adedi ${qcTarget.adet}` : ''}
        footer={
          <>
            <button
              onClick={() => { setQcTarget(null); setQcSelectedAktarim(null); }}
              className={btnSecondary}
              disabled={qcSaving}
            >
              VazgeÃ§
            </button>
            <button onClick={handleQc} className={btnPrimary} disabled={qcSaving}>
              {qcSaving ? 'OnaylanÄ±yor...' : 'Onayla ve Ana StoÄŸa Al'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          {/* v33: Per-transfer KK selection */}
          {qcTarget?.dip_aktarimlari && qcTarget.dip_aktarimlari.length > 0 && (
            <div className="space-y-2">
              <div className="text-[11px] font-bold text-amber-300">
                Bu pakette {(qcTarget?.dip_aktarimlari ?? []).filter((a) => a.durum === 'ewatt_devredildi').length} DIP aktarÄ±mÄ± KK onayÄ± bekliyor.
              </div>
              {(qcTarget?.dip_aktarimlari ?? []).filter((a) => a.durum === 'ewatt_devredildi')
                .map((aktarim) => (
                  <label
                    key={aktarim.no}
                    className={`flex items-center gap-2 rounded-xl border p-2 cursor-pointer transition-colors ${
                      qcSelectedAktarim === aktarim.no
                        ? 'border-[#2ED9A0] bg-[#2ED9A0]/10'
                        : 'border-gray-700/60 bg-gray-900/40 hover:border-[#2ED9A0]/50'
                    }`}
                    onClick={() => {
                      setQcSelectedAktarim(aktarim.no);
                      setQcForm({ kabul: String(aktarim.adet), red: '0', redNot: '' });
                    }}
                  >
                    <input
                      type="radio"
                      checked={qcSelectedAktarim === aktarim.no}
                      onChange={() => {
                        setQcSelectedAktarim(aktarim.no);
                        setQcForm({ kabul: String(aktarim.adet), red: '0', redNot: '' });
                      }}
                      className="h-4 w-4 text-[#2ED9A0] focus:ring-[#2ED9A0]"
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white">
                        AktarÄ±m #{aktarim.no} Â· {aktarim.adet} adet
                      </div>
                      <div className="text-[10px] text-gray-400">
                        {aktarim.kaynak || 'dip'} Â· {aktarim.zaman ? formatDateTime(aktarim.zaman) : ''}
                      </div>
                    </div>
                  </label>
                ))}
            </div>
          )}
          <div className="rounded-xl border border-amber-500/40 bg-amber-950/30 p-3 text-xs text-amber-200">
            <b>Kabul + red adedi seÃ§ili aktarÄ±m adedine eÅŸit olmalÄ±dÄ±r.</b> YalnÄ±zca kabul
            edilen adet ana stoÄŸa giriÅŸ yapÄ±lÄ±r; red edilen adet stoÄŸa alÄ±nmaz.
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Kabul Edilen Adet" required>
              <input
                type="number"
                min={1}
                max={qcTarget?.dip_aktarimlari?.find((a) => a.no === qcSelectedAktarim)?.adet ?? qcTarget?.adet ?? 1}
                value={qcForm.kabul}
                onChange={(e) =>
                  setQcForm((prev) => ({ ...prev, kabul: e.target.value }))
                }
                className={inputCls}
              />
            </Field>
            <Field
              label="Red (HatalÄ±/Revizyon) Adet"
              required
              hint="Kabul ile birlikte aktarÄ±m adedini tamamlar."
            >
              <input
                type="number"
                min={0}
                max={qcTarget?.dip_aktarimlari?.find((a) => a.no === qcSelectedAktarim)?.adet ?? qcTarget?.adet ?? 0}
                value={qcForm.red}
                onChange={(e) =>
                  setQcForm((prev) => ({ ...prev, red: e.target.value }))
                }
                className={inputCls}
              />
            </Field>
          </div>
          <div className="rounded-lg border border-[#2D9CDB]/25 bg-[#0e1b33]/60 p-2 text-[11px] text-gray-400">
            {(() => {
              const hedefAdet = qcTarget?.dip_aktarimlari?.find((a) => a.no === qcSelectedAktarim)?.adet ?? qcTarget?.adet ?? 0;
              const toplam = (Number(qcForm.kabul) || 0) + (Number(qcForm.red) || 0);
              return (
                <>
                  Toplam:{' '}
                  <b className={toplam === hedefAdet ? 'text-emerald-300' : 'text-red-300'}>
                    {toplam}
                  </b>{' '}
                  / {hedefAdet} adet
                </>
              );
            })()}
          </div>
          <Field
            label="Red Notu (HatalÄ±/Revizyon)"
            required={Number(qcForm.red) > 0}
            hint="Red adedi varsa zorunludur; hata/revizyon nedeni iÅŸ geÃ§miÅŸine yazÄ±lÄ±r."
          >
            <textarea
              value={qcForm.redNot}
              onChange={(e) => setQcForm((prev) => ({ ...prev, redNot: e.target.value }))}
              rows={3}
              placeholder="Red nedeni, revizyon notu..."
              className={inputCls}
            />
          </Field>
          <div className="text-[11px] text-gray-500">
            Onaylayan: <b className="text-gray-300">{currentUser.fullName || currentUser.email}</b>
          </div>
        </div>
      </Modal>

      <Modal
        open={isStokAdmin && !!araStokTarget}
        onClose={() => { setAraStokTarget(null); setAraStokHedefPaket(null); }}
        title="DIP Ara Stoktan DIP Dizgiye GÃ¶nder"
        subtitle={
          <>
            {araStokTarget && `${araStokTarget.part_ad} Â· mevcut bakiye ${araStokTarget.adet} adet`}
            {araStokHedefPaket && (
              <span className="ml-2 text-amber-400">
                â†’ Hedef: <b>{araStokHedefPaket.takip_kodu}</b> (kalan {araStokHedefPaket.adet - (araStokHedefPaket.dip_aktarilan_adet || 0)} adet)
              </span>
            )}
          </>
        }
        footer={
          <>
            <button onClick={() => { setAraStokTarget(null); setAraStokHedefPaket(null); }} className={btnSecondary} disabled={araStokSaving}>
              Kapat
            </button>
            <button onClick={() => void handleAraStokCek()} className={btnPrimary} disabled={araStokSaving}>
              {araStokSaving ? 'GÃ¶nderiliyor...' : araStokHedefPaket ? 'Adedi Mevcut Pakete Ekle' : 'Adedi Ã‡ek ve Yeni DIP Paketi AÃ§'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="rounded-xl border border-[#2D9CDB]/25 bg-[#0e1b33]/60 p-3 text-[11px] text-gray-300">
            Girilen adet ara stok bakiyesinden dÃ¼ÅŸÃ¼lÃ¼r ve
            {araStokHedefPaket ? (
              <>
                mevcut <b className="text-white">{araStokHedefPaket.takip_kodu}</b> paketine
                yeni bir DIP aktarÄ±mÄ± olarak eklenir (ana <b>adet</b> deÄŸiÅŸmez).
              </>
            ) : (
              <>
                yeni DIP dizgi paketi <b className="text-white">Teslim Bekliyor (dip_devredildi)</b> durumunda oluÅŸturulur.
              </>
            )}
            AtÃ¶lye paketi teslim alÄ±p "DIP Paketi Teslim Al ve Dizgiyi BaÅŸlat" butonuyla <b>DIP Ä°ÅŸlemde</b> aÅŸamasÄ±na ilerletir.
          </div>
          {araStokHedefPaket && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-950/25 p-3 text-[11px] text-amber-200">
              <b>Hedef paket:</b> {araStokHedefPaket.takip_kodu} Â· {araStokHedefPaket.stok_parts?.ad || 'ParÃ§a'} Â·{' '}
              AktarÄ±lan: {araStokHedefPaket.dip_aktarilan_adet || 0} / {araStokHedefPaket.adet} adet Â·{' '}
              Kalan: {araStokHedefPaket.adet - (araStokHedefPaket.dip_aktarilan_adet || 0)} adet
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Ã‡ekilecek Adet" required hint="Mevcut bakiyeyi aÅŸamazsÄ±nÄ±z.">
              <input
                type="number"
                min={1}
                max={araStokTarget?.adet || 1}
                value={araStokForm.adet}
                onChange={(e) => setAraStokForm((prev) => ({ ...prev, adet: e.target.value }))}
                className={inputCls}
                autoFocus
              />
            </Field>
            <Field label="Dizgi SÃ¼reci Sorumlu" hint="VarsayÄ±lan: DIP Dizgi">
              <input
                value={araStokForm.firma}
                onChange={(e) => setAraStokForm((prev) => ({ ...prev, firma: e.target.value }))}
                className={inputCls}
              />
            </Field>
          </div>
          <Field label="Not" hint="Opsiyonel; dizgi paketi geÃ§miÅŸine eklenir.">
            <textarea
              value={araStokForm.not}
              onChange={(e) => setAraStokForm((prev) => ({ ...prev, not: e.target.value }))}
              rows={2}
              className={inputCls}
              placeholder="Ã–rn. 100 adet DIP dizgiye verildi."
            />
          </Field>
          {sonDipPaketi && (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/25 p-3 text-[11px] text-emerald-200">
              <b>{sonDipPaketi.takip_kodu}</b> aÃ§Ä±ldÄ± Â· {sonDipPaketi.adet} adet Â· Kalan bakiye:{' '}
              <b>{sonDipPaketi.kalan_bakiye}</b>
            </div>
          )}
        </div>
      </Modal>

      <Modal
        open={isStokAdmin && araStokEkleOpen}
        onClose={() => setAraStokEkleOpen(false)}
        title="+ DIP Ara Stok Ekle"
        subtitle="Mevcut DIP ara stok bakiyesini artÄ±rÄ±r ve hareket geÃ§miÅŸine kayÄ±t yazar."
        footer={
          <>
            <button
              onClick={() => setAraStokEkleOpen(false)}
              className={btnSecondary}
              disabled={araStokEkleSaving}
            >
              Kapat
            </button>
            <button
              onClick={() => void handleAraStokEkle()}
              className={btnPrimary}
              disabled={araStokEkleSaving || !seciliAraStokKart}
            >
              {araStokEkleSaving ? 'Ekleniyor...' : 'Ara StoÄŸa Ekle'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <Field
            label="Kart / Model"
            required
            hint="Kart kodu ve tam model / kart ismi birlikte gÃ¶sterilir."
          >
            <select
              value={araStokEkleForm.selection}
              onChange={(e) =>
                setAraStokEkleForm((prev) => ({ ...prev, selection: e.target.value }))
              }
              className={inputCls}
              autoFocus
            >
              <option value="">Kart / model seÃ§in...</option>
              {secilebilirKartlar.map((part) => (
                <option key={part.id} value={`part:${part.id}`}>
                  {dizgiUrunEtiketi(part)}
                </option>
              ))}
            </select>
            {seciliAraStokKart && (
              <div className="mt-2 space-y-1 rounded-xl border border-[#2D9CDB]/25 bg-[#0e1b33]/60 p-2.5 text-[11px]">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-gray-500">Kart Kodu:</span>
                  {parcaKodu(seciliAraStokKart) ? (
                    <PartCodeBadge code={parcaKodu(seciliAraStokKart) as string} />
                  ) : (
                    <b className="text-gray-300">â€”</b>
                  )}
                </div>
                <div>
                  <span className="text-gray-500">Tam Model / Kart Ä°smi:</span>{' '}
                  <b className="text-white">{parcaGorunenAd(seciliAraStokKart)}</b>
                </div>
                <div>
                  <span className="text-gray-500">Mevcut DIP ara stok:</span>{' '}
                  <b className="text-amber-300">{seciliAraStokBakiye?.adet ?? 0} adet</b>
                </div>
              </div>
            )}
          </Field>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Eklenecek Adet" required hint="Pozitif tam sayÄ± olmalÄ±dÄ±r.">
              <input
                type="number"
                min={1}
                value={araStokEkleForm.adet}
                onChange={(e) =>
                  setAraStokEkleForm((prev) => ({ ...prev, adet: e.target.value }))
                }
                className={inputCls}
              />
            </Field>
            <Field label="Kaynak" hint="Ã–rn. SayÄ±m, tedarikÃ§i iadesi, Ã¼retim fazlasÄ±.">
              <input
                value={araStokEkleForm.kaynak}
                onChange={(e) =>
                  setAraStokEkleForm((prev) => ({ ...prev, kaynak: e.target.value }))
                }
                className={inputCls}
                placeholder="SayÄ±m / tedarikÃ§i / Ã¼retim fazlasÄ±"
              />
            </Field>
          </div>

          <Field
            label="AÃ§Ä±klama"
            hint="Opsiyonel; ara stok satÄ±rÄ±na ve hareket kaydÄ±na yansÄ±r."
          >
            <textarea
              value={araStokEkleForm.aciklama}
              onChange={(e) =>
                setAraStokEkleForm((prev) => ({ ...prev, aciklama: e.target.value }))
              }
              rows={2}
              className={inputCls}
              placeholder="Ã–rn. 250 adet SMD tamamlanmÄ±ÅŸ kart ara stoÄŸa alÄ±ndÄ±."
            />
          </Field>

          <div className="rounded-xl border border-amber-500/30 bg-amber-950/25 p-3 text-[11px] text-amber-200">
            Girilen adet mevcut bakiyeye eklenir; dÃ¼ÅŸÃ¼m yapÄ±lmaz. Hareket geÃ§miÅŸine
            <b className="text-amber-100"> +adet / dÃ¼zeltme </b>
            kaydÄ± yazÄ±lÄ±r.
          </div>

          {sonAraStokEkle && (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/25 p-3 text-[11px] text-emerald-200">
              <b>{sonAraStokEkle.part_ad}</b>
              {sonAraStokEkle.part_kod ? ` Â· ${sonAraStokEkle.part_kod}` : ''} bakiyesine{' '}
              <b>+{sonAraStokEkle.eklenen_adet}</b> adet eklendi. Yeni bakiye:{' '}
              <b>{sonAraStokEkle.yeni_bakiye}</b>
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
};


