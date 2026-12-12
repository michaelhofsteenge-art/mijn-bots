#!/usr/bin/env node
"use strict";

/* Zet factchecks die niet in het Nederlands zijn opnieuw in de wachtrij.
   De draaiende server pakt ze daarna op en vraagt Samenvat om Nederlands.
   node knipselmap-server/scripts/recheck-nondutch.js
   node knipselmap-server/scripts/recheck-nondutch.js --dry-run
   Datamap: KNIPSELMAP_DATA of ~/Knipselmap/data. De server mag aan blijven. */

const fs = require("fs");
const os = require("os");
const path = require("path");
const { openStore } = require("../db");
const { needsDutchRedo, languageScores } = require("../factcheck");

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

function summaryForeign(item) {
  const text = String((item && item.summary) || "");
  const scores = languageScores(text);
  return scores.en >= 4 && scores.en > scores.nl;
}

async function main() {
  const dry = process.argv.indexOf("--dry-run") >= 0;
  loadEnv(process.env.KNIPSELMAP_ENV || path.join(os.homedir(), "Knipselmap", ".env"));
  const dataDir = process.env.KNIPSELMAP_DATA
    ? path.resolve(process.env.KNIPSELMAP_DATA.replace(/^\$HOME/, os.homedir()))
    : path.join(os.homedir(), "Knipselmap", "data");
  const store = openStore(dataDir);
  const snap = await store.readDb();
  const redo = (snap.items || []).filter((item) => needsDutchRedo(item.factcheck));
  const summaries = (snap.items || []).filter(summaryForeign);
  console.log(redo.length + " factchecks niet in het Nederlands, in " + dataDir);
  redo.forEach((item) => console.log("- " + (item.title || item.id)));
  console.log(summaries.length + " knipsel-samenvattingen lijken Engels. Die maakt de worker bij het bewaren; nieuwe knipsels zijn Nederlands.");
  if (dry || !redo.length) return;
  const wanted = {};
  redo.forEach((item) => { wanted[item.id] = true; });
  const nowIso = new Date().toISOString();
  await store.update((items) => {
    items.forEach((item) => {
      if (!wanted[item.id]) return;
      item.factcheck = {
        status: "queued",
        source: "auto",
        attempts: 0,
        requestedAt: nowIso,
        redo: "taal"
      };
    });
    return redo.length;
  });
  console.log(redo.length + " opnieuw in de wachtrij. De server vraagt ze in het Nederlands op.");
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err.message || err);
    process.exit(1);
  });
}
