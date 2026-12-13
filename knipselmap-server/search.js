"use strict";

/* Zoeken over knipsels. Tekst wordt genormaliseerd (kleine letters, zonder accenten)
   en in het geheugen gematcht. Bij ongeveer 1200 knipsels is dat snel genoeg;
   de wachtrij en de database blijven onaangeroerd. */

const logic = require("../knipselmap-api/lib/logic");
const { isVideo } = require("./factcheck");

const LIMIT = 80;

function foldIndex(raw) {
  const text = String(raw || "");
  let folded = "";
  const map = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text.charAt(i);
    let piece = ch;
    if (ch === "\u0133" || ch === "\u0132") piece = "ij";
    else piece = ch.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    for (let k = 0; k < piece.length; k++) {
      folded += piece.charAt(k);
      map.push(i);
    }
  }
  return { folded: folded, map: map };
}

function fold(value) {
  return foldIndex(value).folded;
}

function wordsOf(q) {
  return fold(q).split(/\s+/).map((word) => word.replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, "")).filter(Boolean).slice(0, 12);
}

function factBlob(item) {
  const fc = item && item.factcheck;
  if (!fc) return "";
  const claims = Array.isArray(fc.claims) ? fc.claims : [];
  return [
    fc.onderwerp, fc.spreker, fc.conclusie, fc.framing, fc.totaal,
    claims.map((claim) => [claim && claim.bewering, claim && claim.uitleg, claim && claim.oordeel].join(" ")).join(" ")
  ].join(" ");
}

function corpus(item) {
  const cat = logic.categoryById(item && item.category);
  const recipe = (item && item.recipe) || {};
  return [
    item && item.title,
    item && item.previewDescription,
    item && item.note,
    item && item.text,
    item && item.author,
    item && item.transcript,
    item && item.summary,
    factBlob(item),
    item && item.url,
    item && item.platform,
    logic.platformLabel(item && item.platform),
    item && item.category,
    cat ? cat.name : "",
    recipe.title,
    (recipe.ingredients || []).join(" "),
    (recipe.steps || []).join(" ")
  ].join("\n");
}

function containsAll(folded, words) {
  return words.every((word) => folded.indexOf(word) >= 0);
}

function windowAround(raw, words) {
  const info = foldIndex(raw);
  let at = -1;
  let len = 0;
  for (let i = 0; i < words.length; i++) {
    const found = info.folded.indexOf(words[i]);
    if (found >= 0 && (at < 0 || found < at)) {
      at = found;
      len = words[i].length;
    }
  }
  if (at < 0 || !info.map.length) return "";
  const startChar = info.map[at];
  const endChar = info.map[Math.min(info.folded.length - 1, at + Math.max(len, 1) - 1)] + 1;
  const from = Math.max(0, startChar - 48);
  const to = Math.min(String(raw).length, endChar + 72);
  const slice = String(raw).slice(from, to).replace(/\s+/g, " ").trim();
  return (from > 0 ? "…" : "") + slice + (to < String(raw).length ? "…" : "");
}

function snippetFor(item, words) {
  const fc = item.factcheck || {};
  const fields = [
    item.previewDescription, item.summary, item.text, item.transcript,
    fc.conclusie, fc.onderwerp, item.note, item.author, item.title
  ];
  for (let i = 0; i < fields.length; i++) {
    const raw = String(fields[i] || "").trim();
    if (!raw) continue;
    if (!words.length || containsAll(fold(raw), words.slice(0, 1)) || words.some((word) => fold(raw).indexOf(word) >= 0)) {
      if (!words.length) return raw.slice(0, 140);
      if (words.some((word) => fold(raw).indexOf(word) >= 0)) return windowAround(raw, words);
    }
  }
  return String(item.previewDescription || item.summary || "").slice(0, 140);
}

function stamp(item) {
  return String((item && (item.createdAt || item.capturedAt || item.updatedAt)) || "");
}

function searchItems(items, options) {
  const opt = options || {};
  const words = wordsOf(opt.q || "");
  const category = String(opt.category || "");
  const platform = String(opt.platform || "");
  const videoOnly = !!opt.video;
  const filtered = !words.length && !category && !platform && !videoOnly;
  if (filtered) return { words: words, total: 0, hits: [] };

  const hits = [];
  (items || []).forEach((item) => {
    if (!item) return;
    if (category && item.category !== category) return;
    if (platform && item.platform !== platform) return;
    if (videoOnly && !isVideo(item)) return;
    const titleFold = fold(item.title);
    const bodyFold = words.length ? fold(corpus(item)) : "";
    if (words.length && !containsAll(bodyFold, words)) return;
    hits.push({
      item: item,
      titleHit: !!(words.length && containsAll(titleFold, words)),
      snippet: snippetFor(item, words)
    });
  });
  hits.sort((a, b) => {
    if (a.titleHit !== b.titleHit) return a.titleHit ? -1 : 1;
    return stamp(b.item).localeCompare(stamp(a.item));
  });
  return { words: words, total: hits.length, hits: hits.slice(0, LIMIT) };
}

module.exports = {
  LIMIT: LIMIT,
  fold: fold,
  wordsOf: wordsOf,
  isVideo: isVideo,
  searchItems: searchItems
};
