# Sligro Podcast

Tweewekelijkse briefing over Sligro (dinsdag & donderdag 06:00, max. 18 min op 1×, dus max. 15 min op 1,2×), gemaakt uit App Onderzoek.

- Live: https://michaelhofsteenge-art.github.io/mijn-bots/sligro/
- Feed (Apple Podcasts e.d.): https://michaelhofsteenge-art.github.io/mijn-bots/sligro/feed.xml

## Bestanden
| Pad | Doel |
|---|---|
| `index.html` | De app: afleveringen (nieuwste eerst, speler met 1,0/1,2/1,5×, script uitklapbaar), kennisbank, info |
| `episodes.json` | Lijst met afleveringen (wordt door `tools/make_episode.py build` bijgewerkt) |
| `episodes/<datum>.mp3/.txt` | Audio en script per aflevering |
| `feed.xml` | iTunes-RSS-feed (gegenereerd) |
| `data/items.json` | Sligro-relevante secties uit App Onderzoek (gegenereerd door `scan`) |
| `data/kennisbank.md` | Leesbare versie van de kennisbank |
| `data/nieuw.md` | Wat nieuw is sinds de vorige aflevering: input voor het script |
| `tools/make_episode.py` | Generator: scan, build, publish, feed |

## Volgende aflevering maken (op de box, in /workspace/bots-app)
```bash
cd /workspace/bots-app
git pull -q --rebase --autostash origin main
python3 sligro/tools/make_episode.py scan              # werkt items.json bij en schrijft data/nieuw.md
# AI-agent: lees sligro/data/nieuw.md (+ de bronbestanden) en schrijf het script:
#   /workspace/sligro-podcast/scripts/<YYYY-MM-DD>.txt
#   regels 'FENNA: ...' en 'MAARTEN: ...', 1.500-1.700 woorden, # = commentaar
#   opbouw: intro, top-items met 'wat betekent dit voor Sligro', snelle berichten, agenda, afsluiting
python3 sligro/tools/make_episode.py build --date <YYYY-MM-DD> \
   --script /workspace/sligro-podcast/scripts/<YYYY-MM-DD>.txt \
   --title "Aflevering N · <datum>: <kop>" --summary "<1-2 zinnen>" \
   --items "$(python3 -c "import json;print(','.join(i['id'] for i in json.load(open('sligro/data/items.json'))['items']))")"
python3 sligro/tools/make_episode.py publish -m "Sligro podcast <YYYY-MM-DD>"
```
`build` stopt met exitcode 3 als de MP3 langer is dan 18:00: kort het script in en draai `build` opnieuw
(segmenten worden gecachet in /workspace/sligro-podcast/tts-cache, dus alleen gewijzigde zinnen worden opnieuw ingesproken).

TTS: standaard `edge-tts` (nl-NL-FennaNeural en nl-NL-MaartenNeural, geen sleutel nodig; venv in
/workspace/sligro-podcast/venv, pad aan te passen met `EDGE_TTS=`). Alternatief: `--tts openai` (gebruikt `OPENAI_API_KEY`).
Bij een tijdelijke edge-tts-storing: `build` gewoon opnieuw draaien.

Alleen feiten uit App Onderzoek gebruiken (en duidelijk gemarkeerde webbronnen); geen verzonnen cijfers.
