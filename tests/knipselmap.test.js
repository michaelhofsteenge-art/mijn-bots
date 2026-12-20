/* node tests/knipselmap.test.js
   Logica, API (bestandsopslag) en, als Chrome er is, de schermen. */
"use strict";

var assert = require("assert");
var fs = require("fs");
var http = require("http");
var os = require("os");
var path = require("path");
var { spawn } = require("child_process");

var ROOT = path.join(__dirname, "..");
var logic = require(path.join(ROOT, "archief/logic.js"));
var model = require(path.join(ROOT, "knipselmap-api/lib/model"));
var CHAT = [
  "[23-04-2024, 18:41:22] Mike: https://x.com/someone/status/123?s=20",
  "",
  "[23-04-2024, 18:42:01] Mike: Leuk recept",
  "https://www.instagram.com/reel/AbC123/?igsh=abc",
  "",
  "[24-4-2024, 8:01] Mike: https://youtu.be/dQw4w9WgXcQ",
  "",
  "24-04-2024, 09:15 - Mike: Zie dit https://nos.nl/artikel/123?utm_source=twitter",
  "",
  "[01/02/2024, 3:04:05 PM] Mike: https://www.facebook.com/share/r/abc",
  "",
  "\u200e[05-05-2024, 12:00:00] Mike: alleen tekst, geen link",
  "",
  "[05-05-2024, 12:01:00] Mike: <Media weggelaten>",
  "en nog een regel",
  "https://www.youtube.com/watch?v=abcdefghijk",
  "",
  "[23-04-2024, 19:00:00] Mike: https://x.com/someone/status/123",
  "tweede keer, met notitie extra"
].join("\n");

function logicTests() {
  var same = fs.readFileSync(path.join(ROOT, "archief/logic.js"), "utf8");
  assert.strictEqual(same, fs.readFileSync(path.join(ROOT, "knipselmap-api/lib/logic.js"), "utf8"), "logic.js wijkt af tussen app en API");

  assert.strictEqual(logic.canonicalUrl("https://twitter.com/someone/status/123?s=20"), "https://x.com/someone/status/123");
  assert.strictEqual(logic.canonicalUrl("https://youtu.be/dQw4w9WgXcQ"), "https://youtube.com/watch?v=dQw4w9WgXcQ");
  assert.strictEqual(logic.canonicalUrl("https://www.instagram.com/reel/AbC123/?igsh=abc"), "https://instagram.com/reel/AbC123");
  assert.strictEqual(logic.canonicalUrl("https://m.facebook.com/story.php?story_fbid=999&id=123&mibextid=abc"), "https://facebook.com/123/posts/999");
  assert.strictEqual(logic.canonicalUrl("https://fb.watch/AbCdEf/?fbclid=1"), "https://fb.watch/AbCdEf");
  assert.ok(logic.sameLink("https://www.youtube.com/watch?v=dQw4w9WgXcQ", "https://youtu.be/dQw4w9WgXcQ?si=xyz"));
  assert.strictEqual(logic.canonicalUrl("https://nos.nl/artikel/123?utm_source=twitter"), "https://nos.nl/artikel/123");
  assert.strictEqual(logic.platformOf("https://www.youtube.com/watch?v=dQw4w9WgXcQ"), "youtube");
  assert.strictEqual(logic.platformOf("https://x.com/someone/status/123"), "x");
  assert.throws(function () { logic.canonicalUrl("javascript:alert(1)"); });

  var links = logic.importFromWhatsApp(CHAT);
  assert.strictEqual(links.length, 6, JSON.stringify(links));
  assert.strictEqual(links[0].url, "https://x.com/someone/status/123");
  assert.strictEqual(links[0].capturedAt, "2024-04-23T18:41:22");
  assert.ok(links[0].note.indexOf("tweede keer") >= 0, links[0].note);
  assert.strictEqual(links[1].url, "https://instagram.com/reel/AbC123");
  assert.strictEqual(links[1].note, "Leuk recept");
  assert.strictEqual(links[2].url, "https://youtube.com/watch?v=dQw4w9WgXcQ");
  assert.strictEqual(links[3].note, "Zie dit");
  assert.strictEqual(links[4].capturedAt, "2024-02-01T15:04:05");
  assert.strictEqual(links[5].note, "en nog een regel");

  assert.strictEqual(logic.suggestCategory("Een recept met eetlepel olijfolie").id, "recepten");
  assert.strictEqual(logic.suggestCategory("Netcongestie remt de warmtepomp en de energietransitie").id, "klimaat");
  assert.strictEqual(logic.suggestCategory("Gaza en een verkiezing in de tweede kamer").id, "israel-gaza");
  assert.strictEqual(logic.suggestCategory("hahaha dit is grappig").id, "humor");
  assert.strictEqual(logic.suggestCategory("een optische illusie").id, "goocheltrucs");
  assert.strictEqual(logic.suggestCategory("een visuele illusie").id, "mindtricks");
  assert.strictEqual(logic.categoryById("goocheltrucs").name, "Goocheltrucs");
  assert.strictEqual(logic.categoryById("goocheltrucs").emoji, "🎩");
  assert.strictEqual(logic.suggestCategory("het weer vandaag"), null);
  assert.strictEqual(logic.CATEGORIES[logic.CATEGORIES.length - 1].id, "overig");
  assert.strictEqual(logic.categoryById("gezondheid").name, "Gezondheid & corona");
  assert.strictEqual(logic.suggestCategory("een stuk over mrna en vaccinatie").id, "gezondheid");
  assert.strictEqual(logic.suggestCategory("bitcoin en xrp voor beleggen").id, "beleggen");
  assert.strictEqual(logic.suggestCategory("ChatGPT en grok").id, "ai-tech");
  assert.strictEqual(logic.suggestCategory("meditatie en zingeving").id, "spiritualiteit");
  assert.strictEqual(logic.suggestCategory("zelfontwikkeling en mindset").id, "zelfontwikkeling");
  assert.strictEqual(logic.suggestCategory("vakantie en reizen").id, "reizen");
  assert.strictEqual(logic.CATEGORIES.length, 18);
  assert.strictEqual(logic.CATEGORIES[0].id, "inbox");
  assert.strictEqual(logic.CATEGORIES[logic.CATEGORIES.length - 1].id, "overig");
  assert.strictEqual(logic.categoryById("oekraine").name, "Oorlog Oekraïne");
  assert.strictEqual(logic.categoryById("wetenschap").name, "Wetenschap");
  assert.strictEqual(logic.suggestCategory("Het elektriciteitsverbruik is al 10 jaar hetzelfde. En toch zijn er problemen op het elektriciteitsnet?"), null);
  assert.strictEqual(logic.suggestCategory("een kievit in de wei"), null);
  assert.strictEqual(logic.suggestCategory("een kiev\u0133t in de wei"), null);
  assert.strictEqual(logic.suggestCategory("de kosten krimpen hard"), null);
  assert.strictEqual(logic.suggestCategory("computing power van een journalist"), null);
  assert.strictEqual(logic.suggestCategory("er is geen ruimte op zolder"), null);
  assert.strictEqual(logic.suggestCategory("Poetin en Zelensky in Kyiv").id, "oekraine");
  assert.strictEqual(logic.suggestCategory("de Krim en Crimea").id, "oekraine");
  var fout = { category: "oekraine", categoryLocked: false, title: "Het elektriciteitsverbruik is al 10 jaar hetzelfde", suggestion: { id: "oekraine" } };
  assert.strictEqual(logic.applyAutoCategory(fout), true);
  assert.strictEqual(fout.category, "");
  var vast = { category: "oekraine", categoryLocked: true, title: "Het elektriciteitsverbruik is al 10 jaar hetzelfde", suggestion: { id: "oekraine" } };
  assert.strictEqual(logic.applyAutoCategory(vast), false);
  assert.strictEqual(vast.category, "oekraine");
  var filed = {
    id: "11111111-2222-3333-4444-555555555555",
    url: "https://www.linkedin.com/posts/stroom",
    status: "failed",
    error: "Download mislukt",
    category: "",
    title: "Het elektriciteitsverbruik is al 10 jaar hetzelfde"
  };
  model.mergeUser(filed, { category: "klimaat" });
  assert.strictEqual(filed.status, "ready");
  assert.strictEqual(filed.categoryLocked, true);
  assert.strictEqual(filed.error, "");
  assert.strictEqual(filed.previousError, "Download mislukt");
  assert.strictEqual(model.claimJobs([filed], 1, Date.now()).length, 0);
  model.mergeWorker(filed, { fromWorker: true, status: "failed", error: "te laat" });
  assert.strictEqual(filed.status, "ready", "een laat worker-antwoord zet een gekozen map niet terug op mislukt");
  filed.status = "queued";
  model.mergeWorker(filed, { fromWorker: true, status: "ready", title: "Stroom", text: "De tekst is nu binnen." });
  assert.strictEqual(filed.status, "ready");
  assert.strictEqual(filed.previousError, "");
  assert.strictEqual(filed.text, "De tekst is nu binnen.");
  assert.strictEqual(logic.suggestCategory("Oekraïne en een verkiezing in de tweede kamer en het kabinet en de regering").id, "oekraine");
  assert.strictEqual(logic.suggestCategory("een verkiezing in de tweede kamer").id, "politiek");
  assert.strictEqual(logic.suggestCategory("een experiment bij NASA over natuurkunde").id, "wetenschap");
  assert.strictEqual(logic.suggestCategory("peer review van een vaccin en mrna").id, "gezondheid");
  assert.strictEqual(logic.suggestCategory("onderzoek naar de warmtepomp en netcongestie").id, "klimaat");
  var politiek = { category: "politiek", title: "Poetin spreekt over Oekraïne", suggestion: { id: "politiek" } };
  assert.strictEqual(logic.applyAutoCategory(politiek), true);
  assert.strictEqual(politiek.category, "oekraine");
  var klimaat = { category: "klimaat", title: "onderzoek naar de warmtepomp", suggestion: { id: "klimaat" } };
  assert.strictEqual(logic.applyAutoCategory(klimaat), false);
  assert.strictEqual(klimaat.category, "klimaat");
  var leeg = { category: "", title: "NASA en een experiment", suggestion: null };
  assert.strictEqual(logic.applyAutoCategory(leeg), true);
  assert.strictEqual(leeg.category, "wetenschap");
  var gezond = { category: "gezondheid", title: "peer review van een vaccin", suggestion: { id: "gezondheid" } };
  assert.strictEqual(logic.applyAutoCategory(gezond), false);
  assert.strictEqual(gezond.category, "gezondheid");
  var inInbox = { category: "inbox", categoryLocked: false, title: "Poetin en Zelensky in Kyiv" };
  assert.strictEqual(logic.applyAutoCategory(inInbox), false);
  assert.strictEqual(inInbox.category, "inbox");
  var saved = logic.CATEGORIES.map(function (c) { return c.id; }).filter(function (id) { return id !== "oekraine" && id !== "wetenschap"; });
  var ordered = logic.orderCategories(saved).map(function (c) { return c.id; });
  assert.strictEqual(ordered[0], "inbox");
  assert.strictEqual(ordered[ordered.length - 2], "oekraine");
  assert.strictEqual(ordered[ordered.length - 1], "wetenschap");

  var prompt = logic.buildFactcheckPrompt({
    title: "Netcongestie",
    platform: "x",
    url: "https://x.com/demo/status/1",
    claims: ["Het net zit vol."]
  });
  assert.ok(prompt.indexOf("A sterk") >= 0);
  assert.ok(prompt.indexOf("[P]") >= 0);
  assert.ok(prompt.indexOf("Het net zit vol.") >= 0);
  assert.ok(prompt.indexOf("geen invoerveld") >= 0);
  assert.ok(prompt.indexOf("Nederlands") >= 0);
  assert.strictEqual(logic.dutchVerdict("mostly true"), "klopt");
  assert.strictEqual(logic.dutchVerdict("false"), "onjuist");
  assert.strictEqual(logic.dutchVerdict("misleading"), "misleidend");
  assert.strictEqual(logic.dutchVerdict("deels"), "deels");
  assert.strictEqual(logic.dutchVerdict(""), "onbekend");
  var factcheck = require(path.join(ROOT, "knipselmap-server/factcheck.js"));
  assert.strictEqual(factcheck.needsDutchRedo({
    status: "done",
    totaal: "klopt",
    conclusie: "Het klopt grotendeels, want het net zit niet overal vol.",
    claims: [{ bewering: "Het net zit vol.", oordeel: "deels", uitleg: "Niet in elke wijk." }]
  }), false);
  assert.strictEqual(factcheck.needsDutchRedo({
    status: "done",
    totaal: "mostly true",
    conclusie: "The claim is mostly false because the network is not full in every region and this is not true.",
    claims: [{ bewering: "The grid is full.", oordeel: "false", uitleg: "It is not full everywhere." }]
  }), true);
  var ai = fs.readFileSync(path.join(ROOT, "knipselmap-worker/ai.py"), "utf8");
  assert.ok(ai.indexOf("ALTIJD in het Nederlands") > 0);

  assert.strictEqual(logic.parseKoppelHash("#/inbox"), null);
  assert.strictEqual(logic.parseKoppelHash(""), null);
  var secret = "abcd+/=geheim-sleutel";
  var parsed = logic.parseKoppelHash("#/koppel?api=" + encodeURIComponent("https://knipselmap-api.vercel.app/") + "&key=" + encodeURIComponent(secret));
  assert.strictEqual(parsed.api, "https://knipselmap-api.vercel.app/");
  assert.strictEqual(parsed.key, secret);
  var good = logic.validateSetup(parsed.api, secret);
  assert.strictEqual(good.ok, true);
  assert.strictEqual(good.api, "https://knipselmap-api.vercel.app");
  assert.strictEqual(logic.validateSetup("", secret).error, "Koppel-link is onvolledig");
  assert.strictEqual(logic.validateSetup("http://example.com", secret).error, "API-adres klopt niet");
  assert.strictEqual(logic.validateSetup("https://knipselmap-api.vercel.app", "te-kort").error, "De sleutel moet minimaal 16 tekens zijn");
  assert.strictEqual(logic.validateSetup("http://127.0.0.1:8788", secret).ok, true);
  var tail = logic.validateSetup("https://mac-mini-van-michael.tail999b3a.ts.net:8443/", secret);
  assert.strictEqual(tail.ok, true);
  assert.strictEqual(tail.api, "https://mac-mini-van-michael.tail999b3a.ts.net:8443");
  assert.strictEqual(logic.resolveApiUrl(""), logic.MAC_MINI_API);
  assert.strictEqual(logic.resolveApiUrl("https://knipselmap-api.vercel.app"), logic.MAC_MINI_API);
  assert.strictEqual(logic.resolveApiUrl("https://knipselmap-api.vercel.app/"), logic.MAC_MINI_API);
  assert.strictEqual(logic.resolveApiUrl("https://mac-mini-van-michael.tail999b3a.ts.net:8443"), "https://mac-mini-van-michael.tail999b3a.ts.net:8443");
  assert.strictEqual(logic.resolveApiUrl(logic.MAC_MINI_API + "/"), logic.MAC_MINI_API);
  var sw = fs.readFileSync(path.join(ROOT, "archief/sw.js"), "utf8");
  assert.ok(sw.indexOf('VERSION = "v20"') > 0);
  assert.ok(sw.indexOf('endsWith("/sw.js")') > 0);
  assert.ok(sw.indexOf("scopePath") > 0);
  var launcherSw = fs.readFileSync(path.join(ROOT, "apps/sw.js"), "utf8");
  assert.ok(launcherSw.indexOf('VERSION = "v17"') > 0);
  assert.ok(launcherSw.indexOf('"/archief/"') > 0);
  var archiefPos = launcherSw.indexOf('"/archief/"');
  var respondPos = launcherSw.indexOf("event.respondWith");
  assert.ok(archiefPos > 0 && respondPos > archiefPos, "archief moet worden overgeslagen vóór respondWith");
  var cfg = fs.readFileSync(path.join(ROOT, "archief/config.js"), "utf8");
  assert.ok(cfg.indexOf("https://mac-mini-van-michael.tail999b3a.ts.net:10000") > 0);
  assert.ok(cfg.indexOf("knipselmap-api.vercel.app") < 0);
  var ui = fs.readFileSync(path.join(ROOT, "archief/app.js"), "utf8");
  assert.ok(ui.indexOf('class="star\' + (badge ? " has-score" : "")') > 0, "factcheck-badge hoort in de sterknop");
  assert.ok(ui.indexOf("(it.favorite ? \"★\" : \"☆\") + badge + \"</button>\"") > 0);
  assert.ok(ui.indexOf("resolveApiUrl") > 0);
  assert.ok(ui.indexOf("localStorage.removeItem(\"knipselmap-cache\")") > 0);
  assert.ok(ui.indexOf("state.loadError") > 0);
  assert.ok(ui.indexOf("controllerchange") > 0);
  assert.ok(ui.indexOf('updateViaCache: "none"') > 0);
  var css = fs.readFileSync(path.join(ROOT, "archief/style.css"), "utf8");
  assert.ok(css.indexOf(".star .score") > 0);
  assert.ok(css.indexOf(".star.has-score") > 0);
  assert.ok(sw.indexOf("fragment") > 0);
  assert.ok(sw.indexOf('x.put("index.html"') > 0);

  var hub = fs.readFileSync(path.join(ROOT, "app.js"), "utf8");
  assert.ok(hub.indexOf('btn("archief"') >= 0, "hub mist de tegel");
  assert.ok(fs.readFileSync(path.join(ROOT, "sw.js"), "utf8").indexOf("archief") >= 0);
  console.log("knipselmap logica: ok");
}

function apiTests() {
  var dir = fs.mkdtempSync(path.join(os.tmpdir(), "knipselmap-api-"));
  process.env.KNIPSELMAP_STORE = "file";
  process.env.KNIPSELMAP_DATA_DIR = dir;
  process.env.KNIPSELMAP_TOKEN = "test-token-1234567890";
  var handle = require(path.join(ROOT, "knipselmap-api/lib/router")).handle;
  var model = require(path.join(ROOT, "knipselmap-api/lib/model"));

  function call(method, url, body, key) {
    var slug = url.split("?")[0].replace(/^\/api\/?/, "").split("/").filter(Boolean);
    var req = {
      method: method,
      url: url,
      headers: { origin: "http://127.0.0.1:8765", "x-knipselmap-key": key == null ? process.env.KNIPSELMAP_TOKEN : key },
      body: body || {},
      query: { slug: slug }
    };
    var res = {
      statusCode: 0,
      headers: {},
      chunks: [],
      setHeader: function (k, v) { this.headers[String(k).toLowerCase()] = v; },
      end: function (buf) { if (buf) this.chunks.push(Buffer.isBuffer(buf) ? buf : Buffer.from(String(buf))); }
    };
    return handle(req, res).then(function () {
      var raw = Buffer.concat(res.chunks);
      var json = null;
      try { json = JSON.parse(raw.toString("utf8")); } catch (e) {}
      return { status: res.statusCode, json: json, raw: raw, headers: res.headers };
    });
  }

  var stale = [{ id: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", status: "processing", lockedAt: "2020-01-01T00:00:00.000Z", createdAt: "2020-01-01T00:00:00.000Z" }];
  var claimed = model.claimJobs(stale, 1, Date.now());
  assert.strictEqual(claimed.length, 1);
  assert.strictEqual(stale[0].status, "processing");

  return call("GET", "/api/health", null, "").then(function (res) {
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.json.ok, true);
    return call("POST", "/api/intake", { url: "https://x.com/a/status/5?s=1", note: "eerste", source: "manual" }, "fout");
  }).then(function (res) {
    assert.strictEqual(res.status, 401);
    return call("POST", "/api/intake", { url: "https://x.com/a/status/5?s=1", note: "eerste", source: "shortcut" });
  }).then(function (res) {
    assert.strictEqual(res.status, 201, JSON.stringify(res.json));
    assert.strictEqual(res.json.item.url, "https://x.com/a/status/5");
    assert.strictEqual(res.json.item.status, "queued");
    assert.strictEqual(res.json.item.category, "inbox");
    return call("POST", "/api/intake", { url: "https://twitter.com/a/status/5", note: "tweede notitie" });
  }).then(function (res) {
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.json.created, false);
    assert.strictEqual(res.json.duplicate, true);
    assert.strictEqual(res.json.id, res.json.item.id);
    assert.ok(res.json.item.note.indexOf("tweede notitie") >= 0);
    return call("GET", "/api/queue?limit=1");
  }).then(function (res) {
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.json.items.length, 1);
    assert.strictEqual(res.json.items[0].status, "processing");
    var id = res.json.items[0].id;
    return call("GET", "/api/queue?limit=1").then(function (again) {
      assert.strictEqual(again.json.items.length, 0);
      return call("PATCH", "/api/items/" + id, {
        fromWorker: true,
        title: "Gaza en de gijzelaars",
        text: "Een bericht over Gaza en Hamas.",
        transcript: "gesproken tekst over Gaza",
        status: "ready",
        claims: ["Er zijn gijzelaars."],
        warnings: ["Download deels gelukt."]
      });
    }).then(function (patched) {
      assert.strictEqual(patched.status, 200, JSON.stringify(patched.json));
      assert.strictEqual(patched.json.item.suggestion.id, "israel-gaza");
      assert.strictEqual(patched.json.item.suggestedCategory, "israel-gaza");
      assert.strictEqual(patched.json.item.category, "inbox");
      assert.strictEqual(patched.json.item.status, "ready");
      return call("PATCH", "/api/items/" + id, { category: "humor", favorite: true, title: "Mijn titel" });
    }).then(function (user) {
      assert.strictEqual(user.json.item.category, "humor");
      assert.strictEqual(user.json.item.favorite, true);
      assert.strictEqual(user.json.item.title, "Mijn titel");
      return call("PATCH", "/api/items/" + id, { fromWorker: true, title: "Nieuwe downloadtitel", status: "ready", text: "Gaza" });
    }).then(function (workerAgain) {
      assert.strictEqual(workerAgain.json.item.title, "Mijn titel", "titel van Mike moet blijven");
      assert.strictEqual(workerAgain.json.item.category, "humor");
      var jpeg = Buffer.from("ffd8ffe000", "hex");
      return call("POST", "/api/items/" + id + "/media", { kind: "thumb", contentType: "image/jpeg", dataBase64: jpeg.toString("base64") });
    }).then(function (media) {
      assert.strictEqual(media.status, 200, JSON.stringify(media.json));
      return call("GET", "/api/media/" + id + "?kind=thumb");
    }).then(function (media) {
      assert.strictEqual(media.status, 200);
      assert.ok(media.raw.slice(0, 2).toString("hex") === "ffd8");
      return call("POST", "/api/import", { links: logic.importFromWhatsApp(CHAT) });
    }).then(function (imported) {
      assert.strictEqual(imported.status, 200, JSON.stringify(imported.json));
      assert.strictEqual(imported.json.created, 6);
      return call("POST", "/api/import", { links: logic.importFromWhatsApp(CHAT) });
    }).then(function (again) {
      assert.strictEqual(again.json.created, 0);
      assert.strictEqual(again.json.duplicates, 6);
      return call("GET", "/api/items");
    }).then(function (list) {
      assert.ok(list.json.items.length >= 7);
      console.log("knipselmap api: ok");
    });
  });
}

function zipTest() {
  return new Promise(function (resolve, reject) {
    var dir = fs.mkdtempSync(path.join(os.tmpdir(), "knipselmap-zip-"));
    var zip = path.join(dir, "chat.zip");
    var py = spawn("python3", ["-c", "import sys,zipfile; z=zipfile.ZipFile(sys.argv[1],'w'); z.writestr('WhatsApp Chat/_chat.txt', sys.stdin.read()); z.close()", zip], { stdio: ["pipe", "inherit", "inherit"] });
    py.stdin.end(CHAT);
    py.on("exit", function (code) {
      if (code) return reject(new Error("zip maken mislukt"));
      logic.unzipChatText(fs.readFileSync(zip)).then(function (text) {
        var links = logic.importFromWhatsApp(text);
        assert.strictEqual(links.length, 6);
        console.log("knipselmap zip: ok");
        resolve();
      }, reject);
    });
  });
}

function pythonImportTest() {
  return new Promise(function (resolve, reject) {
    var dir = fs.mkdtempSync(path.join(os.tmpdir(), "knipselmap-py-"));
    var file = path.join(dir, "_chat.txt");
    fs.writeFileSync(file, CHAT);
    var py = spawn("python3", [path.join(ROOT, "knipselmap-worker/import_whatsapp.py"), file, "--dry-run"], { cwd: path.join(ROOT, "knipselmap-worker") });
    var out = "";
    py.stdout.on("data", function (b) { out += b; });
    py.stderr.on("data", function (b) { out += b; });
    py.on("exit", function (code) {
      if (code) return reject(new Error(out));
      assert.ok(out.indexOf("6 unieke links") >= 0 || out.indexOf("7 unieke links") >= 0, out);
      assert.ok(out.indexOf("instagram.com") >= 0, out);
      console.log("knipselmap python-import: ok");
      resolve();
    });
  });
}

function chromePath() {
  var candidates = ["/usr/local/bin/google-chrome", "/usr/bin/google-chrome", "/usr/bin/chromium"];
  for (var i = 0; i < candidates.length; i++) if (fs.existsSync(candidates[i])) return candidates[i];
  return "";
}

function loadPuppeteer() {
  try { return require("puppeteer-core"); } catch (e) {}
  try { return require("/tmp/knipselmap-ui/node_modules/puppeteer-core"); } catch (e) {}
  return null;
}

function startStatic(port) {
  return new Promise(function (resolve, reject) {
    var child = spawn("python3", ["-m", "http.server", String(port), "--bind", "127.0.0.1"], { cwd: ROOT, stdio: "ignore" });
    var tries = 0;
    (function ping() {
      var req = http.get("http://127.0.0.1:" + port + "/archief/", function (res) { res.resume(); resolve(child); });
      req.on("error", function () {
        if (++tries > 40) reject(new Error("statische server start niet"));
        else setTimeout(ping, 100);
      });
    })();
  });
}

function startApi(port, dir) {
  return new Promise(function (resolve, reject) {
    var child = spawn(process.execPath, ["dev-server.js"], {
      cwd: path.join(ROOT, "knipselmap-api"),
      env: Object.assign({}, process.env, {
        PORT: String(port),
        HOST: "127.0.0.1",
        KNIPSELMAP_STORE: "file",
        KNIPSELMAP_DATA_DIR: dir,
        KNIPSELMAP_TOKEN: "test-token-1234567890"
      }),
      stdio: "ignore"
    });
    var tries = 0;
    (function ping() {
      var req = http.get("http://127.0.0.1:" + port + "/api/health", function (res) { res.resume(); resolve(child); });
      req.on("error", function () {
        if (++tries > 40) reject(new Error("api start niet"));
        else setTimeout(ping, 100);
      });
    })();
  });
}

async function uiTests() {
  var puppeteer = loadPuppeteer();
  var chrome = chromePath();
  if (!puppeteer || !chrome) {
    console.log("knipselmap ui: overgeslagen (geen puppeteer of Chrome)");
    return;
  }
  var staticPort = 8792;
  var apiPort = 8791;
  var dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "knipselmap-ui-"));
  var web = await startStatic(staticPort);
  var api = await startApi(apiPort, dataDir);
  var browser = await puppeteer.launch({
    executablePath: chrome,
    headless: "new",
    userDataDir: fs.mkdtempSync("/tmp/knipselmap-chrome-"),
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--hide-scrollbars", "--disable-features=ServiceWorker"]
  });
  try {
    var page = await browser.newPage();
    page.on("pageerror", function (err) { page.__errors = (page.__errors || []).concat([String(err)]); });
    async function tap(sel) {
      var last;
      for (var attempt = 0; attempt < 3; attempt++) {
        try {
          await page.waitForSelector(sel, { timeout: 8000 });
          await page.evaluate(function (s) {
            var el = document.querySelector(s);
            el.scrollIntoView({ block: "center" });
            el.click();
          }, sel);
          return;
        } catch (err) {
          last = err;
          await new Promise(function (resolve) { setTimeout(resolve, 250); });
        }
      }
      throw last;
    }
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
    await page.setRequestInterception(true);
    page.on("request", function (req) {
      if (req.url().indexOf("tail999b3a.ts.net") >= 0 || /\/sw\.js(\?|$)/.test(req.url())) req.abort();
      else req.continue({ method: req.method(), headers: req.headers(), postData: req.postData() });
    });
    await page.evaluateOnNewDocument(function () {
      try { localStorage.setItem("knipselmap-demo", "1"); } catch (e) {}
    });
    await page.goto("http://127.0.0.1:" + staticPort + "/archief/", { waitUntil: "domcontentloaded" });
    await page.waitForFunction(function () { return document.body.innerText.indexOf("Netcongestie") >= 0; });
    await tap("[data-act=open][data-id=demo-klimaat]");
    await page.waitForFunction(function () {
      var link = document.querySelector("#title a");
      return document.body.innerText.indexOf("Factcheck") >= 0 &&
        document.body.innerText.indexOf("72% klopt") >= 0 &&
        document.body.innerText.indexOf("warmtepompen") >= 0 &&
        document.body.innerText.indexOf("Originele link") < 0 &&
        link && link.target === "_blank" && link.getAttribute("href").indexOf("x.com/demo/status/1001") >= 0 &&
        document.querySelector("#moveFolder") &&
        document.body.innerText.indexOf("Verplaats naar andere map") >= 0;
    });
    await tap("[data-act=menu]");
    await tap("[data-act=fact]");
    await page.waitForFunction(function () { return (document.getElementById("factText") || {}).value && document.getElementById("factText").value.indexOf("A sterk") >= 0; });
    await tap('a[href="#/item/demo-klimaat/factcheck"]');
    await page.waitForFunction(function () { return document.body.innerText.indexOf("grotendeels") >= 0 && document.body.innerText.indexOf("Netbeheer") >= 0; });
    await tap("[data-tab=inbox]");
    await tap("[data-act=open][data-id=demo-klimaat]");
    await page.waitForFunction(function () { return document.body.innerText.indexOf("Factcheck") >= 0; });
    await page.select("#moveFolder", "klimaat");
    await page.waitForFunction(function () {
      var toast = document.getElementById("toast");
      var sel = document.getElementById("moveFolder");
      return toast && !toast.hidden && toast.textContent.indexOf("Verplaatst naar Klimaat") >= 0 && sel && sel.value === "klimaat";
    });
    await tap("[data-tab=mappen]");
    await page.waitForFunction(function () {
      return document.body.innerText.indexOf("Klimaat & energie") >= 0 &&
        document.body.innerText.indexOf("Oorlog Oekraïne") >= 0 &&
        document.body.innerText.indexOf("Wetenschap") >= 0 &&
        document.body.innerText.indexOf("Inbox") >= 0 &&
        document.body.innerText.indexOf("Goocheltrucs") >= 0 &&
        document.body.innerText.indexOf("Nieuwe map") >= 0;
    });
    var firstBox = await page.$eval("#folderGrid .tile[data-id=recepten]", function (el) {
      var r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    });
    var dragged = await page.evaluate(function (box) {
      var tile = document.querySelector("#folderGrid .tile[data-id=recepten]");
      tile.dispatchEvent(new PointerEvent("pointerdown", {
        bubbles: true, cancelable: true, clientX: box.x + 20, clientY: box.y + 30,
        pointerId: 1, pointerType: "mouse", button: 0, buttons: 1
      }));
      return new Promise(function (resolve) {
        setTimeout(function () {
          document.dispatchEvent(new PointerEvent("pointermove", {
            bubbles: true, cancelable: true, clientX: box.x + box.width + 40, clientY: box.y + 30,
            pointerId: 1, pointerType: "mouse", button: 0, buttons: 1
          }));
          document.dispatchEvent(new PointerEvent("pointerup", {
            bubbles: true, cancelable: true, clientX: box.x + box.width + 40, clientY: box.y + 30,
            pointerId: 1, pointerType: "mouse", button: 0, buttons: 0
          }));
          resolve(JSON.parse(localStorage.getItem("knipselmap-folder-order") || "[]"));
        }, 600);
      });
    }, firstBox);
    assert.ok(dragged.length > 2 && dragged[0] !== "recepten", "volgorde na slepen " + dragged.join(","));
    await page.evaluate(function () {
      document.querySelector("[data-act=map][data-id=recepten]").dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    await tap("[data-act=map][data-id=recepten]");
    await page.waitForFunction(function () {
      return document.body.innerText.indexOf("Citroenpasta") >= 0 &&
        document.body.innerText.indexOf("Automatisch fact-checken") >= 0 &&
        /Fact-checks: \d+\/\d+ klaar/.test(document.body.innerText);
    });
    var mapOverflow = await page.evaluate(function () { return document.documentElement.scrollWidth - document.documentElement.clientWidth; });
    assert.ok(mapOverflow < 2, "overflow map " + mapOverflow);
    await tap("[data-act=open][data-id=demo-recept]");
    await page.waitForFunction(function () { return document.body.innerText.indexOf("Ingrediënten") >= 0 && document.body.innerText.indexOf("sardines") >= 0; });
    await tap("[data-tab=zoeken]");
    await page.waitForSelector("#q");
    await page.evaluate(function () {
      var q = document.getElementById("q");
      q.value = "sardines";
      q.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await page.waitForFunction(function () {
      var q = document.querySelector("header #q");
      var mark = document.querySelector(".row mark");
      return q && !q.hidden && document.body.innerText.indexOf("Citroenpasta") >= 0 &&
        document.body.innerText.indexOf("Alleen video") >= 0 &&
        mark && mark.textContent.toLowerCase().indexOf("sardines") >= 0;
    });
    var overflow = await page.evaluate(function () { return document.documentElement.scrollWidth - document.documentElement.clientWidth; });
    assert.ok(overflow < 2, "overflow mobiel " + overflow);
    var mobileRow = await page.evaluate(function () {
      var row = document.querySelector(".list .row");
      var cs = getComputedStyle(row);
      var star = row.querySelector(".star");
      return { pad: cs.paddingTop, minH: cs.minHeight, wrap: cs.flexWrap, star: star ? getComputedStyle(star).position : "" };
    });
    assert.strictEqual(mobileRow.pad, "6px", "mobiele rij-padding");
    assert.strictEqual(mobileRow.minH, "52px", "mobiele rijhoogte");
    assert.deepStrictEqual(page.__errors || [], []);

    await page.setViewport({ width: 1100, height: 800 });
    var stillSearching = await page.evaluate(function () {
      var box = document.getElementById("topSearch");
      return !!(box && !box.hidden && document.body.innerText.indexOf("Citroenpasta") >= 0);
    });
    if (!stillSearching) {
      await page.evaluate(function () { location.hash = "#/zoeken"; });
      await page.waitForSelector("#q", { visible: true });
      await page.evaluate(function () {
        var q = document.getElementById("q");
        q.value = "sardines";
        q.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await page.waitForFunction(function () { return document.body.innerText.indexOf("Citroenpasta") >= 0; });
    }
    overflow = await page.evaluate(function () { return document.documentElement.scrollWidth - document.documentElement.clientWidth; });
    assert.ok(overflow < 2, "overflow breed " + overflow);
    var wideRow = await page.evaluate(function () {
      var row = document.querySelector(".list .row");
      var cs = getComputedStyle(row);
      var star = row.querySelector(".star");
      var title = row.querySelector(".row-title");
      return {
        pad: cs.paddingTop,
        minH: cs.minHeight,
        wrap: cs.flexWrap,
        title: title ? getComputedStyle(title).fontSize : "",
        starX: star ? star.getBoundingClientRect().left : 0,
        titleX: title ? title.getBoundingClientRect().left : 0
      };
    });
    assert.strictEqual(wideRow.pad, "14px", "desktop rij-padding");
    assert.strictEqual(wideRow.minH, "96px", "desktop rijhoogte");
    assert.strictEqual(wideRow.wrap, "nowrap");
    assert.strictEqual(wideRow.title, "17px");
    assert.ok(wideRow.starX > wideRow.titleX, "factcheck blijft naast de tekst");
    await tap("[data-tab=mappen]");
    await page.waitForSelector("#folderGrid .tile");
    var tiles = await page.evaluate(function () {
      var tile = document.querySelector("#folderGrid .tile");
      var box = tile.getBoundingClientRect();
      var cs = getComputedStyle(tile);
      return { w: box.width, minH: cs.minHeight, name: getComputedStyle(tile.querySelector(".name")).fontSize };
    });
    assert.ok(tiles.w >= 260, "tegelbreedte " + tiles.w);
    assert.strictEqual(tiles.minH, "132px");
    assert.strictEqual(tiles.name, "18px");
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
    var phoneTiles = await page.evaluate(function () {
      var tile = document.querySelector("#folderGrid .tile");
      var box = tile.getBoundingClientRect();
      var cs = getComputedStyle(tile);
      return { w: box.width, minH: cs.minHeight, name: getComputedStyle(tile.querySelector(".name")).fontSize };
    });
    assert.ok(phoneTiles.w < 150, "mobiele tegel " + phoneTiles.w);
    assert.strictEqual(phoneTiles.minH, "78px");
    assert.strictEqual(phoneTiles.name, "12px");
    await page.setViewport({ width: 1100, height: 800 });

    var koppel = await browser.newPage();
    koppel.on("pageerror", function (err) { koppel.__errors = (koppel.__errors || []).concat([String(err)]); });
    await koppel.setRequestInterception(true);
    koppel.on("request", function (req) {
      if (req.url().indexOf("tail999b3a.ts.net") >= 0 || /\/sw\.js(\?|$)/.test(req.url())) req.abort();
      else req.continue({ method: req.method(), headers: req.headers(), postData: req.postData() });
    });
    await koppel.evaluateOnNewDocument(function () { try { localStorage.clear(); } catch (e) {} });
    await koppel.goto("http://127.0.0.1:" + staticPort + "/archief/#/koppel?api=" + encodeURIComponent("http://example.com") + "&key=" + encodeURIComponent("te-kort"), { waitUntil: "domcontentloaded" });
    await koppel.waitForFunction(function () {
      return location.hash.indexOf("koppel") < 0 && document.getElementById("settingsForm");
    });
    assert.ok(koppel.url().indexOf("example.com") < 0, koppel.url());
    assert.ok(koppel.url().indexOf("te-kort") < 0, koppel.url());
    assert.strictEqual(await koppel.evaluate(function () { return localStorage.getItem("knipselmap-settings"); }), null);
    var badToast = await koppel.$eval("#toast", function (el) { return el.hidden ? "" : el.textContent; });
    assert.ok(badToast.indexOf("API-adres") >= 0, badToast);

    await koppel.goto("http://127.0.0.1:" + staticPort + "/archief/#/koppel?api=" + encodeURIComponent("http://127.0.0.1:" + apiPort + "/") + "&key=" + encodeURIComponent("test-token-1234567890"), { waitUntil: "domcontentloaded" });
    await koppel.waitForFunction(function () {
      return location.hash === "#/inbox" && document.body.innerText.indexOf("Link plakken") >= 0;
    });
    assert.ok(koppel.url().indexOf("test-token") < 0, koppel.url());
    var stored = await koppel.evaluate(function () { return JSON.parse(localStorage.getItem("knipselmap-settings") || "{}"); });
    assert.strictEqual(stored.api, "https://mac-mini-van-michael.tail999b3a.ts.net:10000");
    assert.strictEqual(stored.key, "test-token-1234567890");
    assert.deepStrictEqual(koppel.__errors || [], []);
    console.log("knipselmap ui: ok");
  } finally {
    await browser.close();
    web.kill("SIGTERM");
    api.kill("SIGTERM");
  }
}

logicTests();
apiTests().then(zipTest).then(pythonImportTest).then(uiTests).catch(function (err) {
  console.error(err);
  process.exit(1);
});
