<#
.SYNOPSIS
Akhilreddydanda office: one command that says what is installed, installs what is missing after asking, and runs the setup
scripts in office\windows.

.DESCRIPTION
Run it once in each of the two Windows accounts, from Command Prompt (office\OFFICE.md):

  your own account:    powershell -ExecutionPolicy Bypass -File office\setup-windows.ps1 -Role Owner
  the office account:  the desktop shortcut "Akhilreddydanda - set up the office" that the first run leaves there, or
                       powershell -ExecutionPolicy Bypass -File office\setup-windows.ps1 -Role Office

It asks before anything that changes the PC, never reads, writes or shows a key, and is safe to run again: what is
done is skipped. The copying, building and seeding are done by office\windows\Setup-Owner.ps1 and Setup-Office.ps1.

.PARAMETER Role
Owner: your own account. Office: the office account. Admin: the steps for the whole PC, in the administrator window
that Owner opens.

.PARAMETER CheckOnly
Says what is there and what is missing. Changes nothing.

.PARAMETER RepoUrl
Clone address of your channel repository, for a copy that has none (a ZIP download).

.PARAMETER DeliveryRoot
Where finished videos go. Asked for when left out.

.PARAMETER OfficeUser
Name of the office account. Owner passes it to the administrator window.

.PARAMETER FfmpegFrom
The folder of your own ffmpeg. Owner passes it to the administrator window, which copies it for the office account.

.PARAMETER Resumed
Set by setup when it starts itself again from the office's own copy. Not for typing by hand.
#>
[CmdletBinding()]
param(
  [ValidateSet("Owner", "Office", "Admin")][string]$Role,
  [switch]$CheckOnly,
  [string]$RepoUrl = "",
  [string]$DeliveryRoot = "",
  [string]$OfficeUser = "",
  [string]$FfmpegFrom = "",
  [switch]$Resumed
)
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"   # downloads are many times faster without the progress bar

# An organization can hold PowerShell to a restricted mode in which most of this script may not run.
if ("$($ExecutionContext.SessionState.LanguageMode)" -ne "FullLanguage") {
  Write-Host "STOPPED: PowerShell is restricted on this PC by its organization (language mode: $($ExecutionContext.SessionState.LanguageMode)). The office cannot be set up here." -ForegroundColor Red
  exit 1
}

$windows = Join-Path $PSScriptRoot "windows"
if (-not (Test-Path (Join-Path $windows "Office-Common.ps1"))) {
  Write-Host "STOPPED: office\windows is missing. Run this from a complete copy of the repository." -ForegroundColor Red
  exit 1
}
. (Join-Path $windows "Office-Common.ps1")

# Reviewed or checked on 23 December 2026. A newer version is a new review, not an edit of these lines.
# (Munder Difflin's reviewed commit and its patches are in office\windows\Setup-Office.ps1 and office\patches.)
$FreefallRepo = "https://github.com/walidboulanouar/freefall.git"
$FreefallCommit = "b0e717715a1a4edb1899feff874deb7fb26cf719"
$FreefallMsiUrl = "https://github.com/walidboulanouar/freefall/releases/download/v0.3.0/Freefall-windows-x64.msi"
$FreefallMsiSha256 = "3d8e58fe9de50db96f83176f8855cac56ed002b3a0c885660820832f03c96da9"
# Private copies for an account that lacks them. The fingerprints are the publishers' own (nodejs.org SHASUMS256.txt)
# or those of the winget catalog (Python.Python.3.12 3.12.10, Gyan.FFmpeg 9.1).
$NodeZip = "node-v22.24.0-win-x64"
$NodeZipSha256 = "4263b6f719b291ceec663d4416100e745429f3981e76eb97d362409e635e3366"
$PythonSetup = "python-3.12.10-amd64.exe"
$PythonSetupSha256 = "67b5635e80ea51072b87941312d00ec8927c4db9ba18938f7ad2d27b328b95fb"
$FfmpegZip = "ffmpeg-9.1-full_build"
$FfmpegZipSha256 = "f9a83be8f97b8989a223a15e4af234accd0842bacf7c126af5a3aae759785e48"

$repoRoot = Split-Path -Parent $PSScriptRoot
$publicDir = Join-Path $env:PUBLIC "Akhilreddydanda"
$managedDir = Join-Path $env:ProgramFiles "ClaudeCode"
# What the administrator window leaves for the office account: only administrators can change it.
$sharedDir = Join-Path $env:ProgramFiles "Akhilreddydanda"
$sharedFfmpeg = Join-Path $sharedDir "ffmpeg\bin"
$launcher = Join-Path $sharedDir "office-setup.cmd"
$launcherName = "Akhilreddydanda - set up the office"
$officeFullName = "Akhilreddydanda office"
$officeNote = "Akhilreddydanda office: standard, no keys"   # how setup knows the account again (48 characters at most)
# A name Windows takes for a local account and that is safe on a command line.
$officeNameRule = "^[A-Za-z][A-Za-z0-9_-]{0,19}$"
$powershellExe = Join-Path $env:SystemRoot "System32\WindowsPowerShell\v1.0\powershell.exe"

$script:LeftToDo = New-Object System.Collections.Generic.List[string]
$script:WingetPath = $null

# ---------------------------------------------------------------- talking

function Write-Ok([string]$Text) { Write-Host "  ok    $Text" -ForegroundColor Green }
function Write-Note([string]$Text) { Write-Host "  note  $Text" -ForegroundColor Yellow }
function Write-Miss([string]$Text) { Write-Host "  miss  $Text" -ForegroundColor Yellow }
function Add-Todo([string]$Text) { Write-Host "  todo  $Text" -ForegroundColor Yellow; $script:LeftToDo.Add($Text) }

function Ask([string]$Question) {
  if ($CheckOnly) { Add-Todo $Question; return $false }
  return ((Read-Host "  ASK   $Question [y/N]") -match "^\s*(y|yes)\s*$")
}

function Stop-Setup([string]$Why) {
  Write-Host ""
  Write-Host "STOPPED: $Why" -ForegroundColor Red
  if ($Role -eq "Admin") { [void](Read-Host "Press Enter to close this window") }
  exit 1
}

# One step of several: when it fails it goes on the list, and the steps after it still run.
function Invoke-Step([string]$What, [scriptblock]$Do) {
  try { & $Do } catch { Add-Todo "${What} stopped: $($_.Exception.Message)" }
}

# Stops when something needed is missing; under -CheckOnly it only reports it.
function Require([bool]$Met, [string]$Why) {
  if ($Met) { return }
  if ($CheckOnly) { Add-Todo $Why } else { Stop-Setup $Why }
}

function Show-Check([bool]$Met, [string]$Have, [string]$Missing) {
  if ($Met) { Write-Ok $Have } else { Add-Todo $Missing }
}

# ---------------------------------------------------------------- programs, PATH, downloads

# The PATH that Windows keeps for the whole PC ("Machine") or for this account ("User").
function Get-SavedPath([string]$Scope) {
  return [string][Environment]::GetEnvironmentVariable("Path", $Scope)
}

# What was installed a moment ago is not on this window's PATH yet: add it, keep what is there.
function Update-Path {
  $all = @($env:Path -split ";")
  foreach ($scope in @("Machine", "User")) { $all += (Get-SavedPath $scope) -split ";" }
  $env:Path = ($all | Where-Object { $_ } | Select-Object -Unique) -join ";"
  Use-PrivateNode
}

# This account's own PATH as Windows keeps it, with names such as %USERPROFILE% left as they are.
function Get-UserPathText {
  $key = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey("Environment")
  try { return [string]$key.GetValue("Path", "", [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames) }
  finally { $key.Close() }
}

function Set-UserPathText([string]$Text) {
  $key = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey("Environment")
  try { $key.SetValue("Path", $Text, [Microsoft.Win32.RegistryValueKind]::ExpandString) }
  finally { $key.Close() }
  # Setting a user variable tells the programs that are open that the environment changed.
  [Environment]::SetEnvironmentVariable("AKHILREDDYDANDA_SETUP", "1", "User")
  [Environment]::SetEnvironmentVariable("AKHILREDDYDANDA_SETUP", $null, "User")
}

# Adds a folder to this account's PATH, for this window and for the ones opened later.
function Add-UserPath([string]$Folder) {
  try {
    $current = [string](Get-UserPathText)
    if (($current -split ";") -notcontains $Folder) {
      Set-UserPathText ((@($current.TrimEnd(";"), $Folder) | Where-Object { $_ }) -join ";")
    }
  } catch {
    Write-Note "$Folder could not be saved on this account's PATH ($($_.Exception.Message)); this window uses it all the same"
  }
  if (($env:Path -split ";") -notcontains $Folder) { $env:Path = "$env:Path;$Folder" }
}

# A download that must match its published fingerprint.
function Get-Verified([string]$Url, [string]$Path, [string]$Sha256) {
  if ((Test-Path -LiteralPath $Path) -and ((Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash -eq $Sha256)) { return }
  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $Path) | Out-Null
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
  Write-Host "  get   $Url"
  Invoke-WebRequest -Uri $Url -OutFile $Path -UseBasicParsing
  if ((Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash -ne $Sha256) {
    Remove-Item -LiteralPath $Path -Force
    throw "The download from $Url does not match its expected fingerprint. Nothing from it was used."
  }
  Write-Ok "fingerprint matches: $(Split-Path -Leaf $Path)"
}

# Starts a program and waits for it alone, not for helpers it leaves running. Gives its exit code.
function Start-Waited([string]$File, [string]$Arguments) {
  $run = Start-Process -FilePath $File -ArgumentList $Arguments -PassThru
  $null = $run.Handle   # without this, Windows PowerShell 5.1 loses the exit code
  $run.WaitForExit()
  return $run.ExitCode
}

# The folder a program on PATH really is in (a winget shortcut is followed), or "".
function Get-ToolFolder([string]$Name) {
  $found = Get-Command "$Name.exe" -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $found) { return "" }
  $file = [string]$found.Source
  try {
    $item = Get-Item -LiteralPath $file -ErrorAction Stop
    if ($item.LinkType -eq "SymbolicLink" -and $item.Target) { $file = [string]@($item.Target)[0] }
  } catch { }
  return (Split-Path -Parent $file)
}

# The folder of a program every account can run: on the PC's own PATH and outside any user's folder. "" when none.
function Find-ForAll([string]$Exe) {
  foreach ($folder in ((Get-SavedPath "Machine") -split ";")) {
    $folder = $folder.Trim().Trim('"').TrimEnd("\")
    if (-not $folder -or (Test-InUserFolder $folder)) { continue }
    # Put together as text: Join-Path stops on a PATH entry whose drive is not there. An entry Windows cannot read
    # as a path is skipped.
    try { if (Test-Path -LiteralPath ($folder + "\" + $Exe) -PathType Leaf) { return $folder } } catch { }
  }
  return ""
}

# A full ffmpeg build that every account can run: one on the PC's own PATH, or the copy setup made. "" when none.
function Find-FfmpegForAll {
  $folder = Find-ForAll "ffmpeg.exe"
  if ($folder -and (Test-Ffmpeg $folder)) { return $folder }
  if (Test-Ffmpeg $sharedFfmpeg) { return $sharedFfmpeg }
  return ""
}

# ---------------------------------------------------------------- winget

# winget by its full path: on some PCs Windows has it but it is not on PATH. "" when it does not run here.
function Find-Winget {
  if ($null -ne $script:WingetPath) { return $script:WingetPath }
  $candidates = @()
  $onPath = Get-Command winget.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($onPath) { $candidates += [string]$onPath.Source }
  $candidates += (Join-Path $env:LOCALAPPDATA "Microsoft\WindowsApps\winget.exe")
  foreach ($candidate in $candidates) {
    if (Get-Text { & $candidate --version }) { $script:WingetPath = $candidate; return $candidate }
  }
  return ""
}

function Get-Winget {
  $winget = Find-Winget
  if ($winget -or $CheckOnly) { return $winget }
  Write-Note "winget, the Windows package installer, does not run in this account."
  if (Ask "Register the App Installer that Windows already has?") {
    try { Add-AppxPackage -RegisterByFamilyName -MainPackage Microsoft.DesktopAppInstaller_8wekyb3d8bbwe } catch { Write-Note $_.Exception.Message }
    $winget = Find-Winget
  }
  if (-not $winget -and (Ask "Install winget with Microsoft's module Microsoft.WinGet.Client (PowerShell Gallery)?")) {
    try {
      [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
      Install-PackageProvider -Name NuGet -Force -Scope CurrentUser | Out-Null
      Install-Module -Name Microsoft.WinGet.Client -Repository PSGallery -Scope CurrentUser -Force
      Repair-WinGetPackageManager | Out-Host
    } catch { Write-Note $_.Exception.Message }
    Update-Path
    $winget = Find-Winget
  }
  if (-not $winget) {
    $script:WingetPath = ""
    Write-Note "Without winget, install the programs by hand from the links given, then run setup again."
  }
  return $winget
}

# Installs a winget package after asking. It returns nothing, so that winget writes to the window itself; whether the
# program is there afterwards is checked by the caller.
function Install-WithWinget([string]$Id, [string]$What, [string[]]$Extra, [string]$ByHand) {
  if ($CheckOnly) { Add-Todo "install $What"; return }
  $winget = Get-Winget
  if (-not $winget) { Add-Todo "install $What by hand: $ByHand"; return }
  if (-not (Ask "Install $What (winget package $Id, accepting its license)?")) { Add-Todo "install $What"; return }
  $previous = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  try { & $winget install --id $Id -e --source winget --accept-source-agreements --accept-package-agreements @Extra }
  finally { $ErrorActionPreference = $previous }
  if ($LASTEXITCODE -ne 0) { Write-Note "winget ended with code $LASTEXITCODE for $What" }
  Update-Path
}

# ---------------------------------------------------------------- what is installed

function Test-NodeOk { $major = Get-NodeMajor; return ($major -ge 22 -and $major -le 24) }

function Get-Claude {
  $found = Get-Command claude -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($found) { return [string]$found.Source }
  $native = Join-Path $env:USERPROFILE ".local\bin\claude.exe"
  if (Test-Path -LiteralPath $native) { return $native }
  return ""
}

# Member of Administrators, elevated or not. When it cannot tell it says yes: the check guards the office.
function Test-AdminMember {
  $groups = Get-Text { & (Join-Path $env:SystemRoot "System32\whoami.exe") /groups /fo csv /nh }
  if (-not $groups) { return $true }
  return ($groups -match "S-1-5-32-544")
}

# Claude Code rules that the PC's organization sets through Windows (group policy), or "". Where there are any, Claude
# Code reads the files in Program Files no more: it takes its rules from the first place that has some
# (code.claude.com/docs/en/managed-settings, "How Claude Code combines managed sources").
function Get-ClaudePolicy {
  $entry = Get-ItemProperty -Path "HKLM:\SOFTWARE\Policies\ClaudeCode" -Name Settings -ErrorAction SilentlyContinue
  if (-not $entry) { return "" }
  return ([string]$entry.Settings).Trim()
}

# True when the Claude Code rules of this PC, which only administrators can change, have a line of this shape.
function Test-ManagedRule([string]$Pattern) {
  $policy = Get-ClaudePolicy
  if ($policy) { return ($policy -match $Pattern) }
  $files = @((Join-Path $managedDir "managed-settings.json"))
  $more = Join-Path $managedDir "managed-settings.d"
  if (Test-Path -LiteralPath $more) { $files += @(Get-ChildItem -Path $more -Filter "*.json" -File -ErrorAction SilentlyContinue | ForEach-Object { $_.FullName }) }
  foreach ($file in $files) {
    try {
      if ((Test-Path -LiteralPath $file) -and ([IO.File]::ReadAllText($file) -match $Pattern)) { return $true }
    } catch { }
  }
  return $false
}

function Test-NoBypassPolicy { return (Test-ManagedRule '"disableBypassPermissionsMode"\s*:\s*"disable"') }

# The stronger rules (office\templates\managed-settings.locks.json): no claude.ai connectors, auto mode or cloud tasks.
function Test-OfficeLocks { return (Test-ManagedRule '"disableClaudeAiConnectors"\s*:\s*true') }

# The office account that setup made earlier (it carries a note, whose first word is the office's name at that time), or
# the one with a given name. $null when none.
function Find-OfficeAccount([string]$Name) {
  try {
    if ($Name) { return (Get-LocalUser -Name $Name -ErrorAction SilentlyContinue) }
    return (Get-LocalUser | Where-Object { $_.Description -like "* office: standard, no keys" } | Select-Object -First 1)
  } catch {
    return $null
  }
}

# The file the office account starts its setup with: it downloads the office's own copy and runs setup there. It
# refuses any account but the office's: an administrator, yours (it has the studio copy), or one with another name.
function Get-LauncherText([string]$Url, [string]$Branch, [string]$Account) {
  $named = 'rem (the office account was not there when this was written)'
  if ($Account -match $officeNameRule) { $named = 'if /i not "%USERNAME%"=="{0}" goto notoffice' -f $Account }
  $lines = @(
    '@echo off',
    'rem Akhilreddydanda office: sets up the office account. Written by office\setup-windows.ps1 in its administrator window.',
    'rem Run it in the office account only: a standard account, not your own.',
    'setlocal',
    'title Akhilreddydanda office setup',
    'set "CHANNEL=%USERPROFILE%\Akhilreddydanda\channel"',
    '%SystemRoot%\System32\whoami.exe /groups | %SystemRoot%\System32\find.exe "S-1-5-32-544" >nul',
    'if not errorlevel 1 goto notoffice',
    'if exist "%USERPROFILE%\Akhilreddydanda\studio" goto notoffice',
    $named,
    'if exist "%CHANNEL%\office\setup-windows.ps1" goto setup',
    'rem A download that was cut off is thrown away. An empty folder too; one with something in it is not touched.',
    'if exist "%CHANNEL%.new" rmdir /s /q "%CHANNEL%.new"',
    'if exist "%CHANNEL%" rmdir "%CHANNEL%" 2>nul',
    'if exist "%CHANNEL%" goto halfway',
    'where git >nul 2>nul',
    'if errorlevel 1 goto nogit',
    'echo Getting the channel from GitHub ...',
    ('git clone -c core.autocrlf=false -b "{0}" "{1}" "%CHANNEL%.new"' -f $Branch, $Url),
    'if errorlevel 1 goto failed',
    'move "%CHANNEL%.new" "%CHANNEL%" >nul',
    'if errorlevel 1 goto failed',
    ':setup',
    'powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%CHANNEL%\office\setup-windows.ps1" -Role Office',
    'goto end',
    ':notoffice',
    'echo This is not the office account: it is an administrator, your own account, or one with another name.',
    'echo Sign in to the office account and start this there.',
    'goto end',
    ':nogit',
    'echo Git is not available in this account. In your own account, run the setup with -Role Owner again',
    'echo and let its administrator window install Git for all accounts.',
    'goto end',
    ':failed',
    'echo The download did not work. Check the internet connection, then start this again.',
    'goto end',
    ':halfway',
    'echo The channel folder is there but is not whole: an earlier download was cut off.',
    'echo Open Command Prompt, type this line, press Enter, and start this again:',
    'echo   rmdir /s /q "%CHANNEL%"',
    ':end',
    'echo.',
    'pause'
  )
  return (($lines -join "`r`n") + "`r`n")
}

# The shortcut to it on the desktop that every account sees. Only administrators can put something there.
function Get-LauncherLink {
  return (Join-Path ([Environment]::GetFolderPath("CommonDesktopDirectory")) "$launcherName.lnk")
}

# The launcher as it should be now: for this repository, its branch and the office account that is there.
function Get-WantedLauncher([string]$Url) {
  $account = Find-OfficeAccount $OfficeUser
  if (-not $account) { $account = Find-OfficeAccount "" }
  $name = ""
  if ($account) { $name = [string]$account.Name }
  return (Get-LauncherText $Url (Get-OfficeSettings).branch $name)
}

function Test-Launcher([string]$Url) {
  if (-not (Test-Path -LiteralPath $launcher)) { return $false }
  if (-not (Test-PlainUrl $Url)) { return $true }
  return ([IO.File]::ReadAllText($launcher) -eq (Get-WantedLauncher $Url))
}

# Everything setup looks at, read once.
function Get-State {
  $state = @{}
  $state.Winget = Find-Winget
  $state.Git = Get-Text { git --version }
  $state.GitForAll = [bool](Find-ForAll "git.exe")
  $state.Node = Get-Text { node --version }
  $state.NodeMajor = Get-NodeMajor
  $state.NodeForAll = [bool](Find-ForAll "node.exe")
  $state.Ffmpeg = Test-Ffmpeg
  $state.FfmpegForAll = Find-FfmpegForAll
  $state.Python = Find-BuildPython
  $state.PythonForAll = Find-BuildPython -ForAll
  $state.Tools = Get-BuildTools
  $state.Claude = Get-Claude
  return $state
}

function Get-Reach([bool]$Here, [bool]$ForAll) {
  if ($ForAll) { return "for all accounts" }
  if ($Here) { return "in this account only" }
  return ""
}

# Says what is installed and what is missing ("miss"). For your own account it also says what the office account
# will find. The steps after it decide what goes on the list of things left to do.
function Show-State([hashtable]$State) {
  Write-Step "What is installed"
  if ($Role -ne "Office") {
    if ($State.Winget) {
      $where = ""
      if (-not (Get-Command winget.exe -ErrorAction SilentlyContinue)) { $where = " (not on PATH; setup uses its full path)" }
      Write-Ok ("winget " + (Get-Text { & $State.Winget --version }) + $where)
    } else {
      Write-Note "winget does not run here; setup offers to repair it when it needs it"
    }
  }
  if ($State.Git) { Write-Ok ("$($State.Git -replace '^git version ', 'Git '), " + (Get-Reach $true $State.GitForAll)) }
  else { Write-Miss "Git for Windows" }

  if ($State.NodeMajor -ge 22 -and $State.NodeMajor -le 24) { Write-Ok ("Node $($State.Node), " + (Get-Reach $true $State.NodeForAll) + "; it stays as it is") }
  elseif ($State.NodeMajor) { Write-Miss "Node $($State.Node) is installed and stays as it is; the channel needs 22 to 24, so setup offers a private Node 22 beside it" }
  else { Write-Miss "Node 22 to 24 (setup offers a private Node 22)" }

  if ($State.Ffmpeg) { Write-Ok ("ffmpeg, the full build, " + (Get-Reach $true ([bool]$State.FfmpegForAll))) }
  elseif ($State.FfmpegForAll) { Write-Ok "ffmpeg, the full build, in $($State.FfmpegForAll)" }
  else { Write-Miss "the full ffmpeg build" }

  if ($State.Claude) { Write-Ok ("Claude Code " + ((Get-Text { & $State.Claude --version }) -replace '\s*\(.*$', '') + ", in this account only") }
  else { Write-Miss "Claude Code" }

  $python = $State.Python
  if ($Role -ne "Office" -and $State.PythonForAll) { $python = $State.PythonForAll }
  if ($python) { Write-Ok ("Python for the office app's build: $python, " + (Get-Reach $true ([bool]$State.PythonForAll))) }
  else { Write-Miss "a Python from 3.8 to 3.13, to build the office app (its build tool fails with newer ones)" }

  $tools = $State.Tools
  if ($tools.Tools) { Write-Ok "Visual Studio C++ build tools $($tools.Version) in $($tools.Path)" }
  elseif ($tools.Path) { Write-Miss "the C++ build tools: Visual Studio $($tools.Version) is there without them" }
  else { Write-Miss "Visual Studio Build Tools 2022 with the C++ tools, to build the office app" }
  if ($tools.Tools) {
    if (-not $tools.Sdk) { Write-Miss "a Windows SDK in Visual Studio (part of 'Desktop development with C++')" }
    if ($tools.Spectre) { Write-Ok "its Spectre-mitigated libraries" }
    else { Write-Miss "the Spectre-mitigated libraries of the C++ build tools (the office app's terminal part needs them)" }
  }
  $smart = Get-ItemProperty -Path "HKLM:\SYSTEM\CurrentControlSet\Control\CI\Policy" -Name VerifiedAndReputablePolicyState -ErrorAction SilentlyContinue
  if ($smart -and $smart.VerifiedAndReputablePolicyState -eq 1) { Write-Note "Smart App Control is on: Windows may block programs built on this PC, such as parts of the office app" }
}

# ---------------------------------------------------------------- private copies for one account

# A private Node 22 in this account: no administrator rights, and the PC's own Node stays as it is.
function Use-PortableNode([switch]$Persist) {
  $folder = Join-Path $OfficeRoot "tools\$NodeZip"
  # Written last, so that a window closed while it unpacked does not leave half a Node in use.
  $whole = Join-Path $folder "unpacked.txt"
  if (-not ((Test-Path -LiteralPath (Join-Path $folder "node.exe")) -and (Test-Path -LiteralPath $whole))) {
    if (-not (Ask "Download a private Node 22 into this account (about 35 MB from nodejs.org, fingerprint checked)? The PC's own Node stays as it is.")) { return $false }
    $zip = Join-Path $OfficeRoot "tools\$NodeZip.zip"
    try {
      Get-Verified "https://nodejs.org/dist/v22.24.0/$NodeZip.zip" $zip $NodeZipSha256
      Write-Host "  wait  unpacking it takes a few minutes ..."
      Expand-Archive -LiteralPath $zip -DestinationPath (Join-Path $OfficeRoot "tools") -Force
      Write-Utf8 $whole "Unpacked whole by office\setup-windows.ps1.`r`n"
      Remove-Item -LiteralPath $zip -Force
    } catch {
      Add-Todo "the private Node 22 was not installed: $($_.Exception.Message)"
      return $false
    }
  }
  Use-PrivateNode
  if ($Persist) {
    Add-UserPath $folder
    if (Find-ForAll "node.exe") { Write-Note "in a Command Prompt of your own the PC's Node still comes first; setup, Record day and the office use the private Node 22" }
  }
  return (Test-NodeOk)
}

# ffmpeg for the office account: the copy the administrator window made, else a download of its own.
function Get-OwnFfmpeg {
  if (Test-Ffmpeg $sharedFfmpeg) {
    if (Ask "Use the ffmpeg in $sharedFfmpeg in this account (adds that folder to this account's PATH)?") { Add-UserPath $sharedFfmpeg }
    return
  }
  $folder = Join-Path $OfficeRoot "tools\$FfmpegZip\bin"
  if (-not (Test-Ffmpeg $folder)) {
    if (-not (Ask "Download ffmpeg 9.1, the full build, into this account (a few hundred MB from github.com/GyanD/codexffmpeg, fingerprint checked)?")) { return }
    $zip = Join-Path $OfficeRoot "tools\$FfmpegZip.zip"
    try {
      Get-Verified "https://github.com/GyanD/codexffmpeg/releases/download/9.1/$FfmpegZip.zip" $zip $FfmpegZipSha256
      Write-Host "  wait  unpacking ..."
      Expand-Archive -LiteralPath $zip -DestinationPath (Join-Path $OfficeRoot "tools") -Force
      Remove-Item -LiteralPath $zip -Force
    } catch {
      Add-Todo "ffmpeg was not downloaded: $($_.Exception.Message)"
      return
    }
  }
  if (Test-Ffmpeg $folder) { Add-UserPath $folder } else { Add-Todo "the downloaded ffmpeg does not run in this account" }
}

# Python 3.12 for the office app's build, from python.org. It changes nothing else: no PATH entry, no launcher, no
# file types. With -AllUsers it goes to Program Files (administrator window), else into this account.
function Install-BuildPython([switch]$AllUsers) {
  $whom = "this account"
  $all = 0
  if ($AllUsers) { $whom = "all accounts"; $all = 1 }
  if (-not (Ask "Install Python 3.12 for $whom (python.org, fingerprint checked; no PATH entry, launcher or file types)? The office app's build needs a Python from 3.8 to 3.13.")) {
    Add-Todo "a Python from 3.8 to 3.13, to build the office app"
    return
  }
  $setup = Join-Path $OfficeRoot "downloads\$PythonSetup"
  try {
    Get-Verified "https://www.python.org/ftp/python/3.12.10/$PythonSetup" $setup $PythonSetupSha256
    $code = Start-Waited $setup "/passive InstallAllUsers=$all PrependPath=0 AssociateFiles=0 Shortcuts=0 Include_launcher=0 Include_doc=0 Include_test=0"
  } catch {
    Add-Todo "Python 3.12 was not installed: $($_.Exception.Message)"
    return
  }
  if ($code -eq 3010) { Write-Note "Windows wants a restart to finish installing Python" }
  elseif ($code -ne 0) { Write-Note "the Python installer ended with code $code" }
}

function Install-Claude {
  $new = $false
  if (-not (Get-Claude)) {
    if ($CheckOnly) { Add-Todo "install Claude Code"; return }
    Write-Note "Anthropic's installer shows no progress while it downloads: give it a few minutes."
    if (Ask "Install Claude Code in this account with Anthropic's installer (runs https://claude.ai/install.ps1)?") {
      $previous = $ErrorActionPreference
      $ErrorActionPreference = "Continue"
      try { & $powershellExe -NoProfile -ExecutionPolicy Bypass -Command "irm https://claude.ai/install.ps1 | iex" }
      finally { $ErrorActionPreference = $previous }
      Update-Path
      $new = $true
    }
  }
  # Anthropic's installer does not put its folder on PATH, and the office app looks for claude there.
  $bin = Join-Path $env:USERPROFILE ".local\bin"
  if (-not $CheckOnly -and (Test-Path -LiteralPath (Join-Path $bin "claude.exe")) -and -not (Get-Command claude -CommandType Application -ErrorAction SilentlyContinue)) {
    if ($new -or (Ask "Claude Code is installed but not on this account's PATH. Add its folder ($bin)?")) {
      Add-UserPath $bin
      Write-Ok "setup added Claude Code's folder to this account's PATH: nothing for you to do, whatever its installer said above"
    }
  }
  Show-Check ([bool](Get-Claude)) "Claude Code is installed in this account" "Claude Code (https://code.claude.com/docs/en/setup)"
}

# ---------------------------------------------------------------- the whole PC (administrator window)

function Install-GitForAll {
  if (Find-ForAll "git.exe") { Write-Ok "Git, for all accounts"; return }
  $extra = @("--scope", "machine")
  if (Test-Tool "git") {
    Write-Note "Git is installed for one account only; the office account needs it too."
    $extra += "--force"   # without it winget only looks for a newer version of the Git that is there
  }
  Install-WithWinget "Git.Git" "Git for all accounts" $extra "https://git-scm.com/download/win (run its installer as administrator)"
  if (-not $CheckOnly) { Show-Check ([bool](Find-ForAll "git.exe")) "Git, for all accounts" "Git for all accounts: install it from https://git-scm.com/download/win as administrator" }
}

# True while the Visual Studio Installer runs: its setup.exe, which is what Microsoft's own setup module looks for
# (microsoft/VisualStudioDSC). With -Anywhere also a setup.exe elsewhere in Visual Studio's folder: the installer can
# go on from there after it updated itself.
function Test-VsInstallerBusy([switch]$Anywhere) {
  $setup = Join-Path $VsInstallerDir "setup.exe"
  $base = (Split-Path -Parent $VsInstallerDir).TrimEnd("\") + "\"
  foreach ($process in @(Get-Process -Name setup -ErrorAction SilentlyContinue)) {
    $path = ""
    try { $path = [string]$process.Path } catch { }
    if (-not $path) { continue }
    if ($path -eq $setup) { return $true }
    if ($Anywhere -and $path.StartsWith($base, [StringComparison]::OrdinalIgnoreCase)) { return $true }
  }
  return $false
}

# The Visual Studio Installer can update itself first and go on in a new process: wait for that one too.
function Wait-VsInstaller {
  $until = (Get-Date).AddHours(1)
  $said = $false
  while ((Test-VsInstallerBusy -Anywhere) -and (Get-Date) -lt $until) {
    if (-not $said) { Write-Host "  wait  the Visual Studio Installer is still working ..."; $said = $true }
    Start-Sleep -Seconds 5
  }
}

function Install-Compiler {
  $tools = Get-BuildTools
  if (Test-BuildTools $tools) { Write-Ok "C++ build tools with the Spectre-mitigated libraries"; return }
  $byHand = "open the Visual Studio Installer, press Modify, tick 'Desktop development with C++', and under 'Individual components' search Spectre and tick the newest 'MSVC ... x64/x86 Spectre-mitigated libs (Latest)'"
  if (-not $tools.Path) {
    $override = "--wait --passive --norestart --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended --add $VcSpectreId"
    Install-WithWinget "Microsoft.VisualStudio.2022.BuildTools" "Visual Studio Build Tools 2022 with the C++ tools and Spectre-mitigated libraries (several GB)" @("--override", $override) "https://visualstudio.microsoft.com/visual-cpp-build-tools/ ; then $byHand"
  } else {
    $what = "the Spectre-mitigated libraries (a few hundred MB)"
    $add = "--add $VcSpectreId"
    if (-not ($tools.Tools -and $tools.Sdk)) {
      $workload = "Microsoft.VisualStudio.Workload.NativeDesktop"
      if ($tools.Product -eq "Microsoft.VisualStudio.Product.BuildTools") { $workload = "Microsoft.VisualStudio.Workload.VCTools" }
      $what = "the C++ tools and their Spectre-mitigated libraries (several GB)"
      $add = "--add $workload --includeRecommended $add"
    }
    if ($CheckOnly) { Add-Todo "add $what to Visual Studio"; return }
    if (-not (Ask "Add $what to the Visual Studio in $($tools.Path)?")) { Add-Todo "add $what to Visual Studio: $byHand"; return }
    $setup = Join-Path $VsInstallerDir "setup.exe"
    if (-not (Test-Path -LiteralPath $setup)) { Add-Todo "the Visual Studio Installer is not where it should be; $byHand"; return }
    if (Test-VsInstallerBusy) { Add-Todo "the Visual Studio Installer is open or still working: close it, then run setup again"; return }
    # The installation is named the way Microsoft's own setup module names it (product and channel), else by its folder.
    $which = '--installPath "{0}"' -f $tools.Path
    if ($tools.Product -match "^[A-Za-z0-9.]+$" -and $tools.Channel -match "^[A-Za-z0-9.]+$") { $which = "--productId $($tools.Product) --channelId $($tools.Channel)" }
    Write-Host "  wait  the Visual Studio Installer shows its own progress window ..."
    $code = Start-Waited $setup "modify $which $add --passive --norestart"
    Wait-VsInstaller
    if (@(3010, 862968) -contains $code) { Write-Note "Windows wants a restart to finish this" }
    elseif ($code -ne 0 -and -not (Test-BuildTools (Get-BuildTools))) { Write-Note "the Visual Studio Installer ended with code $code" }
  }
  if (-not $CheckOnly) { Show-Check (Test-BuildTools (Get-BuildTools)) "C++ build tools with the Spectre-mitigated libraries" "the C++ build tools are not complete yet: $byHand" }
}

# ffmpeg for the office account, which cannot see a copy that is only in your account.
function Install-FfmpegForAll {
  $there = Find-FfmpegForAll
  if ($there) { Write-Ok "ffmpeg, the full build, for all accounts: $there"; return }
  $from = $FfmpegFrom
  if (-not ($from -and (Test-Ffmpeg $from))) { $from = Get-ToolFolder "ffmpeg" }
  if ($from -and (Test-Ffmpeg $from)) {
    if ($CheckOnly) { Add-Todo "copy ffmpeg for the office account"; return }
    if (-not (Ask "Copy your ffmpeg from $from to $sharedFfmpeg, where the office account can use it?")) { Add-Todo "ffmpeg for the office account (it can download its own in its setup)"; return }
    New-Item -ItemType Directory -Force -Path $sharedFfmpeg | Out-Null
    foreach ($file in @(Get-ChildItem -LiteralPath $from -File | Where-Object { @("ffmpeg.exe", "ffprobe.exe") -contains $_.Name -or $_.Extension -eq ".dll" })) {
      Copy-Item -LiteralPath $file.FullName -Destination (Join-Path $sharedFfmpeg $file.Name) -Force
    }
    if (Test-Ffmpeg $sharedFfmpeg) { Write-Ok "ffmpeg copied to $sharedFfmpeg" }
    else {
      Remove-Item -LiteralPath (Split-Path -Parent $sharedFfmpeg) -Recurse -Force -ErrorAction SilentlyContinue
      Add-Todo "the copy of ffmpeg does not run from $sharedFfmpeg; the office account can download its own in its setup"
    }
    return
  }
  Install-WithWinget "Gyan.FFmpeg" "ffmpeg, the full build, for all accounts" @("--scope", "machine") "https://www.gyan.dev/ffmpeg/builds/ (ffmpeg-release-full; add its bin folder to PATH)"
  if (-not $CheckOnly) { Show-Check ([bool](Find-FfmpegForAll)) "ffmpeg, the full build, for all accounts" "ffmpeg for all accounts" }
}

# Asks for the office account's name until it fits. "" after five tries that did not.
function Read-OfficeName {
  for ($attempt = 0; $attempt -lt 5; $attempt++) {
    $name = ([string](Read-Host "  ASK   Name for the office account: letters and digits, no spaces, 20 at most (Enter for office)")).Trim()
    if (-not $name) { return "office" }
    if ($name -match $officeNameRule) { return $name }
    Write-Note "'$name' does not fit: start with a letter, then only letters, digits, - or _, no spaces, 20 at most. Once more."
  }
  return ""
}

function Read-NewPassword([string]$Name) {
  for ($attempt = 0; $attempt -lt 5; $attempt++) {
    $first = Read-Host "  ASK   A password for '$Name' (you type it when you sign in to it)" -AsSecureString
    $again = Read-Host "  ASK   The same password once more" -AsSecureString
    $one = (New-Object Management.Automation.PSCredential "x", $first).GetNetworkCredential().Password
    $two = (New-Object Management.Automation.PSCredential "x", $again).GetNetworkCredential().Password
    if ($one -and $one -ceq $two) { return $first }
    Write-Note "empty, or not the same twice: once more"
  }
  return $null
}

# An office account that is there: a standard user, and marked so that setup knows it again the next time.
function Confirm-OfficeAccount($Account) {
  Write-Ok "the account '$($Account.Name)' is there"
  # An account that setup made is a standard user: in the Users group, or it could not sign in.
  if ($Account.Description -eq $officeNote -and -not $CheckOnly) { try { Add-LocalGroupMember -SID "S-1-5-32-545" -Member $Account.Name -ErrorAction Stop } catch { } }
  try {
    if (Get-LocalGroupMember -SID "S-1-5-32-544" -ErrorAction Stop | Where-Object { $_.SID.Value -eq $Account.SID.Value }) {
      Add-Todo "'$($Account.Name)' is an administrator: make it a standard user in Settings, Accounts, Other users"
      return
    }
  } catch {
    Write-Note "check in Settings, Accounts, Other users that '$($Account.Name)' is a standard user (its own setup refuses an administrator)"
  }
  if ($Account.Description -eq $officeNote) { return }
  if (Ask "Is '$($Account.Name)' an account for the office alone? Setup then marks it (its description becomes '$officeNote'), to know it again next time.") {
    Set-LocalUser -Name $Account.Name -Description $officeNote -ErrorAction Stop
    Write-Ok "'$($Account.Name)' is marked as the office account"
  } elseif (-not $CheckOnly) {
    Add-Todo "'$($Account.Name)' is not marked as the office account: run setup again and give another name, or say yes"
  }
}

function New-OfficeAccount {
  Write-Step "The office account"
  $account = Find-OfficeAccount ""
  if (-not $account -and $OfficeUser) { $account = Find-OfficeAccount $OfficeUser }
  if ($account) { Confirm-OfficeAccount $account; return }
  if ($CheckOnly) { Add-Todo "create the office account"; return }
  $name = $OfficeUser
  if (-not $name) { $name = Read-OfficeName }
  if ($name -notmatch $officeNameRule) { Add-Todo "create the office account: '$name' is not a usable name (start with a letter, then only letters, digits, - or _, no spaces, 20 at most). Run setup again."; return }
  $account = Find-OfficeAccount $name
  if ($account) { Confirm-OfficeAccount $account; return }
  if (-not (Ask "Create a standard (not administrator) Windows account '$name' for the office? It shows as '$officeFullName' on the sign-in screen.")) {
    Add-Todo "create a standard local Windows account for the office"
    return
  }
  $why = ""
  for ($attempt = 0; $attempt -lt 3; $attempt++) {
    $password = Read-NewPassword $name
    if (-not $password) { Add-Todo "create the office account (no password was set)"; return }
    try {
      New-LocalUser -Name $name -Password $password -FullName $officeFullName -Description $officeNote -PasswordNeverExpires -AccountNeverExpires -ErrorAction Stop | Out-Null
      Add-LocalGroupMember -SID "S-1-5-32-545" -Member $name -ErrorAction Stop   # Users: a standard account
      Write-Ok "account '$name' created"
      return
    } catch {
      # Most often the PC's password rules: say why and ask for another one.
      $why = $_.Exception.Message
      Write-Note "Windows did not take that: $why"
      if (Get-LocalUser -Name $name -ErrorAction SilentlyContinue) { break }
    }
  }
  Add-Todo "the office account is not ready ($why): create a standard local account in Settings, Accounts, Other users"
}

function Set-OfficeLauncher {
  Write-Step "The office account's setup shortcut"
  $url = Get-RepoUrl $RepoUrl -NoAsk
  $link = Get-LauncherLink
  if ((Test-Launcher $url) -and (Test-Path -LiteralPath $link)) { Write-Ok "'$launcherName' is on every account's desktop"; return }
  if (-not (Test-PlainUrl $url)) {
    Write-Note "No https clone address of the repository is known here, so there is no shortcut: the office account types the two commands of office\README.md."
    return
  }
  if ($CheckOnly) { Add-Todo "the office account's setup shortcut"; return }
  if (-not (Ask "Put '$launcherName' on every account's desktop (and its small file in $sharedDir)? The office account starts its setup with it.")) {
    Add-Todo "the office account's setup shortcut (or type the two commands of office\README.md there)"
    return
  }
  New-Item -ItemType Directory -Force -Path $sharedDir | Out-Null
  [IO.File]::WriteAllText($launcher, (Get-WantedLauncher $url), [Text.Encoding]::ASCII)
  New-Shortcut $link $launcher "" $sharedDir 1
  Write-Ok "'$launcherName' is on every account's desktop"
}

function Set-NoBypassPolicy {
  Write-Step "Recommended: no bypass mode for any account on this PC"
  if (Get-ClaudePolicy) {
    # The files would be written and never read: say so rather than show them as on.
    Write-Note "This PC's organization sets Claude Code's rules through Windows, and Claude Code then does not read the"
    Write-Note "rules that setup can write. Nothing was changed here."
    if (Test-NoBypassPolicy) { Write-Ok "the organization's rules switch bypass mode off too" }
    else { Write-Note "They leave bypass mode possible: in the office only its own settings switch it off. Use a Claude account of its own there" }
    return
  }
  if (Test-NoBypassPolicy) { Write-Ok "the rule is written ($managedDir)" }
  elseif ($CheckOnly) { Add-Todo "recommended: the no-bypass rule"; return }
  else {
    Write-Note "The office app marks Claude Code's bypass warning as accepted. This rule, which the office account cannot"
    Write-Note "change, keeps its helpers asking. Claude Code on this PC, yours too, could then not switch all prompts off."
    if (Ask "Turn it on?") {
      & (Join-Path $windows "Setup-Owner.ps1") -InstallManagedSettings
      Show-Check (Test-NoBypassPolicy) "the rule is written" "the no-bypass rule was not written"
    } else {
      Write-Note "skipped; only the office account's own settings switch bypass mode off there"
    }
  }
  # The stronger rules go beside the first one, and are a choice: they bind your own Claude Code on this PC too.
  if (-not (Test-NoBypassPolicy)) { return }
  if (Test-OfficeLocks) { Write-Ok "the stronger rules are written too: no claude.ai connectors, auto mode or cloud tasks for Claude Code on this PC"; return }
  if ($CheckOnly) { Write-Note "the stronger rules for Claude Code are off (a choice: office\README.md, 'Two accounts')"; return }
  Write-Note "A choice, only for when the office is signed in to Claude with YOUR OWN Claude account: its sign-in then"
  Write-Note "reaches your claude.ai connectors (mail, drive, calendar), cloud sessions and scheduled tasks. The office's"
  Write-Note "settings switch those off, but a program misbehaving in that account could switch them on again. Stronger"
  Write-Note "rules that it cannot change: no claude.ai connectors, auto mode, cloud tasks or second Claude for Claude"
  Write-Note "Code in EVERY account of this PC, your own too. Say no when the office gets a Claude account of its own."
  if (Ask "Turn the stronger rules on as well?") {
    & (Join-Path $windows "Setup-Owner.ps1") -InstallOfficeLocks
    Show-Check (Test-OfficeLocks) "the stronger rules are written" "the stronger rules were not written"
  } else {
    Write-Note "left off; the office account's own settings still switch all of that off there"
  }
}

# Node looks for a package it does not find in every folder above a program, up to node_modules at the top of the
# drive, and Windows lets every account make that folder. A small file of that name, which only administrators can
# change, keeps other accounts, the office's too, from putting code there that your own programs would load. It is a
# file and not a folder, because npm takes a folder of that name for a project.
function Get-ModuleGuardPath {
  return (Join-Path ([IO.Path]::GetPathRoot($env:PUBLIC)) "node_modules")
}

# True when only administrators and Windows itself own a file or folder and can change it.
function Test-AdminOnly([string]$Folder) {
  $trusted = @("S-1-5-32-544", "S-1-5-18", "S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464")   # Administrators, SYSTEM, TrustedInstaller
  try {
    $acl = Get-Acl -LiteralPath $Folder
    $owner = [string]$acl.GetOwner([Security.Principal.SecurityIdentifier]).Value
    $rules = $acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier])
  } catch {
    return $false
  }
  if ($trusted -notcontains $owner) { return $false }
  foreach ($rule in $rules) {
    if ([string]$rule.AccessControlType -ne "Allow" -or $trusted -contains $rule.IdentityReference.Value) { continue }
    if (([int]$rule.FileSystemRights -band $changeRights) -ne 0) { return $false }
  }
  return $true
}

function Test-ModuleGuard {
  $guard = Get-ModuleGuardPath
  return ((Test-Path -LiteralPath $guard) -and (Test-AdminOnly $guard))
}

function Set-ModuleGuard {
  Write-Step "Recommended: a guard against packages from another account"
  $guard = Get-ModuleGuardPath
  if (Test-ModuleGuard) { Write-Ok "only administrators can change $guard"; return }
  if ($CheckOnly) { Add-Todo "recommended: the guard file $guard"; return }
  Write-Note "Node loads a package it finds nowhere else from a folder $guard, and Windows lets every account make"
  Write-Note "that folder. A small file of that name, which only administrators can change, keeps other accounts out."
  if (Test-Path -LiteralPath $guard -PathType Container) {
    $inside = @(Get-ChildItem -LiteralPath $guard -Force -ErrorAction SilentlyContinue).Count
    if ($inside -gt 0) {
      Add-Todo "$guard is a folder with $inside item(s) in it that other accounts can change, and Node loads packages from it: look at it, delete it if it is not yours, then run setup again"
      return
    }
  }
  if (-not (Ask "Put the guard file $guard there?")) { Write-Note "skipped"; return }
  if (Test-Path -LiteralPath $guard -PathType Container) { Remove-Item -LiteralPath $guard -Force }   # the empty folder
  if (-not (Test-Path -LiteralPath $guard)) {
    $text = "Put here by the Akhilreddydanda office setup (office\setup-windows.ps1 in the channel's repository).`r`n" +
      "It keeps other accounts on this PC from making a folder of this name, from which Node would load`r`n" +
      "packages into your programs. Only administrators can change or delete it.`r`n"
    [IO.File]::WriteAllText($guard, $text, [Text.Encoding]::ASCII)
  }
  $previous = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  try {
    & $icaclsExe $guard "/setowner" "*S-1-5-32-544" "/Q" | Out-Host
    & $icaclsExe $guard "/inheritance:r" "/grant:r" "*S-1-5-32-544:F" "*S-1-5-18:F" "*S-1-5-32-545:R" "/Q" | Out-Host
  } finally { $ErrorActionPreference = $previous }
  Show-Check (Test-ModuleGuard) "only administrators can change $guard" "the guard file $guard is not as it should be: run setup again"
}

function Install-PythonForAll {
  if (Find-BuildPython -ForAll) { Write-Ok "Python for the office app's build, for all accounts"; return }
  if ($CheckOnly) { Add-Todo "Python 3.12 for the office app's build"; return }
  Install-BuildPython -AllUsers
  Show-Check ([bool](Find-BuildPython -ForAll)) "Python 3.12, for all accounts" "Python for all accounts is not there; the office account can install its own in its setup"
}

function Invoke-Admin {
  Require (Test-Elevated) "These steps need an administrator window. Run setup with -Role Owner: it opens one."
  Write-Step "Programs for both accounts"
  Invoke-Step "Git" { Install-GitForAll }
  if (Find-ForAll "node.exe") { Write-Ok "Node, for all accounts (it stays as it is)" }
  else { Write-Note "Node is not installed for all accounts: each account's setup offers a private Node 22, and nothing here changes" }
  Invoke-Step "Python" { Install-PythonForAll }
  Invoke-Step "The C++ build tools" { Install-Compiler }
  Invoke-Step "ffmpeg" { Install-FfmpegForAll }
  Invoke-Step "The office account" { New-OfficeAccount }
  Invoke-Step "The setup shortcut" { Set-OfficeLauncher }
  Invoke-Step "The no-bypass rule" { Set-NoBypassPolicy }
  Invoke-Step "The guard file" { Set-ModuleGuard }
}

# ---------------------------------------------------------------- your own account

# Folders on PATH, outside your user folder, that other accounts can change, or can create because they are missing:
# a program put there could run as you.
function Get-OpenPathFolders {
  $open = @()
  $seen = @{}
  foreach ($entry in (((Get-SavedPath "Machine") + ";" + (Get-SavedPath "User")) -split ";")) {
    try {
      $folder = $entry.Trim().Trim('"').TrimEnd("\")
      if (-not (Test-DrivePath $folder) -or $seen.ContainsKey($folder.ToLowerInvariant())) { continue }
      $seen[$folder.ToLowerInvariant()] = $true
      if (Test-InUserFolder $folder) { continue }
      # A folder that is not there can be made by whoever can change the nearest folder above it.
      $check = $folder
      while ($check -and -not (Test-Path -LiteralPath $check -PathType Container)) { $check = Split-Path -Parent $check }
      if ($check -and (Test-OthersCanWrite $check)) { $open += $folder }
    } catch { }
  }
  return $open
}

# The copies of the repository outside your user folder: the one setup runs from, and any in a folder directly under C:\,
# so that one made earlier is not forgotten once setup runs from the studio copy.
function Get-SharedCopies {
  $copies = @($repoRoot.TrimEnd("\"))
  foreach ($folder in @(Get-DriveFolders | ForEach-Object { $_; Get-ChildItem -LiteralPath $_ -Directory -ErrorAction SilentlyContinue | ForEach-Object { $_.FullName } })) {
    if ((Test-Path -LiteralPath (Join-Path $folder "content\lessons.json") -ErrorAction SilentlyContinue) -and ($copies -notcontains $folder)) { $copies += $folder }
  }
  return @($copies | Where-Object { -not (Test-InUserFolder $_) })
}

# Such a copy: the office account must not be able to change scripts that you run, nor to rename a folder above them and
# put its own there. You keep full control; other accounts can still read.
function Protect-Copy([string]$Copy) {
  $open = @(Get-OpenFolders $Copy)
  if ($open.Count -eq 0) { return }
  Write-Step "The copy of the repository in $Copy"
  Write-Note "It is outside your user folder, and other accounts on this PC, the office account too, can change or"
  Write-Note ("rename " + ($open -join " and ") + ". Whatever you run from this copy later could then be theirs.")
  $mine = @(Get-ClosableFolders $Copy $open)
  if ($CheckOnly) { Add-Todo ("other accounts can change " + ($open -join " and ") + " : let setup make it read-only for them, or use only your studio copy after setup and delete $Copy"); return }
  if ($mine.Count -gt 0 -and (Ask ("Make " + $mine[0] + " and what is in it read-only for other accounts (you and administrators keep full control)? It can take a minute."))) {
    Close-Folders $mine
    $open = @(Get-OpenFolders $Copy)
    if ($open.Count -eq 0) { Write-Ok ("other accounts can only read " + $mine[0] + " and what is in it now"); return }
  }
  Add-Todo ("other accounts can still change or rename " + ($open -join " and ") + " : after setup use only your studio copy, and delete $Copy or move it into your user folder")
}

function Install-Freefall {
  Write-Step "Optional: Freefall, a look at your screen before you publish"
  $python = Join-Path $env:ProgramFiles "Freefall\brain\python\python.exe"
  if (Test-Path -LiteralPath $python) {
    Write-Ok "Freefall is installed; the publish desk connects to it"
  } elseif ($CheckOnly) {
    Write-Note "not installed (optional)"
    return
  } else {
    Write-Note "When it looks, a picture of your whole screen goes to Claude. Close mail, banking and passwords first."
    if (-not (Ask "Install Freefall 0.3.0 (its unsigned installer, checked against the published fingerprint)?")) { Write-Note "skipped; everything else works without it"; return }
    $msi = Join-Path $OfficeRoot "downloads\Freefall-windows-x64-0.3.0.msi"
    try { Get-Verified $FreefallMsiUrl $msi $FreefallMsiSha256 }
    catch { Add-Todo "Freefall (optional) was not installed: $($_.Exception.Message)"; return }
    if ((Test-Tool "gh") -and (Test-Quiet { gh auth status }) -and (Test-Quiet { gh attestation verify --help })) {
      if (-not (Test-Quiet { gh attestation verify $msi --repo walidboulanouar/freefall })) { Stop-Setup "GitHub's build attestation for the Freefall installer does not check out. Nothing was installed." }
      Write-Ok "build attestation checked"
    } elseif (-not (Ask "The GitHub CLI cannot check who built it. Install on the fingerprint alone?")) {
      return
    }
    Start-Process msiexec.exe -ArgumentList ('/i "{0}"' -f $msi) -Wait
    if (-not (Test-Path -LiteralPath $python)) { Add-Todo "Freefall did not install (if Smart App Control blocked it, leave that on and skip Freefall)"; return }
    Write-Ok "Freefall installed"
  }
  # Optional, and never a reason to stop: the copy counts as there only when the reviewed commit is checked out.
  $source = Join-Path $OfficeRoot "freefall-source"
  $have = ""
  if (Test-Path -LiteralPath (Join-Path $source ".git")) { $have = Get-Text { git -C $source rev-parse --verify --quiet HEAD } }
  if (-not $CheckOnly -and $have -ne $FreefallCommit -and (Ask "Keep a copy of the reviewed Freefall source in $source to read (nothing in it is run)?")) {
    try {
      Invoke-Checked "git" @("init", "--quiet", $source)
      Invoke-Checked "git" @("-C", $source, "fetch", "--quiet", "--depth", "1", $FreefallRepo, $FreefallCommit)
      Invoke-Checked "git" @("-C", $source, "-c", "core.autocrlf=false", "checkout", "--quiet", "--detach", $FreefallCommit)
      Write-Ok "the reviewed Freefall source is in $source"
    } catch {
      Add-Todo "the copy of the Freefall source (optional) was not made: $($_.Exception.Message)"
    }
  }
}

# What the administrator window would still do, in plain words.
function Get-AdminWork([hashtable]$State, [string]$Url) {
  $work = @()
  if (-not $State.GitForAll) { $work += "Git for all accounts" }
  if (-not $State.PythonForAll) { $work += "Python 3.12 for the office app's build" }
  if (-not (Test-BuildTools $State.Tools)) { $work += "the C++ build tools with their Spectre-mitigated libraries" }
  if (-not $State.FfmpegForAll) { $work += "ffmpeg for the office account" }
  if (-not (Find-OfficeAccount $OfficeUser) -and -not (Find-OfficeAccount "")) { $work += "the office account" }
  if ((Test-PlainUrl $Url) -and -not ((Test-Launcher $Url) -and (Test-Path -LiteralPath (Get-LauncherLink)))) { $work += "the office account's setup shortcut (optional)" }
  if (-not (Test-NoBypassPolicy) -and -not (Get-ClaudePolicy)) { $work += "the no-bypass rule (recommended)" }
  if (-not (Test-ModuleGuard)) { $work += "a guard against packages from another account (recommended)" }
  return $work
}

function Show-Next([string]$Url) {
  Write-Step "Next: the office account"
  $account = Find-OfficeAccount $OfficeUser
  if (-not $account) { $account = Find-OfficeAccount "" }
  if (-not $account) {
    Add-Todo "the office account is not there yet: run this setup again and let the administrator window create it"
    return
  }
  Write-Host "  1. Press Win+L and sign in to '$($account.Name)' (it shows as '$officeFullName'). Its first sign-in takes a few minutes."
  Write-Host "     Not listed there? Choose 'Other user' and type  .\$($account.Name)  (with the dot and the backslash), then its password."
  if (Test-Path -LiteralPath $launcher) {
    Write-Host "  2. There, double-click '$launcherName' on the desktop."
    Write-Host "     (Or press Win+R and run:  `"%ProgramFiles%\Akhilreddydanda\office-setup.cmd`" )"
  } else {
    $shown = $Url
    Write-Host "  2. There, open Command Prompt and run these two lines:"
    if (-not (Test-PlainUrl $shown)) {
      $shown = "CLONE-ADDRESS"
      Write-Host "     (with your repository's address, https://github.com/..., in place of CLONE-ADDRESS)"
    }
    Write-Host "       git clone -c core.autocrlf=false -b $((Get-OfficeSettings).branch) $shown `"%USERPROFILE%\Akhilreddydanda\channel`""
    Write-Host "       powershell -ExecutionPolicy Bypass -File `"%USERPROFILE%\Akhilreddydanda\channel\office\setup-windows.ps1`" -Role Office"
  }
  Write-Host "  3. Come back here (Win+L) when it says Done."
}

function Invoke-Owner {
  Require (-not (Test-Path -LiteralPath (Join-Path $OfficeRoot "channel"))) "This looks like the office account (it has the office's copy of the channel). Run -Role Owner in your own account."
  $state = Get-State
  Show-State $state
  if ((Test-Path -LiteralPath (Join-Path $OfficeRoot "studio\office\setup-windows.ps1")) -and -not (Test-Inside $repoRoot (Join-Path $OfficeRoot "studio"))) {
    Write-Note "You have a studio copy. From now on start setup from it, not from ${repoRoot}:"
    Write-Note '  cd /d "%USERPROFILE%\Akhilreddydanda\studio"'
  }
  # The office account must not reach a key: its own setup stops on these too.
  foreach ($file in Get-SharedEnvFiles) { Add-Todo "every account on this PC can read $file : delete it, or move that folder into your user folder" }
  if (-not (Test-InUserFolder $repoRoot) -and (Test-Path -LiteralPath (Join-Path $repoRoot ".env"))) { Add-Todo "other accounts may be able to read $repoRoot\.env : delete it, or move that folder into your user folder" }
  foreach ($folder in @(Get-OpenPathFolders)) {
    if (Test-Path -LiteralPath $folder) { Add-Todo "other accounts can change $folder , a folder on PATH: a program put there could run as you. Take it off PATH, or make it read-only for other accounts, before the office is used" }
    else { Add-Todo "$folder is on PATH but is not there, and other accounts can make it: a program put there could run as you. Take it off PATH before the office is used" }
  }
  $url = Get-RepoUrl $RepoUrl -NoAsk:$CheckOnly

  Write-Step "What needs an administrator"
  $work = @(Get-AdminWork $state $url)
  if ($work.Count -eq 0) {
    Write-Ok "nothing: it is all there"
  } elseif ($CheckOnly) {
    foreach ($item in $work) { Add-Todo "administrator window: $item" }
  } else {
    foreach ($item in $work) { Write-Host "   - $item" }
    if (Ask "Open an administrator window for these? It asks before each one.") {
      if (-not $OfficeUser -and -not (Find-OfficeAccount "")) { $OfficeUser = Read-OfficeName }
      $arguments = '-NoProfile -ExecutionPolicy Bypass -File "{0}" -Role Admin' -f $PSCommandPath
      if ($OfficeUser -match $officeNameRule) { $arguments += ' -OfficeUser "{0}"' -f $OfficeUser }
      if (Test-PlainUrl $url) { $arguments += ' -RepoUrl "{0}"' -f $url }
      $ffmpegFolder = Get-ToolFolder "ffmpeg"
      if ($state.Ffmpeg -and $ffmpegFolder -and $ffmpegFolder -notmatch '"') { $arguments += ' -FfmpegFrom "{0}"' -f $ffmpegFolder.TrimEnd("\") }
      $admin = $null
      try {
        $admin = Start-Process -FilePath $powershellExe -Verb RunAs -PassThru -ArgumentList $arguments
      } catch {
        Write-Note "the administrator window did not open: $($_.Exception.Message)"
      }
      if ($admin) {
        Write-Host "  wait  answer the questions in the administrator window; this one goes on when that one closes ..."
        # That window alone is waited for, not a helper an installer may leave running.
        try { $null = $admin.Handle; $admin.WaitForExit() } catch { }
        # Windows does not always let this window see how that one ended: what counts is what is there afterwards.
        $ended = 0
        try { if ($null -ne $admin.ExitCode) { $ended = [int]$admin.ExitCode } } catch { }
        if ($ended -ne 0) { Write-Note "the administrator window ended early; what is left shows below" }
      }
      Update-Path
      $script:WingetPath = $null
      $state = Get-State
    }
    foreach ($item in @(Get-AdminWork $state $url)) {
      if ($item -like "*(recommended)" -or $item -like "*(optional)") { Write-Note "not done: $item" } else { Add-Todo "administrator window: $item" }
    }
  }

  Write-Step "Your own tools"
  if (-not $CheckOnly -and -not (Test-NodeOk)) { [void](Use-PortableNode -Persist) }
  Show-Check (Test-Tool "git") "Git" "Git: let the administrator window install it"
  Show-Check (Test-NodeOk) "Node $(Get-Text { node --version })" "Node 22 to 24"
  Show-Check (Test-Ffmpeg) "ffmpeg, the full build" "the full ffmpeg build: let the administrator window install it"
  if (-not $CheckOnly) { Require ((Test-Tool "git") -and (Test-NodeOk) -and (Test-Ffmpeg)) "Git, Node 22 to 24 and the full ffmpeg build are needed for the next steps. Run setup again and let it install them." }

  foreach ($copy in @(Get-SharedCopies)) { Protect-Copy $copy }

  Write-Step "Claude Code for you"
  Install-Claude
  Install-Freefall

  Write-Step "Your studio copy, key, folders, publish desk and shortcuts"
  if ($CheckOnly) {
    $studio = Join-Path $OfficeRoot "studio"
    Show-Check (Test-ChannelCopy $studio) "studio copy" "the studio copy"
    Show-Check (Test-Path -LiteralPath (Join-Path $studio ".env")) ".env is there (setup does not read it)" "your .env with the ElevenLabs key"
    Show-Check (Test-Path -LiteralPath (Join-Path $publicDir "outbox")) "shared folder" "the shared folder $publicDir"
    Show-Check (Test-Path -LiteralPath (Join-Path $OfficeRoot "owner.json")) "delivery folder chosen" "the delivery folder"
    Show-Check (Test-Path -LiteralPath (Join-Path $OfficeRoot "publish-desk\.claude\settings.json")) "publish desk" "the publish desk"
    return
  }
  if (-not (Ask "Set up your studio copy in $OfficeRoot\studio now (downloads the repository or brings it up to date, installs its packages, opens a new .env for your key)?")) { Add-Todo "run setup again for your studio copy"; return }
  $arguments = @{}
  if ($url) { $arguments.RepoUrl = $url }
  if ($DeliveryRoot) { $arguments.DeliveryRoot = $DeliveryRoot }
  & (Join-Path $windows "Setup-Owner.ps1") @arguments

  Show-Next $url
}

# ---------------------------------------------------------------- the office account

# Takes GitHub's newer commits of the channel into the office's copy, after asking. True when the copy changed.
function Update-Channel {
  $channel = Join-Path $OfficeRoot "channel"
  $branch = (Get-OfficeSettings).branch
  if (-not (Test-Quiet { git -C $channel fetch --quiet origin $branch })) {
    Write-Note "GitHub could not be asked for newer versions; this copy is used as it is"
    return $false
  }
  $behind = Get-Text { git -C $channel rev-list --count "HEAD..origin/$branch" }
  if (-not $behind -or $behind -eq "0") { Write-Ok "this copy of the channel has the newest version"; return $false }
  if (-not (Ask "GitHub has $behind newer change(s) of the channel. Take them into this copy first?")) { return $false }
  if (Test-Quiet { git -C $channel merge --no-edit "origin/$branch" }) { Write-Ok "taken"; return $true }
  [void](Test-Quiet { git -C $channel merge --abort })
  Add-Todo "the newer changes do not merge into this copy as it is: ask Akhilreddydanda to run the sync (npm run office -- sync), then run setup again"
  return $false
}

# Setup goes on from the office's own copy of the channel, and from its newest version: it starts itself again there.
function Enter-OwnCopy {
  $channel = Join-Path $OfficeRoot "channel"
  $own = Join-Path $channel "office\setup-windows.ps1"
  $again = $false
  if ([IO.Path]::GetFullPath($PSCommandPath) -ne [IO.Path]::GetFullPath($own)) {
    Require (Test-Tool "git") "Git is not available in this account. In your own account, run setup with -Role Owner again and let its administrator window install Git for all accounts."
    if (-not (Test-Path -LiteralPath $own)) {
      if (-not (Ask "Download the office's own copy of the channel into this account (${channel})?")) { Stop-Setup "The office needs its own copy of the channel." }
      New-Item -ItemType Directory -Force -Path $OfficeRoot | Out-Null
      New-ChannelClone (Get-RepoUrl $RepoUrl) (Get-OfficeSettings).branch $channel
    }
    Write-Note "setup goes on from the office's own copy: $channel"
    $again = $true
  } elseif (Update-Channel) {
    Write-Note "setup starts again with the newer version"
    $again = $true
  }
  if ($again) {
    & $powershellExe -NoProfile -ExecutionPolicy Bypass -File $own -Role Office -Resumed
    exit $LASTEXITCODE
  }
}

function Invoke-Office {
  Write-Step "This account"
  Require (-not (Test-Path -LiteralPath (Join-Path $OfficeRoot "studio"))) "Your studio copy is in this account, so this is your own account. The office gets a standard account of its own."
  Require (-not (Test-AdminMember)) "This account is an administrator. The office runs only in a standard account."
  $unsafe = @("MD_ALLOW_SPAWN_REQUESTS", "MD_ALLOW_CONNECTION_REQUESTS", "MD_USER_DATA" | Where-Object { [Environment]::GetEnvironmentVariable($_) })
  Require ($unsafe.Count -eq 0) "These variables would undo the office's safety settings, remove them: $($unsafe -join ', ')"
  if ($script:LeftToDo.Count -eq 0) { Write-Ok "a standard account of its own" }
  if (-not $CheckOnly) {
    Require (-not (Test-OfficeAppRunning)) "Close the office app (Munder Difflin) first; look in the system tray too."
    if (-not $Resumed) { Enter-OwnCopy }
  }

  Write-Step "Tools for this account"
  if (-not $CheckOnly) {
    Require (Test-Tool "git") "Git is not available in this account. In your own account, run setup with -Role Owner again and let its administrator window install Git for all accounts."
    if (-not (Test-NodeOk)) { [void](Use-PortableNode -Persist) }
    if (-not (Test-Ffmpeg)) { Get-OwnFfmpeg }
    if (-not (Find-BuildPython)) { Install-BuildPython }
  }
  $state = Get-State
  Show-State $state
  $gitFolder = Get-ToolFolder "git"
  if ($gitFolder) {
    # Git for Windows has bash.exe in its bin folder, one or two folders above git.exe.
    $git = [string](Split-Path -Parent $gitFolder)
    $above = ""
    if ($git) { $above = [string](Split-Path -Parent $git) }
    $bash = @($gitFolder, $git, $above | Where-Object { $_ } | ForEach-Object { $_.TrimEnd("\") + "\bin\bash.exe"; $_.TrimEnd("\") + "\bash.exe" } | Where-Object { Test-Path -LiteralPath $_ })
    if ($bash.Count -eq 0) { Write-Note "Git Bash was not found beside Git: the helpers run their commands in it, so the full Git for Windows is needed" }
  }
  Require ([bool]$state.Git) "Git is not available in this account. In your own account, run setup with -Role Owner again and let its administrator window install Git for all accounts."
  Require (Test-NodeOk) "Node 22 to 24 is needed. Run setup again and let it download the private Node 22."
  Require (Test-Ffmpeg) "The full ffmpeg build is needed. Run setup again and let it use or download one."
  Require ([bool]$state.Python) "A Python from 3.8 to 3.13 is needed to build the office app. Run setup again and let it install Python 3.12."
  Require (Test-BuildTools $state.Tools) "The C++ build tools with their Spectre-mitigated libraries are not complete. In your own account, run setup with -Role Owner again and let its administrator window add them."

  Write-Step "Claude Code in this account"
  Install-Claude
  $claude = Get-Claude
  if ($claude) {
    if (Test-Quiet { & $claude auth status }) { Write-Ok "signed in to Claude" }
    elseif ($CheckOnly) { Add-Todo "sign in: claude auth login" }
    else {
      Write-Note "The Claude sign-in is the one key this account holds: it reaches what that Claude account reaches. Safest"
      Write-Note "is a Claude account of its own for the office, with nothing connected (office\README.md, 'Two accounts')."
      Write-Note "A browser opens here. Sign in to Claude in it and to nothing else: say no to every other offer (a Microsoft,"
      Write-Note "Edge or OneDrive sign-in, saving the password). Better still, if a link shows in this window: close that"
      Write-Note "browser, open a private one (in Edge: Ctrl+Shift+N) and paste the link there. It keeps nothing signed in."
      if (Ask "Sign in to Claude now?") {
        & $claude auth login
        if (Test-Quiet { & $claude auth status }) {
          Write-Ok "signed in to Claude"
          Write-Note "Now, in the browser you signed in with: sign out of Claude, and of Google if you signed in with it,"
          Write-Note "then close it. (After a private window, closing it is enough.)"
          [void](Read-Host "  ASK   Press Enter when that browser is signed out and closed")
          Show-Check (Test-Quiet { & $claude auth status }) "Claude Code here is still signed in" "signing out in the browser signed Claude Code out too: run setup again and sign in through a private window"
        } else { Add-Todo "sign in before starting the office: claude auth login" }
      } else { Add-Todo "sign in before starting the office: claude auth login" }
    }
    # Claude Code asks a few things the first time it opens in an account. Answered here by you, they do not wait in
    # Akhilreddydanda's window, where the app would type its first lines into them.
    $opened = Join-Path $OfficeRoot "claude-opened.txt"
    if (-not (Test-Path -LiteralPath $opened) -and (Test-Quiet { & $claude auth status })) {
      if ($CheckOnly) { Add-Todo "open Claude Code once in this account, to answer its first questions (setup offers it)" }
      else {
        Write-Note "Claude Code asks a few things the first time it opens in an account (its colours, a safety note, whether"
        Write-Note "to trust the folder). Answer them now, so that they do not wait in Akhilreddydanda's window: Enter takes what"
        Write-Note "it suggests. When it shows its empty input box, ask it nothing: type /exit and press Enter."
        if (Ask "Open Claude Code once now?") {
          # Without your claude.ai connectors, as the office's settings will have it once the office is seeded.
          $connectors = $env:ENABLE_CLAUDEAI_MCP_SERVERS
          $env:ENABLE_CLAUDEAI_MCP_SERVERS = "false"
          $ended = 1
          Push-Location $OfficeRoot
          try { & $claude; $ended = $LASTEXITCODE } finally {
            Pop-Location
            $env:ENABLE_CLAUDEAI_MCP_SERVERS = $connectors
          }
          if ($ended -eq 0) {
            Write-Utf8 $opened "Claude Code was opened once in this account by office\setup-windows.ps1.`r`n"
            Write-Ok "Claude Code has been opened once in this account"
          } else {
            Write-Note "Claude Code ended with code $ended. If you answered its first questions, nothing more is needed. If it did"
            Write-Note "not open: type claude in Command Prompt here, read what it says, and run setup again once it opens."
          }
        } else {
          Add-Todo "before the first start of the office: open Command Prompt here, type claude, answer its first questions, then type /exit"
        }
      }
    }
  }

  Write-Step "The office itself"
  if ($CheckOnly) {
    Show-Check (Test-ChannelCopy (Join-Path $OfficeRoot "channel")) "the office's copy of the channel" "the office's copy of the channel"
    Show-Check (Test-Path -LiteralPath (Join-Path $OfficeRoot "munder-difflin.built")) "office app built, with the safety patch" "the office app, built with the safety patch"
    Show-Check (Test-Path -LiteralPath (Join-Path $OfficeRoot "office\hive\registry.json")) "office seeded" "the office's agents and schedule"
  } else {
    Require ([bool]$claude) "Claude Code is needed for the office."
    if (Test-Path -LiteralPath (Join-Path $OfficeRoot "munder-difflin.built")) {
      Write-Note "The office app is built. It is built again only when its reviewed commit or a patch in office\patches changed."
    } else {
      Write-Note "Next it downloads Munder Difflin at the reviewed commit, applies the patches in office\patches and builds it."
      Write-Note "That runs third-party code, in this account only, and takes 10 minutes or more."
    }
    if (-not (Ask "Build and seed the office now?")) { Add-Todo "run setup again to build the office"; return }
    $arguments = @{ Python = $state.Python }
    if ($RepoUrl) { $arguments.RepoUrl = $RepoUrl }
    try {
      & (Join-Path $windows "Setup-Office.ps1") @arguments
    } catch {
      # The app is made for Node 22; a newer Node can fail to build it.
      if ((Get-NodeMajor) -eq 22 -or $_.Exception.Message -notlike "Building the office app failed*") { throw }
      Write-Host $_.Exception.Message -ForegroundColor Red
      Write-Note "The app is made for Node 22, and this PC's Node is $(Get-NodeMajor)."
      if (-not ((Ask "Try the build once more with a private Node 22? The PC's own Node stays as it is.") -and (Use-PortableNode -Persist))) { throw }
      & (Join-Path $windows "Setup-Office.ps1") @arguments
    }
    Write-Ok "the office is built and seeded"
  }

  $outbox = Join-Path $publicDir "outbox"
  if (-not (Test-Path -LiteralPath $outbox)) { Add-Todo "$outbox is missing: run setup with -Role Owner in your own account" }
  elseif (-not $CheckOnly) {
    $probe = Join-Path $outbox ".probe-$PID"
    try { Write-Utf8 $probe "x"; Remove-Item -LiteralPath $probe -Force; Write-Ok "can hand videos over in $outbox" }
    catch { Add-Todo "this account cannot write $outbox : run setup with -Role Owner in your own account" }
  }
}

# ---------------------------------------------------------------- start

if ($PSVersionTable.PSVersion.Major -lt 5) { Stop-Setup "Windows PowerShell 5.1 is needed; Windows 10 and 11 have it." }
if (-not [Environment]::Is64BitProcess) { Stop-Setup "Use 64-bit PowerShell (not the one marked x86)." }
if ($env:PROCESSOR_ARCHITECTURE -eq "ARM64") { Write-Note "ARM64 PC: install the x64 builds of Node and ffmpeg." }

if (-not $Role) {
  Write-Host "Which account is this?  1 = your own (keys and videos)   2 = the office account"
  switch (Read-Host "1 or 2") {
    "1" { $Role = "Owner" }
    "2" { $Role = "Office" }
    default { Stop-Setup "Nothing chosen." }
  }
}

try {
  Update-Path
  switch ($Role) {
    "Owner" { Invoke-Owner }
    "Office" { Invoke-Office }
    "Admin" { Invoke-Admin }
  }
} catch {
  Stop-Setup $_.Exception.Message
}

Write-Step "Done"
if ($script:LeftToDo.Count -gt 0) {
  Write-Host "  Still to do:"
  $script:LeftToDo | Select-Object -Unique | ForEach-Object { Write-Host "   - $_" }
  Write-Host "  Run setup again after them; it only does what is missing."
} else {
  Write-Ok "nothing left to do here"
}
Write-Host "  The plain-words guide: office\OFFICE.md"
if ($Role -eq "Admin") { [void](Read-Host "Press Enter to close this window") }
