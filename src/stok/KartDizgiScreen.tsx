import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Download,
  History,
  Layers3,
  PackageCheck,
  RefreshCw,
  Search,
  ShieldCheck,
  Truck,
  Wrench,
} from 'lucide-react';
import { AppUser } from '../types';
import { isDizgiExecutionUser, isStokAdminUser } from './permissions';
import { notifyApp } from '../lib/appNotifications';
import { playNotificationSound } from '../notifications';
import {
  DizgiAraStokBakiyesi,
  DizgiAraStokCekSonucu,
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
  dizgiTarihAraliginda,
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
  StatCard,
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

const durumTonu = (durum: string): DurumTonu => {
  if (durum === 'stok_onaylandi') return 'green';
  if (durum === 'ewatt_devredildi') return 'blue';
  if (dizgiAsamaSirasi(durum) >= dizgiAsamaSirasi('dip_devredildi')) return 'amber';
  return 'gray';
};

export const KartDizgiScreen: React.FC<Props> = ({
  orders,
  parts,
  models,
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
  const [qcForm, setQcForm] = useState({ kabul: '', red: '0', redNot: '' });
  const [qcSaving, setQcSaving] = useState(false);

  const [araStokTarget, setAraStokTarget] = useState<DizgiAraStokBakiyesi | null>(null);
  const [araStokForm, setAraStokForm] = useState({ adet: '10', firma: DIZGI_FASON_VARSAYILAN, not: '' });
  const [araStokSaving, setAraStokSaving] = useState(false);
  const [smdBusyId, setSmdBusyId] = useState<string | null>(null);
  const [sonDipPaketi, setSonDipPaketi] = useState<DizgiAraStokCekSonucu | null>(null);

  // Yönetim paneli: bölüm, filtreler ve salt okunur ek veriler.
  const [bolum, setBolum] = useState<DizgiBolum>('genel');
  const [modelFiltre, setModelFiltre] = useState('');
  const [durumFiltre, setDurumFiltre] = useState('');
  const [arama, setArama] = useState('');
  const [baslangic, setBaslangic] = useState('');
  const [bitis, setBitis] = useState('');
  const [kkDetaylar, setKkDetaylar] = useState<DizgiKkDetay[]>([]);
  const [araStokHareketleri, setAraStokHareketleri] = useState<DizgiAraStokHareketi[]>([]);
  const [ekVeriHatasi, setEkVeriHatasi] = useState<string | null>(null);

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

  // Dizgi Atölyesi ekranındaki SMD tamamlamaları admin ekranına canlı düşer ve
  // OneSignal / tarayıcı bildirimi + ses ile duyurulur. QC onayı burada kalır.
  useEffect(() => {
    if (!isStokAdmin) return;
    return aboneDizgiPortal((kayit, eventType) => {
      // Besleme satırı paket açılırken eklenir; SMD tamamlanması UPDATE ile gelir.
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
          title: 'SMD Tamamlandı — DIP Ara Stoğa Alındı',
          body: `${kayit.takip_kodu || 'İş paketi'} · ${kayit.part_ad} · ${kayit.adet} adet`,
          actor: 'Dizgi Atölyesi',
        });
      }
      void reloadRef.current();
    });
  }, [isStokAdmin]);

  // KK alanları ve ara stok hareketleri mevcut listelerden ayrı okunur;
  // veri yoksa ekran mevcut akışla çalışmaya devam eder.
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
    // B5: okuma hatası boş sonuçla karıştırılmaz; kullanıcıya açık hata gösterilir.
    Promise.allSettled([fetchDizgiKkDetaylari(), fetchDizgiAraStokHareketleri()]).then((results) => {
      if (iptalEdildi) return;
      const [kkSonuc, hareketSonuc] = results;
      const hatalar: string[] = [];
      if (kkSonuc.status === 'fulfilled') {
        setKkDetaylar(kkSonuc.value);
      } else {
        hatalar.push(kkSonuc.reason instanceof Error ? kkSonuc.reason.message : 'KK detayları okunamadı.');
      }
      if (hareketSonuc.status === 'fulfilled') {
        setAraStokHareketleri(hareketSonuc.value);
      } else {
        hatalar.push(hareketSonuc.reason instanceof Error ? hareketSonuc.reason.message : 'Ara stok hareketleri okunamadı.');
      }
      setEkVeriHatasi(hatalar.length ? hatalar.join(' ') : null);
    });
    return () => {
      iptalEdildi = true;
    };
  }, [isStokAdmin, ordersImza]);

  const bomByModel = useMemo(() => {
    const map = new Map<string, BomRow[]>();
    for (const row of bom) {
      const arr = map.get(row.model_id) || [];
      arr.push(row);
      map.set(row.model_id, arr);
    }
    return map;
  }, [bom]);

  const modelSecenekleri = useMemo(() => {
    return models
      .filter((m) => m.aktif)
      .map((model) => {
        const rows = (bomByModel.get(model.id) || []).filter((r) => {
          const p = r.stok_parts;
          if (!p || p.aktif === false) return false;
          return dizgiUrunuMu({ ad: p.ad, kod: p.kod, tur: p.tur });
        });
        return { model, rows };
      })
      .filter((x) => x.rows.length > 0)
      .sort((a, b) => a.model.kisa_ad.localeCompare(b.model.kisa_ad, 'tr'));
  }, [models, bomByModel]);

  const receteKartlari = useMemo(() => {
    const map = new Map<string, StokPart>();
    for (const { rows } of modelSecenekleri) {
      for (const r of rows) {
        if (r.stok_parts) map.set(r.stok_parts.id, r.stok_parts);
      }
    }
    return [...map.values()].sort((a, b) => parcaGorunenAd(a).localeCompare(parcaGorunenAd(b), 'tr'));
  }, [modelSecenekleri]);

  const seciliModel = useMemo(() => {
    if (!talep.selection.startsWith('model:')) return null;
    const modelId = talep.selection.slice('model:'.length);
    return modelSecenekleri.find((x) => x.model.id === modelId) || null;
  }, [talep.selection, modelSecenekleri]);

  const seciliKart = useMemo(() => {
    if (!talep.selection.startsWith('part:')) return null;
    const partId = talep.selection.slice('part:'.length);
    return parts.find((p) => p.id === partId) || receteKartlari.find((p) => p.id === partId) || null;
  }, [talep.selection, parts, receteKartlari]);

  const talepAdet = Math.max(0, Math.trunc(Number(talep.adet) || 0));
  const talepAraStok = useMemo(
    () => (seciliKart ? araStok.find((row) => row.part_id === seciliKart.id) || null : null),
    [araStok, seciliKart]
  );
  const talepDipAdet = seciliModel ? 0 : Math.min(talepAdet, Math.max(0, Number(talepAraStok?.adet || 0)));
  const talepSmdAdet = seciliModel ? 0 : Math.max(0, talepAdet - talepDipAdet);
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

  /** v23 KK alanlarını mevcut paket listesine birleştirir; ana veriyi değiştirmez. */
  const panelOrders = useMemo(
    () =>
      orders.map((order) => {
        const detay = panelDetayHaritasi.get(order.id);
        if (!detay) return order;
        return {
          ...order,
          // B6: eksik alanlar ana kayıttan güvenli şekilde tamamlanır.
          saglam_adet: order.saglam_adet ?? detay.saglam_adet,
          hatali_adet: order.hatali_adet ?? detay.hatali_adet ?? 0,
          qc_notu: order.qc_notu ?? detay.qc_notu,
          qc_yapan: order.qc_yapan ?? detay.qc_yapan,
          kk_kabul_adet: detay.kk_kabul_adet ?? order.kk_kabul_adet,
          kk_red_adet: detay.kk_red_adet ?? order.kk_red_adet,
          kk_red_notu: detay.kk_red_notu ?? order.kk_red_notu,
          updated_at: detay.updated_at ?? order.updated_at,
          completed_at: detay.completed_at ?? order.completed_at,
          durum_gecmisi: order.durum_gecmisi?.length
            ? order.durum_gecmisi
            : detay.durum_gecmisi,
        };
      }),
    [orders, panelDetayHaritasi]
  );

  const filtreAktif = Boolean(modelFiltre || durumFiltre || arama || baslangic || bitis);

  const filtreliOrders = useMemo(
    () =>
      panelOrders.filter((order) => {
        if (modelFiltre && order.part_id !== modelFiltre) return false;
        if (durumFiltre && order.durum !== durumFiltre) return false;
        if (!dizgiTarihAraliginda(order.created_at, baslangic, bitis)) return false;
        if (arama.trim()) {
          const metin = `${order.takip_kodu} ${order.stok_parts?.ad || ''} ${order.stok_parts?.kod || ''}`
            .toLocaleLowerCase('tr');
          if (!metin.includes(arama.trim().toLocaleLowerCase('tr'))) return false;
        }
        return true;
      }),
    [panelOrders, modelFiltre, durumFiltre, baslangic, bitis, arama]
  );

  const filtreliAraStok = useMemo(
    () =>
      araStok.filter((row) => {
        if (modelFiltre && row.part_id !== modelFiltre) return false;
        if (arama.trim()) {
          const metin = `${row.part_ad} ${row.part_kod || ''} ${row.son_takip_kodu || ''}`
            .toLocaleLowerCase('tr');
          if (!metin.includes(arama.trim().toLocaleLowerCase('tr'))) return false;
        }
        return true;
      }),
    [araStok, modelFiltre, arama]
  );

  const filtreliHareketler = useMemo(
    () =>
      araStokHareketleri.filter((hareket) => {
        if (modelFiltre && hareket.part_id !== modelFiltre) return false;
        if (arama.trim()) {
          const metin = `${hareket.takip_kodu || ''} ${hareket.stok_parts?.ad || ''} ${hareket.stok_parts?.kod || ''} ${hareket.neden || ''}`
            .toLocaleLowerCase('tr');
          if (!metin.includes(arama.trim().toLocaleLowerCase('tr'))) return false;
        }
        // B4: Ara stok hareket paneli global tarih filtresine bağlanmaz; kapsam UI'da belirtilir.
        return true;
      }),
    [araStokHareketleri, modelFiltre, arama]
  );

  const panelGirdiler = useMemo<DizgiKayitGirdisi[]>(
    () =>
      filtreliOrders.map((order) => ({
        id: order.id,
        takip_kodu: order.takip_kodu,
        part_id: order.part_id,
        part_ad: order.stok_parts?.ad || 'Parça',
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
    [filtreliOrders]
  );

  const gecmisKayitlar = useMemo(() => {
    // B3: Geçmiş kayıtları kendi hareket zamanına göre filtrelenir.
    return dizgiGecmisKayitlari(panelGirdiler, filtreliHareketler).filter((kayit) =>
      dizgiTarihAraliginda(kayit.zaman, baslangic, bitis)
    );
  }, [panelGirdiler, filtreliHareketler, baslangic, bitis]);
  const raporSatirlar = useMemo(
    () => dizgiRaporHesapla(panelGirdiler, filtreliAraStok),
    [panelGirdiler, filtreliAraStok]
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
  const smdOrders = filtreliOrders.filter((order) => dizgiBolumGrubu(order.durum) === 'smd');
  const dipOrders = filtreliOrders.filter((order) => dizgiBolumGrubu(order.durum) === 'dip');
  const kkBekleyenOrders = filtreliOrders.filter((order) => order.durum === 'ewatt_devredildi');
  const redOrders = filtreliOrders.filter(
    (order) =>
      Math.max(0, Math.trunc(Number(order.kk_red_adet ?? order.hatali_adet) || 0)) > 0 &&
      (order.durum === 'stok_onaylandi' || order.durum === 'ewatt_devredildi')
  );

  const csvIndir = (dosyaAdi: string, icerik: string) => {
    const blob = new Blob([icerik], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = dosyaAdi;
    document.body.appendChild(link);
    link.click();
    link.remove();
    // B10: indirme tetiklendikten sonra URL güvenli şekilde serbest bırakılır.
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  };

  const filtreleriTemizle = () => {
    setModelFiltre('');
    setDurumFiltre('');
    setArama('');
    setBaslangic('');
    setBitis('');
  };

  /** SMD / DIP / KK bölümlerinde paylaşılan kompakt iş paketi satırı. */
  const kompaktListe = (liste: StokDizgi[], tur: 'smd' | 'dip' | 'kk') => {
    if (liste.length === 0) {
      return <p className="text-xs text-gray-500">Bu aşamada filtreye uygun iş paketi yok.</p>;
    }
    return (
      <div className="space-y-2">
        {liste.map((order) => {
          const kod = parcaKodu(order.stok_parts);
          return (
            <div
              key={order.id}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-gray-700/60 bg-gray-900/40 p-3"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-black text-[#8FD3FF]">{order.takip_kodu}</span>
                  <Badge tone={durumTonu(order.durum)}>{dizgiDurumLabel(order.durum)}</Badge>
                  {kod && <PartCodeBadge code={kod} />}
                </div>
                <div className="truncate text-xs font-bold text-white" title={order.stok_parts?.ad}>
                  {order.stok_parts?.ad || 'Parça'} · <span className="font-mono">{order.adet}</span> adet
                </div>
                <div className="text-[10px] text-gray-500">
                  {formatDateTime(order.created_at)} · {dizgiFirmaAdi(order.firma_sorumlu)}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {tur === 'smd' && canExecuteSteps && order.durum === 'smd_diziliyor' && (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleSmdTamamla(order, 'direkt')}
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
                      <Layers3 className="h-3.5 w-3.5" /> Ara Stoğa Al
                    </button>
                  </>
                )}
                {tur === 'kk' && isStokAdmin && order.durum === 'ewatt_devredildi' && (
                  <button type="button" onClick={() => openQc(order)} className={btnPrimary}>
                    <ShieldCheck className="h-3.5 w-3.5" /> Kalite Kontrol Yap
                  </button>
                )}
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

  /** Talep; tek kartta ara stoka göre DIP/SMD bölünür, modelde her kart için ayrı hesaplanır. */
  const handleTalep = async () => {
    if (!talep.selection) { onShowToast('Ürün / kart veya model seçimi zorunludur.', 'error'); return; }
    if (talepAdet <= 0) { onShowToast('Adet 0’dan büyük olmalıdır.', 'error'); return; }
    setTalepSaving(true);
    try {
      const firma = talep.firmaSorumlu || DIZGI_FASON_VARSAYILAN;
      const yapan = currentUser.fullName || currentUser.email;
      const items: { partId: string; adet: number; label: string }[] = [];

      if (seciliModel) {
        for (const r of seciliModel.rows) {
          const p = r.stok_parts;
          if (!p) continue;
          const adet = Math.max(0, Math.trunc(Number(r.miktar) || 0)) * talepAdet;
          if (adet > 0) items.push({ partId: p.id, adet, label: parcaGorunenAd(p) });
        }
      } else if (seciliKart) {
        items.push({ partId: seciliKart.id, adet: talepAdet, label: parcaGorunenAd(seciliKart) });
      }

      if (items.length === 0) { onShowToast('Seçilen modelde dizgi kartı bulunamadı.', 'error'); return; }

      const ozet: string[] = [];
      for (const item of items) {
        const sonuc = await olusturDizgiUretimTalebi({
          partId: item.partId,
          adet: item.adet,
          firmaSorumlu: firma,
          not: talep.not,
        });
        const parcalar = [
          sonuc.dip_adet > 0 ? `${sonuc.dip_takip_kodu} · ${sonuc.dip_adet} DIP` : null,
          sonuc.smd_adet > 0 ? `${sonuc.smd_takip_kodu} · ${sonuc.smd_adet} SMD` : null,
        ].filter(Boolean);
        ozet.push(`${item.label}: ${parcalar.join(' + ')}`);
        if (sonuc.dip_adet > 0) {
          notifyApp({ type: 'order', category: 'dizgi', title: 'Yeni Dizgi İş Paketi — DIP Ara Stoktan', body: `${sonuc.dip_takip_kodu} · ${sonuc.part_ad} · ${sonuc.dip_adet} adet · Kalan ara stok: ${sonuc.kalan_ara_stok}`, actor: yapan });
        }
        if (sonuc.smd_adet > 0) {
          notifyApp({ type: 'order', category: 'dizgi', title: 'Yeni Dizgi İş Paketi — SMD Süreci', body: `${sonuc.smd_takip_kodu} · ${sonuc.part_ad} · ${sonuc.smd_adet} adet`, actor: yapan });
        }
      }

      onShowToast(`Üretim talebi oluşturuldu: ${ozet.join(' | ')}`, 'success');
      playNotificationSound();
      setTalepOpen(false);
      await onReload();
    } catch (err: any) {
      onShowToast(err?.message || 'Üretim talebi oluşturulamadı.', 'error');
    } finally {
      setTalepSaving(false);
    }
  };

  const openQc = (order: StokDizgi) => {
    setQcTarget(order);
    setQcForm({ kabul: String(order.adet), red: '0', redNot: '' });
  };

  const handleQc = async () => {
    if (!qcTarget) return;
    const kabul = Math.trunc(Number(qcForm.kabul) || 0);
    const red = Math.trunc(Number(qcForm.red) || 0);
    const redNot = qcForm.redNot.trim();
    if (kabul <= 0) {
      onShowToast('Kabul edilen adet 0’dan büyük olmalıdır.', 'error');
      return;
    }
    if (red < 0) {
      onShowToast('Red adedi negatif olamaz.', 'error');
      return;
    }
    if (kabul + red !== qcTarget.adet) {
      onShowToast(`Kabul + red adedi, parti adedine (${qcTarget.adet}) eşit olmalıdır.`, 'error');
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
      });
      onShowToast(
        `${sonuc.takip_kodu} KK tamamlandı. ${kabul} adet ana stoğa alındı${red > 0 ? `, ${red} adet rededildi` : ''}.`,
        'success'
      );
      playNotificationSound();
      notifyApp({
        type: 'stock',
        category: 'dizgi',
        title: 'KK Tamamlanma — Ana Stoğa Alındı',
        body: `${sonuc.takip_kodu} · ${sonuc.part_ad} · ${kabul} kabul / ${red} red${redNot ? ` · Red notu: ${redNot}` : ''} · Ana stoğa ${kabul} adet girişi yapıldı.`,
        actor: currentUser.fullName || currentUser.email,
      });
      setQcTarget(null);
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
      onShowToast(
        secenek === 'direkt'
          ? `${order.takip_kodu} doğrudan DIP dizgiye devredildi.`
          : `${order.takip_kodu} DIP ara stoğa alındı.`,
        'success'
      );
      notifyApp({
        type: 'order',
        category: 'dizgi',
        title: secenek === 'direkt' ? 'SMD Tamamlandı — DIP Devri' : 'SMD Tamamlandı — DIP Ara Stoğa Alındı',
        body: `${order.takip_kodu} · ${order.adet} adet · ${secenek === 'direkt' ? 'Doğrudan DIP dizgiye devredildi.' : 'DIP ara stok bakiyesine eklendi.'}`,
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
  };

  const handleAraStokCek = async () => {
    if (!araStokTarget) return;
    const adet = Math.trunc(Number(araStokForm.adet) || 0);
    if (adet <= 0 || adet > araStokTarget.adet) {
      onShowToast(`Adet 1 ile ${araStokTarget.adet} arasında olmalıdır.`, 'error');
      return;
    }
    setAraStokSaving(true);
    try {
      const sonuc = await cekDizgiAraStok({
        partId: araStokTarget.part_id,
        adet,
        firmaSorumlu: araStokForm.firma,
        not: araStokForm.not,
      });
      setSonDipPaketi(sonuc);
      onShowToast(
        `${adet} adet ara stoktan çekildi. ${sonuc.takip_kodu} DIP iş paketi açıldı; kalan bakiye ${sonuc.kalan_bakiye}.`,
        'success'
      );
      playNotificationSound();
      notifyApp({
        type: 'order',
        category: 'dizgi',
        title: 'DIP Ara Stoktan DIP Dizgiye Gönderildi',
        body: `${sonuc.takip_kodu} · ${sonuc.part_ad} · ${adet} adet · Kalan ara stok: ${sonuc.kalan_bakiye}`,
        actor: currentUser.fullName || currentUser.email,
      });
      await onReload();
    } catch (err: any) {
      onShowToast(err?.message || 'DIP ara stoktan adet çekilemedi.', 'error');
    } finally {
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
            SMD → DIP → {DIZGI_ALICI_BIRIM}. Dizgi Atölyesi aşamaları uygulama içinden
            canlı olarak ilerletir; EWatt devrinden sonra paket salt okunur.
          </p>
        </div>
        {isStokAdmin && (
          <button onClick={openTalep} className={btnPrimary}>
            + Yeni Üretim Talebi
          </button>
        )}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard
          label="DIP Ara Stokta Bekleyen"
          value={ozet.araStoktaBekleyen}
          hint="SMD tamamlanmış, DIP bekleyen"
          tone="amber"
          icon={<Layers3 className="w-5 h-5" />}
        />
        <StatCard
          label="SMD'de Aktif"
          value={ozet.smdAktif}
          hint="Şu an SMD hattında dizilen"
          tone="blue"
          icon={<ClipboardList className="w-5 h-5" />}
        />
        <StatCard
          label="KK (Kalite Kontrol) Bekleyen"
          value={ozet.kkBekleyen}
          hint={`Aktif DIP'te olan: ${ozet.aktifDip} adet`}
          tone={ozet.kkBekleyen > 0 ? 'amber' : 'green'}
          icon={<ShieldCheck className="w-5 h-5" />}
        />
        <StatCard
          label="Tamamlanan / Ana Stoğa Alınan"
          value={ozet.tamamlanan}
          hint="KK geçip stoğa giren net adet"
          tone="green"
          icon={<CheckCircle2 className="w-5 h-5" />}
        />
      </div>

      <div className={`${cardCls} p-2 sm:p-3`}>
        <div className="flex flex-wrap gap-1.5">
          {DIZGI_BOLUMLER.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setBolum(item.id)}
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

      <div className={`${cardCls} p-3 sm:p-4`}>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
          <div>
            <div className="mb-1 text-[10px] font-bold text-gray-500">Kart / Model</div>
            <select value={modelFiltre} onChange={(e) => setModelFiltre(e.target.value)} className={inputCls}>
              <option value="">Tüm kartlar</option>
              {receteKartlari.map((part) => (
                <option key={part.id} value={part.id}>{dizgiUrunEtiketi(part)}</option>
              ))}
            </select>
          </div>
          <div>
            <div className="mb-1 text-[10px] font-bold text-gray-500">Durum</div>
            <select value={durumFiltre} onChange={(e) => setDurumFiltre(e.target.value)} className={inputCls}>
              <option value="">Tüm durumlar</option>
              {Array.from(new Set(panelOrders.map((order) => order.durum))).map((durum) => (
                <option key={durum} value={durum}>{dizgiDurumLabel(durum)}</option>
              ))}
            </select>
          </div>
          <div>
            <div className="mb-1 text-[10px] font-bold text-gray-500">Başlangıç</div>
            <input type="date" value={baslangic} onChange={(e) => setBaslangic(e.target.value)} className={inputCls} />
          </div>
          <div>
            <div className="mb-1 text-[10px] font-bold text-gray-500">Bitiş</div>
            <input type="date" value={bitis} onChange={(e) => setBitis(e.target.value)} className={inputCls} />
          </div>
          <div>
            <div className="mb-1 text-[10px] font-bold text-gray-500">Takip / Kart Ara</div>
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-500" />
              <input
                value={arama}
                onChange={(e) => setArama(e.target.value)}
                placeholder="Paket no, kart adı veya kodu"
                className={`${inputCls} pl-8`}
              />
            </div>
          </div>
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[10px] text-gray-500">
          <span>
            Filtre sonucu: <b className="text-gray-300">{filtreliOrders.length}</b> iş paketi ·{' '}
            <b className="text-gray-300">{gecmisKayitlar.length}</b> hareket kaydı
            <span className="ml-1 text-gray-600">(Ara stok hareket paneli tarih filtresinden bağımsızdır)</span>
          </span>
          {filtreAktif && (
            <button type="button" onClick={filtreleriTemizle} className={btnSecondary}>
              <RefreshCw className="h-3.5 w-3.5" /> Filtreleri Temizle
            </button>
          )}
        </div>
        {ekVeriHatasi && (
          <div className="mt-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
            Ek veri okunamadı; mevcut paket verileri gösteriliyor. {ekVeriHatasi}
          </div>
        )}
      </div>

      {bolum === 'genel' && (
        <div className={`${cardCls} p-3 sm:p-4`}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-black text-white">
                <ClipboardList className="h-4 w-4 text-[#2ED9A0]" /> Üretim Talepleri
              </h3>
              <p className="mt-0.5 text-[11px] text-gray-400">
                Model ve adet bazlı talepler; DIP ara stoktan karşılanan kısım otomatik ayrılır.
              </p>
            </div>
            <span className="text-[10px] text-gray-500">
              Son {Math.min(8, filtreliOrders.length)} talep · toplam {filtreliOrders.length}
            </span>
          </div>
          {filtreliOrders.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-[11px]">
                <thead className="text-left text-gray-500">
                  <tr className="border-b border-gray-800">
                    <th className="py-2 pr-3 whitespace-nowrap">Talep Tarihi</th>
                    <th className="py-2 pr-3 whitespace-nowrap">Takip No</th>
                    <th className="py-2 pr-3">Kart / Model</th>
                    <th className="py-2 pr-3 text-right">Adet</th>
                    <th className="py-2 pr-3">Durum</th>
                    <th className="py-2">Sorumlu</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-800/70 text-gray-300">
                  {[...filtreliOrders]
                    .sort((a, b) => b.created_at.localeCompare(a.created_at))
                    .slice(0, 8)
                    .map((order) => {
                      const kartAd = `${order.stok_parts?.ad || 'Parça'}${order.stok_parts?.kod ? ` · ${order.stok_parts.kod}` : ''}`;
                      return (
                        <tr key={order.id}>
                          <td className="py-2 pr-3 font-mono text-gray-500 whitespace-nowrap">{formatDateTime(order.created_at)}</td>
                          <td className="py-2 pr-3 font-mono text-[#8FD3FF] whitespace-nowrap">{order.takip_kodu}</td>
                          <td className="py-2 pr-3 max-w-[14rem] truncate" title={kartAd}>
                            {kartAd}
                          </td>
                          <td className="py-2 pr-3 text-right font-mono font-bold text-white">{order.adet}</td>
                          <td className="py-2 pr-3"><Badge tone={durumTonu(order.durum)}>{dizgiDurumLabel(order.durum)}</Badge></td>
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
            <p className="text-xs text-gray-500">Filtreye uygun üretim talebi yok.</p>
          )}
        </div>
      )}

      {(bolum === 'genel' || bolum === 'ara') && (
      <div className={`${cardCls} p-3 sm:p-4`}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-black text-white">
              <Layers3 className="h-4 w-4 text-[#2ED9A0]" />
              DIP Ara Stok &amp; Süreç Özeti
            </h3>
            <p className="mt-0.5 text-[11px] text-gray-400">
              Üretim talebi mevcut ara stoka göre DIP ve SMD hatlarına otomatik bölünür; isterseniz bakiyeden manuel DIP de başlatabilirsiniz.
            </p>
          </div>
          <span className="rounded-lg border border-[#2D9CDB]/25 bg-[#0e1b33]/60 px-2 py-1 text-[10px] font-bold text-[#8FD3FF]">
            Dizgi Atölyesi ile canlı
          </span>
        </div>
        {filtreliAraStok.length > 0 ? (
          <div className="mt-3 space-y-2">
            {filtreliAraStok.map((row) => (
              <div
                key={row.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gray-700/60 bg-gray-900/40 p-3"
              >
                <div className="min-w-0">
                  <div className="truncate text-xs font-bold text-white" title={row.part_ad}>
                    {row.part_ad}{row.part_kod ? ` · ${row.part_kod}` : ''}
                  </div>
                  <div className="text-[10px] text-gray-500">
                    Son SMD paketi: {row.son_takip_kodu || '—'}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-lg bg-amber-500/10 px-2 py-1 text-xs font-black tabular-nums text-amber-400">
                    {row.adet} adet bekliyor
                  </span>
                  {isStokAdmin && (
                    <button type="button" onClick={() => openAraStok(row)} className={btnPrimary}>
                      <Truck className="h-3.5 w-3.5" /> DIP Dizgiye Gönder
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="mt-3 text-xs text-gray-500">
            {filtreAktif ? 'Seçili filtreye uygun ara stok bakiyesi yok.' : 'DIP ara stok bakiyesi bulunmuyor.'}
          </p>
        )}
      </div>
      )}

      {bolum === 'ara' && (
        <div className={`${cardCls} p-3 sm:p-4`}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-black text-white">
                <History className="h-4 w-4 text-[#2ED9A0]" /> Ara Stok Hareket Geçmişi
              </h3>
              <p className="mt-0.5 text-[10px] text-gray-500">
                Bu panel model/arama filtresini uygular; tarih aralığı yalnızca Üretim Geçmişi ve paket kayıtlarına uygulanır.
              </p>
            </div>
            <span className="text-[10px] text-gray-500">{filtreliHareketler.length} kayıt</span>
          </div>
          {filtreliHareketler.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-[11px]">
                <thead className="text-left text-gray-500">
                  <tr className="border-b border-gray-800">
                    <th className="py-2 pr-3 whitespace-nowrap">Tarih / Saat</th>
                    <th className="py-2 pr-3">Kart / Model</th>
                    <th className="py-2 pr-3">İşlem</th>
                    <th className="py-2 pr-3 text-right">Adet</th>
                    <th className="py-2 pr-3 whitespace-nowrap">Takip No</th>
                    <th className="py-2">Yapan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-800/70 text-gray-300">
                  {filtreliHareketler.map((hareket) => {
                    const kartAd = `${hareket.stok_parts?.ad || 'Parça'}${hareket.stok_parts?.kod ? ` · ${hareket.stok_parts.kod}` : ''}`;
                    const islem = hareket.neden === 'smd_tamamlandi'
                      ? 'SMD tamamlandı — ara stoğa alındı'
                      : hareket.neden === 'dipye_gonderildi'
                        ? 'Ara stoktan DIP dizgiye gönderildi'
                        : 'Ara stok düzeltmesi';
                    return (
                      <tr key={hareket.id}>
                        <td className="py-2 pr-3 font-mono text-gray-500 whitespace-nowrap">{formatDateTime(hareket.created_at)}</td>
                        <td className="py-2 pr-3 max-w-[13rem] truncate" title={kartAd}>{kartAd}</td>
                        <td className="py-2 pr-3 max-w-[14rem] truncate" title={islem}>{islem}</td>
                        <td className={`py-2 pr-3 text-right font-mono font-bold ${hareket.miktar > 0 ? 'text-emerald-300' : 'text-amber-300'}`}>
                          {hareket.miktar > 0 ? '+' : ''}{hareket.miktar}
                        </td>
                        <td className="py-2 pr-3 font-mono text-[#8FD3FF] whitespace-nowrap">{hareket.takip_kodu || '—'}</td>
                        <td className="py-2 max-w-[10rem] truncate" title={hareket.olusturan ? dizgiFirmaAdi(hareket.olusturan) : '—'}>
                          {hareket.olusturan ? dizgiFirmaAdi(hareket.olusturan) : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-xs text-gray-500">Seçili filtreye uygun ara stok hareketi yok.</p>
          )}
        </div>
      )}

      {bolum !== 'genel' ? null : filtreliOrders.length === 0 ? (
        <div className={cardCls}>
          <EmptyState
            icon={<ClipboardList className="w-8 h-8" />}
            title={filtreAktif ? 'Filtreye uygun iş paketi yok' : 'Henüz dizgi iş paketi yok'}
            description={filtreAktif ? 'Filtreleri temizleyerek tüm iş paketlerini görebilirsiniz.' : 'Yeni bir dizgi iş paketi oluşturun; Dizgi Atölyesi değişikliği uygulama içinden görsün.'}
            action={
              isStokAdmin ? (
                <button onClick={openTalep} className={btnPrimary}>+ Yeni Üretim Talebi</button>
              ) : undefined
            }
          />
        </div>
      ) : (
        <div className={`${cardCls} overflow-hidden`}>
          <div className="divide-y divide-gray-800/80">
            {filtreliOrders.map((order) => {
              const kod = parcaKodu(order.stok_parts);
              const partName = order.stok_parts?.ad || 'Parça';
              const partDisplayName = kod ? `${partName} (${kod})` : partName;
              const gecmis = Array.isArray(order.durum_gecmisi) ? order.durum_gecmisi : [];
              return (
                <div key={order.id} className="p-3 sm:p-4 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex w-full items-center gap-2 flex-wrap min-w-0">
                      <span className="inline-flex items-center gap-1.5 flex-wrap">
                        <span className="text-[11px] font-bold text-gray-500">
                          İş Paketi No:
                        </span>
                        <span className="font-mono text-sm font-black text-[#8FD3FF]">
                          {order.takip_kodu}
                        </span>
                      </span>
                      <Badge tone={durumTonu(order.durum)}>
                        {dizgiDurumLabel(order.durum)}
                      </Badge>
                      {order.durum === 'stok_onaylandi' && (
                        <>
                          <Badge tone="green">
                            {order.kk_kabul_adet ?? order.saglam_adet ?? 0} kabul /{' '}
                            {order.kk_red_adet ?? order.hatali_adet ?? 0} red
                          </Badge>
                          {order.qc_yapan && (
                            <Badge tone="blue">KK: {dizgiFirmaAdi(order.qc_yapan)}</Badge>
                          )}
                        </>
                      )}
                      {Math.max(0, Math.trunc(Number(order.kk_red_adet ?? 0) || 0)) > 0 && (
                        <Badge tone="red">Red / Tamir</Badge>
                      )}
                    </div>
                    <div className="flex w-full items-center justify-end gap-2 flex-wrap min-w-0">
                      {isStokAdmin && order.durum === 'ewatt_devredildi' && (
                        <button
                          onClick={() => openQc(order)}
                          className={btnPrimary}
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          Kalite Kontrol Yap
                        </button>
                      )}
                      {canExecuteSteps && order.durum === 'smd_diziliyor' && (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleSmdTamamla(order, 'direkt')}
                            disabled={smdBusyId === order.id}
                            className={btnPrimary}
                            title="Tüm adedi beklemeden doğrudan DIP dizgiye devreder."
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
                            <Layers3 className="w-3.5 h-3.5" /> Ara Stoğa Al
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-2 text-xs text-gray-300">
                    <div className="min-w-0">
                      <div className="text-[11px] text-gray-500">Ürün / Kart Kodu</div>
                      <div className="mt-0.5">
                        {kod ? (
                          <PartCodeBadge code={kod} />
                        ) : (
                          <b className="text-white">—</b>
                        )}
                      </div>
                    </div>
                    <div className="min-w-0">
                      <div className="text-[11px] text-gray-500">Ürün / Kart Adı</div>
                      <b className="mt-0.5 block break-words text-white">{partName}</b>
                    </div>
                    <div className="min-w-0">
                      <div className="text-[11px] text-gray-500">Adet</div>
                      <b className="mt-0.5 block font-mono text-white">{order.adet}</b>
                    </div>
                    <div className="min-w-0">
                      <div className="text-[11px] text-gray-500">Dizgi Süreci</div>
                      <b className="mt-0.5 block break-words text-white">
                        {dizgiFirmaAdi(order.firma_sorumlu)}
                      </b>
                    </div>
                    <div className="min-w-0 sm:col-span-2 lg:col-span-2">
                      <div className="text-[11px] text-gray-500">Oluşturulma</div>
                      <div className="mt-0.5 text-gray-400">
                        {formatDateTime(order.created_at)}
                      </div>
                    </div>
                  </div>

                  {gecmis.length > 0 && (
                    <div className="rounded-xl border border-[#2D9CDB]/20 bg-[#0e1b33]/60 p-3">
                      <div className="text-[11px] font-bold text-gray-400 mb-2">
                        Adım Geçmişi
                      </div>
                      <div className="space-y-1.5">
                        {gecmis.map((adim, index) => (
                          <div
                            key={`${adim.zaman}-${index}`}
                            className="flex flex-col sm:flex-row sm:items-center gap-x-3 text-[11px]"
                          >
                            <span className="font-mono text-gray-500 shrink-0">
                              {formatDateTime(adim.zaman)}
                            </span>
                            <span className="font-bold text-gray-200">
                              {dizgiDurumLabel(adim.asama)}
                            </span>
                            {adim.yapan && (
                              <span className="text-gray-500">
                                · {dizgiFirmaAdi(adim.yapan)}
                              </span>
                            )}
                            {adim.not && (
                              <span className="text-gray-400 italic">“{adim.not}”</span>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {bolum === 'smd' && (
        <div className={`${cardCls} p-3 sm:p-4`}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-sm font-black text-white">
              <Layers3 className="h-4 w-4 text-[#8FD3FF]" /> SMD Aşama Takibi
            </h3>
            <span className="text-[10px] text-gray-500">{smdOrders.length} iş paketi</span>
          </div>
          {kompaktListe(smdOrders, 'smd')}
        </div>
      )}

      {bolum === 'dip' && (
        <div className={`${cardCls} p-3 sm:p-4`}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-sm font-black text-white">
              <Truck className="h-4 w-4 text-amber-400" /> DIP Aşama Takibi
            </h3>
            <span className="text-[10px] text-gray-500">{dipOrders.length} iş paketi</span>
          </div>
          {kompaktListe(dipOrders, 'dip')}
        </div>
      )}

      {bolum === 'kk' && (
        <div className="space-y-3">
          <div className={`${cardCls} p-3 sm:p-4`}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-sm font-black text-white">
                <ShieldCheck className="h-4 w-4 text-[#2ED9A0]" /> Kalite Kontrol — Onay Bekleyen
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
              <span className="text-[10px] text-gray-500">{redOrders.length} kayıt</span>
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
                        <td className="py-2 pr-3 font-mono text-[#8FD3FF] whitespace-nowrap">{order.takip_kodu}</td>
                        <td className="py-2 pr-3 max-w-[12rem] truncate" title={order.stok_parts?.ad || 'Parça'}>{order.stok_parts?.ad || 'Parça'}</td>
                        <td className="py-2 pr-3 text-right font-mono text-emerald-300">
                          {order.kk_kabul_adet ?? order.saglam_adet ?? 0}
                        </td>
                        <td className="py-2 pr-3 text-right font-mono font-bold text-red-300">
                          {order.kk_red_adet ?? order.hatali_adet ?? 0}
                        </td>
                        <td className="py-2 pr-3 max-w-[14rem] truncate italic text-red-200/80" title={order.kk_red_notu || '—'}>{order.kk_red_notu || '—'}</td>
                        <td className="py-2 pr-3 max-w-[10rem] truncate" title={order.qc_yapan ? dizgiFirmaAdi(order.qc_yapan) : '—'}>{order.qc_yapan ? dizgiFirmaAdi(order.qc_yapan) : '—'}</td>
                        <td className="py-2 font-mono text-gray-500 whitespace-nowrap">
                          {formatDateTime(order.completed_at || order.updated_at || order.created_at)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-xs text-gray-500">Filtreye uygun red / tamir kaydı yok.</p>
            )}
          </div>
        </div>
      )}

      {bolum === 'hazir' && (
        <div className={`${cardCls} p-3 sm:p-4`}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-black text-white">
                <PackageCheck className="h-4 w-4 text-[#2ED9A0]" /> Hazır Kart Stoku
              </h3>
              <p className="mt-0.5 text-[11px] text-gray-400">
                KK onayından geçen paketlerden türetilir; stok yazımı mevcut RPC akışında kalır.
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
                    <th className="py-2 pr-3 text-right whitespace-nowrap">Hazır Stok</th>
                    <th className="py-2 pr-3 text-right whitespace-nowrap">Toplam Talep</th>
                    <th className="py-2 pr-3 text-right">Red</th>
                    <th className="py-2 text-right whitespace-nowrap">Stoğa Alınan Net</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-800/70 text-gray-300">
                  {hazirStokSatirlar.map((satir) => (
                    <tr key={satir.part_id}>
                      <td className="py-2 pr-3 font-bold text-white max-w-[14rem] truncate" title={satir.part_ad}>{satir.part_ad}</td>
                      <td className="py-2 pr-3 font-mono text-[#8FD3FF] whitespace-nowrap">{satir.part_kod || '—'}</td>
                      <td className="py-2 pr-3 text-right font-mono font-black text-emerald-300">{satir.hazirStok}</td>
                      <td className="py-2 pr-3 text-right font-mono">{satir.talep}</td>
                      <td className="py-2 pr-3 text-right font-mono text-red-300">{satir.red}</td>
                      <td className="py-2 text-right font-mono text-emerald-200">{satir.tamamlanan}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-xs text-gray-500">Filtreye uygun onaylı hazır kart stoğu yok.</p>
          )}
        </div>
      )}

      {bolum === 'gecmis' && (
        <div className={`${cardCls} p-3 sm:p-4`}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-black text-white">
                <History className="h-4 w-4 text-[#8FD3FF]" /> Üretim Geçmişi
              </h3>
              <p className="mt-0.5 text-[11px] text-gray-400">
                Paket adımları, ara stok hareketleri ve KK sonuçları tek listede.
              </p>
            </div>
            <button
              type="button"
              onClick={() => csvIndir('kart-dizgi-uretim-gecmisi.csv', dizgiGecmisCsv(gecmisKayitlar))}
              className={btnSecondary}
              disabled={gecmisKayitlar.length === 0}
            >
              <Download className="h-3.5 w-3.5" /> Geçmişi İndir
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
                      <th className="py-2 pr-3">İşlem</th>
                      <th className="py-2 pr-3 text-right">Adet</th>
                      <th className="py-2 pr-3">Yapan</th>
                      <th className="py-2 pr-3">Not</th>
                      <th className="py-2">Kaynak</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-800/70 text-gray-300">
                    {gecmisGosterilecek.map((kayit) => (
                      <tr key={kayit.id}>
                        <td className="py-2 pr-3 font-mono text-gray-500 whitespace-nowrap">{formatDateTime(kayit.zaman)}</td>
                        <td className="py-2 pr-3 font-mono text-[#8FD3FF] whitespace-nowrap">{kayit.takip_kodu || '—'}</td>
                        <td className="py-2 pr-3 max-w-[12rem] truncate" title={kayit.part_ad}>{kayit.part_ad}</td>
                        <td className="py-2 pr-3 max-w-[14rem] truncate" title={kayit.asama}>{kayit.asama}</td>
                        <td className="py-2 pr-3 text-right font-mono">{kayit.adet ?? '—'}</td>
                        <td className="py-2 pr-3 max-w-[10rem] truncate" title={kayit.yapan ? dizgiFirmaAdi(kayit.yapan) : '—'}>{kayit.yapan ? dizgiFirmaAdi(kayit.yapan) : '—'}</td>
                        <td className="py-2 pr-3 max-w-[14rem] truncate italic text-gray-400" title={kayit.not || '—'}>{kayit.not || '—'}</td>
                        <td className="py-2 text-gray-500 whitespace-nowrap">{kayit.kaynak}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {gecmisKayitlar.length > gecmisGosterilecek.length && (
                <p className="mt-2 text-[10px] text-gray-500">
                  Son {gecmisGosterilecek.length} kayıt gösteriliyor; CSV tüm kayıtları içerir.
                </p>
              )}
            </>
          ) : (
            <p className="text-xs text-gray-500">Filtreye uygun hareket kaydı yok.</p>
          )}
        </div>
      )}

      {bolum === 'rapor' && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            {[
              { label: 'Toplam Talep', value: raporToplam.talep, icon: <ClipboardList className="h-4 w-4" /> },
              { label: 'SMD Hattı', value: raporToplam.smd, icon: <Layers3 className="h-4 w-4" /> },
              { label: 'DIP Hattı', value: raporToplam.dip, icon: <Truck className="h-4 w-4" /> },
              { label: 'Ara Stok', value: raporToplam.araStok, icon: <PackageCheck className="h-4 w-4" /> },
              { label: 'KK Kabul', value: raporToplam.kabul, icon: <ShieldCheck className="h-4 w-4" /> },
              { label: 'Red / Hazır', value: `${raporToplam.red} / ${raporToplam.hazirStok}`, icon: <BarChart3 className="h-4 w-4" /> },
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
                  <CalendarDays className="h-4 w-4 text-[#2ED9A0]" /> Kart / Model Bazlı Üretim Raporu
                </h3>
                <p className="mt-0.5 text-[11px] text-gray-400">
                  Tarih ve model filtreleri rapora uygulanır; ara stok terminal paketleri çift sayılmaz.
                </p>
              </div>
              <button
                type="button"
                onClick={() => csvIndir('kart-dizgi-uretim-raporu.csv', dizgiRaporCsv(raporSatirlar))}
                className={btnSecondary}
                disabled={raporSatirlar.length === 0}
              >
                <Download className="h-3.5 w-3.5" /> CSV İndir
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
                      <th className="py-2 text-right">Hazır Stok</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-800/70 text-gray-300">
                    {raporSatirlar.map((satir) => (
                      <tr key={satir.part_id}>
                        <td className="py-2 pr-3 font-bold text-white max-w-[14rem] truncate" title={satir.part_ad}>{satir.part_ad}</td>
                        <td className="py-2 pr-3 font-mono text-[#8FD3FF] whitespace-nowrap">{satir.part_kod || '—'}</td>
                        <td className="py-2 pr-3 text-right font-mono">{satir.talep}</td>
                        <td className="py-2 pr-3 text-right font-mono text-sky-300">{satir.smd}</td>
                        <td className="py-2 pr-3 text-right font-mono text-amber-300">{satir.dip}</td>
                        <td className="py-2 pr-3 text-right font-mono">{satir.araStok}</td>
                        <td className="py-2 pr-3 text-right font-mono text-emerald-300">{satir.kabul}</td>
                        <td className="py-2 pr-3 text-right font-mono text-red-300">{satir.red}</td>
                        <td className="py-2 text-right font-mono font-bold text-emerald-200">{satir.hazirStok}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-xs text-gray-500">Filtreye uygun rapor verisi yok.</p>
            )}
          </div>
        </div>
      )}

      <Modal
        open={isStokAdmin && talepOpen}
        onClose={() => setTalepOpen(false)}
        title="+ Yeni Üretim Talebi"
        subtitle="Sistem seçilen ürünün DIP ara stoğunu kontrol eder ve talebi otomatik böler."
        footer={
          <>
            <button
              onClick={() => setTalepOpen(false)}
              className={btnSecondary}
              disabled={talepSaving}
            >
              Vazgeç
            </button>
            <button onClick={() => void handleTalep()} className={btnPrimary} disabled={talepSaving}>
              {talepSaving ? 'Oluşturuluyor...' : 'Talebi Oluştur'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <Field
            label="Ürün / Kart"
            required
            hint="Mevcut model reçetelerini veya reçete/stok kartlarını seçin. Model seçildiğinde reçetedeki dizgi kartları istenen adede göre DIP/SMD ayrıştırılır."
          >
            <select
              value={talep.selection}
              onChange={(e) => setTalep((prev) => ({ ...prev, selection: e.target.value }))}
              className={inputCls}
              autoFocus
            >
              <option value="">Ürün / Kart seçin...</option>
              <optgroup label="Mevcut Model Reçeteleri (BOM)">
                {modelSecenekleri.map(({ model, rows }) => (
                  <option key={model.id} value={`model:${model.id}`}>
                    {model.kisa_ad} — {model.tam_ad} ({rows.length} kart)
                  </option>
                ))}
              </optgroup>
              <optgroup label="Reçete & Stok Kartları (PCB / RFID / Ekran / LED)">
                {receteKartlari.map((part) => (
                  <option key={part.id} value={`part:${part.id}`}>
                    {dizgiUrunEtiketi(part)}
                  </option>
                ))}
              </optgroup>
            </select>
            {seciliKart && (
              <div className="mt-2 space-y-1 rounded-xl border border-[#2D9CDB]/25 bg-[#0e1b33]/60 p-2.5 text-[11px]">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-gray-500">Ürün / Kart Kodu:</span>
                  {parcaKodu(seciliKart) ? (
                    <PartCodeBadge code={parcaKodu(seciliKart) as string} />
                  ) : (
                    <b className="text-gray-300">—</b>
                  )}
                </div>
                <div>
                  <span className="text-gray-500">Ürün / Kart Adı:</span>{' '}
                  <b className="text-white">{parcaGorunenAd(seciliKart)}</b>
                </div>
              </div>
            )}
            {seciliModel && (
              <div className="mt-2 rounded-xl border border-[#2D9CDB]/25 bg-[#0e1b33]/60 p-2.5 text-[11px] space-y-1">
                <div className="text-gray-300 font-bold">{seciliModel.model.kisa_ad} — {seciliModel.model.tam_ad}</div>
                <div className="text-gray-500">Reçetedeki dizgi kartları ({seciliModel.rows.length}):</div>
                <div className="space-y-1">
                  {seciliModel.rows.map((r) => {
                    const p = r.stok_parts!;
                    const gerekli = Math.max(0, Math.trunc(Number(r.miktar) || 0)) * talepAdet;
                    const ara = araStok.find((a) => a.part_id === p.id)?.adet || 0;
                    const dip = Math.min(gerekli, Math.max(0, ara));
                    const smd = Math.max(0, gerekli - dip);
                    return (
                      <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-800/60 pt-1">
                        <span className="text-gray-200">{dizgiUrunEtiketi(p)}</span>
                        <span className="text-gray-400">Gerekli: <b className="text-white">{gerekli}</b> · DIP <b className="text-emerald-300">{dip}</b> · SMD <b className="text-amber-300">{smd}</b></span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="İstenen Adet" required>
              <input
                type="number"
                min={1}
                value={talep.adet}
                onChange={(e) => setTalep((prev) => ({ ...prev, adet: e.target.value }))}
                className={inputCls}
              />
            </Field>
            <Field label="Dizgi Süreci Sorumlu" hint="Varsayılan: DIP Dizgi">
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
          <Field label="Not" hint="Opsiyonel; oluşan iş paketlerinin geçmişine eklenir.">
            <textarea
              value={talep.not}
              onChange={(e) => setTalep((prev) => ({ ...prev, not: e.target.value }))}
              rows={2}
              className={inputCls}
              placeholder="Örn. Acil üretim talebi."
            />
          </Field>
          <div className="rounded-xl border border-[#2D9CDB]/25 bg-[#0e1b33]/60 p-3 text-[11px]">
            <div className="mb-2 font-black text-[#8FD3FF]">Otomatik Dağılım</div>
            {seciliModel ? (
              <div className="text-gray-500">
                Model seçildiğinde her reçete kartı için istenen adede göre DIP ara stok kontrol edilir; ara stoktan karşılanan adet DIP’e, kalan SMD’ye yönlendirilir.
              </div>
            ) : (
              <>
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
                  Ara stoktan karşılanan adet düşülür; eksik kalan adet SMD hattında yeni paket olarak açılır. Her iki paket için Dizgi Atölyesi’ne bildirim gider.
                </div>
              </>
            )}
          </div>
          <div className="rounded-xl border border-[#2D9CDB]/25 bg-[#0e1b33]/60 p-3 text-[11px] text-gray-400">
            Alıcı birim: <b className="text-gray-200">{DIZGI_ALICI_BIRIM}</b>. İş paketleri
            oluşturulduğunda atölye ekranına canlı bildirim düşer.
          </div>
        </div>
      </Modal>

      <Modal
        open={isStokAdmin && !!qcTarget}
        onClose={() => setQcTarget(null)}
        title="Kalite Kontrol Yap"
        subtitle={qcTarget ? `${qcTarget.takip_kodu} · parti adedi ${qcTarget.adet}` : ''}
        footer={
          <>
            <button
              onClick={() => setQcTarget(null)}
              className={btnSecondary}
              disabled={qcSaving}
            >
              Vazgeç
            </button>
            <button onClick={handleQc} className={btnPrimary} disabled={qcSaving}>
              {qcSaving ? 'Onaylanıyor...' : 'Onayla ve Ana Stoğa Al'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="rounded-xl border border-amber-500/40 bg-amber-950/30 p-3 text-xs text-amber-200">
            <b>Kabul + red adedi parti adedine eşit olmalıdır.</b> Yalnızca kabul
            edilen adet ana stoğa giriş yapılır; red edilen adet stoğa alınmaz.
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Kabul Edilen Adet" required>
              <input
                type="number"
                min={1}
                value={qcForm.kabul}
                onChange={(e) =>
                  setQcForm((prev) => ({ ...prev, kabul: e.target.value }))
                }
                className={inputCls}
              />
            </Field>
            <Field
              label="Red (Hatalı/Revizyon) Adet"
              required
              hint="Kabul ile birlikte parti adedini tamamlar."
            >
              <input
                type="number"
                min={0}
                value={qcForm.red}
                onChange={(e) =>
                  setQcForm((prev) => ({ ...prev, red: e.target.value }))
                }
                className={inputCls}
              />
            </Field>
          </div>
          <div className="rounded-lg border border-[#2D9CDB]/25 bg-[#0e1b33]/60 p-2 text-[11px] text-gray-400">
            Toplam:{' '}
            <b className={Number(qcForm.kabul) + Number(qcForm.red) === qcTarget?.adet ? 'text-emerald-300' : 'text-red-300'}>
              {(Number(qcForm.kabul) || 0) + (Number(qcForm.red) || 0)}
            </b>{' '}
            / {qcTarget?.adet ?? 0} adet
          </div>
          <Field
            label="Red Notu (Hatalı/Revizyon)"
            required={Number(qcForm.red) > 0}
            hint="Red adedi varsa zorunludur; hata/revizyon nedeni iş geçmişine yazılır."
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
        onClose={() => setAraStokTarget(null)}
        title="DIP Ara Stoktan DIP Dizgiye Gönder"
        subtitle={araStokTarget ? `${araStokTarget.part_ad} · mevcut bakiye ${araStokTarget.adet} adet` : ''}
        footer={
          <>
            <button onClick={() => setAraStokTarget(null)} className={btnSecondary} disabled={araStokSaving}>
              Kapat
            </button>
            <button onClick={() => void handleAraStokCek()} className={btnPrimary} disabled={araStokSaving}>
              {araStokSaving ? 'Gönderiliyor...' : 'Adedi Çek ve DIP Başlat'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="rounded-xl border border-[#2D9CDB]/25 bg-[#0e1b33]/60 p-3 text-[11px] text-gray-300">
            Girilen adet ara stok bakiyesinden otomatik düşülür ve yeni DIP iş paketi
            <b className="text-white"> Dizgi Atölyesi </b> ekranına canlı düşer. Atölyeye sesli/push bildirim gider.
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Çekilecek Adet" required hint="Mevcut bakiyeyi aşamazsınız.">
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
            <Field label="Dizgi Süreci Sorumlu" hint="Varsayılan: DIP Dizgi">
              <input
                value={araStokForm.firma}
                onChange={(e) => setAraStokForm((prev) => ({ ...prev, firma: e.target.value }))}
                className={inputCls}
              />
            </Field>
          </div>
          <Field label="Not" hint="Opsiyonel; iş paketi geçmişine eklenir.">
            <textarea
              value={araStokForm.not}
              onChange={(e) => setAraStokForm((prev) => ({ ...prev, not: e.target.value }))}
              rows={2}
              className={inputCls}
              placeholder="Örn. 100 adet DIP dizgiye verildi."
            />
          </Field>
          {sonDipPaketi && (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/25 p-3 text-[11px] text-emerald-200">
              <b>{sonDipPaketi.takip_kodu}</b> açıldı · {sonDipPaketi.adet} adet · Kalan bakiye:{' '}
              <b>{sonDipPaketi.kalan_bakiye}</b>
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
};
