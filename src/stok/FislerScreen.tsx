import React, { useMemo, useState } from 'react';
import { FileDown, Printer, ReceiptText, Search } from 'lucide-react';
import { formatFisDate, printFis } from './fisYazdir';
import { islemToFisData } from './fisMapper';
import { StokCihaz, StokHareket, StokIslem } from './types';
import { btnGhost, cardCls, EmptyState, inputCls } from './ui';

interface Props {
  transactions: StokIslem[];
  devices: StokCihaz[];
  movements: StokHareket[];
  onShowToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

/** Yalnızca fişi olan müşteri çıkışları listelenir. */
function fisIleri(transactions: StokIslem[]): StokIslem[] {
  return transactions.filter(
    (islem) =>
      (islem.hedef === 'musteriye' || islem.hedef === 'parca_satis') &&
      !!islem.fatura_no?.trim()
  );
}

export const FislerScreen: React.FC<Props> = ({
  transactions,
  devices,
  movements,
  onShowToast,
}) => {
  const [arama, setArama] = useState('');

  const fisler = useMemo(() => {
    const liste = fisIleri(transactions);
    const q = arama.trim().toLocaleLowerCase('tr-TR');
    if (!q) return liste;
    return liste.filter((islem) =>
      [islem.fatura_no || '', islem.musteri_adi || '']
        .join(' ')
        .toLocaleLowerCase('tr-TR')
        .includes(q)
    );
  }, [transactions, arama]);

  const ac = (islem: StokIslem, pdf: boolean) => {
    const fis = islemToFisData(islem, devices, movements);
    if (pdf) {
      onShowToast("Açılan pencerede Hedef olarak 'PDF olarak kaydet' seçin.", 'info');
    }
    const ok = printFis(fis);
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
            Geçmiş çıkış ve parça çıkış fişleri kayıtlardan yeniden oluşturulur. {fisler.length} fiş
            bulundu.
          </p>
        </div>
        <label className="relative w-full sm:w-72">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
          <input
            value={arama}
            onChange={(event) => setArama(event.target.value)}
            placeholder="Fiş no veya müşteri adı"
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
                      <td className="px-4 py-3 text-white font-semibold max-w-[14rem] truncate" title={islem.musteri_adi || '—'}>
                        {islem.musteri_adi || '—'}
                      </td>
                      <td className="px-4 py-3 text-gray-300 max-w-[12rem] truncate" title={islem.teslim_eden || '—'}>
                        {islem.teslim_eden || '—'}
                      </td>
                      <td className="px-4 py-3 text-center text-gray-300">{kalemSayisi}</td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          <button onClick={() => ac(islem, false)} className={`${btnGhost} whitespace-nowrap`}>
                            <Printer className="w-3.5 h-3.5" /> Yazdır
                          </button>
                          <button onClick={() => ac(islem, true)} className={`${btnGhost} whitespace-nowrap`}>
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
    </div>
  );
};
