#!/usr/bin/env python3
"""WhatsApp-sync voor de MacBook.

Kopieer dit bestand naar:
  ~/Knipselmap/whatsapp-sync.py

launchd-label: com.knipselmap.whatsapp (elke 15 minuten).
Leest KNIPSELMAP_API en KNIPSELMAP_TOKEN uit ~/Knipselmap/.env.

Elke run stuurt een hartslag naar POST /api/status, ook als er 0 nieuwe
links zijn. Zet KNIPSELMAP_WHATSAPP_EXPORT op een chat-export (.txt of .zip)
als dit script ook de links moet posten. Bestaat die variabele niet, dan
stuurt het alleen de hartslag (newLinks: 0) en laat je eigen import met rust.
"""
import json
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path


def load_env(path):
    file = Path(path)
    if not file.is_file():
        return
    for line in file.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        if value.startswith("$HOME"):
            value = str(Path.home()) + value[5:]
        os.environ.setdefault(key, value)


def request(method, url, body, token, timeout=60):
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(url, data=data, method=method)
    req.add_header("X-Knipselmap-Key", token)
    req.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as res:
            raw = res.read().decode("utf-8")
            return json.loads(raw) if raw else {}
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", "replace")
        raise RuntimeError("HTTP %s %s" % (exc.code, detail[:300]))


def post_links(api, token, links):
    created = 0
    for i in range(0, len(links), 40):
        res = request("POST", api + "/api/import", {"links": links[i:i + 40]}, token)
        created += res.get("created") or 0
    return created


def heartbeat(api, token, new_links):
    request("POST", api + "/api/status", {"newLinks": new_links}, token, timeout=20)


def main():
    env = os.environ.get("KNIPSELMAP_ENV") or str(Path.home() / "Knipselmap" / ".env")
    load_env(env)
    api = os.environ.get("KNIPSELMAP_API", "").rstrip("/")
    token = os.environ.get("KNIPSELMAP_TOKEN", "")
    if not api or len(token) < 16:
        raise RuntimeError("KNIPSELMAP_API of KNIPSELMAP_TOKEN ontbreekt in " + env)
    new_links = 0
    export = os.environ.get("KNIPSELMAP_WHATSAPP_EXPORT", "")
    if len(sys.argv) > 1:
        export = sys.argv[1]
    if export:
        path = Path(export).expanduser()
        if not path.is_file():
            print("Export niet gevonden, alleen hartslag: %s" % path, file=sys.stderr)
        else:
            sys.path.insert(0, str(Path(__file__).resolve().parent))
            try:
                import import_whatsapp
            except ImportError:
                import_whatsapp = None
            if import_whatsapp is None:
                print("import_whatsapp.py niet naast dit script. Alleen hartslag.", file=sys.stderr)
            else:
                links = import_whatsapp.parse_chat(import_whatsapp.read_export(path))
                new_links = post_links(api, token, links)
                print("nieuw: %s" % new_links)
    heartbeat(api, token, new_links)
    print("hartslag verstuurd, nieuwe links: %s" % new_links)


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(exc, file=sys.stderr)
        sys.exit(1)
