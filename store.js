// ชั้นข้อมูล: Supabase เมื่อตั้งค่าแล้ว, localStorage เมื่อเป็นโหมดทดลอง
const TZ = "Asia/Bangkok";
const dayKey = (d) => new Date(d).toLocaleDateString("sv-SE", { timeZone: TZ });
const DEFAULT_SETTINGS = { base_url: "", qr_color: "#0f1633", qr_bg: "#ffffff", blocked_domains: "" };

function isBlocked(url, list) {
  const host = new URL(url).hostname.toLowerCase();
  return list.toLowerCase().split(/[,\s]+/).filter(Boolean).some((d) => host === d || host.endsWith("." + d));
}

function createDemoStore() {
  const KEY = "shortqr-demo";
  const read = () => JSON.parse(localStorage.getItem(KEY));
  const write = (db) => localStorage.setItem(KEY, JSON.stringify(db));
  if (!localStorage.getItem(KEY)) {
    const names = [
      ["ตัวอย่าง: แบบฟอร์มสมัคร", "form01", "https://example.com/register"],
      ["ตัวอย่าง: แผนที่ร้าน", "map", "https://example.com/map"],
      ["ตัวอย่าง: เมนูอาหาร", "menu", "https://example.com/menu"],
    ];
    const db = { links: [], clicks: [], qr_codes: [], settings: DEFAULT_SETTINGS };
    names.forEach(([title, code, url], i) => {
      const id = crypto.randomUUID();
      const n = [18, 11, 6][i];
      db.links.push({ id, title, code, url, notes: "", active: true, expires_at: null, click_count: n, created_at: new Date(Date.now() - i * 864e5).toISOString() });
      for (let k = 0; k < n; k++)
        db.clicks.push({ id: i * 100 + k, link_id: id, device: k % 3 ? "มือถือ" : "คอมพิวเตอร์", referrer: k % 2 ? "facebook.com" : "", clicked_at: new Date(Date.now() - ((k * 7 + i * 3) % 13) * 864e5 - k * 6e5).toISOString() });
    });
    db.clicks.sort((a, b) => b.clicked_at.localeCompare(a.clicked_at));
    write(db);
  }
  const insert = (table, row) => {
    const db = read();
    const full = { ...row, id: crypto.randomUUID(), created_at: new Date().toISOString() };
    db[table].unshift(full);
    write(db);
    return full;
  };
  const checkLink = (row, id) => {
    const db = read();
    if (row.code && db.links.some((l) => l.code === row.code && l.id !== id)) throw new Error("CODE_TAKEN");
    if (row.url && isBlocked(row.url, db.settings.blocked_domains)) throw new Error("BLOCKED_DOMAIN");
  };
  return {
    demo: true,
    links: async () => read().links,
    addLink: async (row) => { checkLink(row); return insert("links", { ...row, click_count: 0 }); },
    updateLink: async (id, patch) => {
      checkLink(patch, id);
      const db = read();
      Object.assign(db.links.find((l) => l.id === id), patch);
      write(db);
    },
    deleteLink: async (id) => {
      const db = read();
      db.links = db.links.filter((l) => l.id !== id);
      db.clicks = db.clicks.filter((c) => c.link_id !== id);
      write(db);
    },
    qrs: async () => read().qr_codes,
    addQr: async (row) => insert("qr_codes", row),
    deleteQr: async (id) => { const db = read(); db.qr_codes = db.qr_codes.filter((q) => q.id !== id); write(db); },
    settings: async () => read().settings,
    saveSettings: async (s) => { const db = read(); db.settings = s; write(db); },
    clicks: async (all) => (all ? read().clicks : read().clicks.slice(0, 300)),
    series: async (unit, from) => {
      const out = {};
      for (const c of read().clicks) {
        const d = dayKey(c.clicked_at);
        if (d < from) continue;
        const k = unit === "month" ? d.slice(0, 7) : d;
        out[k] = (out[k] || 0) + 1;
      }
      return out;
    },
  };
}

function createSupabaseStore(cfg) {
  const sb = supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey);
  const ok = ({ data, error }) => {
    if (!error) return data;
    if (error.code === "23505") throw new Error("CODE_TAKEN");
    throw new Error(error.message);
  };
  // Supabase คืนได้ครั้งละ 1,000 แถว จึงต้องดึงเป็นหน้า
  async function all(table, order) {
    const rows = [];
    for (let from = 0; ; from += 1000) {
      const page = ok(await sb.from(table).select("*").order(order, { ascending: false }).order("id").range(from, from + 999));
      rows.push(...page);
      if (page.length < 1000) return rows;
    }
  }
  return {
    demo: false,
    auth: sb.auth,
    links: () => all("links", "created_at"),
    addLink: async (row) => ok(await sb.from("links").insert(row).select().single()),
    updateLink: async (id, patch) => ok(await sb.from("links").update(patch).eq("id", id)),
    deleteLink: async (id) => ok(await sb.from("links").delete().eq("id", id)),
    qrs: () => all("qr_codes", "created_at"),
    addQr: async (row) => ok(await sb.from("qr_codes").insert(row).select().single()),
    deleteQr: async (id) => ok(await sb.from("qr_codes").delete().eq("id", id)),
    settings: async () => ({ ...DEFAULT_SETTINGS, ...ok(await sb.from("settings").select("base_url,qr_color,qr_bg,blocked_domains").maybeSingle()) }),
    saveSettings: async (s) => {
      const { data } = await sb.auth.getSession();
      ok(await sb.from("settings").upsert({ ...s, user_id: data.session.user.id }));
    },
    clicks: async (every) => every ? all("clicks", "clicked_at")
      : ok(await sb.from("clicks").select("*").order("clicked_at", { ascending: false }).limit(300)),
    series: async (unit, from) =>
      Object.fromEntries(ok(await sb.rpc("click_series", { p_unit: unit, p_from: from })).map((r) => [r.bucket, Number(r.n)])),
  };
}
