-- ═══════════════════════════════════════════════════════════════════════════
--  تشديد الأمان — شعيب استوديو (2026-11-30)
--  Supabase ← SQL Editor ← New query ← الصق الملف ← Run. إعادة التشغيل آمنة.
--  يُشغَّل بعد: bookings.sql, app_state.sql, staff.sql, staff_accounts.sql
--  مدد الجلسة هنا (30 دقيقة بلا نشاط، 8 ساعات حدًا أقصى) يجب أن تطابق auth-timeout.js
-- ═══════════════════════════════════════════════════════════════════════════

-- ── 0) إعدادات مدد جلسة الموظف (المكان الوحيد في السيرفر) ──
create or replace function public.ss_staff_idle() returns interval language sql immutable as $$ select interval '30 minutes' $$;
create or replace function public.ss_staff_max()  returns interval language sql immutable as $$ select interval '8 hours' $$;

-- ── 1) بيانات البزنس والحجوزات: للمالك فقط (تأكيد — كانت مفتوحة لأي مستخدم مسجّل في app_state.sql / bookings.sql الأصليين) ──
drop policy if exists "owner reads state"   on public.app_state;
drop policy if exists "owner inserts state" on public.app_state;
drop policy if exists "owner updates state" on public.app_state;
create policy "owner reads state"   on public.app_state for select to authenticated using ((auth.jwt()->>'email') = 'ihasanshuaib@gmail.com');
create policy "owner inserts state" on public.app_state for insert to authenticated with check ((auth.jwt()->>'email') = 'ihasanshuaib@gmail.com');
create policy "owner updates state" on public.app_state for update to authenticated
  using ((auth.jwt()->>'email') = 'ihasanshuaib@gmail.com') with check ((auth.jwt()->>'email') = 'ihasanshuaib@gmail.com');

drop policy if exists "owner reads bookings"   on public.bookings;
drop policy if exists "owner updates bookings" on public.bookings;
create policy "owner reads bookings"   on public.bookings for select to authenticated using ((auth.jwt()->>'email') = 'ihasanshuaib@gmail.com');
create policy "owner updates bookings" on public.bookings for update to authenticated
  using ((auth.jwt()->>'email') = 'ihasanshuaib@gmail.com') with check ((auth.jwt()->>'email') = 'ihasanshuaib@gmail.com');

-- ── 2) جدول التصوير: كان مقروءًا لأي مستخدم مسجّل (ومع التسجيل المفتوح = أي شخص). الآن: المالك + حساب الموظفين القديم فقط.
--      (حسابات الموظفين الجديدة تقرأه عبر الدالة staff_sched بالرمز، لا مباشرة)
drop policy if exists "signed-in users read schedule" on public.staff_schedule;
drop policy if exists "owner or staff read schedule"  on public.staff_schedule;
create policy "owner or staff read schedule" on public.staff_schedule for select to authenticated
  using ((auth.jwt()->>'email') in ('ihasanshuaib@gmail.com', 'staff@shuaib-studio.com'));

-- ── 3) سجل الأمان: محاولات الدخول، القفل، الخروج، انتهاء الجلسات (بدون كلمات سر أو رموز) — يقرؤه المالك فقط ──
create table if not exists public.auth_log (
  id     bigserial primary key,
  at     timestamptz not null default now(),
  who    text,
  event  text not null,   -- login_ok | login_fail | locked | ip_limited | logout | expired | booking_limited
  ip     text
);
alter table public.auth_log enable row level security;
revoke all on public.auth_log from anon, authenticated;
drop policy if exists owner_read on public.auth_log;
create policy owner_read on public.auth_log for select to authenticated using ((auth.jwt()->>'email') = 'ihasanshuaib@gmail.com');
grant select on public.auth_log to authenticated;
create index if not exists auth_log_ip_at on public.auth_log (ip, event, at);

-- عنوان IP للطلب (Cloudflare أمام Supabase يضع cf-connecting-ip ولا يمكن تزويره من المتصفح)
create or replace function public.ss_req_ip() returns text language plpgsql stable as $$
declare h json;
begin
  begin h := current_setting('request.headers', true)::json; exception when others then return null; end;
  return nullif(trim(coalesce(h->>'cf-connecting-ip', split_part(coalesce(h->>'x-forwarded-for', ''), ',', 1))), '');
end $$;

-- ── 4) الحجوزات من صفحة الحجز: حد للإغراق (5 لكل IP كل 15 دقيقة، و60 للكل في الساعة) ──
alter table public.bookings add column if not exists ip text;
create index if not exists bookings_ip_at on public.bookings (ip, created_at);
create index if not exists bookings_at    on public.bookings (created_at);
create or replace function public.bookings_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.ip := ss_req_ip();
  if new.ip is not null and (select count(*) from bookings where ip = new.ip and created_at > now() - interval '15 minutes') >= 5
     or (select count(*) from bookings where created_at > now() - interval '1 hour') >= 60 then
    insert into auth_log(who, event, ip) values ('booking', 'booking_limited', new.ip);
    raise exception 'too many bookings, try again later' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists bookings_guard on public.bookings;
create trigger bookings_guard before insert on public.bookings for each row execute function public.bookings_guard();

-- ── 5) جلسات الموظفين: انتهاء في السيرفر بعد 30 دقيقة بلا نشاط أو 8 ساعات (كانت 60 يومًا) ──
alter table public.staff_sessions add column if not exists last_seen timestamptz not null default now();
alter table public.staff_sessions alter column expires_at set default now() + interval '8 hours';
update public.staff_sessions set expires_at = least(expires_at, created_at + ss_staff_max());

-- يرجع اسم المستخدم إن كانت الجلسة صالحة، ويحذفها إن انتهت
create or replace function public.ss_staff_session(p_tok text) returns text
language plpgsql security definer set search_path = public as $$
declare s staff_sessions;
begin
  select * into s from staff_sessions where token = p_tok;
  if not found then return null; end if;
  if s.expires_at <= now() or s.created_at + ss_staff_max() <= now() or s.last_seen + ss_staff_idle() <= now() then
    delete from staff_sessions where token = p_tok;
    insert into auth_log(who, event, ip) values (s.username, 'expired', ss_req_ip());
    return null;
  end if;
  return s.username;
end $$;

-- النشاط الفعلي للموظف (حركة/كتابة/لمس — مرة كل 30 ثانية بالأكثر من auth-timeout.js). التحديث التلقائي للجدول لا يستدعيها.
create or replace function public.staff_touch(p_tok text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if ss_staff_session(p_tok) is null then return false; end if;
  update staff_sessions set last_seen = now() where token = p_tok;
  return true;
end $$;

-- جدول التصوير: null = الجلسة انتهت أو الحساب أُوقف (الصفحة تعود لشاشة الدخول)
create or replace function public.staff_sched(p_tok text)
returns json
language plpgsql security definer set search_path = public, extensions as $$
declare u text; a staff_accounts;
begin
  u := ss_staff_session(p_tok);
  if u is null then return null; end if;
  select * into a from staff_accounts where username = u and active;
  if not found then return null; end if;
  return json_build_object('name', coalesce(nullif(a.display_name, ''), a.username),
                           'value', (select value from staff_schedule where key = 'sched'));
end $$;

create or replace function public.staff_logout(p_tok text) returns void
language plpgsql security definer set search_path = public as $$
declare u text;
begin
  delete from staff_sessions where token = p_tok returning username into u;
  if u is not null then insert into auth_log(who, event, ip) values (u, 'logout', ss_req_ip()); end if;
end $$;

-- الدخول: رسالة عامة دائمًا (لا تكشف أيّهما خطأ)، قفل الحساب بعد 8 محاولات (15 دقيقة)، وقفل الـIP بعد 20 محاولة خاطئة في 15 دقيقة، مع تسجيل كل محاولة
create or replace function public.staff_login(p_user text, p_pass text)
returns json
language plpgsql security definer set search_path = public, extensions as $$
declare a staff_accounts; t text; u text := left(lower(trim(coalesce(p_user, ''))), 40); v_ip text := ss_req_ip();
begin
  if v_ip is not null and (select count(*) from auth_log where ip = v_ip and event = 'login_fail' and at > now() - interval '15 minutes') >= 20 then
    insert into auth_log(who, event, ip) values (u, 'ip_limited', v_ip);
    return json_build_object('locked', true);
  end if;
  select * into a from staff_accounts where username = u;
  if not found or not a.active then
    insert into auth_log(who, event, ip) values (u, 'login_fail', v_ip);
    return null;
  end if;
  if a.locked_until is not null and a.locked_until > now() then return json_build_object('locked', true); end if;
  if a.pass_hash <> crypt(coalesce(p_pass, ''), a.pass_hash) then
    update staff_accounts set fails = fails + 1,
      locked_until = case when fails + 1 >= 8 then now() + interval '15 minutes' else null end
    where username = a.username;
    insert into auth_log(who, event, ip) values (u, case when a.fails + 1 >= 8 then 'locked' else 'login_fail' end, v_ip);
    return null;
  end if;
  t := encode(gen_random_bytes(24), 'hex');
  delete from staff_sessions where expires_at < now() or last_seen + ss_staff_idle() < now();
  insert into staff_sessions(token, username) values (t, a.username);
  update staff_accounts set fails = 0, locked_until = null, last_login = now() where username = a.username;
  insert into auth_log(who, event, ip) values (a.username, 'login_ok', v_ip);
  return json_build_object('token', t, 'name', coalesce(nullif(a.display_name, ''), a.username), 'user', a.username);
end $$;

-- ── 6) كلمة سر الموظف: 10 أحرف على الأقل (عند الإنشاء أو التغيير؛ كلمات السر الحالية تبقى تعمل حتى تُغيَّر) ──
create or replace function public.staff_acc_save(p_old text, p_user text, p_name text, p_pass text, p_active boolean)
returns void
language plpgsql security definer set search_path = public, extensions as $$
declare u text := lower(trim(coalesce(p_user, ''))); o text := lower(trim(coalesce(p_old, '')));
begin
  if not ss_is_owner() then raise exception 'not allowed'; end if;
  if u ~ '[[:space:]@]' or length(u) not between 2 and 32 then raise exception 'bad username'; end if;
  if coalesce(p_pass, '') <> '' and length(p_pass) < 10 then raise exception 'short password'; end if;
  if o = '' then
    if coalesce(p_pass, '') = '' then raise exception 'password required'; end if;
    if exists(select 1 from staff_accounts where username = u) then raise exception 'username taken'; end if;
    insert into staff_accounts(username, display_name, pass_hash, active)
      values (u, coalesce(trim(p_name), ''), crypt(p_pass, gen_salt('bf')), coalesce(p_active, true));
  else
    if u <> o and exists(select 1 from staff_accounts where username = u) then raise exception 'username taken'; end if;
    update staff_accounts set
      username = u,
      display_name = coalesce(trim(p_name), display_name),
      active = coalesce(p_active, active),
      pass_hash = case when coalesce(p_pass, '') <> '' then crypt(p_pass, gen_salt('bf')) else pass_hash end,
      fails = 0, locked_until = null, updated_at = now()
    where username = o;
    if not found then raise exception 'no such user'; end if;
    if coalesce(p_pass, '') <> '' or p_active is false then delete from staff_sessions where username = u; end if;
  end if;
end $$;

-- ── الصلاحيات ──
revoke all on function public.ss_staff_session(text), public.ss_req_ip(), public.bookings_guard() from public, anon, authenticated;
revoke all on function public.staff_touch(text), public.staff_sched(text), public.staff_logout(text), public.staff_login(text, text),
  public.staff_acc_save(text, text, text, text, boolean) from public;
grant execute on function public.staff_touch(text), public.staff_sched(text), public.staff_logout(text), public.staff_login(text, text) to anon, authenticated;
grant execute on function public.staff_acc_save(text, text, text, text, boolean) to authenticated;
