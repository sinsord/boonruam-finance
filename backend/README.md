# ส่วนเพิ่มแบ็กเอนด์: ทีมงาน + เอกสารโครงการ

หน้า "จัดการโครงการ" ต้องการ action เพิ่มจากแบ็กเอนด์เดิม ถ้ายังไม่ติดตั้ง หน้าเว็บยังใช้งานส่วนสรุปมูลค่า/ต้นทุน/กำไรและรายรับ-จ่ายได้ปกติ ส่วนทีมงานและเอกสารจะแสดงข้อความว่ายังใช้ไม่ได้

## ติดตั้ง
1. เปิด Apps Script ของระบบ → เพิ่มไฟล์ `ProjectExt.gs` แล้ววางโค้ดจาก `backend/ProjectExt.gs`
2. ในฟังก์ชัน route action เดิม (หลังตรวจ idToken ได้ `me` แล้ว ก่อนตอบ unknown action) เพิ่ม

   ```js
   var ext = handleProjectExt_(action, payload, me);
   if (ext.handled) return <ตอบ { ok:true, me:me, data: ext.data } ตามรูปแบบเดิม>;
   ```
3. Deploy → Manage deployments → แก้ deployment เดิม → New version (กดอนุญาตสิทธิ์ Drive ครั้งแรก URL เดิมไม่เปลี่ยน)
4. ชีต `ProjectMembers` และ `ProjectDocs` จะถูกสร้างอัตโนมัติ

## Action ที่เพิ่ม
| action | สิทธิ์ | payload |
|---|---|---|
| listProjectMembers / listProjectDocs | ทุก role | `{project_id?}` |
| addProjectMember / updateProjectMember | owner, accountant | name, position, daily_wage, days, note |
| deleteProjectMember / deleteProjectDoc | owner, accountant | `{id}` |
| importProjectMembers | owner, accountant | `{project_id, rows}` |
| addProjectDoc | owner, accountant | `{project_id, name, type, url}` |
| uploadProjectDoc | owner, accountant | `{project_id, name, filename, type, mime, data_base64}` (ไม่เกิน 8 MB) |

หมายเหตุ: ไฟล์ที่อัปโหลดเก็บใน Drive ของเจ้าของสคริปต์ (โฟลเดอร์ `BoonruamFinance_ProjectDocs`) ผู้ที่เปิดลิงก์ต้องมีสิทธิ์เข้าถึงไฟล์นั้นใน Drive

ผู้จัดทำ: Wasin Saibuakham
