import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRightLeft,
  Banknote,
  CheckCircle2,
  Clock3,
  Loader2,
  Package,
  Phone,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  User,
  X,
  XCircle,
} from 'lucide-react';
import { supabase } from '../supabaseClient';
import { fetchModels } from '../stok/stokApi';
import type { StokModel } from '../stok/types';
import { formatDateTR } from '../utils/dateFormat';
import { notifyApp } from '../lib/appNotifications';

type SatisKanali = 'internet' | 'bayi' | 'elden';
type FizikselDurum = 'saglam_sifir' | 'kullanilmis_calisiyor' | 'arizali' | 'hasarli';
type TalepTuru = 'para_iadesi' | 'degisim';
type IadeDurum = 'teslim_alindi' | 'degisim_bekliyor' | 'ucret_iadesi_bekliyor' | 'tamamlandi' | 'reddedildi';

interface IadeKaydi {
  id: string;
  iade_kodu: string | null;
  satis_kanali: SatisKanali;
  musteri_ad: string;
  musteri_telefon: string | null;
  model_id: string | null;
  model_ad: string;
  seri_no: string;
  fiziksel_durum: FizikselDurum;
  talep_turu: TalepTuru;
  durum: IadeDurum;
  yeni_model_id: string | null;
  yeni_model_ad: string | null;
  yeni_seri_no: string | null;
  iade_tutari: number | null;
  hasar_notu: string | null;
  olusturan_ad: string | null;
  created_at: string;
  updated_at: string;
}

interface Props {
  currentUserName?: string | null;
}

const KANAL_LABEL: Record<SatisKanali, string> = {
  internet: 'İnternet',
  bayi: 'Son Satıcı / Bayi',
  elden: 'Elden Satış',
};

const FIZIKSEL_LABEL: Record<FizikselDurum, string> = {
  saglam_sifir: 'Kutusunda Sıfır / Sağlam',
  kullanilmis_calisiyor: 'Kullanılmış / Çalışıyor',
  arizali: 'Arızalı',
  hasarli: 'Kasa / Kablo Hasarlı',
};

const TALEP_LABEL: Record<TalepTuru, string> = {
  para_iadesi: 'Para İadesi',
  degisim: 'Başka Cihazla Değişim',
};

const DURUM_LABEL: Record<IadeDurum, string> = {
  teslim_alindi: 'Teslim Alındı',
  degisim_bekliyor: 'Değişim Bekliyor',
  ucret_iadesi_bekliyor: 'Ücret İadesi Bekliyor',
  tamamlandi: 'Tamamlandı',
  reddedildi: 'Reddedildi',
};

const DURUM_TONE: Record<IadeDurum, string> = {
  teslim_alindi: 'bg-[#2D9CDB]/15 text-[#2D9CDB] border-[#2D9CDB]/40',
  degisim_bekliyor: 'bg-amber-950/40 text-amber-300 border-amber-500/40',
  ucret_iadesi_bekliyor: 'bg-orange-950/40 text-orange-300 border-orange-500/40',
  tamamlandi: 'bg-[#2ED9A0]/15 text-[#2ED9A0] border-[#2ED9A0]/40',
  reddedildi: 'bg-red-950/40 text-red-300 border-red-500/40',
};

const FIZIKSEL_TONE: Record<FizikselDurum, string> = {
  saglam_sifir: 'bg-emerald-950/40 text-emerald-300 border-emerald-500/40',
  kullanilmis_calisiyor: 'bg-sky-950/40 text-sky-300 border-sky-500/40',
  arizali: 'bg-amber-950/40 text-amber-300 border-amber-500/40',
  hasarli: 'bg-red-950/40 text-red-300 border-red-500/40',
};

const EMPTY_FORM = {
  satis_kanali: 'internet' as SatisKanali,
  musteri_ad: '',
  musteri_telefon: '',
  model_id: '',
  model_ad: '',
  seri_no: '',
  fiziksel_durum: 'saglam_sifir' as FizikselDurum,
  talep_turu: 'para_iadesi' as TalepTuru,
  hasar_notu: '',
};

function mapRow(row: any): IadeKaydi {
  return {
    id: String(row.id),
    iade_kodu: row.iade_kodu ?? null,
    satis_kanali: row.satis_kanali,
    musteri_ad: row.musteri_ad ?? '',
    musteri_telefon: row.musteri_telefon ?? null,
    model_id: row.model_id ?? null,
    model_ad: row.model_ad ?? '',
    seri_no: row.seri_no ?? '',
    fiziksel_durum: row.fiziksel_durum,
    talep_turu: row.talep_turu,
    durum: row.durum,
    yeni_model_id: row.yeni_model_id ?? null,
    yeni_model_ad: row.yeni_model_ad ?? null,
    yeni_seri_no: row.yeni_seri_no ?? null,
    iade_tutari: row.iade_tutari == null ? null : Number(row.iade_tutari),
    hasar_notu: row.hasar_notu ?? null,
    olusturan_ad: row.olusturan_ad ?? null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function norm(s: string | null | undefined): string {
  return String(s ?? '').toLocaleLowerCase('tr-TR').trim();
}

export const IadeDegisim: React.FC<Props> = ({ currentUserName }) => {
  const [items, setItems] = useState<IadeKaydi[]>([]);
  const [models, setModels] = useState<StokModel[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [durumFilter, setDurumFilter] = useState<'all' | IadeDurum>('all');

  const [showCreate, setShowCreate] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [serialHint, setSerialHint] = useState<string | null>(null);
  const [serialHintLoading, setSerialHintLoading] = useState(false);

  const [actionItem, setActionItem] = useState<IadeKaydi | null>(null);
  const [actionMode, setActionMode] = useState<'iade' | 'degisim' | 'reddet' | null>(null);
  const [actionSaving, setActionSaving] = useState(false);
  const [iadeTutari, setIadeTutari] = useState('');
  const [actionNote, setActionNote] = useState('');
  const [yeniModelId, setYeniModelId] = useState('');
  const [yeniSeriNo, setYeniSeriNo] = useState('');

  const load = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const { data, error: qErr } = await supabase
        .from('stok_iade_degisim')
        .select('*')
        .order('created_at', { ascending: false });
      if (qErr) throw qErr;
      setItems((data || []).map(mapRow));
    } catch (e: any) {
      console.error('İade/Değişim yükleme hatası:', e);
      setError(e?.message ? `Kayıtlar yüklenemedi: ${e.message}` : 'Kayıtlar yüklenemedi.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  const loadModels = useCallback(async () => {
    try {
      const data = await fetchModels(false);
      setModels(data.filter((m) => m.aktif !== false));
    } catch (e) {
      console.warn('Modeller yüklenemedi:', e);
    }
  }, []);

  useEffect(() => {
    load(false);
    loadModels();
  }, [load, loadModels]);

  // Seri no geçmiş ipucu
  useEffect(() => {
    const seri = form.seri_no.trim();
    if (seri.length < 4) {
      setSerialHint(null);
      return;
    }
    let cancelled = false;
    const t = setTimeout(async () => {
      setSerialHintLoading(true);
      try {
        const [cihazRes, servisRes] = await Promise.all([
          supabase
            .from('stok_cihazlar')
            .select('seri_no, durum, musteri_adi, stok_models(kisa_ad)')
            .eq('seri_no', seri)
            .limit(1)
            .maybeSingle(),
          supabase
            .from('devices')
            .select('seri_no, durum, customers(ad_soyad)')
            .or(`seri_no.eq.${seri},takip_no.eq.${seri}`)
            .limit(1)
            .maybeSingle(),
        ]);
        if (cancelled) return;
        const parts: string[] = [];
        const cihaz = cihazRes.data as any;
        if (cihaz) {
          const model = Array.isArray(cihaz.stok_models) ? cihaz.stok_models[0] : cihaz.stok_models;
          parts.push(`Stok kaydı bulundu: ${model?.kisa_ad || 'Model'} • Durum: ${cihaz.durum || '-'}${cihaz.musteri_adi ? ` • Müşteri: ${cihaz.musteri_adi}` : ''}`);
        }
        const servis = servisRes.data as any;
        if (servis) {
          const cust = Array.isArray(servis.customers) ? servis.customers[0] : servis.customers;
          parts.push(`Servis geçmişi bulundu${cust?.ad_soyad ? `: ${cust.ad_soyad}` : ''}${servis.durum ? ` • Durum: ${servis.durum}` : ''}`);
        }
        setSerialHint(parts.length > 0 ? parts.join(' | ') : 'Bu seri numarasına ait kayıt bulunamadı (yine de kaydedebilirsiniz).');
      } catch {
        if (!cancelled) setSerialHint(null);
      } finally {
        if (!cancelled) setSerialHintLoading(false);
      }
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [form.seri_no]);

  const counts = useMemo(() => {
    const c = { teslim_alindi: 0, degisim_bekliyor: 0, ucret_iadesi_bekliyor: 0, tamamlandi: 0, reddedildi: 0 };
    for (const it of items) c[it.durum] += 1;
    return c;
  }, [items]);

  const filtered = useMemo(() => {
    const q = norm(search);
    return items.filter((it) => {
      if (durumFilter !== 'all' && it.durum !== durumFilter) return false;
      if (!q) return true;
      return [it.iade_kodu, it.musteri_ad, it.musteri_telefon, it.model_ad, it.seri_no, it.yeni_model_ad, it.yeni_seri_no, KANAL_LABEL[it.satis_kanali], DURUM_LABEL[it.durum]].some((v) => norm(v).includes(q));
    });
  }, [items, search, durumFilter]);

  const openCreate = () => {
    setForm(EMPTY_FORM);
    setSerialHint(null);
    setError(null);
    setNotice(null);
    setShowCreate(true);
  };

  const saveCreate = async () => {
    if (!form.musteri_ad.trim()) { setError('Müşteri adı zorunludur.'); return; }
    if (!form.seri_no.trim()) { setError('Cihaz seri numarası zorunludur.'); return; }
    if (!form.model_id && !form.model_ad.trim()) { setError('Cihaz modeli seçilmelidir.'); return; }
    setSaving(true);
    setError(null);
    try {
      const selectedModel = models.find((m) => m.id === form.model_id);
      const payload = {
        satis_kanali: form.satis_kanali,
        musteri_ad: form.musteri_ad.trim(),
        musteri_telefon: form.musteri_telefon.trim() || null,
        model_id: form.model_id || null,
        model_ad: (selectedModel?.kisa_ad || form.model_ad).trim(),
        seri_no: form.seri_no.trim(),
        fiziksel_durum: form.fiziksel_durum,
        talep_turu: form.talep_turu,
        durum: (form.talep_turu === 'para_iadesi' ? 'ucret_iadesi_bekliyor' : 'degisim_bekliyor') as IadeDurum,
        hasar_notu: form.hasar_notu.trim() || null,
        olusturan_ad: currentUserName?.trim() || null,
      };
      const { error: insErr } = await supabase.from('stok_iade_degisim').insert(payload);
      if (insErr) throw insErr;

      notifyApp({
        type: 'record',
        title: 'Yeni İade / Değişim Kaydı',
        body: `${payload.musteri_ad} • ${payload.model_ad} • ${TALEP_LABEL[payload.talep_turu]}`,
        actor: payload.olusturan_ad || undefined,
      });

      setShowCreate(false);
      setNotice('İade/Değişim kaydı oluşturuldu.');
      await load(true);
    } catch (e: any) {
      console.error('İade kaydı oluşturulamadı:', e);
      setError(e?.message || 'Kayıt oluşturulamadı.');
    } finally {
      setSaving(false);
    }
  };

  const openAction = (item: IadeKaydi, mode: 'iade' | 'degisim' | 'reddet') => {
    setActionItem(item);
    setActionMode(mode);
    setIadeTutari(item.iade_tutari != null ? String(item.iade_tutari) : '');
    setActionNote('');
    setYeniModelId('');
    setYeniSeriNo('');
    setError(null);
    setNotice(null);
  };

  const closeAction = () => {
    if (actionSaving) return;
    setActionItem(null);
    setActionMode(null);
  };

  const runAction = async () => {
    if (!actionItem || !actionMode) return;
    setActionSaving(true);
    setError(null);
    try {
      const aksiyon = actionMode === 'iade' ? 'ucret_iadesi_tamamla' : actionMode === 'degisim' ? 'degisim_tamamla' : 'reddet';
      const yeniModel = models.find((m) => m.id === yeniModelId);
      const { data, error: rpcErr } = await supabase.rpc('stok_iade_tamamla', {
        p_iade_id: actionItem.id,
        p_aksiyon: aksiyon,
        p_yeni_model_id: actionMode === 'degisim' ? (yeniModelId || null) : null,
        p_yeni_model_ad: actionMode === 'degisim' ? (yeniModel?.kisa_ad || null) : null,
        p_yeni_seri_no: actionMode === 'degisim' ? (yeniSeriNo.trim() || null) : null,
        p_iade_tutari: actionMode === 'iade' && iadeTutari.trim() ? Number(iadeTutari.replace(',', '.')) : null,
        p_not: actionNote.trim() || null,
        p_actor: currentUserName?.trim() || null,
      });
      if (rpcErr) throw rpcErr;

      const result = (data || {}) as any;
      const parts: string[] = [];
      if (actionMode === 'reddet') parts.push('İade reddedildi.');
      if (actionMode === 'iade') parts.push('Ücret iadesi tamamlandı.');
      if (actionMode === 'degisim') parts.push('Değişim tamamlandı.');
      if (result.eski_stoga_alindi) parts.push('İade edilen cihaz stoğa +1 eklendi.');
      if (result.servis_acildi) parts.push('Arızalı/hasarlı cihaz Teknik Servis > Bakılıyor kaydına yönlendirildi.');
      if (result.yeni_stok_dusuldu) parts.push('Verilen yeni cihaz stoktan -1 düşüldü.');
      if (result.stok_yetersiz_uyarisi) parts.push('Uyarı: Yeni model stoğu yetersizdi, stok yine de düşüldü.');

      notifyApp({
        type: actionMode === 'reddet' ? 'status' : 'stock',
        title: actionMode === 'reddet' ? 'İade Reddedildi' : actionMode === 'degisim' ? 'Değişim Tamamlandı' : 'Ücret İadesi Tamamlandı',
        body: `${actionItem.iade_kodu || 'IAD'} • ${actionItem.musteri_ad} • ${actionItem.model_ad}`,
        actor: currentUserName?.trim() || undefined,
      });

      setNotice(parts.join(' '));
      closeAction();
      await load(true);
    } catch (e: any) {
      console.error('İade aksiyonu başarısız:', e);
      setError(e?.message || 'İşlem tamamlanamadı.');
    } finally {
      setActionSaving(false);
    }
  };
  const summaryCards = [
    { key: 'teslim_alindi', label: 'Teslim Alındı', value: counts.teslim_alindi, icon: <Package className="w-5 h-5 text-[#2D9CDB]" />, tone: 'text-[#2D9CDB]' },
    { key: 'degisim_bekliyor', label: 'Değişim Bekliyor', value: counts.degisim_bekliyor, icon: <ArrowRightLeft className="w-5 h-5 text-amber-300" />, tone: 'text-amber-300' },
    { key: 'ucret_iadesi_bekliyor', label: 'Ücret İadesi Bekliyor', value: counts.ucret_iadesi_bekliyor, icon: <Banknote className="w-5 h-5 text-orange-300" />, tone: 'text-orange-300' },
    { key: 'tamamlandi', label: 'Tamamlandı', value: counts.tamamlandi, icon: <CheckCircle2 className="w-5 h-5 text-[#2ED9A0]" />, tone: 'text-[#2ED9A0]' },
  ] as const;

  return (
    <div className="space-y-6 pb-12">
      <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {summaryCards.map((card) => (
          <button
            key={card.key}
            type="button"
            onClick={() => setDurumFilter((prev) => (prev === card.key ? 'all' : (card.key as IadeDurum)))}
            className={`neon-glow-card rounded-2xl p-4 sm:p-5 flex flex-col justify-between text-left cursor-pointer transition-transform hover:-translate-y-0.5 ${durumFilter === card.key ? 'ring-2 ring-[#2D9CDB]/50' : ''}`}
          >
            <div className="flex items-center justify-between mb-2 gap-2">
              <span className="text-xs font-bold text-gray-300 uppercase tracking-wider">{card.label}</span>
              <div className="w-8 h-8 rounded-lg bg-[#0e1b33] flex items-center justify-center border border-[#2D9CDB]/30 shrink-0">{card.icon}</div>
            </div>
            <div className={`text-3xl font-black tabular-nums ${card.tone}`}>{card.value}</div>
          </button>
        ))}
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-950/40 border border-red-500/40 text-red-300 text-sm flex items-center gap-2.5">
          <AlertCircle className="w-5 h-5 text-red-400 shrink-0" />
          <span className="break-words">{error}</span>
        </div>
      )}
      {notice && (
        <div className="p-4 rounded-xl bg-emerald-950/30 border border-emerald-500/30 text-emerald-200 text-sm flex items-center gap-2.5">
          <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
          <span className="break-words">{notice}</span>
        </div>
      )}

      <div className="neon-glow-card rounded-2xl p-5 sm:p-7 shadow-2xl">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-[#2D9CDB]/20">
          <div>
            <h2 className="text-xl sm:text-2xl font-black text-white flex items-center gap-2">
              <RotateCcw className="w-6 h-6 text-[#2ED9A0]" />
              <span>İade &amp; Değişim</span>
            </h2>
            <p className="text-sm text-gray-300 mt-0.5">
              Gelen cihaz iadelerini kaydedin, ücret iadesi veya değişim olarak sonuçlandırın.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => load(true)}
              disabled={loading || refreshing}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0e1b33] hover:bg-[#1a3158] border border-[#2D9CDB]/40 text-[#2D9CDB] font-bold text-xs transition-colors cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin text-[#2ED9A0]' : ''}`} />
              <span>Yenile</span>
            </button>
            <button
              type="button"
              onClick={openCreate}
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#2ED9A0] hover:bg-[#27c08d] text-slate-950 font-black text-sm transition-colors cursor-pointer shadow-md shadow-[#2ED9A0]/20"
            >
              <Plus className="w-4 h-4" />
              <span>Yeni İade / Değişim Kaydı</span>
            </button>
          </div>
        </div>

        <div className="mt-4 pt-4 border-t border-[#2D9CDB]/15 flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="relative flex-1 min-w-0">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#2D9CDB] pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="İade kodu, müşteri, seri no, model ara..."
              className="w-full pl-10 pr-11 py-2.5 rounded-xl bg-[#0e1b33] border border-[#2D9CDB]/40 text-gray-200 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-[#2D9CDB]/50 transition-colors"
            />
            {search && (
              <button type="button" onClick={() => setSearch('')} className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-[#1a3158] transition-colors cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#0e1b33] border border-[#2D9CDB]/30 shrink-0 overflow-x-auto">
            {([
              { v: 'all', l: 'Tümü' },
              { v: 'degisim_bekliyor', l: 'Değişim' },
              { v: 'ucret_iadesi_bekliyor', l: 'Ücret İadesi' },
              { v: 'tamamlandi', l: 'Tamamlandı' },
            ] as const).map((opt) => (
              <button
                key={opt.v}
                type="button"
                onClick={() => setDurumFilter(opt.v as any)}
                className={`px-3 py-1.5 rounded-lg text-xs font-black whitespace-nowrap transition-colors cursor-pointer ${durumFilter === opt.v ? 'bg-[#2D9CDB] border border-transparent text-white shadow-md shadow-[#2D9CDB]/20' : 'appearance-none bg-transparent border border-slate-700/50 text-gray-300 hover:text-white hover:bg-[#1a3158]'}`}
              >
                {opt.l}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="py-12 flex flex-col items-center justify-center gap-3 text-gray-400">
            <Loader2 className="w-7 h-7 animate-spin text-[#2ED9A0]" />
            <span className="text-sm font-bold">İade kayıtları yükleniyor...</span>
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-12 text-center">
            <RotateCcw className="w-12 h-12 text-gray-500 mx-auto mb-3" />
            <h3 className="text-lg font-bold text-white">Kayıt Bulunamadı</h3>
            <p className="text-sm text-gray-400 max-w-sm mx-auto mt-1">Henüz iade/değişim kaydı yok veya filtreye uyan kayıt bulunamadı.</p>
          </div>
        ) : (
          <div className="divide-y divide-[#2D9CDB]/15 mt-3">
            {filtered.map((item) => {
              const isDone = item.durum === 'tamamlandi' || item.durum === 'reddedildi';
              return (
                <div key={item.id} className="py-4 sm:py-5 flex flex-col xl:flex-row xl:items-start justify-between gap-4 hover:bg-[#0e1b33]/60 -mx-3 px-3 rounded-xl transition-colors">
                  <div className="space-y-2 flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-lg font-black text-white break-words">{item.musteri_ad}</span>
                      <span className="font-mono text-xs font-bold px-2.5 py-0.5 rounded bg-[#0e1b33] text-gray-200 border border-[#2D9CDB]/40">{item.iade_kodu || 'IAD-'}</span>
                      <span className={`text-xs font-extrabold uppercase px-2.5 py-0.5 rounded-full border ${DURUM_TONE[item.durum]}`}>{DURUM_LABEL[item.durum]}</span>
                      <span className={`text-xs font-bold px-2.5 py-0.5 rounded-full border ${FIZIKSEL_TONE[item.fiziksel_durum]}`}>{FIZIKSEL_LABEL[item.fiziksel_durum]}</span>
                    </div>
                    <p className="text-base font-bold text-gray-200 flex items-center gap-2 flex-wrap">
                      <Package className="w-4 h-4 text-[#2D9CDB] shrink-0" />
                      <span>{item.model_ad}</span>
                      <span className="font-mono text-xs px-2 py-0.5 rounded bg-[#0e1b33] text-gray-300 border border-[#2D9CDB]/30">Seri: {item.seri_no}</span>
                    </p>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-400">
                      <span className="flex items-center gap-1"><Clock3 className="w-3.5 h-3.5 text-[#2ED9A0]" />{formatDateTR(item.created_at, '-')}</span>
                      <span className="font-bold text-gray-300">{KANAL_LABEL[item.satis_kanali]}</span>
                      <span className="font-bold text-[#2D9CDB]">{TALEP_LABEL[item.talep_turu]}</span>
                      {item.musteri_telefon && <span className="flex items-center gap-1"><Phone className="w-3.5 h-3.5 text-[#2D9CDB]" />{item.musteri_telefon}</span>}
                      {item.olusturan_ad && <span className="flex items-center gap-1"><User className="w-3.5 h-3.5 text-gray-400" />{item.olusturan_ad}</span>}
                    </div>
                    {item.hasar_notu && (
                      <p className="text-xs text-gray-300 flex items-start gap-1.5">
                        <ShieldAlert className="w-3.5 h-3.5 text-amber-300 shrink-0 mt-0.5" />
                        <span>Not: <strong className="text-white">{item.hasar_notu}</strong></span>
                      </p>
                    )}
                    {(item.yeni_model_ad || item.yeni_seri_no) && (
                      <p className="text-xs text-emerald-200 flex items-start gap-1.5">
                        <ArrowRightLeft className="w-3.5 h-3.5 text-[#2ED9A0] shrink-0 mt-0.5" />
                        <span>Verilen yeni cihaz: <strong>{item.yeni_model_ad || '-'}</strong>{item.yeni_seri_no ? ` • Seri: ${item.yeni_seri_no}` : ''}</span>
                      </p>
                    )}
                    {item.iade_tutari != null && (
                      <p className="text-xs text-orange-200 flex items-start gap-1.5">
                        <Banknote className="w-3.5 h-3.5 text-orange-300 shrink-0 mt-0.5" />
                        <span>İade tutarı: <strong>{item.iade_tutari.toLocaleString('tr-TR')} TL</strong></span>
                      </p>
                    )}
                  </div>

                  {!isDone && (
                    <div className="shrink-0 flex flex-col sm:flex-row xl:flex-col gap-2 xl:w-56">
                      {item.talep_turu === 'para_iadesi' && (
                        <button type="button" onClick={() => openAction(item, 'iade')} className="flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-orange-500/90 hover:bg-orange-500 text-white text-xs font-black transition-colors cursor-pointer">
                          <Banknote className="w-4 h-4" />
                          <span>Ücret İadesini Tamamla</span>
                        </button>
                      )}
                      {item.talep_turu === 'degisim' && (
                        <button type="button" onClick={() => openAction(item, 'degisim')} className="flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-[#2D9CDB] hover:bg-[#2487c0] text-white text-xs font-black transition-colors cursor-pointer">
                          <ArrowRightLeft className="w-4 h-4" />
                          <span>Değişimi Tamamla</span>
                        </button>
                      )}
                      <button type="button" onClick={() => openAction(item, 'reddet')} className="flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-red-950/50 hover:bg-red-900/70 border border-red-500/40 text-red-200 text-xs font-black transition-colors cursor-pointer">
                        <XCircle className="w-4 h-4" />
                        <span>İadeyi Reddet / Geri Gönder</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Yeni Kayıt Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-start sm:items-center justify-center p-3 sm:p-6 overflow-y-auto" onMouseDown={(e) => { if (e.target === e.currentTarget && !saving) setShowCreate(false); }}>
          <div className="w-full max-w-3xl rounded-2xl border border-[#2D9CDB]/35 bg-[#0B132B] shadow-2xl my-auto">
            <div className="px-5 py-4 border-b border-[#2D9CDB]/20 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-lg sm:text-xl font-black text-white">Yeni İade / Değişim Kaydı</h3>
                <p className="text-xs text-gray-400 mt-0.5">Müşteriden gelen cihazı kaydedin; sonuçlandırma sonrası stok/servis otomatik yönlenir.</p>
              </div>
              <button type="button" onClick={() => !saving && setShowCreate(false)} className="p-2 rounded-lg text-gray-400 hover:text-white hover:bg-[#0e1b33] cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="block">
                  <span className="block text-xs font-bold text-gray-300 mb-1.5">Satış Kanalı <span className="text-red-400">*</span></span>
                  <select value={form.satis_kanali} onChange={(e) => setForm((p) => ({ ...p, satis_kanali: e.target.value as SatisKanali }))} className="w-full min-h-11 rounded-xl bg-[#0e1b33] border border-[#2D9CDB]/30 px-3 py-2 text-sm text-white focus:outline-none focus:border-[#2ED9A0]">
                    <option value="internet">İnternet</option>
                    <option value="bayi">Son Satıcı / Bayi</option>
                    <option value="elden">Elden Satış</option>
                  </select>
                </label>
                <label className="block">
                  <span className="block text-xs font-bold text-gray-300 mb-1.5">Müşteri Talebi <span className="text-red-400">*</span></span>
                  <select value={form.talep_turu} onChange={(e) => setForm((p) => ({ ...p, talep_turu: e.target.value as TalepTuru }))} className="w-full min-h-11 rounded-xl bg-[#0e1b33] border border-[#2D9CDB]/30 px-3 py-2 text-sm text-white focus:outline-none focus:border-[#2ED9A0]">
                    <option value="para_iadesi">Para İadesi</option>
                    <option value="degisim">Başka Cihazla Değişim</option>
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="block">
                  <span className="block text-xs font-bold text-gray-300 mb-1.5">Müşteri Adı <span className="text-red-400">*</span></span>
                  <input value={form.musteri_ad} onChange={(e) => setForm((p) => ({ ...p, musteri_ad: e.target.value }))} placeholder="Ad Soyad / Firma" className="w-full min-h-11 rounded-xl bg-[#0e1b33] border border-[#2D9CDB]/30 px-3 py-2 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-[#2ED9A0]" />
                </label>
                <label className="block">
                  <span className="block text-xs font-bold text-gray-300 mb-1.5">Telefon</span>
                  <input value={form.musteri_telefon} onChange={(e) => setForm((p) => ({ ...p, musteri_telefon: e.target.value }))} placeholder="05xx..." className="w-full min-h-11 rounded-xl bg-[#0e1b33] border border-[#2D9CDB]/30 px-3 py-2 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-[#2ED9A0]" />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="block">
                  <span className="block text-xs font-bold text-gray-300 mb-1.5">Cihaz Modeli <span className="text-red-400">*</span></span>
                  <select value={form.model_id} onChange={(e) => { const id = e.target.value; const m = models.find((x) => x.id === id); setForm((p) => ({ ...p, model_id: id, model_ad: m?.kisa_ad || p.model_ad })); }} className="w-full min-h-11 rounded-xl bg-[#0e1b33] border border-[#2D9CDB]/30 px-3 py-2 text-sm text-white focus:outline-none focus:border-[#2ED9A0]">
                    <option value="">Model seçin...</option>
                    {models.map((m) => (
                      <option key={m.id} value={m.id}>{m.kisa_ad}{m.tam_ad ? ` — ${m.tam_ad}` : ''} (Stok: {m.hazir_stok ?? 0})</option>
                    ))}
                  </select>
                  {!form.model_id && (
                    <input value={form.model_ad} onChange={(e) => setForm((p) => ({ ...p, model_ad: e.target.value }))} placeholder="Listede yoksa model adını yazın" className="mt-2 w-full min-h-11 rounded-xl bg-[#0e1b33] border border-[#2D9CDB]/30 px-3 py-2 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-[#2ED9A0]" />
                  )}
                </label>
                <label className="block">
                  <span className="block text-xs font-bold text-gray-300 mb-1.5">Cihaz Seri No <span className="text-red-400">*</span></span>
                  <input value={form.seri_no} onChange={(e) => setForm((p) => ({ ...p, seri_no: e.target.value }))} placeholder="EWA-..." className="w-full min-h-11 rounded-xl bg-[#0e1b33] border border-[#2D9CDB]/30 px-3 py-2 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-[#2ED9A0] font-mono" />
                  {serialHintLoading && <p className="text-[11px] text-gray-400 mt-1">Seri geçmişi kontrol ediliyor...</p>}
                  {!serialHintLoading && serialHint && <p className="text-[11px] text-[#2D9CDB] mt-1">{serialHint}</p>}
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="block">
                  <span className="block text-xs font-bold text-gray-300 mb-1.5">Fiziksel Durum <span className="text-red-400">*</span></span>
                  <select value={form.fiziksel_durum} onChange={(e) => setForm((p) => ({ ...p, fiziksel_durum: e.target.value as FizikselDurum }))} className="w-full min-h-11 rounded-xl bg-[#0e1b33] border border-[#2D9CDB]/30 px-3 py-2 text-sm text-white focus:outline-none focus:border-[#2ED9A0]">
                    <option value="saglam_sifir">Kutusunda Sıfır / Sağlam</option>
                    <option value="kullanilmis_calisiyor">Kullanılmış / Çalışıyor</option>
                    <option value="arizali">Arızalı</option>
                    <option value="hasarli">Kasa / Kablo Hasarlı</option>
                  </select>
                  <p className="text-[11px] text-gray-500 mt-1">
                    {form.fiziksel_durum === 'saglam_sifir' || form.fiziksel_durum === 'kullanilmis_calisiyor'
                      ? 'Sonuçlandırmada stok +1 artar.'
                      : 'Sonuçlandırmada stoğa eklenmez, Teknik Servis’e “Bakılıyor” kaydı açılır.'}
                  </p>
                </label>
                <label className="block">
                  <span className="block text-xs font-bold text-gray-300 mb-1.5">Açıklama / Hasar Notu</span>
                  <textarea value={form.hasar_notu} onChange={(e) => setForm((p) => ({ ...p, hasar_notu: e.target.value }))} rows={3} placeholder="Kutu durumu, eksik parça, hasar detayı..." className="w-full rounded-xl bg-[#0e1b33] border border-[#2D9CDB]/30 px-3 py-2 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-[#2ED9A0] resize-y" />
                </label>
              </div>
            </div>

            <div className="px-5 py-4 border-t border-[#2D9CDB]/20 flex items-center justify-end gap-2">
              <button type="button" onClick={() => !saving && setShowCreate(false)} className="px-4 py-2.5 rounded-xl bg-[#0e1b33] hover:bg-[#152a4e] border border-[#2D9CDB]/40 text-gray-200 font-bold text-sm cursor-pointer">Vazgeç</button>
              <button type="button" onClick={saveCreate} disabled={saving} className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#2ED9A0] hover:bg-[#27c08d] text-slate-950 font-black text-sm cursor-pointer disabled:opacity-60">
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                <span>{saving ? 'Kaydediliyor...' : 'Kaydı Oluştur'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Aksiyon Modal */}
      {actionItem && actionMode && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-start sm:items-center justify-center p-3 sm:p-6 overflow-y-auto" onMouseDown={(e) => { if (e.target === e.currentTarget) closeAction(); }}>
          <div className="w-full max-w-xl rounded-2xl border border-[#2D9CDB]/35 bg-[#0B132B] shadow-2xl my-auto">
            <div className="px-5 py-4 border-b border-[#2D9CDB]/20 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-lg font-black text-white">
                  {actionMode === 'iade' ? 'Ücret İadesini Tamamla' : actionMode === 'degisim' ? 'Değişimi Tamamla' : 'İadeyi Reddet / Geri Gönder'}
                </h3>
                <p className="text-xs text-gray-400 mt-0.5">{actionItem.iade_kodu} • {actionItem.musteri_ad} • {actionItem.model_ad}</p>
              </div>
              <button type="button" onClick={closeAction} className="p-2 rounded-lg text-gray-400 hover:text-white hover:bg-[#0e1b33] cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div className="rounded-xl bg-[#0e1b33] border border-[#2D9CDB]/20 p-3 text-xs text-gray-300 space-y-1">
                <p><span className="text-gray-400">Fiziksel durum:</span> <strong className="text-white">{FIZIKSEL_LABEL[actionItem.fiziksel_durum]}</strong></p>
                <p><span className="text-gray-400">Sonuç:</span>{' '}
                  {actionItem.fiziksel_durum === 'saglam_sifir' || actionItem.fiziksel_durum === 'kullanilmis_calisiyor'
                    ? <strong className="text-emerald-300">Cihaz stoğa +1 eklenecek.</strong>
                    : <strong className="text-amber-300">Cihaz stoğa eklenmeyecek, Teknik Servis’e “Bakılıyor” kaydı açılacak.</strong>}
                </p>
                {actionMode === 'degisim' && <p><span className="text-gray-400">Değişim:</span> <strong className="text-[#2D9CDB]">Seçilen yeni cihaz stoktan -1 düşecek.</strong></p>}
              </div>

              {actionMode === 'iade' && (
                <label className="block">
                  <span className="block text-xs font-bold text-gray-300 mb-1.5">İade Tutarı (TL) (opsiyonel)</span>
                  <input value={iadeTutari} onChange={(e) => setIadeTutari(e.target.value)} inputMode="decimal" placeholder="Örn. 12500" className="w-full min-h-11 rounded-xl bg-[#0e1b33] border border-[#2D9CDB]/30 px-3 py-2 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-[#2ED9A0]" />
                </label>
              )}

              {actionMode === 'degisim' && (
                <>
                  <label className="block">
                    <span className="block text-xs font-bold text-gray-300 mb-1.5">Verilecek Yeni Cihaz Modeli <span className="text-red-400">*</span></span>
                    <select value={yeniModelId} onChange={(e) => setYeniModelId(e.target.value)} className="w-full min-h-11 rounded-xl bg-[#0e1b33] border border-[#2D9CDB]/30 px-3 py-2 text-sm text-white focus:outline-none focus:border-[#2ED9A0]">
                      <option value="">Model seçin...</option>
                      {models.map((m) => (
                        <option key={m.id} value={m.id}>{m.kisa_ad}{m.tam_ad ? ` — ${m.tam_ad}` : ''} (Stok: {m.hazir_stok ?? 0})</option>
                      ))}
                    </select>
                    {yeniModelId && (() => { const m = models.find((x) => x.id === yeniModelId); const stok = m?.hazir_stok ?? 0; return <p className={`text-[11px] mt-1 ${stok <= 0 ? 'text-amber-300' : 'text-emerald-300'}`}>{stok <= 0 ? 'Uyarı: Bu modelin stoğu yetersiz görünüyor. İşlem yine kaydedilir, stok -1’e düşebilir.' : `Mevcut stok: ${stok}`}</p>; })()}
                  </label>
                  <label className="block">
                    <span className="block text-xs font-bold text-gray-300 mb-1.5">Yeni Cihaz Seri No (opsiyonel)</span>
                    <input value={yeniSeriNo} onChange={(e) => setYeniSeriNo(e.target.value)} placeholder="Verilen cihazın seri numarası" className="w-full min-h-11 rounded-xl bg-[#0e1b33] border border-[#2D9CDB]/30 px-3 py-2 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-[#2ED9A0] font-mono" />
                  </label>
                </>
              )}

              <label className="block">
                <span className="block text-xs font-bold text-gray-300 mb-1.5">{actionMode === 'reddet' ? 'Ret Nedeni' : 'Not (opsiyonel)'}</span>
                <textarea value={actionNote} onChange={(e) => setActionNote(e.target.value)} rows={3} placeholder={actionMode === 'reddet' ? 'İade neden reddedildi / geri gönderildi?' : 'İşlem notu...'} className="w-full rounded-xl bg-[#0e1b33] border border-[#2D9CDB]/30 px-3 py-2 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-[#2ED9A0] resize-y" />
              </label>
            </div>
            <div className="px-5 py-4 border-t border-[#2D9CDB]/20 flex items-center justify-end gap-2">
              <button type="button" onClick={closeAction} disabled={actionSaving} className="px-4 py-2.5 rounded-xl bg-[#0e1b33] hover:bg-[#152a4e] border border-[#2D9CDB]/40 text-gray-200 font-bold text-sm cursor-pointer disabled:opacity-60">Vazgeç</button>
              <button
                type="button"
                onClick={runAction}
                disabled={actionSaving || (actionMode === 'degisim' && !yeniModelId)}
                className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl font-black text-sm cursor-pointer disabled:opacity-60 ${actionMode === 'reddet' ? 'bg-red-600 hover:bg-red-500 text-white' : actionMode === 'degisim' ? 'bg-[#2D9CDB] hover:bg-[#2487c0] text-white' : 'bg-orange-500 hover:bg-orange-400 text-white'}`}
              >
                {actionSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : actionMode === 'reddet' ? <XCircle className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4" />}
                <span>{actionSaving ? 'İşleniyor...' : actionMode === 'reddet' ? 'Reddet / Geri Gönder' : actionMode === 'degisim' ? 'Değişimi Tamamla' : 'Ücret İadesini Tamamla'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
