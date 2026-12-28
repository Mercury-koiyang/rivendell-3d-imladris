@echo off
chcp 65001 >nul
cd /d "%~dp0"
netstat -ano | findstr ":5173" | findstr "LISTENING" >nul
if not errorlevel 1 (
  start "" "http://127.0.0.1:5173"
  exit /b 0
)
echo 正在启动瑞文戴尔与魔多彩铅世界，浏览器将在 2 秒后自动打开...
start "" /b cmd /c "timeout /t 2 /nobreak >nul & start http://127.0.0.1:5173"
call npx vite --host 127.0.0.1 --port 5173
