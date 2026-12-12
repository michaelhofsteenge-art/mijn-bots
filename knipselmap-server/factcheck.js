"use strict";

/* Factcheck via de samenvat-app op dezelfde Mac (POST /api/check, daarna pollen).
   Eén knipsel tegelijk. Handmatig gaat voor automatisch. Een lege wachtrij schrijft niets. */

const model = require("../knipselmap-api/lib/model");
const logic = require("../knipselmap-api/lib/logic");

const TOTAAL = ["klopt", "deels", "misleidend", "onjuist", "onbekend"];
const DUTCH_INSTRUCTION = "Schrijf het hele oordeel in het Nederlands, ook als de bron Engels of een andere taal is. Vertaal onderwerp, conclusie, framing, elke bewering, elke uitleg en de brontitels. Laat namen, cijfers en URL's staan. Gebruik voor totaal en voor elk oordeel alleen: klopt, deels, misleidend, onjuist of onbekend.";
const NL_WORDS = ["de", "het", "een", "van", "en", "dat", "niet", "voor", "met", "zijn", "wordt", "ook", "maar", "als", "op", "te", "aan", "bij", "naar", "of", "dan", "wel", "geen", "deze", "dit", "die", "er", "om", "uit", "over", "nog", "tot", "door", "wat", "hoe", "omdat", "tegen"];
const EN_WORDS = ["the", "and", "of", "to", "a", "in", "is", "that", "for", "with", "as", "was", "on", "are", "this", "be", "it", "by", "from", "or", "an", "which", "but", "not", "have", "has", "were", "their", "they", "its", "at", "than", "about", "would", "there", "been"];

function contentWords(item) {
  return [item && item.title, item && item.previewDescription, item && item.note, item && item.text, item && item.transcript]
    .join(" ")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .length;
}

function isVideo(item) {
  const files = (item && item.mediaFiles) || [];
  if (files.some((file) => file && file.kind === "video")) return true;
  const platform = String((item && item.platform) || "");
  if (platform === "youtube" || platform === "tiktok") return true;
  return /\/(reels?|shorts|watch|video)(\/|$|\?)/i.test(String((item && item.url) || ""));
}

function factcheckDocument(item) {
  const note = String((item && item.note) || "").trim();
  const text = String((item && item.text) || "").trim();
  const message = [note, text].filter(Boolean).join("\n");
  return [
    "TITEL: " + String((item && item.title) || "").trim(),
    "BESCHRIJVING: " + String((item && item.previewDescription) || "").trim(),
    "TEKST VAN HET BERICHT: " + message,
    "TRANSCRIPTIE: " + String((item && item.transcript) || "").trim()
  ].join("\n");
}

function buildInput(item) {
  const words = contentWords(item);
  if (words < 40 && isVideo(item) && item.url) return { url: item.url };
  if (words < 5) return { error: "Te weinig tekst om te controleren." };
  return { text: factcheckDocument(item) };
}

function summarizeFactcheck(fc) {
  if (!fc || !fc.status) return null;
  return {
    status: fc.status,
    score: fc.score == null || fc.score === "" ? null : fc.score,
    totaal: fc.totaal || null
  };
}

function installPresenters() {
  if (model.summarize._factcheck) return;
  const summarize = model.summarize;
  const detail = model.detail;
  function wrapped(item) {
    const row = summarize(item);
    row.factcheck = summarizeFactcheck(item && item.factcheck);
    return row;
  }
  wrapped._factcheck = true;
  model.summarize = wrapped;
  model.detail = function (item) {
    const row = detail(item);
    row.factcheck = item && item.factcheck ? Object.assign({}, item.factcheck) : null;
    return row;
  };
}

function queueFactcheck(store, id) {
  installPresenters();
  return store.update((items) => {
    const item = model.findItem(items, id);
    if (!item) {
      const err = new Error("Knipsel niet gevonden.");
      err.status = 404;
      throw err;
    }
    item.factcheck = { status: "queued", source: "manual", attempts: 0, requestedAt: new Date().toISOString() };
    return { item: model.detail(item) };
  });
}

function stillCurrent(item, requestedAt) {
  return !!(item && item.factcheck && item.factcheck.requestedAt === requestedAt && item.factcheck.status === "running");
}

function normalizeScore(value) {
  if (value == null || value === "") return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return n;
}

function dutchClaims(list) {
  if (!Array.isArray(list)) return [];
  return list.map((claim) => {
    if (!claim || typeof claim !== "object") return claim;
    return Object.assign({}, claim, { oordeel: logic.dutchVerdict(claim.oordeel) });
  });
}

function factcheckProse(fc) {
  const bits = [fc && fc.conclusie, fc && fc.framing, fc && fc.onderwerp];
  (fc && fc.claims || []).forEach((claim) => {
    if (!claim || typeof claim !== "object") return;
    bits.push(claim.bewering, claim.uitleg);
  });
  return bits.filter(Boolean).join(" ");
}

function languageScores(text) {
  const words = String(text || "").toLowerCase().match(/[a-zàáâäèéêëìíîïòóôöùúûü]+/g) || [];
  let nl = 0;
  let en = 0;
  words.forEach((word) => {
    if (NL_WORDS.indexOf(word) >= 0) nl += 1;
    if (EN_WORDS.indexOf(word) >= 0) en += 1;
  });
  return { nl: nl, en: en, words: words.length };
}

function foreignVerdict(value) {
  const raw = String(value || "").trim().toLowerCase();
  if (!raw || TOTAAL.indexOf(raw) >= 0) return false;
  return logic.dutchVerdict(raw) !== raw;
}

function needsDutchRedo(fc) {
  if (!fc || fc.status !== "done") return false;
  if (foreignVerdict(fc.totaal)) return true;
  if ((fc.claims || []).some((claim) => claim && foreignVerdict(claim.oordeel))) return true;
  const scores = languageScores(factcheckProse(fc));
  return scores.en >= 4 && scores.en > scores.nl;
}

function doneRecord(check, jobId, requestedAt, extra) {
  const src = check || {};
  const totaal = logic.dutchVerdict(src.totaal);
  return {
    status: "done",
    score: normalizeScore(src.score),
    totaal: TOTAAL.indexOf(totaal) >= 0 ? totaal : "onbekend",
    onderwerp: src.onderwerp || "",
    spreker: src.spreker || "",
    conclusie: src.conclusie || "",
    framing: src.framing || "",
    claims: dutchClaims(src.claims),
    extra_bronnen: Array.isArray(src.extra_bronnen) ? src.extra_bronnen : [],
    model: src.model || "",
    checkedAt: new Date().toISOString(),
    samenvatJobId: jobId,
    requestedAt: requestedAt,
    source: (extra && extra.source) || "manual",
    attempts: (extra && extra.attempts) || 0
  };
}

function failureRecord(snapshot, message, jobId, permanent) {
  const source = (snapshot && snapshot.source) || "manual";
  const attempts = ((snapshot && snapshot.attempts) || 0) + 1;
  const base = {
    source: source,
    attempts: attempts,
    score: null,
    totaal: null,
    error: message,
    samenvatJobId: jobId || "",
    requestedAt: snapshot && snapshot.requestedAt,
    checkedAt: new Date().toISOString()
  };
  if (!permanent && source === "auto" && attempts < 2) {
    return Object.assign(base, {
      status: "queued",
      retryAfter: new Date(Date.now() + retryDelayMs).toISOString()
    });
  }
  return Object.assign(base, { status: "error", retryAfter: "" });
}

let retryDelayMs = 10 * 60 * 1000;

async function backfill(store, autoIds) {
  const snap = await store.readDb();
  const nowIso = new Date().toISOString();
  const ids = planEnqueue(snap.items, autoIds || {}, nowIso);
  if (!ids.length) return 0;
  const wanted = {};
  ids.forEach((id) => { wanted[id] = true; });
  await store.update((items) => {
    items.forEach((item) => {
      if (!wanted[item.id]) return;
      const fc = item.factcheck;
      if (fc && fc.source === "auto" && fc.status === "error" && (fc.attempts || 0) === 1) {
        item.factcheck = Object.assign({}, fc, { status: "queued", retryAfter: "" });
        return;
      }
      if (!fc || !fc.status) {
        item.factcheck = { status: "queued", source: "auto", attempts: 0, requestedAt: nowIso };
      }
    });
    return ids.length;
  });
  return ids.length;
}

function planEnqueue(items, autoIds, nowIso) {
  const planned = [];
  (items || []).forEach((item) => {
    if (item.status !== "ready" || !item.category || !autoIds[item.category]) return;
    const fc = item.factcheck;
    if (!fc || !fc.status) {
      planned.push(item.id);
      return;
    }
    if (fc.source === "auto" && fc.status === "error" && (fc.attempts || 0) === 1 && fc.retryAfter && fc.retryAfter <= nowIso) {
      planned.push(item.id);
    }
  });
  return planned;
}

function startFactcheck(store, options) {
  installPresenters();
  const opt = options || {};
  const base = String(opt.samenvatUrl || process.env.SAMENVAT_URL || "http://127.0.0.1:8765").replace(/\/$/, "");
  const fetchImpl = opt.fetch || fetch;
  const pollMs = opt.pollMs || 4000;
  const tickMs = opt.tickMs || 2000;
  const maxMs = opt.maxMs || 15 * 60 * 1000;
  const paceMs = opt.paceMs != null ? opt.paceMs : 20000;
  const readAuto = opt.readAuto || function () { return {}; };
  retryDelayMs = opt.retryMs != null ? opt.retryMs : 10 * 60 * 1000;
  let stopped = false;
  let busy = false;
  let resumed = false;
  let holdAutoUntil = 0;
  const timers = new Set();

  function sleep(ms) {
    return new Promise((resolve) => {
      const timer = setTimeout(() => { timers.delete(timer); resolve(); }, ms);
      timers.add(timer);
    });
  }

  async function readJson(res) {
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || data.message || ("Samenvat gaf " + res.status));
      err.status = 502;
      throw err;
    }
    return data;
  }

  async function postCheck(input) {
    const body = { taal: "nl", instructie: DUTCH_INSTRUCTION };
    if (input.url) body.url = input.url;
    else body.text = DUTCH_INSTRUCTION + "\n\n" + input.text;
    const res = await fetchImpl(base + "/api/check", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body)
    });
    const data = await readJson(res);
    if (!data.id) throw new Error("Samenvat gaf geen opdracht.");
    return String(data.id);
  }

  async function pollJob(jobId) {
    const started = Date.now();
    while (!stopped) {
      if (Date.now() - started > maxMs) throw new Error("De factcheck duurde te lang.");
      const res = await fetchImpl(base + "/api/jobs/" + encodeURIComponent(jobId), { headers: { Accept: "application/json" } });
      const data = await readJson(res);
      if (data.status === "klaar" || data.status === "fout") return data;
      await sleep(pollMs);
      if (stopped) return null;
    }
    return null;
  }

  function save(id, requestedAt, next) {
    return store.update((items) => {
      const item = model.findItem(items, id);
      if (!stillCurrent(item, requestedAt)) return false;
      item.factcheck = next;
      return true;
    });
  }

  async function runOne(id, requestedAt) {
    const snapshot = await store.update((items) => {
      const item = model.findItem(items, id);
      if (!item || !item.factcheck || item.factcheck.status !== "queued" || item.factcheck.requestedAt !== requestedAt) return null;
      item.factcheck.status = "running";
      return {
        id: item.id,
        url: item.url,
        platform: item.platform,
        title: item.title || "",
        previewDescription: item.previewDescription || "",
        note: item.note || "",
        text: item.text || "",
        transcript: item.transcript || "",
        mediaFiles: item.mediaFiles || [],
        source: item.factcheck.source || "manual",
        attempts: item.factcheck.attempts || 0,
        requestedAt: requestedAt
      };
    });
    if (!snapshot || stopped) return;
    const input = buildInput(snapshot);
    if (input.error) {
      await save(id, requestedAt, failureRecord(snapshot, input.error, "", true));
      return;
    }
    const jobId = await postCheck(input);
    const job = await pollJob(jobId);
    if (!job || stopped) return;
    if (job.status === "fout") {
      await save(id, requestedAt, failureRecord(snapshot, job.error || job.message || "Factcheck mislukt.", jobId));
      return;
    }
    await save(id, requestedAt, doneRecord(job.check, jobId, requestedAt, snapshot));
  }

  function pick(items) {
    const nowIso = new Date().toISOString();
    const list = (items || []).filter((item) => {
      const fc = item.factcheck;
      if (!fc || fc.status !== "queued") return false;
      if (fc.retryAfter && fc.retryAfter > nowIso) return false;
      return true;
    });
    list.sort((a, b) => {
      const am = a.factcheck.source === "auto" ? 1 : 0;
      const bm = b.factcheck.source === "auto" ? 1 : 0;
      if (am !== bm) return am - bm;
      return String(a.factcheck.requestedAt).localeCompare(String(b.factcheck.requestedAt));
    });
    if (!list.length) return null;
    if (list[0].factcheck.source === "auto" && Date.now() < holdAutoUntil) return null;
    return list[0];
  }

  async function resumeRunning() {
    if (resumed) return;
    resumed = true;
    const snap = await store.readDb();
    const stuck = (snap.items || []).some((item) => item.factcheck && item.factcheck.status === "running");
    if (!stuck) return;
    await store.update((items) => {
      items.forEach((item) => {
        if (item.factcheck && item.factcheck.status === "running") item.factcheck.status = "queued";
      });
      return true;
    });
  }

  async function enqueueAutos(autoIds) {
    await backfill(store, autoIds);
  }

  async function tick() {
    if (stopped) return;
    await resumeRunning();
    let auto = {};
    try { auto = readAuto() || {}; } catch (e) { auto = {}; }
    await enqueueAutos(auto);
    if (busy) return;
    const snap = await store.readDb();
    const next = pick(snap.items);
    if (!next) return;
    const wasAuto = next.factcheck.source === "auto";
    busy = true;
    runOne(next.id, next.factcheck.requestedAt).then(function () {}, function (err) {
      return save(next.id, next.factcheck.requestedAt, failureRecord({
        source: next.factcheck.source,
        attempts: next.factcheck.attempts || 0,
        requestedAt: next.factcheck.requestedAt
      }, err.message || "Factcheck mislukt.", "")).catch(function () {});
    }).then(function () {
      busy = false;
      if (wasAuto && paceMs) holdAutoUntil = Date.now() + paceMs;
    });
  }

  (async function loop() {
    while (!stopped) {
      try { await tick(); }
      catch (err) { console.error("factcheck: " + (err && err.message ? err.message : err)); }
      if (stopped) break;
      await sleep(tickMs);
    }
  })();

  return {
    stop: function () {
      stopped = true;
      timers.forEach((timer) => clearTimeout(timer));
      timers.clear();
    }
  };
}

module.exports = {
  contentWords: contentWords,
  isVideo: isVideo,
  factcheckDocument: factcheckDocument,
  buildInput: buildInput,
  DUTCH_INSTRUCTION: DUTCH_INSTRUCTION,
  needsDutchRedo: needsDutchRedo,
  languageScores: languageScores,
  summarizeFactcheck: summarizeFactcheck,
  installPresenters: installPresenters,
  queueFactcheck: queueFactcheck,
  startFactcheck: startFactcheck,
  planEnqueue: planEnqueue,
  backfill: backfill
};
