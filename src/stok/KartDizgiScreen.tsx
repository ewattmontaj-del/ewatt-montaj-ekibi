import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ClipboardList,
  Copy,
  Layers3,
  Link2,
  MessageCircle,
  Plus,
  ShieldCheck,
  Truck,
} from 'lucide-react';
import { AppUser } from '../types';
import { isStokAdminUser } from './permissions';
import { notifyApp } from '../lib/appNotifications';
import { playNotificationSound } from '../notifications';
import { DizgiAraStokBakiyesi, DizgiAraStokCekSonucu, StokDizgi, StokPart } from './types';
import {
  aboneDizgiPortal,
  cekDizgiAraStok,
  createDizgiEmri,
  onaylaDizgiQc,
  tamamlaDizgiSmd,
} from './stokApi';
import {
  DIZGI_ALICI_BIRIM,
  DIZGI_FASON_VARSAYILAN,
  dizgiAsamaSirasi,
  dizgiDurumLabel,
  dizgiFirmaAdi,
  dizgiTakipUrl,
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

/** Dizgi ekibine gönderilecek kurumsal WhatsApp daveti. */
function dizgiWhatsappUrl(
  order: StokDizgi,
  partDisplayName: string,
  link: string
): string {
  const mesaj = [
    'Merhaba SMD - DIP Dizgi Ekibi,',
    'EWATT kart dizgi süreci başlatılmıştır.',
    '',
    `*İş Paketi No:* ${order.takip_kodu}`,
    `*Kart / Kod:* ${partDisplayName}`,
    `*Miktar:* ${order.adet} Adet`,
    '',
    'Süreç adımlarını aşağıdaki bağlantı üzerinden güncelleyebilirsiniz:',
    '',
    link,
    '',
    'İyi çalışmalar dileriz.',
    '*EWATT | STK • MFG • SRV*',
    '_Stok, Üretim & Teknik Servis Takip Sistemi_',
  ].join('\n');
  return `https://wa.me/?text=${encodeURIComponent(mesaj)}`;
}

export const KartDizgiScreen: React.FC<Props> = ({
  orders,
  parts,
  araStok,
  currentUser,
  onReload,
  onShowToast,
}) => {
  const isStokAdmin = isStokAdminUser(currentUser);
  const [newOpen, setNewOpen] = useState(false);
  const [yeni, setYeni] = useState({
    partId: '',
    adet: '1',
    firmaSorumlu: DIZGI_FASON_VARSAYILAN,
  });
  const [saving, setSaving] = useState(false);

  const [qcTarget, setQcTarget] = useState<StokDizgi | null>(null);
  const [qcForm, setQcForm] = useState({ saglam: '', hatali: '0', not: '' });
  const [qcSaving, setQcSaving] = useState(false);

  const [araStokTarget, setAraStokTarget] = useState<DizgiAraStokBakiyesi | null>(null);
  const [araStokForm, setAraStokForm] = useState({ adet: '10', firma: DIZGI_FASON_VARSAYILAN, not: '' });
  const [araStokSaving, setAraStokSaving] = useState(false);
  const [smdBusyId, setSmdBusyId] = useState<string | null>(null);
  const [sonDipPaketi, setSonDipPaketi] = useState<DizgiAraStokCekSonucu | null>(null);

  const [copiedId, setCopiedId] = useState<string | null>(null);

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

  const seciliKart = aktifKartlar.find((part) => part.id === yeni.partId) || null;

  const sayimlar = useMemo(() => {
    const smdSonu = dizgiAsamaSirasi('smd_diziliyor');
    const dipSonu = dizgiAsamaSirasi('dip_diziliyor');
    const adetToplam = (list: { adet: number }[]) => list.reduce((sum, o) => sum + Number(o.adet || 0), 0);
    return {
      smd: orders.filter((o) => dizgiAsamaSirasi(o.durum) <= smdSonu).length,
      dip: orders.filter((o) => {
        const sira = dizgiAsamaSirasi(o.durum);
        return sira > smdSonu && sira <= dipSonu;
      }).length,
      kalite: orders.filter((o) => o.durum === 'ewatt_devredildi').length,
      stok: orders.filter((o) => o.durum === 'stok_onaylandi').length,
      araStokAdet: adetToplam(araStok),
      smdAdet: adetToplam(orders.filter((o) => dizgiAsamaSirasi(o.durum) <= smdSonu)),
      dipAdet: adetToplam(orders.filter((o) => {
        const sira = dizgiAsamaSirasi(o.durum);
        return sira > smdSonu && sira <= dipSonu;
      })),
      tamamlananAdet: adetToplam(orders.filter((o) => o.durum === 'ewatt_devredildi' || o.durum === 'stok_onaylandi')),
    };
  }, [orders, araStok]);

  const openNew = () => {
    setYeni({ partId: '', adet: '1', firmaSorumlu: DIZGI_FASON_VARSAYILAN });
    setNewOpen(true);
  };

  const handleCopy = async (order: StokDizgi) => {
    const url = dizgiTakipUrl(order.public_token);
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // Eski tarayıcılar için yedek kopyalama.
      const textarea = document.createElement('textarea');
      textarea.value = url;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
    }
    setCopiedId(order.id);
    window.setTimeout(
      () => setCopiedId((prev) => (prev === order.id ? null : prev)),
      2000
    );
    onShowToast(`${order.takip_kodu} için ortak takip linki kopyalandı.`, 'success');
  };

  const handleCreate = async () => {
    if (!yeni.partId) {
      onShowToast('Kart seçimi zorunludur.', 'error');
      return;
    }
    const adet = Math.trunc(Number(yeni.adet) || 0);
    if (adet <= 0) {
      onShowToast('Adet 0’dan büyük olmalıdır.', 'error');
      return;
    }
    setSaving(true);
    try {
      const olusturulan = await createDizgiEmri({
        partId: yeni.partId,
        adet,
        firmaSorumlu: yeni.firmaSorumlu || DIZGI_FASON_VARSAYILAN,
      });
      onShowToast(`${olusturulan.takip_kodu} dizgi iş paketi oluşturuldu.`, 'success');
      playNotificationSound();
      notifyApp({
        type: 'order',
        title: 'Yeni Dizgi İş Paketi',
        body: `${olusturulan.takip_kodu} · ${olusturulan.adet} adet · ${dizgiFirmaAdi(olusturulan.firma_sorumlu)}`,
        actor: currentUser.fullName || currentUser.email,
      });
      setNewOpen(false);
      await onReload();
    } catch (err: any) {
      onShowToast(err?.message || 'Dizgi iş paketi oluşturulamadı.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const openQc = (order: StokDizgi) => {
    setQcTarget(order);
    setQcForm({ saglam: String(order.adet), hatali: '0', not: '' });
  };

  const handleQc = async () => {
    if (!qcTarget) return;
    const saglam = Math.trunc(Number(qcForm.saglam) || 0);
    const hatali = Math.trunc(Number(qcForm.hatali) || 0);
    if (saglam <= 0) {
      onShowToast('Sağlam adet 0’dan büyük olmalıdır.', 'error');
      return;
    }
    if (hatali < 0 || saglam + hatali > qcTarget.adet) {
      onShowToast('Sağlam + hatalı adet, iş paketi adedini aşamaz.', 'error');
      return;
    }
    setQcSaving(true);
    try {
      await onaylaDizgiQc({
        id: qcTarget.id,
        saglamAdet: saglam,
        hataliAdet: hatali,
        not: qcForm.not,
        yapan: currentUser.fullName || currentUser.email,
      });
      onShowToast(
        `${qcTarget.takip_kodu} onaylandı. ${saglam} adet stoğa aktarıldı.`,
        'success'
      );
      notifyApp({
        type: 'stock',
        title: 'Kart Dizgi Kalite Kontrol Onayı',
        body: `${qcTarget.takip_kodu} onaylandı. ${saglam} adet sağlam, ${hatali} adet hatalı. Stoğa yalnızca ${saglam} adet girişi yapıldı.`,
        actor: currentUser.fullName || currentUser.email,
      });
      setQcTarget(null);
      await onReload();
    } catch (err: any) {
      onShowToast(err?.message || 'Kalite kontrol onayı kaydedilemedi.', 'error');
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
            SMD → DIP → {DIZGI_ALICI_BIRIM}. Dizgi Süreci firmaları tek ortak link
            üzerinden aşamaları ilerletir; EWatt devrinden sonra link salt okunur.
          </p>
        </div>
        {isStokAdmin && (
          <button onClick={openNew} className={btnPrimary}>
            <Plus className="w-4 h-4" /> Yeni Dizgi İş Paketi
          </button>
        )}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard
          label="SMD Aşamasında"
          value={sayimlar.smd}
          hint="gönderildi + SMD adımları"
          tone="blue"
          icon={<ClipboardList className="w-5 h-5" />}
        />
        <StatCard
          label="DIP Aşamasında"
          value={sayimlar.dip}
          hint="DIP devri + dizgi"
          tone="amber"
          icon={<Copy className="w-5 h-5" />}
        />
        <StatCard
          label="Kalite Kontrol Bekleyen (EWatt'a Devredilen)"
          value={sayimlar.kalite}
          hint="QC onayı bekliyor"
          tone={sayimlar.kalite > 0 ? 'amber' : 'green'}
          icon={<ShieldCheck className="w-5 h-5" />}
        />
        <StatCard
          label="Stoğa Alınan"
          value={sayimlar.stok}
          hint="QC onayı tamamlandı"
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
              SMD tamamlanan kartlar DIP ara stoğa alınır; EWatt admini kısmi adet çekerek DIP başlatır.
            </p>
          </div>
          <span className="rounded-lg border border-[#2D9CDB]/25 bg-[#0e1b33]/60 px-2 py-1 text-[10px] font-bold text-[#8FD3FF]">
            Dizgi Atölyesi ile canlı
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
          {[
            { label: 'DIP Ara Stokta Bekleyen', value: sayimlar.araStokAdet, tone: 'text-amber-400' },
            { label: "Aktif SMD'de Olan", value: sayimlar.smdAdet, tone: 'text-sky-400' },
            { label: "Aktif DIP'te Olan", value: sayimlar.dipAdet, tone: 'text-orange-400' },
            { label: 'Tamamlanan / Teslim Edilen', value: sayimlar.tamamlananAdet, tone: 'text-emerald-400' },
          ].map((kutu) => (
            <div key={kutu.label} className="min-w-0 rounded-xl border border-gray-700/60 bg-gray-900/40 p-3">
              <div className="text-[10px] font-bold leading-tight text-gray-400">{kutu.label}</div>
              <div className={`mt-1 text-2xl font-black tabular-nums ${kutu.tone}`}>{kutu.value}</div>
              <div className="text-[10px] text-gray-500">adet</div>
            </div>
          ))}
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
            description="Yeni bir dizgi iş paketi oluşturup ortak takip linkini dizgi süreci firmasına iletebilirsiniz."
            action={
              isStokAdmin ? (
                <button onClick={openNew} className={btnPrimary}>Yeni Dizgi İş Paketi</button>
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
              const link = dizgiTakipUrl(order.public_token);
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
                      <a
                        href={dizgiWhatsappUrl(order, partDisplayName, link)}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="WhatsApp'a Gönder"
                        className="inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white transition-colors hover:bg-emerald-500 cursor-pointer"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        WhatsApp'a Gönder
                      </a>
                      <button
                        type="button"
                        onClick={() => void handleCopy(order)}
                        title="Linki Kopyala"
                        aria-label="Linki Kopyala"
                        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-gray-700 bg-gray-800/70 text-gray-300 transition-colors hover:bg-gray-700 hover:text-white cursor-pointer"
                      >
                        {copiedId === order.id ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Link2 className="w-3.5 h-3.5" />
                        )}
                      </button>
                      {isStokAdmin && order.durum === 'ewatt_devredildi' && (
                        <button
                          onClick={() => openQc(order)}
                          className={btnPrimary}
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          Kalite Kontrolü Onayla &amp; Stoğa Aktar
                        </button>
                      )}
                      {isStokAdmin && order.durum === 'smd_diziliyor' && (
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
        open={isStokAdmin && newOpen}
        onClose={() => setNewOpen(false)}
        title="Yeni Dizgi İş Paketi"
        subtitle="Ortak takip linki oluşturulduktan sonra dizgi süreci firmasına iletilir."
        footer={
          <>
            <button
              onClick={() => setNewOpen(false)}
              className={btnSecondary}
              disabled={saving}
            >
              Vazgeç
            </button>
            <button onClick={handleCreate} className={btnPrimary} disabled={saving}>
              {saving ? 'Oluşturuluyor...' : 'İş Paketi Oluştur'}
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
              value={yeni.partId}
              onChange={(e) => setYeni((prev) => ({ ...prev, partId: e.target.value }))}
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
            <Field label="Adet" required>
              <input
                type="number"
                min={1}
                value={yeni.adet}
                onChange={(e) => setYeni((prev) => ({ ...prev, adet: e.target.value }))}
                className={inputCls}
              />
            </Field>
            <Field label="Dizgi Süreci Sorumlu" hint="Varsayılan: DIP Dizgi">
              <input
                value={yeni.firmaSorumlu}
                onChange={(e) =>
                  setYeni((prev) => ({ ...prev, firmaSorumlu: e.target.value }))
                }
                placeholder={DIZGI_FASON_VARSAYILAN}
                className={inputCls}
              />
            </Field>
          </div>
          <div className="rounded-xl border border-[#2D9CDB]/25 bg-[#0e1b33]/60 p-3 text-[11px] text-gray-400">
            Alıcı birim: <b className="text-gray-200">{DIZGI_ALICI_BIRIM}</b>. Dış
            linkten yalnızca sıradaki aşama ilerletilebilir; EWatt devrinden sonra
            link otomatik olarak salt okunur moda geçer.
          </div>
        </div>
      </Modal>

      <Modal
        open={isStokAdmin && !!qcTarget}
        onClose={() => setQcTarget(null)}
        title="Kalite Kontrolü Onayla & Stoğa Aktar"
        subtitle={qcTarget ? `${qcTarget.takip_kodu} · ${qcTarget.adet} adet` : ''}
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
              {qcSaving ? 'Onaylanıyor...' : 'Onayla ve Stoğa Aktar'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="rounded-xl border border-amber-500/40 bg-amber-950/30 p-3 text-xs text-amber-200">
            Yalnızca <b>sağlam adet</b> stok hareketi olarak Giriş yapılır. Hatalı
            adet stoğa aktarılmaz.
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Sağlam Adet" required>
              <input
                type="number"
                min={1}
                value={qcForm.saglam}
                onChange={(e) =>
                  setQcForm((prev) => ({ ...prev, saglam: e.target.value }))
                }
                className={inputCls}
              />
            </Field>
            <Field label="Hatalı Adet">
              <input
                type="number"
                min={0}
                value={qcForm.hatali}
                onChange={(e) =>
                  setQcForm((prev) => ({ ...prev, hatali: e.target.value }))
                }
                className={inputCls}
              />
            </Field>
          </div>
          <Field label="QC Notu" hint="Opsiyonel; onaylayan kişi otomatik kaydedilir.">
            <textarea
              value={qcForm.not}
              onChange={(e) => setQcForm((prev) => ({ ...prev, not: e.target.value }))}
              rows={3}
              placeholder="Kontrol sonucu..."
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
