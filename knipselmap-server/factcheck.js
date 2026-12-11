"use strict";

/* Factcheck via de samenvat-app op dezelfde Mac (POST /api/check, daarna pollen).
   Eén knipsel tegelijk. Een lege wachtrij schrijft niets. */

const model = require("../knipselmap-api/lib/model");

const TOTAAL = ["klopt", "deels", "misleidend", "onjuist", "onbekend"];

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
    item.factcheck = { status: "queued", requestedAt: new Date().toISOString() };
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

function doneRecord(check, jobId, requestedAt) {
  const src = check || {};
  const totaal = TOTAAL.indexOf(src.totaal) >= 0 ? src.totaal : (src.totaal || "onbekend");
  return {
    status: "done",
    score: normalizeScore(src.score),
    totaal: totaal,
    onderwerp: src.onderwerp || "",
    spreker: src.spreker || "",
    conclusie: src.conclusie || "",
    framing: src.framing || "",
    claims: Array.isArray(src.claims) ? src.claims : [],
    extra_bronnen: Array.isArray(src.extra_bronnen) ? src.extra_bronnen : [],
    model: src.model || "",
    checkedAt: new Date().toISOString(),
    samenvatJobId: jobId,
    requestedAt: requestedAt
  };
}

function startFactcheck(store, options) {
  installPresenters();
  const opt = options || {};
  const base = String(opt.samenvatUrl || process.env.SAMENVAT_URL || "http://127.0.0.1:8765").replace(/\/$/, "");
  const fetchImpl = opt.fetch || fetch;
  const pollMs = opt.pollMs || 4000;
  const tickMs = opt.tickMs || 2000;
  const maxMs = opt.maxMs || 15 * 60 * 1000;
  let stopped = false;
  let busy = false;
  let timer = null;

  function sleep(ms) {
    return new Promise((resolve) => {
      timer = setTimeout(() => { timer = null; resolve(); }, ms);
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
    const body = input.url ? { url: input.url } : { text: input.text };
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
        mediaFiles: item.mediaFiles || []
      };
    });
    if (!snapshot || stopped) return;
    const input = buildInput(snapshot);
    if (input.error) {
      await save(id, requestedAt, {
        status: "error",
        score: null,
        totaal: null,
        error: input.error,
        requestedAt: requestedAt,
        checkedAt: new Date().toISOString()
      });
      return;
    }
    const jobId = await postCheck(input);
    const job = await pollJob(jobId);
    if (!job || stopped) return;
    if (job.status === "fout") {
      await save(id, requestedAt, {
        status: "error",
        score: null,
        totaal: null,
        error: job.error || job.message || "Factcheck mislukt.",
        samenvatJobId: jobId,
        requestedAt: requestedAt,
        checkedAt: new Date().toISOString()
      });
      return;
    }
    await save(id, requestedAt, doneRecord(job.check, jobId, requestedAt));
  }

  async function tick() {
    if (busy || stopped) return;
    const snap = await store.readDb();
    const next = (snap.items || [])
      .filter((item) => item.factcheck && item.factcheck.status === "queued")
      .sort((a, b) => String(a.factcheck.requestedAt).localeCompare(String(b.factcheck.requestedAt)))[0];
    if (!next) return;
    busy = true;
    try {
      await runOne(next.id, next.factcheck.requestedAt);
    } catch (err) {
      try {
        await save(next.id, next.factcheck.requestedAt, {
          status: "error",
          score: null,
          totaal: null,
          error: err.message || "Factcheck mislukt.",
          requestedAt: next.factcheck.requestedAt,
          checkedAt: new Date().toISOString()
        });
      } catch (e) { /* volgende ronde probeert het niet opnieuw zolang de status fout is */ }
    } finally {
      busy = false;
    }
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
      if (timer) clearTimeout(timer);
    }
  };
}

module.exports = {
  contentWords: contentWords,
  isVideo: isVideo,
  factcheckDocument: factcheckDocument,
  buildInput: buildInput,
  summarizeFactcheck: summarizeFactcheck,
  installPresenters: installPresenters,
  queueFactcheck: queueFactcheck,
  startFactcheck: startFactcheck
};
