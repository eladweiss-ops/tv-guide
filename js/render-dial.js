/* js/render-dial.js - מסך 'היום': הנתונים של עיגול השידורים, והרשימה '🌙 הערב שלך'. הציור והפריסה במסך אחד: dayscreen.js.
   חלק ממרחב השמות TVG (ראו index.html). נטען אחרי: core, data, reminders, ui, reminder-sheet, push, render-rems, render-common, render-now, render-grid, netflix. */
(function (TVG) {
  TVG.files["render-dial"] = 1;
  var $ = TVG.$, esc = TVG.esc, p2 = TVG.p2, hhmm = TVG.hhmm, dstr = TVG.dstr, FAV = TVG.FAV;
  TVG.dialMin = dialMin;
  TVG.dialSet = dialSet;
  TVG.dialT = dialT;
  TVG.kindOf = kindOf;
  TVG.updateDial = updateDial;
  TVG.vDial = vDial;
  TVG.tonightList = tonightList;

  // ---- שעון היום ----
  var KIND = { news: "חדשות", sport: "ספורט", ent: "בידור", life: "אורח חיים", oth: "אחר" };
  function kindOf(cid, t) {
    var ch = TVG.G && TVG.G.channels.filter(function (c) { return c.id === cid; })[0];
    if ((ch && ch._n === "sport") || /ליגת|ליגה|(^|\s)ל\.\s|כדורגל|כדורסל|יורוליג|NBA|פרמייר|גביע|אולפן ספורט|מונדיאל/.test(t)) return "sport";
    return newsCh(ch) && !NOTNEWS.test(t) ? "news" : pgOf(t, true);
  }
  // ערוץ חדשות (i24, ערוץ הכנסת, ערוץ 14…): כל מה שאינו ספורט/סרט/סדרה נצבע כחדשות – שמות תוכניות האקטואליה ("הפטריוטים", "שבע") לא אומרים "חדשות"
  var NOTNEWS = /סרט|סדרה|קומדיה|דרמה|תעודה/;
  function newsCh(ch) { return !!ch && ((ch._n === "news" && !/france|fox|פוקס/i.test(ch.name || "")) || ch.id === "x14" || /^ערוץ 14$/.test(ch.name)); }
  function pgOf(t, noCh) {
    var ch = !noCh && TVG.G && TVG.G.channels.filter(function (c) { return c.id === TVG.chId; })[0];
    if ((ch && ch._n === "sport") || /ליגת|ליגה|(^|\s)ל\.\s|כדורגל|כדורסל|יורוליג|NBA|פרמייר|גביע|אולפן ספורט|מונדיאל/.test(t)) return "sport";
    if (/חדשות|מהדורה|מהדורת|מבזק|יומן(?! מסע)|פוליטי/.test(t) || (newsCh(ch) && !NOTNEWS.test(t))) return "news";
    if (/בוקר|מטבח|שף|אוכל|בישול|בריאות|טיול|(^|\s)עם(\s|\.|$)/.test(t)) return "life";
    if (/תשדיר|קליפ|שידור חוזר|פרסומות|מוזיקה/.test(t)) return "oth";
    return "ent";
  }
  function dialT() {
    if (TVG.scrub != null) return TVG.scrub;
    var now = new Date(), d0 = TVG.dObj(TVG.day).getTime();
    return TVG.day === dstr(now) ? Math.floor((now - d0) / 60000) : 20 * 60;
  }
  // ---- 🌙 הערב שלך (☀️ היום שלך לפני 18:00): מה שמעניין אותך מעכשיו ועד סוף הערב (04:00) ----
  // מקורות: מועדפים (כותרת), נושאים, סדרות במעקב. שורה אחת לכל תוכנית/משחק, לפי שעה, עד 5.
  // ערוצים: הערוצים שלך; נושא שהוא קבוצה (teamLib.isTeam) – גם כל ערוץ אחר, אבל רק במשחקים שלה; מועדפים ושאר הנושאים – גם ערוצי ספורט אחרים.
  // אותו משחק בכמה שידורים (teamLib.scan: צמד+ענף): החי/המקורי קודם, ואחריו המוקדם; שידור חוזר (📼) רק כשאין אחר, ולא בערוץ שאין לך.
  // כשהחי בערוץ שאין לך – גם השידור החוזר הקרוב בערוץ שלך, כשורת 📼 למטה.
  // ערוץ שלך מנצח ערוץ אחר כשהוא משדר את אותו דבר עד 45 דקות אחריו. השרת (calendar-server/api/_tonight.js) מחקה את זה בדיוק
  var TN_MAX = 5, TN_GAP = 45 * 60000;
  function tonightList(now) {
    var end = TVG.tonightEnd(), TL = TVG.teamLib, mine = {}, gm = new Map(), grp = {}, order = [], out = [];
    var alts = (TVG.TOPICS || []).map(function (tp) { var k = TL ? TL.key(tp) : ""; return { t: tp, a: TVG.topicAlts(tp), tm: TL && TL.isTeam(k) ? { n: tp, k: k } : null }; });
    var fols = (TVG.FOL || []).some(function (x) { return !x.x; }), teams = alts.some(function (x) { return x.tm; });
    TVG.myChans().forEach(function (c) { mine[c.id] = 1; });
    if (TL) TL.scan().forEach(function (x) { if (x.p.e > now && x.p.s < end) gm.set(x.p, x); });
    TVG.G.channels.forEach(function (c) {
      var my = !!mine[c.id], spc = !!TL && TL.sportCh(c);
      if (!my && !spc && !teams) return;
      (TVG.by.get(c.id) || []).forEach(function (p) {
        if (p.e <= now || p.s >= end) return;
        var x = gm.get(p), g = x && !x.ng ? x : null, why = "", fol = my && fols && TVG.folFind && TVG.folFind(TVG.folKey(p.title));
        if ((my || spc) && FAV.has(p.title)) why = "מועדף";
        else if (fol) why = "סדרה במעקב";
        else for (var i = 0; i < alts.length; i++) {
          var A = alts[i];
          if ((A.tm && g && TL.hit(g, A.tm)) || ((my || (spc && !A.tm)) && TVG.topicHit(p, A.a))) { why = A.t; break; }
        }
        if (!why) return;
        var k = g ? "g|" + g.pair + "|" + g.sp : "t|" + p.title;
        if (!grp[k]) { grp[k] = []; order.push(k); }
        grp[k].push({ c: c, p: p, why: why, fol: !!fol, out: !my, rr: g ? !!g.rr || (p.lv === 0 && !TVG.isLiveP(p)) : false }); // lv=0: "מוקלט" לפי אתר הערוץ
      });
    });
    order.forEach(function (k) {
      var a = grp[k].sort(function (x, y) { return x.rr - y.rr || x.p.s - y.p.s || x.out - y.out; }), b = a[0];
      if (b.out) {
        var m = a.filter(function (y) { return !y.out && y.rr === b.rr && y.p.s - b.p.s <= TN_GAP; })[0];
        if (m) b = m; else if (b.rr) { b = a.filter(function (y) { return !y.out; })[0]; if (!b) return; } // שידור חוזר רק בערוץ שלך
      }
      out.push(b);
      if (b.out && !b.rr) { var r = a.filter(function (y) { return !y.out && y.rr; })[0]; if (r) out.push(r); } // החי בערוץ אחר + השידור החוזר בערוץ שלך (📼, למטה)
    });
    return out.sort(function (x, y) { return x.rr - y.rr || x.p.s - y.p.s || x.p.title.localeCompare(y.p.title); });
  }
  // הכותרת לפי השעה: ☀️ היום שלך עד 18:00, 🌙 הערב שלך מ-18:00 ועד 04:00. הרשימה עצמה תמיד מעכשיו ועד 04:00 (משחק ב-14:40 מופיע כבר בבוקר)
  function tnEve(now) { var hr = now.getHours(); return hr >= 18 || hr < 4; }
  function bd(s) { return "<bdi>" + esc(TVG.bidi(s)) + "</bdi>"; }
  function tonightHtml(now) {
    TVG.TN = [];
    if (!TVG.by) return "";
    var eve = tnEve(now), when = eve ? "הערב" : "היום";
    var empty = !FAV.size && !(TVG.TOPICS || []).length && !(TVG.FOL || []).some(function (x) { return !x.x; });
    if (empty) {
      if (TVG.store("tvg.tnHint") === dstr(now)) return "";
      return '<div class="remall tnhint"><button type="button" class="tnhgo" data-tnfav><i class="i i-star"></i> סמנו תוכניות במועדפים ונציג כאן מה מעניין אותך ' + when + '</button><button type="button" class="tnx" data-tnx aria-label="הסתרה עד מחר">✕</button></div>';
    }
    var all = tonightList(now), rows = all.slice(0, TN_MAX);
    if (!rows.length) return "";
    TVG.TN = rows;
    var n = rows.length, folOn = TVG.pushOn, open = 0, rrOpen = 0, h = "", SHOW = 3;
    rows.forEach(function (x, i) {
      if (i === SHOW) h += '<div class="tnrest"' + (TVG.tnOpen ? "" : " hidden") + ">";
      var v = TVG.remKey(x.c.id, x.p.s), live = x.p.s <= now, on = !!TVG.hasRem(v), byFol = x.fol && folOn;
      if (!live && !on && !byFol) { if (x.rr) rrOpen++; else open++; } // "להזכיר על הכול" – בלי שידורים חוזרים
      var sub = (live ? "משודר עכשיו · " : x.rr ? '<span class="tagk rr"><i class="i i-replay"></i> שידור חוזר</span> ' : "") + bd(x.c.name) + '&nbsp;· <span class="tnwhy">' + (x.why === "מועדף" ? "<i class='i i-star'></i> מועדף" : x.why === "סדרה במעקב" ? "<i class='i i-repeat'></i> במעקב" : "<i class='i i-star'></i> " + bd(x.why)) + "</span>";
      var act = live ? "" : byFol ? '<button type="button" class="rbt on" data-folopen="' + esc(TVG.folKey(x.p.title)) + '" aria-label="סדרה במעקב, יש תזכורת: ' + esc(x.p.title) + '"><i class="i i-repeat"></i></button>'
        : '<button type="button" class="rbt' + (on ? " on" : "") + '" data-rem="' + esc(v) + '" aria-label="' + (on ? "יש תזכורת: " : "תזכורת: ") + esc(x.p.title) + '">' + (on ? "✓" : "<i class='i i-alarm'></i>") + "</button>";
      h += '<div class="srow tnrow' + (live ? " tnlive" : "") + (x.rr ? " tmrr" : "") + (x.out ? " tnout" : "") + '"><button type="button" class="go" data-jump="' + esc(v) + '"><span class="time">' + hhmm(x.p.s) + '</span><span class="ttl"><bdi>' + TVG.ttlHtml(x.p) + '</bdi><br><span class="sub">' + sub + "</span></span></button>" + act + "</div>" +
        (x.out ? '<button type="button" class="linkb tnadd" data-tnadd="' + esc(x.c.id) + '" aria-label="' + esc(x.c.name) + ' לא בערוצים שלך. הוספה">לא בערוצים שלך · + להוספה</button>' : "");
    });
    if (n > SHOW) h += "</div>" + (TVG.tnOpen ? "" : '<button type="button" class="linkb tnmore" data-tnmore>עוד ' + (n - SHOW) + " ›</button>");
    var cnt = all.length > n ? n + " הקרובים מתוך " + all.length + " שמעניינים אותך " + when : n === 1 ? "דבר אחד שמעניין אותך " + when : n + " דברים שמעניינים אותך " + when;
    var anyFuture = rows.some(function (x) { return x.p.s > now; });
    var btn = open ? '<button type="button" class="ghost tnall" data-tnall><i class="i i-alarm"></i> להזכיר על הכול</button>' : anyFuture && !rrOpen ? '<p class="tndone">✓ יש תזכורת לכל אלה</p>' : "";
    var hd = eve ? "הערב שלך" : "היום שלך";
    return '<section class="tonight" aria-label="' + hd + '"><div class="tnhd"><h2 class="sech">' + (eve ? "<i class='i i-moon'></i> " : "<i class='i i-sun'></i> ") + hd + '</h2><p class="tncnt">' + cnt + '</p></div><div class="tnlist">' + h + "</div>" + btn + "</section>";
  }
  TVG.tonightHtml = tonightHtml;
  TVG.tonightTtl = function (now) { return tnEve(now) ? "<i class='i i-moon'></i> הערב שלך" : "<i class='i i-sun'></i> היום שלך"; };
  TVG.KIND = KIND; TVG.pgOf = pgOf;
  TVG.dialData = function () { // הקטעים של הערוץ והיום שנבחרו
    var d0 = TVG.dObj(TVG.day).getTime(), d1 = d0 + 86400000;
    TVG.D = { d0: d0, segs: (TVG.by.get(TVG.chId) || []).filter(function (p) { return p.e > d0 && p.s < d1; }).map(function (p) {
      return { p: p, a: Math.max(0, (p.s - d0) / 60000), b: Math.min(1440, (p.e - d0) / 60000) };
    }) };
    TVG.lastIdx = -2;
  };
  // השלד בלבד. העיגולים והכרטיס: dayscreen.js (dayLayout אחרי שהמסך במקום, ואז updateDial)
  function vDial() {
    var now = new Date(); TVG.pickInit(now); TVG.dialData(); TVG.TN = [];
    if (TVG.teamHtml) TVG.teamHtml(now); // משלים תזכורות אוטומטיות לקבוצה שלי, כמו כשהכרטיס שלה הוצג כאן
    return TVG.daysHtml(now) + '<div class="rings" id="rings"><div class="ring" id="rgC"></div><div class="ring dialwrap" id="rgP"></div></div>' + TVG.dayChips(now) +
      '<article class="card dcard pc k-oth" id="dCard" aria-live="polite"></article>';
  }
  function updateDial(T) {
    if (!TVG.D || !$("#dial")) return;
    T = ((Math.round(T) % 1440) + 1440) % 1440;
    var idx = -1; TVG.D.segs.forEach(function (s, i) { if (T >= s.a && T < s.b) idx = i; });
    $("#dial").setAttribute("aria-valuenow", T);
    if (idx !== TVG.lastIdx) {
      if (TVG.dragging && TVG.lastIdx !== -2 && navigator.vibrate) { try { navigator.vibrate(8); } catch (x) {} }
      TVG.lastIdx = idx; var on = null;
      document.querySelectorAll("#dial path").forEach(function (p) { var y = +p.getAttribute("data-i") === idx; p.classList.toggle("on", y); if (y) on = p; });
      if (on) { var f = $("#dial .fs") || $("#dial text"); on.parentNode.insertBefore(on, f); } // המסגרת של הקטע שנבחר מעל השכנים שלו
    }
    TVG.dayUpdate(T, idx);
  }
  function dialMin(e) {
    var r = $("#dial").getBoundingClientRect(), a = Math.atan2(e.clientX - (r.left + r.width / 2), -(e.clientY - (r.top + r.height / 2)));
    if (a < 0) a += 2 * Math.PI;
    return Math.round(a / (2 * Math.PI) * 288) * 5 % 1440;
  }
  function dialSet(m) { TVG.scrub = ((m % 1440) + 1440) % 1440; updateDial(TVG.scrub); }
})(window.TVG);
