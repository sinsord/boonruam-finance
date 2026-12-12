/**
 * ส่วนเพิ่มแบ็กเอนด์: เว็บไซต์บริษัท (CMS + ฟอร์มติดต่อ)
 * ผู้จัดทำ: Wasin Saibuakham
 *
 * ติดตั้ง (ดู backend/README.md):
 *  1) สร้างไฟล์ WebsiteExt.gs ใน Apps Script แล้ววางโค้ดนี้
 *  2) แก้ Code.gs (ใช้ cfg_ / json_ / route_ เดิม):
 *     doGet(e):  var pub = handleWebsitePublic_((e && e.parameter || {}).action, {}); if (pub.handled) return json_({ ok: true, data: pub.data });
 *     doPost: หลัง JSON.parse body และก่อน verifyLineIdToken_:
 *               var pub = handleWebsitePublic_(body.action, body.payload || {}); if (pub.handled) return json_({ ok: true, data: pub.data });
 *     route_ ใน default: var ext = handleWebsiteExt_(action, p, user); if (ext.handled) return ext.data;
 *  3) Deploy > Manage deployments > New version
 */
var WEB_EXT = { CONTENT: 'SiteContent', MESSAGES: 'ContactMessages' };
var WEB_KEYS = { banners: 1, services: 1, posts: 1, contact: 1, seo: 1, stats: 1, about: 1, process: 1 };
var WEB_MSG_HEADERS = ['id', 'created_at', 'name', 'phone', 'company', 'type', 'message', 'status'];

function webSheet_(name, headers) {
  var ss = SpreadsheetApp.openById(cfg_('SHEET_ID')), sh = ss.getSheetByName(name);
  if (!sh) { sh = ss.insertSheet(name); sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold'); sh.setFrozenRows(1); }
  return sh;
}
function webReadContent_(publicOnly) {
  var sh = webSheet_(WEB_EXT.CONTENT, ['key', 'value', 'updated_at', 'updated_by']), vals = sh.getDataRange().getValues(), out = {};
  for (var i = 1; i < vals.length; i++) {
    try {
      var v = JSON.parse(vals[i][1]);
      if (publicOnly && Array.isArray(v)) v = v.filter(function (x) { return !(x && (x.active === false || x.active === 'false')); });
      out[vals[i][0]] = v;
    } catch (e) { /* ข้ามแถวเสีย */ }
  }
  return out;
}

// ไม่ต้องล็อกอิน: อ่านเนื้อหาที่เผยแพร่ + รับฟอร์มติดต่อ
function handleWebsitePublic_(action, p) {
  p = p || {};
  if (action === 'getSiteContent') return { handled: true, data: webReadContent_(true) };
  if (action === 'submitContact') {
    var name = String(p.name || '').trim().slice(0, 120), phone = String(p.phone || '').trim().slice(0, 40);
    if (!name || !phone) throw new Error('กรุณากรอกชื่อและเบอร์โทร');
    var cache = CacheService.getScriptCache(), n = Number(cache.get('contact_rate') || 0);
    if (n >= 10) throw new Error('มีการส่งข้อความถี่เกินไป กรุณาลองใหม่ภายหลัง');
    cache.put('contact_rate', String(n + 1), 600);
    var lock = LockService.getScriptLock(); lock.waitLock(15000);
    try {
      var sh = webSheet_(WEB_EXT.MESSAGES, WEB_MSG_HEADERS);
      // กันสูตรชีต (formula injection): นำหน้าด้วย ' ถ้าขึ้นต้นด้วยอักขระสูตร
      var safe = function (s, max) { s = String(s || '').slice(0, max); return /^[=+\-@]/.test(s) ? "'" + s : s; };
      sh.appendRow([Utilities.getUuid(), new Date(), safe(name, 120), safe(phone, 40), safe(p.company, 160), safe(p.type, 60), safe(p.message, 2000), 'new']);
    } finally { lock.releaseLock(); }
    return { handled: true, data: { sent: true } };
  }
  return { handled: false };
}

// ต้องล็อกอิน: จัดการเนื้อหา (เจ้าของ/ฝ่ายบัญชี)
function handleWebsiteExt_(action, p, me) {
  p = p || {};
  var acts = { getSiteContentAdmin: 1, saveSiteContent: 1, listContactMessages: 1, setContactStatus: 1 };
  if (!acts[action]) return { handled: false };
  if (!me || (me.role !== 'owner' && me.role !== 'accountant')) throw new Error('ไม่มีสิทธิ์ดำเนินการนี้');
  if (action === 'getSiteContentAdmin') return { handled: true, data: webReadContent_(false) };
  if (action === 'listContactMessages') {
    var v = webSheet_(WEB_EXT.MESSAGES, WEB_MSG_HEADERS).getDataRange().getValues(), rows = [];
    for (var i = v.length - 1; i >= 1 && rows.length < 200; i--) { var o = {}; WEB_MSG_HEADERS.forEach(function (h, j) { o[h] = v[i][j]; }); rows.push(o); }
    return { handled: true, data: rows };
  }
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    if (action === 'setContactStatus') {
      var sh2 = webSheet_(WEB_EXT.MESSAGES, WEB_MSG_HEADERS), v2 = sh2.getDataRange().getValues();
      for (var k = 1; k < v2.length; k++) if (String(v2[k][0]) === String(p.id)) { sh2.getRange(k + 1, 8).setValue(p.status === 'done' ? 'done' : 'new'); break; }
      return { handled: true, data: true };
    }
    if (!WEB_KEYS[p.key]) throw new Error('ไม่รู้จักหมวดเนื้อหา');
    var json = JSON.stringify(p.value);
    if (json.length > 45000) throw new Error('เนื้อหาใหญ่เกินไป');
    var sh = webSheet_(WEB_EXT.CONTENT, ['key', 'value', 'updated_at', 'updated_by']), vals = sh.getDataRange().getValues(), row = -1;
    for (var i = 1; i < vals.length; i++) if (vals[i][0] === p.key) { row = i + 1; break; }
    var rec = [p.key, json, new Date(), me.display_name || me.name || me.id];
    if (row > 0) sh.getRange(row, 1, 1, 4).setValues([rec]); else sh.appendRow(rec);
    return { handled: true, data: true };
  } finally { lock.releaseLock(); }
}
