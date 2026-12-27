// ימים שחסרים (או נחתכו) בלוח החדש נשארים מהלוח הקודם.
// למה: ב-23.12.2026 וואלה החזיר לספורט 2/4/6 רק 5 תוכניות עד 06:00, והן דרסו לוח מלא של 4-5 ימים מאתמול.
// רץ אחרי כל ההשלמות מאתרי הערוצים (enrich_*), כך שהסדר הוא: וואלה → אתר הערוץ (טרי) → הלוח הקודם (מוצא אחרון).
// הרצה: node keep_days.mjs [guide-prev.json]   (scrape.mjs כותב את guide-prev.json; לא נכנס למאגר)
//
// מה נשאר: רק תוכניות מהיום והלאה, רק בערוצים שניסינו לשלוף מוואלה, ורק בתוך חור של 6 שעות ומעלה בלוח החדש
// שבו ללוח הקודם יש 3 תוכניות ומעלה. לכן אין כפילויות, ויום שנשמר נעלם מעצמו כשהוא עובר.
// תוכניות של הלילה שכבר שודרו לפני הבנייה (kept/carried לא סופרים אותן): אתר כאן פותח כל יום רק ב-02:00–02:30, ולכן אחרי חצות
// מגיע תמיד מהלוח הקודם. מ-3 תוכניות ומעלה זה נרשם ככישלון, אף שהלוח מהבנייה והלאה מלא וטרי (24, 25 ו-27.12.2026). הן נשארות בלוח עם k:1.
// נרשם ב-guide.json: k:1 על כל תוכנית שנשמרה (retry.mjs מחליף רק אותן) · kept = {ערוץ: {יום: כמה תוכניות נשמרו}} · carried = ערוצים שנכשלו בוואלה והיום/מחר שלהם מהלוח הקודם (לניטור)
import { readFile, writeFile } from "node:fs/promises";

export const GAP_MIN = 360, MIN_IN_GAP = 3, MIN_CHANNEL = 5;
const toMin = (s) => Date.parse(s + ":00Z") / 60000;
const key = (x) => String(x).replace(/\d{4}\/\d{2}|\d{1,2}\.\d{1,2}/g, "").replace(/[^\p{L}\p{N}]/gu, "");
const same = (a, b) => { a = key(a); b = key(b); return !!a && !!b && (a.includes(b) || b.includes(a)); };
export const ilNow = (now = new Date()) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Jerusalem", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now).replace(" ", "T");
export const ilToday = (now = new Date()) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Jerusalem" }).format(now);
const nextDay = (d) => new Date(Date.parse(d + "T12:00:00Z") + 864e5).toISOString().slice(0, 10);

// התוכניות מהלוח הקודם שנופלות בחורים של הלוח החדש. fresh/prev: תוכניות של ערוץ אחד
export function pickKept(fresh, prev, today) {
  const F = fresh.map((p) => ({ t: toMin(p.start), title: p.title })).sort((a, b) => a.t - b.t);
  const gaps = new Map(); // תחילת החור → התוכניות שבו
  for (const p of prev.filter((x) => x.start >= today + "T00:00").sort((a, b) => (a.start < b.start ? -1 : 1))) {
    const t = toMin(p.start);
    let before = null, after = null;
    for (const f of F) { if (f.t <= t) before = f; else { after = f; break; } }
    if ((after ? after.t : Infinity) - (before ? before.t : -Infinity) < GAP_MIN) continue;
    if (before && (t - before.t < 10 || (t - before.t < 45 && same(p.title, before.title)))) continue; // אותה תוכנית, בהזזה קטנה
    if (after && after.t - t < 5) continue;
    const g = before ? before.t : -Infinity;
    if (!gaps.has(g)) gaps.set(g, []);
    gaps.get(g).push(p);
  }
  return [...gaps.values()].filter((l) => l.length >= MIN_IN_GAP).flat();
}

// כל מה שנשמר ביום הזה כבר שודר, ותוך פחות מ-6 שעות אחריו מתחיל הלוח הטרי: אין מה לנסות שוב ואין על מה להתריע
const airedOnly = (list, fresh, nowIl) => {
  const last = list[list.length - 1].start;
  return last < nowIl && fresh.some((p) => p.start > last && toMin(p.start) - toMin(last) < GAP_MIN);
};

// nowIl = שעת הבנייה בישראל, "YYYY-MM-DDTHH:MM" (ברירת המחדל, תחילת היום: כלום עוד לא שודר).
// prev: {tried:[id], failed:[id], channels, programs}. משנה את guide במקום, מחזיר {id: {day: n}}
export function keepDays(guide, prev, today = ilToday(), nowIl = today + "T00:00") {
  const tried = new Set(prev.tried.map(String)), kept = {}, touched = new Set();
  const group = (list) => { const m = new Map(); for (const p of list) { const k = String(p.ch); if (!m.has(k)) m.set(k, []); m.get(k).push(p); } return m; };
  const now = group(guide.programs), old = group(prev.programs), add = [];
  for (const c of prev.channels) {
    const id = String(c.id);
    if (!tried.has(id)) continue;
    const fresh = now.get(id) || [], keep = pickKept(fresh, old.get(id) || [], today);
    if (!keep.length || fresh.length + keep.length < MIN_CHANNEL) continue;
    if (!guide.channels.some((x) => String(x.id) === id)) guide.channels.push({ id: c.id, name: c.name, prov: c.prov || "" });
    touched.add(id);
    for (const p of keep) add.push({ ...p, k: 1 });
    for (const [d, list] of group(keep.map((p) => ({ ...p, ch: p.start.slice(0, 10) })))) if (!airedOnly(list, fresh, nowIl)) (kept[id] = kept[id] || {})[d] = list.length;
  }
  if (add.length) {
    // כל תוכניות הערוץ יחד ולפי הזמן, במקום שבו הערוץ מופיע בקובץ
    const ids = touched, merged = group([...guide.programs.filter((p) => ids.has(String(p.ch))), ...add]);
    guide.programs = guide.programs.filter((p) => !ids.has(String(p.ch)));
    for (const l of merged.values()) guide.programs.push(...l.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0)));
  }
  // ערוץ שנכשל בוואלה, האתר שלו לא מילא אותו וגם בלוח הקודם אין לו כלום: לא נשאר בלוח כערוץ ריק
  const has = new Set(guide.programs.map((p) => String(p.ch))), failed = new Set((prev.failed || []).map(String));
  guide.channels = guide.channels.filter((c) => has.has(String(c.id)) || !failed.has(String(c.id)));
  const near = [today, nextDay(today)];
  const carried = [...failed].filter((id) => kept[id] && near.some((d) => kept[id][d]));
  if (carried.length) guide.carried = carried; else delete guide.carried;
  if (Object.keys(kept).length) guide.kept = kept; else delete guide.kept;
  return kept;
}

async function main() {
  const guide = JSON.parse(await readFile("guide.json", "utf8"));
  const prev = JSON.parse(await readFile(process.argv[2] || "guide-prev.json", "utf8"));
  const nowIl = ilNow(), kept = keepDays(guide, prev, nowIl.slice(0, 10), nowIl);
  for (const [id, days] of Object.entries(kept)) console.log(`נשמר מהלוח הקודם: ${id} ${(guide.channels.find((c) => String(c.id) === id) || {}).name}: ${Object.entries(days).map(([d, n]) => d + " (" + n + ")").join(", ")}`);
  console.log(`keep_days: ${Object.keys(kept).length} ערוצים, נכשלו לגמרי בוואלה: ${(prev.failed || []).join(",") || "-"}, מוצגים היום/מחר מהלוח הקודם: ${(guide.carried || []).join(",") || "-"}`);
  await writeFile("guide.json", JSON.stringify(guide));
}

if (process.argv[1] && process.argv[1].endsWith("keep_days.mjs")) main().catch((e) => { console.error("keep_days:", e.message); process.exit(0); });
