"use strict";

const fs = require("fs");
const path = require("path");

function statusFile(dataDir) {
  return path.join(dataDir, "status.json");
}

function readStatus(dataDir) {
  try {
    const parsed = JSON.parse(fs.readFileSync(statusFile(dataDir), "utf8"));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch (e) {
    return {};
  }
}

function writeStatus(dataDir, meta) {
  fs.mkdirSync(dataDir, { recursive: true });
  const next = {
    lastSyncAt: meta.lastSyncAt || new Date().toISOString(),
    newLinks: Number.isFinite(Number(meta.newLinks)) ? Number(meta.newLinks) : 0
  };
  fs.writeFileSync(statusFile(dataDir), JSON.stringify(next));
  return next;
}

function workerAt(items) {
  let best = "";
  (items || []).forEach((item) => {
    if (item.status !== "ready" && item.status !== "failed") return;
    const stamp = String(item.updatedAt || "");
    if (stamp > best) best = stamp;
  });
  return best;
}

module.exports = { readStatus: readStatus, writeStatus: writeStatus, workerAt: workerAt };
