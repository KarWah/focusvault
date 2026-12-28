#!/usr/bin/env bash
# Install the FocusVault server as a systemd *user* service and the toggle script.
# Nothing is enabled or started automatically — the commands to do so are printed at the end.
set -euo pipefail

REPO_DIR="$(cd "$(dirname "$(readlink -f "$0")")" && pwd)"
UNIT_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
UNIT_FILE="$UNIT_DIR/focusvault.service"
BIN_DIR="$HOME/.local/bin"
NODE_BIN="$(command -v node || true)"

if [ -z "$NODE_BIN" ]; then
    echo "Error: node not found in PATH (Node 22.5+ required for node:sqlite; v26 recommended)." >&2
    exit 1
fi
NODE_BIN="$(readlink -f "$NODE_BIN")"

if [ ! -f "$REPO_DIR/server/index.js" ]; then
    echo "Error: $REPO_DIR/server/index.js not found." >&2
    exit 1
fi

if [ ! -f "$REPO_DIR/dist/index.html" ]; then
    echo "dist/ not built yet — running 'npm run build'..."
    (cd "$REPO_DIR" && npm run build)
fi

mkdir -p "$UNIT_DIR" "$BIN_DIR"

sed -e "s|__REPO_DIR__|$REPO_DIR|g" -e "s|__NODE__|$NODE_BIN|g" \
    "$REPO_DIR/focusvault.service" > "$UNIT_FILE"
echo "Installed unit:          $UNIT_FILE"

sed -e "s|__REPO_DIR__|$REPO_DIR|" "$REPO_DIR/toggle-focusvault.sh" > "$BIN_DIR/toggle-focusvault.sh"
chmod +x "$BIN_DIR/toggle-focusvault.sh"
echo "Installed toggle script: $BIN_DIR/toggle-focusvault.sh"

cat <<MSG

The service is installed but NOT enabled or started. To use it:

  systemctl --user daemon-reload
  systemctl --user start focusvault          # start now
  systemctl --user enable focusvault         # (optional) start on login
  systemctl --user status focusvault
  journalctl --user -u focusvault -f         # logs

  # stop / remove autostart:
  systemctl --user stop focusvault
  systemctl --user disable focusvault

Desktop window (Hyprland), add to hyprland.conf:

  bind = SUPER, B, exec, $BIN_DIR/toggle-focusvault.sh

Phone / other computers via Tailscale (HTTPS on your tailnet only):

  sudo pacman -S tailscale
  sudo systemctl enable --now tailscaled
  sudo tailscale up
  tailscale serve --bg 3000
  tailscale serve status                     # shows https://<host>.<tailnet>.ts.net

Open that https URL on your phone and use "Add to Home Screen".
MSG
