@echo off
setlocal DisableDelayedExpansion
chcp 65001 >nul
title Marmuse - Antigravity
if not defined USERPROFILE goto failed
set "target=%USERPROFILE%\.gemini\config\plugins\marmuse"
set "config="
if exist "%target%\mcp_config.json" set "config=/XF mcp_config.json"
if not exist "%~dp0marmuse\plugin.json" goto incomplete
if not exist "%~dp0marmuse\lib\host\reader.mjs" goto incomplete
if not exist "%~dp0marmuse\reader.html" goto incomplete
if not exist "%target%" mkdir "%target%" || goto failed
"%SystemRoot%\System32\robocopy.exe" "%~dp0marmuse" "%target%" /E /IS /R:1 /W:1 /XJ /NFL /NDL /NJH /NJS /NP %config%
if errorlevel 8 goto failed
if not exist "%target%\bin\agy.exe" if exist "%LOCALAPPDATA%\agy\bin\agy.exe" (
  "%SystemRoot%\System32\robocopy.exe" "%LOCALAPPDATA%\agy\bin" "%target%\bin" agy.exe /R:1 /W:1 /NFL /NDL /NJH /NJS /NP
  if errorlevel 8 goto failed
)
if not exist "%target%\bin\agy.exe" echo WARNING: Missing agy.exe. Install the official CLI, then run this installer again.
echo Marmuse installed. In Plugins - Installed, disable and enable Marmuse only.
echo Keep Antigravity open.
if exist "%~dp0README.txt" type "%~dp0README.txt"
pause
exit /b 0

:incomplete
echo Missing plugin files. Extract the entire ZIP before running Install.cmd.
pause
exit /b 1

:failed
echo Installation failed. Check folder permissions or follow README.txt for manual installation.
pause
exit /b 1
