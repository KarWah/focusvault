#!/usr/bin/env bash
# FocusVault auto-deploy (pull-based continuous deployment for the systemd user service).
#
# Run by focusvault-deploy.timer every few minutes. When the deploy branch has a new commit:
#   1. export it into releases/<sha>/, then npm ci, build and npm test there (the live app is untouched)
#   2. snapshot the database (and the Google sync secret) into the backup folder
#   3. point the `current` symlink at the new release (atomic rename) and restart the service
#   4. wait for /api/health to report the new revision; if it doesn't, switch back and restart
# A commit that fails to build, test or start is remembered in `failed` and not retried.
# Nothing here needs inbound access or GitHub credentials beyond read access to the repo.
#
# Layout under $FOCUSVAULT_DEPLOY_ROOT (default ~/.local/share/focusvault):
#   repo.git/          bare clone, fetched from the remote
#   releases/<sha>/    one folder per deployed commit (the newest few are kept)
#   current            symlink -> releases/<sha>; the service runs from here
#   failed             sha of the last commit that could not be deployed
set -euo pipefail

ROOT="${FOCUSVAULT_DEPLOY_ROOT:-$HOME/.local/share/focusvault}"
BRANCH="${FOCUSVAULT_DEPLOY_BRANCH:-main}"
SERVICE="${FOCUSVAULT_SERVICE:-focusvault}"
PORT="${PORT:-3000}"
DATA_DIR="${FOCUSVAULT_DATA_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/focusvault}"
BACKUP_DIR="${FOCUSVAULT_BACKUP_DIR:-${XDG_STATE_HOME:-$HOME/.local/state}/focusvault/backups}"
RESTART="${FOCUSVAULT_DEPLOY_RESTART:-systemctl --user restart $SERVICE}"
KEEP_RELEASES=3
KEEP_BACKUPS=10
# Optional: a read-only deploy key for a private repo (see docs/DEPLOY.md).
if [ -n "${FOCUSVAULT_DEPLOY_SSH_KEY:-}" ]; then
  export GIT_SSH_COMMAND="ssh -i $FOCUSVAULT_DEPLOY_SSH_KEY -o IdentitiesOnly=yes -o BatchMode=yes"
fi

REPO="$ROOT/repo.git"
log() { echo "[autodeploy] $*"; }
die() { log "ERROR: $*"; exit 1; }

[ -d "$REPO" ] || die "$REPO not found; run deploy/install-autodeploy.sh first"
mkdir -p "$ROOT/releases"

# One run at a time (a slow build must not overlap the next timer tick).
exec 9>"$ROOT/.lock"
flock -n 9 || { log "another deploy is running"; exit 0; }

git --git-dir="$REPO" fetch --quiet --prune origin "+refs/heads/$BRANCH:refs/heads/$BRANCH"
TARGET="$(git --git-dir="$REPO" rev-parse "refs/heads/$BRANCH")"
CURRENT="$(basename "$(readlink "$ROOT/current" 2>/dev/null || echo none)")"
[ "$TARGET" = "$CURRENT" ] && exit 0
if [ "$TARGET" = "$(cat "$ROOT/failed" 2>/dev/null || true)" ]; then exit 0; fi

SHORT="${TARGET:0:7}"
SUBJECT="$(git --git-dir="$REPO" log -1 --format=%s "$TARGET")"
log "deploying $SHORT ($SUBJECT), currently ${CURRENT:0:7}"
fail() { echo "$TARGET" > "$ROOT/failed"; die "$SHORT not deployed: $*"; }

# ---- 1. build and test in a fresh release folder ----
REL="$ROOT/releases/$TARGET"
rm -rf "$REL"; mkdir -p "$REL"
git --git-dir="$REPO" archive "$TARGET" | tar -x -C "$REL"
echo "$TARGET" > "$REL/REVISION"
# Chained with && on purpose: set -e is ignored inside a subshell on the left of ||.
(
  cd "$REL" &&
  export ELECTRON_SKIP_BINARY_DOWNLOAD=1 && # the desktop shell is not part of the server
  npm ci --no-audit --no-fund --loglevel=error &&
  npm run build --silent &&
  npm test &&
  npm prune --omit=dev --no-audit --no-fund --loglevel=error
) > "$REL.log" 2>&1 || { rm -rf "$REL"; fail "build or tests failed, see $REL.log"; }
log "build and tests passed"

# ---- 2. back up the database and server secret (vault blobs are not copied: too large) ----
if [ -f "$DATA_DIR/vault.sqlite" ]; then
  B="$BACKUP_DIR/$(date +%Y%m%d-%H%M%S)-$SHORT"
  (umask 077; mkdir -p "$B"); chmod 700 "$BACKUP_DIR"
  # VACUUM INTO makes a consistent copy while the server keeps running.
  node -e 'const { DatabaseSync } = require("node:sqlite");
    new DatabaseSync(process.argv[1], { readOnly: true }).prepare("VACUUM INTO ?").run(process.argv[2]);' \
    "$DATA_DIR/vault.sqlite" "$B/vault.sqlite" || fail "database backup failed"
  [ -f "$DATA_DIR/server-secret" ] && cp -p "$DATA_DIR/server-secret" "$B/" # Google sync secret
  chmod 600 "$B"/*
  log "backup: $B"
  ls -1dt "$BACKUP_DIR"/*/ 2>/dev/null | tail -n +$((KEEP_BACKUPS + 1)) | xargs -r rm -rf
fi

# ---- 3. switch and restart ----
PREV="$(readlink "$ROOT/current" 2>/dev/null || true)"
switch_to() { ln -sfn "$1" "$ROOT/current.new" && mv -T "$ROOT/current.new" "$ROOT/current"; }
healthy() { # healthy <sha>: the server answers and runs that revision
  for _ in $(seq 60); do
    curl -fs "http://127.0.0.1:$PORT/api/health" 2>/dev/null | grep -q "\"revision\":\"$1\"" && return 0
    sleep 0.5
  done
  return 1
}
switch_to "releases/$TARGET"
if [ -n "${FOCUSVAULT_DEPLOY_SKIP_RESTART:-}" ]; then # first install: the service is not using this folder yet
  rm -f "$ROOT/failed"; log "switched to $SHORT (not restarted)"; exit 0
fi
eval "$RESTART" 9>&- || true # 9>&-: the restarted server must not inherit the deploy lock

# ---- 4. verify, or roll back ----
if healthy "$TARGET"; then
  rm -f "$ROOT/failed"
  log "deployed $SHORT"
  # keep the current release plus the newest few others
  ls -1dt "$ROOT"/releases/*/ | grep -v "/$TARGET/\$" | tail -n +"$KEEP_RELEASES" | while read -r d; do rm -rf "$d" "${d%/}.log"; done
  exit 0
fi
if [ -n "$PREV" ]; then
  switch_to "$PREV"
  eval "$RESTART" 9>&- || true # 9>&-: the restarted server must not inherit the deploy lock
  healthy "$(basename "$PREV")" && log "rolled back to $(basename "$PREV" | cut -c1-7)" || log "rollback did not come up healthy either"
fi
rm -rf "$REL"
fail "the new release did not become healthy on port $PORT"
