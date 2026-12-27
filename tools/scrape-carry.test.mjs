// node --test tools/scrape-carry.test.mjs – ערוץ או יום שחסרים היום נשארים מהלוח הקודם (scrape.mjs → savePrev, keep_days.mjs)
import test from "node:test";
import assert from "node:assert/strict";
import { writeFile, readFile, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { savePrev } from "../scrape.mjs";
import { keepDays, pickKept } from "../keep_days.mjs";

const T = "2026-12-23";
const day = (n) => new Date(Date.parse(T + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const hh = (h) => String(h).padStart(2, "0") + ":00";
// יום מלא: תוכנית כל שעתיים
const full = (ch, n, tag = "ישן") => Array.from({ length: 12 }, (_, i) => ({ ch, start: day(n) + "T" + hh(i * 2), title: `${tag} ${day(n)} משבצת ${"אבגדהוזחטיכל"[i]}`, desc: "x" }));
const CH = [{ id: "520", name: "ספורט 2", prov: "hot" }, { id: "3819", name: "קשת", prov: "hot" }];
const prev = (programs, extra = {}) => ({ tried: ["520", "3819"], failed: [], channels: CH, programs, ...extra });
const count = (g, ch, d) => g.programs.filter((p) => p.ch === ch && p.start.startsWith(d)).length;

test("23.12: 5 תוכניות עד 06:00 – שאר היום והימים הבאים נשמרים, בלי כפילות ובלי אתמול", () => {
  const short = [["00:00", "בשירות פוד מלכותו"], ["01:15", "סיכום"], ["02:10", "צ'לסי - אסטון וילה"], ["03:55", "ליסבון - אשטוריל"], ["05:45", "אינטר - לאציו"]].map(([t, title]) => ({ ch: "520", start: T + "T" + t, title }));
  const old = [...full("520", -1), { ch: "520", start: T + "T05:40", title: "אינטר - לאציו" }, { ch: "520", start: T + "T06:00", title: "סיכום המחזור" }, { ch: "520", start: T + "T09:10", title: "ארסנל - יונייטד" }, { ch: "520", start: T + "T20:55", title: "כדוריד" }, ...full("520", 1), ...full("520", 2)];
  const g = { channels: [CH[0]], programs: short.slice() };
  const kept = keepDays(g, prev(old), T);
  assert.deepEqual(kept, { 520: { [T]: 3, [day(1)]: 12, [day(2)]: 12 } });
  assert.deepEqual(g.kept, kept); assert.equal(g.carried, undefined);
  assert.equal(count(g, "520", day(-1)), 0);
  assert.equal(g.programs.filter((p) => p.title === "אינטר - לאציו").length, 1); // 05:40 מול 05:45: אותה תוכנית
  const s = g.programs.map((p) => p.start); assert.deepEqual(s, s.slice().sort()); assert.equal(new Set(s).size, s.length);
});

test("יום שקיים בלוח החדש לא מתערבב עם הקודם, גם אם השתנה", () => {
  const g = { channels: CH.slice(), programs: [...full("520", 0, "חדש"), ...full("520", 1, "חדש")] };
  assert.deepEqual(keepDays(g, prev([...full("520", 0), ...full("520", 1)].map((p) => ({ ...p, start: p.start.replace(":00", ":30") }))), T), {});
  assert.equal(g.programs.length, 24); assert.equal(g.kept, undefined);
});

test("חור באמצע השבוע מתמלא רק ביום החסר", () => {
  const g = { channels: CH.slice(), programs: [...full("520", 0, "חדש"), ...full("520", 2, "חדש")] };
  keepDays(g, prev([0, 1, 2].flatMap((n) => full("520", n))), T);
  assert.equal(count(g, "520", day(1)), 12);
  assert.equal(count(g, "520", day(0)), 12); assert.equal(count(g, "520", day(2)), 12);
});

test("הפסקת שידורים רגילה בלילה (או תוכנית בודדת ישנה) לא מתמלאת", () => {
  const fresh = [{ start: T + "T00:30", title: "א" }, { start: T + "T07:00", title: "ב" }, ...full("520", 0).filter((p) => p.start > T + "T08:00")];
  assert.deepEqual(pickKept(fresh, [{ start: T + "T01:30", title: "ישן" }], T), []);
});

test("לא נשמר לנצח: כל לילה יום אחד פחות, עד שהערוץ יורד מהלוח", () => {
  let programs = [0, 1, 2].flatMap((n) => full("520", n)); const left = [];
  for (let n = 1; n <= 3; n++) {
    const g = { channels: [{ ...CH[0] }], programs: [] };
    keepDays(g, prev(programs, { failed: ["520"] }), day(n));
    left.push(g.programs.length); programs = g.programs;
    if (n === 1) assert.deepEqual(g.carried, ["520"]);
    if (n === 3) assert.deepEqual(g.channels, []); // אין מה להציל: לא נשאר ערוץ ריק
  }
  assert.deepEqual(left, [24, 12, 0]);
});

test("ערוץ שנכשל בוואלה ואתר הערוץ מילא אותו: הלוח הטרי מנצח, ולא נרשם ככישלון", () => {
  const g = { channels: CH.slice(), programs: [0, 1, 2].flatMap((n) => full("520", n, "אתר")) };
  keepDays(g, prev([0, 1, 2, 3].flatMap((n) => full("520", n)), { failed: ["520"] }), T);
  assert.equal(g.carried, undefined);
  assert.ok(g.programs.filter((p) => p.start < day(3)).every((p) => p.title.startsWith("אתר")));
  assert.deepEqual(Object.keys(g.kept["520"]), [day(3)]); // רק היום שהאתר עוד לא פרסם
});

// כאן 11, 27.12: וואלה ריק, ואתר כאן פותח את היום ב-02:33. 00:07–01:45 נשארו מהלוח הקודם, והבנייה ב-04:24
const night = [["00:07", "זהו זה"], ["00:50", "הולמס 1"], ["01:45", "הולמס 2"]].map(([t, title]) => ({ ch: "520", start: T + "T" + t, title }));
const site = (from) => [...full("520", 0, "אתר").filter((p) => p.start >= T + "T" + from), ...full("520", 1, "אתר"), ...full("520", 2, "אתר")];

test("רק תוכניות הלילה שכבר שודרו נשמרו: נשארות בלוח, בלי kept ובלי carried", () => {
  const g = { channels: CH.slice(), programs: site("02:30") };
  assert.deepEqual(keepDays(g, prev(night, { failed: ["520"] }), T, T + "T04:24"), {});
  assert.equal(g.kept, undefined); assert.equal(g.carried, undefined);
  assert.equal(g.programs.filter((p) => p.k).length, 3);
  const s = g.programs.map((p) => p.start); assert.deepEqual(s, s.slice().sort()); assert.equal(new Set(s).size, s.length);
});

test("חוסר אמיתי עדיין נרשם: משהו מהקודם עוד לא שודר, או שהלוח הטרי מתחיל רק שעות אחר כך", () => {
  const mark = (programs, old, now) => { const g = { channels: CH.slice(), programs }; keepDays(g, prev(old, { failed: ["520"] }), T, T + "T" + now); return [g.kept, g.carried]; };
  assert.deepEqual(mark(site("02:30"), night, "01:30"), [{ 520: { [T]: 3 } }, ["520"]]);              // 01:45 עוד לפנינו
  assert.deepEqual(mark(site("14:00"), full("520", 0), "04:24"), [{ 520: { [T]: 7 } }, ["520"]]);      // הבוקר חסר
  assert.deepEqual(mark(site("14:00"), night, "04:24"), [{ 520: { [T]: 3 } }, ["520"]]);               // אחרי 01:45 אין כלום עד 14:00
  assert.deepEqual(mark([], full("520", 0).concat(full("520", 1)), "04:24"), [{ 520: { [T]: 12, [day(1)]: 12 } }, ["520"]]); // הכול מהקודם
});

test("ערוצים שלא ניסינו לשלוף מוואלה (שלבי העשרה) – לא נוגעים", () => {
  const g = { channels: [], programs: [] };
  assert.deepEqual(keepDays(g, { tried: ["520"], failed: [], channels: [{ id: "x14", name: "ערוץ 14" }], programs: full("x14", 0) }, T), {});
  assert.deepEqual(g.channels, []);
});

test("savePrev: שומר רק את מה שניסינו, ומחזיר ערוץ שנכשל לרשימה כדי שאתר הערוץ ימלא אותו", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "carry-")), f = path.join(dir, "guide.json"), o = path.join(dir, "prev.json");
  await writeFile(f, JSON.stringify({ channels: [...CH, { id: "x14", name: "ערוץ 14" }], programs: [...full("520", 0), ...full("x14", 0)] }));
  const channels = [CH[1]];
  assert.deepEqual(await savePrev(["520", "3819"], channels, f, o), ["520"]);
  assert.deepEqual(channels.map((c) => c.id), ["3819", "520"]);
  const p = JSON.parse(await readFile(o, "utf8"));
  assert.deepEqual(p.channels.map((c) => c.id), ["520", "3819"]); assert.equal(p.programs.length, 12);
  assert.deepEqual(await savePrev(["1"], [], path.join(dir, "nope.json"), o), []); // אין לוח קודם
});
