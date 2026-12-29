#!/bin/bash
# Creates the counter in the owner's own Cloudflare account, or updates it. Needs a signed-in wrangler (a path without spaces, or npx):
#   WRANGLER="npx wrangler" bash counter/deploy.sh
set -euo pipefail
cd "$(dirname "$0")"
W="${WRANGLER:-npx wrangler}"
id() { $W d1 list --json | python3 -c 'import json, sys; t = sys.stdin.read(); print(next((d["uuid"] for d in json.loads(t[t.index("["):]) if d["name"] == "tabu-counter"), ""))'; }
ID=$(id)
if [ -z "$ID" ]; then $W d1 create tabu-counter --location weur; ID=$(id); fi
[ -n "$ID" ] || { echo "the database was not found"; exit 1; }
sed "s/local-only/$ID/" wrangler.jsonc > wrangler.live.jsonc
$W d1 execute tabu-counter --remote --yes --config wrangler.live.jsonc --file schema.sql
$W deploy --config wrangler.live.jsonc
