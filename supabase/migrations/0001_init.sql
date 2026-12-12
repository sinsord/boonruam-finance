-- ฐานข้อมูลระบบบริหารการเงิน บุญรวมการช่าง (แทน Google Sheet) — ผู้จัดทำ: Wasin Saibuakham
-- เข้าถึงผ่าน Edge Function "api" ด้วย service role เท่านั้น: เปิด RLS และไม่สร้าง policy ให้ anon/authenticated

create table if not exists users (
  line_user_id text primary key,
  display_name text not null default '',
  picture_url  text not null default '',
  role         text not null default 'viewer' check (role in ('owner','accountant','staff','viewer')),
  is_active    boolean not null default false,
  created_at   timestamptz not null default now()
);

create table if not exists categories (
  id   text primary key,
  name text not null unique,
  type text not null default 'expense' check (type in ('income','expense'))
);

create table if not exists projects (
  id text primary key,
  name text not null,
  customer text not null default '',
  po_number text not null default '',
  contract_value numeric(14,2) not null default 0,
  status text not null default 'open',
  onsite_start_date date,
  end_date date,
  start_date date,
  note text not null default '',
  po_file_url text not null default '',
  created_by text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists transactions (
  id text primary key,
  date date not null,
  type text not null check (type in ('income','expense')),
  category text not null default '',
  amount numeric(14,2) not null default 0,
  description text not null default '',
  project_id text references projects(id) on update cascade on delete set null,
  receipt_url text not null default '',
  created_by text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists tx_date_idx on transactions (date desc, id);
create index if not exists tx_project_idx on transactions (project_id);

create table if not exists audit_log (
  id bigint generated always as identity primary key,
  ts timestamptz not null default now(),
  user_name text not null default '-',
  action text not null,
  entity text not null default '',
  entity_id text not null default '',
  detail text not null default ''
);
create index if not exists audit_ts_idx on audit_log (ts desc);

create table if not exists import_batches (
  id text primary key,
  filename text not null default '',
  file_url text not null default '',
  uploaded_by text not null default '',
  row_count int not null default 0,
  uploaded_at timestamptz not null default now()
);

create table if not exists project_members (
  id text primary key,
  project_id text not null references projects(id) on update cascade on delete cascade,
  name text not null,
  position text not null default '',
  daily_wage numeric(12,2) not null default 0,
  days numeric(8,2) not null default 0,
  note text not null default '',
  created_at timestamptz not null default now(),
  created_by text not null default ''
);
create index if not exists pm_project_idx on project_members (project_id);

create table if not exists project_docs (
  id text primary key,
  project_id text not null references projects(id) on update cascade on delete cascade,
  name text not null,
  type text not null default '',
  url text not null default '',          -- ลิงก์ภายนอก (Google Drive ฯลฯ)
  file_path text not null default '',    -- ไฟล์ที่อัปโหลดใน Storage bucket project-docs
  created_at timestamptz not null default now(),
  created_by text not null default ''
);
create index if not exists pd_project_idx on project_docs (project_id);

create table if not exists site_content (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by text not null default ''
);

create table if not exists contact_messages (
  id text primary key,
  created_at timestamptz not null default now(),
  name text not null,
  phone text not null,
  company text not null default '',
  type text not null default '',
  message text not null default '',
  status text not null default 'new'
);
create index if not exists cm_created_idx on contact_messages (created_at desc);

-- ปิดการเข้าถึงตรงจากเบราว์เซอร์ (anon/authenticated) — มีเฉพาะ service role ใน Edge Function
alter table users enable row level security;
alter table categories enable row level security;
alter table projects enable row level security;
alter table transactions enable row level security;
alter table audit_log enable row level security;
alter table import_batches enable row level security;
alter table project_members enable row level security;
alter table project_docs enable row level security;
alter table site_content enable row level security;
alter table contact_messages enable row level security;

-- ที่เก็บไฟล์เอกสารโครงการ (ส่วนตัว — เปิดผ่านลิงก์ชั่วคราว)
insert into storage.buckets (id, name, public) values ('project-docs', 'project-docs', false) on conflict (id) do nothing;

-- หมวดตั้งต้น
insert into categories (id, name, type) values
  ('cat_in01','รับเงินจากลูกค้า/ค่างาน','income'), ('cat_ex01','ค่าอาหาร','expense'), ('cat_ex02','เงินเดือน','expense'),
  ('cat_ex03','ค่าวัสดุ/อุปกรณ์','expense'), ('cat_ex04','ค่าน้ำมันรถ','expense'), ('cat_ex05','ค่าเดินทาง','expense'),
  ('cat_ex06','ค่าซ่อมบำรุง','expense'), ('cat_ex07','อื่นๆ','expense')
on conflict do nothing;
