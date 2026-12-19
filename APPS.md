# App-overzicht

Eén pagina met een tegel per app:

https://michaelhofsteenge-art.github.io/mijn-bots/apps/

De tegels komen uit `apps/apps.json`. Dat bestand wordt bij elke push opnieuw
gebouwd door `.github/workflows/discover-apps.yml`. Zelf bijwerken:

```bash
python3 scripts/discover_apps.py
```

`python3 scripts/discover_apps.py --check` stopt met een fout als `apps.json`
achterloopt.

## Nieuwe app in deze repo

Maak een **eigen map** in de root van de repo. Niet in `apps/` (dat is dit
overzicht), `updates/` of `tests/`.

In die map horen minstens:

1. `index.html` — de app zelf
2. een manifest: `manifest.webmanifest`, `manifest.json` of `site.webmanifest`

Het manifest levert de tegel:

| Veld | Gebruik |
|---|---|
| `name` | Naam op de tegel |
| `description` | Korte Nederlandse tekst |
| `theme_color` | Kleur van de tegel (`#RRGGBB`, niet bijna zwart of wit) |
| `icons` | Bij voorkeur een 192×192-icoon, `purpose` `any` |

De live URL wordt `https://michaelhofsteenge-art.github.io/mijn-bots/<map>/`.

Optioneel: `launcher.json` in dezelfde map, voor wat het manifest niet heeft.

```json
{
  "emoji": "📝",
  "category": "Werk",
  "color": "#7C3AED",
  "description": "Korte tekst op de tegel"
}
```

`name`, `icon`, `order` en `id` mogen ook. `"hidden": true` haalt de map van
het overzicht. Bekende categorieën: **Werk**, **Onderzoek**, **Bots**,
**Crypto**, **Persoonlijk**. Een andere naam mag; die krijgt een eigen filter.

Zonder `launcher.json` kiest het script een categorie op de mapnaam en de
beschrijving (bijvoorbeeld `onderzoek` → Onderzoek, `energie` → Persoonlijk).

Na de push staat de tegel vanzelf op het overzicht. Een app die in de laatste
14 dagen is toegevoegd krijgt een badge **Nieuw**.

## App op een andere host (Vercel e.d.)

Zet een object in `apps/extra-apps.json` en push. Verplicht zijn `name` en `url`.

```json
{
  "apps": [
    {
      "id": "samenvat",
      "name": "Samenvat",
      "description": "Tekst kort samenvatten",
      "url": "https://jouw-app.vercel.app/",
      "emoji": "📝",
      "category": "Werk",
      "color": "#7C3AED"
    }
  ]
}
```

`addedAt` (`YYYY-MM-DD`) is optioneel en bepaalt de badge Nieuw.
`hint` is een korte regel op de tegel, bijvoorbeeld `🔒 via Tailscale`.
De volgorde die Mike sleept staat alleen op zijn toestel. Een nieuwe app komt achteraan die volgorde en houdt de badge Nieuw.
`"hidden": true` verbergt de regel.

Een adres in `extra-apps.json` wordt altijd een tegel, ook als het alleen op een privénetwerk antwoordt (Tailscale, een poort op de Mac mini). De workflow controleert niet of de link bereikbaar is. Zo staan Samenvat, Gespreksverslag, Print en Slim zoeken (`:8446`, 🔎, `#0F6E6E`) erop zonder dat GitHub Pages hun icoon hoeft op te halen. `"openExternal": true` opent die tegel in Safari als het overzicht op het iPhone-beginscherm staat. Bestaande opnames en de sessie staan in Safari; in het webview van het overzicht zijn ze onzichtbaar. Op een Mac blijft het hetzelfde tabblad.

Een homepage op `*.vercel.app` of `*.github.io` die in een README, pagina of
script van deze repo staat (buiten een codeblok, en geen `/api/`-pad) wordt
ook een tegel. Voorbeelden als `jouw-app.vercel.app` tellen niet mee.
De API op `mijnbots-api.vercel.app` is geen app en komt er niet op.

## Alleen in het keuzemenu

`apps/catalog-extra.json` komt in `apps/catalog.json`, dus in **+ App**.
Die apps staan niet vanzelf als tegel. Mike kiest zelf of hij ze toevoegt.
Een id of adres dat al in `apps.json` staat, wordt niet nog een keer opgenomen.

```json
{
  "apps": [
    {
      "id": "ontmoetingen",
      "name": "Ontmoetingen",
      "url": "https://mac-mini-van-michael.tail999b3a.ts.net:8447/",
      "description": "Een persoonlijk herinneringsarchief. Lokaal versleuteld, zonder externe servers.",
      "icon": "https://ontmoetingen.vercel.app/icons/apple-touch-icon.png",
      "color": "#5F7566",
      "category": "Persoonlijk",
      "hint": "🔒 via Tailscale",
      "source": "extra"
    }
  ]
}
```

`python3 scripts/discover_apps.py` schrijft daarna `apps/catalog.json` bij.
`apps/apps.json` blijft ongewijzigd.

Ontmoetingen draait op de Mac mini (`:8447`, alleen via Tailscale). Het icoon blijft het openbare adres op Vercel, zodat het ook buiten het tailnet laadt. Een tegel die al uit **+ App** is toegevoegd, neemt het adres uit `catalog.json` over via het id `ontmoetingen`. Een eigen link naar het oude Vercel-adres wordt ook naar `:8447` gezet.
