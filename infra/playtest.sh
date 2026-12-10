#!/usr/bin/env bash
# Internet playtest from this machine: builds the client, starts Nakama + nginx + an
# ngrok tunnel, and prints the public URL to send to players.
#
#   infra/playtest.sh        start (or restart) and print the URL
#   infra/playtest.sh url    print the current URL again
#   infra/playtest.sh down   stop the playtest stack (database is kept)
#
# Secrets live in infra/playtest.env (git-ignored), created with random keys on first run.
set -euo pipefail
cd "$(dirname "$0")"

ENV_FILE=playtest.env
compose() { docker compose --env-file "$ENV_FILE" --profile playtest "$@"; }

# The ngrok agent lists its live tunnels on its local API once connected.
tunnel_url() {
  curl -fs http://127.0.0.1:4040/api/tunnels 2>/dev/null | grep -Eo '"public_url":"https://[^"]+"' | head -1 | cut -d'"' -f4
}

if [[ ! -f $ENV_FILE ]]; then
  rand() { openssl rand -hex 16; }
  cat >"$ENV_FILE" <<ENV
# Playtest secrets. Never commit this file.
NAKAMA_VERSION=3.42.0
# Postgres is never exposed; keep this value, it must match the existing data volume.
POSTGRES_PASSWORD=localdb
# The server key is embedded in the client build (it is public by design in Nakama).
NAKAMA_SERVER_KEY=$(rand)
NAKAMA_HTTP_KEY=$(rand)
NAKAMA_CONSOLE_USER=admin
NAKAMA_CONSOLE_PASSWORD=$(rand)
# R11: real playtests need 6 players. Set to true to try it with 2+ people.
STEELMUTINY_DEV_MODE=false
# Free ngrok account (https://dashboard.ngrok.com): paste your authtoken here.
NGROK_AUTHTOKEN=
# Optional: your free static domain from the ngrok dashboard (e.g. name.ngrok-free.app),
# so the URL stays the same every playtest.
NGROK_DOMAIN=
ENV
  echo "Created infra/$ENV_FILE with random keys."
fi
set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a

case "${1:-up}" in
  down)
    compose down
    echo "Playtest stopped. For local dev again: cd infra && docker compose up -d"
    exit 0
    ;;
  url)
    tunnel_url
    exit 0
    ;;
  up) ;;
  *)
    echo "usage: $0 [up|url|down]" >&2
    exit 2
    ;;
esac

if [[ -z ${NGROK_AUTHTOKEN:-} ]]; then
  echo "Set NGROK_AUTHTOKEN in infra/$ENV_FILE (free account: https://dashboard.ngrok.com)." >&2
  exit 1
fi

echo "==> Building the client (same-origin mode)"
(cd ../client && VITE_NAKAMA_SAME_ORIGIN=true VITE_NAKAMA_SERVER_KEY="$NAKAMA_SERVER_KEY" npm run build >/dev/null)

echo "==> Starting Nakama, nginx and the tunnel"
compose up --build -d --force-recreate nakama web tunnel

echo "==> Waiting for the server"
for _ in $(seq 1 60); do
  if curl -fs "http://127.0.0.1:8080/v2/rpc/healthcheck?http_key=$NAKAMA_HTTP_KEY&unwrap" -d '{}' >/dev/null; then
    break
  fi
  sleep 1
done
curl -fs "http://127.0.0.1:8080/v2/rpc/healthcheck?http_key=$NAKAMA_HTTP_KEY&unwrap" -d '{}' >/dev/null ||
  { echo "Server did not come up; see: docker compose logs nakama" >&2; exit 1; }

echo "==> Waiting for the tunnel URL"
url=""
for _ in $(seq 1 90); do
  url=$(tunnel_url || true)
  [[ -n $url ]] && break
  sleep 1
done
[[ -n $url ]] || { echo "No tunnel URL; see: docker compose --env-file infra/$ENV_FILE --profile playtest logs tunnel" >&2; exit 1; }

echo
echo "Playtest is up: $url"
echo "Players see an ngrok notice page once: tap \"Visit Site\"."
echo "Dev mode (2+ players): $STEELMUTINY_DEV_MODE   Stop: infra/playtest.sh down"
