#!/usr/bin/env python3
"""Haalt metadata en media op. Originelen blijven op de SSD; alleen een jpeg gaat naar de API."""
import json
import os
import re
import shutil
import subprocess
import urllib.parse
import urllib.request
from pathlib import Path

VIDEO_EXT = {".mp4", ".webm", ".mkv", ".mov", ".m4v"}
AUDIO_EXT = {".m4a", ".mp3", ".wav", ".opus", ".ogg", ".aac"}
IMAGE_EXT = {".jpg", ".jpeg", ".png", ".webp"}

OEMBED = {
    "youtube": "https://www.youtube.com/oembed?format=json&url=",
    "x": "https://publish.twitter.com/oembed?omit_script=1&url=",
    "tiktok": "https://www.tiktok.com/oembed?url=",
    "reddit": "https://www.reddit.com/oembed?url=",
}


def which(name):
    return shutil.which(name)


def run(cmd, timeout):
    return subprocess.run(cmd, check=False, capture_output=True, text=True, timeout=timeout)


def ytdlp_bin():
    return which("yt-dlp") or "yt-dlp"


def cookies_args():
    path = os.environ.get("KNIPSELMAP_COOKIES", "").strip()
    if path and os.path.isfile(os.path.expanduser(path)):
        return ["--cookies", os.path.expanduser(path)]
    return []


def max_bytes():
    try:
        mb = int(os.environ.get("KNIPSELMAP_MAX_MB", "800"))
    except ValueError:
        mb = 800
    return max(20, mb) * 1024 * 1024


def fetch_bytes(url, timeout=25, limit=4_000_000):
    req = urllib.request.Request(url, headers={"User-Agent": "Knipselmap/1.0 (persoonlijk archief)"})
    with urllib.request.urlopen(req, timeout=timeout) as res:
        data = res.read(limit + 1)
        ctype = res.headers.get("Content-Type", "")
    if len(data) > limit:
        return b"", ctype
    return data, ctype


def fetch_text(url, timeout=25, limit=1_500_000):
    data, _ = fetch_bytes(url, timeout=timeout, limit=limit)
    return data.decode("utf-8", "replace")


def strip_tags(html):
    text = re.sub(r"(?is)<script.*?>.*?</script>", " ", html or "")
    text = re.sub(r"(?is)<style.*?>.*?</style>", " ", text)
    text = re.sub(r"(?s)<[^>]+>", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def meta_content(html, key):
    patterns = [
        r'(?is)<meta[^>]+(?:property|name)=["\']%s["\'][^>]+content=["\'](.*?)["\']' % re.escape(key),
        r'(?is)<meta[^>]+content=["\'](.*?)["\'][^>]+(?:property|name)=["\']%s["\']' % re.escape(key),
    ]
    for pattern in patterns:
        match = re.search(pattern, html or "")
        if match:
            return re.sub(r"\s+", " ", match.group(1)).strip()
    return ""


def oembed(url, platform):
    base = OEMBED.get(platform)
    if not base:
        return {}
    try:
        raw = fetch_text(base + urllib.parse.quote(url, safe=""), timeout=20)
        data = json.loads(raw)
    except Exception:
        return {}
    return {
        "title": str(data.get("title") or "")[:300],
        "author": str(data.get("author_name") or "")[:200],
        "text": strip_tags(str(data.get("html") or ""))[:4000],
    }


def opengraph(url):
    try:
        html = fetch_text(url, timeout=20)
    except Exception:
        return {}
    title = meta_content(html, "og:title") or meta_content(html, "twitter:title")
    desc = meta_content(html, "og:description") or meta_content(html, "description")
    image = meta_content(html, "og:image")
    author = meta_content(html, "article:author") or meta_content(html, "og:site_name")
    if title.startswith("http"):
        title = ""
    return {"title": title[:300], "author": author[:200], "text": desc[:8000], "image": image}


def dump_info(url):
    cmd = [ytdlp_bin(), "--skip-download", "--dump-single-json", "--no-playlist", "--no-warnings", *cookies_args(), url]
    try:
        proc = run(cmd, timeout=90)
    except (subprocess.TimeoutExpired, FileNotFoundError) as exc:
        return {}, str(exc)
    if proc.returncode != 0:
        err = (proc.stderr or proc.stdout or "yt-dlp gaf geen metadata").strip().splitlines()
        return {}, err[-1][:400] if err else "yt-dlp gaf geen metadata"
    try:
        return json.loads(proc.stdout), ""
    except json.JSONDecodeError:
        return {}, "Metadata van yt-dlp was geen JSON"


def download(url, dest: Path):
    dest.mkdir(parents=True, exist_ok=True)
    cmd = [
        ytdlp_bin(), "--no-playlist", "--no-warnings", "--restrict-filenames",
        "--write-info-json", "--write-thumbnail",
        "--max-filesize", str(max_bytes()),
        "-o", str(dest / "%(id)s.%(ext)s"),
        *cookies_args(), url,
    ]
    try:
        proc = run(cmd, timeout=15 * 60)
    except subprocess.TimeoutExpired:
        return "Download duurde langer dan 15 minuten en is afgebroken."
    except FileNotFoundError:
        return "yt-dlp staat niet op deze Mac. Installeer hem in de virtuele omgeving (zie README)."
    if proc.returncode != 0:
        err = (proc.stderr or proc.stdout or "download mislukt").strip().splitlines()
        return (err[-1] if err else "download mislukt")[:400]
    return ""


def classify(path: Path):
    ext = path.suffix.lower()
    if ext in VIDEO_EXT:
        return "video"
    if ext in AUDIO_EXT:
        return "audio"
    if ext in IMAGE_EXT:
        return "image"
    return "other"


def list_media(dest: Path):
    files = []
    if not dest.exists():
        return files
    for path in sorted(dest.iterdir()):
        if not path.is_file() or path.name.endswith(".info.json") or path.name.startswith("."):
            continue
        files.append({"name": path.name, "bytes": path.stat().st_size, "kind": classify(path)})
    return files


def info_from_disk(dest: Path):
    for path in dest.glob("*.info.json"):
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            continue
    return {}


def fields_from_info(info):
    if not info:
        return {}
    description = info.get("description") or ""
    title = info.get("title") or info.get("fulltitle") or ""
    author = info.get("uploader") or info.get("channel") or info.get("creator") or ""
    published = info.get("upload_date") or ""
    if re.fullmatch(r"\d{8}", str(published)):
        published = "%s-%s-%s" % (published[0:4], published[4:6], published[6:8])
    return {
        "title": str(title)[:300],
        "author": str(author)[:200],
        "text": str(description)[:20000],
        "publishedAt": str(published)[:40],
    }


def to_jpeg(src: Path, dest: Path, max_side=960):
    try:
        from PIL import Image
    except ImportError:
        return False
    try:
        with Image.open(src) as im:
            im = im.convert("RGB")
            im.thumbnail((max_side, max_side))
            dest.parent.mkdir(parents=True, exist_ok=True)
            im.save(dest, "JPEG", quality=80, optimize=True)
        return dest.exists() and dest.stat().st_size > 0
    except Exception:
        return False


def frame_jpeg(video: Path, dest: Path):
    ffmpeg = which("ffmpeg")
    if not ffmpeg:
        return False
    try:
        proc = run([ffmpeg, "-y", "-ss", "1", "-i", str(video), "-frames:v", "1", "-vf", "scale=960:-2", str(dest)], 60)
    except subprocess.TimeoutExpired:
        return False
    return proc.returncode == 0 and dest.exists()


def make_thumb(dest: Path, image_url=""):
    thumb = dest / "thumb.jpg"
    images = [p for p in dest.iterdir() if p.is_file() and p.suffix.lower() in IMAGE_EXT and p.name != "thumb.jpg"] if dest.exists() else []
    images.sort(key=lambda p: p.stat().st_size)
    for image in images:
        if to_jpeg(image, thumb):
            return thumb
    videos = [p for p in dest.iterdir() if p.is_file() and classify(p) == "video"] if dest.exists() else []
    if videos and frame_jpeg(videos[0], thumb):
        return thumb
    if image_url and image_url.startswith("http"):
        try:
            data, _ = fetch_bytes(image_url, timeout=20, limit=3_000_000)
        except Exception:
            data = b""
        if data:
            raw = dest / "remote-image"
            raw.write_bytes(data)
            if to_jpeg(raw, thumb):
                return thumb
    return None


def transcribe(dest: Path):
    model = os.environ.get("KNIPSELMAP_WHISPER_MODEL", "small").strip()
    if not model or not which("whisper"):
        return "", "Geen transcript: het programma whisper staat niet op deze Mac (optioneel, zie README)."
    try:
        minutes = int(os.environ.get("KNIPSELMAP_WHISPER_MINUTES", "20"))
    except ValueError:
        minutes = 20
    minutes = max(1, min(minutes, 120))
    source = None
    for path in dest.iterdir():
        if path.is_file() and classify(path) in ("video", "audio") and path.name != "speech.m4a":
            source = path
            break
    if not source:
        return "", ""
    audio = dest / "speech.m4a"
    ffmpeg = which("ffmpeg")
    if ffmpeg and classify(source) == "video":
        try:
            proc = run([ffmpeg, "-y", "-i", str(source), "-t", str(minutes * 60), "-vn", "-ac", "1", "-b:a", "64k", str(audio)], 180)
            if proc.returncode == 0 and audio.exists():
                source = audio
        except subprocess.TimeoutExpired:
            pass
    try:
        proc = run([
            "whisper", str(source), "--model", model, "--output_dir", str(dest),
            "--output_format", "txt", "--verbose", "False",
        ], timeout=max(120, minutes * 60))
    except subprocess.TimeoutExpired:
        return "", "Transcriptie duurde te lang en is overgeslagen."
    if proc.returncode != 0:
        err = (proc.stderr or "whisper mislukt").strip().splitlines()
        return "", (err[-1] if err else "whisper mislukt")[:300]
    texts = sorted(dest.glob("*.txt"))
    if not texts:
        return "", "Whisper maakte geen tekstbestand."
    cap = ("Transcriptie gaat over de eerste %s minuten." % minutes) if minutes < 120 else ""
    return texts[0].read_text(encoding="utf-8", errors="replace")[:100000], cap
