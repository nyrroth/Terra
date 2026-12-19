@echo off
setlocal
cd /d "%~dp0"
if not exist node_modules (
  echo [Terra] Node paketleri kuruluyor...
  call npm install
  if errorlevel 1 goto :failed
)
call npm run tauri build
if errorlevel 1 goto :failed
echo.
echo [Terra] Windows paketleri src-tauri\target\release\bundle konumunda.
pause
goto :eof
:failed
echo.
echo [Terra] Derleme basarisiz. Hata mesajini kaydedin.
pause
