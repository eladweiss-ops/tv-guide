#!/usr/bin/env node
/*
 * בדיקת בריאות טכנית של "לוח שידורים" (אתר חי + שרת + נתונים). Node 22, בלי תלויות.
 *   node tools/monitor/health.mjs [--out health.json] [--base URL] [--server URL]
 * מדפיס JSON (stdout) + סיכום בעברית (stderr). יוצא תמיד עם 0 – הדיווח הוא דרך טלגרם (notify.mjs), לא דרך קוד יציאה.
 * קריאות לשרת הן GET בלבד. אף פעם לא כותבים.
 */
import fs from "node:fs";
import { fileURLToPath } from "node:url";

// ───────── ספים (לשנות כאן בלבד) ─────────
export const T = {
  GUIDE_MAX_AGE_H: 30,
  GUIDE_REBUILT_BY_UTC: 4,    // ⏰ השרת מפעיל את העדכון ב-02:xx UTC (~9 דק׳). מ-04:00 UTC בלי בנייה של היום = ההפעלה לא קרתה (הגיבוי של GitHub מאחר שעות)        // guide.json.updated – הפעולה הלילית רצה כל 24 ש', 30 נותן מרווח לשעות איחור
  NETFLIX_MAX_AGE_H: 36,
  NETFLIX_MIN_ITEMS: 120, // אחרי הרחבת השורות (≈250); פחות מזה = שורות חסרות
  DISNEY_MAX_AGE_H: 36,
  DISNEY_MIN_ITEMS: 60,   // דיסני+ קטן יותר מנטפליקס (מינימום צנוע)
  MIN_PROGRAMS: 20000,        // סה״כ תוכניות (בפועל ~29.7K)
  MIN_CHANNELS: 120,          // בפועל 169
  MIN_SYNOPSIS_PCT: 38,       // % תוכניות עם תקציר ב-72 השעות הקרובות, אחרי העתקה לפי שם (31.10: 46.9%)
  EXTRA_CACHE_MAX_AGE_H: 48,  // extra-cache.json: x14 .at (הערה: מ-12.2026 גם GitHub מצליח למשוך את ערוץ 14 ומרענן את .at – לכן זה לא דופק לב של הבית)
  HOME_PUSH_MAX_AGE_H: 72,    // 🏠 הקומיט האחרון "Israeli sources (home computer)". home-status.json לא מספיק: "ok" לא נדחף שוב, ואם הדחיפה נכשלת (30.11) נשאר "ok" ישן
  HOT_SAMPLE: 8,              // כמה ערוצי HOT לדגום
  HOT_SAMPLE_MIN_OK: 0.5,     // חלק מהדגימה שחייב להיות עם תוכניות היום
  RETRY_ALERT_HOUR: 15,       // ערוץ שהתחיל להיות חסר הלילה: retry.yml מנסה אותו שוב מהבוקר, והתראה רק אם ב-15:00 (שעון ישראל) הוא עדיין חסר
  CANARY_MAX_AGE_H: 26,       // 🐤 הבדיקה היומית (QStash → /api/fire) רצה כל 24 ש' מה-cron של 06:00 UTC
  CANARY_LOST_H: 2,           // תוזמנה ולא הגיעה תוך שעתיים = השרשרת שבה תזכורות עוברות שבורה
};
// HOT cache: הערך האחרון חייב להיות מהיום (שעון ישראל) ומעלה.
// ערוצים מרכזיים: התאמה לפי שם (כמו באפליקציה, אחרי ניקוי HD/SD). minDays = כמה ימים קדימה (כולל היום) חייבים להיות עם תוכניות.
// shabbat: ערוץ ששובת – שבת (ורק שבת) בלי תוכניות היא תקינה. ערוץ 14: שישי ~16:00 עד מוצ״ש.
export const KEY_CHANNELS = [
  { label: "כאן 11", test: (n) => /^כאן(\s|$)/.test(n) && !/חינוכית/.test(n), minDays: 4 },
  { label: "קשת 12", test: (n) => /^קשת/.test(n), minDays: 4 },
  { label: "רשת 13", test: (n) => /^רשת/.test(n), minDays: 4 },
  { label: "ערוץ 14", test: (n) => /^ערוץ 14$/.test(n), minDays: 5, shabbat: true },
  { label: "i24NEWS", test: (n) => /^i24news$/i.test(n), minDays: 4 },
  // ערוץ הכנסת וספורט 1-4/6: 3 ימים ולא 4. המקורות עצמם מפרסמים לפעמים רק 3 ימים קדימה, וזו לא תקלה (29.11, 6.12, 13.12, 20.12)
  { label: "ערוץ הכנסת", test: (n) => /^ערוץ הכנסת$/.test(n), minDays: 3 },
  { label: "כאן חינוכית", test: (n) => /^כאן חינוכית$/.test(n), minDays: 2 },
  { label: "ספורט 1", test: (n) => /^ספורט 1(\s|$)/.test(n), minDays: 3 },
  { label: "ספורט 5", test: (n) => /^ספורט 5/.test(n), minDays: 4 },
  // ערוצי ספורט 2/3/4/6 נעלמו מהלוח בכמה ימים בלי התרעה (13.11, 18-19.11, 25-26.11) – כך הוחמץ משחק של מכבי חיפה ב-28.11
  { label: "ספורט 2", test: (n) => /^(ספורט|sport) 2(\s|$)/i.test(n), minDays: 3 },
  { label: "ספורט 3", test: (n) => /^(ספורט|sport) 3(\s|$)/i.test(n), minDays: 3 },
  { label: "ספורט 4", test: (n) => /^(ספורט|sport) 4(\s|$)/i.test(n), minDays: 3 },
  { label: "ספורט 6", test: (n) => /^(ספורט|sport) 6(\s|$)/i.test(n), minDays: 3 },
];
const SITE = "https://eladweiss-ops.github.io/tv-guide/";
const SERVER = "https://tv-guide-cal.vercel.app";

// ───────── עזרים ─────────
export function israelNow(d = new Date()) { // "YYYY-MM-DD HH:MM"
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Jerusalem", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
}
export const addDays = (ymd, n) => new Date(Date.parse(ymd + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);
export const dow = (ymd) => new Date(ymd + "T12:00:00Z").getUTCDay(); // 0=א׳ … 6=שבת
const hoursSince = (iso, now) => (now.getTime() - Date.parse(iso)) / 36e5;
const cleanName = (n) => String(n || "").replace(/\s*[-–]?\s*(\(copy\)|משוכפל)/ig, "").replace(/\s+f?hd(?=\s|$)/ig, "").replace(/^hd\s+/i, "").replace(/\s+חדש$/, "").replace(/\s+/g, " ").trim();
const fmtAge = (h) => (h >= 48 ? Math.round(h / 24) + " ימים" : Math.round(h) + " שעות");
const dm = (ymd) => ymd.slice(5).split("-").reverse().join(".");

// ───────── לוגיקה טהורה (נבדקת ב-health.test.mjs) ─────────
export function evaluateGuide(guide, now = new Date()) {
  const problems = [], info = {};
  const today = israelNow(now).slice(0, 10);
  const progs = (guide && guide.programs) || [], chans = (guide && guide.channels) || [];
  info.programs = progs.length; info.channels = chans.length;
  if (!guide || !guide.updated) problems.push("guide.json: אין שדה updated");
  else {
    info.updated = guide.updated;
    const age = hoursSince(guide.updated, now); info.guideAgeH = Math.round(age * 10) / 10;
    if (!(age < T.GUIDE_MAX_AGE_H)) problems.push("הלוח לא התעדכן " + fmtAge(age) + " (מותר עד " + T.GUIDE_MAX_AGE_H + " שעות)");
    else if (now.getUTCHours() >= T.GUIDE_REBUILT_BY_UTC && String(new Date(guide.updated).toISOString()).slice(0, 10) < now.toISOString().slice(0, 10))
      problems.push("הלוח לא נבנה מחדש הבוקר (העדכון האחרון " + fmtAge(age) + "): ההפעלה מהשרת ב-02:00 UTC לא קרתה");
  }
  if (progs.length < T.MIN_PROGRAMS) problems.push("מעט מדי תוכניות בלוח: " + progs.length + " (מינימום " + T.MIN_PROGRAMS + ")");
  if (chans.length < T.MIN_CHANNELS) problems.push("מעט מדי ערוצים: " + chans.length + " (מינימום " + T.MIN_CHANNELS + ")");
  // תקצירים "כמו שהמשתמש רואה": 72 השעות הקרובות (HOT נותן רק כ-3 ימים קדימה), אחרי ההעתקה לפי שם שהאפליקציה עושה (data.js: אותו ערוץ, רק כשלשם תקציר אחד)
  const dt = {};
  for (const p of progs) if (p.desc) { const k = p.ch + "|" + p.title, e = dt[k]; dt[k] = e === undefined ? p.desc : e === p.desc ? e : 1; }
  const seen = (p) => !!(p.desc || (dt[p.ch + "|" + p.title] && dt[p.ch + "|" + p.title] !== 1));
  const from = israelNow(now).replace(" ", "T"), to = israelNow(new Date(now.getTime() + 72 * 36e5)).replace(" ", "T");
  const near = progs.filter((p) => p.start >= from && p.start < to);
  const pct = (a, f) => (a.length ? Math.round((a.filter(f).length / a.length) * 1000) / 10 : 0);
  info.synopsisPct = pct(near, seen);
  info.synopsisAllPct = pct(progs, (p) => !!p.desc); // לוח שלם, כמו שנשמר (למידע בלבד)
  if (info.synopsisPct < T.MIN_SYNOPSIS_PCT) problems.push("רק " + info.synopsisPct + "% מהתוכניות ב-72 השעות הקרובות עם תקציר (מינימום " + T.MIN_SYNOPSIS_PCT + "%)");

  const byCh = new Map();
  for (const p of progs) { let m = byCh.get(p.ch); if (!m) byCh.set(p.ch, m = {}); const d = p.start.slice(0, 10); m[d] = (m[d] || 0) + 1; }
  info.days = new Set(progs.map((p) => p.start.slice(0, 10)).filter((d) => d >= today)).size;
  info.channelsReport = {};
  // הימים שחייבים להיות מכוסים נספרים מהיום שבו הלוח נבנה: אחרי חצות ועד הבנייה של 04:30 היום הרביעי עוד לא אמור להיות שם
  // (כך נפתחו כל לילה התראות שנסגרו עד הבוקר). לוח שלא נבנה בזמן מתריע בנפרד, למעלה
  const built = guide && guide.updated ? israelNow(new Date(guide.updated)).slice(0, 10) : today;
  const base = built < today ? addDays(today, -1) : today;
  // kept (keep_days.mjs): ימים שהמקור לא נתן ומוצגים מהלוח הקודם. {ערוץ: {יום: כמה תוכניות}}
  const keptOf = (guide && guide.kept) || {};
  const isKept = (id, d) => { const n = (keptOf[id] || {})[d] || 0; return n > 0 && n >= ((byCh.get(id) || {})[d] || 0) / 2; };
  // short (retry.mjs): ערוצים שהתחילו להיות חסרים בבנייה של היום ומחכים לניסיון חוזר. עד 15:00 הם מידע ולא תקלה.
  // ערוץ שחסר כבר מאתמול לא ממתין: ההתראה עליו נשלחה, ואסור שתיסגר ותיפתח מחדש כל בוקר
  const holding = built === today && +israelNow(now).slice(11, 13) < T.RETRY_ALERT_HOUR;
  const shortOf = (guide && guide.short) || {}, wait = new Set(holding ? Object.keys(shortOf).filter((id) => shortOf[id].since === today) : []);
  const waiting = new Set();
  const covered = new Set(); // ערוצים שכבר דווחו בהתראה של ערוץ מרכזי
  for (const k of KEY_CHANNELS) {
    const ids = chans.filter((c) => k.test(cleanName(c.name))).map((c) => c.id);
    const w = [...wait].some((id) => ids.includes(id) || k.test(cleanName(shortOf[id].name)));
    const report = (t) => { if (w) waiting.add(k.label); else problems.push(t); };
    if (!ids.length) { report(k.label + ": הערוץ לא נמצא בלוח"); info.channelsReport[k.label] = { found: false }; continue; }
    // כמה מזהים יכולים להתאים (SD/HD): יום נחשב "עם נתונים" אם לפחות אחד מהם עם תוכניות
    const dayCount = (d) => Math.max(...ids.map((id) => (byCh.get(id) || {})[d] || 0));
    const missing = [], old = [], counts = {}, last = addDays(base, k.minDays - 1);
    for (let i = 0; i < k.minDays; i++) {
      const d = addDays(today, i); counts[d] = dayCount(d);
      if (d > last) continue;
      if (counts[d] === 0) { if (!(k.shabbat && dow(d) === 6)) missing.push(d); }
      else if (ids.every((id) => !((byCh.get(id) || {})[d]) || isKept(id, d))) old.push(d);
    }
    info.channelsReport[k.label] = { found: true, today: counts[today] || 0, days: counts, missing, ...(old.length ? { kept: old } : {}) };
    if (missing.length) report(k.label + ": אין תוכניות ב-" + missing.length + " מתוך " + k.minDays + " הימים הקרובים (" + missing.map(dm).join(", ") + ")" + (missing[0] === today ? ", כולל היום" : ""));
    // המקור נפל והלוח הקודם מחליף אותו: המשתמש רואה לוח, אבל הוא עלול להיות לא מעודכן
    if (old.length) { report(k.label + ": המקור לא נתן לוח, מוצג הלוח הקודם (" + old.map(dm).join(", ") + ")"); ids.forEach((id) => covered.add(id)); }
  }
  // keep_days.mjs: ערוצים שנכשלו בוואלה, אתר הערוץ לא מילא אותם, והיום/מחר שלהם מהלוח הקודם.
  // שורה לכל ערוץ, כדי שערוץ אחד שנוסף או חזר לא ייראה כתקלה חדשה בכל האחרים. מעל 8 – תקלה כללית אחת
  if (Array.isArray(guide && guide.carried) && guide.carried.length) {
    const nm = (id) => (chans.find((c) => c.id === id) || {}).name || id;
    info.carried = guide.carried.map(nm);
    const rest = guide.carried.filter((id) => !covered.has(id) && !wait.has(id));
    for (const id of guide.carried) if (!covered.has(id) && wait.has(id)) waiting.add(nm(id));
    if (rest.length > 8) problems.push("וואלה נכשל ב-" + rest.length + " ערוצים, מוצגים מהלוח הקודם");
    else for (const id of rest) problems.push("וואלה נכשל בערוץ " + nm(id) + ", מוצג מהלוח הקודם");
  }
  if (waiting.size) info.waiting = [...waiting];
  const retried = ((guide && guide.retried) || {}).ids || [];
  if (retried.length) info.retried = retried.map((id) => (chans.find((c) => c.id === id) || {}).name || id);
  const keptIds = Object.keys(keptOf);
  if (keptIds.length) info.kept = keptIds.map((id) => (chans.find((c) => c.id === id) || {}).name || id);
  const hot = chans.filter((c) => /^HOT\s/i.test(c.name)).slice(0, T.HOT_SAMPLE);
  if (hot.length) {
    const ok = hot.filter((c) => ((byCh.get(c.id) || {})[today] || 0) > 0).length;
    info.hotSample = { ok, of: hot.length };
    if (ok / hot.length < T.HOT_SAMPLE_MIN_OK) problems.push("ערוצי HOT: רק " + ok + " מתוך " + hot.length + " בדגימה עם תוכניות היום");
  }
  return { problems, info };
}

// קובץ סטרימינג (netflix.json / disney.json, אותה סכמה). label = שם השירות בעברית להודעות
export function evaluateStreaming(nf, { file, label, minItems, maxAgeH }, now = new Date()) {
  const problems = [], info = {};
  if (!nf) return { problems: [file + " לא נטען"], info };
  if (nf.v !== 2) problems.push(file + ": גרסה " + nf.v + " במקום 2");
  const list = nf.items ? (Array.isArray(nf.items) ? nf.items : Object.values(nf.items)) : [];
  info.items = list.length;
  if (list.length < minItems) problems.push(label + ": " + list.length + " פריטים (מינימום " + minItems + ")");
  if (nf.updated) { info.updated = nf.updated; const age = hoursSince(nf.updated, now); info.ageH = Math.round(age * 10) / 10; if (!(age < maxAgeH)) problems.push(label + " לא התעדכן " + fmtAge(age)); }
  else problems.push(file + ": אין שדה updated");
  info.rated = list.filter((i) => i && i.ratings && i.ratings.imdb != null).length; // ציוני IMDb מ-OMDb (מידע בלבד)
  return { problems, info };
}
export const evaluateNetflix = (nf, now = new Date()) => evaluateStreaming(nf, { file: "netflix.json", label: "נטפליקס", minItems: T.NETFLIX_MIN_ITEMS, maxAgeH: T.NETFLIX_MAX_AGE_H }, now);
export const evaluateDisney = (ds, now = new Date()) => evaluateStreaming(ds, { file: "disney.json", label: "דיסני+", minItems: T.DISNEY_MIN_ITEMS, maxAgeH: T.DISNEY_MAX_AGE_H }, now);

export function evaluateCaches(hot, extra, now = new Date()) {
  const problems = [], info = {};
  const today = israelNow(now).slice(0, 10);
  let newest = "";
  for (const k in hot || {}) { const s = k.slice(k.indexOf("|") + 1); if (s > newest) newest = s; }
  info.hotNewest = newest;
  if (!newest) problems.push("hot-cache.json ריק");
  else if (newest.slice(0, 10) < today) problems.push("המחשב בבית לא עדכן את HOT מאז " + dm(newest.slice(0, 10)));
  const x14 = extra && extra.x14 && extra.x14.at;
  info.x14At = x14 || null;
  if (!x14) problems.push("המחשב בבית לא עדכן את ערוץ 14 (אין חותמת זמן)");
  else {
    const age = hoursSince(x14, now); info.x14AgeH = Math.round(age * 10) / 10;
    if (!(age < T.EXTRA_CACHE_MAX_AGE_H)) problems.push("המחשב בבית לא עדכן את ערוץ 14/HOT מאז " + new Date(x14).toLocaleString("he-IL", { timeZone: "Asia/Jerusalem", day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" }));
  }
  return { problems, info };
}

// home-status.json: המחשב בבית דוחף אותו כשהמשימה עצרה כי קוד חדש מחכה לאישור (tools/home/runner.ps1)
export const TRUST_CMD = String.raw`powershell -ExecutionPolicy Bypass -File C:\Users\eladw\tv-guide\tools\home\trust.ps1`;
export const HOME_MSG = "Israeli sources (home computer)"; // hot-local.ps1
// lastPush: תאריך (ISO) של הקומיט האחרון מהבית, null = לא נמצא ברשימה, undefined = לא ידוע (ה-API נכשל: לא מתריעים)
export function evaluateHome(st, lastPush, now = new Date()) {
  const problems = [], info = { status: (st && st.status) || "unknown" };
  if (st && st.status === "needs-approval") {
    problems.push("המחשב בבית מחכה לאישור קוד חדש (" + (st.files || []).join(", ") + "). להריץ ב-PowerShell: " + TRUST_CMD);
  }
  if (lastPush !== undefined) {
    info.lastPush = lastPush;
    const age = lastPush ? hoursSince(lastPush, now) : Infinity;
    if (lastPush) info.lastPushAgeH = Math.round(age * 10) / 10;
    if (!(age < T.HOME_PUSH_MAX_AGE_H) && !problems.length) {
      problems.push("המחשב בבית לא העלה נתונים (HOT/ערוץ 14) " + (lastPush ? "מאז " + new Date(lastPush).toLocaleString("he-IL", { timeZone: "Asia/Jerusalem", day: "numeric", month: "numeric" }) : "כבר הרבה זמן") + ". לבדוק את runner.log ב-%LOCALAPPDATA% (תיקייה tv-guide-runner)");
    }
  }
  return { problems, info };
}

// הקומיט האחרון מהבית, דרך GitHub API (ציבורי; GITHUB_TOKEN אם יש, למכסה)
export async function lastHomePush(fetchFn = fetch, token = process.env.GITHUB_TOKEN) {
  try {
    const h = { accept: "application/vnd.github+json", "user-agent": "tv-guide-monitor" };
    if (token) h.authorization = "Bearer " + token;
    const r = await fetchFn("https://api.github.com/repos/eladweiss-ops/tv-guide/commits?per_page=100", { headers: h });
    if (r.status !== 200) return undefined;
    const list = await r.json();
    if (!Array.isArray(list)) return undefined;
    const c = list.find((x) => x && x.commit && String(x.commit.message).startsWith(HOME_MSG));
    return c ? c.commit.committer.date : null;
  } catch (e) { return undefined; }
}

// 🐤 GET /api/status של השרת: {canaryAt, canaryOk, canaryPlan, canaryLag}. st=null (404, לפני פריסה) או בלי השדות = עוד לא נפרס: לא תקלה
export function evaluateCanary(st, now = new Date()) {
  const problems = [], info = {};
  if (!st || typeof st !== "object" || !("canaryAt" in st)) { info.state = "not-deployed"; return { problems, info }; }
  const h = (ms) => (now.getTime() - ms) / 3600000;
  if (!st.canaryAt) {
    if (st.canaryPlan && h(st.canaryPlan) > T.CANARY_LOST_H) problems.push("הבדיקה היומית תוזמנה ב-QStash ולא הגיעה ל-/api/fire (תזכורות לא נורות?)");
    info.state = st.canaryPlan ? "pending" : "never-ran";
    return { problems, info };
  }
  const age = h(st.canaryAt);
  info.state = "ok"; info.ageH = Math.round(age * 10) / 10; if (st.canaryLag != null) info.lagS = Math.round(st.canaryLag / 1000);
  if (!(age < T.CANARY_MAX_AGE_H)) { info.state = "stale"; problems.push("הבדיקה היומית של התזכורות לא רצה " + fmtAge(age) + " (QStash/‏cron)"); }
  // תוזמנה אחרי הירי האחרון ועברו שעתיים: הירי של היום לא הגיע
  else if (st.canaryPlan && st.canaryPlan > st.canaryAt && h(st.canaryPlan) > T.CANARY_LOST_H) { info.state = "lost"; problems.push("הבדיקה היומית תוזמנה ב-QStash ולא הגיעה ל-/api/fire (תזכורות לא נורות?)"); }
  if (st.canaryOk === false) { info.state = "late"; problems.push("הבדיקה היומית הגיעה באיחור של " + Math.round((st.canaryLag || 0) / 60000) + " דקות (QStash מעכב תזכורות)"); }
  return { problems, info };
}

export function parseSiteFiles(indexHtml) {
  const build = (indexHtml.match(/BUILD\s*=\s*"([^"]+)"/) || [])[1] || null;
  const m = indexHtml.match(/TVG\.list\s*=\s*\[([^\]]*)\]/);
  const files = m ? [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]) : [];
  return { build, files };
}

// ───────── רשת ─────────
async function get(fetchFn, url) {
  const ac = new AbortController(), to = setTimeout(() => ac.abort(), 20000);
  try { return await fetchFn(url, { signal: ac.signal, redirect: "follow" }); } finally { clearTimeout(to); }
}
const rnd = (n) => { const c = "abcdefghijklmnopqrstuvwxyz0123456789"; let s = ""; for (let i = 0; i < n; i++) s += c[Math.floor(Math.random() * c.length)]; return s; };

export async function runHealth({ base = SITE, server = SERVER, fetchFn = fetch, now = new Date() } = {}) {
  const problems = [], info = {}, nb = "nocache=" + now.getTime();
  const check = async (label, url, okFn) => {
    try {
      const r = await get(fetchFn, url);
      if (r.status !== 200) { problems.push(label + ": HTTP " + r.status); return null; }
      if (okFn && !(await okFn(r))) return null;
      return r;
    } catch (e) { problems.push(label + ": " + (e.name === "AbortError" ? "תם הזמן" : e.message)); return null; }
  };
  const json = async (label, url) => { const r = await check(label, url); if (!r) return null; try { return await r.json(); } catch { problems.push(label + ": JSON לא תקין"); return null; } };

  let site = { build: null, files: [] };
  try {
    const r = await get(fetchFn, base + "index.html?" + nb);
    if (r.status !== 200) problems.push("index.html: HTTP " + r.status);
    else {
      site = parseSiteFiles(await r.text());
      if (!site.build) problems.push("index.html: לא נמצא BUILD");
      if (!site.files.length) problems.push("index.html: לא נמצאה רשימת קבצי js");
    }
  } catch (e) { problems.push("index.html: " + e.message); }
  info.build = site.build;
  if (site.build) {
    const v = "?v=" + site.build;
    const urls = ["css/app.css" + v, "css/icons.css" + v, ...site.files.map((f) => "js/" + f + ".js" + v), "sw.js", "manifest.webmanifest", "badge-96.png"];
    await Promise.all(urls.map((u) => check(u.split("?")[0], base + u)));
    info.assets = urls.length;
  }
  const guide = await json("guide.json", base + "guide.json?" + nb);
  if (guide) { const g = evaluateGuide(guide, now); problems.push(...g.problems); info.guide = g.info; }
  const nf = await json("netflix.json", base + "netflix.json?" + nb);
  if (nf) { const n = evaluateNetflix(nf, now); problems.push(...n.problems); info.netflix = n.info; }
  // disney.json אופציונלי: TMDB לא מחזיר כרגע זמינות דיסני+ לישראל, אז הקובץ לא נוצר. חסר = לא תקלה (הלקוח מסתיר את המתג)
  let ds = null; try { const rd = await fetch(base + "disney.json?" + nb); if (rd.ok) ds = await rd.json(); } catch (e) {}
  if (ds) { const n = evaluateDisney(ds, now); problems.push(...n.problems); info.disney = n.info; }
  const hot = await json("hot-cache.json", base + "hot-cache.json?" + nb);
  const extra = await json("extra-cache.json", base + "extra-cache.json?" + nb);
  if (hot && extra) { const c = evaluateCaches(hot, extra, now); problems.push(...c.problems); info.caches = c.info; }
  try { // לא חובה: הקובץ קיים רק אחרי שהמשימה בבית רצה פעם אחת עם runner.ps1
    const r = await get(fetchFn, base + "home-status.json?" + nb);
    const st = r.status === 200 ? await r.json().catch(() => null) : null;
    const h = evaluateHome(st, await lastHomePush(fetchFn), now); problems.push(...h.problems); info.home = h.info;
  } catch (e) {}
  // שרת – GET בלבד
  await check("/api/push", server + "/api/push", async (r) => { const j = await r.json().catch(() => null); if (!j || j.scheduler !== true) { problems.push("/api/push: ה-scheduler אינו פעיל"); return false; } return true; });
  await check("/api/rems", server + "/api/rems?t=" + rnd(30), async (r) => { const j = await r.json().catch(() => null); if (!j || !Array.isArray(j.rems) || j.rems.length) { problems.push("/api/rems: תשובה לא צפויה"); return false; } return true; });
  await check("/cal/*.ics", server + "/cal/" + rnd(30) + ".ics", async (r) => { if (!/text\/calendar/i.test(r.headers.get("content-type") || "")) { problems.push("/cal/*.ics: סוג התוכן אינו text/calendar"); return false; } return true; });

  // 🐤 הבדיקה היומית של שרשרת התזכורות (סטטוס ציבורי, בלי מידע אישי). 404 = עוד לא נפרס
  try {
    const r = await get(fetchFn, server + "/api/status");
    let st = null;
    if (r.status === 200) st = await r.json().catch(() => null);
    else if (r.status !== 404) problems.push("/api/status: HTTP " + r.status);
    const c = evaluateCanary(st, now); problems.push(...c.problems); info.canary = c.info;
  } catch (e) { problems.push("/api/status: " + (e.name === "AbortError" ? "תם הזמן" : e.message)); }

  // cron של התראות המעקב: בלי הרשאה צריך להחזיר 401. 503 = CRON_SECRET לא מוגדר בפרויקט (ההתראות לא ירוצו). GET בלבד, בלי סוד
  try {
    const r = await get(fetchFn, server + "/api/watch-check");
    if (r.status === 503) problems.push("/api/watch-check: CRON_SECRET לא מוגדר ב-Vercel (התראות המעקב לא ירוצו)");
    else if (r.status !== 401) problems.push("/api/watch-check: HTTP " + r.status + " (צפוי 401 בלי הרשאה)");
  } catch (e) { problems.push("/api/watch-check: " + (e.name === "AbortError" ? "תם הזמן" : e.message)); }

  return { ok: problems.length === 0, at: now.toISOString(), problems, info };
}

export function summaryLine(res) {
  const g = (res.info && res.info.guide) || {}, rep = g.channelsReport || {}, n = (res.info && res.info.netflix) || {};
  const c14 = rep["ערוץ 14"];
  return "הכול תקין · " + (g.programs || 0).toLocaleString("en-US") + " תוכניות · " + (g.days || 0) + " ימים · " +
    (c14 && c14.found && !(c14.missing || []).length ? "ערוץ 14 תקין" : "ערוץ 14: בעיה") + " · נטפליקס " + (n.items || 0) + " · דיסני+ " + ((res.info && res.info.disney && res.info.disney.items) || 0);
}

// ───────── CLI ─────────
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
  let res;
  try { res = await runHealth({ base: arg("--base") || SITE, server: arg("--server") || SERVER }); }
  catch (e) { res = { ok: false, at: new Date().toISOString(), problems: ["בדיקת הבריאות עצמה קרסה: " + e.message], info: {} }; }
  const out = JSON.stringify(res, null, 2);
  if (arg("--out")) fs.writeFileSync(arg("--out"), out);
  console.log(out);
  console.error(res.ok ? "🟢 " + summaryLine(res) : "🔴 " + res.problems.length + " בעיות:\n- " + res.problems.join("\n- "));
  process.exit(0);
}
