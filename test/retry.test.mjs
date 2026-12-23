// node --test test/retry.test.mjs – ניסיון חוזר לערוצים שחזרו חסרים (retry.mjs)
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { markShort, pending, due, mergeRetry, planEnrich, fetchWalla, R } from "../retry.mjs";
import { keepDays } from "../keep_days.mjs";

const T = "2026-12-23", NIGHT = "2026-12-23T02:24:00.000Z", NOON = new Date("2026-12-23T10:00:00Z"); // 12:00 בישראל
const day = (n) => new Date(Date.parse(T + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const AB = "אבגדהוזחטיכל";
const full = (ch, n, tag = "ישן") => Array.from({ length: 12 }, (_, i) => ({ ch, start: day(n) + "T" + String(i * 2).padStart(2, "0") + ":00", title: `${tag} ${AB[i]}`, desc: tag }));
const days = (ch, list, tag) => list.flatMap((n) => full(ch, n, tag));
const CH = [{ id: "520", name: "ספורט 2", prov: "hot" }, { id: "3819", name: "קשת", prov: "both" }];
const cut = (ch, tag = "חדש") => full(ch, 0, tag).slice(0, 4); // וואלה נתן רק עד 06:00
// לילה אמיתי: סקרייפ → keep_days → סימון
function night({ programs, prevPrograms, failed = [], short = {}, kept = {}, updated = "2026-12-22T02:24:00.000Z", extra = {} }) {
  const prev = { tried: CH.map((c) => c.id), failed, short, kept, updated, channels: CH, programs: prevPrograms };
  const g = { updated: NIGHT, channels: CH.map((c) => ({ ...c })), programs };
  keepDays(g, prev, T); markShort(g, prev, { x14: { at: NIGHT }, xi24: { at: NIGHT }, xknesset: { at: NIGHT }, xkids: { at: NIGHT }, ...extra }, T);
  return g;
}
const bad = () => night({ programs: [...cut("520"), ...days("3819", [0, 1, 2], "חדש")], prevPrograms: [...days("520", [-1, 0, 1, 2]), ...days("3819", [-1, 0, 1, 2])] });
const of = (g, ch, d) => g.programs.filter((p) => p.ch === ch && (!d || p.start.startsWith(d)));
const sane = (g) => { for (const c of g.channels) { const s = of(g, c.id).map((p) => p.start); assert.deepEqual(s, s.slice().sort()); assert.equal(new Set(s).size, s.length, "כפילות ב-" + c.id); } };

test("לילה תקין: אין רשימה, אין ניסיון", () => {
  const g = night({ programs: [...days("520", [0, 1, 2]), ...days("3819", [0, 1, 2])], prevPrograms: [...days("520", [0, 1, 2]), ...days("3819", [0, 1, 2])] });
  assert.equal(g.short, undefined);
  assert.equal(due({ guide: g, extra: {}, state: null, now: NOON }).run, false);
});

test("לילה רע (23.12): רק הערוץ הקטוע נרשם, עם היום שבו התחיל", () => {
  assert.deepEqual(bad().short, { 520: { name: "ספורט 2", prov: "hot", since: T, want: 3 } });
});

test("ערוץ שנעלם גם מהלוח הקודם (10.12, 17.12): נשאר ברשימה גם כשאין ממה להשלים, ויורד כשהוא חוזר", () => {
  const was = { 520: { name: "ספורט 2", prov: "hot", since: day(-1), want: 3 } };
  const g = night({ programs: days("3819", [0, 1, 2]), prevPrograms: days("3819", [0, 1, 2]), failed: ["520"], short: was });
  assert.deepEqual(g.short, was); assert.ok(!g.channels.some((c) => c.id === "520"));
  const ok = night({ programs: [...days("520", [0, 1, 2]), ...days("3819", [0, 1, 2])], prevPrograms: days("3819", [0, 1, 2]), short: was });
  assert.equal(ok.short, undefined);
});

test("ערוץ שכבר אתמול הושלם מהלוח הקודם, לפני שהיה רישום: since הוא אתמול", () => {
  const g = night({ programs: [...cut("520"), ...days("3819", [0, 1, 2])], prevPrograms: [...days("520", [-1, 0, 1, 2]), ...days("3819", [0, 1, 2])], kept: { 520: { [day(0)]: 12 } } });
  assert.equal(g.short["520"].since, day(-1));
});

test("חוסר רק ביום רחוק, או ערוץ שגם אתמול היה ריק: לא נרשם", () => {
  assert.equal(night({ programs: [...days("520", [0, 1, 2, 3]), ...days("3819", [0, 1])], prevPrograms: [...days("520", [0, 1, 2, 3, 4]), ...days("3819", [0, 1])] }).short, undefined);
  assert.equal(night({ programs: days("3819", [0, 1]), prevPrograms: [...days("520", [-5]), ...days("3819", [0, 1])] }).short, undefined);
});

test("ערוץ 14 ודומיו: מטמון שלא התעדכן הלילה נרשם, והמחשב בבית סוגר אותו לבד", () => {
  const g = night({ programs: [...days("520", [0, 1]), ...days("3819", [0, 1])], prevPrograms: [], extra: { xkids: { at: "2026-12-22T06:09:00.000Z" } } });
  assert.deepEqual(Object.keys(g.short), ["xkids"]);
  assert.deepEqual(Object.keys(pending(g, { xkids: { at: "2026-12-22T06:09:00.000Z" } }, T)), ["xkids"]);
  assert.deepEqual(pending(g, { xkids: { at: "2026-12-23T05:56:00.000Z" } }, T), {});
});

test("מתי מנסים: שעות, רווחים, עד 4 ביום, ולא כשהלוח לא נבנה היום", () => {
  const guide = bad(), at = (t) => new Date(`2026-12-23T${t}:00Z`), d = (now, tries, force) => due({ guide, extra: {}, state: { day: T, tries, done: [] }, now, force }).run;
  assert.equal(d(at("04:00"), []), false);           // 06:00 בישראל
  assert.equal(d(at("05:00"), []), true);            // 07:00, שעתיים וחצי אחרי העדכון
  assert.equal(d(at("07:00"), [at("05:00").toISOString()]), false);
  assert.equal(d(at("07:31"), [at("05:00").toISOString()]), true);
  assert.equal(d(at("19:05"), []), false);           // 21:05
  assert.equal(d(at("18:00"), Array(R.MAX_TRIES).fill(at("05:00").toISOString())), false);
  assert.equal(d(at("18:00"), Array(R.MAX_TRIES).fill(at("05:00").toISOString()), true), true); // ידני
  assert.equal(due({ guide, extra: {}, state: { day: day(-1), tries: Array(4).fill("2026-12-22T10:00:00Z") }, now: NOON }).run, true); // יום חדש
  assert.equal(due({ guide, extra: {}, state: null, now: new Date("2026-12-24T10:00:00Z") }).run, false);
  guide.short["520"].since = day(-R.MAX_NIGHTS);
  assert.equal(due({ guide, extra: {}, state: null, now: NOON }).run, false); // רק העדכון הלילי ממשיך
});

test("המקור חזר: הלוח הטרי מחליף את הישן, בלי כפילות, והערוץ השני לא זז", () => {
  const g = bad(), other = JSON.stringify(of(g, "3819"));
  const r = mergeRetry(g, { programs: days("520", [0, 1, 2, 3], "טרי") }, { now: NOON });
  assert.deepEqual(r.changed, [{ id: "520", name: "ספורט 2", days: [0, 1, 2, 3].map(day) }]);
  assert.ok(of(g, "520").filter((p) => p.start >= T).every((p) => p.title.startsWith("טרי")));
  assert.equal(JSON.stringify(of(g, "3819")), other); sane(g);
  assert.equal(g.kept, undefined); assert.equal(g.short, undefined); assert.equal(g.updated, NOON.toISOString());
  assert.deepEqual(g.retried.ids, ["520"]);
});

test("המקור עדיין קטוע: אין שיפור, ו-guide.json נשאר בית-בית אותו דבר (בכל שעה)", () => {
  for (const now of [new Date("2026-12-23T05:00:00Z"), NOON, new Date("2026-12-23T18:30:00Z")]) {
    const g = bad(), before = JSON.stringify(g);
    assert.deepEqual(mergeRetry(g, { programs: cut("520") }, { now }).changed, []);
    assert.deepEqual(mergeRetry(g, { programs: [] }, { now }).changed, []);
    assert.equal(JSON.stringify(g), before);
  }
});

test("חזר רק חלק: מה שחזר מתעדכן, השאר נשאר מהלוח הקודם והערוץ ממשיך להמתין", () => {
  const g = bad();
  mergeRetry(g, { programs: [...days("520", [0], "טרי"), ...full("520", 1, "טרי").slice(0, 6)] }, { now: NOON }); // מחר רק עד 10:00
  assert.deepEqual(g.kept["520"], { [day(1)]: 6, [day(2)]: 12 });
  assert.equal(of(g, "520", day(1)).length, 12); assert.equal(of(g, "520", day(2)).length, 12);
  assert.ok(g.short["520"]); sane(g);
});

test("וואלה הוריד את מה שכבר שודר היום: הבוקר נשאר בלוח, והיום נחשב מתוקן", () => {
  const g = bad();
  mergeRetry(g, { programs: [...full("520", 0, "טרי").slice(6), ...days("520", [1, 2], "טרי")] }, { now: NOON });
  assert.equal(of(g, "520", T).length, 12); assert.equal(g.kept, undefined); assert.equal(g.short, undefined); sane(g);
});

test("חור באמצע היום בלבד (ONE, 20.11): אותם נתונים שוב הם לא שיפור", () => {
  const f = full("520", 0, "לילה"), part = [...f.slice(0, 2), ...f.slice(8)]; // חסר 04:00–14:00
  const g = night({ programs: [...part, ...days("520", [1, 2]), ...days("3819", [0, 1, 2])], prevPrograms: [...days("520", [0, 1, 2]), ...days("3819", [0, 1, 2])] }), before = JSON.stringify(g);
  assert.deepEqual(g.kept["520"], { [T]: 6 });
  assert.deepEqual(mergeRetry(g, { programs: [...part, ...days("520", [1, 2])] }, { now: NOON }).changed, []);
  assert.equal(JSON.stringify(g), before);
});

test("יום תקין מהלילה לא נדרס, גם אם המשיכה החוזרת שונה ממנו", () => {
  const g = night({ programs: [...full("520", 0, "לילה"), ...days("3819", [0, 1, 2])], prevPrograms: [...days("520", [0, 1, 2]), ...days("3819", [0, 1, 2])] });
  const before = JSON.stringify(of(g, "520", T));
  mergeRetry(g, { programs: days("520", [0, 1, 2], "טרי") }, { now: NOON });
  assert.equal(JSON.stringify(of(g, "520", T)), before);
  assert.ok(of(g, "520", day(1)).every((p) => p.title.startsWith("טרי")));
});

test("תקציר, ישיר וקישור של אותה תוכנית באותה שעה נשמרים", () => {
  const g = bad(), p = of(g, "520", day(1))[3]; Object.assign(p, { desc: "תקציר טוב", lv: 1, u: "/content/kan/x/p-1/" });
  const f = full("520", 1, "ישן").map(({ desc, ...x }) => x);
  mergeRetry(g, { programs: [...days("520", [0, 2], "טרי"), ...f] }, { now: NOON });
  const q = of(g, "520", day(1))[3];
  assert.deepEqual([q.desc, q.lv, q.u], ["תקציר טוב", 1, "/content/kan/x/p-1/"]);
});

test("ערוץ שנעלם לגמרי חוזר לרשימת הערוצים", () => {
  const was = { 520: { name: "ספורט 2", prov: "hot", since: day(-1), want: 3 } };
  const g = night({ programs: days("3819", [0, 1, 2]), prevPrograms: days("3819", [0, 1, 2]), failed: ["520"], short: was });
  mergeRetry(g, { programs: days("520", [0, 1, 2], "טרי") }, { now: NOON });
  assert.deepEqual(g.channels.find((c) => c.id === "520"), CH[0]); assert.equal(g.short, undefined); sane(g);
});

test("המחשב בבית דחף באמצע: מיזוג חוזר על הלוח שלו שומר את התקצירים שלו, ואם הוא דרס תיקון – הערוץ חוזר להמתין", () => {
  const work = { programs: days("520", [0, 1, 2], "טרי") }, home = bad(); of(home, "3819")[0].desc = "תקציר מ-HOT";
  const mine = bad(); mergeRetry(mine, work, { now: NOON });
  assert.deepEqual(Object.keys(pending(home, {}, T)), ["520"]);
  mergeRetry(home, work, { now: NOON });
  assert.equal(of(home, "3819")[0].desc, "תקציר מ-HOT"); assert.equal(home.short, undefined);
  assert.deepEqual(mergeRetry(home, work, { now: NOON }).changed, []); // פעם שנייה: אין מה לשנות
});

test("כאן חינוכית: נכנס רק כשהמקור באמת ענה, והמטמון מתעדכן איתו", () => {
  const old = { at: "2026-12-22T06:09:00.000Z", items: [] }, mk = () => { const g = night({ programs: [...days("520", [0, 1]), ...days("3819", [0, 1])], prevPrograms: [], extra: { xkids: old } }); g.channels.push({ id: "xkids", name: "כאן חינוכית", prov: "both" }); g.programs.push(...days("xkids", [0])); return g; };
  const work = { programs: days("xkids", [0, 1], "טרי") };
  let g = mk(), extra = { xkids: old };
  assert.deepEqual(mergeRetry(g, work, { extra, workExtra: { xkids: old }, now: NOON }).changed, []);
  const fresh = { at: NOON.toISOString(), items: [1] };
  assert.equal(mergeRetry(g, work, { extra, workExtra: { xkids: fresh }, now: NOON }).changed.length, 1);
  assert.equal(extra.xkids, fresh); assert.equal(of(g, "xkids").length, 24); assert.equal(g.short, undefined);
});

test("פונים רק לאתרים שנוגעים לערוצים החסרים", () => {
  assert.deepEqual(planEnrich(["ספורט 2", "SPORT 4", "HOT קומדיה"]), [["enrich_sport1.mjs", "--only", "2,4"]]);
  assert.deepEqual(planEnrich(["קשת", "HD כאן", "רשת SD", "ערוץ ONE", "ערוץ הספורט"]).map((a) => a[0]), ["enrich13.mjs", "enrich_sport5.mjs", "enrich_kan.mjs", "enrich_one.mjs", "enrich_keshet.mjs"]);
  assert.deepEqual(planEnrich(["דיסקברי"]), []);
});

test("וואלה חסם או נפל: מפסיקים לפנות אליו", async () => {
  const list = Array.from({ length: 6 }, (_, i) => [String(i), { name: "x" }]), run = async (msg) => { let n = 0; const r = await fetchWalla(list, async () => { n++; throw new Error(msg); }, { wait: 0, log: () => {} }); return [n, r.channels.length]; };
  assert.deepEqual(await run("https://x → 403"), [1, 6]);
  assert.deepEqual(await run("https://x → 503"), [3, 6]);
});

// כל השרשרת כמו ב-Action, עם רשת מזויפת: --due → --fetch → --apply
test("קצה לקצה: וואלה עדיין קטוע ואתר ספורט 1 מלא – הערוץ מתוקן; שניהם קטועים – הקובץ לא משתנה", async () => {
  const root = path.dirname(path.dirname(fileURLToPath(import.meta.url))), now = new Date(), il = (n) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Jerusalem" }).format(new Date(now.getTime() + n * 864e5));
  const P = (ch, n, tag) => Array.from({ length: 12 }, (_, i) => ({ ch, start: il(n) + "T" + String(i * 2).padStart(2, "0") + ":00", title: tag + " " + AB[i] }));
  for (const site of ["up", "down"]) {
    const dir = await mkdtemp(path.join(tmpdir(), "retry-")), stub = path.join(dir, "stub.mjs"), f = path.join(dir, "guide.json");
    const guide = { updated: now.toISOString(), channels: [{ id: "520", name: "ספורט 2", prov: "hot" }], programs: [0, 1, 2].flatMap((n) => P("520", n, "ישן")).map((p) => ({ ...p, k: 1 })), kept: { 520: { [il(0)]: 12, [il(1)]: 12, [il(2)]: 12 } }, short: { 520: { name: "ספורט 2", prov: "hot", since: il(0), want: 3 } } };
    await writeFile(f, JSON.stringify(guide));
    await writeFile(stub, `
      import { appendFileSync } from "node:fs";
      const WD = ["ראשון","שני","שלישי","רביעי","חמישי","שישי","שבת"], d = ${JSON.stringify(il(0))}, [y, m, dd] = d.split("-").map(Number);
      globalThis.fetch = async (u) => { appendFileSync(${JSON.stringify(path.join(dir, "urls.txt"))}, u + "\\n"); u = String(u);
        if (u.includes("walla")) return new Response('<title>ערוץ ספורט 2 - וואלה</title><span class="day">' + WD[new Date(d + "T12:00:00Z").getUTCDay()] + '</span><span class="date">' + dd + "." + m + '</span><div class="broadcasts">' + [0,1,2,3,4].map((h) => "<h3>קטוע " + "אבגדה"[h] + "</h3><time>0" + h + ":10</time>").join(""));
        if (u.includes("sport1") && ${JSON.stringify(site)} === "up") return new Response(Array.from({ length: 12 }, (_, i) => 'class="col-12 show-container" class="show-starting-time">' + String(i * 2).padStart(2, "0") + ':00< class="show-name">אתר ' + "אבגדהוזחטיכל"[i] + '</p> class="show-description">ליגה</p>').join(""));
        return new Response("", { status: 503 }); };`);
    const run = (a) => { const r = spawnSync(process.execPath, [path.join(root, "retry.mjs"), a, "--force"], { cwd: dir, encoding: "utf8", env: { ...process.env, NODE_OPTIONS: "--import " + stub, GITHUB_OUTPUT: "", HOT_RELAY_URL: "" } }); assert.equal(r.status, 0, r.stderr); return r.stdout; };
    assert.match(run("--due"), /^run=1$/m); run("--fetch");
    const urls = (await readFile(path.join(dir, "urls.txt"), "utf8")).trim().split("\n");
    assert.equal(urls.filter((u) => u.includes("walla")).length, 1); assert.ok(urls.every((u) => u.includes("walla") || /channel_id=3$/.test(u)), "רק ספורט 2");
    assert.equal(await readFile(f, "utf8"), JSON.stringify(guide)); // המשיכה עצמה לא נוגעת בלוח
    const out = run("--apply"), g = JSON.parse(await readFile(f, "utf8"));
    if (site === "up") {
      assert.match(out, /^changed=1$/m); assert.equal(g.short, undefined); assert.equal(g.kept, undefined);
      assert.ok(g.programs.filter((p) => p.start > il(0) + "T06:00").every((p) => p.title.startsWith("אתר"))); assert.equal(g.programs.find((p) => p.start === il(1) + "T10:00").desc, "ליגה");
      assert.match(run("--due"), /^run=0$/m);
    } else { assert.match(out, /^changed=0$/m); assert.deepEqual(g, guide); }
    assert.equal(JSON.parse(await readFile(path.join(dir, "retry-state.json"), "utf8")).tries.length, 1);
  }
});
