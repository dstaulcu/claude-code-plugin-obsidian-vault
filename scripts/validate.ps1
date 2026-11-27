# Deterministic gate: validates the repo this script lives in.
# Exit codes: 0 pass, 1 validation failed (warnings count), 2 unexpected error.
$root = Split-Path -Parent $PSScriptRoot
$report = Join-Path $root 'validation-report.json'

if (-not (Get-Command claude -ErrorAction SilentlyContinue)) {
    Write-Error 'claude CLI not found on PATH'
    exit 2
}

Push-Location $root
try {
    claude plugin validate . --strict --json | Out-File -Encoding utf8 $report
    $code = $LASTEXITCODE
    if ($code -eq 0) {
        Write-Host "Validation passed (--strict). Report: $report"
    } else {
        Write-Host "Validation FAILED (exit $code). Report: $report"
        claude plugin validate . --strict
    }
    exit $code
} finally {
    Pop-Location
}
