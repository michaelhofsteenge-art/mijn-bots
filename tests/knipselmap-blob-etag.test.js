/* node tests/knipselmap-blob-etag.test.js
   Twee schrijfacties achter elkaar tegen een nepbibliotheek.
   get() liegt met een zwakke download-ETag; put() eist de etag van head(). */
"use strict";

var assert = require("assert");
var path = require("path");

process.env.KNIPSELMAP_STORE = "blob";
delete process.env.BLOB_READ_WRITE_TOKEN;
delete process.env.VERCEL;

var store = require(path.join(__dirname, "..", "knipselmap-api", "lib", "store"));

function mismatch(message) {
  var err = new Error(message || "Vercel Blob: Precondition failed: ETag mismatch.");
  err.name = "BlobPreconditionFailedError";
  return err;
}

function notFound() {
  var err = new Error("The requested blob does not exist");
  err.name = "BlobNotFoundError";
  return err;
}

function streamOf(text) {
  return (async function* () { yield Buffer.from(text); })();
}

function installFake() {
  var body = null;
  var apiEtag = null;
  var puts = [];
  var failOnce = false;
  store.setBlobLibForTests({
    head: async function () {
      if (!apiEtag) throw notFound();
      return { etag: apiEtag };
    },
    get: async function () {
      if (body == null) return null;
      return {
        statusCode: 200,
        stream: streamOf(body),
        blob: { etag: 'W/"download-header-not-api"' }
      };
    },
    put: async function (pathname, data, opts) {
      var sent = opts && opts.ifMatch ? opts.ifMatch : null;
      puts.push(sent);
      if (apiEtag && sent !== apiEtag) throw mismatch();
      if (failOnce && sent) {
        failOnce = false;
        throw mismatch("Precondition failed: ETag mismatch.");
      }
      body = typeof data === "string" ? data : Buffer.from(data).toString("utf8");
      apiEtag = '"api-etag-' + puts.length + '"';
      return { etag: apiEtag };
    }
  });
  return {
    puts: puts,
    failNext: function () { failOnce = true; }
  };
}

async function main() {
  assert.strictEqual(store.etagForIfMatch({ etag: '"api-etag"' }, { blob: { etag: 'W/"header"' } }), '"api-etag"');
  assert.strictEqual(store.etagForIfMatch(null, { blob: { etag: 'W/"abc"' } }), '"abc"');
  assert.strictEqual(store.etagForIfMatch({ etag: "" }, { blob: { etag: '"only-header"' } }), '"only-header"');
  assert.strictEqual(store.isConflict(mismatch()), true);
  assert.strictEqual(store.isConflict(new Error("Vercel Blob: Precondition failed: ETag mismatch.")), true);
  assert.strictEqual(store.isConflict({ name: "BlobPreconditionFailedError", message: "x" }), true);
  assert.strictEqual(store.isConflict({ statusCode: 412 }), true);
  assert.strictEqual(store.isConflict(new Error("iets anders")), false);

  store.setBlobLibForTests(null);
  var blob = require(path.join(__dirname, "..", "knipselmap-api", "node_modules", "@vercel", "blob"));
  assert.strictEqual(store.isConflict(new blob.BlobPreconditionFailedError()), true);

  var fake = installFake();
  var first = await store.update(function (items) { items.push({ id: "a" }); return items.length; });
  var second = await store.update(function (items) { items.push({ id: "b" }); return items.length; });
  var third = await store.update(function (items) { items.push({ id: "c" }); return items.length; });
  assert.strictEqual(first, 1);
  assert.strictEqual(second, 2);
  assert.strictEqual(third, 3);
  assert.deepStrictEqual(fake.puts, [null, '"api-etag-1"', '"api-etag-2"']);
  var snap = await store.readDb();
  assert.strictEqual(snap.items.length, 3);
  assert.strictEqual(snap.etag, '"api-etag-3"');
  assert.notStrictEqual(snap.etag, '"download-header-not-api"');

  fake.failNext();
  var before = fake.puts.length;
  var fourth = await store.update(function (items) { items.push({ id: "d" }); return items.length; });
  assert.strictEqual(fourth, 4);
  assert.strictEqual(fake.puts.length, before + 2);
  assert.strictEqual(fake.puts[fake.puts.length - 1], fake.puts[fake.puts.length - 2]);
  snap = await store.readDb();
  assert.strictEqual(snap.items.map(function (item) { return item.id; }).join(","), "a,b,c,d");

  store.setBlobLibForTests(null);
  console.log("knipselmap blob etag: ok");
}

main().catch(function (err) {
  console.error(err);
  process.exit(1);
});
