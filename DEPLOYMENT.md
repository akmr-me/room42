# room42 VPS Deployment

This project can be deployed on a VPS with Docker Compose while your host
Nginx handles public traffic, the same pattern as Formly on this box.

## First Deploy

Point your domain's DNS at the server, then run:

```bash
DOMAIN=room42.example.com ./deploy.sh
```

The script will:

- create `.env.production` if it does not exist (writing `DOMAIN`, `APP_URL`,
  `ANNOUNCED_IP`, ports, and the `NEXT_PUBLIC_*` client URLs)
- auto-detect `ANNOUNCED_IP` (this server's public IP) via ifconfig.me if
  not given explicitly — override with `ANNOUNCED_IP=x.x.x.x` if the
  server has multiple IPs or sits behind something that changes the
  detected address
- build the client and server Docker images
- start both containers
- render an Nginx config, and install it automatically **only if** a
  config for this domain already exists (see "First-deploy manual step"
  below — the very first deploy needs one manual step)

The script supports both `docker compose` and `docker-compose`.

## Why this app is not a copy-paste of Formly's deploy

room42 does real-time WebRTC (mediasoup SFU + ffmpeg), which has two
requirements Formly doesn't:

1. **The server runs with `network_mode: host`, not a published port
   range.** mediasoup needs a wide UDP range (`RTC_MIN_PORT`-`RTC_MAX_PORT`,
   default 40000-49999) reachable for WebRTC media. Docker's normal
   `ports:` publishing spawns a `docker-proxy` process **per port** — for a
   10,000-port range that's ~20,000 processes. On this host (2 CPU cores,
   no swap) that exhausted memory and took Formly offline during a real
   deploy attempt. Host networking is mediasoup's own documented fix: the
   container binds ports directly on the host, no per-port proxy at all.
   **Do not change this back to a published port range**, even for a
   smaller range, without a strong reason — the failure mode is a
   whole-host memory exhaustion, not a contained error.

2. **The firewall / cloud security group must allow inbound UDP on the RTC
   port range**, to this server's public IP. Nothing in `deploy.sh` can do
   this — it needs to happen at the host/provider level, outside Docker
   entirely. WebRTC will silently fail to connect for anyone off-server
   until this is done.

## Node version

mediasoup 3.21+ has a hard `engines: {"node": ">=22"}` requirement (not
just a warning) — both Dockerfiles use `node:22-*` base images, not
`node:20-*` like Formly's. If either package.json's mediasoup dependency
is upgraded again in the future, check its engines requirement before
assuming the existing Node version still works.

## Important variables

```bash
DOMAIN=room42.example.com \
CLIENT_PORT=6000 \
SERVER_PORT=6001 \
ANNOUNCED_IP=203.0.113.10 \
RTC_MIN_PORT=40000 \
RTC_MAX_PORT=49999 \
./deploy.sh
```

**Check for port collisions before picking `CLIENT_PORT`/`SERVER_PORT`** —
defaults (3000/8000) are commonly already taken by other apps on a shared
box. Run `docker ps` and `ss -tlnp` first. `SERVER_PORT` matters more here
than on Formly: since the server uses host networking, there's no
container-level remapping — whatever port the app binds is the literal
host port, so a collision means the container fails to start
(`EADDRINUSE`), not a Docker-level conflict.

## First-deploy manual step (Nginx)

On the very first deploy for a new domain, there's no existing Nginx site
to safely fall back on, so `deploy.sh`'s attempt to `sudo cp`/`reload` will
fail in a non-interactive shell (expected — same as Formly). Run manually:

```bash
sudo cp deploy/nginx.room42.conf.template /etc/nginx/sites-available/room42.conf
# then substitute __DOMAIN__/__SERVER_PORT__/__CLIENT_PORT__, or use the
# already-rendered deploy/nginx.room42.conf from the deploy.sh run
sudo ln -sf /etc/nginx/sites-available/room42.conf /etc/nginx/sites-enabled/room42.conf
sudo nginx -t && sudo systemctl reload nginx
```

Then run Certbot for HTTPS — `sudo certbot --nginx -d room42.example.com`
configures SSL itself, no need to re-run `deploy.sh` afterward unless you
want it to also pick up the cert for its own config rendering.

## Runtime URLs

Nginx proxies one domain:

- `/` to the Next.js client
- `/socket.io/` to the Express + Socket.io signaling server (needs
  websocket upgrade headers — already in the rendered config)
- `/hls/` to the combined HLS stream Express serves as static files

The actual WebRTC media (RTP/RTCP/ICE/DTLS) does **not** go through Nginx
at all — it's raw UDP directly between each browser and this server's
public IP on the RTC port range.

## Useful commands

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml ps
docker compose --env-file .env.production -f docker-compose.prod.yml logs -f
docker compose --env-file .env.production -f docker-compose.prod.yml restart
docker compose --env-file .env.production -f docker-compose.prod.yml down
```

To redeploy after pulling code changes:

```bash
git pull
DOMAIN=room42.example.com CLIENT_PORT=6000 SERVER_PORT=6001 ./deploy.sh
```

Nginx and the cert don't need to be touched again once they're set up —
redeploys only rebuild and restart the containers.
