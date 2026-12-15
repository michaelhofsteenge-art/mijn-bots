#!/usr/bin/env node
"use strict";

/* Zet genoemde knipsels in de Inbox en haalt de vergrendeling weg.
   node knipselmap-server/scripts/move-to-inbox.js <id> [id...]
   Bestaande andere mappen blijven staan. Niets wordt verwijderd. */

const fs = require("fs");
const os = require("os");
const path = require("path");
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

async function moveToInbox(store, ids) {
  const wanted = {};
  (ids || []).forEach((id) => { if (id) wanted[String(id)] = true; });
  const found = {};
  if (!Object.keys(wanted).length) return { moved: [], missing: [] };
  await store.update((items) => {
    items.forEach((item) => {
      if (!wanted[item.id]) return;
      found[item.id] = true;
      item.category = "inbox";
      item.categoryLocked = false;
      item.updatedAt = new Date().toISOString();
      item.rev = (item.rev || 0) + 1;
    });
    return true;
  });
  return {
    moved: Object.keys(found),
    missing: Object.keys(wanted).filter((id) => !found[id])
  };
}

async function main() {
  const ids = process.argv.slice(2).filter((id) => id && id !== "--");
  if (!ids.length) {
    console.error("Gebruik: node knipselmap-server/scripts/move-to-inbox.js <id> [id...]");
    process.exit(1);
  }
  loadEnv(process.env.KNIPSELMAP_ENV || path.join(os.homedir(), "Knipselmap", ".env"));
  const dataDir = process.env.KNIPSELMAP_DATA
    ? path.resolve(process.env.KNIPSELMAP_DATA.replace(/^\$HOME/, os.homedir()))
    : path.join(os.homedir(), "Knipselmap", "data");
  const store = openStore(dataDir);
  const result = await moveToInbox(store, ids);
  result.moved.forEach((id) => console.log("inbox " + id));
  result.missing.forEach((id) => console.error("onbekend " + id));
  if (result.missing.length) process.exit(1);
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err.message || err);
    process.exit(1);
  });
}

module.exports = { moveToInbox: moveToInbox };
