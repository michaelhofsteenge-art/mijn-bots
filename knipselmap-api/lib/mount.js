"use strict";

const { handle } = require("./router");

/* Vercel koppelt api/[...slug].js alleen aan één pad-segment (/api/items).
   /api/items/<id> wordt dan een platform-404 en komt nooit in de functie.
   De bestanden api/items/[id].js en api/media/[id].js zijn de routes die
   Vercel wél publiceert. Die zetten hier het slug-pad, ook als req.url
   alleen de query bevat. */
function mount(buildSlug) {
  return function (req, res) {
    const query = Object.assign({}, req.query);
    const id = query.id != null ? String(query.id) : "";
    const slug = buildSlug(id);
    query.slug = slug;
    req.query = query;
    const raw = String(req.url || "");
    const qIndex = raw.indexOf("?");
    const search = qIndex >= 0 ? raw.slice(qIndex) : "";
    req.url = "/api/" + slug.map((part) => encodeURIComponent(part)).join("/") + search;
    return handle(req, res);
  };
}

module.exports = { mount: mount };
