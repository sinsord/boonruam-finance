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
    txFilter: { type: '', category: '', project_id: '', from: '', to: '', q: '' }, txPage: 1,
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
  // full=true → ตราวงรีเต็มใบ (หน้าล็อกอิน) / false → ตราเฟืองย่อ (เมนูข้าง)
  function logoSvg(size, full) {
    if (full) {
      return '<svg class="logo-full" width="' + size + '" height="' + size + '" viewBox="0 0 200 200" role="img" aria-label="ตราบริษัท บุญรวมการช่าง จำกัด">' +
        '<defs><path id="topArc" d="M 24 100 A 76 76 0 0 1 176 100"/><path id="botArc" d="M 176 100 A 76 76 0 0 1 24 100"/></defs>' +
        '<circle cx="100" cy="100" r="96" fill="none" stroke="#fff" stroke-width="2.5"/><circle cx="100" cy="100" r="90" fill="none" stroke="#fff"/>' +
        '<circle cx="100" cy="100" r="56" fill="none" stroke="#fff" stroke-width="1.5"/><circle cx="19" cy="100" r="2.4" fill="#fff"/><circle cx="181" cy="100" r="2.4" fill="#fff"/>' +
        '<text fill="#fff" font-family="Prompt,sans-serif" font-size="13.5" font-weight="600" letter-spacing=".5"><textPath href="#topArc" startOffset="50%" text-anchor="middle">บริษัท บุญรวมการช่าง จำกัด</textPath></text>' +
        '<text fill="#fff" font-family="Prompt,sans-serif" font-size="9" font-weight="500" letter-spacing="1.5"><textPath href="#botArc" startOffset="50%" text-anchor="middle">BOONRUAM KRANCHANG CO.,LTD.</textPath></text>' +
        '<g fill="#fff" aria-hidden="true">' + gearTeeth(12, 49, 9, 13, 100) + '</g>' +
        '<circle cx="100" cy="100" r="40" fill="#fff"/><text x="100" y="101" fill="#1E3A5F" font-family="Prompt,sans-serif" font-size="46" font-weight="700" text-anchor="middle" dominant-baseline="central">R</text></svg>';
    }
    return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 100 100" role="img" aria-label="บุญรวมการช่าง">' +
      '<g fill="#fff">' + gearTeeth(8, 11, 8, 12, 50) + '</g><circle cx="50" cy="50" r="27" fill="#fff"/>' +
      '<text x="50" y="51" fill="#152A46" font-family="Prompt,sans-serif" font-size="30" font-weight="700" text-anchor="middle" dominant-baseline="central">R</text></svg>';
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
      { id: 'dashboard', label: 'ภาพรวม' },
      { id: 'tx', label: 'รายการรับ-จ่าย', short: 'รายการ' },
      { id: 'projects', label: 'จัดการโครงการ', short: 'โครงการ' }
    ];
    if (r === 'owner' || r === 'accountant') {
      m.push({ id: 'cms', label: 'เว็บไซต์ (CMS)', short: 'เว็บไซต์' });
      m.push({ id: 'audit', label: 'ประวัติการใช้งาน', short: 'ประวัติ' });
    }
    if (r === 'owner') {
      m.push({ id: 'usage', label: 'โควต้าระบบ', short: 'โควต้า' });
      m.push({ id: 'users', label: 'จัดการผู้ใช้', short: 'ผู้ใช้' });
      m.push({ id: 'roles', label: 'สิทธิ์การเข้าถึง', short: 'สิทธิ์' });
    }
    return m;
  }
  function userPill() {
    var u = S.me || {};
    var pic = safeUrl(u.picture) ? '<img class="pill-av" src="' + esc(u.picture) + '" alt="">' : '<span class="pill-av">' + esc(String(u.name || '?').charAt(0)) + '</span>';
    return '<div class="user-pill">' + pic + '<div class="pill-t"><div class="pill-n">' + esc(u.name) + ' (' + esc(ROLE_TH[u.role] || u.role) + ')</div><div class="pill-s">เชื่อมต่อ LINE</div></div>' +
      '<button type="button" class="pill-out" id="btn-logout" aria-label="ออกจากระบบ">' + icon('logout', 17) + '</button></div>';
  }
  function renderShell() {
    var nav = menuItems().map(function (m) {
      return '<button class="nav-item" data-nav="' + m.id + '">' + icon(m.id) + '<span class="lg">' + esc(m.label) + '</span><span class="sm-l">' + esc(m.short || m.label) + '</span></button>';
    }).join('');
    $app.innerHTML =
      '<div class="shell"><nav class="sidebar">' +
      '<div class="brand">' + logoSvg(40) + '<div class="brand-title">บุญรวมการช่าง<small>ระบบบริหารการเงิน</small></div></div>' + nav +
      '<div class="spacer"></div><div class="side-foot">สถานะระบบ: ปกติ</div></nav>' +
      '<div style="flex:1;min-width:0"><header class="topbar"><div><h1 id="hd-title"></h1><p id="hd-sub"></p></div>' + userPill() + '</header>' +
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
      var link = safeUrl(t.receipt_url) ? ' <a href="' + esc(t.receipt_url) + '" target="_blank" rel="noopener">📎</a>' : '';
      var act = '';
      if (withActions && isWriter()) {
        act = '<td class="nowrap"><button class="btn small" data-edit-tx="' + esc(t.id) + '">แก้ไข</button> <button class="btn small danger" data-del-tx="' + esc(t.id) + '">ลบ</button></td>';
      } else if (withActions) act = '<td></td>';
      return '<tr><td class="nowrap muted">' + fmtDate(t.date) + '</td><td>' + esc(t.description || '-') + link + '</td>' +
        '<td>' + esc(t.category) + '</td><td>' + esc(projName(t.project_id)) + '</td>' +
        '<td><span class="badge ' + (t.type === 'income' ? 'green' : 'red') + '">' + typeTh(t.type) + '</span></td>' +
        '<td class="right nowrap amt ' + cls + '">' + (t.type === 'income' ? '+' : '−') + '฿' + money0(t.amount) + '</td>' + act + '</tr>';
    }).join('');
    return '<div class="table-wrap"><table class="dt"><thead><tr><th>วันที่</th><th>รายการ</th><th>หมวดหมู่</th><th>งาน/โครงการ</th><th>ประเภท</th><th class="right">จำนวนเงิน</th>' + (withActions ? '<th></th>' : '') + '</tr></thead><tbody>' + body + '</tbody></table></div>';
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
      if (sub) sub.innerHTML = 'ทั้งหมด ' + rows.length + ' รายการ · รายรับ <b class="income">฿' + money0(inc) + '</b> · รายจ่าย <b class="expense">฿' + money0(exp) + '</b>';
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
      '<div class="field full"><label>ไฟล์ PO (อัปโหลด ไม่เกิน 5 MB)</label><input type="file" name="po_file" accept=".pdf,.png,.jpg,.jpeg,.xlsx,.xls,.doc,.docx"></div>' +
      '<div class="field full"><label>หรือแนบลิงก์ไฟล์ PO (ถ้ามี)</label><input type="url" name="po_file_url" placeholder="https://" value="' + esc(p.po_file_url) + '"></div>' +
      '<div class="field full"><label>หมายเหตุ</label><textarea name="note" rows="2">' + esc(p.note) + '</textarea></div></div>',
      function (form) {
        var v = formVals(form), file = form.elements.po_file.files[0];
        delete v.po_file;
        v.contract_value = num(v.contract_value);
        if (edit) v.id = p.id;
        if (file && file.size > 5 * 1024 * 1024) { toast('ไฟล์ใหญ่เกิน 5 MB', true); return false; }
        return api(edit ? 'updateProject' : 'addProject', v).then(function (r) {
          var pid = edit ? p.id : (r && r.id);
          if (!file || !pid) return;
          return readB64(file).then(function (b64) {
            return api('uploadProjectDoc', { project_id: pid, name: 'PO ' + (v.po_number || file.name), filename: file.name, type: 'PO', mime: file.type, data_base64: b64 });
          });
        }).then(function () { toast('บันทึกแล้ว'); refreshView(); });
      });
  }
  function readB64(file) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () { resolve(String(fr.result).split(',')[1] || ''); };
      fr.onerror = function () { reject(new Error('อ่านไฟล์ไม่ได้')); };
      fr.readAsDataURL(file);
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
      }).join('') : '<div class="card empty">ยังไม่มีประวัติ</div>';
    });
  }
  var ROLE_CLS = { owner: 'r-owner', accountant: 'r-acc', staff: 'r-emp', viewer: 'r-view' };
  function viewUsers() {
    return api('listUsers').then(function (users) {
      users = users || [];
      function isOn(u) { return u.active === true || u.active === 'TRUE' || u.active === 'true' || u.active === 1; }
      var act = 0, pend = 0, off = 0;
      users.forEach(function (u) { if (!ROLE_TH[u.role]) pend++; else if (isOn(u)) act++; else off++; });
      var body = users.map(function (u) {
        var known = !!ROLE_TH[u.role], on = isOn(u);
        var opts = Object.keys(ROLE_TH).map(function (r) { return '<option value="' + r + '"' + (u.role === r ? ' selected' : '') + '>' + ROLE_TH[r] + '</option>'; }).join('');
        if (!known) opts = '<option value="' + esc(u.role) + '" selected>' + esc(u.role) + ' (รออนุมัติ)</option>' + opts;
        var pic = safeUrl(u.picture) ? '<img class="avatar" src="' + esc(u.picture) + '" alt="">' : '<span class="avatar-s own" style="background:#2E6BB8">' + esc(String(u.name || '?').charAt(0)) + '</span>';
        var st = !known ? '<span class="stat s-pending"><span class="dot"></span>รออนุมัติ</span>' : (on ? '<span class="stat s-active"><span class="dot"></span>ใช้งานอยู่</span>' : '<span class="stat s-off"><span class="dot"></span>ปิดใช้งาน</span>');
        return '<tr><td><div class="u-cell">' + pic + '<div><div><b>' + esc(u.name) + '</b></div>' + (S.me && String(S.me.id) === String(u.id) ? '<div class="muted xs">คุณ (บัญชีนี้)</div>' : '') + '</div></div></td>' +
          '<td><select class="role-sel ' + (ROLE_CLS[u.role] || '') + '" data-user-role="' + esc(u.id) + '" aria-label="บทบาท">' + opts + '</select></td><td>' + st + '</td>' +
          '<td><label class="switch"><input type="checkbox" data-user-active="' + esc(u.id) + '"' + (on ? ' checked' : '') + ' aria-label="เปิดใช้งาน"><span class="knob"></span></label></td></tr>';
      }).join('');
      setHead(users.length + ' บัญชี');
      main().innerHTML = '<div class="stat-row"><span class="stat s-active"><span class="dot"></span>ใช้งานอยู่ ' + act + '</span><span class="stat s-pending"><span class="dot"></span>รออนุมัติ ' + pend + '</span><span class="stat s-off"><span class="dot"></span>ปิดใช้งาน ' + off + '</span>' +
        '<button class="btn small" style="margin-left:auto" data-nav-go="roles">สิทธิ์การเข้าถึง</button></div><div class="card" style="padding:4px 4px 0">' +
        (users.length ? '<div class="table-wrap"><table class="dt"><thead><tr><th>ผู้ใช้</th><th>บทบาท</th><th>สถานะการเข้าถึง</th><th>เปิดใช้งาน</th></tr></thead><tbody>' + body + '</tbody></table></div>' : '<div class="empty">ไม่มีผู้ใช้</div>') + '</div>' +
        '<div class="note-box">ผู้ใช้ใหม่เข้าสู่ระบบด้วย LINE ครั้งแรกจะอยู่สถานะ <b>รออนุมัติ</b> — เลือกบทบาทเพื่ออนุมัติ</div>';
    });
  }
  var MATRIX = [
    ['ดูภาพรวม (Dashboard)', 1, 1, 1, 1], ['ดูรายการรับ-จ่าย', 1, 1, 1, 1], ['ดูหมวดเงินเดือน', 1, 1, 0, 1],
    ['เพิ่มรายจ่าย', 1, 1, 1, 0], ['เพิ่มรายรับ', 1, 1, 0, 0], ['แก้ไข/ลบรายการ', 1, 1, 0, 0],
    ['จัดการโครงการ ทีมงาน เอกสาร', 1, 1, 0, 0], ['นำเข้า Excel', 1, 1, 0, 0], ['ดูประวัติการใช้งาน', 1, 1, 0, 0], ['จัดการผู้ใช้', 1, 0, 0, 0]
  ];
  function viewRoles() {
    var head = ['เจ้าของระบบ', 'ฝ่ายบัญชี', 'พนักงาน', 'ผู้ดูข้อมูล'];
    main().innerHTML = '<div class="card" style="padding:4px 4px 0"><div class="table-wrap"><table class="dt matrix"><thead><tr><th>สิทธิ์</th>' + head.map(function (h) { return '<th class="center">' + h + '</th>'; }).join('') + '</tr></thead><tbody>' +
      MATRIX.map(function (r) {
        return '<tr><td>' + esc(r[0]) + '</td>' + [1, 2, 3, 4].map(function (i) { return '<td class="center">' + (r[i] ? '<span class="yes" aria-label="ทำได้">✓</span>' : '<span class="no" aria-label="ทำไม่ได้">—</span>') + '</td>'; }).join('') + '</tr>';
      }).join('') + '</tbody></table></div></div><div class="note-box">ตารางนี้เป็นสรุปเพื่ออ้างอิง — สิทธิ์จริงถูกบังคับที่แบ็กเอนด์ ตามบทบาทที่กำหนดในเมนู “จัดการผู้ใช้”</div>';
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
      setHead(p.name);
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
    var members = PD.members, docs = PD.docs;
    var poLinks = (docs || []).filter(function (d) { return d.type === 'PO' && safeUrl(d.url); }).map(function (d) { return '<a href="' + esc(d.url) + '" target="_blank" rel="noopener">' + esc(d.name || 'เปิดไฟล์ PO') + '</a>'; });
    if (safeUrl(p.po_file_url)) poLinks.push('<a href="' + esc(p.po_file_url) + '" target="_blank" rel="noopener">เปิดลิงก์ PO</a>');
    var poLink = poLinks.length ? poLinks.join(' · ') : '<span class="muted">—</span>';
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
        return readB64(file).then(function (b64) {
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

  // ---------- เว็บไซต์ (CMS) ----------
  var CMS_TABS = {
    banners: { label: 'แบนเนอร์', list: true, title: 'title', sub: 'badge', fields: [['title', 'หัวข้อหลัก (ขึ้นบรรทัดใหม่ได้)', 'textarea'], ['badge', 'ป้ายเล็กด้านบน', 'text'], ['subtitle', 'คำอธิบาย', 'textarea'], ['cta_label', 'ข้อความปุ่ม', 'text'], ['cta_url', 'ลิงก์ปุ่ม (เช่น contact.html หรือ https://...)', 'url'], ['image_url', 'ลิงก์รูปภาพ (https://)', 'url'], ['active', 'แสดงบนเว็บไซต์', 'checkbox']] },
    services: { label: 'บริการ', list: true, title: 'title', sub: 'chips', fields: [['title', 'ชื่อบริการ', 'text'], ['desc', 'รายละเอียด', 'textarea'], ['chips', 'จุดเด่น (คั่นด้วยจุลภาค)', 'text'], ['image_url', 'ลิงก์รูปภาพ (https://)', 'url'], ['active', 'แสดงบนเว็บไซต์', 'checkbox']] },
    posts: { label: 'ผลงาน/บทความ', list: true, title: 'title', sub: 'category', fields: [['title', 'ชื่อผลงาน/บทความ', 'text'], ['category', 'หมวด', 'text'], ['year', 'ปี', 'text'], ['image_url', 'ลิงก์รูปภาพ (https://)', 'url'], ['body', 'เนื้อหา', 'textarea'], ['active', 'แสดงบนเว็บไซต์', 'checkbox']] },
    contact: { label: 'ข้อมูลติดต่อ', fields: [['address', 'ที่อยู่', 'textarea'], ['phone', 'โทรศัพท์', 'text'], ['line', 'LINE ID', 'text'], ['email', 'อีเมล', 'text'], ['hours', 'เวลาทำการ', 'text'], ['map_embed_url', 'ลิงก์ฝังแผนที่ (Google Maps Embed https://)', 'url']] },
    seo: { label: 'SEO', fields: [['title', 'ชื่อหน้า (title)', 'text'], ['description', 'คำอธิบาย (description)', 'textarea'], ['keywords', 'คำค้น (keywords)', 'text']] },
    messages: { label: 'ข้อความจากลูกค้า' }
  };
  var CMSD = { tab: 'banners', data: null, msgs: null };
  function cmsField(f, v) {
    var k = f[0], t = f[2], id = 'cf-' + k;
    if (t === 'checkbox') return '<div class="field full"><label class="chk"><input type="checkbox" name="' + k + '"' + (v !== false && v !== 'false' ? ' checked' : '') + '> ' + esc(f[1]) + '</label></div>';
    if (t === 'textarea') return '<div class="field full"><label for="' + id + '">' + esc(f[1]) + '</label><textarea id="' + id + '" name="' + k + '" rows="3">' + esc(v) + '</textarea></div>';
    return '<div class="field full"><label for="' + id + '">' + esc(f[1]) + '</label><input id="' + id + '" name="' + k + '" type="' + (t === 'url' ? 'text' : 'text') + '" value="' + esc(v) + '"></div>';
  }
  function cmsRead(form, def) {
    var o = {};
    def.fields.forEach(function (f) { var el = form.elements[f[0]]; o[f[0]] = f[2] === 'checkbox' ? el.checked : el.value.trim(); });
    return o;
  }
  function cmsSave(key, value) {
    return api('saveSiteContent', { key: key, value: value }).then(function () { CMSD.data[key] = value; toast('บันทึกแล้ว'); });
  }
  function viewCms() {
    var tabs = Object.keys(CMS_TABS).map(function (k) { return '<button type="button" data-cms-tab="' + k + '" class="' + (CMSD.tab === k ? 'on' : '') + '">' + CMS_TABS[k].label + '</button>'; }).join('');
    var load = CMSD.tab === 'messages' ? api('listContactMessages') : api('getSiteContentAdmin');
    return load.then(function (d) {
      if (CMSD.tab === 'messages') CMSD.msgs = d || []; else CMSD.data = d || {};
      main().innerHTML = '<div class="seg cms-tabs">' + tabs + '</div><div id="cms-body"></div>';
      paintCms();
    }).catch(function (e) {
      if (/unknown|ไม่รู้จัก|action/i.test(e && e.message || '')) { main().innerHTML = '<div class="card">' + backendHint('เว็บไซต์ (CMS)').replace('backend/ProjectExt.gs', 'backend/WebsiteExt.gs') + '</div>'; return; }
      throw e;
    });
  }
  function paintCms() {
    var t = CMSD.tab, def = CMS_TABS[t], el = document.getElementById('cms-body'), html = '';
    if (t === 'messages') {
      var ms = CMSD.msgs || [];
      html = '<div class="card" style="padding:4px 4px 0">' + (ms.length ? '<div class="table-wrap"><table class="dt"><thead><tr><th>เวลา</th><th>ผู้ติดต่อ</th><th>งานที่สนใจ</th><th>ข้อความ</th><th></th></tr></thead><tbody>' + ms.map(function (m) {
        return '<tr><td class="nowrap muted">' + esc(String(m.created_at).replace('T', ' ').slice(0, 16)) + '</td><td><b>' + esc(m.name) + '</b><div class="muted xs">' + esc(m.phone) + (m.company ? ' · ' + esc(m.company) : '') + '</div></td><td>' + esc(m.type) + '</td><td style="max-width:360px;word-break:break-word">' + esc(m.message) + '</td>' +
          '<td><button class="btn small" data-cms-msg="' + esc(m.id) + '" data-st="' + (m.status === 'done' ? 'new' : 'done') + '">' + (m.status === 'done' ? '✓ ติดต่อแล้ว' : 'ทำเครื่องหมายว่าติดต่อแล้ว') + '</button></td></tr>';
      }).join('') + '</tbody></table></div>' : '<div class="empty">ยังไม่มีข้อความ</div>') + '</div>';
    } else if (def.list) {
      var items = (CMSD.data && CMSD.data[t]) || [];
      html = '<div class="card" style="padding:4px 4px 0"><div class="between" style="padding:14px 16px 6px"><div class="muted sm">' + items.length + ' รายการ' + (items.length ? '' : ' — ยังไม่มีรายการ เว็บไซต์จะแสดงเนื้อหาตั้งต้น') + '</div><button class="btn small primary" data-cms-add>+ เพิ่ม</button></div>' +
        (items.length ? '<div class="table-wrap"><table class="dt"><tbody>' + items.map(function (it, i) {
          var on = it.active !== false && it.active !== 'false';
          return '<tr><td><b>' + esc(String(it[def.title] || '(ไม่มีชื่อ)').split('\n')[0]) + '</b><div class="muted xs">' + esc(it[def.sub] || '') + '</div></td><td><span class="badge ' + (on ? 'b-done' : 'b-wait') + '">' + (on ? 'แสดง' : 'ซ่อน') + '</span></td>' +
            '<td class="right nowrap"><button class="icon-btn" aria-label="เลื่อนขึ้น" data-cms-up="' + i + '"' + (i === 0 ? ' disabled' : '') + '>↑</button><button class="icon-btn" aria-label="แก้ไข" data-cms-edit="' + i + '">✎</button><button class="icon-btn danger" aria-label="ลบ" data-cms-del="' + i + '">🗑</button></td></tr>';
        }).join('') + '</tbody></table></div>' : '') + '</div>';
    } else {
      var obj = (CMSD.data && CMSD.data[t]) || {};
      html = '<form class="card" id="cms-form"><div class="form-grid">' + def.fields.map(function (f) { return cmsField(f, obj[f[0]]); }).join('') + '</div><div class="modal-foot"><button type="submit" class="btn primary">บันทึก</button></div></form>';
    }
    el.innerHTML = html;
    var form = document.getElementById('cms-form');
    if (form) form.addEventListener('submit', function (e) { e.preventDefault(); cmsSave(t, cmsRead(form, def)).catch(handleErr); });
  }
  function cmsEdit(idx) {
    var t = CMSD.tab, def = CMS_TABS[t], items = ((CMSD.data && CMSD.data[t]) || []).slice(), it = idx >= 0 ? items[idx] : { active: true };
    modal(idx >= 0 ? 'แก้ไข' + def.label : 'เพิ่ม' + def.label, '<div class="form-grid">' + def.fields.map(function (f) { return cmsField(f, it[f[0]]); }).join('') + '</div>', function (form) {
      var o = cmsRead(form, def);
      if (!String(o[def.title] || '').trim()) { toast('กรุณากรอกชื่อ', true); return false; }
      o.id = it.id || ('i' + Date.now().toString(36));
      if (idx >= 0) items[idx] = Object.assign({}, it, o); else items.push(o);
      return cmsSave(t, items).then(paintCms);
    });
  }
  document.addEventListener('click', function (e) {
    var t = e.target.closest('[data-cms-tab],[data-cms-add],[data-cms-edit],[data-cms-del],[data-cms-up],[data-cms-msg]');
    if (!t || S.view !== 'cms') return;
    var tab = CMSD.tab, items = ((CMSD.data && CMSD.data[tab]) || []).slice();
    if (t.hasAttribute('data-cms-tab')) { CMSD.tab = t.getAttribute('data-cms-tab'); return go('cms'); }
    if (t.hasAttribute('data-cms-add')) return cmsEdit(-1);
    if (t.hasAttribute('data-cms-edit')) return cmsEdit(Number(t.getAttribute('data-cms-edit')));
    if (t.hasAttribute('data-cms-del')) {
      if (!confirm('ลบรายการนี้ออกจากเว็บไซต์?')) return;
      items.splice(Number(t.getAttribute('data-cms-del')), 1);
      return cmsSave(tab, items).then(paintCms).catch(handleErr);
    }
    if (t.hasAttribute('data-cms-up')) {
      var i = Number(t.getAttribute('data-cms-up')); if (i < 1) return;
      var tmp = items[i - 1]; items[i - 1] = items[i]; items[i] = tmp;
      return cmsSave(tab, items).then(paintCms).catch(handleErr);
    }
    if (t.hasAttribute('data-cms-msg')) return api('setContactStatus', { id: t.getAttribute('data-cms-msg'), status: t.getAttribute('data-st') }).then(function () { go('cms'); }).catch(handleErr);
  });

  // ---------- เหตุการณ์ (delegation) ----------
  document.addEventListener('click', function (e) {
    var t = e.target.closest('[data-nav],[data-nav-go],[data-tx-page],#btn-logout,[data-group],[data-edit-tx],[data-del-tx],[data-proj-detail],[data-edit-proj],#btn-add-tx,#btn-add-proj');
    if (!t) return;
    if (t.hasAttribute('data-tx-page')) { S.txPage = Math.max(1, Number(t.getAttribute('data-tx-page')) || 1); return loadTxList().catch(handleErr); }
    if (t.id === 'btn-logout') { try { liff.logout(); } catch (x) {} return location.reload(); }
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
