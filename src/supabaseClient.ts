import { createClient } from '@supabase/supabase-js';
import { playNotificationSound, type PushResult } from './notifications';
import { bildirimGonder } from '../utils/bildirim';
import { logAction } from './lib/access';
import { EWATT_LOGO_SRC } from './lib/brand';

// Zil sesi artık tek dosyada (notifications.ts) tanımlı.
// Eski importlar bozulmasın diye buradan yeniden dışa aktarılıyor.
export { playNotificationSound };

/**
 * Tek doğru Supabase bağlantı bilgisi.
 *
 * Netlify ortam değişkenlerinde maskeli (`****`) veya sonunda `/` olan
 * değerler girişi kırıyordu ("Failed to fetch" / "Invalid path specified
 * in request URL"). Bu yüzden ortam değişkeni okunmaz; tek bir doğru adres
 * kullanılır. Adresin sonunda `/`, başında/sonunda boşluk veya tırnak yoktur.
 */
// Bu iki değer herkese açıktır (publishable/anon). Yine de ortam değişkeni
// önceliklidir; service_role veya herhangi bir gizli anahtar ASLA buraya girmez.
const ENV_SUPABASE_URL = String(import.meta.env.VITE_SUPABASE_URL || '').trim();
const ENV_SUPABASE_ANON_KEY = String(import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

export const SUPABASE_URL = ENV_SUPABASE_URL || 'https://atnwikbqwhosbsvmgpxg.supabase.co';
export const SUPABASE_ANON_KEY = ENV_SUPABASE_ANON_KEY || 'sb_publishable_aTwB-2rV7fcJNccptOsB0g_P_qvtB6f';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

export interface SupabaseJob {
  id: number;
  customer_name: string | null;
  phone: string | null;
  address: string | null;
  product: string | null;
  model: string | null;
  quantity?: number | null;
  service_type: string | null;
  status: string | null;
  email: string | null;
  created_by?: string | null;
  created_by_id?: string | null;
  created_by_name?: string | null;
  owner_id?: string | null;
  created_at?: string;
}

// Request mobile and desktop notification permissions
export async function requestNotificationPermission(): Promise<boolean> {
  if (!('Notification' in window)) return false;
  try {
    if (Notification.permission === 'granted') return true;
    if (Notification.permission !== 'denied') {
      const perm = await Notification.requestPermission();
      return perm === 'granted';
    }
  } catch (err) {
    console.warn('Notification permission error:', err);
  }
  return false;
}

// Send local device notification ("Yeni İş Geldi! 🔔" + Müşteri adı + Model)
export function sendNewJobNotification(customerName: string, model?: string | null) {
  const modelText = model ? ` • Model: ${model}` : '';
  const title = 'Yeni İş Geldi! 🔔';
  const body = `${customerName || 'Yeni Müşteri'}${modelText}`;

  try {
    if ('Notification' in window && Notification.permission === 'granted') {
      new Notification(title, {
        body,
        icon: EWATT_LOGO_SRC,
        badge: EWATT_LOGO_SRC,
        tag: 'new-job-' + Date.now(),
      });
    }
  } catch (err) {
    console.warn('Native notification error:', err);
  }

  // Also play chime
  playNotificationSound();
}

// Fetch all jobs from Supabase
export async function fetchJobs(): Promise<SupabaseJob[]> {
  const { data, error } = await supabase
    .from('jobs')
    .select('*')
    .order('id', { ascending: false });

  if (error) {
    console.error('Supabase fetchJobs error:', error);
    throw error;
  }
  return data || [];
}

// Insert new job to Supabase
export async function createJob(job: {
  customer_name: string;
  phone: string;
  address?: string;
  product?: string;
  model?: string;
  quantity?: number;
  service_type?: string;
  status?: string;
  email?: string;
  created_by?: string;
  created_by_id?: string;
  created_by_name?: string;
}): Promise<SupabaseJob & { push?: PushResult }> {
  // 1) Giriş yapan kullanıcıyı Supabase Auth'tan doğrula (güvenilir kaynak).
  //    Uygulamanın localStorage'ındaki kullanıcı bilgisi değil, gerçek oturum esas alınır.
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError) {
    console.error('Supabase oturum doğrulama hatası:', authError);
    throw new Error('Oturum doğrulanamadı. Lütfen tekrar giriş yapın.');
  }
  if (!authData?.user) {
    throw new Error('Giriş yapılmamış: sipariş eklemek için önce giriş yapmalısınız.');
  }
  const uid = authData.user.id;
  const creatorDisplayName = (job.created_by_name || job.created_by || authData.user.email || 'Bilinmiyor').trim();

  // 2) owner_id RLS sahiplik kontrolünde kullanılır; mutlaka gerçek auth uid olmalıdır.
  //    created_by_id / created_by_name arayüzde "ekleyen kişi" olarak gösterilir.
  const payload: any = {
    customer_name: job.customer_name.trim(),
    phone: job.phone.trim(),
    address: job.address?.trim() || null,
    product: job.product?.trim() || 'Wallbox',
    model: job.model?.trim() || null,
    quantity: typeof job.quantity === 'number' && job.quantity > 0 ? job.quantity : 1,
    service_type: job.service_type || 'Montaj',
    status: job.status || 'Yeni Sipariş Geldi',
    email: job.email?.trim() || null,
    owner_id: uid,
    created_by_id: uid,
    created_by_name: creatorDisplayName,
    created_by: creatorDisplayName,
  };

  const { data, error } = await supabase
    .from('jobs')
    .insert([payload])
    .select()
    .single();

  if (error) {
    console.error('Supabase createJob error:', error);
    throw error;
  }

  await logAction('create', 'jobs', String((data as SupabaseJob).id), null, data as Record<string, unknown>);

  // Yeni sipariş bildirimi tek kanaldan gönderilir: ordersService.ts içindeki
  // notifyApp çağrısı → Web Push. OneSignal çağrıları (bildirimGonder / sendTeamPush)
  // yalnızca sipariş akışında kaldırıldı; diğer olaylar etkilenmez.
  return data as SupabaseJob;
}

// Update job status
export async function updateJobStatus(id: number, status: string): Promise<SupabaseJob> {
  const { data: oldJob } = await supabase
    .from('jobs')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  const { data, error } = await supabase
    .from('jobs')
    .update({ status })
    .eq('id', id)
    .select()
    .maybeSingle();

  if (error) {
    console.error('Supabase updateJobStatus error:', error);
    throw error;
  }
  // RLS sahibi değilse güncelleme sessizce 0 satır etkiler — sahte başarı engellenir.
  if (!data) {
    throw new Error('Bu siparişi güncelleme yetkiniz yok. Sadece siparişi ekleyen kişi güncelleyebilir.');
  }
  await logAction('update', 'jobs', String(id), oldJob as Record<string, unknown> | null, data as Record<string, unknown>);
  return data;
}

// Update job details (including editable email, model, etc.)
export async function updateJob(
  id: number,
  updates: Partial<Omit<SupabaseJob, 'id' | 'created_at'>>
): Promise<SupabaseJob> {
  const { data: oldJob } = await supabase
    .from('jobs')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  const { data, error } = await supabase
    .from('jobs')
    .update(updates)
    .eq('id', id)
    .select()
    .single();

  if (error) {
    console.error('Supabase updateJob error:', error);
    throw error;
  }
  await logAction('update', 'jobs', String(id), oldJob as Record<string, unknown> | null, data as Record<string, unknown>);
  return data;
}

// Status mappings between UI and Supabase database constraints
export const STATUS_MAP_TO_DB: Record<string, string> = {
  'Teslim Alındı': 'received',
  'Bakılıyor': 'in_repair',
  'Test Ediliyor': 'testing',
  'Teslime Hazır': 'ready',
  'Kargoda': 'kargoda',
  'Teslim Edildi': 'delivered',
};

export const STATUS_MAP_FROM_DB: Record<string, string> = {
  received: 'Teslim Alındı',
  in_repair: 'Bakılıyor',
  testing: 'Test Ediliyor',
  ready: 'Teslime Hazır',
  kargoda: 'Kargoda',
  delivered: 'Teslim Edildi',
  'Teslim Alındı': 'Teslim Alındı',
  'Bakılıyor': 'Bakılıyor',
  'Test Ediliyor': 'Test Ediliyor',
  'Teslime Hazır': 'Teslime Hazır',
  'Kargoda': 'Kargoda',
  'Teslim Edildi': 'Teslim Edildi',
};

// Fetch all devices joined with customers from Supabase
export async function fetchDevicesSupabase(): Promise<any[]> {
  const { data, error } = await supabase
    .from('devices')
    .select('*, customers(*)')
    .order('created_at', { ascending: false });

  if (error) {
    console.error('Supabase fetchDevices error:', error);
    throw error;
  }
  return data || [];
}

// Create customer and device in Supabase
export async function createDeviceSupabase(record: {
  trackingCode: string;
  fullName: string;
  phone: string;
  /** Müşteri e-postası; customers.email kolonu varsa kaydedilir. */
  email?: string;
  device: string;
  brandModel?: string;
  /** Yeni Cihaz Kaydı'nda okutulan EWA- seri numarası. */
  seriNo?: string;
  complaint: string;
  replacedParts?: string;
  technician?: string;
  warrantyStatus: string;
  status: string;
  deliveredDate?: string;
  cargoCompany?: string;
  cargoTrackingNo?: string;
  createdBy?: string;
  createdByName?: string;
  created_by?: string;
}): Promise<any> {
  const creator = (record.createdByName || record.created_by || record.createdBy || '').trim();

  // 1. Create Customer
  const custPayload: any = {
    ad_soyad: record.fullName.trim(),
    telefon: record.phone.trim(),
    adres: '',
  };
  if (record.email?.trim()) {
    custPayload.email = record.email.trim();
  }
  if (creator) {
    custPayload.created_by = creator;
  }

  let { data: cust, error: cErr } = await supabase
    .from('customers')
    .insert([custPayload])
    .select()
    .single();

  if (cErr && custPayload.created_by) {
    delete custPayload.created_by;
    const retryCust = await supabase.from('customers').insert([custPayload]).select().single();
    if (!retryCust.error) {
      cust = retryCust.data;
      cErr = null;
    }
  }

  // customers.email kolonu henüz eklenmediyse kayıt yine de oluşsun.
  if (cErr && custPayload.email) {
    console.warn('customers.email kolonu bulunamadı; e-posta atlanarak kaydediliyor. supabase/customers_email_setup.sql çalıştırın.');
    delete custPayload.email;
    const retryCust = await supabase.from('customers').insert([custPayload]).select().single();
    if (!retryCust.error) {
      cust = retryCust.data;
      cErr = null;
    }
  }

  if (cErr) {
    console.error('Supabase insert customer error:', cErr);
    throw cErr;
  }

  // 2. Create Device
  const dbStatus = STATUS_MAP_TO_DB[record.status] || 'received';
  const devPayload: any = {
    customer_id: cust.id,
    takip_no: record.trackingCode,
    cihaz_adi: record.device?.trim() || 'EWatt Şarj Cihazı',
    marka_model: record.brandModel?.trim() || null,
    seri_no: record.seriNo?.trim() || null,
    ariza: record.complaint?.trim() || '',
    yapilan_islem: record.replacedParts?.trim() || null,
    technician: record.technician?.trim() || null,
    durum: dbStatus,
    garanti_durumu: record.warrantyStatus || 'Garanti Kapsamında',
    teslim_tarihi: record.deliveredDate || null,
    kargo_firmasi: record.cargoCompany?.trim() || null,
    kargo_takip_no: record.cargoTrackingNo?.trim() || null,
  };
  if (creator) {
    devPayload.created_by = creator;
  }

  let { data: dev, error: dErr } = await supabase
    .from('devices')
    .insert([devPayload])
    .select('*, customers(*)')
    .single();

  if (dErr && devPayload.created_by) {
    delete devPayload.created_by;
    const retryDev = await supabase.from('devices').insert([devPayload]).select('*, customers(*)').single();
    if (!retryDev.error) {
      dev = retryDev.data;
      dErr = null;
    }
  }

  // `teknisyen` kolonu henüz eklenmediyse (migration çalıştırılmadıysa) kayıt bozulmasın:
  // kolon olmadan bir kez daha denenir, teknisyen alanı atlanır.
  if (dErr && devPayload.technician) {
    console.warn('technician kolonu bulunamadı; teknisyen alanı atlanarak kaydediliyor. supabase/technician_migration.sql çalıştırın.');
    delete devPayload.technician;
    const retryDevNoTech = await supabase.from('devices').insert([devPayload]).select('*, customers(*)').single();
    if (!retryDevNoTech.error) {
      dev = retryDevNoTech.data;
      dErr = null;
    }
  }

  // `seri_no` kolonu yoksa kayıt yine de oluşsun; servis sicili eski kayıtlarda
  // metin aramasıyla bulunmaya devam eder.
  if (dErr && devPayload.seri_no) {
    console.warn('devices.seri_no kolonu bulunamadı; seri numarası atlanarak kaydediliyor. supabase/devices_seri_no_setup.sql çalıştırın.');
    delete devPayload.seri_no;
    const retryDevNoSerial = await supabase.from('devices').insert([devPayload]).select('*, customers(*)').single();
    if (!retryDevNoSerial.error) {
      dev = retryDevNoSerial.data;
      dErr = null;
    }
  }

  if (dErr) {
    console.error('Supabase insert device error:', dErr);
    throw dErr;
  }

  await bildirimGonder("teknik_servis", `${record.fullName} - ${record.brandModel || record.device}`);

  await logAction('create', 'devices', String(dev.id), null, dev as Record<string, unknown>);

  return dev;
}

// Update device and customer in Supabase
export async function updateDeviceSupabase(
  deviceId: string,
  record: {
    fullName: string;
    phone: string;
    /** Müşteri e-postası; customers.email kolonu varsa güncellenir. */
    email?: string;
    device: string;
    brandModel?: string;
    /** Yeni Cihaz Kaydı'nda okutulan EWA- seri numarası. */
    seriNo?: string;
    complaint: string;
    replacedParts?: string;
    technician?: string;
    warrantyStatus: string;
    status: string;
    deliveredDate?: string;
    cargoCompany?: string;
    cargoTrackingNo?: string;
  }
): Promise<any> {
  const dbStatus = STATUS_MAP_TO_DB[record.status] || 'received';

  const { data: oldDev } = await supabase
    .from('devices')
    .select('*, customers(*)')
    .eq('id', deviceId)
    .maybeSingle();

  // 1. Update Device
  const devUpdates: any = {
    cihaz_adi: record.device?.trim() || 'EWatt Şarj Cihazı',
    marka_model: record.brandModel?.trim() || null,
    seri_no: record.seriNo?.trim() || null,
    ariza: record.complaint?.trim() || '',
    yapilan_islem: record.replacedParts?.trim() || null,
    technician: record.technician?.trim() || null,
    durum: dbStatus,
    garanti_durumu: record.warrantyStatus || 'Garanti Kapsamında',
    teslim_tarihi: record.deliveredDate || null,
    kargo_firmasi: record.cargoCompany?.trim() || null,
    kargo_takip_no: record.cargoTrackingNo?.trim() || null,
  };

  let { data: dev, error: dErr } = await supabase
    .from('devices')
    .update(devUpdates)
    .eq('id', deviceId)
    .select('*, customers(*)')
    .single();

  // `teknisyen` kolonu yoksa güncelleme tamamen başarısız olmasın.
  if (dErr && devUpdates.technician) {
    console.warn('technician kolonu bulunamadı; teknisyen alanı atlanarak güncelleniyor. supabase/technician_migration.sql çalıştırın.');
    delete devUpdates.technician;
    const retryUpdate = await supabase
      .from('devices')
      .update(devUpdates)
      .eq('id', deviceId)
      .select('*, customers(*)')
      .single();
    if (!retryUpdate.error) {
      dev = retryUpdate.data;
      dErr = null;
    }
  }

  // `seri_no` kolonu yoksa diğer servis bilgileri yine güncellensin.
  if (dErr && devUpdates.seri_no) {
    console.warn('devices.seri_no kolonu bulunamadı; seri numarası atlanarak güncelleniyor. supabase/devices_seri_no_setup.sql çalıştırın.');
    delete devUpdates.seri_no;
    const retryUpdateNoSerial = await supabase
      .from('devices')
      .update(devUpdates)
      .eq('id', deviceId)
      .select('*, customers(*)')
      .single();
    if (!retryUpdateNoSerial.error) {
      dev = retryUpdateNoSerial.data;
      dErr = null;
    }
  }

  if (dErr) {
    console.error('Supabase update device error:', dErr);
    throw dErr;
  }

  // 2. Update Customer if customer_id exists
  if (dev.customer_id) {
    const custUpdates: any = {
      ad_soyad: record.fullName.trim(),
      telefon: record.phone.trim(),
    };
    if (record.email !== undefined) {
      custUpdates.email = record.email.trim() || null;
    }

    const { error: cErr } = await supabase
      .from('customers')
      .update(custUpdates)
      .eq('id', dev.customer_id);

    // Eski şemada email kolonu yoksa diğer müşteri bilgileri yine güncellensin.
    if (cErr && custUpdates.email !== undefined) {
      console.warn('customers.email kolonu bulunamadı; e-posta güncellenemedi. supabase/customers_email_setup.sql çalıştırın.', cErr);
      delete custUpdates.email;
      const retryCust = await supabase
        .from('customers')
        .update(custUpdates)
        .eq('id', dev.customer_id);
      if (retryCust.error) console.warn('Supabase update customer warning:', retryCust.error);
    } else if (cErr) {
      console.warn('Supabase update customer warning:', cErr);
    }
  }

  // Müşteri güncellemesinden SONRA oku: audit "Yeni Veri" güncel müşteri bilgisini gösterir.
  const { data: updatedDev } = await supabase
    .from('devices')
    .select('*, customers(*)')
    .eq('id', deviceId)
    .maybeSingle();

  await logAction(
    'update',
    'devices',
    String(deviceId),
    oldDev as Record<string, unknown> | null,
    (updatedDev ?? dev) as Record<string, unknown>
  );

  return dev;
}

// Update device status in Supabase
export async function updateDeviceStatusSupabase(
  deviceId: string,
  newStatus: string,
  deliveredDate?: string
): Promise<void> {
  const dbStatus = STATUS_MAP_TO_DB[newStatus] || 'received';
  const updates: Record<string, any> = { durum: dbStatus };
  if (deliveredDate !== undefined) {
    updates.teslim_tarihi = deliveredDate || null;
  }
  // "Kargoda" aşamasında teslim tarihi boş kalmalıdır.
  if (dbStatus === 'kargoda') {
    updates.teslim_tarihi = null;
  }

  const { data: oldDev } = await supabase
    .from('devices')
    .select('*, customers(*)')
    .eq('id', deviceId)
    .maybeSingle();

  const { error } = await supabase
    .from('devices')
    .update(updates)
    .eq('id', deviceId);

  if (error) {
    console.error('Supabase updateDeviceStatus error:', error);
    throw error;
  }

  const { data: newDev } = await supabase
    .from('devices')
    .select('*, customers(*)')
    .eq('id', deviceId)
    .maybeSingle();

  await logAction('update', 'devices', String(deviceId), oldDev as Record<string, unknown> | null, newDev as Record<string, unknown> | null);
}

/**
 * "Kargoya Ver" akışı: kargo firması + takip no ile birlikte durumu
 * "Kargoda" yapar. Teslim tarihi bu aşamada boş bırakılır.
 * Kargo bilgileri zorunludur; eksikse hata fırlatır.
 */
export async function shipDeviceSupabase(
  deviceId: string,
  cargoCompany: string,
  cargoTrackingNo: string
): Promise<void> {
  const company = (cargoCompany || '').trim();
  const trackingNo = (cargoTrackingNo || '').trim();

  if (!company || !trackingNo) {
    throw new Error('Kargo firması ve takip numarası zorunludur.');
  }

  const updates: Record<string, any> = {
    durum: 'kargoda',
    shipping_carrier: company,
    tracking_number: trackingNo,
    shipped_at: new Date().toISOString(),
    received_at: null,
    kargo_firmasi: company,
    kargo_takip_no: trackingNo,
    teslim_tarihi: null,
  };

  const legacyUpdates: Record<string, any> = {
    durum: 'kargoda',
    kargo_firmasi: company,
    kargo_takip_no: trackingNo,
    teslim_tarihi: null,
  };

  const { data: oldDev } = await supabase
    .from('devices')
    .select('*, customers(*)')
    .eq('id', deviceId)
    .maybeSingle();

  let { error } = await supabase
    .from('devices')
    .update(updates)
    .eq('id', deviceId);

  // Migration henüz çalıştırılmadıysa yeni kolonlar yoktur; eski kolonlarla devam et.
  if (error && (error.code === '42703' || /shipping_carrier|tracking_number|shipped_at|received_at/i.test(error.message || ''))) {
    const retry = await supabase
      .from('devices')
      .update(legacyUpdates)
      .eq('id', deviceId);
    error = retry.error;
  }

  if (error) {
    console.error('Supabase shipDevice error:', error);
    throw error;
  }

  const { data: newDev } = await supabase
    .from('devices')
    .select('*, customers(*)')
    .eq('id', deviceId)
    .maybeSingle();

  await logAction('update', 'devices', String(deviceId), oldDev as Record<string, unknown> | null, newDev as Record<string, unknown> | null);
}
export async function deleteDeviceSupabase(deviceId: string): Promise<boolean> {
  // First get device to know customer_id
  const { data: dev } = await supabase
    .from('devices')
    .select('*')
    .eq('id', deviceId)
    .single();

  const { error: dErr } = await supabase
    .from('devices')
    .delete()
    .eq('id', deviceId);

  if (dErr) {
    console.error('Supabase delete device error:', dErr);
    throw dErr;
  }

  await logAction('delete', 'devices', String(deviceId), dev as Record<string, unknown> | null, null);

  if (dev && dev.customer_id) {
    await supabase.from('customers').delete().eq('id', dev.customer_id);
  }

  return true;
}

// Delete job permanently from Supabase
export async function deleteJob(id: number): Promise<boolean> {
  const { data, error } = await supabase
    .from('jobs')
    .delete()
    .eq('id', id)
    .select();

  if (error) {
    console.error('Supabase deleteJob error:', error);
    throw error;
  }
  // RLS sahibi değilse silme sessizce 0 satır etkiler — sahte başarı engellenir.
  if (!data || data.length === 0) {
    throw new Error('Bu siparişi silme yetkiniz yok. Sadece siparişi ekleyen kişi silebilir.');
  }
  await logAction('delete', 'jobs', String(id), data[0] as Record<string, unknown>, null);
  return true;
}
