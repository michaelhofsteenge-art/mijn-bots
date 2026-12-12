# Knipselmap-server

De opslag van Knipselmap draait op de Mac Mini, niet meer in Vercel Blob. De pagina op GitHub Pages blijft de app. Die praat via Tailscale met deze server. Dezelfde routes en JSON als de oude API.

Standaard: `http://127.0.0.1:8790`, data in `~/Knipselmap/data` (SQLite-bestand `knipselmap.sqlite` plus foto's in `media/<id>/`).

Node 22 of nieuwer (Homebrew: `brew install node`). SQLite zit in Node (`node:sqlite`). Geen extra npm-pakketten.

## Installeren

Vanuit de repo:

```bash
bash knipselmap-server/install.sh
```

Dat kopieert de server naar `~/Knipselmap/app`, maakt `~/Knipselmap/data` en zet launchd-label `com.knipselmap.server`. Bestaat `~/Knipselmap/.env` al (van de worker), dan blijft die staan. Anders komt er een nieuw bestand: vul `KNIPSELMAP_TOKEN` in (minimaal 16 tekens, dezelfde sleutel als in de app).

```bash
tail -f ~/Knipselmap/logs/server.log
```

Stoppen: `launchctl bootout gui/$(id -u)/com.knipselmap.server`  
Opnieuw: `bash knipselmap-server/install.sh`

## Tailscale

De server blijft op localhost. Tailscale maakt er https van:

```bash
tailscale serve --bg --https=8443 http://127.0.0.1:8790
tailscale serve status
```

Je krijgt een adres als `https://mac-mini-van-michael.tail999b3a.ts.net:8443`.

## App koppelen

Op de iPhone, één keer (sleutel URL-gecodeerd, niets na het `#` gaat naar GitHub):

```
https://michaelhofsteenge-art.github.io/mijn-bots/archief/#/koppel?api=https%3A%2F%2Fmac-mini-van-michael.tail999b3a.ts.net%3A8443&key=JOUW_SLEUTEL
```

De app accepteert dat https-adres, inclusief de poort. Daarna haalt ze het fragment uit de adresbalk.

## Snapshot terugzetten

Een export in de vorm van `GET /api/items` (`{ "items": [ ... ] }` of een kale lijst). Id, map, labels, titel, beschrijving, notitie, datum en status blijven bewaard. Foto's zitten niet in die JSON.

```bash
node knipselmap-server/scripts/restore-snapshot.js ~/Downloads/knipselmap-items.json
```

Met een andere map: `KNIPSELMAP_DATA=~/Knipselmap/data node knipselmap-server/scripts/restore-snapshot.js snapshot.json`

De server mag aan blijven.

## Wachtrij

`GET /api/queue` schrijft niets als er geen knipsel klaarstaat. Alleen een item dat echt wordt opgepakt, wordt bijgewerkt.

`POST /api/items/bulk` met `{ "updates": [ { "id": "…", "category": "recepten", "tags": ["pasta"] } ] }` wijzigt alleen die rijen.

## Mappen Oekraïne en Wetenschap

Nieuwe knipsels met die trefwoorden komen vanzelf in **Oorlog Oekraïne** of **Wetenschap**, als ze nog geen map hebben of in Politiek of Overig staan. Klimaat, Gezondheid en de andere specifieke mappen blijven staan.

Bestaande knipsels eenmalig meenemen (de server mag aan blijven). Een map die je zelf kiest blijft staan (`categoryLocked`). Verkeerde automatische mappen Oekraïne of Wetenschap worden leeggemaakt als de tekst niet meer matcht. Een mislukte download die al in een zelf gekozen map staat, telt daarna als bewaard: alleen de link, niet meer onder Mislukt.

```bash
bash knipselmap-server/install.sh
node knipselmap-server/scripts/recategorize.js
```

## WhatsApp-hartslag

`GET /api/status` en `POST /api/status` (`{ "newLinks": 0 }`) houden bij wanneer de MacBook voor het laatst keek. Het script staat in de repo als `knipselmap-worker/whatsapp-sync.py`. Kopieer dat naar de MacBook:

```bash
cp knipselmap-worker/whatsapp-sync.py ~/Knipselmap/whatsapp-sync.py
```

Elke run stuurt een hartslag, ook bij nul nieuwe links.

## Factcheck

`POST /api/items/<id>/factcheck` zet het knipsel in een eigen wachtrij. De server praat met de samenvat-app op `SAMENVAT_URL` (standaard `http://127.0.0.1:8765`): `POST /api/check`, daarna pollen tot `klaar` of `fout`. Eén factcheck tegelijk. Bij weinig tekst en een video gaat de link mee, anders titel, beschrijving, notitie, tekst en transcript. Opnieuw tikken mag.
