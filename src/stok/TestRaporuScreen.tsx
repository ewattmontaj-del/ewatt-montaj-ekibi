import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardCheck,
  History,
  Printer,
  ScanLine,
  XCircle,
} from 'lucide-react';
import { getCurrentUser } from '../authService';
import { isStokAdminUser } from './permissions';
import { findDeviceBySerial, saveStokTestRaporu } from './stokApi';
import type { StokCihaz, StokTestRaporu, TestSonucu } from './types';
import { DeviceRegistryModal } from './DeviceRegistryModal';
import { printTestRaporu } from './testRaporu';
import { formatTimeTR } from '../utils/dateFormat';
import { Badge, btnSecondary, cardCls, Field, inputCls } from './ui';

interface Props {
  onShowToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

interface KaydedilenTest {
  rapor: StokTestRaporu;
  device: StokCihaz;
}

const VARSAYILAN_STAND = 'ZJ-LH820C Yük & Yaşlandırma Testi';

function sayiVeyaNull(value: string): number | null {
  const temiz = value.trim().replace(',', '.');
  if (!temiz) return null;
  const sayi = Number(temiz);
  return Number.isFinite(sayi) ? sayi : null;
}

function sureVeyaNull(value: string): number | null {
  const sayi = sayiVeyaNull(value);
  if (sayi === null) return null;
  return Math.max(0, Math.round(sayi));
}

function cihazModeli(device: StokCihaz | null | undefined): string | null {
  const kisa = device?.stok_models?.kisa_ad?.trim();
  const tam = device?.stok_models?.tam_ad?.trim();
  if (kisa && tam) return `${kisa} — ${tam}`;
  return kisa || tam || null;
}

function sonucEtiketi(sonuc: TestSonucu): string {
  return sonuc === 'GECTI' ? 'GEÇTİ (PASS)' : 'KALDI (FAIL)';
}

/**
 * Barkod okuyucu ile arka arkaya seri numarası okutup test raporunu doğrudan
 * cihazın sicil kaydına ekleyen ekran. Ayarlar bir kez yapılır; her okutmada
 * yalnızca seri no değişir ve kutu otomatik olarak temizlenip yeniden odaklanır.
 */
export const TestRaporuScreen: React.FC<Props> = ({ onShowToast }) => {
  const kullanici = getCurrentUser();
  const adminMi = isStokAdminUser(kullanici);

  const [testStandi, setTestStandi] = useState(VARSAYILAN_STAND);
  const [voltaj, setVoltaj] = useState('222');
  const [sureDk, setSureDk] = useState('60');
  const [sonuc, setSonuc] = useState<TestSonucu>('GECTI');
  const [aciklama, setAciklama] = useState('');

  const [giris, setGiris] = useState('');
  const [kaydediliyor, setKaydediliyor] = useState(false);
  const [hata, setHata] = useState('');
  const [basari, setBasari] = useState('');
  const [liste, setListe] = useState<KaydedilenTest[]>([]);
  const [registry, setRegistry] = useState<StokCihaz | null>(null);
  const girisRef = useRef<HTMLInputElement>(null);

  const ozet = useMemo(() => {
    const gecen = liste.filter((kayit) => kayit.rapor.sonuc === 'GECTI').length;
    return { toplam: liste.length, gecen, kalan: liste.length - gecen };
  }, [liste]);

  const odakla = () => {
    // setTimeout, Enter sonrası tarayıcının focus akışını beklemeden kutuya döner.
    window.setTimeout(() => girisRef.current?.focus(), 0);
  };

  const handleScan = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!adminMi || kaydediliyor) return;

    const kod = giris.trim().toUpperCase();
    if (!kod) {
      odakla();
      return;
    }

    setKaydediliyor(true);
    setHata('');
    setBasari('');

    try {
      const device = await findDeviceBySerial(kod);
      if (!device) {
        setHata(`“${kod}” seri numarası stok_cihazlar içinde bulunamadı.`);
        setGiris('');
        return;
      }

      const rapor = await saveStokTestRaporu({
        seri_no: device.seri_no,
        cihaz_id: device.id,
        model: cihazModeli(device),
        test_standi: testStandi || VARSAYILAN_STAND,
        voltaj: sayiVeyaNull(voltaj),
        sure_dk: sureVeyaNull(sureDk),
        sonuc,
        aciklama: aciklama.trim() || null,
        operator: kullanici?.fullName?.trim() || kullanici?.email?.trim() || null,
      });

      setListe((prev) => [{ rapor, device }, ...prev]);
      setBasari(
        `${device.seri_no} · ${sonucEtiketi(rapor.sonuc)} · Test raporu cihaz siciline kaydedildi.`
      );
      setGiris('');
    } catch (err: any) {
      setHata(err?.message || 'Test raporu kaydedilemedi.');
      setGiris('');
    } finally {
      setKaydediliyor(false);
      odakla();
    }
  };

  const handlePdf = (kayit: KaydedilenTest) => {
    if (!printTestRaporu(kayit.rapor, kayit.device)) {
      onShowToast('Yazdırma penceresi engellendi. Popup iznini kontrol edin.', 'error');
    }
  };

  const tabloYokUyarisi = /stok_schema_v31|Test raporu tablosu bulunamadı/i.test(hata);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h3 className="text-base font-black text-white flex items-center gap-2">
            <ClipboardCheck className="w-5 h-5 text-[#2ED9A0]" /> Barkodla Test Raporu İşle
          </h3>
          <p className="text-xs text-gray-400 mt-0.5">
            Test ayarlarını bir kez seçin; barkod okuyucuyla okuttuğunuz her seri numarası doğrudan
            cihazın sicil kaydına işlenir.
          </p>
        </div>
        <Badge tone={adminMi ? 'green' : 'amber'}>
          {adminMi ? `Operatör: ${kullanici?.fullName?.trim() || 'Admin'}` : 'Sadece görüntüleme'}
        </Badge>
      </div>

      {!adminMi && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-950/30 px-3.5 py-2.5 text-xs text-amber-200">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span className="font-bold">
            Test raporu kaydetmek için admin yetkisi gereklidir. Ayarları görüntüleyebilirsiniz;
            okutma kutusu kapalıdır.
          </span>
        </div>
      )}

      <section className={`${cardCls} p-4`}>
        <h4 className="mb-3 text-xs font-black text-white">Test Ayarları</h4>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <Field label="Test Standı / Türü" className="sm:col-span-2 lg:col-span-2">
            <input
              value={testStandi}
              onChange={(e) => setTestStandi(e.target.value)}
              className={inputCls}
              placeholder={VARSAYILAN_STAND}
            />
          </Field>
          <Field label="Ölçülen Voltaj (V)">
            <input
              value={voltaj}
              onChange={(e) => setVoltaj(e.target.value)}
              className={inputCls}
              inputMode="decimal"
              placeholder="222"
            />
          </Field>
          <Field label="Test Süresi (dk)">
            <input
              value={sureDk}
              onChange={(e) => setSureDk(e.target.value)}
              className={inputCls}
              inputMode="numeric"
              placeholder="60"
            />
          </Field>
          <Field label="Test Sonucu" className="sm:col-span-2 lg:col-span-1">
            <select
              value={sonuc}
              onChange={(e) => setSonuc(e.target.value === 'KALDI' ? 'KALDI' : 'GECTI')}
              className={inputCls}
            >
              <option value="GECTI">GEÇTİ (PASS)</option>
              <option value="KALDI">KALDI (FAIL)</option>
            </select>
          </Field>
          <Field label="Açıklama / Not (opsiyonel)" className="sm:col-span-2 lg:col-span-3">
            <input
              value={aciklama}
              onChange={(e) => setAciklama(e.target.value)}
              className={inputCls}
              placeholder="Örn. 60 dk boyunca stabil çalıştı, fan sesi normal."
            />
          </Field>
        </div>
        <p className="mt-2 text-[11px] text-gray-500">
          Bu ayarlar tüm okutmalarda kullanılır. Her okutmada yalnızca seri numarası değişir.
        </p>
      </section>

      <section className={`${cardCls} p-4`}>
        <form onSubmit={handleScan} className="space-y-2">
          <label
            htmlFor="test-barkod"
            className="block text-xs font-black uppercase tracking-wide text-[#2ED9A0]"
          >
            Barkod / Seri No Okutun (örn. EWA-000020)
          </label>
          <div className="relative">
            <ScanLine className="w-6 h-6 text-[#2ED9A0] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="test-barkod"
              ref={girisRef}
              value={giris}
              onChange={(e) => {
                setGiris(e.target.value);
                if (hata) setHata('');
                if (basari) setBasari('');
              }}
              autoFocus
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="done"
              disabled={!adminMi || kaydediliyor}
              placeholder="EWA-000020"
              className="w-full min-h-16 rounded-2xl bg-white border-2 border-[#2ED9A0] pl-14 pr-4 py-3 text-2xl sm:text-3xl font-mono font-black tracking-widest text-slate-950 placeholder:text-slate-400 placeholder:text-xl focus:outline-none focus:ring-4 focus:ring-[#2ED9A0]/30 disabled:opacity-60 disabled:cursor-not-allowed"
            />
          </div>
          <p className="text-[11px] text-gray-500">
            {kaydediliyor
              ? 'Kaydediliyor...'
              : 'Barkod okuyucu Enter gönderdiğinde kayıt otomatik oluşur ve kutu yeniden odaklanır.'}
          </p>
        </form>

        {hata && (
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-red-500/40 bg-red-950/40 px-3.5 py-2.5 text-xs text-red-200">
            <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="font-bold break-words">{hata}</p>
              {tabloYokUyarisi && (
                <p className="mt-1 text-amber-200">
                  Supabase SQL Editor'da{' '}
                  <b>supabase/stok_schema_v31_test_raporu.sql</b> dosyasını çalıştırdıktan sonra
                  tekrar deneyin.
                </p>
              )}
            </div>
          </div>
        )}

        {basari && !hata && (
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-emerald-500/40 bg-emerald-950/40 px-3.5 py-2.5 text-xs text-emerald-200">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="font-bold break-words">{basari}</span>
          </div>
        )}
      </section>

      <section className={`${cardCls} overflow-hidden`}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2D9CDB]/20 px-4 py-3">
          <div>
            <h4 className="text-xs font-black text-white">Bu Oturumda Okutulan Cihazlar</h4>
            <p className="text-[11px] text-gray-500">
              Seri numarasına tıklayarak cihazın sicilini açabilirsiniz.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone="gray">Toplam: {ozet.toplam}</Badge>
            <Badge tone="green">Geçti: {ozet.gecen}</Badge>
            <Badge tone={ozet.kalan > 0 ? 'red' : 'gray'}>Kaldı: {ozet.kalan}</Badge>
          </div>
        </div>

        {liste.length === 0 ? (
          <div className="px-4 py-10 text-center">
            <ScanLine className="w-9 h-9 mx-auto text-gray-600" />
            <p className="mt-2 text-sm font-bold text-gray-300">Henüz cihaz okutulmadı</p>
            <p className="text-xs text-gray-500 mt-1">
              Yukarıdaki alan odakta bekliyor. Barkod okuyucuyla seri numarasını okutun.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-gray-800/80">
            {liste.map((kayit) => (
              <div
                key={kayit.rapor.id}
                className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 px-4 py-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setRegistry(kayit.device)}
                      title="Cihaz Sicilini aç"
                      className="font-mono text-sm font-black text-white underline decoration-dotted underline-offset-2 hover:text-[#2ED9A0] cursor-pointer"
                    >
                      {kayit.rapor.seri_no}
                    </button>
                    <Badge tone={kayit.rapor.sonuc === 'GECTI' ? 'green' : 'red'}>
                      {sonucEtiketi(kayit.rapor.sonuc)}
                    </Badge>
                    <span className="text-[11px] font-bold text-gray-400">
                      {formatTimeTR(kayit.rapor.test_tarihi)}
                    </span>
                  </div>
                  <div className="mt-0.5 truncate text-[11px] text-gray-400">
                    {cihazModeli(kayit.device) || '—'}
                    {kayit.rapor.voltaj !== null ? ` · ${kayit.rapor.voltaj} V` : ''}
                    {kayit.rapor.sure_dk !== null ? ` · ${kayit.rapor.sure_dk} dk` : ''}
                    {kayit.rapor.operator ? ` · ${kayit.rapor.operator}` : ''}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setRegistry(kayit.device)}
                    className={btnSecondary}
                  >
                    <History className="w-3.5 h-3.5" /> Sicili Aç
                  </button>
                  <button type="button" onClick={() => handlePdf(kayit)} className={btnSecondary}>
                    <Printer className="w-3.5 h-3.5" /> Test Raporu PDF
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <DeviceRegistryModal
        open={!!registry}
        device={registry}
        onClose={() => setRegistry(null)}
      />
    </div>
  );
};
