/* node tests/knipselmap-search.test.js */
"use strict";

var assert = require("assert");
var fs = require("fs");
var http = require("http");
var os = require("os");
var path = require("path");

var ROOT = path.join(__dirname, "..");
var { openStore } = require(path.join(ROOT, "knipselmap-server/db"));
var { createServer } = require(path.join(ROOT, "knipselmap-server/server"));
var { fold, searchItems } = require(path.join(ROOT, "knipselmap-server/search"));

process.env.KNIPSELMAP_TOKEN = "test-token-1234567890";

function listen(server) {
  return new Promise(function (resolve) {
    server.listen(0, "127.0.0.1", function () { resolve(server.address().port); });
  });
}

function request(port, method, urlPath, key) {
  return new Promise(function (resolve, reject) {
    var headers = {};
    if (key !== null) headers["x-knipselmap-key"] = key || process.env.KNIPSELMAP_TOKEN;
    var req = http.request({
      host: "127.0.0.1", port: port, method: method, path: urlPath, headers: headers
    }, function (res) {
      var chunks = [];
      res.on("data", function (c) { chunks.push(c); });
      res.on("end", function () {
        var raw = Buffer.concat(chunks).toString("utf8");
        var json = null;
        try { json = JSON.parse(raw); } catch (e) {}
        resolve({ status: res.statusCode, json: json });
      });
    });
    req.on("error", reject);
    req.end();
  });
}

function item(id, extra) {
  return Object.assign({
    id: id,
    url: "https://example.com/" + id,
    platform: "web",
    status: "ready",
    title: "Titel",
    text: "Wat tekst over een bericht.",
    createdAt: "2026-01-01T00:00:00.000Z"
  }, extra);
}

async function main() {
  assert.strictEqual(fold("Israël"), "israel");
  assert.strictEqual(fold("Ĳssel"), "ijssel");

  var ranked = searchItems([
    item("oud", { title: "Israël en Gaza", createdAt: "2026-01-01T00:00:00.000Z", category: "israel-gaza" }),
    item("nieuw-titel", { title: "Israel update", createdAt: "2026-06-01T00:00:00.000Z", platform: "instagram" }),
    item("body", { title: "Weerbericht", transcript: "Het gaat over israel, niet de titel.", createdAt: "2026-08-01T00:00:00.000Z", platform: "youtube", url: "https://www.youtube.com/watch?v=abc" }),
    item("feiten", { title: "Anders", factcheck: { status: "done", conclusie: "De grensclaim klopt deels." }, createdAt: "2026-02-01T00:00:00.000Z" }),
    item("los", { title: "Recept", platform: "tiktok" })
  ], { q: "israel" });
  assert.deepStrictEqual(ranked.hits.map(function (hit) { return hit.item.id; }), ["nieuw-titel", "oud", "body"]);
  assert.strictEqual(ranked.hits[0].titleHit, true);
  assert.strictEqual(ranked.hits[2].titleHit, false);
  assert.ok(ranked.hits[2].snippet.toLowerCase().indexOf("israel") >= 0);

  var both = searchItems([
    item("beide", { title: "Israël en Gaza" }),
    item("een", { title: "Israel update" })
  ], { q: "israel gaza" });
  assert.deepStrictEqual(both.hits.map(function (hit) { return hit.item.id; }), ["beide"]);

  var video = searchItems([
    item("clip", { title: "Israel update", platform: "youtube" }),
    item("stuk", { title: "Israël en Gaza", platform: "web" })
  ], { q: "israel", video: true });
  assert.deepStrictEqual(video.hits.map(function (hit) { return hit.item.id; }), ["clip"]);

  var mapOnly = searchItems([
    item("gaza", { title: "Israël", category: "israel-gaza" }),
    item("elders", { title: "Israel", category: "klimaat" })
  ], { q: "israel", category: "israel-gaza" });
  assert.deepStrictEqual(mapOnly.hits.map(function (hit) { return hit.item.id; }), ["gaza"]);

  var fact = searchItems([
    item("fc", { factcheck: { conclusie: "De grensclaim klopt deels." } })
  ], { q: "grensclaim" });
  assert.strictEqual(fact.total, 1);

  var empty = searchItems([item("x", { title: "Iets" })], { q: "" });
  assert.strictEqual(empty.total, 0);

  var many = [];
  for (var n = 0; n < 1200; n++) {
    many.push(item("id-" + n, {
      title: "Bericht " + n,
      transcript: n === 777 ? "uniekzoekwoord in een lang verhaal" : "gewone tekst " + n,
      createdAt: "2026-01-01T00:00:" + String(n % 60).padStart(2, "0") + ".000Z"
    }));
  }
  var started = Date.now();
  var bulk = searchItems(many, { q: "uniekzoekwoord" });
  assert.ok(Date.now() - started < 500, "zoeken duurde " + (Date.now() - started) + "ms");
  assert.strictEqual(bulk.total, 1);
  assert.strictEqual(bulk.hits[0].item.id, "id-777");

  var dir = fs.mkdtempSync(path.join(os.tmpdir(), "knipselmap-search-"));
  var store = openStore(dir);
  await store.upsertItem(item("aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", {
    title: "Israël reportage",
    author: "Samenvatter",
    platform: "instagram",
    category: "israel-gaza"
  }));
  var before = store.stats().writes;
  var server = createServer(store, { factcheck: false });
  var port = await listen(server);
  try {
    var denied = await request(port, "GET", "/api/search?q=israel", null);
    assert.strictEqual(denied.status, 401);
    var found = await request(port, "GET", "/api/search?q=israel&platform=instagram&category=israel-gaza");
    assert.strictEqual(found.status, 200);
    assert.strictEqual(found.json.total, 1);
    assert.strictEqual(found.json.items[0].title, "Israël reportage");
    assert.strictEqual(found.json.items[0].author, "Samenvatter");
    var none = await request(port, "GET", "/api/search?q=israel&video=1");
    assert.strictEqual(none.json.total, 0);
    var bad = await request(port, "GET", "/api/search?q=israel&category=bestaat-niet");
    assert.strictEqual(bad.status, 400);
    assert.strictEqual(store.stats().writes, before, "zoeken schrijft niets");
    console.log("knipselmap search: ok");
  } finally {
    await new Promise(function (resolve) { server.close(resolve); });
  }
}

main().catch(function (err) {
  console.error(err);
  process.exit(1);
});
