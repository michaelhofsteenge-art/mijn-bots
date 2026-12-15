#!/bin/bash
# Installeert de Knipselmap-server op de Mac Mini en zet hem in launchd.
# Gebruik, vanuit de repo: bash knipselmap-server/install.sh
set -euo pipefail

SRC="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$SRC/.." && pwd)"
DEST="${KNIPSELMAP_HOME:-$HOME/Knipselmap}"
APP="$DEST/app"
LABEL="com.knipselmap.server"
PLIST="$HOME/Library/LaunchAgents/${LABEL}.plist"
UID_NUM="$(id -u)"

if [ -x /opt/homebrew/bin/node ]; then
  NODE=/opt/homebrew/bin/node
elif [ -x /usr/local/bin/node ]; then
  NODE=/usr/local/bin/node
else
  NODE="$(command -v node)"
fi
if [ -z "${NODE}" ]; then
  echo "Node ontbreekt. Installeer hem met: brew install node"
  exit 1
fi

echo "Installeren naar $APP (node: $NODE)"
mkdir -p "$APP/knipselmap-server/scripts" "$APP/knipselmap-api/lib" "$DEST/data" "$DEST/logs"
cp "$SRC/server.js" "$SRC/db.js" "$SRC/factcheck.js" "$SRC/status.js" "$SRC/folders.js" "$SRC/search.js" "$APP/knipselmap-server/"
cp "$SRC/scripts/restore-snapshot.js" "$SRC/scripts/recategorize.js" "$SRC/scripts/factcheck-progress.js" "$SRC/scripts/recheck-nondutch.js" "$SRC/scripts/move-to-inbox.js" "$SRC/scripts/find-duplicates.js" "$APP/knipselmap-server/scripts/"
cp "$REPO/knipselmap-api/lib/"*.js "$APP/knipselmap-api/lib/"

if [ ! -f "$DEST/.env" ]; then
  cp "$SRC/env.example" "$DEST/.env"
  echo "Nieuw bestand: $DEST/.env — vul KNIPSELMAP_TOKEN in."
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
    <string>${NODE}</string>
    <string>--disable-warning=ExperimentalWarning</string>
    <string>${APP}/knipselmap-server/server.js</string>
  </array>
  <key>WorkingDirectory</key>
  <string>${APP}</string>
  <key>EnvironmentVariables</key>
  <dict>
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
  <string>${DEST}/logs/server.log</string>
  <key>StandardErrorPath</key>
  <string>${DEST}/logs/server.err</string>
</dict>
</plist>
EOF

launchctl bootout "gui/${UID_NUM}/${LABEL}" 2>/dev/null || true
launchctl bootstrap "gui/${UID_NUM}" "$PLIST"
launchctl enable "gui/${UID_NUM}/${LABEL}"
launchctl kickstart -k "gui/${UID_NUM}/${LABEL}" || true

echo ""
echo "Klaar. Log: $DEST/logs/server.log"
echo "De server luistert op 127.0.0.1:8790. Daarna, eenmalig:"
echo "  tailscale serve --bg --https=8443 http://127.0.0.1:8790"
echo "Stoppen:  launchctl bootout gui/${UID_NUM}/${LABEL}"
