# Security design

FocusVault keeps a todo list (not secret: only your own devices can reach it) next to a file
vault (secret: encrypted, behind a password). This document describes what is protected, how,
and what is not.

## Threat model

| Threat | Covered | How |
|---|---|---|
| Someone on the internet | ✅ | The server binds to `127.0.0.1`. Other devices reach it only through `tailscale serve`, i.e. devices logged in to your tailnet. |
| A malicious web page open in your browser | ✅ | Host allowlist (DNS rebinding), cross-site request blocking (CSRF), SameSite=Strict cookies, CSP. |
| A malicious file you open in the vault (HTML, SVG, PDF) | ✅ | Active types are served as `text/plain`; API responses are sandboxed by CSP; pdf.js runs without `eval`. |
| Someone who copies the data folder or a backup | ⚠️ partly | File **contents** and thumbnails are encrypted. File **metadata** is not yet (see [Known limitations](#known-limitations)). |
| Password guessing | ✅ | scrypt (~0.2 s per guess) and exponential back-off after 5 wrong attempts. |
| Someone with access to your unlocked, logged-in machine | ❌ | Out of scope: lock the vault (Ctrl+Shift+L) when you walk away. |

## Network and requests (`server/security.js`)

- **Host allowlist.** Requests whose `Host` is not localhost, `*.ts.net` or a configured name get
  `421`. This blocks DNS-rebinding attacks, where a web page makes your browser talk to
  `127.0.0.1` under the attacker's hostname.
- **Cross-site request blocking.** Todos and settings need no password in private mode, so without
  this a plain HTML form on any website could change them through your browser. Every
  POST/PUT/PATCH/DELETE to `/api` must carry `Sec-Fetch-Site: same-origin` (or, in browsers too old
  to send it, a matching `Origin`); otherwise it gets `403`. Only real JSON or multipart bodies
  are accepted at all.
- **Content-Security-Policy.** The UI may run scripts only from its own origin
  (`script-src 'self'`, no inline scripts). API responses carry `default-src 'none'; sandbox`, so a
  decrypted file opened directly in a tab cannot run anything. The only HTML page under `/api`, the
  Google sign-in callback, uses a per-response nonce.
- Also: `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, frame restrictions,
  `Permissions-Policy`, and `Cache-Control: no-store` on every API response. The service worker
  never caches `/api/*`.
- **This PC only.** The local file picker and import-from-path accept only requests made directly
  on this machine, never through Tailscale.

The test suite checks these: `test/smoke.sh` sends cross-site form posts and checks the headers;
the headless-Chrome tests fail on any CSP violation.

## Vault encryption (`server/auth.js`, `server/blobstore.js`)

```
vault password ──scrypt (N=2^16, r=8)──▶ key-encryption key
                                              │ AES-256-GCM
                                              ▼
                     random 256-bit data key (stored only wrapped, in vault.sqlite)
                                              │ HKDF-SHA256(salt = blob name)
                                              ▼
                     per-file key ──▶ file content and thumbnail, chunked AES-256-GCM
```

- **Key wrapping.** The data key is random and never derived from the password. Changing the
  password re-wraps that one key; no file is re-encrypted. A wrong password fails the GCM tag
  check, so no password hash is stored at all.
- **Chunked authenticated encryption.** Each file is split into 256 KiB chunks, each sealed with
  AES-256-GCM and a unique nonce (random 8-byte base + chunk index). The 32-byte header (format,
  chunk size, plaintext size, nonce base) is the additional authenticated data of every chunk, so
  truncating, reordering or swapping chunks between files is detected. Any byte range can be
  decrypted on its own, which is how videos stream and seek (HTTP Range) without ever writing
  plaintext to disk.
- **Key lifetime.** The data key is in memory only while at least one vault session is open.
  Locking the last session (or 12 h of inactivity) overwrites it with zeros.
- **Legacy vaults.** Vaults created before key wrapping used a PBKDF2-derived key. They are
  upgraded on the first successful unlock, without re-encrypting files.

## Sessions and authentication

- Vault sessions: 256-bit random tokens in an HttpOnly, SameSite=Strict cookie (`Secure` over
  HTTPS), kept in server memory only, so a restart signs everyone out.
- Rate limiting: after 5 wrong passwords (or PINs), each further attempt waits 5 s, doubling up to
  15 min. The counter is global, because only your own devices can reach the server.
- **Private files** are hidden behind a 4-digit PIN. The PIN hides them in the UI; it is not
  an extra layer of encryption (they use the same data key as everything else).
- Hosted ("public") mode adds an app account (scrypt-hashed) in front of everything; the first
  account can only be created with a one-time setup code printed to the server log.

## Desktop shell

The Electron window runs with `contextIsolation`, `sandbox`, no Node integration and no preload.
It only loads the local server and opens external links in your default browser.

## Known limitations

- **Vault metadata is not encrypted.** File names, types, sizes, dates and the private flag are
  stored in plain text in `vault.sqlite`. Someone with the data folder cannot read your files, but
  can see what they are called. Encrypting this metadata with the data key is the next planned
  change.
- Todos, calendar entries and settings are stored unencrypted by design.
- Vault files are protected only as well as your password: there is no recovery, and a weak
  password can be guessed offline from a copy of `vault.sqlite`.

## Reporting a vulnerability

Please report security problems privately through GitHub's
[private vulnerability reporting](https://github.com/KarWah/focusvault/security/advisories/new)
rather than in a public issue. Include what you found, how to reproduce it and what an attacker
could do with it.
