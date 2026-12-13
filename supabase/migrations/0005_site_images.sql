-- รูปเว็บไซต์ที่อัปโหลดผ่าน CMS: bucket สาธารณะ site-images + ตารางทะเบียนรูป
-- (รูปในเว็บไซต์ต้องเปิดดูได้โดยไม่ล็อกอิน จึงแยกจาก project-docs ที่เป็น private)
insert into storage.buckets (id, name, public) values ('site-images', 'site-images', true)
on conflict (id) do update set public = true;

create table if not exists site_images (
  id          text primary key,
  path        text not null unique,          -- key ใน Storage (uuid + นามสกุล)
  name        text not null default '',      -- ชื่อไฟล์เดิมที่ผู้ใช้อัปโหลด
  bytes       bigint not null default 0,
  uploaded_by text not null default '',
  created_at  timestamptz not null default now()
);
alter table site_images enable row level security;   -- ไม่มี policy: เข้าได้เฉพาะผ่าน Edge Function (service role)
grant all on site_images to service_role;

-- นับพื้นที่รวมของทั้งสอง bucket เพื่อให้เพดาน 1 GB ของแพ็กฟรีครอบคลุมรูปเว็บด้วย
create or replace function public.usage_stats()
returns json
language sql
security definer
set search_path = public, storage
as $$
  select json_build_object(
    'db_bytes', pg_database_size(current_database()),
    'storage_bytes', coalesce((select sum((metadata->>'size')::bigint) from storage.objects where bucket_id in ('project-docs', 'site-images')), 0),
    'storage_files', (select count(*) from storage.objects where bucket_id in ('project-docs', 'site-images')),
    'site_bytes', coalesce((select sum((metadata->>'size')::bigint) from storage.objects where bucket_id = 'site-images'), 0)
  );
$$;
revoke all on function public.usage_stats() from public, anon, authenticated;
grant execute on function public.usage_stats() to service_role;
