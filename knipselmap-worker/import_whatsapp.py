#!/usr/bin/env python3
"""Leest een WhatsApp-export (.txt of .zip) en zet de links in de Knipselmap-wachtrij.

Voorbeeld:
  python3 import_whatsapp.py ~/Downloads/WhatsApp-chat.zip --dry-run
  python3 import_whatsapp.py ~/Downloads/_chat.txt
"""
import argparse
import json
import os
import re
import sys
import zipfile
from pathlib import Path

import worker

RE_BRACKET = re.compile(
    r"^\[(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4}),?\s*(\d{1,2})[.:](\d{2})(?:[.:](\d{2}))?\s*([AaPp][Mm])?\]\s*([^:]+):\s?(.*)$"
)
RE_DASH = re.compile(
    r"^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4}),?\s*(\d{1,2})[.:](\d{2})(?:[.:](\d{2}))?\s*([AaPp][Mm])?\s+[-–]\s+([^:]+):\s?(.*)$"
)
RE_URL = re.compile(r"https?://[^\s<>\"'`]+", re.I)


def pad(n):
    return str(n).zfill(2)


def stamp(day, month, year, hour, minute, sec, ampm):
    day, month, year = int(day), int(month), int(year)
    hour, minute = int(hour), int(minute)
    sec = int(sec) if sec else 0
    if year < 100:
        year += 1900 if year >= 70 else 2000
    if ampm:
        ap = ampm.lower()
        if ap == "pm" and hour < 12:
            hour += 12
        if ap == "am" and hour == 12:
            hour = 0
    if not (1 <= month <= 12 and 1 <= day <= 31 and hour <= 23 and minute <= 59 and sec <= 59):
        return ""
    return "%s-%s-%sT%s:%s:%s" % (year, pad(month), pad(day), pad(hour), pad(minute), pad(sec))


def header(line):
    s = re.sub(r"^[\u200e\u200f\u202a-\u202e\ufeff]+", "", line or "")
    m = RE_BRACKET.match(s) or RE_DASH.match(s)
    if not m:
        return None
    return {"capturedAt": stamp(*m.group(1, 2, 3, 4, 5, 6, 7)), "body": m.group(9) or ""}


def clean_note(text):
    s = RE_URL.sub(" ", text or "")
    s = re.sub(r"<\s*media weggelaten\s*>", " ", s, flags=re.I)
    s = re.sub(r"\b(afbeelding|video|audio|document|sticker|gif) weggelaten\b", " ", s, flags=re.I)
    s = re.sub(r"\s+", " ", s).strip()
    return s[:500]


def canonical(url):
    """Zelfde regels als archief/logic.js, via een klein ingebouwd pad voor de veelvoorkomende hosts.
    De API canonicaliseert nog een keer, dus dit hoeft alleen duplicaten in het bestand te vangen.
    We sturen de ruwe URL; de server ontdubbelt. Hier ontdubbelen we op een lichte normalisatie.
    """
    return re.sub(r"[\u200e\u200f\u202a-\u202e]", "", url).rstrip(").,;:!?]>\"'")


def parse_chat(text):
    messages = []
    current = None
    for line in text.replace("\ufeff", "").splitlines():
        head = header(line)
        if head:
            current = head
            messages.append(current)
        elif current is not None:
            current["body"] += "\n" + line
    rows = []
    for msg in messages:
        urls = [canonical(m.group(0)) for m in RE_URL.finditer(msg["body"].replace("\u200e", "").replace("\u200f", ""))]
        if not urls:
            continue
        note = clean_note(msg["body"])
        for url in urls:
            rows.append({"url": url, "capturedAt": msg["capturedAt"], "note": note})
    # Dedupe op ruwe URL; de server canonicaliseert en vangt de rest.
    seen = {}
    order = []
    for row in rows:
        key = row["url"]
        if key not in seen:
            seen[key] = dict(row)
            order.append(key)
            continue
        cur = seen[key]
        if row["capturedAt"] and (not cur["capturedAt"] or row["capturedAt"] < cur["capturedAt"]):
            cur["capturedAt"] = row["capturedAt"]
        if row["note"] and row["note"] not in cur["note"]:
            cur["note"] = (cur["note"] + "\n" + row["note"])[:500] if cur["note"] else row["note"]
    return [seen[k] for k in order]


def read_export(path: Path):
    if path.suffix.lower() == ".zip" or zipfile.is_zipfile(path):
        with zipfile.ZipFile(path) as zf:
            names = [n for n in zf.namelist() if n.lower().endswith("_chat.txt") or n.lower().endswith("/chat.txt") or n.lower() == "chat.txt"]
            if not names:
                raise SystemExit("Geen _chat.txt in deze zip.")
            return zf.read(names[0]).decode("utf-8", "replace")
    return path.read_text(encoding="utf-8", errors="replace")


def main():
    parser = argparse.ArgumentParser(description="WhatsApp-export naar Knipselmap")
    parser.add_argument("bestand", help="Pad naar _chat.txt of de zip van Exporteer chat")
    parser.add_argument("--dry-run", action="store_true", help="Alleen tellen, niets sturen")
    parser.add_argument("--env", default="", help="Pad naar .env (standaard ~/Knipselmap/.env)")
    args = parser.parse_args()
    path = Path(args.bestand).expanduser()
    if not path.is_file():
        raise SystemExit("Bestand niet gevonden: %s" % path)
    env = args.env or os.environ.get("KNIPSELMAP_ENV") or str(Path.home() / "Knipselmap" / ".env")
    worker.load_env(str(Path(__file__).resolve().parent / ".env"))
    worker.load_env(env)
    links = parse_chat(read_export(path))
    print("%s unieke links" % len(links))
    for row in links[:8]:
        print("- %s  %s" % (row["capturedAt"] or "?", row["url"][:120]))
    if args.dry_run or not links:
        return
    created = duplicates = invalid = 0
    for i in range(0, len(links), 40):
        chunk = links[i:i + 40]
        res = worker.request("POST", "/api/import", {"links": chunk}, timeout=60)
        created += res.get("created") or 0
        duplicates += res.get("duplicates") or 0
        invalid += res.get("invalid") or 0
        print("voortgang %s/%s" % (min(i + 40, len(links)), len(links)))
    print("nieuw: %s, bestonden al: %s, overgeslagen: %s" % (created, duplicates, invalid))


if __name__ == "__main__":
    try:
        main()
    except RuntimeError as exc:
        print(exc, file=sys.stderr)
        sys.exit(1)
