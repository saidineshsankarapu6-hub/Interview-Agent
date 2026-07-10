# Backend HTTPS via Cloudflare Tunnel

Replaces DuckDNS + Caddy. Cloudflare gives managed HTTPS on `api.yourdomain.com`
that forwards to your backend on `localhost:8016` — no certificates, no open
ports, WebSocket-capable, with Cloudflare's edge in front.

```
Vercel UI (HTTPS) ──► Cloudflare edge (HTTPS/WSS) ──tunnel──► localhost:8016 (FastAPI)
```

Replace `yourdomain.com` / `api.yourdomain.com` with your real domain everywhere below.

---

## 1. Put your domain on Cloudflare
1. Sign in at https://dash.cloudflare.com → **Add a site** → enter `yourdomain.com`.
2. Cloudflare gives you two **nameservers**. Set them at your domain registrar
   (replace the existing nameservers). Wait for Cloudflare to show "Active"
   (minutes to a few hours).

## 2. Install cloudflared on the server
```bash
curl -L https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64.deb -o cloudflared.deb
sudo dpkg -i cloudflared.deb
cloudflared --version
```

## 3. Authenticate + create the tunnel
```bash
cloudflared tunnel login          # opens a URL; pick yourdomain.com to authorize
cloudflared tunnel create interview
```
`create` prints a **Tunnel ID** (UUID) and writes credentials to
`~/.cloudflared/<UUID>.json`. Note the UUID.

## 4. Config file
Create `~/.cloudflared/config.yml`:
```yaml
tunnel: <UUID>
credentials-file: /home/fisec/.cloudflared/<UUID>.json

ingress:
  # api.yourdomain.com -> your FastAPI backend (handles /api and /ws)
  - hostname: api.yourdomain.com
    service: http://localhost:8016
  - service: http_status:404
```

## 5. Point DNS at the tunnel
```bash
cloudflared tunnel route dns interview api.yourdomain.com
```
This creates a proxied CNAME so `api.yourdomain.com` resolves to the tunnel.

## 6. Run it (as a service, so it survives reboots)
```bash
sudo cloudflared service install
sudo systemctl enable --now cloudflared
sudo systemctl status cloudflared --no-pager   # should be active (running)
```
> `service install` reads `~/.cloudflared/config.yml`. If it doesn't pick it up,
> copy it: `sudo cp ~/.cloudflared/config.yml /etc/cloudflared/config.yml` and
> `sudo systemctl restart cloudflared`.

## 7. Make sure the backend is running on localhost:8016
```bash
cd ~/voice_agent/apps/server && source .venv/bin/activate
nohup uvicorn app.main:app --host 127.0.0.1 --port 8016 > uvicorn.log 2>&1 &
```
(You can now **stop Caddy** — it's no longer needed: `sudo systemctl stop caddy && sudo systemctl disable caddy`.)

## 8. Verify
```bash
curl -i -X POST https://api.yourdomain.com/api/warm     # expect 200 {"ok":true}
```

## 9. Point Vercel at the new backend
In Vercel → Settings → Environment Variables, update:
```
VITE_API_URL = https://api.yourdomain.com
```
Redeploy. Done — UI on Vercel, backend over Cloudflare HTTPS, mic + streaming work.

---

## Notes
- **WebSockets** work through Cloudflare Tunnel automatically (no extra config).
- **CORS** is already `allow_origins=["*"]`, so Vercel's origin is allowed.
- Cloudflare proxy is **on** by default (orange cloud) — keep it; that's what
  gives you HTTPS + the edge.
- Backend is no longer exposed publicly on a port — only Cloudflare reaches it.
  You can close `:8016`/`:443` in the firewall.
