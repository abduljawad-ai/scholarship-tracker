#!/usr/bin/env bash
set -uo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root"
out="$root/test-results/check"
mkdir -p "$out"

pids=()
run() {
  local name="$1"
  shift
  "$@" >"$out/$name.log" 2>&1 &
  pids+=("$!")
}

run typecheck npm run typecheck
run unit npm test
run eval npm run eval

status=0
for pid in "${pids[@]}"; do
  if ! wait "$pid"; then status=1; fi
done

if [ "$status" -ne 0 ]; then
  for log in "$out"/*.log; do
    echo "--- $log ---"
    tail -n 40 "$log"
  done
  exit 1
fi

echo "typecheck, unit tests, and eval passed in parallel."
