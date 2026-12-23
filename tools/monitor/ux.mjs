#!/usr/bin/env node
/*
 * חלוקת בדיקת ה-UX (tools/qa/shoot.cjs) לחלקים שרצים במקביל, ואיסוף התוצאות. Node 22, בלי תלויות.
 * למה: טלפון אחד = כ-20 דקות. ארבעה ברצף = כ-80, ולכן ריצה אחת תמיד נעצרה במגבלת הזמן לפני שליחת הסיכום.
 *   node tools/monitor/ux.mjs --matrix            מדפיס את ה-matrix ל-monitor.yml
 * כל חלק כותב <dir>/<device>.<part>.txt. חלק בלי השורה האחרונה של shoot.cjs ("screenshots: N") נחשב כלא הסתיים.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// חייב להיות זהה ל-DEVICES ב-shoot.cjs (נבדק ב-ux.test.mjs)
export const DEVICES = { iphone_375: "אייפון 375", iphone_393: "אייפון 393", android_360: "אנדרואיד 360", android_412: "אנדרואיד 412" };
// nfs (חיפוש סטרימינג וערב צפייה) רץ ב-shoot.cjs בדפדפן נקי ולא תלוי בקבוצות שלפניו; הקבוצות 0–15 מעבירות מצב מאחת לשנייה ולכן נשארות יחד
export const PARTS = { main: { phases: Array.from({ length: 16 }, (_, i) => i).join(","), label: "מסכים" }, nfs: { phases: "nfs", label: "חיפוש סטרימינג" } };

export const matrix = () => ({ include: Object.keys(DEVICES).flatMap((device) => Object.keys(PARTS).map((part) => ({ device, part, phases: PARTS[part].phases }))) });
export const finished = (text) => /^screenshots: \d+/m.test(text || "");

// { text, missing:["אייפון 375 (מסכים)", …] }
export function collectUx(dir) {
  const texts = [], miss = {};
  for (const { device, part } of matrix().include) {
    let t = ""; try { t = fs.readFileSync(path.join(dir, device + "." + part + ".txt"), "utf8"); } catch {}
    if (t) texts.push(t);
    if (!finished(t)) (miss[device] = miss[device] || []).push(PARTS[part].label);
  }
  const missing = Object.keys(miss).map((d) => DEVICES[d] + (miss[d].length < Object.keys(PARTS).length ? " (" + miss[d].join(", ") + ")" : ""));
  return { text: texts.join("\n"), missing };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1] && process.argv.includes("--matrix")) console.log(JSON.stringify(matrix()));
