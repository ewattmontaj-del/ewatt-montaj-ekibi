#!/usr/bin/env node
/**
 * ============================================================================
 * EWATT — data/users.json KULLANICILARINI SUPABASE AUTH'A TAŞIMA SCRIPT'İ
 * ============================================================================
 *
 * NE YAPAR?
 *   1. data/users.json içindeki kullanıcıları okur.
 *   2. Her biri için Supabase Auth'ta kullanıcı oluşturur (service_role yetkisiyle).
 *      - Şifre: users.json'daki eski şifreler çok zayıf olduğundan ("123"),
 *        her kullanıcıya GÜÇLÜ GEÇİCİ ŞİFRE üretilir (Supabase min. 6 karakter ister).
 *      - E-posta doğrulaması istemez (email_confirm: true).
 *   3. "profiles" tablosuna rol / onay / kurucu bilgilerini yazar.
 *   4. Üretilen geçici şifreleri ekrana yazar ve scripts/migration_passwords.txt
 *      dosyasına kaydeder. Kullanıcılara ilettikten sonra DOSYAYI SİLİN.
 *
 * ÖN KOŞULLAR:
 *   1) npm install çalıştırılmış olmalı.
 *   2) supabase_rls_setup.sql Supabase SQL Editor'de ÇALIŞTIRILMIŞ olmalı
 *      (profiles tablosunu ve tetikleyicileri o dosya oluşturur).
 *   3) SUPABASE_SERVICE_ROLE_KEY ayarlı olmalı:
 *      Dashboard > Project Settings > API Keys > service_role (secret)
 *
 * KULLANIM (Windows PowerShell):
 *      $env:SUPABASE_SERVICE_ROLE_KEY="servis-anahtariniz"
 *      node scripts/migrate_users_to_supabase.mjs
 *
 * KULLANIM (CMD):
 *      set SUPABASE_SERVICE_ROLE_KEY=servis-anahtariniz
 *      node scripts/migrate_users_to_supabase.mjs
 *
 *      (İsterseniz proje kökünde .env dosyasına SUPABASE_SERVICE_ROLE_KEY=... yazabilirsiniz.)
 *
 * NOT: Script tekrar çalıştırılabilir (idempotent); Auth'ta zaten var olan
 *      e-postalar atlanır, mevcut şifreleri değiştirilmez.
 * ============================================================================
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import 'dotenv/config';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const SUPABASE_URL =
  process.env.SUPABASE_URL ||
  process.env.VITE_SUPABASE_URL ||
  'https://atnwikbqwhosbsvmgpxg.supabase.co';
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SERVICE_KEY) {
  console.error('❌ HATA: SUPABASE_SERVICE_ROLE_KEY bulunamadı.');
  console.error('   Supabase Dashboard > Project Settings > API Keys > service_role anahtarını kopyalayın.');
  console.error('   PowerShell örneği:  $env:SUPABASE_SERVICE_ROLE_KEY="..."; node scripts/migrate_users_to_supabase.mjs');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

// Güçlü, okunabilir geçici şifre üret: "Ewatt-XXXXXXXXXX!" (>6 karakter, harf+rakam+sembol)
function generateTempPassword() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = crypto.randomBytes(12);
  let body = '';
  for (const b of bytes) body += alphabet[b % alphabet.length];
  return `Ewatt-${body}!`;
}

// users.json'daki kullanıcıları oku
const USERS_FILE = path.join(ROOT, 'data', 'users.json');
if (!fs.existsSync(USERS_FILE)) {
  console.error(`❌ HATA: ${USERS_FILE} bulunamadı.`);
  process.exit(1);
}
const usersToMigrate = JSON.parse(fs.readFileSync(USERS_FILE, 'utf-8'));
if (!Array.isArray(usersToMigrate) || usersToMigrate.length === 0) {
  console.error('❌ HATA: data/users.json boş veya geçersiz.');
  process.exit(1);
}

// Auth'ta zaten var olan kullanıcıları listele (sayfalama ile)
async function listExistingUsers() {
  const existing = new Map();
  let page = 1;
  const perPage = 100;
  for (;;) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage });
    if (error) {
      console.error('❌ HATA: Auth kullanıcıları listelenemedi:', error.message);
      process.exit(1);
    }
    const pageUsers = data?.users || [];
    for (const u of pageUsers) {
      existing.set((u.email || '').toLowerCase(), u);
    }
    if (pageUsers.length < perPage || page > 100) break;
    page += 1;
  }
  return existing;
}

async function main() {
  console.log('━'.repeat(70));
  console.log('EWATT Kullanıcı Taşıma — Supabase Auth');
  console.log(`Proje: ${SUPABASE_URL}`);
  console.log(`Taşınacak kullanıcı sayısı: ${usersToMigrate.length}`);
  console.log('━'.repeat(70));

  // profiles tablosunun varlığını kontrol et (net hata mesajı için)
  const { error: probeError } = await supabase.from('profiles').select('id').limit(1);
  if (probeError) {
    console.error('❌ HATA: "profiles" tablosuna erişilemedi:', probeError.message);
    console.error('   Önce supabase_rls_setup.sql dosyasını Supabase SQL Editor\'de çalıştırın.');
    process.exit(1);
  }

  const existing = await listExistingUsers();
  const results = [];

  for (const u of usersToMigrate) {
    const email = String(u.email || '').trim().toLowerCase();
    const fullName = String(u.fullName || '').trim() || email;
    const role = ['Müdür', 'Yönetici', 'Montaj Ekibi'].includes(u.role) ? u.role : 'Montaj Ekibi';
    const avatar = u.avatar || null;
    const approvalStatus = ['approved', 'pending', 'rejected'].includes(u.approvalStatus)
      ? u.approvalStatus
      : 'approved';
    const isFounder = !!u.isFounder;
    const theme = u.theme === 'light' ? 'light' : 'dark';

    if (!email || !email.includes('@')) {
      console.warn(`⚠ ATLANDI: Geçersiz e-posta: "${u.email}"`);
      continue;
    }

    // 1) Zaten Auth'ta var mı? (idempotent)
    if (existing.has(email)) {
      const found = existing.get(email);
      console.log(`⏭ ATLANDI (zaten var): ${email} → uid: ${found.id}`);
      // Profil satırı eksikse tamamla
      const { data: prof } = await supabase.from('profiles').select('id').eq('id', found.id).maybeSingle();
      if (!prof) {
        const { error: upErr } = await supabase.from('profiles').upsert({
          id: found.id,
          email,
          full_name: fullName,
          role,
          avatar,
          approval_status: approvalStatus,
          is_founder: isFounder,
          theme,
          approved_at: approvalStatus === 'approved' ? new Date().toISOString() : null,
        });
        if (upErr) {
          console.error(`❌ Profil satırı eklenemedi (${email}): ${upErr.message}`);
          process.exit(1);
        }
        console.log(`   ↳ Eksik profil satırı oluşturuldu.`);
      }
      results.push({ email, uid: found.id, fullName, password: '(mevcut kullanıcı — şifre değiştirilmedi)' });
      continue;
    }

    // 2) Yeni kullanıcıyı oluştur + geçici şifre üret
    const tempPassword = generateTempPassword();
    const { data: created, error: createError } = await supabase.auth.admin.createUser({
      email,
      password: tempPassword,
      email_confirm: true, // e-posta doğrulaması isteme
      user_metadata: { full_name: fullName, role, avatar },
    });
    if (createError) {
      console.error(`❌ HATA: ${email} oluşturulamadı: ${createError.message}`);
      process.exit(1);
    }
    const uid = created.user.id;

    // 3) profiles satırını yaz (on_auth_user_sync tetikleyicisi pending satır açar,
    //    burada onay / rol / kurucu bilgileriyle kesin değeri yazarız)
    const { error: upsertError } = await supabase.from('profiles').upsert({
      id: uid,
      email,
      full_name: fullName,
      role,
      avatar,
      approval_status: approvalStatus,
      is_founder: isFounder,
      theme,
      approved_at: approvalStatus === 'approved' ? new Date().toISOString() : null,
    });
    if (upsertError) {
      console.error(`❌ HATA: ${email} için profiles satırı yazılamadı: ${upsertError.message}`);
      process.exit(1);
    }

    console.log(`✅ TAŞINDI: ${email} → uid: ${uid} (${role}${isFounder ? ', Kurucu' : ''})`);
    results.push({ email, uid, fullName, password: tempPassword });
  }

  // 4) Özet + şifre dosyası
  console.log('━'.repeat(70));
  console.log('TAŞIMA TAMAMLANDI. Geçici şifreler:');
  console.log('━'.repeat(70));
  for (const r of results) {
    console.log(`  ${r.email}\t→\t${r.password}`);
  }
  console.log('━'.repeat(70));

  const outPath = path.join(ROOT, 'scripts', 'migration_passwords.txt');
  const lines = [
    'EWATT — Supabase Auth geçici şifreleri',
    'Kullanıcılara güvenli kanaldan iletin, sonra BU DOSYAYI SİLİN.',
    '='.repeat(60),
    ...results.map((r) => `${r.email}\t${r.password}\t(uid: ${r.uid})`),
  ];
  fs.writeFileSync(outPath, lines.join('\n'), 'utf-8');
  console.log(`💾 Şifreler kaydedildi: ${outPath}`);
  console.log('⚠  Bu dosyayı kullanıcılara ilettikten sonra mutlaka silin.');
  console.log('ℹ  Kullanıcılar şifrelerini Profile > Yeni Şifre alanından veya');
  console.log('   Supabase "Şifremi Unuttum" akışıyla değiştirebilir.');
}

main().catch((err) => {
  console.error('❌ BEKLENMEYEN HATA:', err);
  process.exit(1);
});
