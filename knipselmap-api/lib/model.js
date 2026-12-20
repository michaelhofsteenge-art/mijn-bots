"use strict";

const crypto = require("crypto");
const logic = require("./logic");

const STALE_MS = 30 * 60 * 1000;
const MAX_ITEMS = 5000;

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function nowIso() { return new Date().toISOString(); }

function clip(value, max) {
  return String(value == null ? "" : value).slice(0, max);
}

function sanitizeSuggestion(value) {
  if (!value || typeof value !== "object") return null;
  if (!logic.categoryById(value.id)) return null;
  let confidence = Number(value.confidence);
  if (!(confidence >= 0 && confidence <= 1)) confidence = 0.5;
  return {
    id: value.id,
    confidence: Math.round(confidence * 100) / 100,
    reason: clip(value.reason, 300)
  };
}

function sanitizeRecipe(value) {
  if (!value || typeof value !== "object") return null;
  const ingredients = (Array.isArray(value.ingredients) ? value.ingredients : [])
    .map((x) => clip(x, 200).trim()).filter(Boolean).slice(0, 80);
  const steps = (Array.isArray(value.steps) ? value.steps : [])
    .map((x) => clip(x, 500).trim()).filter(Boolean).slice(0, 40);
  if (!ingredients.length && !steps.length) return null;
  return {
    title: clip(value.title, 200).trim(),
    servings: clip(value.servings, 40).trim(),
    ingredients: ingredients,
    steps: steps
  };
}

function sanitizeClaims(value) {
  if (!Array.isArray(value)) return [];
  return value.map((x) => clip(x, 500).trim()).filter(Boolean).slice(0, 20);
}

function sanitizeWarnings(value) {
  if (!Array.isArray(value)) return [];
  return value.map((x) => clip(x, 400).trim()).filter(Boolean).slice(0, 8);
}

function sanitizeFiles(value) {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 30).map((file) => ({
    name: clip(file && file.name, 180).replace(/[\\/]/g, ""),
    bytes: Math.max(0, Number(file && file.bytes) || 0),
    kind: ["video", "audio", "image", "other"].indexOf(file && file.kind) >= 0 ? file.kind : "other"
  })).filter((file) => file.name);
}

const GENERIC_PREVIEW_TITLES = {
  facebook: true,
  "ga naar facebook om reels te ontdekken!": true,
  instagram: true,
  x: true
};

function usablePreviewTitle(value) {
  const title = clip(value, 300).trim();
  if (!title || GENERIC_PREVIEW_TITLES[title.toLowerCase()]) return "";
  return title;
}

function applyLinkPreview(item, row) {
  const result = { titleSet: false, descriptionSet: false };
  const title = usablePreviewTitle(row && row.title);
  if (title && !item.titleLocked && !String(item.title || "").trim()) {
    item.title = title;
    result.titleSet = true;
  }
  const description = clip(row && row.description, 2000).trim();
  if (description && !String(item.previewDescription || "").trim()) {
    item.previewDescription = description;
    result.descriptionSet = true;
  }
  if (result.titleSet || result.descriptionSet) {
    if (!item.suggestion) applyHeuristic(item);
    touch(item);
  }
  return result;
}

function touch(item) {
  item.updatedAt = nowIso();
  item.rev = (item.rev || 0) + 1;
  item.haystack = logic.haystack(item);
}

function applyHeuristic(item) {
  const blob = [item.title, item.previewDescription, item.text, item.transcript, item.note, item.summary].join("\n");
  const sug = logic.suggestCategory(blob);
  if ((item.category || "") === "inbox") {
    if (sug && sug.id && sug.id !== "inbox") {
      item.suggestion = sug;
      item.suggestedCategory = sug.id;
    }
    return;
  }
  item.suggestion = sug;
  logic.applyAutoCategory(item);
}

/* De worker kent Goocheltrucs en zelfgemaakte mappen niet altijd.
   Een trefwoordtreffer daarvoor wint van een ander AI-voorstel. */
function preferKeywordFolder(item) {
  if (!item || item.categoryLocked) return;
  const blob = [item.title, item.previewDescription, item.text, item.transcript, item.note, item.summary].join("\n");
  const sug = logic.suggestCategory(blob);
  if (!sug || (sug.id !== "goocheltrucs" && !logic.isCustomCategory(sug.id))) return;
  if ((item.category || "") === "inbox") {
    item.suggestion = sug;
    item.suggestedCategory = sug.id;
    return;
  }
  item.suggestion = sug;
  logic.applyAutoCategory(item);
}

function createItem(input) {
  const original = clip(input && input.url, 2000).trim();
  let url;
  try { url = logic.canonicalUrl(original); }
  catch (e) { throw httpError(400, e.message || "Geen geldige link"); }
  const source = ["shortcut", "manual", "whatsapp"].indexOf(input && input.source) >= 0 ? input.source : "manual";
  const captured = logic.safeLocalStamp(input && input.capturedAt) || nowIso();
  const item = {
    id: crypto.randomUUID(),
    url: url,
    originalUrl: original,
    platform: logic.platformOf(url),
    status: "queued",
    source: source,
    note: clip(input && input.note, 4000).trim(),
    capturedAt: captured,
    createdAt: nowIso(),
    updatedAt: nowIso(),
    publishedAt: "",
    title: "",
    titleLocked: false,
    author: "",
    text: "",
    transcript: "",
    summary: "",
    previewDescription: "",
    category: "inbox",
    categoryLocked: false,
    suggestion: null,
    suggestedCategory: "",
    tags: [],
    favorite: false,
    recipe: null,
    claims: [],
    warnings: [],
    thumbPath: "",
    imagePath: "",
    mediaFiles: [],
    localDir: "",
    error: "",
    rev: 1
  };
  item.haystack = logic.haystack(item);
  return item;
}

function mergeWorker(item, body) {
  if (body.title && !item.titleLocked) item.title = clip(body.title, 300).trim();
  if (body.author != null) item.author = clip(body.author, 200).trim();
  if (body.text != null) item.text = clip(body.text, 20000);
  if (body.transcript != null) item.transcript = clip(body.transcript, 100000);
  if (body.summary != null) item.summary = clip(body.summary, 2000).trim();
  if (body.publishedAt != null) item.publishedAt = clip(body.publishedAt, 40);
  if (body.platform && logic.PLATFORMS[body.platform]) item.platform = body.platform;
  if (body.localDir != null) item.localDir = clip(body.localDir, 500);
  if (body.mediaFiles) item.mediaFiles = sanitizeFiles(body.mediaFiles);
  if (body.thumbPath) item.thumbPath = "thumb";
  if (body.imagePath) item.imagePath = "image";
  if (body.recipe !== undefined) item.recipe = sanitizeRecipe(body.recipe);
  if (body.claims) item.claims = sanitizeClaims(body.claims);
  if (body.warnings) item.warnings = sanitizeWarnings(body.warnings);
  if (body.suggestion) {
    item.suggestion = sanitizeSuggestion(body.suggestion);
    if ((item.category || "") === "inbox" && item.suggestion && item.suggestion.id && item.suggestion.id !== "inbox") {
      item.suggestedCategory = item.suggestion.id;
    }
  } else if (body.text != null || body.transcript != null || body.title) applyHeuristic(item);
  preferKeywordFolder(item);
  if (body.note && !item.note) item.note = clip(body.note, 4000).trim();
  if (body.tags && !(item.tags || []).length) item.tags = logic.normalizeTags(body.tags);
  if (body.status === "ready" || body.status === "failed" || body.status === "queued") {
    if (body.status === "failed" && item.categoryLocked && item.category) {
      item.previousError = clip(body.error || item.error || item.previousError, 1000);
      item.error = "";
      item.status = "ready";
      item.lockedAt = "";
    } else {
      item.status = body.status;
      item.error = body.status === "failed" ? clip(body.error, 1000) : "";
      if (body.status === "ready") item.previousError = "";
      if (body.status !== "processing") item.lockedAt = "";
    }
  }
  if ((item.category || "") !== "inbox") logic.applyAutoCategory(item);
  touch(item);
}

function mergeUser(item, body) {
  if (Object.prototype.hasOwnProperty.call(body, "title")) {
    item.title = clip(body.title, 300).trim();
    item.titleLocked = true;
  }
  if (Object.prototype.hasOwnProperty.call(body, "note")) item.note = clip(body.note, 4000).trim();
  if (Object.prototype.hasOwnProperty.call(body, "summary")) item.summary = clip(body.summary, 2000).trim();
  if (Object.prototype.hasOwnProperty.call(body, "tags")) item.tags = logic.normalizeTags(body.tags);
  if (Object.prototype.hasOwnProperty.call(body, "category")) {
    const id = String(body.category || "");
    if (id && !logic.categoryById(id)) throw httpError(400, "Onbekende map.");
    item.category = id;
    item.categoryLocked = true;
    if (id) logic.settleFiledFailure(item);
  }
  if (Object.prototype.hasOwnProperty.call(body, "favorite")) item.favorite = !!body.favorite;
  touch(item);
}

function summarize(item) {
  const text = String(item.text || "");
  const transcript = String(item.transcript || "");
  return {
    id: item.id,
    url: item.url,
    platform: item.platform,
    status: item.status,
    source: item.source,
    note: item.note || "",
    capturedAt: item.capturedAt,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    publishedAt: item.publishedAt || "",
    title: item.title || "",
    author: item.author || "",
    summary: item.summary || "",
    previewDescription: item.previewDescription || "",
    category: item.category || "",
    categoryLocked: !!item.categoryLocked,
    suggestion: item.suggestion || null,
    suggestedCategory: item.suggestedCategory || (item.suggestion && item.suggestion.id) || "",
    tags: item.tags || [],
    favorite: !!item.favorite,
    hasTranscript: !!transcript.trim(),
    hasRecipe: !!(item.recipe && ((item.recipe.ingredients || []).length || (item.recipe.steps || []).length)),
    hasThumb: !!item.thumbPath,
    hasImage: !!item.imagePath,
    error: item.error || "",
    previousError: item.previousError || "",
    warnings: item.warnings || [],
    textPreview: text.slice(0, 400),
    transcriptPreview: transcript.slice(0, 280),
    haystack: item.haystack || logic.haystack(item),
    rev: item.rev || 1,
    localDir: item.localDir || "",
    mediaFiles: item.mediaFiles || [],
    recipe: item.recipe || null,
    claims: item.claims || []
  };
}

function detail(item) {
  const copy = summarize(item);
  copy.text = item.text || "";
  copy.transcript = item.transcript || "";
  copy.originalUrl = item.originalUrl || item.url;
  return copy;
}

function findItem(items, id) {
  return items.find((item) => item.id === id) || null;
}

function assertRoom(items) {
  if (items.length >= MAX_ITEMS) throw httpError(507, "Het archief zit vol (5000 knipsels). Ruim eerst iets op.");
}

function claimJobs(items, limit, nowMs) {
  const jobs = [];
  const sorted = items.slice().sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  sorted.forEach((item) => {
    if (jobs.length >= limit) return;
    const locked = item.lockedAt ? Date.parse(item.lockedAt) : 0;
    const stale = item.status === "processing" && locked && nowMs - locked > STALE_MS;
    if (item.status === "queued" || stale) {
      item.status = "processing";
      item.lockedAt = new Date(nowMs).toISOString();
      item.updatedAt = item.lockedAt;
      item.error = "";
      jobs.push(item);
    }
  });
  return jobs;
}

module.exports = {
  STALE_MS: STALE_MS,
  httpError: httpError,
  createItem: createItem,
  mergeWorker: mergeWorker,
  mergeUser: mergeUser,
  summarize: summarize,
  detail: detail,
  findItem: findItem,
  assertRoom: assertRoom,
  claimJobs: claimJobs,
  sanitizeRecipe: sanitizeRecipe,
  applyLinkPreview: applyLinkPreview,
  usablePreviewTitle: usablePreviewTitle
};
