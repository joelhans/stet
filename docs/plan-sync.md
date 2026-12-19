# Stet Sync

A pull request's file stays the same on every machine the writer turns
sync on: the brief, every pass, point, note and conversation, the
recording, and edits not yet committed. Joel's call, Dec 19, 2026, made
while writing the launch essay on two Macs and a Linux machine. The
decisions and the options weighed are in the
[Stet sync options](https://ampcode.com/artifacts/stet-sync-options-f46221d7-f4aa-4128-9b54-777cbee6d2a4)
artifact.

## What was decided

- **Self-hosted only.** The server lives in this repository (`apps/sync`)
  with a Dockerfile. The writer deploys it (Joel: his VPS, later ngrok).
  Nobody runs one for anyone else.
- **The server stores only ciphertext.** Every chunk is sealed with
  AES-256-GCM on the machine, and documents are named by an HMAC of the
  file's identity. The server sees ids, sizes and times.
- **PR files only.** A PR file has a name that is the same on every
  machine (owner, repo, PR number, path) and its working copy lives in
  Stet's data folder, so nothing lands in the repo the draft lives in.
  Local files do not sync.
- **No sharing, no GitHub transport.** One writer per server.
- **The keys live in Stet's settings**, not the OS keychain: the Rust
  side is unchanged.

## Setting it up

1. Deploy the server behind HTTPS with a long random token:

   ```sh
   docker build -f apps/sync/Dockerfile -t stet-sync .
   docker run -d --restart unless-stopped -p 8080:8080 -v stet-sync:/data \
     -e STET_SYNC_TOKEN="$(openssl rand -base64 32)" stet-sync
   ```

2. On the first machine, Settings ▸ Sync ▸ Or set up your first computer:
   the server's address and the token. Turn on checks the server and makes
   the secret. Save.
3. Copy setup code there, and on each other machine paste it under Join
   from another computer. Save.
4. Open the PR file (File ▸ Open PR…) on each machine once. From then on it
   opens as the last machine left it, and the footer says whether it has
   synced.

Lose the setup code and every machine, and what the server holds cannot
be read; each machine's own copy stays usable.

## Limits

- Two machines editing at the same moment merge, but a session change
  that comes in rebuilds the app's state in place, so a popover or a
  half-typed reply box may reset. Text merges character by character and
  keeps the cursor.
- A file moved on its branch (Follow the move) starts a new synced
  document under its new path; the old one stays on the server.
- Commits still go through each machine's own `gh` login. The PR record
  syncs, so a commit made on one machine is the base the others count from.
