// node --test tools/qa/*.test.mjs – בחירת שמות לבדיקת התג "📺 משודר בערוץ" (pick.cjs), מול קוד האפליקציה האמיתי (js/nfsearch.js) ב-vm
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

process.env.TZ = "Asia/Jerusalem";
const { pickAiring } = createRequire(import.meta.url)("./pick.cjs");
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const SEL = ["208", "199", "3787", "3819", "3547", "334", "3588", "301", "255", "315", "559", "223"]; // כמו ב-shoot.cjs
const toMs = (s) => new Date(s).getTime(); // TZ של התהליך = ישראל
const P = (ch, start, title) => ({ ch, start, title });

function client(guide, nowMs) {
  const RealDate = Date;
  class FDate extends RealDate { constructor(...a) { if (a.length) super(...a); else super(nowMs); } static now() { return nowMs; } }
  const any = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => "" : any), apply: () => any, construct: () => any });
  const LS = { "tvg.sel": JSON.stringify(SEL) };
  const win = { TVG: { files: {}, CAL_API: "" }, addEventListener() {}, location: { search: "", href: "http://x/", origin: "http://x", pathname: "/" } };
  const ctx = vm.createContext({ window: win, document: any, navigator: { userAgent: "" }, matchMedia: () => ({ matches: false, addEventListener() {} }), localStorage: { getItem: (k) => (k in LS ? LS[k] : null), setItem() {} }, location: win.location,
    fetch: () => new Promise(() => {}), setTimeout() { return 0; }, clearTimeout() {}, setInterval() { return 0; }, clearInterval() {}, Intl, Date: FDate, Math, JSON, Object, Array, String, Number, RegExp, Map, Set, URLSearchParams, Promise, console });
  const T = win.TVG;
  for (const f of ["core", "data", "channels", "netflix", "nfsearch"]) vm.runInContext(fs.readFileSync(path.join(ROOT, "js", f + ".js"), "utf8"), ctx, { filename: f + ".js" });
  T.G = structuredClone(guide); T.classify(); T.index(); SEL.forEach((id) => T.sel.add(T.IDMAP[id] || id)); // כמו boot.js
  return T;
}

test("שם מועדף שמשודר בערוץ נבחר; כשירד משידור נבחר אחר; שם שמשודר גם בערוץ אחר, עכשיו, או עם מספרים – לא", () => {
  const now = toMs("2026-12-23T20:15"), o = { sel: ["1", "2"], nowMs: now, toMs, ch: "1", prefer: "הזמר במסכה" };
  const g = (...programs) => ({ programs });
  assert.equal(pickAiring(g(P("1", "2026-12-24T21:00", "הזמר במסכה"), P("1", "2026-12-24T22:00", "ארץ נהדרת")), o), "הזמר במסכה");
  assert.equal(pickAiring(g(P("1", "2026-12-24T22:00", "ארץ נהדרת")), o), "ארץ נהדרת");
  assert.equal(pickAiring(g(P("1", "2026-12-24T22:00", "ארץ נהדרת"), P("2", "2026-12-25T22:00", "ארץ נהדרת - עונה 3")), o), null);
  assert.equal(pickAiring(g(P("1", "2026-12-23T20:00", "ארץ נהדרת"), P("1", "2026-12-24T22:00", "ארץ נהדרת"), P("1", "2026-12-24T23:00", "חדשות 12")), o), null);
  assert.equal(pickAiring(g(P("3", "2026-12-24T22:00", "ארץ נהדרת")), o), null);
});

test("על הלוח האמיתי: האפליקציה מציגה את השם שנבחר בערוץ הנכון", () => {
  const guide = JSON.parse(fs.readFileSync(path.join(ROOT, "guide.json"), "utf8"));
  const now = toMs(guide.updated.slice(0, 10) + "T20:15"), T = client(guide, now);
  for (const [ch, re, type] of [["3819", /^קשת/, "tv"], ["3787", /^כאן 11$/, "movie"]]) {
    const title = pickAiring(guide, { sel: SEL, nowMs: now, toMs, ch });
    assert.ok(title, "אין שם מתאים ב-" + ch);
    const a = T.nfAiring({ type, title, orig: "" });
    assert.ok(a && re.test(a.c.name), title + " → " + (a && a.c.name));
  }
});
