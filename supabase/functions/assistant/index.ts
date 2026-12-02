// Supabase Edge Function «assistant» — وسيط آمن بين لوحة التحكم (main.html ← assistant.js) و Claude API.
// • المفتاح ANTHROPIC_API_KEY في Supabase Secrets فقط، لا يصل للمتصفح أبدًا.
// • يقبل فقط حساب صاحب الاستوديو (نفس دخول لوحة التحكم)، ويحدّ عدد الرسائل في الساعة، ويسجّل التوكنز في assistant_usage.
// • لا يرى بيانات الاستوديو: الأدوات تُنفَّذ في المتصفح، ويصل هنا فقط ما ترجعه الأدوات ضمن المحادثة.
// • الرد يُبث للمتصفح كأحداث SSE: {t:'d',x} نص · {t:'tool',n} بداية أداة · {t:'fb'} تحويل لنموذج بديل · {t:'end',...} · {t:'err',code}.
//
// المتغيرات (Supabase → Edge Functions → Secrets):
//   ANTHROPIC_API_KEY (إجباري) · ASSISTANT_MODEL (claude-sonnet-5-5) · ASSISTANT_EFFORT (medium)
//   ASSISTANT_HOURLY_LIMIT (60) · ASSISTANT_FALLBACK (default | off) · OWNER_EMAIL · ALLOWED_ORIGINS (بفواصل)
import Anthropic from "npm:@anthropic-ai/sdk@1.14.0";
import { SYSTEM_PROMPT, TOOLS } from "./prompt.ts";

const env = (k: string, d = "") => Deno.env.get(k) ?? d;
const MODEL = env("ASSISTANT_MODEL", "claude-sonnet-5-5");
const EFFORT = env("ASSISTANT_EFFORT", "medium") as "low" | "medium" | "high" | "xhigh" | "max";
const LIMIT = Math.max(1, +env("ASSISTANT_HOURLY_LIMIT", "60") || 60);
const FALLBACK = env("ASSISTANT_FALLBACK", "default") !== "off";
const OWNER = env("OWNER_EMAIL", "ihasanshuaib@gmail.com").trim().toLowerCase();
const ORIGINS = env("ALLOWED_ORIGINS", "https://shuaib-studio.vercel.app,http://localhost:8000,http://127.0.0.1:8000")
  .split(",").map((s) => s.trim()).filter(Boolean);
const SB_URL = env("SUPABASE_URL");
const SB_ANON = env("SUPABASE_ANON_KEY");
const MAX_ROUNDS = 8;          // جولات الأدوات؛ الجولة 8 تُجبر على إجابة نهائية بلا أدوات
const MAX_BODY = 400_000;      // حجم المحادثة المرسلة (بايت)

const client = new Anthropic({ apiKey: env("ANTHROPIC_API_KEY"), maxRetries: 2 });

function cors(origin: string): Record<string, string> {
  const ok = ORIGINS.includes(origin);
  return {
    "Access-Control-Allow-Origin": ok ? origin : ORIGINS[0] || "",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}
const json = (status: number, body: unknown, h: Record<string, string>) =>
  new Response(JSON.stringify(body), { status, headers: { ...h, "Content-Type": "application/json" } });

// التاريخ والوقت في البحرين + تقويم 14 يومًا (حتى يفهم «الخميس الجاي» و«آخر الشهر» بدقة)
const AR_DAYS = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const EN_DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
function nowBlock(): string {
  const b = new Date(Date.now() + 3 * 36e5); // UTC+3 بلا توقيت صيفي
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const hh = String(b.getUTCHours()).padStart(2, "0"), mm = String(b.getUTCMinutes()).padStart(2, "0");
  const cal: string[] = [];
  for (let i = 0; i < 14; i++) {
    const d = new Date(b.getTime() + i * 864e5);
    cal.push(`${iso(d)} ${EN_DAYS[d.getUTCDay()]} ${AR_DAYS[d.getUTCDay()]}${i === 0 ? " (today)" : i === 1 ? " (tomorrow)" : ""}`);
  }
  const last = new Date(Date.UTC(b.getUTCFullYear(), b.getUTCMonth() + 1, 0));
  return `Now in Bahrain: ${iso(b)} ${EN_DAYS[b.getUTCDay()]} (${AR_DAYS[b.getUTCDay()]}), ${hh}:${mm} (24h, UTC+3).\n` +
    `This month: ${iso(b).slice(0, 8)}01 to ${iso(last)}.\nNext 14 days:\n${cal.join("\n")}`;
}

// إزالة كتل التفكير/الأدوات التي سبقت تحويلًا لنموذج بديل في منتصف الرد (حسب قواعد إرجاع الرد بعد الـfallback)
// deno-lint-ignore no-explicit-any
function cleanHistory(messages: any[]) {
  return messages.map((m) => {
    if (m.role !== "assistant" || !Array.isArray(m.content)) return m;
    const last = m.content.map((b: { type: string }) => b.type).lastIndexOf("fallback");
    if (last < 0) return m;
    const keep = new Set(["text", "fallback", "server_tool_use", "web_search_tool_result"]);
    return { ...m, content: m.content.filter((b: { type: string }, i: number) => i >= last || keep.has(b.type)) };
  });
}

Deno.serve(async (req) => {
  const H = cors(req.headers.get("origin") || "");
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: H });
  if (req.method !== "POST") return json(405, { error: "method" }, H);
  if (!env("ANTHROPIC_API_KEY")) return json(500, { error: "config", msg: "ANTHROPIC_API_KEY is not set" }, H);

  // ── 1) الهوية: صاحب الاستوديو فقط ──
  const auth = req.headers.get("authorization") || "";
  const apikey = req.headers.get("apikey") || SB_ANON;
  if (!/^Bearer\s+\S+/.test(auth)) return json(401, { error: "auth" }, H);
  let email = "";
  try {
    const u = await fetch(`${SB_URL}/auth/v1/user`, { headers: { apikey, Authorization: auth } });
    if (!u.ok) return json(401, { error: "auth" }, H);
    email = String((await u.json()).email || "").toLowerCase();
  } catch { return json(502, { error: "server" }, H); }
  if (email !== OWNER) return json(403, { error: "forbidden" }, H);
  const db = (path: string, init: RequestInit = {}) =>
    fetch(`${SB_URL}/rest/v1/${path}`, { ...init, headers: { apikey, Authorization: auth, "Content-Type": "application/json", ...(init.headers || {}) } });

  // ── 2) الطلب ──
  const raw = await req.text();
  if (raw.length > MAX_BODY) return json(413, { error: "too_long" }, H);
  // deno-lint-ignore no-explicit-any
  let body: any;
  try { body = JSON.parse(raw); } catch { return json(400, { error: "bad_request" }, H); }
  const round = Math.floor(+body.round || 0);
  const messages = body.messages;
  if (!Array.isArray(messages) || !messages.length || messages.length > 200 || round < 0 || round > MAX_ROUNDS)
    return json(400, { error: "bad_request" }, H);

  // ── 3) حدّ الاستخدام: عدد الرسائل (الجولة 0 = رسالة جديدة) في آخر ساعة ──
  if (round === 0) {
    try {
      const since = new Date(Date.now() - 36e5).toISOString();
      const r = await db(`assistant_usage?select=id&email=eq.${encodeURIComponent(email)}&round=eq.0&at=gte.${since}&order=at.asc`,
        { headers: { Prefer: "count=exact", Range: "0-0" } });
      if (r.ok) {
        const n = +((r.headers.get("content-range") || "").split("/")[1] || 0);
        if (n >= LIMIT) {
          const first = (await r.json())[0];
          const wait = first ? Math.max(1, Math.ceil((Date.parse(first.at || since) + 36e5 - Date.now()) / 6e4)) : 60;
          return json(429, { error: "limit", limit: LIMIT, retry_min: wait }, H);
        }
      } else if (r.status === 404) {
        return json(500, { error: "setup", msg: "Run supabase/assistant.sql first" }, H);
      }
    } catch { /* السجل غير متاح مؤقتًا — لا نمنع المالك */ }
  }

  // ── 4) Claude: بث الرد ──
  const enc = new TextEncoder();
  const t0 = Date.now();
  const final = round >= MAX_ROUNDS;
  let st: ReturnType<typeof client.beta.messages.stream> | null = null;
  const stream = new ReadableStream({
    async start(ctrl) {
      const send = (o: unknown) => { try { ctrl.enqueue(enc.encode(`data: ${JSON.stringify(o)}\n\n`)); } catch { /* أُغلق */ } };
      try {
        st = client.beta.messages.stream({
          model: MODEL,
          max_tokens: 8000,
          system: [
            { type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } },   // الأدوات + التعليمات: مخزّنة مؤقتًا
            { type: "text", text: nowBlock() },                                              // متغيّر: بعد نقطة التخزين
          ],
          tools: TOOLS as Anthropic.Beta.BetaTool[],
          tool_choice: final ? { type: "none" } : { type: "auto" },
          messages: cleanHistory(messages),
          output_config: { effort: EFFORT },
          cache_control: { type: "ephemeral" },                                              // المحادثة نفسها بين الجولات
          ...(FALLBACK ? { betas: ["server-side-fallback-2026-07-01" as const], fallbacks: "default" as const } : {}),
        });
        for await (const ev of st) {
          if (ev.type === "content_block_delta" && ev.delta.type === "text_delta") send({ t: "d", x: ev.delta.text });
          else if (ev.type === "content_block_start") {
            const b = ev.content_block as { type: string; name?: string };
            if (b.type === "tool_use") send({ t: "tool", n: b.name });
            else if (b.type === "fallback") send({ t: "fb" });
          }
        }
        const m = await st.finalMessage();
        const u = m.usage as unknown as Record<string, number>;
        send({ t: "end", content: m.content, stop: m.stop_reason, model: m.model, final });
        await db("assistant_usage", {
          method: "POST", headers: { Prefer: "return=minimal" },
          body: JSON.stringify({ email, round, model: m.model, stop: m.stop_reason, ms: Date.now() - t0,
            input_tokens: u.input_tokens || 0, output_tokens: u.output_tokens || 0,
            cache_read: u.cache_read_input_tokens || 0, cache_write: u.cache_creation_input_tokens || 0 }),
        }).catch(() => {});
      } catch (e) {
        let code = "server", status = 0, detail = "";
        if (e instanceof Anthropic.APIError) {
          status = e.status || 0;
          // رسالة Anthropic نفسها (لا تحتوي المفتاح أبدًا) — تظهر للمالك لتشخيص المشكلة بسرعة
          const body = e.error as { error?: { message?: string } } | undefined;
          detail = String(body?.error?.message || e.message || "").slice(0, 240);
          code = status === 401 ? "bad_key" : status === 403 ? "no_access" : status === 429 ? "busy" : status === 529 ? "overloaded"
            : status === 400 && /credit|billing|balance/i.test(detail) ? "credit"
            : status === 404 && /model/i.test(detail) ? "bad_model"
            : status === 400 || status === 413 ? "bad_request" : "server";
        } else if (e instanceof Anthropic.APIConnectionError) code = "network";
        console.error("assistant error", status, detail || (e instanceof Error ? e.message : e));
        send({ t: "err", code, status, detail });
      }
      try { ctrl.close(); } catch { /* */ }
    },
    cancel() { try { st?.abort(); } catch { /* */ } },   // المتصفح أغلق اللوحة أو ضغط إيقاف
  });
  return new Response(stream, { headers: { ...H, "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform" } });
});
