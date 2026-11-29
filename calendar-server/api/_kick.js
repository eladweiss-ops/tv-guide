// ⏰ הפעלת העדכון הלילי (GitHub Action update.yml) בשעה קבועה. ה-schedule של GitHub מאחר כל לילה ב-7–10 שעות
// (נמדד 9–28.11.2026: 03:00 UTC רץ ב-09:47–13:14), ולכן משחק שנקבע ביום עצמו הופיע בלוח רק בצהריים.
// cron של Vercel (vercel.json, 02:xx UTC, Hobby: מתישהו בתוך השעה) → GET /api/watch-check (כותרת x-vercel-cron-schedule) → POST workflow_dispatch.
// 02:xx UTC: הריצה (~9 דק׳) נגמרת לפני הדחיפה של המחשב בבית (07:30 ישראל = 04:30 UTC בקיץ), כך שאין התנגשות ב-guide.json.
// ה-schedule של GitHub נשאר גיבוי: update.yml מדלג עליו אם כבר הייתה ריצה מוצלחת היום.
// כשל (טוקן שפג, 401/403) → טלגרם פעם ביום. בלי GH_DISPATCH_TOKEN → מדלג בשקט (הניטור מתריע אם הלוח לא נבנה הבוקר).
import { ilDay } from "./_rlog.js";
import { sendTelegram } from "./_notify.js";

export const KICK_SCHEDULE = "0 2 * * *"; // חייב להיות זהה ל-vercel.json (נבדק ב-kick.test.mjs)
export const MAIN_SCHEDULE = "0 6 * * *"; // ה-cron היומי הרגיל של watch-check
export const KICK = "stats/kick.json"; // {d, at, ok, st, alerted}
export const KICK_URL = "https://api.github.com/repos/eladweiss-ops/tv-guide/actions/workflows/update.yml/dispatches";

// d: {readJson, writeJson, fetch?, now?, token?, alert?}
export async function kickGuide(d) {
  const token = d.token !== undefined ? d.token : process.env.GH_DISPATCH_TOKEN;
  if (!token) return { skipped: "no GH_DISPATCH_TOKEN" };
  if (process.env.KICK_OFF === "1" && d.token === undefined) return { skipped: "KICK_OFF" };
  const now = d.now ? d.now() : Date.now(), day = ilDay(now), fx = d.fetch || fetch;
  const cur = (await d.readJson(KICK, null)) || {};
  if (cur.d === day && cur.ok) return { dup: true, day }; // Vercel יכולה להריץ cron פעמיים
  let st = 0, err = "";
  try {
    const r = await fx(KICK_URL, {
      method: "POST", signal: !d.fetch && AbortSignal.timeout ? AbortSignal.timeout(10000) : undefined,
      headers: { authorization: "Bearer " + token, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "tv-guide-cal", "content-type": "application/json" },
      body: JSON.stringify({ ref: "main" }),
    });
    st = r.status;
  } catch (e) { err = e && e.name === "TimeoutError" ? "timeout" : String((e && e.message) || e).slice(0, 80); }
  const ok = st === 204;
  const rec = { d: day, at: now, ok, st, alerted: cur.d === day ? cur.alerted : 0 };
  if (!ok && !rec.alerted) {
    const why = st === 401 ? "הטוקן של GitHub לא תקף (אולי פג)" : st === 403 || st === 404 ? "לטוקן של GitHub אין הרשאה להפעיל את העדכון" : err ? "אין תשובה מ-GitHub (" + err + ")" : "GitHub החזיר " + st;
    const text = "‏🔴 העדכון הלילי של הלוח לא הופעל: " + why + ".\n‏הגיבוי של GitHub ירוץ באיחור של כמה שעות. לתיקון: tools/set-gh-dispatch.ps1";
    try {
      const a = d.alert || ((t) => (process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID ? sendTelegram(t, process.env.TELEGRAM_BOT_TOKEN, process.env.TELEGRAM_CHAT_ID) : false));
      rec.alerted = (await a(text)) ? 1 : 0;
    } catch (e) { console.error("kick alert", e && e.message); }
  }
  await d.writeJson(KICK, rec);
  return { ok, st, day, ...(err ? { err } : {}) };
}
