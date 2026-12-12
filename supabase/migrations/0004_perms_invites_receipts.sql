-- 0004: Role Matrix ที่แก้ได้, สร้างผู้ใช้ล่วงหน้า+ลิงก์ผูก LINE, ใบเสร็จอัปโหลด, สถานะโครงการอัตโนมัติ

-- ผู้ใช้ที่สร้างไว้ล่วงหน้า (line_user_id = 'inv_xxxx' จนกว่าจะผูก LINE)
alter table users add column if not exists full_name text not null default '';
alter table users add column if not exists phone text not null default '';
alter table users add column if not exists note text not null default '';
alter table users add column if not exists invite_token text unique;
alter table users add column if not exists invite_expires timestamptz;

-- โหมดสถานะโครงการ: auto = คำนวณจากเอกสารที่อัปโหลด, manual = ผู้ดูแลกำหนดเอง
alter table projects add column if not exists status_mode text not null default 'auto' check (status_mode in ('auto','manual'));

-- ใบเสร็จที่อัปโหลดเก็บใน Storage (bucket project-docs, โฟลเดอร์ receipts/)
alter table transactions add column if not exists receipt_path text not null default '';

-- ตั้งค่าระบบ (เก็บ Role Matrix ที่เจ้าของปรับ)
create table if not exists app_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by text not null default ''
);
alter table app_settings enable row level security;
grant all on app_settings to service_role;
