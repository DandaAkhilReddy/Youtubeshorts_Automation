# Shared helpers of the Akhilreddydanda office scripts. Dot-sourced by them; it runs nothing by itself.
# Works in Windows PowerShell 5.1 and PowerShell 7. ASCII only.

# The account's own office folder, under %USERPROFILE% as Command Prompt and Node know it (PowerShell's $HOME can be a
# network drive on a company PC).
$script:OfficeRoot = Join-Path $env:USERPROFILE "Akhilreddydanda"

# A studio or office copy that these scripts run from has to be in that folder: from one in a folder with another name,
# setup would make a second, empty office beside it.
$script:CopyRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$script:CopyParent = Split-Path -Parent $script:CopyRoot
if (@("studio", "channel") -contains (Split-Path -Leaf $script:CopyRoot) -and $script:CopyParent -ne $script:OfficeRoot -and (Split-Path -Parent $script:CopyParent) -eq ([string]$env:USERPROFILE).TrimEnd("\")) {
  Write-Host "STOPPED: this copy is in $($script:CopyParent), and the office's folder is $($script:OfficeRoot) now." -ForegroundColor Red
  Write-Host "Close everything that is open in it, rename it in Command Prompt with this line, then run setup from the renamed folder:"
  Write-Host "  cd /d `"%USERPROFILE%`" && ren `"$(Split-Path -Leaf $script:CopyParent)`" Akhilreddydanda"
  exit 1
}

# Visual Studio parts the office app's build needs. Checked on 23 December 2026 against the component lists of GitHub's
# Windows runner images (actions/runner-images, toolset-2022.json) and the .vsconfig files of Microsoft's own projects
# (microsoft/winget-cli, microsoft/terminal). The installer is called as Microsoft's setup module calls it
# (microsoft/VisualStudioDSC).
$script:VcToolsId = "Microsoft.VisualStudio.Component.VC.Tools.x86.x64"
$script:VcSpectreId = "Microsoft.VisualStudio.Component.VC.Runtimes.x86.x64.Spectre"
$script:ProgramFiles86 = ${env:ProgramFiles(x86)}
if (-not $script:ProgramFiles86) { $script:ProgramFiles86 = $env:ProgramFiles }
$script:VsInstallerDir = Join-Path $script:ProgramFiles86 "Microsoft Visual Studio\Installer"

function Write-Step([string]$Text) {
  Write-Host ""
  Write-Host "== $Text" -ForegroundColor Cyan
}

function Invoke-Checked([string]$Exe, [string[]]$Arguments) {
  & $Exe @Arguments
  if ($LASTEXITCODE -ne 0) { throw "$Exe failed (exit code $LASTEXITCODE). Fix what it says above and run this script again." }
}

# True when a command succeeds; its output is thrown away. A missing command is false.
function Test-Quiet([scriptblock]$Command) {
  $previous = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  try {
    & $Command *> $null
    return ($LASTEXITCODE -eq 0)
  } catch {
    return $false
  } finally {
    $ErrorActionPreference = $previous
  }
}

# A program's output, or "" when it fails or is not there.
function Get-Text([scriptblock]$Command) {
  $previous = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  try {
    $out = & $Command 2>$null
    if ($LASTEXITCODE -ne 0) { return "" }
    return (($out | Out-String).Trim())
  } catch {
    return ""
  } finally {
    $ErrorActionPreference = $previous
  }
}

# True in a window that runs as administrator.
function Test-Elevated {
  $me = [Security.Principal.WindowsIdentity]::GetCurrent()
  return (New-Object Security.Principal.WindowsPrincipal $me).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

function Test-Tool([string]$Name) {
  return ($null -ne (Get-Command $Name -ErrorAction SilentlyContinue))
}

# The full ffmpeg build, with ffprobe: the one on PATH, or the one in a given folder.
function Test-Ffmpeg([string]$Folder = "") {
  $ffmpeg = "ffmpeg"
  if ($Folder) {
    # Put together as text: Join-Path stops on a folder whose drive is not there.
    $ffmpeg = $Folder.TrimEnd("\") + "\ffmpeg.exe"
    if (-not (Test-Path -LiteralPath $ffmpeg) -or -not (Test-Path -LiteralPath ($Folder.TrimEnd("\") + "\ffprobe.exe"))) { return $false }
  } elseif (-not (Test-Tool "ffmpeg") -or -not (Test-Tool "ffprobe")) {
    return $false
  }
  $filter = "aresample=48000:resampler=soxr,rubberband=tempo=1.05:pitch=1:pitchq=quality:transients=crisp:detector=compound:phase=laminar:window=standard:smoothing=off"
  return (Test-Quiet { & $ffmpeg -hide_banner -v error -f lavfi -i "sine=duration=1" -af $filter -f null "-" })
}

function Get-NodeMajor {
  if ((Get-Text { node --version }) -match "^v(\d+)\.") { return [int]$Matches[1] }
  return 0
}

# A private Node that setup put in this account (the PC's own Node is left as it is) comes first in this window.
function Use-PrivateNode {
  $tools = Join-Path $OfficeRoot "tools"
  if (-not (Test-Path -LiteralPath $tools)) { return }
  foreach ($folder in @(Get-ChildItem -Path $tools -Directory -Filter "node-v*-win-x64" -ErrorAction SilentlyContinue)) {
    if ((Test-Path -LiteralPath (Join-Path $folder.FullName "node.exe")) -and (($env:Path -split ";") -notcontains $folder.FullName)) {
      $env:Path = $folder.FullName + ";" + $env:Path
    }
  }
}

# True when a path is a folder or is inside it.
function Test-Inside([string]$Path, [string]$Folder) {
  if (-not $Path -or -not $Folder) { return $false }
  $inner = $Path.Replace("/", "\").TrimEnd("\") + "\"
  $outer = $Folder.Replace("/", "\").TrimEnd("\") + "\"
  return $inner.StartsWith($outer, [StringComparison]::OrdinalIgnoreCase)
}

# True for a path inside one user's own folder, which other accounts cannot reach: yours, or any folder beside the
# Public one (C:\Users\...).
function Test-InUserFolder([string]$Path) {
  $mine = ([string]$env:USERPROFILE).TrimEnd("\")
  if ($mine -and ($Path + "\").StartsWith($mine + "\", [StringComparison]::OrdinalIgnoreCase)) { return $true }
  $public = ([string]$env:PUBLIC).TrimEnd("\")
  if (-not $public) { return $false }
  $users = (Split-Path -Parent $public).TrimEnd("\") + "\"
  if (-not $Path.StartsWith($users, [StringComparison]::OrdinalIgnoreCase)) { return $false }
  return (-not ($Path + "\").StartsWith($public + "\", [StringComparison]::OrdinalIgnoreCase))
}

# The folders directly under C:\ that are or hold a copy of the repository, whatever they are called, and
# C:\Akhilreddydanda also when there is no copy in it.
function Get-DriveFolders {
  $found = @()
  $users = Split-Path -Parent ([string]$env:PUBLIC).TrimEnd("\")
  foreach ($folder in @(Get-ChildItem -Path "$env:SystemDrive\" -Directory -ErrorAction SilentlyContinue | ForEach-Object { $_.FullName })) {
    if ($folder -eq $users) { continue }
    if ((Split-Path -Leaf $folder) -eq "Akhilreddydanda") { $found += $folder; continue }
    foreach ($place in @($folder) + @(Get-ChildItem -LiteralPath $folder -Directory -ErrorAction SilentlyContinue | ForEach-Object { $_.FullName })) {
      if (Test-Path -LiteralPath (Join-Path $place "content\lessons.json") -ErrorAction SilentlyContinue) { $found += $folder; break }
    }
  }
  return $found
}

# .env files in those folders, such as an earlier copy's, that this account can open: a folder made directly under C:\
# is normally readable by every account on the PC. Each is opened and closed again; nothing in it is read.
function Get-SharedEnvFiles {
  $found = @(Get-DriveFolders | ForEach-Object { Get-ChildItem -LiteralPath $_ -Recurse -Depth 2 -Force -File -ErrorAction SilentlyContinue } | Where-Object { $_.Name -eq ".env" })
  return @($found | Where-Object { try { [IO.File]::OpenRead($_.FullName).Close(); $true } catch { $false } } | ForEach-Object { $_.FullName })
}

# git, Node 22 to 24 and the full ffmpeg build: what recording and previews need. Nothing is installed here.
function Assert-Basics {
  if (-not (Test-Tool "git")) { throw "Git for Windows is missing. Run office\setup-windows.ps1 (it installs what is missing after asking), or install it from https://git-scm.com/download/win and open a new terminal." }
  $major = Get-NodeMajor
  $found = "none"
  if ($major) { $found = "Node $major" }
  if ($major -lt 22 -or $major -gt 24) { throw "Node 22 to 24 is needed (found: $found). Run office\setup-windows.ps1: it offers a private Node 22 and leaves the PC's own Node as it is." }
  if (-not (Test-Ffmpeg)) { throw "The FULL ffmpeg build is needed (soxr and rubberband, with ffprobe). Run office\setup-windows.ps1, or download ffmpeg-release-full from https://www.gyan.dev/ffmpeg/builds/ , unpack it, add its bin folder to PATH and open a new terminal." }
}

# The channel repository's clone address: what was given, else the origin of the copy these scripts are in, else asked
# for. An address that carries a sign-in (https://name:token@...) is never used or shown: its plain form is.
function Get-RepoUrl([string]$Given, [switch]$NoAsk) {
  $url = $Given
  if (-not $url) {
    # Read from the file, not through "git remote": git refuses a copy that another account made.
    $config = Join-Path (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)) ".git\config"
    if ((Test-Path -LiteralPath $config -PathType Leaf) -and (Test-Tool "git")) { $url = Get-Text { git config --file $config --get remote.origin.url } }
  }
  if (-not $url -and -not $NoAsk) { $url = Read-Host "Clone address of the channel repository (https://github.com/...)" }
  return (([string]$url).Trim() -replace "^(https?://)[^/@]*@", '$1')
}

# An address that is safe to write into a command: https, no sign-in, no spaces or other signs a command line reads.
function Test-PlainUrl([string]$Url) {
  return ($Url -match "^https://[A-Za-z0-9][A-Za-z0-9.-]*(/[A-Za-z0-9._~-]+)+/?$")
}

function Get-OfficeSettings {
  return (Get-Content (Join-Path $PSScriptRoot "..\office.json") -Raw -Encoding UTF8 | ConvertFrom-Json)
}

# True when a folder holds a whole copy of the channel: git knows its newest commit, and the first and the last file it
# writes are there. A download that was cut off (a window closed, a PC that lost power) is not a copy.
function Test-ChannelCopy([string]$Path) {
  if (-not (Test-Path -LiteralPath (Join-Path $Path ".git"))) { return $false }
  foreach ($file in @("package.json", "vitest.config.ts")) {
    if (-not (Test-Path -LiteralPath (Join-Path $Path $file))) { return $false }
  }
  return (Test-Quiet { git -c "safe.directory=*" -C $Path rev-parse --verify --quiet HEAD })
}

# A clone of the channel's branch with unchanged line endings (the guide and the tests need LF). It is downloaded into a
# folder beside the wanted one, which gets its name when it is whole: a download that was cut off is thrown away and
# done again by running setup again.
function New-ChannelClone([string]$Url, [string]$Branch, [string]$Path) {
  if (Test-ChannelCopy $Path) {
    Write-Host "$Path is there already."
    return
  }
  if (Test-Path -LiteralPath $Path) {
    if (@(Get-ChildItem -LiteralPath $Path -Force).Count -eq 0) { Remove-Item -LiteralPath $Path -Force }
    elseif (Test-Path -LiteralPath (Join-Path $Path ".env")) {
      throw "$Path is there but is not a whole copy of the channel, and it holds a .env file with your settings. Rename that folder in Explorer (to studio-old, for example), run setup again, and copy the .env file into the new folder."
    } else {
      throw "$Path is there but is not a whole copy of the channel (a download that was cut off). Type this in Command Prompt, then run setup again:  rmdir /s /q `"$Path`""
    }
  }
  if (-not $Url) { throw "The clone address of the channel repository is needed: run again with -RepoUrl and the address after it (https://github.com/...)." }
  $new = "$Path.new"
  if (Test-Path -LiteralPath $new) { Remove-Item -LiteralPath $new -Recurse -Force }
  Invoke-Checked "git" @("clone", "-c", "core.autocrlf=false", "-b", $Branch, $Url, $new)
  # A virus scanner can hold the new files for a moment.
  for ($attempt = 1; ; $attempt++) {
    try { [IO.Directory]::Move($new, $Path); return }
    catch {
      if ($attempt -ge 10) { throw "The download is whole but could not be renamed to ${Path}: $($_.Exception.Message) Run setup again." }
      Start-Sleep -Seconds 3
    }
  }
}

# The channel's packages and the browser that draws the frames. The packages are installed again only when
# package-lock.json is newer than what is installed.
function Install-Channel([string]$Path) {
  Push-Location $Path
  try {
    $installed = Join-Path $Path "node_modules\.package-lock.json"
    if ((Test-Path -LiteralPath $installed) -and ((Get-Item -LiteralPath $installed -Force).LastWriteTimeUtc -ge (Get-Item -LiteralPath (Join-Path $Path "package-lock.json") -Force).LastWriteTimeUtc)) {
      Write-Host "The packages are installed already."
    } else {
      Invoke-Checked "npm.cmd" @("ci")
    }
    Invoke-Checked "npx.cmd" @("remotion", "browser", "ensure")
  } finally {
    Pop-Location
  }
}

# WindowStyle 1 is a normal window, 7 is minimized.
function New-Shortcut([string]$Path, [string]$Target, [string]$Arguments, [string]$WorkingDirectory, [int]$WindowStyle = 1) {
  $shell = New-Object -ComObject WScript.Shell
  $link = $shell.CreateShortcut($Path)
  $link.TargetPath = $Target
  $link.Arguments = $Arguments
  $link.WorkingDirectory = $WorkingDirectory
  $link.WindowStyle = $WindowStyle
  $link.Save()
}

# UTF-8 without a byte order mark: the programs reading these files refuse one.
function Write-Utf8([string]$Path, [string]$Text) {
  [IO.File]::WriteAllText($Path, $Text, (New-Object Text.UTF8Encoding $false))
}

# ---------------------------------------------------------------- what the office app's build needs

# True for a Python the app's build tool (node-gyp 10) can run: 3.8 to 3.13. It fails with 3.14 and later.
function Test-BuildPython([string]$Exe) {
  if (-not $Exe -or -not (Test-Path -LiteralPath $Exe -PathType Leaf)) { return $false }
  $version = Get-Text { & $Exe -c "import sys; print('%d.%d' % sys.version_info[:2])" }
  if ($version -notmatch "^3\.(\d+)$") { return $false }
  $minor = [int]$Matches[1]
  return ($minor -ge 8 -and $minor -le 13)
}

# The python.exe of an installed Python 3.8 to 3.13, or "". With -ForAll only one that every account can run.
# Found in the list Python keeps in the registry and in its usual folders; no launcher or Store shortcut is started.
function Find-BuildPython([switch]$ForAll) {
  $candidates = New-Object System.Collections.Generic.List[string]
  $hives = @("HKLM:")
  $roots = @($env:ProgramFiles)
  if (-not $ForAll) {
    $hives += "HKCU:"
    $roots += (Join-Path $env:LOCALAPPDATA "Programs\Python")
  }
  foreach ($minor in @(12, 11, 13, 10, 9, 8)) {
    foreach ($hive in $hives) {
      $entry = Get-ItemProperty -Path "$hive\SOFTWARE\Python\PythonCore\3.$minor\InstallPath" -ErrorAction SilentlyContinue
      if (-not $entry) { continue }
      if ($entry.ExecutablePath) { $candidates.Add([string]$entry.ExecutablePath) }
      elseif ($entry.'(default)') { $candidates.Add(([string]$entry.'(default)').TrimEnd("\") + "\python.exe") }
    }
    foreach ($root in $roots) {
      if ($root) { $candidates.Add((Join-Path $root "Python3$minor\python.exe")) }
    }
  }
  foreach ($exe in $candidates) {
    if ($ForAll -and (Test-InUserFolder $exe)) { continue }
    try { if (Test-BuildPython $exe) { return $exe } } catch { }
  }
  return ""
}

# Lines vswhere prints about Visual Studio 2019 and 2022: the app's build tool (node-gyp 10) knows no newer one.
function Invoke-VsWhere([string[]]$More) {
  $vswhere = Join-Path $VsInstallerDir "vswhere.exe"
  if (-not (Test-Path -LiteralPath $vswhere)) { return @() }
  $all = @("-nologo", "-products", "*", "-version", "[16.0,18.0)") + $More
  $text = Get-Text { & $vswhere @all }
  if (-not $text) { return @() }
  return @($text -split "\r?\n" | ForEach-Object { $_.Trim() } | Where-Object { $_ })
}

# The Spectre-mitigated libraries of the C++ tools that a build uses by default. The app's terminal part (node-pty) is
# built with them, and its build stops with error MSB8040 without them.
function Test-SpectreLibs([string]$VsPath) {
  $msvc = Join-Path $VsPath "VC\Tools\MSVC"
  if (-not (Test-Path -LiteralPath $msvc)) { return $false }
  $version = ""
  $default = Join-Path $VsPath "VC\Auxiliary\Build\Microsoft.VCToolsVersion.default.txt"
  if (Test-Path -LiteralPath $default) { $version = [IO.File]::ReadAllText($default).Trim() }
  if (-not $version -or -not (Test-Path -LiteralPath (Join-Path $msvc $version))) {
    $newest = Get-ChildItem -Path $msvc -Directory -ErrorAction SilentlyContinue | Sort-Object Name | Select-Object -Last 1
    if (-not $newest) { return $false }
    $version = $newest.Name
  }
  return (Test-Path (Join-Path $msvc (Join-Path $version "lib\spectre\x64\*.lib")))
}

# The Visual Studio (2019 or 2022, Build Tools included) the app's build would use, and what it has: the C++ tools,
# a Windows SDK and the Spectre-mitigated libraries. Installs is how many installations have the C++ tools.
function Get-BuildTools {
  $found = [pscustomobject]@{ Path = ""; Version = ""; Product = ""; Channel = ""; Tools = $false; Sdk = $false; Spectre = $false; Installs = 0 }
  $selector = @("-latest", "-requires", $VcToolsId)
  $path = @(Invoke-VsWhere ($selector + @("-property", "installationPath")))
  if ($path.Count -gt 0) {
    $found.Tools = $true
    $found.Installs = @(Invoke-VsWhere @("-requires", $VcToolsId, "-property", "installationPath")).Count
  } else {
    $selector = @("-latest")
    $path = @(Invoke-VsWhere ($selector + @("-property", "installationPath")))
    if ($path.Count -eq 0) { return $found }
  }
  $found.Path = $path[0].TrimEnd("\")
  $found.Version = [string](@(Invoke-VsWhere ($selector + @("-property", "installationVersion"))) | Select-Object -First 1)
  $found.Product = [string](@(Invoke-VsWhere ($selector + @("-property", "productId"))) | Select-Object -First 1)
  $found.Channel = [string](@(Invoke-VsWhere ($selector + @("-property", "channelId"))) | Select-Object -First 1)
  if ($found.Tools) {
    $packages = @(Invoke-VsWhere ($selector + @("-include", "packages", "-format", "json"))) -join "`n"
    $found.Sdk = ($packages -match 'Microsoft\.VisualStudio\.Component\.Windows1[01]SDK\.\d+(\.Desktop)?"')
    try { $found.Spectre = (Test-SpectreLibs $found.Path) } catch { $found.Spectre = $false }
  }
  return $found
}

function Test-BuildTools($Tools) {
  return ($Tools.Tools -and $Tools.Sdk -and $Tools.Spectre)
}

# True while the office app runs from this account's copy.
function Test-OfficeAppRunning {
  $app = (Join-Path $OfficeRoot "munder-difflin") + "\"
  $running = Get-CimInstance Win32_Process -Filter "Name = 'electron.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.ExecutablePath -and ([string]$_.ExecutablePath).StartsWith($app, [StringComparison]::OrdinalIgnoreCase) }
  return [bool]$running
}

# ---------------------------------------------------------------- folders other accounts can change

$script:icaclsExe = Join-Path $env:SystemRoot "System32\icacls.exe"
# The rights that change a folder or what is in it: write, append, delete, change permissions, take ownership.
$script:changeRights = 0x500D0046

function Get-MySid {
  return [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
}

# True when accounts other than yours and the administrators can change what is in a folder: the usual state of a
# folder made directly under C:\.
function Test-OthersCanWrite([string]$Folder) {
  try {
    $rules = (Get-Acl -LiteralPath $Folder).GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier])
  } catch {
    return $false
  }
  $everyone = @("S-1-1-0", "S-1-5-11", "S-1-5-32-545", "S-1-5-4")   # Everyone, Authenticated Users, Users, Interactive
  foreach ($rule in $rules) {
    if ([string]$rule.AccessControlType -ne "Allow") { continue }
    if ($everyone -notcontains $rule.IdentityReference.Value) { continue }
    if (([int]$rule.FileSystemRights -band $changeRights) -ne 0) { return $true }
  }
  return $false
}

function Test-DrivePath([string]$Path) { return ($Path -match "^[A-Za-z]:\\.") }

# A folder and the folders above it, from the one directly under the drive down: for a copy of the repository in
# C:\Akhilreddydanda that is C:\Akhilreddydanda, then the copy itself. Whoever can change or rename one of them can put
# another folder in its place. Nothing for a folder that is not on a drive of its own letter.
function Get-FolderChain([string]$Folder) {
  $chain = @()
  $folder = $Folder.TrimEnd("\")
  if (-not (Test-DrivePath $folder)) { return $chain }
  while ($folder -and $folder.Length -gt 3) {
    $chain = @($folder) + $chain
    $folder = [string](Split-Path -Parent $folder)
  }
  return $chain
}

# Which of them other accounts can change. Nothing for a folder in a user's own folder, which they cannot reach.
function Get-OpenFolders([string]$Folder) {
  if (Test-InUserFolder $Folder) { return @() }
  return @(Get-FolderChain $Folder | Where-Object { Test-OthersCanWrite $_ })
}

function Test-OwnedByMe([string]$Folder) {
  try { return ([string](Get-Acl -LiteralPath $Folder).GetOwner([Security.Principal.SecurityIdentifier]).Value -eq (Get-MySid)) }
  catch { return $false }
}

# You, the administrators and Windows itself: everything. The other accounts (Users): reading only. The same goes for
# what is in the folder.
function Set-ReadOnlyForOthers([string]$Folder) {
  $rights = @(("*{0}:(OI)(CI)F" -f (Get-MySid)), "*S-1-5-32-544:(OI)(CI)F", "*S-1-5-18:(OI)(CI)F", "*S-1-5-32-545:(OI)(CI)RX")
  $previous = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  try { & $icaclsExe $Folder "/inheritance:r" "/grant:r" @rights "/Q" | Out-Host }
  finally { $ErrorActionPreference = $previous }
}

# Which of the open folders may be made read-only for the others: the wanted one, and one above it only when it is yours
# (you made it), never one such as D:\Shared.
function Get-ClosableFolders([string]$Folder, [string[]]$Open) {
  return @($Open | Where-Object { $_ -eq $Folder.TrimEnd("\") -or (Test-OwnedByMe $_) })
}

# From the top down: closing one closes what is in it.
function Close-Folders([string[]]$Folders) {
  foreach ($each in $Folders) {
    if (Test-OthersCanWrite $each) { Set-ReadOnlyForOthers $each }
  }
}
