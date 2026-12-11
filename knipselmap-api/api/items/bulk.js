"use strict";

const { handle } = require("../../lib/router");

module.exports = function (req, res) {
  req.query = Object.assign({}, req.query, { slug: ["items", "bulk"] });
  const raw = String(req.url || "");
  const q = raw.indexOf("?") >= 0 ? raw.slice(raw.indexOf("?")) : "";
  req.url = "/api/items/bulk" + q;
  return handle(req, res);
};
