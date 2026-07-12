#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="${ROOT_DIR}/.env.production"
COMPOSE_FILE="${ROOT_DIR}/docker-compose.prod.yml"
NGINX_TEMPLATE="${ROOT_DIR}/deploy/nginx.room42.conf.template"
NGINX_RENDERED="${ROOT_DIR}/deploy/nginx.room42.conf"

DOMAIN_OVERRIDE="${DOMAIN:-}"
APP_SCHEME_OVERRIDE="${APP_SCHEME:-}"
APP_URL_OVERRIDE="${APP_URL:-}"
CLIENT_PORT_OVERRIDE="${CLIENT_PORT:-}"
SERVER_PORT_OVERRIDE="${SERVER_PORT:-}"
CLIENT_HOST_OVERRIDE="${CLIENT_HOST:-}"
SERVER_HOST_OVERRIDE="${SERVER_HOST:-}"
ANNOUNCED_IP_OVERRIDE="${ANNOUNCED_IP:-}"
RTC_MIN_PORT_OVERRIDE="${RTC_MIN_PORT:-}"
RTC_MAX_PORT_OVERRIDE="${RTC_MAX_PORT:-}"

APP_NAME="${APP_NAME:-room42}"
DOMAIN="${DOMAIN:-}"
APP_SCHEME="${APP_SCHEME:-https}"
CLIENT_PORT="${CLIENT_PORT:-3000}"
SERVER_PORT="${SERVER_PORT:-8000}"
SERVER_HOST="${SERVER_HOST:-127.0.0.1}"
CLIENT_HOST="${CLIENT_HOST:-127.0.0.1}"
RTC_MIN_PORT="${RTC_MIN_PORT:-40000}"
RTC_MAX_PORT="${RTC_MAX_PORT:-49999}"
INSTALL_NGINX="${INSTALL_NGINX:-1}"

if [[ -z "${DOMAIN}" && -f "${ENV_FILE}" ]]; then
  DOMAIN="$(grep -E '^DOMAIN=' "${ENV_FILE}" | cut -d '=' -f 2- || true)"
fi

if [[ -z "${DOMAIN}" ]]; then
  echo "Missing DOMAIN. Example:"
  echo "  DOMAIN=room42.example.com ./deploy.sh"
  exit 1
fi

if [[ -z "${ANNOUNCED_IP_OVERRIDE}" && -f "${ENV_FILE}" ]]; then
  ANNOUNCED_IP_OVERRIDE="$(grep -E '^ANNOUNCED_IP=' "${ENV_FILE}" | cut -d '=' -f 2- || true)"
fi

if [[ -z "${ANNOUNCED_IP_OVERRIDE}" ]]; then
  echo "ANNOUNCED_IP not set — this MUST be the server's public IP for"
  echo "WebRTC to work for anyone outside localhost (mediasoup advertises"
  echo "this IP to browsers as the media destination)."
  echo "Attempting to auto-detect via ifconfig.me..."
  ANNOUNCED_IP_OVERRIDE="$(curl -fsS --max-time 5 https://ifconfig.me || true)"
  if [[ -z "${ANNOUNCED_IP_OVERRIDE}" ]]; then
    echo "Could not auto-detect. Set it explicitly:"
    echo "  ANNOUNCED_IP=203.0.113.10 DOMAIN=room42.example.com ./deploy.sh"
    exit 1
  fi
  echo "Detected public IP: ${ANNOUNCED_IP_OVERRIDE}"
fi
ANNOUNCED_IP="${ANNOUNCED_IP_OVERRIDE}"

if ! command -v docker >/dev/null 2>&1; then
  echo "Docker is required but was not found on this server."
  exit 1
fi

if docker compose version >/dev/null 2>&1; then
  COMPOSE_BIN=(docker compose)
  COMPOSE_CMD="docker compose"
elif command -v docker-compose >/dev/null 2>&1; then
  COMPOSE_BIN=(docker-compose)
  COMPOSE_CMD="docker-compose"
else
  echo "Docker Compose is required but was not found."
  exit 1
fi

APP_URL="${APP_URL:-${APP_SCHEME}://${DOMAIN}}"

if [[ ! -f "${ENV_FILE}" ]]; then
  cat > "${ENV_FILE}" <<EOF
COMPOSE_PROJECT_NAME=${APP_NAME}
APP_ENV_FILE=.env.production
DOMAIN=${DOMAIN}
APP_URL=${APP_URL}
ANNOUNCED_IP=${ANNOUNCED_IP}

SERVER_HOST=${SERVER_HOST}
SERVER_PORT=${SERVER_PORT}
CLIENT_HOST=${CLIENT_HOST}
CLIENT_PORT=${CLIENT_PORT}
RTC_MIN_PORT=${RTC_MIN_PORT}
RTC_MAX_PORT=${RTC_MAX_PORT}

NODE_ENV=production
NEXT_PUBLIC_SOCKET_URL=${APP_URL}
NEXT_PUBLIC_HLS_BASE_URL=${APP_URL}
EOF
  echo "Created ${ENV_FILE}"
else
  echo "Using existing ${ENV_FILE}"
fi

set -a
# shellcheck disable=SC1090
source "${ENV_FILE}"
set +a

DOMAIN="${DOMAIN_OVERRIDE:-${DOMAIN}}"
APP_SCHEME="${APP_SCHEME_OVERRIDE:-${APP_SCHEME}}"
APP_URL="${APP_URL_OVERRIDE:-${APP_URL}}"
CLIENT_PORT="${CLIENT_PORT_OVERRIDE:-${CLIENT_PORT}}"
SERVER_PORT="${SERVER_PORT_OVERRIDE:-${SERVER_PORT}}"
CLIENT_HOST="${CLIENT_HOST_OVERRIDE:-${CLIENT_HOST}}"
SERVER_HOST="${SERVER_HOST_OVERRIDE:-${SERVER_HOST}}"
ANNOUNCED_IP="${ANNOUNCED_IP_OVERRIDE:-${ANNOUNCED_IP}}"
RTC_MIN_PORT="${RTC_MIN_PORT_OVERRIDE:-${RTC_MIN_PORT}}"
RTC_MAX_PORT="${RTC_MAX_PORT_OVERRIDE:-${RTC_MAX_PORT}}"
NEXT_PUBLIC_SOCKET_URL="${NEXT_PUBLIC_SOCKET_URL:-${APP_URL}}"
NEXT_PUBLIC_HLS_BASE_URL="${NEXT_PUBLIC_HLS_BASE_URL:-${APP_URL}}"
export DOMAIN APP_SCHEME APP_URL CLIENT_PORT SERVER_PORT CLIENT_HOST SERVER_HOST
export ANNOUNCED_IP RTC_MIN_PORT RTC_MAX_PORT
export NEXT_PUBLIC_SOCKET_URL NEXT_PUBLIC_HLS_BASE_URL

mkdir -p "${ROOT_DIR}/deploy"

SSL_CERT="/etc/letsencrypt/live/${DOMAIN}/fullchain.pem"
SSL_KEY="/etc/letsencrypt/live/${DOMAIN}/privkey.pem"
SSL_OPTIONS="/etc/letsencrypt/options-ssl-nginx.conf"
SSL_DHPARAM="/etc/letsencrypt/ssl-dhparams.pem"

if [[ -f "${SSL_CERT}" && -f "${SSL_KEY}" ]]; then
  cat > "${NGINX_RENDERED}" <<EOF
server {
    listen 80;
    listen [::]:80;
    server_name ${DOMAIN};

    return 301 https://\$host\$request_uri;
}

server {
    listen 443 ssl;
    listen [::]:443 ssl;
    server_name ${DOMAIN};

    ssl_certificate ${SSL_CERT};
    ssl_certificate_key ${SSL_KEY};
    include ${SSL_OPTIONS};
    ssl_dhparam ${SSL_DHPARAM};

    client_max_body_size 25m;

    location /socket.io/ {
        proxy_pass http://127.0.0.1:${SERVER_PORT}/socket.io/;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
    }

    location /hls/ {
        proxy_pass http://127.0.0.1:${SERVER_PORT}/hls/;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
    }

    location / {
        proxy_pass http://127.0.0.1:${CLIENT_PORT};
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
    }
}
EOF
  echo "Rendered HTTPS Nginx config for ${DOMAIN}"
else
  sed \
    -e "s|__DOMAIN__|${DOMAIN}|g" \
    -e "s|__SERVER_PORT__|${SERVER_PORT}|g" \
    -e "s|__CLIENT_PORT__|${CLIENT_PORT}|g" \
    "${NGINX_TEMPLATE}" > "${NGINX_RENDERED}"
  echo "Rendered HTTP Nginx config for ${DOMAIN}. Run Certbot once to enable HTTPS."
fi

compose() {
  "${COMPOSE_BIN[@]}" --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" "$@"
}

echo "Building Docker images..."
compose build

echo "Starting application containers..."
compose up -d

if [[ "${INSTALL_NGINX}" == "1" ]]; then
  if command -v nginx >/dev/null 2>&1; then
    echo "Installing Nginx config for ${DOMAIN}..."
    sudo cp "${NGINX_RENDERED}" "/etc/nginx/sites-available/${APP_NAME}.conf"
    sudo ln -sf "/etc/nginx/sites-available/${APP_NAME}.conf" "/etc/nginx/sites-enabled/${APP_NAME}.conf"
    sudo nginx -t
    sudo systemctl reload nginx
  else
    echo "Nginx not found. Rendered config is available at ${NGINX_RENDERED}"
  fi
else
  echo "Skipped Nginx install. Rendered config is available at ${NGINX_RENDERED}"
fi

echo ""
echo "Deployment complete."
echo "App URL: ${APP_URL}"
echo "Client container port: ${CLIENT_HOST}:${CLIENT_PORT}"
echo "Server port (host networking, bound directly, no publish mapping): ${SERVER_PORT}"
echo "Announced IP (WebRTC): ${ANNOUNCED_IP}"
echo "RTC UDP port range: ${RTC_MIN_PORT}-${RTC_MAX_PORT}"
echo ""
echo "NOTE: the server runs with network_mode: host (required for mediasoup"
echo "to avoid publishing a 10k-port UDP range through Docker's per-port"
echo "proxy, which previously exhausted this host's memory). This means"
echo "SERVER_PORT is reachable directly on this machine's IP, not just via"
echo "nginx — restrict it at the firewall if you want nginx-only access."
echo ""
echo "IMPORTANT: the RTC UDP port range above must be open on this host's"
echo "firewall / cloud security group for WebRTC to actually work for"
echo "anyone outside this machine. This script does not open firewall"
echo "ports for you."
echo ""
echo "Useful commands:"
echo "  ${COMPOSE_CMD} --env-file .env.production -f docker-compose.prod.yml ps"
echo "  ${COMPOSE_CMD} --env-file .env.production -f docker-compose.prod.yml logs -f"
echo "  ${COMPOSE_CMD} --env-file .env.production -f docker-compose.prod.yml restart"
echo ""
echo "If HTTPS is not configured yet, run Certbot for ${DOMAIN} on your VPS."
