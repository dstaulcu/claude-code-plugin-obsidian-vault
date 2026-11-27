#!/usr/bin/env bash
# Deterministic gate: run from anywhere; validates the repo this script lives in.
# Exit codes: 0 pass, 1 validation failed (warnings count), 2 unexpected error.
set -u
root="$(cd "$(dirname "$0")/.." && pwd)"
report="$root/validation-report.json"

if ! command -v claude >/dev/null 2>&1; then
  echo "claude CLI not found on PATH" >&2
  exit 2
fi

cd "$root" || exit 2
claude plugin validate . --strict --json > "$report"
code=$?

if [ "$code" -eq 0 ]; then
  echo "Validation passed (--strict). Report: $report"
else
  echo "Validation FAILED (exit $code). Report: $report" >&2
  claude plugin validate . --strict >&2
fi
exit "$code"
