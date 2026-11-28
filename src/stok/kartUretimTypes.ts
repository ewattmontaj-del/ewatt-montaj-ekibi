/**
 * Kart Üretim Akışı — Aşama 1 tip tanımları.
 *
 * Supabase şeması: `supabase/stok_schema_v24_kart_uretim_asama1.sql`
 * Tablo alanları ve RPC parametreleri veritabanıyla birebir aynıdır.
 *
 * JSONB biçimleri:
 *   uretim_partisi.model_listesi : KartModelListesiKalemi[]
 *   stok_kk_onayla.p_kalemler    : KkOnayKalemi[]
 */

export type UretimAsama = 'smd' | 'dip' | 'kk' | 'tamamlandi';
export type UretimKaynak = 'smd_talep' | 'dip_ara_stok';
export type MontajKartTalebiDurumu =
  | 'beklemede'
  | 'dip_uretimde'
  | 'smd_bekliyor'
  | 'kk_bekliyor'
  | 'tamamlandi'
  | 'iptal';

/** `uretim_partisi.model_listesi` dizisindeki tek kalem. */
export interface KartModelListesiKalemi {
  model_id: string;
  adet: number;
  /** UI için opsiyonel kolaylık alanları; RPC bunları zorunlu kılmaz. */
  model_adi?: string;
  pcb_kodu?: string | null;
}

/** `stok_kk_onayla(p_kalemler)` dizisindeki tek kalem. */
export interface KkOnayKalemi {
  model_id: string;
  kabul_adet: number;
  red_adet: number;
  /** red_adet > 0 ise zorunludur. */
  red_notu?: string | null;
}

// ------------------------------------------------------------------ TABLOLAR

export interface KartModeli {
  id: string;
  pcb_kodu: string;
  model_adi: string;
  ekran_bilgisi: string | null;
  rfid_bilgisi: string | null;
  led_bilgisi: string | null;
  notlar: string | null;
  aktif: boolean;
  created_at: string;
  updated_at: string;
}

export interface KartModeliInsert {
  id?: string;
  pcb_kodu: string;
  model_adi: string;
  ekran_bilgisi?: string | null;
  rfid_bilgisi?: string | null;
  led_bilgisi?: string | null;
  notlar?: string | null;
  aktif?: boolean;
  created_at?: string;
  updated_at?: string;
}

export type KartModeliUpdate = Partial<KartModeliInsert>;

/** Model bazlı DIP ara stok bakiyesi. */
export interface KartAraStok {
  id: string;
  model_id: string;
  adet: number;
  /** v24'te `stok_dip_ara_stok_guncelle(p_aciklama)` için eklenen alan. */
  aciklama: string | null;
  updated_by: string | null;
  updated_at: string;
}

export interface KartAraStokInsert {
  id?: string;
  model_id: string;
  adet?: number;
  aciklama?: string | null;
  updated_by?: string | null;
  updated_at?: string;
}

export type KartAraStokUpdate = Partial<KartAraStokInsert>;

export interface UretimPartisi {
  id: string;
  parti_no: string;
  model_listesi: KartModelListesiKalemi[];
  toplam_adet: number;
  asama: UretimAsama;
  kaynak: UretimKaynak;
  notlar: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface UretimPartisiInsert {
  id?: string;
  /** Boş bırakılırsa `stok_next_uretim_parti_no()` default'u çalışır. */
  parti_no?: string;
  model_listesi?: KartModelListesiKalemi[];
  toplam_adet?: number;
  asama?: UretimAsama;
  kaynak?: UretimKaynak;
  notlar?: string | null;
  created_by?: string | null;
  created_at?: string;
  updated_at?: string;
}

export type UretimPartisiUpdate = Partial<UretimPartisiInsert>;

/** Montaj ekibinin DIP'ten açtığı kart talebi. */
export interface MontajKartTalebi {
  id: string;
  talep_no: string;
  model_id: string;
  istenen_adet: number;
  karsilanan_adet: number;
  durum: MontajKartTalebiDurumu;
  parti_id: string | null;
  notlar: string | null;
  talep_eden: string | null;
  created_at: string;
  updated_at: string;
}

export interface MontajKartTalebiInsert {
  id?: string;
  /** Boş bırakılırsa `stok_next_montaj_talep_no()` default'u çalışır. */
  talep_no?: string;
  model_id: string;
  istenen_adet: number;
  karsilanan_adet?: number;
  durum?: MontajKartTalebiDurumu;
  parti_id?: string | null;
  notlar?: string | null;
  talep_eden?: string | null;
  created_at?: string;
  updated_at?: string;
}

export type MontajKartTalebiUpdate = Partial<MontajKartTalebiInsert>;

/** KK'den geçmiş sağlam kart stoğu (cihaz değil, kart). */
export interface HazirKartStok {
  id: string;
  model_id: string;
  adet: number;
  updated_at: string;
}

export interface HazirKartStokInsert {
  id?: string;
  model_id: string;
  adet?: number;
  updated_at?: string;
}

export type HazirKartStokUpdate = Partial<HazirKartStokInsert>;

export interface KkKayit {
  id: string;
  parti_id: string;
  model_id: string;
  kabul_adet: number;
  red_adet: number;
  red_notu: string | null;
  onaylayan_id: string | null;
  tarih: string;
}

export interface KkKayitInsert {
  id?: string;
  parti_id: string;
  model_id: string;
  kabul_adet?: number;
  red_adet?: number;
  red_notu?: string | null;
  onaylayan_id?: string | null;
  tarih?: string;
}

export type KkKayitUpdate = Partial<KkKayitInsert>;

// --------------------------------------------------------------------- RPC'ler

export interface SmdTamamlaAraStogaKalemi {
  model_id: string;
  model_adi: string;
  pcb_kodu: string | null;
  /** Partiden ara stoga eklenen adet. */
  adet: number;
  /** İşlem sonrası modelin toplam ara stok bakiyesi. */
  ara_stok: number;
}

export interface SmdTamamlaAraStogaSonucu {
  parti_id: string;
  parti_no: string;
  asama: 'dip';
  toplam_adet: number;
  kalemler: SmdTamamlaAraStogaKalemi[];
}

export interface DipAraStokGuncelleSonucu {
  model_id: string;
  model_adi: string;
  pcb_kodu: string | null;
  adet: number;
  aciklama: string | null;
  updated_by: string | null;
  updated_at: string;
}

export interface KkOnayHazirStokKalemi {
  model_id: string;
  model_adi: string;
  /** İşlem sonrası hazır kart stoğu. */
  adet: number;
  updated_at: string | null;
}

export interface KkOnaylaSonucu {
  parti_id: string;
  parti_no: string;
  asama: 'tamamlandi';
  toplam_adet: number;
  kabul_toplam: number;
  red_toplam: number;
  onaylayan_id: string | null;
  kayitlar: KkKayit[];
  hazir_stok: KkOnayHazirStokKalemi[];
}

/** RPC adları ve Supabase `Functions` tipi için argüman/dönüş eşlemesi. */
export interface KartUretimRpc {
  stok_next_uretim_parti_no: {
    Args: Record<string, never>;
    Returns: string;
  };
  stok_next_montaj_talep_no: {
    Args: Record<string, never>;
    Returns: string;
  };
  stok_smd_tamamla_ara_stoga: {
    Args: { p_parti_id: string };
    Returns: SmdTamamlaAraStogaSonucu;
  };
  stok_dip_ara_stok_guncelle: {
    Args: {
      p_model_id: string;
      p_yeni_adet: number;
      p_aciklama?: string | null;
    };
    Returns: DipAraStokGuncelleSonucu;
  };
  stok_kk_onayla: {
    Args: { p_parti_id: string; p_kalemler: KkOnayKalemi[] };
    Returns: KkOnaylaSonucu;
  };
}

export type KartUretimRpcAdi = keyof KartUretimRpc;

/** Supabase client generic'inde kullanılabilir veritabanı şeması. */
export interface KartUretimDatabase {
  public: {
    Tables: {
      kart_modelleri: {
        Row: KartModeli;
        Insert: KartModeliInsert;
        Update: KartModeliUpdate;
        Relationships: [];
      };
      kart_ara_stok: {
        Row: KartAraStok;
        Insert: KartAraStokInsert;
        Update: KartAraStokUpdate;
        Relationships: [];
      };
      uretim_partisi: {
        Row: UretimPartisi;
        Insert: UretimPartisiInsert;
        Update: UretimPartisiUpdate;
        Relationships: [];
      };
      montaj_kart_talebi: {
        Row: MontajKartTalebi;
        Insert: MontajKartTalebiInsert;
        Update: MontajKartTalebiUpdate;
        Relationships: [];
      };
      hazir_kart_stok: {
        Row: HazirKartStok;
        Insert: HazirKartStokInsert;
        Update: HazirKartStokUpdate;
        Relationships: [];
      };
      kk_kayit: {
        Row: KkKayit;
        Insert: KkKayitInsert;
        Update: KkKayitUpdate;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: KartUretimRpc;
    // Veritabanında gerçek enum tipi yok; text + check constraint kullanılır.
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}

export type KartUretimTabloAdi = keyof KartUretimDatabase['public']['Tables'];

export const KART_URETIM_TABLO_ADLARI: readonly KartUretimTabloAdi[] = [
  'kart_modelleri',
  'kart_ara_stok',
  'uretim_partisi',
  'montaj_kart_talebi',
  'hazir_kart_stok',
  'kk_kayit',
] as const;

export const KART_URETIM_RPC_ADLARI: readonly KartUretimRpcAdi[] = [
  'stok_next_uretim_parti_no',
  'stok_next_montaj_talep_no',
  'stok_smd_tamamla_ara_stoga',
  'stok_dip_ara_stok_guncelle',
  'stok_kk_onayla',
] as const;
