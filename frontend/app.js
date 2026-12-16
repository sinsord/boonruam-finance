/* ระบบบริหารการเงินภายใน บริษัท บุญรวมการช่าง จำกัด — ผู้จัดทำ: Wasin Saibuakham */
(function () {
  'use strict';

  var CFG = window.APP_CONFIG;
  var $app = document.getElementById('app');

  // ---------- สถานะของแอป ----------
  var S = {
    me: null, idToken: null, session: (function () { try { return localStorage.getItem('bf_session') || ''; } catch (e) { return ''; } })(),
    cats: [], projects: [],
    view: 'dashboard', projId: '',
    group: 'month', dFrom: '', dTo: '',
    txFilter: { type: '', category: '', project_id: '', from: '', to: '', q: '' }, txPage: 1,
    charts: [],
    importRows: null, importName: ''
  };

  var ROLE_TH = { owner: 'เจ้าของระบบ', accountant: 'ฝ่ายบัญชี', staff: 'พนักงาน', viewer: 'ผู้ดูข้อมูล' };
  var STATUSES = ['รอดำเนินการ', 'กำลังดำเนินการ', 'เสร็จสิ้น', 'จบงาน', 'ยกเลิก'];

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
  // สิทธิ์ตาม Role Matrix (แบ็กเอนด์ส่งมากับ me; เจ้าของได้ทุกอย่าง) — แบ็กเอนด์ตรวจซ้ำทุกครั้ง
  function can(menu, act) {
    if (role() === 'owner') return true;
    var p = S.me && S.me.perms;
    return !!(p && p[menu] && p[menu][act]);
  }
  function canAdd() { return can('tx', 'add'); }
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
      body: JSON.stringify({ idToken: S.idToken, session: S.session, action: action, payload: payload || {}, invite: S.invite || '' })
    }).then(function (r) { return r.json(); }).then(function (j) {
      if (j && j.me) S.me = j.me;
      if (j && j.session) setSession(j.session);
      if (!j || !j.ok) {
        var err = new Error((j && j.error) || 'เกิดข้อผิดพลาด');
        err.code = j && j.code;
        // session หมดอายุ/ใช้ไม่ได้ → ลบทิ้ง แล้วลองอีกครั้งด้วย ID Token ของ LINE ถ้ามี
        if (S.session && isAuthErr(err) && !api._retry) {
          setSession('');
          if (S.idToken) { api._retry = true; return api(action, payload).then(function (d) { api._retry = false; return d; }, function (e) { api._retry = false; throw e; }); }
        }
        throw err;
      }
      return j.data;
    });
  }
  function setSession(t) { S.session = t || ''; try { if (t) localStorage.setItem('bf_session', t); else localStorage.removeItem('bf_session'); } catch (e) { /* ไม่เป็นไร */ } }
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
      '<p style="font-size:12px;text-align:left;background:#fff;color:#1A2332;padding:10px;border-radius:8px;word-break:break-all">' + rows + '</p>' +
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
  function gearTeeth(n, r0, w, h, cx) {
    var s = '';
    for (var i = 0; i < n; i++) s += '<rect x="' + (cx - w / 2) + '" y="' + r0 + '" width="' + w + '" height="' + h + '" rx="1.4" transform="rotate(' + (i * 360 / n) + ' ' + cx + ' ' + cx + ')"/>';
    return s;
  }
  // โลโก้บริษัทจริง (frontend/logo-white.svg) — พื้นหลังเข้ม; full=ใบใหญ่หน้าล็อกอิน
  function logoSvg(size, full) {
    var w = full ? size : Math.round(size * 1.3);
    return '<img class="' + (full ? 'logo-full ' : '') + 'logo-img" src="logo-white.svg" alt="ตราบริษัท บุญรวมการช่าง จำกัด" style="width:' + w + 'px;height:auto">';
  }
  var ICONS = {
    dashboard: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
    tx: '<path d="M3 6h18M3 12h18M3 18h12"/>',
    projects: '<path d="M3 21V8l9-5 9 5v13M9 21v-6h6v6"/>',
    audit: '<path d="M12 8v4l3 2"/><circle cx="12" cy="12" r="9"/>',
    users: '<circle cx="9" cy="8" r="3.2"/><path d="M3.5 20a5.5 5.5 0 0 1 11 0M16 7.5a3 3 0 0 1 0 5.8M18.5 20a5 5 0 0 0-3-4.6"/>',
    roles: '<path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
    cms: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
    usage: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    logout: '<path d="M15 17l5-5-5-5M20 12H9M9 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h3"/>'
  };
  function icon(name, size) {
    return '<svg width="' + (size || 19) + '" height="' + (size || 19) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICONS[name] + '</svg>';
  }
  var VIEW_TITLE = {
    dashboard: ['ภาพรวมการเงิน', ''], tx: ['รายการรับ-จ่าย', ''], projects: ['จัดการโครงการ', 'ภาพรวมมูลค่า ต้นทุน กำไร และทีมงานของทุกโครงการ'],
    project: ['รายละเอียดโครงการ', ''], audit: ['ประวัติการใช้งาน', 'บันทึกว่าใครทำอะไรกับข้อมูลเมื่อไหร่'], users: ['จัดการผู้ใช้', 'เฉพาะเจ้าของระบบ'], roles: ['สิทธิ์การเข้าถึง', 'Role Matrix — สิทธิ์ตามบทบาท'], cms: ['เว็บไซต์ (CMS)', 'แก้ไขเนื้อหาเว็บไซต์สาธารณะของบริษัท'],
    usage: ['โควต้าระบบ', 'ตรวจการใช้ทรัพยากรที่มีเพดานฟรี ก่อนเกินแล้วโดนเก็บเงิน']
  };
  function setHead(sub) {
    var t = VIEW_TITLE[S.view] || ['', ''];
    var h = document.getElementById('hd-title'), s = document.getElementById('hd-sub');
    if (h) h.textContent = t[0];
    if (s) s.textContent = sub != null ? sub : t[1];
  }
  function thaiDateLong(d) {
    var M = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
    return d.getDate() + ' ' + M[d.getMonth()] + ' ' + (d.getFullYear() + 543);
  }

  // ---------- หน้าเต็มจอ ----------
  function showLoading(text) {
    $app.innerHTML = '<div class="center-screen"><div class="spinner"></div><p>' + esc(text || 'กำลังโหลด...') + '</p></div>';
  }
  function showLogin() {
    $app.innerHTML = '<div class="center-screen login">' + logoSvg(196, true) +
      '<div><h1 class="login-h">บุญรวมการช่าง</h1><p class="login-sub">ระบบบริหารการเงินภายในบริษัท</p></div>' +
      '<div class="login-box"><button class="btn line" id="btn-login"><svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path fill="#fff" d="M12 3C6.48 3 2 6.6 2 11.03c0 3.96 3.55 7.28 8.35 7.91.33.07.77.21.88.49.1.25.07.64.03.9l-.14.86c-.04.25-.2 1 .88.54 1.08-.45 5.8-3.42 7.92-5.86C21.33 14.2 22 12.72 22 11.03 22 6.6 17.52 3 12 3z"/></svg>เข้าสู่ระบบด้วย LINE</button>' +
      '<p>ระบบใช้บัญชี LINE ของบริษัทในการยืนยันตัวตน<br>สำหรับพนักงานที่ได้รับสิทธิ์เท่านั้น</p></div>' +
      '<p class="login-foot">© ' + (new Date().getFullYear() + 543) + ' บริษัท บุญรวมการช่าง จำกัด</p></div>';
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
  // ลิงก์เชิญผูกบัญชี: เปิดแอปด้วย ?invite=โทเคน (ผ่านลิงก์ LIFF ก็ได้) เก็บไว้จนกว่าจะผูกสำเร็จ
  function captureInvite() {
    try {
      var q = new URLSearchParams(location.search), inv = q.get('invite');
      if (!inv && q.get('liff.state')) { var m = decodeURIComponent(q.get('liff.state')).match(/invite=([A-Za-z0-9]+)/); if (m) inv = m[1]; }
      if (inv) localStorage.setItem('bf_invite', inv);
      S.invite = localStorage.getItem('bf_invite') || '';
    } catch (e) { S.invite = ''; }
  }
  function boot() {
    captureInvite();
    showLoading('กำลังเข้าสู่ระบบ...');
    if (typeof liff === 'undefined') { showError('โหลด LINE SDK ไม่สำเร็จ'); return; }
    liff.init({ liffId: CFG.LIFF_ID }).then(function () {
      var logged = liff.isLoggedIn();
      if (!logged && !S.session) {
        if (liff.isInClient()) { liff.login(); return; }
        showLogin(); return;
      }
      S.idToken = logged ? liff.getIDToken() : null;
      return api('me').then(function (d) {
        sessionStorage.removeItem('relogin');
        if (S.invite) { try { localStorage.removeItem('bf_invite'); } catch (e) { /* ไม่เป็นไร */ } S.invite = ''; }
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
    var m = [];
    if (can('dashboard', 'view')) m.push({ id: 'dashboard', label: 'ภาพรวม' });
    if (can('tx', 'view')) m.push({ id: 'tx', label: 'รายการรับ-จ่าย', short: 'รายการ' });
    if (can('projects', 'view')) m.push({ id: 'projects', label: 'จัดการโครงการ', short: 'โครงการ' });
    if (can('cms', 'view')) m.push({ id: 'cms', label: 'เว็บไซต์ (CMS)', short: 'เว็บไซต์' });
    if (can('audit', 'view')) m.push({ id: 'audit', label: 'ประวัติการใช้งาน', short: 'ประวัติ' });
    if (role() === 'owner') {
      m.push({ id: 'users', label: 'จัดการผู้ใช้', short: 'ผู้ใช้' });
      m.push({ id: 'roles', label: 'สิทธิ์การเข้าถึง', short: 'สิทธิ์' });
      m.push({ id: 'usage', label: 'โควต้าระบบ', short: 'โควต้า' });
    }
    return m;
  }
  function userPill() {
    var u = S.me || {};
    var pic = safeUrl(u.picture) ? '<img class="pill-av" src="' + esc(u.picture) + '" alt="">' : '<span class="pill-av">' + esc(String(u.name || '?').charAt(0)) + '</span>';
    return '<div class="user-pill">' + pic + '<div class="pill-t"><div class="pill-n">' + esc(u.name) + ' (' + esc(u.role_name || ROLE_TH[u.role] || u.role) + ')</div><div class="pill-s">เชื่อมต่อ LINE</div></div>' +
      '<button type="button" class="pill-out" id="btn-logout" aria-label="ออกจากระบบ">' + icon('logout', 17) + '</button></div>';
  }
  function renderShell() {
    var nav = menuItems().map(function (m) {
      return '<button class="nav-item" data-nav="' + m.id + '">' + icon(m.id) + '<span class="lg">' + esc(m.label) + '</span><span class="sm-l">' + esc(m.short || m.label) + '</span>' + (m.id === 'cms' ? '<span class="nav-caret" data-cms-fold role="button" aria-label="ย่อ/ขยายเมนูย่อย"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg></span>' : '') + '</button>' +
        (m.id === 'cms' ? '<div class="nav-sub" id="nav-sub-cms">' + cmsNavHtml() + '</div>' : '');
    }).join('');
    $app.innerHTML =
      '<div class="shell"><nav class="sidebar">' +
      '<div class="brand">' + logoSvg(40) + '<div class="brand-title">บุญรวมการช่าง<small>ระบบบริหารการเงิน</small></div></div>' + nav +
      '<div class="spacer"></div><div class="side-foot">สถานะระบบ: ปกติ</div></nav>' +
      '<div style="flex:1;min-width:0"><header class="topbar"><div><h1 id="hd-title"></h1><p id="hd-sub"></p></div>' + userPill() + '</header>' +
      '<main class="main" id="main"></main></div></div>';
    var allowed = menuItems().map(function (m) { return m.id; });
    if (allowed.indexOf(S.view) < 0 && S.view !== 'project') S.view = allowed[0] || 'dashboard';
    go(S.view);
  }
  function go(view) {
    S.view = view;
    destroyCharts();
    Array.prototype.forEach.call(document.querySelectorAll('[data-nav]'), function (b) {
      b.classList.toggle('active', b.getAttribute('data-nav') === (view === 'project' ? 'projects' : view));
    });
    syncCmsNav();
    var main = document.getElementById('main');
    main.onclick = null;
    main.innerHTML = '<div class="empty"><div class="spinner" style="margin:0 auto"></div></div>';
    window.scrollTo(0, 0);
    setHead();
    var fn = { dashboard: viewDashboard, tx: viewTx, projects: viewProjects, project: viewProject, audit: viewAudit, usage: viewUsage, users: viewUsers, roles: viewRoles, cms: viewCms }[view];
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
      setHead('ข้อมูล ณ วันที่ ' + thaiDateLong(new Date()));
      main().innerHTML =
        '<div class="dash-bar"><div class="seg">' + segs + '</div>' +
        '<div class="dash-range"><div class="field"><label>ตั้งแต่วันที่</label><input type="date" id="d-from" value="' + esc(S.dFrom) + '"></div>' +
        '<div class="field"><label>ถึงวันที่</label><input type="date" id="d-to" value="' + esc(S.dTo) + '"></div></div></div>' +
        '<div class="kpis">' +
        kpi('ยอดเงินคงเหลือ', d.balance, '', '#1E3A5F', '') + kpi('รายรับ', d.income, 'in', '#16A34A', 'var(--income)') +
        kpi('รายจ่าย', d.expense, 'out', '#DC2626', 'var(--expense)') + kpi('กำไร', d.profit, '', '#2E6BB8', '#1E3A5F') + '</div>' +
        '<div class="grid2"><div class="card"><h3>แนวโน้มรายรับ-รายจ่าย</h3><div class="chart-box"><canvas id="ch-line"></canvas></div></div>' +
        '<div class="card"><h3>รายจ่ายตามหมวดหมู่</h3><div class="chart-box"><canvas id="ch-cat"></canvas></div></div></div>' +
        '<div class="card" style="padding:4px 4px 8px"><div class="between" style="padding:16px 18px 10px"><h3 style="margin:0">รายการล่าสุด</h3><a href="#" class="plink-blue" data-nav-go="tx">ดูทั้งหมด →</a></div>' + txTable(txs.slice(0, 10), false) + '</div>';
      drawCharts(d);
    });
  }
  function kpi(label, v, cls, dot, color) {
    return '<div class="kpi ' + cls + '"><div class="label"><span class="dot" style="background:' + (dot || '#1E3A5F') + '"></span>' + esc(label) + '</div>' +
      '<div class="val"' + (color ? ' style="color:' + color + '"' : '') + '>฿' + money0(v) + '</div></div>';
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
      var link = !safeUrl(t.receipt_url) ? (t.has_receipt ? ' <span class="muted xs" title="มีใบเสร็จ แต่ลิงก์ยังไม่พร้อม">📎</span>' : '') :
        (isImgUrl(t.receipt_url) ? ' <img class="thumb" src="' + esc(t.receipt_url) + '" alt="ใบเสร็จ" loading="lazy" data-zoom="' + esc(t.receipt_url) + '">' : ' <a class="chip-file" href="' + esc(t.receipt_url) + '" target="_blank" rel="noopener">📄 ใบเสร็จ</a>');
      var act = '';
      if (withActions && (can('tx', 'edit') || can('tx', 'delete'))) {
        act = '<td class="nowrap">' + (can('tx', 'edit') ? '<button class="btn small" data-edit-tx="' + esc(t.id) + '">แก้ไข</button> ' : '') + (can('tx', 'delete') ? '<button class="btn small danger" data-del-tx="' + esc(t.id) + '">ลบ</button>' : '') + '</td>';
      } else if (withActions) act = '<td></td>';
      return '<tr><td class="nowrap muted" data-l="วันที่">' + fmtDate(t.date) + '</td><td class="tx-desc" data-l="รายการ">' + esc(t.description || '-') + link + '</td>' +
        '<td data-l="หมวดหมู่">' + esc(t.category) + '</td><td data-l="งาน/โครงการ">' + esc(projName(t.project_id)) + '</td>' +
        '<td data-l="ประเภท"><span class="badge ' + (t.type === 'income' ? 'green' : 'red') + '">' + typeTh(t.type) + '</span></td>' +
        '<td class="right nowrap amt ' + cls + '" data-l="จำนวนเงิน">' + (t.type === 'income' ? '+' : '−') + '฿' + money0(t.amount) + '</td>' + act + '</tr>';
    }).join('');
    return '<div class="table-wrap"><table class="dt cardify"><thead><tr><th>วันที่</th><th>รายการ</th><th>หมวดหมู่</th><th>งาน/โครงการ</th><th>ประเภท</th><th class="right">จำนวนเงิน</th>' + (withActions ? '<th></th>' : '') + '</tr></thead><tbody>' + body + '</tbody></table></div>';
  }
  var txCache = [], TX_PAGE = 20;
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
      '<div class="page-head"><div class="muted sm" id="tx-sub"></div><div class="actions">' + impBtn + addBtn + '</div></div>' +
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
      var pages = Math.max(1, Math.ceil(rows.length / TX_PAGE));
      if (S.txPage > pages) S.txPage = pages;
      var from = (S.txPage - 1) * TX_PAGE, shown = rows.slice(from, from + TX_PAGE);
      var sub = document.getElementById('tx-sub');
      if (sub) sub.innerHTML = 'ทั้งหมด ' + rows.length + ' รายการ (สูงสุด ' + LIMITS.transactions.toLocaleString('th-TH') + ')  · รายรับ <b class="income">฿' + money0(inc) + '</b> · รายจ่าย <b class="expense">฿' + money0(exp) + '</b>';
      var pg = '';
      if (rows.length > TX_PAGE) {
        pg = '<div class="pager"><span class="muted sm">แสดง ' + (from + 1) + '–' + (from + shown.length) + ' จาก ' + rows.length + ' รายการ</span><div class="pager-b">' +
          '<button type="button" data-tx-page="' + (S.txPage - 1) + '"' + (S.txPage <= 1 ? ' disabled' : '') + ' aria-label="ก่อนหน้า">‹</button>';
        for (var i = 1; i <= pages; i++) {
          if (pages > 7 && i !== 1 && i !== pages && Math.abs(i - S.txPage) > 1) { if (i === 2 || i === pages - 1) pg += '<span class="muted">…</span>'; continue; }
          pg += '<button type="button" data-tx-page="' + i + '"' + (i === S.txPage ? ' class="on"' : '') + '>' + i + '</button>';
        }
        pg += '<button type="button" data-tx-page="' + (S.txPage + 1) + '"' + (S.txPage >= pages ? ' disabled' : '') + ' aria-label="ถัดไป">›</button></div></div>';
      }
      el.innerHTML = txTable(shown, true) + pg;
    });
  }

  // ---------- ฟอร์มรายการ ----------
  // ---------- ตรวจฟอร์มเอง (ไม่ใช้ข้อความของเบราว์เซอร์) ----------
  function fvLabel(el) { var f = el.closest('.field'), l = f && f.querySelector('label'); return l ? l.textContent.replace(/\*/g, '').replace(/\(.*?\)/g, '').replace(/ⓘ/g, '').trim() : 'ข้อมูลนี้'; }
  function fvClear(el) { var f = el.closest && el.closest('.field'); if (!f) return; f.classList.remove('has-err'); var m = f.querySelector('.fv-err'); if (m) m.remove(); }
  function fvSet(el, msg) { var f = el.closest('.field') || el.parentNode; fvClear(el); f.classList.add('has-err'); var d = document.createElement('div'); d.className = 'fv-err'; d.setAttribute('role', 'alert'); d.textContent = msg; f.appendChild(d); }
  function fvEnhance(form) {
    form.setAttribute('novalidate', '');
    Array.prototype.forEach.call(form.querySelectorAll('[required]'), function (el) {
      var f = el.closest('.field'), l = f && f.querySelector('label');
      if (l && l.textContent.indexOf('*') < 0) l.insertAdjacentHTML('beforeend', ' <span class="req">*</span>');
    });
    if (!form._fv) { form._fv = 1; form.addEventListener('input', function (e) { fvClear(e.target); }); form.addEventListener('change', function (e) { fvClear(e.target); }); }
  }
  function fvCheck(form) {
    var first = null;
    Array.prototype.forEach.call(form.querySelectorAll('input,select,textarea'), function (el) {
      if (el.disabled || el.type === 'hidden' || el.type === 'radio' || el.type === 'checkbox' || el.type === 'file' || el.offsetParent === null) return;
      var v = String(el.value || '').trim(), L = fvLabel(el), msg = '';
      if (el.required && !v) msg = (el.tagName === 'SELECT' ? 'กรุณาเลือก' : 'กรุณากรอก') + L;
      else if (v && el.type === 'number') {
        var n = Number(v), mn = el.getAttribute('min');
        if (isNaN(n)) msg = L + 'ต้องเป็นตัวเลข';
        else if (mn !== null && mn !== '' && n < Number(mn)) msg = (Number(mn) > 0 && Number(mn) < 1) ? L + 'ต้องมากกว่า 0' : L + 'ต้องไม่น้อยกว่า ' + mn;
      } else if (v && el.type === 'email' && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) msg = 'รูปแบบอีเมลไม่ถูกต้อง';
      if (msg) { fvSet(el, msg); if (!first) first = el; } else fvClear(el);
    });
    if (first) { first.focus(); return false; }
    return true;
  }
  // ---------- แบ่งหน้า (Pagination) และเพดานจำนวนข้อมูล ----------
  var LIMITS = { users: 50, roles: 20, projects: 500, transactions: 20000 };
  var PG = {}, PG_RE = {};
  function pgGet(kind, total, size) {
    var pages = Math.max(1, Math.ceil(total / size)), p = Math.min(Math.max(1, PG[kind] || 1), pages);
    PG[kind] = p; return { page: p, pages: pages, from: (p - 1) * size, to: Math.min(total, p * size) };
  }
  function pgHtml(kind, total, size) {
    if (total <= size) return '';
    var g = pgGet(kind, total, size), pg = '<div class="pager"><span class="muted sm">แสดง ' + (g.from + 1) + '–' + g.to + ' จาก ' + total + ' รายการ</span><div class="pager-b">' +
      '<button type="button" data-pg="' + kind + '|' + (g.page - 1) + '"' + (g.page <= 1 ? ' disabled' : '') + ' aria-label="ก่อนหน้า">‹</button>';
    for (var i = 1; i <= g.pages; i++) {
      if (g.pages > 7 && i !== 1 && i !== g.pages && Math.abs(i - g.page) > 1) { if (i === 2 || i === g.pages - 1) pg += '<span class="muted">…</span>'; continue; }
      pg += '<button type="button" data-pg="' + kind + '|' + i + '"' + (i === g.page ? ' class="on"' : '') + '>' + i + '</button>';
    }
    return pg + '<button type="button" data-pg="' + kind + '|' + (g.page + 1) + '"' + (g.page >= g.pages ? ' disabled' : '') + ' aria-label="ถัดไป">›</button></div></div>';
  }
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
    fvEnhance(form);
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!onSave) return;
      if (!fvCheck(form)) return;
      var btn = form.querySelector('button[type=submit]'), lbl = btn.textContent;
      btn.disabled = true; btn.textContent = 'กำลังบันทึก...';
      function back() { btn.disabled = false; btn.textContent = lbl; }
      Promise.resolve(onSave(form)).then(function (ok) {
        if (ok !== false) close(); else back();
      }).catch(function (err) { back(); handleErr(err); });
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
      '<div class="field full"><label>ใบเสร็จ (ถ้ามี) — PDF/รูป ไม่เกิน 3 MB</label><input type="file" name="receipt" data-prev accept=".pdf,.jpg,.jpeg,.png,.webp,image/*"><div class="prev">' + (edit && t.has_receipt ? (isImgUrl(t.receipt_url) ? prevBox(t.receipt_url, 'ใบเสร็จเดิม') : (safeUrl(t.receipt_url) ? '<a class="chip-file" href="' + esc(t.receipt_url) + '" target="_blank" rel="noopener">📄 เปิดใบเสร็จเดิม</a>' : '')) : '') + '</div>' +
      (edit && t.has_receipt ? '<div class="hint">มีใบเสร็จแนบอยู่แล้ว · เลือกไฟล์ใหม่เพื่อแทนที่ <label style="white-space:nowrap"><input type="checkbox" name="remove_receipt"> ลบใบเสร็จ</label></div>' : '') + '</div>' +
      '<div class="field full"><label>รายละเอียด</label><textarea name="description" rows="2">' + esc(t.description) + '</textarea></div></div>',
      function (form) {
        var v = formVals(form), file = form.elements.receipt.files[0];
        var payload = { date: v.date, type: v.type, category: v.category, amount: num(v.amount), description: v.description, project_id: v.project_id };
        if (!(payload.amount > 0)) { toast('จำนวนเงินต้องมากกว่า 0', true); return false; }
        if (edit && form.elements.remove_receipt && form.elements.remove_receipt.checked) payload.remove_receipt = true;
        return (file ? prepFile(file, RECEIPT_MAX, RECEIPT_EXT) : Promise.resolve(null)).then(function (f) {
          if (f) payload.receipt = f;
          if (edit) { payload.id = t.id; return api('updateTransaction', payload).then(function () { toast('แก้ไขแล้ว'); refreshView(); }); }
          return api('addTransaction', payload).then(function () { toast('บันทึกแล้ว'); refreshView(); });
        }, function (e) { toast(e.message, true); return false; });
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
    if (role() === 'owner') {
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
  function statusCls(st) { return (st === 'เสร็จสิ้น' || st === 'จบงาน') ? 'b-done' : (st === 'ยกเลิก' ? 'b-out' : (st === 'รอดำเนินการ' ? 'b-wait' : 'b-run')); }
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
    var list = filteredProjects(), PJ_PAGE = 10, sig = (S.pq || '') + '|' + (S.pst || '');
    if (PG._pj !== sig) { PG._pj = sig; PG.projects = 1; }
    PG_RE.projects = paintProjList;
    var gp = pgGet('projects', list.length, PJ_PAGE), pgh = pgHtml('projects', list.length, PJ_PAGE), all = list;
    list = list.slice(gp.from, gp.to);
    var t = document.getElementById('pj-rows'), c = document.getElementById('pj-cards'), n = document.getElementById('pj-count');
    if (t) t.innerHTML = projRowsHtml(list);
    if (c) c.innerHTML = projCardsHtml(list) + (pgh ? '<div class="card" style="padding:0">' + pgh + '</div>' : '');
    if (n) n.innerHTML = '<span>พบ ' + all.length + ' จาก ' + S.projects.length + ' / ' + LIMITS.projects + ' โครงการ · กดชื่อโครงการเพื่อเปิดรายละเอียด</span>';
    var pw = document.getElementById('pj-pg'); if (pw) pw.innerHTML = pgh;
  }
  function viewProjects() {
    return Promise.all([api('listProjects'), api('listProjectMembers', {}).catch(function () { return null; })]).then(function (r) {
      S.projects = r[0] || []; projMembers = r[1];
      var ps = S.projects.filter(function (p) { return p.status !== 'ยกเลิก'; });
      var run = S.projects.filter(function (p) { return p.status === 'กำลังดำเนินการ'; }).length;
      var done = S.projects.filter(function (p) { return p.status === 'เสร็จสิ้น'; }).length;
      var wait = S.projects.filter(function (p) { return p.status === 'รอดำเนินการ'; }).length;
      var closed = S.projects.filter(function (p) { return p.status === 'จบงาน'; }).length;
      var contract = 0, cost = 0, profit = 0;
      ps.forEach(function (p) { contract += num(p.contract_value); cost += num(p.expense); profit += num(p.profit); });
      var stOpts = ['', 'กำลังดำเนินการ', 'เสร็จสิ้น', 'จบงาน', 'รอดำเนินการ', 'ยกเลิก'].map(function (s) {
        return '<option value="' + esc(s) + '"' + ((S.pst || '') === s ? ' selected' : '') + '>' + (s || 'ทั้งหมด') + '</option>';
      }).join('');
      main().innerHTML =
        
        '<div class="kpi2-row">' +
        projKpi('โครงการทั้งหมด', S.projects.length, '', 'กำลังดำเนินการ ' + run + ' · เสร็จสิ้น ' + done + ' · จบงาน ' + closed + ' · รอ ' + wait) +
        projKpi('มูลค่างานรวม', '฿' + money0(contract), '', 'ทุกโครงการที่ยังไม่ยกเลิก') +
        projKpi('ซื้อของ/ต้นทุนรวม', '฿' + money0(cost), 'var(--expense)', contract > 0 ? 'คิดเป็น ' + Math.round(cost / contract * 100) + '% ของมูลค่างาน' : '') +
        projKpi('กำไรรวม', '฿' + money0(profit), 'var(--income)', 'จากรายรับที่รับแล้ว') + '</div>' +
        '<div class="card toolbar"><div class="field grow"><label>ค้นหา</label><input type="search" id="pj-q" placeholder="ชื่อโครงการ / ลูกค้า / เลข PO" value="' + esc(S.pq || '') + '"></div>' +
        '<div class="field" style="min-width:170px"><label>สถานะ</label><select id="pj-st">' + stOpts + '</select></div>' +
        '<div class="actions" style="margin-left:auto">' + (can('projects', 'export') ? '<button class="btn" data-pjl-export>⬇ Export Excel</button>' : '') + (can('projects', 'add') ? '<button class="btn primary" id="btn-add-proj">+ เพิ่มโครงการ</button>' : '') + '</div></div>' +
        '<div class="card pj-desktop" style="padding:4px 4px 0"><div class="table-wrap"><table style="min-width:980px"><thead><tr><th>โครงการ / ลูกค้า</th><th>เลขที่ PO</th><th class="right">มูลค่างาน</th><th>ซื้อของ/ต้นทุน (ใช้งบ)</th><th class="right">กำไร</th><th class="right">Margin</th><th>ทีมงาน</th><th>สถานะ</th></tr></thead><tbody id="pj-rows"></tbody></table></div>' +
        '<div id="pj-count" class="muted sm" style="padding:14px 18px;border-top:1px solid #f3f5f9"></div><div id="pj-pg"></div></div>' +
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
    p = p || { name: '', customer: '', po_number: '', contract_value: '', status: STATUSES[0], status_mode: 'auto', onsite_start_date: '', end_date: '', note: '', po_file_url: '' };
    var sts = STATUSES.slice();
    if (p.status && sts.indexOf(p.status) < 0) sts.push(p.status);
    var stOpts = sts.map(function (s) { return '<option' + (p.status === s ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join('');
    var pm = modal(edit ? 'แก้ไขงาน' : 'เพิ่มงาน',
      '<div class="form-grid">' +
      '<div class="field full"><label>ชื่องาน</label><input name="name" required value="' + esc(p.name) + '"></div>' +
      '<div class="field"><label>ลูกค้า</label><input name="customer" value="' + esc(p.customer) + '"></div>' +
      '<div class="field"><label>เลขที่ PO</label><input name="po_number" value="' + esc(p.po_number) + '"></div>' +
      '<div class="field"><label>มูลค่างาน (บาท)</label><input type="number" name="contract_value" step="0.01" min="0" inputmode="decimal" value="' + esc(p.contract_value) + '"></div>' +
      '<div class="field"><label>การกำหนดสถานะ</label><select name="status_mode" id="pf-mode"><option value="auto"' + (p.status_mode !== 'manual' ? ' selected' : '') + '>อัตโนมัติ — ตามเอกสารที่อัปโหลด</option><option value="manual"' + (p.status_mode === 'manual' ? ' selected' : '') + '>กำหนดเอง — ผู้ดูแลเลือก</option></select></div>' +
      '<div class="field"><label>สถานะ</label><select name="status" id="pf-status"' + (p.status_mode !== 'manual' ? ' disabled' : '') + '>' + stOpts + '</select><div class="hint" id="pf-hint"></div></div>' +
      '<div class="field"><label>วันเข้า onsite</label><input type="date" name="onsite_start_date" value="' + esc(isoDate(p.onsite_start_date)) + '"></div>' +
      '<div class="field"><label>วันจบงาน</label><input type="date" name="end_date" value="' + esc(isoDate(p.end_date)) + '"></div>' +
      '<div class="field full"><label>ไฟล์ PO (อัปโหลด ไม่เกิน 5 MB)</label><input type="file" name="po_file" accept=".pdf,.png,.jpg,.jpeg,.xlsx,.xls,.doc,.docx"></div>' +
      '<div class="field full"><label>หรือแนบลิงก์ไฟล์ PO (ถ้ามี)</label><input type="url" name="po_file_url" placeholder="https://" value="' + esc(p.po_file_url) + '"></div>' +
      '<div class="field full"><label>หมายเหตุ</label><textarea name="note" rows="2">' + esc(p.note) + '</textarea></div></div>',
      function (form) {
        var v = formVals(form), file = form.elements.po_file.files[0];
        delete v.po_file;
        v.contract_value = num(v.contract_value);
        if (edit) v.id = p.id;
        return (file ? prepFile(file, DOC_MAX, DOC_EXT) : Promise.resolve(null)).then(function (f) {
          return api(edit ? 'updateProject' : 'addProject', v).then(function (r) {
            var pid = edit ? p.id : (r && r.id);
            if (!f || !pid) return;
            return api('uploadProjectDoc', { project_id: pid, name: 'PO ' + (v.po_number || f.filename), filename: f.filename, type: 'PO', mime: f.mime, data_base64: f.data_base64 });
          }).then(function () { toast('บันทึกแล้ว'); refreshView(); });
        }, function (e) { toast(e.message, true); return false; });
      });
    var modeSel = pm.el.querySelector('#pf-mode'), stSel = pm.el.querySelector('#pf-status'), hint = pm.el.querySelector('#pf-hint');
    function syncMode() {
      var auto = modeSel.value !== 'manual';
      stSel.disabled = auto;
      hint.textContent = auto ? 'ระบบเปลี่ยนให้เองเมื่ออัปโหลด PO/ใบเสนอราคา → รูปหน้างาน → รูปงานเสร็จ → ใบเสร็จรับเงิน+ใบกำกับภาษี' : 'ผู้ดูแลเลือกสถานะเองได้ ระบบจะไม่เปลี่ยนให้';
    }
    modeSel.addEventListener('change', syncMode); syncMode();
  }
  function readB64(file) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () { resolve(String(fr.result).split(',')[1] || ''); };
      fr.onerror = function () { reject(new Error('อ่านไฟล์ไม่ได้')); };
      fr.readAsDataURL(file);
    });
  }
  // ---------- ภาพตัวอย่าง (Preview) ----------
  function isImgUrl(u) { return /\.(jpe?g|png|webp|gif)(\?|#|$)/i.test(String(u || '')); }
  function driveImg(u) {
    var m = String(u || '').match(/^https:\/\/drive\.google\.com\/(?:file\/d\/|open\?(?:[^#]*&)?id=|uc\?(?:[^#]*&)?id=)([\w-]{10,})/i);
    return m ? 'https://drive.google.com/thumbnail?id=' + m[1] + '&sz=w800' : u;
  }
  function zoomImg(url) {
    var bg = document.createElement('div');
    bg.className = 'lightbox';
    bg.innerHTML = '<div class="lb-box"><img alt="ภาพขยาย" src="' + esc(url) + '"><div class="lb-bar"><a href="' + esc(url) + '" target="_blank" rel="noopener">เปิดในแท็บใหม่ ↗</a><button type="button" class="btn small" data-lb-close>ปิด</button></div></div>';
    bg.addEventListener('click', function (e) { if (e.target === bg || e.target.hasAttribute('data-lb-close')) bg.remove(); });
    document.body.appendChild(bg);
  }
  function prevBox(url, label) {
    if (!safeUrl(url) && !/^blob:/.test(url)) return '';
    return isImgUrl(url) || /^blob:/.test(url) ? '<img class="prev-img" src="' + esc(url) + '" alt="' + esc(label || 'ตัวอย่าง') + '" data-zoom="' + esc(url) + '">' : '';
  }
  // เลือกไฟล์แล้วโชว์ตัวอย่างทันที (รูป = ภาพ, PDF/ไฟล์อื่น = ชื่อไฟล์+ขนาด)
  document.addEventListener('change', function (e) {
    var el = e.target;
    if (!el.matches || !el.matches('input[type=file][data-prev]')) return;
    var box = el.parentNode.querySelector('.prev');
    if (!box) return;
    if (box._u) { URL.revokeObjectURL(box._u); box._u = null; }
    var f = el.files[0];
    if (!f) { box.innerHTML = ''; return; }
    if (/^image\//.test(f.type) || /\.(jpe?g|png|webp|gif)$/i.test(f.name)) {
      box._u = URL.createObjectURL(f);
      box.innerHTML = '<img class="prev-img" src="' + box._u + '" alt="ตัวอย่างรูปที่เลือก" data-zoom="' + box._u + '"><div class="xs muted">' + esc(f.name) + ' · ' + fmtBytes(f.size) + ' — ระบบจะย่อรูปให้อัตโนมัติก่อนอัปโหลด</div>';
    } else box.innerHTML = '<div class="prev-file">📄 ' + esc(f.name) + ' · ' + fmtBytes(f.size) + '</div>';
  });
  // ช่องลิงก์รูปใน CMS: พิมพ์/วางแล้วโชว์ตัวอย่างทันที
  document.addEventListener('input', function (e) {
    var el = e.target;
    if (!el.matches || !el.matches('input[data-imgprev]')) return;
    var box = el.closest('.field').querySelector('.prev');
    if (!box) return;
    // หน่วงจนหยุดพิมพ์ เพื่อไม่ให้ยิงโหลดรูปทุกตัวอักษร
    clearTimeout(el._pt);
    el._pt = setTimeout(function () { box.innerHTML = cmsPrev(el.value); }, 600);
  });
  document.addEventListener('focusout', function (e) {
    var el = e.target;
    if (!el.matches || !el.matches('input[data-imgprev]')) return;
    clearTimeout(el._pt);
    var box = el.closest('.field').querySelector('.prev');
    if (box) box.innerHTML = cmsPrev(el.value);
  });
  document.addEventListener('click', function (e) {
    var z = e.target.closest && e.target.closest('[data-zoom]');
    if (z) { e.preventDefault(); zoomImg(z.getAttribute('data-zoom')); }
  });
  // รูปย่อในรายการ CMS (รองรับ images/... ของเว็บไซต์ และลิงก์ Drive) + จำนวนรูปถ้ามีหลายรูป
  function webImgUrl(v) {
    v = String(v || '').trim();
    if (/^images\/[\w.\-]+\.(webp|jpe?g|png)$/i.test(v)) return String((window.APP_CONFIG && window.APP_CONFIG.WEBSITE_URL) || '').replace(/\/$/, '') + '/' + v;
    return /^https?:\/\//i.test(v) ? driveImg(v) : '';
  }
  function cmsThumb(it) {
    if (!it) return '';
    var all = [it.image_url, it.image_url2, it.image_url3, it.image_url4, it.image_url5].filter(function (x) { return String(x || '').trim(); });
    if (!all.length) return '';
    var u = webImgUrl(all[0]);
    return u ? '<span class="li-img"><img src="' + esc(u) + '" alt="" loading="lazy">' + (all.length > 1 ? '<i>' + all.length + '</i>' : '') + '</span>' : '';
  }
  function cmsPrev(v) {
    v = String(v || '').trim();
    if (!v) return '<div class="prev-empty">ภาพตัวอย่าง<br>จะแสดงที่นี่</div>';
    // รูปที่เก็บในเว็บไซต์เอง (images/xxx.webp) → ชี้ไปที่โดเมนเว็บไซต์ เพื่อให้แสดงในหลังบ้านได้
    if (/^images\/[\w.\-]+\.(webp|jpe?g|png)$/i.test(v)) { var wb = String((window.APP_CONFIG && window.APP_CONFIG.WEBSITE_URL) || '').replace(/\/$/, ''), wu = wb + '/' + v; return '<img class="prev-img" src="' + esc(wu) + '" alt="ตัวอย่างรูป" data-zoom="' + esc(wu) + '">'; }
    if (!/^https?:\/\//i.test(v)) return '<div class="xs" style="color:#DC2626">ลิงก์ต้องขึ้นต้นด้วย https://</div>';
    if (!/^https?:\/\/[^\/\s]+\.[^\/\s]{2,}/i.test(v)) return '<div class="prev-empty">กำลังรอลิงก์ที่สมบูรณ์…</div>';
    return '<img class="prev-img" src="' + esc(driveImg(v)) + '" alt="ตัวอย่างรูป" data-zoom="' + esc(driveImg(v)) + '" onerror="this.outerHTML=\'<div class=&quot;xs&quot; style=&quot;color:#DC2626&quot;>โหลดรูปไม่ได้ — ถ้าเป็น Google Drive ให้ตรวจว่าแชร์เป็น “ทุกคนที่มีลิงก์” แล้ว</div>\'">';
  }
  // ---------- เตรียมไฟล์อัปโหลด: ตรวจชนิด/ขนาด และย่อรูปจากมือถือก่อนส่ง (ประหยัดโควต้า) ----------
  var RECEIPT_MAX = 3 * 1024 * 1024, DOC_MAX = 5 * 1024 * 1024;
  var RECEIPT_EXT = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
  var DOC_EXT = Object.assign({ doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }, RECEIPT_EXT);
  var IMG_EXT = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
  function shrinkImage(file) {
    return new Promise(function (resolve) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var k = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        c.toBlob(function (b) { resolve(b && b.size < file.size ? b : file); }, 'image/jpeg', 0.8);
      };
      img.onerror = function () { URL.revokeObjectURL(url); resolve(file); };
      img.src = url;
    });
  }
  // allowed = แผนที่นามสกุล→mime ที่รับ, คืน { filename, mime, data_base64 } หรือ reject พร้อมข้อความภาษาไทย
  function prepFile(file, maxBytes, allowed) {
    var ext = (String(file.name).split('.').pop() || '').toLowerCase();
    var mime = allowed[ext] || '';
    if (!mime) return Promise.reject(new Error('ชนิดไฟล์ไม่รองรับ (รองรับ ' + Object.keys(allowed).join(' ') + ')'));
    var isImg = /^image\//.test(mime);
    return (isImg ? shrinkImage(file) : Promise.resolve(file)).then(function (f) {
      if (f.size > maxBytes) throw new Error('ไฟล์ใหญ่เกิน ' + Math.round(maxBytes / 1048576) + ' MB' + (isImg ? ' แม้ย่อรูปแล้ว' : ''));
      var m = f !== file ? 'image/jpeg' : mime;
      var name = f !== file ? file.name.replace(/\.[^.]+$/, '') + '.jpg' : file.name;
      return readB64(f).then(function (b64) { return { filename: name, mime: m, data_base64: b64 }; });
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
  function actCls(a) {
    a = String(a || '').toLowerCase();
    if (/delete|ลบ|remove/.test(a)) return 'a-del';
    if (/import|upload|นำเข้า|อัปโหลด/.test(a)) return 'a-up';
    if (/update|edit|set|แก้|เปลี่ยน/.test(a)) return 'a-edit';
    return 'a-add';
  }
  function dayLabel(iso) {
    var d = new Date(iso); if (isNaN(d)) return String(iso).slice(0, 10);
    var t = new Date(), y = new Date(Date.now() - 864e5);
    var pre = d.toDateString() === t.toDateString() ? 'วันนี้ · ' : (d.toDateString() === y.toDateString() ? 'เมื่อวาน · ' : '');
    return pre + thaiDateLong(d);
  }
  // ---------- โควต้าระบบ (เจ้าของเท่านั้น) ----------
  // เพดานของแผน Free ณ ปัจจุบัน — ตรวจเลขล่าสุดกับผู้ให้บริการอีกครั้งเมื่อจะพึ่งพา
  var QUOTA = { dbMB: 500, storageMB: 1024 };
  function fmtBytes(b) {
    if (b >= 1073741824) return (b / 1073741824).toFixed(2) + ' GB';
    if (b >= 1048576) return (b / 1048576).toFixed(1) + ' MB';
    return Math.round(b / 1024) + ' KB';
  }
  function quotaBar(label, used, limit, note) {
    var pc = limit > 0 ? Math.min(100, used / limit * 100) : 0;
    var col = pc >= 90 ? 'var(--expense)' : pc >= 70 ? '#E0A100' : 'var(--income)';
    var tag = pc >= 90 ? ' · ใกล้เต็ม!' : pc >= 70 ? ' · เริ่มสูง' : '';
    return '<div class="card" style="padding:18px 20px"><div class="between"><h3 style="margin:0">' + esc(label) + '</h3><span class="num" style="font-size:16px">' + fmtBytes(used) + ' / ' + fmtBytes(limit) + '</span></div>' +
      '<div class="bar big"><i style="width:' + Math.max(pc, 0.5).toFixed(1) + '%;background:' + col + '"></i></div>' +
      '<div class="muted sm" style="margin-top:8px">ใช้ไป ' + pc.toFixed(1) + '%' + tag + (note ? ' · ' + esc(note) : '') + '</div></div>';
  }
  function viewUsage() {
    return api('getUsage').then(function (d) {
      d = d || {};
      var rows = d.rows || {}, names = { users: 'ผู้ใช้', projects: 'โครงการ', transactions: 'รายการรับ-จ่าย', audit_log: 'ประวัติการใช้งาน', project_members: 'ทีมงาน', project_docs: 'เอกสาร', contact_messages: 'ข้อความติดต่อ', import_batches: 'ชุดนำเข้า' };
      var rowHtml = Object.keys(names).map(function (k) { return '<tr><td>' + names[k] + '</td><td class="right num">' + (rows[k] || 0).toLocaleString('en-US') + '</td></tr>'; }).join('');
      var ext = [
        ['การส่งข้อมูลออก (Egress)', '5 GB / เดือน', 'Supabase', 'https://supabase.com/dashboard/project/_/settings/billing/usage'],
        ['การเรียก Edge Function', '500,000 ครั้ง / เดือน', 'Supabase', 'https://supabase.com/dashboard/project/_/functions'],
        ['ผู้ใช้ที่ใช้งานรายเดือน (MAU)', '50,000 คน', 'Supabase', 'https://supabase.com/dashboard/project/_/settings/billing/usage'],
        ['โปรเจกต์พักตัวเมื่อไม่มีการใช้งาน', 'ไม่มีการใช้งาน 7 วัน → ระบบหยุดชั่วคราว (ข้อมูลยังอยู่ กด Restore ได้)', 'Supabase', 'https://supabase.com/dashboard'],
        ['จำนวนครั้ง build', '500 ครั้ง / เดือน (ผูก GitHub แล้ว ทุกครั้งที่ push นับ 1 ครั้ง)', 'Cloudflare Pages', 'https://dash.cloudflare.com/?to=/:account/workers-and-pages'],
        ['ข้อความ LINE / LIFF', 'LIFF และการล็อกอินใช้ฟรี', 'LINE', 'https://developers.line.biz/console/']
      ].map(function (x) { return '<tr><td><b>' + esc(x[0]) + '</b><div class="muted sm">' + esc(x[2]) + '</div></td><td>' + esc(x[1]) + '</td><td class="right"><a href="' + esc(x[3]) + '" target="_blank" rel="noopener">เปิดดู ↗</a></td></tr>'; }).join('');
      main().innerHTML =
        '<div class="note-box" style="margin:0 0 14px;background:#eef8f0"><b>ป้องกันค่าใช้จ่าย:</b> ตอนนี้ Supabase เป็นแพ็ก <b>Free</b> และไม่ได้ผูกบัตร — เกินโควต้าระบบจะ <b>ถูกจำกัด/หยุดชั่วคราว ไม่ถูกเรียกเก็บเงิน</b> ค่าใช้จ่ายจะเกิดก็ต่อเมื่อ <b>กดอัปเกรดเป็น Pro</b> หรือผูกบัตรเอง ดังนั้นถ้าไม่ได้ตั้งใจ <u>อย่าอัปเกรดและอย่าเพิ่มบัตร</u> ถ้าจำเป็นต้องอัปเกรดให้เปิด <b>Spend Cap</b> ไว้เสมอ (ค่าเริ่มต้นของ Pro) เพื่อไม่ให้เกินวงเงินแพ็ก · ระบบกันไว้ให้อีกชั้น: ไฟล์แนบหยุดรับเมื่อ Storage เต็ม 90% และฟอร์มติดต่อจำกัด 10 ข้อความ/10 นาที</div>' +
        '<div class="hint" style="margin-bottom:12px">ตัวเลขด้านล่างวัดจากระบบจริงของโปรเจกต์นี้ เพดานอ้างอิงแผน Free ของ Supabase หากอัปเกรดแผนเพดานจะเปลี่ยนไป</div>' +
        quotaBar('ฐานข้อมูล (Database)', num(d.db_bytes), QUOTA.dbMB * 1048576, 'รวมตารางระบบของ Supabase ด้วย จึงไม่เริ่มที่ 0') +
        quotaBar('ไฟล์แนบ (Storage)', num(d.storage_bytes), QUOTA.storageMB * 1048576, (d.storage_files || 0) + ' ไฟล์') +
        '<div class="card" style="padding:4px 4px 8px"><div style="padding:16px 18px 6px"><h3 style="margin:0">จำนวนข้อมูลในแต่ละตาราง</h3></div><div class="table-wrap"><table><tbody>' + rowHtml + '</tbody></table></div></div>' +
        '<div class="card" style="padding:4px 4px 8px"><div style="padding:16px 18px 6px"><h3 style="margin:0">โควต้าที่ระบบวัดเองไม่ได้ — ต้องดูที่แดชบอร์ดผู้ให้บริการ</h3></div><div class="table-wrap"><table style="min-width:520px"><tbody>' + ext + '</tbody></table></div></div>';
    });
  }
  function viewAudit() {
    return api('listAudit').then(function (rows) {
      rows = (rows || []).slice().sort(function (a, b) { return String(b.timestamp).localeCompare(String(a.timestamp)); });
      var AUDIT_PAGE = 30, ag = pgGet('audit', rows.length, AUDIT_PAGE), auditTotal = rows.length;
      PG_RE.audit = function () { viewAudit().catch(handleErr); };
      rows = rows.slice(ag.from, ag.to);
      var groups = [], idx = {};
      rows.forEach(function (r) {
        var k = String(r.timestamp).slice(0, 10);
        if (!(k in idx)) { idx[k] = groups.length; groups.push({ k: k, ts: r.timestamp, rows: [] }); }
        groups[idx[k]].rows.push(r);
      });
      main().innerHTML = groups.length ? groups.map(function (g) {
        return '<div class="card log-card"><div class="log-day">' + esc(dayLabel(g.ts)) + '</div>' + g.rows.map(function (r) {
          var d = typeof r.detail === 'object' ? JSON.stringify(r.detail) : (r.detail || '');
          var time = new Date(r.timestamp), hh = isNaN(time) ? String(r.timestamp).slice(11, 16) : ('0' + time.getHours()).slice(-2) + ':' + ('0' + time.getMinutes()).slice(-2);
          return '<div class="log-row"><span class="avatar-s own" style="background:#2E6BB8">' + esc(String(r.user || '?').charAt(0)) + '</span>' +
            '<div class="log-b"><div><b>' + esc(r.user) + '</b> <span class="act ' + actCls(r.action) + '">' + esc(r.action) + '</span></div>' +
            '<div class="muted sm">' + esc((r.entity || '') + ' ' + (r.entity_id || '')) + (d ? ' · ' + esc(d) : '') + '</div></div><span class="muted sm">' + hh + '</span></div>';
        }).join('') + '</div>';
      }).join('') + '<div class="card" style="padding:0">' + pgHtml('audit', auditTotal, AUDIT_PAGE) + '</div>' : '<div class="card empty">ยังไม่มีประวัติ</div>';
    });
  }
  var ROLE_CLS = { owner: 'r-owner', accountant: 'r-acc', staff: 'r-emp', viewer: 'r-view' };
  var UM = {}; // ผู้ใช้ตาม id (ใช้ตอนกดคัดลอก/ส่งลิงก์)
  var AV_COLORS = ['#2E6BB8', '#0ea5a0', '#7c5cbf', '#475569', '#b45309'];
  function inviteUrl(token) { return 'https://liff.line.me/' + CFG.LIFF_ID + '?invite=' + token; }
  function copyText(txt) {
    var done = function () { toast('คัดลอกลิงก์แล้ว'); };
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(txt).then(done, function () { prompt('คัดลอกลิงก์นี้', txt); });
    prompt('คัดลอกลิงก์นี้', txt);
  }
  function shareLine(url, name) {
    window.open('https://line.me/R/share?text=' + encodeURIComponent('เปิดลิงก์เพื่อผูกบัญชี LINE เข้าระบบการเงิน บุญรวมการช่าง' + (name ? ' (' + name + ')' : '') + '\n' + url), '_blank');
  }
  function viewUsers() {
    return Promise.all([api('listUsers'), api('listRoles').catch(function () { return null; })]).then(function (rr) {
      var users = rr[0] || [];
      if (rr[1] && rr[1].roles) syncRoles(rr[1].roles);
      UM = {};
      var act = 0, pend = 0, off = 0;
      users.forEach(function (u) { UM[u.id] = u; if (!u.linked) pend++; else if (u.active) act++; else off++; });
      var USER_PAGE = 10, ug = pgGet('users', users.length, USER_PAGE);
      PG_RE.users = function () { viewUsers().catch(handleErr); };
      var body = users.slice(ug.from, ug.to).map(function (u0, i0) {
        var u = u0, i = i0 + ug.from;
        var self = S.me && String(S.me.id) === String(u.id), on = u.active === true;
        var opts = Object.keys(ROLE_TH).map(function (r) { return '<option value="' + r + '"' + (u.role === r ? ' selected' : '') + '>' + esc(ROLE_TH[r]) + '</option>'; }).join('');
        var ini = esc(String(u.full_name || u.name || '?').charAt(0));
        var pic = !u.linked ? '<span class="avatar-s own" style="background:#e5e9f0;color:#94a3b8;border:1.5px dashed #c7d3e2">' + ini + '</span>' :
          (safeUrl(u.picture) ? '<img class="avatar" src="' + esc(u.picture) + '" alt="">' : '<span class="avatar-s own" style="background:' + AV_COLORS[i % 5] + '">' + ini + '</span>');
        var sub = self ? 'คุณ (บัญชีนี้) · LINE ผูกแล้ว' : (u.linked ? 'LINE ผูกแล้ว' : '<span style="color:#b45309">สร้างบัญชีแล้ว · ยังไม่มี LINE</span>');
        if (u.phone) sub += ' · ' + esc(u.phone);
        var st;
        if (!u.linked) {
          st = '<div class="stat-line"><span class="stat s-pending"><span class="dot"></span>รอผูก LINE</span> ' + (u.invite_expired ?
            '<span class="muted xs">ลิงก์หมดอายุ</span> <button class="btn small" data-u-regen="' + esc(u.id) + '">สร้างลิงก์ใหม่</button>' :
            '<button class="btn small" data-u-copy="' + esc(u.id) + '">คัดลอกลิงก์</button>') + '</div>';
        } else st = on ? '<span class="stat s-active"><span class="dot"></span>ใช้งานอยู่</span>' : '<span class="stat s-off"><span class="dot"></span>ปิดใช้งาน</span>';
        return '<tr' + (!u.linked ? ' style="background:#fffdf7"' : '') + '><td class="u-td"><div class="u-cell">' + pic + '<div><div><b>' + esc(u.full_name || u.name) + '</b>' + (u.full_name && u.name && u.name !== u.full_name ? ' <span class="muted xs">(' + esc(u.name) + ')</span>' : '') + '</div><div class="muted xs">' + sub + '</div></div></div></td>' +
          '<td data-l="บทบาท"><select class="role-sel ' + (ROLE_CLS[u.role] || 'r-view') + '" data-user-role="' + esc(u.id) + '" aria-label="บทบาท"' + (self ? ' disabled' : '') + '>' + opts + '</select></td><td data-l="สถานะ">' + st + '</td>' +
          '<td data-l="เปิดใช้งาน"><label class="switch"><input type="checkbox" data-user-active="' + esc(u.id) + '"' + (on ? ' checked' : '') + (self ? ' disabled' : '') + ' aria-label="เปิดใช้งาน"><span class="knob"></span></label></td>' +
          '<td class="right">' + (!u.linked ? '<button class="icon-btn danger" aria-label="ลบบัญชี" data-u-del="' + esc(u.id) + '">🗑</button>' : '') + '</td></tr>';
      }).join('');
      setHead(users.length + ' / ' + LIMITS.users + ' บัญชี');
      main().innerHTML = '<div class="page-head"><div class="stat-row" style="margin:0"><span class="stat s-active"><span class="dot"></span>ใช้งานอยู่ ' + act + '</span><span class="stat s-pending"><span class="dot"></span>รอผูก LINE ' + pend + '</span><span class="stat s-off"><span class="dot"></span>ปิดใช้งาน ' + off + '</span></div>' +
        '<div class="actions"><button class="btn" data-nav-go="roles">▦ สิทธิ์การเข้าถึง</button><button class="btn primary" data-u-add>+ เพิ่มผู้ใช้</button></div></div>' +
        '<div class="card" style="padding:4px 4px 0">' +
        (users.length ? '<div class="table-wrap"><table class="dt cardify"><thead><tr><th>ผู้ใช้</th><th>บทบาท</th><th>สถานะการเข้าถึง</th><th>เปิดใช้งาน</th><th></th></tr></thead><tbody>' + body + '</tbody></table></div>' + pgHtml('users', users.length, USER_PAGE) : '<div class="empty">ไม่มีผู้ใช้</div>') + '</div>' +
        '<div class="note-box"><b>สถานะการเข้าถึง</b> บอกว่าตอนนี้ผู้ใช้เข้าระบบได้ไหม — <b>ใช้งานอยู่</b> ผูก LINE แล้วใช้ได้เลย · <b>รอผูก LINE</b> สร้างบัญชีไว้ก่อนแล้ว กด “ส่งลิงก์” ให้เขาเปิดเพื่อผูกบัญชี (ลิงก์ใช้ได้ครั้งเดียว หมดอายุใน 7 วัน) · <b>ปิดใช้งาน</b> ระงับชั่วคราวโดยไม่ลบบัญชี — คนที่เข้าสู่ระบบด้วย LINE เองโดยไม่มีลิงก์จะอยู่สถานะนี้ จนกว่าคุณจะเปิดสวิตช์</div>';
      main().onclick = function (e) {
        var t = e.target.closest('[data-u-add],[data-u-copy],[data-u-line],[data-u-regen],[data-u-del]');
        if (!t) return;
        if (t.hasAttribute('data-u-add')) return openAddUser();
        var id = t.getAttribute('data-u-copy') || t.getAttribute('data-u-line') || t.getAttribute('data-u-regen') || t.getAttribute('data-u-del'), u = UM[id];
        if (!u) return;
        if (t.hasAttribute('data-u-copy')) return copyText(inviteUrl(u.invite_token));
        if (t.hasAttribute('data-u-line')) return shareLine(inviteUrl(u.invite_token), u.full_name);
        if (t.hasAttribute('data-u-regen')) return api('regenInvite', { user_id: id }).then(function () { toast('สร้างลิงก์ใหม่แล้ว (ใช้ได้ 7 วัน)'); go('users'); }).catch(handleErr);
        if (t.hasAttribute('data-u-del') && confirm('ลบบัญชี "' + (u.full_name || u.name) + '" ที่ยังไม่ผูก LINE?')) return api('deleteUser', { user_id: id }).then(function () { toast('ลบแล้ว'); go('users'); }).catch(handleErr);
      };
    });
  }
  function openAddUser() {
    var roleOpts = Object.keys(ROLE_TH).filter(function (r) { return r !== 'owner'; }).concat(['owner']).map(function (r) { return '<option value="' + r + '"' + (r === 'staff' ? ' selected' : '') + '>' + esc(ROLE_TH[r]) + '</option>'; }).join('');
    function opt(v, t, s, on) { return '<label class="opt' + (on ? ' sel' : '') + '"><input type="radio" name="sendvia" value="' + v + '"' + (on ? ' checked' : '') + '><div><div class="opt-t">' + t + '</div><div class="muted xs">' + s + '</div></div></label>'; }
    var m = modal('สร้างบัญชีผู้ใช้ใหม่',
      '<p class="muted sm" style="margin-top:-4px">กรอกข้อมูลเพื่อสร้างบัญชีก่อน แล้วค่อยส่งลิงก์ให้ผูก LINE ภายหลัง</p><div class="form-grid">' +
      '<div class="field"><label>ชื่อ-นามสกุล</label><input name="full_name" required placeholder="เช่น สมชาย ใจดี"></div>' +
      '<div class="field"><label>ชื่อที่แสดง</label><input name="display_name" placeholder="เช่น ช่างสมชาย"></div>' +
      '<div class="field"><label>บทบาท</label><select name="role" required>' + roleOpts + '</select><div class="hint">กำหนดสิทธิ์ได้ที่เมนู “สิทธิ์การเข้าถึง”</div></div>' +
      '<div class="field"><label>เบอร์โทร (ไว้ส่งลิงก์ทาง SMS)</label><input name="phone" inputmode="tel" placeholder="08x-xxx-xxxx"></div>' +
      '<div class="field full"><label>วิธีส่งลิงก์ผูกบัญชี LINE</label><div class="opt-row">' + opt('copy', 'คัดลอกลิงก์', 'ส่งเองทางช่องทางที่สะดวก', true) + opt('sms', 'ส่ง SMS', 'ใช้เบอร์โทรด้านบน') + '</div></div>' +
      '<div class="field full"><label>หมายเหตุ</label><textarea name="note" rows="2" placeholder="เช่น ช่างเชื่อมประจำไซต์"></textarea></div></div>' +
      '<div class="note-box" style="margin:12px 0 0">ระบบจะสร้างบัญชีทันทีในสถานะ <b>“รอผูก LINE”</b> พร้อมลิงก์เฉพาะคน เมื่อเปิดลิงก์แล้วเข้าสู่ระบบด้วย LINE บัญชีจะเปลี่ยนเป็น <b>“ใช้งานอยู่”</b> อัตโนมัติ ลิงก์ใช้ได้ครั้งเดียว หมดอายุใน 7 วัน (สร้างใหม่ได้)</div>',
      function (form) {
        var v = formVals(form), via = (form.querySelector('[name=sendvia]:checked') || {}).value || 'copy';
        if (via === 'sms' && !v.phone.trim()) { fvSet(form.querySelector('[name=phone]'), 'กรุณากรอกเบอร์โทรเพื่อส่งลิงก์ทาง SMS'); form.querySelector('[name=phone]').focus(); return false; }
        if (v.phone.trim() && !/^[0-9+\-\s()]{7,20}$/.test(v.phone.trim())) { fvSet(form.querySelector('[name=phone]'), 'เบอร์โทรไม่ถูกต้อง (ตัวเลข 7–20 หลัก)'); return false; }
        if ((LIMITS.users) && Object.keys(UM).length >= LIMITS.users) { toast('เพิ่มผู้ใช้ได้สูงสุด ' + LIMITS.users + ' บัญชี', true); return false; }
        return api('addUser', { full_name: v.full_name, display_name: v.display_name, role: v.role, phone: v.phone, note: v.note }).then(function (r) {
          var url = inviteUrl(r.token), nm = v.full_name.trim();
          go('users');
          var sms = v.phone ? 'sms:' + v.phone.replace(/[^0-9+]/g, '') + '?&body=' + encodeURIComponent('เปิดลิงก์เพื่อผูกบัญชี LINE เข้าระบบการเงิน บุญรวมการช่าง ' + url) : '';
          var r2 = modal('สร้างบัญชีแล้ว — ส่งลิงก์ให้ ' + nm,
            '<p class="muted sm">ส่งลิงก์นี้ให้เจ้าของบัญชีเปิดในมือถือที่มี LINE (ใช้ได้ครั้งเดียว ภายใน 7 วัน)</p><input id="inv-url" readonly value="' + esc(url) + '" style="width:100%">' +
            '<div class="actions" style="margin-top:12px;flex-wrap:wrap"><button type="button" class="btn' + (via !== 'sms' ? ' primary' : '') + '" id="inv-copy">คัดลอกลิงก์</button>' +
            (sms ? '<a class="btn' + (via === 'sms' ? ' primary' : '') + '" href="' + esc(sms) + '">ส่ง SMS</a>' : '') + '</div>', null);
          r2.el.querySelector('#inv-copy').onclick = function () { copyText(url); };
        });
      }, 'สร้างบัญชีและสร้างลิงก์');
    Array.prototype.forEach.call(m.el.querySelectorAll('.opt input'), function (r) {
      r.addEventListener('change', function () { Array.prototype.forEach.call(m.el.querySelectorAll('.opt'), function (o) { o.classList.toggle('sel', o.querySelector('input').checked); }); });
    });
  }

  // ---------- สิทธิ์การเข้าถึง · Role Matrix ----------
  var MENU_TH = { dashboard: 'ภาพรวม (Dashboard)', tx: 'รายการรับ-จ่าย', projects: 'จัดการโครงการ (รวมทีมงาน)', docs: 'เอกสาร/รูปโครงการ', audit: 'ประวัติการใช้งาน', cms: 'เว็บไซต์ (CMS)' };
  var ACT_TH = { view: 'ดูข้อมูล', add: 'เพิ่ม', edit: 'แก้ไข', delete: 'ลบ', import: 'นำเข้า', export: 'ส่งออก' };
  var ACT_ORDER = ['view', 'add', 'edit', 'delete', 'import', 'export'];
  var RM = null;
  // ชื่อ Role ที่เจ้าของตั้งเองมาจากเซิร์ฟเวอร์ — เก็บไว้ใน ROLE_TH ให้ทุกหน้าใช้ร่วมกัน
  function syncRoles(list) {
    if (!list || !list.length) return;
    Object.keys(ROLE_TH).forEach(function (k) { delete ROLE_TH[k]; });
    (list || []).forEach(function (r) { ROLE_TH[r.id] = r.name; });
  }
  function viewRoles() {
    return api('getPermissions').then(function (d) {
      RM = { menus: d.menus, perms: d.perms || {}, roles: d.roles || [] };
      syncRoles(RM.roles);
      renderRoleList();
    });
  }
  function permCount(r) {
    var n = 0, t = 0;
    Object.keys(RM.menus).forEach(function (m) { RM.menus[m].forEach(function (a) { t++; if (r.id === 'owner' || (RM.perms[r.id] && RM.perms[r.id][m] && RM.perms[r.id][m][a])) n++; }); });
    return n + ' / ' + t;
  }
  function renderRoleList() {
    var body = RM.roles.map(function (r) {
      var own = r.id === 'owner';
      return '<tr><td class="u-td"><b>' + esc(r.name) + '</b>' + (own ? ' <span class="badge b-wait">ระบบ</span>' : '') + '<div class="muted xs">' + esc(r.desc || '—') + '</div></td>' +
        '<td data-l="ผู้ใช้งาน">' + (r.users || 0) + ' คน</td><td data-l="สิทธิ์ที่เปิด">' + (own ? 'ทั้งหมด' : permCount(r)) + '</td>' +
        '<td class="right nowrap"><button class="icon-btn lbl" aria-label="แก้ไข Role ' + esc(r.name) + '" title="' + (own ? 'Role เจ้าของระบบแก้ไขไม่ได้' : 'แก้ไข') + '" data-role-edit="' + esc(r.id) + '"' + (own ? ' disabled' : '') + '>✎ แก้ไข</button>' +
        '<button class="icon-btn lbl danger" aria-label="ลบ Role ' + esc(r.name) + '" title="' + (own ? 'Role เจ้าของระบบลบไม่ได้' : 'ลบ') + '" data-role-del="' + esc(r.id) + '"' + (own ? ' disabled' : '') + '>🗑 ลบ</button></td></tr>';
    }).join('');
    setHead('กำหนด Role และสิทธิ์การเข้าถึงของแต่ละเมนู');
    main().innerHTML = '<div class="page-head"><div class="muted">' + RM.roles.length + ' Role</div><div class="actions"><button class="btn primary" data-role-add>+ เพิ่ม Role</button></div></div>' +
      '<div class="card" style="padding:4px 4px 0"><div class="table-wrap"><table class="dt cardify"><thead><tr><th>Role</th><th>ผู้ใช้งาน</th><th>สิทธิ์ที่เปิด</th><th class="right">จัดการ</th></tr></thead><tbody>' + body + '</tbody></table></div></div>' +
      '<div class="note-box"><b>การลบ Role</b> ลบได้เฉพาะ Role ที่ไม่มีผู้ใช้ใช้งานอยู่ — ถ้ายังมีผู้ใช้ ให้ไปที่ “จัดการผู้ใช้” ย้ายผู้ใช้ไป Role อื่นก่อน · Role “เจ้าของระบบ” เข้าถึงได้ทุกอย่างและแก้/ลบไม่ได้ · เมนูจัดการผู้ใช้และโควต้าระบบเป็นของเจ้าของเท่านั้น · พนักงานบันทึกได้เฉพาะรายจ่ายและไม่เห็นหมวดเงินเดือน · เฉพาะฝ่ายบัญชีกับเจ้าของที่เห็นหมวดเงินเดือน</div>';
    main().onclick = function (e) {
      var t = e.target.closest('[data-role-add],[data-role-edit],[data-role-del]');
      if (!t || t.disabled) return;
      if (t.hasAttribute('data-role-add')) return openRoleForm(null);
      if (t.hasAttribute('data-role-edit')) return openRoleForm(t.getAttribute('data-role-edit'));
      var id = t.getAttribute('data-role-del'), r = RM.roles.filter(function (x) { return x.id === id; })[0];
      if (!r) return;
      if ((r.users || 0) > 0) {
        var m = modal('ลบ Role “' + r.name + '” ไม่ได้',
          '<p>ยังมีผู้ใช้ <b>' + r.users + ' คน</b> ใช้งาน Role นี้อยู่</p><p class="muted sm">ต้องย้ายผู้ใช้เหล่านั้นไปเป็น Role อื่นก่อน แล้วจึงลบ Role นี้ได้</p>' +
          '<div class="actions" style="margin-top:8px"><button type="button" class="btn primary" data-goto-users>ไปหน้าจัดการผู้ใช้</button></div>', null);
        m.el.querySelector('[data-goto-users]').onclick = function () { m.close(); go('users'); };
        return;
      }
      if (!confirm('ลบ Role “' + r.name + '” ?\nการลบนี้ย้อนกลับไม่ได้')) return;
      api('deleteRole', { id: id }).then(function () { toast('ลบ Role แล้ว'); go('roles'); }).catch(handleErr);
    };
  }
  function rolePermTable(perms) {
    function cell(menu, act) {
      if (RM.menus[menu].indexOf(act) < 0) return '<td><span class="na">–</span></td>';
      var on = perms[menu] && perms[menu][act];
      return '<td><span class="mx' + (on ? ' on' : '') + '" role="checkbox" tabindex="0" aria-checked="' + (on ? 'true' : 'false') + '" data-rm-chk="' + menu + '|' + act + '">' + (on ? '✓' : '') + '</span></td>';
    }
    return '<div class="table-wrap"><table class="dt matrix rm"><thead><tr><th>เมนู</th>' + ACT_ORDER.map(function (a) { return '<th class="center">' + ACT_TH[a] + '</th>'; }).join('') + '</tr></thead><tbody>' +
      Object.keys(MENU_TH).map(function (m) { return '<tr><td>' + MENU_TH[m] + '</td>' + ACT_ORDER.map(function (a) { return cell(m, a); }).join('') + '</tr>'; }).join('') + '</tbody></table></div>';
  }
  function openRoleForm(id) {
    var r = id ? RM.roles.filter(function (x) { return x.id === id; })[0] : null;
    if (id && !r) return;
    var perms = JSON.parse(JSON.stringify(r ? (RM.perms[id] || {}) : {}));
    var m = modal(r ? 'แก้ไข Role' : 'เพิ่ม Role',
      '<div class="field full"><label>ชื่อ Role</label><input name="name" maxlength="40" required placeholder="เช่น หัวหน้าช่าง" value="' + esc(r ? r.name : '') + '"></div>' +
      '<div class="field full"><label>รายละเอียด (ไม่บังคับ)</label><input name="desc" maxlength="200" placeholder="เช่น ดูโครงการและอัปโหลดรูปหน้างาน" value="' + esc(r ? r.desc : '') + '"></div>' +
      '<div class="field full"><label>สิทธิ์การเข้าถึง</label><div id="rm-mx">' + rolePermTable(perms) + '</div>' +
      '<div class="hint">คลิกช่อง (หรือกด Space/Enter) เพื่อเปิด/ปิดสิทธิ์ · ปิด “ดูข้อมูล” = ใช้เมนูนั้นไม่ได้ · เมนูจัดการผู้ใช้และโควต้าระบบเป็นของเจ้าของเท่านั้น</div></div>',
      function (form) {
        var v = formVals(form);
        if (RM.roles.length >= LIMITS.roles && !id) { toast('เพิ่ม Role ได้สูงสุด ' + LIMITS.roles + ' Role', true); return false; }
        return api('saveRole', { id: id || '', name: v.name, desc: v.desc, perms: perms }).then(function () { toast(r ? 'บันทึก Role แล้ว' : 'เพิ่ม Role แล้ว'); go('roles'); });
      }, r ? 'บันทึก' : 'เพิ่ม Role');
    function toggle(t) {
      var k = t.getAttribute('data-rm-chk').split('|'), p = perms;
      p[k[0]] = p[k[0]] || {}; p[k[0]][k[1]] = !p[k[0]][k[1]];
      // เอาสิทธิ์ "ดูข้อมูล" ออก = ใช้เมนูนั้นไม่ได้ จึงปิดการกระทำอื่นของเมนูนั้นด้วย
      if (k[1] === 'view' && !p[k[0]].view) RM.menus[k[0]].forEach(function (a) { if (a !== 'view' && a !== 'export') p[k[0]][a] = false; });
      if (k[1] !== 'view' && p[k[0]][k[1]] && RM.menus[k[0]].indexOf('view') >= 0) p[k[0]].view = true;
      m.el.querySelector('#rm-mx').innerHTML = rolePermTable(perms);
      var again = m.el.querySelector('[data-rm-chk="' + k.join('|') + '"]'); if (again) again.focus();
    }
    m.el.addEventListener('click', function (e) { var t = e.target.closest('[data-rm-chk]'); if (t) toggle(t); });
    m.el.addEventListener('keydown', function (e) { var t = e.target.closest && e.target.closest('[data-rm-chk]'); if (t && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); toggle(t); } });
  }

  // ---------- หน้าจัดการโครงการ (รายละเอียดรายโครงการ) ----------
  var PD = null; // ข้อมูลโครงการที่เปิดอยู่ (ใช้ export)
  var DT_ONSITE = 'รูปหน้างาน (Onsite)', DT_DONE = 'รูปงานเสร็จ';
  // 4 ชนิดหลังสุดของกลุ่มแรกมีผลกับสถานะโครงการอัตโนมัติ
  var DOC_TYPES = ['PO', 'ใบเสนอราคา', DT_ONSITE, DT_DONE, 'ใบเสร็จรับเงิน', 'ใบกำกับภาษี', 'สัญญา', 'แบบ/แปลน', 'อื่นๆ'];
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
      setHead(p.name);
      txCache = txs;
      renderProject();
    });
  }
  function statusSteps(p, docs) {
    var types = {}; (docs || []).forEach(function (d) { types[d.type] = true; });
    var steps = [
      ['PO / ใบเสนอราคา', types['PO'] || types['ใบเสนอราคา'], 'รอดำเนินการ'],
      ['รูปหน้างาน (Onsite)', types[DT_ONSITE], 'กำลังดำเนินการ'],
      ['รูปงานเสร็จ', types[DT_DONE], 'เสร็จสิ้น'],
      ['ใบเสร็จรับเงิน + ใบกำกับภาษี', types['ใบเสร็จรับเงิน'] && types['ใบกำกับภาษี'], 'จบงาน']
    ];
    return '<div class="card" style="padding:14px 18px"><div class="between wrap"><h3 style="margin:0">ความคืบหน้า</h3><span class="muted sm">' + (p.status_mode === 'manual' ? 'ผู้ดูแลกำหนดสถานะเอง — เอกสารเป็นเพียงข้อมูลอ้างอิง' : 'สถานะเปลี่ยนอัตโนมัติจากเอกสารที่อัปโหลด') + '</span></div>' +
      '<div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:10px">' + steps.map(function (st, i) {
        return '<div style="flex:1 1 150px;padding:10px 12px;border-radius:10px;border:1px solid ' + (st[1] ? '#bfe6cc' : '#e5eaf1') + ';background:' + (st[1] ? '#f0faf3' : '#fafbfd') + '"><div class="xs muted">ขั้น ' + (i + 1) + ' → ' + esc(st[2]) + '</div><div style="font-weight:600;font-size:13.5px">' + (st[1] ? '✓ ' : '○ ') + esc(st[0]) + '</div></div>';
      }).join('') + '</div></div>';
  }
  function renderProject() {
    var p = PD.proj, pf = PD.profit, cv = num(p.contract_value);
    var inc = num(pf.income != null ? pf.income : p.income), exp = num(pf.expense != null ? pf.expense : p.expense);
    var profit = pf.profit != null ? num(pf.profit) : inc - exp;
    var margin = pf.margin != null ? pf.margin : p.margin;
    var pc = cv > 0 ? Math.round(exp / cv * 100) : 0;
    var members = PD.members, docs = PD.docs;
    var poLinks = (docs || []).filter(function (d) { return d.type === 'PO' && safeUrl(d.url); }).map(function (d) { return '<a href="' + esc(d.url) + '" target="_blank" rel="noopener">' + esc(d.name || 'เปิดไฟล์ PO') + '</a>'; });
    if (safeUrl(p.po_file_url)) poLinks.push('<a href="' + esc(p.po_file_url) + '" target="_blank" rel="noopener">เปิดลิงก์ PO</a>');
    var poLink = poLinks.length ? poLinks.join(' · ') : '<span class="muted">—</span>';
    var labor = (members || []).reduce(function (s, m) { return s + num(m.daily_wage) * num(m.days); }, 0);

    var html = '<div class="page-head"><div><a href="#" class="backlink" data-pj-back>‹ กลับไปรายการโครงการ</a><h2>' + esc(p.name) + '</h2>' +
      '<div class="muted sm"><span class="badge ' + statusCls(p.status) + '">' + esc(p.status || '-') + '</span> <span class="muted xs">(' + (p.status_mode === 'manual' ? 'กำหนดเอง' : 'อัตโนมัติ') + ')</span> &nbsp;ลูกค้า: ' + esc(p.customer || '-') + ' · ' + esc(p.po_number || '-') + '</div></div>' +
      '<div class="actions">' + (can('projects', 'export') ? '<button class="btn" data-pj-export>⬇ Export Excel</button>' : '') +
      (can('projects', 'edit') ? '<button class="btn" data-edit-proj="' + esc(p.id) + '">✎ แก้ไขโครงการ</button>' : '') + '</div></div>' +
      statusSteps(p, docs) +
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
      '<div class="actions">' + (members ? (can('projects', 'import') ? '<button class="btn small" data-pm-import>⬆ นำเข้ารายชื่อ Excel</button>' : '') + (can('projects', 'edit') ? '<button class="btn small primary" data-pm-add>+ เพิ่มคน</button>' : '') : '') + '</div></div>';
    if (!members) team += backendHint('ทีมงาน');
    else if (!members.length) team += '<div class="empty">ยังไม่มีรายชื่อทีมงาน</div>';
    else team += '<div class="table-wrap"><table style="min-width:520px"><thead><tr><th>ชื่อ</th><th>ตำแหน่ง</th><th class="right">ค่าแรง/วัน</th><th class="right">จำนวนวัน</th><th class="right">รวม (บาท)</th>' + ((can('projects', 'edit') || can('projects', 'delete')) ? '<th></th>' : '') + '</tr></thead><tbody>' +
      members.map(function (m, i) {
        return '<tr><td><span class="avatar-s own" style="background:' + PALETTE[i % 5] + '">' + esc(String(m.name || '?').charAt(0)) + '</span> <b>' + esc(m.name) + '</b></td><td class="muted">' + esc(m.position) + '</td><td class="right">' + money0(m.daily_wage) + '</td><td class="right">' + num(m.days) + '</td><td class="right num">' + money0(num(m.daily_wage) * num(m.days)) + '</td>' +
          ((can('projects', 'edit') || can('projects', 'delete')) ? '<td class="right nowrap">' + (can('projects', 'edit') ? '<button class="icon-btn" aria-label="แก้ไข" data-pm-edit="' + esc(m.id) + '">✎</button>' : '') + (can('projects', 'delete') ? '<button class="icon-btn danger" aria-label="ลบ" data-pm-del="' + esc(m.id) + '">🗑</button>' : '') + '</td>' : '') + '</tr>';
      }).join('') + '</tbody></table></div>';
    team += '<div class="hint" style="padding:12px 16px;border-top:1px solid #f3f5f9;margin:0">ค่าแรงรวมเป็นตัวเลขประมาณการ ไม่ถูกบันทึกเป็นรายจ่ายอัตโนมัติ — บันทึกจริงที่ตารางรายรับ-จ่ายด้านล่าง</div></div>';

    var docCard = '<div class="card" style="padding:16px 18px"><div class="between" style="margin-bottom:6px"><h3 style="margin:0">เอกสารโครงการ' + (docs ? ' (' + docs.length + ')' : '') + '</h3>' +
      (can('docs', 'add') && docs ? '<button class="btn small primary" data-doc-add>+ เพิ่มเอกสาร</button>' : '') + '</div>';
    if (!docs) docCard += backendHint('เอกสาร');
    else if (!docs.length) docCard += '<div class="empty">ยังไม่มีเอกสาร</div>';
    else docCard += docs.map(function (d) {
      var nm = safeUrl(d.url) ? '<a href="' + esc(d.url) + '" target="_blank" rel="noopener" class="doc-name">' + esc(d.name) + '</a>' : '<span class="doc-name">' + esc(d.name) + '</span>';
      var ico = isImgUrl(d.url) ? '<img class="thumb" src="' + esc(d.url) + '" alt="" loading="lazy" data-zoom="' + esc(d.url) + '">' : '<span class="doc-ico">📄</span>';
      return '<div class="doc-row">' + ico + '<div style="flex:1;min-width:0">' + nm + '<div class="xs muted">' + esc(d.type || '-') + ' · ' + fmtDate(d.created_at) + '</div></div>' +
        (can('docs', 'delete') ? '<button class="icon-btn danger" aria-label="ลบเอกสาร" data-doc-del="' + esc(d.id) + '">🗑</button>' : '') + '</div>';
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
      (can('tx', 'import') ? '<button class="btn small" data-pj-import>⬆ นำเข้า Excel</button>' : '') +
      (can('tx', 'add') && role() !== 'staff' ? '<button class="btn small ghost-green" data-pj-addtx="income">+ รายรับ</button>' : '') +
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
      '<div class="field full"><label>อัปโหลดไฟล์ (ไม่เกิน 5 MB · รูปหน้างาน/งานเสร็จต้องเป็นไฟล์รูป)</label><input type="file" name="file" id="doc-file" data-prev accept="image/*,.pdf,.doc,.docx,.xls,.xlsx"><div class="prev"></div></div>' +
      '<div class="field full"><label>หรือแนบลิงก์ (Google Drive ฯลฯ)</label><input type="url" name="url" placeholder="https://"></div></div>',
      function (form) {
        var v = formVals(form), file = form.elements.file.files[0];
        if (!file && !v.url) { toast('เลือกไฟล์หรือใส่ลิงก์อย่างใดอย่างหนึ่ง', true); return false; }
        var name = v.name || (file && file.name) || '';
        if (!name) { toast('กรุณาใส่ชื่อเอกสาร', true); return false; }
        if (!file) return api('addProjectDoc', { project_id: S.projId, name: name, type: v.type, url: v.url }).then(function () { toast('เพิ่มเอกสารแล้ว'); go('project'); });
        var photo = v.type === DT_ONSITE || v.type === DT_DONE;
        return prepFile(file, DOC_MAX, photo ? IMG_EXT : DOC_EXT).then(function (f) {
          return api('uploadProjectDoc', { project_id: S.projId, name: name, filename: f.filename, type: v.type, mime: f.mime, data_base64: f.data_base64 });
        }).then(function () { toast('อัปโหลดแล้ว'); go('project'); }, function (e) { toast(e.message, true); return false; });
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

  // ---------- เว็บไซต์ (CMS) ----------
  var CMS_TABS = {
    banners: { max: 10, label: 'แบนเนอร์', desc: 'ภาพและข้อความใหญ่ด้านบนสุดของหน้าแรก เลื่อนเป็นสไลด์ได้หลายแบนเนอร์', list: true, title: 'title', sub: 'badge', fields: [['title', 'หัวข้อหลัก (ขึ้นบรรทัดใหม่ได้)', 'textarea'], ['badge', 'ป้ายเล็กเหนือหัวข้อ (ไม่บังคับ)', 'text', 'ข้อความสั้น ๆ ในกรอบเม็ดยาเล็ก ๆ ที่อยู่เหนือหัวข้อใหญ่ของแบนเนอร์หน้าแรกของเว็บไซต์ เช่น “งานโลหะ · สเตนเลส · อุตสาหกรรมสิ่งทอ” ใช้บอกหมวดงานแบบสั้น ๆ ถ้าไม่ต้องการ เว้นว่างไว้ ป้ายจะไม่แสดง', 'เช่น งานโลหะ · สเตนเลส'], ['subtitle', 'คำอธิบาย', 'textarea'], ['image_url', 'รูปที่ 1 (รูปหลัก)', 'image'], ['image_url2', 'รูปที่ 2 (ไม่บังคับ)', 'image'], ['image_url3', 'รูปที่ 3 (ไม่บังคับ)', 'image'], ['image_url4', 'รูปที่ 4 (ไม่บังคับ)', 'image'], ['image_url5', 'รูปที่ 5 (ไม่บังคับ)', 'image'], ['active', 'แสดงบนเว็บไซต์', 'checkbox']] },
    services: { max: 24, per: 6, label: 'รายการบริการ', desc: 'ใส่รูปได้สูงสุด 4 รูปต่อบริการ แสดงเป็นตาราง (Grid) ในการ์ดหน้าแรก (3 รายการแรก) และเป็นรายละเอียดเต็มในหน้าบริการ/เกี่ยวกับเรา', list: true, title: 'title', sub: 'chips', fields: [['title', 'ชื่อบริการ', 'text'], ['desc', 'รายละเอียด', 'textarea'], ['chips', 'จุดเด่น (คั่นด้วยจุลภาค)', 'text'], ['image_url', 'รูปที่ 1 (รูปหลัก)', 'image'], ['image_url2', 'รูปที่ 2 (ไม่บังคับ)', 'image'], ['image_url3', 'รูปที่ 3 (ไม่บังคับ)', 'image'], ['image_url4', 'รูปที่ 4 (ไม่บังคับ)', 'image'], ['active', 'แสดงบนเว็บไซต์', 'checkbox']] },
    about: { label: 'ข้อความและเรื่องราวบริษัท', desc: 'หัวข้อ ข้อความแนะนำ เรื่องราว และรูปประกอบของหน้าเกี่ยวกับเรา', fields: [['title', 'หัวข้อหน้า (เช่น เกี่ยวกับบุญรวมการช่าง)', 'text'], ['text', 'ข้อความแนะนำสั้น ๆ ใต้หัวข้อ', 'textarea'], ['story', 'เรื่องราว/ประวัติบริษัท (เว้นบรรทัดว่างเพื่อแยกย่อหน้า)', 'textarea', '', '', 8], ['image_url', 'รูปประกอบหน้าเกี่ยวกับเรา', 'image']] },
    timeline: { max: 30, per: 10, label: 'ประวัติ/ไทม์ไลน์', desc: 'เหตุการณ์สำคัญของบริษัทเรียงตามลำดับ (ถ้าไม่มี ส่วนนี้จะไม่แสดงบนเว็บ)', list: true, title: 'title', sub: 'year', fields: [['year', 'ปี / ช่วงเวลา (เช่น 2560)', 'text'], ['title', 'หัวข้อเหตุการณ์', 'text'], ['desc', 'รายละเอียด', 'textarea'], ['active', 'แสดงบนเว็บไซต์', 'checkbox']] },
    posts: { max: 60, per: 6, label: 'ผลงาน/บทความ', desc: 'ตัวอย่างงานที่แสดงเป็นการ์ดในหน้าแรก', list: true, title: 'title', sub: 'category', fields: [['title', 'ชื่อผลงาน/บทความ', 'text'], ['category', 'หมวด', 'text'], ['year', 'ปี', 'text'], ['image_url', 'ลิงก์รูปภาพ', 'image'], ['body', 'เนื้อหา', 'textarea'], ['active', 'แสดงบนเว็บไซต์', 'checkbox']] },
    faq: { max: 40, per: 8, label: 'คำถามที่พบบ่อย', desc: 'คำถาม-คำตอบท้ายหน้าแรก (ส่งให้ Google เป็น FAQ ด้วย)', list: true, title: 'q', sub: 'a', fields: [['q', 'คำถาม', 'text'], ['a', 'คำตอบ', 'textarea'], ['active', 'แสดงบนเว็บไซต์', 'checkbox']] },
    socials: { max: 12, label: 'โซเชียล/ลิงก์ติดต่อ', desc: 'ไอคอนท้ายหน้าแรกและหน้าเกี่ยวกับเรา แทนปุ่มขอใบเสนอราคา (ถ้าไม่ใส่ จะสร้างจากข้อมูลติดต่อให้)', list: true, title: 'title', sub: 'platform', fields: [['platform', 'ประเภท', 'select', [['line', 'LINE'], ['facebook', 'Facebook'], ['instagram', 'Instagram'], ['tiktok', 'TikTok'], ['youtube', 'YouTube'], ['x', 'X (Twitter)'], ['phone', 'โทรศัพท์'], ['email', 'อีเมล'], ['website', 'เว็บไซต์/อื่น ๆ']]], ['title', 'ข้อความใต้ไอคอน (เช่น LINE Official)', 'text'], ['url', 'ลิงก์ (https://… หรือ tel:0812345678 หรือ mailto:ชื่อ@อีเมล)', 'text'], ['icon_url', 'รูปโลโก้/ไอคอนของตัวเอง (ไม่บังคับ — ถ้าไม่ใส่ ระบบใช้ไอคอนมาตรฐานของประเภทที่เลือก)', 'image'], ['active', 'แสดงบนเว็บไซต์', 'checkbox']] },
    contact: { label: 'ข้อมูลติดต่อ', desc: 'ที่อยู่ เบอร์ LINE อีเมล เวลาทำการ และแผนที่ ใช้ในหน้าติดต่อและท้ายทุกหน้า', fields: [['address', 'ที่อยู่', 'textarea'], ['phone', 'โทรศัพท์', 'text'], ['line', 'LINE ID', 'text'], ['email', 'อีเมล', 'text'], ['hours', 'เวลาทำการ', 'text'], ['map_embed_url', 'ลิงก์ฝังแผนที่ (Google Maps Embed https://)', 'url']] },
    seo: { label: 'SEO (ชื่อและคำอธิบายบน Google)', desc: 'ข้อความที่แสดงตอนค้นเจอเว็บบน Google และตอนแชร์ลิงก์', fields: [['title', 'ชื่อหน้า (title)', 'text'], ['description', 'คำอธิบาย (description)', 'textarea'], ['keywords', 'คำค้น (keywords)', 'text']] },
    process: { max: 12, label: 'ขั้นตอนการทำงาน', desc: 'ขั้นตอนตั้งแต่สำรวจหน้างานถึงส่งมอบ แสดงในหน้าบริการ (ถ้าลบหมด เว็บจะกลับไปใช้ขั้นตอนตั้งต้น)', list: true, title: 't', sub: 'd', fields: [['t', 'ชื่อขั้นตอน', 'text'], ['d', 'รายละเอียดสั้น ๆ', 'textarea']] },
    stats: { label: 'ตัวเลขสถิติ', desc: 'แสดงใต้แบนเนอร์ ซ้ายคือหัวข้อ ขวาคือตัวเลขพร้อมหน่วย เช่น ประสบการณ์ทำงาน = 25 ปี  /  ทำงานสำเร็จมาแล้ว = 120 โครงการ ใส่เฉพาะตัวเลขจริงที่ยืนยันได้ ถ้าไม่ใส่จะไม่แสดงบนเว็บ', max: 4, list: true, title: 'l', sub: 'n', fields: [['l', 'หัวข้อ (ซ้าย)', 'text', '', 'เช่น ประสบการณ์ทำงาน', 'half'], ['n', 'ตัวเลข + หน่วย (ขวา)', 'text', '', 'เช่น 25 ปี', 'half']] },
    images: { label: 'คลังรูป', desc: 'รูปทั้งหมดที่อัปโหลด พร้อมพื้นที่ที่ใช้และรูปที่ไม่ได้ใช้' },
    messages: { label: 'ข้อความจากลูกค้า', desc: 'ข้อความที่ลูกค้าส่งจากแบบฟอร์มในหน้าติดต่อ' }
  };
  var CMS_PAGES = [
    { id: 'home', label: 'หน้าแรก', file: 'index.html', sections: [
      { key: 'banners', anchor: 'hero' }, { key: 'stats', anchor: 'hero' },
      { key: 'posts', anchor: 'works-anchor' }, { key: 'faq', anchor: 'faq-anchor' }] },
    { id: 'services', label: 'บริการ', file: 'services.html', sections: [{ key: 'services', anchor: 'svc-blocks' }, { key: 'process', anchor: 'steps' }] },
    { id: 'contact', label: 'ติดต่อ', file: 'contact.html', sections: [{ key: 'messages' }, { key: 'contact', anchor: 'info' }] },
    { id: 'about', label: 'เกี่ยวกับเรา', file: 'about.html', sections: [{ key: 'about', anchor: 'about-intro' }, { key: 'timeline', anchor: 'about-timeline-wrap' }] },
    { id: 'global', label: 'ทั้งเว็บไซต์', file: 'index.html', sections: [{ key: 'socials', anchor: 'socials' }, { key: 'seo', seo: true }, { key: 'images' }] }
  ];
  var CMS_SEED_OBJ = { seo: { title: 'บุญรวมการช่าง — ปล่องดูดควันและระบบกรองอากาศ', description: 'รับผลิตและติดตั้งปล่องดูดควัน ระบบกรองอากาศสำหรับเครื่องสเตนเตอร์ ครบวงจร', keywords: 'ปล่องดูดควัน, ระบบกรองอากาศ, สเตนเตอร์, งานสเตนเลส' } };
  var CMS_SEED = {"services":[{"id":"s1","active":true,"title":"ปล่องดูดควัน (Fume Duct)","desc":"ออกแบบ ผลิต และติดตั้งปล่องดูดควันและท่อระบายอากาศสแตนเลสสำหรับเครื่องสเตนเตอร์และไลน์ผลิตในโรงงาน รวมถึงฮูดดูดควันสแตนเลสสำหรับครัวและห้องผลิต ปรับขนาดตามหน้างานของลูกค้า","chips":"สแตนเลส, ปล่องและท่อตามหน้างาน, ฮูดดูดควันสแตนเลส","image_url":"images/svc-duct-factory.webp","image_url2":"images/svc-duct-stenter.webp","image_url3":"images/svc-hood-kitchen.webp","image_url4":"images/svc-hood-stainless.webp"},{"id":"s2","active":true,"title":"ระบบกรองอากาศ (Air Filtration)","desc":"ผลิตตู้กรองอากาศและติดตั้งแผ่นกรองหลายชั้น ทั้งแผ่นกรองคาร์บอนและแผ่นกรองฝุ่น เพื่อดักไอน้ำมัน ควัน และฝุ่นจากเครื่องสเตนเตอร์ ตู้มีช่องเปิดให้ถอดเปลี่ยนแผ่นกรองได้สะดวก","chips":"ตู้กรองตามขนาดหน้างาน, แผ่นกรองคาร์บอน, ถอดเปลี่ยนไส้กรองง่าย","image_url":"images/svc-filter-box.webp","image_url2":"images/svc-filter-open.webp","image_url3":"images/svc-filter-carbon.webp","image_url4":"images/svc-filter-panel.webp"},{"id":"s3","active":true,"title":"ติดตั้งและซ่อมบำรุง","desc":"ติดตั้งระบบท่อดูดควันและท่อลมถึงหน้างาน ทั้งงานเดินท่อ ข้อโค้ง ข้อต่อ และงานหุ้มฉนวน พร้อมตรวจเช็กและซ่อมบำรุงตามรอบ","chips":"ติดตั้งหน้างาน, เดินท่อและข้อต่อ, ตรวจเช็กตามรอบ","image_url":"images/svc-pipe-run.webp","image_url2":"images/svc-pipe-elbow.webp"},{"id":"s4","active":true,"title":"งานผลิตท่อดักท์โลหะ (Custom Duct Fabrication)","desc":"ผลิตท่อดักท์ ข้อโค้ง ข้อต่อ และชิ้นส่วนโลหะตามแบบ ม้วนขึ้นรูปและเชื่อมประกอบสำหรับระบบระบายอากาศในโรงงานอุตสาหกรรม","chips":"ผลิตตามแบบ, ข้อโค้งและข้อต่อ, เชื่อมประกอบ","image_url":"images/svc-pipe-elbow.webp","image_url2":"images/svc-pipe-run.webp","image_url3":"images/svc-ss-fitting.webp"},{"id":"s5","active":true,"title":"งานสเตนเลสแปรรูป","desc":"งานแปรรูปและเชื่อมขึ้นรูปสเตนเลสตามแบบ เช่น กรวย ข้อต่อ ฮูด และโครงสเตนเลส ตามขนาดและการใช้งานที่ลูกค้าต้องการ","chips":"ขึ้นรูปตามแบบ, เชื่อมสเตนเลส, ฮูดและโครง","image_url":"images/svc-ss-funnel.webp","image_url2":"images/svc-ss-fitting.webp","image_url3":"images/svc-hood-kitchen.webp"},{"id":"s6","active":true,"title":"ระบบท่อดูดควันเครื่องสเตนเตอร์","desc":"ออกแบบและติดตั้งระบบท่อดูดควันเหนือเครื่องสเตนเตอร์ในโรงงานสิ่งทอ เดินท่อจากเครื่องขึ้นสู่ปล่องระบายด้านบนอาคาร","chips":"สำหรับเครื่องสเตนเตอร์, เดินท่อขึ้นปล่อง","image_url":"images/svc-duct-stenter.webp","image_url2":"images/svc-duct-factory.webp"}],"posts":[{"id":"p1","active":true,"title":"ปล่องดูดควันเหนือเครื่องสเตนเตอร์","category":"ปล่องดูดควัน","year":"","image_url":"images/svc-duct-factory.webp","body":""},{"id":"p2","active":true,"title":"ตู้กรองอากาศสีเขียวพร้อมช่องเปิดเปลี่ยนไส้กรอง","category":"ระบบกรองอากาศ","year":"","image_url":"images/svc-filter-box.webp","body":""},{"id":"p3","active":true,"title":"ระบบท่อดูดควันหุ้มฉนวนภายในโรงงาน","category":"ติดตั้ง","year":"","image_url":"images/svc-pipe-run.webp","body":""},{"id":"p4","active":true,"title":"ท่อสแตนเลสข้อโค้งขนาดใหญ่","category":"ท่อดูดควัน","year":"","image_url":"images/svc-pipe-elbow.webp","body":""},{"id":"p5","active":true,"title":"ท่อดูดควันเหนือเครื่องสเตนเตอร์","category":"ท่อดูดควัน","year":"","image_url":"images/svc-duct-stenter.webp","body":""},{"id":"p6","active":true,"title":"แผ่นกรองคาร์บอนสำหรับตู้กรองอากาศ","category":"ระบบกรองอากาศ","year":"","image_url":"images/svc-filter-carbon.webp","body":""}],"faq":[{"id":"f1","active":true,"q":"ปล่องดูดควันคืออะไร และใช้กับงานแบบไหน","a":"ปล่องดูดควัน (Fume Duct) คือท่อรวบรวมและระบายควัน ไอน้ำมัน และความร้อนจากเครื่องจักร เช่น เครื่องสเตนเตอร์ในโรงงานสิ่งทอ ไปปล่อยหรือเข้าระบบบำบัด เพื่อให้พื้นที่ทำงานปลอดภัยและลดมลภาวะ"},{"id":"f2","active":true,"q":"ระบบกรองอากาศช่วยอะไรได้บ้าง","a":"ช่วยดักไอน้ำมันและฝุ่นละอองก่อนปล่อยออกสู่ภายนอก ช่วยลดกลิ่นและมลภาวะจากโรงงาน"},{"id":"f3","active":true,"q":"ขอใบเสนอราคาต้องเตรียมข้อมูลอะไร","a":"แจ้งประเภทและรุ่นเครื่องจักร ตำแหน่งโรงงาน ขนาดพื้นที่หรือระยะท่อโดยประมาณ และรูปถ่ายหน้างาน ทางทีมงานจะนัดสำรวจหน้างานเพื่อประเมินและเสนอราคาพร้อมแบบงาน"},{"id":"f4","active":true,"q":"มีบริการซ่อมบำรุงหลังติดตั้งหรือไม่","a":"สอบถามรายละเอียดบริการติดตั้งและการดูแลหลังติดตั้งได้ที่หน้าติดต่อเรา"},{"id":"f5","active":true,"q":"ติดต่อสอบถามหรือขอสำรวจหน้างานได้อย่างไร","a":"กรอกแบบฟอร์มที่หน้าติดต่อเรา ทีมงานจะติดต่อกลับโดยเร็ว"},{"id":"f6","active":true,"q":"งานใช้เวลานานแค่ไหน","a":"ขึ้นอยู่กับขนาดและรูปแบบของงาน ทีมงานจะแจ้งระยะเวลาให้หลังสำรวจหน้างานและเสนอราคา"}],"process":[{"t":"สำรวจหน้างาน","d":"เข้าวัดพื้นที่และประเมินความต้องการ"},{"t":"ออกแบบ & เสนอราคา","d":"ออกแบบและเสนอราคาพร้อมแบบงาน"},{"t":"ผลิต","d":"ผลิตชิ้นงานตามแบบที่โรงงาน"},{"t":"ติดตั้งหน้างาน","d":"ติดตั้งและเชื่อมต่อระบบที่หน้างาน"},{"t":"ตรวจ & ส่งมอบ","d":"ตรวจความเรียบร้อยและส่งมอบงาน"},{"t":"ดูแลหลังการติดตั้ง","d":"บริการสอบถามและดูแลหลังส่งมอบ"}]};
  var CMSD = { page: 'home', sec: '', data: null, msgs: null, imgs: null };
  // แท็บรายการ = array, แท็บฟอร์ม (ติดต่อ/SEO) = object — กันชนิดข้อมูลไม่ตรงทำให้ .slice พัง
  function cmsItems(k) { var v = CMSD.data && CMSD.data[k]; return Array.isArray(v) ? v.slice() : []; }
  function cmsObj(k) { var v = CMSD.data && CMSD.data[k]; return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; }
  function cmsValidate(key, o) {
    if (key !== 'contact') return '';
    if (o.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(o.email)) return 'รูปแบบอีเมลไม่ถูกต้อง';
    if (o.phone && !/^[0-9+\-\s()]{7,20}$/.test(o.phone)) return 'เบอร์โทรควรเป็นตัวเลข (อนุญาต + - ช่องว่าง) ความยาว 7–20 ตัว';
    if (o.map_embed_url && !/^https:\/\//i.test(o.map_embed_url)) return 'ลิงก์แผนที่ต้องขึ้นต้นด้วย https://';
    return '';
  }
  var IMG_TIP = 'ใช้ Google Drive ได้: 1) อัปโหลดรูปขึ้น Drive 2) คลิกขวาที่ไฟล์ > แชร์ > การเข้าถึงทั่วไป เลือก "ทุกคนที่มีลิงก์" (สิทธิ์ ผู้ดู) 3) กด "คัดลอกลิงก์" แล้ววางที่นี่ได้เลย ระบบแปลงให้เอง. ถ้าไม่เปิดเป็นสาธารณะ รูปจะไม่ขึ้นบนเว็บไซต์. แนะนำรูปไม่เกิน 1 MB (กว้าง ~1600px) เพื่อให้เว็บโหลดเร็ว';
  function cmsField(f, v) {
    var k = f[0], t = f[2], id = 'cf-' + k;
    if (t === 'checkbox') return '<div class="field full"><label class="chk"><input type="checkbox" name="' + k + '"' + (v !== false && v !== 'false' ? ' checked' : '') + '> ' + esc(f[1]) + '</label></div>';
    if (t === 'textarea') return '<div class="field full"><label for="' + id + '">' + esc(f[1]) + '</label><textarea id="' + id + '" name="' + k + '" rows="' + (f[5] || 3) + '">' + esc(v) + '</textarea></div>';
    if (t === 'select') return '<div class="field full"><label for="' + id + '">' + esc(f[1]) + '</label><select id="' + id + '" name="' + k + '">' + f[3].map(function (o) { return '<option value="' + o[0] + '"' + (String(v || f[3][0][0]) === o[0] ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select></div>';
    var first = !/^image_url[2-5]$/.test(k);
    if (t === 'image') return '<div class="field full"><label for="' + id + '">' + esc(f[1]) + (first ? ' <span class="tip" tabindex="0" role="img" aria-label="วิธีใช้ลิงก์รูปจาก Google Drive" data-tip="' + esc(IMG_TIP) + '">ⓘ</span>' : '') + '</label><div class="imgrow"><div class="imgcol"><input id="' + id + '" name="' + k + '" type="text" inputmode="url" data-imgprev placeholder="https://drive.google.com/file/d/…/view" value="' + esc(v) + '">' + (first ? '<div class="hint">อัปโหลดรูปจากเครื่อง (หรือลากรูปมาวาง / วางรูปที่คัดลอกในช่องนี้) หรือวางลิงก์ก็ได้ · ชี้ ⓘ เพื่อดูวิธีใช้ลิงก์ Drive' + '</div>' : '') + '<div class="imgbtns"><button type="button" class="btn small primary" data-img-up="' + id + '">อัปโหลดรูป</button><button type="button" class="btn small" data-img-pick="' + id + '">เลือกจากคลังรูป</button><input type="file" accept="image/*" hidden data-img-file="' + id + '"></div></div><div class="prev slot">' + cmsPrev(v) + '</div></div></div>';
    var tip = f[3] ? ' <span class="tip" tabindex="0" role="img" aria-label="คำอธิบาย" data-tip="' + esc(f[3]) + '">ⓘ</span>' : '';
    return '<div class="field' + (f[5] === 'half' ? '' : ' full') + '"><label for="' + id + '">' + esc(f[1]) + tip + '</label><input id="' + id + '" name="' + k + '" type="text" value="' + esc(v) + '"' + (f[4] ? ' placeholder="' + esc(f[4]) + '"' : '') + '></div>';
  }
  // คลังรูปที่เก็บในโฟลเดอร์ website/images ของ repo (เพิ่มไฟล์ใหม่แล้วเพิ่มชื่อที่นี่)
  var WEB_IMAGES = [['svc-duct-factory','ปล่องและท่อในโรงงาน'],['svc-duct-stenter','ท่อดูดควันเหนือเครื่องสเตนเตอร์'],['svc-hood-kitchen','ฮูดดูดควันสแตนเลส (ครัว)'],['svc-hood-stainless','ฮูดดูดควันสแตนเลส'],['svc-filter-box','ตู้กรองอากาศ'],['svc-filter-open','ตู้กรองอากาศ (เปิดช่องเปลี่ยนไส้กรอง)'],['svc-filter-carbon','ตู้กรอง + แผ่นกรองคาร์บอน'],['svc-filter-panel','แผ่นกรองคาร์บอน'],['svc-filter-pleated','แผ่นกรองฝุ่นแบบจีบ'],['svc-pipe-run','แนวท่อหุ้มฉนวนในโรงงาน'],['svc-pipe-elbow','ท่อสแตนเลสข้อโค้งขนาดใหญ่'],['svc-ss-funnel','กรวยสแตนเลสพร้อมข้อต่อ'],['svc-ss-fitting','ข้อต่อสแตนเลส']];
  // ---------- อัปโหลดรูปเว็บไซต์ ----------
  function encodeImg(c, q, cb) { c.toBlob(function (b) { if (b && b.type === 'image/webp') return cb(b); c.toBlob(cb, 'image/jpeg', q); }, 'image/webp', q); }
  function shrinkSiteImage(file) {
    return new Promise(function (resolve, reject) {
      if (!/^image\//.test(file.type)) return reject(new Error('เลือกไฟล์รูปภาพเท่านั้น'));
      if (file.size > 15 * 1048576) return reject(new Error('ไฟล์ใหญ่เกิน 15 MB'));
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(url);
        var tries = [[1600, 0.82], [1600, 0.7], [1280, 0.7], [1024, 0.65]], i = 0;
        (function next() {
          var d = tries[i++], k = Math.min(1, d[0] / Math.max(img.width, img.height)), c = document.createElement('canvas');
          c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
          encodeImg(c, d[1], function (b) {
            if (!b) return reject(new Error('ย่อรูปไม่สำเร็จ'));
            if (b.size > 1.8 * 1048576 && i < tries.length) return next();
            if (b.size > 2 * 1048576) return reject(new Error('รูปใหญ่เกินไปแม้ย่อแล้ว'));
            resolve({ blob: b, name: file.name.replace(/\.[^.]+$/, '') || 'image' });
          });
        })();
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('เปิดรูปนี้ไม่ได้ (รองรับ JPG / PNG / WebP)')); };
      img.src = url;
    });
  }
  function uploadSiteFile(file) {
    return shrinkSiteImage(file).then(function (r) {
      return readB64(r.blob).then(function (b64) { return api('uploadSiteImage', { filename: r.name + (r.blob.type === 'image/webp' ? '.webp' : '.jpg'), mime: r.blob.type, data_base64: b64 }); });
    });
  }
  function imgErr(e) {
    if (/ไม่รู้จักคำสั่ง/.test((e && e.message) || '')) return toast('ฟังก์ชันรูปเว็บไซต์ยังไม่ได้ติดตั้ง — ต้องรัน migration 0005 และ deploy Edge Function ใหม่ที่ Supabase ก่อน', true);
    handleErr(e);
  }
  function uploadIntoField(file, inputId) {
    var inp = document.getElementById(inputId); if (!file || !inp) return;
    toast('กำลังอัปโหลดรูป…');
    uploadSiteFile(file).then(function (r) {
      inp.value = r.url; inp.dispatchEvent(new Event('input', { bubbles: true })); inp.dispatchEvent(new Event('focusout', { bubbles: true }));
      toast('อัปโหลดรูปแล้ว ' + fmtBytes(r.bytes));
    }).catch(imgErr);
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-img-up]'); if (!b) return;
    e.preventDefault(); var f = b.parentNode.querySelector('[data-img-file]'); if (f) f.click();
  });
  document.addEventListener('change', function (e) {
    var el = e.target;
    if (el.matches && el.matches('input[data-img-file]')) { var f = el.files && el.files[0]; el.value = ''; uploadIntoField(f, el.getAttribute('data-img-file')); }
    if (el.id === 'lib-file') {
      var list = Array.prototype.slice.call(el.files || []); el.value = '';
      if (!list.length) return;
      var n = 0; toast('กำลังอัปโหลด ' + list.length + ' รูป…');
      list.reduce(function (p, f) { return p.then(function () { return uploadSiteFile(f).then(function () { n++; }); }); }, Promise.resolve())
        .then(function () { toast('อัปโหลดแล้ว ' + n + ' รูป'); }).catch(function (er) { imgErr(er); }).then(function () { if (S.view === 'cms') go('cms'); });
    }
  });
  document.addEventListener('paste', function (e) {
    var el = e.target; if (!(el && el.matches && el.matches('input[data-imgprev]'))) return;
    var fs = (e.clipboardData && e.clipboardData.files) || [];
    if (fs.length && /^image\//.test(fs[0].type)) { e.preventDefault(); uploadIntoField(fs[0], el.id); }
  });
  document.addEventListener('dragover', function (e) { if (e.target.closest && e.target.closest('.imgrow')) e.preventDefault(); });
  document.addEventListener('drop', function (e) {
    var row = e.target.closest && e.target.closest('.imgrow'); if (!row) return;
    var inp = row.querySelector('input[data-imgprev]'), fs = (e.dataTransfer && e.dataTransfer.files) || [];
    if (inp && fs.length) { e.preventDefault(); uploadIntoField(fs[0], inp.id); }
  });
  // คลังรูป (แท็บ CMS)
  document.addEventListener('click', function (e) {
    var t = e.target.closest && e.target.closest('[data-img-lib-up],[data-img-clean],[data-img-import],[data-img-del],[data-img-copy]');
    if (!t || S.view !== 'cms') return;
    e.preventDefault();
    var im = CMSD.imgs || { items: [] };
    if (t.hasAttribute('data-img-lib-up')) { var f = document.getElementById('lib-file'); if (f) f.click(); return; }
    if (t.hasAttribute('data-img-copy')) { var u = t.getAttribute('data-img-copy'); (navigator.clipboard ? navigator.clipboard.writeText(u) : Promise.reject()).then(function () { toast('คัดลอกลิงก์แล้ว'); }).catch(function () { prompt('คัดลอกลิงก์นี้', u); }); return; }
    if (t.hasAttribute('data-img-import')) {
      var v = (document.getElementById('lib-drive') || {}).value || '';
      if (!v.trim()) return toast('วางลิงก์ Google Drive ก่อน', true);
      toast('กำลังนำเข้า…'); return api('importSiteImage', { url: v.trim() }).then(function () { toast('นำเข้ารูปแล้ว'); go('cms'); }).catch(imgErr);
    }
    if (t.hasAttribute('data-img-del')) {
      if (!confirm('ลบรูปนี้ถาวร? กู้คืนไม่ได้')) return;
      return api('deleteSiteImage', { id: t.getAttribute('data-img-del') }).then(function () { toast('ลบแล้ว'); go('cms'); }).catch(imgErr);
    }
    if (t.hasAttribute('data-img-clean')) {
      var n = im.items.filter(function (x) { return !x.used; }).length;
      if (!confirm('ลบรูปที่ไม่ได้ใช้ทั้งหมด ' + n + ' รูป? กู้คืนไม่ได้ (รูปที่ยังใช้อยู่จะไม่ถูกลบ)')) return;
      return api('cleanupSiteImages', {}).then(function (r) { toast('ลบแล้ว ' + ((r && r.deleted) || 0) + ' รูป'); go('cms'); }).catch(imgErr);
    }
  });
  function pickWebImage(inputId) {
    var base = String((window.APP_CONFIG && window.APP_CONFIG.WEBSITE_URL) || '').replace(/\/$/, '');
    if (!base) { toast('ยังไม่ได้ตั้ง WEBSITE_URL ใน config.js', true); return; }
    var bg = document.createElement('div'); bg.className = 'lightbox';
    bg.innerHTML = '<div class="lb-box gal"><div class="gal-h"><b>เลือกรูปจากคลังของเว็บไซต์</b><button type="button" class="btn small" data-lb-close>ปิด</button></div><div id="gal-up"></div><div class="muted xs" style="margin:6px 0">รูปตั้งต้นของเว็บ</div><div class="gal-g">' + WEB_IMAGES.map(function (w) {
      var u = base + '/images/' + w[0] + '.webp';
      return '<button type="button" class="gal-i" data-gal="' + esc(u) + '"><img src="' + esc(u) + '" alt="' + esc(w[1]) + '" loading="lazy"><span>' + esc(w[1]) + '</span></button>';
    }).join('') + '</div></div>';
    bg.addEventListener('click', function (e) {
      var b = e.target.closest('[data-gal]');
      if (b) {
        var inp = document.getElementById(inputId);
        if (inp) { inp.value = b.getAttribute('data-gal'); inp.dispatchEvent(new Event('input', { bubbles: true })); inp.dispatchEvent(new Event('focusout', { bubbles: true })); }
        bg.remove(); return;
      }
      if (e.target === bg || e.target.hasAttribute('data-lb-close')) bg.remove();
    });
    document.body.appendChild(bg);
    api('listSiteImages').then(function (d) {
      var box = document.getElementById('gal-up'); if (!box || !d || !d.items || !d.items.length) return;
      box.innerHTML = '<div class="muted xs" style="margin:6px 0">รูปที่อัปโหลดไว้</div><div class="gal-g">' + d.items.map(function (x) {
        return '<button type="button" class="gal-i" data-gal="' + esc(x.url) + '"><img src="' + esc(x.url) + '" alt="' + esc(x.name) + '" loading="lazy"><span>' + esc(x.name || 'รูปที่อัปโหลด') + '</span></button>';
      }).join('') + '</div>';
    }).catch(function () { /* ยังไม่ได้ติดตั้งฟังก์ชันรูป — แสดงเฉพาะรูปตั้งต้น */ });
  }
  document.addEventListener('click', function (e) { var b = e.target.closest && e.target.closest('[data-img-pick]'); if (b) { e.preventDefault(); pickWebImage(b.getAttribute('data-img-pick')); } });
  function cmsRead(form, def) {
    var o = {};
    def.fields.forEach(function (f) { var el = form.elements[f[0]]; o[f[0]] = f[2] === 'checkbox' ? el.checked : el.value.trim(); });
    return o;
  }
  function cmsSave(key, value) {
    return api('saveSiteContent', { key: key, value: value }).then(function () { if (!CMSD.data) CMSD.data = {}; CMSD.data[key] = value; toast('บันทึกแล้ว'); });
  }
  function secId(sec, n) { return sec.key || ('link' + n); }
  function secTitle(sec) { return sec.key ? CMS_TABS[sec.key].label : sec.title; }
  function curSec() {
    var pg = cmsPage(), r = null;
    pg.sections.forEach(function (x, n) { if (!r && secId(x, n) === CMSD.sec) r = { sec: x, n: n }; });
    return r || { sec: pg.sections[0], n: 0 };
  }
  function cmsNavHtml() {
    return CMS_PAGES.map(function (p) { return '<button type="button" data-cms-page="' + p.id + '">' + esc(p.label) + '</button>'; }).join('');
  }
  function cmsPage() { return CMS_PAGES.filter(function (p) { return p.id === CMSD.page; })[0] || CMS_PAGES[0]; }
  function cmsPageSeg() {
    var pg = cmsPage(), cs = curSec();
    return '<div class="cms-pages-m"><div class="seg cms-tabs">' + CMS_PAGES.map(function (p) { return '<button type="button" data-cms-page="' + p.id + '" class="' + (CMSD.page === p.id ? 'on' : '') + '">' + p.label + '</button>'; }).join('') + '</div></div>';
  }
  function cmsSecTabs() {
    var pg = cmsPage(), cs = curSec();
    return '<div class="sec-tabs" role="tablist">' + pg.sections.map(function (x, n) {
      return '<button type="button" role="tab" data-cms-page="' + pg.id + '" data-cms-sec="' + esc(secId(x, n)) + '" class="' + (secId(x, n) === secId(cs.sec, cs.n) ? 'on' : '') + '">' + esc(secTitle(x)) + '</button>';
    }).join('') + '</div>';
  }
  function syncCmsNav() {
    var sub = document.getElementById('nav-sub-cms'); if (!sub) return;
    sub.classList.toggle('open', S.view === 'cms' && !S.cmsFold);
    var nb = document.querySelector('[data-nav=cms]'); if (nb) nb.classList.toggle('fold', !!S.cmsFold || S.view !== 'cms');
    Array.prototype.forEach.call(sub.querySelectorAll('[data-cms-page]'), function (b) { b.classList.toggle('on', b.getAttribute('data-cms-page') === CMSD.page); });
  }
  function viewCms() {
    var cs = curSec(), keys = [cs.sec.key];
    var jobs = [api('getSiteContentAdmin')];
    jobs.push(keys.indexOf('messages') >= 0 ? api('listContactMessages') : Promise.resolve(null));
    jobs.push(keys.indexOf('images') >= 0 ? api('listSiteImages').catch(function (e) { if (/unknown|ไม่รู้จัก|action|function|bucket|relation|site_images/i.test((e && e.message) || '')) return { unavailable: true, msg: (e && e.message) || '' }; throw e; }) : Promise.resolve(null));
    syncCmsNav();
    return Promise.all(jobs).then(function (r) {
      CMSD.data = (r[0] && typeof r[0] === 'object') ? r[0] : {};
      if (r[1]) CMSD.msgs = Array.isArray(r[1]) ? r[1] : [];
      if (r[2]) CMSD.imgs = r[2];
      paintCms();
    }).catch(function (e) {
      if (/unknown|ไม่รู้จัก|action/i.test(e && e.message || '')) { main().innerHTML = '<div class="card">' + backendHint('เว็บไซต์ (CMS)').replace('backend/ProjectExt.gs', 'backend/WebsiteExt.gs') + '</div>'; return; }
      main().innerHTML = cmsPageSeg() + '<div id="cms-body"></div>';
      cmsFail(e);
    });
  }
  function cmsFail(e) {
    var el = document.getElementById('cms-body');
    if (el) el.innerHTML = '<div class="card"><div class="empty">โหลดหน้านี้ไม่สำเร็จ<div class="muted xs" style="margin-top:6px">' + esc((e && e.message) || '') + '</div><button class="btn small" style="margin-top:10px" data-cms-page="' + esc(CMSD.page) + '">ลองใหม่</button></div></div>';
    handleErr(e);
  }
  function onOf(x) { return x && x.active !== false && x.active !== 'false'; }
  function secHead(key, sec, extra) {
    var def = CMS_TABS[key] || { label: sec.title, desc: sec.desc };
    return '<div class="between top sec-h"><div><h3>' + esc(def.label || sec.title) + '</h3><p class="muted sm">' + esc(def.desc || sec.desc || '') + '</p></div><div class="sec-act">' + (sec.anchor || sec.seo ? '<button type="button" class="btn small" data-cms-prev="' + esc(key) + '">👁 ดูตัวอย่าง</button>' : '') + (extra || '') + '</div></div>';
  }
  function cmsAddBtns(key) {
    var def = CMS_TABS[key], n = cmsItems(key).length, full = def.max && n >= def.max, seed = CMS_SEED[key], miss = 0;
    if (seed) { var have = cmsItems(key).map(function (x) { return String(x.title || x.q || x.t); }); miss = seed.filter(function (x) { return have.indexOf(String(x.title || x.q || x.t)) < 0; }).length; }
    return (def.max ? '<span class="muted sm" style="align-self:center">' + n + ' / ' + def.max + '</span>' : '') +
      (seed && miss && !full ? '<button type="button" class="btn small" data-cms-seed="' + esc(key) + '">เติมรายการตัวอย่าง</button>' : '') +
      '<button type="button" class="btn small primary" data-cms-add="' + esc(key) + '"' + (full ? ' disabled title="ครบจำนวนสูงสุดของส่วนนี้แล้ว"' : '') + '>+ เพิ่ม</button>';
  }
  function secBody(key) {
    var def = CMS_TABS[key];
    if (key === 'messages') {
      var ms = CMSD.msgs || [], mp = pgGet('msgs', ms.length, 10), msAll = ms;
      ms = ms.slice(mp.from, mp.to);
      return ms.length ? '<div class="table-wrap"><table class="dt"><thead><tr><th>เวลา</th><th>ผู้ติดต่อ</th><th>งานที่สนใจ</th><th>ข้อความ</th><th></th></tr></thead><tbody>' + ms.map(function (m) {
        return '<tr><td class="nowrap muted">' + esc(String(m.created_at).replace('T', ' ').slice(0, 16)) + '</td><td><b>' + esc(m.name) + '</b><div class="muted xs">' + esc(m.phone) + (m.company ? ' · ' + esc(m.company) : '') + '</div></td><td>' + esc(m.type) + '</td><td style="max-width:360px;word-break:break-word">' + esc(m.message) + '</td>' +
          '<td><button class="btn small" data-cms-msg="' + esc(m.id) + '" data-st="' + (m.status === 'done' ? 'new' : 'done') + '">' + (m.status === 'done' ? '✓ ติดต่อแล้ว' : 'ทำเครื่องหมายว่าติดต่อแล้ว') + '</button></td></tr>';
      }).join('') + '</tbody></table></div>' + pgHtml('msgs', msAll.length, 10) : '<div class="empty">ยังไม่มีข้อความ</div>';
    }
    if (key === 'images' && CMSD.imgs && CMSD.imgs.unavailable) {
      return '<div style="padding:0 16px 16px"><div class="notice" style="margin-bottom:12px"><b>ฟังก์ชันอัปโหลดรูปยังไม่ได้ติดตั้งบน Supabase</b><div class="sm" style="margin-top:6px">ต้องทำ 2 ขั้นตอน (ครั้งเดียวต่อ dev/prod): 1) SQL Editor → วางเนื้อหาไฟล์ <code>supabase/migrations/0005_site_images.sql</code> แล้วกด Run 2) Edge Functions → api → วางโค้ด <code>supabase/functions/api/index.ts</code> แล้ว Deploy จากนั้นรีเฟรชหน้านี้ ระหว่างนี้ยังเลือกรูปตั้งต้นของเว็บด้านล่างไปใช้ได้</div><div class="muted xs" style="margin-top:6px">' + esc(CMSD.imgs.msg || '') + '</div></div>' +
        '<div class="muted sm" style="margin-bottom:8px">รูปตั้งต้นของเว็บ (' + WEB_IMAGES.length + ' รูป)</div><div class="gal-g">' + WEB_IMAGES.map(function (w) {
          var u = String((window.APP_CONFIG && window.APP_CONFIG.WEBSITE_URL) || '').replace(/\/$/, '') + '/images/' + w[0] + '.webp';
          return '<div class="gal-i card" style="cursor:default"><img src="' + esc(u) + '" alt="' + esc(w[1]) + '" loading="lazy" data-zoom="' + esc(u) + '"><span>' + esc(w[1]) + '</span><span><button class="btn small" data-img-copy="images/' + esc(w[0]) + '.webp">คัดลอกลิงก์</button></span></div>';
        }).join('') + '</div></div>';
    }
    if (key === 'images') {
      var im = CMSD.imgs || { items: [], total_bytes: 0, quota_bytes: 1 }, pct = Math.min(100, Math.round(im.total_bytes / im.quota_bytes * 100)), unusedN = im.items.filter(function (x) { return !x.used; }).length;
      return '<div style="padding:0 16px 16px"><div class="between" style="flex-wrap:wrap;gap:10px"><div class="muted sm">' + fmtBytes(im.total_bytes) + ' จาก ' + fmtBytes(im.quota_bytes) + ' (' + pct + '%) · ' + im.items.length + ' รูป · ไม่ได้ใช้ ' + unusedN + ' รูป</div>' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn small primary" data-img-lib-up>+ อัปโหลดรูป</button>' + (unusedN ? '<button class="btn small" data-img-clean>ล้างรูปที่ไม่ได้ใช้ (' + unusedN + ')</button>' : '') + '</div></div>' +
        '<div class="quota-bar"><i style="width:' + pct + '%" class="' + (pct >= 80 ? 'hot' : '') + '"></i></div>' +
        '<div class="hint">ย่อรูปให้อัตโนมัติ (WebP ≤1600px) · เมื่อพื้นที่เกิน 80% ระบบลบรูปที่ไม่ได้ใช้และเก่ากว่า 30 วันให้เอง รูปที่ยังใช้อยู่จะไม่ถูกลบ</div>' +
        '<div class="imgrow" style="margin-top:12px;grid-template-columns:minmax(0,1fr) auto"><input id="lib-drive" type="text" inputmode="url" placeholder="นำเข้าจากลิงก์ Google Drive: https://drive.google.com/file/d/…/view"><button class="btn small" data-img-import>นำเข้า</button></div>' +
        '<input type="file" id="lib-file" accept="image/*" multiple hidden>' +
        (im.items.length ? '<div class="gal-g" style="margin-top:14px">' + im.items.map(function (x) {
          return '<div class="gal-i card" style="cursor:default"><img src="' + esc(x.url) + '" alt="' + esc(x.name) + '" loading="lazy" data-zoom="' + esc(x.url) + '"><span><b class="badge ' + (x.used ? 'b-done' : 'b-wait') + '">' + (x.used ? 'ใช้อยู่' : 'ไม่ได้ใช้') + '</b> ' + fmtBytes(x.bytes) + '<br>' + esc(x.name || '') + '</span>' +
            '<span style="display:flex;gap:6px"><button class="btn small" data-img-copy="' + esc(x.url) + '">คัดลอกลิงก์</button><button class="btn small danger" data-img-del="' + esc(x.id) + '"' + (x.used ? ' disabled title="ยังใช้อยู่ ลบไม่ได้"' : '') + '>ลบ</button></span></div>';
        }).join('') + '</div>' : '<div class="empty" style="margin-top:14px">ยังไม่มีรูปที่อัปโหลด กด "+ อัปโหลดรูป"</div>') + '</div>';
    }
    if (def.list) {
      var items = cmsItems(key), shown = items.filter(onOf).length, CP = 8, cg = pgGet('cms_' + key, items.length, CP);
      return (def.per ? '<div class="hint" style="padding:0 16px 8px;margin:0">หน้าเว็บแสดงหน้าละ ' + def.per + ' รายการ และมีปุ่มเปลี่ยนหน้าให้อัตโนมัติเมื่อมีรายการที่ “แสดง” มากกว่านี้</div>' : '') + '<div class="muted sm" style="padding:0 16px 6px">' + items.length + ' รายการ' + (items.length ? ' · แสดง ' + shown + ' · ซ่อน ' + (items.length - shown) : ' — ยังไม่มีรายการ เว็บไซต์จะแสดงเนื้อหาตั้งต้น (ถ้ามี)') + '</div>' +
        (items.length ? '<div class="table-wrap"><table class="dt"><tbody>' + items.slice(cg.from, cg.to).map(function (it, i0) {
          var i = i0 + cg.from, on = onOf(it);
          return '<tr><td><div class="li">' + cmsThumb(it) + '<div class="li-t"><b>' + esc(String((it && it[def.title]) || '(ไม่มีชื่อ)').split('\n')[0]) + '</b><div class="muted xs">' + esc((it && it[def.sub]) || '').slice(0, 90) + '</div></div></div></td><td><button type="button" class="badge ' + (on ? 'b-done' : 'b-wait') + '" data-cms-toggle="' + i + '" title="กดเพื่อ' + (on ? 'ซ่อน' : 'แสดง') + '">' + (on ? 'แสดง' : 'ซ่อน') + '</button></td>' +
            '<td class="right nowrap"><button class="icon-btn" aria-label="เลื่อนขึ้น" data-cms-up="' + i + '"' + (i === 0 ? ' disabled' : '') + '>↑</button><button class="icon-btn" aria-label="เลื่อนลง" data-cms-down="' + i + '"' + (i === items.length - 1 ? ' disabled' : '') + '>↓</button><button class="icon-btn" aria-label="แก้ไข" data-cms-edit="' + i + '">✎</button><button class="icon-btn danger" aria-label="ลบ" data-cms-del="' + i + '">🗑</button></td></tr>';
        }).join('') + '</tbody></table></div>' + pgHtml('cms_' + key, items.length, CP) : '');
    }
    var obj = cmsObj(key), pre = '';
    if (CMS_SEED_OBJ[key] && !Object.keys(obj).some(function (k) { return String(obj[k] || '').trim(); })) {
      obj = CMS_SEED_OBJ[key]; pre = '<div class="notice" style="margin:0 0 12px">ยังไม่เคยบันทึก — ใส่ข้อความตั้งต้นให้ในฟอร์มแล้ว ปรับแก้ตามต้องการ แล้วกด "บันทึก" เพื่อใช้งานจริง</div>';
    }
    return '<form id="cms-form-' + key + '" data-cms-form="' + key + '" style="padding:0 16px 16px">' + pre + '<div class="form-grid">' + def.fields.map(function (f) { return cmsField(f, obj[f[0]]); }).join('') + '</div><div class="modal-foot"><button type="submit" class="btn primary">บันทึก</button></div></form>';
  }
  function paintCms() {
    var pg = cmsPage(), cs = curSec(), sec = cs.sec, n = cs.n, key = sec.key, def = key ? CMS_TABS[key] : null;
    var html = cmsPageSeg() + '<div class="between pg-h"><div><div class="crumb">แต่ละแท็บคือหนึ่งส่วนบนหน้าเว็บ</div><h2 class="pg-t">หน้า' + esc(pg.label) + '</h2></div>' + (pg.file ? '<button type="button" class="btn" data-cms-prev-page>👁 ดูตัวอย่างทั้งหน้า' + esc(pg.label) + '</button>' : '') + '</div>' + cmsSecTabs();
    html += '<section class="card sec-card" id="sec-' + esc(secId(sec, n)) + '">';
    if (sec.link) {
      html += secHead(null, sec) + '<div style="padding:0 16px 16px"><button type="button" class="btn small" data-cms-goto="' + esc(sec.link) + '" data-cms-gsec="' + esc(sec.lsec) + '">ไปแก้ไข →</button></div>';
    } else {
      html += secHead(key, sec, def && def.list ? cmsAddBtns(key) : '') + '<div data-sec="' + esc(key) + '">' + secBody(key) + '</div>';
    }
    html += '</section>';
    main().innerHTML = html;
    Array.prototype.forEach.call(document.querySelectorAll('form[data-cms-form]'), function (form) {
      var k = form.getAttribute('data-cms-form'), d = CMS_TABS[k];
      fvEnhance(form); form.addEventListener('submit', function (e) { e.preventDefault(); if (!fvCheck(form)) return; var o = cmsRead(form, d), er = cmsValidate(k, o); if (er) { var bad = { 'อีเมล': 'email', 'เบอร์โทร': 'phone', 'ลิงก์แผนที่': 'map_embed_url' }, hit = Object.keys(bad).filter(function (w) { return er.indexOf(w) >= 0; })[0], el = hit && form.querySelector('[name=' + bad[hit] + ']'); if (el) { fvSet(el, er); el.focus(); return; } return toast(er, true); } cmsSave(k, o).catch(handleErr); });
      if (k === 'about' || k === 'contact' || k === 'seo') {
        var foot = form.querySelector('.modal-foot');
        if (foot) foot.insertAdjacentHTML('afterbegin', '<button type="button" class="btn" data-cms-prev="' + k + '">👁 ดูตัวอย่างตามที่กรอก</button>');
      }
    });
    syncCmsNav();
  }
  function cmsEdit(key, idx) {
    var mx = CMS_TABS[key].max;
    if (idx < 0 && mx && cmsItems(key).length >= mx) return toast('เพิ่มได้สูงสุด ' + mx + ' รายการในส่วนนี้ ลบรายการเดิมก่อนจึงจะเพิ่มได้', true);
    var def = CMS_TABS[key], items = cmsItems(key), it = idx >= 0 ? (items[idx] || {}) : { active: true };
    var m = modal(idx >= 0 ? 'แก้ไข: ' + def.label : 'เพิ่ม: ' + def.label, '<div class="form-grid">' + def.fields.map(function (f) { var h = cmsField(f, it[f[0]]); return f[0] === def.title ? h.replace('type="text"', 'type="text" required') : h; }).join('') + '</div><div class="pv-line"><button type="button" class="btn small" data-cms-draft>👁 ดูตัวอย่างตามที่กรอก</button></div>', function (form) {
      var o = cmsRead(form, def);
      if (key === 'socials' && !/^(https:\/\/|http:\/\/|tel:|mailto:)/i.test(o.url || '')) { fvSet(form.querySelector('[name=url]'), 'ลิงก์ต้องขึ้นต้นด้วย https:// , tel: หรือ mailto:', true); return false; }
      o.id = it.id || ('i' + Date.now().toString(36));
      if (idx >= 0) items[idx] = Object.assign({}, it, o); else items.push(o);
      return cmsSave(key, items).then(paintCms);
    });
    m.el.setAttribute('data-edit-key', key); m.el.setAttribute('data-edit-idx', String(idx));
    cmsImgSlots(m.el);
  }
  // ช่องรูปเพิ่มเติม: เริ่มจากรูปที่ 1 แล้วกด "+ เพิ่มรูปที่ N" ทีละรูป จนถึงจำนวนสูงสุด
  function cmsImgSlots(root) {
    var ex = Array.prototype.filter.call(root.querySelectorAll('input[name^="image_url"]'), function (i) { return /^image_url[2-5]$/.test(i.name); }).map(function (i) { return i.closest('.field'); });
    if (!ex.length) return;
    var total = ex.length + 1, bar = document.createElement('div');
    bar.className = 'img-add'; ex[ex.length - 1].after(bar);
    ex.forEach(function (f) {
      if (!f.querySelector('input').value.trim()) f.style.display = 'none';
      f.querySelector('label').insertAdjacentHTML('beforeend', ' <button type="button" class="btn small img-rm">✕ เอาออก</button>');
    });
    function upd() {
      var used = ex.filter(function (f) { return f.style.display !== 'none'; }).length + 1, nx = ex.filter(function (f) { return f.style.display === 'none'; })[0];
      bar.innerHTML = (nx ? '<button type="button" class="btn primary img-more">+ เพิ่มรูปที่ ' + (ex.indexOf(nx) + 2) + '</button>' : '<button type="button" class="btn" disabled>ครบ ' + total + ' รูปแล้ว</button>') +
        '<span class="muted sm">ใช้อยู่ ' + used + ' / ' + total + ' รูป · เพิ่มได้สูงสุด ' + total + ' รูป</span>';
    }
    bar.addEventListener('click', function (e) {
      if (!e.target.closest('.img-more')) return;
      var nx = ex.filter(function (f) { return f.style.display === 'none'; })[0];
      if (nx) { nx.style.display = ''; nx.querySelector('input').focus(); upd(); }
    });
    ex.forEach(function (f) {
      f.querySelector('.img-rm').addEventListener('click', function () {
        var inp = f.querySelector('input'); inp.value = ''; inp.dispatchEvent(new Event('input', { bubbles: true })); f.style.display = 'none'; upd();
      });
    });
    upd();
  }
  function cmsSection(key) { var out = null; CMS_PAGES.forEach(function (p) { p.sections.forEach(function (x) { if (x.key === key && !out) out = { page: p, sec: x }; }); }); return out; }
  // ---------- ดูตัวอย่าง: ฝังหน้าเว็บจริง (โหมด preview) แล้วส่งข้อมูลที่ยังไม่บันทึกเข้าไปวาด ----------
  function openPreview(file, anchor, draft) {
    var base = String((window.APP_CONFIG && window.APP_CONFIG.WEBSITE_URL) || '').replace(/\/$/, '');
    if (!base) return toast('ยังไม่ได้ตั้ง WEBSITE_URL ใน config.js', true);
    var origin = new URL(base).origin, data = Object.assign({}, CMSD.data || {}, draft || {});
    var bg = document.createElement('div'); bg.className = 'lightbox pv';
    bg.innerHTML = '<div class="pv-box"><div class="pv-bar"><b>ตัวอย่างหน้าเว็บ <span class="muted xs">(ยังไม่เผยแพร่จนกว่าจะกดบันทึก)</span></b><div style="display:flex;gap:6px"><button type="button" class="btn small on" data-pv-w="100%">คอม</button><button type="button" class="btn small" data-pv-w="390px">มือถือ</button><button type="button" class="btn small" data-lb-close>ปิด</button></div></div>' +
      '<div class="pv-stage"><iframe class="pv-frame" title="ตัวอย่างหน้าเว็บ" src="' + esc(base + '/' + file + '?preview=1') + '"></iframe></div></div>';
    var fr = bg.querySelector('iframe');
    function send() { try { fr.contentWindow.postMessage({ type: 'bk-preview', data: data, anchor: anchor || '' }, origin); } catch (x) { /* ignore */ } }
    function onMsg(e) { if (e.source === fr.contentWindow && e.data && e.data.type === 'bk-ready') send(); }
    window.addEventListener('message', onMsg);
    fr.addEventListener('load', function () { setTimeout(send, 150); });
    bg.addEventListener('click', function (e) {
      var w = e.target.closest && e.target.closest('[data-pv-w]');
      if (w) { fr.style.width = w.getAttribute('data-pv-w'); Array.prototype.forEach.call(bg.querySelectorAll('[data-pv-w]'), function (b) { b.classList.toggle('on', b === w); }); return; }
      if (e.target === bg || (e.target.hasAttribute && e.target.hasAttribute('data-lb-close'))) { window.removeEventListener('message', onMsg); bg.remove(); }
    });
    document.body.appendChild(bg);
  }
  function seoPreview(o) {
    var t = (o.title || '').trim() || '(ยังไม่ได้ใส่ชื่อหน้า)', d = (o.description || '').trim() || '(ยังไม่ได้ใส่คำอธิบาย)';
    var base = String((window.APP_CONFIG && window.APP_CONFIG.WEBSITE_URL) || 'https://boonruam-web.pages.dev').replace(/\/$/, '');
    modal('ตัวอย่างผลค้นหาบน Google', '<div class="serp"><div class="serp-u">' + esc(base) + '</div><div class="serp-t">' + esc(t.slice(0, 60)) + '</div><div class="serp-d">' + esc(d.slice(0, 160)) + '</div></div>' +
      '<p class="muted xs" style="margin-top:10px">Google แสดงชื่อได้ประมาณ 60 ตัวอักษร และคำอธิบายประมาณ 160 ตัวอักษร (ตอนนี้ ' + t.length + ' / ' + d.length + ')</p>', null);
  }
  function draftFor(key) {
    var def = CMS_TABS[key], form = document.getElementById('cms-form-' + key);
    if (form && !def.list) return cmsRead(form, def);
    return null;
  }
  document.addEventListener('click', function (e) {
    var t = e.target.closest('[data-cms-page],[data-cms-add],[data-cms-edit],[data-cms-del],[data-cms-up],[data-cms-down],[data-cms-toggle],[data-cms-msg],[data-cms-prev],[data-cms-prev-page],[data-cms-draft],[data-cms-goto],[data-cms-seed]');
    if (!t) return;
    if (t.hasAttribute('data-cms-page')) { e.preventDefault(); CMSD.page = t.getAttribute('data-cms-page'); CMSD.sec = t.getAttribute('data-cms-sec') || ''; return go('cms'); }
    if (S.view !== 'cms') return;
    var sec = t.closest('[data-sec]'), key = sec ? sec.getAttribute('data-sec') : null, items = key ? cmsItems(key) : [];
    if (t.hasAttribute('data-cms-goto')) { CMSD.page = t.getAttribute('data-cms-goto'); CMSD.sec = t.getAttribute('data-cms-gsec') || ''; return go('cms'); }
    if (t.hasAttribute('data-cms-seed')) {
      var sk = t.getAttribute('data-cms-seed'), cur = cmsItems(sk), mxs = CMS_TABS[sk].max || 99;
      var have = cur.map(function (x) { return String(x.title || x.q || x.t); });
      var add = CMS_SEED[sk].filter(function (x) { return have.indexOf(String(x.title || x.q || x.t)) < 0; }).slice(0, Math.max(0, mxs - cur.length));
      if (!add.length) return toast('ครบแล้ว', true);
      if (!confirm('เติมรายการตัวอย่างอีก ' + add.length + ' รายการ (เป็นข้อความทั่วไป ไม่มีตัวเลข/ชื่อลูกค้า) แล้วค่อยแก้ไขภายหลังได้?')) return;
      return cmsSave(sk, cur.concat(add.map(function (x) { return Object.assign({}, x, { id: x.id + '_' + Date.now().toString(36) }); }))).then(paintCms).catch(handleErr);
    }
    if (t.hasAttribute('data-cms-add')) return cmsEdit(t.getAttribute('data-cms-add'), -1);
    if (t.hasAttribute('data-cms-edit')) return cmsEdit(key, Number(t.getAttribute('data-cms-edit')));
    if (t.hasAttribute('data-cms-del')) {
      if (!confirm('ลบรายการนี้ออกจากเว็บไซต์?')) return;
      items.splice(Number(t.getAttribute('data-cms-del')), 1);
      return cmsSave(key, items).then(paintCms).catch(handleErr);
    }
    if (t.hasAttribute('data-cms-up') || t.hasAttribute('data-cms-down')) {
      var up = t.hasAttribute('data-cms-up'), i = Number(t.getAttribute(up ? 'data-cms-up' : 'data-cms-down')), k = up ? i - 1 : i + 1;
      if (k < 0 || k >= items.length) return;
      var tmp = items[k]; items[k] = items[i]; items[i] = tmp;
      return cmsSave(key, items).then(paintCms).catch(handleErr);
    }
    if (t.hasAttribute('data-cms-toggle')) {
      var ti = Number(t.getAttribute('data-cms-toggle')); if (!items[ti]) return;
      items[ti] = Object.assign({}, items[ti], { active: !onOf(items[ti]) });
      return cmsSave(key, items).then(paintCms).catch(handleErr);
    }
    if (t.hasAttribute('data-cms-msg')) return api('setContactStatus', { id: t.getAttribute('data-cms-msg'), status: t.getAttribute('data-st') }).then(function () { go('cms'); }).catch(handleErr);
    if (t.hasAttribute('data-cms-prev-page')) { var pg = cmsPage(); return openPreview(pg.file, '', null); }
    if (t.hasAttribute('data-cms-prev')) {
      var k2 = t.getAttribute('data-cms-prev'), info = cmsSection(k2), d = draftFor(k2);
      if (CMS_TABS[k2] && k2 === 'seo') return seoPreview(d || cmsObj('seo'));
      var draft = {}; if (d) draft[k2] = d;
      var file = (info && info.sec.file) || (info && info.page.file) || 'index.html';
      return openPreview(file, info && info.sec.anchor, draft);
    }
    if (t.hasAttribute('data-cms-draft')) {
      var bg = t.closest('.modal-bg'), form = bg && bg.querySelector('#m-form'), ek = bg && bg.getAttribute('data-edit-key'), ei = Number(bg && bg.getAttribute('data-edit-idx'));
      if (!form || !ek) return;
      var edef = CMS_TABS[ek], list = cmsItems(ek), cur = cmsRead(form, edef), base = ei >= 0 ? (list[ei] || {}) : {};
      var merged = Object.assign({ id: 'preview' }, base, cur);
      if (ei >= 0) list[ei] = merged; else list.push(merged);
      var inf = cmsSection(ek), dr = {}; dr[ek] = list;
      return openPreview((inf && inf.sec.file) || (inf && inf.page.file) || 'index.html', inf && inf.sec.anchor, dr);
    }
  });

  // ---------- เหตุการณ์ (delegation) ----------
  document.addEventListener('click', function (e) {
    var cf = e.target.closest('[data-cms-fold]');
    if (cf) { e.stopPropagation(); if (S.view !== 'cms') { S.cmsFold = false; return go('cms'); } S.cmsFold = !S.cmsFold; return syncCmsNav(); }
    var t = e.target.closest('[data-nav],[data-nav-go],[data-tx-page],[data-pg],#btn-logout,[data-group],[data-edit-tx],[data-del-tx],[data-proj-detail],[data-edit-proj],#btn-add-tx,#btn-add-proj');
    if (!t) return;
    if (t.hasAttribute('data-pg')) { var pa = t.getAttribute('data-pg').split('|'); PG[pa[0]] = Math.max(1, Number(pa[1]) || 1); var fn = PG_RE[pa[0]] || (pa[0].indexOf('cms_') === 0 || pa[0] === 'msgs' ? paintCms : null); if (fn) { fn(); window.scrollTo(0, 0); } return; }
    if (t.hasAttribute('data-tx-page')) { S.txPage = Math.max(1, Number(t.getAttribute('data-tx-page')) || 1); return loadTxList().catch(handleErr); }
    if (t.id === 'btn-logout') { setSession(''); try { liff.logout(); } catch (x) {} return location.reload(); }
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
    if (el.hasAttribute('data-f')) { S.txPage = 1; S.txFilter[el.getAttribute('data-f')] = el.value; if (el.getAttribute('data-f') !== 'q') loadTxList().catch(handleErr); return; }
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
      S.txFilter.q = e.target.value; S.txPage = 1;
      clearTimeout(qTimer);
      qTimer = setTimeout(function () { loadTxList().catch(handleErr); }, 400);
    }
  });

  boot();
})();
