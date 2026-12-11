/**
 * ส่วนเพิ่มแบ็กเอนด์: ทีมงานโครงการ + เอกสารโครงการ
 * ผู้จัดทำ: Wasin Saibuakham
 *
 * วิธีติดตั้ง (ดู backend/README.md):
 *  1) สร้างไฟล์ใหม่ใน Apps Script ชื่อ ProjectExt.gs แล้ววางโค้ดนี้ทั้งหมด
 *  2) ในฟังก์ชันที่ route action ของคุณ (หลังตรวจ idToken และได้ me แล้ว)
 *     ก่อนบรรทัด "unknown action" ให้เพิ่ม:
 *        var ext = handleProjectExt_(action, payload, me);
 *        if (ext.handled) { <ตอบกลับ { ok:true, me:me, data: ext.data } ตามรูปแบบเดิมของคุณ> }
 *  3) Deploy > Manage deployments > แก้ไข > New version (ต้องกดอนุญาตสิทธิ์ Drive เมื่อถามครั้งแรก)
 *
 * me ต้องมีฟิลด์ id, name, role  (owner / accountant / staff / viewer)
 */
var PROJECT_EXT = {
  SHEET_ID: '14DEKUMe43EO-1uCbHg_eCWlXIVP83zF4jPpWjlSM-xM',
  MEMBERS_SHEET: 'ProjectMembers',
  DOCS_SHEET: 'ProjectDocs',
  FOLDER_NAME: 'BoonruamFinance_ProjectDocs',
  MAX_UPLOAD_BYTES: 8 * 1024 * 1024
};
var PM_MEMBER_HEADERS = ['id', 'project_id', 'name', 'position', 'daily_wage', 'days', 'note', 'created_at', 'created_by'];
var PM_DOC_HEADERS = ['id', 'project_id', 'name', 'type', 'url', 'file_id', 'created_at', 'created_by'];

function handleProjectExt_(action, p, me) {
  p = p || {};
  var writeActions = {
    addProjectMember: 1, updateProjectMember: 1, deleteProjectMember: 1, importProjectMembers: 1,
    addProjectDoc: 1, uploadProjectDoc: 1, deleteProjectDoc: 1
  };
  var readActions = { listProjectMembers: 1, listProjectDocs: 1 };
  if (!writeActions[action] && !readActions[action]) return { handled: false };
  if (!me || !me.role) throw new Error('ไม่พบข้อมูลผู้ใช้');
  if (writeActions[action] && me.role !== 'owner' && me.role !== 'accountant') throw new Error('ไม่มีสิทธิ์ดำเนินการนี้');
  if (me.role === 'pending') throw new Error('บัญชีรอการอนุมัติ');

  var lock = LockService.getScriptLock();
  var data;
  if (writeActions[action]) lock.waitLock(20000);
  try {
    switch (action) {
      case 'listProjectMembers': data = pmList_(PROJECT_EXT.MEMBERS_SHEET, PM_MEMBER_HEADERS, p.project_id); break;
      case 'listProjectDocs': data = pmList_(PROJECT_EXT.DOCS_SHEET, PM_DOC_HEADERS, p.project_id); break;
      case 'addProjectMember': data = pmAddMember_(p, me); break;
      case 'updateProjectMember': data = pmUpdateMember_(p, me); break;
      case 'deleteProjectMember': data = pmDeleteRow_(PROJECT_EXT.MEMBERS_SHEET, PM_MEMBER_HEADERS, p.id, me, 'deleteProjectMember'); break;
      case 'importProjectMembers': data = pmImportMembers_(p, me); break;
      case 'addProjectDoc': data = pmAddDoc_(p, me, null); break;
      case 'uploadProjectDoc': data = pmUpload_(p, me); break;
      case 'deleteProjectDoc': data = pmDeleteDoc_(p, me); break;
    }
  } finally {
    if (writeActions[action]) lock.releaseLock();
  }
  return { handled: true, data: data };
}

// ---------- ตัวช่วยชีต ----------
function pmSheet_(name, headers) {
  var ss = SpreadsheetApp.openById(PROJECT_EXT.SHEET_ID);
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}
function pmRows_(name, headers) {
  var sh = pmSheet_(name, headers);
  var last = sh.getLastRow();
  if (last < 2) return [];
  var vals = sh.getRange(2, 1, last - 1, headers.length).getValues();
  return vals.map(function (r) {
    var o = {};
    headers.forEach(function (h, i) { o[h] = r[i] instanceof Date ? Utilities.formatDate(r[i], 'Asia/Bangkok', "yyyy-MM-dd'T'HH:mm:ss") : r[i]; });
    return o;
  });
}
function pmList_(name, headers, projectId) {
  var rows = pmRows_(name, headers);
  if (projectId) rows = rows.filter(function (r) { return String(r.project_id) === String(projectId); });
  return rows;
}
function pmNewId_(prefix) { return prefix + '_' + Utilities.getUuid().replace(/-/g, '').slice(0, 10); }
function pmNow_() { return Utilities.formatDate(new Date(), 'Asia/Bangkok', "yyyy-MM-dd'T'HH:mm:ss"); }
function pmNum_(v) { var n = Number(String(v == null ? '' : v).replace(/,/g, '')); return isFinite(n) ? n : 0; }
function pmStr_(v, max) { return String(v == null ? '' : v).slice(0, max || 500); }
function pmAudit_(me, action, entity, entityId, detail) {
  try {
    var ss = SpreadsheetApp.openById(PROJECT_EXT.SHEET_ID);
    var sh = ss.getSheetByName('Audit') || ss.getSheetByName('AuditLog') || ss.getSheetByName('audit');
    if (sh) sh.appendRow([pmNow_(), me.name || me.id, action, entity, entityId, pmStr_(detail, 300)]);
  } catch (e) { /* audit ไม่ควรทำให้คำสั่งหลักล้มเหลว */ }
}
function pmProjectExists_(projectId) {
  var ss = SpreadsheetApp.openById(PROJECT_EXT.SHEET_ID);
  var sh = ss.getSheetByName('Projects') || ss.getSheetByName('projects');
  if (!sh) return true; // ไม่รู้ชื่อชีตโครงการ ข้ามการตรวจ
  var last = sh.getLastRow();
  if (last < 2) return false;
  var ids = sh.getRange(2, 1, last - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) if (String(ids[i][0]) === String(projectId)) return true;
  return false;
}
function pmRequireProject_(projectId) {
  if (!projectId) throw new Error('ไม่ระบุโครงการ');
  if (!pmProjectExists_(projectId)) throw new Error('ไม่พบโครงการ');
}

// ---------- ทีมงาน ----------
function pmMemberRow_(p, id, me) {
  var name = pmStr_(p.name, 120).trim();
  if (!name) throw new Error('กรุณาใส่ชื่อ');
  return [id, p.project_id, name, pmStr_(p.position, 80), pmNum_(p.daily_wage), pmNum_(p.days), pmStr_(p.note, 300), pmNow_(), me.name || me.id];
}
function pmAddMember_(p, me) {
  pmRequireProject_(p.project_id);
  var id = pmNewId_('pm');
  pmSheet_(PROJECT_EXT.MEMBERS_SHEET, PM_MEMBER_HEADERS).appendRow(pmMemberRow_(p, id, me));
  pmAudit_(me, 'addProjectMember', 'project', p.project_id, p.name);
  return { id: id };
}
function pmFindRow_(sh, id) {
  var last = sh.getLastRow();
  if (last < 2) return -1;
  var ids = sh.getRange(2, 1, last - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) if (String(ids[i][0]) === String(id)) return i + 2;
  return -1;
}
function pmUpdateMember_(p, me) {
  var sh = pmSheet_(PROJECT_EXT.MEMBERS_SHEET, PM_MEMBER_HEADERS);
  var row = pmFindRow_(sh, p.id);
  if (row < 0) throw new Error('ไม่พบรายชื่อ');
  var old = sh.getRange(row, 1, 1, PM_MEMBER_HEADERS.length).getValues()[0];
  var merged = {
    project_id: old[1], name: p.name != null ? p.name : old[2], position: p.position != null ? p.position : old[3],
    daily_wage: p.daily_wage != null ? p.daily_wage : old[4], days: p.days != null ? p.days : old[5], note: p.note != null ? p.note : old[6]
  };
  var nr = pmMemberRow_(merged, old[0], me);
  nr[7] = old[7]; nr[8] = old[8];
  sh.getRange(row, 1, 1, nr.length).setValues([nr]);
  pmAudit_(me, 'updateProjectMember', 'project', old[1], merged.name);
  return { id: p.id };
}
function pmDeleteRow_(sheetName, headers, id, me, action) {
  var sh = pmSheet_(sheetName, headers);
  var row = pmFindRow_(sh, id);
  if (row < 0) throw new Error('ไม่พบรายการ');
  var projectId = sh.getRange(row, 2).getValue();
  sh.deleteRow(row);
  pmAudit_(me, action, 'project', projectId, id);
  return { id: id };
}
function pmImportMembers_(p, me) {
  pmRequireProject_(p.project_id);
  var rows = p.rows || [];
  if (!rows.length) throw new Error('ไม่มีข้อมูลให้นำเข้า');
  if (rows.length > 500) throw new Error('นำเข้าได้ครั้งละไม่เกิน 500 แถว');
  var out = rows.map(function (r) {
    return pmMemberRow_({ project_id: p.project_id, name: r.name, position: r.position, daily_wage: r.daily_wage, days: r.days, note: r.note }, pmNewId_('pm'), me);
  });
  var sh = pmSheet_(PROJECT_EXT.MEMBERS_SHEET, PM_MEMBER_HEADERS);
  sh.getRange(sh.getLastRow() + 1, 1, out.length, PM_MEMBER_HEADERS.length).setValues(out);
  pmAudit_(me, 'importProjectMembers', 'project', p.project_id, out.length + ' แถว');
  return { count: out.length };
}

// ---------- เอกสาร ----------
function pmAddDoc_(p, me, fileId) {
  pmRequireProject_(p.project_id);
  var name = pmStr_(p.name, 200).trim();
  var url = pmStr_(p.url, 1000).trim();
  if (!name) throw new Error('กรุณาใส่ชื่อเอกสาร');
  if (!/^https?:\/\//i.test(url)) throw new Error('ลิงก์ต้องขึ้นต้นด้วย http:// หรือ https://');
  var id = pmNewId_('pd');
  pmSheet_(PROJECT_EXT.DOCS_SHEET, PM_DOC_HEADERS).appendRow([id, p.project_id, name, pmStr_(p.type, 60), url, fileId || '', pmNow_(), me.name || me.id]);
  pmAudit_(me, 'addProjectDoc', 'project', p.project_id, name);
  return { id: id, url: url };
}
function pmFolder_() {
  var it = DriveApp.getFoldersByName(PROJECT_EXT.FOLDER_NAME);
  return it.hasNext() ? it.next() : DriveApp.createFolder(PROJECT_EXT.FOLDER_NAME);
}
function pmUpload_(p, me) {
  pmRequireProject_(p.project_id);
  if (!p.data_base64) throw new Error('ไม่มีไฟล์');
  var bytes = Utilities.base64Decode(p.data_base64);
  if (bytes.length > PROJECT_EXT.MAX_UPLOAD_BYTES) throw new Error('ไฟล์ใหญ่เกินไป (สูงสุด 8 MB)');
  var fname = pmStr_(p.filename || p.name, 150).replace(/[\\\/:*?"<>|]/g, '_');
  var blob = Utilities.newBlob(bytes, pmStr_(p.mime, 100) || 'application/octet-stream', fname);
  var file = pmFolder_().createFile(blob); // เก็บเป็นส่วนตัวใน Drive ของเจ้าของสคริปต์ (ผู้เปิดลิงก์ต้องมีสิทธิ์ใน Drive นั้น)
  return pmAddDoc_({ project_id: p.project_id, name: p.name || fname, type: p.type, url: file.getUrl() }, me, file.getId());
}
function pmDeleteDoc_(p, me) {
  var sh = pmSheet_(PROJECT_EXT.DOCS_SHEET, PM_DOC_HEADERS);
  var row = pmFindRow_(sh, p.id);
  if (row < 0) throw new Error('ไม่พบเอกสาร');
  var fileId = sh.getRange(row, 6).getValue();
  var projectId = sh.getRange(row, 2).getValue();
  sh.deleteRow(row);
  if (fileId) { try { DriveApp.getFileById(fileId).setTrashed(true); } catch (e) { /* ไฟล์อาจถูกลบไปแล้ว */ } }
  pmAudit_(me, 'deleteProjectDoc', 'project', projectId, p.id);
  return { id: p.id };
}
