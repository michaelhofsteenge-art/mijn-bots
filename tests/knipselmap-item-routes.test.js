/* node tests/knipselmap-item-routes.test.js
   Vercel-routes met een item-id. req.url is expres leeg: de [id]-bestanden
   moeten zelf /api/items/<id> maken, anders blijft het een platform-404. */
"use strict";

var assert = require("assert");
var fs = require("fs");
var os = require("os");
var path = require("path");

var ROOT = path.join(__dirname, "..");
var ID = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";

process.env.KNIPSELMAP_STORE = "file";
process.env.KNIPSELMAP_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "knipselmap-routes-"));
process.env.KNIPSELMAP_TOKEN = "test-token-1234567890";

var itemRoute = require(path.join(ROOT, "knipselmap-api/api/items/[id].js"));
var mediaPost = require(path.join(ROOT, "knipselmap-api/api/items/[id]/media.js"));
var retryRoute = require(path.join(ROOT, "knipselmap-api/api/items/[id]/retry.js"));
var mediaGet = require(path.join(ROOT, "knipselmap-api/api/media/[id].js"));

function call(handler, method, query) {
  var req = {
    method: method,
    url: "/",
    headers: {
      origin: "http://127.0.0.1:8765",
      "x-knipselmap-key": process.env.KNIPSELMAP_TOKEN
    },
    query: query || { id: ID },
    body: method === "PATCH" ? { note: "via route" } : method === "POST" ? { kind: "thumb", contentType: "image/jpeg", dataBase64: "Zm9v" } : {}
  };
  var res = {
    statusCode: 0,
    headers: {},
    chunks: [],
    setHeader: function (k, v) { this.headers[String(k).toLowerCase()] = v; },
    end: function (buf) { if (buf) this.chunks.push(Buffer.isBuffer(buf) ? buf : Buffer.from(String(buf))); }
  };
  return handler(req, res).then(function () {
    var raw = Buffer.concat(res.chunks).toString("utf8");
    var json = null;
    try { json = JSON.parse(raw); } catch (e) {}
    return { status: res.statusCode, json: json, url: req.url };
  });
}

call(itemRoute, "GET").then(function (res) {
  assert.strictEqual(res.status, 404, JSON.stringify(res.json));
  assert.strictEqual(res.json.error, "Knipsel niet gevonden.");
  assert.ok(res.url.indexOf("/api/items/" + ID) === 0, res.url);
  return call(itemRoute, "PATCH");
}).then(function (res) {
  assert.strictEqual(res.json.error, "Knipsel niet gevonden.");
  return call(itemRoute, "DELETE");
}).then(function (res) {
  assert.strictEqual(res.json.error, "Knipsel niet gevonden.");
  return call(retryRoute, "POST");
}).then(function (res) {
  assert.strictEqual(res.json.error, "Knipsel niet gevonden.");
  assert.ok(res.url.indexOf("/api/items/" + ID + "/retry") === 0, res.url);
  return call(mediaPost, "POST");
}).then(function (res) {
  assert.strictEqual(res.json.error, "Knipsel niet gevonden.");
  assert.ok(res.url.indexOf("/api/items/" + ID + "/media") === 0, res.url);
  return call(mediaGet, "GET", { id: ID, kind: "thumb" });
}).then(function (res) {
  assert.strictEqual(res.status, 404);
  assert.strictEqual(res.json.error, "Geen afbeelding.");
  assert.ok(res.url.indexOf("/api/media/" + encodeURIComponent(ID)) === 0, res.url);
  var app = fs.readFileSync(path.join(ROOT, "archief/app.js"), "utf8");
  var worker = fs.readFileSync(path.join(ROOT, "knipselmap-worker/worker.py"), "utf8");
  assert.ok(app.indexOf('"/api/items/" + encodeURIComponent(id)') >= 0);
  assert.ok(app.indexOf('"/api/items/" + encodeURIComponent(id) + "/retry"') >= 0);
  assert.ok(app.indexOf('"/api/media/" + encodeURIComponent(id)') >= 0);
  assert.ok(worker.indexOf('"/api/items/%s/media"') >= 0);
  assert.ok(worker.indexOf('"/api/items/" + item_id') >= 0);
  console.log("knipselmap item routes: ok");
}).catch(function (err) {
  console.error(err);
  process.exit(1);
});
