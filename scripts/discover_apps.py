#!/usr/bin/env python3
"""Bouw apps/apps.json: elke app-map plus apps/extra-apps.json.

Een map telt als app als ze index.html heeft én een manifest
(manifest.webmanifest, manifest.json of site.webmanifest).
De map apps/ is het overzicht zelf en wordt overgeslagen.
De repo-root (de lege startpagina) is geen tegel en komt niet terug.
Mappen die op '.' beginnen, en updates/, tests/, node_modules/ ook.

Draai vanuit de repo-root of waar dan ook:
    python3 scripts/discover_apps.py
    python3 scripts/discover_apps.py --check
"""
from __future__ import annotations

import json
import os
import re
import subprocess
import sys
import unicodedata
from datetime import date
from html import unescape
from pathlib import Path
from urllib.parse import urlparse

PAGES_BASE = os.environ.get(
    "PAGES_BASE", "https://michaelhofsteenge-art.github.io/mijn-bots"
).rstrip("/")
OWN_HOST = urlparse(PAGES_BASE).netloc.lower()
LAUNCHER_DIR = "apps"
# Top-level mappen die geen app zijn: het overzicht zelf, tests, scripts
# en gedeelde spullen (iconen, update-teksten).
CATALOG_SKIP = {
    "apps",
    "tests",
    "scripts",
    "updates",
    "icons",
    "node_modules",
    "__pycache__",
    ".github",
    ".venv",
}
SKIP_DIRS = {
    "updates",
    "tests",
    "node_modules",
    "__pycache__",
    ".venv",
    ".git",
    ".github",
}
MANIFEST_NAMES = ("manifest.webmanifest", "manifest.json", "site.webmanifest")
SCAN_EXT = {".md", ".html", ".htm", ".js", ".json", ".yml", ".yaml", ".txt", ".css", ".py", ".sh"}
SKIP_SCAN_NAMES = {"data.json", "apps.json", "catalog.json", "extra-apps.json", "catalog-extra.json", "bots.json", "reminders.json"}
PLACEHOLDER_HOSTS = {
    "jouw-app.vercel.app",
    "example.vercel.app",
    "example.github.io",
    "example.com",
}
CATEGORY_RULES = (
    ("Crypto", ("crypto", "blockchain", "bitcoin")),
    ("Onderzoek", ("onderzoek", "research")),
    ("Werk", ("actie", "aktie", "mail", "herinner", "vacature")),
    ("Persoonlijk", ("energie", "stroomprijs", "persoonlijk")),
    ("Bots", ("bot", "grok")),
)
CATEGORY_ORDER = ["Werk", "Onderzoek", "Bots", "Crypto", "Persoonlijk", "Websites", "Overig"]
EMOJI_BY_CATEGORY = {
    "Crypto": "🪙",
    "Onderzoek": "🔬",
    "Werk": "✅",
    "Persoonlijk": "🏠",
    "Websites": "🌐",
    "Bots": "🤖",
    "Overig": "✨",
}
PALETTE = (
    "#E0457B",
    "#7C5CE0",
    "#2F80ED",
    "#F2994A",
    "#0F766E",
    "#C2410C",
    "#1E40AF",
    "#0FA3A3",
    "#4F46E5",
    "#DB2777",
)
URL_RE = re.compile(
    r"https?://[A-Za-z0-9._-]+\.(?:vercel\.app|github\.io)(?:/[^\s\"'<>)\\]*)?",
    re.IGNORECASE,
)
FENCE_RE = re.compile(r"```.*?```", re.DOTALL)
APP_KEYS = (
    "id",
    "name",
    "description",
    "category",
    "emoji",
    "icon",
    "href",
    "url",
    "color",
    "colorEnd",
    "addedAt",
    "source",
    "order",
)


def repo_root() -> Path:
    return Path(__file__).resolve().parents[1]


def hex_rgb(value: str) -> tuple[int, int, int]:
    raw = value.lstrip("#")
    return int(raw[0:2], 16), int(raw[2:4], 16), int(raw[4:6], 16)


def luminance(value: str) -> float:
    def channel(c: int) -> float:
        s = c / 255
        return s / 12.92 if s <= 0.04045 else ((s + 0.055) / 1.055) ** 2.4

    r, g, b = (channel(c) for c in hex_rgb(value))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def usable_color(value) -> str | None:
    if not isinstance(value, str):
        return None
    match = re.fullmatch(r"#([0-9a-fA-F]{6})", value.strip())
    if not match:
        return None
    color = "#" + match.group(1).upper()
    lum = luminance(color)
    if lum < 0.015 or lum > 0.92:
        return None
    return color


def mix_black(color: str, amount: float) -> str:
    r, g, b = hex_rgb(color)
    keep = 1 - amount
    return "#{:02X}{:02X}{:02X}".format(int(r * keep), int(g * keep), int(b * keep))


def palette_color(key: str) -> str:
    n = sum(ord(ch) for ch in key)
    return PALETTE[n % len(PALETTE)]


def slug(text: str) -> str:
    norm = unicodedata.normalize("NFKD", text)
    ascii_text = "".join(ch for ch in norm if not unicodedata.combining(ch))
    out = re.sub(r"[^a-zA-Z0-9]+", "-", ascii_text).strip("-").lower()
    return out or "app"


def read_json(path: Path):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None


def load_manifest(directory: Path) -> dict:
    for name in MANIFEST_NAMES:
        path = directory / name
        if path.is_file():
            data = read_json(path)
            if isinstance(data, dict):
                return data
    return {}


def load_launcher_meta(directory: Path) -> dict:
    data = read_json(directory / "launcher.json")
    return data if isinstance(data, dict) else {}


def html_of(directory: Path) -> str:
    path = directory / "index.html"
    try:
        return path.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return ""


def html_title(html: str) -> str:
    match = re.search(r"<title[^>]*>(.*?)</title>", html, re.IGNORECASE | re.DOTALL)
    return unescape(re.sub(r"\s+", " ", match.group(1))).strip() if match else ""


def html_description(html: str) -> str:
    patterns = (
        r'<meta\s+[^>]*name=["\']description["\'][^>]*content=["\']([^"\']*)["\']',
        r'<meta\s+[^>]*content=["\']([^"\']*)["\'][^>]*name=["\']description["\']',
    )
    for pattern in patterns:
        match = re.search(pattern, html, re.IGNORECASE)
        if match:
            return unescape(re.sub(r"\s+", " ", match.group(1))).strip()
    return ""


def category_for(path: str, name: str, description: str, explicit) -> str:
    if isinstance(explicit, str) and explicit.strip():
        return explicit.strip()
    primary = f"{path} {name}".casefold()
    full = f"{primary} {description}".casefold()
    for label, words in CATEGORY_RULES:
        if any(word in primary for word in words):
            return label
    for label, words in CATEGORY_RULES:
        if any(word in full for word in words):
            return label
    return "Overig"


def emoji_for(path: str, name: str, category: str, explicit) -> str:
    if isinstance(explicit, str) and explicit.strip():
        return explicit.strip()
    blob = f"{path} {name}".casefold()
    if "energie" in blob or "stroom" in blob:
        return "⚡"
    return EMOJI_BY_CATEGORY.get(category, "✨")


def pick_icon_src(manifest: dict, html: str) -> str:
    icons = manifest.get("icons") if isinstance(manifest.get("icons"), list) else []
    fallback = ""
    for icon in icons:
        if not isinstance(icon, dict):
            continue
        src = str(icon.get("src") or "").strip()
        if not src or src.startswith("data:"):
            continue
        purpose = str(icon.get("purpose") or "any")
        purposes = purpose.replace(",", " ").split()
        sizes = str(icon.get("sizes") or "")
        maskable_only = "maskable" in purposes and "any" not in purposes
        if maskable_only:
            fallback = fallback or src
            continue
        if "192" in sizes or "180" in sizes or "512" in sizes:
            return src
        fallback = fallback or src
    if fallback:
        return fallback
    match = re.search(
        r'rel=["\'](?:apple-touch-icon|icon)["\'][^>]*href=["\']([^"\']+)["\']',
        html,
        re.IGNORECASE,
    )
    if not match:
        match = re.search(
            r'href=["\']([^"\']+)["\'][^>]*rel=["\'](?:apple-touch-icon|icon)["\']',
            html,
            re.IGNORECASE,
        )
    return match.group(1).strip() if match else ""


def resolve_icon(directory: Path, root: Path, src: str) -> str:
    if not src:
        return ""
    if src.startswith(("http://", "https://", "data:")):
        return src
    target = (directory / src).resolve()
    try:
        rel = target.relative_to(root.resolve())
    except ValueError:
        return ""
    return "../" + rel.as_posix()


def git_added(root: Path, rel: str) -> str | None:
    try:
        proc = subprocess.run(
            ["git", "-C", str(root), "log", "--follow", "--diff-filter=A", "--format=%aI", "--", rel],
            capture_output=True,
            text=True,
            timeout=20,
            check=False,
        )
    except (OSError, subprocess.TimeoutExpired):
        return None
    lines = [line.strip() for line in proc.stdout.splitlines() if line.strip()]
    if not lines:
        return None
    return lines[-1][:10]


def is_app_dir(directory: Path) -> bool:
    if not (directory / "index.html").is_file():
        return False
    return any((directory / name).is_file() for name in MANIFEST_NAMES)


def iter_app_dirs(root: Path):
    found = []
    for dirpath, dirnames, _filenames in os.walk(root):
        current = Path(dirpath)
        dirnames[:] = sorted(
            d for d in dirnames if not d.startswith(".") and d not in SKIP_DIRS and d != LAUNCHER_DIR
        )
        rel = current.relative_to(root)
        if rel.parts and (rel.parts[0] in SKIP_DIRS or rel.parts[0] == LAUNCHER_DIR):
            continue
        if is_app_dir(current):
            found.append(current)
    return found


def app_id_for(rel: Path) -> str:
    if rel == Path("."):
        return "mijn-bots"
    return rel.as_posix().replace("/", "--")


def href_for(rel: Path) -> str:
    if rel == Path("."):
        return "../"
    return "../" + rel.as_posix().rstrip("/") + "/"


def url_for(rel: Path) -> str:
    if rel == Path("."):
        return PAGES_BASE + "/"
    return PAGES_BASE + "/" + rel.as_posix().rstrip("/") + "/"


def clean_text(value, limit: int = 220) -> str:
    text = unescape(re.sub(r"\s+", " ", str(value or ""))).strip()
    if len(text) > limit:
        text = text[: limit - 1].rstrip() + "…"
    return text


def previous_dates(root: Path) -> dict[str, str]:
    data = read_json(root / LAUNCHER_DIR / "apps.json")
    dates = {}
    if isinstance(data, dict):
        for app in data.get("apps") or []:
            if isinstance(app, dict) and app.get("id") and _is_date(app.get("addedAt")):
                dates[str(app["id"])] = str(app["addedAt"])
    return dates


def _is_date(value) -> bool:
    return isinstance(value, str) and bool(re.fullmatch(r"\d{4}-\d{2}-\d{2}", value))


def make_record(
    *,
    app_id: str,
    name: str,
    description: str,
    category: str,
    emoji: str,
    icon: str,
    href: str,
    url: str,
    color: str,
    added_at: str,
    source: str,
    order: int,
    hint: str = "",
    open_external: bool = False,
) -> dict:
    color = usable_color(color) or palette_color(app_id)
    record = {
        "id": app_id,
        "name": name,
        "description": description,
        "category": category,
        "emoji": emoji,
        "icon": icon,
        "href": href,
        "url": url,
        "color": color,
        "colorEnd": mix_black(color, 0.36),
        "addedAt": added_at,
        "source": source,
        "order": order,
    }
    out = {key: record[key] for key in APP_KEYS}
    hint = clean_text(hint, 48)
    if hint:
        out["hint"] = hint
    if open_external:
        out["openExternal"] = True
        # v14 keek alleen naar needsMic. Eén uitgave meeschrijven, zodat een
        # telefoon die het vorige script nog heeft Safari blijft openen.
        out["needsMic"] = True
    return out


def discover_repo_apps(root: Path, dates: dict[str, str]) -> list[dict]:
    apps = []
    today = date.today().isoformat()
    for directory in iter_app_dirs(root):
        meta = load_launcher_meta(directory)
        if meta.get("hidden") is True or meta.get("launcher") is True:
            continue
        rel = directory.relative_to(root)
        # De startpagina in de root is leeg. Niet opnieuw als tegel opnemen,
        # ook al liggen daar nog index.html en een manifest.
        if rel == Path("."):
            continue
        manifest = load_manifest(directory)
        html = html_of(directory)
        name = clean_text(
            meta.get("name") or manifest.get("short_name") or manifest.get("name") or html_title(html) or directory.name,
            60,
        )
        # Korte tegelnaam: short_name als die er is, anders de volledige naam.
        # launcher.json "name" wint altijd. De manifest-naam blijft de bron
        # als er geen short_name is (bv. "App Onderzoek").
        if not meta.get("name"):
            full = clean_text(manifest.get("name") or name, 60)
            short = clean_text(manifest.get("short_name") or "", 60)
            name = full or short or name
        description = clean_text(
            meta.get("description") or manifest.get("description") or html_description(html)
        )
        path_key = "" if rel == Path(".") else rel.as_posix()
        category = category_for(path_key, name, description, meta.get("category"))
        emoji = emoji_for(path_key, name, category, meta.get("emoji"))
        icon_src = str(meta.get("icon") or "").strip() or pick_icon_src(manifest, html)
        icon = resolve_icon(directory, root, icon_src)
        app_id = str(meta.get("id") or "").strip() or app_id_for(rel)
        color = usable_color(meta.get("color")) or usable_color(manifest.get("theme_color")) or ""
        order = meta.get("order") if isinstance(meta.get("order"), int) else 100
        added = dates.get(app_id) or git_added(root, "index.html" if rel == Path(".") else f"{rel.as_posix()}/index.html") or today
        apps.append(
            make_record(
                app_id=app_id,
                name=name or app_id,
                description=description,
                category=category,
                emoji=emoji,
                icon=icon,
                href=href_for(rel),
                url=url_for(rel),
                color=color,
                added_at=added,
                source="repo",
                order=order,
            )
        )
    return apps


def strip_fences(text: str) -> str:
    return FENCE_RE.sub(" ", text)


def normalize_extra_url(url: str) -> str | None:
    """Maak een extra-app-URL netjes, zonder te kijken of het adres bereikbaar is.

    Privé-adressen (Tailscale, een poort op de Mac mini) blijven staan.
    Een mislukte verbinding is geen reden om de tegel weg te laten.
    """
    parsed = urlparse(str(url or "").strip())
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        return None
    host = parsed.hostname.lower()
    netloc = f"{host}:{parsed.port}" if parsed.port else host
    path = parsed.path or "/"
    if not path.endswith("/") and not re.search(r"\.[a-z0-9]{1,5}$", path.rsplit("/", 1)[-1]):
        path += "/"
    return f"{parsed.scheme}://{netloc}{path}"


def external_url_ok(url: str) -> str | None:
    raw = url.rstrip(").,;]")
    parsed = urlparse(raw)
    host = (parsed.netloc or "").lower()
    if host.startswith("www."):
        host = host[4:]
    if host in PLACEHOLDER_HOSTS or host == OWN_HOST:
        return None
    # API-hosts (knipselmap-api, mijnbots-api) zijn geen app-tegels.
    if host.endswith("-api.vercel.app"):
        return None
    if not (host.endswith(".vercel.app") or host.endswith(".github.io")):
        return None
    path = parsed.path or "/"
    if "/api/" in path.lower():
        return None
    if re.search(r"\.[a-z0-9]{1,5}$", path.lower().rsplit("/", 1)[-1]):
        return None
    parts = [part for part in path.split("/") if part]
    if host.endswith(".github.io") and len(parts) > 2:
        return None
    if host.endswith(".vercel.app") and len(parts) > 2:
        return None
    clean_path = "/" + "/".join(parts)
    if parts:
        clean_path += "/"
    else:
        clean_path = "/"
    return f"https://{host}{clean_path}"


def scan_external_links(root: Path) -> list[tuple[str, str]]:
    found = []
    seen = set()
    for dirpath, dirnames, filenames in os.walk(root):
        current = Path(dirpath)
        rel = current.relative_to(root)
        dirnames[:] = sorted(
            d for d in dirnames if not d.startswith(".") and d not in SKIP_DIRS and d != LAUNCHER_DIR
        )
        if rel.parts and rel.parts[0] in SKIP_DIRS:
            continue
        for filename in filenames:
            if filename in SKIP_SCAN_NAMES:
                continue
            path = current / filename
            if path.suffix.lower() not in SCAN_EXT:
                continue
            try:
                if path.stat().st_size > 400_000:
                    continue
                text = path.read_text(encoding="utf-8", errors="replace")
            except OSError:
                continue
            text = strip_fences(text)
            for match in URL_RE.findall(text):
                clean = external_url_ok(match)
                if not clean or clean in seen:
                    continue
                seen.add(clean)
                found.append((clean, str(path.relative_to(root))))
    return found


def name_from_url(url: str) -> str:
    host = urlparse(url).netloc.lower()
    label = host.split(".")[0]
    words = re.sub(r"[-_]+", " ", label).strip()
    return words[:1].upper() + words[1:] if words else host


def load_extra(root: Path) -> list[dict]:
    data = read_json(root / LAUNCHER_DIR / "extra-apps.json")
    if isinstance(data, dict) and isinstance(data.get("apps"), list):
        return [item for item in data["apps"] if isinstance(item, dict)]
    if isinstance(data, list):
        return [item for item in data if isinstance(item, dict)]
    return []


def load_catalog_extra(root: Path) -> list[dict]:
    """Apps die alleen in het keuzemenu horen, niet als standaardtegel."""
    data = read_json(root / LAUNCHER_DIR / "catalog-extra.json")
    if isinstance(data, dict) and isinstance(data.get("apps"), list):
        return [item for item in data["apps"] if isinstance(item, dict)]
    if isinstance(data, list):
        return [item for item in data if isinstance(item, dict)]
    return []


def catalog_extra_record(item: dict) -> dict | None:
    if item.get("hidden") is True:
        return None
    url = normalize_extra_url(str(item.get("url") or ""))
    if not url:
        print(f"catalog-extra: sla ongeldige url over ({item.get('name') or item.get('id')})", file=sys.stderr)
        return None
    name = clean_text(item.get("name") or name_from_url(url), 80)
    app_id = slug(str(item.get("id") or name))
    color = usable_color(str(item.get("color") or "")) or palette_color(app_id)
    category = clean_text(item.get("category") or "", 40)
    record = {
        "id": app_id,
        "name": name,
        "url": url,
        "href": url,
        "icon": str(item.get("icon") or "").strip(),
        "source": clean_text(item.get("source") or "extra", 24) or "extra",
        "description": clean_text(item.get("description") or ""),
        "color": color,
        "colorEnd": mix_black(color, 0.36),
        "emoji": emoji_for("", name, category, item.get("emoji")),
    }
    if category:
        record["category"] = category
    hint = clean_text(item.get("hint") or "", 48)
    if hint:
        record["hint"] = hint
    return record


def discover_external(root: Path, dates: dict[str, str], taken_ids: set[str], taken_urls: set[str]) -> list[dict]:
    today = date.today().isoformat()
    extras = []
    for url, _origin in scan_external_links(root):
        if url in taken_urls:
            continue
        app_id = slug(name_from_url(url))
        extras.append(
            {
                "id": app_id,
                "name": name_from_url(url),
                "description": "Link uit deze repo",
                "url": url,
                "source": "link",
            }
        )
        taken_urls.add(url)
    for item in load_extra(root):
        if item.get("hidden") is True:
            continue
        # Geen netwerkcheck: een privé-adres dat hier niet antwoordt blijft een tegel.
        url = normalize_extra_url(str(item.get("url") or ""))
        if not url:
            print(f"extra-apps: sla ongeldige url over ({item.get('name') or item.get('id')})", file=sys.stderr)
            continue
        name = clean_text(item.get("name") or name_from_url(url), 80)
        app_id = slug(str(item.get("id") or name))
        description = clean_text(item.get("description") or "")
        category = category_for("", name, description, item.get("category"))
        # Replace a scanned link with the hand-written entry for the same url.
        extras = [row for row in extras if row.get("url") != url]
        extras.append(
            {
                "id": app_id,
                "name": name,
                "description": description,
                "emoji": item.get("emoji"),
                "icon": str(item.get("icon") or "").strip(),
                "url": url,
                "category": category,
                "color": item.get("color"),
                "hint": item.get("hint"),
                "openExternal": item.get("openExternal") is True or item.get("needsMic") is True,
                "addedAt": item.get("addedAt") if _is_date(item.get("addedAt")) else None,
                "order": item.get("order") if isinstance(item.get("order"), int) else 100,
                "source": "extra",
            }
        )
    records = []
    for item in extras:
        app_id = item["id"]
        base_id = app_id
        n = 2
        while app_id in taken_ids:
            app_id = f"{base_id}-{n}"
            n += 1
        taken_ids.add(app_id)
        category = item.get("category") or category_for("", item["name"], item.get("description") or "", None)
        records.append(
            make_record(
                app_id=app_id,
                name=item["name"],
                description=item.get("description") or "",
                category=category,
                emoji=emoji_for("", item["name"], category, item.get("emoji")),
                icon=item.get("icon") or "",
                href=item["url"],
                url=item["url"],
                color=str(item.get("color") or ""),
                added_at=dates.get(app_id) or item.get("addedAt") or today,
                source=item.get("source") or "extra",
                order=item.get("order") if isinstance(item.get("order"), int) else 100,
                hint=str(item.get("hint") or ""),
                open_external=item.get("openExternal") is True or item.get("needsMic") is True,
            )
        )
    return records


def sort_apps(apps: list[dict]) -> list[dict]:
    def key(app: dict):
        try:
            cat = CATEGORY_ORDER.index(app["category"])
        except ValueError:
            cat = len(CATEGORY_ORDER)
        return (app.get("order", 100), cat, app["name"].casefold(), app["id"])

    return sorted(apps, key=key)


def iter_top_index_dirs(root: Path):
    """Elke map direct onder de repo met een index.html, ook zonder manifest."""
    if not root.is_dir():
        return
    for child in sorted(root.iterdir(), key=lambda path: path.name.casefold()):
        if not child.is_dir() or child.name.startswith("."):
            continue
        if child.name in CATALOG_SKIP or child.name in SKIP_DIRS:
            continue
        if (child / "index.html").is_file():
            yield child


def catalog_record_for(root: Path, directory: Path) -> dict:
    rel = directory.relative_to(root)
    meta = load_launcher_meta(directory)
    manifest = load_manifest(directory)
    html = html_of(directory)
    name = clean_text(
        meta.get("name") or manifest.get("name") or manifest.get("short_name") or html_title(html) or directory.name,
        60,
    )
    icon_src = str(meta.get("icon") or "").strip() or pick_icon_src(manifest, html)
    return {
        "id": str(meta.get("id") or "").strip() or app_id_for(rel),
        "name": name or directory.name,
        "url": url_for(rel),
        "href": href_for(rel),
        "icon": resolve_icon(directory, root, icon_src),
        "source": "repo",
    }


def build_catalog(root: Path | None = None) -> dict:
    """Volledige lijst voor App toevoegen: apps.json, repomappen en catalog-extra."""
    root = root or repo_root()
    by_id = {}
    taken_urls = set()

    def remember(record: dict) -> None:
        by_id[record["id"]] = record
        url = normalize_extra_url(str(record.get("url") or "")) or str(record.get("url") or "")
        if url:
            taken_urls.add(url)

    for app in build(root)["apps"]:
        record = {
            "id": app["id"],
            "name": app["name"],
            "url": app["url"],
            "href": app.get("href") or app["url"],
            "icon": app.get("icon") or "",
            "source": app.get("source") or "apps",
        }
        if app.get("openExternal") is True or app.get("needsMic") is True:
            record["openExternal"] = True
            record["needsMic"] = True
        remember(record)
    for directory in iter_top_index_dirs(root):
        record = catalog_record_for(root, directory)
        url = normalize_extra_url(str(record.get("url") or "")) or str(record.get("url") or "")
        if is_home_tile(record) or record["id"] in by_id or (url and url in taken_urls):
            continue
        remember(record)
    for item in load_catalog_extra(root):
        record = catalog_extra_record(item)
        if not record or is_home_tile(record):
            continue
        if record["id"] in by_id or record["url"] in taken_urls:
            continue
        remember(record)
    apps = sorted(by_id.values(), key=lambda app: (app["name"].casefold(), app["id"]))
    return {"apps": apps}


def is_home_tile(app: dict) -> bool:
    """De lege startpagina hoort niet in het overzicht, uit geen enkele bron."""
    url = str(app.get("url") or "").rstrip("/")
    href = str(app.get("href") or "")
    return app.get("id") == "mijn-bots" or href == "../" or url == PAGES_BASE


def build(root: Path | None = None) -> dict:
    root = root or repo_root()
    dates = previous_dates(root)
    apps = [app for app in discover_repo_apps(root, dates) if not is_home_tile(app)]
    taken_ids = {app["id"] for app in apps}
    taken_urls = {app["url"] for app in apps}
    apps.extend(discover_external(root, dates, taken_ids, taken_urls))
    apps = [app for app in apps if not is_home_tile(app)]
    return {"baseUrl": PAGES_BASE + "/", "apps": sort_apps(apps)}


def dump(data: dict) -> str:
    return json.dumps(data, ensure_ascii=False, indent=2) + "\n"


def main(argv: list[str] | None = None) -> int:
    argv = list(sys.argv[1:] if argv is None else argv)
    root = repo_root()
    check = "--check" in argv
    text = dump(build(root))
    catalog_text = dump(build_catalog(root))
    dest = root / LAUNCHER_DIR / "apps.json"
    catalog_dest = root / LAUNCHER_DIR / "catalog.json"
    if check:
        current = dest.read_text(encoding="utf-8") if dest.is_file() else ""
        current_catalog = catalog_dest.read_text(encoding="utf-8") if catalog_dest.is_file() else ""
        if current != text or current_catalog != catalog_text:
            print("apps/apps.json of apps/catalog.json is verouderd. Draai: python3 scripts/discover_apps.py", file=sys.stderr)
            return 1
        print(f"apps.json is bij ({text.count(chr(10))} regels)")
        return 0
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_text(text, encoding="utf-8")
    catalog_dest.write_text(catalog_text, encoding="utf-8")
    count = text.count('"source"')
    catalog_count = catalog_text.count('"id"')
    print(f"{count} apps geschreven naar {dest.relative_to(root)}")
    print(f"{catalog_count} apps in {catalog_dest.relative_to(root)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
