import test from "node:test";
import assert from "node:assert/strict";
import { addMissing, fillable } from "../enrich_sport1.mjs";

const items = Array.from({ length: 12 }, (_, i) => ({ start: `2026-12-08T${String(i * 2).padStart(2, "0")}:00`, title: "משחק " + i, desc: i ? "תקציר" : "", lv: i % 2 }));

test("ספורט 1 חסר בוואלה: נבנה מהאתר במזהה הקבוע 3540", () => {
  const g = { channels: [{ id: "3762", name: "SPORT 3 HD" }], programs: [] };
  assert.equal(addMissing(g, "1", items), 12);
  assert.deepEqual(g.channels.find((c) => c.id === "3540"), { id: "3540", name: "ספורט 1 HD", prov: "yes" });
  assert.equal(g.programs.length, 12);
  assert.equal(g.programs[0].desc, undefined); assert.equal(g.programs[1].desc, "תקציר");
});

test("ספורט 1 קיים בוואלה עם תוכניות: לא נוגעים", () => {
  const g = { channels: [{ id: "3540", name: "ספורט 1 HD" }], programs: [{ ch: "3540", start: "2026-12-08T10:00", title: "x" }] };
  assert.equal(addMissing(g, "1", items), 0);
  assert.equal(g.programs.length, 1);
});

test("מעט מדי שידורים באתר, או ערוץ בלי השלמה: לא מוסיפים", () => {
  const g = { channels: [], programs: [] };
  assert.equal(addMissing(g, "1", items.slice(0, 5)), 0);
  assert.equal(addMissing(g, "9", items), 0);
  assert.equal(g.channels.length, 0);
});

test("יום חלקי בוואלה (פחות מ-6) ביום מלא באתר: נמחק כדי שהאתר יחליף אותו; יום מלא ויום בלי אתר נשארים", async () => {
  const { dropPartialDays } = await import("../enrich_sport1.mjs");
  const P = (ch, d, n) => Array.from({ length: n }, (_, i) => ({ ch, start: `${d}T${String(i).padStart(2, "0")}:20`, title: "x" }));
  const g = { channels: [], programs: [...P("3762", "2026-12-09", 4), ...P("3762", "2026-12-08", 21), ...P("3762", "2026-12-14", 3), ...P("999", "2026-12-09", 2)] };
  assert.equal(dropPartialDays(g, ["3762"], new Set(["2026-12-08", "2026-12-09"])), 4);
  assert.equal(g.programs.filter((p) => p.ch === "3762" && p.start.startsWith("2026-12-09")).length, 0);
  assert.equal(g.programs.filter((p) => p.start.startsWith("2026-12-08")).length, 21);
  assert.equal(g.programs.filter((p) => p.start.startsWith("2026-12-14")).length, 3); // האתר לא מלא ביום הזה
  assert.equal(g.programs.filter((p) => p.ch === "999").length, 2);                   // ערוץ אחר
});

test("ספורט 3 נעלם לגמרי (17.12): נבנה מהאתר בשני המזהים, SD ו-HD", () => {
  const g = { channels: [], programs: [] };
  assert.equal(addMissing(g, "3", items), 12);
  assert.deepEqual(g.channels.map((c) => c.id), ["3762", "3761"]);
  assert.equal(g.programs.length, 24);
});

test("ספורט 2 עם 5 תוכניות בלבד (23.12): אין יום מלא למדוד הסכמה, והמזהה המוכר מאפשר השלמה; ערוץ אחר או הסכמה נמוכה – לא", () => {
  const g = { channels: [{ id: "520", name: "ספורט 2" }, { id: "999", name: "ספורט 2 HD" }], programs: [] };
  assert.deepEqual(fillable(g, "2", new Map()), ["520"]);
  assert.deepEqual(fillable(g, "2", new Map([["520", [0.1]], ["999", [0.9]]])), ["999"]);
});
