#!/usr/bin/env bash
# Fresh install on a Sprite the operator already owns. Does not create a Sprite,
# attach a payment method, register a public service, or send account files.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
if [[ $# != 1 ]]; then echo 'Usage: bash scripts/deploy-private.sh SPRITE_NAME'; exit 2; fi
target="$1"
if ! [[ "$target" =~ ^[a-z0-9][a-z0-9-]{0,61}$ ]]; then echo 'Pass a Sprite name' >&2; exit 2; fi
command -v flyctl >/dev/null
tmp="$(mktemp -d)"
trap 'rm -f "$tmp/source.tgz"; rmdir "$tmp"' EXIT
remote=/home/sprite/in-on-it
run_remote(){ flyctl sprites exec --no-port-forward -s "$target" -- "$@"; }
python3 scripts/release.py "$tmp/source.tgz" --sprite
run_remote sh -ec 'umask 077; test ! -e /home/sprite/in-on-it || { echo "Use a fresh directory. An installation already exists."; exit 1; }; mkdir /home/sprite/in-on-it'
flyctl sprites file push -s "$target" "$tmp/source.tgz" "$remote/source.tgz"
run_remote sh -ec '
  umask 077
  cd /home/sprite/in-on-it
  tar -xzf source.tgz --no-same-owner
  rm source.tgz
  mkdir -p data
  npm ci --ignore-scripts --omit=dev --no-fund --no-audit
  bash scripts/setup.sh
  node --test tests/*.test.mjs
'
flyctl sprites services register -s "$target" in-on-it \
  --cwd "$remote" --description 'Private personal video description agent' \
  --restart on-failure --env HOST=127.0.0.1 --env PORT=8787 \
  --env APP_ORIGIN=http://127.0.0.1:8787 --env SPRITES_MODE=1 \
  --env DATA_DIR="$remote/data" --env MODEL_HOME="$remote/.runtime/models" \
  --env AGENT_PYTHON="$remote/.runtime/venv/bin/python" \
  -- node --env-file-if-exists="$remote/data/auth.env" src/server.mjs
flyctl sprites services status -s "$target" in-on-it
echo "Keep this listener private. Use flyctl sprites proxy -s $target 8787:8787"

