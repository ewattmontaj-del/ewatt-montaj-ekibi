import React, { useMemo, useState } from 'react';
import { Download, ExternalLink, FileDown, FileText, Printer, ReceiptText, Search, Truck } from 'lucide-react';
import { FisData, formatFisDate, printFis } from './fisYazdir';
import { islemToFisData } from './fisMapper';
import type { FisImzaVerisi } from './fisImza';
import { getFisImzalar, saveFisImzalar } from './stokApi';
import { isBekleyenMusteriAdi } from './musteriAdiBekleniyor';
import { BekleyenMusteriRozeti, MusteriAdiGirModal } from './BekleyenMusteriAdiUi';
import { SignatureCaptureSheet } from './SignatureCaptureSheet';
import { StokCihaz, StokHareket, StokIslem } from './types';
import { btnGhost, cardCls, EmptyState, inputCls } from './ui';

interface Props {
  transactions: StokIslem[];
  devices: StokCihaz[];
  movements: StokHareket[];
  onShowToast: (message: string, type?: 'success' | 'error' | 'info') => void;
  onReload: () => Promise<void> | void;
}

interface ImzaHedefi {
  islem: StokIslem;
  fis: FisData;
  pdf: boolean;
}

/** Yalnızca fişi olan müşteri çıkışları listelenir. */
function fisIleri(transactions: StokIslem[]): StokIslem[] {
  return transactions.filter(
    (islem) =>
      (islem.hedef === 'musteriye' || islem.hedef === 'parca_satis') &&
      !!islem.fatura_no?.trim()
  );
}

/** Fiş no, müşteri ve tedarikçi alanlarında arama yapar. */
function aramaEslesiyor(islem: StokIslem, q: string): boolean {
  if (!q) return true;
  return [islem.fatura_no || '', islem.musteri_adi || '', islem.tedarikci || '']
    .join(' ')
    .toLocaleLowerCase('tr-TR')
    .includes(q);
}

export const FislerScreen: React.FC<Props> = ({
  transactions,
  devices,
  movements,
  onShowToast,
  onReload,
}) => {
  const [arama, setArama] = useState('');
  const [imzaHedefi, setImzaHedefi] = useState<ImzaHedefi | null>(null);
  const [musteriGirHedefi, setMusteriGirHedefi] = useState<StokIslem | null>(null);

  const fisler = useMemo(() => {
    const q = arama.trim().toLocaleLowerCase('tr-TR');
    return fisIleri(transactions).filter((islem) => aramaEslesiyor(islem, q));
  }, [transactions, arama]);

  /** Tedarikçi mal kabul kayıtları (fatura + çoklu parça girişi). */
  const malKabuller = useMemo(() => {
    const q = arama.trim().toLocaleLowerCase('tr-TR');
    return transactions
      .filter((islem) => islem.hedef === 'tedarikci_mal_kabul')
      .filter((islem) => aramaEslesiyor(islem, q));
  }, [transactions, arama]);

  /** Kayıtlı fiş yeniden yazdırılırken de imza zorunludur; önce sheet açılır. */
  const ac = async (islem: StokIslem, pdf: boolean) => {
    const fis = islemToFisData(islem, devices, movements);
    if (!fis.fisNo) {
      onShowToast('Bu işlemde fiş numarası bulunamadı.', 'error');
      return;
    }
    if (pdf) onShowToast("Açılan pencerede Hedef olarak 'PDF olarak kaydet' seçin.", 'info');

    const tur = islem.hedef === 'parca_satis' ? 'parca_cikis' : 'stok_cikis';
    const kayitliImzalar = await getFisImzalar(tur, [islem.id]);
    const imza = kayitliImzalar.get(islem.id) || null;
    setImzaHedefi({
      islem,
      pdf,
      fis: {
        ...fis,
        editorSignatureBase64: imza?.editorSignatureBase64 || null,
        receiverSignatureBase64: imza?.receiverSignatureBase64 || null,
        signedAt: imza?.signedAt || null,
        signedByName: imza?.signedByName || null,
      },
    });
  };

  const handleImzaOnay = async (veri: FisImzaVerisi) => {
    if (!imzaHedefi) return;
    const { islem, fis } = imzaHedefi;
    const tur = islem.hedef === 'parca_satis' ? 'parca_cikis' : 'stok_cikis';

    try {
      await saveFisImzalar(tur, islem.id, veri);
    } catch (error) {
      onShowToast(error instanceof Error ? error.message : 'İmzalar kaydedilemedi.', 'error');
      throw error;
    }

    setImzaHedefi(null);
    const ok = printFis({
      ...fis,
      editorSignatureBase64: veri.editorSignatureBase64,
      receiverSignatureBase64: veri.receiverSignatureBase64,
      signedAt: veri.signedAt,
      signedByName: veri.signedByName,
    });
    if (!ok) {
      onShowToast('Yazdırma penceresi engellendi. Popup iznini kontrol edin.', 'error');
    }
  };

  return (
    <div className="space-y-3">
      <div className={`${cardCls} px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3`}>
        <div>
          <h2 className="text-sm font-black text-white flex items-center gap-2">
            <ReceiptText className="w-4 h-4 text-[#2ED9A0]" /> Kayıtlı Çıkış Fişleri
          </h2>
          <p className="text-[11px] text-gray-400 mt-0.5">
            {fisler.length} çıkış fişi · {malKabuller.length} tedarikçi mal kabulü kaydı listeleniyor.
          </p>
        </div>
        <label className="relative w-full sm:w-72">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
          <input
            value={arama}
            onChange={(event) => setArama(event.target.value)}
            placeholder="Fiş no, müşteri veya tedarikçi"
            className={`${inputCls} pl-9`}
          />
        </label>
      </div>

      <div className={`${cardCls} overflow-hidden`}>
        {fisler.length === 0 ? (
          <EmptyState
            icon={<ReceiptText className="w-8 h-8" />}
            title={arama ? 'Eşleşen fiş bulunamadı' : 'Henüz kayıtlı fiş yok'}
            description={
              arama
                ? 'Fiş numarası veya müşteri adı ile tekrar deneyin.'
                : 'Müşteriye çıkış veya parça çıkışı yapıldığında fişler burada listelenir.'
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-xs">
              <thead className="bg-[#0e1b33] text-gray-400 border-b border-[#2D9CDB]/20">
                <tr>
                  <th className="px-4 py-3 font-bold whitespace-nowrap">Fiş No</th>
                  <th className="px-4 py-3 font-bold whitespace-nowrap">Tarih</th>
                  <th className="px-4 py-3 font-bold">Müşteri</th>
                  <th className="px-4 py-3 font-bold">Teslim Eden</th>
                  <th className="px-4 py-3 font-bold text-center">Kalem</th>
                  <th className="px-4 py-3 font-bold text-right">İşlem</th>
                </tr>
              </thead>
              <tbody>
                {fisler.map((islem) => {
                  const kalemSayisi =
                    islem.hedef === 'parca_satis'
                      ? (islem.stok_islem_kalemleri || []).length
                      : (islem.seri_nolar || []).length || 1;
                  return (
                    <tr
                      key={islem.id}
                      className="border-b border-[#1E3A5F]/60 last:border-0 hover:bg-[#0e1b33]/60"
                    >
                      <td className="px-4 py-3 font-mono font-bold text-[#2ED9A0] whitespace-nowrap">
                        {islem.fatura_no}
                      </td>
                      <td className="px-4 py-3 text-gray-300 whitespace-nowrap">
                        {formatFisDate(islem.fatura_tarihi || islem.created_at)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="space-y-1">
                          <div
                            className="text-white font-semibold max-w-[14rem] truncate"
                            title={islem.musteri_adi || '—'}
                          >
                            {islem.musteri_adi || '—'}
                          </div>
                          {isBekleyenMusteriAdi(islem.musteri_adi) && (
                            <BekleyenMusteriRozeti onEditle={() => setMusteriGirHedefi(islem)} />
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-gray-300 max-w-[12rem] truncate" title={islem.teslim_eden || '—'}>
                        {islem.teslim_eden || '—'}
                      </td>
                      <td className="px-4 py-3 text-center text-gray-300">{kalemSayisi}</td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          <button onClick={() => void ac(islem, false)} className={`${btnGhost} whitespace-nowrap`}>
                            <Printer className="w-3.5 h-3.5" /> Yazdır
                          </button>
                          <button onClick={() => void ac(islem, true)} className={`${btnGhost} whitespace-nowrap`}>
                            <FileDown className="w-3.5 h-3.5" /> PDF Olarak Kaydet
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className={`${cardCls} overflow-hidden`}>
        <div className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#2D9CDB]/20 bg-[#0e1b33]/60">
          <div>
            <h2 className="text-sm font-black text-white flex items-center gap-2">
              <Truck className="w-4 h-4 text-amber-400" /> Tedarikçi Mal Kabul Faturaları
            </h2>
            <p className="text-[11px] text-gray-400 mt-0.5">
              Gelen malzemeler, fatura/irsaliye bilgileri ve yüklenen fatura dosyaları.
            </p>
          </div>
        </div>

        {malKabuller.length === 0 ? (
          <EmptyState
            icon={<Truck className="w-8 h-8" />}
            title={arama ? 'Eşleşen mal kabulü bulunamadı' : 'Henüz mal kabulü kaydı yok'}
            description={
              arama
                ? 'Fatura numarası veya tedarikçi adı ile tekrar deneyin.'
                : 'Parçalar Deposu > Tedarikçi Mal Kabul / Fatura Girişi ile ilk kaydı oluşturun.'
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-left text-xs">
              <thead className="bg-[#0e1b33] text-gray-400 border-b border-[#2D9CDB]/20">
                <tr>
                  <th className="px-4 py-3 font-bold whitespace-nowrap">Fatura / İrsaliye No</th>
                  <th className="px-4 py-3 font-bold whitespace-nowrap">Tedarikçi Firma</th>
                  <th className="px-4 py-3 font-bold whitespace-nowrap">Geliş Tarihi</th>
                  <th className="px-4 py-3 font-bold">Malzemeler</th>
                  <th className="px-4 py-3 font-bold text-right">Fatura Dosyası</th>
                </tr>
              </thead>
              <tbody>
                {malKabuller.map((islem) => {
                  const kalemler = islem.stok_islem_kalemleri || [];
                  const toplamAdet = kalemler.reduce(
                    (toplam, kalem) => toplam + (Number(kalem.miktar) || 0),
                    0
                  );
                  return (
                    <tr
                      key={islem.id}
                      className="border-b border-[#1E3A5F]/60 last:border-0 hover:bg-[#0e1b33]/60"
                    >
                      <td className="px-4 py-3 font-mono font-bold text-[#2ED9A0] whitespace-nowrap">
                        {islem.fatura_no || '—'}
                      </td>
                      <td
                        className="px-4 py-3 text-white font-semibold max-w-[14rem] truncate"
                        title={islem.tedarikci || '—'}
                      >
                        {islem.tedarikci || '—'}
                      </td>
                      <td className="px-4 py-3 text-gray-300 whitespace-nowrap">
                        {formatFisDate(islem.fatura_tarihi || islem.created_at)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="max-w-md space-y-0.5">
                          {kalemler.length > 0 ? (
                            kalemler.map((kalem, index) => {
                              const ad = kalem.stok_parts?.ad || 'Parça';
                              const etiket = kalem.stok_parts?.kod ? `${ad} [${kalem.stok_parts.kod}]` : ad;
                              return (
                                <div
                                  key={kalem.id || index}
                                  className="flex flex-wrap items-baseline justify-between gap-x-3 text-[11px]"
                                >
                                  <span className="text-white max-w-[16rem] truncate" title={etiket}>
                                    {etiket}
                                  </span>
                                  <span className="text-gray-300 whitespace-nowrap">
                                    {kalem.miktar} {kalem.stok_parts?.birim || 'Adet'}
                                  </span>
                                </div>
                              );
                            })
                          ) : (
                            <span className="text-gray-500">Kalem bulunamadı</span>
                          )}
                          <div className="text-[11px] font-bold text-amber-300 pt-0.5">
                            Toplam: {kalemler.length} Kalem / {toplamAdet} Adet
                          </div>
                          {islem.not_metni && (
                            <div className="text-[11px] text-gray-500 break-words">
                              Not: {islem.not_metni}
                            </div>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          {islem.fatura_url ? (
                            <>
                              <button
                                onClick={() =>
                                  window.open(islem.fatura_url || '', '_blank', 'noopener,noreferrer')
                                }
                                className={`${btnGhost} whitespace-nowrap`}
                              >
                                <ExternalLink className="w-3.5 h-3.5" /> Faturayı Görüntüle
                              </button>
                              <a
                                href={islem.fatura_url}
                                download={islem.fatura_dosya_adi || undefined}
                                target="_blank"
                                rel="noreferrer"
                                className={`${btnGhost} whitespace-nowrap`}
                              >
                                <Download className="w-3.5 h-3.5" /> İndir
                              </a>
                            </>
                          ) : (
                            <span
                              className="text-[11px] text-gray-500 whitespace-nowrap"
                              title="Bu kayda fatura dosyası yüklenmedi"
                            >
                              <FileText className="w-3.5 h-3.5 inline mr-1" /> Dosya yok
                            </span>
                          )}
                        </div>
                        {islem.fatura_dosya_adi && (
                          <div
                            className="text-[10px] text-gray-500 mt-1 max-w-[12rem] truncate"
                            title={islem.fatura_dosya_adi}
                          >
                            {islem.fatura_dosya_adi}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <SignatureCaptureSheet
        open={Boolean(imzaHedefi)}
        editorName={
          imzaHedefi?.fis.olusturan?.trim() ||
          imzaHedefi?.fis.teslimEden?.trim() ||
          'EWATT Teknik Servis'
        }
        receiverName={imzaHedefi?.fis.musteriAdi || '—'}
        initialSignatures={
          imzaHedefi?.fis.editorSignatureBase64 || imzaHedefi?.fis.receiverSignatureBase64
            ? {
                editorSignatureBase64: imzaHedefi.fis.editorSignatureBase64 || '',
                receiverSignatureBase64: imzaHedefi.fis.receiverSignatureBase64 || '',
                signedAt: imzaHedefi.fis.signedAt || '',
                signedByName: imzaHedefi.fis.signedByName || '',
              }
            : null
        }
        onClose={() => setImzaHedefi(null)}
        onConfirm={handleImzaOnay}
      />

      <MusteriAdiGirModal
        open={Boolean(musteriGirHedefi)}
        islemId={musteriGirHedefi?.id}
        faturaNo={musteriGirHedefi?.fatura_no}
        mevcutAd={musteriGirHedefi?.musteri_adi}
        onClose={() => setMusteriGirHedefi(null)}
        onSaved={async (yeniAd) => {
          onShowToast(`Müşteri adı "${yeniAd}" olarak güncellendi.`, 'success');
          await onReload();
        }}
      />
    </div>
  );
};
