// สร้าง QR เป็น SVG เอง เพื่อใส่กรอบ ข้อความ และโลโก้ได้
const escXml = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const QR_TYPES = {
  url: { name: "URL", fields: [["url", "URL ปลายทาง", "https://example.com", "url"]], build: (f) => f.url },
  short: { name: "ลิงก์สั้น", fields: [["url", "เลือกลิงก์สั้น", "", "link"]], build: (f) => f.url },
  text: { name: "ข้อความ", fields: [["text", "ข้อความ", "พิมพ์ข้อความ", "textarea"]], build: (f) => f.text },
  wifi: {
    name: "Wi-Fi",
    fields: [["ssid", "ชื่อเครือข่าย (SSID)", "MyWiFi"], ["pass", "รหัสผ่าน Wi-Fi (เว้นว่างถ้าไม่มี)", ""]],
    build: (f) => {
      const e = (s) => (s || "").replace(/([\\;,:"])/g, "\\$1");
      return f.ssid ? `WIFI:T:${f.pass ? "WPA" : "nopass"};S:${e(f.ssid)};${f.pass ? `P:${e(f.pass)};` : ""};` : "";
    },
  },
  tel: { name: "โทรศัพท์", fields: [["tel", "เบอร์โทรศัพท์", "0812345678", "tel"]], build: (f) => (f.tel ? "tel:" + f.tel.replace(/[^\d+]/g, "") : "") },
  email: {
    name: "อีเมล",
    fields: [["to", "อีเมลผู้รับ", "name@example.com", "email"], ["subject", "หัวข้อ", ""]],
    build: (f) => (f.to ? `mailto:${f.to}${f.subject ? "?subject=" + encodeURIComponent(f.subject) : ""}` : ""),
  },
  geo: {
    name: "พิกัดแผนที่",
    fields: [["lat", "ละติจูด", "13.7563"], ["lng", "ลองจิจูด", "100.5018"]],
    build: (f) => (f.lat && f.lng ? `https://www.google.com/maps?q=${encodeURIComponent(f.lat + "," + f.lng)}` : ""),
  },
};

function qrSvg(content, o) {
  qrcode.stringToBytes = qrcode.stringToBytesFuncs["UTF-8"];
  const qr = qrcode(0, o.logo ? "H" : "M");
  qr.addData(content);
  qr.make();
  const n = qr.getModuleCount();
  const quiet = 4, size = Number(o.size) || 320, cell = size / (n + quiet * 2);
  const cap = o.label ? 40 : 0;
  const stroke = o.frame === "none" ? 0 : 5;
  const w = size + stroke * 2, h = size + cap + stroke * 2;
  let d = "";
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + quiet} ${r + quiet}h1v1h-1z`;
  const frame = `<rect x="${stroke / 2}" y="${stroke / 2}" width="${w - stroke}" height="${h - stroke}" rx="${o.frame === "round" ? 20 : 0}" fill="${escXml(o.bg)}"${stroke ? ` stroke="${escXml(o.color)}" stroke-width="${stroke}"` : ""}/>`;
  const box = size * 0.2, at = stroke + (size - box) / 2;
  const logo = o.logo
    ? `<rect x="${at - 5}" y="${at - 5}" width="${box + 10}" height="${box + 10}" rx="8" fill="${escXml(o.bg)}"/><image href="${escXml(o.logo)}" x="${at}" y="${at}" width="${box}" height="${box}"/>` : "";
  const text = o.label
    ? `<text x="${w / 2}" y="${stroke + size + 18}" text-anchor="middle" font-family="Anuphan, 'Leelawadee UI', Tahoma, sans-serif" font-size="${Math.min(20, (size * 1.7) / o.label.length)}" font-weight="600" fill="${escXml(o.color)}">${escXml(o.label)}</text>` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="QR Code">${frame}<path transform="translate(${stroke} ${stroke}) scale(${cell})" d="${d}" fill="${escXml(o.color)}" shape-rendering="crispEdges"/>${logo}${text}</svg>`;
}

function loadImage(src) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => rej(new Error("อ่านไฟล์รูปไม่ได้"));
    img.src = src;
  });
}

async function svgToPng(svg) {
  const img = await loadImage("data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg));
  const cv = document.createElement("canvas");
  cv.width = img.width * 2; cv.height = img.height * 2;
  cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
  return new Promise((r) => cv.toBlob(r, "image/png"));
}

// ย่อโลโก้เป็น PNG ขนาดเล็ก ทำให้ไฟล์ SVG ที่มีสคริปต์ไม่ติดมาด้วย
async function readLogo(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const s = 200, cv = document.createElement("canvas");
    cv.width = cv.height = s;
    const iw = img.width || s, ih = img.height || s, k = s / Math.max(iw, ih);
    cv.getContext("2d").drawImage(img, (s - iw * k) / 2, (s - ih * k) / 2, iw * k, ih * k);
    return cv.toDataURL("image/png");
  } finally { URL.revokeObjectURL(url); }
}
