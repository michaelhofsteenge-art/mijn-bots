"use strict";

const crypto = require("crypto");

function originAllowed(origin) {
  if (!origin) return false;
  let host = "";
  try { host = new URL(origin).hostname; } catch (e) { return false; }
  if (host === "localhost" || host === "127.0.0.1") return true;
  const list = String(process.env.KNIPSELMAP_ORIGINS || "https://michaelhofsteenge-art.github.io")
    .split(",").map((s) => s.trim()).filter(Boolean);
  return list.indexOf(origin) >= 0;
}

function applyCors(req, res) {
  const origin = req.headers.origin || "";
  if (originAllowed(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-Knipselmap-Key");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
  res.setHeader("Access-Control-Allow-Private-Network", "true");
  res.setHeader("Access-Control-Max-Age", "86400");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
}

function sendJson(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(body));
}

function trustTailscale() {
  const raw = process.env.TRUST_TAILSCALE;
  if (raw == null || String(raw).trim() === "") return true;
  return !/^(0|false|no|off)$/i.test(String(raw).trim());
}

function tailscaleLogin(req) {
  const login = String((req.headers && req.headers["tailscale-user-login"]) || "").replace(/[\r\n]/g, "").trim();
  if (!login || login.length > 200) return "";
  return login;
}

function keyMatches(req) {
  const token = process.env.KNIPSELMAP_TOKEN || "";
  if (token.length < 16) return null;
  const got = String((req.headers && req.headers["x-knipselmap-key"]) || "");
  const a = Buffer.from(got);
  const b = Buffer.from(token);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  return true;
}

function authorized(req) {
  if (trustTailscale() && tailscaleLogin(req)) return true;
  const matched = keyMatches(req);
  if (matched == null) {
    const err = new Error("De server mist KNIPSELMAP_TOKEN (minimaal 16 tekens).");
    err.status = 500;
    throw err;
  }
  return matched;
}

function readJson(req) {
  if (req.body && typeof req.body === "object" && !Buffer.isBuffer(req.body)) return req.body;
  if (typeof req.body === "string" && req.body) {
    try { return JSON.parse(req.body); }
    catch (e) { const err = new Error("De aanvraag is geen geldige JSON."); err.status = 400; throw err; }
  }
  return {};
}

function slugOf(req) {
  const q = req.query && req.query.slug;
  if (Array.isArray(q)) return q.map(String);
  if (typeof q === "string" && q) return [q];
  const raw = String(req.url || "").split("?")[0];
  return raw.replace(/^\/api\/?/, "").split("/").filter(Boolean);
}

module.exports = {
  applyCors: applyCors,
  sendJson: sendJson,
  authorized: authorized,
  readJson: readJson,
  slugOf: slugOf
};
