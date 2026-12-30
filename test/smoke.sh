#!/usr/bin/env bash
# API regression test against a fresh legacy-format scratch vault (on disk, not in /tmp).
# Usage: test/smoke.sh [port]
set -u
P=${1:-3990}
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
D="${FOCUSVAULT_TEST_DIR:-$HOME/.cache/focusvault-dev}/smoke-$P"
mkdir -p "$D"
node "$ROOT/test/fixtures/make-legacy-vault.js" "$D/data" >/dev/null
FOCUSVAULT_DATA_DIR="$D/data" PORT=$P node "$ROOT/server/index.js" > "$D/server.log" 2>&1 & SP=$!
trap 'kill $SP 2>/dev/null; rm -rf "$D"' EXIT
for _ in $(seq 30); do curl -s "http://127.0.0.1:$P/api/health" >/dev/null && break; sleep 0.2; done
B=http://127.0.0.1:$P/api; J='-H Content-Type:application/json'; CK="-b $D/ck -c $D/ck"; fail=0
check(){ if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: got '$2' want '$3'"; fail=1; fi; }
code(){ curl -s -o /dev/null -w '%{http_code}' "$@"; }
check "locked files 401" "$(code $CK $B/vault/files)" 401
check "wrong pw 401" "$(code $CK $J -d '{"password":"x"}' $B/vault/unlock)" 401
check "unlock" "$(curl -s $CK $J -d '{"password":"correct horse"}' $B/vault/unlock)" '{"ok":true}'
sleep 1
check "legacy content" "$(curl -s $CK $B/vault/files/abc/content | cmp - "$D/data/plain.bin" && echo same)" same
check "range 206" "$(code $CK -H 'Range: bytes=10-20' $B/vault/files/abc/content)" 206
check "client" "$(curl -s $B/client)" '{"local":true}'
check "todo create" "$(code $J -d '{"title":"t","dueDate":"2030-01-01"}' $B/todos)" 201
check "todo bad date" "$(code $J -d '{"title":"t","dueDate":"1/1"}' $B/todos)" 400
check "event create" "$(code $J -d '{"title":"e","date":"2030-01-01"}' $B/events)" 201
check "theme get" "$(code $CK $B/vault/theme)" 200
check "assets" "$(code $CK $B/vault/assets)" 200
check "csrf text/plain" "$(code -H 'Content-Type: text/plain' -d '{}' $B/todos)" 415
check "csrf multipart form" "$(code -H 'Sec-Fetch-Site: cross-site' -H 'Origin: https://evil.example' -F x=1 $B/todos/reschedule-overdue)" 403
check "csrf same-site" "$(code -H 'Sec-Fetch-Site: same-site' $J -d '{}' $B/vault/lock)" 403
check "csrf old browser origin" "$(code -H 'Origin: https://evil.example' -F x=1 $B/todos/reschedule-overdue)" 403
check "csrf null origin" "$(code -H 'Origin: null' $J -d '{}' $B/vault/lock)" 403
check "same-origin post ok" "$(code -H 'Sec-Fetch-Site: same-origin' -H "Origin: http://127.0.0.1:$P" $J -d '{"title":"s","dueDate":"2030-01-01"}' $B/todos)" 201
check "same-origin origin ok" "$(code -H "Origin: http://127.0.0.1:$P" $J -d '{"title":"o","dueDate":"2030-01-01"}' $B/todos)" 201
check "ui csp" "$(curl -sI http://127.0.0.1:$P/ | grep -ci "content-security-policy: default-src 'self'; script-src 'self'")" 1
check "api csp sandbox" "$(curl -sI $B/health | grep -ci 'content-security-policy:.*sandbox')" 1
check "bad host" "$(code -H 'Host: evil.com' $B/todos)" 421
check "unknown api 404" "$(code $B/nope)" 404
check "local places" "$(code $CK $B/local/places)" 200
check "change pw" "$(curl -s $CK $J -d '{"current":"correct horse","next":"another pass"}' $B/vault/password)" '{"ok":true}'
check "lock" "$(curl -s $CK $J -d '{}' $B/vault/lock)" '{"ok":true}'
check "new pw unlock" "$(curl -s $CK $J -d '{"password":"another pass"}' $B/vault/unlock)" '{"ok":true}'
if grep -qiE "error|exception" "$D/server.log"; then echo "server log:"; cat "$D/server.log"; fi
exit $fail
