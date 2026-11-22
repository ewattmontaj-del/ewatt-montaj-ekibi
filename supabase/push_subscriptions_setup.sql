create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  user_email text,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null
);

alter table public.push_subscriptions enable row level security;

drop policy if exists "push_subscriptions_anon_all" on public.push_subscriptions;
create policy "push_subscriptions_anon_all" on public.push_subscriptions
  for all to anon, authenticated using (true) with check (true);

notify pgrst, 'reload schema';
