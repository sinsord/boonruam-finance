-- ให้สิทธิ์ service_role (ใช้โดย Edge Function) — โปรเจกต์ใหม่ไม่ให้สิทธิ์ตารางอัตโนมัติ
-- anon/authenticated ยังเข้าตารางตรงไม่ได้ (เปิด RLS และไม่มี policy)
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
