#!/usr/bin/env bash
# The talk's demo. start: four agents repair the shop, live. attack: four attacks and a changed log, no AI needed.
set -euo pipefail
cd "$(dirname "$0")/../.."
case "${1:-}" in
  start)
    shop=$(mktemp -d)/shop
    cp -r demo/shop "$shop"
    git -C "$shop" init -q && git -C "$shop" add . && git -C "$shop" -c user.name=Demo -c user.email=demo@local commit -qm Shop
    id=$(node src/cli.js create "$shop" --profile test --provider "${2:-claude:claude-haiku-5-5}" | node -p 'JSON.parse(require("fs").readFileSync(0, "utf8")).id')
    echo "Four agents are working on $id. Watch them in Mission Control."
    node src/cli.js run "$id" "Customers are charged the wrong price. Make src/price.js follow docs/pricing.md exactly." --team --verify '["node","--test"]' --max-tokens 400000 ;;
  attack) node demo/demo.mjs --attacks ;;
  *) echo "Usage: bash demo/presentation/demo.sh start|attack" >&2; exit 64 ;;
esac
