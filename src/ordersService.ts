import { OrderRecord, OrderStatus, AppUser } from './types';
import {
  supabase, 
  SupabaseJob, 
  fetchJobs, 
  createJob, 
  updateJobStatus, 
  deleteJob, 
  sendNewJobNotification,
  playNotificationSound 
} from './supabaseClient';
import type { PushResult } from './notifications';
import { notifyApp } from './lib/appNotifications';

const STORAGE_KEY = 'ewatt_orders_cache_v1';

export function playNewOrderSound() {
  playNotificationSound();
}

export function getCachedOrders(): OrderRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

export function setCachedOrders(orders: OrderRecord[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(orders));
  } catch {
    // ignore
  }
}

function mapSupabaseJobToOrder(job: SupabaseJob): OrderRecord {
  const displayModel = job.model || job.product || 'Wallbox';
  const qty = typeof job.quantity === 'number' && job.quantity > 0 ? job.quantity : 1;
  const creatorUid = job.created_by_id || job.owner_id || (job as any).created_by_uid || (job as any).createdBy || (job as any).senderId || 'Bilinmiyor';
  const creatorDisplayName = job.created_by_name || job.created_by || (job as any).createdByName || (job as any).senderName || 'Bilinmiyor';
  return {
    id: `sb_${job.id}`,
    orderNumber: `SIP-${job.id}`,
    customerName: job.customer_name || 'İsimsiz Müşteri',
    customerPhone: job.phone || '',
    customerAddress: job.address || '',
    model: displayModel,
    quantity: qty,
    deliveryDate: job.created_at ? job.created_at.split('T')[0] : new Date().toISOString().split('T')[0],
    deliveryMethod: (job.service_type as any) || 'Kargo ile Gönderilecek',
    notes: job.email ? `E-posta: ${job.email}` : '',
    status: (job.status as OrderStatus) || 'Yeni Sipariş Geldi',
    senderRole: 'Yönetici',
    senderName: creatorDisplayName,
    createdBy: creatorUid,
    createdByName: creatorDisplayName,
    created_by: creatorDisplayName,
    createdAt: job.created_at || new Date().toISOString(),
    updatedAt: job.created_at || new Date().toISOString(),
  };
}

// Fetch all jobs directly from Supabase
export async function fetchOrdersApi(): Promise<OrderRecord[]> {
  // Hata olursa sessizce boş/ bayat liste dönmek yerine hata fırlatılır;
  // arayüzdeki hata bandı gerçek sorunu (ör. oturum yok / RLS) gösterir.
  const jobs = await fetchJobs();
  const mapped = jobs.map(mapSupabaseJobToOrder);
  setCachedOrders(mapped);
  return mapped;
}

// Create new order / job directly in Supabase
export async function createOrderApi(
  orderData: {
    customerName: string;
    customerPhone: string;
    customerAddress: string;
    model: string;
    quantity: number;
    deliveryDate: string;
    deliveryMethod: string;
    notes?: string;
    email?: string;
    feeAmount?: number;
  },
  currentUser?: AppUser | null
): Promise<OrderRecord & { pushResult?: PushResult }> {
  const customerName = orderData.customerName.trim();
  const phone = orderData.customerPhone.trim();
  const model = orderData.model?.trim() || 'Wallbox';
  const creatorDisplayName = currentUser?.fullName?.trim() || currentUser?.email || 'Bilinmiyor';

  // Supabase jobs tablosuna kaydet.
  // createJob içinde supabase.auth.getUser() ile gerçek oturum doğrulanır;
  // giriş yoksa veya veritabanı hata verirse buradan hata fırlatılır (sahte başarı yok).
  const createdJob = await createJob({
    customer_name: customerName,
    phone: phone,
    address: orderData.customerAddress,
    product: 'Wallbox',
    model: model,
    quantity: Math.max(1, orderData.quantity || 1),
    service_type: orderData.deliveryMethod || 'Kargo ile Gönderilecek',
    status: 'Yeni Sipariş Geldi',
    email: orderData.email || (orderData.notes?.includes('@') ? orderData.notes : undefined),
    created_by: creatorDisplayName,
    created_by_name: creatorDisplayName,
  });

  // Yerel bildirim ("Yeni İş Geldi! 🔔" + Müşteri adı + Model)
  sendNewJobNotification(customerName, model);

  const adet = Math.max(1, orderData.quantity || 1);

  notifyApp({
    type: 'order',
    title: 'Yeni sipariş',
    body: `${customerName} • ${model} • ${adet} adet`,
    actor: creatorDisplayName,
  });

  const newOrder = mapSupabaseJobToOrder(createdJob);
  const cached = getCachedOrders();
  setCachedOrders([newOrder, ...cached]);

  // Push sonucunu arayüze taşı: başarısızsa gerçek hata gösterilecek.
  return { ...newOrder, pushResult: createdJob.push };
}

/**
 * Kullanıcı tarafından paylaşılan standart sipariş ekleme fonksiyonu:
 * createdBy: user.uid (Yetki kontrolü için)
 * createdByName: user.displayName || user.email (Ekranda gösterilecek isim)
 * createdAt: Sunucu saati (Cihaz saatinden bağımsız ISO timestamp)
 */
export async function siparisEkle(
  siparisVerisi: {
    customerName: string;
    customerPhone: string;
    customerAddress: string;
    model: string;
    quantity: number;
    deliveryDate: string;
    deliveryMethod: string;
    notes?: string;
    email?: string;
  },
  currentUser?: AppUser | null
): Promise<OrderRecord> {
  if (!currentUser) {
    throw new Error('Giriş yapılmamış');
  }
  return createOrderApi(siparisVerisi, currentUser);
}

// Update order status in Supabase (or set to 'İptal Edildi')
export async function updateOrderStatusApi(
  id: string, 
  status: OrderStatus,
  actor?: AppUser | null
): Promise<OrderRecord> {
  const numericId = id.startsWith('sb_') ? parseInt(id.replace('sb_', ''), 10) : null;

  if (!numericId || isNaN(numericId)) {
    // Sahte başarı yok: Supabase kaydı olmayan yerel kayıtlar güncellenemez.
    throw new Error('Bu sipariş bir Supabase kaydı değil; durumu güncellenemedi.');
  }

  const previous = getCachedOrders().find((o) => o.id === id);

  // Hata olursa (RLS reddi dahil) hata fırlatılır — sessiz fallback yok.
  const updatedJob = await updateJobStatus(numericId, status);
  const updatedOrder = mapSupabaseJobToOrder(updatedJob);

  notifyApp({
    type: 'order',
    title: 'Sipariş durumu',
    body: `${previous?.customerName || updatedOrder.customerName} • ${status}`,
    actor: actor?.fullName?.trim() || actor?.email,
  });

  const cached = getCachedOrders().map((o) => (o.id === id ? updatedOrder : o));
  setCachedOrders(cached);
  return updatedOrder;
}

// Delete permanently from Supabase
export async function deleteOrderApi(id: string): Promise<boolean> {
  const numericId = id.startsWith('sb_') ? parseInt(id.replace('sb_', ''), 10) : null;

  if (!numericId || isNaN(numericId)) {
    // Sahte başarı yok: Supabase kaydı olmayan yerel kayıtlar silinemez.
    throw new Error('Bu sipariş bir Supabase kaydı değil; silinemedi.');
  }

  // Hata olursa (RLS reddi dahil) hata fırlatılır — sessiz fallback yok.
  await deleteJob(numericId);
  const cached = getCachedOrders().filter((o) => o.id !== id);
  setCachedOrders(cached);
  return true;
}
