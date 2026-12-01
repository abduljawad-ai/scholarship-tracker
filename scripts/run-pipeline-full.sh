#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root"

profile="${PIPELINE_PROFILE:-boost}"
dry_run=0
run_checks=1
force_search=1
force_research=0
discovery=1
source_id=""
seed_scope=""
max_seeds=""
concurrency=""
run_budget=""
commit=1
push=0

usage() {
  cat <<'TEXT'
Run the scholarship pipeline once, in parallel, with the keys in .env.

  --profile steady|boost   Local budget profile (default: boost)
  --seed-scope SCOPE       known | backlog | all (default: known for a dry
                           run or steady, all for a live boost run)
  --max-seeds N            Maximum scholarships to research (default: 2 for a
                           dry run, 20 steady, 1000 boost)
  --max-items N            Legacy alias for --max-seeds
  --concurrency N          Parallel sessions (default: 2)
  --run-budget-ms N        Stop and checkpoint after N ms (default: 2100000)
  --dry-run                Fetch and research, but write no data, state, or commit
  --no-checks              Skip the typecheck/test/eval gate
  --no-force-search        Respect the search frequency guard
  --no-discovery           Do not add discovery candidates to the queue
  --force-research         Re-research published scholarships that look fresh
  --no-commit              Do not commit each finished scholarship
  --push                   Push each commit to origin main (never the default)
  --source ID              Research one registry source
  -h, --help               Show this help

One orchestrator run, then a per-scholarship commit for every new program.
Review the newest report under pipeline/runs/ before pushing anything.
TEXT
}

while [ $# -gt 0 ]; do
  case "$1" in
    --profile) profile="${2:?}"; shift 2 ;;
    --seed-scope) seed_scope="${2:?}"; shift 2 ;;
    --max-seeds) max_seeds="${2:?}"; shift 2 ;;
    --max-items) max_seeds="${2:?}"; shift 2 ;;
    --concurrency) concurrency="${2:?}"; shift 2 ;;
    --run-budget-ms) run_budget="${2:?}"; shift 2 ;;
    --dry-run) dry_run=1; shift ;;
    --no-checks) run_checks=0; shift ;;
    --no-force-search) force_search=0; shift ;;
    --no-discovery) discovery=0; shift ;;
    --force-research) force_research=1; shift ;;
    --no-commit) commit=0; shift ;;
    --push) push=1; shift ;;
    --source) source_id="${2:?}"; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown option: $1" >&2; usage >&2; exit 2 ;;
  esac
done

case "$profile" in
  steady|boost) ;;
  *) echo "Unknown profile: $profile" >&2; exit 2 ;;
esac

if [ "$dry_run" -eq 1 ]; then
  seed_scope="${seed_scope:-known}"
  max_seeds="${max_seeds:-2}"
elif [ "$profile" = "boost" ]; then
  seed_scope="${seed_scope:-all}"
  max_seeds="${max_seeds:-1000}"
else
  seed_scope="${seed_scope:-known}"
  max_seeds="${max_seeds:-20}"
fi

case "$seed_scope" in
  known|backlog|all) ;;
  *) echo "Unknown seed scope: $seed_scope (use known, backlog, or all)" >&2; exit 2 ;;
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

args=(--seed-scope "$seed_scope" --max-seeds "$max_seeds")
if [ "$dry_run" -eq 1 ]; then
  args+=(--dry-run)
else
  args+=(--live)
fi
if [ "$force_search" -eq 1 ]; then
  args+=(--force-search)
fi
if [ "$force_research" -eq 1 ]; then
  args+=(--force-research)
fi
if [ "$discovery" -eq 0 ]; then
  args+=(--no-discovery)
fi
if [ "$commit" -eq 0 ]; then
  args+=(--no-commit)
fi
if [ "$push" -eq 1 ]; then
  args+=(--push)
fi
if [ -n "$concurrency" ]; then
  args+=(--concurrency "$concurrency")
fi
if [ -n "$run_budget" ]; then
  args+=(--run-budget-ms "$run_budget")
fi
if [ -n "$source_id" ]; then
  args+=(--source "$source_id")
fi

mkdir -p test-results/manual
log="test-results/manual/$(date -u +%Y%m%dT%H%M%SZ).log"
echo "Profile: $profile"
echo "Scope: $seed_scope, seeds: $max_seeds, dry run: $dry_run"
echo "Log: $log"

set +e
PIPELINE_PROFILE="$profile" npx tsx --env-file=.env scripts/pipeline/main.ts "${args[@]}" 2>&1 | tee "$log"
code=${PIPESTATUS[0]}
set -e

if [ "$code" -ne 0 ]; then
  echo "Pipeline exited $code. Inspect the newest report under pipeline/runs/ and the log above." >&2
  echo "Sessions that ran out of budget are paused in pipeline/state.json and resume next run." >&2
  exit "$code"
fi

echo "Pipeline finished. Inspect the newest report under pipeline/runs/ and 'git log'."
if [ "$push" -eq 0 ] && [ "$dry_run" -eq 0 ]; then
  echo "Commits are local. Review them, then push with: git push origin main"
fi
