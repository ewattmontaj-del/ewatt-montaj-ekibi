// ============================================================
// TEK DOSYA: src/lib/access.ts
// Ne yapar?
// 1. E-posta kontrolü YOK - giren herkes admin
// 2. Kim ne yaptıysa hepsini kaydeder
// 3. İşlem Geçmişi sayfası için veri çeker
// ============================================================
import { supabase } from "../supabaseClient";
import { formatDateTimeTR } from "../utils/dateFormat";

// ---------- 1. YETKİ ----------
export type UserRole = "admin";

export function getCurrentUserRole(): UserRole {
  return "admin";
}

export function canDoEverything(): boolean {
  return true;
}

// ---------- 2. DENETİM (AUDIT) ----------
export type AuditAction = "create" | "update" | "delete" | "approve" | "reject";

export interface AuditLog {
  id: string;
  table_name: string;
  record_id: string;
  action: AuditAction;
  actor_email: string;
  actor_name: string;
  old_data: Record<string, unknown> | null;
  new_data: Record<string, unknown> | null;
  created_at: string;
}

export interface TrackedRecord {
  created_by_email?: string | null;
  created_by_name?: string | null;
  updated_by_email?: string | null;
  updated_by_name?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
}

export async function getActor() {
  const { data: { user } } = await supabase.auth.getUser();
  return {
    email: user?.email ?? "bilinmiyor",
    name: user?.user_metadata?.full_name ?? user?.email ?? "bilinmiyor",
  };
}

export async function logAction(
  action: AuditAction,
  table_name: string,
  record_id: string,
  old_data: Record<string, unknown> | null,
  new_data: Record<string, unknown> | null
) {
  try {
    const actor = await getActor();
    await supabase.from("audit_logs").insert({
      table_name,
      record_id: String(record_id),
      action,
      actor_email: actor.email,
      actor_name: actor.name,
      old_data,
      new_data,
    });
  } catch (err) {
    console.warn("Audit log yazılamadı:", err);
  }
}

// Kayıt eklerken kullan: await createWithAudit("customers", yeniKayit)
// Kayıt silerken kullan: await deleteWithAudit("customers", kayit)
export async function createWithAudit(table: string, data: Record<string, unknown>) {
  const actor = await getActor();
  const payload = { ...data, created_by_email: actor.email, created_by_name: actor.name, updated_by_email: actor.email, updated_by_name: actor.name };
  const { data: created, error } = await supabase.from(table).insert(payload).select().single();
  if (!error && created) await logAction("create", table, created.id, null, created);
  return { data: created, error };
}

export async function updateWithAudit(table: string, id: string, oldData: Record<string, unknown>, newData: Record<string, unknown>) {
  const actor = await getActor();
  const payload = { ...newData, updated_by_email: actor.email, updated_by_name: actor.name, updated_at: new Date().toISOString() };
  const { data: updated, error } = await supabase.from(table).update(payload).eq("id", id).select().single();
  if (!error && updated) await logAction("update", table, id, oldData, updated);
  return { data: updated, error };
}

export async function deleteWithAudit(table: string, record: { id: string } & Record<string, unknown>) {
  const { error } = await supabase.from(table).delete().eq("id", record.id);
  if (!error) await logAction("delete", table, record.id, record, null);
  return { error };
}

export async function getAuditLogs(): Promise<AuditLog[]> {
  const { data } = await supabase.from("audit_logs").select("*").order("created_at", { ascending: false }).limit(200);
  return (data ?? []) as AuditLog[];
}

// ---------- 3. ARAYÜZ YARDIMCISI ----------
export function whoDidIt(item: TrackedRecord): string {
  const created = item.created_by_name ? `${item.created_by_name} (${item.created_by_email})` : "Bilinmiyor";
  const createdDate = item.created_at ? formatDateTimeTR(item.created_at, "") : "";
  const updated = item.updated_by_name ? ` | Son düzenleyen: ${item.updated_by_name} - ${item.updated_at ? formatDateTimeTR(item.updated_at, "") : ""}` : "";
  return `Ekleyen: ${created} - ${createdDate}${updated}`;
}

/*
---------- 4. SUPABASE SQL (Bunu Supabase SQL Editor'e yapıştır) ----------
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  table_name text not null,
  record_id text not null,
  action text not null,
  actor_email text not null,
  actor_name text not null,
  old_data jsonb,
  new_data jsonb,
  created_at timestamptz default now()
);
alter table public.audit_logs enable row level security;
create policy "Herkes okuyabilir" on public.audit_logs for select using (true);
create policy "Herkes yazabilir" on public.audit_logs for insert with check (true);
*/
