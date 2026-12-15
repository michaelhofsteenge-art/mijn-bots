"use strict";

const logic = require("./logic");
const model = require("./model");
const http = require("./http");

function createRouter(store) {

function limitOf(value, fallback, max) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.min(max, Math.floor(n));
}

async function intake(body) {
  return store.update((items) => {
    const fresh = model.createItem(body || {});
    const existing = logic.findByLink(items, fresh.url);
    if (existing) {
      if (fresh.note && String(existing.note || "").indexOf(fresh.note) < 0) {
        existing.note = ((existing.note ? existing.note + "\n" : "") + fresh.note).slice(0, 4000);
        existing.updatedAt = new Date().toISOString();
        existing.rev = (existing.rev || 0) + 1;
        existing.haystack = logic.haystack(existing);
      }
      return { created: false, duplicate: true, id: existing.id, item: model.summarize(existing) };
    }
    model.assertRoom(items);
    items.push(fresh);
    return { created: true, item: model.summarize(fresh) };
  });
}

function decodePreviewImage(row) {
  if (!row || row.imageBase64 == null || String(row.imageBase64).trim() === "") return null;
  const type = String(row.imageContentType || "");
  if (type !== "image/jpeg" && type !== "image/png") {
    return { error: "Alleen jpeg of png." };
  }
  const raw = String(row.imageBase64).replace(/^data:[^,]*,/, "");
  if (raw.length > 400_000) return { error: "Afbeelding is te groot (maximaal ongeveer 200 KB)." };
  let buffer;
  try { buffer = Buffer.from(raw, "base64"); }
  catch (e) { return { error: "Afbeelding is niet leesbaar." }; }
  if (!buffer.length || buffer.length > 220_000) return { error: "Afbeelding is te groot (maximaal ongeveer 200 KB)." };
  return { buffer: buffer, contentType: type };
}

async function importLinks(body) {
  const rows = Array.isArray(body && body.links) ? body.links : null;
  if (!rows) throw model.httpError(400, "Verwacht een lijst links.");
  if (rows.length > 80) throw model.httpError(400, "Stuur maximaal 80 links per keer.");
  let imageChars = 0;
  rows.forEach((row) => { imageChars += String(row && row.imageBase64 || "").length; });
  if (imageChars > 3_200_000) {
    throw model.httpError(413, "De import is te groot. Stuur hoogstens een paar links met foto's tegelijk.");
  }
  const pending = [];
  const saved = await store.update((items) => {
    let created = 0;
    let duplicates = 0;
    let invalid = 0;
    const results = [];
    rows.forEach((row) => {
      let fresh;
      try { fresh = model.createItem(Object.assign({ source: "whatsapp" }, row || {}, { source: "whatsapp" })); }
      catch (e) {
        invalid++;
        results.push({ url: String(row && row.url || ""), id: null, created: false, invalid: true, error: e.message || "Geen geldige link" });
        return;
      }
      const image = decodePreviewImage(row);
      let target = logic.findByLink(items, fresh.url);
      let isNew = false;
      if (!target) {
        model.assertRoom(items);
        items.push(fresh);
        target = fresh;
        isNew = true;
        created++;
      } else {
        duplicates++;
        if (fresh.note && String(target.note || "").indexOf(fresh.note) < 0) {
          target.note = ((target.note ? target.note + "\n" : "") + fresh.note).slice(0, 4000);
          target.updatedAt = new Date().toISOString();
          target.rev = (target.rev || 0) + 1;
          target.haystack = logic.haystack(target);
        }
        if (fresh.capturedAt && (!target.capturedAt || fresh.capturedAt < target.capturedAt)) {
          target.capturedAt = fresh.capturedAt;
        }
      }
      const preview = model.applyLinkPreview(target, row || {});
      let imageSkipped = "";
      if (image && image.error) imageSkipped = image.error;
      else if (image && target.thumbPath) imageSkipped = "Er is al een thumbnail.";
      else if (image) pending.push({ id: target.id, buffer: image.buffer, contentType: image.contentType });
      results.push({
        url: target.url,
        id: target.id,
        created: isNew,
        duplicate: !isNew,
        titleSet: preview.titleSet,
        descriptionSet: preview.descriptionSet,
        imageStored: false,
        imageSkipped: imageSkipped
      });
    });
    return { created: created, duplicates: duplicates, invalid: invalid, results: results };
  });
  const stored = {};
  for (let i = 0; i < pending.length; i++) {
    const img = pending[i];
    try {
      await store.putMedia(img.id, "thumb", img.buffer, img.contentType);
      await store.putMedia(img.id, "image", img.buffer, img.contentType);
      stored[img.id] = true;
    } catch (e) {
      stored[img.id] = e.message || "Afbeelding opslaan mislukt.";
    }
  }
  const ids = Object.keys(stored).filter((id) => stored[id] === true);
  if (ids.length) {
    await store.update((items) => {
      ids.forEach((id) => {
        const item = model.findItem(items, id);
        if (!item || item.thumbPath) return;
        item.thumbPath = "thumb";
        item.imagePath = "image";
        item.updatedAt = new Date().toISOString();
        item.rev = (item.rev || 0) + 1;
      });
      return true;
    });
  }
  saved.results.forEach((row) => {
    if (!row.id || stored[row.id] == null) return;
    if (stored[row.id] === true) row.imageStored = true;
    else row.imageSkipped = stored[row.id];
  });
  return saved;
}

async function listItems() {
  const snap = await store.readDb();
  const items = snap.items
    .slice()
    .sort((a, b) => String(b.capturedAt || b.createdAt).localeCompare(String(a.capturedAt || a.createdAt)))
    .map(model.summarize);
  return { items: items, store: store.driverName() };
}

async function getItem(id) {
  const snap = await store.readDb();
  const item = model.findItem(snap.items, id);
  if (!item) throw model.httpError(404, "Knipsel niet gevonden.");
  return { item: model.detail(item) };
}

async function patchItem(id, body) {
  return store.update((items) => {
    const item = model.findItem(items, id);
    if (!item) throw model.httpError(404, "Knipsel niet gevonden.");
    if (body && body.fromWorker) model.mergeWorker(item, body);
    else model.mergeUser(item, body || {});
    return { item: model.detail(item) };
  });
}

async function removeItem(id) {
  await store.update((items) => {
    const index = items.findIndex((item) => item.id === id);
    if (index < 0) throw model.httpError(404, "Knipsel niet gevonden.");
    items.splice(index, 1);
    return { ok: true };
  });
  try { await store.deleteMedia(id); } catch (e) { /* media mag ontbreken */ }
  return { ok: true };
}

async function retryItem(id) {
  return store.update((items) => {
    const item = model.findItem(items, id);
    if (!item) throw model.httpError(404, "Knipsel niet gevonden.");
    item.status = "queued";
    item.error = "";
    item.lockedAt = "";
    item.updatedAt = new Date().toISOString();
    item.rev = (item.rev || 0) + 1;
    return { item: model.summarize(item) };
  });
}

async function claim(limit) {
  const snap = await store.readDb();
  const probe = model.claimJobs(JSON.parse(JSON.stringify(snap.items || [])), limit, Date.now());
  if (!probe.length) return { items: [] };
  return store.update((items) => {
    const jobs = model.claimJobs(items, limit, Date.now());
    return { items: jobs.map(model.detail) };
  });
}

async function bulkUpdate(body) {
  const updates = Array.isArray(body && body.updates) ? body.updates : null;
  if (!updates) throw model.httpError(400, "Verwacht een lijst updates.");
  if (updates.length > 500) throw model.httpError(400, "Stuur maximaal 500 wijzigingen per keer.");
  return store.update((items) => {
    const results = [];
    updates.forEach((row) => {
      const id = row && row.id;
      const item = model.findItem(items, id);
      if (!item) {
        results.push({ id: id || null, ok: false, error: "Knipsel niet gevonden." });
        return;
      }
      const patch = Object.assign({}, row);
      delete patch.id;
      if (patch.category && !logic.categoryById(patch.category)) {
        results.push({ id: item.id, ok: false, error: "Onbekende map." });
        return;
      }
      if (row && row.fromWorker) model.mergeWorker(item, patch);
      else model.mergeUser(item, patch);
      results.push({ id: item.id, ok: true });
    });
    return { updated: results.filter((row) => row.ok).length, results: results };
  });
}

async function saveMedia(id, body) {
  const kind = body && body.kind;
  if (kind !== "thumb" && kind !== "image") throw model.httpError(400, "Soort moet thumb of image zijn.");
  const type = String((body && body.contentType) || "");
  if (type !== "image/jpeg" && type !== "image/png") throw model.httpError(400, "Alleen jpeg of png.");
  const raw = String((body && body.dataBase64) || "").replace(/^data:[^,]*,/, "");
  if (!raw) throw model.httpError(400, "Geen afbeelding meegestuurd.");
  if (raw.length > 4_200_000) throw model.httpError(413, "Afbeelding is te groot voor de server (maximaal ongeveer 3 MB).");
  let buffer;
  try { buffer = Buffer.from(raw, "base64"); }
  catch (e) { throw model.httpError(400, "Afbeelding is niet leesbaar."); }
  if (!buffer.length || buffer.length > 3_000_000) throw model.httpError(413, "Afbeelding is te groot.");
  await store.update((items) => {
    const item = model.findItem(items, id);
    if (!item) throw model.httpError(404, "Knipsel niet gevonden.");
    return true;
  });
  await store.putMedia(id, kind, buffer, type);
  return store.update((items) => {
    const item = model.findItem(items, id);
    if (!item) throw model.httpError(404, "Knipsel niet gevonden.");
    if (kind === "thumb") item.thumbPath = "thumb";
    if (kind === "image") item.imagePath = "image";
    item.updatedAt = new Date().toISOString();
    item.rev = (item.rev || 0) + 1;
    return { ok: true, kind: kind };
  });
}

async function dispatch(req) {
  const parts = http.slugOf(req);
  const method = String(req.method || "GET").toUpperCase();
  if (parts.length === 1 && parts[0] === "health" && method === "GET") {
    let storeName = "onbekend";
    try { storeName = store.driverName(); } catch (e) { storeName = "niet-gekoppeld"; }
    return { status: 200, body: { ok: true, store: storeName, service: "knipselmap" } };
  }
  if (!http.authorized(req)) {
    return { status: 401, body: { error: "Onjuiste of ontbrekende sleutel." } };
  }
  if (parts.length === 1 && parts[0] === "intake" && method === "POST") {
    const result = await intake(http.readJson(req));
    return { status: result.created ? 201 : 200, body: result };
  }
  if (parts.length === 1 && parts[0] === "import" && method === "POST") {
    return { status: 200, body: await importLinks(http.readJson(req)) };
  }
  if (parts.length === 1 && parts[0] === "queue" && method === "GET") {
    const url = new URL(req.url || "/", "http://localhost");
    const limit = limitOf(url.searchParams.get("limit") || (req.query && req.query.limit), 1, 3);
    return { status: 200, body: await claim(limit) };
  }
  if (parts.length === 1 && parts[0] === "items" && method === "GET") {
    return { status: 200, body: await listItems() };
  }
  if (parts[0] === "items" && parts[1] === "bulk" && parts.length === 2 && method === "POST") {
    return { status: 200, body: await bulkUpdate(http.readJson(req)) };
  }
  if (parts[0] === "items" && parts[1] && parts.length === 2 && method === "GET") {
    return { status: 200, body: await getItem(parts[1]) };
  }
  if (parts[0] === "items" && parts[1] && parts.length === 2 && method === "PATCH") {
    return { status: 200, body: await patchItem(parts[1], http.readJson(req)) };
  }
  if (parts[0] === "items" && parts[1] && parts.length === 2 && method === "DELETE") {
    return { status: 200, body: await removeItem(parts[1]) };
  }
  if (parts[0] === "items" && parts[2] === "retry" && method === "POST") {
    return { status: 200, body: await retryItem(parts[1]) };
  }
  if (parts[0] === "items" && parts[2] === "media" && method === "POST") {
    return { status: 200, body: await saveMedia(parts[1], http.readJson(req)) };
  }
  if (parts[0] === "media" && parts[1] && method === "GET") {
    const url = new URL(req.url || "/", "http://localhost");
    const kind = url.searchParams.get("kind") || (req.query && req.query.kind) || "thumb";
    const media = await store.getMedia(parts[1], kind === "image" ? "image" : "thumb");
    if (!media) return { status: 404, body: { error: "Geen afbeelding." } };
    return { status: 200, raw: media.buffer, contentType: media.contentType || "image/jpeg" };
  }
  return { status: 404, body: { error: "Onbekend pad." } };
}

async function handle(req, res) {
  http.applyCors(req, res);
  if (String(req.method || "").toUpperCase() === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return;
  }
  try {
    const result = await dispatch(req);
    if (result.raw) {
      res.statusCode = result.status;
      res.setHeader("Content-Type", result.contentType || "application/octet-stream");
      res.setHeader("Cache-Control", "private, max-age=3600");
      res.end(result.raw);
      return;
    }
    http.sendJson(res, result.status, result.body);
  } catch (err) {
    const status = err.status || 500;
    const message = status === 500 ? (err.message || "Er ging iets mis op de server.") : err.message;
    http.sendJson(res, status, { error: message });
  }
}

  return {
    handle: handle,
    intake: intake,
    importLinks: importLinks,
    claimJobs: model.claimJobs
  };
}

const api = createRouter(require("./store"));
api.createRouter = createRouter;
module.exports = api;
