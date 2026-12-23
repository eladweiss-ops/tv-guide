/*
 * בחירת תוכנית לבדיקות מתוך guide.json, במקום שם קבוע שיום אחד יורד משידור ומכשיל את הבדיקה.
 * התאמת השידור באפליקציה: js/nfsearch.js (airing) – הערוצים שלי קודם, השידור הקרוב ביותר ב-7 ימים.
 */
const stem = (t) => String(t || "").split(/\s+[-–:]\s+|\s*[(:]/)[0].trim();

// שם שהשידור הקרוב שלו (בין הערוצים ב-sel) הוא בערוץ ch, ולא משודר כרגע באף אחד מהם. prefer – שם קבוע שנבחר אם הוא מתאים.
// toMs: הופך "YYYY-MM-DDTHH:MM" (שעון ישראל) למילישניות. מחזיר null כשאין מתאים.
function pickAiring(guide, { ch, sel, nowMs, toMs, prefer }) {
  const from = nowMs - 6 * 36e5, soon = nowMs + 36e5, end = nowMs + 6 * 864e5, names = new Map();
  for (const p of guide.programs) {
    if (sel.indexOf(p.ch) < 0) continue;
    const ts = toMs(p.start); if (!(ts > from && ts < end)) continue;
    for (const n of new Set([p.title, stem(p.title)])) {
      const e = names.get(n) || { chs: new Set(), first: Infinity, exact: false, n: 0 };
      e.chs.add(p.ch); e.first = Math.min(e.first, ts); e.n++; if (p.title === n) e.exact = true;
      names.set(n, e);
    }
  }
  const good = (n) => { const e = names.get(n); return !!e && e.exact && e.chs.size === 1 && e.chs.has(ch) && e.first > soon; };
  if (prefer && good(prefer)) return prefer;
  const all = [...names.keys()].filter((n) => /^[א-ת][א-ת ]{4,18}[א-ת]$/.test(n) && good(n));
  all.sort((a, b) => names.get(b).n - names.get(a).n || (a < b ? -1 : 1));
  return all[0] || null;
}
module.exports = { pickAiring, stem };
