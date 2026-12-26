@echo off
setlocal
cd /d "%~dp0" || exit /b 1

echo Building the Windows directory package...
call npm.cmd run dist:win:dir
set "buildExit=%errorlevel%"
if not "%buildExit%"=="0" (
  echo.
  echo Windows directory build failed with exit code %buildExit%.
  exit /b %buildExit%
)

echo.
echo Windows directory build ready:
echo "%~dp0release\win-unpacked"
exit /b 0
