// node --test tools/monitor/*.test.mjs – חלוקת בדיקת ה-UX, איסוף התוצאות, וההודעה כשהבדיקה לא הסתיימה
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { DEVICES, PARTS, matrix, finished, collectUx } from "./ux.mjs";
import { parseUx, uxProblems, decide, pickMode, eveningDate, clip } from "./notify.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const NOW = new Date("2026-12-24T06:30:00Z"); // חמישי 08:30 בישראל
const health = { problems: [], info: { guide: { programs: 100, days: 5 } } };
const OUT = (d, p = "0", w = 375) => d + " scrollWidth/clientWidth " + w + "/" + w + " errors: 0\naudit " + d + " " + p + " issues: 0 {}\n";
const END = "\nscreenshots: 40 -> shots | step failures: 0 | console/page errors: 0\n";
const dirWith = (files) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), "ux-")); for (const f in files) fs.writeFileSync(path.join(d, f), files[f]); return d; };
const allFiles = (fn = (d) => OUT(d) + END) => Object.fromEntries(matrix().include.map((x) => [x.device + "." + x.part + ".txt", fn(x.device, x.part)]));
const summary = (dir, prev = {}, mode = "daily") => { const c = collectUx(dir), ux = parseUx(c.text); ux.missing = c.missing; return decide({ prev, problems: uxProblems(ux), mode, health, ux, now: NOW }); };

test("החלוקה מכסה בדיוק את המכשירים והקבוצות של shoot.cjs", () => {
  const src = read("tools/qa/shoot.cjs");
  assert.deepEqual(Object.keys(DEVICES), [...src.matchAll(/\{ name: "(\w+)", w: \d+/g)].map((m) => m[1]));
  const max = +src.match(/for \(let p = 0; p < (\d+); p\+\+\) RUNS\.push/)[1];
  assert.deepEqual([...PARTS.main.phases.split(","), PARTS.nfs.phases], [...Array.from({ length: max }, (_, i) => String(i)), "nfs"]);
  assert.equal(matrix().include.length, 8);
  assert.ok(src.includes('console.log("\\nscreenshots:"'), "שורת הסיום שלפיה יודעים שהבדיקה הסתיימה");
});

test("monitor.yml: הסיכום נשלח גם כשה-UX נכשל, והעצירה של ה-UX קודמת למגבלת ה-job", () => {
  const y = read(".github/workflows/monitor.yml"), ux = y.slice(y.indexOf("\n  ux:"), y.indexOf("\n  summary:")), sum = y.slice(y.indexOf("\n  summary:"));
  assert.match(sum, /if: always\(\) && needs\.check\.result == 'success' && needs\.check\.outputs\.mode != 'check'/);
  assert.ok(+ux.match(/timeout -k 20 (\d+)m/)[1] + 4 < +ux.match(/timeout-minutes: (\d+)/)[1]);
  assert.doesNotMatch(ux, /secrets\./);
});

test("הכול הסתיים: 4 מכשירים (לא 8), UX תקין, בלי אזהרה", () => {
  const d = summary(dirWith(allFiles()));
  assert.match(d.text, /UX תקין · 4 מכשירים/); assert.doesNotMatch(d.text, /לא הסתיימה/);
});

test("חלק נתקע וחלק לא רץ בכלל: הסיכום נשלח, אומר מה חסר, ולא כותב UX תקין", () => {
  const f = allFiles(); f["iphone_393.main.txt"] = OUT("iphone_393"); delete f["android_412.main.txt"]; delete f["android_412.nfs.txt"];
  const d = summary(dirWith(f));
  assert.equal(d.send, true); assert.match(d.text, /בדיקת המסכים לא הסתיימה הפעם\. חסר: אייפון 393 \(מסכים\) · אנדרואיד 412/);
  assert.doesNotMatch(d.text, /UX תקין/); assert.match(d.text, /המערכת תקינה/);
  const none = summary(path.join(os.tmpdir(), "אין-תיקייה-כזאת"));
  assert.equal(none.send, true); assert.match(none.text, /חסר: אייפון 375 · אייפון 393 · אנדרואיד 360 · אנדרואיד 412/); assert.doesNotMatch(none.text, /תקלות פתוחות/);
});

test("בדיקה שלא הסתיימה לא סוגרת תקלת UX פתוחה; בדיקה מלאה ותקינה סוגרת", () => {
  const open = decide({ prev: {}, problems: ["UX גלילה אופקית ב-android_412 (420>412)"], mode: "daily", health, ux: parseUx(""), now: NOW }).state;
  const f = allFiles(); delete f["android_412.main.txt"];
  assert.equal(summary(dirWith(f), open).state.status, "bad");
  assert.equal(summary(dirWith(allFiles()), open).state.status, "ok");
});

test("פלט של כמה קבוצות לאותו מכשיר: שגיאות וביקורת מצטברות, אותו שלב בכמה מכשירים = תקלה אחת", () => {
  const ux = parseUx(["iphone_375 scrollWidth/clientWidth 375/375 errors: 1", "    step landing-stub: assert: stub text", "audit iphone_375 0 issues: 1 {}", "    audit: [tight] a <> b - gap @x",
    "iphone_375 scrollWidth/clientWidth 380/375 errors: 0", "audit iphone_375 1 issues: 2 {}", "iphone_393 scrollWidth/clientWidth 393/393 errors: 1", "    step landing-stub: assert: stub text", "audit iphone_393 nfs issues: 0 {}"].join("\n"));
  assert.equal(ux.devices.length, 2); assert.equal(ux.audit.devices.iphone_375, 3); assert.deepEqual(ux.overflow, ["iphone_375 (380>375)"]);
  const p = uxProblems(ux);
  assert.equal(p.filter((x) => /landing-stub/.test(x)).length, 1); assert.ok(p.includes("UX כשל בשלב – step landing-stub: assert: stub text (iphone_375, iphone_393)"));
  assert.ok(p.some((x) => /ביקורת פריסה ב-iphone_375: 3 בעיות/.test(x)));
  assert.equal(uxProblems(parseUx("iphone_375 scrollWidth/clientWidth 1/1 errors: 20\n" + Array.from({ length: 20 }, (_, i) => "    step s" + "abcdefghijklmnopqrst"[i] + ": x").join("\n"))).length, 9);
});

test("סיכום ערב שנשלח אחרי חצות לא מבטל את הסיכום של הערב הבא", () => {
  const late = new Date("2026-12-22T22:09:00Z"); // 00:09 בישראל, 23.12
  assert.equal(eveningDate(late), "2026-12-22"); assert.equal(eveningDate(new Date("2026-12-22T18:30:00Z")), "2026-12-22");
  const st = decide({ prev: {}, problems: [], mode: "evening", health, ux: parseUx(""), now: late }).state;
  assert.equal(pickMode({ prev: st, now: new Date("2026-12-23T18:30:00Z") }), "evening");
});

test("הודעה ארוכה נחתכת בסוף שורה (תגית HTML לא נשברת)", () => {
  const t = Array.from({ length: 300 }, (_, i) => "<b>שורה " + i + "</b>").join("\n"), c = clip(t);
  assert.ok(c.length <= 4000); assert.equal((c.match(/<b>/g) || []).length, (c.match(/<\/b>/g) || []).length); assert.equal(clip("קצר"), "קצר");
});

test("שורת הפקודה: --ux-dir ריק → סיכום עם אזהרה, יוצא עם 0", () => {
  const d = dirWith({ "health.json": JSON.stringify(health) });
  const r = spawnSync(process.execPath, [path.join(ROOT, "tools/monitor/notify.mjs"), "--health", path.join(d, "health.json"), "--state", path.join(d, "s.json"), "--mode", "evening", "--ux-dir", path.join(d, "ux"), "--shots", path.join(d, "ux")], { encoding: "utf8", env: { PATH: process.env.PATH } });
  assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /סיכום ערב/); assert.match(r.stdout, /לא הסתיימה הפעם/); assert.ok(finished("screenshots: 3 -> x"));
});
