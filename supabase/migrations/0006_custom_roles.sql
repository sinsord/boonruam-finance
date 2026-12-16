-- Role กำหนดเองได้: เอา check constraint ที่ล็อกชื่อ role ไว้ 4 ค่าออกจากตาราง users
-- (รายชื่อ Role เก็บใน app_settings key 'roles', สิทธิ์เก็บใน key 'permissions')
do $$
declare c text;
begin
  for c in select conname from pg_constraint
           where conrelid = 'public.users'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%role%'
  loop
    execute format('alter table public.users drop constraint %I', c);
  end loop;
end $$;
