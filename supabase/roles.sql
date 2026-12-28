-- ระบบสิทธิ์ viewer / user / admin
-- รันหลัง schema.sql ใน Supabase > SQL Editor (รันซ้ำได้)
-- ก่อนรัน: บัญชี admin ต้องมีอยู่ใน Authentication > Users แล้ว
-- และเปลี่ยน ADMIN_EMAIL ด้านล่างเป็นอีเมลของบัญชีนั้น

begin;

create table if not exists public.profiles (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  email      text not null default '',
  role       text not null default 'pending' check (role in ('pending', 'viewer', 'user', 'admin')),
  created_at timestamptz not null default now()
);
alter table public.profiles enable row level security;

insert into public.profiles (user_id, email, created_at)
  select id, coalesce(email, ''), created_at from auth.users
  on conflict (user_id) do nothing;

-- ให้สิทธิ์ admin กับบัญชีที่มีอยู่แล้วเท่านั้น ไม่ผูกกับอีเมลตอนสมัคร
-- เพื่อไม่ให้ใครได้เป็น admin เพียงเพราะสมัครด้วยอีเมลนี้
do $$
begin
  if exists (select 1 from public.profiles where role = 'admin') then return; end if;
  update public.profiles set role = 'admin' where lower(email) = lower('ADMIN_EMAIL');
  if not found then raise exception 'ไม่พบบัญชี admin ใน Authentication > Users'; end if;
end $$;

-- สมาชิกใหม่ทุกคนเริ่มที่ pending (รออนุมัติ) เสมอ
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (user_id, email) values (new.id, coalesce(new.email, ''))
    on conflict (user_id) do nothing;
  return new;
end $$;
revoke all on function public.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.my_role() returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select role from public.profiles where user_id = auth.uid()), 'pending')
$$;
revoke all on function public.my_role() from public, anon;
grant execute on function public.my_role() to authenticated;

-- อ่านโปรไฟล์ได้เฉพาะของตัวเอง ยกเว้น admin และแก้ตรง ๆ ไม่ได้
revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
-- ใช้โดย Edge Function create-user เท่านั้น
grant select, update on public.profiles to service_role;
drop policy if exists "read profiles" on public.profiles;
create policy "read profiles" on public.profiles for select to authenticated
  using (user_id = (select auth.uid()) or (select public.my_role()) = 'admin');

create or replace function public.set_user_role(p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.my_role() <> 'admin' then raise exception 'NOT_ADMIN'; end if;
  -- กัน admin ถอดสิทธิ์ตัวเองจนไม่เหลือใครดูแล
  if p_user = auth.uid() then raise exception 'OWN_ROLE'; end if;
  update public.profiles set role = p_role where user_id = p_user;
  if not found then raise exception 'USER_NOT_FOUND'; end if;
end $$;
revoke all on function public.set_user_role(uuid, text) from public, anon;
grant execute on function public.set_user_role(uuid, text) to authenticated;

-- viewer ดูรายการลิงก์ได้ แต่ไม่ได้หมายเหตุ เจ้าของ หรือ URL เต็ม (ได้แค่ชื่อโดเมน)
create or replace function public.viewer_links()
returns table (id uuid, title text, code text, url text, active boolean, expires_at date, click_count integer, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select l.id, l.title, l.code,
         regexp_replace(substring(l.url from '^[A-Za-z]+://([^/?#]+)'), '^.*@', ''),
         l.active, l.expires_at, l.click_count, l.created_at
  from public.links l
  where public.my_role() in ('viewer', 'admin')
$$;
revoke all on function public.viewer_links() from public, anon;
grant execute on function public.viewer_links() to authenticated;

-- ลิงก์: user จัดการของตัวเอง, admin จัดการได้ทั้งหมด
drop policy if exists "own links" on public.links;
create policy "own links" on public.links for all to authenticated
  using ((select public.my_role()) = 'admin' or ((select public.my_role()) = 'user' and user_id = (select auth.uid())))
  with check ((select public.my_role()) = 'admin' or ((select public.my_role()) = 'user' and user_id = (select auth.uid())));

drop policy if exists "read own clicks" on public.clicks;
create policy "read own clicks" on public.clicks for select to authenticated
  using ((select public.my_role()) = 'admin' or ((select public.my_role()) = 'user' and user_id = (select auth.uid())));

-- QR: user เห็นเฉพาะของตัวเอง, admin จัดการได้ทั้งหมด (รวม QR Wi-Fi ที่มีรหัสผ่าน)
drop policy if exists "own qr codes" on public.qr_codes;
create policy "own qr codes" on public.qr_codes for all to authenticated
  using ((select public.my_role()) = 'admin' or ((select public.my_role()) = 'user' and user_id = (select auth.uid())))
  with check ((select public.my_role()) = 'admin' or ((select public.my_role()) = 'user' and user_id = (select auth.uid())));

-- การตั้งค่ากลางของทั้งเว็บ แก้ได้เฉพาะ admin (แทนตาราง settings รายคน)
create table if not exists public.site_settings (
  id              boolean primary key default true check (id),
  base_url        text not null default '',
  qr_color        text not null default '#0f1633',
  qr_bg           text not null default '#ffffff',
  blocked_domains text not null default ''
);
alter table public.site_settings enable row level security;
insert into public.site_settings (base_url, qr_color, qr_bg, blocked_domains)
  select s.base_url, s.qr_color, s.qr_bg, s.blocked_domains
  from public.settings s join public.profiles p using (user_id) where p.role = 'admin' limit 1
  on conflict (id) do nothing;
insert into public.site_settings default values on conflict (id) do nothing;

revoke all on public.site_settings from anon, authenticated;
grant select, update on public.site_settings to authenticated;
drop policy if exists "read site settings" on public.site_settings;
create policy "read site settings" on public.site_settings for select to authenticated
  using ((select public.my_role()) in ('user', 'admin'));
drop policy if exists "admin site settings" on public.site_settings;
create policy "admin site settings" on public.site_settings for update to authenticated
  using ((select public.my_role()) = 'admin') with check ((select public.my_role()) = 'admin');

create or replace function public.check_blocked_domain() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  host text := lower(substring(new.url from '^[A-Za-z]+://([^/?#]+)'));
  item text;
begin
  host := regexp_replace(regexp_replace(host, '^.*@', ''), ':[0-9]+$', '');
  for item in
    select lower(trim(d)) from public.site_settings s,
      regexp_split_to_table(s.blocked_domains, '[,[:space:]]+') d
  loop
    if item <> '' and (host = item or right(host, length(item) + 1) = '.' || item) then
      raise exception 'BLOCKED_DOMAIN';
    end if;
  end loop;
  return new;
end $$;
revoke all on function public.check_blocked_domain() from public, anon, authenticated;

commit;
