/* node tests/knipselmap-inbox.test.js */
"use strict";

var assert = require("assert");
var fs = require("fs");
var http = require("http");
var os = require("os");
var path = require("path");

var ROOT = path.join(__dirname, "..");
var logic = require(path.join(ROOT, "knipselmap-api/lib/logic"));
var { openStore } = require(path.join(ROOT, "knipselmap-server/db"));
var { createServer } = require(path.join(ROOT, "knipselmap-server/server"));
var { moveToInbox } = require(path.join(ROOT, "knipselmap-server/scripts/move-to-inbox"));
var { findDuplicates } = require(path.join(ROOT, "knipselmap-server/scripts/find-duplicates"));

process.env.KNIPSELMAP_TOKEN = "test-token-1234567890";

function listen(server) {
  return new Promise(function (resolve) {
    server.listen(0, "127.0.0.1", function () { resolve(server.address().port); });
  });
}

function request(port, method, urlPath, body) {
  return new Promise(function (resolve, reject) {
    var data = body ? JSON.stringify(body) : null;
    var headers = { "x-knipselmap-key": process.env.KNIPSELMAP_TOKEN };
    if (data) {
      headers["content-type"] = "application/json";
      headers["content-length"] = Buffer.byteLength(data);
    }
    var req = http.request({ host: "127.0.0.1", port: port, method: method, path: urlPath, headers: headers }, function (res) {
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
    if (data) req.end(data); else req.end();
  });
}

function until(label, fn) {
  var start = Date.now();
  return new Promise(function (resolve, reject) {
    (function step() {
      Promise.resolve().then(fn).then(function (ok) {
        if (ok) resolve();
        else if (Date.now() - start > 4000) reject(new Error("timeout " + label));
        else setTimeout(step, 20);
      }, reject);
    })();
  });
}

async function main() {
  assert.strictEqual(logic.canonicalUrl("https://WWW.YouTube.com/watch?v=abc&si=1&utm_source=x"), "https://youtube.com/watch?v=abc");
  assert.strictEqual(logic.canonicalUrl("https://x.com/someone/status/9?t=abc&s=20"), "https://x.com/someone/status/9");
  assert.ok(logic.sameLink("https://www.youtube.com/watch?v=abc", "https://m.youtube.com/watch?v=abc&feature=share"));

  var dupes = findDuplicates([
    { id: "a", url: "https://www.youtube.com/watch?v=abc", category: "klimaat" },
    { id: "b", url: "https://youtu.be/abc", category: "inbox" },
    { id: "c", url: "https://nos.nl/artikel/1", category: "inbox" }
  ]);
  assert.strictEqual(dupes.length, 1);
  assert.deepStrictEqual(dupes[0].items.map(function (row) { return row.id; }), ["a", "b"]);

  var dir = fs.mkdtempSync(path.join(os.tmpdir(), "knipselmap-inbox-"));
  var store = openStore(dir);
  await store.upsertItem({
    id: "11111111-2222-3333-4444-555555555555",
    url: "https://www.youtube.com/watch?v=oudfilmpje",
    platform: "youtube",
    status: "ready",
    category: "reizen",
    categoryLocked: true,
    title: "Oude film",
    text: "Dit is een lange tekst over een oude film die al in Reizen staat en niet nog eens in de inbox mag.",
    createdAt: "2026-01-01T00:00:00.000Z"
  });
  var server = createServer(store, {
    factcheck: true,
    fetch: function () {
      return Promise.resolve(new Response(JSON.stringify({ id: "job-1", status: "klaar", check: { score: 10, totaal: "onbekend", conclusie: "x", claims: [] } }), { status: 200 }));
    },
    samenvatUrl: "http://samenvat.test",
    readAuto: function () { return { "israel-gaza": true }; },
    pollMs: 15,
    tickMs: 20,
    paceMs: 0,
    retryMs: 40,
    maxMs: 2000
  });
  var port = await listen(server);
  try {
    var again = await request(port, "POST", "/api/intake", { url: "https://youtu.be/oudfilmpje?si=deel", source: "whatsapp" });
    assert.strictEqual(again.json.duplicate, true);
    assert.strictEqual(again.json.id, "11111111-2222-3333-4444-555555555555");
    assert.strictEqual(again.json.item.category, "reizen");

    var fresh = await request(port, "POST", "/api/intake", { url: "https://example.com/gaza-bericht", note: "nieuw", source: "manual" });
    assert.strictEqual(fresh.status, 201);
    assert.strictEqual(fresh.json.item.category, "inbox");
    assert.strictEqual(fresh.json.item.categoryLocked, false);
    var id = fresh.json.item.id;

    var filed = await request(port, "PATCH", "/api/items/" + id, {
      fromWorker: true,
      title: "Gaza en de gijzelaars",
      text: "Een lang bericht over Gaza en Hamas met genoeg woorden om later te controleren.",
      status: "ready"
    });
    assert.strictEqual(filed.json.item.category, "inbox");
    assert.strictEqual(filed.json.item.suggestedCategory, "israel-gaza");

    var moved = await request(port, "PATCH", "/api/items/" + id, { category: "israel-gaza" });
    assert.strictEqual(moved.json.item.category, "israel-gaza");
    assert.strictEqual(moved.json.item.categoryLocked, true);
    await until("autofact", async function () {
      var row = await request(port, "GET", "/api/items/" + id);
      var fc = row.json.item.factcheck;
      return fc && fc.source === "auto" && (fc.status === "queued" || fc.status === "running" || fc.status === "done");
    });

    var back = await moveToInbox(store, [id, "bestaat-niet"]);
    assert.deepStrictEqual(back.missing, ["bestaat-niet"]);
    var after = await request(port, "GET", "/api/items/" + id);
    assert.strictEqual(after.json.item.category, "inbox");
    assert.strictEqual(after.json.item.categoryLocked, false);
    console.log("knipselmap inbox: ok");
  } finally {
    await new Promise(function (resolve) { server.close(resolve); });
  }
}

main().catch(function (err) {
  console.error(err);
  process.exit(1);
});
