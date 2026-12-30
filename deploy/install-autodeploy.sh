#!/usr/bin/env bash
# Set up pull-based auto-deploy: the FocusVault service then runs from a deploy folder that
# follows a branch of the GitHub repo, instead of from this working copy.
#
#   deploy/install-autodeploy.sh [repo-url] [branch]
#
# repo-url defaults to this checkout's origin as an https URL (works for a public repo).
# For a private repo, use the SSH URL and a read-only deploy key: FOCUSVAULT_DEPLOY_SSH_KEY=~/.ssh/focusvault_deploy
# Nothing is enabled, started or restarted: the commands to do that are printed at the end.
set -euo pipefail

SRC="$(cd "$(dirname "$(readlink -f "$0")")/.." && pwd)"
ROOT="${FOCUSVAULT_DEPLOY_ROOT:-$HOME/.local/share/focusvault}"
UNIT_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
BRANCH="${2:-main}"
URL="${1:-$(git -C "$SRC" remote get-url origin | sed -E 's#^git@github\.com:#https://github.com/#')}"
NODE_BIN="$(readlink -f "$(command -v node)")" || { echo "node not found" >&2; exit 1; }
KEY="${FOCUSVAULT_DEPLOY_SSH_KEY:-}"
[ -n "$KEY" ] && export GIT_SSH_COMMAND="ssh -i $KEY -o IdentitiesOnly=yes -o BatchMode=yes"

echo "Repo:   $URL ($BRANCH)"
echo "Folder: $ROOT"
mkdir -p "$ROOT" "$UNIT_DIR"

if [ -d "$ROOT/repo.git" ]; then
  git --git-dir="$ROOT/repo.git" remote set-url origin "$URL"
else
  git clone --quiet --bare "$URL" "$ROOT/repo.git"
fi
# The timer runs this installed copy, so a commit can never break the deploy mechanism itself.
# Re-run the installer to update it.
install -m 755 "$SRC/deploy/autodeploy.sh" "$ROOT/autodeploy.sh"

echo "First build (npm ci, build, tests); this takes a minute or two..."
FOCUSVAULT_DEPLOY_BRANCH="$BRANCH" FOCUSVAULT_DEPLOY_SKIP_RESTART=1 "$ROOT/autodeploy.sh"

# The server unit now runs from the deploy folder. Keep the previous unit next to it.
if [ -f "$UNIT_DIR/focusvault.service" ] && ! grep -q "$ROOT/current" "$UNIT_DIR/focusvault.service"; then
  cp "$UNIT_DIR/focusvault.service" "$UNIT_DIR/focusvault.service.before-autodeploy"
  echo "Saved the old unit as $UNIT_DIR/focusvault.service.before-autodeploy"
fi
sed -e "s|__REPO_DIR__|$ROOT/current|g" -e "s|__NODE__|$NODE_BIN|g" "$SRC/focusvault.service" > "$UNIT_DIR/focusvault.service"
sed -e "s|__ROOT__|$ROOT|g" -e "s|__BRANCH__|$BRANCH|g" -e "s|__PATH__|$(dirname "$NODE_BIN"):/usr/local/bin:/usr/bin:/bin|g" \
    -e "s|^__SSH_KEY_ENV__\$|${KEY:+Environment=FOCUSVAULT_DEPLOY_SSH_KEY=$KEY}|" \
    "$SRC/deploy/focusvault-deploy.service" > "$UNIT_DIR/focusvault-deploy.service"
cp "$SRC/deploy/focusvault-deploy.timer" "$UNIT_DIR/focusvault-deploy.timer"
echo "Installed: focusvault.service (runs $ROOT/current), focusvault-deploy.service, focusvault-deploy.timer"

cat <<MSG

Nothing has been restarted or enabled. To switch over:

  systemctl --user daemon-reload
  systemctl --user restart focusvault                    # now runs from $ROOT/current
  systemctl --user enable --now focusvault-deploy.timer  # check for new commits every 5 min

Useful:
  journalctl --user -u focusvault-deploy -f              # deploy log
  systemctl --user start focusvault-deploy               # deploy now instead of waiting
  systemctl --user list-timers focusvault-deploy
  rm $ROOT/failed                                         # retry a commit that failed to deploy

Undo: systemctl --user disable --now focusvault-deploy.timer, then restore
$UNIT_DIR/focusvault.service.before-autodeploy (or re-run ./install-service.sh).
MSG
