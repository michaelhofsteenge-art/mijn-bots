#!/usr/bin/env node
"use strict";

/* Voortgang van automatisch fact-checken.
   node knipselmap-server/scripts/factcheck-progress.js
   Zelfde datamap als de server (KNIPSELMAP_DATA of ~/Knipselmap/data). */

const fs = require("fs");
const os = require("os");
const path = require("path");
const logic = require("../../knipselmap-api/lib/logic");
const { openStore } = require("../db");
const folders = require("../folders");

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

async function main() {
  loadEnv(process.env.KNIPSELMAP_ENV || path.join(os.homedir(), "Knipselmap", ".env"));
  const dataDir = process.env.KNIPSELMAP_DATA
    ? path.resolve(process.env.KNIPSELMAP_DATA.replace(/^\$HOME/, os.homedir()))
    : path.join(os.homedir(), "Knipselmap", "data");
  const store = openStore(dataDir);
  const snap = await store.readDb();
  const map = folders.autoMap(dataDir);
  if (store.listCustomFolders) logic.setExtraCategories(store.listCustomFolders());
  logic.allCategories().forEach((cat) => {
    const counts = folders.progressFor(snap.items, cat.id);
    if (!map[cat.id] && !counts.ready) return;
    const flag = map[cat.id] ? "aan" : "uit";
    console.log(cat.name + " (" + flag + "): " + counts.done + "/" + counts.ready + " klaar, " + counts.pending + " in de wachtrij, " + counts.error + " mislukt");
  });
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err.message || err);
    process.exit(1);
  });
}
