/* js/settings.js - הגדרות: התקנה כאפליקציה, ערכת נושא, חלון ההגדרות.
   חלק ממרחב השמות TVG (ראו index.html). נטען אחרי: core, data, reminders, ui, reminder-sheet, push, render-rems, render-common, render-now, render-grid, netflix, render-dial, swipe. */
(function (TVG) {
  TVG.files["settings"] = 1;
  var $ = TVG.$;
  TVG.openSet = openSet;
  TVG.setInst = setInst;
  TVG.setTheme = setTheme;

  // ---- התקנה כאפליקציה ----
  TVG.dip = null;
  TVG.install = install;
  window.addEventListener("beforeinstallprompt", function (e) { e.preventDefault(); TVG.dip = e; setInst(); });
  window.addEventListener("appinstalled", function () { TVG.dip = null; TVG.installed = true; TVG.store("tvg.instOffered", "1"); setInst(); });
  function install() { if (TVG.dip) { TVG.dip.prompt(); TVG.dip = null; setInst(); } }
  function setInst() {
    var box = $("#instBox"); if (!box) return;
    if (TVG.isStandalone || TVG.installed) { box.hidden = true; return; }
    box.hidden = false; $("#instBtn").hidden = !TVG.dip;
    var ios = TVG.isIOS;
    $("#instBtn").textContent = TVG.isAndroid ? "התקנת האפליקציה" : "הוסף למסך הבית";
    $("#instTxt").textContent = TVG.dip ? "אפשר להתקין את הלוח כאפליקציה, והוא ייפתח במסך מלא." : ios ? "בספארי: לוחצים על כפתור השיתוף ואז על ״הוסף למסך הבית״." : "בתפריט הדפדפן: ״הוסף למסך הבית״ או ״התקן אפליקציה״.";
  }
  function openSet() { TVG.closeFavs(); $("#setsheet").hidden = false; $("#scrim2").hidden = false; setInst(); tnRender(); if (TVG.wlRender) TVG.wlRender(); }

  // ---- 🌙 הערב שלך ב-19:00: התראה אחת בערב עם מה שמעניין אותך (השרת: calendar-server/api/_tonight.js) ----
  // tvg.tn19: "0" = כבוי; חסר = פעיל (נשלח רק כשיש פוש, ורק בערב שיש בו משהו מהמועדפים/הנושאים/המעקב שעוד אין עליו תזכורת). עולה לשרת עם הגיבוי
  function tnOn() { return TVG.store("tvg.tn19") !== "0"; }
  function tnRender() {
    var box = $("#tnSet"); if (!box) return;
    var push = !!TVG.pushOn, on = push && tnOn();
    var sub = push ? "רק כשיש משהו בשבילך הערב"
      : TVG.canPush ? "צריך להפעיל התראות לטלפון. הקשה כאן להפעלה"
      : TVG.isIOS && !TVG.isStandalone ? "התראות עובדות רק מהאפליקציה שבמסך הבית" : "המכשיר הזה לא תומך בהתראות";
    box.innerHTML = '<button type="button" class="tmauto tnset" role="switch" aria-checked="' + on + '" data-tn19><span class="tmal"><b><i class="i i-moon"></i> הערב שלך ב-19:00</b><span>' + sub + '</span></span><i class="tmsw" aria-hidden="true"></i></button>';
  }
  TVG.tnRender = tnRender;
  function tnSet(v) { TVG.store("tvg.tn19", v ? "1" : "0"); tnRender(); }
  function tnTap() {
    if (!TVG.pushOn) { // בלי פוש: מפעילים התראות (ההגדרה נשארת פעילה), והמתג מתעדכן כשההפעלה מסתיימת
      TVG.store("tvg.tn19", "1"); TVG.enablePush();
      var n = 0, iv = setInterval(function () { if (TVG.pushOn || ++n > 40) { clearInterval(iv); tnRender(); } }, 500);
      return;
    }
    if (tnOn()) { tnSet(false); TVG.pill("🌙 הערב שלך כבוי", 4000, "ביטול", function () { tnSet(true); TVG.pill("הוחזר ✓", 1200); }); }
    else { tnSet(true); TVG.pill("🌙 נעדכן אותך ב-19:00 כשיש משהו בשבילך הערב", 3000); }
  }
  document.addEventListener("click", function (e) { var t = e.target.closest && e.target.closest("[data-tn19]"); if (t) tnTap(); });

  // ---- שיתוף האפליקציה עם חברים: קישור ההזמנה join/ (תמונה ותיאור משלו בוואטסאפ) ----
  var JOIN = "https://eladweiss-ops.github.io/tv-guide/join/";
  var APPTXT = "היי! 👋 תכירו את זפזופ 📺 תזפזפו פחות, תראו יותר: כל הערוצים במקום אחד, תזכורת לפני שהתוכנית מתחילה, מעקב אחרי סדרות ומה חדש בנטפליקס.\nחינם ובלי הרשמה, ונפתח כמו אפליקציה:\n📱 אייפון: בספארי ← שיתוף ← \"הוסף למסך הבית\"\n🤖 אנדרואיד: בכרום ← ⋮ ← \"התקנת אפליקציה\"\n👇\n" + JOIN;
  function appWa() {
    TVG.openWa(APPTXT);
    TVG.pill("📤 נשלח לוואטסאפ", 1800);
  }
  function appShare() {
    if (navigator.share) { navigator.share({ title: "זפזופ", text: APPTXT.replace(JOIN, "").trim(), url: JOIN }).catch(function () {}); return; }
    var ok = function () { TVG.pill("🔗 הקישור הועתק", 1800); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(APPTXT).then(ok, function () { TVG.pill(JOIN, 4000); });
    else TVG.pill(JOIN, 4000);
  }
  document.addEventListener("click", function (e) {
    var t = e.target.closest && e.target.closest("#appWa, #appShare"); if (!t) return;
    if (t.id === "appWa") appWa(); else appShare();
  });

  var themeSel = "light";
  function setTheme(t) {
    if (t !== "dark" && t !== "auto") t = "light";
    themeSel = t; TVG.store("tvg.theme", t);
    var eff = t === "auto" ? (window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : t;
    document.documentElement.setAttribute("data-theme", eff);
    var m = document.querySelector('meta[name="theme-color"]'); if (m) m.setAttribute("content", eff === "dark" ? "#0B0D1C" : "#F6F7FC");
    document.querySelectorAll("[data-theme-set]").forEach(function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-theme-set") === t)); });
  }
  if (window.matchMedia) { try { matchMedia("(prefers-color-scheme: dark)").addEventListener("change", function () { if (themeSel === "auto") setTheme("auto"); }); } catch (e) {} }
})(window.TVG);
