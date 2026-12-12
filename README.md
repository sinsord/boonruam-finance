# ระบบบริหารการเงินภายในบริษัท บุญรวมการช่าง จำกัด

หน้าเว็บ (Frontend) ของระบบการเงิน ใช้ร่วมกับแบ็กเอนด์ Google Apps Script + Google Sheet

## วิธีเปิดใช้งาน

เปิดผ่านลิงก์ LIFF ในแอป LINE: https://liff.line.me/2013026541-V9mD6IOR

(หน้าเว็บโฮสต์ที่ https://sinsord.github.io/boonruam-finance/ แต่ต้องเข้าผ่านลิงก์ LIFF เพื่อล็อกอินด้วย LINE)

## โครงสร้าง

- `frontend/` — index.html, styles.css, app.js, config.js (ค่า LIFF_ID และ API_URL)
- `website/` — เว็บไซต์สาธารณะของบริษัท (index/services/contact) ดึงเนื้อหาจาก CMS ผ่าน `site-config.js` — เป็นไซต์แยกโดเมนจากระบบหลังบ้าน
- `backend/WebsiteExt.gs` — ส่วนเพิ่มแบ็กเอนด์ของ CMS และฟอร์มติดต่อ (ดู `backend/README.md`)
- `.github/workflows/pages.yml` — deploy โฟลเดอร์ `frontend` ขึ้น GitHub Pages อัตโนมัติเมื่อ push เข้า `main`

## สิทธิ์การใช้งาน

| บทบาท | สิทธิ์ |
|---|---|
| เจ้าของระบบ | ทุกเมนู รวมจัดการผู้ใช้ |
| ฝ่ายบัญชี | บันทึก/แก้/ลบรายการ จัดการงาน นำเข้า Excel ดูประวัติ |
| พนักงาน | เพิ่มได้เฉพาะรายจ่าย ดูภาพรวม ไม่เห็นหมวดเงินเดือน |
| ผู้ดูข้อมูล | ดูอย่างเดียว |

ผู้จัดทำ: Wasin Saibuakham
