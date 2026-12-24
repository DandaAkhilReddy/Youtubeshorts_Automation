<#
.SYNOPSIS
Akhilreddydanda office, step 2, in the OFFICE Windows account (standard user, no sign-ins except Claude): the office's own
copy of the channel on its own local branch, Munder Difflin built at a reviewed commit with every patch in
office\patches, the seeded office and its shortcuts. Run it with Munder Difflin closed. Safe to run again: the app is
built again only when the commit or a patch changed.

office\setup-windows.ps1 -Role Office runs it, after checking and installing what it needs.

.PARAMETER Python
The python.exe the app's build uses (3.8 to 3.13). Found when left out.

.PARAMETER Rebuild
Build the app again even when nothing changed.

.EXAMPLE
powershell -ExecutionPolicy Bypass -File office\setup-windows.ps1 -Role Office
#>
[CmdletBinding()]
param(
  [string]$RepoUrl = "",
  [string]$Python = "",
  [switch]$Rebuild
)
$ErrorActionPreference = "Stop"
. (Join-Path $PSScriptRoot "Office-Common.ps1")
Use-PrivateNode

$settings = Get-OfficeSettings
$channel = Join-Path $OfficeRoot "channel"
$office = Join-Path $OfficeRoot "office"
$app = Join-Path $OfficeRoot "munder-difflin"
$publicDir = Join-Path $env:PUBLIC "Akhilreddydanda"
# The Munder Difflin commit that was reviewed and that the patches in office\patches apply to.
$appCommit = "979d1cfbf935fe99e962d1cb1165cf6c83fe5693"
# What the safety patch (md-harden.patch) leaves in the built app. Without it, an agent could start programs by writing a file.
$guards = @("MD_ALLOW_SPAWN_REQUESTS", "MD_ALLOW_CONNECTION_REQUESTS")

Write-Step "Checking that this is a clean office account"
$problems = @()
if ((& whoami.exe /groups) -match "S-1-5-32-544") { $problems += "this account is an administrator" }
foreach ($name in @("ELEVENLABS_API_KEY", "ANTHROPIC_API_KEY", "YT_CLIENT_SECRET", "YT_REFRESH_TOKEN_EN", "YT_REFRESH_TOKEN_TE", "ONEDRIVE_REFRESH_TOKEN", "GH_TOKEN", "GITHUB_TOKEN")) {
  if ([Environment]::GetEnvironmentVariable($name)) { $problems += "the environment variable $name is set" }
}
$oneDrive = Get-ChildItem "HKCU:\Software\Microsoft\OneDrive\Accounts" -ErrorAction SilentlyContinue | Where-Object { (Get-ItemProperty $_.PSPath).UserEmail }
if ($oneDrive) { $problems += "OneDrive is signed in" }
if (Test-Path (Join-Path $env:APPDATA "GitHub CLI\hosts.yml")) { $problems += "the GitHub CLI is signed in" }
if ((& cmdkey.exe /list) -match "git:https://github\.com") { $problems += "a GitHub sign-in is saved for git (Windows Credential Manager)" }
if (Test-Path (Join-Path $channel ".env")) { $problems += "$channel\.env exists" }
foreach ($file in Get-SharedEnvFiles) { $problems += "this account can read $file (in your own account, delete it or move that folder into your user folder)" }
if ($problems.Count -gt 0) {
  throw ("The office must not be able to spend or publish. Fix first:`n  - " + ($problems -join "`n  - "))
}
if (Test-OfficeAppRunning) { throw "Close Munder Difflin first (look in the system tray too)." }

Write-Step "Checking what is installed"
Assert-Basics
if (-not $Python) { $Python = Find-BuildPython }
if (-not (Test-BuildPython $Python)) {
  throw "A Python from 3.8 to 3.13 is needed to build the app (its build tool fails with 3.14 and later). office\setup-windows.ps1 -Role Office installs Python 3.12 after asking."
}
$tools = Get-BuildTools
if (-not (Test-BuildTools $tools)) {
  throw "Visual Studio Build Tools 2022 with 'Desktop development with C++' and the 'MSVC x64/x86 Spectre-mitigated libs' (Individual components) are needed to build the app: https://visualstudio.microsoft.com/visual-cpp-build-tools/ . office\setup-windows.ps1 -Role Owner adds them in your own account."
}
if (-not (Test-Tool "claude")) { throw "Claude Code is needed. office\setup-windows.ps1 -Role Office installs it after asking (https://code.claude.com/docs/en/setup)." }
if (-not (Test-Path (Join-Path $env:USERPROFILE ".claude\.credentials.json"))) { Write-Warning "Claude Code looks signed out here: run 'claude auth login' before you start the office." }

Write-Step "The office's copy of the channel: $channel"
New-Item -ItemType Directory -Force -Path $OfficeRoot | Out-Null
if (Test-ChannelCopy $channel) { Write-Host "$channel is there already." }
else { New-ChannelClone (Get-RepoUrl $RepoUrl) $settings.branch $channel }
Push-Location $channel
try {
  if (Test-Quiet { git rev-parse --verify --quiet "refs/heads/$($settings.officeBranch)" }) {
    Invoke-Checked "git" @("checkout", "--quiet", $settings.officeBranch)
  } else {
    Invoke-Checked "git" @("checkout", "--quiet", "-b", $settings.officeBranch, "origin/$($settings.branch)")
  }
  Invoke-Checked "git" @("config", "user.name", "Akhilreddydanda Office")
  Invoke-Checked "git" @("config", "user.email", "office@localhost")
  # The office never pushes: a push from this clone has nowhere to go.
  Invoke-Checked "git" @("remote", "set-url", "--push", "origin", "DISABLED")
} finally {
  Pop-Location
}
Install-Channel $channel

Write-Step "Munder Difflin at the reviewed commit, with the office's patches: $app"
# Every patch in office\patches, in name order: one added later is applied by running this again.
$patches = @(Get-ChildItem -Path (Join-Path $channel "office\patches") -Filter "*.patch" -File | Sort-Object Name)
if (-not ($patches | Where-Object { $_.Name -eq "md-harden.patch" })) { throw "office\patches\md-harden.patch, the safety patch, is missing in $channel." }
$stamp = (@("commit $appCommit") + @($patches | ForEach-Object { "{0} {1}" -f (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash, $_.Name })) -join "`n"
$stampFile = Join-Path $OfficeRoot "munder-difflin.built"
$electron = Join-Path $app "node_modules\electron\dist\electron.exe"
$main = Join-Path $app "out\main"
$isBuilt = (Test-Path -LiteralPath $stampFile) -and ([IO.File]::ReadAllText($stampFile) -eq $stamp) -and (Test-Path -LiteralPath (Join-Path $main "index.js")) -and (Test-Path -LiteralPath $electron)
if ($isBuilt -and -not $Rebuild) {
  Write-Host ("Built already from this commit with: " + (($patches | ForEach-Object { $_.Name }) -join ", "))
} else {
  Remove-Item -LiteralPath $stampFile -Force -ErrorAction SilentlyContinue
  if (-not (Test-Path -LiteralPath (Join-Path $app ".git"))) {
    Invoke-Checked "git" @("clone", "-c", "core.autocrlf=false", "https://github.com/HarnessMD/munder-difflin.git", $app)
  }
  Push-Location $app
  try {
    if (-not (Test-Quiet { git cat-file -e "$appCommit^{commit}" })) { Invoke-Checked "git" @("fetch", "--quiet", "origin") }
    # The untouched source of the reviewed commit first, so that a patch that changed or went away leaves nothing behind.
    Invoke-Checked "git" @("checkout", "--quiet", "--force", "--detach", $appCommit)
    Invoke-Checked "git" @("clean", "--quiet", "-f", "-d")
    foreach ($patch in $patches) {
      Write-Host "Patch: $($patch.Name)"
      Invoke-Checked "git" @("apply", "--whitespace=nowarn", $patch.FullName)
    }
    $env:TUNNELMOLE_TELEMETRY = "0"
    $env:DO_NOT_TRACK = "1"
    Remove-Item Env:POSTHOG_KEY -ErrorAction SilentlyContinue   # would switch analytics on in the build
    $env:NODE_GYP_FORCE_PYTHON = $Python
    # One of the app's build tools is listed by its git address. npm takes it from GitHub's web address; should that
    # fail, git must stop with an error instead of waiting for a sign-in that this account does not have.
    $env:GIT_TERMINAL_PROMPT = "0"
    $env:GIT_SSH_COMMAND = "ssh -o BatchMode=yes"
    # With several Visual Studios, the build takes the one that was checked above.
    if ($tools.Installs -gt 1) { $env:npm_config_msvs_version = $tools.Path }
    Write-Host "Installing and building the app: 10 minutes or more, with long quiet stretches."
    try {
      Invoke-Checked "npm.cmd" @("ci")
      Invoke-Checked "npm.cmd" @("run", "build")
    } catch {
      throw "Building the office app failed: $($_.Exception.Message)"
    }
  } finally {
    Pop-Location
  }
}

# The built app must carry the safety patch before anything can start it.
$code = @(Get-ChildItem -Path $main -Recurse -Filter "*.js" -File -ErrorAction SilentlyContinue)
$missing = @()
foreach ($guard in $guards) {
  if (-not ($code | Select-String -SimpleMatch -Pattern $guard -List)) { $missing += $guard }
}
if ($code.Count -eq 0 -or $missing.Count -gt 0) {
  foreach ($folder in @([Environment]::GetFolderPath("Startup"), [Environment]::GetFolderPath("Desktop"))) {
    if ($folder) { Remove-Item -LiteralPath (Join-Path $folder "Akhilreddydanda Office.lnk") -ErrorAction SilentlyContinue }
  }
  throw "The built app does not contain the safety patch (md-harden.patch). Its shortcuts were removed: do not start it."
}
Write-Utf8 $stampFile $stamp
Write-Host "The built app contains the safety patch."

Write-Step "Seeding the office: $office"
Push-Location $channel
try {
  Invoke-Checked "node" @("--import", "tsx", "scripts/office.ts", "seed", "--office", $office, "--channel", $channel, "--public", $publicDir)
} finally {
  Pop-Location
}

Write-Step "Shortcuts (the office starts when this account signs in)"
$starter = Join-Path $OfficeRoot "Start-Office.cmd"
Copy-Item -LiteralPath (Join-Path $channel "office\windows\Start-Office.cmd") -Destination $starter -Force
foreach ($folder in @([Environment]::GetFolderPath("Startup"), [Environment]::GetFolderPath("Desktop"))) {
  if ($folder) { New-Shortcut (Join-Path $folder "Akhilreddydanda Office.lnk") $starter "" $app 7 }
}

Write-Host ""
Write-Host "Done. Start it with 'Akhilreddydanda Office' on the desktop, then do the free checks in office\README.md, step 4."
