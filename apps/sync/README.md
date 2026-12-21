# Stet Sync server

Stet Sync keeps a pull request's file the same on every computer you write on: the brief, every pass, point, note and conversation, and edits you haven't committed yet. You run this server yourself. It stores only encrypted data, because each computer encrypts everything before it sends it, and the key never leaves your computers.

You need a Linux server with Docker, and one of these for HTTPS:

- **Caddy**, with a domain name pointed at the server. Caddy gets the certificate for you.
- **ngrok**, with a domain that stays the same, such as a reserved or static domain. You don't need to open any ports.

The address has to stay the same, because every computer keeps it in its setup code.

## Set it up with an agent

On the server, start Claude Code or Codex and paste this prompt. It asks which HTTPS route you want, sets everything up, and checks it.

````text
Set up a Stet Sync server on this machine. Stet Sync is the self-hosted sync server for the Stet writing app; it stores only ciphertext. Its code and Dockerfile are in https://github.com/joelhans/stet under apps/sync (on the `sync` branch until it reaches main).

First ask me two things, then do the rest without asking unless something below says to:
1. Caddy or ngrok for HTTPS. If Caddy: the domain name, which must already point at this machine. If ngrok: the stable domain to use (a reserved or static one, since the address must never change).
2. Where to clone the repository (default ~/stet).

Then:
- Check that Docker works. If it is missing, ask before installing it.
- Clone the repository on the right branch.
- Write the token to ~/stet-sync/env as `STET_SYNC_TOKEN=<value>`, with the value from `openssl rand -base64 32` and the file readable only by me (chmod 600). If that file already exists, keep its token.
- Build the image from the repository root: `docker build -f apps/sync/Dockerfile -t stet-sync .`
- Run it as a container named stet-sync with `--restart unless-stopped`, `-p 127.0.0.1:8080:8080` (localhost only; HTTPS goes in front), `-v stet-sync:/data` (the database lives in this volume, so never delete it), and `--env-file ~/stet-sync/env`. If a stet-sync container already exists, replace the container and keep the volume.
- Caddy: install it if missing (ask first), and add a site block for the domain with `reverse_proxy localhost:8080`. If the Caddyfile already serves other sites, add the block and leave theirs alone. Reload Caddy.
- ngrok: find the agent's config with `ngrok config check` and add an endpoint for the domain that forwards to port 8080, next to any endpoints or tunnels already there, in the format the file already uses. Restart the agent the way it already runs (as a service, or by hand). If ngrok is not installed or has no authtoken, stop and tell me what is missing.

It is done when both of these pass against the public https address, not localhost:
- `curl -s https://<domain>/healthz` prints {"ok":true}
- `curl -s -o /dev/null -w '%{http_code}' -H "Authorization: Bearer <token>" https://<domain>/v1/check` prints 200

Finish by telling me the server address and the token, which I type into Settings ▸ Sync in Stet on my first computer, and the command that prints the token again later: `cut -d= -f2- ~/stet-sync/env`.
````

## Set it up by hand

Clone the code, make the token, and start the container. The container listens only on localhost, and HTTPS goes in front of it.

```sh
git clone --branch sync https://github.com/joelhans/stet.git ~/stet
cd ~/stet
mkdir -p ~/stet-sync
(umask 077 && echo "STET_SYNC_TOKEN=$(openssl rand -base64 32)" > ~/stet-sync/env)
docker build -f apps/sync/Dockerfile -t stet-sync .
docker run -d --name stet-sync --restart unless-stopped \
  -p 127.0.0.1:8080:8080 -v stet-sync:/data \
  --env-file ~/stet-sync/env stet-sync
curl -s localhost:8080/healthz
```

The last command prints `{"ok":true}`. Then put HTTPS in front with one of the two routes below.

### HTTPS with Caddy

Point a DNS record at the server first. Replace `sync.example.com` with your domain.

```sh
sudo apt install -y caddy
echo 'sync.example.com {
  reverse_proxy localhost:8080
}' | sudo tee /etc/caddy/Caddyfile
sudo systemctl reload caddy
```

If Caddy already serves other sites, add only the `sync.example.com { … }` block to your Caddyfile instead of replacing it.

### HTTPS with ngrok

Run `ngrok config check` to find the agent's config, then add an endpoint. Replace `stet-sync.example.ngrok.app` with your domain.

```yaml
endpoints:
  - name: stet-sync
    url: https://stet-sync.example.ngrok.app
    upstream:
      url: 8080
```

An older config uses `tunnels` instead:

```yaml
tunnels:
  stet-sync:
    proto: http
    addr: 8080
    domain: stet-sync.example.ngrok.app
```

If the file already has an `endpoints:` or `tunnels:` section, add this entry under it. Then restart the agent: `sudo ngrok service stop && sudo ngrok service start` if it runs as a service, or `ngrok start --all` if you run it by hand.

On ngrok's free plan, ngrok shows a warning page to requests that look like they come from a browser, and Stet's requests can get that page instead of your server. If `/healthz` works from curl but Stet says "Not synced", that is the likely cause.

### Check it

Replace the address with yours. These commands print `{"ok":true}` and `200`:

```sh
curl -s https://sync.example.com/healthz
curl -s -o /dev/null -w '%{http_code}\n' \
  -H "Authorization: Bearer $(cut -d= -f2- ~/stet-sync/env)" https://sync.example.com/v1/check
```

## Connect your computers

1. On your first computer, open Settings ▸ Sync. Under **Or set up your first computer**, enter the server's address and the token. Turn on, then Save.
2. Click **Copy setup code**. On each other computer, paste it in Settings ▸ Sync under **Join from another computer**. Turn on, then Save.
3. On each other computer, open File ▸ Open PR…. Under **Synced files** it lists every file you sync; pick one and it opens as the last computer left it, uncommitted edits and all. After that it's in Open Recent, and the footer says whether it has synced.

The setup code holds the key to everything you sync, so keep it like a password. If you lose it and every computer, nobody can read what the server holds, though each computer keeps its own copy.

## Day to day

Print the token again:

```sh
cut -d= -f2- ~/stet-sync/env
```

Update the server. The `stet-sync` volume keeps your data across rebuilds:

```sh
cd ~/stet && git pull
docker build -f apps/sync/Dockerfile -t stet-sync .
docker rm -f stet-sync
docker run -d --name stet-sync --restart unless-stopped \
  -p 127.0.0.1:8080:8080 -v stet-sync:/data \
  --env-file ~/stet-sync/env stet-sync
```

To change the token, edit `~/stet-sync/env`, run the `docker rm` and `docker run` lines again, then turn sync on again on each computer. What's already synced stays readable, because the encryption key lives on your computers, not the server.

To stop syncing a file, open File ▸ Open PR… and click the trash icon beside it under **Synced files**. Stet deletes it from the server (its text, session, and recorded sittings there), and every computer stops syncing it but keeps its own copy as an ordinary PR file with Save. To sync it again, open it and click **Sync again** in the footer.

## Running it without Docker

The server needs Node 26 and nothing else:

```sh
STET_SYNC_TOKEN=… STET_SYNC_DB=./stet-sync.db PORT=8080 node apps/sync/src/main.ts
```
