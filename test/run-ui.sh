#!/usr/bin/env bash
# Headless-Chrome UI tests, each against its own scratch server. Needs google-chrome-stable and
# a built dist/ (npm run build). Usage: test/run-ui.sh
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BASE="${FOCUSVAULT_TEST_DIR:-$HOME/.cache/focusvault-dev}/ui-$$"
mkdir -p "$BASE"
PIDS=()
trap 'kill "${PIDS[@]}" 2>/dev/null; rm -rf "$BASE"' EXIT

serve() { # serve <name> <port>: start a server on a fresh data dir and wait until it answers
  mkdir -p "$BASE/$1"
  FOCUSVAULT_DATA_DIR="$BASE/$1" PORT=$2 node "$ROOT/server/index.js" > "$BASE/$1.log" 2>&1 & PIDS+=($!)
  for _ in $(seq 50); do curl -s "http://127.0.0.1:$2/api/health" >/dev/null && return 0; sleep 0.2; done
  echo "server $1 did not start"; cat "$BASE/$1.log"; exit 1
}

# The tests drive Chrome over these DevTools ports. If one is taken (e.g. a Chrome left over from
# an aborted run), the test would silently drive that stale browser instead of a fresh one.
for port in 9374 9375; do
  if curl -s "http://127.0.0.1:$port/json/version" >/dev/null; then
    echo "port $port is already in use (leftover headless Chrome?): stop it first"; exit 1
  fi
done

fail=0
serve back 3996
node "$ROOT/test/ui/back-button.mjs" "$BASE/back" http://127.0.0.1:3996 || fail=1

serve pdf 3997
node "$ROOT/test/fixtures/make-pdf.js" "$BASE/x.pdf" >/dev/null
node "$ROOT/test/ui/pdf-viewer.mjs" "$BASE/pdf" http://127.0.0.1:3997 "$BASE/x.pdf" || fail=1

exit $fail
