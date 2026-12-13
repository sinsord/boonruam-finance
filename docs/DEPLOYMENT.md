# สถานะการย้ายระบบและสภาพแวดล้อม (อัปเดต 12 ธ.ค. 2026)

เอกสารนี้สรุปสิ่งที่ทำไปแล้วจนถึงปัจจุบัน และสิ่งที่ยังค้าง เพื่อให้คนอื่นหรือตัวเองในอนาคตทำต่อได้

## 1. ภาพรวม

| ส่วน | เดิม | ใหม่ |
|---|---|---|
| ฐานข้อมูล / API | Google Sheet + Apps Script | **Supabase** (Postgres + Edge Function `api`) |
| หลังบ้าน (frontend) | GitHub Pages | Cloudflare Pages |
| เว็บไซต์บริษัท (website) | — (สร้างใหม่) | Cloudflare Pages |
| CMS เว็บไซต์ | — | เมนู "เว็บไซต์ (CMS)" ในหลังบ้าน |

API ยังใช้รูปแบบเดิม `POST { idToken, action, payload }` → `{ ok, me, data }` หน้าเว็บจึงเปลี่ยนแค่ `API_URL`

## 2. สภาพแวดล้อม

| | Dev (ทดสอบ) | Prod (เตรียมไว้ ยังไม่ใช้งานจริง) |
|---|---|---|
| Git branch | `dev` | `prod` |
| Supabase | `boonruam-finance` — ref `semgbxlryrhozbrqnsvs` | `boonruam-finance-prod` — ref `ixyuirsuhxvceqfewntg` |
| API URL | `https://semgbxlryrhozbrqnsvs.supabase.co/functions/v1/api` | `https://ixyuirsuhxvceqfewntg.supabase.co/functions/v1/api` |
| หลังบ้าน | https://boonruam-app-dev.pages.dev | https://boonruam-app.pages.dev |
| เว็บบริษัท | https://boonruam-web-dev.pages.dev | https://boonruam-web.pages.dev |
| LIFF ID | `2013026541-vnbFu5zx` (การเงินบุญรวม (ทดสอบ dev)) | `2013026541-V9mD6IOR` (ระบบการเงินบุญรวม) |
| LIFF Endpoint URL | `https://boonruam-app-dev.pages.dev/` | ยังชี้ GitHub Pages เดิม — **ต้องเปลี่ยนตอนสลับใช้งานจริง** |

- LINE Login Channel ID = `2013026541` (ใช้ร่วมกันทั้งสองสภาพแวดล้อม; ตั้งเป็น secret `LINE_CHANNEL_ID` ใน Supabase ทั้งสองโปรเจกต์)
- ทั้งสอง Supabase เป็นแพ็กฟรี Singapore (`ap-southeast-1`) ฐานข้อมูลว่าง (มีแค่หมวดหมู่ตั้งต้น 8 รายการ)
- `main` ยังเป็นโค้ดเดิม (Apps Script + GitHub Pages) และยังไม่ถูกแก้
- รหัสผ่านฐานข้อมูลถูกสุ่มโดย Supabase ตอนสร้างโปรเจกต์ ไม่ได้เก็บไว้ในที่ใดเลย (ถ้าต้องใช้ให้ reset ที่ Supabase → Database settings)

## 3. สิ่งที่ตั้งค่าใน Supabase (ทำซ้ำได้ด้วยไฟล์ใน `supabase/`)

1. รัน `migrations/0001_init.sql`, `0002_grants.sql` แล้ว `0003_usage_stats.sql` ใน SQL Editor (ตาราง, RLS, bucket `project-docs`, หมวดตั้งต้น, สิทธิ์ `service_role`, ฟังก์ชันวัดโควต้าสำหรับเมนู "โควต้าระบบ")
   - สถานะ: `0003` + action `getUsage` ใน Edge Function ติดตั้งแล้วที่ **dev**; **prod ยังไม่ได้ติดตั้ง** (ต้องรัน SQL และ deploy function ใหม่ก่อน cutover)
2. สร้าง Edge Function ชื่อ `api` จาก `functions/api/index.ts`
3. ปิด **Verify JWT with legacy secret** ของฟังก์ชัน (ฟังก์ชันตรวจ LINE ID token เอง และต้องเรียกจากเว็บสาธารณะได้)
4. ตั้ง secret `LINE_CHANNEL_ID`
- ตารางทั้งหมดเปิด RLS และไม่มี policy สำหรับ `anon`/`authenticated` — เข้าได้เฉพาะผ่าน Edge Function ด้วย service role

## 4. การ deploy ฝั่ง Cloudflare Pages

ใช้ Direct Upload (zip) เพราะยังไม่ได้ผูก GitHub: zip ไฟล์ในโฟลเดอร์ `frontend/` หรือ `website/` (ไฟล์อยู่ราก zip) แล้วอัปโหลดที่ Workers & Pages → โปรเจกต์ → Create deployment
- `boonruam-app-dev` / `boonruam-app` ← `frontend/`
- `boonruam-web-dev` / `boonruam-web` ← `website/`
- สร้าง zip ด้วย Python `zipfile` (zip จาก `tar` ใช้ data descriptor ทำให้ Cloudflare ค้างที่ "Preparing upload")
- ค่าที่ต่างกันระหว่าง dev/prod มีแค่ `frontend/config.js` และ `website/site-config.js` (อยู่ใน branch `dev` และ `prod` ตามลำดับ)

## 5. ข้อมูล

ตรวจ Google Sheet "ฐานข้อมูลการเงิน-บุญรวมการช่าง" แล้ว: Users/Projects/Transactions/AuditLog/ImportBatches ว่างทั้งหมด (มีแค่ Categories 8 รายการซึ่งตรงกับค่าตั้งต้นใน Supabase) จึงไม่มีข้อมูลต้องย้าย

## 6. สิ่งที่ยังค้าง / ต้องทำก่อนใช้งานจริง

- [ ] ทดสอบล็อกอิน LINE จริงบน dev (ผู้ล็อกอินคนแรกจะได้สิทธิ์เจ้าของอัตโนมัติ) และลองใช้คำสั่งหลังล็อกอินทั้งหมด — ยังไม่เคยทดสอบกับ backend จริง
- [ ] ทดสอบส่งฟอร์มติดต่อเว็บบริษัท และการบันทึก CMS
- [ ] **Push ขึ้น GitHub**: บัญชี `wasin-2762543` ไม่มีสิทธิ์เขียน `sinsord/boonruam-finance` (403) ต้องให้ `sinsord` เพิ่มเป็น collaborator หรือล็อกอิน git ด้วยบัญชีเจ้าของ
- [ ] สลับใช้งานจริง (cutover): เปลี่ยน LIFF Endpoint URL ของ `2013026541-V9mD6IOR` เป็นโดเมน prod, merge `prod` เข้า `main` (ระวัง workflow GitHub Pages จะ deploy จาก `main`), ปิดตัว Apps Script เดิม
- [ ] ผูก Cloudflare Pages กับ GitHub เพื่อ deploy อัตโนมัติจาก branch `dev`/`prod`
- [ ] โดเมนของบริษัท (เช่น `boonruam.co.th` สำหรับเว็บบริษัท, `app.…` สำหรับหลังบ้าน)
- [ ] เนื้อหาจริงของเว็บไซต์: เบอร์โทร, LINE, อีเมล, เวลาทำการ, ตัวเลขผลงาน, ผลงานจริง, รูปภาพ, ตรวจที่อยู่ "35 29" (อาจเป็น 35/29)
- [ ] หน้าเชิญผู้ใช้ผ่านลิงก์ และหน้าเพิ่มรายการแบบเต็มหน้า (ตามดีไซน์) ยังไม่ได้ทำ
- [ ] แพ็กฟรี Supabase จะ pause โปรเจกต์หลังไม่ใช้งาน 7 วัน (โดยเฉพาะ prod ที่ยังไม่มีคนใช้)

## อัปเดตล่าสุด (dev เท่านั้น — prod ยังไม่ติดตั้ง)
- ติดตั้งบน dev แล้ว: migration `0004_perms_invites_receipts.sql` + Edge Function เวอร์ชันใหม่ (อัปโหลดใบเสร็จ, สถานะโครงการอัตโนมัติ/กำหนดเอง, เพิ่มผู้ใช้ด้วยลิงก์เชิญ, Role Matrix แก้ไขได้)
- **ก่อนย้าย prod ต้องรัน `0003` และ `0004` แล้ว deploy function ใหม่บน prod** (ref `ixyuirsuhxvceqfewntg`)
- dev กันเสิร์ชเอนจินด้วย `_headers` (X-Robots-Tag: noindex) ผูกตามชื่อโฮสต์ dev จึงไม่กระทบ prod

**อัปเดต:** ติดตั้ง `0003` + `0004` และ Edge Function เวอร์ชันล่าสุดบน Supabase **prod** แล้ว (ระบบจริงบน main/GitHub Pages + Apps Script ยังไม่ถูกตัดมาใช้ prod)

**อัปเดต:** รัน `migrations/0005_site_images.sql` (SQL Editor) และ deploy Edge Function ใหม่ก่อนใช้ปุ่ม "อัปโหลดรูป" / แท็บ "คลังรูป" ใน CMS — ทำทั้ง dev และ prod
