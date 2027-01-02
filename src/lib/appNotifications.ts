/**
 * Uygulama içi tek bildirim listesi.
 *
 * Tüm önemli olaylar (yeni kayıt, durum değişikliği, stok çıkışı, düzeltme,
 * sipariş, dizgi iş paketi / DIP ara stok) buraya yazılır. Liste tarayıcıda
 * tutulur; `bildirimler` tablosu mevcutsa aynı kayıt Supabase'e de yazılır ve
 * canlı yayın (realtime) ile diğer açık oturumlara iletilir. SQL dosyası
 * çalıştırılmamışsa bu adım sessizce atlanır, uygulama içi liste yine çalışır.
 *
 * Dizgi Atölyesi hesabı için liste tek noktadan süzülür: yalnızca
 * `category === 'dizgi'` olan (veya eski kayıtlarda başlığından dizgi olduğu
 * anlaşılan) bildirimler görünür, sesli uyarı ve push üretmez.
 */
import { supabase } from '../supabaseClient';
import { playNotificationSound } from '../notifications';
import { sendPush, showBrowserNotification } from './pushNotifications';
import { sendTelegramNotification } from './telegramNotify';
import { bildirimGonder } from '../../utils/bildirim';

export type AppNotificationType = 'record' | 'status' | 'stock' | 'correction' | 'order';
export type AppNotificationCategory = 'dizgi';
/** Bildirimin hedef birimi. `kk` = Montaj Ekibi + Müdür/Yönetici. */
export type NotificationTarget = 'all' | 'smd' | 'dip' | 'kk';
/** Açık oturumun birimi; hedefli bildirimler bu değere göre süzülür. */
export type NotificationAudience = 'all' | 'smd' | 'dip' | 'dizgi' | 'montaj' | 'yonetici';

/**
 * Telegram'a gidecek olaylar. Üretim ekranı mevcutta 'stock' tipiyle bildirim
 * gönderiyor; 'production' / 'üretim' değerleri olası gelecek çağrılar için
 * eşlemede tutulur. 'record' (yeni servis kaydı) dahil tüm iş olayları gider.
 */
const TELEGRAM_TYPES = new Set<string>([
  'record',
  'stock',
  'status',
  'correction',
  'order',
]);

/** Eski Supabase satırlarında `category` kolonu yok; başlıktan tanıyoruz. */
const DIZGI_BASLIK = /dizgi|dip|smd/i;

export interface AppNotification {
  id: string;
  type: AppNotificationType;
  category?: AppNotificationCategory;
  target?: NotificationTarget;
  title: string;
  body: string;
  actor?: string;
  createdAt: string;
  read: boolean;
}

/** Dizgi bildirimi mi? Açık kategori öncelikli, eski kayıtlarda başlık analizi. */
export function isDizgiNotification(
  n: Pick<AppNotification, 'category' | 'title'>
): boolean {
  if (n.category === 'dizgi') return true;
  return DIZGI_BASLIK.test(n.title || '');
}

/** Aktif oturumun bildirim kapsamı. App.tsx / DizgiPortalPage tek noktadan set eder. */
let audience: NotificationAudience = 'all';

export function setNotificationAudience(next: NotificationAudience): void {
  audience = next;
}

export function getNotificationAudience(): NotificationAudience {
  return audience;
}

function visible(n: AppNotification, scope: NotificationAudience = audience): boolean {
  // Eski genel dizgi hesabı yalnız dizgi akışını görür: SMD + DIP hedefli
  // bildirimler ve hedefsiz dizgi kayıtları. Kalite kontrol / servis / stok
  // bildirimleri bu hesaba düşmez.
  if (scope === 'dizgi') {
    if (!isDizgiNotification(n)) return false;
    const hedef = n.target || 'all';
    return hedef === 'all' || hedef === 'smd' || hedef === 'dip';
  }
  const target = n.target || 'all';
  if (target === 'all') return true;
  // Birim bilinmiyorsa filtre uygulanmaz (ör. eski oturum).
  if (scope === 'all') return true;
  if (target === 'kk') return scope === 'montaj' || scope === 'yonetici';
  return target === scope;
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

/** `scope` verilmezse aktif oturumun kapsamı kullanılır. */
export function getAppNotifications(scope: NotificationAudience = audience): AppNotification[] {
  return readAll().filter((n) => visible(n, scope));
}

export function getUnreadCount(scope: NotificationAudience = audience): number {
  return getAppNotifications(scope).filter((n) => !n.read).length;
}

export function markAllRead(scope: NotificationAudience = audience): void {
  writeAll(
    readAll().map((n) => {
      if (n.read) return n;
      if (!visible(n, scope)) return n;
      return { ...n, read: true };
    })
  );
}

export function onAppNotificationsChange(callback: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, callback);
  return () => window.removeEventListener(CHANGE_EVENT, callback);
}

export interface NotifyInput {
  type: AppNotificationType;
  category?: AppNotificationCategory;
  /** Hedef birim; verilmezse tüm onaylı kullanıcılara gider. */
  target?: NotificationTarget;
  title: string;
  body: string;
  actor?: string;
}

function makeEntry(input: NotifyInput): AppNotification {
  return {
    id: uid(),
    type: input.type,
    category: input.category,
    target: input.target,
    title: input.title.trim(),
    body: input.body.trim(),
    actor: input.actor?.trim() || undefined,
    createdAt: new Date().toISOString(),
    read: false,
  };
}

/**
 * Yalnızca bu cihazın yerel geçmişine yazar. Push / Telegram / Supabase yoktur.
 * Dizgi portalındaki realtime olayları geçmişe eklemek için kullanılır.
 */
export function addLocalAppNotification(input: NotifyInput): AppNotification {
  const entry = makeEntry(input);
  insertIfMissing(entry);
  return entry;
}

/** Tek bildirim giriş noktası: liste + tablo + tarayıcı + Web Push + OneSignal. */
export function notifyApp(input: NotifyInput): void {
  const entry = makeEntry(input);
  insertIfMissing(entry);

  const goster = visible(entry);

  // Tablo henüz oluşturulmamış olabilir; hata kullanıcı akışını etkilemez.
  void supabase
    .from('bildirimler')
    .insert({
      id: entry.id,
      type: entry.type,
      category: entry.category || null,
      target: entry.target || null,
      title: entry.title,
      body: entry.body,
      actor: entry.actor || null,
      created_at: entry.createdAt,
      read: false,
    })
    .then(({ error }) => {
      if (error) console.debug('Bildirim tablosuna yazılamadı:', error.message);
    });

  if (!goster) return;

  // Ses, Realtime geri çağrısıyla da tetiklenebilir; notifications.ts içindeki
  // kısa dedupe penceresi aynı olayın iki kez çalmasını engeller.
  playNotificationSound();
  showBrowserNotification(entry.title, entry.body);
  void sendPush({
    title: entry.title,
    body: entry.body,
    category: entry.category,
    target: entry.target,
  });

  // OneSignal REST API üzerinden native Android (FCM) + Web Push abonelerine
  // gönder. Bu, uygulama kapalıyken/arka plandayken bildirim alınmasını sağlar.
  // (Web Push VAPID /api/push ayrı olarak da denenir; çift teslim OneSignal
  // tarafında ID/subscription bazında yönetilir.)
  {
    const tip = entry.category === 'dizgi' ? 'dizgi' : 'onay';
    void bildirimGonder(tip, entry.body, {
      title: entry.title,
      ...(entry.category === 'dizgi' && entry.target && entry.target !== 'all'
        ? { target: entry.target }
        : {}),
      ...(entry.category === 'dizgi' ? { category: 'dizgi' } : {}),
    });
  }

  // Telegram yalnızca bu akıştan (işlemi yapan istemciden) gönderilir;
  // realtime callback'lerinde Telegram çağrısı yoktur.
  if (TELEGRAM_TYPES.has(entry.type)) {
    void sendTelegramNotification({
      title: entry.title,
      body: entry.body,
      category: entry.category,
      actor: entry.actor,
    });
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
          const aday: AppNotification = {
            id: String(row.id),
            type: (row.type as AppNotificationType) || 'record',
            category: row.category === 'dizgi' ? 'dizgi' : undefined,
            target:
              row.target === 'smd' || row.target === 'dip' || row.target === 'kk'
                ? (row.target as NotificationTarget)
                : undefined,
            title: String(row.title || 'Bildirim'),
            body: String(row.body || ''),
            actor: row.actor ? String(row.actor) : undefined,
            createdAt: String(row.created_at || new Date().toISOString()),
            read: false,
          };
          // Hedef birim dışındaki bildirimler bu oturuma düşmez; sesli uyarı
          // da tetiklenmez. Genel bildirimler herkese görünür.
          if (!visible(aday)) return;
          insertIfMissing(aday);

          // Uygulama açıkken başka bir oturumdan gelen olay: hem duyulur hem
          // görünür uyarı verilir. OneSignal foreground bildirimi de ayrıca
          // sistem bildirimi olarak gösterilir (çift ses dedupe edilir).
          playNotificationSound();
          showBrowserNotification(aday.title, aday.body);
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
