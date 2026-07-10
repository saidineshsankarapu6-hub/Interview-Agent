# Self-hosted TURN (coturn) for room voice

The multiplayer Group-Discussion room uses WebRTC mesh audio. When two
participants can't reach each other directly (symmetric NAT / mobile carriers /
strict firewalls), their audio must be relayed by a **TURN** server. The free
public `openrelay` relay is shared and congested — that's the main reason peer
voice sounds thin or choppy. Running your own coturn on the VPS fixes that.

> TURN carries **raw UDP to the VPS public IP (37.27.53.14)** — it does **not**
> go through the Cloudflare tunnel. So the apps point straight at the IP, and you
> must open the firewall ports below. (Your `/api` + WebSockets stay on the
> tunnel as before; only the audio relay uses the IP.)

---

## 1. Install coturn

On the VPS (Ubuntu/Debian):

```bash
sudo apt update
sudo apt install -y coturn
```

Enable the service:

```bash
sudo sed -i 's/#TURNSERVER_ENABLED=1/TURNSERVER_ENABLED=1/' /etc/default/coturn
```

## 2. Configure

Replace `/etc/turnserver.conf` with this (back up the original first):

```bash
sudo cp /etc/turnserver.conf /etc/turnserver.conf.bak
sudo tee /etc/turnserver.conf >/dev/null <<'EOF'
# Listen on all interfaces, standard TURN/STUN port
listening-port=3478

# Public IP of the VPS (clients connect here). 'relay-ip' = same box.
external-ip=37.27.53.14
relay-ip=37.27.53.14

# Long-term credential auth (username:password below).
lt-cred-mech
realm=interviewcoach

# >>> CHANGE THIS PASSWORD <<< — must match the app configs.
user=coach:CHANGE-ME-turn-password

# UDP relay port range that coturn hands out for media.
min-port=49160
max-port=49200

# Hygiene / hardening
no-tcp-relay
no-multicast-peers
stale-nonce=600
fingerprint
no-cli

# Quieter logs (optional)
simple-log
log-file=/var/log/turnserver.log
EOF
```

> Keep the relay range small (49160–49200 = ~40 simultaneous streams, plenty for
> small rooms) so you only open a few firewall ports.

## 3. Open the firewall

**Hetzner Cloud firewall** (in the console) — add inbound rules:

| Protocol | Port range     | Purpose            |
| -------- | -------------- | ------------------ |
| TCP      | 3478           | TURN/STUN control  |
| UDP      | 3478           | TURN/STUN control  |
| UDP      | 49160-49200    | TURN media relay   |

And on the box itself (if `ufw` is active):

```bash
sudo ufw allow 3478/tcp
sudo ufw allow 3478/udp
sudo ufw allow 49160:49200/udp
```

## 4. Start it

```bash
sudo systemctl restart coturn
sudo systemctl enable coturn
sudo systemctl status coturn --no-pager
```

Watch the log while testing: `sudo tail -f /var/log/turnserver.log`

## 5. Verify the relay works

From your laptop, use the WebRTC Trickle-ICE tester:
<https://webrtc.github.io/samples/src/content/peerconnection/trickle-ice/>

- ICE server: `turn:37.27.53.14:3478?transport=udp`
- Username: `coach`  ·  Password: your password
- Click **Add Server**, then **Gather candidates**.

✅ You should see at least one candidate of type **`relay`**. If you only get
`host`/`srflx` and no `relay`, the ports aren't open or the password is wrong.

---

## 6. Point the apps at it

Set the **same** username/password in three places:

1. **coturn** — `user=coach:<password>` in `/etc/turnserver.conf` (above).
2. **Web** — `apps/web/.env`:
   ```
   VITE_TURN_URL=turn:37.27.53.14:3478?transport=udp,turn:37.27.53.14:3478?transport=tcp
   VITE_TURN_USERNAME=coach
   VITE_TURN_CREDENTIAL=<password>
   ```
   Then **rebuild**: `cd apps/web && npm run build` (env is baked in at build time)
   and redeploy `dist/`.
3. **Mobile** — `apps/mobile/lib/config.dart`:
   ```dart
   static const String turnHost = '37.27.53.14';
   static const String turnUsername = 'coach';
   static const String turnCredential = '<password>';
   ```
   Then rebuild the APK.

Once `VITE_TURN_URL` is set (web) and the password is no longer the placeholder
(mobile), the apps **drop the free public relay** and use only your coturn + STUN.

---

## Optional: TLS (turns://) on 5349

Plain `turn:` over UDP/TCP is fine and lowest-latency. If a corporate network
blocks everything except 443, add a TLS listener (needs a cert — easiest with a
domain pointing at the IP, e.g. a DuckDNS name + certbot):

```
tls-listening-port=5349
cert=/etc/letsencrypt/live/<domain>/fullchain.pem
pkey=/etc/letsencrypt/live/<domain>/privkey.pem
```

…and add `turns:<domain>:5349?transport=tcp` to the app TURN URLs. Not required
for the common case.
