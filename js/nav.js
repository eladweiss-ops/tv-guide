/* js/nav.js - ניווט שכבות (כפתור "חזור" באנדרואיד / מחוות חזרה / Escape סוגרים את החלון העליון, בלי לצאת מהאפליקציה)
   ופרמטרים בכתובת (?rem= ?nf= ?tab= ?q=), גם בעליית האפליקציה וגם מהודעת ה-Service Worker.
   חלק ממרחב השמות TVG (ראו index.html). נטען אחרי: core ... channels (לפני events).
   איך זה עובד: כל שכבה היא אלמנט שמוסתר/מוצג עם hidden. MutationObserver מזהה פתיחה -> history.pushState,
   סגירה מהממשק -> history.go(-n) (ההיסטוריה נשארת נקייה), ו-popstate -> סוגר את השכבה העליונה.
   שכבה חדשה (חלון חדש): TVG.navLayer("#myId", function () { …סגירה… }). */
(function (TVG) {
  TVG.files["nav"] = 1;
  var $ = TVG.$;
  TVG.navLayer = navLayer;
  TVG.handleUrl = handleUrl;
  TVG.afterBoot = afterBoot;
  TVG.topLayerEl = function () { var L = order[order.length - 1]; return L ? $(L.sel) : null; }; // השכבה הפתוחה העליונה (גרירת חלון תחתון, sheetdrag.js)
  TVG.closeTop = function () { return closeTop(); }; // אותה סגירה כמו Escape / "חזור": דרך ה-close של השכבה, וההיסטוריה מתנקה ב-sync

  var URL_PARAMS = ["tab", "rem", "nf", "e", "w", "go", "p", "q", "from", "t", "s", "tn"]; // tn=1: מהתראת "🌙 הערב שלך" (19:00) – לשונית היום, היום, למעלה // t: שם התוכן בקישור 💌 המלצה, לתוכן מחוץ לרשימות; s=d: התוכן בדיסני+ (share.js) // 🍿 ערב צפייה: w (מזהה הערב), go (ספירה 3-2-1 מהתראה)
  var TABS = { now: 1, grid: 1, rems: 1, dial: 1, nf: 1 };
  var layers = [];   // {n, sel, close, open}
  var depth = 0;     // כמה רשומות היסטוריה דחפנו
  var skip = 0;      // popstate שנגרמו על ידינו (go) ולא ממשתמש
  var skipTimers = []; // כל go מגיע עם טיימר ביטחון: אם popstate לא הגיע, skip לא נתקע
  function goBy(n) {
    skip++;
    var tm = setTimeout(function () { var i = skipTimers.indexOf(tm); if (i >= 0) skipTimers.splice(i, 1); if (skip > 0) skip--; }, 400);
    skipTimers.push(tm);
    history.go(-n);
  }
  var queued = false;

  function navLayer(sel, close) {
    var el = $(sel); if (!el) return;
    var L = { n: sel, sel: sel, close: close, open: false };
    layers.push(L);
    try { new MutationObserver(schedule).observe(el, { attributes: true, attributeFilter: ["hidden"] }); } catch (e) {}
    L.open = !el.hidden;
  }
  function isOpen(L) { var el = $(L.sel); return !!el && !el.hidden; }
  function schedule() { if (queued) return; queued = true; Promise.resolve().then(function () { queued = false; sync(); }); }

  var order = []; // שכבות פתוחות לפי סדר הפתיחה (האחרונה = העליונה)
  function sync() {
    layers.forEach(function (L) {
      var o = isOpen(L), i = order.indexOf(L);
      if (o && i < 0) order.push(L); else if (!o && i >= 0) order.splice(i, 1);
    });
    try {
      while (depth < order.length) { depth++; history.pushState({ tvgLayer: order[depth - 1].n, d: depth }, "", location.href); }
      if (depth > order.length) { var n = depth - order.length; depth = order.length; goBy(n); }
    } catch (e) {}
  }
  function closeTop() {
    var L = order[order.length - 1]; if (!L) return false;
    try { L.close(); } catch (e) {}
    if (isOpen(L)) { var el = $(L.sel); if (el) el.hidden = true; } // רשת ביטחון
    return true;
  }
  window.addEventListener("popstate", function (e) {
    var d = e.state && e.state.tvgLayer ? (e.state.d || 0) : 0;
    if (skip > 0) { skip--; if (skipTimers.length) clearTimeout(skipTimers.shift()); depth = d; return; }
    if (d < depth) { // המשתמש חזר אחורה: סוגרים שכבה אחת (או יותר אם קפץ כמה)
      var guard = 6;
      while (depth > d && order.length && guard--) { depth--; closeTop(); sync0(); }
      depth = Math.min(depth, order.length);
    } else if (d > depth) depth = d; // "קדימה" לרשומה ישנה: sync ינקה אותה
    schedule();
  });
  function sync0() { // עדכון הרשימה אחרי סגירה סינכרונית, בלי לגעת בהיסטוריה
    layers.forEach(function (L) { var i = order.indexOf(L); if (!isOpen(L) && i >= 0) order.splice(i, 1); });
  }
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape" && e.key !== "Esc") return;
    if (closeTop()) e.preventDefault();
  });

  // רשומה שנשארה מרענון כשחלון היה פתוח: מאפסים אותה (לא מאבדים state אחר)
  // (רשומות מתחתיה נשארות; "חזור" אליהן מתנקה ע"י sync: popstate -> go חוזר לבסיס. מעבר יזום אחורה כאן היה גורם לטעינה מחדש של הדף, כי הרשומות שייכות למסמך הקודם)
  try { if (history.state && history.state.tvgLayer) history.replaceState(null, "", location.href); } catch (e) {}

  navLayer("#sheet", function () { TVG.openSheet(false); TVG.render(); });
  navLayer("#setsheet", function () { TVG.closeFavs(); });
  navLayer("#tnw", function () { TVG.closeFavs(); }); // 🌙 חלון "הערב שלך" (dayscreen.js)
  navLayer("#favs", function () { TVG.closeFavs(); });
  navLayer("#land", function () { if (TVG.closeLand) TVG.closeLand(); }); // דף נחיתה לתוכנית ששיתפו (landing.js). לפני #rem: תזכורת נפתחת מעליו
  navLayer("#rem", function () { TVG.closeRem(); });
  navLayer("#nflist", function () { if (TVG.closeNfList) TVG.closeNfList(); }); // רשימה מלאה של שורה בנטפליקס ('עוד ›', netflix.js). נפתחת לפני דף התוכן ומתחתיו
  navLayer("#nfsheet", function () { if (TVG.closeNf) TVG.closeNf(); }); // דף תוכן נטפליקס (netflix.js)
  navLayer("#qwrap", function () { TVG.setSearch(false); });

  // ---- פרמטרים בכתובת ----
  // לשונית: נקבעת לפני שהאפליקציה עולה, כדי שתיפתח ישר בלשונית הנכונה
  var P0 = new URLSearchParams(location.search), bootTab = P0.get("tab");
  if (bootTab && TABS[bootTab] && !P0.get("rem") && !P0.get("nf") && !P0.get("w") && P0.get("p") == null && !P0.has("q")) TVG.store("tvg.tab", bootTab); // קדימות: ?tab= רק כשאין rem/nf/p/q

  function cleanUrl(drop) {
    try {
      var u = new URL(location.href), had = false;
      drop.forEach(function (k) { if (u.searchParams.has(k)) { u.searchParams.delete(k); had = true; } });
      if (had) history.replaceState(history.state, "", u.pathname + (u.search || "") + u.hash);
    } catch (e) {}
  }
  function switchTab(nt) {
    if (!TABS[nt] || nt === TVG.tab) return;
    if (nt === "nf" && !TVG.NF) return;
    if (!$("#qwrap").hidden) TVG.setSearch(false);
    if (nt === "nf" && TVG.svc !== "netflix") { TVG.svc = "netflix"; TVG.SCR.nf = 0; }
    TVG.prevTab = TVG.tab; TVG.SCR[TVG.tab] = window.scrollY; TVG.tab = nt; TVG.store("tvg.tab", nt);
    TVG.scrollNext = TVG.enterGrid = nt === "grid"; TVG.render(); if (!(nt === "grid" && document.querySelector(".row.now"))) window.scrollTo(0, TVG.SCR[nt] || 0);
  }
  function openQuery(q) {
    if (!$("#qwrap").hidden && !q) { $("#q").focus(); return; }
    $("#qwrap").hidden = false; $("#q").value = q; TVG.q = q; TVG.qExact = null; $("#qx").hidden = !q;
    TVG.render(); window.scrollTo({ top: 0 }); try { $("#q").focus(); } catch (e) {}
  }
  // מטפל בכתובת (עלייה או הודעה מ-SW). u = מחרוזת כתובת או null לכתובת הנוכחית
  function handleUrl(u, isBoot) {
    var p;
    try { p = new URL(u || location.href, location.href).searchParams; } catch (e) { return; }
    if (!TVG.G) { TVG.pendingUrl = u || location.href; return; }
    // קדימות (מקום אחד): rem > nf > w > p > q > tab. w: ערב צפייה (party.js). rem: נודניק; nf: דף תוכן נטפליקס מהודעת התראה (netflix.js openNf); p: תוכנית ששיתפו (share.js); q: חיפוש; tab: לשונית (בעלייה נקבעת כבר למעלה)
    var tab = p.get("tab"), rem = p.get("rem"), nfk = p.get("nf"), pw = p.get("w"), pp = p.get("p"), hasQ = p.has("q"), q = (p.get("q") || "").slice(0, 100);
    if (tab && !isBoot && !rem && !nfk && !pw && pp == null) switchTab(tab);
    TVG.recvNfTitle = nfk && !rem ? String(p.get("t") || "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 80) || null : null;
    if (rem && /^w\|[A-Za-z0-9_-]{22}\|/.test(rem)) { if (TVG.openParty) TVG.openParty(rem.split("|")[1]); } // 🍿 ערב צפייה: הקשה על תזכורת לערב (party.js)
    else if (rem && /^nf\|[mt][0-9]{1,9}\|/.test(rem)) { if (TVG.openNf) TVG.openNf(rem.split("|")[1], "rem"); } // תזכורת צפייה בנטפליקס: דף התוכן, לא חלון הנודניק של שידור
    else if (rem) { if (TVG.openSnooze) TVG.openSnooze(rem); }
    else if (nfk) { if (/^[mt][0-9]{1,9}$/.test(nfk) && TVG.openNf) TVG.openNf(nfk, p.get("e") === "nf" ? "nf" : null, p.get("s") === "d" ? "disney" : null); }
    else if (pw) { if (TVG.openParty) TVG.openParty(pw, p.get("go") === "1"); } // 🍿 ערב צפייה: ?w=<id>[&go=1]
    else if (pp != null) { if (TVG.openShared) TVG.openShared(pp); }
    else if (hasQ) openQuery(q);
    else if (p.get("tn") === "1") { TVG.day = TVG.dstr(new Date()); TVG.scrub = null; if (TVG.tab !== "dial") switchTab("dial"); else TVG.render(); window.scrollTo(0, 0); TVG.openTonight(); } // 🌙 חלון "הערב שלך"
    if (isBoot) cleanUrl(URL_PARAMS);
  }
  function afterBoot() {
    var pend = TVG.pendingUrl; TVG.pendingUrl = null;
    handleUrl(pend || null, !pend);
    if (pend) cleanUrl(URL_PARAMS);
  }
  // אנדרואיד (Chrome WebAPK): קישור ?p=/?rem= שנפתח מאפליקציה אחרת כשהאפליקציה כבר פתוחה ממוקד אליה (launch_handler: navigate-existing) ולא טוען דף מחדש.
  // launchQueue מוסר את הכתובת אלינו. בעלייה קרה (הכתובת הנוכחית כבר טופלה ב-afterBoot) מדלגים על ההפעלה הראשונה אם היא אותה כתובת. iOS: אין launchQueue, לא נוגעים.
  try {
    var bootHref = location.href, firstLaunch = true;
    if ("launchQueue" in window && window.launchQueue && window.launchQueue.setConsumer) window.launchQueue.setConsumer(function (lp) {
      var t = lp && lp.targetURL; if (!t) return;
      var same = firstLaunch && t === bootHref; firstLaunch = false;
      if (same) return;
      try { if (new URL(t).origin !== location.origin) return; } catch (e) { return; }
      handleUrl(t, false); cleanUrl(URL_PARAMS);
    });
  } catch (e) {}
  try {
    if ("serviceWorker" in navigator) navigator.serviceWorker.addEventListener("message", function (e) {
      var d = e.data; if (d && d.type === "open" && typeof d.url === "string") { handleUrl(d.url, false); cleanUrl(URL_PARAMS); }
    });
  } catch (e) {}
})(window.TVG);
