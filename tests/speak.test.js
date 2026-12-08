/* node tests/speak.test.js
   Voorleesknop op rapportblokken in App Onderzoek.
   Puppeteer-core: lokaal of /tmp/onderzoek-order-test. */
"use strict";

var assert = require("assert");
var fs = require("fs");
var http = require("http");
var path = require("path");
var { spawn } = require("child_process");

var ROOT = path.join(__dirname, "..");
var SHOTS = process.env.SPEAK_SHOTS || "/tmp/speak-shots";
var PORT = Number(process.env.SPEAK_PORT || 8773);

function loadPuppeteer() {
  try { return require("puppeteer-core"); } catch (e) {}
  return require("/tmp/onderzoek-order-test/node_modules/puppeteer-core");
}

function chromePath() {
  var candidates = ["/usr/local/bin/google-chrome", "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"];
  for (var i = 0; i < candidates.length; i++) if (fs.existsSync(candidates[i])) return candidates[i];
  throw new Error("Chrome niet gevonden");
}

function startServer() {
  return new Promise(function (resolve, reject) {
    var child = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], { cwd: ROOT, stdio: "ignore" });
    var tries = 0;
    (function ping() {
      var req = http.get("http://127.0.0.1:" + PORT + "/onderzoek/", function (res) {
        res.resume();
        resolve(child);
      });
      req.on("error", function () {
        if (++tries > 40) reject(new Error("server start niet gelukt"));
        else setTimeout(ping, 100);
      });
    })();
  });
}

function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

async function prepare(page, theme) {
  await page.setRequestInterception(true);
  page.on("request", function (req) {
    var u = req.url();
    if (/^http:\/\/127\.0\.0\.1/.test(u) || /^http:\/\/localhost/.test(u)) req.continue();
    else req.abort();
  });
  await page.evaluateOnNewDocument(function (mode) {
    try {
      localStorage.clear();
      localStorage.setItem("ond-theme", mode);
    } catch (e) {}
  }, theme);
  page.on("pageerror", function (err) { page.__errors = (page.__errors || []).concat([String(err)]); });
}

async function pin(page) {
  await page.waitForFunction(function () { return document.getElementById("lock") && !document.getElementById("lock").hidden; }, { timeout: 8000 });
  for (var i = 0; i < 4; i++) await page.click("#keypad button[data-k='" + "1234"[i] + "']");
  await page.waitForSelector("#home:not([hidden])");
  await page.waitForNetworkIdle({ idleTime: 400, timeout: 8000 }).catch(function () {});
}

async function openBot(page, key) {
  await page.evaluate(function (k) {
    var btn = document.querySelector('.tile-wrap[data-key="' + k + '"] .bot-btn');
    if (btn) btn.click();
  }, key);
  await page.waitForSelector("#detail:not([hidden])");
  await page.waitForFunction(function () { return document.getElementById("detailBody") && document.getElementById("detailBody").textContent.length > 40; });
}

async function stubSpeech(page) {
  await page.evaluate(function () {
    window.__speaks = [];
    window.__cancels = 0;
    var synth = window.speechSynthesis;
    var origCancel = synth.cancel ? synth.cancel.bind(synth) : function () {};
    synth.cancel = function () { window.__cancels++; try { origCancel(); } catch (e) {} };
    synth.speak = function (u) {
      window.__speaks.push({ text: String(u.text || ""), rate: u.rate, lang: u.lang, voiceLang: u.voice && u.voice.lang || "" });
    };
    synth.getVoices = function () {
      return [{ lang: "nl-NL", name: "Xander", voiceURI: "Xander", localService: true, default: false }];
    };
  });
}

(async function () {
  var src = fs.readFileSync(path.join(ROOT, "app.js"), "utf8");
  assert.ok(src.indexOf("u.rate = SPEAK_RATE") > 0 && src.indexOf("var SPEAK_RATE = 1.1") > 0, "snelheid hoort 1.1 te zijn");
  assert.ok(src.indexOf("setTimeout(function () { kick(0); }, 60)") < 0, "eerste speak() mag niet in een timeout");
  assert.ok(src.indexOf("Geen geluid? Controleer of de stille modus van je iPhone uit staat en het volume aan.") > 0);
  ["sw.js", "onderzoek/sw.js", "acties/sw.js"].forEach(function (file) {
    var sw = fs.readFileSync(path.join(ROOT, file), "utf8");
    assert.ok(sw.indexOf('"app.js"') > 0 || sw.indexOf("app.js") > 0, file + " moet app.js cachen");
    assert.ok(sw.indexOf('cache: "no-cache"') > 0, file + " moet app.js network-first ophalen");
  });
  fs.mkdirSync(SHOTS, { recursive: true });
  var puppeteer = loadPuppeteer();
  var server = await startServer();
  var browser = await puppeteer.launch({
    executablePath: chromePath(),
    headless: "new",
    userDataDir: fs.mkdtempSync("/tmp/speak-chrome-"),
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--hide-scrollbars", "--disable-features=ServiceWorker"]
  });
  var base = "http://127.0.0.1:" + PORT;

  try {
    var page = await browser.newPage();
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await prepare(page, "light");
    await page.goto(base + "/onderzoek/", { waitUntil: "domcontentloaded" });
    await pin(page);

    var cleaned = await page.evaluate(function () {
      var api = window.__voorlezen;
      var text = api.clean("Terecht (**B**) en [F] volgens T4.6 en K1.2. Zie [bron](https://example.com/a) | cel | en (A tegen).");
      var stars = api.clean("peer-reviewed in *Risk Analysis* en **vet**.");
      var long = api.chunks(new Array(30).join("Dit is een zin die hardop voorgelezen wordt. "));
      var split = api.chunks("1. Top 3 van de week.\nAI-modellen vinden zwakke plekken in versleuteling.");
      var glued = api.chunks("1. Top 3 van de week. AI-modellen vinden zwakke plekken.");
      return {
        text: text,
        stars: stars,
        n: long.length,
        max: long.reduce(function (m, c) { return Math.max(m, c.length); }, 0),
        split: split,
        glued: glued
      };
    });
    assert.ok(cleaned.text.indexOf("http") < 0, cleaned.text);
    assert.ok(cleaned.text.indexOf("**") < 0, cleaned.text);
    assert.ok(cleaned.text.indexOf("|") < 0, cleaned.text);
    assert.ok(cleaned.text.indexOf("T4.6") < 0 && cleaned.text.indexOf("K1.2") < 0, cleaned.text);
    assert.ok(cleaned.text.indexOf("[F]") < 0 && cleaned.text.indexOf("(B)") < 0, cleaned.text);
    assert.ok(cleaned.text.indexOf("Terecht") >= 0 && cleaned.text.indexOf("bron") >= 0, cleaned.text);
    assert.ok(cleaned.stars.indexOf("*") < 0, cleaned.stars);
    assert.ok(cleaned.stars.indexOf("Risk Analysis") >= 0, cleaned.stars);
    assert.ok(cleaned.n > 1, "lange tekst moet in stukken");
    assert.ok(cleaned.max <= 180, "stuk te lang: " + cleaned.max);
    assert.strictEqual(cleaned.split[0], "1. Top 3 van de week.", "kopnummer hoort bij de titel: " + cleaned.split.join(" | "));
    assert.notStrictEqual(cleaned.split[0], "1.");
    assert.ok(cleaned.split[1] && cleaned.split[1].indexOf("AI-modellen") === 0, cleaned.split.join(" | "));
    assert.ok(cleaned.split[1].indexOf("Top 3 van de week") < 0, cleaned.split.join(" | "));
    assert.strictEqual(cleaned.glued[0], "1. Top 3 van de week.");
    assert.ok(cleaned.glued[1].indexOf("AI-modellen") === 0, cleaned.glued.join(" | "));

    async function shot(name, sel) {
      var el = await page.$(sel);
      assert.ok(el, "geen element voor screenshot " + sel);
      await el.screenshot({ path: path.join(SHOTS, name) });
    }

    await openBot(page, "airesearch");
    await page.waitForSelector(".summary-fold .speak-btn");
    var aiSummaryBtns = await page.$$eval(".summary-fold .speak-btn", function (els) { return els.length; });
    assert.ok(aiSummaryBtns >= 1, "AI-samenvatting mist een voorleesknop");
    var aiConclusion = await page.$(".summary-fold .topic-conclusion .speak-btn");
    assert.ok(aiConclusion, "AI-conclusie mist een voorleesknop");
    var aiSumLabel = await page.$eval(".summary-fold .topic-summary .topic-section-label", function (el) { return el.textContent; });
    assert.strictEqual(aiSumLabel, "Samenvatting");
    var over = await page.evaluate(function () { return document.documentElement.scrollWidth - document.documentElement.clientWidth; });
    assert.ok(over < 2, "overflow AI licht " + over);
    await shot("voorlezen-ai-samenvatting-390-light.png", ".summary-fold");

    await stubSpeech(page);
    await page.click(".summary-fold .topic-summary .speak-btn");
    await page.waitForFunction(function () { return window.__speaks && window.__speaks.length >= 1; }, { timeout: 2000 });
    var first = await page.evaluate(function () { return window.__speaks[0]; });
    assert.ok(Math.abs(first.rate - 1.1) < 1e-5, "rate " + first.rate);
    assert.strictEqual(first.lang, "nl-NL");
    assert.strictEqual(first.voiceLang, "", "geen stem forceren als getVoices geen echte SpeechSynthesisVoice geeft");
    var queued = await page.evaluate(function () { return window.__speaks.length; });
    assert.ok(queued > 1, "alle stukken horen in dezelfde tik in de wachtrij, kreeg " + queued);
    assert.ok(first.text.length > 40, first.text);
    assert.ok(first.text.indexOf("http") < 0 && first.text.indexOf("**") < 0 && first.text.indexOf("|") < 0, first.text);
    assert.ok(/samenvatting|cryptografie|NSA|OpenAI/i.test(first.text), first.text.slice(0, 180));
    var speaking = await page.$eval(".summary-fold .topic-summary .speak-btn", function (el) {
      return el.classList.contains("is-speaking") && el.getAttribute("aria-pressed") === "true" && el.getAttribute("aria-label") === "Stop voorlezen";
    });
    assert.strictEqual(speaking, true);
    var foldOpen = await page.$eval(".summary-fold", function (el) { return el.open; });
    assert.strictEqual(foldOpen, true, "samenvatting klapte dicht door de knop");

    var cancelsWhileSpeaking = await page.evaluate(function () { return window.__cancels; });
    await page.click(".summary-fold .topic-summary .speak-btn");
    await sleep(120);
    var afterStop = await page.evaluate(function () {
      return {
        cancels: window.__cancels,
        n: window.__speaks.length,
        on: document.querySelectorAll(".speak-btn.is-speaking").length
      };
    });
    assert.ok(afterStop.cancels > cancelsWhileSpeaking, "stop roept cancel niet aan");
    assert.strictEqual(afterStop.on, 0);
    var nAfterStop = afterStop.n;

    await page.click(".summary-fold .topic-conclusion .speak-btn");
    await page.waitForFunction(function (n) { return window.__speaks.length > n; }, { timeout: 2000 }, nAfterStop);
    var second = await page.evaluate(function (n) { return window.__speaks[n]; }, nAfterStop);
    assert.ok(Math.abs(second.rate - 1.1) < 1e-5, "rate " + second.rate);
    assert.ok(/conclusie/i.test(second.text), second.text.slice(0, 160));
    var onlyOne = await page.$$eval(".speak-btn.is-speaking", function (els) { return els.length; });
    assert.strictEqual(onlyOne, 1, "meer dan één blok speelt");

    var cancelsBeforeNav = await page.evaluate(function () { return window.__cancels; });
    await page.click("#detailBody .topic-chip:not(.topic-all)");
    await page.waitForSelector(".topic-back");
    await page.waitForSelector(".speak-block > .topic-head .speak-btn");
    var afterNav = await page.evaluate(function () {
      return { cancels: window.__cancels, on: document.querySelectorAll(".speak-btn.is-speaking").length };
    });
    assert.ok(afterNav.cancels > cancelsBeforeNav, "navigeren stopt het voorlezen niet");
    assert.strictEqual(afterNav.on, 0);
    var blockTitle = await page.$eval(".speak-block > .topic-head .topic-title", function (el) { return el.textContent.trim(); });
    assert.ok(/^1\.\s/.test(blockTitle), blockTitle);
    await page.click(".speak-block > .topic-head .speak-btn");
    await page.waitForFunction(function () {
      return window.__speaks.some(function (s) { return /^1\./.test(s.text); });
    }, { timeout: 2000 });
    var blockUtter = await page.evaluate(function () {
      return window.__speaks.filter(function (s) { return /^1\./.test(s.text); })[0];
    });
    assert.ok(Math.abs(blockUtter.rate - 1.1) < 1e-5, "rate " + blockUtter.rate);
    assert.strictEqual(blockUtter.lang, "nl-NL");
    var blockParts = await page.evaluate(function () {
      var root = document.querySelector(".speak-block");
      return window.__voorlezen.chunks(window.__voorlezen.textFrom(root));
    });
    assert.ok(/^1\.\s+Top 3 van de week\.$/.test(blockParts[0]), blockParts[0]);
    assert.notStrictEqual(blockParts[0], "1.");
    assert.ok(blockParts[0].indexOf("AI-modellen") < 0, blockParts[0]);
    assert.ok(blockParts[1] && blockParts[1].indexOf("AI-modellen") >= 0, (blockParts[1] || "").slice(0, 160));
    assert.ok(blockParts[1].indexOf("Top 3 van de week") < 0, blockParts[1].slice(0, 160));
    assert.strictEqual(blockUtter.text, blockParts[0]);
    await shot("voorlezen-ai-blok-390-light.png", ".speak-block");
    assert.deepStrictEqual(page.__errors || [], []);

    await page.evaluate(function () {
      document.documentElement.setAttribute("data-theme", "dark");
      localStorage.setItem("ond-theme", "dark");
      location.hash = "";
    });
    await page.waitForSelector("#home:not([hidden])");
    await openBot(page, "airesearch");
    await page.waitForSelector(".summary-fold .speak-btn");
    var theme = await page.$eval("html", function (el) { return el.getAttribute("data-theme"); });
    assert.strictEqual(theme, "dark");
    over = await page.evaluate(function () { return document.documentElement.scrollWidth - document.documentElement.clientWidth; });
    assert.ok(over < 2, "overflow AI donker " + over);
    await shot("voorlezen-ai-samenvatting-390-dark.png", ".summary-fold");
    await page.click("#detailBody .topic-chip:not(.topic-all)");
    await page.waitForSelector(".speak-block > .topic-head .speak-btn");
    await shot("voorlezen-ai-blok-390-dark.png", ".speak-block");

    await page.evaluate(function () { location.hash = ""; });
    await page.waitForSelector("#home:not([hidden])");
    await openBot(page, "klimaatcritici");
    await page.waitForSelector(".summary-fold .speak-btn");
    var kkOpenBefore = await page.$eval(".summary-fold", function (el) { return el.open; });
    await page.evaluate(function () {
      window.__speaks = [];
      window.__cancels = 0;
    });
    await page.click(".summary-fold .speak-btn");
    await page.waitForFunction(function () { return window.__speaks.length >= 1; }, { timeout: 2000 });
    var kk = await page.evaluate(function () { return window.__speaks[0]; });
    assert.ok(Math.abs(kk.rate - 1.1) < 1e-5, "rate " + kk.rate);
    assert.strictEqual(kk.lang, "nl-NL");
    assert.ok(kk.text.length > 40, kk.text.slice(0, 200));
    assert.ok(kk.text.indexOf("http") < 0, kk.text.slice(0, 200));
    var kkOpenAfter = await page.$eval(".summary-fold", function (el) { return el.open; });
    assert.strictEqual(kkOpenBefore && kkOpenAfter, true, "Klimaat-samenvatting klapte dicht");
    await page.click("#detailBody .topic-chip:not(.topic-all)");
    await page.waitForSelector(".speak-block > .topic-head .speak-btn");
    var kkTitleInfo = await page.$eval(".speak-block > .topic-head .topic-title", function (el) {
      return { text: el.textContent.trim(), html: el.innerHTML };
    });
    assert.ok(/^1\.\s/.test(kkTitleInfo.text), kkTitleInfo.text);
    assert.ok(kkTitleInfo.text.indexOf("*") < 0, kkTitleInfo.text);
    assert.ok(kkTitleInfo.text.indexOf("Risk Analysis") >= 0, kkTitleInfo.text);
    assert.ok(kkTitleInfo.html.indexOf("<em>") >= 0, kkTitleInfo.html);
    var kkChip = await page.$eval('.topic-chip[data-topic="blok-1"]', function (el) { return el.textContent; });
    assert.ok(kkChip.indexOf("*") < 0, kkChip);
    assert.ok(kkChip.indexOf("Risk Analysis") >= 0, kkChip);
    var kkParts = await page.evaluate(function () {
      var root = document.querySelector(".speak-block");
      return window.__voorlezen.chunks(window.__voorlezen.textFrom(root)).slice(0, 3);
    });
    assert.ok(/^1\.\s/.test(kkParts[0]), kkParts[0]);
    assert.notStrictEqual(kkParts[0], "1.");
    assert.ok(kkParts[0].indexOf("Risk Analysis") >= 0, kkParts[0]);
    assert.ok(kkParts[0].indexOf("*") < 0, kkParts[0]);
    assert.ok(kkParts[0].indexOf("Aanleiding") < 0, kkParts[0]);
    assert.ok(kkParts[1] && kkParts[1].indexOf("Aanleiding") >= 0, (kkParts[1] || "").slice(0, 180));
    await shot("voorlezen-klimaat-blok-390-dark.png", ".speak-block");

    var keys = await page.evaluate(function () { return [].map.call(document.querySelectorAll("#botList .tile-wrap"), function (el) { return el.getAttribute("data-key"); }); });
    await page.evaluate(function () { location.hash = ""; });
    await page.waitForSelector("#home:not([hidden])");
    for (var i = 0; i < keys.length; i++) {
      await openBot(page, keys[i]);
      var found = await page.$(".speak-btn");
      if (!found && await page.$(".topic-chip:not(.topic-all)")) {
        await page.click("#detailBody .topic-chip:not(.topic-all)");
        await page.waitForSelector(".topic-back");
        found = await page.$(".speak-btn");
      }
      assert.ok(found, "geen voorleesknop voor " + keys[i]);
      await page.evaluate(function () { location.hash = ""; });
      await page.waitForSelector("#home:not([hidden])");
    }

    var act = await browser.newPage();
    await act.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
    await prepare(act, "light");
    await act.goto(base + "/acties/", { waitUntil: "domcontentloaded" });
    await pin(act);
    assert.strictEqual(await act.$$eval(".speak-btn", function (els) { return els.length; }), 0, "Acties-home toont een voorleesknop");
    var actKeys = ["email", "gv", "crypto"];
    for (var a = 0; a < actKeys.length; a++) {
      await act.evaluate(function (k) {
        var btn = document.querySelector('.bot-btn[data-key="' + k + '"]');
        if (btn) btn.click();
      }, actKeys[a]);
      await act.waitForSelector("#detail:not([hidden])");
      var n = await act.$$eval(".speak-btn", function (els) { return els.length; });
      assert.strictEqual(n, 0, "App Acties toont een voorleesknop bij " + actKeys[a]);
      await act.click("#backBtn");
      await act.waitForSelector("#home:not([hidden])");
    }
    await act.evaluate(function () {
      var btn = [].slice.call(document.querySelectorAll(".bot-btn")).filter(function (el) {
        return el.textContent.indexOf("Herinneringen") >= 0;
      })[0];
      if (btn) btn.click();
    });
    await act.waitForSelector("#detail:not([hidden])");
    assert.strictEqual(await act.$$eval(".speak-btn", function (els) { return els.length; }), 0, "Herinneringen toont een voorleesknop");
    assert.deepStrictEqual(act.__errors || [], []);

    var bare = await browser.newPage();
    await bare.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
    await bare.evaluateOnNewDocument(function () {
      try {
        Object.defineProperty(window, "speechSynthesis", { configurable: true, get: function () { return undefined; } });
      } catch (e) {}
      try { localStorage.setItem("ond-theme", "light"); } catch (e) {}
    });
    await bare.setRequestInterception(true);
    bare.on("request", function (req) {
      var u = req.url();
      if (/^http:\/\/127\.0\.0\.1/.test(u) || /^http:\/\/localhost/.test(u)) req.continue();
      else req.abort();
    });
    await bare.goto(base + "/onderzoek/", { waitUntil: "domcontentloaded" });
    var hiddenOk = await bare.evaluate(function () { return window.speechSynthesis == null && window.__voorlezen && !window.__voorlezen.supported(); });
    if (hiddenOk) {
      var locked = await bare.evaluate(function () {
        var lock = document.getElementById("lock");
        return !!(lock && !lock.hidden);
      });
      if (locked) await pin(bare);
      else await bare.waitForSelector("#home:not([hidden])");
      await openBot(bare, "airesearch");
      assert.strictEqual(await bare.$$eval(".speak-btn", function (els) { return els.length; }), 0, "knop blijft zichtbaar zonder speechSynthesis");
    }

    console.log("voorlezen: ok");
  } finally {
    await browser.close();
    server.kill("SIGTERM");
  }
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
