// API ระบบบริหารการเงิน บุญรวมการช่าง — Supabase Edge Function (แทน Google Apps Script)
// คงรูปแบบเดิม: POST { idToken, action, payload } → { ok, me, data } | { ok:false, error, code }
// สาธารณะ (ไม่ต้องล็อกอิน): getSiteContent (GET ?action= หรือ POST), submitContact
// Secrets ที่ต้องตั้ง: LINE_CHANNEL_ID  (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY มีให้อัตโนมัติ)
import { createClient } from 'npm:@supabase/supabase-js@2';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type, authorization, apikey, x-client-info', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
const out = (o: unknown) => new Response(JSON.stringify(o), { headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8' } });

const SENSITIVE = 'เงินเดือน';
type U = { line_user_id: string; display_name: string; picture_url: string; role: string; is_active: boolean };
class Fail extends Error { code?: string; constructor(m: string, code?: string) { super(m); this.code = code; } }

// ---------- ตัวช่วย ----------
const uid = (p: string) => p + '_' + crypto.randomUUID().replace(/-/g, '').slice(0, 8);
const num = (v: unknown) => { const n = Number(String(v ?? '').replace(/,/g, '')); return isFinite(n) ? n : 0; };
const str = (v: unknown, max = 500) => String(v ?? '').slice(0, max);
const dateOrNull = (v: unknown) => { const s = String(v ?? '').slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null; };
const dstr = (v: unknown) => (v ? String(v).slice(0, 10) : '');
// deno-lint-ignore no-explicit-any
const must = <T = any>(r: { data: unknown; error: { message: string } | null }): T => { if (r.error) throw new Fail(r.error.message); return r.data as T; };
const bkk = (iso: string) => new Date(iso).toLocaleString('sv-SE', { timeZone: 'Asia/Bangkok' }).replace(' ', 'T');
const isOwnerOrAcc = (u: U) => u.role === 'owner' || u.role === 'accountant';
function need(u: U, roles: string[]) { if (!roles.includes(u.role)) throw new Fail('สิทธิ์ไม่พอสำหรับการทำรายการนี้'); }
const publicUser = (u: U) => ({ id: u.line_user_id, name: u.display_name, picture: u.picture_url, role: u.role });

// Supabase จำกัด 1,000 แถวต่อคำขอ — ดึงทีละหน้า
// deno-lint-ignore no-explicit-any
async function fetchAll<T>(page: (a: number, b: number) => PromiseLike<any>): Promise<T[]> {
  const rows: T[] = [];
  for (let a = 0; ; a += 1000) {
    const d = (must(await page(a, a + 999)) || []) as T[];
    rows.push(...d);
    if (d.length < 1000) break;
  }
  return rows;
}
async function audit(u: { display_name: string }, action: string, entity: string, entityId: string, detail = '') {
  await db.from('audit_log').insert({ user_name: u.display_name || '-', action, entity, entity_id: entityId || '', detail: str(detail, 500) });
}

// ---------- LINE + ผู้ใช้ ----------
async function verifyLine(idToken: string) {
  if (!idToken) return null;
  const r = await fetch('https://api.line.me/oauth2/v2.1/verify', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ id_token: idToken, client_id: Deno.env.get('LINE_CHANNEL_ID') || '' }),
  });
  if (!r.ok) return null;
  const p = await r.json();
  return { userId: p.sub as string, name: (p.name || '') as string, picture: (p.picture || '') as string };
}
async function resolveUser(line: { userId: string; name: string; picture: string }): Promise<U | null> {
  const ex = must<U | null>(await db.from('users').select('*').eq('line_user_id', line.userId).maybeSingle());
  if (ex) {
    const patch: Record<string, string> = {};
    if (line.name && ex.display_name !== line.name) patch.display_name = line.name;
    if (line.picture && ex.picture_url !== line.picture) patch.picture_url = line.picture;
    if (Object.keys(patch).length) await db.from('users').update(patch).eq('line_user_id', ex.line_user_id);
    return ex.is_active ? { ...ex, ...patch } : null;
  }
  const { count } = await db.from('users').select('line_user_id', { count: 'exact', head: true }).eq('is_active', true);
  if (!count) {
    const owner = { line_user_id: line.userId, display_name: line.name || 'เจ้าของระบบ', picture_url: line.picture, role: 'owner', is_active: true };
    must(await db.from('users').insert(owner));
    await audit(owner, 'bootstrap', 'user', line.userId, 'ตั้งเป็นเจ้าของระบบอัตโนมัติ (ล็อกอินคนแรก)');
    return owner;
  }
  await db.from('users').insert({ line_user_id: line.userId, display_name: line.name, picture_url: line.picture, role: 'viewer', is_active: false });
  return null;
}

// ---------- รายการรับ-จ่าย ----------
type Tx = { id: string; date: string; type: string; category: string; amount: number; description: string; project_id: string | null; receipt_url: string; created_by: string };
// deno-lint-ignore no-explicit-any
function txScope(q: any, u: U) {
  if (!isOwnerOrAcc(u)) q = q.neq('category', SENSITIVE);
  if (u.role === 'staff') q = q.eq('type', 'expense');
  return q;
}
const txOut = (t: Tx) => ({ id: t.id, date: dstr(t.date), type: t.type, category: t.category, amount: Number(t.amount) || 0, description: t.description, project_id: t.project_id || '', receipt_url: t.receipt_url, created_by: t.created_by });

async function listTransactions(p: Record<string, unknown>, u: U) {
  const rows = await fetchAll<Tx>((a, b) => {
    let q = txScope(db.from('transactions').select('*'), u);
    if (p.type) q = q.eq('type', p.type);
    if (p.category) q = q.eq('category', p.category);
    if (p.project_id) q = q.eq('project_id', p.project_id);
    if (p.from) q = q.gte('date', p.from);
    if (p.to) q = q.lte('date', p.to);
    if (p.q) q = q.ilike('description', '%' + String(p.q).replace(/[%_,()]/g, ' ') + '%');
    return q.order('date', { ascending: false }).order('id').range(a, b);
  });
  return rows.map(txOut);
}
async function addTransaction(p: Record<string, unknown>, u: U) {
  if (u.role === 'staff' && p.type !== 'expense') throw new Fail('พนักงานบันทึกได้เฉพาะรายจ่าย');
  need(u, ['owner', 'accountant', 'staff']);
  if (p.type !== 'income' && p.type !== 'expense') throw new Fail('ประเภทไม่ถูกต้อง');
  const date = dateOrNull(p.date); if (!date) throw new Fail('วันที่ไม่ถูกต้อง');
  if (u.role === 'staff' && str(p.category) === SENSITIVE) throw new Fail('สิทธิ์ไม่พอสำหรับการทำรายการนี้');
  const id = uid('tx');
  must(await db.from('transactions').insert({ id, date, type: p.type, category: str(p.category, 120), amount: num(p.amount), description: str(p.description, 1000), project_id: p.project_id || null, receipt_url: str(p.receipt_url, 1000), created_by: u.display_name }));
  await audit(u, 'add', 'transaction', id, (p.type === 'income' ? 'รับ ' : 'จ่าย ') + str(p.category, 120) + ' ' + num(p.amount) + ' บาท');
  return { id };
}
async function updateTransaction(p: Record<string, unknown>, u: U) {
  need(u, ['owner', 'accountant']);
  const patch: Record<string, unknown> = {};
  for (const f of ['date', 'type', 'category', 'description', 'receipt_url']) if (p[f] !== undefined) patch[f] = f === 'date' ? dateOrNull(p[f]) : p[f];
  if (p.amount !== undefined) patch.amount = num(p.amount);
  if (p.project_id !== undefined) patch.project_id = p.project_id || null;
  const r = must<unknown[]>(await db.from('transactions').update(patch).eq('id', p.id).select('id'));
  if (!r.length) throw new Fail('ไม่พบรายการ');
  await audit(u, 'update', 'transaction', String(p.id), 'แก้ไขรายการ');
  return { id: p.id };
}
async function deleteTransaction(p: Record<string, unknown>, u: U) {
  need(u, ['owner', 'accountant']);
  const r = must<unknown[]>(await db.from('transactions').delete().eq('id', p.id).select('id'));
  if (!r.length) throw new Fail('ไม่พบรายการ');
  await audit(u, 'delete', 'transaction', String(p.id), 'ลบรายการ');
  return { id: p.id };
}
async function importTransactions(p: Record<string, unknown>, u: U) {
  need(u, ['owner', 'accountant']);
  const rows = ((p.rows as Record<string, unknown>[]) || []).filter((r) => dateOrNull(r.date) && r.amount);
  if (rows.length > 2000) throw new Fail('นำเข้าได้ครั้งละไม่เกิน 2,000 แถว');
  const batch = uid('imp');
  if (rows.length) must(await db.from('transactions').insert(rows.map((r) => ({
    id: uid('tx'), date: dateOrNull(r.date), type: r.type === 'income' ? 'income' : 'expense', category: str(r.category || 'อื่นๆ', 120), amount: num(r.amount),
    description: str(r.description, 1000), project_id: r.project_id || null, created_by: u.display_name,
  }))));
  await db.from('import_batches').insert({ id: batch, filename: str(p.filename, 200), file_url: str(p.file_url, 1000), uploaded_by: u.display_name, row_count: rows.length });
  await audit(u, 'import', 'transaction', batch, 'นำเข้า Excel ' + rows.length + ' รายการ จากไฟล์ ' + str(p.filename, 200));
  return { imported: rows.length };
}

// ---------- โครงการ ----------
type Pj = { id: string; name: string; customer: string; po_number: string; contract_value: number; status: string; onsite_start_date: string | null; end_date: string | null; start_date: string | null };
type Agg = { income: number; expense: number; byCat: Record<string, number> };
async function profitMap() {
  const rows = await fetchAll<{ project_id: string; type: string; category: string; amount: number }>((a, b) =>
    db.from('transactions').select('project_id,type,category,amount').not('project_id', 'is', null).order('id').range(a, b));
  const m: Record<string, Agg> = {};
  for (const t of rows) {
    const x = (m[t.project_id] ||= { income: 0, expense: 0, byCat: {} });
    const amt = Number(t.amount) || 0;
    if (t.type === 'income') x.income += amt; else { x.expense += amt; x.byCat[t.category] = (x.byCat[t.category] || 0) + amt; }
  }
  return m;
}
const pf = (id: string, x?: Agg) => {
  const income = x?.income || 0, expense = x?.expense || 0, profit = income - expense;
  return { project_id: id, income, expense, profit, margin: income > 0 ? profit / income : 0, expense_by_category: x?.byCat || {} };
};
async function listProjects() {
  const projects = must<Pj[]>(await db.from('projects').select('*').order('created_at'));
  const m = await profitMap();
  return projects.map((p) => {
    const f = pf(p.id, m[p.id]);
    return { id: p.id, name: p.name, customer: p.customer, po_number: p.po_number, contract_value: Number(p.contract_value) || 0, status: p.status, onsite_start_date: dstr(p.onsite_start_date), end_date: dstr(p.end_date), start_date: dstr(p.start_date), income: f.income, expense: f.expense, profit: f.profit, margin: f.margin };
  });
}
async function projectProfit(id: string) { return pf(id, (await profitMap())[id]); }
async function addProject(p: Record<string, unknown>, u: U) {
  need(u, ['owner', 'accountant']);
  if (!str(p.name).trim()) throw new Fail('กรุณาใส่ชื่องาน');
  const id = uid('prj');
  must(await db.from('projects').insert({ id, name: str(p.name, 200), customer: str(p.customer, 200), po_number: str(p.po_number, 100), contract_value: num(p.contract_value), status: str(p.status || 'open', 50), onsite_start_date: dateOrNull(p.onsite_start_date), end_date: dateOrNull(p.end_date), start_date: dateOrNull(p.start_date), note: str(p.note, 1000), po_file_url: str(p.po_file_url, 1000), created_by: u.display_name }));
  await audit(u, 'add', 'project', id, 'สร้างงาน ' + str(p.name, 200));
  return { id };
}
async function updateProject(p: Record<string, unknown>, u: U) {
  need(u, ['owner', 'accountant']);
  const patch: Record<string, unknown> = {};
  for (const f of ['name', 'customer', 'po_number', 'status', 'note', 'po_file_url']) if (p[f] !== undefined) patch[f] = str(p[f], 1000);
  if (p.contract_value !== undefined) patch.contract_value = num(p.contract_value);
  for (const f of ['onsite_start_date', 'end_date', 'start_date']) if (p[f] !== undefined) patch[f] = dateOrNull(p[f]);
  const r = must<unknown[]>(await db.from('projects').update(patch).eq('id', p.id).select('id'));
  if (!r.length) throw new Fail('ไม่พบงาน');
  await audit(u, 'update', 'project', String(p.id), 'แก้ไขงาน');
  return { id: p.id };
}
async function requireProject(id: unknown) {
  if (!id) throw new Fail('ไม่ระบุโครงการ');
  const r = must(await db.from('projects').select('id').eq('id', id).maybeSingle());
  if (!r) throw new Fail('ไม่พบโครงการ');
}

// ---------- ทีมงาน / เอกสารโครงการ ----------
const memberRow = (p: Record<string, unknown>) => {
  const name = str(p.name, 120).trim(); if (!name) throw new Fail('กรุณาใส่ชื่อ');
  return { name, position: str(p.position, 80), daily_wage: num(p.daily_wage), days: num(p.days), note: str(p.note, 300) };
};
async function listMembers(p: Record<string, unknown>) {
  const rows = await fetchAll<Record<string, unknown>>((a, b) => { let q = db.from('project_members').select('*'); if (p.project_id) q = q.eq('project_id', p.project_id); return q.order('created_at').order('id').range(a, b); });
  return rows.map((r) => ({ ...r, daily_wage: Number(r.daily_wage), days: Number(r.days) }));
}
async function listDocs(p: Record<string, unknown>) {
  const rows = await fetchAll<{ id: string; file_path: string; url: string }>((a, b) => { let q = db.from('project_docs').select('*'); if (p.project_id) q = q.eq('project_id', p.project_id); return q.order('created_at').order('id').range(a, b); });
  const paths = rows.filter((r) => r.file_path).map((r) => r.file_path);
  const signed: Record<string, string> = {};
  if (paths.length) {
    const s = await db.storage.from('project-docs').createSignedUrls(paths, 21600);
    (s.data || []).forEach((d) => { if (d.path && d.signedUrl) signed[d.path] = d.signedUrl; });
  }
  return rows.map((r) => ({ ...r, url: r.file_path ? (signed[r.file_path] || '') : r.url }));
}
async function projectExt(action: string, p: Record<string, unknown>, u: U): Promise<unknown> {
  const write = ['addProjectMember', 'updateProjectMember', 'deleteProjectMember', 'importProjectMembers', 'addProjectDoc', 'uploadProjectDoc', 'deleteProjectDoc'];
  if (write.includes(action)) need(u, ['owner', 'accountant']);
  switch (action) {
    case 'listProjectMembers': return await listMembers(p);
    case 'listProjectDocs': return await listDocs(p);
    case 'addProjectMember': {
      await requireProject(p.project_id); const id = uid('pm');
      must(await db.from('project_members').insert({ id, project_id: p.project_id, ...memberRow(p), created_by: u.display_name }));
      await audit(u, action, 'project', String(p.project_id), str(p.name, 120)); return { id };
    }
    case 'updateProjectMember': {
      const old = must<Record<string, unknown> | null>(await db.from('project_members').select('*').eq('id', p.id).maybeSingle());
      if (!old) throw new Fail('ไม่พบรายชื่อ');
      const m = memberRow({ ...old, ...Object.fromEntries(Object.entries(p).filter(([, v]) => v != null)) });
      must(await db.from('project_members').update(m).eq('id', p.id));
      await audit(u, action, 'project', String(old.project_id), m.name); return { id: p.id };
    }
    case 'deleteProjectMember': {
      const r = must<{ project_id: string }[]>(await db.from('project_members').delete().eq('id', p.id).select('project_id'));
      if (!r.length) throw new Fail('ไม่พบรายการ');
      await audit(u, action, 'project', r[0].project_id, String(p.id)); return { id: p.id };
    }
    case 'importProjectMembers': {
      await requireProject(p.project_id); const rows = (p.rows as Record<string, unknown>[]) || [];
      if (!rows.length) throw new Fail('ไม่มีข้อมูลให้นำเข้า');
      if (rows.length > 500) throw new Fail('นำเข้าได้ครั้งละไม่เกิน 500 แถว');
      must(await db.from('project_members').insert(rows.map((r) => ({ id: uid('pm'), project_id: p.project_id, ...memberRow(r), created_by: u.display_name }))));
      await audit(u, action, 'project', String(p.project_id), rows.length + ' แถว'); return { count: rows.length };
    }
    case 'addProjectDoc': {
      await requireProject(p.project_id);
      const name = str(p.name, 200).trim(), url = str(p.url, 1000).trim();
      if (!name) throw new Fail('กรุณาใส่ชื่อเอกสาร');
      if (!/^https?:\/\//i.test(url)) throw new Fail('ลิงก์ต้องขึ้นต้นด้วย http:// หรือ https://');
      const id = uid('pd');
      must(await db.from('project_docs').insert({ id, project_id: p.project_id, name, type: str(p.type, 60), url, created_by: u.display_name }));
      await audit(u, action, 'project', String(p.project_id), name); return { id, url };
    }
    case 'uploadProjectDoc': {
      await requireProject(p.project_id);
      if (!p.data_base64) throw new Fail('ไม่มีไฟล์');
      const bytes = Uint8Array.from(atob(String(p.data_base64)), (c) => c.charCodeAt(0));
      if (bytes.length > 8 * 1024 * 1024) throw new Fail('ไฟล์ใหญ่เกินไป (สูงสุด 8 MB)');
      const fname = str(p.filename || p.name, 150), ext = (fname.match(/\.[A-Za-z0-9]{1,8}$/) || [''])[0];
      const path = `${p.project_id}/${crypto.randomUUID()}${ext}`; // ชื่อจริงเก็บเป็นชื่อเอกสาร (Storage ไม่รับบางอักขระ/ภาษาไทยใน key)
      const up = await db.storage.from('project-docs').upload(path, bytes, { contentType: str(p.mime, 100) || 'application/octet-stream' });
      if (up.error) throw new Fail('อัปโหลดไม่สำเร็จ: ' + up.error.message);
      const id = uid('pd'), name = str(p.name || fname, 200);
      must(await db.from('project_docs').insert({ id, project_id: p.project_id, name, type: str(p.type, 60), file_path: path, created_by: u.display_name }));
      await audit(u, 'addProjectDoc', 'project', String(p.project_id), name); return { id };
    }
    case 'deleteProjectDoc': {
      const r = must<{ project_id: string; file_path: string }[]>(await db.from('project_docs').delete().eq('id', p.id).select('project_id,file_path'));
      if (!r.length) throw new Fail('ไม่พบเอกสาร');
      if (r[0].file_path) await db.storage.from('project-docs').remove([r[0].file_path]);
      await audit(u, action, 'project', r[0].project_id, String(p.id)); return { id: p.id };
    }
  }
  throw new Fail('ไม่รู้จักคำสั่ง: ' + action);
}

// ---------- Dashboard ----------
async function dashboard(p: Record<string, unknown>, u: U) {
  const all = await fetchAll<{ date: string; type: string; category: string; amount: number }>((a, b) => txScope(db.from('transactions').select('date,type,category,amount'), u).order('id').range(a, b));
  let income = 0, expense = 0, balance = 0;
  const byCat: Record<string, number> = {}, series: Record<string, { key: string; income: number; expense: number }> = {};
  for (const t of all) {
    const amt = Number(t.amount) || 0, d = dstr(t.date);
    balance += (t.type === 'income' ? 1 : -1) * amt;
    if ((p.from && d < String(p.from)) || (p.to && d > String(p.to))) continue;
    const key = p.group === 'year' ? d.slice(0, 4) : p.group === 'day' ? d : d.slice(0, 7);
    const s = (series[key] ||= { key, income: 0, expense: 0 });
    if (t.type === 'income') { income += amt; s.income += amt; } else { expense += amt; s.expense += amt; byCat[t.category] = (byCat[t.category] || 0) + amt; }
  }
  return { income, expense, profit: income - expense, balance, series: Object.keys(series).sort().map((k) => series[k]), expense_by_category: byCat };
}

// ---------- ผู้ใช้ ----------
async function setUserField(p: Record<string, unknown>, field: 'role' | 'is_active', value: unknown, u: U) {
  if (field === 'role' && !['owner', 'accountant', 'staff', 'viewer'].includes(String(value))) throw new Fail('บทบาทไม่ถูกต้อง');
  if (p.user_id === u.line_user_id) throw new Fail('ไม่สามารถเปลี่ยนสิทธิ์/สถานะของบัญชีตัวเองได้');
  const r = must<unknown[]>(await db.from('users').update({ [field]: value }).eq('line_user_id', p.user_id).select('line_user_id'));
  if (!r.length) throw new Fail('ไม่พบผู้ใช้');
  await audit(u, 'setrole', 'user', String(p.user_id), field + ' -> ' + value);
  return { id: p.user_id };
}

// ---------- เว็บไซต์ (CMS) ----------
const WEB_KEYS = ['banners', 'services', 'posts', 'contact', 'seo', 'stats', 'about', 'process'];
async function siteContent(publicOnly: boolean) {
  const rows = must<{ key: string; value: unknown }[]>(await db.from('site_content').select('key,value'));
  const o: Record<string, unknown> = {};
  for (const r of rows) o[r.key] = publicOnly && Array.isArray(r.value) ? (r.value as { active?: unknown }[]).filter((x) => !(x && (x.active === false || x.active === 'false'))) : r.value;
  return o;
}
async function submitContact(p: Record<string, unknown>) {
  const name = str(p.name, 120).trim(), phone = str(p.phone, 40).trim();
  if (!name || !phone) throw new Fail('กรุณากรอกชื่อและเบอร์โทร');
  const since = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  const { count } = await db.from('contact_messages').select('id', { count: 'exact', head: true }).gte('created_at', since);
  if ((count || 0) >= 10) throw new Fail('มีการส่งข้อความถี่เกินไป กรุณาลองใหม่ภายหลัง');
  must(await db.from('contact_messages').insert({ id: uid('msg'), name, phone, company: str(p.company, 160), type: str(p.type, 60), message: str(p.message, 2000) }));
  return { sent: true };
}
async function websiteExt(action: string, p: Record<string, unknown>, u: U): Promise<unknown> {
  need(u, ['owner', 'accountant']);
  switch (action) {
    case 'getSiteContentAdmin': return await siteContent(false);
    case 'listContactMessages': return must(await db.from('contact_messages').select('*').order('created_at', { ascending: false }).limit(200));
    case 'setContactStatus': must(await db.from('contact_messages').update({ status: p.status === 'done' ? 'done' : 'new' }).eq('id', p.id)); return true;
    case 'saveSiteContent': {
      if (!WEB_KEYS.includes(String(p.key))) throw new Fail('ไม่รู้จักหมวดเนื้อหา');
      if (JSON.stringify(p.value ?? null).length > 200000) throw new Fail('เนื้อหาใหญ่เกินไป');
      must(await db.from('site_content').upsert({ key: p.key, value: p.value, updated_at: new Date().toISOString(), updated_by: u.display_name })); return true;
    }
  }
  throw new Fail('ไม่รู้จักคำสั่ง: ' + action);
}

// ---------- route ----------
async function route(action: string, p: Record<string, unknown>, u: U): Promise<unknown> {
  switch (action) {
    case 'me': return { user: publicUser(u) };
    case 'listCategories': return must(await db.from('categories').select('id,name,type').order('id'));
    case 'listProjects': return await listProjects();
    case 'getProjectProfit': return await projectProfit(String(p.project_id));
    case 'listTransactions': return await listTransactions(p, u);
    case 'getDashboard': return await dashboard(p, u);
    case 'listAudit': {
      need(u, ['owner', 'accountant']);
      const rows = must<{ ts: string; user_name: string; action: string; entity: string; entity_id: string; detail: string }[]>(await db.from('audit_log').select('*').order('id', { ascending: false }).limit(200));
      return rows.map((r) => ({ timestamp: bkk(r.ts), user: r.user_name, action: r.action, entity: r.entity, entity_id: r.entity_id, detail: r.detail }));
    }
    case 'listUsers': {
      need(u, ['owner']);
      return must<U[]>(await db.from('users').select('*').order('created_at')).map((x) => ({ id: x.line_user_id, name: x.display_name, picture: x.picture_url, role: x.role, active: x.is_active }));
    }
    case 'getUsage': {
      need(u, ['owner']);
      const s = must<{ db_bytes: number; storage_bytes: number; storage_files: number }>(await db.rpc('usage_stats'));
      const rows: Record<string, number> = {};
      for (const t of ['users', 'projects', 'transactions', 'audit_log', 'project_members', 'project_docs', 'contact_messages', 'import_batches']) {
        const r = await db.from(t).select('*', { count: 'exact', head: true });
        if (r.error) throw new Fail(r.error.message);
        rows[t] = r.count || 0;
      }
      return { db_bytes: Number(s.db_bytes), storage_bytes: Number(s.storage_bytes), storage_files: Number(s.storage_files), rows };
    }
    case 'addTransaction': return await addTransaction(p, u);
    case 'updateTransaction': return await updateTransaction(p, u);
    case 'deleteTransaction': return await deleteTransaction(p, u);
    case 'addProject': return await addProject(p, u);
    case 'updateProject': return await updateProject(p, u);
    case 'addCategory': {
      need(u, ['owner']); const name = str(p.name, 120).trim(); if (!name) throw new Fail('กรุณาใส่ชื่อหมวด');
      const id = uid('cat'); must(await db.from('categories').insert({ id, name, type: p.type === 'income' ? 'income' : 'expense' }));
      await audit(u, 'add', 'category', id, 'เพิ่มหมวด ' + name); return { id };
    }
    case 'importTransactions': return await importTransactions(p, u);
    case 'setUserRole': need(u, ['owner']); return await setUserField(p, 'role', p.role, u);
    case 'setUserActive': need(u, ['owner']); return await setUserField(p, 'is_active', !!p.active, u);
    case 'listProjectMembers': case 'listProjectDocs': case 'addProjectMember': case 'updateProjectMember': case 'deleteProjectMember':
    case 'importProjectMembers': case 'addProjectDoc': case 'uploadProjectDoc': case 'deleteProjectDoc': return await projectExt(action, p, u);
    case 'getSiteContentAdmin': case 'saveSiteContent': case 'listContactMessages': case 'setContactStatus': return await websiteExt(action, p, u);
    default: throw new Fail('ไม่รู้จักคำสั่ง: ' + action);
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  try {
    let action = '', payload: Record<string, unknown> = {}, idToken = '';
    if (req.method === 'GET') action = new URL(req.url).searchParams.get('action') || '';
    else { const b = JSON.parse(await req.text()); action = b.action; payload = b.payload || {}; idToken = b.idToken; }
    if (action === 'getSiteContent') return out({ ok: true, data: await siteContent(true) });
    if (action === 'submitContact') return out({ ok: true, data: await submitContact(payload) });
    if (req.method === 'GET') return out({ ok: true, data: 'OK' });
    const line = await verifyLine(idToken);
    if (!line) return out({ ok: false, error: 'โทเคน LINE ไม่ถูกต้องหรือหมดอายุ' });
    const user = await resolveUser(line);
    if (!user) return out({ ok: false, code: 'PENDING', error: 'บัญชีนี้ยังไม่ได้รับสิทธิ์ กรุณาแจ้งเจ้าของระบบให้เปิดใช้งาน' });
    return out({ ok: true, me: publicUser(user), data: await route(action, payload, user) });
  } catch (e) {
    if (!(e instanceof Fail)) console.error(e);
    return out({ ok: false, code: (e as Fail).code, error: e instanceof Fail ? e.message : 'เกิดข้อผิดพลาดภายในระบบ' });
  }
});
