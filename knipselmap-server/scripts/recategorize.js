#!/usr/bin/env node
"use strict";

/* Zet bestaande knipsels in Oorlog Oekraïne of Wetenschap als de trefwoorden
   dat zeggen en de map leeg, Politiek of Overig is. Specifiekere mappen blijven.
   Items in de Inbox worden niet verplaatst.
   node knipselmap-server/scripts/recategorize.js
   Gebruikt KNIPSELMAP_DATA of ~/Knipselmap/data. De server mag aan blijven. */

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

async function recategorize(store) {
  let moved = 0;
  let settled = 0;
  await store.update((items) => {
    items.forEach((item) => {
      const categorized = logic.applyAutoCategory(item);
      const filed = logic.settleFiledFailure(item);
      if (!categorized && !filed) return;
      item.updatedAt = new Date().toISOString();
      item.rev = (item.rev || 0) + 1;
      item.haystack = logic.haystack(item);
      moved += 1;
      if (filed) settled += 1;
    });
    return { moved: moved, settled: settled };
  });
  return { moved: moved, settled: settled };
}

async function main() {
  loadEnv(process.env.KNIPSELMAP_ENV || path.join(os.homedir(), "Knipselmap", ".env"));
  const dataDir = process.env.KNIPSELMAP_DATA
    ? path.resolve(process.env.KNIPSELMAP_DATA.replace(/^\$HOME/, os.homedir()))
    : path.join(os.homedir(), "Knipselmap", "data");
  const store = openStore(dataDir);
  const result = await recategorize(store);
  console.log(result.moved + " knipsels bijgewerkt, waarvan " + result.settled + " mislukte links als bewaard gezet, in " + dataDir);
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err.message || err);
    process.exit(1);
  });
}

module.exports = { recategorize: recategorize };
