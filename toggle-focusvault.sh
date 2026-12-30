#!/usr/bin/env bash
# Toggle FocusVault in its own Hyprland special workspace (like a scratchpad).
# Hyprland: hl.bind("SUPER + B", hl.dsp.exec_cmd(os.getenv("HOME") .. "/.local/bin/toggle-focusvault.sh"))
#
#   window exists         -> make sure it lives in special:focusvault, then show/hide that workspace
#   shell running, no win -> SIGUSR1 makes the shell open its window, then move it there and show it
#   nothing running       -> launch the Electron shell, wait for the window, move it there and show it
set -u

SPECIAL="focusvault"
CLASS="focusvault"

REPO_DIR="${FOCUSVAULT_DIR:-__REPO_DIR__}"
# When run from the repo itself (placeholder not filled in by install-service.sh), use the
# script's own directory. The placeholder is split here so the installer's sed leaves it alone.
if [ "$REPO_DIR" = "__REPO""_DIR__" ]; then
    REPO_DIR="$(cd "$(dirname "$(readlink -f "$0")")" && pwd)"
fi
PID_FILE="${XDG_RUNTIME_DIR:-/tmp}/focusvault-shell.pid"

find_window() {
    hyprctl clients -j | jq -r --arg c "$CLASS" '.[] | select((.class | ascii_downcase) == $c) | .address' | head -1
}

window_workspace() {
    hyprctl clients -j | jq -r --arg a "$1" '.[] | select(.address == $a) | .workspace.name'
}

move_to_special() {
    if [ "$(window_workspace "$1")" != "special:$SPECIAL" ]; then
        hyprctl dispatch "hl.dsp.focus({ window = 'address:$1' })" >/dev/null
        hyprctl dispatch "hl.dsp.window.move({ workspace = 'special:$SPECIAL', silent = true })" >/dev/null
        # Let the move land before toggling, or Hyprland opens (and drops) an empty workspace.
        for _ in 1 2 3 4 5 6 7 8 9 10; do
            [ "$(window_workspace "$1")" = "special:$SPECIAL" ] && break
            sleep 0.05
        done
        sleep 0.05
    fi
}

toggle() {
    hyprctl dispatch "hl.dsp.workspace.toggle_special('$SPECIAL')" >/dev/null
}

shell_pid() {
    [ -r "$PID_FILE" ] || return 1
    local pid
    pid="$(tr -dc '0-9' < "$PID_FILE")"
    # Alive and really our Electron shell (guards against stale pidfiles).
    if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null \
        && tr '\0' ' ' < "/proc/$pid/cmdline" 2>/dev/null | grep -q "electron"; then
        echo "$pid"
        return 0
    fi
    rm -f "$PID_FILE"
    return 1
}

ADDR="$(find_window)"
if [ -n "$ADDR" ]; then
    move_to_special "$ADDR"
    toggle
    exit 0
fi

# No window yet: ask the running shell for one, or start the shell.
if PID="$(shell_pid)"; then
    kill -USR1 "$PID"
else
    ELECTRON_BIN="$REPO_DIR/node_modules/electron/dist/electron"
    if [ ! -x "$ELECTRON_BIN" ]; then
        notify-send -a FocusVault "FocusVault" "Electron not found in $REPO_DIR (run npm install)" 2>/dev/null
        echo "Electron not found at $ELECTRON_BIN (run 'npm install' in $REPO_DIR)" >&2
        exit 1
    fi
    LOG="${XDG_STATE_HOME:-$HOME/.local/state}/focusvault/shell.log"
    mkdir -p "$(dirname "$LOG")"
    if [ -f "$LOG" ] && [ "$(stat -c %s "$LOG")" -gt 1048576 ]; then mv -f "$LOG" "$LOG.old"; fi
    (cd "$REPO_DIR" && setsid "$ELECTRON_BIN" "$REPO_DIR" >>"$LOG" 2>&1 < /dev/null &)
fi

# Wait (up to ~15 s) for the window, then park it in the special workspace and show it.
for _ in $(seq 75); do
    ADDR="$(find_window)"
    [ -n "$ADDR" ] && break
    sleep 0.2
done
[ -n "$ADDR" ] || exit 1
move_to_special "$ADDR"
# Show the workspace unless it is already the visible special workspace on this monitor.
if ! hyprctl monitors -j | jq -e --arg s "special:$SPECIAL" '.[] | select(.focused) | .specialWorkspace.name == $s' >/dev/null; then
    toggle
fi
