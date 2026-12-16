/* เว็บไซต์บริษัท บุญรวมการช่าง — แสดงเนื้อหาจาก CMS (ถ้าตั้ง API_URL) ไม่งั้นใช้เนื้อหาตั้งต้นนี้ */
(function () {
  'use strict';
  var CFG = window.SITE_CONFIG || {};
  var DEFAULTS = {
    banners: [{ id: 'b1', active: true, badge: 'ปล่องดูดควัน · ระบบกรองอากาศ · สแตนเลส', title: 'ผลิตและติดตั้งปล่องดูดควัน\nและระบบกรองอากาศ\nสำหรับเครื่องสเตนเตอร์', subtitle: 'ออกแบบ ผลิต และติดตั้งระบบท่อดูดควันสแตนเลสและตู้กรองอากาศถึงหน้างาน สำหรับโรงงานสิ่งทอและงานอุตสาหกรรม', image_url: 'images/svc-duct-stenter.webp', image_url2: 'images/svc-filter-box.webp', image_url3: 'images/svc-pipe-run.webp' }],
    stats: [],
    services: [
      {"id":"s1","active":true,"title":"ปล่องดูดควัน (Fume Duct)","desc":"ออกแบบ ผลิต และติดตั้งปล่องดูดควันและท่อระบายอากาศสแตนเลสสำหรับเครื่องสเตนเตอร์และไลน์ผลิตในโรงงาน รวมถึงฮูดดูดควันสแตนเลสสำหรับครัวและห้องผลิต ปรับขนาดตามหน้างานของลูกค้า","chips":"สแตนเลส, ปล่องและท่อตามหน้างาน, ฮูดดูดควันสแตนเลส","image_url":"images/svc-duct-factory.webp","image_url2":"images/svc-duct-stenter.webp","image_url3":"images/svc-hood-kitchen.webp","image_url4":"images/svc-hood-stainless.webp"},
      {"id":"s2","active":true,"title":"ระบบกรองอากาศ (Air Filtration)","desc":"ผลิตตู้กรองอากาศและติดตั้งแผ่นกรองหลายชั้น ทั้งแผ่นกรองคาร์บอนและแผ่นกรองฝุ่น เพื่อดักไอน้ำมัน ควัน และฝุ่นจากเครื่องสเตนเตอร์ ตู้มีช่องเปิดให้ถอดเปลี่ยนแผ่นกรองได้สะดวก","chips":"ตู้กรองตามขนาดหน้างาน, แผ่นกรองคาร์บอน, ถอดเปลี่ยนไส้กรองง่าย","image_url":"images/svc-filter-box.webp","image_url2":"images/svc-filter-open.webp","image_url3":"images/svc-filter-carbon.webp","image_url4":"images/svc-filter-panel.webp"},
      {"id":"s3","active":true,"title":"ติดตั้งและซ่อมบำรุง","desc":"ติดตั้งระบบท่อดูดควันและท่อลมถึงหน้างาน ทั้งงานเดินท่อ ข้อโค้ง ข้อต่อ และงานหุ้มฉนวน พร้อมตรวจเช็กและซ่อมบำรุงตามรอบ","chips":"ติดตั้งหน้างาน, เดินท่อและข้อต่อ, ตรวจเช็กตามรอบ","image_url":"images/svc-pipe-run.webp","image_url2":"images/svc-pipe-elbow.webp"},
      {"id":"s4","active":true,"title":"งานผลิตท่อดักท์โลหะ (Custom Duct Fabrication)","desc":"ผลิตท่อดักท์ ข้อโค้ง ข้อต่อ และชิ้นส่วนโลหะตามแบบ ม้วนขึ้นรูปและเชื่อมประกอบสำหรับระบบระบายอากาศในโรงงานอุตสาหกรรม","chips":"ผลิตตามแบบ, ข้อโค้งและข้อต่อ, เชื่อมประกอบ","image_url":"images/svc-pipe-elbow.webp","image_url2":"images/svc-pipe-run.webp","image_url3":"images/svc-ss-fitting.webp"},
      {"id":"s5","active":true,"title":"งานสเตนเลสแปรรูป","desc":"งานแปรรูปและเชื่อมขึ้นรูปสเตนเลสตามแบบ เช่น กรวย ข้อต่อ ฮูด และโครงสเตนเลส ตามขนาดและการใช้งานที่ลูกค้าต้องการ","chips":"ขึ้นรูปตามแบบ, เชื่อมสเตนเลส, ฮูดและโครง","image_url":"images/svc-ss-funnel.webp","image_url2":"images/svc-ss-fitting.webp","image_url3":"images/svc-hood-kitchen.webp"},
      {"id":"s6","active":true,"title":"ระบบท่อดูดควันเครื่องสเตนเตอร์","desc":"ออกแบบและติดตั้งระบบท่อดูดควันเหนือเครื่องสเตนเตอร์ในโรงงานสิ่งทอ เดินท่อจากเครื่องขึ้นสู่ปล่องระบายด้านบนอาคาร","chips":"สำหรับเครื่องสเตนเตอร์, เดินท่อขึ้นปล่อง","image_url":"images/svc-duct-stenter.webp","image_url2":"images/svc-duct-factory.webp"}
    ],
    about: { image_url: 'images/svc-duct-stenter.webp', title: 'เกี่ยวกับบุญรวมการช่าง', story: '', text: 'รับงานโลหะสเตนเลส เน้นปล่องดูดควันและระบบกรองอากาศสำหรับเครื่องสเตนเตอร์', points: [] },
    posts: [
      {"id":"p1","active":true,"title":"ปล่องดูดควันเหนือเครื่องสเตนเตอร์","category":"ปล่องดูดควัน","year":"","image_url":"images/svc-duct-factory.webp","body":""},
      {"id":"p2","active":true,"title":"ตู้กรองอากาศสีเขียวพร้อมช่องเปิดเปลี่ยนไส้กรอง","category":"ระบบกรองอากาศ","year":"","image_url":"images/svc-filter-box.webp","body":""},
      {"id":"p3","active":true,"title":"ระบบท่อดูดควันหุ้มฉนวนภายในโรงงาน","category":"ติดตั้ง","year":"","image_url":"images/svc-pipe-run.webp","body":""},
      {"id":"p4","active":true,"title":"ท่อสแตนเลสข้อโค้งขนาดใหญ่","category":"ท่อดูดควัน","year":"","image_url":"images/svc-pipe-elbow.webp","body":""},
      {"id":"p5","active":true,"title":"ท่อดูดควันเหนือเครื่องสเตนเตอร์","category":"ท่อดูดควัน","year":"","image_url":"images/svc-duct-stenter.webp","body":""},
      {"id":"p6","active":true,"title":"แผ่นกรองคาร์บอนสำหรับตู้กรองอากาศ","category":"ระบบกรองอากาศ","year":"","image_url":"images/svc-filter-carbon.webp","body":""}
    ],
    process: [{"t": "สำรวจหน้างาน", "d": "เข้าวัดพื้นที่และประเมินความต้องการ"}, {"t": "ออกแบบ & เสนอราคา", "d": "ออกแบบและเสนอราคาพร้อมแบบงาน"}, {"t": "ผลิต", "d": "ผลิตชิ้นงานตามแบบที่โรงงาน"}, {"t": "ติดตั้งหน้างาน", "d": "ติดตั้งและเชื่อมต่อระบบที่หน้างาน"}, {"t": "ตรวจ & ส่งมอบ", "d": "ตรวจความเรียบร้อยและส่งมอบงาน"}, {"t": "ดูแลหลังการติดตั้ง", "d": "บริการสอบถามและดูแลหลังส่งมอบ"}],
    contact: { address: '35 29 พระรามที่ 2 ซอย 83 แขวงแสมดำ เขตบางขุนเทียน กรุงเทพมหานคร 10150', phone: '', line: '', email: '', hours: '', map_embed_url: '' },
    socials: [],
    timeline: [],
    faq: [
      { q: 'ปล่องดูดควันคืออะไร และใช้กับงานแบบไหน', a: 'ปล่องดูดควัน (Fume Duct) คือท่อรวบรวมและระบายควัน ไอน้ำมัน และความร้อนจากเครื่องจักร เช่น เครื่องสเตนเตอร์ในโรงงานสิ่งทอ ไปปล่อยหรือเข้าระบบบำบัด เพื่อให้พื้นที่ทำงานปลอดภัยและลดมลภาวะ' },
      { q: 'ระบบกรองอากาศช่วยอะไรได้บ้าง', a: 'ช่วยดักไอน้ำมันและฝุ่นละอองก่อนปล่อยออกสู่ภายนอก ช่วยลดกลิ่นและมลภาวะจากโรงงาน' },
      { q: 'ขอใบเสนอราคาต้องเตรียมข้อมูลอะไร', a: 'แจ้งประเภทและรุ่นเครื่องจักร ตำแหน่งโรงงาน ขนาดพื้นที่หรือระยะท่อโดยประมาณ และรูปถ่ายหน้างาน ทางทีมงานจะนัดสำรวจหน้างานเพื่อประเมินและเสนอราคาพร้อมแบบงาน' },
      { q: 'มีบริการซ่อมบำรุงหลังติดตั้งหรือไม่', a: 'สอบถามรายละเอียดบริการติดตั้งและการดูแลหลังติดตั้งได้ที่หน้าติดต่อเรา' },
      { q: 'ติดต่อสอบถามหรือขอสำรวจหน้างานได้อย่างไร', a: 'กรอกแบบฟอร์มที่หน้าติดต่อเรา ทีมงานจะติดต่อกลับโดยเร็ว' },
      {"id": "f6", "active": true, "q": "งานใช้เวลานานแค่ไหน", "a": "ขึ้นอยู่กับขนาดและรูปแบบของงาน ทีมงานจะแจ้งระยะเวลาให้หลังสำรวจหน้างานและเสนอราคา"}
    ],
    seo: { title: 'บุญรวมการช่าง — ปล่องดูดควันและระบบกรองอากาศ', description: 'รับผลิตและติดตั้งปล่องดูดควัน ระบบกรองอากาศสำหรับเครื่องสเตนเตอร์ ครบวงจร', keywords: 'ปล่องดูดควัน, ระบบกรองอากาศ, สเตนเตอร์, งานสเตนเลส' }
  };

  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function safeUrl(u) { u = String(u || '').trim(); return /^(https?:\/\/|images\/[\w.\-]+\.(webp|jpe?g|png)$)/i.test(u) ? u : ''; }
  function pageUrl(u) { u = String(u || '').trim(); return /^(https?:\/\/|[\w.-]+\.html(#.*)?$|#)/i.test(u) ? u : 'contact.html'; }
  function active(list) { return (list || []).filter(function (x) { return x.active !== false && x.active !== 'false'; }); }
  function $(id) { return document.getElementById(id); }
  function set(id, html) { var el = $(id); if (el) el.innerHTML = html; }
  // จำนวนการ์ดที่แสดงต่อหน้า (ระบบกำหนด) — ถ้ารายการที่เปิดแสดงมากกว่านี้ จะมีปุ่มเปลี่ยนหน้าให้อัตโนมัติ
  var PER = { svc: 6, works: 6, faq: 8, 'about-do': 6, 'about-timeline': 10, 'svc-blocks': 4 };
  var PGS = {};
  function paged(id, items, render) {
    var el = $(id); if (!el) return;
    var per = PER[id] || 6, pages = Math.max(1, Math.ceil(items.length / per));
    function draw(scroll) {
      var p = Math.min(Math.max(1, PGS[id] || 1), pages); PGS[id] = p;
      el.innerHTML = items.slice((p - 1) * per, p * per).map(render).join('');
      var nav = $(id + '-pg');
      if (pages < 2) { if (nav) nav.remove(); return; }
      if (!nav) { nav = document.createElement('nav'); nav.id = id + '-pg'; nav.className = 'pg'; nav.setAttribute('aria-label', 'เปลี่ยนหน้า'); el.parentNode.insertBefore(nav, el.nextSibling); nav.addEventListener('click', function (e) { var b = e.target.closest('button[data-p]'); if (!b || b.disabled) return; PGS[id] = Number(b.getAttribute('data-p')); draw(true); }); }
      var h = '<button type="button" data-p="' + (p - 1) + '"' + (p <= 1 ? ' disabled' : '') + ' aria-label="หน้าก่อนหน้า">‹</button>';
      for (var i = 1; i <= pages; i++) h += '<button type="button" data-p="' + i + '"' + (i === p ? ' class="on" aria-current="page"' : '') + ' aria-label="หน้า ' + i + '">' + i + '</button>';
      nav.innerHTML = h + '<button type="button" data-p="' + (p + 1) + '"' + (p >= pages ? ' disabled' : '') + ' aria-label="หน้าถัดไป">›</button>';
      if (scroll) el.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
    draw(false);
  }
  function merge(base, over) {
    var out = {};
    Object.keys(base).forEach(function (k) {
      var o = over && over[k];
      if (o == null || (Array.isArray(o) && !o.length && !Array.isArray(base[k]))) out[k] = base[k];
      else if (Array.isArray(base[k])) out[k] = Array.isArray(o) && o.length ? o : base[k];
      else if (typeof base[k] === 'object') out[k] = Object.assign({}, base[k], o);
      else out[k] = o;
    });
    return out;
  }
  // ลิงก์แชร์ของ Google Drive (…/file/d/ID/view, open?id=ID, uc?id=ID) แปลงเป็นลิงก์รูปที่ฝังในหน้าเว็บได้ — ไฟล์ต้องแชร์เป็น "ทุกคนที่มีลิงก์"
  function driveImg(u) {
    var m = u.match(/^https:\/\/drive\.google\.com\/(?:file\/d\/|open\?(?:[^#]*&)?id=|uc\?(?:[^#]*&)?id=)([\w-]{10,})/i);
    return m ? 'https://drive.google.com/thumbnail?id=' + m[1] + '&sz=w1600' : u;
  }
  // แกลเลอรีบริการ: รวมรูปสูงสุด 4 รูป (image_url, image_url2-4)
  function svcImgs(s) {
    function pick(o) { return [o.image_url, o.image_url2, o.image_url3, o.image_url4].filter(function (u) { return safeUrl(u); }).slice(0, 4); }
    var l = pick(s || {});
    return l;
  }
  function gal(s) {
    var l = svcImgs(s); if (!l.length) return '';
    return '<div class="gal g' + l.length + '">' + l.map(function (u) { return '<img src="' + esc(driveImg(u)) + '" alt="' + esc(s.title) + '" loading="lazy">'; }).join('') + '</div>';
  }
  function img(url, label) { var u = driveImg(safeUrl(url)); return u ? '<img src="' + esc(u) + '" alt="' + esc(label) + '" loading="lazy">' : '<span>' + esc(label) + '</span>'; }
  function chips(s) { return String(s || '').split(',').map(function (c) { return c.trim(); }).filter(Boolean).map(function (c) { return '<span class="chip">' + esc(c) + '</span>'; }).join(''); }

  var LOGO = '<img src="logo.svg" width="64" height="48" alt="" style="display:block">';
  function icon(p) { return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + '</svg>'; }
  var IC = { pin: '<path d="M12 21s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="9" r="2.5"/>', tel: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>', chat: '<path d="M21 12a8 8 0 0 1-11.5 7.2L4 20l1-4.6A8 8 0 1 1 21 12z"/>', clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>' };

  function chrome(c, page) {
    var nav = [['index.html', 'หน้าแรก', 'home'], ['services.html', 'บริการ', 'services'], ['about.html', 'เกี่ยวกับเรา', 'about'], ['index.html#works', 'ผลงาน', '']];
    set('site-header', '<div class="wrap"><a class="logo" href="index.html">' + LOGO + '<span><b>บุญรวมการช่าง</b><small>BOONRUAM KRANCHANG CO.,LTD.</small></span></a><nav class="menu" aria-label="เมนูหลัก">' +
      nav.map(function (n) { return '<a class="nav-a' + (n[2] === page ? ' on' : '') + '" href="' + n[0] + '">' + n[1] + '</a>'; }).join('') + '<a class="btn" href="contact.html">ติดต่อเรา</a></nav></div>');
    var k = c.contact;
    set('site-footer', '© ' + (new Date().getFullYear() + 543) + ' บริษัท บุญรวมการช่าง จำกัด' + (k.phone ? ' · โทร. ' + esc(k.phone) : '') + (k.line ? ' · LINE: ' + esc(k.line) : '') + (k.email ? ' · ' + esc(k.email) : ''));
    document.title = page === 'home' ? c.seo.title : (document.title.split(' — ')[0] + ' — บุญรวมการช่าง');
    var m = document.querySelector('meta[name=description]'); if (m && c.seo.description) m.setAttribute('content', c.seo.description);
    orgLd(c);
    var mk = document.querySelector('meta[name=keywords]'); if (mk && c.seo.keywords) mk.setAttribute('content', c.seo.keywords);
  }

  // ข้อมูลโครงสร้างสำหรับเสิร์ชเอนจิน (JSON-LD) — ใส่เฉพาะข้อมูลที่มีจริงใน CMS
  function jsonLd(id, obj) {
    var el = document.getElementById(id);
    if (!el) { el = document.createElement('script'); el.type = 'application/ld+json'; el.id = id; document.head.appendChild(el); }
    el.textContent = JSON.stringify(obj);
  }
  // ปุ่มโซเชียล: ลิงก์ที่อนุญาต https / tel / mailto เท่านั้น
  function socialUrl(u) { u = String(u || '').trim(); return /^(https?:\/\/|tel:|mailto:)/i.test(u) ? u : ''; }
  var SOC = {
    line: { n: 'LINE', c: '#06C755', g: '<rect x="3" y="4" width="18" height="14" rx="7" fill="currentColor"/><path d="M9 18l-1 3 4-3z" fill="currentColor"/><text x="12" y="14.2" text-anchor="middle" font-size="5.4" font-weight="700" font-family="Arial" fill="#06C755">LINE</text>' },
    facebook: { n: 'Facebook', c: '#1877F2', g: '<text x="12" y="20" text-anchor="middle" font-size="22" font-weight="700" font-family="Arial" fill="currentColor">f</text>' },
    instagram: { n: 'Instagram', c: '#E1306C', g: '<rect x="4" y="4" width="16" height="16" rx="5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="3.6" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="16.8" cy="7.2" r="1.2" fill="currentColor"/>' },
    tiktok: { n: 'TikTok', c: '#111111', g: '<path d="M14 4v10.2a3.2 3.2 0 1 1-3.2-3.2M14 4c.3 2.3 1.8 3.8 4 4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>' },
    youtube: { n: 'YouTube', c: '#FF0000', g: '<rect x="3" y="6" width="18" height="12" rx="3.5" fill="currentColor"/><path d="M10 9.5v5l4.5-2.5z" fill="#FF0000"/>' },
    x: { n: 'X', c: '#111111', g: '<path d="M5 5l14 14M19 5L5 19" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>' },
    phone: { n: 'โทรศัพท์', c: '#2E6BB8', g: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>' },
    email: { n: 'อีเมล', c: '#EA4335', g: '<rect x="3" y="5" width="18" height="14" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M3.5 7l8.5 6 8.5-6" fill="none" stroke="currentColor" stroke-width="2"/>' },
    website: { n: 'เว็บไซต์', c: '#2E6BB8', g: '<circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M3.5 12h17M12 3.5c2.6 2.6 2.6 14.4 0 17M12 3.5c-2.6 2.6-2.6 14.4 0 17" fill="none" stroke="currentColor" stroke-width="1.8"/>' }
  };
  function socials(c) {
    var list = active(c.socials).filter(function (x) { return socialUrl(x.url); });
    if (!list.length) {
      // ยังไม่ได้ตั้งค่าใน CMS → สร้างจากข้อมูลติดต่อที่มี (โทร/LINE/อีเมล)
      var k = c.contact || [], ph = String(k.phone || '').replace(/[^\d+]/g, ''), ln = String(k.line || '').trim(), em = String(k.email || '').trim();
      if (ln) list.push({ platform: 'line', title: 'LINE', url: ln.charAt(0) === '@' ? 'https://line.me/R/ti/p/%40' + encodeURIComponent(ln.slice(1)) : 'https://line.me/ti/p/~' + encodeURIComponent(ln) });
      if (ph) list.push({ platform: 'phone', title: 'โทร ' + k.phone, url: 'tel:' + ph });
      if (em) list.push({ platform: 'email', title: 'อีเมล', url: 'mailto:' + em });
    }
    if (!list.length) return; // ไม่มีข้อมูลเลย → คงปุ่มเดิมไว้
    set('socials', '<div class="soc">' + list.map(function (x) {
      var d = SOC[x.platform] || SOC.website, label = x.title || d.n, u = socialUrl(x.url), ext = /^https?:/i.test(u);
      var ic = safeUrl(x.icon_url) ? '<img src="' + esc(driveImg(safeUrl(x.icon_url))) + '" alt="" loading="lazy">' : '<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">' + d.g + '</svg>';
      return '<a class="soc-a" href="' + esc(u) + '"' + (ext ? ' target="_blank" rel="noopener"' : '') + ' aria-label="' + esc(label) + '" title="' + esc(label) + '"><span class="soc-i" style="' + (safeUrl(x.icon_url) ? '' : 'background:' + d.c) + '">' + ic + '</span><span class="soc-t">' + esc(label) + '</span></a>';
    }).join('') + '</div>');
  }
  function orgLd(c) {
    var k = c.contact || {}, o = { '@context': 'https://schema.org', '@type': 'GeneralContractor', name: 'บริษัท บุญรวมการช่าง จำกัด', alternateName: 'บุญรวมการช่าง', url: location.origin + '/', description: c.seo.description };
    if (k.address) o.address = { '@type': 'PostalAddress', streetAddress: k.address, addressCountry: 'TH' };
    if (k.phone) o.telephone = k.phone;
    if (k.email) o.email = k.email;
    if (k.hours) o.openingHours = k.hours;
    var sa = active(c.socials).map(function (x) { return String(x.url || '').trim(); }).filter(function (u) { return /^https?:\/\//i.test(u); });
    if (sa.length) o.sameAs = sa;
    jsonLd('org-ld', o);
  }

  var heroTimer = null;
  function home(c) {
    var list = active(c.banners); if (!list.length) list = DEFAULTS.banners;
    var stats = !(c.stats || []).length ? '' : '<div class="stats">' + c.stats.slice(0, 4).map(function (s) { return '<div><b>' + esc(s.n) + '</b><span>' + esc(s.l) + '</span></div>'; }).join('') + '</div>';
    function imgsOf(b) { return [b.image_url, b.image_url2, b.image_url3, b.image_url4, b.image_url5].filter(function (u) { return safeUrl(u); }).slice(0, 5); }
    var steps = [];
    var slides = list.map(function (b, i) {
      var ims = imgsOf(b);
      for (var k = 0; k < Math.max(1, ims.length); k++) steps.push([i, k]);
      var ph = ims.length ? ims.map(function (u, k) { return '<img class="im' + (k === 0 ? ' on' : '') + '" src="' + esc(driveImg(u)) + '" alt="ภาพงานติดตั้งจริง ' + (k + 1) + '"' + (i === 0 && k === 0 ? '' : ' loading="lazy"') + '>'; }).join('') : '<span>ภาพงานติดตั้งจริง</span>';
      return '<div class="slide' + (i === 0 ? ' on' : '') + '" role="group" aria-roledescription="สไลด์" aria-label="' + (i + 1) + ' จาก ' + list.length + '"' + (i === 0 ? '' : ' aria-hidden="true"') + '><div class="wrap"><div>' + (b.badge ? '<span class="badge">' + esc(b.badge) + '</span>' : '') + '<h1>' + esc(b.title) + '</h1><p class="lead">' + esc(b.subtitle) + '</p>' +
        '<div class="row"><a class="btn" href="services.html">ดูบริการทั้งหมด →</a></div>' + stats + '</div>' +
        '<div class="ph">' + ph + '</div></div></div>';
    }).join('');
    var ctl = steps.length > 1 ? '<button type="button" class="sl-arrow prev" aria-label="สไลด์ก่อนหน้า">‹</button><button type="button" class="sl-arrow next" aria-label="สไลด์ถัดไป">›</button><div class="sl-dots">' +
      steps.map(function (_, i) { return '<button type="button" class="sl-dot' + (i === 0 ? ' on' : '') + '" aria-label="ไปสไลด์ที่ ' + (i + 1) + '"></button>'; }).join('') + '</div>' : '';
    set('hero', '<div class="slides" aria-live="off">' + slides + '</div>' + ctl);
    initSlider($('hero'), steps);
    paged('svc', active(c.services), function (s) { return '<div class="card svc">' + (gal(s) ? '<div class="svc-img">' + gal(s) + '</div>' : '<div class="ic" aria-hidden="true">' + esc(String(s.title).charAt(0)) + '</div>') + '<h3>' + esc(s.title) + '</h3><p>' + esc(s.desc) + '</p></div>'; });
    set('about', '<div class="ph light">' + img(c.about.image_url, 'ภาพโรงงาน/ทีมงาน') + '</div><div><h2 class="sec-h">' + esc(c.about.title) + '</h2><p class="muted">' + esc(c.about.text) + '</p><div class="pts">' +
      (c.about.points || []).map(function (p) { return '<div class="pt"><i aria-hidden="true">✓</i><div><b>' + esc(p.t) + '</b><br><span>' + esc(p.d) + '</span></div></div>'; }).join('') + '</div><p style="margin-top:20px"><a class="btn" href="about.html">อ่านเกี่ยวกับเราเพิ่มเติม →</a></p></div>');
    socials(c);
    var fq = active(c.faq).filter(function (x) { return x && x.q && x.a; });
    paged('faq', fq, function (x) { return '<details class="card"><summary>' + esc(x.q) + '</summary><p>' + esc(x.a) + '</p></details>'; });
    if (fq.length) jsonLd('faq-ld', { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: fq.map(function (x) { return { '@type': 'Question', name: x.q, acceptedAnswer: { '@type': 'Answer', text: x.a } }; }) });
    paged('works', active(c.posts), function (p) { return '<div class="card work"><div class="ph light">' + img(p.image_url, 'ภาพผลงาน') + '</div><div class="b"><h3>' + esc(p.title) + '</h3><small>' + esc(p.category) + (p.year ? ' · ' + esc(p.year) : '') + '</small></div></div>'; });
  }
  function para(t) { return String(t || '').split(/\n{2,}/).map(function (x) { return x.trim(); }).filter(Boolean).map(function (x) { return '<p>' + esc(x).replace(/\n/g, '<br>') + '</p>'; }).join(''); }
  function aboutPage(c) {
    var a = c.about || {}, tl = active(c.timeline), svc = active(c.services);
    set('about-intro', '<h1>' + esc(a.title || 'เกี่ยวกับบุญรวมการช่าง') + '</h1><p>' + esc(a.text || '') + '</p>');
    set('about-story', (para(a.story) || '') ? '<div class="about"><div class="ph light">' + img(a.image_url, 'ภาพบริษัท') + '</div><div class="story"><h2 class="sec-h">เรื่องราวของเรา</h2>' + para(a.story) + '</div></div>' : (safeUrl(a.image_url) ? '<div class="ph light wide">' + img(a.image_url, 'ภาพบริษัท') + '</div>' : ''));
    var tlWrap = $('about-timeline-wrap'); if (tlWrap) tlWrap.style.display = tl.length ? '' : 'none';
    paged('about-timeline', tl, function (x) { return '<div class="tl-i"><div class="tl-y">' + esc(x.year || '') + '</div><div><b>' + esc(x.title) + '</b>' + (x.desc ? '<p>' + esc(x.desc) + '</p>' : '') + '</div></div>'; });
    paged('about-do', svc, function (s) { return '<div class="card svc">' + (gal(s) ? '<div class="svc-img">' + gal(s) + '</div>' : '') + '<h3>' + esc(s.title) + '</h3><p>' + esc(s.desc) + '</p></div>'; });
    socials(c);
  }
  function services(c) {
    paged('svc-blocks', active(c.services), function (s) { return '<div class="card blk"><div class="ph light">' + (gal(s) || img('', s.title)) + '</div><div><h2>' + esc(s.title) + '</h2><p>' + esc(s.desc) + '</p><div class="chips">' + chips(s.chips) + '</div></div></div>'; });
    set('steps', c.process.map(function (p, i) { return '<div class="card step"><div class="n">' + (i + 1) + '</div><b>' + esc(p.t) + '</b><span>' + esc(p.d) + '</span></div>'; }).join(''));
  }
  function contact(c) {
    var k = c.contact, map = safeUrl(k.map_embed_url);
    function row(ic, label, val) { return val ? '<div class="card"><span class="ic">' + icon(IC[ic]) + '</span><div><small>' + label + '</small><b>' + esc(val) + '</b></div></div>' : ''; }
    var q = 'บริษัท บุญรวมการช่าง ' + k.address;
    var mapSrc = map || ('https://maps.google.com/maps?q=' + encodeURIComponent(q) + '&hl=th&z=16&output=embed');
    var mapLink = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(q);
    set('info', row('pin', 'ที่อยู่', k.address) + row('tel', 'โทรศัพท์', k.phone) + row('chat', 'LINE', k.line) + row('mail', 'อีเมล', k.email) + row('clock', 'เวลาทำการ', k.hours) +
      '<div class="card map"><iframe src="' + esc(mapSrc) + '" title="แผนที่ บริษัท บุญรวมการช่าง" loading="lazy" referrerpolicy="no-referrer-when-downgrade"></iframe><div class="map-act"><a class="map-btn" href="' + esc(mapLink) + '" target="_blank" rel="noopener"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-7-5.6-7-11a7 7 0 1 1 14 0c0 5.4-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/></svg>เปิดใน Google Maps<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 17 7M8 7h9v9"/></svg></a></div></div>');
    var lh = $('line-hint'); if (lh) lh.style.display = k.line ? '' : 'none';
    var f = $('cform');
    if (!f) return;
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      var msg = $('fmsg'), btn = f.querySelector('button[type=submit]'), d = {};
      Array.prototype.forEach.call(f.elements, function (el) { if (el.name) d[el.name] = el.value.trim(); });
      if (d.website) return; // honeypot
      if (!d.name || !d.phone) { msg.className = 'msg err'; msg.textContent = 'กรุณากรอกชื่อและเบอร์โทร'; return; }
      if (!CFG.API_URL) { msg.className = 'msg err'; msg.textContent = 'ยังไม่ได้ตั้งค่าระบบรับข้อความ — กรุณาติดต่อทางโทรศัพท์หรือ LINE'; return; }
      btn.disabled = true; msg.className = 'msg'; msg.textContent = 'กำลังส่ง...';
      fetch(CFG.API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'submitContact', payload: d }) })
        .then(function (r) { return r.json(); }).then(function (j) {
          if (!j || !j.ok) throw new Error((j && j.error) || 'ส่งไม่สำเร็จ');
          f.reset(); msg.className = 'msg ok'; msg.textContent = 'ส่งข้อความแล้ว ทีมงานจะติดต่อกลับโดยเร็ว';
        }).catch(function (err) { msg.className = 'msg err'; msg.textContent = 'ส่งไม่สำเร็จ: ' + err.message; })
        .then(function () { btn.disabled = false; });
    });
  }

  // สไลด์แบนเนอร์: เลื่อนเองทุก 6 วินาที หยุดเมื่อเอาเมาส์ชี้/โฟกัส/แท็บถูกซ่อน, ปัดซ้าย-ขวาบนมือถือ, เคารพการตั้งค่าลดการเคลื่อนไหว
  function initSlider(el, steps) {
    if (heroTimer) { clearInterval(heroTimer); heroTimer = null; }
    var n = steps ? steps.length : 0;
    if (!el || n < 2) return;
    var slides = el.querySelectorAll('.slide'), dots = el.querySelectorAll('.sl-dot'), cur = 0, paused = false, x0 = null;
    function show(i) {
      cur = (i + n) % n;
      var bi = steps[cur][0], ii = steps[cur][1];
      Array.prototype.forEach.call(slides, function (s, k) {
        s.classList.toggle('on', k === bi);
        if (k === bi) s.removeAttribute('aria-hidden'); else s.setAttribute('aria-hidden', 'true');
        if (k === bi) Array.prototype.forEach.call(s.querySelectorAll('.im'), function (im, j) { im.classList.toggle('on', j === ii); });
      });
      Array.prototype.forEach.call(dots, function (d, k) { d.classList.toggle('on', k === cur); });
    }
    el.querySelector('.sl-arrow.prev').onclick = function () { show(cur - 1); };
    el.querySelector('.sl-arrow.next').onclick = function () { show(cur + 1); };
    Array.prototype.forEach.call(dots, function (d, k) { d.onclick = function () { show(k); }; });
    el.addEventListener('mouseenter', function () { paused = true; });
    el.addEventListener('mouseleave', function () { paused = false; });
    el.addEventListener('focusin', function () { paused = true; });
    el.addEventListener('focusout', function () { paused = false; });
    el.addEventListener('touchstart', function (e) { x0 = e.touches[0].clientX; }, { passive: true });
    el.addEventListener('touchend', function (e) { if (x0 == null) return; var dx = e.changedTouches[0].clientX - x0; x0 = null; if (Math.abs(dx) > 50) show(cur + (dx < 0 ? 1 : -1)); }, { passive: true });
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    heroTimer = setInterval(function () { if (!paused && !document.hidden) show(cur + 1); }, 5000);
  }
  function render(c) {
    var page = document.body.getAttribute('data-page');
    chrome(c, page);
    if (page === 'home') home(c); else if (page === 'about') aboutPage(c); else if (page === 'services') services(c); else if (page === 'contact') contact(c);
  }
  render(DEFAULTS);
  // โหมดดูตัวอย่าง (ฝังใน CMS): รับข้อมูลที่ยังไม่บันทึกจากหน้าหลังบ้านผ่าน postMessage แล้ววาดใหม่ — ไม่ดึง/ไม่แคชข้อมูลจริง
  var PREVIEW = /[?&]preview=1(&|$)/.test(location.search) && window.parent !== window;
  if (PREVIEW) {
    document.addEventListener('click', function (e) { if (e.target.closest && e.target.closest('a')) e.preventDefault(); });
    window.addEventListener('message', function (e) {
      if (e.source !== window.parent) return;
      var m = e.data || {};
      if (m.type !== 'bk-preview') return;
      if (document.body.getAttribute('data-page') === 'contact') { var f = $('cform'); if (f) f.parentNode.replaceChild(f.cloneNode(true), f); }
      render(merge(DEFAULTS, m.data || {}));
      var a = m.anchor && document.getElementById(String(m.anchor));
      if (a) a.scrollIntoView({ block: 'start' });
    });
    try { window.parent.postMessage({ type: 'bk-ready' }, '*'); } catch (x) { /* ไม่ได้ฝัง */ }
  } else if (CFG.API_URL) {
    // แคชเนื้อหา 5 นาทีในเบราว์เซอร์ — ลดจำนวนครั้งที่เรียก Edge Function (โควต้าฟรีนับตามจำนวนครั้ง)
    var CK = 'bk_site_v1', TTL = 5 * 60 * 1000;
    function apply(data) {
      var c = merge(DEFAULTS, data);
      if (document.body.getAttribute('data-page') === 'contact') { var f = $('cform'); var clone = f && f.cloneNode(true); if (f) f.parentNode.replaceChild(clone, f); }
      render(c);
    }
    var cached = null;
    try { cached = JSON.parse(sessionStorage.getItem(CK) || 'null'); } catch (e) { cached = null; }
    if (cached && cached.t && Date.now() - cached.t < TTL && cached.d) apply(cached.d);
    else fetch(CFG.API_URL + (CFG.API_URL.indexOf('?') < 0 ? '?' : '&') + 'action=getSiteContent').then(function (r) { return r.json(); }).then(function (j) {
      if (j && j.ok && j.data) { try { sessionStorage.setItem(CK, JSON.stringify({ t: Date.now(), d: j.data })); } catch (e) { /* เต็ม/ปิดไว้ ไม่เป็นไร */ } apply(j.data); }
    }).catch(function () { /* ใช้เนื้อหาตั้งต้น */ });
  }
})();
