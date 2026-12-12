/* node tests/knipselmap-factcheck.test.js */
"use strict";

var assert = require("assert");
var fs = require("fs");
var http = require("http");
var os = require("os");
var path = require("path");

var ROOT = path.join(__dirname, "..");
var { openStore } = require(path.join(ROOT, "knipselmap-server/db"));
var { createServer } = require(path.join(ROOT, "knipselmap-server/server"));
var fact = require(path.join(ROOT, "knipselmap-server/factcheck"));
var { itemFromSnapshot } = require(path.join(ROOT, "knipselmap-server/scripts/restore-snapshot"));

process.env.KNIPSELMAP_TOKEN = "test-token-1234567890";

function listen(server) {
  return new Promise(function (resolve) {
    server.listen(0, "127.0.0.1", function () { resolve(server.address().port); });
  });
}

function request(port, method, urlPath, body) {
  return new Promise(function (resolve, reject) {
    var data = body ? JSON.stringify(body) : null;
    var req = http.request({
      host: "127.0.0.1",
      port: port,
      method: method,
      path: urlPath,
      headers: Object.assign({
        "x-knipselmap-key": process.env.KNIPSELMAP_TOKEN
      }, data ? { "content-type": "application/json", "content-length": Buffer.byteLength(data) } : {})
    }, function (res) {
      var chunks = [];
      res.on("data", function (c) { chunks.push(c); });
      res.on("end", function () {
        var raw = Buffer.concat(chunks);
        var json = null;
        try { json = JSON.parse(raw.toString("utf8")); } catch (e) {}
        resolve({ status: res.statusCode, json: json });
      });
    });
    req.on("error", reject);
    if (data) req.end(data);
    else req.end();
  });
}

function until(fn) {
  var start = Date.now();
  return new Promise(function (resolve, reject) {
    (function step() {
      Promise.resolve().then(fn).then(function (ok) {
        if (ok) resolve();
        else if (Date.now() - start > 4000) reject(new Error("timeout"));
        else setTimeout(step, 20);
      }, reject);
    })();
  });
}

function baseItem(id, url, extra) {
  return Object.assign({
    id: id,
    url: url,
    platform: "web",
    status: "ready",
    source: "manual",
    note: "",
    title: "",
    previewDescription: "",
    text: "",
    transcript: "",
    category: "",
    tags: [],
    capturedAt: "2026-12-01T00:00:00",
    createdAt: "2026-12-01T00:00:00.000Z",
    mediaFiles: []
  }, extra || {});
}

async function main() {
  var words = [];
  for (var i = 0; i < 45; i++) words.push("zin" + i);
  var longText = words.join(" ");
  var article = baseItem("aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", "https://example.com/warmtepomp-artikel", {
    title: "Warmtepompen",
    previewDescription: "Een beschrijving van het net.",
    note: "Doorgestuurd door Mike.",
    text: longText,
    transcript: "En dit is de transcriptie van het gesprek."
  });
  var doc = fact.factcheckDocument(article);
  assert.ok(doc.indexOf("TITEL: Warmtepompen") === 0);
  assert.ok(doc.indexOf("BESCHRIJVING: Een beschrijving van het net.") >= 0);
  assert.ok(doc.indexOf("TEKST VAN HET BERICHT: Doorgestuurd door Mike.\n" + longText) >= 0);
  assert.ok(doc.indexOf("TRANSCRIPTIE: En dit is de transcriptie") >= 0);
  assert.ok(fact.contentWords(article) >= 40);
  assert.strictEqual(fact.isVideo(article), false);
  assert.ok(fact.buildInput(article).text);

  var clip = baseItem("bbbbbbbb-bbbb-cccc-dddd-eeeeeeeeeeee", "https://www.youtube.com/watch?v=abcdefghijk", {
    platform: "youtube",
    title: "Kort",
    mediaFiles: [{ name: "a.mp4", kind: "video" }]
  });
  assert.strictEqual(fact.isVideo(clip), true);
  assert.strictEqual(fact.buildInput(clip).url, clip.url);

  var reel = baseItem("cccccccc-bbbb-cccc-dddd-eeeeeeeeeeee", "https://www.instagram.com/reel/AbCdEfGhIj/", { platform: "instagram", title: "Hi" });
  assert.strictEqual(fact.isVideo(reel), true);
  var photo = baseItem("dddddddd-bbbb-cccc-dddd-eeeeeeeeeeee", "https://www.instagram.com/p/AbCdEfGhIj/", { platform: "instagram", title: "Foto" });
  assert.strictEqual(fact.isVideo(photo), false);
  assert.strictEqual(fact.buildInput(photo).error, "Te weinig tekst om te controleren.");

  var dir = fs.mkdtempSync(path.join(os.tmpdir(), "knipselmap-fact-"));
  var bare = itemFromSnapshot({
    id: "eeeeeeee-bbbb-cccc-dddd-eeeeeeeeeeee",
    url: "https://example.com/zonder-foto",
    hasThumb: true,
    thumbPath: "thumb",
    hasImage: true
  }, dir);
  assert.strictEqual(bare.thumbPath, "");
  assert.strictEqual(bare.imagePath, "");
  fs.mkdirSync(path.join(dir, "media", bare.id), { recursive: true });
  fs.writeFileSync(path.join(dir, "media", bare.id, "thumb.jpg"), Buffer.from([0xff, 0xd8, 0xff]));
  fs.writeFileSync(path.join(dir, "media", bare.id, "image.png"), Buffer.from([0x89, 0x50]));
  var withFile = itemFromSnapshot({
    id: bare.id,
    url: "https://example.com/zonder-foto",
    hasThumb: true,
    hasImage: true
  }, dir);
  assert.strictEqual(withFile.thumbPath, "thumb");
  assert.strictEqual(withFile.imagePath, "image");

  var jobs = {};
  var posted = [];
  var releaseFirst = null;
  var firstHeld = new Promise(function (resolve) { releaseFirst = resolve; });
  function mockFetch(url, opt) {
    var pathName = String(url);
    if (pathName.endsWith("/api/check")) {
      var body = JSON.parse(opt.body);
      var id = "job-" + (posted.length + 1);
      posted.push(body);
      jobs[id] = { body: body, polls: 0 };
      return Promise.resolve(new Response(JSON.stringify({ id: id }), { status: 200 }));
    }
    var match = pathName.match(/\/api\/jobs\/([^/?]+)/);
    if (!match) return Promise.resolve(new Response("{}", { status: 404 }));
    var job = jobs[decodeURIComponent(match[1])];
    job.polls += 1;
    if (job.body.text && job.body.text.indexOf("FOUTCASE") >= 0) {
      return Promise.resolve(new Response(JSON.stringify({ id: match[1], status: "fout", error: "geen bron" }), { status: 200 }));
    }
    if (posted[0] === job.body && job.polls === 1) {
      return firstHeld.then(function () {
        return new Response(JSON.stringify({
          id: match[1],
          status: "klaar",
          check: {
            score: 72,
            totaal: "klopt",
            onderwerp: "Net",
            spreker: "Iemand",
            conclusie: "Het klopt grotendeels.",
            framing: "Eenzijdig.",
            claims: [{ tijd: "0:01", bewering: "Het net zit vol.", oordeel: "deels", uitleg: "Niet overal.", bronnen: [{ titel: "Netbeheer", url: "https://example.com/bron" }] }],
            extra_bronnen: [{ titel: "ACM", url: "https://example.com/acm" }],
            model: "test"
          }
        }), { status: 200 });
      });
    }
    if (job.polls < 2) {
      return Promise.resolve(new Response(JSON.stringify({ id: match[1], status: "bezig" }), { status: 200 }));
    }
    return Promise.resolve(new Response(JSON.stringify({
      id: match[1],
      status: "klaar",
      check: { score: null, totaal: "onbekend", conclusie: "Niet te zeggen.", claims: [], extra_bronnen: [], model: "test" }
    }), { status: 200 }));
  }

  var store = openStore(dir);
  await store.upsertItem(article);
  await store.upsertItem(clip);
  var broken = baseItem("ffffffff-bbbb-cccc-dddd-eeeeeeeeeeee", "https://example.com/fout-stuk", {
    title: "FOUTCASE",
    text: "FOUTCASE " + longText
  });
  await store.upsertItem(broken);
  var server = createServer(store, {
    factcheck: true,
    fetch: mockFetch,
    samenvatUrl: "http://samenvat.test",
    pollMs: 15,
    tickMs: 20,
    maxMs: 5000
  });
  var port = await listen(server);
  try {
    var idleWrites = store.stats().writes;
    await new Promise(function (resolve) { setTimeout(resolve, 70); });
    assert.strictEqual(store.stats().writes, idleWrites, "lege factcheck-wachtrij mag niet schrijven");

    var queued = await request(port, "POST", "/api/items/" + article.id + "/factcheck");
    assert.strictEqual(queued.status, 200, JSON.stringify(queued.json));
    assert.strictEqual(queued.json.item.factcheck.status, "queued");
    assert.ok(queued.json.item.factcheck.requestedAt);

    await until(async function () {
      var row = await request(port, "GET", "/api/items/" + article.id);
      return row.json.item.factcheck.status === "running" && posted.length === 1;
    });
    var second = await request(port, "POST", "/api/items/" + clip.id + "/factcheck");
    assert.strictEqual(second.json.item.factcheck.status, "queued");
    var whileBusy = await request(port, "GET", "/api/items/" + clip.id);
    assert.strictEqual(whileBusy.json.item.factcheck.status, "queued");
    assert.strictEqual(posted.length, 1, "tweede factcheck mag nog niet naar samenvat");
    assert.ok(posted[0].text.indexOf("TITEL: Warmtepompen") >= 0);
    assert.ok(posted[0].text.indexOf("Nederlands") >= 0);
    assert.strictEqual(posted[0].taal, "nl");
    assert.ok(!posted[0].url);

    releaseFirst();
    await until(async function () {
      var row = await request(port, "GET", "/api/items/" + article.id);
      return row.json.item.factcheck.status === "done";
    });
    await until(async function () {
      var row = await request(port, "GET", "/api/items/" + clip.id);
      return row.json.item.factcheck.status === "done";
    });
    assert.strictEqual(posted.length, 2);
    assert.strictEqual(posted[1].url, clip.url);
    assert.ok(!posted[1].text);
    assert.strictEqual(posted[1].taal, "nl");
    assert.ok(posted[1].instructie.indexOf("Nederlands") >= 0);

    var list = await request(port, "GET", "/api/items");
    var listed = list.json.items.filter(function (it) { return it.id === article.id; })[0];
    assert.deepStrictEqual(listed.factcheck, { status: "done", score: 72, totaal: "klopt" });
    var detail = await request(port, "GET", "/api/items/" + article.id);
    assert.strictEqual(detail.json.item.factcheck.conclusie, "Het klopt grotendeels.");
    assert.strictEqual(detail.json.item.factcheck.claims[0].oordeel, "deels");
    assert.strictEqual(detail.json.item.factcheck.samenvatJobId, "job-1");
    assert.strictEqual(detail.json.item.factcheck.model, "test");

    var unknown = await request(port, "GET", "/api/items/" + clip.id);
    assert.strictEqual(unknown.json.item.factcheck.score, null);
    assert.strictEqual(unknown.json.item.factcheck.totaal, "onbekend");

    var again = await request(port, "POST", "/api/items/" + article.id + "/factcheck");
    assert.strictEqual(again.json.item.factcheck.status, "queued");
    assert.strictEqual(again.json.item.factcheck.score, undefined);

    await request(port, "POST", "/api/items/" + broken.id + "/factcheck");
    await until(async function () {
      var row = await request(port, "GET", "/api/items/" + broken.id);
      return row.json.item.factcheck.status === "error";
    });
    var failed = await request(port, "GET", "/api/items/" + broken.id);
    assert.ok(failed.json.item.factcheck.error.indexOf("geen bron") >= 0);

    var missing = await request(port, "POST", "/api/items/99999999-bbbb-cccc-dddd-eeeeeeeeeeee/factcheck");
    assert.strictEqual(missing.status, 404);
    console.log("knipselmap factcheck: ok");
  } finally {
    await new Promise(function (resolve) { server.close(resolve); });
  }
}

main().catch(function (err) {
  console.error(err);
  process.exit(1);
});
