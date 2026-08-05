#!/bin/bash

# FocusVault Service Installation Script
# Installs systemd service for autostart on login

set -e

echo "=========================================="
echo "   FocusVault Service Installation"
echo "=========================================="
echo ""

# Get the directory where this script is located
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
STARTUP_SCRIPT="${SCRIPT_DIR}/start-focusvault.sh"

if [ ! -f "$STARTUP_SCRIPT" ]; then
    echo "Error: start-focusvault.sh not found at $STARTUP_SCRIPT"
    exit 1
fi

chmod +x "$STARTUP_SCRIPT"
echo "Using startup script: $STARTUP_SCRIPT"

# Create systemd user directory if it doesn't exist
mkdir -p ~/.config/systemd/user

# Capture current display environment for the service
CURRENT_DISPLAY="${DISPLAY:-:0}"
CURRENT_XAUTHORITY="${XAUTHORITY:-$HOME/.Xauthority}"
CURRENT_WAYLAND="${WAYLAND_DISPLAY:-}"
CURRENT_XDG_RUNTIME="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"

echo ""
echo "Detected display environment:"
echo "  DISPLAY=$CURRENT_DISPLAY"
echo "  XAUTHORITY=$CURRENT_XAUTHORITY"
[ -n "$CURRENT_WAYLAND" ] && echo "  WAYLAND_DISPLAY=$CURRENT_WAYLAND"
echo ""

# Create the service file
cat > ~/.config/systemd/user/focusvault.service << EOF
[Unit]
Description=FocusVault - Encrypted File Vault with Telegram Mini App
After=network-online.target graphical-session.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=${SCRIPT_DIR}
ExecStart=${STARTUP_SCRIPT}
Restart=on-failure
RestartSec=10
# Display configuration captured at install time
Environment=DISPLAY=${CURRENT_DISPLAY}
Environment=XAUTHORITY=${CURRENT_XAUTHORITY}
Environment=XDG_RUNTIME_DIR=${CURRENT_XDG_RUNTIME}
Environment=PATH=/usr/local/bin:/usr/bin:/bin:${HOME}/.local/bin:${HOME}/.npm-global/bin
EOF

# Add Wayland support if running under Wayland
if [ -n "$CURRENT_WAYLAND" ]; then
    sed -i "/XDG_RUNTIME_DIR/a Environment=WAYLAND_DISPLAY=${CURRENT_WAYLAND}" ~/.config/systemd/user/focusvault.service
fi

# Complete the service file
cat >> ~/.config/systemd/user/focusvault.service << EOF
TimeoutStopSec=30

[Install]
WantedBy=default.target
EOF

echo "Service file created at ~/.config/systemd/user/focusvault.service"

# Reload systemd
systemctl --user daemon-reload

# Enable the service
systemctl --user enable focusvault.service

# Create toggle script
mkdir -p ~/.local/bin
cat > ~/.local/bin/toggle-focusvault.sh << 'EOF'
#!/bin/bash
# Toggle FocusVault window visibility
# Sends SIGUSR1 to the electron process to toggle show/hide

# Find the main electron process (the one without --type= flag)
PID=$(pgrep -f "electron/dist/electron \." | head -1)

if [ -n "$PID" ]; then
    kill -SIGUSR1 "$PID"
else
    echo "FocusVault is not running"
fi
EOF

chmod +x ~/.local/bin/toggle-focusvault.sh

echo ""
echo "=========================================="
echo "   Installation Complete!"
echo "=========================================="
echo ""
echo "Commands:"
echo "  Start now:    systemctl --user start focusvault"
echo "  Stop:         systemctl --user stop focusvault"
echo "  Status:       systemctl --user status focusvault"
echo "  View logs:    journalctl --user -u focusvault -f"
echo "  Disable:      systemctl --user disable focusvault"
echo ""
echo "Toggle script installed at: ~/.local/bin/toggle-focusvault.sh"
echo ""
echo "Add this to your Hyprland config for Super+B toggle:"
echo "  bind = SUPER, B, exec, ~/.local/bin/toggle-focusvault.sh"
echo ""
echo "The service will auto-start on login."
echo ""
