"use strict";

const fs = require("fs");
const path = require("path");

const DEFAULT_ON = { "israel-gaza": true };

function fileOf(dataDir) {
  return path.join(dataDir, "folders.json");
}

function readFolders(dataDir) {
  try {
    const parsed = JSON.parse(fs.readFileSync(fileOf(dataDir), "utf8"));
    const map = parsed && parsed.autoFactcheck;
    return map && typeof map === "object" ? map : {};
  } catch (e) {
    return {};
  }
}

function autoOn(dataDir, id) {
  const saved = readFolders(dataDir);
  if (Object.prototype.hasOwnProperty.call(saved, id)) return !!saved[id];
  return !!DEFAULT_ON[id];
}

function autoMap(dataDir) {
  const saved = readFolders(dataDir);
  const out = Object.assign({}, DEFAULT_ON);
  Object.keys(saved).forEach((id) => { out[id] = !!saved[id]; });
  return out;
}

function setAuto(dataDir, id, on) {
  const saved = readFolders(dataDir);
  saved[id] = !!on;
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(fileOf(dataDir), JSON.stringify({ autoFactcheck: saved }));
  return autoMap(dataDir);
}

function progressFor(items, id) {
  const rows = (items || []).filter((item) => item.category === id && item.status === "ready");
  let done = 0;
  let pending = 0;
  let error = 0;
  rows.forEach((item) => {
    const st = item.factcheck && item.factcheck.status;
    if (st === "done") done += 1;
    else if (st === "queued" || st === "running") pending += 1;
    else if (st === "error") error += 1;
  });
  return { ready: rows.length, done: done, pending: pending, error: error };
}

module.exports = {
  DEFAULT_ON: DEFAULT_ON,
  readFolders: readFolders,
  autoOn: autoOn,
  autoMap: autoMap,
  setAuto: setAuto,
  progressFor: progressFor
};
