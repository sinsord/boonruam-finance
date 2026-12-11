/* ระบบบริหารการเงินภายใน บริษัท บุญรวมการช่าง จำกัด — ผู้จัดทำ: Wasin Saibuakham */
(function () {
  'use strict';

  var CFG = window.APP_CONFIG;
  var $app = document.getElementById('app');

  // ---------- สถานะของแอป ----------
  var S = {
    me: null, idToken: null,
    cats: [], projects: [],
    view: 'dashboard', projId: '',
    group: 'month', dFrom: '', dTo: '',
    txFilter: { type: '', category: '', project_id: '', from: '', to: '', q: '' },
    charts: [],
    importRows: null, importName: ''
  };

  var ROLE_TH = { owner: 'เจ้าของระบบ', accountant: 'ฝ่ายบัญชี', staff: 'พนักงาน', viewer: 'ผู้ดูข้อมูล' };
  var STATUSES = ['รอดำเนินการ', 'กำลังดำเนินการ', 'เสร็จสิ้น', 'ยกเลิก'];

  // ---------- ตัวช่วย ----------
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function num(v) { var n = Number(String(v == null ? '' : v).replace(/,/g, '')); return isFinite(n) ? n : 0; }
  function money(v) { return num(v).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function pct(v) { return num(v).toLocaleString('th-TH', { maximumFractionDigits: 1 }) + '%'; }
  function fmtDate(v) {
    if (!v) return '-';
    var s = String(v);
    var m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return m[3] + '/' + m[2] + '/' + m[1];
    var d = new Date(s);
    if (isNaN(d)) return esc(s);
    return ('0' + d.getDate()).slice(-2) + '/' + ('0' + (d.getMonth() + 1)).slice(-2) + '/' + d.getFullYear();
  }
  function isoDate(v) {
    if (!v) return '';
    var s = String(v), m = s.match(/^(\d{4}-\d{2}-\d{2})/);
    if (m) return m[1];
    var d = new Date(s);
    return isNaN(d) ? '' : localIso(d);
  }
  function localIso(d) {
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }
  function safeUrl(u) { return /^https?:\/\//i.test(String(u || '')) ? String(u) : ''; }
  function typeTh(t) { return t === 'income' ? 'รายรับ' : 'รายจ่าย'; }
  function projName(id) {
    for (var i = 0; i < S.projects.length; i++) if (S.projects[i].id === id) return S.projects[i].name;
    return id ? String(id) : '-';
  }
  function role() { return S.me ? S.me.role : 'viewer'; }
  function isWriter() { return role() === 'owner' || role() === 'accountant'; }
  function canAdd() { return isWriter() || role() === 'staff'; }
  function isSalary(name) { return /เงินเดือน/.test(String(name || '')); }
  function visibleCats(type) {
    return S.cats.filter(function (c) {
      if (type && c.type !== type) return false;
      if (role() === 'staff' && isSalary(c.name)) return false;
      return true;
    });
  }
  function toast(msg, isErr) {
    var t = document.getElementById('toast');
    t.textContent = msg; t.className = 'toast' + (isErr ? ' err' : ''); t.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.hidden = true; }, 3200);
  }
  function destroyCharts() { S.charts.forEach(function (c) { c.destroy(); }); S.charts = []; }

  // ---------- เรียก API ----------
  function api(action, payload) {
    return fetch(CFG.API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ idToken: S.idToken, action: action, payload: payload || {} })
    }).then(function (r) { return r.json(); }).then(function (j) {
      if (j && j.me) S.me = j.me;
      if (!j || !j.ok) {
        var err = new Error((j && j.error) || 'เกิดข้อผิดพลาด');
        err.code = j && j.code;
        throw err;
      }
      return j.data;
    });
  }
  function isAuthErr(e) { return /token|expired|หมดอายุ|โทเคน|unauthor/i.test(e && e.message || ''); }
  function tokenInfo() {
    var t = S.idToken;
    if (!t) return { present: false };
    try {
      var b = JSON.parse(decodeURIComponent(escape(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))));
      return { present: true, aud: b.aud, iss: b.iss, expired: b.exp * 1000 < Date.now(), exp: new Date(b.exp * 1000).toLocaleString('th-TH') };
    } catch (x) { return { present: true, unreadable: true }; }
  }
  // ลองเข้าสู่ระบบใหม่ได้ 1 ครั้งต่อ session ถ้ายังไม่ผ่านให้แสดงสาเหตุ ไม่วนซ้ำ
  function authFailed(e) {
    var tried = sessionStorage.getItem('relogin') === '1';
    if (!tried) {
      sessionStorage.setItem('relogin', '1');
      try { liff.logout(); } catch (x) { /* ไม่ต้องทำอะไร */ }
      liff.login();
      return;
    }
    var ti = tokenInfo(), rows = '';
    if (!ti.present) rows = 'ไม่ได้รับ ID Token จาก LINE (ตรวจว่า LIFF เปิด scope "openid" แล้ว)';
    else if (ti.unreadable) rows = 'อ่าน ID Token ไม่ได้';
    else rows = 'aud (Channel ID): ' + ti.aud + '<br>หมดอายุ: ' + esc(ti.exp) + (ti.expired ? ' (หมดอายุแล้ว)' : '') + '<br>iss: ' + esc(ti.iss);
    $app.innerHTML = '<div class="center-screen">' + logoSvg(100, true) + '<h2>เข้าสู่ระบบไม่สำเร็จ</h2>' +
      '<p>' + esc((e && e.message) || 'ยืนยันตัวตนไม่ผ่าน') + '</p>' +
      '<p style="font-size:12px;text-align:left;background:#fff;padding:10px;border-radius:8px;word-break:break-all">' + rows + '</p>' +
      '<button class="btn" id="btn-relogin">ออกจากระบบแล้วลองใหม่</button></div>';
    document.getElementById('btn-relogin').onclick = function () {
      sessionStorage.removeItem('relogin');
      try { liff.logout(); } catch (x) { /* ไม่ต้องทำอะไร */ }
      location.reload();
    };
  }
  function handleErr(e) {
    if (e && e.code === 'PENDING') { showPending(); return; }
    if (isAuthErr(e)) { authFailed(e); return; }
    toast((e && e.message) || 'เกิดข้อผิดพลาด', true);
  }

  // ---------- โลโก้ (placeholder) ----------
  function logoSvg(size, full) {
    return '<svg class="' + (full ? 'logo-full' : '') + '" width="' + size + '" height="' + size + '" viewBox="0 0 64 64" role="img" aria-label="บุญรวมการช่าง">' +
      '<rect width="64" height="64" rx="14" fill="#1E3A5F"/>' +
      '<circle cx="32" cy="32" r="20" fill="none" stroke="#2E6BB8" stroke-width="6" stroke-dasharray="6 4"/>' +
      '<circle cx="32" cy="32" r="14" fill="#152A46"/>' +
      '<text x="32" y="41" font-size="24" font-weight="700" text-anchor="middle" fill="#fff" font-family="Arial,sans-serif">R</text></svg>';
  }

  // ---------- หน้าเต็มจอ ----------
  function showLoading(text) {
    $app.innerHTML = '<div class="center-screen"><div class="spinner"></div><p>' + esc(text || 'กำลังโหลด...') + '</p></div>';
  }
  function showLogin() {
    $app.innerHTML = '<div class="center-screen">' + logoSvg(180, true) +
      '<div><h1>ระบบบริหารการเงินภายในบริษัท</h1><p style="margin:6px auto 0">บุญรวมการช่าง จำกัด</p></div>' +
      '<button class="btn line" id="btn-login">เข้าสู่ระบบด้วย LINE</button></div>';
    document.getElementById('btn-login').onclick = function () { liff.login(); };
  }
  function showPending() {
    $app.innerHTML = '<div class="center-screen">' + logoSvg(120, true) +
      '<h2>บัญชีนี้รอเจ้าของระบบอนุมัติ</h2>' +
      '<p>ส่งคำขอเข้าใช้งานแล้ว เมื่อเจ้าของระบบอนุมัติ คุณจะเข้าใช้งานได้ทันที</p>' +
      '<button class="btn" id="btn-retry">ตรวจสอบอีกครั้ง</button></div>';
    document.getElementById('btn-retry').onclick = boot;
  }
  function showError(msg) {
    $app.innerHTML = '<div class="center-screen"><h2>ไม่สามารถเริ่มระบบได้</h2><p>' + esc(msg) + '</p><button class="btn" onclick="location.reload()">ลองใหม่</button></div>';
  }

  // ---------- เริ่มระบบ ----------
  function boot() {
    showLoading('กำลังเข้าสู่ระบบ...');
    if (typeof liff === 'undefined') { showError('โหลด LINE SDK ไม่สำเร็จ'); return; }
    liff.init({ liffId: CFG.LIFF_ID }).then(function () {
      if (!liff.isLoggedIn()) {
        if (liff.isInClient()) { liff.login(); return; }
        showLogin(); return;
      }
      S.idToken = liff.getIDToken();
      return api('me').then(function (d) {
        sessionStorage.removeItem('relogin');
        if (d && d.user) S.me = d.user;
        return Promise.all([api('listCategories'), api('listProjects')]);
      }).then(function (r) {
        S.cats = r[0] || []; S.projects = r[1] || [];
        renderShell();
      });
    }).catch(function (e) {
      if (e && e.code === 'PENDING') showPending();
      else if (isAuthErr(e)) authFailed(e);
      else showError((e && e.message) || 'เกิดข้อผิดพลาด');
    });
  }

  // ---------- โครงหลัก/เมนู ----------
  function menuItems() {
    var r = role(), m = [
      { id: 'dashboard', ico: '📊', label: 'ภาพรวม' },
      { id: 'tx', ico: '🧾', label: 'รายการรับ-จ่าย', short: 'รายการ' },
      { id: 'projects', ico: '🏗️', label: 'จัดการโครงการ', short: 'โครงการ' }
    ];
    if (r === 'owner' || r === 'accountant') {
      m.push({ id: 'audit', ico: '🕑', label: 'ประวัติการใช้งาน', short: 'ประวัติ' });
    }
    if (r === 'owner') m.push({ id: 'users', ico: '👥', label: 'จัดการผู้ใช้', short: 'ผู้ใช้' });
    return m;
  }
  function renderShell() {
    var u = S.me || {};
    var nav = menuItems().map(function (m) {
      return '<button class="nav-item" data-nav="' + m.id + '"><span class="ico">' + m.ico + '</span><span class="lg">' + esc(m.label) + '</span><span class="sm-l">' + esc(m.short || m.label) + '</span></button>';
    }).join('');
    var pic = safeUrl(u.picture) ? '<img class="avatar" src="' + esc(u.picture) + '" alt="">' : '<span class="avatar"></span>';
    $app.innerHTML =
      '<div class="shell"><nav class="sidebar">' +
      '<div class="brand">' + logoSvg(38) + '<div class="brand-title">บุญรวมการช่าง<small>ระบบการเงิน</small></div></div>' + nav +
      '<div class="spacer"></div><div class="me-box">' + pic + '<div><div class="name">' + esc(u.name) + '</div><div class="role">' + esc(ROLE_TH[u.role] || u.role) + '</div></div></div></nav>' +
      '<div style="flex:1;min-width:0"><div class="topbar"><div class="l">' + logoSvg(28) + '<b class="brand-title">บุญรวมการช่าง</b></div>' +
      '<div style="font-size:12px;opacity:.85">' + esc(u.name) + ' · ' + esc(ROLE_TH[u.role] || u.role) + '</div></div>' +
      '<main class="main" id="main"></main></div></div>';
    var allowed = menuItems().map(function (m) { return m.id; });
    if (allowed.indexOf(S.view) < 0) S.view = 'dashboard';
    go(S.view);
  }
  function go(view) {
    S.view = view;
    destroyCharts();
    Array.prototype.forEach.call(document.querySelectorAll('[data-nav]'), function (b) {
      b.classList.toggle('active', b.getAttribute('data-nav') === (view === 'project' ? 'projects' : view));
    });
    var main = document.getElementById('main');
    main.innerHTML = '<div class="empty"><div class="spinner" style="margin:0 auto"></div></div>';
    window.scrollTo(0, 0);
    var fn = { dashboard: viewDashboard, tx: viewTx, projects: viewProjects, project: viewProject, audit: viewAudit, users: viewUsers }[view];
    Promise.resolve().then(fn).catch(function (e) {
      main.innerHTML = '<div class="empty">โหลดข้อมูลไม่สำเร็จ</div>';
      handleErr(e);
    });
  }
  function main() { return document.getElementById('main'); }

  // ---------- Dashboard ----------
  function viewDashboard() {
    var p = { group: S.group };
    if (S.dFrom) p.from = S.dFrom;
    if (S.dTo) p.to = S.dTo;
    return Promise.all([api('getDashboard', p), api('listTransactions', {})]).then(function (r) {
      var d = r[0] || {}, txs = visibleTx(r[1] || []);
      txs.sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
      var segs = [['day', 'วัน'], ['month', 'เดือน'], ['year', 'ปี']].map(function (g) {
        return '<button data-group="' + g[0] + '" class="' + (S.group === g[0] ? 'on' : '') + '">' + g[1] + '</button>';
      }).join('');
      main().innerHTML =
        '<div class="page-head"><h2>ภาพรวมการเงิน</h2><div class="seg">' + segs + '</div></div>' +
        '<div class="filters"><div class="field"><label>ตั้งแต่วันที่</label><input type="date" id="d-from" value="' + esc(S.dFrom) + '"></div>' +
        '<div class="field"><label>ถึงวันที่</label><input type="date" id="d-to" value="' + esc(S.dTo) + '"></div></div>' +
        '<div class="kpis">' +
        kpi('ยอดคงเหลือ', d.balance, '') + kpi('รายรับ', d.income, 'in') + kpi('รายจ่าย', d.expense, 'out') + kpi('กำไร', d.profit, '') + '</div>' +
        '<div class="grid2"><div class="card"><h3>รายรับ-รายจ่าย</h3><div class="chart-box"><canvas id="ch-line"></canvas></div></div>' +
        '<div class="card"><h3>รายจ่ายตามหมวด</h3><div class="chart-box"><canvas id="ch-cat"></canvas></div></div></div>' +
        '<div class="card"><h3>รายการล่าสุด</h3>' + txTable(txs.slice(0, 10), false) + '</div>';
      drawCharts(d);
    });
  }
  function kpi(label, v, cls) {
    return '<div class="kpi ' + cls + '"><div class="label">' + esc(label) + '</div><div class="val">฿' + money(v) + '</div></div>';
  }
  function drawCharts(d) {
    if (typeof Chart === 'undefined') return;
    var series = d.series || [];
    S.charts.push(new Chart(document.getElementById('ch-line'), {
      type: 'line',
      data: {
        labels: series.map(function (s) { return s.key; }),
        datasets: [
          { label: 'รายรับ', data: series.map(function (s) { return num(s.income); }), borderColor: '#16A34A', backgroundColor: '#16A34A22', tension: .3, fill: true },
          { label: 'รายจ่าย', data: series.map(function (s) { return num(s.expense); }), borderColor: '#DC2626', backgroundColor: '#DC262622', tension: .3, fill: true }
        ]
      },
      options: { responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false }, plugins: { legend: { position: 'bottom' } } }
    }));
    var cats = d.expense_by_category || {}, labels = [], vals = [];
    function addCat(k, v) { if (role() === 'staff' && isSalary(k)) return; labels.push(k); vals.push(num(v)); }
    if (Array.isArray(cats)) cats.forEach(function (c) { addCat(c.category || c.name || c.key, c.amount || c.total || c.value); });
    else Object.keys(cats).forEach(function (k) { addCat(k, cats[k]); });
    var pal = ['#2E6BB8', '#DC2626', '#F59E0B', '#16A34A', '#7C3AED', '#0891B2', '#DB2777', '#64748B', '#65A30D', '#EA580C'];
    S.charts.push(new Chart(document.getElementById('ch-cat'), {
      type: 'doughnut',
      data: { labels: labels, datasets: [{ data: vals, backgroundColor: labels.map(function (_, i) { return pal[i % pal.length]; }) }] },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } } }
    }));
  }

  // ---------- รายการรับ-จ่าย ----------
  function visibleTx(list) {
    if (role() !== 'staff') return list;
    return list.filter(function (t) { return !isSalary(t.category); });
  }
  function txTable(rows, withActions) {
    if (!rows.length) return '<div class="empty">ไม่มีรายการ</div>';
    var body = rows.map(function (t) {
      var cls = t.type === 'income' ? 'income' : 'expense';
      var link = safeUrl(t.receipt_url) ? ' <a href="' + esc(t.receipt_url) + '" target="_blank" rel="noopener">📎</a>' : '';
      var act = '';
      if (withActions && isWriter()) {
        act = '<td class="nowrap"><button class="btn small" data-edit-tx="' + esc(t.id) + '">แก้ไข</button> <button class="btn small danger" data-del-tx="' + esc(t.id) + '">ลบ</button></td>';
      } else if (withActions) act = '<td></td>';
      return '<tr><td class="nowrap">' + fmtDate(t.date) + '</td><td><span class="badge ' + (t.type === 'income' ? 'green' : 'red') + '">' + typeTh(t.type) + '</span></td>' +
        '<td>' + esc(t.category) + '</td><td>' + esc(t.description) + link + '</td><td>' + esc(projName(t.project_id)) + '</td>' +
        '<td class="right nowrap ' + cls + '">' + (t.type === 'income' ? '+' : '-') + money(t.amount) + '</td>' + act + '</tr>';
    }).join('');
    return '<div class="table-wrap"><table><thead><tr><th>วันที่</th><th>ประเภท</th><th>หมวด</th><th>รายละเอียด</th><th>งาน</th><th class="right">จำนวนเงิน</th>' + (withActions ? '<th></th>' : '') + '</tr></thead><tbody>' + body + '</tbody></table></div>';
  }
  var txCache = [];
  function viewTx() {
    var f = S.txFilter, p = {};
    Object.keys(f).forEach(function (k) { if (f[k]) p[k] = f[k]; });
    var catOpts = '<option value="">ทุกหมวด</option>' + visibleCats().map(function (c) {
      return '<option value="' + esc(c.name) + '"' + (f.category === c.name ? ' selected' : '') + '>' + esc(c.name) + '</option>';
    }).join('');
    var projOpts = '<option value="">ทุกงาน</option>' + S.projects.map(function (pr) {
      return '<option value="' + esc(pr.id) + '"' + (f.project_id === pr.id ? ' selected' : '') + '>' + esc(pr.name) + '</option>';
    }).join('');
    var addBtn = canAdd() ? '<button class="btn primary" id="btn-add-tx">+ เพิ่มรายการ</button>' : '';
    var impBtn = '';
    main().innerHTML =
      '<div class="page-head"><h2>รายการรับ-จ่าย</h2><div class="actions">' + impBtn + addBtn + '</div></div>' +
      '<div class="card"><div class="filters">' +
      '<div class="field"><label>ตั้งแต่</label><input type="date" data-f="from" value="' + esc(f.from) + '"></div>' +
      '<div class="field"><label>ถึง</label><input type="date" data-f="to" value="' + esc(f.to) + '"></div>' +
      '<div class="field"><label>ประเภท</label><select data-f="type"><option value="">ทั้งหมด</option><option value="income"' + (f.type === 'income' ? ' selected' : '') + '>รายรับ</option><option value="expense"' + (f.type === 'expense' ? ' selected' : '') + '>รายจ่าย</option></select></div>' +
      '<div class="field"><label>หมวด</label><select data-f="category">' + catOpts + '</select></div>' +
      '<div class="field"><label>งาน</label><select data-f="project_id">' + projOpts + '</select></div>' +
      '<div class="field"><label>ค้นหา</label><input type="search" data-f="q" placeholder="รายละเอียด..." value="' + esc(f.q) + '"></div></div>' +
      '<div id="tx-list"><div class="empty">กำลังโหลด...</div></div></div>';
    return loadTxList();
  }
  function loadTxList() {
    var f = S.txFilter, p = {};
    Object.keys(f).forEach(function (k) { if (f[k]) p[k] = f[k]; });
    return api('listTransactions', p).then(function (rows) {
      rows = visibleTx(rows || []);
      rows.sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
      txCache = rows;
      var el = document.getElementById('tx-list');
      if (!el) return;
      var inc = 0, exp = 0;
      rows.forEach(function (t) { if (t.type === 'income') inc += num(t.amount); else exp += num(t.amount); });
      el.innerHTML = '<p class="muted">' + rows.length + ' รายการ · รายรับ <b class="income">' + money(inc) + '</b> · รายจ่าย <b class="expense">' + money(exp) + '</b></p>' + txTable(rows, true);
    });
  }

  // ---------- ฟอร์มรายการ ----------
  function modal(title, bodyHtml, onSave, saveLabel) {
    var bg = document.createElement('div');
    bg.className = 'modal-bg';
    bg.innerHTML = '<div class="modal" role="dialog"><h3>' + esc(title) + '</h3><form id="m-form">' + bodyHtml +
      '<div class="modal-foot"><button type="button" class="btn" data-close>ยกเลิก</button>' +
      (onSave ? '<button type="submit" class="btn primary">' + esc(saveLabel || 'บันทึก') + '</button>' : '') + '</div></form></div>';
    document.body.appendChild(bg);
    function close() { bg.remove(); }
    bg.addEventListener('click', function (e) { if (e.target === bg || e.target.hasAttribute('data-close')) close(); });
    var form = bg.querySelector('#m-form');
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!onSave) return;
      var btn = form.querySelector('button[type=submit]');
      btn.disabled = true;
      Promise.resolve(onSave(form)).then(function (ok) {
        if (ok !== false) close(); else btn.disabled = false;
      }).catch(function (err) { btn.disabled = false; handleErr(err); });
    });
    return { close: close, el: bg };
  }
  function formVals(form) {
    var o = {};
    Array.prototype.forEach.call(form.elements, function (el) { if (el.name) o[el.name] = el.value; });
    return o;
  }
  function openTxForm(t, preset) {
    var edit = !!t;
    t = t || Object.assign({ date: localIso(new Date()), type: 'expense', category: '', amount: '', description: '', project_id: '', receipt_url: '' }, preset || {});
    var staffOnly = role() === 'staff';
    var typeSel = staffOnly ? '<input type="hidden" name="type" value="expense"><input value="รายจ่าย" disabled>' :
      '<select name="type" id="f-type"><option value="expense"' + (t.type === 'expense' ? ' selected' : '') + '>รายจ่าย</option><option value="income"' + (t.type === 'income' ? ' selected' : '') + '>รายรับ</option></select>';
    var projOpts = '<option value="">- ไม่ระบุงาน -</option>' + S.projects.map(function (p) {
      return '<option value="' + esc(p.id) + '"' + (t.project_id === p.id ? ' selected' : '') + '>' + esc(p.name) + '</option>';
    }).join('');
    var m = modal(edit ? 'แก้ไขรายการ' :'เพิ่มรายการ',
      '<div class="form-grid">' +
      '<div class="field"><label>วันที่</label><input type="date" name="date" required value="' + esc(isoDate(t.date)) + '"></div>' +
      '<div class="field"><label>ประเภท</label>' + typeSel + '</div>' +
      '<div class="field"><label>หมวด</label><select name="category" id="f-cat" required></select></div>' +
      '<div class="field"><label>งาน/โครงการ</label><select name="project_id">' + projOpts + '</select></div>' +
      '<div class="field"><label>จำนวนเงิน (บาท)</label><input type="number" name="amount" step="0.01" min="0.01" inputmode="decimal" required value="' + esc(t.amount) + '"></div>' +
      '<div class="field"><label>ลิงก์ใบเสร็จ (ถ้ามี)</label><input type="url" name="receipt_url" placeholder="https://" value="' + esc(t.receipt_url) + '"></div>' +
      '<div class="field full"><label>รายละเอียด</label><textarea name="description" rows="2">' + esc(t.description) + '</textarea></div></div>',
      function (form) {
        var v = formVals(form);
        var payload = { date: v.date, type: v.type, category: v.category, amount: num(v.amount), description: v.description, project_id: v.project_id, receipt_url: v.receipt_url };
        if (!(payload.amount > 0)) { toast('จำนวนเงินต้องมากกว่า 0', true); return false; }
        if (edit) { payload.id = t.id; return api('updateTransaction', payload).then(function () { toast('แก้ไขแล้ว'); refreshView(); }); }
        return api('addTransaction', payload).then(function () { toast('บันทึกแล้ว'); refreshView(); });
      });
    function fillCats() {
      var type = m.el.querySelector('[name=type]').value;
      var list = visibleCats(type);
      var sel = m.el.querySelector('#f-cat');
      sel.innerHTML = '<option value="">- เลือกหมวด -</option>' + list.map(function (c) {
        return '<option value="' + esc(c.name) + '"' + (t.category === c.name ? ' selected' : '') + '>' + esc(c.name) + '</option>';
      }).join('');
    }
    fillCats();
    var ts = m.el.querySelector('#f-type');
    if (ts) ts.addEventListener('change', function () { t.category = ''; fillCats(); });
    if (isWriter()) {
      var add = document.createElement('button');
      add.type = 'button'; add.className = 'btn small'; add.textContent = '+ เพิ่มหมวดใหม่';
      add.style.marginTop = '6px';
      add.onclick = function () { openCatForm(function () { fillCats(); }); };
      m.el.querySelector('#f-cat').parentNode.appendChild(add);
    }
  }
  function openCatForm(done) {
    modal('เพิ่มหมวดใหม่',
      '<div class="form-grid"><div class="field"><label>ชื่อหมวด</label><input name="name" required></div>' +
      '<div class="field"><label>ประเภท</label><select name="type"><option value="expense">รายจ่าย</option><option value="income">รายรับ</option></select></div></div>',
      function (form) {
        var v = formVals(form);
        return api('addCategory', { name: v.name.trim(), type: v.type }).then(function () {
          return api('listCategories');
        }).then(function (c) { S.cats = c || []; toast('เพิ่มหมวดแล้ว'); if (done) done(); });
      });
  }
  function refreshView() { go(S.view); }

  // ---------- งาน/โครงการ ----------
  // ---------- จัดการโครงการ: รายการโครงการ (ตามดีไซน์ในแคนวาส) ----------
  var PALETTE = ['#2E6BB8', '#16A34A', '#b45309', '#7c3aed', '#0891b2'];
  var projMembers = null; // รายชื่อทีมงานทั้งหมด (null = แบ็กเอนด์ยังไม่รองรับ)
  function statusCls(st) { return st === 'เสร็จสิ้น' ? 'b-done' : (st === 'ยกเลิก' ? 'b-out' : (st === 'รอดำเนินการ' ? 'b-wait' : 'b-run')); }
  function budgetPct(p) { var cv = num(p.contract_value); return cv > 0 ? Math.round(num(p.expense) / cv * 100) : 0; }
  function budgetColor(pc) { return pc >= 90 ? 'var(--expense)' : (pc >= 70 ? '#F59E0B' : 'var(--accent)'); }
  function avatarsHtml(list) {
    if (!list || !list.length) return '<span class="muted">—</span>';
    var shown = list.slice(0, 3).map(function (m, i) {
      return '<span class="avatar-s" style="background:' + PALETTE[i % 5] + '">' + esc(String(m.name || '?').charAt(0)) + '</span>';
    }).join('');
    if (list.length > 3) shown += '<span class="avatar-s" style="background:#64748b">+' + (list.length - 3) + '</span>';
    return '<span class="avatar-row">' + shown + '</span>';
  }
  function membersOf(id) {
    return (projMembers || []).filter(function (m) { return String(m.project_id) === String(id); });
  }
  function projKpi(label, val, color, sub) {
    return '<div class="kpi2"><div class="kl">' + esc(label) + '</div><div class="kv" style="color:' + (color || 'inherit') + '">' + val + '</div><div class="ks">' + esc(sub || '') + '</div></div>';
  }
  function filteredProjects() {
    var q = (S.pq || '').trim().toLowerCase(), st = S.pst || '';
    return S.projects.filter(function (p) {
      if (st && p.status !== st) return false;
      if (!q) return true;
      return [p.name, p.customer, p.po_number].join(' ').toLowerCase().indexOf(q) >= 0;
    });
  }
  function projRowsHtml(list) {
    if (!list.length) return '<tr><td colspan="8" class="empty">ไม่พบโครงการ</td></tr>';
    return list.map(function (p) {
      var pc = budgetPct(p), mem = membersOf(p.id), profit = num(p.profit);
      return '<tr><td><a href="#" class="plink" data-open-proj="' + esc(p.id) + '">' + esc(p.name) + '</a><div class="muted sm">' + esc(p.customer || '') + '</div></td>' +
        '<td class="muted">' + esc(p.po_number || '-') + '</td>' +
        '<td class="right num">฿' + money0(p.contract_value) + '</td>' +
        '<td style="min-width:150px"><div class="between sm"><span class="num expense">฿' + money0(p.expense) + '</span><span class="muted">' + pc + '%</span></div><div class="bar"><i style="width:' + Math.min(100, pc) + '%;background:' + budgetColor(pc) + '"></i></div></td>' +
        '<td class="right num ' + (profit >= 0 ? 'income' : 'expense') + '">฿' + money0(profit) + '</td>' +
        '<td class="right">' + (num(p.income) > 0 ? pct(p.margin) : '—') + '</td>' +
        '<td>' + (projMembers ? avatarsHtml(mem) : '<span class="muted">—</span>') + '</td>' +
        '<td><span class="badge ' + statusCls(p.status) + '">' + esc(p.status || '-') + '</span></td></tr>';
    }).join('');
  }
  function projCardsHtml(list) {
    if (!list.length) return '<div class="card empty">ไม่พบโครงการ</div>';
    return list.map(function (p) {
      var pc = budgetPct(p), mem = membersOf(p.id), profit = num(p.profit);
      return '<a href="#" class="card pcard" data-open-proj="' + esc(p.id) + '">' +
        '<div class="between top"><div style="min-width:0"><div class="pname">' + esc(p.name) + '</div><div class="muted xs">' + esc(p.customer || '') + ' · ' + esc(p.po_number || '-') + '</div></div><span class="badge ' + statusCls(p.status) + '">' + esc(p.status || '-') + '</span></div>' +
        '<div class="three"><div><div class="xs muted">มูลค่างาน</div><div class="num sm">฿' + money0(p.contract_value) + '</div></div><div><div class="xs muted">ต้นทุน</div><div class="num sm expense">฿' + money0(p.expense) + '</div></div><div><div class="xs muted">กำไร</div><div class="num sm ' + (profit >= 0 ? 'income' : 'expense') + '">฿' + money0(profit) + '</div></div></div>' +
        '<div class="bar"><i style="width:' + Math.min(100, pc) + '%;background:' + budgetColor(pc) + '"></i></div>' +
        '<div class="between xs muted" style="margin-top:8px"><span>ใช้งบ ' + pc + '%</span>' + (projMembers ? (mem.length ? avatarsHtml(mem) : '<span>ยังไม่มีทีม</span>') : '') + '</div></a>';
    }).join('');
  }
  function money0(v) { return num(v).toLocaleString('th-TH', { maximumFractionDigits: 0 }); }
  function paintProjList() {
    var list = filteredProjects();
    var t = document.getElementById('pj-rows'), c = document.getElementById('pj-cards'), n = document.getElementById('pj-count');
    if (t) t.innerHTML = projRowsHtml(list);
    if (c) c.innerHTML = projCardsHtml(list);
    if (n) n.textContent = 'แสดง ' + list.length + ' จาก ' + S.projects.length + ' โครงการ · กดชื่อโครงการเพื่อเปิดรายละเอียด';
  }
  function viewProjects() {
    return Promise.all([api('listProjects'), api('listProjectMembers', {}).catch(function () { return null; })]).then(function (r) {
      S.projects = r[0] || []; projMembers = r[1];
      var ps = S.projects.filter(function (p) { return p.status !== 'ยกเลิก'; });
      var run = S.projects.filter(function (p) { return p.status === 'กำลังดำเนินการ'; }).length;
      var done = S.projects.filter(function (p) { return p.status === 'เสร็จสิ้น'; }).length;
      var wait = S.projects.filter(function (p) { return p.status === 'รอดำเนินการ'; }).length;
      var contract = 0, cost = 0, profit = 0;
      ps.forEach(function (p) { contract += num(p.contract_value); cost += num(p.expense); profit += num(p.profit); });
      var stOpts = ['', 'กำลังดำเนินการ', 'เสร็จสิ้น', 'รอดำเนินการ', 'ยกเลิก'].map(function (s) {
        return '<option value="' + esc(s) + '"' + ((S.pst || '') === s ? ' selected' : '') + '>' + (s || 'ทั้งหมด') + '</option>';
      }).join('');
      main().innerHTML =
        '<div class="page-head"><div><h2>จัดการโครงการ</h2><div class="muted sm">ภาพรวมมูลค่า ต้นทุน กำไร และทีมงานของทุกโครงการ</div></div></div>' +
        '<div class="kpi2-row">' +
        projKpi('โครงการทั้งหมด', S.projects.length, '', 'กำลังดำเนินการ ' + run + ' · เสร็จสิ้น ' + done + ' · รอ ' + wait) +
        projKpi('มูลค่างานรวม', '฿' + money0(contract), '', 'ทุกโครงการที่ยังไม่ยกเลิก') +
        projKpi('ซื้อของ/ต้นทุนรวม', '฿' + money0(cost), 'var(--expense)', contract > 0 ? 'คิดเป็น ' + Math.round(cost / contract * 100) + '% ของมูลค่างาน' : '') +
        projKpi('กำไรรวม', '฿' + money0(profit), 'var(--income)', 'จากรายรับที่รับแล้ว') + '</div>' +
        '<div class="card toolbar"><div class="field grow"><label>ค้นหา</label><input type="search" id="pj-q" placeholder="ชื่อโครงการ / ลูกค้า / เลข PO" value="' + esc(S.pq || '') + '"></div>' +
        '<div class="field" style="min-width:170px"><label>สถานะ</label><select id="pj-st">' + stOpts + '</select></div>' +
        '<div class="actions" style="margin-left:auto"><button class="btn" data-pjl-export>⬇ Export Excel</button>' + (isWriter() ? '<button class="btn primary" id="btn-add-proj">+ เพิ่มโครงการ</button>' : '') + '</div></div>' +
        '<div class="card pj-desktop" style="padding:4px 4px 0"><div class="table-wrap"><table style="min-width:980px"><thead><tr><th>โครงการ / ลูกค้า</th><th>เลขที่ PO</th><th class="right">มูลค่างาน</th><th>ซื้อของ/ต้นทุน (ใช้งบ)</th><th class="right">กำไร</th><th class="right">Margin</th><th>ทีมงาน</th><th>สถานะ</th></tr></thead><tbody id="pj-rows"></tbody></table></div>' +
        '<div id="pj-count" class="muted sm" style="padding:14px 18px;border-top:1px solid #f3f5f9"></div></div>' +
        '<div class="pj-mobile" id="pj-cards"></div>';
      paintProjList();
    });
  }
  function exportProjectList() {
    if (typeof XLSX === 'undefined') return;
    var rows = [['โครงการ', 'ลูกค้า', 'เลขที่ PO', 'มูลค่างาน', 'ต้นทุน', 'กำไร', '% Margin', 'สถานะ', 'วันเข้า onsite', 'วันจบงาน']].concat(filteredProjects().map(function (p) {
      return [p.name, p.customer, p.po_number, num(p.contract_value), num(p.expense), num(p.profit), num(p.margin), p.status, isoDate(p.onsite_start_date), isoDate(p.end_date)];
    }));
    var wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'โครงการ');
    XLSX.writeFile(wb, 'รายการโครงการ.xlsx');
  }
  function openProjForm(p) {
    var edit = !!p;
    p = p || { name: '', customer: '', po_number: '', contract_value: '', status: STATUSES[1], onsite_start_date: '', end_date: '', note: '', po_file_url: '' };
    var sts = STATUSES.slice();
    if (p.status && sts.indexOf(p.status) < 0) sts.push(p.status);
    var stOpts = sts.map(function (s) { return '<option' + (p.status === s ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join('');
    modal(edit ? 'แก้ไขงาน' : 'เพิ่มงาน',
      '<div class="form-grid">' +
      '<div class="field full"><label>ชื่องาน</label><input name="name" required value="' + esc(p.name) + '"></div>' +
      '<div class="field"><label>ลูกค้า</label><input name="customer" value="' + esc(p.customer) + '"></div>' +
      '<div class="field"><label>เลขที่ PO</label><input name="po_number" value="' + esc(p.po_number) + '"></div>' +
      '<div class="field"><label>มูลค่างาน (บาท)</label><input type="number" name="contract_value" step="0.01" min="0" inputmode="decimal" value="' + esc(p.contract_value) + '"></div>' +
      '<div class="field"><label>สถานะ</label><select name="status">' + stOpts + '</select></div>' +
      '<div class="field"><label>วันเข้า onsite</label><input type="date" name="onsite_start_date" value="' + esc(isoDate(p.onsite_start_date)) + '"></div>' +
      '<div class="field"><label>วันจบงาน</label><input type="date" name="end_date" value="' + esc(isoDate(p.end_date)) + '"></div>' +
      '<div class="field full"><label>ลิงก์ไฟล์ PO</label><input type="url" name="po_file_url" placeholder="https://" value="' + esc(p.po_file_url) + '"></div>' +
      '<div class="field full"><label>หมายเหตุ</label><textarea name="note" rows="2">' + esc(p.note) + '</textarea></div></div>',
      function (form) {
        var v = formVals(form);
        v.contract_value = num(v.contract_value);
        if (edit) v.id = p.id;
        return api(edit ? 'updateProject' : 'addProject', v).then(function () { toast('บันทึกแล้ว'); refreshView(); });
      });
  }
  function openProjDetail(id) {
    api('getProjectProfit', { project_id: id }).then(function (d) {
      d = d || {};
      var cats = d.expense_by_category || {}, rows = '';
      if (Array.isArray(cats)) cats.forEach(function (c) { rows += '<tr><td>' + esc(c.category || c.name) + '</td><td class="right">' + money(c.amount || c.total) + '</td></tr>'; });
      else Object.keys(cats).forEach(function (k) { rows += '<tr><td>' + esc(k) + '</td><td class="right">' + money(cats[k]) + '</td></tr>'; });
      modal(projName(id),
        '<div class="kpis" style="grid-template-columns:1fr 1fr">' + kpi('รายรับ', d.income, 'in') + kpi('ต้นทุน', d.expense, 'out') + kpi('กำไร', d.profit, '') + kpi('% Margin', 0, '').replace('฿0.00', pct(d.margin)) + '</div>' +
        '<h3>ต้นทุนตามหมวด</h3>' + (rows ? '<div class="table-wrap"><table><tbody>' + rows + '</tbody></table></div>' : '<div class="empty">ยังไม่มีรายจ่าย</div>'), null);
    }).catch(handleErr);
  }

  // ---------- นำเข้า Excel ----------
  var ALIAS = {
    date: ['วันที่', 'date'],
    type: ['ประเภท', 'type'],
    category: ['หมวด', 'หมวดหมู่', 'category'],
    description: ['รายละเอียด', 'รายการ', 'description', 'detail'],
    amount: ['จำนวนเงิน', 'จำนวน', 'amount', 'ยอดเงิน'],
    project: ['งาน', 'โครงการ', 'project', 'project_id']
  };
  function viewImport() {
    main().innerHTML = '<div class="page-head"><h2>นำเข้าจาก Excel</h2></div>' +
      '<div class="card"><div class="dropzone"><p><b>เลือกไฟล์ Excel (.xlsx / .xls / .csv)</b></p>' +
      '<input type="file" id="imp-file" accept=".xlsx,.xls,.csv"><p class="hint">คอลัมน์ที่รองรับ: วันที่ · ประเภท (รายรับ/รายจ่าย) · หมวด · รายละเอียด · จำนวนเงิน · งาน<br>แถวแรกต้องเป็นหัวตาราง</p></div>' +
      '<div id="imp-result"></div></div>';
    document.getElementById('imp-file').addEventListener('change', onImportFile);
  }
  function normHeader(h) { return String(h).trim().toLowerCase(); }
  function parseDate(v) {
    if (v instanceof Date && !isNaN(v)) return localIso(new Date(v.getTime() + 12 * 3600 * 1000));
    if (typeof v === 'number' && window.XLSX && XLSX.SSF) {
      var o = XLSX.SSF.parse_date_code(v);
      if (o) return o.y + '-' + ('0' + o.m).slice(-2) + '-' + ('0' + o.d).slice(-2);
    }
    var s = String(v || '').trim(), m;
    if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2);
    if ((m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})/))) {
      var y = Number(m[3]); if (y > 2400) y -= 543;
      return y + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
    }
    return '';
  }
  function onImportFile(e) {
    var file = e.target.files[0];
    if (!file) return;
    S.importName = file.name;
    var fr = new FileReader();
    fr.onload = function () {
      try {
        var wb = XLSX.read(new Uint8Array(fr.result), { type: 'array', cellDates: true });
        var sheet = wb.Sheets[wb.SheetNames[0]];
        var raw = XLSX.utils.sheet_to_json(sheet, { defval: '', raw: true });
        S.importRows = raw.map(mapImportRow);
        renderImportPreview();
      } catch (err) { toast('อ่านไฟล์ไม่ได้: ' + err.message, true); }
    };
    fr.readAsArrayBuffer(file);
  }
  function pick(row, key) {
    var keys = Object.keys(row);
    for (var i = 0; i < keys.length; i++) {
      if (ALIAS[key].indexOf(normHeader(keys[i])) >= 0) return row[keys[i]];
    }
    return '';
  }
  function mapImportRow(row) {
    var errs = [];
    var date = parseDate(pick(row, 'date'));
    if (!date) errs.push('วันที่ไม่ถูกต้อง');
    var tRaw = String(pick(row, 'type')).trim().toLowerCase(), type = '';
    if (/รายรับ|income|รับ/.test(tRaw)) type = 'income';
    else if (/รายจ่าย|expense|จ่าย/.test(tRaw)) type = 'expense';
    else errs.push('ประเภทไม่ถูกต้อง');
    var category = String(pick(row, 'category')).trim();
    if (!category) errs.push('ไม่มีหมวด');
    var amount = num(pick(row, 'amount'));
    if (!(amount > 0)) errs.push('จำนวนเงินไม่ถูกต้อง');
    var pName = String(pick(row, 'project')).trim(), pid = '';
    if (pName) {
      var f = S.projects.filter(function (p) { return p.id === pName || p.name === pName; })[0];
      if (f) pid = f.id; else errs.push('ไม่พบงาน "' + pName + '"');
    }
    return { date: date, type: type, category: category, amount: amount, description: String(pick(row, 'description')).trim(), project_id: pid, projectName: pName, errs: errs };
  }
  function renderImportPreview() {
    var rows = S.importRows || [], ok = rows.filter(function (r) { return !r.errs.length; });
    var body = rows.slice(0, 500).map(function (r, i) {
      return '<tr class="' + (r.errs.length ? 'err' : '') + '"><td>' + (i + 2) + '</td><td>' + fmtDate(r.date) + '</td><td>' + (r.type ? typeTh(r.type) : '-') + '</td><td>' + esc(r.category) + '</td><td>' + esc(r.description) + '</td><td class="right">' + money(r.amount) + '</td><td>' + esc(r.projectName) + '</td><td class="expense">' + esc(r.errs.join(', ')) + '</td></tr>';
    }).join('');
    document.getElementById('imp-result').innerHTML =
      '<p style="margin-top:14px">ทั้งหมด <b>' + rows.length + '</b> แถว · พร้อมนำเข้า <b class="income">' + ok.length + '</b> · ผิดพลาด <b class="expense">' + (rows.length - ok.length) + '</b> (แถวผิดจะถูกข้าม)</p>' +
      '<div class="table-wrap"><table><thead><tr><th>แถว</th><th>วันที่</th><th>ประเภท</th><th>หมวด</th><th>รายละเอียด</th><th class="right">จำนวนเงิน</th><th>งาน</th><th>ปัญหา</th></tr></thead><tbody>' + body + '</tbody></table></div>' +
      '<div class="actions" style="margin-top:12px"><button class="btn primary" id="btn-do-import"' + (ok.length ? '' : ' disabled') + '>นำเข้า ' + ok.length + ' รายการ</button></div>';
    document.getElementById('btn-do-import').onclick = function () {
      var btn = this; btn.disabled = true;
      var payload = ok.map(function (r) { return { date: r.date, type: r.type, category: r.category, amount: r.amount, description: r.description, project_id: r.project_id }; });
      api('importTransactions', { rows: payload, filename: S.importName }).then(function () {
        toast('นำเข้าแล้ว ' + payload.length + ' รายการ');
        S.importRows = null; go('tx');
      }).catch(function (err) { btn.disabled = false; handleErr(err); });
    };
  }

  // ---------- ประวัติ / ผู้ใช้ ----------
  function viewAudit() {
    return api('listAudit').then(function (rows) {
      rows = rows || [];
      var body = rows.map(function (r) {
        return '<tr><td class="nowrap">' + esc(String(r.timestamp).replace('T', ' ').slice(0, 19)) + '</td><td>' + esc(r.user) + '</td><td><span class="badge">' + esc(r.action) + '</span></td><td>' + esc(r.entity) + ' ' + esc(r.entity_id) + '</td><td>' + esc(typeof r.detail === 'object' ? JSON.stringify(r.detail) : r.detail) + '</td></tr>';
      }).join('');
      main().innerHTML = '<div class="page-head"><h2>ประวัติการใช้งาน</h2></div><div class="card">' +
        (rows.length ? '<div class="table-wrap"><table><thead><tr><th>เวลา</th><th>ผู้ใช้</th><th>การกระทำ</th><th>รายการ</th><th>รายละเอียด</th></tr></thead><tbody>' + body + '</tbody></table></div>' : '<div class="empty">ยังไม่มีประวัติ</div>') + '</div>';
    });
  }
  function viewUsers() {
    return api('listUsers').then(function (users) {
      users = users || [];
      var body = users.map(function (u) {
        var opts = Object.keys(ROLE_TH).map(function (r) { return '<option value="' + r + '"' + (u.role === r ? ' selected' : '') + '>' + ROLE_TH[r] + '</option>'; }).join('');
        if (!ROLE_TH[u.role]) opts = '<option value="' + esc(u.role) + '" selected>' + esc(u.role) + ' (รออนุมัติ)</option>' + opts;
        var on = u.active === true || u.active === 'TRUE' || u.active === 'true' || u.active === 1;
        var pic = safeUrl(u.picture) ? '<img class="avatar" src="' + esc(u.picture) + '" alt="">' : '<span class="avatar"></span>';
        return '<tr><td style="display:flex;gap:8px;align-items:center">' + pic + esc(u.name) + '</td>' +
          '<td><select data-user-role="' + esc(u.id) + '">' + opts + '</select></td>' +
          '<td><label><input type="checkbox" data-user-active="' + esc(u.id) + '"' + (on ? ' checked' : '') + '> ' + (on ? 'ใช้งาน' : 'ปิด') + '</label></td></tr>';
      }).join('');
      main().innerHTML = '<div class="page-head"><h2>จัดการผู้ใช้</h2></div><div class="card">' +
        (users.length ? '<div class="table-wrap"><table><thead><tr><th>ชื่อ</th><th>สิทธิ์</th><th>สถานะ</th></tr></thead><tbody>' + body + '</tbody></table></div>' : '<div class="empty">ไม่มีผู้ใช้</div>') + '</div>';
    });
  }

  // ---------- หน้าจัดการโครงการ (รายละเอียดรายโครงการ) ----------
  var PD = null; // ข้อมูลโครงการที่เปิดอยู่ (ใช้ export)
  var DOC_TYPES = ['PO', 'ใบเสนอราคา', 'สัญญา', 'ใบเสร็จ/ใบกำกับภาษี', 'แบบ/แปลน', 'อื่นๆ'];
  function backendHint(what) {
    return '<div class="empty">ยังใช้' + what + 'ไม่ได้ — ต้องติดตั้งส่วนเพิ่มแบ็กเอนด์ (backend/ProjectExt.gs) ก่อน</div>';
  }
  function openProject(id) { S.projId = id; go('project'); }

  function viewProject() {
    var id = S.projId;
    return Promise.all([
      api('listProjects'),
      api('getProjectProfit', { project_id: id }),
      api('listTransactions', { project_id: id }),
      api('listProjectMembers', { project_id: id }).catch(function () { return null; }),
      api('listProjectDocs', { project_id: id }).catch(function () { return null; })
    ]).then(function (r) {
      S.projects = r[0] || [];
      var p = S.projects.filter(function (x) { return String(x.id) === String(id); })[0];
      if (!p) { main().innerHTML = '<div class="empty">ไม่พบโครงการ</div>'; return; }
      var txs = visibleTx(r[2] || []);
      txs.sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
      PD = { proj: p, profit: r[1] || {}, txs: txs, members: r[3], docs: r[4] };
      txCache = txs;
      renderProject();
    });
  }
  function renderProject() {
    var p = PD.proj, pf = PD.profit, cv = num(p.contract_value);
    var inc = num(pf.income != null ? pf.income : p.income), exp = num(pf.expense != null ? pf.expense : p.expense);
    var profit = pf.profit != null ? num(pf.profit) : inc - exp;
    var margin = pf.margin != null ? pf.margin : p.margin;
    var pc = cv > 0 ? Math.round(exp / cv * 100) : 0;
    var poLink = safeUrl(p.po_file_url) ? '<a href="' + esc(p.po_file_url) + '" target="_blank" rel="noopener">เปิดไฟล์ PO</a>' : '<span class="muted">—</span>';
    var members = PD.members, docs = PD.docs;
    var labor = (members || []).reduce(function (s, m) { return s + num(m.daily_wage) * num(m.days); }, 0);

    var html = '<div class="page-head"><div><a href="#" class="backlink" data-pj-back>‹ กลับไปรายการโครงการ</a><h2>' + esc(p.name) + '</h2>' +
      '<div class="muted sm"><span class="badge ' + statusCls(p.status) + '">' + esc(p.status || '-') + '</span> &nbsp;ลูกค้า: ' + esc(p.customer || '-') + ' · ' + esc(p.po_number || '-') + '</div></div>' +
      '<div class="actions"><button class="btn" data-pj-export>⬇ Export Excel</button>' +
      (isWriter() ? '<button class="btn" data-edit-proj="' + esc(p.id) + '">✎ แก้ไขโครงการ</button>' : '') + '</div></div>' +
      '<div class="kpi2-row five">' +
      projKpi('มูลค่างาน', '฿' + money0(cv), '', p.po_number ? 'ตามใบสั่งซื้อ ' + p.po_number : '') +
      projKpi('รายรับที่ได้รับ', '฿' + money0(inc), 'var(--income)', cv > 0 ? Math.round(inc / cv * 100) + '% ของมูลค่างาน' : '') +
      projKpi('ซื้อของ/ต้นทุน', '฿' + money0(exp), 'var(--expense)', 'รวมค่าของ ค่าแรง ค่าเดินทาง') +
      projKpi('กำไร', '฿' + money0(profit), '', 'รายรับ − ต้นทุน') +
      projKpi('% Margin', inc > 0 ? pct(margin) : '—', 'var(--accent)', 'กำไร ÷ รายรับ') + '</div>' +
      '<div class="card" style="padding:18px 20px"><div class="between"><h3 style="margin:0">การใช้งบ (ต้นทุน ÷ มูลค่างาน)</h3><span class="num" style="font-size:18px">' + (cv > 0 ? pc + '%' : '-') + '</span></div>' +
      '<div class="bar big"><i style="width:' + Math.min(100, pc) + '%;background:' + budgetColor(pc) + '"></i></div>' +
      '<div class="between sm muted" style="margin-top:8px"><span>ใช้แล้ว ฿' + money0(exp) + '</span><span>คงเหลือ ฿' + money0(cv - exp) + '</span></div>' +
      '<div class="meta-row"><span><span class="muted">วันเข้า onsite</span> <b>' + fmtDate(p.onsite_start_date) + '</b></span><span><span class="muted">วันจบงาน (แผน)</span> <b>' + fmtDate(p.end_date) + '</b></span><span><span class="muted">ไฟล์ PO</span> ' + poLink + '</span></div></div>';

    // ซ้าย: ทีมงาน | ขวา: เอกสาร + ต้นทุนแยกหมวด
    var team = '<div class="card" style="padding:6px 6px 0;flex:3 1 560px;min-width:0"><div class="between wrap" style="padding:14px 14px 4px"><div><h3 style="margin:0">ทีมงานโครงการ</h3>' +
      (members ? '<div class="muted sm">' + members.length + ' คน · ค่าแรงประมาณการ <b style="color:var(--text)">฿' + money0(labor) + '</b></div>' : '') + '</div>' +
      '<div class="actions">' + (isWriter() && members ? '<button class="btn small" data-pm-import>⬆ นำเข้ารายชื่อ Excel</button><button class="btn small primary" data-pm-add>+ เพิ่มคน</button>' : '') + '</div></div>';
    if (!members) team += backendHint('ทีมงาน');
    else if (!members.length) team += '<div class="empty">ยังไม่มีรายชื่อทีมงาน</div>';
    else team += '<div class="table-wrap"><table style="min-width:520px"><thead><tr><th>ชื่อ</th><th>ตำแหน่ง</th><th class="right">ค่าแรง/วัน</th><th class="right">จำนวนวัน</th><th class="right">รวม (บาท)</th>' + (isWriter() ? '<th></th>' : '') + '</tr></thead><tbody>' +
      members.map(function (m, i) {
        return '<tr><td><span class="avatar-s own" style="background:' + PALETTE[i % 5] + '">' + esc(String(m.name || '?').charAt(0)) + '</span> <b>' + esc(m.name) + '</b></td><td class="muted">' + esc(m.position) + '</td><td class="right">' + money0(m.daily_wage) + '</td><td class="right">' + num(m.days) + '</td><td class="right num">' + money0(num(m.daily_wage) * num(m.days)) + '</td>' +
          (isWriter() ? '<td class="right nowrap"><button class="icon-btn" aria-label="แก้ไข" data-pm-edit="' + esc(m.id) + '">✎</button><button class="icon-btn danger" aria-label="ลบ" data-pm-del="' + esc(m.id) + '">🗑</button></td>' : '') + '</tr>';
      }).join('') + '</tbody></table></div>';
    team += '<div class="hint" style="padding:12px 16px;border-top:1px solid #f3f5f9;margin:0">ค่าแรงรวมเป็นตัวเลขประมาณการ ไม่ถูกบันทึกเป็นรายจ่ายอัตโนมัติ — บันทึกจริงที่ตารางรายรับ-จ่ายด้านล่าง</div></div>';

    var docCard = '<div class="card" style="padding:16px 18px"><div class="between" style="margin-bottom:6px"><h3 style="margin:0">เอกสารโครงการ' + (docs ? ' (' + docs.length + ')' : '') + '</h3>' +
      (isWriter() && docs ? '<button class="btn small primary" data-doc-add>+ เพิ่มเอกสาร</button>' : '') + '</div>';
    if (!docs) docCard += backendHint('เอกสาร');
    else if (!docs.length) docCard += '<div class="empty">ยังไม่มีเอกสาร</div>';
    else docCard += docs.map(function (d) {
      var nm = safeUrl(d.url) ? '<a href="' + esc(d.url) + '" target="_blank" rel="noopener" class="doc-name">' + esc(d.name) + '</a>' : '<span class="doc-name">' + esc(d.name) + '</span>';
      return '<div class="doc-row"><span class="doc-ico">📄</span><div style="flex:1;min-width:0">' + nm + '<div class="xs muted">' + esc(d.type || '-') + ' · ' + fmtDate(d.created_at) + '</div></div>' +
        (isWriter() ? '<button class="icon-btn danger" aria-label="ลบเอกสาร" data-doc-del="' + esc(d.id) + '">🗑</button>' : '') + '</div>';
    }).join('');
    docCard += '<div class="hint" style="border-top:1px solid #f3f5f9;padding-top:10px;margin-top:4px">อัปโหลดไฟล์ (ไม่เกิน 5 MB) หรือแนบลิงก์ Google Drive</div></div>';

    var cats = pf.expense_by_category || {}, crows = [];
    if (Array.isArray(cats)) cats.forEach(function (c) { crows.push([c.category || c.name, num(c.amount || c.total)]); });
    else Object.keys(cats).forEach(function (k) { crows.push([k, num(cats[k])]); });
    crows = crows.filter(function (c) { return !(role() === 'staff' && isSalary(c[0])); }).sort(function (a, b) { return b[1] - a[1]; });
    var tot = crows.reduce(function (s, c) { return s + c[1]; }, 0);
    var catCard = '<div class="card" style="padding:16px 18px"><h3 style="margin-bottom:14px">ต้นทุนแยกตามหมวด</h3>' + (crows.length ? crows.map(function (c) {
      return '<div style="margin-bottom:12px"><div class="between sm" style="margin-bottom:5px"><span>' + esc(c[0]) + '</span><span class="num">฿' + money0(c[1]) + '</span></div><div class="bar"><i style="width:' + (tot > 0 ? Math.round(c[1] / tot * 100) : 0) + '%;background:var(--accent)"></i></div></div>';
    }).join('') : '<div class="empty">ยังไม่มีรายจ่าย</div>') + '</div>';

    html += '<div class="two-col">' + team + '<div style="flex:2 1 340px;min-width:0;display:flex;flex-direction:column;gap:18px">' + docCard + catCard + '</div></div>';

    html += '<div class="card" style="padding:6px 6px 0"><div class="between wrap" style="padding:14px 14px 6px"><div><h3 style="margin:0">รายรับ-จ่ายของโครงการ (' + PD.txs.length + ')</h3><div class="muted sm">เชื่อมกับเมนูรายรับ-จ่าย — รายการที่เพิ่มที่นี่จะผูกกับโครงการนี้อัตโนมัติ</div></div><div class="actions">' +
      (isWriter() ? '<button class="btn small" data-pj-import>⬆ นำเข้า Excel</button>' : '') +
      (isWriter() ? '<button class="btn small ghost-green" data-pj-addtx="income">+ รายรับ</button>' : '') +
      (canAdd() ? '<button class="btn small primary red" data-pj-addtx="expense">+ รายจ่าย (ซื้อของ)</button>' : '') + '</div></div>' + txTable(PD.txs, true) + '</div>';
    main().innerHTML = html;
  }

  function openMemberForm(m) {
    var edit = !!m;
    m = m || { name: '', position: '', daily_wage: '', days: '', note: '' };
    modal(edit ? 'แก้ไขทีมงาน' : 'เพิ่มทีมงาน',
      '<div class="form-grid"><div class="field"><label>ชื่อ</label><input name="name" required value="' + esc(m.name) + '"></div>' +
      '<div class="field"><label>ตำแหน่ง</label><input name="position" value="' + esc(m.position) + '"></div>' +
      '<div class="field"><label>ค่าแรง/วัน (บาท)</label><input type="number" name="daily_wage" step="0.01" min="0" inputmode="decimal" value="' + esc(m.daily_wage) + '"></div>' +
      '<div class="field"><label>จำนวนวันทำงาน</label><input type="number" name="days" step="0.5" min="0" inputmode="decimal" value="' + esc(m.days) + '"></div>' +
      '<div class="field full"><label>หมายเหตุ</label><input name="note" value="' + esc(m.note) + '"></div></div>',
      function (form) {
        var v = formVals(form);
        v.project_id = S.projId; v.daily_wage = num(v.daily_wage); v.days = num(v.days);
        if (edit) v.id = m.id;
        return api(edit ? 'updateProjectMember' : 'addProjectMember', v).then(function () { toast('บันทึกแล้ว'); go('project'); });
      });
  }
  function openDocForm() {
    var typeOpts = DOC_TYPES.map(function (t) { return '<option>' + esc(t) + '</option>'; }).join('');
    modal('เพิ่มเอกสาร',
      '<div class="form-grid"><div class="field full"><label>ชื่อเอกสาร</label><input name="name" id="doc-name"></div>' +
      '<div class="field full"><label>ประเภท</label><select name="type">' + typeOpts + '</select></div>' +
      '<div class="field full"><label>อัปโหลดไฟล์ (ไม่เกิน 5 MB)</label><input type="file" name="file" id="doc-file"></div>' +
      '<div class="field full"><label>หรือแนบลิงก์ (Google Drive ฯลฯ)</label><input type="url" name="url" placeholder="https://"></div></div>',
      function (form) {
        var v = formVals(form), file = form.elements.file.files[0];
        if (!file && !v.url) { toast('เลือกไฟล์หรือใส่ลิงก์อย่างใดอย่างหนึ่ง', true); return false; }
        var name = v.name || (file && file.name) || '';
        if (!name) { toast('กรุณาใส่ชื่อเอกสาร', true); return false; }
        if (!file) return api('addProjectDoc', { project_id: S.projId, name: name, type: v.type, url: v.url }).then(function () { toast('เพิ่มเอกสารแล้ว'); go('project'); });
        if (file.size > 5 * 1024 * 1024) { toast('ไฟล์ใหญ่เกิน 5 MB', true); return false; }
        return new Promise(function (resolve, reject) {
          var fr = new FileReader();
          fr.onload = function () { resolve(String(fr.result).split(',')[1] || ''); };
          fr.onerror = function () { reject(new Error('อ่านไฟล์ไม่ได้')); };
          fr.readAsDataURL(file);
        }).then(function (b64) {
          return api('uploadProjectDoc', { project_id: S.projId, name: name, filename: file.name, type: v.type, mime: file.type, data_base64: b64 });
        }).then(function () { toast('อัปโหลดแล้ว'); go('project'); });
      }, 'เพิ่ม');
  }
  function pickExcel(cb) {
    var inp = document.createElement('input');
    inp.type = 'file'; inp.accept = '.xlsx,.xls,.csv';
    inp.onchange = function () {
      var f = inp.files[0]; if (!f) return;
      var fr = new FileReader();
      fr.onload = function () {
        try {
          var wb = XLSX.read(new Uint8Array(fr.result), { type: 'array', cellDates: true });
          cb(XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '', raw: true }), f.name);
        } catch (e) { toast('อ่านไฟล์ไม่ได้: ' + e.message, true); }
      };
      fr.readAsArrayBuffer(f);
    };
    inp.click();
  }
  function importMembers() {
    var A = { name: ['ชื่อ', 'ชื่อ-สกุล', 'name'], position: ['ตำแหน่ง', 'position'], daily_wage: ['ค่าแรง/วัน', 'ค่าแรง', 'daily_wage'], days: ['จำนวนวัน', 'วัน', 'days'], note: ['หมายเหตุ', 'note'] };
    pickExcel(function (raw) {
      var rows = raw.map(function (r) {
        var o = {};
        Object.keys(A).forEach(function (k) {
          var key = Object.keys(r).filter(function (h) { return A[k].indexOf(normHeader(h)) >= 0; })[0];
          o[k] = key ? r[key] : '';
        });
        o.name = String(o.name).trim();
        return o;
      }).filter(function (o) { return o.name; });
      if (!rows.length) { toast('ไม่พบแถวที่มีชื่อ (ต้องมีหัวคอลัมน์ "ชื่อ")', true); return; }
      if (!confirm('นำเข้าทีมงาน ' + rows.length + ' คน?')) return;
      api('importProjectMembers', { project_id: S.projId, rows: rows }).then(function () { toast('นำเข้าแล้ว ' + rows.length + ' คน'); go('project'); }).catch(handleErr);
    });
  }
  function importProjectTx() {
    pickExcel(function (raw, fname) {
      var rows = raw.map(function (r) { var m = mapImportRow(r); m.errs = m.errs.filter(function (e) { return e.indexOf('ไม่พบงาน') < 0; }); return m; });
      var ok = rows.filter(function (r) { return !r.errs.length; });
      if (!ok.length) { toast('ไม่มีแถวที่ถูกต้อง (ตรวจคอลัมน์ วันที่/ประเภท/หมวด/จำนวนเงิน)', true); return; }
      if (!confirm('นำเข้า ' + ok.length + ' รายการเข้าโครงการนี้' + (rows.length > ok.length ? ' (ข้าม ' + (rows.length - ok.length) + ' แถวที่ผิดพลาด)' : '') + '?')) return;
      var payload = ok.map(function (r) { return { date: r.date, type: r.type, category: r.category, amount: r.amount, description: r.description, project_id: S.projId }; });
      api('importTransactions', { rows: payload, filename: fname }).then(function () { toast('นำเข้าแล้ว ' + payload.length + ' รายการ'); go('project'); }).catch(handleErr);
    });
  }
  function exportProject() {
    if (!PD || typeof XLSX === 'undefined') return;
    var p = PD.proj, pf = PD.profit;
    var inc = num(pf.income != null ? pf.income : p.income), exp = num(pf.expense != null ? pf.expense : p.expense);
    var wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
      ['โครงการ', p.name], ['ลูกค้า', p.customer || ''], ['เลขที่ PO', p.po_number || ''], ['สถานะ', p.status || ''],
      ['มูลค่างาน', num(p.contract_value)], ['รายรับ', inc], ['ต้นทุน/ซื้อของ', exp], ['กำไร', inc - exp],
      ['% Margin', pf.margin != null ? num(pf.margin) : num(p.margin)],
      ['วันเข้า onsite', isoDate(p.onsite_start_date)], ['วันจบงาน', isoDate(p.end_date)]
    ]), 'สรุป');
    var tx = [['วันที่', 'ประเภท', 'หมวด', 'รายละเอียด', 'จำนวนเงิน']].concat(PD.txs.map(function (t) { return [isoDate(t.date), typeTh(t.type), t.category, t.description, num(t.amount)]; }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(tx), 'รายรับ-จ่าย');
    if (PD.members) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['ชื่อ', 'ตำแหน่ง', 'ค่าแรง/วัน', 'จำนวนวัน', 'รวม', 'หมายเหตุ']].concat(PD.members.map(function (m) { return [m.name, m.position, num(m.daily_wage), num(m.days), num(m.daily_wage) * num(m.days), m.note]; }))), 'ทีมงาน');
    if (PD.docs) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['ชื่อเอกสาร', 'ประเภท', 'ลิงก์', 'วันที่เพิ่ม']].concat(PD.docs.map(function (d) { return [d.name, d.type, d.url, isoDate(d.created_at)]; }))), 'เอกสาร');
    XLSX.writeFile(wb, 'โครงการ-' + String(p.name).replace(/[\\\/:*?"<>|]/g, '_') + '.xlsx');
  }
  document.addEventListener('click', function (e) {
    if (e.target.closest('[data-pjl-export]')) return exportProjectList();
    var t = e.target.closest('[data-open-proj],[data-pj-back],[data-pj-export],[data-pm-add],[data-pm-edit],[data-pm-del],[data-pm-import],[data-doc-add],[data-doc-del],[data-pj-addtx],[data-pj-import]');
    if (!t) return;
    e.preventDefault();
    if (t.hasAttribute('data-open-proj')) return openProject(t.getAttribute('data-open-proj'));
    if (t.hasAttribute('data-pj-back')) return go('projects');
    if (t.hasAttribute('data-pj-export')) return exportProject();
    if (t.hasAttribute('data-pm-add')) return openMemberForm();
    if (t.hasAttribute('data-pm-edit')) { var id = t.getAttribute('data-pm-edit'); return openMemberForm(PD.members.filter(function (m) { return String(m.id) === id; })[0]); }
    if (t.hasAttribute('data-pm-del')) {
      if (!confirm('ลบรายชื่อนี้ออกจากโครงการ?')) return;
      return api('deleteProjectMember', { id: t.getAttribute('data-pm-del') }).then(function () { toast('ลบแล้ว'); go('project'); }).catch(handleErr);
    }
    if (t.hasAttribute('data-pm-import')) return importMembers();
    if (t.hasAttribute('data-doc-add')) return openDocForm();
    if (t.hasAttribute('data-doc-del')) {
      if (!confirm('ลบเอกสารนี้? ไฟล์ที่อัปโหลดไว้จะถูกย้ายไปถังขยะใน Drive')) return;
      return api('deleteProjectDoc', { id: t.getAttribute('data-doc-del') }).then(function () { toast('ลบแล้ว'); go('project'); }).catch(handleErr);
    }
    if (t.hasAttribute('data-pj-addtx')) return openTxForm(null, { type: t.getAttribute('data-pj-addtx'), project_id: S.projId });
    if (t.hasAttribute('data-pj-import')) return importProjectTx();
  });

  // ---------- เหตุการณ์ (delegation) ----------
  document.addEventListener('click', function (e) {
    var t = e.target.closest('[data-nav],[data-nav-go],[data-group],[data-edit-tx],[data-del-tx],[data-proj-detail],[data-edit-proj],#btn-add-tx,#btn-add-proj');
    if (!t) return;
    if (t.hasAttribute('data-nav')) return go(t.getAttribute('data-nav'));
    if (t.hasAttribute('data-nav-go')) return go(t.getAttribute('data-nav-go'));
    if (t.hasAttribute('data-group')) { S.group = t.getAttribute('data-group'); return go('dashboard'); }
    if (t.id === 'btn-add-tx') return openTxForm();
    if (t.id === 'btn-add-proj') return openProjForm();
    if (t.hasAttribute('data-edit-tx')) {
      var id = t.getAttribute('data-edit-tx');
      return openTxForm(txCache.filter(function (x) { return String(x.id) === id; })[0]);
    }
    if (t.hasAttribute('data-del-tx')) {
      var did = t.getAttribute('data-del-tx');
      if (!confirm('ลบรายการนี้? การลบไม่สามารถย้อนกลับได้')) return;
      return api('deleteTransaction', { id: did }).then(function () { toast('ลบแล้ว'); if (S.view === 'project') go('project'); else loadTxList(); }).catch(handleErr);
    }
    if (t.hasAttribute('data-proj-detail')) return openProjDetail(t.getAttribute('data-proj-detail'));
    if (t.hasAttribute('data-edit-proj')) {
      var pid = t.getAttribute('data-edit-proj');
      return openProjForm(S.projects.filter(function (x) { return String(x.id) === pid; })[0]);
    }
  });
  document.addEventListener('change', function (e) {
    var el = e.target;
    if (el.id === 'd-from') { S.dFrom = el.value; return go('dashboard'); }
    if (el.id === 'd-to') { S.dTo = el.value; return go('dashboard'); }
    if (el.hasAttribute('data-f')) { S.txFilter[el.getAttribute('data-f')] = el.value; if (el.getAttribute('data-f') !== 'q') loadTxList().catch(handleErr); return; }
    if (el.hasAttribute('data-user-role')) {
      return api('setUserRole', { user_id: el.getAttribute('data-user-role'), role: el.value }).then(function () { toast('เปลี่ยนสิทธิ์แล้ว'); }).catch(function (err) { handleErr(err); go('users'); });
    }
    if (el.hasAttribute('data-user-active')) {
      return api('setUserActive', { user_id: el.getAttribute('data-user-active'), active: el.checked }).then(function () { toast('บันทึกแล้ว'); go('users'); }).catch(function (err) { handleErr(err); go('users'); });
    }
  });
  document.addEventListener('input', function (e) { if (e.target.id === 'pj-q') { S.pq = e.target.value; paintProjList(); } });
  document.addEventListener('change', function (e) { if (e.target.id === 'pj-st') { S.pst = e.target.value; paintProjList(); } });
  var qTimer;
  document.addEventListener('input', function (e) {
    if (e.target.getAttribute && e.target.getAttribute('data-f') === 'q') {
      S.txFilter.q = e.target.value;
      clearTimeout(qTimer);
      qTimer = setTimeout(function () { loadTxList().catch(handleErr); }, 400);
    }
  });

  boot();
})();
