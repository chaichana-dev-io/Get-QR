// เปิดด้วย ?c=รหัส → ส่งต่อไปปลายทางทันที โดยไม่โหลดหน้าแอป
(() => {
  const code = new URLSearchParams(location.search).get("c");
  if (!code) return;
  window.IS_REDIRECT = true;
  const cfg = window.APP_CONFIG;
  const ua = navigator.userAgent;
  const device = /iPad|Tablet/i.test(ua) ? "แท็บเล็ต" : /Mobi|Android|iPhone/i.test(ua) ? "มือถือ" : "คอมพิวเตอร์";
  let referrer = "";
  try { referrer = document.referrer ? new URL(document.referrer).hostname : ""; } catch {}

  const messages = {
    not_found: "ไม่พบลิงก์นี้",
    inactive: "ลิงก์นี้ถูกปิดใช้งาน",
    expired: "ลิงก์นี้หมดอายุแล้ว",
    error: "เชื่อมต่อไม่สำเร็จ กรุณาลองใหม่อีกครั้ง",
  };
  function show(text) {
    const put = () => {
      document.body.className = "redirect-page";
      const p = document.createElement("p");
      p.textContent = text;
      document.body.replaceChildren(p);
    };
    document.body ? put() : addEventListener("DOMContentLoaded", put);
  }

  function resolveDemo() {
    const db = JSON.parse(localStorage.getItem("shortqr-demo-2") || "{}");
    const link = (db.links || []).find((l) => l.code === code);
    if (!link) return { status: "not_found" };
    if (!link.active) return { status: "inactive" };
    const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Bangkok" });
    if (link.expires_at && link.expires_at < today) return { status: "expired" };
    link.click_count++;
    db.clicks.unshift({ id: Date.now(), link_id: link.id, device, referrer, clicked_at: new Date().toISOString() });
    localStorage.setItem("shortqr-demo-2", JSON.stringify(db));
    return { status: "ok", url: link.url };
  }

  async function resolveLive() {
    const res = await fetch(cfg.supabaseUrl.replace(/\/$/, "") + "/rest/v1/rpc/resolve_link", {
      method: "POST",
      headers: { apikey: cfg.supabaseKey, "Content-Type": "application/json" },
      body: JSON.stringify({ p_code: code, p_device: device, p_referrer: referrer }),
    });
    if (!res.ok) throw new Error("HTTP " + res.status);
    return res.json();
  }

  show("กำลังพาไปยังปลายทาง…");
  Promise.resolve()
    .then(() => (cfg.supabaseUrl && cfg.supabaseKey ? resolveLive() : resolveDemo()))
    .then((r) => {
      if (r.status === "ok" && /^https?:\/\//i.test(r.url)) location.replace(r.url);
      else show(messages[r.status] || messages.error);
    })
    .catch(() => show(messages.error));
})();
