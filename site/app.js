/* Daily FRC Monitoring dashboard: reads data/frc.json (rebuilt from KoboToolbox by GitHub Actions). */
(function () {
  "use strict";
  var CHECK_EVERY_MS = 5 * 60 * 1000; // look for new data every 5 minutes while the page is open
  var STALE_AFTER_MIN = 45;           // the data file is normally rebuilt every ~15 minutes

  var state = { data: null, date: null, lga: "All", status: "All" };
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

  // ------------------------------------------------------------ loading
  function load(manual) {
    var btn = $("refresh");
    if (manual) { btn.disabled = true; btn.textContent = "Checking…"; }
    fetch("data/frc.json?t=" + Date.now(), { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (data) {
        state.data = data;
        if (!state.date || state.date > today() || state.date < addDays(today(), -(data.history_days || 30) + 1)) state.date = today();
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
    $("th-ward").hidden = !has.ward;
    $("th-chl").hidden = $("kpi-faults").hidden = $("sec-faults").hidden = !has.chlorinator;
    $("th-stock").hidden = $("kpi-stock").hidden = $("sec-stock").hidden = !has.stock;
    $("th-action").hidden = !has.action;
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

    // date select
    var sel = $("date-select");
    clear(sel);
    for (var i = 0; i < (d.history_days || 30); i++) {
      var ds = addDays(today(), -i);
      var o = el("option", null, i === 0 ? "Today, " + niceDay(ds) : i === 1 ? "Yesterday, " + niceDay(ds) : niceDay(ds));
      o.value = ds;
      if (ds === state.date) o.selected = true;
      sel.appendChild(o);
    }
    $("day-heading").textContent = state.date === today() ? "Today’s chlorination status" : "Chlorination status, " + niceDay(state.date);

    // LGA list from the waterpoint list and the data
    var lgas = {};
    (d.waterpoints || []).forEach(function (w) { lgas[w.lga] = true; });
    recs.forEach(function (r) { lgas[r.lga] = true; });
    var lgaList = Object.keys(lgas).sort(function (a, b) { return a.localeCompare(b, undefined, { numeric: true }); });
    if (state.lga !== "All" && !lgas[state.lga]) state.lga = "All";
    pills($("lga-pills"), ["All"].concat(lgaList), state.lga, function (v) { return v === "All" ? "All LGAs" : v; }, function (v) { state.lga = v; render(); });
    pills($("status-pills"), ["All", "In range", "Under", "Over"], state.status,
      function (v) { return v === "All" ? "All readings" : NAMES[v] + (v === "Under" ? " (< " + t.min + ")" : v === "Over" ? " (> " + t.max + ")" : ""); },
      function (v) { state.status = v; render(); });

    var inLga = function (x) { return state.lga === "All" || x.lga === state.lga; };
    var day = recs.filter(function (r) { return r.date === state.date && inLga(r); });
    var expected = (d.waterpoints || []).filter(inLga);
    var key = function (x) { return x.lga + "|" + x.waterpoint; };
    var reported = {};
    day.forEach(function (r) { reported[key(r)] = true; });
    var missing = expected.filter(function (w) { return !reported[key(w)]; });
    var withVal = day.filter(function (r) { return r.frc !== null; });
    var count = function (s) { return withVal.filter(function (r) { return statusOf(r.frc, t) === s; }).length; };

    $("k-reported").textContent = expected.length ? Object.keys(reported).length + " / " + expected.length : Object.keys(reported).length;
    var added = expected.filter(function (w) { return w.added; }).length;
    $("k-missing").textContent = expected.length ? missing.length + " not reported on this date" + (added ? " · " + added + " new" : "") : "water points with a reading";
    $("k-compliance").textContent = fmtPct(pct(count("In range"), withVal.length));
    $("k-under").textContent = count("Under");
    $("k-under-note").textContent = "below " + t.min.toFixed(1) + " mg/L · increase dosing";
    $("k-over").textContent = count("Over");
    $("k-over-note").textContent = "above " + t.max.toFixed(1) + " mg/L · reduce dosing";
    $("k-faults").textContent = day.filter(function (r) { return r.fault; }).length;
    $("k-stock").textContent = day.filter(function (r) { return r.stock_low; }).length;

    // compliance by LGA (selected date)
    var bars = $("lga-bars");
    clear(bars);
    lgaList.forEach(function (l) {
      var rs = recs.filter(function (r) { return r.date === state.date && r.lga === l && r.frc !== null; });
      var ok = rs.filter(function (r) { return statusOf(r.frc, t) === "In range"; }).length;
      var p = pct(ok, rs.length);
      var exp = (d.waterpoints || []).filter(function (w) { return w.lga === l; }).length;
      var got = {};
      recs.forEach(function (r) { if (r.date === state.date && r.lga === l) got[r.waterpoint] = true; });
      var row = el("div", "bar-row");
      row.appendChild(el("b", null, l));
      var track = el("div", "track"), fill = el("div", "fill");
      fill.style.width = (p || 0) + "%";
      fill.style.background = p === null ? "#E8F0F2" : p >= 80 ? "#127A8A" : p >= 60 ? "#E8A33D" : "#B4472E";
      track.appendChild(fill);
      row.appendChild(track);
      row.appendChild(el("b", null, fmtPct(p)));
      row.appendChild(el("span", "muted small bar-sub", Object.keys(got).length + (exp ? " of " + exp : "") + " reported"));
      if (state.lga !== "All" && l !== state.lga) row.style.opacity = ".45";
      bars.appendChild(row);
    });
    if (!lgaList.length) bars.appendChild(el("p", "empty", "No data yet."));

    // 7-day trend
    $("trend-scope").textContent = state.lga === "All" ? "All LGAs" : state.lga;
    var tr = $("trend");
    clear(tr);
    for (var k = 6; k >= 0; k--) {
      var dd = addDays(state.date, -k);
      var rs2 = recs.filter(function (r) { return r.date === dd && inLga(r) && r.frc !== null; });
      var p2 = pct(rs2.filter(function (r) { return statusOf(r.frc, t) === "In range"; }).length, rs2.length);
      var col = el("div", "tcol" + (k === 0 ? " current" : ""));
      col.appendChild(el("span", "tv", fmtPct(p2)));
      var b2 = el("div", "tb");
      b2.style.height = Math.round(((p2 || 0) / 100) * 150) + "px";
      col.appendChild(b2);
      col.appendChild(el("span", "td", k === 0 && dd === today() ? "Today" : shortDay(dd)));
      tr.appendChild(col);
    }

    // submissions table
    var rows = day.filter(function (r) { return state.status === "All" || statusOf(r.frc, t) === state.status; });
    var tb = $("rows");
    clear(tb);
    rows.forEach(function (r) {
      var s = statusOf(r.frc, t);
      var tr2 = el("tr");
      tr2.appendChild(el("td", "muted", r.time));
      tr2.appendChild(el("td", null, r.waterpoint)).style.fontWeight = "600";
      tr2.appendChild(el("td", null, r.lga));
      if (has.ward) tr2.appendChild(el("td", null, r.ward || "–"));
      tr2.appendChild(el("td", "num", r.frc === null ? "–" : r.frc.toFixed(2)));
      var c = el("td"); c.appendChild(el("span", "chip " + ({ "In range": "ok", Under: "under", Over: "over" }[s] || "none"), NAMES[s] || s)); tr2.appendChild(c);
      if (has.chlorinator) tr2.appendChild(el("td", r.fault ? "bad" : "good", r.chlorinator || "–"));
      if (has.stock) tr2.appendChild(el("td", r.stock_low ? "warn" : null, r.stock || "–"));
      if (has.action) tr2.appendChild(el("td", null, r.action || "–"));
      tb.appendChild(tr2);
    });
    $("no-rows").hidden = rows.length > 0;
    $("row-count").textContent = rows.length + " reading" + (rows.length === 1 ? "" : "s") + " · newest first";

    // alert lists
    $("miss-note").textContent = d.waterpoints_from_list ? "Supervisor to follow up with the operator" : "Reported in the last " + (d.history_days || 30) + " days but not on this date";
    list($("missing"), missing, function (w) { return [w.waterpoint + (w.name ? " · " + w.name : "") + (w.added ? " (new)" : ""), w.lga + (w.ward ? " · " + w.ward : "")]; }, "item", "All water points have reported.");
    list($("faults"), day.filter(function (r) { return r.fault; }), function (r) { return [r.waterpoint + " · " + r.lga, "Reported " + r.time]; }, "item fault", "No faults reported.");
    list($("lowstock"), day.filter(function (r) { return r.stock_low; }), function (r) { return [r.waterpoint + " · " + r.lga, r.stock || "Low"]; }, "item stock", "No restock requests.");

    $("footer").textContent = d.title + " · " + (d.organisation || "") + (d.sample ? " · Sample data for preview" : " · Data from KoboToolbox");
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
  $("date-select").addEventListener("change", function (e) { state.date = e.target.value; render(); });
  $("refresh").addEventListener("click", function () { load(true); });
  $("copy-csv").addEventListener("click", function (e) {
    var url = new URL("data/frc.csv", window.location.href).href, btn = e.currentTarget;
    (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject())
      .then(function () { btn.textContent = "Link copied"; })
      .catch(function () { window.prompt("Copy this CSV link:", url); })
      .finally(function () { setTimeout(function () { btn.textContent = "Copy CSV link"; }, 2500); });
  });

  load(false);
  setInterval(function () { load(false); }, CHECK_EVERY_MS);
})();
