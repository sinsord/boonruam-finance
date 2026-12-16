# HANDOFF — บุญรวมการช่าง (สถานะงาน ณ 17 ธ.ค. 2026)

เอกสารส่งต่องาน: อ่านไฟล์นี้ + `docs/DEPLOYMENT.md` ก่อนทำงานต่อบนเครื่องอื่น/เซสชันใหม่
(ไม่มี password/token ในไฟล์นี้ — เก็บไว้ที่ Supabase secrets / Cloudflare / password manager)

## ภาพรวม
- Repo: https://github.com/sinsord/boonruam-finance
- `frontend/` = แอปหลังบ้านการเงิน (LINE LIFF), `website/` = เว็บบริษัท + CMS (CMS อยู่ในแอป)
- Backend: Supabase Edge Function `supabase/functions/api/index.ts` + Postgres + Storage bucket `project-docs` (private)
- Branch: `dev` = กำลังพัฒนา/ทดสอบ, `prod` = ระบบจริง (เตรียมไว้ ยังไม่ใช้), `main` = ระบบเก่า GitHub Pages + Apps Script (ห้ามแตะ)
- Cloudflare Pages (auto-deploy เมื่อ push): `boonruam-app-dev`→dev/frontend, `boonruam-web-dev`→dev/website, `boonruam-app`→prod/frontend, `boonruam-web`→prod/website
- URL dev: แอป https://boonruam-app-dev.pages.dev , เว็บ https://boonruam-web-dev.pages.dev
- Supabase ref: dev `semgbxlryrhozbrqnsvs`, prod `ixyuirsuhxvceqfewntg` (migrations 0003/0004 + function ล่าสุดติดตั้งทั้งสองแล้ว)

## กฎที่ตกลงกันไว้
- ตอบ/คุยภาษาไทย
- ยังไม่ Deploy prod จนกว่าผู้ใช้บอกว่า dev OK; ห้าม push `prod`, ห้ามแตะ `main`/Apps Script
- ห้ามกรอกรหัสผ่าน/โทเคนแทนผู้ใช้ (ผู้ใช้สมัคร/OAuth/สร้าง token เอง)
- ไม่ยกเลิก R2 Paid ใน Cloudflare (เป็นของโปรเจกต์อื่น Popeye Vision)
- commit ท้ายข้อความด้วย `Co-Authored-By: Claude ...`
- ไฟล์เป็น CRLF (ระวังตอน patch)

## งานที่ทำแล้ว (บน dev)
| หมวด | สิ่งที่ทำ |
|---|---|
| ใบเสร็จ/เอกสาร | อัปโหลดใบเสร็จในฟอร์มรายการ (PDF/JPG/PNG/WEBP ≤3 MB, ย่อรูปฝั่งเบราว์เซอร์), เอกสารโครงการ ≤5 MB, พรีวิว/lightbox |
| สถานะโครงการ | โหมดอัตโนมัติตามเอกสาร (PO→รอดำเนินการ, รูปหน้างาน→กำลังดำเนินการ, รูปงานเสร็จ→เสร็จสิ้น, ใบเสร็จ+ใบกำกับ→จบงาน) หรือแมนนวล + การ์ดขั้นตอน |
| ผู้ใช้/สิทธิ์ | เพิ่มผู้ใช้ด้วยลิงก์เชิญ (7 วัน), Role Matrix แก้ได้, ซ่อนเมนู/ปุ่มตามสิทธิ์ `can(menu,act)` |
| เว็บไซต์ | แบนเนอร์สไลด์ (หลายแบนเนอร์ × สูงสุด 5 รูป, เฟด, swipe, dots), ลบปุ่ม CTA เหลือ "ดูบริการทั้งหมด →", `.wrap` max 1280px, header มือถือกะทัดรัด, cache เนื้อหา 5 นาที, แปลงลิงก์ Google Drive เป็น thumbnail อัตโนมัติ |
| CMS | ฟิลด์รูปมีช่องพรีวิวขนาดคงที่ + tooltip, ป้ายเล็กเหนือหัวข้อไม่บังคับ, ฟอร์ม/โมดอลกว้างขึ้น, แก้ class `.chk` ชนกัน |
| หน้ารายการ | ตารางรายการเป็นการ์ดบนมือถือ, ปุ่มบันทึกแสดง "กำลังบันทึก..." |
| ค่าใช้จ่าย | ตรวจแล้ว Supabase = Free plan, Cloudflare ไม่มียอดเรียกเก็บ; เพิ่มกล่องเตือนในเมนู "โควต้าระบบ" |
| อื่น ๆ | `_headers` (nosniff, referrer, noindex เฉพาะโฮสต์ dev), cache-busting `?v=` ใน html |

## งานถัดไป (เรียงลำดับ)
1. **แก้บั๊ก CMS** (จากรายงาน QA): แท็บ SEO error `(CMSD.data[tab] || []).slice is not a function` (app.js ราว 1371–1372 — SEO/ติดต่อเป็น object ใช้ `Array.isArray`/แยก logic แท็บฟอร์ม); แท็บ "ผลงาน/บทความ" โหลดค้าง; ครอบ try/catch รายแท็บ; debounce/onblur พรีวิวรูป (ยิงทุกตัวอักษร → ERR_BLOCKED_BY_ORB); แถบแท็บไม่หายตอนโหลด; toast เมื่อล้มเหลว; validate ช่องติดต่อ; แสดงจำนวนรายการ "แสดง" ต่อแท็บ
2. **รายการรับ-จ่ายที่ผู้ใช้เพิ่มไม่เข้า DB dev** — ตรวจแล้ว transactions=0 แถว, schema/bucket/RLS ปกติ, log เป็น 200 ทั้งหมด; ยังไม่ทราบสาเหตุ ต้องขอข้อความ error (toast สีแดง) แล้วลองซ้ำทั้งมี/ไม่มีไฟล์
3. ทำสถิติหน้าแรก (15+, 120+, 100%) ให้แก้ใน CMS ได้ (ตอนนี้เป็นค่า default ใน `website/site.js` DEFAULTS.stats ไม่ใช่ข้อมูลจริง)
4. ตรวจ/ปรับ UI หน้าผู้ใช้, Role Matrix, โครงการ (ต้องขอภาพหน้าจอจากผู้ใช้)
5. **ย้ายขึ้น prod** เมื่อผู้ใช้สั่ง: `prod` มี revert commit `c4d9f83` — ต้อง revert การ revert นั้นก่อน (หรือ merge dev ใหม่โดยคง `frontend/config.js` LIFF `2013026541-V9mD6IOR` + API ของ prod และ `website/site-config.js`); แก้ LIFF Endpoint URL ใน LINE Developers เป็น boonruam-app.pages.dev; ให้เจ้าของล็อกอินเป็นคนแรก (คนแรกเป็น owner อัตโนมัติ); ถามก่อนเรื่อง merge เข้า `main`/เลิก Apps Script
6. (ทางเลือก) ดึง Usage จริงจาก Supabase/Cloudflare — ต้องให้ผู้ใช้สร้าง Access Token ใส่เป็น Edge Function secret เอง
7. ย้ายรูปเว็บออกจาก Google Drive (เก็บใน repo/R2), โดเมนบริษัท
8. เนื้อหาจริงของเว็บ (เบอร์/LINE/อีเมล/เวลาทำการ/ผลงาน; ที่อยู่ "35 29" อาจเป็น 35/29; เบอร์ 0899239299 ต้องยืนยัน)
9. เล็ก ๆ: ซ่อนลูกศรสไลด์, ปรับจังหวะสไลด์, ปุ่มจัดการในตารางบนมือถือ, สถานะ "กำลังอัปโหลด", ตรวจเนื้อหา `_headers` ว่าตรงที่ต้องการ (เคยเขียนทับไฟล์เดิมที่ยังไม่ commit), Supabase Free จะ pause เมื่อไม่ใช้ 7 วัน (โดยเฉพาะ prod), พิจารณาลด cache เหลือ 1 นาที

## วิธี deploy (ย่อ)
- Frontend/เว็บ: push ขึ้น branch → Cloudflare build เอง
- Edge Function / SQL: ผ่าน Supabase dashboard (`/functions/api/code` วางโค้ดแล้ว Deploy; `/sql/new` สำหรับ migration) ทั้งสอง project
- เอกสารเต็ม: `docs/DEPLOYMENT.md`

อ้างอิงเอกสารรายงาน QA: https://claude.ai/artifact/TMo1T6kLvJxvX1EgSziR2y

## อัปเดต 13 ธ.ค. 2026 (เว็บไซต์/SEO) — ข้อตกลงใหม่
- **ห้ามใส่ข้อมูลที่ไม่ทราบจริง** (ตัวเลขสถิติ, ชื่อลูกค้า/ผลงาน, ปี, คำรับประกัน, สเปกวัสดุ) — ถ้าไม่รู้ให้เว้นว่างแล้วขอข้อมูลจริงจากผู้ใช้ก่อน (ลบค่าตัวอย่างออกจาก `website/site.js` แล้ว: stats ว่าง, ผลงานใช้ชื่อกลาง ๆ)
- (เลิกใช้แล้ว — ดูหัวข้อ 17 ธ.ค.) รูปเว็บตอนนี้เป็นรูปงานจริงของบริษัท 13 รูป
- **โดเมนบริษัท: ยังไม่มีงบ** — canonical, `website/sitemap.xml`, `website/robots.txt` และ `og:image` (3 ไฟล์ html) ตั้งเป็น `https://boonruam-web.pages.dev` ถ้าเปลี่ยนโดเมนต้องแก้ทุกที่นี้
- CMS มีแท็บ "โซเชียล/ลิงก์" (คีย์ `socials`) — ต้อง deploy Edge Function ใหม่ทั้ง dev และ prod (เพิ่ม `socials` ใน `WEB_KEYS`)
- รูปเว็บเก็บใน repo แล้ว (ไม่พึ่ง Google Drive); รูปใน CMS ที่ยังเป็นลิงก์ Drive ให้เปลี่ยนเป็น `https://<โดเมนเว็บ>/images/<ชื่อไฟล์>.webp`
- เพิ่มหน้า `website/about.html` (เกี่ยวกับเรา) + แท็บ CMS: "เกี่ยวกับเรา" (key `about`), "ประวัติ/ไทม์ไลน์" (`timeline`), "คำถามที่พบบ่อย" (`faq`), "โซเชียล/ลิงก์" (`socials`) — **ต้อง deploy Edge Function ใหม่** (WEB_KEYS เพิ่ม socials/faq/timeline) ทั้ง dev และ prod
- ถ้าไม่ตั้งโซเชียลใน CMS เว็บจะสร้างไอคอน LINE/โทร/อีเมลจากแท็บ "ข้อมูลติดต่อ" ให้เอง
- CMS ช่องรูปมีปุ่ม "เลือกจากคลังรูปของเว็บ" (รายการใน `WEB_IMAGES` ของ `frontend/app.js`; เพิ่มไฟล์ใหม่ใน `website/images/` แล้วเพิ่มชื่อในรายการ) ใช้ `WEBSITE_URL` ใน `frontend/config.js` — **ตอน merge เข้า prod ต้องตั้งเป็น https://boonruam-web.pages.dev**
- เนื้อหาเว็บที่เก็บใน CMS แคชในเบราว์เซอร์ 5 นาที (sessionStorage) — บันทึกแล้วอาจต้องรอหรือเปิดแท็บใหม่
- **อัปโหลดรูปเว็บไซต์ (ทำแล้ว ยังไม่ได้ติดตั้ง):** migration `0005_site_images.sql` (bucket สาธารณะ `site-images` + ตาราง `site_images` + ปรับ `usage_stats`) และ Edge Function actions `listSiteImages/uploadSiteImage/importSiteImage/deleteSiteImage/cleanupSiteImages` — ต้องรัน SQL + deploy function ทั้ง dev/prod; CMS มีปุ่ม "อัปโหลดรูป" ในทุกช่องรูปและแท็บ "คลังรูป" (โควต้า 250 MB, ลบอัตโนมัติเมื่อเกิน 80% เฉพาะรูปที่ไม่ได้ใช้และเก่ากว่า 30 วัน) ดูแบบย่อที่ `docs/superpowers/specs/2026-12-13-site-image-upload-design.md`
- **CMS จัดตามหน้า → section (ทำแล้ว):** เมนูย่อยใต้ "เว็บไซต์ (CMS)" = หน้าแรก/บริการ/เกี่ยวกับเรา/ติดต่อ/ทั้งเว็บไซต์ แต่ละ section เป็นกล่องมี ➕เพิ่ม ✎แก้ 🗑ลบ ↑↓เรียง กดป้ายแสดง/ซ่อน และปุ่ม "ดูตัวอย่าง" ที่ฝังหน้าเว็บจริงด้วย `?preview=1` แล้วส่งข้อมูลที่ยังไม่บันทึกผ่าน postMessage (`site.js` โหมด PREVIEW; `website/_headers` อนุญาต frame-ancestors เฉพาะโดเมนแอป — ถ้าเปลี่ยนโดเมนแอปต้องแก้) เพิ่มตัวแก้ไข "ขั้นตอนการทำงาน" และ "ตัวเลขสถิติ"; ทดสอบด้วยข้อมูลจำลองเท่านั้น ยังไม่ได้ทดสอบกับ Supabase จริง

## อัปเดต 17 ธ.ค. 2026 (branch `dev`, ยังไม่แตะ prod/main)
**ทำแล้ว**
- **โลโก้/ไอคอน:** ใช้โลโก้จริงจากโฟลเดอร์ `image/` → `website/logo.svg` (ดำ), `frontend/logo-white.svg` (ขาว), `favicon.svg`, ไอคอน PNG (`apple-touch-icon.png` 180, `icon-192.png`, `icon-512.png`) ทั้งสองโฟลเดอร์ (สร้างด้วย `sharp`)
- **รูปจริง แทนรูป AI ทั้งหมด:** 13 รูป `website/images/svc-*.webp` (รายชื่อ/คำอธิบายอยู่ใน `WEB_IMAGES` ของ `frontend/app.js`); ข้อความแบนเนอร์/บริการ/ผลงานเขียนใหม่ให้ตรงกับรูป ตัดคำที่ยืนยันไม่ได้ (เช่น "15 ปี", "100%", "ผ่านเกณฑ์กรมโรงงาน", รับประกัน) — DB dev (`site_content`: services/posts/banners) ถูกเขียนใหม่ตรง ๆ ผ่าน SQL; **prod ยังเป็นข้อมูลเก่า**
- **การ์ดบริการแกลเลอรีหลายรูป** (Grid ≤4 รูป: `image_url`, `image_url2-4`), แบนเนอร์ ≤5 รูป; ฟอร์ม CMS แสดงรูปที่ 1 ก่อน แล้วกด "+ เพิ่มรูปที่ N" ทีละรูป พร้อมตัวนับ "ใช้อยู่ n / max" (`cmsImgSlots`)
- **CMS:** พรีวิวรูป `images/xxx.webp` ได้, รูปย่อในรายการ, เอาแท็บ "การ์ดบริการ" กับ "ปุ่มโซเชียลท้ายหน้า" ออกจากหน้าแรก
- **ตรวจ UI หลังบ้านบนมือถือ:** แถบเมนูล่าง, ตารางเป็นการ์ด, ตารางสิทธิ์ ฯลฯ
- **Role กำหนดเองได้:** หน้า "สิทธิ์การเข้าถึง" เป็น Data grid (แก้/ลบท้ายแถว, ปุ่ม + เพิ่ม Role มุมขวา). Role เก็บใน `app_settings` key `roles` (owner ล็อก), สิทธิ์ใน key `permissions`; actions ใหม่ `listRoles/saveRole/deleteRole`; **ลบ Role ไม่ได้ถ้ายังมีผู้ใช้** (ต้องย้ายผู้ใช้ก่อน — ตรวจทั้งหน้าจอและเซิร์ฟเวอร์); migration `0006_custom_roles.sql` เอา CHECK ของ `users.role` ออก; กฎพิเศษยังผูกกับ id `staff` (บันทึกได้เฉพาะรายจ่าย) และ owner/accountant (เห็นหมวดเงินเดือน)
- **ฟอร์ม:** เอา "ส่งทาง LINE" ออก (เหลือคัดลอกลิงก์/SMS), ดอกจันแดงอัตโนมัติจาก `required`, ข้อความผิดพลาดภาษาไทยใต้ช่อง (`fvEnhance/fvCheck/fvSet`, ปิด validation ของเบราว์เซอร์)
- **Pagination + เพดานข้อมูล:** helper `pgGet/pgHtml` (`data-pg`) ใช้กับโครงการ(10) ผู้ใช้(10) ประวัติ(30) รายการ CMS(8) ข้อความลูกค้า(10), รับ-จ่ายเดิม 20; `LIMITS` = ผู้ใช้ 50, Role 20, โครงการ 500, รับ-จ่าย 20,000 (ค่าเดียวกันในแอปและ Edge Function ฟังก์ชัน `capCheck`); เพดานรายการ CMS (`max`) ขยายแล้ว (แบนเนอร์ 10, บริการ 24, ผลงาน 60, FAQ 40 ฯลฯ)
- **เว็บไซต์แบ่งหน้าอัตโนมัติ:** `PER` ใน `website/site.js` (บริการ 6, ผลงาน 6, FAQ 8, ไทม์ไลน์ 10, บล็อกหน้าบริการ 4) — ถ้ารายการที่ "แสดง" เกินจะมีปุ่มเปลี่ยนหน้า (`nav.pg`); ยังไม่เคยเห็นปุ่มขึ้นจริงบน dev เพราะข้อมูลไม่เกินหน้า
- **UI สำหรับผู้สูงอายุ:** ปุ่ม 46px, ไอคอน Action 44px, สวิตช์/ช่องกรอก/ปุ่มหน้าใหญ่ขึ้น (CSS ท้าย `frontend/styles.css`)

**ต้องทำตอนขึ้น prod (ยังไม่ได้ทำ)**
1. รัน migrations `0005` และ `0006` บน prod; deploy Edge Function `api` ล่าสุด (มี `WEB_KEYS` ใหม่, roles, `capCheck`)
2. เขียนเนื้อหา CMS (services/posts/banners) ของ prod ให้เหมือน dev หรือเติมจาก "เติมรายการตัวอย่าง"
3. ขั้นตอน prod เดิม (ดูหัวข้อ "งานถัดไป" ข้อ 5) และ `WEBSITE_URL` ของ prod

**ค้าง/ข้อสังเกต**
- ข้อ 2 ของ "งานถัดไป" (รายการรับ-จ่ายไม่เข้า DB dev) ยังไม่ทราบสาเหตุ
- โฟลเดอร์ `image/` (ต้นฉบับรูป/โลโก้) ยังไม่ได้ commit เพราะไฟล์ใหญ่
- หน้า audit/usage/import ยังไม่ได้ตรวจ UI บนมือถือ; ปุ่มไอคอนนอกหน้า Role (รายการ CMS/ผู้ใช้) ยังเป็นไอคอนล้วน
- ข้อมูลติดต่อ/เกี่ยวกับเรา/FAQ ที่ผู้ใช้เขียนเองยังมีข้อความที่ยืนยันไม่ได้
- ทำงานบนเครื่องอื่น: อ่านไฟล์นี้ + `docs/DEPLOYMENT.md`; Edge Function deploy ทำได้ทั้งแดชบอร์ดและ Supabase MCP

## กันโปรเจกต์ Supabase ถูกพัก (Free plan พักเมื่อไม่มีการใช้งาน 7 วัน)
- ตั้ง **Cloudflare Worker `boonruam-keepalive`** (บัญชี Cloudflare ของเจ้าของ) มี cron `0 3 */2 * *` (UTC, วันที่คี่ของเดือน) ยิง `getSiteContent` ของ Edge Function ทั้ง dev (`semgbxlryrhozbrqnsvs`) และ prod (`ixyuirsuhxvceqfewntg`) — ฟังก์ชันนี้ query ตาราง `site_content` จริง จึงแตะฐานข้อมูล
- **ไม่ได้ใช้ GitHub Actions**: cron ของ Actions รันเฉพาะไฟล์บน default branch (`main` = production เดิม ห้ามแตะ) และ repo สาธารณะจะถูกปิด schedule เองถ้า 60 วันไม่มี commit
- ยังไม่มีหลักฐานว่า Supabase นับการเรียกนี้เป็น "activity" 100% — ให้เช็กในแดชบอร์ดว่าโปรเจกต์ไม่ถูก pause หลังผ่านไป >7 วัน; ถ้ายังถูกพัก ให้ลองยิงแบบ query ตรง (PostgREST) หรืออัปเกรด Pro
- Worker ไม่ได้เปิด URL สาธารณะ (รันเฉพาะตาม cron); ดู log ได้ที่ Cloudflare → Workers → boonruam-keepalive

## แก้ล็อกอินหลุดบ่อย (17 ธ.ค. 2026)
- สาเหตุ: แอปเก็บ ID Token ของ LINE ไว้ครั้งเดียวตอนเปิดแอป แต่ token นี้อายุแค่ ~1 ชั่วโมง → หมดแล้ว API ปฏิเสธ → ระบบสั่งล็อกอิน LINE ใหม่
- แก้: หลังล็อกอิน LINE ผ่านครั้งแรก Edge Function ออก **session ของระบบเอง** (HMAC-SHA256 ด้วย key ที่derive จาก `SUPABASE_SERVICE_ROLE_KEY`, อายุ 30 วัน ต่ออายุทุกครั้งที่เปิดแอป) เก็บใน `localStorage` คีย์ `bf_session`; ทุกคำขอยังโหลดผู้ใช้จาก DB จึงปิดใช้งาน/ลบผู้ใช้แล้วเข้าไม่ได้ทันที; ปุ่มออกจากระบบลบ session
- ถ้าหมุน service role key ของโปรเจกต์ session ทุกอันจะใช้ไม่ได้ (ต้องล็อกอินใหม่หนึ่งครั้ง) — ปกติ
- deploy แล้วบน dev (function v8); **prod ต้อง deploy function ล่าสุดตอนขึ้น prod**
