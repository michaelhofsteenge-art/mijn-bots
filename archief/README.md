# Knipselmap

Privé-archief voor links die je op je iPhone deelt: recepten, klimaat en energie, politiek, Israël & Gaza, immigratie, humor, mind tricks, en de rest. De pagina staat op GitHub Pages. De inhoud staat niet in deze site, maar achter een sleutel op een kleine API. Grote video’s blijven op de Mac Mini.

Live (na merge naar `main`): https://michaelhofsteenge-art.github.io/mijn-bots/archief/

## Wat er nu al werkt

- De app: inkomend, mappen, item, receptkaart, zoeken, filters, favorieten, link plakken, WhatsApp-bestand importeren, factcheck-prompt.
- De API, lokaal te testen, klaar om op Vercel te zetten.
- De worker, het installatiescript en een voorbeeld-plist voor launchd.
- Een voorbeeldstand in de app, zonder server, om de schermen te zien.

## Wat je zelf nog doet

1. Deze branch mergen, zodat GitHub Pages de app publiceert.
2. Het API-project op Vercel aanmaken, de sleutel en een **private Blob store** zetten (stappen hieronder).
3. Op de Mac Mini `install.sh` draaien en `~/Knipselmap/.env` invullen.
4. De Opdracht in Opdrachten bouwen (Apple laat geen ongetekend opdrachtbestand betrouwbaar importeren).
5. Eenmalig de WhatsApp-chat exporteren en importeren.
6. Optioneel: ffmpeg, whisper, cookies voor Instagram/Facebook, en Tailscale als je video’s op de iPhone wilt afspelen.

Er staan geen sleutels in git. Zet ze alleen in Vercel en in `~/Knipselmap/.env`.

## Bestanden

| Pad | Rol |
|---|---|
| `archief/` | De app (deze map) |
| `knipselmap-api/` | Vercel-functies |
| `knipselmap-worker/` | Script voor de Mac Mini, plist, WhatsApp-import |

De hub (Mijn Bots, het keuzescherm) heeft een tegel **Knipselmap**.

## Mappen

| Map | Waarvoor |
|---|---|
| Recepten | Koken en bakken, met een receptkaart als de AI die ziet |
| Klimaat & energie | Klimaat, stroom, warmtepompen, de transitie |
| Politiek & samenleving | Politiek en beleid, behalve de twee mappen hieronder |
| Israël & Gaza | Israël, Gaza en de regio |
| Immigratie | Asiel, migratie, grenzen |
| Humor | Grappen en memes |
| Mind tricks | Visuele illusies |
| Gezondheid & corona | Gezondheid, corona en vaccins |
| Beleggen & crypto | Aandelen, crypto en de beurs |
| AI & tech | Kunstmatige intelligentie en techniek |
| Spiritualiteit & zingeving | Spiritualiteit, zingeving en meditatie |
| Zelfontwikkeling | Mindset en persoonlijke groei |
| Reizen | Reizen en vakanties |
| Overig | Al het andere |

Een voorstel is een voorstel. Jij kiest de map. Vrije labels komen erbij, bijvoorbeeld `pasta`.

## Hoe een link binnenkomt

1. Jij deelt een URL (Opdracht) of plakt hem in de app.
2. De API zet hem in de wachtrij en slaat dubbele links over.
3. De Mac Mini pakt de oudste, downloadt met yt-dlp, en valt terug op oEmbed of OpenGraph als dat mislukt.
4. Hij maakt een thumbnail, optioneel een transcript, en stuurt tekst en jpeg terug.
5. Het knipsel verschijnt bij **Te sorteren** tot jij een map kiest.

## Telefoon, Blob en de SSD

| Wat | Waar | Waarom |
|---|---|---|
| Tekst, titel, transcript, notitie, recept, claims | Private Blob, als één archiefbestand | De iPhone kan zoeken zonder de Mac |
| Thumbnail en een foto tot ±3 MB | Private Blob, alleen via de API met je sleutel | Zichtbaar onderweg |
| Video en audio, de originelen | SSD op de Mac Mini, `~/Knipselmap/media/<id>/` | Een video is te groot en te duur voor Blob, en de hobby-limiet van een Vercel-functie is ruim 4 MB per aanvraag |

De thumbnail-URL is niet openbaar. De app haalt het plaatje op met de sleutel en toont het daarna. Wie alleen de GitHub-pagina opent, ziet geen knipsels.

Een video afspelen op de iPhone kan alleen als de iPhone de Mac Mini bereikt. De worker heeft daarvoor een kleine mediaserver (standaard poort 8787, standaard alleen `127.0.0.1`). Zet in `~/Knipselmap/.env` `KNIPSELMAP_MEDIA_BIND=0.0.0.0` en gebruik het Tailscale-adres van de Mini in de app bij **Media-adres**. Forward die poort niet op je router. Zonder dat adres blijven thumbnail, tekst en transcript gewoon werken; de video blijft op de schijf.

Verwijderen in de app haalt het knipsel van de server. De map op de Mini blijft staan tot je die zelf weggooit.

## Instagram en Facebook

Wees hier nuchter. yt-dlp kan Instagram en Facebook vaak niet downloaden, of alleen als de Mini cookies heeft van een browser waar jij bent ingelogd. Soms komt er zelfs geen titel. De worker zet dan een waarschuwing op het knipsel en, als er echt niets is, status **Mislukt**. Je kunt **Opnieuw bewaren** tikken nadat je cookies hebt gezet.

Cookies, als je dat wilt:

1. Installeer in Chrome op de Mini een export die een Netscape `cookies.txt` maakt (bijvoorbeeld de extensie “Get cookies.txt LOCALLY”), terwijl je op instagram.com bent ingelogd.
2. Zet het bestand buiten git, bijvoorbeeld `~/Knipselmap/cookies.txt`.
3. In `.env`: `KNIPSELMAP_COOKIES=$HOME/Knipselmap/cookies.txt`
4. Herstart de worker (stap bij de installatie).

X, YouTube en veel gewone webpagina’s lukken vaker zonder cookies. Houd yt-dlp bij: `~/Knipselmap/venv/bin/pip install -U yt-dlp`.

## Factcheck

De app Onderzoek toont rapporten met bronlabels en bewijsklasse A–E. Hij heeft geen veld waar een knipsel in kan. Op een item staat **Factcheck**. Die maakt een prompt in diezelfde stijl (labels P, PR, PP, K, S, O, ? en klassen A tot E), met titel, tekst, transcript en claims. **Kopieer prompt** of **Deel…** en plak hem in je factcheck-gesprek (Grok). **Open Onderzoek** gaat naar de rapporten, ter vergelijking.

## API op Vercel

Doe dit nadat de branch op GitHub staat.

1. Ga naar [vercel.com/new](https://vercel.com/new) en importeer de repo `mijn-bots`.
2. **Root Directory:** `knipselmap-api`. Framework: Other. Geen build command.
3. Maak een sleutel op je Mac: `openssl rand -base64 32`. Die is lang genoeg (minimaal 16 tekens).
4. Environment variables op het project, voor Production:
   - `KNIPSELMAP_TOKEN` = die sleutel
   - `KNIPSELMAP_ORIGINS` = `https://michaelhofsteenge-art.github.io`
5. Storage → Create → Blob → **Private**. Koppel de store aan dit project. Vercel zet dan zelf `BLOB_READ_WRITE_TOKEN`. Een publieke store gebruiken we niet: de archieftekst mag niet op een raadbare URL staan.
6. Deploy. Noteer het adres, bijvoorbeeld `https://jouw-app.vercel.app` (dat is een voorbeeld, geen echte site).
7. Controle: `curl https://JOUW-ADRES.vercel.app/api/health` antwoordt `{"ok":true,...}`.
8. Op de iPhone: open de koppel-link hieronder één keer, of vul adres en sleutel zelf in via Instellingen.

### Koppel-link (één tik op de iPhone)

Het API-adres staat vast op `https://knipselmap-api.vercel.app` (ook alvast ingevuld in Instellingen). De sleutel typ je niet over. Maak op de Mac een link en stuur die naar jezelf (AirDrop of een notitie, niet in een openbare chat):

```
https://michaelhofsteenge-art.github.io/mijn-bots/archief/#/koppel?api=API&key=SLEUTEL
```

`API` en `SLEUTEL` zijn `encodeURIComponent` van het adres en de sleutel. Zonder echte sleutel ziet dat er zo uit:

```
https://michaelhofsteenge-art.github.io/mijn-bots/archief/#/koppel?api=https%3A%2F%2Fknipselmap-api.vercel.app&key=JOUW_SLEUTEL
```

Alles na het `#` blijft op het toestel. GitHub Pages ziet die sleutel niet, en de service worker bewaart hem niet. De app controleert het adres en de sleutel zoals het formulier (https, sleutel minstens 16 tekens), zet ze in dezelfde opslag, haalt het fragment meteen uit de adresbalk (`history.replaceState`) en opent Inkomend met de melding **Gekoppeld**. Een kapotte of halve link opent Instellingen met een foutmelding en bewaart niets. De link werkt in Safari en in het beginscherm-icoon. Stuur hem niet door: wie hem heeft, heeft je sleutel.

Localhost mag altijd, zodat je thuis kunt testen. Andere origins alleen als ze in `KNIPSELMAP_ORIGINS` staan.

De AI-sleutel hoort niet op Vercel. Die staat op de Mini, als je hem wilt (zie hieronder). Zonder die sleutel kiest de API een map op trefwoorden.

### Lokaal zonder Vercel

```bash
cd knipselmap-api
export KNIPSELMAP_STORE=file
export KNIPSELMAP_TOKEN="een-lokale-sleutel-van-16"
export KNIPSELMAP_DATA_DIR=/tmp/knipselmap
node dev-server.js
```

De app wijst dan naar `http://127.0.0.1:8788`. Dit is geen server voor de iPhone buiten je Mac.

## Mac Mini

De Mini staat aan, heeft een SSD, en praat met de API. Python 3.9 of nieuwer. Homebrew is handig voor ffmpeg.

1. Zet de repo op de Mini, of kopieer de map `knipselmap-worker`.
2. Terminal:
   ```bash
   cd knipselmap-worker
   bash install.sh
   ```
   Dat maakt `~/Knipselmap/` met een venv, yt-dlp, Pillow, logs en een launchd-plist in `~/Library/LaunchAgents/com.knipselmap.worker.plist`.
3. Open `~/Knipselmap/.env` en vul minstens in:
   - `KNIPSELMAP_API` = het Vercel-adres, zonder slash aan het eind
   - `KNIPSELMAP_TOKEN` = dezelfde sleutel als op Vercel
4. Optioneel in hetzelfde bestand:
   - `KNIPSELMAP_COOKIES` voor Instagram/Facebook
   - `KNIPSELMAP_AI_KEY` plus `KNIPSELMAP_AI_BASE` (standaard `https://api.x.ai/v1`) en `KNIPSELMAP_AI_MODEL` (standaard `grok-3`; zet het model dat jouw account heeft)
   - `KNIPSELMAP_WHISPER_MODEL=small` en `KNIPSELMAP_WHISPER_MINUTES=20` (eerste 20 minuten, zodat een lange video de Mini niet uren bezet)
   - `KNIPSELMAP_MEDIA_BIND=0.0.0.0` alleen samen met Tailscale
5. ffmpeg, als `install.sh` zei dat het ontbreekt: `brew install ffmpeg`
6. Transcriptie, optioneel: `pip3 install -U openai-whisper` (of `brew install openai-whisper`). Zonder whisper bewaart hij wel media en tekst, en zet hij een waarschuwing.
7. Herstart:
   ```bash
   launchctl kickstart -k "gui/$(id -u)/com.knipselmap.worker"
   ```
8. Kijk mee: `tail -f ~/Knipselmap/logs/worker.log`  
   Fouten: `~/Knipselmap/logs/worker.err`
9. Stoppen: `launchctl bootout "gui/$(id -u)/com.knipselmap.worker"`  
   Weer starten: `launchctl bootstrap "gui/$(id -u)" ~/Library/LaunchAgents/com.knipselmap.worker.plist`

De plist bevat de sleutel niet. Die leest het script uit `.env`. launchd start de worker bij het inloggen en opnieuw als hij stopt.

AI vult een voorstel, een korte samenvatting, bij een recept de ingrediënten en stappen, en bij een informatief bericht een lijst claims. Lukt de AI-call niet, dan gaat het knipsel toch naar **Bewaard** en kiest de API trefwoorden. Humor, recepten en mind tricks krijgen geen claimlijst.

## Opdracht op de iPhone

iOS laat een PWA niet in het deelmenu staan. Daarom een Opdracht. De namen hier zijn de Nederlandse Opdrachten-app. Staat jouw telefoon op Engels, dan heet **Haal inhoud van URL op** daar **Get Contents of URL**, en **Vraag om invoer** heet **Ask for Input**.

1. Open **Opdrachten**.
2. Tik rechtsboven op **+**.
3. Bovenaan de naam: **Knipselmap**.
4. Tik op de info-knop (i) of op het pijltje naast de naam. Zet **Toon in deelblad** aan.
5. Bij **Deelbladinvoer** / soorten: alleen **URL’s** (en, als het erbij staat, webpagina’s). Zet afbeeldingen en tekst uit, anders verschijnt de opdracht overal.
6. Voeg de actie **Vraag om invoer** toe.
   - Vraag: `Notitie (mag leeg)`
   - Soort invoer: Tekst
   - Tik meteen op **Gereed** als je geen notitie wilt. Een lege tekst is prima.
7. Voeg **Haal inhoud van URL op** toe.
   - URL: `https://JOUW-ADRES.vercel.app/api/intake`
   - Methode: **POST**
   - Kopteksten (headers), twee stuks:
     - `Content-Type` = `application/json`
     - `X-Knipselmap-Key` = je sleutel (dezelfde als in de app)
   - Vraagbody: **JSON**, met deze velden:
     - `url` = **Snelkoppelinginvoer** (het gedeelde adres)
     - `note` = de **Opgegeven invoer** van de vorige stap
     - `source` = de tekst `shortcut`
8. Zet **Toon bij het uitvoeren van de opdracht** uit bij het ophalen, zodat hij stil draait.
9. Voeg **Toon melding** toe met de tekst `Bewaard in Knipselmap`.
10. Tik op **Gereed**.

Test: open een bericht in Safari of X → Deel → Knipselmap → eventueel een notitie → Gereed. In de app staat de link bij Inkomend, eerst als **In de wachtrij** tot de Mini hem heeft opgehaald.

Deel deze opdracht niet. De sleutel staat erin. Wie de sleutel heeft, kan je archief lezen en links toevoegen. Op een verloren telefoon: maak een nieuwe sleutel in Vercel, zet hem in `.env` op de Mini, en in de app bij Instellingen.

Handmatig plakken blijft in de app, bovenaan Inkomend, voor als de Opdracht een keer niet in het deelmenu staat.

## WhatsApp, eenmalig

In de app: **Meer → WhatsApp importeren**. Of op de Mini het script.

Op de iPhone:

1. WhatsApp → het gesprek met jezelf.
2. Tik op de naam bovenaan.
3. Scroll naar **Exporteer chat**.
4. Kies **Zonder media** (de links staan in de tekst; de video’s haalt de Mini later zelf op, voor zover het platform dat toelaat).
5. Bewaar het bestand in Bestanden.
6. Open Knipselmap → Meer → WhatsApp importeren → kies het `.txt`- of `.zip`-bestand.
7. Controleer het aantal en tik op **Zet in de wachtrij**.

Dat haalt elke `http`- en `https`-link uit de berichten, met de datum van het bericht, ontdubbelt ze, en zet ze in de wachtrij. Een export van een paar honderd links kan de Mini een tijd bezighouden. Hij pakt er steeds één.

Op de Mini, zelfde resultaat:

```bash
~/Knipselmap/venv/bin/python ~/Knipselmap/bin/import_whatsapp.py ~/Downloads/WhatsApp-chat.zip --dry-run
~/Knipselmap/venv/bin/python ~/Knipselmap/bin/import_whatsapp.py ~/Downloads/WhatsApp-chat.zip
```

`--dry-run` telt alleen. De server haalt daarna nog eens duplicaten weg die alleen in volg-parameters verschillen (`utm_`, `s` op X, en zo).

De parser verwacht de Nederlandse export: `[dag-maand-jaar, uu:mm:ss] Naam: tekst`, of de oudere regel zonder haken. Een Amerikaanse export met maand-dag kan de datum omdraaien.

## Op het beginscherm

Safari → de pagina openen → Deel → **Zet op beginscherm**. Chrome op de iPhone kan de site als tab, maar maakt geen betrouwbaar beginscherm-icoon. De app vraagt de eerste keer om het API-adres en de sleutel. Die blijven op het toestel. **Vergeet de sleutel** wist ze.

Licht en donker volgen de iPhone, tot je op ◐ tikt.

## Beperkingen

- Eén gebruiker, één sleutel. Geen accounts.
- De pagina is `noindex`, maar de HTML is openbaar, net als de rest van Mijn Bots. De knipsels niet.
- Instagram en Facebook zijn onbetrouwbaar zonder cookies, en soms ook mét.
- Transcriptie vereist whisper en bewerkt standaard alleen de eerste 20 minuten.
- Zoeken dekt titel, notitie, samenvatting, tekst en transcript, tot een grens per knipsel (ongeveer 8000 tekens in de zoektekst). Een heel lang transcript is op het item wel in zijn geheel te lezen, tot 100.000 tekens.
- De worker en de telefoon delen één sleutel. De server laat een latere download jouw titel, map, notitie en favoriet niet overschrijven.
- AI-claims zijn een voorstel om te factchecken, geen oordeel.
