#!/usr/bin/env node
"use strict";

/* Zet een JSON-snapshot (GET /api/items) in de SQLite van de Mac Mini.
   node knipselmap-server/scripts/restore-snapshot.js snapshot.json
   Gebruikt KNIPSELMAP_DATA of ~/Knipselmap/data. De server mag aan blijven (WAL). */

const fs = require("fs");
const os = require("os");
const path = require("path");
const logic = require("../../knipselmap-api/lib/logic");
const { openStore } = require("../db");

function loadEnv(file) {
  if (!file || !fs.existsSync(file)) return;
  fs.readFileSync(file, "utf8").split(/\r?\n/).forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) return;
    const idx = trimmed.indexOf("=");
    const key = trimmed.slice(0, idx).trim();
    let value = trimmed.slice(idx + 1).trim().replace(/^["']|["']$/g, "");
    if (value.startsWith("$HOME")) value = os.homedir() + value.slice(5);
    if (process.env[key] == null) process.env[key] = value;
  });
}

function mediaOnDisk(dataDir, id, kind) {
  if (!dataDir || !id) return false;
  const safe = String(id);
  if (!/^[a-zA-Z0-9-]{8,80}$/.test(safe)) return false;
  if (kind !== "thumb" && kind !== "image") return false;
  return ["jpg", "png"].some((ext) => fs.existsSync(path.join(dataDir, "media", safe, kind + "." + ext)));
}

function itemFromSnapshot(raw, dataDir) {
  if (!raw || !raw.id || !raw.url) {
    const err = new Error("Elk item heeft een id en een url nodig.");
    err.status = 400;
    throw err;
  }
  const item = {
    id: String(raw.id),
    url: String(raw.url),
    originalUrl: raw.originalUrl || raw.url,
    platform: raw.platform || logic.platformOf(raw.url),
    status: raw.status || "ready",
    source: raw.source || "whatsapp",
    note: raw.note || "",
    capturedAt: raw.capturedAt || raw.createdAt || new Date().toISOString(),
    createdAt: raw.createdAt || new Date().toISOString(),
    updatedAt: raw.updatedAt || new Date().toISOString(),
    publishedAt: raw.publishedAt || "",
    title: raw.title || "",
    titleLocked: !!raw.titleLocked,
    author: raw.author || "",
    text: raw.text || "",
    transcript: raw.transcript || "",
    summary: raw.summary || "",
    previewDescription: raw.previewDescription || "",
    category: raw.category || "",
    suggestion: raw.suggestion || null,
    tags: Array.isArray(raw.tags) ? raw.tags : [],
    favorite: !!raw.favorite,
    recipe: raw.recipe || null,
    claims: Array.isArray(raw.claims) ? raw.claims : [],
    warnings: Array.isArray(raw.warnings) ? raw.warnings : [],
    thumbPath: mediaOnDisk(dataDir, raw.id, "thumb") ? "thumb" : "",
    imagePath: mediaOnDisk(dataDir, raw.id, "image") ? "image" : "",
    factcheck: raw.factcheck && raw.factcheck.status ? raw.factcheck : null,
    mediaFiles: Array.isArray(raw.mediaFiles) ? raw.mediaFiles : [],
    localDir: raw.localDir || "",
    error: raw.error || "",
    rev: raw.rev || 1
  };
  item.haystack = logic.haystack(item);
  return item;
}

async function main() {
  loadEnv(process.env.KNIPSELMAP_ENV || path.join(os.homedir(), "Knipselmap", ".env"));
  const file = process.argv[2];
  if (!file) {
    console.error("Gebruik: node knipselmap-server/scripts/restore-snapshot.js <snapshot.json>");
    process.exit(1);
  }
  const dataDir = process.env.KNIPSELMAP_DATA
    ? path.resolve(process.env.KNIPSELMAP_DATA.replace(/^\$HOME/, os.homedir()))
    : path.join(os.homedir(), "Knipselmap", "data");
  const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  const list = Array.isArray(parsed) ? parsed : (parsed.items || []);
  if (!Array.isArray(list)) throw new Error("Verwacht een lijst of { items: [] }.");
  const store = openStore(dataDir);
  let n = 0;
  for (const raw of list) {
    const item = itemFromSnapshot(raw, dataDir);
    await store.upsertItem(item);
    n += 1;
  }
  console.log(n + " knipsels gezet in " + dataDir);
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err.message || err);
    process.exit(1);
  });
}

module.exports = { itemFromSnapshot: itemFromSnapshot };
