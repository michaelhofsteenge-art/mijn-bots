"use strict";

/* Lokale API zonder Vercel, met bestandsopslag. Niet de productie-server.
   node dev-server.js
   Standaard: http://127.0.0.1:8788  en KNIPSELMAP_STORE=file. */

const http = require("http");
const { handle } = require("./lib/router");

const port = Number(process.env.PORT || 8788);
const host = process.env.HOST || "127.0.0.1";

if (!process.env.KNIPSELMAP_STORE) process.env.KNIPSELMAP_STORE = "file";
if (!process.env.KNIPSELMAP_TOKEN) process.env.KNIPSELMAP_TOKEN = "lokaal-test-token-niet-gebruiken";

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");
  const slug = url.pathname.replace(/^\/api\/?/, "").split("/").filter(Boolean);
  const raw = await readBody(req);
  let body = {};
  if (raw.length) {
    try { body = JSON.parse(raw.toString("utf8")); }
    catch (e) { body = {}; }
  }
  const query = { slug: slug };
  url.searchParams.forEach((value, key) => { query[key] = value; });
  const wrapped = {
    method: req.method,
    url: req.url,
    headers: req.headers,
    body: body,
    query: query
  };
  try {
    await handle(wrapped, res);
  } catch (err) {
    res.statusCode = 500;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ error: err.message || "Fout" }));
  }
});

server.listen(port, host, () => {
  console.log("Knipselmap-API lokaal op http://" + host + ":" + port + " (bestandswinkel " + (process.env.KNIPSELMAP_DATA_DIR || "(tijdelijke map)") + ")");
});
