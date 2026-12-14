import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  History,
  Loader2,
  Printer,
  ScanLine,
  X,
  XCircle,
} from 'lucide-react';
import { getCurrentUser } from '../authService';
import { isPermissionDenied, zxingBarcodeScanner } from '../lib/barcodeScanner';
import { normalizeSerialText } from '../utils/serialNormalize';
import { isStokAdminUser } from './permissions';
import { fetchStokTestRaporlari, findDeviceBySerial, saveStokTestRaporu } from './stokApi';
import { normalizeEwattSerial } from './serial';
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

const SERI_AYRISTIR_RE = /EWA-[A-Z0-9]+/gi;
const TAM_EWA_SERI_RE = /^EWA-\\d{6}$/i;
const SERI_TAMAMLANMA_MS = 180; // okuyucu hızı: karakterler arası kısa; bitişte kısa duraksama

function extractEwattSerials(raw: string): string[] {
  const normalized = normalizeSerialText(raw).toUpperCase();
  const matches = normalized.match(SERI_AYRISTIR_RE) ?? [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const m of matches) {
    const seri = normalizeEwattSerial(m);
    if (!seri || !TAM_EWA_SERI_RE.test(seri) || seen.has(seri)) continue;
    seen.add(seri);
    out.push(seri);
  }
  return out;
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
  const listeRef = useRef<KaydedilenTest[]>([]);
  const [registry, setRegistry] = useState<StokCihaz | null>(null);
  const girisRef = useRef<HTMLInputElement>(null);

  // Enter göndermeyen okuyucular için tampon/otomatik işleme.
  const girisTamponRef = useRef('');
  const autoParseTimerRef = useRef<number | null>(null);
  const kuyrukRef = useRef<string[]>([]);
  const islemAktifRef = useRef(false);
  // Aynı seri numarasının milisaniyeler içinde çift tetiklenmesini engelle.
  const sonIslenenRef = useRef<Map<string, number>>(new Map());

  // Kamera ile barkod / QR okuma durumu.
  const [kameraAcik, setKameraAcik] = useState(false);
  const [kameraBaslatiliyor, setKameraBaslatiliyor] = useState(false);
  const [kameraHata, setKameraHata] = useState('');
  const [kameraDurum, setKameraDurum] = useState('');
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const stopScannerRef = useRef<(() => void) | null>(null);
  const kameraOpenRef = useRef(false);
  // Kamera callback'i açılış anındaki render'ı yakalamasın; güncel handler'a bağla.
  const kameraScanHandlerRef = useRef<(value: string) => void>(() => {});

  useEffect(() => {
    listeRef.current = liste;
  }, [liste]);

  const ozet = useMemo(() => {
    const gecen = liste.filter((kayit) => kayit.rapor.sonuc === 'GECTI').length;
    return { toplam: liste.length, gecen, kalan: liste.length - gecen };
  }, [liste]);

  const odakla = () => {
    // setTimeout, Enter sonrası tarayıcının focus akışını beklemeden kutuya döner.
    window.setTimeout(() => girisRef.current?.focus(), 0);
  };

  const clearAutoParseTimer = useCallback(() => {
    if (autoParseTimerRef.current !== null) {
      window.clearTimeout(autoParseTimerRef.current);
      autoParseTimerRef.current = null;
    }
  }, []);

  // Kamera akışı ve ZXing taramasını kesin olarak kapatır.
  const closeCamera = useCallback(() => {
    kameraOpenRef.current = false;
    stopScannerRef.current?.();
    stopScannerRef.current = null;
  }, []);

  const closeKameraModal = useCallback(() => {
    closeCamera();
    setKameraAcik(false);
    setKameraBaslatiliyor(false);
    setKameraHata('');
    setKameraDurum('');
    window.setTimeout(() => girisRef.current?.focus(), 0);
  }, [closeCamera]);

  useEffect(() => () => {
    closeCamera();
    clearAutoParseTimer();
  }, [closeCamera, clearAutoParseTimer]);

  // Escape tuşu kamera modalını kapatır.
  useEffect(() => {
    if (!kameraAcik) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeKameraModal();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [kameraAcik, closeKameraModal]);

  /**
   * USB okuyucu / klavye ve kamera aynı kayıt yolunu kullanır.
   * Gelen ham değer `EWA-000123` standardına normalize edilir; ardından
   * üstteki test ayarlarıyla birlikte cihaz siciline kaydedilir.
   * Kuyruk ile sıralı çalışır; aynı seri kısa sürede çift tetiklenmez.
   */
  const testRaporuKaydet = useCallback(async (rawKod: string): Promise<boolean> => {
    if (!adminMi) return false;

    const kod = normalizeEwattSerial(normalizeSerialText(rawKod));
    if (!kod) {
      odakla();
      return false;
    }

    // Aynı seri numarasının milisaniyeler içinde çift tetiklenmesini engelle.
    const simdi = Date.now();
    const son = sonIslenenRef.current.get(kod) ?? 0;
    if (simdi - son < 1500) {
      odakla();
      return false;
    }
    sonIslenenRef.current.set(kod, simdi);
    // Haritayı küçük tut.
    for (const [k, t] of sonIslenenRef.current) {
      if (simdi - t > 60000) sonIslenenRef.current.delete(k);
    }

    setHata('');
    setBasari('');

    // 1) Aynı oturumda çift okutma engeli
    const oturumdaVar = listeRef.current.some(
      (kayit) => normalizeEwattSerial(kayit.rapor.seri_no) === kod
    );
    if (oturumdaVar) {
      setHata(`${kod} bu oturumda zaten işlendi.`);
      setGiris('');
      odakla();
      return false;
    }

    setKaydediliyor(true);

    try {
      const device = await findDeviceBySerial(kod);
      if (!device) {
        setHata(`"${kod}" seri numarası stok_cihazlar içinde bulunamadı.`);
        setGiris('');
        return false;
      }

      // 2) Aynı gün içinde mükerrer GEÇTİ (PASS) uyarısı
      const secilenStand = (testStandi || VARSAYILAN_STAND).trim().toLocaleLowerCase('tr-TR');
      const bugun = new Date();
      const bugunYil = bugun.getFullYear();
      const bugunAy = bugun.getMonth();
      const bugunGun = bugun.getDate();
      const mevcutRaporlar = await fetchStokTestRaporlari(device.seri_no);
      const bugunGecti = mevcutRaporlar.find((r) => {
        if (r.sonuc !== 'GECTI') return false;
        const raporStand = (r.test_standi || '').trim().toLocaleLowerCase('tr-TR');
        if (raporStand !== secilenStand) return false;
        const t = new Date(r.test_tarihi);
        return t.getFullYear() === bugunYil && t.getMonth() === bugunAy && t.getDate() === bugunGun;
      });
      if (bugunGecti) {
        const onay = window.confirm(
          `${device.seri_no} bugün bu testten zaten GEÇTİ (PASS) almış. Yine de yeni test kaydı eklensin mi?`
        );
        if (!onay) {
          setGiris('');
          setBasari('');
          return false;
        }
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
        `${device.seri_no} – ${sonucEtiketi(rapor.sonuc)} – Test raporu cihaz siciline kaydedildi.`
      );
      setGiris('');
      return true;
    } catch (err: any) {
      setHata(err?.message || 'Test raporu kaydedilemedi.');
      setGiris('');
      return false;
    } finally {
      setKaydediliyor(false);
      odakla();
    }
  }, [adminMi, testStandi, voltaj, sureDk, sonuc, aciklama, kullanici]);

  const kuyruguIsle = useCallback(async () => {
    if (islemAktifRef.current) return;
    islemAktifRef.current = true;
    try {
      while (kuyrukRef.current.length > 0) {
        const next = kuyrukRef.current.shift();
        if (!next) continue;
        await testRaporuKaydet(next);
      }
    } finally {
      islemAktifRef.current = false;
      // Kuyruk işlenirken yeni değer geldiyse (nadir) devam et.
      if (kuyrukRef.current.length > 0) void kuyruguIsle();
    }
  }, [testRaporuKaydet]);

  const seriKuyrugaAl = useCallback((kod: string) => {
    const seri = normalizeEwattSerial(normalizeSerialText(kod));
    if (!seri) return;
    const simdi = Date.now();
    const son = sonIslenenRef.current.get(seri) ?? 0;
    // Kuyrukta bekliyorsa veya çok yakın zamanda işlendi/yoklandıysa atla.
    if (kuyrukRef.current.includes(seri)) return;
    if (simdi - son < 1500) return;
    kuyrukRef.current.push(seri);
    void kuyruguIsle();
  }, [kuyruguIsle]);

  // Ham girişten tamamlanmış seri numaralarını ayırır, kuyruğa alır, kalanı kutuda bırakır.
  const girisTamponunuIsle = useCallback((raw: string, opts?: { flushIncomplete?: boolean }) => {
    const normalized = normalizeSerialText(raw).toUpperCase();
    const re = /EWA-[A-Z0-9]+/gi;
    let match: RegExpExecArray | null;
    let lastIndex = 0;
    const kalanParcalar: string[] = [];

    while ((match = re.exec(normalized)) !== null) {
      const token = match[0].toUpperCase();
      const tam = normalizeEwattSerial(token);
      if (TAM_EWA_SERI_RE.test(tam)) {
        // Tam seri numarası: kuyruğa al.
        seriKuyrugaAl(tam);
        lastIndex = re.lastIndex;
      } else {
        // Henüz tamamlanmamış (örn. "EWA-00002") - son token olabilir, beklet.
        // Önceki tamamlanmışları zaten işledik; bu parçayı kalana bırak.
        kalanParcalar.push(normalized.slice(match.index));
        lastIndex = normalized.length;
        break;
      }
    }

    // Eşleşme yoksa ama "EWA-" ile başlayan kısmi giriş olabilir; olduğu gibi bırak.
    let kalan = '';
    if (kalanParcalar.length > 0) {
      kalan = kalanParcalar[0];
    } else if (lastIndex < normalized.length) {
      // Eşleşme sonrası artık (ayraç vb.) - genelde boş.
      kalan = normalized.slice(lastIndex).trimStart();
    } else if ((normalized.match(re) ?? []).length === 0) {
      // Hiç EWA token'ı yok; kullanıcı manuel yazıyor olabilir.
      kalan = raw;
    }

    // flushIncomplete: tek bir EWA token'ı var ve tam formata yakınsa (Enter/blur/debounce) normalize edip dene.
    if (opts?.flushIncomplete) {
      const tokens = (normalized.match(/EWA-[A-Z0-9]+/gi) ?? []).map((t) => t.toUpperCase());
      if (tokens.length === 1) {
        const tek = normalizeEwattSerial(tokens[0]);
        if (TAM_EWA_SERI_RE.test(tek)) {
          seriKuyrugaAl(tek);
          kalan = '';
        } else {
          // Tam değil ama tek token; kullanıcı yazıyor olabilir, bırak.
          kalan = raw;
        }
      } else if (tokens.length === 0 && normalized.trim()) {
        // Ayracı yok ama tek seri olabilir (örn. 000022 ya da EWA000022) - Enter/blur'da dene.
        kalan = raw;
      }
    }

    // Kalanı kutuya yansıt.
    girisTamponRef.current = kalan;
    setGiris(kalan);
    return kalan;
  }, [seriKuyrugaAl]);

  const handleGirisChange = (value: string) => {
    if (hata) setHata('');
    if (basari) setBasari('');

    const normalized = normalizeSerialText(value).toUpperCase();
    girisTamponRef.current = normalized;
    setGiris(normalized);

    // Tamamlanmış seri numaralarını hemen ayır (Enter beklemeden).
    // Örn: "EWA-000022EWA-000021" -> ikisini de kuyruğa alır.
    const re = /EWA-[A-Z0-9]+/gi;
    const tokens = normalized.match(re) ?? [];
    const tamlar = tokens.map((t) => normalizeEwattSerial(t)).filter((t) => TAM_EWA_SERI_RE.test(t));

    if (tamlar.length > 0) {
      // Birden fazla tam seri varsa veya tek tam seriden sonra yeni "EWA-" başlıyorsa hemen işle.
      const hasMultiple = tamlar.length > 1;
      const endsWithNewPrefix = /EWA-\d{6}EWA-/i.test(normalized.replace(/\s+/g, ''));
      const singleCompleteAlone = tamlar.length === 1 && /^EWA-\d{6}$/i.test(normalized.trim());

      if (hasMultiple || endsWithNewPrefix) {
        clearAutoParseTimer();
        girisTamponunuIsle(normalized);
        return;
      }

      if (singleCompleteAlone) {
        // Tek tam seri: kısa debounce ile işle (okuyucu Enter göndermeyebilir).
        clearAutoParseTimer();
        autoParseTimerRef.current = window.setTimeout(() => {
          autoParseTimerRef.current = null;
          // Sadece kutu hâlâ aynı tam seriyse işle (kullanıcı yazmaya devam etmediyse).
          const current = normalizeEwattSerial(normalizeSerialText(girisTamponRef.current));
          if (TAM_EWA_SERI_RE.test(current)) {
            girisTamponRef.current = '';
            setGiris('');
            seriKuyrugaAl(current);
          }
        }, SERI_TAMAMLANMA_MS);
        return;
      }
    }

    // Tam seri yok veya kısmi giriş: debounce ile son durumda tekrar dene (ayraçla yapıştırma vb).
    clearAutoParseTimer();
    autoParseTimerRef.current = window.setTimeout(() => {
      autoParseTimerRef.current = null;
      const current = girisTamponRef.current;
      if (!current.trim()) return;
      // Yapıştırılmış/ayrılmış birden çok değer olabilir.
      const parts = current.split(/[\s,;]+/).map((p) => p.trim()).filter(Boolean);
      const tamParts = parts.map((p) => normalizeEwattSerial(p)).filter((p) => TAM_EWA_SERI_RE.test(p));
      if (tamParts.length > 0 && tamParts.length === parts.length) {
        girisTamponRef.current = '';
        setGiris('');
        for (const p of tamParts) seriKuyrugaAl(p);
      } else {
        // Tek token'ı tam EWA ise (okuyucu duraksadı) işle.
        const tek = normalizeEwattSerial(normalizeSerialText(current));
        if (TAM_EWA_SERI_RE.test(tek) && !/EWA-[A-Z0-9]+EWA-/i.test(current.replace(/\s+/g, ''))) {
          // Sadece kullanıcı manuel yazıyorsa dokunma; ama tam EWA formatı ve makul uzunlukta: debounce sonrası işle.
          // Manuel yazma durumunu bozmamak için: eğer değer sadece tek tam seri ise ve kullanıcı Enter'a basabilir, yine de otomatik işlemek isteniyor.
          girisTamponRef.current = '';
          setGiris('');
          seriKuyrugaAl(tek);
        }
      }
    }, SERI_TAMAMLANMA_MS);
  };

  const handleScan = async (event: React.FormEvent) => {
    event.preventDefault();
    clearAutoParseTimer();
    const raw = girisTamponRef.current || giris;
    const normalized = normalizeSerialText(raw);
    // Birden fazla seri yapıştırıldıysa/okutulduysa hepsini işle.
    const tokens = (normalized.toUpperCase().match(/EWA-[A-Z0-9]+/gi) ?? []).map((t) => normalizeEwattSerial(t)).filter((t) => TAM_EWA_SERI_RE.test(t));
    const parts = normalized.split(/[\s,;]+/).map((p) => normalizeEwattSerial(p)).filter((p) => TAM_EWA_SERI_RE.test(p));
    const list = tokens.length > 1 ? tokens : (parts.length > 1 ? parts : []);

    girisTamponRef.current = '';
    setGiris('');

    if (list.length > 1) {
      for (const kod of list) seriKuyrugaAl(kod);
      return;
    }

    // Tek değer: mevcut davranış (Enter ile kaydet).
    const tek = normalizeEwattSerial(normalized);
    if (tek) {
      await testRaporuKaydet(tek);
    } else {
      odakla();
    }
  };

  // Kamera algılama callback'i her render'da güncellenir; scanner başlangıçta
  // yalnızca bu ref'i çağırır. Böylece eski seriKuyrugaAl/ayarlar yakalanmaz.
  kameraScanHandlerRef.current = (value: string) => {
    setKameraDurum(`Okundu: ${value}`);
    closeKameraModal();
    const seri = normalizeEwattSerial(normalizeSerialText(value));
    if (!seri) return;
    seriKuyrugaAl(seri);
  };

  const startCamera = async () => {
    kameraOpenRef.current = true;
    setKameraHata('');
    setKameraDurum('Kamera açılıyor...');
    setKameraBaslatiliyor(true);

    try {
      // Video elementinin mount olmasını bekle (React state güncellemesi sonrası).
      await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
      const video = videoRef.current;
      if (!video || !kameraOpenRef.current) return;

      const stop = await zxingBarcodeScanner.start(video, (value) => {
        kameraScanHandlerRef.current(value);
      });

      // Okuma callback'i start() dönmeden çalışırsa kamera hemen kapatılır.
      if (!kameraOpenRef.current) {
        stop();
        setKameraBaslatiliyor(false);
      } else {
        stopScannerRef.current = stop;
        setKameraBaslatiliyor(false);
        setKameraDurum('Kamera aktif - QR / barkod aranıyor...');
      }
    } catch (err: any) {
      console.error('[TestRaporuScreen] Kamera ile barkod okuma başlatılamadı:', err);
      closeCamera();
      setKameraBaslatiliyor(false);
      setKameraDurum('');
      setKameraHata(
        isPermissionDenied(err)
          ? 'Kamera izni verilmedi. Tarayıcı ayarlarından izin verip tekrar deneyin veya seri numarasını klavyeyle okutun.'
          : err?.message || 'Kamera açılamadı; seri numarasını elle yazabilirsiniz.'
      );
    }
  };

  const openKamera = () => {
    if (!adminMi || kaydediliyor) return;
    setHata('');
    setKameraHata('');
    setKameraDurum('Kamera açılıyor...');
    setKameraAcik(true);
    void startCamera();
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
            Test ayarlarını bir kez seçin; barkod okuyucuyla okuttuğunuz veya kamera ile
            taradığınız her seri numarası doğrudan cihazın sicil kaydına işlenir.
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
          <div className="flex flex-col gap-2 sm:flex-row sm:items-stretch">
            <div className="relative flex-1 min-w-0">
              <ScanLine className="w-6 h-6 text-[#2ED9A0] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="test-barkod"
                ref={girisRef}
                value={giris}
                onChange={(e) => handleGirisChange(e.target.value)}
                onBlur={() => {
                  // Odak kaybolduğunda elde kalan tek tam seriyi işle (Enter göndermeyen okuyucular için emniyet).
                  const current = girisTamponRef.current.trim();
                  if (!current) return;
                  const parts = current.split(/[\s,;]+/).map((p) => normalizeEwattSerial(p)).filter((p) => TAM_EWA_SERI_RE.test(p));
                  const tokens = (normalizeSerialText(current).toUpperCase().match(/EWA-[A-Z0-9]+/gi) ?? []).map((t) => normalizeEwattSerial(t)).filter((t) => TAM_EWA_SERI_RE.test(t));
                  const list = tokens.length > 0 ? tokens : parts;
                  if (list.length > 0) {
                    clearAutoParseTimer();
                    girisTamponRef.current = '';
                    setGiris('');
                    for (const kod of list) seriKuyrugaAl(kod);
                  }
                }}
                autoFocus
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="done"
                disabled={!adminMi}
                placeholder="EWA-000020"
                className="w-full min-h-16 rounded-2xl bg-white border-2 border-[#2ED9A0] pl-14 pr-4 py-3 text-2xl sm:text-3xl font-mono font-black tracking-widest text-slate-950 placeholder:text-slate-400 placeholder:text-xl focus:outline-none focus:ring-4 focus:ring-[#2ED9A0]/30 disabled:opacity-60 disabled:cursor-not-allowed"
              />
            </div>
            <button
              type="button"
              onClick={openKamera}
              disabled={!adminMi || kaydediliyor}
              className="inline-flex min-h-16 shrink-0 items-center justify-center gap-2 rounded-2xl bg-[#2D9CDB] hover:bg-[#2487c0] active:bg-[#1f76aa] px-4 py-3 text-sm font-black text-white transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed sm:w-auto"
              title={adminMi ? 'Kamera ile barkod veya QR okut' : 'Kamera için admin yetkisi gerekir'}
            >
              <Camera className="w-5 h-5 shrink-0" />
              <span className="whitespace-nowrap">Kamera ile Okut</span>
            </button>
          </div>
          <p className="text-[11px] text-gray-500">
            {kaydediliyor
              ? 'Kaydediliyor...'
              : 'Barkod okuyucu Enter gönderdiğinde kayıt otomatik oluşur ve kutu yeniden odaklanır. Kamera ile Okut ile QR kod veya barkodu telefon kamerasından tarayabilirsiniz.'}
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

      {kameraAcik && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/90 p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Kamera ile barkod veya QR okut"
        >
          <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-[#2D9CDB]/40 bg-[#0e1b33]">
            <div className="flex items-center justify-between border-b border-[#2D9CDB]/30 px-4 py-3">
              <h3 className="flex items-center gap-2 text-sm font-black text-white">
                <ScanLine className="w-4 h-4 text-[#2ED9A0]" /> Barkod / QR Okut
              </h3>
              <button
                type="button"
                onClick={closeKameraModal}
                className="rounded-lg p-1.5 text-gray-400 hover:text-white cursor-pointer"
                aria-label="Kamerayı kapat"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="relative aspect-square w-full bg-black">
              <video
                ref={videoRef}
                className="absolute inset-0 h-full w-full bg-black object-cover"
                autoPlay
                muted
                playsInline
              />

              {/* Kare QR kodları ve 1D barkodları hizalamak için tarama çerçevesi. */}
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="aspect-square w-[72%] max-w-[20rem] rounded-2xl border-2 border-[#2ED9A0]/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" />
              </div>

              {kameraBaslatiliyor && !kameraHata && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/60 text-xs font-bold text-[#F1F5F9]">
                  <Loader2 className="h-6 w-6 animate-spin text-[#2ED9A0]" />
                  Kamera açılıyor...
                </div>
              )}

              {/* Kamera okuma durumu: kullanıcı taramanın çalıştığını görür. */}
              {!kameraBaslatiliyor && !kameraHata && kameraDurum && (
                <div className="absolute inset-x-0 bottom-0 flex justify-center bg-black/70 px-3 py-2">
                  <span className="truncate rounded-full border border-[#2ED9A0]/40 bg-[#0e1b33]/80 px-3 py-1 text-[11px] font-bold text-[#2ED9A0]">
                    {kameraDurum}
                  </span>
                </div>
              )}
            </div>

            {kameraHata ? (
              <div className="space-y-3 px-4 py-3">
                <p className="flex items-start gap-2 rounded-xl border border-red-500/40 bg-red-950/40 px-3 py-2 text-[11px] font-bold text-red-300">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{kameraHata}</span>
                </p>
                <button
                  type="button"
                  onClick={() => {
                    closeCamera();
                    void startCamera();
                  }}
                  className={btnSecondary}
                >
                  <Camera className="h-4 w-4" /> Tekrar Dene
                </button>
              </div>
            ) : (
              <p className="px-4 py-3 text-[11px] text-gray-300">
                QR kodu veya barkodu yeşil karenin içine hizalayın. Okunduğunda kamera kapanır ve
                seri numarası üstteki test ayarlarıyla otomatik kaydedilir.
              </p>
            )}
          </div>
        </div>
      )}

      <DeviceRegistryModal
        open={!!registry}
        device={registry}
        onClose={() => setRegistry(null)}
      />
    </div>
  );
};
