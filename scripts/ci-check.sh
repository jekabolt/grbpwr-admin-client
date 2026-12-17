#!/usr/bin/env bash
set -euo pipefail

run_step() {
  local label=$1
  shift
  local started=$SECONDS

  echo "::group::$label"
  if "$@"; then
    echo "$label completed in $((SECONDS - started))s"
    echo '::endgroup::'
  else
    local status=$?
    echo "$label failed after $((SECONDS - started))s (exit $status)"
    echo '::endgroup::'
    return "$status"
  fi
}

run_step 'Install dependencies' yarn install --frozen-lockfile
# Probes are optional in CI (owner 05.12, until own runners): CI_PROBES=0 skips them. The workflow
# sets 1 for the `full-ci` label, a manual run and the nightly run. Locally they always run.
probes=${CI_PROBES:-1}
if [[ ${GITHUB_ACTIONS:-} == true && $probes == 1 ]]; then
  run_step 'Install Playwright Chromium' yarn playwright install --with-deps chromium
fi
# The program outgrew node's default ~4 GB heap: tsc died in mark-compact (exit 134) on every
# branch. ubuntu-latest on a public repo has 16 GB, so 8 GB leaves room for the rest of the job.
run_step 'TypeScript' env NODE_OPTIONS=--max-old-space-size=8192 yarn tsc --noEmit
run_step 'ESLint' yarn lint
run_step 'Design lint' yarn lint:design
if [[ $probes == 1 ]]; then
  run_step 'Assert probes' yarn test
else
  echo 'Assert probes skipped (CI_PROBES=0; add the full-ci label or run the workflow by hand)'
fi
