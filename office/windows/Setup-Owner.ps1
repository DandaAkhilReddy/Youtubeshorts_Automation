<#
.SYNOPSIS
Akhilreddydanda office, step 1, in YOUR OWN Windows account: the studio copy that records and delivers, the shared folder,
the delivery folder, the publish desk and two shortcuts (Start menu and desktop). Safe to run again.

office\setup-windows.ps1 -Role Owner runs it, after checking and installing what it needs.

.EXAMPLE
powershell -ExecutionPolicy Bypass -File office\setup-windows.ps1 -Role Owner

.EXAMPLE
In an administrator Command Prompt, once, to stop every account from using "bypass permissions":
powershell -ExecutionPolicy Bypass -File office\windows\Setup-Owner.ps1 -InstallManagedSettings

.EXAMPLE
The same, and the stronger rules for Claude Code in every account of this PC, yours too: no claude.ai connectors, no
auto mode, no cloud tasks or other Claude started by Claude Code (office\README.md says when they are worth it):
powershell -ExecutionPolicy Bypass -File office\windows\Setup-Owner.ps1 -InstallManagedSettings -InstallOfficeLocks
#>
[CmdletBinding()]
param(
  [string]$RepoUrl = "",
  [string]$DeliveryRoot = "",
  [switch]$InstallManagedSettings,
  [switch]$InstallOfficeLocks
)
$ErrorActionPreference = "Stop"
. (Join-Path $PSScriptRoot "Office-Common.ps1")
Use-PrivateNode

if ($InstallManagedSettings -or $InstallOfficeLocks) {
  if (-not (Test-Elevated)) { throw "Run this one in an administrator Command Prompt." }
  $folder = Join-Path $env:ProgramFiles "ClaudeCode"
  if ($InstallManagedSettings) {
    $file = Join-Path $folder "managed-settings.json"
    # Settings that are there already are someone's: they stay as they are, and the rule goes into a file of its own
    # beside them, which Claude Code reads too.
    $beside = Join-Path $folder "managed-settings.d\akhilreddydanda-office.json"
    $rule = '"disableBypassPermissionsMode"\s*:\s*"disable"'
    $found = ""
    foreach ($there in @($file, $beside)) {
      if (-not $found -and (Test-Path -LiteralPath $there) -and ([IO.File]::ReadAllText($there) -match $rule)) { $found = $there }
    }
    if ($found) {
      Write-Host "The rule is there already: $found"
    } else {
      if (Test-Path -LiteralPath $file) { $file = $beside }
      New-Item -ItemType Directory -Force -Path (Split-Path -Parent $file) | Out-Null
      Copy-Item -LiteralPath (Join-Path $PSScriptRoot "..\templates\managed-settings.json") -Destination $file -Force
      Write-Host "Written: $file"
    }
  }
  if ($InstallOfficeLocks) {
    # The stronger rules, in a file of their own beside the first one: deleting that file, as administrator, undoes them.
    $locks = Join-Path $folder "managed-settings.d\akhilreddydanda-office-locks.json"
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $locks) | Out-Null
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot "..\templates\managed-settings.locks.json") -Destination $locks -Force
    Write-Host "Written: $locks"
  }
  return
}

$settings = Get-OfficeSettings
$studio = Join-Path $OfficeRoot "studio"
$desk = Join-Path $OfficeRoot "publish-desk"
$publicDir = Join-Path $env:PUBLIC "Akhilreddydanda"
$ownerFile = Join-Path $OfficeRoot "owner.json"

Write-Step "Checking what is installed"
Assert-Basics

Write-Step "Studio copy (records and delivers): $studio"
New-Item -ItemType Directory -Force -Path $OfficeRoot | Out-Null
if (Test-ChannelCopy $studio) {
  Write-Host "$studio is there already."
  if (Test-Quiet { git -C $studio pull --ff-only --quiet }) { Write-Host "It has the newest version from GitHub." }
  else { Write-Warning "It could not be brought up to date (changes of your own there, or no internet) and is used as it is. 'git pull' in that folder says why." }
} else {
  New-ChannelClone (Get-RepoUrl $RepoUrl) $settings.branch $studio
}
Install-Channel $studio

Write-Step "The name on what this copy pushes to GitHub"
# Record day and the recorder switch commit and push from this copy, and the repository is public. Without a name git
# stops, or, on a PC whose name carries a domain, makes an address up from the Windows account and the computer's
# name: here it is told never to do that.
Invoke-Checked "git" @("-C", $studio, "config", "user.useConfigOnly", "true")
$gitName = Get-Text { git -C $studio config --get user.name }
$gitMail = Get-Text { git -C $studio config --get user.email }
if ($gitName -and $gitMail) {
  Write-Host "Commits from this copy show, to everyone on GitHub: $gitName, $gitMail"
  Write-Host "To change that for this copy only, type in Command Prompt, with your own words in place of NAME and ADDRESS:"
  Write-Host '  git -C "%USERPROFILE%\Akhilreddydanda\studio" config user.name "NAME"'
  Write-Host '  git -C "%USERPROFILE%\Akhilreddydanda\studio" config user.email "ADDRESS"'
} else {
  Write-Host "Record day and the recorder switch save their changes and push them to GitHub. What is pushed shows a name and"
  Write-Host "an e-mail address to everyone, because the repository is public. GitHub gives you an address that hides your"
  Write-Host "own: on github.com open Settings, then Emails, tick 'Keep my email addresses private' and copy the address shown"
  Write-Host "there (it ends in users.noreply.github.com)."
  if (-not $gitName) { $gitName = ([string](Read-Host "Name to show (your GitHub user name is fine; Enter to skip for now)")).Trim().Replace('"', '') }
  if (-not $gitMail) { $gitMail = ([string](Read-Host "E-mail address to show (Enter to skip for now)")).Trim().Replace('"', '') }
  if ($gitName -and ($gitMail -match '^[^\s@]+@[^\s@]+$')) {
    Invoke-Checked "git" @("-C", $studio, "config", "user.name", $gitName)
    Invoke-Checked "git" @("-C", $studio, "config", "user.email", $gitMail)
    Write-Host "Saved, in this copy only."
  } else {
    Write-Warning "No name and address were saved. Record day and Set-Recorder.ps1 stop, before anything is paid, until they are: run this setup again to be asked again."
  }
}

Write-Step "Your ElevenLabs key"
$envFile = Join-Path $studio ".env"
if (Test-Path -LiteralPath $envFile) {
  Write-Host ".env is there; it was not opened or changed. To put your key in or change it, type in Command Prompt:"
  Write-Host '  notepad "%USERPROFILE%\Akhilreddydanda\studio\.env"'
} else {
  Copy-Item -LiteralPath (Join-Path $studio ".env.example") -Destination $envFile
  Write-Host "Notepad opens the new .env. Put your key after ELEVENLABS_API_KEY= , leave the other lines as they are, save and close Notepad."
  Start-Process notepad.exe -ArgumentList ('"{0}"' -f $envFile)
  [void](Read-Host "Press Enter here when the key is saved and Notepad is closed")
}

Write-Step "Shared folder for the two accounts: $publicDir"
foreach ($sub in @("outbox", "inbox")) { New-Item -ItemType Directory -Force -Path (Join-Path $publicDir $sub) | Out-Null }
& icacls.exe $publicDir /grant "*S-1-5-32-545:(OI)(CI)M" | Out-Null
if ($LASTEXITCODE -ne 0) { Write-Warning "Could not give other accounts write access to $publicDir." }

Write-Step "Where the finished videos go"
if (-not $DeliveryRoot -and (Test-Path -LiteralPath $ownerFile)) {
  try { $DeliveryRoot = [string](Get-Content -LiteralPath $ownerFile -Raw -Encoding UTF8 | ConvertFrom-Json).deliveryRoot } catch { $DeliveryRoot = "" }
  if ($DeliveryRoot) { Write-Host "Kept: $DeliveryRoot (to change it, run this again with -DeliveryRoot and the folder after it)" }
}
if (-not $DeliveryRoot) {
  $default = Join-Path $OfficeRoot "videos"
  if ($env:OneDriveConsumer) {
    $default = $env:OneDriveConsumer.TrimEnd("\") + "\YouTube Shorts"
  } else {
    Write-Host "No personal OneDrive is set up in this account: the videos stay on this PC unless you name a folder that is synced."
  }
  $answer = Read-Host "Delivery folder (Enter for $default)"
  if ($answer -and $answer.Trim().Trim('"')) { $DeliveryRoot = $answer.Trim().Trim('"') } else { $DeliveryRoot = $default }
}
$DeliveryRoot = [Environment]::ExpandEnvironmentVariables($DeliveryRoot)
if (-not [IO.Path]::IsPathRooted($DeliveryRoot)) { throw "The delivery folder needs its full path, such as %USERPROFILE%\Videos\Akhilreddydanda. Run this again." }
# Windows PowerShell passes a quoted path that ends in \ wrongly to other programs.
if ($DeliveryRoot.Length -gt 3) { $DeliveryRoot = $DeliveryRoot.TrimEnd("\") }
if ($DeliveryRoot -match "^[A-Za-z]:\\?$") { throw "The delivery folder has to be a folder, not a whole drive. Run this again with a folder on it, such as $($DeliveryRoot.TrimEnd("\"))\AkhilreddydandaVideos." }
$work = [string]$env:OneDriveCommercial
if (Test-Inside $DeliveryRoot $work) {
  Write-Warning "That folder is inside your organization's OneDrive: the channel's videos would go to your employer's cloud."
  if ((Read-Host "Use it anyway? [y/N]") -notmatch "^\s*(y|yes)\s*$") { throw "No delivery folder. Run this again and name a folder outside the organization's OneDrive." }
}
New-Item -ItemType Directory -Force -Path $DeliveryRoot | Out-Null
# Record day takes voice takes back from this folder: another account, the office's too, must not be able to put any there.
$open = @(Get-OpenFolders $DeliveryRoot)
if ($open.Count -gt 0) {
  Write-Warning ("Other accounts on this PC, the office's too, can change " + ($open -join " and ") + ": your videos and voice takes could be changed there.")
  $mine = @(Get-ClosableFolders $DeliveryRoot $open)
  if ($mine.Count -gt 0 -and (Read-Host ("Make " + $mine[0] + " and what is in it read-only for other accounts (you keep full control)? [y/N]")) -match "^\s*(y|yes)\s*$") {
    Close-Folders $mine
    $open = @(Get-OpenFolders $DeliveryRoot)
  }
  if ($open.Count -eq 0) { Write-Host "Other accounts can only read it now." }
  else { Write-Warning "Other accounts can still change it. Safer is a folder inside your own user folder: run setup again with  -DeliveryRoot `"%USERPROFILE%\Akhilreddydanda\videos`"  at the end of the line, and move what is in this folder there." }
}
$owner = [ordered]@{ deliveryRoot = $DeliveryRoot; publicDir = $publicDir; publishDesk = $desk }
Write-Utf8 $ownerFile ($owner | ConvertTo-Json)

Write-Step "Publish desk (checks an upload before you publish it): $desk"
$templates = Join-Path $studio "office\templates\publish-desk"
$commands = Join-Path $desk ".claude\commands"
New-Item -ItemType Directory -Force -Path $commands | Out-Null
Copy-Item -LiteralPath (Join-Path $templates "CLAUDE.md") -Destination (Join-Path $desk "CLAUDE.md") -Force
Copy-Item -LiteralPath (Join-Path $templates "check-upload.md") -Destination (Join-Path $commands "check-upload.md") -Force
$deskSettings = Get-Content -LiteralPath (Join-Path $templates "settings.json") -Raw -Encoding UTF8
Write-Utf8 (Join-Path $desk ".claude\settings.json") $deskSettings.Replace("__DELIVERY__", $DeliveryRoot.Replace("\", "/"))

$python = Join-Path $env:ProgramFiles "Freefall\brain\python\python.exe"
if (-not (Test-Path -LiteralPath $python)) {
  Write-Host "Freefall (optional, lets the desk look at your screen) is not installed. office\setup-windows.ps1 -Role Owner offers it. By hand:"
  Write-Host "  1. Download Freefall-windows-x64.msi v0.3.0 from https://github.com/walidboulanouar/freefall/releases"
  Write-Host "  2. In the folder it was downloaded to:  certutil -hashfile Freefall-windows-x64.msi SHA256"
  Write-Host "     must print 3d8e58fe9de50db96f83176f8855cac56ed002b3a0c885660820832f03c96da9"
  Write-Host "  3. If you have the GitHub CLI: gh attestation verify Freefall-windows-x64.msi --repo walidboulanouar/freefall"
  Write-Host "  4. Install it, then run this script again."
} elseif (-not (Test-Tool "claude")) {
  Write-Host "Install Claude Code (https://code.claude.com/docs/en/setup), then run this script again to connect Freefall."
} else {
  Push-Location $desk
  try {
    if (-not (Test-Quiet { claude mcp get freefall })) {
      Invoke-Checked "claude" @("mcp", "add", "freefall", "--", $python, "-I", "-B", "-m", "freefall.cli", "mcp")
    }
  } finally {
    Pop-Location
  }
}

Write-Step "Shortcuts"
$powershell = Join-Path $env:SystemRoot "System32\WindowsPowerShell\v1.0\powershell.exe"
$record = Join-Path $studio "office\windows\Record-Day.ps1"
# The Start menu always (press the Windows key and type Akhilreddydanda), and the desktop unless it is kept in the
# organization's OneDrive: nothing of the channel goes to an employer's cloud.
$places = @([Environment]::GetFolderPath("Programs"))
$desktop = [Environment]::GetFolderPath("Desktop")
if (Test-Inside $desktop $work) {
  Write-Host "Your desktop is kept in your organization's OneDrive, so the two shortcuts are in the Start menu only:"
  Write-Host "press the Windows key and type Akhilreddydanda."
} else {
  $places += $desktop
}
foreach ($place in $places) {
  if (-not $place -or -not (Test-Path -LiteralPath $place)) { continue }
  New-Shortcut (Join-Path $place "Akhilreddydanda - Record day.lnk") $powershell ('-NoProfile -ExecutionPolicy Bypass -NoExit -File "{0}"' -f $record) $studio
  New-Shortcut (Join-Path $place "Akhilreddydanda - Publish desk.lnk") $powershell "-NoProfile -ExecutionPolicy Bypass -NoExit -Command claude" $desk
}

Write-Host ""
Write-Host "Done here. Your studio copy is $studio : use that one from now on."
