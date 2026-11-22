/**
 * Uygulama içi tek bildirim listesi.
 *
 * Tüm önemli olaylar (yeni kayıt, durum değişikliği, stok çıkışı, düzeltme,
 * sipariş) buraya yazılır. Liste tarayıcıda tutulur; `bildirimler` tablosu
 * mevcutsa aynı kayıt Supabase'e de yazılır ve canlı yayın (realtime) ile
 * diğer açık oturumlara iletilir. SQL dosyası çalıştırılmamışsa bu adım
 * sessizce atlanır, uygulama içi liste yine çalışır.
 */
import { supabase } from '../supabaseClient';
import { sendPush, showBrowserNotification } from './pushNotifications';
import { sendTelegramNotification } from './telegramNotify';

export type AppNotificationType = 'record' | 'status' | 'stock' | 'correction' | 'order';

/**
 * Telegram'a gidecek olaylar. Üretim ekranı mevcutta 'stock' tipiyle bildirim
 * gönderiyor; 'production' / 'üretim' değerleri olası gelecek çağrılar için
 * eşlemede tutulur. 'record' (yeni kayıt) ve diğer tipler Telegram'a gitmez.
 */
const TELEGRAM_TYPES = new Set<string>([
  'stock',
  'status',
  'correction',
  'order',
]);

export interface AppNotification {
  id: string;
  type: AppNotificationType;
  title: string;
  body: string;
  actor?: string;
  createdAt: string;
  read: boolean;
}

const STORE_KEY = 'ewatt_app_notifications_v1';
const CHANGE_EVENT = 'ewatt:app-notifications';
const MAX_ITEMS = 50;

function uid(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function readAll(): AppNotification[] {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as AppNotification[]) : [];
  } catch {
    return [];
  }
}

function writeAll(list: AppNotification[]): void {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(list));
  } catch {
    // Depolama kotası dolu olabilir.
  }
  try {
    window.dispatchEvent(new Event(CHANGE_EVENT));
  } catch {
    // Sunucu tarafı render yoksayılır.
  }
}

function insertIfMissing(entry: AppNotification): void {
  const current = readAll();
  if (current.some((n) => n.id === entry.id)) return;
  writeAll([entry, ...current].slice(0, MAX_ITEMS));
}

export function getAppNotifications(): AppNotification[] {
  return readAll();
}

export function getUnreadCount(): number {
  return readAll().filter((n) => !n.read).length;
}

export function markAllRead(): void {
  writeAll(readAll().map((n) => (n.read ? n : { ...n, read: true })));
}

export function onAppNotificationsChange(callback: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, callback);
  return () => window.removeEventListener(CHANGE_EVENT, callback);
}

export interface NotifyInput {
  type: AppNotificationType;
  title: string;
  body: string;
  actor?: string;
}

/** Tek bildirim giriş noktası: liste + tarayıcı + push. */
export function notifyApp(input: NotifyInput): void {
  const entry: AppNotification = {
    id: uid(),
    type: input.type,
    title: input.title.trim(),
    body: input.body.trim(),
    actor: input.actor?.trim() || undefined,
    createdAt: new Date().toISOString(),
    read: false,
  };

  insertIfMissing(entry);

  // Tablo henüz oluşturulmamış olabilir; hata kullanıcı akışını etkilemez.
  void supabase
    .from('bildirimler')
    .insert({
      id: entry.id,
      type: entry.type,
      title: entry.title,
      body: entry.body,
      actor: entry.actor || null,
      created_at: entry.createdAt,
      read: false,
    })
    .then(({ error }) => {
      if (error) console.debug('Bildirim tablosuna yazılamadı:', error.message);
    });

  showBrowserNotification(entry.title, entry.body);
  void sendPush({ title: entry.title, body: entry.body });

  // Telegram yalnızca bu akıştan (işlemi yapan istemciden) gönderilir;
  // realtime callback'lerinde Telegram çağrısı yoktur.
  if (TELEGRAM_TYPES.has(entry.type)) {
    void sendTelegramNotification({ title: entry.title, body: entry.body });
  }
}

/** Diğer oturumlardaki bildirimleri canlı listeye ekler. */
export function startNotificationSync(): () => void {
  let channel: ReturnType<typeof supabase.channel> | null = null;
  try {
    channel = supabase
      .channel('ewatt-bildirimler-canli')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'bildirimler' },
        (payload: { new?: Record<string, any> }) => {
          const row = payload.new;
          if (!row) return;
          insertIfMissing({
            id: String(row.id),
            type: (row.type as AppNotificationType) || 'record',
            title: String(row.title || 'Bildirim'),
            body: String(row.body || ''),
            actor: row.actor ? String(row.actor) : undefined,
            createdAt: String(row.created_at || new Date().toISOString()),
            read: false,
          });
        }
      )
      .subscribe();
  } catch {
    // Realtime kullanılamıyorsa yerel liste yine çalışır.
  }
  return () => {
    try {
      if (channel) void supabase.removeChannel(channel);
    } catch {
      // Yoksay.
    }
  };
}
