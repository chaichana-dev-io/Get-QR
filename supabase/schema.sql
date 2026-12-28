-- วางทั้งไฟล์ใน Supabase > SQL Editor แล้วกด Run (รันซ้ำได้)

create table if not exists public.links (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  code         text not null unique check (code ~ '^[A-Za-z0-9_-]{3,32}$'),
  title        text not null default '' check (length(title) <= 200),
  url          text not null check (url ~* '^https?://[^[:space:]]+$' and length(url) <= 4000),
  notes        text not null default '' check (length(notes) <= 2000),
  active       boolean not null default true,
  expires_at   date,
  click_count  integer not null default 0,
  created_at   timestamptz not null default now()
);

create table if not exists public.clicks (
  id         bigint generated always as identity primary key,
  link_id    uuid not null references public.links(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  device     text not null default '',
  referrer   text not null default '',
  clicked_at timestamptz not null default now()
);

create table if not exists public.qr_codes (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  type       text not null,
  label      text not null default '',
  content    text not null check (length(content) <= 4000),
  options    jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.settings (
  user_id         uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  base_url        text not null default '',
  qr_color        text not null default '#0f1633',
  qr_bg           text not null default '#ffffff',
  blocked_domains text not null default ''
);

create index if not exists links_user_idx  on public.links (user_id, created_at desc);
create index if not exists clicks_user_idx on public.clicks (user_id, clicked_at desc);
create index if not exists clicks_link_idx on public.clicks (link_id);
create index if not exists qr_user_idx     on public.qr_codes (user_id, created_at desc);

-- ความปลอดภัย: ผู้ใช้แต่ละคนเห็นและแก้ได้เฉพาะข้อมูลของตัวเอง
alter table public.links    enable row level security;
alter table public.clicks   enable row level security;
alter table public.qr_codes enable row level security;
alter table public.settings enable row level security;

drop policy if exists "own links" on public.links;
create policy "own links" on public.links for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "read own clicks" on public.clicks;
create policy "read own clicks" on public.clicks for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "own qr codes" on public.qr_codes;
create policy "own qr codes" on public.qr_codes for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "own settings" on public.settings;
create policy "own settings" on public.settings for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.links, public.clicks, public.qr_codes, public.settings from anon;
grant select, insert, update, delete on public.links, public.qr_codes, public.settings to authenticated;
grant select on public.clicks to authenticated;

-- กันการย่อลิงก์ไปยังโดเมนที่บล็อกไว้ (รวมซับโดเมน)
create or replace function public.check_blocked_domain() returns trigger
language plpgsql set search_path = '' as $$
declare
  host text := lower(substring(new.url from '^[A-Za-z]+://([^/?#]+)'));
  item text;
begin
  host := regexp_replace(regexp_replace(host, '^.*@', ''), ':[0-9]+$', '');
  for item in
    select lower(trim(d)) from public.settings s,
      regexp_split_to_table(s.blocked_domains, '[,[:space:]]+') d
    where s.user_id = new.user_id
  loop
    if item <> '' and (host = item or right(host, length(item) + 1) = '.' || item) then
      raise exception 'BLOCKED_DOMAIN';
    end if;
  end loop;
  return new;
end $$;

drop trigger if exists links_blocked_domain on public.links;
create trigger links_blocked_domain before insert or update of url on public.links
  for each row execute function public.check_blocked_domain();

-- ช่องทางเดียวที่คนทั่วไปเรียกได้: ส่งรหัสสั้น แล้วได้ URL ปลายทาง พร้อมบันทึกคลิก
create or replace function public.resolve_link(p_code text, p_device text default '', p_referrer text default '')
returns json language plpgsql security definer set search_path = '' as $$
declare
  l public.links;
begin
  select * into l from public.links where code = p_code;
  if not found then return json_build_object('status', 'not_found'); end if;
  if not l.active then return json_build_object('status', 'inactive'); end if;
  if l.expires_at < (now() at time zone 'Asia/Bangkok')::date then
    return json_build_object('status', 'expired');
  end if;
  update public.links set click_count = click_count + 1 where id = l.id;
  insert into public.clicks (link_id, user_id, device, referrer)
    values (l.id, l.user_id, left(coalesce(p_device, ''), 40), left(coalesce(p_referrer, ''), 200));
  return json_build_object('status', 'ok', 'url', l.url);
end $$;

revoke all on function public.resolve_link(text, text, text) from public;
grant execute on function public.resolve_link(text, text, text) to anon, authenticated;

-- ยอดคลิกรายวัน/รายเดือนสำหรับกราฟ (อยู่ใต้ RLS จึงนับเฉพาะของตัวเอง)
create or replace function public.click_series(p_unit text, p_from date)
returns table (bucket text, n bigint) language sql stable set search_path = '' as $$
  select to_char(clicked_at at time zone 'Asia/Bangkok',
                 case when p_unit = 'month' then 'YYYY-MM' else 'YYYY-MM-DD' end), count(*)
  from public.clicks
  where clicked_at >= (p_from::timestamp at time zone 'Asia/Bangkok')
  group by 1 order by 1
$$;

revoke all on function public.click_series(text, date) from public, anon;
grant execute on function public.click_series(text, date) to authenticated;
