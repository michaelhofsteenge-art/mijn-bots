"use strict";

const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");

const INDEX = "knipselmap/db.json";

function driverName() {
  const forced = String(process.env.KNIPSELMAP_STORE || "").toLowerCase();
  if (forced === "file") return "file";
  if (forced === "blob") return "blob";
  if (process.env.BLOB_READ_WRITE_TOKEN) return "blob";
  if (process.env.VERCEL) {
    const err = new Error("Blob-opslag is niet gekoppeld. Maak in Vercel een private Blob store en koppel die aan dit project. Daarmee komt BLOB_READ_WRITE_TOKEN vanzelf.");
    err.status = 500;
    throw err;
  }
  return "file";
}

function dataDir() {
  return process.env.KNIPSELMAP_DATA_DIR || path.join(os.tmpdir(), "knipselmap-data");
}

function fileIndex() {
  return path.join(dataDir(), "db.json");
}

function readFileDb() {
  const file = fileIndex();
  if (!fs.existsSync(file)) return { items: [], etag: "empty" };
  const raw = fs.readFileSync(file);
  const etag = crypto.createHash("sha256").update(raw).digest("hex");
  let parsed;
  try { parsed = JSON.parse(raw.toString("utf8")); }
  catch (e) {
    const err = new Error("Archiefbestand is beschadigd.");
    err.status = 500;
    throw err;
  }
  return { items: Array.isArray(parsed.items) ? parsed.items : [], etag: etag };
}

function writeFileDb(items, etag) {
  const dir = dataDir();
  fs.mkdirSync(dir, { recursive: true });
  const file = fileIndex();
  const current = fs.existsSync(file)
    ? crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex")
    : "empty";
  if (current !== etag) {
    const err = new Error("conflict");
    err.code = "CONFLICT";
    throw err;
  }
  const body = JSON.stringify({ items: items });
  const tmp = file + ".tmp-" + process.pid;
  fs.writeFileSync(tmp, body);
  fs.renameSync(tmp, file);
}

let fileChain = Promise.resolve();
let blobOverride = null;

function blobLib() {
  if (blobOverride) return blobOverride;
  return require("@vercel/blob");
}

function setBlobLibForTests(lib) {
  blobOverride = lib || null;
}

// get() vult blob.etag met de ruwe ETag-header van de download (vaak W/"…"
// of een andere waarde dan de Blob-API bewaart). put({ ifMatch }) vergelijkt
// met de etag uit head(), dezelfde die put() zelf teruggeeft.
function normalizeHeaderEtag(value) {
  if (!value) return null;
  let etag = String(value).trim();
  if (/^W\//i.test(etag)) etag = etag.slice(2).trim();
  return etag || null;
}

function etagForIfMatch(headResult, getResult) {
  if (headResult && headResult.etag) return String(headResult.etag);
  const header = getResult && getResult.blob && getResult.blob.etag;
  return normalizeHeaderEtag(header);
}

function isNotFound(err) {
  if (!err) return false;
  let BlobNotFoundError = null;
  try { BlobNotFoundError = blobLib().BlobNotFoundError; } catch (e) { BlobNotFoundError = null; }
  if (BlobNotFoundError && err instanceof BlobNotFoundError) return true;
  if (err.name === "BlobNotFoundError") return true;
  return /does not exist/i.test(String(err.message || ""));
}

async function readBlob() {
  const { get, head } = blobLib();
  let meta = null;
  try {
    meta = await head(INDEX);
  } catch (err) {
    if (!isNotFound(err)) throw err;
  }
  const result = await get(INDEX, { access: "private", useCache: false });
  if (!result || result.statusCode !== 200 || !result.stream) return { items: [], etag: null };
  const text = await readStream(result.stream);
  let parsed;
  try { parsed = JSON.parse(text.toString("utf8")); }
  catch (e) {
    const err = new Error("Archief in Blob is beschadigd.");
    err.status = 500;
    throw err;
  }
  return {
    items: Array.isArray(parsed.items) ? parsed.items : [],
    etag: etagForIfMatch(meta, result)
  };
}

async function writeBlob(items, etag) {
  const { put } = blobLib();
  const opts = {
    access: "private",
    contentType: "application/json",
    addRandomSuffix: false,
    allowOverwrite: true,
    cacheControlMaxAge: 60
  };
  if (etag) opts.ifMatch = etag;
  await put(INDEX, JSON.stringify({ items: items }), opts);
}

function isConflict(err) {
  if (!err) return false;
  let BlobPreconditionFailedError = null;
  try { BlobPreconditionFailedError = blobLib().BlobPreconditionFailedError; } catch (e) { BlobPreconditionFailedError = null; }
  if (BlobPreconditionFailedError && err instanceof BlobPreconditionFailedError) return true;
  if (err.name === "BlobPreconditionFailedError") return true;
  if (err.code === "CONFLICT" || err.statusCode === 412 || err.status === 412) return true;
  const message = String(err.message || "");
  return /precondition failed/i.test(message) && /etag/i.test(message);
}

async function readStream(stream) {
  if (!stream) return Buffer.alloc(0);
  if (typeof stream.getReader === "function") {
    const reader = stream.getReader();
    const chunks = [];
    while (true) {
      const step = await reader.read();
      if (step.done) break;
      chunks.push(Buffer.from(step.value));
    }
    return Buffer.concat(chunks);
  }
  const chunks = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
}

async function readDb() {
  if (driverName() === "blob") return readBlob();
  return readFileDb();
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function update(mutator) {
  const run = async () => {
    const kind = driverName();
    const attempts = kind === "blob" ? 5 : 8;
    for (let attempt = 0; attempt < attempts; attempt++) {
      const snap = await readDb();
      const draft = JSON.parse(JSON.stringify(snap.items));
      const result = await mutator(draft);
      try {
        if (kind === "blob") await writeBlob(draft, snap.etag);
        else writeFileDb(draft, snap.etag);
        return result;
      } catch (err) {
        if (!isConflict(err) || attempt === attempts - 1) {
          if (isConflict(err)) {
            const conflict = new Error("Archief is tegelijk gewijzigd. Probeer het nog eens.");
            conflict.status = 409;
            throw conflict;
          }
          throw err;
        }
        if (kind === "blob") await sleep(40 * (attempt + 1));
      }
    }
    const err = new Error("Archief is tegelijk gewijzigd. Probeer het nog eens.");
    err.status = 409;
    throw err;
  };
  if (driverName() === "file") {
    const job = fileChain.then(run, run);
    fileChain = job.then(() => {}, () => {});
    return job;
  }
  return run();
}

function mediaExt(contentType) {
  return contentType === "image/png" ? "png" : "jpg";
}

function mediaType(ext) {
  return ext === "png" ? "image/png" : "image/jpeg";
}

function mediaPath(id, kind, ext) {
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
  const suffix = ext === "png" ? "png" : "jpg";
  return { pathname: "knipselmap/media/" + id + "/" + kind + "." + suffix, id: id, kind: kind, ext: suffix };
}

async function putMedia(id, kind, buffer, contentType) {
  const ext = mediaExt(contentType);
  const loc = mediaPath(id, kind, ext);
  const other = mediaPath(id, kind, ext === "png" ? "jpg" : "png");
  if (driverName() === "blob") {
    const { put, del } = blobLib();
    await put(loc.pathname, buffer, {
      access: "private",
      contentType: contentType || mediaType(ext),
      addRandomSuffix: false,
      allowOverwrite: true,
      cacheControlMaxAge: 60
    });
    try { await del(other.pathname); } catch (e) { /* het andere formaat hoeft er niet te zijn */ }
    return loc.pathname;
  }
  const file = path.join(dataDir(), "media", id, kind + "." + ext);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, buffer);
  const stale = path.join(dataDir(), "media", id, kind + "." + (ext === "png" ? "jpg" : "png"));
  if (fs.existsSync(stale)) fs.unlinkSync(stale);
  return loc.pathname;
}

async function readBlobMedia(pathname) {
  const { get } = blobLib();
  const result = await get(pathname, { access: "private", useCache: false });
  if (!result || result.statusCode !== 200 || !result.stream) return null;
  const buf = await readStream(result.stream);
  return { buffer: buf, contentType: (result.blob && result.blob.contentType) || "image/jpeg" };
}

async function getMedia(id, kind) {
  mediaPath(id, kind, "jpg");
  if (driverName() === "blob") {
    const jpg = await readBlobMedia(mediaPath(id, kind, "jpg").pathname);
    if (jpg) return jpg;
    return readBlobMedia(mediaPath(id, kind, "png").pathname);
  }
  for (const ext of ["jpg", "png"]) {
    const file = path.join(dataDir(), "media", id, kind + "." + ext);
    if (fs.existsSync(file)) return { buffer: fs.readFileSync(file), contentType: mediaType(ext) };
  }
  return null;
}

function deleteMediaFiles(id) {
  if (driverName() === "blob") return Promise.resolve();
  const dir = path.join(dataDir(), "media", id);
  if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
  return Promise.resolve();
}

async function deleteMedia(id) {
  if (driverName() !== "blob") return deleteMediaFiles(id);
  const { del } = blobLib();
  for (const kind of ["thumb", "image"]) {
    for (const ext of ["jpg", "png"]) {
      try { await del(mediaPath(id, kind, ext).pathname); } catch (e) { /* bestand hoeft er niet te zijn */ }
    }
  }
}

module.exports = {
  driverName: driverName,
  readDb: readDb,
  update: update,
  putMedia: putMedia,
  getMedia: getMedia,
  deleteMedia: deleteMedia,
  dataDir: dataDir,
  etagForIfMatch: etagForIfMatch,
  normalizeHeaderEtag: normalizeHeaderEtag,
  isConflict: isConflict,
  setBlobLibForTests: setBlobLibForTests
};
