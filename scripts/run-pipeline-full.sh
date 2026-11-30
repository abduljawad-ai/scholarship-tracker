#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root"

profile="${PIPELINE_PROFILE:-boost}"
max_items=1000
dry_run=0
run_checks=1
force_search=1
discovery=1
source_id=""

usage() {
  cat <<'TEXT'
Run the full scholarship pipeline with the keys in .env.

  --profile steady|boost   Local budget profile (default: boost)
  --max-items N            Maximum known pages to check (default: 1000)
  --dry-run                Fetch and model, but write no data or state
  --no-checks              Skip the parallel typecheck/test/eval gate
  --no-force-search        Respect the 20-hour search frequency guard
  --no-discovery           Check known pages only
  --source ID              Run one registry source
  -h, --help               Show this help

The script never commits. Review the newest report under pipeline/runs/,
then commit src/data and pipeline deliberately.
TEXT
}

while [ $# -gt 0 ]; do
  case "$1" in
    --profile) profile="${2:?}"; shift 2 ;;
    --max-items) max_items="${2:?}"; shift 2 ;;
    --dry-run) dry_run=1; shift ;;
    --no-checks) run_checks=0; shift ;;
    --no-force-search) force_search=0; shift ;;
    --no-discovery) discovery=0; shift ;;
    --source) source_id="${2:?}"; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown option: $1" >&2; usage >&2; exit 2 ;;
  esac
done

case "$profile" in
  steady|boost) ;;
  *) echo "Unknown profile: $profile" >&2; exit 2 ;;
esac

if [ ! -f .env ]; then
  echo "Missing .env. Copy .env.example, add keys, and never commit it." >&2
  exit 2
fi
if ! git check-ignore -q .env; then
  echo ".env is not ignored by git. Refusing to run." >&2
  exit 2
fi

if [ "$run_checks" -eq 1 ]; then
  npm run check
fi

args=(--max-items "$max_items")
if [ "$dry_run" -eq 1 ]; then
  args+=(--dry-run)
else
  args+=(--live)
fi
if [ "$force_search" -eq 1 ]; then
  args+=(--force-search)
fi
if [ "$discovery" -eq 0 ]; then
  args+=(--no-discovery)
fi
if [ -n "$source_id" ]; then
  args+=(--source "$source_id")
fi

mkdir -p test-results/manual
log="test-results/manual/$(date -u +%Y%m%dT%H%M%SZ).log"
echo "Profile: $profile"
echo "Log: $log"

set +e
PIPELINE_PROFILE="$profile" npx tsx --env-file=.env scripts/pipeline/main.ts "${args[@]}" 2>&1 | tee "$log"
code=${PIPESTATUS[0]}
set -e

if [ "$code" -ne 0 ]; then
  echo "Pipeline exited $code. Inspect the newest report under pipeline/runs/ and the log above." >&2
  exit "$code"
fi

echo "Pipeline finished. Review 'git status --short' and the newest report under pipeline/runs/."
echo "Commit src/data and pipeline only after the report is complete with no failures."
