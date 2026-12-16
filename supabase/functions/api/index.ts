// API ระบบบริหารการเงิน บุญรวมการช่าง — Supabase Edge Function (แทน Google Apps Script)
// คงรูปแบบเดิม: POST { idToken, action, payload } → { ok, me, data } | { ok:false, error, code }
// สาธารณะ (ไม่ต้องล็อกอิน): getSiteContent (GET ?action= หรือ POST), submitContact
// Secrets ที่ต้องตั้ง: LINE_CHANNEL_ID  (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY มีให้อัตโนมัติ)
import { createClient } from 'npm:@supabase/supabase-js@2';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type, authorization, apikey, x-client-info', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
const out = (o: unknown) => new Response(JSON.stringify(o), { headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8' } });

const SENSITIVE = 'เงินเดือน';
// เพดานจำนวนข้อมูลสูงสุดของแต่ละรายการ (ให้ตรงกับ LIMITS ในหน้าแอป)
const LIMITS = { users: 50, roles: 20, projects: 500, transactions: 20000 };
async function capCheck(table: string, max: number, label: string, adding = 1) {
  const { count } = await db.from(table).select('*', { count: 'exact', head: true });
  if ((count || 0) + adding > max) throw new Fail('เพิ่ม' + label + 'ไม่ได้ — เต็มจำนวนสูงสุดแล้ว (' + max.toLocaleString('en-US') + ' รายการ) กรุณาลบรายการเก่าที่ไม่ใช้ก่อน');
}
type U = { line_user_id: string; display_name: string; picture_url: string; role: string; role_name?: string; is_active: boolean; perms?: Record<string, Record<string, boolean>> };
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
// ---------- Role (เจ้าของเพิ่ม/แก้/ลบได้ที่เมนู "สิทธิ์การเข้าถึง") ----------
type RoleDef = { id: string; name: string; desc: string };
const DEFAULT_ROLES: RoleDef[] = [
  { id: 'owner', name: 'เจ้าของระบบ', desc: 'เข้าถึงได้ทุกอย่าง (แก้/ลบไม่ได้)' },
  { id: 'accountant', name: 'ฝ่ายบัญชี', desc: 'จัดการรายรับ-รายจ่ายและโครงการ' },
  { id: 'staff', name: 'พนักงาน', desc: 'บันทึกรายจ่ายและดูข้อมูลพื้นฐาน' },
  { id: 'viewer', name: 'ผู้ดูข้อมูล', desc: 'ดูข้อมูลอย่างเดียว' },
];
async function loadRoles(): Promise<RoleDef[]> {
  const q = await db.from('app_settings').select('value').eq('key', 'roles').maybeSingle();
  const v = q.error ? null : (q.data as { value: RoleDef[] } | null)?.value;
  const rest = Array.isArray(v) ? v.filter((r) => r && r.id && r.id !== 'owner') : DEFAULT_ROLES.slice(1);
  return [DEFAULT_ROLES[0], ...rest.map((r) => ({ id: String(r.id), name: String(r.name || r.id), desc: String(r.desc || '') }))];
}
async function saveRoles(list: RoleDef[], u: U) {
  must(await db.from('app_settings').upsert({ key: 'roles', value: list.filter((r) => r.id !== 'owner'), updated_at: new Date().toISOString(), updated_by: u.display_name }));
}
async function rolesWithCounts() {
  const roles = await loadRoles();
  const us = must<{ role: string }[]>(await db.from('users').select('role'));
  return roles.map((r) => ({ ...r, users: us.filter((x) => x.role === r.id).length }));
}

// ---------- สิทธิ์ตาม Role Matrix (เจ้าของแก้ได้ที่เมนู "สิทธิ์การเข้าถึง") ----------
// เมนู → การกระทำที่มีในเมนูนั้น  (เมนู "ผู้ใช้" และ "โควต้า" เป็นของเจ้าของเท่านั้น ไม่อยู่ในตาราง)
const MENU_ACTS: Record<string, string[]> = {
  dashboard: ['view', 'export'],
  tx: ['view', 'add', 'edit', 'delete', 'import', 'export'],
  projects: ['view', 'add', 'edit', 'delete', 'import', 'export'],
  docs: ['view', 'add', 'delete'],
  audit: ['view', 'export'],
  cms: ['view', 'edit'],
};
type PermMap = Record<string, Record<string, Record<string, boolean>>>;
const on = (...a: string[]) => Object.fromEntries(a.map((x) => [x, true]));
const DEFAULT_PERMS: PermMap = {
  accountant: { dashboard: on('view', 'export'), tx: on('view', 'add', 'edit', 'delete', 'import', 'export'), projects: on('view', 'add', 'edit', 'delete', 'import', 'export'), docs: on('view', 'add', 'delete'), audit: on('view', 'export'), cms: on('view', 'edit') },
  staff: { dashboard: on('view', 'export'), tx: on('view', 'add', 'export'), projects: on('view', 'export'), docs: on('view', 'add'), audit: {}, cms: {} },
  viewer: { dashboard: on('view', 'export'), tx: on('view', 'export'), projects: on('view', 'export'), docs: on('view'), audit: {}, cms: {} },
};
async function loadPerms(): Promise<PermMap> {
  const q = await db.from('app_settings').select('value').eq('key', 'permissions').maybeSingle();
  const saved = (q.error ? null : (q.data as { value: PermMap } | null)?.value) || {};
  const out: PermMap = {};
  for (const rd of (await loadRoles()).slice(1)) {
    const role = rd.id;
    out[role] = {};
    for (const m of Object.keys(MENU_ACTS)) {
      out[role][m] = {};
      for (const a of MENU_ACTS[m]) out[role][m][a] = (saved[role]?.[m]?.[a] ?? DEFAULT_PERMS[role]?.[m]?.[a]) === true;
    }
  }
  return out;
}
const ownerPerms = () => Object.fromEntries(Object.entries(MENU_ACTS).map(([m, as]) => [m, Object.fromEntries(as.map((a) => [a, true]))]));
function allow(u: U, menu: string, act: string) { if (u.role !== 'owner' && !u.perms?.[menu]?.[act]) throw new Fail('สิทธิ์ไม่พอสำหรับการทำรายการนี้'); }
const publicUser = (u: U) => ({ id: u.line_user_id, name: u.display_name, picture: u.picture_url, role: u.role, role_name: u.role_name || u.role, perms: u.role === 'owner' ? ownerPerms() : (u.perms || {}) });

// ---------- ไฟล์แนบ (ใบเสร็จ/เอกสารโครงการ): จำกัดชนิด ขนาด และพื้นที่รวม ----------
const IMG_MIMES: Record<string, string> = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
const RECEIPT_MIMES: Record<string, string> = { 'application/pdf': '.pdf', ...IMG_MIMES };
const DOC_MIMES: Record<string, string> = {
  ...RECEIPT_MIMES, 'application/msword': '.doc', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
  'application/vnd.ms-excel': '.xls', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
};
const MAX_RECEIPT = 3 * 1024 * 1024, MAX_DOC = 5 * 1024 * 1024;
const STORAGE_SOFT_LIMIT = 900 * 1024 * 1024; // เพดานฟรี 1 GB — กันไว้ที่ 90%
const MAGIC: Record<string, number[]> = { 'application/pdf': [0x25, 0x50, 0x44, 0x46], 'image/jpeg': [0xff, 0xd8, 0xff], 'image/png': [0x89, 0x50, 0x4e, 0x47] };
async function storeFile(dir: string, f: unknown, mimes: Record<string, string>, maxBytes: number): Promise<string> {
  const x = (f || {}) as Record<string, unknown>;
  if (!x.data_base64) throw new Fail('ไม่มีไฟล์');
  const mime = str(x.mime, 100).toLowerCase(), ext = mimes[mime];
  if (!ext) throw new Fail('ชนิดไฟล์ไม่รองรับ (รองรับ ' + [...new Set(Object.values(mimes))].join(' ') + ')');
  let bytes: Uint8Array;
  try { bytes = Uint8Array.from(atob(String(x.data_base64)), (c) => c.charCodeAt(0)); } catch { throw new Fail('ไฟล์ไม่ถูกต้อง'); }
  if (!bytes.length) throw new Fail('ไฟล์ว่างเปล่า');
  if (bytes.length > maxBytes) throw new Fail('ไฟล์ใหญ่เกินกำหนด (สูงสุด ' + Math.round(maxBytes / 1048576) + ' MB)');
  const mg = MAGIC[mime];
  if (mg && !mg.every((b, i) => bytes[i] === b)) throw new Fail('เนื้อไฟล์ไม่ตรงกับชนิดไฟล์');
  const us = await db.rpc('usage_stats');
  if (!us.error && us.data && Number((us.data as { storage_bytes: number }).storage_bytes) + bytes.length > STORAGE_SOFT_LIMIT) throw new Fail('พื้นที่เก็บไฟล์ใกล้เต็มโควต้าฟรี ไม่สามารถอัปโหลดเพิ่มได้ กรุณาแจ้งเจ้าของระบบ');
  const path = `${dir}/${crypto.randomUUID()}${ext}`; // ชื่อจริงของไฟล์เก็บที่ตาราง (key ใน Storage ไม่รับภาษาไทย)
  const up = await db.storage.from('project-docs').upload(path, bytes, { contentType: mime });
  if (up.error) throw new Fail('อัปโหลดไม่สำเร็จ: ' + up.error.message);
  return path;
}
async function signPaths(paths: string[]) {
  const signed: Record<string, string> = {}, uniq = [...new Set(paths.filter(Boolean))];
  if (uniq.length) {
    const s = await db.storage.from('project-docs').createSignedUrls(uniq, 21600);
    (s.data || []).forEach((d: { path?: string; signedUrl?: string }) => { if (d.path && d.signedUrl) signed[d.path] = d.signedUrl; });
  }
  return signed;
}
const rmFile = async (path: string) => { if (path) await db.storage.from('project-docs').remove([path]); };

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

// ---------- Session ของระบบเอง (กันล็อกอินหลุดเพราะ ID Token ของ LINE อายุแค่ 1 ชม.) ----------
// ล็อกอินด้วย LINE สำเร็จครั้งหนึ่งแล้วออก session ลงนามด้วย HMAC (30 วัน ต่ออายุทุกครั้งที่เปิดแอป)
// ผู้ใช้ที่ถูกปิดใช้งานหรือลบจะเข้าไม่ได้ทันที เพราะทุกคำขอยังโหลดผู้ใช้จาก DB
const SESSION_DAYS = 30;
const enc = new TextEncoder();
let _hk: CryptoKey | null = null;
const hkey = async () => (_hk ||= await crypto.subtle.importKey('raw', enc.encode('bk-session:' + Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']));
const b64u = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
async function makeSession(sub: string) {
  const p = b64u(enc.encode(JSON.stringify({ s: sub, e: Date.now() + SESSION_DAYS * 86400000 })));
  return p + '.' + b64u(await crypto.subtle.sign('HMAC', await hkey(), enc.encode(p)));
}
async function readSession(t: unknown): Promise<string | null> {
  try {
    const [p, sig] = String(t || '').split('.'); if (!p || !sig) return null;
    if (!(await crypto.subtle.verify('HMAC', await hkey(), unb64u(sig), enc.encode(p)))) return null;
    const o = JSON.parse(new TextDecoder().decode(unb64u(p)));
    return o && o.e > Date.now() && o.s ? String(o.s) : null;
  } catch { return null; }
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
async function resolveUser(line: { userId: string; name: string; picture: string }, invite = ''): Promise<U | null> {
  const ex = must<U | null>(await db.from('users').select('*').eq('line_user_id', line.userId).maybeSingle());
  if (ex) {
    const patch: Record<string, string> = {};
    if (line.name && ex.display_name !== line.name) patch.display_name = line.name;
    if (line.picture && ex.picture_url !== line.picture) patch.picture_url = line.picture;
    if (Object.keys(patch).length) await db.from('users').update(patch).eq('line_user_id', ex.line_user_id);
    return ex.is_active ? { ...ex, ...patch } : null;
  }
  // ผูกบัญชีที่เจ้าของสร้างไว้ล่วงหน้า ผ่านลิงก์เชิญ (ใช้ได้ครั้งเดียว หมดอายุ 7 วัน)
  if (invite) {
    const pend = must<(U & { full_name: string; phone: string; note: string; invite_expires: string }) | null>(await db.from('users').select('*').eq('invite_token', invite).like('line_user_id', 'inv\\_%').maybeSingle());
    if (pend && pend.invite_expires && new Date(pend.invite_expires) > new Date()) {
      const linked = { line_user_id: line.userId, display_name: line.name || pend.display_name, picture_url: line.picture, role: pend.role, is_active: pend.is_active, full_name: pend.full_name, phone: pend.phone, note: pend.note };
      must(await db.from('users').delete().eq('line_user_id', pend.line_user_id));
      must(await db.from('users').insert(linked));
      await audit(linked, 'linkuser', 'user', line.userId, 'ผูก LINE ผ่านลิงก์เชิญ (' + (pend.full_name || pend.display_name) + ')');
      return linked.is_active ? linked : null;
    }
  }
  const { count } = await db.from('users').select('line_user_id', { count: 'exact', head: true }).eq('is_active', true).not('line_user_id', 'like', 'inv\\_%');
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
type Tx = { id: string; date: string; type: string; category: string; amount: number; description: string; project_id: string | null; receipt_url: string; receipt_path: string; created_by: string };
// deno-lint-ignore no-explicit-any
function txScope(q: any, u: U) {
  if (!isOwnerOrAcc(u)) q = q.neq('category', SENSITIVE);
  if (u.role === 'staff') q = q.eq('type', 'expense');
  return q;
}
const txOut = (t: Tx, signed: Record<string, string> = {}) => ({ id: t.id, date: dstr(t.date), type: t.type, category: t.category, amount: Number(t.amount) || 0, description: t.description, project_id: t.project_id || '', receipt_url: t.receipt_path ? (signed[t.receipt_path] || '') : t.receipt_url, has_receipt: !!(t.receipt_path || t.receipt_url), created_by: t.created_by });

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
  const signed = await signPaths(rows.map((r) => r.receipt_path));
  return rows.map((t) => txOut(t, signed));
}
async function addTransaction(p: Record<string, unknown>, u: U) {
  allow(u, 'tx', 'add');
  if (u.role === 'staff' && p.type !== 'expense') throw new Fail('พนักงานบันทึกได้เฉพาะรายจ่าย');
  if (p.type !== 'income' && p.type !== 'expense') throw new Fail('ประเภทไม่ถูกต้อง');
  const date = dateOrNull(p.date); if (!date) throw new Fail('วันที่ไม่ถูกต้อง');
  if (!isOwnerOrAcc(u) && str(p.category) === SENSITIVE) throw new Fail('สิทธิ์ไม่พอสำหรับการทำรายการนี้');
  await capCheck('transactions', LIMITS.transactions, 'รายการรับ-จ่าย');
  const id = uid('tx');
  const receipt_path = p.receipt ? await storeFile('receipts/' + id, p.receipt, RECEIPT_MIMES, MAX_RECEIPT) : '';
  const ins = await db.from('transactions').insert({ id, date, type: p.type, category: str(p.category, 120), amount: num(p.amount), description: str(p.description, 1000), project_id: p.project_id || null, receipt_url: str(p.receipt_url, 1000), receipt_path, created_by: u.display_name });
  if (ins.error) { await rmFile(receipt_path); throw new Fail(ins.error.message); }
  await audit(u, 'add', 'transaction', id, (p.type === 'income' ? 'รับ ' : 'จ่าย ') + str(p.category, 120) + ' ' + num(p.amount) + ' บาท');
  return { id };
}
async function updateTransaction(p: Record<string, unknown>, u: U) {
  allow(u, 'tx', 'edit');
  if (!isOwnerOrAcc(u) && str(p.category) === SENSITIVE) throw new Fail('สิทธิ์ไม่พอสำหรับการทำรายการนี้');
  const patch: Record<string, unknown> = {};
  for (const f of ['date', 'type', 'category', 'description', 'receipt_url']) if (p[f] !== undefined) patch[f] = f === 'date' ? dateOrNull(p[f]) : p[f];
  if (p.amount !== undefined) patch.amount = num(p.amount);
  if (p.project_id !== undefined) patch.project_id = p.project_id || null;
  const old = must<{ receipt_path: string } | null>(await txScope(db.from('transactions').select('receipt_path'), u).eq('id', p.id).maybeSingle());
  if (!old) throw new Fail('ไม่พบรายการ');
  let newPath = '';
  if (p.receipt) { newPath = await storeFile('receipts/' + p.id, p.receipt, RECEIPT_MIMES, MAX_RECEIPT); patch.receipt_path = newPath; patch.receipt_url = ''; }
  else if (p.remove_receipt) { patch.receipt_path = ''; patch.receipt_url = ''; }
  const r = await txScope(db.from('transactions').update(patch), u).eq('id', p.id).select('id');
  if (r.error || !(r.data || []).length) { await rmFile(newPath); throw new Fail(r.error ? r.error.message : 'ไม่พบรายการ'); }
  if (old.receipt_path && (newPath || p.remove_receipt)) await rmFile(old.receipt_path);
  await audit(u, 'update', 'transaction', String(p.id), 'แก้ไขรายการ');
  return { id: p.id };
}
async function deleteTransaction(p: Record<string, unknown>, u: U) {
  allow(u, 'tx', 'delete');
  const r = must<{ receipt_path: string }[]>(await txScope(db.from('transactions').delete(), u).eq('id', p.id).select('receipt_path'));
  if (!r.length) throw new Fail('ไม่พบรายการ');
  await rmFile(r[0].receipt_path);
  await audit(u, 'delete', 'transaction', String(p.id), 'ลบรายการ');
  return { id: p.id };
}
async function importTransactions(p: Record<string, unknown>, u: U) {
  allow(u, 'tx', 'import');
  if (!isOwnerOrAcc(u)) p = { ...p, rows: ((p.rows as Record<string, unknown>[]) || []).filter((r) => r.category !== SENSITIVE && r.type !== 'income') };
  const rows = ((p.rows as Record<string, unknown>[]) || []).filter((r) => dateOrNull(r.date) && r.amount);
  if (rows.length > 2000) throw new Fail('นำเข้าได้ครั้งละไม่เกิน 2,000 แถว');
  if (rows.length) await capCheck('transactions', LIMITS.transactions, 'รายการรับ-จ่าย', rows.length);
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
type Pj = { id: string; name: string; customer: string; po_number: string; contract_value: number; status: string; onsite_start_date: string | null; end_date: string | null; start_date: string | null; status_mode: string; po_file_url: string; note: string };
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
    return { id: p.id, name: p.name, customer: p.customer, po_number: p.po_number, contract_value: Number(p.contract_value) || 0, status: p.status, onsite_start_date: dstr(p.onsite_start_date), end_date: dstr(p.end_date), start_date: dstr(p.start_date), status_mode: p.status_mode || 'auto', po_file_url: p.po_file_url || '', note: p.note || '', income: f.income, expense: f.expense, profit: f.profit, margin: f.margin };
  });
}
async function projectProfit(id: string) { return pf(id, (await profitMap())[id]); }
// สถานะโครงการ: อัตโนมัติ (คำนวณจากเอกสารที่อัปโหลด) หรือผู้ดูแลกำหนดเอง
const DT = { onsite: 'รูปหน้างาน (Onsite)', done: 'รูปงานเสร็จ', receipt: 'ใบเสร็จรับเงิน', taxinv: 'ใบกำกับภาษี' };
async function autoStatus(projectId: string, u: { display_name: string }) {
  const pj = must<{ status: string; status_mode: string } | null>(await db.from('projects').select('status,status_mode').eq('id', projectId).maybeSingle());
  if (!pj || pj.status_mode !== 'auto' || pj.status === 'ยกเลิก') return;
  const types = new Set(must<{ type: string }[]>(await db.from('project_docs').select('type').eq('project_id', projectId)).map((d) => d.type));
  let st = '';
  if (types.has(DT.receipt) && types.has(DT.taxinv)) st = 'จบงาน';
  else if (types.has(DT.done)) st = 'เสร็จสิ้น';
  else if (types.has(DT.onsite)) st = 'กำลังดำเนินการ';
  else if (types.has('PO') || types.has('ใบเสนอราคา')) st = 'รอดำเนินการ';
  if (st && st !== pj.status) {
    must(await db.from('projects').update({ status: st }).eq('id', projectId));
    await audit(u, 'autostatus', 'project', projectId, pj.status + ' → ' + st + ' (อัตโนมัติจากเอกสาร)');
  }
}
async function addProject(p: Record<string, unknown>, u: U) {
  allow(u, 'projects', 'add');
  if (!str(p.name).trim()) throw new Fail('กรุณาใส่ชื่องาน');
  await capCheck('projects', LIMITS.projects, 'โครงการ');
  const id = uid('prj');
  const mode = p.status_mode === 'manual' ? 'manual' : 'auto';
  must(await db.from('projects').insert({ id, status_mode: mode, name: str(p.name, 200), customer: str(p.customer, 200), po_number: str(p.po_number, 100), contract_value: num(p.contract_value), status: mode === 'manual' ? str(p.status || 'รอดำเนินการ', 50) : 'รอดำเนินการ', onsite_start_date: dateOrNull(p.onsite_start_date), end_date: dateOrNull(p.end_date), start_date: dateOrNull(p.start_date), note: str(p.note, 1000), po_file_url: str(p.po_file_url, 1000), created_by: u.display_name }));
  await audit(u, 'add', 'project', id, 'สร้างงาน ' + str(p.name, 200));
  return { id };
}
async function updateProject(p: Record<string, unknown>, u: U) {
  allow(u, 'projects', 'edit');
  const patch: Record<string, unknown> = {};
  for (const f of ['name', 'customer', 'po_number', 'note', 'po_file_url']) if (p[f] !== undefined) patch[f] = str(p[f], 1000);
  if (p.status_mode === 'auto' || p.status_mode === 'manual') patch.status_mode = p.status_mode;
  const cur = must<{ status_mode: string } | null>(await db.from('projects').select('status_mode').eq('id', p.id).maybeSingle());
  if (!cur) throw new Fail('ไม่พบงาน');
  const mode = (patch.status_mode as string) || cur.status_mode;
  if (p.status !== undefined && mode === 'manual') patch.status = str(p.status, 50); // โหมดอัตโนมัติไม่รับสถานะที่ส่งมาเอง
  if (p.contract_value !== undefined) patch.contract_value = num(p.contract_value);
  for (const f of ['onsite_start_date', 'end_date', 'start_date']) if (p[f] !== undefined) patch[f] = dateOrNull(p[f]);
  const r = must<unknown[]>(await db.from('projects').update(patch).eq('id', p.id).select('id'));
  if (!r.length) throw new Fail('ไม่พบงาน');
  if (mode === 'auto') await autoStatus(String(p.id), u);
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
  const signed = await signPaths(rows.map((r) => r.file_path));
  return rows.map((r) => ({ ...r, url: r.file_path ? (signed[r.file_path] || '') : r.url }));
}
async function projectExt(action: string, p: Record<string, unknown>, u: U): Promise<unknown> {
  const need_: Record<string, [string, string]> = {
    listProjectMembers: ['projects', 'view'], addProjectMember: ['projects', 'edit'], updateProjectMember: ['projects', 'edit'], deleteProjectMember: ['projects', 'delete'], importProjectMembers: ['projects', 'import'],
    listProjectDocs: ['docs', 'view'], addProjectDoc: ['docs', 'add'], uploadProjectDoc: ['docs', 'add'], deleteProjectDoc: ['docs', 'delete'],
  };
  if (need_[action]) allow(u, need_[action][0], need_[action][1]);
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
      await audit(u, action, 'project', String(p.project_id), name);
      await autoStatus(String(p.project_id), u); return { id, url };
    }
    case 'uploadProjectDoc': {
      await requireProject(p.project_id);
      const type = str(p.type, 60);
      // รูปหน้างาน/รูปงานเสร็จ ต้องเป็นไฟล์รูปจริง (กันสถานะอัตโนมัติถูกหลอกด้วยไฟล์อื่น)
      const mimes = type === DT.onsite || type === DT.done ? IMG_MIMES : DOC_MIMES;
      const path = await storeFile(String(p.project_id), p, mimes, MAX_DOC);
      const id = uid('pd'), name = str(p.name || p.filename, 200);
      const ins = await db.from('project_docs').insert({ id, project_id: p.project_id, name, type, file_path: path, created_by: u.display_name });
      if (ins.error) { await rmFile(path); throw new Fail(ins.error.message); }
      await audit(u, 'addProjectDoc', 'project', String(p.project_id), name);
      await autoStatus(String(p.project_id), u); return { id };
    }
    case 'deleteProjectDoc': {
      const r = must<{ project_id: string; file_path: string }[]>(await db.from('project_docs').delete().eq('id', p.id).select('project_id,file_path'));
      if (!r.length) throw new Fail('ไม่พบเอกสาร');
      await rmFile(r[0].file_path);
      await audit(u, action, 'project', r[0].project_id, String(p.id));
      await autoStatus(r[0].project_id, u); return { id: p.id };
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
  if (field === 'role' && !(await loadRoles()).some((r) => r.id === String(value))) throw new Fail('บทบาทไม่ถูกต้อง');
  if (p.user_id === u.line_user_id) throw new Fail('ไม่สามารถเปลี่ยนสิทธิ์/สถานะของบัญชีตัวเองได้');
  const r = must<unknown[]>(await db.from('users').update({ [field]: value }).eq('line_user_id', p.user_id).select('line_user_id'));
  if (!r.length) throw new Fail('ไม่พบผู้ใช้');
  await audit(u, 'setrole', 'user', String(p.user_id), field + ' -> ' + value);
  return { id: p.user_id };
}

// ---------- เว็บไซต์ (CMS) ----------
const WEB_KEYS = ['banners', 'services', 'posts', 'contact', 'seo', 'stats', 'about', 'process', 'socials', 'faq', 'timeline'];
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
// ---------- รูปเว็บไซต์ (CMS): อัปโหลด / คลังรูป / ล้างรูปที่ไม่ได้ใช้ ----------
const SITE_BUCKET = 'site-images';
const SITE_QUOTA = 250 * 1024 * 1024, SITE_HIGH = 0.8, SITE_LOW = 0.7, SITE_AGE_DAYS = 30, MAX_SITE_IMG = 2 * 1024 * 1024;
type SiteImg = { id: string; path: string; name: string; bytes: number; uploaded_by: string; created_at: string };
const siteUrl = (path: string) => db.storage.from(SITE_BUCKET).getPublicUrl(path).data.publicUrl;
const siteImagesAll = async () => must<SiteImg[]>(await db.from('site_images').select('*').order('created_at', { ascending: true }));
const sumBytes = (l: SiteImg[]) => l.reduce((a, i) => a + Number(i.bytes), 0);
// รูปที่ยังถูกอ้างอิงในเนื้อหาเว็บไซต์ (ค้นชื่อไฟล์ในข้อมูล CMS ทั้งหมด)
async function usedSitePaths(imgs: SiteImg[]) {
  const rows = must<{ value: unknown }[]>(await db.from('site_content').select('value'));
  const blob = JSON.stringify(rows.map((r) => r.value));
  return new Set(imgs.filter((i) => blob.includes(i.path)).map((i) => i.path));
}
async function removeSiteImages(list: SiteImg[]) {
  if (!list.length) return;
  const r = await db.storage.from(SITE_BUCKET).remove(list.map((i) => i.path));
  if (r.error) throw new Fail('ลบไฟล์ไม่สำเร็จ: ' + r.error.message);
  must(await db.from('site_images').delete().in('id', list.map((i) => i.id)));
}
// ลบรูปที่ไม่ได้ใช้ (เก่าสุดก่อน) — targetBytes: หยุดเมื่อพื้นที่รวมลดลงถึงเป้า, minAgeDays: ไม่แตะรูปที่ใหม่กว่านี้
async function cleanSiteImages(u: { display_name: string }, minAgeDays: number, targetBytes?: number) {
  const imgs = await siteImagesAll(), used = await usedSitePaths(imgs), cutoff = Date.now() - minAgeDays * 86400000;
  let total = sumBytes(imgs); const victims: SiteImg[] = [];
  for (const i of imgs) {
    if (targetBytes != null && total <= targetBytes) break;
    if (used.has(i.path) || new Date(i.created_at).getTime() > cutoff) continue;
    victims.push(i); total -= Number(i.bytes);
  }
  await removeSiteImages(victims);
  const freed = victims.reduce((a, i) => a + Number(i.bytes), 0);
  if (victims.length) await audit(u, 'cleanup', 'site_image', '', 'ลบรูปที่ไม่ได้ใช้ ' + victims.length + ' รูป (' + Math.round(freed / 1024) + ' KB)');
  return { deleted: victims.length, freed };
}
function sniffImage(b: Uint8Array, mime: string) {
  if (mime === 'image/jpeg') return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  if (mime === 'image/png') return [0x89, 0x50, 0x4e, 0x47].every((x, i) => b[i] === x);
  if (mime === 'image/webp') return [0x52, 0x49, 0x46, 0x46].every((x, i) => b[i] === x) && [0x57, 0x45, 0x42, 0x50].every((x, i) => b[8 + i] === x);
  return false;
}
async function storeSiteImage(bytes: Uint8Array, mime: string, name: string, u: U) {
  const ext = IMG_MIMES[mime];
  if (!ext) throw new Fail('ชนิดไฟล์ไม่รองรับ (รองรับ .jpg .png .webp)');
  if (!bytes.length) throw new Fail('ไฟล์ว่างเปล่า');
  if (bytes.length > MAX_SITE_IMG) throw new Fail('รูปใหญ่เกินกำหนด (สูงสุด 2 MB หลังย่อ)');
  if (!sniffImage(bytes, mime)) throw new Fail('เนื้อไฟล์ไม่ตรงกับชนิดไฟล์');
  let imgs = await siteImagesAll();
  if (sumBytes(imgs) + bytes.length > SITE_QUOTA * SITE_HIGH) {
    await cleanSiteImages(u, SITE_AGE_DAYS, SITE_QUOTA * SITE_LOW - bytes.length); // ใกล้เต็ม → ล้างรูปเก่าที่ไม่ได้ใช้ก่อน
    imgs = await siteImagesAll();
  }
  if (sumBytes(imgs) + bytes.length > SITE_QUOTA) throw new Fail('โควต้ารูปเว็บไซต์เต็ม (' + Math.round(SITE_QUOTA / 1048576) + ' MB) และไม่มีรูปที่ไม่ได้ใช้ให้ล้าง — ลบรูปในคลังรูปก่อน');
  const us = await db.rpc('usage_stats');
  if (!us.error && us.data && Number((us.data as { storage_bytes: number }).storage_bytes) + bytes.length > STORAGE_SOFT_LIMIT) throw new Fail('พื้นที่เก็บไฟล์ของระบบใกล้เต็มโควต้า กรุณาติดต่อเจ้าของระบบ');
  const path = crypto.randomUUID() + ext, id = uid('img');
  const up = await db.storage.from(SITE_BUCKET).upload(path, bytes, { contentType: mime, cacheControl: '31536000' });
  if (up.error) throw new Fail('อัปโหลดไม่สำเร็จ: ' + up.error.message);
  const ins = await db.from('site_images').insert({ id, path, name: str(name, 120), bytes: bytes.length, uploaded_by: u.display_name });
  if (ins.error) { await db.storage.from(SITE_BUCKET).remove([path]); throw new Fail(ins.error.message); }
  await audit(u, 'upload', 'site_image', id, str(name, 120) + ' (' + Math.round(bytes.length / 1024) + ' KB)');
  return { id, url: siteUrl(path), bytes: bytes.length };
}
async function importDriveImage(url: string, u: U) {
  let host = ''; try { host = new URL(url).hostname; } catch { /* ignore */ }
  const m = host === 'drive.google.com' && url.match(/^https:\/\/drive\.google\.com\/(?:file\/d\/|open\?(?:[^#]*&)?id=|uc\?(?:[^#]*&)?id=)([\w-]{10,})/i);
  if (!m) throw new Fail('รองรับเฉพาะลิงก์ Google Drive (drive.google.com/file/d/…)');
  const r = await fetch('https://drive.google.com/thumbnail?id=' + m[1] + '&sz=w1600', { redirect: 'follow' });
  const mime = (r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (!r.ok || !IMG_MIMES[mime]) throw new Fail('ดึงรูปจาก Drive ไม่ได้ — ตรวจว่าไฟล์แชร์เป็น "ทุกคนที่มีลิงก์" และเป็นไฟล์รูป');
  const buf = new Uint8Array(await r.arrayBuffer());
  return await storeSiteImage(buf, mime, 'drive-' + m[1].slice(0, 8), u);
}
async function siteImageAdmin(action: string, p: Record<string, unknown>, u: U): Promise<unknown> {
  switch (action) {
    case 'listSiteImages': {
      const imgs = await siteImagesAll(), used = await usedSitePaths(imgs);
      return { quota_bytes: SITE_QUOTA, total_bytes: sumBytes(imgs), items: imgs.slice().reverse().map((i) => ({ id: i.id, name: i.name, bytes: Number(i.bytes), created_at: i.created_at, uploaded_by: i.uploaded_by, url: siteUrl(i.path), used: used.has(i.path) })) };
    }
    case 'uploadSiteImage': {
      const mime = str(p.mime, 60).toLowerCase();
      let bytes: Uint8Array;
      try { bytes = Uint8Array.from(atob(String(p.data_base64 || '')), (c) => c.charCodeAt(0)); } catch { throw new Fail('ไฟล์ไม่ถูกต้อง'); }
      return await storeSiteImage(bytes, mime, str(p.filename, 120), u);
    }
    case 'importSiteImage': return await importDriveImage(str(p.url, 500).trim(), u);
    case 'deleteSiteImage': {
      const imgs = await siteImagesAll(), one = imgs.find((i) => i.id === p.id);
      if (!one) throw new Fail('ไม่พบรูปนี้');
      if ((await usedSitePaths([one])).has(one.path)) throw new Fail('รูปนี้ยังถูกใช้อยู่ในเนื้อหาเว็บไซต์ กรุณาเอาออกจากเนื้อหาก่อนจึงลบได้');
      await removeSiteImages([one]); await audit(u, 'delete', 'site_image', one.id, one.name); return { id: one.id };
    }
    case 'cleanupSiteImages': return await cleanSiteImages(u, 0);
  }
  throw new Fail('ไม่รู้จักคำสั่ง: ' + action);
}
async function websiteExt(action: string, p: Record<string, unknown>, u: U): Promise<unknown> {
  allow(u, 'cms', action === 'getSiteContentAdmin' || action === 'listContactMessages' || action === 'listSiteImages' ? 'view' : 'edit');
  if (/SiteImage/.test(action)) return await siteImageAdmin(action, p, u);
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
    case 'getProjectProfit': allow(u, 'projects', 'view'); return await projectProfit(String(p.project_id));
    case 'listTransactions': allow(u, 'tx', 'view'); return await listTransactions(p, u);
    case 'getDashboard': allow(u, 'dashboard', 'view'); return await dashboard(p, u);
    case 'getPermissions': case 'listRoles': need(u, ['owner']); return { menus: MENU_ACTS, perms: await loadPerms(), roles: await rolesWithCounts() };
    case 'saveRole': {
      need(u, ['owner']);
      const name = str(p.name, 40).trim(); if (!name) throw new Fail('กรุณาใส่ชื่อ Role');
      const desc = str(p.desc, 200).trim();
      const roles = await loadRoles();
      let id = String(p.id || '');
      if (roles.some((r) => r.id !== id && r.name.toLowerCase() === name.toLowerCase())) throw new Fail('มี Role ชื่อนี้อยู่แล้ว');
      if (id) {
        if (id === 'owner') throw new Fail('Role เจ้าของระบบแก้ไขไม่ได้');
        const r = roles.find((x) => x.id === id); if (!r) throw new Fail('ไม่พบ Role นี้');
        r.name = name; r.desc = desc;
      } else { if (roles.length - 1 >= LIMITS.roles) throw new Fail('เพิ่ม Role ไม่ได้ — เต็มจำนวนสูงสุดแล้ว (' + LIMITS.roles + ' Role)'); id = 'r_' + crypto.randomUUID().replace(/-/g, '').slice(0, 8); roles.push({ id, name, desc }); }
      await saveRoles(roles, u);
      if (p.perms || !p.id) {
        const incoming = (p.perms || {}) as Record<string, Record<string, unknown>>;
        const cur = await loadPerms(), next: Record<string, Record<string, boolean>> = {};
        for (const m of Object.keys(MENU_ACTS)) { next[m] = {}; for (const a of MENU_ACTS[m]) next[m][a] = incoming[m]?.[a] === true; }
        cur[id] = next;
        must(await db.from('app_settings').upsert({ key: 'permissions', value: cur, updated_at: new Date().toISOString(), updated_by: u.display_name }));
      }
      await audit(u, p.id ? 'editrole' : 'addrole', 'role', id, (p.id ? 'แก้ไข Role ' : 'เพิ่ม Role ') + name);
      return { id };
    }
    case 'deleteRole': {
      need(u, ['owner']);
      const id = String(p.id || '');
      if (id === 'owner') throw new Fail('Role เจ้าของระบบลบไม่ได้');
      const roles = await loadRoles(), r = roles.find((x) => x.id === id); if (!r) throw new Fail('ไม่พบ Role นี้');
      const n = must<unknown[]>(await db.from('users').select('line_user_id').eq('role', id)).length;
      if (n > 0) throw new Fail('ลบ Role “' + r.name + '” ไม่ได้ เพราะยังมีผู้ใช้ ' + n + ' คนใช้งานอยู่ — ย้ายผู้ใช้เหล่านั้นไป Role อื่นก่อน');
      await saveRoles(roles.filter((x) => x.id !== id), u);
      const cur = await loadPerms(); // โหลดหลังลบ Role แล้ว จึงไม่มีสิทธิ์ของ Role นี้
      must(await db.from('app_settings').upsert({ key: 'permissions', value: cur, updated_at: new Date().toISOString(), updated_by: u.display_name }));
      await audit(u, 'delrole', 'role', id, 'ลบ Role ' + r.name);
      return { id };
    }
    case 'savePermissions': {
      need(u, ['owner']);
      const role = String(p.role);
      if (!(await loadRoles()).slice(1).some((r) => r.id === role)) throw new Fail('บทบาทนี้แก้สิทธิ์ไม่ได้');
      const incoming = (p.perms || {}) as Record<string, Record<string, unknown>>;
      const cur = await loadPerms(), next: Record<string, Record<string, boolean>> = {};
      for (const m of Object.keys(MENU_ACTS)) { next[m] = {}; for (const a of MENU_ACTS[m]) next[m][a] = incoming[m]?.[a] === true; }
      cur[role] = next;
      must(await db.from('app_settings').upsert({ key: 'permissions', value: cur, updated_at: new Date().toISOString(), updated_by: u.display_name }));
      await audit(u, 'saveperms', 'role', role, 'แก้ Role Matrix ของบทบาท ' + role);
      return { role };
    }
    case 'addUser': {
      need(u, ['owner']);
      const full = str(p.full_name, 120).trim(); if (!full) throw new Fail('กรุณาใส่ชื่อ-นามสกุล');
      if (!(await loadRoles()).some((r) => r.id === String(p.role))) throw new Fail('บทบาทไม่ถูกต้อง');
      await capCheck('users', LIMITS.users, 'ผู้ใช้');
      const id = 'inv_' + crypto.randomUUID().replace(/-/g, '').slice(0, 10), token = crypto.randomUUID().replace(/-/g, '');
      const expires = new Date(Date.now() + 7 * 86400000).toISOString();
      must(await db.from('users').insert({ line_user_id: id, display_name: str(p.display_name, 120).trim() || full, role: p.role, is_active: true, full_name: full, phone: str(p.phone, 40), note: str(p.note, 300), invite_token: token, invite_expires: expires }));
      await audit(u, 'adduser', 'user', id, 'สร้างบัญชี ' + full + ' (' + p.role + ')');
      return { id, token, expires };
    }
    case 'regenInvite': {
      need(u, ['owner']);
      const token = crypto.randomUUID().replace(/-/g, ''), expires = new Date(Date.now() + 7 * 86400000).toISOString();
      const r = must<unknown[]>(await db.from('users').update({ invite_token: token, invite_expires: expires }).eq('line_user_id', p.user_id).like('line_user_id', 'inv\\_%').select('line_user_id'));
      if (!r.length) throw new Fail('ไม่พบบัญชีที่รอผูก LINE');
      return { token, expires };
    }
    case 'deleteUser': {
      need(u, ['owner']);
      const r = must<unknown[]>(await db.from('users').delete().eq('line_user_id', p.user_id).like('line_user_id', 'inv\\_%').select('line_user_id'));
      if (!r.length) throw new Fail('ลบได้เฉพาะบัญชีที่ยังรอผูก LINE');
      await audit(u, 'deleteuser', 'user', String(p.user_id), 'ลบบัญชีที่รอผูก LINE'); return { id: p.user_id };
    }
    case 'listAudit': {
      allow(u, 'audit', 'view');
      const rows = must<{ ts: string; user_name: string; action: string; entity: string; entity_id: string; detail: string }[]>(await db.from('audit_log').select('*').order('id', { ascending: false }).limit(200));
      return rows.map((r) => ({ timestamp: bkk(r.ts), user: r.user_name, action: r.action, entity: r.entity, entity_id: r.entity_id, detail: r.detail }));
    }
    case 'listUsers': {
      need(u, ['owner']);
      return must<(U & { full_name: string; phone: string; note: string; invite_token: string | null; invite_expires: string | null })[]>(await db.from('users').select('*').order('created_at')).map((x) => {
        const linked = !x.line_user_id.startsWith('inv_');
        return { id: x.line_user_id, name: x.display_name, picture: x.picture_url, role: x.role, active: x.is_active, linked, full_name: x.full_name, phone: x.phone, note: x.note,
          invite_token: linked ? '' : (x.invite_token || ''), invite_expired: !linked && !!x.invite_expires && new Date(x.invite_expires) < new Date() };
      });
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
    case 'getSiteContentAdmin': case 'saveSiteContent': case 'listContactMessages': case 'setContactStatus':
    case 'listSiteImages': case 'uploadSiteImage': case 'importSiteImage': case 'deleteSiteImage': case 'cleanupSiteImages': return await websiteExt(action, p, u);
    default: throw new Fail('ไม่รู้จักคำสั่ง: ' + action);
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  try {
    let action = '', payload: Record<string, unknown> = {}, idToken = '', invite = '', sessionTok = '';
    if (req.method === 'GET') action = new URL(req.url).searchParams.get('action') || '';
    else { const b = JSON.parse(await req.text()); action = b.action; payload = b.payload || {}; idToken = b.idToken; invite = str(b.invite, 64); sessionTok = str(b.session, 600); }
    if (action === 'getSiteContent') return out({ ok: true, data: await siteContent(true) });
    if (action === 'submitContact') return out({ ok: true, data: await submitContact(payload) });
    if (req.method === 'GET') return out({ ok: true, data: 'OK' });
    const sub = await readSession(sessionTok);
    const line = sub ? { userId: sub, name: '', picture: '' } : await verifyLine(idToken);
    if (!line) return out({ ok: false, error: 'โทเคน LINE ไม่ถูกต้องหรือหมดอายุ' });
    const user = await resolveUser(line, invite);
    if (!user) return out({ ok: false, code: 'PENDING', error: 'บัญชีนี้ยังไม่ได้รับสิทธิ์ กรุณาแจ้งเจ้าของระบบให้เปิดใช้งาน' });
    if (user.role !== 'owner') user.perms = (await loadPerms())[user.role];
    user.role_name = ((await loadRoles()).find((r) => r.id === user.role) || { name: user.role }).name;
    const data = await route(action, payload, user);
    return out({ ok: true, me: publicUser(user), data, ...(!sub || action === 'me' ? { session: await makeSession(user.line_user_id) } : {}) });
  } catch (e) {
    if (!(e instanceof Fail)) console.error(e);
    return out({ ok: false, code: (e as Fail).code, error: e instanceof Fail ? e.message : 'เกิดข้อผิดพลาดภายในระบบ' });
  }
});
