/* ระบบบริหารการเงินภายใน บริษัท บุญรวมการช่าง จำกัด — ผู้จัดทำ: Wasin Saibuakham */
(function () {
  'use strict';

  var CFG = window.APP_CONFIG;
  var $app = document.getElementById('app');

  // ---------- สถานะของแอป ----------
  var S = {
    me: null, idToken: null,
    cats: [], projects: [],
    view: 'dashboard',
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
  function handleErr(e) {
    if (e && e.code === 'PENDING') { showPending(); return; }
    if (/token|expired|หมดอายุ|unauthor/i.test(e && e.message || '')) {
      try { liff.logout(); } catch (x) { /* ไม่ต้องทำอะไร */ }
      toast('เซสชันหมดอายุ กำลังเข้าสู่ระบบใหม่', true);
      setTimeout(function () { liff.login(); }, 800);
      return;
    }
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
        if (d && d.user) S.me = d.user;
        return Promise.all([api('listCategories'), api('listProjects')]);
      }).then(function (r) {
        S.cats = r[0] || []; S.projects = r[1] || [];
        renderShell();
      });
    }).catch(function (e) {
      if (e && e.code === 'PENDING') showPending();
      else if (/token|expired|หมดอายุ/i.test(e && e.message || '')) handleErr(e);
      else showError((e && e.message) || 'เกิดข้อผิดพลาด');
    });
  }

  // ---------- โครงหลัก/เมนู ----------
  function menuItems() {
    var r = role(), m = [
      { id: 'dashboard', ico: '📊', label: 'ภาพรวม' },
      { id: 'tx', ico: '🧾', label: 'รับ-จ่าย' },
      { id: 'projects', ico: '🏗️', label: 'งาน/โครงการ' }
    ];
    if (r === 'owner' || r === 'accountant') {
      m.push({ id: 'import', ico: '📥', label: 'นำเข้า Excel' });
      m.push({ id: 'audit', ico: '🕑', label: 'ประวัติ' });
    }
    if (r === 'owner') m.push({ id: 'users', ico: '👥', label: 'ผู้ใช้' });
    return m;
  }
  function renderShell() {
    var u = S.me || {};
    var nav = menuItems().map(function (m) {
      return '<button class="nav-item" data-nav="' + m.id + '"><span class="ico">' + m.ico + '</span><span>' + esc(m.label) + '</span></button>';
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
      b.classList.toggle('active', b.getAttribute('data-nav') === view);
    });
    var main = document.getElementById('main');
    main.innerHTML = '<div class="empty"><div class="spinner" style="margin:0 auto"></div></div>';
    window.scrollTo(0, 0);
    var fn = { dashboard: viewDashboard, tx: viewTx, projects: viewProjects, 'import': viewImport, audit: viewAudit, users: viewUsers }[view];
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
    var impBtn = isWriter() ? '<button class="btn" data-nav-go="import">นำเข้า Excel</button>' : '';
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
  function openTxForm(t) {
    var edit = !!t;
    t = t || { date: localIso(new Date()), type: 'expense', category: '', amount: '', description: '', project_id: '', receipt_url: '' };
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
  function viewProjects() {
    return api('listProjects').then(function (list) {
      S.projects = list || [];
      var add = isWriter() ? '<button class="btn primary" id="btn-add-proj">+ เพิ่มงาน</button>' : '';
      var cards = S.projects.map(function (p) {
        var po = safeUrl(p.po_file_url) ? ' <a href="' + esc(p.po_file_url) + '" target="_blank" rel="noopener">ไฟล์ PO</a>' : '';
        var st = p.status === 'เสร็จสิ้น' ? 'green' : (p.status === 'ยกเลิก' ? 'red' : 'amber');
        return '<div class="proj"><div class="proj-head"><div><h3>' + esc(p.name) + '</h3><div class="muted">' + esc(p.customer || '') + '</div></div><span class="badge ' + st + '">' + esc(p.status || '-') + '</span></div>' +
          '<dl><dt>เลขที่ PO</dt><dd>' + esc(p.po_number || '-') + po + '</dd>' +
          '<dt>มูลค่างาน</dt><dd>' + money(p.contract_value) + '</dd>' +
          '<dt>ต้นทุน</dt><dd class="expense">' + money(p.expense) + '</dd>' +
          '<dt>กำไร</dt><dd class="' + (num(p.profit) >= 0 ? 'income' : 'expense') + '"><b>' + money(p.profit) + '</b></dd>' +
          '<dt>% Margin</dt><dd>' + pct(p.margin) + '</dd>' +
          '<dt>วันเข้า onsite</dt><dd>' + fmtDate(p.onsite_start_date) + '</dd>' +
          '<dt>วันจบงาน</dt><dd>' + fmtDate(p.end_date) + '</dd></dl>' +
          '<div class="actions"><button class="btn small" data-proj-detail="' + esc(p.id) + '">ต้นทุนตามหมวด</button>' +
          (isWriter() ? '<button class="btn small" data-edit-proj="' + esc(p.id) + '">แก้ไข</button>' : '') + '</div></div>';
      }).join('');
      main().innerHTML = '<div class="page-head"><h2>งาน/โครงการ</h2><div class="actions">' + add + '</div></div>' +
        (cards ? '<div class="proj-grid">' + cards + '</div>' : '<div class="card empty">ยังไม่มีงาน</div>');
    });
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
      return api('deleteTransaction', { id: did }).then(function () { toast('ลบแล้ว'); loadTxList(); }).catch(handleErr);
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
