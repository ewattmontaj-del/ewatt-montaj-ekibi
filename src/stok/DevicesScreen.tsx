import React, { useMemo, useState } from 'react';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  Barcode,
  ClipboardCheck,
  History,
  PackageCheck,
  Printer,
  Search,
} from 'lucide-react';
import { DEVICE_STATUS_LABELS, StokCihaz, StokHareket, StokIslem } from './types';
import { printDeviceLabels60x40, printSmallDeviceLabels } from './Barcode128';
import { qrCodeDataUrl } from './etiketSablonlari';
import { DeviceRegistryModal } from './DeviceRegistryModal';
import { TestRaporuScreen } from './TestRaporuScreen';
import { parcaKodu } from './parcaKodu';
import { normalizeSerialSearch } from '../utils/serialNormalize';
import {
  Badge,
  btnGhost,
  btnSecondary,
  cardCls,
  EmptyState,
  inputCls,
  Modal,
  PartCodeBadge,
  formatDate,
  formatDateTime,
} from './ui';

const DEVICE_STATUS_TONES: Record<string, 'green' | 'blue' | 'gray'> = {
  hazir_stok: 'green',
  musteride: 'blue',
};

interface Props {
  devices: StokCihaz[];
  movements: StokHareket[];
  transactions: StokIslem[];
  onShowToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

type View = 'cihazlar' | 'hareketler' | 'islemler' | 'test';

const REASON_LABELS: Record<string, string> = {
  uretim: 'Üretim',
  satis: 'Satış / Müşteri',
  koli: 'Koli',
  sayim: 'Sayım',
  giris: 'Stok Girişi',
};

/**
 * "Üretim / Çıkış" sekmesi yalnızca üretim ve çıkış işlemlerini gösterir.
 * Tedarikçi mal kabul girişleri hedef alanıyla veya tedarikçi/fatura bilgisiyle
 * kaydedilmiş olsa da buradan hariç tutulur; bunlar "Stok Hareketleri" sekmesinde
 * (giriş hareketi olarak) ve "Fişler > Tedarikçi Mal Kabul Faturaları" tablosunda yer alır.
 */
function uretimCikisIslemleri(transactions: StokIslem[]): StokIslem[] {
  return transactions.filter((islem) => {
    if (islem.hedef === 'tedarikci_mal_kabul') return false;
    if (islem.tedarikci?.trim()) return false;
    return (
      islem.hedef === 'hazir_stok' ||
      islem.hedef === 'musteriye' ||
      islem.hedef === 'parca_satis'
    );
  });
}

export const DevicesScreen: React.FC<Props> = ({ devices, movements, transactions, onShowToast }) => {
  const [view, setView] = useState<View>('cihazlar');
  const [search, setSearch] = useState('');
  const [detail, setDetail] = useState<StokCihaz | null>(null);
  const [registry, setRegistry] = useState<StokCihaz | null>(null);

  const islemler = useMemo(() => uretimCikisIslemleri(transactions), [transactions]);

  const filteredDevices = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('tr-TR');
    if (!q) return devices;
    return devices.filter((device) => {
      const model = device.stok_models?.kisa_ad || '';
      return (
        device.seri_no.toLocaleLowerCase('tr-TR').includes(q) ||
        model.toLocaleLowerCase('tr-TR').includes(q) ||
        (device.musteri_adi || '').toLocaleLowerCase('tr-TR').includes(q) ||
        (device.fatura_no || '').toLocaleLowerCase('tr-TR').includes(q)
      );
    });
  }, [devices, search]);

  // Etiketler kayıtlı cihaz verisinden yeniden üretilir; çıkış anındaki geçici
  // veriye bağlı değildir. Yazdırma penceresi kapatılsa da kayıt korunur.
  const handlePrintLarge = async (device: StokCihaz) => {
    const ok = await printDeviceLabels60x40([
      {
        seri_no: device.seri_no,
        model: device.stok_models?.kisa_ad || null,
        tam_ad: device.stok_models?.tam_ad || null,
      },
    ]);
    if (!ok) onShowToast('Yazdırma penceresi engellendi. Popup iznini kontrol edin.', 'error');
  };

  const handlePrintSmall = async (device: StokCihaz) => {
    const ok = await printSmallDeviceLabels([
      {
        seri_no: device.seri_no,
        model: device.stok_models?.kisa_ad || null,
        tam_ad: device.stok_models?.tam_ad || null,
      },
    ]);
    if (!ok) onShowToast('Yazdırma penceresi engellendi. Popup iznini kontrol edin.', 'error');
  };

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-black text-white">Cihazlar & Hareketler</h2>
        <p className="text-xs text-gray-400">
          Hazır stok üretiminde oluşan seri numaralı cihazlar ve tüm stok hareketleri.
        </p>
      </div>

      <div className="flex items-center gap-1.5 flex-wrap">
        <button
          onClick={() => setView('cihazlar')}
          className={
            view === 'cihazlar'
              ? 'px-3 py-2 rounded-xl bg-[#2ED9A0] text-slate-950 text-xs font-black cursor-pointer'
              : 'px-3 py-2 rounded-xl bg-slate-800/90 border border-slate-700 text-slate-100 font-semibold hover:bg-slate-700 hover:text-white text-xs cursor-pointer transition-colors'
          }
        >
          <PackageCheck className="w-3.5 h-3.5 inline mr-1" /> Cihazlar ({devices.length})
        </button>
        <button
          onClick={() => setView('hareketler')}
          className={
            view === 'hareketler'
              ? 'px-3 py-2 rounded-xl bg-[#2ED9A0] text-slate-950 text-xs font-black cursor-pointer'
              : 'px-3 py-2 rounded-xl bg-slate-800/90 border border-slate-700 text-slate-100 font-semibold hover:bg-slate-700 hover:text-white text-xs cursor-pointer transition-colors'
          }
        >
          <History className="w-3.5 h-3.5 inline mr-1" /> Stok Hareketleri ({movements.length})
        </button>
        <button
          onClick={() => setView('islemler')}
          className={
            view === 'islemler'
              ? 'px-3 py-2 rounded-xl bg-[#2ED9A0] text-slate-950 text-xs font-black cursor-pointer'
              : 'px-3 py-2 rounded-xl bg-slate-800/90 border border-slate-700 text-slate-100 font-semibold hover:bg-slate-700 hover:text-white text-xs cursor-pointer transition-colors'
          }
        >
          <ArrowDownCircle className="w-3.5 h-3.5 inline mr-1" /> Üretim / Çıkış ({islemler.length})
        </button>
        <button
          onClick={() => setView('test')}
          className={
            view === 'test'
              ? 'px-3 py-2 rounded-xl bg-[#2ED9A0] text-slate-950 text-xs font-black cursor-pointer'
              : 'px-3 py-2 rounded-xl bg-slate-800/90 border border-slate-700 text-slate-100 font-semibold hover:bg-slate-700 hover:text-white text-xs cursor-pointer transition-colors'
          }
        >
          <ClipboardCheck className="w-3.5 h-3.5 inline mr-1" /> Barkodla Test Raporu
        </button>
      </div>

      {view === 'cihazlar' && (
        <>
          <div className={`${cardCls} p-3`}>
            <div className="relative">
              <Search className="w-4 h-4 text-gray-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(normalizeSerialSearch(e.target.value))}
                placeholder="Seri no, model, müşteri veya fiş no ara..."
                className={`${inputCls} pl-9`}
              />
            </div>
          </div>

          {filteredDevices.length === 0 ? (
            <div className={cardCls}>
              <EmptyState
                icon={<PackageCheck className="w-10 h-10" />}
                title={devices.length === 0 ? 'Henüz hazır cihaz yok' : 'Aramanızla eşleşen cihaz yok'}
                description="Hazır stok hedefiyle üretim yaptığınızda seri numaralı cihazlar burada listelenir."
              />
            </div>
          ) : (
            <div className={`${cardCls} overflow-hidden`}>
              <div className="divide-y divide-gray-800/80">
                {filteredDevices.map((device) => (
                  <div
                    key={device.id}
                    onClick={() => setRegistry(device)}
                    title="Cihaz Sicilini aç"
                    className="p-3 sm:p-4 flex flex-col sm:flex-row sm:items-center gap-3 cursor-pointer hover:bg-[#152a4e] transition-colors"
                  >
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setRegistry(device);
                          }}
                          title="Cihaz Sicilini aç"
                          className="font-mono font-black text-white text-sm underline decoration-dotted underline-offset-2 hover:text-[#2ED9A0] cursor-pointer"
                        >
                          {device.seri_no}
                        </button>
                        {device.stok_models?.kisa_ad && (
                          <Badge tone="blue">{device.stok_models.kisa_ad}</Badge>
                        )}
                        {device.renk && <Badge tone="gray">{device.renk}</Badge>}
                        <Badge tone={DEVICE_STATUS_TONES[device.durum] || 'gray'}>
                          {DEVICE_STATUS_LABELS[device.durum] || device.durum}
                        </Badge>
                        {device.fatura_no && <Badge tone="amber">Fiş: {device.fatura_no}</Badge>}
                      </div>
                      <div className="text-[11px] text-gray-400 mt-1">
                        {formatDateTime(device.uretim_tarihi)}
                        {device.olusturan ? ` · ${device.olusturan}` : ''}
                        {device.musteri_adi ? ` · ${device.musteri_adi}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setRegistry(device);
                        }}
                        title="Cihaz Sicilini aç"
                        className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#2ED9A0]/10 hover:bg-[#2ED9A0]/20 border border-[#2ED9A0]/40 text-[#2ED9A0] font-bold text-xs transition-colors cursor-pointer"
                      >
                        <History className="w-3.5 h-3.5" /> Sicil
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDetail(device);
                        }}
                        className={btnSecondary}
                      >
                        <Barcode className="w-3.5 h-3.5" /> Detay
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handlePrintLarge(device);
                        }}
                        className={btnGhost}
                        title="Koli etiketi (60x40 mm, QR kodlu)"
                      >
                        <Printer className="w-3.5 h-3.5" /> Koli etiketi
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handlePrintSmall(device);
                        }}
                        className={btnGhost}
                        title="Küçük cihaz etiketi (30x15 mm, 300 DPI)"
                      >
                        <Printer className="w-3.5 h-3.5" /> Küçük etiket
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {view === 'hareketler' && (
        <div className={`${cardCls} overflow-hidden`}>
          {movements.length === 0 ? (
            <EmptyState
              icon={<History className="w-10 h-10" />}
              title="Henüz stok hareketi yok"
              description="Stok girişi ve üretim kayıtları burada hareket olarak görünür."
            />
          ) : (
            <div className="divide-y divide-gray-800/80">
              {movements.map((movement) => {
                const positive = movement.miktar > 0;
                const kod = parcaKodu(movement.stok_parts);
                return (
                  <div key={movement.id} className="p-3 sm:p-4 flex items-center gap-3">
                    <span className={positive ? 'text-[#2ED9A0]' : 'text-red-400'}>
                      {positive ? (
                        <ArrowUpCircle className="w-5 h-5" />
                      ) : (
                        <ArrowDownCircle className="w-5 h-5" />
                      )}
                    </span>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-white text-sm">
                          {movement.stok_parts?.ad ||
                            movement.stok_models?.kisa_ad ||
                            'Parça silinmiş'}
                        </span>
                        {kod && <PartCodeBadge code={kod} />}
                        <Badge tone={positive ? 'green' : 'amber'}>
                          {REASON_LABELS[movement.neden] || movement.neden}
                        </Badge>
                      </div>
                      <div className="text-[11px] text-gray-400 mt-0.5">
                        {formatDateTime(movement.created_at)}
                        {movement.olusturan ? ` · ${movement.olusturan}` : ''}
                      </div>
                    </div>
                    <span
                      className={`font-mono font-black text-sm ${
                        positive ? 'text-[#2ED9A0]' : 'text-red-400'
                      }`}
                    >
                      {positive ? '+' : ''}
                      {movement.miktar}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {view === 'islemler' && (
        <div className={`${cardCls} overflow-hidden`}>
          {islemler.length === 0 ? (
            <EmptyState
              icon={<ArrowDownCircle className="w-10 h-10" />}
              title="Henüz üretim / çıkış kaydı yok"
              description="Üretim ve müşteri çıkışları burada kalemleriyle birlikte listelenir."
            />
          ) : (
            <div className="divide-y divide-gray-800/80">
              {islemler.map((islem) => (
                <div key={islem.id} className="p-3 sm:p-4 space-y-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-white text-sm">
                      {islem.hedef === 'parca_satis'
                        ? 'Parça Çıkışı'
                        : islem.stok_models?.kisa_ad || 'Model silinmiş'}
                    </span>
                    <Badge
                      tone={
                        islem.hedef === 'parca_satis'
                          ? 'amber'
                          : islem.hedef === 'hazir_stok'
                            ? 'green'
                            : 'blue'
                      }
                    >
                      {islem.hedef === 'parca_satis'
                        ? 'Parça Çıkışı'
                        : islem.hedef === 'hazir_stok'
                          ? 'Hazır Stok'
                          : 'Müşteriye'}
                    </Badge>
                    {islem.musteri_adi && <Badge tone="gray">{islem.musteri_adi}</Badge>}
                    {islem.teslim_eden && (
                      <Badge tone="gray">Teslim eden: {islem.teslim_eden}</Badge>
                    )}
                    {islem.fatura_no && <Badge tone="amber">Fiş: {islem.fatura_no}</Badge>}
                    {islem.seri_takip === false && <Badge tone="gray">Seri takipsiz</Badge>}
                    <span className="text-[11px] text-gray-400">
                      {formatDateTime(islem.created_at)}
                      {islem.olusturan ? ` · ${islem.olusturan}` : ''}
                    </span>
                  </div>
                  {(islem.fatura_tarihi || (islem.seri_nolar && islem.seri_nolar.length > 0)) && (
                    <div className="text-[11px] text-gray-400 flex flex-wrap gap-x-3 gap-y-1">
                      {islem.fatura_tarihi && (
                        <span>Fiş tarihi: {formatDate(islem.fatura_tarihi)}</span>
                      )}
                      {islem.seri_nolar && islem.seri_nolar.length > 0 && (
                        <span>
                          Seri: <b className="font-mono text-gray-200">{islem.seri_nolar.join(', ')}</b>
                        </span>
                      )}
                    </div>
                  )}
                  {islem.not_metni && (
                    <p className="text-[11px] text-gray-400 italic">{islem.not_metni}</p>
                  )}
                  <div className="flex flex-wrap gap-1.5">
                    {(islem.stok_islem_kalemleri || []).map((kalem) => {
                      const kalemKodu = parcaKodu(kalem.stok_parts);
                      return (
                        <span
                          key={kalem.id}
                          className="text-[11px] px-2 py-0.5 rounded-lg bg-[#0e1b33] border border-[#2D9CDB]/30 text-gray-300"
                        >
                          {kalem.stok_parts?.ad || 'Parça'}
                          {kalemKodu && (
                            <span className="ml-1 font-mono text-[10px] text-[#8FD3FF]">
                              [{kalemKodu}]
                            </span>
                          )}{' '}
                          × {kalem.miktar}
                          {kalem.renk ? ` (${kalem.renk})` : ''}
                        </span>
                      );
                    })}
                    {(islem.stok_islem_kalemleri || []).length === 0 && (
                      <span className="text-[11px] text-amber-300">Parça düşümü yapılmadı</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {view === 'test' && <TestRaporuScreen onShowToast={onShowToast} />}

      <DeviceRegistryModal
        open={!!registry}
        device={registry}
        onClose={() => setRegistry(null)}
      />

      <Modal
        open={!!detail}
        onClose={() => setDetail(null)}
        title="Cihaz Detayı"
        subtitle="Seri numarası QR kod olarak gösterilir."
        footer={
          <>
            <button onClick={() => setDetail(null)} className={btnSecondary}>
              Kapat
            </button>
            {detail && (
              <>
                <button onClick={() => void handlePrintLarge(detail)} className={btnSecondary}>
                  <Printer className="w-4 h-4" /> Koli etiketi yazdır (60x40)
                </button>
                <button onClick={() => handlePrintSmall(detail)} className={btnSecondary}>
                  <Printer className="w-4 h-4" /> Küçük etiket yazdır
                </button>
              </>
            )}
          </>
        }
      >
        {detail && (
          <div className="space-y-4">
            <div className="bg-white rounded-xl p-3 flex items-center justify-center">
              <img
                src={qrCodeDataUrl(detail.seri_no)}
                alt={`QR kod: ${detail.seri_no}`}
                className="w-40 h-40"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              <div>
                <div className="text-[11px] text-gray-400">Seri no</div>
                <div className="font-mono font-black text-white break-all">{detail.seri_no}</div>
              </div>
              <div>
                <div className="text-[11px] text-gray-400">Model</div>
                <div className="font-bold text-white">
                  {detail.stok_models?.kisa_ad || '—'}
                  {detail.stok_models?.tam_ad ? ` · ${detail.stok_models.tam_ad}` : ''}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-gray-400">Renk</div>
                <div className="font-bold text-white">{detail.renk || '—'}</div>
              </div>
              <div>
                <div className="text-[11px] text-gray-400">Durum</div>
                <div className="font-bold text-white">
                  {DEVICE_STATUS_LABELS[detail.durum] || detail.durum}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-gray-400">Üretim tarihi</div>
                <div className="font-bold text-white">{formatDateTime(detail.uretim_tarihi)}</div>
              </div>
              <div>
                <div className="text-[11px] text-gray-400">Oluşturan</div>
                <div className="font-bold text-white">{detail.olusturan || '—'}</div>
              </div>
              {detail.musteri_adi && (
                <div>
                  <div className="text-[11px] text-gray-400">Müşteri</div>
                  <div className="font-bold text-white">{detail.musteri_adi}</div>
                </div>
              )}
              {detail.fatura_no && (
                <div>
                  <div className="text-[11px] text-gray-400">Fiş No</div>
                  <div className="font-bold text-white">{detail.fatura_no}</div>
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
