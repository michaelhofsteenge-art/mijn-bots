/* node tests/knipselmap-preview.test.js
   WhatsApp-voorbeeld: titel, beschrijving en foto bij import, ook bij een bestaande link. */
"use strict";

var assert = require("assert");
var fs = require("fs");
var os = require("os");
var path = require("path");

var ROOT = path.join(__dirname, "..");
process.env.KNIPSELMAP_STORE = "file";
process.env.KNIPSELMAP_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "knipselmap-preview-"));
process.env.KNIPSELMAP_TOKEN = "test-token-1234567890";

var handle = require(path.join(ROOT, "knipselmap-api/lib/router")).handle;
var png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

function call(method, url, body) {
  var slug = url.split("?")[0].replace(/^\/api\/?/, "").split("/").filter(Boolean);
  var req = {
    method: method,
    url: url,
    headers: { origin: "http://127.0.0.1:8765", "x-knipselmap-key": process.env.KNIPSELMAP_TOKEN },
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
    try { json = JSON.parse(raw); } catch (e) {}
    return { status: res.statusCode, json: json, raw: raw, type: res.headers["content-type"] };
  });
}

call("POST", "/api/import", {
  links: [{
    url: "https://www.instagram.com/reel/AbCpreview1/",
    title: "Instagram",
    description: "Een reel over bitcoin en xrp",
    imageBase64: png.toString("base64"),
    imageContentType: "image/png"
  }]
}).then(function (res) {
  assert.strictEqual(res.status, 200, JSON.stringify(res.json));
  assert.strictEqual(res.json.created, 1);
  var row = res.json.results[0];
  assert.ok(row.id, JSON.stringify(row));
  assert.strictEqual(row.titleSet, false);
  assert.strictEqual(row.descriptionSet, true);
  assert.strictEqual(row.imageStored, true);
  return call("GET", "/api/items/" + row.id).then(function (detail) {
    assert.strictEqual(detail.json.item.title, "");
    assert.strictEqual(detail.json.item.previewDescription, "Een reel over bitcoin en xrp");
    assert.strictEqual(detail.json.item.hasThumb, true);
    assert.strictEqual(detail.json.item.hasImage, true);
    assert.strictEqual(detail.json.item.suggestion.id, "beleggen");
    return call("GET", "/api/media/" + row.id + "?kind=thumb").then(function (media) {
      assert.strictEqual(media.status, 200);
      assert.strictEqual(media.type, "image/png");
      assert.strictEqual(media.raw[0], 0x89);
      return row.id;
    });
  });
}).then(function (id) {
  return call("POST", "/api/import", {
    links: [{
      url: "https://www.instagram.com/reel/AbCpreview1/",
      title: "Echte titel van de reel",
      description: "Deze tekst mag de eerste niet overschrijven",
      imageBase64: png.toString("base64"),
      imageContentType: "image/png"
    }]
  }).then(function (res) {
    var row = res.json.results[0];
    assert.strictEqual(row.id, id);
    assert.strictEqual(row.created, false);
    assert.strictEqual(row.duplicate, true);
    assert.strictEqual(row.titleSet, true);
    assert.strictEqual(row.descriptionSet, false);
    assert.strictEqual(row.imageStored, false);
    assert.ok(row.imageSkipped.indexOf("thumbnail") >= 0, row.imageSkipped);
    return call("GET", "/api/items/" + id);
  });
}).then(function (detail) {
  assert.strictEqual(detail.json.item.title, "Echte titel van de reel");
  assert.strictEqual(detail.json.item.previewDescription, "Een reel over bitcoin en xrp");
  return call("PATCH", "/api/items/" + detail.json.item.id, { title: "Titel van Mike" });
}).then(function (patched) {
  return call("POST", "/api/import", {
    links: [{ url: patched.json.item.url, title: "Andere titel", description: "ook nieuw" }]
  }).then(function (res) {
    assert.strictEqual(res.json.results[0].titleSet, false);
    return call("GET", "/api/items/" + patched.json.item.id);
  });
}).then(function (detail) {
  assert.strictEqual(detail.json.item.title, "Titel van Mike");
  return call("POST", "/api/import", {
    links: [
      { url: "https://www.facebook.com/reel/generic1", title: "Ga naar Facebook om reels te ontdekken!" },
      { url: "https://x.com/someone/status/999", title: "X" },
      { url: "https://www.facebook.com/watch/generic2", title: "Facebook" }
    ]
  });
}).then(function (res) {
  assert.strictEqual(res.json.created, 3);
  return Promise.all(res.json.results.map(function (row) {
    assert.strictEqual(row.titleSet, false, row.url);
    return call("GET", "/api/items/" + row.id).then(function (detail) {
      assert.strictEqual(detail.json.item.title, "");
    });
  }));
}).then(function () {
  var huge = Buffer.alloc(250_000, 1).toString("base64");
  return call("POST", "/api/import", {
    links: [{ url: "https://example.com/te-groot", title: "Een echte titel", imageBase64: huge, imageContentType: "image/jpeg" }]
  });
}).then(function (res) {
  assert.strictEqual(res.json.created, 1);
  assert.strictEqual(res.json.results[0].titleSet, true);
  assert.strictEqual(res.json.results[0].imageStored, false);
  assert.ok(res.json.results[0].imageSkipped.indexOf("te groot") >= 0);
  console.log("knipselmap preview: ok");
}).catch(function (err) {
  console.error(err);
  process.exit(1);
});
