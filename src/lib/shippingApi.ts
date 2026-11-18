/**
 * KARGO / SEVKİYAT API YARDIMCILARI
 * ------------------------------------------------------------------
 * Kargo durum geçişleri doğrudan tarayıcıdan Supabase'e yazılmaz.
 * Tüm doğrulama ve yazma işlemleri Express sunucusundaki
 * /api/shipping/* uç noktaları üzerinden yapılır.
 */

export interface MarkShippedPayload {
  deviceId: string;
  carrier: string;
  trackingNumber: string;
}

export interface MarkShippedResult {
  ok: boolean;
  status: string;
  carrier: string;
  trackingNumber: string;
  shippedAt: string;
}

export interface MarkReceivedResult {
  ok: boolean;
  status: string;
  receivedAt: string;
  deliveredDate: string;
}

async function postJson<T>(path: string, body: unknown): Promise<T> {
  let response: Response;

  try {
    response = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error('Sunucuya bağlanılamadı. İnternet bağlantınızı kontrol edin.');
  }

  let payload: any = null;
  try {
    payload = await response.json();
  } catch {
    // Sunucu JSON döndürmediyse aşağıdaki genel mesaj kullanılır.
  }

  if (!response.ok) {
    throw new Error(
      (payload && typeof payload.error === 'string' && payload.error) ||
        'İşlem tamamlanamadı. Lütfen tekrar deneyin.'
    );
  }

  return payload as T;
}

/** Teslime Hazır -> Kargoda geçişi. */
export function markShipped(payload: MarkShippedPayload): Promise<MarkShippedResult> {
  return postJson<MarkShippedResult>('/api/shipping/mark-shipped', payload);
}

/** Kargoda -> Teslim Edildi geçişi. */
export function markReceived(deviceId: string): Promise<MarkReceivedResult> {
  return postJson<MarkReceivedResult>('/api/shipping/mark-received', { deviceId });
}
