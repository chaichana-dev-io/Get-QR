// Edge Function: ให้ admin สร้างบัญชีผู้ใช้
// ทำงานบนเซิร์ฟเวอร์ของ Supabase เพราะต้องใช้ service role key ซึ่งห้ามอยู่ในหน้าเว็บ
// Supabase ใส่ตัวแปร SUPABASE_URL และ SUPABASE_SERVICE_ROLE_KEY ให้เอง
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply(405, { error: "METHOD" });

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // ตรวจผู้เรียกทุกครั้ง: ต้องล็อกอินจริงและเป็น admin
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer /i, "");
  const { data: caller } = await db.auth.getUser(token);
  if (!caller?.user) return reply(401, { error: "NOT_ADMIN" });
  const { data: profile } = await db.from("profiles").select("role").eq("user_id", caller.user.id).maybeSingle();
  if (profile?.role !== "admin") return reply(403, { error: "NOT_ADMIN" });

  const body = await req.json().catch(() => null);
  const email = String(body?.email ?? "").trim();
  const password = String(body?.password ?? "");
  const role = body?.role;
  if (!/^\S+@\S+\.\S+$/.test(email) || password.length < 8 || !["viewer", "user"].includes(role)) {
    return reply(400, { error: "BAD_INPUT" });
  }

  const { data: made, error } = await db.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) return reply(400, { error: error.message });

  const { data: updated, error: roleError } = await db.from("profiles").update({ role }).eq("user_id", made.user.id).select("user_id");
  if (roleError || !updated?.length) {
    await db.auth.admin.deleteUser(made.user.id);
    return reply(500, { error: "ROLE_FAILED" });
  }
  return reply(200, { ok: true });
});
