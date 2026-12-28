#!/usr/bin/env bash
# Manual / development launcher.
#   ./start-focusvault.sh            build UI if needed, run the server in the foreground
#   ./start-focusvault.sh --shell    same, plus open the desktop window
#   ./start-focusvault.sh --rebuild  force a fresh UI build first
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"

WITH_SHELL=0
REBUILD=0
for arg in "$@"; do
    case "$arg" in
        --shell)   WITH_SHELL=1 ;;
        --rebuild) REBUILD=1 ;;
        -h|--help) sed -n '2,5p' "$0"; exit 0 ;;
        *) echo "Unknown option: $arg" >&2; exit 2 ;;
    esac
done

if [ "$REBUILD" = 1 ] || [ ! -f dist/index.html ]; then
    echo "Building UI..."
    npm run build
fi

export NODE_ENV="${NODE_ENV:-production}"
export NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=192}"

if [ "$WITH_SHELL" = 1 ]; then
    # Start the window once the server answers.
    (
        for _ in $(seq 1 30); do
            curl -fsS -o /dev/null "http://127.0.0.1:${PORT:-3000}/api/client" && break
            sleep 1
        done
        ./toggle-focusvault.sh
    ) &
fi

exec node server/index.js
