#!/usr/bin/env python3
"""Knipselmap-worker voor de Mac Mini.

Leest de wachtrij van de API, bewaart media op de SSD, stuurt een thumbnail
en de tekst terug. Draait als lang proces (launchd houdt hem aan).
"""
import base64
import json
import os
import signal
import sys
import threading
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse, parse_qs

import ai
import preserve

STOP = False


def load_env(path):
    if not path or not os.path.isfile(path):
        return
    for line in open(path, encoding="utf-8"):
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        if value.startswith("$HOME"):
            value = str(Path.home()) + value[5:]
        os.environ.setdefault(key, value)


def log(msg):
    print(time.strftime("%Y-%m-%d %H:%M:%S"), msg, flush=True)


def api_base():
    return os.environ.get("KNIPSELMAP_API", "").rstrip("/")


def token():
    return os.environ.get("KNIPSELMAP_TOKEN", "").strip()


def media_root():
    raw = os.environ.get("KNIPSELMAP_MEDIA_ROOT", "").strip()
    if raw:
        return Path(os.path.expanduser(raw))
    return Path.home() / "Knipselmap" / "media"


def request(method, path, body=None, timeout=60):
    if not api_base() or len(token()) < 16:
        raise RuntimeError("KNIPSELMAP_API of KNIPSELMAP_TOKEN ontbreekt in .env")
    data = None if body is None else json.dumps(body).encode("utf-8")
    req = urllib.request.Request(api_base() + path, data=data, method=method)
    req.add_header("X-Knipselmap-Key", token())
    if body is not None:
        req.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as res:
            raw = res.read().decode("utf-8")
            return json.loads(raw) if raw else {}
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", "replace")[:300]
        raise RuntimeError("API %s %s: %s" % (exc.code, path, detail)) from exc


def upload_jpeg(item_id, kind, path: Path):
    if path.stat().st_size > 3_000_000:
        log("afbeelding te groot voor de API, blijft alleen op de SSD: " + path.name)
        return False
    payload = {
        "kind": kind,
        "contentType": "image/jpeg",
        "dataBase64": base64.b64encode(path.read_bytes()).decode("ascii"),
    }
    request("POST", "/api/items/%s/media" % item_id, payload, timeout=60)
    return True


def instagram_note(platform):
    if platform in ("instagram", "facebook"):
        return ("Instagram/Facebook blokkeert downloads vaak. Zonder cookies.txt "
                "(KNIPSELMAP_COOKIES) lukt meestal geen video. Een titel via OpenGraph lukt soms ook niet.")
    return ""


def process(item):
    item_id = item["id"]
    url = item.get("url") or ""
    platform = item.get("platform") or ""
    dest = media_root() / item_id
    dest.mkdir(parents=True, exist_ok=True)
    warnings = []
    hard = []

    err = preserve.download(url, dest)
    info = preserve.info_from_disk(dest)
    if not info:
        info, meta_err = preserve.dump_info(url)
        if meta_err and err:
            hard.append(meta_err)
    fields = preserve.fields_from_info(info)
    og = {}
    if not fields.get("title"):
        og = preserve.oembed(url, platform) or preserve.opengraph(url)
        for key in ("title", "author", "text"):
            if og.get(key) and not fields.get(key):
                fields[key] = og[key]
    if err:
        note = instagram_note(platform)
        warnings.append(note or ("Download niet gelukt: " + err))

    thumb = preserve.make_thumb(dest, og.get("image", "") if og else "")
    uploaded_thumb = False
    if thumb:
        try:
            uploaded_thumb = upload_jpeg(item_id, "thumb", thumb)
        except Exception as exc:
            warnings.append("Thumbnail niet naar de server: " + type(exc).__name__)
    uploaded_image = False
    images = []
    if dest.exists():
        images = [p for p in dest.iterdir() if p.is_file() and p.suffix.lower() in preserve.IMAGE_EXT and p.name not in ("thumb.jpg", "phone.jpg") and p.stat().st_size <= 3_000_000]
        images.sort(key=lambda p: p.stat().st_size)
    if images:
        jpeg = dest / "phone.jpg"
        if preserve.to_jpeg(images[0], jpeg, max_side=1600):
            try:
                uploaded_image = upload_jpeg(item_id, "image", jpeg)
            except Exception as exc:
                warnings.append("Foto niet naar de server: " + type(exc).__name__)

    transcript, transcript_note = preserve.transcribe(dest)
    if transcript_note:
        warnings.append(transcript_note)

    bundle = "\n".join([
        fields.get("title") or "",
        fields.get("author") or "",
        item.get("note") or "",
        fields.get("text") or "",
        transcript or "",
    ])
    suggestion = ai.suggest(bundle)
    body = {
        "fromWorker": True,
        "title": fields.get("title") or "",
        "author": fields.get("author") or "",
        "text": fields.get("text") or "",
        "transcript": transcript or "",
        "publishedAt": fields.get("publishedAt") or "",
        "mediaFiles": preserve.list_media(dest),
        "localDir": str(dest),
        "warnings": [w for w in warnings if w],
    }
    if uploaded_thumb:
        body["thumbPath"] = "thumb"
    if uploaded_image:
        body["imagePath"] = "image"
    if suggestion and suggestion.get("warning"):
        body["warnings"].append(suggestion["warning"])
    elif suggestion:
        if suggestion.get("suggestion"):
            body["suggestion"] = suggestion["suggestion"]
        if suggestion.get("summary"):
            body["summary"] = suggestion["summary"]
        if suggestion.get("recipe"):
            body["recipe"] = suggestion["recipe"]
        if suggestion.get("claims"):
            body["claims"] = suggestion["claims"]
        if suggestion.get("tags"):
            body["tags"] = suggestion["tags"]

    useful = body["title"] or body["text"] or body["transcript"] or thumb
    if useful:
        body["status"] = "ready"
    else:
        body["status"] = "failed"
        body["error"] = (warnings[0] if warnings else "Niets kunnen bewaren van deze link.")
    request("PATCH", "/api/items/" + item_id, body, timeout=60)
    log("%s → %s" % (item_id, body["status"]))


def loop():
    pause = 20
    try:
        pause = max(5, int(os.environ.get("KNIPSELMAP_POLL_SECONDS", "20")))
    except ValueError:
        pause = 20
    log("worker gestart, map %s, elke %ss" % (media_root(), pause))
    while not STOP:
        try:
            data = request("GET", "/api/queue?limit=1", timeout=40)
            items = data.get("items") or []
            if not items:
                time.sleep(pause)
                continue
            for item in items:
                if STOP:
                    break
                try:
                    process(item)
                except Exception as exc:
                    log("fout bij %s: %s" % (item.get("id"), exc))
                    try:
                        request("PATCH", "/api/items/" + item["id"], {
                            "fromWorker": True,
                            "status": "failed",
                            "error": "Worker-fout: " + str(exc)[:400],
                        })
                    except Exception as inner:
                        log("status terugzetten mislukt: " + str(inner))
        except Exception as exc:
            log("wachtrij niet bereikbaar: " + str(exc))
            time.sleep(pause)


class MediaHandler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        return

    def do_GET(self):
        parsed = urlparse(self.path)
        if not parsed.path.startswith("/media/"):
            self.send_error(404)
            return
        key = (parse_qs(parsed.query).get("k") or [""])[0]
        if not key or key != token():
            self.send_error(401)
            return
        parts = [unquote(p) for p in parsed.path.split("/") if p]
        # media / <id> / <bestand>
        if len(parts) != 3 or parts[0] != "media":
            self.send_error(404)
            return
        item_id, name = parts[1], parts[2]
        if not re_id(item_id) or not re_name(name):
            self.send_error(404)
            return
        root = media_root().resolve()
        file = (root / item_id / name).resolve()
        if root not in file.parents or not file.is_file():
            self.send_error(404)
            return
        ctype = "application/octet-stream"
        if file.suffix.lower() in (".mp4", ".m4v"):
            ctype = "video/mp4"
        elif file.suffix.lower() == ".webm":
            ctype = "video/webm"
        elif file.suffix.lower() in (".jpg", ".jpeg"):
            ctype = "image/jpeg"
        size = file.stat().st_size
        start, end = 0, size - 1 if size else 0
        status = 200
        range_header = self.headers.get("Range") or ""
        if range_header.startswith("bytes=") and size:
            spec = range_header.split("=", 1)[1].split(",")[0].strip()
            left, _, right = spec.partition("-")
            try:
                if left:
                    start = int(left)
                if right:
                    end = int(right)
                if start >= size:
                    self.send_error(416)
                    return
                end = min(end, size - 1)
                status = 206
            except ValueError:
                start, end, status = 0, size - 1, 200
        length = max(0, end - start + 1) if size else 0
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Length", str(length))
        if status == 206:
            self.send_header("Content-Range", "bytes %s-%s/%s" % (start, end, size))
        self.send_header("Cache-Control", "private, max-age=3600")
        self.end_headers()
        if self.command == "HEAD":
            return
        with open(file, "rb") as handle:
            handle.seek(start)
            remaining = length
            while remaining > 0:
                chunk = handle.read(min(65536, remaining))
                if not chunk:
                    break
                try:
                    self.wfile.write(chunk)
                except (BrokenPipeError, ConnectionResetError):
                    break
                remaining -= len(chunk)

    def do_HEAD(self):
        self.do_GET()


def re_id(value):
    return bool(value) and all(c.isalnum() or c == "-" for c in value) and 8 <= len(value) <= 80


def re_name(value):
    return bool(value) and "/" not in value and "\\" not in value and ".." not in value and len(value) <= 180


def serve_media():
    raw = os.environ.get("KNIPSELMAP_MEDIA_PORT", "8787").strip()
    if not raw:
        log("mediaserver uit")
        return
    try:
        port = int(raw)
    except ValueError:
        log("KNIPSELMAP_MEDIA_PORT is geen getal, mediaserver uit")
        return
    bind = os.environ.get("KNIPSELMAP_MEDIA_BIND", "127.0.0.1").strip() or "127.0.0.1"
    try:
        httpd = ThreadingHTTPServer((bind, port), MediaHandler)
    except OSError as exc:
        log("mediaserver start niet: %s" % exc)
        return
    log("mediaserver op http://%s:%s (alleen met de sleutel)" % (bind, port))
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()


def main():
    env_path = os.environ.get("KNIPSELMAP_ENV") or str(Path.home() / "Knipselmap" / ".env")
    here = Path(__file__).resolve().parent / ".env"
    load_env(str(here))
    load_env(env_path)
    signal.signal(signal.SIGTERM, lambda *_: stop())
    signal.signal(signal.SIGINT, lambda *_: stop())
    media_root().mkdir(parents=True, exist_ok=True)
    serve_media()
    loop()


def stop():
    global STOP
    STOP = True
    log("stop gevraagd")


if __name__ == "__main__":
    try:
        main()
    except RuntimeError as exc:
        log(str(exc))
        sys.exit(1)
