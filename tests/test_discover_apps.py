"""Ontdekking van app-mappen en extra-apps."""
import importlib.util
import json
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("discover_apps", ROOT / "scripts" / "discover_apps.py")
discover = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(discover)


def write(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


class FixtureTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        write(self.root / "apps" / "extra-apps.json", '{"apps": []}\n')

    def tearDown(self):
        self.tmp.cleanup()

    def manifest(self, folder, name, description="#3366AA", color="#3366AA"):
        write(
            self.root / folder / "index.html",
            f"<title>{name}</title><meta name=\"description\" content=\"html-{name}\">",
        )
        write(
            self.root / folder / "manifest.webmanifest",
            json.dumps({
                "name": name,
                "description": description if description != "#3366AA" else f"Over {name}",
                "theme_color": color,
                "icons": [{"src": "icons/icon-192.png", "sizes": "192x192", "type": "image/png", "purpose": "any"}],
            }),
        )
        write(self.root / folder / "icons" / "icon-192.png", "png")

    def test_repo_app_and_skips(self):
        self.manifest("notities", "Notities", "Korte notities", "#0F766E")
        write(self.root / "los" / "index.html", "<title>Geen manifest</title>")
        self.manifest("verborgen", "Geheim", "Niet tonen", "#7C5CE0")
        write(self.root / "verborgen" / "launcher.json", '{"hidden": true}\n')
        write(
            self.root / "README.md",
            "Zie https://samenvat.vercel.app/ voor teksten.\n\n"
            "API https://mijnbots-api.vercel.app/api/reminders blijft weg.\n"
            "Zelf: https://michaelhofsteenge-art.github.io/mijn-bots/\n"
            "```\nhttps://niet-meetellen.vercel.app/\n```\n",
        )
        data = discover.build(self.root)
        ids = [app["id"] for app in data["apps"]]
        self.assertIn("notities", ids)
        self.assertNotIn("los", ids)
        self.assertNotIn("verborgen", ids)
        self.assertNotIn("apps", ids)
        self.manifest(".", "Mijn Bots", "Lege startpagina", "#4F46E5")
        write(
            self.root / "apps" / "extra-apps.json",
            json.dumps({"apps": [{
                "id": "mijn-bots",
                "name": "Mijn Bots",
                "url": "https://michaelhofsteenge-art.github.io/mijn-bots/",
                "href": "../",
            }]}),
        )
        home = discover.build(self.root)["apps"]
        self.assertNotIn("mijn-bots", [app["id"] for app in home])
        self.assertFalse(any(app["href"] == "../" for app in home))
        self.assertIn("notities", [app["id"] for app in home])
        note = next(app for app in data["apps"] if app["id"] == "notities")
        self.assertEqual(note["name"], "Notities")
        self.assertEqual(note["href"], "../notities/")
        self.assertTrue(note["url"].endswith("/notities/"))
        self.assertEqual(note["icon"], "../notities/icons/icon-192.png")
        self.assertEqual(note["color"], "#0F766E")
        urls = [app["url"] for app in data["apps"]]
        self.assertIn("https://samenvat.vercel.app/", urls)
        self.assertFalse(any("mijnbots-api" in url or "/api/" in url for url in urls))
        self.assertFalse(any("niet-meetellen" in url for url in urls))
        write(self.root / "klad" / "index.html", "<title>Kladblok</title>")
        write(self.root / "apps" / "index.html", "<title>Overzicht</title>")
        write(self.root / "index.html", "<title>Leeg</title>")
        built = {app["id"] for app in discover.build(self.root)["apps"]}
        catalog = {app["id"]: app for app in discover.build_catalog(self.root)["apps"]}
        self.assertNotIn("klad", built)
        self.assertEqual(catalog["klad"]["name"], "Kladblok")
        self.assertTrue(catalog["klad"]["url"].endswith("/klad/"))
        self.assertEqual(catalog["klad"]["source"], "repo")
        self.assertNotIn("apps", catalog)
        self.assertNotIn("mijn-bots", catalog)
        write(
            self.root / "apps" / "catalog-extra.json",
            json.dumps({"apps": [
                {
                    "id": "ontmoetingen",
                    "name": "Ontmoetingen",
                    "url": "https://ontmoetingen.example/",
                    "description": "Herinneringen",
                    "icon": "https://ontmoetingen.example/icons/apple-touch-icon.png",
                    "color": "#5F7566",
                    "source": "vercel",
                },
                {
                    "id": "notities",
                    "name": "Dubbel",
                    "url": "https://dubbel.example/",
                },
                {
                    "id": "zelfde-adres",
                    "name": "Zelfde adres",
                    "url": "https://samenvat.vercel.app",
                },
            ]}),
        )
        only_tiles = {app["id"] for app in discover.build(self.root)["apps"]}
        only_catalog = {app["id"]: app for app in discover.build_catalog(self.root)["apps"]}
        self.assertNotIn("ontmoetingen", only_tiles)
        self.assertEqual(only_catalog["ontmoetingen"]["url"], "https://ontmoetingen.example/")
        self.assertEqual(only_catalog["ontmoetingen"]["source"], "vercel")
        self.assertEqual(only_catalog["ontmoetingen"]["color"], "#5F7566")
        self.assertEqual(only_catalog["ontmoetingen"]["icon"], "https://ontmoetingen.example/icons/apple-touch-icon.png")
        self.assertNotEqual(only_catalog["notities"]["name"], "Dubbel")
        self.assertNotIn("zelfde-adres", only_catalog)
        self.assertFalse(any(url.startswith("https://michaelhofsteenge-art.github.io/mijn-bots/") and app["source"] != "repo"
                             for app, url in ((a, a["url"]) for a in data["apps"])))

    def test_extra_overrides_scanned_link_and_keeps_added_at(self):
        write(
            self.root / "README.md",
            "App: https://samenvat.vercel.app/\n",
        )
        write(
            self.root / "apps" / "extra-apps.json",
            json.dumps({"apps": [{
                "id": "samenvat",
                "name": "Samenvat",
                "description": "Tekst kort samenvatten",
                "url": "https://samenvat.vercel.app",
                "emoji": "📝",
                "category": "Werk",
                "color": "#7C3AED",
            }]}),
        )
        write(
            self.root / "apps" / "apps.json",
            json.dumps({"apps": [{"id": "samenvat", "addedAt": "2020-01-02"}]}),
        )
        data = discover.build(self.root)
        app = next(item for item in data["apps"] if item["id"] == "samenvat")
        self.assertEqual(app["source"], "extra")
        self.assertEqual(app["description"], "Tekst kort samenvatten")
        self.assertEqual(app["emoji"], "📝")
        self.assertEqual(app["category"], "Werk")
        self.assertEqual(app["addedAt"], "2020-01-02")
        self.assertEqual(app["url"], "https://samenvat.vercel.app/")
        self.assertEqual(sum(1 for item in data["apps"] if "samenvat" in item["url"]), 1)

    def test_private_extra_url_is_kept_without_a_request(self):
        write(
            self.root / "apps" / "extra-apps.json",
            json.dumps({"apps": [{
                "id": "gespreksverslag",
                "name": "Gespreksverslag",
                "description": "Opnames omzetten",
                "url": "https://mac-mini-van-michael.tail999b3a.ts.net:8443",
                "emoji": "🎙️",
                "category": "Werk",
                "hint": "🔒 via Tailscale",
            }]}),
        )
        source = (ROOT / "scripts" / "discover_apps.py").read_text(encoding="utf-8")
        self.assertNotIn("urlopen", source)
        self.assertNotIn("requests.", source)
        data = discover.build(self.root)
        app = next(item for item in data["apps"] if item["id"] == "gespreksverslag")
        self.assertEqual(app["url"], "https://mac-mini-van-michael.tail999b3a.ts.net:8443/")
        self.assertEqual(app["href"], app["url"])
        self.assertEqual(app["hint"], "🔒 via Tailscale")
        self.assertEqual(app["source"], "extra")

    def test_check_mode_matches_dump(self):
        self.manifest("alfa", "Alfa", "Eerste", "#C2410C")
        text = discover.dump(discover.build(self.root))
        again = discover.dump(discover.build(self.root))
        self.assertEqual(text, again)


class RealRepoTests(unittest.TestCase):
    def test_current_apps_are_found(self):
        data = discover.build(ROOT)
        by_id = {app["id"]: app for app in data["apps"]}
        for app_id in (
            "acties", "onderzoek", "energieprijs", "archief", "sligro",
            "samenvat", "gespreksverslag", "print", "slim-zoeken", "brozus", "fidesofie", "stichtse-broederschap",
        ):
            self.assertIn(app_id, by_id)
        self.assertNotIn("mijn-bots", by_id)
        self.assertFalse(any(app["href"] == "../" or app["url"].rstrip("/") == "https://michaelhofsteenge-art.github.io/mijn-bots" for app in data["apps"]))
        self.assertEqual(len(by_id), 12)
        self.assertEqual(by_id["slim-zoeken"]["name"], "Slim zoeken")
        self.assertEqual(by_id["slim-zoeken"]["url"], "https://mac-mini-van-michael.tail999b3a.ts.net:8446/")
        self.assertEqual(by_id["slim-zoeken"]["href"], by_id["slim-zoeken"]["url"])
        self.assertEqual(by_id["slim-zoeken"]["emoji"], "🔎")
        self.assertEqual(by_id["slim-zoeken"]["color"], "#0F6E6E")
        self.assertEqual(by_id["slim-zoeken"]["hint"], "🔒 via Tailscale")
        self.assertEqual(by_id["slim-zoeken"]["description"], "Stel vragen aan al je notities, samenvattingen en gespreksverslagen.")
        self.assertEqual(by_id["archief"]["name"], "Knipselmap")
        self.assertTrue(by_id["archief"]["url"].endswith("/archief/"))
        self.assertEqual(by_id["samenvat"]["hint"], "🔒 via Tailscale")
        self.assertEqual(by_id["gespreksverslag"]["hint"], "🔒 via Tailscale")
        self.assertTrue(by_id["gespreksverslag"]["openExternal"])
        self.assertTrue(by_id["samenvat"]["openExternal"])
        self.assertTrue(by_id["gespreksverslag"]["needsMic"])
        self.assertTrue(by_id["samenvat"]["needsMic"])
        self.assertNotIn("openExternal", by_id["print"])
        self.assertNotIn("openExternal", by_id["slim-zoeken"])
        self.assertTrue(by_id["gespreksverslag"]["url"].endswith(":8443/"))
        self.assertEqual(by_id["print"]["name"], "Print")
        self.assertEqual(by_id["print"]["url"], "https://mac-mini-van-michael.tail999b3a.ts.net:8445/")
        self.assertEqual(by_id["print"]["hint"], "🔒 via Tailscale")
        self.assertEqual(by_id["print"]["addedAt"], "2026-12-11")
        self.assertEqual(by_id["print"]["category"], "Persoonlijk")
        self.assertEqual(by_id["print"]["color"], "#0369A1")
        self.assertEqual(by_id["brozus"]["category"], "Websites")
        self.assertNotIn("apps", by_id)
        self.assertEqual(by_id["acties"]["url"], "https://michaelhofsteenge-art.github.io/mijn-bots/acties/")
        self.assertEqual(by_id["onderzoek"]["url"], "https://michaelhofsteenge-art.github.io/mijn-bots/onderzoek/")
        self.assertEqual(by_id["energieprijs"]["url"], "https://michaelhofsteenge-art.github.io/mijn-bots/energieprijs/")
        self.assertEqual(by_id["acties"]["href"], "../acties/")
        self.assertTrue(by_id["acties"]["name"])
        self.assertTrue(by_id["onderzoek"]["description"])
        self.assertEqual(by_id["onderzoek"]["category"], "Onderzoek")
        self.assertEqual(by_id["acties"]["category"], "Werk")
        self.assertEqual(by_id["energieprijs"]["category"], "Persoonlijk")
        self.assertEqual(by_id["energieprijs"]["emoji"], "⚡")
        for app in data["apps"]:
            if app["source"] != "repo":
                continue
            icon = (ROOT / "apps" / app["icon"]).resolve()
            self.assertTrue(icon.is_file(), app["icon"])
            self.assertNotIn("/api/", app["url"])
        sw = (ROOT / "sw.js").read_text(encoding="utf-8")
        self.assertIn("acties|onderzoek|energieprijs|apps", sw)

    def test_no_api_host_slips_in(self):
        data = discover.build(ROOT)
        urls = [app["url"] for app in data["apps"]]
        self.assertFalse(any("mijnbots-api.vercel.app" in url for url in urls))
        self.assertFalse(any("knipselmap-api.vercel.app" in url for url in urls))
        catalog = discover.build_catalog(ROOT)
        catalog_ids = [app["id"] for app in catalog["apps"]]
        for app_id in (
            "acties", "onderzoek", "energieprijs", "archief", "sligro",
            "samenvat", "gespreksverslag", "print", "slim-zoeken", "brozus", "fidesofie", "stichtse-broederschap",
        ):
            self.assertIn(app_id, catalog_ids)
        self.assertNotIn("mijn-bots", catalog_ids)
        self.assertNotIn("apps", catalog_ids)
        self.assertEqual(len(catalog_ids), len(set(catalog_ids)))
        self.assertNotIn("ontmoetingen", [app["id"] for app in data["apps"]])
        ontmoetingen = next(app for app in catalog["apps"] if app["id"] == "ontmoetingen")
        self.assertEqual(ontmoetingen["name"], "Ontmoetingen")
        self.assertEqual(ontmoetingen["url"], "https://mac-mini-van-michael.tail999b3a.ts.net:8447/")
        self.assertEqual(ontmoetingen["href"], ontmoetingen["url"])
        self.assertEqual(ontmoetingen["icon"], "https://ontmoetingen.vercel.app/icons/apple-touch-icon.png")
        self.assertEqual(ontmoetingen["color"], "#5F7566")
        self.assertEqual(ontmoetingen["source"], "extra")
        self.assertEqual(ontmoetingen["hint"], "🔒 via Tailscale")
        self.assertEqual(ontmoetingen["category"], "Persoonlijk")
        self.assertEqual(ontmoetingen["description"], "Een persoonlijk herinneringsarchief. Lokaal versleuteld, zonder externe servers.")


if __name__ == "__main__":
    unittest.main()
