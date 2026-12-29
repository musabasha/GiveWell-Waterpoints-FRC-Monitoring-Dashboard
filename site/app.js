/* Daily FRC Monitoring dashboard: reads data/frc.json (rebuilt from KoboToolbox by GitHub Actions). */
(function () {
  "use strict";
  var CHECK_EVERY_MS = 5 * 60 * 1000; // look for new data every 5 minutes while the page is open
  var STALE_AFTER_MIN = 45;           // the data file is normally rebuilt every ~15 minutes

  // if anything ever fails, say so instead of staying on "Loading data…"
  window.addEventListener("error", function () {
    var b = document.getElementById("error-banner");
    if (b) { b.textContent = "The dashboard hit a problem. Please reload the page (Ctrl + F5, or Cmd + Shift + R on a Mac)."; b.hidden = false; }
  });

  var state = { data: null, from: null, to: null, lga: "All", status: "All" };
  var MAX_ROWS = 300; // longest submissions table shown
  var $ = function (id) { return document.getElementById(id); };

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = String(text);
    return e;
  }
  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }
  function pct(a, b) { return b ? Math.round((a / b) * 100) : null; }
  function fmtPct(v) { return v === null ? "–" : v + "%"; }

  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  function parseDay(s) { var p = s.split("-"); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])); }
  function dayStr(d) { return d.toISOString().slice(0, 10); }
  function addDays(s, n) { var d = parseDay(s); d.setUTCDate(d.getUTCDate() + n); return dayStr(d); }
  function niceDay(s) { var d = parseDay(s); return d.getUTCDate() + " " + MONTHS[d.getUTCMonth()] + " " + d.getUTCFullYear(); }
  function shortDay(s) { var d = parseDay(s); return DAYS[d.getUTCDay()] + " " + d.getUTCDate(); }

  function statusOf(frc, t) {
    if (frc === null || frc === undefined) return "No reading";
    if (frc < t.min) return "Under";
    if (frc > t.max) return "Over";
    return "In range";
  }
  var NAMES = { "In range": "Acceptable", Under: "Inadequate", Over: "High", "No reading": "No reading" };
  function today() { return state.data.generated_at.slice(0, 10); }
  function firstDay() { return addDays(today(), -((state.data.history_days || 30) - 1)); }
  function clampRange() {
    var lo = firstDay(), hi = today();
    if (!state.from || state.from < lo) state.from = lo;
    if (!state.to || state.to > hi) state.to = hi;
    if (state.from > hi) state.from = hi;
    if (state.to < lo) state.to = lo;
    if (state.from > state.to) { var x = state.from; state.from = state.to; state.to = x; }
  }
  function daysBetween(a, b) { return Math.round((parseDay(b) - parseDay(a)) / 86400000) + 1; }
  function rangeText(a, b) {
    if (a === b) return niceDay(a);
    var da = parseDay(a), db = parseDay(b);
    var left = da.getUTCDate() + " " + MONTHS[da.getUTCMonth()] + (da.getUTCFullYear() !== db.getUTCFullYear() ? " " + da.getUTCFullYear() : "");
    return left + " – " + niceDay(b);
  }

  // ------------------------------------------------------------ loading
  var lastCheck = 0;  // when the page last asked for the data file
  function load(manual) {
    lastCheck = Date.now();
    var btn = $("refresh");
    if (manual) { btn.disabled = true; btn.textContent = "Checking…"; }
    fetch("data/frc.json?t=" + Date.now(), { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (data) {
        state.data = data;
        if (!state.from || !state.to) { state.from = state.to = today(); }
        clampRange();
        $("error-banner").hidden = true;
        render();
      })
      .catch(function (err) {
        var b = $("error-banner");
        b.textContent = "Could not load the latest data (" + err.message + "). Showing the last data loaded; trying again in 5 minutes.";
        b.hidden = false;
      })
      .finally(function () { btn.disabled = false; btn.textContent = "Refresh"; });
  }

  // ------------------------------------------------------------ rendering
  function render() {
    var d = state.data, t = d.target, recs = d.records || [];
    var has = d.has || { ward: true, chlorinator: true, stock: true, action: true };
    $("th-lga").textContent = has.ward ? "LGA · Ward" : "LGA";
    function placeCell(lga, ward) {  // LGA with the ward underneath, to save a column
      var c = el("td", "place"); c.appendChild(el("span", null, lga));
      if (has.ward && ward) c.appendChild(el("small", null, ward));
      return c;
    }
    $("th-chl").hidden = $("kpi-faults").hidden = $("sec-faults").hidden = !has.chlorinator;
    $("th-stock").hidden = $("kpi-stock").hidden = $("sec-stock").hidden = !has.stock;
    $("th-action").hidden = !has.action;
    $("alerts").hidden = !has.chlorinator && !has.stock;
    document.title = d.title + " Dashboard";
    $("title").textContent = d.title;
    $("org").textContent = d.organisation || "";
    $("sample-banner").hidden = !d.sample;
    $("target-text").textContent = t.min.toFixed(1) + "–" + t.max.toFixed(1) + " mg/L";
    $("k-compliance-note").textContent = "of readings at " + t.min.toFixed(1) + "–" + t.max.toFixed(1) + " mg/L";

    // sync status
    var gen = new Date(d.generated_at), ageMin = (Date.now() - gen.getTime()) / 60000;
    var hhmm = d.generated_at.slice(11, 16);
    $("sync-dot").className = "dot " + (ageMin < STALE_AFTER_MIN ? "live" : "stale");
    $("sync-text").textContent = (d.sample ? "Sample data · built " : "Updated from KoboToolbox ") + hhmm + ", " + niceDay(d.generated_at.slice(0, 10));

    // date range
    clampRange();
    var single = state.from === state.to, nDays = daysBetween(state.from, state.to);
    [["date-from", state.from], ["date-to", state.to]].forEach(function (p) {
      var inp = $(p[0]); inp.min = firstDay(); inp.max = today(); inp.value = p[1];
    });
    var T = today(), H = d.history_days || 30;
    var presets = [
      ["Today", T, T], ["Yesterday", addDays(T, -1), addDays(T, -1)],
      ["Last 7 days", addDays(T, -6), T], ["Last 30 days", addDays(T, -29), T], ["All " + H + " days", firstDay(), T]
    ];
    var cur = presets.filter(function (p) { return p[1] === state.from && p[2] === state.to; })[0];
    pills($("date-presets"), presets, cur, function (p) { return p[0]; },
      function (p) { state.from = p[1]; state.to = p[2]; render(); });
    $("day-heading").textContent = single && state.to === T ? "Today’s chlorination status"
      : "Chlorination status, " + rangeText(state.from, state.to) + (single ? "" : " (" + nDays + " days)");
    var periodWord = single ? "on this date" : "in this period";

    // LGA list from the waterpoint list and the data
    var lgas = {};
    (d.waterpoints || []).forEach(function (w) { lgas[w.lga] = true; });
    recs.forEach(function (r) { lgas[r.lga] = true; });
    var lgaList = Object.keys(lgas).sort(function (a, b) { return a.localeCompare(b, undefined, { numeric: true }); });
    if (state.lga !== "All" && !lgas[state.lga]) state.lga = "All";
    var ls = $("lga-select");
    clear(ls);
    ["All"].concat(lgaList).forEach(function (v) {
      var o = el("option", null, v === "All" ? "All LGAs" : v);
      o.value = v;
      if (v === state.lga) o.selected = true;
      ls.appendChild(o);
    });
    pills($("status-pills"), ["All", "In range", "Under", "Over"], state.status,
      function (v) { return v === "All" ? "All readings" : NAMES[v] + (v === "Under" ? " (< " + t.min + ")" : v === "Over" ? " (> " + t.max + ")" : ""); },
      function (v) { state.status = v; render(); });

    var inLga = function (x) { return state.lga === "All" || x.lga === state.lga; };
    var inDates = function (r) { return r.date >= state.from && r.date <= state.to; };
    var day = recs.filter(function (r) { return inDates(r) && inLga(r); });
    var expected = (d.waterpoints || []).filter(inLga);
    var key = function (x) { return x.lga + "|" + x.waterpoint; };
    var reported = {};
    day.forEach(function (r) { reported[key(r)] = true; });
    var missing = expected.filter(function (w) { return !reported[key(w)]; });
    var withVal = day.filter(function (r) { return r.frc !== null; });
    var count = function (s) { return withVal.filter(function (r) { return statusOf(r.frc, t) === s; }).length; };

    $("k-reported").textContent = expected.length ? Object.keys(reported).length + " / " + expected.length : Object.keys(reported).length;
    var added = expected.filter(function (w) { return w.new; }).length;
    $("k-missing").textContent = expected.length ? missing.length + " not reported " + periodWord + (added ? " · " + added + " new" : "") : "water points with a reading";
    $("k-compliance").textContent = fmtPct(pct(count("In range"), withVal.length));
    $("k-under").textContent = count("Under");
    $("k-under-note").textContent = "below " + t.min.toFixed(1) + " mg/L · increase dosing";
    $("k-over").textContent = count("Over");
    $("k-over-note").textContent = "above " + t.max.toFixed(1) + " mg/L · reduce dosing";
    $("k-faults").textContent = day.filter(function (r) { return r.fault; }).length;
    $("k-stock").textContent = day.filter(function (r) { return r.stock_low; }).length;

    // reporting by LGA: share of the LGA's water points with a reading on the selected date
    // (for a date range: the average share reporting per day)
    $("lga-sub").textContent = single ? "Water points with a reading on " + niceDay(state.to) + " ÷ water points in the LGA"
      : "Average share of water points reporting each day, " + rangeText(state.from, state.to);
    var bars = $("lga-bars");
    clear(bars);
    lgaList.forEach(function (l) {
      var wps = (d.waterpoints || []).filter(function (w) { return w.lga === l; });
      var listed = {};
      wps.forEach(function (w) { listed[w.waterpoint] = true; });
      var perDay = {};  // date -> water points of this LGA reporting that day
      recs.forEach(function (r) {
        if (inDates(r) && r.lga === l && listed[r.waterpoint]) { (perDay[r.date] = perDay[r.date] || {})[r.waterpoint] = true; }
      });
      var sumDays = 0;
      for (var dd2 in perDay) sumDays += Object.keys(perDay[dd2]).length;
      var avgN = nDays ? sumDays / nDays : 0;
      var n = Math.round(avgN);
      var p = wps.length ? Math.round(avgN / wps.length * 100) : null;
      var row = el("div", "bar-row");
      row.title = l + ": " + (single ? n + " of " + wps.length + " water points reported" : "on average " + avgN.toFixed(1) + " of " + wps.length + " water points reported per day") + " (" + fmtPct(p) + ")";
      row.appendChild(el("b", null, l));
      var track = el("div", "track"), fill = el("div", "fill");
      fill.style.width = (p || 0) + "%";
      fill.style.background = p === null ? "#E8F0F2" : p >= 80 ? "#127A8A" : p >= 60 ? "#E8A33D" : "#B4472E";
      track.appendChild(fill);
      row.appendChild(track);
      var val = el("span", "bar-val");
      val.appendChild(el("b", null, fmtPct(p)));
      val.appendChild(el("small", null, (single ? "" : "avg ") + n + "/" + wps.length));
      row.appendChild(val);
      if (state.lga !== "All" && l !== state.lga) row.style.opacity = ".45";
      bars.appendChild(row);
    });
    if (!lgaList.length) bars.appendChild(el("p", "empty", "No data yet."));

    // donut: how the readings in the selected dates and LGA split across the FRC bands
    var noVal = day.length - withVal.length;
    var parts = [
      { k: "In range", label: "Acceptable " + t.min.toFixed(1) + "–" + t.max.toFixed(1), color: "#34A36B", n: count("In range") },
      { k: "Over", label: "High > " + t.max.toFixed(1), color: "#E0A100", n: count("Over") },
      { k: "Under", label: "Inadequate < " + t.min.toFixed(1), color: "#9B2C22", n: count("Under") },
      { k: "None", label: "No FRC value", color: "#B8C4C8", n: noVal }
    ].filter(function (p3) { return p3.n > 0 || p3.k !== "None"; });
    var tot = parts.reduce(function (a3, p3) { return a3 + p3.n; }, 0);
    $("donut-sub").textContent = "· " + (single ? niceDay(state.to) : rangeText(state.from, state.to)) + (state.lga === "All" ? "" : " · " + state.lga);
    drawDonut($("donut"), parts, tot);
    var dl = $("donut-legend");
    clear(dl);
    parts.forEach(function (p3) {
      var li = el("li"), sw = el("i");
      sw.style.background = p3.color;
      li.appendChild(sw);
      li.appendChild(el("span", null, p3.label));
      li.appendChild(el("b", null, p3.n + " · " + (tot ? Math.round(p3.n / tot * 100) : 0) + "%"));
      dl.appendChild(li);
    });

    // daily trend: the selected days, or the 7 days up to a single selected date
    $("trend-scope").textContent = state.lga === "All" ? "All LGAs" : state.lga;
    var tStart = single ? addDays(state.to, -6) : state.from, tDays = single ? 7 : nDays;
    $("trend-h").textContent = single ? "Acceptable FRC, last 7 days" : "Acceptable FRC by day";
    var tr = $("trend");
    clear(tr);
    tr.style.gridTemplateColumns = "repeat(" + tDays + ", minmax(0, 1fr))";
    tr.style.gap = tDays > 14 ? "3px" : "8px";
    tr.className = "trend" + (tDays > 14 ? " dense" : "");
    var every = tDays > 31 ? 7 : tDays > 14 ? 3 : 1;
    for (var k = tDays - 1; k >= 0; k--) {
      var dd = addDays(tStart, tDays - 1 - k);
      var rs2 = recs.filter(function (r) { return r.date === dd && inLga(r) && r.frc !== null; });
      var p2 = pct(rs2.filter(function (r) { return statusOf(r.frc, t) === "In range"; }).length, rs2.length);
      var col = el("div", "tcol" + (k === 0 ? " current" : ""));
      col.title = niceDay(dd) + ": " + fmtPct(p2) + " acceptable (" + rs2.length + " readings)";
      col.appendChild(el("span", "tv", fmtPct(p2)));
      var bw = el("div", "tbw"), b2 = el("div", "tb");
      b2.style.height = (p2 || 0) + "%";
      bw.appendChild(b2);
      col.appendChild(bw);
      col.appendChild(el("span", "td", (tDays - 1 - k) % every && k ? "\u00a0" : k === 0 && dd === today() ? "Today" : shortDay(dd)));
      tr.appendChild(col);
    }

    // submissions table
    var rows = day.filter(function (r) { return state.status === "All" || statusOf(r.frc, t) === state.status; });
    var tb = $("rows");
    clear(tb);
    rows.slice(0, MAX_ROWS).forEach(function (r) {
      var s = statusOf(r.frc, t);
      var tr2 = el("tr");
      tr2.appendChild(el("td", "muted", shortDay(r.date)));
      tr2.appendChild(el("td", "muted", r.time));
      tr2.appendChild(el("td", "wrapname", r.waterpoint)).style.fontWeight = "600";
      tr2.appendChild(placeCell(r.lga, r.ward));
      tr2.appendChild(el("td", "num", r.frc === null ? "–" : r.frc.toFixed(2)));
      var c = el("td"); c.appendChild(el("span", "chip " + ({ "In range": "ok", Under: "under", Over: "over" }[s] || "none"), NAMES[s] || s)); tr2.appendChild(c);
      if (has.chlorinator) tr2.appendChild(el("td", r.fault ? "bad" : "good", r.chlorinator || "–"));
      if (has.stock) tr2.appendChild(el("td", r.stock_low ? "warn" : null, r.stock || "–"));
      if (has.action) tr2.appendChild(el("td", null, r.action || "–"));
      tb.appendChild(tr2);
    });
    $("no-rows").hidden = rows.length > 0;
    $("row-count").textContent = rows.length + " reading" + (rows.length === 1 ? "" : "s") + " · " + rangeText(state.from, state.to) + " · newest first";
    $("rows-capped").hidden = rows.length <= MAX_ROWS;
    $("rows-capped").textContent = "Showing the newest " + MAX_ROWS + " of " + rows.length + " readings. Narrow the dates or LGA to see others.";

    // alert lists
    // 5-day traffic light grid: latest reading per water point per day, up to the end of the selected dates
    var fdDays = [];
    for (var q = 4; q >= 0; q--) fdDays.push(addDays(state.to, -q));
    $("fd-sub").textContent = rangeText(fdDays[0], fdDays[4]) + (state.lga === "All" ? " · All LGAs" : " · " + state.lga)
      + " · latest reading each day";
    var leg = $("fd-legend");
    clear(leg);
    [["ok", "Acceptable " + t.min.toFixed(1) + "–" + t.max.toFixed(1)], ["under", "Inadequate < " + t.min.toFixed(1)],
     ["over", "High > " + t.max.toFixed(1)], ["none", "Not reported"]].forEach(function (k) {
      var it = el("span"); it.appendChild(el("i", "tl " + k[0])); it.appendChild(document.createTextNode(k[1])); leg.appendChild(it);
    });
    var head = $("fd-head");
    clear(head);
    head.appendChild(el("th", null, "Settlement / water point"));
    fdDays.forEach(function (dd) { head.appendChild(el("th", "day", dd === today() ? "Today" : shortDay(dd) + " " + MONTHS[parseDay(dd).getUTCMonth()])); });
    var dh = el("th", "day", "Reported"); dh.title = "Days with a reading, out of 5"; head.appendChild(dh);
    var cell = {};  // "lga|wp|date" -> { r: latest reading, n: readings that day }
    recs.forEach(function (r) {
      if (r.date < fdDays[0] || r.date > fdDays[4] || !inLga(r)) return;
      var ck = key(r) + "|" + r.date;
      if (!cell[ck]) cell[ck] = { r: r, n: 0 };  // records are newest first
      cell[ck].n++;
    });
    var fdList = expected.slice().sort(function (a, b) { return a.lga.localeCompare(b.lga) || a.waterpoint.localeCompare(b.waterpoint); });
    var fb = $("fd-rows"), lastLga = null;
    clear(fb);
    fdList.forEach(function (w) {
      if (state.lga === "All" && w.lga !== lastLga) {
        var g = el("tr", "grp"), gc = el("td", null, w.lga); gc.colSpan = 7; g.appendChild(gc); fb.appendChild(g); lastLga = w.lga;
      }
      var row = el("tr"), nm = el("td", "wrapname"), got = 0;
      nm.appendChild(el("b", null, w.waterpoint));
      if (w.new) nm.appendChild(el("span", "tag-new", "New"));
      row.appendChild(nm);
      fdDays.forEach(function (dd) {
        var c = cell[key(w) + "|" + dd], td = el("td", "day"), st, txt;
        if (c) { got++; st = statusOf(c.r.frc, t); txt = c.r.frc === null ? "–" : c.r.frc.toFixed(2); }
        var cls = c ? ({ "In range": "ok", Under: "under", Over: "over" }[st] || "none") : "none";
        var pill = el("span", "tl " + cls, c ? txt : "–");
        pill.title = w.waterpoint + " · " + niceDay(dd) + ": " + (c ? txt + " mg/L, " + (NAMES[st] || st) + (c.n > 1 ? " (latest of " + c.n + " readings)" : "") : "not reported");
        td.appendChild(pill);
        row.appendChild(td);
      });
      row.appendChild(el("td", "fd-count" + (got <= 2 ? " bad" : ""), got + " / 5"));
      fb.appendChild(row);
    });

    // water points on the list with no reading in the selected dates
    var nr = missing.map(function (w) {  // last report comes from the full KoboCollect history
      var last = w.last_date ? { date: w.last_date, frc: w.last_frc, ward: w.ward } : null;
      return { w: w, last: last, gap: last ? daysBetween(last.date, today()) - 1 : null };
    }).sort(function (a, b) {
      var ga = a.gap === null ? 1e9 : a.gap, gb = b.gap === null ? 1e9 : b.gap;
      return gb - ga || a.w.lga.localeCompare(b.w.lga) || a.w.waterpoint.localeCompare(b.w.waterpoint);
    });
    $("nr-sub").textContent = "Settlements (Waterpoints) with installed CTI"
      + " but no reading " + (single ? "on " + niceDay(state.to) : "from " + rangeText(state.from, state.to))
      + (state.lga === "All" ? "" : " · " + state.lga) + " · Supervisor to follow up";
    $("nr-count").textContent = nr.length + " of " + expected.length;
    $("nr-count").className = "nr-count" + (nr.length ? "" : " zero");
    var nb = $("nr-rows");
    clear(nb);
    nr.forEach(function (x) {
      var row = el("tr"), name = el("td", "wrapname");
      name.appendChild(el("b", null, x.w.waterpoint + (x.w.name ? " · " + x.w.name : "")));
      if (x.w.new) name.appendChild(el("span", "tag-new", "New"));
      row.appendChild(name);
      row.appendChild(placeCell(x.w.lga, x.w.ward || (x.last && x.last.ward)));
      row.appendChild(el("td", x.last ? null : "muted", x.last ? niceDay(x.last.date) : "Never"));
      var lf = x.last && x.last.frc !== null && x.last.frc !== undefined ? x.last.frc : null;
      var fc = el("td", "num"), chip = el("span", "chip " + ({ "In range": "ok", Under: "under", Over: "over" }[statusOf(lf, t)] || "none"), lf === null ? "–" : lf.toFixed(2));
      fc.appendChild(chip);
      row.appendChild(fc);
      row.appendChild(el("td", "days" + (x.gap === null || x.gap >= 3 ? " long" : ""), x.gap === null ? "–" : x.gap === 0 ? "Today" : x.gap === 1 ? "1 day" : x.gap + " days"));
      nb.appendChild(row);
    });
    $("nr-none").hidden = nr.length > 0;
    labelCells("nr-rows");
    labelCells("rows");
    collapse("nr-rows", "nr-more", 5, "nr");
    collapse("rows", "rows-more", 8, "rows");
    list($("faults"), day.filter(function (r) { return r.fault; }), function (r) { return [r.waterpoint + " · " + r.lga, "Reported " + r.time]; }, "item fault", "No faults reported.");
    list($("lowstock"), day.filter(function (r) { return r.stock_low; }), function (r) { return [r.waterpoint + " · " + r.lga, r.stock || "Low"]; }, "item stock", "No restock requests.");

    $("footer").textContent = d.title + " · " + (d.organisation || "") + (d.sample ? " · Sample data for preview" : "");
  }

  var SVGNS = "http://www.w3.org/2000/svg";
  function svgEl(tag, attrs) { var n = document.createElementNS(SVGNS, tag); for (var k in attrs) n.setAttribute(k, attrs[k]); return n; }
  function drawDonut(svg, parts, tot) {
    while (svg.childNodes.length > 1) svg.removeChild(svg.lastChild);  // keep <title>
    var cx = 60, cy = 60, R = 56, r = 36, a0 = -Math.PI / 2;
    function pt(rad, a) { return (cx + rad * Math.cos(a)).toFixed(2) + " " + (cy + rad * Math.sin(a)).toFixed(2); }
    if (!tot) {
      svg.appendChild(svgEl("circle", { cx: cx, cy: cy, r: (R + r) / 2, fill: "none", stroke: "#E6ECEE", "stroke-width": R - r }));
    }
    parts.forEach(function (p) {
      if (!p.n) return;
      var frac = p.n / tot, a1 = a0 + frac * Math.PI * 2, d;
      if (frac >= 0.9999) {  // a full ring is drawn as two halves
        var am = a0 + Math.PI;
        d = "M " + pt(R, a0) + " A " + R + " " + R + " 0 1 1 " + pt(R, am) + " A " + R + " " + R + " 0 1 1 " + pt(R, a0)
          + " M " + pt(r, a0) + " A " + r + " " + r + " 0 1 0 " + pt(r, am) + " A " + r + " " + r + " 0 1 0 " + pt(r, a0) + " Z";
      } else {
        var big = a1 - a0 > Math.PI ? 1 : 0;
        d = "M " + pt(R, a0) + " A " + R + " " + R + " 0 " + big + " 1 " + pt(R, a1) + " L " + pt(r, a1)
          + " A " + r + " " + r + " 0 " + big + " 0 " + pt(r, a0) + " Z";
      }
      var path = svgEl("path", { d: d, fill: p.color, "fill-rule": "evenodd" });
      var tt = svgEl("title", {}); tt.textContent = p.label + " mg/L: " + p.n + " readings (" + Math.round(frac * 100) + "%)";
      path.appendChild(tt);
      svg.appendChild(path);
      a0 = a1;
    });
    var ok = parts.filter(function (p) { return p.k === "In range"; })[0];
    var big2 = svgEl("text", { x: cx, y: cy + 2, "text-anchor": "middle", "font-size": "20", "font-weight": "700", fill: "#0B3C49" });
    big2.textContent = tot ? Math.round((ok ? ok.n : 0) / tot * 100) + "%" : "–";
    var sm = svgEl("text", { x: cx, y: cy + 16, "text-anchor": "middle", "font-size": "9", fill: "#4A6670" });
    sm.textContent = tot ? "acceptable" : "no readings";
    svg.appendChild(big2); svg.appendChild(sm);
  }

  // on phones, long lists show their first few cards with a "Show all" button
  var PHONE = window.matchMedia ? window.matchMedia("(max-width: 640px)") : { matches: false };
  var expanded = {};
  function collapse(tbodyId, btnId, limit, k) {
    var tb = $(tbodyId), btn = $(btnId); if (!tb || !btn) return;
    var rows = tb.rows, n = rows.length, cut = PHONE.matches && !expanded[k] && n > limit;
    [].forEach.call(rows, function (tr, i) { tr.classList.toggle("collapsed", cut && i >= limit); });
    btn.hidden = !(PHONE.matches && n > limit);
    btn.textContent = expanded[k] ? "Show fewer" : "Show all " + n;
    btn.onclick = function () { expanded[k] = !expanded[k]; collapse(tbodyId, btnId, limit, k); };
  }
  if (PHONE.addEventListener) PHONE.addEventListener("change", function () { if (state.data) render(); });

  // give each cell its column name, so phones can show table rows as labelled cards
  function labelCells(tbodyId) {
    var tb = $(tbodyId); if (!tb) return;
    var heads = [].filter.call(tb.parentNode.querySelectorAll("thead th"), function (th) { return !th.hidden; })
      .map(function (th) { return th.textContent; });
    [].forEach.call(tb.rows, function (tr) {
      if (tr.cells.length !== heads.length) return;
      [].forEach.call(tr.cells, function (td, i) { td.setAttribute("data-label", heads[i]); });
    });
  }

  function pills(box, values, current, labelOf, onPick) {
    clear(box);
    values.forEach(function (v) {
      var b = el("button", "pill", labelOf(v));
      b.type = "button";
      b.setAttribute("aria-pressed", String(v === current));
      b.addEventListener("click", function () { onPick(v); });
      box.appendChild(b);
    });
  }

  function list(box, items, textOf, cls, emptyText) {
    clear(box);
    if (!items.length) { box.appendChild(el("p", "none-left", emptyText)); return; }
    items.forEach(function (it) {
      var p = textOf(it), row = el("div", cls);
      row.appendChild(el("b", null, p[0]));
      row.appendChild(el("span", null, p[1]));
      box.appendChild(row);
    });
  }

  // ------------------------------------------------------------ events
  function on(id, type, fn) { var n = $(id); if (n) n.addEventListener(type, fn); }  // a missing element never stops the page
  on("date-from", "change", function (e) { if (e.target.value) { state.from = e.target.value; render(); } });
  on("date-to", "change", function (e) { if (e.target.value) { state.to = e.target.value; render(); } });
  on("lga-select", "change", function (e) { state.lga = e.target.value; render(); });
  on("refresh", "click", function () { load(true); });

  load(false);
  setInterval(function () { load(false); }, CHECK_EVERY_MS);

  // browsers pause timers in background tabs and while the computer sleeps, so check again
  // as soon as the page is looked at (tab shown, window focused, page restored or reconnected)
  function checkIfStale() {
    if (document.visibilityState === "hidden") return;
    if (Date.now() - lastCheck > 30 * 1000) load(false);
  }
  document.addEventListener("visibilitychange", checkIfStale);
  window.addEventListener("focus", checkIfStale);
  window.addEventListener("online", checkIfStale);
  window.addEventListener("pageshow", function (e) { if (e.persisted) checkIfStale(); });
})();
