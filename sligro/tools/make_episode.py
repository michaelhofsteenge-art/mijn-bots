#!/usr/bin/env python3
"""Daily Sligro Podcast - generator.

Stappen (zie README.md):
  scan     Onderzoek-app doorzoeken, Sligro-relevante secties naar data/items.json,
           en data/nieuw.md maken met wat nieuw is sinds de laatste aflevering.
  build    Script (tekstbestand met regels 'FENNA: ...' / 'MAARTEN: ...') omzetten
           naar MP3, episodes.json en feed.xml bijwerken.
  publish  sligro/ committen en naar GitHub Pages pushen.
  feed     Alleen feed.xml opnieuw opbouwen uit episodes.json.
"""
import argparse, datetime as dt, email.utils, html, json, os, re, shutil, subprocess, sys, tempfile, time
from pathlib import Path

HERE = Path(__file__).resolve().parent
APP = HERE.parent                      # .../mijn-bots/sligro
REPO = Path(os.environ.get("MIJNBOTS_REPO", APP.parent))   # .../mijn-bots
UPDATES = REPO / "updates"
BASE_URL = "https://michaelhofsteenge-art.github.io/mijn-bots/sligro/"
EDGE_TTS = os.environ.get("EDGE_TTS", "/workspace/sligro-podcast/venv/bin/edge-tts")
VOICES = {"FENNA": "nl-NL-FennaNeural", "MAARTEN": "nl-NL-MaartenNeural",
          "COLETTE": "nl-NL-ColetteNeural", "DENA": "nl-BE-DenaNeural", "ARNAUD": "nl-BE-ArnaudNeural"}
OPENAI_VOICES = {"FENNA": "nova", "MAARTEN": "onyx"}
MAX_SECONDS = 12 * 60

SKIP_BOTS = {"gv", "email", "crypto", "congres"}   # geen onderzoek / niet relevant

# Relevantie: categorie -> (gewicht, trefwoorden als lowercase regex)
CATS = {
    "Sligro": (5, [r"\bsligro", r"\bslippens\b"]),
    "Concurrenten & groothandel": (3, [r"\bbidfood", r"\bbidcorp", r"\bhanos\b", r"\bmakro\b", r"\bmetro\b", r"deli ?xl",
                                       r"\blekkerland", r"horeca totaal", r"\bbooker\b", r"\bsysco\b", r"foodservice", r"groothandel",
                                       r"cash ?& ?carry", r"\bfsin\b", r"cateraar|contractcatering"]),
    "Horeca NL/BE": (3, [r"\bhoreca", r"\bkhn\b", r"horecava", r"restaurant", r"\bcatering"]),
    "Retail & consument": (2, [r"supermarkt", r"albert heijn|\bjumbo\b|\bpicnic\b", r"\bretail", r"consumentenvertrouwen|consumptie", r"boodschappen"]),
    "AI, data & e-commerce": (2, [r"agentic commerce|agentic|ai-agent|inkoopagent", r"e-?commerce|webshop|commerce media|retail media",
                                  r"\bmdm\b|\bpim\b|productdata|stamdata", r"\bcrm\b|salesforce", r"\bsap\b|s/4hana", r"composable", r"\bucp\b"]),
    "Lab Digital": (5, [r"lab digital", r"commercetools", r"mach alliance", r"libra energy"]),
    "TCS": (2, [r"\btcs\b", r"tata consultancy"]),
    "Energie & logistiek": (2, [r"netcongestie", r"tennet", r"energieprijs|stroomprijs|gasprijs|energiekosten", r"elektrische (truck|bakwagen|vloot)",
                                r"zero-?emissie", r"laadplein|laadpaal|laadpunten", r"energiemanagement"]),
    "Regelgeving": (2, [r"ai act", r"\bbtw\b", r"suikertaks|accijns", r"statiegeld|verpakkingsbelasting", r"minimumloon|\bcao\b|sociaal plan",
                        r"\bcsrd\b|duurzaamheidsrapportage"]),
    "Economie & arbeidsmarkt": (2, [r"faillissement", r"inflatie", r"arbeidsmarkt|personeelstekort", r"\bcbs\b"]),
}
THRESHOLD = 8
GENERIC_ONLY = {"TCS", "Economie & arbeidsmarkt"}

WHY = {
    "Sligro": "gaat direct over Sligro",
    "Concurrenten & groothandel": "concurrenten en de foodservicemarkt",
    "Horeca NL/BE": "Sligro's klanten in de horeca",
    "Retail & consument": "retail- en consumententrends",
    "AI, data & e-commerce": "AI, data en e-commerce in Sligro's plan",
    "Lab Digital": "partner Lab Digital en composable commerce",
    "TCS": "TCS-kansen bij Sligro",
    "Energie & logistiek": "energie, netcongestie en de elektrische vloot",
    "Regelgeving": "regelgeving die Sligro raakt",
    "Economie & arbeidsmarkt": "economie en arbeidsmarkt",
}

def load_bots():
    bots = json.loads((REPO / "bots.json").read_text())
    bots = bots if isinstance(bots, list) else bots.get("bots", [])
    return {b["key"]: b.get("name", b["key"]) for b in bots if b.get("key")}

def strip_md(s):
    s = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", s)
    s = re.sub(r"[*_\x60]+", "", s)
    return re.sub(r"\s+", " ", s).strip()

def links(s):
    return [{"t": strip_md(t)[:80], "u": u} for t, u in re.findall(r"\[([^\]]+)\]\((https?://[^)\s]+)\)", s)]

def score(text):
    low = text.lower()
    cats, total = [], 0
    for cat, (w, pats) in CATS.items():
        n = sum(len(re.findall(p, low)) for p in pats)
        if n:
            cats.append((cat, w * min(n, 4)))
            total += w * min(n, 4)
    cats.sort(key=lambda x: -x[1])
    return total, [c for c, _ in cats]

def key_facts(body, n=4):
    facts = []
    for line in body.split("\n"):
        l = line.strip()
        if re.match(r"^(\d+\.|-)\s+\*\*", l) or (l.startswith("- ") and len(l) > 60):
            f = strip_md(re.sub(r"^(\d+\.|-)\s+", "", l))
            if len(f) > 30:
                facts.append(f[:320] + ("…" if len(f) > 320 else ""))
        if len(facts) >= n:
            break
    if not facts:
        p = strip_md(body)
        if p:
            facts.append(p[:320] + ("…" if len(p) > 320 else ""))
    return facts

def parse_reports():
    names = load_bots()
    out = []
    for kdir in sorted(UPDATES.iterdir()):
        key = kdir.name
        if not kdir.is_dir() or key in SKIP_BOTS:
            continue
        for f in sorted(kdir.glob("20*.md")):
            text = f.read_text(errors="ignore")
            date = f.stem[:10]
            title = strip_md(text.split("\n", 1)[0].lstrip("# ")) or f.stem
            parts = re.split(r"\n(?=## )", "\n" + text)
            for i, part in enumerate(parts):
                part = part.strip()
                if not part.startswith("## "):
                    continue
                head, _, body = part.partition("\n")
                sec = strip_md(head.lstrip("# "))
                if re.search(r"bronnen|eindcontrole|legenda|leeswijzer", sec.lower()) or len(body) < 200:
                    continue
                s, cats = score(part)
                if key == "sligro":
                    cats = ["Sligro"] + [c for c in cats if c != "Sligro"]
                elif not (s >= THRESHOLD and set(cats) - GENERIC_ONLY):
                    continue
                out.append({
                    "id": f"{key}/{f.stem}#{i}", "bot": key, "botName": names.get(key, key),
                    "date": date, "report": title, "title": sec, "categories": cats, "score": s,
                    "why": "Relevant voor Sligro: " + ", ".join(WHY[c] for c in cats[:3]) + ".",
                    "facts": key_facts(body), "sources": links(body)[:5], "chars": len(body),
                    "file": f"updates/{key}/{f.name}",
                })
    return out

def episodes():
    p = APP / "episodes.json"
    return json.loads(p.read_text()) if p.exists() else {"episodes": []}

def cmd_scan(a):
    items = parse_reports()
    p = APP / "data" / "items.json"
    old = {}
    if p.exists():
        for it in json.loads(p.read_text()).get("items", []):
            old[it["id"]] = it.get("firstSeen")
    today = dt.date.today().isoformat()
    for it in items:
        it["firstSeen"] = old.get(it["id"]) or today
    items.sort(key=lambda x: (x["date"], x["score"]), reverse=True)
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps({"generated": dt.datetime.now().astimezone().isoformat(timespec="minutes"),
                             "count": len(items), "reports": len({i["file"] for i in items}), "items": items},
                            ensure_ascii=False, indent=1))
    eps = episodes()["episodes"]
    last = max((e["date"] for e in eps), default="0000-00-00")
    covered = {i for e in eps for i in e.get("items", [])}
    if a.since:
        new = [it for it in items if it["date"] >= a.since]
    else:
        new = [it for it in items if it["id"] not in covered and (it["date"] > last or it["firstSeen"] > last)]
    md = [f"# Nieuw sinds laatste aflevering ({last})", "",
          f"{len(new)} secties. Lees het bronbestand (pad per item, relatief aan de repo) voor de volledige tekst.", ""]
    for it in new:
        md += [f"## {it['botName']} · {it['date']} · {it['title']}",
               f"id: {it['id']}  ·  bestand: {it['file']}  ·  score {it['score']}", f"_{it['why']}_", ""]
        md += [f"- {x}" for x in it["facts"]] + [""]
    (APP / "data" / "nieuw.md").write_text("\n".join(md))
    write_overview(items)
    print(f"{len(items)} relevante secties in {len({i['file'] for i in items})} rapporten; {len(new)} nieuw sinds {last}.")
    print(f"Lees: {APP / 'data' / 'nieuw.md'}")

def write_overview(items):
    md = ["# Sligro-kennisbank", "", "Automatisch verzameld uit App Onderzoek: alle secties die relevant zijn voor Sligro, per hoofdonderwerp.", ""]
    by = {}
    for it in items:
        by.setdefault(it["categories"][0], []).append(it)
    for c in CATS:
        if c not in by:
            continue
        md += [f"## {c}", ""]
        for it in by[c]:
            md += [f"### {it['title']} ({it['botName']}, {it['date']})", it["why"], ""]
            md += [f"- {x}" for x in it["facts"]] + [""]
    (APP / "data" / "kennisbank.md").write_text("\n".join(md))

def parse_script(path):
    lines = []
    for raw in Path(path).read_text().split("\n"):
        raw = raw.strip()
        if not raw or raw.startswith("#"):
            continue
        m = re.match(r"^([A-Z]+):\s*(.+)$", raw)
        if m and m.group(1) in VOICES:
            lines.append((m.group(1), m.group(2)))
        elif lines:
            lines[-1] = (lines[-1][0], lines[-1][1] + " " + raw)
        else:
            lines.append(("FENNA", raw))
    return lines

def tts_edge(text, voice, out, rate):
    err = ""
    for attempt in range(8):
        r = subprocess.run([EDGE_TTS, "--voice", VOICES[voice], f"--rate={rate}", "--text", text, "--write-media", str(out)],
                           capture_output=True, text=True)
        if r.returncode == 0 and out.exists() and out.stat().st_size > 1000:
            return
        err = r.stderr[-400:]
        time.sleep(3 + attempt * 5)
    raise RuntimeError(f"edge-tts faalde: {err}")

def tts_openai(text, voice, out, rate):
    import urllib.request
    body = json.dumps({"model": "gpt-4o-mini-tts", "voice": OPENAI_VOICES.get(voice, "nova"), "input": text,
                       "instructions": "Spreek vloeiend, natuurlijk Nederlands (Nederland), als een nieuwslezer in een podcast.",
                       "response_format": "mp3"}).encode()
    req = urllib.request.Request("https://api.openai.com/v1/audio/speech", data=body,
                                 headers={"Authorization": "Bearer " + os.environ["OPENAI_API_KEY"], "Content-Type": "application/json"})
    out.write_bytes(urllib.request.urlopen(req, timeout=300).read())

def duration(path):
    r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
                       capture_output=True, text=True)
    return float(r.stdout.strip())

def cmd_build(a):
    date = a.date
    lines = parse_script(a.script)
    words = sum(len(t.split()) for _, t in lines)
    print(f"{len(lines)} beurten, {words} woorden")
    epdir = APP / "episodes"
    epdir.mkdir(exist_ok=True)
    tmp = Path(tempfile.mkdtemp(prefix="sligro-tts-"))
    cache = Path(os.environ.get("SLIGRO_TTS_CACHE", "/workspace/sligro-podcast/tts-cache"))
    cache.mkdir(parents=True, exist_ok=True)
    fn = tts_openai if a.tts == "openai" else tts_edge
    segs = []
    import hashlib
    for n, (voice, text) in enumerate(lines):
        h = hashlib.sha1(f"{a.tts}|{voice}|{a.rate}|{text}".encode()).hexdigest()[:16]
        seg = cache / f"{h}.mp3"          # hergebruik: een herstart na een TTS-storing gaat verder waar hij was
        if not (seg.exists() and seg.stat().st_size > 1000):
            fn(text, voice, seg, a.rate)
            time.sleep(0.5)
        segs.append(seg)
        print(f"  segment {n + 1}/{len(lines)} {voice}", flush=True)
    sil = tmp / "sil.mp3"
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "lavfi", "-i", "anullsrc=r=24000:cl=mono", "-t", "0.3",
                    "-c:a", "libmp3lame", "-b:a", "64k", str(sil)], check=True)
    lst = tmp / "list.txt"
    with lst.open("w") as fh:
        for s in segs:
            fh.write(f"file '{s}'\nfile '{sil}'\n")
    out = epdir / f"{date}.mp3"
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", str(lst),
                    "-ar", "24000", "-ac", "1", "-c:a", "libmp3lame", "-b:a", "64k",
                    "-metadata", f"title={a.title}", "-metadata", "artist=Daily Sligro Podcast",
                    "-metadata", "album=Daily Sligro Podcast", str(out)], check=True)
    shutil.rmtree(tmp, ignore_errors=True)
    secs = duration(out)
    if Path(a.script).resolve() != (epdir / f"{date}.txt").resolve():
        shutil.copy(a.script, epdir / f"{date}.txt")
    notes = None
    if a.notes:
        notes = f"episodes/{date}.notes.md"
        if Path(a.notes).resolve() != (APP / notes).resolve():
            shutil.copy(a.notes, APP / notes)
    data = episodes()
    data["episodes"] = [e for e in data["episodes"] if e["date"] != date]
    data["episodes"].append({
        "date": date, "title": a.title, "summary": a.summary or "",
        "audio": f"episodes/{date}.mp3", "script": f"episodes/{date}.txt", "notes": notes,
        "seconds": round(secs, 1), "bytes": out.stat().st_size, "words": words,
        "tts": "edge-tts (nl-NL Fenna + Maarten)" if a.tts == "edge" else "OpenAI gpt-4o-mini-tts",
        "items": [i for i in (a.items or "").split(",") if i],
        "published": dt.datetime.now().astimezone().isoformat(timespec="seconds"),
    })
    data["episodes"].sort(key=lambda e: e["date"], reverse=True)
    (APP / "episodes.json").write_text(json.dumps(data, ensure_ascii=False, indent=1))
    write_feed(data)
    m, s = divmod(int(round(secs)), 60)
    print(f"MP3: {out} · {m}:{s:02d} (op 1,2x: {secs / 1.2 / 60:.1f} min) · {out.stat().st_size / 1e6:.1f} MB")
    if secs > MAX_SECONDS:
        print(f"LET OP: langer dan 12:00 ({m}:{s:02d}). Kort het script in en draai build opnieuw.", file=sys.stderr)
        sys.exit(3)

def write_feed(data=None):
    data = data or episodes()
    items = []
    for e in data["episodes"]:
        pub = email.utils.format_datetime(dt.datetime.fromisoformat(e["published"]))
        m, s = divmod(int(round(e["seconds"])), 60)
        desc = html.escape(e.get("summary") or e["title"])
        items.append(f"""  <item>
   <title>{html.escape(e['title'])}</title>
   <description>{desc}</description>
   <itunes:summary>{desc}</itunes:summary>
   <link>{BASE_URL}#ep-{e['date']}</link>
   <guid isPermaLink="false">sligro-podcast-{e['date']}</guid>
   <pubDate>{pub}</pubDate>
   <enclosure url="{BASE_URL}{e['audio']}" length="{e['bytes']}" type="audio/mpeg"/>
   <itunes:duration>{m}:{s:02d}</itunes:duration>
   <itunes:episodeType>full</itunes:episodeType>
   <itunes:explicit>false</itunes:explicit>
  </item>""")
    now = email.utils.format_datetime(dt.datetime.now().astimezone())
    body = "\n".join(items)
    feed = f"""<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd" xmlns:atom="http://www.w3.org/2005/Atom">
 <channel>
  <title>Daily Sligro Podcast</title>
  <link>{BASE_URL}</link>
  <atom:link href="{BASE_URL}feed.xml" rel="self" type="application/rss+xml"/>
  <language>nl-nl</language>
  <description>Dagelijkse briefing voor Mike over Sligro: markt, horeca in Nederland en België, concurrenten, technologie, Lab Digital en TCS-kansen. Gemaakt uit App Onderzoek.</description>
  <itunes:summary>Dagelijkse briefing over Sligro, gemaakt uit App Onderzoek.</itunes:summary>
  <itunes:author>Daily Sligro Podcast</itunes:author>
  <itunes:owner><itunes:name>Mike</itunes:name></itunes:owner>
  <itunes:image href="{BASE_URL}icons/cover-1400.png"/>
  <image><url>{BASE_URL}icons/cover-1400.png</url><title>Daily Sligro Podcast</title><link>{BASE_URL}</link></image>
  <itunes:category text="Business"><itunes:category text="Management"/></itunes:category>
  <itunes:explicit>false</itunes:explicit>
  <itunes:type>episodic</itunes:type>
  <itunes:block>Yes</itunes:block>
  <lastBuildDate>{now}</lastBuildDate>
{body}
 </channel>
</rss>
"""
    (APP / "feed.xml").write_text(feed)

def cmd_publish(a):
    def git(*args):
        return subprocess.run(["git", "-C", str(REPO), *args], check=True, capture_output=True, text=True).stdout
    git("add", "sligro")
    if subprocess.run(["git", "-C", str(REPO), "diff", "--cached", "--quiet", "--", "sligro"]).returncode == 0:
        print("Geen wijzigingen in sligro/")
        return
    git("commit", "-q", "-m", a.message or f"Sligro podcast {dt.date.today().isoformat()}", "--", "sligro")
    r = None
    for attempt in range(4):
        subprocess.run(["git", "-C", str(REPO), "pull", "-q", "--rebase", "--autostash", "origin", "main"], capture_output=True, text=True)
        r = subprocess.run(["git", "-C", str(REPO), "push", "-q", "origin", "main"], capture_output=True, text=True)
        if r.returncode == 0:
            break
        time.sleep(5)
    else:
        sys.exit("push mislukt: " + r.stderr)
    print("Gepubliceerd:", git("log", "-1", "--oneline").strip())

def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("scan")
    s.add_argument("--since", help="YYYY-MM-DD: alles vanaf deze rapportdatum als nieuw tonen")
    b = sub.add_parser("build")
    b.add_argument("--date", default=dt.date.today().isoformat())
    b.add_argument("--script", required=True)
    b.add_argument("--title", required=True)
    b.add_argument("--summary")
    b.add_argument("--notes", help="markdown shownotes (optioneel)")
    b.add_argument("--items", help="komma-gescheiden item-id's die in deze aflevering zitten")
    b.add_argument("--tts", choices=["edge", "openai"], default="edge")
    b.add_argument("--rate", default="+0%")
    p = sub.add_parser("publish")
    p.add_argument("-m", "--message")
    sub.add_parser("feed")
    a = ap.parse_args()
    {"scan": cmd_scan, "build": cmd_build, "publish": cmd_publish, "feed": lambda a: write_feed()}[a.cmd](a)

if __name__ == "__main__":
    main()
