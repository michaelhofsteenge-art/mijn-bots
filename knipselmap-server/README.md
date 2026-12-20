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
tailscale serve --bg --https=10000 http://127.0.0.1:8790
tailscale serve status
```

Het adres is `https://mac-mini-van-michael.tail999b3a.ts.net:10000`. `tailscale serve` zet de header `Tailscale-User-Login`. Daarmee is een verzoek van het tailnet geautoriseerd, zonder sleutel in de app. De worker en scripts blijven de sleutel `X-Knipselmap-Key` gebruiken. Zet `TRUST_TAILSCALE=0` in `~/Knipselmap/.env` als alleen die sleutel mag.

## App

De pagina op GitHub Pages gebruikt dat adres vanzelf. Op het tailnet is geen koppel-sleutel nodig. Een oude koppeling naar `knipselmap-api.vercel.app` wordt genegeerd. Een bewaarde sleutel blijft meegaan.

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

## Automatisch fact-checken

Per map aan of uit. Standaard aan voor Israël & Gaza, uit voor de rest. `GET /api/folders` en `PUT /api/folders/<id>` met `{ "autoFactcheck": true }`. De server pakt klaargekomen knipsels in zo'n map één voor één op, na de handmatige factchecks. Een mislukte automatische check krijgt één herkansing, daarna blijft de fout staan.

Voortgang op de Mac Mini:

```bash
node knipselmap-server/scripts/factcheck-progress.js
```

Geen extra launchd-taak. `bash knipselmap-server/install.sh` zet de nieuwe server neer; de factcheck-lus zit daarin.

## Inbox

Nieuwe links (plakken, Opdracht of WhatsApp-import) komen in de map Inbox. Een suggestie wordt bewaard als `suggestedCategory`, de map zelf niet. Staat de link al in het archief, op een genormaliseerde URL, dan komt hij niet nog eens binnen: het antwoord heeft `duplicate: true` en het bestaande id.

Bestaande knipsels blijven in hun map. Een paar expliciet naar de Inbox zetten:

```bash
node knipselmap-server/scripts/move-to-inbox.js <id> [id...]
```

Dubbelen alleen bekijken, niet verwijderen:

```bash
node knipselmap-server/scripts/find-duplicates.js
```

`bash knipselmap-server/install.sh` zet de nieuwe server en de scripts neer. Geen extra launchd-taak.

## Goocheltrucs en eigen mappen

Vaste map **Goocheltrucs** (`goocheltrucs`) herkent alleen precieze woorden, zoals `goocheltruc`, `card trick` en `sleight of hand`. Losse woorden als `magic`, `truc` of `illusie` tellen niet.

Zelfgemaakte mappen staan in SQLite-tabel `custom_folders`. Aanmaken, bewerken en verwijderen:

- `POST /api/folders` met `{ "name": "Tuin", "icon": "🌱", "keywords": "moestuin, zaaien" }`
- `PATCH /api/folders/<id>` met dezelfde velden
- `DELETE /api/folders/<id>` zet de knipsels uit die map in Overig

`GET /api/folders` geeft vaste en zelfgemaakte mappen samen, met `custom: true` op de zelfgemaakte. Trefwoorden doen mee in het mapvoorstel.

Na uitrol: `bash knipselmap-server/install.sh`. Daarna eventueel `node ~/Knipselmap/app/knipselmap-server/scripts/recategorize.js` zodat bestaande knipsels met goochelwoorden in Goocheltrucs komen. Inbox en een zelf gekozen map blijven staan. De pagina op GitHub Pages laadt de nieuwe service worker `v20`.

## Zoeken

`GET /api/search?q=israel&category=israel-gaza&platform=instagram&video=1` zoekt in titel, beschrijving, auteur, transcript, samenvatting, factcheck, url, platform en map. Hoofdletters en accenten tellen niet (`israel` vindt `Israël`). Meerdere woorden moeten allemaal voorkomen. Titelmatches staan bovenaan, daarna de nieuwste. `video=1` of `type=video` beperkt tot video's.

Geen extra taak. `bash knipselmap-server/install.sh` zet `search.js` mee.

## Factcheck

`POST /api/items/<id>/factcheck` zet het knipsel in een eigen wachtrij. De server praat met de samenvat-app op `SAMENVAT_URL` (standaard `http://127.0.0.1:8765`): `POST /api/check`, daarna pollen tot `klaar` of `fout`. Eén factcheck tegelijk. Bij weinig tekst en een video gaat de link mee, anders titel, beschrijving, notitie, tekst en transcript. Opnieuw tikken mag.

Het oordeel wordt in het Nederlands gevraagd, ook als het bericht zelf Engels is. Oordelen worden opgeslagen als `klopt`, `deels`, `misleidend`, `onjuist` of `onbekend`. Bestaande checks in een andere taal opnieuw in de wachtrij:

```bash
node knipselmap-server/scripts/recheck-nondutch.js --dry-run
node knipselmap-server/scripts/recheck-nondutch.js
```
