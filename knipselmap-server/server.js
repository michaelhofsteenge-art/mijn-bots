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
const httpApi = require("../knipselmap-api/lib/http");
const { createRouter } = require("../knipselmap-api/lib/router");
const { openStore } = require("./db");
const { installPresenters, queueFactcheck, startFactcheck, backfill } = require("./factcheck");
const { readStatus, writeStatus, workerAt } = require("./status");
const folders = require("./folders");
const { searchItems } = require("./search");
const logic = require("../knipselmap-api/lib/logic");
const model = require("../knipselmap-api/lib/model");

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

function createServer(storeInstance, options) {
  installPresenters();
  const opt = options || {};
  const factOpts = Object.assign({}, opt);
  if (opt.factcheck && !factOpts.readAuto) {
    factOpts.readAuto = function () { return folders.autoMap(storeInstance.dataDir); };
  }
  const factcheck = opt.factcheck ? startFactcheck(storeInstance, factOpts) : null;
  const api = createRouter(storeInstance);
  const server = http.createServer(async (req, res) => {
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
    const method = String(req.method || "GET").toUpperCase();
    if ((slug[0] === "folders") && (method === "GET" || method === "PUT")) {
      httpApi.applyCors({ headers: req.headers }, res);
      try {
        if (!httpApi.authorized({ headers: req.headers })) {
          httpApi.sendJson(res, 401, { error: "Onjuiste of ontbrekende sleutel." });
          return;
        }
        if (method === "PUT" && slug.length === 2) {
          const id = decodeURIComponent(slug[1]);
          if (!logic.categoryById(id)) {
            httpApi.sendJson(res, 400, { error: "Onbekende map." });
            return;
          }
          const on = !!(body && body.autoFactcheck);
          folders.setAuto(storeInstance.dataDir, id, on);
          if (on) await backfill(storeInstance, { [id]: true });
        } else if (method === "PUT") {
          httpApi.sendJson(res, 404, { error: "Onbekend pad." });
          return;
        }
        const snap = await storeInstance.readDb();
        const map = folders.autoMap(storeInstance.dataDir);
        const list = logic.CATEGORIES.map((cat) => {
          const counts = folders.progressFor(snap.items, cat.id);
          return Object.assign({ id: cat.id, name: cat.name, autoFactcheck: !!map[cat.id] }, counts);
        });
        httpApi.sendJson(res, 200, { folders: list });
      } catch (err) {
        httpApi.sendJson(res, err.status || 500, { error: err.message || "Fout" });
      }
      return;
    }
    if (slug.length === 1 && slug[0] === "status" && (method === "GET" || method === "POST")) {
      httpApi.applyCors({ headers: req.headers }, res);
      try {
        if (!httpApi.authorized({ headers: req.headers })) {
          httpApi.sendJson(res, 401, { error: "Onjuiste of ontbrekende sleutel." });
          return;
        }
        if (method === "POST") {
          const saved = writeStatus(storeInstance.dataDir, {
            lastSyncAt: body.lastSyncAt,
            newLinks: body.newLinks
          });
          httpApi.sendJson(res, 200, saved);
          return;
        }
        const meta = readStatus(storeInstance.dataDir);
        const snap = await storeInstance.readDb();
        httpApi.sendJson(res, 200, {
          lastSyncAt: meta.lastSyncAt || "",
          newLinks: meta.newLinks || 0,
          workerAt: workerAt(snap.items)
        });
      } catch (err) {
        httpApi.sendJson(res, err.status || 500, { error: err.message || "Fout" });
      }
      return;
    }
    if (method === "GET" && slug.length === 1 && slug[0] === "search") {
      httpApi.applyCors({ headers: req.headers }, res);
      try {
        if (!httpApi.authorized({ headers: req.headers })) {
          httpApi.sendJson(res, 401, { error: "Onjuiste of ontbrekende sleutel." });
          return;
        }
        const category = url.searchParams.get("category") || "";
        if (category && !logic.categoryById(category)) {
          httpApi.sendJson(res, 400, { error: "Onbekende map." });
          return;
        }
        const type = url.searchParams.get("type") || "";
        const video = url.searchParams.get("video") || "";
        const snap = await storeInstance.readDb();
        const found = searchItems(snap.items, {
          q: url.searchParams.get("q") || "",
          category: category,
          platform: url.searchParams.get("platform") || "",
          video: video === "1" || video === "true" || type === "video"
        });
        const items = found.hits.map((hit) => {
          const row = model.summarize(hit.item);
          row.matchSnippet = hit.snippet || "";
          return row;
        });
        httpApi.sendJson(res, 200, { q: url.searchParams.get("q") || "", total: found.total, items: items });
      } catch (err) {
        httpApi.sendJson(res, err.status || 500, { error: err.message || "Fout" });
      }
      return;
    }
    if (method === "POST" && slug.length === 3 && slug[0] === "items" && slug[2] === "factcheck") {
      httpApi.applyCors({ headers: req.headers }, res);
      try {
        if (!httpApi.authorized({ headers: req.headers })) {
          httpApi.sendJson(res, 401, { error: "Onjuiste of ontbrekende sleutel." });
          return;
        }
        const queued = await queueFactcheck(storeInstance, decodeURIComponent(slug[1]));
        httpApi.sendJson(res, 200, queued);
      } catch (err) {
        httpApi.sendJson(res, err.status || 500, { error: err.message || "Fout" });
      }
      return;
    }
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
  server.on("close", function () { if (factcheck) factcheck.stop(); });
  return server;
}

if (require.main === module) {
  const store = openStore(dataDir);
  const server = createServer(store, {
    factcheck: true,
    samenvatUrl: process.env.SAMENVAT_URL || "http://127.0.0.1:8765"
  });
  server.listen(port, host, () => {
    console.log("Knipselmap-server op http://" + host + ":" + port + "  data " + dataDir);
  });
}

module.exports = { createServer: createServer, dataDir: dataDir };
