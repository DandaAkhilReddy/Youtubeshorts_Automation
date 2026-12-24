<#
.SYNOPSIS
Record day, in YOUR OWN account, after watching the previews: records the day's voice (SPENDS ElevenLabs credits, after
asking), renders, copies to the delivery folder, keeps the takes, updates the records and pushes them. It waits for a
typed word before the first render: RECORD when it spends, GO when every take is recorded already.

.EXAMPLE
powershell -ExecutionPolicy Bypass -File office\windows\Record-Day.ps1 -Day 2 -DryRun
#>
[CmdletBinding()]
param(
  [int]$Day = 0,
  [string[]]$Language = @(),
  [switch]$DryRun
)
$ErrorActionPreference = "Stop"
. (Join-Path $PSScriptRoot "Office-Common.ps1")
Use-PrivateNode

$ownerFile = Join-Path $OfficeRoot "owner.json"
$studio = Join-Path $OfficeRoot "studio"
if (-not (Test-Path -LiteralPath $ownerFile) -or -not (Test-Path -LiteralPath (Join-Path $studio ".git"))) { throw "Run office\setup-windows.ps1 -Role Owner first." }
$owner = Get-Content -LiteralPath $ownerFile -Raw -Encoding UTF8 | ConvertFrom-Json
Assert-Basics
Set-Location $studio
$null = Test-Quiet { git pull --ff-only --quiet }

& node --import tsx scripts/office.ts next --public $owner.publicDir
if ($Day -le 0) {
  $answer = Read-Host "Day number to record (Enter to stop)"
  if (-not $answer) { return }
  $Day = $answer.Trim() -as [int]
  if (-not $Day -or $Day -le 0) { throw "'$answer' is not a day number." }
}
# The office account can write to the shared folder, so only checked copies of its previews, in your own folder, open.
$previews = Join-Path $OfficeRoot ("previews\day-{0:D2}" -f $Day)
& node --import tsx scripts/office.ts previews --day $Day --public $owner.publicDir --into $previews
if ($LASTEXITCODE -eq 0 -and (Get-ChildItem -Path $previews -Filter *.mp4 -ErrorAction SilentlyContinue)) {
  Write-Host "Your copies of the previews open in Explorer. Watch them before you type RECORD (or GO, when there is nothing to pay)."
  Start-Process explorer.exe -ArgumentList ('"{0}"' -f $previews)
}

$command = @("--import", "tsx", "scripts/office.ts", "record", "--day", "$Day",
  "--delivery", $owner.deliveryRoot, "--public", $owner.publicDir, "--publish-desk", $owner.publishDesk)
if ($Language.Count -gt 0) { $command += @("--language", ($Language -join ",")) }
if ($DryRun) { $command += "--dry-run" }
& node @command
if ($LASTEXITCODE -ne 0) { Write-Warning "Record day stopped (exit code $LASTEXITCODE). Read the lines above before running it again." }
