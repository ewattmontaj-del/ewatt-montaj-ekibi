// Kayıtlı stok işlemlerinden fiş verisi üretir.
// Yeni tablo/kolon kullanılmaz: stok_islemler, stok_islem_kalemleri,
// stok_models, stok_cihazlar ve stok_hareketler zaten yüklü verilerdir.

import { FisData, FisItem } from './fisYazdir';
import { normalizeFisNo } from './fisNo';
import { StokCihaz, StokHareket, StokIslem } from './types';

function modelLabel(islem: StokIslem): string {
  const model = islem.stok_models;
  if (!model) return 'Cihaz';
  return model.tam_ad ? `${model.kisa_ad} — ${model.tam_ad}` : model.kisa_ad;
}

/** Seri takipsiz çıkışın adedi stok_hareketler'deki satış hareketinden okunur. */
function satisAdedi(islem: StokIslem, movements: StokHareket[]): number {
  const toplam = movements
    .filter(
      (hareket) =>
        hareket.islem_id === islem.id && hareket.neden === 'satis' && Number(hareket.miktar) < 0
    )
    .reduce((sum, hareket) => sum + Math.abs(Number(hareket.miktar) || 0), 0);
  return toplam > 0 ? toplam : 1;
}

/**
 * Tek bir stok işlemini, mevcut fiş şablonunun beklediği FisData'ya çevirir.
 * Eksik alanlar (eski kayıtlarda teslim eden / düzenleyen / renk) '—' olarak gösterilir.
 */
export function islemToFisData(
  islem: StokIslem,
  devices: StokCihaz[] = [],
  movements: StokHareket[] = []
): FisData {
  const base: FisData = {
    fisNo: normalizeFisNo(islem.fatura_no) || '',
    tarih: islem.fatura_tarihi || islem.created_at || '',
    musteriAdi: islem.musteri_adi || '—',
    notMetni: islem.not_metni,
    olusturan: islem.olusturan?.trim() || '—',
    teslimEden: islem.teslim_eden?.trim() || '—',
    fisTuru:
      islem.hedef === 'parca_satis'
        ? 'Parça Çıkışı'
        : islem.hedef === 'hazir_stok'
          ? 'Üretim Fişi'
          : 'Çıkış Fişi',
    showDeviceColumns: islem.hedef !== 'parca_satis',
    items: [],
  };

  if (islem.hedef === 'parca_satis') {
    base.items = (islem.stok_islem_kalemleri || []).map((kalem) => ({
      ad: kalem.stok_parts?.ad || 'Parça',
      miktar: Number(kalem.miktar) || 0,
      renk: kalem.renk,
      kod: kalem.stok_parts?.kod || null,
      birim: kalem.stok_parts?.birim || 'Adet',
    }));
    return base;
  }

  const seriNolar = (islem.seri_nolar || []).filter(Boolean);
  if (seriNolar.length > 0) {
    const cihazBySeri = new Map(devices.map((cihaz) => [cihaz.seri_no, cihaz]));
    base.items = seriNolar.map<FisItem>((seri) => {
      const cihaz = cihazBySeri.get(seri);
      const ad = cihaz?.stok_models
        ? cihaz.stok_models.tam_ad
          ? `${cihaz.stok_models.kisa_ad} — ${cihaz.stok_models.tam_ad}`
          : cihaz.stok_models.kisa_ad
        : modelLabel(islem);
      return {
        ad,
        renk: cihaz?.renk || null,
        miktar: 1,
        seriNo: seri,
        kod: seri,
        birim: 'Adet',
      };
    });
    return base;
  }

  // Seri takipsiz müşteri çıkışı: tek satır, adet hareketlerden gelir.
  base.items = [
    {
      ad: modelLabel(islem),
      renk: null,
      miktar: satisAdedi(islem, movements),
      seriNo: null,
      birim: 'Adet',
    },
  ];
  return base;
}
