// ניסיון חוזר במהלך היום לערוצים שחזרו חסרים בלילה (.github/workflows/retry.yml).
// למה: ב-44 לילות (10.11–23.12.2026) היו 0–8 ערוצים בלילה שוואלה החזיר קצרים או ריקים, ובלי ניסיון חוזר הם חיכו 24 שעות.
//
//   node retry.mjs --mark                 סוף העדכון הלילי (update.yml): רושם ב-guide.json את short – מי חסר וממתי
//   node retry.mjs --due [--state f]      האם להריץ עכשיו? מדפיס run=0/1 ו-ids=… (ל-GITHUB_OUTPUT). בלי רשת
//   node retry.mjs --fetch [--state f]    מושך רק את הערוצים החסרים לתיקייה זמנית retry-work/. לא נוגע ב-guide.json
//   node retry.mjs --apply                ממזג מ-retry-work/ ל-guide.json, רק אם משהו באמת השתפר. מדפיס changed=0/1. אפשר להריץ שוב על guide.json חדש יותר
//
// guide.json: short = {ערוץ: {name, prov, since: היום שבו התחיל להיות חסר, want: כמה ימים אמורים להיות, x?: 1, at?}} · retried = {at, ids} – מה הושלם היום
import { readFile, writeFile, mkdir, rm, copyFile } from "node:fs/promises";
import { existsSync, appendFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BASE, get, readChannel } from "./scrape.mjs";
import { pickKept, ilToday, MIN_IN_GAP } from "./keep_days.mjs";
import { sportNo } from "./enrich_sport1.mjs";
import { isSport5Like } from "./enrich_sport5.mjs";
import { oneNo } from "./enrich_one.mjs";

export const R = {
  MAX_TRIES: 4,          // ניסיונות ביום, לכל הערוצים החסרים יחד
  GAP_MIN: 150,          // לפחות שעתיים וחצי בין ניסיון לניסיון, וגם אחרי העדכון הלילי
  FROM: "06:30", TO: "21:00", // שעון ישראל. אחרי 21:00 העדכון של 04:20 כבר קרוב
  MAX_NIGHTS: 3,         // ערוץ שחסר יותר מ-3 לילות ברצף (בדרך כלל ערוץ שוואלה הורידה): רק העדכון הלילי ממשיך לנסות
  FORGET_NIGHTS: 14,     // ערוץ שנעלם מוואלה לגמרי: שבועיים, ואז יורד מהרשימה (ערוץ שנסגר)
  NEAR: 3,               // רק ארבעת הימים הקרובים (כמו הניטור, minDays). יום רחוק יותר יתמלא בעדכון הלילי הבא
};
export const EXTRA = { x14: "ערוץ 14", xi24: "i24NEWS", xknesset: "ערוץ הכנסת", xkids: "כאן חינוכית" }; // extra_channels.mjs

const ROOT = path.dirname(fileURLToPath(import.meta.url)), WORK = "retry-work";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const addDays = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const nights = (since, today) => Math.round((Date.parse(today) - Date.parse(since)) / 864e5);
const dayOf = (p) => p.start.slice(0, 10);
const byStart = (a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0);
const group = (list) => { const m = new Map(); for (const p of list || []) { const k = String(p.ch); if (!m.has(k)) m.set(k, []); m.get(k).push(p); } return m; };
const ilTime = (now) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Jerusalem", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now);
const minOf = (s) => Date.parse(s + ":00Z") / 60000;
const norm = (s) => String(s).replace(/\s|HD/gi, "").toLowerCase();
const nearKept = (kept, today) => Object.keys(kept || {}).some((d) => d >= today && d <= addDays(today, R.NEAR));
// כמה ימים מהיום והלאה עם 3 תוכניות ומעלה
export function daysAhead(progs, today) {
  const n = new Map(); for (const p of progs || []) if (dayOf(p) >= today) n.set(dayOf(p), (n.get(dayOf(p)) || 0) + 1);
  return [...n.values()].filter((x) => x >= MIN_IN_GAP).length;
}

// ───────── סוף הלילה: מי חסר ─────────
// prev = guide-prev.json (scrape.mjs → savePrev). extra = extra-cache.json אחרי extra_channels.mjs. משנה את guide במקום
export function markShort(guide, prev, extra = {}, today = ilToday()) {
  const now = group(guide.programs), old = group(prev.programs), was = prev.short || {}, short = {};
  const prevDay = prev.updated ? ilToday(new Date(prev.updated)) : addDays(today, -1);
  const names = new Map([...(prev.channels || []), ...guide.channels].map((c) => [String(c.id), c]));
  for (const id of new Set([...(prev.channels || []).map((c) => String(c.id)), ...Object.keys(was)])) {
    if (EXTRA[id]) continue;
    const w = was[id], before = old.get(id) || [];
    if (!w && !before.some((p) => dayOf(p) >= prevDay)) continue; // גם אתמול לא היה לו לוח (ערוץ 24): לא חדש
    const want = w ? w.want : Math.max(1, Math.min(3, daysAhead(before, today)));
    const kept = nearKept((guide.kept || {})[id], today), have = daysAhead(now.get(id), today);
    if (!kept && have >= (w ? want : 1)) continue;
    const since = w ? w.since : nearKept((prev.kept || {})[id], prevDay) ? prevDay : today; // היה חסר עוד לפני שהתחלנו לרשום
    if (!have && nights(since, today) > R.FORGET_NIGHTS) continue;
    const c = names.get(id) || {};
    short[id] = { name: c.name || (w && w.name) || id, prov: c.prov || (w && w.prov) || "", since, want };
  }
  // הערוצים של extra_channels.mjs: מטמון שלא התעדכן בריצה הזו = המקור נכשל הלילה
  for (const [id, name] of Object.entries(EXTRA)) {
    if (guide.channels.some((c) => String(c.id) !== id && norm(c.name) === norm(name))) continue; // וואלה מביא אותו
    if (((extra[id] || {}).at || "") >= guide.updated) continue;
    short[id] = { name, prov: "both", since: (was[id] && was[id].since) || today, want: 1, x: 1, at: guide.updated };
  }
  if (Object.keys(short).length) guide.short = short; else delete guide.short;
  delete guide.retried;
  return short;
}

// ───────── האם לנסות עכשיו ─────────
// הרשימה נקראת מ-guide.json ולא ממצב הריצות: אם המחשב בבית דרס תיקון, הערוץ חוזר להמתין לבד
export function pending(guide, extra = {}, today = ilToday(), done = []) {
  return Object.fromEntries(Object.entries(guide.short || {}).filter(([id, s]) => {
    if (nights(s.since, today) >= R.MAX_NIGHTS || done.includes(id)) return false;
    return s.x ? ((extra[id] || {}).at || "") <= s.at : true; // המחשב בבית כבר הביא אותו
  }));
}

const todayState = (state, today) => (state && state.day === today ? { day: today, tries: state.tries || [], done: state.done || [] } : { day: today, tries: [], done: [] });
export function due({ guide, extra, state, now = new Date(), force = false }) {
  const today = ilToday(now), st = todayState(state, today), t = ilTime(now);
  const no = (why) => ({ run: false, ids: [], why });
  if (!guide || !guide.updated || ilToday(new Date(guide.updated)) !== today) return no("הלוח עוד לא נבנה היום"); // תקלה אחרת, עם התראה משלה
  const ids = Object.keys(pending(guide, extra, today, st.done));
  if (!ids.length) return no("אין ערוצים חסרים");
  if (force) return { run: true, ids, why: "ידני" };
  if (t < R.FROM || t >= R.TO) return no("מחוץ לשעות " + R.FROM + "–" + R.TO);
  if (st.tries.length >= R.MAX_TRIES) return no("נגמרו הניסיונות להיום");
  const last = Math.max(Date.parse(guide.updated), ...st.tries.map((x) => Date.parse(x)));
  if (now.getTime() - last < R.GAP_MIN * 60000) return no("עברו פחות מ-" + R.GAP_MIN + " דקות");
  return { run: true, ids, why: "ניסיון " + (st.tries.length + 1) + " מתוך " + R.MAX_TRIES };
}

// ───────── משיכה ─────────
// אילו אתרי ערוצים צריך, לפי השמות. רק אלה שנוגעים לערוצים החסרים
export function planEnrich(names) {
  const s1 = [...new Set(names.map(sportNo).filter(Boolean))], out = [], has = (re) => names.some((n) => re.test(String(n).trim()));
  if (has(/^רשת(\s|$)/)) out.push(["enrich13.mjs"]);
  if (s1.length) out.push(["enrich_sport1.mjs", "--only", s1.join(",")]);
  if (names.some(isSport5Like)) out.push(["enrich_sport5.mjs"]);
  if (has(/^(HD )?כאן( 11)?( HD)?$/)) out.push(["enrich_kan.mjs"]);
  if (names.some(oneNo)) out.push(["enrich_one.mjs"]);
  if (has(/^(ערוץ\s+)?קשת( 12)?( hd)?$/i)) out.push(["enrich_keshet.mjs"]);
  return out;
}

// load(id) → HTML. שלוש תקלות רשת ברצף, או חסימה (403/429): עוצרים ולא ממשיכים ללחוץ על וואלה
export async function fetchWalla(list, load, { today = new Date(), wait = 1000, log = console.log } = {}) {
  const channels = [], programs = []; let bad = 0;
  for (const [i, [id, s]] of list.entries()) {
    let name = s.name;
    try {
      if (bad < 3) {
        const r = readChannel(id, await load(id), today); bad = 0;
        if (r.fail) log(`${id} ${s.name}: עדיין ${r.fail === "old" ? "לוח ישן" : "ריק"} בוואלה (${r.count})`);
        else { name = r.name || name; programs.push(...r.programs); log(`${id} ${name}: ${r.count} תוכניות בוואלה`); }
      }
    } catch (e) { bad = /→ (403|429)$/.test(e.message) ? 3 : bad + 1; log(`${id} ${s.name}: ${e.message}`); if (bad >= 3) log("וואלה לא זמין, ממשיכים רק לאתרי הערוצים"); }
    channels.push({ id, name, prov: s.prov || "" }); // גם ערוץ ריק נכנס, כדי שאתר הערוץ ימלא אותו
    if (i < list.length - 1 && bad < 3) await sleep(wait);
  }
  return { channels, programs };
}

const readJson = async (f, dflt = null) => { try { return JSON.parse(await readFile(f, "utf8")); } catch { return dflt; } };
function step(args, timeout = 240000) {
  const r = spawnSync(process.execPath, [path.join(ROOT, args[0]), ...args.slice(1)], { cwd: WORK, stdio: "inherit", timeout });
  if (r.status !== 0) console.log(`${args[0]}: נכשל (${r.error ? r.error.code : r.status}), ממשיכים`);
}

async function fetchAll(statePath, now = new Date()) {
  const guide = await readJson("guide.json"), extra = await readJson("extra-cache.json", {}), today = ilToday(now);
  const st = todayState(await readJson(statePath, null), today), want = Object.entries(pending(guide, extra, today, st.done));
  st.tries.push(now.toISOString()); // נרשם לפני המשיכה: גם ניסיון שקרס נספר
  await writeFile(statePath, JSON.stringify(st));
  await rm(WORK, { recursive: true, force: true }); await mkdir(WORK);
  const walla = want.filter(([, s]) => !s.x), xs = want.filter(([, s]) => s.x).map(([id]) => id);
  const g = walla.length ? await fetchWalla(walla, (id) => get(`${BASE}/channel/${id}`, 2)) : { channels: [], programs: [] };
  await writeFile(path.join(WORK, "guide.json"), JSON.stringify({ updated: now.toISOString(), ...g }));
  for (const f of ["hot-cache.json", "desc-memory.json", "extra-cache.json"]) if (existsSync(f)) await copyFile(f, path.join(WORK, f));
  for (const a of planEnrich(g.channels.map((c) => c.name))) step(a);
  // תקצירים: HOT דרך הממסר (אם מוגדר) רק כשיש מה להשלים, ואז המטמון וזיכרון התקצירים. המטמונים המעודכנים נשארים בתיקייה הזמנית
  const got = mergeRetry(structuredClone(guide), await readJson(path.join(WORK, "guide.json")), { extra, now }).changed.length;
  if ((got || xs.includes("x14")) && process.env.HOT_RELAY_URL) step(["tools/il-relay/fetch.mjs"], 130000);
  if (xs.length) step(["extra_channels.mjs"]);
  if (got) {
    step(["enrich_hot.mjs", "--apply-cache"]);
    if (existsSync(path.join(WORK, "hot-raw.json"))) step(["enrich_hot.mjs", "--from", "hot-raw.json"]);
    step(["desc_memory.mjs"]);
  }
  // מקור שהצליח עכשיו אבל נתן בדיוק את מה שכבר יש: לא מנסים אותו שוב היום
  const fx = (await readJson(path.join(WORK, "extra-cache.json"), {})) || {};
  st.done.push(...xs.filter((id) => ((fx[id] || {}).at || "") >= now.toISOString()));
  await writeFile(statePath, JSON.stringify(st));
}

// ───────── מיזוג ─────────
const same = (a, b) => { a = norm(a).replace(/[^\p{L}\p{N}]/gu, ""); b = norm(b).replace(/[^\p{L}\p{N}]/gu, ""); return !!a && !!b && (a.includes(b) || b.includes(a)); };

// ערוץ אחד. מחליף רק ימים שהושלמו מהלוח הקודם או שיש בהם חור; יום תקין מהלילה נשאר בדיוק כמו שהוא.
// kept = {יום: כמה} של הערוץ. מחזיר null כשאין שיפור
export function mergeChannel(cur, fresh, kept = {}, today, nowIl) {
  const F = group(fresh.filter((p) => dayOf(p) >= today).map((p) => ({ ...p, ch: dayOf(p) }))), C = group(cur.map((p) => ({ ...p, ch: dayOf(p) })));
  const desc = new Map(cur.map((p) => [p.start + "|" + p.title, p])), left = { ...kept }, days = [];
  const out = new Map([...C]), allHoles = pickKept(fresh, cur, today);
  for (const [d, f] of [...F].sort()) {
    const c = C.get(d) || [], had = kept[d] || 0;
    if (f.length < MIN_IN_GAP) continue;
    if (!had && pickKept(cur, f, today).length < MIN_IN_GAP) continue; // אין חור: לא נוגעים
    f.sort(byStart);
    const hole = allHoles.filter((p) => dayOf(p) === d), inHole = new Set(hole.map((p) => p.start)), first = f[0]; // מה שהלוח הטרי עדיין לא מכסה – נשאר
    // כמה תוכניות מהלוח הקודם (k) עוד לפנינו, לפני ואחרי. כמעט אותו דבר = המקור עדיין קטוע באותו מקום
    const old = (l) => l.filter((p) => p.k && p.start >= nowIl).length, wasOld = old(c), isOld = old(hole);
    if (had && (!wasOld || (isOld && wasOld - isOld < MIN_IN_GAP))) continue;
    // תוכניות שכבר שודרו היום ווואלה הוריד: נשארות, בשביל "שודר" וההיסטוריה
    const aired = c.filter((p) => !inHole.has(p.start) && p.start < nowIl && p.start < first.start && minOf(first.start) - minOf(p.start) >= 5 && !(minOf(first.start) - minOf(p.start) < 45 && same(p.title, first.title)));
    const next = [...f, ...hole, ...aired].sort(byStart);
    if (!had && next.length <= c.length) continue;
    out.set(d, next); days.push(d);
    if (isOld) left[d] = isOld; else delete left[d];
  }
  if (!days.length) return null;
  const ch = String((fresh[0] || cur[0]).ch), programs = [];
  for (const [, list] of [...out].sort()) for (const p of list) {
    const q = { ...p, ch }, o = desc.get(p.start + "|" + p.title);
    if (o && !q.desc && o.desc) { q.desc = o.desc; if (o.rr && q.rr == null) q.rr = o.rr; } // אותה תוכנית באותה שעה: התקציר מהלילה נשאר
    if (o && o.lv != null && q.lv == null) q.lv = o.lv;
    if (o && o.u && !q.u) q.u = o.u;
    programs.push(q);
  }
  return { programs, kept: left, days };
}

// work = retry-work/guide.json, workExtra = retry-work/extra-cache.json. משנה את guide ו-extra במקום
export function mergeRetry(guide, work, { extra = {}, workExtra = {}, now = new Date() } = {}) {
  const today = ilToday(now), nowIl = today + "T" + ilTime(now), changed = [];
  const cur = group(guide.programs), fresh = group((work && work.programs) || []), replace = new Map();
  const wait = pending(guide, extra, today), short = guide.short || {};
  for (const [id, s] of Object.entries(wait)) {
    const c = cur.get(id) || [], f = fresh.get(id) || [];
    if (s.x) {
      const e = workExtra[id];
      if (!f.length || !e || !(e.at > s.at)) continue;
      const sig = (l) => l.filter((p) => dayOf(p) >= today).map((p) => p.start + p.title).sort().join("|");
      delete short[id];
      if (sig(f) === sig(c)) continue;
      replace.set(id, [...c.filter((p) => dayOf(p) < today), ...f]); extra[id] = e;
      changed.push({ id, name: s.name, days: [...new Set(f.map(dayOf))].filter((d) => d >= today) });
      continue;
    }
    if (!f.length) continue;
    const r = mergeChannel(c, f, (guide.kept || {})[id] || {}, today, nowIl);
    if (!r) continue;
    replace.set(id, r.programs);
    if (guide.kept) { if (Object.keys(r.kept).length) guide.kept[id] = r.kept; else delete guide.kept[id]; }
    if (guide.carried && ![today, addDays(today, 1)].some((d) => r.kept[d])) guide.carried = guide.carried.filter((x) => String(x) !== id);
    if (!guide.channels.some((x) => String(x.id) === id)) guide.channels.push({ id, name: s.name, prov: s.prov || "" });
    if (!nearKept(r.kept, today) && daysAhead(r.programs, today) >= s.want) delete short[id];
    changed.push({ id, name: s.name, days: r.days });
  }
  if (!changed.length) return { changed };
  // תוכניות הערוץ נשארות במקום שבו היו בקובץ; ערוץ שחזר נכנס לסוף
  const programs = [], put = new Set();
  for (const p of guide.programs) {
    const id = String(p.ch); if (!replace.has(id)) { programs.push(p); continue; }
    if (!put.has(id)) { put.add(id); programs.push(...replace.get(id)); }
  }
  for (const [id, l] of replace) if (!put.has(id)) programs.push(...l);
  guide.programs = programs;
  if (Object.keys(short).length) guide.short = short; else delete guide.short;
  if (guide.kept && !Object.keys(guide.kept).length) delete guide.kept;
  if (guide.carried && !guide.carried.length) delete guide.carried;
  guide.updated = now.toISOString(); // team-sync בשרת מזהה לפיו לוח חדש
  guide.retried = { at: guide.updated, ids: [...new Set([...((guide.retried || {}).ids || []), ...changed.map((x) => x.id)])] };
  return { changed };
}

// ───────── CLI ─────────
async function main() {
  const has = (k) => process.argv.includes(k), arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
  const statePath = arg("--state", "retry-state.json");
  const output = (o) => { const t = Object.entries(o).map(([k, v]) => k + "=" + v).join("\n"); console.log(t); if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, t + "\n"); };
  if (has("--mark")) {
    const guide = await readJson("guide.json"), prev = await readJson("guide-prev.json");
    if (!guide || !prev) throw new Error("אין guide.json / guide-prev.json");
    const s = markShort(guide, prev, await readJson("extra-cache.json", {}));
    await writeFile("guide.json", JSON.stringify(guide));
    console.log("retry: מחכים לניסיון חוזר: " + (Object.entries(s).map(([id, x]) => `${id} ${x.name} (מ-${x.since})`).join(", ") || "אף ערוץ"));
  } else if (has("--due")) {
    const d = due({ guide: await readJson("guide.json"), extra: await readJson("extra-cache.json", {}), state: await readJson(statePath, null), force: has("--force") });
    console.log("retry: " + d.why); output({ run: d.run ? 1 : 0, ids: d.ids.join(",") });
  } else if (has("--fetch")) await fetchAll(statePath);
  else if (has("--apply")) {
    const guide = await readJson("guide.json"), extra = await readJson("extra-cache.json", {}), work = await readJson(path.join(WORK, "guide.json"));
    const r = guide && work ? mergeRetry(guide, work, { extra, workExtra: await readJson(path.join(WORK, "extra-cache.json"), {}) }) : { changed: [] };
    for (const c of r.changed) console.log(`הושלם: ${c.id} ${c.name}: ${c.days.join(", ")}`);
    if (r.changed.length) { await writeFile("guide.json", JSON.stringify(guide)); if (r.changed.some((c) => EXTRA[c.id])) await writeFile("extra-cache.json", JSON.stringify(extra)); }
    const left = Object.values(pending(guide || {}, extra)).map((s) => s.name);
    console.log("retry: " + (r.changed.length ? r.changed.length + " ערוצים הושלמו" : "אין שיפור, לא משנים את הלוח") + ". עדיין חסרים: " + (left.join(", ") || "-"));
    output({ changed: r.changed.length ? 1 : 0 });
  } else { console.error("שימוש: node retry.mjs --mark | --due | --fetch | --apply"); process.exitCode = 1; }
}
if (process.argv[1] && process.argv[1].replace(/\\/g, "/").endsWith("/retry.mjs")) await main();
