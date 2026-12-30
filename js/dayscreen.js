/* js/dayscreen.js - לשונית "היום" במסך אחד, בלי גלילה: עיגול ערוצים (לוגואים) + עיגול שידורים + כרטיס עם כל התקציר. חלון "🌙 הערב שלך".
   חלק ממרחב השמות TVG (ראו index.html). נטען אחרי: render-dial (הנתונים והרשימות) ולפני swipe/events.
   איך זה עובד: render() מצייר את השלד (vDial ב-render-dial.js), ואז TVG.dayLayout() מודד כמה גובה יש ומחלק אותו: קודם הכרטיס (שהתקציר ייכנס), העיגולים מקבלים את השאר.
   body.one = מצב מסך אחד. במסך נמוך מ-ONE_MIN (אייפון קטן בתוך ספארי, טלפון לרוחב) אין body.one: אותו תוכן, עם גלילה רגילה.
   הכרטיס: fit() מקטין את הטקסט מדרגה-מדרגה עד שהכול נכנס, ורק אם נשאר מקום מוסיף עוד תוכניות מתחת. */
(function (TVG) {
  TVG.files["dayscreen"] = 1;
  var $ = TVG.$, esc = TVG.esc, p2 = TVG.p2, hhmm = TVG.hhmm, dstr = TVG.dstr, FAV = TVG.FAV;
  var ONE_MIN = 600, GAP = 8;

  // ---- לוגואים (logos/, ראו logos/README.md): שם הערוץ כמו באפליקציה → [קובץ, יחס רוחב/גובה]. ערוץ בלי לוגו מקבל את השם שלו בטקסט ----
  var LOGO = {
    "ערוץ 9": ["channel9", 0.93],
    "כאן 11": ["kan11", 2.6],
    "קשת 12": ["keshet12", 1.21],
    "רשת 13": ["reshet13", 1.0],
    "ערוץ 14": ["channel14", 0.99],
    "כאן חינוכית": ["kan-kids", 6.56],
    "ערוץ הכנסת": ["knesset-channel", 2.06],
    "i24NEWS": ["i24-news", 1.8],
    "ספורט 1": ["sport1", 3.71],
    "ספורט 2": ["sport2", 3.82],
    "ספורט 3": ["sport3", 3.79],
    "ספורט 4": ["sport4", 3.88],
    "ספורט 5": ["5sport", 0.81],
    "ספורט 5+": ["5plus", 0.8],
    "5 LIVE": ["5live", 0.8],
    "5 GOLD": ["5gold", 0.8],
    "ONE": ["one", 4.79],
    "ONE 2": ["one2", 4.61],
    "אגו": ["ego-channel", 2.24],
    "בייבי": ["baby-channel", 1.17],
    "ערוץ האוכל": ["food-channel", 2.34],
    "ערוץ הבריאות": ["health-channel", 2.8],
    "ערוץ הטיולים": ["travel-channel", 2.64],
    "היסטורי": ["history-channel", 0.86],
    "ערוץ ויוה": ["viva", 1.36],
    "הופ! - ערוץ קטנטנים": ["hop", 0.73],
    "HOT לולי": ["hot-lolly", 0.94],
    "HOT BOLLYWOOD": ["hot-bollywood", 0.93],
    "hot bombay": ["hot-bombay", 0.93],
    "Hot Zone": ["hot-zone", 0.93],
    "hot3": ["hot3", 0.93],
    "ZOOM": ["zoom", 4.1],
    "yes דוקו": ["yes-doco", 4.92],
    "yes stars Action": ["yes-tv-action", 2.38],
    "yes stars Comedy": ["yes-tv-comedy", 2.6],
    "yes stars Drama": ["yes-tv-drama", 2.28]
  };
  TVG.chLogo = function (name) { return LOGO.hasOwnProperty(name) ? LOGO[name] : null; };
  function chOf(id) { return TVG.G.channels.filter(function (c) { return c.id === id; })[0]; }

  // ---- אילו ערוצים בעיגול: עד 8 מהערוצים שלי. מי שנפתח הכי הרבה במסך הזה (tvg.chUse), ועד שיש נתונים: ערוצי החינם והספורט עם לוגו ----
  // הרכב העיגול נשמר (tvg.chRing) ומתעדכן רק בעלייה, ורק כשערוץ אחר נפתח יותר בהפרש ברור – כדי שהלוגואים לא יזוזו מתחת לאצבע
  var RING_MAX = 8, LEAD = 3, RING = null, RINGKEY = "";
  var FIRST = ["כאן 11", "קשת 12", "רשת 13", "ספורט 1", "ספורט 2", "ספורט 3", "ספורט 4", "ספורט 5", "ערוץ 14", "ספורט 5+", "ONE", "5 LIVE"];
  function load(k, d) { try { return JSON.parse(TVG.store(k) || "null") || d; } catch (e) { return d; } }
  function used(id) {
    var u = load("tvg.chUse", {}), sum = 0; u[id] = (u[id] || 0) + 1;
    Object.keys(u).forEach(function (k) { sum += u[k]; });
    if (sum > 300) Object.keys(u).forEach(function (k) { u[k] = Math.floor(u[k] / 2); if (!u[k]) delete u[k]; }); // הרגלים ישנים דועכים
    TVG.store("tvg.chUse", JSON.stringify(u));
  }
  TVG.chUsed = used;
  function ringIds() {
    var mine = TVG.myChans(), key = mine.map(function (c) { return c.id; }).join();
    if (RING && RINGKEY === key) return RING;
    var u = load("tvg.chUse", {}), old = load("tvg.chRing", []), rank = {}, pos = {};
    mine.forEach(function (c, i) { var f = FIRST.indexOf(c.name); pos[c.id] = i; rank[c.id] = f >= 0 ? f : (LOGO.hasOwnProperty(c.name) ? 100 : 1000) + i; });
    var by = function (a, b) { return (u[b] || 0) - (u[a] || 0) || rank[a] - rank[b]; };
    var ids = mine.map(function (c) { return c.id; }).sort(by);
    var ring = old.filter(function (id) { return pos[id] != null; }).slice(0, RING_MAX);
    ids.forEach(function (id) {
      if (ring.indexOf(id) >= 0) return;
      if (ring.length < RING_MAX) { ring.push(id); return; }
      var low = ring.slice().sort(by)[RING_MAX - 1];
      if ((u[id] || 0) >= (u[low] || 0) + LEAD) ring[ring.indexOf(low)] = id;
    });
    ring.sort(function (a, b) { return pos[a] - pos[b]; }); // הסדר הקבוע של רשימת הערוצים
    RING = ring; RINGKEY = key; TVG.store("tvg.chRing", JSON.stringify(ring));
    return ring;
  }
  TVG.chRing = ringIds;

  // ---- גיאומטריה ----
  function pt(c, r, f) { var a = f * 2 * Math.PI - Math.PI / 2; return [c + r * Math.cos(a), c + r * Math.sin(a)]; }
  function s1(p) { return p[0].toFixed(1) + " " + p[1].toFixed(1); }
  // קטע טבעת מ-f עד g (0..1), עם רווח קבוע בפיקסלים בין שכנים
  function arc(c, R, r, f, g, gap) {
    var x = gap / (2 * Math.PI * R), y = gap / (2 * Math.PI * r); if (g - f <= 2 * x) return "";
    var l = g - f > 0.5 ? 1 : 0, y2 = Math.max(g - y, f + y);
    return "M" + s1(pt(c, R, f + x)) + "A" + R + " " + R + " 0 " + l + " 1 " + s1(pt(c, R, g - x)) + "L" + s1(pt(c, r, y2)) + "A" + r + " " + r + " 0 " + l + " 0 " + s1(pt(c, r, f + y)) + "Z";
  }
  // הלוגו הכי גדול (יחס k) שנכנס כולו בפלח מספר i מתוך N
  function fitLogo(k, r, R, f, N) {
    var a = f * 2 * Math.PI - Math.PI / 2, ux = Math.cos(a), uy = Math.sin(a), sn = Math.sin(Math.PI / N), cs = Math.cos(Math.PI / N), best = { w: 0, h: 0, x: 0, y: 0 };
    function ok(x, y, w) {
      for (var i = -1; i <= 1; i++) for (var j = -1; j <= 1; j++) {
        var X = x + i * w / 2, Y = y + j * w / k / 2, d = Math.sqrt(X * X + Y * Y), al = X * ux + Y * uy, pr = Math.abs(Y * ux - X * uy);
        if (d < r || d > R || (N > 2 && pr * cs - al * sn > -2.5)) return false;
      }
      return true;
    }
    for (var q = r + 6; q < R; q += 1.5) {
      var lo = 0, hi = 110;
      for (var t = 0; t < 9; t++) { var m = (lo + hi) / 2; if (ok(q * ux, q * uy, m)) lo = m; else hi = m; }
      if (lo > best.w) best = { w: lo, h: lo / k, x: q * ux, y: q * uy };
    }
    var z = Math.min(1, (R - r) * 0.6 / (best.h || 1)); best.w *= z; best.h *= z;
    return best;
  }

  // שם ערוץ בלי לוגו: מנסים שורה אחת, שתיים ושלוש, ובוחרים את החלוקה שבה הכתב הכי גדול. שם ארוך מדי מתקצר מהסוף, מילה אחר מילה
  var mc = null;
  function tw(t) { if (!mc) { mc = document.createElement("canvas").getContext("2d"); mc.font = "700 100px Heebo, Arial, sans-serif"; } return mc.measureText(t).width * 1.06; }
  function fitName(nm, r, R, f, N) {
    var w = nm.replace(/^ערוץ (?=\D)/, "").split(" ").filter(Boolean), cut = false, best;
    for (;;) {
      best = null; var n = w.length, tries = [[w.join(" ")]], a, b;
      for (a = 1; a < n; a++) { tries.push([w.slice(0, a).join(" "), w.slice(a).join(" ")]); for (b = a + 1; b < n; b++) tries.push([w.slice(0, a).join(" "), w.slice(a, b).join(" "), w.slice(b).join(" ")]); }
      tries.forEach(function (ln) {
        if (cut) { ln = ln.slice(); ln[ln.length - 1] += "…"; }
        var W = Math.max.apply(null, ln.map(tw)), g = fitLogo(W / (ln.length * 112), r, R, f, N), fs = Math.min(14, g.w / W * 100);
        if (!best || fs > best.f + 0.2) best = { ln: ln, f: fs, g: g };
      });
      if (best.f >= 9.5 || n < 2) return best;
      w.pop(); cut = true;
    }
  }

  // ---- עיגול השידורים ----
  var P = { S: 200, R: 88, r: 57 }, C = { S: 216, R: 106, r: 38, ids: [] };
  TVG.dialGeo = function () { return P; };
  function progSvg() {
    var S = P.S, c = S / 2, R = P.R = c - 12, r = P.r = R - Math.max(27, S * 0.17), ls = S < 200 ? 12 : 13.5, now = new Date();
    var s = '<svg id="dial" width="' + S + '" height="' + S + '" tabindex="0" role="slider" aria-label="שעה ביום" aria-valuemin="0" aria-valuemax="1439"><circle class="face" cx="' + c + '" cy="' + c + '" r="' + (r - 2) + '"></circle>';
    TVG.D.segs.forEach(function (q, i) { var d = arc(c, R, r, q.a / 1440, q.b / 1440, 1.1); if (d) s += '<path data-i="' + i + '" class="k-' + TVG.pgOf(q.p.title) + '" d="' + d + '"></path>'; });
    TVG.D.segs.forEach(function (q) { if (FAV.has(q.p.title) && q.b - q.a >= 25) { var m = pt(c, (R + r) / 2, (q.a + q.b) / 2880); s += '<text class="fs" x="' + m[0].toFixed(1) + '" y="' + (m[1] + 4.5).toFixed(1) + '">★</text>'; } });
    var wide = S >= 172; // עיגול קטן: בלי 06 ו-18, כדי שהשעה שבמרכז לא תיגע בהם
    (wide ? [0, 6, 12, 18] : [0, 12]).forEach(function (h) { var m = pt(c, r - ls + 1, h / 24); s += '<text x="' + m[0].toFixed(1) + '" y="' + (m[1] + ls * 0.35).toFixed(1) + '" font-size="' + ls + '" font-weight="700">' + p2(h) + "</text>"; });
    if (TVG.day === dstr(now)) s += '<circle class="nowdot" id="dNowDot" r="6"></circle>';
    var m1 = 2 * (wide ? r - ls * 1.75 : r - 6), m2 = Math.max(46, m1);
    return s + '<line class="hand" id="dHand"></line><circle class="knob" id="dKnob" r="8"></circle></svg>' +
      '<button type="button" class="dmid" id="dNow" data-dnow style="width:' + m2 + "px;height:" + m2 + 'px"><b id="dTime" style="font-size:' + Math.min(38, m1 / 3.05).toFixed(1) + 'px"></b><span id="dNowL"></span></button>';
  }
  // ---- עיגול הערוצים ----
  function chanSvg() {
    var S = C.S, c = S / 2, R = C.R = c - 2, r = C.r = R * 0.36, N = C.ids.length, m = 2 * r - 6;
    var s = '<svg id="chRing" width="' + S + '" height="' + S + '" aria-hidden="true">'; // לקוראי מסך: הרשימה שבכותרת עושה את אותו הדבר
    C.ids.forEach(function (id, i) {
      var ch = chOf(id), nm = ch ? ch.name : "", lg = TVG.chLogo(nm), g = fitLogo(lg ? lg[1] : 1.5, r + 3.5, R - 4, i / N, N);
      s += '<path class="cseg" d="' + arc(c, R, r, (i - 0.5) / N, (i + 0.5) / N, 1.2) + '"></path>';
      if (lg) s += '<image href="logos/' + lg[0] + '.png" x="' + (c + g.x - g.w / 2).toFixed(1) + '" y="' + (c + g.y - g.h / 2).toFixed(1) + '" width="' + g.w.toFixed(1) + '" height="' + g.h.toFixed(1) + '"></image>';
      else { // אין לוגו: השם, בכתב הכי גדול שנכנס כולו בפלח
        var x = fitName(nm, r + 3.5, R - 4, i / N, N), lh = x.f * 1.12;
        x.ln.forEach(function (t, k) { s += '<text style="font-size:' + x.f.toFixed(1) + 'px" x="' + (c + x.g.x).toFixed(1) + '" y="' + (c + x.g.y + x.f * 0.34 + (k - (x.ln.length - 1) / 2) * lh).toFixed(1) + '">' + esc(TVG.bidi(t)) + "</text>"; });
      }
    });
    return s + '<path id="chSelP"></path></svg><label class="dmid chmid" style="width:' + m + "px;height:" + m + 'px"><span id="chMidL"></span><span>עוד ⌄</span><select data-chsel aria-label="כל הערוצים">' + opts() + "</select></label>";
  }
  function opts() { return TVG.chans().map(function (c) { return '<option value="' + esc(c.id) + '"' + (c.id === TVG.chId ? " selected" : "") + ">" + esc(TVG.bidi(c.name)) + "</option>"; }).join(""); }
  function mark() { // הערוץ שנבחר: בכותרת, במרכז העיגול ובמסגרת סביב הפלח. בלי לבנות מחדש את העיגול שמתחת לאצבע (באייפון הגרירה נקטעת כשהאלמנט מוחלף)
    var ch = chOf(TVG.chId), nm = ch ? ch.name : "", e = $("#chRing");
    $("#hchN").textContent = TVG.bidi(nm);
    Array.prototype.forEach.call(document.querySelectorAll("[data-chsel]"), function (x) { x.value = TVG.chId; });
    if (!e) return;
    var N = C.ids.length, i = C.ids.indexOf(TVG.chId), lg = TVG.chLogo(nm), w = 2 * C.r * 0.74, h = 2 * C.r * 0.36;
    $("#chSelP").setAttribute("d", i < 0 ? "" : arc(C.S / 2, C.R - 0.5, C.r + 0.5, (i - 0.5) / N, (i + 0.5) / N, 1.2));
    if (lg) { w = Math.min(w, h * lg[1]); $("#chMidL").innerHTML = '<img src="logos/' + lg[0] + '.png" alt="' + esc(nm) + '" width="' + w.toFixed(1) + '" height="' + (w / lg[1]).toFixed(1) + '">'; }
    else $("#chMidL").innerHTML = "<b>" + esc(TVG.bidi(nm)) + "</b>";
  }

  // ---- פריסה: מודדים את הגובה הפנוי. קודם הכרטיס, ואז העיגולים ----
  function px(v) { return parseFloat(v) || 0; }
  function shown(e) { return e.offsetHeight > 0; }
  TVG.dayOne = function () { return window.innerHeight >= ONE_MIN; };
  TVG.dayLayout = function () {
    var m = $("#main"), rg = $("#rings"), cd = $("#dCard"), chips = $("#dChips"); if (!m || !rg || !cd) return;
    var one = document.body.classList.contains("one"), W = Math.min(m.clientWidth, 440), rest = 0, n = 0, room, two;
    $("#tnBtn").hidden = true; if (chips) chips.hidden = false;
    C.ids = ringIds(); two = C.ids.length >= 3;
    if (one) {
      var measure = function () {
        rest = 0; n = 0;
        Array.prototype.forEach.call(m.children, function (e) { if (!shown(e) && e !== rg && e !== cd) return; n++; if (e !== rg && e !== cd) rest += e.offsetHeight; });
        return m.clientHeight - px(getComputedStyle(m).paddingBottom) - rest - (n - 1) * GAP;
      };
      room = measure() - 300;
      if (room < 150) { $("#tnBtn").hidden = false; if (chips) chips.hidden = true; room = measure() - 262; } // מסך נמוך: 🌙 עובר לכותרת
    } else room = 240;
    if (two) { C.S = Math.round(Math.max(164, Math.min((W - GAP) * 0.54, room, 240))); P.S = Math.round(Math.max(148, Math.min(W - GAP - C.S, C.S))); }
    else P.S = Math.round(Math.max(164, Math.min(W * 0.68, room)));
    $("#rgC").innerHTML = two ? chanSvg() : ""; $("#rgC").hidden = !two;
    $("#rgP").innerHTML = progSvg();
    $("#hchS").innerHTML = opts(); mark(); KEY = "";
  };
  var rz = 0;
  function relayout() { rz = 0; if (!TVG.G || !document.body.classList.contains("tab-dial") || TVG.dragging || TVG.chDrag) return; document.body.classList.toggle("one", TVG.dayOne()); TVG.dayLayout(); if (TVG.D) TVG.updateDial(TVG.dialT()); }
  window.addEventListener("resize", function () { if (!rz) rz = setTimeout(relayout, 80); });
  try { if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { relayout(); }); } catch (e) {}

  // מעבר ערוץ מהעיגול: אותה שעה בערוץ אחר, בלי render מלא
  TVG.setChan = function (id) {
    if (id === TVG.chId || !chOf(id)) return;
    if (!TVG.chans().some(function (c) { return c.id === id; })) { TVG.gen = "all"; $("#hchS").innerHTML = opts(); } // סינון סוג מלשונית אחרת הסתיר אותו
    TVG.chId = id; TVG.dialData(); $("#rgP").innerHTML = progSvg(); mark(); KEY = "";
    TVG.updateDial(TVG.dialT());
  };
  TVG.chAt = function (e) { // הערוץ שמתחת לאצבע, או null מחוץ לעיגול
    var el = $("#chRing"); if (!el || !C.ids.length) return null;
    var b = el.getBoundingClientRect(), x = e.clientX - b.left - b.width / 2, y = e.clientY - b.top - b.height / 2, f = Math.atan2(x, -y) / (2 * Math.PI); if (f < 0) f += 1;
    return { id: C.ids[Math.round(f * C.ids.length) % C.ids.length], r: Math.sqrt(x * x + y * y) / (b.width / 2) };
  };

  // ---- מצב העיגול + הכרטיס. הכרטיס נבנה מחדש רק כשהתוכנית (או המצב שלה) מתחלפת, לא בכל תזוזה של האצבע ----
  var KEY = "";
  TVG.dayUpdate = function (T, idx) {
    var c = P.S / 2, now = new Date(), isToday = TVG.day === dstr(now), a = pt(c, P.r + 2, T / 1440), b = pt(c, P.R, T / 1440), h = $("#dHand"), k = $("#dKnob"), nd = $("#dNowDot"), at = isToday && TVG.scrub == null;
    h.setAttribute("x1", a[0].toFixed(1)); h.setAttribute("y1", a[1].toFixed(1)); h.setAttribute("x2", b[0].toFixed(1)); h.setAttribute("y2", b[1].toFixed(1));
    k.setAttribute("cx", b[0].toFixed(1)); k.setAttribute("cy", b[1].toFixed(1));
    if (nd) { var n = pt(c, P.R, (now - TVG.D.d0) / 86400000); nd.setAttribute("cx", n[0].toFixed(1)); nd.setAttribute("cy", n[1].toFixed(1)); }
    $("#dTime").textContent = p2(Math.floor(T / 60)) + ":" + p2(T % 60);
    $("#dNowL").textContent = at ? "עכשיו" : "לעכשיו"; $("#dNow").classList.toggle("at", at); $("#dNow").setAttribute("aria-label", at ? "השעה עכשיו" : "חזרה לעכשיו");
    card(idx, now);
  };
  function icBtn(html) { // כפתור הווידאו (video.js) כסמל בלבד: הטקסט עובר לתווית
    return html.replace('class="ghost vid"', 'class="ghost vid ic"').replace(/>(<i [^>]*><\/i>) ([^<]*)</, ' aria-label="$2">$1<');
  }
  function card(idx, now) {
    var cd = $("#dCard"), s = idx >= 0 ? TVG.D.segs[idx] : null, p = s && s.p, id = TVG.chId;
    var live = !!p && p.s <= now && now < p.e, past = !!p && p.e <= now, v = p ? TVG.remKey(id, p.s) : "";
    var key = [id, TVG.day, idx, p ? p.title : "", live, past, p && !!TVG.hasRem(v), p && FAV.has(p.title), cd.clientHeight, cd.clientWidth].join("|");
    if (key === KEY) return; KEY = key;
    cd.className = "card dcard pc k-" + (p ? TVG.kindOf(id, p.title) : "oth");
    var ch = chOf(id), nm = "<bdi>" + esc(TVG.bidi(ch ? ch.name : "")) + "</bdi>";
    if (!p) { cd.innerHTML = '<div class="dtx"><div class="dln"><span class="chn">' + nm + '</span></div><p class="none">אין נתוני שידור לשעה הזו.</p></div>'; return; }
    var a = TVG.by.get(id) || [], i = a.indexOf(p), next = i >= 0 ? a.slice(i + 1, i + 4) : [];
    var ttl = TVG.ttlHtml(p).replace(/: (.+)$/, ': <span class="tl2">$1</span>'); // שורה חדשה אחרי הנקודתיים, לא באמצע שם קבוצה
    var fav = FAV.has(p.title), up = !live && !past;
    cd.innerHTML = '<div class="dtx"><div class="dln"><span class="chn">' + nm + (live ? " · משודר עכשיו" : past ? " · שודר" : "") + '</span><span><bdi dir="ltr">' + hhmm(p.s) + "–" + hhmm(p.e) + "</bdi> · " + TVG.KIND[TVG.pgOf(p.title)] + "</span></div>" +
      '<h2 class="cur">' + ttl + "</h2>" + (p.desc ? '<p class="ds">' + esc(p.desc) + "</p>" : TVG.synText(p, id)) + '</div><div class="dnx"></div><div class="dac">' +
      (up ? TVG.remBtn(p, id, false) + '<button type="button" class="ghost star ic" data-fav="' + esc(p.title) + '" aria-pressed="' + fav + '" aria-label="' + (fav ? "במועדפים" : "הוספה למועדפים") + '">' + (fav ? "<i class='i i-starf'></i>" : "<i class='i i-star'></i>") + "</button>" : TVG.favBtn(p)) +
      '<button type="button" class="ghost shbtn ic" data-share="' + esc(v) + '" aria-label="שיתוף"><i class="i i-share"></i></button>' + icBtn(TVG.vidBtn ? TVG.vidBtn(p, id) : "") + "</div>";
    fit(cd, id, next);
  }
  var STEPS = [[26, 18], [25, 17], [23, 16.5], [21, 16], [19, 15], [18, 14.5], [16.5, 14]];
  function fit(cd, id, next) {
    var tx = cd.querySelector(".dtx"), nx = cd.querySelector(".dnx"), one = document.body.classList.contains("one"), ok = false, i;
    function rows(n) { nx.innerHTML = next.slice(0, n).map(function (z) { return '<button type="button" data-jump="' + esc(TVG.remKey(id, z.s)) + '"><b dir="ltr">' + hhmm(z.s) + "</b><span>" + TVG.ttlHtml(z) + "</span></button>"; }).join(""); nx.hidden = !nx.innerHTML; }
    function over() { return tx.scrollHeight > tx.clientHeight + 1; }
    function size(st) { cd.style.setProperty("--t", st[0] + "px"); cd.style.setProperty("--d", st[1] + "px"); }
    rows(one ? 1 : 3); if (!one) { size(STEPS[1]); return; }
    for (i = 0; i < STEPS.length && !ok; i++) { size(STEPS[i]); ok = !over(); }
    if (ok) { for (i = 3; i > 1; i--) { rows(i); if (!over()) return; } rows(1); return; }
    rows(0); for (i = 0; i < STEPS.length; i++) { size(STEPS[i]); if (!over()) return; } // בלי השורה הבאה יש מקום לכתב גדול יותר
    var d = tx.querySelector(".ds"); if (!d) return; // מסך קטן ותקציר ארוך במיוחד: שורות שלמות ואז "עוד…", שפותח אותו לגלילה בתוך הכרטיס
    d.classList.add("clamp"); d.insertAdjacentHTML("afterend", '<button type="button" class="moreb" data-more>עוד…</button>');
    for (i = 8; i > 1; i--) { d.style.webkitLineClamp = i; if (!over()) return; }
  }

  // ---- 🌙 חלון "הערב שלך": מה שהיה מעל ומתחת לשעון (הערב שלך, הקבוצה שלי, מתחיל בקרוב) ----
  function winHtml() {
    var now = new Date(), h = TVG.tonightHtml(now), tm = TVG.teamHtml ? TVG.teamHtml(now) : "";
    return (h || '<h2>' + TVG.tonightTtl(now) + '</h2><p class="none">אין הערב שידורים מהמועדפים שלך.</p>') + tm + TVG.soonHtml(now) + '<button type="button" class="ghost" data-favclose>סגירה</button>';
  }
  TVG.openTonight = function (team) {
    if (!TVG.G) return;
    $("#tnwBody").innerHTML = winHtml(); $("#tnw").hidden = false; $("#scrim2").hidden = false; $("#tnw").scrollTop = 0;
    var t = team && $("#tnwBody .team"); if (t) t.scrollIntoView({ block: "start" });
  };
  TVG.tonightRefresh = function () { if (!$("#tnw").hidden) $("#tnwBody").innerHTML = winHtml(); };
  TVG.dayChips = function (now) {
    var n = TVG.by ? TVG.tonightList(now).length : 0, t = TVG.TEAMS || [], one = t.length === 1;
    return '<div class="dchips" id="dChips"><button type="button" class="ghost" data-tnopen>' + TVG.tonightTtl(now) + (n ? " · " + n : "") + '</button><button type="button" class="ghost" ' + (t.length ? "data-tnopen=\"team\"" : "data-teamedit") + "><span><i class='i i-ball'></i> " + (one ? "<bdi>" + esc(TVG.bidi(t[0].n)) + "</bdi>" : t.length ? "הקבוצות שלי" : "הקבוצה שלי") + "</span></button></div>";
  };
})(window.TVG);
