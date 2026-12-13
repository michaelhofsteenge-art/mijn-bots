(function () {
  "use strict";

  var THEME_KEY = "appoverzicht-theme";
  var FAV_KEY = "appoverzicht-favs";
  var RECENT_KEY = "appoverzicht-recent";
  var ORDER_KEY = "appoverzicht-order";
  var HIDDEN_KEY = "appoverzicht-hidden";
  var CUSTOM_KEY = "appoverzicht-custom";
  var NEW_DAYS = 14;
  var HOLD_MS = 460;
  var SCROLL_SLOP = 12;
  var DRAG_SLOP = 8;
  var CAT_ORDER = ["Werk", "Onderzoek", "Bots", "Crypto", "Persoonlijk", "Websites", "Overig"];
  var STAR = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 3.1l2.5 5.2 5.7.8-4.1 4 1 5.7L12 16.1 6.9 18.8l1-5.7-4.1-4 5.7-.8L12 3.1z"></path></svg>';

  var apps = [];
  var catalog = [];
  var fullCatalog = [];
  var ADDED_KEY = "appoverzicht-added";
  var removing = false;
  var pendingRemove = null;
  var menuArmed = false;
  var query = "";
  var filter = "alle";
  var booted = false;
  var editing = false;
  var suppressClick = false;
  var press = null;
  var drag = null;
  var dragMoved = false;
  var toastTimer = 0;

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
  var editBtn = document.getElementById("editBtn");
  var editRemoveBtn = document.getElementById("editRemoveBtn");
  var addBtn = document.getElementById("addBtn");
  var addBack = document.getElementById("addBack");
  var addForm = document.getElementById("addForm");
  var addPick = document.getElementById("addPick");
  var customFields = document.getElementById("customFields");
  var addName = document.getElementById("addName");
  var addUrl = document.getElementById("addUrl");
  var confirmBack = document.getElementById("confirmBack");
  var confirmText = document.getElementById("confirmText");
  var editbar = document.getElementById("editbar");
  var doneBtn = document.getElementById("doneBtn");
  var resetBtn = document.getElementById("resetOrder");
  var toastEl = document.getElementById("toast");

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

  // <launcherManage>
  function mergeLibrary(catalogApps, customApps) {
    var seen = {};
    var out = [];
    (catalogApps || []).forEach(function (app) {
      if (!app || !app.id || seen[app.id]) return;
      seen[app.id] = true;
      out.push(app);
    });
    (customApps || []).forEach(function (app) {
      if (!app || !app.id || seen[app.id]) return;
      seen[app.id] = true;
      out.push(app);
    });
    return out;
  }

  function visibleApps(library, hidden) {
    var hide = {};
    (hidden || []).forEach(function (id) { hide[id] = true; });
    return (library || []).filter(function (app) { return app && app.id && !hide[app.id]; });
  }

  function absentApps(library, hidden) {
    var hide = {};
    (hidden || []).forEach(function (id) { hide[id] = true; });
    return (library || []).filter(function (app) { return app && app.id && hide[app.id]; });
  }

  function orderAfterAdd(currentIds, id) {
    var list = (currentIds || []).filter(function (item) { return item !== id; });
    list.push(id);
    return list;
  }

  function orderAfterHide(saved, id) {
    if (!saved) return saved;
    return saved.filter(function (item) { return item !== id; });
  }

  function catalogGroup(app) {
    var url = String((app && (app.url || app.href)) || "");
    var hint = String((app && app.hint) || "");
    if (/ts\.net/i.test(url) || /tailscale/i.test(hint)) return "Op deze Mac mini (Tailscale)";
    if (/\.vercel\.app/i.test(url)) return "Websites (Vercel)";
    return "In mijn-bots";
  }

  function groupCatalog(list) {
    var groups = {};
    (list || []).forEach(function (app) {
      if (!app || !app.id) return;
      var name = catalogGroup(app);
      if (!groups[name]) groups[name] = [];
      groups[name].push(app);
    });
    var order = ["Op deze Mac mini (Tailscale)", "In mijn-bots", "Websites (Vercel)"];
    Object.keys(groups).forEach(function (name) {
      if (order.indexOf(name) < 0) order.push(name);
      groups[name].sort(function (a, b) {
        return String(a.name || "").localeCompare(String(b.name || ""), "nl");
      });
    });
    return order.filter(function (name) { return groups[name] && groups[name].length; }).map(function (name) {
      return { name: name, apps: groups[name] };
    });
  }

  function addOptionLabel(app, inOverview) {
    var name = (app && app.name) || (app && app.id) || "App";
    if (inOverview) return "✓ " + name + " — staat al in overzicht";
    return name;
  }

  function catalogCountLine(total, shown) {
    return total + (total === 1 ? " app, " : " apps, ") + shown + " in je overzicht";
  }
  // </launcherManage>

  function idList(key) {
    var list = readJson(key, []);
    return Array.isArray(list) ? list.filter(function (id) { return typeof id === "string"; }) : [];
  }

  function customs() {
    var list = readJson(CUSTOM_KEY, []);
    if (!Array.isArray(list)) return [];
    return list.filter(function (app) {
      return app && typeof app.id === "string" && typeof app.name === "string" && safeHttp(app.url);
    });
  }

  function library() {
    return mergeLibrary(mergeLibrary(catalog, fullCatalog), customs());
  }

  function libraryApp(id) {
    var list = library();
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function refreshApps() {
    var hidden = {};
    idList(HIDDEN_KEY).forEach(function (id) { hidden[id] = true; });
    var keep = {};
    catalog.forEach(function (app) { keep[app.id] = true; });
    customs().forEach(function (app) { keep[app.id] = true; });
    idList(ADDED_KEY).forEach(function (id) { keep[id] = true; });
    apps = library().filter(function (app) { return keep[app.id] && !hidden[app.id]; });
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

  // Externe apps: gewoon <a href> in hetzelfde tabblad, zoals een bladwijzer.
  // target=_blank liet Chrome eerst een local-network-check doen naar
  // Tailscale (100.64/10). Die server antwoordt daar niet op, Chrome wacht
  // tot die poging afloopt (~20s) en opent daarna pas.
  function placeLink(link, href) {
    link.href = href;
    link.removeAttribute("target");
    link.removeAttribute("rel");
    if (/^https?:\/\//i.test(href)) link.referrerPolicy = "no-referrer";
    else link.referrerPolicy = "";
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
    var hay = norm([app.name, app.description, app.category, app.emoji, app.hint].join(" "));
    return hay.indexOf(norm(query)) >= 0;
  }

  function savedOrder() {
    var list = readJson(ORDER_KEY, null);
    if (!Array.isArray(list)) return null;
    return list.filter(function (id) { return typeof id === "string"; });
  }

  function arranged() {
    var saved = savedOrder();
    if (!saved) return apps.slice();
    var map = {};
    apps.forEach(function (app) { map[app.id] = app; });
    var out = [];
    var seen = {};
    var kept = [];
    saved.forEach(function (id) {
      if (!map[id] || seen[id]) return;
      out.push(map[id]);
      seen[id] = true;
      kept.push(id);
    });
    if (apps.length && kept.length !== saved.length) writeJson(ORDER_KEY, kept);
    apps.forEach(function (app) {
      if (!seen[app.id]) out.push(app);
    });
    return out;
  }

  function visible() {
    return arranged().filter(matches);
  }

  function canReorder() {
    return filter === "alle" && !query && apps.length > 1;
  }

  function splitFavs(list) {
    var ids = favs();
    var pinned = [];
    var rest = [];
    list.forEach(function (app) {
      if (ids.indexOf(app.id) >= 0) pinned.push(app);
      else rest.push(app);
    });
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
    img.draggable = false;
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
    article.dataset.id = app.id;
    article.style.setProperty("--c1", safeColor(app.color, "#4F46E5"));
    article.style.setProperty("--c2", safeColor(app.colorEnd, "#312E81"));
    article.style.setProperty("--angle", (148 + (index % 4) * 14) + "deg");
    article.style.animationDelay = Math.min(index, 8) * 0.035 + "s";

    var link = document.createElement("a");
    link.className = "tile-open";
    placeLink(link, safeHttp(app.href) || safeHttp(app.url) || "#");
    link.dataset.id = app.id;
    link.draggable = false;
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

    if (app.hint) {
      var hint = document.createElement("span");
      hint.className = "tile-hint";
      hint.textContent = app.hint;
      link.appendChild(hint);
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

    var remove = document.createElement("button");
    remove.type = "button";
    remove.className = "remove";
    remove.dataset.remove = app.id;
    remove.setAttribute("aria-label", (app.name || "Deze app") + " uit het overzicht halen");
    var minus = document.createElement("span");
    minus.setAttribute("aria-hidden", "true");
    minus.textContent = "−";
    remove.appendChild(minus);

    article.appendChild(link);
    article.appendChild(star);
    article.appendChild(remove);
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
    if (editing) {
      recentEl.hidden = true;
      recentRow.replaceChildren();
      return;
    }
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
      placeLink(link, safeHttp(app.href) || safeHttp(app.url) || "#");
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

  function paintEditChrome() {
    document.body.classList.toggle("editing", editing);
    document.body.classList.toggle("removing", removing);
    editbar.hidden = !editing;
    editBtn.hidden = editing || removing;
    addBtn.hidden = editing;
    editRemoveBtn.setAttribute("aria-pressed", removing ? "true" : "false");
    editRemoveBtn.textContent = removing ? "Klaar" : "Bewerken";
  }

  function render() {
    if (drag) return;
    var list = visible();
    var parts = splitFavs(list);
    groupsEl.replaceChildren();
    emptyEl.hidden = true;
    paintEditChrome();

    if (!apps.length) {
      emptyEl.hidden = !library().length;
      emptyEl.textContent = library().length ? "Alle apps zijn uit het overzicht. Tik op App toevoegen." : "";
      statusEl.textContent = emptyEl.textContent || "Geen apps";
      renderRecent();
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

    var titleAll = list.length === apps.length ? ("Alle apps · " + apps.length) : (filter === "fav" ? "Favorieten" : (filter === "alle" ? "Gevonden" : filter));
    if (parts.pinned.length && parts.rest.length) {
      groupsEl.appendChild(section("Favorieten", parts.pinned, 0));
      groupsEl.appendChild(section(filter === "alle" && !query ? "Overige" : titleAll, parts.rest, parts.pinned.length));
    } else if (parts.pinned.length) {
      groupsEl.appendChild(section(filter === "alle" && !query ? "Favorieten" : titleAll, parts.pinned, 0));
    } else {
      groupsEl.appendChild(section(titleAll, parts.rest, 0));
    }

    var noun = list.length === 1 ? "1 app" : list.length + " apps";
    ledeEl.textContent = editing
      ? "Sleep een tegel. Daarna tik je op Klaar."
      : (removing
        ? "Tik op de min om een app te verbergen."
        : (list.length === apps.length ? "Eén tik, en je bent er." : noun + " van " + apps.length));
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
    if (editing && !canReorder()) editing = false;
    renderChips();
    render();
  });

  groupsEl.addEventListener("click", onOpen);
  recentRow.addEventListener("click", onOpen);

  function onOpen(event) {
    var remove = event.target.closest("button.remove");
    if (remove) {
      event.preventDefault();
      event.stopPropagation();
      askRemove(remove.dataset.remove);
      return;
    }
    var star = event.target.closest("button.star");
    if (star) {
      event.preventDefault();
      event.stopPropagation();
      if (drag) return;
      toggleFav(star.dataset.fav);
      return;
    }
    var link = event.target.closest("a[data-id]");
    if (!link) return;
    // Alleen een echte sleep mag de navigatie tegenhouden. Een gewone klik
    // op een externe tegel moet altijd het adres openen.
    if (dragMoved) {
      event.preventDefault();
      dragMoved = false;
      return;
    }
    if (editing || removing || suppressClick) {
      event.preventDefault();
      return;
    }
    remember(link.dataset.id);
  }

  input.addEventListener("input", function () {
    query = input.value.trim();
    clearBtn.hidden = !input.value;
    if (editing && !canReorder()) editing = false;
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

  function toast(message) {
    toastEl.textContent = message;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.hidden = true; }, 2400);
  }

  function armSuppress() {
    suppressClick = true;
    setTimeout(function () { suppressClick = false; }, 450);
  }

  function filterReason() {
    if (query) return "Wis de zoekopdracht om de volgorde te wijzigen.";
    if (filter !== "alle") return "Kies Alle om de volgorde te wijzigen.";
    return "Er is nog maar één app.";
  }

  function enterEdit() {
    if (editing) return;
    if (!canReorder()) {
      toast(filterReason());
      return;
    }
    removing = false;
    closeTileMenu();
    editing = true;
    armSuppress();
    render();
  }

  function exitEdit() {
    if (drag) cancelDrag();
    if (!editing) return;
    editing = false;
    render();
  }

  editRemoveBtn.addEventListener("click", function () {
    if (editing) exitEdit();
    removing = !removing;
    closeTileMenu();
    closeSheets();
    render();
  });

  editBtn.addEventListener("click", function () {
    if (removing) {
      removing = false;
      render();
    }
    enterEdit();
  });
  doneBtn.addEventListener("click", exitEdit);
  resetBtn.addEventListener("click", function () {
    try { localStorage.removeItem(ORDER_KEY); } catch (e) {}
    render();
    toast("Standaardvolgorde terug.");
  });
  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && editing) exitEdit();
  });

  function cssAttr(id) {
    return String(id).replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  }

  function applySectionOrder(sectionIds) {
    var master = arranged().map(function (app) { return app.id; });
    var slots = [];
    var i;
    for (i = 0; i < master.length; i++) {
      if (sectionIds.indexOf(master[i]) >= 0) slots.push(i);
    }
    if (slots.length !== sectionIds.length) return;
    for (i = 0; i < sectionIds.length; i++) master[slots[i]] = sectionIds[i];
    writeJson(ORDER_KEY, master);
  }

  function idsInGrid(grid) {
    var ids = [];
    Array.prototype.forEach.call(grid.children, function (child) {
      if (child.classList.contains("slot")) ids.push(drag.id);
      else if (child.dataset && child.dataset.id && child !== drag.tile) ids.push(child.dataset.id);
    });
    return ids;
  }

  function beginDrag(tile, point) {
    if (!tile || drag || !editing) return;
    var rect = tile.getBoundingClientRect();
    var placeholder = document.createElement("div");
    placeholder.className = "slot";
    placeholder.style.height = Math.round(rect.height) + "px";
    tile.parentNode.insertBefore(placeholder, tile);
    document.body.appendChild(tile);
    tile.classList.add("lifting");
    tile.style.width = Math.round(rect.width) + "px";
    tile.style.height = Math.round(rect.height) + "px";
    tile.style.left = rect.left + "px";
    tile.style.top = rect.top + "px";
    drag = {
      id: tile.dataset.id,
      tile: tile,
      placeholder: placeholder,
      grid: placeholder.parentNode,
      dx: point.clientX - rect.left,
      dy: point.clientY - rect.top
    };
    document.body.classList.add("is-dragging");
    dragMoved = true;
    moveDrag(point);
  }

  function moveDrag(point) {
    if (!drag) return;
    var tile = drag.tile;
    var left = point.clientX - drag.dx;
    var top = point.clientY - drag.dy;
    tile.style.left = left + "px";
    tile.style.top = top + "px";
    var edge = 72;
    var speed = 0;
    if (point.clientY < edge) speed = -Math.min(18, Math.ceil((edge - point.clientY) / 6));
    else if (point.clientY > window.innerHeight - edge) speed = Math.min(18, Math.ceil((point.clientY - (window.innerHeight - edge)) / 6));
    if (speed) window.scrollBy(0, speed);
    var hit = document.elementFromPoint(point.clientX, point.clientY);
    var target = hit && hit.closest ? hit.closest(".tile") : null;
    if (!target || target === tile || !drag.grid.contains(target)) return;
    var rect = target.getBoundingClientRect();
    var after = point.clientX > rect.left + rect.width / 2;
    if (point.clientY < rect.top + rect.height * 0.28) after = false;
    else if (point.clientY > rect.bottom - rect.height * 0.28) after = true;
    var ref = after ? target.nextSibling : target;
    if (ref === drag.placeholder) return;
    drag.grid.insertBefore(drag.placeholder, ref);
  }

  function clearDrag() {
    drag = null;
    document.body.classList.remove("is-dragging");
  }

  function cancelDrag() {
    if (!drag) return;
    var tile = drag.tile;
    if (drag.placeholder && drag.placeholder.parentNode) drag.placeholder.remove();
    clearDrag();
    if (tile && tile.parentNode) tile.remove();
  }

  function finishDrag() {
    if (!drag) return;
    var ids = idsInGrid(drag.grid);
    var tile = drag.tile;
    if (drag.placeholder && drag.placeholder.parentNode) drag.placeholder.remove();
    clearDrag();
    if (tile && tile.parentNode) tile.remove();
    applySectionOrder(ids);
    armSuppress();
    render();
    setTimeout(function () { dragMoved = false; }, 700);
  }

  function onPointerDown(event) {
    if (event.button != null && event.button !== 0) return;
    if (event.target.closest("button.star, button.remove, .tile-menu, .sheet")) return;
    var tile = event.target.closest(".tile");
    if (!tile || !groupsEl.contains(tile)) return;
    closeTileMenu();
    press = {
      id: tile.dataset.id,
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      timer: null,
      held: false
    };
    press.timer = setTimeout(function () {
      if (!press) return;
      press.held = true;
      press.timer = null;
    }, HOLD_MS);
  }

  function onPointerMove(event) {
    if (press && event.pointerId === press.pointerId) {
      var dx = event.clientX - press.x;
      var dy = event.clientY - press.y;
      var dist = Math.sqrt(dx * dx + dy * dy);
      if (!press.held) {
        if (dist > SCROLL_SLOP) {
          clearTimeout(press.timer);
          press = null;
        }
      } else if (!drag && !removing && dist > DRAG_SLOP && canReorder()) {
        var heldId = press.id;
        if (!editing) {
          editing = true;
          render();
        }
        var tile = groupsEl.querySelector('.tile[data-id="' + cssAttr(heldId) + '"]');
        if (tile) beginDrag(tile, event);
      } else if (!drag && removing && dist > SCROLL_SLOP) {
        clearTimeout(press.timer);
        press = null;
      }
    }
    if (drag) moveDrag(event);
  }

  function onPointerUp(event) {
    if (press && event.pointerId !== press.pointerId) return;
    var held = press && press.held && !drag;
    var heldId = press && press.id;
    if (press && press.timer) clearTimeout(press.timer);
    if (drag) finishDrag();
    press = null;
    if (held && heldId && !dragMoved) {
      menuArmed = true;
      showTileMenu(heldId);
      armSuppress();
      setTimeout(function () { menuArmed = false; }, 400);
    }
  }

  groupsEl.addEventListener("pointerdown", onPointerDown);
  document.addEventListener("pointermove", onPointerMove);
  document.addEventListener("pointerup", onPointerUp);
  document.addEventListener("pointercancel", onPointerUp);
  document.addEventListener("touchmove", function (event) {
    if (drag || (editing && press && !press.timer)) event.preventDefault();
  }, { passive: false });
  groupsEl.addEventListener("contextmenu", function (event) {
    if (event.target.closest(".tile")) event.preventDefault();
  });

  function closeTileMenu() {
    var menu = document.querySelector(".tile-menu");
    if (menu) menu.remove();
  }

  function showTileMenu(id) {
    closeTileMenu();
    var app = byId(id);
    var tile = groupsEl.querySelector('.tile[data-id="' + cssAttr(id) + '"]');
    if (!app || !tile) return;
    var menu = document.createElement("div");
    menu.className = "tile-menu";
    menu.setAttribute("role", "menu");
    var btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = "Verwijderen";
    btn.addEventListener("click", function (event) {
      event.preventDefault();
      event.stopPropagation();
      askRemove(id);
    });
    menu.appendChild(btn);
    document.body.appendChild(menu);
    var rect = tile.getBoundingClientRect();
    var width = menu.offsetWidth;
    var height = menu.offsetHeight;
    var left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12));
    var top = rect.top - height - 8;
    if (top < 8) top = Math.min(rect.bottom + 8, window.innerHeight - height - 8);
    menu.style.left = left + "px";
    menu.style.top = top + "px";
  }

  function closeSheets() {
    addBack.hidden = true;
    confirmBack.hidden = true;
    pendingRemove = null;
  }

  function askRemove(id) {
    var app = byId(id) || libraryApp(id);
    if (!app) return;
    closeTileMenu();
    pendingRemove = id;
    confirmText.textContent = (app.name || "Deze app") + " uit het overzicht halen?";
    confirmBack.hidden = false;
    document.getElementById("confirmCancel").focus();
  }

  function hideApp(id) {
    var hidden = idList(HIDDEN_KEY);
    if (hidden.indexOf(id) < 0) hidden.push(id);
    writeJson(HIDDEN_KEY, hidden);
    writeJson(ADDED_KEY, idList(ADDED_KEY).filter(function (item) { return item !== id; }));
    writeJson(ORDER_KEY, orderAfterHide(savedOrder() || arranged().map(function (app) { return app.id; }), id) || []);
    refreshApps();
    renderChips();
    render();
    toast("Uit het overzicht.");
  }

  function showApp(id) {
    writeJson(HIDDEN_KEY, idList(HIDDEN_KEY).filter(function (item) { return item !== id; }));
    var added = idList(ADDED_KEY);
    if (added.indexOf(id) < 0) added.push(id);
    writeJson(ADDED_KEY, added);
    refreshApps();
    var ids = orderAfterAdd(arranged().map(function (app) { return app.id; }), id);
    writeJson(ORDER_KEY, ids);
    refreshApps();
    renderChips();
    render();
  }

  function fillAddPick() {
    var present = {};
    apps.forEach(function (app) { present[app.id] = true; });
    var list = library().filter(function (app) { return app.source !== "custom"; });
    var shown = list.filter(function (app) { return present[app.id]; }).length;
    document.getElementById("addCount").textContent = catalogCountLine(list.length, shown);
    addPick.replaceChildren();
    var blank = document.createElement("option");
    blank.value = "";
    blank.textContent = "Kies een app";
    addPick.appendChild(blank);
    groupCatalog(list).forEach(function (group) {
      var box = document.createElement("optgroup");
      box.label = group.name;
      group.apps.forEach(function (app) {
        var option = document.createElement("option");
        var on = !!present[app.id];
        option.value = app.id;
        option.textContent = addOptionLabel(app, on);
        option.disabled = on;
        box.appendChild(option);
      });
      addPick.appendChild(box);
    });
    var own = document.createElement("option");
    own.value = "__eigen__";
    own.textContent = "Eigen link";
    addPick.appendChild(own);
    customFields.hidden = true;
    addName.value = "";
    addUrl.value = "";
  }

  function openAdd() {
    if (editing) exitEdit();
    removing = false;
    closeTileMenu();
    fillAddPick();
    addBack.hidden = false;
    addPick.focus();
    render();
  }

  addPick.addEventListener("change", function () {
    customFields.hidden = addPick.value !== "__eigen__";
  });

  document.getElementById("addCancel").addEventListener("click", closeSheets);
  document.getElementById("confirmCancel").addEventListener("click", closeSheets);
  addBack.addEventListener("click", function (event) {
    if (event.target === addBack) closeSheets();
  });
  confirmBack.addEventListener("click", function (event) {
    if (event.target === confirmBack) closeSheets();
  });
  document.getElementById("confirmOk").addEventListener("click", function () {
    var id = pendingRemove;
    closeSheets();
    if (id) hideApp(id);
  });

  addForm.addEventListener("submit", function (event) {
    event.preventDefault();
    var pick = addPick.value;
    if (pick === "__eigen__") {
      var name = addName.value.trim();
      var url = safeHttp(addUrl.value.trim());
      if (!name) { toast("Vul een naam in."); return; }
      if (!url) { toast("Gebruik een http(s)-adres."); return; }
      var custom = {
        id: "eigen-" + Date.now().toString(36),
        name: name,
        description: "Eigen link",
        category: "Overig",
        emoji: "🔗",
        icon: "",
        href: url,
        url: url,
        color: "#7C3AED",
        colorEnd: "#4C1D95",
        addedAt: new Date().toISOString().slice(0, 10),
        source: "custom"
      };
      var list = customs();
      list.push(custom);
      writeJson(CUSTOM_KEY, list);
      closeSheets();
      showApp(custom.id);
      toast(name + " staat erbij.");
      return;
    }
    if (!pick || !libraryApp(pick)) { toast("Kies een app."); return; }
    if (byId(pick)) { toast("Die staat al in je overzicht."); return; }
    var chosen = libraryApp(pick);
    closeSheets();
    showApp(pick);
    toast((chosen.name || "App") + " staat erbij.");
  });

  addBtn.addEventListener("click", openAdd);

  document.addEventListener("click", function (event) {
    if (menuArmed) return;
    if (!event.target.closest(".tile-menu")) closeTileMenu();
  });

  document.addEventListener("keydown", function (event) {
    if (event.key !== "Escape") return;
    if (!confirmBack.hidden || !addBack.hidden) { closeSheets(); return; }
    if (document.querySelector(".tile-menu")) { closeTileMenu(); return; }
    if (removing) { removing = false; render(); }
  });

  function keepApp(app) {
    return app && typeof app.name === "string" && typeof app.id === "string" && (safeHttp(app.href) || safeHttp(app.url));
  }

  Promise.all([
    fetch("apps.json?v=9", { cache: "no-store" }).then(function (res) {
      if (!res.ok) throw new Error("apps.json " + res.status);
      return res.json();
    }),
    fetch("catalog.json?v=9", { cache: "no-store" }).then(function (res) {
      return res.ok ? res.json() : { apps: [] };
    }).catch(function () { return { apps: [] }; })
  ]).then(function (pair) {
      catalog = (pair[0] && pair[0].apps || []).filter(keepApp);
      fullCatalog = (pair[1] && pair[1].apps || []).filter(keepApp);
      if (!fullCatalog.length) fullCatalog = catalog.slice();
      refreshApps();
      renderChips();
      render();
    })
    .catch(function () {
      errorEl.hidden = false;
      statusEl.textContent = "Het overzicht kon niet geladen worden.";
    });

  window.addEventListener("pagehide", function () {
    if (drag) cancelDrag();
    editing = false;
  });

  window.addEventListener("pageshow", function () {
    if (apps.length) render();
  });

  if ("serviceWorker" in navigator) {
    var swReload = false;
    navigator.serviceWorker.addEventListener("controllerchange", function () {
      if (swReload) return;
      swReload = true;
      location.reload();
    });
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("./sw.js", { scope: "./", updateViaCache: "none" }).then(function (reg) {
        reg.update();
      }).catch(function () {});
    });
  }
})();
