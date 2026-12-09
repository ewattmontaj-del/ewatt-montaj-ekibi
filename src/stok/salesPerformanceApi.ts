// Satış Performansı veri katmanı.
// Yeni tablo / SQL fonksiyonu gerekmez; mevcut kayıtlar salt okunur kullanılır:
//   * stok_hareketler (neden = 'satis') -> gerçekleşen cihaz satış / çıkış adedi
//   * stok_models                       -> hazır stok ve model adları
//   * jobs                              -> aktif sipariş / bekleyen adet
import { supabase } from '../supabaseClient';
import { StokModel } from './types';

/** Satış hareketi (stok_hareketler) satırının performans için gereken alanları. */
export interface SalesMovementRow {
  model_id: string;
  miktar: number;
  /** Hareketin oluştuğu zaman (ISO tarih-saat). */
  created_at: string;
}

/** Sipariş (jobs) satırının performans için gereken alanları. */
export interface SalesOrderRow {
  id: number;
  model: string | null;
  quantity: number;
  status: string | null;
  created_at: string | null;
}

export interface SalesPerformanceData {
  models: StokModel[];
  sales: SalesMovementRow[];
  orders: SalesOrderRow[];
}

const PAGE_SIZE = 1000;
/** Aşırı büyük tablolarda tarayıcıyı kilitlememek için üst sınır. */
const MAX_ROWS = 50000;

type Row = Record<string, unknown>;

/**
 * Supabase PostgREST varsayılan satır limitini aşmadan tabloyu sayfalar.
 * Sıralama/filtreler `configure` içinde verilir; her sayfa aynı sorguyu kullanır.
 */
async function fetchAllRows<T>(
  table: string,
  select: string,
  configure: (query: any) => any
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; from < MAX_ROWS; from += PAGE_SIZE) {
    let query = supabase.from(table).select(select);
    query = configure(query);
    query = query.range(from, from + PAGE_SIZE - 1);
    const { data, error } = await query;
    if (error) throw error;
    const batch = (data || []) as unknown as T[];
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) break;
  }
  return rows;
}

/** Satış performansı ekranının tüm verisini tek seferde yükler. */
export async function fetchSalesPerformanceData(): Promise<SalesPerformanceData> {
  const [models, sales, orders] = await Promise.all([
    fetchAllRows<StokModel>('stok_models', '*', (query) =>
      query.order('kisa_ad', { ascending: true })
    ),
    fetchAllRows<Row>('stok_hareketler', 'model_id, miktar, created_at', (query) =>
      query
        .eq('neden', 'satis')
        .not('model_id', 'is', null)
        .order('created_at', { ascending: false })
    ),
    fetchAllRows<Row>('jobs', 'id, model, quantity, status, created_at', (query) =>
      query.order('id', { ascending: false })
    ),
  ]);

  return {
    models,
    sales: sales.map((row) => ({
      model_id: String(row.model_id || ''),
      miktar: Number(row.miktar || 0),
      created_at: String(row.created_at || ''),
    })),
    orders: orders.map((row) => ({
      id: Number(row.id || 0),
      model: row.model ? String(row.model) : null,
      quantity: Math.max(1, Number(row.quantity || 1)),
      status: row.status ? String(row.status) : null,
      created_at: row.created_at ? String(row.created_at) : null,
    })),
  };
}
