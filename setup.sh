#!/usr/bin/env bash
# ============================================
# Bubloo Clock — Raspberry Pi Setup Script
# Run this once after flashing Raspberry Pi OS.
# Usage: chmod +x setup.sh && sudo ./setup.sh
# ============================================

set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")" && pwd)"
PHOTO_DIR="/home/pi/cat-photos"
AUDIO_DIR="${APP_DIR}/audio"
SERVICE_NAME="bubloo-clock"
USER_NAME="${SUDO_USER:-pi}"
USER_HOME=$(eval echo "~${USER_NAME}")

echo "========================================"
echo "  Bubloo Clock — Setup"
echo "========================================"
echo ""
echo "App directory:   ${APP_DIR}"
echo "Photo directory: ${PHOTO_DIR}"
echo "User:            ${USER_NAME}"
echo ""

# ---- 1. System packages ----
echo "[1/6] Installing system packages..."
apt-get update -qq
apt-get install -y -qq \
  chromium-browser \
  unclutter \
  xdotool \
  python3 \
  > /dev/null 2>&1
echo "  Done."

# ---- 2. Create directories ----
echo "[2/6] Creating directories..."
mkdir -p "${PHOTO_DIR}"
mkdir -p "${AUDIO_DIR}"
chown "${USER_NAME}:${USER_NAME}" "${PHOTO_DIR}"
chown -R "${USER_NAME}:${USER_NAME}" "${APP_DIR}"
echo "  Photo directory: ${PHOTO_DIR}"
echo "  Audio directory: ${AUDIO_DIR}"
echo "  (Add your cat photos to ${PHOTO_DIR})"

# ---- 3. Create systemd service for the web server ----
echo "[3/6] Creating systemd service..."
cat > /etc/systemd/system/${SERVICE_NAME}.service << EOF
[Unit]
Description=Bubloo Clock Web Server
After=network.target

[Service]
Type=simple
User=${USER_NAME}
WorkingDirectory=${APP_DIR}
Environment=BUBLOO_PHOTO_DIR=${PHOTO_DIR}
ExecStart=/usr/bin/python3 ${APP_DIR}/server.py
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable ${SERVICE_NAME}
systemctl restart ${SERVICE_NAME}
echo "  Service '${SERVICE_NAME}' enabled and started."

# ---- 4. Configure Chromium kiosk autostart ----
echo "[4/6] Configuring Chromium kiosk mode..."
AUTOSTART_DIR="${USER_HOME}/.config/autostart"
mkdir -p "${AUTOSTART_DIR}"

# Kiosk launcher script
cat > "${APP_DIR}/kiosk.sh" << 'KIOSK'
#!/usr/bin/env bash
# Wait for the web server to be ready
for i in $(seq 1 30); do
  curl -s http://localhost:8080 > /dev/null 2>&1 && break
  sleep 1
done

# Disable screen blanking
xset s off
xset -dpms
xset s noblank

# Hide mouse cursor after 3 seconds of inactivity
unclutter -idle 3 -root &

# Launch Chromium in kiosk mode
chromium-browser \
  --kiosk \
  --noerrdialogs \
  --disable-infobars \
  --disable-session-crashed-bubble \
  --disable-restore-session-state \
  --disable-translate \
  --no-first-run \
  --start-fullscreen \
  --autoplay-policy=no-user-gesture-required \
  --check-for-update-interval=31536000 \
  --disable-features=TranslateUI \
  --overscroll-history-navigation=0 \
  http://localhost:8080
KIOSK
chmod +x "${APP_DIR}/kiosk.sh"

# Autostart desktop entry
cat > "${AUTOSTART_DIR}/bubloo-clock.desktop" << EOF
[Desktop Entry]
Type=Application
Name=Bubloo Clock
Exec=${APP_DIR}/kiosk.sh
X-GNOME-Autostart-enabled=true
EOF

chown -R "${USER_NAME}:${USER_NAME}" "${AUTOSTART_DIR}"
chown "${USER_NAME}:${USER_NAME}" "${APP_DIR}/kiosk.sh"
echo "  Kiosk mode configured. Chromium will auto-launch on boot."

# ---- 5. Disable screen blanking system-wide ----
echo "[5/6] Disabling screen blanking..."
# For lightdm (default on Raspberry Pi OS with desktop)
LIGHTDM_CONF="/etc/lightdm/lightdm.conf"
if [ -f "${LIGHTDM_CONF}" ]; then
  if ! grep -q "xserver-command" "${LIGHTDM_CONF}"; then
    sed -i '/^\[Seat:\*\]/a xserver-command=X -s 0 -dpms' "${LIGHTDM_CONF}"
    echo "  Screen blanking disabled via lightdm."
  fi
fi

# ---- 6. Summary ----
echo "[6/6] Setup complete!"
echo ""
echo "========================================"
echo "  Next steps:"
echo "========================================"
echo ""
echo "  1. Add cat photos to: ${PHOTO_DIR}"
echo "     (JPG, PNG, GIF, or WEBP files)"
echo ""
echo "  2. (Optional) Add a custom alarm sound:"
echo "     Copy an MP3 or WAV file to: ${AUDIO_DIR}/alarm.mp3"
echo ""
echo "  3. Reboot to start the clock:"
echo "     sudo reboot"
echo ""
echo "  Or test now by opening Chromium:"
echo "     chromium-browser --kiosk http://localhost:8080"
echo ""
echo "========================================"
