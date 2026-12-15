#!/usr/bin/env node
"use strict";

/* Rapporteert knipsels met dezelfde genormaliseerde link. Verwijdert niets.
   node knipselmap-server/scripts/find-duplicates.js */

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

function findDuplicates(items) {
  const groups = {};
  (items || []).forEach((item) => {
    let key = String(item.url || "");
    try { key = logic.canonicalUrl(item.url); } catch (e) { /* bewaar de ruwe link */ }
    if (!groups[key]) groups[key] = [];
    groups[key].push(item);
  });
  return Object.keys(groups).filter((key) => groups[key].length > 1).map((key) => ({
    url: key,
    items: groups[key].map((item) => ({
      id: item.id,
      category: item.category || "",
      url: item.url
    }))
  }));
}

async function main() {
  loadEnv(process.env.KNIPSELMAP_ENV || path.join(os.homedir(), "Knipselmap", ".env"));
  const dataDir = process.env.KNIPSELMAP_DATA
    ? path.resolve(process.env.KNIPSELMAP_DATA.replace(/^\$HOME/, os.homedir()))
    : path.join(os.homedir(), "Knipselmap", "data");
  const store = openStore(dataDir);
  const snap = await store.readDb();
  const groups = findDuplicates(snap.items);
  if (!groups.length) {
    console.log("Geen dubbelen.");
    return;
  }
  groups.forEach((group) => {
    console.log(group.url);
    group.items.forEach((item) => {
      console.log("  " + item.id + "  " + (item.category || "geen map") + "  " + item.url);
    });
  });
  console.log(groups.length + " dubbele link(s), niets verwijderd.");
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err.message || err);
    process.exit(1);
  });
}

module.exports = { findDuplicates: findDuplicates };
