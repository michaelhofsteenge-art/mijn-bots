/* node tests/launcher-manage.test.js */
"use strict";

var assert = require("assert");
var fs = require("fs");
var path = require("path");

var ROOT = path.join(__dirname, "..");
var src = fs.readFileSync(path.join(ROOT, "apps/app.js"), "utf8");
var block = src.split("// <launcherManage>")[1].split("// </launcherManage>")[0];
var api = new Function(block + "\nreturn { mergeLibrary: mergeLibrary, visibleApps: visibleApps, absentApps: absentApps, orderAfterAdd: orderAfterAdd, orderAfterHide: orderAfterHide, catalogGroup: catalogGroup, groupCatalog: groupCatalog, addOptionLabel: addOptionLabel, catalogCountLine: catalogCountLine, shouldOpenExternal: shouldOpenExternal };")();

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

assert.strictEqual(api.catalogGroup({ url: "https://mac-mini-van-michael.tail999b3a.ts.net:8445/" }), "Op deze Mac mini (Tailscale)");
assert.strictEqual(api.catalogGroup({ url: "https://brozus-website.vercel.app/" }), "Websites (Vercel)");
assert.strictEqual(api.catalogGroup({ href: "../archief/", url: "https://michaelhofsteenge-art.github.io/mijn-bots/archief/" }), "In mijn-bots");
var grouped = api.groupCatalog([
  { id: "print", name: "Print", url: "https://mac-mini-van-michael.tail999b3a.ts.net:8445/" },
  { id: "samenvat", name: "Samenvat", url: "https://mac-mini-van-michael.tail999b3a.ts.net/" },
  { id: "archief", name: "Knipselmap", url: "https://michaelhofsteenge-art.github.io/mijn-bots/archief/" },
  { id: "acties", name: "Akties Michael", url: "https://michaelhofsteenge-art.github.io/mijn-bots/acties/" },
  { id: "fidesofie", name: "Fidesofie", url: "https://fidesofie.vercel.app/" }
]);
assert.deepStrictEqual(grouped.map(function (group) { return group.name; }), [
  "Op deze Mac mini (Tailscale)",
  "In mijn-bots",
  "Websites (Vercel)"
]);
assert.deepStrictEqual(grouped[0].apps.map(function (app) { return app.id; }), ["print", "samenvat"]);
assert.deepStrictEqual(grouped[1].apps.map(function (app) { return app.id; }), ["acties", "archief"]);
assert.strictEqual(api.addOptionLabel({ id: "archief", name: "Knipselmap" }, true), "✓ Knipselmap — staat al in overzicht");
assert.strictEqual(api.addOptionLabel({ id: "print", name: "Print" }, false), "Print");
assert.strictEqual(api.catalogCountLine(11, 9), "11 apps, 9 in je overzicht");

var sw = fs.readFileSync(path.join(ROOT, "apps/sw.js"), "utf8");
assert.ok(sw.indexOf('VERSION = "v15"') > 0);
assert.strictEqual(api.shouldOpenExternal({ openExternal: true }, true), true);
assert.strictEqual(api.shouldOpenExternal({ openExternal: true }, false), false);
assert.strictEqual(api.shouldOpenExternal({ needsMic: true }, true), true);
assert.strictEqual(api.shouldOpenExternal({ id: "print" }, true), false);
var css = fs.readFileSync(path.join(ROOT, "apps/app.css"), "utf8");
assert.ok(css.indexOf("@media (min-width: 600px)") > 0);
assert.ok(css.indexOf("@media (min-width: 1000px)") > 0);
assert.ok(css.indexOf("repeat(3, minmax(0, 1fr))") > 0);
assert.ok(css.indexOf("minmax(160px, 1fr)") > 0);
assert.ok(css.indexOf("width: 96px") > 0);
var html = fs.readFileSync(path.join(ROOT, "apps/index.html"), "utf8");
assert.ok(html.indexOf('id="addBtn"') > 0);
assert.ok(html.indexOf("+ App") > 0);
assert.ok(html.indexOf('id="groups"') < html.indexOf('id="addBtn"'));
assert.ok(html.indexOf("<select") > 0);
assert.ok(html.indexOf("Annuleren") > 0);
assert.ok(html.indexOf("Verwijderen") > 0);
console.log("launcher manage: ok");
