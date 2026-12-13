/* node tests/launcher-manage.test.js */
"use strict";

var assert = require("assert");
var fs = require("fs");
var path = require("path");

var ROOT = path.join(__dirname, "..");
var src = fs.readFileSync(path.join(ROOT, "apps/app.js"), "utf8");
var block = src.split("// <launcherManage>")[1].split("// </launcherManage>")[0];
var api = new Function(block + "\nreturn { mergeLibrary: mergeLibrary, visibleApps: visibleApps, absentApps: absentApps, orderAfterAdd: orderAfterAdd, orderAfterHide: orderAfterHide };")();

var catalog = [
  { id: "acties", name: "Akties" },
  { id: "archief", name: "Knipselmap" },
  { id: "print", name: "Print" }
];
var custom = [{ id: "eigen-1", name: "Notities", url: "https://example.com/" }];

var library = api.mergeLibrary(catalog, custom);
assert.deepStrictEqual(library.map(function (app) { return app.id; }), ["acties", "archief", "print", "eigen-1"]);
assert.deepStrictEqual(api.mergeLibrary(catalog, [{ id: "acties", name: "Dubbel" }]).map(function (app) { return app.name; }), ["Akties", "Knipselmap", "Print"]);

var hidden = ["archief"];
assert.deepStrictEqual(api.visibleApps(library, hidden).map(function (app) { return app.id; }), ["acties", "print", "eigen-1"]);
assert.deepStrictEqual(api.absentApps(library, hidden).map(function (app) { return app.id; }), ["archief"]);
assert.deepStrictEqual(api.visibleApps(library.concat([{ id: "nieuw", name: "Nieuw" }]), hidden).map(function (app) { return app.id; }), ["acties", "print", "eigen-1", "nieuw"]);

assert.deepStrictEqual(api.orderAfterAdd(["acties", "print", "archief"], "archief"), ["acties", "print", "archief"]);
assert.deepStrictEqual(api.orderAfterAdd(["acties", "archief", "print"], "archief"), ["acties", "print", "archief"]);
assert.deepStrictEqual(api.orderAfterHide(["acties", "archief", "print"], "archief"), ["acties", "print"]);
assert.strictEqual(api.orderAfterHide(null, "archief"), null);

var sw = fs.readFileSync(path.join(ROOT, "apps/sw.js"), "utf8");
assert.ok(sw.indexOf('VERSION = "v8"') > 0);
var html = fs.readFileSync(path.join(ROOT, "apps/index.html"), "utf8");
assert.ok(html.indexOf('id="addBtn"') > 0);
assert.ok(html.indexOf('id="editRemoveBtn"') > 0);
assert.ok(html.indexOf("<select") > 0);
assert.ok(html.indexOf("Annuleren") > 0);
assert.ok(html.indexOf("Verwijderen") > 0);
console.log("launcher manage: ok");
