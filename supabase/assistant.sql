-- ═══════════════════════════════════════════════════════════════════════════
--  مساعد الاستوديو — سجل الاستخدام وحدّ الرسائل (2026-11-30)
--  Supabase ← SQL Editor ← New query ← الصق الملف ← Run. إعادة التشغيل آمنة.
--  الـEdge Function «assistant» تكتب صفًا لكل طلب إلى Claude (بتوكن صاحب الاستوديو نفسه، فلا تحتاج service_role)
--  وتعدّ صفوف round = 0 في آخر ساعة لتطبيق حدّ الرسائل (ASSISTANT_HOURLY_LIMIT، الافتراضي 60).
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.assistant_usage (
  id            bigserial primary key,
  at            timestamptz not null default now(),
  email         text not null,
  round         int  not null default 0,      -- 0 = رسالة جديدة من المالك، 1..8 = جولات الأدوات
  model         text,
  stop          text,                          -- end_turn | tool_use | max_tokens | refusal …
  ms            int,
  input_tokens  int not null default 0,
  output_tokens int not null default 0,
  cache_read    int not null default 0,
  cache_write   int not null default 0
);
create index if not exists assistant_usage_email_at on public.assistant_usage (email, round, at);

alter table public.assistant_usage enable row level security;
revoke all on public.assistant_usage from anon, authenticated;
grant select, insert on public.assistant_usage to authenticated;
grant usage on sequence public.assistant_usage_id_seq to authenticated;

drop policy if exists owner_read   on public.assistant_usage;
drop policy if exists owner_insert on public.assistant_usage;
create policy owner_read   on public.assistant_usage for select to authenticated
  using ((auth.jwt()->>'email') = 'ihasanshuaib@gmail.com');
create policy owner_insert on public.assistant_usage for insert to authenticated
  with check ((auth.jwt()->>'email') = 'ihasanshuaib@gmail.com' and email = (auth.jwt()->>'email'));
