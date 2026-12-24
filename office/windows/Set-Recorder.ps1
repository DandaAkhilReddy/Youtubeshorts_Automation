<#
.SYNOPSIS
Who records the voice from now on: "computer" (Record day) or "cloud" (the claude.ai routine). One of them at a time,
so that a day is never paid for twice. Commits and pushes content/recorder.json with your sign-in. While it says
"computer", a cloud session records no new 3-minute take.

Switch only when the other side is not working: the routine pushes what it recorded only at the end of its run.

.EXAMPLE
powershell -ExecutionPolicy Bypass -File office\windows\Set-Recorder.ps1 computer
#>
[CmdletBinding()]
param([Parameter(Mandatory = $true)][ValidateSet("cloud", "computer")][string]$Who)
$ErrorActionPreference = "Stop"
. (Join-Path $PSScriptRoot "Office-Common.ps1")
Use-PrivateNode

$studio = Join-Path $OfficeRoot "studio"
if (-not (Test-Path -LiteralPath (Join-Path $studio ".git"))) { throw "Run office\setup-windows.ps1 -Role Owner first." }
$question = "Is Record day finished, with its records pushed? (y/n)"
if ($Who -eq "computer") {
  Write-Host "First turn off the claude.ai routine that records each day, if it is on. Both on could pay for a day twice."
  Write-Host "If today's cloud run has started, let it finish: it pushes what it recorded only at the end."
  $question = "Is it off, and no run of it still working? (y/n)"
}
if ((Read-Host $question) -notmatch "^\s*(y|yes)\s*$") {
  Write-Host "Nothing was changed."
  return
}
Set-Location $studio
& node --import tsx scripts/office.ts recorder $Who
if ($LASTEXITCODE -ne 0) { Write-Warning "The switch is not changed on GitHub (exit code $LASTEXITCODE). Read the lines above, then run this again." }
