/* node tests/knipselmap-autofact.test.js */
"use strict";

var assert = require("assert");
var fs = require("fs");
var http = require("http");
var os = require("os");
var path = require("path");

var ROOT = path.join(__dirname, "..");
var { openStore } = require(path.join(ROOT, "knipselmap-server/db"));
var { createServer } = require(path.join(ROOT, "knipselmap-server/server"));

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
      host: "127.0.0.1", port: port, method: method, path: urlPath,
      headers: Object.assign({ "x-knipselmap-key": process.env.KNIPSELMAP_TOKEN }, data ? { "content-type": "application/json", "content-length": Buffer.byteLength(data) } : {})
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
    if (data) req.end(data); else req.end();
  });
}

function until(label, fn) {
  var start = Date.now();
  return new Promise(function (resolve, reject) {
    (function step() {
      Promise.resolve().then(fn).then(function (ok) {
        if (ok) resolve();
        else if (Date.now() - start > 8000) reject(new Error("timeout " + label));
        else setTimeout(step, 20);
      }, reject);
    })();
  });
}

function item(id, url, category, title) {
  return {
    id: id, url: url, platform: "web", status: "ready", source: "manual",
    category: category, title: title || "Titel",
    text: "Dit is een lange tekst over een bewering die gecontroleerd moet worden met genoeg woorden voor de factcheck.",
    capturedAt: "2026-12-01T00:00:00", createdAt: "2026-12-01T00:00:00.000Z"
  };
}

async function main() {
  var dir = fs.mkdtempSync(path.join(os.tmpdir(), "knipselmap-autofact-"));
  var store = openStore(dir);
  var gaza = item("aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", "https://example.com/gaza-1", "israel-gaza", "Gaza bericht");
  var klimaat = item("bbbbbbbb-bbbb-cccc-dddd-eeeeeeeeeeee", "https://example.com/klimaat-1", "klimaat", "FOUTCHECK klimaat");
  var hand = item("cccccccc-bbbb-cccc-dddd-eeeeeeeeeeee", "https://example.com/hand-1", "recepten", "Handmatig");
  await store.upsertItem(gaza);
  await store.upsertItem(klimaat);
  await store.upsertItem(hand);
  var autos = {};
  var release;
  var gate = new Promise(function (resolve) { release = resolve; });
  var posted = [];
  var fails = {};
  function mockFetch(url, opt) {
    if (String(url).endsWith("/api/check")) {
      var body = JSON.parse(opt.body);
      var id = "job-" + (posted.length + 1);
      posted.push(body);
      fails[id] = body.text && body.text.indexOf("FOUTCHECK") >= 0 ? 0 : -1;
      if (posted.length === 1) {
        return gate.then(function () {
          return new Response(JSON.stringify({ id: id }), { status: 200 });
        });
      }
      return Promise.resolve(new Response(JSON.stringify({ id: id }), { status: 200 }));
    }
    var match = String(url).match(/\/api\/jobs\/([^/?]+)/);
    var jobId = decodeURIComponent(match[1]);
    if (fails[jobId] >= 0) {
      fails[jobId] += 1;
      return Promise.resolve(new Response(JSON.stringify({ id: jobId, status: "fout", error: "geen bron" }), { status: 200 }));
    }
    return Promise.resolve(new Response(JSON.stringify({
      id: jobId, status: "klaar",
      check: { score: 40, totaal: "deels", conclusie: "Deels.", claims: [], extra_bronnen: [], model: "test" }
    }), { status: 200 }));
  }
  var server = createServer(store, {
    factcheck: true,
    fetch: mockFetch,
    samenvatUrl: "http://samenvat.test",
    readAuto: function () { return autos; },
    pollMs: 15,
    tickMs: 20,
    paceMs: 0,
    retryMs: 40,
    maxMs: 5000
  });
  var port = await listen(server);
  try {
    var list = await request(port, "GET", "/api/folders");
    assert.strictEqual(list.status, 200);
    var byId = {};
    list.json.folders.forEach(function (row) { byId[row.id] = row; });
    assert.strictEqual(byId["israel-gaza"].autoFactcheck, true);
    assert.strictEqual(byId.recepten.autoFactcheck, false);
    assert.strictEqual(byId.klimaat.autoFactcheck, false);

    var quiet = await request(port, "GET", "/api/items/" + klimaat.id);
    assert.ok(!quiet.json.item.factcheck || !quiet.json.item.factcheck.status);

    var manual = await request(port, "POST", "/api/items/" + hand.id + "/factcheck");
    assert.strictEqual(manual.json.item.factcheck.source, "manual");
    await until("manual-running", async function () {
      var row = await request(port, "GET", "/api/items/" + hand.id);
      return row.json.item.factcheck.status === "running" && posted.length === 1;
    });
    autos["israel-gaza"] = true;
    await until("gaza-queued", async function () {
      var row = await request(port, "GET", "/api/items/" + gaza.id);
      return row.json.item.factcheck && row.json.item.factcheck.status === "queued" && row.json.item.factcheck.source === "auto";
    });
    assert.strictEqual(posted.length, 1, "automatische check wacht op de handmatige");
    assert.ok(posted[0].text.indexOf("Handmatig") >= 0);

    release();
    await until("hand-done", async function () {
      var row = await request(port, "GET", "/api/items/" + hand.id);
      return row.json.item.factcheck.status === "done";
    });

    var turned = await request(port, "PUT", "/api/folders/klimaat", { autoFactcheck: true });
    assert.strictEqual(turned.status, 200);
    var klimaatRow = turned.json.folders.filter(function (row) { return row.id === "klimaat"; })[0];
    assert.strictEqual(klimaatRow.autoFactcheck, true);
    assert.ok(klimaatRow.pending >= 1 || klimaatRow.done + klimaatRow.error >= 0);

    await until("klimaat-error", async function () {
      var row = await request(port, "GET", "/api/items/" + klimaat.id);
      return row.json.item.factcheck && row.json.item.factcheck.status === "error" && row.json.item.factcheck.attempts === 2;
    });
    await until("gaza-done", async function () {
      var row = await request(port, "GET", "/api/items/" + gaza.id);
      return row.json.item.factcheck.status === "done";
    });
    var prog = await request(port, "GET", "/api/folders");
    var gazaProg = prog.json.folders.filter(function (row) { return row.id === "israel-gaza"; })[0];
    assert.strictEqual(gazaProg.done, 1);
    assert.strictEqual(gazaProg.ready, 1);
    console.log("knipselmap autofact: ok");
  } finally {
    await new Promise(function (resolve) { server.close(resolve); });
  }
}

main().catch(function (err) {
  console.error(err);
  process.exit(1);
});
