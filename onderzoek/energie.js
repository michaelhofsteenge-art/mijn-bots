// Uurprijzen in App Onderzoek. Live uit EnergyZero (uurreeks). All-in rekent logic.js.
(function () {
  "use strict";
  var EP = window.Energieprijs;
  var ID = "__energieprijs";
  var EZ = "https://api.energyzero.nl/v1/energyprices";
  var state = { date: null, byKey: {}, loading: false, error: null, fetchedAt: null, paintedHour: "" };
  var timer = 0;

  function today() { return EP.amsterdamDate(new Date()); }
  function selected() {
    var t = today();
    var max = EP.addCalendarDays(t, 1);
    if (!state.date || state.date < EP.HISTORY_FROM || state.date > max) state.date = t;
    return state.date;
  }

  function spansFor(dateStr) {
    var month = EP.monthBounds(dateStr);
    var week = EP.weekBounds(dateStr);
    var list = [[month.start, month.next]];
    if (week.start < month.start) {
      var prev = EP.monthBounds(week.start);
      list.push([prev.start, prev.next]);
    }
    if (week.end > month.end) {
      var next = EP.monthBounds(week.end);
      list.push([next.start, next.next]);
    }
    return list;
  }

  function loadSpan(start, end) {
    var key = start + "|" + end;
    if (state.byKey[key]) return Promise.resolve(state.byKey[key]);
    var url = EZ + "?fromDate=" + encodeURIComponent(EP.isoMillis(EP.zonedMidnight(start))) +
      "&tillDate=" + encodeURIComponent(EP.isoMillis(EP.zonedMidnight(end))) +
      "&interval=4&usageType=1&inclBtw=false";
    return fetch(url, { cache: "no-store", headers: { Accept: "application/json" } }).then(function (res) {
      if (!res.ok) throw new Error("energyzero");
      return res.json();
    }).then(function (body) {
      var hours = EP.decorateHours(EP.hoursFromEnergyZero(body && body.Prices));
      state.byKey[key] = hours;
      state.fetchedAt = new Date();
      return hours;
    });
  }

  function load(dateStr) {
    state.loading = true;
    state.error = null;
    return Promise.all(spansFor(dateStr).map(function (span) { return loadSpan(span[0], span[1]); })).then(function (parts) {
      var seen = {};
      var all = [];
      parts.forEach(function (list) {
        list.forEach(function (h) {
          var k = h.from.toISOString();
          if (seen[k]) return;
          seen[k] = true;
          all.push(h);
        });
      });
      all.sort(function (a, b) { return a.from - b.from; });
      state.loading = false;
      return all;
    }).catch(function () {
      state.loading = false;
      state.error = "Kan de uurprijzen niet ophalen. Controleer je internetverbinding en tik op vernieuwen.";
      return [];
    });
  }

  function between(hours, start, end) {
    return hours.filter(function (h) { return h.date >= start && h.date <= end && h.parts; });
  }

  function tileHtml() {
    return '<button type="button" class="bot-btn energie-tile" style="--c:#0F766E" data-id="' + ID + '">' +
      '<span class="bot-emoji" aria-hidden="true">⚡</span>' +
      '<span class="bot-text"><span class="bot-name-row"><span class="bot-name">Energieprijs</span></span>' +
      '<span class="bot-sub">Uurprijs all-in · historie</span>' +
      '<span class="bot-date" id="energieTilePrice">Prijs laden…</span></span>' +
      '<span class="bot-chev" aria-hidden="true">›</span></button>';
  }

  function paintTile() {
    var el = document.getElementById("energieTilePrice");
    if (!el) return;
    var t = today();
    load(t).then(function (hours) {
      var node = document.getElementById("energieTilePrice");
      if (!node) return;
      if (state.error && !hours.length) { node.textContent = "Prijs nu niet beschikbaar"; return; }
      var now = new Date();
      var cur = hours.filter(function (h) { return h.date === t && h.from <= now && now < h.till && h.parts; })[0];
      if (!cur) { node.textContent = "Geen uurprijs voor dit moment"; return; }
      node.textContent = "Nu " + EP.rangeLabel(cur.from, cur.till) + " · " + EP.euro(cur.parts.allIn) + " all-in";
    });
  }

  function barColor(t) {
    var stops = [[5, 150, 105], [217, 119, 6], [220, 38, 38]];
    var x = Math.max(0, Math.min(1, t)) * (stops.length - 1);
    var i = Math.min(stops.length - 2, Math.floor(x));
    var f = x - i;
    function mix(a, b) { return Math.round(a + (b - a) * f); }
    return "rgb(" + mix(stops[i][0], stops[i + 1][0]) + "," + mix(stops[i][1], stops[i + 1][1]) + "," + mix(stops[i][2], stops[i + 1][2]) + ")";
  }

  function chart(hours, current) {
    var priced = hours.filter(function (h) { return h.parts; });
    if (!priced.length) return "";
    var vals = priced.map(function (h) { return h.parts.allIn; });
    var min = Math.min.apply(null, vals);
    var max = Math.max.apply(null, vals);
    var span = max - min || 1;
    var n = hours.length;
    var w = 100;
    var hgt = 36;
    var bw = w / n;
    var gap = n > 20 ? 0.25 : 0.4;
    var rects = hours.map(function (hour, i) {
      var value = hour.parts ? hour.parts.allIn : min;
      var t = (value - min) / span;
      var bh = Math.max(0.8, t * (hgt - 2));
      var now = current && hour.from.getTime() === current.from.getTime();
      return '<rect class="' + (now ? "is-now" : "") + '" x="' + (i * bw + gap / 2).toFixed(3) + '" y="' + (hgt - bh).toFixed(3) +
        '" width="' + Math.max(0.3, bw - gap).toFixed(3) + '" height="' + bh.toFixed(3) + '" rx="0.4" fill="' + barColor(hour.parts ? t : 0) + '"/>';
    }).join("");
    return '<svg class="ep-chart" viewBox="0 0 ' + w + " " + hgt + '" role="img" aria-label="Uurprijzen all-in van deze dag" preserveAspectRatio="none">' + rects + "</svg>";
  }

  function assumptions(sample) {
    var years = Object.keys(EP.TAX_EB).sort();
    var year = sample && sample.parts ? sample.parts.year : null;
    var taxRows = years.map(function (y) {
      var ode = EP.TAX_ODE[y];
      return "<li>" + y + ": energiebelasting " + EP.euro(EP.TAX_EB[y], 5) +
        (ode ? " + ODE " + EP.euro(ode, 5) : " (ODE zit in de energiebelasting)") + " per kWh excl. btw</li>";
    }).join("");
    var dayNote = "";
    if (sample && sample.parts) {
      dayNote = "<li>Op de gekozen dag (" + year + "): energiebelasting " + EP.euro(sample.parts.eb, 5) +
        (sample.parts.ode ? " en ODE " + EP.euro(sample.parts.ode, 5) : "") +
        " per kWh excl. btw. All-in = (kale uurprijs + die bedragen + opslag) × 1,21.</li>";
    }
    var markup = "<li>Opslag: " + EP.euro(EP.MARKUP_EXCL, 5) + " per kWh excl. btw (" + EP.euro(EP.MARKUP_EXCL * 1.21, 5) +
      " incl. btw). Dat is de inkoopopslag die Frank Energie in de openbare prijs zet. Die stond van oktober 2025 t/m nu op dit bedrag. " +
      "Voor oudere dagen publiceert de prijsbron geen historische opslag; daar is hetzelfde bedrag gebruikt. Jouw leverancier kan afwijken.</li>";
    var credit = (year && EP.TAX_CREDIT_BY_YEAR[year]) || EP.TAX_CREDIT_EXCL;
    var outside = "<li>Niet meegerekend: netbeheerkosten (meestal vast per aansluiting) en de belastingvermindering. In " +
      (year || "2026") + " is die " + EP.euro(credit, 2) + " per jaar excl. btw voor een aansluiting met verblijfsfunctie (Belastingdienst).</li>";
    return '<section class="ep-note"><h2>Zo is de all-in prijs opgebouwd</h2><ul>' +
      "<li>Standaard staat de all-in prijs: kale uurprijs plus energiebelasting van dat jaar plus opslag, alles met 21% btw. De kale prijs staat ernaast.</li>" +
      "<li>De uurprijs is de day-aheadprijs van EnergyZero. Vanaf 1 oktober 2025 is dat het gemiddelde van de vier kwartierprijzen. Daarvóór was de markt zelf per uur.</li>" +
      dayNote + taxRows + markup + outside +
      "<li>Historie vanaf " + EP.HISTORY_FROM.split("-").reverse().join("-") + ". EnergyZero levert de uurprijzen live, ook een heel jaar in één verzoek. Een archiefbestand is daarom niet nodig.</li>" +
      "</ul></section>";
  }

  function renderInto(root, hours) {
    var dateStr = selected();
    var day = hours.filter(function (h) { return h.date === dateStr; });
    var week = EP.weekBounds(dateStr);
    var month = EP.monthBounds(dateStr);
    var weekHours = between(hours, week.start, week.end);
    var monthHours = between(hours, month.start, month.end);
    var now = new Date();
    var isToday = dateStr === today();
    var current = isToday ? day.filter(function (h) { return h.from <= now && now < h.till; })[0] : null;
    state.paintedHour = isToday ? EP.formatTime(now).slice(0, 2) : "";
    var max = EP.addCalendarDays(today(), 1);
    var hero;
    if (!day.length) {
      hero = '<section class="ep-hero"><p class="ep-kicker">' + esc(longDay(dateStr)) + "</p><p class=\"ep-price\">—</p><p class=\"ep-unit\">Geen uurprijzen voor deze dag. Morgen is meestal tussen 13:00 en 14:00 bekend.</p></section>";
    } else if (current && current.parts) {
      hero = '<section class="ep-hero" aria-live="polite"><p class="ep-kicker">Dit uur · ' + EP.rangeLabel(current.from, current.till) + (dateStr >= "2025-10-01" ? " · gemiddelde van de kwartieren" : " · uurprijs") + "</p>" +
        '<p class="ep-price">' + EP.euro(current.parts.allIn) + "</p>" +
        '<p class="ep-unit">per kWh · all-in, incl. 21% btw</p>' +
        '<p class="ep-kale">Kaal ' + EP.euro(current.marketExcl) + " excl. btw · " + EP.euro(current.parts.marketIncl) + " incl. btw</p></section>";
    } else {
      var avg = EP.mean(day.filter(function (h) { return h.parts; }).map(function (h) { return h.parts.allIn; }));
      hero = '<section class="ep-hero"><p class="ep-kicker">' + esc(longDay(dateStr)) + " · daggemiddelde</p>" +
        '<p class="ep-price">' + EP.euro(avg) + "</p>" +
        '<p class="ep-unit">per kWh · all-in, incl. 21% btw</p></section>';
    }
    var nav = '<div class="ep-nav"><button type="button" data-ep="prev"' + (dateStr <= EP.HISTORY_FROM ? " disabled" : "") + ">‹ Vorige</button>" +
      '<label class="ep-date">Datum<input type="date" id="epDate" min="' + EP.HISTORY_FROM + '" max="' + max + '" value="' + dateStr + '"></label>' +
      '<button type="button" data-ep="next"' + (dateStr >= max ? " disabled" : "") + ">Volgende ›</button></div>";
    var priced = day.filter(function (h) { return h.parts; });
    var labels = EP.hourLabels(day);
    var rows = day.map(function (h, i) {
      var cls = "ep-row" + (current && h.from.getTime() === current.from.getTime() ? " is-now" : "");
      var all = h.parts ? EP.euro(h.parts.allIn) : "—";
      return '<li class="' + cls + '"><span>' + esc(labels[i]) + "</span><span>" + all + "</span><span>" + EP.euro(h.marketExcl) + "</span></li>";
    }).join("");
    var low = priced.slice().sort(function (a, b) { return a.parts.allIn - b.parts.allIn; })[0];
    var high = priced.slice().sort(function (a, b) { return b.parts.allIn - a.parts.allIn; })[0];
    var stats = priced.length ? '<div class="ep-stats"><div><h3>Laagste</h3><p>' + EP.euro(low.parts.allIn) + "</p><p>" + EP.formatTime(low.from) + "</p></div>" +
      "<div><h3>Hoogste</h3><p>" + EP.euro(high.parts.allIn) + "</p><p>" + EP.formatTime(high.from) + "</p></div>" +
      "<div><h3>Gemiddeld</h3><p>" + EP.euro(EP.mean(priced.map(function (h) { return h.parts.allIn; }))) + "</p><p>" + priced.length + " uren</p></div></div>" : "";
    var avgs = '<div class="ep-avgs"><div><h3>Week</h3><p>' + EP.euro(EP.mean(weekHours.map(function (h) { return h.parts.allIn; }))) + "</p><p>" + esc(short(week.start)) + " – " + esc(short(week.end)) + " · " + weekHours.length + " uren</p></div>" +
      "<div><h3>Maand</h3><p>" + EP.euro(EP.mean(monthHours.map(function (h) { return h.parts.allIn; }))) + "</p><p>" + esc(dateStr.slice(0, 7)) + " · " + monthHours.length + " uren</p></div></div>";
    var stamp = state.fetchedAt ? '<p class="ep-stamp">Opgehaald: ' + esc(EP.formatUpdated(state.fetchedAt)) + (state.loading ? " · verversen…" : "") + "</p>" : "";
    var sample = (current && current.parts) ? current : priced[0];
    root.innerHTML = '<div id="epRoot">' + hero + nav + (state.error ? '<p class="ep-error">' + esc(state.error) + "</p>" : "") +
      (day.length ? '<section class="ep-day">' + chart(day, current) + '<p class="ep-legend"><i></i> groen is goedkoop, rood is duur</p>' + stats +
        '<ol class="ep-list"><li class="ep-head"><span>Uur</span><span>All-in</span><span>Kaal</span></li>' + rows + "</ol></section>" : "") +
      avgs + assumptions(sample) + stamp + "</div>";
    var nowRow = root.querySelector(".ep-row.is-now");
    var list = root.querySelector(".ep-list");
    if (nowRow && list) {
      var listRect = list.getBoundingClientRect();
      var rowRect = nowRow.getBoundingClientRect();
      list.scrollTop += rowRect.top - listRect.top - list.clientHeight / 2 + rowRect.height / 2;
    }
  }

  function longDay(dateStr) {
    var p = dateStr.split("-").map(Number);
    return new Intl.DateTimeFormat("nl-NL", { timeZone: "Europe/Amsterdam", weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date(Date.UTC(p[0], p[1] - 1, p[2], 12)));
  }
  function short(dateStr) {
    var p = dateStr.split("-").map(Number);
    return new Intl.DateTimeFormat("nl-NL", { timeZone: "Europe/Amsterdam", day: "numeric", month: "short" }).format(new Date(Date.UTC(p[0], p[1] - 1, p[2], 12)));
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; });
  }

  function cachedHours(dateStr) {
    var spans = spansFor(dateStr);
    for (var i = 0; i < spans.length; i++) if (!state.byKey[spans[i][0] + "|" + spans[i][1]]) return null;
    var seen = {};
    var all = [];
    spans.forEach(function (span) {
      state.byKey[span[0] + "|" + span[1]].forEach(function (h) {
        var k = h.from.toISOString();
        if (seen[k]) return;
        seen[k] = true;
        all.push(h);
      });
    });
    all.sort(function (a, b) { return a.from - b.from; });
    return all;
  }

  var req = 0;
  function draw() {
    var root = document.getElementById("detailBody");
    if (!root) return;
    var dateStr = selected();
    var token = ++req;
    var cached = cachedHours(dateStr);
    if (cached) { renderInto(root, cached); return; }
    root.innerHTML = '<div id="epRoot"><p class="ep-unit">Uurprijzen ophalen…</p></div>';
    load(dateStr).then(function (hours) {
      if (token !== req || !document.getElementById("epRoot")) return;
      renderInto(root, hours);
    });
  }

  function shift(days) {
    state.date = EP.addCalendarDays(selected(), days);
    draw();
  }

  function onClick(e) {
    var btn = e.target.closest("[data-ep]");
    if (!btn || btn.disabled) return;
    if (btn.getAttribute("data-ep") === "prev") shift(-1);
    if (btn.getAttribute("data-ep") === "next") shift(1);
  }
  function onChange(e) {
    if (e.target && e.target.id === "epDate" && e.target.value) {
      state.date = e.target.value;
      draw();
    }
  }

  var bound = false;
  function bind() {
    if (bound) return;
    bound = true;
    var body = document.getElementById("detailBody");
    body.addEventListener("click", onClick);
    body.addEventListener("change", onChange);
  }

  function arm() {
    clearInterval(timer);
    timer = setInterval(function () {
      if (!document.getElementById("epRoot")) return;
      if (selected() !== today()) return;
      var hour = EP.formatTime(new Date()).slice(0, 2);
      if (hour !== state.paintedHour) draw();
    }, 30000);
  }

  window.EnergieOnderzoek = {
    id: ID,
    tileHtml: tileHtml,
    paintTile: paintTile,
    render: function () { bind(); arm(); draw(); },
    reload: function () {
      state.byKey = {};
      if (document.getElementById("epRoot")) draw();
      else paintTile();
    }
  };
})();
