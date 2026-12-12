/* node tests/knipselmap-server.test.js */
"use strict";

var assert = require("assert");
var fs = require("fs");
var http = require("http");
var os = require("os");
var path = require("path");
var { spawn } = require("child_process");

var ROOT = path.join(__dirname, "..");
var logic = require(path.join(ROOT, "knipselmap-api/lib/logic"));
var { openStore } = require(path.join(ROOT, "knipselmap-server/db"));
var { createServer } = require(path.join(ROOT, "knipselmap-server/server"));
var { recategorize } = require(path.join(ROOT, "knipselmap-server/scripts/recategorize"));

process.env.KNIPSELMAP_TOKEN = "test-token-1234567890";
process.env.KNIPSELMAP_ORIGINS = "https://michaelhofsteenge-art.github.io";

function listen(server) {
  return new Promise(function (resolve) {
    server.listen(0, "127.0.0.1", function () { resolve(server.address().port); });
  });
}

function request(port, method, urlPath, body, headers) {
  return new Promise(function (resolve, reject) {
    var data = body ? JSON.stringify(body) : null;
    var hdrs = Object.assign({
      "x-knipselmap-key": process.env.KNIPSELMAP_TOKEN,
      origin: "https://michaelhofsteenge-art.github.io"
    }, headers || {}, data ? { "content-type": "application/json", "content-length": Buffer.byteLength(data) } : {});
    Object.keys(hdrs).forEach(function (key) { if (hdrs[key] == null) delete hdrs[key]; });
    var req = http.request({
      host: "127.0.0.1",
      port: port,
      method: method,
      path: urlPath,
      headers: hdrs
    }, function (res) {
      var chunks = [];
      res.on("data", function (c) { chunks.push(c); });
      res.on("end", function () {
        var raw = Buffer.concat(chunks);
        var json = null;
        try { json = JSON.parse(raw.toString("utf8")); } catch (e) {}
        resolve({ status: res.statusCode, headers: res.headers, json: json, raw: raw });
      });
    });
    req.on("error", reject);
    if (data) req.end(data);
    else req.end();
  });
}

async function main() {
  var setup = logic.validateSetup("https://mac-mini-van-michael.tail999b3a.ts.net:8443/", "test-token-1234567890");
  assert.strictEqual(setup.ok, true);
  assert.strictEqual(setup.api, "https://mac-mini-van-michael.tail999b3a.ts.net:8443");

  var catDir = fs.mkdtempSync(path.join(os.tmpdir(), "knipselmap-cat-"));
  var catStore = openStore(catDir);
  await catStore.upsertItem({
    id: "11111111-2222-3333-4444-555555555555",
    url: "https://example.com/oekraine-artikel",
    title: "Poetin en Zelensky",
    category: "politiek",
    status: "ready",
    text: "De oorlog in Oekraïne"
  });
  await catStore.upsertItem({
    id: "11111111-2222-3333-4444-666666666666",
    url: "https://example.com/warmtepomp",
    title: "onderzoek naar de warmtepomp",
    category: "klimaat",
    status: "ready",
    text: "netcongestie en de energietransitie"
  });
  await catStore.upsertItem({
    id: "11111111-2222-3333-4444-777777777777",
    url: "https://www.linkedin.com/posts/stroom",
    title: "Het elektriciteitsverbruik is al 10 jaar hetzelfde",
    category: "klimaat",
    categoryLocked: true,
    status: "failed",
    error: "Download mislukt"
  });
  var moved = await recategorize(catStore);
  assert.strictEqual(moved.moved, 2);
  assert.strictEqual(moved.settled, 1);
  var after = await catStore.readDb();
  var byId = {};
  after.items.forEach(function (item) { byId[item.id] = item; });
  assert.strictEqual(byId["11111111-2222-3333-4444-555555555555"].category, "oekraine");
  assert.strictEqual(byId["11111111-2222-3333-4444-666666666666"].category, "klimaat");
  assert.strictEqual(byId["11111111-2222-3333-4444-777777777777"].status, "ready");
  assert.strictEqual(byId["11111111-2222-3333-4444-777777777777"].previousError, "Download mislukt");
  assert.strictEqual(byId["11111111-2222-3333-4444-777777777777"].error, "");

  var dir = fs.mkdtempSync(path.join(os.tmpdir(), "knipselmap-server-"));
  var store = openStore(dir);
  var server = createServer(store);
  var port = await listen(server);
  try {
    var pre = await request(port, "OPTIONS", "/api/items", null, {
      "access-control-request-method": "GET",
      "access-control-request-private-network": "true",
      "x-knipselmap-key": ""
    });
    assert.strictEqual(pre.status, 204);
    assert.strictEqual(pre.headers["access-control-allow-origin"], "https://michaelhofsteenge-art.github.io");
    assert.strictEqual(pre.headers["access-control-allow-private-network"], "true");
    assert.ok(String(pre.headers["access-control-allow-headers"]).indexOf("X-Knipselmap-Key") >= 0);

    var openPre = await request(port, "OPTIONS", "/api/items", null, { "x-knipselmap-key": undefined });
    assert.strictEqual(openPre.status, 204, "preflight vraagt geen sleutel");

    var noKey = await request(port, "GET", "/api/items", null, { "x-knipselmap-key": "" });
    assert.strictEqual(noKey.status, 401);

    var viaTail = await request(port, "GET", "/api/items", null, {
      "x-knipselmap-key": "",
      "tailscale-user-login": "mike@example.com"
    });
    assert.strictEqual(viaTail.status, 200, JSON.stringify(viaTail.json));
    assert.ok(Array.isArray(viaTail.json.items));

    var blankLogin = await request(port, "GET", "/api/items", null, {
      "x-knipselmap-key": "",
      "tailscale-user-login": "  "
    });
    assert.strictEqual(blankLogin.status, 401);

    var previousTrust = process.env.TRUST_TAILSCALE;
    process.env.TRUST_TAILSCALE = "0";
    var trustedOff = await request(port, "GET", "/api/items", null, {
      "x-knipselmap-key": "",
      "tailscale-user-login": "mike@example.com"
    });
    assert.strictEqual(trustedOff.status, 401);
    var stillKey = await request(port, "GET", "/api/items", null, {
      "tailscale-user-login": ""
    });
    assert.strictEqual(stillKey.status, 200);
    if (previousTrust == null) delete process.env.TRUST_TAILSCALE;
    else process.env.TRUST_TAILSCALE = previousTrust;

    var statusWrites = store.stats().writes;
    var posted = await request(port, "POST", "/api/status", { newLinks: 0 });
    assert.strictEqual(posted.status, 200, JSON.stringify(posted.json));
    assert.strictEqual(posted.json.newLinks, 0);
    assert.ok(posted.json.lastSyncAt);
    assert.strictEqual(store.stats().writes, statusWrites, "hartslag schrijft geen knipsels");
    var status = await request(port, "GET", "/api/status");
    assert.strictEqual(status.json.newLinks, 0);
    assert.strictEqual(status.json.lastSyncAt, posted.json.lastSyncAt);

    var before = store.stats().writes;
    var empty = await request(port, "GET", "/api/queue");
    assert.strictEqual(empty.status, 200);
    assert.deepStrictEqual(empty.json.items, []);
    assert.strictEqual(store.stats().writes, before, "lege wachtrij mag niet schrijven");

    var png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
    var imported = await request(port, "POST", "/api/import", {
      links: [{
        url: "https://www.instagram.com/reel/ServerPreview1/",
        title: "Instagram",
        description: "Pasta met sardines",
        imageBase64: png.toString("base64"),
        imageContentType: "image/png",
        capturedAt: "2026-12-01T12:00:00"
      }]
    });
    assert.strictEqual(imported.status, 200, JSON.stringify(imported.json));
    assert.strictEqual(imported.json.created, 1);
    var id = imported.json.results[0].id;
    assert.strictEqual(imported.json.results[0].descriptionSet, true);
    assert.strictEqual(imported.json.results[0].titleSet, false);
    assert.strictEqual(imported.json.results[0].imageStored, true);
    var writesAfterImport = store.stats().writes;
    assert.ok(writesAfterImport >= 1);

    var again = await request(port, "POST", "/api/import", {
      links: [{ url: "https://www.instagram.com/reel/ServerPreview1/", title: "Citroenpasta", description: "andere tekst" }]
    });
    assert.strictEqual(again.json.duplicates, 1);
    assert.strictEqual(again.json.results[0].titleSet, true);
    assert.strictEqual(again.json.results[0].descriptionSet, false);

    var detail = await request(port, "GET", "/api/items/" + id);
    assert.strictEqual(detail.json.item.title, "Citroenpasta");
    assert.strictEqual(detail.json.item.previewDescription, "Pasta met sardines");
    assert.strictEqual(detail.json.item.capturedAt, "2026-12-01T12:00:00");

    var media = await request(port, "GET", "/api/media/" + id + "?kind=thumb");
    assert.strictEqual(media.status, 200);
    assert.strictEqual(media.headers["content-type"], "image/png");

    var bulk = await request(port, "POST", "/api/items/bulk", {
      updates: [{ id: id, category: "recepten", tags: ["pasta"] }]
    });
    assert.strictEqual(bulk.json.updated, 1);
    detail = await request(port, "GET", "/api/items/" + id);
    assert.strictEqual(detail.json.item.category, "recepten");
    assert.deepStrictEqual(detail.json.item.tags, ["pasta"]);

    var queued = await request(port, "POST", "/api/intake", { url: "https://example.com/wachtrij-1", source: "manual" });
    assert.strictEqual(queued.status, 201);
    var claimed = 0;
    while (claimed < 10) {
      var job = await request(port, "GET", "/api/queue?limit=1");
      if (!job.json.items.length) break;
      claimed += 1;
    }
    assert.ok(claimed >= 1);
    var writesAfterClaim = store.stats().writes;
    var idle = await request(port, "GET", "/api/queue");
    assert.deepStrictEqual(idle.json.items, []);
    assert.strictEqual(store.stats().writes, writesAfterClaim);

    var snap = path.join(dir, "snap.json");
    fs.writeFileSync(snap, JSON.stringify({
      items: [{
        id: "bbbbbbbb-cccc-dddd-eeee-ffffffffffff",
        url: "https://example.com/hersteld",
        title: "Hersteld",
        previewDescription: "uit de snapshot",
        category: "reizen",
        tags: ["italie"],
        note: "bewaard",
        capturedAt: "2024-01-02T03:04:05",
        status: "ready",
        favorite: true,
        hasThumb: true,
        thumbPath: "thumb",
        hasImage: true
      }]
    }));
    await new Promise(function (resolve, reject) {
      var child = spawn(process.execPath, [path.join(ROOT, "knipselmap-server/scripts/restore-snapshot.js"), snap], {
        env: Object.assign({}, process.env, { KNIPSELMAP_DATA: dir })
      });
      var out = "";
      child.stdout.on("data", function (b) { out += b; });
      child.stderr.on("data", function (b) { out += b; });
      child.on("exit", function (code) { if (code) reject(new Error(out)); else resolve(out); });
    });
    var restored = await request(port, "GET", "/api/items/bbbbbbbb-cccc-dddd-eeee-ffffffffffff");
    assert.strictEqual(restored.json.item.title, "Hersteld");
    assert.strictEqual(restored.json.item.previewDescription, "uit de snapshot");
    assert.strictEqual(restored.json.item.category, "reizen");
    assert.deepStrictEqual(restored.json.item.tags, ["italie"]);
    assert.strictEqual(restored.json.item.note, "bewaard");
    assert.strictEqual(restored.json.item.capturedAt, "2024-01-02T03:04:05");
    assert.strictEqual(restored.json.item.status, "ready");
    assert.strictEqual(restored.json.item.favorite, true);
    assert.strictEqual(restored.json.item.hasThumb, false);
    assert.strictEqual(restored.json.item.hasImage, false);
    console.log("knipselmap server: ok");
  } finally {
    await new Promise(function (resolve) { server.close(resolve); });
  }
}

main().catch(function (err) {
  console.error(err);
  process.exit(1);
});
