/* Knipselmap — pure logica, bruikbaar in de browser en in Node.
   Zelfde bestand staat ook in knipselmap-api/lib/logic.js (bewust gekopieerd,
   zodat de Vercel-functie geen bestanden buiten de projectmap nodig heeft). */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.KnipselmapLogic = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var CATEGORIES = [
    { id: "inbox", name: "Inbox", emoji: "📥", blurb: "Nog in te delen" },
    { id: "recepten", name: "Recepten", emoji: "🍳", blurb: "Koken, bakken en receptkaarten" },
    { id: "klimaat", name: "Klimaat & energie", emoji: "🌱", blurb: "Klimaat, energie en de transitie" },
    { id: "politiek", name: "Politiek & samenleving", emoji: "🗳️", blurb: "Politiek, beleid en samenleving" },
    { id: "israel-gaza", name: "Israël & Gaza", emoji: "🕊️", blurb: "Israël, Gaza en de regio" },
    { id: "immigratie", name: "Immigratie", emoji: "🌍", blurb: "Migratie, asiel en grenzen" },
    { id: "humor", name: "Humor", emoji: "😄", blurb: "Grappen, memes en satire" },
    { id: "mindtricks", name: "Mind tricks", emoji: "🌀", blurb: "Visuele illusies en mind tricks" },
    { id: "goocheltrucs", name: "Goocheltrucs", emoji: "🎩", blurb: "Goocheltrucs, kaarttrucs en illusionisten" },
    { id: "gezondheid", name: "Gezondheid & corona", emoji: "🩺", blurb: "Gezondheid, corona en vaccins" },
    { id: "beleggen", name: "Beleggen & crypto", emoji: "📈", blurb: "Aandelen, crypto en de beurs" },
    { id: "ai-tech", name: "AI & tech", emoji: "🤖", blurb: "Kunstmatige intelligentie en techniek" },
    { id: "spiritualiteit", name: "Spiritualiteit & zingeving", emoji: "🕯️", blurb: "Spiritualiteit, zingeving en meditatie" },
    { id: "zelfontwikkeling", name: "Zelfontwikkeling", emoji: "💪", blurb: "Mindset en persoonlijke groei" },
    { id: "reizen", name: "Reizen", emoji: "✈️", blurb: "Reizen en vakanties" },
    { id: "oekraine", name: "Oorlog Oekraïne", emoji: "🇺🇦", blurb: "De oorlog in Oekraïne" },
    { id: "wetenschap", name: "Wetenschap", emoji: "🔬", blurb: "Wetenschap, onderzoek en publicaties" },
    { id: "overig", name: "Overig", emoji: "📎", blurb: "Al het andere dat je wilt bewaren" }
  ];

  var PLATFORMS = {
    x: "X",
    facebook: "Facebook",
    instagram: "Instagram",
    youtube: "YouTube",
    tiktok: "TikTok",
    threads: "Threads",
    reddit: "Reddit",
    linkedin: "LinkedIn",
    web: "Web",
    unknown: "Onbekend"
  };

  var PLATFORM_EMOJI = {
    x: "𝕏",
    facebook: "📘",
    instagram: "📸",
    youtube: "▶️",
    tiktok: "🎵",
    threads: "🧵",
    reddit: "🟠",
    linkedin: "💼",
    web: "🔗",
    unknown: "🔗"
  };

  var STATUSES = {
    queued: "In de wachtrij",
    processing: "Bezig met bewaren",
    ready: "Bewaard",
    failed: "Mislukt"
  };

  /* Eerste regel wint bij een gelijke score, dus specifiek vóór algemeen (politiek). */
  /* weight: een treffer op een specifieke map telt zwaarder dan algemene politiek-woorden. */
  var RULES = [
    { id: "recepten", weight: 3, words: ["recept", "recepten", "ingrediënt", "ingredient", "ingrediënten", "eetlepel", "theelepel", "tablespoon", "teaspoon", "voorverwarmen", "preheat", "bakplaat", "snijd de", "oventemperatuur"] },
    { id: "israel-gaza", weight: 3, words: ["gaza", "israel", "israël", "hamas", "netanyahu", "palestijn", "palestina", "palestijnse", "westbank", "jordaanoever", "hezbollah", "gijzelaar", "gijzelaars"] },
    { id: "immigratie", weight: 3, words: ["immigratie", "immigrant", "immigranten", "asielzoeker", "asielzoekers", "asielbeleid", "asielaanvraag", "vluchteling", "vluchtelingen", "azc", "grenscontrole", "migranten"] },
    { id: "klimaat", weight: 3, words: ["klimaat", "energietransitie", "warmtepomp", "kernenergie", "kerncentrale", "windmolen", "zonnepaneel", "netcongestie", "co2", "co₂", "uitstoot", "fossiel", "ipcc", "warmtenet", "aardgas"] },
    { id: "goocheltrucs", weight: 3, words: ["goocheltruc", "goocheltrucs", "goochelaar", "goochelen", "goochelshow", "kaarttruc", "kaarttrucs", "card trick", "card tricks", "magic trick", "magic tricks", "sleight of hand", "illusionist", "illusionisten", "optische illusie", "optical illusion", "close-up magic", "close up magic", "coin trick", "coin tricks", "munttruc", "munttrucs", "mentalism", "mentalisme", "mind trick", "mind tricks", "mindtrick", "magic reveal", "trick revealed", "verdwijntruc", "verdwijntrucs", "vanishing trick", "hans klok", "victor mids", "mindfuck", "mindf*ck", "penn & teller", "penn and teller", "shin lim", "david blaine", "dynamo magician"] },
    { id: "mindtricks", weight: 3, words: ["visuele illusie", "trompe", "illusion"] },
    { id: "gezondheid", weight: 3, words: ["gezondheid", "corona", "coronavirus", "covid", "vaccin", "vaccinatie", "vaccine", "mrna", "gezondheidszorg"] },
    { id: "beleggen", weight: 3, words: ["beleggen", "belegging", "belegger", "aandelen", "crypto", "cryptocurrency", "bitcoin", "xrp", "beurs"] },
    { id: "ai-tech", weight: 3, words: ["chatgpt", "grok", "kunstmatige intelligentie", "ai", "tech", "technologie", "technology"] },
    { id: "spiritualiteit", weight: 3, words: ["spiritualiteit", "zingeving", "meditatie", "meditation", "mindfulness", "spiritueel"] },
    { id: "zelfontwikkeling", weight: 3, words: ["zelfontwikkeling", "mindset", "persoonlijke groei", "self-improvement", "zelfhulp"] },
    { id: "reizen", weight: 3, words: ["reizen", "reis", "vakantie", "travel", "backpacken"] },
    { id: "oekraine", weight: 3, words: ["oekraïne", "oekraine", "ukraine", "oekraïens", "oekraiens", "ukrainian", "zelensky", "zelenskyy", "poetin", "putin", "kyiv", "kiev", "donbas", "donbass", "krim", "crimea", "rusland-oekraïne", "rusland-oekraine", "russia-ukraine", "mariupol", "marioepol", "bakhmut", "charkiv", "kharkiv", "cherson", "kherson"] },
    { id: "wetenschap", weight: 3, words: ["wetenschap", "wetenschappelijk", "science", "onderzoek", "studie", "study", "peer review", "wetenschapper", "scientist", "universiteit", "university", "publicatie", "publication", "experiment", "natuurkunde", "biologie", "biology", "physics", "nasa", "ruimtevaart", "heelal", "astronomie"] },
    { id: "humor", weight: 2, loose: true, words: ["humor", "grappig", "hahaha", "haha", "meme", "satire", "moppen"] },
    { id: "politiek", weight: 1, words: ["verkiezing", "verkiezingen", "tweede kamer", "kabinet", "parlement", "regering", "politiek", "politieke", "stemhokje", "coalitie"] }
  ];

  var EXTRA = [];

  function reservedFolderId(id) {
    if (!id) return true;
    if (id === "mislukt" || id === "folders" || id === "search" || id === "status") return true;
    for (var i = 0; i < CATEGORIES.length; i++) if (CATEGORIES[i].id === id) return true;
    return false;
  }

  function folderSlug(name) {
    var raw = String(name || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    var slug = raw.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/g, "");
    return slug || "map";
  }

  function uniqueFolderId(name, taken) {
    var base = folderSlug(name);
    var used = {};
    (taken || []).forEach(function (id) { used[id] = true; });
    CATEGORIES.forEach(function (cat) { used[cat.id] = true; });
    used.mislukt = true;
    var id = base;
    var n = 2;
    while (used[id] || reservedFolderId(id)) {
      var suffix = "-" + n;
      id = base.slice(0, Math.max(1, 40 - suffix.length)) + suffix;
      n += 1;
    }
    return id;
  }

  function cleanKeywords(value) {
    var arr = Array.isArray(value) ? value : String(value || "").split(",");
    var out = [];
    arr.forEach(function (word) {
      var s = String(word || "").trim().toLowerCase().replace(/\s+/g, " ").slice(0, 40);
      if (s && out.indexOf(s) < 0) out.push(s);
    });
    return out.slice(0, 24);
  }

  function setExtraCategories(list) {
    EXTRA = [];
    (list || []).forEach(function (row) {
      if (!row || !row.id || reservedFolderId(row.id)) return;
      var name = String(row.name || "").trim().slice(0, 40);
      if (!name) return;
      EXTRA.push({
        id: String(row.id),
        name: name,
        emoji: String(row.emoji || row.icon || "📁").trim().slice(0, 16) || "📁",
        blurb: String(row.blurb || "Zelfgemaakte map"),
        keywords: cleanKeywords(row.keywords),
        custom: true
      });
    });
    return EXTRA.slice();
  }

  function extraCategories() { return EXTRA.slice(); }

  function isCustomCategory(id) {
    for (var i = 0; i < EXTRA.length; i++) if (EXTRA[i].id === id) return true;
    return false;
  }

  function allCategories() {
    var out = [];
    CATEGORIES.forEach(function (cat) {
      if (cat.id === "overig") EXTRA.forEach(function (extra) { out.push(extra); });
      out.push(cat);
    });
    return out;
  }

  function categoryById(id) {
    var list = allCategories();
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function platformLabel(id) { return PLATFORMS[id] || PLATFORMS.unknown; }
  function platformEmoji(id) { return PLATFORM_EMOJI[id] || PLATFORM_EMOJI.unknown; }
  function statusLabel(id) { return STATUSES[id] || id || ""; }

  function canonicalUrl(input) {
    var raw = String(input || "").replace(/[\u200e\u200f\u202a-\u202e\ufeff]/g, "").trim();
    if (!/^https?:\/\//i.test(raw)) throw new Error("Geen http(s)-link");
    if (raw.length > 2000) throw new Error("Link is te lang");
    var u;
    try { u = new URL(raw); } catch (e) { throw new Error("Geen geldige link"); }
    if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error("Geen http(s)-link");
    var host = u.hostname.toLowerCase();
    if ((host === "l.facebook.com" || host === "lm.facebook.com") && u.searchParams.get("u")) {
      try { return canonicalUrl(u.searchParams.get("u")); } catch (e) { /* geen bruikbare doel-link */ }
    }
    host = host.replace(/^(www|m|mobile|mbasic)\./, "");
    if (host === "twitter.com") host = "x.com";
    if (host === "fb.com") host = "facebook.com";
    if (host === "music.youtube.com") host = "youtube.com";
    if (host === "youtu.be") {
      var shortId = u.pathname.split("/").filter(Boolean)[0] || "";
      if (shortId) return "https://youtube.com/watch?v=" + decodeURIComponent(shortId);
    }
    var path = u.pathname || "/";
    if (path.length > 1 && path.charAt(path.length - 1) === "/") path = path.slice(0, -1);
    if (host === "x.com") {
      var sm = path.match(/^\/([^/]+)\/status\/(\d+)/);
      if (sm && sm[1] !== "i") return "https://x.com/" + sm[1] + "/status/" + sm[2];
    }
    if (host === "youtube.com") {
      if (path === "/watch") {
        var v = u.searchParams.get("v");
        if (v) return "https://youtube.com/watch?v=" + v;
      }
      if (path.indexOf("/shorts/") === 0) {
        var sid = path.split("/")[2];
        if (sid) return "https://youtube.com/shorts/" + sid;
      }
    }
    if (host === "instagram.com") {
      var im = path.match(/^\/(p|reel|reels|tv)\/([^/]+)/);
      if (im) return "https://instagram.com/" + (im[1] === "reels" ? "reel" : im[1]) + "/" + im[2];
    }
    if (host === "facebook.com" && (path === "/story.php" || path === "/permalink.php" || path === "/photo.php")) {
      var fbid = u.searchParams.get("story_fbid") || u.searchParams.get("fbid") || "";
      var owner = u.searchParams.get("id") || "";
      if (fbid && owner) return "https://facebook.com/" + owner + "/posts/" + fbid;
      if (fbid) return "https://facebook.com/posts/" + fbid;
    }
    if (host === "fb.watch") {
      var watchId = path.split("/").filter(Boolean)[0] || "";
      if (watchId) return "https://fb.watch/" + watchId;
    }
    var keep = [];
    u.searchParams.forEach(function (val, key) {
      if (/^(utm_|fbclid$|gclid$|igshid$|igsh$|mc_cid$|mc_eid$|ref_src$|feature$|mibextid$|si$|share_id$|rdid$|fb_action_ids$|fb_action_types$|fb_source$|fb_ref$|__tn__$|sfnsn$|cft$|tsrc$|ig_rid$|img_index$|efg$)/i.test(key)) return;
      if (host === "x.com" && (key === "s" || key === "t" || key === "ref")) return;
      if (key.toLowerCase() === "ref") return;
      keep.push([key, val]);
    });
    keep.sort(function (a, b) {
      if (a[0] < b[0]) return -1;
      if (a[0] > b[0]) return 1;
      return 0;
    });
    var q = keep.map(function (p) { return encodeURIComponent(p[0]) + "=" + encodeURIComponent(p[1]); }).join("&");
    return "https://" + host + path + (q ? "?" + q : "");
  }

  function platformOf(url) {
    var host = "";
    try { host = new URL(url).hostname.toLowerCase(); } catch (e) { return "unknown"; }
    if (host.indexOf("www.") === 0) host = host.slice(4);
    if (host === "x.com" || host === "twitter.com" || host.slice(-6) === ".x.com" || host.slice(-12) === ".twitter.com") return "x";
    if (host.indexOf("facebook.com") >= 0 || host === "fb.watch" || host === "fb.com") return "facebook";
    if (host.indexOf("instagram.com") >= 0) return "instagram";
    if (host.indexOf("youtube.com") >= 0 || host === "youtu.be") return "youtube";
    if (host.indexOf("tiktok.com") >= 0) return "tiktok";
    if (host === "threads.net" || host.slice(-12) === ".threads.net") return "threads";
    if (host.indexOf("reddit.com") >= 0) return "reddit";
    if (host.indexOf("linkedin.com") >= 0) return "linkedin";
    return "web";
  }

  function pad(n) { n = String(n); return n.length < 2 ? "0" + n : n; }

  function stampFromParts(day, month, year, hour, min, sec, ampm) {
    day = Number(day); month = Number(month); year = Number(year);
    hour = Number(hour); min = Number(min); sec = sec ? Number(sec) : 0;
    if (year < 100) year += year >= 70 ? 1900 : 2000;
    if (ampm) {
      var ap = String(ampm).toLowerCase();
      if (ap === "pm" && hour < 12) hour += 12;
      if (ap === "am" && hour === 12) hour = 0;
    }
    if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || min > 59 || sec > 59) return "";
    return year + "-" + pad(month) + "-" + pad(day) + "T" + pad(hour) + ":" + pad(min) + ":" + pad(sec);
  }

  function safeLocalStamp(value) {
    var s = String(value || "").trim();
    var m = s.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/);
    if (!m) return "";
    return stampFromParts(m[3], m[2], m[1], m[4], m[5], m[6] || "0", "");
  }

  var RE_BRACKET = /^\[(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{2,4}),?\s*(\d{1,2})[.:](\d{2})(?:[.:](\d{2}))?\s*([AaPp][Mm])?\]\s*([^:]+):\s?(.*)$/;
  var RE_DASH = /^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{2,4}),?\s*(\d{1,2})[.:](\d{2})(?:[.:](\d{2}))?\s*([AaPp][Mm])?\s+[-–]\s+([^:]+):\s?(.*)$/;

  function parseHeader(line) {
    var s = String(line || "").replace(/^[\u200e\u200f\u202a-\u202e\ufeff]+/, "");
    var m = s.match(RE_BRACKET) || s.match(RE_DASH);
    if (!m) return null;
    return {
      capturedAt: stampFromParts(m[1], m[2], m[3], m[4], m[5], m[6], m[7]),
      name: (m[8] || "").trim(),
      body: m[9] || ""
    };
  }

  function extractUrls(text) {
    var re = /https?:\/\/[^\s<>"'`]+/gi;
    var out = [];
    var m;
    var src = String(text || "").replace(/[\u200e\u200f\u202a-\u202e]/g, "");
    while ((m = re.exec(src))) {
      var u = m[0].replace(/[)\].,;:!?>]+$/g, "");
      if (u) out.push(u);
    }
    return out;
  }

  function cleanNote(text) {
    var s = String(text || "")
      .replace(/https?:\/\/[^\s<>"'`]+/gi, " ")
      .replace(/<\s*media weggelaten\s*>/gi, " ")
      .replace(/\b(afbeelding|video|audio|document|sticker|gif) weggelaten\b/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (s.length > 500) s = s.slice(0, 500);
    return s;
  }

  function parseWhatsApp(text) {
    var lines = String(text || "").replace(/^\uFEFF/, "").split(/\r?\n/);
    var messages = [];
    var current = null;
    for (var i = 0; i < lines.length; i++) {
      var header = parseHeader(lines[i]);
      if (header) {
        current = header;
        messages.push(current);
      } else if (current) {
        current.body += "\n" + lines[i];
      }
    }
    var rows = [];
    messages.forEach(function (msg) {
      var urls = extractUrls(msg.body);
      if (!urls.length) return;
      var note = cleanNote(msg.body);
      urls.forEach(function (url) {
        rows.push({ url: url, capturedAt: msg.capturedAt || "", note: note });
      });
    });
    return rows;
  }

  function dedupeLinks(rows) {
    var map = {};
    var order = [];
    (rows || []).forEach(function (row) {
      var c;
      try { c = canonicalUrl(row.url); } catch (e) { return; }
      var note = cleanNote(row.note || "");
      if (!map[c]) {
        map[c] = { url: c, capturedAt: row.capturedAt || "", note: note };
        order.push(c);
        return;
      }
      var cur = map[c];
      if (row.capturedAt && (!cur.capturedAt || row.capturedAt < cur.capturedAt)) cur.capturedAt = row.capturedAt;
      if (note && cur.note.indexOf(note) < 0) cur.note = (cur.note ? cur.note + "\n" : "") + note;
      if (cur.note.length > 500) cur.note = cur.note.slice(0, 500);
    });
    return order.map(function (k) { return map[k]; });
  }

  function importFromWhatsApp(text) {
    return dedupeLinks(parseWhatsApp(text));
  }

  function isZip(bytes) {
    return bytes && bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b;
  }

  function unzipChatText(buf) {
    var src = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    var bytes = new Uint8Array(src.length);
    bytes.set(src);
    var view = new DataView(bytes.buffer);
    var eocd = -1;
    var start = Math.max(0, bytes.length - 22 - 65536);
    for (var i = bytes.length - 22; i >= start; i--) {
      if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) return Promise.reject(new Error("Dit zip-bestand herken ik niet."));
    var count = view.getUint16(eocd + 10, true);
    var cdOff = view.getUint32(eocd + 16, true);
    if (cdOff >= bytes.length) return Promise.reject(new Error("Zip-inhoud is onvolledig."));
    var pos = cdOff;
    var entry = null;
    for (var n = 0; n < count; n++) {
      if (pos + 46 > bytes.length || view.getUint32(pos, true) !== 0x02014b50) break;
      var method = view.getUint16(pos + 10, true);
      var compSize = view.getUint32(pos + 20, true);
      var nameLen = view.getUint16(pos + 28, true);
      var extraLen = view.getUint16(pos + 30, true);
      var commentLen = view.getUint16(pos + 32, true);
      var localOff = view.getUint32(pos + 42, true);
      var name = "";
      try { name = new TextDecoder("utf-8").decode(bytes.subarray(pos + 46, pos + 46 + nameLen)); }
      catch (e) { name = ""; }
      if (/(^|\/)(_chat|chat)\.txt$/i.test(name)) {
        entry = { method: method, compSize: compSize, localOff: localOff, name: name };
      }
      pos += 46 + nameLen + extraLen + commentLen;
    }
    if (!entry) return Promise.reject(new Error("Geen _chat.txt in deze zip. Kies een WhatsApp-export, of het txt-bestand zelf."));
    var lp = entry.localOff;
    if (lp + 30 > bytes.length || view.getUint32(lp, true) !== 0x04034b50) {
      return Promise.reject(new Error("Zip-header klopt niet."));
    }
    var ln = view.getUint16(lp + 26, true);
    var le = view.getUint16(lp + 28, true);
    var dataStart = lp + 30 + ln + le;
    var comp = bytes.subarray(dataStart, dataStart + entry.compSize);
    function decode(arr) {
      try { return new TextDecoder("utf-8").decode(arr); }
      catch (e) { return ""; }
    }
    if (entry.method === 0) return Promise.resolve(decode(comp));
    if (entry.method !== 8) return Promise.reject(new Error("Deze zip gebruikt een compressie die de app niet uitpakt. Open de zip en kies _chat.txt."));
    if (typeof DecompressionStream !== "function") {
      return Promise.reject(new Error("Deze browser pakt zip niet uit. Open de zip en kies _chat.txt."));
    }
    var stream = new Blob([comp]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    return new Response(stream).arrayBuffer().then(function (ab) { return decode(new Uint8Array(ab)); });
  }

  function isWordChar(ch) {
    if (!ch) return false;
    if (ch >= "0" && ch <= "9") return true;
    var code = ch.charCodeAt(0);
    if (code >= 0x0300 && code <= 0x036f) return true;
    return ch.toLowerCase() !== ch.toUpperCase();
  }

  function hasToken(hay, word) {
    var i = hay.indexOf(word);
    while (i >= 0) {
      var before = i === 0 ? "" : hay.charAt(i - 1);
      var after = i + word.length >= hay.length ? "" : hay.charAt(i + word.length);
      if (!isWordChar(before) && !isWordChar(after)) return true;
      i = hay.indexOf(word, i + 1);
    }
    return false;
  }

  /* Specifieker dan Wetenschap en Politiek. Een treffer hier wint van die twee,
     ook als Wetenschap meer trefwoorden heeft (klimaat, gezondheid, Oekraïne, …). */
  var SPECIFIC = {
    recepten: 1, klimaat: 1, "israel-gaza": 1, immigratie: 1, mindtricks: 1, goocheltrucs: 1,
    gezondheid: 1, beleggen: 1, "ai-tech": 1, spiritualiteit: 1,
    zelfontwikkeling: 1, reizen: 1, oekraine: 1
  };

  function isSpecificId(id) {
    return !!(SPECIFIC[id] || isCustomCategory(id));
  }

  function autoFolderId(id) {
    return id === "oekraine" || id === "wetenschap" || id === "goocheltrucs" || isCustomCategory(id);
  }

  function suggestCategory(text) {
    var hay = String(text || "").toLowerCase();
    var rows = [];
    function consider(id, words, weight, loose) {
      var hits = 0;
      var found = [];
      (words || []).forEach(function (word) {
        var ok = loose ? hay.indexOf(word) >= 0 : hasToken(hay, word);
        if (!ok) return;
        hits++;
        if (found.length < 3) found.push(word);
      });
      if (!hits) return;
      rows.push({ id: id, hits: hits, score: hits * (weight || 1), found: found });
    }
    RULES.forEach(function (rule) { consider(rule.id, rule.words, rule.weight, rule.loose); });
    EXTRA.forEach(function (folder) { consider(folder.id, folder.keywords, 3, false); });
    var specificHit = false;
    var scienceHit = false;
    rows.forEach(function (row) {
      if (isSpecificId(row.id)) specificHit = true;
      if (row.id === "wetenschap") scienceHit = true;
    });
    var best = null;
    rows.forEach(function (row) {
      if (row.id === "wetenschap" && specificHit) return;
      if (row.id === "politiek" && (specificHit || scienceHit)) return;
      if (!best || row.score > best.score) best = row;
    });
    if (!best) return null;
    var confidence = Math.round(Math.min(0.92, 0.4 + best.hits * 0.18) * 100) / 100;
    return {
      id: best.id,
      confidence: confidence,
      reason: "Gevonden woorden: " + best.found.join(", ")
    };
  }

  function itemBlob(item) {
    item = item || {};
    return [item.title, item.previewDescription, item.text, item.transcript, item.note, item.summary].join("\n");
  }

  function sameLink(a, b) {
    try { return canonicalUrl(a) === canonicalUrl(b); }
    catch (e) { return false; }
  }

  function findByLink(items, url) {
    var i;
    for (i = 0; i < (items || []).length; i++) {
      var item = items[i];
      if (sameLink(item.url, url) || (item.originalUrl && sameLink(item.originalUrl, url))) return item;
    }
    return null;
  }

  /* Lege map, Politiek of Overig. categoryLocked betekent dat Mike de map zelf koos.
     Inbox blijft inbox: alleen de suggestie mag bijgewerkt worden, niet de map. */
  function applyAutoCategory(item) {
    if (!item || item.categoryLocked) return false;
    if ((item.category || "") === "inbox") return false;
    var sug = suggestCategory(itemBlob(item));
    var wants = sug && autoFolderId(sug.id) ? sug : null;
    var changed = false;
    var cat = item.category || "";
    var fixedAuto = cat === "oekraine" || cat === "wetenschap" || cat === "goocheltrucs";
    if (fixedAuto && (!wants || wants.id !== cat)) {
      item.category = "";
      if (!item.suggestion || item.suggestion.id === cat) item.suggestion = sug || null;
      changed = true;
      cat = "";
    }
    if (!wants) return changed;
    var cur = item.suggestion && item.suggestion.id;
    if (!cur || cur === "politiek" || cur === "overig" || cur === wants.id) {
      if (cur !== wants.id) {
        item.suggestion = wants;
        changed = true;
      }
    }
    if (!cat || cat === "politiek" || cat === "overig") {
      if (item.category !== wants.id) {
        item.category = wants.id;
        if (item.suggestedCategory !== wants.id) item.suggestedCategory = wants.id;
        changed = true;
      }
    }
    return changed;
  }

  /* Een mislukte download die Mike zelf in een map zet, telt niet meer als mislukt. */
  function settleFiledFailure(item) {
    if (!item || item.status !== "failed") return false;
    if (!item.categoryLocked || !item.category) return false;
    item.previousError = String(item.error || item.previousError || "").slice(0, 1000);
    item.error = "";
    item.status = "ready";
    item.lockedAt = "";
    return true;
  }

  function orderCategories(savedIds) {
    var saved = Array.isArray(savedIds) ? savedIds : [];
    var list = allCategories();
    var byId = {};
    list.forEach(function (cat) { byId[cat.id] = cat; });
    var out = [];
    var seen = {};
    if (byId.inbox) {
      out.push(byId.inbox);
      seen.inbox = true;
    }
    saved.forEach(function (id) {
      if (byId[id] && !seen[id]) {
        out.push(byId[id]);
        seen[id] = true;
      }
    });
    list.forEach(function (cat) {
      if (!seen[cat.id]) out.push(cat);
    });
    return out;
  }

  function normalizeTags(tags) {
    var arr = Array.isArray(tags) ? tags : String(tags || "").split(",");
    var out = [];
    arr.forEach(function (t) {
      var s = String(t || "").trim().toLowerCase().replace(/\s+/g, " ").slice(0, 40);
      if (s && out.indexOf(s) < 0) out.push(s);
    });
    return out.slice(0, 12);
  }

  function haystack(item) {
    item = item || {};
    var cat = categoryById(item.category);
    var sug = item.suggestion && categoryById(item.suggestion.id);
    var recipe = item.recipe || {};
    var parts = [
      item.title, item.author, item.previewDescription, item.summary, item.note, item.text, item.transcript,
      (item.tags || []).join(" "),
      (recipe.ingredients || []).join(" "),
      (recipe.steps || []).join(" "),
      recipe.title,
      item.url, item.platform,
      cat ? cat.name : "",
      sug ? sug.name : ""
    ];
    return parts.join("\n").toLowerCase().slice(0, 8000);
  }

  function clip(s, n) {
    s = String(s || "").trim();
    if (s.length <= n) return s;
    return s.slice(0, n) + "\n[…afgekapt]";
  }

  function buildFactcheckPrompt(item) {
    item = item || {};
    var claims = [];
    (item.claims || []).forEach(function (c) {
      var s = String(c || "").trim();
      if (s) claims.push(s);
    });
    var cat = categoryById(item.category);
    var lines = [];
    lines.push("Je bent de factcheck-assistent van Mike. Werk zoals in zijn apps Onderzoek en Samenvat & Gespreksverslag.");
    lines.push("Schrijf het hele antwoord in het Nederlands, ook als de bron Engels of een andere taal is. Vertaal beweringen en uitleg. Laat namen, cijfers en URL's staan.");
    lines.push("");
    lines.push("Beoordeel de beweringen hieronder. Voor elke bewering:");
    lines.push("- Formuleer de claim in één zin.");
    lines.push("- Noem de beste bronnen die je kent, met bronlabel: [P] primaire bron · [PR] peer-reviewed · [PP] preprint of rapport zonder peer review · [RET] ingetrokken · [K] kritisch of pleitbezorgend platform · [S] secundair (pers, factcheck) · [O] eigen oordeel of berekening · [?] niet zelf te controleren.");
    lines.push("- Geef een bewijsklasse: A sterk · B redelijk sterk · C voorlopig · D zwak · E niet verifieerbaar.");
    lines.push("- Oordeel: houdt stand / gedeeltelijk / houdt geen stand / open.");
    lines.push("- Schrijf wat het oordeel zou veranderen.");
    lines.push("");
    lines.push("De app Onderzoek heeft geen invoerveld voor een los knipsel. Plak deze tekst in het factcheck-gesprek (Grok).");
    lines.push("");
    lines.push("Context uit Knipselmap:");
    lines.push("Titel: " + (item.title || "(geen titel)"));
    lines.push("Auteur: " + (item.author || "(onbekend)"));
    lines.push("Platform: " + platformLabel(item.platform));
    lines.push("Map: " + (cat ? cat.name : "(nog niet gekozen)"));
    lines.push("Datum: " + (item.publishedAt || item.capturedAt || item.createdAt || "(onbekend)"));
    lines.push("Originele URL: " + (item.url || ""));
    if (item.summary) lines.push("Samenvatting: " + clip(item.summary, 800));
    if (item.note) lines.push("Notitie van Mike: " + clip(item.note, 800));
    if (item.text) lines.push("Tekst van het bericht:\n" + clip(item.text, 4000));
    if (item.transcript) lines.push("Transcript:\n" + clip(item.transcript, 4000));
    lines.push("");
    lines.push("Claims:");
    if (!claims.length) {
      lines.push("Er zijn nog geen losse claims uitgetrokken. Haal eerst de controleerbare beweringen uit de tekst en het transcript, en beoordeel die één voor één.");
    } else {
      claims.forEach(function (c, i) { lines.push((i + 1) + ". " + c); });
    }
    return lines.join("\n");
  }

  function parseKoppelHash(hash) {
    var raw = String(hash || "");
    if (raw.charAt(0) === "#") raw = raw.slice(1);
    var match = raw.match(/^\/?koppel(?:\?(.*))?$/);
    if (!match) return null;
    var params = new URLSearchParams(match[1] || "");
    return { api: params.get("api") || "", key: params.get("key") || "" };
  }

  function validateSetup(apiUrl, key) {
    apiUrl = String(apiUrl == null ? "" : apiUrl).trim().replace(/\/$/, "");
    key = String(key == null ? "" : key).trim();
    if (!apiUrl || !key) return { ok: false, error: "Koppel-link is onvolledig" };
    try {
      var u = new URL(apiUrl);
      if (u.protocol !== "https:" && u.hostname !== "localhost" && u.hostname !== "127.0.0.1") {
        throw new Error("https");
      }
    } catch (e) {
      return { ok: false, error: "API-adres klopt niet" };
    }
    if (key.length < 16) return { ok: false, error: "De sleutel moet minimaal 16 tekens zijn" };
    return { ok: true, api: apiUrl, key: key, error: "" };
  }

  var VERDICT_NL = {
    klopt: "klopt",
    "houdt stand": "klopt",
    true: "klopt",
    correct: "klopt",
    accurate: "klopt",
    "mostly true": "klopt",
    "largely true": "klopt",
    deels: "deels",
    gedeeltelijk: "deels",
    partial: "deels",
    partly: "deels",
    mixed: "deels",
    "partially true": "deels",
    "partly true": "deels",
    misleidend: "misleidend",
    misleading: "misleidend",
    onjuist: "onjuist",
    "houdt geen stand": "onjuist",
    false: "onjuist",
    incorrect: "onjuist",
    "mostly false": "onjuist",
    onbekend: "onbekend",
    open: "onbekend",
    unknown: "onbekend",
    unverifiable: "onbekend",
    unverified: "onbekend"
  };

  function dutchVerdict(raw) {
    var key = String(raw || "").trim().toLowerCase();
    if (!key) return "onbekend";
    return VERDICT_NL[key] || "onbekend";
  }

  var MAC_MINI_API = "https://mac-mini-van-michael.tail999b3a.ts.net:10000";

  function resolveApiUrl(configApi) {
    var cfg = String(configApi || "").trim().replace(/\/$/, "");
    if (!cfg || /knipselmap-api\.vercel\.app/i.test(cfg)) return MAC_MINI_API;
    return cfg;
  }

  function formatStamp(s) {
    var m = String(s || "").match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/);
    if (!m) return "";
    var months = ["jan", "feb", "mrt", "apr", "mei", "jun", "jul", "aug", "sep", "okt", "nov", "dec"];
    return Number(m[3]) + " " + months[Number(m[2]) - 1] + " " + m[1] + ", " + m[4] + ":" + m[5];
  }

  function demoItems() {
    return [
      {
        id: "demo-wachtrij",
        url: "https://www.youtube.com/watch?v=demoKnipsel01",
        platform: "youtube",
        status: "queued",
        source: "manual",
        note: "Even bewaren, later kijken",
        capturedAt: "2026-12-10T08:12:00",
        createdAt: "2026-12-10T07:12:00.000Z",
        updatedAt: "2026-12-10T07:12:00.000Z",
        title: "",
        author: "",
        text: "",
        transcript: "",
        summary: "",
        publishedAt: "",
        category: "",
        suggestion: null,
        tags: [],
        favorite: false,
        recipe: null,
        claims: [],
        hasThumb: false,
        hasImage: false,
        hasTranscript: false,
        hasRecipe: false,
        error: "",
        warnings: [],
        textPreview: "",
        rev: 1,
        mediaFiles: []
      },
      {
        id: "demo-recept",
        url: "https://www.instagram.com/reel/demoPasta01",
        platform: "instagram",
        status: "ready",
        source: "shortcut",
        note: "Voor zondag",
        capturedAt: "2026-12-09T18:04:00",
        createdAt: "2026-12-09T17:04:00.000Z",
        updatedAt: "2026-12-09T17:20:00.000Z",
        title: "Citroenpasta met sardines",
        author: "keuken.demo",
        text: "Recept voor 2 personen. Kook 200 gram spaghetti. Fruit knoflook, voeg sardines, citroenrasp en peterselie toe.",
        transcript: "",
        summary: "Snelle pasta met sardines, citroen en peterselie.",
        publishedAt: "2026-11-02T12:00:00",
        category: "recepten",
        suggestion: { id: "recepten", confidence: 0.9, reason: "Gevonden woorden: recept" },
        tags: ["pasta", "vis"],
        favorite: true,
        recipe: {
          title: "Citroenpasta met sardines",
          servings: "2 personen",
          ingredients: ["200 g spaghetti", "1 blik sardines", "2 tenen knoflook", "1 citroen", "peterselie", "olijfolie, peper en zout"],
          steps: ["Kook de spaghetti gaar in gezouten water.", "Fruit de knoflook in olijfolie en voeg de sardines toe.", "Meng met pasta, citroenrasp, peterselie, peper en zout."]
        },
        claims: [],
        hasThumb: false,
        hasImage: false,
        hasTranscript: false,
        hasRecipe: true,
        error: "",
        warnings: ["Voorbeeldbestand: er is geen echte video."],
        textPreview: "Recept voor 2 personen.",
        rev: 2,
        mediaFiles: []
      },
      {
        id: "demo-klimaat",
        url: "https://x.com/demo/status/1001",
        platform: "x",
        status: "ready",
        source: "shortcut",
        note: "",
        capturedAt: "2026-12-08T07:30:00",
        createdAt: "2026-12-08T06:30:00.000Z",
        updatedAt: "2026-12-08T06:40:00.000Z",
        title: "Netcongestie en de warmtepomp",
        author: "energie.demo",
        text: "De energietransitie loopt vast op netcongestie. Een warmtepomp zou in elke wijk al kunnen, maar het net zit vol.",
        transcript: "In deze video zeg ik dat het stroomnet in 2026 vol zit en dat nieuwe warmtepompen daarom worden geweigerd.",
        summary: "Stelling: netcongestie houdt de uitrol van warmtepompen tegen.",
        publishedAt: "2026-12-01T09:00:00",
        category: "",
        suggestion: { id: "klimaat", confidence: 0.86, reason: "Gevonden woorden: energietransitie, warmtepomp, netcongestie" },
        tags: ["net"],
        favorite: false,
        recipe: null,
        claims: [
          "Het Nederlandse stroomnet zit in 2026 zo vol dat nieuwe warmtepompen in wijken worden geweigerd.",
          "Netcongestie is de belangrijkste rem op de energietransitie."
        ],
        hasThumb: false,
        hasImage: false,
        hasTranscript: true,
        hasRecipe: false,
        error: "",
        warnings: [],
        textPreview: "De energietransitie loopt vast op netcongestie.",
        transcriptPreview: "In deze video zeg ik dat het stroomnet in 2026 vol zit",
        rev: 3,
        mediaFiles: [{ name: "demo.mp4", bytes: 12000000, kind: "video" }],
        localDir: "~/Knipselmap/media/demo-klimaat",
        factcheck: {
          status: "done",
          score: 72,
          totaal: "klopt",
          onderwerp: "Netcongestie",
          spreker: "energie.demo",
          conclusie: "De stelling klopt grotendeels: het net zit op veel plekken vol.",
          framing: "De video noemt geen uitzonderingen in dunbevolkte gebieden.",
          claims: [{
            tijd: "0:12",
            bewering: "Nieuwe warmtepompen worden in wijken geweigerd.",
            oordeel: "deels",
            uitleg: "Dat gebeurt in een aantal congestiegebieden, niet overal.",
            bronnen: [{ titel: "Netbeheer Nederland", url: "https://www.netbeheernederland.nl/" }]
          }],
          extra_bronnen: [{ titel: "ACM", url: "https://www.acm.nl/" }],
          model: "voorbeeld",
          checkedAt: "2026-12-10T09:00:00.000Z"
        }
      },
      {
        id: "demo-humor",
        url: "https://www.youtube.com/shorts/demoHumor01",
        platform: "youtube",
        status: "ready",
        source: "whatsapp",
        note: "Echt te gek",
        capturedAt: "2026-11-30T21:11:00",
        createdAt: "2026-11-30T20:11:00.000Z",
        updatedAt: "2026-11-30T20:12:00.000Z",
        title: "De kat en de komkommer",
        author: "humor.demo",
        text: "Klassieke humor: een kat schrikt van een komkommer.",
        transcript: "",
        summary: "Korte grap met een kat.",
        publishedAt: "",
        category: "humor",
        suggestion: { id: "humor", confidence: 0.7, reason: "Gevonden woorden: humor" },
        tags: ["kat"],
        favorite: true,
        recipe: null,
        claims: [],
        hasThumb: false,
        hasImage: false,
        hasTranscript: false,
        hasRecipe: false,
        error: "",
        warnings: [],
        textPreview: "Klassieke humor: een kat schrikt van een komkommer.",
        rev: 1,
        mediaFiles: []
      },
      {
        id: "demo-illusie",
        url: "https://example.com/illusie-demo",
        platform: "web",
        status: "ready",
        source: "manual",
        note: "Blijf ernaar kijken",
        capturedAt: "2026-11-12T15:00:00",
        createdAt: "2026-11-12T14:00:00.000Z",
        updatedAt: "2026-11-12T14:05:00.000Z",
        title: "Optische illusie: de stille draai",
        author: "",
        text: "Een optische illusie waarbij de cirkel lijkt te draaien als je niet rechtstreeks kijkt.",
        transcript: "",
        summary: "Visuele illusie met een schijnbaar draaiende cirkel.",
        publishedAt: "",
        category: "goocheltrucs",
        suggestion: { id: "goocheltrucs", confidence: 0.8, reason: "Gevonden woorden: optische illusie" },
        tags: ["illusie"],
        favorite: false,
        recipe: null,
        claims: [],
        hasThumb: false,
        hasImage: false,
        hasTranscript: false,
        hasRecipe: false,
        error: "",
        warnings: [],
        textPreview: "Een optische illusie waarbij de cirkel lijkt te draaien",
        rev: 1,
        mediaFiles: []
      },
      {
        id: "demo-mislukt",
        url: "https://www.instagram.com/reel/demoMislukt1",
        platform: "instagram",
        status: "failed",
        source: "shortcut",
        note: "",
        capturedAt: "2026-12-07T11:45:00",
        createdAt: "2026-12-07T10:45:00.000Z",
        updatedAt: "2026-12-07T10:47:00.000Z",
        title: "",
        author: "",
        text: "",
        transcript: "",
        summary: "",
        publishedAt: "",
        category: "",
        suggestion: null,
        tags: [],
        favorite: false,
        recipe: null,
        claims: [],
        hasThumb: false,
        hasImage: false,
        hasTranscript: false,
        hasRecipe: false,
        error: "Instagram blokkeerde de download. Zonder cookies op de Mac Mini lukt vaak alleen een titel, en soms niets.",
        warnings: [],
        textPreview: "",
        rev: 1,
        mediaFiles: []
      }
    ];
  }

  return {
    CATEGORIES: CATEGORIES,
    PLATFORMS: PLATFORMS,
    STATUSES: STATUSES,
    categoryById: categoryById,
    allCategories: allCategories,
    setExtraCategories: setExtraCategories,
    extraCategories: extraCategories,
    isCustomCategory: isCustomCategory,
    folderSlug: folderSlug,
    uniqueFolderId: uniqueFolderId,
    cleanKeywords: cleanKeywords,
    reservedFolderId: reservedFolderId,
    platformLabel: platformLabel,
    platformEmoji: platformEmoji,
    statusLabel: statusLabel,
    canonicalUrl: canonicalUrl,
    sameLink: sameLink,
    findByLink: findByLink,
    platformOf: platformOf,
    safeLocalStamp: safeLocalStamp,
    parseHeader: parseHeader,
    extractUrls: extractUrls,
    parseWhatsApp: parseWhatsApp,
    dedupeLinks: dedupeLinks,
    importFromWhatsApp: importFromWhatsApp,
    isZip: isZip,
    unzipChatText: unzipChatText,
    suggestCategory: suggestCategory,
    applyAutoCategory: applyAutoCategory,
    settleFiledFailure: settleFiledFailure,
    orderCategories: orderCategories,
    normalizeTags: normalizeTags,
    haystack: haystack,
    buildFactcheckPrompt: buildFactcheckPrompt,
    parseKoppelHash: parseKoppelHash,
    validateSetup: validateSetup,
    MAC_MINI_API: MAC_MINI_API,
    resolveApiUrl: resolveApiUrl,
    dutchVerdict: dutchVerdict,
    formatStamp: formatStamp,
    demoItems: demoItems
  };
});
