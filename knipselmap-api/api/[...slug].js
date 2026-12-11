"use strict";

/* Eén segment: /api/items, /api/import, /api/intake, /api/queue, /api/health.
   Paden met een id horen in api/items/[id].js en api/media/[id].js.
   Vercel geeft die anders een platform-404, buiten deze functie. */
const { handle } = require("../lib/router");

module.exports = function (req, res) {
  return handle(req, res);
};
