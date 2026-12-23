// מוסיף לתוכניות של ערוצי ספורט 1-4 ו-6 (צ'רלטון) את שם המשחק והמסגרת, מהלוח באתר ספורט 1.
// וואלה כותבת למשל "ליגת ווינר 26/27", והאתר כותב "מכבי ת"א - הפועל חיפה · ליגת ווינר 2026/27".
// הרצה: node enrich_sport1.mjs   (אחרי scrape.mjs). כישלון לא נוגע ב-guide.json.
import { readFile, writeFile } from "node:fs/promises";
import { fits, agreement, betterTitle, looksComplete } from "./sportfit.mjs";
import { fillGaps, nextDays } from "./fill.mjs";

const BASE = "https://sport1.maariv.co.il/broadcast-schedule/";
const SITE = { 1: "2", 2: "3", 3: "4", 4: "5", 6: "1" }; // מספר הערוץ → channel_id באתר
// המזהים הקבועים של הערוצים. שני שימושים:
// 1. ערוץ שנעלם מוואלה לגמרי (ספורט 1: הדף ריק מ-2.12.2026; ספורט 2/3/4/6 ב-10.12 וב-17.12) – נבנה מהאתר, באותו מזהה (תזכורות/מועדפים נשמרים)
// 2. ערוץ שוואלה נתן לו פחות מיום מלא אחד (23.12.2026: 5 תוכניות) – אין במה למדוד הסכמה עם האתר, אבל המזהה מוכר ולכן משלימים
export const FALLBACK = {
  1: [{ id: "3540", name: "ספורט 1 HD", prov: "yes" }],
  2: [{ id: "520", name: "ספורט 2", prov: "hot" }],
  3: [{ id: "3762", name: "SPORT 3 HD", prov: "hot" }, { id: "3761", name: "SPORT 3", prov: "hot" }],
  4: [{ id: "3763", name: "SPORT 4", prov: "hot" }],
  6: [{ id: "3539", name: "ספורט 6 HD", prov: "hot" }],
};
const HEADERS = { "user-agent": "Mozilla/5.0 (personal TV guide)", "accept-language": "he" };
const MIN_DAY = 6; // פחות מזה ביום בוואלה = יום חלקי (כמו minPerDay של fillGaps)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function clean(s) {
  return String(s || "").replace(/<[^>]+>/g, "")
    .replace(/&#(\d+);/g, (m, d) => String.fromCharCode(+d)).replace(/&quot;/g, '"').replace(/&#039;|&apos;/g, "'")
    .replace(/&amp;/g, "&").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
}

// ערוץ שאין בלוח (אין ערוץ עם המספר הזה) – מוסיפים אותו מהאתר. items: [{start,title,desc,lv}]
export function addMissing(guide, no, items) {
  const fb = FALLBACK[no];
  if (!fb || items.length < 10) return 0;
  if (guide.channels.some((c) => sportNo(c.name) === +no && guide.programs.some((p) => String(p.ch) === String(c.id)))) return 0;
  const ids = new Set(fb.map((f) => f.id));
  guide.programs = guide.programs.filter((p) => !ids.has(String(p.ch)));
  for (const f of fb) {
    if (!guide.channels.some((c) => String(c.id) === f.id)) guide.channels.push({ ...f });
    for (const x of items) { const p = { ch: f.id, start: x.start, title: x.title }; if (x.desc) p.desc = x.desc; if (x.lv != null) p.lv = x.lv; guide.programs.push(p); }
  }
  return items.length;
}

// הערוצים שמותר להשלים מהאתר: כאלה שהלוח שלהם בוואלה מסכים עם האתר (ממוצע 60%+), או מזהה מוכר שאין לו אפילו יום מלא אחד למדוד
export function fillable(guide, no, agr) {
  const known = new Set((FALLBACK[no] || []).map((f) => f.id));
  return guide.channels.filter((c) => sportNo(c.name) === +no).map((c) => c.id).filter((id) => {
    const a = agr.get(String(id)) || [];
    return a.length ? a.reduce((x, y) => x + y, 0) / a.length >= 0.6 : known.has(String(id));
  });
}

// יום חלקי בוואלה (פחות מ-MIN_DAY) ביום שהאתר מפרסם בו לוח מלא: מוחקים אותו, כדי ש-fillGaps יכניס את הלוח של האתר במקומו
// (אחרת נשארות המשבצות החלקיות לצד האתר, כפולות ומוזזות). fullDays: Set של YYYY-MM-DD
export function dropPartialDays(guide, ids, fullDays) {
  const set = new Set(ids.map(String)), cnt = new Map();
  for (const p of guide.programs) if (set.has(String(p.ch))) { const k = p.ch + "|" + p.start.slice(0, 10); cnt.set(k, (cnt.get(k) || 0) + 1); }
  const before = guide.programs.length;
  guide.programs = guide.programs.filter((p) => !(set.has(String(p.ch)) && fullDays.has(p.start.slice(0, 10)) && cnt.get(p.ch + "|" + p.start.slice(0, 10)) < MIN_DAY));
  return before - guide.programs.length;
}

// [{time:"19:05", name, desc}]
export function parseDay(html) {
  const out = [];
  for (const b of html.split('class="col-12 show-container"').slice(1)) {
    const t = (b.match(/class="show-starting-time">\s*(\d{1,2}:\d{2})/) || [])[1];
    const name = clean((b.match(/class="show-name">([\s\S]*?)<\/p>/) || [])[1]);
    const desc = clean((b.match(/class="show-description">([\s\S]*?)<\/p>/) || [])[1]);
    const live = /class="show-second-status">\s*ישיר/.test(b);
    if (t && name) out.push({ time: t.padStart(5, "0"), name, desc, live });
  }
  return out;
}

const mins = (hhmm) => { const [h, m] = hhmm.split(":").map(Number); return h * 60 + m; };
const key = (x) => String(x).replace(/^ישיר!?\s*/, "").replace(/[^\p{L}\p{N}]/gu, "");

// ערוץ בלוח של וואלה → מספר ספורט (1-4, 6), לפי השם
export function sportNo(name) {
  const m = String(name).trim().match(/^(?:ספורט|sport)\s*([1-46])(?:\s|$|hd)/i);
  return m ? +m[1] : 0;
}

// מצמיד לכל תוכנית את המשבצת באתר שמתחילה הכי קרוב אליה (עד 20 דקות הפרש)
export function enrich(guide, sched, agr = new Map()) { // sched: Map "<channel>|YYYY-MM-DD" -> items [{time, ...}]
  const chOf = new Map(guide.channels.map((c) => [String(c.id), sportNo(c.name)]).filter((x) => x[1]));
  const key = (x) => String(x).replace(/^ישיר!?\s*/, "").replace(/[^\p{L}\p{N}]/gu, "");
  // התאמה אחד-לאחד: כל משבצת באתר הולכת לתוכנית הכי קרובה אליה בזמן (עד 20 דקות)
  const groups = new Map();
  for (const p of guide.programs) {
    const c = chOf.get(String(p.ch)); if (!c) continue;
    const g = p.ch + "|" + c + "|" + p.start.slice(0, 10); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(p);
  }
  let n = 0;
  for (const [g, progs] of groups) {
    const items = sched.get(g.slice(g.indexOf("|") + 1)); if (!items || !items.length) continue; // כל ערוץ (SD/HD) מותאם בנפרד
    const pick = new Map();
    for (const it of items) {
      let bp = null, bd = 21;
      for (const p of progs) { const d = Math.abs(mins(it.time) - mins(p.start.slice(11, 16))); if (d < bd) { bd = d; bp = p; } }
      if (bp && (!pick.has(bp) || pick.get(bp).d > bd)) pick.set(bp, { it, d: bd });
    }
    const ag = agreement([...pick].map(([p, { it }]) => ({ title: p.title, text: [it.name, it.desc].filter(Boolean).join(" · ") })));
    // הסכמה לכל ערוץ – משלימים ימים רק לערוץ שהלוח שלו מסכים עם האתר. רק יום מלא בוואלה (6+) מצביע:
    // יום חלקי (12.2026: 4 שידורים מוזזים בשעה בספורט 3/4) קיבל 0% והפיל את כל הערוץ מתחת לסף, וההשלמה נחסמה
    if (progs.length >= MIN_DAY) { const ch = g.split("|")[0]; if (!agr.has(ch)) agr.set(ch, []); agr.get(ch).push(ag); }
    if (ag < 0.4) { console.log("ספורט 1: דילגתי על", g, Math.round(ag * 100) + "%"); continue; }
    for (const [p, { it: best }] of pick) {
      const text = [best.name, best.desc].filter(Boolean).join(" · ");
      if (!fits(p.title, text, ag >= 0.6 || pick.get(p).d <= 2)) continue;
      p.lv = best.live ? 1 : 0; // ישיר או מוקלט, לפי האתר
      const bt = betterTitle(p.title, best.name); if (bt) p.title = bt;
      if (p.desc) continue;
      if (!text) continue;
      if (key(best.name).startsWith(key(p.title)) || key(p.title).startsWith(key(best.name))) {
        // הכותרת בוואלה זהה לשם באתר – התוספת שהאתר נותן היא המסגרת ("ליגה איטלקית 2026/27")
        if (!best.desc || key(best.desc).startsWith(key(best.name)) || key(best.desc).startsWith(key(p.title))) continue;
        p.desc = best.desc; n++; continue;
      }
      p.desc = text; n++;
    }
  }
  return n;
}

async function main() {
  const guide = JSON.parse(await readFile("guide.json", "utf8"));
  // --only 2,4 : רק הערוצים האלה (retry.mjs – ניסיון חוזר לערוץ שחסר, בלי למשוך את כל האתר)
  const oi = process.argv.indexOf("--only"), only = oi > 0 ? new Set(String(process.argv[oi + 1]).split(",")) : null;
  const site = Object.entries(SITE).filter(([no]) => !only || only.has(no));
  // כל הימים שבלוח + עד 9 ימים קדימה (האתר מפרסם לוח מלא רק ~4 ימים, ואחריהם רק שידורים ישירים גדולים)
  const days = [...new Set([...guide.programs.map((p) => p.start.slice(0, 10)), ...nextDays(9)])].sort().filter((d) => d >= nextDays(1)[0]).slice(0, 10);
  const sched = new Map();
  let ok = 0, fail = 0;
  for (const [no, id] of site) {
    for (const day of days) {
      try {
        const res = await fetch(`${BASE}?day_selected=${day}&channel_id=${id}`, { headers: HEADERS });
        if (!res.ok) throw new Error(String(res.status));
        sched.set(no + "|" + day, parseDay(await res.text())); ok++;
      } catch (e) { fail++; if (fail === 1) console.error("sport1:", e.message); }
      await sleep(300);
    }
  }
  const agr = new Map();
  const n = enrich(guide, sched, agr);
  // ימים שחסרים בוואלה לערוץ מסוים – משלימים מהלוח של האתר, רק ביום שהאתר מפרסם לו לוח מלא (10+ משבצות; אחרת זה רק שידורים ישירים בודדים)
  // ורק לערוץ שהלוח שלו בוואלה מסכים עם האתר (ממוצע הסכמה 60%+), כדי לא להשלים ערוץ אחר עם שם דומה
  let filled = 0;
  for (const [no] of site) {
    const ids = fillable(guide, no, agr);
    const items = [];
    for (const day of days) if (looksComplete(sched.get(no + "|" + day) || [], 10, 540)) for (const it of sched.get(no + "|" + day)) {
      // "סיכום המחזור בגרמניה" + "סיכום המחזור בגרמניה 2026/27" – התוספת היא רק העונה, לא תקציר
      const dd = it.desc && key(it.desc).startsWith(key(it.name)) ? "" : it.desc || "";
      items.push({ start: day + "T" + it.time, title: it.name, desc: dd, lv: it.live ? 1 : 0 });
    }
    const fullDays = new Set(items.map((x) => x.start.slice(0, 10)));
    const dropped = dropPartialDays(guide, ids, fullDays);
    if (dropped) console.log(`ספורט ${no}: ${dropped} שידורים מימים חלקיים בוואלה הוחלפו בלוח של האתר`);
    const added = addMissing(guide, no, items);
    if (added) { console.log(`ספורט ${no}: לא נמצא בוואלה – נבנה מהאתר (${added} שידורים, ${new Set(items.map((x) => x.start.slice(0, 10))).size} ימים)`); filled += added; continue; }
    filled += fillGaps(guide, ids, items);
  }
  console.log(`ספורט 1: ${ok} עמודים נקראו, ${fail} נכשלו, ${n} תוכניות קיבלו פירוט, ${filled} שידורים הושלמו בימים חסרים`);
  if (n || filled) await writeFile("guide.json", JSON.stringify(guide));
}

if (process.argv[1] && process.argv[1].endsWith("enrich_sport1.mjs")) {
  main().catch((e) => { console.error("enrich_sport1:", e.message); process.exit(0); });
}
