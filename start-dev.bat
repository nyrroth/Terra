@echo off
setlocal
cd /d "%~dp0"
if not exist node_modules (
  echo [Terra] Node paketleri kuruluyor...
  call npm install
  if errorlevel 1 goto :failed
)
call npm run tauri dev
if errorlevel 1 goto :failed
goto :eof
:failed
echo.
echo [Terra] Bir hata olustu. Yukaridaki hata mesajini kaydedip destek isteyin.
pause
