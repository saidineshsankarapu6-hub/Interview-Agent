# Deploying with HTTPS (so the microphone works)

The mic is blocked on `http://` because browsers only allow `getUserMedia` in a
**secure context** (HTTPS or `localhost`). This guide puts **Caddy** in front of
the app to serve everything over HTTPS on one origin.

Final architecture:

```
Browser ──HTTPS/WSS──► Caddy (:443) ──► UI static files (apps/web/dist)
                                  └────► /api, /ws → FastAPI (127.0.0.1:8014)
```

Run all commands on the server (`37.27.53.14`).

---

## 1. Get a domain (Option A — recommended, no browser warnings)

1. Go to https://www.duckdns.org, sign in, create a subdomain (e.g. `myinterview`).
2. Set its IP to `37.27.53.14`. You now have `myinterview.duckdns.org`.
3. In `Caddyfile`, replace `your-name.duckdns.org` with `myinterview.duckdns.org`.

> No domain? Use **Option B** in the `Caddyfile` (bare IP + self-signed cert).
> It works but shows a one-time browser warning you click through.

---

## 2. Build the UI (point it at your HTTPS origin)

The UI reads its backend URL from `VITE_API_URL` at build time. Set it to your
HTTPS origin so it uses `https://…` and `wss://…`:

```bash
cd apps/web
# Option A:
VITE_API_URL=https://myinterview.duckdns.org npm run build
# Option B (bare IP):
# VITE_API_URL=https://37.27.53.14 npm run build
```

This produces `apps/web/dist`. Copy the project to `/opt/interview-agent` (or edit
the `root` path in the `Caddyfile` to wherever `apps/web/dist` lives).

---

## 3. Run the backend (bound to localhost — Caddy reaches it)

```bash
cd apps/server
python -m venv .venv && source .venv/bin/activate   # first time
pip install -r requirements.txt
# keep it private; only Caddy proxies to it:
uvicorn app.main:app --host 127.0.0.1 --port 8014
```

Make sure `apps/server/.env` has `GROQ_API_KEY`. (If you run the backend on a
different port, change `127.0.0.1:8014` in the `Caddyfile` to match.)

Run it persistently with a process manager (systemd / pm2 / `nohup … &`).

---

## 4. Install and run Caddy

```bash
# Debian/Ubuntu:
sudo apt install -y debian-keyring debian-archive-keyring apt-transport-https
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo apt update && sudo apt install caddy

# Run with our Caddyfile:
sudo caddy run --config /opt/interview-agent/Caddyfile
# (or: sudo caddy start … to run in background)
```

Open the firewall for HTTPS:

```bash
sudo ufw allow 443/tcp
sudo ufw allow 80/tcp     # needed for Let's Encrypt certificate issuance
```

---

## 5. Open the site

Visit **https://myinterview.duckdns.org** (Option A) or **https://37.27.53.14**
(Option B → accept the certificate warning once). The browser will now prompt for
mic permission and the interview works.

---

## Notes
- You no longer expose the backend port publicly — only 443 (Caddy). You can
  close the old `:8014`/`:8017` ports in the firewall.
- WebSockets are proxied automatically by Caddy; no extra config needed.
- To update the app: rebuild the UI (step 2) and restart the backend.
