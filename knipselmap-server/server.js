#!/usr/bin/env node
"use strict";

/* Knipselmap-server voor de Mac Mini.
   Zelfde routes als de Vercel-API, opslag in SQLite + bestanden.
   node server.js
   Luistert standaard op 127.0.0.1:8790. Tailscale serve wijst https daarheen. */

const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { createRouter } = require("../knipselmap-api/lib/router");
const { openStore } = require("./db");

function loadEnv(file) {
  if (!file || !fs.existsSync(file)) return;
  fs.readFileSync(file, "utf8").split(/\r?\n/).forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) return;
    const idx = trimmed.indexOf("=");
    const key = trimmed.slice(0, idx).trim();
    let value = trimmed.slice(idx + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (value.startsWith("$HOME")) value = os.homedir() + value.slice(5);
    if (process.env[key] == null) process.env[key] = value;
  });
}

loadEnv(process.env.KNIPSELMAP_ENV || path.join(os.homedir(), "Knipselmap", ".env"));
loadEnv(path.join(__dirname, ".env"));

const dataDir = process.env.KNIPSELMAP_DATA
  ? path.resolve(process.env.KNIPSELMAP_DATA.replace(/^\$HOME/, os.homedir()))
  : path.join(os.homedir(), "Knipselmap", "data");
const host = process.env.HOST || process.env.KNIPSELMAP_HOST || "127.0.0.1";
const port = Number(process.env.PORT || process.env.KNIPSELMAP_PORT || 8790);

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function createServer(storeInstance) {
  const api = createRouter(storeInstance);
  return http.createServer(async (req, res) => {
  try {
    const raw = await readBody(req);
    let body = {};
    if (raw.length) {
      try { body = JSON.parse(raw.toString("utf8")); }
      catch (e) { body = {}; }
    }
    const url = new URL(req.url || "/", "http://127.0.0.1");
    const slug = url.pathname.replace(/^\/api\/?/, "").split("/").filter(Boolean);
    const query = { slug: slug };
    url.searchParams.forEach((value, key) => { query[key] = value; });
    await api.handle({
      method: req.method,
      url: req.url,
      headers: req.headers,
      body: body,
      query: query
    }, res);
  } catch (err) {
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
    }
    res.end(JSON.stringify({ error: err.message || "Fout" }));
  }
  });
}

if (require.main === module) {
  const store = openStore(dataDir);
  createServer(store).listen(port, host, () => {
    console.log("Knipselmap-server op http://" + host + ":" + port + "  data " + dataDir);
  });
}

module.exports = { createServer: createServer, dataDir: dataDir };
