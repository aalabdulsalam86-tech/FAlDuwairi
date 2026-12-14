/* ============================================================
   FAlDuwairi — بوابة المعلمين  (Cloudflare Worker + D1)
   ------------------------------------------------------------
   Bindings / variables (Worker → Settings):
     DB               D1 database binding (name it exactly DB)
     ADMIN_USER       Text    e.g. Abdullah208
     ADMIN_PASS       Secret  admin password
     SESSION_SECRET   Secret  any long random string (signs login tokens)
     ALLOWED_ORIGINS  Text    https://aalabdulsalam86-tech.github.io
     RESEND_API_KEY   Secret  API key from resend.com (sends the verification codes)
     MAIL_FROM        Text    e.g. بوابة المعلمين <noreply@madrisati.com>
     REGISTRATION     Text    optional: "closed" blocks new teacher sign-ups (login still works)
   ============================================================ */

const TOKEN_TTL = 60 * 60 * 24 * 7;   // 7 days
const STATUSES = ["present", "absent", "excused", "sick", "field_trip"];
const CODE_TTL = 15 * 60;       // verification code valid 15 minutes
const CODE_MAX_TRIES = 5;
const LOGIN_MAX_FAILS = 5;       // wrong passwords before the account is locked
const LOGIN_LOCK = 15 * 60;      // lock length in seconds       // wrong attempts before a new code is needed
const RESEND_COOLDOWN = 60;     // seconds between code emails
const MAX_OWN_CLASSES = 20;     // classes an outside teacher may upload
const MAX_CLASS_SIZE = 80;      // students per uploaded class
// Computer (حاسوب) grading scheme, out of 100: worksheets /20 + behaviour /20 (graded every week, weeks 1-12,
// each week 0-2, totalled at the end) + final project /20 + final exam /40, entered in week 13.
const CS_DEPT = /(حاسوب|حاسب|الحاسب|تقنية المعلومات|computer|\bit\b)/i;
const schemeOf = (dept) => CS_DEPT.test(String(dept || "")) ? "cs" : "std";

// ---------- helpers ----------
const enc = new TextEncoder();
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const ub64u = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
const json = (obj, status = 200, headers = {}) => new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json; charset=utf-8", ...headers } });
const clamp = (v, lo, hi) => { v = Number(v); if (!Number.isFinite(v)) return null; return Math.min(hi, Math.max(lo, Math.round(v * 100) / 100)); };

async function hashPassword(password, saltB64) {
  const salt = saltB64 ? ub64u(saltB64) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: 100000 }, key, 256);
  return { hash: b64u(bits), salt: b64u(salt) };
}
async function hmac(secret, data) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64u(await crypto.subtle.sign("HMAC", key, enc.encode(data)));
}
async function makeToken(env, payload) {
  const body = b64u(enc.encode(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + TOKEN_TTL })));
  return body + "." + await hmac(env.SESSION_SECRET, body);
}
async function readToken(env, req) {
  const h = req.headers.get("Authorization") || "";
  const t = h.startsWith("Bearer ") ? h.slice(7) : null;
  if (!t) return null;
  const [body, sig] = t.split(".");
  if (!body || !sig || sig !== await hmac(env.SESSION_SECRET, body)) return null;
  const p = JSON.parse(new TextDecoder().decode(ub64u(body)));
  if (p.exp < Math.floor(Date.now() / 1000)) return null;
  if (p.role === "teacher") {
    await ensureCols(env);
    const row = await env.DB.prepare("SELECT id,email,name,department,classes,active,verified,approved,school FROM teachers WHERE id=?").bind(p.id).first();
    if (!row || !row.active || !row.verified || row.approved !== 1) return null;
    const in_school = await inSchool(env, row.email);
    const own = (await env.DB.prepare("SELECT code FROM classes WHERE owner_id=?").bind(row.id).all()).results.map(r => r.code);
    return { ...p, name: row.name, department: row.department, scheme: schemeOf(row.department), in_school, own, school: row.school || "", school_name: schoolName(row.school),
      classes: in_school ? JSON.parse(row.classes || "[]") : [] };
  }
  return p;
}
const isMoeEmail = (e) => /^[a-z0-9._-]+@moe\.edu\.kw$/i.test(e);
// Teachers may type only the user name of their Ministry email (t286020801426); the domain is added here.
const moeAddr = (v) => { const t = String(v || "").trim().toLowerCase(); return /^[a-z0-9._-]+$/.test(t) ? t + "@moe.edu.kw" : t; };

// ---------- school staff list ----------
// A teacher whose email is on the staff list is "in school": they pick from the school's classes.
// Anyone else uploads their own class lists. While the staff list is empty, everyone counts as in school.
async function inSchool(env, email) {
  try {
    const n = (await env.DB.prepare("SELECT COUNT(*) AS n FROM staff").first()).n;
    if (!n) return true;
    return !!(await env.DB.prepare("SELECT 1 AS x FROM staff WHERE email=?").bind(String(email).toLowerCase()).first());
  } catch { return true; }   // staff table not created yet → old behaviour
}
// MoE rule: keep the first and second name only ("عبد الله" / "أبو بكر" stay together)
function shortName(full) {
  const w = String(full || "").replace(/[^\u0600-\u06FFa-zA-Z\s]/g, " ").trim().split(/\s+/).filter(Boolean);
  const out = [];
  for (let i = 0; i < w.length && out.length < 2; i++) {
    if (/^(عبد|أبو|ابو|أبي|ابي)$/.test(w[i]) && w[i + 1]) { out.push(w[i] + " " + w[i + 1]); i++; }
    else out.push(w[i]);
  }
  return out.join(" ");
}
// An outside teacher may list students by an alias (e.g. "طالب 7", "Student 7") instead of a real name.
// Aliases are kept as written: letters (any language), digits, spaces and . _ - only, 40 characters at most.
function aliasName(s) {
  return String(s || "").normalize("NFKC").replace(/[^\p{L}\p{N}\s._-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 40);
}
const studentName = (s, alias) => alias ? aliasName(s) : shortName(s);
async function schoolCodes(env) {
  return (await env.DB.prepare("SELECT code FROM classes WHERE owner_id IS NULL").all()).results.map(r => r.code);
}
const nowSec = () => Math.floor(Date.now() / 1000);

// ---------- email verification ----------
async function sendVerifyCode(env, row) {
  if (!env.RESEND_API_KEY || !env.MAIL_FROM) throw new Error("خدمة البريد غير مهيأة (RESEND_API_KEY / MAIL_FROM)");
  const n = crypto.getRandomValues(new Uint32Array(1))[0] % 1000000;
  const code = String(n).padStart(6, "0");
  const html = `<div dir="rtl" style="font-family:Tahoma,Arial,sans-serif;font-size:15px;color:#111">
    <p>مرحباً ${String(row.name).replace(/[<>&]/g, "")}،</p>
    <p>رمز تفعيل حسابك في <b>بوابة المعلمين — مدرستي</b>:</p>
    <p style="font-size:30px;font-weight:bold;letter-spacing:8px;direction:ltr;text-align:center;background:#f1f5f9;border-radius:10px;padding:14px">${code}</p>
    <p>الرمز صالح لمدة 15 دقيقة. إذا لم تطلب إنشاء حساب فتجاهل هذه الرسالة.</p></div>`;
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: "Bearer " + env.RESEND_API_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ from: env.MAIL_FROM, to: [row.email], subject: "رمز تفعيل حساب بوابة المعلمين: " + code, html,
      text: `رمز تفعيل حسابك في بوابة المعلمين: ${code}\nصالح لمدة 15 دقيقة.` })
  });
  if (!r.ok) throw new Error("تعذّر إرسال البريد: " + (await r.text()).slice(0, 200));
  await env.DB.prepare("UPDATE teachers SET verify_hash=?,verify_exp=?,verify_tries=0,verify_sent=? WHERE id=?")
    .bind(await hmac(env.SESSION_SECRET, row.email + ":" + code), nowSec() + CODE_TTL, nowSec(), row.id).run();
}
const canResend = (row) => !row.verify_sent || nowSec() - row.verify_sent >= RESEND_COOLDOWN;
async function userOut(env, row) {
  const in_school = await inSchool(env, row.email);
  return { role: "teacher", id: row.id, email: row.email, name: row.name, department: row.department, scheme: schemeOf(row.department), in_school, school: row.school || "", school_name: schoolName(row.school),
    classes: in_school ? JSON.parse(row.classes || "[]") : [] };
}

// ---------- schools (المدارس الثانوية الحكومية في منطقة حولي التعليمية) ----------
// g: b = بنين, g = بنات · m: 1 = تطبّق نظام المقررات «مسارات». عدّل القائمة هنا فقط؛ الصفحة تقرؤها من /schools.
const SCHOOLS = [
  { id: "b-ahmad-alrubai", name: "ثانوية أحمد الربعي", g: "b" },
  { id: "b-jaber-alahmad", name: "ثانوية جابر الأحمد الصباح", g: "b", m: 1 },
  { id: "b-saleh-shehab", name: "ثانوية صالح شهاب", g: "b" },
  { id: "b-salahuddin", name: "ثانوية صلاح الدين", g: "b" },
  { id: "b-abdulrazzaq-albaseer", name: "ثانوية عبدالرزاق البصير", g: "b" },
  { id: "b-abdullah-alasousi", name: "ثانوية عبدالله العسعوسي", g: "b" },
  { id: "b-abdullah-alrujaib", name: "ثانوية عبدالله عبداللطيف الرجيب", g: "b" },
  { id: "b-farhan-alkhaled", name: "ثانوية فرحان الخالد", g: "b" },
  { id: "b-palestine", name: "ثانوية فلسطين", g: "b" },
  { id: "b-fahad-alduwairi", name: "ثانوية فهد الدويري", g: "b" },
  { id: "b-fahad-alsalem", name: "ثانوية فهد السالم", g: "b" },
  { id: "b-nasser-alsaeed", name: "ثانوية ناصر عبدالمحسن السعيد", g: "b" },
  { id: "g-25-february", name: "ثانوية 25 فبراير", g: "g" },
  { id: "g-umama-bint-bishr", name: "ثانوية أمامة بنت بشر", g: "g" },
  { id: "g-bayan", name: "ثانوية بيان", g: "g" },
  { id: "g-jabriya", name: "ثانوية الجابرية", g: "g" },
  { id: "g-khalida-bint-alaswad", name: "ثانوية خالدة بنت الأسود", g: "g" },
  { id: "g-salmiya", name: "ثانوية السالمية", g: "g" },
  { id: "g-salwa", name: "ثانوية سلوى", g: "g", m: 1 },
  { id: "g-fatima-alsarawi", name: "ثانوية فاطمة الصرعاوي", g: "g" },
  { id: "g-maria-alqibtiya", name: "ثانوية ماريا القبطية", g: "g" },
  { id: "g-mishref", name: "ثانوية مشرف", g: "g" }
];
// A school that is not in the list is stored as "other:<name typed by the teacher>".
const schoolName = (id) => { if (String(id || "").startsWith("other:")) return id.slice(6) + " (مدرسة أخرى)"; const x = SCHOOLS.find(s => s.id === id); return x ? x.name + (x.g === "b" ? " للبنين" : " للبنات") : ""; };
// Returns the value to store ("" = none), or null when the choice is not acceptable.
function readSchool(id, other) {
  id = String(id || "");
  if (!id) return "";
  if (id.startsWith("other:")) { other = id.slice(6); id = "other"; }
  if (id === "other") { const n = String(other || "").replace(/[<>]/g, "").replace(/\s+/g, " ").trim(); return n.length >= 3 && n.length <= 80 ? "other:" + n : null; }
  return SCHOOLS.some(x => x.id === id) ? id : null;
}

// ---------- admin approval of new teachers ----------
// teachers.approved: 0 = بانتظار اعتماد الإدارة · 1 = معتمد · -1 = مرفوض. Accounts that existed before this feature stay approved.
const AWAIT_MSG = "تم تأكيد بريدك. حسابك الآن بانتظار اعتماد إدارة المدرسة، وستصلك رسالة على بريدك عند الاعتماد.";
const REJECT_MSG = "لم يُعتمد طلب التسجيل — راجع إدارة مدرستك.";
let COLS_READY = false;
async function ensureCols(env) {
  if (COLS_READY) return;
  try { await env.DB.prepare("SELECT school,approved FROM teachers LIMIT 1").first(); }
  catch {
    try { await env.DB.prepare("ALTER TABLE teachers ADD COLUMN school TEXT").run(); } catch {}
    try { await env.DB.prepare("ALTER TABLE teachers ADD COLUMN approved INTEGER NOT NULL DEFAULT 1").run(); } catch {}
  }
  COLS_READY = true;
}
async function sendAdminNotice(env, row) {    // tells the admin (ADMIN_EMAIL) that a teacher confirmed their email and waits for approval; best effort
  if (!env.RESEND_API_KEY || !env.MAIL_FROM || !env.ADMIN_EMAIL) return;
  const c = (v) => String(v || "").replace(/[<>&]/g, "");
  const sc = schoolName(row.school) || "لم تُحدَّد";
  try {
    await fetch("https://api.resend.com/emails", { method: "POST",
      headers: { Authorization: "Bearer " + env.RESEND_API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ from: env.MAIL_FROM, to: [env.ADMIN_EMAIL], subject: "معلم جديد بانتظار الاعتماد: " + c(row.name),
        html: `<div dir="rtl" style="font-family:Tahoma,Arial,sans-serif;font-size:15px;color:#111"><p>سجّل معلم جديد في <b>بوابة المعلمين — مدرستي</b> وأكّد بريده، وهو بانتظار اعتمادك:</p><p>الاسم: <b>${c(row.name)}</b><br>المدرسة: ${c(sc)}<br>القسم: ${c(row.department)}<br>البريد: <span dir="ltr">${c(row.email)}</span></p><p>للاعتماد أو الرفض: ادخل بوابة المعلمين بحساب المدير ثم افتح «المعلمون المسجّلون».</p></div>`,
        text: `معلم جديد بانتظار الاعتماد في بوابة المعلمين: ${c(row.name)} — ${c(sc)} — ${c(row.department)} — ${c(row.email)}` }) });
  } catch {}
}
async function sendApprovedMail(env, row) {   // best effort: approval still stands if the email fails
  if (!env.RESEND_API_KEY || !env.MAIL_FROM) return;
  const name = String(row.name).replace(/[<>&]/g, "");
  try {
    await fetch("https://api.resend.com/emails", { method: "POST",
      headers: { Authorization: "Bearer " + env.RESEND_API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ from: env.MAIL_FROM, to: [row.email], subject: "تم اعتماد حسابك في بوابة المعلمين — مدرستي",
        html: `<div dir="rtl" style="font-family:Tahoma,Arial,sans-serif;font-size:15px;color:#111"><p>مرحباً ${name}،</p><p>اعتمدت الإدارة حسابك في <b>بوابة المعلمين — مدرستي</b>. يمكنك الآن تسجيل الدخول ببريدك وكلمة المرور من صفحة بوابة المعلمين.</p></div>`,
        text: `مرحباً ${name}، اعتمدت الإدارة حسابك في بوابة المعلمين — مدرستي. يمكنك الآن تسجيل الدخول.` }) });
  } catch {}
}

// ---------- main ----------

/* ---------- login lock: 5 wrong passwords lock that account for 15 minutes ---------- */
async function lockTable(env) {
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS login_attempts (k TEXT PRIMARY KEY, fails INTEGER NOT NULL DEFAULT 0, locked_until INTEGER NOT NULL DEFAULT 0)").run();
}
async function lockedFor(env, k) {
  const r = await env.DB.prepare("SELECT locked_until FROM login_attempts WHERE k=?").bind(k).first();
  const left = r ? r.locked_until - Math.floor(Date.now() / 1000) : 0;
  return left > 0 ? left : 0;
}
async function loginFailed(env, k) {
  const now = Math.floor(Date.now() / 1000);
  const r = await env.DB.prepare("SELECT fails FROM login_attempts WHERE k=?").bind(k).first();
  const fails = (r ? r.fails : 0) + 1;
  if (fails >= LOGIN_MAX_FAILS) {
    await env.DB.prepare("INSERT INTO login_attempts(k,fails,locked_until) VALUES(?,0,?) ON CONFLICT(k) DO UPDATE SET fails=0, locked_until=excluded.locked_until").bind(k, now + LOGIN_LOCK).run();
    return true;
  }
  await env.DB.prepare("INSERT INTO login_attempts(k,fails,locked_until) VALUES(?,?,0) ON CONFLICT(k) DO UPDATE SET fails=excluded.fails").bind(k, fails).run();
  return false;
}
const lockMsg = (sec) => "تم إيقاف الدخول مؤقتاً بسبب تكرار كلمة مرور خاطئة. حاول مرة أخرى بعد " + Math.max(1, Math.ceil(sec / 60)) + " دقيقة.";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "";
    const allowed = (env.ALLOWED_ORIGINS || "").split(",").map(s => s.trim()).filter(Boolean);
    const cors = {
      "Access-Control-Allow-Origin": origin || "*",
      "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization"
    };
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (allowed.length && !allowed.includes(origin)) return json({ error: "Origin not allowed: " + (origin || "(none)") }, 403, cors);
    if (!env.DB) return json({ error: "D1 binding DB is missing" }, 500, cors);
    if (!env.SESSION_SECRET) return json({ error: "SESSION_SECRET is not set" }, 500, cors);

    const path = url.pathname.replace(/\/+$/, "") || "/";
    const method = request.method;
    const body = (method === "GET" || method === "DELETE") ? {} : await request.json().catch(() => ({}));

    try {
      await ensureCols(env);
      // ---------- public ----------
      if (path === "/" && method === "GET") return json({ ok: true, service: "falduwairi-school" }, 200, cors);
      if (path === "/schools" && method === "GET") return json({ schools: SCHOOLS }, 200, cors);
      if (path === "/classes/all" && method === "GET") {
        const r = await env.DB.prepare("SELECT code,grade,grade_label,section FROM classes WHERE owner_id IS NULL ORDER BY grade,section").all();
        return json({ classes: r.results }, 200, cors);
      }
      if (path === "/auth/register" && method === "POST") {
        if (String(env.REGISTRATION || "").toLowerCase() === "closed") return json({ error: "التسجيل مغلق حالياً — ستُفتح بوابة المعلمين قريباً" }, 403, cors);
        const email = moeAddr(body.email);
        const { password, name, department } = body;
        let classes = Array.isArray(body.classes) ? body.classes.map(String) : [];
        if (!isMoeEmail(email)) return json({ error: "البريد يجب أن يكون بريد وزارة التربية الرسمي (…@moe.edu.kw)" }, 400, cors);
        if (!password || password.length < 6) return json({ error: "كلمة المرور يجب ألا تقل عن 6 أحرف" }, 400, cors);
        if (!name || !department) return json({ error: "اسم المعلم والقسم مطلوبان" }, 400, cors);
        const school = readSchool(body.school, body.school_other);
        if (school === null) return json({ error: body.school === "other" ? "اكتب اسم مدرستك (3 أحرف على الأقل)" : "اختر مدرستك من القائمة" }, 400, cors);
        // classes are chosen after the email is confirmed; any sent now must be school classes and the teacher on the staff list
        if (classes.length) {
          const valid = await schoolCodes(env);
          classes = (await inSchool(env, email)) ? classes.filter(c => valid.includes(c)) : [];
        }
        const exists = await env.DB.prepare("SELECT * FROM teachers WHERE email=?").bind(email).first();
        if (exists && exists.verified) return json({ error: "هذا البريد مسجّل مسبقاً — سجّل الدخول" }, 409, cors);
        if (exists && !canResend(exists)) return json({ pending: true, email, error: "أُرسل رمز قبل قليل — انتظر دقيقة ثم أعد المحاولة" }, 429, cors);
        const { hash, salt } = await hashPassword(password);
        let id;
        if (exists) {   // registered before but never verified → update details and send a new code
          await env.DB.prepare("UPDATE teachers SET name=?,department=?,pass_hash=?,salt=?,classes=?,school=? WHERE id=?")
            .bind(String(name).trim(), String(department).trim(), hash, salt, JSON.stringify(classes), school || null, exists.id).run();
          id = exists.id;
        } else {
          const r = await env.DB.prepare("INSERT INTO teachers(email,name,department,pass_hash,salt,classes,verified,school,approved) VALUES(?,?,?,?,?,?,0,?,0)")
            .bind(email, String(name).trim(), String(department).trim(), hash, salt, JSON.stringify(classes), school || null).run();
          id = r.meta.last_row_id;
        }
        await sendVerifyCode(env, { id, email, name });
        return json({ pending: true, email, message: "أرسلنا رمز تفعيل من 6 أرقام إلى " + email }, 200, cors);
      }
      if (path === "/auth/verify" && method === "POST") {
        const email = moeAddr(body.email);
        const code = String(body.code || "").replace(/\D/g, "");
        const row = await env.DB.prepare("SELECT * FROM teachers WHERE email=?").bind(email).first();
        if (!row) return json({ error: "لا يوجد حساب بهذا البريد" }, 404, cors);
        if (row.verified) return json({ error: "الحساب مفعّل مسبقاً — سجّل الدخول" }, 409, cors);
        if (!row.verify_hash || row.verify_exp < nowSec()) return json({ error: "انتهت صلاحية الرمز — اضغط «إرسال رمز جديد»" }, 400, cors);
        if (row.verify_tries >= CODE_MAX_TRIES) return json({ error: "محاولات كثيرة خاطئة — اضغط «إرسال رمز جديد»" }, 429, cors);
        if (code.length !== 6 || await hmac(env.SESSION_SECRET, email + ":" + code) !== row.verify_hash) {
          await env.DB.prepare("UPDATE teachers SET verify_tries=verify_tries+1 WHERE id=?").bind(row.id).run();
          return json({ error: `الرمز غير صحيح (متبقٍ ${CODE_MAX_TRIES - row.verify_tries - 1} محاولات)` }, 400, cors);
        }
        await env.DB.prepare("UPDATE teachers SET verified=1,verify_hash=NULL,verify_exp=NULL,verify_tries=0 WHERE id=?").bind(row.id).run();
        if (!row.active) return json({ error: "تم التفعيل، لكن الحساب موقوف — تواصل مع المدير" }, 403, cors);
        if (row.approved === 0) { await sendAdminNotice(env, row); return json({ awaiting: true, message: AWAIT_MSG }, 200, cors); }   // email confirmed; the admin must approve before the first sign-in
        if (row.approved === -1) return json({ error: REJECT_MSG }, 403, cors);
        const token = await makeToken(env, { role: "teacher", id: row.id, email });
        return json({ token, user: await userOut(env, row) }, 200, cors);
      }
      if (path === "/auth/resend" && method === "POST") {
        const email = moeAddr(body.email);
        const row = await env.DB.prepare("SELECT * FROM teachers WHERE email=?").bind(email).first();
        if (!row || row.verified) return json({ error: "لا يوجد حساب بانتظار التفعيل بهذا البريد" }, 400, cors);
        if (!canResend(row)) return json({ error: "انتظر دقيقة قبل طلب رمز جديد" }, 429, cors);
        await sendVerifyCode(env, row);
        return json({ ok: true, message: "أُرسل رمز جديد إلى " + email }, 200, cors);
      }
      if (path === "/auth/login" && method === "POST") {
        const raw = String(body.email || body.username || "").trim();
        const isAdmin = !!env.ADMIN_USER && raw === env.ADMIN_USER;
        const user = isAdmin ? raw : moeAddr(raw);   // teachers: t286020801426 or the full address
        const password = String(body.password || "");
        const lk = "login:" + user.toLowerCase();
        await lockTable(env);
        const left = await lockedFor(env, lk);
        if (left) return json({ error: lockMsg(left) }, 429, cors);
        const wrong = async (msg) => (await loginFailed(env, lk))
          ? json({ error: lockMsg(LOGIN_LOCK) }, 429, cors)
          : json({ error: msg }, 401, cors);
        if (isAdmin) {
          if (password === env.ADMIN_PASS) {
            await env.DB.prepare("DELETE FROM login_attempts WHERE k=?").bind(lk).run();
            const token = await makeToken(env, { role: "admin", id: 0, email: user });
            return json({ token, user: { role: "admin", id: 0, email: user, name: "المدير", department: "إدارة المنصة", classes: [] } }, 200, cors);
          }
          return wrong("كلمة المرور غير صحيحة");
        }
        const row = await env.DB.prepare("SELECT * FROM teachers WHERE email=?").bind(user.toLowerCase()).first();
        if (!row) return wrong("لا يوجد حساب بهذا الاسم");
        if (!row.active) return json({ error: "الحساب موقوف — تواصل مع المدير" }, 403, cors);
        const { hash } = await hashPassword(password, row.salt);
        if (hash !== row.pass_hash) return wrong("كلمة المرور غير صحيحة");
        await env.DB.prepare("DELETE FROM login_attempts WHERE k=?").bind(lk).run();
        if (!row.verified) {
          if (canResend(row)) await sendVerifyCode(env, row);
          return json({ pending: true, email: row.email, error: "لم يُفعَّل الحساب بعد — أدخل الرمز المرسل إلى بريدك" }, 403, cors);
        }
        if (row.approved === 0) return json({ awaiting: true, error: AWAIT_MSG }, 403, cors);
        if (row.approved === -1) return json({ error: REJECT_MSG }, 403, cors);
        const token = await makeToken(env, { role: "teacher", id: row.id, email: row.email });
        return json({ token, user: await userOut(env, row) }, 200, cors);
      }

      // ---------- authenticated ----------
      const me = await readToken(env, request);
      if (!me) return json({ error: "يلزم تسجيل الدخول" }, 401, cors);
      const isAdmin = me.role === "admin";
      const canSee = (code) => isAdmin || me.classes.includes(code) || (me.own || []).includes(code);
      const owns = (code) => isAdmin || (me.own || []).includes(code);

      if (path === "/me" && method === "GET") return json({ user: me }, 200, cors);

      if (path === "/me/classes" && method === "PATCH") {       // teacher updates own classes
        if (isAdmin) return json({ error: "n/a" }, 400, cors);
        if (!me.in_school) return json({ error: "اختيار شعب المدرسة متاح لمعلمي المدرسة فقط. ارفع كشوف شعبك بدلاً من ذلك." }, 403, cors);
        const valid = await schoolCodes(env);
        const asked = Array.isArray(body.classes) ? body.classes.map(String) : [];
        const unknown = asked.filter(c => !valid.includes(c));
        if (unknown.length) return json({ error: "شعبة غير موجودة في قائمة شعب المدرسة: " + unknown.join("، ") }, 400, cors);
        const classes = asked;
        await env.DB.prepare("UPDATE teachers SET classes=? WHERE id=?").bind(JSON.stringify(classes), me.id).run();
        return json({ ok: true, classes }, 200, cors);
      }

      if (path === "/classes" && method === "GET") {
        const r = await env.DB.prepare("SELECT c.code,c.grade,c.grade_label,c.section,c.owner_id,t.name AS owner_name,(SELECT COUNT(*) FROM students s WHERE s.class_code=c.code AND s.active=1) AS n FROM classes c LEFT JOIN teachers t ON t.id=c.owner_id ORDER BY c.owner_id IS NOT NULL,t.name,c.grade,c.section").all();
        return json({ classes: r.results.filter(c => canSee(c.code)) }, 200, cors);
      }

      if (path === "/students" && method === "GET") {
        const code = url.searchParams.get("class");
        if (!code || !canSee(code)) return json({ error: "غير مصرّح بهذه الشعبة" }, 403, cors);
        const r = await env.DB.prepare("SELECT id,class_code,seq,name FROM students WHERE class_code=? AND active=1 ORDER BY seq").bind(code).all();
        return json({ students: r.results }, 200, cors);
      }

      // ---------- outside teachers: their own uploaded classes ----------
      if (path === "/me/own-classes" && method === "POST") {
        if (isAdmin || me.in_school) return json({ error: "رفع الكشوف متاح للمعلمين من خارج المدرسة فقط" }, 403, cors);
        const label = String(body.label || "").trim().slice(0, 60);
        const alias = !!body.alias;
        const names = (Array.isArray(body.students) ? body.students : []).map(n => studentName(n, alias)).filter(n => n.length >= (alias ? 1 : 2));
        if (!label) return json({ error: "اكتب اسم الشعبة (مثال: الحادي عشر علمي — شعبة 3)" }, 400, cors);
        if (!names.length) return json({ error: "لا توجد أسماء طلاب في الكشف" }, 400, cors);
        if (names.length > MAX_CLASS_SIZE) return json({ error: `الحد الأقصى ${MAX_CLASS_SIZE} طالباً في الشعبة` }, 400, cors);
        const mine = (me.own || []).length;
        if (mine >= MAX_OWN_CLASSES) return json({ error: `الحد الأقصى ${MAX_OWN_CLASSES} شعبة لكل معلم` }, 400, cors);
        const mx = await env.DB.prepare("SELECT COALESCE(MAX(section),0) AS m FROM classes WHERE owner_id=?").bind(me.id).first();
        const section = mx.m + 1, code = `X${me.id}-${section}`;
        const stmts = [env.DB.prepare("INSERT INTO classes(code,grade,grade_label,section,owner_id) VALUES(?,?,?,?,?)").bind(code, "ext", label, section, me.id)];
        names.forEach((n, i) => stmts.push(env.DB.prepare("INSERT INTO students(class_code,seq,name) VALUES(?,?,?)").bind(code, i + 1, n)));
        await env.DB.batch(stmts);
        return json({ ok: true, class: { code, grade: "ext", grade_label: label, section, owner_id: me.id, n: names.length } }, 200, cors);
      }
      const mO = path.match(/^\/me\/own-classes\/([A-Za-z0-9-]+)$/);
      if (mO && method === "PATCH") {
        if (!owns(mO[1])) return json({ error: "غير مصرّح" }, 403, cors);
        const label = String(body.label || "").trim().slice(0, 60);
        if (!label) return json({ error: "اسم الشعبة مطلوب" }, 400, cors);
        await env.DB.prepare("UPDATE classes SET grade_label=? WHERE code=? AND owner_id IS NOT NULL").bind(label, mO[1]).run();
        return json({ ok: true }, 200, cors);
      }
      if (mO && method === "DELETE") {
        const code = mO[1];
        if (!owns(code)) return json({ error: "غير مصرّح" }, 403, cors);
        const cls = await env.DB.prepare("SELECT owner_id FROM classes WHERE code=?").bind(code).first();
        if (!cls || cls.owner_id == null) return json({ error: "لا يمكن حذف شعب المدرسة" }, 400, cors);
        await env.DB.batch([
          env.DB.prepare("DELETE FROM progress WHERE student_id IN (SELECT id FROM students WHERE class_code=?)").bind(code),
          env.DB.prepare("DELETE FROM students WHERE class_code=?").bind(code),
          env.DB.prepare("DELETE FROM classes WHERE code=?").bind(code)
        ]);
        return json({ ok: true }, 200, cors);
      }
      // add / rename / remove students: the admin anywhere, an outside teacher in their own classes
      if (path === "/students" && method === "POST") {
        const { class_code, name } = body;
        if (!class_code || !name) return json({ error: "الشعبة والاسم مطلوبان" }, 400, cors);
        if (!owns(class_code)) return json({ error: "غير مصرّح بهذه الشعبة" }, 403, cors);
        const nm = isAdmin ? String(name).trim() : studentName(name, !!body.alias);
        if (!nm) return json({ error: "الاسم مطلوب" }, 400, cors);
        const mx = await env.DB.prepare("SELECT COALESCE(MAX(seq),0) AS m FROM students WHERE class_code=?").bind(class_code).first();
        const r = await env.DB.prepare("INSERT INTO students(class_code,seq,name) VALUES(?,?,?)").bind(class_code, mx.m + 1, nm).run();
        return json({ ok: true, id: r.meta.last_row_id, seq: mx.m + 1 }, 200, cors);
      }
      const mSt = path.match(/^\/students\/(\d+)$/);
      if (mSt && (method === "PATCH" || method === "DELETE")) {
        const st = await env.DB.prepare("SELECT class_code FROM students WHERE id=?").bind(Number(mSt[1])).first();
        if (!st || !owns(st.class_code)) return json({ error: "غير مصرّح" }, 403, cors);
        if (method === "DELETE") await env.DB.prepare("UPDATE students SET active=0 WHERE id=?").bind(Number(mSt[1])).run();
        else {
          const name = isAdmin ? String(body.name || "").trim() : studentName(body.name, !!body.alias);
          if (!name) return json({ error: "الاسم مطلوب" }, 400, cors);
          await env.DB.prepare("UPDATE students SET name=? WHERE id=?").bind(name, Number(mSt[1])).run();
        }
        return json({ ok: true }, 200, cors);
      }

      if (path === "/progress" && method === "GET") {
        const code = url.searchParams.get("class");
        if (!code || !canSee(code)) return json({ error: "غير مصرّح بهذه الشعبة" }, 403, cors);
        let tid = isAdmin ? url.searchParams.get("teacher") : me.id;
        let sql = "SELECT p.*,s.name,s.class_code FROM progress p JOIN students s ON s.id=p.student_id WHERE s.class_code=?";
        const args = [code];
        if (tid !== null && tid !== undefined && tid !== "all") { sql += " AND p.teacher_id=?"; args.push(Number(tid)); }
        sql += " ORDER BY s.seq,p.week";
        const r = await env.DB.prepare(sql).bind(...args).all();
        return json({ progress: r.results }, 200, cors);
      }

      if (path === "/progress" && method === "PUT") {            // bulk upsert
        const rows = Array.isArray(body.rows) ? body.rows : [];
        if (!rows.length) return json({ error: "لا توجد بيانات" }, 400, cors);
        const tid = isAdmin && body.teacher_id != null ? Number(body.teacher_id) : me.id;
        let scheme = me.scheme || "std";
        if (isAdmin) {
          if (body.scheme === "cs" || body.scheme === "std") scheme = body.scheme;
          else if (tid) { const t = await env.DB.prepare("SELECT department FROM teachers WHERE id=?").bind(tid).first(); scheme = schemeOf(t?.department); }
        }
        const lastWeek = scheme === "cs" ? 13 : 12;
        const ids = [...new Set(rows.map(r => Number(r.student_id)))];
        const owned = (await env.DB.prepare(`SELECT id,class_code FROM students WHERE id IN (${ids.map(() => "?").join(",")})`).bind(...ids).all()).results;
        for (const s of owned) if (!canSee(s.class_code)) return json({ error: "غير مصرّح" }, 403, cors);
        if (owned.length !== ids.length) return json({ error: "بعض الطلاب غير موجودين — حدّث الصفحة ثم أعد الحفظ" }, 400, cors);
        const stmt = env.DB.prepare(`INSERT INTO progress(student_id,teacher_id,week,status,behavior,activities,practical,project,exam,final_result,worksheet,note,updated_at)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,datetime('now'))
          ON CONFLICT(student_id,teacher_id,week) DO UPDATE SET status=excluded.status,behavior=excluded.behavior,activities=excluded.activities,
          practical=excluded.practical,project=excluded.project,exam=excluded.exam,final_result=excluded.final_result,worksheet=excluded.worksheet,note=excluded.note,updated_at=excluded.updated_at`);
        const batch = [];
        for (const r of rows) {
          const week = Number(r.week); if (!(week >= 1 && week <= lastWeek)) continue;
          const status = STATUSES.includes(r.status) ? r.status : "present";
          const present = status === "present";
          const note = r.note ? String(r.note).slice(0, 300) : null;
          if (scheme === "cs") {
            const fin = week === 13;
            batch.push(stmt.bind(Number(r.student_id), tid, week, fin ? "present" : status,
              !fin && present ? (clamp(r.behavior, 0, 2) ?? 0) : 0, 0, 0,
              fin ? clamp(r.project, 0, 20) : null,
              fin ? clamp(r.exam, 0, 40) : null,
              fin ? clamp(r.final_result, 0, 100) : null,
              !fin && present ? (clamp(r.worksheet, 0, 2) ?? 0) : (fin ? null : 0), note));
            continue;
          }
          batch.push(stmt.bind(Number(r.student_id), tid, week, status,
            present ? (clamp(r.behavior, 0, 1) ?? 0) : 0,
            present ? (clamp(r.activities, 0, 2) ?? 0) : 0,
            present ? (clamp(r.practical, 0, 3) ?? 0) : 0,
            week === 12 ? clamp(r.project, 0, 4) : null,
            week === 12 ? clamp(r.exam, 0, 10) : null,
            week === 12 ? clamp(r.final_result, 0, 20) : null, null, note));
        }
        if (batch.length) await env.DB.batch(batch);
        return json({ ok: true, saved: batch.length }, 200, cors);
      }

      // ---------- admin ----------
      if (!isAdmin) return json({ error: "صلاحية المدير مطلوبة" }, 403, cors);

      if (path === "/admin/teachers" && method === "GET") {
        let staffN = 0; try { staffN = (await env.DB.prepare("SELECT COUNT(*) AS n FROM staff").first()).n; } catch {}
        const r = await env.DB.prepare(`SELECT id,email,name,department,classes,active,verified,approved,school,created_at,(SELECT COUNT(*) FROM progress p WHERE p.teacher_id=teachers.id) AS records,
          ${staffN ? "(SELECT COUNT(*) FROM staff s WHERE s.email=teachers.email)" : "1"} AS in_school FROM teachers ORDER BY (verified=1 AND approved=0) DESC, created_at DESC`).all();
        return json({ teachers: r.results.map(t => ({ ...t, school_name: schoolName(t.school), classes: JSON.parse(t.classes || "[]") })) }, 200, cors);
      }
      const mT = path.match(/^\/admin\/teachers\/(\d+)$/);
      if (mT && method === "PATCH") {
        const id = Number(mT[1]); const sets = []; const args = [];
        if (body.name) { sets.push("name=?"); args.push(String(body.name)); }
        if (body.department) { sets.push("department=?"); args.push(String(body.department)); }
        if (Array.isArray(body.classes)) { sets.push("classes=?"); args.push(JSON.stringify(body.classes.map(String))); }
        if (body.active !== undefined) { sets.push("active=?"); args.push(body.active ? 1 : 0); }
        if (body.verified !== undefined) { sets.push("verified=?"); args.push(body.verified ? 1 : 0); }
        if (body.approved !== undefined) { const a = Number(body.approved); if (![1, 0, -1].includes(a)) return json({ error: "قيمة اعتماد غير صحيحة" }, 400, cors); sets.push("approved=?"); args.push(a); }
        if (body.school !== undefined) { const sc = readSchool(body.school, body.school_other); if (sc === null) return json({ error: "اختر مدرسة من القائمة أو اكتب اسم المدرسة الأخرى" }, 400, cors); sets.push("school=?"); args.push(sc || null); }
        if (body.password) { const { hash, salt } = await hashPassword(String(body.password)); sets.push("pass_hash=?", "salt=?"); args.push(hash, salt); }
        if (!sets.length) return json({ error: "لا تغييرات" }, 400, cors);
        const before = await env.DB.prepare("SELECT email,name,approved FROM teachers WHERE id=?").bind(id).first();
        if (!before) return json({ error: "المعلم غير موجود" }, 404, cors);
        await env.DB.prepare(`UPDATE teachers SET ${sets.join(",")} WHERE id=?`).bind(...args, id).run();
        if (Number(body.approved) === 1 && before.approved !== 1) await sendApprovedMail(env, before);
        return json({ ok: true }, 200, cors);
      }
      if (mT && method === "DELETE") {
        const tid = Number(mT[1]);
        await env.DB.batch([
          env.DB.prepare("DELETE FROM progress WHERE teacher_id=?").bind(tid),
          env.DB.prepare("DELETE FROM students WHERE class_code IN (SELECT code FROM classes WHERE owner_id=?)").bind(tid),
          env.DB.prepare("DELETE FROM classes WHERE owner_id=?").bind(tid),
          env.DB.prepare("DELETE FROM teachers WHERE id=?").bind(tid)]);
        return json({ ok: true }, 200, cors);
      }

      if (path === "/admin/students" && method === "POST") {    // add one
        const { class_code, name } = body;
        if (!class_code || !name) return json({ error: "الشعبة والاسم مطلوبان" }, 400, cors);
        const mx = await env.DB.prepare("SELECT COALESCE(MAX(seq),0) AS m FROM students WHERE class_code=?").bind(class_code).first();
        const r = await env.DB.prepare("INSERT INTO students(class_code,seq,name) VALUES(?,?,?)").bind(class_code, mx.m + 1, String(name).trim()).run();
        return json({ ok: true, id: r.meta.last_row_id, seq: mx.m + 1 }, 200, cors);
      }
      const mS = path.match(/^\/admin\/students\/(\d+)$/);
      if (mS && method === "PATCH") {
        const sets = []; const args = [];
        if (body.name) { sets.push("name=?"); args.push(String(body.name).trim()); }
        if (body.class_code) { sets.push("class_code=?"); args.push(String(body.class_code)); }
        if (body.seq) { sets.push("seq=?"); args.push(Number(body.seq)); }
        if (body.active !== undefined) { sets.push("active=?"); args.push(body.active ? 1 : 0); }
        if (!sets.length) return json({ error: "لا تغييرات" }, 400, cors);
        await env.DB.prepare(`UPDATE students SET ${sets.join(",")} WHERE id=?`).bind(...args, Number(mS[1])).run();
        return json({ ok: true }, 200, cors);
      }
      if (mS && method === "DELETE") {
        await env.DB.prepare("UPDATE students SET active=0 WHERE id=?").bind(Number(mS[1])).run();
        return json({ ok: true }, 200, cors);
      }
      // ---------- school staff list ----------
      if (path === "/admin/staff" && method === "GET") {
        const r = await env.DB.prepare("SELECT s.email,s.name,s.department,s.added_at,(SELECT COUNT(*) FROM teachers t WHERE t.email=s.email) AS registered FROM staff s ORDER BY s.name").all();
        return json({ staff: r.results }, 200, cors);
      }
      if (path === "/admin/staff" && method === "PUT") {          // add or update many; replace=true clears the list first
        const list = (Array.isArray(body.staff) ? body.staff : [])
          .map(s => ({ email: String(s.email || "").trim().toLowerCase(), name: String(s.name || "").trim().slice(0, 120), department: String(s.department || "").trim().slice(0, 80) }))
          .filter(s => isMoeEmail(s.email) && s.name);
        if (!list.length) return json({ error: "لا توجد صفوف صالحة (يلزم الاسم وبريد …@moe.edu.kw)" }, 400, cors);
        const up = env.DB.prepare("INSERT INTO staff(email,name,department) VALUES(?,?,?) ON CONFLICT(email) DO UPDATE SET name=excluded.name,department=excluded.department");
        const stmts = list.map(s => up.bind(s.email, s.name, s.department || null));
        if (body.replace) stmts.unshift(env.DB.prepare("DELETE FROM staff"));
        await env.DB.batch(stmts);
        return json({ ok: true, saved: list.length }, 200, cors);
      }
      const mStaff = path.match(/^\/admin\/staff\/(.+)$/);
      if (mStaff && method === "DELETE") {
        await env.DB.prepare("DELETE FROM staff WHERE email=?").bind(decodeURIComponent(mStaff[1]).toLowerCase()).run();
        return json({ ok: true }, 200, cors);
      }

      if (path === "/admin/progress/all" && method === "GET") {  // full export
        const r = await env.DB.prepare("SELECT p.*,s.name,s.class_code,c.owner_id,t.name AS teacher_name,t.email AS teacher_email FROM progress p JOIN students s ON s.id=p.student_id LEFT JOIN classes c ON c.code=s.class_code LEFT JOIN teachers t ON t.id=p.teacher_id ORDER BY s.class_code,s.seq,p.week").all();
        return json({ progress: r.results }, 200, cors);
      }
      if (path === "/admin/progress" && method === "DELETE") {  // wipe a teacher's records (or all with teacher=all)
        const t = url.searchParams.get("teacher");
        if (t === "all") await env.DB.prepare("DELETE FROM progress").run();
        else if (t) await env.DB.prepare("DELETE FROM progress WHERE teacher_id=?").bind(Number(t)).run();
        else return json({ error: "teacher param required" }, 400, cors);
        return json({ ok: true }, 200, cors);
      }

      return json({ error: "Not found" }, 404, cors);
    } catch (e) {
      return json({ error: e.message || String(e) }, 500, cors);
    }
  }
};
