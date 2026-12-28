#!/usr/bin/env bash
# Toggle the FocusVault desktop window (Hyprland: bind = SUPER, B, exec, ~/.local/bin/toggle-focusvault.sh)
# If the shell is running, send it SIGUSR1 (show/hide). Otherwise launch it detached.
set -u

REPO_DIR="${FOCUSVAULT_DIR:-__REPO_DIR__}"
# When run from the repo itself (placeholder not filled in by install-service.sh), use the
# script's own directory. The placeholder is split here so the installer's sed leaves it alone.
if [ "$REPO_DIR" = "__REPO""_DIR__" ]; then
    REPO_DIR="$(cd "$(dirname "$(readlink -f "$0")")" && pwd)"
fi

PID_FILE="${XDG_RUNTIME_DIR:-/tmp}/focusvault-shell.pid"

if [ -r "$PID_FILE" ]; then
    PID="$(tr -dc '0-9' < "$PID_FILE")"
    # Make sure the PID is alive and really is our Electron shell (guards against stale pidfiles).
    if [ -n "$PID" ] && kill -0 "$PID" 2>/dev/null \
        && tr '\0' ' ' < "/proc/$PID/cmdline" 2>/dev/null | grep -q "electron"; then
        kill -USR1 "$PID"
        exit 0
    fi
    rm -f "$PID_FILE"
fi

ELECTRON_BIN="$REPO_DIR/node_modules/electron/dist/electron"
if [ ! -x "$ELECTRON_BIN" ]; then
    echo "Electron not found at $ELECTRON_BIN (run 'npm install' in $REPO_DIR)" >&2
    exit 1
fi

cd "$REPO_DIR" || exit 1
LOG="${XDG_STATE_HOME:-$HOME/.local/state}/focusvault/shell.log"
mkdir -p "$(dirname "$LOG")"
# Keep the log small.
if [ -f "$LOG" ] && [ "$(stat -c %s "$LOG")" -gt 1048576 ]; then mv -f "$LOG" "$LOG.old"; fi
setsid "$ELECTRON_BIN" "$REPO_DIR" >>"$LOG" 2>&1 < /dev/null &
disown
