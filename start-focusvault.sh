#!/bin/bash

# FocusVault Startup Script
# Starts ngrok, backend server, and electron app in sequence

set -e

cd "$(dirname "$0")"

echo "=========================================="
echo "   Starting FocusVault"
echo "=========================================="
echo ""

# Cleanup function to kill all child processes on exit
cleanup() {
    echo ""
    echo "Shutting down FocusVault..."
    kill $(jobs -p) 2>/dev/null
    exit 0
}

trap cleanup SIGINT SIGTERM

# 1. Start ngrok tunnel
echo "[1/3] Starting ngrok tunnel..."
npx ngrok http --domain=chasmy-dina-sejant.ngrok-free.dev 3000 &
NGROK_PID=$!

# Wait for ngrok to be ready (check API)
echo "Waiting for ngrok to initialize..."
for i in {1..30}; do
    if curl -s http://127.0.0.1:4040/api/tunnels | grep -q "public_url"; then
        NGROK_URL=$(curl -s http://127.0.0.1:4040/api/tunnels | grep -o '"public_url":"[^"]*"' | head -1 | cut -d'"' -f4)
        echo "ngrok ready: $NGROK_URL"
        break
    fi
    sleep 1
done

if [ -z "$NGROK_URL" ]; then
    echo "Error: ngrok failed to start"
    exit 1
fi

# 2. Start backend server
echo ""
echo "[2/3] Starting backend server..."
npm run start &
SERVER_PID=$!

# Wait for server to be ready
echo "Waiting for server to initialize..."
for i in {1..30}; do
    if curl -s http://127.0.0.1:3000 > /dev/null 2>&1; then
        echo "Server ready on port 3000"
        break
    fi
    sleep 1
done

# 3. Start Electron app
echo ""
echo "[3/3] Starting Electron app..."
npm run electron &
ELECTRON_PID=$!

echo ""
echo "=========================================="
echo "   FocusVault is running!"
echo "=========================================="
echo ""
echo "ngrok URL: $NGROK_URL"
echo ""
echo "Press Ctrl+C to stop all services"
echo ""

# Wait for any process to exit
wait
