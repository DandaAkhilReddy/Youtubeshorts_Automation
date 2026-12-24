@echo off
rem Starts the Akhilreddydanda office (Munder Difflin), built by office\windows\Setup-Office.ps1.
rem Setup copies this file into the Akhilreddydanda folder of the office account. The shortcuts on the desktop and in
rem Startup run that copy.
setlocal
set "APP=%USERPROFILE%\Akhilreddydanda\munder-difflin"
set "ELECTRON=%APP%\node_modules\electron\dist\electron.exe"
if not exist "%ELECTRON%" goto notbuilt
if not exist "%APP%\out\main\index.js" goto notbuilt
cd /d "%APP%" || goto notbuilt

rem No usage data, and nothing that would undo the office's safety patch or move its data.
set "TUNNELMOLE_TELEMETRY=0"
set "DO_NOT_TRACK=1"
set "MD_ALLOW_SPAWN_REQUESTS="
set "MD_ALLOW_CONNECTION_REQUESTS="
set "MD_USER_DATA="
set "ELECTRON_RUN_AS_NODE="

rem What setup put in this account or on this PC for the office, in case this window does not know it yet.
for /d %%D in ("%USERPROFILE%\Akhilreddydanda\tools\node-v*-win-x64") do if exist "%%~D\node.exe" set "PATH=%%~D;%PATH%"
if exist "%USERPROFILE%\.local\bin\claude.exe" set "PATH=%PATH%;%USERPROFILE%\.local\bin"
if exist "%ProgramFiles%\Akhilreddydanda\ffmpeg\bin\ffmpeg.exe" set "PATH=%PATH%;%ProgramFiles%\Akhilreddydanda\ffmpeg\bin"

start "" "%ELECTRON%" .
exit /b 0

:notbuilt
echo The office app is not built yet, or its folder is missing:
echo   %APP%
echo Run the office setup again (office\OFFICE.md).
pause
exit /b 1
