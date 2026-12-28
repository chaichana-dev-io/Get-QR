const cfg = window.APP_CONFIG;
const $ = (s, el = document) => el.querySelector(s);
const esc = escXml;
const icon = (d) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const LINK_ICON = '<path d="M10 14a4 4 0 0 0 6 0l4-4a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-4 4a4 4 0 0 0 6 6l1-1"/>';
const PAGES = {
  dash: ["แดชบอร์ด", "แดชบอร์ดภาพรวม", '<path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z"/>'],
  create: ["ย่อลิงก์ใหม่", "ย่อลิงก์ใหม่", LINK_ICON],
  qr: ["สร้าง QR Code", "QR Code Studio", '<path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 18h2v2h-2z"/>'],
  links: ["จัดการลิงก์", "จัดการลิงก์ทั้งหมด", '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>'],
  stats: ["สถิติและประวัติคลิก", "สถิติและประวัติคลิก", '<path d="M4 4v16h16M8 14l4-4 3 3 5-6"/>'],
  settings: ["ตั้งค่า", "ตั้งค่า", '<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/>'],
};

let store, state, page = "dash", chartUnit = "day", qrDraft;
const filters = { q: "", status: "", from: "", to: "", log: "" };

// ---------- ตัวช่วย ----------
const fmtTime = (t) => new Date(t).toLocaleString("sv-SE", { timeZone: TZ });
const statusOf = (l) => (l.expires_at && l.expires_at < dayKey(Date.now()) ? "expired" : l.active ? "on" : "off");
const STATUS = { on: "ใช้งานอยู่", off: "ปิดอยู่", expired: "หมดอายุ" };
const statusTag = (l) => `<span class="st-${statusOf(l)}">${STATUS[statusOf(l)]}</span>`;
const shortUrl = (code) => (state.settings.base_url || location.origin + location.pathname.replace(/index\.html$/, "")).replace(/\/*$/, "/") + "?c=" + encodeURIComponent(code);
const btn = (act, id, label, cls = "") => `<button type="button" class="btn small ${cls}" data-act="${act}" data-id="${esc(id)}">${label}</button>`;

let toastTimer;
function toast(text) {
  const t = $("#toast");
  // popover ไม่จำเป็น: ข้อความสำคัญในหน้าต่างซ้อนแสดงในฟอร์มอยู่แล้ว
  t.textContent = text;
  t.classList.add("on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("on"), 2800);
}
function errorText(e) {
  const m = e.message || String(e);
  if (m.includes("CODE_TAKEN")) return "รหัสนี้ถูกใช้แล้ว กรุณาเลือกรหัสอื่น";
  if (m.includes("BLOCKED_DOMAIN")) return "โดเมนนี้อยู่ในรายการที่บล็อกไว้";
  if (m.includes("Invalid login")) return "อีเมลหรือรหัสผ่านไม่ถูกต้อง";
  if (m.includes("Failed to fetch")) return "เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ กรุณาลองใหม่";
  return "เกิดข้อผิดพลาด: " + m;
}
function save(name, blob) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function saveCsv(name, head, rows) {
  // เติม ' หน้าค่าที่ Excel อาจตีความเป็นสูตร
  const cell = (v) => `"${String(v ?? "").replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""')}"`;
  save(name, new Blob(["\ufeff" + [head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n")], { type: "text/csv" }));
}
async function copy(text) {
  try { await navigator.clipboard.writeText(text); toast("คัดลอกแล้ว: " + text); }
  catch { openModal(`<h2>คัดลอกลิงก์นี้</h2><p class="mono">${esc(text)}</p><div class="row"><button class="btn" data-act="close">ปิด</button></div>`); }
}
function randomCode() {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  return Array.from(crypto.getRandomValues(new Uint32Array(6)), (n) => abc[n % abc.length]).join("");
}
function openModal(html) {
  const m = $("#modal");
  m.innerHTML = `<div class="fields">${html}</div>`;
  if (!m.open) m.showModal();
}
const closeModal = () => $("#modal").close();

// ---------- ข้อมูล ----------
async function load() {
  const month = new Date(dayKey(Date.now()).slice(0, 7) + "-01T00:00:00Z");
  month.setUTCMonth(month.getUTCMonth() - 5);
  const [links, qrs, settings, clicks, byDay, byMonth] = await Promise.all([
    store.links(), store.qrs(), store.settings(), store.clicks(),
    store.series("day", dayKey(Date.now() - 13 * 864e5)), store.series("month", month.toISOString().slice(0, 10)),
  ]);
  const days = Array.from({ length: 14 }, (_, i) => dayKey(Date.now() - (13 - i) * 864e5));
  const months = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(month);
    d.setUTCMonth(d.getUTCMonth() + i);
    return d.toISOString().slice(0, 7);
  });
  state = {
    links, qrs, settings, clicks,
    day: days.map((k) => [k.slice(5), byDay[k] || 0]),
    month: months.map((k) => [k, byMonth[k] || 0]),
  };
  qrDraft ||= newQr();
}
const newQr = (over = {}) => ({ type: "url", f: { url: "https://example.com" }, label: "", frame: "round", color: state.settings.qr_color, bg: state.settings.qr_bg, size: 320, logo: "", ...over });

// ---------- หน้าจอ ----------
function lineChart(points) {
  const W = 680, H = 270, L = 36, B = 28, T = 12, R = 24;
  const max = Math.max(1, ...points.map((p) => p[1]));
  const step = Math.ceil(max / 4), top = step * Math.ceil(max / step);
  const x = (i) => L + (i * (W - L - R)) / (points.length - 1);
  const y = (v) => H - B - (v / top) * (H - B - T);
  let grid = "";
  for (let v = 0; v <= top; v += step) grid += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${v}</text>`;
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="กราฟคลิก: ${points.map((p) => p.join(" = ")).join(", ")}">${grid}
    <polyline points="${points.map((p, i) => x(i) + "," + y(p[1])).join(" ")}" fill="none" stroke="var(--brand-text)" stroke-width="2.5"/>
    ${points.map((p, i) => `<circle cx="${x(i)}" cy="${y(p[1])}" r="4" fill="var(--card)" stroke="var(--brand-text)" stroke-width="2"><title>${p[0]}: ${p[1]} คลิก</title></circle><text x="${x(i)}" y="${H - 6}" text-anchor="middle">${p[0]}</text>`).join("")}</svg>`;
}

const views = {
  dash() {
    const s = state, live = s.links.filter((l) => statusOf(l) === "on").length, dead = s.links.filter((l) => statusOf(l) === "expired").length;
    const stat = (n, v, c = "") => `<div class="card"><span class="muted">${n}</span><b style="${c && `color:var(${c})`}">${v.toLocaleString("th-TH")}</b></div>`;
    return `<div class="stats">${stat("ลิงก์ทั้งหมด", s.links.length)}${stat("จำนวนคลิกรวม", s.links.reduce((a, l) => a + l.click_count, 0), "--brand-text")}${stat("QR Code ที่บันทึก", s.qrs.length)}${stat("ลิงก์ที่ใช้งานอยู่", live, "--ok")}${stat("ลิงก์หมดอายุ", dead, "--bad")}</div>
    <section class="card"><div class="head"><h2>สถิติการคลิก</h2><div class="seg"><button data-act="unit" data-id="day" aria-pressed="${chartUnit === "day"}">14 วันล่าสุด</button><button data-act="unit" data-id="month" aria-pressed="${chartUnit === "month"}">6 เดือนล่าสุด</button></div></div>${lineChart(s[chartUnit])}</section>
    <section class="card"><div class="head"><h2>QR Code ล่าสุด</h2><button class="btn small" data-act="go" data-id="qr">สร้าง QR Code</button></div>
      ${s.qrs.length ? `<table>${s.qrs.slice(0, 3).map((q) => `<tr><td class="name">${esc(q.label || QR_TYPES[q.type]?.name)}<br><span class="muted">${fmtTime(q.created_at)}</span></td><td class="num">${btn("qr-open", q.id, "ดู QR")}</td></tr>`).join("")}</table>` : '<p class="empty">ยังไม่มี QR Code ที่บันทึก</p>'}</section>
    <section class="card"><div class="head"><h2>ลิงก์ที่สร้างล่าสุด</h2><button class="btn small" data-act="go" data-id="links">จัดการทั้งหมด</button></div>${linkTable(s.links.slice(0, 5), false)}</section>`;
  },
  create: () => `<section class="card"><div class="head"><h2>สร้างลิงก์สั้นใหม่</h2></div>${linkForm()}</section>`,
  qr() {
    const q = qrDraft, t = QR_TYPES[q.type];
    const field = ([k, label, ph, kind]) => {
      const v = esc(q.f[k] || "");
      if (kind === "textarea") return `<label>${label}<textarea data-f="${k}" placeholder="${ph}">${v}</textarea></label>`;
      if (kind === "link") return `<label>${label}<select data-f="${k}"><option value="">— เลือกลิงก์ —</option>${state.links.map((l) => { const u = shortUrl(l.code); return `<option value="${esc(u)}" ${u === q.f[k] ? "selected" : ""}>${esc(l.title)} (${esc(l.code)})</option>`; }).join("")}</select></label>`;
      return `<label>${label}<input data-f="${k}" type="${kind || "text"}" value="${v}" placeholder="${ph}" autocomplete="off"></label>`;
    };
    const opt = (v, n) => `<option value="${v}" ${q.frame === v ? "selected" : ""}>${n}</option>`;
    return `<div class="two"><section class="card fields"><h2>ออกแบบ QR Code</h2>
      <div class="seg" role="group" aria-label="ประเภทข้อมูล">${Object.entries(QR_TYPES).map(([k, v]) => `<button data-act="qr-type" data-id="${k}" aria-pressed="${k === q.type}">${v.name}</button>`).join("")}</div>
      ${t.fields.map(field).join("")}
      <div class="grid2"><label>ข้อความกำกับใต้ภาพ<input data-o="label" maxlength="60" value="${esc(q.label)}" placeholder="เช่น สแกนเพื่อเปิดลิงก์"></label>
      <label>รูปแบบกรอบ<select data-o="frame">${opt("round", "กรอบมุมโค้ง")}${opt("square", "กรอบเหลี่ยม")}${opt("none", "ไม่มีกรอบ")}</select></label>
      <label>สี QR Code<input type="color" data-o="color" value="${esc(q.color)}"></label><label>สีพื้นหลัง<input type="color" data-o="bg" value="${esc(q.bg)}"></label></div>
      <label><span>ขนาด (px): <span id="qr-size">${q.size}</span></span><input type="range" min="160" max="800" step="20" data-o="size" value="${q.size}"></label>
      <label>โลโก้ตรงกลาง (PNG / JPG / SVG)<input type="file" id="qr-logo" accept="image/png,image/jpeg,image/svg+xml"></label>
      ${q.logo ? '<div class="row"><button class="btn small" data-act="qr-nologo">ลบโลโก้</button></div>' : ""}
      <p class="error" id="qr-error" role="alert"></p>
      <div class="row"><button class="btn primary" data-act="qr-save">บันทึก QR Code</button><button class="btn" data-act="qr-png">ดาวน์โหลด PNG</button><button class="btn" data-act="qr-svg">ดาวน์โหลด SVG</button><button class="btn" data-act="qr-print">พิมพ์</button></div></section>
      <section class="card"><div class="head"><h2>ตัวอย่าง QR Code</h2></div><div class="preview" id="qr-preview"></div></section></div>
      <section class="card"><div class="head"><h2>คลัง QR Code ที่บันทึกไว้</h2><button class="btn small" data-act="csv-qr">ส่งออก CSV</button></div><div class="scroll">${state.qrs.length ? `<table><tr><th>ชื่อกำกับ</th><th>ประเภท</th><th>ข้อมูล</th><th>วันที่สร้าง</th><th></th></tr>${state.qrs.map((r) => `<tr><td class="name">${esc(r.label || "-")}</td><td>${esc(QR_TYPES[r.type]?.name)}</td><td class="url">${r.type === "wifi" ? "••••••" : esc(r.content)}</td><td class="mono">${fmtTime(r.created_at)}</td><td><div class="row">${btn("qr-open", r.id, "ดู/โหลด")}${btn("qr-del", r.id, "ลบ", "danger")}</div></td></tr>`).join("")}</table>` : '<p class="empty">ยังไม่มี QR Code ที่บันทึก</p>'}</div></section>`;
  },
  links: () => `<section class="card"><div class="row filters" style="margin-bottom:12px"><input type="search" data-filter="q" aria-label="ค้นหา" placeholder="ค้นหาชื่อ รหัส หรือ URL…" value="${esc(filters.q)}"><select data-filter="status" aria-label="สถานะ"><option value="">สถานะทั้งหมด</option>${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${filters.status === k ? "selected" : ""}>${v}</option>`).join("")}</select><input type="date" data-filter="from" aria-label="สร้างตั้งแต่วันที่" title="สร้างตั้งแต่วันที่" value="${filters.from}"><input type="date" data-filter="to" aria-label="สร้างถึงวันที่" title="สร้างถึงวันที่" value="${filters.to}"><button class="btn" data-act="csv-links">ส่งออก CSV</button></div><div id="list">${linkTable(filteredLinks(), true)}</div></section>`,
  stats() {
    const top = [...state.links].filter((l) => l.click_count).sort((a, b) => b.click_count - a.click_count).slice(0, 5);
    return `<div class="two"><section class="card"><div class="head"><h2>การคลิกรายวัน (14 วันล่าสุด)</h2></div>${lineChart(state.day)}</section>
    <section class="card"><div class="head"><h2>ลิงก์ยอดนิยม 5 อันดับ</h2></div>${top.map((l) => `<div class="bar"><div><span>${esc(l.title)}</span><b>${l.click_count}</b></div><i style="width:${(l.click_count / top[0].click_count) * 100}%"></i></div>`).join("") || '<p class="empty">ยังไม่มีการคลิก</p>'}</section></div>
    <section class="card"><div class="head"><h2>ประวัติการเข้าถึงลิงก์ <span class="muted">(300 รายการล่าสุด)</span></h2><div class="row"><input style="width:180px" data-filter="log" aria-label="กรองตามรหัสลิงก์" placeholder="กรองตามรหัสลิงก์…" value="${esc(filters.log)}"><button class="btn" data-act="csv-clicks">ส่งออก CSV ทั้งหมด</button></div></div><div class="scroll" id="list">${logTable()}</div></section>`;
  },
  settings() {
    const s = state.settings;
    return `<section class="card" style="max-width:720px"><form id="settings-form"><h2>ตั้งค่าระบบ</h2>
      <label>Base URL ของลิงก์สั้น (เว้นว่าง = ใช้ที่อยู่เว็บนี้)<input type="url" name="base_url" value="${esc(s.base_url)}" placeholder="https://go.example.com"></label>
      <p class="muted">ตัวอย่างลิงก์สั้นตอนนี้: <span class="mono">${esc(shortUrl("abc123"))}</span></p>
      <div class="grid2"><label>สี QR Code เริ่มต้น<input type="color" name="qr_color" value="${esc(s.qr_color)}"></label><label>สีพื้นหลังเริ่มต้น<input type="color" name="qr_bg" value="${esc(s.qr_bg)}"></label></div>
      <label>โดเมนที่บล็อกไม่ให้ย่อลิงก์ (คั่นด้วยจุลภาค)<textarea name="blocked_domains" placeholder="bad.example, spam.example">${esc(s.blocked_domains)}</textarea></label>
      <p class="error" role="alert"></p><div class="row"><button class="btn primary">บันทึกการตั้งค่า</button></div></form></section>`;
  },
};

function linkForm(l) {
  return `<form id="link-form" data-id="${l?.id || ""}"><label>URL ปลายทาง *<input name="url" type="url" required maxlength="4000" placeholder="https://example.com/your-long-url" value="${esc(l?.url)}"></label>
    <div class="grid2"><label>ชื่อกำกับลิงก์<input name="title" maxlength="200" placeholder="เช่น แบบฟอร์มสมัครกิจกรรม" value="${esc(l?.title)}"></label>
    <label>กำหนดรหัสเอง<input name="code" pattern="[A-Za-z0-9_\\-]{3,32}" title="a-z, 0-9, _ และ - ความยาว 3-32 ตัว" placeholder="เว้นว่างเพื่อสุ่มอัตโนมัติ" value="${esc(l?.code)}"></label>
    <label>วันหมดอายุ (ไม่บังคับ)<input name="expires_at" type="date" value="${l?.expires_at || ""}"></label>
    <label>สถานะ<select name="active"><option value="1">เปิดใช้งาน</option><option value="" ${l && !l.active ? "selected" : ""}>ปิดไว้ก่อน</option></select></label></div>
    <label>หมายเหตุเพิ่มเติม<textarea name="notes" maxlength="2000" placeholder="รายละเอียดเพิ่มเติมสำหรับการค้นหา">${esc(l?.notes)}</textarea></label>
    <p class="error" role="alert"></p><div class="row"><button class="btn primary">${l ? "บันทึก" : "สร้างลิงก์สั้น"}</button>${l ? '<button type="button" class="btn" data-act="close">ยกเลิก</button>' : '<button type="reset" class="btn">ล้างฟอร์ม</button>'}</div></form>`;
}
function linkTable(rows, full) {
  if (!rows.length) return '<p class="empty">ไม่พบลิงก์</p>';
  return `<div class="scroll"><table><tr><th>ชื่อรายการ</th><th>ลิงก์สั้น</th><th>URL ปลายทาง</th><th>สถานะ</th><th class="num">คลิก</th>${full ? "<th>วันหมดอายุ</th>" : ""}<th>จัดการ</th></tr>${rows.map((l) => `<tr><td class="name">${esc(l.title)}</td><td class="mono code">${esc(l.code)}</td><td class="url" title="${esc(l.url)}">${esc(l.url)}</td><td>${statusTag(l)}</td><td class="num">${l.click_count}</td>${full ? `<td class="mono">${l.expires_at || "-"}</td>` : ""}<td><div class="row">${btn("copy", l.id, "คัดลอก")}${full ? btn("detail", l.id, "รายละเอียด") + btn("link-qr", l.id, "QR") + btn("edit", l.id, "แก้ไข") + btn("toggle", l.id, l.active ? "ปิด" : "เปิด") + btn("del", l.id, "ลบ", "danger") : ""}</div></td></tr>`).join("")}</table></div>`;
}
function filteredLinks() {
  const q = filters.q.trim().toLowerCase();
  return state.links.filter((l) => {
    const d = dayKey(l.created_at);
    return (!q || [l.title, l.code, l.url, l.notes].join(" ").toLowerCase().includes(q)) && (!filters.status || statusOf(l) === filters.status) && (!filters.from || d >= filters.from) && (!filters.to || d <= filters.to);
  });
}
function clickRows(clicks) {
  const map = new Map(state.links.map((l) => [l.id, l]));
  return clicks.map((c) => [fmtTime(c.clicked_at), map.get(c.link_id)?.code || "", map.get(c.link_id)?.title || "", c.device, c.referrer || "เข้าโดยตรง"]);
}
function logTable() {
  const rows = clickRows(state.clicks).filter((r) => r[1].toLowerCase().includes(filters.log.trim().toLowerCase()));
  return rows.length ? `<table><tr><th>วันและเวลา</th><th>รหัสลิงก์</th><th>ชื่อรายการ</th><th>อุปกรณ์</th><th>แหล่งที่มา</th></tr>${rows.map((r) => `<tr><td class="mono">${r[0]}</td><td class="mono code">${esc(r[1])}</td><td>${esc(r[2])}</td><td>${esc(r[3])}</td><td>${esc(r[4])}</td></tr>`).join("")}</table>` : '<p class="empty">ยังไม่มีประวัติการคลิก</p>';
}

const qrContent = () => QR_TYPES[qrDraft.type].build(qrDraft.f).trim();
function drawQr() {
  const box = $("#qr-preview"), c = qrContent();
  $("#qr-error").textContent = "";
  if (!c) { box.innerHTML = '<p class="muted">กรอกข้อมูลเพื่อดูตัวอย่าง</p>'; return ""; }
  try {
    const svg = qrSvg(c, qrDraft);
    box.innerHTML = svg + (qrDraft.type === "wifi" ? "" : `<span class="mono muted">${esc(c)}</span>`);
    return svg;
  } catch {
    box.innerHTML = "";
    $("#qr-error").textContent = "ข้อมูลยาวเกินกว่าที่ QR Code รองรับ";
    return "";
  }
}

function render() {
  $("#app").innerHTML = `<div class="shell"><aside class="side"><div class="logo"><span>${icon(LINK_ICON)}</span>${esc(cfg.appName)}</div>
    <nav aria-label="เมนูหลัก">${Object.entries(PAGES).map(([k, p]) => `<button data-act="go" data-id="${k}" ${k === page ? 'aria-current="page"' : ""}>${icon(p[2])}${p[0]}</button>`).join("")}</nav>
    <footer><button class="btn small" data-act="theme">มืด / สว่าง</button>${store.demo ? "" : '<button class="btn small" data-act="logout">ออกจากระบบ</button>'}</footer></aside>
    <div>${store.demo ? '<div class="demo">โหมดทดลอง: ข้อมูลอยู่ในเบราว์เซอร์นี้เท่านั้น คนอื่นเปิดลิงก์สั้นไม่ได้จนกว่าจะเชื่อม Supabase</div>' : ""}
    <header class="top"><h1>${PAGES[page][1]}</h1><div class="row"><button class="btn" data-act="refresh">รีเฟรช</button><button class="btn primary" data-act="go" data-id="create">+ สร้างลิงก์สั้น</button></div></header>
    <main>${views[page]()}</main></div></div>`;
  if (page === "qr") drawQr();
}
function go(p) { page = p; render(); scrollTo(0, 0); }
async function reload() { await load(); render(); }

function confirmDelete(name, run) {
  openModal(`<h2>ลบ “${esc(name)}” ใช่ไหม</h2><p>ลบแล้วกู้คืนไม่ได้</p><div class="row"><button class="btn primary" id="yes">ลบ</button><button class="btn" data-act="close">ยกเลิก</button></div>`);
  $("#yes").onclick = async (e) => {
    e.target.disabled = true;
    try { await run(); closeModal(); await reload(); toast("ลบแล้ว"); }
    catch (err) { closeModal(); toast(errorText(err)); }
  };
}

// ---------- ปุ่มต่าง ๆ ----------
const actions = {
  go, close: closeModal,
  theme() { setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark"); },
  refresh: async () => { await reload(); toast("อัปเดตข้อมูลแล้ว"); },
  logout: () => store.auth.signOut(),
  unit(u) { chartUnit = u; render(); },
  copy: (id) => copy(shortUrl(link(id).code)),
  detail(id) {
    const l = link(id);
    openModal(`<h2>${esc(l.title)}</h2><dl><dt>ลิงก์สั้น</dt><dd><a class="code" href="${esc(shortUrl(l.code))}" target="_blank" rel="noopener">${esc(shortUrl(l.code))}</a></dd><dt>ปลายทาง</dt><dd>${esc(l.url)}</dd><dt>สถานะ</dt><dd>${statusTag(l)}</dd><dt>คลิก</dt><dd>${l.click_count}</dd><dt>สร้างเมื่อ</dt><dd>${fmtTime(l.created_at)}</dd><dt>หมดอายุ</dt><dd>${l.expires_at || "-"}</dd><dt>หมายเหตุ</dt><dd>${esc(l.notes || "-")}</dd></dl><div class="row">${btn("copy", id, "คัดลอก")}${btn("link-qr", id, "สร้าง QR")}<button class="btn small" data-act="close">ปิด</button></div>`);
  },
  "link-qr"(id) {
    const l = link(id);
    if ($("#modal").open) closeModal();
    qrDraft = newQr({ type: "short", f: { url: shortUrl(l.code) }, label: l.title.slice(0, 60) });
    go("qr");
  },
  edit: (id) => openModal(`<h2>แก้ไขลิงก์</h2>${linkForm(link(id))}`),
  toggle: async (id) => { await store.updateLink(id, { active: !link(id).active }); await reload(); },
  del: (id) => confirmDelete(link(id).title, () => store.deleteLink(id)),
  "qr-type"(t) { qrDraft.type = t; qrDraft.f = {}; render(); },
  "qr-nologo"() { qrDraft.logo = ""; render(); },
  "qr-open"(id) {
    const q = state.qrs.find((x) => x.id === id);
    qrDraft = newQr({ ...structuredClone(q.options), type: q.type, label: q.label });
    go("qr");
  },
  "qr-del"(id) { const q = state.qrs.find((x) => x.id === id); confirmDelete(q.label || "QR Code", () => store.deleteQr(id)); },
  "qr-save": async () => {
    if (!needQr()) return;
    const { type, label, ...options } = qrDraft;
    await store.addQr({ type, label, content: qrContent(), options });
    await reload();
    toast("บันทึก QR Code แล้ว");
  },
  "qr-png": async () => { const s = needQr(); if (s) save("qrcode.png", await svgToPng(s)); },
  "qr-svg"() { const s = needQr(); if (s) save("qrcode.svg", new Blob([s], { type: "image/svg+xml" })); },
  "qr-print"() { if (needQr()) print(); },
  "csv-qr": () => saveCsv("qrcodes.csv", ["ชื่อกำกับ", "ประเภท", "ข้อมูล", "วันที่สร้าง"], state.qrs.map((q) => [q.label, q.type, q.content, fmtTime(q.created_at)])),
  "csv-links": () => saveCsv("links.csv", ["ชื่อ", "ลิงก์สั้น", "ปลายทาง", "สถานะ", "คลิก", "หมดอายุ", "สร้างเมื่อ", "หมายเหตุ"], filteredLinks().map((l) => [l.title, shortUrl(l.code), l.url, STATUS[statusOf(l)], l.click_count, l.expires_at, fmtTime(l.created_at), l.notes])),
  "csv-clicks": async () => saveCsv("clicks.csv", ["วันและเวลา", "รหัส", "ชื่อ", "อุปกรณ์", "แหล่งที่มา"], clickRows(await store.clicks(true))),
};
const link = (id) => state.links.find((l) => l.id === id);
function needQr() {
  const svg = drawQr();
  if (!svg && !$("#qr-error").textContent) $("#qr-error").textContent = "กรุณากรอกข้อมูลก่อน";
  return svg;
}
function setTheme(t) { document.documentElement.dataset.theme = t; localStorage.setItem("theme", t); }

document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-act]");
  if (!b) return;
  b.disabled = true;
  try { await actions[b.dataset.act](b.dataset.id); } catch (err) { toast(errorText(err)); }
  b.disabled = false;
});
document.addEventListener("input", (e) => {
  const { f, o, filter } = e.target.dataset;
  if (filter) {
    filters[filter] = e.target.value;
    $("#list").innerHTML = page === "stats" ? logTable() : linkTable(filteredLinks(), true);
  } else if (f || o) {
    if (f) qrDraft.f[f] = e.target.value;
    else qrDraft[o] = e.target.value;
    if (o === "size") $("#qr-size").textContent = e.target.value;
    drawQr();
  }
});
document.addEventListener("change", async (e) => {
  if (e.target.id !== "qr-logo" || !e.target.files[0]) return;
  try { qrDraft.logo = await readLogo(e.target.files[0]); render(); } catch (err) { toast(errorText(err)); }
});

const submits = {
  async "link-form"(d, form) {
    const url = d.url.trim();
    if (!/^https?:\/\//i.test(url)) throw new Error("URL ต้องขึ้นต้นด้วย http:// หรือ https://");
    const row = { url, title: d.title.trim() || new URL(url).hostname, code: d.code.trim() || randomCode(), expires_at: d.expires_at || null, active: !!d.active, notes: d.notes.trim() };
    if (form.dataset.id) {
      await store.updateLink(form.dataset.id, row);
      closeModal();
      await reload();
      return toast("บันทึกแล้ว");
    }
    const made = await store.addLink(row);
    await reload();
    openModal(`<h2>สร้างลิงก์สั้นแล้ว</h2><p class="mono code">${esc(shortUrl(made.code))}</p><div class="row">${btn("copy", made.id, "คัดลอก", "primary")}${btn("link-qr", made.id, "สร้าง QR Code")}<button class="btn small" data-act="close">ปิด</button></div>`);
  },
  async "settings-form"(d) {
    if (d.base_url && !/^https?:\/\//i.test(d.base_url)) throw new Error("Base URL ต้องขึ้นต้นด้วย http:// หรือ https://");
    await store.saveSettings({ base_url: d.base_url.trim(), qr_color: d.qr_color, qr_bg: d.qr_bg, blocked_domains: d.blocked_domains.trim() });
    qrDraft = null;
    await reload();
    toast("บันทึกการตั้งค่าแล้ว");
  },
  async "login-form"(d) {
    const { error } = await store.auth.signInWithPassword({ email: d.email, password: d.password });
    if (error) throw error;
  },
};
document.addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.target, err = $(".error", form), b = $("button:not([type])", form);
  err.textContent = "";
  b.disabled = true;
  try { await submits[form.id](Object.fromEntries(new FormData(form)), form); } catch (x) { err.textContent = errorText(x); }
  b.disabled = false;
});

// ---------- เริ่มทำงาน ----------
function renderLogin() {
  $("#app").innerHTML = `<div class="login"><section class="card"><form id="login-form"><h1>${esc(cfg.appName)}</h1><p class="muted">เข้าสู่ระบบเพื่อจัดการลิงก์ของคุณ</p>
    <label>อีเมล<input name="email" type="email" required autocomplete="username"></label><label>รหัสผ่าน<input name="password" type="password" required autocomplete="current-password"></label>
    <p class="error" role="alert"></p><button class="btn primary">เข้าสู่ระบบ</button></form></section></div>`;
}
async function start() {
  try { await reload(); }
  catch (e) { $("#app").innerHTML = `<div class="login"><section class="card fields"><h1>โหลดข้อมูลไม่สำเร็จ</h1><p>${esc(errorText(e))}</p><p class="muted">ตรวจว่ารัน schema.sql แล้ว และค่าใน config.js ถูกต้อง</p><button class="btn" onclick="location.reload()">ลองใหม่</button></section></div>`; }
}
if (!window.IS_REDIRECT) {
  document.title = cfg.appName;
  setTheme(localStorage.getItem("theme") || "light");
  if (cfg.supabaseUrl && cfg.supabaseKey) {
    store = createSupabaseStore(cfg);
    let current;
    store.auth.onAuthStateChange((_, session) => {
      const id = session?.user.id || null;
      if (id === current) return;
      current = id;
      state = qrDraft = null;
      // หน่วงออกจาก callback ตามข้อกำหนดของ supabase-js
      setTimeout(() => (id ? start() : renderLogin()));
    });
  } else {
    store = createDemoStore();
    start();
  }
}
