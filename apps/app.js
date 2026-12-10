(function () {
  "use strict";

  var THEME_KEY = "appoverzicht-theme";
  var FAV_KEY = "appoverzicht-favs";
  var RECENT_KEY = "appoverzicht-recent";
  var NEW_DAYS = 14;
  var CAT_ORDER = ["Werk", "Onderzoek", "Bots", "Crypto", "Persoonlijk", "Overig"];
  var STAR = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 3.1l2.5 5.2 5.7.8-4.1 4 1 5.7L12 16.1 6.9 18.8l1-5.7-4.1-4 5.7-.8L12 3.1z"></path></svg>';

  var apps = [];
  var query = "";
  var filter = "alle";
  var booted = false;

  var greetEl = document.getElementById("greet");
  var ledeEl = document.getElementById("lede");
  var chipsEl = document.getElementById("chips");
  var groupsEl = document.getElementById("groups");
  var recentEl = document.getElementById("recent");
  var recentRow = document.getElementById("recentRow");
  var emptyEl = document.getElementById("empty");
  var errorEl = document.getElementById("error");
  var statusEl = document.getElementById("status");
  var input = document.getElementById("q");
  var clearBtn = document.getElementById("clearBtn");
  var themeBtn = document.getElementById("themeBtn");
  var themeIcon = document.getElementById("themeIcon");
  var installEl = document.getElementById("install");

  function readJson(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      if (!raw) return fallback;
      return JSON.parse(raw);
    } catch (e) {
      return fallback;
    }
  }

  function writeJson(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
  }

  function favs() {
    var list = readJson(FAV_KEY, []);
    return Array.isArray(list) ? list.filter(function (id) { return typeof id === "string"; }) : [];
  }

  function recents() {
    var list = readJson(RECENT_KEY, []);
    return Array.isArray(list) ? list.filter(function (row) { return row && typeof row.id === "string"; }) : [];
  }

  function systemDark() {
    return window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches;
  }

  function appliedTheme() {
    return document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
  }

  function paintChrome() {
    var dark = appliedTheme() === "dark";
    themeIcon.textContent = dark ? "☀️" : "🌙";
    themeBtn.setAttribute("aria-label", dark ? "Lichte modus" : "Donkere modus");
    var color = dark ? "#090B10" : "#F3EFE8";
    document.querySelectorAll('meta[name="theme-color"]').forEach(function (meta) {
      meta.setAttribute("content", color);
      meta.removeAttribute("media");
    });
  }

  themeBtn.addEventListener("click", function () {
    var next = appliedTheme() === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    document.documentElement.setAttribute("data-theme-choice", next);
    try { localStorage.setItem(THEME_KEY, next); } catch (e) {}
    paintChrome();
  });

  if (!document.documentElement.getAttribute("data-theme-choice") && window.matchMedia) {
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", function (event) {
      if (document.documentElement.getAttribute("data-theme-choice")) return;
      document.documentElement.setAttribute("data-theme", event.matches ? "dark" : "light");
      paintChrome();
    });
  }
  paintChrome();

  function greet() {
    var hour = new Date().getHours();
    if (hour < 6) return "Goedenacht";
    if (hour < 12) return "Goedemorgen";
    if (hour < 18) return "Goedemiddag";
    return "Goedenavond";
  }
  greetEl.textContent = greet();

  var standalone = (window.matchMedia && matchMedia("(display-mode: standalone)").matches) || window.navigator.standalone;
  if (standalone) installEl.hidden = true;

  function norm(value) {
    return String(value || "").toLocaleLowerCase("nl").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  }

  function safeHttp(value) {
    if (typeof value !== "string") return "";
    if (value.indexOf("../") === 0 || value.indexOf("./") === 0) return value;
    if (/^https?:\/\//i.test(value)) return value;
    return "";
  }

  function safeColor(value, fallback) {
    return /^#[0-9a-fA-F]{6}$/.test(value || "") ? value : fallback;
  }

  function isNew(iso) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || "")) return false;
    var then = new Date(iso + "T00:00:00");
    var days = (Date.now() - then.getTime()) / 86400000;
    return days >= 0 && days < NEW_DAYS;
  }

  function byId(id) {
    for (var i = 0; i < apps.length; i++) if (apps[i].id === id) return apps[i];
    return null;
  }

  function categories() {
    var present = {};
    apps.forEach(function (app) { if (app.category) present[app.category] = true; });
    var ordered = CAT_ORDER.filter(function (name) { return present[name]; });
    Object.keys(present).sort(function (a, b) { return a.localeCompare(b, "nl"); }).forEach(function (name) {
      if (ordered.indexOf(name) < 0) ordered.push(name);
    });
    return ordered;
  }

  function matches(app) {
    if (filter === "fav" && favs().indexOf(app.id) < 0) return false;
    if (filter !== "alle" && filter !== "fav" && app.category !== filter) return false;
    if (!query) return true;
    var hay = norm([app.name, app.description, app.category, app.emoji].join(" "));
    return hay.indexOf(norm(query)) >= 0;
  }

  function visible() {
    return apps.filter(matches);
  }

  function splitFavs(list) {
    var ids = favs();
    var pinned = [];
    var rest = [];
    list.forEach(function (app) {
      if (ids.indexOf(app.id) >= 0) pinned.push(app);
      else rest.push(app);
    });
    pinned.sort(function (a, b) { return ids.indexOf(a.id) - ids.indexOf(b.id); });
    return { pinned: pinned, rest: rest };
  }

  function markNode(app) {
    var mark = document.createElement("span");
    mark.className = "mark";
    var src = safeHttp(app.icon);
    if (!src) {
      mark.classList.add("fallback");
      mark.textContent = app.emoji || "✨";
      return mark;
    }
    var img = document.createElement("img");
    img.alt = "";
    img.width = 54;
    img.height = 54;
    img.decoding = "async";
    img.src = src;
    img.addEventListener("error", function () {
      img.remove();
      mark.classList.add("fallback");
      mark.textContent = app.emoji || "✨";
    });
    mark.appendChild(img);
    return mark;
  }

  function tileNode(app, index) {
    var article = document.createElement("article");
    article.className = "tile";
    article.style.setProperty("--c1", safeColor(app.color, "#4F46E5"));
    article.style.setProperty("--c2", safeColor(app.colorEnd, "#312E81"));
    article.style.setProperty("--angle", (148 + (index % 4) * 14) + "deg");
    article.style.animationDelay = Math.min(index, 8) * 0.035 + "s";

    var link = document.createElement("a");
    link.className = "tile-open";
    link.href = safeHttp(app.href) || safeHttp(app.url) || "#";
    link.dataset.id = app.id;
    var label = "Open " + (app.name || "app");
    link.setAttribute("aria-label", label);

    link.appendChild(markNode(app));

    var cat = document.createElement("span");
    cat.className = "cat";
    cat.textContent = app.category || "App";
    link.appendChild(cat);

    var name = document.createElement("span");
    name.className = "name";
    name.appendChild(document.createTextNode(app.name || "App"));
    if (isNew(app.addedAt)) {
      var badge = document.createElement("span");
      badge.className = "badge";
      badge.textContent = "Nieuw";
      name.appendChild(badge);
    }
    link.appendChild(name);

    if (app.description) {
      var desc = document.createElement("span");
      desc.className = "desc";
      desc.textContent = app.description;
      link.appendChild(desc);
    }

    var star = document.createElement("button");
    star.type = "button";
    star.className = "star" + (favs().indexOf(app.id) >= 0 ? " on" : "");
    star.dataset.fav = app.id;
    star.setAttribute("aria-pressed", star.classList.contains("on") ? "true" : "false");
    star.setAttribute("aria-label", (star.classList.contains("on") ? "Haal " : "Zet ") + (app.name || "deze app") + (star.classList.contains("on") ? " van de favorieten" : " bij de favorieten"));
    var bubble = document.createElement("i");
    bubble.innerHTML = STAR;
    star.appendChild(bubble);

    article.appendChild(link);
    article.appendChild(star);
    return article;
  }

  function section(title, list, offset) {
    if (!list.length) return null;
    var block = document.createElement("section");
    block.className = "block";
    var h = document.createElement("h2");
    h.textContent = title;
    var grid = document.createElement("div");
    grid.className = "grid";
    list.forEach(function (app, i) { grid.appendChild(tileNode(app, offset + i)); });
    block.appendChild(h);
    block.appendChild(grid);
    return block;
  }

  function renderChips() {
    var defs = [{ id: "alle", label: "Alle" }, { id: "fav", label: "Favorieten" }];
    categories().forEach(function (name) { defs.push({ id: name, label: name }); });
    chipsEl.replaceChildren();
    defs.forEach(function (def) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chip";
      btn.textContent = def.label;
      btn.dataset.filter = def.id;
      btn.setAttribute("aria-pressed", filter === def.id ? "true" : "false");
      chipsEl.appendChild(btn);
    });
  }

  function renderRecent() {
    var show = filter === "alle" && !query;
    var rows = show ? recents().map(function (row) { return byId(row.id); }).filter(Boolean).slice(0, 6) : [];
    recentRow.replaceChildren();
    if (!rows.length) {
      recentEl.hidden = true;
      return;
    }
    rows.forEach(function (app) {
      var link = document.createElement("a");
      link.className = "recent";
      link.href = safeHttp(app.href) || safeHttp(app.url) || "#";
      link.dataset.id = app.id;
      var src = safeHttp(app.icon);
      if (src) {
        var img = document.createElement("img");
        img.alt = "";
        img.src = src;
        img.addEventListener("error", function () {
          var mini = document.createElement("span");
          mini.className = "mini";
          mini.textContent = app.emoji || "✨";
          img.replaceWith(mini);
        });
        link.appendChild(img);
      } else {
        var mini = document.createElement("span");
        mini.className = "mini";
        mini.textContent = app.emoji || "✨";
        link.appendChild(mini);
      }
      var name = document.createElement("span");
      name.textContent = app.name || "App";
      link.appendChild(name);
      recentRow.appendChild(link);
    });
    recentEl.hidden = false;
  }

  function render() {
    var list = visible();
    var parts = splitFavs(list);
    groupsEl.replaceChildren();
    emptyEl.hidden = true;

    if (!apps.length) {
      statusEl.textContent = "Geen apps";
      return;
    }

    if (!list.length) {
      emptyEl.hidden = false;
      emptyEl.textContent = filter === "fav" && !query
        ? "Nog geen favorieten. Tik op het sterretje van een app."
        : "Geen app gevonden" + (query ? " voor “" + query + "”." : ".");
      statusEl.textContent = emptyEl.textContent;
      renderRecent();
      return;
    }

    var titleAll = list.length === apps.length ? "Alle apps" : (filter === "fav" ? "Favorieten" : (filter === "alle" ? "Gevonden" : filter));
    if (parts.pinned.length && parts.rest.length) {
      groupsEl.appendChild(section("Favorieten", parts.pinned, 0));
      groupsEl.appendChild(section(filter === "alle" && !query ? "Overige" : titleAll, parts.rest, parts.pinned.length));
    } else if (parts.pinned.length) {
      groupsEl.appendChild(section(filter === "alle" && !query ? "Favorieten" : titleAll, parts.pinned, 0));
    } else {
      groupsEl.appendChild(section(titleAll, parts.rest, 0));
    }

    var noun = list.length === 1 ? "1 app" : list.length + " apps";
    ledeEl.textContent = list.length === apps.length ? "Eén tik, en je bent er." : noun + " van " + apps.length;
    statusEl.textContent = noun + (query ? " voor " + query : "");
    renderRecent();
    if (booted) groupsEl.classList.add("settled");
    booted = true;
  }

  function remember(id) {
    if (!id || !byId(id)) return;
    var list = recents().filter(function (row) { return row.id !== id; });
    list.unshift({ id: id, at: Date.now() });
    writeJson(RECENT_KEY, list.slice(0, 8));
  }

  function toggleFav(id) {
    var list = favs().filter(function (item) { return item !== id; });
    var on = favs().indexOf(id) < 0;
    if (on) list.unshift(id);
    writeJson(FAV_KEY, list);
    renderChips();
    render();
    var fresh = groupsEl.querySelector('button.star[data-fav="' + id.replace(/"/g, "") + '"]');
    if (fresh) fresh.classList.add("pop");
  }

  chipsEl.addEventListener("click", function (event) {
    var btn = event.target.closest("button[data-filter]");
    if (!btn) return;
    filter = btn.dataset.filter;
    renderChips();
    render();
  });

  groupsEl.addEventListener("click", onOpen);
  recentRow.addEventListener("click", onOpen);

  function onOpen(event) {
    var star = event.target.closest("button.star");
    if (star) {
      event.preventDefault();
      event.stopPropagation();
      toggleFav(star.dataset.fav);
      return;
    }
    var link = event.target.closest("a[data-id]");
    if (!link) return;
    remember(link.dataset.id);
  }

  input.addEventListener("input", function () {
    query = input.value.trim();
    clearBtn.hidden = !input.value;
    render();
  });

  clearBtn.addEventListener("click", function () {
    input.value = "";
    query = "";
    clearBtn.hidden = true;
    input.focus();
    render();
  });

  document.getElementById("searchForm").addEventListener("submit", function (event) {
    event.preventDefault();
    input.blur();
  });

  fetch("apps.json", { cache: "no-cache" })
    .then(function (res) {
      if (!res.ok) throw new Error("apps.json " + res.status);
      return res.json();
    })
    .then(function (data) {
      apps = (data && data.apps || []).filter(function (app) {
        return app && typeof app.name === "string" && (safeHttp(app.href) || safeHttp(app.url));
      });
      renderChips();
      render();
    })
    .catch(function () {
      errorEl.hidden = false;
      statusEl.textContent = "Het overzicht kon niet geladen worden.";
    });

  window.addEventListener("pageshow", function () {
    if (apps.length) render();
  });

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("./sw.js", { scope: "./", updateViaCache: "none" }).catch(function () {});
    });
  }
})();
