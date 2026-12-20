(function () {
  "use strict";
  var L = window.KnipselmapLogic;
  var CFG = window.KNIPSELMAP_CONFIG || {};
  var SETTINGS_KEY = "knipselmap-settings";
  var DEMO_KEY = "knipselmap-demo";
  var $ = function (id) { return document.getElementById(id); };
  var main = $("main");
  var state = {
    items: [],
    detail: null,
    platform: "",
    onlyFav: false,
    q: "",
    searchPlatform: "",
    searchCategory: "",
    videoOnly: false,
    searchHits: null,
    searchTotal: 0,
    searching: false,
    searchError: "",
    focusSearch: false,
    loading: false,
    demo: false,
    factOpen: false,
    menu: false,
    rowMenu: null,
    confirmId: null,
    onlyChecked: false,
    statusInfo: null,
    fresh: {},
    sawReady: null,
    folderAuto: { "israel-gaza": true },
    folderForm: null,
    folderDelete: null,
    importText: "",
    importInfo: "",
    media: {},
    loadError: "",
    loaded: false
  };
  var toastTimer = null;

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }
  function safeHref(url) {
    try {
      var u = new URL(String(url || ""));
      if (u.protocol === "https:" || u.protocol === "http:") return u.href;
    } catch (e) {}
    return "";
  }
  function toast(msg) {
    var el = $("toast");
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, 2800);
  }
  function settings() {
    var s = {};
    try { s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}") || {}; }
    catch (e) { s = {}; }
    var api = L.resolveApiUrl(CFG.API_URL);
    var saved = String(s.api || "").trim().replace(/\/$/, "");
    if (saved && saved !== api) {
      try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify({
          api: api,
          key: String(s.key || ""),
          mediaBase: s.mediaBase || ""
        }));
        localStorage.removeItem("knipselmap-cache");
      } catch (e) {}
    }
    return { api: api, key: String(s.key || ""), mediaBase: s.mediaBase || "" };
  }
  function saveSettings(next) {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
  }
  function configured() {
    return !!settings().api;
  }
  function apiHeaders() {
    var s = settings();
    var headers = {};
    if (s.key) headers["X-Knipselmap-Key"] = s.key;
    return headers;
  }
  function demoOn() {
    try { return localStorage.getItem(DEMO_KEY) === "1"; } catch (e) { return false; }
  }
  function setDemo(on) {
    try { localStorage.setItem(DEMO_KEY, on ? "1" : "0"); } catch (e) {}
    state.demo = !!on;
  }

  function route() {
    var raw = (location.hash || "#/inbox").replace(/^#\/?/, "");
    var path = raw.split("?")[0];
    var bits = path.split("/").filter(Boolean);
    return {
      name: bits[0] || "inbox",
      id: bits[1] ? decodeURIComponent(bits[1]) : "",
      rest: bits[2] || ""
    };
  }
  function go(hash) { if (location.hash !== hash) location.hash = hash; else render(); }

  function formatWhen(item) {
    if (item.capturedAt && String(item.capturedAt).indexOf("Z") < 0 && item.source === "whatsapp") {
      return L.formatStamp(item.capturedAt);
    }
    var iso = item.publishedAt || item.capturedAt || item.createdAt;
    if (!iso) return "";
    var local = L.formatStamp(iso);
    if (local && String(iso).indexOf("Z") < 0 && String(iso).indexOf("+") < 0) return local;
    var d = new Date(iso);
    if (isNaN(d.getTime())) return local || String(iso);
    return new Intl.DateTimeFormat("nl-NL", {
      timeZone: "Europe/Amsterdam", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit"
    }).format(d);
  }

  function api(method, path, body) {
    var base = settings().api;
    var opt = { method: method, headers: apiHeaders(), cache: "no-store" };
    if (body != null) {
      opt.headers["Content-Type"] = "application/json";
      opt.body = JSON.stringify(body);
    }
    return fetch(base + path, opt).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (data) {
        if (!r.ok) {
          var httpErr = new Error(data.error || ("HTTP " + r.status));
          httpErr.http = true;
          throw httpErr;
        }
        return data;
      });
    }).catch(function (err) {
      if (err && err.http) throw err;
      throw new Error("Kan je Mac mini niet bereiken. Staat Tailscale aan?");
    });
  }

  function loadItems() {
    if (state.demo) {
      state.items = L.demoItems();
      state.loading = false;
      state.loadError = "";
      state.loaded = true;
      return Promise.resolve(state.items);
    }
    if (!configured()) {
      state.items = [];
      state.loaded = false;
      state.loadError = "Kan je Mac mini niet bereiken. Staat Tailscale aan?";
      return Promise.reject(new Error(state.loadError));
    }
    state.loading = true;
    return api("GET", "/api/items").then(function (data) {
      state.items = data.items || [];
      state.loading = false;
      state.loadError = "";
      state.loaded = true;
      noteFresh(state.items);
      try { localStorage.setItem("knipselmap-cache", JSON.stringify(state.items)); } catch (e) {}
      return state.items;
    }, function (err) {
      state.loading = false;
      var message = (err && err.message) || "Kan je Mac mini niet bereiken. Staat Tailscale aan?";
      try {
        var cached = JSON.parse(localStorage.getItem("knipselmap-cache") || "[]");
        if (Array.isArray(cached) && cached.length) {
          state.items = cached;
          state.loaded = true;
          state.loadError = "Offline — laatste archief op dit toestel.";
          return state.items;
        }
      } catch (e) {}
      state.items = [];
      state.loaded = false;
      state.loadError = message;
      throw err;
    });
  }

  function findItem(id) {
    for (var i = 0; i < state.items.length; i++) if (state.items[i].id === id) return state.items[i];
    return null;
  }
  function upsert(item) {
    var found = false;
    state.items = state.items.map(function (it) {
      if (it.id !== item.id) return it;
      found = true;
      return item;
    });
    if (!found) state.items.unshift(item);
    if (state.detail && state.detail.id === item.id) state.detail = item;
  }

  function inboxCount() {
    return state.items.filter(function (it) {
      return !it.category || it.status === "queued" || it.status === "processing" || (it.status === "failed" && !it.category);
    }).length;
  }

  function filtered(list) {
    return list.filter(function (it) {
      if (state.platform && it.platform !== state.platform) return false;
      if (state.onlyFav && !it.favorite) return false;
      if (state.onlyChecked && !(it.factcheck && it.factcheck.status === "done")) return false;
      return true;
    });
  }

  function chipRow() {
    var plats = ["", "x", "instagram", "facebook", "youtube", "tiktok", "web"];
    return '<div class="filters" role="group" aria-label="Filters">' + plats.map(function (id) {
      var label = id ? L.platformLabel(id) : "Alles";
      var on = state.platform === id;
      return '<button type="button" class="chip" data-act="platform" data-id="' + esc(id) + '" aria-pressed="' + (on ? "true" : "false") + '">' + esc(label) + "</button>";
    }).join("") +
      '<button type="button" class="chip" data-act="favfilter" aria-pressed="' + (state.onlyFav ? "true" : "false") + '">Favorieten</button>' +
      '<button type="button" class="chip" data-act="checkedfilter" aria-pressed="' + (state.onlyChecked ? "true" : "false") + '">Gefactcheckt</button></div>';
  }

  function originalHref(item) {
    return safeHref(item && item.url);
  }
  function playLink(href, inner, label) {
    if (!href) return inner;
    return '<a class="media-link" href="' + esc(href) + '" target="_blank" rel="noopener noreferrer" aria-label="' + esc(label || "Open het origineel") + '">' +
      inner + '<span class="play" aria-hidden="true"></span></a>';
  }
  function setHeading(text, href) {
    var el = $("title");
    if (href) {
      el.innerHTML = '<a class="title-link" href="' + esc(href) + '" target="_blank" rel="noopener noreferrer">' + esc(text) + "</a>";
    } else el.textContent = text;
  }

  function rowHtml(it, queueIndex, marks) {
    var title = it.title || it.url || "Zonder titel";
    var snippet = (marks && it.matchSnippet) || it.previewDescription || it.summary || "";
    var titleHtml = marks ? highlight(title, marks) : esc(title);
    var snippetHtml = snippet ? (marks ? highlight(snippet, marks) : esc(snippet)) : "";
    var bits = [L.platformLabel(it.platform), formatWhen(it)];
    if (it.category) {
      var cat = L.categoryById(it.category);
      if (cat) bits.push(cat.name);
    } else if (it.suggestion && L.categoryById(it.suggestion.id)) {
      bits.push("voorstel: " + L.categoryById(it.suggestion.id).name);
    }
    var pill = "";
    if (typeof queueIndex === "number") pill = queuePill(it, queueIndex);
    else if (it.status && it.status !== "ready") bits.push(L.statusLabel(it.status));
    if (state.fresh && state.fresh[it.id] && it.status === "ready" && !it.category) pill += '<span class="pill nieuw">Nieuw</span>';
    var href = originalHref(it);
    var badge = scoreBadge(it.factcheck, true);
    var icon = it.hasThumb
      ? playLink(href, '<img class="thumb" alt="" data-media="' + esc(it.id) + '" data-kind="thumb" data-rev="' + esc(it.rev || 1) + '">', "Open het origineel")
      : '<span class="mark" aria-hidden="true">' + esc(L.platformEmoji(it.platform)) + "</span>";
    var titleLink = (!it.hasThumb && href)
      ? '<a class="row-title title-link" href="' + esc(href) + '" target="_blank" rel="noopener noreferrer">' + titleHtml + "</a>"
      : "";
    return '<div class="row">' + icon +
      '<div class="row-main">' + titleLink +
      '<button type="button" class="row-text" data-act="open" data-id="' + esc(it.id) + '">' +
      (titleLink ? "" : '<span class="row-title">' + titleHtml + "</span>") +
      (snippetHtml ? '<span class="row-snippet">' + snippetHtml + "</span>" : "") +
      '<span class="meta">' + esc(bits.join(" · ")) + (pill ? " " + pill : "") + "</span>" +
      "</button></div>" +
      '<button type="button" class="star' + (badge ? " has-score" : "") + '" data-act="fav" data-id="' + esc(it.id) + '" aria-pressed="' + (it.favorite ? "true" : "false") + '" aria-label="' + (it.favorite ? "Uit favorieten" : "Favoriet") + '">' +
      (it.favorite ? "★" : "☆") + badge + "</button>" +
      '<button type="button" class="row-more" data-act="rowmenu" data-id="' + esc(it.id) + '" aria-expanded="' + (state.rowMenu === it.id ? "true" : "false") + '" aria-label="Acties">⋯</button>' +
      '<span class="chev" aria-hidden="true">›</span></div>';
  }

  function group(title, items) {
    if (!items.length) return "";
    return '<h2 class="section-title">' + esc(title) + " (" + items.length + ")</h2>" +
      '<div class="list">' + items.map(function (it) { return rowHtml(it); }).join("") + "</div>";
  }

  function queueItems() {
    return state.items.filter(function (it) {
      return it.status === "queued" || it.status === "processing";
    }).sort(function (a, b) {
      var ap = a.status === "processing" ? 0 : 1;
      var bp = b.status === "processing" ? 0 : 1;
      if (ap !== bp) return ap - bp;
      return String(a.createdAt || "").localeCompare(String(b.createdAt || ""));
    });
  }
  function queuePill(it, index) {
    if (it.status === "processing") return '<span class="pill work"><span class="spin" aria-hidden="true"></span>Wordt verwerkt</span>';
    return '<span class="pill wait">Wacht #' + (index + 1) + "</span>";
  }
  function clock(iso) {
    if (!iso) return "";
    var d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    return new Intl.DateTimeFormat("nl-NL", {
      timeZone: "Europe/Amsterdam", hour: "2-digit", minute: "2-digit"
    }).format(d);
  }
  function syncLine() {
    var info = state.statusInfo || {};
    var sync = clock(info.lastSyncAt) || "nog niet";
    var line = '<p class="meta sync-line">Laatst opgehaald uit WhatsApp: ' + esc(sync) + "</p>";
    var worker = clock(info.workerAt);
    if (worker) line += '<p class="meta sync-line">Worker het laatst actief: ' + esc(worker) + "</p>";
    return line;
  }
  function readFresh() {
    try {
      var ids = JSON.parse(localStorage.getItem("knipselmap-fresh") || "[]");
      var map = {};
      if (Array.isArray(ids)) ids.forEach(function (id) { map[id] = 1; });
      return map;
    } catch (e) { return {}; }
  }
  function writeFresh(map) {
    try { localStorage.setItem("knipselmap-fresh", JSON.stringify(Object.keys(map))); } catch (e) {}
  }
  function noteFresh(items) {
    if (!state.freshReady) {
      state.fresh = readFresh();
      state.freshReady = true;
    }
    var fresh = state.fresh;
    if (state.sawReady) {
      items.forEach(function (it) {
        if (it.status === "ready" && !it.category && !state.sawReady[it.id]) fresh[it.id] = 1;
      });
    }
    var saw = {};
    items.forEach(function (it) {
      if (it.status === "ready" && !it.category) saw[it.id] = 1;
    });
    Object.keys(fresh).forEach(function (id) { if (!saw[id]) delete fresh[id]; });
    state.sawReady = saw;
    state.fresh = fresh;
    writeFresh(fresh);
  }
  function markOpened(id) {
    if (!state.fresh || !state.fresh[id]) return;
    delete state.fresh[id];
    writeFresh(state.fresh);
  }

  function paintInbox() {
    var items = filtered(state.items);
    var queue = queueItems();
    var failed = items.filter(function (it) { return it.status === "failed" && !it.category; });
    var todo = items.filter(function (it) { return it.status === "ready" && !it.category; });
    var rest = items.filter(function (it) {
      return it.status !== "failed" && it.status !== "queued" && it.status !== "processing" && it.category;
    });
    var queueBlock = queue.length
      ? '<h2 class="section-title">Wachtrij (' + queue.length + ")</h2>" +
        '<div class="list">' + queue.map(function (it, i) { return rowHtml(it, i); }).join("") + "</div>"
      : '<p class="queue-empty">Wachtrij is leeg</p>';
    var body = queueBlock + syncLine() +
      group("Mislukt", failed) + group("Te sorteren", todo);
    if (!state.platform && !state.onlyFav && rest.length) {
      body += '<p class="banner">De rest staat in de mappen. Hier blijven alleen knipsels zonder map, plus wat nog binnenkomt.</p>';
    } else body += group("In deze filter", rest);
    body += '<form class="card paste" id="pasteForm">' +
      '<label class="field">Link plakken<input type="url" name="url" inputmode="url" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="https://…" required></label>' +
      '<label class="field">Notitie, optioneel<input type="text" name="note" maxlength="500" placeholder="Korte eigen notitie"></label>' +
      '<button class="btn" type="submit">Bewaar link</button></form>' +
      '<p class="banner">Of deel een bericht via de Opdracht <strong>Knipselmap</strong> in het deelmenu. De Mac Mini bewaart daarna de inhoud.</p>';
    if (!items.length && !queue.length) body += '<p class="empty">Nog niets te sorteren. Plak een link, of deel er een vanuit X, Instagram of een andere app.</p>';
    return body;
  }

  var FOLDER_ORDER_KEY = "knipselmap-folder-order";
  function savedFolderIds() {
    try {
      var parsed = JSON.parse(localStorage.getItem(FOLDER_ORDER_KEY) || "[]");
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) { return []; }
  }
  function saveFolderOrder(ids) {
    try { localStorage.setItem(FOLDER_ORDER_KEY, JSON.stringify(ids)); } catch (e) {}
  }
  function orderedCategories() {
    return L.orderCategories(savedFolderIds());
  }

  var FOLDER_ICONS = ["📁", "🎩", "🍳", "🌱", "🎵", "📚", "🏠", "⚽", "💡", "⭐"];
  var DEMO_FOLDERS_KEY = "knipselmap-demo-folders";

  function readDemoFolders() {
    try {
      var parsed = JSON.parse(localStorage.getItem(DEMO_FOLDERS_KEY) || "[]");
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) { return []; }
  }
  function writeDemoFolders(list) {
    try { localStorage.setItem(DEMO_FOLDERS_KEY, JSON.stringify(list || [])); } catch (e) {}
    L.setExtraCategories(list || []);
  }
  function applyFolderRows(rows) {
    var custom = [];
    (rows || []).forEach(function (row) {
      if (!row || !row.custom) return;
      custom.push({
        id: row.id,
        name: row.name,
        icon: row.icon || row.emoji || "📁",
        emoji: row.emoji || row.icon || "📁",
        keywords: row.keywords || [],
        custom: true
      });
    });
    L.setExtraCategories(custom);
  }

  function paintFolders() {
    var tiles = orderedCategories().map(function (cat) {
      var n = state.items.filter(function (it) { return it.category === cat.id; }).length;
      return '<button type="button" class="tile" data-act="map" data-id="' + esc(cat.id) + '">' +
        '<span class="emoji" aria-hidden="true">' + cat.emoji + '</span>' +
        '<span class="name">' + esc(cat.name) + '</span>' +
        '<span class="count">' + n + (n === 1 ? " knipsel" : " knipsels") + "</span></button>";
    }).join("");
    var loose = state.items.filter(function (it) { return !it.category; }).length;
    return '<div class="folder-bar">' +
      '<p class="folder-hint">Houd vast en sleep om te ordenen.</p>' +
      '<button type="button" class="btn folder-new" data-act="folder-new">+ Nieuwe map</button>' +
      "</div>" +
      '<div class="grid" id="folderGrid">' + tiles + "</div>" +
      (loose ? '<button type="button" class="btn-ghost" data-act="nav" data-go="#/inbox">' + loose + " nog te sorteren</button>" : "");
  }

  function folderFormHtml() {
    var form = state.folderForm;
    if (!form) return "";
    var icon = form.icon || "📁";
    var picks = FOLDER_ICONS.map(function (emoji) {
      return '<button type="button" class="emoji-pick' + (emoji === icon ? " on" : "") + '" data-act="folder-icon" data-icon="' + emoji + '" aria-label="Icoon ' + emoji + '">' + emoji + "</button>";
    }).join("");
    return '<div class="confirm-back">' +
      '<form class="confirm folder-form" id="folderForm" role="dialog" aria-modal="true" aria-labelledby="folderFormTitle">' +
      '<p id="folderFormTitle">' + (form.id ? "Map bewerken" : "Nieuwe map") + "</p>" +
      '<label class="field">Naam<input type="text" name="name" maxlength="40" required value="' + esc(form.name || "") + '" placeholder="Bijvoorbeeld Tuin"></label>' +
      '<div class="field"><span>Icoon</span><div class="emoji-row">' + picks + "</div>" +
      '<input type="text" name="icon" maxlength="16" value="' + esc(icon) + '" aria-label="Eigen icoon"></div>' +
      '<label class="field">Trefwoorden, optioneel<input type="text" name="keywords" maxlength="400" value="' + esc(form.keywords || "") + '" placeholder="tuin, moestuin, zaaien">' +
      '<span class="hint">Komma ertussen. Leeg laten is prima: dan stel je de map zelf voor.</span></label>' +
      '<div class="confirm-actions">' +
      '<button type="button" data-act="folder-cancel">Annuleren</button>' +
      '<button type="submit" class="btn">Opslaan</button>' +
      "</div></form></div>";
  }

  function folderDeleteHtml() {
    if (!state.folderDelete) return "";
    var cat = L.categoryById(state.folderDelete);
    var name = cat ? cat.name : "deze map";
    return '<div class="confirm-back">' +
      '<div class="confirm" role="dialog" aria-modal="true" aria-labelledby="folderDeleteText">' +
      '<p id="folderDeleteText">Map “' + esc(name) + '” verwijderen? De knipsels gaan veilig naar Overig. Er gaat niets verloren.</p>' +
      '<div class="confirm-actions">' +
      '<button type="button" data-act="folder-del-no">Annuleren</button>' +
      '<button type="button" class="danger" data-act="folder-del-yes">Verwijderen</button>' +
      "</div></div></div>";
  }

  function paintMap(id) {
    var cat = L.categoryById(id);
    if (!cat) return '<p class="empty">Deze map bestaat niet.</p>';
    var items = filtered(state.items.filter(function (it) { return it.category === id; }));
    var prog = factProgress(id);
    var on = !!(state.folderAuto && state.folderAuto[id]);
    $("title").textContent = cat.name;
    $("sub").textContent = cat.blurb;
    var body = items.length
      ? '<div class="list">' + items.map(function (it) { return rowHtml(it); }).join("") + "</div>"
      : (state.loadError ? "" : '<p class="empty">Nog niets in ' + esc(cat.name) + ".</p>");
    var manage = cat.custom
      ? '<div class="btn-row folder-manage">' +
        '<button type="button" class="btn-ghost" data-act="folder-edit" data-id="' + esc(id) + '">Bewerken</button>' +
        '<button type="button" class="btn-ghost danger-text" data-act="folder-del" data-id="' + esc(id) + '">Verwijderen</button>' +
        "</div>"
      : "";
    return manage +
      '<label class="auto-fact"><input type="checkbox" id="autoFact" data-id="' + esc(id) + '"' + (on ? " checked" : "") + "> Automatisch fact-checken</label>" +
      '<p class="meta">Fact-checks: ' + prog.done + "/" + prog.total + " klaar</p>" +
      chipRow() + body;
  }
  function loadBanner() {
    if (!state.loadError) return "";
    return '<p class="banner bad">' + esc(state.loadError) + "</p>";
  }
  function factProgress(id) {
    var rows = state.items.filter(function (it) { return it.category === id && it.status === "ready"; });
    var done = rows.filter(function (it) { return it.factcheck && it.factcheck.status === "done"; }).length;
    return { done: done, total: rows.length };
  }

  function foldIndex(raw) {
    raw = String(raw || "");
    var folded = "";
    var map = [];
    for (var i = 0; i < raw.length; i++) {
      var ch = raw.charAt(i);
      var piece = (ch === "\u0133" || ch === "\u0132") ? "ij" : ch.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
      for (var k = 0; k < piece.length; k++) {
        folded += piece.charAt(k);
        map.push(i);
      }
    }
    return { folded: folded, map: map };
  }
  function fold(value) { return foldIndex(value).folded; }
  function searchWords(q) {
    return fold(q).split(/\s+/).map(function (word) {
      return word.replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, "");
    }).filter(Boolean).slice(0, 12);
  }
  function highlight(text, words) {
    var raw = String(text || "");
    if (!raw || !words || !words.length) return esc(raw);
    var info = foldIndex(raw);
    var ranges = [];
    words.forEach(function (word) {
      if (!word) return;
      var from = 0;
      while (from < info.folded.length) {
        var at = info.folded.indexOf(word, from);
        if (at < 0) break;
        var start = info.map[at];
        var endAt = info.map[Math.min(info.map.length - 1, at + word.length - 1)];
        if (start != null && endAt != null) ranges.push([start, endAt + 1]);
        from = at + Math.max(word.length, 1);
      }
    });
    if (!ranges.length) return esc(raw);
    ranges.sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
    var merged = [];
    ranges.forEach(function (r) {
      var last = merged[merged.length - 1];
      if (!last || r[0] > last[1]) merged.push([r[0], r[1]]);
      else last[1] = Math.max(last[1], r[1]);
    });
    var out = "";
    var cursor = 0;
    merged.forEach(function (r) {
      out += esc(raw.slice(cursor, r[0])) + "<mark>" + esc(raw.slice(r[0], r[1])) + "</mark>";
      cursor = r[1];
    });
    return out + esc(raw.slice(cursor));
  }
  function isVideoItem(it) {
    var files = (it && it.mediaFiles) || [];
    if (files.some(function (file) { return file && file.kind === "video"; })) return true;
    var platform = String((it && it.platform) || "");
    if (platform === "youtube" || platform === "tiktok") return true;
    return /\/(reels?|shorts|watch|video)(\/|$|\?)/i.test(String((it && it.url) || ""));
  }
  function localSnippet(it, words) {
    var fields = [it.previewDescription, it.summary, it.text, it.transcript, it.note, it.author, it.title];
    var i;
    for (i = 0; i < fields.length; i++) {
      var raw = String(fields[i] || "").trim();
      if (!raw) continue;
      if (!words.length) return raw.slice(0, 140);
      if (!words.some(function (word) { return fold(raw).indexOf(word) >= 0; })) continue;
      var info = foldIndex(raw);
      var at = -1;
      var len = 0;
      words.forEach(function (word) {
        var found = info.folded.indexOf(word);
        if (found >= 0 && (at < 0 || found < at)) { at = found; len = word.length; }
      });
      if (at < 0) continue;
      var start = info.map[at];
      var end = info.map[Math.min(info.map.length - 1, at + Math.max(len, 1) - 1)] + 1;
      var from = Math.max(0, start - 48);
      var to = Math.min(raw.length, end + 72);
      var slice = raw.slice(from, to).replace(/\s+/g, " ").trim();
      return (from > 0 ? "…" : "") + slice + (to < raw.length ? "…" : "");
    }
    return it.previewDescription || it.summary || "";
  }
  function localHits() {
    var words = searchWords(state.q);
    var list = state.items.filter(function (it) {
      if (state.searchPlatform && it.platform !== state.searchPlatform) return false;
      if (state.searchCategory && it.category !== state.searchCategory) return false;
      if (state.videoOnly && !isVideoItem(it)) return false;
      if (!words.length) return true;
      var blob = fold([it.title, it.author, it.previewDescription, it.note, it.summary, it.text, it.transcript, it.url, it.platform, it.category, it.haystack].join("\n"));
      return words.every(function (word) { return blob.indexOf(word) >= 0; });
    });
    list.sort(function (a, b) {
      var at = words.length && words.every(function (word) { return fold(a.title).indexOf(word) >= 0; });
      var bt = words.length && words.every(function (word) { return fold(b.title).indexOf(word) >= 0; });
      if (at !== bt) return at ? -1 : 1;
      return String(b.createdAt || b.capturedAt || "").localeCompare(String(a.createdAt || a.capturedAt || ""));
    });
    return list.map(function (it) {
      return Object.assign({}, it, { matchSnippet: localSnippet(it, words) });
    });
  }
  function searchResultItems() {
    if (state.demo || !configured()) {
      var list = localHits();
      state.searchTotal = list.length;
      return list;
    }
    return state.searchHits || [];
  }

  function paintSearch() {
    var words = searchWords(state.q);
    var active = !!(words.length || state.searchPlatform || state.searchCategory || state.videoOnly);
    var items = active ? searchResultItems() : [];
    var plats = ["instagram", "facebook", "x", "youtube", "tiktok", "linkedin", "threads", "reddit", "web"];
    var filters = '<div class="search-filters">' +
      '<select id="searchPlatform" aria-label="Platform">' +
      '<option value="">Alle platforms</option>' +
      plats.map(function (id) {
        return '<option value="' + esc(id) + '"' + (state.searchPlatform === id ? " selected" : "") + ">" + esc(L.platformLabel(id)) + "</option>";
      }).join("") +
      "</select>" +
      '<select id="searchCategory" aria-label="Map">' +
      '<option value="">Alle mappen</option>' +
      orderedCategories().map(function (cat) {
        return '<option value="' + esc(cat.id) + '"' + (state.searchCategory === cat.id ? " selected" : "") + ">" + esc(cat.name) + "</option>";
      }).join("") +
      "</select>" +
      '<button type="button" class="chip" data-act="videofilter" aria-pressed="' + (state.videoOnly ? "true" : "false") + '">Alleen video\'s</button>' +
      "</div>";
    var body = "";
    if (!active) body = '<p class="empty">Typ een woord. Gezocht wordt in titel, tekst, transcript, auteur en factcheck.</p>';
    else if (state.searching) body = '<p class="empty">Zoeken…</p>';
    else if (state.searchError) body = '<p class="banner bad">' + esc(state.searchError) + "</p>";
    else if (!items.length) body = '<p class="empty">Niets gevonden voor “' + esc(state.q || "deze filter") + "”.</p>";
    else {
      var count = state.searchTotal > items.length
        ? (items.length + " van " + state.searchTotal + " getoond")
        : (items.length === 1 ? "1 gevonden" : items.length + " gevonden");
      body = '<p class="meta">' + esc(count) + "</p>" +
        '<div class="list">' + items.map(function (it) { return rowHtml(it, null, words); }).join("") + "</div>";
    }
    return filters + body;
  }

  function paintFavorites() {
    var items = state.items.filter(function (it) { return it.favorite; });
    $("title").textContent = "Favorieten";
    return items.length ? '<div class="list">' + items.map(rowHtml).join("") + "</div>" : '<p class="empty">Nog geen favorieten. Tik op het sterretje bij een knipsel.</p>';
  }

  function categoryPicker(item) {
    return '<label class="field">Verplaats naar andere map<select id="moveFolder">' +
      folderOptions(item.category || "", item.suggestion && item.suggestion.id) + "</select></label>";
  }

  function recipeHtml(recipe) {
    if (!recipe) return "";
    return '<article class="card recipe"><p class="kicker">Recept</p><h2>' + esc(recipe.title || "Recept") + "</h2>" +
      (recipe.servings ? '<p class="meta">' + esc(recipe.servings) + "</p>" : "") +
      (recipe.ingredients && recipe.ingredients.length ? "<h3>Ingrediënten</h3><ul>" + recipe.ingredients.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ul>" : "") +
      (recipe.steps && recipe.steps.length ? "<h3>Stappen</h3><ol>" + recipe.steps.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ol>" : "") +
      "</article>";
  }

  function factTone(totaal) {
    var known = { klopt: 1, deels: 1, misleidend: 1, onjuist: 1, onbekend: 1 };
    return known[totaal] ? totaal : "onbekend";
  }
  function factBusy(item) {
    var st = item && item.factcheck && item.factcheck.status;
    return st === "queued" || st === "running";
  }
  function scoreBadge(fc, compact) {
    if (!fc || !fc.status) return "";
    if (fc.status === "queued") return '<span class="score bezig">wacht</span>';
    if (fc.status === "running") return '<span class="score bezig">bezig</span>';
    if (fc.status === "error") return '<span class="score onjuist">fout</span>';
    if (fc.status !== "done") return "";
    var tone = factTone(L.dutchVerdict(fc.totaal));
    if (fc.score == null) {
      return '<span class="score onbekend">' + (compact ? "onbekend" : "Niet goed te controleren") + "</span>";
    }
    var label = compact ? (fc.score + "%") : (fc.score + "% " + L.dutchVerdict(fc.totaal));
    return '<span class="score ' + tone + '">' + esc(label) + "</span>";
  }
  function factResultHtml(item) {
    var fc = item.factcheck;
    if (!fc) return "";
    if (fc.status === "done") {
      return '<p class="fact-line">' + scoreBadge(fc, false) +
        ' <a href="#/item/' + encodeURIComponent(item.id) + '/factcheck">Bekijk details</a></p>';
    }
    if (fc.status === "error") return '<p class="banner bad">' + esc(fc.error || "Factcheck mislukt.") + "</p>";
    return "";
  }
  function sourceLinks(list) {
    return (Array.isArray(list) ? list : []).map(function (src) {
      if (src == null) return "";
      if (typeof src === "string") {
        var plain = safeHref(src);
        return plain ? '<a href="' + esc(plain) + '" target="_blank" rel="noopener noreferrer">' + esc(src) + "</a>" : esc(src);
      }
      var title = src.titel || src.title || src.url || "Bron";
      var href = safeHref(src.url || "");
      if (!href) return esc(title);
      return '<a href="' + esc(href) + '" target="_blank" rel="noopener noreferrer">' + esc(title) + "</a>";
    }).filter(Boolean).join(" · ");
  }
  function verdictIcon(oordeel) {
    var map = { klopt: "✓", deels: "◐", misleidend: "⚠", onjuist: "✕", onbekend: "?" };
    return map[oordeel] || "?";
  }
  function paintFactcheck(item) {
    $("title").textContent = item.title || "Factcheck";
    $("sub").textContent = "Factcheck";
    var fc = item.factcheck;
    if (!fc) return '<p class="empty">Nog geen factcheck. Tik op Fact-check bij het knipsel.</p>';
    if (factBusy(item)) return '<p class="empty">Bezig…</p>';
    if (fc.status === "error") return '<p class="banner bad">' + esc(fc.error || "Factcheck mislukt.") + "</p>";
    if (fc.status !== "done") return '<p class="empty">Nog geen factcheck.</p>';
    var claims = (fc.claims || []).map(function (c) {
      var tone = factTone(L.dutchVerdict(c && c.oordeel));
      var links = sourceLinks(c && c.bronnen);
      return '<article class="card claim">' +
        '<p class="meta"><span class="verdict ' + tone + '" aria-hidden="true">' + verdictIcon(c && c.oordeel) + "</span> " +
        esc(L.dutchVerdict(c && c.oordeel)) + (c && c.tijd ? " · " + esc(c.tijd) : "") + "</p>" +
        '<p class="row-title">' + esc((c && c.bewering) || "") + "</p>" +
        (c && c.uitleg ? '<p class="prose">' + esc(c.uitleg) + "</p>" : "") +
        (links ? '<p class="meta">' + links + "</p>" : "") +
        "</article>";
    }).join("");
    var extra = sourceLinks(fc.extra_bronnen);
    return '<p class="fact-line">' + scoreBadge(fc, false) + "</p>" +
      (fc.onderwerp || fc.spreker ? '<p class="meta">' + esc([fc.onderwerp, fc.spreker].filter(Boolean).join(" · ")) + "</p>" : "") +
      (fc.conclusie ? '<section class="card"><p class="kicker">Conclusie</p><div class="prose">' + esc(fc.conclusie) + "</div></section>" : "") +
      (fc.framing ? '<section class="card"><p class="kicker">Kadering</p><div class="prose">' + esc(fc.framing) + "</div></section>" : "") +
      claims +
      (extra ? '<section class="card"><p class="kicker">Extra bronnen</p><p class="meta">' + extra + "</p></section>" : "");
  }

  function paintDetail(item) {
    var title = item.title || "Zonder titel";
    var href = originalHref(item);
    var hasPicture = !!(item.hasImage || item.hasThumb);
    setHeading(title, hasPicture ? "" : href);
    $("sub").textContent = L.platformLabel(item.platform) + " · " + L.statusLabel(item.status);
    var media = "";
    if (hasPicture) {
      var kind = item.hasImage ? "image" : "thumb";
      var img = '<img alt="" data-media="' + esc(item.id) + '" data-kind="' + kind + '" data-rev="' + esc(item.rev || 1) + '">';
      media = '<div class="hero-media">' + playLink(href, img, "Open het origineel") + "</div>";
    }
    var video = videoSrc(item);
    if (video) media += '<div class="hero-media"><video controls playsinline preload="metadata" src="' + esc(video) + '"></video></div>';
    else if ((item.mediaFiles || []).some(function (f) { return f.kind === "video"; })) {
      media += '<p class="banner">De video staat op de Mac Mini' + (item.localDir ? " (" + esc(item.localDir) + ")" : "") + '. Vul bij Instellingen het media-adres in (Tailscale) om hem hier af te spelen. De thumbnail en de tekst blijven wel beschikbaar.</p>';
    }
    var sug = "";
    if (item.suggestion && L.categoryById(item.suggestion.id) && item.category !== item.suggestion.id) {
      var sc = L.categoryById(item.suggestion.id);
      sug = '<p class="banner">Voorstel: <strong>' + esc(sc.name) + "</strong>" +
        (item.suggestion.reason ? " — " + esc(item.suggestion.reason) : "") + "</p>";
    }
    var warn = (item.warnings || []).map(function (w) { return '<p class="banner warn">' + esc(w) + "</p>"; }).join("");
    var err = item.error ? '<p class="banner bad">' + esc(item.error) + "</p>" : "";
    var linkOnly = !item.error && item.previousError && item.status === "ready"
      ? '<p class="meta">Alleen de link is bewaard</p>' : "";
    var href = safeHref(item.url);
    var tags = (item.tags || []).map(function (tag) {
      return '<span class="tag">' + esc(tag) + '<button type="button" data-act="deltag" data-tag="' + esc(tag) + '" aria-label="Label weghalen">×</button></span>';
    }).join("");
    var claims = (item.claims || []).length ? '<section class="card"><p class="kicker">Claims</p><ul class="claims">' +
      item.claims.map(function (c) { return "<li>" + esc(c) + "</li>"; }).join("") + "</ul></section>" : "";
    var fact = "";
    if (state.factOpen) {
      fact = '<section class="card stack"><p class="kicker">Factcheck</p>' +
        '<p class="meta">Onderzoek heeft geen veld om dit knipsel in te plakken. Kopieer of deel de prompt hieronder naar je factcheck-gesprek. De klassen A–E zijn dezelfde als in de onderzoeksrapporten.</p>' +
        '<textarea id="factText" readonly>' + esc(L.buildFactcheckPrompt(item)) + "</textarea>" +
        '<div class="btn-row"><button type="button" class="btn" data-act="copyfact">Kopieer prompt</button>' +
        '<button type="button" class="btn-ghost" data-act="sharefact">Deel…</button>' +
        '<a class="btn-ghost" style="display:grid;place-items:center;text-decoration:none" href="../onderzoek/">Open Onderzoek</a></div></section>';
    }
    var preview = item.previewDescription
      ? '<section class="card"><p class="kicker">Beschrijving</p><div class="prose">' + esc(item.previewDescription) + "</div></section>"
      : "";
    return media + preview + err + linkOnly + warn + sug + recipeHtml(item.recipe) +
      '<section class="card stack"><p class="meta">' + esc([item.author, formatWhen(item)].filter(Boolean).join(" · ")) + "</p>" +
      (href ? "" : '<p class="banner bad">Geen bruikbare link bewaard.</p>') +
      factResultHtml(item) +
      '<div class="action-bar"><button type="button" class="btn" data-act="runfact">' + (factBusy(item) ? "Bezig…" : "Factcheck") + "</button>" +
      '<button type="button" class="more-btn" data-act="menu" aria-expanded="' + (state.menu ? "true" : "false") + '" aria-label="Meer acties">⋯</button></div>' +
      (state.menu ? '<div class="menu" id="itemMenu">' +
        '<button type="button" data-act="fav" data-id="' + esc(item.id) + '">' + (item.favorite ? "★ Uit favorieten" : "☆ Favoriet") + "</button>" +
        '<button type="button" data-act="fact">Prompt kopiëren</button>' +
        '<button type="button" data-act="sharefact">Deel…</button>' +
        (item.status === "failed" || item.status === "ready" ? '<button type="button" data-act="retry">Opnieuw bewaren</button>' : "") +
        '<button type="button" data-act="del" class="danger">Verwijder</button>' +
        "</div>" : "") +
      suggestMoveHtml(item) +
      categoryPicker(item) +
      "</section>" +
      '<form class="card stack" id="editForm">' +
      '<label class="field">Titel<input type="text" name="title" maxlength="300" value="' + esc(item.title || "") + '"></label>' +
      '<label class="field">Samenvatting<textarea name="summary" maxlength="2000">' + esc(item.summary || "") + "</textarea></label>" +
      '<label class="field">Notitie<textarea name="note" maxlength="4000">' + esc(item.note || "") + "</textarea></label>" +
      '<div class="tags">' + tags + "</div>" +
      '<label class="field">Label toevoegen<input type="text" name="tag" maxlength="40" placeholder="bijvoorbeeld pasta"></label>' +
      '<button class="btn" type="submit">Bewaar wijzigingen</button></form>' +
      (item.text ? '<section class="card"><p class="kicker">Tekst</p><div class="prose">' + esc(item.text) + "</div></section>" : "") +
      (item.transcript ? '<section class="card"><p class="kicker">Transcript</p><div class="prose">' + esc(item.transcript) + "</div></section>" : "") +
      claims + fact;
  }

  function videoSrc(item) {
    var s = settings();
    if (!s.mediaBase) return "";
    var name = "";
    (item.mediaFiles || []).forEach(function (file) { if (!name && file.kind === "video") name = file.name; });
    if (!name || /[\\/]/.test(name)) return "";
    var base = String(s.mediaBase).replace(/\/$/, "");
    try { var u = new URL(base); if (u.protocol !== "http:" && u.protocol !== "https:") return ""; }
    catch (e) { return ""; }
    return base + "/media/" + encodeURIComponent(item.id) + "/" + encodeURIComponent(name) + "?k=" + encodeURIComponent(s.key || "");
  }

  function paintImport() {
    $("title").textContent = "WhatsApp importeren";
    $("sub").textContent = "Eenmalig";
    return '<section class="card stack"><p>In WhatsApp: open het gesprek met jezelf → naam bovenaan → <strong>Exporteer chat</strong> → <strong>Zonder media</strong>. Kies daarna dat bestand (.txt of .zip).</p>' +
      '<label class="field">Export<input type="file" id="importFile" accept=".txt,.zip,text/plain,application/zip"></label>' +
      (state.importInfo ? '<p class="banner">' + esc(state.importInfo) + "</p>" : "") +
      '<button type="button" class="btn" id="importGo"' + (state.importText ? "" : " disabled") + ">Zet in de wachtrij</button></section>";
  }

  function paintSettings() {
    var s = settings();
    $("title").textContent = "Instellingen";
    $("sub").textContent = state.demo ? "Voorbeeld" : "Koppeling";
    return '<form class="card stack" id="settingsForm">' +
      '<label class="field">API-adres<input type="url" name="api" inputmode="url" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="https://….vercel.app" value="' + esc(s.api || CFG.API_URL || "") + '" required></label>' +
      '<label class="field">Sleutel<input type="password" name="key" autocomplete="current-password" minlength="16" placeholder="Minimaal 16 tekens" value="' + esc(s.key || "") + '" required></label>' +
      '<label class="field">Media-adres van de Mac Mini, optioneel<input type="url" name="mediaBase" inputmode="url" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="http://100.x.x.x:8787" value="' + esc(s.mediaBase || "") + '"></label>' +
      '<button class="btn" type="submit">Bewaar en verbind</button></form>' +
      '<button type="button" class="btn-ghost" data-act="demo">' + (state.demo ? "Voorbeeld sluiten" : "Bekijk een voorbeeld") + "</button>" +
      '<button type="button" class="btn-danger" data-act="forget">Vergeet de sleutel op dit toestel</button>' +
      '<p class="banner">Op het tailnet opent Knipselmap vanzelf als Tailscale aanstaat. Een bewaarde sleutel blijft meegaan. Grote video’s blijven op de Mac Mini.</p>';
  }

  function paintMore() {
    var fav = state.items.filter(function (it) { return it.favorite; }).length;
    var bad = state.items.filter(function (it) { return it.status === "failed" && !it.category; }).length;
    return '<div class="list">' +
      '<button type="button" class="row" data-act="nav" data-go="#/favorieten"><span class="mark">★</span><span class="row-text"><span class="row-title">Favorieten</span><span class="meta">' + fav + "</span></span><span class=\"chev\">›</span></button>" +
      '<button type="button" class="row" data-act="nav" data-go="#/importeren"><span class="mark">💬</span><span class="row-text"><span class="row-title">WhatsApp importeren</span><span class="meta">Eenmalig, uit een chat-export</span></span><span class="chev">›</span></button>' +
      '<button type="button" class="row" data-act="nav" data-go="#/instellingen"><span class="mark">⚙️</span><span class="row-text"><span class="row-title">Instellingen</span><span class="meta">' + (configured() ? "API gekoppeld" : "Nog geen API") + (state.demo ? " · voorbeeld" : "") + "</span></span><span class=\"chev\">›</span></button>" +
      "</div>" +
      (bad ? '<p class="banner warn">' + bad + " knipsel(s) niet kunnen bewaren. Die staan bovenaan bij Inkomend.</p>" : "") +
      '<p class="banner">Knipselmap bewaart links die je deelt, sorteert ze in mappen en houdt tekst en een thumbnail vast als het origineel verdwijnt.</p>';
  }

  function paintSetup() {
    $("tabs").hidden = true;
    $("backBtn").hidden = true;
    $("refreshBtn").hidden = true;
    $("searchBtn").hidden = true;
    $("topSearch").hidden = true;
    $("title").textContent = "Knipselmap";
    $("sub").textContent = "Eerste keer";
    var preset = CFG.API_URL || "";
    main.innerHTML = '<section class="setup"><h2>Koppel je archief</h2>' +
      '<p>De app op deze pagina praat met een kleine privé-API. Vul het adres en de sleutel in die je bij het deployen hebt gezet. Chrome op de iPhone werkt als tab; voor een icoon: Safari → Deel → Zet op beginscherm.</p>' +
      '<form class="stack" id="settingsForm">' +
      '<label class="field">API-adres<input type="url" name="api" inputmode="url" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="https://….vercel.app" value="' + esc(preset) + '" required></label>' +
      '<label class="field">Sleutel<input type="password" name="key" minlength="16" autocomplete="current-password" required></label>' +
      '<button class="btn" type="submit">Bewaar en open</button></form>' +
      '<button type="button" class="btn-ghost" data-act="demo">Bekijk een voorbeeld zonder server</button></section>';
  }

  function suggestedId(item) {
    if (!item) return "";
    var id = item.suggestedCategory || (item.suggestion && item.suggestion.id) || "";
    if (!id || id === "inbox" || id === item.category) return "";
    return L.categoryById(id) ? id : "";
  }
  function suggestMoveHtml(item) {
    var id = suggestedId(item);
    if (!id) return "";
    var cat = L.categoryById(id);
    return '<button type="button" class="suggest-move" data-act="suggestmove" data-id="' + esc(id) + '" data-item="' + esc(item.id) + '">Naar ' + esc(cat.name) + " (suggestie)</button>";
  }
  function folderOptions(current, suggestionId) {
    return '<option value="">Geen map</option>' + orderedCategories().map(function (cat) {
      var suggest = suggestionId && suggestionId === cat.id && current !== cat.id;
      return '<option value="' + esc(cat.id) + '"' + (current === cat.id ? " selected" : "") + ">" +
        cat.emoji + " " + esc(cat.name) + (suggest ? " (voorstel)" : "") + "</option>";
    }).join("");
  }
  function rowMenuHtml() {
    if (!state.rowMenu) return "";
    var item = findItem(state.rowMenu);
    if (!item) return "";
    return '<div class="row-popover" id="rowPopover" role="dialog" aria-label="Acties">' +
      (item.category === "inbox" ? suggestMoveHtml(item) : "") +
      '<label class="field">Verplaats naar map<select id="rowMove">' +
      folderOptions(item.category || "", item.suggestion && item.suggestion.id) + "</select></label>" +
      '<button type="button" class="menu-del" data-act="rowdel" data-id="' + esc(item.id) + '">Verwijderen</button></div>';
  }
  function confirmHtml() {
    if (!state.confirmId) return "";
    return '<div class="confirm-back">' +
      '<div class="confirm" role="dialog" aria-modal="true" aria-labelledby="confirmText">' +
      '<p id="confirmText">Dit knipsel verwijderen? Dit kan niet ongedaan worden gemaakt.</p>' +
      '<div class="confirm-actions">' +
      '<button type="button" data-act="confirm-no">Annuleren</button>' +
      '<button type="button" class="danger" data-act="confirm-yes">Verwijderen</button>' +
      "</div></div></div>";
  }
  function placeRowMenu() {
    var pop = $("rowPopover");
    if (!pop || !state.rowMenu) return;
    var btn = document.querySelector('[data-act="rowmenu"][data-id="' + String(state.rowMenu).replace(/"/g, "") + '"]');
    if (!btn) return;
    var rect = btn.getBoundingClientRect();
    var width = pop.offsetWidth || 260;
    var height = pop.offsetHeight || 120;
    var left = Math.max(8, Math.min(window.innerWidth - width - 8, rect.right - width));
    var top = rect.bottom + 6;
    if (top + height > window.innerHeight - 8) top = Math.max(8, rect.top - height - 6);
    pop.style.left = left + "px";
    pop.style.top = top + "px";
  }

  function showChrome(on) {
    $("tabs").hidden = !on;
    $("refreshBtn").hidden = !on;
    if (!on) {
      $("searchBtn").hidden = true;
      $("topSearch").hidden = true;
    }
  }

  function renderShell(name) {
    var map = { inbox: "Inkomend", mappen: "Mappen", zoeken: "Zoeken", meer: "Meer" };
    var roots = { inbox: 1, mappen: 1, zoeken: 1, meer: 1 };
    $("backBtn").hidden = !!roots[name];
    var searching = name === "zoeken";
    $("topSearch").hidden = !searching;
    $("searchBtn").hidden = searching || $("tabs").hidden;
    var box = $("q");
    if (box && box.value !== state.q) box.value = state.q;
    if (state.focusSearch && searching && box) {
      state.focusSearch = false;
      box.focus();
    }
    if (roots[name]) {
      $("title").textContent = "Knipselmap";
      $("sub").textContent = map[name] || "";
    }
    var buttons = $("tabs").querySelectorAll("button");
    for (var i = 0; i < buttons.length; i++) {
      var tab = buttons[i].getAttribute("data-tab");
      var current = tab === name || (name === "favorieten" && tab === "meer") || (name === "importeren" && tab === "meer") || (name === "instellingen" && tab === "meer") || (name === "map" && tab === "mappen") || (name === "item" && tab === "inbox");
      if (current) buttons[i].setAttribute("aria-current", "page");
      else buttons[i].removeAttribute("aria-current");
    }
    var inboxBtn = $("tabs").querySelector('[data-tab="inbox"]');
    if (inboxBtn) {
      var n = inboxCount();
      inboxBtn.lastChild.textContent = n ? "Inkomend (" + n + ")" : "Inkomend";
    }
  }

  var factTimer = null;
  function stopFactPoll() {
    if (factTimer) clearTimeout(factTimer);
    factTimer = null;
  }
  function armFactPoll() {
    stopFactPoll();
    var r = route();
    if (state.demo || r.name !== "item" || !r.id) return;
    if (!factBusy(state.detail)) return;
    var id = r.id;
    var rest = r.rest;
    factTimer = setTimeout(function () {
      factTimer = null;
      ensureDetail(id, true).then(function () {
        var now = route();
        if (now.name !== "item" || now.id !== id || now.rest !== rest) return;
        render();
      }, function () { armFactPoll(); });
    }, 10000);
  }

  var queueTimer = null;
  function stopQueuePoll() {
    if (queueTimer) clearTimeout(queueTimer);
    queueTimer = null;
  }
  function armQueuePoll() {
    stopQueuePoll();
    var name = route().name;
    if (name && name !== "inbox") return;
    if (state.demo || !configured() || document.visibilityState === "hidden") return;
    if (!queueItems().length) return;
    queueTimer = setTimeout(function () {
      queueTimer = null;
      if (state.rowMenu || state.confirmId || state.menu) { armQueuePoll(); return; }
      loadItems().then(function () { return loadStatus(); }).then(function () {
        if (route().name && route().name !== "inbox") return;
        render();
      }, function () { armQueuePoll(); });
    }, 15000);
  }
  var searchTimer = null;
  var searchSeq = 0;
  function scheduleSearch() {
    if (searchTimer) clearTimeout(searchTimer);
    if (state.demo || !configured()) return;
    var q = state.q;
    var platform = state.searchPlatform;
    var category = state.searchCategory;
    var video = state.videoOnly;
    if (!String(q || "").trim() && !platform && !category && !video) {
      state.searchHits = [];
      state.searchTotal = 0;
      state.searching = false;
      state.searchError = "";
      if (route().name === "zoeken") render();
      return;
    }
    state.searching = true;
    searchTimer = setTimeout(function () {
      var seq = ++searchSeq;
      var params = [];
      if (String(q || "").trim()) params.push("q=" + encodeURIComponent(String(q).trim()));
      if (platform) params.push("platform=" + encodeURIComponent(platform));
      if (category) params.push("category=" + encodeURIComponent(category));
      if (video) params.push("video=1");
      api("GET", "/api/search?" + params.join("&")).then(function (data) {
        if (seq !== searchSeq) return;
        state.searching = false;
        state.searchError = "";
        state.searchHits = data.items || [];
        state.searchTotal = data.total || 0;
        (data.items || []).forEach(upsert);
        if (route().name === "zoeken") render();
      }, function (err) {
        if (seq !== searchSeq) return;
        state.searching = false;
        state.searchHits = [];
        state.searchTotal = 0;
        state.searchError = (err && err.message) || "Zoeken lukt niet.";
        if (route().name === "zoeken") render();
      });
    }, 220);
  }

  function loadFolders() {
    if (state.demo || !configured()) return Promise.resolve();
    return api("GET", "/api/folders").then(function (data) {
      var map = { "israel-gaza": true };
      (data.folders || []).forEach(function (row) { map[row.id] = !!row.autoFactcheck; });
      state.folderAuto = map;
      applyFolderRows(data.folders || []);
    }, function () {});
  }
  var folderTimer = null;
  function stopFolderPoll() {
    if (folderTimer) clearTimeout(folderTimer);
    folderTimer = null;
  }
  function armFolderPoll() {
    stopFolderPoll();
    if (route().name !== "map" || state.demo || !configured() || document.visibilityState === "hidden") return;
    var id = route().id;
    var pending = state.items.some(function (it) {
      return it.category === id && it.factcheck && (it.factcheck.status === "queued" || it.factcheck.status === "running");
    });
    if (!pending) return;
    folderTimer = setTimeout(function () {
      folderTimer = null;
      if (state.rowMenu || state.confirmId || state.menu) { armFolderPoll(); return; }
      loadItems().then(function () {
        if (route().name !== "map" || route().id !== id) return;
        render();
      }, function () { armFolderPoll(); });
    }, 15000);
  }

  function loadStatus() {
    if (state.demo || !configured()) {
      state.statusInfo = null;
      return Promise.resolve();
    }
    return api("GET", "/api/status").then(function (data) {
      state.statusInfo = data || {};
    }, function () {});
  }

  function render() {
    stopFactPoll();
    stopQueuePoll();
    stopFolderPoll();
    var r = route();
    state.demo = demoOn() && !configured() ? true : demoOn() && r.name === "instellingen" ? state.demo : demoOn();
    if (!configured() && !demoOn() && r.name !== "instellingen") {
      paintSetup();
      return;
    }
    showChrome(true);
    renderShell(r.name);
    var html = "";
    if (state.demo && r.name !== "instellingen") {
      html += '<p class="banner warn">Voorbeeld met verzonnen knipsels. Er gaat niets naar een server. Koppel de API via Meer → Instellingen.</p>';
    }
    if (r.name === "mappen") html += paintFolders();
    else if (r.name === "map") html += paintMap(r.id);
    else if (r.name === "zoeken") html += paintSearch();
    else if (r.name === "favorieten") html += paintFavorites();
    else if (r.name === "importeren") html += paintImport();
    else if (r.name === "instellingen") html += paintSettings();
    else if (r.name === "meer") html += paintMore();
    else if (r.name === "item") {
      var page = r.rest === "factcheck" ? "factcheck" : "detail";
      if (!(state.detail && state.detail.id === r.id && state.detail._full)) {
        main.innerHTML = '<p class="empty">Laden…</p>';
      }
      ensureDetail(r.id).then(function (item) {
        var now = route();
        if (now.name !== "item" || now.id !== r.id || (now.rest === "factcheck") !== (page === "factcheck")) return;
        renderShell("item");
        main.innerHTML = (page === "factcheck" ? paintFactcheck(item) : paintDetail(item)) + confirmHtml();
        hydrateMedia();
        armFactPoll();
      }, function (err) {
        main.innerHTML = '<p class="banner bad">' + esc(err.message || "Laden mislukt") + "</p>";
      });
      return;
    } else {
      html += chipRow() + paintInbox();
    }
    if (state.loadError) html = loadBanner() + html;
    main.innerHTML = html + rowMenuHtml() + confirmHtml() + folderFormHtml() + folderDeleteHtml();
    hydrateMedia();
    placeRowMenu();
    armQueuePoll();
    armFolderPoll();
  }

  function ensureDetail(id, fresh) {
    if (state.demo) {
      var demo = findItem(id);
      if (!demo) return Promise.reject(new Error("Knipsel niet gevonden."));
      markOpened(id);
      state.detail = demo;
      return Promise.resolve(demo);
    }
    markOpened(id);
    if (!fresh && state.detail && state.detail.id === id && state.detail._full) return Promise.resolve(state.detail);
    return api("GET", "/api/items/" + encodeURIComponent(id)).then(function (data) {
      data.item._full = true;
      state.detail = data.item;
      upsert(data.item);
      return data.item;
    });
  }

  function hydrateMedia() {
    if (state.demo) return;
    var nodes = main.querySelectorAll("[data-media]");
    for (var i = 0; i < nodes.length; i++) (function (img) {
      var id = img.getAttribute("data-media");
      var kind = img.getAttribute("data-kind") || "thumb";
      var rev = img.getAttribute("data-rev") || "1";
      var key = id + ":" + kind + ":" + rev;
      if (state.media[key]) { img.src = state.media[key]; return; }
      var base = settings().api;
      fetch(base + "/api/media/" + encodeURIComponent(id) + "?kind=" + encodeURIComponent(kind) + "&v=" + encodeURIComponent(rev), {
        headers: apiHeaders()
      }).then(function (r) {
        if (!r.ok) throw new Error("geen beeld");
        return r.blob();
      }).then(function (blob) {
        var url = URL.createObjectURL(blob);
        state.media[key] = url;
        img.src = url;
      }).catch(function () {});
    })(nodes[i]);
  }

  function refresh() {
    var btn = $("refreshBtn");
    btn.classList.add("spin");
    loadItems().then(function () { return loadStatus(); }).then(function () { return loadFolders(); }).then(function () { render(); }, function (err) { toast(err.message || "Vernieuwen mislukt"); }).then(function () {
      btn.classList.remove("spin");
    });
  }

  function readForm(form) {
    var data = {};
    var elements = form.elements;
    for (var i = 0; i < elements.length; i++) {
      if (elements[i].name) data[elements[i].name] = elements[i].value;
    }
    return data;
  }

  function onPaste(form) {
    var data = readForm(form);
    var url = String(data.url || "").trim();
    try { L.canonicalUrl(url); } catch (e) { toast(e.message); return; }
    if (state.demo) { toast("Voorbeeld: er wordt niets opgeslagen"); return; }
    api("POST", "/api/intake", { url: url, note: data.note || "", source: "manual" }).then(function (res) {
      toast(res.created ? "In de wachtrij" : "Deze link stond er al");
      form.reset();
      return loadItems();
    }).then(function () { render(); }, function (err) { toast(err.message || "Bewaren mislukt"); });
  }

  function toggleFav(id) {
    var item = findItem(id) || state.detail;
    if (!item) return;
    var next = !item.favorite;
    if (state.demo) { item.favorite = next; if (state.detail && state.detail.id === id) state.detail.favorite = next; render(); return; }
    api("PATCH", "/api/items/" + encodeURIComponent(id), { favorite: next }).then(function (res) {
      res.item._full = true;
      upsert(res.item);
      render();
    }, function (err) { toast(err.message || "Opslaan mislukt"); });
  }

  function setCategory(id, itemId) {
    var target = itemId || route().id;
    var name = id && L.categoryById(id) ? L.categoryById(id).name : "geen map";
    state.rowMenu = null;
    if (state.demo) {
      var demo = findItem(target);
      if (demo) {
        demo.category = id;
        demo.categoryLocked = true;
        if (id) L.settleFiledFailure(demo);
      }
      if (state.detail && state.detail.id === target) {
        state.detail.category = id;
        state.detail.categoryLocked = true;
        if (id) L.settleFiledFailure(state.detail);
      }
      toast("Verplaatst naar " + name);
      render();
      return;
    }
    api("PATCH", "/api/items/" + encodeURIComponent(target), { category: id }).then(function (res) {
      res.item._full = true;
      upsert(res.item);
      toast("Verplaatst naar " + name);
      render();
    }, function (err) { toast(err.message || "Opslaan mislukt"); });
  }

  function saveFolderForm(form) {
    var data = readForm(form);
    var name = String(data.name || "").trim();
    if (!name) { toast("Geef de map een naam."); return; }
    var icon = String(data.icon || "").trim() || "📁";
    var keywords = String(data.keywords || "");
    var editing = state.folderForm && state.folderForm.id;
    if (state.demo || !configured()) {
      var list = readDemoFolders();
      if (editing) {
        list = list.map(function (row) {
          if (row.id !== editing) return row;
          return { id: row.id, name: name, icon: icon, emoji: icon, keywords: L.cleanKeywords(keywords), custom: true };
        });
      } else {
        var id = L.uniqueFolderId(name, list.map(function (row) { return row.id; }));
        list.push({ id: id, name: name, icon: icon, emoji: icon, keywords: L.cleanKeywords(keywords), custom: true });
      }
      writeDemoFolders(list);
      state.folderForm = null;
      toast(editing ? "Map bijgewerkt" : "Map aangemaakt");
      render();
      return;
    }
    var body = { name: name, icon: icon, keywords: keywords };
    var call = editing
      ? api("PATCH", "/api/folders/" + encodeURIComponent(editing), body)
      : api("POST", "/api/folders", body);
    call.then(function (res) {
      applyFolderRows(res.folders || []);
      state.folderForm = null;
      toast(editing ? "Map bijgewerkt" : "Map aangemaakt");
      return loadFolders();
    }).then(function () { render(); }, function (err) { toast(err.message || "Opslaan mislukt"); });
  }

  function deleteCustomFolder() {
    var id = state.folderDelete;
    state.folderDelete = null;
    if (!id) { render(); return; }
    if (state.demo || !configured()) {
      writeDemoFolders(readDemoFolders().filter(function (row) { return row.id !== id; }));
      state.items.forEach(function (it) {
        if (it.category === id) {
          it.category = "overig";
          it.categoryLocked = true;
        }
      });
      toast("Map verwijderd. Knipsels staan in Overig.");
      go("#/mappen");
      return;
    }
    api("DELETE", "/api/folders/" + encodeURIComponent(id)).then(function (res) {
      applyFolderRows(res.folders || []);
      toast("Map verwijderd. Knipsels staan in Overig.");
      return loadItems().then(function () { return loadFolders(); });
    }).then(function () { go("#/mappen"); }, function (err) { toast(err.message || "Verwijderen mislukt"); render(); });
  }

  function saveEdit(form) {
    var data = readForm(form);
    var r = route();
    var item = state.detail || findItem(r.id);
    if (!item) return;
    var tags = (item.tags || []).slice();
    var extra = String(data.tag || "").trim();
    if (extra) tags = tags.concat(extra.split(","));
    var body = { title: data.title || "", summary: data.summary || "", note: data.note || "", tags: L.normalizeTags(tags) };
    if (state.demo) {
      item.title = body.title; item.summary = body.summary; item.note = body.note; item.tags = body.tags;
      toast("Bewaard in het voorbeeld");
      render();
      return;
    }
    api("PATCH", "/api/items/" + encodeURIComponent(r.id), body).then(function (res) {
      res.item._full = true;
      upsert(res.item);
      toast("Wijzigingen bewaard");
      render();
    }, function (err) { toast(err.message || "Opslaan mislukt"); });
  }

  function removeTag(tag) {
    var item = state.detail;
    if (!item) return;
    var tags = (item.tags || []).filter(function (t) { return t !== tag; });
    if (state.demo) { item.tags = tags; render(); return; }
    api("PATCH", "/api/items/" + encodeURIComponent(item.id), { tags: tags }).then(function (res) {
      res.item._full = true;
      upsert(res.item);
      render();
    }, function (err) { toast(err.message || "Opslaan mislukt"); });
  }

  function copyFact() {
    var text = ($("factText") && $("factText").value) || L.buildFactcheckPrompt(state.detail || {});
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast("Prompt gekopieerd"); }, function () { toast("Kopiëren lukt niet, selecteer de tekst"); });
    } else toast("Selecteer de tekst en kopieer hem");
  }
  function shareFact() {
    var text = ($("factText") && $("factText").value) || L.buildFactcheckPrompt(state.detail || {});
    if (navigator.share) {
      navigator.share({ title: "Factcheck uit Knipselmap", text: text }).catch(function () {});
    } else copyFact();
  }

  function retry() {
    var id = route().id;
    if (state.demo) { toast("Voorbeeld: niets opnieuw te bewaren"); return; }
    api("POST", "/api/items/" + encodeURIComponent(id) + "/retry").then(function () {
      toast("Opnieuw in de wachtrij");
      return loadItems();
    }).then(function () { go("#/inbox"); }, function (err) { toast(err.message || "Mislukt"); });
  }

  function removeItem(id) {
    id = id || route().id;
    if (state.demo) {
      state.items = state.items.filter(function (it) { return it.id !== id; });
      if (state.detail && state.detail.id === id) state.detail = null;
      toast("Verwijderd");
      if (route().name === "item" && route().id === id) go("#/inbox");
      else render();
      return;
    }
    api("DELETE", "/api/items/" + encodeURIComponent(id)).then(function () {
      state.items = state.items.filter(function (it) { return it.id !== id; });
      if (state.detail && state.detail.id === id) state.detail = null;
      toast("Verwijderd");
      if (route().name === "item" && route().id === id) go("#/inbox");
      else render();
    }, function (err) { toast(err.message || "Verwijderen mislukt"); });
  }

  function saveSettingsForm(form) {
    var data = readForm(form);
    var check = L.validateSetup(data.api, data.key);
    if (!check.ok) { toast(check.error); return; }
    var mediaBase = String(data.mediaBase || "").trim().replace(/\/$/, "");
    saveSettings({ api: check.api, key: check.key, mediaBase: mediaBase });
    setDemo(false);
    api("GET", "/api/health").then(function () { return loadItems(); }).then(function () {
      toast("Verbonden");
      go("#/inbox");
    }, function (err) { toast(err.message || "Verbinden mislukt"); });
  }

  function handleImportFile(file) {
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      var buf = new Uint8Array(reader.result);
      var done = function (text) {
        var links = [];
        try { links = L.importFromWhatsApp(text); }
        catch (e) { toast(e.message || "Lezen mislukt"); return; }
        state.importText = text;
        state.importInfo = links.length ? (links.length + " unieke links gevonden. Tik op Zet in de wachtrij.") : "Geen links gevonden in dit bestand.";
        render();
      };
      if (L.isZip(buf)) {
        L.unzipChatText(buf).then(done, function (err) { toast(err.message || "Zip mislukt"); });
      } else {
        try { done(new TextDecoder("utf-8").decode(buf)); }
        catch (e) { toast("Tekst niet leesbaar"); }
      }
    };
    reader.readAsArrayBuffer(file);
  }

  function runImport() {
    if (!state.importText) return;
    var links = L.importFromWhatsApp(state.importText);
    if (!links.length) { toast("Geen links"); return; }
    if (state.demo) { toast("Voorbeeld: import doet niets"); return; }
    var created = 0, duplicates = 0, invalid = 0, i = 0;
    function step() {
      if (i >= links.length) {
        state.importInfo = created + " nieuw, " + duplicates + " bestonden al" + (invalid ? ", " + invalid + " overgeslagen" : "") + ".";
        state.importText = "";
        toast("Import klaar");
        loadItems().then(function () { render(); });
        return;
      }
      var chunk = links.slice(i, i + 40);
      i += 40;
      state.importInfo = "Bezig… " + Math.min(i, links.length) + " van " + links.length;
      render();
      api("POST", "/api/import", { links: chunk }).then(function (res) {
        created += res.created || 0;
        duplicates += res.duplicates || 0;
        invalid += res.invalid || 0;
        step();
      }, function (err) { toast(err.message || "Import mislukt"); });
    }
    step();
  }

  var tileDrag = { timer: null, pointerId: null, lifted: false, suppress: false, tile: null, float: null, x: 0, y: 0, ox: 0, oy: 0 };
  function clearDragTimer() {
    if (tileDrag.timer) clearTimeout(tileDrag.timer);
    tileDrag.timer = null;
  }
  function removeTileFloat() {
    if (tileDrag.float && tileDrag.float.parentNode) tileDrag.float.parentNode.removeChild(tileDrag.float);
    tileDrag.float = null;
    if (tileDrag.tile) tileDrag.tile.classList.remove("is-placeholder");
    document.documentElement.classList.remove("tile-drag");
  }
  function finishDrag(commit) {
    clearDragTimer();
    if (commit && tileDrag.lifted) {
      var grid = document.getElementById("folderGrid");
      if (grid) {
        var ids = [];
        var nodes = grid.querySelectorAll(".tile");
        for (var i = 0; i < nodes.length; i++) ids.push(nodes[i].getAttribute("data-id"));
        saveFolderOrder(ids);
      }
      tileDrag.suppress = true;
    }
    removeTileFloat();
    tileDrag.lifted = false;
    tileDrag.tile = null;
    tileDrag.pointerId = null;
  }
  function liftTile(tile, event) {
    if (tileDrag.pointerId == null || tileDrag.lifted) return;
    var rect = tile.getBoundingClientRect();
    tileDrag.lifted = true;
    tileDrag.tile = tile;
    tileDrag.ox = event.clientX - rect.left;
    tileDrag.oy = event.clientY - rect.top;
    tile.classList.add("is-placeholder");
    var float = tile.cloneNode(true);
    float.removeAttribute("data-act");
    float.classList.add("tile-float");
    float.style.width = rect.width + "px";
    float.style.height = rect.height + "px";
    float.style.left = rect.left + "px";
    float.style.top = rect.top + "px";
    document.body.appendChild(float);
    tileDrag.float = float;
    document.documentElement.classList.add("tile-drag");
    try { tile.setPointerCapture(event.pointerId); } catch (err) {}
    try { if (navigator.vibrate) navigator.vibrate(15); } catch (err2) {}
  }
  function shiftTile(clientX, clientY) {
    var grid = document.getElementById("folderGrid");
    if (!grid || !tileDrag.tile) return;
    var tiles = Array.prototype.slice.call(grid.querySelectorAll(".tile"));
    var from = tiles.indexOf(tileDrag.tile);
    var best = from;
    var bestDist = Infinity;
    for (var i = 0; i < tiles.length; i++) {
      var r = tiles[i].getBoundingClientRect();
      var cx = r.left + r.width / 2;
      var cy = r.top + r.height / 2;
      var d = (cx - clientX) * (cx - clientX) + (cy - clientY) * (cy - clientY);
      if (d < bestDist) { bestDist = d; best = i; }
    }
    if (from < 0 || best === from) return;
    var ref = tiles[best];
    if (best > from) grid.insertBefore(tileDrag.tile, ref.nextSibling);
    else grid.insertBefore(tileDrag.tile, ref);
  }
  document.addEventListener("pointerdown", function (e) {
    if (e.button != null && e.button !== 0) return;
    var tile = e.target.closest && e.target.closest("#folderGrid .tile");
    if (!tile) return;
    tileDrag.pointerId = e.pointerId;
    tileDrag.x = e.clientX;
    tileDrag.y = e.clientY;
    tileDrag.tile = tile;
    tileDrag.lifted = false;
    clearDragTimer();
    tileDrag.timer = setTimeout(function () { liftTile(tile, e); }, 500);
  });
  document.addEventListener("pointermove", function (e) {
    if (e.pointerId !== tileDrag.pointerId) return;
    var dx = e.clientX - tileDrag.x;
    var dy = e.clientY - tileDrag.y;
    if (!tileDrag.lifted) {
      if (dx * dx + dy * dy > 100) finishDrag(false);
      return;
    }
    if (e.cancelable) e.preventDefault();
    if (tileDrag.float) {
      tileDrag.float.style.left = (e.clientX - tileDrag.ox) + "px";
      tileDrag.float.style.top = (e.clientY - tileDrag.oy) + "px";
    }
    shiftTile(e.clientX, e.clientY);
  }, { passive: false });
  function endTilePointer(e) {
    if (e.pointerId !== tileDrag.pointerId) return;
    finishDrag(tileDrag.lifted);
  }
  document.addEventListener("pointerup", endTilePointer);
  document.addEventListener("pointercancel", endTilePointer);
  document.addEventListener("contextmenu", function (e) {
    if (tileDrag.lifted || tileDrag.timer) e.preventDefault();
  });
  document.addEventListener("touchmove", function (e) {
    if (tileDrag.lifted) e.preventDefault();
  }, { passive: false });
  document.addEventListener("selectstart", function (e) {
    if (tileDrag.lifted) e.preventDefault();
  });

  main.addEventListener("click", function (e) {
    if (e.target.classList && e.target.classList.contains("confirm-back")) {
      state.confirmId = null;
      state.folderForm = null;
      state.folderDelete = null;
      render();
      return;
    }
    var t = e.target.closest("[data-act]");
    if (!t || !main.contains(t)) return;
    var act = t.getAttribute("data-act");
    if (act === "open") go("#/item/" + encodeURIComponent(t.getAttribute("data-id")));
    else if (act === "fav") { e.preventDefault(); state.menu = false; toggleFav(t.getAttribute("data-id") || route().id); }
    else if (act === "platform") { state.platform = t.getAttribute("data-id") || ""; render(); }
    else if (act === "favfilter") { state.onlyFav = !state.onlyFav; render(); }
    else if (act === "map") {
      if (tileDrag.suppress) { tileDrag.suppress = false; return; }
      go("#/map/" + encodeURIComponent(t.getAttribute("data-id")));
    }
    else if (act === "nav") go(t.getAttribute("data-go"));
    else if (act === "cat") setCategory(t.getAttribute("data-id"));
    else if (act === "suggestmove") setCategory(t.getAttribute("data-id"), t.getAttribute("data-item") || route().id);
    else if (act === "deltag") removeTag(t.getAttribute("data-tag"));
    else if (act === "rowmenu") {
      e.preventDefault();
      e.stopPropagation();
      var rowId = t.getAttribute("data-id");
      state.rowMenu = state.rowMenu === rowId ? null : rowId;
      state.confirmId = null;
      render();
    }
    else if (act === "rowdel") {
      e.preventDefault();
      e.stopPropagation();
      state.confirmId = t.getAttribute("data-id");
      state.rowMenu = null;
      render();
    }
    else if (act === "confirm-yes") {
      var gone = state.confirmId;
      state.confirmId = null;
      removeItem(gone);
    }
    else if (act === "confirm-no") { state.confirmId = null; render(); }
    else if (act === "folder-new") {
      state.folderForm = { id: "", name: "", icon: "📁", keywords: "" };
      render();
    }
    else if (act === "folder-edit") {
      var editCat = L.categoryById(t.getAttribute("data-id"));
      if (!editCat || !editCat.custom) return;
      state.folderForm = {
        id: editCat.id,
        name: editCat.name,
        icon: editCat.emoji || "📁",
        keywords: (editCat.keywords || []).join(", ")
      };
      render();
    }
    else if (act === "folder-icon") {
      var iconInput = document.querySelector("#folderForm input[name=icon]");
      if (iconInput) iconInput.value = t.getAttribute("data-icon") || "📁";
      var picks = document.querySelectorAll("#folderForm .emoji-pick");
      for (var p = 0; p < picks.length; p++) picks[p].classList.toggle("on", picks[p] === t);
    }
    else if (act === "folder-cancel") { state.folderForm = null; render(); }
    else if (act === "folder-del") {
      state.folderDelete = t.getAttribute("data-id");
      render();
    }
    else if (act === "folder-del-no") { state.folderDelete = null; render(); }
    else if (act === "folder-del-yes") { deleteCustomFolder(); }
    else if (act === "menu") { state.menu = !state.menu; render(); }
    else if (act === "fact") { state.menu = false; state.factOpen = !state.factOpen; render(); }
    else if (act === "runfact") {
      if (state.demo) { toast("Voorbeeld: er gaat niets naar de factcheck."); return; }
      var factId = route().id;
      api("POST", "/api/items/" + encodeURIComponent(factId) + "/factcheck").then(function (res) {
        res.item._full = true;
        upsert(res.item);
        toast("Factcheck gestart");
        render();
      }, function (err) { toast(err.message || "Factcheck mislukt"); });
    }
    else if (act === "checkedfilter") { state.onlyChecked = !state.onlyChecked; render(); }
    else if (act === "videofilter") {
      state.videoOnly = !state.videoOnly;
      if (state.demo || !configured()) render();
      else scheduleSearch();
    }
    else if (act === "copyfact") copyFact();
    else if (act === "sharefact") { state.menu = false; shareFact(); }
    else if (act === "retry") { state.menu = false; retry(); }
    else if (act === "del") {
      state.menu = false;
      state.confirmId = route().id;
      render();
    }
    else if (act === "demo") {
      if (demoOn() && !configured()) { setDemo(false); render(); return; }
      if (demoOn()) { setDemo(false); refresh(); return; }
      setDemo(true);
      L.setExtraCategories(readDemoFolders());
      state.items = L.demoItems();
      go("#/inbox");
    } else if (act === "forget") {
      localStorage.removeItem(SETTINGS_KEY);
      setDemo(false);
      state.items = [];
      toast("Sleutel vergeten");
      go("#/inbox");
    }
  });
  main.addEventListener("submit", function (e) {
    if (e.target.id === "pasteForm") { e.preventDefault(); onPaste(e.target); }
    else if (e.target.id === "editForm") { e.preventDefault(); saveEdit(e.target); }
    else if (e.target.id === "settingsForm") { e.preventDefault(); saveSettingsForm(e.target); }
    else if (e.target.id === "folderForm") { e.preventDefault(); saveFolderForm(e.target); }
  });
  function onSearchInput() {
    var box = $("q");
    state.q = box ? box.value : "";
    state.searchError = "";
    if (state.demo || !configured()) render();
    else scheduleSearch();
  }
  $("q").addEventListener("input", onSearchInput);
  main.addEventListener("change", function (e) {
    if (e.target.id === "autoFact") {
      var folderId = e.target.getAttribute("data-id");
      var enabled = !!e.target.checked;
      if (!state.folderAuto) state.folderAuto = {};
      state.folderAuto[folderId] = enabled;
      if (state.demo) {
        toast(enabled ? "Automatisch fact-checken aan" : "Automatisch fact-checken uit");
        render();
        return;
      }
      api("PUT", "/api/folders/" + encodeURIComponent(folderId), { autoFactcheck: enabled }).then(function () {
        return loadItems();
      }).then(function () {
        toast(enabled ? "Automatisch fact-checken aan" : "Automatisch fact-checken uit");
        render();
      }, function (err) {
        state.folderAuto[folderId] = !enabled;
        toast(err.message || "Opslaan mislukt");
        render();
      });
    }
    if (e.target.id === "searchPlatform" || e.target.id === "searchCategory") {
      if (e.target.id === "searchPlatform") state.searchPlatform = e.target.value;
      else state.searchCategory = e.target.value;
      if (state.demo || !configured()) render();
      else scheduleSearch();
    }
    if (e.target.id === "moveFolder") setCategory(e.target.value);
    if (e.target.id === "rowMove") {
      var moveId = state.rowMenu;
      state.rowMenu = null;
      setCategory(e.target.value, moveId);
    }
    if (e.target.id === "importFile") handleImportFile(e.target.files && e.target.files[0]);
    if (e.target.id === "importGo") return;
  });
  main.addEventListener("click", function (e) {
    if (e.target.id === "importGo") runImport();
  });

  $("tabs").addEventListener("click", function (e) {
    var b = e.target.closest("button");
    if (!b) return;
    var tab = b.getAttribute("data-tab");
    if (tab === "zoeken") state.q = "";
    go("#/" + tab);
  });
  $("backBtn").addEventListener("click", function () {
    if (history.length > 1) history.back();
    else go("#/inbox");
  });
  $("refreshBtn").addEventListener("click", refresh);
  $("searchBtn").addEventListener("click", function () {
    state.focusSearch = true;
    go("#/zoeken");
  });
  $("themeBtn").addEventListener("click", function () {
    var cur = document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
    var next = cur === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    try { localStorage.setItem("knipselmap-theme", next); } catch (e) {}
  });
  function consumeKoppel() {
    var parsed = L.parseKoppelHash(location.hash);
    if (!parsed) return "";
    var check = L.validateSetup(parsed.api, parsed.key);
    var dest = check.ok ? "#/inbox" : "#/instellingen";
    try {
      history.replaceState(null, "", location.pathname + location.search + dest);
    } catch (e) {
      location.hash = dest;
    }
    if (!check.ok) {
      toast(check.error);
      return "bad";
    }
    var prev = settings();
    saveSettings({ api: check.api, key: check.key, mediaBase: prev.mediaBase || "" });
    setDemo(false);
    toast("Gekoppeld");
    return "ok";
  }

  function startApp() {
    state.demo = demoOn();
    if (state.demo) L.setExtraCategories(readDemoFolders());
    if (configured() || state.demo) {
      loadItems().then(function () { return loadStatus(); }).then(function () { return loadFolders(); }).then(function () { render(); }, function (err) {
        render();
        toast(err.message || "Laden mislukt");
      });
    } else render();
  }

  window.addEventListener("hashchange", function () {
    state.factOpen = false;
    state.menu = false;
    state.rowMenu = null;
    state.confirmId = null;
    state.folderForm = null;
    state.folderDelete = null;
    var koppel = consumeKoppel();
    if (koppel === "ok") { startApp(); return; }
    if (!state.demo && state.loadError) { startApp(); return; }
    render();
  });

  if ("serviceWorker" in navigator) {
    var swReload = false;
    navigator.serviceWorker.addEventListener("controllerchange", function () {
      if (swReload) return;
      swReload = true;
      location.reload();
    });
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then(function (reg) {
        if (reg && reg.update) reg.update();
      }).catch(function () {});
    });
  }

  document.addEventListener("click", function (e) {
    if (!state.rowMenu) return;
    if (e.target.closest && e.target.closest(".row-popover, [data-act=rowmenu]")) return;
    state.rowMenu = null;
    render();
  });
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape") return;
    if (!state.rowMenu && !state.confirmId) return;
    state.rowMenu = null;
    state.confirmId = null;
    render();
  });

  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible") armQueuePoll();
  });

  if (consumeKoppel() === "bad") render();
  else startApp();
})();
