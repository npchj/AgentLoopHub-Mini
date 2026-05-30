# W082: Run all W082 e2e tests
# Usage: .\scripts\e2e\run_w082_five_round.ps1

param(
    [string]$ProjectDir = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path,
    [string]$TargetDir = (Join-Path $env:TEMP "AGLH_FIX22_REAL_AUTO")
)

$ErrorActionPreference = "Stop"

Write-Host "=== W082 FIVE ROUND AUTO TEST SUITE ===" -ForegroundColor Cyan
Write-Host "Project: $ProjectDir"
Write-Host "Target: $TargetDir"
Write-Host ""

# Test 1: UI Prompt Box Assertion
Write-Host "--- Test 1: UI Prompt Box Assertion ---" -ForegroundColor Yellow
node "$ProjectDir\scripts\e2e\w082_assert_no_runtime_prompt_boxes.js" --projectDir "$ProjectDir"
if ($LASTEXITCODE -ne 0) {
    Write-Host "WARNING: UI assertion returned non-zero exit code" -ForegroundColor Red
}
Write-Host ""

# Test 2: Cleanup Regression
Write-Host "--- Test 2: Cleanup Regression ---" -ForegroundColor Yellow
node "$ProjectDir\scripts\e2e\w082_cleanup_regression_test.js" --targetDir "$TargetDir" --keep-latest-runs 3
if ($LASTEXITCODE -ne 0) {
    Write-Host "WARNING: Cleanup regression returned non-zero exit code" -ForegroundColor Red
}
Write-Host ""

# Test 3: Five-Round E2E
Write-Host "--- Test 3: Five-Round E2E ---" -ForegroundColor Yellow
node "$ProjectDir\scripts\e2e\w082_real_3slot_five_round_test.js" --targetDir "$TargetDir" --rounds 5 --mode supervisor_agent_mode --epoch-every-rounds 2 --ttl-minutes 30 --providers "supervisor=opencode,worker=opencode,reviewer=claude"
if ($LASTEXITCODE -ne 0) {
    Write-Host "WARNING: Five-round test returned non-zero exit code" -ForegroundColor Red
}
Write-Host ""

Write-Host "=== ALL W082 TESTS COMPLETE ===" -ForegroundColor Cyan
Write-Host "Reports in: $ProjectDir\reports\w082\" -ForegroundColor Green
