#!/bin/bash
# Toggle FocusVault window visibility
# Sends SIGUSR1 to the electron process to toggle show/hide

# Find the main electron process (the one without --type= flag)
PID=$(pgrep -f "electron/dist/electron \." | head -1)

if [ -n "$PID" ]; then
    kill -SIGUSR1 "$PID"
else
    echo "FocusVault is not running"
    # Optionally start it
    # ~/.local/bin/start-focusvault.sh &
fi
