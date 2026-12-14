# Mijn Bots — PWA voor iPhone

Eén app met grote knoppen, één per Grok Bot-assistent. Tik op een knop om de laatste update
van die bot te lezen (plus max. 2 eerdere updates). Interface in het Nederlands, licht/donker
volgt de iPhone-instelling, veilige marges voor notch/home-indicator. Werkt als normale tab
in Chrome én Safari; voor een beginscherm-icoon is Safari (“Zet op beginscherm”) het best.

Live: https://michaelhofsteenge-art.github.io/mijn-bots/

## Bestanden
| Bestand | Doel |
|---|---|
| `index.html` | App-shell (PIN-scherm, startscherm, detailscherm) + iOS/Chrome meta-tags |
| `app.js` | Logica: PIN, laden van `data.json`, weergave, offline-fallback, crypto-trades |
| `md.js` | Mini markdown-renderer (geen CDN, geen externe library) |
| `style.css` | Opmaak, dark/light mode, safe-area insets |
| `config.js` | Standaard PIN-hash en instellingen (fallback bij eerste gebruik) |
| `sw.js` | Service worker: app-bestanden cache-first, `data.json` network-first met offline-fallback |
| `manifest.webmanifest` | PWA-manifest |
| `icons/` | `apple-touch-icon.png` (180), `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `favicon-32.png` |
| `data.json` | De updates (wordt gegenereerd) |
| `bots.json` | Vaste lijst van de bots (id, naam, emoji, kleur, subtitel) |
| `updates/<bot>/<datum>.md` | Bronteksten per update |
| `build_data.py` | Bouwt `data.json` uit `bots.json` + `updates/` |
| `make_icons.py` | Genereert de iconen opnieuw (Pillow, zit in `.venv`) |
| `update_data.md` | Stappenplan om de data dagelijks te verversen |
| `publish.sh` | Bouwt data.json, commit en push naar GitHub Pages |

## PIN
Standaard (eerste gebruik): **1234**. Na ontgrendelen: ⚙️ **Pincode wijzigen** in de footer.
De nieuwe PIN-hash staat alleen in `localStorage` op het toestel (`mijnbots-pin-hash`),
niet remote. Ontbreekt die, dan geldt `PIN_SHA256` in `config.js`.

Om de standaard-hash in `config.js` te zetten:
```
echo -n 4821 | sha256sum
```
Verhoog daarna `CONFIG_VERSION` zodat het toestel opnieuw om de PIN vraagt.

> **Let op: dit is lichte bescherming.** De PIN-controle gebeurt in de browser; de standaard-
> hash staat in een openbaar bestand en `data.json` is gewoon op te vragen door wie de URL
> kent. Een 4-cijferige PIN is met 10.000 pogingen te kraken. Het houdt nieuwsgierige
> meekijkers tegen, maar zet er geen echt gevoelige informatie in.

## Lokaal testen
```
cd /workspace/bots-app && python3 -m http.server 8765
# open http://localhost:8765/
```

## Na wijzigingen aan HTML/JS/CSS/iconen
Verhoog `VERSION` in `sw.js` (bv. `v2` → `v3`), anders blijft de iPhone de oude app-bestanden
uit de cache tonen. Voor alleen een nieuwe `data.json` is dat níet nodig (network-first).
Daarna: `./publish.sh` (of commit + push naar `main`).

## Gebruik op de iPhone
- **Chrome-tab:** open de URL gewoon; alles werkt (PIN, updates, pull-to-refresh / ↻).
- **Beginscherm-icoon:** open in **Safari** → Deel → **Zet op beginscherm** → Voeg toe.

## Apps (keuzescherm op de root)
- `acties/` = **App Acties Michael** (Email Reageren, Herinneringen; GV-vacatures en Crypto Adviseur zijn er op 14-12-2026 uit gehaald)
- `onderzoek/` = **App Onderzoek** (alle andere bots, ook nieuwe bots uit bots.json)
- `energieprijs/` = **Energieprijs** (actuele kwartierprijs, los van de bots en zonder pincode)
- `archief/` = **Knipselmap** (privé-archief van gedeelde links; API in `knipselmap-api/`, worker in `knipselmap-worker/`). Uitleg: `archief/README.md`
- In **Onderzoek** staat dezelfde markt als uurprijs all-in, met historie vanaf 2019 (`#/bot/__energieprijs`)
- Root `./` = keuzescherm; oude deep links (`#/bot/<id>`) sturen door naar de juiste bot-app.
- Eén codebase: `acties/index.html` en `onderzoek/index.html` zetten `APP_VARIANT` en laden `../app.js`; de indeling staat in `ACTIES_KEYS` in app.js.
- Eigen manifest, iconen (`make_app_icons.py`) en service worker per app. **Na een wijziging aan app.js/style.css/md.js: verhoog VERSION in sw.js, onderzoek/sw.js en acties/sw.js, en `?v=` in de drie index.html.** Energieprijs heeft een eigen `sw.js` en eigen `?v=`.

## App-overzicht
Alle apps op één pagina: https://michaelhofsteenge-art.github.io/mijn-bots/apps/

Een nieuwe map met `index.html` en een manifest wordt na een push vanzelf een tegel. Externe apps (Vercel e.d.) komen in `apps/extra-apps.json`. Afspraak voor andere bots: [APPS.md](APPS.md). De root-serviceworker laat `/apps/` en `/archief/` met rust (elk een eigen worker).

## Voorlezen (Onderzoek)
In App Onderzoek heeft elk blok (samenvatting, conclusie en genummerd onderwerp) een speakerknop. Die leest de tekst voor in het Nederlands (`nl-NL`) op **1,1×** normale snelheid. App Acties heeft die knop niet. Op de iPhone moet de stille schakelaar uit staan en het volume aan; anders komt er geen geluid. De service workers laden `app.js` network-first; na een wijziging hoort de nieuwe `VERSION` (en `?v=`) in de drie apps te staan.

## AI-weekupdate (Onderzoek)
Bot **AI** (key `airesearch`) staat in App Onderzoek. Blockchain blijft de bestaande bot. Het weekrapport komt uit `/workspace/ai-research/report-YYYY-MM-DD.md` en wordt door `publish.sh` naar `updates/airesearch/` gekopieerd. Vorm, datumregel en de eerste historische editie (periode t/m 1 november 2026): `update_data.md`. Die editie zit in deze branch ter controle; `publish.sh` pusht naar `main` en wordt pas gedraaid na aparte toestemming.

## Sligro-weekupdate (Onderzoek, sinds 3-12-2026, sw v57 / onderzoek v36 / acties v38, ?v=20261203a)
Bot **Sligro** (key `sligro`, 🛒) staat in App Onderzoek, met dezelfde weergave als AI: samenvatting en conclusies bovenaan, knop **Alles lezen**, daarna de genummerde blokken, en oudere edities eronder. Het weekrapport komt uit `/workspace/sligro-research/report-YYYY-MM-DD.md` (elke maandag rond 07:00). `publish.sh` kopieert dat naar `updates/sligro/<datum>T<uu>-<mm>.md`: de datum komt uit de bestandsnaam, het tijdstip uit de mtime van het bronbestand. Vorm (tien blokken t/m de editie van 7-12-2026; vanaf de editie van 14-12-2026 twaalf blokken, zie `update_data.md`). De editie zelf zit niet in de repo; `publish.sh` publiceert die na merge. Controle: `python3 tests/check_sligro_report.py <bestand>`.

## Email Reageren: vakje vs. tekst (sinds 19-10-2026, sw v23 / acties v2)
- Alleen het **vakje** (eigen `<label class="email-check-box">`, ~52px tikvlak) zet een mail in het archief.
- De **tekst** is een link (`a.mail-open`, nieuw tabblad) naar de mail zelf: veld `link` per item in de mailacties-API
  (Outlook `webLink` uit Graph, of `https://mail.google.com/mail/u/0/#all/<threadId>`). Zonder link klapt de tekst details open.
- Vullen: `link` meesturen in `mailacties_sync.py sync`, of los: `python3 mailacties_sync.py set-link <id> <url>`.

## Covid kritisch (sinds 9-11-2026, sw v55 / onderzoek v34 / acties v36, ?v=20261109c)
Tegel `covidkritisch` in App Onderzoek met eigen legenda in `legend.js`. Nulmeting in `updates/covidkritisch/2026-11-09T12-59.md`; weekrapporten komen uit `/workspace/covidkritisch/report-YYYY-MM-DD.md` via `publish.sh`. Zie `update_data.md`.
