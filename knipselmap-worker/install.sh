#!/bin/bash
# Installeert de Knipselmap-worker op de Mac Mini en zet hem in launchd.
# Gebruik: bash install.sh
set -euo pipefail

SRC="$(cd "$(dirname "$0")" && pwd)"
DEST="${KNIPSELMAP_HOME:-$HOME/Knipselmap}"
LABEL="com.knipselmap.worker"
PLIST="$HOME/Library/LaunchAgents/${LABEL}.plist"
PY="$DEST/venv/bin/python"
UID_NUM="$(id -u)"

echo "Installeren naar $DEST"
mkdir -p "$DEST/bin" "$DEST/logs" "$DEST/media"

cp "$SRC/worker.py" "$SRC/preserve.py" "$SRC/ai.py" "$SRC/import_whatsapp.py" "$DEST/bin/"

if [ ! -d "$DEST/venv" ]; then
  python3 -m venv "$DEST/venv"
fi
"$DEST/venv/bin/pip" install --upgrade pip
"$DEST/venv/bin/pip" install -r "$SRC/requirements.txt"

if [ ! -f "$DEST/.env" ]; then
  cp "$SRC/env.example" "$DEST/.env"
  echo ""
  echo "Nieuw bestand: $DEST/.env"
  echo "Vul KNIPSELMAP_API en KNIPSELMAP_TOKEN in voordat je de worker echt laat draaien."
  echo ""
fi

# ffmpeg en whisper horen op de Mac zelf (Homebrew), niet in de venv.
if ! command -v ffmpeg >/dev/null 2>&1; then
  echo "Let op: ffmpeg niet gevonden. Thumbnails uit video lukken dan niet."
  echo "    brew install ffmpeg"
fi
if ! command -v whisper >/dev/null 2>&1; then
  echo "Let op: whisper niet gevonden. Transcriptie wordt overgeslagen tot je die installeert."
  echo "    pip3 install -U openai-whisper   of   brew install openai-whisper"
fi

cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${PY}</string>
    <string>${DEST}/bin/worker.py</string>
  </array>
  <key>WorkingDirectory</key>
  <string>${DEST}</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string>
    <key>KNIPSELMAP_ENV</key>
    <string>${DEST}/.env</string>
    <key>HOME</key>
    <string>${HOME}</string>
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>ThrottleInterval</key>
  <integer>10</integer>
  <key>StandardOutPath</key>
  <string>${DEST}/logs/worker.log</string>
  <key>StandardErrorPath</key>
  <string>${DEST}/logs/worker.err</string>
</dict>
</plist>
EOF

launchctl bootout "gui/${UID_NUM}/${LABEL}" 2>/dev/null || true
launchctl bootstrap "gui/${UID_NUM}" "$PLIST"
launchctl enable "gui/${UID_NUM}/${LABEL}"
launchctl kickstart -k "gui/${UID_NUM}/${LABEL}" || true

echo ""
echo "Klaar. Log: $DEST/logs/worker.log"
echo "Stoppen:  launchctl bootout gui/${UID_NUM}/${LABEL}"
echo "Starten:  launchctl bootstrap gui/${UID_NUM} $PLIST"
echo "Import:   $PY $DEST/bin/import_whatsapp.py /pad/naar/chat.zip --dry-run"
