import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { createRequire } from 'node:module';

// web-push CJS modülünü tip tanımı gerektirmeden yükler (Netlify Fonksiyonu ile aynı mantık).
const nodeRequire = createRequire(import.meta.url);
const webpush: any = nodeRequire('web-push');

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;

// ================= PUSH BİLDİRİM (OneSignal) YAPILANDIRMASI =================
// App ID herkese açıktır; REST API anahtarı GİZLİDİR ve SADECE burada
// (sunucu tarafında) kullanılır — istemciye asla gönderilmez.
const SUPABASE_URL =
  process.env.SUPABASE_URL ||
  process.env.VITE_SUPABASE_URL ||
  'https://atnwikbqwhosbsvmgpxg.supabase.co';
const SUPABASE_ANON_KEY =
  process.env.SUPABASE_ANON_KEY ||
  process.env.VITE_SUPABASE_ANON_KEY ||
  'sb_publishable_aTwB-2rV7fcJNccptOsB0g_P_qvtB6f';
// Yalnızca sunucu tarafında kullanılır; istemciye asla gönderilmez.
// Tanımlı değilse mevcut anon anahtarıyla çalışmaya devam eder.
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

// Kargo / sevkiyat uç noktaları için sunucu taraflı Supabase istemcisi.
const supabaseAdmin = createClient(
  SUPABASE_URL,
  SUPABASE_SERVICE_ROLE_KEY || SUPABASE_ANON_KEY,
  { auth: { persistSession: false, autoRefreshToken: false } }
);
const ONESIGNAL_APP_ID = process.env.ONESIGNAL_APP_ID || process.env.VITE_ONESIGNAL_APP_ID || '';
const ONESIGNAL_REST_API_KEY = process.env.ONESIGNAL_REST_API_KEY || '';
const APP_URL = process.env.APP_URL || `http://localhost:${PORT}`;
const DATA_DIR = path.join(__dirname, 'data');
const ORDERS_FILE = path.join(DATA_DIR, 'orders.json');
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const DELETED_USERS_FILE = path.join(DATA_DIR, 'deleted_users.json');
const DEVICE_PRICES_FILE = path.join(DATA_DIR, 'device_prices.json');

// Ensure data directory exists
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

function readDeletedUsers(): string[] {
  try {
    if (fs.existsSync(DELETED_USERS_FILE)) {
      return JSON.parse(fs.readFileSync(DELETED_USERS_FILE, 'utf-8'));
    }
  } catch (err) {
    console.error('Error reading deleted users:', err);
  }
  return [];
}

function addDeletedUser(email: string) {
  try {
    const list = readDeletedUsers();
    const clean = String(email).toLowerCase().trim();
    if (!list.includes(clean)) {
      list.push(clean);
      fs.writeFileSync(DELETED_USERS_FILE, JSON.stringify(list, null, 2), 'utf-8');
    }
  } catch (err) {
    console.error('Error saving deleted user:', err);
  }
}

// Initial default avatar presets
const DEFAULT_AVATARS = {
  manager: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=256&q=80',
  technician: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=256&q=80',
};

// Kalıcı Yönetici E-postaları:
// badralbadralmahmoud2003@gmail.com artık `montaj` rolünde; listeden çıkarıldı.
export const PERMANENT_MANAGERS = [
  'ewattmontaj@gmail.com'
];

/** Bu hesap artık hiçbir otomatik yönetici kontrolüne giremez. */
export const DEMOTED_TO_MONTAJ_EMAIL = 'badralbadralmahmoud2003@gmail.com';

export function isPermanentManager(email: string): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  if (normalized === DEMOTED_TO_MONTAJ_EMAIL) return false;
  return PERMANENT_MANAGERS.includes(normalized);
}

export function isDemotedToMontaj(email: string): boolean {
  if (!email) return false;
  return email.trim().toLowerCase() === DEMOTED_TO_MONTAJ_EMAIL;
}

// Initial seed users (legacy yerel mod). Supabase Auth birincil giriş yoludur;
// kodda sabit şifre tutulmaz, gerekirse ortamdan okunur.
const SEED_USER_PASSWORD = process.env.SEED_USER_PASSWORD || '';
const SEED_USERS = [
  {
    id: 'user_bedirhan',
    fullName: 'Bedirhan Muhammet',
    email: 'badralbadralmahmoud2003@gmail.com',
    password: SEED_USER_PASSWORD,
    role: 'montaj',
    avatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=256&q=80',
    approvalStatus: 'approved',
    theme: 'dark',
    isFounder: false,
    createdAt: new Date().toISOString(),
    approvedAt: new Date().toISOString(),
  },
  {
    id: 'user_ewattmontaj',
    fullName: 'EWatt Montaj',
    email: 'ewattmontaj@gmail.com',
    password: SEED_USER_PASSWORD,
    role: 'Yönetici',
    avatar: 'https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?auto=format&fit=crop&w=256&q=80',
    approvalStatus: 'approved',
    theme: 'dark',
    isFounder: true,
    createdAt: new Date().toISOString(),
    approvedAt: new Date().toISOString(),
  }
];

function readUsers(): any[] {
  try {
    const deleted = readDeletedUsers();
    if (!fs.existsSync(USERS_FILE)) {
      const initial = SEED_USERS.filter((u) => !deleted.includes(u.email.toLowerCase()));
      fs.writeFileSync(USERS_FILE, JSON.stringify(initial, null, 2), 'utf-8');
      return initial;
    }
    const raw = fs.readFileSync(USERS_FILE, 'utf-8');
    const parsed: any[] = JSON.parse(raw);
    const filtered = parsed.filter((u: any) => !deleted.includes((u.email || '').toLowerCase()));
    if (filtered.length !== parsed.length) {
      writeUsers(filtered);
    }
    return filtered;
  } catch (err) {
    console.error('Error reading users file:', err);
    return SEED_USERS;
  }
}

function writeUsers(users: any[]) {
  try {
    fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2), 'utf-8');
  } catch (err) {
    console.error('Error writing users file:', err);
  }
}

// Initial seed orders (Mock ve örnek veriler silindi, gerçek veriler kullanılır)
const SEED_ORDERS: any[] = [];

function readOrders(): any[] {
  try {
    if (!fs.existsSync(ORDERS_FILE)) {
      fs.writeFileSync(ORDERS_FILE, JSON.stringify(SEED_ORDERS, null, 2), 'utf-8');
      return SEED_ORDERS;
    }
    const raw = fs.readFileSync(ORDERS_FILE, 'utf-8');
    return JSON.parse(raw);
  } catch (err) {
    console.error('Error reading orders file:', err);
    return SEED_ORDERS;
  }
}

function writeOrders(orders: any[]) {
  try {
    fs.writeFileSync(ORDERS_FILE, JSON.stringify(orders, null, 2), 'utf-8');
  } catch (err) {
    console.error('Error writing orders file:', err);
  }
}

// Ensure files are seeded
readUsers();
readOrders();

app.use(express.json({ limit: '15mb' }));

// ================= AUTH & USER APIS =================

// Register
app.post('/api/auth/register', (req, res) => {
  const { fullName, email, password, role, avatar } = req.body;

  if (!fullName || !email || !password) {
    return res.status(400).json({ error: 'Ad Soyad, E-posta ve Şifre zorunludur.' });
  }

  const cleanEmail = String(email).trim().toLowerCase();

  const deletedUsers = readDeletedUsers();
  if (deletedUsers.includes(cleanEmail)) {
    return res.status(403).json({ error: 'Bu kullanıcı hesabı silinmiştir ve bir daha kayıt olamaz veya giriş yapamaz.' });
  }

  const users = readUsers();

  if (users.some((u) => u.email.toLowerCase() === cleanEmail)) {
    return res.status(400).json({ error: 'Bu e-posta adresiyle zaten kayıtlı bir hesap var.' });
  }

  // Kalıcı Yönetici Kuralı: yalnızca ewattmontaj@gmail.com doğrudan Yönetici olur.
  // badralbadralmahmoud2003@gmail.com artık montaj rolündedir; otomatik admin atanmaz.
  const isPermManager = isPermanentManager(cleanEmail);
  const isDemoted = isDemotedToMontaj(cleanEmail);
  const isFirstUser = users.length === 0 && !isDemoted;
  const isFounder = isPermManager || isFirstUser;
  const finalRole = isDemoted
    ? 'Montaj Ekibi'
    : isPermManager || isFirstUser
    ? 'Yönetici'
    : role || 'Montaj Ekibi';
  const approvalStatus = isDemoted || isPermManager || isFirstUser ? 'approved' : 'pending';

  const defaultAvatar = finalRole === 'Montaj Ekibi' ? DEFAULT_AVATARS.technician : DEFAULT_AVATARS.manager;

  const newUser = {
    id: `user_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    fullName: String(fullName).trim(),
    email: cleanEmail,
    password: String(password).trim(),
    role: finalRole,
    avatar: avatar || defaultAvatar,
    approvalStatus,
    theme: 'dark',
    isFounder,
    createdAt: new Date().toISOString(),
    approvedAt: (isPermManager || isFirstUser) ? new Date().toISOString() : undefined,
  };

  users.push(newUser);
  writeUsers(users);

  // Strip password in response
  const { password: _, ...userSafe } = newUser;

  if (approvalStatus === 'pending') {
    return res.status(201).json({
      status: 'pending',
      user: userSafe,
      message: 'KAYDIN ALINDI. YÖNETİCİ ONAYI BEKLENİYOR. Onaylanınca girebileceksin.',
    });
  }

  return res.status(201).json({
    status: 'approved',
    user: userSafe,
    message: 'Kayıt başarılı, yönetici olarak giriş yapıldı.',
  });
});

// Login
app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({ error: 'E-posta ve şifre gereklidir.' });
  }

  const cleanEmail = String(email).trim().toLowerCase();

  // Check if deleted
  const deletedUsers = readDeletedUsers();
  if (deletedUsers.includes(cleanEmail)) {
    return res.status(403).json({ error: 'Bu kullanıcı hesabı silinmiştir ve bir daha giriş yapamaz.' });
  }

  let users = readUsers();
  let user = users.find((u) => u.email.toLowerCase() === cleanEmail);

  // Otomatik Tanıma: Eğer kalıcı yönetici e-postası ise ve henüz yoksa veya onay bekliyorsa otomatik düzelt
  if (isPermanentManager(cleanEmail)) {
    if (!user) {
      const defaultName = cleanEmail.includes('badralbadralmahmoud') ? 'Bedirhan Muhammet' : 'EWatt Montaj';
      user = {
        id: `user_perm_${Date.now()}`,
        fullName: defaultName,
        email: cleanEmail,
        password: String(password).trim(),
        role: 'Yönetici',
        avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=256&q=80',
        approvalStatus: 'approved',
        isFounder: true,
        createdAt: new Date().toISOString(),
        approvedAt: new Date().toISOString(),
      };
      users.push(user);
      writeUsers(users);
    } else {
      // Güvence: Onay bekliyorsa veya rolü farklıysa anında Yönetici ve approved yap
      let needsSave = false;
      if (user.approvalStatus !== 'approved') {
        user.approvalStatus = 'approved';
        user.approvedAt = new Date().toISOString();
        needsSave = true;
      }
      if (user.role !== 'Yönetici' && user.role !== 'Müdür') {
        user.role = 'Yönetici';
        needsSave = true;
      }
      if (needsSave) writeUsers(users);
    }
  }

  if (!user) {
    return res.status(401).json({ error: 'E-posta veya şifre hatalı.' });
  }

  // Kalıcı yöneticiler ilk girişte kendi şifresini belirler; kodda varsayılan şifre yoktur.
  if (isPermanentManager(cleanEmail) && user.password !== String(password).trim()) {
    // Şifreyi kullanıcının girdiği şifre olarak güncelle
    user.password = String(password).trim();
    writeUsers(users);
  } else if (user.password !== String(password).trim()) {
    return res.status(401).json({ error: 'E-posta veya şifre hatalı.' });
  }

  // Eski kayıtlarda Yönetici/kurucu kalmış olsa bile bu hesap artık montajdır.
  if (isDemotedToMontaj(cleanEmail)) {
    let needsSave = false;
    if (user.role !== 'Montaj Ekibi' && user.role !== 'montaj') {
      user.role = 'Montaj Ekibi';
      needsSave = true;
    }
    if (user.isFounder !== false) {
      user.isFounder = false;
      needsSave = true;
    }
    if (user.approvalStatus !== 'approved') {
      user.approvalStatus = 'approved';
      user.approvedAt = new Date().toISOString();
      needsSave = true;
    }
    if (needsSave) writeUsers(users);
  }

  const { password: _, ...userSafe } = user;

  // Approval status check
  if (user.approvalStatus === 'pending') {
    return res.status(200).json({
      status: 'pending',
      user: userSafe,
      message: 'KAYDIN ALINDI. YÖNETİCİ ONAYI BEKLENİYOR. Onaylanınca girebileceksin.',
    });
  }

  if (user.approvalStatus === 'rejected') {
    return res.status(200).json({
      status: 'rejected',
      user: userSafe,
      message: 'Kaydın reddedildi. Lütfen yöneticinizle iletişime geçin.',
    });
  }

  return res.status(200).json({
    status: 'approved',
    user: userSafe,
    message: 'Giriş başarılı.',
  });
});

// ================= DAHİLİ API OTURUM / ONAY KAPISI =================
// Kayıt ve giriş dışındaki tüm /api uçları oturum + onaylı profil ister.
// For public client key retrieval GET /api/push is intentionally exempt.
function bearerToken(req: Request): string {
  const header = String(req.headers.authorization || '');
  return header.startsWith('Bearer ') ? header.slice(7).trim() : '';
}

async function requireApprovedApiUser(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const pathname = req.originalUrl.split('?')[0];
  if (req.method === 'GET' && pathname === '/api/push') {
    next();
    return;
  }

  const token = bearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Bu işlem için giriş yapmış ve onaylanmış bir hesap gereklidir.' });
    return;
  }

  try {
    const { data, error } = await supabaseAdmin.auth.getUser(token);
    if (error || !data?.user) {
      res.status(401).json({ error: 'Geçersiz oturum.' });
      return;
    }

    // Service role yoksa profili kullanıcı token'ıyla oku; RLS kendi satırını okumaya izin verir.
    const profileClient = SUPABASE_SERVICE_ROLE_KEY
      ? supabaseAdmin
      : createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
          global: { headers: { Authorization: `Bearer ${token}` } },
          auth: { persistSession: false, autoRefreshToken: false },
        });

    const { data: profile, error: profileError } = await profileClient
      .from('profiles')
      .select('approval_status')
      .eq('id', data.user.id)
      .maybeSingle();

    if (profileError || profile?.approval_status !== 'approved') {
      res.status(403).json({ error: 'Hesabınız yönetici onayı bekliyor veya erişim yetkiniz yok.' });
      return;
    }

    (req as Request & { approvedUser?: unknown }).approvedUser = data.user;
    next();
  } catch {
    res.status(401).json({ error: 'Oturum doğrulanamadı.' });
  }
}

app.use('/api', requireApprovedApiUser);

// Get user profile / live status check
app.get('/api/auth/user/:id', (req, res) => {
  const { id } = req.params;
  const users = readUsers();
  const user = users.find((u) => u.id === id);

  if (!user) {
    return res.status(404).json({ error: 'Kullanıcı bulunamadı.' });
  }

  const { password: _, ...userSafe } = user;
  res.json(userSafe);
});

// Update profile (Kullanıcı kendi e-postasını, adını, avatarını, şifresini veya temasını değiştirebilir)
app.patch('/api/auth/profile', (req, res) => {
  const { id, fullName, email, avatar, password, role, theme } = req.body;

  if (!id) {
    return res.status(400).json({ error: 'Kullanıcı ID gereklidir.' });
  }

  const users = readUsers();
  const index = users.findIndex((u) => u.id === id);

  if (index === -1) {
    return res.status(404).json({ error: 'Kullanıcı bulunamadı.' });
  }

  if (email) {
    const cleanEmail = String(email).trim().toLowerCase();
    const existing = users.find((u) => u.email.toLowerCase() === cleanEmail && u.id !== id);
    if (existing) {
      return res.status(400).json({ error: 'Bu e-posta adresi başka bir hesap tarafından kullanılıyor.' });
    }
    users[index].email = cleanEmail;
  }

  if (fullName) users[index].fullName = String(fullName).trim();
  if (avatar) users[index].avatar = avatar;
  if (role) users[index].role = role;
  if (password) users[index].password = String(password).trim();
  if (theme) users[index].theme = theme === 'light' ? 'light' : 'dark';
  users[index].updatedAt = new Date().toISOString();

  writeUsers(users);

  const { password: _, ...userSafe } = users[index];
  res.json(userSafe);
});

// Dedicated fast endpoint: Kişiye özel kalıcı tema seçimi ('light' | 'dark')
app.patch('/api/auth/theme', (req, res) => {
  const { id, theme } = req.body;

  if (!id || !theme) {
    return res.status(400).json({ error: 'Kullanıcı ID ve tema gereklidir.' });
  }

  const users = readUsers();
  const index = users.findIndex((u) => u.id === id);

  if (index === -1) {
    return res.status(404).json({ error: 'Kullanıcı bulunamadı.' });
  }

  users[index].theme = theme === 'light' ? 'light' : 'dark';
  users[index].updatedAt = new Date().toISOString();

  writeUsers(users);

  const { password: _, ...userSafe } = users[index];
  res.json(userSafe);
});

// Manager updates team member profile / email
app.patch('/api/users/:id', (req, res) => {
  const { id } = req.params;
  const { fullName, email, role } = req.body;

  const users = readUsers();
  const index = users.findIndex((u) => u.id === id);

  if (index === -1) {
    return res.status(404).json({ error: 'Kullanıcı bulunamadı.' });
  }

  if (email) {
    const cleanEmail = String(email).trim().toLowerCase();
    const existing = users.find((u) => u.email.toLowerCase() === cleanEmail && u.id !== id);
    if (existing) {
      return res.status(400).json({ error: 'Bu e-posta adresi zaten kullanılıyor.' });
    }
    users[index].email = cleanEmail;
  }

  if (fullName) users[index].fullName = String(fullName).trim();
  if (role) users[index].role = role;
  users[index].updatedAt = new Date().toISOString();

  writeUsers(users);
  const { password: _, ...safe } = users[index];
  res.json({ success: true, user: safe });
});

// List all users (for Manager / Onay Bekleyenler)
app.get('/api/users', (_req, res) => {
  const users = readUsers();
  const safeUsers = users.map(({ password: _, ...safe }) => safe);
  // Sort pending users to top
  safeUsers.sort((a, b) => {
    if (a.approvalStatus === 'pending' && b.approvalStatus !== 'pending') return -1;
    if (b.approvalStatus === 'pending' && a.approvalStatus !== 'pending') return 1;
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });
  res.json(safeUsers);
});

// Manager approves a pending user
app.post('/api/users/:id/approve', (req, res) => {
  const { id } = req.params;
  const { approverName } = req.body;
  const users = readUsers();
  const index = users.findIndex((u) => u.id === id);

  if (index === -1) {
    return res.status(404).json({ error: 'Kullanıcı bulunamadı.' });
  }

  users[index].approvalStatus = 'approved';
  users[index].approvedAt = new Date().toISOString();
  if (approverName) users[index].approvedBy = approverName;

  writeUsers(users);

  const { password: _, ...safe } = users[index];
  res.json({ success: true, user: safe });
});

// Manager rejects a pending user
app.post('/api/users/:id/reject', (req, res) => {
  const { id } = req.params;
  const users = readUsers();
  const index = users.findIndex((u) => u.id === id);

  if (index === -1) {
    return res.status(404).json({ error: 'Kullanıcı bulunamadı.' });
  }

  users[index].approvalStatus = 'rejected';
  writeUsers(users);

  const { password: _, ...safe } = users[index];
  res.json({ success: true, user: safe });
});

// Manager deletes a user
app.delete('/api/users/:id', (req, res) => {
  const { id } = req.params;
  let users = readUsers();
  const user = users.find((u) => u.id === id);

  if (user && user.email) {
    addDeletedUser(user.email);
  }

  users = users.filter((u) => u.id !== id);
  writeUsers(users);
  res.json({ success: true, id });
});

// ================= ORDERS API =================

// List Orders
app.get('/api/orders', (_req, res) => {
  const orders = readOrders();
  orders.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  res.json(orders);
});

// Create Order (Facebook-style with sender profile attribution)
app.post('/api/orders', (req, res) => {
  const {
    customerName,
    customerPhone,
    customerAddress,
    model,
    quantity,
    deliveryDate,
    deliveryMethod,
    notes,
    senderId,
    senderName,
    senderRole,
    senderAvatar,
  } = req.body;

  if (!customerName || !customerPhone || !model || !quantity) {
    return res.status(400).json({ error: 'Müşteri adı, telefon, model ve adet zorunludur.' });
  }

  const orders = readOrders();
  const randomSuffix = Math.floor(1000 + Math.random() * 9000);
  const newOrder = {
    id: `ord_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    orderNumber: `SIP-${randomSuffix}`,
    customerName: String(customerName).trim(),
    customerPhone: String(customerPhone).trim(),
    customerAddress: customerAddress ? String(customerAddress).trim() : '',
    model: String(model),
    quantity: Math.max(1, Number(quantity) || 1),
    deliveryDate: deliveryDate || new Date().toISOString().split('T')[0],
    deliveryMethod: deliveryMethod || 'Kargo ile Gönderilecek',
    notes: notes ? String(notes).trim() : '',
    status: 'Yeni Sipariş Geldi',
    senderRole: senderRole || 'Müdür',
    senderId: senderId || 'user_founder_ahmet',
    senderName: senderName || 'Ahmet Yılmaz',
    senderAvatar: senderAvatar || DEFAULT_AVATARS.manager,
    createdBy: req.body.createdBy || senderId || 'user_founder_ahmet',
    createdByName: req.body.createdByName || senderName || 'Ahmet Yılmaz',
    created_by: req.body.created_by || senderName || 'Ahmet Yılmaz',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  orders.unshift(newOrder);
  writeOrders(orders);

  res.status(201).json(newOrder);
});

// Update Order status / action details (kim hazırlamaya başladı, kim teslim etti)
app.patch('/api/orders/:id', (req, res) => {
  const { id } = req.params;
  const {
    status,
    notes,
    preparedById,
    preparedByName,
    preparedByRole,
    preparedByAvatar,
    preparedAt,
    deliveredById,
    deliveredByName,
    deliveredAt,
  } = req.body;

  const orders = readOrders();
  const index = orders.findIndex((o) => o.id === id);

  if (index === -1) {
    return res.status(404).json({ error: 'Sipariş bulunamadı.' });
  }

  if (status) orders[index].status = status;
  if (notes !== undefined) orders[index].notes = notes;
  if (preparedById) orders[index].preparedById = preparedById;
  if (preparedByName) orders[index].preparedByName = preparedByName;
  if (preparedByRole) orders[index].preparedByRole = preparedByRole;
  if (preparedByAvatar) orders[index].preparedByAvatar = preparedByAvatar;
  if (preparedAt) orders[index].preparedAt = preparedAt;
  if (deliveredById) orders[index].deliveredById = deliveredById;
  if (deliveredByName) orders[index].deliveredByName = deliveredByName;
  if (deliveredAt) orders[index].deliveredAt = deliveredAt;

  orders[index].updatedAt = new Date().toISOString();

  writeOrders(orders);
  res.json(orders[index]);
});

// Delete Order
app.delete('/api/orders/:id', (req, res) => {
  const { id } = req.params;
  let orders = readOrders();
  const initialLength = orders.length;
  orders = orders.filter((o) => o.id !== id);

  if (orders.length === initialLength) {
    return res.status(404).json({ error: 'Sipariş bulunamadı.' });
  }

  writeOrders(orders);
  res.json({ success: true, id });
});

// ================= DEVICE PRICES API =================
function readDevicePrices(): any[] {
  try {
    if (!fs.existsSync(DEVICE_PRICES_FILE)) {
      fs.writeFileSync(DEVICE_PRICES_FILE, JSON.stringify([], null, 2), 'utf-8');
      return [];
    }
    const raw = fs.readFileSync(DEVICE_PRICES_FILE, 'utf-8');
    return JSON.parse(raw);
  } catch (err) {
    console.error('Error reading device prices:', err);
    return [];
  }
}

function writeDevicePrices(items: any[]) {
  try {
    fs.writeFileSync(DEVICE_PRICES_FILE, JSON.stringify(items, null, 2), 'utf-8');
  } catch (err) {
    console.error('Error writing device prices:', err);
  }
}

// Get all device prices
app.get('/api/device_prices', (_req, res) => {
  const items = readDevicePrices();
  items.sort((a, b) => new Date(b.updatedAt || b.createdAt || 0).getTime() - new Date(a.updatedAt || a.createdAt || 0).getTime());
  res.json(items);
});

// Create new device price
app.post('/api/device_prices', (req, res) => {
  const {
    imageUrl,
    modelName,
    power,
    phaseType,
    socketType,
    retailPrice,
    retailPriceExclTax,
    retailTaxRate,
    dealerPrice,
    dealerPriceExclTax,
    dealerTaxRate,
    stockStatus,
    id: customId,
  } = req.body;

  if (!modelName) {
    return res.status(400).json({ error: 'Model adı zorunludur.' });
  }

  const items = readDevicePrices();
  const newItem = {
    id: customId || `dp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    imageUrl: imageUrl ? String(imageUrl).trim() : '',
    modelName: String(modelName).trim(),
    power: power || '22 kW',
    phaseType: phaseType || '3 Faz (Trifaze)',
    socketType: socketType || 'Tip-2 Soketli (Kablosuz)',
    retailPrice: Number(retailPrice) || 0,
    retailPriceExclTax: retailPriceExclTax !== undefined ? Number(retailPriceExclTax) : Math.round((Number(retailPrice) || 0) / (1 + (Number(retailTaxRate) || 20) / 100)),
    retailTaxRate: retailTaxRate !== undefined ? Number(retailTaxRate) : 20,
    dealerPrice: Number(dealerPrice) || 0,
    dealerPriceExclTax: dealerPriceExclTax !== undefined ? Number(dealerPriceExclTax) : Math.round((Number(dealerPrice) || 0) / (1 + (Number(dealerTaxRate) || 20) / 100)),
    dealerTaxRate: dealerTaxRate !== undefined ? Number(dealerTaxRate) : 20,
    stockStatus: stockStatus || 'Var',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  items.unshift(newItem);
  writeDevicePrices(items);
  res.status(201).json(newItem);
});

// Update device price
app.patch('/api/device_prices/:id', (req, res) => {
  const { id } = req.params;
  const updates = req.body;

  const items = readDevicePrices();
  const index = items.findIndex((i) => i.id === id);

  if (index === -1) {
    return res.status(404).json({ error: 'Cihaz fiyat kaydı bulunamadı.' });
  }

  if (updates.imageUrl !== undefined) items[index].imageUrl = String(updates.imageUrl).trim();
  if (updates.modelName !== undefined) items[index].modelName = String(updates.modelName).trim();
  if (updates.power !== undefined) items[index].power = updates.power;
  if (updates.phaseType !== undefined) items[index].phaseType = updates.phaseType;
  if (updates.socketType !== undefined) items[index].socketType = updates.socketType;
  if (updates.retailPrice !== undefined) items[index].retailPrice = Number(updates.retailPrice);
  if (updates.retailPriceExclTax !== undefined) items[index].retailPriceExclTax = Number(updates.retailPriceExclTax);
  if (updates.retailTaxRate !== undefined) items[index].retailTaxRate = Number(updates.retailTaxRate);
  if (updates.dealerPrice !== undefined) items[index].dealerPrice = Number(updates.dealerPrice);
  if (updates.dealerPriceExclTax !== undefined) items[index].dealerPriceExclTax = Number(updates.dealerPriceExclTax);
  if (updates.dealerTaxRate !== undefined) items[index].dealerTaxRate = Number(updates.dealerTaxRate);
  if (updates.stockStatus !== undefined) items[index].stockStatus = updates.stockStatus;
  items[index].updatedAt = new Date().toISOString();

  writeDevicePrices(items);
  res.json(items[index]);
});

// Delete device price
app.delete('/api/device_prices/:id', (req, res) => {
  const { id } = req.params;
  let items = readDevicePrices();
  const initialLen = items.length;
  items = items.filter((i) => i.id !== id);

  if (items.length === initialLen) {
    return res.status(404).json({ error: 'Cihaz bulunamadı.' });
  }

  writeDevicePrices(items);
  res.json({ success: true, id });
});

// ================= WEB PUSH API (VAPID, yerel geliştirme) =================
// Netlify üzerinde aynı işi netlify/functions/push.mjs görür.
// Özel anahtar yalnızca sunucuda tutulur; istemciye yalnızca açık anahtar verilir.
const VAPID_PUBLIC_KEY = process.env.VAPID_PUBLIC_KEY || '';
const VAPID_PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY || '';
if (VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY) {
  webpush.setVapidDetails('mailto:ewatt@localhost', VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
}

app.get('/api/push', (_req, res) => {
  res.json({ publicKey: VAPID_PUBLIC_KEY });
});

app.post('/api/push', async (req, res) => {
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) {
    return res.json({ ok: true, skipped: true, reason: 'VAPID anahtarları tanımlı değil.' });
  }

  const title = String(req.body?.title || 'EWatt').slice(0, 120);
  const body = String(req.body?.body || '').slice(0, 300);
  const message = JSON.stringify({ title, body, url: '/' });

  // Abonelik okuma/silme service_role varsa onunla, yoksa onaylı kullanıcı
  // token'ıyla yapılır. Anon, RLS nedeniyle kayıt göremez.
  const pushDataClient = SUPABASE_SERVICE_ROLE_KEY
    ? supabaseAdmin
    : createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        global: { headers: { Authorization: `Bearer ${bearerToken(req)}` } },
        auth: { persistSession: false, autoRefreshToken: false },
      });

  // Abonelikler sunucuda tutulur; istemci yalnızca bildirim isteği gönderir.
  let rows: Array<{ id: string; endpoint: string; p256dh: string; auth: string }> = [];
  try {
    const { data, error } = await pushDataClient
      .from('push_subscriptions')
      .select('id, endpoint, p256dh, auth');
    if (error) throw error;
    rows = (data || []) as typeof rows;
  } catch (err) {
    // Hata mesajında endpoint/anahtar geçebileceği için yalnızca kod loglanır.
    console.error('Push abonelikleri okunamadı:', (err as any)?.code || 'bilinmeyen hata');
    return res.json({ ok: true, skipped: true, reason: 'Abonelik tablosu okunamadı.' });
  }

  if (rows.length === 0) {
    return res.json({ ok: true, skipped: true, reason: 'Kayıtlı abonelik yok.' });
  }

  const deadIds: string[] = [];
  let sent = 0;
  let failed = 0;

  for (const row of rows) {
    if (!row.endpoint || !row.p256dh || !row.auth) continue;
    try {
      await webpush.sendNotification(
        { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
        message,
        { TTL: 3600 }
      );
      sent += 1;
    } catch (err: any) {
      failed += 1;
      if (err?.statusCode === 410 || err?.statusCode === 404) deadIds.push(row.id);
      console.error('Web Push gönderim hatası:', err?.statusCode || err?.name || 'bilinmeyen hata');
    }
  }

  if (deadIds.length) {
    try {
      const { error } = await pushDataClient
        .from('push_subscriptions')
        .delete()
        .in('id', deadIds);
      if (error) console.error('Ölü push abonelikleri silinemedi:', error.code || 'bilinmeyen hata');
    } catch (err) {
      console.error('Ölü push abonelikleri silinemedi:', (err as any)?.code || 'bilinmeyen hata');
    }
  }

  return res.json({ ok: true, sent, failed, removed: deadIds.length });
});

// ================= PUSH BİLDİRİM API (OneSignal) =================
// Yeni sipariş eklendiğinde istemci buraya gelir; bildirimi sunucu gönderir.
// Güvenlik: 1) Supabase oturum tokenı doğrulanır, 2) REST anahtarı istemciye
// hiçbir zaman verilmez.
app.post('/api/notify', async (req, res) => {
  // 1) İstek giriş yapmış bir kullanıcıdan mı geliyor? (Supabase JWT doğrulaması)
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    return res.status(401).json({ error: 'Yetkisiz: oturum tokenı gerekli.' });
  }
  try {
    const verifyRes = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` },
    });
    if (!verifyRes.ok) {
      return res.status(401).json({ error: 'Geçersiz veya süresi dolmuş oturum.' });
    }
  } catch (err) {
    console.error('Push: oturum doğrulanamadı:', err);
    return res.status(502).json({ error: 'Oturum doğrulanamadı.' });
  }

  // 2) OneSignal yapılandırılmış mı?
  if (!ONESIGNAL_APP_ID || !ONESIGNAL_REST_API_KEY) {
    return res.status(503).json({
      error:
        'OneSignal yapılandırılmamış. .env dosyasına VITE_ONESIGNAL_APP_ID ve ONESIGNAL_REST_API_KEY ekleyin.',
    });
  }

  // 3) İçeriği doğrula / sınırla
  const title = String(req.body?.title || 'Yeni Cihaz Geldi! 🔧').slice(0, 120);
  const message = String(req.body?.message || '').trim().slice(0, 300);
  if (!message) {
    return res.status(400).json({ error: 'message alanı zorunludur.' });
  }

  // Siparişi oluşturan kullanıcı: bildirimin ikinci hedefi.
  const creatorId = String(req.body?.creatorId || '').trim().slice(0, 100);

  // Bildirime tıklanınca açılacak adres: sadece http(s) kabul edilir.
  const requestedUrl = String(req.body?.url || '').trim();
  const targetUrl = /^https?:\/\//i.test(requestedUrl) ? requestedUrl : APP_URL;

  // 4) OneSignal REST API ile "admin" rolündeki cihazlara VEYA siparişi
  //    oluşturan kişinin cihazına gönder (etiketler istemcide yazılır).
  const filters: Array<Record<string, string>> = [
    { field: 'tag', key: 'ewatt_role', relation: '=', value: 'admin' },
  ];
  if (creatorId) {
    filters.push({ operator: 'OR' });
    filters.push({ field: 'tag', key: 'ewatt_user_id', relation: '=', value: creatorId });
  }

  try {
    const osRes = await fetch('https://api.onesignal.com/notifications', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Key ${ONESIGNAL_REST_API_KEY}`,
      },
      body: JSON.stringify({
        app_id: ONESIGNAL_APP_ID,
        filters,
        headings: { en: title, tr: title },
        contents: { en: message, tr: message },
        // Android/iOS yerel SDK'lar için ses; web'de işletim sistemi
        // varsayılan bildirim sesini çalar.
        android_sound: 'default',
        ios_sound: 'default',
        priority: 10,
        ttl: 3600,
        url: targetUrl,
      }),
    });
    const osData = await osRes.json().catch(() => null);
    if (!osRes.ok) {
      console.error('OneSignal gönderim hatası:', osData);
      return res
        .status(502)
        .json({ error: 'OneSignal gönderim hatası.', detail: osData?.errors || osData });
    }
    if (Array.isArray(osData?.errors) && osData.errors.length > 0) {
      return res.status(502).json({ error: String(osData.errors[0]), detail: osData.errors });
    }
    const recipients = typeof osData?.recipients === 'number' ? osData.recipients : undefined;
    if (recipients === 0) {
      return res.status(502).json({
        error:
          'Bildirim gönderildi ancak hiç abone cihaz bulunamadı. Telefon/bilgisayarda "Bildirimlere İzin Ver" denmeli.',
        recipients: 0,
      });
    }
    return res.json({ ok: true, id: osData?.id ?? null, recipients });
  } catch (err) {
    console.error('Push isteği başarısız:', err);
    return res.status(502).json({ error: 'OneSignal isteği başarısız.' });
  }
});

// ================= KARGO / SEVKİYAT APIS =================
const SHIPPING_DB_READY = 'ready';
const SHIPPING_DB_IN_TRANSIT = 'kargoda';
const SHIPPING_DB_DELIVERED = 'delivered';

/** Eski kayıtlarda durum Türkçe de saklanabildiği için iki biçim de kabul edilir. */
const SHIPPING_READY_VALUES = new Set([SHIPPING_DB_READY, 'teslime hazır']);
const SHIPPING_IN_TRANSIT_VALUES = new Set([SHIPPING_DB_IN_TRANSIT, 'kargoda']);

function normalizeDeviceStatus(raw: unknown): string {
  return String(raw ?? '').trim().toLowerCase();
}

/** Migration henüz çalıştırılmadıysa yeni kolonların eksik olduğunu anlar. */
function isMissingShippingColumn(error: any): boolean {
  const message = String(error?.message || '');
  return (
    error?.code === '42703' ||
    /shipping_carrier|tracking_number|shipped_at|received_at/i.test(message)
  );
}

/**
 * Yeni (İngilizce) kolonlara yazar; kolonlar yoksa eski (Türkçe) kolonlarla
 * geriye dönük uyumlu şekilde tekrar dener.
 */
async function updateDeviceWithLegacyFallback(
  deviceId: string,
  fullUpdates: Record<string, unknown>,
  legacyUpdates: Record<string, unknown>
): Promise<void> {
  let { error } = await supabaseAdmin.from('devices').update(fullUpdates).eq('id', deviceId);

  if (error && isMissingShippingColumn(error)) {
    console.warn('Shipping columns missing; legacy columns are used:', error.message);
    const retry = await supabaseAdmin.from('devices').update(legacyUpdates).eq('id', deviceId);
    error = retry.error;
  }

  if (error) throw error;
}

// ---- Durum değişikliği işlem geçmişi (audit_logs) ----
type ShippingActor = { email: string; name: string };

const SYSTEM_ACTOR: ShippingActor = { email: 'sistem', name: 'Sistem' };

function resolveActor(body: any, fallback: ShippingActor): ShippingActor {
  const email = String(body?.actorEmail ?? body?.actor_email ?? '').trim();
  const name = String(body?.actorName ?? body?.actor_name ?? '').trim();
  return {
    email: email || fallback.email,
    name: name || email || fallback.name,
  };
}

/**
 * Durum değişikliğini mevcut işlem geçmişi (audit_logs) yapısına yazar.
 * Log yazımı başarısız olsa bile asıl işlem geri alınmaz.
 */
async function logDeviceStatusChange(
  deviceId: string,
  oldData: Record<string, unknown>,
  newData: Record<string, unknown>,
  actor: ShippingActor
): Promise<void> {
  try {
    const { error } = await supabaseAdmin.from('audit_logs').insert({
      table_name: 'devices',
      record_id: String(deviceId),
      action: 'update',
      actor_email: actor.email,
      actor_name: actor.name,
      old_data: oldData,
      new_data: newData,
    });
    if (error) console.warn('Audit log yazılamadı:', error.message);
  } catch (err) {
    console.warn('Audit log yazılamadı:', err);
  }
}

// ---- Süreye bağlı otomatik teslim (opsiyonel) ----
// AUTO_DELIVER_AFTER_DAYS boş veya 0 ise özellik KAPALIDIR.
// UYARI: Bu işlem bir kargo takip doğrulaması DEĞİLDİR. Kargo firmasından
// teslim bilgisi sorgulanmaz; yalnızca kargoya veriliş tarihi belirtilen gün
// sayısından eskiyse operasyonel kolaylık için durum "Teslim Edildi" yapılır.
const AUTO_DELIVER_AFTER_DAYS = Number(process.env.AUTO_DELIVER_AFTER_DAYS || 0);
const AUTO_DELIVER_INTERVAL_MS = 60 * 60 * 1000; // saatte bir

function isAutoDeliverEnabled(): boolean {
  return Number.isFinite(AUTO_DELIVER_AFTER_DAYS) && AUTO_DELIVER_AFTER_DAYS > 0;
}

async function runAutoDeliverSweep(): Promise<void> {
  if (!isAutoDeliverEnabled()) return;

  const cutoffMs = Date.now() - AUTO_DELIVER_AFTER_DAYS * 24 * 60 * 60 * 1000;
  const inTransitValues = [SHIPPING_DB_IN_TRANSIT, 'Kargoda'];

  // shipped_at yoksa (eski kayıtlar) kargo tarihi yerine created_at kullanılır.
  const first = await supabaseAdmin
    .from('devices')
    .select('id, durum, takip_no, shipped_at, created_at')
    .in('durum', inTransitValues)
    .limit(1000);

  let rows: any[] | null = first.data;
  let error: any = first.error;

  if (error && isMissingShippingColumn(error)) {
    const retry = await supabaseAdmin
      .from('devices')
      .select('id, durum, takip_no, created_at')
      .in('durum', inTransitValues)
      .limit(1000);
    rows = retry.data;
    error = retry.error;
  }

  if (error) {
    console.warn('Otomatik teslim sorgusu başarısız:', error.message);
    return;
  }

  const devices = rows ?? [];
  if (devices.length === 0) return;

  let deliveredCount = 0;
  for (const device of devices) {
    const shippedRaw = device.shipped_at || null;
    const basisRaw = shippedRaw || device.created_at || null;
    if (!basisRaw) continue;

    const basisMs = new Date(basisRaw).getTime();
    if (!Number.isFinite(basisMs) || basisMs > cutoffMs) continue;

    const receivedAt = new Date().toISOString();
    try {
      await updateDeviceWithLegacyFallback(
        device.id,
        {
          durum: SHIPPING_DB_DELIVERED,
          received_at: receivedAt,
          teslim_tarihi: receivedAt,
        },
        {
          durum: SHIPPING_DB_DELIVERED,
          teslim_tarihi: receivedAt,
        }
      );

      await logDeviceStatusChange(
        device.id,
        { durum: device.durum, shipped_at: shippedRaw },
        {
          durum: SHIPPING_DB_DELIVERED,
          received_at: receivedAt,
          note: 'Otomatik teslim (süre doldu)',
        },
        { email: 'sistem', name: 'Sistem (otomatik)' }
      );
      deliveredCount += 1;
    } catch (err: any) {
      console.warn(`Otomatik teslim başarısız (${device.id}):`, err?.message || err);
    }
  }

  if (deliveredCount > 0) {
    console.log(`Otomatik teslim: ${deliveredCount} cihaz "Teslim Edildi" yapıldı.`);
  }
}

// Teslime Hazır -> Kargoda
app.post('/api/shipping/mark-shipped', async (req, res) => {
  const deviceId = String(req.body?.deviceId ?? req.body?.device_id ?? '').trim();
  const carrier = String(req.body?.carrier ?? req.body?.shipping_carrier ?? '').trim();
  const trackingNumber = String(
    req.body?.trackingNumber ?? req.body?.tracking_number ?? ''
  ).trim();

  if (!deviceId) {
    return res.status(400).json({ error: 'Cihaz kimliği (deviceId) zorunludur.' });
  }
  if (!carrier) {
    return res.status(400).json({ error: 'Lütfen kargo firmasını seçiniz.' });
  }
  if (!trackingNumber) {
    return res.status(400).json({ error: 'Lütfen kargo takip numarasını giriniz.' });
  }

  try {
    const { data: device, error: readError } = await supabaseAdmin
      .from('devices')
      .select('id, durum, takip_no')
      .eq('id', deviceId)
      .maybeSingle();

    if (readError) throw readError;
    if (!device) {
      return res.status(404).json({ error: 'Cihaz kaydı bulunamadı.' });
    }

    if (!SHIPPING_READY_VALUES.has(normalizeDeviceStatus(device.durum))) {
      return res.status(409).json({
        error:
          'Cihaz "Kargoda" durumuna yalnızca "Teslime Hazır" aşamasındayken geçirilebilir.',
      });
    }

    const shippedAt = new Date().toISOString();

    await updateDeviceWithLegacyFallback(
      deviceId,
      {
        durum: SHIPPING_DB_IN_TRANSIT,
        shipping_carrier: carrier,
        tracking_number: trackingNumber,
        shipped_at: shippedAt,
        received_at: null,
        kargo_firmasi: carrier,
        kargo_takip_no: trackingNumber,
        teslim_tarihi: null,
      },
      {
        durum: SHIPPING_DB_IN_TRANSIT,
        kargo_firmasi: carrier,
        kargo_takip_no: trackingNumber,
        teslim_tarihi: null,
      }
    );

    await logDeviceStatusChange(
      deviceId,
      { durum: device.durum },
      {
        durum: SHIPPING_DB_IN_TRANSIT,
        shipping_carrier: carrier,
        tracking_number: trackingNumber,
        shipped_at: shippedAt,
      },
      resolveActor(req.body, SYSTEM_ACTOR)
    );

    return res.json({
      ok: true,
      status: 'Kargoda',
      carrier,
      trackingNumber,
      shippedAt,
    });
  } catch (err: any) {
    console.error('markShipped error:', err);
    return res.status(500).json({ error: 'Kargo bilgisi kaydedilemedi. Lütfen tekrar deneyin.' });
  }
});

// Kargoda -> Teslim Edildi
app.post('/api/shipping/mark-received', async (req, res) => {
  const deviceId = String(req.body?.deviceId ?? req.body?.device_id ?? '').trim();

  if (!deviceId) {
    return res.status(400).json({ error: 'Cihaz kimliği (deviceId) zorunludur.' });
  }

  try {
    const { data: device, error: readError } = await supabaseAdmin
      .from('devices')
      .select('id, durum, takip_no')
      .eq('id', deviceId)
      .maybeSingle();

    if (readError) throw readError;
    if (!device) {
      return res.status(404).json({ error: 'Cihaz kaydı bulunamadı.' });
    }

    if (!SHIPPING_IN_TRANSIT_VALUES.has(normalizeDeviceStatus(device.durum))) {
      return res.status(409).json({
        error:
          'Cihaz "Teslim Edildi" durumuna yalnızca "Kargoda" aşamasındayken geçirilebilir.',
      });
    }

    const receivedAt = new Date().toISOString();
    const deliveredDate = receivedAt.split('T')[0];

    await updateDeviceWithLegacyFallback(
      deviceId,
      {
        durum: SHIPPING_DB_DELIVERED,
        received_at: receivedAt,
        teslim_tarihi: receivedAt,
      },
      {
        durum: SHIPPING_DB_DELIVERED,
        teslim_tarihi: receivedAt,
      }
    );

    await logDeviceStatusChange(
      deviceId,
      { durum: device.durum },
      {
        durum: SHIPPING_DB_DELIVERED,
        received_at: receivedAt,
        note: 'Müşteri teslim onayı',
      },
      resolveActor(req.body, { email: 'musteri', name: 'Müşteri (teslim onayı)' })
    );

    return res.json({ ok: true, status: 'Teslim Edildi', receivedAt, deliveredDate });
  } catch (err: any) {
    console.error('markReceived error:', err);
    return res.status(500).json({ error: 'Teslim durumu kaydedilemedi. Lütfen tekrar deneyin.' });
  }
});

// ================= VITE OR STATIC SERVING =================
async function startServer() {
  const isProduction = process.env.NODE_ENV === 'production';

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });

    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  // Opsiyonel süreye bağlı otomatik teslim: YALNIZCA sunucuda çalışır.
  // Client'tan tetiklenemez; kargo takip doğrulaması değildir.
  if (isAutoDeliverEnabled()) {
    console.log(
      `Otomatik teslim aktif: ${AUTO_DELIVER_AFTER_DAYS} gün sonra, saatlik kontrol. ` +
        '(Kargo takip doğrulaması değildir.)'
    );
    setTimeout(() => {
      void runAutoDeliverSweep();
    }, 15_000);
    setInterval(() => {
      void runAutoDeliverSweep();
    }, AUTO_DELIVER_INTERVAL_MS);
  } else {
    console.log('Otomatik teslim kapalı (AUTO_DELIVER_AFTER_DAYS boş).');
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`EWatt full-stack server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
