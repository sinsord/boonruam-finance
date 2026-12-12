-- ฟังก์ชันสรุปการใช้โควต้า (ขนาดฐานข้อมูล/ไฟล์) สำหรับเมนู "โควต้าระบบ"
-- เรียกได้เฉพาะ service_role (ผ่าน Edge Function) เท่านั้น
create or replace function public.usage_stats()
returns json
language sql
security definer
set search_path = public, storage
as $$
  select json_build_object(
    'db_bytes', pg_database_size(current_database()),
    'storage_bytes', coalesce((select sum((metadata->>'size')::bigint) from storage.objects where bucket_id = 'project-docs'), 0),
    'storage_files', (select count(*) from storage.objects where bucket_id = 'project-docs')
  );
$$;

revoke all on function public.usage_stats() from public, anon, authenticated;
grant execute on function public.usage_stats() to service_role;
