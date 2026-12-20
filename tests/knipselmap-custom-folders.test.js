/* node tests/knipselmap-custom-folders.test.js
   Goocheltrucs, zelfgemaakte mappen en de map-endpoints. */
"use strict";

var assert = require("assert");
var fs = require("fs");
var http = require("http");
var os = require("os");
var path = require("path");

var ROOT = path.join(__dirname, "..");
var logic = require(path.join(ROOT, "knipselmap-api/lib/logic"));
var model = require(path.join(ROOT, "knipselmap-api/lib/model"));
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
    var req = http.request({ host: "127.0.0.1", port: port, method: method, path: urlPath, headers: hdrs }, function (res) {
      var chunks = [];
      res.on("data", function (c) { chunks.push(c); });
      res.on("end", function () {
        var raw = Buffer.concat(chunks);
        var json = null;
        try { json = JSON.parse(raw.toString("utf8")); } catch (e) {}
        resolve({ status: res.statusCode, json: json, raw: raw });
      });
    });
    req.on("error", reject);
    if (data) req.end(data);
    else req.end();
  });
}

function categorizerTests() {
  logic.setExtraCategories([]);
  assert.strictEqual(logic.suggestCategory("Victor Mids legt een kaarttruc uit").id, "goocheltrucs");
  assert.strictEqual(logic.suggestCategory("A card trick with sleight of hand").id, "goocheltrucs");
  assert.strictEqual(logic.suggestCategory("Penn & Teller en een coin trick").id, "goocheltrucs");
  assert.strictEqual(logic.suggestCategory("close-up magic van Shin Lim").id, "goocheltrucs");
  assert.strictEqual(logic.suggestCategory("Hans Klok en een verdwijntruc").id, "goocheltrucs");
  assert.strictEqual(logic.suggestCategory("David Blaine mentalism").id, "goocheltrucs");
  assert.strictEqual(logic.suggestCategory("dynamo magician magic reveal").id, "goocheltrucs");
  assert.strictEqual(logic.suggestCategory("mindf*ck van een illusionist").id, "goocheltrucs");
  assert.strictEqual(logic.suggestCategory("een optische illusie").id, "goocheltrucs");
  assert.strictEqual(logic.suggestCategory("kooktruc voor de oven"), null);
  assert.strictEqual(logic.suggestCategory("een magische avond in Parijs"), null);
  assert.notStrictEqual((logic.suggestCategory("een politieke truc in de campagne") || {}).id, "goocheltrucs");
  assert.strictEqual(logic.suggestCategory("this magic trick is fun").id, "goocheltrucs");
  assert.strictEqual(logic.suggestCategory("pure magic tonight"), null);
  assert.strictEqual(logic.suggestCategory("een handige truc"), null);
  assert.strictEqual(logic.suggestCategory("nice trick"), null);
  assert.strictEqual(logic.suggestCategory("een illusie van controle"), null);
  assert.strictEqual(logic.suggestCategory("goocheltrucjes in de keuken"), null);

  var inbox = {
    category: "inbox",
    categoryLocked: false,
    title: "Kaarttruc van Shin Lim",
    text: "close-up magic"
  };
  model.mergeWorker(inbox, { fromWorker: true, status: "ready", title: inbox.title, text: inbox.text, suggestion: { id: "mindtricks", confidence: 0.7, reason: "AI" } });
  assert.strictEqual(inbox.category, "inbox");
  assert.strictEqual(inbox.suggestedCategory, "goocheltrucs");

  var locked = { category: "humor", categoryLocked: true, title: "kaarttruc", suggestion: { id: "humor" } };
  assert.strictEqual(logic.applyAutoCategory(locked), false);
  assert.strictEqual(locked.category, "humor");

  var filed = { category: "overig", categoryLocked: false, title: "sleight of hand", text: "coin trick" };
  assert.strictEqual(logic.applyAutoCategory(filed), true);
  assert.strictEqual(filed.category, "goocheltrucs");

  logic.setExtraCategories([{ id: "tuin", name: "Tuin", icon: "🌱", keywords: ["moestuin", "zaaien"] }]);
  assert.strictEqual(logic.suggestCategory("zaaien in de moestuin").id, "tuin");
  assert.strictEqual(logic.suggestCategory("moestuinen blijven groot"), null);
  assert.strictEqual(logic.categoryById("tuin").custom, true);
  logic.setExtraCategories([]);
}

async function serverTests() {
  var dir = fs.mkdtempSync(path.join(os.tmpdir(), "knipselmap-folders-"));
  var store = openStore(dir);
  var server = createServer(store);
  var port = await listen(server);
  try {
    var denied = await request(port, "POST", "/api/folders", { name: "Tuin" }, { "x-knipselmap-key": "" });
    assert.strictEqual(denied.status, 401);

    var blank = await request(port, "POST", "/api/folders", { name: "  " });
    assert.strictEqual(blank.status, 400);

    var created = await request(port, "POST", "/api/folders", { name: "Tuin", icon: "🌱", keywords: "moestuin, zaaien" });
    assert.strictEqual(created.status, 201, JSON.stringify(created.json));
    assert.strictEqual(created.json.folder.id, "tuin");
    assert.strictEqual(created.json.folder.custom, true);
    assert.deepStrictEqual(created.json.folder.keywords, ["moestuin", "zaaien"]);

    var clash = await request(port, "POST", "/api/folders", { name: "Overig" });
    assert.strictEqual(clash.status, 201);
    assert.notStrictEqual(clash.json.folder.id, "overig");
    assert.notStrictEqual(clash.json.folder.id, "inbox");

    var again = await request(port, "POST", "/api/folders", { name: "Tuin" });
    assert.strictEqual(again.json.folder.id, "tuin-2");

    var listed = await request(port, "GET", "/api/folders");
    assert.strictEqual(listed.status, 200);
    var byId = {};
    listed.json.folders.forEach(function (row) { byId[row.id] = row; });
    assert.strictEqual(byId.goocheltrucs.name, "Goocheltrucs");
    assert.strictEqual(byId.goocheltrucs.emoji, "🎩");
    assert.strictEqual(byId.tuin.custom, true);
    assert.strictEqual(byId.tuin.autoFactcheck, false);
    assert.ok(byId.inbox);
    assert.strictEqual(listed.json.folders[listed.json.folders.length - 1].id, "overig");

    var edited = await request(port, "PATCH", "/api/folders/tuin", { name: "Moestuin", icon: "🥬", keywords: "moestuin" });
    assert.strictEqual(edited.status, 200, JSON.stringify(edited.json));
    assert.strictEqual(edited.json.folder.id, "tuin");
    assert.strictEqual(edited.json.folder.name, "Moestuin");
    assert.strictEqual(edited.json.folder.icon, "🥬");

    var fixed = await request(port, "PATCH", "/api/folders/recepten", { name: "Koken" });
    assert.strictEqual(fixed.status, 400);
    var noDeleteFixed = await request(port, "DELETE", "/api/folders/overig");
    assert.strictEqual(noDeleteFixed.status, 400);

    var auto = await request(port, "PUT", "/api/folders/tuin", { autoFactcheck: true });
    assert.strictEqual(auto.status, 200);
    var tuinRow = auto.json.folders.filter(function (row) { return row.id === "tuin"; })[0];
    assert.strictEqual(tuinRow.autoFactcheck, true);

    await store.upsertItem({
      id: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
      url: "https://example.com/moestuin",
      title: "Zaaien in de moestuin",
      text: "moestuin",
      category: "inbox",
      status: "ready"
    });
    var inboxItem = await request(port, "GET", "/api/items/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee");
    var patched = await request(port, "PATCH", "/api/items/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", {
      fromWorker: true,
      status: "ready",
      title: "Zaaien in de moestuin",
      text: "Vandaag zaaien in de moestuin."
    });
    assert.strictEqual(patched.status, 200, JSON.stringify(patched.json));
    assert.strictEqual(patched.json.item.category, "inbox");
    assert.strictEqual(patched.json.item.suggestedCategory, "tuin");
    assert.ok(inboxItem.status === 200);

    var movedIn = await request(port, "PATCH", "/api/items/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", { category: "tuin" });
    assert.strictEqual(movedIn.status, 200, JSON.stringify(movedIn.json));
    assert.strictEqual(movedIn.json.item.category, "tuin");

    var found = await request(port, "GET", "/api/search?q=zaaien&category=tuin");
    assert.strictEqual(found.status, 200, JSON.stringify(found.json));
    assert.strictEqual(found.json.total, 1);

    var removed = await request(port, "DELETE", "/api/folders/tuin");
    assert.strictEqual(removed.status, 200, JSON.stringify(removed.json));
    assert.strictEqual(removed.json.moved, 1);
    var after = await request(port, "GET", "/api/items/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee");
    assert.strictEqual(after.json.item.category, "overig");
    var gone = await request(port, "GET", "/api/folders");
    assert.ok(!gone.json.folders.some(function (row) { return row.id === "tuin"; }));

    var kept = openStore(dir);
    var names = kept.listCustomFolders().map(function (row) { return row.id; }).sort();
    assert.deepStrictEqual(names, ["overig-2", "tuin-2"]);
  } finally {
    await new Promise(function (resolve) { server.close(resolve); });
  }
}

async function recategorizeTests() {
  var dir = fs.mkdtempSync(path.join(os.tmpdir(), "knipselmap-goochel-"));
  var store = openStore(dir);
  store.createCustomFolder({
    id: "tuin",
    name: "Tuin",
    icon: "🌱",
    keywords: ["moestuin"],
    createdAt: "2026-12-20T00:00:00.000Z",
    updatedAt: "2026-12-20T00:00:00.000Z"
  });
  await store.upsertItem({
    id: "11111111-2222-3333-4444-555555555551",
    url: "https://example.com/kaarttruc",
    title: "Kaarttruc uitgelegd",
    text: "sleight of hand",
    category: "overig",
    status: "ready"
  });
  await store.upsertItem({
    id: "11111111-2222-3333-4444-555555555552",
    url: "https://example.com/inbox-goochel",
    title: "Victor Mids kaarttruc",
    category: "inbox",
    status: "ready"
  });
  await store.upsertItem({
    id: "11111111-2222-3333-4444-555555555553",
    url: "https://example.com/locked-goochel",
    title: "Hans Klok show",
    category: "humor",
    categoryLocked: true,
    status: "ready"
  });
  await store.upsertItem({
    id: "11111111-2222-3333-4444-555555555554",
    url: "https://example.com/moestuin-overig",
    title: "Moestuin in maart",
    category: "politiek",
    status: "ready"
  });
  var result = await recategorize(store);
  assert.ok(result.moved >= 2);
  var snap = await store.readDb();
  var byId = {};
  snap.items.forEach(function (item) { byId[item.id] = item; });
  assert.strictEqual(byId["11111111-2222-3333-4444-555555555551"].category, "goocheltrucs");
  assert.strictEqual(byId["11111111-2222-3333-4444-555555555552"].category, "inbox");
  assert.strictEqual(byId["11111111-2222-3333-4444-555555555552"].suggestedCategory, "goocheltrucs");
  assert.strictEqual(byId["11111111-2222-3333-4444-555555555553"].category, "humor");
  assert.strictEqual(byId["11111111-2222-3333-4444-555555555554"].category, "tuin");
}

async function main() {
  categorizerTests();
  await serverTests();
  await recategorizeTests();
  console.log("knipselmap custom folders: ok");
}

main().catch(function (err) {
  console.error(err);
  process.exit(1);
});
