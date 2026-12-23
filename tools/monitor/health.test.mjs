import test from "node:test";
import assert from "node:assert/strict";
import { evaluateGuide, evaluateNetflix, evaluateDisney, evaluateCaches, evaluateCanary, parseSiteFiles, runHealth, israelNow, T } from "./health.mjs";

// שישי 2026-10-30 12:00 שעון ישראל (UTC+2 אחרי המעבר לשעון חורף) – מחר שבת
const NOW = new Date("2026-10-30T10:00:00Z");
const day = (n) => new Date(Date.parse("2026-10-30T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);

// לוח מזויף: כל הערוצים המרכזיים + 125 ערוצי HOT, 80 תוכניות ביום, 8 ימים (עובר את רצפת הכמות)
function fakeGuide({ skip = {}, updated = "2026-10-30T09:00:00Z", fillDesc = true, drop = [] } = {}) {
  let channels = [
    { id: "k11", name: "HD כאן" }, { id: "k12", name: "קשת" }, { id: "k13", name: "רשת SD" }, { id: "x14", name: "ערוץ 14" },
    { id: "xi24", name: "i24NEWS" }, { id: "xk", name: "ערוץ הכנסת" }, { id: "xkids", name: "כאן חינוכית" },
    { id: "s1", name: "ספורט 1 HD" }, { id: "s5", name: "ספורט 5+" },
    { id: "s2", name: "ספורט 2" }, { id: "s3", name: "SPORT 3 HD" }, { id: "s4", name: "SPORT 4" }, { id: "s6", name: "ספורט 6 HD" },
  ];
  for (let i = 0; i < 125; i++) channels.push({ id: "h" + i, name: "HOT ערוץ " + i });
  channels = channels.filter((c) => !drop.includes(c.id));
  const programs = [];
  for (const c of channels) for (let d = 0; d < 8; d++) {
    if ((skip[c.id] || []).includes(day(d))) continue;
    for (let j = 0; j < 24; j++) programs.push({ ch: c.id, start: day(d) + "T" + String(j).padStart(2, "0") + ":00", title: "t", ...(fillDesc && j % 2 ? { desc: "d" } : {}) });
  }
  return { updated, channels, programs };
}

test("לוח תקין – אין בעיות", () => {
  const r = evaluateGuide(fakeGuide(), NOW);
  assert.deepEqual(r.problems, []);
  assert.equal(r.info.channelsReport["ערוץ 14"].found, true);
});

test("לוח ישן מ-30 שעות", () => {
  const r = evaluateGuide(fakeGuide({ updated: "2026-10-29T03:00:00Z" }), NOW);
  assert.ok(r.problems.some((p) => p.includes("לא התעדכן")));
});

test("⏰ הלוח לא נבנה הבוקר (נבנה אתמול בערב, עדיין פחות מ-30 שעות)", () => {
  const late = (p) => p.includes("לא נבנה מחדש הבוקר");
  assert.ok(evaluateGuide(fakeGuide({ updated: "2026-10-29T13:00:00Z" }), NOW).problems.some(late)); // 10:00 UTC, נבנה אתמול
  assert.ok(!evaluateGuide(fakeGuide({ updated: "2026-10-29T13:00:00Z" }), new Date("2026-10-30T03:30:00Z")).problems.some(late)); // לפני 04:00 – עוד מוקדם
  assert.ok(!evaluateGuide(fakeGuide({ updated: "2026-10-30T02:10:00Z" }), NOW).problems.some(late)); // נבנה היום
});

test("ערוץ ללא תוכניות היום מסומן", () => {
  const r = evaluateGuide(fakeGuide({ skip: { k12: [day(0)] } }), NOW);
  assert.ok(r.problems.some((p) => p.startsWith("קשת 12") && p.includes("1 מתוך 4")));
});

test("חריג שבת: ערוץ 14 בלי תוכניות בשבת תקין", () => {
  assert.equal(new Date(day(1) + "T12:00:00Z").getUTCDay(), 6); // מחר שבת
  assert.deepEqual(evaluateGuide(fakeGuide({ skip: { x14: [day(1)] } }), NOW).problems, []);
});

test("חריג השבת לא חל על ערוץ אחר או על שישי", () => {
  assert.ok(evaluateGuide(fakeGuide({ skip: { k13: [day(1)] } }), NOW).problems.some((p) => p.startsWith("רשת 13")));
  assert.ok(evaluateGuide(fakeGuide({ skip: { x14: [day(0)] } }), NOW).problems.some((p) => p.startsWith("ערוץ 14")));
});

test("ערוץ 14 דורש 5 ימים, כאן חינוכית 2", () => {
  assert.ok(evaluateGuide(fakeGuide({ skip: { x14: [day(4)] } }), NOW).problems.some((p) => p.startsWith("ערוץ 14")));
  assert.deepEqual(evaluateGuide(fakeGuide({ skip: { xkids: [day(2), day(3)] } }), NOW).problems, []);
  assert.ok(evaluateGuide(fakeGuide({ skip: { xkids: [day(1)] } }), NOW).problems.some((p) => p.startsWith("כאן חינוכית")));
});

test("רצפת תקצירים", () => {
  assert.ok(evaluateGuide(fakeGuide({ fillDesc: false }), NOW).problems.some((p) => p.includes("עם תקציר")));
  assert.ok(T.MIN_SYNOPSIS_PCT >= 35);
});

test("ערוץ חסר בלוח", () => {
  assert.ok(evaluateGuide(fakeGuide({ drop: ["xi24"] }), NOW).problems.some((p) => p.includes("i24NEWS") && p.includes("לא נמצא")));
});

test("ערוץ ספורט 3 שנעלם מהלוח מתריע (28.11)", () => {
  assert.ok(evaluateGuide(fakeGuide({ drop: ["s3"] }), NOW).problems.some((p) => p.startsWith("ספורט 3") && p.includes("לא נמצא")));
});

test("ערוצים שנשארו מהלוח הקודם (carried): שורה לכל ערוץ, מעל 8 – שורה אחת", () => {
  const g = fakeGuide(); g.carried = ["s3", "h1"];
  const p = evaluateGuide(g, NOW).problems;
  assert.equal(p.length, 2);
  assert.ok(p.some((x) => x.includes("וואלה נכשל") && x.includes("SPORT 3 HD")));
  g.carried = Array.from({ length: 12 }, (_, i) => "h" + i);
  const many = evaluateGuide(g, NOW).problems;
  assert.equal(many.length, 1); assert.ok(many[0].includes("12 ערוצים"));
});

test("ספורט: יום שהמקור לא נתן ומוצג מהלוח הקודם (kept) עדיין מתריע, פעם אחת לערוץ", () => {
  const g = fakeGuide(); g.kept = { s2: { [day(1)]: 24, [day(2)]: 24 } }; g.carried = ["s2"];
  const p = evaluateGuide(g, NOW).problems;
  assert.equal(p.length, 1);
  assert.ok(p[0].startsWith("ספורט 2: המקור לא נתן לוח, מוצג הלוח הקודם (31.10, 01.11)"));
});

test("ערוץ שהתחיל להיות חסר הלילה (short) ממתין לניסיון חוזר: מידע עד 15:00, ואז תקלה", () => {
  const g = fakeGuide({ drop: ["s4"] }), today = day(0), s = (name, since = today) => ({ name, prov: "", since, want: 3 });
  g.kept = { s2: { [day(1)]: 24 }, h1: { [day(0)]: 24 } }; g.carried = ["h1"];
  g.short = { s2: s("ספורט 2"), s4: s("SPORT 4"), h1: s("HOT ערוץ 1") };
  const noon = evaluateGuide(g, NOW); // 12:00 בישראל
  assert.deepEqual(noon.problems, []);
  assert.deepEqual(noon.info.waiting, ["ספורט 2", "ספורט 4", "HOT ערוץ 1"]);
  const late = evaluateGuide(g, new Date("2026-10-30T13:00:00Z")); // 15:00
  assert.equal(late.problems.length, 3); assert.equal(late.info.waiting, undefined);
});

test("ערוץ שחסר כבר מאתמול, או לוח שלא נבנה היום: לא ממתינים, כדי שהתראה פתוחה לא תיסגר ותיפתח כל בוקר", () => {
  const g = fakeGuide(); g.kept = { s2: { [day(1)]: 24 } };
  g.short = { s2: { name: "ספורט 2", since: day(-1), want: 3 } };
  assert.equal(evaluateGuide(g, NOW).problems.length, 1);
  g.short.s2.since = day(0); g.updated = "2026-10-29T09:00:00Z";
  assert.ok(evaluateGuide(g, new Date("2026-10-30T01:00:00Z")).problems.some((p) => p.startsWith("ספורט 2: המקור")));
});

test("חוסר בערוץ שלא ברשימת הממתינים מתריע מיד; ערוץ שהושלם היום מופיע כמידע", () => {
  const g = fakeGuide({ skip: { s3: [day(1)] } }); g.short = { s2: { name: "ספורט 2", since: day(0), want: 3 } }; g.retried = { at: g.updated, ids: ["s6"] };
  const r = evaluateGuide(g, NOW);
  assert.equal(r.problems.length, 1); assert.ok(r.problems[0].startsWith("ספורט 3"));
  assert.deepEqual(r.info.retried, ["ספורט 6 HD"]); assert.equal(r.info.waiting, undefined);
});

test("ערוץ שהושלם מאתר הערוץ, או יום שנשמרו בו רק כמה תוכניות: לא תקלה", () => {
  const g = fakeGuide(); g.kept = { s2: { [day(1)]: 5 }, h3: { [day(1)]: 24 } };
  const r = evaluateGuide(g, NOW);
  assert.deepEqual(r.problems, []);
  assert.deepEqual(r.info.kept, ["ספורט 2", "HOT ערוץ 3"]); // נשאר כמידע בסיכום היומי
});

test("ספורט: יום שחסר לגמרי מתריע, היום הרביעי שעוד לא פורסם לא", () => {
  assert.deepEqual(evaluateGuide(fakeGuide({ skip: { s2: [day(3)], s6: [day(3)], xk: [day(3)] } }), NOW).problems, []);
  assert.ok(evaluateGuide(fakeGuide({ skip: { s2: [day(2)] } }), NOW).problems.some((p) => p.startsWith("ספורט 2: אין תוכניות ב-1 מתוך 3") && !p.includes("כולל היום")));
  assert.ok(evaluateGuide(fakeGuide({ skip: { s2: [day(0)] } }), NOW).problems.some((p) => p.startsWith("ספורט 2") && p.endsWith("כולל היום")));
});

test("אחרי חצות ולפני הבנייה של הבוקר: היום האחרון בחלון עוד לא אמור להיות בלוח", () => {
  const night = new Date("2026-10-30T23:30:00Z"); // 01:30 בישראל, 31.10. הלוח נבנה ב-30.10
  const g = fakeGuide({ updated: "2026-10-30T02:20:00Z", skip: { k12: [day(4), day(5), day(6), day(7)], s2: [day(3), day(4), day(5), day(6), day(7)] } });
  assert.deepEqual(evaluateGuide(g, night).problems, []);
  g.updated = "2026-10-31T02:20:00Z"; // נבנה הבוקר ועדיין חסר: תקלה אמיתית
  assert.ok(evaluateGuide(g, new Date("2026-10-31T06:00:00Z")).problems.some((p) => p.startsWith("קשת 12")));
});

test("נטפליקס", () => {
  const items = Object.fromEntries(Array.from({ length: 150 }, (_, i) => ["t" + i, i < 5 ? { ratings: { imdb: 7 }, vote: 7 } : { vote: 7 }]));
  const ok = evaluateNetflix({ v: 2, updated: "2026-10-30T08:00:00Z", items }, NOW);
  assert.deepEqual(ok.problems, []); assert.equal(ok.info.rated, 5);
  assert.ok(evaluateNetflix({ v: 1, updated: "2026-10-30T08:00:00Z", items }, NOW).problems.length);
  assert.ok(evaluateNetflix({ v: 2, updated: "2026-10-30T08:00:00Z", items: {} }, NOW).problems.some((p) => p.includes("פריטים")));
  assert.ok(evaluateNetflix({ v: 2, updated: "2026-10-28T08:00:00Z", items }, NOW).problems.some((p) => p.includes("לא התעדכן")));
});

test("דיסני+", () => {
  const mk = (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => ["m" + i, {}]));
  assert.deepEqual(evaluateDisney({ v: 2, updated: "2026-10-30T08:00:00Z", items: mk(60) }, NOW).problems, []);
  assert.ok(evaluateDisney({ v: 2, updated: "2026-10-30T08:00:00Z", items: mk(59) }, NOW).problems.some((p) => p.startsWith("דיסני+") && p.includes("פריטים")));
  assert.ok(evaluateDisney({ v: 2, updated: "2026-10-28T08:00:00Z", items: mk(80) }, NOW).problems.some((p) => p.includes("דיסני+ לא התעדכן")));
  assert.ok(evaluateDisney(null, NOW).problems.some((p) => p.includes("disney.json")));
});

test("מטמוני המחשב בבית", () => {
  const hot = { "1|2026-11-02T01:57": {}, "1|2026-10-30T10:00": {} };
  assert.deepEqual(evaluateCaches(hot, { x14: { at: "2026-10-30T08:00:00Z" } }, NOW).problems, []);
  const stale = evaluateCaches({ "1|2026-10-29T23:00": {} }, { x14: { at: "2026-10-27T08:00:00Z" } }, NOW);
  assert.equal(stale.problems.length, 2);
  assert.ok(stale.problems.some((p) => p.startsWith("המחשב בבית לא עדכן את ערוץ 14/HOT מאז")));
});

test("israelNow ושעון חורף/קיץ", () => {
  assert.equal(israelNow(new Date("2026-10-30T22:30:00Z")).slice(0, 10), "2026-10-31"); // 00:30 בישראל
  assert.equal(israelNow(new Date("2026-07-01T21:30:00Z")).slice(0, 13), "2026-07-02 00"); // UTC+3
});

test("parseSiteFiles", () => {
  const h = 'var VERSION = "1.34", BUILD = "2026-10-30.34"; TVG.list = ["core","data","boot"];';
  assert.deepEqual(parseSiteFiles(h), { build: "2026-10-30.34", files: ["core", "data", "boot"] });
});

test("runHealth עם fetch מזויף: הכול תקין, ורק GET", async () => {
  const guide = fakeGuide(), calls = [];
  const idx = 'var BUILD = "B1"; TVG.list = ["core","boot"];';
  const nf = { v: 2, updated: "2026-10-30T09:00:00Z", items: Object.fromEntries(Array.from({ length: 150 }, (_, i) => ["t" + i, {}])) };
  const fetchFn = async (url, opts = {}) => {
    calls.push({ url, method: opts.method || "GET" });
    const u = url.replace(/\?.*/, "");
    const res = (body, ct = "application/json") => ({ status: 200, headers: { get: () => ct }, json: async () => body, text: async () => body });
    if (u.endsWith("index.html")) return res(idx, "text/html");
    if (u.endsWith("guide.json")) return res(guide);
    if (u.endsWith("netflix.json")) return res(nf);
    if (u.endsWith("disney.json")) return res({ v: 2, updated: "2026-10-30T09:00:00Z", items: Object.fromEntries(Array.from({ length: 70 }, (_, i) => ["m" + i, {}])) });
    if (u.endsWith("hot-cache.json")) return res({ "1|2026-11-02T01:57": {} });
    if (u.endsWith("extra-cache.json")) return res({ x14: { at: "2026-10-30T08:00:00Z" } });
    if (u.endsWith("/api/push")) return res({ scheduler: true });
    if (u.endsWith("/api/status")) return res({ scheduler: true, canaryAt: NOW.getTime() - 4 * 3600000, canaryOk: true, canaryPlan: NOW.getTime() - 4 * 3600000 - 1000, canaryLag: 2000 });
    if (u.endsWith("/api/rems")) { assert.match(url, /t=[a-z0-9]{30}$/); return res({ rems: [] }); }
    if (u.endsWith(".ics")) return res("BEGIN", "text/calendar; charset=utf-8");
    if (u.endsWith("/api/watch-check")) return { status: 401, headers: { get: () => "application/json" }, json: async () => ({}), text: async () => "" }; // בלי הרשאה: 401 = ה-cron מוגן ו-CRON_SECRET מוגדר
    return res("x", "text/plain");
  };
  const r = await runHealth({ fetchFn, now: NOW });
  assert.deepEqual(r.problems, []);
  assert.ok(calls.every((c) => c.method === "GET"));
  assert.ok(calls.some((c) => c.url.includes("js/core.js?v=B1")));
});

test("runHealth: 404 על קובץ js וה-scheduler כבוי", async () => {
  const fetchFn = async (url) => {
    const u = url.replace(/\?.*/, "");
    const res = (body, status = 200, ct = "application/json") => ({ status, headers: { get: () => ct }, json: async () => body, text: async () => body });
    if (u.endsWith("index.html")) return res('BUILD = "B1"; TVG.list = ["core"];', 200, "text/html");
    if (u.endsWith("core.js")) return res("", 404);
    if (u.endsWith("/api/push")) return res({ scheduler: false });
    return res({}, 500);
  };
  const r = await runHealth({ fetchFn, now: NOW });
  assert.ok(r.problems.includes("js/core.js: HTTP 404"));
  assert.ok(r.problems.some((p) => p.includes("scheduler")));
  assert.equal(r.ok, false);
});

test("runHealth: /api/watch-check בלי הרשאה — 401 תקין, 503 = CRON_SECRET חסר, אחר = תקלה", async () => {
  const mk = (st) => async (url) => {
    const u = url.replace(/\?.*/, ""), res = (body, status = 200, ct = "application/json") => ({ status, headers: { get: () => ct }, json: async () => body, text: async () => body });
    if (u.endsWith("index.html")) return res('BUILD = "B1"; TVG.list = [];', 200, "text/html");
    if (u.endsWith("/api/watch-check")) return res({}, st);
    return res({}, 500);
  };
  const has = (r, re) => r.problems.some((p) => re.test(p));
  assert.ok(!has(await runHealth({ fetchFn: mk(401), now: NOW }), /watch-check/));
  assert.ok(has(await runHealth({ fetchFn: mk(503), now: NOW }), /CRON_SECRET/));
  assert.ok(has(await runHealth({ fetchFn: mk(200), now: NOW }), /watch-check: HTTP 200/));
  assert.ok(has(await runHealth({ fetchFn: mk(404), now: NOW }), /watch-check: HTTP 404/));
});

test("המחשב בבית מחכה לאישור קוד", async () => {
  const { evaluateHome } = await import("./health.mjs");
  assert.deepEqual(evaluateHome({ status: "ok" }).problems, []);
  assert.deepEqual(evaluateHome(null).problems, []);
  const p = evaluateHome({ status: "needs-approval", files: ["enrich_hot.mjs"] }).problems;
  assert.equal(p.length, 1); assert.ok(p[0].includes("enrich_hot.mjs") && p[0].includes("trust.ps1"));
});

test("🏠 המחשב בבית: \"ok\" ישן לא מסתיר משימה תקועה – בודקים את הקומיט האחרון מהבית", async () => {
  const { evaluateHome, lastHomePush } = await import("./health.mjs");
  const now = new Date("2026-12-07T19:00:00Z");
  assert.deepEqual(evaluateHome({ status: "ok" }, "2026-12-06T05:00:00Z", now).problems, []);
  const p = evaluateHome({ status: "ok" }, "2026-11-28T13:13:49Z", now).problems;
  assert.equal(p.length, 1); assert.ok(p[0].includes("לא העלה") && p[0].includes("28.11"));
  assert.equal(evaluateHome({ status: "ok" }, null, now).problems.length, 1);        // לא נמצא בכלל
  assert.deepEqual(evaluateHome({ status: "ok" }, undefined, now).problems, []);     // API נכשל: לא מתריעים
  // מחכה לאישור + ישן: הודעה אחת (האישור), לא שתיים
  assert.equal(evaluateHome({ status: "needs-approval", files: ["x.mjs"] }, "2026-11-28T13:13:49Z", now).problems.length, 1);
  const res = (status, body) => async () => ({ status, json: async () => body });
  const list = [{ commit: { message: "Update guide", committer: { date: "2026-12-07T02:27:59Z" } } },
                { commit: { message: "Israeli sources (home computer)", committer: { date: "2026-11-28T13:13:49Z" } } }];
  assert.equal(await lastHomePush(res(200, list), ""), "2026-11-28T13:13:49Z");
  assert.equal(await lastHomePush(res(200, list.slice(0, 1)), ""), null);
  assert.equal(await lastHomePush(res(403, {}), ""), undefined);
});

test("תקצירים: רק 72 השעות הקרובות, ואחרי העתקה לפי שם באותו ערוץ (כמו באפליקציה)", () => {
  const now = new Date("2026-10-31T18:00:00Z"); // 20:00 בישראל
  const programs = [
    { ch: "1", start: "2026-10-31T21:00", title: "חדשות", desc: "מהדורה" },
    { ch: "1", start: "2026-11-01T21:00", title: "חדשות" },                 // מקבל מההעתקה
    { ch: "2", start: "2026-11-01T21:00", title: "חדשות" },                 // ערוץ אחר: לא מקבל
    { ch: "1", start: "2026-11-01T22:00", title: "סרט", desc: "א" },
    { ch: "1", start: "2026-11-02T22:00", title: "סרט", desc: "ב" },
    { ch: "1", start: "2026-11-02T23:00", title: "סרט" },                   // שני תקצירים שונים: לא מעתיקים
    { ch: "1", start: "2026-11-06T21:00", title: "בעוד שבוע" },             // מחוץ ל-72 שעות: לא נספר
  ];
  const r = evaluateGuide({ updated: "2026-10-31T17:00:00Z", channels: [], programs }, now);
  assert.equal(r.info.synopsisPct, Math.round((4 / 6) * 1000) / 10);
  assert.equal(r.info.synopsisAllPct, Math.round((3 / 7) * 1000) / 10);
});

test("🐤 evaluateCanary: תקין, ישן מ-26 שעות, באיחור, תוזמנה ולא הגיעה, ולפני פריסה (לא תקלה)", () => {
  const H = 3600000, t = NOW.getTime();
  assert.deepEqual(evaluateCanary({ canaryAt: t - 5 * H, canaryOk: true, canaryPlan: t - 5 * H - 300000, canaryLag: 3000 }, NOW).problems, []);
  assert.equal(evaluateCanary({ canaryAt: t - 5 * H, canaryOk: true }, NOW).info.state, "ok");
  assert.match(evaluateCanary({ canaryAt: t - 27 * H, canaryOk: true }, NOW).problems[0], /לא רצה/);
  assert.match(evaluateCanary({ canaryAt: t - 1 * H, canaryOk: false, canaryLag: 14 * 60000 }, NOW).problems[0], /באיחור של 14 דקות/);
  // תוזמנה היום (אחרי הירי של אתמול) ועברו 3 שעות בלי ירי
  assert.match(evaluateCanary({ canaryAt: t - 20 * H, canaryOk: true, canaryPlan: t - 3 * H }, NOW).problems[0], /לא הגיעה/);
  assert.deepEqual(evaluateCanary({ canaryAt: t - 20 * H, canaryOk: true, canaryPlan: t - 1 * H }, NOW).problems, []); // עוד בחלון
  // מעולם לא רצה: רק אם תוזמנה ועברו שעתיים
  assert.match(evaluateCanary({ canaryAt: null, canaryOk: null, canaryPlan: t - 3 * H }, NOW).problems[0], /לא הגיעה/);
  assert.deepEqual(evaluateCanary({ canaryAt: null, canaryOk: null, canaryPlan: null }, NOW).problems, []);
  assert.equal(evaluateCanary({ canaryAt: null, canaryPlan: null }, NOW).info.state, "never-ran");
  // לפני פריסה: 404 (st=null) או GET ישן בלי השדות
  assert.deepEqual(evaluateCanary(null, NOW), { problems: [], info: { state: "not-deployed" } });
  assert.equal(evaluateCanary({ key: "x", scheduler: true }, NOW).info.state, "not-deployed");
  assert.equal(T.CANARY_MAX_AGE_H, 26);
});

test("🐤 runHealth: /api/status – 404 לפני פריסה לא תקלה; 500 תקלה; בדיקה ישנה תקלה", async () => {
  const mk = (st, body) => async (url) => {
    const u = url.replace(/\?.*/, ""), res = (b, status = 200, ct = "application/json") => ({ status, headers: { get: () => ct }, json: async () => b, text: async () => b });
    if (u.endsWith("index.html")) return res('BUILD = "B1"; TVG.list = [];', 200, "text/html");
    if (u.endsWith("/api/status")) return res(body, st);
    return res({}, 500);
  };
  const has = (r, re) => r.problems.some((p) => re.test(p));
  let r = await runHealth({ fetchFn: mk(404, {}), now: NOW });
  assert.ok(!has(r, /status|הבדיקה היומית/)); assert.equal(r.info.canary.state, "not-deployed");
  assert.ok(has(await runHealth({ fetchFn: mk(500, {}), now: NOW }), /\/api\/status: HTTP 500/));
  r = await runHealth({ fetchFn: mk(200, { canaryAt: NOW.getTime() - 30 * 3600000, canaryOk: true }), now: NOW });
  assert.ok(has(r, /הבדיקה היומית של התזכורות לא רצה/));
});
