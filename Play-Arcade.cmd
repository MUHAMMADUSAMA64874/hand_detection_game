@echo off
setlocal
cd /d "%~dp0"
if not exist node_modules\vite\bin\vite.js (
  echo Run npm ci once in this directory before starting Motion Arcade.
  pause
  exit /b 1
)
if not exist dist\index.html (
  call npm.cmd run build
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
echo Motion Arcade is running locally. Keep this window open while playing.
call npm.cmd run preview -- --base /hand_detection_game/ --port 4186 --open /hand_detection_game/
if errorlevel 1 pause
