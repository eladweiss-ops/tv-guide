// ⏰ הפעלת העדכון הלילי מה-cron של Vercel (במקום ה-schedule של GitHub שמאחר 7–10 שעות)
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
console.error = () => {}; console.log = () => {};
delete process.env.FIREBASE_SERVICE_ACCOUNT;
const { memBackend } = await import("./helpers/fakedb.mjs");
(await import("../api/_db.js"))._setBackend(memBackend());
const { kickGuide, KICK_SCHEDULE, MAIN_SCHEDULE, KICK_URL } = await import("../api/_kick.js");
const wc = await import("../api/watch-check.js");

const NOW = Date.parse("2026-11-29T02:07:00Z");
function deps(status, extra = {}) {
  const store = {}, calls = [], alerts = [];
  return { store, calls, alerts, d: { token: "gh-test", now: () => NOW, readJson: async (p, f) => (p in store ? store[p] : f), writeJson: async (p, v) => { store[p] = v; },
    fetch: async (u, o) => { calls.push({ u, o }); if (status instanceof Error) throw status; return { status }; }, alert: async (t) => { alerts.push(t); return true; }, ...extra } };
}

test("204 → ok, ובריצה כפולה באותו יום לא מפעילים שוב", async () => {
  const x = deps(204);
  const r = await kickGuide(x.d);
  assert.equal(r.ok, true);
  assert.equal(x.calls[0].u, KICK_URL);
  assert.equal(x.calls[0].o.method, "POST");
  assert.equal(x.calls[0].o.headers.authorization, "Bearer gh-test");
  assert.deepEqual(JSON.parse(x.calls[0].o.body), { ref: "main" });
  assert.deepEqual((await kickGuide(x.d)).dup, true);
  assert.equal(x.calls.length, 1);
  assert.equal(x.alerts.length, 0);
});

test("401 → התראה אחת ביום, וניסיון חוזר מותר", async () => {
  const x = deps(401);
  assert.equal((await kickGuide(x.d)).ok, false);
  assert.equal(x.alerts.length, 1);
  assert.match(x.alerts[0], /לא תקף/);
  await kickGuide(x.d);
  assert.equal(x.calls.length, 2); // נכשל = מנסים שוב בהפעלה הבאה
  assert.equal(x.alerts.length, 1); // אבל לא מציפים
});

test("שגיאת רשת → התראה, לא זורק", async () => {
  const x = deps(new Error("boom"));
  const r = await kickGuide(x.d);
  assert.equal(r.ok, false); assert.equal(r.err, "boom"); assert.equal(x.alerts.length, 1);
});

test("בלי טוקן → מדלגים בשקט", async () => {
  const x = deps(204, { token: "" });
  assert.equal((await kickGuide(x.d)).skipped, "no GH_DISPATCH_TOKEN");
  assert.equal(x.calls.length, 0);
});

test("vercel.json: cron שני באותו נתיב, באותו לוח זמנים כמו KICK_SCHEDULE", () => {
  const v = JSON.parse(fs.readFileSync(new URL("../vercel.json", import.meta.url), "utf8"));
  const c = v.crons.filter((x) => x.path === "/api/watch-check").map((x) => x.schedule).sort();
  assert.deepEqual(c, ["0 2 * * *", "0 6 * * *"]);
  assert.equal(KICK_SCHEDULE, "0 2 * * *");
});

const mockRes = () => { const r = { code: 200, headers: {}, body: undefined }; r.setHeader = (k, v) => { r.headers[k.toLowerCase()] = v; return r; }; r.status = (c) => { r.code = c; return r; }; r.json = (o) => { r.body = o; return r; }; r.end = () => r; return r; };
test("watch-check: הכותרת של ה-cron השני → kick בלבד; בלי סוד → 401", async () => {
  process.env.CRON_SECRET = "cron-test";
  let called = 0; const kick = async () => { called++; return { ok: true }; };
  let res = mockRes();
  await wc.default({ method: "GET", query: {}, headers: { "x-vercel-cron-schedule": KICK_SCHEDULE } }, res, { kickGuide: kick });
  assert.equal(res.code, 401); assert.equal(called, 0);
  res = mockRes();
  await wc.default({ method: "GET", query: {}, headers: { authorization: "Bearer cron-test", "x-vercel-cron-schedule": KICK_SCHEDULE } }, res, { kickGuide: kick });
  assert.equal(res.code, 200); assert.deepEqual(res.body, { ok: true }); assert.equal(called, 1);
  res = mockRes();
  await wc.default({ method: "GET", query: { job: "kick" }, headers: { authorization: "Bearer cron-test" } }, res, { kickGuide: kick });
  assert.equal(called, 2);
});

test("watch-check: בלי כותרת בשעה 02 UTC → kick, אף פעם לא הבדיקה המלאה; ה-cron של 06:00 לא נחטף", async () => {
  process.env.CRON_SECRET = "cron-test";
  let kicks = 0; const kick = async () => { kicks++; return { ok: true }; };
  const auth = { authorization: "Bearer cron-test" };
  let res = mockRes();
  await wc.default({ method: "GET", query: {}, headers: auth }, res, { kickGuide: kick, now: () => Date.parse("2026-11-29T02:41:00Z") });
  assert.equal(kicks, 1); assert.deepEqual(res.body, { ok: true });
  res = mockRes(); // כותרת בפורמט לא צפוי, עדיין 02 UTC
  await wc.default({ method: "GET", query: {}, headers: { ...auth, "x-vercel-cron-schedule": "0 2 * * * " } }, res, { kickGuide: kick, now: () => Date.parse("2026-11-29T02:05:00Z") });
  assert.equal(kicks, 2);
  // ה-cron הרגיל עם הכותרת שלו לא הופך ל-kick גם אם (בתיאוריה) רץ ב-02
  let ran = 0;
  res = mockRes();
  await wc.default({ method: "GET", query: {}, headers: { ...auth, "x-vercel-cron-schedule": MAIN_SCHEDULE } }, res,
    { kickGuide: kick, now: () => Date.parse("2026-11-29T02:05:00Z"), scheduleTonight: async () => { ran++; throw new Error("stop"); }, runFollowCheck: undefined, readJson: async (p, f) => f, writeJson: async () => {} });
  assert.equal(kicks, 2); assert.equal(ran, 1);
});

