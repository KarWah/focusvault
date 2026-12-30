# Deploying FocusVault

FocusVault is one Node process (`server/index.js`) plus a data folder (SQLite + encrypted blobs).
There are two ways to run it.

| | Private (default) | Hosted ("public mode") |
|---|---|---|
| Where | Your PC / home server | A VPS or any always-on machine |
| Reachable from | This machine + your Tailscale devices | Anywhere, via your domain (HTTPS) |
| Login | None for todos (only your devices can connect); vault password for the vault | App account (username + password) for everything, plus the vault password |
| Needs the PC on | Yes (unless the home server is always on) | No |
| Setup | `install-service.sh` or auto-deploy (below) + `tailscale serve --bg 3000` | Docker Compose below |

## Auto-deploy on your own PC (continuous deployment)

Instead of running the server from your working copy, it can run from a deploy folder that
follows a branch on GitHub. Every push to `main` then reaches the server within about 5 minutes,
but only after it has built and passed the tests on the machine itself.

```
git push ──▶ GitHub (CI: lint, audit, build, tests)
                │
                ▼  every 5 min, focusvault-deploy.timer on your PC pulls (no inbound access needed)
   ~/.local/share/focusvault/
     repo.git/            bare clone
     releases/<sha>/      npm ci → build → npm test, in isolation from the live app
     current ──▶ releases/<sha>     atomic switch, then `systemctl --user restart focusvault`
```

Each run of `deploy/autodeploy.sh`:

1. Fetches the branch. Nothing new: exits.
2. Exports the commit into `releases/<sha>/`, runs `npm ci`, `npm run build` and `npm test` there.
   If any step fails, nothing changes and the commit is marked as failed (not retried).
3. Snapshots `vault.sqlite` (with `VACUUM INTO`, safe while the server runs) and the Google sync
   secret into `~/.local/state/focusvault/backups/` (the newest 10 are kept). Vault blobs are not
   copied: back them up separately (see [SETUP.md](SETUP.md#data--backups)).
4. Points `current` at the new release and restarts the service.
5. Waits for `/api/health` to report the new commit. If it doesn't within 30 s, it switches back
   to the previous release, restarts again and marks the commit as failed.

The newest 3 releases are kept, so a manual rollback is `ln -sfn releases/<sha> current` plus a
restart.

### Setup

```bash
deploy/install-autodeploy.sh                 # default: this repo's origin as https, branch main
systemctl --user daemon-reload
systemctl --user restart focusvault          # now runs from ~/.local/share/focusvault/current
systemctl --user enable --now focusvault-deploy.timer
```

The installer clones the repo, does the first build and installs the units. It does not restart
or enable anything; it saves your previous `focusvault.service` as
`focusvault.service.before-autodeploy`.

**Private repo:** the timer has no access to your SSH agent, so use a read-only deploy key:

```bash
ssh-keygen -t ed25519 -N '' -f ~/.ssh/focusvault_deploy -C focusvault-deploy
# GitHub → repo → Settings → Deploy keys → add ~/.ssh/focusvault_deploy.pub (read-only)
FOCUSVAULT_DEPLOY_SSH_KEY=~/.ssh/focusvault_deploy deploy/install-autodeploy.sh git@github.com:<you>/<repo>.git
```

### Day to day

```bash
journalctl --user -u focusvault-deploy -f    # deploy log
systemctl --user start focusvault-deploy     # deploy now instead of waiting
cat ~/.local/share/focusvault/failed         # commit that failed (its build log is next to releases/)
rm ~/.local/share/focusvault/failed          # retry it, e.g. after a network error during npm ci
curl -s http://127.0.0.1:3000/api/health     # {"ok":true,"revision":"<sha>"}
```

The timer runs the copy of `autodeploy.sh` the installer put in the deploy folder, so a commit can
never break the deploy mechanism itself. Re-run the installer after changing the script.

## Hosted with Docker Compose (VPS)

Requirements: a small Linux VPS (1 vCPU / 1 GB RAM is plenty — the server uses ~80–150 MB),
Docker with the compose plugin, and a domain/subdomain whose DNS A (and AAAA) record points at it.

```bash
git clone <your repo> focusvault && cd focusvault
cp .env.example .env            # set DOMAIN=vault.example.com
docker compose up -d --build
docker compose logs focusvault | grep "setup code"
```

Open `https://vault.example.com`, enter the setup code, and create your account (the code is
needed so nobody who stumbles on a fresh deployment can claim it). Then use the todo side as
normal; the vault password is set the first time you open the vault (Ctrl+Shift+L or
long-press the brand).

Caddy obtains and renews the TLS certificate automatically. The compose file caps the app at
450 MB of RAM.

**Updating:** `git pull && docker compose up -d --build`. Data lives in the `focusvault-data`
volume and survives rebuilds.

**Backups:** back up the volume (it is already encrypted for vault files; todos/settings are in
plain SQLite):
```bash
docker run --rm -v focusvault_focusvault-data:/data -v "$PWD":/backup busybox \
  tar czf /backup/focusvault-$(date +%F).tgz -C /data .
```

**Moving your existing data:** stop the local service, copy `~/.config/focusvault/vault.sqlite`
and `vault_blobs/` into the volume (e.g. `docker cp`), make sure they are owned by uid 1000, start
the container. The same vault password keeps working.

### Without Docker
Any machine with Node ≥ 22.5 and a reverse proxy that terminates HTTPS:
```bash
npm ci && npm run build
FOCUSVAULT_PUBLIC=1 FOCUSVAULT_ALLOWED_HOSTS=vault.example.com \
FOCUSVAULT_TRUST_PROXY=loopback node server/index.js
```
and proxy `https://vault.example.com` → `http://127.0.0.1:3000` (Caddy, nginx, or
`cloudflared` tunnel). Run it under systemd like `focusvault.service`.

## Configuration (environment variables)

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `3000` | Listen port |
| `FOCUSVAULT_HOST` | `127.0.0.1` (`0.0.0.0` in public mode) | Listen address |
| `FOCUSVAULT_PUBLIC` | off | `1` = require app login for everything; disables the local file picker |
| `FOCUSVAULT_ALLOWED_HOSTS` | – | Comma-separated host names the server answers to (required in public mode) |
| `FOCUSVAULT_TRUST_PROXY` | `loopback` | Which peers may set `X-Forwarded-*` (Express "trust proxy" syntax) |
| `FOCUSVAULT_DATA_DIR` | `~/.config/focusvault` | SQLite DB + encrypted blobs |
| `FOCUSVAULT_SETUP_CODE` | random, printed once | Fix the first-run setup code instead |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | – | Google Calendar sync (or enter them in Settings) |

## Security model — read before hosting

- **At rest:** every vault file and thumbnail is encrypted with AES-256-GCM in 256 KB chunks
  under a random 256-bit data key. The data key is wrapped with a key derived from your vault
  password using scrypt. A stolen disk or backup reveals no vault content without the password.
  Todos, notes and settings are **not** encrypted (they are plain SQLite).
- **In use:** decryption happens on the server. While the vault is unlocked, the data key is in
  the server's memory, so whoever controls the host (you, or a VPS provider with hypervisor
  access) could in principle read it. If that matters, host it on hardware you own (home server
  or Raspberry Pi + Tailscale) instead of a rented VPS. True end-to-end encryption (decrypting in
  the browser) would remove this, at the cost of a much bigger client.
- **Access:** app login (scrypt-hashed, sessions in HttpOnly SameSite=Strict Secure cookies,
  30 days), separate vault password with idle expiry (12 h), private-files PIN checked
  server-side, exponential back-off on wrong passwords/PINs, Host allowlist, JSON-only request
  bodies (CSRF), no plaintext temp files outside the data dir.
- **Each installation is independent:** the repository contains no passwords or keys. Salts,
  the wrapped data key, the server secret (used to encrypt the Google refresh token) and VAPID
  push keys are generated on first run and stored only in the data folder.

## Which host?

- **Cheapest always-on:** a €4–6/month VPS (Hetzner, Netcup, DigitalOcean…). Easiest; see the
  trust note above.
- **Most private:** a Raspberry Pi / old laptop at home running the private mode + Tailscale.
  Nothing is exposed to the internet; only your devices can reach it.
- **Free tiers** (Oracle Cloud Always Free, Fly.io with a volume) work with the Docker image but
  are less predictable.
