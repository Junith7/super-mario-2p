#!/data/data/com.termux/files/usr/bin/bash
# Termux Game List Launcher for Super Mario 2P (Render)
# Replace the URL below with your deployed Render app URL!

RENDER_URL="${1:-https://your-super-mario-2p.onrender.com}"

echo "🍄 Launching Super Mario Bros 2P Online..."
echo "URL: $RENDER_URL"

if command -v termux-open-url >/dev/null 2>&1; then
  termux-open-url "$RENDER_URL"
else
  am start -a android.intent.action.VIEW -d "$RENDER_URL" >/dev/null 2>&1
fi
