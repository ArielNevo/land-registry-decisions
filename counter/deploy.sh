#!/bin/bash
# Creates the counter in the owner's own Cloudflare account, or updates it. Needs a signed-in wrangler:
#   WRANGLER="npx wrangler" bash counter/deploy.sh
set -euo pipefail
cd "$(dirname "$0")"
W="${WRANGLER:-npx wrangler}"
$W d1 info tabu-counter --json > .d1.json 2>/dev/null || { $W d1 create tabu-counter --location weur; $W d1 info tabu-counter --json > .d1.json; }
python3 - <<'PY'
import json, re
i = json.loads(re.search(r"\{.*\}", open(".d1.json").read(), re.S)[0])
open("wrangler.live.jsonc", "w").write(open("wrangler.jsonc").read().replace("local-only", i.get("uuid") or i["database_id"]))
PY
$W d1 execute tabu-counter --remote --yes --config wrangler.live.jsonc --file schema.sql
$W deploy --config wrangler.live.jsonc
rm -f .d1.json
