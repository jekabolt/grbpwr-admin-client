#!/bin/bash
set -eu
d=$(cd "$(dirname "$0")" && pwd)
while [ "$(find "$d/ordered-work32" -name '*.json' | wc -l | tr -d ' ')" != 32 ]; do
 if ! pgrep -f 'node .*/work-compare.cjs' >/dev/null; then echo 'Work32 stopped early'; exit 1; fi
 sleep 30
done
python3 - "$d" <<'PY'
import json,sys
from pathlib import Path
p=Path(sys.argv[1]);rows=[json.loads(f.read_bytes()) for f in (p/'ordered-work32').glob('*.json')]
changes=[c for r in rows for c in r['changes']]
if any(c['before']['hash']!=c['after']['hash'] or c['before']['source']!=c['after']['source'] or (c['before']['status'],c['after']['status'])!=('held','ready') for c in changes):sys.exit('Work32 differences require review before ablation')
PY
cd /Users/danila/Desktop/grbpwr-admin-client-wt-codex-guard
MEASURE_PORT=55438 node "$d/ablation-server.cjs" A > "$d/ablation-server.log" 2>&1 &
srv=$!
trap 'kill "$srv" 2>/dev/null || true' EXIT
for i in {1..100}; do kill -0 "$srv"; curl -fsS -o /dev/null http://127.0.0.1:55438/native-polygon.html 2>/dev/null && break; sleep .4; done
nice -n 19 node "$d/run-ablations.cjs"
