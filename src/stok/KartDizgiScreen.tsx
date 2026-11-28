import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ClipboardList,
  Layers3,
  ShieldCheck,
  Truck,
} from 'lucide-react';
import { AppUser } from '../types';
import { isDizgiExecutionUser, isStokAdminUser } from './permissions';
import { notifyApp } from '../lib/appNotifications';
import { playNotificationSound } from '../notifications';
import { DizgiAraStokBakiyesi, DizgiAraStokCekSonucu, StokDizgi, StokPart } from './types';
import {
  aboneDizgiPortal,
  cekDizgiAraStok,
  olusturDizgiUretimTalebi,
  onaylaDizgiKk,
  tamamlaDizgiSmd,
} from './stokApi';
import {
  DIZGI_ALICI_BIRIM,
  DIZGI_FASON_VARSAYILAN,
  dizgiAsamaSirasi,
  dizgiDurumLabel,
  dizgiFirmaAdi,
  dizgiOzetHesapla,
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
  araStok,
  currentUser,
  onReload,
  onShowToast,
}) => {
  const isStokAdmin = isStokAdminUser(currentUser);
  const canExecuteSteps = isStokAdmin || isDizgiExecutionUser(currentUser);
  const [talepOpen, setTalepOpen] = useState(false);
  const [talep, setTalep] = useState({
    partId: '',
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

  const aktifKartlar = useMemo(
    () =>
      parts
        .filter((part) => part.aktif && dizgiUrunuMu(part))
        .sort((a, b) => dizgiUrunEtiketi(a).localeCompare(dizgiUrunEtiketi(b), 'tr')),
    [parts]
  );

  const seciliKart = aktifKartlar.find((part) => part.id === talep.partId) || null;
  const talepAraStok = useMemo(
    () => araStok.find((row) => row.part_id === talep.partId) || null,
    [araStok, talep.partId]
  );
  const talepAdet = Math.max(0, Math.trunc(Number(talep.adet) || 0));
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

  const openTalep = () => {
    setTalep({ partId: '', adet: '1', firmaSorumlu: DIZGI_FASON_VARSAYILAN, not: '' });
    setTalepOpen(true);
  };

  /** Talep; ara stok varsa DIP'e, eksik kalan adet SMD'ye yönlendirilir. */
  const handleTalep = async () => {
    if (!talep.partId) {
      onShowToast('Kart seçimi zorunludur.', 'error');
      return;
    }
    if (talepAdet <= 0) {
      onShowToast('Adet 0’dan büyük olmalıdır.', 'error');
      return;
    }
    setTalepSaving(true);
    try {
      const sonuc = await olusturDizgiUretimTalebi({
        partId: talep.partId,
        adet: talepAdet,
        firmaSorumlu: talep.firmaSorumlu || DIZGI_FASON_VARSAYILAN,
        not: talep.not,
      });
      const parcalar = [
        sonuc.dip_adet > 0 ? `${sonuc.dip_takip_kodu} · ${sonuc.dip_adet} adet DIP` : null,
        sonuc.smd_adet > 0 ? `${sonuc.smd_takip_kodu} · ${sonuc.smd_adet} adet SMD` : null,
      ].filter(Boolean);
      const urun = sonuc.part_ad || 'Ürün';
      const yapan = currentUser.fullName || currentUser.email;

      onShowToast(
        `${talepAdet} adet üretim talebi yönlendirildi: ${parcalar.join(' + ')}`,
        'success'
      );
      playNotificationSound();

      if (sonuc.dip_adet > 0) {
        notifyApp({
          type: 'order',
          category: 'dizgi',
          title: 'Yeni Dizgi İş Paketi — DIP Ara Stoktan',
          body: `${sonuc.dip_takip_kodu} · ${urun} · ${sonuc.dip_adet} adet · Kalan ara stok: ${sonuc.kalan_ara_stok}`,
          actor: yapan,
        });
      }
      if (sonuc.smd_adet > 0) {
        notifyApp({
          type: 'order',
          category: 'dizgi',
          title: 'Yeni Dizgi İş Paketi — SMD Hattı',
          body: `${sonuc.smd_takip_kodu} · ${urun} · ${sonuc.smd_adet} adet · Ara stok yetersiz; SMD dizgi başlatıldı.`,
          actor: yapan,
        });
      }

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
        {araStok.length > 0 && (
          <div className="mt-3 space-y-2">
            {araStok.map((row) => (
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
        )}
      </div>

      {orders.length === 0 ? (
        <div className={cardCls}>
          <EmptyState
            icon={<ClipboardList className="w-8 h-8" />}
            title="Henüz dizgi iş paketi yok"
            description="Yeni bir dizgi iş paketi oluşturun; Dizgi Atölyesi değişikliği uygulama içinden görsün."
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
            {orders.map((order) => {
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
                        <Badge tone="green">
                          {order.saglam_adet ?? 0} sağlam / {order.hatali_adet || 0} hatalı
                        </Badge>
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
            hint="Yalnızca PCB, elektronik kart, LED, ekran ve modül ürünleri listelenir. Kod ve ad birlikte gösterilir."
          >
            <select
              value={talep.partId}
              onChange={(e) => setTalep((prev) => ({ ...prev, partId: e.target.value }))}
              className={inputCls}
              autoFocus
            >
              <option value="">Ürün / Kart seçin...</option>
              {aktifKartlar.map((part) => (
                <option key={part.id} value={part.id}>
                  {dizgiUrunEtiketi(part)}
                </option>
              ))}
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
              Ara stoktan karşılanan adet düşülür; eksik kalan adet SMD hattında yeni
              paket olarak açılır. Her iki paket için Dizgi Atölyesi’ne bildirim gider.
            </div>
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
