"use strict";

const fs = require("fs");
const path = require("path");
const { DatabaseSync } = require("node:sqlite");

function openStore(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(path.join(dataDir, "media"), { recursive: true });
  const db = new DatabaseSync(path.join(dataDir, "knipselmap.sqlite"));
  db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA busy_timeout = 5000");
  db.exec(`CREATE TABLE IF NOT EXISTS items (
    id TEXT PRIMARY KEY,
    url TEXT NOT NULL UNIQUE,
    data TEXT NOT NULL
  )`);
  const selectAll = db.prepare("SELECT id, data FROM items");
  const upsert = db.prepare("INSERT INTO items (id, url, data) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET url = excluded.url, data = excluded.data");
  const remove = db.prepare("DELETE FROM items WHERE id = ?");
  const byUrl = db.prepare("SELECT id FROM items WHERE url = ?");
  let writes = 0;
  let chain = Promise.resolve();

  function readItems() {
    return selectAll.all().map((row) => JSON.parse(row.data));
  }

  function readDb() {
    return Promise.resolve({ items: readItems(), etag: String(writes) });
  }

  function persist(items) {
    const before = new Map(selectAll.all().map((row) => [row.id, row.data]));
    const seen = new Set();
    db.exec("BEGIN");
    try {
      items.forEach((item) => {
        const json = JSON.stringify(item);
        seen.add(item.id);
        if (before.get(item.id) === json) return;
        const other = byUrl.get(item.url);
        if (other && other.id !== item.id) remove.run(other.id);
        upsert.run(item.id, item.url, json);
        writes += 1;
      });
      before.forEach((_json, id) => {
        if (seen.has(id)) return;
        remove.run(id);
        writes += 1;
      });
      db.exec("COMMIT");
    } catch (err) {
      try { db.exec("ROLLBACK"); } catch (e) { /* al teruggedraaid */ }
      throw err;
    }
  }

  function update(mutator) {
    const run = () => {
      const items = readItems();
      const result = mutator(items);
      persist(items);
      return result;
    };
    const job = chain.then(run, run);
    chain = job.then(() => {}, () => {});
    return job;
  }

  function mediaExt(contentType) {
    return contentType === "image/png" ? "png" : "jpg";
  }

  function mediaType(ext) {
    return ext === "png" ? "image/png" : "image/jpeg";
  }

  function mediaFile(id, kind, ext) {
    if (!/^[a-zA-Z0-9-]{8,80}$/.test(id)) {
      const err = new Error("Onbekend item.");
      err.status = 400;
      throw err;
    }
    if (kind !== "thumb" && kind !== "image") {
      const err = new Error("Onbekend mediabestand.");
      err.status = 400;
      throw err;
    }
    return path.join(dataDir, "media", id, kind + "." + ext);
  }

  function putMedia(id, kind, buffer, contentType) {
    const ext = mediaExt(contentType);
    const file = mediaFile(id, kind, ext);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, buffer);
    const stale = mediaFile(id, kind, ext === "png" ? "jpg" : "png");
    if (fs.existsSync(stale)) fs.unlinkSync(stale);
    return file;
  }

  function getMedia(id, kind) {
    for (const ext of ["jpg", "png"]) {
      const file = mediaFile(id, kind, ext);
      if (fs.existsSync(file)) return { buffer: fs.readFileSync(file), contentType: mediaType(ext) };
    }
    return null;
  }

  function deleteMedia(id) {
    const dir = path.join(dataDir, "media", id);
    if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
    return Promise.resolve();
  }

  function upsertItem(item) {
    return update((items) => {
      const index = items.findIndex((row) => row.id === item.id);
      if (index >= 0) items[index] = item;
      else items.push(item);
      return item.id;
    });
  }

  return {
    driverName: function () { return "sqlite"; },
    readDb: readDb,
    update: update,
    putMedia: putMedia,
    getMedia: getMedia,
    deleteMedia: deleteMedia,
    upsertItem: upsertItem,
    stats: function () { return { writes: writes }; },
    dataDir: dataDir
  };
}

module.exports = { openStore: openStore };
