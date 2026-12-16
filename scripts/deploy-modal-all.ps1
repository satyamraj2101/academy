<#
 Deploys the video worker to several Modal workspaces from this machine, one after another, and prints a pass or fail table.
 Each workspace must already be a Modal profile on this machine (modal profile list). No token is read, printed or stored by this script.
 Usage:  powershell -File scripts/deploy-modal-all.ps1 -Profiles satyamraj620,adiroy12266
#>
param([Parameter(Mandatory = $true)][string[]]$Profiles, [switch]$ContinueOnError)
$ErrorActionPreference = 'Continue'
$runner = Join-Path (Split-Path -Parent $PSScriptRoot) 'oracle-runner'
$sha = (git -C $runner log -1 --format=%H -- src assets cloud package.json).Trim()   # the last commit that changed what goes into the worker image, as the workflow records it
$results = @()
Push-Location $runner
try {
  foreach ($p in $Profiles) {
    $env:MODAL_PROFILE = $p; $env:ACADEMY_MODAL_ACCOUNT = $p; $env:DEPLOY_SHA = $sha
    Write-Host "Deploying to $p ..."
    $t0 = Get-Date
    & python -X utf8 -m modal deploy cloud/modal_app.py | Out-Host
    $ok = ($LASTEXITCODE -eq 0)
    $results += [pscustomobject]@{ Workspace = $p; Result = $(if ($ok) { 'passed' } else { 'FAILED' }); Seconds = [int]((Get-Date) - $t0).TotalSeconds }
    if (-not $ok -and -not $ContinueOnError) { Write-Host "Stopping: $p failed. Use -ContinueOnError to go on with the rest."; break }
  }
} finally {
  Remove-Item Env:MODAL_PROFILE, Env:ACADEMY_MODAL_ACCOUNT, Env:DEPLOY_SHA -ErrorAction SilentlyContinue
  Pop-Location
}
$results | Format-Table -AutoSize
if ($results | Where-Object Result -eq 'FAILED') { exit 1 }
